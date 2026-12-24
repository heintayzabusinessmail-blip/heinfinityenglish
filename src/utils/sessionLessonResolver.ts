import { DateTime } from 'luxon';
import {
  AttendanceRecord,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  LessonBlock,
  LessonItem,
  Quiz,
  QuizAttempt,
} from '../types/hq';
import {
  cleanUnitTitle,
  evaluateBlockVisibilityForStudent,
  getCurrentSessionStage,
  normalizeLessonRecord,
} from './contentStudio';
import {
  buildDeterministicSessionId,
  compareEmpowerLessonCodes,
  computeEndTime,
  formatCleanLessonTitle,
  generateValidClassDates,
  generateValidClassDatesInRange,
  getCanonicalEmpowerUnitTitle,
  getStructureItemByLessonCode,
  getStructureItemsForLevel,
  inferLevelFromLessonCode,
  isStaleCrossLevelUnitTitle,
} from './levelTemplateEngine';
import { isSameLevel, normalizeLevelId } from './quizEngine';
export { isSameLevel, normalizeLevelId };
import {
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  FormattedSessionTime,
  formatSessionLocalTime,
  normalizeTimeZone,
  normalizeUtcIsoString,
} from './worldTime';

function sanitizeId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
}

/**
 * Extracts a canonical Empower lesson code (e.g. "L5-B2-U01-1A") from a quiz ID, URL, or title.
 */
export function extractCanonicalLessonCode(raw?: string | null): string {
  if (!raw) return '';
  const upper = raw.trim().toUpperCase();
  const match = upper.match(/L\d+-(?:A1|A2|B1P|B1\+|B1|B2|C1)-U\d+-\d+[A-Z]/i);
  if (!match) return '';
  return match[0].toUpperCase().replace('B1+', 'B1P');
}

export const DEMO_LESSON_ITEM_IDS = new Set<string>([
  'li_b2_u1_slides',
  'li_b2_u1_practice',
  'li_b2_u1_video',
  'li_b2_u2_practice',
  'li_b2_u2_pdf',
  'li_b2_u3_practice',
  'li_a2_u1_practice',
  'li_c1_u1_practice',
]);

export const DEMO_CONTENT_LESSON_IDS = new Set<string>([
  'cl_b2_u1_ppp_grammar',
  'cl_b2_u1_reading',
  'cl_a2_u1_teacher_draft',
]);

/**
 * Returns true if a URL is empty or a starter/demo placeholder URL rather than a real teacher upload.
 */
export function isDummyOrStarterUrl(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/^https?:\/\/heinfinityenglish\.com\/lessons\//i.test(trimmed)) return true;
  if (/^\/practice-demo\.html/i.test(trimmed)) return true;
  if (trimmed.includes('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms')) return true;
  if (trimmed.includes('dQw4w9WgXcQ')) return true;
  if (/^https?:\/\/drive\.google\.com\/?$/i.test(trimmed)) return true;
  return false;
}

/**
 * Returns true ONLY for lessonItems that were genuinely uploaded/created by the teacher/owner,
 * excluding starter seed placeholders (`li_L3-B1-...`) and demoData.ts items.
 */
export function isRealUploadedLessonItem(li?: LessonItem | null): boolean {
  if (!li || !li.id) return false;
  if (DEMO_LESSON_ITEM_IDS.has(li.id)) return false;
  if (/^li_L[1-6]-/i.test(li.id) && isDummyOrStarterUrl(li.url)) return false;
  if (
    (li.type === 'Slides' ||
      li.type === 'Video' ||
      li.type === 'PDF-worksheet' ||
      li.type === 'Practice website') &&
    isDummyOrStarterUrl(li.url)
  ) {
    return false;
  }
  return true;
}

/**
 * Returns true ONLY for blocks that contain real teacher-uploaded or teacher-edited content,
 * filtering out untouched `createBlankLessonBlock` boilerplate and starter seed placeholder blocks.
 */
export function isRealTeacherUploadedOrEditedBlock(blk?: LessonBlock | null): boolean {
  if (!blk || !blk.type) return false;
  const blockType = String(blk.type);
  if (blockType === 'teacher_note') return false;

  // Starter seed auto-generated goals & quiz blocks (`L3-B1-U01-1A_b_goals`, `L3-B1-U01-1A_b_quiz`)
  if (/_b_(?:goals|quiz)$/i.test(blk.id || '')) return false;

  if (
    blockType === 'slides' ||
    blockType === 'video' ||
    blockType === 'audio' ||
    blockType === 'file' ||
    blockType === 'pdf' ||
    blockType === 'image' ||
    blockType === 'practice_website' ||
    blockType === 'practice_embed'
  ) {
    return !isDummyOrStarterUrl(blk.url);
  }

  if (blockType === 'vocabulary' || blockType === 'vocab_list') {
    const items = (blk.vocabItems || []).filter(
      (v) =>
        v &&
        v.word &&
        v.word.trim() !== '' &&
        !(
          v.word.trim().toLowerCase() === 'resilient' &&
          (v.meaning || '').includes('able to recover quickly')
        )
    );
    return items.length > 0;
  }

  if (blockType === 'pronunciation') {
    const items = (blk.pronunciationItems || []).filter(
      (p) =>
        p &&
        p.word &&
        p.word.trim() !== '' &&
        !(p.word.trim().toLowerCase() === 'photographer' && p.stressPattern === 'oOoo')
    );
    return items.length > 0;
  }

  if (blockType === 'grammar') {
    if (
      blk.grammarForm === 'Subject + had + past participle' &&
      (blk.grammarMeaning || '').includes('Action completed before another past point')
    ) {
      return false;
    }
    return Boolean((blk.grammarForm || '').trim() || (blk.grammarMeaning || '').trim());
  }

  if (blockType === 'goals') {
    const goals = (blk.goals || [])
      .map((g) => (g || '').trim())
      .filter(
        (g) =>
          Boolean(g) &&
          g !== 'Understand and use the target language naturally in context.' &&
          g !== 'Complete the guided practice with at least 70% accuracy.' &&
          !/^Complete the .* interactive practice set for this lesson\.$/i.test(g)
      );
    return goals.length > 0;
  }

  if (blockType === 'heading') {
    const text = (blk.text || '').trim();
    const title = (blk.title || '').trim();
    if (!text && (!title || title === 'Section heading')) return false;
    return true;
  }

  if (blockType === 'text' || blockType === 'callout' || blockType === 'reading') {
    const text = (blk.text || '').trim();
    if (
      !text ||
      text === 'Write clear instructions, explanation, or reading text here.' ||
      text === 'Paste or write your reading passage here. Separate paragraphs with a blank line.' ||
      text === 'Remember to check the time marker before choosing the verb form.'
    ) {
      return false;
    }
    return true;
  }

  if (blockType === 'discussion' || blockType === 'speaking' || blockType === 'assignment') {
    const text = (blk.text || '').trim();
    if (
      !text ||
      text === 'Work with your partner and discuss the questions below for 3 minutes.' ||
      text === 'Prepare for 60 seconds, then speak for 1–2 minutes on the prompt.' ||
      text === 'Write 120–150 words using at least 5 target expressions from today’s lesson.'
    ) {
      return false;
    }
    return true;
  }

  if (blockType === 'quiz' || blockType === 'quiz_embed') {
    // Exclude blank unlinked quiz blocks created by createBlankLessonBlock('quiz')
    if (!blk.quizId && isDummyOrStarterUrl(blk.url)) return false;
    return true;
  }

  return true;
}

export function hasRealTeacherUploadedContent(
  doc?: { blocks?: LessonBlock[] } | null
): boolean {
  if (!doc || !Array.isArray(doc.blocks)) return false;
  return doc.blocks.some((b) => isRealTeacherUploadedOrEditedBlock(b));
}

export interface CanonicalLevelFilterOption {
  value: string;
  levelId: string;
  shortCode: string;
  fullLabel: string;
}

/**
 * Single canonical source of truth for level filter bars and dropdowns across the app.
 * Shows ONLY full names in official order (All levels, Level 1 · A1 Starter ... Level 6 · C1 Advanced).
 */
export const CANONICAL_LEVEL_FILTER_OPTIONS: CanonicalLevelFilterOption[] = [
  { value: 'ALL', levelId: 'ALL', shortCode: 'ALL', fullLabel: 'All levels' },
  { value: 'A1', levelId: 'L1', shortCode: 'A1', fullLabel: 'Level 1 · A1 Starter' },
  { value: 'A2', levelId: 'L2', shortCode: 'A2', fullLabel: 'Level 2 · A2 Elementary' },
  { value: 'B1', levelId: 'L3', shortCode: 'B1', fullLabel: 'Level 3 · B1 Pre-Intermediate' },
  { value: 'B1+', levelId: 'L4', shortCode: 'B1+', fullLabel: 'Level 4 · B1+ Intermediate' },
  { value: 'B2', levelId: 'L5', shortCode: 'B2', fullLabel: 'Level 5 · B2 Upper-Intermediate' },
  { value: 'C1', levelId: 'L6', shortCode: 'C1', fullLabel: 'Level 6 · C1 Advanced' },
];

export function formatFullCanonicalLevelLabel(levelId?: string | null): string {
  if (!levelId || levelId.trim().toUpperCase() === 'ALL') return 'All levels';
  const norm = normalizeLevelId(levelId);
  const match = CANONICAL_LEVEL_FILTER_OPTIONS.find((opt) => opt.levelId === norm);
  return match ? match.fullLabel : String(levelId);
}

/**
 * Returns today's YYYY-MM-DD in the student's own IANA time zone.
 */
export function getStudentTodayYmd(userTimeZone: string): string {
  const tz = normalizeTimeZone(userTimeZone || DEFAULT_SCHOOL_TIMEZONE);
  const dt = DateTime.now().setZone(tz);
  return dt.isValid ? dt.toFormat('yyyy-MM-dd') : DateTime.utc().toFormat('yyyy-MM-dd');
}

/**
 * Computes start/end epoch ms for a session accurately from startAtUtc/endAtUtc or date+startTimeMmt.
 */
export function getSessionTimeBoundsMs(
  session: ClassSession,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): { startMs: number; endMs: number } {
  const sourceTz = normalizeTimeZone(session.createdInTimeZone || schoolTimeZone);
  const durationMinutes = Math.max(15, Math.round((session.durationHours || 1.5) * 60));
  const computed = computeSessionUtcRange(
    session.date,
    session.startTimeMmt || '19:00',
    session.endTimeMmt,
    durationMinutes,
    sourceTz
  );
  const startIso = normalizeUtcIsoString(session.startAtUtc) || computed.startAtUtc;
  const endIso = normalizeUtcIsoString(session.endAtUtc) || computed.endAtUtc;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const safeStart = Number.isFinite(startMs) ? startMs : Date.parse(computed.startAtUtc);
  const safeEnd = Number.isFinite(endMs)
    ? endMs
    : safeStart + durationMinutes * 60 * 1000;
  return { startMs: safeStart, endMs: safeEnd };
}

export interface DeduplicatedQuizzesResult {
  quizzes: Quiz[];
  /** Maps any duplicate quizId (and canonical quizId) -> kept canonical quizId */
  aliasToCanonicalId: Record<string, string>;
  /** Maps kept canonical quizId -> all quizIds (including itself & duplicates) that belong to it */
  canonicalToAllIds: Record<string, string[]>;
}

/**
 * Deduplicates lesson practice quizzes so each (levelId, lessonCode) has ONE canonical set
 * (strongly preferring the seed ID `${lessonCode}-PRAC`), while preserving an alias map so
 * attempts recorded on older duplicate IDs are never lost in Practice Hub, Home, or Results.
 */
export function deduplicatePracticeQuizzes(quizzes: Quiz[]): DeduplicatedQuizzesResult {
  const aliasToCanonicalId: Record<string, string> = {};
  const canonicalToAllIds: Record<string, string[]> = {};
  const nonLessonQuizzes: Quiz[] = [];
  const lessonGroups = new Map<string, Quiz[]>();

  for (const q of quizzes) {
    const isUnitReview =
      q.practiceKind === 'unit_review' ||
      /-PRAC-(?:GRAMMAR|VOCAB|READING|LISTENING|WRITING|SPEAKING|PRONUNCIATION)/i.test(q.id);
    const code = extractCanonicalLessonCode(q.lessonCode || q.practiceCode || q.id || q.title);
    const isLessonPractice =
      !isUnitReview && (q.practiceKind === 'lesson_practice' || Boolean(code));

    if (!isLessonPractice || !code) {
      nonLessonQuizzes.push(q);
      aliasToCanonicalId[q.id] = q.id;
      canonicalToAllIds[q.id] = [q.id];
      continue;
    }

    const levelKey = normalizeLevelId(q.levelId || inferLevelFromLessonCode(code, 'B2'));
    const groupKey = `${levelKey}::${code}`;
    const existing = lessonGroups.get(groupKey) || [];
    existing.push(q);
    lessonGroups.set(groupKey, existing);
  }

  const keptLessonQuizzes: Quiz[] = [];

  for (const [groupKey, group] of lessonGroups.entries()) {
    const code = groupKey.split('::')[1] || '';
    const canonicalSeedId = `${code}-PRAC`.toUpperCase();

    const sorted = [...group].sort((a, b) => {
      const aIsSeedId = a.id.toUpperCase() === canonicalSeedId ? 1 : 0;
      const bIsSeedId = b.id.toUpperCase() === canonicalSeedId ? 1 : 0;
      if (aIsSeedId !== bIsSeedId) return bIsSeedId - aIsSeedId;

      const aHasSeedPracticeCode =
        (a.practiceCode || '').toUpperCase() === canonicalSeedId ? 1 : 0;
      const bHasSeedPracticeCode =
        (b.practiceCode || '').toUpperCase() === canonicalSeedId ? 1 : 0;
      if (aHasSeedPracticeCode !== bHasSeedPracticeCode) {
        return bHasSeedPracticeCode - aHasSeedPracticeCode;
      }

      const aQCount = a.questions?.length || 0;
      const bQCount = b.questions?.length || 0;
      if (aQCount !== bQCount) return bQCount - aQCount;

      const aPub = a.published !== false ? 1 : 0;
      const bPub = b.published !== false ? 1 : 0;
      if (aPub !== bPub) return bPub - aPub;

      return a.id.localeCompare(b.id);
    });

    const kept = sorted[0];
    keptLessonQuizzes.push(kept);
    const allIds = Array.from(new Set(sorted.map((q) => q.id)));
    canonicalToAllIds[kept.id] = allIds;
    for (const q of sorted) {
      aliasToCanonicalId[q.id] = kept.id;
      if (q.practiceCode) {
        aliasToCanonicalId[q.practiceCode] = kept.id;
      }
    }
  }

  return {
    quizzes: [...keptLessonQuizzes, ...nonLessonQuizzes],
    aliasToCanonicalId,
    canonicalToAllIds,
  };
}

/**
 * Builds the per-student, per-class+session Done tracking key ("${classId}__${sessionId}").
 * Never uses bare lessonCode alone so completion of one session never marks another session Done.
 */
export function buildStudentSessionDoneKey(classId: string, sessionId: string): string {
  const c = (classId || '').trim();
  const s = (sessionId || '').trim();
  return c ? `${c}__${s}` : s;
}

/**
 * Detects an empty placeholder session with no lesson (e.g. "Session 1", "Live Session #1", "Scheduled lesson")
 */
export function isPlaceholderSession(s: ClassSession): boolean {
  const code = extractCanonicalLessonCode(s.lessonCode || s.topic || s.lessonTitle);
  if (code) return false;
  if (s.manuallyAssigned && s.sessionKind && s.sessionKind !== 'lesson') return false;
  const rawTopic = (s.lessonTitle || s.topic || '').trim();
  if (!rawTopic) return true;
  return /^(?:[a-z0-9+]+\s+)?(?:live\s+)?session\s*#?\d+$|^scheduled\s+lesson$|^class\s+session\s*#?\d*$|^unit\s+\d+$|^unassigned$/i.test(
    rawTopic
  );
}

/**
 * Detects an orphan session of a deleted, archived, or test/demo class (such as "Pre-Inter").
 */
export function isOrphanOrTestClass(
  classId: string | undefined,
  className: string | undefined,
  cohort: ClassCohort | null | undefined
): boolean {
  const name = (cohort?.name || className || '').trim();
  if (/^(?:pre-inter|test\s*class|demo\s*class|sample\s*class|duplicate\s*class)$/i.test(name)) {
    return true;
  }
  if (!classId || !cohort) return true;
  if (cohort.status === 'Archived') return true;
  return false;
}

export function normalizeClassNameKey(name?: string | null): string {
  return (name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export interface DuplicateSessionMergeGroup {
  classId: string;
  date: string;
  startTimeMmt: string;
  lessonCode: string;
  keptSession: ClassSession;
  mergedSessions: ClassSession[];
  reasonKept: string;
  hadPlaceholderMerged?: boolean;
}

/**
 * Finds and merges duplicate sessions within a class (or across duplicate class records with the same normalized class name):
 * - A duplicate = two sessions of the same class with the same (date + startTimeMmt) or start time within 15 min,
 *   OR the same (date + lessonCode), OR the same date when one session is an empty placeholder ("Session 1" with no lesson).
 * - Keeps the session that has attendance, real lesson code, notes, materials, or Zoom link, and merges
 *   all non-empty fields + student/teacher/guardian arrays onto the kept session.
 */
export function deduplicateClassSessions(params: {
  sessions: ClassSession[];
  attendance?: AttendanceRecord[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
  activeClassIds?: Set<string>;
}): {
  keptSessions: ClassSession[];
  duplicateGroups: DuplicateSessionMergeGroup[];
  aliasSessionIdMap: Record<string, string>;
} {
  const {
    sessions,
    attendance = [],
    lessonItems = [],
    classLessons = [],
    activeClassIds,
  } = params;
  if (sessions.length <= 1) {
    return { keptSessions: [...sessions], duplicateGroups: [], aliasSessionIdMap: {} };
  }

  const attSessionIds = new Set(attendance.map((a) => a.sessionId).filter(Boolean));
  const itemSessionIds = new Set(lessonItems.map((li) => li.sessionId).filter(Boolean) as string[]);
  const classLessonSessionIds = new Set(
    classLessons.map((cl) => cl.sessionId).filter(Boolean) as string[]
  );

  const scoreSession = (s: ClassSession): { score: number; reasons: string[] } => {
    let score = 0;
    const reasons: string[] = [];
    if (attSessionIds.has(s.id) || s.attendanceConfirmed) {
      score += 1000;
      reasons.push('has attendance');
    }
    if (activeClassIds && activeClassIds.has(s.classId)) {
      score += 500;
      reasons.push('active class cohort');
    }
    const placeholder = isPlaceholderSession(s);
    if (!placeholder) {
      score += 350;
      reasons.push('has linked lesson');
    } else {
      score -= 150;
    }
    if (s.lessonNotes && s.lessonNotes.trim()) {
      score += 250;
      reasons.push('has notes');
    }
    if (itemSessionIds.has(s.id) || classLessonSessionIds.has(s.id)) {
      score += 250;
      reasons.push('has materials');
    }
    if (s.meetingUrl && s.meetingUrl.trim()) {
      score += 120;
      reasons.push('has Zoom/meeting link');
    }
    if (s.manuallyAssigned) {
      score += 80;
      reasons.push('manual teacher assignment');
    }
    const code = extractCanonicalLessonCode(s.lessonCode || s.topic || s.lessonTitle);
    if (code) {
      score += 90;
      reasons.push('has lesson code');
    }
    const detId = buildDeterministicSessionId(s.classId, s.date, s.startTimeMmt);
    if (s.id === detId) {
      score += 20;
      reasons.push('deterministic ID');
    }
    return {
      score,
      reasons: reasons.length > 0 ? reasons : ['primary session record'],
    };
  };

  const mergeSessionPair = (primary: ClassSession, secondary: ClassSession): ClassSession => {
    const mergedStudents = Array.from(
      new Set([...(primary.studentIds || []), ...(secondary.studentIds || [])])
    );
    const mergedTeachers = Array.from(
      new Set([...(primary.teacherIds || []), ...(secondary.teacherIds || [])])
    );
    const mergedGuardians = Array.from(
      new Set([...(primary.guardianIds || []), ...(secondary.guardianIds || [])])
    );
    const mergedNotes =
      primary.lessonNotes && secondary.lessonNotes && primary.lessonNotes !== secondary.lessonNotes
        ? `${primary.lessonNotes}\n${secondary.lessonNotes}`.slice(0, 1900)
        : primary.lessonNotes || secondary.lessonNotes;

    const primaryIsPlaceholder = isPlaceholderSession(primary);
    const secondaryIsPlaceholder = isPlaceholderSession(secondary);
    const bestTopic =
      !primaryIsPlaceholder && primary.topic
        ? primary.topic
        : !secondaryIsPlaceholder && secondary.topic
          ? secondary.topic
          : primary.topic || secondary.topic;

    return {
      ...secondary,
      ...primary,
      id: primary.id,
      classId: primary.classId,
      className: primary.className || secondary.className,
      studentIds: mergedStudents,
      teacherIds: mergedTeachers,
      guardianIds: mergedGuardians,
      meetingUrl: primary.meetingUrl || secondary.meetingUrl,
      lessonNotes: mergedNotes,
      lessonCode:
        primary.lessonCode ||
        secondary.lessonCode ||
        extractCanonicalLessonCode(primary.topic || secondary.topic) ||
        undefined,
      lessonTitle:
        (!primaryIsPlaceholder ? primary.lessonTitle : undefined) ||
        (!secondaryIsPlaceholder ? secondary.lessonTitle : undefined) ||
        primary.lessonTitle ||
        secondary.lessonTitle,
      topic: bestTopic,
      unitNumber: primary.unitNumber ?? secondary.unitNumber,
      practiceSetId: primary.practiceSetId || secondary.practiceSetId,
      studioLessonId: primary.studioLessonId || secondary.studioLessonId,
      attendanceConfirmed: Boolean(primary.attendanceConfirmed || secondary.attendanceConfirmed),
      manuallyAssigned: Boolean(primary.manuallyAssigned || secondary.manuallyAssigned),
    };
  };

  // Group sessions that share (same classId OR same normalized className) AND
  // (same date + startTimeMmt OR startMs within 15 min OR same date + lessonCode OR same date with a placeholder session)
  const sortedInput = [...sessions].sort((a, b) =>
    `${a.date} ${a.startTimeMmt} ${a.id}`.localeCompare(`${b.date} ${b.startTimeMmt} ${b.id}`)
  );

  const buckets: ClassSession[][] = [];
  for (const s of sortedInput) {
    const normTime = (s.startTimeMmt || '19:00').trim().slice(0, 5);
    const normCode = (
      s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle)
    )
      .trim()
      .toUpperCase();
    const sClassNameKey = normalizeClassNameKey(s.className);
    const sIsPlaceholder = isPlaceholderSession(s);
    const sStartMs = getSessionTimeBoundsMs(s).startMs;

    const matchingBucket = buckets.find((bucket) =>
      bucket.some((existing) => {
        const exClassNameKey = normalizeClassNameKey(existing.className);
        const sameClass =
          existing.classId === s.classId ||
          (Boolean(sClassNameKey) && exClassNameKey === sClassNameKey);
        if (!sameClass) return false;

        const exTime = (existing.startTimeMmt || '19:00').trim().slice(0, 5);
        const exCode = (
          existing.lessonCode ||
          extractCanonicalLessonCode(existing.topic || existing.lessonTitle)
        )
          .trim()
          .toUpperCase();
        const exIsPlaceholder = isPlaceholderSession(existing);
        const exStartMs = getSessionTimeBoundsMs(existing).startMs;

        if (
          Number.isFinite(sStartMs) &&
          Number.isFinite(exStartMs) &&
          Math.abs(sStartMs - exStartMs) <= 15 * 60 * 1000
        ) {
          return true;
        }
        if (existing.date !== s.date) return false;
        if (exTime === normTime) return true;
        if (normCode && exCode && normCode === exCode) return true;
        if (sIsPlaceholder || exIsPlaceholder) return true;
        return false;
      })
    );
    if (matchingBucket) {
      matchingBucket.push(s);
    } else {
      buckets.push([s]);
    }
  }

  const keptSessions: ClassSession[] = [];
  const duplicateGroups: DuplicateSessionMergeGroup[] = [];
  const aliasSessionIdMap: Record<string, string> = {};

  for (const bucket of buckets) {
    if (bucket.length === 1) {
      keptSessions.push(bucket[0]);
      aliasSessionIdMap[bucket[0].id] = bucket[0].id;
      continue;
    }

    const scored = bucket
      .map((s) => ({ s, ...scoreSession(s) }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.s.id.localeCompare(b.s.id);
      });

    let winner = scored[0].s;
    const winnerReasons = scored[0].reasons.join(', ');
    const others = scored.slice(1).map((x) => x.s);
    const hadPlaceholderMerged = bucket.some((item) => isPlaceholderSession(item));

    for (const dup of others) {
      winner = mergeSessionPair(winner, dup);
      aliasSessionIdMap[dup.id] = winner.id;
    }
    aliasSessionIdMap[winner.id] = winner.id;

    keptSessions.push(winner);
    duplicateGroups.push({
      classId: winner.classId,
      date: winner.date,
      startTimeMmt: winner.startTimeMmt,
      lessonCode: winner.lessonCode || '',
      keptSession: winner,
      mergedSessions: others,
      reasonKept: winnerReasons,
      hadPlaceholderMerged,
    });
  }

  return { keptSessions, duplicateGroups, aliasSessionIdMap };
}

/**
 * Normalizes sessions per class for Student Portal (Home, Lessons, Schedule, Practice):
 * - Strictly filters out orphan/deleted/test classes (like "Pre-Inter") and classes the student does not belong to.
 * - Strictly filters out any cross-level lesson codes.
 * - Re-associates sessions that match an enrolled class by case-insensitive name (e.g. "Private class with Henary — Session 1")
 *   so deduplicateClassSessions merges placeholders into the real class session at that time.
 * - Deduplicates sessions with the same (classId, date, startTimeMmt), same start time, same (date, lessonCode), or same-date placeholder.
 * - Sorts chronologically and assigns sessionNumber 1..N.
 * - Honors manual teacher overrides (sess.manuallyAssigned === true or non-lesson kinds) immediately!
 * - For Empower-ordered classes whose non-manual sessions are out-of-order, duplicated, or missing codes,
 *   aligns them strictly to canonical Empower order (1A, 1B, 1C, 1D, 2A...).
 */
function synthesizeEmpowerSessionsForCohort(params: {
  cohort: ClassCohort;
  effectiveStartDate: string;
  structureItems: ReturnType<typeof getStructureItemsForLevel>;
}): ClassSession[] {
  const { cohort, effectiveStartDate, structureItems } = params;
  if (structureItems.length === 0) return [];
  const startDate =
    effectiveStartDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveStartDate)
      ? effectiveStartDate
      : cohort.startDate && /^\d{4}-\d{2}-\d{2}$/.test(cohort.startDate)
        ? cohort.startDate
        : getStudentTodayYmd(DEFAULT_SCHOOL_TIMEZONE);
  const scheduleDays =
    cohort.scheduleDays && cohort.scheduleDays.length > 0 ? cohort.scheduleDays : ['Mon', 'Tue'];
  const startTimeMmt = (cohort.scheduleTimeMmt || '19:00').trim();
  const durationMinutes = Number(cohort.durationMinutes) || 90;
  const endTimeMmt = computeEndTime(startTimeMmt, durationMinutes);
  const durationHours = Number((durationMinutes / 60).toFixed(2));

  let dates: string[] = [];
  if (cohort.endDate && /^\d{4}-\d{2}-\d{2}$/.test(cohort.endDate) && cohort.endDate >= startDate) {
    dates = generateValidClassDatesInRange({
      startDate,
      endDate: cohort.endDate,
      scheduleDays,
      skipHolidayDates: [],
      customSkippedDates: cohort.skippedDates || [],
      maxDates: structureItems.length,
    });
  }
  if (dates.length === 0) {
    dates = generateValidClassDates({
      startDate,
      scheduleDays,
      skipHolidayDates: [],
      customSkippedDates: cohort.skippedDates || [],
      neededCount: Math.min(structureItems.length, 28),
    });
  }

  return dates.slice(0, structureItems.length).map((dateIso, idx) => {
    const struct = structureItems[idx];
    const cleanTitle = formatCleanLessonTitle(
      struct.lessonName,
      struct.lessonCode,
      struct.shortLessonCode
    );
    return {
      id: buildDeterministicSessionId(cohort.id, dateIso, startTimeMmt),
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      lessonLevelId: cohort.levelId,
      teacherIds: cohort.teacherIds || [],
      studentIds: cohort.studentIds || [],
      date: dateIso,
      startTimeMmt,
      endTimeMmt,
      startAtUtc: `${dateIso}T${startTimeMmt}:00+06:30`,
      endAtUtc: `${dateIso}T${endTimeMmt}:00+06:30`,
      createdInTimeZone: cohort.createdInTimeZone || DEFAULT_SCHOOL_TIMEZONE,
      durationHours,
      unitNumber: struct.unitNumber,
      sessionNumber: idx + 1,
      lessonCode: struct.lessonCode,
      lessonTitle: cleanTitle,
      topic: cleanTitle,
      practiceSetId: struct.practiceSetId || `${struct.lessonCode}-PRAC`,
      studioLessonId: struct.lessonCode,
      sessionKind: 'lesson',
      practiceReleaseMode: 'open_now',
      meetingUrl: cohort.meetingUrl || '',
      attendanceConfirmed: false,
      status: 'Scheduled',
    };
  });
}

export function normalizeClassSessionsForStudent(params: {
  sessions: ClassSession[];
  classes: ClassCohort[];
  publishedStudioLessons: ContentLessonDoc[];
  attendance?: AttendanceRecord[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
}): ClassSession[] {
  const {
    sessions,
    classes,
    publishedStudioLessons,
    attendance = [],
    lessonItems = [],
    classLessons = [],
  } = params;
  if (classes.length === 0) return [];

  const validClasses = classes.filter(
    (c) => !isOrphanOrTestClass(c.id, c.name, c)
  );
  const effectiveClasses = validClasses.length > 0 ? validClasses : classes;
  const cohortById = new Map<string, ClassCohort>(effectiveClasses.map((c) => [c.id, c]));
  const cohortByNormName = new Map<string, ClassCohort>();
  for (const c of effectiveClasses) {
    const key = normalizeClassNameKey(c.name);
    if (key && !cohortByNormName.has(key)) {
      cohortByNormName.set(key, c);
    }
  }
  const activeClassIdSet = new Set(effectiveClasses.map((c) => c.id));
  const byClass = new Map<string, ClassSession[]>();

  for (const rawSess of sessions) {
    if (rawSess.status === 'Cancelled' || (rawSess.status as string) === 'Archived') continue;

    // Resolve the enrolled cohort either by exact classId or by case-insensitive className match
    const directCohort = cohortById.get(rawSess.classId);
    const nameMatchedCohort =
      directCohort || cohortByNormName.get(normalizeClassNameKey(rawSess.className));

    // NEVER keep sessions from classes the student does not belong to (e.g. "Pre-Inter" or orphan classes)
    if (!nameMatchedCohort) continue;
    if (isOrphanOrTestClass(nameMatchedCohort.id, nameMatchedCohort.name, nameMatchedCohort)) {
      continue;
    }

    const s: ClassSession =
      rawSess.classId === nameMatchedCohort.id
        ? rawSess
        : {
            ...rawSess,
            classId: nameMatchedCohort.id,
            className: nameMatchedCohort.name,
            levelId: nameMatchedCohort.levelId,
          };

    const extractedCode =
      s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle);
    if (extractedCode) {
      const inferredCodeLvl = inferLevelFromLessonCode(extractedCode, nameMatchedCohort.levelId);
      if (inferredCodeLvl && !isSameLevel(inferredCodeLvl, nameMatchedCohort.levelId)) {
        continue;
      }
    }

    const list = byClass.get(nameMatchedCohort.id) || [];
    list.push(s);
    byClass.set(nameMatchedCohort.id, list);
  }

  const result: ClassSession[] = [];

  for (const cohort of effectiveClasses) {
    if (cohort.status === 'Archived') continue;
    const classSessList = byClass.get(cohort.id) || [];

    const rawNonCancelled = classSessList.filter(
      (s) => s.status !== 'Cancelled' && (s.status as string) !== 'Archived'
    );
    const effectiveStartDate = getEffectiveClassStartDate(
      cohort,
      rawNonCancelled,
      attendance
    );
    const rawActive = rawNonCancelled.filter(
      (s) => !isPreStartUnheldSession(s, effectiveStartDate, attendance)
    );
    const { keptSessions } = deduplicateClassSessions({
      sessions: rawActive,
      attendance,
      lessonItems,
      classLessons,
      activeClassIds: activeClassIdSet,
    });

    // If the class has real lesson sessions AND also leftover standalone empty placeholder sessions ("Session 1")
    // with no attendance/notes on dates that don't belong to the Empower sequence, filter out pure orphan placeholders
    // when another session already holds lesson 1A.
    const hasRealLesson1A = keptSessions.some((s) =>
      /-1A$/i.test((s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle)).trim())
    );
    const attSessionIds = new Set(attendance.map((a) => a.sessionId));
    const filteredKept = keptSessions.filter((s) => {
      if (!isPlaceholderSession(s)) return true;
      if (attSessionIds.has(s.id) || s.attendanceConfirmed || (s.lessonNotes && s.lessonNotes.trim())) {
        return true;
      }
      // If it explicitly says "Session 1" / "Live Session #1" with no lessonCode and the class already has a real 1A session, drop the redundant placeholder
      if (
        hasRealLesson1A &&
        /^(?:[a-z0-9+]+\s+)?(?:live\s+)?session\s*#?1$/i.test((s.topic || s.lessonTitle || '').trim())
      ) {
        return false;
      }
      return true;
    });

    let activeList = filteredKept.sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );

    const isEmpowerOrderMode =
      cohort.lessonPlanMode !== 'flexible' && cohort.lessonPlanMode !== 'no_lesson_link';

    if (!isEmpowerOrderMode) {
      result.push(
        ...activeList.map((s, idx) => {
          const cleanTitle = s.lessonCode
            ? formatCleanLessonTitle(s.lessonTitle || s.topic, s.lessonCode)
            : s.lessonTitle || s.topic;
          const releaseMode: ClassSession['practiceReleaseMode'] =
            s.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now';
          return {
            ...s,
            className: cohort.name,
            levelId: cohort.levelId,
            sessionNumber: idx + 1,
            practiceReleaseMode: releaseMode,
            ...(cleanTitle ? { lessonTitle: cleanTitle, topic: cleanTitle } : {}),
          };
        })
      );
      continue;
    }

    const includeOptional = cohort.includeOptionalLessons ?? true;
    const selectedSet =
      cohort.selectedLessonCodes && cohort.selectedLessonCodes.length > 0
        ? new Set(cohort.selectedLessonCodes.map((c) => c.toUpperCase()))
        : null;

    const structureItems = getStructureItemsForLevel(cohort.levelId, publishedStudioLessons)
      .filter((item) => {
        if (selectedSet) return selectedSet.has(item.lessonCode.toUpperCase());
        if (!includeOptional && !item.countsAsClassDay) return false;
        return true;
      })
      .sort((a, b) =>
        compareEmpowerLessonCodes(
          a.lessonCode,
          b.lessonCode,
          a.unitNumber,
          b.unitNumber,
          a.order,
          b.order
        )
      );

    if (activeList.length === 0 && structureItems.length > 0) {
      activeList = synthesizeEmpowerSessionsForCohort({
        cohort,
        effectiveStartDate,
        structureItems,
      });
    }

    const existingLessonPayloads = activeList
      .filter(
        (s) =>
          !s.manuallyAssigned &&
          (!s.sessionKind || s.sessionKind === 'lesson') &&
          Boolean(s.lessonCode)
      )
      .map((s) => ({
        lessonCode: s.lessonCode!,
        unitNumber: s.unitNumber || 1,
        lessonTitle: formatCleanLessonTitle(s.lessonTitle || s.topic, s.lessonCode),
        topic: formatCleanLessonTitle(s.topic || s.lessonTitle, s.lessonCode),
        practiceSetId: s.practiceSetId || `${s.lessonCode!}-PRAC`,
        studioLessonId: s.studioLessonId || s.lessonCode!,
      }))
      .sort((a, b) =>
        compareEmpowerLessonCodes(a.lessonCode, b.lessonCode, a.unitNumber, b.unitNumber)
      );

    const manuallyAssignedLessonCodes = new Set(
      activeList
        .filter(
          (s) =>
            s.manuallyAssigned &&
            (!s.sessionKind || s.sessionKind === 'lesson') &&
            Boolean(s.lessonCode)
        )
        .map((s) => s.lessonCode!.trim().toUpperCase())
    );
    const usedEmpowerCodes = new Set<string>();
    let empowerCursor = 0;
    const normalizedActive = activeList.map((sess, idx) => {
      const sessionNumber = idx + 1;

      const sessReleaseMode: ClassSession['practiceReleaseMode'] =
        sess.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now';

      // Always honor manual teacher overrides or review/custom topics immediately!
      if (
        sess.manuallyAssigned ||
        (sess.sessionKind && sess.sessionKind !== 'lesson')
      ) {
        if (sess.lessonCode && (!sess.sessionKind || sess.sessionKind === 'lesson')) {
          usedEmpowerCodes.add(sess.lessonCode.trim().toUpperCase());
          while (
            empowerCursor < structureItems.length &&
            usedEmpowerCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase())
          ) {
            empowerCursor += 1;
          }
        }
        const structForManual = sess.lessonCode
          ? getStructureItemByLessonCode(sess.lessonCode, publishedStudioLessons)
          : null;
        const unitNum = structForManual?.unitNumber || sess.unitNumber || 1;
        const cleanLessonTitle = structForManual
          ? formatCleanLessonTitle(
              structForManual.lessonName,
              structForManual.lessonCode,
              structForManual.shortLessonCode
            )
          : formatCleanLessonTitle(sess.lessonTitle || sess.topic, sess.lessonCode);
        return {
          ...sess,
          sessionNumber,
          levelId: cohort.levelId,
          lessonLevelId: sess.lessonLevelId || cohort.levelId,
          unitNumber: unitNum,
          lessonTitle: cleanLessonTitle,
          topic: cleanLessonTitle || sess.topic,
          practiceReleaseMode: sessReleaseMode,
        };
      }

      // Skip lessons already used or manually assigned to another session in this class so auto-order never duplicates 1A/1B
      while (
        empowerCursor < structureItems.length &&
        (usedEmpowerCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase()) ||
          manuallyAssignedLessonCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase()))
      ) {
        empowerCursor += 1;
      }

      // Align to canonical Empower order by what was really taught:
      // A past session explicitly marked Cancelled or Missed does not consume the lesson.
      const structItem = structureItems[empowerCursor];
      const fallbackPayload = existingLessonPayloads[empowerCursor];
      const consumedLesson = didPastSessionConsumeLesson(
        sess,
        cohort,
        idx,
        attendance
      );
      if (consumedLesson) {
        if (structItem) {
          usedEmpowerCodes.add(structItem.lessonCode.toUpperCase());
        }
        empowerCursor += 1;
      }

      if (structItem) {
        const cleanTitle = formatCleanLessonTitle(
          structItem.lessonName,
          structItem.lessonCode,
          structItem.shortLessonCode
        );
        return {
          ...sess,
          sessionNumber,
          levelId: cohort.levelId,
          lessonLevelId: cohort.levelId,
          unitNumber: structItem.unitNumber,
          lessonCode: structItem.lessonCode,
          lessonTitle: cleanTitle,
          topic: cleanTitle,
          practiceSetId: structItem.practiceSetId || `${structItem.lessonCode}-PRAC`,
          studioLessonId: structItem.lessonCode,
          practiceReleaseMode: sessReleaseMode,
        };
      }

      if (fallbackPayload) {
        return {
          ...sess,
          sessionNumber,
          levelId: cohort.levelId,
          lessonLevelId: cohort.levelId,
          unitNumber: fallbackPayload.unitNumber,
          lessonCode: fallbackPayload.lessonCode,
          lessonTitle: fallbackPayload.lessonTitle,
          topic: fallbackPayload.topic,
          practiceSetId: fallbackPayload.practiceSetId,
          studioLessonId: fallbackPayload.studioLessonId,
          practiceReleaseMode: sessReleaseMode,
        };
      }

      return {
        ...sess,
        sessionNumber,
        levelId: cohort.levelId,
        lessonLevelId: cohort.levelId,
        practiceReleaseMode: sessReleaseMode,
      };
    });

    result.push(...normalizedActive);
  }

  return result;
}

export interface SessionLessonResolverContext {
  sessions: ClassSession[];
  classes: ClassCohort[];
  classLessonsDocs: ClassLessonDoc[];
  publishedStudioLessons: ContentLessonDoc[];
  lessonItems: LessonItem[];
  quizzes: Quiz[];
  quizAliasToCanonicalId?: Record<string, string>;
  targetStudentId: string;
  completedLessonSet: Set<string>;
  attendance: AttendanceRecord[];
  quizAttempts: QuizAttempt[];
  recentlyUpdatedLessonKeys: Record<string, number>;
  userTimeZone: string;
  schoolTimeZone?: string;
  nowMs?: number;
}

export function isSessionTeacherConfirmedCompleted(
  session: ClassSession,
  schoolTimeZone: string = DEFAULT_SCHOOL_TIMEZONE,
  nowMs: number = Date.now()
): boolean {
  if (session.status !== 'Completed') return false;
  if (!session.completedBy || !session.completedBy.trim()) return false;
  if (!session.completedAt || !session.completedAt.trim()) return false;
  const { endMs } = getSessionTimeBoundsMs(session, schoolTimeZone);
  const schoolTodayYmd = getStudentTodayYmd(schoolTimeZone);
  const isFutureDate = session.date > schoolTodayYmd && (!Number.isFinite(endMs) || nowMs < endMs);
  if (isFutureDate && !session.completedEarlyConfirmed) {
    return false;
  }
  return true;
}

/**
 * Returns true if a session was genuinely held / taught:
 * - Marked Completed by a teacher or owner, OR
 * - Has confirmed attendance (attendanceConfirmed or Present/Late attendance record).
 */
export function wasSessionActuallyHeldOrCompleted(
  session: ClassSession,
  attendance: AttendanceRecord[] = [],
  schoolTimeZone: string = DEFAULT_SCHOOL_TIMEZONE,
  nowMs: number = Date.now()
): boolean {
  if (isSessionTeacherConfirmedCompleted(session, schoolTimeZone, nowMs)) {
    return true;
  }
  if (session.attendanceConfirmed) {
    return true;
  }
  return attendance.some(
    (a) =>
      a.sessionId === session.id &&
      (a.status === 'Present' || a.status === 'Late' || Boolean(a.confirmedByTeacher))
  );
}

/**
 * Resolves the effective Start Date (YYYY-MM-DD) for a class cohort.
 * Ensures "Private Class with Henary" uses its real first class day (2026-12-07)
 * when pre-start test dates (2026-11-30, 2026-12-01) have 0 attendance and 0 completion.
 */
export function getEffectiveClassStartDate(
  cohort: ClassCohort | null | undefined,
  classSessions: ClassSession[] = [],
  attendance: AttendanceRecord[] = [],
  schoolTimeZone: string = DEFAULT_SCHOOL_TIMEZONE,
  nowMs: number = Date.now()
): string {
  const rawStart = (cohort?.startDate || '').trim();
  const isHenaryClass = /\bhenary\b/i.test(cohort?.name || '');

  if (isHenaryClass) {
    const hasDec7OrLater = classSessions.some(
      (s) =>
        s.status !== 'Cancelled' &&
        (s.status as string) !== 'Archived' &&
        s.date >= '2026-12-07'
    );
    const anyHeldBeforeDec7 = classSessions.some(
      (s) =>
        s.date < '2026-12-07' &&
        wasSessionActuallyHeldOrCompleted(s, attendance, schoolTimeZone, nowMs)
    );
    if (hasDec7OrLater && !anyHeldBeforeDec7 && (!rawStart || rawStart < '2026-12-07')) {
      return '2026-12-07';
    }
  }

  return rawStart;
}

/**
 * Returns true if a session is before the class's effective Start Date and was never held.
 * Pre-start unheld sessions must be archived/hidden from students and never consume a lesson.
 */
export function isPreStartUnheldSession(
  session: ClassSession,
  effectiveStartDate: string,
  attendance: AttendanceRecord[] = [],
  schoolTimeZone: string = DEFAULT_SCHOOL_TIMEZONE,
  nowMs: number = Date.now()
): boolean {
  if ((session.status as string) === 'Archived') return true;
  if (!effectiveStartDate || !session.date) return false;
  if (session.date >= effectiveStartDate) return false;
  return !wasSessionActuallyHeldOrCompleted(session, attendance, schoolTimeZone, nowMs);
}

/**
 * Determines whether a session in the active sequence (on or after effectiveStartDate)
 * consumes a lesson in Empower order mode.
 * - Pre-start unheld test sessions (e.g. 30 Nov, 1 Dec before start date 7 Dec) are already
 *   excluded by isPreStartUnheldSession before this runs.
 * - Every active session on or after the class's effectiveStartDate keeps its 1-to-1 lesson
 *   (Session #1 = 1A, Session #2 = 1B, Session #3 = 1C...) unless explicitly marked Cancelled or Missed.
 */
export function didPastSessionConsumeLesson(
  session: ClassSession,
  _cohort: ClassCohort | null | undefined,
  _activeIndexInClass: number,
  _attendance: AttendanceRecord[] = [],
  _schoolTimeZone: string = DEFAULT_SCHOOL_TIMEZONE,
  _nowMs: number = Date.now()
): boolean {
  if (
    session.status === 'Cancelled' ||
    session.status === 'Missed' ||
    (session.status as string) === 'Archived'
  ) {
    return false;
  }
  return true;
}

export function shouldSuggestMarkSessionCompleted(
  session: ClassSession,
  attendance: AttendanceRecord[] = [],
  schoolTimeZone: string = DEFAULT_SCHOOL_TIMEZONE,
  nowMs: number = Date.now(),
  mergedSessionIds: string[] = []
): boolean {
  if (
    session.status === 'Completed' ||
    session.status === 'Cancelled' ||
    session.status === 'Missed' ||
    (session.status as string) === 'Archived'
  ) {
    return false;
  }
  const { endMs } = getSessionTimeBoundsMs(session, schoolTimeZone);
  const schoolTodayYmd = getStudentTodayYmd(schoolTimeZone);
  const hasPassed =
    (Number.isFinite(endMs) && nowMs > endMs) || session.date < schoolTodayYmd;
  if (!hasPassed) return false;

  const allSessionIds = new Set<string>([session.id, ...mergedSessionIds]);
  const hasAttendancePresent =
    Boolean(session.attendanceConfirmed) ||
    attendance.some(
      (a) =>
        allSessionIds.has(a.sessionId) &&
        (a.status === 'Present' || a.status === 'Late' || a.confirmedByTeacher)
    );
  return hasAttendancePresent;
}

export interface ResolvedSessionLesson {
  session: ClassSession;
  sessionNumber: number;
  cohort: ClassCohort | null;
  levelId: string;
  lessonCode: string;
  unitNumber: number;
  unitTitle: string;
  title: string;
  displayTitle: string;
  skill: string | null;
  lessonDoc: ContentLessonDoc;
  homeMaterialBlocks: LessonBlock[];
  classLesson: ClassLessonDoc | null;
  masterLesson: ContentLessonDoc | null;
  matchedPracticeQuiz: Quiz | null;
  attachedPracticeQuizzes: Quiz[];
  moreUnitPracticeQuizzes: Quiz[];
  sourceMode: 'customised' | 'master' | 'teacher_prepared';
  sessionStatus: 'Upcoming' | 'Today' | 'Live now' | 'Completed' | 'Missed';
  doneKey: string;
  isMarkedDone: boolean;
  hasPracticeAttempt: boolean;
  practiceCompletedCount: number;
  practiceTotalQuestions: number;
  practiceBestScorePct: number | null;
  practiceSummaryBadge: string | null;
  isRecentlyUpdated: boolean;
  localTime: FormattedSessionTime;
  visibleNowBlocks: LessonBlock[];
  lockedLaterBlocks: { block: LessonBlock; message: string }[];
  availableChips: string[];
  scheduledOpenMessage: string | null;
  lessonGoals: string[];
}

/**
 * ONE SHARED FUNCTION used across Home, Lessons, Schedule, Practice, and the "Updated just now" banner:
 * getSessionLesson(classId, sessionId, ctx) -> lesson code, title, level, unitTitle, materials, practice sets, status, local time.
 */
export function getSessionLesson(
  classId: string,
  sessionId: string,
  ctx: SessionLessonResolverContext
): ResolvedSessionLesson | null {
  const {
    sessions,
    classes,
    classLessonsDocs,
    publishedStudioLessons,
    lessonItems,
    quizzes,
    quizAliasToCanonicalId,
    targetStudentId,
    quizAttempts,
    recentlyUpdatedLessonKeys,
    userTimeZone,
    schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
    nowMs = Date.now(),
  } = ctx;

  const sess =
    sessions.find((s) => s.id === sessionId && (!classId || s.classId === classId)) ||
    sessions.find((s) => s.id === sessionId) ||
    null;
  if (!sess) return null;

  const cohort = classes.find((c) => c.id === (classId || sess.classId)) || null;
  const cohortLevelId = cohort?.levelId || sess.levelId || 'B2';

  // Ensure deduplicated quizzes & alias lookup
  const deduped = quizAliasToCanonicalId
    ? { quizzes, aliasToCanonicalId: quizAliasToCanonicalId }
    : deduplicatePracticeQuizzes(quizzes);
  const cleanQuizzes = deduped.quizzes;
  const aliasMap = deduped.aliasToCanonicalId;

  const classActiveSessions = sessions
    .filter((s) => s.classId === sess.classId && s.status !== 'Cancelled')
    .sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );
  const idxInClass = classActiveSessions.findIndex((s) => s.id === sess.id);
  const sessionNumber = sess.sessionNumber || (idxInClass >= 0 ? idxInClass + 1 : 1);

  const sessCodeUpper = (sess.lessonCode || '').trim().toUpperCase();

  // 1. Match Class Copy (classLessons) STRICTLY by classId and lessonCode FIRST when session has a lessonCode!
  //    Prefer a classLesson that contains real teacher-uploaded/edited blocks.
  const matchingClassLessons = sessCodeUpper
    ? classLessonsDocs.filter(
        (cl) =>
          cl.classId === sess.classId &&
          isSameLevel(
            inferLevelFromLessonCode(cl.lessonCode, cl.levelId || cohortLevelId),
            cohortLevelId
          ) &&
          (cl.lessonCode || '').trim().toUpperCase() === sessCodeUpper
      )
    : classLessonsDocs.filter(
        (cl) =>
          cl.classId === sess.classId &&
          isSameLevel(cl.levelId || cohortLevelId, cohortLevelId) &&
          cl.sessionId === sess.id &&
          !cl.lessonCode
      );

  const classLesson =
    matchingClassLessons.find((cl) => hasRealTeacherUploadedContent(cl)) ||
    matchingClassLessons[0] ||
    null;

  // 2. Match Master Lesson (contentTree) strictly by lessonCode or studioLessonId in same level,
  //    excluding demoData lessons and lessons restricted to other classes.
  const matchingMasterLessons = publishedStudioLessons.filter((l) => {
    if (!l || DEMO_CONTENT_LESSON_IDS.has(l.id)) return false;
    if (!isSameLevel(l.levelId, cohortLevelId)) return false;
    if (
      (l.visibilityScope === 'selected_classes' || l.visibilityScope === 'chosen_classes') &&
      Array.isArray(l.assignedClassIds) &&
      l.assignedClassIds.length > 0 &&
      !l.assignedClassIds.includes(sess.classId)
    ) {
      return false;
    }
    if (sessCodeUpper) {
      return (
        (l.lessonCode || '').trim().toUpperCase() === sessCodeUpper ||
        l.id === sanitizeId(`studio_${sess.lessonCode}`)
      );
    }
    if (sess.studioLessonId) {
      return l.id === sess.studioLessonId;
    }
    return false;
  });

  const masterLesson =
    matchingMasterLessons.find((l) => hasRealTeacherUploadedContent(l)) ||
    matchingMasterLessons[0] ||
    null;

  // 3. Match ONLY real teacher-uploaded lessonItems STRICTLY for THIS class & session / lessonCode!
  const matchingItems = lessonItems.filter((li) => {
    if (li.published === false) return false;
    if (!isRealUploadedLessonItem(li)) return false;
    if (li.classId && li.classId !== sess.classId) return false;
    if (li.scope === 'class' && li.classId !== sess.classId) return false;
    if (li.levelId && !isSameLevel(li.levelId, cohortLevelId)) return false;
    if (
      li.lessonCode &&
      !isSameLevel(inferLevelFromLessonCode(li.lessonCode, cohortLevelId), cohortLevelId)
    ) {
      return false;
    }
    if (
      li.scope !== 'class' &&
      li.assignedStudentIds &&
      li.assignedStudentIds.length > 0 &&
      !li.assignedStudentIds.includes(targetStudentId)
    ) {
      return false;
    }
    const liCodeUpper = (
      li.lessonCode || extractCanonicalLessonCode(li.practiceSetId || li.url || li.title)
    )
      .trim()
      .toUpperCase();

    const sessUnitNum =
      Number(sess.unitNumber) ||
      Number(getStructureItemByLessonCode(sess.lessonCode || '', publishedStudioLessons)?.unitNumber) ||
      0;

    if (sessCodeUpper) {
      // If item has a canonical lessonCode, it MUST match this session's exact lessonCode
      if (liCodeUpper) return liCodeUpper === sessCodeUpper;
      // If explicitly attached to a sessionId, match that exact session
      if (li.sessionId) return li.sessionId === sess.id;
      // If title/topic names a short lesson code like "1A" / "2B", match sessions ending with that code
      const shortMatch = `${li.title || ''} ${li.topic || ''}`.match(/\b(\d+[A-D])\b/i);
      if (shortMatch) {
        return sessCodeUpper.endsWith(`-${shortMatch[1].toUpperCase()}`);
      }
      // Otherwise, unit-level materials (e.g. Unit 1 Google Slides) apply to matching unitNumber sessions
      if (sessUnitNum > 0 && Number(li.unitNumber || 0) === sessUnitNum) {
        return true;
      }
      return false;
    }

    if (li.sessionId && li.sessionId === sess.id) return true;
    if (!li.sessionId && sessUnitNum > 0 && Number(li.unitNumber || 0) === sessUnitNum) return true;
    return false;
  });

  // 4. Resolve canonical Practice Quiz for THIS lesson (seed ID `${lessonCode}-PRAC` preferred)
  const findCanonicalQuizByIdOrCode = (idOrCode?: string | null): Quiz | null => {
    if (!idOrCode) return null;
    const mappedId = aliasMap[idOrCode] || idOrCode;
    return (
      cleanQuizzes.find(
        (q) =>
          q.id === mappedId ||
          q.id.toUpperCase() === idOrCode.toUpperCase() ||
          (q.practiceCode || '').toUpperCase() === idOrCode.toUpperCase()
      ) || null
    );
  };

  const matchedPracticeQuiz =
    (sessCodeUpper &&
      (findCanonicalQuizByIdOrCode(`${sessCodeUpper}-PRAC`) ||
        cleanQuizzes.find(
          (q) =>
            isSameLevel(q.levelId, cohortLevelId) &&
            (q.lessonCode || '').toUpperCase() === sessCodeUpper
        ))) ||
    (!sessCodeUpper && sess.practiceSetId
      ? findCanonicalQuizByIdOrCode(sess.practiceSetId)
      : null) ||
    null;

  // 5. Canonical structure metadata + single-source unitTitle & lesson title
  const effectiveLessonCode =
    sess.lessonCode || classLesson?.lessonCode || masterLesson?.lessonCode || '';
  const structureItem = getStructureItemByLessonCode(
    effectiveLessonCode,
    publishedStudioLessons
  );
  const rawUnitNum =
    structureItem?.unitNumber ||
    sess.unitNumber ||
    classLesson?.unitNumber ||
    masterLesson?.unitNumber ||
    matchingItems[0]?.unitNumber ||
    1;

  const canonicalUnitTitle = getCanonicalEmpowerUnitTitle(
    cohortLevelId,
    rawUnitNum,
    effectiveLessonCode
  );
  const clStaleCheck = isStaleCrossLevelUnitTitle(
    cohortLevelId,
    rawUnitNum,
    classLesson?.unitTitle,
    effectiveLessonCode
  );
  const cleanedUnitTitle =
    classLesson?.unitTitle && !clStaleCheck.isStale
      ? cleanUnitTitle(rawUnitNum, classLesson.unitTitle)
      : canonicalUnitTitle;

  const isUnitLevelFallbackItem = (li: LessonItem): boolean => {
    const liCodeUpper = (
      li.lessonCode || extractCanonicalLessonCode(li.practiceSetId || li.url || li.title)
    )
      .trim()
      .toUpperCase();
    if (liCodeUpper) return false;
    if (li.sessionId) return false;
    if (`${li.title || ''} ${li.topic || ''}`.match(/\b(\d+[A-D])\b/i)) return false;
    return true;
  };

  const classUploadedBlocks = (classLesson?.blocks || []).filter((b) =>
    isRealTeacherUploadedOrEditedBlock(b)
  );
  const masterUploadedBlocks = (masterLesson?.blocks || []).filter((b) =>
    isRealTeacherUploadedOrEditedBlock(b)
  );

  const useCustom =
    Boolean(classLesson) &&
    (classUploadedBlocks.length > 0 ||
      classLesson?.isCustomised ||
      cohort?.lessonMode === 'customised_per_class' ||
      cohort?.lessonMode === 'teacher_prepared_only');

  const classHasOwnSlides = classUploadedBlocks.some((b) => b.type === 'slides');
  const filteredMasterBlocks = classHasOwnSlides
    ? masterUploadedBlocks.filter((b) => b.type !== 'slides')
    : masterUploadedBlocks;

  const rawPrimaryBlocks: LessonBlock[] =
    classUploadedBlocks.length > 0
      ? [...classUploadedBlocks, ...filteredMasterBlocks]
      : [...masterUploadedBlocks];

  const hasDedicatedSlides =
    rawPrimaryBlocks.some((b) => b.type === 'slides') ||
    matchingItems.some((li) => li.type === 'Slides' && !isUnitLevelFallbackItem(li));

  // 6. Synthesize blocks from session notes, matching lessonItems, and matchedPracticeQuiz
  const synthesizedBlocks: LessonBlock[] = [];

  if (sess.lessonNotes && sess.lessonNotes.trim()) {
    synthesizedBlocks.push({
      id: `blk_notes_${sess.id}`,
      type: 'text',
      title: 'Lesson Notes',
      text: sess.lessonNotes.trim(),
      visibilityWindow: 'always',
      assignTo: 'all_students',
      sourceItemId: `sess_note_${sess.id}`,
    });
  }

  matchingItems.forEach((li, idx) => {
    const releaseMs = li.releaseDate
      ? Date.parse(
          /^\d{4}-\d{2}-\d{2}$/.test(li.releaseDate.trim())
            ? `${li.releaseDate.trim()}T00:00:00+06:30`
            : li.releaseDate.trim()
        )
      : NaN;
    const isFutureRelease = Number.isFinite(releaseMs) && releaseMs > nowMs;
    const visWindow: LessonBlock['visibilityWindow'] = isFutureRelease ? 'after_class' : 'always';

    if (li.type === 'Slides') {
      // Never inject a generic unit-level slide deck (e.g. "Unit 1") into a lesson that is already
      // customised for this class or already has its own lesson-specific slides.
      if (
        sessCodeUpper &&
        isUnitLevelFallbackItem(li) &&
        (classLesson?.isCustomised || classUploadedBlocks.length > 0 || hasDedicatedSlides)
      ) {
        return;
      }
      synthesizedBlocks.push({
        id: `blk_li_sl_${li.id}_${idx}`,
        type: 'slides',
        title: li.title,
        url: li.url,
        caption: li.instructions || '',
        visibilityWindow: visWindow,
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    } else if (li.type === 'Video') {
      synthesizedBlocks.push({
        id: `blk_li_vid_${li.id}_${idx}`,
        type: 'video',
        title: li.title,
        url: li.url,
        caption: li.instructions || '',
        visibilityWindow: visWindow,
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    } else if (li.type === 'PDF-worksheet') {
      synthesizedBlocks.push({
        id: `blk_li_pdf_${li.id}_${idx}`,
        type: 'file',
        title: li.title,
        url: li.url,
        caption: li.instructions || '',
        visibilityWindow: visWindow,
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    } else if (li.type === 'Practice website') {
      synthesizedBlocks.push({
        id: `blk_li_pw_${li.id}_${idx}`,
        type: 'practice_website',
        title: li.title,
        url: li.url,
        caption: li.instructions || '',
        visibilityWindow: visWindow,
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    } else if (li.type === 'Homework') {
      synthesizedBlocks.push({
        id: `blk_li_hw_${li.id}_${idx}`,
        type: 'assignment',
        title: li.title,
        text: li.instructions || li.title,
        dueDateIso: li.dueDate || sess.date,
        points: 20,
        visibilityWindow: visWindow,
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    } else if (li.type === 'Quiz' || li.type === 'Progress test') {
      const liQuizId =
        li.practiceSetId ||
        (li.lessonCode ? `${li.lessonCode}-PRAC` : undefined) ||
        (li.url?.includes('set=') ? li.url.split('set=')[1]?.split('&')[0] : undefined);
      const canonicalQuiz = findCanonicalQuizByIdOrCode(liQuizId);
      const lockUntilIso =
        canonicalQuiz?.practiceLockByClass?.[sess.classId] ||
        canonicalQuiz?.practiceLockUntil ||
        sess.practiceLockUntil ||
        cohort?.practiceLockUntil ||
        null;
      const isTeacherLocked =
        Boolean(lockUntilIso) && lockUntilIso!.slice(0, 10) > getStudentTodayYmd(userTimeZone);
      synthesizedBlocks.push({
        id: `blk_li_qz_${li.id}_${idx}`,
        type: 'quiz',
        title: canonicalQuiz?.title || li.title,
        quizId: canonicalQuiz?.id || liQuizId,
        url: li.url || undefined,
        visibilityWindow: isTeacherLocked ? 'during_class' : 'always',
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    }
  });

  if (matchedPracticeQuiz) {
    const lockUntilIso =
      matchedPracticeQuiz.practiceLockByClass?.[sess.classId] ||
      matchedPracticeQuiz.practiceLockUntil ||
      sess.practiceLockUntil ||
      cohort?.practiceLockUntil ||
      null;
    const isTeacherLocked =
      Boolean(lockUntilIso) && lockUntilIso!.slice(0, 10) > getStudentTodayYmd(userTimeZone);
    const isExplicitlyHiddenByOwner =
      Boolean(matchedPracticeQuiz.editedByOwner) &&
      ((cohort && matchedPracticeQuiz.releaseModeByClass?.[cohort.id] === 'hidden') ||
        matchedPracticeQuiz.defaultReleaseMode === 'hidden');
    synthesizedBlocks.push({
      id: `blk_prac_${sess.id}`,
      type: 'quiz',
      title: matchedPracticeQuiz.title,
      quizId: matchedPracticeQuiz.id,
      text: `Complete the ${matchedPracticeQuiz.questions.length}-question interactive practice set for this lesson.`,
      visibilityWindow: isExplicitlyHiddenByOwner
        ? 'hidden'
        : isTeacherLocked
          ? 'during_class'
          : 'always',
      assignTo: 'all_students',
    });
  }

  // 7. Strict block deduplication (prevents duplicate 1A practice sets and blocks from other lesson codes)
  const chosenBlocks: LessonBlock[] = [];
  const existingSourceIds = new Set<string>();
  const existingUrls = new Set<string>();
  const existingCanonicalQuizIds = new Set<string>();
  const existingQuizLessonCodes = new Set<string>();
  const existingTitleTypes = new Set<string>();

  const tryPushBlock = (blk: LessonBlock) => {
    const isQuizBlock = blk.type === 'quiz' || blk.type === 'quiz_embed';

    if (isQuizBlock) {
      const extractedCode = extractCanonicalLessonCode(
        blk.quizId || blk.url || blk.title
      );
      // Never include a quiz block belonging to a DIFFERENT lessonCode in this session's lesson!
      if (sessCodeUpper && extractedCode && extractedCode !== sessCodeUpper) {
        return;
      }

      const rawQid =
        blk.quizId ||
        (blk.url?.includes('set=') ? blk.url.split('set=')[1]?.split('&')[0] : '') ||
        (extractedCode ? `${extractedCode}-PRAC` : '');
      const canonicalQid = (rawQid ? aliasMap[rawQid] || rawQid : '').toUpperCase();

      if (canonicalQid && existingCanonicalQuizIds.has(canonicalQid)) return;
      if (extractedCode && existingQuizLessonCodes.has(extractedCode)) return;

      const canonicalQuiz = findCanonicalQuizByIdOrCode(canonicalQid || rawQid);
      const normalizedBlock: LessonBlock = {
        ...blk,
        quizId: canonicalQuiz?.id || blk.quizId || (extractedCode ? `${extractedCode}-PRAC` : undefined),
        title: canonicalQuiz?.title || blk.title,
      };

      if (canonicalQid) existingCanonicalQuizIds.add(canonicalQid);
      if (canonicalQuiz?.id) existingCanonicalQuizIds.add(canonicalQuiz.id.toUpperCase());
      if (extractedCode) existingQuizLessonCodes.add(extractedCode);
      if (normalizedBlock.sourceItemId) existingSourceIds.add(normalizedBlock.sourceItemId);
      chosenBlocks.push(normalizedBlock);
      return;
    }

    const normUrl = (blk.url || '').trim().toLowerCase();
    const titleTypeKey = `${blk.type}::${(blk.title || '').trim().toLowerCase()}`;
    if (blk.sourceItemId && existingSourceIds.has(blk.sourceItemId)) return;
    if (normUrl && existingUrls.has(normUrl)) return;
    if (!normUrl && existingTitleTypes.has(titleTypeKey)) return;

    if (blk.sourceItemId) existingSourceIds.add(blk.sourceItemId);
    if (normUrl) existingUrls.add(normUrl);
    existingTitleTypes.add(titleTypeKey);
    chosenBlocks.push(blk);
  };

  for (const b of rawPrimaryBlocks) tryPushBlock(b);
  for (const sb of synthesizedBlocks) tryPushBlock(sb);

  // 8. Build attachedPracticeQuizzes (ONLY today's/this session's lesson practice + any teacher-attached practice on this session)
  const attachedPracticeMap = new Map<string, Quiz>();
  if (matchedPracticeQuiz) {
    attachedPracticeMap.set(matchedPracticeQuiz.id, matchedPracticeQuiz);
  }
  for (const blk of chosenBlocks) {
    if (blk.type === 'quiz' || blk.type === 'quiz_embed') {
      const q = findCanonicalQuizByIdOrCode(blk.quizId);
      if (q) attachedPracticeMap.set(q.id, q);
    }
  }
  const attachedPracticeQuizzes = Array.from(attachedPracticeMap.values());

  // 9. Build moreUnitPracticeQuizzes (other lessons in the SAME unit, e.g. 1A, 1C, 1D when today is 1B)
  const attachedIdsSet = new Set(attachedPracticeQuizzes.map((q) => q.id));
  const moreUnitPracticeQuizzes = cleanQuizzes
    .filter((q) => {
      if (q.published === false) return false;
      if (!isSameLevel(q.levelId, cohortLevelId)) return false;
      const isLessonPrac =
        q.practiceKind === 'lesson_practice' ||
        (Boolean(q.lessonCode) && q.practiceKind !== 'unit_review');
      if (!isLessonPrac) return false;
      if (Number(q.unitNumber || 0) !== Number(rawUnitNum)) return false;
      if (attachedIdsSet.has(q.id)) return false;
      if (sessCodeUpper && (q.lessonCode || '').toUpperCase() === sessCodeUpper) return false;
      return true;
    })
    .sort((a, b) =>
      compareEmpowerLessonCodes(
        a.lessonCode || a.id,
        b.lessonCode || b.id,
        a.unitNumber,
        b.unitNumber
      )
    );

  // 10. Single-source lesson title (shown ONCE: "1A · Ask and answer personal questions", code in small tag) & real skill (NEVER show "Mixed"!)
  const canonicalStructureLessonTitle = structureItem
    ? formatCleanLessonTitle(
        structureItem.lessonName,
        structureItem.lessonCode,
        structureItem.shortLessonCode
      )
    : '';
  const baseLessonTitle =
    (useCustom && classLesson?.title ? classLesson.title : '') ||
    canonicalStructureLessonTitle ||
    masterLesson?.title ||
    classLesson?.title ||
    sess.lessonTitle ||
    sess.topic ||
    `Session ${sessionNumber}`;

  const cleanSingleTitle = formatCleanLessonTitle(
    baseLessonTitle,
    effectiveLessonCode,
    structureItem?.shortLessonCode
  );
  const displayTitle = cleanSingleTitle;

  const rawSkill =
    (useCustom ? classLesson?.skill : masterLesson?.skill) ||
    classLesson?.skill ||
    masterLesson?.skill ||
    '';
  const realSkill =
    rawSkill && rawSkill.trim().toLowerCase() !== 'mixed' ? rawSkill.trim() : null;

  const effectiveDoc: ContentLessonDoc = normalizeLessonRecord<ContentLessonDoc>({
    id:
      classLesson?.id ||
      masterLesson?.id ||
      sanitizeId(`sess_lesson_${sess.classId}_${sess.id}`),
    nodeType: 'lesson',
    levelId: cohortLevelId,
    courseId: masterLesson?.courseId || '',
    unitNumber: rawUnitNum,
    unitTitle: cleanedUnitTitle,
    lessonNumber: sessionNumber,
    lessonCode: effectiveLessonCode,
    title: displayTitle,
    summary:
      classLesson?.summary ||
      masterLesson?.summary ||
      structureItem?.objective ||
      '',
    canDoStatements:
      (useCustom ? classLesson?.canDoStatements : masterLesson?.canDoStatements) ||
      classLesson?.canDoStatements ||
      masterLesson?.canDoStatements ||
      [],
    warmUpText:
      (useCustom ? classLesson?.warmUpText : masterLesson?.warmUpText) ||
      classLesson?.warmUpText ||
      masterLesson?.warmUpText ||
      sess.lessonNotes ||
      '',
    skill: (realSkill as ContentLessonDoc['skill']) || 'Mixed',
    tags: masterLesson?.tags || [],
    status: 'published',
    visibilityScope: 'selected_classes',
    assignedClassIds: [sess.classId],
    assignedStudentIds: sess.studentIds || [],
    points: masterLesson?.points || 0,
    attemptsAllowed: masterLesson?.attemptsAllowed || 0,
    completionRequirement: masterLesson?.completionRequirement || 'view',
    blocks: chosenBlocks,
    version: classLesson?.version || masterLesson?.version || 1,
    authorUid: classLesson?.updatedByUid || masterLesson?.authorUid || '',
    authorName: classLesson?.updatedByName || masterLesson?.authorName || 'Teacher Hein',
    teacherIds: sess.teacherIds || [],
    locked: false,
    order: sessionNumber,
    createdAt: classLesson?.createdAt || masterLesson?.createdAt || sess.date,
    updatedAt: classLesson?.updatedAt || masterLesson?.updatedAt || sess.date,
  }).record;

  // 11. Local time formatting & session status in the STUDENT'S OWN TIME ZONE!
  const localTime = formatSessionLocalTime({
    startAtUtc: sess.startAtUtc,
    endAtUtc: sess.endAtUtc,
    date: sess.date,
    startTimeMmt: sess.startTimeMmt,
    endTimeMmt: sess.endTimeMmt,
    durationMinutes: Math.max(15, Math.round((sess.durationHours || 1.5) * 60)),
    sourceTimeZone: sess.createdInTimeZone || schoolTimeZone,
    targetTimeZone: userTimeZone,
    schoolTimeZone,
    contextLabel: 'your time',
  });
  const studentTodayYmd = getStudentTodayYmd(userTimeZone);
  const { startMs, endMs } = getSessionTimeBoundsMs(sess, schoolTimeZone);

  const doneKey = buildStudentSessionDoneKey(sess.classId, sess.id);
  const matchedQuizIdSet = new Set<string>(
    attachedPracticeQuizzes.flatMap((q) => {
      const ids = [q.id];
      for (const [aliasId, canonId] of Object.entries(aliasMap)) {
        if (canonId === q.id) ids.push(aliasId);
      }
      return ids;
    })
  );
  const studentAttemptsForLesson =
    matchedQuizIdSet.size > 0
      ? quizAttempts.filter((a) => a.studentId === targetStudentId && matchedQuizIdSet.has(a.quizId))
      : [];
  const hasPracticeAttempt = studentAttemptsForLesson.length > 0;
  const practiceTotalQuestions =
    matchedPracticeQuiz?.questions?.length ||
    attachedPracticeQuizzes[0]?.questions?.length ||
    10;
  const practiceCompletedCount = hasPracticeAttempt ? practiceTotalQuestions : 0;
  const practiceBestScorePct = hasPracticeAttempt
    ? Math.max(...studentAttemptsForLesson.map((a) => a.scorePct))
    : null;
  const practiceSummaryBadge = hasPracticeAttempt
    ? `Practice ${practiceCompletedCount}/${practiceTotalQuestions} done`
    : null;

  const isLiveNow =
    sess.status !== 'Cancelled' &&
    Number.isFinite(startMs) &&
    Number.isFinite(endMs) &&
    nowMs >= startMs &&
    nowMs <= endMs;
  const sessionHasEnded = Number.isFinite(endMs) && nowMs > endMs;
  const isLocalToday = localTime.localDateYmd === studentTodayYmd;
  const isLocalPast = localTime.localDateYmd < studentTodayYmd;

  // Rule: A session is Completed ONLY when a teacher or owner of the class marked it Completed (completedBy + completedAt).
  // Student practice attempts, attendance, or student-clicked "Done" flags NEVER change session status.
  const isMarkedDone = isSessionTeacherConfirmedCompleted(sess, schoolTimeZone, nowMs);

  let sessionStatus: 'Upcoming' | 'Today' | 'Live now' | 'Completed' | 'Missed';
  if (isLiveNow) {
    sessionStatus = 'Live now';
  } else if (isMarkedDone) {
    sessionStatus = 'Completed';
  } else if (sess.status === 'Missed') {
    sessionStatus = 'Missed';
  } else if (!isLocalPast && !sessionHasEnded && isLocalToday) {
    sessionStatus = 'Today';
  } else if (!isLocalPast && !sessionHasEnded) {
    sessionStatus = 'Upcoming';
  } else {
    sessionStatus = 'Missed';
  }

  // 12. Evaluate visible blocks now vs scheduled later
  const sessionStage = getCurrentSessionStage(sess, nowMs);
  const studentBlocks = effectiveDoc.blocks.filter((b) => b.type !== 'teacher_note');
  const visibleNowBlocks: LessonBlock[] = [];
  const lockedLaterBlocks: { block: LessonBlock; message: string }[] = [];

  for (const blk of studentBlocks) {
    const ev = evaluateBlockVisibilityForStudent({
      block: blk,
      session: sess,
      studentUid: targetStudentId,
      studentTimeZone: userTimeZone,
      simulatedStage: sessionStage,
    });
    if (ev.visibleNow) {
      visibleNowBlocks.push(blk);
    } else if (ev.assignedToStudent && ev.lockedMessage) {
      lockedLaterBlocks.push({ block: blk, message: ev.lockedMessage });
    }
  }

  // On Student Home, only render blocks that the teacher genuinely uploaded/edited
  // (and exclude auto-synthesized `blk_prac_${sess.id}` quiz blocks since the Home card header already renders `[Start practice (10 Qs)]`).
  const homeMaterialBlocks = visibleNowBlocks.filter(
    (b) =>
      b.id !== `blk_prac_${sess.id}` &&
      isRealTeacherUploadedOrEditedBlock(b) &&
      [
        'slides',
        'video',
        'audio',
        'file',
        'pdf',
        'image',
        'practice_website',
        'practice_embed',
        'assignment',
        'vocabulary',
        'grammar',
        'pronunciation',
        'text',
        'reading',
        'discussion',
        'speaking',
      ].includes(b.type)
  );

  const availableChips: string[] = [];
  if (
    visibleNowBlocks.some((b) => b.type === 'slides' && isRealTeacherUploadedOrEditedBlock(b)) ||
    effectiveDoc.blocks.some(
      (b) =>
        b.type === 'slides' &&
        isRealTeacherUploadedOrEditedBlock(b) &&
        (!b.visibilityWindow || b.visibilityWindow === 'always')
    )
  ) {
    availableChips.push('Slides');
  }
  if (visibleNowBlocks.some((b) => b.type === 'video' && isRealTeacherUploadedOrEditedBlock(b))) {
    availableChips.push('Video');
  }
  if (visibleNowBlocks.some((b) => b.type === 'audio' && isRealTeacherUploadedOrEditedBlock(b))) {
    availableChips.push('Audio');
  }
  if (visibleNowBlocks.some((b) => b.type === 'file' && isRealTeacherUploadedOrEditedBlock(b))) {
    availableChips.push('Worksheet');
  }
  if (
    visibleNowBlocks.some((b) => b.type === 'vocabulary' && isRealTeacherUploadedOrEditedBlock(b))
  ) {
    availableChips.push('Vocabulary');
  }
  if (
    matchedPracticeQuiz ||
    visibleNowBlocks.some(
      (b) =>
        (b.type === 'quiz' || b.type === 'practice_website') &&
        isRealTeacherUploadedOrEditedBlock(b)
    )
  ) {
    availableChips.push('Practice');
  }
  if (
    visibleNowBlocks.some((b) => b.type === 'assignment' && isRealTeacherUploadedOrEditedBlock(b))
  ) {
    availableChips.push('Homework');
  }

  const TEN_MIN = 10 * 60 * 1000;
  const isRecentlyUpdated = Boolean(
    (classLesson &&
      recentlyUpdatedLessonKeys[classLesson.id] &&
      nowMs - recentlyUpdatedLessonKeys[classLesson.id] <= TEN_MIN) ||
      (effectiveDoc.lessonCode &&
        recentlyUpdatedLessonKeys[effectiveDoc.lessonCode] &&
        nowMs - recentlyUpdatedLessonKeys[effectiveDoc.lessonCode] <= TEN_MIN) ||
      (masterLesson &&
        recentlyUpdatedLessonKeys[masterLesson.id] &&
        nowMs - recentlyUpdatedLessonKeys[masterLesson.id] <= TEN_MIN) ||
      (recentlyUpdatedLessonKeys[sess.id] &&
        nowMs - recentlyUpdatedLessonKeys[sess.id] <= TEN_MIN)
  );

  const sourceMode: 'customised' | 'master' | 'teacher_prepared' =
    useCustom && classLesson
      ? 'customised'
      : masterLesson
        ? 'master'
        : 'teacher_prepared';

  const lessonGoals =
    effectiveDoc.blocks.find((b) => b.type === 'goals')?.goals?.filter(Boolean) || [];

  return {
    session: { ...sess, sessionNumber },
    sessionNumber,
    cohort,
    levelId: cohortLevelId,
    lessonCode: effectiveLessonCode,
    unitNumber: rawUnitNum,
    unitTitle: cleanedUnitTitle,
    title: cleanSingleTitle,
    displayTitle,
    skill: realSkill,
    lessonDoc: effectiveDoc,
    homeMaterialBlocks,
    classLesson,
    masterLesson,
    matchedPracticeQuiz,
    attachedPracticeQuizzes,
    moreUnitPracticeQuizzes,
    sourceMode,
    sessionStatus,
    doneKey,
    isMarkedDone,
    hasPracticeAttempt,
    practiceCompletedCount,
    practiceTotalQuestions,
    practiceBestScorePct,
    practiceSummaryBadge,
    isRecentlyUpdated,
    localTime,
    visibleNowBlocks,
    lockedLaterBlocks,
    availableChips,
    scheduledOpenMessage: lockedLaterBlocks[0]?.message || null,
    lessonGoals,
  };
}

/**
 * Resolves Today's (or auto-advanced Next) focus session AND the Upcoming session after it,
 * using the exact same shared getSessionLesson() function as Lessons & Schedule.
 * A Completed or ended session NEVER appears as Today.
 */
export function getHomeFocusAndUpcomingSessions(
  classId: string | undefined,
  ctx: SessionLessonResolverContext
): {
  allResolved: ResolvedSessionLesson[];
  todayOrNext: ResolvedSessionLesson | null;
  upcomingAfterFocus: ResolvedSessionLesson | null;
} {
  const activeSessions = [...ctx.sessions]
    .filter((s) => s.status !== 'Cancelled' && (!classId || s.classId === classId))
    .sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );

  const allResolved = activeSessions
    .map((s) => getSessionLesson(s.classId, s.id, ctx))
    .filter((r): r is ResolvedSessionLesson => Boolean(r));

  const todayItem =
    allResolved.find(
      (r) => r.sessionStatus === 'Live now' || r.sessionStatus === 'Today'
    ) || null;
  const upcomingItems = allResolved.filter((r) => r.sessionStatus === 'Upcoming');

  // Rule 7: If Today/Live now exists (and is not Completed / ended), focus = Today; otherwise automatically advance to first Upcoming!
  const todayOrNext = todayItem || upcomingItems[0] || null;

  const upcomingAfterFocus = todayOrNext
    ? upcomingItems.find((r) => r.session.id !== todayOrNext.session.id) || null
    : null;

  return {
    allResolved,
    todayOrNext,
    upcomingAfterFocus,
  };
}

export type ComputedScheduleStatus =
  | 'Live now'
  | 'Starting soon'
  | 'Today'
  | 'Upcoming'
  | 'Completed'
  | 'Attended'
  | 'Done'
  | 'Missed'
  | 'Not marked'
  | 'Cancelled';

export function formatShortLevelBadge(levelId?: string | null): string {
  const norm = normalizeLevelId(levelId || 'B1');
  if (norm === 'L1') return 'A1';
  if (norm === 'L2') return 'A2';
  if (norm === 'L3') return 'B1';
  if (norm === 'L4') return 'B1+';
  if (norm === 'L5') return 'B2';
  if (norm === 'L6') return 'C1';
  return (levelId || 'B1').toUpperCase();
}

/**
 * Computes real schedule status for a session (never returns "Scheduled" for a past date):
 * - Live now (during the session)
 * - Starting soon (within 1 hour before start)
 * - Today (later today in viewer's time zone)
 * - Upcoming (future date)
 * - Completed (teacher or owner explicitly marked session Completed)
 * - Missed (past and not teacher-confirmed completed in student/guardian view, or marked Missed)
 * - Not marked (past and not yet marked Completed/Missed/Cancelled by teacher/owner)
 * - Cancelled (cancelled session)
 */
export function computeScheduleSessionStatus(params: {
  session: ClassSession;
  mergedSessionIds?: string[];
  mode: 'owner' | 'teacher' | 'student' | 'guardian';
  targetStudentId?: string;
  completedLessonSet?: Set<string>;
  attendance?: AttendanceRecord[];
  viewerTimeZone: string;
  schoolTimeZone?: string;
  nowMs?: number;
}): {
  status: ComputedScheduleStatus;
  isPast: boolean;
  isToday: boolean;
  isLiveNow: boolean;
  isStartingSoon: boolean;
  canJoinNow: boolean;
  suggestMarkCompleted: boolean;
  startMs: number;
  endMs: number;
  localTime: FormattedSessionTime;
} {
  const {
    session,
    mergedSessionIds = [],
    mode,
    attendance = [],
    viewerTimeZone,
    schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
    nowMs = Date.now(),
  } = params;

  const { startMs, endMs } = getSessionTimeBoundsMs(session, schoolTimeZone);
  const localTime = formatSessionLocalTime({
    startAtUtc: session.startAtUtc,
    endAtUtc: session.endAtUtc,
    date: session.date,
    startTimeMmt: session.startTimeMmt,
    endTimeMmt: session.endTimeMmt,
    durationMinutes: Math.round((session.durationHours || 1.5) * 60),
    sourceTimeZone: session.createdInTimeZone || schoolTimeZone,
    targetTimeZone: viewerTimeZone,
    schoolTimeZone,
    contextLabel:
      normalizeTimeZone(viewerTimeZone) === normalizeTimeZone(schoolTimeZone) && mode === 'owner'
        ? 'Myanmar time'
        : 'your time',
  });

  const viewerTodayYmd = getStudentTodayYmd(viewerTimeZone);
  const isLocalToday = localTime.localDateYmd === viewerTodayYmd;
  const isLocalPast = localTime.localDateYmd < viewerTodayYmd;
  const isLiveNow =
    session.status !== 'Cancelled' &&
    Number.isFinite(startMs) &&
    Number.isFinite(endMs) &&
    nowMs >= startMs &&
    nowMs <= endMs;
  const sessionHasEnded = Number.isFinite(endMs) && nowMs > endMs;
  const isPast = !isLiveNow && (sessionHasEnded || isLocalPast);
  const isStartingSoon =
    !isPast &&
    !isLiveNow &&
    Number.isFinite(startMs) &&
    startMs > nowMs &&
    startMs - nowMs <= 60 * 60 * 1000;
  const canJoinNow =
    session.status !== 'Cancelled' &&
    Number.isFinite(startMs) &&
    Number.isFinite(endMs) &&
    nowMs >= startMs - 15 * 60 * 1000 &&
    nowMs <= endMs;

  if (session.status === 'Cancelled' || (session.status as string) === 'Archived') {
    return {
      status: 'Cancelled',
      isPast,
      isToday: isLocalToday,
      isLiveNow: false,
      isStartingSoon: false,
      canJoinNow: false,
      suggestMarkCompleted: false,
      startMs,
      endMs,
      localTime,
    };
  }

  const teacherConfirmedCompleted = isSessionTeacherConfirmedCompleted(
    session,
    schoolTimeZone,
    nowMs
  );
  const suggestMarkCompleted = shouldSuggestMarkSessionCompleted(
    session,
    attendance,
    schoolTimeZone,
    nowMs,
    mergedSessionIds
  );

  if (isLiveNow) {
    return {
      status: 'Live now',
      isPast: false,
      isToday: true,
      isLiveNow: true,
      isStartingSoon: false,
      canJoinNow,
      suggestMarkCompleted: false,
      startMs,
      endMs,
      localTime,
    };
  }

  if (!isPast) {
    if (teacherConfirmedCompleted && session.completedEarlyConfirmed) {
      return {
        status: 'Completed',
        isPast: false,
        isToday: isLocalToday,
        isLiveNow: false,
        isStartingSoon: false,
        canJoinNow,
        suggestMarkCompleted: false,
        startMs,
        endMs,
        localTime,
      };
    }
    return {
      status: isStartingSoon ? 'Starting soon' : isLocalToday ? 'Today' : 'Upcoming',
      isPast: false,
      isToday: isLocalToday,
      isLiveNow: false,
      isStartingSoon,
      canJoinNow,
      suggestMarkCompleted: false,
      startMs,
      endMs,
      localTime,
    };
  }

  // Past session — strictly teacher-confirmed completion only
  if (teacherConfirmedCompleted) {
    return {
      status: 'Completed',
      isPast: true,
      isToday: isLocalToday,
      isLiveNow: false,
      isStartingSoon: false,
      canJoinNow: false,
      suggestMarkCompleted: false,
      startMs,
      endMs,
      localTime,
    };
  }

  if (session.status === 'Missed') {
    return {
      status: 'Missed',
      isPast: true,
      isToday: isLocalToday,
      isLiveNow: false,
      isStartingSoon: false,
      canJoinNow: false,
      suggestMarkCompleted: false,
      startMs,
      endMs,
      localTime,
    };
  }

  if (mode === 'student' || mode === 'guardian') {
    return {
      status: 'Missed',
      isPast: true,
      isToday: isLocalToday,
      isLiveNow: false,
      isStartingSoon: false,
      canJoinNow: false,
      suggestMarkCompleted: false,
      startMs,
      endMs,
      localTime,
    };
  }

  // Teacher / Owner view for a past session that has not been explicitly marked Completed/Missed/Cancelled
  return {
    status: 'Not marked',
    isPast: true,
    isToday: isLocalToday,
    isLiveNow: false,
    isStartingSoon: false,
    canJoinNow: false,
    suggestMarkCompleted,
    startMs,
    endMs,
    localTime,
  };
}

export interface NormalizedScheduleSessionItem {
  session: ClassSession;
  classId: string;
  className: string;
  levelId: string;
  levelDisplay: string;
  sessionNumber: number;
  unitNumber: number;
  unitTitle: string;
  lessonCode: string;
  cleanLessonTitle: string;
  computedStatus: ComputedScheduleStatus;
  isPast: boolean;
  isToday: boolean;
  isLiveNow: boolean;
  isStartingSoon: boolean;
  canJoinNow: boolean;
  suggestMarkCompleted: boolean;
  startMs: number;
  endMs: number;
  localTime: FormattedSessionTime;
  localDateYmd: string;
  mergedSessionIds: string[];
  hadPlaceholderMerged: boolean;
  isOrphanOrTestClass: boolean;
  hasRawStaleScheduledStatus: boolean;
  studentTimeLabels: string[];
}

export interface NormalizedScheduleViewResult {
  items: NormalizedScheduleSessionItem[];
  cleanClasses: ClassCohort[];
  duplicateRawCount: number;
  placeholderRawCount: number;
  orphanRawCount: number;
  stalePastScheduledRawCount: number;
  totalCleanupIssueCount: number;
}

/**
 * Builds the unified, deduplicated schedule view for Student, Guardian, Teacher, and Owner portals.
 * - One card per real session (merges duplicates and hides "Session 1" placeholders when another session exists at the same time).
 * - Hides cancelled, deleted, test, and demo sessions from students, and hides classes the student does not belong to.
 * - Resolves Empower lesson order, session numbers, single clean lesson title, and computed status.
 */
export function buildNormalizedScheduleView(params: {
  mode: 'owner' | 'teacher' | 'student' | 'guardian';
  sessions: ClassSession[];
  classes: ClassCohort[];
  publishedStudioLessons?: ContentLessonDoc[];
  attendance?: AttendanceRecord[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
  completedLessonSet?: Set<string>;
  targetStudentId?: string;
  students?: Array<{ uid: string; timeZone?: string }>;
  viewerTimeZone: string;
  schoolTimeZone?: string;
  includeCancelledForStaff?: boolean;
  nowMs?: number;
}): NormalizedScheduleViewResult {
  const {
    mode,
    sessions,
    classes,
    publishedStudioLessons = [],
    attendance = [],
    lessonItems = [],
    classLessons = [],
    completedLessonSet,
    targetStudentId,
    students = [],
    viewerTimeZone,
    schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
    includeCancelledForStaff = false,
    nowMs = Date.now(),
  } = params;

  const isStudentOrGuardian = mode === 'student' || mode === 'guardian';

  // 1. Clean classes list (deduplicate cohorts with the exact same normalized name & level, filter out test/orphan classes for students)
  const cohortById = new Map<string, ClassCohort>(classes.map((c) => [c.id, c]));
  const primaryCohortByNormName = new Map<string, ClassCohort>();
  const cleanClasses: ClassCohort[] = [];

  for (const c of classes) {
    const isTestOrOrphan = isOrphanOrTestClass(c.id, c.name, c);
    if (isStudentOrGuardian && isTestOrOrphan) continue;
    const key = normalizeClassNameKey(c.name);
    if (!key) continue;
    const existing = primaryCohortByNormName.get(key);
    if (!existing) {
      primaryCohortByNormName.set(key, c);
      cleanClasses.push(c);
    } else if (existing.status === 'Archived' && c.status === 'Active') {
      primaryCohortByNormName.set(key, c);
      const idx = cleanClasses.findIndex((item) => item.id === existing.id);
      if (idx >= 0) cleanClasses[idx] = c;
    }
  }

  const activeClassIdSet = new Set(cleanClasses.map((c) => c.id));

  // Count raw schedule cleanup issues across raw active sessions
  let placeholderRawCount = 0;
  let orphanRawCount = 0;
  let stalePastScheduledRawCount = 0;

  const rawActiveSessions = sessions.filter(
    (s) => s.status !== 'Cancelled' && (s.status as string) !== 'Archived'
  );

  for (const rs of rawActiveSessions) {
    const directCohort = cohortById.get(rs.classId);
    const nameCohort =
      directCohort || primaryCohortByNormName.get(normalizeClassNameKey(rs.className));
    const orphan = isOrphanOrTestClass(rs.classId, rs.className, nameCohort);
    if (orphan) {
      orphanRawCount += 1;
    } else if (isPlaceholderSession(rs)) {
      placeholderRawCount += 1;
    }
    const { endMs } = getSessionTimeBoundsMs(rs, schoolTimeZone);
    if (Number.isFinite(endMs) && endMs < nowMs && rs.status === 'Scheduled') {
      stalePastScheduledRawCount += 1;
    }
  }

  // Group sessions by canonical class (or orphan class name for Owner/Teacher)
  const byGroupKey = new Map<
    string,
    { cohort: ClassCohort | null; isOrphan: boolean; list: ClassSession[] }
  >();

  for (const rawSess of sessions) {
    const isCancelled =
      rawSess.status === 'Cancelled' || (rawSess.status as string) === 'Archived';
    if (isCancelled && (isStudentOrGuardian || !includeCancelledForStaff)) {
      continue;
    }

    const directCohort = cohortById.get(rawSess.classId);
    const nameMatchedCohort =
      directCohort || primaryCohortByNormName.get(normalizeClassNameKey(rawSess.className));
    const orphan = isOrphanOrTestClass(
      nameMatchedCohort?.id || rawSess.classId,
      rawSess.className,
      nameMatchedCohort
    );

    if (isStudentOrGuardian) {
      if (!nameMatchedCohort || orphan) continue;
      const extractedCode =
        rawSess.lessonCode || extractCanonicalLessonCode(rawSess.topic || rawSess.lessonTitle);
      if (extractedCode) {
        const inferredCodeLvl = inferLevelFromLessonCode(extractedCode, nameMatchedCohort.levelId);
        if (inferredCodeLvl && !isSameLevel(inferredCodeLvl, nameMatchedCohort.levelId)) {
          continue;
        }
      }
    }

    const canonicalClassId = nameMatchedCohort?.id || rawSess.classId || `orphan_${normalizeClassNameKey(rawSess.className)}`;
    const groupKey = nameMatchedCohort
      ? nameMatchedCohort.id
      : `orphan::${normalizeClassNameKey(rawSess.className || rawSess.classId)}`;

    const normalizedSess: ClassSession = nameMatchedCohort
      ? {
          ...rawSess,
          classId: nameMatchedCohort.id,
          className: nameMatchedCohort.name,
          levelId: nameMatchedCohort.levelId,
        }
      : {
          ...rawSess,
          classId: canonicalClassId,
        };

    const existingGroup = byGroupKey.get(groupKey);
    if (existingGroup) {
      existingGroup.list.push(normalizedSess);
    } else {
      byGroupKey.set(groupKey, {
        cohort: nameMatchedCohort || null,
        isOrphan: orphan,
        list: [normalizedSess],
      });
    }
  }

  // Ensure every active class in cleanClasses has a group so classes with 0 Firestore sessions still synthesize Empower sessions
  for (const c of cleanClasses) {
    if (c.status === 'Archived') continue;
    if (!byGroupKey.has(c.id)) {
      byGroupKey.set(c.id, {
        cohort: c,
        isOrphan: false,
        list: [],
      });
    }
  }

  let duplicateRawCount = 0;
  const items: NormalizedScheduleSessionItem[] = [];
  const normViewerTz = normalizeTimeZone(viewerTimeZone);
  const normSchoolTz = normalizeTimeZone(schoolTimeZone);

  for (const [, group] of byGroupKey.entries()) {
    const { cohort, isOrphan, list } = group;
    const rawNonCancelled = list.filter(
      (s) => s.status !== 'Cancelled' && (s.status as string) !== 'Archived'
    );
    const effectiveStartDate = getEffectiveClassStartDate(
      cohort,
      rawNonCancelled,
      attendance,
      schoolTimeZone,
      nowMs
    );
    for (const s of rawNonCancelled) {
      if (isPreStartUnheldSession(s, effectiveStartDate, attendance, schoolTimeZone, nowMs)) {
        stalePastScheduledRawCount += 1;
      }
    }
    const activeInGroup = rawNonCancelled.filter(
      (s) => !isPreStartUnheldSession(s, effectiveStartDate, attendance, schoolTimeZone, nowMs)
    );
    const cancelledInGroup = list.filter((s) => s.status === 'Cancelled');

    const { keptSessions, duplicateGroups } = deduplicateClassSessions({
      sessions: activeInGroup,
      attendance,
      lessonItems,
      classLessons,
      activeClassIds: activeClassIdSet,
    });

    const dupGroupByKeptId = new Map<string, DuplicateSessionMergeGroup>();
    for (const dg of duplicateGroups) {
      duplicateRawCount += dg.mergedSessions.length;
      dupGroupByKeptId.set(dg.keptSession.id, dg);
    }

    // Filter out redundant standalone "Session 1" placeholder if the class already has a 1A session and 0 attendance on the placeholder
    const hasRealLesson1A = keptSessions.some((s) =>
      /-1A$/i.test((s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle)).trim())
    );
    const attSessionIds = new Set(attendance.map((a) => a.sessionId));
    const filteredKept = keptSessions.filter((s) => {
      if (!isPlaceholderSession(s)) return true;
      if (attSessionIds.has(s.id) || s.attendanceConfirmed || (s.lessonNotes && s.lessonNotes.trim())) {
        return true;
      }
      if (
        hasRealLesson1A &&
        /^(?:[a-z0-9+]+\s+)?(?:live\s+)?session\s*#?1$/i.test((s.topic || s.lessonTitle || '').trim())
      ) {
        return false;
      }
      return true;
    });

    let sortedActive = [...filteredKept].sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );

    const effectiveLevelId = cohort?.levelId || sortedActive[0]?.levelId || 'B1';
    const isEmpowerOrderMode =
      Boolean(cohort) &&
      cohort!.lessonPlanMode !== 'flexible' &&
      cohort!.lessonPlanMode !== 'no_lesson_link';

    const includeOptional = cohort?.includeOptionalLessons ?? true;
    const selectedSet =
      cohort?.selectedLessonCodes && cohort.selectedLessonCodes.length > 0
        ? new Set(cohort.selectedLessonCodes.map((c) => c.toUpperCase()))
        : null;

    const structureItems = getStructureItemsForLevel(effectiveLevelId, publishedStudioLessons)
      .filter((item) => {
        if (selectedSet) return selectedSet.has(item.lessonCode.toUpperCase());
        if (!includeOptional && !item.countsAsClassDay) return false;
        return true;
      })
      .sort((a, b) =>
        compareEmpowerLessonCodes(
          a.lessonCode,
          b.lessonCode,
          a.unitNumber,
          b.unitNumber,
          a.order,
          b.order
        )
      );

    if (sortedActive.length === 0 && isEmpowerOrderMode && cohort && structureItems.length > 0) {
      sortedActive = synthesizeEmpowerSessionsForCohort({
        cohort,
        effectiveStartDate,
        structureItems,
      });
    }

    const manuallyAssignedLessonCodes = new Set(
      sortedActive
        .filter(
          (s) =>
            s.manuallyAssigned &&
            (!s.sessionKind || s.sessionKind === 'lesson') &&
            Boolean(s.lessonCode)
        )
        .map((s) => s.lessonCode!.trim().toUpperCase())
    );
    const usedEmpowerCodes = new Set<string>();
    let empowerCursor = 0;
    const allToRender = [...sortedActive, ...cancelledInGroup];

    allToRender.forEach((sess, idx) => {
      const isCancelledSess = sess.status === 'Cancelled';
      const sessionNumber = isCancelledSess ? sess.sessionNumber || idx + 1 : idx + 1;
      const dupGroup = dupGroupByKeptId.get(sess.id);
      const mergedSessionIds = dupGroup ? dupGroup.mergedSessions.map((m) => m.id) : [];
      const hadPlaceholderMerged = Boolean(dupGroup?.hadPlaceholderMerged);

      let resolvedCode =
        sess.lessonCode || extractCanonicalLessonCode(sess.topic || sess.lessonTitle);
      let resolvedUnitNum = sess.unitNumber || 1;
      let resolvedTitle = sess.lessonTitle || sess.topic || '';

      const isManualOrCustom =
        sess.manuallyAssigned || (sess.sessionKind && sess.sessionKind !== 'lesson');

      if (!isCancelledSess && isEmpowerOrderMode && isManualOrCustom) {
        if (resolvedCode && (!sess.sessionKind || sess.sessionKind === 'lesson')) {
          usedEmpowerCodes.add(resolvedCode.trim().toUpperCase());
          while (
            empowerCursor < structureItems.length &&
            usedEmpowerCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase())
          ) {
            empowerCursor += 1;
          }
        }
      }

      if (!isCancelledSess && isEmpowerOrderMode && !isManualOrCustom) {
        while (
          empowerCursor < structureItems.length &&
          (usedEmpowerCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase()) ||
            manuallyAssignedLessonCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase()))
        ) {
          empowerCursor += 1;
        }
        const targetStruct = structureItems[empowerCursor];
        const consumedLesson = didPastSessionConsumeLesson(
          sess,
          cohort,
          idx,
          attendance,
          schoolTimeZone,
          nowMs
        );
        if (consumedLesson) {
          if (targetStruct) {
            usedEmpowerCodes.add(targetStruct.lessonCode.toUpperCase());
          }
          empowerCursor += 1;
        }
        if (targetStruct) {
          resolvedCode = targetStruct.lessonCode;
          resolvedUnitNum = targetStruct.unitNumber;
          resolvedTitle = formatCleanLessonTitle(
            targetStruct.lessonName,
            targetStruct.lessonCode,
            targetStruct.shortLessonCode
          );
        } else if (resolvedCode) {
          resolvedTitle = formatCleanLessonTitle(resolvedTitle, resolvedCode);
        }
      } else if (resolvedCode) {
        const structItem = getStructureItemByLessonCode(resolvedCode, publishedStudioLessons);
        if (structItem) {
          resolvedUnitNum = structItem.unitNumber;
          resolvedTitle = formatCleanLessonTitle(
            structItem.lessonName,
            structItem.lessonCode,
            structItem.shortLessonCode
          );
        } else {
          resolvedTitle = formatCleanLessonTitle(resolvedTitle, resolvedCode);
        }
      } else {
        resolvedTitle = formatCleanLessonTitle(resolvedTitle);
      }

      const unitTitle = getCanonicalEmpowerUnitTitle(
        effectiveLevelId,
        resolvedUnitNum,
        resolvedCode
      );

      const statusRes = computeScheduleSessionStatus({
        session: sess,
        mergedSessionIds,
        mode,
        targetStudentId,
        completedLessonSet,
        attendance,
        viewerTimeZone,
        schoolTimeZone,
        nowMs,
      });

      // Only collect student local times for Teacher/Owner when student's timeZone differs from BOTH viewerTimeZone AND schoolTimeZone
      const studentTimeLabels: string[] = [];
      if ((mode === 'teacher' || mode === 'owner') && students.length > 0) {
        const seenTz = new Set<string>();
        for (const sid of sess.studentIds || cohort?.studentIds || []) {
          const stu = students.find((u) => u.uid === sid);
          if (!stu?.timeZone) continue;
          const stz = normalizeTimeZone(stu.timeZone);
          if (stz === normViewerTz || stz === normSchoolTz) continue;
          if (seenTz.has(stz)) continue;
          seenTz.add(stz);
          const sf = formatSessionLocalTime({
            startAtUtc: statusRes.localTime.startAtUtc,
            endAtUtc: statusRes.localTime.endAtUtc,
            targetTimeZone: stz,
            schoolTimeZone,
          });
          studentTimeLabels.push(`${sf.localTimeShort} ${sf.cityLabel}`);
        }
      }

      const enrichedSession: ClassSession = {
        ...sess,
        className: cohort?.name || sess.className,
        levelId: effectiveLevelId,
        sessionNumber,
        unitNumber: resolvedUnitNum,
        lessonCode: resolvedCode || undefined,
        lessonTitle: resolvedTitle,
        topic: resolvedTitle,
      };

      items.push({
        session: enrichedSession,
        classId: enrichedSession.classId,
        className: enrichedSession.className,
        levelId: effectiveLevelId,
        levelDisplay: formatShortLevelBadge(effectiveLevelId),
        sessionNumber,
        unitNumber: resolvedUnitNum,
        unitTitle,
        lessonCode: resolvedCode,
        cleanLessonTitle: resolvedTitle || `Session #${sessionNumber}`,
        computedStatus: statusRes.status,
        isPast: statusRes.isPast,
        isToday: statusRes.isToday,
        isLiveNow: statusRes.isLiveNow,
        isStartingSoon: statusRes.isStartingSoon,
        canJoinNow: statusRes.canJoinNow,
        suggestMarkCompleted: statusRes.suggestMarkCompleted,
        startMs: statusRes.startMs,
        endMs: statusRes.endMs,
        localTime: statusRes.localTime,
        localDateYmd: statusRes.localTime.localDateYmd,
        mergedSessionIds,
        hadPlaceholderMerged,
        isOrphanOrTestClass: isOrphan,
        hasRawStaleScheduledStatus: statusRes.isPast && sess.status === 'Scheduled',
        studentTimeLabels,
      });
    });
  }

  items.sort((a, b) => a.startMs - b.startMs);

  const totalCleanupIssueCount =
    duplicateRawCount + placeholderRawCount + orphanRawCount + stalePastScheduledRawCount;

  return {
    items,
    cleanClasses,
    duplicateRawCount,
    placeholderRawCount,
    orphanRawCount,
    stalePastScheduledRawCount,
    totalCleanupIssueCount,
  };
}

