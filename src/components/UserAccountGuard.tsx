import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import { DeactivatedAccountScreen } from './DeactivatedAccountScreen';

interface UserAccountGuardProps {
  children: React.ReactNode;
}

/**
 * Blocks deactivated user accounts from accessing any /app/* route
 * without touching their saved data or leaking admin information.
 */
export const UserAccountGuard: React.FC<UserAccountGuardProps> = ({
  children,
}) => {
  const { user, profile, authReady } = useAuth();

  if (authReady && user && profile?.deactivated === true) {
    return <DeactivatedAccountScreen />;
  }

  return <>{children}</>;
};
