import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  Compass,
  History,
  Home,
  Loader2,
  QrCode,
  X,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { db } from '../lib/firebase';
import { bi } from '../lib/i18n';
import {
  cancelMyJoinRequest,
  fetchMyPendingJoinRequests,
  type PendingJoinRequestSummary,
} from '../lib/joinProService';
import { expirePerformanceShareOnDecision } from '../lib/performanceReportService';

interface OnboardingChoiceProps {
  displayName: string;
}

export const OnboardingChoice: React.FC<OnboardingChoiceProps> = ({ displayName }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { lang, t } = usePreferences();
  const { showToast } = useToast();
  const { archivedMesses, membershipPeriods, refreshMesses } = useMess();

  const [pendingRequests, setPendingRequests] = useState<PendingJoinRequestSummary[]>([]);
  const [cancellingMessId, setCancellingMessId] = useState<string | null>(null);

  const hasPastArchive =
    archivedMesses.length > 0 || membershipPeriods.some((p) => p.status === 'left');

  useEffect(() => {
    if (!user?.uid) {
      setPendingRequests([]);
      return;
    }
    let active = true;
    void fetchMyPendingJoinRequests(user.uid).then((items) => {
      if (active) setPendingRequests(items);
    });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  // Listen for real-time manager approval/rejection on active pending requests
  const pendingKey = pendingRequests.map((r) => r.messId).join(',');
  useEffect(() => {
    if (!user?.uid || pendingRequests.length === 0) return;
    const unsubs = pendingRequests.map((req) =>
      onSnapshot(
        doc(db, 'messes', req.messId, 'joinRequests', user.uid),
        (snap) => {
          if (!snap.exists()) return;
          const status = snap.data()?.status;
          if (status === 'approved') {
            setPendingRequests((prev) => prev.filter((item) => item.messId !== req.messId));
            void refreshMesses(req.messId);
          } else if (status === 'rejected' || status === 'cancelled') {
            setPendingRequests((prev) => prev.filter((item) => item.messId !== req.messId));
          }
        },
        () => {
          // Ignore listener failure cleanly
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, pendingKey]);

  const handleCancelRequest = async (req: PendingJoinRequestSummary) => {
    if (!user?.uid || cancellingMessId) return;
    setCancellingMessId(req.messId);
    try {
      await cancelMyJoinRequest(req.messId, user.uid);
      await expirePerformanceShareOnDecision({
        messId: req.messId,
        applicantUid: user.uid,
        decision: 'withdrawn',
      });
      setPendingRequests((prev) => prev.filter((item) => item.messId !== req.messId));
      showToast(
        bi(lang, 'যোগদানের অনুরোধ বাতিল করা হয়েছে।', 'Join request cancelled.')
      );
    } catch {
      showToast(
        bi(lang, 'অনুরোধ বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not cancel request.'),
        'error'
      );
    } finally {
      setCancellingMessId(null);
    }
  };

  const hasPendingRequest = pendingRequests.length > 0;

  return (
    <section className="mx-auto max-w-[720px] py-2 sm:py-6 space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#14201A] dark:text-[#ECF3EE] tracking-tight">
          {t('onboarding.welcome', { name: displayName })}
        </h1>
        <p className="mt-1.5 text-base sm:text-lg text-[#5B6B62] dark:text-[#98ABA0]">
          {hasPendingRequest
            ? bi(
                lang,
                'আপনার যোগদানের অনুরোধ ম্যানেজারের অনুমোদনের অপেক্ষায় আছে।',
                'Your join request is waiting for manager approval.'
              )
            : t('onboarding.subtitle')}
        </p>
      </div>

      {/* Pending Join Request Banner (hides Create Mess while pending) */}
      {hasPendingRequest && (
        <div className="space-y-3">
          {pendingRequests.map((req) => {
            const isCancelling = cancellingMessId === req.messId;
            return (
              <div
                key={req.messId}
                className="rounded-2xl bg-[#FFF7ED] dark:bg-orange-950/35 border border-[#FDBA74] dark:border-orange-700/60 p-4 sm:p-5 shadow-soft"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm sm:text-base font-bold text-[#9A3412] dark:text-orange-200">
                        {bi(lang, 'অনুমোদনের অপেক্ষায়', 'Pending Approval')}
                      </h2>
                      <span className="rounded-md bg-white/80 dark:bg-orange-900/50 px-2 py-0.5 text-[11px] font-bold text-[#C2410C] dark:text-orange-200">
                        {bi(lang, 'অনুরোধ পাঠানো হয়েছে', 'Request sent')}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#14201A] dark:text-white truncate">
                      {req.messName || bi(lang, 'মেস', 'Mess')}
                      {req.area ? ` • ${req.area}` : ''}
                    </p>
                    {req.sourceSeatLabel && (
                      <p className="mt-0.5 text-xs font-medium text-[#5B6B62] dark:text-orange-100/80">
                        {bi(lang, `সিট: ${req.sourceSeatLabel}`, `Seat: ${req.sourceSeatLabel}`)}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-[#7C2D12] dark:text-orange-100/85 leading-relaxed">
                      {bi(
                        lang,
                        'ম্যানেজার অনুমোদন করলেই আপনি সরাসরি মেসের মিল, হিসাব, চ্যাট, ভোট ও অভিযোগে ঢুকতে পারবেন। অপেক্ষা থাকা অবস্থায় নতুন মেস তৈরি বন্ধ রাখা হয়েছে।',
                        'As soon as the manager approves, you will enter Meals, Hisab, Chat, Polls, and Complaints. Creating a new mess is hidden while your request is pending.'
                      )}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {req.inviteCode && (
                        <button
                          type="button"
                          onClick={() => navigate(`/join/${req.inviteCode}`)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <span>{bi(lang, 'আবেদন দেখুন', 'View request')}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isCancelling}
                        onClick={() => void handleCancelRequest(req)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#FDBA74] dark:border-orange-700/60 hover:bg-orange-50 text-[#C2410C] dark:text-orange-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {isCancelling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <X className="w-3.5 h-3.5" />
                        )}
                        <span>{bi(lang, 'অনুরোধ বাতিল', 'Cancel request')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Featured Mess Feed Card (Primary discovery surface for non-members & left users) */}
      <button
        type="button"
        onClick={() => navigate('/app/feed')}
        className="group w-full rounded-2xl bg-gradient-to-r from-[#0B5D3B] via-[#084D30] to-[#063D27] text-white p-5 sm:p-6 text-left shadow-soft flex items-center justify-between gap-4 transition-transform active:scale-[0.995] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
      >
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <Compass className="w-6 h-6 text-[#FDBA74]" strokeWidth={2.1} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg sm:text-xl font-bold leading-snug">
                {bi(lang, 'মেস ফিড দেখুন', 'Explore Mess Feed')}
              </span>
              <span className="rounded-md bg-[#F97316] px-2 py-0.5 text-[11px] font-bold text-white">
                {bi(lang, 'নতুন', 'Feed')}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-white/85">
              {bi(
                lang,
                'এলাকা ও ভাড়া অনুযায়ী খালি সিট/রুম খুঁজুন অথবা "সিট খুঁজছি" পোস্ট দিন',
                'Browse vacant seats/rooms by area & rent or post a seat request'
              )}
            </p>
          </div>
        </div>
        <ArrowRight className="w-5 h-5 text-white/90 shrink-0 transition-transform group-hover:translate-x-0.5" />
      </button>

      <div className={`grid grid-cols-1 ${hasPendingRequest ? '' : 'md:grid-cols-2'} gap-4 sm:gap-5`}>
        {/* Choice 1: Create new mess (Manager) — Hidden while join request is pending */}
        {!hasPendingRequest && (
          <button
            type="button"
            onClick={() => navigate('/app/create-mess')}
            className="group min-h-[112px] md:min-h-[168px] w-full rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-6 text-left shadow-soft flex flex-row md:flex-col items-center md:items-start justify-between gap-4 transition-transform active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
          >
            <div className="flex md:flex-col items-center md:items-start gap-4 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <Home className="w-6 h-6 text-white" strokeWidth={2.1} />
              </div>
              <div className="min-w-0">
                <span className="block text-lg sm:text-xl font-bold leading-snug">
                  {t('onboarding.createTitle')}
                </span>
                <span className="mt-1 inline-block text-xs font-semibold text-white/80">
                  {bi(lang, 'ম্যানেজার হিসেবে', 'As manager')}
                </span>
              </div>
            </div>

            <ArrowRight className="w-5 h-5 text-white/85 shrink-0 transition-transform group-hover:translate-x-0.5 md:self-end" />
          </button>
        )}

        {/* Choice 2: Join via invite / Claim offline record (Member) */}
        <button
          type="button"
          onClick={() => navigate('/app/join')}
          className={`group min-h-[112px] ${hasPendingRequest ? '' : 'md:min-h-[168px]'} w-full rounded-2xl bg-white dark:bg-[#13201A] border-2 border-[#0B5D3B] text-[#14201A] dark:text-[#ECF3EE] p-6 text-left shadow-soft flex ${hasPendingRequest ? 'flex-row items-center' : 'flex-row md:flex-col items-center md:items-start'} justify-between gap-4 hover:bg-[#EAF4EE]/45 transition-all active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2`}
        >
          <div className={`flex ${hasPendingRequest ? 'flex-row items-center' : 'md:flex-col items-center md:items-start'} gap-4 min-w-0`}>
            <div className="w-12 h-12 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <QrCode className="w-6 h-6" strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <span className="block text-lg sm:text-xl font-bold leading-snug text-[#14201A] dark:text-[#ECF3EE]">
                {t('onboarding.joinTitle')}
              </span>
              <span className="mt-1 inline-block text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                {bi(lang, 'সদস্য হিসেবে বা অফলাইন হিসাব যুক্ত করুন', 'As member or link offline record')}
              </span>
            </div>
          </div>

          <ArrowRight className={`w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 transition-transform group-hover:translate-x-0.5 ${hasPendingRequest ? '' : 'md:self-end'}`} />
        </button>
      </div>

      {hasPastArchive && (
        <button
          type="button"
          onClick={() => navigate('/app/my-history')}
          className="w-full rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/45 p-4 text-left shadow-soft flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bi(lang, 'আমার ইতিহাস ও পূর্বের মেস আর্কাইভ', 'My History & Past Mess Archive')}
              </span>
              <span className="block text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                {bi(lang, 'আগের মেসের হিসাব ও মেয়াদ দেখুন (read-only)', 'View past mess ledgers & periods (read-only)')}
              </span>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] shrink-0" />
        </button>
      )}
    </section>
  );
};
