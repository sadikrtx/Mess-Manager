import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { DevelopedByXadik } from '../components/DevelopedByXadik';
import type { LegalDocKind } from '../components/LegalSheet';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatDocumentTitle } from '../lib/env';

interface LegalPageProps {
  kind: LegalDocKind;
}

export const LegalPage: React.FC<LegalPageProps> = ({ kind }) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const isPrivacy = kind === 'privacy';

  useEffect(() => {
    document.title = formatDocumentTitle(
      isPrivacy
        ? bn
          ? 'গোপনীয়তা নীতি — মেস ফ্যামিলি (MessFamily)'
          : 'Privacy Policy — MessFamily'
        : bn
          ? 'ব্যবহারের শর্তাবলী — মেস ফ্যামিলি (MessFamily)'
          : 'Terms of Use — MessFamily'
    );
  }, [bn, isPrivacy]);

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] flex flex-col">
      <header className="sticky top-[var(--env-bar-height)] z-30 h-16 bg-white dark:bg-[#13201A] border-b border-[#E3E9E4] dark:border-[#24372E]">
        <div className="h-full max-w-4xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
          <Link to="/" className="shrink-0">
            <BrandLogo size="sm" />
          </Link>
          <Link
            to="/"
            className="min-h-[40px] px-3.5 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{bn ? 'হোমে ফিরুন' : 'Back Home'}</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-6 sm:p-10 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-[#E3E9E4] dark:border-[#24372E]">
            <span className="w-11 h-11 rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
              {isPrivacy ? <ShieldCheck className="w-6 h-6" /> : <FileText className="w-6 h-6" />}
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {isPrivacy
                  ? bn
                    ? 'গোপনীয়তা নীতি'
                    : 'Privacy Policy'
                  : bn
                    ? 'ব্যবহারের শর্তাবলী'
                    : 'Terms of Use'}
              </h1>
              <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                {bn ? 'মেস ফ্যামিলি (MessFamily) · messfamily.web.app' : 'MessFamily · messfamily.web.app'}
              </p>
            </div>
          </div>

          <div className="space-y-5 text-sm sm:text-[15px] leading-relaxed">
            {isPrivacy ? (
              bn ? (
                <>
                  <p>
                    <strong>মেস ফ্যামিলি (MessFamily)</strong> আপনার মেসের মিল, বাজার ও হিসাব গোপনীয়ভাবে পরিচালনা করতে
                    তৈরি করা হয়েছে। কোনো ব্যক্তিগত তথ্য বিজ্ঞাপনের জন্য বিক্রি বা তৃতীয় পক্ষকে দেওয়া হয় না।
                  </p>
                  <section className="space-y-1.5">
                    <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">১. কী তথ্য সংরক্ষিত হয়</h2>
                    <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                      আপনার অ্যাকাউন্টের নাম, ইমেইল, প্রোফাইল ছবি এবং আপনি যে মেসে যোগ দেন তার মিল, বাজার, জমা,
                      ফিক্সড খরচ ও মেম্বারশিপ তথ্য। ফোন নম্বর ও সঠিক ঠিকানা শুধু অনুমোদিত ম্যানেজার ও গৃহীত এনকোয়ারিতে
                      দেখানো হয়।
                    </p>
                  </section>
                  <section className="space-y-1.5">
                    <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">২. মেস বিচ্ছিন্নতা ও নিরাপত্তা</h2>
                    <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                      প্রতিটি মেসের ব্যক্তিগত তথ্য শুধু সেই মেসের সক্রিয় সদস্যরাই দেখতে পান। মেস ছেড়ে গেলে নতুন তথ্য,
                      WiFi পাসওয়ার্ড ও চাবি রেজিস্টারে প্রবেশাধিকার সাথে সাথে বন্ধ হয়ে যায়; শুধু নিজের পুরনো হিসাবের
                      সারসংক্ষেপ দেখা যায়।
                    </p>
                  </section>
                  <section className="space-y-1.5">
                    <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">৩. ডেটা নিয়ন্ত্রণ</h2>
                    <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                      আপনি যেকোনো সময় নিজের অ্যাকাউন্টের তথ্য সেটিংস থেকে হালনাগাদ করতে পারেন এবং প্রয়োজনে
                      অ্যাডমিনের মাধ্যমে সহায়তা নিতে পারেন।
                    </p>
                  </section>
                </>
              ) : (
                <>
                  <p>
                    <strong>MessFamily</strong> helps shared messes track meals, bazar, and monthly
                    balances privately. Personal data is never sold or shared for advertising.
                  </p>
                  <section className="space-y-1.5">
                    <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">1. What data is stored</h2>
                    <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                      Your account name, email, avatar, and the meals, bazar entries, deposits, fixed
                      costs, and membership history for messes you belong to. Phone numbers and exact
                      addresses are restricted to authorized managers and accepted enquiries.
                    </p>
                  </section>
                  <section className="space-y-1.5">
                    <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">2. Access & isolation</h2>
                    <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                      Each mess&apos;s private records are visible only to active members of that mess.
                      After leaving, access to operational records, WiFi credentials, and keys is
                      revoked immediately; only your own historical summary remains readable.
                    </p>
                  </section>
                  <section className="space-y-1.5">
                    <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">3. Data control</h2>
                    <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                      You can update your profile from Settings anytime and request account assistance
                      through official support channels.
                    </p>
                  </section>
                </>
              )
            ) : bn ? (
              <>
                <p>এই অ্যাপটি ব্যবহার করে আপনি নিচের সাধারণ শর্তগুলোতে সম্মতি দিচ্ছেন।</p>
                <section className="space-y-1.5">
                  <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">১. সঠিক তথ্য প্রদান</h2>
                  <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                    মিল, বাজার, জমা ও টু-লেট পোস্টে সঠিক তথ্য দিন। ভুয়া সিট পোস্ট, অপব্যবহার বা হয়রানিমূলক মন্তব্য
                    অ্যাডমিন/ম্যানেজার সরিয়ে দিতে পারেন।
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">২. হিসাব ও অর্থ লেনদেন</h2>
                  <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                    মেস ফ্যামিলি (MessFamily) কেবল হিসাব রাখার একটি মাধ্যম; এটি কোনো পেমেন্ট গেটওয়ে নয়। অর্থের লেনদেন সদস্য ও
                    ম্যানেজার নিজেদের মধ্যে যাচাই করে সম্পন্ন করবেন।
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">৩. একটি সক্রিয় মেস নীতি</h2>
                  <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                    একটি অ্যাকাউন্ট এক সময়ে একটিই সক্রিয় মেসে যুক্ত থাকতে পারবে। পুরনো মেসে পুনরায় যোগ দিতে হলে
                    বর্তমান মেস থেকে বিদায় নিয়ে নতুন QR বা ইনভাইট লিংকের মাধ্যমে আবেদন করতে হবে।
                  </p>
                </section>
              </>
            ) : (
              <>
                <p>By using MessFamily, you agree to these basic terms.</p>
                <section className="space-y-1.5">
                  <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">1. Accurate information</h2>
                  <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                    Keep meal, bazar, deposit, and To-Let entries accurate. Misleading listings or
                    abusive content may be hidden or removed by moderators.
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">2. Accounting tool only</h2>
                  <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                    MessFamily is a recordkeeping tool, not a payment processor. All money transfers
                    are settled directly between members and managers.
                  </p>
                </section>
                <section className="space-y-1.5">
                  <h2 className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">3. One active mess rule</h2>
                  <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                    Each account can belong to one active mess at a time. Rejoining a previous mess
                    requires exiting the current mess and requesting approval through a valid QR or
                    invite link.
                  </p>
                </section>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-[#E3E9E4] dark:border-[#24372E] flex flex-wrap items-center justify-between gap-3 text-xs font-semibold">
            <Link
              to={isPrivacy ? '/terms' : '/privacy'}
              className="text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline whitespace-nowrap"
            >
              {isPrivacy
                ? bn
                  ? 'ব্যবহারের শর্তাবলী দেখুন →'
                  : 'View Terms of Use →'
                : bn
                  ? 'গোপনীয়তা নীতি দেখুন →'
                  : 'View Privacy Policy →'}
            </Link>
            <Link
              to="/find-seat"
              className="text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#0B5D3B] whitespace-nowrap"
            >
              {bn ? 'খালি সিট খুঁজুন' : 'Find Vacant Seats'}
            </Link>
          </div>
        </article>
      </main>
      <footer className="border-t border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A]">
        <DevelopedByXadik className="py-3" />
      </footer>
    </div>
  );
};
