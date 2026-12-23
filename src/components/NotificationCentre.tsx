import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Calculator,
  CheckCheck,
  ClipboardList,
  HandCoins,
  Megaphone,
  MessageCircle,
  ShoppingBasket,
  Users,
  UtensilsCrossed,
  Video,
  Vote,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { useMess } from '../contexts/MessContext';
import { useNotifications } from '../contexts/NotificationContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatRelativeTimeLocalized } from '../lib/i18n';
import { normalizeInternalPath } from '../lib/cleanUrl';
import {
  getNotificationDisplayTitle,
  type NotificationType,
  type UserNotification,
} from '../lib/notificationService';

function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case 'notice':
      return { Icon: Megaphone, tint: 'bg-[#FFF7ED] text-[#F97316]' };
    case 'bazar':
      return { Icon: ShoppingBasket, tint: 'bg-[#FFF7ED] text-[#F97316]' };
    case 'deposit':
      return { Icon: Wallet, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'duty':
      return { Icon: ClipboardList, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'month':
      return { Icon: Calculator, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'meal':
      return { Icon: UtensilsCrossed, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'member':
      return { Icon: Users, tint: 'bg-[#F1F5F2] text-[#14201A]' };
    case 'chat':
      return { Icon: MessageCircle, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'poll':
      return { Icon: Vote, tint: 'bg-[#FFF7ED] text-[#F97316]' };
    case 'meeting':
      return { Icon: Video, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'settlement':
      return { Icon: HandCoins, tint: 'bg-[#FFF7ED] text-[#F97316]' };
    case 'complaint':
      return { Icon: Wrench, tint: 'bg-[#FFF7ED] text-[#F97316]' };
    default:
      return { Icon: Bell, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
  }
}

export const NotificationBell: React.FC = () => {
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications();
  const { selectMess, selectedMess, archivedMesses } = useMess();
  const { t, lang } = usePreferences();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (
        window.innerWidth >= 1024 &&
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [open]);

  const handleOpenNotification = async (item: UserNotification) => {
    setOpen(false);
    if (!item.read) {
      void markRead(item.id);
    }
    const targetMessId = item.link.messId || item.messId;
    const isOldMess =
      Boolean(targetMessId) && archivedMesses.some((m) => m.id === targetMessId);
    if (isOldMess && targetMessId) {
      navigate(`/app/archive/${targetMessId}`);
      return;
    }
    if (targetMessId && targetMessId !== selectedMess?.id) {
      await selectMess(targetMessId);
    }
    if (item.link.route) {
      navigate(normalizeInternalPath(item.link.route));
      return;
    }
    const base = item.link.tab === 'home' ? '/app' : `/app/${item.link.tab}`;
    navigate(base);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={t('header.notifications')}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26] transition-colors cursor-pointer"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F97316] text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Mobile Full-Screen Sheet / Desktop Popover Panel */}
          <div className="fixed inset-0 top-[var(--env-bar-height)] z-50 lg:inset-auto lg:top-full lg:right-0 lg:mt-2 lg:w-[400px] lg:max-h-[min(540px,calc(100dvh-var(--env-bar-height)-88px))] bg-white dark:bg-[#13201A] lg:rounded-2xl lg:border lg:border-[#E3E9E4] dark:lg:border-[#24382F] lg:shadow-soft flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[#E3E9E4] dark:border-[#24382F] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base font-bold text-[#14201A] dark:text-[#EAF2ED] truncate">
                  {t('notif.title')}
                </h2>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-[#FFF7ED] dark:bg-[#F97316]/20 text-[#F97316] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllRead()}
                    className="min-h-[34px] px-2.5 rounded-lg text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#1E2E26] inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>{t('notif.markAllRead')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('common.close')}
                  className="w-9 h-9 rounded-xl text-[#5B6B62] dark:text-[#9BB0A4] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Notification List */}
            <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] divide-y divide-[#E3E9E4] dark:divide-[#24382F]">
              {notifications.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-[#F7F8F5] dark:bg-[#1E2E26] text-[#5B6B62] dark:text-[#9BB0A4] flex items-center justify-center mx-auto">
                    <Bell className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF2ED]">
                    {t('notif.emptyTitle')}
                  </div>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] max-w-xs mx-auto leading-relaxed">
                    {t('notif.emptyBody')}
                  </p>
                </div>
              ) : (
                notifications.map((item) => {
                  const { Icon, tint } = getNotificationIcon(item.type);
                  const itemMessId = item.link.messId || item.messId;
                  const isPastMess =
                    Boolean(itemMessId) &&
                    archivedMesses.some((m) => m.id === itemMessId);
                  const isBroadcast = item.titleKey === 'notice_platform';
                  const hasDeepLink = Boolean(item.link.route);
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleOpenNotification(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenNotification(item);
                        }
                      }}
                      className={`w-full pl-4 pr-5 py-3.5 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                        item.read
                          ? 'hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26]'
                          : 'bg-[#EAF4EE]/60 hover:bg-[#EAF4EE] dark:bg-[#0B5D3B]/20 dark:hover:bg-[#0B5D3B]/30'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${tint}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] leading-snug">
                            {getNotificationDisplayTitle(item, lang)}
                          </span>
                          {!item.read && (
                            <span className="w-2 h-2 rounded-full bg-[#F97316] shrink-0 mt-1.5" />
                          )}
                        </div>
                        <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] mt-0.5 line-clamp-2 leading-relaxed">
                          {item.body}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                            <span>{formatRelativeTimeLocalized(item.createdAtMs, lang)}</span>
                            {isBroadcast && (
                              <span className="rounded bg-[#FFF7ED] dark:bg-[#F97316]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#C2410C] dark:text-[#FDBA74]">
                                {lang === 'en' ? 'Announcement' : 'ঘোষণা'}
                              </span>
                            )}
                            {isPastMess && (
                              <span className="rounded bg-[#F1F5F2] dark:bg-[#1E2E26] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                                {lang === 'en' ? 'Past mess' : 'পুরনো মেস'}
                              </span>
                            )}
                            {isBroadcast && hasDeepLink && (
                              <span className="text-[10px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                                {lang === 'en' ? 'Open →' : 'খুলুন →'}
                              </span>
                            )}
                          </div>
                          {isBroadcast && !item.read && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void markRead(item.id);
                              }}
                              className="min-h-[28px] px-2 rounded-lg text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-white/80 dark:hover:bg-[#1E2E26] transition-colors whitespace-nowrap cursor-pointer"
                            >
                              {lang === 'en' ? 'Mark read' : 'পড়েছি'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
