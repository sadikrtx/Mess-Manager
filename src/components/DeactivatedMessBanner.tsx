import React from 'react';
import { ShieldOff } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';

interface DeactivatedMessBannerProps {
  reason?: string | null;
}

export const DeactivatedMessBanner: React.FC<DeactivatedMessBannerProps> = ({
  reason,
}) => {
  const { bi } = usePreferences();

  return (
    <div
      role="alert"
      className="mb-5 rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/30 px-4 py-3.5 flex items-start gap-3 text-[#991B1B]"
    >
      <ShieldOff className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-bold leading-snug">
          {bi(
            'এই মেসটি সাময়িকভাবে বন্ধ আছে। সাপোর্টে যোগাযোগ করুন।',
            'This mess is temporarily deactivated. Please contact support.'
          )}
        </p>
        {reason && (
          <p className="text-xs text-[#7F1D1D] break-words">
            {bi('কারণ:', 'Reason:')} {reason}
          </p>
        )}
      </div>
    </div>
  );
};
