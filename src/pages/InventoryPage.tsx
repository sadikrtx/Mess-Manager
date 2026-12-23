import React, { useEffect, useMemo, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckSquare,
  ClipboardList,
  Copy,
  History,
  Loader2,
  Minus,
  Package,
  Pencil,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { ShoppingCompleteSheet } from '../components/ShoppingCompleteSheet';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatTimestampDhakaDateTime,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import {
  BAZAR_CONSTRAINTS,
  formatTaka,
  sortShoppingList,
  type ShoppingListItem,
} from '../lib/bazarEngine';
import {
  addShoppingItem,
  clearCompletedShoppingItems,
  deleteShoppingItem,
  subscribeShoppingList,
  toggleShoppingItem,
} from '../lib/bazarService';
import {
  buildLowStockSuggestions,
  computeStockValueSummary,
  dismissLowStockBannerToday,
  formatQty,
  formatShoppingListWhatsAppText,
  getCategoryLabel,
  getUnitLabel,
  INVENTORY_CATEGORIES,
  INVENTORY_CONSTRAINTS,
  INVENTORY_UNITS,
  isLowStock,
  isLowStockBannerDismissedToday,
  QUICK_INVENTORY_PRESETS,
  roundQty,
  type InventoryCategory,
  type InventoryItem,
  type InventoryLog,
  type InventoryUnit,
} from '../lib/inventoryEngine';
import {
  addInventoryItem,
  adjustInventoryQuantity,
  deleteInventoryItem,
  subscribeInventoryItems,
  subscribeInventoryLogs,
  updateInventoryItemMeta,
} from '../lib/inventoryService';
import { generateClientEntryId } from '../lib/offlineSyncEngine';

type InventoryTab = 'stock' | 'shopping';

function sanitizePositiveDecimal(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const dot = cleaned.indexOf('.');
  if (dot === -1) return cleaned;
  return `${cleaned.slice(0, dot)}.${cleaned
    .slice(dot + 1)
    .replace(/\./g, '')
    .slice(0, 2)}`;
}

export const InventoryPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, messesLoading } = useMess();
  const { isOnline, outboxItems, enqueueOfflineWrite } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab: InventoryTab =
    searchParams.get('view') === 'shopping' ? 'shopping' : 'stock';
  const [activeTab, setActiveTab] = useState<InventoryTab>(initialTab);

  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [invLoading, setInvLoading] = useState(true);
  const [invError, setInvError] = useState(false);

  const [shoppingItems, setShoppingItems] = useState<ShoppingListItem[]>([]);
  const [shopLoading, setShopLoading] = useState(true);

  const todayYMD = getTodayDhakaYMD();
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Add / Edit item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState<InventoryCategory>('rice_dal');
  const [itemUnit, setItemUnit] = useState<InventoryUnit>('kg');
  const [itemQtyRaw, setItemQtyRaw] = useState('0');
  const [itemThresholdRaw, setItemThresholdRaw] = useState('1');
  const [itemPriceRaw, setItemPriceRaw] = useState('');
  const [itemFormError, setItemFormError] = useState<string | null>(null);
  const [itemSaving, setItemSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState(false);

  // Adjust qty modal state
  const [adjustTarget, setAdjustTarget] = useState<{
    item: InventoryItem;
    direction: 'in' | 'out';
  } | null>(null);
  const [adjustQtyRaw, setAdjustQtyRaw] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);

  // History log sheet state
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [historyLogs, setHistoryLogs] = useState<InventoryLog[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Shopping list inputs
  const [newShopText, setNewShopText] = useState('');
  const [newShopQty, setNewShopQty] = useState('');
  const [addingShop, setAddingShop] = useState(false);
  const [busyShopId, setBusyShopId] = useState<string | null>(null);
  const [suggestionQtyDrafts, setSuggestionQtyDrafts] = useState<Record<string, string>>({});
  const [addingSuggestionId, setAddingSuggestionId] = useState<string | null>(null);
  const [clearingDone, setClearingDone] = useState(false);
  const [completeSheetOpen, setCompleteSheetOpen] = useState(false);

  useEffect(() => {
    const viewParam = searchParams.get('view');
    if (viewParam === 'shopping') {
      setActiveTab('shopping');
    } else if (viewParam === 'stock') {
      setActiveTab('stock');
    }
  }, [searchParams]);

  useEffect(() => {
    if (!user || !selectedMess) return;
    setBannerDismissed(
      isLowStockBannerDismissedToday(user.uid, selectedMess.id, todayYMD)
    );
  }, [user, selectedMess, todayYMD]);

  useEffect(() => {
    if (!selectedMess) return;
    setInvLoading(true);
    setInvError(false);
    const unsub = subscribeInventoryItems(
      selectedMess.id,
      (list) => {
        setInventoryItems(list);
        setInvLoading(false);
      },
      () => {
        setInvError(true);
        setInvLoading(false);
      }
    );
    return () => unsub();
  }, [selectedMess]);

  useEffect(() => {
    if (!selectedMess) return;
    setShopLoading(true);
    const unsub = subscribeShoppingList(
      selectedMess.id,
      (list) => {
        setShoppingItems(list);
        setShopLoading(false);
      },
      () => {
        setShopLoading(false);
      }
    );
    return () => unsub();
  }, [selectedMess]);

  useEffect(() => {
    if (!selectedMess || !historyItem) return;
    setHistoryLoading(true);
    const unsub = subscribeInventoryLogs(
      selectedMess.id,
      historyItem.id,
      (logs) => {
        setHistoryLogs(logs);
        setHistoryLoading(false);
      },
      () => setHistoryLoading(false)
    );
    return () => unsub();
  }, [selectedMess, historyItem]);

  const myDisplayName = useMemo(() => {
    if (user) {
      const m = members.find((mem) => mem.uid === user.uid);
      if (m?.name) return m.name;
    }
    return profile?.name || user?.displayName || 'সদস্য';
  }, [members, user, profile?.name]);

  const mergedShoppingItems = useMemo(() => {
    if (!selectedMess) return shoppingItems;
    const byId = new Map<string, ShoppingListItem>();
    for (const item of shoppingItems) {
      byId.set(item.id, item);
    }
    for (const q of outboxItems) {
      if (q.messId !== selectedMess.id) continue;
      if (q.kind === 'shopping_add' && !byId.has(q.id)) {
        byId.set(q.id, {
          id: q.id,
          text: q.text,
          quantityNote: q.quantityNote,
          addedBy: q.addedBy,
          addedByName: q.addedByName,
          done: false,
          doneBy: null,
          doneByName: null,
          doneAt: null,
        });
      } else if (q.kind === 'shopping_toggle') {
        const existing = byId.get(q.itemId);
        if (existing) {
          byId.set(q.itemId, {
            ...existing,
            done: q.nextDone,
            doneBy: q.nextDone ? q.actorUid : null,
            doneByName: q.nextDone ? q.actorName : null,
          });
        }
      }
    }
    return sortShoppingList(Array.from(byId.values()));
  }, [shoppingItems, outboxItems, selectedMess]);

  const uncheckedShopping = useMemo(
    () => mergedShoppingItems.filter((i) => !i.done),
    [mergedShoppingItems]
  );
  const doneShopping = useMemo(
    () => mergedShoppingItems.filter((i) => i.done),
    [mergedShoppingItems]
  );

  const lowStockItems = useMemo(
    () => inventoryItems.filter((i) => isLowStock(i)),
    [inventoryItems]
  );

  const suggestions = useMemo(
    () => buildLowStockSuggestions(inventoryItems, mergedShoppingItems),
    [inventoryItems, mergedShoppingItems]
  );

  const stockValueSummary = useMemo(
    () => computeStockValueSummary(inventoryItems),
    [inventoryItems]
  );

  const groupedInventory = useMemo(() => {
    const groups = new Map<InventoryCategory, InventoryItem[]>();
    for (const cat of INVENTORY_CATEGORIES) {
      groups.set(cat.id, []);
    }
    for (const item of inventoryItems) {
      const bucket = groups.get(item.category) ?? groups.get('other');
      bucket?.push(item);
    }
    return INVENTORY_CATEGORIES.map((cat) => ({
      cat,
      items: groups.get(cat.id) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [inventoryItems]);

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-40 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const isActiveMember = selectedMess.myStatus === 'active';
  const isActiveManager = selectedMess.myRole === 'manager' && isActiveMember;
  const isActiveHelper = selectedMess.myIsHelper && isActiveMember;
  const canManageStock = isActiveManager || isActiveHelper;
  const messQuery = '';
  const backTarget =
    (location.state as { backTo?: string } | null)?.backTo ?? `/app/more${messQuery}`;

  const switchTab = (next: InventoryTab) => {
    setActiveTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('mess', selectedMess.id);
    if (next === 'shopping') {
      nextParams.set('view', 'shopping');
    } else {
      nextParams.delete('view');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const openAddItemModal = () => {
    setEditingItem(null);
    setItemName('');
    setItemCategory('rice_dal');
    setItemUnit('kg');
    setItemQtyRaw('0');
    setItemThresholdRaw('1');
    setItemPriceRaw('');
    setItemFormError(null);
    setConfirmDeleteOpen(false);
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: InventoryItem) => {
    setEditingItem(item);
    setItemName(item.name);
    setItemCategory(item.category);
    setItemUnit(item.unit);
    setItemQtyRaw(String(item.quantity));
    setItemThresholdRaw(String(item.threshold));
    setItemPriceRaw(item.approxUnitPrice ? String(item.approxUnitPrice) : '');
    setItemFormError(null);
    setConfirmDeleteOpen(false);
    setItemModalOpen(true);
  };

  const applyPreset = (preset: (typeof QUICK_INVENTORY_PRESETS)[number]) => {
    setItemName(preset.name);
    setItemCategory(preset.category);
    setItemUnit(preset.unit);
    setItemThresholdRaw(String(preset.defaultThreshold));
    setItemFormError(null);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageStock || itemSaving) return;
    if (!isOnline) {
      setItemFormError(t('common.offlineDisabled'));
      return;
    }

    const cleanName = itemName.trim();
    if (!cleanName) {
      setItemFormError(bi('আইটেমের নাম দিন।', 'Enter an item name.'));
      return;
    }

    const parsedThreshold = itemThresholdRaw.trim() ? Number(itemThresholdRaw) : 0;
    if (!Number.isFinite(parsedThreshold) || parsedThreshold < 0) {
      setItemFormError(
        bi('কম মজুদের সীমা ০ বা তার বেশি দিন।', 'Low threshold must be 0 or more.')
      );
      return;
    }

    const parsedPrice = itemPriceRaw.trim() ? Number(itemPriceRaw) : null;
    if (
      parsedPrice !== null &&
      (!Number.isFinite(parsedPrice) ||
        parsedPrice <= 0 ||
        parsedPrice > INVENTORY_CONSTRAINTS.UNIT_PRICE_MAX)
    ) {
      setItemFormError(
        bi('সঠিক আনুমানিক দাম দিন বা ফাঁকা রাখুন।', 'Enter a valid unit price or leave blank.')
      );
      return;
    }

    setItemSaving(true);
    setItemFormError(null);
    try {
      if (editingItem) {
        await updateInventoryItemMeta({
          messId: selectedMess.id,
          itemId: editingItem.id,
          actorUid: user.uid,
          actorName: myDisplayName,
          isManager: isActiveManager,
          name: cleanName,
          category: itemCategory,
          unit: itemUnit,
          threshold: parsedThreshold,
          approxUnitPrice: parsedPrice,
        });
        showToast(bi('মজুদ আইটেম আপডেট হয়েছে।', 'Stock item updated.'), 'success');
      } else {
        const parsedQty = itemQtyRaw.trim() ? Number(itemQtyRaw) : 0;
        if (!Number.isFinite(parsedQty) || parsedQty < 0) {
          setItemFormError(
            bi('প্রাথমিক পরিমাণ ০ বা তার বেশি হতে হবে।', 'Opening quantity must be 0 or more.')
          );
          setItemSaving(false);
          return;
        }
        await addInventoryItem({
          messId: selectedMess.id,
          actorUid: user.uid,
          actorName: myDisplayName,
          isManager: isActiveManager,
          name: cleanName,
          category: itemCategory,
          unit: itemUnit,
          openingQty: parsedQty,
          threshold: parsedThreshold,
          approxUnitPrice: parsedPrice,
        });
        showToast(bi('নতুন মজুদ আইটেম যোগ হয়েছে।', 'Stock item added.'), 'success');
      }
      setItemModalOpen(false);
    } catch (err) {
      console.error('Save inventory item failed:', err);
      setItemFormError(
        err instanceof Error && err.message
          ? err.message
          : bi('সেভ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save. Please try again.')
      );
    } finally {
      setItemSaving(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!editingItem || !canManageStock || deletingItem || !isOnline) return;
    setDeletingItem(true);
    try {
      await deleteInventoryItem({
        messId: selectedMess.id,
        itemId: editingItem.id,
        itemName: editingItem.name,
        actorUid: user.uid,
        actorName: myDisplayName,
        isManager: isActiveManager,
      });
      showToast(bi('আইটেম মুছে ফেলা হয়েছে।', 'Item deleted.'), 'success');
      setItemModalOpen(false);
    } catch (err) {
      console.error('Delete inventory item failed:', err);
      setItemFormError(bi('মুছে ফেলা যায়নি।', 'Could not delete item.'));
    } finally {
      setDeletingItem(false);
    }
  };

  const openAdjustModal = (item: InventoryItem, direction: 'in' | 'out') => {
    setAdjustTarget({ item, direction });
    setAdjustQtyRaw('1');
    setAdjustReason('');
    setAdjustError(null);
  };

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || !canManageStock || adjustSaving) return;
    if (!isOnline) {
      setAdjustError(t('common.offlineDisabled'));
      return;
    }

    const amount = Number(adjustQtyRaw);
    if (!Number.isFinite(amount) || amount <= 0) {
      setAdjustError(bi('সঠিক পরিমাণ দিন।', 'Enter a positive amount.'));
      return;
    }

    if (
      adjustTarget.direction === 'out' &&
      roundQty(adjustTarget.item.quantity - amount) < 0
    ) {
      setAdjustError(
        bi(
          'মজুদের পরিমাণ ০-এর কম হতে পারবে না।',
          'Stock quantity cannot go below 0.'
        )
      );
      return;
    }

    setAdjustSaving(true);
    setAdjustError(null);
    try {
      const res = await adjustInventoryQuantity({
        messId: selectedMess.id,
        messName: selectedMess.name,
        itemId: adjustTarget.item.id,
        direction: adjustTarget.direction,
        amount,
        reason: adjustReason,
        actorUid: user.uid,
        actorName: myDisplayName,
        isManager: isActiveManager,
        members,
      });
      showToast(
        res.crossedLow
          ? bi('মজুদ আপডেট হয়েছে (কম মজুদ সতর্কতা পাঠানো হয়েছে)।', 'Stock updated (low-stock alert sent).')
          : bi('মজুদ আপডেট হয়েছে।', 'Stock updated.'),
        'success'
      );
      setAdjustTarget(null);
    } catch (err) {
      console.error('Adjust stock failed:', err);
      setAdjustError(
        err instanceof Error && err.message
          ? err.message
          : bi('আপডেট করা যায়নি।', 'Could not update stock.')
      );
    } finally {
      setAdjustSaving(false);
    }
  };

  const handleDismissBanner = () => {
    dismissLowStockBannerToday(user.uid, selectedMess.id, todayYMD);
    setBannerDismissed(true);
  };

  const handleAddSuggestion = async (
    item: InventoryItem,
    defaultQty: number
  ) => {
    if (!isActiveMember || addingSuggestionId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const raw = suggestionQtyDrafts[item.id] ?? String(defaultQty);
    const parsed = Number(raw);
    const qty = Number.isFinite(parsed) && parsed > 0 ? roundQty(parsed) : defaultQty;
    const unitLabel = getUnitLabel(item.unit, lang);

    setAddingSuggestionId(item.id);
    try {
      await addShoppingItem({
        messId: selectedMess.id,
        uid: user.uid,
        userName: myDisplayName,
        text: item.name,
        quantityNote: `${formatQty(qty)} ${unitLabel}`,
        sourceItemId: item.id,
        suggestedQty: qty,
      });
      showToast(
        bi(`${item.name} বাজার তালিকায় যোগ হয়েছে।`, `${item.name} added to shopping list.`),
        'success'
      );
    } catch (err) {
      console.error('Add suggestion failed:', err);
      showToast(bi('তালিকায় যোগ করা যায়নি।', 'Could not add item.'), 'error');
    } finally {
      setAddingSuggestionId(null);
    }
  };

  const handleAddManualShopping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActiveMember || addingShop) return;
    const clean = newShopText.trim();
    if (!clean) return;

    const clientId = generateClientEntryId('shop');
    if (!isOnline) {
      enqueueOfflineWrite({
        id: clientId,
        kind: 'shopping_add',
        messId: selectedMess.id,
        text: clean,
        quantityNote: newShopQty.trim() || null,
        addedBy: user.uid,
        addedByName: myDisplayName,
        createdAtMs: Date.now(),
      });
      setNewShopText('');
      setNewShopQty('');
      showToast(t('offline.savedLocally'), 'success');
      return;
    }

    setAddingShop(true);
    try {
      await addShoppingItem({
        messId: selectedMess.id,
        uid: user.uid,
        userName: myDisplayName,
        text: clean,
        quantityNote: newShopQty.trim(),
        clientId,
      });
      setNewShopText('');
      setNewShopQty('');
    } catch (err) {
      console.error('Add shopping item failed:', err);
      showToast(bi('যোগ করা যায়নি।', 'Could not add item.'), 'error');
    } finally {
      setAddingShop(false);
    }
  };

  const handleToggleShop = async (item: ShoppingListItem) => {
    if (!isActiveMember || busyShopId) return;
    const nextDone = !item.done;
    if (!isOnline) {
      enqueueOfflineWrite({
        id: generateClientEntryId('shopt'),
        kind: 'shopping_toggle',
        messId: selectedMess.id,
        itemId: item.id,
        nextDone,
        actorUid: user.uid,
        actorName: myDisplayName,
        createdAtMs: Date.now(),
      });
      showToast(t('offline.savedLocally'), 'success');
      return;
    }

    setBusyShopId(item.id);
    try {
      await toggleShoppingItem({
        messId: selectedMess.id,
        itemId: item.id,
        done: nextDone,
        uid: user.uid,
        userName: myDisplayName,
      });
    } catch (err) {
      console.error('Toggle shopping item failed:', err);
      showToast(bi('আপডেট করা যায়নি।', 'Could not update item.'), 'error');
    } finally {
      setBusyShopId(null);
    }
  };

  const handleDeleteShop = async (item: ShoppingListItem) => {
    if (!isActiveMember || busyShopId || !isOnline) return;
    setBusyShopId(item.id);
    try {
      await deleteShoppingItem(selectedMess.id, item.id);
    } catch (err) {
      console.error('Delete shopping item failed:', err);
      showToast(bi('মুছে ফেলা যায়নি।', 'Could not delete item.'), 'error');
    } finally {
      setBusyShopId(null);
    }
  };

  const handleCopyShoppingText = async () => {
    const text = formatShoppingListWhatsAppText({
      messName: selectedMess.name,
      items: mergedShoppingItems,
      lang,
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast(bi('বাজার তালিকা কপি হয়েছে।', 'Shopping list copied.'), 'success');
    } catch {
      showToast(bi('কপি করা যায়নি।', 'Could not copy.'), 'error');
    }
  };

  const handleClearDoneShopping = async () => {
    if (clearingDone || !isOnline || doneShopping.length === 0) return;
    const deletableIds = doneShopping
      .filter((i) => canManageStock || i.addedBy === user.uid)
      .map((i) => i.id);
    if (deletableIds.length === 0) return;

    setClearingDone(true);
    try {
      await clearCompletedShoppingItems(selectedMess.id, deletableIds);
      showToast(bi('কেনা আইটেম সরানো হয়েছে।', 'Done items cleared.'), 'success');
    } catch (err) {
      console.error('Clear done failed:', err);
      showToast(bi('মুছে ফেলা যায়নি।', 'Could not clear done items.'), 'error');
    } finally {
      setClearingDone(false);
    }
  };

  const shareText = formatShoppingListWhatsAppText({
    messName: selectedMess.name,
    items: mergedShoppingItems,
    lang,
  });
  const whatsAppUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const itemsForCompleteSheet =
    doneShopping.length > 0 ? doneShopping : uncheckedShopping;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] w-full h-full mx-auto px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backTarget)}
              aria-label={t('common.back')}
              className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-[#14201A] truncate">
                {bi('রান্নাঘরের মজুদ ও তালিকা', 'Kitchen Stock & List')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          {canManageStock && activeTab === 'stock' && (
            <button
              type="button"
              onClick={openAddItemModal}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{bi('নতুন', 'Add')}</span>
            </button>
          )}
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-5 space-y-4">
        {/* Segmented Switcher */}
        <div
          role="tablist"
          aria-label={bi('মজুদ বিভাগ', 'Inventory view')}
          className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stock'}
            onClick={() => switchTab('stock')}
            className={`min-h-[44px] px-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'stock'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
            }`}
          >
            <Package className="w-4 h-4 shrink-0" />
            <span className="truncate">{bi('মজুদ', 'Stock')}</span>
            {lowStockItems.length > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                  activeTab === 'stock'
                    ? 'bg-[#F97316] text-white'
                    : 'bg-[#FFF7ED] text-[#C2410C]'
                }`}
              >
                {lowStockItems.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shopping'}
            onClick={() => switchTab('shopping')}
            className={`min-h-[44px] px-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'shopping'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span className="truncate">{bi('বাজার তালিকা', 'Shopping List')}</span>
            {uncheckedShopping.length > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                  activeTab === 'shopping'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#EAF4EE] text-[#0B5D3B]'
                }`}
              >
                {uncheckedShopping.length}
              </span>
            )}
          </button>
        </div>

        {/* Dismissible-per-day Low Stock Banner */}
        {lowStockItems.length > 0 && !bannerDismissed && (
          <div className="rounded-2xl bg-[#FFF7ED] border border-[#F97316]/30 p-3.5 sm:p-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-[#9A3412]">
                  {bi(
                    `${lowStockItems.length}টি আইটেম কমে গেছে`,
                    `${lowStockItems.length} items running low`
                  )}
                </p>
                <p className="text-xs font-medium text-[#C2410C] break-words">
                  {lowStockItems
                    .slice(0, 4)
                    .map((i) => i.name)
                    .join(', ')}
                  {lowStockItems.length > 4
                    ? bi(` ও আরও ${lowStockItems.length - 4}টি`, ` +${lowStockItems.length - 4} more`)
                    : ''}
                </p>
                {activeTab === 'stock' && (
                  <button
                    type="button"
                    onClick={() => switchTab('shopping')}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-extrabold text-[#C2410C] underline underline-offset-2 cursor-pointer"
                  >
                    {bi('বাজার তালিকায় দেখুন', 'Open shopping list')}
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleDismissBanner}
              aria-label={bi('আজকের জন্য বন্ধ করুন', 'Dismiss for today')}
              className="w-9 h-9 rounded-lg hover:bg-[#F97316]/15 text-[#9A3412] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: KITCHEN STOCK */}
        {activeTab === 'stock' && (
          <div className="space-y-4">
            {!canManageStock && (
              <div className="rounded-xl bg-white border border-[#E3E9E4] px-4 py-3 text-xs sm:text-sm font-medium text-[#5B6B62]">
                {bi(
                  'শুধু ম্যানেজার বা সহ-ম্যানেজার মজুদ পরিবর্তন করতে পারবেন। আপনি সব তথ্য ও ইতিহাস দেখতে পারবেন।',
                  'Only the Manager or Co-Manager can update stock. You have view-only access.'
                )}
              </div>
            )}

            {invError ? (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center">
                <p className="text-sm font-semibold text-[#DC2626]">
                  {bi('মজুদ লোড করা যায়নি।', 'Failed to load kitchen stock.')}
                </p>
              </section>
            ) : invLoading ? (
              <div className="space-y-3 animate-pulse">
                <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4]" />
                <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4]" />
              </div>
            ) : inventoryItems.length === 0 ? (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
                  <Package className="w-7 h-7" strokeWidth={1.8} />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-extrabold text-[#14201A]">
                    {bi('এখনো কোনো মজুদ যোগ করা হয়নি', 'No kitchen stock items yet')}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5B6B62]">
                    {bi(
                      'চাল, ডাল, তেল, ডিম বা গ্যাস সিলিন্ডার যোগ করে মজুদ ট্র্যাক করুন।',
                      'Add rice, lentils, oil, eggs, or gas cylinders to track stock levels.'
                    )}
                  </p>
                </div>
                {canManageStock && (
                  <button
                    type="button"
                    onClick={openAddItemModal}
                    className="min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{bi('প্রথম আইটেম যোগ করুন', 'Add first item')}</span>
                  </button>
                )}
              </section>
            ) : (
              <>
                {groupedInventory.map((group) => (
                  <section
                    key={group.cat.id}
                    className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden"
                  >
                    <div className="px-4 sm:px-5 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4] flex items-center justify-between gap-2">
                      <h2 className="text-xs sm:text-sm font-extrabold text-[#14201A]">
                        {getCategoryLabel(group.cat.id, lang)}
                      </h2>
                      <span className="text-xs font-bold text-[#5B6B62] tabular-nums">
                        {bi(`${group.items.length}টি`, `${group.items.length}`)}
                      </span>
                    </div>

                    <div className="divide-y divide-[#E3E9E4]">
                      {group.items.map((item) => {
                        const low = isLowStock(item);
                        const unitLabel = getUnitLabel(item.unit, lang);
                        const updatedStr = formatTimestampDhakaDateTime(item.updatedAt);

                        return (
                          <div key={item.id} className="p-4 sm:p-5 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-base font-extrabold text-[#14201A] break-words">
                                    {item.name}
                                  </span>
                                  {low && (
                                    <span className="rounded-full bg-[#FFF7ED] border border-[#F97316]/30 text-[#C2410C] px-2.5 py-0.5 text-[11px] font-bold">
                                      {bi('কম আছে', 'Low')}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 text-xs font-medium text-[#5B6B62] tabular-nums">
                                  {bi('ন্যূনতম সীমা', 'Low limit')}:{' '}
                                  {formatQty(item.threshold)} {unitLabel}
                                  {item.approxUnitPrice
                                    ? ` · ${bi('আনুমানিক দাম', 'Est.')}: ${formatTaka(item.approxUnitPrice)}/${unitLabel}`
                                    : ''}
                                </div>
                                <div className="mt-1 text-[11px] text-[#5B6B62]">
                                  {item.updatedByName}
                                  {updatedStr ? ` · ${updatedStr}` : ''}
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <div
                                  className={`text-lg sm:text-xl font-extrabold tabular-nums ${
                                    low ? 'text-[#C2410C]' : 'text-[#0B5D3B]'
                                  }`}
                                >
                                  {formatQty(item.quantity)}
                                </div>
                                <div className="text-xs font-bold text-[#5B6B62]">
                                  {unitLabel}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              {canManageStock ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openAdjustModal(item, 'out')}
                                    disabled={item.quantity <= 0}
                                    className="min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#FFF7ED] hover:border-[#F97316]/40 text-[#14201A] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                                  >
                                    <Minus className="w-4 h-4 text-[#F97316]" />
                                    <span>{bi('ব্যবহার', 'Use')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openAdjustModal(item, 'in')}
                                    className="min-h-[44px] px-3.5 rounded-xl bg-[#EAF4EE] hover:bg-[#0B5D3B] text-[#0B5D3B] hover:text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    <Plus className="w-4 h-4" />
                                    <span>{bi('যোগ', 'Add')}</span>
                                  </button>
                                </div>
                              ) : (
                                <span />
                              )}

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setHistoryItem(item)}
                                  aria-label={bi('ইতিহাস দেখুন', 'View history')}
                                  className="min-h-[44px] px-3 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <History className="w-4 h-4" />
                                  <span>{bi('ইতিহাস', 'Logs')}</span>
                                </button>
                                {canManageStock && (
                                  <button
                                    type="button"
                                    onClick={() => openEditItemModal(item)}
                                    aria-label={bi('সম্পাদনা', 'Edit')}
                                    className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}

                {/* Manager-only Approximate Stock Value Report */}
                {isActiveManager && (
                  <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                          <Wallet className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <h2 className="text-sm sm:text-base font-extrabold text-[#14201A]">
                            {bi(
                              'মজুদ মূল্য রিপোর্ট (আনুমানিক)',
                              'Stock Value Report (Approx.)'
                            )}
                          </h2>
                          <p className="text-xs text-[#5B6B62]">
                            {bi(
                              'শুধু ম্যানেজারের জন্য — মাস শেষের হিসাবে যুক্ত হয় না',
                              'Manager only — excluded from month-end Hisab'
                            )}
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-bold text-[#5B6B62] shrink-0">
                        {bi('আনুমানিক', 'Approx.')}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-[#5B6B62]">
                          {bi(
                            `মূল্য দেওয়া আইটেম (${stockValueSummary.pricedItemsCount}/${stockValueSummary.totalItemsCount})`,
                            `Priced items (${stockValueSummary.pricedItemsCount}/${stockValueSummary.totalItemsCount})`
                          )}
                        </div>
                        <div className="text-xs text-[#5B6B62] mt-0.5">
                          {bi('বর্তমান মজুদের আনুমানিক মূল্য', 'Estimated value on hand')}
                        </div>
                      </div>
                      <div className="text-xl sm:text-2xl font-extrabold text-[#0B5D3B] tabular-nums">
                        {formatTaka(stockValueSummary.totalApproxValue)}
                      </div>
                    </div>

                    {stockValueSummary.unpricedItems.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-[#5B6B62]">
                          {bi(
                            'দাম দেওয়া হয়নি (মোট মূল্যে ধরা হয়নি):',
                            'Price not set (excluded from total):'
                          )}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {stockValueSummary.unpricedItems.map((u) => (
                            <span
                              key={u.id}
                              className="rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-xs font-semibold text-[#5B6B62]"
                            >
                              {u.name} — {bi('দাম দেওয়া হয়নি', 'No price')}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: SMART SHOPPING LIST */}
        {activeTab === 'shopping' && (
          <div className="space-y-4">
            {/* Auto-suggested low-stock items */}
            {suggestions.length > 0 && isActiveMember && (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-[#FFF7ED] border-b border-[#F97316]/20 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-[#F97316] shrink-0" />
                    <h2 className="text-xs sm:text-sm font-extrabold text-[#9A3412] truncate">
                      {bi(
                        'কম মজুদ — কেনার প্রস্তাব',
                        'Low Stock — Suggested to Buy'
                      )}
                    </h2>
                  </div>
                  <span className="text-xs font-bold text-[#C2410C] tabular-nums shrink-0">
                    {suggestions.length}
                  </span>
                </div>

                <div className="divide-y divide-[#E3E9E4]">
                  {suggestions.map(({ item, suggestedQty, alreadyInList }) => {
                    const unitLabel = getUnitLabel(item.unit, lang);
                    const draft = suggestionQtyDrafts[item.id] ?? String(suggestedQty);
                    const isBusy = addingSuggestionId === item.id;

                    return (
                      <div
                        key={item.id}
                        className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-extrabold text-[#14201A] truncate">
                            {item.name}
                          </div>
                          <div className="text-xs text-[#5B6B62] tabular-nums">
                            {bi('বাকি আছে', 'Left')}: {formatQty(item.quantity)} {unitLabel} ·{' '}
                            {bi('সীমা', 'Limit')}: {formatQty(item.threshold)} {unitLabel}
                          </div>
                        </div>

                        {alreadyInList ? (
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 shrink-0">
                            <Check className="w-3.5 h-3.5" />
                            <span>{bi('তালিকায় আছে', 'In list')}</span>
                          </span>
                        ) : (
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={draft}
                                onChange={(e) =>
                                  setSuggestionQtyDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: sanitizePositiveDecimal(e.target.value),
                                  }))
                                }
                                aria-label={`${item.name} suggested quantity`}
                                className="w-16 min-h-[44px] px-2 rounded-xl border border-[#E3E9E4] text-right text-sm font-bold tabular-nums text-[#14201A]"
                              />
                              <span className="text-xs font-semibold text-[#5B6B62]">
                                {unitLabel}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy || !isOnline}
                              onClick={() => void handleAddSuggestion(item, suggestedQty)}
                              className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Plus className="w-4 h-4" />
                              )}
                              <span>{bi('যোগ করুন', 'Add')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Share + Complete Actions */}
            {mergedShoppingItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyShoppingText()}
                  className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#14201A] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-[#0B5D3B]" />
                  <span>{bi('তালিকা কপি করুন', 'Copy list')}</span>
                </button>

                <a
                  href={whatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#0B5D3B] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  <span>{bi('WhatsApp-এ পাঠান', 'Send on WhatsApp')}</span>
                </a>

                {isActiveMember && (
                  <button
                    type="button"
                    onClick={() => setCompleteSheetOpen(true)}
                    disabled={!isOnline}
                    className="ml-auto min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>
                      {doneShopping.length > 0
                        ? bi(
                            `কেনা শেষ (${doneShopping.length})`,
                            `Finish shopping (${doneShopping.length})`
                          )
                        : bi('কেনা শেষ', 'Finish shopping')}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Add manual item */}
            {isActiveMember && (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4">
                <form onSubmit={handleAddManualShopping} className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      required
                      maxLength={BAZAR_CONSTRAINTS.SHOPPING_TEXT_MAX}
                      value={newShopText}
                      onChange={(e) => setNewShopText(e.target.value)}
                      disabled={addingShop}
                      placeholder={bi(
                        'কী কিনতে হবে লিখুন (যেমন: পেঁয়াজ)...',
                        'Add item (e.g. Onions)...'
                      )}
                      className="flex-1 min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-medium text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                    <input
                      type="text"
                      maxLength={BAZAR_CONSTRAINTS.SHOPPING_QTY_MAX}
                      value={newShopQty}
                      onChange={(e) => setNewShopQty(e.target.value)}
                      disabled={addingShop}
                      placeholder={bi('পরিমাণ (যেমন: 2 কেজি)', 'Qty (e.g. 2 kg)')}
                      className="sm:w-40 min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-medium text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                    <button
                      type="submit"
                      disabled={addingShop || !newShopText.trim()}
                      className="min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-55 cursor-pointer"
                    >
                      {addingShop ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                      <span>{bi('যোগ করুন', 'Add')}</span>
                    </button>
                  </div>
                </form>
              </section>
            )}

            {/* Live checklist */}
            {shopLoading ? (
              <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
            ) : mergedShoppingItems.length === 0 ? (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center space-y-2">
                <CheckSquare className="w-10 h-10 mx-auto text-[#0B5D3B]" />
                <p className="text-sm font-bold text-[#14201A]">
                  {bi('বাজার তালিকা খালি আছে।', 'Shopping list is empty.')}
                </p>
                <p className="text-xs text-[#5B6B62]">
                  {bi(
                    'সব সদস্য লাইভ এই তালিকায় আইটেম যোগ বা টিক দিতে পারবেন।',
                    'Active members can add and check off items live here.'
                  )}
                </p>
              </section>
            ) : (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4] flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-[#14201A] tabular-nums">
                    {bi(
                      `বাকি: ${uncheckedShopping.length}টি · কেনা হয়েছে: ${doneShopping.length}টি`,
                      `To buy: ${uncheckedShopping.length} · Done: ${doneShopping.length}`
                    )}
                  </span>
                  {doneShopping.length > 0 &&
                    doneShopping.some((i) => canManageStock || i.addedBy === user.uid) && (
                      <button
                        type="button"
                        onClick={() => void handleClearDoneShopping()}
                        disabled={clearingDone || !isOnline}
                        className="text-xs font-bold text-[#DC2626] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {bi('কেনা মুছুন', 'Clear done')}
                      </button>
                    )}
                </div>

                <div className="divide-y divide-[#E3E9E4]">
                  {mergedShoppingItems.map((item) => {
                    const canDelete = canManageStock || item.addedBy === user.uid;
                    const busy = busyShopId === item.id;

                    return (
                      <div
                        key={item.id}
                        className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          disabled={!isActiveMember || busy}
                          onClick={() => void handleToggleShop(item)}
                          className="flex-1 min-w-0 min-h-[44px] flex items-center gap-3 text-left cursor-pointer disabled:cursor-default"
                        >
                          <span
                            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                              item.done
                                ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                                : 'bg-white border-[#CBD5E1]'
                            }`}
                          >
                            {item.done && <Check className="w-4 h-4" strokeWidth={3} />}
                          </span>

                          <div className="min-w-0">
                            <div
                              className={`text-sm sm:text-[15px] font-bold break-words ${
                                item.done
                                  ? 'line-through text-[#5B6B62]'
                                  : 'text-[#14201A]'
                              }`}
                            >
                              {item.text}
                              {item.quantityNote ? (
                                <span className="ml-1.5 font-semibold text-[#0B5D3B]">
                                  ({item.quantityNote})
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-[#5B6B62]">
                              {item.addedByName}
                              {item.done && item.doneByName
                                ? ` · ${bi('কিনেছেন', 'Checked by')} ${item.doneByName}`
                                : ''}
                            </div>
                          </div>
                        </button>

                        {canDelete && (
                          <button
                            type="button"
                            disabled={busy || !isOnline}
                            onClick={() => void handleDeleteShop(item)}
                            aria-label={bi('মুছুন', 'Delete')}
                            className="w-11 h-11 rounded-xl hover:bg-[#FEF2F2] text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Add / Edit Inventory Item Modal */}
      {itemModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingItem ? bi('আইটেম সম্পাদনা', 'Edit item') : bi('নতুন মজুদ আইটেম', 'Add stock item')}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between">
              <h2 className="text-base sm:text-lg font-extrabold text-[#14201A]">
                {editingItem
                  ? bi('আইটেম সম্পাদনা', 'Edit stock item')
                  : bi('নতুন মজুদ আইটেম', 'Add stock item')}
              </h2>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                disabled={itemSaving || deletingItem}
                aria-label={t('common.close')}
                className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="flex-1 overflow-y-auto p-5 space-y-4">
              {!editingItem && (
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[#5B6B62]">
                    {bi('দ্রুত বাছাই', 'Quick pick')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_INVENTORY_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] hover:bg-[#EAF4EE] hover:border-[#0B5D3B]/40 text-xs font-bold text-[#14201A] cursor-pointer"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {itemFormError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{itemFormError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="inv-item-name"
                  className="block text-sm font-bold text-[#14201A] mb-1.5"
                >
                  {bi('আইটেমের নাম', 'Item name')} <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  id="inv-item-name"
                  type="text"
                  required
                  maxLength={INVENTORY_CONSTRAINTS.NAME_MAX}
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  disabled={itemSaving}
                  placeholder={bi('যেমন: মিনিকেট চাল', 'e.g. Miniket Rice')}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="inv-item-cat"
                    className="block text-sm font-bold text-[#14201A] mb-1.5"
                  >
                    {bi('ধরন', 'Category')}
                  </label>
                  <select
                    id="inv-item-cat"
                    value={itemCategory}
                    onChange={(e) => setItemCategory(e.target.value as InventoryCategory)}
                    disabled={itemSaving}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  >
                    {INVENTORY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'en' ? c.en : c.bn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inv-item-unit"
                    className="block text-sm font-bold text-[#14201A] mb-1.5"
                  >
                    {bi('একক', 'Unit')}
                  </label>
                  <select
                    id="inv-item-unit"
                    value={itemUnit}
                    onChange={(e) => setItemUnit(e.target.value as InventoryUnit)}
                    disabled={itemSaving}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  >
                    {INVENTORY_UNITS.map((u) => (
                      <option key={u.id} value={u.id}>
                        {lang === 'en' ? u.en : u.bn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!editingItem && (
                  <div>
                    <label
                      htmlFor="inv-item-qty"
                      className="block text-sm font-bold text-[#14201A] mb-1.5"
                    >
                      {bi('বর্তমান মজুদ', 'Opening quantity')}
                    </label>
                    <input
                      id="inv-item-qty"
                      type="text"
                      inputMode="decimal"
                      value={itemQtyRaw}
                      onChange={(e) => setItemQtyRaw(sanitizePositiveDecimal(e.target.value))}
                      disabled={itemSaving}
                      className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                  </div>
                )}

                <div className={editingItem ? 'sm:col-span-1' : ''}>
                  <label
                    htmlFor="inv-item-threshold"
                    className="block text-sm font-bold text-[#14201A] mb-1.5"
                  >
                    {bi('কম মজুদের সীমা', 'Low-stock threshold')}
                  </label>
                  <input
                    id="inv-item-threshold"
                    type="text"
                    inputMode="decimal"
                    value={itemThresholdRaw}
                    onChange={(e) =>
                      setItemThresholdRaw(sanitizePositiveDecimal(e.target.value))
                    }
                    disabled={itemSaving}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>

                <div className={editingItem ? 'sm:col-span-1' : 'sm:col-span-2'}>
                  <label
                    htmlFor="inv-item-price"
                    className="block text-sm font-bold text-[#14201A] mb-1.5"
                  >
                    {bi('আনুমানিক একক দাম (৳, ঐচ্ছিক)', 'Approx. unit price (৳, optional)')}
                  </label>
                  <input
                    id="inv-item-price"
                    type="text"
                    inputMode="decimal"
                    value={itemPriceRaw}
                    onChange={(e) => setItemPriceRaw(sanitizePositiveDecimal(e.target.value))}
                    disabled={itemSaving}
                    placeholder={bi('ফাঁকা রাখলে "দাম দেওয়া হয়নি" দেখাবে', 'Optional — blank if unknown')}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>
              </div>

              {editingItem && !confirmDeleteOpen && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="text-xs font-bold text-[#DC2626] hover:underline cursor-pointer"
                >
                  {bi('এই আইটেমটি মুছে ফেলুন', 'Delete this item')}
                </button>
              )}

              {editingItem && confirmDeleteOpen && (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#DC2626]">
                    {bi('নিশ্চিতভাবে মুছবেন?', 'Confirm delete?')}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="min-h-[36px] px-3 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A] cursor-pointer"
                    >
                      {bi('না', 'No')}
                    </button>
                    <button
                      type="button"
                      disabled={deletingItem}
                      onClick={() => void handleDeleteItem()}
                      className="min-h-[36px] px-3 rounded-lg bg-[#DC2626] text-white text-xs font-bold cursor-pointer"
                    >
                      {deletingItem ? '...' : bi('মুছুন', 'Delete')}
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2 flex flex-col-reverse sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  disabled={itemSaving}
                  className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-bold text-sm cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={itemSaving || !isOnline}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {itemSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('common.save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Stock Quantity Modal */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={bi('মজুদ সমন্বয়', 'Adjust stock')}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#14201A] truncate">
                  {adjustTarget.item.name}
                </h2>
                <p className="text-xs text-[#5B6B62] tabular-nums">
                  {bi('বর্তমান মজুদ', 'Current')}: {formatQty(adjustTarget.item.quantity)}{' '}
                  {getUnitLabel(adjustTarget.item.unit, lang)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                disabled={adjustSaving}
                aria-label={t('common.close')}
                className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdjust} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdjustTarget((prev) =>
                      prev ? { ...prev, direction: 'in' } : null
                    );
                    setAdjustError(null);
                  }}
                  className={`min-h-[44px] rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    adjustTarget.direction === 'in'
                      ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                      : 'bg-white border-[#E3E9E4] text-[#14201A]'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{bi('যোগ করুন', 'Add stock')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustTarget((prev) =>
                      prev ? { ...prev, direction: 'out' } : null
                    );
                    setAdjustError(null);
                  }}
                  className={`min-h-[44px] rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    adjustTarget.direction === 'out'
                      ? 'bg-[#F97316] border-[#F97316] text-white'
                      : 'bg-white border-[#E3E9E4] text-[#14201A]'
                  }`}
                >
                  <Minus className="w-4 h-4" />
                  <span>{bi('ব্যবহার', 'Use stock')}</span>
                </button>
              </div>

              {adjustError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{adjustError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="adjust-qty"
                  className="block text-sm font-bold text-[#14201A] mb-1.5"
                >
                  {bi(
                    `পরিমাণ (${getUnitLabel(adjustTarget.item.unit, lang)})`,
                    `Quantity (${getUnitLabel(adjustTarget.item.unit, lang)})`
                  )}
                </label>
                <input
                  id="adjust-qty"
                  type="text"
                  inputMode="decimal"
                  required
                  value={adjustQtyRaw}
                  onChange={(e) => {
                    setAdjustQtyRaw(sanitizePositiveDecimal(e.target.value));
                    setAdjustError(null);
                  }}
                  disabled={adjustSaving}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-lg font-extrabold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {['0.5', '1', '2', '5'].map((step) => (
                    <button
                      key={step}
                      type="button"
                      onClick={() => {
                        setAdjustQtyRaw(step);
                        setAdjustError(null);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] text-xs font-bold tabular-nums text-[#14201A] hover:bg-[#EAF4EE] cursor-pointer"
                    >
                      {step} {getUnitLabel(adjustTarget.item.unit, lang)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="adjust-reason"
                  className="block text-sm font-bold text-[#14201A] mb-1.5"
                >
                  {bi('কারণ / নোট (ঐচ্ছিক)', 'Reason / note (optional)')}
                </label>
                <input
                  id="adjust-reason"
                  type="text"
                  maxLength={INVENTORY_CONSTRAINTS.REASON_MAX}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  disabled={adjustSaving}
                  placeholder={
                    adjustTarget.direction === 'out'
                      ? bi('যেমন: দুপুরের রান্না', 'e.g. Lunch cooking')
                      : bi('যেমন: নতুন কেনা হয়েছে', 'e.g. Restocked')
                  }
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div className="pt-1 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  disabled={adjustSaving}
                  className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] font-bold text-sm text-[#14201A] cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={adjustSaving || !isOnline}
                  className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {adjustSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('common.save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Item History Logs Sheet */}
      {historyItem && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={bi('মজুদ পরিবর্তনের ইতিহাস', 'Stock history')}
        >
          <div className="w-full sm:max-w-lg max-h-[86dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#14201A] truncate">
                  {historyItem.name} — {bi('ইতিহাস', 'Logs')}
                </h2>
                <p className="text-xs text-[#5B6B62]">
                  {bi('প্রতিটি যোগ ও ব্যবহারের তালিকা', 'Every stock change record')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryItem(null)}
                aria-label={t('common.close')}
                className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E3E9E4]">
              {historyLoading ? (
                <div className="p-6 text-center text-sm text-[#5B6B62]">
                  {t('common.loading')}
                </div>
              ) : historyLogs.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#5B6B62]">
                  {bi('কোনো পরিবর্তনের ইতিহাস নেই।', 'No history logs yet.')}
                </div>
              ) : (
                historyLogs.map((log) => {
                  const unitLabel = getUnitLabel(log.unit, lang);
                  const tsLabel = formatTimestampDhakaDateTime(log.createdAt);
                  return (
                    <div key={log.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-bold text-[#14201A]">
                          {log.reason || (log.direction === 'in' ? bi('যোগ', 'Added') : bi('ব্যবহার', 'Used'))}
                        </div>
                        <div className="text-xs text-[#5B6B62] tabular-nums">
                          {formatQty(log.previousQty)} → {formatQty(log.nextQty)} {unitLabel}
                        </div>
                        <div className="text-[11px] text-[#5B6B62]">
                          {log.actorName}
                          {tsLabel ? ` · ${tsLabel}` : ''}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums shrink-0 ${
                          log.direction === 'in'
                            ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                            : 'bg-[#FFF7ED] text-[#C2410C]'
                        }`}
                      >
                        {log.direction === 'in' ? '+' : '−'}
                        {formatQty(log.delta)} {unitLabel}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Shopping Complete -> Draft Bazar Modal */}
      <ShoppingCompleteSheet
        open={completeSheetOpen}
        messId={selectedMess.id}
        messName={selectedMess.name}
        actorUid={user.uid}
        actorName={myDisplayName}
        canManageStock={canManageStock}
        approvalRequired={selectedMess.bazarSettings.approvalRequired}
        members={members}
        selectedShoppingItems={itemsForCompleteSheet}
        inventoryItems={inventoryItems}
        onClose={() => setCompleteSheetOpen(false)}
        onSaved={() => {
          // Live subscriptions refresh automatically
        }}
      />
    </div>
  );
};
