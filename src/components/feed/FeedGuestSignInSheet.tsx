import React from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Bookmark,
  Flag,
  Heart,
  LogIn,
  MessageCircle,
  MessageSquare,
  PenLine,
  Repeat2,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useEscapeKey, useModalBodyLock } from './modalUtils';

export type GuestSignInAction =
  | 'like'
  | 'comment'
  | 'enquire'
  | 'save'
  | 'post'
  | 'alert'
  | 'follow'
  | 'share_to_feed'
  | 'report';

export interface GuestSignInContext {
  action: GuestSignInAction;
  itemKey?: string;
  postId?: string;
  toletId?: string;
  messId?: string;
  memberUid?: string;
  title?: string;
}

export function buildFeedReturnPath(
  ctx?: GuestSignInContext | null,
  extra?: { tab?: string; area?: string; q?: string }
): string {
  const directPostId = ctx?.postId || ctx?.toletId;
  if (directPostId) {
    const params = new URLSearchParams();
    if (ctx?.action) params.set('action', ctx.action);
    const qs = params.toString();
    return qs
      ? `/post/${encodeURIComponent(directPostId)}?${qs}`
      : `/post/${encodeURIComponent(directPostId)}`;
  }

  const params = new URLSearchParams();
  if (ctx?.itemKey) params.set('item', ctx.itemKey);
  if (ctx?.messId) params.set('mess', ctx.messId);
  if (ctx?.memberUid) params.set('member', ctx.memberUid);
  if (ctx?.action) params.set('action', ctx.action);
  if (extra?.tab && extra.tab !== 'all') params.set('tab', extra.tab);
  if (extra?.area && extra.area !== 'all') params.set('area', extra.area);
  if (extra?.q && extra.q.trim()) params.set('q', extra.q.trim());

  const qs = params.toString();
  return qs ? `/app/feed?${qs}` : '/app/feed';
}

export function persistFeedReturnTarget(returnPath: string): void {
  try {
    sessionStorage.setItem('mm_post_login_redirect', returnPath);
  } catch {
    // ignore storage errors
  }
}

function getActionCopy(
  action: GuestSignInAction,
  bi: (bn: string, en: string) => string
): {
  title: string;
  body: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  switch (action) {
    case 'like':
      return {
        title: bi('রিয়্যাকশন দিতে সাইন ইন করুন', 'Sign in to react to this post'),
        body: bi(
          'পোস্টে লাইক বা রিয়্যাকশন দিতে আপনার মেসফ্যামিলি অ্যাকাউন্ট দিয়ে সাইন ইন করতে হবে।',
          'Sign in with your MessFamily account so your reaction is saved.'
        ),
        icon: Heart,
      };
    case 'comment':
      return {
        title: bi('মন্তব্য করতে সাইন ইন করুন', 'Sign in to comment or reply'),
        body: bi(
          'পোস্টে মন্তব্য বা রিপ্লাই লিখতে সাইন ইন করুন — এতে সবাই যাচাইকৃত সদস্যের সাথে কথা বলতে পারেন।',
          'Sign in to write a comment or reply with a verified profile.'
        ),
        icon: MessageCircle,
      };
    case 'enquire':
      return {
        title: bi('সিট নিয়ে কথা বলতে সাইন ইন করুন', 'Sign in to message the mess'),
        body: bi(
          'সিটের ভাড়া, ঠিকানা ও বিস্তারিত জানতে সরাসরি মেস ম্যানেজারকে নিরাপদ মেসেজ পাঠান।',
          'Sign in to send a direct enquiry to the mess manager safely.'
        ),
        icon: MessageSquare,
      };
    case 'save':
      return {
        title: bi('পোস্ট সেভ করতে সাইন ইন করুন', 'Sign in to save posts'),
        body: bi(
          'পছন্দের সিট ও পোস্ট পরে সহজে খুঁজে পেতে আপনার অ্যাকাউন্টে সেভ করে রাখুন।',
          'Keep your shortlisted seats and posts synced across devices.'
        ),
        icon: Bookmark,
      };
    case 'post':
      return {
        title: bi('পোস্ট তৈরি করতে সাইন ইন করুন', 'Sign in to share a post'),
        body: bi(
          'সিট খোঁজার পোস্ট, মেস অভিজ্ঞতা বা ছবি সবার সাথে শেয়ার করতে সাইন ইন করুন।',
          'Sign in to publish seat-wanted posts, updates, or photos.'
        ),
        icon: PenLine,
      };
    case 'alert':
      return {
        title: bi('সিট অ্যালার্ট চালু করতে সাইন ইন করুন', 'Sign in for instant seat alerts'),
        body: bi(
          'আপনার পছন্দের এলাকায় নতুন সিট খালি হলেই সাথে সাথে নোটিফিকেশন পাবেন।',
          'Get notified right away when seats open in your preferred areas.'
        ),
        icon: Bell,
      };
    case 'follow':
      return {
        title: bi('মেস ফলো করতে সাইন ইন করুন', 'Sign in to follow this mess'),
        body: bi(
          'নতুন সিট খালি হলে বা আপডেট এলে দ্রুত জানতে মেসটি ফলো করে রাখুন।',
          'Follow verified messes to see their seat updates faster.'
        ),
        icon: ShieldCheck,
      };
    case 'share_to_feed':
      return {
        title: bi('ফিডে শেয়ার করতে সাইন ইন করুন', 'Sign in to share to your feed'),
        body: bi(
          'অন্যদের সাহায্য করতে আপনার মন্তব্যসহ পোস্টটি ফিডে শেয়ার করুন।',
          'Sign in to repost this item to the community feed with your note.'
        ),
        icon: Repeat2,
      };
    case 'report':
      return {
        title: bi('অভিযোগ জানাতে সাইন ইন করুন', 'Sign in to report this post'),
        body: bi(
          'ভুয়া বা অসঙ্গত তথ্য রিভিউয়ের জন্য জমা দিতে সাইন ইন করা প্রয়োজন।',
          'Sign in so our moderation team can review your report.'
        ),
        icon: Flag,
      };
  }
}

interface FeedGuestSignInSheetProps {
  context: GuestSignInContext | null;
  filterContext?: { tab?: string; area?: string; q?: string };
  onClose: () => void;
}

export const FeedGuestSignInSheet: React.FC<FeedGuestSignInSheetProps> = ({
  context,
  filterContext,
  onClose,
}) => {
  const { bi } = usePreferences();
  const navigate = useNavigate();

  useModalBodyLock(Boolean(context));
  useEscapeKey(Boolean(context), onClose);

  if (!context || typeof document === 'undefined') return null;

  const copy = getActionCopy(context.action, bi);
  const Icon = copy.icon;
  const returnPath = buildFeedReturnPath(context, filterContext);

  const handleGoAuth = (mode: 'login' | 'signup') => {
    persistFeedReturnTarget(returnPath);
    onClose();
    const params = new URLSearchParams();
    if (mode === 'signup') params.set('mode', 'signup');
    params.set('next', returnPath);
    navigate(`/login?${params.toString()}`);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
      onClick={onClose}
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-[#14201A]/65 backdrop-blur-[2px] p-0 sm:p-4 pt-[calc(var(--env-bar-height)+3.75rem)] sm:pt-[calc(var(--env-bar-height)+4.5rem)]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[calc(100dvh-var(--env-bar-height)-4rem)] sm:max-h-[calc(100dvh-var(--env-bar-height)-5.5rem)] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl overflow-y-auto pb-safe sm:pb-0"
      >
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#E3E9E4] dark:border-[#2A3830] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" />
            </div>
            <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-snug">
              {copy.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-11 h-11 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] text-[#14201A] dark:text-[#EDF3EF] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {context.title && (
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] px-3.5 py-2.5 text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] line-clamp-2">
              {context.title}
            </div>
          )}

          <p className="text-sm text-[#405248] dark:text-[#B9C8BF] leading-relaxed">
            {copy.body}
          </p>

          <p className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE]/80 dark:bg-[#173025] rounded-xl px-3.5 py-2.5">
            {bi(
              'সাইন ইন করার পর আপনি স্বয়ংক্রিয়ভাবে ঠিক এই পোস্ট ও ফিডে ফিরে আসবেন।',
              'After signing in, you will return right back to this post and feed.'
            )}
          </p>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => handleGoAuth('login')}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{bi('সাইন ইন করুন', 'Sign in')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleGoAuth('signup')}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] dark:bg-[#2F1D10] dark:hover:bg-[#3B2414] border border-[#F97316]/35 text-[#C2410C] dark:text-[#FDBA74] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>{bi('নতুন অ্যাকাউন্ট খুলুন', 'Create account')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#405248] dark:text-[#B9C8BF] text-sm font-bold cursor-pointer transition-colors"
            >
              {bi('বাতিল', 'Cancel')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
