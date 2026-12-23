import React, { useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BedDouble,
  ChevronRight,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Trash2,
  UserX,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getMemberDetailPath } from '../lib/cleanUrl';
import { bi } from '../lib/i18n';
import {
  createRoom,
  deleteRoom,
  ROOM_CONSTRAINTS,
  updateRoom,
  type MessMember,
  type MessRoom,
} from '../lib/messService';

const MiniAvatar: React.FC<{ member: MessMember }> = ({ member }) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = member.name.trim().slice(0, 1).toUpperCase() || 'স';

  if (member.photoURL && !imgErr) {
    return (
      <img
        src={member.photoURL}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className="w-8 h-8 rounded-full object-cover border border-[#E3E9E4] shrink-0"
      />
    );
  }

  return (
    <span className="w-8 h-8 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-xs flex items-center justify-center shrink-0">
      {initial}
    </span>
  );
};

export const RoomsPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const {
    selectedMess,
    members,
    rooms,
    messesLoading,
    roomsLoading,
    refreshRooms,
    refreshMembers,
  } = useMess();
  const { showToast } = useToast();
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  // Add / Edit modal state
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingRoom, setEditingRoom] = useState<MessRoom | null>(null);
  const [roomName, setRoomName] = useState('');
  const [bedCount, setBedCount] = useState<number>(3);
  const [savingRoom, setSavingRoom] = useState(false);
  const [roomFormError, setRoomFormError] = useState<string | null>(null);

  // Delete confirmation state
  const [deletingRoom, setDeletingRoom] = useState<MessRoom | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const roomIdsSet = useMemo(() => new Set(rooms.map((r) => r.id)), [rooms]);

  const activeByRoomId = useMemo(() => {
    const map = new Map<string, MessMember[]>();
    for (const m of activeMembers) {
      if (m.roomId && roomIdsSet.has(m.roomId)) {
        const list = map.get(m.roomId) ?? [];
        list.push(m);
        map.set(m.roomId, list);
      }
    }
    return map;
  }, [activeMembers, roomIdsSet]);

  const unassignedActiveMembers = useMemo(
    () => activeMembers.filter((m) => !m.roomId || !roomIdsSet.has(m.roomId)),
    [activeMembers, roomIdsSet]
  );


  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-24 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
          <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
        </main>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const isActiveManager =
    selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';
  const messQuery = '';

  const openAddModal = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'));
      return;
    }
    setEditingRoom(null);
    setRoomName('');
    setBedCount(3);
    setRoomFormError(null);
    setModalMode('add');
  };

  const openEditModal = (room: MessRoom) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'));
      return;
    }
    setEditingRoom(room);
    setRoomName(room.name);
    setBedCount(room.bedCount);
    setRoomFormError(null);
    setModalMode('edit');
  };

  const closeRoomModal = () => {
    if (savingRoom) return;
    setModalMode(null);
    setEditingRoom(null);
    setRoomFormError(null);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRoom) return;
    if (!isOnline) {
      setRoomFormError(t('common.offlineDisabled'));
      return;
    }

    const trimmed = roomName.trim();
    if (!trimmed) {
      setRoomFormError(bi(lang, 'রুমের নাম দিন।', 'Enter a room name.'));
      return;
    }

    setSavingRoom(true);
    setRoomFormError(null);
    try {
      if (modalMode === 'add') {
        await createRoom({
          messId: selectedMess.id,
          name: trimmed,
          bedCount,
        });
        await refreshRooms(selectedMess.id);
        setModalMode(null);
        showToast(bi(lang, 'রুম যোগ হয়েছে ✓', 'Room added ✓'));
      } else if (modalMode === 'edit' && editingRoom) {
        await updateRoom({
          messId: selectedMess.id,
          roomId: editingRoom.id,
          name: trimmed,
          bedCount,
        });
        await refreshRooms(selectedMess.id);
        setModalMode(null);
        setEditingRoom(null);
        showToast(t('common.saved'));
      }
    } catch (err) {
      console.error('Save room failed:', err);
      setRoomFormError(
        bi(lang, 'সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save. Please try again.')
      );
    } finally {
      setSavingRoom(false);
    }
  };

  const handleConfirmDeleteRoom = async () => {
    if (!deletingRoom || deleting) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'));
      return;
    }
    setDeleting(true);
    try {
      // Clear roomId on ALL members (active or left) referencing this room
      const assigned = members.filter((m) => m.roomId === deletingRoom.id);
      await deleteRoom({
        messId: selectedMess.id,
        roomId: deletingRoom.id,
        assignedMembers: assigned,
      });
      await Promise.all([
        refreshRooms(selectedMess.id),
        refreshMembers(selectedMess.id),
      ]);
      setDeletingRoom(null);
      showToast(bi(lang, 'রুম মুছে ফেলা হয়েছে', 'Room deleted'));
    } catch (err) {
      console.error('Delete room failed:', err);
      showToast(
        bi(lang, 'রুম মুছে ফেলা যায়নি। আবার চেষ্টা করুন।', 'Could not delete room. Try again.')
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header (Full bar on mobile; compact action bar only on desktop) */}
      <header
        className={`${isActiveManager && rooms.length > 0 ? 'block' : 'lg:hidden'} sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]`}
      >
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 xl:px-8 lg:pt-5 lg:pb-1 flex items-center justify-between lg:justify-end gap-3">
          <div className="lg:hidden flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/more${messQuery}`)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {t('more.rooms')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          {isActiveManager && rooms.length > 0 && (
            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={openAddModal}
              className="min-h-[42px] px-3.5 sm:px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{bi(lang, 'রুম যোগ করুন', 'Add room')}</span>
            </button>
          )}
        </div>
      </header>
      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-6">
        {roomsLoading && rooms.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
            <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
            <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
          </div>
        ) : rooms.length === 0 ? (
          /* Honest Empty State */
          <section className="max-w-md mx-auto mt-6 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mb-4">
              <BedDouble className="w-7 h-7" />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#14201A]">
              {bi(lang, 'এখনো কোনো রুম যোগ করা হয়নি।', 'No rooms added yet.')}
            </h2>
            {isActiveManager && (
              <button
                type="button"
                disabled={!isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                onClick={openAddModal}
                className="mt-6 w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                <span>{bi(lang, 'প্রথম রুম যোগ করুন', 'Add first room')}</span>
              </button>
            )}
          </section>
        ) : (
          <>
            {/* Room Cards Grid */}
            <section
              aria-label={bi(lang, 'রুমের তালিকা', 'Room list')}
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              {rooms.map((room) => {
                const occupants = activeByRoomId.get(room.id) ?? [];
                const isOverFull = occupants.length > room.bedCount;
                const isFull = occupants.length === room.bedCount;

                return (
                  <article
                    key={room.id}
                    className={`rounded-2xl bg-white border shadow-soft overflow-hidden flex flex-col ${
                      isOverFull ? 'border-[#DC2626]/40' : 'border-[#E3E9E4]'
                    }`}
                  >
                    {/* Card Top Band */}
                    <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-lg font-bold text-[#14201A] break-words">
                          {room.name}
                        </h2>
                        <div className="mt-0.5 text-xs sm:text-sm font-medium text-[#5B6B62] tabular-nums">
                          {bi(lang, `বেড: ${room.bedCount}টি`, `Beds: ${room.bedCount}`)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                            isOverFull
                              ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/25'
                              : isFull
                                ? 'bg-[#FFF7ED] text-[#F97316] border border-[#F97316]/30'
                                : 'bg-[#EAF4EE] text-[#0B5D3B]'
                          }`}
                        >
                          {occupants.length}/{room.bedCount}
                        </span>

                        {isActiveManager && (
                          <>
                            <button
                              type="button"
                              disabled={!isOnline}
                              title={!isOnline ? t('common.offlineDisabled') : undefined}
                              aria-label={bi(lang, `${room.name} বদলান`, `Edit ${room.name}`)}
                              onClick={() => openEditModal(room)}
                              className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#0B5D3B] flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={!isOnline}
                              title={!isOnline ? t('common.offlineDisabled') : undefined}
                              aria-label={bi(lang, `${room.name} মুছুন`, `Delete ${room.name}`)}
                              onClick={() => {
                                if (!isOnline) {
                                  showToast(t('common.offlineDisabled'));
                                  return;
                                }
                                setDeletingRoom(room);
                              }}
                              className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#FEF2F2] hover:text-[#DC2626] flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Over-Full Warning Banner */}
                    {isOverFull && (
                      <div className="px-5 py-2 bg-[#FEF2F2] border-b border-[#DC2626]/15 text-xs font-semibold text-[#DC2626] flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{bi(lang, 'বেডের চেয়ে বেশি সদস্য', 'More members than beds')}</span>
                      </div>
                    )}

                    {/* Occupants */}
                    <div className="p-4 flex-1">
                      {occupants.length === 0 ? (
                        <div className="py-3 text-sm font-medium text-[#5B6B62]">
                          {bi(lang, 'কেউ নেই', 'No occupants')}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {occupants.map((member) => (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() =>
                                navigate(getMemberDetailPath(member, members))
                              }
                              className="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <MiniAvatar member={member} />
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold text-[#14201A] truncate">
                                    {member.name}
                                  </span>
                                  {member.bed && (
                                    <span className="block text-xs text-[#5B6B62] truncate">
                                      {member.bed}
                                    </span>
                                  )}
                                </span>
                              </span>
                              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>

            {/* Unassigned Active Members ("রুম নেই") */}
            {unassignedActiveMembers.length > 0 && (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <UserX className="w-5 h-5 text-[#5B6B62]" />
                    <h2 className="text-base font-bold text-[#14201A]">
                      {bi(lang, 'রুম নেই', 'Unassigned')}
                    </h2>
                  </div>
                  <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                    {bi(
                      lang,
                      `${unassignedActiveMembers.length} জন`,
                      `${unassignedActiveMembers.length} members`
                    )}
                  </span>
                </div>

                <div className="divide-y divide-[#E3E9E4]">
                  {unassignedActiveMembers.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => navigate(getMemberDetailPath(member, members))}
                      className="w-full min-h-[56px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <MiniAvatar member={member} />
                        <span className="text-sm sm:text-base font-semibold text-[#14201A] truncate">
                          {member.name}
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {/* Add / Edit Room Modal */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
        >
          <form
            onSubmit={handleSaveRoom}
            noValidate
            className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-5"
          >
            <h2 className="text-lg font-bold text-[#14201A]">
              {modalMode === 'add'
                ? bi(lang, 'রুম যোগ করুন', 'Add room')
                : bi(lang, 'রুমের তথ্য বদলান', 'Edit room')}
            </h2>

            {roomFormError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{roomFormError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="room-name-input"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi(lang, 'নাম', 'Name')} <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="room-name-input"
                type="text"
                required
                autoFocus
                maxLength={ROOM_CONSTRAINTS.NAME_MAX}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                disabled={savingRoom}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div>
              <span className="block text-sm font-semibold text-[#14201A] mb-1.5">
                {bi(lang, 'বেড সংখ্যা', 'Number of beds')}
              </span>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] p-1.5">
                <button
                  type="button"
                  aria-label={bi(lang, 'বেড কমান', 'Decrease beds')}
                  disabled={savingRoom || bedCount <= ROOM_CONSTRAINTS.BED_COUNT_MIN}
                  onClick={() =>
                    setBedCount((prev) =>
                      Math.max(ROOM_CONSTRAINTS.BED_COUNT_MIN, prev - 1)
                    )
                  }
                  className="w-11 h-11 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Minus className="w-5 h-5" />
                </button>
                <span className="text-xl font-bold text-[#14201A] tabular-nums">
                  {bedCount}
                </span>
                <button
                  type="button"
                  aria-label={bi(lang, 'বেড বাড়ান', 'Increase beds')}
                  disabled={savingRoom || bedCount >= ROOM_CONSTRAINTS.BED_COUNT_MAX}
                  onClick={() =>
                    setBedCount((prev) =>
                      Math.min(ROOM_CONSTRAINTS.BED_COUNT_MAX, prev + 1)
                    )
                  }
                  className="w-11 h-11 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingRoom || !isOnline}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {savingRoom && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {modalMode === 'add'
                    ? bi(lang, 'রুম যোগ করুন', 'Add room')
                    : t('common.save')}
                </span>
              </button>
              <button
                type="button"
                disabled={savingRoom}
                onClick={closeRoomModal}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Room Confirmation Modal */}
      {deletingRoom && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-5">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug">
              {bi(
                lang,
                "রুম মুছে ফেললে সদস্যরা 'রুম নেই' হয়ে যাবেন। ঠিক আছে?",
                'Deleting this room will move its occupants to Unassigned. Continue?'
              )}
            </h2>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={deleting || !isOnline}
                onClick={() => void handleConfirmDeleteRoom()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi(lang, 'মুছে ফেলুন', 'Delete')}</span>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeletingRoom(null)}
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
