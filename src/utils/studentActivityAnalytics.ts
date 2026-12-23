import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AttendanceRecord,
  AuditLogEntry,
  ClassCohort,
  ClassSession,
  DirectMessage,
  LessonItem,
  Quiz,
  QuizAnswerRecord,
  QuizAttempt,
  StudentActivityEvent,
  StudentMasteryDoc,
  StudentPresenceDoc,
  Submission,
  UserProfile,
} from '../types/hq';
import { buildUnifiedMarkingItems, UnifiedMarkingItem } from './markingQueue';
import {
  EmpowerLessonStructureItem,
  getStructureItemsForLevel,
} from './levelTemplateEngine';
import { formatLevelDisplayCode, isSameLevel, normalizeLevelId } from './quizEngine';
import { extractCanonicalLessonCode } from './sessionLessonResolver';

// ==========================================
// 1. Canonical Level Naming (Single Source of Truth)
// ==========================================

export interface CanonicalLevelInfo {
  canonicalId: string; // 'A1' | 'A2' | 'B1' | 'B1P' | 'B2' | 'C1'
  cefrCode: string; // 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'C1'
  displayName: string; // 'B1 Pre-Intermediate'
  shortTitle: string; // 'Pre-Intermediate'
  internalCode: string; // 'L3' (only for tooltips)
  order: number;
}

const CANONICAL_LEVEL_MAP: Record<string, CanonicalLevelInfo> = {
  A1: {
    canonicalId: 'A1',
    cefrCode: 'A1',
    displayName: 'A1 Starter',
    shortTitle: 'Starter',
    internalCode: 'L1',
    order: 1,
  },
  A2: {
    canonicalId: 'A2',
    cefrCode: 'A2',
    displayName: 'A2 Elementary',
    shortTitle: 'Elementary',
    internalCode: 'L2',
    order: 2,
  },
  B1: {
    canonicalId: 'B1',
    cefrCode: 'B1',
    displayName: 'B1 Pre-Intermediate',
    shortTitle: 'Pre-Intermediate',
    internalCode: 'L3',
    order: 3,
  },
  B1P: {
    canonicalId: 'B1P',
    cefrCode: 'B1+',
    displayName: 'B1+ Intermediate',
    shortTitle: 'Intermediate',
    internalCode: 'L4',
    order: 4,
  },
  B2: {
    canonicalId: 'B2',
    cefrCode: 'B2',
    displayName: 'B2 Upper-Intermediate',
    shortTitle: 'Upper-Intermediate',
    internalCode: 'L5',
    order: 5,
  },
  C1: {
    canonicalId: 'C1',
    cefrCode: 'C1',
    displayName: 'C1 Advanced',
    shortTitle: 'Advanced',
    internalCode: 'L6',
    order: 6,
  },
};

export const ALL_CANONICAL_LEVELS: CanonicalLevelInfo[] = [
  CANONICAL_LEVEL_MAP.A1,
  CANONICAL_LEVEL_MAP.A2,
  CANONICAL_LEVEL_MAP.B1,
  CANONICAL_LEVEL_MAP.B1P,
  CANONICAL_LEVEL_MAP.B2,
  CANONICAL_LEVEL_MAP.C1,
];

export function getLevelDisplayInfo(rawLevelId?: string | null): CanonicalLevelInfo {
  const norm = normalizeLevelId(rawLevelId || 'B2');
  if (CANONICAL_LEVEL_MAP[norm]) {
    return CANONICAL_LEVEL_MAP[norm];
  }
  const code = formatLevelDisplayCode(norm);
  return {
    canonicalId: norm,
    cefrCode: code,
    displayName: code,
    shortTitle: code,
    internalCode: norm,
    order: 99,
  };
}

// ==========================================
// 2. Date, Time & Timezone Formatting
// ==========================================

export const DEFAULT_TEACHER_TIMEZONE = 'Asia/Jakarta';

export function parseTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis();
    if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
  }
  return 0;
}

/**
 * Consistent format across the entire Student Activity module: "23 Dec 2026, 11:42"
 */
export function formatDateTimeInTz(ms: number, timeZone: string): string {
  if (!ms) return '—';
  const tz = timeZone || DEFAULT_TEACHER_TIMEZONE;
  try {
    const d = new Date(ms);
    const datePart = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
    const timePart = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    return `${datePart}, ${timePart}`;
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ', ');
  }
}

export function formatTimeOnlyInTz(ms: number, timeZone: string): string {
  if (!ms) return '—';
  const tz = timeZone || DEFAULT_TEACHER_TIMEZONE;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

export function formatDateOnlyInTz(ms: number, timeZone: string): string {
  if (!ms) return '—';
  const tz = timeZone || DEFAULT_TEACHER_TIMEZONE;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function getIsoDayInTz(ms: number, timeZone: string): string {
  if (!ms) return '';
  const tz = timeZone || DEFAULT_TEACHER_TIMEZONE;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function formatDayHeadingInTz(ms: number, nowMs: number, timeZone: string): string {
  if (!ms) return 'Unknown date';
  const targetDay = getIsoDayInTz(ms, timeZone);
  const todayDay = getIsoDayInTz(nowMs, timeZone);
  const yesterdayDay = getIsoDayInTz(nowMs - 86400000, timeZone);
  if (targetDay === todayDay) return 'Today';
  if (targetDay === yesterdayDay) return 'Yesterday';
  return formatDateOnlyInTz(ms, timeZone);
}

export function formatRelativeActivityInTz(
  lastMs: number,
  nowMs: number,
  timeZone: string
): string {
  if (!lastMs) return 'No activity yet';
  const diffMs = Math.max(0, nowMs - lastMs);
  const diffMin = Math.floor(diffMs / 60000);
  const targetDay = getIsoDayInTz(lastMs, timeZone);
  const todayDay = getIsoDayInTz(nowMs, timeZone);
  const yesterdayDay = getIsoDayInTz(nowMs - 86400000, timeZone);
  const timeStr = formatTimeOnlyInTz(lastMs, timeZone);

  if (diffMin < 1) return 'Just now';
  if (targetDay === todayDay) return `Today, ${timeStr}`;
  if (targetDay === yesterdayDay) return `Yesterday, ${timeStr}`;
  const diffDays = Math.max(1, Math.floor(diffMs / 86400000));
  if (diffDays < 14) return `${diffDays} days ago`;
  return formatDateTimeInTz(lastMs, timeZone);
}

export function getTimeZoneDisplayName(timeZone?: string): string {
  const tz = timeZone || DEFAULT_TEACHER_TIMEZONE;
  try {
    const cityPart = tz.includes('/') ? tz.split('/').pop()?.replace(/_/g, ' ') || tz : tz;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const rawOffset = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    const offset = rawOffset.replace(/^GMT/, 'UTC');
    return offset ? `${cityPart}, ${offset}` : cityPart;
  } catch {
    return tz;
  }
}

export function formatStudentLocationAndLocalTime(
  student: UserProfile,
  nowMs: number
): string {
  const tz = student.timeZone || 'Asia/Yangon';
  const tzCity = tz.includes('/') ? tz.split('/').pop()?.replace(/_/g, ' ') || '' : '';
  const place = (student.city || '').trim() || tzCity || (student.countryName || student.country || '').trim() || 'Myanmar';
  const localClock = formatTimeOnlyInTz(nowMs, tz);
  return `${place}, ${localClock} local time`;
}

export function formatDurationCompact(seconds: number): string {
  const sec = Math.max(0, Math.round(seconds || 0));
  if (sec === 0) return '—';
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  }
  return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
}

export function getInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'S';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

// ==========================================
// 3. Real Student Status (Data Rules 1 & 2)
// ==========================================

export type ComputedStudentStatusKind =
  | 'online'
  | 'active_today'
  | 'active_week'
  | 'inactive'
  | 'no_activity';

export interface ComputedStudentStatus {
  kind: ComputedStudentStatusKind;
  isOnlineNow: boolean;
  label: string; // "Online", "Active today", "Active this week", "Inactive 9 days", "No activity"
  headerSentence: string; // "Last practised today at 11:42" or "Not active for 9 days"
  lastActivityMs: number;
  lastActivityRelative: string;
  lastActivityExactTeacher: string;
  lastActivityExactStudent: string;
  lastActivitySource: 'presence' | 'practice' | 'submission' | 'event' | 'none';
  inactiveDays: number | null;
  isInactive7d: boolean;
  activeToday: boolean;
  activeThisWeek: boolean;
}

export const ONLINE_HEARTBEAT_WINDOW_MS = 5 * 60 * 1000;

export function computeRealStudentStatus(params: {
  presence?: StudentPresenceDoc;
  attempts: QuizAttempt[];
  submissions: Submission[];
  events: StudentActivityEvent[];
  nowMs: number;
  teacherTimeZone: string;
  studentTimeZone?: string;
}): ComputedStudentStatus {
  const { presence, attempts, submissions, events, nowMs, teacherTimeZone, studentTimeZone } = params;

  const presenceMs = presence
    ? parseTimestampMs(presence.lastActiveAt) || parseTimestampMs(presence.updatedAt)
    : 0;
  const latestAttemptMs = attempts.reduce(
    (max, a) => Math.max(max, parseTimestampMs(a.submittedAt)),
    0
  );
  const latestSubMs = submissions.reduce(
    (max, s) => Math.max(max, parseTimestampMs(s.submittedAt)),
    0
  );
  const latestEventMs = events.reduce(
    (max, e) => Math.max(max, parseTimestampMs(e.createdAt) || parseTimestampMs(e.createdAtIso)),
    0
  );

  let lastActivityMs = 0;
  let lastActivitySource: ComputedStudentStatus['lastActivitySource'] = 'none';

  const candidates: Array<{ ms: number; src: ComputedStudentStatus['lastActivitySource'] }> = [
    { ms: presenceMs, src: 'presence' },
    { ms: latestEventMs, src: 'event' },
    { ms: latestSubMs, src: 'submission' },
    { ms: latestAttemptMs, src: 'practice' },
  ];
  for (const c of candidates) {
    if (c.ms >= lastActivityMs && c.ms > 0) {
      lastActivityMs = c.ms;
      lastActivitySource = c.src;
    }
  }

  // Rule 2: Online now = heartbeat or activity within the last 5 minutes (and not explicitly closed/offline)
  const presenceFresh =
    Boolean(presence) &&
    presence?.status !== 'offline' &&
    presenceMs > 0 &&
    nowMs - presenceMs <= ONLINE_HEARTBEAT_WINDOW_MS;
  const recentNonPresenceActivity =
    lastActivityMs > 0 &&
    nowMs - lastActivityMs <= ONLINE_HEARTBEAT_WINDOW_MS &&
    presence?.status !== 'offline';
  const isOnlineNow = presenceFresh || recentNonPresenceActivity;

  const todayIso = getIsoDayInTz(nowMs, teacherTimeZone);
  const lastDayIso = lastActivityMs ? getIsoDayInTz(lastActivityMs, teacherTimeZone) : '';
  const activeToday = Boolean(lastActivityMs) && lastDayIso === todayIso;
  const diffMs = lastActivityMs ? Math.max(0, nowMs - lastActivityMs) : 0;
  const diffDays = lastActivityMs ? Math.floor(diffMs / 86400000) : null;
  const activeThisWeek = Boolean(lastActivityMs) && diffMs < 7 * 86400000;
  const isInactive7d = !lastActivityMs || diffMs >= 7 * 86400000;

  let kind: ComputedStudentStatusKind = 'no_activity';
  let label = 'No activity';

  if (isOnlineNow) {
    kind = 'online';
    label = 'Online';
  } else if (activeToday) {
    kind = 'active_today';
    label = 'Active today';
  } else if (activeThisWeek) {
    kind = 'active_week';
    label = 'Active this week';
  } else if (lastActivityMs > 0) {
    kind = 'inactive';
    const days = Math.max(1, diffDays ?? 1);
    label = `Inactive ${days} ${days === 1 ? 'day' : 'days'}`;
  }

  const lastActivityRelative = formatRelativeActivityInTz(lastActivityMs, nowMs, teacherTimeZone);
  const lastActivityExactTeacher = formatDateTimeInTz(lastActivityMs, teacherTimeZone);
  const lastActivityExactStudent = formatDateTimeInTz(
    lastActivityMs,
    studentTimeZone || 'Asia/Yangon'
  );

  // Plain-language header sentence
  let headerSentence = 'No activity recorded yet';
  if (isOnlineNow) {
    const activeDetail = (presence?.currentActivity || '').trim();
    headerSentence = activeDetail ? `Online now — ${activeDetail}` : 'Online now';
  } else if (lastActivityMs > 0) {
    const verb =
      lastActivitySource === 'practice'
        ? 'Last practised'
        : lastActivitySource === 'submission'
          ? 'Last submitted work'
          : 'Last active';
    const timeStr = formatTimeOnlyInTz(lastActivityMs, teacherTimeZone);
    const yesterdayIso = getIsoDayInTz(nowMs - 86400000, teacherTimeZone);
    if (lastDayIso === todayIso) {
      headerSentence = `${verb} today at ${timeStr}`;
    } else if (lastDayIso === yesterdayIso) {
      headerSentence = `${verb} yesterday at ${timeStr}`;
    } else if (diffDays !== null && diffDays >= 7) {
      headerSentence = `Not active for ${diffDays} days`;
    } else {
      headerSentence = `${verb} on ${formatDateTimeInTz(lastActivityMs, teacherTimeZone)}`;
    }
  }

  return {
    kind,
    isOnlineNow,
    label,
    headerSentence,
    lastActivityMs,
    lastActivityRelative,
    lastActivityExactTeacher,
    lastActivityExactStudent,
    lastActivitySource,
    inactiveDays: diffDays,
    isInactive7d,
    activeToday,
    activeThisWeek,
  };
}

// ==========================================
// 4. Attempt Deduplication & Classification
// ==========================================

export type PracticeAttemptType = 'Lesson practice' | 'Review bank';

export interface DeduplicatedAttempt {
  primary: QuizAttempt;
  attemptType: PracticeAttemptType;
  lessonCode: string; // canonical or empty
  unitNumber: number | null;
  duplicateSaveCount: number;
  duplicateRecords: QuizAttempt[];
  submittedAtMs: number;
  autoGradedPct: number | null;
  autoGradedScore: number;
  autoGradedMax: number;
}

export function classifyAttemptType(attempt: QuizAttempt, quizzesById?: Map<string, Quiz>): PracticeAttemptType {
  const q = quizzesById?.get(attempt.quizId);
  if (q?.practiceKind && q.practiceKind !== 'lesson_practice') {
    return 'Review bank';
  }
  const idLower = (attempt.quizId || '').toLowerCase();
  const titleLower = (attempt.quizTitle || '').toLowerCase();
  if (
    idLower.includes('review') ||
    idLower.includes('bank') ||
    idLower.includes('mixed') ||
    idLower.includes('unit_rev') ||
    idLower.startsWith('web_practice_') ||
    titleLower.includes('review bank') ||
    titleLower.includes('unit review') ||
    titleLower.includes('mixed review') ||
    titleLower.includes('skill review') ||
    titleLower.includes('progress test') ||
    titleLower.includes('unit test') ||
    titleLower.includes('midterm') ||
    titleLower.includes('final exam')
  ) {
    return 'Review bank';
  }
  return 'Lesson practice';
}

export function resolveAttemptLessonCode(
  attempt: QuizAttempt,
  quizzesById?: Map<string, Quiz>
): string {
  const fromField = extractCanonicalLessonCode(attempt.lessonCode);
  if (fromField) return fromField;
  const q = quizzesById?.get(attempt.quizId);
  const fromQuiz = extractCanonicalLessonCode(q?.lessonCode || q?.id || q?.title);
  if (fromQuiz) return fromQuiz;
  const fromId = extractCanonicalLessonCode(attempt.quizId);
  if (fromId) return fromId;
  const fromTitle = extractCanonicalLessonCode(attempt.quizTitle);
  if (fromTitle) return fromTitle;
  return (attempt.lessonCode || '').trim().toUpperCase();
}

export function computeAutoGradedScoreForAttempt(attempt: QuizAttempt): {
  score: number;
  maxScore: number;
  pct: number | null;
} {
  if (typeof attempt.maxScore === 'number' && attempt.maxScore > 0) {
    const score = typeof attempt.score === 'number' ? attempt.score : 0;
    const pct =
      typeof attempt.scorePct === 'number'
        ? Math.round(attempt.scorePct)
        : Math.round((score / attempt.maxScore) * 100);
    return { score, maxScore: attempt.maxScore, pct };
  }
  const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
  const autoAnswers = answers.filter(
    (a) => a && !a.skipped && !a.needsTeacherReview && a.status !== 'Waiting for teacher'
  );
  if (autoAnswers.length > 0) {
    const maxScore = autoAnswers.reduce((s, a) => s + (a.maxPoints || 1), 0);
    const score = autoAnswers.reduce((s, a) => s + (a.pointsEarned || (a.isCorrect ? 1 : 0)), 0);
    return {
      score,
      maxScore,
      pct: maxScore > 0 ? Math.round((score / maxScore) * 100) : null,
    };
  }
  return { score: 0, maxScore: 0, pct: null };
}

function buildAttemptDedupSignature(attempt: QuizAttempt, lessonCode: string): string {
  const keyPart = lessonCode || attempt.quizId || (attempt.quizTitle || '').trim().toLowerCase();
  const ansCount = Array.isArray(attempt.answers) ? attempt.answers.length : 0;
  return `${attempt.studentId}::${keyPart}::${attempt.score ?? 0}/${attempt.maxScore ?? 0}::${ansCount}`;
}

/**
 * Deduplicates rapid duplicate saves (within 120 seconds) of the same practice attempt.
 * Keeps the richest/latest record as primary and tracks `duplicateSaveCount` so nothing is hidden.
 */
export function deduplicateQuizAttempts(
  attempts: QuizAttempt[],
  quizzesById?: Map<string, Quiz>
): { items: DeduplicatedAttempt[]; duplicateCountRemoved: number } {
  const sorted = [...attempts]
    .filter((a) => Boolean(a) && !a.isDemoPart7)
    .sort((a, b) => parseTimestampMs(b.submittedAt) - parseTimestampMs(a.submittedAt));

  const clusters: QuizAttempt[][] = [];
  const DEDUP_WINDOW_MS = 120 * 1000;

  for (const att of sorted) {
    const attMs = parseTimestampMs(att.submittedAt);
    const code = resolveAttemptLessonCode(att, quizzesById);
    const sig = buildAttemptDedupSignature(att, code);

    const existingCluster = clusters.find((cluster) => {
      const head = cluster[0];
      const headMs = parseTimestampMs(head.submittedAt);
      const headCode = resolveAttemptLessonCode(head, quizzesById);
      const headSig = buildAttemptDedupSignature(head, headCode);
      if (sig === headSig && Math.abs(headMs - attMs) <= DEDUP_WINDOW_MS) {
        return true;
      }
      // Also collapse identical quizId + studentId submitted within 20 seconds (double-click submit race)
      if (
        head.studentId === att.studentId &&
        head.quizId === att.quizId &&
        Math.abs(headMs - attMs) <= 20 * 1000
      ) {
        return true;
      }
      return false;
    });

    if (existingCluster) {
      existingCluster.push(att);
    } else {
      clusters.push([att]);
    }
  }

  let duplicateCountRemoved = 0;
  const items: DeduplicatedAttempt[] = clusters.map((cluster) => {
    if (cluster.length > 1) {
      duplicateCountRemoved += cluster.length - 1;
    }
    // Prefer the record with the most answers / best score / latest timestamp
    const ordered = [...cluster].sort((a, b) => {
      const ansDiff = (b.answers?.length || 0) - (a.answers?.length || 0);
      if (ansDiff !== 0) return ansDiff;
      const pctDiff = (b.scorePct || 0) - (a.scorePct || 0);
      if (pctDiff !== 0) return pctDiff;
      return parseTimestampMs(b.submittedAt) - parseTimestampMs(a.submittedAt);
    });
    const primary = ordered[0];
    const lessonCode = resolveAttemptLessonCode(primary, quizzesById);
    const attemptType = classifyAttemptType(primary, quizzesById);
    const autoScore = computeAutoGradedScoreForAttempt(primary);
    const unitMatch = lessonCode.match(/-U(\d+)-/i);
    const unitNumber =
      typeof primary.unitNumber === 'number' && primary.unitNumber > 0
        ? primary.unitNumber
        : unitMatch
          ? Number(unitMatch[1])
          : quizzesById?.get(primary.quizId)?.unitNumber ?? null;

    return {
      primary,
      attemptType,
      lessonCode,
      unitNumber,
      duplicateSaveCount: cluster.length,
      duplicateRecords: ordered,
      submittedAtMs: parseTimestampMs(primary.submittedAt),
      autoGradedPct: autoScore.pct,
      autoGradedScore: autoScore.score,
      autoGradedMax: autoScore.maxScore,
    };
  });

  items.sort((a, b) => b.submittedAtMs - a.submittedAtMs);
  return { items, duplicateCountRemoved };
}

// ==========================================
// 5. Deduplicated Writing & Speaking Items
// ==========================================

export interface CleanWritingSpeakingItem extends UnifiedMarkingItem {
  duplicateCount: number;
  promptPreview: string;
  markerName?: string;
}

export function buildDeduplicatedWritingSpeakingItems(params: {
  submissions: Submission[];
  quizAttempts: QuizAttempt[];
  classes: ClassCohort[];
  studentId?: string | null;
}): { items: CleanWritingSpeakingItem[]; pending: CleanWritingSpeakingItem[]; marked: CleanWritingSpeakingItem[]; duplicatesRemoved: number } {
  const rawItems = buildUnifiedMarkingItems({
    submissions: params.submissions.filter((s) => !s.isDemoPart7),
    quizAttempts: params.quizAttempts.filter((a) => !a.isDemoPart7),
    classes: params.classes,
    studentId: params.studentId,
  });

  // Sort newest first; prefer dedicated Submission docs over QuizAttempt duplicates when merging
  const sorted = [...rawItems].sort((a, b) => {
    const tDiff = parseTimestampMs(b.submittedAt) - parseTimestampMs(a.submittedAt);
    if (Math.abs(tDiff) > 120000) return tDiff;
    if (a.kind !== b.kind) return a.kind === 'submission' ? -1 : 1;
    return tDiff;
  });

  const groups: UnifiedMarkingItem[][] = [];
  for (const item of sorted) {
    const itemMs = parseTimestampMs(item.submittedAt);
    const normCode = extractCanonicalLessonCode(item.lessonCode || item.title) || (item.lessonCode || '').toUpperCase();
    const normTitle = (item.title || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const normContent = (item.contentText || item.linkUrl || '').trim().slice(0, 140).toLowerCase();

    const matched = groups.find((grp) => {
      const head = grp[0];
      if (head.studentId !== item.studentId) return false;
      if (head.rubricType !== item.rubricType) return false;
      if (head.status !== item.status) return false;

      const headCode = extractCanonicalLessonCode(head.lessonCode || head.title) || (head.lessonCode || '').toUpperCase();
      const headTitle = (head.title || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const headContent = (head.contentText || head.linkUrl || '').trim().slice(0, 140).toLowerCase();
      const headMs = parseTimestampMs(head.submittedAt);

      // Same lesson/title & same content or within 5 minutes -> duplicate save / Submission+QuizAttempt mirror
      const sameTask =
        (normCode && headCode && normCode === headCode) ||
        normTitle === headTitle ||
        (head.submission?.quizId && item.attempt?.quizId && head.submission.quizId === item.attempt.quizId) ||
        (head.attempt?.quizId && item.submission?.quizId && head.attempt.quizId === item.submission.quizId);

      if (!sameTask) return false;
      if (normContent && headContent && normContent === headContent) return true;
      if (Math.abs(headMs - itemMs) <= 5 * 60 * 1000) return true;
      return false;
    });

    if (matched) {
      matched.push(item);
    } else {
      groups.push([item]);
    }
  }

  let duplicatesRemoved = 0;
  const cleaned: CleanWritingSpeakingItem[] = groups.map((grp) => {
    if (grp.length > 1) duplicatesRemoved += grp.length - 1;
    // Prefer submission doc or item with audio/text
    const primary =
      grp.find((g) => g.kind === 'submission' && (g.linkUrl || g.contentText)) ||
      grp.find((g) => Boolean(g.linkUrl || g.contentText)) ||
      grp[0];

    const firstPrompt =
      primary.reviewAnswers?.[0]?.questionPrompt ||
      (primary.contentText ? primary.contentText.split('\n')[0] : '') ||
      primary.title;

    const markerName =
      primary.submission?.markedBy ||
      primary.attempt?.overriddenBy ||
      undefined;

    return {
      ...primary,
      // Explicitly strip autoScoreSummary for pending teacher-marked items (Rule: never show "Auto-graded 12/12" next to Waiting for marking)
      autoScoreSummary: primary.status === 'pending' ? undefined : primary.autoScoreSummary,
      duplicateCount: grp.length,
      promptPreview: (firstPrompt || primary.title || '').trim(),
      markerName,
    };
  });

  cleaned.sort((a, b) => parseTimestampMs(b.submittedAt) - parseTimestampMs(a.submittedAt));

  return {
    items: cleaned,
    pending: cleaned.filter((i) => i.status === 'pending'),
    marked: cleaned.filter((i) => i.status === 'graded'),
    duplicatesRemoved,
  };
}

// ==========================================
// 6. Real Level Lessons & Per-Lesson Progress (Data Rule 5)
// ==========================================

export type LessonProgressStatus = 'Completed' | 'In progress' | 'Not started';
export type LessonWritingSpeakingStatus =
  | 'Not required'
  | 'To submit'
  | 'Waiting for marking'
  | 'Marked';

export interface StudentLessonRow {
  id: string;
  lessonCode: string;
  shortCode: string;
  title: string;
  unitNumber: number;
  unitName: string;
  status: LessonProgressStatus;
  bestScorePct: number | null;
  latestScorePct: number | null;
  attemptsCount: number;
  totalTimeSec: number;
  lastAttemptMs: number;
  writingSpeakingStatus: LessonWritingSpeakingStatus;
  attempts: DeduplicatedAttempt[];
}

export interface StudentUnitGroup {
  unitNumber: number;
  unitName: string;
  lessons: StudentLessonRow[];
  completedCount: number;
  totalCount: number;
  averageScorePct: number | null;
}

export function getCanonicalLessonsForLevel(
  levelId: string,
  lessonItems: LessonItem[],
  studentClassIds: Set<string>
): EmpowerLessonStructureItem[] {
  const normLevel = normalizeLevelId(levelId);
  const structure = getStructureItemsForLevel(normLevel, lessonItems);
  if (structure.length > 0) {
    return structure;
  }

  // Fallback: match lessonItems using isSameLevel (never strict ===)
  const seen = new Set<string>();
  const matched = lessonItems
    .filter((li) => {
      if (!isSameLevel(li.levelId, normLevel)) return false;
      if (li.classId && !studentClassIds.has(li.classId)) return false;
      const key = (li.lessonCode || li.id).toUpperCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.unitNumber - b.unitNumber || a.order - b.order);

  return matched.map((li, idx) => {
    const code = li.lessonCode || li.id;
    const shortCode = li.shortLessonCode || code.split('-').pop() || '';
    return {
      levelNo: getLevelDisplayInfo(normLevel).order,
      levelId: normLevel,
      displayCode: formatLevelDisplayCode(normLevel),
      unitNumber: li.unitNumber,
      unitName: li.topic || `Unit ${li.unitNumber}`,
      unitTopicLabel: `Unit ${li.unitNumber}`,
      shortLessonCode: shortCode,
      lessonCode: code,
      lessonName: li.title,
      lessonType: li.lessonType || 'Core lesson',
      countsAsClassDay: li.countsAsClassDay !== false,
      coreDayNo: li.dayNo || null,
      objective: li.objective || '',
      grammar: li.grammar || '',
      vocabulary: li.vocabulary || '',
      pronunciation: li.pronunciation || '',
      everydayEnglishOrWriting: li.everydayEnglishOrWriting || '',
      framework: '',
      practiceSetId: li.practiceSetId || `${code}-PRAC`,
      order: idx + 1,
    };
  });
}

function doesAttemptMatchLesson(
  attempt: DeduplicatedAttempt,
  lesson: EmpowerLessonStructureItem,
  studentLevelId: string,
  lessonQuizId?: string
): boolean {
  // Unit Review Bank and Mixed Review sets NEVER complete or match an individual lesson
  if (attempt.attemptType !== 'Lesson practice') {
    return false;
  }

  const targetCode = lesson.lessonCode.toUpperCase();
  const targetShort = lesson.shortLessonCode.toUpperCase();
  const targetPracId = (lesson.practiceSetId || '').toLowerCase();
  const qId = (attempt.primary.quizId || '').toLowerCase();

  if (lessonQuizId && qId === lessonQuizId.toLowerCase()) {
    return true;
  }
  if (attempt.lessonCode && attempt.lessonCode.toUpperCase() === targetCode) {
    return true;
  }
  if (targetPracId && (qId === targetPracId || qId.includes(targetCode.toLowerCase()))) {
    return true;
  }
  const titleUpper = (attempt.primary.quizTitle || '').toUpperCase();
  if (targetCode && titleUpper.includes(targetCode)) {
    return true;
  }
  // Match short code (e.g. "1A") only when attempt is a Lesson practice in the same level
  if (targetShort && isSameLevel(attempt.primary.levelId, studentLevelId)) {
    const shortRegex = new RegExp(`(^|[\\s\\-·:\\[(])${targetShort}([\\s\\-·:\\])]|$)`, 'i');
    if (shortRegex.test(attempt.primary.quizTitle || '') || shortRegex.test(attempt.primary.lessonCode || '')) {
      return true;
    }
  }
  return false;
}

export function buildStudentLessonProgress(params: {
  levelId: string;
  lessonItems: LessonItem[];
  studentClassIds: Set<string>;
  dedupedAttempts: DeduplicatedAttempt[];
  writingSpeakingItems: CleanWritingSpeakingItem[];
  quizzes: Quiz[];
}): {
  lessons: StudentLessonRow[];
  units: StudentUnitGroup[];
  completedCount: number;
  completedLessonCodes: string[];
  totalCount: number;
} {
  const { levelId, lessonItems, studentClassIds, dedupedAttempts, writingSpeakingItems, quizzes } = params;
  const canonicalLessons = getCanonicalLessonsForLevel(levelId, lessonItems, studentClassIds);

  const lessons: StudentLessonRow[] = canonicalLessons.map((lesson) => {
    // Check if this lesson has a dedicated practice set quiz (exclude Unit Review Bank & Mixed Review)
    const lessonQuiz = quizzes.find(
      (q) =>
        isSameLevel(q.levelId, levelId) &&
        (!q.practiceKind || q.practiceKind === 'lesson_practice') &&
        ((q.lessonCode || '').toUpperCase() === lesson.lessonCode.toUpperCase() ||
          q.id.toLowerCase() === (lesson.practiceSetId || '').toLowerCase())
    );

    const matchingAttempts = dedupedAttempts.filter((att) =>
      doesAttemptMatchLesson(att, lesson, levelId, lessonQuiz?.id)
    );
    const matchingWs = writingSpeakingItems.filter((item) => {
      const code = extractCanonicalLessonCode(item.lessonCode || item.title) || (item.lessonCode || '').toUpperCase();
      if (code && code === lesson.lessonCode.toUpperCase()) return true;
      if (lesson.shortLessonCode && code && code === lesson.shortLessonCode.toUpperCase()) return true;
      if (item.title.toUpperCase().includes(lesson.lessonCode.toUpperCase())) return true;
      return false;
    });

    const hasPendingWs = matchingWs.some((i) => i.status === 'pending');
    const hasMarkedWs = matchingWs.some((i) => i.status === 'graded');

    const quizRequiresWs = Boolean(
      lessonQuiz?.questions?.some(
        (q) => (q.type === 'writing' || q.type === 'speaking') && !q.isOptional
      )
    );

    let writingSpeakingStatus: LessonWritingSpeakingStatus = 'Not required';
    if (hasPendingWs) writingSpeakingStatus = 'Waiting for marking';
    else if (hasMarkedWs) writingSpeakingStatus = 'Marked';
    else if (quizRequiresWs) writingSpeakingStatus = 'To submit';

    const scoredPcts = matchingAttempts
      .map((a) => a.autoGradedPct)
      .filter((v): v is number => v !== null);
    const bestScorePct = scoredPcts.length > 0 ? Math.max(...scoredPcts) : null;
    const latestScorePct = matchingAttempts[0]?.autoGradedPct ?? null;
    const totalTimeSec = matchingAttempts.reduce(
      (sum, a) => sum + (a.primary.timeTakenSeconds || 0),
      0
    );
    const lastAttemptMs = matchingAttempts[0]?.submittedAtMs || 0;

    // A lesson is Completed ONLY when the student has submitted that lesson's own practice set at least once.
    // Unit Review Bank, Mixed Review, and standalone submissions do not complete a lesson.
    let status: LessonProgressStatus = 'Not started';
    if (matchingAttempts.length > 0) {
      status = 'Completed';
    } else if (matchingWs.length > 0) {
      status = 'In progress';
    }

    return {
      id: lesson.lessonCode,
      lessonCode: lesson.lessonCode,
      shortCode: lesson.shortLessonCode || lesson.lessonCode.split('-').pop() || lesson.lessonCode,
      title: lesson.lessonName,
      unitNumber: lesson.unitNumber,
      unitName: lesson.unitName || `Unit ${lesson.unitNumber}`,
      status,
      bestScorePct,
      latestScorePct,
      attemptsCount: matchingAttempts.length,
      totalTimeSec,
      lastAttemptMs,
      writingSpeakingStatus,
      attempts: matchingAttempts,
    };
  });

  // Group by unit
  const unitMap = new Map<number, StudentLessonRow[]>();
  for (const row of lessons) {
    const arr = unitMap.get(row.unitNumber) || [];
    arr.push(row);
    unitMap.set(row.unitNumber, arr);
  }

  const units: StudentUnitGroup[] = Array.from(unitMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([unitNumber, unitLessons]) => {
      const completedCount = unitLessons.filter((l) => l.status === 'Completed').length;
      const bestScores = unitLessons
        .map((l) => l.bestScorePct)
        .filter((v): v is number => v !== null);
      const averageScorePct =
        bestScores.length > 0
          ? Math.round(bestScores.reduce((a, b) => a + b, 0) / bestScores.length)
          : null;
      return {
        unitNumber,
        unitName: unitLessons[0]?.unitName || `Unit ${unitNumber}`,
        lessons: unitLessons,
        completedCount,
        totalCount: unitLessons.length,
        averageScorePct,
      };
    });

  const completedLessons = lessons.filter((l) => l.status === 'Completed');
  const completedCount = completedLessons.length;
  const completedLessonCodes = completedLessons.map((l) => l.lessonCode);
  return {
    lessons,
    units,
    completedCount,
    completedLessonCodes,
    totalCount: lessons.length,
  };
}

// ==========================================
// 7. Best-Lesson Average Score (Data Rule 4)
// ==========================================

export const AVERAGE_SCORE_DEFINITION =
  "Average of each student's best score per lesson, auto-graded questions only. Writing and speaking are included after teacher marking.";

export function computeStudentBestAverageScore(params: {
  dedupedAttempts: DeduplicatedAttempt[];
  markedWritingSpeaking: CleanWritingSpeakingItem[];
}): number | null {
  const bestByKey = new Map<string, number>();

  for (const att of params.dedupedAttempts) {
    if (att.autoGradedPct === null) continue;
    const key = att.lessonCode || att.primary.quizId || att.primary.id;
    const prev = bestByKey.get(key);
    if (prev === undefined || att.autoGradedPct > prev) {
      bestByKey.set(key, att.autoGradedPct);
    }
  }

  for (const ws of params.markedWritingSpeaking) {
    if (typeof ws.score !== 'number' || !ws.maxScore) continue;
    const pct = Math.round((ws.score / ws.maxScore) * 100);
    const key = `ws::${ws.lessonCode || ws.id}`;
    const prev = bestByKey.get(key);
    if (prev === undefined || pct > prev) {
      bestByKey.set(key, pct);
    }
  }

  const values = Array.from(bestByKey.values());
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

// ==========================================
// 8. Question-Level Skill Accuracy (Data Rule 6)
// ==========================================

export const TARGET_SKILLS = [
  'Grammar',
  'Vocabulary',
  'Pronunciation',
  'Communication',
  'Reading',
  'Writing',
  'Speaking',
] as const;

export type TargetSkill = (typeof TARGET_SKILLS)[number];

export interface SkillAccuracyRow {
  skill: TargetSkill;
  pct: number | null;
  questionCount: number;
  correctCount: number;
  hasEnoughData: boolean; // >= 5 questions
}

function normalizeSkillName(raw?: string): TargetSkill | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('gram')) return 'Grammar';
  if (s.includes('vocab') || s.includes('word')) return 'Vocabulary';
  if (s.includes('pronun')) return 'Pronunciation';
  if (s.includes('comm') || s.includes('everyday') || s.includes('functional')) return 'Communication';
  if (s.includes('read')) return 'Reading';
  if (s.includes('writ')) return 'Writing';
  if (s.includes('speak')) return 'Speaking';
  return null;
}

export function computeSkillAccuracy(params: {
  dedupedAttempts: DeduplicatedAttempt[];
  markedWritingSpeaking: CleanWritingSpeakingItem[];
  quizzesById?: Map<string, Quiz>;
}): SkillAccuracyRow[] {
  const stats: Record<TargetSkill, { correct: number; total: number; scoreSum: number; maxSum: number }> = {
    Grammar: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
    Vocabulary: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
    Pronunciation: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
    Communication: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
    Reading: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
    Writing: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
    Speaking: { correct: 0, total: 0, scoreSum: 0, maxSum: 0 },
  };

  for (const att of params.dedupedAttempts) {
    const answers = Array.isArray(att.primary.answers) ? att.primary.answers : [];
    const quiz = params.quizzesById?.get(att.primary.quizId);
    if (answers.length > 0) {
      for (const ans of answers) {
        if (!ans || ans.skipped) continue;
        if (ans.status === 'Waiting for teacher' || (ans.needsTeacherReview && ans.status !== 'Approved')) {
          continue;
        }
        const qObj = quiz?.questions?.find((q) => q.id === ans.questionId);
        const skill = normalizeSkillName(
          ans.skill || qObj?.skill || quiz?.skill || att.primary.skill
        );
        if (!skill) continue;
        stats[skill].total += 1;
        if (ans.isCorrect) stats[skill].correct += 1;
        const mx = ans.maxPoints || 1;
        const earned = typeof ans.pointsEarned === 'number' ? ans.pointsEarned : ans.isCorrect ? mx : 0;
        stats[skill].scoreSum += earned;
        stats[skill].maxSum += mx;
      }
    } else if (att.autoGradedMax > 0) {
      // Legacy attempt with no per-question answers
      const skill = normalizeSkillName(att.primary.skill || quiz?.skill);
      if (skill) {
        stats[skill].total += att.autoGradedMax;
        stats[skill].correct += att.autoGradedScore;
        stats[skill].scoreSum += att.autoGradedScore;
        stats[skill].maxSum += att.autoGradedMax;
      }
    }
  }

  for (const ws of params.markedWritingSpeaking) {
    if (typeof ws.score !== 'number' || !ws.maxScore) continue;
    const skill: TargetSkill = ws.rubricType === 'speaking' ? 'Speaking' : 'Writing';
    stats[skill].total += 1;
    if (ws.score / ws.maxScore >= 0.6) stats[skill].correct += 1;
    stats[skill].scoreSum += ws.score;
    stats[skill].maxSum += ws.maxScore;
  }

  return TARGET_SKILLS.map((skill) => {
    const bucket = stats[skill];
    const hasEnoughData = bucket.total >= 5;
    const pct = bucket.maxSum > 0 ? Math.round((bucket.scoreSum / bucket.maxSum) * 100) : null;
    return {
      skill,
      pct,
      questionCount: bucket.total,
      correctCount: bucket.correct,
      hasEnoughData,
    };
  });
}

// ==========================================
// 9. Most-Missed Questions (Mistakes View)
// ==========================================

export interface RecurringMistakeRow {
  key: string;
  questionId: string;
  prompt: string;
  skill: string;
  lessonCode: string;
  quizTitle: string;
  missedCount: number;
  seenCount: number;
  lastStudentAnswer: string;
  correctAnswer: string;
  explanation: string;
  lastMissedMs: number;
}

export function buildRecurringMistakes(
  dedupedAttempts: DeduplicatedAttempt[],
  quizzesById: Map<string, Quiz>
): RecurringMistakeRow[] {
  const map = new Map<string, RecurringMistakeRow>();

  for (const att of dedupedAttempts) {
    const answers = Array.isArray(att.primary.answers) ? att.primary.answers : [];
    const quiz = quizzesById.get(att.primary.quizId);

    for (const ans of answers) {
      if (!ans || ans.skipped || ans.needsTeacherReview || ans.status === 'Waiting for teacher') continue;
      const qObj = quiz?.questions?.find((q) => q.id === ans.questionId);
      const prompt = (ans.questionPrompt || qObj?.prompt || '').trim();
      if (!prompt && !ans.questionId) continue;

      const key = (ans.questionId || prompt.toLowerCase().slice(0, 120)).trim();
      const skill = normalizeSkillName(ans.skill || qObj?.skill || att.primary.skill) || 'Grammar';
      const lessonCode = att.lessonCode || '';
      const existing = map.get(key);

      if (!existing) {
        map.set(key, {
          key,
          questionId: ans.questionId || key,
          prompt: prompt || 'Question',
          skill,
          lessonCode,
          quizTitle: att.primary.quizTitle || 'Practice set',
          missedCount: ans.isCorrect ? 0 : 1,
          seenCount: 1,
          lastStudentAnswer: ans.isCorrect ? '' : ans.userAnswer || '—',
          correctAnswer: ans.correctAnswer || qObj?.acceptedAnswers?.[0] || qObj?.correctLetter || '—',
          explanation: ans.explanation || qObj?.explanation || '',
          lastMissedMs: ans.isCorrect ? 0 : att.submittedAtMs,
        });
      } else {
        existing.seenCount += 1;
        if (!ans.isCorrect) {
          existing.missedCount += 1;
          if (att.submittedAtMs >= existing.lastMissedMs) {
            existing.lastMissedMs = att.submittedAtMs;
            existing.lastStudentAnswer = ans.userAnswer || '—';
          }
        }
      }
    }
  }

  return Array.from(map.values())
    .filter((m) => m.missedCount > 0)
    .sort((a, b) => b.missedCount - a.missedCount || b.lastMissedMs - a.lastMissedMs);
}

// ==========================================
// 10. Weekly Practice Minutes Series
// ==========================================

export interface WeeklyMinutesBucket {
  index: number;
  label: string;
  rangeLabel: string;
  startMs: number;
  endMs: number;
  minutes: number;
  setsCount: number;
}

export function buildWeeklyMinutesSeries(
  dedupedAttempts: DeduplicatedAttempt[],
  nowMs: number,
  weeksCount: number,
  timeZone: string
): WeeklyMinutesBucket[] {
  return Array.from({ length: weeksCount }, (_, idx) => {
    const endMs = nowMs - (weeksCount - 1 - idx) * 7 * 86400000;
    const startMs = endMs - 7 * 86400000;
    const label = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || DEFAULT_TEACHER_TIMEZONE,
      day: 'numeric',
      month: 'short',
    }).format(new Date(startMs));
    const endLabel = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || DEFAULT_TEACHER_TIMEZONE,
      day: 'numeric',
      month: 'short',
    }).format(new Date(endMs));

    const inBucket = dedupedAttempts.filter(
      (a) => a.submittedAtMs > startMs && a.submittedAtMs <= endMs
    );
    const totalSec = inBucket.reduce((s, a) => s + (a.primary.timeTakenSeconds || 0), 0);
    const minutes = Math.round(totalSec / 60);

    return {
      index: idx,
      label,
      rangeLabel: `${label} – ${endLabel}`,
      startMs,
      endMs,
      minutes,
      setsCount: inBucket.length,
    };
  });
}

// ==========================================
// 11. Structured Private Teacher Notes
// ==========================================

export interface TeacherNoteEntry {
  id: string;
  authorUid: string;
  authorName: string;
  createdAt: string;
  updatedAt?: string;
  text: string;
}

const NOTES_JSON_PREFIX = '__HQ_NOTES_V1__:';

export function parsePrivateNotes(raw?: string | null): TeacherNoteEntry[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith(NOTES_JSON_PREFIX)) {
    try {
      const parsed = JSON.parse(trimmed.slice(NOTES_JSON_PREFIX.length));
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => item && typeof item.text === 'string' && item.text.trim())
          .map((item) => ({
            id: String(item.id || `note_${Math.random().toString(36).slice(2, 8)}`),
            authorUid: String(item.authorUid || ''),
            authorName: String(item.authorName || 'Staff'),
            createdAt: String(item.createdAt || ''),
            updatedAt: item.updatedAt ? String(item.updatedAt) : undefined,
            text: String(item.text),
          }));
      }
    } catch {
      // Fall through to legacy single note
    }
  }
  return [
    {
      id: 'legacy_note_1',
      authorUid: '',
      authorName: 'Staff note',
      createdAt: '',
      text: trimmed,
    },
  ];
}

export function serializePrivateNotes(entries: TeacherNoteEntry[]): string {
  const cleaned = entries.filter((e) => e.text.trim().length > 0);
  if (cleaned.length === 0) return '';
  let json = NOTES_JSON_PREFIX + JSON.stringify(cleaned);
  // Keep strictly within Firestore users/{uid}.privateNotes 2000-char rule limit
  const copy = [...cleaned];
  while (json.length > 1980 && copy.length > 1) {
    copy.pop();
    json = NOTES_JSON_PREFIX + JSON.stringify(copy);
  }
  if (json.length > 1980 && copy.length === 1) {
    copy[0] = { ...copy[0], text: copy[0].text.slice(0, 1700) };
    json = NOTES_JSON_PREFIX + JSON.stringify(copy);
  }
  return json.slice(0, 2000);
}

// ==========================================
// 12. Unified Activity Log (Fixes missing practice attempts)
// ==========================================

export type UnifiedActivityCategory =
  | 'signed_in'
  | 'opened_lesson'
  | 'opened_practice_set'
  | 'submitted_set'
  | 'submitted_writing_speaking'
  | 'mark_received'
  | 'message'
  | 'note_added'
  | 'attendance_recorded'
  | 'level_changed'
  | 'other';

export interface UnifiedActivityEvent {
  id: string;
  category: UnifiedActivityCategory;
  label: string;
  summary: string;
  detailMeta?: string;
  timestampMs: number;
  lessonCode?: string;
  scorePct?: number;
}

function mapRawEventType(type: StudentActivityEvent['type']): {
  category: UnifiedActivityCategory;
  label: string;
} {
  switch (type) {
    case 'signed_in':
      return { category: 'signed_in', label: 'Sign-in' };
    case 'opened_lesson':
      return { category: 'opened_lesson', label: 'Lesson opened' };
    case 'opened_practice_set':
      return { category: 'opened_practice_set', label: 'Practice opened' };
    case 'submitted_set':
      return { category: 'submitted_set', label: 'Practice submitted' };
    case 'submitted_writing_speaking':
      return { category: 'submitted_writing_speaking', label: 'Work submitted' };
    case 'joined_live_class':
      return { category: 'attendance_recorded', label: 'Live class' };
    default:
      return { category: 'other', label: 'Portal activity' };
  }
}

export function buildUnifiedActivityLog(params: {
  student: UserProfile;
  rawEvents: StudentActivityEvent[];
  dedupedAttempts: DeduplicatedAttempt[];
  writingSpeakingItems: CleanWritingSpeakingItem[];
  messages: DirectMessage[];
  attendance: AttendanceRecord[];
  notes: TeacherNoteEntry[];
  auditLogs: AuditLogEntry[];
}): UnifiedActivityEvent[] {
  const {
    student,
    rawEvents,
    dedupedAttempts,
    writingSpeakingItems,
    messages,
    attendance,
    notes,
    auditLogs,
  } = params;

  const list: UnifiedActivityEvent[] = [];

  // 1. Raw activityEvents
  const rawSubmittedTimestamps: Array<{ ms: number; lessonCode: string }> = [];
  const rawWsTimestamps: number[] = [];

  for (const ev of rawEvents) {
    if (ev.studentId !== student.uid) continue;
    const ms = parseTimestampMs(ev.createdAt) || parseTimestampMs(ev.createdAtIso);
    if (!ms) continue;
    const mapped = mapRawEventType(ev.type);
    if (ev.type === 'submitted_set') {
      rawSubmittedTimestamps.push({ ms, lessonCode: (ev.lessonCode || '').toUpperCase() });
    }
    if (ev.type === 'submitted_writing_speaking') {
      rawWsTimestamps.push(ms);
    }
    const metaParts: string[] = [];
    if (ev.lessonCode) metaParts.push(ev.lessonCode);
    if (typeof ev.scorePct === 'number') metaParts.push(`Score ${ev.scorePct}%`);
    if (typeof ev.timeTakenSec === 'number' && ev.timeTakenSec > 0) {
      metaParts.push(formatDurationCompact(ev.timeTakenSec));
    }
    list.push({
      id: `ev_${ev.id}`,
      category: mapped.category,
      label: mapped.label,
      summary: ev.details || mapped.label,
      detailMeta: metaParts.join(' · ') || undefined,
      timestampMs: ms,
      lessonCode: ev.lessonCode,
      scorePct: ev.scorePct,
    });
  }

  // 2. Synthesize practice attempts (fixes missing submitted_set events)
  for (const att of dedupedAttempts) {
    if (!att.submittedAtMs) continue;
    const alreadyLogged = rawSubmittedTimestamps.some(
      (r) =>
        Math.abs(r.ms - att.submittedAtMs) <= 120000 &&
        (!r.lessonCode || !att.lessonCode || r.lessonCode === att.lessonCode.toUpperCase())
    );
    if (alreadyLogged) continue;
    const scorePart =
      att.autoGradedPct !== null
        ? `${att.autoGradedPct}% (${att.autoGradedScore}/${att.autoGradedMax})`
        : 'Submitted';
    const timePart = att.primary.timeTakenSeconds
      ? formatDurationCompact(att.primary.timeTakenSeconds)
      : '';
    list.push({
      id: `att_${att.primary.id}`,
      category: 'submitted_set',
      label: att.attemptType === 'Review bank' ? 'Review bank submitted' : 'Practice submitted',
      summary: `Submitted ${att.primary.quizTitle || 'practice set'}`,
      detailMeta: [att.lessonCode, scorePart, timePart].filter(Boolean).join(' · '),
      timestampMs: att.submittedAtMs,
      lessonCode: att.lessonCode || undefined,
      scorePct: att.autoGradedPct ?? undefined,
    });
  }

  // 3. Writing & speaking submissions + marks received
  for (const ws of writingSpeakingItems) {
    const subMs = parseTimestampMs(ws.submittedAt);
    if (subMs) {
      const alreadyLogged = rawWsTimestamps.some((rMs) => Math.abs(rMs - subMs) <= 120000);
      if (!alreadyLogged) {
        list.push({
          id: `ws_sub_${ws.id}`,
          category: 'submitted_writing_speaking',
          label: `${ws.assessmentType} submitted`,
          summary: `Submitted ${ws.assessmentType.toLowerCase()}: ${ws.title}`,
          detailMeta: [ws.lessonCode, ws.wordCount > 0 ? `${ws.wordCount} words` : '']
            .filter(Boolean)
            .join(' · ') || undefined,
          timestampMs: subMs,
          lessonCode: ws.lessonCode,
        });
      }
    }
    const gradedMs = parseTimestampMs(ws.gradedAt);
    if (ws.status === 'graded' && gradedMs) {
      const scoreText =
        typeof ws.score === 'number' ? `${ws.score}/${ws.maxScore}` : 'Marked';
      list.push({
        id: `ws_mark_${ws.id}`,
        category: 'mark_received',
        label: 'Mark received',
        summary: `Teacher marked ${ws.title}`,
        detailMeta: [scoreText, ws.markerName ? `by ${ws.markerName}` : '']
          .filter(Boolean)
          .join(' · '),
        timestampMs: gradedMs,
        lessonCode: ws.lessonCode,
      });
    }
  }

  // 4. Direct messages (sent & read)
  for (const msg of messages) {
    if (msg.studentId !== student.uid) continue;
    const ms = parseTimestampMs(msg.createdAt);
    if (!ms) continue;
    const isFromStudent = msg.senderRole === 'student' || msg.senderUid === student.uid;
    const studentHasRead = (msg.readBy || []).includes(student.uid);
    const preview = msg.body.length > 90 ? `${msg.body.slice(0, 90)}…` : msg.body;
    list.push({
      id: `msg_${msg.id}`,
      category: 'message',
      label: isFromStudent ? 'Message from student' : 'Message sent',
      summary: isFromStudent
        ? `Student sent: "${preview}"`
        : `${msg.senderName || 'Teacher'} sent: "${preview}"`,
      detailMeta: !isFromStudent && studentHasRead ? 'Read by student' : undefined,
      timestampMs: ms,
    });
  }

  // 5. Attendance records
  for (const rec of attendance) {
    if (rec.studentId !== student.uid) continue;
    const ms =
      parseTimestampMs(rec.updatedAt || rec.joinedAt) ||
      parseTimestampMs(`${rec.sessionDate}T12:00:00Z`);
    if (!ms) continue;
    list.push({
      id: `att_rec_${rec.id}`,
      category: 'attendance_recorded',
      label: 'Attendance recorded',
      summary: `Marked ${rec.status} for class session (${rec.sessionDate})`,
      detailMeta: rec.overrideReason || undefined,
      timestampMs: ms,
    });
  }

  // 6. Private notes added
  for (const note of notes) {
    const ms = parseTimestampMs(note.updatedAt || note.createdAt);
    if (!ms) continue;
    const preview = note.text.length > 80 ? `${note.text.slice(0, 80)}…` : note.text;
    list.push({
      id: `note_${note.id}`,
      category: 'note_added',
      label: 'Teacher note added',
      summary: `${note.authorName} added a private note: "${preview}"`,
      timestampMs: ms,
    });
  }

  // 7. Staff level changes from audit log
  for (const log of auditLogs) {
    if (log.entityId !== student.uid) continue;
    const isLevelChange =
      log.action.toLowerCase().includes('level') ||
      (log.newValue || '').toLowerCase().includes('level');
    if (!isLevelChange) continue;
    const ms = parseTimestampMs(log.createdAt);
    if (!ms) continue;
    const changeSummary =
      log.oldValue && log.newValue
        ? `${log.action}: ${log.oldValue} -> ${log.newValue}`
        : log.newValue
          ? `${log.action}: ${log.newValue}`
          : log.action;
    list.push({
      id: `audit_${log.id}`,
      category: 'level_changed',
      label: 'Level updated',
      summary: changeSummary,
      detailMeta: log.actorEmail ? `by ${log.actorEmail}` : undefined,
      timestampMs: ms,
    });
  }

  list.sort((a, b) => b.timestampMs - a.timestampMs);
  return list;
}

// ==========================================
// 13. Full Student Summary Row Builder
// ==========================================

export interface NeedsAttentionChip {
  id: string;
  label: string;
  tone: 'red' | 'amber';
  targetTab: 'overview' | 'lessons' | 'practice' | 'writing_speaking' | 'attendance';
}

export interface ComputedStudentRow {
  student: UserProfile;
  stuClasses: ClassCohort[];
  primaryClass: ClassCohort | null;
  levelInfo: CanonicalLevelInfo;
  presence?: StudentPresenceDoc;
  status: ComputedStudentStatus;
  dedupedAttempts: DeduplicatedAttempt[];
  duplicateAttemptsCount: number;
  writingSpeaking: {
    items: CleanWritingSpeakingItem[];
    pending: CleanWritingSpeakingItem[];
    marked: CleanWritingSpeakingItem[];
    duplicatesRemoved: number;
  };
  lessonProgress: {
    lessons: StudentLessonRow[];
    units: StudentUnitGroup[];
    completedCount: number;
    completedLessonCodes: string[];
    totalCount: number;
  };
  averageScorePct: number | null;
  weekMinutes: number;
  weekSetsDone: number;
  sixWeekMinutes: number[]; // for table sparkline
  attendancePct: number | null;
  attendedCount: number;
  missedCount: number;
  lateCount: number;
  hasMissed2Flag: boolean;
  pendingMarkingCount: number;
  isLowAvg60: boolean;
  needsAttention: NeedsAttentionChip[];
  stuAttendance: AttendanceRecord[];
  stuSubmissions: Submission[];
  stuMessages: DirectMessage[];
  privateNotes: TeacherNoteEntry[];
  streakDays: number;
}

export function computeStudentRow(params: {
  student: UserProfile;
  visibleClasses: ClassCohort[];
  enrollments: { studentId: string; classId: string; status?: string }[];
  presence?: StudentPresenceDoc;
  allAttempts: QuizAttempt[];
  allSubmissions: Submission[];
  allEvents: StudentActivityEvent[];
  allAttendance: AttendanceRecord[];
  allMessages: DirectMessage[];
  quizzes: Quiz[];
  quizzesById: Map<string, Quiz>;
  lessonItems: LessonItem[];
  sessions: ClassSession[];
  studentMastery: StudentMasteryDoc[];
  nowMs: number;
  teacherTimeZone: string;
}): ComputedStudentRow {
  const {
    student,
    visibleClasses,
    enrollments,
    presence,
    allAttempts,
    allSubmissions,
    allEvents,
    allAttendance,
    allMessages,
    quizzes,
    quizzesById,
    lessonItems,
    sessions,
    studentMastery,
    nowMs,
    teacherTimeZone,
  } = params;

  const stuClasses = visibleClasses.filter(
    (c) =>
      (c.studentIds || []).includes(student.uid) ||
      enrollments.some(
        (e) => e.studentId === student.uid && e.classId === c.id && e.status !== 'Dropped'
      )
  );
  const stuClassIds = new Set(stuClasses.map((c) => c.id));
  const primaryClass = stuClasses[0] || null;
  const rawLevelId = primaryClass?.levelId || student.activeLevelIds?.[0] || 'B2';
  const levelInfo = getLevelDisplayInfo(rawLevelId);

  const stuAttempts = allAttempts.filter((a) => a.studentId === student.uid && !a.isDemoPart7);
  const stuSubmissions = allSubmissions.filter((s) => s.studentId === student.uid && !s.isDemoPart7);
  const stuEvents = allEvents.filter((e) => e.studentId === student.uid);
  const stuAttendance = allAttendance
    .filter((a) => a.studentId === student.uid)
    .sort((a, b) => (b.sessionDate || '').localeCompare(a.sessionDate || ''));
  const stuMessages = allMessages
    .filter((m) => m.studentId === student.uid)
    .sort((a, b) => parseTimestampMs(a.createdAt) - parseTimestampMs(b.createdAt));

  const { items: dedupedAttempts, duplicateCountRemoved: duplicateAttemptsCount } =
    deduplicateQuizAttempts(stuAttempts, quizzesById);

  const writingSpeaking = buildDeduplicatedWritingSpeakingItems({
    submissions: stuSubmissions,
    quizAttempts: stuAttempts,
    classes: stuClasses,
    studentId: student.uid,
  });

  const status = computeRealStudentStatus({
    presence,
    attempts: stuAttempts,
    submissions: stuSubmissions,
    events: stuEvents,
    nowMs,
    teacherTimeZone,
    studentTimeZone: student.timeZone,
  });

  const lessonProgress = buildStudentLessonProgress({
    levelId: levelInfo.canonicalId,
    lessonItems,
    studentClassIds: stuClassIds,
    dedupedAttempts,
    writingSpeakingItems: writingSpeaking.items,
    quizzes,
  });

  const averageScorePct = computeStudentBestAverageScore({
    dedupedAttempts,
    markedWritingSpeaking: writingSpeaking.marked,
  });

  const sevenDaysAgoMs = nowMs - 7 * 86400000;
  const weekAttempts = dedupedAttempts.filter((a) => a.submittedAtMs >= sevenDaysAgoMs);
  const weekMinutes = Math.round(
    weekAttempts.reduce((sum, a) => sum + (a.primary.timeTakenSeconds || 0), 0) / 60
  );
  const weekSetsDone = weekAttempts.length;
  const sixWeekSeries = buildWeeklyMinutesSeries(dedupedAttempts, nowMs, 6, teacherTimeZone);
  const sixWeekMinutes = sixWeekSeries.map((b) => b.minutes);

  const attendedCount = stuAttendance.filter(
    (a) => a.status === 'Present' || a.status === 'Late'
  ).length;
  const lateCount = stuAttendance.filter((a) => a.status === 'Late').length;
  const missedCount = stuAttendance.filter((a) => a.status === 'Absent').length;
  const totalNonExcused = stuAttendance.filter((a) => a.status !== 'Excused').length;
  const attendancePct =
    totalNonExcused > 0 ? Math.round((attendedCount / totalNonExcused) * 100) : null;

  const todayIso = getIsoDayInTz(nowMs, teacherTimeZone);
  const pastClassSessions = sessions
    .filter((s) => stuClassIds.has(s.classId) && s.status !== 'Cancelled' && s.date <= todayIso)
    .sort((a, b) => b.date.localeCompare(a.date));

  let missedTwoInARow = false;
  if (pastClassSessions.length >= 2) {
    missedTwoInARow = pastClassSessions
      .slice(0, 2)
      .every((sess) => stuAttendance.some((a) => a.sessionId === sess.id && a.status === 'Absent'));
  }
  const hasMissed2Flag = missedCount >= 2 || missedTwoInARow;
  const pendingMarkingCount = writingSpeaking.pending.length;
  const isLowAvg60 = averageScorePct !== null && averageScorePct < 60;

  const needsAttention: NeedsAttentionChip[] = [];
  if (pendingMarkingCount > 0) {
    needsAttention.push({
      id: 'to_mark',
      label: `${pendingMarkingCount} to mark`,
      tone: 'amber',
      targetTab: 'writing_speaking',
    });
  }
  if (isLowAvg60) {
    needsAttention.push({
      id: 'low_score',
      label: 'Score below 60%',
      tone: 'red',
      targetTab: 'practice',
    });
  }
  if (hasMissed2Flag) {
    needsAttention.push({
      id: 'missed_classes',
      label: `${missedCount} missed classes`,
      tone: 'amber',
      targetTab: 'attendance',
    });
  }
  if (status.isInactive7d && status.lastActivityMs > 0) {
    needsAttention.push({
      id: 'inactive_7d',
      label: `Inactive ${status.inactiveDays ?? 7}+ days`,
      tone: 'red',
      targetTab: 'activity_log' as 'overview',
    });
  }

  const masteryDoc = studentMastery.find((m) => m.studentId === student.uid);
  const streakDays = masteryDoc?.streakDays || 0;

  return {
    student,
    stuClasses,
    primaryClass,
    levelInfo,
    presence,
    status,
    dedupedAttempts,
    duplicateAttemptsCount,
    writingSpeaking,
    lessonProgress,
    averageScorePct,
    weekMinutes,
    weekSetsDone,
    sixWeekMinutes,
    attendancePct,
    attendedCount,
    missedCount,
    lateCount,
    hasMissed2Flag,
    pendingMarkingCount,
    isLowAvg60,
    needsAttention,
    stuAttendance,
    stuSubmissions,
    stuMessages,
    privateNotes: parsePrivateNotes(student.privateNotes),
    streakDays,
  };
}

// ==========================================
// 14. Single-Page A4 Student Report PDF Export
// ==========================================

export function downloadStudentReportPdf(params: {
  row: ComputedStudentRow;
  skillAccuracy: SkillAccuracyRow[];
  teacherTimeZone: string;
  nowMs: number;
}): void {
  const { row, skillAccuracy, teacherTimeZone, nowMs } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let y = 14;

  // Header bar (school brand)
  doc.setFillColor(138, 31, 49);
  doc.rect(0, 0, pageWidth, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(138, 31, 49);
  doc.text('HEINFINITY ENGLISH', margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(110, 100, 104);
  doc.text(`Student Progress Report · Generated ${formatDateTimeInTz(nowMs, teacherTimeZone)}`, pageWidth - margin, y, {
    align: 'right',
  });

  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(31, 26, 28);
  doc.text(row.student.displayName || 'Student', margin, y);

  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(92, 82, 86);
  const subline = [
    row.levelInfo.displayName,
    row.primaryClass?.name || 'Unassigned class',
    formatStudentLocationAndLocalTime(row.student, nowMs),
    row.status.headerSentence,
  ].join('  ·  ');
  doc.text(subline, margin, y, { maxWidth: pageWidth - margin * 2 });

  y += 7;
  doc.setDrawColor(232, 220, 221);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  // Key figures (5 boxes)
  const kpis = [
    { label: 'Lessons completed', value: `${row.lessonProgress.completedCount} of ${row.lessonProgress.totalCount}` },
    { label: 'Average score', value: row.averageScorePct !== null ? `${row.averageScorePct}%` : 'No data' },
    { label: 'Practice this week', value: `${row.weekMinutes} min` },
    { label: 'Attendance rate', value: row.attendancePct !== null ? `${row.attendancePct}%` : 'No data' },
    { label: 'Waiting for marking', value: String(row.pendingMarkingCount) },
  ];
  const boxW = (pageWidth - margin * 2 - 8) / 5;
  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (boxW + 2);
    doc.setDrawColor(232, 220, 221);
    doc.setFillColor(252, 248, 247);
    doc.roundedRect(x, y, boxW, 15, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110, 100, 104);
    doc.text(kpi.label, x + 2.5, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(31, 26, 28);
    doc.text(kpi.value, x + 2.5, y + 12);
  });

  y += 21;

  // Two-column section: Skill Accuracy + Lesson & Attendance Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(31, 26, 28);
  doc.text('Skill accuracy', margin, y);
  doc.text('Lesson & attendance summary', pageWidth / 2 + 4, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: pageWidth / 2 + 2 },
    theme: 'grid',
    headStyles: { fillColor: [252, 248, 247], textColor: [92, 82, 86], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [31, 26, 28], cellPadding: 1.8 },
    styles: { lineColor: [232, 220, 221], lineWidth: 0.2 },
    head: [['Skill', 'Accuracy', 'Questions']],
    body: skillAccuracy.map((s) => [
      s.skill,
      s.hasEnoughData && s.pct !== null ? `${s.pct}%` : 'Not enough data',
      String(s.questionCount),
    ]),
  });

  const leftEndY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 48;

  const summaryRows = [
    ['Level', row.levelInfo.displayName],
    ['Lessons completed', `${row.lessonProgress.completedCount} / ${row.lessonProgress.totalCount}`],
    ['Units started', `${row.lessonProgress.units.filter((u) => u.completedCount > 0).length} / ${row.lessonProgress.units.length}`],
    ['Classes attended', String(row.attendedCount)],
    ['Classes missed', String(row.missedCount)],
    ['Classes late', String(row.lateCount)],
    ['Attendance rate', row.attendancePct !== null ? `${row.attendancePct}%` : 'No records yet'],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: pageWidth / 2 + 4, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [252, 248, 247], textColor: [92, 82, 86], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8, textColor: [31, 26, 28], cellPadding: 1.8 },
    styles: { lineColor: [232, 220, 221], lineWidth: 0.2 },
    head: [['Metric', 'Value']],
    body: summaryRows,
  });

  const rightEndY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 48;
  y = Math.max(leftEndY, rightEndY) + 7;

  // Last 10 attempts table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(31, 26, 28);
  doc.text('Recent practice attempts (last 10)', margin, y);
  y += 3;

  const lastTen = row.dedupedAttempts.slice(0, 10);
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [252, 248, 247], textColor: [92, 82, 86], fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.8, textColor: [31, 26, 28], cellPadding: 1.7 },
    styles: { lineColor: [232, 220, 221], lineWidth: 0.2 },
    head: [['Date & time', 'Set', 'Type', 'Score', 'Time']],
    body:
      lastTen.length > 0
        ? lastTen.map((a) => [
            formatDateTimeInTz(a.submittedAtMs, teacherTimeZone),
            a.primary.quizTitle || a.lessonCode || 'Practice set',
            a.attemptType,
            a.autoGradedPct !== null
              ? `${a.autoGradedPct}% (${a.autoGradedScore}/${a.autoGradedMax})`
              : 'Submitted',
            formatDurationCompact(a.primary.timeTakenSeconds || 0),
          ])
        : [['—', 'No practice attempts recorded yet', '—', '—', '—']],
  });

  const safeName = (row.student.displayName || 'student')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  doc.save(`heinfinity_report_${safeName}_${getIsoDayInTz(nowMs, teacherTimeZone)}.pdf`);
}
