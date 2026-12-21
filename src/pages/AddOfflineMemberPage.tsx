import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, ShieldAlert } from 'lucide-react';
import { OfflineScreen } from '../components/OfflineScreen';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { formatDisplayDate, getTodayDhakaYMD, isFutureDhakaDate, isValidYMD } from '../lib/dateUtils';
import { addOfflineMember, MEMBER_CONSTRAINTS } from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';

export const AddOfflineMemberPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    selectedMess,
    members,
    rooms,
    messesLoading,
    refreshMembers,
    patchLocalMess,
  } = useMess();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const todayYMD = getTodayDhakaYMD();

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [roomId, setRoomId] = useState('');
  const [bed, setBed] = useState('');
  const [joinDate, setJoinDate] = useState(todayYMD);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);

  if (!isOnline) {
    return <OfflineScreen />;
  }

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-40 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const messQuery = `?mess=${selectedMess.id}`;
  const isActiveManager =
    selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';

  if (!isActiveManager) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] px-4 py-12 flex items-center justify-center">
        <div className="max-w-md w-full rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-[#14201A]">
            {bi(
              'শুধু ম্যানেজার অফলাইন সদস্য যোগ করতে পারবেন।',
              'Only the manager can add offline members.'
            )}
          </h1>
          <button
            type="button"
            onClick={() => navigate(`/app/members${messQuery}`, { replace: true })}
            className="mt-6 w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
          >
            {bi('সদস্য তালিকায় ফিরুন', 'Back to members')}
          </button>
        </div>
      </div>
    );
  }

  const validateForm = (): string | null => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      return bi('সদস্যের নাম দিন।', 'Enter member name.');
    }
    if (!isValidYMD(joinDate)) {
      return bi('সঠিক যোগ দেওয়ার তারিখ দিন।', 'Enter a valid join date.');
    }
    if (isFutureDhakaDate(joinDate, todayYMD)) {
      return bi('যোগ দেওয়ার তারিখ ভবিষ্যতের হতে পারে না।', 'Join date cannot be in the future.');
    }
    return null;
  };

  const commitSave = async () => {
    if (saving) return;
    setDuplicateConfirmOpen(false);
    setSaving(true);
    setFormError(null);

    try {
      await addOfflineMember({
        messId: selectedMess.id,
        inviteCode: selectedMess.inviteCode,
        name: name.trim(),
        mobile: mobile.trim(),
        roomId: roomId || null,
        bed: bed.trim(),
        joinDate,
      });

      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: 'manager',
        type: 'member',
        monthKey: null,
        memberId: null,
        text: `${name.trim()}-কে অফলাইন সদস্য হিসেবে যোগ করেছেন (যোগ: ${formatDisplayDate(joinDate)})`,
        before: null,
        after: `যোগ ${formatDisplayDate(joinDate)}`,
      });

      patchLocalMess(selectedMess.id, {
        memberCount: selectedMess.memberCount + 1,
      });
      await refreshMembers(selectedMess.id);
      showToast(bi('সদস্য যোগ হয়েছে ✓', 'Member added ✓'));
      navigate(`/app/members${messQuery}`, { replace: true });
    } catch (err) {
      console.error('Add offline member failed:', err);
      setFormError(
        getSafeUiErrorMessage(
          err,
          bi('সদস্য যোগ করা যায়নি। আবার চেষ্টা করুন।', 'Could not add member. Please try again.'),
          lang
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setFormError(null);

    const normalizedName = name.trim().toLowerCase();
    const hasDuplicate = members.some(
      (m) => m.name.trim().toLowerCase() === normalizedName
    );
    if (hasDuplicate) {
      setDuplicateConfirmOpen(true);
      return;
    }

    void commitSave();
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-2xl mx-auto h-full px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/app/members${messQuery}`)}
            aria-label={t('common.back')}
            className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold text-[#14201A] truncate">
            {bi('অফলাইন সদস্য যোগ করুন', 'Add offline member')}
          </h1>
        </div>
      </header>

      <main className="flex-1 px-4 py-6 sm:py-10">
        <div className="max-w-lg mx-auto rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8">
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] font-medium flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="offline-member-name"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('নাম', 'Name')} <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="offline-member-name"
                type="text"
                required
                autoFocus
                maxLength={MEMBER_CONSTRAINTS.NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div>
              <label
                htmlFor="offline-member-mobile"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('মোবাইল নম্বর', 'Mobile number')}
              </label>
              <input
                id="offline-member-mobile"
                type="tel"
                inputMode="tel"
                maxLength={MEMBER_CONSTRAINTS.MOBILE_MAX}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                disabled={saving}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="offline-member-room"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('রুম', 'Room')}
                </label>
                <select
                  id="offline-member-room"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  disabled={saving}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                >
                  <option value="">{bi('রুম নেই', 'No room')}</option>
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="offline-member-bed"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('বেড', 'Bed')}
                </label>
                <input
                  id="offline-member-bed"
                  type="text"
                  maxLength={MEMBER_CONSTRAINTS.BED_MAX}
                  value={bed}
                  onChange={(e) => setBed(e.target.value)}
                  disabled={saving}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="offline-member-joindate"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('যোগ দেওয়ার তারিখ', 'Join date')}
              </label>
              <input
                id="offline-member-joindate"
                type="date"
                required
                max={todayYMD}
                value={joinDate}
                onChange={(e) => setJoinDate(e.target.value)}
                disabled={saving}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{bi('সদস্য যোগ করুন', 'Add member')}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => navigate(`/app/members${messQuery}`)}
                className="sm:w-32 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      </main>

      {/* Duplicate Name Warning Modal */}
      {duplicateConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug">
              {bi(
                'এই নামে একজন সদস্য ইতিমধ্যে আছেন। তবুও যোগ করবেন?',
                'A member with this name already exists. Add anyway?'
              )}
            </h2>

            <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitSave()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
              >
                {bi('যোগ করুন', 'Add')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setDuplicateConfirmOpen(false)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
