import React from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  Globe,
  Headphones,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { AdminTabId } from './AdminLayout';

interface AdminSupportPlaceholderProps {
  onNavigateTab: (tab: AdminTabId) => void;
}

export const AdminSupportPlaceholder: React.FC<AdminSupportPlaceholderProps> = ({
  onNavigateTab,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'সাপোর্ট ইনবক্স' : 'Support Inbox'}
        subtitle={
          bn
            ? 'ব্যবহারকারী ও মেস ম্যানেজারদের সহায়তা অনুরোধ ও টিকেট ব্যবস্থাপনা'
            : 'User and manager help requests and support ticket desk'
        }
      />

      <div className="rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-6 sm:p-10 text-center max-w-2xl mx-auto">
        <div className="w-16 h-16 rounded-2xl bg-[#0B5D3B]/10 dark:bg-[#0B5D3B]/25 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center mx-auto mb-5">
          <Headphones className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] mb-2">
          {bn ? 'ডেডিকেটেড সাপোর্ট ডেস্ক আসছে' : 'Dedicated Support Desk Coming Soon'}
        </h2>
        <p className="text-sm text-[#55695E] dark:text-[#9BB0A3] max-w-lg mx-auto leading-relaxed mb-6">
          {bn
            ? 'টিকেট, লাইভ রিপ্লাই ও অ্যাসাইনমেন্ট ব্যাকএন্ড পরবর্তী আপডেটে যুক্ত হবে। আপাতত রিপোর্ট ও ইউজার সংক্রান্ত কাজগুলো মডারেশন, ইউজার ও ঘোষণা ট্যাব থেকে পরিচালনা করতে পারেন।'
            : 'Ticketing, replies, and assignment workflows are planned for an upcoming update. In the meantime, handle user reports and outreach from Moderation, Users, and Broadcasts.'}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
          <button
            type="button"
            onClick={() => onNavigateTab('to-let')}
            className="min-h-[48px] p-4 rounded-2xl border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B] dark:hover:border-[#34D399]/60 bg-[#F7F8F5]/70 dark:bg-[#182820] transition-colors flex flex-col justify-between gap-2 cursor-pointer"
          >
            <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'মডারেশন কিউ' : 'Moderation Queue'}
            </span>
            <span className="text-xs text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold inline-flex items-center gap-1">
              {bn ? 'রিপোর্ট দেখুন' : 'View reports'}
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('users')}
            className="min-h-[48px] p-4 rounded-2xl border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B] dark:hover:border-[#34D399]/60 bg-[#F7F8F5]/70 dark:bg-[#182820] transition-colors flex flex-col justify-between gap-2 cursor-pointer"
          >
            <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'ইউজার ৩৬০' : 'Users Directory'}
            </span>
            <span className="text-xs text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold inline-flex items-center gap-1">
              {bn ? 'ইউজার খুঁজুন' : 'Lookup users'}
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('broadcasts')}
            className="min-h-[48px] p-4 rounded-2xl border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B] dark:hover:border-[#34D399]/60 bg-[#F7F8F5]/70 dark:bg-[#182820] transition-colors flex flex-col justify-between gap-2 cursor-pointer"
          >
            <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'ঘোষণা পাঠান' : 'Send Broadcast'}
            </span>
            <span className="text-xs text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold inline-flex items-center gap-1">
              {bn ? 'নোটিশ পাঠান' : 'Compose notice'}
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface AdminSettingsHubProps {
  onNavigateTab: (tab: AdminTabId) => void;
  canManageStaff: boolean;
  canEditAppUpdate: boolean;
}

export const AdminSettingsHub: React.FC<AdminSettingsHubProps> = ({
  onNavigateTab,
  canManageStaff,
  canEditAppUpdate,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const items: Array<{
    tab: AdminTabId;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    {
      tab: 'feature-flags',
      title: bn ? 'ফিচার ফ্ল্যাগ ও মেইনটেন্যান্স' : 'Feature Flags & Maintenance',
      desc: bn
        ? 'প্ল্যাটফর্মের চালু/বন্ধ সুইচ ও মেইনটেন্যান্স মোড নিয়ন্ত্রণ করুন'
        : 'Toggle platform switches and maintenance mode safely',
      icon: SlidersHorizontal,
      visible: true,
    },
    {
      tab: 'growth',
      title: bn ? 'SEO ও মেটা সেটিংস' : 'SEO & Meta Configuration',
      desc: bn
        ? 'পাবলিক টাইটেল, ডেসক্রিপশন, OG প্রিভিউ ও ইনডেক্সিং সেটিংস'
        : 'Configure public titles, meta descriptions, OG previews, and indexing',
      icon: Globe,
      visible: true,
    },
    {
      tab: 'staff',
      title: bn ? 'স্টাফ ও নিরাপত্তা' : 'Staff, Roles & 2FA',
      desc: bn
        ? 'অ্যাডমিন অনুমোদন, পারমিশন ম্যাট্রিক্স ও টু-ফ্যাক্টর নীতি'
        : 'Manage admin roles, permission matrix, and 2FA security policy',
      icon: ShieldCheck,
      visible: canManageStaff,
    },
    {
      tab: 'app-update',
      title: bn ? 'অ্যাপ আপডেট ও রিলিজ' : 'App Update & Release Notice',
      desc: bn
        ? 'ভার্সন ঘোষণা ও রিলিজ নোট পরিচালনা করুন'
        : 'Configure version prompts and release announcements',
      icon: ArrowUpCircle,
      visible: canEditAppUpdate,
    },
    {
      tab: 'backup',
      title: bn ? 'ব্যাকআপ ও এক্সপোর্ট' : 'Backups & Exports',
      desc: bn
        ? 'ডেটা স্ন্যাপশট ও এক্সপোর্ট পরিচালনা করুন'
        : 'Export JSON snapshots and review backup history',
      icon: Settings,
      visible: true,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'প্ল্যাটফর্ম সেটিংস' : 'Platform Settings'}
        subtitle={
          bn
            ? 'এক জায়গা থেকে নিরাপত্তা, ফিচার ফ্ল্যাগ, SEO ও রিলিজ কনফিগারেশনে যান'
            : 'Quick access to security, feature flags, SEO, and release settings'
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items
          .filter((item) => item.visible)
          .map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => onNavigateTab(item.tab)}
                className="group text-left p-5 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm hover:border-[#0B5D3B] dark:hover:border-[#34D399]/60 hover:shadow-md transition-all flex flex-col justify-between gap-4 min-h-[140px] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#0B5D3B]/10 dark:bg-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#6B7F74] group-hover:text-[#F97316] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] mb-1">
                    {item.title}
                  </h3>
                  <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
      </div>
    </div>
  );
};
