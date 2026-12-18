import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Compass, History, Home, QrCode } from 'lucide-react';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { bi } from '../lib/i18n';

interface OnboardingChoiceProps {
  displayName: string;
}

export const OnboardingChoice: React.FC<OnboardingChoiceProps> = ({ displayName }) => {
  const navigate = useNavigate();
  const { lang, t } = usePreferences();
  const { archivedMesses, membershipPeriods } = useMess();

  const hasPastArchive =
    archivedMesses.length > 0 || membershipPeriods.some((p) => p.status === 'left');

  return (
    <section className="mx-auto max-w-[720px] py-2 sm:py-6 space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#14201A] tracking-tight">
          {t('onboarding.welcome', { name: displayName })}
        </h1>
        <p className="mt-1.5 text-base sm:text-lg text-[#5B6B62]">
          {t('onboarding.subtitle')}
        </p>
      </div>

      {/* Featured Mess Feed Card (Primary discovery surface for non-members & left users) */}
      <button
        type="button"
        onClick={() => navigate('/app/feed')}
        className="group w-full rounded-2xl bg-gradient-to-r from-[#0B5D3B] via-[#084D30] to-[#063D27] text-white p-5 sm:p-6 text-left shadow-soft flex items-center justify-between gap-4 transition-transform active:scale-[0.995] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
      >
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <Compass className="w-6 h-6 text-[#FDBA74]" strokeWidth={2.1} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg sm:text-xl font-bold leading-snug">
                {bi(lang, 'মেস ফিড দেখুন', 'Explore Mess Feed')}
              </span>
              <span className="rounded-md bg-[#F97316] px-2 py-0.5 text-[11px] font-bold text-white">
                {bi(lang, 'নতুন', 'Feed')}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-white/85">
              {bi(
                lang,
                'এলাকা ও ভাড়া অনুযায়ী খালি সিট/রুম খুঁজুন অথবা "সিট খুঁজছি" পোস্ট দিন',
                'Browse vacant seats/rooms by area & rent or post a seat request'
              )}
            </p>
          </div>
        </div>
        <ArrowRight className="w-5 h-5 text-white/90 shrink-0 transition-transform group-hover:translate-x-0.5" />
      </button>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* Choice 1: Create new mess (Manager) — Deep Green Gradient */}
        <button
          type="button"
          onClick={() => navigate('/app/create-mess')}
          className="group min-h-[112px] md:min-h-[168px] w-full rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-6 text-left shadow-soft flex flex-row md:flex-col items-center md:items-start justify-between gap-4 transition-transform active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
        >
          <div className="flex md:flex-col items-center md:items-start gap-4 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Home className="w-6 h-6 text-white" strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <span className="block text-lg sm:text-xl font-bold leading-snug">
                {t('onboarding.createTitle')}
              </span>
              <span className="mt-1 inline-block text-xs font-semibold text-white/80">
                {bi(lang, 'ম্যানেজার হিসেবে', 'As manager')}
              </span>
            </div>
          </div>

          <ArrowRight className="w-5 h-5 text-white/85 shrink-0 transition-transform group-hover:translate-x-0.5 md:self-end" />
        </button>

        {/* Choice 2: Join via invite (Member) — White card with green border */}
        <button
          type="button"
          onClick={() => navigate('/app/join')}
          className="group min-h-[112px] md:min-h-[168px] w-full rounded-2xl bg-white border-2 border-[#0B5D3B] text-[#14201A] p-6 text-left shadow-soft flex flex-row md:flex-col items-center md:items-start justify-between gap-4 hover:bg-[#EAF4EE]/45 transition-all active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
        >
          <div className="flex md:flex-col items-center md:items-start gap-4 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <QrCode className="w-6 h-6" strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <span className="block text-lg sm:text-xl font-bold leading-snug text-[#14201A]">
                {t('onboarding.joinTitle')}
              </span>
              <span className="mt-1 inline-block text-xs font-semibold text-[#0B5D3B]">
                {bi(lang, 'সদস্য হিসেবে', 'As member')}
              </span>
            </div>
          </div>

          <ArrowRight className="w-5 h-5 text-[#0B5D3B] shrink-0 transition-transform group-hover:translate-x-0.5 md:self-end" />
        </button>
      </div>

      {hasPastArchive && (
        <button
          type="button"
          onClick={() => navigate('/app/my-history')}
          className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 p-4 text-left shadow-soft flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-bold text-[#14201A]">
                {bi(lang, 'আমার ইতিহাস ও পূর্বের মেস আর্কাইভ', 'My History & Past Mess Archive')}
              </span>
              <span className="block text-xs text-[#5B6B62]">
                {bi(lang, 'আগের মেসের হিসাব ও মেয়াদ দেখুন (read-only)', 'View past mess ledgers & periods (read-only)')}
              </span>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
        </button>
      )}
    </section>
  );
};
