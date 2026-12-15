import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Home, QrCode } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { bi } from '../lib/i18n';

interface OnboardingChoiceProps {
  displayName: string;
}

export const OnboardingChoice: React.FC<OnboardingChoiceProps> = ({ displayName }) => {
  const navigate = useNavigate();
  const { lang, t } = usePreferences();

  return (
    <section className="mx-auto max-w-[720px] py-2 sm:py-6">
      <div className="mb-7 sm:mb-9">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#14201A] tracking-tight">
          {t('onboarding.welcome', { name: displayName })}
        </h1>
        <p className="mt-1.5 text-base sm:text-lg text-[#5B6B62]">
          {t('onboarding.subtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* Choice 1: Create new mess (Manager) — Deep Green Gradient */}
        <button
          type="button"
          onClick={() => navigate('/app/create-mess')}
          className="group min-h-[112px] md:min-h-[176px] w-full rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-6 text-left shadow-soft flex flex-row md:flex-col items-center md:items-start justify-between gap-4 transition-transform active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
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
          className="group min-h-[112px] md:min-h-[176px] w-full rounded-2xl bg-white border-2 border-[#0B5D3B] text-[#14201A] p-6 text-left shadow-soft flex flex-row md:flex-col items-center md:items-start justify-between gap-4 hover:bg-[#EAF4EE]/45 transition-all active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2"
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
    </section>
  );
};
