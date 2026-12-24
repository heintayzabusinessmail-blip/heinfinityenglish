import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Send,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ClassCohort,
  Level,
  QuestionBankItem,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizAttempt,
  SpeakingMode,
  StudentMasteryDoc,
  Submission,
  UnitProgress,
  UserProfile,
} from '../types/hq';
import {
  buildTagPracticeQuiz,
  computePerQuizReport,
  computeQuestionAnalysisAcrossQuizzes,
  computeStudentMasteryDoc,
  downloadCsvFile,
  getVisiblePracticeSkills,
  subtractDaysIso,
  toMyanmarDateIso,
} from '../utils/practiceHub';
import { getMyanmarTodayIso } from '../utils/myanmar';
import {
  formatLevelDisplayCode,
  getEffectiveSpeakingMode,
  isSameLevel,
  isSpeakingQuestion,
  resolveSpeakingStatusForQuiz,
} from '../utils/quizEngine';
import { StudentPracticeLevelsCard } from './StudentPracticeLevelsCard';
import { buildUnifiedMarkingItems, MarkingDraftRecord } from '../utils/markingQueue';

interface StaffResultsWorkspaceProps {
  role: 'owner' | 'admin' | 'teacher';
  actor: { uid: string; email: string; role: string; displayName: string };
  levels: Level[];
  classes: ClassCohort[];
  students: UserProfile[];
  quizzes: Quiz[];
  questionBank: QuestionBankItem[];
  attempts: QuizAttempt[];
  unitProgress: UnitProgress[];
  submissions: Submission[];
  masteryDocs: StudentMasteryDoc[];
  allUsers?: UserProfile[];
  markingDrafts?: Record<string, MarkingDraftRecord>;
  onAssignWeakTagPractice: (params: {
    tag: string;
    levelId: string;
    unitNumber: number;
    skill: QuestionSkill;
    questions: Quiz['questions'];
    classId?: string;
    studentIds?: string[];
    targetLabel: string;
  }) => Promise<void>;
  onUpdateQuizReleaseMode?: (
    quiz: Quiz,
    classId: string,
    mode: 'open_now' | 'follow_schedule' | 'hidden'
  ) => Promise<void>;
  onUpdateQuizSpeakingMode?: (
    quiz: Quiz,
    classId: string,
    mode: SpeakingMode
  ) => Promise<void>;
  onOpenMarkingQueue?: () => void;
  onSaveStudentNote?: (studentId: string, note: string) => Promise<void>;
  onDeletePart7DemoData?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

type ResultsTab = 'overview' | 'lesson_practice' | 'per_quiz' | 'question_analysis' | 'student_profile';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

function heatTone(pct: number | null): string {
  if (pct === null) return 'bg-[#FAF5F4] dark:bg-[#1A1518] text-[#9A8E92] border-[#EFE5E3] dark:border-[#2E272B]';
  if (pct >= 80) return 'bg-[#E8F5EE] dark:bg-[#2E8B57]/20 text-[#1F6A41] dark:text-[#86E2B0] border-[#2E8B57]/25';
  if (pct >= 60) return 'bg-[#FFF6E0] dark:bg-[#B7791F]/20 text-[#8A5A12] dark:text-[#F6D58E] border-[#B7791F]/25';
  return 'bg-[#FCEBEA] dark:bg-[#C4342D]/20 text-[#9E1F19] dark:text-[#F7A39E] border-[#C4342D]/25';
}

export const StaffResultsWorkspace: React.FC<StaffResultsWorkspaceProps> = ({
  role,
  actor,
  levels,
  classes,
  students,
  quizzes,
  questionBank,
  attempts,
  unitProgress,
  submissions,
  masteryDocs,
  allUsers,
  markingDrafts = {},
  onAssignWeakTagPractice,
  onUpdateQuizReleaseMode,
  onUpdateQuizSpeakingMode,
  onOpenMarkingQueue,
  onSaveStudentNote,
  onDeletePart7DemoData,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<ResultsTab>('overview');
  const [filterLevel, setFilterLevel] = useState<string>(role === 'owner' || role === 'admin' ? 'ALL' : 'B2');
  const [filterClass, setFilterClass] = useState<string>('ALL');
  const [savingReleaseId, setSavingReleaseId] = useState<string | null>(null);
  const [savingSpeakingId, setSavingSpeakingId] = useState<string | null>(null);
  const [filterUnit, setFilterUnit] = useState<string>('ALL');
  const [filterSkill, setFilterSkill] = useState<string>('ALL');
  const [filterDateRange, setFilterDateRange] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [selectedQuizId, setSelectedQuizId] = useState<string>('');
  const [expandedStudentInQuiz, setExpandedStudentInQuiz] = useState<string | null>(null);
  const [onlyFaultyQuestions, setOnlyFaultyQuestions] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [assigningTag, setAssigningTag] = useState<string | null>(null);
  const [deletingDemo, setDeletingDemo] = useState(false);

  const todayIso = getMyanmarTodayIso();
  const sevenDaysAgo = subtractDaysIso(todayIso, 6);

  const hasPart7DemoData = useMemo(
    () =>
      attempts.some((a) => a.isDemoPart7 || a.id.startsWith('demo_p7_')) ||
      masteryDocs.some((m) => m.isDemoPart7) ||
      submissions.some((s) => s.isDemoPart7 || s.id.startsWith('demo_p7_')),
    [attempts, masteryDocs, submissions]
  );

  // Scoped students based on class filter
  const scopedStudents = useMemo(() => {
    if (filterClass === 'ALL') return students;
    const cohort = classes.find((c) => c.id === filterClass);
    if (!cohort) return students;
    const set = new Set(cohort.studentIds || []);
    return students.filter((s) => set.has(s.uid));
  }, [students, classes, filterClass]);

  const scopedStudentSet = useMemo(
    () => new Set(scopedStudents.map((s) => s.uid)),
    [scopedStudents]
  );

  const dateCutoff = useMemo(() => {
    if (filterDateRange === '7d') return subtractDaysIso(todayIso, 6);
    if (filterDateRange === '30d') return subtractDaysIso(todayIso, 29);
    if (filterDateRange === '90d') return subtractDaysIso(todayIso, 89);
    return '';
  }, [filterDateRange, todayIso]);

  const filteredQuizzes = useMemo(() => {
    return quizzes.filter((q) => {
      if (filterLevel !== 'ALL' && !isSameLevel(q.levelId, filterLevel)) return false;
      if (filterUnit !== 'ALL' && String(q.unitNumber) !== filterUnit) return false;
      if (filterSkill !== 'ALL' && (q.skill || 'Mixed') !== filterSkill) return false;
      return true;
    });
  }, [quizzes, filterLevel, filterUnit, filterSkill]);

  const filteredAttempts = useMemo(() => {
    return attempts.filter((a) => {
      if (filterLevel !== 'ALL' && !isSameLevel(a.levelId, filterLevel)) return false;
      if (filterClass !== 'ALL' && a.classId !== filterClass && !scopedStudentSet.has(a.studentId)) {
        return false;
      }
      if (filterUnit !== 'ALL' && String(a.unitNumber || 0) !== filterUnit) return false;
      if (filterSkill !== 'ALL' && (a.skill || 'Mixed') !== filterSkill) return false;
      if (dateCutoff) {
        const dIso = toMyanmarDateIso(a.submittedAt);
        if (!dIso || dIso < dateCutoff) return false;
      }
      return true;
    });
  }, [attempts, filterLevel, filterClass, filterUnit, filterSkill, dateCutoff, scopedStudentSet]);

  const pendingMarkingCount = useMemo(() => {
    const items = buildUnifiedMarkingItems({
      submissions,
      quizAttempts: attempts,
      classes,
      users: allUsers || students,
      drafts: markingDrafts,
      includeTestWork: false,
      extraStaffUids: actor.uid ? [actor.uid] : [],
    }).filter((item) => item.displayStatus === 'to_mark');
    if (filterClass === 'ALL') return items.length;
    return items.filter(
      (item) => item.classId === filterClass || scopedStudentSet.has(item.studentId)
    ).length;
  }, [submissions, attempts, classes, allUsers, students, markingDrafts, actor.uid, filterClass, scopedStudentSet]);

  // All-Levels Summary (A1, A2, B1, B1+, B2, C1) for Admin/Owner dashboard
  const allLevelsSummary = useMemo(() => {
    const orderedLevels = [...levels].sort((a, b) => a.order - b.order);
    return orderedLevels.map((lvl) => {
      const lvlClasses = classes.filter((c) => isSameLevel(c.levelId, lvl.id));
      const lvlStudentIds = new Set<string>();
      lvlClasses.forEach((c) => (c.studentIds || []).forEach((sid) => lvlStudentIds.add(sid)));
      const lvlStudents = students.filter((s) => lvlStudentIds.has(s.uid));
      const lvlLessonQuizzes = quizzes.filter(
        (q) =>
          q.published &&
          isSameLevel(q.levelId, lvl.id) &&
          (q.practiceKind === 'lesson_practice' || Boolean(q.lessonCode))
      );
      const lvlAttempts = attempts.filter((a) => isSameLevel(a.levelId, lvl.id));

      const stuStats = lvlStudents.map((stu) => {
        const sa = lvlAttempts.filter((a) => a.studentId === stu.uid);
        const avg = sa.length > 0 ? Math.round(sa.reduce((s, a) => s + a.scorePct, 0) / sa.length) : null;
        return { student: stu, attempts: sa.length, avg };
      });
      const activeStus = stuStats.filter((s) => s.attempts > 0);
      const completionRatePct =
        lvlStudents.length > 0 ? Math.round((activeStus.length / lvlStudents.length) * 100) : 0;
      const avgScorePct =
        lvlAttempts.length > 0
          ? Math.round(lvlAttempts.reduce((s, a) => s + a.scorePct, 0) / lvlAttempts.length)
          : null;

      const sortedByAvg = [...activeStus].sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
      const topStudent = sortedByAvg[0] || null;
      const strugglingStudent =
        [...activeStus].filter((s) => (s.avg ?? 100) < 70).sort((a, b) => (a.avg ?? 0) - (b.avg ?? 0))[0] ||
        null;

      return {
        level: lvl,
        studentCount: lvlStudents.length,
        lessonSetCount: lvlLessonQuizzes.length,
        attemptsCount: lvlAttempts.length,
        completionRatePct,
        avgScorePct,
        topStudent,
        strugglingStudent,
      };
    });
  }, [levels, classes, students, quizzes, attempts]);

  // Per-class Lesson Practice overview (avg %, not-yet-done students, teacher release override)
  const targetCohortForRelease = useMemo(() => {
    if (filterClass !== 'ALL') return classes.find((c) => c.id === filterClass) || null;
    if (filterLevel !== 'ALL') return classes.find((c) => isSameLevel(c.levelId, filterLevel)) || null;
    return classes[0] || null;
  }, [classes, filterClass, filterLevel]);

  const lessonPracticeRows = useMemo(() => {
    const lessonQuizzes = filteredQuizzes
      .filter((q) => q.practiceKind === 'lesson_practice' || Boolean(q.lessonCode))
      .sort((a, b) => (a.lessonCode || a.id).localeCompare(b.lessonCode || b.id));

    return lessonQuizzes.map((qz) => {
      const qAttempts = filteredAttempts.filter((a) => a.quizId === qz.id);
      const doneStudentIds = new Set(qAttempts.map((a) => a.studentId));
      const cohortStudents = targetCohortForRelease
        ? students.filter((s) => (targetCohortForRelease.studentIds || []).includes(s.uid))
        : scopedStudents;
      const notDoneStudents = cohortStudents.filter((s) => !doneStudentIds.has(s.uid));
      const avgPct =
        qAttempts.length > 0
          ? Math.round(qAttempts.reduce((sum, a) => sum + a.scorePct, 0) / qAttempts.length)
          : null;
      const releaseMode: 'open_now' | 'follow_schedule' | 'hidden' =
        (targetCohortForRelease?.id && qz.releaseModeByClass?.[targetCohortForRelease.id]) ||
        'follow_schedule';
      const hasSpeakingQuestion = (qz.questions || []).some((q) => isSpeakingQuestion(q));
      const speakingMode = getEffectiveSpeakingMode(qz, targetCohortForRelease?.id);
      const cohortStudentIdSet = new Set(cohortStudents.map((s) => s.uid));
      const speakingDoneStudentIds = new Set<string>();
      for (const a of qAttempts) {
        if (cohortStudents.length > 0 && !cohortStudentIdSet.has(a.studentId)) continue;
        if (
          a.optionalSpeakingStatus === 'waiting_teacher' ||
          a.optionalSpeakingStatus === 'graded' ||
          (a.answers || []).some(
            (ans) =>
              Boolean(ans.questionType) &&
              isSpeakingQuestion({ type: ans.questionType as QuestionType }) &&
              !ans.skipped &&
              Boolean(ans.userAnswer && ans.userAnswer !== '(Skipped)')
          )
        ) {
          speakingDoneStudentIds.add(a.studentId);
        }
      }
      for (const sub of submissions) {
        if (sub.assessmentType !== 'Speaking') continue;
        if (cohortStudents.length > 0 && !cohortStudentIdSet.has(sub.studentId)) continue;
        if (
          sub.quizId === qz.id ||
          (qz.lessonCode && sub.lessonCode === qz.lessonCode)
        ) {
          speakingDoneStudentIds.add(sub.studentId);
        }
      }
      return {
        quiz: qz,
        attemptsCount: qAttempts.length,
        doneCount: doneStudentIds.size,
        totalStudents: cohortStudents.length,
        notDoneStudents,
        avgPct,
        releaseMode,
        hasSpeakingQuestion,
        speakingMode,
        optionalSpeakingCount: speakingDoneStudentIds.size,
      };
    });
  }, [filteredQuizzes, filteredAttempts, submissions, targetCohortForRelease, students, scopedStudents]);

  const visibleSkills = useMemo(
    () => getVisiblePracticeSkills(filterLevel === 'ALL' ? 'B2' : filterLevel, quizzes),
    [filterLevel, quizzes]
  );

  const unitCount = useMemo(() => {
    const lvl = levels.find((l) => isSameLevel(l.id, filterLevel));
    return lvl?.unitCount || 10;
  }, [levels, filterLevel]);

  // Class Overview Heat-map (Unit × Skill average)
  const heatmapData = useMemo(() => {
    const buckets: Record<string, { sum: number; count: number }> = {};
    for (const a of filteredAttempts) {
      const u = a.unitNumber || 1;
      const sk = a.skill || 'Grammar';
      const key = `${u}_${sk}`;
      if (!buckets[key]) buckets[key] = { sum: 0, count: 0 };
      buckets[key].sum += a.scorePct;
      buckets[key].count += 1;
    }
    return buckets;
  }, [filteredAttempts]);

  // Inactive this week & At-risk students
  const { inactiveThisWeek, atRiskStudents, completionPct } = useMemo(() => {
    const inactive: UserProfile[] = [];
    const atRisk: { student: UserProfile; avgPct: number; attempts: number; weakTag?: string }[] = [];
    let completedAny = 0;

    for (const stu of scopedStudents) {
      const stuAttempts = filteredAttempts.filter((a) => a.studentId === stu.uid);
      const anyThisWeek = attempts.some(
        (a) => a.studentId === stu.uid && toMyanmarDateIso(a.submittedAt) >= sevenDaysAgo
      );
      if (!anyThisWeek) inactive.push(stu);
      if (stuAttempts.length > 0) {
        completedAny += 1;
        const avg = Math.round(
          stuAttempts.reduce((s, a) => s + a.scorePct, 0) / stuAttempts.length
        );
        if (avg < 65) {
          const mast = computeStudentMasteryDoc({
            studentId: stu.uid,
            studentName: stu.displayName,
            levelId: filterLevel === 'ALL' ? 'B2' : filterLevel,
            teacherIds: [],
            attempts: stuAttempts,
            unitProgress,
            quizzes,
          });
          const weakest = Object.entries(mast.byTag).sort((a, b) => a[1].pct - b[1].pct)[0];
          atRisk.push({
            student: stu,
            avgPct: avg,
            attempts: stuAttempts.length,
            weakTag: weakest?.[0],
          });
        }
      }
    }

    const compPct =
      scopedStudents.length > 0 ? Math.round((completedAny / scopedStudents.length) * 100) : 0;

    return {
      inactiveThisWeek: inactive,
      atRiskStudents: atRisk.sort((a, b) => a.avgPct - b.avgPct),
      completionPct: compPct,
    };
  }, [scopedStudents, filteredAttempts, attempts, sevenDaysAgo, filterLevel, unitProgress, quizzes]);

  // Per-Quiz Report
  const activeQuizForReport = useMemo(() => {
    const found = filteredQuizzes.find((q) => q.id === selectedQuizId);
    if (found) return found;
    // Prefer a quiz that actually has attempts
    const withAttempts = filteredQuizzes.find((q) =>
      filteredAttempts.some((a) => a.quizId === q.id)
    );
    return withAttempts || filteredQuizzes[0] || null;
  }, [filteredQuizzes, selectedQuizId, filteredAttempts]);

  const perQuizReport = useMemo(() => {
    if (!activeQuizForReport) return null;
    return computePerQuizReport(activeQuizForReport, filteredAttempts, questionBank);
  }, [activeQuizForReport, filteredAttempts, questionBank]);

  // Question Analysis across filtered quizzes (< 30% = possibly faulty)
  const questionAnalysisRows = useMemo(() => {
    const rows = computeQuestionAnalysisAcrossQuizzes(
      filteredQuizzes,
      filteredAttempts,
      questionBank
    );
    return onlyFaultyQuestions ? rows.filter((r) => r.possiblyFaulty) : rows;
  }, [filteredQuizzes, filteredAttempts, questionBank, onlyFaultyQuestions]);

  const faultyCount = useMemo(
    () =>
      computeQuestionAnalysisAcrossQuizzes(
        filteredQuizzes,
        filteredAttempts,
        questionBank
      ).filter((r) => r.possiblyFaulty).length,
    [filteredQuizzes, filteredAttempts, questionBank]
  );

  // Per-Student Profile
  const activeStudent = useMemo(() => {
    const found = scopedStudents.find((s) => s.uid === selectedStudentId);
    return found || scopedStudents[0] || null;
  }, [scopedStudents, selectedStudentId]);

  const studentProfileData = useMemo(() => {
    if (!activeStudent) return null;
    const stuAttempts = attempts
      .filter((a) => a.studentId === activeStudent.uid)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    const stuSubs = submissions
      .filter((s) => s.studentId === activeStudent.uid)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    const mastery = computeStudentMasteryDoc({
      studentId: activeStudent.uid,
      studentName: activeStudent.displayName,
      levelId: filterLevel === 'ALL' ? 'B2' : filterLevel,
      teacherIds: [],
      attempts: stuAttempts,
      unitProgress,
      quizzes,
      submissions: stuSubs,
    });
    const weakTags = Object.entries(mastery.byTag)
      .map(([tag, s]) => ({ tag, pct: s.pct, attempts: s.attempts }))
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 6);
    const hasSubmittedSpeaking =
      stuSubs.some((s) => s.assessmentType === 'Speaking') ||
      stuAttempts.some(
        (a) =>
          a.optionalSpeakingStatus === 'waiting_teacher' ||
          a.optionalSpeakingStatus === 'graded'
      ) ||
      Boolean(mastery.bySkill['Speaking']?.attempts);
    const studentCohortId =
      classes.find((c) => (c.studentIds || []).includes(activeStudent.uid))?.id;
    return { stuAttempts, stuSubs, mastery, weakTags, hasSubmittedSpeaking, studentCohortId };
  }, [activeStudent, attempts, submissions, filterLevel, unitProgress, quizzes, classes]);

  const handleAssignTag = async (tag: string, targetStudent?: UserProfile) => {
    const lvl = filterLevel === 'ALL' ? 'B2' : filterLevel;
    const built = buildTagPracticeQuiz({
      levelId: lvl,
      tag,
      quizzes,
      questionBank,
      maxQuestions: 8,
    });
    if (!built || built.questions.length === 0) {
      onNotify?.(`No bank questions found with tag "${tag}" yet.`);
      return;
    }
    setAssigningTag(tag);
    try {
      const targetCohort = classes.find((c) => c.id === filterClass);
      const studentIds = targetStudent
        ? [targetStudent.uid]
        : targetCohort
          ? targetCohort.studentIds
          : scopedStudents.map((s) => s.uid);
      const targetLabel = targetStudent
        ? targetStudent.displayName
        : targetCohort
          ? targetCohort.name
          : `${lvl} Group`;

      await onAssignWeakTagPractice({
        tag,
        levelId: lvl,
        unitNumber: built.unitNumber,
        skill: built.skill || 'Grammar',
        questions: built.questions,
        classId: targetCohort?.id,
        studentIds,
        targetLabel,
      });
      onNotify?.(`Assigned "${tag}" practice quiz (${built.questions.length} Qs) to ${targetLabel}.`);
    } finally {
      setAssigningTag(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Student',
      'Level',
      'Unit',
      'Skill',
      'Quiz',
      'Attempt #',
      'Score',
      'Max Score',
      'Score %',
      'Time (sec)',
      'Status',
    ];
    const rows = filteredAttempts.map((a) => [
      a.submittedAt.slice(0, 10),
      a.studentName,
      a.levelId,
      a.unitNumber || 1,
      a.skill || 'Mixed',
      a.quizTitle,
      a.attemptNo || 1,
      a.score,
      a.maxScore,
      a.scorePct,
      a.timeTakenSeconds,
      a.status || 'Graded',
    ]);
    downloadCsvFile(`heinfinity_results_${filterLevel}_${todayIso}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5">
      {/* Header + Filters + Export CSV */}
      <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              {role === 'teacher' ? 'Teacher Results' : 'Owner & School Results'}
            </p>
            <h2 className="font-heading text-xl sm:text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Practice Analytics &amp; Question Insights
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {role === 'owner' && hasPart7DemoData && onDeletePart7DemoData && (
              <button
                type="button"
                disabled={deletingDemo}
                onClick={async () => {
                  setDeletingDemo(true);
                  try {
                    await onDeletePart7DemoData();
                  } finally {
                    setDeletingDemo(false);
                  }
                }}
                className="hq-btn-secondary text-xs text-[#9E1F19] border-[#C4342D]/30 hover:bg-[#FCEBEA]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deletingDemo ? 'Deleting demo data…' : 'Delete Part 7 demo data'}
              </button>
            )}
            <button type="button" onClick={handleExportCsv} className="hq-btn-secondary text-xs">
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Filter Row: Level, Class, Unit, Skill, Date Range */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <select
            value={filterLevel}
            onChange={(e) => setFilterLevel(e.target.value)}
            aria-label="Filter by level"
            className="hq-input text-xs py-2"
          >
            <option value="ALL">All levels</option>
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <select
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            aria-label="Filter by class"
            className="hq-input text-xs py-2"
          >
            <option value="ALL">All classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filterUnit}
            onChange={(e) => setFilterUnit(e.target.value)}
            aria-label="Filter by unit"
            className="hq-input text-xs py-2"
          >
            <option value="ALL">All units</option>
            {Array.from({ length: unitCount }, (_, i) => i + 1).map((u) => (
              <option key={u} value={String(u)}>
                Unit {u}
              </option>
            ))}
          </select>

          <select
            value={filterSkill}
            onChange={(e) => setFilterSkill(e.target.value)}
            aria-label="Filter by skill"
            className="hq-input text-xs py-2"
          >
            <option value="ALL">All skills</option>
            {visibleSkills.map((sk) => (
              <option key={sk} value={sk}>
                {sk}
              </option>
            ))}
          </select>

          <select
            value={filterDateRange}
            onChange={(e) => setFilterDateRange(e.target.value as typeof filterDateRange)}
            aria-label="Filter by date range"
            className="hq-input text-xs py-2"
          >
            <option value="all">All time</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
          </select>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-t border-[#EFE5E3] dark:border-[#2E272B] pt-3">
          {(
            [
              { id: 'overview', label: role === 'teacher' ? 'Class Overview' : 'School & Level Overview' },
              {
                id: 'lesson_practice',
                label: `Lesson Practice & Release (${lessonPracticeRows.length})`,
              },
              { id: 'per_quiz', label: 'Per-Quiz Report' },
              {
                id: 'question_analysis',
                label: `Question Analysis${faultyCount > 0 ? ` (${faultyCount} flagged)` : ''}`,
              },
              { id: 'student_profile', label: 'Per-Student Profile' },
            ] as { id: ResultsTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[#8A1F31] text-white'
                  : 'bg-[#FAF5F4] dark:bg-white/5 text-[#6E6468] dark:text-[#CFC3C7] hover:bg-[#FFF2EC]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: CLASS / SCHOOL OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Quick KPI Strip (includes Marking Queue count) */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
              <p className="text-xs text-[#6E6468]">Completion Rate</p>
              <p className="font-heading text-2xl font-bold mt-1 tabular-nums">{completionPct}%</p>
            </div>
            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
              <p className="text-xs text-[#6E6468]">Filtered Attempts</p>
              <p className="font-heading text-2xl font-bold mt-1 tabular-nums">
                {filteredAttempts.length}
              </p>
            </div>
            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
              <p className="text-xs text-[#6E6468]">Not Practised This Week</p>
              <p className="font-heading text-2xl font-bold mt-1 tabular-nums text-[#B7791F]">
                {inactiveThisWeek.length}
              </p>
            </div>
            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4">
              <p className="text-xs text-[#6E6468]">At-Risk Students (&lt;65%)</p>
              <p className="font-heading text-2xl font-bold mt-1 tabular-nums text-[#9E1F19]">
                {atRiskStudents.length}
              </p>
            </div>
            <div
              onClick={onOpenMarkingQueue}
              className={`rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 ${
                onOpenMarkingQueue ? 'cursor-pointer hover:border-[#8A1F31]' : ''
              }`}
            >
              <p className="text-xs text-[#6E6468]">To mark</p>
              <p className="font-heading text-2xl font-bold mt-1 tabular-nums text-[#8A1F31]">
                {pendingMarkingCount}
              </p>
            </div>
          </div>

          {/* All 6 Levels Summary (A1, A2, B1, B1+, B2, C1) — Admin & Owner Dashboard */}
          {(role === 'owner' || role === 'admin') && allLevelsSummary.length > 0 && (
            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                    All Empower Levels Summary (A1 – C1)
                  </h3>
                  <p className="text-xs text-[#6E6468]">
                    Completion rate, average score, top performer, and students needing support across every level.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const headers = [
                      'Level',
                      'Enrolled Students',
                      'Lesson Practice Sets',
                      'Attempts',
                      'Completion Rate %',
                      'Average Score %',
                      'Top Student',
                      'Struggling Student',
                    ];
                    const rows = allLevelsSummary.map((r) => [
                      formatLevelDisplayCode(r.level.id),
                      r.studentCount,
                      r.lessonSetCount,
                      r.attemptsCount,
                      r.completionRatePct,
                      r.avgScorePct ?? '',
                      r.topStudent ? `${r.topStudent.student.displayName} (${r.topStudent.avg}%)` : '',
                      r.strugglingStudent
                        ? `${r.strugglingStudent.student.displayName} (${r.strugglingStudent.avg}%)`
                        : '',
                    ]);
                    downloadCsvFile(`heinfinity_all_levels_summary_${todayIso}.csv`, headers, rows);
                  }}
                  className="hq-btn-secondary text-xs py-1.5 px-3"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export All-Levels CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#EFE5E3] dark:border-[#2E272B] text-left text-[#6E6468]">
                      <th className="py-2 pr-3 font-medium">Level</th>
                      <th className="py-2 pr-3 font-medium">Students</th>
                      <th className="py-2 pr-3 font-medium">Lesson Sets</th>
                      <th className="py-2 pr-3 font-medium">Completion</th>
                      <th className="py-2 pr-3 font-medium">Avg Score</th>
                      <th className="py-2 pr-3 font-medium">Top Student</th>
                      <th className="py-2 font-medium">Needs Support</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE5E3]/70 dark:divide-[#2E272B]">
                    {allLevelsSummary.map((row) => (
                      <tr key={row.level.id}>
                        <td className="py-2.5 pr-3 font-semibold text-[#8A1F31] dark:text-[#E0596F] whitespace-nowrap">
                          {row.level.code} · {row.level.name}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{row.studentCount}</td>
                        <td className="py-2.5 pr-3 tabular-nums">{row.lessonSetCount}</td>
                        <td className="py-2.5 pr-3 font-semibold tabular-nums">{row.completionRatePct}%</td>
                        <td className="py-2.5 pr-3 font-semibold tabular-nums">
                          {row.avgScorePct !== null ? `${row.avgScorePct}%` : '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-[#1F6A41] dark:text-[#86E2B0]">
                          {row.topStudent
                            ? `${row.topStudent.student.displayName} (${row.topStudent.avg}%)`
                            : '—'}
                        </td>
                        <td className="py-2.5 text-[#9E1F19] dark:text-[#F7A39E]">
                          {row.strugglingStudent
                            ? `${row.strugglingStudent.student.displayName} (${row.strugglingStudent.avg}%)`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Class Heat-map (Unit × Skill) */}
          <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
            <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#8A1F31]" />
              Class Average Heat-map (Unit × Skill)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-separate border-spacing-1.5 min-w-[640px]">
                <thead>
                  <tr className="text-left text-[#6E6468]">
                    <th className="py-1 px-2 font-medium">Unit</th>
                    {visibleSkills.map((sk) => (
                      <th key={sk} className="py-1 px-2 font-medium text-center">
                        {sk}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: unitCount }, (_, i) => i + 1).map((u) => (
                    <tr key={u}>
                      <td className="py-1.5 px-2 font-medium whitespace-nowrap">Unit {u}</td>
                      {visibleSkills.map((sk) => {
                        const cell = heatmapData[`${u}_${sk}`];
                        const avg = cell && cell.count > 0 ? Math.round(cell.sum / cell.count) : null;
                        return (
                          <td key={sk} className="p-0">
                            <div
                              className={`py-2 px-1.5 rounded-lg border text-center font-medium tabular-nums ${heatTone(
                                avg
                              )}`}
                              title={cell ? `${cell.count} attempt(s)` : 'No attempts yet'}
                            >
                              {avg !== null ? `${avg}%` : '—'}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Two Lists: Not Practised This Week + At-Risk Students */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
              <h3 className="font-heading font-semibold text-base flex items-center gap-2">
                <Users className="w-4 h-4 text-[#B7791F]" />
                Haven&apos;t Practised This Week ({inactiveThisWeek.length})
              </h3>
              {inactiveThisWeek.length === 0 ? (
                <p className="text-xs text-[#2E8B57]">Every student in scope practised this week.</p>
              ) : (
                <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                  {inactiveThisWeek.slice(0, 12).map((stu) => (
                    <div key={stu.uid} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {stu.displayName}
                        </p>
                        <p className="text-[#6E6468]">{stu.phoneTelegram || stu.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(stu.uid);
                          setActiveTab('student_profile');
                        }}
                        className="text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
                      >
                        View profile
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
              <h3 className="font-heading font-semibold text-base flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#C4342D]" />
                At-Risk List ({atRiskStudents.length})
              </h3>
              {atRiskStudents.length === 0 ? (
                <p className="text-xs text-[#2E8B57]">No students currently below 65% average.</p>
              ) : (
                <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                  {atRiskStudents.map((row) => (
                    <div key={row.student.uid} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {row.student.displayName}{' '}
                          <span className="text-[#9E1F19] font-semibold tabular-nums">
                            ({row.avgPct}%)
                          </span>
                        </p>
                        <p className="text-[#6E6468]">
                          {row.attempts} attempts
                          {row.weakTag ? ` · Weakest: ${row.weakTag}` : ''}
                        </p>
                      </div>
                      {row.weakTag && (
                        <button
                          type="button"
                          disabled={assigningTag === row.weakTag}
                          onClick={() => void handleAssignTag(row.weakTag!, row.student)}
                          className="hq-btn-secondary text-[11px] py-1 px-2.5 shrink-0"
                        >
                          <Send className="w-3 h-3 text-[#8A1F31]" />
                          Assign practice
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1B: PER-CLASS LESSON PRACTICE & TEACHER RELEASE OVERRIDES */}
      {activeTab === 'lesson_practice' && (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                Per-Lesson Practice Results &amp; Release Control
              </h3>
              <p className="text-xs text-[#6E6468]">
                Average % per lesson, students who haven&apos;t completed practice yet, and instant release overrides
                {targetCohortForRelease ? ` for ${targetCohortForRelease.name}` : ''}.
              </p>
            </div>
            <span className="text-xs text-[#6E6468] tabular-nums">
              {lessonPracticeRows.length} lesson sets shown
            </span>
          </div>

          {lessonPracticeRows.length === 0 ? (
            <p className="text-xs text-[#6E6468] py-4">
              No lesson practice sets match the selected Level/Unit filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#EFE5E3] dark:border-[#2E272B] text-left text-[#6E6468]">
                    <th className="py-2 pr-3 font-medium">Lesson Code &amp; Title</th>
                    <th className="py-2 pr-3 font-medium">Unit</th>
                    <th className="py-2 pr-3 font-medium">Avg %</th>
                    <th className="py-2 pr-3 font-medium">Done</th>
                    <th className="py-2 pr-3 font-medium">Optional Speaking</th>
                    <th className="py-2 pr-3 font-medium">Not Done Yet</th>
                    {onUpdateQuizSpeakingMode && targetCohortForRelease && (
                      <th className="py-2 pr-3 font-medium">Speaking ({targetCohortForRelease.levelId})</th>
                    )}
                    {onUpdateQuizReleaseMode && targetCohortForRelease && (
                      <th className="py-2 font-medium">Release ({targetCohortForRelease.levelId})</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE5E3]/70 dark:divide-[#2E272B]">
                  {lessonPracticeRows.slice(0, 80).map((row) => (
                    <tr key={row.quiz.id}>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono text-[11px] font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                          {row.quiz.lessonCode || row.quiz.id}
                        </span>
                        <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                          {row.quiz.title}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums text-[#6E6468]">
                        {formatLevelDisplayCode(row.quiz.levelId)} · U{row.quiz.unitNumber}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold tabular-nums">
                        {row.avgPct !== null ? `${row.avgPct}%` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                        {row.doneCount}/{row.totalStudents}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                        {!row.hasSpeakingQuestion ? (
                          <span className="text-[#6E6468]">—</span>
                        ) : row.speakingMode === 'hidden' ? (
                          <span className="text-[#6E6468]">Hidden</span>
                        ) : (
                          <span
                            className={
                              row.optionalSpeakingCount > 0
                                ? 'font-medium text-[#8A1F31] dark:text-[#FF9EB0]'
                                : 'text-[#6E6468]'
                            }
                          >
                            {row.optionalSpeakingCount}/{row.totalStudents} did speaking
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[#6E6468] max-w-xs">
                        {row.notDoneStudents.length === 0 ? (
                          <span className="text-[#2E8B57]">Everyone done</span>
                        ) : (
                          <span>
                            {row.notDoneStudents
                              .slice(0, 3)
                              .map((s) => s.displayName)
                              .join(', ')}
                            {row.notDoneStudents.length > 3
                              ? ` +${row.notDoneStudents.length - 3} more`
                              : ''}
                          </span>
                        )}
                      </td>
                      {onUpdateQuizSpeakingMode && targetCohortForRelease && (
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <select
                            value={row.speakingMode}
                            disabled={savingSpeakingId === row.quiz.id}
                            onChange={async (e) => {
                              const nextMode = e.target.value as SpeakingMode;
                              setSavingSpeakingId(row.quiz.id);
                              try {
                                await onUpdateQuizSpeakingMode(
                                  row.quiz,
                                  targetCohortForRelease.id,
                                  nextMode
                                );
                              } finally {
                                setSavingSpeakingId(null);
                              }
                            }}
                            aria-label={`Speaking setting for ${row.quiz.lessonCode || row.quiz.title}`}
                            className="hq-input text-[11px] py-1 px-2 w-auto"
                          >
                            <option value="optional">Optional (default)</option>
                            <option value="required">Required</option>
                            <option value="hidden">Hidden</option>
                          </select>
                        </td>
                      )}
                      {onUpdateQuizReleaseMode && targetCohortForRelease && (
                        <td className="py-2.5 whitespace-nowrap">
                          <select
                            value={row.releaseMode}
                            disabled={savingReleaseId === row.quiz.id}
                            onChange={async (e) => {
                              const nextMode = e.target.value as 'open_now' | 'follow_schedule' | 'hidden';
                              setSavingReleaseId(row.quiz.id);
                              try {
                                await onUpdateQuizReleaseMode(
                                  row.quiz,
                                  targetCohortForRelease.id,
                                  nextMode
                                );
                              } finally {
                                setSavingReleaseId(null);
                              }
                            }}
                            aria-label={`Release override for ${row.quiz.lessonCode || row.quiz.title}`}
                            className="hq-input text-[11px] py-1 px-2 w-auto"
                          >
                            <option value="follow_schedule">Follow schedule</option>
                            <option value="open_now">Open now</option>
                            <option value="hidden">Hidden</option>
                          </select>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PER-QUIZ REPORT (with attempts per question & different answers given each time!) */}
      {activeTab === 'per_quiz' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="text-xs font-semibold text-[#6E6468]">Choose a quiz:</label>
              <select
                value={activeQuizForReport?.id || ''}
                onChange={(e) => {
                  setSelectedQuizId(e.target.value);
                  setExpandedStudentInQuiz(null);
                }}
                className="hq-input text-xs py-2 max-w-md flex-1"
              >
                {filteredQuizzes.map((qz) => {
                  const cnt = filteredAttempts.filter((a) => a.quizId === qz.id).length;
                  return (
                    <option key={qz.id} value={qz.id}>
                      {qz.title} ({cnt} attempts)
                    </option>
                  );
                })}
              </select>
            </div>

            {perQuizReport ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3">
                    <p className="text-[11px] text-[#6E6468]">Average Score</p>
                    <p className="font-heading text-xl font-bold tabular-nums">{perQuizReport.avgPct}%</p>
                  </div>
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3">
                    <p className="text-[11px] text-[#6E6468]">Highest / Lowest</p>
                    <p className="font-heading text-xl font-bold tabular-nums">
                      {perQuizReport.highestPct}% / {perQuizReport.lowestPct}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3">
                    <p className="text-[11px] text-[#6E6468]">Avg Time Taken</p>
                    <p className="font-heading text-xl font-bold tabular-nums">
                      {formatSec(perQuizReport.avgTimeSeconds)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3">
                    <p className="text-[11px] text-[#6E6468]">Students · Attempts</p>
                    <p className="font-heading text-xl font-bold tabular-nums">
                      {perQuizReport.uniqueStudents} · {perQuizReport.totalAttempts}
                    </p>
                  </div>
                </div>

                {perQuizReport.studentRows.length === 0 ? (
                  <p className="text-xs text-[#6E6468] py-4">No student attempts on this quiz yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs text-[#6E6468]">
                      Click any student row to inspect every question, number of attempts, and the exact different answers they gave each time.
                    </p>
                    {perQuizReport.studentRows.map((sr) => {
                      const isExpanded = expandedStudentInQuiz === sr.studentId;
                      return (
                        <div
                          key={sr.studentId}
                          className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStudentInQuiz(isExpanded ? null : sr.studentId)
                            }
                            className="w-full px-4 py-3 bg-[#FCF8F7] dark:bg-[#181417] flex flex-wrap items-center justify-between gap-2 text-left text-xs sm:text-sm cursor-pointer"
                          >
                            <span className="font-semibold flex items-center gap-2">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-[#8A1F31]" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-[#6E6468]" />
                              )}
                              {sr.studentName}
                            </span>
                            <span className="text-xs text-[#6E6468] tabular-nums flex items-center gap-4">
                              <span>{sr.attemptsCount} attempt{sr.attemptsCount === 1 ? '' : 's'}</span>
                              <span>Best: <strong>{sr.bestScorePct}%</strong></span>
                              <span>Latest: {sr.latestScorePct}%</span>
                              <span>Avg time: {formatSec(sr.avgTimeSec)}</span>
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="p-4 bg-white dark:bg-[#1F1A1D] divide-y divide-[#EFE5E3]/70 dark:divide-[#2E272B] space-y-2">
                              {sr.questionHistory.map((qh, idx) => (
                                <div key={qh.questionId} className="pt-2.5 first:pt-0 space-y-1.5">
                                  <div className="flex items-start justify-between gap-2 text-xs">
                                    <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                                      Q{idx + 1}. {qh.prompt}
                                    </p>
                                    <span className="text-[#6E6468] shrink-0 tabular-nums">
                                      {qh.attemptCount} try{qh.attemptCount === 1 ? '' : 's'}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {qh.answersGiven.map((ag, aIdx) => (
                                      <span
                                        key={aIdx}
                                        className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg border ${
                                          ag.isCorrect
                                            ? 'border-[#2E8B57]/30 bg-[#E8F5EE] text-[#1F6A41]'
                                            : 'border-[#C4342D]/30 bg-[#FCEBEA] text-[#9E1F19]'
                                        }`}
                                      >
                                        {ag.isCorrect ? (
                                          <CheckCircle2 className="w-3 h-3" />
                                        ) : (
                                          <XCircle className="w-3 h-3" />
                                        )}
                                        Try {ag.attemptNo}: &ldquo;{ag.answer}&rdquo;
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-[#6E6468]">No quizzes match the current filters.</p>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: QUESTION ANALYSIS (% correct, most-chosen wrong option, <30% Possibly Faulty flag) */}
      {activeTab === 'question_analysis' && (
        <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-heading font-semibold text-base">Question-by-Question Analysis</h3>
              <p className="text-xs text-[#6E6468]">
                Questions below 30% correct (with 2+ attempts) are automatically flagged as &ldquo;Possibly faulty&rdquo;.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={onlyFaultyQuestions}
                onChange={(e) => setOnlyFaultyQuestions(e.target.checked)}
                className="accent-[#8A1F31]"
              />
              Show only possibly faulty ({faultyCount})
            </label>
          </div>

          {questionAnalysisRows.length === 0 ? (
            <p className="text-xs text-[#6E6468] py-4">
              {onlyFaultyQuestions
                ? 'No questions are currently below 30% accuracy.'
                : 'No graded question responses found for the current filters.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#EFE5E3] dark:border-[#2E272B] text-left text-[#6E6468]">
                    <th className="py-2 pr-3 font-medium">Question</th>
                    <th className="py-2 pr-3 font-medium">Unit · Skill</th>
                    <th className="py-2 pr-3 font-medium">Attempts</th>
                    <th className="py-2 pr-3 font-medium">% Correct</th>
                    <th className="py-2 pr-3 font-medium">Most-Chosen Wrong</th>
                    <th className="py-2 font-medium">Flag / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE5E3]/70 dark:divide-[#2E272B]">
                  {questionAnalysisRows.slice(0, 60).map((row) => (
                    <tr key={`${row.quizId}_${row.questionId}`}>
                      <td className="py-2.5 pr-3 max-w-md">
                        <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF] line-clamp-2">
                          {row.prompt}
                        </p>
                        <p className="text-[11px] text-[#6E6468] mt-0.5">
                          {row.questionId} · {row.tags.slice(0, 2).join(', ') || row.type}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-[#6E6468]">
                        U{row.unitNumber} · {row.skill}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums">{row.attemptsCount}</td>
                      <td className="py-2.5 pr-3 font-semibold tabular-nums">
                        <span
                          className={
                            row.correctPct < 30
                              ? 'text-[#C4342D]'
                              : row.correctPct < 65
                                ? 'text-[#B7791F]'
                                : 'text-[#2E8B57]'
                          }
                        >
                          {row.correctPct}%
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[#6E6468]">{row.mostChosenWrong}</td>
                      <td className="py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {row.possiblyFaulty ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9E1F19]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Possibly faulty
                            </span>
                          ) : (
                            <span className="text-[#2E8B57]">OK</span>
                          )}
                          {row.tags[0] && row.correctPct < 65 && (
                            <button
                              type="button"
                              disabled={assigningTag === row.tags[0]}
                              onClick={() => void handleAssignTag(row.tags[0])}
                              className="text-[11px] font-semibold text-[#8A1F31] hover:underline cursor-pointer"
                            >
                              Assign group practice
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PER-STUDENT PROFILE */}
      {activeTab === 'student_profile' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 flex flex-wrap items-center justify-between gap-3">
            <label className="text-xs font-semibold text-[#6E6468] flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-[#8A1F31]" />
              Select student:
            </label>
            <select
              value={activeStudent?.uid || ''}
              onChange={(e) => {
                setSelectedStudentId(e.target.value);
                const next = scopedStudents.find((s) => s.uid === e.target.value);
                setNoteDraft(next?.privateNotes || '');
              }}
              className="hq-input text-xs py-2 max-w-sm flex-1"
            >
              {scopedStudents.map((s) => (
                <option key={s.uid} value={s.uid}>
                  {s.displayName} ({s.email})
                </option>
              ))}
            </select>
          </div>

          {activeStudent && studentProfileData && (
            <div className="space-y-5">
              <StudentPracticeLevelsCard
                student={activeStudent}
                classes={classes}
                actor={{ uid: actor.uid, email: actor.email, role }}
                onNotify={onNotify}
              />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Skill Mastery + Weak Tags + 1-click Assign */}
              <div className="lg:col-span-6 space-y-5">
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-heading font-semibold text-base">
                      {activeStudent.displayName} — Skill Mastery
                    </h3>
                    <span className="text-xs text-[#6E6468] tabular-nums">
                      {studentProfileData.mastery.xp} XP · {studentProfileData.mastery.streakDays}d streak
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {visibleSkills
                      .filter(
                        (sk) =>
                          sk !== 'Speaking' || studentProfileData.hasSubmittedSpeaking
                      )
                      .map((sk) => {
                        const st = studentProfileData.mastery.bySkill[sk];
                        return (
                          <div key={sk} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span>{sk === 'Speaking' ? 'Speaking (optional)' : sk}</span>
                              <span className="tabular-nums text-[#6E6468]">
                                {st ? `${st.pct}% (${st.attempts})` : '—'}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#F4ECEA] dark:bg-[#2E272B] overflow-hidden">
                              <div
                                className="h-full bg-[#8A1F31] rounded-full"
                                style={{ width: `${st?.pct ?? 0}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
                  <h3 className="font-heading font-semibold text-base">
                    Weak Tags — One-Click Practice Assignment
                  </h3>
                  {studentProfileData.weakTags.length === 0 ? (
                    <p className="text-xs text-[#6E6468]">No weak tags recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                      {studentProfileData.weakTags.map((wt) => (
                        <div key={wt.tag} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-medium">{wt.tag}</p>
                            <p className="text-[#6E6468] tabular-nums">
                              {wt.pct}% · {wt.attempts} item{wt.attempts === 1 ? '' : 's'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={assigningTag === wt.tag}
                            onClick={() => void handleAssignTag(wt.tag, activeStudent)}
                            className="hq-btn-secondary text-[11px] py-1 px-2.5"
                          >
                            <Send className="w-3 h-3 text-[#8A1F31]" />
                            Assign practice on weak tag
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Writing/Speaking Rubric History + Teacher Notes + Attempts Timeline */}
              <div className="lg:col-span-6 space-y-5">
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
                  <h3 className="font-heading font-semibold text-base">
                    Writing &amp; Speaking Rubric History
                  </h3>
                  {studentProfileData.stuSubs.length === 0 ? (
                    <p className="text-xs text-[#6E6468]">No Writing or Speaking submissions yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {studentProfileData.stuSubs.slice(0, 6).map((sub) => (
                        <div
                          key={sub.id}
                          className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between font-medium gap-2">
                            <span>
                              {sub.assessmentType === 'Speaking' && sub.isOptional !== false
                                ? 'Speaking (optional)'
                                : sub.assessmentType}
                              : {sub.title}
                            </span>
                            <span className="tabular-nums shrink-0">
                              {sub.assessmentType === 'Speaking' && sub.isOptional !== false
                                ? sub.status === 'Graded'
                                  ? `Optional · Returned · ${sub.score}/${sub.maxScore}`
                                  : 'Optional · To mark'
                                : sub.status === 'Graded'
                                  ? `Returned · ${sub.score}/${sub.maxScore}`
                                  : 'To mark'}
                            </span>
                          </div>
                          {sub.approvedFeedback && (
                            <p className="text-[#6E6468]">{sub.approvedFeedback}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-2.5">
                  <h3 className="font-heading font-semibold text-base">Teacher Notes</h3>
                  <textarea
                    rows={3}
                    value={noteDraft || activeStudent.privateNotes || ''}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Private study notes, speaking confidence observations, or next-lesson focus…"
                    className="hq-input text-xs"
                  />
                  {onSaveStudentNote && (
                    <button
                      type="button"
                      onClick={() => void onSaveStudentNote(activeStudent.uid, noteDraft)}
                      className="hq-btn-secondary text-xs"
                    >
                      Save teacher note
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-2.5">
                  <h3 className="font-heading font-semibold text-base">Attempts Timeline</h3>
                  {studentProfileData.stuAttempts.length === 0 ? (
                    <p className="text-xs text-[#6E6468]">No attempts yet.</p>
                  ) : (
                    <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
                      {studentProfileData.stuAttempts.slice(0, 10).map((a) => {
                        const matchedQuiz = quizzes.find((q) => q.id === a.quizId);
                        const spInfo = matchedQuiz
                          ? resolveSpeakingStatusForQuiz({
                              quiz: matchedQuiz,
                              attempts: [a],
                              submissions: studentProfileData.stuSubs,
                              classId: studentProfileData.studentCohortId,
                            })
                          : null;
                        return (
                          <div key={a.id} className="py-2 flex items-center justify-between text-xs gap-2">
                            <div className="min-w-0 pr-2">
                              <p className="font-medium truncate">{a.quizTitle}</p>
                              <p className="text-[#6E6468] tabular-nums">
                                {a.submittedAt.slice(0, 10)} · {formatSec(a.timeTakenSeconds)}
                                {spInfo && spInfo.hasSpeaking && spInfo.state !== 'hidden'
                                  ? ` · Speaking: ${spInfo.label}`
                                  : ''}
                              </p>
                            </div>
                            <span className="font-semibold tabular-nums shrink-0">{a.scorePct}%</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
