import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Printer, X } from 'lucide-react';
import { ReportCard, RubricConfig } from '../types/hq';
import { getDefaultRubricForLevel } from '../utils/assessment';
import { formatMyanmarDate, TEACHER_HEIN_AVATAR } from '../utils/myanmar';

interface PrintableReportCardProps {
  report: ReportCard;
  rubricConfig?: RubricConfig;
  onClose: () => void;
}

export const PrintableReportCard: React.FC<PrintableReportCardProps> = ({
  report,
  rubricConfig,
  onClose,
}) => {
  const { t } = useTranslation();
  const rubric = rubricConfig || getDefaultRubricForLevel(report.levelId);
  const weights = rubric.weights;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-[820px] my-auto space-y-3">
        {/* Action bar (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white text-[#1F1A1C] px-5 py-3.5 rounded-2xl border border-[#EFE5E3] shadow-lg">
          <div>
            <p className="text-xs font-medium text-[#8A1F31]">{t('documents.reportCardTitle')}</p>
            <p className="text-sm font-semibold">{report.studentName} · {report.className}</p>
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
              className="w-9 h-9 rounded-xl border border-[#EFE5E3] hover:bg-[#FAF5F4] flex items-center justify-center text-[#6E6468]"
              aria-label={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="print-sheet bg-white text-[#1F1A1C] rounded-2xl border border-[#EFE5E3] shadow-[0_12px_36px_rgba(31,26,28,0.1)] p-6 sm:p-10 space-y-6">
          {/* Brand Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EFE5E3] pb-5">
            <div className="flex items-center gap-3.5">
              <img
                src={TEACHER_HEIN_AVATAR}
                alt="Teacher Hein"
                className="w-12 h-12 rounded-full object-cover border border-[#EFE5E3]"
              />
              <div>
                <p className="font-brand text-xs font-bold text-[#8A1F31]">
                  Heinfinity English · Myanmar
                </p>
                <h2 className="font-heading text-2xl font-bold tracking-tight text-[#8A1F31]">
                  {t('documents.reportCardTitle')}
                </h2>
                <p className="text-xs text-[#6E6468]">
                  “Say it out loud.” · Teacher Hein (CELTA &amp; TESOL)
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <span className="inline-block px-3 py-1 rounded-full bg-[#F9ECEE] text-[#8A1F31] text-xs font-semibold">
                CEFR {report.levelId}
              </span>
              <p className="text-xs font-medium text-[#6E6468] mt-1">{report.termLabel}</p>
              <p className="text-[11px] text-[#9A8F93]">
                {formatMyanmarDate(report.issuedAt)}
              </p>
            </div>
          </div>

          {/* Student Overview Banner */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#FCF8F7] border border-[#EFE5E3] rounded-xl p-4">
            <div>
              <p className="text-xs text-[#6E6468]">{t('roles.student')}</p>
              <p className="font-semibold text-sm mt-0.5 text-[#1F1A1C]">{report.studentName}</p>
            </div>
            <div>
              <p className="text-xs text-[#6E6468]">{t('nav.classes')}</p>
              <p className="font-medium text-sm mt-0.5 text-[#1F1A1C]">{report.className}</p>
            </div>
            <div>
              <p className="text-xs text-[#6E6468]">{t('documents.attendanceSummary')}</p>
              <p className="font-semibold text-lg text-[#1F1A1C] mt-0.5 tabular-nums">{report.attendancePct}%</p>
            </div>
            <div>
              <p className="text-xs text-[#6E6468]">{t('documents.overallGrade')}</p>
              <p
                className={`font-semibold text-lg mt-0.5 tabular-nums ${
                  report.passed ? 'text-[#1F6A41]' : 'text-[#C4342D]'
                }`}
              >
                {report.weightedTotalPct}% ({report.passed ? 'Pass' : 'In progress'})
              </p>
            </div>
          </div>

          {/* Weighted Assessment Breakdown Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
              {t('documents.skillBreakdown')}
            </h3>
            <table className="w-full text-sm border-collapse border border-[#EFE5E3] rounded-xl overflow-hidden">
              <thead>
                <tr className="bg-[#FAF5F4] text-[#6E6468] text-xs border-b border-[#EFE5E3]">
                  <th className="text-left px-3.5 py-2.5 font-medium">Assessment category</th>
                  <th className="text-center px-3 py-2.5 font-medium">Weight</th>
                  <th className="text-right px-3.5 py-2.5 font-medium">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE5E3]">
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">
                    Continuous work (practice, quizzes, reflections &amp; homework)
                  </td>
                  <td className="text-center px-3 py-2.5 tabular-nums">{weights.continuous}%</td>
                  <td className="text-right px-3.5 py-2.5 font-semibold tabular-nums">
                    {report.continuousPct !== undefined ? `${report.continuousPct}%` : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Progress tests</td>
                  <td className="text-center px-3 py-2.5 tabular-nums">{weights.progressTests}%</td>
                  <td className="text-right px-3.5 py-2.5 font-semibold tabular-nums">
                    {report.progressTestsPct !== undefined ? `${report.progressTestsPct}%` : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Midterm exam (5 skills × 20)</td>
                  <td className="text-center px-3 py-2.5 tabular-nums">{weights.midterm}%</td>
                  <td className="text-right px-3.5 py-2.5 font-semibold tabular-nums">
                    {report.midtermPct !== undefined ? `${report.midtermPct}%` : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-medium">Final exam (5 skills × 20)</td>
                  <td className="text-center px-3 py-2.5 tabular-nums">{weights.final}%</td>
                  <td className="text-right px-3.5 py-2.5 font-semibold tabular-nums">
                    {report.finalPct !== undefined ? `${report.finalPct}%` : '—'}
                  </td>
                </tr>
                <tr className="bg-[#FCF8F7]">
                  <td className="px-3.5 py-3 font-semibold">Overall weighted result (Pass ≥ {rubric.passMarkPct}%)</td>
                  <td className="text-center px-3 py-3 font-semibold tabular-nums">100%</td>
                  <td className="text-right px-3.5 py-3 font-bold text-base text-[#8A1F31] tabular-nums">
                    {report.weightedTotalPct}%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Speaking & Writing Rubric Averages */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#EFE5E3] p-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
                Speaking rubric (/5 each)
              </h4>
              {rubric.speakingCriteria.map((c) => {
                const val = report.speakingRubricAvg?.[c.key];
                return (
                  <div key={c.key} className="flex items-center justify-between text-xs">
                    <span className="text-[#6E6468]">{c.label}</span>
                    <span className="font-semibold tabular-nums">
                      {val !== undefined ? `${val} / ${c.maxPoints}` : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="rounded-xl border border-[#EFE5E3] p-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
                Writing rubric (/5 each)
              </h4>
              {rubric.writingCriteria.map((c) => {
                const val = report.writingRubricAvg?.[c.key];
                return (
                  <div key={c.key} className="flex items-center justify-between text-xs">
                    <span className="text-[#6E6468]">{c.label}</span>
                    <span className="font-semibold tabular-nums">
                      {val !== undefined ? `${val} / ${c.maxPoints}` : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* CEFR Can-Do Checklist */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
              CEFR {report.levelId} can-do milestones achieved
            </h3>
            <div className="grid grid-cols-1 gap-1.5">
              {(report.achievedCanDos && report.achievedCanDos.length > 0
                ? report.achievedCanDos
                : rubric.canDoStatements
              ).map((stmt, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-[#2E8B57] shrink-0 mt-0.5" />
                  <span className="text-[#1F1A1C]">{stmt}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Teacher Comment & Next Level */}
          <div className="rounded-xl border border-[#EFE5E3] bg-[#FCF8F7] p-4 space-y-3">
            <div>
              <p className="text-xs font-semibold text-[#8A1F31]">
                {t('documents.teacherComments')}
              </p>
              <p className="text-sm leading-relaxed mt-1 text-[#1F1A1C]">
                {report.teacherComment ||
                  'Consistent participation and steady growth throughout the term. Keep speaking English out loud every day!'}
              </p>
            </div>
            {report.nextLevelRecommendation && (
              <div className="pt-2.5 border-t border-[#EFE5E3]">
                <p className="text-xs text-[#6E6468]">Next level recommendation</p>
                <p className="text-sm font-semibold text-[#1F1A1C] mt-0.5">
                  {report.nextLevelRecommendation}
                </p>
              </div>
            )}
          </div>

          {/* Signature Footer */}
          <div className="flex items-end justify-between pt-4 border-t border-[#EFE5E3] text-xs">
            <div>
              <p className="font-semibold text-sm text-[#1F1A1C]">{report.issuedBy || 'Teacher Hein (CELTA & TESOL)'}</p>
              <p className="text-[#6E6468]">Founder &amp; Lead Instructor · Heinfinity English</p>
            </div>
            <div className="text-right text-[#6E6468]">
              <p className="font-medium text-[#8A1F31]">heinfinityenglish.com</p>
              <p>Asia/Yangon · Official Academic Record</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
