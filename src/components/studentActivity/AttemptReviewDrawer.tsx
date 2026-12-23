import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MinusCircle,
  X,
  XCircle,
} from 'lucide-react';
import { Quiz } from '../../types/hq';
import {
  DeduplicatedAttempt,
  formatDateTimeInTz,
  formatDurationCompact,
  StudentLessonRow,
} from '../../utils/studentActivityAnalytics';

interface AttemptReviewDrawerProps {
  attemptsList: DeduplicatedAttempt[];
  activeAttemptId: string | null;
  onSelectAttemptId: (id: string | null) => void;
  quizzesById: Map<string, Quiz>;
  teacherTimeZone: string;
  studentTimeZone?: string;
}

export const AttemptReviewDrawer: React.FC<AttemptReviewDrawerProps> = ({
  attemptsList,
  activeAttemptId,
  onSelectAttemptId,
  quizzesById,
  teacherTimeZone,
  studentTimeZone,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'wrong'>('all');

  const activeIndex = useMemo(
    () => (activeAttemptId ? attemptsList.findIndex((a) => a.primary.id === activeAttemptId) : -1),
    [attemptsList, activeAttemptId]
  );
  const activeAttempt = activeIndex >= 0 ? attemptsList[activeIndex] : null;

  useEffect(() => {
    if (!activeAttempt) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSelectAttemptId(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeAttempt, onSelectAttemptId]);

  if (!activeAttempt) return null;

  const quiz = quizzesById.get(activeAttempt.primary.quizId);
  const allAnswers = Array.isArray(activeAttempt.primary.answers)
    ? activeAttempt.primary.answers
    : [];
  const wrongCount = allAnswers.filter(
    (a) => a && !a.skipped && !a.needsTeacherReview && !a.isCorrect
  ).length;

  const visibleAnswers = allAnswers.filter((a) => {
    if (filterMode === 'wrong') {
      return a && !a.skipped && !a.needsTeacherReview && !a.isCorrect;
    }
    return true;
  });

  const avgPerQuestionSec = Math.max(
    1,
    Math.round(
      (activeAttempt.primary.timeTakenSeconds || 0) / Math.max(1, allAnswers.length)
    )
  );

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < attemptsList.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1F1A1C]/35"
      role="dialog"
      aria-modal="true"
      aria-label="Question-by-question review"
      onClick={() => onSelectAttemptId(null)}
    >
      <div
        className="w-full max-w-2xl h-full bg-white dark:bg-[#1F1A1D] border-l border-[#E8DCDD] dark:border-[#2E272B] flex flex-col transition-transform duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="p-4 border-b border-[#E8DCDD] dark:border-[#2E272B] space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0]">
                Question-by-question review · {activeAttempt.attemptType}
              </div>
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                {activeAttempt.lessonCode ? `${activeAttempt.lessonCode} · ` : ''}
                {activeAttempt.primary.quizTitle || 'Practice attempt'}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close review drawer"
              onClick={() => onSelectAttemptId(null)}
              className="p-1.5 rounded-[8px] text-[#6E6468] hover:text-[#1F1A1C] hover:bg-[#FCF8F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6E6468] dark:text-[#A89CA0]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span
                title={`Student local time: ${formatDateTimeInTz(
                  activeAttempt.submittedAtMs,
                  studentTimeZone || 'Asia/Yangon'
                )}`}
              >
                {formatDateTimeInTz(activeAttempt.submittedAtMs, teacherTimeZone)}
              </span>
              <span>·</span>
              <span>
                Score:{' '}
                <strong className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {activeAttempt.autoGradedPct !== null
                    ? `${activeAttempt.autoGradedPct}% (${activeAttempt.autoGradedScore}/${activeAttempt.autoGradedMax})`
                    : 'Submitted'}
                </strong>
              </span>
              <span>·</span>
              <span>
                Time: {formatDurationCompact(activeAttempt.primary.timeTakenSeconds || 0)}
              </span>
              {activeAttempt.duplicateSaveCount > 1 && (
                <>
                  <span>·</span>
                  <span>{activeAttempt.duplicateSaveCount} saves grouped</span>
                </>
              )}
            </div>

            <div className="inline-flex rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-0.5 bg-[#FCF8F7] dark:bg-[#151214]">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-2.5 py-1 rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-white dark:bg-[#262024] text-[#8A1F31]'
                    : 'text-[#6E6468]'
                }`}
              >
                All ({allAnswers.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('wrong')}
                className={`px-2.5 py-1 rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                  filterMode === 'wrong'
                    ? 'bg-white dark:bg-[#262024] text-[#8A1F31]'
                    : 'text-[#6E6468]'
                }`}
              >
                Wrong only ({wrongCount})
              </button>
            </div>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {allAnswers.length === 0 ? (
            <div className="rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-6 text-center text-[14px] text-[#6E6468]">
              This earlier attempt only stored a summary score ({activeAttempt.autoGradedPct ?? 0}%) without individual question records.
            </div>
          ) : visibleAnswers.length === 0 ? (
            <div className="rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-6 text-center text-[14px] text-[#1E6B43]">
              No wrong answers in this attempt.
            </div>
          ) : (
            visibleAnswers.map((ans, idx) => {
              const qObj = quiz?.questions?.find((q) => q.id === ans.questionId);
              const qIndex = allAnswers.indexOf(ans);
              const promptText =
                ans.questionPrompt || qObj?.prompt || `Question ${qIndex + 1}`;
              const skillLabel = ans.skill || qObj?.skill || activeAttempt.primary.skill || '';
              const explanation = ans.explanation || qObj?.explanation || '';
              const qSec =
                typeof ans.timeTakenSec === 'number' ? ans.timeTakenSec : avgPerQuestionSec;
              const isWaitingTeacher =
                ans.status === 'Waiting for teacher' ||
                (ans.needsTeacherReview && ans.status !== 'Approved');

              return (
                <div
                  key={`${ans.questionId || idx}_${qIndex}`}
                  className="rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <div className="flex items-center gap-2 text-[#6E6468]">
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                        Q{qIndex + 1}
                      </span>
                      {skillLabel && (
                        <>
                          <span>·</span>
                          <span>{skillLabel}</span>
                        </>
                      )}
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {qSec}s
                      </span>
                    </div>

                    <div>
                      {ans.skipped ? (
                        <span className="inline-flex items-center gap-1 text-[#6E6468]">
                          <MinusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Skipped</span>
                        </span>
                      ) : isWaitingTeacher ? (
                        <span className="inline-flex items-center gap-1 text-[#9A6314] font-semibold">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Teacher mark pending</span>
                        </span>
                      ) : ans.isCorrect ? (
                        <span className="inline-flex items-center gap-1 text-[#1E6B43] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Right</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#B42318] font-semibold">
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Wrong</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] leading-relaxed">
                    {promptText}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-[14px]">
                    <div className="rounded-[6px] bg-[#FCF8F7] dark:bg-[#1F1A1D] border border-[#F0E6E7] dark:border-[#2E272B] px-3 py-2">
                      <div className="text-[12px] text-[#6E6468] mb-0.5">Student answer</div>
                      <div className="text-[#1F1A1C] dark:text-[#F4EDEF] break-words">
                        {ans.skipped
                          ? 'Skipped'
                          : (ans.userAnswer || '').startsWith('data:audio/')
                            ? 'Voice recording submitted'
                            : ans.userAnswer || '—'}
                      </div>
                    </div>
                    <div className="rounded-[6px] bg-[#FCF8F7] dark:bg-[#1F1A1D] border border-[#F0E6E7] dark:border-[#2E272B] px-3 py-2">
                      <div className="text-[12px] text-[#6E6468] mb-0.5">Correct answer</div>
                      <div className="text-[#1E6B43] dark:text-[#86E2B0] break-words">
                        {isWaitingTeacher
                          ? 'Marked by teacher'
                          : ans.correctAnswer ||
                            qObj?.acceptedAnswers?.[0] ||
                            qObj?.correctLetter ||
                            '—'}
                      </div>
                    </div>
                  </div>

                  {explanation && (
                    <div className="text-[12px] text-[#6E6468] dark:text-[#A89CA0] pt-1 leading-relaxed">
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#E7DDE0]">
                        Explanation:{' '}
                      </span>
                      {explanation}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Drawer Footer: Previous & Next Attempt */}
        <div className="p-4 border-t border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => hasPrev && onSelectAttemptId(attemptsList[activeIndex - 1].primary.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous attempt</span>
          </button>

          <span className="text-[12px] text-[#6E6468] tabular-nums">
            {activeIndex + 1} of {attemptsList.length}
          </span>

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => hasNext && onSelectAttemptId(attemptsList[activeIndex + 1].primary.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] disabled:opacity-40 cursor-pointer"
          >
            <span>Next attempt</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface LessonAttemptsDrawerProps {
  lesson: StudentLessonRow | null;
  onClose: () => void;
  onOpenAttemptReview: (attemptId: string) => void;
  teacherTimeZone: string;
}

export const LessonAttemptsDrawer: React.FC<LessonAttemptsDrawerProps> = ({
  lesson,
  onClose,
  onOpenAttemptReview,
  teacherTimeZone,
}) => {
  useEffect(() => {
    if (!lesson) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [lesson, onClose]);

  if (!lesson) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#1F1A1C]/35"
      role="dialog"
      aria-modal="true"
      aria-label={`Attempts for ${lesson.title}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg h-full bg-white dark:bg-[#1F1A1D] border-l border-[#E8DCDD] dark:border-[#2E272B] flex flex-col transition-transform duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-[#E8DCDD] dark:border-[#2E272B] flex items-start justify-between gap-3">
          <div>
            <div className="text-[12px] text-[#6E6468]">
              Unit {lesson.unitNumber} · {lesson.lessonCode}
            </div>
            <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
              {lesson.shortCode} · {lesson.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close lesson attempts"
            onClick={onClose}
            className="p-1.5 rounded-[8px] text-[#6E6468] hover:text-[#1F1A1C] hover:bg-[#FCF8F7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] grid grid-cols-3 gap-3 text-[12px]">
          <div>
            <div className="text-[#6E6468]">Best score</div>
            <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
              {lesson.bestScorePct !== null ? `${lesson.bestScorePct}%` : 'No data'}
            </div>
          </div>
          <div>
            <div className="text-[#6E6468]">Attempts</div>
            <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
              {lesson.attemptsCount}
            </div>
          </div>
          <div>
            <div className="text-[#6E6468]">Total time</div>
            <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
              {formatDurationCompact(lesson.totalTimeSec)}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {lesson.attempts.length === 0 ? (
            <div className="rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-6 text-center text-[14px] text-[#6E6468]">
              The student has not attempted practice for this lesson yet.
            </div>
          ) : (
            lesson.attempts.map((att, idx) => (
              <button
                key={att.primary.id}
                type="button"
                onClick={() => onOpenAttemptReview(att.primary.id)}
                className="w-full text-left rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] hover:border-[#8A1F31] p-3.5 transition-colors duration-150 cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                    Attempt #{lesson.attempts.length - idx} · {att.primary.quizTitle}
                  </div>
                  <div className="text-[12px] text-[#6E6468] tabular-nums mt-0.5">
                    {formatDateTimeInTz(att.submittedAtMs, teacherTimeZone)} ·{' '}
                    {formatDurationCompact(att.primary.timeTakenSeconds || 0)}
                    {att.duplicateSaveCount > 1 ? ` · ${att.duplicateSaveCount} saves` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-[14px] font-semibold tabular-nums ${
                      att.autoGradedPct === null
                        ? 'text-[#6E6468]'
                        : att.autoGradedPct >= 75
                          ? 'text-[#1E6B43]'
                          : att.autoGradedPct >= 60
                            ? 'text-[#9A6314]'
                            : 'text-[#B42318]'
                    }`}
                  >
                    {att.autoGradedPct !== null
                      ? `${att.autoGradedPct}%`
                      : 'Submitted'}
                  </div>
                  <div className="text-[12px] text-[#8A1F31]">Review</div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
