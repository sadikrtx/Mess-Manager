import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import {
  canPerformManagerAdminAction,
  computeRepeatOffenderFlags,
  type MessVerificationChecklist,
} from '../../lib/adminEngine';
import {
  adminModerateFeedComment,
  adminModerateFeedPost,
  adminSetFeedBanUser,
  adminToggleMessVerified,
  adminWarnFeedUser,
  fetchAllAdminUsersAndMesses,
  fetchAllFeedCommentsForAdmin,
  fetchAllFeedPostsForAdmin,
  fetchMessVerificationCriteria,
  type AdminFeedCommentItem,
  type AdminFeedPostItem,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { formatDisplayDate } from '../../lib/dateUtils';
import {
  TOLET_STATUS_META,
  formatToLetStatusLabel,
  formatToLetTypeLabel,
  type ToLetPost,
  type ToLetReport,
  type ToLetStatus,
} from '../../lib/toLetEngine';
import {
  adminRemoveToLetPost,
  adminSetToLetHidden,
  adminToggleToLetVerified,
  adminUpdateReportStatus,
  fetchAllToLetPostsForAdmin,
  fetchToLetReportsForAdmin,
} from '../../lib/toLetService';

interface AdminToLetTabProps {
  actorUid: string;
  actorEmail: string;
  adminRole: PlatformAdminRole;
}

type AdminModSubTab = 'posts' | 'feed' | 'reports' | 'verify';

type ReasonActionModal =
  | { kind: 'tolet_hide' | 'tolet_remove'; post: ToLetPost }
  | { kind: 'feed_hide' | 'feed_remove'; post: AdminFeedPostItem }
  | { kind: 'comment_hide'; comment: AdminFeedCommentItem }
  | { kind: 'warn_user' | 'ban_user' | 'unban_user'; uid: string; name: string }
  | { kind: 'mess_verify' | 'mess_revoke'; mess: AdminMessSummary };

export const AdminToLetTab: React.FC<AdminToLetTabProps> = ({
  actorUid,
  actorEmail,
  adminRole,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const canModerate = canPerformManagerAdminAction(adminRole);

  const [subTab, setSubTab] = useState<AdminModSubTab>('posts');
  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [feedPosts, setFeedPosts] = useState<AdminFeedPostItem[]>([]);
  const [feedComments, setFeedComments] = useState<AdminFeedCommentItem[]>([]);
  const [reports, setReports] = useState<ToLetReport[]>([]);
  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [usersById, setUsersById] = useState<Record<string, AdminUserSummary>>({});
  const [criteriaByMess, setCriteriaByMess] = useState<Record<string, MessVerificationChecklist>>({});
  const [checkingMessId, setCheckingMessId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ToLetStatus>('all');
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'reviewed' | 'dismissed'>('open');
  const [highlightPostId, setHighlightPostId] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [reasonModal, setReasonModal] = useState<ReasonActionModal | null>(null);
  const [reasonText, setReasonText] = useState('');

  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [pList, rList, fpList, fcList, dir] = await Promise.all([
        fetchAllToLetPostsForAdmin(),
        fetchToLetReportsForAdmin(),
        fetchAllFeedPostsForAdmin().catch(() => []),
        fetchAllFeedCommentsForAdmin().catch(() => []),
        fetchAllAdminUsersAndMesses().catch(() => ({ users: [], messes: [] })),
      ]);
      setPosts(pList);
      setReports(rList);
      setFeedPosts(fpList);
      setFeedComments(fcList);
      setMesses(dir.messes);
      const uMap: Record<string, AdminUserSummary> = {};
      for (const u of dir.users) uMap[u.uid] = u;
      setUsersById(uMap);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bn
            ? 'তথ্য লোড করা যায়নি।'
            : 'Failed to load moderation data.',
        'err'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const repeatFlags = useMemo(() => computeRepeatOffenderFlags(reports), [reports]);

  const filteredPosts = useMemo(() => {
    if (statusFilter === 'all') return posts;
    return posts.filter((p) => p.status === statusFilter);
  }, [posts, statusFilter]);

  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return reports;
    return reports.filter((r) => r.status === reportFilter);
  }, [reports, reportFilter]);

  const openReportCount = reports.filter((r) => r.status === 'open').length;

  const handleToggleVerifyPost = async (post: ToLetPost) => {
    if (!canModerate) return;
    setBusyId(post.id);
    try {
      await adminToggleToLetVerified({
        post,
        verified: !post.verified,
        adminEmail: actorEmail,
      });
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, verified: !post.verified } : p))
      );
      showToast(
        !post.verified
          ? bn
            ? 'পোস্টটি যাচাইকৃত হিসেবে চিহ্নিত হয়েছে।'
            : 'Post marked verified.'
          : bn
            ? 'যাচাইকৃত ব্যাজ সরানো হয়েছে।'
            : 'Verified badge removed.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreToLet = async (post: ToLetPost) => {
    if (!canModerate) return;
    setBusyId(post.id);
    try {
      await adminSetToLetHidden({
        post,
        hidden: false,
        reason: '',
        adminEmail: actorEmail,
        adminUid: actorUid,
      });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, status: 'published', moderatedReason: null } : p
        )
      );
      showToast(bn ? 'পোস্ট পুনরায় দেখানো হয়েছে।' : 'Post restored.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreFeedPost = async (post: AdminFeedPostItem) => {
    if (!canModerate) return;
    setBusyId(post.id);
    try {
      await adminModerateFeedPost({
        post,
        mode: 'restore',
        reason: '',
        adminEmail: actorEmail,
        adminUid: actorUid,
      });
      setFeedPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, status: 'active', moderatedReason: null } : p
        )
      );
      showToast(bn ? 'ফিড পোস্ট ফিরিয়ে আনা হয়েছে।' : 'Feed post restored.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreComment = async (comment: AdminFeedCommentItem) => {
    if (!canModerate) return;
    setBusyId(comment.id);
    try {
      await adminModerateFeedComment({
        comment,
        hidden: false,
        reason: '',
        adminEmail: actorEmail,
      });
      setFeedComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, hidden: false, moderatedReason: null } : c
        )
      );
      showToast(bn ? 'মন্তব্য পুনরায় দেখানো হয়েছে।' : 'Comment restored.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckCriteria = async (mess: AdminMessSummary) => {
    setCheckingMessId(mess.id);
    try {
      const checklist = await fetchMessVerificationCriteria({
        id: mess.id,
        deactivated: mess.deactivated,
        memberCount: mess.memberCount,
      });
      setCriteriaByMess((prev) => ({ ...prev, [mess.id]: checklist }));
    } finally {
      setCheckingMessId(null);
    }
  };

  const handleConfirmModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasonModal || !canModerate) return;
    const cleanReason = reasonText.trim();
    if (reasonModal.kind !== 'unban_user' && cleanReason.length < 3) return;

    setBusyId('modal');
    try {
      if (reasonModal.kind === 'tolet_hide') {
        await adminSetToLetHidden({
          post: reasonModal.post,
          hidden: true,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === reasonModal.post.id
              ? { ...p, status: 'hidden', moderatedReason: cleanReason }
              : p
          )
        );
        showToast(bn ? 'পোস্ট লুকানো হয়েছে।' : 'Post hidden.');
      } else if (reasonModal.kind === 'tolet_remove') {
        await adminRemoveToLetPost({
          post: reasonModal.post,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === reasonModal.post.id
              ? { ...p, status: 'removed', moderatedReason: cleanReason }
              : p
          )
        );
        showToast(bn ? 'পোস্ট সরানো হয়েছে।' : 'Post removed.');
      } else if (reasonModal.kind === 'feed_hide' || reasonModal.kind === 'feed_remove') {
        const mode = reasonModal.kind === 'feed_hide' ? 'hide' : 'remove';
        await adminModerateFeedPost({
          post: reasonModal.post,
          mode,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        setFeedPosts((prev) =>
          prev.map((p) =>
            p.id === reasonModal.post.id
              ? {
                  ...p,
                  status: mode === 'hide' ? 'hidden' : 'removed',
                  moderatedReason: cleanReason,
                }
              : p
          )
        );
        showToast(bn ? 'ফিড পোস্ট মডারেট করা হয়েছে।' : 'Feed post moderated.');
      } else if (reasonModal.kind === 'comment_hide') {
        await adminModerateFeedComment({
          comment: reasonModal.comment,
          hidden: true,
          reason: cleanReason,
          adminEmail: actorEmail,
        });
        setFeedComments((prev) =>
          prev.map((c) =>
            c.id === reasonModal.comment.id
              ? { ...c, hidden: true, moderatedReason: cleanReason }
              : c
          )
        );
        showToast(bn ? 'মন্তব্য লুকানো হয়েছে।' : 'Comment hidden.');
      } else if (reasonModal.kind === 'warn_user') {
        await adminWarnFeedUser({
          targetUid: reasonModal.uid,
          targetName: reasonModal.name,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        showToast(bn ? 'সতর্কবার্তা পাঠানো হয়েছে।' : 'Warning sent.');
      } else if (reasonModal.kind === 'ban_user' || reasonModal.kind === 'unban_user') {
        const banning = reasonModal.kind === 'ban_user';
        await adminSetFeedBanUser({
          targetUid: reasonModal.uid,
          targetName: reasonModal.name,
          banned: banning,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        setUsersById((prev) => ({
          ...prev,
          [reasonModal.uid]: {
            ...(prev[reasonModal.uid] || ({ uid: reasonModal.uid, name: reasonModal.name } as AdminUserSummary)),
            feedBanned: banning,
            feedBanReason: banning ? cleanReason : null,
          },
        }));
        showToast(
          banning
            ? bn
              ? 'ফিড থেকে ব্যবহারকারী নিষিদ্ধ করা হয়েছে (হিসাব অক্ষুণ্ণ)।'
              : 'User banned from feed (hisab unaffected).'
            : bn
              ? 'ফিড নিষেধাজ্ঞা প্রত্যাহার করা হয়েছে।'
              : 'User unbanned from feed.'
        );
      } else if (reasonModal.kind === 'mess_verify' || reasonModal.kind === 'mess_revoke') {
        const verify = reasonModal.kind === 'mess_verify';
        await adminToggleMessVerified({
          mess: reasonModal.mess,
          verified: verify,
          reason: cleanReason,
          adminEmail: actorEmail,
        });
        setMesses((prev) =>
          prev.map((m) =>
            m.id === reasonModal.mess.id
              ? { ...m, verified: verify, verifiedReason: verify ? cleanReason : null }
              : m
          )
        );
        setPosts((prev) =>
          prev.map((p) =>
            p.messId === reasonModal.mess.id ? { ...p, verified: verify } : p
          )
        );
        showToast(
          verify
            ? bn
              ? 'মেস যাচাইকৃত ব্যাজ প্রদান করা হয়েছে।'
              : 'Mess verified badge granted.'
            : bn
              ? 'মেস যাচাইকৃত ব্যাজ বাতিল করা হয়েছে।'
              : 'Mess verified badge revoked.'
        );
      }
      setReasonModal(null);
      setReasonText('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleReportStatus = async (
    reportId: string,
    status: 'reviewed' | 'dismissed'
  ) => {
    if (!canModerate) return;
    setBusyId(reportId);
    try {
      await adminUpdateReportStatus({
        reportId,
        status,
        adminEmail: actorEmail,
      });
      setReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, status } : r))
      );
      showToast(
        status === 'reviewed'
          ? bn
            ? 'রিপোর্ট পর্যালোচনাকৃত।'
            : 'Report reviewed.'
          : bn
            ? 'রিপোর্ট বাতিল করা হয়েছে।'
            : 'Report dismissed.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const modalTitle = (() => {
    if (!reasonModal) return '';
    switch (reasonModal.kind) {
      case 'tolet_hide':
        return bn ? 'To-Let পোস্ট লুকানোর কারণ' : 'Reason to Hide To-Let';
      case 'tolet_remove':
        return bn ? 'ভুয়া To-Let পোস্ট সরানোর কারণ' : 'Reason to Remove To-Let';
      case 'feed_hide':
        return bn ? 'ফিড পোস্ট লুকানোর কারণ' : 'Reason to Hide Feed Post';
      case 'feed_remove':
        return bn ? 'ফিড পোস্ট সরানোর কারণ' : 'Reason to Remove Feed Post';
      case 'comment_hide':
        return bn ? 'মন্তব্য লুকানোর কারণ' : 'Reason to Hide Comment';
      case 'warn_user':
        return bn ? 'ব্যবহারকারীকে সতর্কবার্তা পাঠান' : 'Send Policy Warning';
      case 'ban_user':
        return bn ? 'ফিড থেকে নিষিদ্ধ করার কারণ' : 'Reason to Ban from Feed';
      case 'unban_user':
        return bn ? 'ফিড নিষেধাজ্ঞা প্রত্যাহার' : 'Restore Feed Access';
      case 'mess_verify':
        return bn ? 'মেস যাচাইকৃত ব্যাজ প্রদানের কারণ' : 'Reason to Verify Mess';
      case 'mess_revoke':
        return bn ? 'মেস যাচাইকৃত ব্যাজ বাতিলের কারণ' : 'Reason to Revoke Badge';
    }
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">
            {bn ? 'ফিড মডারেশন ও মেস যাচাই' : 'Feed Moderation & Verification'}
          </h1>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            {bn
              ? 'গোপনীয়তা সুরক্ষিত: এখানে কোনো ফোন নম্বর, পূর্ণ ঠিকানা, ১:১ চ্যাট বা হিসাবের এন্ট্রি পড়া যায় না।'
              : 'Privacy safe: Phone numbers, exact addresses, 1:1 chats, and ledger entries are never accessible.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {toast && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm font-medium text-white shadow-sm ${
            toast.kind === 'err' ? 'bg-red-600' : 'bg-[#0B5D3B]'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* 4 Sub-tabs */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white p-1.5 shadow-sm sm:grid-cols-4 dark:bg-slate-900">
        {(
          [
            { id: 'posts', label: bn ? `To-Let (${posts.length})` : `To-Let (${posts.length})` },
            {
              id: 'feed',
              label: bn
                ? `ফিড/মন্তব্য (${feedPosts.length})`
                : `Feed (${feedPosts.length})`,
            },
            {
              id: 'reports',
              label: bn ? 'রিপোর্ট কিউ' : 'Reports',
              badge: openReportCount,
            },
            {
              id: 'verify',
              label: bn ? `মেস যাচাই (${messes.length})` : `Verify (${messes.length})`,
            },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition sm:text-sm ${
              subTab === t.id
                ? 'bg-[#0B5D3B] text-white'
                : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <span>{t.label}</span>
            {'badge' in t && t.badge > 0 && (
              <span className="rounded-full bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 1. To-Let Posts */}
      {subTab === 'posts' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'published', 'paused', 'hidden', 'removed', 'closed', 'draft'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] rounded-xl border px-2.5 text-xs font-semibold ${
                    statusFilter === st
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {st === 'all' ? (bn ? 'সব' : 'All') : formatToLetStatusLabel(st, lang)}
                </button>
              )
            )}
          </div>

          {loading ? (
            <div className="h-32 animate-pulse rounded-2xl bg-white dark:bg-slate-900" />
          ) : filteredPosts.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-sm text-gray-500 dark:bg-slate-900 dark:text-slate-400">
              {bn ? 'কোনো পোস্ট পাওয়া যায়নি।' : 'No listings found.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                const meta = TOLET_STATUS_META[post.status];
                const repCount = repeatFlags.byTargetId[post.id] ?? 0;
                const isRepeat = repeatFlags.repeatTargetIds.has(post.id);
                const ownerUser = usersById[post.ownerUid];
                const isOwnerBanned = ownerUser?.feedBanned === true;

                return (
                  <div
                    key={post.id}
                    className={`rounded-2xl border bg-white p-4 shadow-sm dark:bg-slate-900 ${
                      highlightPostId === post.id
                        ? 'border-[#F97316] ring-2 ring-orange-200 dark:ring-orange-900'
                        : 'border-gray-100 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
                            {formatToLetStatusLabel(post.status, lang)}
                          </span>
                          {post.verified && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              <BadgeCheck className="h-3.5 w-3.5" />
                              {bn ? 'যাচাইকৃত' : 'Verified'}
                            </span>
                          )}
                          {isRepeat && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
                              <AlertTriangle className="h-3 w-3" />
                              {bn ? `বারবার রিপোর্ট (${repCount})` : `Repeat (${repCount})`}
                            </span>
                          )}
                          {isOwnerBanned && (
                            <span className="rounded-lg bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              {bn ? 'ফিড ব্যানড' : 'Feed banned'}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-gray-900 dark:text-white">
                          {post.messName} · {post.area}
                        </h3>
                        <p className="text-xs text-gray-600 dark:text-slate-300">
                          {formatToLetTypeLabel(post.type, lang)} · ৳{post.monthlyRent.toLocaleString('en-US')}/{bn ? 'মাস' : 'mo'} ·{' '}
                          {formatDisplayDate(post.availableFrom, lang)} · {post.seatsRemaining}/{post.seatsTotal}
                        </p>
                        {post.moderatedReason && (
                          <p className="mt-1.5 rounded-lg bg-red-50 px-2.5 py-1 text-[11px] text-red-700 dark:bg-red-950/50 dark:text-red-300">
                            {bn ? 'কারণ:' : 'Reason:'} {post.moderatedReason}
                          </p>
                        )}
                      </div>
                      {post.photos[0] && (
                        <img
                          src={post.photos[0]}
                          alt=""
                          className="h-16 w-16 shrink-0 rounded-xl object-cover"
                        />
                      )}
                    </div>

                    {canModerate && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-gray-100 pt-2.5 dark:border-slate-800">
                        <button
                          type="button"
                          disabled={busyId === post.id}
                          onClick={() => void handleToggleVerifyPost(post)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-gray-200 bg-white px-2.5 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <BadgeCheck className="h-3.5 w-3.5" />
                          {post.verified ? (bn ? 'যাচাই সরান' : 'Unverify') : (bn ? 'যাচাই করুন' : 'Verify')}
                        </button>
                        {post.status === 'hidden' || post.status === 'removed' ? (
                          <button
                            type="button"
                            onClick={() => void handleRestoreToLet(post)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#0B5D3B] px-2.5 text-xs font-semibold text-white"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {bn ? 'ফিরিয়ে আনুন' : 'Restore'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setReasonModal({ kind: 'tolet_hide', post });
                                setReasonText('');
                              }}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800"
                            >
                              <EyeOff className="h-3.5 w-3.5" />
                              {bn ? 'লুকান' : 'Hide'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReasonModal({ kind: 'tolet_remove', post });
                                setReasonText('');
                              }}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {bn ? 'সরান' : 'Remove'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReasonModal({
                              kind: 'warn_user',
                              uid: post.ownerUid,
                              name: ownerUser?.name || post.messName,
                            });
                            setReasonText('');
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-2.5 text-xs font-semibold text-orange-800"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {bn ? 'সতর্ক করুন' : 'Warn'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReasonModal({
                              kind: isOwnerBanned ? 'unban_user' : 'ban_user',
                              uid: post.ownerUid,
                              name: ownerUser?.name || post.messName,
                            });
                            setReasonText('');
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-300 bg-white px-2.5 text-xs font-semibold text-red-700"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          {isOwnerBanned ? (bn ? 'ব্যান তুলুন' : 'Unban') : (bn ? 'ফিড ব্যান' : 'Ban feed')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. Feed Posts & Comments */}
      {subTab === 'feed' && (
        <div className="space-y-4">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">
              {bn ? `ফিড পোস্ট (${feedPosts.length})` : `Feed Posts (${feedPosts.length})`}
            </h2>
            {feedPosts.length === 0 ? (
              <p className="rounded-2xl bg-white p-6 text-center text-xs text-gray-500 dark:bg-slate-900">
                {bn ? 'কোনো ফিড পোস্ট নেই।' : 'No feed posts.'}
              </p>
            ) : (
              feedPosts.map((fp) => {
                const authorUser = usersById[fp.authorUid];
                const isBanned = authorUser?.feedBanned === true;
                return (
                  <div
                    key={fp.id}
                    className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B]">
                        {fp.type === 'tips' ? (bn ? 'টিপস' : 'Tips') : (bn ? 'সিট খুঁজছি' : 'Looking')}
                      </span>
                      <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                        {fp.status}
                      </span>
                      {isBanned && (
                        <span className="rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          {bn ? 'ফিড ব্যানড' : 'Banned'}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-gray-900 dark:text-white">
                      {fp.title}
                    </h3>
                    <p className="text-xs text-gray-500">
                      {fp.authorName} · {fp.area}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-gray-700 dark:text-slate-300">
                      {fp.body}
                    </p>
                    {fp.moderatedReason && (
                      <p className="mt-1 text-[11px] text-red-600">
                        {bn ? 'কারণ:' : 'Reason:'} {fp.moderatedReason}
                      </p>
                    )}
                    {canModerate && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-gray-100 pt-2 dark:border-slate-800">
                        {fp.status === 'hidden' || fp.status === 'removed' ? (
                          <button
                            type="button"
                            onClick={() => void handleRestoreFeedPost(fp)}
                            className="min-h-[34px] rounded-lg bg-[#0B5D3B] px-2.5 text-xs font-semibold text-white"
                          >
                            {bn ? 'ফিরিয়ে আনুন' : 'Restore'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setReasonModal({ kind: 'feed_hide', post: fp });
                                setReasonText('');
                              }}
                              className="min-h-[34px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800"
                            >
                              {bn ? 'লুকান' : 'Hide'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReasonModal({ kind: 'feed_remove', post: fp });
                                setReasonText('');
                              }}
                              className="min-h-[34px] rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700"
                            >
                              {bn ? 'সরান' : 'Remove'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReasonModal({ kind: 'warn_user', uid: fp.authorUid, name: fp.authorName });
                            setReasonText('');
                          }}
                          className="min-h-[34px] rounded-lg border border-orange-200 bg-orange-50 px-2.5 text-xs font-semibold text-orange-800"
                        >
                          {bn ? 'সতর্ক' : 'Warn'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReasonModal({
                              kind: isBanned ? 'unban_user' : 'ban_user',
                              uid: fp.authorUid,
                              name: fp.authorName,
                            });
                            setReasonText('');
                          }}
                          className="min-h-[34px] rounded-lg border border-red-300 px-2.5 text-xs font-semibold text-red-700"
                        >
                          {isBanned ? (bn ? 'ব্যান তুলুন' : 'Unban') : (bn ? 'ফিড ব্যান' : 'Ban')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900 dark:text-white">
              <MessageSquare className="h-4 w-4 text-[#0B5D3B]" />
              {bn ? `ফিড মন্তব্য (${feedComments.length})` : `Feed Comments (${feedComments.length})`}
            </h2>
            {feedComments.length === 0 ? (
              <p className="rounded-2xl bg-white p-6 text-center text-xs text-gray-500 dark:bg-slate-900">
                {bn ? 'কোনো মন্তব্য নেই।' : 'No comments.'}
              </p>
            ) : (
              feedComments.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border border-gray-100 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-gray-900 dark:text-white">
                        {c.authorName}{' '}
                        {c.hidden && (
                          <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-700">
                            {bn ? 'লুকানো' : 'Hidden'}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-gray-700 dark:text-slate-300">{c.text}</p>
                    </div>
                    {canModerate && (
                      c.hidden ? (
                        <button
                          type="button"
                          onClick={() => void handleRestoreComment(c)}
                          className="shrink-0 rounded-lg bg-[#0B5D3B] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          {bn ? 'দেখান' : 'Restore'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setReasonModal({ kind: 'comment_hide', comment: c });
                            setReasonText('');
                          }}
                          className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800"
                        >
                          {bn ? 'লুকান' : 'Hide'}
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3. Unified Reports Queue */}
      {subTab === 'reports' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(['open', 'reviewed', 'dismissed', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setReportFilter(st)}
                className={`min-h-[34px] rounded-xl border px-3 text-xs font-semibold ${
                  reportFilter === st
                    ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                    : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                {st === 'open'
                  ? bn ? 'খোলা' : 'Open'
                  : st === 'reviewed'
                    ? bn ? 'পর্যালোচনাকৃত' : 'Reviewed'
                    : st === 'dismissed'
                      ? bn ? 'বাতিল' : 'Dismissed'
                      : bn ? 'সব' : 'All'}
              </button>
            ))}
          </div>

          {filteredReports.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-sm text-gray-500 dark:bg-slate-900 dark:text-slate-400">
              {bn ? 'কোনো রিপোর্ট নেই।' : 'No reports in this queue.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReports.map((rep) => {
                const targetCount = repeatFlags.byTargetId[rep.targetId] ?? 1;
                const messCount = rep.messId && rep.messId !== 'feed' ? (repeatFlags.byMessId[rep.messId] ?? 0) : 0;
                const isRepeat =
                  repeatFlags.repeatTargetIds.has(rep.targetId) ||
                  (rep.messId !== 'feed' && repeatFlags.repeatMessIds.has(rep.messId));

                return (
                  <div
                    key={rep.id}
                    className={`rounded-2xl border bg-white p-4 shadow-sm dark:bg-slate-900 ${
                      isRepeat ? 'border-red-300 dark:border-red-900' : 'border-gray-100 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                            <ShieldAlert className="h-3 w-3" />
                            {rep.targetType}
                          </span>
                          {isRepeat && (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <AlertTriangle className="h-3 w-3" />
                              {bn
                                ? `বারবার অভিযুক্ত (লক্ষ্য: ${targetCount}${messCount > 0 ? `, মেস: ${messCount}` : ''})`
                                : `Repeat Offender (${targetCount})`}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1 text-sm font-bold text-gray-900 dark:text-white">
                          {rep.messName} · {rep.postArea}
                        </h3>
                        <p className="text-xs text-gray-500">
                          {bn ? 'রিপোর্টকারী:' : 'Reporter:'} {rep.reporterName}
                        </p>
                      </div>
                      {rep.targetType === 'post' && (
                        <button
                          type="button"
                          onClick={() => {
                            setHighlightPostId(rep.postId);
                            setStatusFilter('all');
                            setSubTab('posts');
                          }}
                          className="min-h-[34px] rounded-xl border border-gray-200 px-3 text-xs font-semibold text-[#0B5D3B]"
                        >
                          {bn ? 'পোস্ট দেখুন' : 'View Post'}
                        </button>
                      )}
                    </div>

                    <p className="mt-2 rounded-xl bg-[#F7F8F5] p-2.5 text-sm text-gray-800 dark:bg-slate-800 dark:text-slate-100">
                      {rep.reason}
                    </p>

                    {canModerate && rep.status === 'open' && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleReportStatus(rep.id, 'reviewed')}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 text-xs font-semibold text-white"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {bn ? 'পর্যালোচনাকৃত' : 'Mark Reviewed'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleReportStatus(rep.id, 'dismissed')}
                          className="min-h-[36px] rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700"
                        >
                          {bn ? 'বাতিল' : 'Dismiss'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. Mess Verification Criteria & Badge Control */}
      {subTab === 'verify' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <p className="font-bold">
              {bn ? 'যাচাইকৃত (Verified) ব্যাজ নীতিমালা' : 'Verification Criteria Policy'}
            </p>
            <p className="mt-0.5">
              {bn
                ? 'কোনো মেসকে স্বয়ংক্রিয়ভাবে বা অর্থের বিনিময়ে ব্যাজ দেওয়া হয় না। অ্যাডমিন ম্যানুয়ালি যাচাই করে দেবেন: (১) মেস সক্রিয়, (২) কমপক্ষে ২ জন সদস্য, (৩) হিসাব/বাজার/মিল কার্যকলাপ রয়েছে (শুধু অস্তিত্ব গণনা, কোনো এন্ট্রি পড়া হয় না)।'
                : 'Never auto-granted or sold. Admin verifies: (1) Active mess, (2) >=2 members, (3) Existing meal/bazar activity (aggregate existence check only — zero ledger content read).'}
            </p>
          </div>

          <div className="space-y-2.5">
            {messes.map((m) => {
              const check = criteriaByMess[m.id];
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                          {m.name}
                        </h3>
                        {m.verified && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <BadgeCheck className="h-3 w-3" />
                            {bn ? 'যাচাইকৃত' : 'Verified'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">
                        {m.area || (bn ? 'এলাকা উল্লেখ নেই' : 'No area')} ·{' '}
                        <span className="tabular-nums">{m.memberCount}</span> {bn ? 'সদস্য' : 'members'} ·{' '}
                        {m.managerName}
                      </p>
                      {m.verifiedReason && (
                        <p
                          className={`mt-1 text-[11px] ${
                            m.verified
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-orange-700 dark:text-orange-300'
                          }`}
                        >
                          {m.verified
                            ? bn ? 'যাচাই নোট:' : 'Verified note:'
                            : bn ? 'বাতিলের কারণ:' : 'Revoked reason:'}{' '}
                          {m.verifiedReason}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={checkingMessId === m.id}
                        onClick={() => void handleCheckCriteria(m)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-gray-200 px-2.5 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:text-slate-200"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {checkingMessId === m.id
                          ? bn ? 'যাচাই...' : 'Checking...'
                          : bn ? 'যোগ্যতা দেখুন' : 'Check criteria'}
                      </button>
                      {canModerate && (
                        <button
                          type="button"
                          onClick={() => {
                            setReasonModal({
                              kind: m.verified ? 'mess_revoke' : 'mess_verify',
                              mess: m,
                            });
                            setReasonText('');
                          }}
                          className={`min-h-[36px] rounded-xl px-3 text-xs font-bold text-white ${
                            m.verified ? 'bg-red-600' : 'bg-[#0B5D3B]'
                          }`}
                        >
                          {m.verified
                            ? bn ? 'ব্যাজ বাতিল' : 'Revoke'
                            : bn ? 'ব্যাজ দিন' : 'Grant badge'}
                        </button>
                      )}
                    </div>
                  </div>

                  {check && (
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-[#F7F8F5] p-2.5 text-[11px] dark:bg-slate-950">
                      <span className={check.isActive ? 'font-semibold text-emerald-700' : 'text-red-600'}>
                        {check.isActive ? '✓' : '✕'} {bn ? 'সক্রিয় মেস' : 'Active'}
                      </span>
                      <span className={check.hasMinMembers ? 'font-semibold text-emerald-700' : 'text-red-600'}>
                        {check.hasMinMembers ? '✓' : '✕'} {bn ? '≥২ সদস্য' : '≥2 members'}
                      </span>
                      <span className={check.hasRecentHisabActivity ? 'font-semibold text-emerald-700' : 'text-amber-600'}>
                        {check.hasRecentHisabActivity ? '✓' : '✕'} {bn ? 'হিসাব চালু' : 'Hisab active'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Universal Mandatory Reason Modal */}
      {reasonModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmModal(e)}
            className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">{modalTitle}</h3>
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              rows={3}
              maxLength={300}
              required={reasonModal.kind !== 'unban_user'}
              placeholder={
                bn
                  ? 'আবশ্যিক কারণ লিখুন (অডিট লগে সংরক্ষিত হবে)...'
                  : 'Required reason (logged in audit trail)...'
              }
              className="w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="min-h-[42px] rounded-xl border border-gray-200 px-4 text-xs font-semibold"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={
                  busyId === 'modal' ||
                  (reasonModal.kind !== 'unban_user' && reasonText.trim().length < 3)
                }
                className="min-h-[42px] rounded-xl bg-[#0B5D3B] px-4 text-xs font-bold text-white disabled:opacity-50"
              >
                {bn ? 'নিশ্চিত করুন' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
