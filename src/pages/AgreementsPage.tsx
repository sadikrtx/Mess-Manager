import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileText, Loader2, ShieldCheck, Users } from 'lucide-react';
import { DigitalAgreementCard } from '../components/DigitalAgreementCard';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';

export const AgreementsPage: React.FC = () => {
  const { user } = useAuth();
  const { selectedMess, members, rooms, messesLoading, membersLoading } = useMess();
  const { bi } = usePreferences();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const messQuery = '';
  const isManager = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && selectedMess.myRole === 'manager'
  );

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const memberIdFromParam = searchParams.get('member') || '';
  const [selectedMemberId, setSelectedMemberId] = useState<string>(memberIdFromParam);

  useEffect(() => {
    if (!isManager) {
      if (myMember) setSelectedMemberId(myMember.id);
      return;
    }
    if (memberIdFromParam && activeMembers.some((m) => m.id === memberIdFromParam)) {
      setSelectedMemberId(memberIdFromParam);
      return;
    }
    if (selectedMemberId && activeMembers.some((m) => m.id === selectedMemberId)) {
      return;
    }
    const fallback = myMember?.id || activeMembers[0]?.id || '';
    setSelectedMemberId(fallback);
  }, [isManager, memberIdFromParam, activeMembers, myMember, selectedMemberId]);

  const targetMember = useMemo(() => {
    if (!isManager) return myMember;
    return (
      activeMembers.find((m) => m.id === selectedMemberId) ||
      members.find((m) => m.id === selectedMemberId) ||
      myMember ||
      activeMembers[0] ||
      null
    );
  }, [isManager, myMember, activeMembers, members, selectedMemberId]);

  const handleSelectMember = (memberId: string) => {
    setSelectedMemberId(memberId);
    const next = new URLSearchParams(searchParams);
    next.set('member', memberId);
    if (selectedMess) next.set('mess', selectedMess.id);
    setSearchParams(next, { replace: true });
  };

  if (messesLoading || (selectedMess && membersLoading && members.length === 0)) {
    return (
      <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1612] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-[#0B5D3B] dark:text-[#6EE7B7]">
          <Loader2 className="w-7 h-7 animate-spin" />
          <p className="text-sm font-medium">
            {bi('চুক্তিপত্র লোড হচ্ছে...', 'Loading agreements...')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1612] pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))]">
      <OfflineBanner />

      <header className="sticky top-[var(--env-bar-height)] lg:static z-20 bg-white/95 lg:bg-transparent dark:bg-[#131F19]/95 lg:dark:bg-transparent backdrop-blur lg:backdrop-blur-none border-b lg:border-b-0 border-[#E3E9E4] dark:border-[#24372D]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 h-14 sm:h-16 lg:h-auto lg:pt-4 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/more${messQuery}`)}
              aria-label={bi('ফিরে যান', 'Go back')}
              className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#EAF4EE] dark:hover:bg-[#1D3027] text-[#14201A] dark:text-[#F0F5F2] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[16px] sm:text-[18px] font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate">
                {bi('ডিজিটাল চুক্তিপত্র', 'Digital Agreements')}
              </h1>
              {selectedMess && (
                <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                  {selectedMess.name}
                </p>
              )}
            </div>
          </div>

          <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] dark:bg-[#173025] px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{bi('উভয়পক্ষ যাচাইকৃত', 'Both-party verified')}</span>
          </span>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 pt-4 sm:pt-5 space-y-4">
        {!selectedMess ? (
          <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#F0F5F2]">
              {bi('কোনো সক্রিয় মেস নির্বাচিত নেই', 'No active mess selected')}
            </h2>
            <p className="text-sm text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'ডিজিটাল চুক্তিপত্র দেখতে একটি সক্রিয় মেসে যোগ দিন।',
                'Join or select an active mess to view digital agreements.'
              )}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/more')}
              className="min-h-[42px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold cursor-pointer"
            >
              {bi('আরও পাতায় ফিরুন', 'Back to More')}
            </button>
          </section>
        ) : (
          <>
            {/* Intro privacy note */}
            <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                  {isManager
                    ? bi('সদস্যদের ভাড়া ও নিয়মের চুক্তিপত্র পরিচালনা করুন', 'Manage member rent & rules agreements')
                    : bi('আপনার মেস চুক্তিপত্র', 'Your mess agreement')}
                </h2>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
                  {bi(
                    'মাসিক ভাড়া, অগ্রিম, মিল সিস্টেম ও নোটিশ পিরিয়ডের লিখিত শর্তাবলি শুধু সংশ্লিষ্ট সদস্য ও ম্যানেজার দেখতে পারবেন।',
                    'Monthly rent, advance deposit, meal system, and notice terms are private to the specific member and mess manager.'
                  )}
                </p>
              </div>
            </section>

            {/* Manager member picker */}
            {isManager && activeMembers.length > 0 && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#45564D] dark:text-[#A3B8AD]">
                    <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bi('সদস্য নির্বাচন করুন', 'Select member')}</span>
                  </div>
                  <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#8DA297] tabular-nums">
                    {bi(`${activeMembers.length} জন`, `${activeMembers.length} members`)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {activeMembers.map((m) => {
                    const active = targetMember?.id === m.id;
                    const room = m.roomId ? rooms.find((r) => r.id === m.roomId) : null;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectMember(m.id)}
                        className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-[#EAF4EE] dark:bg-[#173025] border-[#0B5D3B] text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#EDF4F0] hover:border-[#0B5D3B]/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold truncate">{m.name}</div>
                          <div className="text-[11px] opacity-75 truncate">
                            {m.role === 'manager'
                              ? bi('ম্যানেজার', 'Manager')
                              : m.isHelper
                                ? bi('সহকারী', 'Helper')
                                : bi('সদস্য', 'Member')}
                            {room ? ` • ${room.name}` : ''}
                          </div>
                        </div>
                        {active && (
                          <span className="w-2 h-2 rounded-full bg-[#0B5D3B] dark:bg-[#6EE7B7] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Agreement Card */}
            {targetMember ? (
              <DigitalAgreementCard
                mess={selectedMess}
                member={targetMember}
                rooms={rooms}
              />
            ) : (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-8 text-center space-y-2">
                <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                  {bi('চুক্তিপত্রের জন্য সদস্য পাওয়া যায়নি', 'No member record found for agreements')}
                </p>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'আপনার মেসের সদস্য তালিকা আপডেট হলে এখানে চুক্তিপত্র দেখাবে।',
                    'Your agreement will appear here once your member record is available.'
                  )}
                </p>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
