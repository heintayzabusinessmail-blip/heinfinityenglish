import {
  ClassCohort,
  MasteryBucketStats,
  MasteryUnitStats,
  QuestionBankItem,
  QuestionSkill,
  Quiz,
  QuizAnswerRecord,
  QuizAttempt,
  QuizQuestion,
  StudentMasteryDoc,
  Submission,
  UnitProgress,
  UserProfile,
} from '../types/hq';
import { getMyanmarTodayIso } from './myanmar';
import {
  deterministicShuffle,
  flattenQuizQuestions,
  formatLevelDisplayCode,
  isNoScoreType,
  isSameLevel,
  isTeacherCheckedType,
  normalizeLevelId,
  normalizeQuestionType,
} from './quizEngine';

// ==========================================
// Part 7: Practice Hub, Mastery & Results Analytics Engine
// ==========================================

export const PRACTICE_SEVEN_SKILLS: QuestionSkill[] = [
  'Grammar',
  'Vocabulary',
  'Pronunciation',
  'Communication',
  'Reading',
  'Writing',
  'Speaking',
];

export interface PracticeAreaCell {
  unitNumber: number;
  skill: QuestionSkill;
  quiz: Quiz | null;
  questionCount: number;
  doneCount: number;
  bestPct: number | null;
  latestPct: number | null;
  stars: number; // 0..3
  attemptCount: number;
  waitingForTeacher: boolean;
  mistakeQuestionIds: string[];
}

export interface PracticeUnitSummary {
  unitNumber: number;
  unitTitle: string;
  areas: PracticeAreaCell[];
  completedAreas: number;
  totalAreas: number;
  avgBestPct: number | null;
  totalStars: number;
  maxStars: number;
  mistakeQuestionIds: string[];
  hasPublishedPractice: boolean;
}

export function toMyanmarDateIso(isoTimestamp?: string): string {
  if (!isoTimestamp) return '';
  try {
    const dt = new Date(isoTimestamp);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Yangon',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return isoTimestamp.slice(0, 10);
  }
}

export function subtractDaysIso(dateIso: string, days: number): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - days));
  return dt.toISOString().slice(0, 10);
}

export function computeStarsForPct(pct: number | null): number {
  if (pct === null || pct < 40) return 0;
  if (pct >= 90) return 3;
  if (pct >= 70) return 2;
  return 1;
}

export function computeStreakDays(practisedDates: string[], todayIso = getMyanmarTodayIso()): number {
  const dateSet = new Set(practisedDates.filter(Boolean));
  if (dateSet.size === 0) return 0;

  // Streak counts if student practised today or yesterday (graceful midnight rollover)
  let cursor = dateSet.has(todayIso)
    ? todayIso
    : dateSet.has(subtractDaysIso(todayIso, 1))
      ? subtractDaysIso(todayIso, 1)
      : '';
  if (!cursor) return 0;

  let streak = 0;
  while (dateSet.has(cursor) && streak < 365) {
    streak += 1;
    cursor = subtractDaysIso(cursor, 1);
  }
  return streak;
}

export function computeEarnedBadges(params: {
  streakDays: number;
  xp: number;
  totalAttempts: number;
  bySkill: Record<string, MasteryBucketStats>;
  byUnit: Record<string, MasteryUnitStats>;
  writingSpeakingCount: number;
}): string[] {
  const badges: string[] = [];
  if (params.totalAttempts >= 1) badges.push('First Practice');
  if (params.streakDays >= 3) badges.push('3-day streak');
  if (params.streakDays >= 7) badges.push('7-day streak');
  if ((params.bySkill.Grammar?.pct ?? 0) >= 80 && (params.bySkill.Grammar?.attempts ?? 0) >= 5) {
    badges.push('Grammar Guru');
  }
  if ((params.bySkill.Reading?.pct ?? 0) >= 80 && (params.bySkill.Reading?.attempts ?? 0) >= 3) {
    badges.push('Reading Star');
  }
  if (
    (params.bySkill.Vocabulary?.pct ?? 0) >= 80 &&
    (params.bySkill.Vocabulary?.attempts ?? 0) >= 5
  ) {
    badges.push('Vocabulary Pro');
  }
  if (
    (params.bySkill.Pronunciation?.pct ?? 0) >= 80 &&
    (params.bySkill.Pronunciation?.attempts ?? 0) >= 2
  ) {
    badges.push('Clear Speaker');
  }
  if (params.writingSpeakingCount >= 1) badges.push('Active Communicator');
  const masteredUnits = Object.values(params.byUnit).filter((u) => u.bestPct >= 85).length;
  if (masteredUnits >= 1) badges.push('Unit Master');
  if (params.xp >= 500) badges.push('500 XP Achiever');
  return badges;
}

/**
 * Computes the complete StudentMasteryDoc from all quiz attempts + external practice website UnitProgress.
 * Feeds the existing postMessage UnitProgress bridge directly into mastery, streak, and XP.
 */
export function computeStudentMasteryDoc(params: {
  studentId: string;
  studentName: string;
  nickname?: string;
  guardianUid?: string;
  classId?: string;
  levelId: string;
  teacherIds: string[];
  attempts: QuizAttempt[];
  unitProgress: UnitProgress[];
  quizzes: Quiz[];
  submissions?: Submission[];
  isDemoPart7?: boolean;
}): StudentMasteryDoc {
  const todayIso = getMyanmarTodayIso();
  const sevenDaysAgoIso = subtractDaysIso(todayIso, 6);
  const quizMap = new Map(params.quizzes.map((q) => [q.id, q]));

  const mineAttempts = params.attempts.filter((a) => a.studentId === params.studentId);
  const mineUnitProg = params.unitProgress.filter((u) => u.studentId === params.studentId);
  const mineSubs = (params.submissions || []).filter((s) => s.studentId === params.studentId);

  const byUnitAcc: Record<
    string,
    { attempts: number; sumPct: number; bestPct: number; done: number; total: number }
  > = {};
  const bySkillAcc: Record<string, { earned: number; possible: number; attempts: number }> = {};
  const byTagAcc: Record<string, { earned: number; possible: number; attempts: number }> = {};

  const datesSet = new Set<string>();
  let totalXp = 0;
  let weeklySeconds = 0;

  for (const att of mineAttempts) {
    const qz = quizMap.get(att.quizId);
    const unitNum = att.unitNumber || qz?.unitNumber || 1;
    const unitKey = `U${unitNum}`;
    const dIso = toMyanmarDateIso(att.submittedAt);
    if (dIso) datesSet.add(dIso);
    if (dIso && dIso >= sevenDaysAgoIso) {
      weeklySeconds += Math.max(30, att.timeTakenSeconds || 90);
    }

    totalXp += att.xpEarned || Math.max(10, Math.round((att.scorePct / 100) * 40 + 10));

    if (!byUnitAcc[unitKey]) {
      byUnitAcc[unitKey] = { attempts: 0, sumPct: 0, bestPct: 0, done: 0, total: 0 };
    }
    byUnitAcc[unitKey].attempts += 1;
    byUnitAcc[unitKey].sumPct += att.scorePct;
    byUnitAcc[unitKey].bestPct = Math.max(byUnitAcc[unitKey].bestPct, att.scorePct);
    const countedAnswers = att.answers.filter(
      (a) => !a.skipped && !(a.isOptional && a.questionType === 'speaking')
    );
    byUnitAcc[unitKey].done += countedAnswers.filter((a) => a.isCorrect).length;
    byUnitAcc[unitKey].total += Math.max(1, countedAnswers.length);

    const flatQs = qz ? flattenQuizQuestions(qz.questions) : [];
    const qLookup = new Map(flatQs.map((q) => [q.id, q]));

    for (const ans of att.answers) {
      if (ans.needsTeacherReview || ans.skipped) continue;
      if (ans.isOptional && ans.questionType === 'speaking') continue;
      const qObj = qLookup.get(ans.questionId);
      const skill = ans.skill || qObj?.skill || att.skill || qz?.skill || 'Grammar';
      const maxPts = ans.maxPoints || qObj?.points || 1;
      if (maxPts <= 0) continue;

      if (!bySkillAcc[skill]) bySkillAcc[skill] = { earned: 0, possible: 0, attempts: 0 };
      bySkillAcc[skill].earned += ans.pointsEarned || 0;
      bySkillAcc[skill].possible += maxPts;
      bySkillAcc[skill].attempts += 1;

      const tags = ans.tags?.length ? ans.tags : qObj?.tags || [];
      for (const t of tags) {
        const cleanTag = t.trim();
        if (!cleanTag) continue;
        if (!byTagAcc[cleanTag]) byTagAcc[cleanTag] = { earned: 0, possible: 0, attempts: 0 };
        byTagAcc[cleanTag].earned += ans.pointsEarned || 0;
        byTagAcc[cleanTag].possible += maxPts;
        byTagAcc[cleanTag].attempts += 1;
      }
    }
  }

  // Feed postMessage UnitProgress directly into mastery + streak + XP
  for (const up of mineUnitProg) {
    const unitKey = `U${up.unit}`;
    const dIso = toMyanmarDateIso(up.updatedAt || up.sentAt);
    if (dIso) datesSet.add(dIso);
    if (dIso && dIso >= sevenDaysAgoIso) {
      weeklySeconds += Math.max(120, (up.done || 1) * 45);
    }
    totalXp += Math.round((up.done || 0) * 4 + (up.bestScorePct >= 80 ? 20 : 5));

    if (!byUnitAcc[unitKey]) {
      byUnitAcc[unitKey] = { attempts: 0, sumPct: 0, bestPct: 0, done: 0, total: 0 };
    }
    byUnitAcc[unitKey].attempts += 1;
    byUnitAcc[unitKey].sumPct += up.scorePct;
    byUnitAcc[unitKey].bestPct = Math.max(byUnitAcc[unitKey].bestPct, up.bestScorePct || up.scorePct);
    byUnitAcc[unitKey].done += up.done || 0;
    byUnitAcc[unitKey].total += Math.max(1, up.total || 1);
  }

  // Include graded Writing / Speaking submissions into skill mastery
  for (const sub of mineSubs) {
    const dIso = toMyanmarDateIso(sub.submittedAt);
    if (dIso) datesSet.add(dIso);
    if (dIso && dIso >= sevenDaysAgoIso) {
      weeklySeconds += 300;
    }
    if (sub.status === 'Graded' && typeof sub.score === 'number' && sub.maxScore > 0) {
      const sk = sub.assessmentType === 'Speaking' ? 'Speaking' : 'Writing';
      if (!bySkillAcc[sk]) bySkillAcc[sk] = { earned: 0, possible: 0, attempts: 0 };
      bySkillAcc[sk].earned += sub.score;
      bySkillAcc[sk].possible += sub.maxScore;
      bySkillAcc[sk].attempts += 1;
    }
  }

  const practisedDates = Array.from(datesSet).sort().slice(-60);
  const streakDays = computeStreakDays(practisedDates, todayIso);

  const byUnit: Record<string, MasteryUnitStats> = {};
  Object.entries(byUnitAcc).forEach(([k, v]) => {
    const avgPct = v.attempts > 0 ? Math.round(v.sumPct / v.attempts) : 0;
    byUnit[k] = {
      attempted: v.attempts,
      done: v.done,
      total: v.total,
      bestPct: Math.round(v.bestPct),
      avgPct,
      stars: computeStarsForPct(v.bestPct),
    };
  });

  const bySkill: Record<string, MasteryBucketStats> = {};
  Object.entries(bySkillAcc).forEach(([k, v]) => {
    bySkill[k] = {
      earned: Number(v.earned.toFixed(1)),
      possible: Number(v.possible.toFixed(1)),
      pct: v.possible > 0 ? Math.round((v.earned / v.possible) * 100) : 0,
      attempts: v.attempts,
    };
  });

  const byTag: Record<string, MasteryBucketStats> = {};
  Object.entries(byTagAcc).forEach(([k, v]) => {
    byTag[k] = {
      earned: Number(v.earned.toFixed(1)),
      possible: Number(v.possible.toFixed(1)),
      pct: v.possible > 0 ? Math.round((v.earned / v.possible) * 100) : 0,
      attempts: v.attempts,
    };
  });

  const badges = computeEarnedBadges({
    streakDays,
    xp: totalXp,
    totalAttempts: mineAttempts.length + mineUnitProg.length,
    bySkill,
    byUnit,
    writingSpeakingCount: mineSubs.length,
  });

  return {
    id: params.studentId,
    studentId: params.studentId,
    studentName: params.studentName.slice(0, 120),
    nickname: (params.nickname || '').slice(0, 40),
    guardianUid: params.guardianUid || '',
    classId: params.classId || 'general',
    levelId: params.levelId || 'B2',
    teacherIds: (params.teacherIds || []).slice(0, 5),
    xp: totalXp,
    streakDays,
    lastPractisedDate: practisedDates[practisedDates.length - 1] || '',
    practisedDates,
    weeklyMinutes: Math.round(weeklySeconds / 60),
    badges,
    byUnit,
    bySkill,
    byTag,
    ...(params.isDemoPart7 ? { isDemoPart7: true } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Returns the active skills to display for a level — hides Listening completely when zero published Listening quizzes exist.
 */
export function getVisiblePracticeSkills(levelId: string, quizzes: Quiz[]): QuestionSkill[] {
  const hasListening = quizzes.some(
    (q) =>
      isSameLevel(q.levelId, levelId) &&
      q.published !== false &&
      q.status !== 'Draft' &&
      q.skill === 'Listening' &&
      (q.questions || []).length > 0
  );
  return hasListening ? [...PRACTICE_SEVEN_SKILLS, 'Listening'] : [...PRACTICE_SEVEN_SKILLS];
}

/**
 * Builds the Unit 1..N × 7 Practice Areas matrix for Student Practice Hub and Student My Results.
 */
export function buildPracticeUnitSummaries(params: {
  studentId: string;
  levelId: string;
  unitCount: number;
  unitTitlesByNumber?: Record<number, string>;
  quizzes: Quiz[];
  attempts: QuizAttempt[];
  submissions: Submission[];
}): PracticeUnitSummary[] {
  const visibleSkills = getVisiblePracticeSkills(params.levelId, params.quizzes);
  const levelPracticeQuizzes = params.quizzes.filter(
    (q) =>
      isSameLevel(q.levelId, params.levelId) &&
      q.published !== false &&
      q.status !== 'Draft' &&
      (q.mode || 'practice') === 'practice'
  );
  const studentAttempts = params.attempts.filter((a) => a.studentId === params.studentId);
  const studentSubs = params.submissions.filter((s) => s.studentId === params.studentId);

  const summaries: PracticeUnitSummary[] = [];

  for (let u = 1; u <= params.unitCount; u++) {
    const unitQuizzes = levelPracticeQuizzes.filter((q) => q.unitNumber === u);
    const unitMistakeSet = new Set<string>();

    const areas: PracticeAreaCell[] = visibleSkills.map((skill) => {
      // Pick the primary published practice quiz for this unit + skill
      const matchingQuiz =
        unitQuizzes.find((q) => q.skill === skill) ||
        unitQuizzes.find((q) => q.title.toLowerCase().includes(skill.toLowerCase())) ||
        null;

      const flatQs = matchingQuiz ? flattenQuizQuestions(matchingQuiz.questions) : [];
      const qCount = flatQs.length;

      const areaAttempts = studentAttempts.filter(
        (a) =>
          (matchingQuiz && a.quizId === matchingQuiz.id) ||
          (isSameLevel(a.levelId, params.levelId) &&
            (a.unitNumber || 0) === u &&
            (a.skill || '') === skill)
      );

      // Track uniquely answered/mastered questions and latest wrong questions
      const answeredIds = new Set<string>();
      const latestStatusByQ = new Map<string, boolean>();
      const sortedAtts = [...areaAttempts].sort((a, b) =>
        a.submittedAt.localeCompare(b.submittedAt)
      );

      for (const att of sortedAtts) {
        for (const ans of att.answers) {
          if (ans.skipped) continue;
          answeredIds.add(ans.questionId);
          if (!ans.needsTeacherReview && !(ans.isOptional && ans.questionType === 'speaking')) {
            latestStatusByQ.set(ans.questionId, ans.isCorrect);
          }
        }
      }

      const mistakeQuestionIds: string[] = [];
      latestStatusByQ.forEach((isRight, qId) => {
        if (!isRight) {
          mistakeQuestionIds.push(qId);
          unitMistakeSet.add(qId);
        }
      });

      const bestPct =
        areaAttempts.length > 0 ? Math.max(...areaAttempts.map((a) => a.scorePct)) : null;
      const latestPct =
        sortedAtts.length > 0 ? sortedAtts[sortedAtts.length - 1].scorePct : null;

      // Check if a Writing/Speaking submission for this quiz/unit is waiting for Teacher Hein
      const pendingSub = studentSubs.some(
        (s) =>
          s.status === 'Submitted' &&
          ((matchingQuiz && s.quizId === matchingQuiz.id) ||
            (isSameLevel(s.levelId, params.levelId) &&
              s.title.toLowerCase().includes(`unit ${u}`) &&
              s.assessmentType.toLowerCase() === skill.toLowerCase()))
      );
      const pendingAttempt = sortedAtts.some(
        (a) => a.teacherReviewNeeded && a.status === 'Waiting for teacher'
      );

      return {
        unitNumber: u,
        skill,
        quiz: matchingQuiz,
        questionCount: qCount,
        doneCount: Math.min(qCount || answeredIds.size, answeredIds.size),
        bestPct,
        latestPct,
        stars: computeStarsForPct(bestPct),
        attemptCount: areaAttempts.length,
        waitingForTeacher: pendingSub || pendingAttempt,
        mistakeQuestionIds,
      };
    });

    const activeAreas = areas.filter((a) => a.quiz !== null || a.attemptCount > 0);
    const completedAreas = areas.filter((a) => a.attemptCount > 0 || a.waitingForTeacher).length;
    const scoredAreas = areas.filter((a) => a.bestPct !== null);
    const avgBestPct =
      scoredAreas.length > 0
        ? Math.round(
            scoredAreas.reduce((sum, a) => sum + (a.bestPct || 0), 0) / scoredAreas.length
          )
        : null;
    const totalStars = areas.reduce((sum, a) => sum + a.stars, 0);

    summaries.push({
      unitNumber: u,
      unitTitle: params.unitTitlesByNumber?.[u] || `Unit ${u}`,
      areas,
      completedAreas,
      totalAreas: activeAreas.length || areas.length,
      avgBestPct,
      totalStars,
      maxStars: (activeAreas.length || areas.length) * 3,
      mistakeQuestionIds: Array.from(unitMistakeSet),
      hasPublishedPractice: unitQuizzes.length > 0,
    });
  }

  return summaries;
}

/**
 * Builds a "Practise my mistakes" quiz repeating ONLY the questions the student got wrong in a unit or quiz.
 */
export function buildMistakesPracticeQuiz(params: {
  levelId: string;
  unitNumber: number;
  title: string;
  sourceQuizzes: Quiz[];
  mistakeQuestionIds: string[];
}): Quiz | null {
  const idSet = new Set(params.mistakeQuestionIds);
  if (idSet.size === 0) return null;

  const picked: QuizQuestion[] = [];
  const seen = new Set<string>();

  for (const qz of params.sourceQuizzes) {
    for (const q of flattenQuizQuestions(qz.questions)) {
      if (idSet.has(q.id) && !seen.has(q.id) && !isTeacherCheckedType(q.type)) {
        seen.add(q.id);
        picked.push(q);
      }
    }
  }

  if (picked.length === 0) return null;

  const maxScore = picked.reduce((s, q) => s + (Number(q.points) || 1), 0);
  const canonicalLevel = normalizeLevelId(params.levelId || 'B2');
  const levelSlug = sanitizeQuizIdSegment(canonicalLevel, 'b2');
  return {
    id: `practice_mistakes_${levelSlug}_u${params.unitNumber}`.slice(0, 120),
    levelId: canonicalLevel,
    unitNumber: params.unitNumber,
    skill: 'Mixed',
    mode: 'practice',
    title: `${params.title} — Practise My Mistakes (${picked.length})`.slice(0, 180),
    instructions: 'Retry only the questions you missed before. Read the tip after each answer!',
    displayMode: 'one_per_page',
    timeLimitMode: 'none',
    timeLimitMinutes: 0,
    attemptsAllowed: 0,
    passingScorePct: 70,
    showAnswersMode: 'after_submit',
    countsTowardGrade: false,
    resultsReleased: true,
    questions: picked,
    maxScore: Math.max(1, maxScore),
    published: true,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Builds a 10-question Mixed Review quiz from the whole unit, favouring the student's weak tags.
 */
export function buildMixedReviewQuiz(params: {
  levelId: string;
  unitNumber: number;
  unitTitle: string;
  unitQuizzes: Quiz[];
  weakTags: string[];
  studentSeed: string;
  maxQuestions?: number;
}): Quiz | null {
  const limit = params.maxQuestions ?? 10;
  const weakSet = new Set(params.weakTags.map((t) => t.toLowerCase()));
  const pool: QuizQuestion[] = [];
  const seen = new Set<string>();

  for (const qz of params.unitQuizzes) {
    if (!isSameLevel(qz.levelId, params.levelId) || qz.unitNumber !== params.unitNumber) continue;
    for (const q of flattenQuizQuestions(qz.questions)) {
      if (seen.has(q.id)) continue;
      if (isTeacherCheckedType(q.type) || isNoScoreType(q.type)) continue;
      seen.add(q.id);
      pool.push({ ...q, skill: q.skill || qz.skill });
    }
  }

  if (pool.length === 0) return null;

  const weakMatches = deterministicShuffle(
    pool.filter((q) => (q.tags || []).some((t) => weakSet.has(t.toLowerCase()))),
    `${params.studentSeed}_weak_${params.unitNumber}`
  );
  const others = deterministicShuffle(
    pool.filter((q) => !(q.tags || []).some((t) => weakSet.has(t.toLowerCase()))),
    `${params.studentSeed}_other_${params.unitNumber}`
  );

  const selected = [...weakMatches.slice(0, Math.ceil(limit * 0.6)), ...others].slice(0, limit);
  const maxScore = selected.reduce((s, q) => s + (Number(q.points) || 1), 0);
  const canonicalLevel = normalizeLevelId(params.levelId || 'B2');

  return {
    id: `mixed_review_${canonicalLevel}_u${params.unitNumber}`,
    levelId: canonicalLevel,
    unitNumber: params.unitNumber,
    skill: 'Mixed',
    mode: 'practice',
    title: `${formatLevelDisplayCode(canonicalLevel)} Unit ${params.unitNumber} Mixed Review (${selected.length} questions)`,
    instructions:
      weakSet.size > 0
        ? `10-question unit review focusing on your growth areas (${params.weakTags.slice(0, 3).join(', ')}).`
        : `10-question mixed review across ${params.unitTitle}.`,
    displayMode: 'one_per_page',
    timeLimitMode: 'none',
    timeLimitMinutes: 0,
    attemptsAllowed: 0,
    passingScorePct: 70,
    showAnswersMode: 'after_submit',
    countsTowardGrade: false,
    resultsReleased: true,
    questions: selected,
    maxScore: Math.max(1, maxScore),
    published: true,
    createdAt: new Date().toISOString(),
  };
}

function normalizeTagForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeQuizIdSegment(raw: string, fallback = 'topic'): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

/**
 * Builds a focused practice quiz for a single weak tag (used by Student "Practise this" and Teacher "Assign practice on weak tag").
 * Uses canonical level matching (isSameLevel) and multi-tier fallbacks so students enrolled in multiple levels
 * or with L5/B2 level aliases always get a runnable focused practice quiz.
 */
export function buildTagPracticeQuiz(params: {
  levelId: string;
  tag: string;
  quizzes: Quiz[];
  questionBank?: QuestionBankItem[];
  attempts?: QuizAttempt[];
  maxQuestions?: number;
  allowCrossLevelFallback?: boolean;
}): Quiz | null {
  const target = normalizeTagForMatch(params.tag);
  if (!target) return null;
  const limit = params.maxQuestions ?? 8;
  const allowCrossLevel = params.allowCrossLevelFallback !== false;

  const pool: QuizQuestion[] = [];
  const seen = new Set<string>();
  let matchedLevelId = '';

  const tagMatches = (tags?: string[]) => {
    const normTags = (tags || []).map(normalizeTagForMatch).filter(Boolean);
    return normTags.some((t) => t === target || t.includes(target) || target.includes(t));
  };

  const pushQuestion = (q: QuizQuestion, sourceLevel?: string, allowTeacherChecked = false) => {
    if (!q?.id || seen.has(q.id) || isNoScoreType(q.type)) return;
    if (!allowTeacherChecked && isTeacherCheckedType(q.type)) return;
    seen.add(q.id);
    pool.push(q);
    if (!matchedLevelId && sourceLevel) {
      matchedLevelId = sourceLevel;
    }
  };

  const collectFromSources = (
    requireSameLevel: boolean,
    predicate: (q: QuizQuestion, qz?: Quiz) => boolean,
    allowTeacherChecked = false
  ) => {
    for (const qz of params.quizzes) {
      if (requireSameLevel && params.levelId && !isSameLevel(qz.levelId, params.levelId)) continue;
      for (const q of flattenQuizQuestions(qz.questions)) {
        if (predicate(q, qz)) {
          pushQuestion({ ...q, skill: q.skill || qz.skill, unitNumber: q.unitNumber ?? qz.unitNumber }, qz.levelId, allowTeacherChecked);
        }
      }
    }
    for (const b of params.questionBank || []) {
      if (requireSameLevel && params.levelId && !isSameLevel(b.levelId, params.levelId)) continue;
      if (predicate(b)) {
        pushQuestion(b, b.levelId, allowTeacherChecked);
      }
    }
  };

  // Tier 1: Auto-graded questions in the student's active level matching the tag
  collectFromSources(true, (q) => tagMatches(q.tags), false);

  // Tier 2: Auto-graded questions across all enrolled quizzes/bank passed in (handles multi-level students e.g. B1 + B2)
  if (pool.length === 0 && allowCrossLevel) {
    collectFromSources(false, (q) => tagMatches(q.tags), false);
  }

  // Tier 3: Questions from the exact attempts/quizzes where this tag appeared in the student's history
  if (pool.length === 0 && params.attempts && params.attempts.length > 0) {
    const targetQuestionIds = new Set<string>();
    const targetQuizIds = new Set<string>();
    for (const att of params.attempts) {
      for (const ans of att.answers || []) {
        if (tagMatches(ans.tags)) {
          targetQuestionIds.add(ans.questionId);
          targetQuizIds.add(att.quizId);
        }
      }
    }
    if (targetQuestionIds.size > 0 || targetQuizIds.size > 0) {
      collectFromSources(false, (q) => targetQuestionIds.has(q.id), false);
      if (pool.length === 0) {
        collectFromSources(false, (_q, qz) => Boolean(qz && targetQuizIds.has(qz.id)), false);
      }
      if (pool.length === 0) {
        collectFromSources(false, (q) => targetQuestionIds.has(q.id), true);
      }
    }
  }

  // Tier 4: Match against skill / quiz title / lesson code, or allow teacher-checked questions with the tag
  if (pool.length === 0) {
    collectFromSources(
      true,
      (q, qz) =>
        normalizeTagForMatch(q.skill || '') === target ||
        normalizeTagForMatch(qz?.title || '').includes(target) ||
        normalizeTagForMatch(qz?.lessonCode || '').includes(target),
      false
    );
  }
  if (pool.length === 0) {
    collectFromSources(false, (q) => tagMatches(q.tags), true);
  }

  if (pool.length === 0) return null;

  const picked = pool.slice(0, limit);
  const firstUnit = picked[0]?.unitNumber || 1;
  const firstSkill = picked[0]?.skill || 'Grammar';
  const maxScore = picked.reduce((s, q) => s + (Number(q.points) || 1), 0);
  const resolvedLevelId = normalizeLevelId(matchedLevelId || params.levelId || 'B2');
  const levelSlug = sanitizeQuizIdSegment(resolvedLevelId, 'b2');
  const tagSlug = sanitizeQuizIdSegment(target, 'topic');
  const safeQuizId = `tag_practice_${levelSlug}_${tagSlug}`.slice(0, 120);

  return {
    id: safeQuizId,
    levelId: resolvedLevelId,
    unitNumber: firstUnit,
    skill: firstSkill,
    mode: 'practice',
    title: `Focused Practice: ${params.tag}`.slice(0, 180),
    instructions: `Targeted practice on "${params.tag}" to strengthen this skill.`,
    displayMode: 'one_per_page',
    timeLimitMode: 'none',
    timeLimitMinutes: 0,
    attemptsAllowed: 0,
    passingScorePct: 70,
    showAnswersMode: 'after_submit',
    countsTowardGrade: false,
    resultsReleased: true,
    questions: picked,
    maxScore: Math.max(1, maxScore),
    published: true,
    createdAt: new Date().toISOString(),
  };
}

// ==========================================
// Staff Results Analytics (Teacher & Owner)
// ==========================================

export interface StaffQuizQuestionAttemptHistory {
  questionId: string;
  prompt: string;
  attemptCount: number;
  answersGiven: { attemptNo: number; answer: string; isCorrect: boolean; submittedAt: string }[];
}

export interface StaffPerQuizStudentRow {
  studentId: string;
  studentName: string;
  attemptsCount: number;
  bestScorePct: number;
  latestScorePct: number;
  avgTimeSec: number;
  lastSubmittedAt: string;
  questionHistory: StaffQuizQuestionAttemptHistory[];
}

export interface StaffPerQuizReport {
  quiz: Quiz;
  totalAttempts: number;
  uniqueStudents: number;
  avgPct: number;
  highestPct: number;
  lowestPct: number;
  avgTimeSeconds: number;
  studentRows: StaffPerQuizStudentRow[];
}

export function computePerQuizReport(quiz: Quiz, attempts: QuizAttempt[]): StaffPerQuizReport {
  const flatQs = flattenQuizQuestions(quiz.questions);
  const quizAttempts = attempts
    .filter((a) => a.quizId === quiz.id)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));

  const pcts = quizAttempts.map((a) => a.scorePct);
  const avgPct = pcts.length > 0 ? Math.round(pcts.reduce((s, x) => s + x, 0) / pcts.length) : 0;
  const highestPct = pcts.length > 0 ? Math.max(...pcts) : 0;
  const lowestPct = pcts.length > 0 ? Math.min(...pcts) : 0;
  const avgTimeSeconds =
    quizAttempts.length > 0
      ? Math.round(
          quizAttempts.reduce((s, a) => s + (a.timeTakenSeconds || 0), 0) / quizAttempts.length
        )
      : 0;

  const byStudent = new Map<string, QuizAttempt[]>();
  for (const att of quizAttempts) {
    const list = byStudent.get(att.studentId) || [];
    list.push(att);
    byStudent.set(att.studentId, list);
  }

  const studentRows: StaffPerQuizStudentRow[] = [];
  byStudent.forEach((stuAttempts, studentId) => {
    const latest = stuAttempts[stuAttempts.length - 1];
    const bestScorePct = Math.max(...stuAttempts.map((a) => a.scorePct));
    const avgTimeSec = Math.round(
      stuAttempts.reduce((s, a) => s + (a.timeTakenSeconds || 0), 0) / stuAttempts.length
    );

    const questionHistory: StaffQuizQuestionAttemptHistory[] = flatQs.map((q) => {
      const answersGiven: StaffQuizQuestionAttemptHistory['answersGiven'] = [];
      stuAttempts.forEach((att, idx) => {
        const rec = att.answers.find((r) => r.questionId === q.id);
        if (rec) {
          answersGiven.push({
            attemptNo: att.attemptNo || idx + 1,
            answer: rec.userAnswer,
            isCorrect: rec.isCorrect,
            submittedAt: att.submittedAt,
          });
        }
      });
      return {
        questionId: q.id,
        prompt: q.prompt,
        attemptCount: answersGiven.length,
        answersGiven,
      };
    });

    studentRows.push({
      studentId,
      studentName: latest.studentName,
      attemptsCount: stuAttempts.length,
      bestScorePct,
      latestScorePct: latest.scorePct,
      avgTimeSec,
      lastSubmittedAt: latest.submittedAt,
      questionHistory,
    });
  });

  studentRows.sort((a, b) => b.bestScorePct - a.bestScorePct);

  return {
    quiz,
    totalAttempts: quizAttempts.length,
    uniqueStudents: studentRows.length,
    avgPct,
    highestPct,
    lowestPct,
    avgTimeSeconds,
    studentRows,
  };
}

export interface Part7QuestionAnalysisItem {
  questionId: string;
  quizId: string;
  quizTitle: string;
  levelId: string;
  unitNumber: number;
  skill: QuestionSkill;
  prompt: string;
  type: string;
  attemptsCount: number;
  correctCount: number;
  correctPct: number;
  mostChosenWrong: string;
  possiblyFaulty: boolean; // strictly < 30% correct with >= 2 attempts
  tags: string[];
}

export function computeQuestionAnalysisAcrossQuizzes(
  quizzes: Quiz[],
  attempts: QuizAttempt[]
): Part7QuestionAnalysisItem[] {
  const results: Part7QuestionAnalysisItem[] = [];

  for (const qz of quizzes) {
    const quizAttempts = attempts.filter((a) => a.quizId === qz.id);
    if (quizAttempts.length === 0) continue;
    const flatQs = flattenQuizQuestions(qz.questions);

    for (const q of flatQs) {
      if (isNoScoreType(q.type)) continue;
      const records = quizAttempts
        .map((a) => a.answers.find((r) => r.questionId === q.id))
        .filter((r): r is QuizAnswerRecord => Boolean(r && !r.needsTeacherReview));
      if (records.length === 0) continue;

      const correctCount = records.filter((r) => r.isCorrect).length;
      const correctPct = Math.round((correctCount / records.length) * 100);

      const wrongCounts: Record<string, number> = {};
      records
        .filter((r) => !r.isCorrect && r.userAnswer && r.userAnswer !== '(no answer)')
        .forEach((r) => {
          wrongCounts[r.userAnswer] = (wrongCounts[r.userAnswer] || 0) + 1;
        });
      const topWrong = Object.entries(wrongCounts).sort((a, b) => b[1] - a[1])[0];

      results.push({
        questionId: q.id,
        quizId: qz.id,
        quizTitle: qz.title,
        levelId: qz.levelId,
        unitNumber: qz.unitNumber,
        skill: q.skill || qz.skill || 'Grammar',
        prompt: q.prompt,
        type: normalizeQuestionType(q.type),
        attemptsCount: records.length,
        correctCount,
        correctPct,
        mostChosenWrong: topWrong ? `${topWrong[0]} (${topWrong[1]}×)` : '—',
        possiblyFaulty:
          records.length >= 2 && correctPct < 30 && !isTeacherCheckedType(q.type),
        tags: q.tags || [],
      });
    }
  }

  return results.sort((a, b) => a.correctPct - b.correctPct);
}

export interface OwnerPracticeDashboardMetrics {
  practiceMinutesThisWeek: number;
  activePractisersThisWeek: number;
  avgScoreByLevel: { levelId: string; avgPct: number; attempts: number }[];
  mostMissedGrammarPoint: { tag: string; pct: number; attempts: number } | null;
}

export function computeOwnerPracticeDashboardMetrics(
  attempts: QuizAttempt[],
  masteryDocs: StudentMasteryDoc[],
  quizzes: Quiz[]
): OwnerPracticeDashboardMetrics {
  const todayIso = getMyanmarTodayIso();
  const sevenDaysAgo = subtractDaysIso(todayIso, 6);
  const quizMap = new Map(quizzes.map((q) => [q.id, q]));

  let weeklySeconds = 0;
  const activeStudentSet = new Set<string>();
  const levelAcc: Record<string, { sum: number; count: number }> = {};
  const grammarTagAcc: Record<string, { earned: number; possible: number; count: number }> = {};

  for (const att of attempts) {
    const dIso = toMyanmarDateIso(att.submittedAt);
    if (dIso && dIso >= sevenDaysAgo) {
      weeklySeconds += Math.max(30, att.timeTakenSeconds || 90);
      activeStudentSet.add(att.studentId);
    }

    const lvl = att.levelId || 'B2';
    if (!levelAcc[lvl]) levelAcc[lvl] = { sum: 0, count: 0 };
    levelAcc[lvl].sum += att.scorePct;
    levelAcc[lvl].count += 1;

    const qz = quizMap.get(att.quizId);
    const qLookup = new Map((qz ? flattenQuizQuestions(qz.questions) : []).map((q) => [q.id, q]));

    for (const ans of att.answers) {
      if (ans.needsTeacherReview) continue;
      const qObj = qLookup.get(ans.questionId);
      const skill = ans.skill || qObj?.skill || att.skill || qz?.skill || 'Grammar';
      if (skill !== 'Grammar') continue;
      const tags = ans.tags?.length ? ans.tags : qObj?.tags || [];
      const maxPts = ans.maxPoints || qObj?.points || 1;
      for (const t of tags) {
        const clean = t.trim();
        if (!clean) continue;
        if (!grammarTagAcc[clean]) grammarTagAcc[clean] = { earned: 0, possible: 0, count: 0 };
        grammarTagAcc[clean].earned += ans.pointsEarned || 0;
        grammarTagAcc[clean].possible += maxPts;
        grammarTagAcc[clean].count += 1;
      }
    }
  }

  // Also include weekly minutes from mastery docs if higher (e.g. postMessage practice websites)
  const masteryWeeklyMins = masteryDocs.reduce((s, m) => s + (m.weeklyMinutes || 0), 0);
  const attemptWeeklyMins = Math.round(weeklySeconds / 60);
  const practiceMinutesThisWeek = Math.max(attemptWeeklyMins, masteryWeeklyMins);

  masteryDocs.forEach((m) => {
    if (m.lastPractisedDate && m.lastPractisedDate >= sevenDaysAgo) {
      activeStudentSet.add(m.studentId);
    }
  });

  const avgScoreByLevel = Object.entries(levelAcc)
    .map(([levelId, v]) => ({
      levelId,
      avgPct: v.count > 0 ? Math.round(v.sum / v.count) : 0,
      attempts: v.count,
    }))
    .sort((a, b) => a.levelId.localeCompare(b.levelId));

  const sortedGrammarTags = Object.entries(grammarTagAcc)
    .filter(([, v]) => v.count >= 2 && v.possible > 0)
    .map(([tag, v]) => ({
      tag,
      pct: Math.round((v.earned / v.possible) * 100),
      attempts: v.count,
    }))
    .sort((a, b) => a.pct - b.pct);

  return {
    practiceMinutesThisWeek,
    activePractisersThisWeek: activeStudentSet.size,
    avgScoreByLevel,
    mostMissedGrammarPoint: sortedGrammarTags[0] || null,
  };
}

export function getClassLeaderboardRows(params: {
  cohort: ClassCohort | undefined;
  masteryDocs: StudentMasteryDoc[];
  users: UserProfile[];
  currentStudentId: string;
}): { nickname: string; xp: number; streakDays: number; isMe: boolean }[] {
  if (!params.cohort?.leaderboardEnabled) return [];
  const memberSet = new Set(params.cohort.studentIds || []);
  const userMap = new Map(params.users.map((u) => [u.uid, u]));

  return params.masteryDocs
    .filter((m) => memberSet.has(m.studentId) || m.classId === params.cohort?.id)
    .map((m, idx) => {
      const user = userMap.get(m.studentId);
      // Privacy rule: NEVER reveal full real names on class leaderboard — nicknames only!
      const safeNickname =
        m.nickname?.trim() ||
        user?.nickname?.trim() ||
        `Learner #${(idx + 1).toString().padStart(2, '0')}`;
      return {
        nickname: safeNickname,
        xp: m.xp || 0,
        streakDays: m.streakDays || 0,
        isMe: m.studentId === params.currentStudentId,
      };
    })
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 15);
}

export function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]): void {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
