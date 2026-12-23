import React from 'react';
import { useLocation } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSystemConfig } from '../contexts/SystemConfigContext';

/**
 * Displays a live maintenance warning bar across user-facing routes whenever
 * an admin enables Maintenance Mode. Super Admin routes (/admin/*) show a subtle
 * notice that writes remain allowed for admins only.
 */
export const MaintenanceBanner: React.FC = () => {
  const { config } = useSystemConfig();
  const { lang } = usePreferences();
  const { pathname } = useLocation();
  const bn = lang !== 'en';

  if (!config.maintenanceMode) return null;

  const isAdminRoute = pathname.startsWith('/admin');
  const customMsg = config.maintenanceMessage.trim();

  if (isAdminRoute) {
    return (
      <div
        role="status"
        className="w-full bg-[#3A220E] text-[#FDE68A] border-b border-[#F59E0B]/40 px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 text-center"
      >
        <Wrench className="w-3.5 h-3.5 shrink-0 text-[#FBBF24]" />
        <span>
          {bn
            ? 'মেইনটেন্যান্স মোড চালু আছে — সাধারণ ইউজারদের লেখা সাময়িকভাবে বন্ধ, অ্যাডমিন অব্যাহতিপ্রাপ্ত।'
            : 'Maintenance mode is ON — user writes are paused; admins are exempt.'}
        </span>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="w-full bg-[#FFF7ED] dark:bg-[#3A220E] border-b border-[#F97316]/35 text-[#9A3412] dark:text-[#FED7AA] px-4 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center"
    >
      <Wrench className="w-4 h-4 shrink-0 text-[#F97316]" />
      <span>
        {customMsg ||
          (bn
            ? 'অ্যাপে রক্ষণাবেক্ষণ চলছে। আপনি সব তথ্য দেখতে পারবেন, তবে নতুন এন্ট্রি/পরিবর্তন সাময়িকভাবে বন্ধ আছে।'
            : 'Maintenance in progress. Reading works normally, while creating or editing data is temporarily paused.')}
      </span>
    </div>
  );
};
