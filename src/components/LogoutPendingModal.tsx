import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';

interface LogoutPendingModalProps {
  open: boolean;
  pendingCount: number;
  loggingOut: boolean;
  onStay: () => void;
  onConfirmLogout: () => void;
}

export const LogoutPendingModal: React.FC<LogoutPendingModalProps> = ({
  open,
  pendingCount,
  loggingOut,
  onStay,
  onConfirmLogout,
}) => {
  const { t } = usePreferences();

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-pending-title"
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#FFFBEB] text-[#D97706] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2
              id="logout-pending-title"
              className="text-base font-bold text-[#14201A]"
            >
              {t('offline.logoutTitle')}
            </h2>
            <p className="mt-1 text-sm text-[#5B6B62] leading-relaxed">
              {t('offline.logoutBody', { count: pendingCount })}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            disabled={loggingOut}
            onClick={onStay}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold transition-colors cursor-pointer"
          >
            {t('offline.logoutStay')}
          </button>
          <button
            type="button"
            disabled={loggingOut}
            onClick={onConfirmLogout}
            className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            {loggingOut && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{t('offline.logoutAnyway')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
