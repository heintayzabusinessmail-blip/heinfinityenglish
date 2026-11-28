import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, KeyRound, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { redeemJoinCode } from '../services/firestoreService';
import { Layout } from '../components/Layout';
import { StatusChip } from '../components/StatusChip';

export const PendingApprovalPage: React.FC = () => {
  const { profile, effectiveRole } = useAuth();
  const navigate = useNavigate();

  const [code, setCode] = useState(() => sessionStorage.getItem('heinfinity_pending_join_code') || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (effectiveRole && effectiveRole !== 'pending') {
      if (effectiveRole === 'owner' || effectiveRole === 'admin') navigate('/admin', { replace: true });
      else if (effectiveRole === 'teacher') navigate('/teach', { replace: true });
      else navigate('/app', { replace: true });
    }
  }, [effectiveRole, navigate]);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await redeemJoinCode(code, profile);
      sessionStorage.removeItem('heinfinity_pending_join_code');
      setSuccessMsg(
        result.status === 'Waitlisted'
          ? `Added to waitlist for ${result.className}. Opening your Student Portal…`
          : `Welcome to ${result.className}! Opening your Student Portal…`
      );
      setTimeout(() => navigate('/app', { replace: true }), 1100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to redeem join code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-xl mx-auto py-8 space-y-6">
        <div className="hq-card p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-2 text-[#8A1F31] dark:text-[#E0596F] font-medium text-sm">
              <Clock className="w-5 h-5" />
              Account verification
            </div>
            <StatusChip label="Waiting for approval" tone="warning" />
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Waiting for approval
            </h1>
            <p className="text-sm text-[#6E6468] dark:text-[#A89CA0] leading-relaxed">
              Hi <strong className="text-[#1F1A1C] dark:text-[#F4EDEF] font-medium">{profile?.displayName}</strong>{' '}
              (<span className="font-mono text-xs">{profile?.email}</span>). Your Google account is
              signed in! To protect student privacy, new accounts stay pending until Teacher Hein
              approves your enrollment or you enter your class join code below.
            </p>
          </div>

          <form onSubmit={handleRedeem} className="space-y-3 pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <label htmlFor="pending-join-code" className="block text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
              Have a class join code? Unlock Student Portal now:
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 text-[#9A8F93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="pending-join-code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="e.g. B2-EVE-4M9P"
                  required
                  className="hq-input pl-10 font-mono uppercase tracking-wider"
                />
              </div>
              <button type="submit" disabled={submitting} className="hq-btn-primary">
                {submitting ? 'Checking…' : 'Join class'}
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
            Need help? Message Teacher Hein on Telegram at{' '}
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
    </Layout>
  );
};
