import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  ClipboardList,
  Copy,
  Loader2,
  Package,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { ShoppingCompleteSheet } from '../components/ShoppingCompleteSheet';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTimestampDhakaDateTime } from '../lib/dateUtils';
import {
  BAZAR_CONSTRAINTS,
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
  formatQty,
  formatShoppingListWhatsAppText,
  getUnitLabel,
  roundQty,
  type InventoryItem,
} from '../lib/inventoryEngine';
import { subscribeInventoryItems } from '../lib/inventoryService';
import { generateClientEntryId } from '../lib/offlineSyncEngine';

export const ShoppingListPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, messesLoading } = useMess();
  const { isOnline, outboxItems, enqueueOfflineWrite } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [items, setItems] = useState<ShoppingListItem[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [newText, setNewText] = useState('');
  const [newQty, setNewQty] = useState('');
  const [adding, setAdding] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [suggestionQtyDrafts, setSuggestionQtyDrafts] = useState<Record<string, string>>({});
  const [addingSuggestionId, setAddingSuggestionId] = useState<string | null>(null);
  const [completeSheetOpen, setCompleteSheetOpen] = useState(false);

  const subscribeLive = useCallback(() => {
    if (!selectedMess) return () => {};
    setLoading(true);
    setLoadError(false);
    const unsubShop = subscribeShoppingList(
      selectedMess.id,
      (list) => {
        setItems(list);
        setLoading(false);
      },
      () => {
        setLoadError(true);
        setLoading(false);
      }
    );
    const unsubInv = subscribeInventoryItems(
      selectedMess.id,
      (list) => setInventoryItems(list),
      () => {}
    );
    return () => {
      unsubShop();
      unsubInv();
    };
  }, [selectedMess]);

  useEffect(() => {
    const unsub = subscribeLive();
    return () => unsub();
  }, [subscribeLive]);

  const myDisplayName = useMemo(() => {
    if (user) {
      const memberRec = members.find((m) => m.uid === user.uid);
      if (memberRec?.name) return memberRec.name;
    }
    return profile?.name || user?.displayName || 'সদস্য';
  }, [members, user, profile?.name]);

  const mergedItems = useMemo(() => {
    if (!selectedMess) return items;
    const byId = new Map<string, ShoppingListItem>();
    for (const item of items) {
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
    return Array.from(byId.values());
  }, [items, outboxItems, selectedMess]);

  const sortedItems = useMemo(() => sortShoppingList(mergedItems), [mergedItems]);
  const uncheckedItems = useMemo(
    () => sortedItems.filter((i) => !i.done),
    [sortedItems]
  );
  const doneItems = useMemo(
    () => sortedItems.filter((i) => i.done),
    [sortedItems]
  );
  const suggestions = useMemo(
    () => buildLowStockSuggestions(inventoryItems, sortedItems),
    [inventoryItems, sortedItems]
  );

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-36 rounded-lg bg-[#EAF4EE] animate-pulse" />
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
  const canManageStock = isActiveManager || (isActiveMember && selectedMess.myIsHelper);
  const messQuery = '';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActiveMember || adding) return;

    const trimmed = newText.trim();
    if (!trimmed) return;

    const clientId = generateClientEntryId('shop');
    if (!isOnline) {
      enqueueOfflineWrite({
        id: clientId,
        kind: 'shopping_add',
        messId: selectedMess.id,
        text: trimmed,
        quantityNote: newQty.trim() ? newQty.trim() : null,
        addedBy: user.uid,
        addedByName: myDisplayName,
        createdAtMs: Date.now(),
      });
      setNewText('');
      setNewQty('');
      showToast(bi('অফলাইনে সেভ হয়েছে — নেট এলে sync হবে', 'Saved offline — will sync online'));
      return;
    }

    setAdding(true);
    try {
      const created = await addShoppingItem({
        clientId,
        messId: selectedMess.id,
        uid: user.uid,
        userName: myDisplayName,
        text: trimmed,
        quantityNote: newQty,
      });
      setItems((prev) => sortShoppingList([created, ...prev]));
      setNewText('');
      setNewQty('');
    } catch (err) {
      console.error('Failed to add shopping item:', err);
      showToast(bi('আইটেম যোগ করা যায়নি। আবার চেষ্টা করুন।', 'Could not add item. Try again.'));
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (item: ShoppingListItem) => {
    if (!isActiveMember || busyItemId) return;
    const nextDone = !item.done;

    if (!isOnline) {
      enqueueOfflineWrite({
        id: `shop_toggle_${selectedMess.id}_${item.id}`,
        kind: 'shopping_toggle',
        messId: selectedMess.id,
        itemId: item.id,
        nextDone,
        actorUid: user.uid,
        actorName: myDisplayName,
        createdAtMs: Date.now(),
      });
      return;
    }

    setBusyItemId(item.id);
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
      showToast(bi('বদল সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save change. Try again.'));
    } finally {
      setBusyItemId(null);
    }
  };

  const handleAddSuggestion = async (item: InventoryItem, defaultQty: number) => {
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
        bi(`${item.name} তালিকায় যোগ হয়েছে।`, `${item.name} added to list.`),
        'success'
      );
    } catch (err) {
      console.error('Add suggestion failed:', err);
      showToast(bi('আইটেম যোগ করা যায়নি।', 'Could not add item.'), 'error');
    } finally {
      setAddingSuggestionId(null);
    }
  };

  const handleCopyList = async () => {
    const text = formatShoppingListWhatsAppText({
      messName: selectedMess.name,
      items: sortedItems,
      lang,
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast(bi('বাজার তালিকা কপি হয়েছে।', 'Shopping list copied.'), 'success');
    } catch {
      showToast(bi('কপি করা যায়নি।', 'Could not copy.'), 'error');
    }
  };

  const handleDelete = async (item: ShoppingListItem) => {
    const canDelete =
      isActiveManager || (isActiveMember && item.addedBy === user.uid);
    if (!canDelete || busyItemId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }

    setBusyItemId(item.id);
    try {
      await deleteShoppingItem(selectedMess.id, item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (err) {
      console.error('Delete shopping item failed:', err);
      showToast(bi('মুছে ফেলা যায়নি। আবার চেষ্টা করুন।', 'Could not delete. Try again.'));
    } finally {
      setBusyItemId(null);
    }
  };

  const handleClearCompleted = async () => {
    if (!isActiveManager || clearing || doneItems.length === 0) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setClearing(true);
    try {
      const ids = doneItems.map((i) => i.id);
      await clearCompletedShoppingItems(selectedMess.id, ids);
      setItems((prev) => prev.filter((i) => !i.done));
      setClearModalOpen(false);
      showToast(bi('কেনা জিনিস মুছে ফেলা হয়েছে ✓', 'Purchased items cleared ✓'));
    } catch (err) {
      console.error('Clear completed failed:', err);
      showToast(bi('মুছে ফেলা যায়নি। আবার চেষ্টা করুন।', 'Could not clear items. Try again.'));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/bazar${messQuery}`)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {t('home.shoppingList')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate tabular-nums">
                {selectedMess.name}
                {items.length > 0 &&
                  ` · ${bi(`${uncheckedItems.length}টি বাকি`, `${uncheckedItems.length} left`)}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigate(`/app/inventory${messQuery}`, {
                  state: { backTo: `/app/shopping-list${messQuery}` },
                })
              }
              className="min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] hover:bg-[#0B5D3B] text-[#0B5D3B] hover:text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Package className="w-4 h-4" />
              <span>{bi('মজুদ', 'Stock')}</span>
            </button>
            {isActiveManager && doneItems.length > 0 && (
              <button
                type="button"
                onClick={() => setClearModalOpen(true)}
                className="min-h-[40px] px-3 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-bold shrink-0 transition-colors cursor-pointer"
              >
                {bi('কেনা মুছুন', 'Clear bought')}
              </button>
            )}
          </div>
        </div>
      </header>

      <OfflineBanner />

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 py-6 pb-36 space-y-5">
        {/* Auto-suggested Low-Stock Items */}
        {suggestions.length > 0 && isActiveMember && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-4 py-3 bg-[#FFF7ED] border-b border-[#F97316]/20 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#F97316] shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-[#9A3412] truncate">
                  {bi('কম মজুদ — কেনার প্রস্তাব', 'Low Stock — Suggested to Buy')}
                </span>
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
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#14201A] truncate">
                        {item.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] tabular-nums">
                        {bi('বাকি', 'Left')}: {formatQty(item.quantity)} {unitLabel}
                      </div>
                    </div>
                    {alreadyInList ? (
                      <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-bold inline-flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        <span>{bi('তালিকায় আছে', 'In list')}</span>
                      </span>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draft}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^\d.]/g, '');
                            setSuggestionQtyDrafts((prev) => ({
                              ...prev,
                              [item.id]: cleaned,
                            }));
                          }}
                          className="w-16 min-h-[40px] px-2 rounded-xl border border-[#E3E9E4] text-right text-sm font-bold tabular-nums text-[#14201A]"
                        />
                        <span className="text-xs font-semibold text-[#5B6B62]">
                          {unitLabel}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy || !isOnline}
                          onClick={() => void handleAddSuggestion(item, suggestedQty)}
                          className="min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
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

        {/* Share + Finish Shopping Actions */}
        {sortedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyList()}
              className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#14201A] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-4 h-4 text-[#0B5D3B]" />
              <span>{bi('কপি করুন', 'Copy list')}</span>
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                formatShoppingListWhatsAppText({
                  messName: selectedMess.name,
                  items: sortedItems,
                  lang,
                })
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#0B5D3B] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" />
              <span>{bi('WhatsApp-এ পাঠান', 'WhatsApp')}</span>
            </a>
            {isActiveMember && (
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => setCompleteSheetOpen(true)}
                className="ml-auto min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {doneItems.length > 0
                    ? bi(`কেনা শেষ (${doneItems.length})`, `Finish shopping (${doneItems.length})`)
                    : bi('কেনা শেষ', 'Finish shopping')}
                </span>
              </button>
            )}
          </div>
        )}

        {loadError ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center space-y-3">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#DC2626]">
              <AlertCircle className="w-4 h-4" />
              <span>
                {bi('বাজারের লিস্ট লোড করা যায়নি। আবার চেষ্টা করুন।', 'Could not load shopping list. Please try again.')}
              </span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => subscribeLive()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer"
              >
                {t('common.retry')}
              </button>
            </div>
          </section>
        ) : loading ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-16 rounded-2xl bg-white border border-[#E3E9E4]" />
            <div className="h-16 rounded-2xl bg-white border border-[#E3E9E4]" />
          </div>
        ) : sortedItems.length === 0 ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mb-4">
              <ClipboardList className="w-7 h-7" strokeWidth={1.9} />
            </div>
            <p className="text-base font-bold text-[#14201A]">
              {bi('লিস্ট খালি। যা লাগবে লিখে রাখুন।', 'List is empty. Add items needed.')}
            </p>
          </section>
        ) : (
          <>
            {/* Unchecked Items */}
            {uncheckedItems.length > 0 && (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
                {uncheckedItems.map((item) => {
                  const isBusy = busyItemId === item.id;
                  const canDelete =
                    isActiveManager ||
                    (isActiveMember && item.addedBy === user.uid);
                  return (
                    <div
                      key={item.id}
                      className="px-4 py-3.5 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        disabled={!isActiveMember || isBusy}
                        onClick={() => void handleToggle(item)}
                        className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer disabled:cursor-default"
                      >
                        <span className="mt-0.5 w-6 h-6 rounded-lg border-2 border-[#0B5D3B]/45 bg-white flex items-center justify-center shrink-0">
                          {isBusy && (
                            <Loader2 className="w-3.5 h-3.5 text-[#0B5D3B] animate-spin" />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-base font-bold text-[#14201A] break-words">
                            {item.text}
                            {item.quantityNote && (
                              <span className="ml-2 text-sm font-semibold text-[#0B5D3B]">
                                ({item.quantityNote})
                              </span>
                            )}
                          </span>
                          <span className="block mt-0.5 text-xs font-medium text-[#5B6B62]">
                            {bi('যোগ করেছেন:', 'Added by:')} {item.addedByName}
                          </span>
                        </span>
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={bi('মুছে ফেলুন', 'Delete')}
                          onClick={() => void handleDelete(item)}
                          className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#FEF2F2] hover:text-[#DC2626] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            )}

            {/* Checked Items (sunk to bottom, struck through, who checked & when) */}
            {doneItems.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 text-xs font-bold text-[#5B6B62] tabular-nums">
                  {bi(`কেনা হয়েছে (${doneItems.length})`, `Purchased (${doneItems.length})`)}
                </div>
                <div className="rounded-2xl bg-white/80 border border-[#E3E9E4] divide-y divide-[#E3E9E4] overflow-hidden">
                  {doneItems.map((item) => {
                    const isBusy = busyItemId === item.id;
                    const canDelete =
                      isActiveManager ||
                      (isActiveMember && item.addedBy === user.uid);
                    return (
                      <div
                        key={item.id}
                        className="px-4 py-3.5 flex items-center justify-between gap-3 opacity-80"
                      >
                        <button
                          type="button"
                          disabled={!isActiveMember || isBusy}
                          onClick={() => void handleToggle(item)}
                          className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer disabled:cursor-default"
                        >
                          <span className="mt-0.5 w-6 h-6 rounded-lg bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-4 h-4" strokeWidth={2.6} />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-base font-semibold text-[#5B6B62] line-through break-words">
                              {item.text}
                              {item.quantityNote && (
                                <span className="ml-2 text-sm">
                                  ({item.quantityNote})
                                </span>
                              )}
                            </span>
                            <span className="block mt-0.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                              {bi('কিনেছেন:', 'Bought by:')} {item.doneByName ?? t('common.member')}
                              {item.doneAt &&
                                ` · ${formatTimestampDhakaDateTime(item.doneAt, lang)}`}
                            </span>
                          </span>
                        </button>

                        {canDelete && (
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={bi('মুছে ফেলুন', 'Delete')}
                            onClick={() => void handleDelete(item)}
                            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#FEF2F2] hover:text-[#DC2626] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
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
          </>
        )}
      </main>

      {/* Bottom-Pinned Add Item Bar (Active Members Only) */}
      {isActiveMember && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E3E9E4] pb-safe">
          <form
            onSubmit={handleAdd}
            className="max-w-[1280px] mx-auto px-4 py-3 flex items-center gap-2"
          >
            <input
              type="text"
              maxLength={BAZAR_CONSTRAINTS.SHOPPING_TEXT_MAX}
              placeholder={bi('কী লাগবে? (যেমন: পেঁয়াজ)', 'What is needed? (e.g. Onions)')}
              value={newText}
              disabled={adding}
              onChange={(e) => setNewText(e.target.value)}
              className="flex-1 min-w-0 min-h-[48px] px-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm sm:text-base text-[#14201A] placeholder:text-[#5B6B62]/70 focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
            />
            <input
              type="text"
              maxLength={BAZAR_CONSTRAINTS.SHOPPING_QTY_MAX}
              placeholder={bi('পরিমাণ', 'Qty')}
              value={newQty}
              disabled={adding}
              onChange={(e) => setNewQty(e.target.value)}
              className="w-24 sm:w-28 min-h-[48px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm text-[#14201A] placeholder:text-[#5B6B62]/70 focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
            />
            <button
              type="submit"
              disabled={adding || !newText.trim()}
              aria-label={bi('যোগ করুন', 'Add')}
              className="min-w-[48px] min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold inline-flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            >
              {adding ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Plus className="w-5 h-5" strokeWidth={2.5} />
              )}
            </button>
          </form>
        </div>
      )}

      {/* In-App Confirmation Modal for Clearing Completed Items */}
      {clearModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !clearing) {
              setClearModalOpen(false);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('কেনা জিনিস মুছবেন?', 'Clear purchased items?')}
            </h2>
            <p className="text-sm text-[#5B6B62] tabular-nums">
              {bi(
                `কেনা হয়ে যাওয়া ${doneItems.length}টি আইটেম লিস্ট থেকে মুছে ফেলা হবে।`,
                `${doneItems.length} purchased items will be removed from the list.`
              )}
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleClearCompleted()}
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {clearing && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('মুছে ফেলুন', 'Remove')}</span>
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => setClearModalOpen(false)}
                className="flex-1 min-h-[46px] px-4 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Draft Bazar Confirmation Modal from Shopping List */}
      <ShoppingCompleteSheet
        open={completeSheetOpen}
        messId={selectedMess.id}
        messName={selectedMess.name}
        actorUid={user.uid}
        actorName={myDisplayName}
        canManageStock={canManageStock}
        approvalRequired={selectedMess.bazarSettings.approvalRequired}
        members={members}
        selectedShoppingItems={doneItems.length > 0 ? doneItems : uncheckedItems}
        inventoryItems={inventoryItems}
        onClose={() => setCompleteSheetOpen(false)}
        onSaved={() => {}}
      />
    </div>
  );
};
