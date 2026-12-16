import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Plus,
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
} from '../lib/bazarEngine';
import {
  createBazarEntry,
  updateBazarEntry,
} from '../lib/bazarService';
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
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    if (editingEntry) {
      setMemberId(editingEntry.memberId);
      setAmountRaw(String(editingEntry.amount));
      setItems(editingEntry.items);
      setSource(editingEntry.source);
      setDate(editingEntry.date);
      setNote(editingEntry.note ?? '');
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
      setAmountRaw('');
      setItems('');
      setSource(canManageBazar ? 'fund' : 'own');
      setDate(preferredDate);
      setNote(prefillNote ?? '');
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
          isManager: canManageBazar,
          date,
          memberId: targetMemberId,
          amount: validation.parsedAmount,
          items,
          source,
          note,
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
          isManager: canManageBazar,
          approvalRequired: mess.bazarSettings.approvalRequired,
          date,
          memberId: targetMemberId,
          amount: validation.parsedAmount,
          items,
          source,
          note,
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
      setFormError(
        bi(
          'বাজার সংরক্ষণ করা যায়নি। আপনার লেখা তথ্য রাখা আছে, আবার চেষ্টা করুন।',
          'Could not save bazar. Your input is preserved, please try again.'
        )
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
          {formError && (
            <div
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
