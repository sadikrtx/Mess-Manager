import React, { useEffect, useMemo, useState } from 'react';
import { CalendarOff, Check, Gavel, Palmtree, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import {
  addDaysYMD,
  formatDisplayDate,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import type { MessMember, MessWithRole } from '../lib/messService';
import {
  applyPlanPreset,
  currentPlanForMember,
  leaveDayCount,
  makeWeeklyPlan,
  PLAN_PRESETS,
  summarizePlanWithDate,
  summarizeWeeklyPlan,
  WEEKDAY_LABELS,
  WEEKDAY_ORDER,
  type DayPlan,
  type FineDoc,
  type LeaveDoc,
  type MealPlanDoc,
  type WeeklyPlan,
} from '../lib/planLeaveFineEngine';
import {
  addFine,
  cancelLeave,
  commentOnFine,
  decideLeave,
  decideMealPlan,
  editFine,
  saveLeave,
  saveMealPlan,
  waiveFine,
} from '../lib/planLeaveFineService';
import { fetchMessBookings } from '../lib/bazarBookingService';
import type { BazarBooking } from '../lib/bazarBookingEngine';

/**
 * Prompt 23 sheets: standing meal plan (নিয়মিত প্ল্যান), leave (ছুটি),
 * fines (জরিমানা). Same sheet design language as MemberHisabDetailSheet.
 */

interface SheetBaseProps {
  open: boolean;
  onClose: () => void;
  mess: MessWithRole;
  members: MessMember[];
  member: MessMember;
}

function useActor(mess: MessWithRole, members: MessMember[]) {
  const { user, profile } = useAuth();
  const myMember = members.find((m) => m.uid === user?.uid) ?? null;
  return {
    uid: user?.uid ?? '',
    name: profile?.name || user?.displayName || myMember?.name || 'সদস্য',
    isManager: mess.myRole === 'manager' && mess.myStatus === 'active',
  };
}

const SheetShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, children }) => {
  const { bi } = usePreferences();
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E3E9E4] max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#14201A] truncate">{title}</h2>
            {subtitle && (
              <div className="mt-0.5 text-xs font-medium text-[#5B6B62]">
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">{children}</div>
      </div>
    </div>
  );
};

const inputClass =
  'w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-white px-3.5 text-sm font-medium text-[#14201A] outline-none focus:border-[#0B5D3B]';
const primaryBtn =
  'min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer';
const ghostBtn =
  'min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white text-sm font-semibold text-[#14201A] flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer';

/* ------------------------------------------------------------------ */
/* Standing meal plan                                                  */
/* ------------------------------------------------------------------ */

export const MealPlanSheet: React.FC<SheetBaseProps> = ({
  open,
  onClose,
  mess,
  members,
  member,
}) => {
  const { bi, lang } = usePreferences();
  const { planLeave } = useMess();
  const { showToast } = useToast();
  const actor = useActor(mess, members);
  const today = getTodayDhakaYMD();
  const breakfastEnabled = mess.mealSettings.breakfastEnabled;

  const current = useMemo(
    () =>
      currentPlanForMember(planLeave.plans, member.id, today, member.previousMemberId),
    [planLeave.plans, member.id, member.previousMemberId, today]
  );
  const [weekly, setWeekly] = useState<WeeklyPlan>(() =>
    makeWeeklyPlan({ breakfast: true, lunch: true, dinner: true })
  );
  const isSelfPlan = member.uid === actor.uid;
  const minEffectiveFrom = isSelfPlan ? addDaysYMD(today, 1) : today;
  const [effectiveFrom, setEffectiveFrom] = useState(minEffectiveFrom);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWeekly(
      current
        ? (JSON.parse(JSON.stringify(current.weekly)) as WeeklyPlan)
        : makeWeeklyPlan({ breakfast: true, lunch: true, dinner: true })
    );
    // Own plan starts tomorrow (today's meals are cutoff-locked) — even
    // when the owner is the manager. Manager editing ANOTHER member may
    // still set a plan effective today.
    setEffectiveFrom(member.uid === actor.uid ? addDaysYMD(today, 1) : today);
    setConfirming(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member.id]);

  if (!open) return null;

  const isSelf = member.uid === actor.uid;
  const needsApproval = isSelf && !actor.isManager && !mess.mealSettings.planSelfEdit;
  const history = planLeave.plans
    .filter((p) => p.memberId === member.id)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.createdAtMs - a.createdAtMs);
  const pendingRequests = actor.isManager
    ? planLeave.plans.filter((p) => p.status === 'pending')
    : [];

  const toggleCell = (day: keyof WeeklyPlan, meal: keyof DayPlan) => {
    setWeekly((prev) => ({
      ...prev,
      [day]: { ...prev[day], [meal]: !prev[day][meal] },
    }));
    setConfirming(false);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const result = await saveMealPlan({
        messId: mess.id,
        member,
        members,
        weekly,
        effectiveFrom,
        actor,
        selfEditAllowed: mess.mealSettings.planSelfEdit,
        existingPlans: planLeave.plans,
      });
      showToast(
        result === 'pending'
          ? bi('প্ল্যান বদলের অনুরোধ ম্যানেজারের কাছে গেছে', 'Plan change request sent to manager')
          : bi('নিয়মিত প্ল্যান সেভ হয়েছে', 'Standing plan saved')
      );
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সেভ হয়নি', 'Could not save'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const decide = async (plan: MealPlanDoc, approve: boolean) => {
    try {
      await decideMealPlan({
        messId: mess.id,
        plan,
        member: members.find((m) => m.id === plan.memberId) ?? null,
        approve,
        actor,
        existingPlans: planLeave.plans,
      });
      showToast(approve ? bi('অনুমোদিত হয়েছে', 'Approved') : bi('বাতিল হয়েছে', 'Rejected'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    }
  };

  const mealCols: { key: keyof DayPlan; bn: string; en: string }[] = [
    ...(breakfastEnabled
      ? [{ key: 'breakfast' as const, bn: 'সকাল', en: 'Breakfast' }]
      : []),
    { key: 'lunch', bn: 'দুপুর', en: 'Lunch' },
    { key: 'dinner', bn: 'রাত', en: 'Dinner' },
  ];

  return (
    <SheetShell
      title={bi('আমার নিয়মিত প্ল্যান', 'My standing meal plan')}
      subtitle={`${member.name} · ${current ? summarizeWeeklyPlan(current.weekly, lang) : bi('এখনো প্ল্যান নেই — সব মিল চালু ধরা হয়', 'No plan yet — all meals count as on')}`}
      onClose={onClose}
    >
      {pendingRequests.length > 0 && (
        <section className="rounded-2xl border border-[#F97316]/40 bg-[#FFF7ED] px-4 py-3.5 space-y-3">
          <h3 className="text-sm font-bold text-[#14201A]">
            {bi('প্ল্যান বদলের অনুরোধ', 'Plan change requests')} ({pendingRequests.length})
          </h3>
          {pendingRequests.map((plan) => (
            <div key={plan.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-[#14201A]">
                {members.find((m) => m.id === plan.memberId)?.name ?? bi('সদস্য', 'Member')} —{' '}
                {summarizePlanWithDate(plan.weekly, plan.effectiveFrom, lang)}
              </span>
              <span className="flex gap-2">
                <button type="button" className={primaryBtn} onClick={() => void decide(plan, true)}>
                  {bi('অনুমোদন', 'Approve')}
                </button>
                <button type="button" className={ghostBtn} onClick={() => void decide(plan, false)}>
                  {bi('বাতিল', 'Reject')}
                </button>
              </span>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <div className="text-xs font-bold text-[#5B6B62]">{bi('দ্রুত বেছে নিন', 'Quick presets')}</div>
        <div className="flex flex-wrap gap-2">
          {PLAN_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setWeekly(applyPlanPreset(preset.id));
                setConfirming(false);
              }}
              className="min-h-[48px] px-3.5 rounded-full border border-[#0B5D3B]/30 bg-[#EAF4EE] text-sm font-semibold text-[#0B5D3B] cursor-pointer"
            >
              {bi(preset.bn, preset.en)}
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-[#E3E9E4] overflow-hidden">
        <div
          className="grid bg-[#F7F8F5] border-b border-[#E3E9E4] px-3 py-2 text-xs font-bold text-[#5B6B62]"
          style={{ gridTemplateColumns: `1fr repeat(${mealCols.length}, 64px)` }}
        >
          <span>{bi('বার', 'Day')}</span>
          {mealCols.map((c) => (
            <span key={c.key} className="text-center">{bi(c.bn, c.en)}</span>
          ))}
        </div>
        {WEEKDAY_ORDER.map((day) => (
          <div
            key={day}
            className="grid items-center px-3 py-1.5 border-b border-[#E3E9E4] last:border-b-0"
            style={{ gridTemplateColumns: `1fr repeat(${mealCols.length}, 64px)` }}
          >
            <span className="text-sm font-semibold text-[#14201A]">
              {WEEKDAY_LABELS[day][lang]}
            </span>
            {mealCols.map((c) => {
              const on = weekly[day][c.key];
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${WEEKDAY_LABELS[day][lang]} ${bi(c.bn, c.en)}`}
                  onClick={() => toggleCell(day, c.key)}
                  className={`mx-auto w-12 h-12 rounded-xl flex items-center justify-center text-sm font-bold cursor-pointer ${
                    on
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#E3E9E4]'
                  }`}
                >
                  {on ? <Check className="w-5 h-5" /> : '—'}
                </button>
              );
            })}
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <label className="text-xs font-bold text-[#5B6B62]" htmlFor="plan-effective">
          {bi('কোন তারিখ থেকে কার্যকর', 'Effective from')}
        </label>
        <input
          id="plan-effective"
          type="date"
          min={minEffectiveFrom}
          value={effectiveFrom}
          onChange={(e) => {
            setEffectiveFrom(e.target.value);
            setConfirming(false);
          }}
          className={inputClass}
        />
        <p className="text-xs text-[#5B6B62]">
          {bi(
            'আগের দিনের মিল বদলাবে না। নিজের প্ল্যান আগামীকাল থেকে কার্যকর হয় — আজকের মিল বদলাতে মিল ট্যাব ব্যবহার করুন।',
            'Past days never change. Your own plan starts tomorrow — use the Meal tab to change today.'
          )}
        </p>
        {needsApproval && (
          <p className="text-xs font-semibold text-[#C2410C]">
            {bi(
              'ম্যানেজার নিজে প্ল্যান বদল বন্ধ রেখেছেন — আপনার অনুরোধ অনুমোদনের পর কার্যকর হবে।',
              'Manager turned self-edit off — this needs approval before it applies.'
            )}
          </p>
        )}
      </section>

      {confirming ? (
        <section className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/25 px-4 py-3.5 space-y-3">
          <p className="text-sm font-bold text-[#063D27]">
            {summarizePlanWithDate(weekly, effectiveFrom, lang)}
          </p>
          <div className="flex gap-2">
            <button type="button" className={`${primaryBtn} flex-1`} disabled={saving} onClick={() => void handleSave()}>
              {saving ? bi('সেভ হচ্ছে…', 'Saving…') : bi('নিশ্চিত করুন', 'Confirm')}
            </button>
            <button type="button" className={ghostBtn} disabled={saving} onClick={() => setConfirming(false)}>
              {bi('ফিরে যান', 'Back')}
            </button>
          </div>
        </section>
      ) : (
        <button
          type="button"
          className={`${primaryBtn} w-full`}
          onClick={() => setConfirming(true)}
        >
          {needsApproval ? bi('অনুরোধ পাঠান', 'Send request') : bi('প্ল্যান সেভ করুন', 'Save plan')}
        </button>
      )}

      {history.length > 0 && (
        <section className="space-y-2">
          <div className="text-xs font-bold text-[#5B6B62]">{bi('আগের প্ল্যান', 'Plan history')}</div>
          {history.map((plan, idx) => {
            const newer = history[idx - 1];
            const rangeEnd =
              !newer || newer.status === 'pending' || newer.status === 'rejected'
                ? bi('চলমান', 'ongoing')
                : formatDisplayDate(addDaysYMD(newer.effectiveFrom, -1), lang);
            return (
              <div
                key={plan.id}
                className="flex items-baseline justify-between gap-3 text-sm border-b border-[#E3E9E4] pb-2 last:border-b-0"
              >
                <span className="text-[#14201A]">
                  {summarizeWeeklyPlan(plan.weekly, lang)}
                  {plan.status === 'pending' && (
                    <span className="ml-2 text-xs font-bold text-[#C2410C]">{bi('অপেক্ষমাণ', 'Pending')}</span>
                  )}
                  {plan.status === 'rejected' && (
                    <span className="ml-2 text-xs font-bold text-[#DC2626]">{bi('বাতিল', 'Rejected')}</span>
                  )}
                </span>
                <span className="text-xs text-[#5B6B62] tabular-nums shrink-0">
                  {formatDisplayDate(plan.effectiveFrom, lang)} – {rangeEnd}
                </span>
              </div>
            );
          })}
        </section>
      )}
    </SheetShell>
  );
};

/* ------------------------------------------------------------------ */
/* Leave                                                               */
/* ------------------------------------------------------------------ */

const LEAVE_STATUS_LABEL: Record<LeaveDoc['status'], { bn: string; en: string }> = {
  pending: { bn: 'অপেক্ষমাণ', en: 'Pending' },
  approved: { bn: 'অনুমোদিত', en: 'Approved' },
  rejected: { bn: 'বাতিল', en: 'Rejected' },
  cancelled: { bn: 'বাতিল করা হয়েছে', en: 'Cancelled' },
};

export const LeaveSheet: React.FC<SheetBaseProps> = ({
  open,
  onClose,
  mess,
  members,
  member,
}) => {
  const { bi, lang } = usePreferences();
  const { planLeave } = useMess();
  const { showToast } = useToast();
  const actor = useActor(mess, members);
  const today = getTodayDhakaYMD();
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [bookings, setBookings] = useState<BazarBooking[]>([]);

  useEffect(() => {
    if (!open) return;
    setFromDate(today);
    setToDate(today);
    setReason('');
    let cancelled = false;
    fetchMessBookings(mess.id)
      .then((list) => {
        if (!cancelled) setBookings(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member.id, mess.id]);

  if (!open) return null;

  const myLeaves = planLeave.leaves
    .filter((l) => l.memberId === member.id)
    .sort((a, b) => b.fromDate.localeCompare(a.fromDate));
  const pendingLeaves = actor.isManager
    ? planLeave.leaves.filter((l) => l.status === 'pending')
    : [];

  const bookingWarnings = bookings.filter(
    (b) =>
      b.memberId === member.id &&
      b.status === 'booked' &&
      b.date >= fromDate &&
      b.date <= toDate
  );
  const approvedLeaveBookings = bookings.filter(
    (b) =>
      b.memberId === member.id &&
      b.status === 'booked' &&
      myLeaves.some(
        (l) => l.status === 'approved' && b.date >= l.fromDate && b.date <= l.toDate
      )
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const result = await saveLeave({
        messId: mess.id,
        member,
        members,
        fromDate,
        toDate,
        reason,
        actor,
        existingLeaves: planLeave.leaves,
      });
      showToast(
        result === 'pending'
          ? bi('ছুটির অনুরোধ ম্যানেজারের কাছে গেছে', 'Leave request sent to manager')
          : bi('ছুটি যোগ হয়েছে', 'Leave added')
      );
      setReason('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const decide = async (leave: LeaveDoc, approve: boolean) => {
    try {
      await decideLeave({
        messId: mess.id,
        leave,
        member: members.find((m) => m.id === leave.memberId) ?? null,
        approve,
        actor,
      });
      showToast(approve ? bi('ছুটি অনুমোদিত', 'Leave approved') : bi('ছুটি বাতিল', 'Leave rejected'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    }
  };

  const cancel = async (leave: LeaveDoc) => {
    try {
      await cancelLeave({ messId: mess.id, leave, member, actor });
      showToast(bi('ছুটি বাতিল করা হয়েছে', 'Leave cancelled'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    }
  };

  return (
    <SheetShell
      title={bi('ছুটি জানান', 'Request leave')}
      subtitle={`${member.name} · ${bi('ছুটিতে সব মিল বন্ধ থাকবে', 'All meals stay off during leave')}`}
      onClose={onClose}
    >
      {pendingLeaves.length > 0 && (
        <section className="rounded-2xl border border-[#F97316]/40 bg-[#FFF7ED] px-4 py-3.5 space-y-3">
          <h3 className="text-sm font-bold text-[#14201A] flex items-center gap-2">
            <Palmtree className="w-4 h-4 text-[#F97316]" />
            {bi('ছুটির অনুরোধ', 'Leave requests')} ({pendingLeaves.length})
          </h3>
          {pendingLeaves.map((leave) => (
            <div key={leave.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-[#14201A]">
                {members.find((m) => m.id === leave.memberId)?.name ?? bi('সদস্য', 'Member')} ·{' '}
                {formatDisplayDate(leave.fromDate, lang)} – {formatDisplayDate(leave.toDate, lang)}
                {leave.reason ? ` · ${leave.reason}` : ''}
              </span>
              <span className="flex gap-2">
                <button type="button" className={primaryBtn} onClick={() => void decide(leave, true)}>
                  {bi('অনুমোদন', 'Approve')}
                </button>
                <button type="button" className={ghostBtn} onClick={() => void decide(leave, false)}>
                  {bi('বাতিল', 'Reject')}
                </button>
              </span>
            </div>
          ))}
        </section>
      )}

      {approvedLeaveBookings.length > 0 && (
        <section className="rounded-2xl border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3.5 text-sm text-[#991B1B]">
          {bi(
            `সতর্কতা: ছুটির মধ্যে ${approvedLeaveBookings.map((b) => formatDisplayDate(b.date, lang)).join(', ')} তারিখে বাজার বুকিং আছে — ম্যানেজার অন্য কাউকে দায়িত্ব দিন। বুকিং নিজে থেকে বাতিল হয়নি।`,
            `Warning: bazar booking falls inside the leave (${approvedLeaveBookings.map((b) => formatDisplayDate(b.date, lang)).join(', ')}) — manager, please reassign. The booking was not deleted.`
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#5B6B62]" htmlFor="leave-from">
              {bi('কবে থেকে', 'From')}
            </label>
            <input
              id="leave-from"
              type="date"
              min={actor.isManager ? undefined : today}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[#5B6B62]" htmlFor="leave-to">
              {bi('কবে পর্যন্ত', 'To')}
            </label>
            <input
              id="leave-to"
              type="date"
              min={fromDate}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={bi('কারণ (ঐচ্ছিক) — যেমন: বাড়ি যাব', 'Reason (optional) — e.g. going home')}
          className={inputClass}
        />
        {leaveDayCount(fromDate, toDate) > 0 && (
          <p className="text-xs font-semibold text-[#5B6B62]">
            {bi(
              `মোট ${leaveDayCount(fromDate, toDate)} দিন ছুটি — এই দিনগুলোতে মিল বন্ধ থাকবে, ফিরলে প্ল্যান আবার চালু হবে।`,
              `${leaveDayCount(fromDate, toDate)} day(s) of leave — meals stay off, plan resumes on return.`
            )}
          </p>
        )}
        {bookingWarnings.length > 0 && (
          <p className="text-xs font-bold text-[#991B1B]">
            {bi(
              `এই সময়ে বাজার বুকিং আছে (${bookingWarnings.map((b) => formatDisplayDate(b.date, lang)).join(', ')}) — ম্যানেজারকে দায়িত্ব বদলে দিতে বলুন।`,
              `A bazar booking falls in this range (${bookingWarnings.map((b) => formatDisplayDate(b.date, lang)).join(', ')}) — ask the manager to reassign.`
            )}
          </p>
        )}
        <button
          type="button"
          className={`${primaryBtn} w-full`}
          disabled={saving}
          onClick={() => void handleSave()}
        >
          <CalendarOff className="w-4 h-4" />
          {actor.isManager
            ? bi('ছুটি যোগ করুন', 'Add leave')
            : bi('ছুটির অনুরোধ পাঠান', 'Send leave request')}
        </button>
      </section>

      {myLeaves.length > 0 && (
        <section className="space-y-2">
          <div className="text-xs font-bold text-[#5B6B62]">{bi('ছুটির তালিকা', 'Leave list')}</div>
          {myLeaves.map((leave) => (
            <div
              key={leave.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E9E4] pb-2.5 last:border-b-0 text-sm"
            >
              <span className="text-[#14201A]">
                {formatDisplayDate(leave.fromDate, lang)} – {formatDisplayDate(leave.toDate, lang)}
                {leave.reason ? ` · ${leave.reason}` : ''}
                <span
                  className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    leave.status === 'approved'
                      ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                      : leave.status === 'pending'
                        ? 'bg-[#FFF7ED] text-[#C2410C]'
                        : 'bg-[#F1F5F2] text-[#5B6B62]'
                  }`}
                >
                  {bi(LEAVE_STATUS_LABEL[leave.status].bn, LEAVE_STATUS_LABEL[leave.status].en)}
                </span>
              </span>
              {(leave.status === 'pending' || leave.status === 'approved') &&
                leave.toDate >= today && (
                  <button type="button" className={ghostBtn} onClick={() => void cancel(leave)}>
                    {bi('বাতিল করুন', 'Cancel')}
                  </button>
                )}
            </div>
          ))}
        </section>
      )}
    </SheetShell>
  );
};

/* ------------------------------------------------------------------ */
/* Fines                                                               */
/* ------------------------------------------------------------------ */

interface FineSheetProps extends SheetBaseProps {
  /** When set, adding a fine defaults to this date and the list highlights the month. */
  defaultDate?: string;
  monthLabel?: string;
}

export const FineSheet: React.FC<FineSheetProps> = ({
  open,
  onClose,
  mess,
  members,
  member,
  defaultDate,
  monthLabel,
}) => {
  const { bi, lang } = usePreferences();
  const { planLeave } = useMess();
  const { showToast } = useToast();
  const actor = useActor(mess, members);
  const today = getTodayDhakaYMD();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(defaultDate ?? today);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [waiveDrafts, setWaiveDrafts] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editReason, setEditReason] = useState('');

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setReason('');
    setNote('');
    setDate(defaultDate ?? today);
    setEditingId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member.id]);

  if (!open) return null;

  const myFines = planLeave.fines
    .filter((f) => f.memberId === member.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs);
  const activeTotal = myFines
    .filter((f) => f.status === 'active')
    .reduce((acc, f) => acc + f.amount, 0);

  const handleAdd = async () => {
    setSaving(true);
    try {
      await addFine({
        messId: mess.id,
        member,
        amount: Number(amount),
        reason,
        date,
        note,
        actor,
      });
      showToast(bi('জরিমানা যোগ হয়েছে', 'Fine added'));
      setAmount('');
      setReason('');
      setNote('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleWaive = async (fine: FineDoc) => {
    try {
      await waiveFine({
        messId: mess.id,
        fine,
        member,
        waiveReason: waiveDrafts[fine.id] ?? '',
        actor,
      });
      showToast(bi('জরিমানা মাফ করা হয়েছে', 'Fine waived'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    }
  };

  const handleEdit = async (fine: FineDoc) => {
    try {
      await editFine({
        messId: mess.id,
        fine,
        member,
        amount: Number(editAmount),
        reason: editReason,
        actor,
      });
      showToast(bi('জরিমানা বদলানো হয়েছে', 'Fine updated'));
      setEditingId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    }
  };

  const handleComment = async (fine: FineDoc, dispute: boolean) => {
    try {
      await commentOnFine({
        messId: mess.id,
        fine,
        member,
        members,
        text: commentDrafts[fine.id] ?? '',
        dispute,
        actor,
      });
      setCommentDrafts((prev) => ({ ...prev, [fine.id]: '' }));
      showToast(dispute ? bi('আপত্তি জানানো হয়েছে', 'Dispute sent') : bi('মন্তব্য গেছে', 'Comment sent'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('হয়নি', 'Failed'), 'error');
    }
  };

  const isSelf = member.uid === actor.uid;

  return (
    <SheetShell
      title={bi('জরিমানা', 'Fines')}
      subtitle={`${member.name}${monthLabel ? ` · ${monthLabel}` : ''} · ${bi('মোট জরিমানা', 'Total fines')} ${formatTaka(activeTotal)}`}
      onClose={onClose}
    >
      {actor.isManager && (
        <section className="rounded-2xl border border-[#E3E9E4] bg-[#F7F8F5] px-4 py-3.5 space-y-3">
          <h3 className="text-sm font-bold text-[#14201A] flex items-center gap-2">
            <Gavel className="w-4 h-4 text-[#F97316]" />
            {bi('জরিমানা যোগ করুন', 'Add fine')}
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={bi('পরিমাণ ৳', 'Amount ৳')}
              className={inputClass}
            />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={bi('কারণ — যেমন: বাজার ডিউটি মিস', 'Reason — e.g. missed bazar duty')}
            className={inputClass}
          />
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
            className={inputClass}
          />
          <button
            type="button"
            className={`${primaryBtn} w-full`}
            disabled={saving}
            onClick={() => void handleAdd()}
          >
            {bi('জরিমানা যোগ করুন', 'Add fine')}
          </button>
          <p className="text-xs text-[#5B6B62]">
            {bi(
              'জরিমানা হিসাবের আলাদা লাইনে যোগ হবে — মিল রেট বা ফান্ডে ঢুকবে না।',
              'The fine is its own হিসাব line — it never enters the meal rate or fund.'
            )}
          </p>
        </section>
      )}

      {myFines.length === 0 ? (
        <p className="text-sm text-[#5B6B62] text-center py-4">
          {bi('কোনো জরিমানা নেই।', 'No fines.')}
        </p>
      ) : (
        <section className="space-y-3">
          {myFines.map((fine) => (
            <article
              key={fine.id}
              className="rounded-2xl border border-[#E3E9E4] bg-white px-4 py-3.5 space-y-2.5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className={`text-base font-extrabold tabular-nums ${
                    fine.status === 'waived'
                      ? 'line-through text-[#5B6B62]'
                      : 'text-[#DC2626]'
                  }`}
                >
                  {formatTaka(fine.amount)}
                </span>
                <span className="text-xs text-[#5B6B62] tabular-nums">
                  {formatDisplayDate(fine.date, lang)}
                </span>
              </div>
              <p className={`text-sm font-semibold text-[#14201A] ${fine.status === 'waived' ? 'line-through' : ''}`}>
                {fine.reason}
              </p>
              {fine.note && <p className="text-xs text-[#5B6B62]">{fine.note}</p>}
              {fine.status === 'waived' && (
                <p className="text-xs font-semibold text-[#0B5D3B]">
                  {bi('মাফ করা হয়েছে', 'Waived')}
                  {fine.waivedByName ? ` · ${fine.waivedByName}` : ''}
                  {fine.waiveReason ? ` · ${fine.waiveReason}` : ''}
                </p>
              )}

              {fine.comments.length > 0 && (
                <div className="space-y-1.5 border-t border-[#E3E9E4] pt-2">
                  {fine.comments.map((c) => (
                    <p key={c.id} className="text-xs text-[#14201A]">
                      <span className="font-bold">{c.authorName}</span>
                      {c.dispute && (
                        <span className="ml-1.5 rounded-full bg-[#FFF7ED] text-[#C2410C] px-1.5 py-0.5 text-[10px] font-bold">
                          {bi('আপত্তি', 'Dispute')}
                        </span>
                      )}
                      {' — '}
                      {c.text}
                    </p>
                  ))}
                </div>
              )}

              {(isSelf || actor.isManager) && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={commentDrafts[fine.id] ?? ''}
                    onChange={(e) =>
                      setCommentDrafts((prev) => ({ ...prev, [fine.id]: e.target.value }))
                    }
                    placeholder={
                      isSelf && !actor.isManager
                        ? bi('আপত্তি / মন্তব্য লিখুন', 'Write a dispute / comment')
                        : bi('মন্তব্য লিখুন', 'Write a comment')
                    }
                    className={`${inputClass} flex-1`}
                  />
                  <button
                    type="button"
                    className={ghostBtn}
                    onClick={() => void handleComment(fine, isSelf && !actor.isManager)}
                  >
                    {isSelf && !actor.isManager ? bi('আপত্তি জানান', 'Dispute') : bi('পাঠান', 'Send')}
                  </button>
                </div>
              )}

              {actor.isManager && fine.status === 'active' && (
                <div className="space-y-2 border-t border-[#E3E9E4] pt-2.5">
                  {editingId === fine.id ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button type="button" className={`${primaryBtn} flex-1`} onClick={() => void handleEdit(fine)}>
                          {bi('সেভ করুন', 'Save')}
                        </button>
                        <button type="button" className={ghostBtn} onClick={() => setEditingId(null)}>
                          {bi('বাতিল', 'Cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={ghostBtn}
                        onClick={() => {
                          setEditingId(fine.id);
                          setEditAmount(String(fine.amount));
                          setEditReason(fine.reason);
                        }}
                      >
                        {bi('বদলান', 'Edit')}
                      </button>
                      <input
                        type="text"
                        value={waiveDrafts[fine.id] ?? ''}
                        onChange={(e) =>
                          setWaiveDrafts((prev) => ({ ...prev, [fine.id]: e.target.value }))
                        }
                        placeholder={bi('মাফের কারণ', 'Waive reason')}
                        className={`${inputClass} flex-1 min-w-[140px]`}
                      />
                      <button type="button" className={primaryBtn} onClick={() => void handleWaive(fine)}>
                        {bi('মাফ করুন', 'Waive')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </SheetShell>
  );
};
