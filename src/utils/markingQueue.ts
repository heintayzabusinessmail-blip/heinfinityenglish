import { ClassCohort, QuizAnswerRecord, QuizAttempt, Submission } from '../types/hq';

export interface UnifiedMarkingItem {
  id: string;
  kind: 'submission' | 'quiz_attempt';
  status: 'pending' | 'graded';
  studentId: string;
  studentName: string;
  levelId: string;
  classId: string;
  className: string;
  lessonCode?: string;
  unitNumber?: number;
  title: string;
  assessmentType: Submission['assessmentType'];
  rubricType: 'writing' | 'speaking';
  isOptional: boolean;
  submittedAt: string;
  gradedAt?: string;
  score?: number;
  maxScore: number;
  contentText: string;
  linkUrl?: string;
  wordCount: number;
  aiDraftScore?: number;
  aiDraftFeedback?: string;
  aiDraftRubricScores?: Record<string, number>;
  aiDraftHighlights?: { goodPoint: string; fix: string; nextStep: string };
  approvedFeedback?: string;
  rubricScores?: Record<string, number>;
  reviewAnswers: QuizAnswerRecord[];
  allAnswers: QuizAnswerRecord[];
  autoScoreSummary?: string;
  submission?: Submission;
  attempt?: QuizAttempt;
}

export function isQuizAttemptPendingMarking(attempt: QuizAttempt): boolean {
  if (!attempt) return false;
  if (attempt.status === 'Waiting for teacher') return true;
  if (attempt.optionalSpeakingStatus === 'waiting_teacher') return true;
  const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
  return answers.some(
    (ans) =>
      ans &&
      !ans.skipped &&
      (ans.status === 'Waiting for teacher' ||
        (ans.needsTeacherReview === true && ans.status !== 'Approved' && ans.status !== 'Auto-graded'))
  );
}

export function isQuizAttemptReviewedByTeacher(attempt: QuizAttempt): boolean {
  if (!attempt || isQuizAttemptPendingMarking(attempt)) return false;
  if (attempt.optionalSpeakingStatus === 'graded') return true;
  const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
  return answers.some(
    (ans) =>
      ans &&
      (ans.status === 'Approved' ||
        typeof ans.teacherScore === 'number' ||
        Boolean((ans.teacherComment || '').trim()))
  );
}

function countWordsSimple(text: string): number {
  const cleaned = (text || '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function extractUrlFromText(text: string): string | undefined {
  const trimmed = (text || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:audio/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.split(/\s+/)[0];
  }
  const match = trimmed.match(/https?:\/\/[^\s]+/i);
  return match ? match[0] : undefined;
}

function extractReviewAnswers(attempt: QuizAttempt): QuizAnswerRecord[] {
  const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
  const flagged = answers.filter(
    (ans) =>
      ans &&
      !ans.skipped &&
      (ans.status === 'Waiting for teacher' ||
        ans.needsTeacherReview === true ||
        ans.status === 'Approved' ||
        typeof ans.teacherScore === 'number' ||
        ans.skill === 'Speaking' ||
        ans.skill === 'Writing' ||
        (ans.correctAnswer || '').toLowerCase().includes('waiting for teacher') ||
        (ans.userAnswer || '').startsWith('data:audio/'))
  );
  if (flagged.length > 0) return flagged;
  // Fallback: show answers with non-empty student text so teacher can always inspect what was submitted
  const nonEmpty = answers.filter((ans) => ans && !ans.skipped && Boolean((ans.userAnswer || '').trim()));
  return nonEmpty.length > 0 ? nonEmpty : answers;
}

function detectAttemptMarkingType(
  attempt: QuizAttempt,
  reviewAnswers: QuizAnswerRecord[]
): {
  assessmentType: Submission['assessmentType'];
  rubricType: 'writing' | 'speaking';
  isOptional: boolean;
} {
  const hasSpeakingAnswer =
    attempt.optionalSpeakingStatus === 'waiting_teacher' ||
    attempt.optionalSpeakingStatus === 'graded' ||
    attempt.skill === 'Speaking' ||
    reviewAnswers.some(
      (a) =>
        a.skill === 'Speaking' ||
        (a.userAnswer || '').startsWith('data:audio/') ||
        (a.correctAnswer || '').toLowerCase().includes('speaking')
    );

  const hasWritingAnswer =
    attempt.skill === 'Writing' ||
    reviewAnswers.some((a) => a.skill === 'Writing');

  const isOptionalOnly =
    attempt.optionalSpeakingStatus === 'waiting_teacher' &&
    attempt.status !== 'Waiting for teacher' &&
    reviewAnswers.every((a) => a.isOptional || a.skill === 'Speaking');

  if (hasSpeakingAnswer && !hasWritingAnswer) {
    return {
      assessmentType: 'Speaking',
      rubricType: 'speaking',
      isOptional: isOptionalOnly || reviewAnswers.every((a) => Boolean(a.isOptional)),
    };
  }
  if (hasWritingAnswer) {
    return {
      assessmentType: 'Writing',
      rubricType: 'writing',
      isOptional: false,
    };
  }
  return {
    assessmentType: 'Short Answer',
    rubricType: 'writing',
    isOptional: false,
  };
}

export function buildUnifiedMarkingItems(params: {
  submissions: Submission[];
  quizAttempts?: QuizAttempt[];
  classes?: ClassCohort[];
  studentId?: string | null;
}): UnifiedMarkingItem[] {
  const { submissions = [], quizAttempts = [], classes = [], studentId } = params;
  const classNameById = new Map<string, string>();
  classes.forEach((c) => {
    if (c?.id) classNameById.set(c.id, c.name);
  });

  const items: UnifiedMarkingItem[] = [];
  const pendingSubmissionKeys = new Set<string>();
  const gradedSubmissionKeys = new Set<string>();

  for (const sub of submissions) {
    if (!sub) continue;
    if (studentId && sub.studentId !== studentId) continue;
    if (sub.status !== 'Submitted' && sub.status !== 'Graded') continue;

    const isPending = sub.status === 'Submitted';
    const key = sub.quizId ? `${sub.studentId}::${sub.quizId}` : '';
    if (key) {
      if (isPending) pendingSubmissionKeys.add(key);
      else gradedSubmissionKeys.add(key);
    }

    const isSpeaking = sub.rubricType === 'speaking' || sub.assessmentType === 'Speaking';
    items.push({
      id: `sub:${sub.id}`,
      kind: 'submission',
      status: isPending ? 'pending' : 'graded',
      studentId: sub.studentId,
      studentName: sub.studentName || 'Student',
      levelId: sub.levelId || 'B2',
      classId: sub.classId || '',
      className: sub.className || classNameById.get(sub.classId || '') || `Level ${sub.levelId || ''}`,
      lessonCode: sub.lessonCode,
      unitNumber: sub.unitNumber,
      title: sub.title || 'Student Submission',
      assessmentType: sub.assessmentType || (isSpeaking ? 'Speaking' : 'Writing'),
      rubricType: isSpeaking ? 'speaking' : 'writing',
      isOptional: isSpeaking ? sub.isOptional !== false : Boolean(sub.isOptional),
      submittedAt: sub.submittedAt || '',
      gradedAt: sub.gradedAt,
      score: sub.score,
      maxScore: sub.maxScore || 20,
      contentText: sub.contentText || '',
      linkUrl: sub.linkUrl || undefined,
      wordCount: sub.wordCount ?? countWordsSimple(sub.contentText || ''),
      aiDraftScore: sub.aiDraftScore,
      aiDraftFeedback: sub.aiDraftFeedback,
      aiDraftRubricScores: sub.aiDraftRubricScores,
      aiDraftHighlights: sub.aiDraftHighlights,
      approvedFeedback: sub.approvedFeedback,
      rubricScores: sub.rubricScores,
      reviewAnswers: [],
      allAnswers: [],
      submission: sub,
    });
  }

  for (const attempt of quizAttempts) {
    if (!attempt) continue;
    if (studentId && attempt.studentId !== studentId) continue;

    const isPending = isQuizAttemptPendingMarking(attempt);
    const isReviewed = !isPending && isQuizAttemptReviewedByTeacher(attempt);
    if (!isPending && !isReviewed) continue;

    const key = `${attempt.studentId}::${attempt.quizId}`;
    // Avoid showing duplicate row when an identical pending/graded Submission doc already represents this attempt
    if (isPending && pendingSubmissionKeys.has(key)) continue;
    if (isReviewed && gradedSubmissionKeys.has(key)) continue;

    const reviewAnswers = extractReviewAnswers(attempt);
    const allAnswers = Array.isArray(attempt.answers) ? attempt.answers : [];
    const { assessmentType, rubricType, isOptional } = detectAttemptMarkingType(attempt, reviewAnswers);

    let extractedLink: string | undefined;
    const textParts: string[] = [];
    for (const ans of reviewAnswers) {
      const raw = (ans.userAnswer || '').trim();
      if (raw.startsWith('data:audio/') || raw.includes('/firestore-asset/')) {
        if (!extractedLink) extractedLink = raw;
      } else {
        const maybeUrl = extractUrlFromText(raw);
        if (maybeUrl && !extractedLink) extractedLink = maybeUrl;
        if (raw) {
          const promptLine = (ans.questionPrompt || '').trim();
          textParts.push(promptLine ? `${promptLine}\n${raw}` : raw);
        }
      }
    }

    const combinedText = textParts.join('\n\n');
    const teacherComments = reviewAnswers
      .map((a) => (a.teacherComment || '').trim())
      .filter(Boolean)
      .join('\n');
    const aiFeedbackCombined = reviewAnswers
      .map((a) => (a.aiFeedback || '').trim())
      .filter(Boolean)
      .join('\n');

    const maxScore =
      typeof attempt.optionalSpeakingMaxScore === 'number' && attempt.optionalSpeakingMaxScore > 0
        ? attempt.optionalSpeakingMaxScore
        : 20;
    const score =
      typeof attempt.optionalSpeakingScore === 'number'
        ? attempt.optionalSpeakingScore
        : reviewAnswers.some((a) => typeof a.teacherScore === 'number')
          ? reviewAnswers.reduce((sum, a) => sum + (typeof a.teacherScore === 'number' ? a.teacherScore : 0), 0)
          : undefined;

    items.push({
      id: `qa:${attempt.id}`,
      kind: 'quiz_attempt',
      status: isPending ? 'pending' : 'graded',
      studentId: attempt.studentId,
      studentName: attempt.studentName || 'Student',
      levelId: attempt.levelId || 'B2',
      classId: attempt.classId || '',
      className: classNameById.get(attempt.classId || '') || `Level ${attempt.levelId || ''}`,
      lessonCode: attempt.lessonCode,
      unitNumber: attempt.unitNumber,
      title: attempt.quizTitle || 'Practice Set Response',
      assessmentType,
      rubricType,
      isOptional,
      submittedAt: attempt.submittedAt || '',
      gradedAt: attempt.overriddenAt,
      score,
      maxScore,
      contentText: combinedText,
      linkUrl: extractedLink,
      wordCount: countWordsSimple(combinedText),
      aiDraftFeedback: aiFeedbackCombined || undefined,
      approvedFeedback: teacherComments || attempt.manualOverrideReason || undefined,
      reviewAnswers,
      allAnswers,
      autoScoreSummary:
        typeof attempt.maxScore === 'number' && attempt.maxScore > 0
          ? `Auto-graded: ${attempt.score}/${attempt.maxScore} (${attempt.scorePct}%)`
          : undefined,
      attempt,
    });
  }

  return items;
}

export function countPendingMarkingItems(
  submissions: Submission[],
  quizAttempts?: QuizAttempt[],
  studentId?: string | null
): number {
  return buildUnifiedMarkingItems({ submissions, quizAttempts, studentId }).filter(
    (item) => item.status === 'pending'
  ).length;
}
