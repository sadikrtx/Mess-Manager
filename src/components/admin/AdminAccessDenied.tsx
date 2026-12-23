import React from 'react';
import { ArrowLeft, ShieldX } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { getAdminRoleLabel, type PlatformAdminRole } from '../../lib/adminConfig';

interface AdminAccessDeniedProps {
  role: PlatformAdminRole;
  sectionLabel?: string;
  onGoBack?: () => void;
}

export const AdminAccessDenied: React.FC<AdminAccessDeniedProps> = ({
  role,
  sectionLabel,
  onGoBack,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  return (
    <div
      role="alert"
      className="min-h-[55dvh] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#DC2626]/25 dark:border-[#DC2626]/35 shadow-soft p-6 sm:p-8 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FEF2F2] dark:bg-[#311618] text-[#DC2626] dark:text-[#FCA5A5] flex items-center justify-center">
          <ShieldX className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'অনুমতি নেই' : 'Access denied'}
          </h1>
          <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
            {bn
              ? `আপনার বর্তমান রোল (${getAdminRoleLabel(role, lang)}) দিয়ে ${sectionLabel ? `"${sectionLabel}" ` : 'এই '}অংশে প্রবেশ বা পরিবর্তন করার অনুমতি নেই।`
              : `Your current role (${getAdminRoleLabel(role, lang)}) does not have permission to open or modify ${sectionLabel ? `"${sectionLabel}"` : 'this section'}.`}
          </p>
        </div>
        {onGoBack && (
          <button
            type="button"
            onClick={onGoBack}
            className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{bn ? 'ড্যাশবোর্ডে ফিরে যান' : 'Back to Dashboard'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
