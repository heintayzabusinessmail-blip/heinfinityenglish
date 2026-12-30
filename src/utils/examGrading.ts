import type {
  ExamAttemptDoc,
  ExamBlueprintPart,
  ExamEssayRubricScores,
  ExamKeyDoc,
  ExamPartScoreSummary,
  ExamProctorFlagLevel,
  ExamQuestionKeyEntry,
  ExamQuestionOutcome,
  ExamSimilarityMatch,
  ExamStudentAnswerValue,
  ExamStudentItem,
  ExamUnitScoreSummary,
  ExamWeakPointSummary,
} from '../types/exam';
import { getExcusedAudioIds } from './youtubeListening';

/**
 * Standalone Exam Marking Engine (Parts 1-7 auto-marking + essay score totals + proctor report analysis).
 * Kept in ONE self-contained pure-TypeScript file with zero browser/DOM/Firebase imports
 * so it can be moved to a backend server later without refactoring.
 */

export function normalizeShortAnswer(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u2018\u2019\u201B\u02BC`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function countEssayWords(text: unknown): number {
  if (typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function sumEssayRubric(rubric: ExamEssayRubricScores): { score: number; isComplete: boolean } {
  const vals = [
    rubric.taskAndContent,
    rubric.organisation,
    rubric.grammarAndAccuracy,
    rubric.vocabularyAndTone,
  ];
  const isComplete = vals.every((v) => typeof v === 'number' && Number.isFinite(v));
  const score = vals.reduce<number>(
    (acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0),
    0
  );
  return { score: Math.min(10, Math.round(score * 10) / 10), isComplete };
}

function formatStudentAnswerDisplay(
  item: ExamStudentItem,
  answer: ExamStudentAnswerValue | undefined
): string {
  if (answer === undefined || answer === null) return '(no answer)';
  if (item.type === 'multiple_choice' || item.type === 'true_false_ng') {
    if (typeof answer !== 'string' || !answer) return '(no answer)';
    const opt = (item.options || []).find((o) => o.id === answer);
    return opt ? opt.text : answer;
  }
  if (item.type === 'stress_tap') {
    if (typeof answer !== 'string' || !answer) return '(no answer)';
    const u = (item.stressUnits || []).find((s) => s.unitId === answer);
    return u ? u.text : answer;
  }
  if (item.type === 'fill_blank' || item.type === 'essay') {
    const s = typeof answer === 'string' ? answer.trim() : '';
    return s ? s.slice(0, 200) : '(no answer)';
  }
  if (item.type === 'word_order') {
    if (!Array.isArray(answer) || answer.length === 0) return '(no answer)';
    const map = new Map((item.wordTokens || []).map((t) => [t.tokenId, t.text]));
    return answer.map((id) => map.get(id) || id).join(' ');
  }
  if (item.type === 'matching') {
    if (typeof answer !== 'object' || Array.isArray(answer)) return '(no answer)';
    const rec = answer as Record<string, string>;
    const leftMap = new Map((item.matchingLeft || []).map((l) => [l.leftId, l.leftText]));
    const rightMap = new Map((item.matchingRight || []).map((r) => [r.rightId, r.rightText]));
    const pairs = Object.entries(rec).map(
      ([l, r]) => `${leftMap.get(l) || l} = ${rightMap.get(r) || r}`
    );
    return pairs.length > 0 ? pairs.join('; ') : '(no answer)';
  }
  if (item.type === 'sorting') {
    if (typeof answer !== 'object' || Array.isArray(answer)) return '(no answer)';
    const rec = answer as Record<string, string>;
    const itemMap = new Map((item.sortingItems || []).map((i) => [i.tokenId, i.text]));
    const grpMap = new Map((item.sortingGroups || []).map((g) => [g.groupId, g.label]));
    const pairs = Object.entries(rec).map(
      ([it, g]) => `${itemMap.get(it) || it} -> ${grpMap.get(g) || g}`
    );
    return pairs.length > 0 ? pairs.join('; ') : '(no answer)';
  }
  if (item.type === 'find_mistake') {
    if (typeof answer !== 'object' || Array.isArray(answer)) return '(no answer)';
    const fm = answer as { segmentId?: string; correctionId?: string };
    const seg = (item.sentenceSegments || []).find((s) => s.segmentId === fm.segmentId)?.text || '?';
    const cor = (item.correctionOptions || []).find((c) => c.id === fm.correctionId)?.text || '?';
    return `${seg} -> ${cor}`;
  }
  return '(no answer)';
}

export function gradeSingleExamItem(params: {
  item: ExamStudentItem;
  keyEntry: ExamQuestionKeyEntry | undefined;
  answer: ExamStudentAnswerValue | undefined;
  keyOverride?: { acceptAll?: boolean; extraAcceptedStrings?: string[] };
  fillBlankTeacherOverride?: { accepted: boolean; note?: string };
  showAnswersAfterReturn: boolean;
}): ExamQuestionOutcome {
  const {
    item,
    keyEntry,
    answer,
    keyOverride,
    fillBlankTeacherOverride,
    showAnswersAfterReturn,
  } = params;
  const max = Math.max(0, Number(keyEntry?.points ?? item.points) || 0);
  const studentDisplay = formatStudentAnswerDisplay(item, answer);

  const attachReviewFields = (base: ExamQuestionOutcome): ExamQuestionOutcome => {
    // Correction 6: NEVER store correct answers or explanations in examResults when showAnswersAfterReturn is false!
    if (!showAnswersAfterReturn) return base;
    return {
      ...base,
      ...(keyEntry?.correctDisplay ? { correctDisplay: keyEntry.correctDisplay } : {}),
      ...(keyEntry?.explanation ? { explanation: keyEntry.explanation } : {}),
    };
  };

  if (item.type === 'essay') {
    return attachReviewFields({
      questionId: item.id,
      partNumber: item.partNumber,
      partCode: item.partCode,
      type: item.type,
      earned: 0,
      max,
      correct: false,
      studentDisplay: `${countEssayWords(answer)} words`,
    });
  }

  if (keyOverride?.acceptAll) {
    return attachReviewFields({
      questionId: item.id,
      partNumber: item.partNumber,
      partCode: item.partCode,
      type: item.type,
      earned: max,
      max,
      correct: true,
      studentDisplay,
    });
  }

  if (!keyEntry) {
    return attachReviewFields({
      questionId: item.id,
      partNumber: item.partNumber,
      partCode: item.partCode,
      type: item.type,
      earned: 0,
      max,
      correct: false,
      studentDisplay,
    });
  }

  let isCorrect = false;

  if (item.type === 'multiple_choice' || item.type === 'true_false_ng') {
    isCorrect = typeof answer === 'string' && answer === keyEntry.correctOptionId;
  } else if (item.type === 'stress_tap') {
    isCorrect = typeof answer === 'string' && answer === keyEntry.correctStressUnitId;
  } else if (item.type === 'find_mistake') {
    // Full points ONLY if BOTH wrong segment AND correction option are right
    if (answer && typeof answer === 'object' && !Array.isArray(answer)) {
      const fm = answer as { segmentId?: string; correctionId?: string };
      isCorrect =
        Boolean(fm.segmentId) &&
        Boolean(fm.correctionId) &&
        fm.segmentId === keyEntry.correctMistakeSegmentId &&
        fm.correctionId === keyEntry.correctCorrectionOptionId;
    }
  } else if (item.type === 'word_order') {
    if (Array.isArray(answer) && Array.isArray(keyEntry.correctWordOrder)) {
      const tokenMap = new Map((item.wordTokens || []).map((t) => [t.tokenId, t.text]));
      const builtTokens = answer.map((id) => normalizeShortAnswer(tokenMap.get(id) || ''));
      const builtSentence = normalizeShortAnswer(builtTokens.join(' '));
      const expectedPrimary = keyEntry.correctWordOrder.map((w) => normalizeShortAnswer(w));
      const matchesPrimary =
        builtTokens.length === expectedPrimary.length &&
        builtTokens.every((word, idx) => word === expectedPrimary[idx]);
      const matchesAlt =
        !matchesPrimary &&
        Array.isArray(keyEntry.altWordOrders) &&
        (keyEntry.altWordOrders as Array<string | string[]>).some((alt) => {
          const altText = Array.isArray(alt) ? alt.join(' ') : String(alt || '');
          const altSentence = normalizeShortAnswer(altText);
          return altSentence.length > 0 && builtSentence === altSentence;
        });
      isCorrect = matchesPrimary || matchesAlt;
    }
  } else if (item.type === 'matching') {
    if (
      answer &&
      typeof answer === 'object' &&
      !Array.isArray(answer) &&
      keyEntry.correctMatchMap
    ) {
      const rec = answer as Record<string, string>;
      const entries = Object.entries(keyEntry.correctMatchMap);
      isCorrect =
        entries.length > 0 && entries.every(([leftId, rightId]) => rec[leftId] === rightId);
    }
  } else if (item.type === 'sorting') {
    if (
      answer &&
      typeof answer === 'object' &&
      !Array.isArray(answer) &&
      keyEntry.correctSortMap
    ) {
      const rec = answer as Record<string, string>;
      const entries = Object.entries(keyEntry.correctSortMap);
      isCorrect =
        entries.length > 0 && entries.every(([itemId, groupId]) => rec[itemId] === groupId);
    }
  } else if (item.type === 'fill_blank') {
    if (fillBlankTeacherOverride !== undefined) {
      isCorrect = Boolean(fillBlankTeacherOverride.accepted);
    } else if (typeof answer === 'string') {
      const normStudent = normalizeShortAnswer(answer);
      const allAccepted = [
        ...(keyEntry.acceptedAnswers || []),
        ...(keyOverride?.extraAcceptedStrings || []),
      ]
        .map(normalizeShortAnswer)
        .filter(Boolean);
      isCorrect = normStudent.length > 0 && allAccepted.includes(normStudent);
    }
  }

  return attachReviewFields({
    questionId: item.id,
    partNumber: item.partNumber,
    partCode: item.partCode,
    type: item.type,
    earned: isCorrect ? max : 0,
    max,
    correct: isCorrect,
    studentDisplay,
  });
}

export interface GradeExamAttemptOutput {
  autoScore: number;
  autoMaxScore: number;
  essayScore: number;
  essayMaxScore: number;
  totalScore: number;
  maxScore: number;
  scorePct: number;
  passed: boolean;
  partScores: ExamPartScoreSummary[];
  unitScores: ExamUnitScoreSummary[];
  weakPoints: ExamWeakPointSummary[];
  questionOutcomes: ExamQuestionOutcome[];
}

export function gradeExamAttempt(params: {
  items: ExamStudentItem[];
  blueprint: ExamBlueprintPart[];
  keyDoc: ExamKeyDoc;
  attempt: ExamAttemptDoc;
  essayRubric: ExamEssayRubricScores;
  fillBlankOverrides?: Record<string, { accepted: boolean; note?: string }>;
  passMarkPct: number;
  showAnswersAfterReturn: boolean;
}): GradeExamAttemptOutput {
  const {
    items,
    blueprint,
    keyDoc,
    attempt,
    essayRubric,
    fillBlankOverrides = {},
    passMarkPct,
    showAnswersAfterReturn,
  } = params;

  const outcomes: ExamQuestionOutcome[] = [];
  let autoScore = 0;
  let autoMaxScore = 0;
  let essayMaxScore = 0;

  const partAcc = new Map<number, { earned: number; max: number }>();
  const unitAcc = new Map<string, { earned: number; max: number }>();
  const topicAcc = new Map<string, { label: string; unitTag?: string; missed: number; total: number }>();

  const { score: essayScore } = sumEssayRubric(essayRubric);
  const excusedAudioIds = getExcusedAudioIds(fillBlankOverrides);

  for (const item of items) {
    const keyEntry = keyDoc.answersByQuestionId[item.id];
    const keyOverride = keyDoc.acceptedOverridesByQuestionId?.[item.id];
    const fbOverride = fillBlankOverrides[item.id];

    // If teacher removed this listening clip for this student (e.g. video failed), mark from remaining points
    if (item.audioId && excusedAudioIds.has(item.audioId) && item.type !== 'essay') {
      outcomes.push({
        questionId: item.id,
        partNumber: item.partNumber,
        partCode: item.partCode,
        type: item.type,
        earned: 0,
        max: 0,
        correct: true,
        studentDisplay: 'Excused (video/audio removed by teacher)',
      });
      continue;
    }

    const outcome = gradeSingleExamItem({
      item,
      keyEntry,
      answer: attempt.answers?.[item.id],
      keyOverride,
      fillBlankTeacherOverride: fbOverride,
      showAnswersAfterReturn,
    });

    if (item.type === 'essay') {
      essayMaxScore += outcome.max;
      outcome.earned = Math.min(outcome.max, essayScore);
      outcome.correct = outcome.max > 0 && outcome.earned >= outcome.max * 0.6;
    } else {
      autoScore += outcome.earned;
      autoMaxScore += outcome.max;
    }

    outcomes.push(outcome);

    const pCur = partAcc.get(item.partNumber) || { earned: 0, max: 0 };
    pCur.earned += outcome.earned;
    pCur.max += outcome.max;
    partAcc.set(item.partNumber, pCur);

    const unitTag = item.unitTag || keyEntry?.unitTag;
    if (unitTag) {
      const uCur = unitAcc.get(unitTag) || { earned: 0, max: 0 };
      uCur.earned += outcome.earned;
      uCur.max += outcome.max;
      unitAcc.set(unitTag, uCur);
    }

    if (item.type !== 'essay') {
      const topicLabel = item.grammarTopic || keyEntry?.grammarTopic || `Part ${item.partNumber}`;
      const tKey = `${unitTag || ''}::${topicLabel}`;
      const tCur = topicAcc.get(tKey) || { label: topicLabel, unitTag, missed: 0, total: 0 };
      tCur.total += 1;
      if (!outcome.correct) tCur.missed += 1;
      topicAcc.set(tKey, tCur);
    }
  }

  const partScores: ExamPartScoreSummary[] = blueprint.map((bp) => {
    const acc = partAcc.get(bp.partNumber) || { earned: 0, max: bp.points };
    const max = acc.max || bp.points;
    const earned = Math.round(acc.earned * 10) / 10;
    return {
      partNumber: bp.partNumber,
      partCode: bp.code,
      title: bp.title,
      earned,
      max,
      pct: max > 0 ? Math.round((earned / max) * 100) : 0,
    };
  });

  const unitScores: ExamUnitScoreSummary[] = Array.from(unitAcc.entries()).map(([unitTag, acc]) => ({
    unitTag,
    earned: Math.round(acc.earned * 10) / 10,
    max: acc.max,
    pct: acc.max > 0 ? Math.round((acc.earned / acc.max) * 100) : 0,
  }));

  const weakPoints: ExamWeakPointSummary[] = Array.from(topicAcc.values())
    .filter((t) => t.missed > 0)
    .sort((a, b) => b.missed / b.total - a.missed / a.total || b.missed - a.missed)
    .slice(0, 3)
    .map((t) => ({
      label: t.label,
      ...(t.unitTag ? { unitTag: t.unitTag } : {}),
      missedCount: t.missed,
      totalCount: t.total,
    }));

  const effectiveEssayScore = Math.min(essayMaxScore, essayScore);
  const totalScore = Math.round((autoScore + effectiveEssayScore) * 10) / 10;
  const maxScore = Math.max(1, autoMaxScore + essayMaxScore);
  const scorePct = Math.max(0, Math.min(100, Math.round((totalScore / maxScore) * 100)));
  const passed = scorePct >= passMarkPct;

  return {
    autoScore: Math.round(autoScore * 10) / 10,
    autoMaxScore,
    essayScore: effectiveEssayScore,
    essayMaxScore,
    totalScore,
    maxScore,
    scorePct,
    passed,
    partScores,
    unitScores,
    weakPoints,
    questionOutcomes: outcomes,
  };
}

/**
 * Strips any answer keys or accepted strings from overrides before saving into examResults
 * when showAnswersAfterReturn === false.
 */
export function sanitizeFillBlankOverridesForResult(
  overrides: Record<string, { accepted: boolean; note?: string }>,
  showAnswersAfterReturn: boolean
): Record<string, { accepted: boolean; note?: string }> {
  const clean: Record<string, { accepted: boolean; note?: string }> = {};
  for (const [qId, entry] of Object.entries(overrides || {})) {
    clean[qId] = showAnswersAfterReturn
      ? { accepted: Boolean(entry.accepted), ...(entry.note ? { note: entry.note.slice(0, 120) } : {}) }
      : { accepted: Boolean(entry.accepted) };
  }
  return clean;
}

/**
 * Computes the Teacher Proctor Report level (Clear / Check / Serious check) and neutral factual reasons.
 * Never uses accusatory wording like "cheating" or "AI used".
 */
export function buildProctorSummaryFromAttempt(
  attempt: ExamAttemptDoc,
  similarityMatches: ExamSimilarityMatch[] = []
): {
  flagLevel: ExamProctorFlagLevel;
  reasons: string[];
  speakingCheckQuestions: string[];
} {
  const reasons: string[] = [];
  let serious = false;
  let check = false;

  if (attempt.submittedOfflineLate) {
    check = true;
    reasons.push('Late - check: submitted after the time limit following a connection drop.');
  }
  if (attempt.screenExitCount >= 3) {
    serious = true;
    reasons.push(`Left the exam screen ${attempt.screenExitCount} times (${attempt.totalAwaySeconds}s away in total).`);
  } else if (attempt.screenExitCount >= 1) {
    check = true;
    reasons.push(`Left the exam screen ${attempt.screenExitCount} time(s) (${attempt.totalAwaySeconds}s away).`);
  }
  if (attempt.deviceSwitchCount >= 2) {
    serious = true;
    reasons.push(`Switched devices ${attempt.deviceSwitchCount} times during the exam.`);
  } else if (attempt.deviceSwitchCount === 1) {
    check = true;
    reasons.push('Continued the exam on a second device (1 device switch).');
  }
  const pasteCount = (attempt.proctorEvents || []).filter((e) => e.type === 'paste_blocked').length;
  if (pasteCount >= 2) {
    check = true;
    reasons.push(`Paste attempt blocked ${pasteCount} times.`);
  }
  const cameraOffEvents = (attempt.proctorEvents || []).filter((e) => e.type === 'camera_off');
  if (cameraOffEvents.length >= 1) {
    check = true;
    reasons.push(
      `Camera off - check: camera stopped during the exam (${cameraOffEvents.length} time(s)).`
    );
  }
  const cameraDarkEvents = (attempt.proctorEvents || []).filter((e) => e.type === 'camera_dark');
  if (cameraDarkEvents.length >= 1) {
    check = true;
    reasons.push(
      `Camera was covered or very dark during the exam (${cameraDarkEvents.length} time(s)).`
    );
  }
  const multiFace = (attempt.proctorEvents || []).filter((e) => e.type === 'multi_face').length;
  if (multiFace >= 1) {
    serious = true;
    reasons.push(`More than one face appeared in the camera check (${multiFace} time(s)).`);
  }
  const fastBursts = (attempt.proctorEvents || []).filter((e) => e.type === 'fast_answer_burst').length;
  if (fastBursts >= 1) {
    check = true;
    reasons.push('Several reading/grammar answers were entered unusually quickly.');
  }
  if (similarityMatches.some((m) => m.similarityPct >= 55)) {
    serious = true;
    reasons.push('Essay shares high wording overlap with another submission in the same class.');
  } else if (similarityMatches.some((m) => m.similarityPct >= 35)) {
    check = true;
    reasons.push('Essay shares notable phrases with another submission in the same class.');
  }

  // Check sudden jump in essay writing log (e.g., +90 words in 1 minute)
  const log = attempt.essayWritingLog || [];
  for (let i = 1; i < log.length; i += 1) {
    const delta = log[i].wordCount - log[i - 1].wordCount;
    if (delta >= 90) {
      check = true;
      reasons.push(`Essay word count jumped by ${delta} words within one minute.`);
      break;
    }
  }

  if (reasons.length === 0) {
    reasons.push('No unusual activity recorded during this exam.');
  }

  const flagLevel: ExamProctorFlagLevel = serious ? 'serious_check' : check ? 'check' : 'clear';

  // Generate 3 editable, calm 2-minute Speaking Check questions based on the student's essay
  const essayEntry = Object.values(attempt.answers || {}).find(
    (v) => typeof v === 'string' && countEssayWords(v) >= 20
  );
  const sampleEssay = typeof essayEntry === 'string' ? essayEntry : '';
  const sentences = sampleEssay
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 6);
  const firstPoint = sentences[0] ? `"${sentences[0].slice(0, 90)}"` : 'your main opinion in the essay';

  const speakingCheckQuestions = [
    `In your own words, can you briefly explain the main idea you wrote in ${firstPoint}?`,
    'Which example from your essay is most personal to you, and why did you choose it?',
    'If you had five more minutes, what one extra reason or detail would you add to your essay?',
  ];

  return { flagLevel, reasons, speakingCheckQuestions };
}

/**
 * Simple 4-word shingle similarity across essays in the same class (strictly deterministic, no AI).
 */
export function computeClassEssaySimilarity(
  targetAttemptId: string,
  targetEssay: string,
  otherEssays: Array<{ attemptId: string; studentName: string; essay: string }>
): ExamSimilarityMatch[] {
  const toShingles = (text: string): Set<string> => {
    const words = normalizeShortAnswer(text)
      .replace(/[^a-z0-9'\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const set = new Set<string>();
    for (let i = 0; i <= words.length - 4; i += 1) {
      set.add(words.slice(i, i + 4).join(' '));
    }
    return set;
  };

  const targetSet = toShingles(targetEssay);
  if (targetSet.size < 6) return [];

  const matches: ExamSimilarityMatch[] = [];
  for (const other of otherEssays) {
    if (other.attemptId === targetAttemptId) continue;
    const otherSet = toShingles(other.essay);
    if (otherSet.size < 6) continue;
    const shared: string[] = [];
    targetSet.forEach((shingle) => {
      if (otherSet.has(shingle)) shared.push(shingle);
    });
    const unionSize = targetSet.size + otherSet.size - shared.length;
    const pct = unionSize > 0 ? Math.round((shared.length / unionSize) * 100) : 0;
    if (pct >= 25) {
      matches.push({
        otherAttemptId: other.attemptId,
        otherStudentName: other.studentName,
        similarityPct: pct,
        sharedPhrases: shared.slice(0, 5),
      });
    }
  }
  return matches.sort((a, b) => b.similarityPct - a.similarityPct).slice(0, 5);
}
