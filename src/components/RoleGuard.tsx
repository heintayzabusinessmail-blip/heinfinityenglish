import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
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
    firebaseUser,
    effectiveProfile,
    effectiveRole,
    loading,
    authError,
    isDemoSandbox,
    securitySettings,
    adminPinVerified,
    verifyAdminPin,
  } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [checkingPin, setCheckingPin] = useState(false);

  // Wait for BOTH onAuthStateChanged AND the users/{uid} profile before redirecting
  const isWaitingForAuthOrProfile =
    loading || (Boolean(firebaseUser) && !isDemoSandbox && !effectiveProfile && !authError);

  useEffect(() => {
    if (isWaitingForAuthOrProfile) return;
    if (!effectiveProfile || !effectiveRole) {
      console.warn(
        `[RoleGuard] Redirecting from "${location.pathname}" to "/" because no authenticated profile is active.`,
        {
          hasFirebaseUser: Boolean(firebaseUser),
          uid: firebaseUser?.uid || null,
          email: firebaseUser?.email || null,
          authError: authError || null,
        }
      );
    } else if (!allowedRoles.includes(effectiveRole)) {
      console.warn(
        `[RoleGuard] Access denied on "${location.pathname}" for role "${effectiveRole}". Allowed roles:`,
        allowedRoles
      );
    }
  }, [
    isWaitingForAuthOrProfile,
    effectiveProfile,
    effectiveRole,
    allowedRoles,
    location.pathname,
    firebaseUser,
    authError,
  ]);

  if (isWaitingForAuthOrProfile) {
    return (
      <Layout>
        <div className="py-20 text-center space-y-3">
          <div className="w-10 h-10 border-4 border-[#8A1F31] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#6E6468] dark:text-neutral-400">
            {t('auth.verifyingAccess')}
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
    let redirectLabel = t('auth.backToApproval');
    if (effectiveRole === 'student' || effectiveRole === 'guardian') {
      redirectTo = '/app';
      redirectLabel = t('auth.returnStudentPortal');
    } else if (effectiveRole === 'teacher') {
      redirectTo = '/teach';
      redirectLabel = t('auth.returnTeacherArea');
    } else if (effectiveRole === 'owner' || effectiveRole === 'admin') {
      redirectTo = '/admin';
      redirectLabel = t('auth.returnAdminDashboard');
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
        setPinError(t('auth.incorrectPin'));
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
              <h1 className="text-2xl font-semibold">{t('auth.adminPinTitle')}</h1>
              <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">
                {t('auth.adminPinBody')}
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
                {checkingPin ? t('auth.verifying') : t('auth.unlockAdmin')}
              </button>
            </form>
          </div>
        </div>
      </Layout>
    );
  }

  return <>{children}</>;
};
