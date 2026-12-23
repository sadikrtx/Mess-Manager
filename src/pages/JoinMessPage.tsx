import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  BedDouble,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  MapPin,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { ActiveMessBlockCard } from '../components/ActiveMessBlockCard';
import { BrandLogo } from '../components/BrandLogo';
import { MessPerformanceCard } from '../components/MessPerformanceCard';
import { OfflineScreen } from '../components/OfflineScreen';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  formatVacantSeatsLabel,
  JOIN_REQUEST_NOTE_MAX,
  type JoinRequestRecord,
} from '../lib/joinProEngine';
import {
  cancelMyJoinRequest,
  checkIsBlockedFromMess,
  fetchMyJoinRequestForMess,
  submitMessJoinRequest,
} from '../lib/joinProService';
import {
  getOneActiveMessBlockMessage,
  isOneActiveMessError,
} from '../lib/membershipPeriodEngine';
import {
  fetchUserActiveMessLock,
  type ActiveMessLockInfo,
} from '../lib/membershipPeriodService';
import {
  claimOfflineMember,
  fetchMessMembers,
  getMyMembershipStatus,
  isClaimCodeUsable,
  isMessTimeoutError,
  isValidInviteCodeFormat,
  joinMessByInvite,
  lookupClaimCode,
  lookupInviteByCode,
  normalizeInviteCode,
  type ClaimCodePreview,
  type InvitePreview,
  type MembershipLookupStatus,
} from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';
import { notifyManagerMemberEvent } from '../lib/notificationService';
import {
  expirePerformanceShareOnDecision,
  sharePerformanceReportForApplication,
} from '../lib/performanceReportService';

interface JoinMessPageProps {
  mode: 'link' | 'manual';
}

const INVALID_INVITE_MESSAGE_BN =
  'এই আমন্ত্রণ লিংকটি আর কাজ করছে না। ম্যানেজারের কাছে নতুন লিংক চান।';
const INVALID_INVITE_MESSAGE_EN =
  'This invite link is no longer active. Ask your manager for a new link.';
const INVALID_CLAIM_MESSAGE_BN =
  'এই কোডটি কাজ করছে না। ম্যানেজারের কাছে নতুন কোড চান।';
const INVALID_CLAIM_MESSAGE_EN =
  'This claim code is not valid. Ask your manager for a new code.';
const LEFT_REJOIN_MESSAGE_BN =
  'আপনি এই মেস ছেড়ে গেছেন। ম্যানেজারকে আবার সক্রিয় করতে বলুন।';
const LEFT_REJOIN_MESSAGE_EN =
  'You left this mess. Ask the manager to reactivate your membership.';

export const JoinMessPage: React.FC<JoinMessPageProps> = ({ mode }) => {
  const { code: routeCode } = useParams<{ code?: string }>();
  const { user, profile, authReady } = useAuth();
  const {
    messes,
    membershipPeriods,
    selectedMess,
    activeMess,
    messesLoading,
    members,
    selectMess,
    refreshMesses,
    upsertLocalMess,
  } = useMess();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  // Manual screen toggle: invite code vs offline claim code
  const [manualTab, setManualTab] = useState<'invite' | 'claim'>('invite');

  // Shared 6-box code state
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Active resolved invite preview
  const [lookupState, setLookupState] = useState<
    'idle' | 'loading' | 'found' | 'invalid'
  >(mode === 'link' ? 'loading' : 'idle');
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [claimPreview, setClaimPreview] = useState<ClaimCodePreview | null>(null);

  const [membershipStatus, setMembershipStatus] =
    useState<MembershipLookupStatus>('none');
  const [checkingMember, setCheckingMember] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [existingRequest, setExistingRequest] = useState<JoinRequestRecord | null>(null);
  const [isBlockedByMess, setIsBlockedByMess] = useState(false);
  const [requestNote, setRequestNote] = useState('');
  const [perfConsentChecked, setPerfConsentChecked] = useState(false);
  const [activeLock, setActiveLock] = useState<ActiveMessLockInfo>({
    activeMessId: null,
    activeMessName: null,
  });

  const searchParams = new URLSearchParams(location.search);
  const sourcePostId = searchParams.get('post')?.trim() || null;
  const sourceSeatLabel = searchParams.get('seat')?.trim() || null;

  // Path A: automatically look up invite code from /join/:code
  useEffect(() => {
    if (mode !== 'link') return;
    let active = true;

    const run = async () => {
      const normalized = normalizeInviteCode(routeCode ?? '');
      if (!isValidInviteCodeFormat(normalized)) {
        if (active) {
          setInvite(null);
          setLookupState('invalid');
        }
        return;
      }

      setLookupState('loading');
      setActionError(null);
      try {
        const result = await lookupInviteByCode(normalized);
        if (!active) return;
        if (!result || !result.active) {
          setInvite(null);
          setLookupState('invalid');
        } else {
          setInvite(result);
          setLookupState('found');
        }
      } catch {
        if (active) {
          setInvite(null);
          setLookupState('invalid');
        }
      }
    };

    if (isOnline) {
      void run();
    }

    return () => {
      active = false;
    };
  }, [mode, routeCode, isOnline]);

  // Once invite OR claim preview is found and user is logged in, check membership status
  const resolvedMessId = invite?.messId ?? claimPreview?.messId ?? null;
  useEffect(() => {
    let active = true;
    if (!authReady || !user || !resolvedMessId) {
      setMembershipStatus('none');
      setCheckingMember(false);
      setActiveLock({ activeMessId: null, activeMessName: null });
      return;
    }

    setCheckingMember(true);
    Promise.all([
      getMyMembershipStatus(resolvedMessId, user.uid),
      fetchMyJoinRequestForMess(resolvedMessId, user.uid),
      checkIsBlockedFromMess(resolvedMessId, user.uid),
      fetchUserActiveMessLock(user.uid).catch(() => ({
        activeMessId: null,
        activeMessName: null,
      })),
    ])
      .then(([status, req, blocked, lockInfo]) => {
        if (active) {
          setMembershipStatus(status);
          setExistingRequest(req);
          setIsBlockedByMess(blocked);
          setActiveLock(lockInfo);
          setCheckingMember(false);
        }
      })
      .catch(() => {
        if (active) {
          setMembershipStatus('none');
          setExistingRequest(null);
          setIsBlockedByMess(false);
          setActiveLock({ activeMessId: null, activeMessName: null });
          setCheckingMember(false);
        }
      });

    return () => {
      active = false;
    };
  }, [authReady, user, resolvedMessId]);

  if (!isOnline) {
    return <OfflineScreen />;
  }

  // Manual code entry inside /app/join requires login
  if (mode === 'manual' && authReady && !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const handleBack = () => {
    if (user) {
      navigate(selectedMess ? `/app` : '/app');
    } else {
      navigate('/');
    }
  };

  const handleSwitchManualTab = (nextTab: 'invite' | 'claim') => {
    if (nextTab === manualTab) return;
    setManualTab(nextTab);
    setDigits(['', '', '', '', '', '']);
    setInvite(null);
    setClaimPreview(null);
    setLookupState('idle');
    setActionError(null);
    setMembershipStatus('none');
    setTimeout(() => inputRefs.current[0]?.focus(), 40);
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    const cleaned = rawValue.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6 && i < cleaned.length; i++) {
        next[i] = cleaned[i];
      }
      setDigits(next);
      const focusIdx = Math.min(5, cleaned.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned[0];
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = normalizeInviteCode(e.clipboardData.getData('text'));
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length && i < 6; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    inputRefs.current[Math.min(5, pasted.length)]?.focus();
  };

  const handleManualLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullCode = normalizeInviteCode(digits.join(''));
    setActionError(null);

    if (!isValidInviteCodeFormat(fullCode)) {
      setInvite(null);
      setClaimPreview(null);
      setLookupState('invalid');
      return;
    }

    setLookupState('loading');
    try {
      if (manualTab === 'invite') {
        const result = await lookupInviteByCode(fullCode);
        if (!result || !result.active) {
          setInvite(null);
          setLookupState('invalid');
        } else {
          setClaimPreview(null);
          setInvite(result);
          setLookupState('found');
        }
      } else {
        const claim = await lookupClaimCode(fullCode);
        if (!claim || !isClaimCodeUsable(claim)) {
          setClaimPreview(null);
          setLookupState('invalid');
        } else {
          setInvite(null);
          setClaimPreview(claim);
          setLookupState('found');
        }
      }
    } catch {
      setInvite(null);
      setClaimPreview(null);
      setLookupState('invalid');
    }
  };

  const handleGoToLoginForInvite = () => {
    const code = invite?.code || normalizeInviteCode(routeCode ?? '');
    const qs = location.search || '';
    const returnPath = `/join/${code}${qs}`;
    try {
      sessionStorage.setItem('mm_post_login_redirect', returnPath);
    } catch {
      // Ignore storage error
    }
    navigate(`/login?next=${encodeURIComponent(returnPath)}`, {
      state: { from: { pathname: `/join/${code}`, search: qs } },
    });
  };

  const handleOpenExistingMess = async (targetMessId: string) => {
    if (!messes.some((m) => m.id === targetMessId)) {
      await refreshMesses(targetMessId);
    }
    await selectMess(targetMessId);
    navigate('/app', { replace: true });
  };

  const handleConfirmJoin = async () => {
    if (!user || !invite || submitting) return;
    setSubmitting(true);
    setActionError(null);

    try {
      // Proactive one-active-mess guard before any join request/write
      if (activeMess && activeMess.id !== invite.messId) {
        setActionError(getOneActiveMessBlockMessage(activeMess.name, lang));
        return;
      }
      if (activeLock.activeMessId && activeLock.activeMessId !== invite.messId) {
        setActionError(
          getOneActiveMessBlockMessage(
            activeLock.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
            lang
          )
        );
        return;
      }
      const liveLock = await fetchUserActiveMessLock(user.uid).catch(() => ({
        activeMessId: null,
        activeMessName: null,
      }));
      if (liveLock.activeMessId && liveLock.activeMessId !== invite.messId) {
        setActiveLock(liveLock);
        setActionError(
          getOneActiveMessBlockMessage(
            liveLock.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
            lang
          )
        );
        return;
      }

      const freshInvite = await lookupInviteByCode(invite.code);
      if (!freshInvite || !freshInvite.active) {
        setInvite(null);
        setLookupState('invalid');
        return;
      }

      const freshStatus = await getMyMembershipStatus(freshInvite.messId, user.uid);
      if (freshStatus !== 'none') {
        setMembershipStatus(freshStatus);
        return;
      }

      const displayName =
        profile?.name || user.displayName || user.email?.split('@')[0] || bi('ব্যবহারকারী', 'User');

      // Prompt 35 & 53: approval required is default ON + explicit performance consent
      if (freshInvite.approvalRequired !== false) {
        if (!perfConsentChecked) {
          setActionError(
            bi(
              'ম্যানেজার আপনার পারফরম্যান্স রিপোর্ট দেখতে পারবেন — অনুমোদনের আগে নিচের সম্মতি বক্সে টিক দিন।',
              'Please tick the consent box so the manager can review your performance report before approval.'
            )
          );
          return;
        }
        const createdReq = await submitMessJoinRequest({
          invite: freshInvite,
          uid: user.uid,
          userName: displayName,
          userPhotoURL: profile?.photoURL || user.photoURL || null,
          note: requestNote,
          sourcePostId,
          sourceSeatLabel,
          lang,
        });
        try {
          await sharePerformanceReportForApplication({
            messId: freshInvite.messId,
            applicantUid: user.uid,
            applicantName: displayName,
            requestId: createdReq.id,
            messes,
            periods: membershipPeriods,
            lang,
          });
        } catch (shareErr) {
          console.error('Share performance report failed:', shareErr);
          showToast(
            bi(
              'অনুরোধ পাঠানো হয়েছে, তবে পারফরম্যান্স রিপোর্ট শেয়ার করা যায়নি — ম্যানেজার অনুমোদনের আগে এটি আবার চেষ্টা করুন।',
              'Request sent, but your performance report could not be shared. Please retry before approval.'
            ),
            'error'
          );
          setExistingRequest(createdReq);
          return;
        }
        setExistingRequest(createdReq);
        setRequestNote('');
        showToast(
          bi(
            'অনুরোধ ও সম্মতিসহ রিপোর্ট পাঠানো হয়েছে — ম্যানেজারের অনুমোদনের অপেক্ষায়।',
            'Request and consented report sent — waiting for manager approval.'
          )
        );
        return;
      }

      // Manager explicitly disabled approval (auto-approve ON)
      const blocked = await checkIsBlockedFromMess(freshInvite.messId, user.uid);
      if (blocked) {
        setIsBlockedByMess(true);
        setActionError(
          bi(
            'এই মেসে আপনার অ্যাকাউন্ট থেকে যোগদান ম্যানেজার ব্লক করেছেন।',
            'The manager has blocked your account from joining this mess.'
          )
        );
        return;
      }

      const joinedMess = await joinMessByInvite({
        code: freshInvite.code,
        messId: freshInvite.messId,
        uid: user.uid,
        userName: displayName,
        userPhotoURL: profile?.photoURL || user.photoURL || undefined,
      });

      // Best-effort manager notification
      void fetchMessMembers(freshInvite.messId)
        .then((messMembers) => {
          const mgr = messMembers.find(
            (m) => m.role === 'manager' && m.status === 'active' && !m.isOffline && m.uid
          );
          if (mgr?.uid) {
            return notifyManagerMemberEvent({
              messId: freshInvite.messId,
              managerUid: mgr.uid,
              actorUid: user.uid,
              memberName: displayName,
              event: 'joined',
            });
          }
          return undefined;
        })
        .catch(() => {});

      if (joinedMess) {
        upsertLocalMess(joinedMess);
        void refreshMesses(freshInvite.messId);
      } else {
        await refreshMesses(freshInvite.messId);
      }
      showToast(bi('মেসে যোগ দিয়েছেন ✓', 'Joined mess ✓'));
      navigate('/app', { replace: true });
    } catch (err) {
      if (isOneActiveMessError(err)) {
        setActionError(getOneActiveMessBlockMessage(err.activeMessName, lang));
        return;
      }
      if (isMessTimeoutError(err)) {
        setActionError(
          bi(
            'সার্ভার সাড়া দিতে দেরি করছে। মেসে যোগ হয়েছে কি না দেখতে হোমে ফিরে যান বা কিছুক্ষণ পর আবার চেষ্টা করুন।',
            'The server is taking too long to respond. Return home to check if you joined, or try again shortly.'
          )
        );
        return;
      }
      const errCode = (err as { code?: string })?.code ?? '';
      const errMsg = err instanceof Error ? err.message : '';
      const isPermDenied =
        errCode === 'permission-denied' || errMsg.toLowerCase().includes('permission');
      if (isPermDenied && user && invite) {
        const lockAfterFail = await fetchUserActiveMessLock(user.uid).catch(() => ({
          activeMessId: null,
          activeMessName: null,
        }));
        if (lockAfterFail.activeMessId && lockAfterFail.activeMessId !== invite.messId) {
          setActiveLock(lockAfterFail);
          setActionError(
            getOneActiveMessBlockMessage(
              lockAfterFail.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
              lang
            )
          );
          return;
        }
      }
      const rawErrMsg = err instanceof Error ? err.message : '';
      const isJsonErrorPayload = rawErrMsg.trim().startsWith('{') && rawErrMsg.includes('"operationType"');
      const isKnownBanglaError = /[\u0980-\u09FF]/.test(rawErrMsg);
      if (err instanceof Error && rawErrMsg && !isPermDenied && !isJsonErrorPayload && isKnownBanglaError) {
        setActionError(rawErrMsg);
        return;
      }
      if (isPermDenied) {
        console.error('Join mess permission denied:', err);
        setActionError(
          bi(
            'মেসে যোগ দেওয়ার অনুমতি পাওয়া যায়নি। আমন্ত্রণ লিংকটি সক্রিয় আছে কি না যাচাই করুন বা কিছুক্ষণ পর আবার চেষ্টা করুন।',
            'Permission denied while joining the mess. Please verify the invite link is active or try again shortly.'
          )
        );
        return;
      }
      console.error('Join mess failed:', err);
      setActionError(
        bi(
          'মেসে যোগ দেওয়া যায়নি। লিংকটি সক্রিয় আছে কি না যাচাই করুন।',
          'Could not join the mess. Please verify the link is still active.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPendingRequest = async () => {
    if (!user || !invite || submitting) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await cancelMyJoinRequest(invite.messId, user.uid);
      await expirePerformanceShareOnDecision({
        messId: invite.messId,
        applicantUid: user.uid,
        decision: 'withdrawn',
      });
      setExistingRequest((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
      showToast(bi('অনুরোধ বাতিল করা হয়েছে এবং রিপোর্টের অনুমতি বন্ধ হয়েছে।', 'Request cancelled and report access expired.'));
    } catch {
      setActionError(bi('অনুরোধ বাতিল করা যায়নি।', 'Could not cancel request.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmClaim = async () => {
    if (!user || !claimPreview || submitting) return;
    setSubmitting(true);
    setActionError(null);

    try {
      if (activeMess && activeMess.id !== claimPreview.messId) {
        setActionError(getOneActiveMessBlockMessage(activeMess.name, lang));
        return;
      }
      const liveLock = await fetchUserActiveMessLock(user.uid).catch(() => ({
        activeMessId: null,
        activeMessName: null,
      }));
      if (liveLock.activeMessId && liveLock.activeMessId !== claimPreview.messId) {
        setActiveLock(liveLock);
        setActionError(
          getOneActiveMessBlockMessage(
            liveLock.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
            lang
          )
        );
        return;
      }

      // Re-verify claim code is still unused and unexpired right before claiming
      const freshClaim = await lookupClaimCode(claimPreview.code);
      if (!freshClaim || !isClaimCodeUsable(freshClaim)) {
        setClaimPreview(null);
        setLookupState('invalid');
        return;
      }

      const freshStatus = await getMyMembershipStatus(freshClaim.messId, user.uid);
      if (freshStatus !== 'none') {
        setMembershipStatus(freshStatus);
        return;
      }

      await claimOfflineMember({
        claim: freshClaim,
        uid: user.uid,
        userPhotoURL: profile?.photoURL || user.photoURL || undefined,
      });

      // Best-effort manager notification
      void fetchMessMembers(freshClaim.messId)
        .then((messMembers) => {
          const mgr = messMembers.find(
            (m) => m.role === 'manager' && m.status === 'active' && !m.isOffline && m.uid
          );
          if (mgr?.uid) {
            return notifyManagerMemberEvent({
              messId: freshClaim.messId,
              managerUid: mgr.uid,
              actorUid: user.uid,
              memberName: freshClaim.memberName,
              event: 'claimed',
            });
          }
          return undefined;
        })
        .catch(() => {});

      void appendAuditLog(freshClaim.messId, {
        actorUid: user.uid,
        actorName:
          profile?.name ||
          user.displayName ||
          freshClaim.memberName ||
          'সদস্য',
        actorRole: 'member',
        type: 'member',
        monthKey: null,
        memberId: user.uid,
        text: `${freshClaim.memberName}-এর অফলাইন হিসাব নিজের অ্যাকাউন্টে যুক্ত করেছেন`,
        before: 'অফলাইন',
        after: 'অ্যাপ অ্যাকাউন্ট যুক্ত',
      });

      await refreshMesses(freshClaim.messId);
      showToast(bi('আপনার হিসাব যুক্ত হয়েছে ✓', 'Your account is linked ✓'));
      navigate('/app', { replace: true });
    } catch (err) {
      if (isOneActiveMessError(err)) {
        setActionError(getOneActiveMessBlockMessage(err.activeMessName, lang));
        return;
      }
      if (isMessTimeoutError(err)) {
        setActionError(
          bi(
            'সার্ভার সাড়া দিতে দেরি করছে। হিসাব যুক্ত হয়েছে কি না দেখতে হোমে ফিরে যান বা কিছুক্ষণ পর আবার চেষ্টা করুন।',
            'The server is taking too long to respond. Return home to check if your record was linked, or try again shortly.'
          )
        );
        return;
      }
      const errCode = (err as { code?: string })?.code ?? '';
      const errMsg = err instanceof Error ? err.message : '';
      const isPermDenied =
        errCode === 'permission-denied' || errMsg.toLowerCase().includes('permission');
      if (isPermDenied && user && claimPreview) {
        const lockAfterFail = await fetchUserActiveMessLock(user.uid).catch(() => ({
          activeMessId: null,
          activeMessName: null,
        }));
        if (lockAfterFail.activeMessId && lockAfterFail.activeMessId !== claimPreview.messId) {
          setActiveLock(lockAfterFail);
          setActionError(
            getOneActiveMessBlockMessage(
              lockAfterFail.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
              lang
            )
          );
          return;
        }
      }
      console.error('Claim offline record failed:', err);
      const lowerClaimErr = errMsg.toLowerCase();
      if (isPermDenied) {
        setActionError(
          bi(
            'হিসাব যুক্ত করার অনুমতি পাওয়া যায়নি। কোডটির মেয়াদ শেষ হয়েছে কি না বা আগেই ব্যবহৃত হয়েছে কি না ম্যানেজারের সাথে যাচাই করুন।',
            'Permission denied while linking your record. Please confirm with the manager that the code is unexpired and unused.'
          )
        );
      } else if (lowerClaimErr.includes('not-found') || lowerClaimErr.includes('no document')) {
        setActionError(
          bi(
            'এই দাবির কোডটি বা অফলাইন সদস্যের তথ্য খুঁজে পাওয়া যায়নি। ম্যানেজারের কাছ থেকে নতুন কোড নিন।',
            'This claim code or offline member record could not be found. Ask the manager for a new code.'
          )
        );
      } else {
        setActionError(
          bi(
            'হিসাব যুক্ত করা যায়নি। কোডটি সক্রিয় আছে কি না যাচাই করুন।',
            'Could not link account. Please check if the code is still active.'
          )
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const codeComplete = digits.every((d) => d.length === 1);
  const isClaimMode = mode === 'manual' && manualTab === 'claim';

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Header */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-2xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          {mode === 'manual' ? (
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleBack}
                aria-label={t('common.back')}
                className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {isClaimMode
                  ? bi('অফলাইন হিসাব যুক্ত করুন', 'Link offline record')
                  : bi('আমন্ত্রণে যোগ দিন', 'Join via invite')}
              </h1>
            </div>
          ) : (
            <Link to={user ? '/app' : '/'} className="inline-flex">
              <BrandLogo size="sm" />
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1 flex items-start sm:items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md space-y-4">
          {mode === 'manual' && !messesLoading && activeMess ? (
            <ActiveMessBlockCard
              activeMess={activeMess}
              myMemberId={
                members.find((m) => m.uid === user?.uid && m.status === 'active')?.id ??
                user?.uid
              }
            />
          ) : (
            <>
          {/* Manual Screen Segmented Switch: Invite Code vs Claim Offline Record */}
          {mode === 'manual' && (
            <div
              role="tablist"
              className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft"
            >
              <button
                type="button"
                role="tab"
                aria-selected={manualTab === 'invite'}
                onClick={() => handleSwitchManualTab('invite')}
                className={`min-h-[44px] px-3 rounded-xl text-sm font-bold transition-colors cursor-pointer ${
                  manualTab === 'invite'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
                }`}
              >
                {bi('আমন্ত্রণ কোড', 'Invite code')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={manualTab === 'claim'}
                onClick={() => handleSwitchManualTab('claim')}
                className={`min-h-[44px] px-3 rounded-xl text-sm font-bold transition-colors cursor-pointer ${
                  manualTab === 'claim'
                    ? 'bg-[#F97316] text-white'
                    : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
                }`}
              >
                {bi('অফলাইন হিসাব যুক্ত করুন', 'Link offline record')}
              </button>
            </div>
          )}

          {/* Manual 6-Box Entry View */}
          {mode === 'manual' && lookupState === 'idle' && (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8">
              <h2 className="text-xl font-bold text-[#14201A]">
                {isClaimMode
                  ? bi('6 অক্ষরের দাবির কোড লিখুন', 'Enter 6-character claim code')
                  : bi('ম্যানেজারের 6 অক্ষরের আমন্ত্রণ কোড লিখুন', 'Enter manager 6-character invite code')}
              </h2>

              <form onSubmit={handleManualLookup} className="mt-6">
                <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="text"
                      autoCapitalize="characters"
                      autoComplete="off"
                      aria-label={bi(`কোডের অক্ষর ${index + 1}`, `Code character ${index + 1}`)}
                      maxLength={6}
                      value={digit}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(index, e)}
                      onPaste={handleDigitPaste}
                      className="w-full h-[54px] sm:h-[58px] rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-center text-xl sm:text-2xl font-bold uppercase tracking-wider text-[#14201A] focus:outline-none focus:bg-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                    />
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={!codeComplete}
                  className={`mt-6 w-full min-h-[48px] px-5 rounded-xl text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                    isClaimMode
                      ? 'bg-[#F97316] hover:bg-[#EA580C]'
                      : 'bg-[#0B5D3B] hover:bg-[#063D27]'
                  }`}
                >
                  {isClaimMode ? bi('হিসাব খুঁজুন', 'Find record') : bi('যোগ দিন', 'Join')}
                </button>
              </form>
            </div>
          )}

          {/* Loading Skeleton */}
          {lookupState === 'loading' && (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 animate-pulse space-y-4">
              <div className="h-5 w-32 bg-[#EAF4EE] rounded-lg" />
              <div className="h-8 w-56 bg-[#F7F8F5] rounded-xl" />
              <div className="h-12 w-full bg-[#EAF4EE] rounded-xl mt-4" />
            </div>
          )}

          {/* Invalid / Inactive Invite or Claim Code Error Screen */}
          {lookupState === 'invalid' && (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center flex flex-col items-center">
              <div className="w-14 h-14 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-5">
                <AlertCircle className="w-7 h-7" />
              </div>

              <h2 className="text-lg sm:text-xl font-bold text-[#14201A] leading-snug">
                {isClaimMode
                  ? bi(INVALID_CLAIM_MESSAGE_BN, INVALID_CLAIM_MESSAGE_EN)
                  : bi(INVALID_INVITE_MESSAGE_BN, INVALID_INVITE_MESSAGE_EN)}
              </h2>

              <div className="mt-6 w-full flex flex-col gap-2.5">
                {mode === 'manual' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDigits(['', '', '', '', '', '']);
                      setLookupState('idle');
                      setTimeout(() => inputRefs.current[0]?.focus(), 50);
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                  >
                    {bi('আবার কোড লিখুন', 'Enter code again')}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleBack}
                  className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
                >
                  {user ? bi('হোমে ফিরে যান', 'Back to home') : bi('মূল পাতায় যান', 'Go to home')}
                </button>
              </div>
            </div>
          )}

          {/* Valid Active Invite Found */}
          {lookupState === 'found' && invite && (
            <>
              {/* Logged Out Preview — Public-safe fields ONLY (NO phone / exact address / private data) */}
              {authReady && !user && (
                <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center">
                  <span className="inline-flex rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3.5 py-1 text-xs font-semibold">
                    {bi('মেস আমন্ত্রণ', 'Mess invite')}
                  </span>

                  <h2 className="mt-4 text-2xl sm:text-3xl font-bold text-[#14201A] break-words">
                    {invite.messName}
                  </h2>

                  <div className="mt-4 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-2 text-left text-sm text-[#5B6B62]">
                    {invite.area && (
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                        <span>{invite.area}</span>
                      </div>
                    )}
                    {invite.managerName && (
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                        <span>
                          {bi(`ম্যানেজার: ${invite.managerName}`, `Manager: ${invite.managerName}`)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 font-semibold text-[#14201A]">
                      <Users className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                      <span className="tabular-nums">
                        {bi(`সদস্য: ${invite.memberCount} জন`, `Members: ${invite.memberCount}`)}
                      </span>
                    </div>
                    {formatVacantSeatsLabel(invite.vacantSeats, lang) && (
                      <div className="flex items-center gap-2 font-semibold text-[#0B5D3B]">
                        <BedDouble className="w-4 h-4 text-[#F97316] shrink-0" />
                        <span className="tabular-nums">
                          {formatVacantSeatsLabel(invite.vacantSeats, lang)}
                        </span>
                      </div>
                    )}
                  </div>

                  {sourceSeatLabel && (
                    <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#FFF7ED] text-[#C2410C] px-3 py-1 text-xs font-semibold">
                      <BedDouble className="w-3.5 h-3.5" />
                      <span>{bi(`সিট: ${sourceSeatLabel}`, `Seat: ${sourceSeatLabel}`)}</span>
                    </p>
                  )}

                  <div className="mt-4">
                    <MessPerformanceCard
                      messId={invite.messId}
                      messName={invite.messName}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoToLoginForInvite}
                    className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                  >
                    {bi('যোগ দিতে লগইন করুন', 'Log in to join')}
                  </button>
                </div>
              )}

              {/* Logged In — Invite Confirmation / Already Member / Left Block */}
              {authReady && user && (
                <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7">
                  {checkingMember || messesLoading ? (
                    <div className="py-6 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
                    </div>
                  ) : membershipStatus === 'active' ? (
                    <div className="text-center flex flex-col items-center">
                      <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#15803D] flex items-center justify-center mb-4">
                        <CheckCircle2 className="w-7 h-7" />
                      </div>
                      <h2 className="text-2xl font-bold text-[#14201A] break-words">
                        {invite.messName}
                      </h2>
                      <p className="mt-2 text-base font-medium text-[#5B6B62]">
                        {bi('আপনি ইতিমধ্যে এই মেসের সদস্য।', 'You are already a member of this mess.')}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleOpenExistingMess(invite.messId)}
                        className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                      >
                        {bi('মেসে যান', 'Open mess')}
                      </button>
                    </div>
                  ) : membershipStatus === 'left' ? (
                    <div className="text-center flex flex-col items-center">
                      <div className="w-14 h-14 rounded-2xl bg-[#FFFBEB] text-[#D97706] flex items-center justify-center mb-4">
                        <AlertCircle className="w-7 h-7" />
                      </div>
                      <h2 className="text-xl font-bold text-[#14201A] break-words">
                        {invite.messName}
                      </h2>
                      <p className="mt-2 text-base font-medium text-[#5B6B62] leading-snug">
                        {bi(LEFT_REJOIN_MESSAGE_BN, LEFT_REJOIN_MESSAGE_EN)}
                      </p>
                      <button
                        type="button"
                        onClick={handleBack}
                        className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                      >
                        {bi('হোমে ফিরে যান', 'Back to home')}
                      </button>
                    </div>
                  ) : activeMess && activeMess.id !== invite.messId ? (
                    <ActiveMessBlockCard
                      activeMess={activeMess}
                      previewBadge={bi('মেস আমন্ত্রণ', 'Mess invite')}
                      previewName={invite.messName}
                      previewArea={invite.area || undefined}
                      previewMemberCount={invite.memberCount}
                      myMemberId={
                        members.find((m) => m.uid === user.uid && m.status === 'active')?.id ??
                        user.uid
                      }
                    />
                  ) : activeLock.activeMessId && activeLock.activeMessId !== invite.messId ? (
                    <div
                      role="alert"
                      className="text-center flex flex-col items-center"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center mb-4">
                        <AlertCircle className="w-7 h-7" />
                      </div>
                      <h2 className="text-xl font-bold text-[#14201A]">
                        {bi('একসাথে একটি মেসে থাকা যাবে', 'One active mess allowed')}
                      </h2>
                      <p className="mt-2 text-sm sm:text-base font-medium text-[#14201A] leading-relaxed">
                        {getOneActiveMessBlockMessage(
                          activeLock.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
                          lang
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenExistingMess(activeLock.activeMessId!)
                        }
                        className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                      >
                        {bi('বর্তমান মেসে যান', 'Go to current mess')}
                      </button>
                    </div>
                  ) : isBlockedByMess ? (
                    <div className="text-center flex flex-col items-center">
                      <div className="w-14 h-14 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-4">
                        <Ban className="w-7 h-7" />
                      </div>
                      <h2 className="text-xl font-bold text-[#14201A] break-words">
                        {invite.messName}
                      </h2>
                      <p className="mt-2 text-sm sm:text-base font-medium text-[#DC2626] leading-snug">
                        {bi(
                          'এই মেসে আপনার অ্যাকাউন্ট থেকে যোগদানের অনুরোধ ম্যানেজার ব্লক করেছেন।',
                          'The manager has blocked join requests from your account for this mess.'
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={handleBack}
                        className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                      >
                        {bi('হোমে ফিরে যান', 'Back to home')}
                      </button>
                    </div>
                  ) : existingRequest?.status === 'pending' ? (
                    <div className="text-center flex flex-col items-center">
                      <div className="w-14 h-14 rounded-2xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center mb-4">
                        <Clock className="w-7 h-7" />
                      </div>
                      <h2 className="text-xl font-bold text-[#14201A] break-words">
                        {invite.messName}
                      </h2>
                      <p className="mt-2 text-base font-semibold text-[#14201A] leading-snug">
                        {bi(
                          'অনুরোধ পাঠানো হয়েছে, ম্যানেজারের অনুমোদনের অপেক্ষায়',
                          'Request sent, waiting for manager approval'
                        )}
                      </p>
                      {existingRequest.sourceSeatLabel && (
                        <p className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#FFF7ED] text-[#C2410C] px-2.5 py-1 text-xs font-semibold">
                          <BedDouble className="w-3.5 h-3.5" />
                          <span>{bi(`সিট: ${existingRequest.sourceSeatLabel}`, `Seat: ${existingRequest.sourceSeatLabel}`)}</span>
                        </p>
                      )}
                      {actionError && (
                        <div
                          role="alert"
                          className="mt-4 w-full rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
                        >
                          {actionError}
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleCancelPendingRequest()}
                        className="mt-6 w-full min-h-[46px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#DC2626] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {bi('অনুরোধ বাতিল করুন', 'Cancel request')}
                      </button>
                      <button
                        type="button"
                        onClick={handleBack}
                        className="mt-2 w-full min-h-[44px] rounded-xl text-[#5B6B62] hover:text-[#14201A] text-sm font-semibold cursor-pointer"
                      >
                        {bi('হোমে ফিরে যান', 'Back to home')}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <span className="inline-flex rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-semibold">
                        {invite.approvalRequired !== false
                          ? bi('ম্যানেজারের আমন্ত্রণ', 'Manager invite')
                          : bi('মেসে যোগ দিন', 'Join mess')}
                      </span>

                      <h2 className="mt-3 text-2xl sm:text-3xl font-bold text-[#14201A] break-words">
                        {invite.messName}
                      </h2>

                      <div className="mt-3 space-y-2 text-sm sm:text-base text-[#5B6B62]">
                        {invite.area && (
                          <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                            <span>{invite.area}</span>
                          </div>
                        )}
                        {invite.managerName && (
                          <div className="flex items-center gap-2">
                            <User className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                            <span>
                              {bi(`ম্যানেজার: ${invite.managerName}`, `Manager: ${invite.managerName}`)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center gap-2 font-semibold text-[#14201A]">
                          <Users className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                          <span className="tabular-nums">
                            {bi(`সদস্য: ${invite.memberCount} জন`, `Members: ${invite.memberCount}`)}
                          </span>
                        </div>
                        {formatVacantSeatsLabel(invite.vacantSeats, lang) && (
                          <div className="flex items-center gap-2 font-semibold text-[#0B5D3B]">
                            <BedDouble className="w-4 h-4 text-[#F97316] shrink-0" />
                            <span className="tabular-nums">
                              {formatVacantSeatsLabel(invite.vacantSeats, lang)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="mt-4">
                        <MessPerformanceCard
                          messId={invite.messId}
                          messName={invite.messName}
                        />
                      </div>

                      {existingRequest?.status === 'rejected' && (
                        <div className="mt-4 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626] font-medium">
                          {bi(
                            'আপনার আগের অনুরোধ প্রত্যাখ্যান করা হয়েছে।',
                            'Your previous request was rejected.'
                          )}
                          {existingRequest.rejectReason ? ` — ${existingRequest.rejectReason}` : ''}
                        </div>
                      )}

                      {invite.approvalRequired !== false && (
                        <div className="mt-4 space-y-3">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[#0B5D3B]">
                            <ShieldCheck className="w-4 h-4 shrink-0" />
                            <span>
                              {bi(
                                'ম্যানেজার অনুমোদন করলে আপনি মেসে যুক্ত হবেন।',
                                'You will join once the manager approves your request.'
                              )}
                            </span>
                          </div>
                          {sourceSeatLabel && (
                            <p className="inline-flex items-center gap-1 rounded-lg bg-[#FFF7ED] text-[#C2410C] px-2.5 py-1 text-xs font-semibold">
                              <BedDouble className="w-3.5 h-3.5" />
                              <span>{bi(`সিট: ${sourceSeatLabel}`, `Seat: ${sourceSeatLabel}`)}</span>
                            </p>
                          )}
                          <textarea
                            value={requestNote}
                            onChange={(e) => setRequestNote(e.target.value)}
                            maxLength={JOIN_REQUEST_NOTE_MAX}
                            rows={2}
                            placeholder={bi(
                              'সংক্ষিপ্ত পরিচয় বা নোট (ঐচ্ছিক)',
                              'Short intro or note (optional)'
                            )}
                            className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2 text-sm focus:border-[#0B5D3B] focus:outline-none"
                          />

                          {/* Explicit Performance Report Consent Step (Prompt 53) */}
                          <label className="flex items-start gap-2.5 rounded-xl bg-[#EAF4EE]/75 border border-[#0B5D3B]/25 p-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={perfConsentChecked}
                              onChange={(e) => {
                                setPerfConsentChecked(e.target.checked);
                                if (e.target.checked) setActionError(null);
                              }}
                              className="mt-0.5 h-4 w-4 rounded border-[#0B5D3B] accent-[#0B5D3B] shrink-0"
                            />
                            <span className="text-xs leading-relaxed text-[#14201A]">
                              <span className="font-bold text-[#0B5D3B]">
                                {bi(
                                  'সম্মতি: manager আপনার performance report দেখতে পারবেন।',
                                  'Consent: the manager can view your performance report.'
                                )}
                              </span>{' '}
                              <span className="text-[#5B6B62]">
                                {bi(
                                  'অনুমোদন বা প্রত্যাখ্যানের পর এই অনুমতি স্বয়ংক্রিয়ভাবে বন্ধ হয়ে যাবে।',
                                  'Access expires automatically right after approve or reject.'
                                )}
                              </span>
                            </span>
                          </label>
                        </div>
                      )}

                      {actionError && (
                        <div
                          role="alert"
                          className="mt-4 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
                        >
                          {actionError}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={submitting || (invite.approvalRequired !== false && !perfConsentChecked)}
                        onClick={() => void handleConfirmJoin()}
                        className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
                        <span>
                          {invite.approvalRequired !== false
                            ? bi('আমন্ত্রণ গ্রহণ ও অনুমোদনের জন্য পাঠান', 'Accept invite for manager approval')
                            : bi('এই মেসে যোগ দিন', 'Join this mess')}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleBack}
                        className="mt-2.5 w-full min-h-[44px] rounded-xl text-[#5B6B62] hover:text-[#14201A] hover:bg-[#F7F8F5] text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {bi('বাতিল', 'Cancel')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Valid Claim Code Found (Manual Claim Tab) */}
          {lookupState === 'found' && claimPreview && authReady && user && (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7">
              {checkingMember || messesLoading ? (
                <div className="py-6 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
                </div>
              ) : membershipStatus !== 'none' ? (
                <div className="text-center flex flex-col items-center">
                  <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#15803D] flex items-center justify-center mb-4">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <h2 className="text-xl font-bold text-[#14201A] break-words">
                    {claimPreview.messName}
                  </h2>
                  <p className="mt-2 text-base font-medium text-[#5B6B62]">
                    {bi('আপনি ইতিমধ্যে এই মেসের সদস্য।', 'You are already a member of this mess.')}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      membershipStatus === 'active'
                        ? void handleOpenExistingMess(claimPreview.messId)
                        : handleBack()
                    }
                    className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                  >
                    {membershipStatus === 'active'
                      ? bi('মেসে যান', 'Open mess')
                      : bi('হোমে ফিরে যান', 'Back to home')}
                  </button>
                </div>
              ) : claimPreview.memberStatus === 'active' &&
                activeMess &&
                activeMess.id !== claimPreview.messId ? (
                <ActiveMessBlockCard
                  activeMess={activeMess}
                  previewBadge={bi('অফলাইন হিসাব', 'Offline record')}
                  previewName={`${claimPreview.memberName} — ${claimPreview.messName}`}
                  previewSubline={`${bi('যোগ:', 'Joined:')} ${formatDisplayDate(claimPreview.memberJoinDate, lang)}`}
                  myMemberId={
                    members.find((m) => m.uid === user.uid && m.status === 'active')?.id ??
                    user.uid
                  }
                />
              ) : claimPreview.memberStatus === 'active' &&
                activeLock.activeMessId &&
                activeLock.activeMessId !== claimPreview.messId ? (
                <div
                  role="alert"
                  className="text-center flex flex-col items-center"
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center mb-4">
                    <AlertCircle className="w-7 h-7" />
                  </div>
                  <h2 className="text-xl font-bold text-[#14201A]">
                    {bi('একসাথে একটি মেসে থাকা যাবে', 'One active mess allowed')}
                  </h2>
                  <p className="mt-2 text-sm sm:text-base font-medium text-[#14201A] leading-relaxed">
                    {getOneActiveMessBlockMessage(
                      activeLock.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
                      lang
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleOpenExistingMess(activeLock.activeMessId!)
                    }
                    className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
                  >
                    {bi('বর্তমান মেসে যান', 'Go to current mess')}
                  </button>
                </div>
              ) : (
                <div>
                  <div className="w-12 h-12 rounded-2xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center mb-4">
                    <KeyRound className="w-6 h-6" />
                  </div>

                  <h2 className="text-xl font-bold text-[#14201A] leading-snug">
                    {bi('এই হিসাবটি কি আপনার?', 'Is this record yours?')}
                  </h2>

                  <div className="mt-4 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-1">
                    <div className="text-lg font-bold text-[#14201A] break-words">
                      {claimPreview.memberName} — {claimPreview.messName}
                    </div>
                    <div className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                      {bi('যোগ:', 'Joined:')} {formatDisplayDate(claimPreview.memberJoinDate, lang)}
                    </div>
                  </div>

                  {actionError && (
                    <div
                      role="alert"
                      className="mt-4 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
                    >
                      {actionError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmClaim()}
                    className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-5 h-5 animate-spin" />}
                    <span>{bi('হ্যাঁ, এটি আমার হিসাব', 'Yes, this is my record')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setClaimPreview(null);
                      setDigits(['', '', '', '', '', '']);
                      setLookupState('idle');
                    }}
                    className="mt-2.5 w-full min-h-[44px] rounded-xl text-[#5B6B62] hover:text-[#14201A] hover:bg-[#F7F8F5] text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {bi('বাতিল', 'Cancel')}
                  </button>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
