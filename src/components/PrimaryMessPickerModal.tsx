import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  Home,
  Loader2,
  MapPin,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  canArchiveMessDuringPrimarySelection,
  getMembershipRoleLabel,
  groupPrimaryPickerMesses,
  resolveEffectivePeriodRole,
} from '../lib/membershipPeriodEngine';

export const PrimaryMessPickerModal: React.FC = () => {
  const { multiActiveMesses, resolvePrimaryMess } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [selectedId, setSelectedId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const groupedMesses = useMemo(
    () => groupPrimaryPickerMesses(multiActiveMesses),
    [multiActiveMesses]
  );

  // Default to the first mess where the user is manager (or first overall) so fewest handovers are needed
  useEffect(() => {
    if (groupedMesses.length === 0) return;
    setSelectedId((prev) => {
      if (prev && groupedMesses.some((g) => g.representative.id === prev)) return prev;
      const managedBlocking = groupedMesses.find(
        (g) => !canArchiveMessDuringPrimarySelection(g.representative)
      );
      return managedBlocking?.representative.id ?? groupedMesses[0].representative.id;
    });
  }, [groupedMesses]);

  const selectedMessObj = useMemo(
    () =>
      groupedMesses.find((g) => g.representative.id === selectedId)?.representative ??
      multiActiveMesses.find((m) => m.id === selectedId) ??
      null,
    [groupedMesses, multiActiveMesses, selectedId]
  );

  const totalDuplicateExtras = useMemo(
    () => groupedMesses.reduce((sum, g) => sum + Math.max(0, g.duplicateCount - 1), 0),
    [groupedMesses]
  );

  const blockingOtherManagers = useMemo(
    () =>
      multiActiveMesses.filter(
        (m) => m.id !== selectedId && !canArchiveMessDuringPrimarySelection(m)
      ),
    [multiActiveMesses, selectedId]
  );

  const handleConfirm = async () => {
    if (!selectedMessObj || blockingOtherManagers.length > 0 || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await resolvePrimaryMess(selectedMessObj);
      if (result.archivedCount > 0) {
        showToast(
          bi(
            `মূল মেস নির্ধারিত: ${selectedMessObj.name} (অন্য ${result.archivedCount}টি রেকর্ড নিরাপদে আর্কাইভ হয়েছে)`,
            `Primary mess set: ${selectedMessObj.name} (${result.archivedCount} other record(s) archived safely)`
          )
        );
      } else {
        showToast(
          bi(
            `মূল মেস নির্ধারিত হয়েছে: ${selectedMessObj.name}`,
            `Primary mess set: ${selectedMessObj.name}`
          )
        );
      }
      navigate(`/app?mess=${encodeURIComponent(selectedMessObj.id)}`, { replace: true });
    } catch (err) {
      console.error('Primary mess selection failed:', err);
      setErrorMessage(
        getSafeUiErrorMessage(
          err,
          bi(
            'মূল মেস নির্ধারণ করা যায়নি। আবার চেষ্টা করুন।',
            'Could not save primary mess selection. Please try again.'
          ),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (multiActiveMesses.length < 2) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="primary-mess-picker-title"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-2xl">
        <div className="bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white px-5 py-5 sm:px-6 sm:py-6">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/20 px-3 py-1 text-xs font-semibold">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{bi('একটি সক্রিয় মেসের নিয়ম', 'One-active-mess rule')}</span>
          </div>
          <h2
            id="primary-mess-picker-title"
            className="mt-3 text-xl sm:text-2xl font-bold leading-snug"
          >
            {bi('আপনার মূল মেস বেছে নিন', 'Choose your primary mess')}
          </h2>
          <p className="mt-2 text-sm text-white/90 leading-relaxed">
            {bi(
              'একসাথে কেবল একটি মেস সক্রিয় রাখা যাবে। যেটি বেছে নেবেন সেটি সক্রিয় থাকবে; অন্য মেসগুলো শুধু দেখার জন্য (আর্কাইভ) সংরক্ষিত থাকবে—কোনো হিসাব, মিল বা বাজার ডেটা মুছে যাবে না।',
              'Only one mess can stay active at a time. The mess you select remains active; others are archived as read-only—no accounts, meals, or bazar data will be deleted.'
            )}
          </p>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {totalDuplicateExtras > 0 && (
            <div className="rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/30 p-3.5 text-xs sm:text-sm text-[#92400E] leading-relaxed">
              {bi(
                `একই নামের ডুপ্লিকেট খালি রেকর্ড পাওয়া গেছে (${totalDuplicateExtras}টি অতিরিক্ত)। মূল মেস নিশ্চিত করলে সব ডুপ্লিকেট রেকর্ড নিরাপদে আর্কাইভ হবে—কোনো হিসাব ডেটা মুছে যাবে না।`,
                `Duplicate empty records with the same name were detected (${totalDuplicateExtras} extra). Confirming your primary mess will safely archive them all read-only—no account data will be deleted.`
              )}
            </div>
          )}

          <div className="space-y-2.5">
            {groupedMesses.map((group) => {
              const mess = group.representative;
              const selected = mess.id === selectedId;
              const role = resolveEffectivePeriodRole(mess.myRole, mess.myIsHelper);
              const roleLabel = getMembershipRoleLabel(role, lang);
              const needsHandover = !canArchiveMessDuringPrimarySelection(mess);

              return (
                <button
                  key={group.key}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setSelectedId(mess.id);
                    setErrorMessage(null);
                  }}
                  className={`w-full text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#EAF4EE]/70 border-[#0B5D3B] ring-1 ring-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] hover:bg-[#F7F8F5]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          selected
                            ? 'bg-[#0B5D3B] text-white'
                            : 'bg-[#F7F8F5] text-[#0B5D3B] border border-[#E3E9E4]'
                        }`}
                      >
                        <Home className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base font-bold text-[#14201A] break-words">
                            {mess.name}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              role === 'manager'
                                ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30'
                                : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]'
                            }`}
                          >
                            {roleLabel}
                          </span>
                          {group.duplicateCount > 1 && (
                            <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#F59E0B]/30 tabular-nums">
                              {bi(
                                `${group.duplicateCount}টি ডুপ্লিকেট রেকর্ড`,
                                `${group.duplicateCount} duplicate records`
                              )}
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B6B62]">
                          {mess.area && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-[#0B5D3B]" />
                              {mess.area}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Users className="w-3.5 h-3.5 text-[#0B5D3B]" />
                            {bi(`সদস্য: ${mess.memberCount} জন`, `Members: ${mess.memberCount}`)}
                          </span>
                          {mess.myJoinDate && (
                            <span className="tabular-nums">
                              {bi('যোগ:', 'Joined:')} {formatDisplayDate(mess.myJoinDate, lang)}
                            </span>
                          )}
                        </div>

                        {needsHandover && !selected && (
                          <div className="mt-2 text-xs font-semibold text-[#B45309]">
                            {bi(
                              'আর্কাইভ করার আগে ম্যানেজার দায়িত্ব হস্তান্তর প্রয়োজন',
                              'Manager handover required before archiving'
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-1 border ${
                        selected
                          ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                          : 'border-[#CBD5CE] bg-white'
                      }`}
                    >
                      {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.8} />}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {blockingOtherManagers.length > 0 && (
            <div className="rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/30 p-4 space-y-2.5">
              <div className="flex items-start gap-2 text-sm text-[#92400E] font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <span>
                  {bi(
                    `আপনি "${blockingOtherManagers[0].name}" মেসের ম্যানেজার। এটিকে আর্কাইভ করার আগে অন্য সদস্যের কাছে দায়িত্ব হস্তান্তর করুন, অথবা এই মেসটিকে মূল মেস হিসেবে বেছে নিন।`,
                    `You are the manager of "${blockingOtherManagers[0].name}". Hand over the role before archiving it, or choose it as your primary mess.`
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const target = blockingOtherManagers[0];
                  navigate(`/app/polls?mess=${encodeURIComponent(target.id)}&tab=election`);
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {bi('ম্যানেজার দায়িত্ব হস্তান্তর করুন', 'Hand over manager role')}
              </button>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            disabled={!selectedMessObj || blockingOtherManagers.length > 0 || submitting}
            onClick={() => void handleConfirm()}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
            <span>
              {bi('এই মেসটি মূল মেস হিসেবে রাখুন', 'Keep this as my primary mess')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
