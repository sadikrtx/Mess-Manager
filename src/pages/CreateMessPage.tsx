import React, { useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { ActiveMessBlockCard } from '../components/ActiveMessBlockCard';
import { BrandLogo } from '../components/BrandLogo';
import { OfflineScreen } from '../components/OfflineScreen';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import {
  getOneActiveMessBlockMessage,
  isOneActiveMessError,
} from '../lib/membershipPeriodEngine';
import { fetchUserActiveMessLock } from '../lib/membershipPeriodService';
import { createMess, isMessTimeoutError, MESS_CONSTRAINTS } from '../lib/messService';

const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export const CreateMessPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    selectedMess,
    activeMess,
    members,
    messesLoading,
    messesError,
    refreshMesses,
    upsertLocalMess,
  } = useMess();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [messName, setMessName] = useState('');
  const [area, setArea] = useState('');
  const [monthStartDay, setMonthStartDay] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submittingRef = useRef(false);

  if (!isOnline) {
    return <OfflineScreen />;
  }

  if (!authReady) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5]">
        <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <BrandLogo size="sm" />
        </header>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const handleBack = () => {
    if (selectedMess) {
      navigate(`/app?mess=${selectedMess.id}`);
    } else {
      navigate('/app');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || submittingRef.current) return;

    setErrorMessage(null);
    const trimmedName = messName.trim();
    if (!trimmedName) {
      setErrorMessage(bi('মেসের নাম দিন।', 'Enter mess name.'));
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      if (activeMess) {
        setErrorMessage(getOneActiveMessBlockMessage(activeMess.name, lang));
        return;
      }
      const liveLock = await fetchUserActiveMessLock(user.uid).catch(() => ({
        activeMessId: null,
        activeMessName: null,
      }));
      if (liveLock.activeMessId) {
        setErrorMessage(
          getOneActiveMessBlockMessage(
            liveLock.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
            lang
          )
        );
        void refreshMesses(liveLock.activeMessId);
        return;
      }

      const displayName =
        profile?.name ||
        user.displayName ||
        user.email?.split('@')[0] ||
        bi('ব্যবহারকারী', 'User');
      const created = await createMess({
        uid: user.uid,
        userName: displayName,
        userPhotoURL: profile?.photoURL || user.photoURL || undefined,
        messName: trimmedName,
        area: area.trim(),
        monthStartDay,
      });

      upsertLocalMess(created);
      void refreshMesses(created.id);
      showToast(bi('মেস তৈরি হয়েছে ✓', 'Mess created ✓'));
      navigate(`/app?mess=${created.id}`, { replace: true });
    } catch (err) {
      if (isOneActiveMessError(err)) {
        setErrorMessage(getOneActiveMessBlockMessage(err.activeMessName, lang));
        void refreshMesses(err.activeMessId);
        return;
      }
      if (isMessTimeoutError(err)) {
        setErrorMessage(
          bi(
            'সার্ভার সাড়া দিতে দেরি করছে। মেসটি তৈরি হয়েছে কি না দেখতে হোমে ফিরে যান বা কিছুক্ষণ পর আবার চেষ্টা করুন।',
            'The server is taking too long to respond. Return home to check if the mess was created, or try again shortly.'
          )
        );
        return;
      }
      const errCode = (err as { code?: string })?.code ?? '';
      const errMsg = err instanceof Error ? err.message : '';
      if (errCode === 'permission-denied' || errMsg.toLowerCase().includes('permission')) {
        const lockAfterFail = await fetchUserActiveMessLock(user.uid).catch(() => ({
          activeMessId: null,
          activeMessName: null,
        }));
        if (lockAfterFail.activeMessId) {
          setErrorMessage(
            getOneActiveMessBlockMessage(
              lockAfterFail.activeMessName ?? bi('বর্তমান মেস', 'current mess'),
              lang
            )
          );
          void refreshMesses(lockAfterFail.activeMessId);
          return;
        }
      }
      console.error('Create mess failed:', err);
      setErrorMessage(
        getSafeUiErrorMessage(
          err,
          bi(
            'মেস তৈরি করা যায়নি। আবার চেষ্টা করুন।',
            'Could not create mess. Please try again.'
          ),
          lang
        )
      );
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-2xl mx-auto h-full px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('common.back')}
            className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold text-[#14201A] truncate">
            {bi('নতুন মেস তৈরি করুন', 'Create new mess')}
          </h1>
        </div>
      </header>

      <main className="flex-1 px-4 py-6 sm:py-10">
        <div className="max-w-lg mx-auto">
          {messesLoading && !activeMess ? (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            </div>
          ) : activeMess ? (
            <ActiveMessBlockCard
              activeMess={activeMess}
              myMemberId={
                members.find((m) => m.uid === user.uid && m.status === 'active')?.id ?? user.uid
              }
            />
          ) : messesError ? (
            <div
              role="alert"
              className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 text-center flex flex-col items-center"
            >
              <AlertCircle className="w-8 h-8 text-[#DC2626] mb-3" />
              <p className="text-sm font-medium text-[#14201A]">{messesError}</p>
              <button
                type="button"
                onClick={() => void refreshMesses()}
                className="mt-4 min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {bi('আবার চেষ্টা করুন', 'Try again')}
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-8">
              {errorMessage && (
                <div
                  role="alert"
                  className="mb-5 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] flex items-start gap-2.5"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p className="font-medium">{errorMessage}</p>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {/* 1. মেসের নাম */}
            <div>
              <label
                htmlFor="mess-name"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('মেসের নাম', 'Mess name')}
              </label>
              <input
                id="mess-name"
                type="text"
                required
                maxLength={MESS_CONSTRAINTS.NAME_MAX}
                placeholder={bi('শান্তি নিবাস', 'Shanti Nibash')}
                value={messName}
                onChange={(e) => setMessName(e.target.value)}
                disabled={busy}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] placeholder:text-[#5B6B62]/60 text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 disabled:opacity-60"
              />
            </div>

            {/* 2. এলাকা / ঠিকানা */}
            <div>
              <label
                htmlFor="mess-area"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('এলাকা / ঠিকানা', 'Area / address')}
              </label>
              <input
                id="mess-area"
                type="text"
                maxLength={MESS_CONSTRAINTS.AREA_MAX}
                placeholder={bi('গাজীপুর চৌরাস্তা', 'Gazipur Chowrasta')}
                value={area}
                onChange={(e) => setArea(e.target.value)}
                disabled={busy}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] placeholder:text-[#5B6B62]/60 text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 disabled:opacity-60"
              />
            </div>

            {/* 3. মাস শুরুর তারিখ (1-28 chips) */}
            <div>
              <span className="block text-sm font-semibold text-[#14201A] mb-2">
                {bi('মাস শুরুর তারিখ', 'Month start day')}
              </span>
              <div
                role="radiogroup"
                aria-label={bi('মাস শুরুর তারিখ', 'Month start day')}
                className="flex sm:flex-wrap gap-2 overflow-x-auto pb-2 sm:pb-0 -mx-1 px-1"
              >
                {MONTH_DAYS.map((day) => {
                  const selected = monthStartDay === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={busy}
                      onClick={() => setMonthStartDay(day)}
                      className={`min-w-[44px] h-[44px] px-3 rounded-xl text-sm font-bold tabular-nums shrink-0 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0B5D3B] text-white shadow-sm'
                          : 'bg-[#F7F8F5] text-[#14201A] border border-[#E3E9E4] hover:border-[#0B5D3B]/50'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Submit Button */}
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {busy && <Loader2 className="w-5 h-5 animate-spin" />}
              <span>{bi('মেস তৈরি করুন', 'Create mess')}</span>
            </button>
              </form>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
