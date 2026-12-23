import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { ENV_BAR_HEIGHT_PX, formatDocumentTitle, IS_TEST_ENV } from '../lib/env';
import { captureClientError } from '../lib/errorLogger';

interface ErrorBoundaryState {
  hasError: boolean;
  isSyncCrash: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, isSyncCrash: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message || '';
    const isSyncCrash =
      msg.includes('INTERNAL ASSERTION FAILED') && msg.includes('FIRESTORE');
    return { hasError: true, isSyncCrash };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Application ErrorBoundary caught an error:', error, info);
    captureClientError({ error, source: 'boundary' });
    try {
      document.documentElement.style.setProperty(
        '--env-bar-height',
        `${ENV_BAR_HEIGHT_PX}px`
      );
      document.title = formatDocumentTitle(
        'সমস্যা হয়েছে — Mess Manager'
      );
    } catch {
      // Ignore DOM access errors in restricted contexts
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <>
        {IS_TEST_ENV && (
          <div
            role="status"
            aria-live="polite"
            className="env-test-bar fixed top-0 left-0 right-0 z-[60] h-[28px] bg-[#F59E0B] text-[#14201A] flex items-center justify-center px-3 text-xs font-semibold tracking-tight border-b border-black/10"
          >
            <span>TEST — পরীক্ষার সাইট</span>
          </div>
        )}
        <div
          className={`min-h-dvh bg-[#F7F8F5] dark:bg-[#0B120E] flex flex-col items-center justify-center px-6 py-12 text-center ${
            IS_TEST_ENV ? 'pt-[calc(28px+3rem)]' : ''
          }`}
        >
          <div className="mb-8">
            <BrandLogo size="md" />
          </div>
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-7 flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-5">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-[#14201A] dark:text-[#F0F5F2]">
              {this.state.isSyncCrash
                ? 'লাইভ সিঙ্ক সাময়িকভাবে আটকে গেছে, আবার চেষ্টা করুন'
                : 'কিছু একটা সমস্যা হয়েছে, আবার চেষ্টা করুন'}
            </h1>
            {this.state.isSyncCrash && (
              <p className="mt-2 text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                পুনরায় সংযুক্ত হতে পেজ রিলোড করুন। আপনার সংরক্ষিত ডেটা নিরাপদ আছে।
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base px-5 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-5 h-5" />
              <span>পেইজ রিলোড করুন</span>
            </button>
          </div>
        </div>
      </>
    );
  }
}
