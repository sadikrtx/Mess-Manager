import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Home,
  Loader2,
  MapPin,
  Moon,
  PlusCircle,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { SeatAlertSheet } from '../components/SeatAlertSheet';
import { SeatListingCard } from '../components/SeatListingCard';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSeoConfig } from '../contexts/SeoConfigContext';
import {
  AREA_DIRECTORY,
  DEFAULT_AREA_FILTER,
  GAZIPUR_DIRECTORY_AREAS,
  computeAreaStats,
  filterAndSortAreaPosts,
  filterPostsByArea,
  getAreaBySlug,
  getAreaLabel,
  type AreaDiscoveryFilter,
  type DiscoverySortOption,
} from '../lib/areaDiscoveryEngine';
import {
  applySeoMeta,
  buildAreaMeta,
  resetDefaultSeoMeta,
} from '../lib/seoMeta';
import {
  TOLET_FACILITIES,
  TOLET_PREFERRED_OPTIONS,
  formatToLetTypeLabel,
  type ToLetFacility,
  type ToLetPost,
  type ToLetPreferredType,
} from '../lib/toLetEngine';
import { subscribePublishedToLetPosts } from '../lib/toLetService';

export const AreaDiscoveryPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { lang, theme, setLanguage, setTheme } = usePreferences();
  const { seoConfig, isAreaEnabled, getAreaSeoOverride } = useSeoConfig();
  const bn = lang !== 'en';

  const areaEntry = useMemo(() => getAreaBySlug(slug), [slug]);

  const [allPosts, setAllPosts] = useState<ToLetPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [filter, setFilter] = useState<AreaDiscoveryFilter>(DEFAULT_AREA_FILTER);
  const [showFilters, setShowFilters] = useState(false);
  const [showAlertSheet, setShowAlertSheet] = useState(false);
  const bnRef = useRef(bn);
  bnRef.current = bn;

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    const unsub = subscribePublishedToLetPosts(
      (list) => {
        setAllPosts(list);
        setLoading(false);
        setLoadError(null);
      },
      () => {
        setLoading(false);
        setLoadError(
          bnRef.current
            ? 'এই এলাকার খালি সিটের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।'
            : 'Could not load listings for this area right now. Please try again.'
        );
      }
    );
    return () => unsub();
  }, [reloadNonce]);

  // Reset filters when changing area slug
  useEffect(() => {
    setFilter(DEFAULT_AREA_FILTER);
  }, [slug]);

  const areaPosts = useMemo(
    () => (areaEntry ? filterPostsByArea(allPosts, areaEntry) : []),
    [allPosts, areaEntry]
  );

  const stats = useMemo(() => computeAreaStats(areaPosts), [areaPosts]);

  const visiblePosts = useMemo(
    () =>
      areaEntry ? filterAndSortAreaPosts(areaPosts, filter, areaEntry) : [],
    [areaPosts, filter, areaEntry]
  );

  // Dynamic SEO metadata for /area/:slug (applies Super Admin saved overrides)
  useEffect(() => {
    if (!areaEntry || !isAreaEnabled(areaEntry.slug)) {
      resetDefaultSeoMeta();
      return;
    }
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://messfamily.web.app';
    applySeoMeta(
      buildAreaMeta(
        areaEntry,
        stats,
        origin,
        lang,
        getAreaSeoOverride(areaEntry.slug),
        seoConfig
      )
    );
    return () => {
      resetDefaultSeoMeta();
    };
  }, [areaEntry, stats, lang, seoConfig, isAreaEnabled, getAreaSeoOverride]);

  const toggleFacility = (id: ToLetFacility) => {
    setFilter((prev) => ({
      ...prev,
      facilities: prev.facilities.includes(id)
        ? prev.facilities.filter((f) => f !== id)
        : [...prev.facilities, id],
    }));
  };

  const activeFilterCount =
    (filter.type !== 'all' ? 1 : 0) +
    (filter.minRent !== null ? 1 : 0) +
    (filter.maxRent !== null ? 1 : 0) +
    (filter.preferredMemberType !== 'all' ? 1 : 0) +
    filter.facilities.length;

  const handleOpenAlert = () => {
    const returnTo = areaEntry ? `/area/${areaEntry.slug}` : '/find-seat';
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(returnTo)}`);
      return;
    }
    setShowAlertSheet(true);
  };

  // Unknown or admin-disabled area slug graceful screen
  if (!areaEntry || !isAreaEnabled(areaEntry.slug)) {
    const isDisabled = Boolean(areaEntry && !isAreaEnabled(areaEntry.slug));
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0B120E] text-[#14201A] dark:text-[#ECF3EE]">
        <header className="sticky top-[var(--env-bar-height)] z-30 border-b border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] px-4 py-3">
          <div className="mx-auto flex max-w-4xl items-center justify-between">
            <Link
              to="/areas"
              className="inline-flex min-h-[40px] items-center gap-2 text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7]"
            >
              <ArrowLeft className="h-4 w-4" />
              {bn ? 'সব এলাকা দেখুন' : 'All Areas'}
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-xl px-4 py-14 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]">
            <MapPin className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
            {isDisabled
              ? bn
                ? 'এই এলাকার পেজটি সাময়িকভাবে বন্ধ আছে'
                : 'This area page is currently turned off'
              : bn
                ? 'এই এলাকাটি পাওয়া যায়নি'
                : 'Area not found'}
          </h1>
          <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
            {bn
              ? 'নিচের সক্রিয় এলাকাগুলো থেকে বেছে নিন।'
              : 'Choose one of our currently active areas below.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {GAZIPUR_DIRECTORY_AREAS.filter((a) => isAreaEnabled(a.slug)).map((area) => (
              <Link
                key={area.slug}
                to={`/area/${area.slug}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] px-3.5 text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:border-[#0B5D3B]/40"
              >
                <MapPin className="h-3.5 w-3.5 text-[#F97316]" />
                {getAreaLabel(area, lang)}
              </Link>
            ))}
          </div>
        </main>
      </div>
    );
  }

  const areaLabel = getAreaLabel(areaEntry, lang);
  const cityLabel = bn ? areaEntry.cityBn : areaEntry.cityEn;
  const rentRangeText =
    stats.minRent !== null && stats.maxRent !== null
      ? stats.minRent === stats.maxRent
        ? `৳${stats.minRent.toLocaleString('en-US')}`
        : `৳${stats.minRent.toLocaleString('en-US')} – ৳${stats.maxRent.toLocaleString('en-US')}`
      : null;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A]">
      {/* Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] z-30 border-b border-[#E3E9E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#14201A] hover:bg-[#EAF4EE]"
              aria-label={bn ? 'হোমে ফিরুন' : 'Back to Home'}
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-sm font-extrabold text-[#14201A] sm:text-base">
                {areaLabel}
              </h1>
              <p className="truncate text-[11px] text-[#5B6B62]">{cityLabel}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenAlert}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#FFF7ED] px-3 text-xs font-bold text-[#C2410C] transition hover:bg-orange-100 whitespace-nowrap cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {bn ? 'সার্চ অ্যালার্ট' : 'Set Alert'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void setLanguage(bn ? 'en' : 'bn')}
              className="inline-flex min-h-[38px] shrink-0 items-center rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-2.5 text-xs font-bold text-[#14201A] whitespace-nowrap cursor-pointer"
            >
              {bn ? 'EN' : 'বাংলা'}
            </button>

            <button
              type="button"
              onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] text-[#14201A] cursor-pointer"
              aria-label={bn ? 'থিম বদলান' : 'Toggle theme'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#F97316]" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pb-16 pt-5 sm:px-6">
        {/* Area Summary Hero Band */}
        <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] p-5 text-white shadow-md sm:p-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="space-y-1.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                <MapPin className="h-3.5 w-3.5 text-[#F97316]" />
                {cityLabel} · {bn ? 'এলাকা ডিসকভারি' : 'Area Discovery'}
              </p>
              <h2 className="text-2xl font-extrabold sm:text-3xl">
                {bn
                  ? `${areaLabel} — খালি মেসের সিট ও রুম`
                  : `Vacant Mess Seats & Rooms in ${areaLabel}`}
              </h2>
              <p className="text-xs text-emerald-50/90 sm:text-sm">
                {loading
                  ? bn
                    ? 'লোড হচ্ছে…'
                    : 'Loading…'
                  : stats.postCount > 0
                    ? bn
                      ? `${stats.vacantSeats}টি খালি সিট (${stats.postCount}টি পোস্ট)${
                          rentRangeText ? ` · ভাড়ার পরিসর ${rentRangeText}/মাস` : ''
                        }`
                      : `${stats.vacantSeats} vacant seat${stats.vacantSeats === 1 ? '' : 's'} (${stats.postCount} listing${stats.postCount === 1 ? '' : 's'})${
                          rentRangeText ? ` · Rent range ${rentRangeText}/mo` : ''
                        }`
                    : bn
                      ? 'এই মুহূর্তে কোনো প্রকাশিত পোস্ট নেই · ভুয়া ডেটা দেখানো হয় না'
                      : 'No published listings yet · Zero fake data'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenAlert}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 text-xs font-bold text-white transition hover:bg-orange-600 whitespace-nowrap cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {bn ? 'নতুন পোস্টের অ্যালার্ট পান' : 'Get New Post Alerts'}
            </button>
          </div>
        </section>

        {/* Area Switcher (Gazipur first) */}
        <section aria-label={bn ? 'অন্য এলাকা দেখুন' : 'Switch area'} className="flex gap-2 overflow-x-auto pb-1">
          {AREA_DIRECTORY.filter((item) => isAreaEnabled(item.slug)).map((item) => {
            const active = item.slug === areaEntry.slug;
            return (
              <Link
                key={item.slug}
                to={`/area/${item.slug}`}
                className={`inline-flex min-h-[36px] shrink-0 items-center rounded-xl border px-3 text-xs font-semibold transition whitespace-nowrap ${
                  active
                    ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                    : 'border-[#E3E9E4] bg-white text-[#14201A] hover:border-[#0B5D3B]/40'
                }`}
              >
                {getAreaLabel(item, lang)}
              </Link>
            );
          })}
        </section>

        {/* Sort & Filter Bar */}
        <section className="rounded-2xl border border-[#E3E9E4] bg-white p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Sort pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'nearest', bnLabel: 'কাছের', enLabel: 'Nearest' },
                  { id: 'newest', bnLabel: 'নতুন', enLabel: 'Newest' },
                  { id: 'rent_asc', bnLabel: 'ভাড়া কম', enLabel: 'Lowest Rent' },
                ] as ReadonlyArray<{
                  id: DiscoverySortOption;
                  bnLabel: string;
                  enLabel: string;
                }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter((prev) => ({ ...prev, sortBy: opt.id }))}
                  className={`min-h-[38px] rounded-xl px-3 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    filter.sortBy === opt.id
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] text-[#14201A] hover:bg-[#EAF4EE]'
                  }`}
                >
                  {bn ? opt.bnLabel : opt.enLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((s) => !s)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                showFilters || activeFilterCount > 0
                  ? 'border-[#0B5D3B] bg-[#EAF4EE] text-[#0B5D3B]'
                  : 'border-[#E3E9E4] bg-[#F7F8F5] text-[#14201A]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>{bn ? 'ফিল্টার' : 'Filters'}</span>
              {activeFilterCount > 0 && (
                <span className="tabular-nums text-[#F97316]">
                  ({activeFilterCount})
                </span>
              )}
            </button>
          </div>

          {showFilters && (
            <div className="mt-3.5 space-y-4 border-t border-[#E3E9E4] pt-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {/* Seat / Room */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#5B6B62]">
                    {bn ? 'ধরন (সিট/রুম)' : 'Type (Seat/Room)'}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['all', 'seat', 'room'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFilter((prev) => ({ ...prev, type: t }))}
                        className={`min-h-[42px] rounded-xl border text-xs font-semibold transition cursor-pointer ${
                          filter.type === t
                            ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                            : 'border-[#E3E9E4] bg-[#F7F8F5] text-[#14201A]'
                        }`}
                      >
                        {t === 'all'
                          ? bn
                            ? 'সব'
                            : 'All'
                          : formatToLetTypeLabel(t, lang)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Student / Working */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#5B6B62]">
                    {bn ? 'ছাত্র / চাকরিজীবী' : 'Student / Working'}
                  </label>
                  <select
                    value={filter.preferredMemberType}
                    onChange={(e) =>
                      setFilter((prev) => ({
                        ...prev,
                        preferredMemberType: e.target.value as 'all' | ToLetPreferredType,
                      }))
                    }
                    className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:border-[#0B5D3B] focus:outline-none"
                  >
                    {TOLET_PREFERRED_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {bn ? p.bn : p.en}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Min Rent */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#5B6B62]">
                    {bn ? 'সর্বনিম্ন ভাড়া (৳)' : 'Min Rent (৳)'}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={500000}
                    value={filter.minRent ?? ''}
                    onChange={(e) =>
                      setFilter((prev) => ({
                        ...prev,
                        minRent: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    placeholder="1500"
                    className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums text-[#14201A] focus:border-[#0B5D3B] focus:outline-none"
                  />
                </div>

                {/* Max Rent */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#5B6B62]">
                    {bn ? 'সর্বোচ্চ ভাড়া (৳)' : 'Max Rent (৳)'}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={500000}
                    value={filter.maxRent ?? ''}
                    onChange={(e) =>
                      setFilter((prev) => ({
                        ...prev,
                        maxRent: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    placeholder="8000"
                    className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums text-[#14201A] focus:border-[#0B5D3B] focus:outline-none"
                  />
                </div>
              </div>

              {/* Facilities */}
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#5B6B62]">
                  {bn ? 'সুবিধাসমূহ' : 'Facilities'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {TOLET_FACILITIES.map((f) => {
                    const active = filter.facilities.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => toggleFacility(f.id)}
                        className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                            : 'border-[#E3E9E4] bg-[#F7F8F5] text-[#14201A]'
                        }`}
                      >
                        {bn ? f.bn : f.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeFilterCount > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setFilter((prev) => ({
                        ...DEFAULT_AREA_FILTER,
                        sortBy: prev.sortBy,
                      }))
                    }
                    className="min-h-[38px] rounded-xl px-3 text-xs font-bold text-[#F97316] hover:bg-[#FFF7ED] cursor-pointer"
                  >
                    {bn ? 'ফিল্টার রিসেট করুন' : 'Reset filters'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Honest Error Banner */}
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

        {/* Listings Grid */}
        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E3E9E4] bg-white px-6 py-10 text-sm font-semibold text-[#5B6B62]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0B5D3B]" />
            <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
          </div>
        ) : loadError && visiblePosts.length === 0 ? null : visiblePosts.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#E3E9E4] bg-white px-6 py-12 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF4EE] text-[#0B5D3B]">
              <Home className="h-7 w-7" />
            </div>
            <h3 className="text-base font-extrabold text-[#14201A]">
              {activeFilterCount > 0
                ? bn
                  ? 'এই ফিল্টারে কোনো খালি সিট পাওয়া যায়নি'
                  : 'No matching vacant seats for these filters'
                : bn
                  ? `${areaLabel} এলাকায় এই মুহূর্তে খালি সিট নেই`
                  : `No vacant seats in ${areaLabel} right now`}
            </h3>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-[#5B6B62]">
              {bn
                ? 'কোনো ভুয়া বা পুরোনো পোস্ট দেখানো হয় না। নতুন সিট ছাড়লেই জানতে সার্চ অ্যালার্ট চালু করুন।'
                : 'We never show fake or expired listings. Turn on a search alert to hear as soon as a seat opens.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setFilter(DEFAULT_AREA_FILTER)}
                  className="inline-flex min-h-[42px] items-center rounded-xl bg-[#0B5D3B] px-5 text-xs font-bold text-white cursor-pointer"
                >
                  {bn ? 'সব ফিল্টার মুছুন' : 'Clear Filters'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenAlert}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#F97316] px-5 text-xs font-bold text-white cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {bn ? 'সার্চ অ্যালার্ট চালু করুন' : 'Set Search Alert'}
                </button>
              )}
              <Link
                to="/areas"
                className="inline-flex min-h-[42px] items-center rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-4 text-xs font-semibold text-[#14201A]"
              >
                {bn ? 'সব এলাকা দেখুন' : 'All Areas'}
              </Link>
              <Link
                to={
                  user
                    ? '/app/to-let'
                    : `/login?redirect=${encodeURIComponent('/app/to-let')}`
                }
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#0B5D3B]/30 bg-[#EAF4EE] px-4 text-xs font-bold text-[#0B5D3B]"
              >
                <PlusCircle className="h-4 w-4" />
                {bn ? 'আপনার মেসের সিট দিন' : 'Post a Vacant Seat'}
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#5B6B62] tabular-nums">
              {bn
                ? `${visiblePosts.length}টি প্রকাশিত পোস্ট দেখানো হচ্ছে`
                : `Showing ${visiblePosts.length} published listing${visiblePosts.length === 1 ? '' : 's'}`}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visiblePosts.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} />
              ))}
            </div>
          </div>
        )}
      </main>

      {showAlertSheet && user && (
        <SeatAlertSheet
          uid={user.uid}
          lang={lang}
          defaultArea={areaEntry.nameBn}
          defaultType={filter.type}
          defaultMaxRent={filter.maxRent}
          onClose={() => setShowAlertSheet(false)}
        />
      )}
    </div>
  );
};
