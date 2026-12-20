import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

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
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let isEn = false;
    try {
      isEn = localStorage.getItem('mm_active_lang') === 'en';
    } catch {
      isEn = false;
    }

    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col items-center justify-center px-6 py-12 text-center">
        <div className="mb-8">
          <BrandLogo size="md" />
        </div>
        <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-5">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-[#14201A]">
            {this.state.isSyncCrash
              ? isEn
                ? 'Live sync paused. Please reload.'
                : 'লাইভ সিঙ্ক সাময়িকভাবে আটকে গেছে।'
              : isEn
                ? 'Something went wrong.'
                : 'কিছু একটা সমস্যা হয়েছে।'}
          </h1>
          {this.state.isSyncCrash && (
            <p className="mt-2 text-xs text-[#5B6B62]">
              {isEn
                ? 'Reload to reconnect cleanly. Your saved data is safe.'
                : 'পুনরায় সংযুক্ত হতে পেইজ রিলোড করুন। আপনার সংরক্ষিত ডেটা নিরাপদ আছে।'}
            </p>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base px-5 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-5 h-5" />
            {isEn ? 'Reload page' : 'পেইজ রিলোড করুন'}
          </button>
        </div>
      </div>
    );
  }
}
