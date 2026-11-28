import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, RefreshCw, QrCode, Link2, Power } from 'lucide-react';
import { ClassCohort } from '../types/hq';
import { StatusChip } from './StatusChip';

interface JoinCodeCardProps {
  cohort: ClassCohort;
  onRegenerate?: () => Promise<void>;
  onToggleActive?: (active: boolean) => Promise<void>;
  readOnly?: boolean;
}

export const JoinCodeCard: React.FC<JoinCodeCardProps> = ({
  cohort,
  onRegenerate,
  onToggleActive,
  readOnly = false,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [busy, setBusy] = useState(false);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?join=${encodeURIComponent(cohort.joinCode)}`
      : `/?join=${encodeURIComponent(cohort.joinCode)}`;

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-[#181417] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="text-xs font-semibold text-[#6E6468] dark:text-neutral-400">
            Student Join Code
          </div>
          <div className="font-mono text-lg font-bold tracking-wider text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
            {cohort.joinCode}
          </div>
        </div>
        <StatusChip
          label={cohort.joinCodeActive ? 'Active' : 'Expired'}
          tone={cohort.joinCodeActive ? 'success' : 'danger'}
        />
      </div>

      {cohort.joinCodeExpiresAt && (
        <div className="text-xs text-[#6E6468] dark:text-neutral-400">
          Valid until: <span className="font-semibold tabular-nums">{cohort.joinCodeExpiresAt}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => copyText(cohort.joinCode, 'code')}
          className="hq-btn-ghost text-xs px-3 min-h-[40px]"
        >
          {copiedCode ? <Check className="w-3.5 h-3.5 text-[#2E8B57]" /> : <Copy className="w-3.5 h-3.5" />}
          {copiedCode ? 'Copied code' : 'Copy code'}
        </button>
        <button
          type="button"
          onClick={() => copyText(inviteUrl, 'link')}
          className="hq-btn-ghost text-xs px-3 min-h-[40px]"
        >
          {copiedLink ? <Check className="w-3.5 h-3.5 text-[#2E8B57]" /> : <Link2 className="w-3.5 h-3.5" />}
          {copiedLink ? 'Link copied' : 'Copy invite link'}
        </button>
        <button
          type="button"
          onClick={() => setShowQr((v) => !v)}
          className="hq-btn-ghost text-xs px-3 min-h-[40px]"
        >
          <QrCode className="w-3.5 h-3.5" />
          {showQr ? 'Hide QR' : 'QR code'}
        </button>

        {!readOnly && onRegenerate && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onRegenerate();
              } finally {
                setBusy(false);
              }
            }}
            className="hq-btn-secondary text-xs px-3 min-h-[40px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            Regenerate
          </button>
        )}

        {!readOnly && onToggleActive && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onToggleActive(!cohort.joinCodeActive);
              } finally {
                setBusy(false);
              }
            }}
            className="hq-btn-ghost text-xs px-3 min-h-[40px]"
          >
            <Power className="w-3.5 h-3.5" />
            {cohort.joinCodeActive ? 'Expire' : 'Activate'}
          </button>
        )}
      </div>

      {showQr && (
        <div className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] flex flex-col sm:flex-row items-center gap-4">
          <div className="p-3 bg-white rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
            <QRCodeSVG value={inviteUrl} size={136} fgColor="#1B1B1F" bgColor="#FFFFFF" />
          </div>
          <div className="text-xs text-[#6E6468] dark:text-neutral-300 space-y-1">
            <div className="font-bold text-[#1F1A1C] dark:text-white">Scan to join {cohort.name}</div>
            <p>Students scan this QR code or open the link, sign in with Google, and join the class automatically.</p>
            <code className="block text-[11px] bg-white dark:bg-[#1F1A1D] px-2 py-1 rounded border border-[#EFE5E3] dark:border-[#2E272B] break-all">
              {inviteUrl}
            </code>
          </div>
        </div>
      )}
    </div>
  );
};
