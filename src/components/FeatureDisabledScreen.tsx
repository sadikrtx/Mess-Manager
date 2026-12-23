import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, PowerOff } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSystemConfig } from '../contexts/SystemConfigContext';
import { FEATURE_FLAG_META, type FeatureFlagKey } from '../lib/systemHealthEngine';

interface FeatureFlagGuardProps {
  flag: FeatureFlagKey;
  children: React.ReactNode;
}

export const FeatureFlagGuard: React.FC<FeatureFlagGuardProps> = ({
  flag,
  children,
}) => {
  const { isFeatureEnabled } = useSystemConfig();
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  if (isFeatureEnabled(flag)) {
    return <>{children}</>;
  }

  const meta = FEATURE_FLAG_META.find((m) => m.key === flag);
  const label = meta ? (bn ? meta.bn : meta.en) : flag;

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FFF7ED] dark:bg-[#3A220E] text-[#F97316] flex items-center justify-center">
          <PowerOff className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
            {bn
              ? `${label} সাময়িকভাবে বন্ধ আছে`
              : `${label} is temporarily unavailable`}
          </h1>
          <p className="text-sm text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
            {bn
              ? 'রক্ষণাবেক্ষণ বা আপডেটের জন্য অ্যাডমিন এই ফিচারটি সাময়িকভাবে বন্ধ রেখেছেন। আপনার পূর্বের সকল তথ্য নিরাপদ আছে।'
              : 'An administrator has temporarily paused this feature for maintenance or updates. All your existing data remains safe.'}
          </p>
        </div>
        <Link
          to="/app"
          className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{bn ? 'হোমে ফিরে যান' : 'Back to Home'}</span>
        </Link>
      </div>
    </div>
  );
};
