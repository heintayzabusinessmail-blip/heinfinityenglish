import React from 'react';
import {
  BookOpen,
  Calendar,
  Clock,
  ClipboardCheck,
  ExternalLink,
  Eye,
  GraduationCap,
  Video,
  X,
} from 'lucide-react';
import { ClassCohort, LessonItem, Quiz } from '../types/hq';
import { safeList } from '../utils/myanmar';

export type StudentPreviewTarget =
  | { kind: 'class'; cohort: ClassCohort; lessons: LessonItem[]; quizzes: Quiz[] }
  | { kind: 'lesson'; lesson: LessonItem }
  | { kind: 'quiz'; quiz: Quiz };

export function StudentPreviewModal({
  target,
  onClose,
}: {
  target: StudentPreviewTarget | null;
  onClose: () => void;
}) {
  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-[#FFF2EC] shadow-2xl border border-black/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Student Preview Banner */}
        <div className="flex items-center justify-between gap-3 bg-[#1B1B1F] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#8A1F31] text-white">
              <Eye className="h-4 w-4" />
            </span>
            <div>
              <p className="font-display text-sm font-semibold">
                Student Preview Mode
              </p>
              <p className="text-[11px] text-white/70">
                This is exactly what a student sees. Answer keys & teacher notes are hidden.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="h-4 w-4" />
            Exit preview
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-5">
          {target.kind === 'class' && (
            <>
              <div
                className="rounded-2xl p-6 text-white shadow-sm"
                style={{ backgroundColor: target.cohort.coverColor || '#8A1F31' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="inline-block rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide">
                      {target.cohort.levelId} · {target.cohort.type}
                    </span>
                    <h2 className="mt-2 font-display text-2xl font-semibold">
                      {target.cohort.name}
                    </h2>
                    <p className="mt-1 text-xs text-white/85">
                      Teacher(s): {safeList(target.cohort.teacherNames).join(', ') || 'Teacher Hein'}
                    </p>
                  </div>
                  {target.cohort.meetingUrl && (
                    <a
                      href={target.cohort.meetingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#8A1F31] shadow-sm hover:bg-[#FCF8F7] transition-colors"
                    >
                      <Video className="h-4 w-4" />
                      Join live class
                    </a>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-4 text-xs text-white/90">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {safeList(target.cohort.scheduleDays).join(', ') || 'Flexible schedule'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    {target.cohort.scheduleTimeMmt} MMT ({target.cohort.durationMinutes} mins)
                  </span>
                </div>
              </div>

              {target.cohort.topics && target.cohort.topics.length > 0 && (
                <div className="rounded-2xl bg-white p-4 border border-black/5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F1A1C]/60">
                    Class Topics & Units
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {target.cohort.topics.map((topic, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg bg-[#FFF2EC] px-3 py-1.5 text-xs font-bold text-[#8A1F31]"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white p-4 border border-black/5">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-[#1F1A1C]">
                    <BookOpen className="h-4 w-4 text-[#8A1F31]" />
                    Visible Lessons ({target.lessons.filter((l) => l.published).length})
                  </h3>
                  <div className="mt-3 space-y-2">
                    {target.lessons.filter((l) => l.published).length === 0 ? (
                      <p className="text-xs text-[#1F1A1C]/60">No published lessons yet.</p>
                    ) : (
                      target.lessons
                        .filter((l) => l.published)
                        .map((lesson) => (
                          <div
                            key={lesson.id}
                            className="rounded-xl border border-black/5 bg-[#FFF2EC]/50 p-3"
                          >
                            <p className="text-xs font-bold text-[#1F1A1C]">{lesson.title}</p>
                            <p className="mt-0.5 text-[11px] text-[#1F1A1C]/65">
                              {lesson.topic || `Unit ${lesson.unitNumber}`} · {lesson.type}
                            </p>
                          </div>
                        ))
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-4 border border-black/5">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-[#1F1A1C]">
                    <ClipboardCheck className="h-4 w-4 text-[#8A1F31]" />
                    Visible Quizzes ({target.quizzes.filter((q) => q.published).length})
                  </h3>
                  <div className="mt-3 space-y-2">
                    {target.quizzes.filter((q) => q.published).length === 0 ? (
                      <p className="text-xs text-[#1F1A1C]/60">No published quizzes yet.</p>
                    ) : (
                      target.quizzes
                        .filter((q) => q.published)
                        .map((qz) => (
                          <div
                            key={qz.id}
                            className="rounded-xl border border-black/5 bg-[#FFF2EC]/50 p-3"
                          >
                            <p className="text-xs font-bold text-[#1F1A1C]">{qz.title}</p>
                            <p className="mt-0.5 text-[11px] text-[#1F1A1C]/65">
                              {qz.questions.length} questions · {qz.timeLimitMinutes || 15} mins
                            </p>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {target.kind === 'lesson' && (
            <div className="rounded-2xl bg-white p-6 border border-black/10 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="rounded-lg bg-[#FFF2EC] px-2.5 py-1 text-xs font-bold text-[#8A1F31]">
                  {target.lesson.levelId} · {target.lesson.topic || `Unit ${target.lesson.unitNumber}`} ·{' '}
                  {target.lesson.type}
                </span>
                {target.lesson.dueDate && (
                  <span className="text-xs font-semibold text-[#1F1A1C]/65">
                    Due: {target.lesson.dueDate}
                  </span>
                )}
              </div>
              <h2 className="font-display text-xl font-semibold text-[#1F1A1C]">
                {target.lesson.title}
              </h2>
              {target.lesson.instructions && (
                <p className="rounded-xl bg-[#FFF2EC]/70 p-4 text-sm leading-relaxed text-[#1F1A1C]/80">
                  {target.lesson.instructions}
                </p>
              )}
              {target.lesson.url && (
                <div className="pt-2">
                  <a
                    href={target.lesson.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8A1F31] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#701827]"
                  >
                    Open Lesson Resource
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              )}
            </div>
          )}

          {target.kind === 'quiz' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-white p-5 border border-black/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFF2EC] px-2.5 py-1 text-xs font-bold text-[#8A1F31]">
                    <GraduationCap className="h-3.5 w-3.5" />
                    {target.quiz.levelId} · Unit {target.quiz.unitNumber}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F1A1C]/70">
                    <Clock className="h-3.5 w-3.5" />
                    {target.quiz.timeLimitMinutes || 15} mins · {target.quiz.maxScore} pts
                  </span>
                </div>
                <h2 className="mt-2 font-display text-xl font-semibold text-[#1F1A1C]">
                  {target.quiz.title}
                </h2>
                {target.quiz.instructions && (
                  <p className="mt-1.5 text-sm text-[#1F1A1C]/75">{target.quiz.instructions}</p>
                )}
              </div>

              <div className="space-y-3">
                {target.quiz.questions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="rounded-2xl bg-white p-5 border border-black/10 space-y-3"
                  >
                    <p className="text-xs font-bold uppercase tracking-wide text-[#8A1F31]">
                      Question {idx + 1} of {target.quiz.questions.length} · {q.points} pt
                    </p>
                    <p className="text-sm font-bold text-[#1F1A1C]">{q.prompt}</p>
                    {q.type === 'mcq' && q.options ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, optIdx) => {
                          const letter = String.fromCharCode(65 + optIdx);
                          return (
                            <div
                              key={optIdx}
                              className="flex items-center gap-2.5 rounded-xl border border-black/10 px-3.5 py-2.5 text-xs font-medium text-[#1F1A1C]"
                            >
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FFF2EC] font-bold text-[#8A1F31]">
                                {letter}
                              </span>
                              <span>{opt}</span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        disabled
                        placeholder="Student types answer here..."
                        className="w-full rounded-xl border border-black/15 bg-black/[0.02] px-3.5 py-2.5 text-xs text-[#1F1A1C]/60"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
