import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, Share2, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { fetchMyReferralStats } from '../lib/growthSeoService';

export const ReferralInviteCard: React.FC = () => {
  const { user } = useAuth();
  const { lang } = usePreferences();
  const { showToast } = useToast();
  const bn = lang !== 'en';

  const [code, setCode] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [referredCount, setReferredCount] = useState<number | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    void fetchMyReferralStats(user.uid).then((stats) => {
      if (!active) return;
      setCode(stats.code);
      setInviteUrl(stats.inviteUrl);
      setReferredCount(stats.referredCount);
    });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  if (!user) return null;

  const handleCopy = async (kind: 'code' | 'link') => {
    const val = kind === 'code' ? code : inviteUrl;
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopied(kind);
      showToast(
        kind === 'code'
          ? bn
            ? 'ইনভাইট কোড কপি হয়েছে'
            : 'Invite code copied'
          : bn
            ? 'ইনভাইট লিংক কপি হয়েছে'
            : 'Invite link copied'
      );
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      showToast(bn ? 'কপি করা যায়নি' : 'Could not copy', 'error');
    }
  };

  const handleShare = async () => {
    if (!inviteUrl) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'MessFamily',
          text: bn
            ? 'মেস ফ্যামিলি (MessFamily) অ্যাপে সহজে মেসের হিসাব ও খালি সিট খুঁজুন। আমার ইনভাইট লিংক:'
            : 'Manage your mess accounts and find vacant seats with MessFamily:',
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopy('link');
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
            <Link2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'বন্ধুকে ইনভাইট করুন (রেফারেল)' : 'Invite a Friend (Referral)'}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5 leading-relaxed">
              {bn
                ? 'আপনার ব্যক্তিগত লিংক বা কোড শেয়ার করে পরিচিতদের যুক্ত করুন। এখানে কোনো পুরস্কার বা আর্থিক প্রতিশ্রুতি নেই।'
                : 'Share your personal invite link or code to track who joins through you. No financial reward or payout is implied.'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-center shrink-0">
          <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1 justify-center">
            <Users className="w-3 h-3" />
            <span>{bn ? 'যুক্ত হয়েছেন' : 'Joined'}</span>
          </div>
          <div className="text-base font-bold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7]">
            {referredCount === null ? '—' : referredCount}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-2.5">
        <button
          type="button"
          onClick={() => void handleCopy('code')}
          disabled={!code}
          className="min-h-[44px] px-4 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/40 text-sm font-mono font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
        >
          <span>{code || '…'}</span>
          {copied === 'code' ? (
            <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          ) : (
            <Copy className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0]" />
          )}
        </button>

        <div className="flex gap-2 min-w-0">
          <input
            type="text"
            readOnly
            value={inviteUrl}
            aria-label={bn ? 'ইনভাইট লিংক' : 'Invite link'}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-xs text-[#5B6B62] dark:text-[#98ABA0]"
          />
          <button
            type="button"
            onClick={() => void handleShare()}
            disabled={!inviteUrl}
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
          >
            {copied === 'link' ? (
              <Check className="w-4 h-4" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
            <span>{bn ? 'শেয়ার' : 'Share'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
