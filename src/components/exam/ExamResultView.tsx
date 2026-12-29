import React from 'react';
import { ArrowLeft, CheckCircle2, Download, XCircle } from 'lucide-react';
import type { ExamResultDoc } from '../../types/exam';
import { downloadExamResultPdf } from '../../utils/examResultPdf';

interface ExamResultViewProps {
  result: ExamResultDoc;
  onBack: () => void;
  onPracticeWeakPoint?: (unitTag?: string) => void;
}

export const ExamResultView: React.FC<ExamResultViewProps> = ({
  result,
  onBack,
  onPracticeWeakPoint,
}) => {
  const decisionNote =
    result.finalDecision === 'retake_required'
      ? 'Your teacher has asked for a retake of this exam.'
      : result.finalDecision === 'invalidated'
        ? 'This exam attempt was not counted.'
        : result.finalDecision === 'speaking_check_passed'
          ? 'Result confirmed after speaking check.'
          : null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-stone-700 hover:text-stone-900 min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to exams
        </button>
        <button
          type="button"
          onClick={() => downloadExamResultPdf(result)}
          className="inline-flex items-center gap-2 px-4 py-2 border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 rounded-lg text-sm font-medium min-h-[42px]"
        >
          <Download className="w-4 h-4" />
          Download PDF (A4)
        </button>
      </div>

      {/* Main summary */}
      <div className="bg-white border border-stone-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-stone-500">
              {result.levelId} · Attempt #{result.attemptNo} · Marked by {result.markedByName}
            </p>
            <h2 className="text-xl font-semibold text-stone-900 mt-1">{result.examTitle}</h2>
          </div>
          <div className="text-right">
            <div className="text-3xl font-semibold tabular-nums text-stone-900">
              {result.totalScore} / {result.maxScore}
            </div>
            <div
              className={`text-sm font-medium mt-1 tabular-nums ${
                result.passed ? 'text-emerald-700' : 'text-rose-800'
              }`}
            >
              {result.scorePct}% · {result.passed ? 'Passed' : 'Not yet passed'} (Pass mark {result.passMarkPct}%)
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-6 pt-5 border-t border-stone-200 text-sm">
          <div>
            <p className="text-xs text-stone-500">Parts 1–7 (Auto-marked)</p>
            <p className="font-semibold tabular-nums mt-0.5">
              {result.autoScore} / {result.autoMaxScore}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500">Part 8 (Essay Writing)</p>
            <p className="font-semibold tabular-nums mt-0.5">
              {result.essayScore} / {result.essayMaxScore}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500">Status</p>
            <p className="font-semibold mt-0.5">Returned</p>
          </div>
        </div>

        {(decisionNote || result.finalDecisionReason) && (
          <div className="mt-5 p-4 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-800">
            {decisionNote && <p className="font-medium">{decisionNote}</p>}
            {result.finalDecisionReason && <p className="mt-1 text-stone-600">{result.finalDecisionReason}</p>}
          </div>
        )}
      </div>

      {/* Part breakdown */}
      <div className="bg-white border border-stone-200 rounded-lg p-6">
        <h3 className="text-base font-semibold text-stone-900 mb-4">Score by part</h3>
        <div className="space-y-3">
          {(result.partScores || []).map((part) => (
            <div key={part.partNumber} className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span className="text-stone-800">
                  Part {part.partNumber} · {part.title}
                </span>
                <span className="tabular-nums font-medium text-stone-700">
                  {part.earned} / {part.max} ({part.pct}%)
                </span>
              </div>
              <div className="h-2 bg-stone-100 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-rose-800"
                  style={{ width: `${Math.max(0, Math.min(100, part.pct))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Weak points */}
      {result.weakPoints && result.weakPoints.length > 0 && (
        <div className="bg-white border border-stone-200 rounded-lg p-6">
          <h3 className="text-base font-semibold text-stone-900 mb-3">Top areas to practise next</h3>
          <div className="divide-y divide-stone-200">
            {result.weakPoints.map((wp, idx) => (
              <div key={idx} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-stone-900">{wp.label}</p>
                  <p className="text-xs text-stone-500 tabular-nums">
                    {wp.unitTag ? `${wp.unitTag} · ` : ''}
                    Missed {wp.missedCount} of {wp.totalCount}
                  </p>
                </div>
                {onPracticeWeakPoint && (
                  <button
                    type="button"
                    onClick={() => onPracticeWeakPoint(wp.unitTag)}
                    className="px-3 py-1.5 border border-stone-300 rounded-md text-xs font-medium text-stone-700 hover:bg-stone-50 min-h-[36px]"
                  >
                    Practise this
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Essay rubric & teacher feedback */}
      <div className="bg-white border border-stone-200 rounded-lg p-6">
        <h3 className="text-base font-semibold text-stone-900 mb-4">Essay rubric & teacher feedback</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm pb-4 border-b border-stone-200">
          <div>
            <p className="text-xs text-stone-500">Task & Content</p>
            <p className="font-semibold tabular-nums mt-0.5">{result.essayRubric.taskAndContent ?? '-'} / 3</p>
          </div>
          <div>
            <p className="text-xs text-stone-500">Organisation</p>
            <p className="font-semibold tabular-nums mt-0.5">{result.essayRubric.organisation ?? '-'} / 2</p>
          </div>
          <div>
            <p className="text-xs text-stone-500">Grammar & Accuracy</p>
            <p className="font-semibold tabular-nums mt-0.5">{result.essayRubric.grammarAndAccuracy ?? '-'} / 3</p>
          </div>
          <div>
            <p className="text-xs text-stone-500">Vocabulary & Tone</p>
            <p className="font-semibold tabular-nums mt-0.5">{result.essayRubric.vocabularyAndTone ?? '-'} / 2</p>
          </div>
        </div>
        <p className="mt-4 text-sm text-stone-800 whitespace-pre-wrap leading-relaxed">
          {result.essayFeedback || 'Your teacher did not add an extra written note.'}
        </p>
      </div>

      {/* Optional answer review (ONLY shown when showAnswersAfterReturn === true) */}
      {result.showAnswersAfterReturn && result.questionOutcomes && result.questionOutcomes.length > 0 && (
        <div className="bg-white border border-stone-200 rounded-lg p-6">
          <h3 className="text-base font-semibold text-stone-900 mb-4">Question review</h3>
          <div className="divide-y divide-stone-200">
            {result.questionOutcomes.map((q, idx) => (
              <div key={q.questionId} className="py-3.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium text-stone-900">
                    {q.correct ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-700 shrink-0" />
                    )}
                    <span className="tabular-nums">
                      Q{idx + 1} · Part {q.partNumber} ({q.partCode})
                    </span>
                  </div>
                  <span className="tabular-nums text-xs text-stone-600">
                    {q.earned} / {q.max}
                  </span>
                </div>
                <p className="text-xs text-stone-600 mt-1">Your answer: {q.studentDisplay}</p>
                {q.correctDisplay && (
                  <p className="text-xs text-stone-800 mt-0.5">Correct answer: {q.correctDisplay}</p>
                )}
                {q.explanation && <p className="text-xs text-stone-500 mt-1">{q.explanation}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-center text-xs text-stone-500 pb-4">Heinfinity English · Say it out loud.</p>
    </div>
  );
};
