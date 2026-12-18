import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  Briefcase,
  Calculator,
  CheckCircle2,
  Download,
  Factory,
  GraduationCap,
  Home,
  LayoutGrid,
  Moon,
  Share,
  ShoppingBasket,
  Smartphone,
  Sun,
  UtensilsCrossed,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { bi, type AppLanguage } from '../lib/i18n';

const getMockupMembers = (lang: AppLanguage) => [
  { name: lang === 'en' ? 'Rakib' : 'রাকিব', amount: '+৳420', label: lang === 'en' ? 'Will get' : 'পাবে', positive: true },
  { name: lang === 'en' ? 'Tanvir' : 'তানভীর', amount: '-৳180', label: lang === 'en' ? 'Will pay' : 'দিবে', positive: false },
  { name: lang === 'en' ? 'Sakib' : 'সাকিব', amount: '+৳260', label: lang === 'en' ? 'Will get' : 'পাবে', positive: true },
];

const getBazarIllustration = (lang: AppLanguage) => [
  { date: lang === 'en' ? '12 May' : '12 মে', buyer: lang === 'en' ? 'Rakib' : 'রাকিব', amount: '৳850' },
  { date: lang === 'en' ? '11 May' : '11 মে', buyer: lang === 'en' ? 'Sakib' : 'সাকিব', amount: '৳1,120' },
  { date: lang === 'en' ? '10 May' : '10 মে', buyer: lang === 'en' ? 'Tanvir' : 'তানভীর', amount: '৳640' },
];

const getFixedCostChips = (lang: AppLanguage) =>
  lang === 'en'
    ? ['Room rent', 'Gas', 'Electricity', 'WiFi', 'Cook / Bua', 'Water']
    : ['রুম ভাড়া', 'গ্যাস', 'কারেন্ট', 'WiFi', 'বুয়া', 'পানি'];

const getAudienceRows = (lang: AppLanguage) => [
  {
    icon: Factory,
    title: bi(lang, 'গার্মেন্টস শ্রমিকদের মেস', 'Garments & worker messes'),
    line: bi(
      lang,
      'বেতনের আগে-পরে বাজার আর মিলের স্পষ্ট হিসাব।',
      'Clear bazar and meal tracking before and after payday.'
    ),
  },
  {
    icon: GraduationCap,
    title: bi(lang, 'ছাত্রদের মেস', 'Student messes & hostels'),
    line: bi(
      lang,
      'সবাই নিজের ফোনেই প্রতিদিনের মিল ও জমা দেখতে পারবে।',
      'Every student sees daily meals and deposits right on their phone.'
    ),
  },
  {
    icon: Briefcase,
    title: bi(lang, 'ব্যাচেলর ও চাকরিজীবীদের মেস', 'Bachelor & working flatmates'),
    line: bi(
      lang,
      'মাস শেষে খাতা-কলম ছাড়াই এক জায়গায় পরিষ্কার হিসাব।',
      'Clean month-end settlement in one place without paper ledgers.'
    ),
  },
];

export const LandingPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const { lang, setLanguage, resolvedTheme, setTheme, t } = usePreferences();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [meals, setMeals] = useState({
    morning: true,
    noon: true,
    night: true,
  });

  const totalMeals =
    (meals.morning ? 0.5 : 0) + (meals.noon ? 1 : 0) + (meals.night ? 1 : 0);

  const isLoggedIn = authReady && Boolean(user);
  const primaryDestination = isLoggedIn ? '/app' : '/login?mode=signup';

  const scrollToInstall = () => {
    const el = document.getElementById('install');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleHeroInstallClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      scrollToInstall();
    }
  };

  const toggleMeal = (key: keyof typeof meals) => {
    setMeals((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const mockupMembers = getMockupMembers(lang);
  const bazarIllustration = getBazarIllustration(lang);
  const fixedCostChips = getFixedCostChips(lang);
  const audienceRows = getAudienceRows(lang);

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] flex flex-col bg-[#F7F8F5] text-[#14201A]">
      {/* 1. Sticky Top Bar */}
      <header className="sticky top-[var(--env-bar-height)] z-40 bg-white/95 backdrop-blur-sm border-b border-[#E3E9E4]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <Link to="/" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] rounded-xl shrink-0">
            <BrandLogo size="sm" />
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Compact Language Toggle */}
            <div
              role="group"
              aria-label={t('settings.language')}
              className="inline-flex rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-0.5"
            >
              <button
                type="button"
                onClick={() => void setLanguage('bn')}
                className={`min-h-[34px] px-2.5 rounded-[9px] text-xs font-bold transition-colors cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-white text-[#0B5D3B] shadow-xs'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => void setLanguage('en')}
                className={`min-h-[34px] px-2.5 rounded-[9px] text-xs font-bold transition-colors cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white text-[#0B5D3B] shadow-xs'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                EN
              </button>
            </div>

            {/* Compact Theme Toggle */}
            <button
              type="button"
              onClick={() => void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={t('settings.theme')}
              title={resolvedTheme === 'dark' ? t('settings.themeLight') : t('settings.themeDark')}
              className="w-9 h-9 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] hover:bg-[#EAF4EE] text-[#14201A] flex items-center justify-center transition-colors cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#F97316]" />
              ) : (
                <Moon className="w-4 h-4 text-[#5B6B62]" />
              )}
            </button>

            <Link
              to="/find-seat"
              className="hidden sm:inline-flex min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 rounded-xl text-[#0B5D3B] hover:bg-[#EAF4EE]/80 text-sm sm:text-[15px] font-semibold items-center justify-center whitespace-nowrap transition-colors"
            >
              {bi(lang, 'সিট খুঁজুন', 'Find Seat')}
            </Link>

            {isLoggedIn ? (
              <Link
                to="/app"
                className="min-h-[40px] sm:min-h-[44px] px-3.5 sm:px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm sm:text-[15px] font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
              >
                {t('more.myMesses')}
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-4 rounded-xl text-[#14201A] hover:text-[#0B5D3B] hover:bg-[#EAF4EE]/60 text-sm sm:text-[15px] font-semibold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                >
                  {t('landing.login')}
                </Link>
                <Link
                  to="/login?mode=signup"
                  className="hidden sm:inline-flex min-h-[44px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-[15px] font-semibold items-center justify-center whitespace-nowrap shadow-sm transition-colors"
                >
                  {bi(lang, 'শুরু করুন', 'Get started')}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* 2. Hero Section */}
        <section className="bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left Copy Column */}
              <div className="lg:col-span-7 flex flex-col items-start">
                <span className="inline-flex items-center rounded-full bg-white/15 border border-white/25 px-3.5 py-1 text-xs sm:text-sm font-semibold tracking-wide text-white mb-5">
                  {bi(lang, 'সম্পূর্ণ ফ্রি', '100% Free')}
                </span>

                <h1 className="text-[36px] sm:text-[46px] lg:text-[54px] font-bold leading-[1.15] tracking-tight text-balance">
                  {t('landing.heroTitle')}
                </h1>

                <p className="mt-4 text-base sm:text-lg lg:text-xl text-white/90 leading-relaxed max-w-xl">
                  {t('landing.heroSub')}
                </p>

                <div className="mt-8 w-full sm:w-auto flex flex-col sm:flex-row gap-3">
                  <Link
                    to={primaryDestination}
                    className="w-full sm:w-auto min-h-[48px] px-7 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-base inline-flex items-center justify-center gap-2 shadow-soft transition-colors whitespace-nowrap"
                  >
                    {isLoggedIn ? t('more.myMesses') : t('landing.startFree')}
                    <ArrowRight className="w-5 h-5" />
                  </Link>

                  <button
                    type="button"
                    onClick={handleHeroInstallClick}
                    className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl border border-white/55 hover:bg-white/10 text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-5 h-5" />
                    {t('landing.installApp')}
                  </button>

                  <Link
                    to="/find-seat"
                    className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-white/12 hover:bg-white/20 border border-white/30 text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {bi(lang, 'সিট খুঁজুন', 'Find Seat')}
                  </Link>
                </div>
              </div>

              {/* Right Phone Mockup (Illustrative Marketing Mockup Only) */}
              <div className="lg:col-span-5 flex justify-center lg:justify-end">
                <div
                  aria-label={bi(lang, 'অ্যাপের হিসাব স্ক্রিনের উদাহরণ', 'App Hisab screen preview')}
                  className="w-full max-w-[310px] rounded-[36px] bg-[#14201A] p-[10px] shadow-[0_20px_50px_rgba(0,0,0,0.35)] ring-1 ring-white/15"
                >
                  <div className="rounded-[28px] bg-white text-[#14201A] overflow-hidden flex flex-col">
                    {/* Mockup Status Bar + Label */}
                    <div className="px-4 pt-3.5 pb-3 border-b border-[#E3E9E4] flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0B5D3B]">Mess Manager</span>
                      <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-semibold">
                        {bi(lang, 'উদাহরণ', 'Sample')}
                      </span>
                    </div>

                    {/* Illustrative Meal Rate Summary */}
                    <div className="px-4 pt-4 pb-3 bg-[#F7F8F5] border-b border-[#E3E9E4]">
                      <div className="text-xs text-[#5B6B62] font-medium">
                        {bi(lang, 'চলতি মিল রেট', 'Current meal rate')}
                      </div>
                      <div className="mt-1 flex items-baseline justify-between">
                        <span className="text-2xl font-bold text-[#0B5D3B] tabular-nums">
                          {bi(lang, 'চলতি মিল রেট ৳60', 'Meal rate ৳60')}
                        </span>
                      </div>
                    </div>

                    {/* Illustrative Member Rows */}
                    <div className="px-4 py-2 divide-y divide-[#E3E9E4]">
                      {mockupMembers.map((member) => (
                        <div
                          key={member.name}
                          className="py-3 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-full bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold flex items-center justify-center shrink-0">
                              {member.name.slice(0, 1)}
                            </span>
                            <span className="text-sm font-semibold text-[#14201A] truncate">
                              {member.name}
                            </span>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`text-sm font-bold tabular-nums ${
                                member.positive ? 'text-[#15803D]' : 'text-[#DC2626]'
                              }`}
                            >
                              {member.amount}
                            </div>
                            <div
                              className={`text-[11px] font-medium ${
                                member.positive ? 'text-[#15803D]' : 'text-[#DC2626]'
                              }`}
                            >
                              {member.label}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Illustrative Bottom Nav with 5 Icons */}
                    <div className="px-2 py-2.5 border-t border-[#E3E9E4] bg-white grid grid-cols-5 text-center">
                      {[
                        { label: t('nav.home'), Icon: Home, active: false },
                        { label: t('nav.meal'), Icon: UtensilsCrossed, active: false },
                        { label: t('nav.bazar'), Icon: ShoppingBasket, active: false },
                        { label: t('nav.hisab'), Icon: Calculator, active: true },
                        { label: t('nav.more'), Icon: LayoutGrid, active: false },
                      ].map(({ label, Icon, active }) => (
                        <div
                          key={label}
                          className={`flex flex-col items-center gap-0.5 ${
                            active ? 'text-[#0B5D3B]' : 'text-[#5B6B62]'
                          }`}
                        >
                          <Icon className="w-4 h-4" strokeWidth={active ? 2.4 : 1.9} />
                          <span className="text-[10px] font-medium leading-tight">{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. "কী কী করা যাবে" Section — 4 Distinct Layouts */}
        <section className="bg-white py-14 sm:py-20 border-b border-[#E3E9E4]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#14201A] tracking-tight">
              {bi(lang, 'কী কী করা যাবে', 'What you can do')}
            </h2>

            <div className="mt-8 sm:mt-10 space-y-8 sm:space-y-10">
              {/* Block 1: মিল হিসাব — Interactive Toggle Demo */}
              <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
                <div className="lg:col-span-5">
                  <div className="inline-flex items-center gap-2 text-[#0B5D3B] font-semibold text-sm mb-2">
                    <UtensilsCrossed className="w-5 h-5" />
                    <span>{bi(lang, 'মিল হিসাব', 'Meal tracking')}</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-[#14201A]">
                    {bi(lang, 'এক ট্যাপেই মিল চালু-বন্ধ', 'Toggle meals with a single tap')}
                  </h3>
                  <div className="mt-4 inline-flex items-center gap-2.5 rounded-xl bg-white border border-[#E3E9E4] px-4 py-3 shadow-soft">
                    <span className="text-sm sm:text-base font-medium text-[#5B6B62]">
                      {bi(lang, 'আজ মোট মিল:', "Today's total meals:")}
                    </span>
                    <span
                      data-testid="demo-total-meals"
                      className="text-xl font-bold text-[#0B5D3B] tabular-nums"
                    >
                      {totalMeals}
                    </span>
                  </div>
                </div>

                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      { key: 'morning', label: t('home.breakfast'), value: '0.5' },
                      { key: 'noon', label: t('home.lunch'), value: '1' },
                      { key: 'night', label: t('home.dinner'), value: '1' },
                    ] as const
                  ).map((item) => {
                    const active = meals[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="switch"
                        aria-checked={active}
                        onClick={() => toggleMeal(item.key)}
                        className={`min-h-[64px] rounded-2xl border p-4 flex sm:flex-col items-center justify-between sm:items-start gap-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-white border-[#0B5D3B] shadow-soft'
                            : 'bg-white/60 border-[#E3E9E4]'
                        }`}
                      >
                        <div className="flex sm:w-full items-center justify-between gap-2">
                          <span className="text-base font-bold text-[#14201A]">{item.label}</span>
                          <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                            {item.value}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                              active ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CE]'
                            }`}
                          >
                            <span
                              className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                                active ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              active ? 'text-[#0B5D3B]' : 'text-[#5B6B62]'
                            }`}
                          >
                            {active ? bi(lang, 'চালু', 'On') : bi(lang, 'বন্ধ', 'Off')}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Block 2 & Block 4 asymmetric pairing on desktop */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Block 2: বাজার খরচ — Ledger List Style */}
                <div className="lg:col-span-7 border-t-2 border-[#0B5D3B] pt-5">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2 text-[#0B5D3B]">
                      <ShoppingBasket className="w-5 h-5" />
                      <h3 className="text-xl font-bold text-[#14201A]">
                        {bi(lang, 'বাজার খরচ', 'Bazar expenses')}
                      </h3>
                    </div>
                    <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-0.5 text-xs font-semibold">
                      {bi(lang, 'উদাহরণ', 'Sample')}
                    </span>
                  </div>

                  <div className="rounded-2xl bg-white border border-[#E3E9E4] overflow-hidden">
                    <div className="grid grid-cols-3 px-4 py-2.5 bg-[#F7F8F5] text-xs font-semibold text-[#5B6B62] border-b border-[#E3E9E4]">
                      <span>{bi(lang, 'তারিখ', 'Date')}</span>
                      <span>{bi(lang, 'কে করল', 'Shopper')}</span>
                      <span className="text-right">{bi(lang, 'টাকা', 'Amount')}</span>
                    </div>
                    <div className="divide-y divide-[#E3E9E4]">
                      {bazarIllustration.map((entry) => (
                        <div
                          key={`${entry.date}-${entry.buyer}`}
                          className="grid grid-cols-3 px-4 py-3.5 text-sm sm:text-base items-center"
                        >
                          <span className="text-[#5B6B62] tabular-nums">{entry.date}</span>
                          <span className="font-semibold text-[#14201A]">{entry.buyer}</span>
                          <span className="text-right font-bold text-[#0B5D3B] tabular-nums">
                            {entry.amount}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Block 4: রুম ভাড়া ও ফিক্সড খরচ — Open Chip Strip */}
                <div className="lg:col-span-5 lg:pl-4 pt-2 lg:pt-5">
                  <div className="flex items-center gap-2 text-[#0B5D3B] mb-3">
                    <Home className="w-5 h-5" />
                    <h3 className="text-xl font-bold text-[#14201A]">
                      {bi(lang, 'রুম ভাড়া ও ফিক্সড খরচ', 'Room rent & fixed costs')}
                    </h3>
                  </div>

                  <div className="flex flex-wrap gap-2.5 mt-4">
                    {fixedCostChips.map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/15 px-4 py-2 text-sm font-semibold"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>

                  <p className="mt-5 text-base text-[#5B6B62] font-medium">
                    {bi(
                      lang,
                      'সবার ভাগ আপনাআপনি ভাগ হয়ে যাবে।',
                      'Every member share splits automatically.'
                    )}
                  </p>
                </div>
              </div>

              {/* Block 3: মাস শেষের হিসাব — 3-Step Formula Flow with Arrows */}
              <div className="pt-4">
                <div className="flex items-center gap-2 text-[#0B5D3B] mb-4">
                  <Calculator className="w-5 h-5" />
                  <h3 className="text-xl font-bold text-[#14201A]">
                    {bi(lang, 'মাস শেষের হিসাব', 'Month-end Hisab')}
                  </h3>
                </div>

                <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
                  <div className="flex-1 rounded-2xl bg-[#0B5D3B] text-white px-5 py-4 text-center lg:text-left">
                    <div className="text-base sm:text-[17px] font-semibold leading-snug">
                      {bi(
                        lang,
                        'মোট বাজার ÷ মোট মিল = মিল রেট',
                        'Total Bazar ÷ Total Meals = Meal Rate'
                      )}
                    </div>
                  </div>

                  <div className="flex justify-center text-[#0B5D3B] shrink-0" aria-hidden="true">
                    <ArrowDown className="w-5 h-5 lg:hidden" />
                    <ArrowRight className="w-5 h-5 hidden lg:block" />
                  </div>

                  <div className="flex-1 rounded-2xl bg-[#EAF4EE] text-[#14201A] border border-[#0B5D3B]/20 px-5 py-4 text-center lg:text-left">
                    <div className="text-base sm:text-[17px] font-semibold leading-snug">
                      {bi(
                        lang,
                        'নিজের মিল × মিল রেট = নিজের খরচ',
                        'Your Meals × Meal Rate = Your Cost'
                      )}
                    </div>
                  </div>

                  <div className="flex justify-center text-[#0B5D3B] shrink-0" aria-hidden="true">
                    <ArrowDown className="w-5 h-5 lg:hidden" />
                    <ArrowRight className="w-5 h-5 hidden lg:block" />
                  </div>

                  <div className="flex-1 rounded-2xl bg-white text-[#14201A] border border-[#E3E9E4] shadow-soft px-5 py-4 text-center lg:text-left">
                    <div className="text-base sm:text-[17px] font-semibold leading-snug">
                      {bi(lang, 'জমা − খরচ = ', 'Deposit − Cost = ')}
                      <span className="text-[#15803D]">{t('hisab.willGet')}</span> /{' '}
                      <span className="text-[#DC2626]">{t('hisab.willPay')}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. "কাদের জন্য" Section */}
        <section className="bg-[#EAF4EE] py-14 sm:py-18 border-b border-[#E3E9E4]">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#14201A] tracking-tight">
              {bi(lang, 'কাদের জন্য', 'Built for every mess')}
            </h2>

            <div className="mt-7 divide-y divide-[#0B5D3B]/12 bg-white rounded-2xl border border-[#E3E9E4] shadow-soft overflow-hidden">
              {audienceRows.map(({ icon: Icon, title, line }) => (
                <div
                  key={title}
                  className="p-5 sm:px-7 sm:py-6 flex items-start sm:items-center gap-4"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold text-[#14201A]">{title}</h3>
                    <p className="mt-0.5 text-sm sm:text-base text-[#5B6B62]">{line}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Install Section (id="install") */}
        <section id="install" className="bg-[#F7F8F5] py-14 sm:py-18 scroll-mt-24">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
              <div className="flex items-start gap-4 max-w-xl">
                <div className="w-12 h-12 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-[#14201A]">
                    {bi(lang, 'ফোনে অ্যাপের মতো রাখুন', 'Use it like an app on your phone')}
                  </h2>

                  {isInstalled ? (
                    <p className="mt-2 inline-flex items-center gap-2 text-base font-semibold text-[#15803D]">
                      <CheckCircle2 className="w-5 h-5" />
                      {bi(lang, 'অ্যাপ ইনস্টল করা আছে ✓', 'App installed ✓')}
                    </p>
                  ) : isInstallable ? (
                    <p className="mt-1.5 text-sm sm:text-base text-[#5B6B62]">
                      {bi(
                        lang,
                        'হোম স্ক্রিনে রাখলে এক ট্যাপেই সরাসরি Mess Manager খুলবে।',
                        'Add to your home screen to launch Mess Manager with one tap.'
                      )}
                    </p>
                  ) : isIOS ? (
                    <p className="mt-2 text-sm sm:text-base text-[#14201A] inline-flex items-start gap-2">
                      <Share className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
                      <span>
                        {bi(
                          lang,
                          "Safari-তে Share বাটনে চাপ দিয়ে 'Add to Home Screen' বেছে নিন।",
                          "Tap Share in Safari and choose 'Add to Home Screen'."
                        )}
                      </span>
                    </p>
                  ) : (
                    <div className="mt-2 space-y-1.5 text-sm sm:text-base text-[#5B6B62]">
                      <p className="text-[#14201A]">
                        {bi(
                          lang,
                          "Safari-তে Share বাটনে চাপ দিয়ে 'Add to Home Screen' বেছে নিন।",
                          "In Safari, tap Share and choose 'Add to Home Screen'."
                        )}
                      </p>
                      <p>
                        {bi(
                          lang,
                          "Android Chrome-এ মেনু (⋮) থেকে 'Add to Home screen' বা 'Install app' বেছে নিন।",
                          "In Android Chrome, open menu (⋮) and tap 'Add to Home screen' or 'Install app'."
                        )}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="w-full lg:w-auto min-h-[48px] px-7 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-5 h-5" />
                  {t('landing.installApp')}
                </button>
              )}
            </div>
          </div>
        </section>

        {/* 6. Final CTA Band */}
        <section className="bg-[#0B5D3B] text-white py-14 sm:py-16">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-6 text-center sm:text-left">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {bi(lang, 'আজ থেকেই খাতা বাদ দিন।', 'Ditch the paper notebook today.')}
            </h2>
            <Link
              to={primaryDestination}
              className="w-full sm:w-auto min-h-[48px] px-8 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-base inline-flex items-center justify-center gap-2 shadow-soft transition-colors whitespace-nowrap shrink-0"
            >
              {isLoggedIn ? t('more.myMesses') : t('landing.startFree')}
              <ArrowRight className="w-5 h-5" />
            </Link>
          </div>
        </section>
      </main>

      {/* 7. Footer */}
      <footer className="bg-[#063D27] text-white">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-8 border-b border-white/15">
            <div>
              <BrandLogo variant="dark" size="sm" />
              <p className="mt-2.5 text-sm text-white/80">{t('brand.tagline')}</p>
            </div>

            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 text-sm font-medium">
              <Link to="/login" className="text-white/90 hover:text-white transition-colors">
                {t('landing.login')}
              </Link>
              <Link to="/find-seat" className="text-white/90 hover:text-white transition-colors">
                {bi(lang, 'সিট খুঁজুন', 'Find Seat')}
              </Link>
              <Link
                to="/login?mode=signup"
                className="text-white/90 hover:text-white transition-colors"
              >
                {bi(lang, 'শুরু করুন', 'Get started')}
              </Link>
              <button
                type="button"
                onClick={scrollToInstall}
                className="text-white/90 hover:text-white transition-colors cursor-pointer"
              >
                {t('common.install')}
              </button>
            </nav>
          </div>

          <div className="pt-6 text-xs text-white/70">
            © Mess Manager · {t('landing.footerFree')}
          </div>
        </div>
      </footer>
    </div>
  );
};
