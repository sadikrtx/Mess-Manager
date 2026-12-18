import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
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

export const AdminToLetTab: React.FC<AdminToLetTabProps> = ({
  actorUid,
  actorEmail,
  adminRole,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const canModerate = canPerformManagerAdminAction(adminRole);

  const [subTab, setSubTab] = useState<'posts' | 'reports'>('posts');
  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [reports, setReports] = useState<ToLetReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ToLetStatus>('all');
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'reviewed' | 'dismissed'>('open');
  const [highlightPostId, setHighlightPostId] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Reason dialog for hide / remove
  const [reasonModal, setReasonModal] = useState<{
    mode: 'hide' | 'remove';
    post: ToLetPost;
  } | null>(null);
  const [reasonText, setReasonText] = useState('');

  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3200);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [pList, rList] = await Promise.all([
        fetchAllToLetPostsForAdmin(),
        fetchToLetReportsForAdmin(),
      ]);
      setPosts(pList);
      setReports(rList);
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

  const filteredPosts = useMemo(() => {
    if (statusFilter === 'all') return posts;
    return posts.filter((p) => p.status === statusFilter);
  }, [posts, statusFilter]);

  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return reports;
    return reports.filter((r) => r.status === reportFilter);
  }, [reports, reportFilter]);

  const openReportCount = reports.filter((r) => r.status === 'open').length;

  const handleToggleVerify = async (post: ToLetPost) => {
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

  const handleUnhide = async (post: ToLetPost) => {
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

  const handleConfirmReasonAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasonModal || !canModerate) return;
    const { mode, post } = reasonModal;
    const cleanReason = reasonText.trim();
    if (cleanReason.length < 3) return;
    setBusyId(post.id);
    try {
      if (mode === 'hide') {
        await adminSetToLetHidden({
          post,
          hidden: true,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, status: 'hidden', moderatedReason: cleanReason }
              : p
          )
        );
        showToast(bn ? 'পোস্ট লুকানো হয়েছে এবং ম্যানেজারকে জানানো হয়েছে।' : 'Post hidden & manager notified.');
      } else {
        await adminRemoveToLetPost({
          post,
          reason: cleanReason,
          adminEmail: actorEmail,
          adminUid: actorUid,
        });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, status: 'removed', moderatedReason: cleanReason }
              : p
          )
        );
        showToast(bn ? 'ভুয়া পোস্ট সরানো হয়েছে এবং ম্যানেজারকে জানানো হয়েছে।' : 'Fake post removed & manager notified.');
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
            ? 'রিপোর্ট পর্যালোচনাকৃত হিসেবে চিহ্নিত।'
            : 'Report marked reviewed.'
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">
            {bn ? 'সিট পোস্ট মডারেশন' : 'To-Let Moderation'}
          </h1>
          <p className="text-xs text-gray-500 dark:text-slate-400">
            {bn
              ? 'গোপনীয়তা সুরক্ষিত: এখানে কোনো ফোন নম্বর, পূর্ণ ঠিকানা বা চ্যাট দেখা যায় না।'
              : 'Privacy safe: Phone numbers, exact addresses, and private chats are never accessed here.'}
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

      {/* Sub-tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-1.5 shadow-sm dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setSubTab('posts')}
          className={`min-h-[44px] rounded-xl text-sm font-bold transition ${
            subTab === 'posts'
              ? 'bg-[#0B5D3B] text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          {bn ? `পোস্ট (${posts.length})` : `Posts (${posts.length})`}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition ${
            subTab === 'reports'
              ? 'bg-[#0B5D3B] text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Flag className="h-4 w-4" />
          <span>{bn ? 'রিপোর্ট' : 'Reports'}</span>
          {openReportCount > 0 && (
            <span className="rounded-full bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white">
              {openReportCount}
            </span>
          )}
        </button>
      </div>

      {subTab === 'posts' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'published', 'paused', 'hidden', 'removed', 'closed', 'draft'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold ${
                    statusFilter === st
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {st === 'all'
                    ? bn
                      ? 'সব'
                      : 'All'
                    : formatToLetStatusLabel(st, lang)}
                </button>
              )
            )}
          </div>

          {loading ? (
            <div className="h-32 animate-pulse rounded-2xl bg-white dark:bg-slate-900" />
          ) : filteredPosts.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-sm text-gray-500 shadow-sm dark:bg-slate-900 dark:text-slate-400">
              {bn ? 'কোনো পোস্ট পাওয়া যায়নি।' : 'No listings found.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                const meta = TOLET_STATUS_META[post.status];
                const isHighlighted = highlightPostId === post.id;
                const busy = busyId === post.id;

                return (
                  <div
                    key={post.id}
                    className={`rounded-2xl border bg-white p-4 shadow-sm dark:bg-slate-900 ${
                      isHighlighted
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
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-gray-900 dark:text-white">
                          {post.messName} · {post.area}
                        </h3>
                        <p className="text-xs text-gray-600 dark:text-slate-300">
                          {formatToLetTypeLabel(post.type, lang)} · ৳{post.monthlyRent.toLocaleString('en-US')}/{bn ? 'মাস' : 'mo'} ·{' '}
                          {bn ? 'খালি:' : 'Avail:'} {formatDisplayDate(post.availableFrom, lang)} ·{' '}
                          {post.seatsRemaining}/{post.seatsTotal}
                        </p>
                        {post.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-gray-500 dark:text-slate-400">
                            {post.description}
                          </p>
                        )}
                        {post.moderatedReason && (
                          <p className="mt-1.5 rounded-lg bg-red-50 px-2.5 py-1 text-[11px] text-red-700 dark:bg-red-950/50 dark:text-red-300">
                            {bn ? 'মডারেশন কারণ:' : 'Reason:'} {post.moderatedReason}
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
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-gray-100 pt-2.5 dark:border-slate-800">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleVerify(post)}
                          className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold ${
                            post.verified
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <BadgeCheck className="h-3.5 w-3.5" />
                          {post.verified
                            ? bn
                              ? 'যাচাই সরান'
                              : 'Unverify'
                            : bn
                              ? 'যাচাই করুন'
                              : 'Verify'}
                        </button>

                        {post.status === 'hidden' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleUnhide(post)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 text-xs font-semibold text-white"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {bn ? 'পুনরায় দেখান' : 'Unhide'}
                          </button>
                        ) : (
                          post.status !== 'removed' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setReasonModal({ mode: 'hide', post });
                                setReasonText('');
                              }}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                            >
                              <EyeOff className="h-3.5 w-3.5" />
                              {bn ? 'লুকান' : 'Hide'}
                            </button>
                          )
                        )}

                        {post.status !== 'removed' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setReasonModal({ mode: 'remove', post });
                              setReasonText('');
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {bn ? 'ভুয়া পোস্ট সরান' : 'Remove'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Reports Queue */
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(['open', 'reviewed', 'dismissed', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setReportFilter(st)}
                className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold ${
                  reportFilter === st
                    ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                    : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                {st === 'open'
                  ? bn
                    ? 'খোলা'
                    : 'Open'
                  : st === 'reviewed'
                    ? bn
                      ? 'পর্যালোচনাকৃত'
                      : 'Reviewed'
                    : st === 'dismissed'
                      ? bn
                        ? 'বাতিল'
                        : 'Dismissed'
                      : bn
                        ? 'সব'
                        : 'All'}
              </button>
            ))}
          </div>

          {filteredReports.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-sm text-gray-500 shadow-sm dark:bg-slate-900 dark:text-slate-400">
              {bn ? 'কোনো রিপোর্ট নেই।' : 'No reports in this queue.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReports.map((rep) => (
                <div
                  key={rep.id}
                  className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                        <ShieldAlert className="h-3 w-3" />
                        {rep.targetType === 'enquiry'
                          ? bn
                            ? 'জিজ্ঞাসা রিপোর্ট'
                            : 'Enquiry Report'
                          : rep.targetType === 'comment'
                            ? bn
                              ? 'মন্তব্য রিপোর্ট'
                              : 'Comment Report'
                            : rep.targetType === 'looking' || rep.targetType === 'tips'
                              ? bn
                                ? 'ফিড পোস্ট রিপোর্ট'
                                : 'Feed Post Report'
                              : bn
                                ? 'পোস্ট রিপোর্ট'
                                : 'Post Report'}
                      </span>
                      <h3 className="mt-1 text-sm font-bold text-gray-900 dark:text-white">
                        {rep.messName} · {rep.postArea}
                      </h3>
                      <p className="text-xs text-gray-500 dark:text-slate-400">
                        {bn ? 'রিপোর্টকারী:' : 'Reporter:'} {rep.reporterName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setHighlightPostId(rep.postId);
                        setStatusFilter('all');
                        setSubTab('posts');
                      }}
                      className="min-h-[36px] rounded-xl border border-gray-200 px-3 text-xs font-semibold text-[#0B5D3B] dark:border-slate-700 dark:text-emerald-400"
                    >
                      {bn ? 'পোস্ট দেখুন' : 'View Post'}
                    </button>
                  </div>

                  <p className="mt-2 rounded-xl bg-[#F7F8F5] p-2.5 text-sm text-gray-800 dark:bg-slate-800 dark:text-slate-100">
                    {rep.reason}
                  </p>

                  {canModerate && rep.status === 'open' && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => handleReportStatus(rep.id, 'reviewed')}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 text-xs font-semibold text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {bn ? 'পর্যালোচনাকৃত' : 'Mark Reviewed'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => handleReportStatus(rep.id, 'dismissed')}
                        className="min-h-[38px] rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:text-slate-200"
                      >
                        {bn ? 'বাতিল করুন' : 'Dismiss'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Hide / Remove Mandatory Reason Modal */}
      {reasonModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmReasonAction}
            className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                {reasonModal.mode === 'hide'
                  ? bn
                    ? 'পোস্ট লুকানোর কারণ লিখুন'
                    : 'Reason to Hide Listing'
                  : bn
                    ? 'ভুয়া পোস্ট সরানোর কারণ লিখুন'
                    : 'Reason to Remove Fake Post'}
              </h3>
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-gray-600 dark:text-slate-300">
              {reasonModal.post.messName} ({reasonModal.post.area})
            </p>
            <textarea
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              rows={3}
              minLength={3}
              maxLength={300}
              required
              placeholder={
                bn
                  ? 'আবশ্যিক: এই কারণটি ম্যানেজারকে নোটিফিকেশনে পাঠানো হবে...'
                  : 'Required: This reason will be sent to the manager...'
              }
              className="w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReasonModal(null)}
                className="min-h-[44px] rounded-xl border border-gray-200 px-4 text-xs font-semibold"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busyId === reasonModal.post.id || reasonText.trim().length < 3}
                className={`min-h-[44px] rounded-xl px-4 text-xs font-bold text-white disabled:opacity-50 ${
                  reasonModal.mode === 'remove' ? 'bg-red-600' : 'bg-amber-600'
                }`}
              >
                {reasonModal.mode === 'hide'
                  ? bn
                    ? 'লুকান'
                    : 'Hide Post'
                  : bn
                    ? 'পোস্ট সরান'
                    : 'Remove Post'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
