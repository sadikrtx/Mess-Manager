import React, { useState } from 'react';
import { LogOut, ShieldAlert } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useAuth } from '../contexts/AuthContext';

export const DeactivatedAccountScreen: React.FC = () => {
  const { profile, user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 text-center space-y-5">
        <div className="flex justify-center">
          <BrandLogo size="md" />
        </div>

        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center">
          <ShieldAlert className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-bold text-[#14201A]">
            আপনার অ্যাকাউন্টটি সাময়িকভাবে বন্ধ আছে
          </h1>
          <p className="text-sm text-[#5B6B62] leading-relaxed">
            এই অ্যাকাউন্ট থেকে এখন মেস ম্যানেজার ব্যবহার করা যাচ্ছে না। আপনার কোনো ডেটা মুছে ফেলা হয়নি। পুনরায় চালু করতে সাপোর্ট টিমের সাথে যোগাযোগ করুন।
          </p>
        </div>

        {profile?.deactivatedReason && (
          <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-4 py-3 text-left">
            <div className="text-xs font-bold text-[#92400E] mb-1">কারণ</div>
            <p className="text-sm text-[#14201A] break-words">
              {profile.deactivatedReason}
            </p>
          </div>
        )}

        {user?.email && (
          <p className="text-xs text-[#5B6B62] tabular-nums break-all">
            অ্যাকাউন্ট: {user.email}
          </p>
        )}

        <button
          type="button"
          disabled={loggingOut}
          onClick={() => void handleLogout()}
          className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{loggingOut ? 'লগআউট হচ্ছে...' : 'লগআউট করুন'}</span>
        </button>
      </div>
    </div>
  );
};
