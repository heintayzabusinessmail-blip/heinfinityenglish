import React from 'react';
import { useTranslation } from 'react-i18next';
import { Printer, X, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Invoice, PaymentProof } from '../types/hq';
import { formatMmk, formatMyanmarDate, TEACHER_HEIN_AVATAR } from '../utils/myanmar';

interface PrintableReceiptProps {
  invoice: Invoice;
  payments?: PaymentProof[];
  onClose: () => void;
}

export const PrintableReceipt: React.FC<PrintableReceiptProps> = ({
  invoice,
  payments = [],
  onClose,
}) => {
  const { t } = useTranslation();
  const verifiedPayments = payments.filter(
    (p) => p.invoiceId === invoice.id && p.status === 'Verified'
  );
  const balanceMmk = Math.max(0, invoice.totalMmk - invoice.paidAmountMmk);

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-3xl space-y-3">
        {/* Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white text-[#1F1A1C] px-5 py-3.5 rounded-2xl border border-[#EFE5E3] shadow-lg">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="w-4 h-4 text-[#2E8B57]" />
            <span>{t('documents.receiptTitle')} · {invoice.receiptNumber || invoice.invoiceNumber}</span>
          </div>
          <div className="flex items-center gap-2">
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
              className="hq-btn-secondary text-xs min-h-[40px]"
            >
              <X className="w-4 h-4" />
              {t('common.close')}
            </button>
          </div>
        </div>

        {/* Printable A4 Receipt Sheet */}
        <div className="print-sheet bg-white text-[#1F1A1C] rounded-2xl border border-[#EFE5E3] shadow-[0_12px_36px_rgba(31,26,28,0.1)] p-6 sm:p-10">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#EFE5E3]">
            <div className="flex items-center gap-3.5">
              <img
                src={TEACHER_HEIN_AVATAR}
                alt="Teacher Hein"
                className="w-12 h-12 rounded-full object-cover border border-[#EFE5E3]"
              />
              <div>
                <p className="font-brand text-base font-bold tracking-tight text-[#8A1F31]">
                  Heinfinity English
                </p>
                <p className="text-xs text-[#6E6468] mt-0.5">
                  Myanmar Online English School · Teacher Hein (CELTA &amp; TESOL)
                </p>
                <p className="text-[11px] text-[#9A8F93]">
                  Telegram: 09988265078 · heintayzabusinessmail@gmail.com
                </p>
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
                {t('documents.receiptTitle')}
              </p>
              <p className="font-heading font-bold text-xl text-[#1F1A1C] font-mono">
                {invoice.receiptNumber || `REC-${invoice.invoiceNumber}`}
              </p>
              <p className="text-xs text-[#6E6468] mt-0.5">
                {t('documents.invoiceNumber')}: <span className="font-mono font-medium text-[#1F1A1C]">{invoice.invoiceNumber}</span>
              </p>
              {invoice.receiptVoided ? (
                <span className="inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCEBEA] text-[#C4342D] border border-[#C4342D]/40">
                  VOID · {invoice.voidReason || 'Payment undone'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#E8F5EE] text-[#1F6A41]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {invoice.status === 'Paid' ? t('student.paid') : invoice.status}
                </span>
              )}
            </div>
          </div>

          {/* Student & Billing Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-5 border-b border-[#EFE5E3] text-sm">
            <div>
              <p className="text-xs text-[#6E6468]">{t('documents.billedTo')}</p>
              <p className="font-semibold text-base mt-0.5">{invoice.studentName}</p>
              {invoice.studentEmail && (
                <p className="text-xs font-mono text-[#6E6468]">{invoice.studentEmail}</p>
              )}
              {invoice.studentPhoneTelegram && (
                <p className="text-xs text-[#6E6468]">Telegram: {invoice.studentPhoneTelegram}</p>
              )}
            </div>
            <div className="sm:text-right space-y-1 text-xs">
              <p>
                <span className="text-[#6E6468]">Class / level:</span>{' '}
                <span className="font-medium text-[#1F1A1C]">
                  {invoice.className || invoice.courseTitle || 'General Tuition'}
                  {invoice.levelId ? ` (${invoice.levelId})` : ''}
                </span>
              </p>
              {invoice.pricePlan && (
                <p>
                  <span className="text-[#6E6468]">Price plan:</span>{' '}
                  <span className="font-medium text-[#1F1A1C]">{invoice.pricePlan}</span>
                </p>
              )}
              <p>
                <span className="text-[#6E6468]">{t('documents.paymentDate')}:</span>{' '}
                <span className="font-medium text-[#1F1A1C]">
                  {formatMyanmarDate(invoice.paidAt || invoice.updatedAt)}
                </span>
              </p>
              <p>
                <span className="text-[#6E6468]">Currency / timezone:</span>{' '}
                <span className="font-medium text-[#1F1A1C]">MMK · Asia/Yangon</span>
              </p>
            </div>
          </div>

          {/* Line Items */}
          <div className="py-5">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#EFE5E3] text-left text-xs text-[#6E6468]">
                  <th className="py-2.5 pr-2 font-medium">Description</th>
                  <th className="py-2.5 px-2 text-center font-medium">Qty</th>
                  <th className="py-2.5 pl-2 text-right font-medium">Amount (MMK)</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item, idx) => (
                  <tr key={idx} className="border-b border-[#EFE5E3]">
                    <td className="py-3 pr-2 font-medium">{item.description}</td>
                    <td className="py-3 px-2 text-center text-[#6E6468] tabular-nums">{item.qty}</td>
                    <td className="py-3 pl-2 text-right font-semibold tabular-nums font-mono">{formatMmk(item.amountMmk)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals Summary */}
            <div className="mt-4 ml-auto max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[#6E6468]">{t('documents.subtotal')}</span>
                <span className="font-medium font-mono tabular-nums">{formatMmk(invoice.subtotalMmk)}</span>
              </div>
              {invoice.discountMmk > 0 && (
                <div className="flex justify-between text-[#1F6A41]">
                  <span>
                    {t('documents.discount')} {invoice.couponCode ? `(${invoice.couponCode})` : invoice.discountLabel ? `(${invoice.discountLabel})` : ''}
                  </span>
                  <span className="font-medium font-mono tabular-nums">-{formatMmk(invoice.discountMmk)}</span>
                </div>
              )}
              {(invoice.creditAppliedMmk || 0) > 0 && (
                <div className="flex justify-between text-[#1F6A41]">
                  <span>{t('documents.creditApplied')}</span>
                  <span className="font-medium font-mono tabular-nums">-{formatMmk(invoice.creditAppliedMmk || 0)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2.5 border-t border-[#EFE5E3] font-semibold text-base">
                <span>{t('documents.totalDue')}</span>
                <span className="font-mono tabular-nums">{formatMmk(invoice.totalMmk)}</span>
              </div>
              <div className="flex justify-between text-[#1F6A41] font-medium">
                <span>{t('documents.amountPaid')}</span>
                <span className="font-mono tabular-nums">{formatMmk(invoice.paidAmountMmk)}</span>
              </div>
              {balanceMmk > 0 && (
                <div className="flex justify-between text-[#C4342D] font-medium">
                  <span>{t('documents.balanceDue')}</span>
                  <span className="font-mono tabular-nums">{formatMmk(balanceMmk)}</span>
                </div>
              )}
            </div>
          </div>

          {/* Verified Payment Transactions */}
          {verifiedPayments.length > 0 && (
            <div className="mt-2 p-4 rounded-xl bg-[#FCF8F7] border border-[#EFE5E3]">
              <p className="text-xs font-semibold text-[#8A1F31] mb-2">
                Verified Myanmar payment reference(s)
              </p>
              <div className="space-y-1.5 text-xs">
                {verifiedPayments.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-[#EFE5E3]"
                  >
                    <div>
                      <span className="font-medium">{p.method}</span> · Ref:{' '}
                      <span className="font-mono font-semibold text-[#8A1F31]">{p.transactionId}</span>
                    </div>
                    <div className="font-medium font-mono tabular-nums">
                      {formatMmk(p.amountMmk)} ({formatMyanmarDate(p.paymentDate)})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer Signature */}
          <div className="mt-8 pt-5 border-t border-[#EFE5E3] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs text-[#6E6468]">Authorized &amp; verified by</p>
              <p className="font-semibold text-sm text-[#8A1F31] mt-1">
                Teacher Hein (CELTA &amp; TESOL)
              </p>
              <p className="text-[11px] text-[#6E6468]">Founder &amp; Principal, Heinfinity English</p>
            </div>
            <div className="sm:text-right">
              <p className="font-heading font-semibold text-sm text-[#8A1F31]">
                Say it out loud.
              </p>
              <p className="text-[11px] text-[#6E6468]">
                Thank you for learning with Heinfinity English!
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
