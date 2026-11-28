import React, { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types/hq';
import { AccessDeniedPage } from '../pages/AccessDeniedPage';
import { Layout } from './Layout';

interface RoleGuardProps {
  allowedRoles: UserRole[];
  children: React.ReactNode;
  requireAdminPin?: boolean;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({
  allowedRoles,
  children,
  requireAdminPin = false,
}) => {
  const {
    effectiveProfile,
    effectiveRole,
    loading,
    isDemoSandbox,
    securitySettings,
    adminPinVerified,
    verifyAdminPin,
  } = useAuth();
  const location = useLocation();
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [checkingPin, setCheckingPin] = useState(false);

  if (loading) {
    return (
      <Layout>
        <div className="py-20 text-center space-y-3">
          <div className="w-10 h-10 border-4 border-[#8A1F31] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#6E6468] dark:text-neutral-400">
            Verifying Heinfinity English access…
          </p>
        </div>
      </Layout>
    );
  }

  if (!effectiveProfile || !effectiveRole) {
    return <Navigate to="/" replace />;
  }

  // Strict Section B2 Role Locking
  if (!allowedRoles.includes(effectiveRole)) {
    let redirectTo = '/pending';
    let redirectLabel = 'Back to Approval Screen';
    if (effectiveRole === 'student' || effectiveRole === 'guardian') {
      redirectTo = '/app';
      redirectLabel = 'Return to Student Portal';
    } else if (effectiveRole === 'teacher') {
      redirectTo = '/teach';
      redirectLabel = 'Return to Teacher Area';
    } else if (effectiveRole === 'owner' || effectiveRole === 'admin') {
      redirectTo = '/admin';
      redirectLabel = 'Return to Admin Dashboard';
    }

    return (
      <AccessDeniedPage
        redirectTo={redirectTo}
        redirectLabel={redirectLabel}
        attemptedPath={location.pathname}
      />
    );
  }

  // Extra Admin Protection (Section B2): 6-digit Admin PIN gate on new device/session
  const needsPin =
    requireAdminPin &&
    !isDemoSandbox &&
    securitySettings.adminPinEnabled &&
    Boolean(securitySettings.adminPinHash) &&
    !adminPinVerified;

  if (needsPin) {
    const handlePinSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setCheckingPin(true);
      setPinError(null);
      const ok = await verifyAdminPin(pinInput);
      setCheckingPin(false);
      if (!ok) {
        setPinError('Incorrect 6-digit Admin PIN. Please try again.');
        setPinInput('');
      }
    };

    return (
      <Layout>
        <div className="max-w-md mx-auto py-12">
          <div className="hq-card p-6 sm:p-8 space-y-5 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#F9ECEE] dark:bg-[#2C1A1F] text-[#8A1F31] dark:text-[#E0596F] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold">Admin PIN Required</h1>
              <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">
                Enter your 6-digit Heinfinity English Admin PIN to unlock this session.
              </p>
            </div>
            <form onSubmit={handlePinSubmit} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="hq-input text-center font-mono text-2xl tracking-[0.5em]"
                autoFocus
                required
              />
              {pinError && (
                <p className="text-xs font-bold text-[#C4342D]">{pinError}</p>
              )}
              <button type="submit" disabled={checkingPin || pinInput.length < 6} className="hq-btn-primary w-full">
                <ShieldCheck className="w-4 h-4" />
                {checkingPin ? 'Verifying…' : 'Unlock Admin Dashboard'}
              </button>
            </form>
          </div>
        </div>
      </Layout>
    );
  }

  return <>{children}</>;
};
