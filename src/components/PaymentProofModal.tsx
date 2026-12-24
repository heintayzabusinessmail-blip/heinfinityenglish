import React, { useState } from 'react';
import {
  X,
  Upload,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Smartphone,
  Building2,
  AlertCircle,
  Globe,
} from 'lucide-react';
import { FinanceSettings, GeneralSettings, Invoice } from '../types/hq';
import { compressImageFileToDataUrl } from '../utils/finance';
import { formatMmk, getMyanmarTodayIso } from '../utils/myanmar';
import { countryCodeToFlag } from '../utils/worldTime';
import { logStudentSaveError } from '../utils/firestoreQuotaGuard';

interface PaymentProofModalProps {
  invoice: Invoice;
  financeSettings: FinanceSettings;
  generalSettings?: GeneralSettings;
  studentCountry?: string;
  onSubmit: (payload: {
    method: string;
    amountMmk: number;
    transactionId: string;
    paymentDate: string;
    proofUrl: string;
    note: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const PaymentProofModal: React.FC<PaymentProofModalProps> = ({
  invoice,
  financeSettings,
  generalSettings,
  studentCountry = 'MM',
  onSubmit,
  onClose,
}) => {
  const enabledMethods = financeSettings.paymentMethods.filter((m) => m.enabled);
  const countryCode = (studentCountry || 'MM').toUpperCase();
  const intlMethodsForStudent =
    generalSettings?.internationalPaymentsEnabled && countryCode !== 'MM'
      ? (generalSettings.internationalPaymentMethods || []).filter(
          (m) =>
            m.enabled &&
            (m.countries.includes(countryCode) || m.countries.includes('ALL_INTL'))
        )
      : [];
  const intlCurrencies = generalSettings?.internationalPaymentsEnabled
    ? (generalSettings.internationalCurrencies || []).filter((c) => c.enabled)
    : [];
  const remainingMmk = Math.max(0, invoice.totalMmk - invoice.paidAmountMmk);

  const [selectedMethod, setSelectedMethod] = useState<string>(
    intlMethodsForStudent[0]?.name || enabledMethods[0]?.name || 'KBZPay'
  );
  const [amountMmk, setAmountMmk] = useState<number>(remainingMmk || invoice.totalMmk);
  const [transactionId, setTransactionId] = useState('');
  const [paymentDate, setPaymentDate] = useState(getMyanmarTodayIso());
  const [proofUrl, setProofUrl] = useState('');
  const [note, setNote] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeMethodObj = enabledMethods.find((m) => m.name === selectedMethod);

  const handleCopyAccount = (id: string, num: string) => {
    navigator.clipboard?.writeText(num);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setUploadingImg(true);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setProofUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process screenshot.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!transactionId.trim()) {
      setErrorMsg('Please enter the Transaction ID / Reference number from your receipt.');
      return;
    }
    if (!amountMmk || amountMmk <= 0) {
      setErrorMsg('Please enter a valid MMK transfer amount.');
      return;
    }
    if (!proofUrl.trim()) {
      setErrorMsg('Please upload a payment screenshot or paste a Google Drive screenshot link.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        method: selectedMethod,
        amountMmk,
        transactionId: transactionId.trim(),
        paymentDate,
        proofUrl: proofUrl.trim(),
        note: note.trim(),
      });
      onClose();
    } catch (err) {
      logStudentSaveError(`PaymentProofModal.submit:${invoice.id}`, err);
      setErrorMsg("We couldn't send your payment proof yet. Please check your connection and try again in a few minutes.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] shadow-[0_16px_44px_rgba(31,26,28,0.14)] p-5 sm:p-7 my-4">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-black/15">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8A1F31]">
              Manual Myanmar Payment Proof
            </p>
            <h2 className="font-display font-semibold text-xl text-[#1F1A1C]">
              Pay Invoice {invoice.invoiceNumber}
            </h2>
            <p className="text-xs text-[#6E6468] mt-0.5">
              {invoice.className || invoice.courseTitle} · Balance Due:{' '}
              <strong className="text-[#8A1F31]">{formatMmk(remainingMmk)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-center hover:bg-[#FFF2EC] cursor-pointer"
            aria-label="Close payment modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step 1: Payment Methods */}
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1F1A1C] mb-2">
            Step 1: Transfer via an Approved Myanmar Payment Account
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {enabledMethods.map((m) => {
              const selected = m.name === selectedMethod;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMethod(m.name)}
                  className={`text-left p-3 rounded-2xl border transition cursor-pointer ${
                    selected
                      ? 'border-[#8A1F31] bg-[#FFF2EC]'
                      : 'border-black/15 bg-white hover:border-[#1B1B1F]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-semibold text-sm flex items-center gap-1.5">
                      {m.type === 'Mobile Wallet' ? (
                        <Smartphone className="w-4 h-4 text-[#8A1F31]" />
                      ) : (
                        <Building2 className="w-4 h-4 text-[#8A1F31]" />
                      )}
                      {m.name}
                    </span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white border border-black/15">
                      {m.type === 'Mobile Wallet' ? 'Wallet' : 'Bank'}
                    </span>
                  </div>
                  <p className="text-xs text-[#6E6468] mt-1">{m.accountName}</p>
                  <div className="flex items-center justify-between gap-2 mt-1.5">
                    <span className="font-mono font-bold text-xs text-[#1F1A1C]">
                      {m.accountNumber}
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleCopyAccount(m.id, m.accountNumber);
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') {
                          ev.stopPropagation();
                          handleCopyAccount(m.id, m.accountNumber);
                        }
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8A1F31] hover:underline"
                    >
                      {copiedId === m.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#2E8B57]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeMethodObj && (activeMethodObj.instructions || activeMethodObj.qrImageUrl) && (
            <div className="mt-3 p-3 rounded-xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] dark:border-[#2E272B] text-xs flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-[#1F1A1C]">
                {activeMethodObj.instructions ||
                  `Transfer to ${activeMethodObj.accountName} (${activeMethodObj.accountNumber}).`}
              </p>
              {activeMethodObj.qrImageUrl && (
                <a
                  href={activeMethodObj.qrImageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-[#8A1F31] underline"
                >
                  Open QR Code <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          )}
          {intlMethodsForStudent.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#EFE5E3] space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                International Options for {countryCodeToFlag(countryCode)} {countryCode}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {intlMethodsForStudent.map((im) => {
                  const selected = im.name === selectedMethod;
                  const curr = intlCurrencies.find((c) => c.code === im.currency);
                  const approxAmt =
                    curr && curr.rateFromMmk > 0
                      ? `${curr.symbol}${Math.ceil(remainingMmk / curr.rateFromMmk).toLocaleString()} ${curr.code}`
                      : im.currency;
                  return (
                    <button
                      key={im.id}
                      type="button"
                      onClick={() => setSelectedMethod(im.name)}
                      className={`text-left p-3 rounded-2xl border transition cursor-pointer ${
                        selected
                          ? 'border-[#8A1F31] bg-[#FFF2EC]'
                          : 'border-black/15 bg-white hover:border-[#1B1B1F]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-semibold text-sm">{im.name}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF6E0] text-[#8F5B14]">
                          ≈ {approxAmt}
                        </span>
                      </div>
                      <p className="text-xs text-[#6E6468] mt-1">{im.accountName}</p>
                      <p className="font-mono text-xs font-semibold text-[#1F1A1C] mt-1">
                        {im.accountDetails}
                      </p>
                      {im.instructions && (
                        <p className="text-[11px] text-[#6E6468] mt-1">{im.instructions}</p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Step 2: Upload Proof Form */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#1F1A1C]">
            Step 2: Upload Payment Proof & Transaction Details
          </p>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#C4342D]/10 border border-[#C4342D] text-[#C4342D] text-xs font-bold flex items-start gap-2 min-w-0 max-w-full">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="min-w-0 flex-1 break-words leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">Payment Method</label>
              <select
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                className="input-hq w-full min-h-[44px]"
              >
                {intlMethodsForStudent.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name} ({m.currency})
                  </option>
                ))}
                {enabledMethods.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Amount Transferred (MMK)</label>
              <input
                type="number"
                min={1}
                step={500}
                value={amountMmk}
                onChange={(e) => setAmountMmk(Number(e.target.value))}
                className="input-hq w-full min-h-[44px]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">Transaction ID / Ref Number *</label>
              <input
                type="text"
                placeholder="e.g. KBZ-20261125-441890"
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                className="input-hq w-full min-h-[44px]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Transfer Date (Myanmar Time)</label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="input-hq w-full min-h-[44px]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">
              Payment Screenshot (Upload Image OR Paste Google Drive Link) *
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <label className="btn-secondary min-h-[44px] px-4 py-2 text-xs flex items-center justify-center gap-2 cursor-pointer shrink-0">
                <Upload className="w-4 h-4" />
                {uploadingImg ? 'Compressing...' : 'Choose Screenshot'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
              <input
                type="text"
                placeholder="Or paste Google Drive / screenshot URL..."
                value={proofUrl.startsWith('data:image') ? 'Uploaded screenshot ready ✓' : proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                className="input-hq w-full min-h-[44px]"
              />
            </div>
            {proofUrl.startsWith('data:image') && (
              <div className="mt-2 flex items-center gap-3 p-2 rounded-xl bg-[#FFF2EC] border border-black/15">
                <img
                  src={proofUrl}
                  alt="Payment proof preview"
                  className="w-16 h-16 object-cover rounded-lg border border-black/20"
                />
                <div className="text-xs">
                  <p className="font-bold text-[#2E8B57] flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Screenshot attached & compressed
                  </p>
                  <button
                    type="button"
                    onClick={() => setProofUrl('')}
                    className="text-[#C4342D] underline mt-0.5 cursor-pointer"
                  >
                    Remove image
                  </button>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">Note (Optional)</label>
            <input
              type="text"
              placeholder="e.g. Sent from my mother's KBZPay account"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-hq w-full min-h-[44px]"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] font-bold text-sm hover:bg-black/5 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingImg}
              className="btn-primary min-h-[44px] px-6 py-2 text-sm flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Submitting Proof...' : 'Submit Payment Proof'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
