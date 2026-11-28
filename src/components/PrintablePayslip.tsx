import React from 'react';
import { Printer, X, HeartHandshake, CheckCircle2 } from 'lucide-react';
import { PayrollRecord } from '../types/hq';
import { formatMmk, formatMyanmarDate, TEACHER_HEIN_AVATAR } from '../utils/myanmar';

interface PrintablePayslipProps {
  record: PayrollRecord;
  onClose: () => void;
}

export const PrintablePayslip: React.FC<PrintablePayslipProps> = ({ record, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-3xl space-y-3">
        {/* Action Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white text-[#1F1A1C] px-5 py-3.5 rounded-2xl border border-[#EFE5E3] shadow-lg">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="w-4 h-4 text-[#2E8B57]" />
            <span>
              Monthly Payslip · {record.month} · {record.teacherName}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="hq-btn-primary text-xs min-h-[40px]"
            >
              <Printer className="w-4 h-4" />
              Print / save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hq-btn-secondary text-xs min-h-[40px]"
            >
              <X className="w-4 h-4" />
              Close
            </button>
          </div>
        </div>

        {/* Printable A4 Payslip */}
        <div className="print-sheet bg-white text-[#1F1A1C] rounded-2xl border border-[#EFE5E3] shadow-[0_12px_36px_rgba(31,26,28,0.1)] p-6 sm:p-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#EFE5E3]">
            <div className="flex items-center gap-3.5">
              <img
                src={TEACHER_HEIN_AVATAR}
                alt="Heinfinity English"
                className="w-12 h-12 rounded-full object-cover border border-[#EFE5E3]"
              />
              <div>
                <p className="font-brand text-base font-bold tracking-tight text-[#8A1F31]">
                  Heinfinity English
                </p>
                <p className="text-xs text-[#6E6468] mt-0.5">
                  Teacher monthly statement &amp; payslip (MMK)
                </p>
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
                {record.isVolunteer ? 'Volunteer Teaching Statement' : 'Teacher Payslip'}
              </p>
              <p className="font-heading font-bold text-xl font-mono">{record.month}</p>
              <span
                className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                  record.status === 'Paid'
                    ? 'bg-[#E8F5EE] text-[#1F6A41]'
                    : 'bg-[#FFF6E0] text-[#8F5B14]'
                }`}
              >
                {record.status}
              </span>
            </div>
          </div>

          {/* Teacher details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-5 border-b border-[#EFE5E3] text-sm">
            <div>
              <p className="text-xs text-[#6E6468]">Educator</p>
              <p className="font-semibold text-base mt-0.5">{record.teacherName}</p>
              {record.teacherEmail && (
                <p className="text-xs font-mono text-[#6E6468]">{record.teacherEmail}</p>
              )}
              {record.isVolunteer && (
                <span className="inline-flex items-center gap-1 mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F9ECEE] text-[#8A1F31]">
                  <HeartHandshake className="w-3.5 h-3.5" />
                  Volunteer educator · Hours logged &amp; recognized
                </span>
              )}
            </div>
            <div className="sm:text-right space-y-1 text-xs">
              <p>
                <span className="text-[#6E6468]">Sessions taught:</span>{' '}
                <span className="font-medium tabular-nums">{record.sessionsCount} sessions</span>
              </p>
              <p>
                <span className="text-[#6E6468]">Total teaching hours:</span>{' '}
                <span className="font-medium tabular-nums">{record.totalHours} hours</span>
              </p>
              <p>
                <span className="text-[#6E6468]">Hourly rate:</span>{' '}
                <span className="font-medium font-mono tabular-nums">
                  {record.isVolunteer ? '0 Ks/hr (Volunteer)' : `${formatMmk(record.hourlyRateMmk)} / hr`}
                </span>
              </p>
              {record.paidAt && (
                <p>
                  <span className="text-[#6E6468]">Paid on:</span>{' '}
                  <span className="font-medium">
                    {formatMyanmarDate(record.paidAt)} ({record.paymentMethod || 'Transfer'})
                  </span>
                </p>
              )}
            </div>
          </div>

          {/* Pay Breakdown */}
          <div className="py-5 space-y-2.5 text-sm">
            <div className="flex justify-between py-2 border-b border-[#EFE5E3]">
              <span>
                Base teaching pay ({record.totalHours} hrs ×{' '}
                {record.isVolunteer ? '0 Ks' : formatMmk(record.hourlyRateMmk)})
              </span>
              <span className="font-medium font-mono tabular-nums">
                {record.basePayMmk === 0 ? '0 Ks' : formatMmk(record.basePayMmk)}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#EFE5E3] text-[#1F6A41]">
              <span>Bonus / extra coaching</span>
              <span className="font-medium font-mono tabular-nums">
                +{record.bonusMmk === 0 ? '0 Ks' : formatMmk(record.bonusMmk)}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-[#EFE5E3] text-[#C4342D]">
              <span>Deductions</span>
              <span className="font-medium font-mono tabular-nums">
                -{record.deductionMmk === 0 ? '0 Ks' : formatMmk(record.deductionMmk)}
              </span>
            </div>
            <div className="flex justify-between items-center pt-3 mt-2 border-t border-[#EFE5E3]">
              <span className="font-semibold text-base">Net payout (MMK)</span>
              <span className="font-heading font-bold text-xl text-[#8A1F31] font-mono tabular-nums">
                {record.netPayMmk === 0 ? '0 Ks (Volunteer)' : formatMmk(record.netPayMmk)}
              </span>
            </div>
          </div>

          {record.note && (
            <div className="p-4 rounded-xl bg-[#FCF8F7] border border-[#EFE5E3] text-xs">
              <p className="font-semibold text-[#8A1F31] mb-1">Owner note</p>
              <p className="text-[#1F1A1C]">{record.note}</p>
            </div>
          )}

          {/* Footer */}
          <div className="mt-8 pt-5 border-t border-[#EFE5E3] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs text-[#6E6468]">Approved by Owner</p>
              <p className="font-semibold text-sm text-[#8A1F31] mt-1">
                Teacher Hein · Heinfinity English
              </p>
            </div>
            <p className="font-heading font-semibold text-sm text-[#8A1F31]">
              Say it out loud.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
