import React, { useEffect } from 'react';
import { ShieldCheck, FileText, X } from 'lucide-react';
import type { AppLanguage } from '../lib/i18n';

export type LegalDocKind = 'privacy' | 'terms';

interface LegalSheetProps {
  kind: LegalDocKind;
  lang: AppLanguage;
  onClose: () => void;
}

export const LegalSheet: React.FC<LegalSheetProps> = ({ kind, lang, onClose }) => {
  const bn = lang !== 'en';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isPrivacy = kind === 'privacy';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[85dvh] w-full max-w-lg overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl flex flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-[#E3E9E4] px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4EE] text-[#0B5D3B]">
              {isPrivacy ? <ShieldCheck className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
            </span>
            <h2 className="truncate text-base font-bold text-[#14201A]">
              {isPrivacy
                ? bn
                  ? 'গোপনীয়তা নীতি'
                  : 'Privacy Policy'
                : bn
                  ? 'ব্যবহারের শর্তাবলী'
                  : 'Terms of Use'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4 text-sm leading-relaxed text-[#14201A]">
          {isPrivacy ? (
            bn ? (
              <>
                <p>
                  <strong>মেস ফ্যামিলি (MessFamily)</strong> আপনার মেসের মিল, বাজার ও হিসাব গোপনীয়ভাবে পরিচালনা
                  করতে তৈরি করা হয়েছে। কোনো ব্যক্তিগত তথ্য বিজ্ঞাপনের জন্য বিক্রি বা তৃতীয় পক্ষকে
                  দেওয়া হয় না।
                </p>
                <div>
                  <h3 className="font-bold text-[#0B5D3B] mb-1">কী তথ্য সংরক্ষিত হয়</h3>
                  <p className="text-[#5B6B62]">
                    আপনার অ্যাকাউন্টের নাম, ইমেইল, প্রোফাইল ছবি এবং আপনি যে মেসে যোগ দেন তার মিল,
                    বাজার, জমা, ফিক্সড খরচ ও মেম্বারশিপ তথ্য। ফোন নম্বর ও সঠিক ঠিকানা শুধু অনুমোদিত
                    ম্যানেজার/প্রাসঙ্গিক সদস্যকে দেখানো হয়।
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-[#0B5D3B] mb-1">নিরাপত্তা ও সীমাবদ্ধতা</h3>
                  <p className="text-[#5B6B62]">
                    প্রতিটি মেসের ব্যক্তিগত তথ্য শুধু সেই মেসের সক্রিয় সদস্যরাই দেখতে পান। মেস ছেড়ে
                    গেলে নতুন তথ্য, WiFi পাসওয়ার্ড ও চাবি রেজিস্টারে প্রবেশাধিকার সাথে সাথে বন্ধ হয়ে
                    যায়; শুধু নিজের পুরনো হিসাবের সারসংক্ষেপ দেখা যায়।
                  </p>
                </div>
              </>
            ) : (
              <>
                <p>
                  <strong>MessFamily</strong> helps shared messes track meals, bazar, and monthly
                  balances privately. Personal data is never sold or shared for advertising.
                </p>
                <div>
                  <h3 className="font-bold text-[#0B5D3B] mb-1">What data is stored</h3>
                  <p className="text-[#5B6B62]">
                    Your account name, email, avatar, and the meals, bazar entries, deposits, fixed
                    costs, and membership history for messes you belong to. Phone numbers and exact
                    addresses are restricted to authorized managers and accepted enquiries.
                  </p>
                </div>
                <div>
                  <h3 className="font-bold text-[#0B5D3B] mb-1">Access & isolation</h3>
                  <p className="text-[#5B6B62]">
                    Each mess&apos;s private records are visible only to active members of that mess.
                    After leaving, access to operational records, WiFi credentials, and keys is
                    revoked immediately; only your own historical summary remains readable.
                  </p>
                </div>
              </>
            )
          ) : bn ? (
            <>
              <p>
                এই অ্যাপটি ব্যবহার করে আপনি নিচের সাধারণ শর্তগুলোতে সম্মতি দিচ্ছেন।
              </p>
              <div>
                <h3 className="font-bold text-[#0B5D3B] mb-1">সঠিক তথ্য প্রদান</h3>
                <p className="text-[#5B6B62]">
                  মিল, বাজার, জমা ও টু-লেট পোস্টে সঠিক তথ্য দিন। ভুয়া সিট পোস্ট, অপব্যবহার বা হয়রানিমূলক
                  মন্তব্য অ্যাডমিন/ম্যানেজার সরিয়ে দিতে পারেন।
                </p>
              </div>
              <div>
                <h3 className="font-bold text-[#0B5D3B] mb-1">হিসাব ও অর্থ লেনদেন</h3>
                <p className="text-[#5B6B62]">
                  মেস ফ্যামিলি (MessFamily) কেবল হিসাব রাখার একটি মাধ্যম; এটি কোনো পেমেন্ট গেটওয়ে নয়। অর্থের
                  লেনদেন সদস্য ও ম্যানেজার নিজেদের মধ্যে যাচাই করে সম্পন্ন করবেন।
                </p>
              </div>
              <div>
                <h3 className="font-bold text-[#0B5D3B] mb-1">একটি সক্রিয় মেস নীতি</h3>
                <p className="text-[#5B6B62]">
                  একটি অ্যাকাউন্ট এক সময়ে একটিই সক্রিয় মেসে যুক্ত থাকতে পারবে। পুরনো মেসে পুনরায়
                  যোগ দিতে হলে বর্তমান মেস থেকে বিদায় নিয়ে নতুন QR বা ইনভাইট লিংকের মাধ্যমে আবেদন
                  করতে হবে।
                </p>
              </div>
            </>
          ) : (
            <>
              <p>By using MessFamily, you agree to these basic terms.</p>
              <div>
                <h3 className="font-bold text-[#0B5D3B] mb-1">Accurate information</h3>
                <p className="text-[#5B6B62]">
                  Keep meal, bazar, deposit, and To-Let entries accurate. Misleading listings or
                  abusive content may be hidden or removed by moderators.
                </p>
              </div>
              <div>
                <h3 className="font-bold text-[#0B5D3B] mb-1">Accounting tool only</h3>
                <p className="text-[#5B6B62]">
                  MessFamily is a recordkeeping tool, not a payment processor. All money transfers
                  are settled directly between members and managers.
                </p>
              </div>
              <div>
                <h3 className="font-bold text-[#0B5D3B] mb-1">One active mess rule</h3>
                <p className="text-[#5B6B62]">
                  Each account can belong to one active mess at a time. Rejoining a previous mess
                  requires exiting the current mess and requesting approval through a valid QR or
                  invite link.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="border-t border-[#E3E9E4] px-5 py-3.5 shrink-0 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-[#0B5D3B] px-5 text-sm font-bold text-white hover:bg-[#063D27] cursor-pointer"
          >
            {bn ? 'বুঝেছি' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
};
