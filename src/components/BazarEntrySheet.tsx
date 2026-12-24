import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ImagePlus,
  Loader2,
  Mic,
  Package,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  addDaysYMD,
  formatShortDayMonth,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import {
  appendQuickBazarItem,
  BAZAR_CONSTRAINTS,
  BAZAR_SOURCE_LABELS,
  formatTaka,
  getQuickBazarItems,
  sanitizeTakaTyping,
  validateBazarForm,
  type BazarEntry,
  type BazarSource,
  type BazarStockLink,
} from '../lib/bazarEngine';
import {
  createBazarEntry,
  updateBazarEntry,
} from '../lib/bazarService';
import {
  compressReceiptPhoto,
  extractReceiptDraft,
} from '../lib/receiptOcrClient';
import {
  getUnitLabel,
  roundQty,
  type InventoryItem,
} from '../lib/inventoryEngine';
import { subscribeInventoryItems } from '../lib/inventoryService';
import {
  autoLinkBazarToMatchingBooking,
  markBookingDoneWithBazar,
} from '../lib/bazarBookingService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import {
  notifyBazarNeedsApproval,
  notifyManagerBazarAddedForMember,
} from '../lib/notificationService';
import { generateClientEntryId } from '../lib/offlineSyncEngine';
import {
  buildMemberLookupById,
  type MessMember,
  type MessWithRole,
} from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';

interface BazarEntrySheetProps {
  open: boolean;
  mess: MessWithRole;
  members: MessMember[];
  actorUid: string;
  /** If provided, opens in Edit mode; otherwise Add mode */
  editingEntry: BazarEntry | null;
  /** Current viewed mess-month bounds (used as default date / min date guidance for manager) */
  viewedMonthStart: string;
  viewedMonthEnd: string;
  prefillDate?: string | null;
  prefillMemberId?: string | null;
  prefillNote?: string | null;
  prefillAmount?: string | null;
  prefillItems?: string | null;
  prefillSource?: BazarSource | null;
  prefillBanner?: string | null;
  linkedBookingId?: string | null;
  onClose: () => void;
  onSaved: (savedDate: string) => void;
}

export const BazarEntrySheet: React.FC<BazarEntrySheetProps> = ({
  open,
  mess,
  members,
  actorUid,
  editingEntry,
  viewedMonthStart,
  viewedMonthEnd,
  prefillDate,
  prefillMemberId,
  prefillNote,
  prefillAmount,
  prefillItems,
  prefillSource,
  prefillBanner,
  linkedBookingId,
  onClose,
  onSaved,
}) => {
  const { user, profile } = useAuth();
  const { monthsByKey } = useMess();
  const { isOnline, enqueueOfflineWrite } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isActiveManager =
    mess.myRole === 'manager' && mess.myStatus === 'active';
  const canManageBazar =
    isActiveManager || (mess.myStatus === 'active' && mess.myIsHelper);
  const todayYMD = getTodayDhakaYMD();
  const yesterdayYMD = addDaysYMD(todayYMD, -1);

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  const selectableMembers = useMemo(() => {
    const active = members.filter((m) => m.status === 'active');
    if (editingEntry) {
      const original = memberById.get(editingEntry.memberId);
      if (original && !active.some((m) => m.id === original.id)) {
        return [...active, original];
      }
    }
    return active;
  }, [members, editingEntry, memberById]);

  const myMember = useMemo(
    () => members.find((m) => m.uid === actorUid) ?? null,
    [members, actorUid]
  );

  const defaultAddDate = useMemo(() => {
    if (canManageBazar && viewedMonthEnd < todayYMD) {
      return viewedMonthEnd;
    }
    return todayYMD;
  }, [canManageBazar, viewedMonthEnd, todayYMD]);

  const [memberId, setMemberId] = useState<string>('');
  const [amountRaw, setAmountRaw] = useState<string>('');
  const [items, setItems] = useState<string>('');
  const [source, setSource] = useState<BazarSource>('fund');
  const [date, setDate] = useState<string>(todayYMD);
  const [note, setNote] = useState<string>('');
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [ocrBusy, setOcrBusy] = useState<boolean>(false);
  const [ocrMessage, setOcrMessage] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const receiptInputRef = React.useRef<HTMLInputElement | null>(null);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [linkToStock, setLinkToStock] = useState<boolean>(false);
  const [stockRows, setStockRows] = useState<Array<{ itemId: string; qtyRaw: string }>>([]);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const wasOpenRef = React.useRef<boolean>(false);
  const lastEditIdRef = React.useRef<string | null>(null);
  const errorBannerRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (formError) {
      errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [formError]);

  useEffect(() => {
    if (!open || !canManageBazar) return;
    const unsub = subscribeInventoryItems(
      mess.id,
      (list) => setInventoryItems(list),
      () => {}
    );
    return () => unsub();
  }, [open, canManageBazar, mess.id]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastEditIdRef.current = null;
      return;
    }
    const currentEditId = editingEntry?.id ?? null;
    if (wasOpenRef.current && lastEditIdRef.current === currentEditId) {
      return;
    }
    wasOpenRef.current = true;
    lastEditIdRef.current = currentEditId;

    if (editingEntry) {
      setMemberId(editingEntry.memberId);
      setAmountRaw(String(editingEntry.amount));
      setItems(editingEntry.items);
      setSource(editingEntry.source);
      setDate(editingEntry.date);
      setNote(editingEntry.note ?? '');
      setReceiptUrl(editingEntry.receiptUrl ?? null);
      setOcrBusy(false);
      setOcrMessage(null);
      setReceiptError(null);
      if (editingEntry.stockLinks && editingEntry.stockLinks.length > 0) {
        setLinkToStock(true);
        setStockRows(
          editingEntry.stockLinks.map((l) => ({
            itemId: l.itemId,
            qtyRaw: String(l.qty),
          }))
        );
      } else {
        setLinkToStock(false);
        setStockRows([]);
      }
      setFormError(null);
    } else {
      const preferredMemberId =
        canManageBazar &&
        prefillMemberId &&
        selectableMembers.some((m) => m.id === prefillMemberId)
          ? prefillMemberId
          : canManageBazar
            ? myMember?.id ?? selectableMembers[0]?.id ?? actorUid
            : actorUid;
      const preferredDate =
        prefillDate &&
        prefillDate <= todayYMD &&
        (canManageBazar || prefillDate >= yesterdayYMD)
          ? prefillDate
          : defaultAddDate;
      setMemberId(preferredMemberId);
      setAmountRaw(prefillAmount ?? '');
      setItems(prefillItems ?? '');
      setSource(prefillSource ?? (canManageBazar ? 'fund' : 'own'));
      setDate(preferredDate);
      setNote(prefillNote ?? '');
      setReceiptUrl(null);
      setOcrBusy(false);
      setOcrMessage(null);
      setReceiptError(null);
      setLinkToStock(false);
      setStockRows([]);
      setFormError(null);
    }
  }, [
    open,
    editingEntry,
    canManageBazar,
    myMember?.id,
    selectableMembers,
    actorUid,
    defaultAddDate,
    prefillDate,
    prefillMemberId,
    prefillNote,
    prefillAmount,
    prefillItems,
    prefillSource,
    todayYMD,
    yesterdayYMD,
  ]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const isEditMode = Boolean(editingEntry);

  const minDate = canManageBazar
    ? isEditMode
      ? undefined
      : viewedMonthStart
    : yesterdayYMD;
  const maxDate =
    canManageBazar && !isEditMode && viewedMonthEnd < todayYMD
      ? viewedMonthEnd
      : todayYMD;

  const handleQuickChip = (chip: string) => {
    setItems((prev) => {
      const next = appendQuickBazarItem(prev, chip);
      return next.slice(0, BAZAR_CONSTRAINTS.ITEMS_MAX);
    });
  };

  const handleReceiptFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setReceiptError(null);
    setOcrMessage(null);
    setOcrBusy(true);
    try {
      const compressed = await compressReceiptPhoto(file);
      setReceiptUrl(compressed.dataUrl);

      const ocr = await extractReceiptDraft(
        compressed.ocrBase64,
        compressed.ocrMimeType
      );
      if (ocr.ok) {
        if (ocr.items) {
          setItems((prev) => (prev.trim() ? prev : ocr.items.slice(0, BAZAR_CONSTRAINTS.ITEMS_MAX)));
        }
        if (ocr.total !== null && ocr.confidence !== 'low') {
          setAmountRaw(String(ocr.total));
          setOcrMessage({
            tone: 'ok',
            text: bi(
              'রসিদ থেকে খসড়া নেওয়া হয়েছে — পরিমাণ ও বিবরণ যাচাই করে সেভ করুন।',
              'Draft read from receipt — verify amount and items before saving.'
            ),
          });
        } else {
          setOcrMessage({
            tone: 'warn',
            text:
              ocr.errorBn ??
              bi(
                'রসিদের মোট টাকা নিশ্চিতভাবে পড়া যায়নি। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
                'Receipt total could not be read reliably. Photo stays attached — enter amount manually.'
              ),
          });
        }
      } else {
        setOcrMessage({
          tone: 'warn',
          text:
            ocr.errorBn ??
            bi(
              'রসিদ পড়া যায়নি। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
              'Could not read receipt. Photo stays attached — enter amount manually.'
            ),
        });
      }
    } catch (err) {
      setReceiptError(
        err instanceof Error
          ? err.message
          : bi('ছবিটি প্রসেস করা যায়নি।', 'Could not process the photo.')
      );
    } finally {
      setOcrBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const validation = validateBazarForm({
      memberId: canManageBazar ? memberId : actorUid,
      amountRaw,
      items,
      date,
      todayYMD,
      isManager: canManageBazar,
      note,
      lang,
    });

    if (validation.error || validation.parsedAmount === null) {
      setFormError(
        validation.error ?? bi('তথ্য সঠিকভাবে পূরণ করুন।', 'Please fill in all required details.')
      );
      return;
    }

    const targetMonthKey = getMessMonthRange(date, mess.monthStartDay).monthKey;
    const origMonthKey = editingEntry
      ? getMessMonthRange(editingEntry.date, mess.monthStartDay).monthKey
      : null;

    if (
      monthsByKey.get(targetMonthKey)?.status === 'closed' ||
      (origMonthKey && monthsByKey.get(origMonthKey)?.status === 'closed')
    ) {
      setFormError(getLockedMonthToast(lang));
      return;
    }

    const actorName =
      profile?.name ||
      user?.displayName ||
      myMember?.name ||
      (isActiveManager ? 'ম্যানেজার' : 'সদস্য');
    const actorRole = isActiveManager ? 'manager' : 'member';
    const helperPrefix = !isActiveManager && canManageBazar ? '[সহকারী] ' : '';
    const targetMemberId = canManageBazar ? memberId : actorUid;
    const targetMemberName =
      memberById.get(targetMemberId)?.name ?? 'সদস্য';

    const invById = new Map(inventoryItems.map((i) => [i.id, i]));
    const stockLinksMap = new Map<string, BazarStockLink>();
    if (canManageBazar && isOnline && linkToStock) {
      for (const row of stockRows) {
        const inv = invById.get(row.itemId);
        if (!inv) continue;
        const parsedQty = Number(row.qtyRaw);
        if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
          setFormError(
            bi(
              `${inv.name} এর সঠিক পরিমাণ দিন।`,
              `Enter a valid quantity for ${inv.name}.`
            )
          );
          return;
        }
        const existingLink = stockLinksMap.get(inv.id);
        if (existingLink) {
          existingLink.qty = roundQty(existingLink.qty + parsedQty);
        } else {
          stockLinksMap.set(inv.id, {
            itemId: inv.id,
            itemName: inv.name,
            qty: roundQty(parsedQty),
            unit: inv.unit,
          });
        }
      }
    }
    const resolvedStockLinks = Array.from(stockLinksMap.values());

    setSaving(true);
    setFormError(null);
    try {
      if (editingEntry) {
        if (!isOnline) {
          setFormError(t('common.offlineDisabled'));
          setSaving(false);
          return;
        }
        await updateBazarEntry({
          messId: mess.id,
          entryId: editingEntry.id,
          actorUid,
          actorName,
          messName: mess.name,
          members,
          isManager: canManageBazar,
          date,
          memberId: targetMemberId,
          amount: validation.parsedAmount,
          items,
          source,
          note,
          receiptUrl,
          stockLinks: resolvedStockLinks,
        });
        void appendAuditLog(mess.id, {
          actorUid,
          actorName,
          actorRole,
          type: 'bazar',
          monthKey: targetMonthKey,
          memberId: targetMemberId,
          text: `${helperPrefix}${targetMemberName}-এর ${formatShortDayMonth(date)} তারিখের বাজার বদলেছেন`,
          before: `${formatTaka(editingEntry.amount)} (${BAZAR_SOURCE_LABELS[editingEntry.source].short})`,
          after: `${formatTaka(validation.parsedAmount)} (${BAZAR_SOURCE_LABELS[source].short})`,
        });
        showToast(bi('বদল সংরক্ষণ হয়েছে ✓', 'Changes saved ✓'));
        onSaved(date);
        onClose();
      } else {
        const clientId = generateClientEntryId('bz');

        // Offline path: persist into durable per-user outbox with client-generated ID (no duplicates on sync)
        if (!isOnline) {
          enqueueOfflineWrite({
            id: clientId,
            kind: 'bazar_create',
            messId: mess.id,
            monthStartDay: mess.monthStartDay,
            date,
            memberId: targetMemberId,
            memberName: targetMemberName,
            amount: validation.parsedAmount,
            items: items.trim(),
            source,
            note: note.trim() ? note.trim() : null,
            isManager: canManageBazar,
            approvalRequired: mess.bazarSettings.approvalRequired,
            actorUid,
            createdAtMs: Date.now(),
          });
          showToast(
            bi(
              'অফলাইনে সেভ হয়েছে — নেট এলে sync হবে',
              'Saved offline — will sync when online'
            )
          );
          onSaved(date);
          onClose();
          return;
        }

        const created = await createBazarEntry({
          clientId,
          messId: mess.id,
          actorUid,
          actorName,
          messName: mess.name,
          members,
          isManager: canManageBazar,
          approvalRequired: mess.bazarSettings.approvalRequired,
          date,
          memberId: targetMemberId,
          amount: validation.parsedAmount,
          items,
          source,
          note,
          receiptUrl,
          stockLinks: resolvedStockLinks,
        });
        if (linkedBookingId) {
          void markBookingDoneWithBazar({
            messId: mess.id,
            bookingId: linkedBookingId,
            bazarEntryId: created.id,
            actorUid,
          }).catch(() => {});
        } else {
          void autoLinkBazarToMatchingBooking({
            messId: mess.id,
            date,
            memberId: targetMemberId,
            bazarEntryId: created.id,
            actorUid,
            members,
          });
        }
        void appendAuditLog(mess.id, {
          actorUid,
          actorName,
          actorRole,
          type: 'bazar',
          monthKey: targetMonthKey,
          memberId: targetMemberId,
          text: `${helperPrefix}${targetMemberName}-এর ${formatShortDayMonth(date)} তারিখের বাজার যোগ করেছেন (${formatTaka(validation.parsedAmount)}, ${BAZAR_SOURCE_LABELS[source].short})`,
          before: null,
          after: `${formatTaka(validation.parsedAmount)} (${created.status === 'pending' ? 'অপেক্ষমাণ' : 'অনুমোদিত'})`,
        });
        if (created.status === 'pending') {
          void notifyBazarNeedsApproval({
            messId: mess.id,
            members,
            actorUid,
            actorName,
            amount: validation.parsedAmount,
            items: items.trim(),
            entryId: created.id,
          });
        } else if (canManageBazar && source === 'own') {
          const targetMemberObj = memberById.get(targetMemberId);
          if (
            targetMemberObj &&
            !targetMemberObj.isOffline &&
            targetMemberObj.uid &&
            targetMemberObj.uid !== actorUid
          ) {
            void notifyManagerBazarAddedForMember({
              messId: mess.id,
              recipientUid: targetMemberObj.uid,
              actorUid,
              amount: validation.parsedAmount,
              items: items.trim(),
              entryId: created.id,
            });
          }
        }
        showToast(
          created.status === 'pending'
            ? bi('অনুমোদনের জন্য পাঠানো হয়েছে', 'Sent for manager approval')
            : bi('বাজার যোগ হয়েছে ✓', 'Bazar added ✓')
        );
        onSaved(date);
        onClose();
      }
    } catch (err) {
      console.error('Failed to save bazar entry:', err);
      const rawMsg = err instanceof Error ? err.message : '';
      const isDenied = rawMsg.toLowerCase().includes('permission');
      const customMsg =
        err instanceof Error &&
        (err.message.includes('০-এর নিচে') || err.message.includes('পাওয়া যায়নি'))
          ? err.message
          : null;
      setFormError(
        customMsg ??
          (isDenied
            ? bi(
                'বাজার সংরক্ষণের অনুমতি মেলেনি। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।',
                'Permission denied while saving bazar. Please refresh and try again.'
              )
            : bi(
                'বাজার সংরক্ষণ করা যায়নি। আপনার লেখা তথ্য রাখা আছে, আবার চেষ্টা করুন।',
                'Could not save bazar. Your input is preserved, please try again.'
              ))
      );
    } finally {
      setSaving(false);
    }
  };

  const lockedMemberName =
    myMember?.name ||
    memberById.get(actorUid)?.name ||
    bi('আপনি', 'You');
  const quickItems = getQuickBazarItems(lang);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bazar-sheet-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-white sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        {/* Sticky Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0 bg-white">
          <h2
            id="bazar-sheet-title"
            className="text-lg font-bold text-[#14201A]"
          >
            {isEditMode
              ? bi('বাজার বদলান', 'Edit bazar')
              : bi('বাজার যোগ করুন', 'Add bazar')}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto px-5 py-5 space-y-5"
        >
          {!isEditMode && prefillBanner && (
            <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 p-3.5 text-xs sm:text-sm text-[#9A3412] font-medium flex items-start gap-2.5">
              <Mic className="w-4 h-4 shrink-0 mt-0.5 text-[#F97316]" />
              <span>{prefillBanner}</span>
            </div>
          )}

          {formError && (
            <div
              ref={errorBannerRef}
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* 1. কে বাজার করেছেন */}
          <div>
            <label className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('কে বাজার করেছেন', 'Who shopped')}
            </label>
            {canManageBazar ? (
              <div className="flex flex-wrap gap-2">
                {selectableMembers.map((m) => {
                  const selected = memberId === m.id;
                  const initial = m.name.trim().slice(0, 1).toUpperCase() || 'স';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={saving}
                      onClick={() => setMemberId(m.id)}
                      className={`min-h-[44px] pl-2 pr-3.5 py-1.5 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                          : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                      }`}
                    >
                      {m.photoURL ? (
                        <img
                          src={m.photoURL}
                          alt={m.name}
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span
                          className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-white/20 text-white'
                              : 'bg-[#EAF4EE] text-[#0B5D3B]'
                          }`}
                        >
                          {initial}
                        </span>
                      )}
                      <span className="truncate max-w-[140px]">{m.name}</span>
                      {m.isOffline && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            selected
                              ? 'bg-white/20 text-white'
                              : 'bg-white text-[#5B6B62] border border-[#E3E9E4]'
                          }`}
                        >
                          {t('common.offline')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="min-h-[48px] px-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] flex items-center justify-between text-sm font-semibold text-[#14201A]">
                <span>{lockedMemberName}</span>
                <span className="text-xs font-semibold text-[#5B6B62]">{bi('আপনি', 'You')}</span>
              </div>
            )}
          </div>

          {/* 2. কত টাকা */}
          <div>
            <label
              htmlFor="bazar-amount-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('কত টাকা', 'Amount')}
            </label>
            <div className="relative flex items-center">
              <span
                aria-hidden="true"
                className="absolute left-4 text-2xl font-extrabold text-[#0B5D3B] select-none"
              >
                ৳
              </span>
              <input
                id="bazar-amount-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={amountRaw}
                disabled={saving}
                onChange={(e) => {
                  setAmountRaw(sanitizeTakaTyping(e.target.value));
                  if (formError) setFormError(null);
                }}
                className="w-full min-h-[60px] pl-11 pr-4 rounded-xl bg-[#F7F8F5] border-2 border-[#E3E9E4] text-2xl sm:text-3xl font-extrabold text-[#14201A] tabular-nums focus:outline-none focus:bg-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>
          </div>

          {/* 3. কী কী কিনেছেন + Quick-add chips */}
          <div>
            <label
              htmlFor="bazar-items-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('কী কী কিনেছেন', 'Items bought')}
            </label>
            <textarea
              id="bazar-items-input"
              rows={3}
              maxLength={BAZAR_CONSTRAINTS.ITEMS_MAX}
              placeholder={bi(
                'চাল 5 কেজি, ডিম 30টা, তেল 1 লিটার',
                'Rice 5 kg, Eggs 30 pcs, Oil 1 L'
              )}
              value={items}
              disabled={saving}
              onChange={(e) => {
                setItems(e.target.value);
                if (formError) setFormError(null);
              }}
              className="w-full p-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base text-[#14201A] placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 resize-none"
            />
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {quickItems.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={saving}
                  onClick={() => handleQuickChip(chip)}
                  className="min-h-[36px] px-3 rounded-full bg-[#F7F8F5] hover:bg-[#EAF4EE] border border-[#E3E9E4] text-xs font-semibold text-[#14201A] inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#0B5D3B]" />
                  <span>{chip}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 4. টাকা কোথা থেকে */}
          <div>
            <span className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('টাকা কোথা থেকে', 'Payment source')}
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setSource('fund')}
                className={`min-h-[68px] p-3.5 rounded-xl border-2 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                  source === 'fund'
                    ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                    : 'bg-white border-[#E3E9E4] text-[#14201A] hover:border-[#0B5D3B]/40'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <Wallet
                    className={`w-5 h-5 ${
                      source === 'fund' ? 'text-white' : 'text-[#0B5D3B]'
                    }`}
                  />
                  {source === 'fund' && <Check className="w-4 h-4 text-white" />}
                </div>
                <span className="mt-2 text-sm font-bold leading-snug">
                  {bi('মেস ফান্ড থেকে', 'From Mess Fund')}
                </span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => setSource('own')}
                className={`min-h-[68px] p-3.5 rounded-xl border-2 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                  source === 'own'
                    ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                    : 'bg-white border-[#E3E9E4] text-[#14201A] hover:border-[#0B5D3B]/40'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <UserCheck
                    className={`w-5 h-5 ${
                      source === 'own' ? 'text-white' : 'text-[#F97316]'
                    }`}
                  />
                  {source === 'own' && <Check className="w-4 h-4 text-white" />}
                </div>
                <span className="mt-2 text-sm font-bold leading-snug">
                  {bi('নিজের পকেট থেকে', 'From own pocket')}
                </span>
              </button>
            </div>
          </div>

          {/* 5. তারিখ */}
          <div>
            <label
              htmlFor="bazar-date-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('তারিখ', 'Date')}
            </label>
            <input
              id="bazar-date-input"
              type="date"
              required
              min={minDate}
              max={maxDate}
              value={date}
              disabled={saving}
              onChange={(e) => {
                setDate(e.target.value);
                if (formError) setFormError(null);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
            {!canManageBazar && (
              <p className="mt-1.5 text-xs font-medium text-[#5B6B62]">
                {bi(
                  'সদস্যরা শুধু আজ বা গতকালের তারিখ দিতে পারবেন।',
                  'Members can only select today or yesterday.'
                )}
              </p>
            )}
          </div>

          {/* 6. নোট (optional) */}
          <div>
            <label
              htmlFor="bazar-note-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('নোট', 'Note')}{' '}
              <span className="font-normal text-[#5B6B62]">
                {bi('(ঐচ্ছিক)', '(Optional)')}
              </span>
            </label>
            <input
              id="bazar-note-input"
              type="text"
              maxLength={BAZAR_CONSTRAINTS.NOTE_MAX}
              placeholder={bi('কোনো বাড়তি তথ্য থাকলে লিখুন', 'Any extra note (optional)')}
              value={note}
              disabled={saving}
              onChange={(e) => setNote(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base text-[#14201A] placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
          </div>

          {/* 6b. রসিদের ছবি (Receipt Photo + OCR Draft) */}
          <div className="rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                  <Camera className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi('রসিদের ছবি', 'Receipt photo')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      'ছবি থেকে খসড়া তৈরি হবে — যাচাই করে সেভ করুন',
                      'Reads draft from photo — confirm before saving'
                    )}
                  </div>
                </div>
              </div>
              <input
                ref={receiptInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleReceiptFileChange(e)}
                className="hidden"
                aria-label={bi('রসিদের ছবি আপলোড করুন', 'Upload receipt photo')}
              />
              <button
                type="button"
                disabled={saving || ocrBusy}
                onClick={() => receiptInputRef.current?.click()}
                className="min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 hover:bg-[#EAF4EE] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {ocrBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
                <span>
                  {receiptUrl
                    ? bi('ছবি বদলান', 'Change')
                    : bi('রসিদের ছবি', 'Add photo')}
                </span>
              </button>
            </div>

            {ocrBusy && (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0B5D3B]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{bi('রসিদ পড়া হচ্ছে...', 'Reading receipt...')}</span>
              </div>
            )}

            {receiptError && (
              <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/20 px-3 py-2 text-xs font-medium text-[#DC2626]">
                {receiptError}
              </div>
            )}

            {ocrMessage && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium flex items-start gap-2 ${
                  ocrMessage.tone === 'ok'
                    ? 'bg-[#EAF4EE] border border-[#0B5D3B]/20 text-[#063D27]'
                    : 'bg-[#FFFBEB] border border-[#D97706]/30 text-[#92400E]'
                }`}
              >
                {ocrMessage.tone === 'ok' ? (
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0B5D3B]" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D97706]" />
                )}
                <span>{ocrMessage.text}</span>
              </div>
            )}

            {receiptUrl && (
              <div className="flex items-center gap-3 bg-white rounded-xl border border-[#E3E9E4] p-2">
                <img
                  src={receiptUrl}
                  alt={bi('সংযুক্ত রসিদ', 'Attached receipt')}
                  className="w-16 h-16 rounded-lg object-cover border border-[#E3E9E4] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#14201A]">
                    {bi('রসিদ সংযুক্ত আছে', 'Receipt attached')}
                  </div>
                  <div className="text-[11px] text-[#5B6B62]">
                    {bi(
                      'সেভ করলে মেসের সব সদস্য দেখতে পাবেন',
                      'Visible to all mess members after saving'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={saving || ocrBusy}
                  onClick={() => {
                    setReceiptUrl(null);
                    setOcrMessage(null);
                  }}
                  aria-label={bi('ছবি সরান', 'Remove photo')}
                  className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[#FEF2F2] text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* 7. Optional Stock Sync (Manager / Co-Manager only) */}
          {canManageBazar && (
            <div className="rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <Package className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#14201A]">
                      {bi('মজুদে যোগ করুন', 'Add to kitchen stock')}
                    </div>
                    <div className="text-xs text-[#5B6B62]">
                      {bi(
                        'ঐচ্ছিক — কেনা পণ্য সরাসরি মজুদে যোগ হবে',
                        'Optional — automatically adds items to stock'
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={linkToStock}
                  disabled={saving || !isOnline || inventoryItems.length === 0}
                  onClick={() => {
                    const next = !linkToStock;
                    setLinkToStock(next);
                    if (next && stockRows.length === 0 && inventoryItems.length > 0) {
                      setStockRows([{ itemId: inventoryItems[0].id, qtyRaw: '1' }]);
                    }
                  }}
                  className={`w-12 h-7 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer disabled:opacity-50 ${
                    linkToStock ? 'bg-[#0B5D3B]' : 'bg-[#CBD5E1]'
                  }`}
                >
                  <span
                    className={`block w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                      linkToStock ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {!isOnline && !isEditMode ? (
                <p className="text-xs font-medium text-[#92400E]">
                  {bi(
                    'অফলাইনে মজুদে যোগ করা যায় না — শুধু বাজার এন্ট্রি সেভ হবে।',
                    'Stock linking is unavailable offline — only the bazar entry will save.'
                  )}
                </p>
              ) : inventoryItems.length === 0 ? (
                <p className="text-xs text-[#5B6B62]">
                  {bi(
                    'এখনো কোনো মজুদ আইটেম তৈরি করা হয়নি।',
                    'No kitchen stock items set up yet.'
                  )}
                </p>
              ) : linkToStock ? (
                <div className="space-y-2">
                  {stockRows.map((row, idx) => {
                    const matched = inventoryItems.find((i) => i.id === row.itemId);
                    const unitLabel = matched
                      ? getUnitLabel(matched.unit, lang)
                      : '';
                    return (
                      <div
                        key={`${row.itemId}_${idx}`}
                        className="flex items-center gap-2 bg-white rounded-xl border border-[#E3E9E4] p-2"
                      >
                        <select
                          value={row.itemId}
                          disabled={saving}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStockRows((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx ? { ...r, itemId: val } : r
                              )
                            );
                          }}
                          className="flex-1 min-w-0 min-h-[42px] px-2.5 rounded-lg border border-[#E3E9E4] text-sm font-semibold text-[#14201A] bg-white"
                        >
                          {inventoryItems.map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.name} ({getUnitLabel(inv.unit, lang)})
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.qtyRaw}
                          disabled={saving}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^\d.]/g, '');
                            const dot = cleaned.indexOf('.');
                            const safe =
                              dot === -1
                                ? cleaned
                                : `${cleaned.slice(0, dot)}.${cleaned
                                    .slice(dot + 1)
                                    .replace(/\./g, '')
                                    .slice(0, 2)}`;
                            setStockRows((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx ? { ...r, qtyRaw: safe } : r
                              )
                            );
                          }}
                          aria-label="Stock quantity"
                          className="w-20 min-h-[42px] px-2 rounded-lg border border-[#E3E9E4] text-right text-sm font-bold tabular-nums text-[#14201A]"
                        />

                        <span className="text-xs font-semibold text-[#5B6B62] min-w-[30px]">
                          {unitLabel}
                        </span>

                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            const remaining = stockRows.filter((_, rIdx) => rIdx !== idx);
                            setStockRows(remaining);
                            if (remaining.length === 0) setLinkToStock(false);
                          }}
                          aria-label={bi('সরান', 'Remove')}
                          className="w-10 h-10 rounded-lg hover:bg-[#FEF2F2] text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}

                  {stockRows.length < 20 && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        setStockRows((prev) => [
                          ...prev,
                          { itemId: inventoryItems[0].id, qtyRaw: '1' },
                        ])
                      }
                      className="min-h-[40px] px-3 rounded-lg border border-dashed border-[#0B5D3B]/40 text-xs font-bold text-[#0B5D3B] hover:bg-[#EAF4EE] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{bi('আরেকটি আইটেম যোগ করুন', 'Add another item')}</span>
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* Honest offline note (including receipt photos) */}
          {!isEditMode && !isOnline && (
            <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-2.5 text-xs font-medium text-[#92400E]">
              {bi(
                'অফলাইনে রসিদের ছবি ছাড়া এন্ট্রি সেভ হবে — নেট এলে sync হবে।',
                'Offline: entry saves without receipt photo and syncs when online.'
              )}
            </div>
          )}

          {/* Approval notice for regular members when approvalRequired is ON */}
          {!isEditMode && !canManageBazar && mess.bazarSettings.approvalRequired && (
            <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-3 text-xs sm:text-sm font-medium text-[#92400E]">
              {bi(
                'এই বাজার ম্যানেজারের অনুমোদনের পর মাসের হিসাবে যোগ হবে।',
                'This bazar will be added to monthly Hisab after manager approval.'
              )}
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 pb-safe">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-5 h-5 animate-spin" />}
              <span>
                {isEditMode
                  ? bi('বদল সংরক্ষণ করুন', 'Save changes')
                  : bi('বাজার সংরক্ষণ করুন', 'Save bazar')}
              </span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="sm:w-32 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
