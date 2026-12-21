import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Droplet,
  HeartPulse,
  Hospital,
  Loader2,
  Lock,
  MessageCircle,
  PhoneCall,
  Plus,
  ShieldAlert,
  Siren,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  getDhakaNowHHMM,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import {
  BLOOD_GROUPS,
  buildEmergencyTelHref,
  computeSickLeaveMealPlan,
  EMERGENCY_CATEGORY_LABELS,
  EMERGENCY_NOTE_MAX,
  EMERGENCY_NUMBER_CATEGORIES,
  EMERGENCY_RESOLVED_NOTE_MAX,
  formatCooldownLabel,
  getCooldownRemainingSeconds,
  getFriendlyEmergencyError,
  validateEmergencyAlertNote,
  validateEmergencyContactInput,
  validateEmergencyNumberInput,
  type BloodGroup,
  type EmergencyAlert,
  type EmergencyContact,
  type EmergencyNumber,
  type EmergencyNumberCategory,
} from '../lib/emergencyEngine';
import {
  addEmergencyNumber,
  deleteEmergencyNumber,
  deleteMyEmergencyContact,
  resolveEmergencyAlert,
  saveMyEmergencyContact,
  subscribeAllEmergencyContactsForManager,
  subscribeEmergencyAlerts,
  subscribeEmergencyCooldown,
  subscribeEmergencyNumbers,
  triggerEmergencyAlert,
} from '../lib/emergencyService';
import {
  MEAL_LABELS,
  mealEntryKey,
  normalizeMealSettings,
  type MealEntry,
} from '../lib/mealEngine';
import { fetchMealsForDate, saveMealEntry } from '../lib/mealService';
import { notifySickLeaveMealOff } from '../lib/notificationService';

function formatAlertTime(ms: number, lang: 'bn' | 'en'): string {
  if (!ms) return lang === 'en' ? 'Just now' : 'এইমাত্র';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
      numberingSystem: 'latn',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('en-GB');
  }
}

export const EmergencyPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { selectedMess, members, monthsByKey, messesLoading } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const messId = selectedMess?.id ?? '';
  const isActive = Boolean(selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated);
  const isActiveManager = Boolean(isActive && selectedMess?.myRole === 'manager');
  const messQuery = messId ? `?mess=${messId}` : '';

  const myMember = useMemo(() => {
    if (!user) return null;
    return members.find((m) => m.uid === user.uid && m.status !== 'left') ?? null;
  }, [members, user]);

  const membersByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      if (m.uid) map.set(m.uid, m.name);
    }
    return map;
  }, [members]);

  // --- Emergency Alerts & Cooldown ---
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [alertsReady, setAlertsReady] = useState(false);
  const [lastAlertSentMs, setLastAlertSentMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [sosNote, setSosNote] = useState('');
  const [sosError, setSosError] = useState<string | null>(null);
  const [sendingSos, setSendingSos] = useState(false);

  const [resolvingAlert, setResolvingAlert] = useState<EmergencyAlert | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolvingBusy, setResolvingBusy] = useState(false);

  // --- Sick Leave Quick Action ---
  const [sickBusy, setSickBusy] = useState(false);
  const [sickStatusMsg, setSickStatusMsg] = useState<string | null>(null);

  // --- My Emergency Contact ---
  const [myContact, setMyContact] = useState<EmergencyContact | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactRelation, setContactRelation] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactBlood, setContactBlood] = useState<BloodGroup>('');
  const [contactError, setContactError] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [deletingContact, setDeletingContact] = useState(false);

  // --- Manager: All Members Emergency Contacts ---
  const [allContacts, setAllContacts] = useState<EmergencyContact[]>([]);
  const [contactsReady, setContactsReady] = useState(false);

  // --- Nearby Hospital / Ambulance Numbers ---
  const [numbers, setNumbers] = useState<EmergencyNumber[]>([]);
  const [numbersReady, setNumbersReady] = useState(false);
  const [showAddNumber, setShowAddNumber] = useState(false);
  const [numLabel, setNumLabel] = useState('');
  const [numPhone, setNumPhone] = useState('');
  const [numCategory, setNumCategory] = useState<EmergencyNumberCategory>('hospital');
  const [numNote, setNumNote] = useState('');
  const [numError, setNumError] = useState<string | null>(null);
  const [savingNum, setSavingNum] = useState(false);
  const [deletingNumId, setDeletingNumId] = useState<string | null>(null);

  const cooldownRemaining = getCooldownRemainingSeconds(lastAlertSentMs, nowMs);

  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [cooldownRemaining]);

  useEffect(() => {
    if (!messId || !user || !isActive) {
      setAlerts([]);
      setAlertsReady(true);
      setLastAlertSentMs(null);
      setNumbers([]);
      setNumbersReady(true);
      return;
    }

    setAlertsReady(false);
    setNumbersReady(false);

    const unsubAlerts = subscribeEmergencyAlerts(
      messId,
      (list) => {
        setAlerts(list);
        setAlertsReady(true);
      },
      () => setAlertsReady(true)
    );
    const unsubCooldown = subscribeEmergencyCooldown(messId, user.uid, (ms) => {
      setLastAlertSentMs(ms);
      setNowMs(Date.now());
    });
    const unsubNumbers = subscribeEmergencyNumbers(
      messId,
      (list) => {
        setNumbers(list);
        setNumbersReady(true);
      },
      () => setNumbersReady(true)
    );

    return () => {
      unsubAlerts();
      unsubCooldown();
      unsubNumbers();
    };
  }, [messId, user, isActive]);

  // Subscribe ONLY to own contact for non-managers; manager subscribes to all.
  useEffect(() => {
    if (!messId || !user || !isActive) {
      setMyContact(null);
      setAllContacts([]);
      setContactsReady(true);
      return;
    }

    setContactsReady(false);
    let unsubManager: (() => void) | null = null;
    if (isActiveManager) {
      unsubManager = subscribeAllEmergencyContactsForManager(
        messId,
        (list) => {
          setAllContacts(list);
          const own = list.find((c) => c.uid === user.uid) ?? null;
          setMyContact(own);
          setContactsReady(true);
        },
        () => setContactsReady(true)
      );
    } else {
      import('../lib/emergencyService').then(({ subscribeMyEmergencyContact }) => {
        unsubManager = subscribeMyEmergencyContact(
          messId,
          user.uid,
          (own) => {
            setMyContact(own);
            setAllContacts([]);
            setContactsReady(true);
          },
          () => setContactsReady(true)
        );
      });
    }

    return () => {
      if (unsubManager) unsubManager();
    };
  }, [messId, user, isActive, isActiveManager]);

  useEffect(() => {
    if (myContact) {
      setContactName(myContact.name);
      setContactRelation(myContact.relation);
      setContactPhone(myContact.phone);
      setContactBlood(myContact.bloodGroup);
    }
  }, [myContact]);

  const activeAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'active'),
    [alerts]
  );
  const resolvedAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'resolved').slice(0, 10),
    [alerts]
  );

  const handleTriggerSos = async () => {
    if (!user || !selectedMess || !isActive) return;
    if (cooldownRemaining > 0) {
      setSosError(
        bi(
          `অনুগ্রহ করে ${formatCooldownLabel(cooldownRemaining, 'bn')} অপেক্ষা করুন।`,
          `Please wait ${formatCooldownLabel(cooldownRemaining, 'en')} before alerting again.`
        )
      );
      return;
    }
    const check = validateEmergencyAlertNote(sosNote, lang);
    if (!check.ok) {
      setSosError(check.error);
      return;
    }
    setSosError(null);
    setSendingSos(true);
    try {
      await triggerEmergencyAlert({
        messId: selectedMess.id,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || bi('সদস্য', 'Member'),
        note: check.value,
        members,
      });
      setSosModalOpen(false);
      setSosNote('');
      setNowMs(Date.now());
      showToast(
        bi(
          'জরুরি সতর্কবার্তা সবাইকে পাঠানো হয়েছে ও চ্যাটে পিন করা হয়েছে।',
          'Emergency alert sent to all members and pinned in chat.'
        )
      );
    } catch (err) {
      setSosError(getFriendlyEmergencyError(err, lang));
    } finally {
      setSendingSos(false);
    }
  };

  const handleResolveAlert = async () => {
    if (!user || !selectedMess || !resolvingAlert || !isActiveManager) return;
    setResolvingBusy(true);
    try {
      await resolveEmergencyAlert({
        messId: selectedMess.id,
        alert: resolvingAlert,
        managerUid: user.uid,
        managerName: profile?.name || user.displayName || bi('ম্যানেজার', 'Manager'),
        resolvedNote: resolveNote,
      });
      setResolvingAlert(null);
      setResolveNote('');
      showToast(bi('জরুরি সতর্কবার্তা সমাধান হিসেবে চিহ্নিত হয়েছে।', 'Emergency alert marked resolved.'));
    } catch (err) {
      showToast(getFriendlyEmergencyError(err, lang), 'error');
    } finally {
      setResolvingBusy(false);
    }
  };

  const handleSickLeave = async () => {
    if (!user || !selectedMess || !myMember || !isActive) return;
    setSickBusy(true);
    setSickStatusMsg(null);
    try {
      const todayYMD = getTodayDhakaYMD();
      const nowHHMM = getDhakaNowHHMM();
      const settings = normalizeMealSettings(selectedMess.mealSettings);
      const monthRange = getMessMonthRange(todayYMD, selectedMess.monthStartDay);
      const isMonthClosed =
        monthsByKey.get(monthRange.monthKey)?.status === 'closed';

      const entries = await fetchMealsForDate(selectedMess.id, todayYMD, settings);
      const existing: MealEntry | null =
        entries.find((e) => e.id === mealEntryKey(todayYMD, myMember.id)) ?? null;

      const plan = computeSickLeaveMealPlan({
        member: myMember,
        existingEntry: existing,
        settings,
        todayYMD,
        nowHHMM,
        isMonthClosed,
        isManager: isActiveManager,
      });

      if (!plan.canChange) {
        if (plan.reason === 'month_closed') {
          setSickStatusMsg(
            bi(
              'এই মাসের হিসাব বন্ধ আছে, তাই মিল পরিবর্তন করা যাবে না।',
              'This month is closed, so today’s meal cannot be changed.'
            )
          );
        } else if (plan.reason === 'all_locked') {
          setSickStatusMsg(
            bi(
              'আজকের সব মিলের শেষ সময় পেরিয়ে গেছে। সরাসরি ম্যানেজারকে জানান।',
              'All meal cutoffs for today have passed. Please inform the manager directly.'
            )
          );
        } else if (plan.reason === 'already_off') {
          setSickStatusMsg(
            bi(
              'আজকের আনলক করা মিলগুলো আগেই বন্ধ আছে।',
              'All unlocked meals for today are already OFF.'
            )
          );
        } else {
          setSickStatusMsg(
            bi(
              'আজকের জন্য মিল পরিবর্তনের যোগ্যতা পাওয়া যায়নি।',
              'Not eligible to change today’s meal.'
            )
          );
        }
        return;
      }

      await saveMealEntry({
        messId: selectedMess.id,
        date: todayYMD,
        memberId: myMember.id,
        breakfast: plan.nextBreakfast,
        lunch: plan.nextLunch,
        dinner: plan.nextDinner,
        guests: plan.guests,
        settings,
        actorUid: user.uid,
      });

      const turnedOffLabel = plan.turnedOffMeals
        .map((m) => (lang === 'en' ? m : MEAL_LABELS[m].full))
        .join(', ');
      const lockedLabel = plan.lockedMeals
        .map((m) => (lang === 'en' ? m : MEAL_LABELS[m].full))
        .join(', ');

      void notifySickLeaveMealOff({
        messId: selectedMess.id,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || myMember.name,
        dateYMD: todayYMD,
        turnedOffLabel: plan.turnedOffMeals.map((m) => MEAL_LABELS[m].full).join(', '),
        lockedLabel: plan.lockedMeals.length > 0
          ? plan.lockedMeals.map((m) => MEAL_LABELS[m].full).join(', ')
          : undefined,
        members,
      }).catch(() => {});

      const msg = plan.lockedMeals.length > 0
        ? bi(
            `আজকের ${turnedOffLabel} মিল বন্ধ হয়েছে ও ম্যানেজারকে জানানো হয়েছে। (লকড: ${lockedLabel})`,
            `Turned off today’s ${turnedOffLabel} and notified manager. (Locked: ${lockedLabel})`
          )
        : bi(
            `আজকের ${turnedOffLabel} মিল বন্ধ হয়েছে ও ম্যানেজারকে জানানো হয়েছে।`,
            `Turned off today’s ${turnedOffLabel} and notified manager.`
          );
      setSickStatusMsg(msg);
      showToast(bi('আজকের মিল বন্ধ হয়েছে — দ্রুত সুস্থ হোন!', 'Today’s meals turned off — get well soon!'));
    } catch (err) {
      showToast(getFriendlyEmergencyError(err, lang), 'error');
    } finally {
      setSickBusy(false);
    }
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedMess || !isActive) return;
    const check = validateEmergencyContactInput(
      {
        name: contactName,
        relation: contactRelation,
        phone: contactPhone,
        bloodGroup: contactBlood,
      },
      lang
    );
    if (!check.ok) {
      setContactError(check.error);
      return;
    }
    setContactError(null);
    setSavingContact(true);
    try {
      await saveMyEmergencyContact({
        messId: selectedMess.id,
        uid: user.uid,
        input: check.value,
      });
      showToast(
        bi(
          'জরুরি যোগাযোগের তথ্য সংরক্ষণ হয়েছে (শুধু আপনি ও ম্যানেজার দেখতে পারবেন)।',
          'Emergency contact saved (visible only to you and manager).'
        )
      );
    } catch (err) {
      setContactError(getFriendlyEmergencyError(err, lang));
    } finally {
      setSavingContact(false);
    }
  };

  const handleDeleteContact = async () => {
    if (!user || !selectedMess || !myContact) return;
    setDeletingContact(true);
    try {
      await deleteMyEmergencyContact(selectedMess.id, user.uid);
      setContactName('');
      setContactRelation('');
      setContactPhone('');
      setContactBlood('');
      setMyContact(null);
      showToast(bi('জরুরি যোগাযোগের তথ্য মুছে ফেলা হয়েছে।', 'Emergency contact removed.'));
    } catch (err) {
      showToast(getFriendlyEmergencyError(err, lang), 'error');
    } finally {
      setDeletingContact(false);
    }
  };

  const handleAddNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedMess || !isActiveManager) return;
    const check = validateEmergencyNumberInput(
      {
        label: numLabel,
        phone: numPhone,
        category: numCategory,
        note: numNote,
      },
      lang
    );
    if (!check.ok) {
      setNumError(check.error);
      return;
    }
    setNumError(null);
    setSavingNum(true);
    try {
      await addEmergencyNumber({
        messId: selectedMess.id,
        managerUid: user.uid,
        input: check.value,
      });
      setNumLabel('');
      setNumPhone('');
      setNumCategory('hospital');
      setNumNote('');
      setShowAddNumber(false);
      showToast(bi('জরুরি নম্বর যোগ করা হয়েছে।', 'Emergency number added.'));
    } catch (err) {
      setNumError(getFriendlyEmergencyError(err, lang));
    } finally {
      setSavingNum(false);
    }
  };

  const handleDeleteNumber = async (id: string) => {
    if (!selectedMess || !isActiveManager) return;
    setDeletingNumId(id);
    try {
      await deleteEmergencyNumber(selectedMess.id, id);
      showToast(bi('নম্বরটি সরানো হয়েছে।', 'Number removed.'));
    } catch (err) {
      showToast(getFriendlyEmergencyError(err, lang), 'error');
    } finally {
      setDeletingNumId(null);
    }
  };

  if (messesLoading) {
    return (
      <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1611] flex items-center justify-center p-6">
        <Loader2 className="w-7 h-7 animate-spin text-[#0B5D3B]" />
      </div>
    );
  }

  if (!selectedMess || !isActive) {
    return (
      <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1611] p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-4">
          <button
            type="button"
            onClick={() => navigate('/app/more')}
            className="inline-flex items-center gap-2 text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {bi('ফিরে যান', 'Back')}
          </button>
          <div className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] p-6 text-center space-y-2">
            <ShieldAlert className="w-9 h-9 text-[#F97316] mx-auto" />
            <h1 className="text-lg font-bold text-[#14201A] dark:text-[#F1F5F2]">
              {bi('সক্রিয় মেস প্রয়োজন', 'Active mess required')}
            </h1>
            <p className="text-sm text-[#5B6B62] dark:text-[#9BB0A3]">
              {bi(
                'জরুরি যোগাযোগ ও সাহায্য সুবিধা শুধুমাত্র সক্রিয় মেসের সদস্যদের জন্য।',
                'Emergency contacts and help alerts are available only for active mess members.'
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1611] pb-16">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-20 bg-[#063D27] text-white border-b border-white/10">
        <div className="max-w-[1280px] mx-auto px-4 py-3.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/app/more${messQuery}`)}
            aria-label={bi('ফিরে যান', 'Go back')}
            className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold leading-tight truncate">
              {bi('জরুরি সাহায্য ও তথ্য', 'Emergency Help & Contacts')}
            </h1>
            <p className="text-xs text-white/80 truncate">{selectedMess.name}</p>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 py-5 space-y-5">
        {/* 1. Emergency Help SOS Card */}
        <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#DC2626]/25 dark:border-[#7F1D1D] shadow-soft overflow-hidden">
          <div className="bg-[#FEF2F2] dark:bg-[#2E1616] px-5 py-4 border-b border-[#FECACA] dark:border-[#7F1D1D] flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#DC2626] text-white flex items-center justify-center shrink-0">
                <Siren className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                  {bi('জরুরি সাহায্য (SOS)', 'Emergency Help (SOS)')}
                </h2>
                <p className="text-xs text-[#7F1D1D]/85 dark:text-[#FECACA]/80 mt-0.5 leading-relaxed">
                  {bi(
                    'ট্যাপ করলে মেসের সব সদস্য ও ম্যানেজারকে নোটিফিকেশন এবং মেস চ্যাটে পিন করা বার্তা যাবে।',
                    'Alerts all mess members and manager via notification and a pinned message in mess chat.'
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <button
              type="button"
              disabled={cooldownRemaining > 0}
              onClick={() => {
                setSosError(null);
                setSosModalOpen(true);
              }}
              className={`w-full min-h-[54px] rounded-xl font-bold text-base flex items-center justify-center gap-2 transition-colors ${
                cooldownRemaining > 0
                  ? 'bg-[#E5E7EB] dark:bg-[#24382D] text-[#6B7280] dark:text-[#9BB0A3] cursor-not-allowed'
                  : 'bg-[#DC2626] hover:bg-[#B91C1C] text-white cursor-pointer'
              }`}
            >
              <Siren className="w-5 h-5" />
              <span>
                {cooldownRemaining > 0
                  ? `${bi('পুনরায় পাঠানো যাবে:', 'Retry in')} ${formatCooldownLabel(cooldownRemaining, lang)}`
                  : bi('জরুরি সাহায্য পাঠান', 'Send Emergency Help Alert')}
              </span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
              <span>
                {bi('স্প্যাম সুরক্ষা: প্রতি ১০ মিনিটে ১টি সতর্কবার্তা।', 'Anti-spam limit: 1 alert every 10 minutes.')}
              </span>
              <button
                type="button"
                onClick={() => navigate(`/app/chat${messQuery}`)}
                className="inline-flex items-center gap-1 font-bold text-[#0B5D3B] dark:text-[#6EE7B7] cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {bi('মেস চ্যাট দেখুন', 'Open mess chat')}
              </button>
            </div>

            {/* Active Alerts */}
            {alertsReady && activeAlerts.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-[#E3E9E4] dark:border-[#24382D]">
                <div className="text-xs font-bold text-[#DC2626] dark:text-[#FCA5A5] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {bi(`চলমান জরুরি সতর্কবার্তা (${activeAlerts.length})`, `Active alerts (${activeAlerts.length})`)}
                </div>
                {activeAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="rounded-xl bg-[#FEF2F2] dark:bg-[#2E1616] border border-[#FECACA] dark:border-[#7F1D1D] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                          {alert.senderName}
                        </div>
                        <div className="text-[11px] font-medium text-[#7F1D1D]/80 dark:text-[#FECACA]/70 tabular-nums">
                          {formatAlertTime(alert.createdAtMs, lang)}
                        </div>
                      </div>
                      {isActiveManager && (
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingAlert(alert);
                            setResolveNote('');
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          {bi('সমাধান হয়েছে', 'Mark Resolved')}
                        </button>
                      )}
                    </div>
                    {alert.note && (
                      <p className="text-sm text-[#14201A] dark:text-[#F1F5F2] whitespace-pre-wrap break-words">
                        {alert.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Resolved History */}
            {alertsReady && resolvedAlerts.length > 0 && (
              <details className="pt-2 border-t border-[#E3E9E4] dark:border-[#24382D]">
                <summary className="text-xs font-bold text-[#5B6B62] dark:text-[#9BB0A3] cursor-pointer select-none">
                  {bi(`পূর্বের সমাধান হওয়া সতর্কবার্তা (${resolvedAlerts.length})`, `Resolved alerts (${resolvedAlerts.length})`)}
                </summary>
                <div className="mt-2.5 space-y-2">
                  {resolvedAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="rounded-xl bg-[#F7F8F5] dark:bg-[#1D2E25] border border-[#E3E9E4] dark:border-[#24382D] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#14201A] dark:text-[#F1F5F2] inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                          {alert.senderName}
                        </span>
                        <span className="text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
                          {formatAlertTime(alert.createdAtMs, lang)}
                        </span>
                      </div>
                      {alert.note && (
                        <p className="text-[#5B6B62] dark:text-[#9BB0A3]">{alert.note}</p>
                      )}
                      <div className="text-[11px] text-[#0B5D3B] dark:text-[#6EE7B7]">
                        {bi('সমাধান করেছেন:', 'Resolved by:')} {alert.resolvedByName || bi('ম্যানেজার', 'Manager')}
                        {alert.resolvedNote ? ` — ${alert.resolvedNote}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        </section>

        {/* 2. Quick Sick Leave Card */}
        {myMember && (
          <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FFF7ED] dark:bg-[#3B2314] text-[#F97316] flex items-center justify-center shrink-0">
                  <HeartPulse className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2]">
                    {bi('আজ অসুস্থ', 'Sick Today')}
                  </h2>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5 leading-relaxed">
                    {bi(
                      'এক ট্যাপে আজকের আনলক করা সব মিল বন্ধ হবে এবং ম্যানেজারকে জানানো হবে। হিসাবের নিয়ম অপরিবর্তিত থাকে।',
                      'Turns off today’s unlocked meals in one tap and notifies the manager. Hisab rules stay unchanged.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={sickBusy}
              onClick={handleSickLeave}
              className="w-full min-h-[48px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {sickBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <HeartPulse className="w-4 h-4" />
              )}
              <span>{bi('আজ অসুস্থ — আজকের মিল বন্ধ করুন', 'Sick today — turn off my meals')}</span>
            </button>

            {sickStatusMsg && (
              <p
                role="status"
                className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE] dark:bg-[#1D2E25] rounded-xl px-3.5 py-2.5"
              >
                {sickStatusMsg}
              </p>
            )}
          </section>
        )}

        {/* 3. My Emergency Contact */}
        <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2]">
                {bi('আমার জরুরি যোগাযোগ', 'My Emergency Contact')}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5 flex items-center gap-1">
                <Lock className="w-3 h-3 shrink-0" />
                {bi(
                  'শুধু আপনি ও আপনার মেস ম্যানেজার দেখতে পারবেন।',
                  'Private — visible only to you and your mess manager.'
                )}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveContact} className="p-5 space-y-3.5">
            {contactError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] dark:bg-[#2E1616] border border-[#DC2626]/20 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
              >
                {contactError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('নাম *', 'Contact Name *')}
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder={bi('যেমন: আবুল কালাম', 'e.g. Abul Kalam')}
                  maxLength={80}
                  className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3.5 text-sm text-[#14201A] dark:text-[#F1F5F2] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('সম্পর্ক *', 'Relation *')}
                </label>
                <input
                  type="text"
                  value={contactRelation}
                  onChange={(e) => setContactRelation(e.target.value)}
                  placeholder={bi('যেমন: বাবা / ভাই / মামা', 'e.g. Father / Brother')}
                  maxLength={40}
                  className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3.5 text-sm text-[#14201A] dark:text-[#F1F5F2] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('ফোন নম্বর *', 'Phone Number *')}
                </label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  maxLength={20}
                  className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3.5 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('রক্তের গ্রুপ (ঐচ্ছিক)', 'Blood Group (optional)')}
                </label>
                <select
                  value={contactBlood}
                  onChange={(e) => setContactBlood(e.target.value as BloodGroup)}
                  className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3.5 text-sm text-[#14201A] dark:text-[#F1F5F2] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                >
                  <option value="">{bi('নির্বাচন করুন', 'Select')}</option>
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingContact}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {savingContact && <Loader2 className="w-4 h-4 animate-spin" />}
                {myContact ? bi('আপডেট করুন', 'Update Contact') : bi('সংরক্ষণ করুন', 'Save Contact')}
              </button>

              {myContact && (
                <button
                  type="button"
                  disabled={deletingContact}
                  onClick={handleDeleteContact}
                  className="min-h-[44px] px-4 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] text-[#DC2626] dark:text-[#FCA5A5] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {bi('মুছুন', 'Remove')}
                </button>
              )}
            </div>
          </form>
        </section>

        {/* 4. Manager Only: Members' Emergency Contacts Directory */}
        {isActiveManager && (
          <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <h2 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2] truncate">
                  {bi('সদস্যদের জরুরি যোগাযোগ (ম্যানেজার)', "Members' Emergency Contacts")}
                </h2>
              </div>
              <span className="text-xs font-bold text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums shrink-0">
                {allContacts.length}
              </span>
            </div>

            {!contactsReady ? (
              <div className="p-5">
                <div className="h-14 rounded-xl bg-[#F1F5F2] dark:bg-[#1D2E25] animate-pulse" />
              </div>
            ) : allContacts.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#5B6B62] dark:text-[#9BB0A3]">
                {bi(
                  'কোনো সদস্য এখনও জরুরি যোগাযোগের তথ্য সংরক্ষণ করেননি।',
                  'No members have saved an emergency contact yet.'
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#E3E9E4] dark:divide-[#24382D]">
                {allContacts.map((c) => {
                  const memberName = membersByUid.get(c.uid) || bi('সদস্য', 'Member');
                  const telHref = buildEmergencyTelHref(c.phone);
                  return (
                    <div
                      key={c.uid}
                      className="px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#14201A] dark:text-[#F1F5F2]">
                            {memberName}
                          </span>
                          {c.bloodGroup && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF2F2] dark:bg-[#3A1C1C] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                              <Droplet className="w-3 h-3" />
                              {c.bloodGroup}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
                          {c.name} ({c.relation}) · <span className="tabular-nums font-semibold">{c.phone}</span>
                        </div>
                      </div>
                      {telHref && (
                        <a
                          href={telHref}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                        >
                          <PhoneCall className="w-3.5 h-3.5" />
                          {bi('কল করুন', 'Call')}
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 5. Nearby Hospital / Ambulance Numbers (Manager-configured, honest empty state) */}
        <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Hospital className="w-5 h-5 text-[#F97316] shrink-0" />
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2] truncate">
                {bi('নিকটস্থ হাসপাতাল ও অ্যাম্বুলেন্স', 'Nearby Hospitals & Ambulance')}
              </h2>
            </div>
            {isActiveManager && (
              <button
                type="button"
                onClick={() => {
                  setNumError(null);
                  setShowAddNumber((v) => !v);
                }}
                className="min-h-[36px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#1D2E25] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {bi('যোগ করুন', 'Add')}
              </button>
            )}
          </div>

          {isActiveManager && showAddNumber && (
            <form
              onSubmit={handleAddNumber}
              className="p-5 border-b border-[#E3E9E4] dark:border-[#24382D] bg-[#F7F8F5] dark:bg-[#0D1611] space-y-3"
            >
              {numError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] dark:bg-[#2E1616] px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
                >
                  {numError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={numLabel}
                  onChange={(e) => setNumLabel(e.target.value)}
                  placeholder={bi('যেমন: গাজীপুর সদর হাসপাতাল', 'e.g. City Hospital')}
                  maxLength={80}
                  className="w-full min-h-[42px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#15221B] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                />
                <input
                  type="tel"
                  value={numPhone}
                  onChange={(e) => setNumPhone(e.target.value)}
                  placeholder={bi('যেমন: 999 / 01XXXXXXXXX', 'e.g. 999 / 01XXXXXXXXX')}
                  maxLength={20}
                  className="w-full min-h-[42px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#15221B] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={numCategory}
                  onChange={(e) => setNumCategory(e.target.value as EmergencyNumberCategory)}
                  className="w-full min-h-[42px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#15221B] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                >
                  {EMERGENCY_NUMBER_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {lang === 'en'
                        ? EMERGENCY_CATEGORY_LABELS[cat].en
                        : EMERGENCY_CATEGORY_LABELS[cat].bn}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={numNote}
                  onChange={(e) => setNumNote(e.target.value)}
                  placeholder={bi('ঠিকানা বা নোট (ঐচ্ছিক)', 'Address or note (optional)')}
                  maxLength={160}
                  className="w-full min-h-[42px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#15221B] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={savingNum}
                  className="min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {savingNum && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {bi('সংরক্ষণ করুন', 'Save')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddNumber(false)}
                  className="min-h-[40px] px-3 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A3] cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
              </div>
            </form>
          )}

          {!numbersReady ? (
            <div className="p-5">
              <div className="h-14 rounded-xl bg-[#F1F5F2] dark:bg-[#1D2E25] animate-pulse" />
            </div>
          ) : numbers.length === 0 ? (
            <div className="p-6 text-center space-y-1.5">
              <Hospital className="w-7 h-7 text-[#9BB0A3] mx-auto" />
              <p className="text-sm font-semibold text-[#14201A] dark:text-[#F1F5F2]">
                {bi('কোনো জরুরি নম্বর যোগ করা হয়নি', 'No emergency numbers added yet')}
              </p>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
                {isActiveManager
                  ? bi(
                      'উপরের “যোগ করুন” বাটনে ক্লিক করে আপনার এলাকার হাসপাতাল বা অ্যাম্বুলেন্স নম্বর দিন।',
                      'Tap "Add" above to save nearby hospital or ambulance numbers for your mess.'
                    )
                  : bi(
                      'ম্যানেজার এলাকার হাসপাতাল ও অ্যাম্বুলেন্স নম্বর যোগ করলে এখানে দেখাবে।',
                      'Numbers added by your mess manager will appear here.'
                    )}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E3E9E4] dark:divide-[#24382D]">
              {numbers.map((item) => {
                const telHref = buildEmergencyTelHref(item.phone);
                return (
                  <div
                    key={item.id}
                    className="px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#14201A] dark:text-[#F1F5F2]">
                          {item.label}
                        </span>
                        <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1D2E25] px-2 py-0.5 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9BB0A3]">
                          {lang === 'en'
                            ? EMERGENCY_CATEGORY_LABELS[item.category].en
                            : EMERGENCY_CATEGORY_LABELS[item.category].bn}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
                        {item.phone}
                      </div>
                      {item.note && (
                        <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">{item.note}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {telHref && (
                        <a
                          href={telHref}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <PhoneCall className="w-3.5 h-3.5" />
                          {bi('কল করুন', 'Call')}
                        </a>
                      )}
                      {isActiveManager && (
                        <button
                          type="button"
                          disabled={deletingNumId === item.id}
                          onClick={() => handleDeleteNumber(item.id)}
                          aria-label={bi('মুছুন', 'Delete')}
                          className="w-10 h-10 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] text-[#DC2626] dark:text-[#FCA5A5] flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* SOS Confirmation Modal */}
      {sosModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#FEF2F2] dark:bg-[#2E1616] border-b border-[#FECACA] dark:border-[#7F1D1D] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#991B1B] dark:text-[#FCA5A5]">
                <Siren className="w-5 h-5" />
                <h3 className="text-base font-bold">
                  {bi('জরুরি সাহায্য নিশ্চিত করুন', 'Confirm Emergency Alert')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSosModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-[#7F1D1D] dark:text-[#FCA5A5]" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <p className="text-sm text-[#14201A] dark:text-[#F1F5F2] leading-relaxed">
                {bi(
                  'নিশ্চিত করলে মেসের সকল সক্রিয় সদস্য ও ম্যানেজার তাৎক্ষণিক সতর্কবার্তা পাবেন এবং মেস চ্যাটে একটি পিন করা বার্তা যাবে।',
                  'This will immediately alert all active mess members and your manager and pin a message in mess chat.'
                )}
              </p>
              {sosError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] dark:bg-[#2E1616] px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
                >
                  {sosError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('সংক্ষিপ্ত নোট বা অবস্থান (ঐচ্ছিক)', 'Short note or location (optional)')}
                </label>
                <textarea
                  value={sosNote}
                  onChange={(e) => setSosNote(e.target.value)}
                  maxLength={EMERGENCY_NOTE_MAX}
                  rows={3}
                  placeholder={bi(
                    'যেমন: রুম ৩০২, জ্বর বেড়েছে, সাহায্য দরকার...',
                    'e.g. Room 302, need urgent medical help...'
                  )}
                  className="w-full rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3.5 py-2.5 text-sm text-[#14201A] dark:text-[#F1F5F2] focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={sendingSos}
                  onClick={() => setSosModalOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] text-sm font-semibold text-[#5B6B62] dark:text-[#9BB0A3] cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={sendingSos}
                  onClick={handleTriggerSos}
                  className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {sendingSos ? <Loader2 className="w-4 h-4 animate-spin" /> : <Siren className="w-4 h-4" />}
                  {bi('হ্যাঁ, সতর্কবার্তা পাঠান', 'Yes, send alert')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manager Resolve Alert Modal */}
      {resolvingAlert && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2]">
                {bi('সতর্কবার্তা সমাধান করুন', 'Resolve Emergency Alert')}
              </h3>
              <button
                type="button"
                onClick={() => setResolvingAlert(null)}
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-[#5B6B62]" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
                {bi('প্রেরক:', 'From:')} <span className="font-bold text-[#14201A] dark:text-[#F1F5F2]">{resolvingAlert.senderName}</span>
              </p>
              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('সমাধান নোট (ঐচ্ছিক)', 'Resolution note (optional)')}
                </label>
                <textarea
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  maxLength={EMERGENCY_RESOLVED_NOTE_MAX}
                  rows={2}
                  placeholder={bi('যেমন: হাসপাতালে নিয়ে যাওয়া হয়েছে, এখন সুস্থ।', 'e.g. Taken to clinic, doing okay now.')}
                  className="w-full rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3.5 py-2.5 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={resolvingBusy}
                  onClick={() => setResolvingAlert(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] text-sm font-semibold text-[#5B6B62] dark:text-[#9BB0A3] cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={resolvingBusy}
                  onClick={handleResolveAlert}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {resolvingBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {bi('সমাধান নিশ্চিত করুন', 'Confirm Resolved')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
