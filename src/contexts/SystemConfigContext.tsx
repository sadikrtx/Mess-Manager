import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_SYSTEM_CONFIG,
  type FeatureFlagKey,
  type SystemConfigDoc,
} from '../lib/systemHealthEngine';
import { subscribeSystemConfig } from '../lib/systemHealthService';

interface SystemConfigContextValue {
  config: SystemConfigDoc;
  loaded: boolean;
  isFeatureEnabled: (key: FeatureFlagKey) => boolean;
}

const SystemConfigContext = createContext<SystemConfigContextValue>({
  config: DEFAULT_SYSTEM_CONFIG,
  loaded: false,
  isFeatureEnabled: () => true,
});

export const SystemConfigProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [config, setConfig] = useState<SystemConfigDoc>(DEFAULT_SYSTEM_CONFIG);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const unsub = subscribeSystemConfig((next) => {
      setConfig(next);
      setLoaded(true);
    });
    return () => unsub();
  }, []);

  const value: SystemConfigContextValue = {
    config,
    loaded,
    isFeatureEnabled: (key: FeatureFlagKey) => config.flags[key] !== false,
  };

  return (
    <SystemConfigContext.Provider value={value}>
      {children}
    </SystemConfigContext.Provider>
  );
};

export function useSystemConfig(): SystemConfigContextValue {
  return useContext(SystemConfigContext);
}
