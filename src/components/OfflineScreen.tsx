import React from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { BrandLogo } from './BrandLogo';

interface OfflineScreenProps {
  onRetry?: () => void;
}

export const OfflineScreen: React.FC<OfflineScreenProps> = ({ onRetry }) => {
  const { t, bi } = usePreferences();

  const handleRetry = () => {
    if (onRetry) {
      onRetry();
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-8">
        <BrandLogo size="md" />
      </div>

      <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 flex flex-col items-center">
        <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mb-5">
          <WifiOff className="w-6 h-6" strokeWidth={2} />
        </div>

        <h1 className="text-lg font-bold text-[#14201A] leading-snug">
          {bi(
            'ইন্টারনেট নেই — সংযোগ ফিরলে আবার চেষ্টা করুন।',
            'No internet — please reconnect and try again.'
          )}
        </h1>

        <button
          type="button"
          onClick={handleRetry}
          className="mt-6 w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base px-5 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-5 h-5" />
          {t('common.retry')}
        </button>
      </div>
    </div>
  );
};
