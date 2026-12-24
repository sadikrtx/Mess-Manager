import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  Compass,
  Home,
  Loader2,
  MapPin,
  MessageCircle,
  Moon,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from 'lucide-react';
import { SeatListingCard } from '../components/SeatListingCard';
import { SeatAlertSheet } from '../components/SeatAlertSheet';
import { DevelopedByXadik } from '../components/DevelopedByXadik';
import { BrandIcon } from '../components/BrandLogo';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSeoConfig } from '../contexts/SeoConfigContext';
import { trackGrowthEvent } from '../lib/growthSeoService';
import {
  AREA_DIRECTORY,
  POPULAR_PUBLIC_AREAS,
  countVacantSeatsByAreaSlug,
  getAreaByQuery,
  getAreaLabel,
  getSlugForAreaName,
  partitionPublicHomeSections,
} from '../lib/areaDiscoveryEngine';
import {
  applySeoMeta,
  buildPublicHomeMeta,
  resetDefaultSeoMeta,
} from '../lib/seoMeta';
import type { ToLetPost } from '../lib/toLetEngine';
import { subscribePublishedToLetPosts } from '../lib/toLetService';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeMess } = useMess();
  const { lang, theme, setLanguage, setTheme } = usePreferences();
  const { seoConfig, isAreaEnabled } = useSeoConfig();
  const bn = lang !== 'en';

  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [selectedAreaSlug, setSelectedAreaSlug] = useState<string>(
    POPULAR_PUBLIC_AREAS[0]?.slug ?? 'gazipur-chowrasta'
  );
  const [showAlertSheet, setShowAlertSheet] = useState(false);
  const bnRef = useRef(bn);
  bnRef.current = bn;

  // Sync preferred default area if signed-in member belongs to a known Gazipur/Dhaka area
  useEffect(() => {
    if (!activeMess?.area) return;
    const matched = getSlugForAreaName(activeMess.area);
    if (matched) setSelectedAreaSlug(matched);
  }, [activeMess?.area]);

  // Live published public to-let posts (NO login required; strictly public fields)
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
            ? 'এই মুহূর্তে খালি সিটের তালিকা লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে পেজটি রিফ্রেশ করুন।'
            : 'Could not load public seat listings right now. Please check your connection and refresh.'
        );
      }
    );
    return () => unsub();
  }, [reloadNonce]);

  const sections = useMemo(
    () => partitionPublicHomeSections(posts, selectedAreaSlug),
    [posts, selectedAreaSlug]
  );

  const areaCounts = useMemo(
    () => countVacantSeatsByAreaSlug(posts),
    [posts]
  );

  const selectedAreaEntry = useMemo(
    () => AREA_DIRECTORY.find((a) => a.slug === selectedAreaSlug) ?? POPULAR_PUBLIC_AREAS[0],
    [selectedAreaSlug]
  );

  // Dynamic SEO metadata (applies Super Admin saved settings)
  useEffect(() => {
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://messfamily.web.app';
    applySeoMeta(
      buildPublicHomeMeta(
        sections.totalVacantSeats,
        sections.totalPublishedPosts,
        origin,
        lang,
        seoConfig
      )
    );
    return () => {
      resetDefaultSeoMeta();
    };
  }, [sections.totalVacantSeats, sections.totalPublishedPosts, lang, seoConfig]);

  // Real anonymous landing visit counter (deduplicated per tab session)
  useEffect(() => {
    void trackGrowthEvent({ type: 'visit', route: '/' });
  }, []);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      navigate('/find-seat');
      return;
    }
    const matchedArea = getAreaByQuery(q);
    if (matchedArea) {
      navigate(`/area/${matchedArea.slug}`);
      return;
    }
    navigate(`/find-seat?q=${encodeURIComponent(q)}`);
  };

  const handleOpenAlert = () => {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/area/${selectedAreaSlug}`)}`);
      return;
    }
    setShowAlertSheet(true);
  };

  const managerCtaTo = user
    ? '/app/to-let'
    : `/login?redirect=${encodeURIComponent('/app/to-let')}`;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A]">
      {/* Sticky Top Bar */}
      <header className="sticky top-[var(--env-bar-height)] z-30 border-b border-[#E3E9E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
          >
            <BrandIcon className="h-9 w-9 shrink-0" />
            <div className="leading-tight">
              <span className="block text-sm font-extrabold tracking-tight text-[#14201A] sm:text-base">
                {bn ? 'মেস ফ্যামিলি' : 'MessFamily'}
              </span>
              <span className="hidden text-[11px] font-medium text-[#5B6B62] sm:block">
                {bn ? 'ফ্রি মেস ও সিট খোঁজা' : 'Free Mess & Seat Finder'}
              </span>
            </div>
          </Link>

          <nav className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              to="/find-seat"
              className="hidden min-h-[38px] items-center rounded-xl px-3 text-xs font-semibold text-[#14201A] transition hover:bg-[#EAF4EE] whitespace-nowrap sm:inline-flex"
            >
              {bn ? 'সব সিট' : 'All Seats'}
            </Link>

            <button
              type="button"
              onClick={() => void setLanguage(bn ? 'en' : 'bn')}
              className="inline-flex min-h-[38px] shrink-0 items-center rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-2.5 text-xs font-bold text-[#14201A] transition hover:border-[#0B5D3B]/40 whitespace-nowrap cursor-pointer"
              aria-label={bn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
            >
              {bn ? 'EN' : 'বাংলা'}
            </button>

            <button
              type="button"
              onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] text-[#14201A] transition hover:border-[#0B5D3B]/40 cursor-pointer"
              aria-label={bn ? 'থিম বদলান' : 'Toggle theme'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#F97316]" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <Link
              to={user ? '/app' : '/login'}
              onClick={() => {
                if (!user) {
                  void trackGrowthEvent({ type: 'signup_click', route: '/' });
                }
              }}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 text-xs font-bold text-white transition hover:bg-[#063D27] whitespace-nowrap"
            >
              <span>{user ? (bn ? 'আমার মেস' : 'My Mess') : bn ? 'লগইন' : 'Log in'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-4 pb-16 pt-4 sm:px-6 sm:pt-6">
        {/* Active Member Pinned Card (NO duplicate dashboard!) */}
        {user && activeMess && (
          <section
            aria-label={bn ? 'আপনার সক্রিয় মেস' : 'Your active mess'}
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#0B5D3B]/25 bg-[#EAF4EE] p-4 shadow-sm sm:px-5"
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B5D3B] text-white">
                <Building2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B5D3B]">
                  {bn ? 'আপনার বর্তমান মেস' : 'Your Current Mess'}
                </p>
                <h2 className="truncate text-base font-extrabold text-[#14201A]">
                  {activeMess.name}
                </h2>
                <p className="truncate text-xs text-[#5B6B62]">
                  {[
                    activeMess.area || (bn ? 'বাংলাদেশ' : 'Bangladesh'),
                    activeMess.myRole === 'manager'
                      ? bn
                        ? 'ম্যানেজার'
                        : 'Manager'
                      : bn
                        ? 'সদস্য'
                        : 'Member',
                    bn
                      ? `${activeMess.memberCount} জন সদস্য`
                      : `${activeMess.memberCount} members`,
                  ].join(' · ')}
                </p>
              </div>
            </div>
            <Link
              to="/app"
              className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl bg-[#0B5D3B] px-5 text-xs font-bold text-white transition hover:bg-[#063D27] whitespace-nowrap"
            >
              {bn ? 'মেসে যান' : 'Go to Mess'}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        )}

        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#084C30] to-[#063D27] px-5 py-8 text-white shadow-lg sm:px-10 sm:py-12">
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#F97316]/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 left-10 h-56 w-56 rounded-full bg-emerald-300/10 blur-3xl" />

          <div className="relative lg:grid lg:grid-cols-12 lg:gap-8 lg:items-center space-y-6 lg:space-y-0">
            <div className="lg:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-100">
              <ShieldCheck className="h-4 w-4 text-[#F97316]" />
              <span>
                {loading
                  ? bn
                    ? 'লোড হচ্ছে…'
                    : 'Loading…'
                  : sections.totalVacantSeats > 0
                    ? bn
                      ? `এখনই ${sections.totalVacantSeats}টি প্রকাশিত খালি সিট (${sections.totalPublishedPosts}টি পোস্ট) · সম্পূর্ণ ফ্রি`
                      : `${sections.totalVacantSeats} real vacant seat${sections.totalVacantSeats === 1 ? '' : 's'} across ${sections.totalPublishedPosts} listing${sections.totalPublishedPosts === 1 ? '' : 's'} · 100% Free`
                    : bn
                      ? 'কোনো ভুয়া পোস্ট নেই · সম্পূর্ণ ফ্রি'
                      : 'Zero fake listings · 100% Free'}
              </span>
            </div>

            <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              {bn ? 'মেসের সিট খুঁজুন' : 'Find a Mess Seat'}
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-emerald-50/90 sm:text-base">
              {bn
                ? 'এলাকা অনুযায়ী আসল খালি সিট ও রুম দেখুন, ভাড়া তুলনা করুন এবং নিরাপদে ম্যানেজারের সাথে কথা বলুন — ফোন ও ঠিকানা অনুমোদনের আগে গোপন থাকে।'
                : 'Browse real vacant mess seats and rooms by area, compare monthly rent, and message managers securely — phone and exact address stay private until shared.'}
            </p>

            {/* Big Area Search Form */}
            <form
              onSubmit={handleHeroSearch}
              className="flex flex-col gap-2 rounded-2xl bg-white p-2 shadow-xl sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5B6B62]" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  list="mm-public-area-options"
                  placeholder={
                    bn
                      ? 'এলাকা লিখুন (যেমন: গাজীপুর চৌরাস্তা, সালনা, ভোগড়া)'
                      : 'Search area (e.g. Gazipur Chowrasta, Salna, Bhogra)'
                  }
                  className="min-h-[46px] w-full rounded-xl bg-transparent pl-10 pr-3 text-sm font-medium text-[#14201A] placeholder:text-[#5B6B62] focus:outline-none"
                />
                <datalist id="mm-public-area-options">
                  {AREA_DIRECTORY.filter((a) => isAreaEnabled(a.slug)).map((a) => (
                    <option key={a.slug} value={getAreaLabel(a, lang)} />
                  ))}
                </datalist>
              </div>
              <button
                type="submit"
                className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#F97316] px-6 text-sm font-bold text-white transition hover:bg-orange-600 whitespace-nowrap cursor-pointer"
              >
                <Search className="h-4 w-4" />
                {bn ? 'সিট খুঁজুন' : 'Search Seats'}
              </button>
            </form>

            {/* Popular Area Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-medium text-emerald-100/80">
                {bn ? 'জনপ্রিয় এলাকা:' : 'Popular:'}
              </span>
              {POPULAR_PUBLIC_AREAS.filter((area) => isAreaEnabled(area.slug)).map((area) => {
                const count = areaCounts[area.slug] ?? 0;
                return (
                  <Link
                    key={area.slug}
                    to={`/area/${area.slug}`}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20 whitespace-nowrap"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#F97316]" />
                    <span>{getAreaLabel(area, lang)}</span>
                    {!loading && count > 0 && (
                      <span className="tabular-nums text-emerald-200">
                        ({count})
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
            </div>

            <div className="hidden lg:flex lg:col-span-5 flex-col gap-3 rounded-2xl bg-white/10 border border-white/15 p-5 backdrop-blur-sm">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl bg-white/10 border border-white/10 px-2.5 py-3">
                  <div className="text-2xl font-extrabold text-white tabular-nums">
                    {loading ? '—' : sections.totalVacantSeats}
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-emerald-100/90 leading-snug">
                    {bn ? 'খালি সিট' : 'Open seats'}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/10 px-2.5 py-3">
                  <div className="text-2xl font-extrabold text-white tabular-nums">
                    {loading ? '—' : sections.totalPublishedPosts}
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-emerald-100/90 leading-snug">
                    {bn ? 'প্রকাশিত পোস্ট' : 'Listings'}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/10 px-2.5 py-3">
                  <div className="text-2xl font-extrabold text-white tabular-nums">
                    {loading ? '—' : Object.values(areaCounts).filter((c) => c > 0).length}
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-emerald-100/90 leading-snug">
                    {bn ? 'সক্রিয় এলাকা' : 'Areas'}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1 text-xs text-emerald-50/95">
                <div className="flex items-start gap-2.5 rounded-xl bg-white/8 px-3 py-2.5">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#F97316] mt-0.5" />
                  <span className="leading-snug">
                    {bn
                      ? 'অনুমোদনের আগে ফোন নম্বর ও পূর্ণ ঠিকানা গোপন থাকে।'
                      : 'Phone number and exact address stay hidden until approved.'}
                  </span>
                </div>
                <div className="flex items-start gap-2.5 rounded-xl bg-white/8 px-3 py-2.5">
                  <Building2 className="h-4 w-4 shrink-0 text-emerald-300 mt-0.5" />
                  <span className="leading-snug">
                    {bn
                      ? 'মেসের মিল, বাজার ও হিসাব এক অ্যাপেই — সম্পূর্ণ ফ্রি।'
                      : 'Meals, bazar, and monthly accounts in one free app.'}
                  </span>
                </div>
              </div>

              <Link
                to="/find-seat"
                className="mt-1 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-white text-[#063D27] hover:bg-emerald-50 font-bold text-xs transition whitespace-nowrap"
              >
                <span>{bn ? 'সব খালি সিট দেখুন' : 'Browse all vacant seats'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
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

        {/* Section 1: আপনার এলাকায় খালি সিট */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#14201A] sm:text-2xl">
                <Compass className="h-5 w-5 text-[#0B5D3B]" />
                {bn ? 'আপনার এলাকায় খালি সিট' : 'Vacant Seats in Your Area'}
              </h2>
              <p className="mt-0.5 text-xs text-[#5B6B62] sm:text-sm">
                {bn
                  ? 'এলাকা বেছে এখনকার প্রকাশিত আসল খালি সিটগুলো দেখুন।'
                  : 'Pick an area to inspect real published vacant seats.'}
              </p>
            </div>
            <Link
              to="/areas"
              className="inline-flex min-h-[38px] items-center gap-1 text-xs font-bold text-[#0B5D3B] hover:underline whitespace-nowrap"
            >
              {bn ? 'সব এলাকা দেখুন' : 'All Areas'}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E3E9E4] bg-white px-6 py-10 text-sm font-semibold text-[#5B6B62]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0B5D3B]" />
              <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
            </div>
          ) : loadError && sections.nearbySeats.length === 0 ? null : sections.nearbySeats.length === 0 ? (
            <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-dashed border-[#E3E9E4] bg-white px-6 py-8 text-center sm:flex-row sm:text-left">
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#14201A]">
                  {bn
                    ? `${getAreaLabel(selectedAreaEntry, lang)} এলাকায় এই মুহূর্তে প্রকাশিত খালি সিট নেই`
                    : `No published vacant seats in ${getAreaLabel(selectedAreaEntry, lang)} right now`}
                </p>
                <p className="text-xs text-[#5B6B62]">
                  {bn
                    ? 'আমরা কোনো ভুয়া পোস্ট দেখাই না। নতুন সিট এলে অ্যালার্ট পেতে চালু রাখুন।'
                    : 'We never show fake listings. Turn on an alert to hear when a seat opens.'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenAlert}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#F97316] px-4 text-xs font-bold text-white transition hover:bg-orange-600 whitespace-nowrap cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {bn ? 'সিট অ্যালার্ট চালু করুন' : 'Set Seat Alert'}
                </button>
                <Link
                  to="/areas"
                  className="inline-flex min-h-[42px] items-center rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-4 text-xs font-semibold text-[#14201A] hover:border-[#0B5D3B]/40 whitespace-nowrap"
                >
                  {bn ? 'সব এলাকা দেখুন' : 'All Areas'}
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sections.nearbySeats.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} />
              ))}
            </div>
          )}
        </section>

        {/* Section 2: নতুন পোস্ট */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#14201A] sm:text-2xl">
                <Sparkles className="h-5 w-5 text-[#F97316]" />
                {bn ? 'নতুন পোস্ট' : 'New Posts'}
              </h2>
              <p className="mt-0.5 text-xs text-[#5B6B62] sm:text-sm">
                {bn
                  ? 'ম্যানেজারদের সর্বশেষ প্রকাশিত টু-লেট পোস্টগুলো।'
                  : 'Latest verified to-let listings published by mess managers.'}
              </p>
            </div>
            <Link
              to="/find-seat"
              className="inline-flex min-h-[38px] items-center gap-1 text-xs font-bold text-[#0B5D3B] hover:underline whitespace-nowrap"
            >
              {bn ? 'সব পোস্ট দেখুন' : 'View all posts'}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E3E9E4] bg-white px-6 py-10 text-sm font-semibold text-[#5B6B62]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0B5D3B]" />
              <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
            </div>
          ) : loadError && sections.newPosts.length === 0 ? null : sections.newPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E3E9E4] bg-white px-6 py-10 text-center">
              <Home className="mx-auto mb-2.5 h-8 w-8 text-[#5B6B62] opacity-60" />
              <p className="text-sm font-bold text-[#14201A]">
                {bn
                  ? 'এখনো কোনো প্রকাশিত টু-লেট পোস্ট নেই'
                  : 'No published to-let posts yet'}
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-[#5B6B62]">
                {bn
                  ? 'আপনার মেসে সিট খালি থাকলে প্রথম পোস্টটি দিন — সম্পূর্ণ ফ্রি।'
                  : 'If your mess has a vacant seat, publish the first listing for free.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sections.newPosts.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} />
              ))}
            </div>
          )}
        </section>

        {/* Section 3: শীঘ্রই খালি হবে */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#14201A] sm:text-2xl">
                <CalendarClock className="h-5 w-5 text-[#0B5D3B]" />
                {bn ? 'শীঘ্রই খালি হবে' : 'Available Soon'}
              </h2>
              <p className="mt-0.5 text-xs text-[#5B6B62] sm:text-sm">
                {bn
                  ? 'আসন্ন তারিখ অনুযায়ী আগে থেকে সিট বুকিংয়ের জন্য কথা বলুন।'
                  : 'Upcoming availability dates so you can reach out early.'}
              </p>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E3E9E4] bg-white px-6 py-10 text-sm font-semibold text-[#5B6B62]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0B5D3B]" />
              <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
            </div>
          ) : loadError && sections.soonAvailable.length === 0 ? null : sections.soonAvailable.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E3E9E4] bg-white px-6 py-8 text-center">
              <p className="text-sm font-bold text-[#14201A]">
                {bn
                  ? 'আসন্ন তারিখে খালি হবে এমন কোনো পোস্ট এখনো পাওয়া যায়নি'
                  : 'No upcoming availability posts right now'}
              </p>
              <p className="mt-1 text-xs text-[#5B6B62]">
                {bn
                  ? 'নতুন সিট ছাড়লে এই অংশে স্বয়ংক্রিয়ভাবে দেখা যাবে।'
                  : 'New upcoming openings will appear here automatically.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sections.soonAvailable.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} compact />
              ))}
            </div>
          )}
        </section>

        {/* Section 4: মেস কীভাবে কাজ করে (3 Steps) */}
        <section className="space-y-5">
          <div className="max-w-xl">
            <h2 className="text-xl font-extrabold text-[#14201A] sm:text-2xl">
              {bn ? 'মেস ফ্যামিলি কীভাবে কাজ করে' : 'How MessFamily Works'}
            </h2>
            <p className="mt-1 text-xs text-[#5B6B62] sm:text-sm">
              {bn
                ? 'সিট খোঁজা থেকে শুরু করে প্রতিদিনের মিল ও বাজারের হিসাব — সব এক জায়গায়।'
                : 'From finding a seat to daily meals and bazar accounts — all in one place.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                step: '1',
                icon: MapPin,
                title: bn ? 'এলাকা বাছুন ও সিট দেখুন' : 'Pick Area & Compare',
                desc: bn
                  ? 'গাজীপুর বা ঢাকার এলাকা অনুযায়ী আসল ভাড়া, অগ্রিম, সুবিধা ও খালি হওয়ার তারিখ দেখুন।'
                  : 'Compare real monthly rent, advance, facilities, and move-in dates by area.',
              },
              {
                step: '2',
                icon: MessageCircle,
                title: bn ? 'জিজ্ঞাসা ও নিরাপদ চ্যাট' : 'Enquire & Chat Safely',
                desc: bn
                  ? 'লগইন করে ম্যানেজারের সাথে ১:১ চ্যাট করুন। অনুমোদনের আগে ফোন ও ঠিকানা গোপন থাকে।'
                  : 'Start a private 1:1 chat after login. Phone and exact address stay hidden until shared.',
              },
              {
                step: '3',
                icon: CheckCircle2,
                title: bn ? 'যোগ দিন ও হিসাব রাখুন' : 'Join & Track Easily',
                desc: bn
                  ? 'QR বা ইনভাইট কোডে মেসে যোগ দিন এবং মিল, বাজার ও মাসিক হিসাব ঝামেলামুক্তভাবে দেখুন।'
                  : 'Join via QR or invite code and track meals, bazar expenses, and monthly settlements.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-2xl border border-[#E3E9E4] bg-white p-5 transition hover:border-[#0B5D3B]/30"
                >
                  <div className="mb-3 flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF4EE] text-[#0B5D3B]">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="text-xs font-extrabold tabular-nums text-[#F97316]">
                      {bn ? `ধাপ ${item.step}` : `Step ${item.step}`}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-[#14201A]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5B6B62] sm:text-sm">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 5: Manager CTA */}
        <section className="flex flex-col items-start justify-between gap-5 rounded-3xl border border-[#0B5D3B]/20 bg-[#EAF4EE] p-6 sm:flex-row sm:items-center sm:p-8">
          <div className="max-w-xl space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B]">
              <Users className="h-4 w-4" />
              <span>{bn ? 'মেস ম্যানেজারদের জন্য' : 'For Mess Managers'}</span>
            </div>
            <h2 className="text-xl font-extrabold text-[#14201A] sm:text-2xl">
              {bn
                ? 'আপনার মেসের খালি সিট দিন'
                : 'Post Your Mess Vacant Seat'}
            </h2>
            <p className="text-xs leading-relaxed text-[#5B6B62] sm:text-sm">
              {bn
                ? 'সম্পূর্ণ ফ্রিতে খালি সিট বা রুম প্রকাশ করুন। আপনার ফোন ও পূর্ণ ঠিকানা গোপন রেখে আগ্রহী সদস্যদের সাথে সরাসরি চ্যাট করুন।'
                : 'Publish vacant seats or rooms completely free. Keep your phone and exact address private while chatting with interested seekers.'}
            </p>
          </div>
          <Link
            to={managerCtaTo}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] px-6 text-sm font-bold text-white shadow-sm transition hover:bg-[#063D27] whitespace-nowrap"
          >
            <PlusCircle className="h-4 w-4" />
            {bn ? 'আপনার মেসের খালি সিট দিন' : 'List a Vacant Seat'}
          </Link>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#E3E9E4] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-center text-xs text-[#5B6B62] sm:flex-row sm:px-6 sm:text-left">
          <p className="font-semibold text-[#14201A]">
            {bn ? 'মেস ফ্যামিলি (MessFamily)' : 'MessFamily'} · {bn ? 'বাংলাদেশের মেস সদস্যদের জন্য সম্পূর্ণ ফ্রি' : '100% Free for Bangladesh'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link to="/find-seat" className="hover:text-[#0B5D3B]">
              {bn ? 'সব পোস্ট দেখুন' : 'View all posts'}
            </Link>
            <Link to="/privacy" className="hover:text-[#0B5D3B] whitespace-nowrap">
              {bn ? 'গোপনীয়তা নীতি' : 'Privacy Policy'}
            </Link>
            <Link to="/terms" className="hover:text-[#0B5D3B] whitespace-nowrap">
              {bn ? 'শর্তাবলী' : 'Terms'}
            </Link>
            <Link to={user ? '/app' : '/login'} className="hover:text-[#0B5D3B]">
              {user ? (bn ? 'আমার মেস' : 'My Mess') : bn ? 'লগইন' : 'Log in'}
            </Link>
          </div>
        </div>
        <DevelopedByXadik className="border-t border-[#E3E9E4]/70 dark:border-[#24372D]/70 py-3" />
      </footer>

      {showAlertSheet && user && (
        <SeatAlertSheet
          uid={user.uid}
          lang={lang}
          defaultArea={selectedAreaEntry.nameBn}
          onClose={() => setShowAlertSheet(false)}
        />
      )}
    </div>
  );
};
