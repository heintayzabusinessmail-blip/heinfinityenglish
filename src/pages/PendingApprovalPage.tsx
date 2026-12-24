import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Clock, KeyRound, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { redeemJoinCode } from '../services/firestoreService';
import { formatJoinCodeInput, isJoinCodeComplete } from '../utils/myanmar';
import { Layout } from '../components/Layout';
import { StatusChip } from '../components/StatusChip';
import { getSeasonalThemeState } from '../config/seasonalTheme';
import { PineSprigSmall } from '../components/SeasonalDecor';

export const PendingApprovalPage: React.FC = () => {
  const { profile, effectiveRole } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [code, setCode] = useState(() =>
    formatJoinCodeInput(sessionStorage.getItem('heinfinity_pending_join_code') || '')
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const autoRedeemAttemptedRef = React.useRef(false);

  useEffect(() => {
    if (effectiveRole && effectiveRole !== 'pending') {
      if (effectiveRole === 'owner' || effectiveRole === 'admin') navigate('/admin', { replace: true });
      else if (effectiveRole === 'teacher') navigate('/teach', { replace: true });
      else navigate('/app', { replace: true });
    }
  }, [effectiveRole, navigate]);

  const executeJoinCodeRedeem = React.useCallback(
    async (targetCode: string) => {
      if (!profile) return;
      setError(null);
      setSubmitting(true);
      try {
        const result = await redeemJoinCode(targetCode, profile);
        try {
          sessionStorage.removeItem('heinfinity_pending_join_code');
        } catch {
          // Ignore storage error
        }
        setSuccessMsg(
          result.alreadyEnrolled
            ? `You are already in this class (${result.className} · Level ${result.levelId}).`
            : result.status === 'Waitlisted'
              ? t('auth.waitlistedSuccess', { className: result.className })
              : t('auth.joinedSuccess', { className: result.className })
        );
        setTimeout(() => navigate('/app', { replace: true }), 900);
      } catch (err) {
        setError(err instanceof Error ? err.message : t('auth.redeemError'));
      } finally {
        setSubmitting(false);
      }
    },
    [navigate, profile, t]
  );

  // Automatically redeem join code if student came from a class join link + Google Sign-In
  useEffect(() => {
    if (!profile || autoRedeemAttemptedRef.current) return;
    const pendingCode = formatJoinCodeInput(
      sessionStorage.getItem('heinfinity_pending_join_code') || ''
    );
    if (pendingCode && isJoinCodeComplete(pendingCode)) {
      autoRedeemAttemptedRef.current = true;
      executeJoinCodeRedeem(pendingCode);
    }
  }, [profile, executeJoinCodeRedeem]);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeJoinCodeRedeem(code);
  };

  const seasonalActive = getSeasonalThemeState().isActive;

  return (
    <Layout>
      <div className="max-w-xl mx-auto py-8 space-y-6">
        <div>
          {seasonalActive && (
            <div className="flex justify-center mb-2" aria-hidden="true">
              <PineSprigSmall className="w-24 h-6 opacity-85 dark:opacity-75" />
            </div>
          )}
          <div className="hq-card p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-2 text-[#8A1F31] dark:text-[#E0596F] font-medium text-sm">
              <Clock className="w-5 h-5" />
              {t('auth.accountVerification')}
            </div>
            <StatusChip label={t('auth.waitingApproval')} tone="warning" />
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {t('auth.waitingApproval')}
            </h1>
            <p className="text-sm text-[#6E6468] dark:text-[#A89CA0] leading-relaxed">
              {t('auth.pendingGreeting', {
                name: profile?.displayName || '',
                email: profile?.email || '',
              })}
            </p>
          </div>

          <form onSubmit={handleRedeem} className="space-y-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <label htmlFor="pending-join-code" className="block text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
              {t('auth.haveCodeUnlock')}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 text-[#9A8F93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="pending-join-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(formatJoinCodeInput(e.target.value))}
                  placeholder={t('landing.joinCodePlaceholder')}
                  required
                  autoComplete="off"
                  spellCheck={false}
                  className="hq-input hq-input-with-icon font-mono uppercase tracking-wider"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !isJoinCodeComplete(code)}
                className="hq-btn-primary w-full sm:w-auto disabled:opacity-45"
              >
                {submitting ? t('auth.checking') : t('landing.joinClassBtn')}
              </button>
            </div>

            {error && (
              <div className="flex items-center gap-2 text-xs font-medium text-[#A42620] dark:text-[#F48A84] bg-[#FCEBEA] dark:bg-[#C4342D]/15 border border-[#C4342D]/25 rounded-xl px-3.5 py-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            {successMsg && (
              <div className="flex items-center gap-2 text-xs font-medium text-[#1F6A41] dark:text-[#86E2B0] bg-[#E8F5EE] dark:bg-[#2E8B57]/15 border border-[#2E8B57]/25 rounded-xl px-3.5 py-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {successMsg}
              </div>
            )}
          </form>

          <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] pt-1">
            {t('auth.needHelpTelegram')}{' '}
            <a
              href="https://t.me/+959988265078"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline"
            >
              09988265078
            </a>
            .
          </div>
        </div>
        </div>
      </div>
    </Layout>
  );
};
