import React, { useEffect, useState } from 'react';
import {
  Ban,
  BedDouble,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldAlert,
  ShieldOff,
  UserCheck,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  type BlockedJoinUserRecord,
  type JoinRequestRecord,
} from '../lib/joinProEngine';
import {
  approveJoinRequest,
  blockJoinUser,
  rejectJoinRequest,
  subscribeBlockedJoinUsers,
  subscribeMessJoinRequests,
  unblockJoinUser,
} from '../lib/joinProService';
import type { Mess } from '../lib/messService';
import { UserPerformanceReportCard } from './PerformanceReportCard';
import type { PerformanceShareRecord } from '../lib/performanceReportEngine';
import {
  expirePerformanceShareOnDecision,
  fetchActivePerformanceShareForManager,
} from '../lib/performanceReportService';

interface JoinRequestsCardProps {
  mess: Mess;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  isHelper: boolean;
  isOnline: boolean;
  onMemberApproved?: () => void;
}

export const JoinRequestsCard: React.FC<JoinRequestsCardProps> = ({
  mess,
  actorUid,
  actorName,
  isManager,
  isHelper,
  isOnline,
  onMemberApproved,
}) => {
  const { bi } = usePreferences();
  const { showToast } = useToast();

  const canManageRequests = isManager || isHelper;
  const [requests, setRequests] = useState<JoinRequestRecord[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedJoinUserRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showBlocked, setShowBlocked] = useState(false);
  const [sharesByUid, setSharesByUid] = useState<Record<string, PerformanceShareRecord>>({});
  const [sharesLoading, setSharesLoading] = useState(false);

  useEffect(() => {
    if (!canManageRequests) return;
    return subscribeMessJoinRequests(mess.id, true, setRequests);
  }, [mess.id, canManageRequests]);

  useEffect(() => {
    if (!isManager) return;
    return subscribeBlockedJoinUsers(mess.id, true, setBlockedUsers);
  }, [mess.id, isManager]);

  useEffect(() => {
    if (!isManager) {
      setSharesLoading(false);
      return;
    }
    const pendingUids = requests.filter((r) => r.status === 'pending').map((r) => r.userId);
    if (pendingUids.length === 0) {
      setSharesByUid({});
      setSharesLoading(false);
      return;
    }
    let active = true;
    setSharesLoading(true);
    Promise.all(
      pendingUids.map(async (uid) => {
        const share = await fetchActivePerformanceShareForManager(mess.id, uid);
        return [uid, share] as const;
      })
    )
      .then((pairs) => {
        if (!active) return;
        const next: Record<string, PerformanceShareRecord> = {};
        for (const [uid, share] of pairs) {
          if (share) next[uid] = share;
        }
        setSharesByUid(next);
      })
      .finally(() => {
        if (active) setSharesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mess.id, isManager, requests]);

  if (!canManageRequests) return null;

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  if (pendingRequests.length === 0 && blockedUsers.length === 0) {
    return null;
  }

  const handleApprove = async (req: JoinRequestRecord) => {
    if (busyId || !isOnline) return;
    if (!isManager) {
      showToast(
        bi(
          'চূড়ান্ত অনুমোদনের আগে ম্যানেজারকে আবেদনকারীর পারফরম্যান্স রিপোর্ট যাচাই করতে হবে।',
          'The manager must review the consented performance report before final approval.'
        ),
        'error'
      );
      return;
    }
    if (!sharesByUid[req.userId]) {
      showToast(
        bi(
          'আবেদনকারী পারফরম্যান্স রিপোর্ট দেখার সম্মতি দেননি — অনুমোদন স্থগিত রাখা হয়েছে।',
          'Applicant has not consented to share their performance report — approval is blocked.'
        ),
        'error'
      );
      return;
    }
    setBusyId(req.id);
    try {
      await approveJoinRequest({
        mess,
        request: req,
        actorUid,
        actorName,
      });
      await expirePerformanceShareOnDecision({
        messId: mess.id,
        applicantUid: req.userId,
        decision: 'approved',
      });
      setSharesByUid((prev) => {
        const next = { ...prev };
        delete next[req.userId];
        return next;
      });
      showToast(
        bi(
          `${req.userName}-কে মেসে যুক্ত করা হয়েছে ✓`,
          `${req.userName} approved and added ✓`
        )
      );
      onMemberApproved?.();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err ?? '');
      const lower = rawMsg.toLowerCase();
      let errorText: string;
      if (lower.includes('not-found') || lower.includes('no document to update')) {
        errorText = bi(
          'অনুরোধ বা আমন্ত্রণের তথ্য পাওয়া যায়নি। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।',
          'The request or invite could not be found. Please refresh and try again.'
        );
      } else if (lower.includes('permission')) {
        errorText = bi(
          'অনুমোদন করা যায়নি — সার্ভার অনুমতি দেয়নি বা ব্যবহারকারী অন্য কোনো মেসে যুক্ত থাকতে পারেন। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।',
          'Could not approve — server denied the request or the user may already be active in another mess. Please refresh and try again.'
        );
      } else if (lower.includes('unavailable') || lower.includes('network')) {
        errorText = bi(
          'ইন্টারনেট সংযোগ দুর্বল। কিছুক্ষণ পর আবার চেষ্টা করুন।',
          'Weak internet connection. Please try again shortly.'
        );
      } else {
        errorText = bi('অনুরোধ অনুমোদন করা যায়নি।', 'Could not approve join request.');
      }
      showToast(errorText, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: JoinRequestRecord) => {
    if (busyId || !isOnline) return;
    setBusyId(req.id);
    try {
      await rejectJoinRequest({
        messId: mess.id,
        request: req,
        reason: rejectReason,
        actorUid,
        actorName,
      });
      await expirePerformanceShareOnDecision({
        messId: mess.id,
        applicantUid: req.userId,
        decision: 'rejected',
      });
      setSharesByUid((prev) => {
        const next = { ...prev };
        delete next[req.userId];
        return next;
      });
      setRejectingId(null);
      setRejectReason('');
      showToast(bi('অনুরোধ প্রত্যাখ্যান করা হয়েছে এবং রিপোর্ট দেখার অনুমতি শেষ হয়েছে।', 'Join request rejected and report access expired.'));
    } catch {
      showToast(bi('প্রত্যাখ্যান করা যায়নি।', 'Could not reject request.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleBlock = async (req: JoinRequestRecord) => {
    if (!isManager || busyId || !isOnline) return;
    setBusyId(req.id);
    try {
      await blockJoinUser({
        messId: mess.id,
        targetUid: req.userId,
        targetName: req.userName,
        reason: rejectReason,
        actorUid,
        actorName,
        rejectPendingRequest: req.status === 'pending',
      });
      await expirePerformanceShareOnDecision({
        messId: mess.id,
        applicantUid: req.userId,
        decision: 'rejected',
      });
      setSharesByUid((prev) => {
        const next = { ...prev };
        delete next[req.userId];
        return next;
      });
      setRejectingId(null);
      setRejectReason('');
      showToast(
        bi(
          `${req.userName}-কে ব্লক তালিকায় যুক্ত করা হয়েছে।`,
          `${req.userName} added to block list.`
        )
      );
    } catch {
      showToast(bi('ব্লক করা যায়নি।', 'Could not block user.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnblock = async (entry: BlockedJoinUserRecord) => {
    if (!isManager || busyId || !isOnline) return;
    setBusyId(entry.userId);
    try {
      await unblockJoinUser(mess.id, entry.userId);
      showToast(bi(`${entry.userName}-কে আনব্লক করা হয়েছে ✓`, `${entry.userName} unblocked ✓`));
    } catch {
      showToast(bi('আনব্লক করা যায়নি।', 'Could not unblock user.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E3E9E4] dark:border-slate-800 shadow-soft overflow-hidden">
      <div className="px-4 py-3.5 border-b border-[#E3E9E4] dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <UserCheck className="w-4 h-4 text-[#F97316] shrink-0" />
          <h2 className="text-sm font-bold text-[#14201A] dark:text-slate-100 truncate">
            {bi('যোগদানের অনুরোধ', 'Join requests')}
          </h2>
          {pendingRequests.length > 0 && (
            <span className="rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[11px] font-bold tabular-nums">
              {pendingRequests.length}
            </span>
          )}
        </div>
      </div>

      {pendingRequests.length > 0 && (
        <div className="divide-y divide-[#E3E9E4] dark:divide-slate-800">
          {pendingRequests.map((req) => {
            const isBusy = busyId === req.id;
            const isRejectOpen = rejectingId === req.id;
            return (
              <div key={req.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {req.userPhotoURL ? (
                      <img
                        src={req.userPhotoURL}
                        alt={req.userName}
                        className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold flex items-center justify-center shrink-0">
                        {(req.userName || 'U').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#14201A] dark:text-white truncate">
                        {req.userName}
                      </p>
                      {(req.sourceSeatLabel || req.sourcePostId) && (
                        <p className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-[#FFF7ED] text-[#C2410C] dark:bg-orange-950/60 dark:text-orange-300 px-2 py-0.5 text-[11px] font-semibold">
                          <BedDouble className="w-3 h-3" />
                          <span>
                            {req.sourceSeatLabel
                              ? bi(`সিট: ${req.sourceSeatLabel}`, `Seat: ${req.sourceSeatLabel}`)
                              : bi('সিট QR থেকে অনুরোধ', 'From Seat QR')}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {req.note && (
                  <p className="rounded-xl bg-[#F7F8F5] dark:bg-slate-800 px-3 py-2 text-xs text-[#14201A] dark:text-slate-200 leading-relaxed">
                    {req.note}
                  </p>
                )}

                {isManager && sharesByUid[req.userId] && (
                  <UserPerformanceReportCard
                    report={sharesByUid[req.userId].snapshot}
                    mode="manager_application"
                    defaultExpanded={true}
                    expiresNote={bi(
                      'সিদ্ধান্ত (অনুমোদন/প্রত্যাখ্যান) হলেই এই রিপোর্ট দেখার অনুমতি স্বয়ংক্রিয়ভাবে শেষ হবে।',
                      'Access automatically expires right after approve/reject decision.'
                    )}
                  />
                )}

                {isManager && !sharesLoading && !sharesByUid[req.userId] && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FFF7ED] dark:bg-orange-950/35 border border-[#F97316]/35 p-3 text-xs text-[#C2410C] dark:text-[#FDBA74] flex items-start gap-2"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {bi(
                        'আবেদনকারী পারফরম্যান্স রিপোর্ট দেখার সম্মতি দেননি — চূড়ান্ত অনুমোদনের আগে সম্মতি ও রিপোর্ট প্রয়োজন। আপনি চাইলে প্রত্যাখ্যান করতে পারেন।',
                        'Applicant has not consented to share their performance report — consent is required before approval. You may still reject.'
                      )}
                    </span>
                  </div>
                )}

                {!isManager && (
                  <p className="rounded-xl bg-[#F7F8F5] dark:bg-slate-800 px-3 py-2 text-[11px] text-[#5B6B62] dark:text-slate-300">
                    {bi(
                      'চূড়ান্ত অনুমোদন কেবল মেস ম্যানেজার আবেদনকারীর সম্মতিযুক্ত রিপোর্ট দেখে করতে পারবেন।',
                      'Final approval is restricted to the mess manager after reviewing the consented report.'
                    )}
                  </p>
                )}

                {isRejectOpen ? (
                  <div className="space-y-2 rounded-xl bg-[#FEF2F2] dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      maxLength={200}
                      placeholder={bi(
                        'প্রত্যাখ্যানের কারণ (ঐচ্ছিক)',
                        'Reason for rejection (optional)'
                      )}
                      className="w-full min-h-[42px] rounded-xl border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 px-3 text-xs text-[#14201A] dark:text-white focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isBusy || !isOnline}
                        onClick={() => void handleReject(req)}
                        className="min-h-[40px] px-3 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{bi('প্রত্যাখ্যান নিশ্চিত করুন', 'Confirm reject')}</span>
                      </button>
                      {isManager && (
                        <button
                          type="button"
                          disabled={isBusy || !isOnline}
                          onClick={() => void handleBlock(req)}
                          className="min-h-[40px] px-3 rounded-xl bg-[#14201A] text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>{bi('ব্লক করুন', 'Block')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingId(null);
                          setRejectReason('');
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] bg-white dark:bg-slate-800 text-xs font-semibold text-[#5B6B62] cursor-pointer"
                      >
                        {bi('বাতিল', 'Cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        isBusy ||
                        !isOnline ||
                        !isManager ||
                        sharesLoading ||
                        !sharesByUid[req.userId]
                      }
                      onClick={() => void handleApprove(req)}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>{bi('অনুমোদন', 'Approve')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || !isOnline}
                      onClick={() => {
                        setRejectingId(req.id);
                        setRejectReason('');
                      }}
                      className="min-h-[42px] px-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-800 text-[#DC2626] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{bi('প্রত্যাখ্যান', 'Reject')}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Manager-only Block List */}
      {isManager && blockedUsers.length > 0 && (
        <div className="border-t border-[#E3E9E4] dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowBlocked((v) => !v)}
            className="w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between text-xs font-bold text-[#5B6B62] dark:text-slate-300 hover:bg-[#F7F8F5] dark:hover:bg-slate-800/50 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldOff className="w-4 h-4 text-[#DC2626]" />
              <span>
                {bi(
                  `ব্লক তালিকা (${blockedUsers.length})`,
                  `Blocked users (${blockedUsers.length})`
                )}
              </span>
            </span>
            {showBlocked ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showBlocked && (
            <div className="divide-y divide-[#E3E9E4] dark:divide-slate-800 bg-[#F7F8F5]/60 dark:bg-slate-950/40">
              {blockedUsers.map((entry) => (
                <div
                  key={entry.userId}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#14201A] dark:text-white truncate">
                      {entry.userName}
                    </p>
                    {entry.reason && (
                      <p className="text-[11px] text-[#5B6B62] dark:text-slate-400 truncate">
                        {entry.reason}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busyId === entry.userId || !isOnline}
                    onClick={() => void handleUnblock(entry)}
                    className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-[#0B5D3B] disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {bi('আনব্লক', 'Unblock')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
