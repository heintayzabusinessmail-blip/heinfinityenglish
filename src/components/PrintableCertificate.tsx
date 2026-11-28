import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Award, Check, Copy, ExternalLink, Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Certificate } from '../types/hq';
import { formatMyanmarDate, TEACHER_HEIN_AVATAR } from '../utils/myanmar';

interface PrintableCertificateProps {
  certificate: Certificate;
  onClose: () => void;
}

export const PrintableCertificate: React.FC<PrintableCertificateProps> = ({
  certificate,
  onClose,
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const verifyPath = `/verify/${certificate.id}`;
  const verifyUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${verifyPath}` : verifyPath;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-[900px] my-auto space-y-3">
        {/* Controls (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white text-[#1F1A1C] px-5 py-3.5 rounded-2xl border border-[#EFE5E3] shadow-lg">
          <div>
            <p className="text-xs font-medium text-[#8A1F31]">
              {t('documents.certificateTitle')} · <span className="font-mono">{certificate.id}</span>
            </p>
            <p className="text-sm font-semibold">
              {certificate.studentName} · CEFR {certificate.levelId} ({certificate.gradeLabel})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="hq-btn-secondary text-xs min-h-[40px]"
            >
              {copied ? <Check className="w-4 h-4 text-[#2E8B57]" /> : <Copy className="w-4 h-4" />}
              {copied ? t('common.copied') : t('common.copy')}
            </button>
            <a
              href={verifyPath}
              target="_blank"
              rel="noreferrer"
              className="hq-btn-ghost text-xs min-h-[40px]"
            >
              <ExternalLink className="w-4 h-4" />
              {t('nav.verifyCertificate')}
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="hq-btn-primary text-xs min-h-[40px]"
            >
              <Printer className="w-4 h-4" />
              {t('common.print')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="w-9 h-9 rounded-xl border border-[#EFE5E3] hover:bg-[#FAF5F4] flex items-center justify-center text-[#6E6468]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Certificate — Clean white sheet, crimson title, thin #EFE5E3 lines */}
        <div className="print-sheet bg-white text-[#1F1A1C] rounded-2xl border border-[#EFE5E3] p-4 sm:p-6 shadow-[0_12px_36px_rgba(31,26,28,0.1)]">
          <div className="border border-[#8A1F31]/25 rounded-xl p-6 sm:p-10 relative overflow-hidden bg-white space-y-7">
            {/* Subtle top accent bar */}
            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#8A1F31] via-[#FFD23F] to-[#8A1F31]" />

            {/* Top Brand Emblem */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-3">
                <img
                  src={TEACHER_HEIN_AVATAR}
                  alt="Teacher Hein"
                  className="w-12 h-12 rounded-full object-cover border border-[#EFE5E3]"
                />
                <div>
                  <p className="font-brand text-sm font-bold tracking-tight text-[#8A1F31]">
                    Heinfinity English
                  </p>
                  <p className="text-xs text-[#6E6468]">
                    Online English Academy · Myanmar · “Say it out loud.”
                  </p>
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F9ECEE] text-[#8A1F31] text-xs font-semibold">
                <Award className="w-4 h-4" />
                CEFR Level {certificate.levelId}
              </div>
            </div>

            {/* Centerpiece */}
            <div className="text-center py-6 space-y-3 border-y border-[#EFE5E3]">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8A1F31]">
                {t('documents.certificateTitle')}
              </p>
              <p className="text-sm text-[#6E6468]">
                {t('documents.certificateAwardedTo')}
              </p>
              <h1 className="font-heading text-3xl sm:text-5xl font-bold tracking-tight text-[#1F1A1C]">
                {certificate.studentName}
              </h1>
              <p className="text-sm sm:text-base text-[#6E6468] max-w-xl mx-auto leading-relaxed">
                {t('documents.certificateCompleted')}{' '}
                <strong className="text-[#8A1F31] font-semibold">
                  {certificate.courseTitle || certificate.className}
                </strong>{' '}
                · <strong className="text-[#1F1A1C] font-semibold">Heinfinity English</strong> ({certificate.gradeLabel})
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-3">
                <span className="px-3.5 py-1 rounded-full bg-[#F9ECEE] text-[#8A1F31] text-xs font-medium">
                  {t('documents.overallGrade')}: <strong className="font-semibold tabular-nums">{certificate.weightedTotalPct}%</strong>
                </span>
                <span className="px-3.5 py-1 rounded-full bg-[#E8F5EE] text-[#1F6A41] text-xs font-medium">
                  {t('documents.attendanceSummary')}: <strong className="font-semibold tabular-nums">{certificate.attendancePct}%</strong>
                </span>
                <span className="px-3.5 py-1 rounded-full bg-[#FFF6E0] text-[#8F5B14] text-xs font-medium">
                  {t('common.status')}: <strong className="font-semibold">{certificate.gradeLabel}</strong>
                </span>
              </div>
            </div>

            {/* Signature & QR Verification Footer */}
            <div className="flex flex-col sm:flex-row items-center sm:items-end justify-between gap-6 pt-2">
              <div className="text-center sm:text-left space-y-1">
                <p className="font-serif italic text-2xl text-[#8A1F31] font-semibold">
                  Teacher Hein
                </p>
                <div className="w-48 h-px bg-[#EFE5E3] mx-auto sm:mx-0" />
                <p className="text-xs font-semibold text-[#1F1A1C]">
                  {certificate.issuedBy || 'Teacher Hein (CELTA & TESOL)'}
                </p>
                <p className="text-[11px] text-[#6E6468]">
                  {t('documents.certificateIssuedBy')} · {formatMyanmarDate(certificate.issuedAt)}
                </p>
              </div>

              <div className="flex items-center gap-3.5 bg-[#FCF8F7] border border-[#EFE5E3] rounded-xl p-3">
                <QRCodeSVG value={verifyUrl} size={72} level="M" />
                <div className="text-left space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8A1F31]">
                    {t('nav.verifyCertificate')}
                  </p>
                  <p className="font-mono text-xs font-semibold text-[#1F1A1C]">
                    {certificate.id}
                  </p>
                  <p className="text-[10px] text-[#6E6468] max-w-[160px] break-all">
                    {t('documents.certificateScanQr')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
