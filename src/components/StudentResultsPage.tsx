import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Download,
  Flame,
  MessageSquare,
  Play,
  Printer,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  LessonItem,
  Level,
  QuestionBankItem,
  QuestionSkill,
  Quiz,
  QuizAttempt,
  StudentMasteryDoc,
  Submission,
  Unit,
  UnitProgress,
} from '../types/hq';
import {
  buildPracticeUnitSummaries,
  buildTagPracticeQuiz,
  computeStudentMasteryDoc,
  getVisiblePracticeSkills,
} from '../utils/practiceHub';
import { stripQuizKeysForStudent } from '../utils/b2BankLoader';
import {
  formatLevelDisplayCode,
  isSameLevel,
  QuizSpeakingStatusInfo,
  resolveSpeakingStatusForQuiz,
} from '../utils/quizEngine';
import {
  compareEmpowerLessonCodes,
  getCanonicalEmpowerUnitTitle,
} from '../utils/levelTemplateEngine';
import { deduplicatePracticeQuizzes } from '../utils/sessionLessonResolver';

interface StudentResultsPageProps {
  studentId: string;
  studentName: string;
  studentEmail?: string;
  classId?: string;
  className?: string;
  levelId: string;
  levels: Level[];
  units?: Unit[];
  lessonItems?: LessonItem[];
  quizzes: Quiz[];
  questionBank?: QuestionBankItem[];
  attempts: QuizAttempt[];
  unitProgress: UnitProgress[];
  submissions: Submission[];
  masteryDoc?: StudentMasteryDoc | null;
  onStartQuiz: (quiz: Quiz) => string | void | Promise<string | void>;
}

function formatDurationShort(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

function getHeatmapTone(pct: number | null): string {
  if (pct === null) {
    return 'bg-[#FAF5F4] dark:bg-[#1A1518] text-[#9A8E92] border-[#EFE5E3] dark:border-[#2E272B]';
  }
  if (pct >= 80) {
    return 'bg-[#E8F5EE] dark:bg-[#2E8B57]/20 text-[#1F6A41] dark:text-[#86E2B0] border-[#2E8B57]/25';
  }
  if (pct >= 60) {
    return 'bg-[#FFF6E0] dark:bg-[#B7791F]/20 text-[#8A5A12] dark:text-[#F6D58E] border-[#B7791F]/25';
  }
  return 'bg-[#FCEBEA] dark:bg-[#C4342D]/20 text-[#9E1F19] dark:text-[#F7A39E] border-[#C4342D]/25';
}

export const StudentResultsPage: React.FC<StudentResultsPageProps> = ({
  studentId,
  studentName,
  studentEmail,
  classId,
  className = 'General Class',
  levelId,
  levels,
  units = [],
  quizzes: rawQuizzes,
  questionBank = [],
  attempts: rawAttempts,
  unitProgress,
  submissions,
  masteryDoc,
  onStartQuiz,
}) => {
  const [showReportModal, setShowReportModal] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);

  const dedupedQuizzes = useMemo(() => deduplicatePracticeQuizzes(rawQuizzes), [rawQuizzes]);
  const quizzes = dedupedQuizzes.quizzes;
  const attempts = useMemo(
    () =>
      rawAttempts.map((a) => {
        const canonicalId = dedupedQuizzes.aliasToCanonicalId[a.quizId];
        if (!canonicalId || canonicalId === a.quizId) return a;
        const kept = quizzes.find((q) => q.id === canonicalId);
        return { ...a, quizId: canonicalId, quizTitle: kept?.title || a.quizTitle };
      }),
    [rawAttempts, dedupedQuizzes.aliasToCanonicalId, quizzes]
  );

  const currentLevel = useMemo(
    () => levels.find((l) => isSameLevel(l.id, levelId)) || levels[0],
    [levels, levelId]
  );
  const unitCount = currentLevel?.unitCount || 10;

  const myAttempts = useMemo(
    () =>
      attempts
        .filter((a) => a.studentId === studentId)
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [attempts, studentId]
  );

  const mySubs = useMemo(
    () =>
      submissions
        .filter((s) => s.studentId === studentId)
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [submissions, studentId]
  );

  const mastery = useMemo(() => {
    if (masteryDoc && masteryDoc.studentId === studentId && myAttempts.length === 0) {
      return masteryDoc;
    }
    return computeStudentMasteryDoc({
      studentId,
      studentName,
      levelId,
      teacherIds: [],
      attempts: myAttempts,
      unitProgress,
      quizzes,
      submissions: mySubs,
    });
  }, [masteryDoc, studentId, studentName, levelId, myAttempts, unitProgress, quizzes, mySubs]);

  // Show Speaking in the skills chart ONLY for students who actually submitted speaking answers
  const hasSubmittedSpeaking = useMemo(() => {
    if (mySubs.some((s) => s.assessmentType === 'Speaking')) return true;
    return myAttempts.some(
      (a) =>
        a.optionalSpeakingStatus === 'waiting_teacher' ||
        a.optionalSpeakingStatus === 'graded' ||
        a.answers.some((ans) => ans.questionType === 'speaking' && !ans.skipped)
    );
  }, [mySubs, myAttempts]);

  const visibleSkills = useMemo(() => {
    const base: QuestionSkill[] = [
      'Grammar',
      'Vocabulary',
      'Pronunciation',
      'Communication',
      'Writing',
      'Speaking',
    ];
    const fromHub = getVisiblePracticeSkills(levelId, quizzes, questionBank);
    return Array.from(new Set([...base, ...fromHub]));
  }, [levelId, quizzes, questionBank]);

  // Per-unit & per-lesson progress (done / not done / best %) + separate Speaking (optional) status
  const lessonProgressByUnit = useMemo(() => {
    const levelLessonSets = quizzes
      .filter(
        (q) =>
          q.published !== false &&
          q.status !== 'Draft' &&
          isSameLevel(q.levelId, levelId) &&
          (q.practiceKind === 'lesson_practice' || Boolean(q.lessonCode))
      )
      .sort((a, b) =>
        compareEmpowerLessonCodes(
          a.lessonCode || a.id,
          b.lessonCode || b.id,
          a.unitNumber,
          b.unitNumber
        )
      );

    const unitMap = new Map<
      number,
      {
        unitNumber: number;
        unitTitle: string;
        lessons: {
          quiz: Quiz;
          done: boolean;
          bestPct: number | null;
          attemptsCount: number;
          speakingInfo: QuizSpeakingStatusInfo;
        }[];
      }
    >();

    for (const qz of levelLessonSets) {
      const uNum = Math.max(0, Number(qz.unitNumber) || 0);
      if (!unitMap.has(uNum)) {
        const canonicalTitle =
          uNum === 0
            ? 'Welcome'
            : getCanonicalEmpowerUnitTitle(levelId, uNum, qz.lessonCode)
                .replace(/^Unit\s+\d+\s*[·:—-]\s*/i, '')
                .trim();
        const uDoc = units.find((u) => isSameLevel(u.levelId, levelId) && u.unitNumber === uNum);
        unitMap.set(uNum, {
          unitNumber: uNum,
          unitTitle: canonicalTitle || uDoc?.title || (uNum === 0 ? 'Welcome' : `Unit ${uNum}`),
          lessons: [],
        });
      }
      const qAttempts = myAttempts.filter((a) => a.quizId === qz.id);
      const bestPct = qAttempts.length > 0 ? Math.max(...qAttempts.map((a) => a.scorePct)) : null;
      const speakingInfo = resolveSpeakingStatusForQuiz({
        quiz: qz,
        attempts: qAttempts,
        submissions: mySubs,
        classId,
      });
      unitMap.get(uNum)!.lessons.push({
        quiz: qz,
        done: qAttempts.length > 0,
        bestPct,
        attemptsCount: qAttempts.length,
        speakingInfo,
      });
    }

    return Array.from(unitMap.values()).sort((a, b) => a.unitNumber - b.unitNumber);
  }, [quizzes, levelId, units, myAttempts, mySubs, classId]);

  const weakestLessons = useMemo(() => {
    return lessonProgressByUnit
      .flatMap((u) => u.lessons)
      .filter((l) => l.done && l.bestPct !== null)
      .sort((a, b) => (a.bestPct ?? 100) - (b.bestPct ?? 100))
      .slice(0, 5);
  }, [lessonProgressByUnit]);

  const unitSummaries = useMemo(
    () =>
      buildPracticeUnitSummaries({
        studentId,
        levelId,
        unitCount,
        quizzes: quizzes.filter((q) => q.practiceKind !== 'lesson_practice' && !q.lessonCode),
        allLevelQuizzes: quizzes,
        questionBank,
        attempts: myAttempts,
        submissions: mySubs,
      }),
    [studentId, levelId, unitCount, quizzes, questionBank, myAttempts, mySubs]
  );

  const skillBars = useMemo(() => {
    return visibleSkills
      .filter((sk) => sk !== 'Speaking' || hasSubmittedSpeaking)
      .map((sk) => {
        const stats = mastery.bySkill[sk];
        const pendingSpeaking =
          sk === 'Speaking' &&
          !stats &&
          mySubs.some((s) => s.assessmentType === 'Speaking' && s.status !== 'Graded');
        return {
          skill: sk,
          label: sk === 'Speaking' ? 'Speaking (optional)' : sk,
          pct: stats ? stats.pct : null,
          attempts: stats ? stats.attempts : 0,
          pendingSpeaking,
        };
      });
  }, [visibleSkills, mastery.bySkill, hasSubmittedSpeaking, mySubs]);

  const weakestFiveTags = useMemo(() => {
    return Object.entries(mastery.byTag)
      .map(([tag, s]) => ({ tag, pct: s.pct, attempts: s.attempts }))
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 5);
  }, [mastery.byTag]);

  const overallAvgPct = useMemo(() => {
    if (myAttempts.length === 0) return null;
    return Math.round(
      myAttempts.reduce((sum, a) => sum + a.scorePct, 0) / myAttempts.length
    );
  }, [myAttempts]);

  const gradedFeedbackItems = useMemo(() => {
    const items: { id: string; title: string; date: string; scoreLabel: string; feedback: string }[] = [];
    mySubs
      .filter((s) => s.status === 'Graded' && s.approvedFeedback)
      .forEach((s) => {
        items.push({
          id: s.id,
          title: `${s.assessmentType}: ${s.title}`,
          date: (s.gradedAt || s.submittedAt).slice(0, 10),
          scoreLabel: `${s.score ?? 0}/${s.maxScore}`,
          feedback: s.approvedFeedback || '',
        });
      });
    myAttempts.forEach((a) => {
      a.answers
        .filter(
          (ans) =>
            ans.teacherComment &&
            (ans.status === 'Approved' || a.status === 'Graded')
        )
        .forEach((ans, idx) => {
          items.push({
            id: `${a.id}_${idx}`,
            title: a.quizTitle,
            date: (a.overriddenAt || a.submittedAt).slice(0, 10),
            scoreLabel:
              typeof ans.teacherScore === 'number'
                ? `${ans.teacherScore}/${a.optionalSpeakingMaxScore || 20}`
                : `${a.scorePct}%`,
            feedback: ans.teacherComment || '',
          });
        });
    });
    return items;
  }, [mySubs, myAttempts]);

  const launchQuizSafely = (quiz: Quiz, label?: string) => {
    setPracticeError(null);
    try {
      const prepared = stripQuizKeysForStudent({
        ...quiz,
        mode: quiz.mode || 'practice',
        displayMode: quiz.displayMode || 'one_per_page',
      });
      const maybeResult = onStartQuiz(prepared);
      if (typeof maybeResult === 'string' && maybeResult.trim()) {
        setPracticeError(maybeResult.trim());
      } else if (maybeResult && typeof (maybeResult as Promise<string | void>).then === 'function') {
        (maybeResult as Promise<string | void>)
          .then((res) => {
            if (typeof res === 'string' && res.trim()) {
              setPracticeError(res.trim());
            }
          })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : 'Unable to open this practice quiz.';
            setPracticeError(msg);
          });
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : `Could not open practice${label ? ` for "${label}"` : ''}.`;
      setPracticeError(msg);
    }
  };

  const handlePractiseTag = (tag: string) => {
    setPracticeError(null);
    const eligibleQuizzes = quizzes.filter(
      (q) => q.published !== false && q.status !== 'Draft'
    );
    const built = buildTagPracticeQuiz({
      levelId,
      tag,
      quizzes: eligibleQuizzes,
      questionBank,
      attempts: myAttempts,
      maxQuestions: 8,
      allowCrossLevelFallback: true,
    });
    if (!built || built.questions.length === 0) {
      setPracticeError(
        `No practice questions were found for "${tag}" in your enrolled ${formatLevelDisplayCode(levelId)} sets yet. Please ask your teacher to publish a practice set for this topic.`
      );
      return;
    }
    launchQuizSafely(built, tag);
  };

  const displayLevelCode = formatLevelDisplayCode(levelId);

  return (
    <div className="space-y-6 min-w-0">
      {/* Header + Download Progress Report PDF */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
            My Results · {displayLevelCode}
          </p>
          <h2 className="font-heading text-xl sm:text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            Progress &amp; Mastery Report
          </h2>
          <p className="text-xs sm:text-sm text-[#6E6468] dark:text-[#A89CA0]">
            Track every practice attempt, spot your weakest topics, and download your progress report anytime.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowReportModal(true)}
          className="hq-btn-primary text-xs"
        >
          <Download className="w-4 h-4" />
          Download Progress Report (PDF)
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] flex items-center justify-between">
            <span>Average Score</span>
            <TrendingUp className="w-4 h-4 text-[#2E8B57]" />
          </p>
          <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
            {overallAvgPct !== null ? `${overallAvgPct}%` : '—'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] flex items-center justify-between">
            <span>Completed Attempts</span>
            <BookOpen className="w-4 h-4 text-[#8A1F31]" />
          </p>
          <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
            {myAttempts.length}
          </p>
        </div>

        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] flex items-center justify-between">
            <span>Practice Streak</span>
            <Flame className="w-4 h-4 text-[#D97706]" />
          </p>
          <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
            {mastery.streakDays}d
          </p>
        </div>

        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] flex items-center justify-between">
            <span>XP · Weekly Time</span>
            <Sparkles className="w-4 h-4 text-[#8A1F31]" />
          </p>
          <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
            {mastery.xp} <span className="text-xs font-medium text-[#6E6468]">XP · {mastery.weeklyMinutes}m</span>
          </p>
        </div>
      </div>

      {/* Skill Bars + Weakest 5 Tags side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Skill Bars */}
        <div className="lg:col-span-7 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
          <div>
            <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
              Skill Mastery
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
              Your accuracy across each active practice area in {levelId}.
            </p>
          </div>
          <div className="space-y-3">
            {skillBars.map((bar) => (
              <div key={bar.skill} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">{bar.label}</span>
                  <span className="text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                    {bar.pct !== null
                      ? `${bar.pct}% (${bar.attempts} items)`
                      : bar.pendingSpeaking
                        ? 'Optional · To mark'
                        : 'Not practised yet'}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#F4ECEA] dark:bg-[#2E272B] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      (bar.pct ?? 0) >= 80
                        ? 'bg-[#2E8B57]'
                        : (bar.pct ?? 0) >= 60
                          ? 'bg-[#D4A017]'
                          : 'bg-[#8A1F31]'
                    }`}
                    style={{ width: `${bar.pct ?? 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Weakest 5 Tags with "Practise this" buttons */}
        <div className="lg:col-span-5 min-w-0 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
          <div>
            <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
              <Target className="w-4 h-4 text-[#8A1F31]" />
              Weakest 5 Topics to Improve
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
              Tap &ldquo;Practise this&rdquo; to launch a short focused review right away.
            </p>
          </div>

          {practiceError && (
            <div
              role="alert"
              className="rounded-xl border border-[#C4342D]/35 bg-[#FCEBEA] dark:bg-[#3A191B] p-3 flex items-start justify-between gap-2.5 text-xs text-[#9E1F19] dark:text-[#F9B4B0]"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed font-medium">{practiceError}</span>
              </div>
              <button
                type="button"
                onClick={() => setPracticeError(null)}
                aria-label="Dismiss error"
                className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer touch-manipulation"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {weakestFiveTags.length === 0 ? (
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] py-4">
              Complete a practice quiz first and your weakest grammar and vocabulary points will appear here automatically.
            </p>
          ) : (
            <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
              {weakestFiveTags.map((t) => (
                <div key={t.tag} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                      {t.tag}
                    </p>
                    <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                      {t.pct}% accuracy · {t.attempts} item{t.attempts === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePractiseTag(t.tag)}
                    className="hq-btn-secondary relative z-10 text-xs py-1.5 px-3 shrink-0 min-h-[44px] cursor-pointer touch-manipulation select-none"
                  >
                    <Play className="w-3 h-3 text-[#8A1F31]" />
                    Practise this
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Per-Unit & Per-Lesson Practice Progress (done / not done / best %) + Weakest Lessons */}
      {lessonProgressByUnit.length > 0 && (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                Lesson Practice Progress ({formatLevelDisplayCode(levelId)})
              </h3>
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                Done / Not done status and best % for every lesson. Click any lesson to practise again.
              </p>
            </div>
            {weakestLessons.length > 0 && (
              <button
                type="button"
                onClick={() => launchQuizSafely(weakestLessons[0].quiz, weakestLessons[0].quiz.title)}
                className="hq-btn-primary text-xs py-1.5 px-3 touch-manipulation"
              >
                <Play className="w-3.5 h-3.5" />
                Practise weakest lesson ({weakestLessons[0].quiz.lessonCode || weakestLessons[0].quiz.title} · {weakestLessons[0].bestPct}%)
              </button>
            )}
          </div>

          {weakestLessons.length > 0 && (
            <div className="rounded-xl bg-[#FFF2EC]/70 dark:bg-[#2C1A1F]/40 border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 space-y-2">
              <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                Recommended to practise again (lowest scores)
              </p>
              <div className="flex flex-wrap gap-2">
                {weakestLessons.map((wl) => (
                  <button
                    key={wl.quiz.id}
                    type="button"
                    onClick={() => launchQuizSafely(wl.quiz, wl.quiz.title)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-medium hover:border-[#8A1F31] cursor-pointer touch-manipulation"
                  >
                    <Play className="w-3 h-3 text-[#8A1F31]" />
                    <span>{wl.quiz.lessonCode || wl.quiz.title}</span>
                    <span className="font-semibold text-[#8A1F31] tabular-nums">{wl.bestPct}%</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {lessonProgressByUnit.map((unitGroup) => {
              const doneInUnit = unitGroup.lessons.filter((l) => l.done).length;
              return (
                <div
                  key={unitGroup.unitNumber}
                  className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {unitGroup.unitNumber === 0 ? 'Unit 0 · Welcome' : unitGroup.unitTitle}
                    </span>
                    <span className="text-[#6E6468] tabular-nums">
                      {doneInUnit}/{unitGroup.lessons.length} done
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {unitGroup.lessons.map((l) => (
                      <button
                        key={l.quiz.id}
                        type="button"
                        onClick={() => launchQuizSafely(l.quiz, l.quiz.title)}
                        className={`text-left rounded-lg border px-3 py-2 text-xs transition cursor-pointer touch-manipulation hover:border-[#8A1F31] ${getHeatmapTone(
                          l.bestPct
                        )}`}
                      >
                        <div className="flex items-center justify-between gap-1 font-semibold">
                          <span className="font-mono text-[11px] truncate">
                            {l.quiz.lessonCode || l.quiz.id}
                          </span>
                          <span className="tabular-nums shrink-0">
                            {l.bestPct !== null ? `${l.bestPct}%` : 'Not done'}
                          </span>
                        </div>
                        <p className="text-[11px] opacity-80 truncate mt-0.5">{l.quiz.title}</p>
                        {l.speakingInfo.hasSpeaking && (
                          <p className="text-[10px] opacity-85 truncate mt-0.5">
                            Speaking: <strong>{l.speakingInfo.label}</strong>
                          </p>
                        )}
                        <p className="text-[10px] font-semibold mt-1 text-[#8A1F31] dark:text-[#E0596F]">
                          {l.done ? 'Practise again →' : 'Start practice →'}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Unit-by-Skill Colour-Coded Grid (Units 1-10 × 7 skills) */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
              Unit-by-Skill Grid ({displayLevelCode} Units 1–{unitCount})
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
              Best score per unit and practice area. Click any active cell to practise that set.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#6E6468]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#2E8B57]/70 inline-block" /> 80%+
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#D4A017]/70 inline-block" /> 60–79%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#C4342D]/70 inline-block" /> &lt;60%
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-separate border-spacing-1.5 min-w-[640px]">
            <thead>
              <tr className="text-left text-[#6E6468] dark:text-[#A89CA0]">
                <th className="py-1 px-2 font-medium">Unit</th>
                {visibleSkills.map((sk) => (
                  <th key={sk} className="py-1 px-2 font-medium text-center">
                    {sk}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {unitSummaries.map((u) => (
                <tr key={u.unitNumber}>
                  <td className="py-1.5 px-2 font-medium text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-nowrap">
                    Unit {u.unitNumber}
                  </td>
                  {u.areas.map((cell) => (
                    <td key={cell.skill} className="p-0">
                      <button
                        type="button"
                        disabled={!cell.quiz}
                        onClick={() => cell.quiz && launchQuizSafely(cell.quiz, cell.quiz.title)}
                        title={
                          cell.waitingForTeacher
                            ? 'To mark'
                            : cell.bestPct !== null
                              ? `${cell.skill}: best ${cell.bestPct}%`
                              : cell.quiz
                                ? `Start ${cell.quiz.title}`
                                : 'Not yet published'
                        }
                        className={`w-full py-2 px-1.5 rounded-lg border text-center font-medium tabular-nums transition ${getHeatmapTone(
                          cell.bestPct
                        )} ${cell.quiz ? 'cursor-pointer hover:opacity-85' : 'cursor-default opacity-60'}`}
                      >
                        {cell.waitingForTeacher
                          ? 'To mark'
                          : cell.bestPct !== null
                            ? `${cell.bestPct}%`
                            : '—'}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Teacher Feedback */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
        <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#8A1F31]" />
          Teacher Feedback
        </h3>
        {gradedFeedbackItems.length === 0 ? (
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
            Feedback from Teacher Hein on Writing, Speaking, and reviewed tasks will appear here once released.
          </p>
        ) : (
          <div className="space-y-3">
            {gradedFeedbackItems.map((fb) => (
              <div
                key={fb.id}
                className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-4 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{fb.title}</span>
                  <span className="text-[#6E6468] tabular-nums">
                    {fb.scoreLabel} · {fb.date}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#1F1A1C]/90 dark:text-[#E7DDE0] leading-relaxed">
                  {fb.feedback}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Every Attempt Table */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
        <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
          All Practice &amp; Quiz Attempts
        </h3>
        {myAttempts.length === 0 ? (
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] py-4">
            No attempts recorded yet. Visit the Practice Hub to complete your first set!
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#EFE5E3] dark:border-[#2E272B] text-left text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Activity</th>
                  <th className="py-2 pr-3 font-medium">Unit · Skill</th>
                  <th className="py-2 pr-3 font-medium">Score</th>
                  <th className="py-2 pr-3 font-medium">Speaking (optional)</th>
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE5E3]/70 dark:divide-[#2E272B]">
                {myAttempts.map((att) => {
                  const matchedQuiz = quizzes.find((q) => q.id === att.quizId);
                  const speakingInfo = matchedQuiz
                    ? resolveSpeakingStatusForQuiz({
                        quiz: matchedQuiz,
                        attempts: [att],
                        submissions: mySubs,
                        classId,
                      })
                    : null;
                  return (
                    <tr key={att.id}>
                      <td className="py-2.5 pr-3 text-xs text-[#6E6468] whitespace-nowrap tabular-nums">
                        {att.submittedAt.slice(0, 10)}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {att.quizTitle}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#6E6468] whitespace-nowrap">
                        U{att.unitNumber ?? 1} · {att.skill || 'Mixed'}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold tabular-nums whitespace-nowrap">
                        <span
                          className={
                            att.scorePct >= 80
                              ? 'text-[#1F6A41] dark:text-[#86E2B0]'
                              : att.scorePct >= 60
                                ? 'text-[#8A5A12] dark:text-[#F6D58E]'
                                : 'text-[#9E1F19] dark:text-[#F7A39E]'
                          }
                        >
                          {att.score}/{att.maxScore} ({att.scorePct}%)
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-xs whitespace-nowrap">
                        {speakingInfo && speakingInfo.hasSpeaking ? (
                          <span
                            className={
                              speakingInfo.state === 'graded'
                                ? 'font-semibold text-[#1F6A41] dark:text-[#86E2B0]'
                                : speakingInfo.state === 'waiting_teacher'
                                  ? 'font-medium text-[#B7791F]'
                                  : 'text-[#6E6468]'
                            }
                          >
                            {speakingInfo.label}
                          </span>
                        ) : (
                          <span className="text-[#9A8E92]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#6E6468] whitespace-nowrap tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDurationShort(att.timeTakenSeconds)}
                        </span>
                      </td>
                      <td className="py-2.5 text-xs whitespace-nowrap">
                        {att.teacherReviewNeeded && att.status === 'Waiting for teacher' ? (
                          <span className="text-[#B7791F] font-medium">To mark</span>
                        ) : (
                          <span className="text-[#2E8B57] font-medium">Returned</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Downloadable Progress Report (PDF) Printable Modal — iframe-safe */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white text-[#1F1A1C] rounded-2xl border border-[#EFE5E3] shadow-xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[#EFE5E3] flex items-center justify-between print:hidden">
              <div>
                <h3 className="font-heading font-semibold text-base">
                  Student Progress Report (PDF)
                </h3>
                <p className="text-xs text-[#6E6468]">
                  Click Print / Save as PDF to download a clean A4 copy.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="hq-btn-primary text-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="w-8 h-8 rounded-lg border border-[#EFE5E3] flex items-center justify-center text-[#6E6468] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 overflow-y-auto space-y-6 bg-white">
              <div className="flex items-start justify-between border-b border-[#EFE5E3] pb-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31]">
                    Heinfinity English
                  </p>
                  <h2 className="font-heading text-2xl font-bold mt-0.5">
                    Learner Practice &amp; Mastery Report
                  </h2>
                  <p className="text-xs text-[#6E6468] mt-1">
                    Student: <strong>{studentName}</strong>
                    {studentEmail ? ` (${studentEmail})` : ''} · {className} · Level {levelId}
                  </p>
                </div>
                <div className="text-right text-xs text-[#6E6468]">
                  <p>Generated: {new Date().toISOString().slice(0, 10)}</p>
                  <p className="font-semibold text-[#8A1F31] mt-1">
                    Avg: {overallAvgPct !== null ? `${overallAvgPct}%` : '—'} · {mastery.xp} XP
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="rounded-xl border border-[#EFE5E3] p-3">
                  <p className="text-[11px] text-[#6E6468]">Attempts</p>
                  <p className="text-lg font-bold tabular-nums">{myAttempts.length}</p>
                </div>
                <div className="rounded-xl border border-[#EFE5E3] p-3">
                  <p className="text-[11px] text-[#6E6468]">Average</p>
                  <p className="text-lg font-bold tabular-nums">
                    {overallAvgPct !== null ? `${overallAvgPct}%` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#EFE5E3] p-3">
                  <p className="text-[11px] text-[#6E6468]">Streak</p>
                  <p className="text-lg font-bold tabular-nums">{mastery.streakDays} days</p>
                </div>
                <div className="rounded-xl border border-[#EFE5E3] p-3">
                  <p className="text-[11px] text-[#6E6468]">Badges</p>
                  <p className="text-lg font-bold tabular-nums">{mastery.badges.length}</p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-heading font-semibold text-sm">Skill Summary</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {skillBars.map((b) => (
                    <div key={b.skill} className="rounded-lg border border-[#EFE5E3] p-2.5">
                      <p className="text-[#6E6468]">{b.skill}</p>
                      <p className="font-semibold text-sm tabular-nums mt-0.5">
                        {b.pct !== null ? `${b.pct}%` : '—'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {weakestFiveTags.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="font-heading font-semibold text-sm">Recommended Focus Areas</h4>
                  <p className="text-xs text-[#6E6468]">
                    {weakestFiveTags.map((t) => `${t.tag} (${t.pct}%)`).join(' · ')}
                  </p>
                </div>
              )}

              {gradedFeedbackItems.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-heading font-semibold text-sm">Teacher Notes</h4>
                  {gradedFeedbackItems.slice(0, 4).map((fb) => (
                    <div key={fb.id} className="rounded-lg bg-[#FAF7F5] border border-[#EFE5E3] p-3 text-xs">
                      <p className="font-semibold">
                        {fb.title} ({fb.scoreLabel})
                      </p>
                      <p className="text-[#6E6468] mt-0.5">{fb.feedback}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <h4 className="font-heading font-semibold text-sm">Recent Attempts</h4>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#EFE5E3] text-left text-[#6E6468]">
                      <th className="py-1.5">Date</th>
                      <th className="py-1.5">Quiz</th>
                      <th className="py-1.5">Score</th>
                      <th className="py-1.5">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE5E3]/70">
                    {myAttempts.slice(0, 12).map((a) => (
                      <tr key={a.id}>
                        <td className="py-1.5 tabular-nums">{a.submittedAt.slice(0, 10)}</td>
                        <td className="py-1.5">{a.quizTitle}</td>
                        <td className="py-1.5 font-semibold tabular-nums">{a.scorePct}%</td>
                        <td className="py-1.5 tabular-nums">{formatDurationShort(a.timeTakenSeconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
