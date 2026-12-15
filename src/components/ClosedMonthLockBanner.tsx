import React from 'react';
import { Lock } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  formatClosedMonthBanner,
  type MonthRecord,
} from '../lib/monthCloseEngine';

interface ClosedMonthLockBannerProps {
  record: MonthRecord;
  compact?: boolean;
}

export const ClosedMonthLockBanner: React.FC<ClosedMonthLockBannerProps> = ({
  record,
  compact = false,
}) => {
  const { lang } = usePreferences();

  return (
    <div
      role="status"
      className={`rounded-2xl bg-[#14201A] text-white border border-[#14201A] shadow-soft flex items-center gap-3 ${
        compact ? 'px-4 py-3 text-xs sm:text-sm' : 'px-4 sm:px-5 py-3.5 text-sm'
      }`}
    >
      <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
        <Lock className="w-4 h-4 text-[#FDBA74]" />
      </span>
      <span className="font-semibold leading-snug tabular-nums">
        {formatClosedMonthBanner(record, lang)}
      </span>
    </div>
  );
};
