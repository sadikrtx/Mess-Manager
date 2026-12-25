import React, { useEffect } from 'react';
import { usePreferences } from '../contexts/PreferencesContext';
import { ENV_BAR_HEIGHT_PX, formatDocumentTitle, IS_TEST_ENV } from '../lib/env';

interface EnvironmentBannerProps {
  pageTitle?: string;
}

export const EnvironmentBanner: React.FC<EnvironmentBannerProps> = ({
  pageTitle = 'মেস ফ্যামিলি (MessFamily) — মেসের হিসাব, ঝামেলা শেষ।',
}) => {
  const { lang } = usePreferences();

  useEffect(() => {
    document.documentElement.style.setProperty('--env-bar-height', `${ENV_BAR_HEIGHT_PX}px`);
    document.title = formatDocumentTitle(pageTitle);
    if (IS_TEST_ENV) {
      let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.setAttribute('name', 'robots');
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.setAttribute('content', 'noindex, nofollow');
    }
  }, [pageTitle]);

  if (!IS_TEST_ENV) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="env-test-bar fixed top-0 left-0 right-0 z-[60] h-[32px] bg-[#F59E0B] text-[#14201A] flex items-center justify-center px-3 py-0.5 text-xs font-semibold leading-[1.35] whitespace-nowrap tracking-tight border-b border-black/10"
    >
      <span className="leading-[1.35]">{lang === 'en' ? 'TEST — Testing Site' : 'TEST — পরীক্ষার সাইট'}</span>
    </div>
  );
};
