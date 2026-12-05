import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { SupabaseSetupNotice } from './SupabaseSetupNotice';
import type { ReactNode } from 'react';

export function ProtectedRoute({
  children,
  allowIncompleteOnboarding = false,
}: {
  children: ReactNode;
  allowIncompleteOnboarding?: boolean;
}) {
  const {
    isConfigured,
    user,
    loading,
    profileLoading,
    needsOnboarding,
    passwordRecoveryMode,
  } = useAuth();
  const location = useLocation();

  if (!isConfigured) {
    return <SupabaseSetupNotice />;
  }

  if (loading || (user && profileLoading)) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6" role="status" aria-label="Checking session">
        <div className="space-y-4">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-32 w-full animate-pulse rounded-xl bg-white border border-slate-200" />
          <div className="h-32 w-full animate-pulse rounded-xl bg-white border border-slate-200" />
        </div>
      </div>
    );
  }

  if (passwordRecoveryMode && location.pathname !== '/reset-password') {
    return <Navigate to="/reset-password" replace />;
  }

  if (!user) {
    return <Navigate to="/auth" state={{ from: location.pathname }} replace />;
  }

  if (!allowIncompleteOnboarding && needsOnboarding && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
}
