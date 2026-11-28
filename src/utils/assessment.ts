import {
  AttendanceRecord,
  CourseWeights,
  Grade,
  Quiz,
  QuizAnswerRecord,
  QuizQuestion,
  RubricConfig,
  RubricCriterion,
  UnitProgress,
} from '../types/hq';

export const DEFAULT_SPEAKING_CRITERIA: RubricCriterion[] = [
  {
    key: 'fluency',
    label: 'Fluency',
    maxPoints: 5,
    description: 'Natural pace, linking ideas smoothly without long pauses.',
  },
  {
    key: 'grammar',
    label: 'Grammar',
    maxPoints: 5,
    description: 'Accurate sentence structure and appropriate tense control.',
  },
  {
    key: 'vocabulary',
    label: 'Vocabulary',
    maxPoints: 5,
    description: 'Topic-appropriate collocations, phrasing, and expressive range.',
  },
  {
    key: 'pronunciation',
    label: 'Pronunciation',
    maxPoints: 5,
    description: 'Clear word stress, sentence rhythm, and intelligibility.',
  },
];

export const DEFAULT_WRITING_CRITERIA: RubricCriterion[] = [
  {
    key: 'content',
    label: 'Content',
    maxPoints: 5,
    description: 'Fully answers the prompt with clear, relevant ideas and examples.',
  },
  {
    key: 'organisation',
    label: 'Organisation',
    maxPoints: 5,
    description: 'Logical paragraph flow, topic sentences, and cohesive linkers.',
  },
  {
    key: 'language',
    label: 'Language',
    maxPoints: 5,
    description: 'Range of natural vocabulary and varied grammatical structures.',
  },
  {
    key: 'accuracy',
    label: 'Accuracy',
    maxPoints: 5,
    description: 'Spelling, punctuation, agreement, and clean grammar control.',
  },
];

export const DEFAULT_WEIGHTS: CourseWeights = {
  continuous: 30,
  progressTests: 20,
  midterm: 20,
  final: 30,
};

export const DEFAULT_CANDO_BY_LEVEL: Record<string, string[]> = {
  A1: [
    'Introduce myself, my hometown, and daily routine clearly.',
    'Ask and answer simple questions about prices, times, and plans.',
    'Write short messages and fill in basic personal forms accurately.',
    'Understand slow, clear everyday speech on familiar topics.',
  ],
  A2: [
    'Describe past trips, experiences, and future ambitions in connected sentences.',
    'Handle everyday conversations in shops, cafes, and online meetings.',
    'Write clear short emails and 100-word reflections using past & future tenses.',
    'Follow main points of clear audio announcements and short articles.',
  ],
  B1: [
    'Express and justify personal opinions in small-group English discussions.',
    'Narrate stories and workplace situations with appropriate tense control.',
    'Write structured 180-word essays and formal/informal emails.',
    'Understand the main ideas of podcasts, presentations, and standard news.',
  ],
  B1P: [
    'Speak continuously for 2+ minutes with minimal hesitation on familiar themes.',
    'Use conditionals, passive voice, and modal verbs accurately in context.',
    'Summarize short talks and write balanced advantage/disadvantage paragraphs.',
    'Clarify misunderstandings naturally in live interactive sessions.',
  ],
  B2: [
    'Debate complex topics spontaneously with natural idioms and clear stance.',
    'Control narrative tenses, mixed conditionals, and multi-word verbs accurately.',
    'Write well-organized 250-word essays, reviews, and persuasive reports.',
    'Follow fast-paced lectures, interviews, and nuanced opinion articles.',
    'Self-correct pronunciation stress and intonation during extended speaking.',
  ],
  C1: [
    'Deliver fluent, structured answers on abstract global and professional issues.',
    'Write cohesive academic and professional essays with precise lexical resource.',
    'Synthesize arguments from complex academic texts and spoken debates.',
    'Communicate flexibly and persuasively in international professional settings.',
  ],
};

export function getDefaultRubricForLevel(levelId: string): RubricConfig {
  const clean = levelId.toUpperCase();
  return {
    id: `rubric_${clean}`,
    levelId: clean,
    speakingCriteria: DEFAULT_SPEAKING_CRITERIA.map((c) => ({ ...c })),
    writingCriteria: DEFAULT_WRITING_CRITERIA.map((c) => ({ ...c })),
    weights: { ...DEFAULT_WEIGHTS },
    passMarkPct: 60,
    minAttendancePct: 75,
    canDoStatements: DEFAULT_CANDO_BY_LEVEL[clean] || DEFAULT_CANDO_BY_LEVEL.B2,
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export interface ParsedQuizResult {
  questions: QuizQuestion[];
  errors: { line: number; text: string; reason: string }[];
}

/**
 * Section G exact parser:
 * - MCQ: `question | A | B | C | D | correct letter`
 * - Gap-fill: `question with ___ | answer1/answer2`
 */
export function parseQuizLines(rawText: string): ParsedQuizResult {
  const lines = rawText.split(/\r?\n/);
  const questions: QuizQuestion[] = [];
  const errors: { line: number; text: string; reason: string }[] = [];

  lines.forEach((rawLine, index) => {
    const lineNum = index + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) return;

    const parts = trimmed.split('|').map((p) => p.trim());

    if (parts.length === 6) {
      const [prompt, optA, optB, optC, optD, rawLetter] = parts;
      const letter = rawLetter.toUpperCase();
      if (!prompt || !optA || !optB || !optC || !optD) {
        errors.push({
          line: lineNum,
          text: trimmed,
          reason: 'MCQ requires a question and all 4 options (A, B, C, D).',
        });
        return;
      }
      if (!['A', 'B', 'C', 'D'].includes(letter)) {
        errors.push({
          line: lineNum,
          text: trimmed,
          reason: `Correct letter must be A, B, C, or D (got "${rawLetter}").`,
        });
        return;
      }
      questions.push({
        id: `q_${questions.length + 1}`,
        type: 'mcq',
        prompt,
        options: [optA, optB, optC, optD],
        correctLetter: letter as 'A' | 'B' | 'C' | 'D',
        points: 1,
      });
    } else if (parts.length === 2) {
      const [prompt, rawAnswers] = parts;
      const acceptedAnswers = rawAnswers
        .split('/')
        .map((a) => a.trim())
        .filter(Boolean);
      if (!prompt || acceptedAnswers.length === 0) {
        errors.push({
          line: lineNum,
          text: trimmed,
          reason: 'Gap-fill requires a prompt and at least one accepted answer.',
        });
        return;
      }
      questions.push({
        id: `q_${questions.length + 1}`,
        type: 'gap',
        prompt,
        acceptedAnswers,
        points: 1,
      });
    } else {
      errors.push({
        line: lineNum,
        text: trimmed,
        reason:
          'Use 6 pipe-separated parts for MCQ (`Q | A | B | C | D | letter`) or 2 parts for Gap-fill (`Q with ___ | ans1/ans2`).',
      });
    }
  });

  return { questions, errors };
}

export function gradeQuiz(
  quiz: Quiz,
  userAnswers: Record<string, string>
): {
  answers: QuizAnswerRecord[];
  score: number;
  maxScore: number;
  scorePct: number;
} {
  let score = 0;
  let maxScore = 0;
  const answers: QuizAnswerRecord[] = quiz.questions.map((q) => {
    const pts = q.points || 1;
    maxScore += pts;
    const rawUser = (userAnswers[q.id] || '').trim();

    if (q.type === 'mcq') {
      const correct = (q.correctLetter || 'A').toUpperCase();
      const isCorrect = rawUser.toUpperCase() === correct;
      if (isCorrect) score += pts;
      return {
        questionId: q.id,
        userAnswer: rawUser.toUpperCase() || '(no answer)',
        correctAnswer: correct,
        isCorrect,
        pointsEarned: isCorrect ? pts : 0,
      };
    }

    const accepted = (q.acceptedAnswers || []).map((a) => a.trim().toLowerCase());
    const normalized = rawUser.toLowerCase().replace(/\s+/g, ' ');
    const isCorrect = normalized.length > 0 && accepted.includes(normalized);
    if (isCorrect) score += pts;
    return {
      questionId: q.id,
      userAnswer: rawUser || '(no answer)',
      correctAnswer: (q.acceptedAnswers || []).join(' / '),
      isCorrect,
      pointsEarned: isCorrect ? pts : 0,
    };
  });

  const scorePct = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  return { answers, score, maxScore, scorePct };
}

export function getScoreTone(pct: number): 'green' | 'gold' | 'red' {
  if (pct >= 80) return 'green';
  if (pct >= 60) return 'gold';
  return 'red';
}

export function getGradeLabel(pct: number, passMarkPct = 60): string {
  if (pct >= 85) return 'Distinction';
  if (pct >= 72) return 'Merit';
  if (pct >= passMarkPct) return 'Pass';
  return 'In Progress';
}

export function generateCertificateId(levelId: string): string {
  const year = new Date().getFullYear();
  const cleanLevel = levelId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'GEN';
  const num = Math.floor(1000 + Math.random() * 9000);
  return `HE-CERT-${year}-${cleanLevel}-${num}`;
}

export interface StudentGradeSummary {
  continuousPct: number | null;
  progressTestsPct: number | null;
  midtermPct: number | null;
  finalPct: number | null;
  weightedTotalPct: number;
  attendancePct: number;
  finalMarked: boolean;
  passed: boolean;
  certificateEligible: boolean;
  gradeLabel: string;
  speakingRubricAvg: Record<string, number>;
  writingRubricAvg: Record<string, number>;
  counts: {
    continuous: number;
    progressTests: number;
    midterm: number;
    final: number;
  };
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return Math.round(nums.reduce((s, v) => s + v, 0) / nums.length);
}

/**
 * Computes weighted course total, attendance %, rubric averages, and Certificate eligibility.
 * Section I: Certificate unlocks when total >= passMark (60%), Final marked, and attendance >= minAttendance (75%).
 */
export function calculateStudentGradeSummary(params: {
  grades: Grade[];
  unitProgress: UnitProgress[];
  attendance: AttendanceRecord[];
  rubricConfig: RubricConfig;
}): StudentGradeSummary {
  const { grades, attendance, rubricConfig } = params;

  // Report cards & certificates use confirmed grades only; practice attempts never count toward report cards.
  // Progress Test, Midterm, and Final grades count only after teacher/admin confirmation (recordedBy != studentId).
  const isConfirmedMajorGrade = (g: Grade) =>
    !g.recordedBy || g.recordedBy !== g.studentId;

  const continuousScores: number[] = grades
    .filter((g) => g.category === 'continuous')
    .map((g) => g.scorePct);

  const progressTestScores = grades
    .filter((g) => g.category === 'progress_test' && isConfirmedMajorGrade(g))
    .map((g) => g.scorePct);
  const midtermScores = grades
    .filter((g) => g.category === 'midterm' && isConfirmedMajorGrade(g))
    .map((g) => g.scorePct);
  const finalScores = grades
    .filter((g) => g.category === 'final' && isConfirmedMajorGrade(g))
    .map((g) => g.scorePct);

  const continuousPct = avg(continuousScores);
  const progressTestsPct = avg(progressTestScores);
  const midtermPct = avg(midtermScores);
  const finalPct = avg(finalScores);

  const w = rubricConfig.weights || DEFAULT_WEIGHTS;
  const parts: { value: number; weight: number }[] = [];
  if (continuousPct !== null) parts.push({ value: continuousPct, weight: w.continuous });
  if (progressTestsPct !== null) parts.push({ value: progressTestsPct, weight: w.progressTests });
  if (midtermPct !== null) parts.push({ value: midtermPct, weight: w.midterm });
  if (finalPct !== null) parts.push({ value: finalPct, weight: w.final });

  let weightedTotalPct = 0;
  if (parts.length > 0) {
    const activeWeight = parts.reduce((s, p) => s + p.weight, 0);
    // If final is marked, compute strictly against total 100% weighting (or activeWeight if custom)
    const denominator = finalPct !== null ? Math.max(activeWeight, 100) : activeWeight;
    weightedTotalPct = Math.round(
      parts.reduce((s, p) => s + p.value * p.weight, 0) / Math.max(1, denominator)
    );
  }

  // Attendance %
  let attendancePct = 100;
  if (attendance.length > 0) {
    const attended = attendance.filter(
      (a) => a.status === 'Present' || a.status === 'Late' || a.status === 'Excused'
    ).length;
    attendancePct = Math.round((attended / attendance.length) * 100);
  }

  // Speaking & Writing rubric averages
  const speakingTotals: Record<string, { sum: number; count: number }> = {};
  const writingTotals: Record<string, { sum: number; count: number }> = {};

  for (const g of grades) {
    if (!g.rubricScores) continue;
    const bucket = g.assessmentType === 'Speaking' ? speakingTotals : writingTotals;
    for (const [k, v] of Object.entries(g.rubricScores)) {
      if (typeof v !== 'number') continue;
      if (!bucket[k]) bucket[k] = { sum: 0, count: 0 };
      bucket[k].sum += v;
      bucket[k].count += 1;
    }
  }

  const speakingRubricAvg: Record<string, number> = {};
  for (const [k, entry] of Object.entries(speakingTotals)) {
    speakingRubricAvg[k] = Number((entry.sum / entry.count).toFixed(1));
  }
  const writingRubricAvg: Record<string, number> = {};
  for (const [k, entry] of Object.entries(writingTotals)) {
    writingRubricAvg[k] = Number((entry.sum / entry.count).toFixed(1));
  }

  const finalMarked = finalPct !== null;
  const passMark = rubricConfig.passMarkPct ?? 60;
  const minAtt = rubricConfig.minAttendancePct ?? 75;
  const passed = weightedTotalPct >= passMark;
  const certificateEligible = passed && finalMarked && attendancePct >= minAtt;

  return {
    continuousPct,
    progressTestsPct,
    midtermPct,
    finalPct,
    weightedTotalPct,
    attendancePct,
    finalMarked,
    passed,
    certificateEligible,
    gradeLabel: getGradeLabel(weightedTotalPct, passMark),
    speakingRubricAvg,
    writingRubricAvg,
    counts: {
      continuous: continuousScores.length,
      progressTests: progressTestScores.length,
      midterm: midtermScores.length,
      final: finalScores.length,
    },
  };
}
