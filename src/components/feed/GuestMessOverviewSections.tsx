import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  Bell,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  Lock,
  MapPin,
  MessageCircle,
  QrCode,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  UserCheck,
  Users,
  UtensilsCrossed,
  Vote,
  WifiOff,
} from 'lucide-react';
import { BrandIcon } from '../BrandLogo';
import { DevelopedByXadik } from '../DevelopedByXadik';
import { usePreferences } from '../../contexts/PreferencesContext';
import { POPULAR_PUBLIC_AREAS, getAreaLabel } from '../../lib/areaDiscoveryEngine';
import heroRoomImg from '../../assets/images/messfamily_hero_room_1798190522554.jpg';
import homeMealImg from '../../assets/images/messfamily_home_meal_1798190520261.jpg';

type PreviewTabId = 'meal' | 'bazar' | 'hisab' | 'chat';

interface GuestMessOverviewSectionsProps {
  onOpenAuth?: (mode: 'signin' | 'signup') => void;
}

const GLASS_CARD =
  'bg-white/75 dark:bg-[#17211C]/75 backdrop-blur-xl border border-white/80 dark:border-white/10 shadow-[0_8px_32px_rgba(11,93,59,0.06)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.3)]';

export const GuestMessOverviewSections: React.FC<GuestMessOverviewSectionsProps> = () => {
  const navigate = useNavigate();
  const { lang, bi } = usePreferences();
  const bn = lang !== 'en';
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [previewTab, setPreviewTab] = useState<PreviewTabId>('meal');

  const features = [
    {
      icon: UtensilsCrossed,
      title: bi('দৈনিক মিল অন/অফ', 'Daily Meal Tracking'),
      desc: bi(
        'সকাল, দুপুর ও রাতের মিল ম্যানুয়াল বা অটো মোডে অন/অফ, গেস্ট মিল ও কাট-অফ টাইমসহ।',
        'Toggle breakfast, lunch, and dinner manually or automatically with guest meals and cut-offs.'
      ),
      accent: 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE]/90 dark:bg-[#173025]/90',
    },
    {
      icon: ShoppingBasket,
      title: bi('বাজার হিসাব ও বুকিং', 'Bazar Ledger & Booking'),
      desc: bi(
        'বাজারের পালা বুকিং, তালিকা ও দৈনিক খরচ — মেসের সবাই রিয়েল-টাইমে দেখতে পারে।',
        'Schedule market turns, maintain lists, and log daily bazar transparently.'
      ),
      accent: 'text-[#C2410C] dark:text-[#FDBA74] bg-[#FFF7ED]/90 dark:bg-[#2F1D10]/90',
    },
    {
      icon: Calculator,
      title: bi('স্বয়ংক্রিয় মাসিক হিসাব', 'Auto Monthly Hisab'),
      desc: bi(
        'মিল রেট, জমা ও কে কত পাবে বা দেবে — এক ক্লিকে নির্ভুল হিসাব ও পিডিএফ রিপোর্ট।',
        'Meal rate, deposits, and final balances compute automatically with clean reports.'
      ),
      accent: 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE]/90 dark:bg-[#173025]/90',
    },
    {
      icon: Building2,
      title: bi('খালি সিট ও যাচাইকৃত মেস', 'Seats & Mess Profiles'),
      desc: bi(
        'এলাকা, বাজেট ও সুবিধা দেখে আসল খালি সিট খুঁজুন এবং নিরাপদে যোগাযোগ করুন।',
        'Find real vacant seats by area and budget with contact privacy protected.'
      ),
      accent: 'text-[#0369A1] dark:text-[#7DD3FC] bg-[#EFF6FF]/90 dark:bg-[#172538]/90',
    },
    {
      icon: QrCode,
      title: bi('ইনভাইট ও QR-এ যোগদান', 'Invite & QR Joining'),
      desc: bi(
        'ম্যানেজারের অনুমোদিত লিংক বা QR কোড ছাড়া অপরিচিত কেউ মেসে যোগ দিতে পারবে না।',
        'Private invite-only access via manager-approved link or QR code.'
      ),
      accent: 'text-[#7C3AED] dark:text-[#C4B5FD] bg-[#F5F3FF]/90 dark:bg-[#241B38]/90',
    },
    {
      icon: Vote,
      title: bi('ভোট, ডিউটি ও গ্রুপ চ্যাট', 'Polls, Duty & Chat'),
      desc: bi(
        'ম্যানেজার নির্বাচন, খাবারের রেটিং, ক্লিনিং ডিউটি রোস্টার, নোটিশ ও গ্রুপ চ্যাট।',
        'Manager polls, food ratings, cleaning rosters, notices, and group chat.'
      ),
      accent: 'text-[#C2410C] dark:text-[#FDBA74] bg-[#FFF7ED]/90 dark:bg-[#2F1D10]/90',
    },
    {
      icon: Award,
      title: bi('পারফরম্যান্স ও ইতিহাস', 'Track Record & History'),
      desc: bi(
        'সময়মতো জমা, ডিউটি পালন ও পূর্বের মেসের অভিজ্ঞতার ভিত্তিতে নির্ভরযোগ্য রেকর্ড।',
        'Optional track records of timely deposits and duties across past messes.'
      ),
      accent: 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE]/90 dark:bg-[#173025]/90',
    },
    {
      icon: WifiOff,
      title: bi('অফলাইন সাপোর্ট', 'Offline-First Queue'),
      desc: bi(
        'নেট দুর্বল থাকলেও এন্ট্রি সেভ থাকে; সংযোগ ফিরলেই স্বয়ংক্রিয়ভাবে সিঙ্ক হয়।',
        'Entries stay safely queued offline and sync automatically when connected.'
      ),
      accent: 'text-[#405248] dark:text-[#B9C8BF] bg-[#F2F4F2]/90 dark:bg-[#223029]/90',
    },
  ];

  const previewTabs: Array<{
    id: PreviewTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'meal', label: bi('মিল ট্র্যাকার', 'Meal Toggle'), icon: UtensilsCrossed },
    { id: 'bazar', label: bi('বাজার হিসাব', 'Bazar Log'), icon: ShoppingBasket },
    { id: 'hisab', label: bi('মাসিক হিসাব', 'Monthly Hisab'), icon: Calculator },
    { id: 'chat', label: bi('নিরাপদ চ্যাট', 'Private Chat'), icon: MessageCircle },
  ];

  const faqItems = [
    {
      q: bi(
        'আমার ফোন নম্বর ও ঠিকানা কি সবাই দেখতে পাবে?',
        'Will my phone number and exact address be public?'
      ),
      a: bi(
        'না। কোনো পাবলিক পোস্ট বা মেস প্রোফাইলে ফোন নম্বর ও পূর্ণ ঠিকানা দেখানো হয় না। আগ্রহী কেউ চ্যাট রিকোয়েস্ট পাঠালে এবং আপনি অনুমোদন করলেই কেবল যোগাযোগ হবে।',
        'Never. Phone numbers and exact addresses stay private until you choose to share them inside an approved enquiry.'
      ),
    },
    {
      q: bi(
        'মেস ফ্যামিলি ব্যবহার করতে কি কোনো টাকা বা কমিশন লাগে?',
        'Is there any fee or commission to use MessFamily?'
      ),
      a: bi(
        'একদমই না। বাংলাদেশের ছাত্র ও চাকরিজীবীদের জন্য সিট খোঁজা, পোস্ট করা এবং মেসের হিসাব রাখা ১০০% ফ্রি — কোনো ব্রোকার বা লুকানো চার্জ নেই।',
        'No. Finding seats, posting vacancies, and running full mess accounts are 100% free with zero commission.'
      ),
    },
    {
      q: bi(
        'সব পোস্ট দেখতে ও লাইক-মন্তব্য করতে কি অ্যাকাউন্ট লাগবে?',
        'Do I need an account to view all posts, like, or comment?'
      ),
      a: bi(
        'সাইন-আউট অবস্থায় জনপ্রিয় ও পিন করা পোস্ট এবং সব মন্তব্য পড়া যাবে। বাকি সব পোস্ট দেখা, লাইক-মন্তব্য ও ম্যানেজারের সাথে চ্যাটের জন্য একটি ফ্রি অ্যাকাউন্টই যথেষ্ট।',
        'Guests can browse trending posts and read all comments freely. A free account unlocks all posts, reactions, comments, and direct messaging.'
      ),
    },
    {
      q: bi(
        'মাস শেষে হিসাব কীভাবে বের হয়?',
        'How are monthly balances calculated?'
      ),
      a: bi(
        'মোট বাজার খরচকে মোট মিল সংখ্যা দিয়ে ভাগ করে মিল রেট বের হয় (যেমন: ৳১৮,০০০ ÷ ৩০০ মিল = ৳৬০/মিল)। এরপর প্রত্যেক সদস্যের জমা থেকে মিল খরচ বাদ দিয়ে পাওনা বা বাকি স্বয়ংক্রিয়ভাবে দেখানো হয়।',
        'Meal rate equals total bazar divided by total meals (e.g., ৳18,000 ÷ 300 = ৳60/meal). Balances update automatically from each member’s deposits.'
      ),
    },
  ];

  return (
    <div
      id="about-messfamily"
      className="w-full max-w-[1160px] mx-auto px-3 sm:px-5 lg:px-6 pt-8 pb-12 space-y-12 sm:space-y-16 scroll-mt-24"
    >
      {/* 1. About MessFamily — Glassy Split Showcase */}
      <section className={`rounded-3xl overflow-hidden ${GLASS_CARD}`}>
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 flex flex-col justify-center space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
              <ShieldCheck className="w-4 h-4 text-[#F97316] shrink-0" />
              <span>{bi('মেস ফ্যামিলি সম্পর্কে', 'About MessFamily')}</span>
            </div>
            <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-tight">
              {bi(
                'সিট খোঁজা থেকে প্রতিদিনের মিল, বাজার ও হিসাব — বাংলাদেশের মেসের সম্পূর্ণ ডিজিটাল সমাধান',
                'Seat search, daily meals, bazar & accounts — built for Bangladesh messes'
              )}
            </h2>
            <p className="text-sm sm:text-[15px] leading-relaxed text-[#405248] dark:text-[#B9C8BF]">
              {bi(
                'ছাত্র ও চাকরিজীবীদের মেস জীবন সহজ করতে তৈরি হয়েছে মেস ফ্যামিলি। এখানে জনপ্রিয় কমিউনিটি পোস্ট ও খালি সিট দেখার পাশাপাশি নিজস্ব মেস খুলে ইনভাইট কোডে সদস্য যোগ, প্রতিদিনের মিল, বাজার খরচ ও মাসিক মিটমাট — সবকিছুই এক জায়গায় স্বচ্ছভাবে রাখা যায়।',
                'MessFamily brings clarity to shared living in Bangladesh. Explore trending community updates and open seats, or run your private mess with invite-only members, daily meals, bazar logs, and stress-free monthly settlements.'
              )}
            </p>

            <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1">
              {[
                {
                  icon: CheckCircle2,
                  title: bi('১০০% ফ্রি', '100% Free'),
                  sub: bi('কোনো কমিশন নেই', 'Zero brokerage'),
                },
                {
                  icon: Lock,
                  title: bi('নম্বর গোপন', 'Private'),
                  sub: bi('নিরাপদ চ্যাট', 'Safe 1:1 chat'),
                },
                {
                  icon: Users,
                  title: bi('স্বচ্ছ হিসাব', 'Transparent'),
                  sub: bi('সবাই দেখে', 'Live sheet'),
                },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <div
                    key={t.title}
                    className="rounded-2xl bg-white/70 dark:bg-[#101814]/60 border border-[#DCE5DF]/80 dark:border-white/10 p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5"
                  >
                    <Icon className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11.5px] sm:text-xs font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-tight">
                        {t.title}
                      </p>
                      <p className="text-[10.5px] sm:text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-tight mt-0.5 truncate">
                        {t.sub}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Link
                to="/find-seat"
                className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <span>{bi('খালি সিট ঘুরে দেখুন', 'Browse Vacant Seats')}</span>
                <ArrowRight className="w-4 h-4 text-[#FDBA74]" />
              </Link>
              <Link
                to="/areas"
                className="min-h-[44px] px-5 rounded-xl bg-white/80 dark:bg-[#101814]/70 hover:bg-[#EAF4EE] dark:hover:bg-[#173025] border border-[#DCE5DF] dark:border-white/10 text-sm font-bold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center gap-1.5 transition-colors"
              >
                <MapPin className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bi('এলাকাগুলো দেখুন', 'Explore Areas')}</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[240px] lg:min-h-0">
            <img
              src={heroRoomImg}
              alt={bi('পরিষ্কার ও গোছানো মেস রুম', 'Clean organized mess room in Bangladesh')}
              className="w-full h-full object-cover max-h-[340px] lg:max-h-none"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#063D27]/75 via-[#063D27]/15 to-transparent" />
            <div className="absolute inset-x-4 bottom-4 rounded-2xl bg-white/20 backdrop-blur-xl border border-white/30 text-white p-3.5 shadow-lg">
              <p className="text-xs font-extrabold">
                {bi('বাংলাদেশের ছাত্র ও চাকরিজীবীদের জন্য', 'Made for Students & Working Members')}
              </p>
              <p className="text-[11px] text-white/90 mt-0.5 leading-snug">
                {bi(
                  'একই অ্যাপে সিট মার্কেট, কমিউনিটি ফিড এবং সম্পূর্ণ মেস হিসাব।',
                  'Seat discovery, community feed, and complete mess accounting in one app.'
                )}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Interactive App Preview (Glassy Mini-UI Switcher) */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#F97316]">
              <Sparkles className="w-4 h-4" />
              <span>{bi('ভেতরে যেমন দেখবেন', 'Inside the App')}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
              {bi('প্রতিদিনের কাজগুলো কত সহজ দেখুন', 'Preview How Everyday Tasks Work')}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {previewTabs.map((tab) => {
              const Icon = tab.icon;
              const active = previewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPreviewTab(tab.id)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    active
                      ? 'bg-[#0B5D3B] text-white shadow-sm'
                      : 'bg-white/75 dark:bg-[#17211C]/75 backdrop-blur-md border border-[#DCE5DF] dark:border-white/10 text-[#405248] dark:text-[#B9C8BF] hover:border-[#0B5D3B]/40'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={`rounded-3xl p-4 sm:p-6 ${GLASS_CARD}`}>
          {previewTab === 'meal' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-5 space-y-2.5">
                <h3 className="text-lg font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                  {bi('এক ট্যাপে মিল অন/অফ ও অটো শিডিউল', 'One-Tap Meal Toggle & Auto Mode')}
                </h3>
                <p className="text-xs sm:text-sm text-[#405248] dark:text-[#B9C8BF] leading-relaxed">
                  {bi(
                    'ম্যানেজার কাট-অফ টাইম সেট করে রাখতে পারবেন। সদস্যরা সকাল, দুপুর ও রাতের মিল নিজেই অন/অফ বা গেস্ট মিল যোগ করতে পারবে।',
                    'Set daily cut-off timers so members can toggle breakfast, lunch, dinner, or add guest meals without messaging back and forth.'
                  )}
                </p>
                <div className="flex items-center gap-2 flex-wrap pt-1 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  <span className="inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> {bi('ম্যানুয়াল ও অটো মোড', 'Manual & Auto')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> {bi('গেস্ট মিল সাপোর্ট', 'Guest meals')}
                  </span>
                </div>
              </div>
              <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl overflow-hidden border border-[#DCE5DF]/80 dark:border-white/10">
                  <img
                    src={homeMealImg}
                    alt={bi('ঘরোয়া মেসের খাবার', 'Homemade Bangladeshi mess meal')}
                    className="w-full h-40 object-cover"
                  />
                </div>
                <div className="rounded-2xl bg-[#F7F8F5]/90 dark:bg-[#101814]/80 border border-[#DCE5DF]/80 dark:border-white/10 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                    <span>{bi('আজকের মিল (নমুনা)', "Today's Meals (Sample)")}</span>
                    <span className="text-[#F97316]">{bi('অটো চালু', 'Auto ON')}</span>
                  </div>
                  {[
                    { label: bi('সকাল', 'Breakfast'), state: bi('বন্ধ', 'OFF'), on: false },
                    { label: bi('দুপুর', 'Lunch'), state: bi('১টি চালু', '1 ON'), on: true },
                    { label: bi('রাত', 'Dinner'), state: bi('১টি চালু', '1 ON'), on: true },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between rounded-xl bg-white/90 dark:bg-[#17211C] px-3 py-2 text-xs"
                    >
                      <span className="font-bold text-[#14201A] dark:text-[#EDF3EF]">{row.label}</span>
                      <span
                        className={`font-extrabold ${
                          row.on
                            ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#788880]'
                        }`}
                      >
                        {row.state}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {previewTab === 'bazar' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-5 space-y-2.5">
                <h3 className="text-lg font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                  {bi('বাজারের পালা বুকিং ও খরচের হিসাব', 'Bazar Turn Booking & Live Ledger')}
                </h3>
                <p className="text-xs sm:text-sm text-[#405248] dark:text-[#B9C8BF] leading-relaxed">
                  {bi(
                    'কার কোন দিন বাজার তা আগেভাগে বুক থাকে। বাজার শেষে আইটেম ও মোট খরচ লিখলেই মেসের সবার সামনে সাথে সাথে আপডেট হয়ে যায়।',
                    'Assign market turns in advance and log each expense so every member sees real-time totals immediately.'
                  )}
                </p>
              </div>
              <div className="md:col-span-7 rounded-2xl bg-[#F7F8F5]/90 dark:bg-[#101814]/80 border border-[#DCE5DF]/80 dark:border-white/10 p-4 space-y-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between font-extrabold text-[#14201A] dark:text-[#EDF3EF] pb-2 border-b border-[#DCE5DF] dark:border-white/10">
                  <span>{bi('বাজার তালিকা (উদাহরণ)', 'Bazar Ledger (Sample)')}</span>
                  <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">{bi('মোট ৳১,৪৫০', 'Total ৳1,450')}</span>
                </div>
                {[
                  { item: bi('চাল, ডাল ও তেল', 'Rice, Lentils & Oil'), by: bi('রহিম', 'Rahim'), amt: '৳৮৫০' },
                  { item: bi('সবজি ও মশলা', 'Vegetables & Spices'), by: bi('করিম', 'Karim'), amt: '৳৩২০' },
                  { item: bi('ডিম ও মাছ', 'Eggs & Fish'), by: bi('সাকিব', 'Sakib'), amt: '৳২৮০' },
                ].map((r) => (
                  <div
                    key={r.item}
                    className="flex items-center justify-between rounded-xl bg-white/90 dark:bg-[#17211C] px-3 py-2"
                  >
                    <div>
                      <p className="font-bold text-[#14201A] dark:text-[#EDF3EF]">{r.item}</p>
                      <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi(`বাজারকারী: ${r.by}`, `Shopper: ${r.by}`)}
                      </p>
                    </div>
                    <span className="font-extrabold text-[#C2410C] dark:text-[#FDBA74]">{r.amt}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {previewTab === 'hisab' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-5 space-y-2.5">
                <h3 className="text-lg font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                  {bi('মিল রেট ও পাওনা-বাকি স্বয়ংক্রিয় হিসাব', 'Automatic Meal Rate & Settlements')}
                </h3>
                <p className="text-xs sm:text-sm text-[#405248] dark:text-[#B9C8BF] leading-relaxed">
                  {bi(
                    'মোট বাজারকে মোট মিল দিয়ে ভাগ করলেই নির্ভুল মিল রেট বের হয়। কোনো খাতা বা ক্যালকুলেটরের দরকার নেই, পিডিএফ রিপোর্টও প্রস্তুত থাকে।',
                    'Total bazar divided by total meals gives your exact meal rate automatically — ready to share as a clean monthly report.'
                  )}
                </p>
              </div>
              <div className="md:col-span-7 rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-4 sm:p-5 space-y-3 text-xs tabular-nums">
                <div className="flex items-center justify-between font-bold pb-2 border-b border-white/15">
                  <span className="inline-flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-[#FDBA74]" />
                    {bi('মাসিক হিসাব উদাহরণ', 'Sample Monthly Math')}
                  </span>
                  <span className="text-emerald-200">৳১৮,০০০ ÷ ৩০০ = ৳৬০</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-white/10 px-3 py-2.5">
                  <span>{bi('রহিম (৪০ মিল · জমা ৳১,৭০০)', 'Rahim (40 meals · Paid ৳1,700)')}</span>
                  <span className="font-extrabold text-[#FDBA74]">{bi('দেবে ৳৭০০', 'Due ৳700')}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-white/10 px-3 py-2.5">
                  <span>{bi('করিম (৫০ মিল · জমা ৳৩,৮০০)', 'Karim (50 meals · Paid ৳3,800)')}</span>
                  <span className="font-extrabold text-[#6EE7B7]">{bi('পাবে ৳৮০০', 'Gets ৳800')}</span>
                </div>
              </div>
            </div>
          )}

          {previewTab === 'chat' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-5 space-y-2.5">
                <h3 className="text-lg font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                  {bi('ফোন নম্বর গোপন রেখে নিরাপদ যোগাযোগ', 'Safe Enquiries Without Exposing Phone')}
                </h3>
                <p className="text-xs sm:text-sm text-[#405248] dark:text-[#B9C8BF] leading-relaxed">
                  {bi(
                    'সিট পছন্দ হলে অ্যাপের ভেতরেই ম্যানেজারের সাথে সরাসরি কথা বলুন। অযাচিত ফোন কল বা ঠিকানা ফাঁসের কোনো ঝুঁকি নেই।',
                    'Message mess managers directly inside the app so your personal phone number and exact address remain safe.'
                  )}
                </p>
              </div>
              <div className="md:col-span-7 rounded-2xl bg-[#F7F8F5]/90 dark:bg-[#101814]/80 border border-[#DCE5DF]/80 dark:border-white/10 p-4 space-y-2.5 text-xs">
                <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white dark:bg-[#17211C] border border-[#DCE5DF] dark:border-white/10 px-3.5 py-2.5 text-[#14201A] dark:text-[#EDF3EF]">
                  {bi(
                    'আসসালামু আলাইকুম, আগামী ১ তারিখ থেকে সিটটি কি খালি আছে?',
                    'Hello, is the seat available from the 1st of next month?'
                  )}
                </div>
                <div className="ml-auto max-w-[82%] rounded-2xl rounded-tr-sm bg-[#0B5D3B] text-white px-3.5 py-2.5">
                  {bi(
                    'ওয়ালাইকুম আসসালাম! জি, খালি আছে। ওয়াইফাই ও ২ বেলা মিলসহ সব সুবিধা রয়েছে।',
                    'Yes, it is open! Includes WiFi and 2 daily meals.'
                  )}
                </div>
                <p className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1 pt-0.5">
                  <Lock className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  <span>{bi('অনুমোদনের আগে নম্বর ও পূর্ণ ঠিকানা গোপন থাকে', 'Contact details stay hidden until approved')}</span>
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. All Key Features Grid */}
      <section id="features" className="space-y-5 scroll-mt-24">
        <div className="max-w-2xl space-y-1">
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
            {bi('মেস ফ্যামিলির সব ফিচার এক নজরে', 'Everything Inside MessFamily')}
          </h2>
          <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi(
              'সিট খোঁজা থেকে মাসিক হিসাব — প্রতিটি প্রয়োজনীয় সুবিধা সুন্দরভাবে সাজানো।',
              'Every essential tool designed for mess members and managers in one clean workspace.'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {features.map((feat) => {
            const Icon = feat.icon;
            return (
              <article
                key={feat.title}
                className={`rounded-2xl p-4 sm:p-5 flex flex-col gap-3 hover:border-[#0B5D3B]/45 transition-all hover:-translate-y-0.5 ${GLASS_CARD}`}
              >
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${feat.accent}`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-[15px] font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                    {feat.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#5B6B62] dark:text-[#9CB0A5]">
                    {feat.desc}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 4. Side-by-Side: For Seat Seekers/Members vs For Mess Managers */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={`rounded-3xl p-5 sm:p-7 space-y-4 ${GLASS_CARD}`}>
          <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0369A1] dark:text-[#7DD3FC]">
            <UserCheck className="w-4 h-4" />
            <span>{bi('সদস্য ও সিট প্রত্যাশীদের জন্য', 'For Members & Seat Seekers')}</span>
          </div>
          <h3 className="text-lg sm:text-xl font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
            {bi('নিশ্চিন্তে থাকুন, হিসাব দেখুন নিজের চোখে', 'Find Better Seats & Track Every Taka')}
          </h3>
          <ul className="space-y-2.5 text-xs sm:text-sm text-[#405248] dark:text-[#B9C8BF]">
            {[
              bi('পছন্দের এলাকার নতুন সিটের তাৎক্ষণিক অ্যালার্ট', 'Instant alerts when seats open in your area'),
              bi('প্রতিদিনের মিল, বাজার ও নিজের জমা রিয়েল-টাইমে দেখা', 'Check daily meals, bazar & balance live'),
              bi('খাবারের মান রেটিং, ভোট ও নোটিশ বোর্ড', 'Rate meals, vote in polls & read notices'),
              bi('নিজের ভালো পারফরম্যান্স ইতিহাস সংরক্ষণ', 'Keep your transparent mess history portable'),
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => navigate('/find-seat')}
            className="min-h-[42px] px-4 rounded-xl bg-[#EAF4EE]/90 dark:bg-[#173025] hover:bg-[#D7ECE0] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{bi('সিট খুঁজুন ও অ্যালার্ট নিন', 'Explore seats & alerts')}</span>
          </button>
        </div>

        <div className="rounded-3xl p-5 sm:p-7 space-y-4 bg-gradient-to-br from-[#0B5D3B]/95 to-[#063D27]/95 backdrop-blur-xl text-white border border-white/15 shadow-[0_8px_32px_rgba(11,93,59,0.2)]">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#FDBA74]">
            <Users className="w-4 h-4" />
            <span>{bi('মেস ম্যানেজারদের জন্য', 'For Mess Managers')}</span>
          </div>
          <h3 className="text-lg sm:text-xl font-extrabold">
            {bi('মাস শেষের ঝামেলা ও খাতা-কলমকে বিদায়', 'Run Your Mess Calmly Without Notebooks')}
          </h3>
          <ul className="space-y-2.5 text-xs sm:text-sm text-emerald-50/90">
            {[
              bi('১০০% ফ্রি খালি সিট পোস্ট ও যাচাইকৃত মেস প্রোফাইল', 'Post vacant seats free with verified mess profile'),
              bi('ইনভাইট/QR কোডে নিরাপদ সদস্য অনুমোদন ও অফলাইন সদস্য', 'Invite-only approvals & offline member records'),
              bi('অটো মিল রেট, ডিউটি রোস্টার ও জমা রসিদ হিসাব', 'Auto meal rate, duty roster & deposit ledger'),
              bi('এক ক্লিকে মাসিক রিপোর্ট ও হ্যান্ডওভার সুবিধা', 'One-click monthly reports & manager handover'),
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#6EE7B7] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <Link
            to="/app/to-let"
            className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>{bi('সিট পোস্ট পরিচালনা দেখুন', 'Manage seat listings')}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#FDBA74]" />
          </Link>
        </div>
      </section>

      {/* 5. Popular Areas Glass Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
              {bi('জনপ্রিয় এলাকা অনুযায়ী খুঁজুন', 'Browse Seats by Area')}
            </h2>
            <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5">
              {bi(
                'আপনার বিশ্ববিদ্যালয় বা অফিসের কাছের এলাকা বেছে নিন।',
                'Pick an area close to your campus or workplace.'
              )}
            </p>
          </div>
          <Link
            to="/areas"
            className="inline-flex min-h-[40px] items-center gap-1 text-xs sm:text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline whitespace-nowrap"
          >
            <span>{bi('সব এলাকা দেখুন', 'All Areas')}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {POPULAR_PUBLIC_AREAS.slice(0, 8).map((area) => (
            <Link
              key={area.slug}
              to={`/area/${area.slug}`}
              className={`group min-h-[68px] rounded-2xl p-3.5 flex items-center justify-between gap-2 hover:border-[#0B5D3B] transition-all ${GLASS_CARD}`}
            >
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF] truncate group-hover:text-[#0B5D3B] dark:group-hover:text-[#6EE7B7]">
                  {getAreaLabel(area, lang)}
                </p>
                <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5">
                  {bi('খালি সিট ও অ্যালার্ট', 'Open seats & alerts')}
                </p>
              </div>
              <span className="w-8 h-8 rounded-xl bg-[#EAF4EE]/80 dark:bg-[#101814] text-[#0B5D3B] dark:text-[#6EE7B7] group-hover:bg-[#0B5D3B] group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                <ArrowRight className="w-4 h-4" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* 6. FAQ Accordion (Glassy, calm — zero redundant Sign-in buttons) */}
      <section className="max-w-4xl mx-auto space-y-4">
        <div className="text-center space-y-1">
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
            {bi('সাধারণ প্রশ্ন ও উত্তর', 'Frequently Asked Questions')}
          </h2>
          <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi(
              'গোপনীয়তা, খরচ, হিসাব ও ব্যবহার নিয়ে জরুরি তথ্য।',
              'Everything about privacy, cost, accounts, and usage.'
            )}
          </p>
        </div>

        <div className="space-y-2.5">
          {faqItems.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div
                key={item.q}
                className={`rounded-2xl overflow-hidden ${GLASS_CARD}`}
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full min-h-[52px] px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 text-sm font-bold text-[#14201A] dark:text-[#EDF3EF] hover:bg-white/60 dark:hover:bg-white/5 cursor-pointer transition-colors"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-5 py-3.5 border-t border-[#E3E9E4]/70 dark:border-white/10 text-xs sm:text-sm leading-relaxed text-[#405248] dark:text-[#B9C8BF]">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

interface GuestFullFooterProps {
  mobileBottomNavOffset?: boolean;
}

export const GuestFullFooter: React.FC<GuestFullFooterProps> = ({
  mobileBottomNavOffset = true,
}) => {
  const { lang, setLanguage, bi } = usePreferences();
  const bn = lang !== 'en';

  return (
    <footer
      className={`border-t border-white/10 bg-[#063D27] text-emerald-50 ${
        mobileBottomNavOffset ? 'pb-16 lg:pb-0' : ''
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <BrandIcon className="h-8 w-8 shrink-0" />
              <span className="text-base font-extrabold text-white">
                {bn ? 'মেস ফ্যামিলি' : 'MessFamily'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-emerald-100/80 max-w-xs">
              {bi(
                'বাংলাদেশের মেস সদস্য ও ম্যানেজারদের জন্য ফ্রি সিট খোঁজা, কমিউনিটি ফিড এবং মিল-বাজার-হিসাব ব্যবস্থাপনার নিরাপদ প্ল্যাটফর্ম।',
                'Free seat discovery, community feed, and transparent meal, bazar, and account management for messes across Bangladesh.'
              )}
            </p>
            <button
              type="button"
              onClick={() => void setLanguage(bn ? 'en' : 'bn')}
              className="inline-flex min-h-[38px] items-center rounded-xl border border-white/20 bg-white/10 backdrop-blur-sm px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer transition-colors"
            >
              {bn ? 'Switch to English' : 'বাংলায় দেখুন'}
            </button>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
              {bi('জনপ্রিয় এলাকা', 'Popular Areas')}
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
                  {bi('সব এলাকা দেখুন →', 'View all areas →')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
              {bi('প্রয়োজনীয় লিংক', 'Quick Links')}
            </h3>
            <ul className="space-y-2 text-xs text-emerald-50/85">
              <li>
                <a href="#about-messfamily" className="hover:text-white hover:underline">
                  {bi('মেস ফ্যামিলি সম্পর্কে', 'About MessFamily')}
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-white hover:underline">
                  {bi('সব ফিচার', 'All Features')}
                </a>
              </li>
              <li>
                <Link to="/find-seat" className="hover:text-white hover:underline">
                  {bi('সব খালি সিট', 'All Vacant Seats')}
                </Link>
              </li>
              <li>
                <Link to="/app/feed" className="hover:text-white hover:underline">
                  {bi('কমিউনিটি ফিড', 'Community Feed')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-200">
              {bi('নীতিমালা ও সহায়তা', 'Policies & Legal')}
            </h3>
            <ul className="space-y-2 text-xs text-emerald-50/85">
              <li>
                <Link to="/privacy" className="hover:text-white hover:underline">
                  {bi('গোপনীয়তা নীতি', 'Privacy Policy')}
                </Link>
              </li>
              <li>
                <Link to="/terms" className="hover:text-white hover:underline">
                  {bi('ব্যবহারের শর্তাবলী', 'Terms of Use')}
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
  );
};
