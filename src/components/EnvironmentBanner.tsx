import React, { useEffect } from 'react';
import { usePreferences } from '../contexts/PreferencesContext';
import { ENV_BAR_HEIGHT_PX, formatDocumentTitle, IS_TEST_ENV } from '../lib/env';

interface EnvironmentBannerProps {
  pageTitle?: string;
}

export const EnvironmentBanner: React.FC<EnvironmentBannerProps> = ({
  pageTitle = 'Mess Manager — মেসের হিসাব, ঝামেলা শেষ।',
}) => {
  const { lang } = usePreferences();

  useEffect(() => {
    document.documentElement.style.setProperty('--env-bar-height', `${ENV_BAR_HEIGHT_PX}px`);
    document.title = formatDocumentTitle(pageTitle);
  }, [pageTitle]);

  if (!IS_TEST_ENV) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="env-test-bar fixed top-0 left-0 right-0 z-[60] h-[28px] bg-[#F59E0B] text-[#14201A] flex items-center justify-center px-3 text-xs font-semibold tracking-tight border-b border-black/10"
    >
      <span>{lang === 'en' ? 'TEST — Testing Site' : 'TEST — পরীক্ষার সাইট'}</span>
    </div>
  );
};
