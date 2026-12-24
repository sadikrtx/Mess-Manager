import React, { useEffect, useState } from 'react';
import {
  BRAND_NAME_BN,
  BRAND_NAME_EN,
  getActiveBrandLogoUrl,
} from '../lib/brand';

interface BrandIconProps {
  className?: string;
}

/**
 * Single source of truth for the MessFamily (মেস ফ্যামিলি) mark.
 * Renders the owner-uploaded logo slot (`VITE_BRAND_LOGO_URL` or admin preview)
 * when set, and falls back gracefully to the clean house + bowl SVG mark.
 */
export const BrandIcon: React.FC<BrandIconProps> = ({ className = 'w-9 h-9' }) => {
  const [logoUrl, setLogoUrl] = useState<string>(() => getActiveBrandLogoUrl());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const sync = () => {
      setFailed(false);
      setLogoUrl(getActiveBrandLogoUrl());
    };
    window.addEventListener('mf-brand-logo-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('mf-brand-logo-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (logoUrl && !failed) {
    return (
      <img
        src={logoUrl}
        alt={BRAND_NAME_EN}
        onError={() => setFailed(true)}
        className={`${className} rounded-xl object-contain bg-white`}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#0B5D3B" />
      <path
        d="M12 29L32 13L52 29"
        stroke="#FFFFFF"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 25V47C18 48.6569 19.3431 50 21 50H43C44.6569 50 46 48.6569 46 47V25"
        stroke="#FFFFFF"
        strokeWidth="3.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M23 34H41C41 39.5228 36.9706 44 32 44C27.0294 44 23 39.5228 23 34Z"
        stroke="#FFFFFF"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28 28.5C28 26.8 29.3 26.5 29.3 25M35.5 28.5C35.5 26.8 36.8 26.5 36.8 25"
        stroke="#F97316"
        strokeWidth="2.75"
        strokeLinecap="round"
      />
    </svg>
  );
};

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  lang?: 'bn' | 'en';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  size = 'md',
  lang,
}) => {
  const iconSize =
    size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textSize =
    size === 'sm' ? 'text-[17px]' : size === 'lg' ? 'text-2xl' : 'text-[19px]';
  const textColor = variant === 'dark' ? 'text-white' : 'text-[#14201A]';
  const label = lang === 'en' ? BRAND_NAME_EN : BRAND_NAME_BN;

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap select-none">
      <span
        className={
          variant === 'dark'
            ? 'rounded-[11px] ring-1 ring-white/25 inline-flex'
            : 'inline-flex'
        }
      >
        <BrandIcon className={iconSize} />
      </span>
      <span className={`font-bold tracking-tight leading-tight py-0.5 ${textSize} ${textColor}`}>
        {label}
      </span>
    </span>
  );
};
