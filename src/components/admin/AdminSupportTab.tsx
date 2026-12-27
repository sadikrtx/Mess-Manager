import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Headphones,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import { adminDb } from '../../lib/firebase';
import { appendPlatformAudit } from '../../lib/adminService';
import type { PlatformAdminRole } from '../../lib/adminConfig';

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved';
export type SupportTicketPriority = 'urgent' | 'high' | 'normal';

export interface SupportTicketItem {
  id: string;
  subject: string;
  message: string;
  userUid: string | null;
  userName: string;
  userEmail: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assignedTo: string | null;
  lastReply: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

interface AdminSupportTabProps {
  actorEmail: string;
  adminRole: PlatformAdminRole;
  onOpenUser?: (uid: string) => void;
}

const REPLY_TEMPLATES = [
  {
    id: 'hisab',
    labelBn: 'হিসাব সহায়তা',
    labelEn: 'Hisab Help',
    textBn:
      'আসসালামু আলাইকুম! আপনার মেসের হিসাব সংক্রান্ত সমস্যাটি আমরা দেখেছি। অনুগ্রহ করে কোন মাসের ও কোন এন্ট্রিতে সমস্যা হচ্ছে তা জানালে আমরা দ্রুত সাহায্য করবো।',
    textEn:
      'Hello! We reviewed your hisab issue. Please share which month and entry needs checking so we can assist right away.',
  },
  {
    id: 'seat',
    labelBn: 'সিট পোস্ট',
    labelEn: 'Seat Listing',
    textBn:
      'ধন্যবাদ আমাদের জানানোর জন্য! মেস ম্যানেজার অ্যাকাউন্ট থেকে “টু-লেট” ট্যাবে গিয়ে ফ্রিতে আপনার খালি সিটের পোস্ট প্রকাশ করতে পারবেন।',
    textEn:
      'Thanks for reaching out! Mess managers can publish vacant seats for free directly from the To-Let tab.',
  },
  {
    id: 'verify',
    labelBn: 'ভেরিফিকেশন',
    labelEn: 'Verification',
    textBn:
      'যাচাইকৃত ব্যাজ পেতে মেসে কমপক্ষে ৩ জন সক্রিয় সদস্য, ৭ দিন বয়স ও সক্রিয় হিসাব থাকতে হয়। শর্ত পূরণ হলে আমরা ব্যাজ অনুমোদন করে দেবো।',
    textEn:
      'Verified badges require 3+ active members, 7+ days account age, and active records. Once met, we will approve your badge.',
  },
  {
    id: 'resolved',
    labelBn: 'সমাধান ধন্যবাদ',
    labelEn: 'Resolved',
    textBn:
      'আপনার অনুরোধটি সমাধান করা হয়েছে। ভবিষ্যতে কোনো সহায়তার প্রয়োজন হলে নিঃসংকোচে জানাবেন। ধন্যবাদ — মেস ফ্যামিলি টিম।',
    textEn:
      'Your request has been resolved. Feel free to reach out anytime you need help. Thank you — MessFamily Team.',
  },
];

function tsMs(v: unknown): number {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof (v as { toMillis?: () => number }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export const AdminSupportTab: React.FC<AdminSupportTabProps> = ({
  actorEmail,
  onOpenUser,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [rulesNotice, setRulesNotice] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | SupportTicketPriority>('all');
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState<SupportTicketItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [assignDraft, setAssignDraft] = useState('');
  const [busy, setBusy] = useState(false);

  // New ticket dialog
  const [newOpen, setNewOpen] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newMsg, setNewMsg] = useState('');
  const [newPriority, setNewPriority] = useState<SupportTicketPriority>('normal');

  const loadTickets = async () => {
    setLoading(true);
    setRulesNotice(false);
    try {
      const snap = await getDocs(
        query(collection(adminDb, 'supportTickets'), orderBy('createdAt', 'desc'), limit(100))
      );
      const rows: SupportTicketItem[] = snap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          subject: String(r.subject ?? ''),
          message: String(r.message ?? ''),
          userUid: typeof r.userUid === 'string' ? r.userUid : null,
          userName: String(r.userName ?? 'User'),
          userEmail: String(r.userEmail ?? ''),
          status:
            r.status === 'resolved'
              ? 'resolved'
              : r.status === 'in_progress'
                ? 'in_progress'
                : 'open',
          priority:
            r.priority === 'urgent'
              ? 'urgent'
              : r.priority === 'high'
                ? 'high'
                : 'normal',
          assignedTo: typeof r.assignedTo === 'string' ? r.assignedTo : null,
          lastReply: typeof r.lastReply === 'string' ? r.lastReply : null,
          createdAtMs: tsMs(r.createdAt),
          updatedAtMs: tsMs(r.updatedAt) || tsMs(r.createdAt),
        };
      });
      setTickets(rows);
    } catch {
      setTickets([]);
      setRulesNotice(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTickets();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.message.toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q) ||
        t.userEmail.toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, priorityFilter, search]);

  const counts = useMemo(
    () => ({
      open: tickets.filter((t) => t.status === 'open').length,
      in_progress: tickets.filter((t) => t.status === 'in_progress').length,
      resolved: tickets.filter((t) => t.status === 'resolved').length,
    }),
    [tickets]
  );

  const handleOpenTicket = (t: SupportTicketItem) => {
    setSelected(t);
    setReplyText(t.lastReply ?? '');
    setAssignDraft(t.assignedTo ?? actorEmail);
  };

  const handleUpdateTicket = async (updates: Partial<{ status: SupportTicketStatus; priority: SupportTicketPriority; assignedTo: string; lastReply: string }>) => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await updateDoc(doc(adminDb, 'supportTickets', selected.id), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      await appendPlatformAudit({
        actorEmail,
        action: 'support_ticket_update',
        targetType: selected.userUid ? 'user' : 'moderation',
        targetId: selected.id,
        reason: updates.status ? `status=${updates.status}` : 'reply/assign',
        details: selected.subject,
      }).catch(() => {});
      const updated = { ...selected, ...updates, updatedAtMs: Date.now() };
      setSelected(updated);
      setTickets((prev) => prev.map((x) => (x.id === selected.id ? updated : x)));
      showToast(bn ? 'টিকেট আপডেট হয়েছে' : 'Ticket updated', 'success');
    } catch {
      showToast(
        bn
          ? 'টিকেট আপডেট করা যায়নি — Firestore রুলস যাচাই করুন।'
          : 'Could not update ticket — check Firestore rules for supportTickets.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim() || !newMsg.trim() || busy) return;
    setBusy(true);
    try {
      await addDoc(collection(adminDb, 'supportTickets'), {
        subject: newSubject.trim(),
        message: newMsg.trim(),
        userName: newName.trim() || 'Guest',
        userEmail: newEmail.trim(),
        userUid: null,
        status: 'open',
        priority: newPriority,
        assignedTo: actorEmail,
        lastReply: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(bn ? 'নতুন টিকেট যুক্ত হয়েছে' : 'Ticket logged', 'success');
      setNewOpen(false);
      setNewSubject('');
      setNewName('');
      setNewEmail('');
      setNewMsg('');
      await loadTickets();
    } catch {
      showToast(
        bn
          ? 'টিকেট সংরক্ষণ করা যায়নি — Firestore রুলসে supportTickets অনুমোদন প্রয়োজন।'
          : 'Could not save ticket — supportTickets Firestore rules required.',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const statusBadge = (st: SupportTicketStatus) => {
    if (st === 'resolved') return 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#1B2C24] dark:text-[#6EE7B7]';
    if (st === 'in_progress') return 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2C1B10] dark:text-[#FDBA74]';
    return 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300';
  };

  const priorityLabel = (p: SupportTicketPriority) => {
    if (p === 'urgent') return bn ? 'জরুরি' : 'Urgent';
    if (p === 'high') return bn ? 'উচ্চ' : 'High';
    return bn ? 'সাধারণ' : 'Normal';
  };

  return (
    <div className="space-y-5 font-bangla">
      {/* Editorial Hero Header */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#0B5D3B] to-[#063D27] text-white p-5 sm:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight leading-snug">
              {bn ? 'সাপোর্ট ইনবক্স' : 'Support Inbox'}
            </h2>
            <p className="text-xs sm:text-sm text-white/80 mt-1 leading-relaxed">
              {bn
                ? 'টিকেট, অগ্রাধিকার, অ্যাসাইনমেন্ট ও প্রস্তুত বাংলা উত্তর টেমপ্লেট দিয়ে দ্রুত সহায়তা দিন।'
                : 'Manage tickets with priority, assignment, and ready reply templates.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA650D] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{bn ? 'নতুন টিকেট' : 'New Ticket'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadTickets()}
              disabled={loading}
              className="min-h-[42px] px-3 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-white cursor-pointer transition-colors"
              aria-label={bn ? 'রিফ্রেশ' : 'Refresh'}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      {rulesNotice && (
        <div className="rounded-2xl bg-[#FFF7ED] dark:bg-[#231912] border border-[#FED7AA] dark:border-[#5C3415] p-3.5 text-xs text-[#9A3412] dark:text-[#FDBA74] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {bn
              ? 'supportTickets কালেকশনের অ্যাক্সেস এখনো চালু করা হয়নি — ডেটাবেস রুলস যুক্ত হলে সব লাইভ টিকেট এখানে স্বয়ংক্রিয়ভাবে দেখাবে। টেমপ্লেট ও ইউআই সম্পূর্ণ প্রস্তুত আছে।'
              : 'The supportTickets Firestore rules are not deployed yet — live tickets will appear automatically once enabled. UI and templates are ready.'}
          </span>
        </div>
      )}

      {/* Elevated Status Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'open' ? 'all' : 'open')}
          className={`rounded-2xl border p-4 text-left transition-all cursor-pointer shadow-soft flex items-center justify-between gap-3 ${
            statusFilter === 'open'
              ? 'bg-[#F97316] border-[#F97316] text-white shadow-md'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#F97316]/50'
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${statusFilter === 'open' ? 'text-orange-100' : 'text-[#55695E] dark:text-[#9BB0A3]'}`}>
              {bn ? 'খোলা টিকেট' : 'Open Tickets'}
            </p>
            <p className="text-3xl font-extrabold tabular-nums mt-1 leading-none">{counts.open}</p>
          </div>
          <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${statusFilter === 'open' ? 'bg-white/20 text-white' : 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316]'}`}>
            <Headphones className="w-5 h-5" />
          </span>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'in_progress' ? 'all' : 'in_progress')}
          className={`rounded-2xl border p-4 text-left transition-all cursor-pointer shadow-soft flex items-center justify-between gap-3 ${
            statusFilter === 'in_progress'
              ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white shadow-md'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/45'
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${statusFilter === 'in_progress' ? 'text-emerald-100' : 'text-[#55695E] dark:text-[#9BB0A3]'}`}>
              {bn ? 'চলমান সহায়তা' : 'In Progress'}
            </p>
            <p className="text-3xl font-extrabold tabular-nums mt-1 leading-none">{counts.in_progress}</p>
          </div>
          <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${statusFilter === 'in_progress' ? 'bg-white/20 text-white' : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'}`}>
            <Clock className="w-5 h-5" />
          </span>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'resolved' ? 'all' : 'resolved')}
          className={`rounded-2xl border p-4 text-left transition-all cursor-pointer shadow-soft flex items-center justify-between gap-3 ${
            statusFilter === 'resolved'
              ? 'bg-[#063D27] border-[#063D27] text-white shadow-md'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/45'
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${statusFilter === 'resolved' ? 'text-emerald-100' : 'text-[#55695E] dark:text-[#9BB0A3]'}`}>
              {bn ? 'সমাধানকৃত' : 'Resolved'}
            </p>
            <p className="text-3xl font-extrabold tabular-nums mt-1 leading-none">{counts.resolved}</p>
          </div>
          <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${statusFilter === 'resolved' ? 'bg-white/20 text-white' : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'}`}>
            <CheckCircle2 className="w-5 h-5" />
          </span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="w-4 h-4 text-[#6B7F74] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={bn ? 'বিষয়, নাম বা ইমেইল খুঁজুন…' : 'Search subject, name, or email…'}
            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-sm outline-none focus:border-[#0B5D3B]"
          />
        </div>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as 'all' | SupportTicketPriority)}
          className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold outline-none"
        >
          <option value="all">{bn ? 'সব অগ্রাধিকার' : 'All Priority'}</option>
          <option value="urgent">{bn ? 'জরুরি' : 'Urgent'}</option>
          <option value="high">{bn ? 'উচ্চ' : 'High'}</option>
          <option value="normal">{bn ? 'সাধারণ' : 'Normal'}</option>
        </select>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-2.5">
          {loading ? (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 flex items-center justify-center gap-2 text-xs">
              <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
              <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 text-center space-y-2">
              <Headphones className="w-9 h-9 text-[#6B7F74] mx-auto opacity-60" />
              <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'কোনো সাপোর্ট টিকেট নেই' : 'No support tickets yet'}
              </p>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3]">
                {bn
                  ? 'ফোন বা হোয়াটসঅ্যাপ অনুরোধ রেকর্ড করতে “নতুন টিকেট” বাটন ব্যবহার করুন।'
                  : 'Use “New Ticket” to log an incoming request.'}
              </p>
            </div>
          ) : (
            filtered.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleOpenTicket(t)}
                className={`w-full text-left rounded-2xl border p-4 transition-all cursor-pointer space-y-1.5 ${
                  selected?.id === t.id
                    ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]'
                    : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] line-clamp-1">
                    {t.subject}
                  </p>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${statusBadge(t.status)}`}>
                    {t.status === 'resolved' ? (bn ? 'সমাধান' : 'Resolved') : t.status === 'in_progress' ? (bn ? 'চলমান' : 'Active') : (bn ? 'খোলা' : 'Open')}
                  </span>
                </div>
                <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] line-clamp-2">
                  {t.message}
                </p>
                <div className="flex items-center justify-between text-[10px] text-[#6B7F74] pt-1">
                  <span>{t.userName}</span>
                  <span className="font-bold text-[#F97316]">{priorityLabel(t.priority)}</span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Ticket Detail & Reply Templates */}
        <div className="lg:col-span-7">
          {!selected ? (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-6 space-y-4">
              <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'প্রস্তুত উত্তর টেমপ্লেট (এক ক্লিকে ব্যবহারযোগ্য)' : 'Quick Reply Templates'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {REPLY_TEMPLATES.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-1.5"
                  >
                    <p className="text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                      {bn ? tpl.labelBn : tpl.labelEn}
                    </p>
                    <p className="text-xs text-[#415349] dark:text-[#B9CABC] leading-relaxed">
                      {bn ? tpl.textBn : tpl.textEn}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
                    {selected.subject}
                  </h3>
                  <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5">
                    {selected.userName} · {selected.userEmail || '—'}
                    {selected.userUid && onOpenUser && (
                      <button
                        type="button"
                        onClick={() => onOpenUser(selected.userUid!)}
                        className="ml-2 text-[#0B5D3B] font-bold hover:underline cursor-pointer"
                      >
                        {bn ? 'ইউজার ৩৬০' : 'User 360'}
                      </button>
                    )}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${statusBadge(selected.status)}`}>
                  {priorityLabel(selected.priority)}
                </span>
              </div>

              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] p-3.5 text-sm text-[#14201A] dark:text-[#ECF3EE] leading-relaxed">
                {selected.message}
              </div>

              {/* Assign + Status Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-[#55695E] inline-flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" />
                    {bn ? 'দায়িত্বপ্রাপ্ত স্টাফ' : 'Assigned Staff'}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={assignDraft}
                      onChange={(e) => setAssignDraft(e.target.value)}
                      className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820]"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleUpdateTicket({ assignedTo: assignDraft.trim() })}
                      className="min-h-[38px] px-3 rounded-lg bg-[#0B5D3B] text-white font-bold cursor-pointer"
                    >
                      {bn ? 'সেট' : 'Set'}
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-[#55695E] inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {bn ? 'স্ট্যাটাস পরিবর্তন' : 'Update Status'}
                  </label>
                  <div className="flex gap-1.5">
                    {(['open', 'in_progress', 'resolved'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUpdateTicket({ status: st })}
                        className={`flex-1 min-h-[38px] rounded-lg text-[11px] font-bold cursor-pointer border ${
                          selected.status === st
                            ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                            : 'border-[#DCE5DF] dark:border-[#24372E]'
                        }`}
                      >
                        {st === 'resolved' ? (bn ? 'সমাধান' : 'Done') : st === 'in_progress' ? (bn ? 'চলমান' : 'Active') : (bn ? 'খোলা' : 'Open')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Templates */}
              <div className="flex flex-wrap gap-1.5">
                {REPLY_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setReplyText(bn ? tpl.textBn : tpl.textEn)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] font-bold cursor-pointer"
                  >
                    + {bn ? tpl.labelBn : tpl.labelEn}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={3}
                  placeholder={bn ? 'উত্তর লিখুন…' : 'Write reply…'}
                  className="w-full rounded-xl border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] p-3 text-sm outline-none focus:border-[#0B5D3B]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy || !replyText.trim()}
                    onClick={() =>
                      void handleUpdateTicket({
                        lastReply: replyText.trim(),
                        status: 'in_progress',
                      })
                    }
                    className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{bn ? 'উত্তর সংরক্ষণ' : 'Save Reply'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleUpdateTicket({
                        lastReply: replyText.trim() || selected.lastReply || '',
                        status: 'resolved',
                      })
                    }
                    className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA650D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{bn ? 'সমাধান করুন' : 'Resolve'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Polished Log New Ticket Modal */}
      {newOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#0B5D3B] to-[#063D27] px-5 py-4 flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Headphones className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold leading-tight">
                    {bn ? 'নতুন সাপোর্ট টিকেট তৈরি করুন' : 'Log New Support Ticket'}
                  </h3>
                  <p className="text-[11px] text-white/75">
                    {bn ? 'ফোন, হোয়াটসঅ্যাপ বা ইমেইল অনুরোধ রেকর্ড করুন' : 'Record a phone, WhatsApp, or email request'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors"
                aria-label={bn ? 'বন্ধ করুন' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="p-5 space-y-4 text-sm">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                  {bn ? 'টিকেট বিষয় *' : 'Ticket Subject *'}
                </label>
                <input
                  required
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder={bn ? 'যেমন: মেস মেম্বার যুক্ত করতে সমস্যা হচ্ছে' : 'e.g. Unable to invite a mess member'}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 outline-none text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                    {bn ? 'ব্যবহারকারীর নাম' : 'User Name'}
                  </label>
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={bn ? 'যেমন: রাহিম আহমেদ' : 'e.g. Rahim Ahmed'}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B] outline-none text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                    {bn ? 'ইমেইল / হোয়াটসঅ্যাপ' : 'Email / WhatsApp'}
                  </label>
                  <input
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={bn ? '01XXXXXXXXX বা ইমেইল' : 'Phone or email'}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B] outline-none text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                  {bn ? 'অগ্রাধিকার নির্বাচন করুন' : 'Priority Level'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'normal', bn: 'সাধারণ', en: 'Normal', activeClass: 'bg-[#0B5D3B] border-[#0B5D3B] text-white' },
                      { id: 'high', bn: 'উচ্চ', en: 'High', activeClass: 'bg-[#F97316] border-[#F97316] text-white' },
                      { id: 'urgent', bn: 'জরুরি', en: 'Urgent', activeClass: 'bg-red-600 border-red-600 text-white' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setNewPriority(p.id)}
                      className={`min-h-[40px] rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        newPriority === p.id
                          ? p.activeClass
                          : 'bg-[#F7F8F5] dark:bg-[#182820] border-[#DCE5DF] dark:border-[#24372E] text-[#415349] dark:text-[#B9CABC]'
                      }`}
                    >
                      {bn ? p.bn : p.en}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                  {bn ? 'সমস্যার বিস্তারিত বিবরণ *' : 'Issue Details *'}
                </label>
                <textarea
                  required
                  rows={4}
                  value={newMsg}
                  onChange={(e) => setNewMsg(e.target.value)}
                  placeholder={bn ? 'সমস্যাটি পরিষ্কারভাবে লিখুন যাতে দ্রুত সমাধান করা যায়…' : 'Describe the issue clearly for faster resolution…'}
                  className="w-full p-3.5 rounded-xl border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 outline-none text-sm leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
                <button
                  type="button"
                  onClick={() => setNewOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold cursor-pointer"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-4 h-4" />
                  <span>{busy ? (bn ? 'সংরক্ষণ হচ্ছে…' : 'Saving…') : (bn ? 'টিকেট তৈরি করুন' : 'Create Ticket')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
