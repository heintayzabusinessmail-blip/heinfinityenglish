import {
  ClassCohort,
  HomeworkAssignment,
  Quiz,
  QuizAnswerRecord,
  QuizAttempt,
  Submission,
  UserProfile,
} from '../types/hq';
import { extractCanonicalLessonCode } from './sessionLessonResolver';
import { normalizeTimeZone } from './worldTime';

export type MarkingDisplayStatus = 'to_mark' | 'draft' | 'returned';

export interface MarkingDraftRecord {
  rubricScores: Record<string, number>;
  feedback: string;
  savedAt: string;
  savedByUid?: string;
  savedByName?: string;
}

export interface UnifiedMarkingItem {
  id: string;
  kind: 'submission' | 'quiz_attempt';
  /** Raw storage state mapped on screen to displayStatus without mutating saved data */
  status: 'pending' | 'graded';
  displayStatus: MarkingDisplayStatus;
  studentId: string;
  studentName: string;
  levelId: string;
  classId: string;
  className: string;
  lessonCode?: string;
  unitNumber?: number;
  title: string;
  shortLessonName: string;
  taskInstructions?: string;
  assessmentType: Submission['assessmentType'];
  rubricType: 'writing' | 'speaking';
  isOptional: boolean;
  submittedAt: string;
  submittedAtMs: number;
  gradedAt?: string;
  markedBy?: string;
  markedByName?: string;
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
  draft?: MarkingDraftRecord;
  duplicateSaveCount: number;
  duplicateIds: string[];
  attemptNumber?: number;
  totalAttemptsForTask?: number;
  isTestWork: boolean;
  reviewAnswers: QuizAnswerRecord[];
  allAnswers: QuizAnswerRecord[];
  autoScoreSummary?: string;
  submission?: Submission;
  attempt?: QuizAttempt;
}

// ==========================================
// Device-Local Marking Drafts (Private to Teacher — Never Visible to Students)
// ==========================================

const MARKING_DRAFTS_PREFIX = 'heinfinity_marking_drafts_v1_';
const MARKING_DRAFTS_EVENT = 'heinfinity:marking-drafts-changed';

function getDraftStorageKey(actorUid?: string): string {
  const clean = (actorUid || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
  return `${MARKING_DRAFTS_PREFIX}${clean}`;
}

export function loadMarkingDrafts(actorUid?: string): Record<string, MarkingDraftRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(actorUid));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, MarkingDraftRecord>) : {};
  } catch {
    return {};
  }
}

export function hasNonEmptyDraft(draft?: MarkingDraftRecord | null): boolean {
  if (!draft) return false;
  const hasAnyScore =
    draft.rubricScores &&
    Object.values(draft.rubricScores).some((v) => typeof v === 'number' && Number.isFinite(v));
  const hasFeedback = Boolean((draft.feedback || '').trim());
  return Boolean(hasAnyScore || hasFeedback);
}

export function saveMarkingDraft(
  itemId: string,
  draft: MarkingDraftRecord,
  actorUid?: string
): Record<string, MarkingDraftRecord> {
  const current = loadMarkingDrafts(actorUid);
  const next = { ...current };
  if (hasNonEmptyDraft(draft)) {
    next[itemId] = draft;
  } else {
    delete next[itemId];
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getDraftStorageKey(actorUid), JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(MARKING_DRAFTS_EVENT));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function clearMarkingDraft(
  itemId: string,
  actorUid?: string
): Record<string, MarkingDraftRecord> {
  const current = loadMarkingDrafts(actorUid);
  if (!(itemId in current)) return current;
  const next = { ...current };
  delete next[itemId];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getDraftStorageKey(actorUid), JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(MARKING_DRAFTS_EVENT));
    } catch {
      // Ignore
    }
  }
  return next;
}

export function subscribeMarkingDrafts(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith(MARKING_DRAFTS_PREFIX)) listener();
  };
  const onCustom = () => listener();
  window.addEventListener('storage', onStorage);
  window.addEventListener(MARKING_DRAFTS_EVENT, onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(MARKING_DRAFTS_EVENT, onCustom);
  };
}

// ==========================================
// Helpers: Test Work, Short Titles, Waiting Time & Returned Stamp
// ==========================================

export function getStaffUserIdSet(
  users?: Array<Pick<UserProfile, 'uid' | 'role'>>,
  extraStaffUids?: string[]
): Set<string> {
  const set = new Set<string>();
  (users || []).forEach((u) => {
    if (u?.uid && (u.role === 'owner' || u.role === 'admin' || u.role === 'teacher')) {
      set.add(u.uid);
    }
  });
  (extraStaffUids || []).forEach((uid) => {
    if (uid) set.add(uid);
  });
  return set;
}

export function resolveMarkerDisplayName(
  markedBy: string | undefined,
  users?: Array<Pick<UserProfile, 'uid' | 'email' | 'displayName'>>,
  fallbackName?: string
): string {
  const raw = (markedBy || '').trim();
  if (!raw) return fallbackName || 'Teacher';
  if (users && users.length > 0) {
    const byUid = users.find((u) => u.uid === raw);
    if (byUid?.displayName) return byUid.displayName;
    const lower = raw.toLowerCase();
    const byEmail = users.find((u) => (u.email || '').toLowerCase() === lower);
    if (byEmail?.displayName) return byEmail.displayName;
  }
  if (raw.includes('@')) {
    return fallbackName || 'Teacher';
  }
  return fallbackName || 'Teacher';
}

export function formatShortLessonName(rawTitle: string, rawLessonCode?: string): string {
  const title = (rawTitle || '').trim();
  const code = (rawLessonCode || extractCanonicalLessonCode(title) || '').trim();

  // Extract short lesson code suffix like "1B", "2C", "10D", "Unit 1"
  let shortCode = '';
  const codeMatch = code.match(/(?:^|[-_\s])(\d+[A-Z])$/i) || title.match(/\bL\d+-(?:A1|A2|B1P?|B2|C1)-U\d+-(\d+[A-Z])\b/i);
  if (codeMatch) {
    shortCode = codeMatch[1].toUpperCase();
  }

  // Strip long canonical lesson codes such as "L3-B1-U01-1B · " or "L2-A2-U02-2C - "
  let cleanTitle = title
    .replace(/\bL\d+-(?:A1|A2|B1P?|B2|C1)-U\d+-[A-Za-z0-9]+\b\s*[·:\-–—]?\s*/gi, '')
    .replace(/^(?:Level\s*\d+\s*[·:\-–—]?\s*)?(?:A1|A2|B1\+?|B2|C1)\s*[·:\-–—]\s*/i, '')
    .replace(/\s*[·:\-–—]\s*(?:Practice Set|Speaking|Writing|Homework)$/i, '')
    .trim();

  if (!cleanTitle) {
    cleanTitle = title || 'Lesson task';
  }

  // Avoid duplicating shortCode if cleanTitle already begins with it (e.g. "1B · Talk about...")
  if (shortCode) {
    const alreadyStartsWithShort = new RegExp(`^${shortCode}\\b`, 'i').test(cleanTitle);
    if (!alreadyStartsWithShort) {
      return `${shortCode} · ${cleanTitle}`;
    }
  }
  return cleanTitle;
}

export function parseSubmittedMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function formatWaitingDuration(
  submittedAt: string,
  nowMs: number = Date.now()
): { label: string; isOverdue3Days: boolean; waitDays: number } {
  const ts = parseSubmittedMs(submittedAt);
  if (!ts) return { label: 'Waiting', isOverdue3Days: false, waitDays: 0 };
  const diffMs = Math.max(0, nowMs - ts);
  const diffHours = Math.floor(diffMs / (60 * 60 * 1000));
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  const isOverdue3Days = diffMs > 3 * 24 * 60 * 60 * 1000;

  if (diffDays >= 1) {
    return {
      label: `Waiting ${diffDays} ${diffDays === 1 ? 'day' : 'days'}`,
      isOverdue3Days,
      waitDays: diffDays,
    };
  }
  if (diffHours >= 1) {
    return {
      label: `Waiting ${diffHours} ${diffHours === 1 ? 'hour' : 'hours'}`,
      isOverdue3Days: false,
      waitDays: 0,
    };
  }
  return {
    label: 'Waiting <1 hour',
    isOverdue3Days: false,
    waitDays: 0,
  };
}

export function formatShortDateTime24(iso?: string, timeZone?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const tz = normalizeTimeZone(timeZone);
  try {
    const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric' }).format(dt);
    const month = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'short' }).format(dt);
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dt);
    return `${day} ${month}, ${time}`;
  } catch {
    return dt.toLocaleString();
  }
}

export function formatTime24Only(iso?: string, timeZone?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const tz = normalizeTimeZone(timeZone);
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dt);
  } catch {
    return '';
  }
}

export function formatReturnedBannerText(params: {
  gradedAt?: string;
  submittedAt?: string;
  score?: number;
  maxScore: number;
  teacherName?: string;
  timeZone?: string;
}): string {
  const stamp = formatShortDateTime24(params.gradedAt || params.submittedAt, params.timeZone);
  const scorePart = typeof params.score === 'number' ? `${params.score}/${params.maxScore}` : null;
  const teacherPart = params.teacherName ? `by ${params.teacherName}` : null;
  return [
    stamp ? `Returned ${stamp}` : 'Returned',
    scorePart,
    teacherPart,
  ]
    .filter(Boolean)
    .join(' · ');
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

function normalizeAnswerFingerprint(contentText?: string, linkUrl?: string): string {
  const cleanText = (contentText || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const cleanLink = (linkUrl || '').trim();
  if (cleanText) return `txt:${cleanText}`;
  if (cleanLink) return `url:${cleanLink.slice(0, 180)}:${cleanLink.length}`;
  return 'empty';
}

function buildTaskIdentityKey(item: {
  studentId: string;
  lessonCode?: string;
  title: string;
  rubricType: 'writing' | 'speaking';
  submission?: Submission;
  attempt?: QuizAttempt;
}): string {
  const canonical = extractCanonicalLessonCode(item.lessonCode || item.title) || (item.lessonCode || '').toUpperCase();
  const taskId =
    item.submission?.homeworkId ||
    item.submission?.quizId ||
    item.attempt?.quizId ||
    canonical ||
    item.title.toLowerCase().replace(/\s+/g, ' ').trim();
  const qPart = item.submission?.questionId || '';
  return `${item.studentId}::${item.rubricType}::${taskId}::${qPart}`;
}

function resolveTaskInstructions(params: {
  submission?: Submission;
  attempt?: QuizAttempt;
  reviewAnswers?: QuizAnswerRecord[];
  quizzesById?: Map<string, Quiz>;
  homeworkById?: Map<string, HomeworkAssignment>;
}): string | undefined {
  const { submission, attempt, reviewAnswers = [], quizzesById, homeworkById } = params;
  if (submission?.homeworkId && homeworkById) {
    const hw = homeworkById.get(submission.homeworkId);
    if (hw?.instructions?.trim()) return hw.instructions.trim();
  }
  if (submission?.quizId && quizzesById) {
    const qz = quizzesById.get(submission.quizId);
    if (qz?.questions && qz.questions.length > 0) {
      if (submission.questionId) {
        const matchQ = qz.questions.find((q) => q.id === submission.questionId);
        if (matchQ?.prompt?.trim()) return matchQ.prompt.trim();
      }
      const isSpeaking = submission.rubricType === 'speaking' || submission.assessmentType === 'Speaking';
      const skillQ = qz.questions.find((q) =>
        isSpeaking ? q.type === 'speaking' || q.skill === 'Speaking' : q.type === 'writing' || q.skill === 'Writing'
      );
      if (skillQ?.prompt?.trim()) return skillQ.prompt.trim();
    }
  }
  const promptFromAnswers = reviewAnswers
    .map((a) => (a.questionPrompt || '').trim())
    .filter(Boolean);
  if (promptFromAnswers.length > 0) {
    return Array.from(new Set(promptFromAnswers)).join('\n');
  }
  if (attempt?.quizId && quizzesById) {
    const qz = quizzesById.get(attempt.quizId);
    if (qz?.instructions?.trim()) return qz.instructions.trim();
  }
  return undefined;
}

export interface BuildMarkingQueueParams {
  submissions: Submission[];
  quizAttempts?: QuizAttempt[];
  classes?: ClassCohort[];
  users?: Array<Pick<UserProfile, 'uid' | 'email' | 'displayName' | 'role'>>;
  quizzes?: Quiz[];
  homeworkList?: HomeworkAssignment[];
  drafts?: Record<string, MarkingDraftRecord>;
  studentId?: string | null;
  includeTestWork?: boolean;
  extraStaffUids?: string[];
}

export function buildUnifiedMarkingItems(params: BuildMarkingQueueParams): UnifiedMarkingItem[] {
  const {
    submissions = [],
    quizAttempts = [],
    classes = [],
    users = [],
    quizzes = [],
    homeworkList = [],
    drafts = {},
    studentId,
    includeTestWork = true,
    extraStaffUids = [],
  } = params;

  const classNameById = new Map<string, string>();
  classes.forEach((c) => {
    if (c?.id) classNameById.set(c.id, c.name);
  });

  const quizzesById = new Map<string, Quiz>();
  quizzes.forEach((q) => {
    if (q?.id) quizzesById.set(q.id, q);
  });

  const homeworkById = new Map<string, HomeworkAssignment>();
  homeworkList.forEach((h) => {
    if (h?.id) homeworkById.set(h.id, h);
  });

  const staffUids = getStaffUserIdSet(users, extraStaffUids);
  const rawItems: UnifiedMarkingItem[] = [];
  const submissionQuizStudentKeys = new Set<string>();

  for (const sub of submissions) {
    if (!sub || sub.isDemoPart7) continue;
    if (studentId && sub.studentId !== studentId) continue;
    if (sub.status !== 'Submitted' && sub.status !== 'Graded') continue;

    const isTestWork = staffUids.has(sub.studentId);
    if (!includeTestWork && isTestWork) continue;

    const isPending = sub.status === 'Submitted';
    const subKey = sub.quizId ? `${sub.studentId}::${sub.quizId}::${sub.status}` : '';
    if (subKey) submissionQuizStudentKeys.add(subKey);

    const isSpeaking = sub.rubricType === 'speaking' || sub.assessmentType === 'Speaking';
    const itemId = `sub:${sub.id}`;
    const itemDraft = isPending && hasNonEmptyDraft(drafts[itemId]) ? drafts[itemId] : undefined;
    const displayStatus: MarkingDisplayStatus = !isPending
      ? 'returned'
      : itemDraft
        ? 'draft'
        : 'to_mark';

    const title = sub.title || 'Student Submission';
    const resolvedClassName =
      sub.className && !/^Level\s+[A-Z0-9+]+$/i.test(sub.className.trim())
        ? sub.className
        : classNameById.get(sub.classId || '') || sub.className || 'Class';

    rawItems.push({
      id: itemId,
      kind: 'submission',
      status: isPending ? 'pending' : 'graded',
      displayStatus,
      studentId: sub.studentId,
      studentName: sub.studentName || 'Student',
      levelId: sub.levelId || 'B2',
      classId: sub.classId || '',
      className: resolvedClassName,
      lessonCode: sub.lessonCode || extractCanonicalLessonCode(title) || undefined,
      unitNumber: sub.unitNumber,
      title,
      shortLessonName: formatShortLessonName(title, sub.lessonCode),
      taskInstructions: resolveTaskInstructions({
        submission: sub,
        quizzesById,
        homeworkById,
      }),
      assessmentType: sub.assessmentType || (isSpeaking ? 'Speaking' : 'Writing'),
      rubricType: isSpeaking ? 'speaking' : 'writing',
      isOptional: isSpeaking ? sub.isOptional !== false : Boolean(sub.isOptional),
      submittedAt: sub.submittedAt || '',
      submittedAtMs: parseSubmittedMs(sub.submittedAt),
      gradedAt: sub.gradedAt,
      markedBy: sub.markedBy,
      markedByName: sub.markedBy ? resolveMarkerDisplayName(sub.markedBy, users) : undefined,
      score: sub.score,
      maxScore: sub.maxScore || 20,
      contentText: sub.contentText || sub.content || '',
      linkUrl: sub.linkUrl || sub.attachmentUrl || undefined,
      wordCount: sub.wordCount ?? countWordsSimple(sub.contentText || sub.content || ''),
      aiDraftScore: sub.aiDraftScore,
      aiDraftFeedback: sub.aiDraftFeedback,
      aiDraftRubricScores: sub.aiDraftRubricScores,
      aiDraftHighlights: sub.aiDraftHighlights,
      approvedFeedback: sub.approvedFeedback,
      rubricScores: sub.rubricScores,
      draft: itemDraft,
      duplicateSaveCount: 1,
      duplicateIds: [itemId],
      isTestWork,
      reviewAnswers: [],
      allAnswers: [],
      submission: sub,
    });
  }

  for (const attempt of quizAttempts) {
    if (!attempt || attempt.isDemoPart7) continue;
    if (studentId && attempt.studentId !== studentId) continue;

    const isTestWork = staffUids.has(attempt.studentId);
    if (!includeTestWork && isTestWork) continue;

    const isPending = isQuizAttemptPendingMarking(attempt);
    const isReviewed = !isPending && isQuizAttemptReviewedByTeacher(attempt);
    if (!isPending && !isReviewed) continue;

    // Avoid showing a duplicate QuizAttempt row when an identical Submission doc already represents it
    const mirrorKey = `${attempt.studentId}::${attempt.quizId}::${isPending ? 'Submitted' : 'Graded'}`;
    if (submissionQuizStudentKeys.has(mirrorKey)) continue;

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
          textParts.push(raw);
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

    const itemId = `qa:${attempt.id}`;
    const itemDraft = isPending && hasNonEmptyDraft(drafts[itemId]) ? drafts[itemId] : undefined;
    const displayStatus: MarkingDisplayStatus = !isPending
      ? 'returned'
      : itemDraft
        ? 'draft'
        : 'to_mark';

    const title = attempt.quizTitle || 'Practice Set Response';
    const resolvedClassName = classNameById.get(attempt.classId || '') || 'Class';

    rawItems.push({
      id: itemId,
      kind: 'quiz_attempt',
      status: isPending ? 'pending' : 'graded',
      displayStatus,
      studentId: attempt.studentId,
      studentName: attempt.studentName || 'Student',
      levelId: attempt.levelId || 'B2',
      classId: attempt.classId || '',
      className: resolvedClassName,
      lessonCode: attempt.lessonCode || extractCanonicalLessonCode(title) || undefined,
      unitNumber: attempt.unitNumber,
      title,
      shortLessonName: formatShortLessonName(title, attempt.lessonCode),
      taskInstructions: resolveTaskInstructions({
        attempt,
        reviewAnswers,
        quizzesById,
      }),
      assessmentType,
      rubricType,
      isOptional,
      submittedAt: attempt.submittedAt || '',
      submittedAtMs: parseSubmittedMs(attempt.submittedAt),
      gradedAt: attempt.overriddenAt,
      markedBy: attempt.overriddenBy,
      markedByName: attempt.overriddenBy ? resolveMarkerDisplayName(attempt.overriddenBy, users) : undefined,
      score,
      maxScore,
      contentText: combinedText,
      linkUrl: extractedLink,
      wordCount: countWordsSimple(combinedText),
      aiDraftFeedback: aiFeedbackCombined || undefined,
      approvedFeedback: teacherComments || attempt.manualOverrideReason || undefined,
      draft: itemDraft,
      duplicateSaveCount: 1,
      duplicateIds: [itemId],
      isTestWork,
      reviewAnswers,
      allAnswers,
      autoScoreSummary:
        typeof attempt.maxScore === 'number' && attempt.maxScore > 0
          ? `Auto-graded: ${attempt.score}/${attempt.maxScore} (${attempt.scorePct}%)`
          : undefined,
      attempt,
    });
  }

  // Collapse duplicate saves of the EXACT same work (same student, lesson & task, same answer, saved within 2 minutes)
  // Different answers remain separate rows labeled Attempt 1, Attempt 2, etc.
  const DEDUP_WINDOW_MS = 2 * 60 * 1000;
  const sortedChrono = [...rawItems].sort((a, b) => a.submittedAtMs - b.submittedAtMs);
  const clusters: UnifiedMarkingItem[][] = [];

  for (const item of sortedChrono) {
    const taskKey = buildTaskIdentityKey(item);
    const ansFp = normalizeAnswerFingerprint(item.contentText, item.linkUrl);

    const matchedCluster = clusters.find((cluster) => {
      const head = cluster[0];
      if (buildTaskIdentityKey(head) !== taskKey) return false;
      const headFp = normalizeAnswerFingerprint(head.contentText, head.linkUrl);
      if (headFp !== ansFp) return false;
      // Within 2 minutes of any item in the cluster
      return cluster.some((member) => Math.abs(member.submittedAtMs - item.submittedAtMs) <= DEDUP_WINDOW_MS);
    });

    if (matchedCluster) {
      matchedCluster.push(item);
    } else {
      clusters.push([item]);
    }
  }

  const collapsed: UnifiedMarkingItem[] = clusters.map((cluster) => {
    // Prefer a returned (graded) item if any save in the duplicate cluster was returned,
    // otherwise prefer an item with a saved draft, then a dedicated Submission doc with content/audio.
    const gradedItem = cluster.find((c) => c.status === 'graded');
    const draftItem = cluster.find((c) => Boolean(c.draft));
    const primary =
      gradedItem ||
      draftItem ||
      cluster.find((c) => c.kind === 'submission' && Boolean(c.contentText || c.linkUrl)) ||
      cluster.find((c) => c.kind === 'submission') ||
      cluster[0];

    const earliestSubmittedAt = cluster.reduce(
      (min, c) => (c.submittedAtMs > 0 && (min.submittedAtMs === 0 || c.submittedAtMs < min.submittedAtMs) ? c : min),
      cluster[0]
    );

    const resolvedDraft =
      primary.status === 'graded'
        ? undefined
        : primary.draft || cluster.find((c) => Boolean(c.draft))?.draft;

    const displayStatus: MarkingDisplayStatus =
      primary.status === 'graded'
        ? 'returned'
        : resolvedDraft
          ? 'draft'
          : 'to_mark';

    return {
      ...primary,
      submittedAt: earliestSubmittedAt.submittedAt || primary.submittedAt,
      submittedAtMs: earliestSubmittedAt.submittedAtMs || primary.submittedAtMs,
      draft: resolvedDraft,
      displayStatus,
      duplicateSaveCount: cluster.length,
      duplicateIds: cluster.map((c) => c.id),
    };
  });

  // Number separate attempts (different answers for the same student, lesson & task)
  const byTaskGroup = new Map<string, UnifiedMarkingItem[]>();
  collapsed.forEach((item) => {
    const taskKey = buildTaskIdentityKey(item);
    const arr = byTaskGroup.get(taskKey) || [];
    arr.push(item);
    byTaskGroup.set(taskKey, arr);
  });

  byTaskGroup.forEach((group) => {
    if (group.length > 1) {
      group.sort((a, b) => a.submittedAtMs - b.submittedAtMs);
      group.forEach((item, idx) => {
        item.attemptNumber = idx + 1;
        item.totalAttemptsForTask = group.length;
      });
    }
  });

  return collapsed;
}

export function countMarkingStatuses(params: Omit<BuildMarkingQueueParams, 'includeTestWork'>): {
  toMark: number;
  drafts: number;
  returned: number;
  testWorkCount: number;
} {
  const all = buildUnifiedMarkingItems({ ...params, includeTestWork: true });
  let toMark = 0;
  let drafts = 0;
  let returned = 0;
  let testWorkCount = 0;

  for (const item of all) {
    if (item.isTestWork) {
      testWorkCount += 1;
      continue;
    }
    if (item.displayStatus === 'to_mark') toMark += 1;
    else if (item.displayStatus === 'draft') drafts += 1;
    else if (item.displayStatus === 'returned') returned += 1;
  }

  return { toMark, drafts, returned, testWorkCount };
}

export function countPendingMarkingItems(
  submissions: Submission[],
  quizAttempts?: QuizAttempt[],
  studentId?: string | null,
  options?: {
    classes?: ClassCohort[];
    users?: Array<Pick<UserProfile, 'uid' | 'email' | 'displayName' | 'role'>>;
    drafts?: Record<string, MarkingDraftRecord>;
    extraStaffUids?: string[];
  }
): number {
  const counts = countMarkingStatuses({
    submissions,
    quizAttempts,
    studentId,
    classes: options?.classes,
    users: options?.users,
    drafts: options?.drafts,
    extraStaffUids: options?.extraStaffUids,
  });
  return counts.toMark;
}
