import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { lookupCertificateById } from '../services/firestoreService';
import { Certificate } from '../types/hq';
import { formatMyanmarDate, TEACHER_HEIN_AVATAR } from '../utils/myanmar';
import { LanguageSwitch } from '../components/LanguageSwitch';

export const VerifyCertificatePage: React.FC = () => {
  const { t } = useTranslation();
  const { certId } = useParams<{ certId?: string }>();
  const navigate = useNavigate();
  const { demoData } = useAuth();

  const [inputCode, setInputCode] = useState(certId || '');
  const [loading, setLoading] = useState(Boolean(certId));
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [searchedId, setSearchedId] = useState<string>(certId || '');

  useEffect(() => {
    let active = true;
    const target = (certId || '').trim().toUpperCase();
    setInputCode(target);
    setSearchedId(target);

    if (!target) {
      setCertificate(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    (async () => {
      // 1. Check live Firestore public single-doc lookup (works with no login!)
      let found = await lookupCertificateById(target);
      // 2. Fallback to demo certificate registry if user is testing Demo Sandbox
      if (!found) {
        found =
          demoData.certificates.find((c) => c.id.toUpperCase() === target) || null;
      }
      if (active) {
        setCertificate(found);
        setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [certId, demoData.certificates]);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!clean) return;
    navigate(`/verify/${clean}`);
  };

  return (
    <div className="min-h-screen bg-[#FFF2EC] dark:bg-[#121216] text-[#1F1A1C] dark:text-white px-4 py-8 sm:py-14">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </Link>
          <LanguageSwitch compact />
        </div>

        {/* Brand Header Card */}
        <div className="hq-card p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <img
              src={TEACHER_HEIN_AVATAR}
              alt="Teacher Hein"
              className="w-14 h-14 rounded-full object-cover border border-[#8A1F31] ring-2 ring-[#8A1F31]/15"
            />
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#8A1F31] dark:text-[#FF8FA3]">
                Heinfinity English
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                {t('public.verifyTitle')}
              </h1>
              <p className="text-xs text-[#6E6468] dark:text-neutral-400 mt-0.5">
                {t('public.verifySubtitle')}
              </p>
            </div>
          </div>

          <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value.toUpperCase())}
              placeholder={t('public.verifyPlaceholder')}
              className="hq-input font-mono font-bold uppercase flex-1"
            />
            <button type="submit" className="hq-btn-primary shrink-0">
              <Search className="w-4 h-4" />
              {t('public.verifyButton')}
            </button>
          </form>

          <p className="text-xs text-[#6E6468] dark:text-neutral-400">
            Sample ID:{' '}
            <button
              type="button"
              onClick={() => navigate('/verify/HE-CERT-2026-B2-8421')}
              className="font-mono font-semibold text-[#8A1F31] dark:text-[#E0596F] underline"
            >
              HE-CERT-2026-B2-8421
            </button>
          </p>
        </div>

        {/* Verification Result */}
        {loading ? (
          <div className="hq-card p-8 text-center text-sm font-bold text-[#6E6468]">
            {t('common.loading')}
          </div>
        ) : searchedId && certificate && !certificate.revoked ? (
          <div className="hq-card border border-[#2E8B57]/35 p-6 sm:p-8 space-y-5 bg-white dark:bg-[#1B1B22]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-4">
              <div className="flex items-center gap-2.5 text-[#2E8B57] dark:text-[#7BE0A8]">
                <ShieldCheck className="w-8 h-8 shrink-0" />
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider">
                    {t('public.certificateValid')}
                  </p>
                  <p className="text-xs font-semibold text-[#6E6468] dark:text-neutral-400">
                    ID: <span className="font-mono font-bold">{certificate.id}</span>
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#8A1F31] text-white border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold">
                <Award className="w-4 h-4 text-[#8A1F31]" />
                CEFR {certificate.levelId} · {certificate.gradeLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6468] dark:text-neutral-400">
                  Awarded To
                </p>
                <p className="text-xl font-bold mt-0.5">{certificate.studentName}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6468] dark:text-neutral-400">
                  Program Completed
                </p>
                <p className="font-bold mt-0.5">
                  {certificate.courseTitle || certificate.className}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6468] dark:text-neutral-400">
                  Academic Standing
                </p>
                <p className="font-bold mt-0.5 flex items-center gap-1.5 text-[#2E8B57] dark:text-[#7BE0A8]">
                  <CheckCircle2 className="w-4 h-4" />
                  {certificate.weightedTotalPct}% Final Score · {certificate.attendancePct}% Attendance
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6468] dark:text-neutral-400">
                  Issued By &amp; Date
                </p>
                <p className="font-bold mt-0.5">{certificate.issuedBy}</p>
                <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                  {formatMyanmarDate(certificate.issuedAt)}
                </p>
              </div>
            </div>
          </div>
        ) : searchedId ? (
          <div className="hq-card border border-[#C4342D]/40 p-6 sm:p-8 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-[#C4342D] mx-auto" />
            <h2 className="text-lg font-bold">
              {certificate?.revoked
                ? 'Certificate Revoked'
                : 'No Matching Certificate Found'}
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6468] dark:text-neutral-300 max-w-md mx-auto">
              {certificate?.revoked
                ? `Certificate ${searchedId} has been marked revoked by Heinfinity English administration.`
                : `We could not find an active certificate matching ID "${searchedId}". Please double-check the exact ID on the A4 certificate.`}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
