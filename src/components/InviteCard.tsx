import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MessageCircle,
  Power,
  Printer,
  RefreshCw,
  Share2,
  ShieldOff,
} from 'lucide-react';
import { MessPosterModal } from './MessPosterModal';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { appendAuditLog } from '../lib/auditService';
import { computeVacantSeatsFromRooms } from '../lib/joinProEngine';
import { syncInvitePublicPreview } from '../lib/joinProService';
import {
  buildInviteLink,
  regenerateMessInviteCode,
  toggleMessInvite,
  type MessWithRole,
} from '../lib/messService';

interface InviteCardProps {
  mess: MessWithRole;
  /** When true (e.g. 3+ active members on হোম), card can collapse and remembers state per user */
  collapsible?: boolean;
  collapseStorageKey?: string;
  /** Stacked single-column layout for narrow sidebars so QR & buttons never overlap */
  compact?: boolean;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const InviteCard: React.FC<InviteCardProps> = ({
  mess,
  collapsible = false,
  collapseStorageKey,
  compact = false,
}) => {
  const { user, profile } = useAuth();
  const { patchLocalMess, members, rooms } = useMess();
  const { isOnline } = useOfflineSync();
  const { t, bi } = usePreferences();
  const { showToast } = useToast();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (!collapsible) return false;
    if (collapseStorageKey) {
      try {
        const stored = localStorage.getItem(collapseStorageKey);
        if (stored === '0') return false;
        if (stored === '1') return true;
      } catch {
        // ignore storage errors
      }
    }
    return true;
  });

  useEffect(() => {
    if (!collapsible) {
      setCollapsed(false);
      return;
    }
    if (collapseStorageKey) {
      try {
        const stored = localStorage.getItem(collapseStorageKey);
        if (stored === '0') {
          setCollapsed(false);
          return;
        }
        if (stored === '1') {
          setCollapsed(true);
          return;
        }
      } catch {
        // ignore
      }
    }
    setCollapsed(true);
  }, [collapsible, collapseStorageKey]);

  const handleToggleCollapse = () => {
    const next = !collapsed;
    setCollapsed(next);
    if (collapseStorageKey) {
      try {
        localStorage.setItem(collapseStorageKey, next ? '1' : '0');
      } catch {
        // ignore
      }
    }
  };

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);

  const activeMembers = members.filter((m) => m.status === 'active');
  const managerMember = activeMembers.find((m) => m.role === 'manager');
  const managerName = managerMember?.name || profile?.name || user?.displayName || null;
  const vacantSeats = computeVacantSeatsFromRooms(rooms, activeMembers.length);

  const inviteLink = buildInviteLink(mess.inviteCode);
  const shareText = bi(
    `${mess.name}-এ যোগ দিতে এই লিংকে চাপ দিন: ${inviteLink}`,
    `Tap this link to join ${mess.name}: ${inviteLink}`
  );
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(inviteLink, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#14201A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [inviteLink]);

  const handleCopyLink = async () => {
    if (!mess.inviteEnabled) return;
    const copied = await copyTextToClipboard(inviteLink);
    if (copied) {
      showToast(bi('লিংক কপি হয়েছে ✓', 'Link copied ✓'));
    } else {
      showToast(bi('লিংক কপি করা যায়নি।', 'Could not copy link.'), 'error');
    }
  };

  const handleShare = async () => {
    if (!mess.inviteEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: mess.name,
          text: shareText,
          url: inviteLink,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return;
        }
      }
    }
    await handleCopyLink();
  };

  const handleRegenerateConfirm = async () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (regenerating) return;
    setRegenerating(true);
    try {
      const nextCode = await regenerateMessInviteCode(mess, {
        managerName,
        vacantSeats,
      });
      patchLocalMess(mess.id, { inviteCode: nextCode });
      if (user) {
        void appendAuditLog(mess.id, {
          actorUid: user.uid,
          actorName: profile?.name || user.displayName || 'ম্যানেজার',
          actorRole: 'manager',
          type: 'settings',
          monthKey: null,
          memberId: null,
          text: 'নতুন আমন্ত্রণ কোড তৈরি করেছেন',
          before: mess.inviteCode,
          after: nextCode,
        });
      }
      setConfirmRegenerate(false);
      showToast(bi('নতুন কোড তৈরি হয়েছে ✓', 'New code created ✓'));
    } catch (err) {
      console.error('Regenerate invite code failed:', err);
      showToast(
        bi(
          'নতুন কোড তৈরি করা যায়নি। আবার চেষ্টা করুন।',
          'Could not generate a new code. Please try again.'
        ),
        'error'
      );
    } finally {
      setRegenerating(false);
    }
  };

  const handleToggleInvite = async () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (toggling) return;
    const nextEnabled = !mess.inviteEnabled;
    setToggling(true);
    try {
      await toggleMessInvite({
        messId: mess.id,
        inviteCode: mess.inviteCode,
        enabled: nextEnabled,
      });
      patchLocalMess(mess.id, { inviteEnabled: nextEnabled });
      if (user) {
        void appendAuditLog(mess.id, {
          actorUid: user.uid,
          actorName: profile?.name || user.displayName || 'ম্যানেজার',
          actorRole: 'manager',
          type: 'settings',
          monthKey: null,
          memberId: null,
          text: nextEnabled
            ? 'আমন্ত্রণ লিংক চালু করেছেন'
            : 'আমন্ত্রণ লিংক বন্ধ করেছেন',
          before: mess.inviteEnabled ? 'চালু' : 'বন্ধ',
          after: nextEnabled ? 'চালু' : 'বন্ধ',
        });
      }
      showToast(
        nextEnabled
          ? bi('আমন্ত্রণ চালু করা হয়েছে ✓', 'Invite enabled ✓')
          : bi('আমন্ত্রণ বন্ধ করা হয়েছে', 'Invite disabled')
      );
    } catch (err) {
      console.error('Toggle invite failed:', err);
      showToast(
        bi(
          'আমন্ত্রণ পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।',
          'Could not update invite settings. Please try again.'
        ),
        'error'
      );
    } finally {
      setToggling(false);
    }
  };

  const isDisabled = !mess.inviteEnabled;

  return (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6">
      {collapsible ? (
        <button
          type="button"
          onClick={handleToggleCollapse}
          aria-expanded={!collapsed}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
              {bi('সদস্যদের আমন্ত্রণ জানান', 'Invite members')}
            </h2>
            <p className="text-xs font-medium text-[#5B6B62] tabular-nums mt-0.5">
              {isDisabled
                ? bi('আমন্ত্রণ বন্ধ আছে', 'Invites paused')
                : bi(`কোড: ${mess.inviteCode}`, `Code: ${mess.inviteCode}`)}
            </p>
          </div>
          <span className="w-9 h-9 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0">
            {collapsed ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </span>
        </button>
      ) : (
        <h2 className="text-lg sm:text-xl font-bold text-[#14201A]">
          {bi('সদস্যদের আমন্ত্রণ জানান', 'Invite members')}
        </h2>
      )}

      {!collapsed && (
      <div
        className={
          compact
            ? 'mt-4 flex flex-col gap-4'
            : 'mt-5 grid grid-cols-1 md:grid-cols-12 gap-6 items-center'
        }
      >
        {/* Left / Top: QR Card with Mess Name above + Spaced Code below */}
        <div className={`${compact ? '' : 'md:col-span-5'} flex flex-col items-center`}>
          <div
            className={`relative w-full rounded-2xl bg-white border border-[#E3E9E4] p-4 flex flex-col items-center text-center ${
              compact ? 'max-w-[240px]' : 'max-w-[260px]'
            }`}
          >
            <div className="text-sm font-bold text-[#14201A] truncate max-w-full mb-2.5">
              {mess.name}
            </div>

            <div
              className={`relative ${
                compact ? 'w-[176px] h-[176px]' : 'w-[200px] h-[200px] sm:w-[208px] sm:h-[208px]'
              } rounded-xl bg-white border border-[#E3E9E4] flex items-center justify-center overflow-hidden ${
                isDisabled ? 'opacity-25 grayscale' : ''
              }`}
            >
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={bi(`${mess.name} আমন্ত্রণ QR কোড`, `${mess.name} invite QR code`)}
                  className={`${compact ? 'w-[168px] h-[168px]' : 'w-[196px] h-[196px]'} object-contain`}
                />
              ) : (
                <div className={`${compact ? 'w-[164px] h-[164px]' : 'w-[192px] h-[192px]'} bg-[#F7F8F5] animate-pulse rounded-lg`} />
              )}
            </div>

            <div
              className={`mt-3 text-2xl font-bold tracking-[0.26em] pl-[0.26em] text-[#0B5D3B] tabular-nums select-all ${
                isDisabled ? 'opacity-30' : ''
              }`}
            >
              {mess.inviteCode}
            </div>

            {isDisabled && (
              <div className="absolute inset-0 rounded-2xl bg-white/65 backdrop-blur-[1px] flex flex-col items-center justify-center p-4">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#14201A] text-white px-4 py-1.5 text-sm font-semibold shadow-sm">
                  <ShieldOff className="w-4 h-4" />
                  {bi('আমন্ত্রণ বন্ধ আছে', 'Invites paused')}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right / Bottom: Link + Primary Share Actions + Management Links */}
        <div className={`${compact ? '' : 'md:col-span-7'} flex flex-col min-w-0`}>
          <div
            className={`rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 text-xs sm:text-sm text-[#5B6B62] truncate ${
              isDisabled ? 'opacity-50 line-through' : ''
            }`}
            title={inviteLink}
          >
            {inviteLink}
          </div>

          {/* Action Row */}
          <div className={`mt-4 grid grid-cols-1 ${compact ? '' : 'sm:grid-cols-2'} gap-2.5`}>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => void handleCopyLink()}
              className="min-h-[46px] px-4 rounded-xl border border-[#0B5D3B] text-[#0B5D3B] hover:bg-[#EAF4EE] font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Copy className="w-4 h-4 shrink-0" />
              <span>{bi('লিংক কপি করুন', 'Copy link')}</span>
            </button>

            <button
              type="button"
              disabled={isDisabled}
              onClick={() => void handleShare()}
              className="min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>{bi('শেয়ার করুন', 'Share')}</span>
            </button>

            {isDisabled ? (
              <button
                type="button"
                disabled
                className={`${compact ? '' : 'sm:col-span-2'} min-h-[46px] px-4 rounded-xl bg-white border border-[#E3E9E4] text-[#5B6B62] font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap opacity-45 cursor-not-allowed`}
              >
                <MessageCircle className="w-5 h-5 text-[#25D366] shrink-0" />
                <span>{bi('WhatsApp-এ পাঠান', 'Send on WhatsApp')}</span>
              </button>
            ) : (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className={`${compact ? '' : 'sm:col-span-2'} min-h-[46px] px-4 rounded-xl bg-white border border-[#0B5D3B]/35 hover:border-[#25D366] hover:bg-[#F0FDF4] text-[#14201A] font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors`}
              >
                <MessageCircle className="w-5 h-5 text-[#25D366] shrink-0" />
                <span>{bi('WhatsApp-এ পাঠান', 'Send on WhatsApp')}</span>
              </a>
            )}

            <button
              type="button"
              disabled={isDisabled}
              onClick={() => {
                void syncInvitePublicPreview({
                  inviteCode: mess.inviteCode,
                  managerName,
                  vacantSeats,
                  approvalRequired: mess.joinApprovalRequired !== false,
                });
                setPosterOpen(true);
              }}
              className={`${compact ? '' : 'sm:col-span-2'} min-h-[46px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer`}
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>{bi('প্রিন্টযোগ্য পোস্টার ডাউনলোড', 'Download printable poster')}</span>
            </button>
          </div>

          <p className="mt-2.5 text-[11px] font-medium text-[#5B6B62]">
            {mess.joinApprovalRequired !== false
              ? bi(
                  'নিরাপত্তা: শুধুমাত্র আপনার শেয়ার করা QR/আমন্ত্রণ লিংক দিয়ে আবেদন করা যাবে এবং আপনার অনুমোদন ছাড়া কেউ যুক্ত হতে পারবে না।',
                  'Security: Only people with your shared QR/invite link can accept, and nobody joins without your approval.'
                )
              : bi(
                  'অটো-অ্যাপ্রুভাল চালু আছে: শুধুমাত্র আপনার শেয়ার করা QR/লিংক দিয়ে সরাসরি যোগ দিতে পারবেন।',
                  'Auto-approve is ON: visitors can join directly only with your shared QR/link.'
                )}
          </p>

          {/* Secondary Text-Button Row */}
          <div className="mt-4 pt-4 border-t border-[#E3E9E4] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={isDisabled || regenerating || toggling || !isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={() => setConfirmRegenerate(true)}
              className="min-h-[40px] text-sm font-semibold text-[#5B6B62] hover:text-[#0B5D3B] inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`} />
              <span>{bi('নতুন কোড বানান', 'Generate new code')}</span>
            </button>

            <button
              type="button"
              disabled={toggling || regenerating || !isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={() => void handleToggleInvite()}
              className={`min-h-[40px] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                isDisabled
                  ? 'text-[#0B5D3B] hover:text-[#063D27]'
                  : 'text-[#DC2626] hover:text-[#B91C1C]'
              }`}
            >
              {toggling ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Power className="w-4 h-4" />
              )}
              <span>
                {isDisabled
                  ? bi('আমন্ত্রণ চালু করুন', 'Enable invites')
                  : bi('আমন্ত্রণ বন্ধ করুন', 'Pause invites')}
              </span>
            </button>
          </div>
        </div>
      </div>
      )}

      {/* Confirmation Dialog for Code Regeneration */}
      {confirmRegenerate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="regen-confirm-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !regenerating) setConfirmRegenerate(false);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 pb-8 sm:p-7">
            <h3 id="regen-confirm-title" className="text-lg font-bold text-[#14201A] leading-snug">
              {bi(
                'নতুন কোড বানালে পুরোনো লিংক আর কাজ করবে না। ঠিক আছে?',
                'Generating a new code will deactivate the old invite link. Continue?'
              )}
            </h3>

            <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegenerateConfirm()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {regenerating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('ঠিক আছে', 'Confirm')}</span>
              </button>
              <button
                type="button"
                disabled={regenerating}
                onClick={() => setConfirmRegenerate(false)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      <MessPosterModal
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        messName={mess.name}
        area={mess.area}
        inviteCode={mess.inviteCode}
        managerName={managerName}
        vacantSeats={vacantSeats}
        defaultPhone={managerMember?.mobile ?? ''}
      />
    </section>
  );
};
