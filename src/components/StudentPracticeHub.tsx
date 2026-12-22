import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Flame,
  Layers,
  Lock,
  Mic,
  PenTool,
  Play,
  RefreshCw,
  Shuffle,
  Sparkles,
  Star,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  LessonItem,
  Level,
  QuestionBankItem,
  QuestionSkill,
  Quiz,
  StudentMasteryDoc,
  Submission,
  Unit,
  UnitProgress,
  UserProfile,
  QuizAttempt,
} from '../types/hq';
import {
  buildLessonPracticeAttemptQuiz,
  buildMistakesPracticeQuiz,
  buildMixedReviewQuiz,
  buildPracticeUnitSummaries,
  computeStudentMasteryDoc,
  getClassLeaderboardRows,
  getLessonPracticeQuestionPool,
  LESSON_PRACTICE_ATTEMPT_SIZE,
} from '../utils/practiceHub';
import { stripQuizKeysForStudent } from '../utils/b2BankLoader';
import {
  formatLevelDisplayCode,
  isQuestionHiddenForStudent,
  isSameLevel,
  resolveSpeakingStatusForQuiz,
} from '../utils/quizEngine';
import {
  compareEmpowerLessonCodes,
  formatCleanLessonTitle,
  getCanonicalEmpowerUnitTitle,
} from '../utils/levelTemplateEngine';
import { evaluatePracticeReleaseForClass } from '../services/starterSeedService';
import { DEFAULT_SCHOOL_TIMEZONE, formatDeadlineInTimeZone } from '../utils/worldTime';
import { deduplicatePracticeQuizzes } from '../utils/sessionLessonResolver';

interface StudentPracticeHubProps {
  studentId: string;
  studentName: string;
  studentNickname?: string;
  guardianUid?: string;
  activeLevelId: string;
  enrolledLevelIds?: string[];
  activeCohort?: ClassCohort;
  classes?: ClassCohort[];
  onSelectClass?: (classId: string) => void;
  levels: Level[];
  units: Unit[];
  lessonItems?: LessonItem[];
  quizzes: Quiz[];
  questionBank?: QuestionBankItem[];
  attempts: QuizAttempt[];
  unitProgress: UnitProgress[];
  submissions: Submission[];
  masteryDoc?: StudentMasteryDoc | null;
  allMasteryDocs?: StudentMasteryDoc[];
  users?: UserProfile[];
  userTimeZone?: string;
  schoolTimeZone?: string;
  onStartQuiz: (quiz: Quiz) => string | void | Promise<string | void>;
  onSaveNickname?: (nickname: string) => Promise<void>;
  onOpenResults?: () => void;
}

const SKILL_ICON_MAP: Partial<Record<QuestionSkill, React.ReactNode>> = {
  Grammar: <Layers className="w-3.5 h-3.5" />,
  Vocabulary: <BookOpen className="w-3.5 h-3.5" />,
  Pronunciation: <Sparkles className="w-3.5 h-3.5" />,
  Communication: <Users className="w-3.5 h-3.5" />,
  Reading: <BookOpen className="w-3.5 h-3.5" />,
  Writing: <PenTool className="w-3.5 h-3.5" />,
  Speaking: <Mic className="w-3.5 h-3.5" />,
};

export const StudentPracticeHub: React.FC<StudentPracticeHubProps> = ({
  studentId,
  studentName,
  studentNickname,
  guardianUid,
  activeLevelId,
  enrolledLevelIds,
  activeCohort,
  classes = [],
  onSelectClass,
  levels,
  units,
  lessonItems = [],
  quizzes: rawQuizzes,
  questionBank = [],
  attempts: rawAttempts,
  unitProgress,
  submissions,
  masteryDoc,
  allMasteryDocs = [],
  users = [],
  userTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  onStartQuiz,
  onSaveNickname,
  onOpenResults,
}) => {
  const { t } = useTranslation();
  const dedupedQuizzes = useMemo(() => deduplicatePracticeQuizzes(rawQuizzes), [rawQuizzes]);
  const quizzes = dedupedQuizzes.quizzes;
  const attempts = useMemo(
    () =>
      rawAttempts.map((a) => {
        const canonicalId = dedupedQuizzes.aliasToCanonicalId[a.quizId];
        return canonicalId && canonicalId !== a.quizId ? { ...a, quizId: canonicalId } : a;
      }),
    [rawAttempts, dedupedQuizzes.aliasToCanonicalId]
  );
  // Enforce strict level lock: enrolled students ONLY see levels in their activeLevelIds (enrolledLevelIds)
  const primaryClassLevelId = activeCohort?.levelId || activeLevelId || 'B2';

  const allowedLevels = useMemo(() => {
    const rawAllowedIds =
      enrolledLevelIds && enrolledLevelIds.length > 0
        ? enrolledLevelIds
        : [primaryClassLevelId];

    const matched = levels.filter((l) =>
      rawAllowedIds.some((eid) => isSameLevel(eid, l.id))
    );

    const list =
      matched.length > 0
        ? matched
        : rawAllowedIds.map((id, idx) => ({
            id,
            code: formatLevelDisplayCode(id),
            name: `Level ${formatLevelDisplayCode(id)}`,
            order: idx + 1,
            unitCount: 10,
            published: true,
          }));

    // Always put the student's current class level FIRST so default is B2 for Buddy class with Yu Yu
    return [...list].sort((a, b) => {
      const aIsPrimary = isSameLevel(a.id, primaryClassLevelId) ? 0 : 1;
      const bIsPrimary = isSameLevel(b.id, primaryClassLevelId) ? 0 : 1;
      if (aIsPrimary !== bIsPrimary) return aIsPrimary - bIsPrimary;
      return (a.order || 0) - (b.order || 0);
    });
  }, [levels, enrolledLevelIds, primaryClassLevelId]);

  const [selectedLevelId, setSelectedLevelId] = useState(
    primaryClassLevelId || allowedLevels[0]?.id || 'B2'
  );
  const [expandedUnit, setExpandedUnit] = useState<number | null>(1);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(studentNickname || '');
  const [savingNick, setSavingNick] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const errorAlertRef = useRef<HTMLDivElement | null>(null);

  // Sync selectedLevelId when the student's active class changes
  useEffect(() => {
    if (primaryClassLevelId) {
      setSelectedLevelId(primaryClassLevelId);
    }
  }, [primaryClassLevelId]);

  // Ensure selectedLevelId is always inside allowedLevels
  useEffect(() => {
    if (
      allowedLevels.length > 0 &&
      !allowedLevels.some((l) => isSameLevel(l.id, selectedLevelId))
    ) {
      setSelectedLevelId(allowedLevels[0].id);
    }
  }, [allowedLevels, selectedLevelId]);

  const currentLevel = useMemo(
    () => allowedLevels.find((l) => isSameLevel(l.id, selectedLevelId)) || allowedLevels[0],
    [allowedLevels, selectedLevelId]
  );

  const unitCount = currentLevel?.unitCount || 10;

  const unitTitlesByNumber = useMemo(() => {
    const map: Record<number, string> = {};
    for (let uNum = 1; uNum <= unitCount; uNum++) {
      const canonical = getCanonicalEmpowerUnitTitle(selectedLevelId, uNum);
      map[uNum] = canonical.replace(/^Unit\s+\d+\s*[·:—-]\s*/i, '').trim() || `Unit ${uNum}`;
    }
    units
      .filter((u) => isSameLevel(u.levelId, selectedLevelId))
      .forEach((u) => {
        if (!map[u.unitNumber] || map[u.unitNumber] === `Unit ${u.unitNumber}`) {
          map[u.unitNumber] = u.title;
        }
      });
    return map;
  }, [units, selectedLevelId, unitCount]);

  const lessonByCode = useMemo(() => {
    const map = new Map<string, LessonItem>();
    lessonItems
      .filter((li) => isSameLevel(li.levelId, selectedLevelId) && li.lessonCode)
      .forEach((li) => map.set(li.lessonCode!, li));
    return map;
  }, [lessonItems, selectedLevelId]);

  // All published lesson practice sets for the student's level, grouped by unitNumber and sorted by Empower order (1A, 1B, 1C, 1D)
  const lessonSetsByUnit = useMemo(() => {
    const map = new Map<number, Quiz[]>();
    quizzes
      .filter(
        (q) =>
          q.published !== false &&
          q.status !== 'Draft' &&
          isSameLevel(q.levelId, selectedLevelId) &&
          (q.practiceKind === 'lesson_practice' || Boolean(q.lessonCode))
      )
      .sort((a, b) =>
        compareEmpowerLessonCodes(
          a.lessonCode || a.id,
          b.lessonCode || b.id,
          a.unitNumber,
          b.unitNumber
        )
      )
      .forEach((q) => {
        const uNum = Math.max(0, Number(q.unitNumber) || 0);
        if (!map.has(uNum)) map.set(uNum, []);
        map.get(uNum)!.push(q);
      });
    return map;
  }, [quizzes, selectedLevelId]);

  // All unit numbers to display (includes Unit 0 for A2 Welcome if present)
  const displayUnitNumbers = useMemo(() => {
    const set = new Set<number>();
    units
      .filter((u) => isSameLevel(u.levelId, selectedLevelId))
      .forEach((u) => set.add(u.unitNumber));
    lessonSetsByUnit.forEach((_list, uNum) => set.add(uNum));
    for (let i = 1; i <= unitCount; i++) set.add(i);
    return Array.from(set).sort((a, b) => a - b);
  }, [units, selectedLevelId, lessonSetsByUnit, unitCount]);

  // Quick lookup of attempts & pending submissions per quizId
  const attemptsByQuizId = useMemo(() => {
    const map = new Map<string, QuizAttempt[]>();
    attempts
      .filter((a) => a.studentId === studentId)
      .forEach((a) => {
        if (!map.has(a.quizId)) map.set(a.quizId, []);
        map.get(a.quizId)!.push(a);
      });
    return map;
  }, [attempts, studentId]);

  const pendingSubByQuizId = useMemo(() => {
    const set = new Set<string>();
    submissions
      .filter(
        (s) =>
          s.studentId === studentId &&
          s.status === 'Submitted' &&
          s.quizId &&
          // Optional speaking never blocks a practice set from counting as "Done"
          !(s.assessmentType === 'Speaking' && s.isOptional !== false)
      )
      .forEach((s) => set.add(s.quizId!));
    return set;
  }, [submissions, studentId]);

  const computedMastery = useMemo(() => {
    if (masteryDoc && masteryDoc.studentId === studentId && attempts.length === 0) {
      return masteryDoc;
    }
    return computeStudentMasteryDoc({
      studentId,
      studentName,
      nickname: studentNickname,
      guardianUid,
      classId: activeCohort?.id,
      levelId: selectedLevelId,
      teacherIds: activeCohort?.teacherIds || [],
      attempts,
      unitProgress,
      quizzes,
      submissions,
    });
  }, [
    masteryDoc,
    studentId,
    studentName,
    studentNickname,
    guardianUid,
    activeCohort,
    selectedLevelId,
    attempts,
    unitProgress,
    quizzes,
    submissions,
  ]);

  const weakTags = useMemo(() => {
    return Object.entries(computedMastery.byTag)
      .filter(([, stats]) => stats.pct < 75)
      .sort((a, b) => a[1].pct - b[1].pct)
      .slice(0, 6)
      .map(([tag]) => tag);
  }, [computedMastery.byTag]);

  const unitReviewQuizzes = useMemo(
    () =>
      quizzes.filter(
        (q) =>
          isSameLevel(q.levelId, selectedLevelId) &&
          q.practiceKind !== 'lesson_practice' &&
          !q.lessonCode
      ),
    [quizzes, selectedLevelId]
  );

  const unitSummaries = useMemo(
    () =>
      buildPracticeUnitSummaries({
        studentId,
        levelId: selectedLevelId,
        unitCount,
        unitTitlesByNumber,
        quizzes: unitReviewQuizzes,
        allLevelQuizzes: quizzes,
        questionBank,
        attempts,
        submissions,
      }),
    [
      studentId,
      selectedLevelId,
      unitCount,
      unitTitlesByNumber,
      unitReviewQuizzes,
      quizzes,
      questionBank,
      attempts,
      submissions,
    ]
  );

  const unitSummaryByNumber = useMemo(() => {
    const map = new Map<number, (typeof unitSummaries)[number]>();
    unitSummaries.forEach((s) => map.set(s.unitNumber, s));
    return map;
  }, [unitSummaries]);

  // Teacher-assigned targeted boost quizzes (e.g. from "Assign practice on weak tag")
  const assignedBoostQuizzes = useMemo(() => {
    return quizzes.filter(
      (q) =>
        q.published !== false &&
        q.status !== 'Draft' &&
        isSameLevel(q.levelId, selectedLevelId) &&
        (q.mode || 'practice') === 'practice' &&
        q.title.startsWith('Practice Boost:') &&
        (q.assignedStudentIds?.includes(studentId) ||
          (activeCohort && q.classId === activeCohort.id))
    );
  }, [quizzes, selectedLevelId, studentId, activeCohort]);

  // Privacy-safe class leaderboard: ONLY rendered if Owner enabled leaderboardEnabled on this class (nicknames only!)
  const leaderboardRows = useMemo(
    () =>
      getClassLeaderboardRows({
        cohort: activeCohort,
        masteryDocs: allMasteryDocs.length > 0 ? allMasteryDocs : [computedMastery],
        users,
        currentStudentId: studentId,
      }),
    [activeCohort, allMasteryDocs, computedMastery, users, studentId]
  );

  const showPracticeError = (msg: string) => {
    setPracticeError(msg);
    requestAnimationFrame(() => {
      errorAlertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const handleLaunchQuiz = (qz: Quiz) => {
    setPracticeError(null);
    const isLessonSet = Boolean(qz && (qz.practiceKind === 'lesson_practice' || qz.lessonCode));
    let launchQuiz = qz;
    if (isLessonSet) {
      const drawn = buildLessonPracticeAttemptQuiz({
        quiz: qz,
        questionBank,
        attempts,
        studentId,
        classId: activeCohort?.id,
        classDefaultSpeakingMode: activeCohort?.defaultSpeakingMode,
      });
      launchQuiz = drawn.quiz;
    }
    if (!launchQuiz || !Array.isArray(launchQuiz.questions) || launchQuiz.questions.length === 0) {
      showPracticeError(
        `Could not open "${qz?.title || 'this practice set'}": it currently has no questions.`
      );
      return;
    }
    try {
      const cleanQuiz: Quiz = stripQuizKeysForStudent({
        ...launchQuiz,
        mode: 'practice',
        displayMode: 'one_per_page',
      });
      const maybeResult = onStartQuiz(cleanQuiz);
      if (typeof maybeResult === 'string' && maybeResult.trim()) {
        showPracticeError(maybeResult.trim());
      } else if (
        maybeResult &&
        typeof (maybeResult as Promise<string | void>).then === 'function'
      ) {
        (maybeResult as Promise<string | void>)
          .then((res) => {
            if (typeof res === 'string' && res.trim()) {
              showPracticeError(res.trim());
            }
          })
          .catch((err: unknown) => {
            showPracticeError(
              err instanceof Error ? err.message : 'Unable to open this practice set right now.'
            );
          });
      }
    } catch (err: unknown) {
      showPracticeError(
        err instanceof Error ? err.message : 'Unable to open this practice set right now.'
      );
    }
  };

  const handleLaunchMistakes = (
    unitNum: number,
    title: string,
    mistakeIds: string[],
    sourceQuizzes: Quiz[]
  ) => {
    const built = buildMistakesPracticeQuiz({
      levelId: selectedLevelId,
      unitNumber: unitNum,
      title,
      sourceQuizzes,
      questionBank,
      mistakeQuestionIds: mistakeIds,
    });
    if (!built || built.questions.length === 0) {
      showPracticeError(
        `No auto-graded missed questions were found to retry for ${title} yet.`
      );
      return;
    }
    handleLaunchQuiz(built);
  };

  const handleLaunchMixedReview = (unitNum: number, unitTitle: string) => {
    const levelUnitQuizzes = quizzes.filter(
      (q) =>
        isSameLevel(q.levelId, selectedLevelId) &&
        q.unitNumber === unitNum &&
        q.published !== false &&
        q.status !== 'Draft' &&
        (q.mode || 'practice') === 'practice'
    );
    const built = buildMixedReviewQuiz({
      levelId: selectedLevelId,
      unitNumber: unitNum,
      unitTitle,
      unitQuizzes: levelUnitQuizzes,
      questionBank,
      weakTags,
      studentSeed: `${studentId}_${new Date().toISOString().slice(0, 10)}`,
      maxQuestions: 10,
    });
    if (!built || built.questions.length === 0) {
      showPracticeError(
        `No published mixed-review questions are ready for Unit ${unitNum} yet.`
      );
      return;
    }
    handleLaunchQuiz(built);
  };

  const handleSaveNick = async () => {
    if (!onSaveNickname || !nicknameDraft.trim()) return;
    setSavingNick(true);
    try {
      await onSaveNickname(nicknameDraft.trim());
      setEditingNickname(false);
    } finally {
      setSavingNick(false);
    }
  };

  const totalLessonSetsInLevel = useMemo(() => {
    let count = 0;
    lessonSetsByUnit.forEach((arr) => {
      count += arr.length;
    });
    return count;
  }, [lessonSetsByUnit]);

  const completedLessonSetsInLevel = useMemo(() => {
    let done = 0;
    lessonSetsByUnit.forEach((arr) => {
      arr.forEach((q) => {
        if ((attemptsByQuizId.get(q.id) || []).length > 0) done += 1;
      });
    });
    return done;
  }, [lessonSetsByUnit, attemptsByQuizId]);

  return (
    <div className="space-y-6">
      {/* Calm Header + Streak / XP / Weekly Time */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Practice Hub · {formatLevelDisplayCode(selectedLevelId)}
              {activeCohort && isSameLevel(activeCohort.levelId, selectedLevelId)
                ? ` · ${activeCohort.name}`
                : ''}
            </p>
            <h2 className="font-heading text-xl sm:text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Daily English Practice
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6468] dark:text-[#A89CA0]">
              Every lesson in your {formatLevelDisplayCode(selectedLevelId)} course has its own 10-question practice set ({completedLessonSetsInLevel}/{totalLessonSetsInLevel} done). Dates are shown in your local time zone ({userTimeZone}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {classes.length > 1 && onSelectClass ? (
              <select
                value={activeCohort?.id || classes[0]?.id || ''}
                onChange={(e) => {
                  const chosen = classes.find((c) => c.id === e.target.value);
                  if (chosen) {
                    setSelectedLevelId(chosen.levelId);
                    onSelectClass(chosen.id);
                  }
                }}
                aria-label="Choose enrolled class"
                className="hq-input text-xs py-2 w-auto font-semibold"
              >
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} (Level {formatLevelDisplayCode(cls.levelId)})
                  </option>
                ))}
              </select>
            ) : allowedLevels.length > 1 ? (
              <select
                value={selectedLevelId}
                onChange={(e) => setSelectedLevelId(e.target.value)}
                aria-label="Choose enrolled level"
                className="hq-input text-xs py-2 w-auto"
              >
                {allowedLevels.map((lvl) => (
                  <option key={lvl.id} value={lvl.id}>
                    {formatLevelDisplayCode(lvl.code || lvl.id)} · {lvl.name}
                  </option>
                ))}
              </select>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FCF8F7] dark:bg-[#181417] border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3]"
                title={t(
                  'practiceLevels.singleLevelFixedHint',
                  'Locked to your enrolled class level'
                )}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  Level {formatLevelDisplayCode(selectedLevelId)}
                  {activeCohort && isSameLevel(activeCohort.levelId, selectedLevelId)
                    ? ` · ${activeCohort.name}`
                    : currentLevel?.name
                      ? ` · ${currentLevel.name}`
                      : ''}
                </span>
              </span>
            )}
            {onOpenResults && (
              <button
                type="button"
                onClick={onOpenResults}
                className="hq-btn-secondary text-xs"
              >
                View My Results
              </button>
            )}
          </div>
        </div>

        {/* 4 Clean Progress Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5">
            <div className="flex items-center justify-between text-xs text-[#6E6468] dark:text-[#A89CA0]">
              <span>Practice Streak</span>
              <Flame className="w-4 h-4 text-[#D97706]" />
            </div>
            <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
              {computedMastery.streakDays}{' '}
              <span className="text-xs font-medium text-[#6E6468]">
                day{computedMastery.streakDays === 1 ? '' : 's'}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5">
            <div className="flex items-center justify-between text-xs text-[#6E6468] dark:text-[#A89CA0]">
              <span>Total XP</span>
              <Sparkles className="w-4 h-4 text-[#8A1F31]" />
            </div>
            <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
              {computedMastery.xp.toLocaleString()}{' '}
              <span className="text-xs font-medium text-[#6E6468]">XP</span>
            </p>
          </div>

          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5">
            <div className="flex items-center justify-between text-xs text-[#6E6468] dark:text-[#A89CA0]">
              <span>This Week</span>
              <Clock className="w-4 h-4 text-[#2E8B57]" />
            </div>
            <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
              {computedMastery.weeklyMinutes}{' '}
              <span className="text-xs font-medium text-[#6E6468]">mins</span>
            </p>
          </div>

          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3.5">
            <div className="flex items-center justify-between text-xs text-[#6E6468] dark:text-[#A89CA0]">
              <span>Badges Earned</span>
              <Award className="w-4 h-4 text-[#D4A017]" />
            </div>
            <p className="font-heading text-2xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] mt-1 tabular-nums">
              {computedMastery.badges.length}
            </p>
          </div>
        </div>

        {/* Earned Badges Strip */}
        {computedMastery.badges.length > 0 && (
          <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#6E6468] dark:text-[#CFC3C7] border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-[#D4A017]" />
              Badges:
            </span>
            {computedMastery.badges.map((badge) => (
              <span
                key={badge}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF]"
              >
                <Star className="w-3 h-3 text-[#D4A017] fill-[#FFD23F]" />
                {badge}
              </span>
            ))}
          </div>
        )}
      </div>

      {practiceError && (
        <div
          ref={errorAlertRef}
          role="alert"
          className="rounded-2xl border border-[#C4342D]/35 bg-[#FCEBEA] dark:bg-[#3A191B] p-4 flex items-start justify-between gap-3 text-xs sm:text-sm text-[#9E1F19] dark:text-[#F9B4B0]"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{practiceError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPracticeError(null)}
            aria-label="Dismiss error"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Assigned Weak-Tag Practice Boosts (when Teacher Hein assigns one) */}
      {assignedBoostQuizzes.length > 0 && (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC] dark:bg-[#2A1D21] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                Assigned by your teacher
              </p>
              <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                Personal Practice Boosts
              </h3>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {assignedBoostQuizzes.map((qz) => (
              <div
                key={qz.id}
                className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-sm text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                    {formatCleanLessonTitle(qz.title, qz.lessonCode)}
                  </p>
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] mt-0.5">
                    {qz.questions.length} questions · Unit {qz.unitNumber} · {qz.skill || 'Mixed'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleLaunchQuiz(qz)}
                  className="hq-btn-primary relative z-10 text-xs shrink-0 min-h-[44px] cursor-pointer touch-manipulation select-none"
                >
                  <Play className="w-3.5 h-3.5" />
                  Practise now
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Optional Class Leaderboard — ONLY shown when Owner turned it on, and strictly Nicknames only */}
      {activeCohort?.leaderboardEnabled && leaderboardRows.length > 0 && (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                Class Practice Board (Nicknames Only)
              </h3>
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                Optional friendly XP board for {activeCohort.name}. Real names are kept private.
              </p>
            </div>
            {onSaveNickname && (
              editingNickname ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={nicknameDraft}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder="Choose nickname"
                    maxLength={24}
                    className="hq-input text-xs py-1.5 w-36"
                  />
                  <button
                    type="button"
                    disabled={savingNick}
                    onClick={handleSaveNick}
                    className="hq-btn-primary text-xs py-1.5 px-3"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingNickname(true)}
                  className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
                >
                  {studentNickname ? `Nickname: ${studentNickname} (edit)` : 'Set nickname'}
                </button>
              )
            )}
          </div>

          <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
            {leaderboardRows.map((row, idx) => (
              <div
                key={`${row.nickname}_${idx}`}
                className={`py-2.5 flex items-center justify-between text-xs sm:text-sm ${
                  row.isMe ? 'font-semibold text-[#8A1F31] dark:text-[#E0596F]' : 'text-[#1F1A1C] dark:text-[#F4EDEF]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-5 text-xs font-mono text-[#6E6468] tabular-nums">
                    #{idx + 1}
                  </span>
                  <span>
                    {row.nickname} {row.isMe ? '(You)' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs tabular-nums">
                  <span className="text-[#6E6468]">{row.streakDays}d streak</span>
                  <span className="font-semibold">{row.xp.toLocaleString()} XP</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unit Cards (supports Unit 0 Welcome for A2 + Units 1..N for every Empower level) */}
      <div className="space-y-4">
        {displayUnitNumbers.map((unitNum) => {
          const isOpen = expandedUnit === unitNum;
          const unitSummary = unitSummaryByNumber.get(unitNum);
          const rawLessonSets = lessonSetsByUnit.get(unitNum) || [];

          // Evaluate schedule release status for each lesson practice set (updates automatically when schedule changes)
          const visibleLessonEntries = rawLessonSets
            .map((qz) => {
              const matchedLesson = qz.lessonCode ? lessonByCode.get(qz.lessonCode) : undefined;
              const release = evaluatePracticeReleaseForClass({
                quiz: qz,
                cohort: activeCohort,
                lessonDayNo: matchedLesson?.dayNo,
              });
              const qAttempts = attemptsByQuizId.get(qz.id) || [];
              const bestPct =
                qAttempts.length > 0 ? Math.max(...qAttempts.map((a) => a.scorePct)) : null;
              const waitingForTeacher = pendingSubByQuizId.has(qz.id);
              const speakingInfo = resolveSpeakingStatusForQuiz({
                quiz: qz,
                attempts: qAttempts,
                submissions: submissions.filter((s) => s.studentId === studentId),
                classId: activeCohort?.id,
                classDefaultSpeakingMode: activeCohort?.defaultSpeakingMode,
              });
              const poolQuestions = getLessonPracticeQuestionPool({
                quiz: qz,
                questionBank,
                classId: activeCohort?.id,
                classDefaultSpeakingMode: activeCohort?.defaultSpeakingMode,
              });
              const poolCount = poolQuestions.length;
              const visibleQCount =
                poolCount > 0
                  ? Math.min(LESSON_PRACTICE_ATTEMPT_SIZE, poolCount)
                  : (qz.questions || []).filter(
                      (q) =>
                        !isQuestionHiddenForStudent(
                          q,
                          qz,
                          activeCohort?.id,
                          activeCohort?.defaultSpeakingMode
                        )
                    ).length;
              return {
                qz,
                matchedLesson,
                release,
                qAttempts,
                bestPct,
                waitingForTeacher,
                speakingInfo,
                visibleQCount,
                poolCount,
              };
            })
            .filter((entry) => entry.release.isVisible);

          const unitPublishedQuizzes = quizzes.filter(
            (q) =>
              isSameLevel(q.levelId, selectedLevelId) &&
              q.unitNumber === unitNum &&
              q.published !== false &&
              q.status !== 'Draft' &&
              (q.mode || 'practice') === 'practice'
          );

          const unitTitle =
            unitTitlesByNumber[unitNum] ||
            unitSummary?.unitTitle ||
            (unitNum === 0 ? 'Welcome' : `Unit ${unitNum}`);

          const lessonsDoneCount = visibleLessonEntries.filter((e) => e.qAttempts.length > 0).length;
          const lessonAvgBest = (() => {
            const scores = visibleLessonEntries
              .map((e) => e.bestPct)
              .filter((p): p is number => p !== null);
            if (scores.length === 0) return unitSummary?.avgBestPct ?? null;
            return Math.round(scores.reduce((s, x) => s + x, 0) / scores.length);
          })();

          const hasUnitReview = Boolean(unitSummary?.hasPublishedPractice);

          return (
            <div
              key={unitNum}
              className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] overflow-hidden"
            >
              {/* Unit Card Header */}
              <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#1F1A1D]">
                <button
                  type="button"
                  onClick={() => setExpandedUnit(isOpen ? null : unitNum)}
                  className="text-left flex-1 min-w-[200px] cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                    <span className="font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                      {unitNum === 0 ? 'Unit 0 · Welcome' : `Unit ${unitNum}`}
                    </span>
                    {visibleLessonEntries.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">
                          {lessonsDoneCount}/{visibleLessonEntries.length} lessons done
                        </span>
                      </>
                    )}
                    {hasUnitReview && unitSummary && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">
                          {unitSummary.completedAreas}/{unitSummary.areas.length} review skills
                        </span>
                      </>
                    )}
                    {lessonAvgBest !== null && (
                      <>
                        <span>·</span>
                        <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                          avg best {lessonAvgBest}%
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="font-heading font-semibold text-base sm:text-lg text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                    {unitTitle}
                  </h3>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {unitSummary && hasUnitReview && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] mr-1 tabular-nums">
                      <Star className="w-3.5 h-3.5 text-[#D4A017] fill-[#FFD23F]" />
                      {unitSummary.totalStars}/{unitSummary.maxStars}
                    </span>
                  )}

                  {unitSummary && unitSummary.mistakeQuestionIds.length > 0 && unitPublishedQuizzes.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        handleLaunchMistakes(
                          unitNum,
                          `${formatLevelDisplayCode(selectedLevelId)} Unit ${unitNum}`,
                          unitSummary.mistakeQuestionIds,
                          unitPublishedQuizzes
                        )
                      }
                      className="hq-btn-secondary relative z-10 text-xs py-1.5 px-3 min-h-[44px] cursor-pointer touch-manipulation select-none"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#8A1F31]" />
                      {t('quiz.retryMistakes')} ({unitSummary.mistakeQuestionIds.length})
                    </button>
                  )}

                  {unitPublishedQuizzes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleLaunchMixedReview(unitNum, unitTitle)}
                      className="hq-btn-secondary relative z-10 text-xs py-1.5 px-3 min-h-[44px] cursor-pointer touch-manipulation select-none"
                    >
                      <Shuffle className="w-3.5 h-3.5 text-[#8A1F31]" />
                      {t('student.extraPractice')}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExpandedUnit(isOpen ? null : unitNum)}
                    className="text-xs font-medium text-[#8A1F31] hover:underline px-2 py-1 cursor-pointer"
                  >
                    {isOpen ? t('common.close') : t('common.open')}
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7]/60 dark:bg-[#161215]/40 space-y-5">
                  {/* SECTION A: Per-Lesson Automatic Practice Sets */}
                  {visibleLessonEntries.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                          Lesson Practice Sets ({visibleLessonEntries.length})
                        </p>
                        <span className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                          10 questions per attempt · auto-graded
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {visibleLessonEntries.map(
                          ({
                            qz,
                            matchedLesson,
                            release,
                            qAttempts,
                            bestPct,
                            waitingForTeacher,
                            speakingInfo,
                            visibleQCount,
                            poolCount,
                          }) => {
                            const releaseLocal =
                              release.isTeacherLocked && release.releaseDateIso
                                ? formatDeadlineInTimeZone(
                                    release.releaseDateIso.includes('T')
                                      ? release.releaseDateIso
                                      : `${release.releaseDateIso}T09:00`,
                                    userTimeZone,
                                    schoolTimeZone
                                  )?.localLabel || release.releaseDateIso
                                : null;

                            return (
                              <div
                                key={qz.id}
                                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                                  release.isOpen
                                    ? 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]'
                                    : 'border-[#EFE5E3]/80 dark:border-[#2E272B]/80 bg-[#FAF5F4]/80 dark:bg-[#181417]/70 opacity-85'
                                }`}
                              >
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-[11px] font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                                      {qz.lessonCode || qz.practiceCode || qz.id}
                                    </span>
                                    {waitingForTeacher ? (
                                      <span className="text-[11px] font-medium text-[#B7791F]">
                                        {t('quiz.waitingForTeacher')}
                                      </span>
                                    ) : bestPct !== null ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1F6A41] dark:text-[#86E2B0] tabular-nums">
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        {t('quiz.done')} · {bestPct}%
                                      </span>
                                    ) : release.isOpen ? (
                                      <span className="text-[11px] text-[#6E6468]">{t('quiz.notDone')}</span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A1F31] dark:text-[#FF8FA3]">
                                        <Lock className="w-3 h-3" />
                                        {t('practice.lockedByTeacher', 'Locked until set date')}
                                      </span>
                                    )}
                                  </div>

                                  <h4 className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug">
                                    {formatCleanLessonTitle(qz.title, qz.lessonCode)}
                                  </h4>

                                  {matchedLesson?.objective && (
                                    <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] line-clamp-2">
                                      {matchedLesson.objective}
                                    </p>
                                  )}

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                                    <span>{visibleQCount} Qs</span>
                                    {poolCount > visibleQCount && (
                                      <span className="tabular-nums">
                                        {poolCount} in pool
                                      </span>
                                    )}
                                    {qAttempts.length > 0 && (
                                      <span className="tabular-nums">
                                        {qAttempts.length}×
                                      </span>
                                    )}
                                    {release.isTeacherLocked && releaseLocal && (
                                      <span className="inline-flex items-center gap-1 text-[#8A1F31] dark:text-[#FF8FA3] font-medium">
                                        <CalendarClock className="w-3 h-3" />
                                        {t('practice.opensAtLocalTime', {
                                          date: releaseLocal,
                                          defaultValue: `Opens ${releaseLocal}`,
                                        })}
                                      </span>
                                    )}
                                  </div>

                                  {speakingInfo.hasSpeaking && (
                                    <div className="pt-0.5 flex items-center gap-1.5 text-[11px]">
                                      <Mic className="w-3 h-3 text-[#8A1F31] shrink-0" />
                                      <span className="text-[#6E6468] dark:text-[#A89CA0]">
                                        {t('student.speakingOptionalLabel')}:
                                      </span>
                                      <span
                                        className={
                                          speakingInfo.state === 'graded'
                                            ? 'font-semibold text-[#1F6A41] dark:text-[#86E2B0]'
                                            : speakingInfo.state === 'waiting_teacher'
                                              ? 'font-medium text-[#B7791F]'
                                              : 'text-[#6E6468]'
                                        }
                                      >
                                        {speakingInfo.state === 'graded'
                                          ? t('student.speakingGraded', {
                                              score: speakingInfo.score ?? 0,
                                              max: speakingInfo.maxScore ?? 20,
                                            })
                                          : speakingInfo.state === 'waiting_teacher'
                                            ? t('student.speakingWaitingTeacher')
                                            : t('student.speakingNotDone')}
                                      </span>
                                    </div>
                                  )}
                                </div>

                              <div className="pt-2 border-t border-[#EFE5E3]/70 dark:border-[#2E272B] flex items-center justify-between gap-2">
                                {release.isOpen ? (
                                  <button
                                    type="button"
                                    onClick={() => handleLaunchQuiz(qz)}
                                    className="hq-btn-primary relative z-10 text-xs py-1.5 px-3 min-h-[44px] cursor-pointer touch-manipulation select-none"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    {qAttempts.length > 0 ? t('student.tryAgain') : t('student.startPractice')}
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A1F31] dark:text-[#FF8FA3]">
                                    <Lock className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      {t('practice.teacherLockedUntilMsg', {
                                        date: releaseLocal || release.releaseDateIso || '',
                                        defaultValue: `Opens ${releaseLocal || release.releaseDateIso}`,
                                      })}
                                    </span>
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* SECTION B: 7-Skill Unit Review Bank (e.g., B2 500-question bank) */}
                  {hasUnitReview && unitSummary && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                        Unit {unitNum} Review Bank (By Skill)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                        {unitSummary.areas.map((area) => {
                          const isTeacherMarkedSkill =
                            area.skill === 'Writing' || area.skill === 'Speaking';

                          return (
                            <div
                              key={`${unitNum}_${area.skill}`}
                              className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-3.5 flex flex-col justify-between gap-3"
                            >
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                    <span className="text-[#8A1F31] dark:text-[#E0596F]">
                                      {SKILL_ICON_MAP[area.skill] || <BookOpen className="w-3.5 h-3.5" />}
                                    </span>
                                    {area.skill}
                                  </span>
                                  <div className="flex items-center gap-0.5" aria-label={`${area.stars} out of 3 stars`}>
                                    {[1, 2, 3].map((s) => (
                                      <Star
                                        key={s}
                                        className={`w-3.5 h-3.5 ${
                                          s <= area.stars
                                            ? 'text-[#D4A017] fill-[#FFD23F]'
                                            : 'text-[#DFD5D3] dark:text-[#3A3135]'
                                        }`}
                                      />
                                    ))}
                                  </div>
                                </div>

                                <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                                  {area.waitingForTeacher ? (
                                    <span className="text-[#B7791F] dark:text-[#F6D58E] font-medium">
                                      Waiting for Teacher Hein
                                    </span>
                                  ) : area.quiz ? (
                                    area.bestPct !== null ? (
                                      <span>
                                        {area.doneCount}/{area.questionCount || area.doneCount} done · best{' '}
                                        <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                                          {area.bestPct}%
                                        </strong>
                                      </span>
                                    ) : (
                                      <span>
                                        {area.questionCount}{' '}
                                        {isTeacherMarkedSkill
                                          ? area.questionCount === 1
                                            ? 'task'
                                            : 'tasks'
                                          : 'questions'}{' '}
                                        · Ready
                                      </span>
                                    )
                                  ) : (
                                    <span>Coming soon</span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#EFE5E3]/70 dark:border-[#2E272B]">
                                {area.quiz ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleLaunchQuiz(area.quiz!)}
                                      className="relative z-10 inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 -ml-2 rounded-lg text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] hover:bg-[#FFF2EC] dark:hover:bg-[#2C1A1F] cursor-pointer touch-manipulation select-none"
                                    >
                                      {area.attemptCount > 0 ? (
                                        <>
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          {t('student.tryAgain')}
                                        </>
                                      ) : (
                                        <>
                                          <Play className="w-3.5 h-3.5" />
                                          {t('student.startPractice')}
                                        </>
                                      )}
                                    </button>
                                    {area.mistakeQuestionIds.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleLaunchMistakes(
                                            unitNum,
                                            area.quiz!.title,
                                            area.mistakeQuestionIds,
                                            [area.quiz!]
                                          )
                                        }
                                        className="text-[11px] font-medium text-[#6E6468] hover:text-[#8A1F31] cursor-pointer"
                                      >
                                        {area.mistakeQuestionIds.length} missed
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-[11px] text-[#9A8E92]">Not published yet</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {visibleLessonEntries.length === 0 && !hasUnitReview && (
                    <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] py-2">
                      Teacher Hein is preparing the practice sets for Unit {unitNum}. They will appear here once published.
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
