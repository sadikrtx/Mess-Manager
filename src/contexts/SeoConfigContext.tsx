import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_SEO_SETTINGS,
  getAreaOverride,
  isAreaPageEnabled,
  type AreaSeoOverride,
  type SeoSettings,
} from '../lib/growthSeoEngine';
import { captureReferralFromUrl, subscribeSeoConfig } from '../lib/growthSeoService';

interface SeoConfigContextValue {
  seoConfig: SeoSettings;
  loaded: boolean;
  isAreaEnabled: (slug: string) => boolean;
  getAreaSeoOverride: (slug: string) => AreaSeoOverride;
}

const SeoConfigContext = createContext<SeoConfigContextValue>({
  seoConfig: DEFAULT_SEO_SETTINGS,
  loaded: false,
  isAreaEnabled: () => true,
  getAreaSeoOverride: () => ({ enabled: true, seoTitle: '', seoDescription: '' }),
});

export const SeoConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [seoConfig, setSeoConfig] = useState<SeoSettings>(DEFAULT_SEO_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    // Capture any ?ref= invite code as early as possible across all entry routes
    captureReferralFromUrl();

    const unsub = subscribeSeoConfig((next) => {
      setSeoConfig(next);
      setLoaded(true);
    });
    return () => unsub();
  }, []);

  const value = useMemo<SeoConfigContextValue>(
    () => ({
      seoConfig,
      loaded,
      isAreaEnabled: (slug: string) => isAreaPageEnabled(seoConfig, slug),
      getAreaSeoOverride: (slug: string) => getAreaOverride(seoConfig, slug),
    }),
    [seoConfig, loaded]
  );

  return (
    <SeoConfigContext.Provider value={value}>
      {children}
    </SeoConfigContext.Provider>
  );
};

export function useSeoConfig(): SeoConfigContextValue {
  return useContext(SeoConfigContext);
}
