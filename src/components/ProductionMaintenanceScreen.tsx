import React, { useEffect } from 'react';
import { Wrench } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

/**
 * Shown only when the app resolves to `production` environment while the
 * production Firebase config is still an empty placeholder.
 */
export const ProductionMaintenanceScreen: React.FC = () => {
  useEffect(() => {
    document.documentElement.style.setProperty('--env-bar-height', '0px');
    document.title = 'মেস ফ্যামিলি (MessFamily) — সাইট এখনো চালু হয়নি';
  }, []);

  return (
    <main className="min-h-dvh bg-[#F7F8F5] text-[#14201A] flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-8">
        <BrandLogo size="md" />
      </div>
      <section className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 flex flex-col items-center">
        <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mb-5">
          <Wrench className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-[#14201A]">
          সাইট এখনো চালু হয়নি।
        </h1>
        <p className="mt-2.5 text-sm text-[#5B6B62] leading-relaxed">
          সার্ভার কনফিগারেশন সম্পন্ন হলেই মেস ফ্যামিলি (MessFamily) চালু হবে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।
        </p>
      </section>
    </main>
  );
};
