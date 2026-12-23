import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Loader2, MapPin, Search } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSeoConfig } from '../contexts/SeoConfigContext';
import {
  AREA_DIRECTORY,
  countVacantSeatsByAreaSlug,
  getAreaLabel,
  type AreaDirectoryEntry,
} from '../lib/areaDiscoveryEngine';
import { formatDocumentTitle } from '../lib/env';
import type { ToLetPost } from '../lib/toLetEngine';
import { subscribePublishedToLetPosts } from '../lib/toLetService';

export const AllAreasPage: React.FC = () => {
  const { lang } = usePreferences();
  const { isAreaEnabled } = useSeoConfig();
  const bn = lang !== 'en';
  const bnRef = useRef(bn);
  bnRef.current = bn;

  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    document.title = formatDocumentTitle(
      bn
        ? 'সব এলাকা — খালি মেসের সিট ও রুম | Mess Manager'
        : 'All Areas — Vacant Mess Seats & Rooms | Mess Manager'
    );
  }, [bn]);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    const unsub = subscribePublishedToLetPosts(
      (list) => {
        setPosts(list);
        setLoading(false);
        setLoadError(null);
      },
      () => {
        setLoading(false);
        setLoadError(
          bnRef.current
            ? 'এই মুহূর্তে এলাকার তথ্য লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
            : 'Could not load area counts right now. Please check your connection and try again.'
        );
      }
    );
    return () => unsub();
  }, [reloadNonce]);

  const areaCounts = useMemo(() => countVacantSeatsByAreaSlug(posts), [posts]);

  const gazipurAreas = useMemo(
    () => AREA_DIRECTORY.filter((a) => a.isGazipur && isAreaEnabled(a.slug)),
    [isAreaEnabled]
  );
  const dhakaAreas = useMemo(
    () => AREA_DIRECTORY.filter((a) => !a.isGazipur && isAreaEnabled(a.slug)),
    [isAreaEnabled]
  );

  const renderAreaGrid = (areas: ReadonlyArray<AreaDirectoryEntry>) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {areas.map((area) => {
        const count = areaCounts[area.slug] ?? 0;
        return (
          <Link
            key={area.slug}
            to={`/area/${area.slug}`}
            className="flex items-center justify-between gap-3 rounded-2xl border border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] p-4 shadow-sm transition hover:border-[#0B5D3B]/45 hover:shadow-md"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF4EE] dark:bg-[#172B21] text-[#0B5D3B] dark:text-[#6EE7B7]">
                <MapPin className="h-5 w-5 text-[#F97316]" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                  {getAreaLabel(area, lang)}
                </p>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                  {loading
                    ? bn
                      ? 'লোড হচ্ছে…'
                      : 'Loading…'
                    : count > 0
                      ? bn
                        ? `${count}টি খালি সিট`
                        : `${count} vacant seat${count === 1 ? '' : 's'}`
                      : bn
                        ? 'এই মুহূর্তে খালি সিট নেই'
                        : 'No vacant seats right now'}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#5B6B62]" />
          </Link>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0B120E] text-[#14201A] dark:text-[#F0F5F2]">
      <header className="sticky top-[var(--env-bar-height)] z-30 border-b border-[#E3E9E4] dark:border-[#24372D] bg-white/95 dark:bg-[#131F19]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl hover:bg-[#EAF4EE] dark:hover:bg-[#1C2D24]"
              aria-label={bn ? 'হোমে ফিরুন' : 'Back to Home'}
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold">
                {bn ? 'সব এলাকা' : 'All Areas'}
              </h1>
              <p className="truncate text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {bn ? 'এলাকা বেছে খালি সিট দেখুন' : 'Choose an area to browse vacant seats'}
              </p>
            </div>
          </div>

          <Link
            to="/find-seat"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] px-3.5 text-xs font-bold text-white whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{bn ? 'সব পোস্ট দেখুন' : 'View All Posts'}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 pb-16 sm:px-6">
        {loading && (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] px-4 py-3 text-sm font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0B5D3B]" />
            <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="min-h-[36px] rounded-xl bg-red-700 px-3 text-xs font-bold text-white cursor-pointer"
            >
              {bn ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-extrabold">
            {bn ? 'গাজীপুর এলাকা' : 'Gazipur Areas'}
          </h2>
          {renderAreaGrid(gazipurAreas)}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-extrabold">
            {bn ? 'ঢাকা এলাকা' : 'Dhaka Areas'}
          </h2>
          {renderAreaGrid(dhakaAreas)}
        </section>
      </main>
    </div>
  );
};
