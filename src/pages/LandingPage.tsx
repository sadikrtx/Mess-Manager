import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  FileSpreadsheet,
  Home,
  Lock,
  MapPin,
  LogIn,
  MessageCircle,
  PlusCircle,
  Rss,
  Search,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UserSearch,
  Users,
  UtensilsCrossed,
  Wallet,
  BookOpen,
} from 'lucide-react';
import { SeatListingCard, SeatListingCardSkeleton } from '../components/SeatListingCard';
import { SeatAlertSheet } from '../components/SeatAlertSheet';
import { DevelopedByXadik } from '../components/DevelopedByXadik';
import { BrandIcon, BrandLogo } from '../components/BrandLogo';
import { FeedHomeView } from '../components/feed/FeedHomeView';
import {
  GuestFullFooter,
  GuestMessOverviewSections,
} from '../components/feed/GuestMessOverviewSections';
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
import heroRoomImg from '../assets/images/messfamily_hero_room_1798190522554.jpg';
import homeMealImg from '../assets/images/messfamily_home_meal_1798190520261.jpg';

type GenderChoice = 'all' | 'male' | 'female';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, authReady } = useAuth();
  const { activeMess } = useMess();
  const { lang, setLanguage } = usePreferences();
  const { seoConfig, isAreaEnabled } = useSeoConfig();
  const bn = lang !== 'en';

  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Overlapping Search Card state
  const [searchInput, setSearchInput] = useState('');
  const [gender, setGender] = useState<GenderChoice>('all');
  const [budget, setBudget] = useState<string>('');
  const [moveInDate, setMoveInDate] = useState<string>('');

  const [selectedAreaSlug, setSelectedAreaSlug] = useState<string>(
    POPULAR_PUBLIC_AREAS[0]?.slug ?? 'gazipur-chowrasta'
  );
  const [showAlertSheet, setShowAlertSheet] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const bnRef = useRef(bn);
  bnRef.current = bn;

  // Sync preferred default area if signed-in member belongs to a known area
  useEffect(() => {
    if (!activeMess?.area) return;
    const matched = getSlugForAreaName(activeMess.area);
    if (matched) setSelectedAreaSlug(matched);
  }, [activeMess?.area]);

  // Live published public seat listings (strictly public fields)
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
            ? 'এই মুহূর্তে খালি সিটের তালিকা লোড করা যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
            : 'Could not load seat listings right now. Check your connection and try again.'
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

  const activeAreasCount = useMemo(
    () => Object.values(areaCounts).filter((c) => c > 0).length,
    [areaCounts]
  );

  // Credible live-count line only when counts are meaningful (never 0 Areas)
  const hasCredibleLiveSummary =
    !loading && sections.totalVacantSeats > 0 && activeAreasCount >= 2;

  const selectedAreaEntry = useMemo(
    () => AREA_DIRECTORY.find((a) => a.slug === selectedAreaSlug) ?? POPULAR_PUBLIC_AREAS[0],
    [selectedAreaSlug]
  );

  // Primary listing grid: real nearby seats first, fallback to all live published posts (never dead empty box)
  const primaryListings = useMemo(() => {
    if (sections.nearbySeats.length > 0) {
      return { items: sections.nearbySeats.slice(0, 6), isFallback: false };
    }
    if (posts.length > 0) {
      return { items: posts.slice(0, 6), isFallback: true };
    }
    return { items: [] as ToLetPost[], isFallback: false };
  }, [sections.nearbySeats, posts]);

  // Extra sections shown ONLY when non-empty (zero empty sections!)
  const extraNewPosts = useMemo(() => {
    const shownIds = new Set(primaryListings.items.map((p) => p.id));
    return sections.newPosts.filter((p) => !shownIds.has(p.id)).slice(0, 6);
  }, [sections.newPosts, primaryListings.items]);

  const extraSoonPosts = useMemo(() => {
    const shownIds = new Set([
      ...primaryListings.items.map((p) => p.id),
      ...extraNewPosts.map((p) => p.id),
    ]);
    return sections.soonAvailable.filter((p) => !shownIds.has(p.id)).slice(0, 3);
  }, [sections.soonAvailable, primaryListings.items, extraNewPosts]);

  // Area browse grid: real-count areas first, then enabled popular areas (never showing 0 badge!)
  const browseAreas = useMemo(() => {
    const enabled = AREA_DIRECTORY.filter((a) => isAreaEnabled(a.slug));
    const withCounts = enabled.map((a) => ({
      ...a,
      count: areaCounts[a.slug] ?? 0,
    }));
    const sorted = withCounts.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (a.isPopular !== b.isPopular) return a.isPopular ? -1 : 1;
      return a.nameBn.localeCompare(b.nameBn);
    });
    return sorted.slice(0, 8);
  }, [areaCounts, isAreaEnabled]);

  // SEO metadata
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

  // Deduplicated landing visit tracking
  useEffect(() => {
    void trackGrowthEvent({ type: 'visit', route: '/' });
  }, []);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    const params = new URLSearchParams();
    if (budget) params.set('maxRent', budget);
    if (gender !== 'all') params.set('gender', gender);
    if (moveInDate) params.set('moveIn', moveInDate);

    if (q) {
      const matchedArea = getAreaByQuery(q);
      if (matchedArea && !budget && gender === 'all' && !moveInDate) {
        navigate(`/area/${matchedArea.slug}`);
        return;
      }
      params.set('q', q);
    }
    const qs = params.toString();
    navigate(qs ? `/find-seat?${qs}` : '/find-seat');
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

  const faqItems = [
    {
      q: bn
        ? 'আমার ফোন নম্বর ও ঠিকানা কি সবাই দেখতে পাবে?'
        : 'Will my phone number and exact address be public?',
      a: bn
        ? 'না। কোনো পোস্টে ফোন নম্বর বা বাসার পূর্ণ ঠিকানা প্রকাশ্যে দেখানো হয় না। আগ্রহী কেউ লগইন করে চ্যাট রিকোয়েস্ট পাঠালে এবং আপনি অনুমোদন করলেই কেবল যোগাযোগ করতে পারবেন।'
        : 'No. Phone numbers and exact addresses are never shown publicly. Interested seekers send an in-app chat request, and contact details stay hidden until you choose to share them.',
    },
    {
      q: bn
        ? 'সিট খোঁজা বা পোস্ট করতে কি কোনো ফি বা কমিশন লাগে?'
        : 'Is there any fee or commission to find or list a seat?',
      a: bn
        ? 'একদমই না। মেস ফ্যামিলি বাংলাদেশের ছাত্র ও চাকরিজীবীদের জন্য ১০০% ফ্রি। কোনো ব্রোকার, কোনো কমিশন বা লুকানো চার্জ নেই।'
        : 'Not at all. MessFamily is 100% free for students and working members across Bangladesh — zero broker fees, commissions, or hidden charges.',
    },
    {
      q: bn
        ? 'কিভাবে একটি মেসে যোগ দেবো ও হিসাব দেখবো?'
        : 'How do I join a mess and track meals & accounts?',
      a: bn
        ? 'ম্যানেজারের সাথে কথা বলে সিট চূড়ান্ত হলে ইনভাইট লিংক বা QR কোডে মেসে যোগ দিন। এরপর প্রতিদিনের মিল, বাজার ও মাসের চূড়ান্ত হিসাব অ্যাপ থেকেই স্বচ্ছভাবে দেখতে পারবেন।'
        : 'Once confirmed with the manager, join via invite link or QR code. You can then view daily meals, bazar entries, and monthly settlements transparently.',
    },
    {
      q: bn
        ? 'ভুয়া পোস্ট বা সমস্যা হলে কী করবো?'
        : 'What should I do if I see a fake or suspicious listing?',
      a: bn
        ? 'প্রতিটি পোস্টের পাশে রিপোর্ট অপশন রয়েছে। সন্দেহজনক পোস্ট রিপোর্ট করলে অ্যাডমিন টিম দ্রুত যাচাই করে ব্যবস্থা নেয়।'
        : 'Every listing has a report option. Reported posts are reviewed by our moderation team and removed if they violate guidelines.',
    },
  ];

  const trustPillars = [
    {
      icon: BadgeCheck,
      title: bn ? '১০০% ফ্রি' : '100% Free',
      sub: bn ? 'সদস্য ও ম্যানেজার সবার জন্য' : 'Free for seekers & managers',
    },
    {
      icon: Wallet,
      title: bn ? 'কমিশন নেই' : 'Zero Commission',
      sub: bn ? 'সরাসরি ম্যানেজারের সাথে কথা' : 'No middlemen or brokers',
    },
    {
      icon: Lock,
      title: bn ? 'নম্বর গোপন' : 'Private Contact',
      sub: bn ? 'অনুমোদনের আগে নিরাপদ' : 'Hidden until you approve',
    },
    {
      icon: ShieldCheck,
      title: bn ? 'ভুয়া পোস্ট নয়' : 'Real Listings Only',
      sub: bn ? 'যাচাই ও রিপোর্ট মডারেশন' : 'Moderated mess seats',
    },
  ];

  // Logged-out pre-login experience: clean frosted-glass Facebook-style trending guest feed (ONE header Sign in button)
  if (authReady && !user) {
    return (
      <div className="relative overflow-x-clip min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F3F7F4] dark:bg-[#0D1411] text-[#14201A] dark:text-[#EDF3EF] flex flex-col">
        {/* Ambient emerald & warm amber mesh backdrop for luminous glass cards */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_65%_50%_at_10%_0%,rgba(11,93,59,0.12),transparent_60%),radial-gradient(ellipse_55%_45%_at_92%_8%,rgba(249,115,22,0.09),transparent_55%),radial-gradient(ellipse_60%_50%_at_50%_100%,rgba(11,93,59,0.08),transparent_65%)] dark:bg-[radial-gradient(ellipse_65%_50%_at_10%_0%,rgba(16,185,129,0.11),transparent_60%),radial-gradient(ellipse_55%_45%_at_92%_8%,rgba(249,115,22,0.07),transparent_55%)]"
        />

        <header className="sticky top-[var(--env-bar-height)] z-40 h-14 sm:h-16 bg-white/72 dark:bg-[#131F19]/72 backdrop-blur-xl border-b border-white/75 dark:border-white/10 shadow-[0_2px_18px_rgba(11,93,59,0.05)]">
          <div className="h-full max-w-[1280px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-2">
            <Link
              to="/"
              className="shrink-0 min-h-[44px] flex items-center whitespace-nowrap"
            >
              <BrandLogo size="sm" />
            </Link>

            <nav className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Link
                to="/app/feed?tab=seat"
                className="hidden lg:inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] whitespace-nowrap transition-colors"
              >
                {bn ? 'সিট খালি' : 'Seats'}
              </Link>
              <a
                href="#features"
                className="hidden lg:inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] whitespace-nowrap transition-colors"
              >
                {bn ? 'ফিচারসমূহ' : 'Features'}
              </a>
              <Link
                to="/areas"
                className="hidden lg:inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] whitespace-nowrap transition-colors"
              >
                {bn ? 'এলাকা' : 'Areas'}
              </Link>
              <button
                type="button"
                onClick={() => void setLanguage(bn ? 'en' : 'bn')}
                className="min-h-[34px] sm:min-h-[40px] px-2 sm:px-3 rounded-xl border border-white/80 dark:border-white/15 bg-white/70 dark:bg-[#1B2B23]/70 text-[11px] sm:text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] whitespace-nowrap shrink-0 cursor-pointer"
                aria-label={bn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
              >
                {bn ? 'EN' : 'বাংলা'}
              </button>
              <Link
                to="/demo"
                className="hidden sm:inline-flex min-h-[40px] px-3.5 rounded-xl border border-[#F97316]/45 bg-[#FFF7ED] dark:bg-[#2F1D10]/70 hover:bg-[#FFEDD5] text-[#C2410C] dark:text-[#FDBA74] text-sm font-bold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <span>{bn ? 'ডেমো দেখুন' : 'View Demo'}</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  void trackGrowthEvent({ type: 'signup_click', route: '/' });
                  navigate('/login?next=%2Fapp%2Ffeed');
                }}
                className="min-h-[34px] sm:min-h-[40px] px-2 sm:px-3.5 rounded-xl border border-[#0B5D3B]/30 bg-white/85 dark:bg-[#173025]/85 text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] sm:text-sm font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                <span>{bn ? 'সাইন ইন' : 'Sign in'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void trackGrowthEvent({ type: 'signup_click', route: '/' });
                  navigate('/login?mode=signup&next=%2Fapp%2Ffeed');
                }}
                className="min-h-[34px] sm:min-h-[40px] px-2 sm:px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-[11px] sm:text-sm font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 shadow-[0_4px_14px_rgba(11,93,59,0.22)] cursor-pointer transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                <span>{bn ? 'অ্যাকাউন্ট খুলুন' : 'Sign up'}</span>
              </button>
            </nav>
          </div>
        </header>

        <main className="relative z-10 flex-1 w-full max-w-[1060px] mx-auto px-3 sm:px-5 lg:px-6 pt-3 sm:pt-4 pb-2">
          <div className="sm:hidden mb-3 flex items-center justify-between gap-2 rounded-xl bg-[#FFF7ED] dark:bg-[#2F1D10]/70 border border-[#F97316]/30 px-3 py-2">
            <span className="text-[12px] font-semibold text-[#14201A] dark:text-[#EDF3EF] truncate">
              {bn ? 'লগইন ছাড়াই আসল অ্যাপটি দেখুন' : 'Try the real app without signing up'}
            </span>
            <Link
              to="/demo"
              className="shrink-0 min-h-[34px] px-3 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center whitespace-nowrap transition-colors"
            >
              {bn ? 'ডেমো দেখুন' : 'View Demo'}
            </Link>
          </div>
          <FeedHomeView />
        </main>

        {/* Detailed MessFamily overview, interactive preview, features, comparison, areas, FAQ */}
        <div className="relative z-10">
          <GuestMessOverviewSections
            onOpenAuth={(mode) => {
              void trackGrowthEvent({ type: 'signup_click', route: '/' });
              navigate(
                mode === 'signup'
                  ? '/login?mode=signup&next=%2Fapp%2Ffeed'
                  : '/login?next=%2Fapp%2Ffeed'
              );
            }}
          />

          {/* Rich Multi-Column Footer (single DevelopedByXadik credit) */}
          <GuestFullFooter mobileBottomNavOffset />
        </div>

        {/* Mobile Guest Bottom Navigation */}
        <nav
          aria-label={bn ? 'পাবলিক নেভিগেশন' : 'Public navigation'}
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/80 dark:bg-[#131F19]/80 backdrop-blur-xl border-t border-white/75 dark:border-white/10 pb-safe"
        >
          <div className="grid grid-cols-5 h-16">
            {[
              {
                id: 'feed',
                label: bn ? 'ফিড' : 'Feed',
                icon: Rss,
                active: true,
                onClick: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
              },
              {
                id: 'seat',
                label: bn ? 'সিট খালি' : 'Seats',
                icon: Building2,
                active: false,
                onClick: () => navigate('/app/feed?tab=seat'),
              },
              {
                id: 'looking',
                label: bn ? 'সিট চাই' : 'Looking',
                icon: UserSearch,
                active: false,
                onClick: () => navigate('/app/feed?tab=looking'),
              },
              {
                id: 'guide',
                label: bn ? 'ফিচার' : 'About',
                icon: BookOpen,
                active: false,
                onClick: () => {
                  const el = document.getElementById('about-messfamily');
                  if (el) el.scrollIntoView({ behavior: 'smooth' });
                  else navigate('/app/feed?guide=1');
                },
              },
              {
                id: 'signin',
                label: bn ? 'সাইন ইন' : 'Sign in',
                icon: LogIn,
                active: false,
                onClick: () => navigate('/login?next=%2Fapp%2Ffeed'),
              },
            ].map(({ id, label, icon: Icon, active, onClick }) => (
              <button
                key={id}
                type="button"
                onClick={onClick}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                <span className="text-[11px] font-semibold leading-tight whitespace-nowrap truncate max-w-full">
                  {label}
                </span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] font-sans pb-20 md:pb-0">
      {/* 1. Slim Sticky Header: logo + Bangla/EN + Sign in / My Mess */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-14 sm:h-16 border-b border-[#E3E9E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
          >
            <BrandIcon className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" />
            <span className="text-[15px] sm:text-base font-extrabold tracking-tight text-[#063D27]">
              {bn ? 'মেস ফ্যামিলি' : 'MessFamily'}
            </span>
          </Link>

          <nav className="flex shrink-0 items-center gap-2">
            <Link
              to="/find-seat"
              className="hidden sm:inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-[#14201A] hover:bg-[#EAF4EE] transition-colors whitespace-nowrap"
            >
              {bn ? 'সিট খুঁজুন' : 'Find Seats'}
            </Link>
            <Link
              to="/areas"
              className="hidden md:inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-[#14201A] hover:bg-[#EAF4EE] transition-colors whitespace-nowrap"
            >
              {bn ? 'এলাকা' : 'Areas'}
            </Link>
            <button
              type="button"
              onClick={() => void setLanguage(bn ? 'en' : 'bn')}
              className="inline-flex min-h-[40px] shrink-0 items-center rounded-xl border border-[#DCE5DF] bg-[#F7F8F5] px-3 text-xs font-bold text-[#14201A] hover:border-[#0B5D3B]/40 transition-colors whitespace-nowrap cursor-pointer"
              aria-label={bn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
            >
              {bn ? 'EN' : 'বাংলা'}
            </button>
            {user ? (
              <Link
                to="/app"
                className="inline-flex min-h-[38px] sm:min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 sm:px-4 text-xs sm:text-sm font-bold text-white hover:bg-[#063D27] transition-colors whitespace-nowrap"
              >
                <span>{bn ? 'আমার মেস' : 'My Mess'}</span>
              </Link>
            ) : (
              <>
                <Link
                  to="/demo"
                  className="hidden sm:inline-flex min-h-[40px] shrink-0 items-center rounded-xl border border-[#F97316]/45 bg-[#FFF7ED] px-3.5 text-sm font-bold text-[#C2410C] hover:bg-[#FFEDD5] transition-colors whitespace-nowrap"
                >
                  {bn ? 'ডেমো দেখুন' : 'View Demo'}
                </Link>
                <Link
                  to="/login?next=%2Fapp%2Ffeed"
                  onClick={() => void trackGrowthEvent({ type: 'signup_click', route: '/' })}
                  className="inline-flex min-h-[36px] sm:min-h-[40px] shrink-0 items-center rounded-xl border border-[#0B5D3B]/30 bg-white px-2.5 sm:px-3.5 text-[11px] sm:text-sm font-bold text-[#0B5D3B] hover:bg-[#EAF4EE] transition-colors whitespace-nowrap"
                >
                  {bn ? 'সাইন ইন' : 'Sign in'}
                </Link>
                <Link
                  to="/login?mode=signup&next=%2Fapp%2Ffeed"
                  onClick={() => void trackGrowthEvent({ type: 'signup_click', route: '/' })}
                  className="inline-flex min-h-[36px] sm:min-h-[40px] shrink-0 items-center rounded-xl bg-[#0B5D3B] px-2.5 sm:px-3.5 text-[11px] sm:text-sm font-bold text-white hover:bg-[#063D27] transition-colors whitespace-nowrap"
                >
                  {bn ? 'অ্যাকাউন্ট খুলুন' : 'Sign up'}
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Signed-in Mess: Compact One-Line Strip (never steals first screen!) */}
      {user && activeMess && (
        <div className="bg-[#EAF4EE] border-b border-[#CFE2D7]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
              <Building2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
              <span className="truncate font-bold text-[#063D27]">
                {activeMess.name}
              </span>
              <span className="hidden sm:inline text-[#4D6357] truncate">
                · {activeMess.myRole === 'manager' ? (bn ? 'ম্যানেজার' : 'Manager') : (bn ? 'সদস্য' : 'Member')}
              </span>
            </div>
            <Link
              to="/app"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#0B5D3B] hover:underline whitespace-nowrap"
            >
              <span>{bn ? 'হিসাব দেখুন' : 'Open Mess'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* 2. Full-Bleed Warm Hero with Real Room Photograph & App Preview */}
      <section className="relative overflow-hidden bg-[#063D27] text-white">
        <img
          src={heroRoomImg}
          alt={bn ? 'পরিচ্ছন্ন আধুনিক মেস রুম' : 'Clean modern shared student room in Dhaka'}
          className="absolute inset-0 h-full w-full object-cover object-center opacity-30 sm:opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#063D27]/88 via-[#0B5D3B]/80 to-[#063D27]/95 lg:bg-gradient-to-r lg:from-[#063D27]/95 lg:via-[#0B5D3B]/82 lg:to-[#063D27]/45" />

        <div className="relative mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6 sm:pb-24 sm:pt-12 lg:px-8 lg:pb-28 lg:pt-14">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            {/* Left Copy */}
            <div className="lg:col-span-7 space-y-3.5 sm:space-y-4">
              {hasCredibleLiveSummary && (
                <p className="text-xs sm:text-sm font-semibold text-emerald-200 tabular-nums">
                  {bn
                    ? `এখনই ${sections.totalVacantSeats}টি খালি সিট · ${activeAreasCount}টি এলাকায়`
                    : `${sections.totalVacantSeats} open seats across ${activeAreasCount} areas`}
                </p>
              )}

              <h1 className="text-[28px] leading-[1.22] font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-white">
                {bn ? 'পছন্দের এলাকায় মেস সিট খুঁজুন' : 'Find Your Ideal Mess Seat'}
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-emerald-50/90 sm:text-base lg:text-lg">
                {bn
                  ? 'আসল ভাড়া ও সুবিধা দেখে নিরাপদে ম্যানেজারের সাথে কথা বলুন — অনুমোদনের আগে ফোন নম্বর ও পূর্ণ ঠিকানা গোপন থাকে।'
                  : 'Compare real rent and facilities, then message managers privately — your phone and exact address stay hidden until approved.'}
              </p>

              {!user && (
                <div className="pt-1 flex items-center gap-2.5 flex-wrap">
                  <Link
                    to="/demo"
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/35 bg-white/15 hover:bg-white/25 px-4 text-sm font-bold text-white backdrop-blur-sm transition-colors whitespace-nowrap"
                  >
                    <span>{bn ? 'ডেমো দেখুন' : 'View Demo'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              )}
            </div>

            {/* Right Desktop Visual: Real Room Photo + Meal/Bazar/Hisab App Preview */}
            <div className="hidden lg:block lg:col-span-5">
              <div className="relative mx-auto max-w-md">
                <div className="overflow-hidden rounded-3xl border border-white/20 bg-white/10 shadow-2xl backdrop-blur-sm">
                  <img
                    src={heroRoomImg}
                    alt={bn ? 'সাজানো গোছানো মেস রুম' : 'Bright tidy mess room'}
                    className="h-56 w-full object-cover"
                  />
                  <div className="bg-white p-4 text-[#14201A]">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-extrabold text-[#063D27] inline-flex items-center gap-1.5">
                        <UtensilsCrossed className="h-3.5 w-3.5 text-[#F97316]" />
                        {bn ? 'মেসের মিল, বাজার ও হিসাব এক অ্যাপে' : 'Meals, bazar & hisab in one app'}
                      </span>
                      <span className="text-[11px] font-bold text-[#0B5D3B]">
                        {bn ? 'লাইভ' : 'Live'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl bg-[#F7F8F5] p-2.5 text-center">
                        <p className="text-[10px] font-semibold text-[#5B6B62]">
                          {bn ? 'মিল এন্ট্রি' : 'Meals'}
                        </p>
                        <p className="text-xs font-extrabold text-[#0B5D3B] mt-0.5">
                          {bn ? 'স্বচ্ছ' : 'Clear'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#F7F8F5] p-2.5 text-center">
                        <p className="text-[10px] font-semibold text-[#5B6B62]">
                          {bn ? 'বাজার' : 'Bazar'}
                        </p>
                        <p className="text-xs font-extrabold text-[#14201A] mt-0.5">
                          {bn ? 'নোটবুক' : 'Tracked'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#FFF7ED] p-2.5 text-center">
                        <p className="text-[10px] font-semibold text-[#9A3412]">
                          {bn ? 'হিসাব' : 'Hisab'}
                        </p>
                        <p className="text-xs font-extrabold text-[#F97316] mt-0.5">
                          {bn ? 'স্বয়ংক্রিয়' : 'Auto'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Overlapping Search Card (Straddling Hero Bottom) */}
      <section className="relative z-10 mx-auto -mt-14 max-w-7xl px-4 sm:-mt-16 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#E3E9E4] bg-white p-4 shadow-xl sm:p-5 lg:p-6">
          <form onSubmit={handleHeroSearch} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
              {/* Area Input */}
              <div className="lg:col-span-4">
                <label
                  htmlFor="landing-area-input"
                  className="mb-1 block text-xs font-bold text-[#14201A]"
                >
                  {bn ? 'এলাকা' : 'Area'}
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#F97316]" />
                  <input
                    id="landing-area-input"
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    list="mf-landing-areas"
                    placeholder={
                      bn
                        ? 'যেমন: গাজীপুর, সালনা, ভোগড়া'
                        : 'e.g. Gazipur, Salna, Bhogra'
                    }
                    className="h-12 w-full rounded-xl border border-[#D8E2DC] bg-[#F7F8F5] pl-9 pr-3 text-sm font-medium text-[#14201A] placeholder:text-[#66786E] focus:border-[#0B5D3B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/15"
                  />
                  <datalist id="mf-landing-areas">
                    {AREA_DIRECTORY.filter((a) => isAreaEnabled(a.slug)).map((a) => (
                      <option key={a.slug} value={getAreaLabel(a, lang)} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Gender Choice: ছেলে / মেয়ে / সব */}
              <div className="lg:col-span-3">
                <span className="mb-1 block text-xs font-bold text-[#14201A]">
                  {bn ? 'মেসের ধরন' : 'Preference'}
                </span>
                <div className="grid h-12 grid-cols-3 rounded-xl border border-[#D8E2DC] bg-[#F7F8F5] p-1">
                  {(
                    [
                      { id: 'male', label: bn ? 'ছেলে' : 'Male' },
                      { id: 'female', label: bn ? 'মেয়ে' : 'Female' },
                      { id: 'all', label: bn ? 'সব' : 'All' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setGender(opt.id)}
                      className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        gender === opt.id
                          ? 'bg-[#0B5D3B] text-white shadow-xs'
                          : 'text-[#4B5F54] hover:text-[#14201A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Budget */}
              <div className="lg:col-span-2">
                <label
                  htmlFor="landing-budget"
                  className="mb-1 block text-xs font-bold text-[#14201A]"
                >
                  {bn ? 'সর্বোচ্চ ভাড়া' : 'Max Budget'}
                </label>
                <select
                  id="landing-budget"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="h-12 w-full rounded-xl border border-[#D8E2DC] bg-[#F7F8F5] px-3 text-sm font-medium text-[#14201A] focus:border-[#0B5D3B] focus:bg-white focus:outline-none"
                >
                  <option value="">{bn ? 'যেকোনো বাজেট' : 'Any budget'}</option>
                  <option value="3000">{bn ? '৳৩,০০০ এর মধ্যে' : 'Up to ৳3,000'}</option>
                  <option value="4500">{bn ? '৳৪,৫০০ এর মধ্যে' : 'Up to ৳4,500'}</option>
                  <option value="6000">{bn ? '৳৬,০০০ এর মধ্যে' : 'Up to ৳6,000'}</option>
                  <option value="8000">{bn ? '৳৮,০০০ এর মধ্যে' : 'Up to ৳8,000'}</option>
                  <option value="12000">{bn ? '৳১২,০০০+' : '৳12,000+'}</option>
                </select>
              </div>

              {/* Move-in Date */}
              <div className="lg:col-span-3">
                <label
                  htmlFor="landing-movein"
                  className="mb-1 block text-xs font-bold text-[#14201A]"
                >
                  {bn ? 'উঠার তারিখ' : 'Move-in Date'}
                </label>
                <div className="relative">
                  <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5B6B62]" />
                  <input
                    id="landing-movein"
                    type="date"
                    value={moveInDate}
                    onChange={(e) => setMoveInDate(e.target.value)}
                    className="h-12 w-full rounded-xl border border-[#D8E2DC] bg-[#F7F8F5] pl-9 pr-3 text-sm font-medium text-[#14201A] focus:border-[#0B5D3B] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* ONE Primary CTA — Full-Width Orange Button */}
            <button
              type="submit"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] px-6 text-sm sm:text-base font-extrabold text-white shadow-sm transition hover:bg-[#EA650D] cursor-pointer"
            >
              <Search className="h-4 w-4 sm:h-5 sm:w-5" />
              <span>{bn ? 'সিট খুঁজুন' : 'Search Seats'}</span>
            </button>
          </form>

          {/* Horizontal Scrollable Popular Area Chips */}
          <div className="mt-3.5 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <span className="shrink-0 text-xs font-bold text-[#5B6B62]">
              {bn ? 'জনপ্রিয়:' : 'Popular:'}
            </span>
            {POPULAR_PUBLIC_AREAS.filter((area) => isAreaEnabled(area.slug)).map((area) => {
              const count = areaCounts[area.slug] ?? 0;
              return (
                <Link
                  key={area.slug}
                  to={`/area/${area.slug}`}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-xs font-semibold text-[#14201A] transition hover:border-[#0B5D3B] hover:bg-[#EAF4EE] whitespace-nowrap"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#F97316]" />
                  <span>{getAreaLabel(area, lang)}</span>
                  {!loading && count > 0 && (
                    <span className="font-bold text-[#0B5D3B] tabular-nums">({count})</span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-12 px-4 py-8 sm:space-y-14 sm:px-6 sm:py-10 lg:px-8">
        {/* 4. Trust Strip (Replaces broken 1/1/0 Areas counters!) */}
        <section
          aria-label={bn ? 'কেন মেস ফ্যামিলি নিরাপদ' : 'Why MessFamily is trusted'}
          className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
        >
          {trustPillars.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-center gap-3 rounded-2xl border border-[#E3E9E4] bg-white p-3.5 sm:p-4"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF4EE] text-[#0B5D3B]">
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-[#14201A] leading-tight">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-[#5B6B62] truncate mt-0.5">
                    {item.sub}
                  </p>
                </div>
              </div>
            );
          })}
        </section>

        {/* Load Error Banner */}
        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white cursor-pointer"
            >
              {bn ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        )}

        {/* 5. Photo-First Seat Listings (with nearby fallback — never dead empty grid!) */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#14201A] sm:text-2xl">
                <Compass className="h-5 w-5 text-[#0B5D3B]" />
                <span>
                  {primaryListings.isFallback
                    ? bn
                      ? 'এখনকার প্রকাশিত খালি সিট'
                      : 'Latest Available Seats'
                    : bn
                      ? `${getAreaLabel(selectedAreaEntry, lang)} এলাকায় খালি সিট`
                      : `Open Seats in ${getAreaLabel(selectedAreaEntry, lang)}`}
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-[#5B6B62] sm:text-sm">
                {primaryListings.isFallback
                  ? bn
                    ? `${getAreaLabel(selectedAreaEntry, lang)} এলাকায় এই মুহূর্তে নতুন সিট না থাকায় কাছাকাছি ও অন্যান্য এলাকার আসল পোস্ট দেখানো হচ্ছে।`
                    : `No openings in ${getAreaLabel(selectedAreaEntry, lang)} right now — showing verified listings from other areas.`
                  : bn
                    ? 'ভাড়া, অগ্রিম, সুবিধা ও উঠার তারিখ দেখে সরাসরি নিরাপদে যোগাযোগ করুন।'
                    : 'Compare rent, advance, facilities, and move-in dates directly.'}
              </p>
            </div>
            <Link
              to="/find-seat"
              className="inline-flex min-h-[40px] items-center gap-1 text-xs sm:text-sm font-bold text-[#0B5D3B] hover:underline whitespace-nowrap"
            >
              <span>{bn ? 'সব সিট দেখুন' : 'View all seats'}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <SeatListingCardSkeleton key={i} />
              ))}
            </div>
          ) : primaryListings.items.length === 0 ? (
            <div className="flex flex-col items-center justify-between gap-4 rounded-3xl border border-[#DCE5DF] bg-white p-6 text-center sm:flex-row sm:p-8 sm:text-left">
              <div className="space-y-1">
                <p className="text-base font-extrabold text-[#14201A]">
                  {bn
                    ? 'এই মুহূর্তে কোনো প্রকাশিত খালি সিট নেই'
                    : 'No published seats right now'}
                </p>
                <p className="text-xs text-[#5B6B62] sm:text-sm max-w-lg">
                  {bn
                    ? 'আমরা কোনো ভুয়া পোস্ট দেখাই না। নতুন সিট ছাড়লেই সবার আগে জানতে অ্যালার্ট চালু রাখুন।'
                    : 'We never show fake listings. Turn on an alert to be notified when a real seat opens.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenAlert}
                className="inline-flex min-h-[46px] shrink-0 items-center gap-2 rounded-xl bg-[#0B5D3B] px-5 text-sm font-bold text-white hover:bg-[#063D27] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4 text-[#F97316]" />
                <span>{bn ? 'সিট অ্যালার্ট চালু করুন' : 'Set Seat Alert'}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {primaryListings.items.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} />
              ))}
            </div>
          )}
        </section>

        {/* Hide zero-item sections completely! Only render when real posts exist */}
        {!loading && extraNewPosts.length > 0 && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#14201A] sm:text-2xl">
                <Sparkles className="h-5 w-5 text-[#F97316]" />
                <span>{bn ? 'সর্বশেষ যোগ হওয়া সিট' : 'Newly Listed Seats'}</span>
              </h2>
              <Link
                to="/find-seat"
                className="inline-flex min-h-[38px] items-center gap-1 text-xs font-bold text-[#0B5D3B] hover:underline whitespace-nowrap"
              >
                <span>{bn ? 'আরও দেখুন' : 'See more'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {extraNewPosts.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} />
              ))}
            </div>
          </section>
        )}

        {!loading && extraSoonPosts.length > 0 && (
          <section className="space-y-4">
            <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#14201A] sm:text-2xl">
              <CalendarClock className="h-5 w-5 text-[#0B5D3B]" />
              <span>{bn ? 'শীঘ্রই খালি হবে' : 'Available Soon'}</span>
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {extraSoonPosts.map((post) => (
                <SeatListingCard key={post.id} post={post} lang={lang} compact />
              ))}
            </div>
          </section>
        )}

        {/* 6. Area Browse Grid (real counts where >0, zero fake 0 badges!) */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-extrabold text-[#14201A] sm:text-2xl">
                {bn ? 'এলাকা অনুযায়ী খুঁজুন' : 'Browse by Area'}
              </h2>
              <p className="mt-0.5 text-xs text-[#5B6B62] sm:text-sm">
                {bn
                  ? 'আপনার বিশ্ববিদ্যালয় বা অফিসের কাছের এলাকা বেছে নিন।'
                  : 'Explore mess seats near your campus or workplace.'}
              </p>
            </div>
            <Link
              to="/areas"
              className="inline-flex min-h-[40px] items-center gap-1 text-xs sm:text-sm font-bold text-[#0B5D3B] hover:underline whitespace-nowrap"
            >
              <span>{bn ? 'সব এলাকা' : 'All Areas'}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {browseAreas.map((area) => (
              <Link
                key={area.slug}
                to={`/area/${area.slug}`}
                className="group flex min-h-[76px] items-center justify-between gap-2 rounded-2xl border border-[#E3E9E4] bg-white p-4 transition hover:border-[#0B5D3B] hover:shadow-sm"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-[#14201A] group-hover:text-[#0B5D3B]">
                    {getAreaLabel(area, lang)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-[#5B6B62] tabular-nums">
                    {!loading && area.count > 0
                      ? bn
                        ? `${area.count}টি খালি সিট`
                        : `${area.count} open seat${area.count === 1 ? '' : 's'}`
                      : bn
                        ? 'অ্যালার্ট চালু করুন'
                        : 'Set alert'}
                  </p>
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F7F8F5] text-[#0B5D3B] group-hover:bg-[#0B5D3B] group-hover:text-white transition-colors">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* 7. How It Works — With Realistic Phone-Screen Mockups & Meal Photo */}
        <section className="space-y-6">
          <div className="max-w-2xl">
            <h2 className="text-xl font-extrabold text-[#14201A] sm:text-2xl lg:text-3xl">
              {bn ? 'সিট খোঁজা থেকে মেসের হিসাব — সহজ ৩ ধাপ' : 'From Seat Search to Mess Accounts in 3 Steps'}
            </h2>
            <p className="mt-1 text-xs text-[#5B6B62] sm:text-sm">
              {bn
                ? 'খাতা-কলমের ঝামেলা বাদ দিন। এক অ্যাপেই সিট, প্রতিদিনের মিল, বাজার ও মাসের চূড়ান্ত হিসাব।'
                : 'Ditch paper notebooks. Manage seats, daily meals, bazar, and monthly balances in one app.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {/* Phone Mockup 1: Search & Chat */}
            <article className="flex flex-col rounded-3xl border border-[#E3E9E4] bg-white p-5">
              <div className="mb-4 overflow-hidden rounded-2xl border border-[#DCE5DF] bg-[#F7F8F5] p-3">
                <div className="mb-2 flex items-center justify-between text-[10px] font-bold text-[#063D27]">
                  <span>{bn ? 'মেস সিট' : 'Seat Match'}</span>
                  <span className="text-[#F97316]">{bn ? 'নম্বর গোপন' : 'Private'}</span>
                </div>
                <div className="rounded-xl bg-white p-2.5 shadow-xs space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EAF4EE] text-[#0B5D3B]">
                      <MapPin className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-bold text-[#14201A]">
                        {bn ? 'পছন্দের এলাকা ও বাজেট' : 'Area & budget filter'}
                      </p>
                      <p className="text-[10px] text-[#5B6B62]">
                        {bn ? 'সরাসরি ১:১ নিরাপদ চ্যাট' : 'Direct 1:1 safe chat'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-[#EAF4EE] px-2.5 py-1.5 text-[10px] font-semibold text-[#063D27]">
                    <MessageCircle className="h-3 w-3 shrink-0" />
                    <span>{bn ? '“সিটটি আগামী মাস থেকে খালি?”' : '“Available next month?”'}</span>
                  </div>
                </div>
              </div>
              <span className="text-xs font-extrabold text-[#F97316]">{bn ? 'ধাপ ১' : 'Step 1'}</span>
              <h3 className="mt-1 text-base font-extrabold text-[#14201A]">
                {bn ? 'সিট খুঁজুন ও নিরাপদে কথা বলুন' : 'Search & Chat Safely'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5B6B62]">
                {bn
                  ? 'এলাকা, বাজেট ও মেসের ধরন মিলিয়ে আসল সিট দেখুন। অনুমোদনের আগে নম্বর গোপন থাকে।'
                  : 'Filter by area, budget, and preference. Contact details remain hidden until approved.'}
              </p>
            </article>

            {/* Phone Mockup 2: Warm Meal & Bazar Screen */}
            <article className="flex flex-col rounded-3xl border border-[#E3E9E4] bg-white p-5">
              <div className="mb-4 overflow-hidden rounded-2xl border border-[#DCE5DF] bg-[#F7F8F5] p-2.5">
                <img
                  src={homeMealImg}
                  alt={bn ? 'ঘরোয়া মেসের খাবার' : 'Fresh homemade Bangladeshi mess meal'}
                  className="h-24 w-full rounded-xl object-cover"
                />
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
                  <div className="rounded-lg bg-white px-2 py-1.5 font-bold text-[#063D27] text-center">
                    {bn ? 'প্রতিদিনের মিল অন/অফ' : 'Daily meal on/off'}
                  </div>
                  <div className="rounded-lg bg-white px-2 py-1.5 font-bold text-[#F97316] text-center">
                    {bn ? 'বাজার হিসাব নোট' : 'Bazar expense log'}
                  </div>
                </div>
              </div>
              <span className="text-xs font-extrabold text-[#F97316]">{bn ? 'ধাপ ২' : 'Step 2'}</span>
              <h3 className="mt-1 text-base font-extrabold text-[#14201A]">
                {bn ? 'মিল ও বাজার সহজেই রাখুন' : 'Track Meals & Bazar'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5B6B62]">
                {bn
                  ? 'QR বা ইনভাইট কোডে মেসে যোগ দিন। প্রতিদিনের মিল, বাজার ও জমা টাকা সবাই সাথে সাথে দেখতে পারে।'
                  : 'Join via QR or invite code. Everyone sees daily meals, bazar costs, and deposits in real time.'}
              </p>
            </article>

            {/* Phone Mockup 3: Transparent Hisab */}
            <article className="flex flex-col rounded-3xl border border-[#E3E9E4] bg-white p-5">
              <div className="mb-4 overflow-hidden rounded-2xl border border-[#DCE5DF] bg-[#0B5D3B] p-3 text-white">
                <div className="flex items-center justify-between text-[10px] font-semibold text-emerald-100 mb-2">
                  <span className="inline-flex items-center gap-1">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#F97316]" />
                    {bn ? 'মাসিক হিসাব সারাংশ' : 'Monthly Summary'}
                  </span>
                  <span>{bn ? 'স্বচ্ছ' : 'Clear'}</span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between rounded-lg bg-white/12 px-2.5 py-1.5">
                    <span>{bn ? 'মিল রেট হিসাব' : 'Auto meal rate'}</span>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-white/12 px-2.5 py-1.5">
                    <span>{bn ? 'কে কত পাবে / দেবে' : 'Due & refund sheet'}</span>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-white/12 px-2.5 py-1.5">
                    <span>{bn ? 'পিডিএফ রিপোর্ট' : 'Clean monthly report'}</span>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  </div>
                </div>
              </div>
              <span className="text-xs font-extrabold text-[#F97316]">{bn ? 'ধাপ ৩' : 'Step 3'}</span>
              <h3 className="mt-1 text-base font-extrabold text-[#14201A]">
                {bn ? 'মাস শেষে ঝামেলামুক্ত হিসাব' : 'Zero-Stress Month End'}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5B6B62]">
                {bn
                  ? 'মিল রেট, জমা ও পাওনা স্বয়ংক্রিয়ভাবে বের হয় — কারো সাথে হিসাব নিয়ে কোনো ভুল বোঝাবুঝি থাকে না।'
                  : 'Meal rates, balances, and settlements calculate automatically so nothing feels unclear.'}
              </p>
            </article>
          </div>
        </section>

        {/* 8. Manager Section — Contrasting Mint Band, Benefit Bullets, ONE CTA */}
        <section className="rounded-3xl border border-[#C7DFD1] bg-[#E8F4ED] p-6 sm:p-8 lg:p-10">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B]">
                <Users className="h-4 w-4" />
                <span>{bn ? 'মেস ম্যানেজারদের জন্য' : 'For Mess Managers'}</span>
              </div>
              <h2 className="text-2xl font-extrabold leading-tight text-[#063D27] sm:text-3xl">
                {bn ? 'আপনার মেসে সিট খালি আছে?' : 'Have a Vacant Seat in Your Mess?'}
              </h2>
              <ul className="grid grid-cols-1 gap-2.5 text-sm font-medium text-[#1F352A] sm:grid-cols-2">
                {[
                  bn ? '১০০% ফ্রি ও সীমাহীন সিট পোস্ট' : '100% free seat listings',
                  bn ? 'ফোন নম্বর ও ঠিকানা গোপন রেখে চ্যাট' : 'Chat safely with phone hidden',
                  bn ? 'ভালো সদস্য বাছাইয়ের জন্য স্পষ্ট প্রোফাইল' : 'Clear profiles before approving',
                  bn ? 'মিল, বাজার ও মাসিক হিসাব এক অ্যাপে' : 'Meals, bazar & accounts included',
                ].map((bullet) => (
                  <li key={bullet} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5D3B]" />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-4 flex lg:justify-end">
              <Link
                to={managerCtaTo}
                className="inline-flex min-h-[50px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] px-7 text-sm sm:text-base font-extrabold text-white shadow-sm transition hover:bg-[#063D27] whitespace-nowrap"
              >
                <PlusCircle className="h-5 w-5 text-[#F97316]" />
                <span>{bn ? 'ফ্রিতে পোস্ট করুন' : 'Post for Free'}</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 9. FAQ Accordion (Privacy / Cost / Join / Reports) */}
        <section className="mx-auto max-w-4xl space-y-5">
          <div className="text-center space-y-1">
            <h2 className="text-xl font-extrabold text-[#14201A] sm:text-2xl">
              {bn ? 'সাধারণ প্রশ্ন ও উত্তর' : 'Frequently Asked Questions'}
            </h2>
            <p className="text-xs text-[#5B6B62] sm:text-sm">
              {bn ? 'গোপনীয়তা, খরচ ও মেসে যোগ দেওয়া নিয়ে যা জানা জরুরি।' : 'Everything about privacy, cost, and joining a mess.'}
            </p>
          </div>

          <div className="space-y-2.5">
            {faqItems.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="overflow-hidden rounded-2xl border border-[#E3E9E4] bg-white"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-bold text-[#14201A] hover:bg-[#F7F8F5] transition-colors cursor-pointer sm:px-5"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#0B5D3B] transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-[#EFF3F0] px-4 py-3.5 text-xs leading-relaxed text-[#4B5F54] sm:px-5 sm:text-sm">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* 10. Rich Multi-Column Footer + Developed by XADIK last line */}
      <footer className="border-t border-[#DCE5DF] bg-[#063D27] text-emerald-50">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {/* Brand */}
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <BrandIcon className="h-8 w-8 shrink-0" />
                <span className="text-base font-extrabold text-white">
                  {bn ? 'মেস ফ্যামিলি' : 'MessFamily'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-emerald-100/80 max-w-xs">
                {bn
                  ? 'বাংলাদেশের মেস সদস্য ও ম্যানেজারদের জন্য ফ্রি সিট খোঁজা এবং মিল-বাজার-হিসাব ব্যবস্থাপনার নিরাপদ প্ল্যাটফর্ম।'
                  : 'Free seat discovery and transparent meal, bazar, and account management for messes across Bangladesh.'}
              </p>
              <button
                type="button"
                onClick={() => void setLanguage(bn ? 'en' : 'bn')}
                className="inline-flex min-h-[38px] items-center rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
              >
                {bn ? 'Switch to English' : 'বাংলায় দেখুন'}
              </button>
            </div>

            {/* Area Links */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
                {bn ? 'জনপ্রিয় এলাকা' : 'Popular Areas'}
              </h3>
              <ul className="space-y-2 text-xs text-emerald-50/85">
                {POPULAR_PUBLIC_AREAS.slice(0, 5).map((area) => (
                  <li key={area.slug}>
                    <Link to={`/area/${area.slug}`} className="hover:text-white hover:underline">
                      {getAreaLabel(area, lang)}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link to="/areas" className="font-bold text-[#FDBA74] hover:underline">
                    {bn ? 'সব এলাকা দেখুন →' : 'View all areas →'}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Quick & Help Links */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
                {bn ? 'প্রয়োজনীয় লিংক' : 'Quick Links'}
              </h3>
              <ul className="space-y-2 text-xs text-emerald-50/85">
                <li>
                  <Link to="/find-seat" className="hover:text-white hover:underline">
                    {bn ? 'সব খালি সিট' : 'All Vacant Seats'}
                  </Link>
                </li>
                <li>
                  <Link to="/app/feed" className="hover:text-white hover:underline">
                    {bn ? 'কমিউনিটি ফিড' : 'Community Feed'}
                  </Link>
                </li>
                <li>
                  <Link to={managerCtaTo} className="hover:text-white hover:underline">
                    {bn ? 'ফ্রিতে সিট পোস্ট করুন' : 'Post a Vacant Seat'}
                  </Link>
                </li>
                <li>
                  <Link to={user ? '/app' : '/login'} className="hover:text-white hover:underline">
                    {user ? (bn ? 'আমার মেস' : 'My Mess') : bn ? 'লগইন / অ্যাকাউন্ট' : 'Sign in'}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Legal */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
                {bn ? 'নীতিমালা ও সহায়তা' : 'Policies & Legal'}
              </h3>
              <ul className="space-y-2 text-xs text-emerald-50/85">
                <li>
                  <Link to="/privacy" className="hover:text-white hover:underline">
                    {bn ? 'গোপনীয়তা নীতি' : 'Privacy Policy'}
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className="hover:text-white hover:underline">
                    {bn ? 'ব্যবহারের শর্তাবলী' : 'Terms of Use'}
                  </Link>
                </li>
                <li className="text-emerald-100/70 pt-1">
                  © {new Date().getFullYear()} {bn ? 'মেস ফ্যামিলি' : 'MessFamily'}
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="border-t border-white/10 bg-[#053120]">
          <DevelopedByXadik className="py-3 text-emerald-100/80" />
        </div>
      </footer>

      {/* Mobile Bottom Nav — হোম / সিট / অ্যালার্ট / আমার মেস */}
      <nav
        aria-label={bn ? 'মোবাইল নেভিগেশন' : 'Mobile navigation'}
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#E3E9E4] bg-white/95 backdrop-blur px-2 py-1.5 flex items-center justify-around"
      >
        <Link
          to="/"
          className="flex flex-1 min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl bg-[#EAF4EE]/70 text-[11px] font-bold text-[#0B5D3B]"
        >
          <Home className="h-5 w-5 text-[#F97316]" />
          <span>{bn ? 'হোম' : 'Home'}</span>
        </Link>
        <Link
          to="/find-seat"
          className="flex flex-1 min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-[#4B5F54]"
        >
          <Search className="h-5 w-5" />
          <span>{bn ? 'সিট' : 'Seats'}</span>
        </Link>
        <button
          type="button"
          onClick={handleOpenAlert}
          className="flex flex-1 min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-[#4B5F54] cursor-pointer"
        >
          <Bell className="h-5 w-5" />
          <span>{bn ? 'অ্যালার্ট' : 'Alerts'}</span>
        </button>
        <Link
          to={user ? '/app' : '/login'}
          className="flex flex-1 min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-[#4B5F54]"
        >
          <Building2 className="h-5 w-5" />
          <span>{bn ? 'আমার মেস' : 'My Mess'}</span>
        </Link>
      </nav>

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
