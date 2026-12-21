import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Home, Search } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatDocumentTitle } from '../lib/env';

export const NotFoundPage: React.FC = () => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  useEffect(() => {
    document.title = formatDocumentTitle(
      bn
        ? 'পেজটি পাওয়া যায়নি — Mess Manager'
        : 'Page Not Found — Mess Manager'
    );
  }, [bn]);

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0B120E] text-[#14201A] dark:text-[#F0F5F2] flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-8">
        <BrandLogo size="md" />
      </div>

      <main className="w-full max-w-md rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-8 space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FFF7ED] dark:bg-[#2B1D12] text-[#F97316] text-2xl font-extrabold tabular-nums">
          404
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold tracking-tight">
            {bn ? 'পেজটি পাওয়া যায়নি' : 'Page not found'}
          </h1>
          <p className="text-sm text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
            {bn
              ? 'আপনি যে ঠিকানাটি খুঁজছেন সেটি নেই বা সরিয়ে নেওয়া হয়েছে। নিচের বাটন থেকে হোমে ফিরে যান অথবা খালি সিট খুঁজুন।'
              : 'The page you are looking for does not exist or has been moved. Go back home or search for vacant seats below.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <Link
            to="/"
            className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold px-5 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Home className="w-4 h-4" />
            <span>{bn ? 'হোমে ফিরে যান' : 'Go Home'}</span>
          </Link>
          <Link
            to="/find-seat"
            className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] dark:border-[#24372D] bg-[#F7F8F5] dark:bg-[#1C2D24] hover:border-[#0B5D3B]/40 text-[#14201A] dark:text-[#F0F5F2] text-sm font-bold px-5 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Search className="w-4 h-4 text-[#F97316]" />
            <span>{bn ? 'সিট খুঁজুন' : 'Search Seats'}</span>
          </Link>
        </div>
      </main>
    </div>
  );
};
