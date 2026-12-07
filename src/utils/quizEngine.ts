import {
  CanonicalQuestionType,
  CategoriseItem,
  DropdownGapSpec,
  MatchingPair,
  QuestionBankItem,
  QuestionDifficulty,
  QuestionSkill,
  QuestionType,
  Quiz,
  QuizAnswerRecord,
  QuizAttempt,
  QuizKeyDocument,
  QuizQuestion,
  SpeakingMode,
  Submission,
  UnitProgress,
  UserProfile,
} from '../types/hq';

export const QUESTION_TYPE_META: Record<
  CanonicalQuestionType,
  {
    label: string;
    shortLabel: string;
    group: 'Auto-graded' | 'Teacher-checked' | 'Warm-up (no score)' | 'Group block';
    description: string;
  }
> = {
  mcq: {
    label: 'Multiple choice',
    shortLabel: 'MCQ',
    group: 'Auto-graded',
    description: 'One correct answer from 2–6 options.',
  },
  multi_select: {
    label: 'Multi-select',
    shortLabel: 'Multi-select',
    group: 'Auto-graded',
    description: 'Several correct options with optional partial credit.',
  },
  true_false: {
    label: 'True / False / Not given',
    shortLabel: 'T / F / NG',
    group: 'Auto-graded',
    description: 'Mark each statement True, False, or Not given.',
  },
  fill_blank: {
    label: 'Fill in the blank',
    shortLabel: 'Gap-fill',
    group: 'Auto-graded',
    description: 'One or more ___ gaps with accepted alternatives & optional typo tolerance.',
  },
  dropdown_gaps: {
    label: 'Drop-down gaps',
    shortLabel: 'Drop-down',
    group: 'Auto-graded',
    description: 'Choose from a drop-down list inside [[1]], [[2]] gaps.',
  },
  matching: {
    label: 'Matching pairs',
    shortLabel: 'Matching',
    group: 'Auto-graded',
    description: 'Match left prompts to right meanings with partial credit.',
  },
  ordering: {
    label: 'Ordering / Sentence builder',
    shortLabel: 'Ordering',
    group: 'Auto-graded',
    description: 'Put words or sentences into the right order.',
  },
  categorise: {
    label: 'Categorise / Sort',
    shortLabel: 'Sort',
    group: 'Auto-graded',
    description: 'Sort items into groups (e.g. Positive / Negative).',
  },
  word_formation: {
    label: 'Word formation',
    shortLabel: 'Word form',
    group: 'Auto-graded',
    description: 'Base word given; type the right grammar form.',
  },
  error_correction: {
    label: 'Error correction',
    shortLabel: 'Fix error',
    group: 'Auto-graded',
    description: 'Find and fix the mistake in a sentence.',
  },
  short_answer: {
    label: 'Short answer',
    shortLabel: 'Short answer',
    group: 'Teacher-checked',
    description: 'Short typed reply (auto-checked if key given, or teacher checked).',
  },
  writing: {
    label: 'Writing task',
    shortLabel: 'Writing',
    group: 'Teacher-checked',
    description: 'Essay/email/article with word limit and rubric. Goes to marking queue.',
  },
  speaking: {
    label: 'Speaking task',
    shortLabel: 'Speaking',
    group: 'Teacher-checked',
    description: 'Voice-note link or recording with prep/speaking timer and rubric.',
  },
  poll: {
    label: 'Warm-up poll / Word cloud',
    shortLabel: 'Poll',
    group: 'Warm-up (no score)',
    description: 'Quick class opinion check or word cloud (0 points).',
  },
  reading_set: {
    label: 'Reading passage + questions',
    shortLabel: 'Reading set',
    group: 'Group block',
    description: 'Passage text with sub-questions shown underneath or side-by-side.',
  },
  listening_set: {
    label: 'Listening audio + questions',
    shortLabel: 'Listening set',
    group: 'Group block',
    description: 'Audio link with play limit, hidden transcript, and sub-questions.',
  },
};

export const LETTERS: string[] = ['A', 'B', 'C', 'D', 'E', 'F'];

export function normalizeQuestionType(raw: string): CanonicalQuestionType {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'mcq' || clean === 'multiple_choice' || clean === 'multiple choice') return 'mcq';
  if (clean === 'multi_select' || clean === 'multiselect') return 'multi_select';
  if (clean === 'true_false' || clean === 'true_false_ng' || clean === 'tf' || clean === 'tfng') return 'true_false';
  if (clean === 'gap' || clean === 'fill_blank' || clean === 'gap_fill' || clean === 'fill in the blank') return 'fill_blank';
  if (clean === 'dropdown' || clean === 'dropdown_gaps' || clean === 'drop_down') return 'dropdown_gaps';
  if (clean === 'matching' || clean === 'match') return 'matching';
  if (clean === 'ordering' || clean === 'order' || clean === 'sentence_builder') return 'ordering';
  if (clean === 'categorise' || clean === 'categorize' || clean === 'sort') return 'categorise';
  if (clean === 'word_formation') return 'word_formation';
  if (clean === 'error_correction') return 'error_correction';
  if (clean === 'short_answer') return 'short_answer';
  if (clean === 'writing') return 'writing';
  if (clean === 'speaking') return 'speaking';
  if (clean === 'poll' || clean === 'word_cloud' || clean === 'wordcloud') return 'poll';
  if (clean === 'reading_set' || clean === 'reading_passage' || clean === 'reading') return 'reading_set';
  if (clean === 'listening_set' || clean === 'listening_audio' || clean === 'listening') return 'listening_set';
  return 'mcq';
}

export function getQuestionTypeLabel(type: QuestionType): string {
  const norm = normalizeQuestionType(type);
  return QUESTION_TYPE_META[norm]?.label || 'Question';
}

export function isTeacherCheckedType(type: QuestionType): boolean {
  const norm = normalizeQuestionType(type);
  return norm === 'writing' || norm === 'speaking' || norm === 'short_answer';
}

export function isNoScoreType(type: QuestionType): boolean {
  const norm = normalizeQuestionType(type);
  return norm === 'poll';
}

export function isSpeakingQuestion(q: Pick<QuizQuestion, 'type'>): boolean {
  return normalizeQuestionType(q.type) === 'speaking';
}

export function getEffectiveSpeakingMode(
  quiz?: Pick<Quiz, 'speakingMode' | 'speakingModeByClass'> | null,
  classId?: string,
  classDefaultSpeakingMode?: SpeakingMode
): SpeakingMode {
  if (classId && quiz?.speakingModeByClass?.[classId]) {
    return quiz.speakingModeByClass[classId];
  }
  if (classDefaultSpeakingMode) {
    return classDefaultSpeakingMode;
  }
  return quiz?.speakingMode || 'optional';
}

export function isQuestionHiddenForStudent(
  q: QuizQuestion,
  quiz?: Pick<Quiz, 'speakingMode' | 'speakingModeByClass'> | null,
  classId?: string,
  classDefaultSpeakingMode?: SpeakingMode
): boolean {
  if (q.hidden) return true;
  if (isSpeakingQuestion(q) && getEffectiveSpeakingMode(quiz, classId, classDefaultSpeakingMode) === 'hidden') {
    return true;
  }
  return false;
}

export function isQuestionOptional(
  q: QuizQuestion,
  quiz?: Pick<Quiz, 'speakingMode' | 'speakingModeByClass'> | null,
  classId?: string,
  classDefaultSpeakingMode?: SpeakingMode
): boolean {
  if (isSpeakingQuestion(q)) {
    const classOverride =
      (classId ? quiz?.speakingModeByClass?.[classId] : undefined) || classDefaultSpeakingMode;
    if (classOverride === 'required') return false;
    if (classOverride === 'optional') return true;
    if (quiz?.speakingMode === 'required') return false;
    if (typeof q.isOptional === 'boolean') return q.isOptional;
    return true;
  }
  return Boolean(q.isOptional);
}

export function hasNonEmptyAnswerValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.some((x) => String(x || '').trim().length > 0);
  if (typeof val === 'object') {
    return Object.values(val as Record<string, unknown>).some((v) => String(v || '').trim().length > 0);
  }
  return false;
}

export interface QuizSpeakingStatusInfo {
  hasSpeaking: boolean;
  isOptional: boolean;
  state: 'none' | 'hidden' | 'not_done' | 'waiting_teacher' | 'graded';
  label: string;
  score?: number;
  maxScore?: number;
}

export function resolveSpeakingStatusForQuiz(params: {
  quiz: Quiz;
  attempts: QuizAttempt[];
  submissions: Submission[];
  classId?: string;
  classDefaultSpeakingMode?: SpeakingMode;
}): QuizSpeakingStatusInfo {
  const { quiz, attempts, submissions, classId, classDefaultSpeakingMode } = params;
  const flat = flattenQuizQuestions(quiz.questions || []);
  const speakingQuestions = flat.filter((q) => isSpeakingQuestion(q));
  if (speakingQuestions.length === 0) {
    return { hasSpeaking: false, isOptional: false, state: 'none', label: '' };
  }
  const mode = getEffectiveSpeakingMode(quiz, classId, classDefaultSpeakingMode);
  if (mode === 'hidden') {
    return { hasSpeaking: false, isOptional: true, state: 'hidden', label: '' };
  }
  const optional = speakingQuestions.every((q) =>
    isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode)
  );

  // Match any Speaking submission linked to this quiz
  const speakingSubs = submissions
    .filter((s) => s.quizId === quiz.id && s.assessmentType === 'Speaking')
    .sort((a, b) => (b.gradedAt || b.submittedAt).localeCompare(a.gradedAt || a.submittedAt));

  const gradedSub = speakingSubs.find((s) => s.status === 'Graded' && typeof s.score === 'number');
  if (gradedSub) {
    const score = gradedSub.score ?? 0;
    const maxScore = gradedSub.maxScore || 10;
    return {
      hasSpeaking: true,
      isOptional: optional,
      state: 'graded',
      label: optional ? `Optional · ${score}/${maxScore}` : `${score}/${maxScore}`,
      score,
      maxScore,
    };
  }

  const pendingSub = speakingSubs.find((s) => s.status !== 'Graded');
  if (pendingSub) {
    return {
      hasSpeaking: true,
      isOptional: optional,
      state: 'waiting_teacher',
      label: optional ? 'Optional · Waiting for teacher' : 'Waiting for teacher',
      maxScore: pendingSub.maxScore,
    };
  }

  // Fallback: check attempts if submission record wasn't linked yet
  const latestWithSpeaking = attempts
    .filter((a) => a.quizId === quiz.id)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0];
  if (latestWithSpeaking?.optionalSpeakingStatus === 'waiting_teacher') {
    return {
      hasSpeaking: true,
      isOptional: optional,
      state: 'waiting_teacher',
      label: optional ? 'Optional · Waiting for teacher' : 'Waiting for teacher',
      maxScore: latestWithSpeaking.optionalSpeakingMaxScore,
    };
  }
  if (
    latestWithSpeaking?.optionalSpeakingStatus === 'graded' &&
    typeof latestWithSpeaking.optionalSpeakingScore === 'number'
  ) {
    const sc = latestWithSpeaking.optionalSpeakingScore;
    const mx = latestWithSpeaking.optionalSpeakingMaxScore || 10;
    return {
      hasSpeaking: true,
      isOptional: optional,
      state: 'graded',
      label: optional ? `Optional · ${sc}/${mx}` : `${sc}/${mx}`,
      score: sc,
      maxScore: mx,
    };
  }

  return {
    hasSpeaking: true,
    isOptional: optional,
    state: 'not_done',
    label: optional ? 'Optional · Not done' : 'Required · Not done',
  };
}

export function normalizeLevelId(raw?: string): string {
  const clean = (raw || '').trim().toUpperCase();
  if (clean === 'B1+' || clean === 'B1P' || clean === 'LEVEL 4' || clean === 'L4') return 'B1P';
  if (clean === 'A1' || clean === 'LEVEL 1' || clean === 'L1') return 'A1';
  if (clean === 'A2' || clean === 'LEVEL 2' || clean === 'L2') return 'A2';
  if (clean === 'B1' || clean === 'LEVEL 3' || clean === 'L3') return 'B1';
  if (clean === 'B2' || clean === 'LEVEL 5' || clean === 'L5') return 'B2';
  if (clean === 'C1' || clean === 'LEVEL 6' || clean === 'L6') return 'C1';
  return clean || 'B2';
}

export function formatLevelDisplayCode(levelId?: string): string {
  const norm = normalizeLevelId(levelId);
  return norm === 'B1P' ? 'B1+' : norm;
}

export function isSameLevel(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return normalizeLevelId(a) === normalizeLevelId(b);
}

export function isPassageHeaderOnly(q: QuizQuestion): boolean {
  const norm = normalizeQuestionType(q.type);
  if (norm !== 'reading_set' && norm !== 'listening_set') return false;
  if (q.subQuestions && q.subQuestions.length > 0) return false;
  const hasAnswerKey =
    Boolean(q.correctLetter) ||
    Boolean(q.correctLetters && q.correctLetters.length > 0) ||
    Boolean(q.correctBoolean) ||
    Boolean(q.acceptedAnswers && q.acceptedAnswers.some((a) => a.trim().length > 0)) ||
    Boolean(q.matchingPairs && q.matchingPairs.length > 0) ||
    Boolean(q.correctOrder && q.correctOrder.length > 0);
  return !hasAnswerKey;
}

export function flattenQuizQuestions(questions: QuizQuestion[]): QuizQuestion[] {
  const passageByGroup = new Map<
    string,
    {
      passageText?: string;
      passageTitle?: string;
      transcript?: string;
      mediaUrl?: string;
      audioUrl?: string;
      maxPlays?: number;
    }
  >();

  for (const q of questions) {
    if (q.groupId && (q.passageText || q.transcript || q.mediaUrl || q.audioUrl)) {
      const existing = passageByGroup.get(q.groupId) || {};
      passageByGroup.set(q.groupId, {
        passageText: existing.passageText || q.passageText,
        passageTitle: existing.passageTitle || q.passageTitle,
        transcript: existing.transcript || q.transcript,
        mediaUrl: existing.mediaUrl || q.mediaUrl,
        audioUrl: existing.audioUrl || q.audioUrl,
        maxPlays: existing.maxPlays ?? q.maxPlays ?? q.playLimit,
      });
    }
  }

  const out: QuizQuestion[] = [];
  for (const q of questions) {
    const norm = normalizeQuestionType(q.type);
    if ((norm === 'reading_set' || norm === 'listening_set') && q.subQuestions && q.subQuestions.length > 0) {
      for (const sub of q.subQuestions) {
        out.push({
          ...sub,
          passageText: sub.passageText || q.passageText,
          passageTitle: sub.passageTitle || q.passageTitle,
          mediaUrl: sub.mediaUrl || q.mediaUrl,
          audioUrl: sub.audioUrl || q.audioUrl,
          maxPlays: sub.maxPlays ?? q.maxPlays ?? q.playLimit,
          playLimit: sub.playLimit ?? q.playLimit ?? q.maxPlays,
          transcript: sub.transcript || q.transcript,
          groupId: sub.groupId || q.groupId || q.id,
        });
      }
    } else if (
      isPassageHeaderOnly(q) &&
      q.groupId &&
      questions.some((other) => other.id !== q.id && other.groupId === q.groupId)
    ) {
      // Pure reading/listening passage header row whose passage is propagated to its group questions
      continue;
    } else {
      const groupMeta = q.groupId ? passageByGroup.get(q.groupId) : undefined;
      out.push(
        groupMeta
          ? {
              ...q,
              passageText: q.passageText || groupMeta.passageText,
              passageTitle: q.passageTitle || groupMeta.passageTitle,
              transcript: q.transcript || groupMeta.transcript,
              mediaUrl: q.mediaUrl || groupMeta.mediaUrl,
              audioUrl: q.audioUrl || groupMeta.audioUrl,
              maxPlays: q.maxPlays ?? groupMeta.maxPlays,
            }
          : q
      );
    }
  }
  return out;
}

export function computeQuizMaxPoints(questions: QuizQuestion[]): number {
  return flattenQuizQuestions(questions).reduce((sum, q) => {
    if (isNoScoreType(q.type) || isPassageHeaderOnly(q)) return sum;
    return sum + Math.max(0, Number(q.points) || 1);
  }, 0);
}

/**
 * Simple Levenshtein distance for optional small-typo tolerance (distance <= 1 for words >= 5 chars).
 */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function normalizeTextAnswer(val: string, ignoreCaseAndSpaces = true): string {
  const base = (val || '')
    .replace(/[’‘`´ʼ]/g, "'")
    .trim()
    .replace(/\.+$/, '')
    .trim();
  if (!ignoreCaseAndSpaces) return base;
  return base.toLowerCase().replace(/\s+/g, ' ');
}

function matchesAccepted(
  userRaw: string,
  alternatives: string[],
  typoTolerance = false,
  ignoreCaseAndSpaces = true
): boolean {
  const cleanUser = normalizeTextAnswer(userRaw, ignoreCaseAndSpaces);
  if (!cleanUser) return false;
  return alternatives.some((alt) => {
    const cleanAlt = normalizeTextAnswer(alt, ignoreCaseAndSpaces);
    if (!cleanAlt) return false;
    if (cleanUser === cleanAlt) return true;
    if (typoTolerance && cleanAlt.length >= 5 && levenshtein(cleanUser.toLowerCase(), cleanAlt.toLowerCase()) <= 1) {
      return true;
    }
    return false;
  });
}

export function getGapCount(q: QuizQuestion): number {
  const norm = normalizeQuestionType(q.type);
  if (norm === 'fill_blank') {
    const fromPrompt = (q.prompt.match(/___+/g) || []).length;
    const rawJoined = (q.acceptedAnswers || []).join('|');
    const fromAnswers = rawJoined.includes('||') ? rawJoined.split('||').length : 1;
    return Math.max(1, fromPrompt, fromAnswers);
  }
  if (norm === 'dropdown_gaps') {
    return Math.max(1, q.dropdownGaps?.length || (q.prompt.match(/\[\[\d+\]\]/g) || []).length);
  }
  return 1;
}

export function parseAcceptedGapGroups(acceptedAnswers?: string[]): string[][] {
  if (!acceptedAnswers || acceptedAnswers.length === 0) return [[]];
  if (acceptedAnswers.length === 1 && acceptedAnswers[0].includes('||')) {
    return acceptedAnswers[0]
      .split('||')
      .map((grp) => grp.split('|').map((s) => s.trim()).filter(Boolean));
  }
  if (acceptedAnswers.some((a) => a.includes('||'))) {
    return acceptedAnswers
      .join('|')
      .split('||')
      .map((grp) => grp.split('|').map((s) => s.trim()).filter(Boolean));
  }
  return [
    acceptedAnswers
      .flatMap((a) => a.split('|'))
      .map((s) => s.trim())
      .filter(Boolean),
  ];
}

/**
 * Deterministic shuffle seeded by string (so option order stays stable during a single attempt).
 */
export function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    seed ^= seedStr.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const j = Math.abs(seed) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function asString(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  return '';
}

function asStringArray(raw: unknown, splitChar = ','): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      } catch {
        // fallback below
      }
    }
    return trimmed.split(splitChar).map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function asStringMap(raw: unknown): Record<string, string> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      out[k] = String(v ?? '');
    }
    return out;
  }
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return asStringMap(parsed);
      }
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Grade a single question of any of the 16 Part 5B types.
 * Supports string, string[], or Record<string, string> answer formats cleanly.
 */
export function gradeSingleQuestion(
  q: QuizQuestion,
  rawAnswer: unknown,
  options?: { isOptional?: boolean }
): QuizAnswerRecord {
  const norm = normalizeQuestionType(q.type);
  const optional = options?.isOptional ?? isQuestionOptional(q);
  const maxPts = isNoScoreType(norm) ? 0 : Math.max(1, Number(q.points) || 1);
  const allowTypos = Boolean(q.typoTolerance || q.allowSmallTypos);
  const ignoreCase = q.ignoreCaseAndSpaces !== false;
  const baseMeta = {
    questionId: q.id,
    questionType: norm,
    maxPoints: maxPts,
    tags: q.tags || [],
    skill: q.skill,
    explanation: q.explanation,
    ...(optional ? { isOptional: true } : {}),
  };

  if (norm === 'poll' || isPassageHeaderOnly(q)) {
    const text = asString(rawAnswer).trim();
    return {
      ...baseMeta,
      maxPoints: 0,
      userAnswer: text || '(passage)',
      correctAnswer: 'Reading / Warm-up (no score)',
      isCorrect: true,
      pointsEarned: 0,
      status: 'Auto-graded',
    };
  }

  // Skipped optional question (including optional speaking): excluded from score & maxScore
  if (optional && !hasNonEmptyAnswerValue(rawAnswer)) {
    return {
      ...baseMeta,
      maxPoints: 0,
      userAnswer: '(skipped)',
      correctAnswer: 'Optional (skipped)',
      isCorrect: false,
      pointsEarned: 0,
      isOptional: true,
      skipped: true,
      needsTeacherReview: false,
      status: 'Skipped (optional)',
    };
  }

  if (norm === 'mcq') {
    const correct = (q.correctLetter || 'A').toUpperCase();
    const user = asString(rawAnswer).trim().toUpperCase();
    const isCorrect = user === correct;
    const correctIdx = LETTERS.indexOf(correct);
    const correctOptionText =
      q.options && correctIdx >= 0 && q.options[correctIdx]
        ? `${correct} (${q.options[correctIdx]})`
        : correct;
    return {
      ...baseMeta,
      userAnswer: user || '(no answer)',
      correctAnswer: correctOptionText,
      isCorrect,
      pointsEarned: isCorrect ? maxPts : 0,
      status: 'Auto-graded',
    };
  }

  if (norm === 'multi_select') {
    const correctSet = new Set((q.correctLetters || []).map((c) => c.trim().toUpperCase()));
    const userList = asStringArray(rawAnswer, ',').map((s) => s.toUpperCase());
    const userSet = new Set(userList);
    let correctPicked = 0;
    let wrongPicked = 0;
    userSet.forEach((l) => {
      if (correctSet.has(l)) correctPicked++;
      else wrongPicked++;
    });
    const exactMatch = correctPicked === correctSet.size && wrongPicked === 0 && correctSet.size > 0;
    let earned = 0;
    if (exactMatch) {
      earned = maxPts;
    } else if (q.partialCredit && correctSet.size > 0) {
      const ratio = Math.max(0, (correctPicked - wrongPicked) / correctSet.size);
      earned = Number((ratio * maxPts).toFixed(2));
    }
    return {
      ...baseMeta,
      userAnswer: userList.length ? userList.join(', ') : '(no answer)',
      correctAnswer: Array.from(correctSet).sort().join(', '),
      isCorrect: exactMatch,
      pointsEarned: earned,
      status: 'Auto-graded',
    };
  }

  if (norm === 'true_false') {
    const correct = (q.correctBoolean || 'TRUE').toUpperCase();
    const user = asString(rawAnswer).trim().toUpperCase();
    const isCorrect = user === correct;
    return {
      ...baseMeta,
      userAnswer: asString(rawAnswer).trim() || '(no answer)',
      correctAnswer: q.correctBoolean || 'True',
      isCorrect,
      pointsEarned: isCorrect ? maxPts : 0,
      status: 'Auto-graded',
    };
  }

  if (norm === 'fill_blank') {
    const groups = parseAcceptedGapGroups(q.acceptedAnswers);
    let userParts: string[];
    if (Array.isArray(rawAnswer)) {
      userParts = rawAnswer.map((x) => String(x ?? '').trim());
    } else {
      const str = asString(rawAnswer);
      userParts = groups.length > 1 ? str.split('||').map((s) => s.trim()) : [str.trim()];
    }
    let rightCount = 0;
    groups.forEach((alts, idx) => {
      if (matchesAccepted(userParts[idx] || '', alts, allowTypos, ignoreCase)) {
        rightCount++;
      }
    });
    const allRight = groups.length > 0 && rightCount === groups.length;
    const earned = allRight
      ? maxPts
      : q.partialCredit !== false && groups.length > 1
        ? Number(((rightCount / groups.length) * maxPts).toFixed(2))
        : 0;
    return {
      ...baseMeta,
      userAnswer: userParts.filter(Boolean).length ? userParts.join(' / ') : '(no answer)',
      correctAnswer: groups.map((g) => g.join(' or ')).join(' ; '),
      isCorrect: allRight,
      pointsEarned: earned,
      status: 'Auto-graded',
    };
  }

  if (norm === 'dropdown_gaps') {
    const gaps = q.dropdownGaps || [];
    const userParts = Array.isArray(rawAnswer)
      ? rawAnswer.map((x) => String(x ?? '').trim())
      : asString(rawAnswer).split('||').map((s) => s.trim());
    let rightCount = 0;
    gaps.forEach((g, idx) => {
      const target = g.correctOption || g.correct || g.options[0] || '';
      if (normalizeTextAnswer(userParts[idx] || '') === normalizeTextAnswer(target)) {
        rightCount++;
      }
    });
    const allRight = gaps.length > 0 && rightCount === gaps.length;
    const earned = allRight
      ? maxPts
      : q.partialCredit !== false && gaps.length > 0
        ? Number(((rightCount / gaps.length) * maxPts).toFixed(2))
        : 0;
    return {
      ...baseMeta,
      userAnswer: userParts.filter(Boolean).length ? userParts.join(' / ') : '(no answer)',
      correctAnswer: gaps.map((g) => g.correctOption || g.correct || '').join(' ; '),
      isCorrect: allRight,
      pointsEarned: earned,
      status: 'Auto-graded',
    };
  }

  if (norm === 'matching') {
    const pairs = q.matchingPairs || q.pairs || [];
    const parsedMap = asStringMap(rawAnswer);
    let rightCount = 0;
    pairs.forEach((p) => {
      if (normalizeTextAnswer(parsedMap[p.left] || '') === normalizeTextAnswer(p.right)) {
        rightCount++;
      }
    });
    const allRight = pairs.length > 0 && rightCount === pairs.length;
    const earned = allRight
      ? maxPts
      : q.partialCredit !== false && pairs.length > 0
        ? Number(((rightCount / pairs.length) * maxPts).toFixed(2))
        : 0;
    return {
      ...baseMeta,
      userAnswer: `${rightCount}/${pairs.length} pairs matched`,
      correctAnswer: pairs.map((p) => `${p.left} → ${p.right}`).join(' · '),
      isCorrect: allRight,
      pointsEarned: earned,
      status: 'Auto-graded',
    };
  }

  if (norm === 'ordering') {
    const expected = q.correctOrder || q.orderItems || [];
    const userOrder = Array.isArray(rawAnswer)
      ? rawAnswer.map((x) => String(x ?? '').trim()).filter(Boolean)
      : asStringArray(rawAnswer, ' ');
    const userJoined = normalizeTextAnswer(userOrder.join(' '));
    const expectedJoined = normalizeTextAnswer(expected.join(' '));
    const isCorrect = expected.length > 0 && userJoined === expectedJoined;
    let earned = isCorrect ? maxPts : 0;
    if (!isCorrect && q.partialCredit && expected.length > 0) {
      let inPlace = 0;
      expected.forEach((item, idx) => {
        if (normalizeTextAnswer(userOrder[idx] || '') === normalizeTextAnswer(item)) inPlace++;
      });
      earned = Number(((inPlace / expected.length) * maxPts).toFixed(2));
    }
    return {
      ...baseMeta,
      userAnswer: userOrder.length ? userOrder.join(' ') : '(no answer)',
      correctAnswer: expected.join(' '),
      isCorrect,
      pointsEarned: earned,
      status: 'Auto-graded',
    };
  }

  if (norm === 'categorise') {
    const items = q.categoriseItems || [];
    const parsedMap = asStringMap(rawAnswer);
    let rightCount = 0;
    items.forEach((it) => {
      if (normalizeTextAnswer(parsedMap[it.item] || '') === normalizeTextAnswer(it.category)) {
        rightCount++;
      }
    });
    const allRight = items.length > 0 && rightCount === items.length;
    const earned = allRight
      ? maxPts
      : q.partialCredit !== false && items.length > 0
        ? Number(((rightCount / items.length) * maxPts).toFixed(2))
        : 0;
    return {
      ...baseMeta,
      userAnswer: `${rightCount}/${items.length} sorted correctly`,
      correctAnswer: items.map((it) => `${it.item} → ${it.category}`).join(' · '),
      isCorrect: allRight,
      pointsEarned: earned,
      status: 'Auto-graded',
    };
  }

  if (norm === 'word_formation') {
    const alts = parseAcceptedGapGroups(q.acceptedAnswers)[0] || [];
    const userStr = asString(rawAnswer);
    const isCorrect = matchesAccepted(userStr, alts, allowTypos, ignoreCase);
    return {
      ...baseMeta,
      userAnswer: userStr.trim() || '(no answer)',
      correctAnswer: alts.join(' / '),
      isCorrect,
      pointsEarned: isCorrect ? maxPts : 0,
      status: 'Auto-graded',
    };
  }

  if (norm === 'error_correction') {
    const alts = parseAcceptedGapGroups(q.acceptedAnswers)[0] || [];
    const userStr = asString(rawAnswer);
    const cleanUser = normalizeTextAnswer(userStr, ignoreCase);
    const exactMatch = matchesAccepted(cleanUser, alts, allowTypos, ignoreCase);
    const containsFix =
      !exactMatch &&
      cleanUser.length > 0 &&
      alts.some((alt) => {
        const cleanAlt = normalizeTextAnswer(alt, ignoreCase);
        if (!cleanAlt) return false;
        const wrong = normalizeTextAnswer(q.wrongSegment || '', ignoreCase);
        return cleanUser.includes(cleanAlt) && (!wrong || !cleanUser.includes(wrong));
      });
    const isCorrect = exactMatch || containsFix;
    return {
      ...baseMeta,
      userAnswer: userStr.trim() || '(no answer)',
      correctAnswer: q.wrongSegment
        ? `${q.wrongSegment} → ${alts.join(' / ')}`
        : alts.join(' / '),
      isCorrect,
      pointsEarned: isCorrect ? maxPts : 0,
      status: 'Auto-graded',
    };
  }

  if (norm === 'short_answer') {
    const alts = parseAcceptedGapGroups(q.acceptedAnswers)[0] || [];
    const userStr = asString(rawAnswer);
    if (alts.length > 0) {
      const isCorrect = matchesAccepted(userStr, alts, true, true);
      return {
        ...baseMeta,
        userAnswer: userStr.trim() || '(no answer)',
        correctAnswer: alts.join(' / '),
        isCorrect,
        pointsEarned: isCorrect ? maxPts : 0,
        status: 'Auto-graded',
      };
    }
    return {
      ...baseMeta,
      userAnswer: userStr.trim() || '(no answer)',
      correctAnswer: 'Checked by Teacher Hein',
      isCorrect: false,
      pointsEarned: 0,
      needsTeacherReview: true,
      status: 'Waiting for teacher',
    };
  }

  // Writing / Speaking — goes to teacher marking queue
  const userStr = asString(rawAnswer);
  if (norm === 'speaking' && optional) {
    // Recorded optional speaking goes to teacher Marking Queue as a separate score — never lowers auto-graded %
    return {
      ...baseMeta,
      maxPoints: 0,
      userAnswer: userStr.trim() || '(skipped)',
      correctAnswer: 'Speaking (optional) · Waiting for teacher',
      isCorrect: false,
      pointsEarned: 0,
      isOptional: true,
      skipped: false,
      needsTeacherReview: true,
      status: 'Waiting for teacher',
    };
  }
  return {
    ...baseMeta,
    userAnswer: userStr.trim() || '(no answer)',
    correctAnswer: 'Waiting for Teacher Hein (rubric marked)',
    isCorrect: false,
    pointsEarned: 0,
    needsTeacherReview: true,
    status: 'Waiting for teacher',
  };
}

export function gradeAdvancedQuiz(
  quiz: Quiz,
  userAnswers: Record<string, unknown>,
  classId?: string,
  classDefaultSpeakingMode?: SpeakingMode
): {
  answers: QuizAnswerRecord[];
  score: number;
  maxScore: number;
  scorePct: number;
  hasTeacherReviewItems: boolean;
  teacherReviewNeeded: boolean;
  optionalSpeakingStatus: 'none' | 'not_done' | 'waiting_teacher';
  optionalSpeakingMaxScore?: number;
  xpEarned: number;
  stars: number;
  starsEarned: number;
} {
  const flat = flattenQuizQuestions(quiz.questions).filter(
    (q) => !isQuestionHiddenForStudent(q, quiz, classId, classDefaultSpeakingMode)
  );
  const answers = flat.map((q) =>
    gradeSingleQuestion(q, userAnswers[q.id] ?? '', {
      isOptional: isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode),
    })
  );

  // Separate optional speaking tracking so it never lowers auto-graded % or blocks "Done"
  const optionalSpeakingQuestions = flat.filter(
    (q) => isSpeakingQuestion(q) && isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode)
  );
  const answeredOptionalSpeaking = answers.filter(
    (a) => a.questionType === 'speaking' && a.isOptional && !a.skipped
  );
  const optionalSpeakingStatus: 'none' | 'not_done' | 'waiting_teacher' =
    optionalSpeakingQuestions.length === 0
      ? 'none'
      : answeredOptionalSpeaking.length > 0
        ? 'waiting_teacher'
        : 'not_done';
  const optionalSpeakingMaxScore =
    optionalSpeakingQuestions.length > 0
      ? optionalSpeakingQuestions.reduce((sum, q) => sum + Math.max(1, Number(q.points) || 10), 0)
      : undefined;

  // Required teacher-review items (e.g. Writing or Required Speaking) — optional speaking does NOT block Done
  const hasRequiredTeacherReview = answers.some(
    (a) => a.needsTeacherReview && !(a.isOptional && a.questionType === 'speaking')
  );

  // Auto-graded / scored items: exclude skipped optional questions & optional speaking
  const countedAnswers = answers.filter(
    (a) => !a.skipped && !(a.isOptional && a.questionType === 'speaking')
  );
  const score = Number(countedAnswers.reduce((s, a) => s + (a.pointsEarned || 0), 0).toFixed(2));
  const autoGradableMax = countedAnswers
    .filter((a) => !a.needsTeacherReview)
    .reduce((s, a) => s + (a.maxPoints || 0), 0);
  const totalCountedMax = countedAnswers.reduce((s, a) => s + (a.maxPoints || 0), 0);
  const effectiveMaxScore = autoGradableMax > 0 ? autoGradableMax : totalCountedMax;
  const scorePct =
    effectiveMaxScore > 0 ? Math.min(100, Math.round((score / effectiveMaxScore) * 100)) : 100;
  const stars = scorePct >= 90 ? 3 : scorePct >= 70 ? 2 : scorePct >= 40 ? 1 : 0;
  const xpEarned = Math.max(10, Math.round(score * 10 + stars * 15));

  return {
    answers,
    score,
    maxScore: Math.max(1, effectiveMaxScore || 1),
    scorePct,
    hasTeacherReviewItems: hasRequiredTeacherReview,
    teacherReviewNeeded: hasRequiredTeacherReview,
    optionalSpeakingStatus,
    ...(optionalSpeakingMaxScore ? { optionalSpeakingMaxScore } : {}),
    xpEarned,
    stars,
    starsEarned: stars,
  };
}

/**
 * Extracts a staff-only QuizKeyDocument for `quizKeys/{quizId}`.
 */
export function extractQuizKeyDocument(quiz: Quiz): QuizKeyDocument {
  const keysByQuestionId: QuizKeyDocument['keysByQuestionId'] = {};
  for (const q of flattenQuizQuestions(quiz.questions)) {
    const pairs = q.matchingPairs || q.pairs;
    const orderItems = q.correctOrder || q.orderItems;
    keysByQuestionId[q.id] = {
      ...(q.correctLetter ? { correctLetter: q.correctLetter } : {}),
      ...(q.correctLetters?.length ? { correctLetters: q.correctLetters } : {}),
      ...(q.correctBoolean ? { correctBoolean: q.correctBoolean } : {}),
      ...(q.acceptedAnswers?.length ? { acceptedAnswers: q.acceptedAnswers } : {}),
      ...(q.dropdownGaps?.length ? { dropdownGaps: q.dropdownGaps } : {}),
      ...(pairs?.length ? { pairs } : {}),
      ...(orderItems?.length ? { orderItems } : {}),
      ...(q.categoriseItems?.length ? { categoriseItems: q.categoriseItems } : {}),
      ...(q.wrongSegment ? { wrongSegment: q.wrongSegment } : {}),
      ...(q.explanation ? { explanation: q.explanation } : {}),
      ...(q.transcript ? { transcript: q.transcript } : {}),
    };
  }
  return {
    quizId: quiz.id,
    levelId: quiz.levelId,
    teacherIds: quiz.teacherIds || [],
    keysByQuestionId,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Make Version B of a quiz by shuffling question order and MCQ option letters cleanly.
 */
export function buildVersionBQuiz(source: Quiz): Omit<Quiz, 'id' | 'createdAt' | 'updatedAt'> {
  const seed = `${source.id}_vB_${Date.now()}`;
  const transformed: QuizQuestion[] = deterministicShuffle(source.questions, seed).map((q, idx) => {
    const norm = normalizeQuestionType(q.type);
    if (norm === 'mcq' && q.options && q.options.length >= 2 && q.correctLetter) {
      const correctIdx = LETTERS.indexOf(q.correctLetter.toUpperCase());
      const indexed = q.options.map((text, i) => ({ text, isCorrect: i === correctIdx }));
      const shuffled = deterministicShuffle(indexed, `${seed}_${idx}`);
      const newCorrectIdx = Math.max(0, shuffled.findIndex((item) => item.isCorrect));
      return {
        ...q,
        id: `${q.id}_vb`,
        options: shuffled.map((item) => item.text),
        correctLetter: LETTERS[newCorrectIdx] as QuizQuestion['correctLetter'],
      };
    }
    return { ...q, id: `${q.id}_vb` };
  });

  return {
    ...source,
    title: `${source.title} (Version B)`,
    versionLabel: 'Version B',
    questions: transformed,
    published: false,
    status: 'Draft',
  };
}

// ==========================================
// CSV / Google Sheet Parser (28-column Heinfinity format)
// ==========================================

export function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === '\t') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

export interface ParsedSheetQuestionsResult {
  questions: QuestionBankItem[];
  items: QuestionBankItem[];
  errors: { rowNumber: number; message: string }[];
}

export function parseQuestionCsvOrSheet(
  rawText: string,
  defaults: Partial<{
    levelId: string;
    unitNumber: number;
    skill: QuestionSkill;
    authorUid: string;
    authorName: string;
  }> = {}
): ParsedSheetQuestionsResult {
  const rows = parseCsvRows(rawText);
  if (rows.length < 2) {
    return {
      questions: [],
      items: [],
      errors: rawText.trim()
        ? [{ rowNumber: 1, message: 'Paste a header row plus at least one question row.' }]
        : [],
    };
  }

  const header = rows[0].map((h) => h.toLowerCase().trim());
  const colIdx = (name: string) => header.indexOf(name);
  const now = new Date().toISOString();

  const flatQuestions: QuestionBankItem[] = [];
  const errors: { rowNumber: number; message: string }[] = [];

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const get = (name: string) => {
      const i = colIdx(name);
      return i >= 0 ? (cells[i] || '').trim() : '';
    };

    const rawType = get('type');
    const prompt = get('question');
    if (!prompt && !get('passage_or_transcript')) continue;

    const normType = normalizeQuestionType(rawType || 'mcq');
    const optList = ['option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f']
      .map((k) => get(k))
      .filter(Boolean);

    const correctRaw = get('correct');
    const acceptedRaw = get('accepted_answers');
    const points = Math.max(0, Number(get('points')) || (isNoScoreType(normType) ? 0 : 1));
    const partialCredit = ['yes', 'true', '1'].includes(get('partial_credit').toLowerCase());
    const levelId = normalizeLevelId(get('level') || defaults.levelId || 'B2');
    const rawUnitStr = get('unit');
    const unitNumber =
      rawUnitStr !== '' && !Number.isNaN(Number(rawUnitStr))
        ? Math.max(0, Number(rawUnitStr))
        : (defaults.unitNumber ?? 1);
    const lessonCode = get('lesson_code') || undefined;
    const skill = (get('skill') || defaults.skill || 'Grammar') as QuestionSkill;
    const rawDiff = get('difficulty').toLowerCase();
    const difficulty: QuestionDifficulty =
      rawDiff === 'easy' ? 'Easy' : rawDiff === 'hard' ? 'Hard' : 'Medium';
    const tags = get('tags')
      ? get('tags')
          .split(/[;,]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    if (normType === 'mcq') {
      const letter = correctRaw.toUpperCase();
      const idx = LETTERS.indexOf(letter);
      if (optList.length < 2) {
        errors.push({ rowNumber: r + 1, message: `Row ${r + 1}: Multiple choice needs at least 2 options.` });
        continue;
      }
      if (idx < 0 || idx >= optList.length) {
        errors.push({
          rowNumber: r + 1,
          message: `Row ${r + 1}: Correct answer "${correctRaw}" does not match available options (${optList.length}).`,
        });
        continue;
      }
    }

    const qId = get('question_id') || `q_imp_${Date.now()}_${r}`;
    const passageOrTranscript = get('passage_or_transcript');
    const item: QuestionBankItem = {
      id: qId,
      setTitle: get('set_title') || `${formatLevelDisplayCode(levelId)} Unit ${unitNumber} ${skill}`,
      levelId,
      unitNumber,
      lessonCode,
      skill,
      type: normType,
      groupId: get('group_id') || undefined,
      passageText: normType !== 'listening_set' && passageOrTranscript ? passageOrTranscript : undefined,
      transcript: normType === 'listening_set' && passageOrTranscript ? passageOrTranscript : undefined,
      prompt: prompt || 'Read the passage and answer the questions.',
      points,
      partialCredit,
      timeLimitSec: Number(get('time_limit_sec')) || undefined,
      maxPlays: Number(get('max_plays')) || undefined,
      playLimit: Number(get('max_plays')) || undefined,
      wordLimit: get('word_limit') || undefined,
      rubricName: get('rubric') || undefined,
      mediaUrl: get('media_url') || undefined,
      hint: get('hint') || undefined,
      explanation: get('explanation') || undefined,
      tags,
      difficulty,
      status: 'Approved',
      authorUid: defaults.authorUid || '',
      authorName: defaults.authorName || 'Teacher Hein',
      createdAt: now,
      updatedAt: now,
    };

    if (normType === 'mcq' || normType === 'poll') {
      item.options = optList;
      if (normType === 'mcq') {
        item.correctLetter = correctRaw.toUpperCase() as QuizQuestion['correctLetter'];
      } else if (rawType.toLowerCase().includes('cloud')) {
        item.pollMode = 'wordcloud';
      }
    } else if (normType === 'multi_select') {
      item.options = optList;
      item.correctLetters = correctRaw
        .split(/[,;\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
    } else if (normType === 'true_false') {
      const val = correctRaw.toUpperCase();
      if (rawType.toLowerCase().includes('ng') || val === 'NOT GIVEN') {
        item.includeNotGiven = true;
      }
      item.correctBoolean =
        val === 'FALSE' ? 'False' : val === 'NOT GIVEN' ? 'Not given' : 'True';
    } else if (normType === 'fill_blank' || normType === 'word_formation' || normType === 'short_answer') {
      item.acceptedAnswers = acceptedRaw ? [acceptedRaw] : correctRaw ? [correctRaw] : [];
      if (normType === 'word_formation') {
        const m = prompt.match(/\(([A-Z\s-]+)\)\s*$/);
        if (m) item.baseWord = m[1].trim();
      }
    } else if (normType === 'error_correction') {
      item.wrongSegment = correctRaw || undefined;
      item.acceptedAnswers = acceptedRaw ? [acceptedRaw] : [];
    } else if (normType === 'matching') {
      const pairs = optList
        .map((entry) => {
          const [left, right] = entry.split('=>').map((s) => s.trim());
          return left && right ? { left, right } : null;
        })
        .filter((p): p is MatchingPair => Boolean(p));
      item.matchingPairs = pairs;
      item.pairs = pairs;
    } else if (normType === 'categorise') {
      const cItems = optList
        .map((entry) => {
          const [it, category] = entry.split('=>').map((s) => s.trim());
          return it && category ? { item: it, category } : null;
        })
        .filter((p): p is CategoriseItem => Boolean(p));
      item.categoriseItems = cItems;
      item.categories = Array.from(new Set(cItems.map((c) => c.category)));
    } else if (normType === 'ordering') {
      item.correctOrder = optList;
      item.orderItems = optList;
    } else if (normType === 'dropdown_gaps') {
      const gaps: DropdownGapSpec[] = optList.map((entry, gIdx) => {
        const opts = entry.split('|').map((s) => s.trim()).filter(Boolean);
        const ans = (acceptedRaw.split('||')[gIdx] || opts[0] || '').trim();
        return { options: opts, correct: ans, correctOption: ans };
      });
      item.dropdownGaps = gaps;
    }

    flatQuestions.push(item);
  }

  return { questions: flatQuestions, items: flatQuestions, errors };
}

export function exportQuestionsToCsv(questions: QuestionBankItem[]): string {
  const headers = [
    'question_id',
    'set_title',
    'level',
    'unit',
    'lesson_code',
    'skill',
    'type',
    'group_id',
    'passage_or_transcript',
    'question',
    'option_A',
    'option_B',
    'option_C',
    'option_D',
    'option_E',
    'option_F',
    'correct',
    'accepted_answers',
    'points',
    'partial_credit',
    'time_limit_sec',
    'max_plays',
    'word_limit',
    'rubric',
    'media_url',
    'hint',
    'explanation',
    'tags',
    'difficulty',
  ];

  const esc = (v: unknown) => {
    const s = String(v ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [headers.join(',')];
  for (const q of questions) {
    const norm = normalizeQuestionType(q.type);
    const pairs = q.matchingPairs || q.pairs;
    const order = q.correctOrder || q.orderItems;
    let opts: string[] = q.options || [];
    if (norm === 'matching' && pairs) {
      opts = pairs.map((p) => `${p.left} => ${p.right}`);
    } else if (norm === 'categorise' && q.categoriseItems) {
      opts = q.categoriseItems.map((c) => `${c.item} => ${c.category}`);
    } else if (norm === 'ordering' && order) {
      opts = order;
    } else if (norm === 'dropdown_gaps' && q.dropdownGaps) {
      opts = q.dropdownGaps.map((g) => (g.options || []).join('|'));
    }

    let correct = '';
    if (norm === 'mcq') correct = q.correctLetter || '';
    else if (norm === 'multi_select') correct = (q.correctLetters || []).join(',');
    else if (norm === 'true_false') correct = q.correctBoolean || '';
    else if (norm === 'error_correction') correct = q.wrongSegment || '';

    const accepted =
      norm === 'dropdown_gaps' && q.dropdownGaps
        ? q.dropdownGaps.map((g) => g.correctOption || g.correct || '').join('||')
        : (q.acceptedAnswers || []).join('|');

    const row = [
      q.id,
      q.setTitle || `${formatLevelDisplayCode(q.levelId)} Unit ${q.unitNumber} ${q.skill}`,
      formatLevelDisplayCode(q.levelId),
      q.unitNumber,
      q.lessonCode || '',
      q.skill,
      norm === 'mcq' ? 'multiple_choice' : norm === 'reading_set' ? 'reading_passage' : norm === 'listening_set' ? 'listening_audio' : norm,
      q.groupId || '',
      q.passageText || q.transcript || '',
      q.prompt,
      opts[0] || '',
      opts[1] || '',
      opts[2] || '',
      opts[3] || '',
      opts[4] || '',
      opts[5] || '',
      correct,
      accepted,
      q.points,
      q.partialCredit ? 'yes' : '',
      q.timeLimitSec || '',
      q.playLimit || q.maxPlays || '',
      q.wordLimit || '',
      q.rubricName || '',
      q.mediaUrl || q.audioUrl || q.imageUrl || '',
      q.hint || '',
      q.explanation || '',
      (q.tags || []).join(';'),
      (q.difficulty || 'medium').toLowerCase(),
    ];
    lines.push(row.map(esc).join(','));
  }

  return lines.join('\n');
}

// ==========================================
// Part 5B (B5): Results, Question Analysis & Mastery Analytics
// ==========================================

export interface QuestionAnalysisRow {
  questionId: string;
  prompt: string;
  type: QuestionType;
  attemptsCount: number;
  totalAttempts: number;
  correctCount: number;
  correctPct: number;
  mostChosenWrong: string;
  mostChosenWrongOption: string;
  possiblyFaulty: boolean;
}

export function computeQuestionAnalysis(quiz: Quiz, attempts: QuizAttempt[]): QuestionAnalysisRow[] {
  const flat = flattenQuizQuestions(quiz.questions);
  const quizAttempts = attempts.filter((a) => a.quizId === quiz.id);

  return flat.map((q) => {
    const records = quizAttempts
      .map((a) => a.answers.find((ans) => ans.questionId === q.id))
      .filter((r): r is QuizAnswerRecord => Boolean(r));

    const attemptsCount = records.length;
    const correctCount = records.filter((r) => r.isCorrect).length;
    const correctPct = attemptsCount > 0 ? Math.round((correctCount / attemptsCount) * 100) : 0;

    const wrongCounts: Record<string, number> = {};
    records
      .filter((r) => !r.isCorrect && r.userAnswer && r.userAnswer !== '(no answer)')
      .forEach((r) => {
        wrongCounts[r.userAnswer] = (wrongCounts[r.userAnswer] || 0) + 1;
      });
    const sortedWrong = Object.entries(wrongCounts).sort((a, b) => b[1] - a[1]);
    const mostChosenWrongOption = sortedWrong[0] ? `${sortedWrong[0][0]} (${sortedWrong[0][1]}×)` : '';

    return {
      questionId: q.id,
      prompt: q.prompt,
      type: q.type,
      attemptsCount,
      totalAttempts: attemptsCount,
      correctCount,
      correctPct,
      mostChosenWrong: mostChosenWrongOption || '—',
      mostChosenWrongOption,
      possiblyFaulty: attemptsCount >= 2 && correctPct < 35 && !isTeacherCheckedType(q.type) && !isNoScoreType(q.type),
    };
  });
}

export interface MasteryBucketRow {
  label: string;
  tag: string;
  pct: number;
  earned: number;
  possible: number;
  count: number;
}

export interface StudentMasterySummary {
  studentId: string;
  bySkill: MasteryBucketRow[];
  byTag: MasteryBucketRow[];
  weakTags: MasteryBucketRow[];
}

export function computeStudentMastery(
  studentId: string,
  quizzes: Quiz[],
  attempts: QuizAttempt[]
): StudentMasterySummary {
  const mine = attempts.filter((a) => a.studentId === studentId);
  const quizMap = new Map(quizzes.map((q) => [q.id, q]));

  const skillAcc: Record<string, { earned: number; max: number; count: number }> = {};
  const tagAcc: Record<string, { earned: number; max: number; count: number }> = {};

  for (const att of mine) {
    const qz = quizMap.get(att.quizId);
    const flatQs = qz ? flattenQuizQuestions(qz.questions) : [];
    const qLookup = new Map(flatQs.map((q) => [q.id, q]));

    for (const ans of att.answers) {
      const qObj = qLookup.get(ans.questionId);
      const skill = ans.skill || qObj?.skill || att.skill || qz?.skill || 'Grammar';
      const maxP = ans.maxPoints || qObj?.points || 1;
      if (maxP <= 0) continue;

      if (!skillAcc[skill]) skillAcc[skill] = { earned: 0, max: 0, count: 0 };
      skillAcc[skill].earned += ans.pointsEarned || 0;
      skillAcc[skill].max += maxP;
      skillAcc[skill].count += 1;

      const tags = ans.tags?.length ? ans.tags : qObj?.tags || [];
      for (const t of tags) {
        if (!tagAcc[t]) tagAcc[t] = { earned: 0, max: 0, count: 0 };
        tagAcc[t].earned += ans.pointsEarned || 0;
        tagAcc[t].max += maxP;
        tagAcc[t].count += 1;
      }
    }
  }

  const bySkill: MasteryBucketRow[] = Object.entries(skillAcc)
    .map(([label, v]) => ({
      label,
      tag: label,
      pct: v.max > 0 ? Math.round((v.earned / v.max) * 100) : 0,
      earned: Number(v.earned.toFixed(1)),
      possible: Number(v.max.toFixed(1)),
      count: v.count,
    }))
    .sort((a, b) => b.pct - a.pct);

  const byTag: MasteryBucketRow[] = Object.entries(tagAcc)
    .map(([label, v]) => ({
      label,
      tag: label,
      pct: v.max > 0 ? Math.round((v.earned / v.max) * 100) : 0,
      earned: Number(v.earned.toFixed(1)),
      possible: Number(v.max.toFixed(1)),
      count: v.count,
    }))
    .sort((a, b) => a.pct - b.pct);

  const weakTags = byTag.filter((t) => t.pct < 70).slice(0, 6);

  return { studentId, bySkill, byTag, weakTags };
}

export interface HeatmapCell {
  unitNumber: number;
  skill: QuestionSkill;
  avgPct: number | null;
  count: number;
}

export interface ClassMasteryHeatmapData {
  levelId: string;
  units: number[];
  skills: QuestionSkill[];
  cells: HeatmapCell[];
}

export const MASTERY_SKILLS: QuestionSkill[] = [
  'Grammar',
  'Vocabulary',
  'Reading',
  'Listening',
  'Writing',
  'Speaking',
  'Pronunciation',
];

export function computeClassMasteryHeatmap(
  levelId: string,
  quizzes: Quiz[],
  attempts: QuizAttempt[],
  unitProgress: UnitProgress[] = []
): ClassMasteryHeatmapData {
  const quizMap = new Map(quizzes.map((q) => [q.id, q]));
  const buckets: Record<string, { sum: number; count: number }> = {};

  for (const att of attempts) {
    if (levelId && att.levelId !== levelId) continue;
    const qz = quizMap.get(att.quizId);
    const unit = att.unitNumber || qz?.unitNumber || 1;
    const flatQs = qz ? flattenQuizQuestions(qz.questions) : [];
    const qLookup = new Map(flatQs.map((q) => [q.id, q]));

    // Aggregate per question skill if available, otherwise fallback to attempt/quiz skill
    let usedPerQuestion = false;
    for (const ans of att.answers) {
      const qObj = qLookup.get(ans.questionId);
      const sk = (ans.skill || qObj?.skill) as QuestionSkill | undefined;
      const maxP = ans.maxPoints || qObj?.points || 1;
      if (sk && MASTERY_SKILLS.includes(sk) && maxP > 0 && !ans.needsTeacherReview) {
        const key = `${unit}_${sk}`;
        if (!buckets[key]) buckets[key] = { sum: 0, count: 0 };
        buckets[key].sum += Math.round(((ans.pointsEarned || 0) / maxP) * 100);
        buckets[key].count += 1;
        usedPerQuestion = true;
      }
    }

    if (!usedPerQuestion) {
      const skill = att.skill || qz?.skill || 'Grammar';
      const targetSkill = MASTERY_SKILLS.includes(skill) ? skill : 'Grammar';
      const key = `${unit}_${targetSkill}`;
      if (!buckets[key]) buckets[key] = { sum: 0, count: 0 };
      buckets[key].sum += att.scorePct;
      buckets[key].count += 1;
    }
  }

  for (const up of unitProgress) {
    if (levelId && up.levelId !== levelId) continue;
    const key = `${up.unit}_Grammar`;
    if (!buckets[key]) buckets[key] = { sum: 0, count: 0 };
    buckets[key].sum += up.bestScorePct;
    buckets[key].count += 1;
  }

  const units = Array.from(
    new Set([
      1,
      2,
      3,
      ...Object.keys(buckets).map((k) => Number(k.split('_')[0]) || 1),
    ])
  ).sort((a, b) => a - b);

  const cells: HeatmapCell[] = [];
  for (const u of units) {
    for (const sk of MASTERY_SKILLS) {
      const b = buckets[`${u}_${sk}`];
      cells.push({
        unitNumber: u,
        skill: sk,
        avgPct: b && b.count > 0 ? Math.round(b.sum / b.count) : null,
        count: b ? b.count : 0,
      });
    }
  }

  return {
    levelId,
    units,
    skills: MASTERY_SKILLS,
    cells,
  };
}

export function exportHeatmapCsv(levelId: string, heatmap: ClassMasteryHeatmapData): string {
  const header = ['Level', 'Unit', ...heatmap.skills].join(',');
  const lines = heatmap.units.map((u) => {
    const vals = heatmap.skills.map((sk) => {
      const cell = heatmap.cells.find((c) => c.unitNumber === u && c.skill === sk);
      return cell && cell.avgPct !== null ? `${cell.avgPct}%` : '';
    });
    return [levelId, `Unit ${u}`, ...vals].join(',');
  });
  return [header, ...lines].join('\n');
}

export function getStudentsForAnalytics(users: UserProfile[], studentIds?: string[]): UserProfile[] {
  const students = users.filter((u) => u.role === 'student');
  if (!studentIds || studentIds.length === 0) return students;
  const set = new Set(studentIds);
  return students.filter((s) => set.has(s.uid));
}
