import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplet, Lock, PhoneCall, ShieldAlert } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  buildEmergencyTelHref,
  type EmergencyContact,
} from '../lib/emergencyEngine';
import { subscribeMyEmergencyContact } from '../lib/emergencyService';

interface EmergencyContactCardProps {
  messId: string;
  memberUid: string | null | undefined;
  isManager: boolean;
  isSelf: boolean;
}

/**
 * Private emergency contact card for MemberDetailPage.
 * Strictly visible only to the active manager and the member themselves.
 * Never rendered or subscribed for other members or outsiders.
 */
export const EmergencyContactCard: React.FC<EmergencyContactCardProps> = ({
  messId,
  memberUid,
  isManager,
  isSelf,
}) => {
  const { bi } = usePreferences();
  const navigate = useNavigate();
  const canView = Boolean(memberUid) && (isManager || isSelf);
  const [contact, setContact] = useState<EmergencyContact | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!canView || !memberUid) {
      setContact(null);
      setLoaded(true);
      return;
    }
    setLoaded(false);
    const unsub = subscribeMyEmergencyContact(
      messId,
      memberUid,
      (data) => {
        setContact(data);
        setLoaded(true);
      },
      () => {
        setContact(null);
        setLoaded(true);
      }
    );
    return () => unsub();
  }, [canView, messId, memberUid]);

  if (!canView) return null;

  const telHref = contact ? buildEmergencyTelHref(contact.phone) : '';

  return (
    <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-4 h-4 text-[#F97316] shrink-0" />
          <h3 className="text-sm font-bold text-[#14201A] dark:text-[#F1F5F2] truncate">
            {bi('জরুরি যোগাযোগ', 'Emergency contact')}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9BB0A3] shrink-0">
          <Lock className="w-3 h-3" />
          {bi('ম্যানেজার ও নিজে', 'Manager & self')}
        </span>
      </div>

      <div className="px-5 py-4">
        {!loaded ? (
          <div className="h-10 rounded-xl bg-[#F1F5F2] dark:bg-[#1D2E25] animate-pulse" />
        ) : contact ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[#14201A] dark:text-[#F1F5F2]">
                  {contact.name}
                </span>
                <span className="text-xs font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
                  ({contact.relation})
                </span>
                {contact.bloodGroup && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF2F2] dark:bg-[#3A1C1C] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                    <Droplet className="w-3 h-3" />
                    {contact.bloodGroup}
                  </span>
                )}
              </div>
              <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
                {contact.phone}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {telHref && (
                <a
                  href={telHref}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  {bi('কল করুন', 'Call')}
                </a>
              )}
              {isSelf && (
                <button
                  type="button"
                  onClick={() => navigate(`/app/emergency?mess=${messId}`)}
                  className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24382D] hover:bg-[#F7F8F5] dark:hover:bg-[#1D2E25] text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] cursor-pointer"
                >
                  {bi('সম্পাদনা', 'Edit')}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
              {isSelf
                ? bi(
                    'এখনও জরুরি যোগাযোগের তথ্য সংরক্ষণ করেননি।',
                    'You have not saved an emergency contact yet.'
                  )
                : bi(
                    'এই সদস্য এখনও জরুরি যোগাযোগের তথ্য দেননি।',
                    'This member has not added an emergency contact yet.'
                  )}
            </p>
            {isSelf && (
              <button
                type="button"
                onClick={() => navigate(`/app/emergency?mess=${messId}`)}
                className="min-h-[38px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#1D2E25] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold cursor-pointer"
              >
                {bi('যোগ করুন', 'Add now')}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
