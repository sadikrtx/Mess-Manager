import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  LogOut,
  MapPin,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  getMembershipRoleLabel,
  getOneActiveMessBlockMessage,
  resolveEffectivePeriodRole,
} from '../lib/membershipPeriodEngine';
import type { MessWithRole } from '../lib/messService';

interface ActiveMessBlockCardProps {
  activeMess: MessWithRole;
  /** Optional target mess preview (used on invite links and claim codes) */
  previewName?: string;
  previewArea?: string;
  previewMemberCount?: number;
  previewBadge?: string;
  previewSubline?: string;
  myMemberId?: string | null;
  onGoToCurrent?: () => void;
  onStartLeave?: () => void;
}

export const ActiveMessBlockCard: React.FC<ActiveMessBlockCardProps> = ({
  activeMess,
  previewName,
  previewArea,
  previewMemberCount,
  previewBadge,
  previewSubline,
  myMemberId,
  onGoToCurrent,
  onStartLeave,
}) => {
  const { user } = useAuth();
  const { lang, bi } = usePreferences();
  const navigate = useNavigate();

  const effectiveRole = resolveEffectivePeriodRole(
    activeMess.myRole,
    activeMess.myIsHelper
  );
  const roleLabel = getMembershipRoleLabel(effectiveRole, lang);
  const isManager = activeMess.myRole === 'manager';
  const blockMessage = getOneActiveMessBlockMessage(activeMess.name, lang);

  const handleGoCurrent = () => {
    if (onGoToCurrent) {
      onGoToCurrent();
      return;
    }
    navigate(`/app?mess=${encodeURIComponent(activeMess.id)}`, { replace: true });
  };

  const handleStartLeave = () => {
    if (onStartLeave) {
      onStartLeave();
      return;
    }
    if (isManager) {
      navigate(`/app/polls?mess=${encodeURIComponent(activeMess.id)}&tab=election`);
      return;
    }
    const targetMemberId = myMemberId || user?.uid;
    if (targetMemberId) {
      navigate(
        `/app/members/${encodeURIComponent(targetMemberId)}?mess=${encodeURIComponent(activeMess.id)}`
      );
      return;
    }
    navigate(`/app/my?mess=${encodeURIComponent(activeMess.id)}`);
  };

  return (
    <div className="space-y-4">
      {previewName && (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6">
          <span className="inline-flex rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-semibold">
            {previewBadge || bi('মেস প্রিভিউ', 'Mess preview')}
          </span>
          <h2 className="mt-3 text-xl sm:text-2xl font-bold text-[#14201A] break-words">
            {previewName}
          </h2>
          {(previewArea || typeof previewMemberCount === 'number' || previewSubline) && (
            <div className="mt-2.5 space-y-1.5 text-sm text-[#5B6B62]">
              {previewArea && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                  <span>{previewArea}</span>
                </div>
              )}
              {typeof previewMemberCount === 'number' && (
                <div className="flex items-center gap-2 font-semibold text-[#14201A]">
                  <Users className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                  <span className="tabular-nums">
                    {bi(`সদস্য: ${previewMemberCount} জন`, `Members: ${previewMemberCount}`)}
                  </span>
                </div>
              )}
              {previewSubline && (
                <div className="text-xs font-medium text-[#5B6B62] tabular-nums">
                  {previewSubline}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div
        role="alert"
        className="rounded-2xl bg-white border border-[#F97316]/35 shadow-soft p-6 sm:p-7"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF7ED] text-[#F97316] border border-[#F97316]/20 flex items-center justify-center shrink-0">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg sm:text-xl font-bold text-[#14201A] leading-snug">
              {bi('একসাথে একটি মেসে থাকা যাবে', 'One active mess allowed')}
            </h3>
            <p className="mt-2 text-[15px] leading-relaxed font-medium text-[#14201A]">
              {blockMessage}
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#5B6B62]">
              {bi('বর্তমান সক্রিয় মেস', 'Current active mess')}
            </div>
            <div className="mt-0.5 text-base font-bold text-[#14201A] break-words">
              {activeMess.name}
            </div>
            {activeMess.myJoinDate && (
              <div className="mt-0.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                {bi('যোগদান:', 'Joined:')} {formatDisplayDate(activeMess.myJoinDate, lang)}
              </div>
            )}
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold shrink-0 ${
              isManager
                ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30'
                : 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20'
            }`}
          >
            {roleLabel}
          </span>
        </div>

        {isManager && (
          <p className="mt-3 text-xs font-medium text-[#B45309] bg-[#FFFBEB] border border-[#F59E0B]/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
            {bi(
              'আপনি এই মেসের ম্যানেজার। বিদায় নেওয়ার আগে অন্য একজন সদস্যের কাছে ম্যানেজার দায়িত্ব হস্তান্তর করুন।',
              'You are the manager of this mess. Hand over the manager role to another member before leaving.'
            )}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleGoCurrent}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-[15px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>{bi('বর্তমান মেসে যান', 'Go to current mess')}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={handleStartLeave}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] border border-[#F97316]/35 text-[#C2410C] font-semibold text-[15px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{bi('বিদায়ের প্রক্রিয়া শুরু করুন', 'Start leaving process')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
