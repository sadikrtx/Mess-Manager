import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  DoorOpen,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import {
  ModerationAppealsInbox,
  ModerationKeywordsPanel,
  ModerationKpiStrip,
  ModerationReportQueuePro,
} from './AdminModerationProPanels';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import {
  canPerformModerationAction,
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
  setMessDeactivated,
  setUserDeactivated,
  type AdminFeedCommentItem,
  type AdminFeedPostItem,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { formatDisplayDate } from '../../lib/dateUtils';
import {
  computeModerationStats,
  type ModerationAppeal,
  type ModerationKeywordsConfig,
} from '../../lib/moderationEngine';
import {
  adminBulkResolveReports,
  adminDecideModerationAppeal,
  adminResolveReportWithDetails,
  fetchAllAppealsForAdmin,
  fetchModerationKeywords,
  saveModerationKeywords,
} from '../../lib/moderationService';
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
  fetchAllToLetPostsForAdmin,
  fetchToLetReportsForAdmin,
} from '../../lib/toLetService';

interface AdminToLetTabProps {
  actorUid: string;
  actorEmail: string;
  adminRole: PlatformAdminRole;
}

type AdminModSubTab =
  | 'reports'
  | 'appeals'
  | 'keywords'
  | 'posts'
  | 'feed'
  | 'verify';

type ReasonActionModal =
  | { kind: 'tolet_hide' | 'tolet_remove'; post: ToLetPost; reportId?: string }
  | {
      kind: 'feed_hide' | 'feed_remove';
      post: AdminFeedPostItem;
      reportId?: string;
    }
  | { kind: 'comment_hide'; comment: AdminFeedCommentItem; reportId?: string }
  | {
      kind: 'warn_user' | 'ban_user' | 'unban_user';
      uid: string;
      name: string;
      reportId?: string;
    }
  | { kind: 'disable_user'; user: AdminUserSummary; reportId?: string }
  | { kind: 'disable_mess'; mess: AdminMessSummary; reportId?: string }
  | { kind: 'mess_verify' | 'mess_revoke'; mess: AdminMessSummary }
  | { kind: 'report_review' | 'report_dismiss'; report: ToLetReport }
  | { kind: 'bulk_review' | 'bulk_dismiss'; reportIds: string[] }
  | { kind: 'appeal_accept' | 'appeal_reject'; appeal: ModerationAppeal };

const DAY_MS = 24 * 60 * 60 * 1000;

function formatMsDateTime(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

function getMessAgeDays(createdAtMs: number | null): number {
  if (!createdAtMs || !Number.isFinite(createdAtMs)) return 0;
  return Math.max(0, Math.floor((Date.now() - createdAtMs) / DAY_MS));
}

export const AdminToLetTab: React.FC<AdminToLetTabProps> = ({
  actorUid,
  actorEmail,
  adminRole,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const canModerate = canPerformModerationAction(adminRole);

  const [subTab, setSubTab] = useState<AdminModSubTab>('reports');
  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [feedPosts, setFeedPosts] = useState<AdminFeedPostItem[]>([]);
  const [feedComments, setFeedComments] = useState<AdminFeedCommentItem[]>([]);
  const [reports, setReports] = useState<ToLetReport[]>([]);
  const [appeals, setAppeals] = useState<ModerationAppeal[]>([]);
  const [keywordsCfg, setKeywordsCfg] = useState<ModerationKeywordsConfig>({
    keywords: [],
    updatedByEmail: null,
    updatedAtMs: 0,
  });
  const [savingKeywords, setSavingKeywords] = useState(false);
  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [usersById, setUsersById] = useState<Record<string, AdminUserSummary>>(
    {}
  );
  const [criteriaByMess, setCriteriaByMess] = useState<
    Record<string, MessVerificationChecklist>
  >({});
  const [checkingMessId, setCheckingMessId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ToLetStatus>('all');
  const [highlightPostId, setHighlightPostId] = useState<string | null>(null);
  const [highlightFeedId, setHighlightFeedId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [reasonModal, setReasonModal] = useState<ReasonActionModal | null>(null);
  const [reasonText, setReasonText] = useState('');

  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [pList, rList, fpList, fcList, dir, apList, kwCfg] =
        await Promise.all([
          fetchAllToLetPostsForAdmin(),
          fetchToLetReportsForAdmin(),
          fetchAllFeedPostsForAdmin().catch(() => []),
          fetchAllFeedCommentsForAdmin().catch(() => []),
          fetchAllAdminUsersAndMesses().catch(() => ({ users: [], messes: [] })),
          fetchAllAppealsForAdmin().catch(() => []),
          fetchModerationKeywords().catch(() => ({
            keywords: [],
            updatedByEmail: null,
            updatedAtMs: 0,
          })),
        ]);
      setPosts(pList);
      setReports(rList);
      setFeedPosts(fpList);
      setFeedComments(fcList);
      setAppeals(apList);
      setKeywordsCfg(kwCfg);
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

  useEffect(() => {
    if (!openMenuId) return;
    const handleClose = () => setOpenMenuId(null);
    window.addEventListener('click', handleClose);
    return () => window.removeEventListener('click', handleClose);
  }, [openMenuId]);

  const repeatFlags = useMemo(
    () => computeRepeatOffenderFlags(reports),
    [reports]
  );

  const filteredPosts = useMemo(() => {
    if (statusFilter === 'all') return posts;
    return posts.filter((p) => p.status === statusFilter);
  }, [posts, statusFilter]);

  const openReportCount = reports.filter((r) => r.status === 'open').length;
  const pendingAppealsCount = appeals.filter(
    (a) => a.status === 'pending'
  ).length;

  const moderationStats = useMemo(
    () => computeModerationStats(reports, appeals),
    [reports, appeals]
  );

  const feedPostsById = useMemo(() => {
    const map = new Map<string, AdminFeedPostItem>();
    for (const fp of feedPosts) map.set(fp.id, fp);
    return map;
  }, [feedPosts]);

  const toLetPostsById = useMemo(() => {
    const map = new Map<string, ToLetPost>();
    for (const p of posts) map.set(p.id, p);
    return map;
  }, [posts]);

  const commentsById = useMemo(() => {
    const map = new Map<string, AdminFeedCommentItem>();
    for (const c of feedComments) map.set(c.id, c);
    return map;
  }, [feedComments]);

  const messesById = useMemo(() => {
    const map = new Map<string, AdminMessSummary>();
    for (const m of messes) map.set(m.id, m);
    return map;
  }, [messes]);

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
        prev.map((p) =>
          p.id === post.id ? { ...p, verified: !post.verified } : p
        )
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
          p.id === post.id
            ? { ...p, status: 'published', moderatedReason: null }
            : p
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
          p.id === post.id
            ? { ...p, status: 'active', moderatedReason: null }
            : p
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
          c.id === comment.id
            ? { ...c, hidden: false, moderatedReason: null }
            : c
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
        closed: mess.closed,
        memberCount: mess.memberCount,
        createdAtMs: mess.createdAtMs,
      });
      setCriteriaByMess((prev) => ({ ...prev, [mess.id]: checklist }));
    } finally {
      setCheckingMessId(null);
    }
  };

  const handleJumpToParentPost = (comment: AdminFeedCommentItem) => {
    if (!comment.targetId) return;
    if (comment.targetType === 'tolet') {
      setHighlightPostId(comment.targetId);
      setStatusFilter('all');
      setSubTab('posts');
      window.setTimeout(() => {
        document
          .getElementById(`admin-tolet-${comment.targetId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    } else {
      setHighlightFeedId(comment.targetId);
      window.setTimeout(() => {
        document
          .getElementById(`admin-feed-${comment.targetId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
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
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'hide',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'hide',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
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
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'remove',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'remove',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(bn ? 'পোস্ট সরানো হয়েছে।' : 'Post removed.');
      } else if (
        reasonModal.kind === 'feed_hide' ||
        reasonModal.kind === 'feed_remove'
      ) {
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
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: mode,
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: mode,
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(
          bn ? 'ফিড পোস্ট মডারেট করা হয়েছে।' : 'Feed post moderated.'
        );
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
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'hide_comment',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'hide_comment',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(bn ? 'মন্তব্য লুকানো হয়েছে।' : 'Comment hidden.');
      } else if (reasonModal.kind === 'warn_user') {
        await adminWarnFeedUser({
          targetUid: reasonModal.uid,
          targetName: reasonModal.name,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'warn_user',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'warn_user',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(bn ? 'সতর্কবার্তা পাঠানো হয়েছে।' : 'Warning sent.');
      } else if (
        reasonModal.kind === 'ban_user' ||
        reasonModal.kind === 'unban_user'
      ) {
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
            ...(prev[reasonModal.uid] ||
              ({
                uid: reasonModal.uid,
                name: reasonModal.name,
              } as AdminUserSummary)),
            feedBanned: banning,
            feedBanReason: banning ? cleanReason : null,
          },
        }));
        if (banning && reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'ban_feed',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'ban_feed',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(
          banning
            ? bn
              ? 'ফিড থেকে ব্যবহারকারী নিষিদ্ধ করা হয়েছে (হিসাব অক্ষুণ্ণ)।'
              : 'User banned from feed (hisab unaffected).'
            : bn
              ? 'ফিড নিষেধাজ্ঞা প্রত্যাহার করা হয়েছে।'
              : 'User unbanned from feed.'
        );
      } else if (reasonModal.kind === 'disable_user') {
        await setUserDeactivated({
          targetUser: reasonModal.user,
          deactivated: true,
          reason: cleanReason,
          actorUid,
          actorEmail,
        });
        setUsersById((prev) => ({
          ...prev,
          [reasonModal.user.uid]: {
            ...prev[reasonModal.user.uid],
            deactivated: true,
          },
        }));
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'disable_user',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'disable_user',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(bn ? 'ব্যবহারকারী নিষ্ক্রিয় করা হয়েছে।' : 'User disabled.');
      } else if (reasonModal.kind === 'disable_mess') {
        await setMessDeactivated({
          messId: reasonModal.mess.id,
          messName: reasonModal.mess.name,
          deactivated: true,
          reason: cleanReason,
          actorEmail,
        });
        setMesses((prev) =>
          prev.map((m) =>
            m.id === reasonModal.mess.id ? { ...m, deactivated: true } : m
          )
        );
        if (reasonModal.reportId) {
          await adminResolveReportWithDetails({
            reportId: reasonModal.reportId,
            status: 'reviewed',
            action: 'disable_mess',
            note: cleanReason,
            adminEmail: actorEmail,
          });
          setReports((prev) =>
            prev.map((r) =>
              r.id === reasonModal.reportId
                ? {
                    ...r,
                    status: 'reviewed',
                    resolutionAction: 'disable_mess',
                    resolutionNote: cleanReason,
                    resolvedAtMs: Date.now(),
                    reviewedByEmail: actorEmail,
                    reviewedAtMs: Date.now(),
                  }
                : r
            )
          );
        }
        showToast(bn ? 'মেস নিষ্ক্রিয় করা হয়েছে।' : 'Mess disabled.');
      } else if (
        reasonModal.kind === 'report_review' ||
        reasonModal.kind === 'report_dismiss'
      ) {
        const status =
          reasonModal.kind === 'report_review' ? 'reviewed' : 'dismissed';
        const action = status === 'reviewed' ? 'approve' : 'dismiss';
        await adminResolveReportWithDetails({
          reportId: reasonModal.report.id,
          status,
          action,
          note: cleanReason,
          adminEmail: actorEmail,
        });
        setReports((prev) =>
          prev.map((r) =>
            r.id === reasonModal.report.id
              ? {
                  ...r,
                  status,
                  resolutionAction: action,
                  resolutionNote: cleanReason,
                  resolvedAtMs: Date.now(),
                  reviewedByEmail: actorEmail,
                  reviewedAtMs: Date.now(),
                }
              : r
          )
        );
        showToast(
          status === 'reviewed'
            ? bn
              ? 'রিপোর্ট অনুমোদিত / পর্যালোচনাকৃত।'
              : 'Report marked reviewed.'
            : bn
              ? 'রিপোর্ট বাতিল করা হয়েছে।'
              : 'Report dismissed.'
        );
      } else if (
        reasonModal.kind === 'bulk_review' ||
        reasonModal.kind === 'bulk_dismiss'
      ) {
        const status =
          reasonModal.kind === 'bulk_review' ? 'reviewed' : 'dismissed';
        const action = status === 'reviewed' ? 'bulk_review' : 'bulk_dismiss';
        const idSet = new Set(reasonModal.reportIds);
        await adminBulkResolveReports({
          reportIds: reasonModal.reportIds,
          status,
          action,
          note: cleanReason,
          adminEmail: actorEmail,
        });
        setReports((prev) =>
          prev.map((r) =>
            idSet.has(r.id)
              ? {
                  ...r,
                  status,
                  resolutionAction: action,
                  resolutionNote: cleanReason,
                  resolvedAtMs: Date.now(),
                  reviewedByEmail: actorEmail,
                  reviewedAtMs: Date.now(),
                }
              : r
          )
        );
        showToast(
          bn
            ? `${reasonModal.reportIds.length}টি রিপোর্ট হালনাগাদ হয়েছে।`
            : `${reasonModal.reportIds.length} report(s) updated.`
        );
      } else if (
        reasonModal.kind === 'appeal_accept' ||
        reasonModal.kind === 'appeal_reject'
      ) {
        const decision =
          reasonModal.kind === 'appeal_accept' ? 'accepted' : 'rejected';
        await adminDecideModerationAppeal({
          appeal: reasonModal.appeal,
          decision,
          adminNote: cleanReason,
          adminEmail: actorEmail,
        });
        setAppeals((prev) =>
          prev.map((a) =>
            a.id === reasonModal.appeal.id
              ? {
                  ...a,
                  status: decision,
                  adminNote: cleanReason,
                  reviewedByEmail: actorEmail,
                  reviewedAtMs: Date.now(),
                }
              : a
          )
        );
        if (decision === 'accepted') {
          const { targetType, targetId } = reasonModal.appeal;
          if (targetType === 'tolet_post') {
            setPosts((prev) =>
              prev.map((p) =>
                p.id === targetId
                  ? { ...p, status: 'published', moderatedReason: null }
                  : p
              )
            );
          } else if (targetType === 'feed_post') {
            setFeedPosts((prev) =>
              prev.map((p) =>
                p.id === targetId
                  ? { ...p, status: 'active', moderatedReason: null }
                  : p
              )
            );
          } else if (targetType === 'feed_comment') {
            setFeedComments((prev) =>
              prev.map((c) =>
                c.id === targetId
                  ? { ...c, hidden: false, moderatedReason: null }
                  : c
              )
            );
          } else if (targetType === 'feed_ban') {
            setUsersById((prev) => ({
              ...prev,
              [targetId]: prev[targetId]
                ? { ...prev[targetId], feedBanned: false, feedBanReason: null }
                : prev[targetId],
            }));
          } else if (targetType === 'account') {
            setUsersById((prev) => ({
              ...prev,
              [targetId]: prev[targetId]
                ? { ...prev[targetId], deactivated: false }
                : prev[targetId],
            }));
          }
        }
        showToast(
          decision === 'accepted'
            ? bn
              ? 'আপিল গৃহীত এবং কনটেন্ট/অ্যাক্সেস ফিরিয়ে আনা হয়েছে।'
              : 'Appeal accepted and content/access restored.'
            : bn
              ? 'আপিল প্রত্যাখ্যান করা হয়েছে।'
              : 'Appeal rejected.'
        );
      } else if (
        reasonModal.kind === 'mess_verify' ||
        reasonModal.kind === 'mess_revoke'
      ) {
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
              ? {
                  ...m,
                  verified: verify,
                  verifiedReason: verify ? cleanReason : null,
                }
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

  const handleQueueQuickAction = (
    kind:
      | 'report_review'
      | 'report_dismiss'
      | 'tolet_hide'
      | 'tolet_remove'
      | 'feed_hide'
      | 'feed_remove'
      | 'comment_hide'
      | 'warn_user'
      | 'ban_user'
      | 'disable_user'
      | 'disable_mess',
    rep: ToLetReport
  ) => {
    setReasonText('');
    if (kind === 'report_review' || kind === 'report_dismiss') {
      setReasonModal({ kind, report: rep });
      return;
    }
    if (kind === 'tolet_hide' || kind === 'tolet_remove') {
      const post = toLetPostsById.get(rep.postId) || toLetPostsById.get(rep.targetId);
      if (!post) {
        showToast(
          bn ? 'সিট পোস্টটি পাওয়া যায়নি।' : 'To-Let post not found.',
          'err'
        );
        return;
      }
      setReasonModal({ kind, post, reportId: rep.id });
      return;
    }
    if (kind === 'feed_hide' || kind === 'feed_remove') {
      const post = feedPostsById.get(rep.postId) || feedPostsById.get(rep.targetId);
      if (!post) {
        showToast(
          bn ? 'ফিড পোস্টটি পাওয়া যায়নি।' : 'Feed post not found.',
          'err'
        );
        return;
      }
      setReasonModal({ kind, post, reportId: rep.id });
      return;
    }
    if (kind === 'comment_hide') {
      const comment = commentsById.get(rep.targetId);
      if (!comment) {
        showToast(
          bn ? 'মন্তব্যটি পাওয়া যায়নি।' : 'Comment not found.',
          'err'
        );
        return;
      }
      setReasonModal({ kind: 'comment_hide', comment, reportId: rep.id });
      return;
    }
    if (kind === 'warn_user') {
      const user = usersById[rep.targetId];
      setReasonModal({
        kind: 'warn_user',
        uid: rep.targetId,
        name: user?.name || rep.messName || 'User',
        reportId: rep.id,
      });
      return;
    }
    if (kind === 'ban_user') {
      const user = usersById[rep.targetId];
      setReasonModal({
        kind: 'ban_user',
        uid: rep.targetId,
        name: user?.name || rep.messName || 'User',
        reportId: rep.id,
      });
      return;
    }
    if (kind === 'disable_user') {
      const user = usersById[rep.targetId];
      if (!user) {
        showToast(
          bn ? 'ব্যবহারকারী পাওয়া যায়নি।' : 'User record not found.',
          'err'
        );
        return;
      }
      setReasonModal({ kind: 'disable_user', user, reportId: rep.id });
      return;
    }
    if (kind === 'disable_mess') {
      const mess = messesById.get(rep.messId);
      if (!mess) {
        showToast(bn ? 'মেস পাওয়া যায়নি।' : 'Mess record not found.', 'err');
        return;
      }
      setReasonModal({ kind: 'disable_mess', mess, reportId: rep.id });
    }
  };

  const handleSaveKeywords = async (nextKeywords: string[]) => {
    if (!canModerate) return;
    setSavingKeywords(true);
    try {
      const saved = await saveModerationKeywords({
        keywords: nextKeywords,
        adminEmail: actorEmail,
      });
      setKeywordsCfg(saved);
      showToast(
        bn
          ? 'অটো-ফ্ল্যাগ কীওয়ার্ড সংরক্ষিত হয়েছে।'
          : 'Auto-flag keywords saved.'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bn
            ? 'কীওয়ার্ড সংরক্ষণ করা যায়নি।'
            : 'Failed to save keywords.',
        'err'
      );
    } finally {
      setSavingKeywords(false);
    }
  };

  const modalTitle = (() => {
    if (!reasonModal) return '';
    switch (reasonModal.kind) {
      case 'tolet_hide':
        return bn ? 'To-Let পোস্ট লুকানোর কারণ' : 'Reason to Hide To-Let';
      case 'tolet_remove':
        return bn
          ? 'ভুয়া To-Let পোস্ট সরানোর কারণ'
          : 'Reason to Remove To-Let';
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
      case 'disable_user':
        return bn
          ? 'ব্যবহারকারী অ্যাকাউন্ট নিষ্ক্রিয় করার কারণ'
          : 'Reason to Disable Account';
      case 'disable_mess':
        return bn ? 'মেস নিষ্ক্রিয় করার কারণ' : 'Reason to Disable Mess';
      case 'mess_verify':
        return bn
          ? 'মেস যাচাইকৃত ব্যাজ প্রদানের কারণ'
          : 'Reason to Verify Mess';
      case 'mess_revoke':
        return bn
          ? 'মেস যাচাইকৃত ব্যাজ বাতিলের কারণ'
          : 'Reason to Revoke Badge';
      case 'report_review':
        return bn
          ? 'রিপোর্ট অনুমোদন / পর্যালোচনার নোট'
          : 'Note for Approving / Reviewing Report';
      case 'report_dismiss':
        return bn ? 'রিপোর্ট বাতিলের কারণ' : 'Reason to Dismiss Report';
      case 'bulk_review':
        return bn
          ? `${reasonModal.reportIds.length}টি রিপোর্ট পর্যালোচনার নোট`
          : `Note for ${reasonModal.reportIds.length} Report(s)`;
      case 'bulk_dismiss':
        return bn
          ? `${reasonModal.reportIds.length}টি রিপোর্ট বাতিলের কারণ`
          : `Reason to Dismiss ${reasonModal.reportIds.length} Report(s)`;
      case 'appeal_accept':
        return bn
          ? 'আপিল গ্রহণ ও পুনর্বহালের নোট'
          : 'Note to Accept Appeal & Restore';
      case 'appeal_reject':
        return bn ? 'আপিল প্রত্যাখ্যানের কারণ' : 'Reason to Reject Appeal';
    }
  })();

  const subTabs = [
    {
      id: 'reports' as const,
      label: bn ? 'রিপোর্ট কিউ' : 'Reports',
      badge: openReportCount,
    },
    {
      id: 'appeals' as const,
      label: bn ? 'আপিল' : 'Appeals',
      badge: pendingAppealsCount,
    },
    {
      id: 'keywords' as const,
      label: bn ? 'কীওয়ার্ড' : 'Keywords',
      badge: keywordsCfg.keywords.length > 0 ? undefined : undefined,
    },
    {
      id: 'posts' as const,
      label: bn ? `সিট (${posts.length})` : `To-Let (${posts.length})`,
    },
    {
      id: 'feed' as const,
      label: bn ? `ফিড (${feedPosts.length})` : `Feed (${feedPosts.length})`,
    },
    {
      id: 'verify' as const,
      label: bn ? `যাচাই (${messes.length})` : `Verify (${messes.length})`,
    },
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={bn ? 'ফিড মডারেশন ও মেস যাচাই' : 'Feed Moderation & Verification'}
        subtitle={
          bn
            ? 'গোপনীয়তা সুরক্ষিত: ফোন নম্বর, পূর্ণ ঠিকানা, ১:১ চ্যাট বা হিসাবের এন্ট্রি পড়া যায় না'
            : 'Privacy safe: phone numbers, exact addresses, 1:1 chats, and ledger entries are never accessible'
        }
        actions={
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 ${loading ? 'animate-spin' : ''}`}
            />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {toast && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-sm ${
            toast.kind === 'err' ? 'bg-[#DC2626]' : 'bg-[#0B5D3B]'
          }`}
        >
          {toast.text}
        </div>
      )}

      <ModerationKpiStrip stats={moderationStats} loading={loading} />

      {/* 6 Sub-tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-1.5 shadow-soft">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === t.id
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24]'
            }`}
          >
            <span className="truncate">{t.label}</span>
            {'badge' in t && t.badge !== undefined && t.badge > 0 && (
              <span className="rounded-md bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white shrink-0">
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 1. To-Let Posts */}
      {subTab === 'posts' && (
        <div className="space-y-3">
          {/* Sticky scrollable filter chips on mobile */}
          <div className="sticky top-[calc(var(--env-bar-height)+3.5rem)] lg:static z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 py-2 lg:py-0 bg-[#F7F8F5]/95 dark:bg-[#0D1612]/95 lg:bg-transparent backdrop-blur-sm lg:backdrop-blur-none border-b border-[#E3E9E4] dark:border-[#24372E] lg:border-none">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(
                [
                  'all',
                  'published',
                  'paused',
                  'hidden',
                  'removed',
                  'closed',
                  'draft',
                ] as const
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
                  }`}
                >
                  {st === 'all'
                    ? bn
                      ? 'সব স্ট্যাটাস'
                      : 'All'
                    : formatToLetStatusLabel(st, lang)}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] flex items-start gap-3 animate-pulse"
                >
                  <div className="w-16 h-16 rounded-xl bg-[#E3E9E4] dark:bg-[#24372E] shrink-0" />
                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="h-4 w-44 max-w-full rounded bg-[#E3E9E4] dark:bg-[#24372E]" />
                    <div className="h-3 w-32 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                    <div className="flex gap-2 pt-0.5">
                      <div className="h-5 w-16 rounded-md bg-[#EAF4EE] dark:bg-[#1C3A2C]" />
                      <div className="h-5 w-14 rounded-md bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-10 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center mx-auto">
                <DoorOpen className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'কোনো সিট পোস্ট পাওয়া যায়নি' : 'No To-Let Posts Found'}
              </h3>
              <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] max-w-md mx-auto">
                {statusFilter === 'all'
                  ? bn
                    ? 'ম্যানেজাররা যখন খালি সিটের পোস্ট প্রকাশ করবেন, তখন এখানে দেখা যাবে।'
                    : 'Seat vacancy posts published by mess managers will appear here for moderation.'
                  : bn
                    ? 'এই ফিল্টার অনুযায়ী কোনো সিট পোস্ট নেই। সব পোস্ট দেখতে ফিল্টার রিসেট করুন।'
                    : 'No listings match this status filter. Reset filters to view all listings.'}
              </p>
              {statusFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="min-h-[40px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] whitespace-nowrap cursor-pointer"
                >
                  {bn ? 'সব পোস্ট দেখুন' : 'Show all listings'}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                const meta = TOLET_STATUS_META[post.status];
                const repCount = repeatFlags.byTargetId[post.id] ?? 0;
                const isRepeat = repeatFlags.repeatTargetIds.has(post.id);
                const ownerUser = usersById[post.ownerUid];
                const isOwnerBanned = ownerUser?.feedBanned === true;
                const menuKey = `tolet-${post.id}`;
                const menuOpen = openMenuId === menuKey;

                return (
                  <div
                    key={post.id}
                    id={`admin-tolet-${post.id}`}
                    className={`rounded-2xl border bg-white dark:bg-[#13201A] p-4 shadow-soft transition-shadow ${
                      highlightPostId === post.id
                        ? 'border-[#F97316] ring-2 ring-[#F97316]/30'
                        : 'border-[#E3E9E4] dark:border-[#24372E]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                          >
                            {formatToLetStatusLabel(post.status, lang)}
                          </span>
                          {post.verified && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] px-2 py-0.5 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                              <BadgeCheck className="h-3.5 w-3.5" />
                              {bn ? 'যাচাইকৃত' : 'Verified'}
                            </span>
                          )}
                          {isRepeat && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] px-2 py-0.5 text-[11px] font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                              <AlertTriangle className="h-3 w-3" />
                              {bn
                                ? `বারবার রিপোর্ট (${repCount})`
                                : `Repeat (${repCount})`}
                            </span>
                          )}
                          {isOwnerBanned && (
                            <span className="rounded-md bg-[#DC2626] px-2 py-0.5 text-[10px] font-bold text-white">
                              {bn ? 'ফিড ব্যানড' : 'Feed banned'}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                          {post.messName} · {post.area}
                        </h3>
                        <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {formatToLetTypeLabel(post.type, lang)} · ৳
                          {post.monthlyRent.toLocaleString('en-US')}/
                          {bn ? 'মাস' : 'mo'} ·{' '}
                          {formatDisplayDate(post.availableFrom, lang)} ·{' '}
                          {post.seatsRemaining}/{post.seatsTotal}
                        </p>
                        {post.moderatedReason && (
                          <p className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] px-2.5 py-1.5 text-xs text-[#DC2626] dark:text-[#FCA5A5]">
                            {bn ? 'কারণ:' : 'Reason:'} {post.moderatedReason}
                          </p>
                        )}
                      </div>
                      {post.photos[0] && (
                        <img
                          src={post.photos[0]}
                          alt=""
                          className="h-16 w-16 shrink-0 rounded-xl object-cover border border-[#E3E9E4] dark:border-[#24372E]"
                        />
                      )}
                    </div>

                    {canModerate && (
                      <div className="mt-3 pt-3 border-t border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2 relative">
                        <div className="flex flex-wrap items-center gap-2">
                          {post.status === 'hidden' || post.status === 'removed' ? (
                            <button
                              type="button"
                              onClick={() => void handleRestoreToLet(post)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] px-3.5 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>{bn ? 'ফিরিয়ে আনুন' : 'Restore'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === post.id}
                              onClick={() => void handleToggleVerifyPost(post)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] hover:bg-[#D5ECDE] px-3.5 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap cursor-pointer disabled:opacity-60"
                            >
                              <BadgeCheck className="h-3.5 w-3.5" />
                              <span>
                                {post.verified
                                  ? bn
                                    ? 'যাচাই সরান'
                                    : 'Unverify'
                                  : bn
                                    ? 'যাচাই করুন'
                                    : 'Verify'}
                              </span>
                            </button>
                          )}
                        </div>

                        <div
                          className="relative shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            aria-label={bn ? 'অন্যান্য কাজ' : 'More actions'}
                            onClick={() =>
                              setOpenMenuId(menuOpen ? null : menuKey)
                            }
                            className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                            <span>{bn ? 'আরও' : 'Actions'}</span>
                          </button>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 bottom-11 z-30 w-48 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-1.5 space-y-1"
                            >
                              {post.status !== 'hidden' &&
                                post.status !== 'removed' && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setReasonModal({
                                        kind: 'tolet_hide',
                                        post,
                                      });
                                      setReasonText('');
                                    }}
                                    className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                                  >
                                    <EyeOff className="h-3.5 w-3.5 text-[#D97706]" />
                                    <span>{bn ? 'লুকান' : 'Hide post'}</span>
                                  </button>
                                )}

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setReasonModal({
                                    kind: 'warn_user',
                                    uid: post.ownerUid,
                                    name: ownerUser?.name || post.messName,
                                  });
                                  setReasonText('');
                                }}
                                className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                              >
                                <AlertTriangle className="h-3.5 w-3.5 text-[#F97316]" />
                                <span>
                                  {bn ? 'সতর্কবার্তা পাঠান' : 'Warn owner'}
                                </span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setReasonModal({
                                    kind: isOwnerBanned
                                      ? 'unban_user'
                                      : 'ban_user',
                                    uid: post.ownerUid,
                                    name: ownerUser?.name || post.messName,
                                  });
                                  setReasonText('');
                                }}
                                className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                              >
                                <Ban className="h-3.5 w-3.5 text-[#DC2626]" />
                                <span>
                                  {isOwnerBanned
                                    ? bn
                                      ? 'ফিড আনব্যান'
                                      : 'Unban feed'
                                    : bn
                                      ? 'ফিড ব্যান করুন'
                                      : 'Ban from feed'}
                                </span>
                              </button>

                              {post.status !== 'removed' && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setReasonModal({
                                      kind: 'tolet_remove',
                                      post,
                                    });
                                    setReasonText('');
                                  }}
                                  className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-bold text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    {bn ? 'পোস্ট মুছুন / সরান' : 'Delete / Remove'}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Feed Posts Column */}
          <div className="lg:col-span-7 space-y-2.5">
            <h2 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn
                ? `ফিড পোস্ট (${feedPosts.length})`
                : `Feed Posts (${feedPosts.length})`}
            </h2>
            {loading ? (
              <div className="space-y-2.5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
                  />
                ))}
              </div>
            ) : feedPosts.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 text-center text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                {bn ? 'কোনো ফিড পোস্ট নেই।' : 'No feed posts yet.'}
              </div>
            ) : (
              feedPosts.map((fp) => {
                const authorUser = usersById[fp.authorUid];
                const isBanned = authorUser?.feedBanned === true;
                const menuKey = `feed-${fp.id}`;
                const menuOpen = openMenuId === menuKey;
                return (
                  <div
                    key={fp.id}
                    id={`admin-feed-${fp.id}`}
                    className={`rounded-2xl border bg-white dark:bg-[#13201A] p-4 shadow-soft ${
                      highlightFeedId === fp.id
                        ? 'border-[#F97316] ring-2 ring-[#F97316]/30'
                        : 'border-[#E3E9E4] dark:border-[#24372E]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {fp.type === 'tips'
                            ? bn
                              ? 'টিপস'
                              : 'Tips'
                            : bn
                              ? 'সিট খুঁজছি'
                              : 'Looking'}
                        </span>
                        <span className="rounded-md bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-2 py-0.5 text-[10px] font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                          {fp.status}
                        </span>
                        {isBanned && (
                          <span className="rounded-md bg-[#DC2626] px-2 py-0.5 text-[10px] font-bold text-white">
                            {bn ? 'ফিড ব্যানড' : 'Banned'}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        {formatMsDateTime(fp.createdAtMs)}
                      </span>
                    </div>

                    <h3 className="mt-1.5 text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {fp.title}
                    </h3>
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {fp.authorName} · {fp.area || (bn ? 'এলাকা নেই' : 'No area')}
                    </p>
                    <p className="mt-1.5 line-clamp-2 text-xs text-[#14201A]/85 dark:text-[#ECF3EE]/85">
                      {fp.body}
                    </p>
                    {fp.moderatedReason && (
                      <p className="mt-1.5 text-[11px] text-[#DC2626] dark:text-[#FCA5A5]">
                        {bn ? 'কারণ:' : 'Reason:'} {fp.moderatedReason}
                      </p>
                    )}

                    {canModerate && (
                      <div className="mt-3 pt-2.5 border-t border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2 relative">
                        {fp.status === 'hidden' || fp.status === 'removed' ? (
                          <button
                            type="button"
                            onClick={() => void handleRestoreFeedPost(fp)}
                            className="min-h-[38px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] px-3 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                          >
                            {bn ? 'ফিরিয়ে আনুন' : 'Restore'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReasonModal({ kind: 'feed_hide', post: fp });
                              setReasonText('');
                            }}
                            className="min-h-[38px] rounded-xl border border-[#D97706]/40 bg-[#FFFBEB] dark:bg-[#2A200E] px-3 text-xs font-bold text-[#92400E] dark:text-[#FCD34D] whitespace-nowrap cursor-pointer"
                          >
                            {bn ? 'লুকান' : 'Hide'}
                          </button>
                        )}

                        <div
                          className="relative"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenMenuId(menuOpen ? null : menuKey)
                            }
                            className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                            <span>{bn ? 'আরও' : 'Actions'}</span>
                          </button>
                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 bottom-10 z-30 w-44 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-1.5 space-y-1"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setReasonModal({
                                    kind: 'warn_user',
                                    uid: fp.authorUid,
                                    name: fp.authorName,
                                  });
                                  setReasonText('');
                                }}
                                className="w-full min-h-[36px] px-3 rounded-xl text-left text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                              >
                                <AlertTriangle className="h-3.5 w-3.5 text-[#F97316]" />
                                <span>{bn ? 'সতর্ক করুন' : 'Warn'}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setReasonModal({
                                    kind: isBanned ? 'unban_user' : 'ban_user',
                                    uid: fp.authorUid,
                                    name: fp.authorName,
                                  });
                                  setReasonText('');
                                }}
                                className="w-full min-h-[36px] px-3 rounded-xl text-left text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                              >
                                <Ban className="h-3.5 w-3.5 text-[#DC2626]" />
                                <span>
                                  {isBanned
                                    ? bn
                                      ? 'ব্যান তুলুন'
                                      : 'Unban'
                                    : bn
                                      ? 'ফিড ব্যান'
                                      : 'Ban feed'}
                                </span>
                              </button>
                              {fp.status !== 'removed' && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setReasonModal({
                                      kind: 'feed_remove',
                                      post: fp,
                                    });
                                    setReasonText('');
                                  }}
                                  className="w-full min-h-[36px] px-3 rounded-xl text-left text-xs font-bold text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616] flex items-center gap-2 whitespace-nowrap cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>{bn ? 'মুছুন / সরান' : 'Remove'}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Feed Comments Column */}
          <div className="lg:col-span-5 space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              <MessageSquare className="h-4 w-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>
                {bn
                  ? `ফিড মন্তব্য (${feedComments.length})`
                  : `Feed Comments (${feedComments.length})`}
              </span>
            </h2>
            {loading ? (
              <div className="space-y-2.5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
                  />
                ))}
              </div>
            ) : feedComments.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 text-center text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                {bn ? 'কোনো মন্তব্য নেই।' : 'No comments yet.'}
              </div>
            ) : (
              feedComments.map((c) => {
                const parentFeed =
                  c.targetType !== 'tolet' && c.targetId
                    ? feedPostsById.get(c.targetId)
                    : undefined;
                const parentToLet =
                  c.targetType === 'tolet' && c.targetId
                    ? toLetPostsById.get(c.targetId)
                    : undefined;
                const parentTitle = parentFeed
                  ? parentFeed.title
                  : parentToLet
                    ? `${parentToLet.messName} (${parentToLet.area})`
                    : '';

                const commentBody = c.deleted
                  ? bn
                    ? '[মন্তব্য মুছে ফেলা হয়েছে]'
                    : '[Comment deleted by user]'
                  : c.text.trim()
                    ? c.text
                    : bn
                      ? '[মন্তব্যের লেখা খালি]'
                      : '[Empty comment text]';

                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-4 shadow-soft space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            {c.authorName}
                          </span>
                          {c.hidden && (
                            <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                              {bn ? 'লুকানো' : 'Hidden'}
                            </span>
                          )}
                          {c.deleted && (
                            <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1B2C24] px-1.5 py-0.5 text-[10px] font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                              {bn ? 'মুছে ফেলা' : 'Deleted'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {formatMsDateTime(c.createdAtMs)}
                        </div>
                      </div>

                      {canModerate && !c.deleted && (
                        c.hidden ? (
                          <button
                            type="button"
                            onClick={() => void handleRestoreComment(c)}
                            className="shrink-0 min-h-[34px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] px-3 text-[11px] font-bold text-white whitespace-nowrap cursor-pointer"
                          >
                            {bn ? 'দেখান' : 'Restore'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReasonModal({
                                kind: 'comment_hide',
                                comment: c,
                              });
                              setReasonText('');
                            }}
                            className="shrink-0 min-h-[34px] rounded-xl border border-[#D97706]/40 bg-[#FFFBEB] dark:bg-[#2A200E] px-3 text-[11px] font-bold text-[#92400E] dark:text-[#FCD34D] whitespace-nowrap cursor-pointer"
                          >
                            {bn ? 'লুকান' : 'Hide'}
                          </button>
                        )
                      )}
                    </div>

                    <p
                      className={`text-xs leading-relaxed break-words ${
                        c.deleted || !c.text.trim()
                          ? 'italic text-[#5B6B62] dark:text-[#98ABA0]'
                          : 'text-[#14201A] dark:text-[#ECF3EE]'
                      }`}
                    >
                      {commentBody}
                    </p>

                    {c.targetId && (
                      <div className="pt-1.5 border-t border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleJumpToParentPost(c)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          <span>
                            {bn ? 'মূল পোস্ট দেখুন' : 'View parent post'}
                          </span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                        {parentTitle && (
                          <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate max-w-[180px]">
                            {parentTitle}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3. Moderation Pro Report Queue */}
      {subTab === 'reports' && (
        <ModerationReportQueuePro
          reports={reports}
          repeatFlags={repeatFlags}
          postsById={toLetPostsById}
          feedPostsById={feedPostsById}
          commentsById={commentsById}
          messesById={messesById}
          usersById={usersById}
          loading={loading}
          canModerate={canModerate}
          busyId={busyId}
          onJumpToPost={(postId) => {
            setHighlightPostId(postId);
            setStatusFilter('all');
            setSubTab('posts');
            window.setTimeout(() => {
              document
                .getElementById(`admin-tolet-${postId}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 80);
          }}
          onJumpToFeed={(postId) => {
            setHighlightFeedId(postId);
            setSubTab('feed');
            window.setTimeout(() => {
              document
                .getElementById(`admin-feed-${postId}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 80);
          }}
          onQuickAction={handleQueueQuickAction}
          onBulkResolve={(reportIds, status) => {
            if (reportIds.length === 0) return;
            setReasonText('');
            setReasonModal({
              kind: status === 'reviewed' ? 'bulk_review' : 'bulk_dismiss',
              reportIds,
            });
          }}
        />
      )}

      {/* Appeals Inbox */}
      {subTab === 'appeals' && (
        <ModerationAppealsInbox
          appeals={appeals}
          loading={loading}
          canModerate={canModerate}
          onDecide={(appeal, decision) => {
            setReasonText('');
            setReasonModal({
              kind: decision === 'accepted' ? 'appeal_accept' : 'appeal_reject',
              appeal,
            });
          }}
        />
      )}

      {/* Auto-Flag Keywords */}
      {subTab === 'keywords' && (
        <ModerationKeywordsPanel
          keywords={keywordsCfg.keywords}
          updatedByEmail={keywordsCfg.updatedByEmail}
          updatedAtMs={keywordsCfg.updatedAtMs}
          canModerate={canModerate}
          saving={savingKeywords}
          onSave={(nextKeywords) => void handleSaveKeywords(nextKeywords)}
        />
      )}

      {/* 4. Mess Verification Criteria & Badge Control */}
      {subTab === 'verify' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#0B5D3B]/25 bg-[#EAF4EE] dark:bg-[#1B2C24] p-4 text-xs text-[#063D27] dark:text-[#A7F3D0]">
            <p className="font-bold text-sm">
              {bn
                ? 'যাচাইকৃত (Verified) ব্যাজ নীতিমালা'
                : 'Verification Criteria Policy'}
            </p>
            <p className="mt-1 leading-relaxed">
              {bn
                ? 'স্বয়ংক্রিয় বা অর্থের বিনিময়ে ব্যাজ দেওয়া হয় না। ব্যাজ দিতে হলে কমপক্ষে: (১) সক্রিয় মেস, (২) কমপক্ষে ৩ জন সদস্য, (৩) মেসের বয়স অন্তত ৭ দিন এবং (৪) সাম্প্রতিক হিসাব/কার্যক্রম থাকতে হবে।'
                : 'Never auto-granted or sold. Granting the badge strictly requires: (1) Active mess, (2) 3+ members, (3) 7+ days mess age, and (4) Recent hisab/activity (aggregate check only — zero ledger content read).'}
            </p>
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {messes.map((m) => {
                const check = criteriaByMess[m.id];
                const ageDays = check?.ageDays ?? getMessAgeDays(m.createdAtMs);
                const isActive = !m.deactivated && !m.closed;
                const hasMinMembers = m.memberCount >= 3;
                const hasMinAge = ageDays >= 7;
                const baseEligible = isActive && hasMinMembers && hasMinAge;
                const canGrantBadge = check
                  ? check.eligible
                  : baseEligible;

                return (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-4 shadow-soft space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm sm:text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            {m.name}
                          </h3>
                          {m.verified && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] px-2 py-0.5 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                              <BadgeCheck className="h-3.5 w-3.5" />
                              {bn ? 'যাচাইকৃত' : 'Verified'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {m.area || (bn ? 'এলাকা নেই' : 'No area')} ·{' '}
                          {m.memberCount} {bn ? 'সদস্য' : 'members'} ·{' '}
                          {ageDays} {bn ? 'দিন বয়স' : 'days old'} ·{' '}
                          {m.managerName}
                        </p>
                        {m.verifiedReason && (
                          <p
                            className={`text-[11px] font-medium ${
                              m.verified
                                ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                                : 'text-[#C2410C] dark:text-[#FDBA74]'
                            }`}
                          >
                            {m.verified
                              ? bn
                                ? 'যাচাই নোট:'
                                : 'Verified note:'
                              : bn
                                ? 'বাতিলের কারণ:'
                                : 'Revoked reason:'}{' '}
                            {m.verifiedReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={checkingMessId === m.id}
                          onClick={() => void handleCheckCriteria(m)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] px-3 text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {checkingMessId === m.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                          )}
                          <span>
                            {checkingMessId === m.id
                              ? bn
                                ? 'যাচাই...'
                                : 'Checking...'
                              : bn
                                ? 'যোগ্যতা দেখুন'
                                : 'Check criteria'}
                          </span>
                        </button>

                        {canModerate && (
                          m.verified ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReasonModal({
                                  kind: 'mess_revoke',
                                  mess: m,
                                });
                                setReasonText('');
                              }}
                              className="min-h-[40px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] px-3.5 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                            >
                              {bn ? 'ব্যাজ বাতিল' : 'Revoke'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!canGrantBadge}
                              title={
                                !canGrantBadge
                                  ? bn
                                    ? 'ব্যাজ পেতে ৩+ সদস্য ও ৭+ দিনের সক্রিয় মেস প্রয়োজন'
                                    : 'Requires active mess with 3+ members and 7+ days age'
                                  : undefined
                              }
                              onClick={() => {
                                setReasonModal({
                                  kind: 'mess_verify',
                                  mess: m,
                                });
                                setReasonText('');
                              }}
                              className="min-h-[40px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] px-3.5 text-xs font-bold text-white whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              {bn ? 'ব্যাজ দিন' : 'Grant badge'}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {/* Upfront 4-item eligibility indicators */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-2.5 text-[11px] tabular-nums">
                      <span
                        className={
                          isActive
                            ? 'font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#DC2626] dark:text-[#FCA5A5]'
                        }
                      >
                        {isActive ? '✓' : '✕'} {bn ? 'সক্রিয় মেস' : 'Active mess'}
                      </span>
                      <span
                        className={
                          hasMinMembers
                            ? 'font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#DC2626] dark:text-[#FCA5A5]'
                        }
                      >
                        {hasMinMembers ? '✓' : '✕'}{' '}
                        {bn ? '৩+ সদস্য' : '3+ members'}
                      </span>
                      <span
                        className={
                          hasMinAge
                            ? 'font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#DC2626] dark:text-[#FCA5A5]'
                        }
                      >
                        {hasMinAge ? '✓' : '✕'}{' '}
                        {bn ? `৭+ দিন (${ageDays}d)` : `7+ days (${ageDays}d)`}
                      </span>
                      <span
                        className={
                          check
                            ? check.hasRecentHisabActivity
                              ? 'font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]'
                              : 'text-[#D97706] dark:text-[#FCD34D]'
                            : 'text-[#5B6B62] dark:text-[#98ABA0]'
                        }
                      >
                        {check
                          ? `${check.hasRecentHisabActivity ? '✓' : '✕'} ${bn ? 'হিসাব চালু' : 'Hisab active'}`
                          : bn
                            ? '• হিসাব অযাচিত'
                            : '• Check hisab'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Universal Mandatory Reason Modal */}
      {reasonModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmModal(e)}
            className="w-full sm:max-w-md space-y-4 rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {modalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                aria-label={bn ? 'বন্ধ করুন' : 'Close'}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] cursor-pointer"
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
              className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] px-3.5 py-2.5 text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
            />
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="min-h-[44px] flex-1 sm:flex-initial rounded-xl border border-[#E3E9E4] dark:border-[#24372E] px-4 text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={
                  busyId === 'modal' ||
                  (reasonModal.kind !== 'unban_user' &&
                    reasonText.trim().length < 3)
                }
                className={`min-h-[44px] flex-1 sm:flex-initial rounded-xl px-4 text-xs font-bold text-white disabled:opacity-50 whitespace-nowrap cursor-pointer ${
                  reasonModal.kind === 'tolet_remove' ||
                  reasonModal.kind === 'feed_remove' ||
                  reasonModal.kind === 'mess_revoke' ||
                  reasonModal.kind === 'disable_user' ||
                  reasonModal.kind === 'disable_mess' ||
                  reasonModal.kind === 'appeal_reject' ||
                  reasonModal.kind === 'ban_user'
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                    : 'bg-[#0B5D3B] hover:bg-[#063D27]'
                }`}
              >
                {busyId === 'modal'
                  ? bn
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : bn
                    ? 'নিশ্চিত করুন'
                    : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
