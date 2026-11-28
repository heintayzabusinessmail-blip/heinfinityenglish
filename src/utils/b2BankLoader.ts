import { QuestionBankItem, Quiz, QuizQuestion } from '../types/hq';
import {
  ATTACHED_B2_CSV_PATH,
  buildImportPayloadFromQuestions,
  parseDelimitedText,
  parseQuestionsRows,
} from './contentImportExport';

// ==========================================
// Part 7: Attached B2 Question Bank Loader & Key Stripper
// ==========================================

export function buildDeterministicB2QuizId(unitNumber: number, skill: string): string {
  const slug = skill
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `qz_b2_u${unitNumber}_${slug}`;
}

/**
 * Parses the attached 373-row B2 Question Bank CSV via our Part 6B importer and produces:
 * - 373 QuestionBankItems under B2 > Units 1-10
 * - 70 Practice Quizzes (1 per set_title: 10 units × 7 skills)
 * Mode = 'practice', Status = 'Draft' (published: false unless publishUnits specifies e.g. [1,2,3]),
 * countsTowardGrade = false, displayMode = 'one_per_page'.
 */
export function parseAttachedB2CsvToBankAndQuizzes(
  csvText: string,
  options: {
    actor: { uid: string; displayName: string };
    existingBank?: QuestionBankItem[];
    publishUnits?: number[];
  }
): {
  bankItems: QuestionBankItem[];
  quizzes: Quiz[];
  rowsTotal: number;
  rowsValid: number;
  rowsFailed: number;
} {
  const aoa = parseDelimitedText(csvText);
  const parsedRows = parseQuestionsRows(aoa, options.existingBank || [], 'update');
  const payload = buildImportPayloadFromQuestions(parsedRows, {
    destination: 'bank_and_quizzes',
    fallbackLevel: 'B2',
    fallbackUnit: 1,
    assignedClassIds: [],
    actor: options.actor,
  });

  const publishSet = new Set(options.publishUnits || []);

  const quizzes: Quiz[] = payload.quizzes.map((qz) => {
    const detId = buildDeterministicB2QuizId(qz.unitNumber, qz.skill || 'mixed');
    const shouldPublish = publishSet.has(qz.unitNumber);
    return {
      ...qz,
      id: detId,
      mode: 'practice',
      displayMode: 'one_per_page',
      countsTowardGrade: false,
      showAnswersMode: 'after_submit',
      published: shouldPublish,
      status: shouldPublish ? 'Published' : 'Draft',
      resultsReleased: true,
    };
  });

  // Sort cleanly by unit then skill order
  const skillOrder = [
    'Grammar',
    'Vocabulary',
    'Pronunciation',
    'Communication',
    'Reading',
    'Writing',
    'Speaking',
  ];
  quizzes.sort((a, b) => {
    if (a.unitNumber !== b.unitNumber) return a.unitNumber - b.unitNumber;
    return skillOrder.indexOf(a.skill || 'Grammar') - skillOrder.indexOf(b.skill || 'Grammar');
  });

  return {
    bankItems: payload.bankItems,
    quizzes,
    rowsTotal: parsedRows.length,
    rowsValid: parsedRows.filter((r) => r.isValid).length,
    rowsFailed: payload.failedCount,
  };
}

export async function fetchAndBuildAttachedB2Bank(options: {
  actor: { uid: string; displayName: string };
  existingBank?: QuestionBankItem[];
  publishUnits?: number[];
}): Promise<{
  bankItems: QuestionBankItem[];
  quizzes: Quiz[];
  rowsTotal: number;
  rowsValid: number;
  rowsFailed: number;
}> {
  const response = await fetch(ATTACHED_B2_CSV_PATH);
  if (!response.ok) {
    throw new Error('Could not load the attached B2 Question Bank CSV file.');
  }
  const csvText = await response.text();
  return parseAttachedB2CsvToBankAndQuizzes(csvText, options);
}

/**
 * Strips answer keys, explanations, and listening transcripts from a question before
 * displaying it in a student session when server-side grading handles verification.
 */
function stripSingleQuestionKey(q: QuizQuestion): QuizQuestion {
  const clone: QuizQuestion = {
    ...q,
    correctLetter: undefined,
    correctLetters: undefined,
    correctBoolean: undefined,
    acceptedAnswers: undefined,
    explanation: undefined,
    transcript: undefined,
    dropdownGaps: q.dropdownGaps?.map((g) => ({
      options: g.options,
    })),
    subQuestions: q.subQuestions?.map(stripSingleQuestionKey),
  };
  return clone;
}

export function isServerGradableB2QuestionId(questionId: string): boolean {
  return /^B2-U\d+-/i.test(questionId);
}

export function stripQuizKeysForStudent(quiz: Quiz): Quiz {
  const flat = quiz.questions.flatMap((q) => (q.subQuestions?.length ? q.subQuestions : [q]));
  const allServerGradable =
    flat.length > 0 && flat.every((q) => isServerGradableB2QuestionId(q.id));
  if (!allServerGradable) {
    // Still strip listening transcripts for safety before submission
    return {
      ...quiz,
      questions: quiz.questions.map((q) => ({
        ...q,
        transcript: undefined,
        subQuestions: q.subQuestions?.map((sub) => ({ ...sub, transcript: undefined })),
      })),
    };
  }
  return {
    ...quiz,
    questions: quiz.questions.map(stripSingleQuestionKey),
  };
}
