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
  formatCleanLessonTitle,
  getCanonicalEmpowerUnitTitle,
  getStructureItemByLessonCode,
  getStructureItemsForLevel,
  inferLevelFromLessonCode,
  isStaleCrossLevelUnitTitle,
} from './levelTemplateEngine';
import { isSameLevel, normalizeLevelId } from './quizEngine';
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

export interface DuplicateSessionMergeGroup {
  classId: string;
  date: string;
  startTimeMmt: string;
  lessonCode: string;
  keptSession: ClassSession;
  mergedSessions: ClassSession[];
  reasonKept: string;
}

/**
 * Finds and merges duplicate sessions within a class:
 * - A duplicate = two sessions of the same class with the same (date + startTimeMmt),
 *   OR the same (date + lessonCode).
 * - Keeps the session that has attendance, notes, materials, or Zoom link, and merges
 *   all non-empty fields + student/teacher/guardian arrays onto the kept session.
 */
export function deduplicateClassSessions(params: {
  sessions: ClassSession[];
  attendance?: AttendanceRecord[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
}): {
  keptSessions: ClassSession[];
  duplicateGroups: DuplicateSessionMergeGroup[];
  aliasSessionIdMap: Record<string, string>;
} {
  const { sessions, attendance = [], lessonItems = [], classLessons = [] } = params;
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
    if (s.lessonCode && s.lessonCode.trim()) {
      score += 50;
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

    return {
      ...secondary,
      ...primary,
      id: primary.id,
      studentIds: mergedStudents,
      teacherIds: mergedTeachers,
      guardianIds: mergedGuardians,
      meetingUrl: primary.meetingUrl || secondary.meetingUrl,
      lessonNotes: mergedNotes,
      lessonCode: primary.lessonCode || secondary.lessonCode,
      lessonTitle: primary.lessonTitle || secondary.lessonTitle,
      unitNumber: primary.unitNumber ?? secondary.unitNumber,
      practiceSetId: primary.practiceSetId || secondary.practiceSetId,
      studioLessonId: primary.studioLessonId || secondary.studioLessonId,
      attendanceConfirmed: Boolean(primary.attendanceConfirmed || secondary.attendanceConfirmed),
      manuallyAssigned: Boolean(primary.manuallyAssigned || secondary.manuallyAssigned),
    };
  };

  // Group sessions that share (classId + date + normalized startTimeMmt) OR (classId + date + lessonCode)
  const sortedInput = [...sessions].sort((a, b) =>
    `${a.date} ${a.startTimeMmt} ${a.id}`.localeCompare(`${b.date} ${b.startTimeMmt} ${b.id}`)
  );

  const buckets: ClassSession[][] = [];
  for (const s of sortedInput) {
    const normTime = (s.startTimeMmt || '19:00').trim();
    const normCode = (s.lessonCode || '').trim().toUpperCase();
    const matchingBucket = buckets.find((bucket) =>
      bucket.some((existing) => {
        if (existing.classId !== s.classId || existing.date !== s.date) return false;
        const exTime = (existing.startTimeMmt || '19:00').trim();
        const exCode = (existing.lessonCode || '').trim().toUpperCase();
        if (exTime === normTime) return true;
        if (normCode && exCode && normCode === exCode) return true;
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
    });
  }

  return { keptSessions, duplicateGroups, aliasSessionIdMap };
}

/**
 * Normalizes sessions per class for Student Portal (Home, Lessons, Schedule, Practice):
 * - Strictly filters out any cross-level lesson codes.
 * - Deduplicates sessions with the same (classId, date, startTimeMmt) or same (classId, date, lessonCode).
 * - Sorts chronologically and assigns sessionNumber 1..N.
 * - Honors manual teacher overrides (sess.manuallyAssigned === true or non-lesson kinds) immediately!
 * - For Empower-ordered classes whose non-manual sessions are out-of-order, duplicated, or missing codes,
 *   aligns them strictly to canonical Empower order (1A, 1B, 1C, 1D, 2A...).
 */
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
  if (sessions.length === 0) return [];

  const cohortById = new Map<string, ClassCohort>(classes.map((c) => [c.id, c]));
  const byClass = new Map<string, ClassSession[]>();
  const unassignedSessions: ClassSession[] = [];

  for (const s of sessions) {
    const cohort = cohortById.get(s.classId);
    if (cohort && s.lessonCode) {
      const inferredCodeLvl = inferLevelFromLessonCode(s.lessonCode, cohort.levelId);
      if (inferredCodeLvl && !isSameLevel(inferredCodeLvl, cohort.levelId)) {
        continue;
      }
    }
    if (!s.classId) {
      unassignedSessions.push(s);
      continue;
    }
    const list = byClass.get(s.classId) || [];
    list.push(s);
    byClass.set(s.classId, list);
  }

  const result: ClassSession[] = [...unassignedSessions];

  for (const [cid, classSessList] of byClass.entries()) {
    const cohort = cohortById.get(cid);
    const rawActive = classSessList.filter((s) => s.status !== 'Cancelled');
    const { keptSessions } = deduplicateClassSessions({
      sessions: rawActive,
      attendance,
      lessonItems,
      classLessons,
    });
    const activeList = keptSessions.sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );
    const cancelledList = classSessList.filter((s) => s.status === 'Cancelled');

    const isEmpowerOrderMode =
      Boolean(cohort) &&
      cohort!.lessonPlanMode !== 'flexible' &&
      cohort!.lessonPlanMode !== 'no_lesson_link';

    if (!isEmpowerOrderMode || !cohort) {
      result.push(
        ...activeList.map((s, idx) => {
          const cleanTitle = s.lessonCode
            ? formatCleanLessonTitle(s.lessonTitle || s.topic, s.lessonCode)
            : s.lessonTitle || s.topic;
          return {
            ...s,
            sessionNumber: idx + 1,
            ...(cleanTitle ? { lessonTitle: cleanTitle, topic: cleanTitle } : {}),
          };
        }),
        ...cancelledList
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

    // Check whether non-manual sessions are missing lessonCodes, duplicated, or out of Empower order
    const nonManualSessions = activeList.filter(
      (s) =>
        !s.manuallyAssigned &&
        (!s.sessionKind || s.sessionKind === 'lesson')
    );

    let needsEmpowerOrderFix = false;
    for (let i = 0; i < nonManualSessions.length; i++) {
      const curr = nonManualSessions[i];
      if (!curr.lessonCode) {
        needsEmpowerOrderFix = true;
        break;
      }
      const expectedStruct = structureItems[i];
      if (
        expectedStruct &&
        curr.lessonCode.trim().toUpperCase() !== expectedStruct.lessonCode.trim().toUpperCase()
      ) {
        needsEmpowerOrderFix = true;
        break;
      }
      if (i > 0) {
        const prev = nonManualSessions[i - 1];
        if (
          prev.lessonCode &&
          compareEmpowerLessonCodes(
            prev.lessonCode,
            curr.lessonCode,
            prev.unitNumber,
            curr.unitNumber
          ) >= 0
        ) {
          needsEmpowerOrderFix = true;
          break;
        }
      }
    }

    const existingLessonPayloads = nonManualSessions
      .filter((s) => Boolean(s.lessonCode))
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

    let empowerCursor = 0;
    const normalizedActive = activeList.map((sess, idx) => {
      const sessionNumber = idx + 1;

      // Always honor manual teacher overrides or review/custom topics immediately!
      if (
        sess.manuallyAssigned ||
        (sess.sessionKind && sess.sessionKind !== 'lesson')
      ) {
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
        };
      }

      // If non-manual sessions are already in valid ascending Empower order, preserve each session's exact assigned lesson!
      if (!needsEmpowerOrderFix && sess.lessonCode) {
        const structItem = getStructureItemByLessonCode(sess.lessonCode, publishedStudioLessons);
        const unitNum = structItem?.unitNumber || sess.unitNumber || 1;
        const cleanTitle = structItem
          ? formatCleanLessonTitle(
              structItem.lessonName,
              structItem.lessonCode,
              structItem.shortLessonCode
            )
          : formatCleanLessonTitle(sess.lessonTitle || sess.topic, sess.lessonCode);
        return {
          ...sess,
          sessionNumber,
          levelId: cohort.levelId,
          lessonLevelId: cohort.levelId,
          unitNumber: unitNum,
          lessonTitle: cleanTitle || sess.lessonTitle,
          topic: cleanTitle || sess.topic,
          practiceSetId: sess.practiceSetId || structItem?.practiceSetId || `${sess.lessonCode}-PRAC`,
          studioLessonId: sess.studioLessonId || sess.lessonCode,
        };
      }

      // Otherwise align to canonical Empower order (Unit 1: 1A, 1B, 1C, 1D -> Unit 2: 2A...)
      const structItem = structureItems[empowerCursor];
      const fallbackPayload = existingLessonPayloads[empowerCursor];
      empowerCursor += 1;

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
        };
      }

      return {
        ...sess,
        sessionNumber,
        levelId: cohort.levelId,
        lessonLevelId: cohort.levelId,
      };
    });

    result.push(...normalizedActive, ...cancelledList);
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
  sessionStatus: 'Today' | 'Done' | 'Missed' | 'Upcoming';
  doneKey: string;
  isMarkedDone: boolean;
  hasPracticeAttempt: boolean;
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
    completedLessonSet,
    attendance,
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

  // 1. Match Class Copy (classLessons) STRICTLY by lessonCode FIRST when session has a lessonCode!
  //    NEVER match a stale classLesson from a different lessonCode just because cl.sessionId === sess.id!
  const classLesson =
    (sessCodeUpper
      ? classLessonsDocs.find(
          (cl) =>
            cl.classId === sess.classId &&
            isSameLevel(
              inferLevelFromLessonCode(cl.lessonCode, cl.levelId || cohortLevelId),
              cohortLevelId
            ) &&
            (cl.lessonCode || '').trim().toUpperCase() === sessCodeUpper
        )
      : classLessonsDocs.find(
          (cl) =>
            cl.classId === sess.classId &&
            isSameLevel(cl.levelId || cohortLevelId, cohortLevelId) &&
            cl.sessionId === sess.id &&
            !cl.lessonCode
        )) || null;

  // 2. Match Master Lesson (contentTree) strictly by lessonCode or studioLessonId in same level
  const masterLesson =
    (sessCodeUpper
      ? publishedStudioLessons.find(
          (l) =>
            isSameLevel(l.levelId, cohortLevelId) &&
            ((l.lessonCode || '').trim().toUpperCase() === sessCodeUpper ||
              l.id === sanitizeId(`studio_${sess.lessonCode}`))
        )
      : undefined) ||
    (sess.studioLessonId
      ? publishedStudioLessons.find(
          (l) => isSameLevel(l.levelId, cohortLevelId) && l.id === sess.studioLessonId
        )
      : undefined) ||
    null;

  // 3. Match lessonItems STRICTLY for THIS session / lessonCode — NEVER dump the entire unit!
  const matchingItems = lessonItems.filter((li) => {
    if (li.published === false) return false;
    if (li.levelId && !isSameLevel(li.levelId, cohortLevelId)) return false;
    if (
      li.lessonCode &&
      !isSameLevel(inferLevelFromLessonCode(li.lessonCode, cohortLevelId), cohortLevelId)
    ) {
      return false;
    }
    if (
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

    if (sessCodeUpper) {
      // If item has a lessonCode, it MUST match this session's exact lessonCode
      if (liCodeUpper) return liCodeUpper === sessCodeUpper;
      // Otherwise only match if teacher explicitly attached it to this exact sessionId
      return Boolean(li.sessionId && li.sessionId === sess.id);
    }

    if (li.sessionId && li.sessionId === sess.id) return true;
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

  const useCustom =
    Boolean(classLesson) &&
    (classLesson?.isCustomised ||
      cohort?.lessonMode === 'customised_per_class' ||
      cohort?.lessonMode === 'teacher_prepared_only');

  const rawPrimaryBlocks: LessonBlock[] =
    useCustom && classLesson
      ? [...(classLesson.blocks || [])]
      : masterLesson && masterLesson.blocks.length > 0
        ? [...masterLesson.blocks]
        : classLesson && classLesson.blocks.length > 0
          ? [...classLesson.blocks]
          : [];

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
      synthesizedBlocks.push({
        id: `blk_li_qz_${li.id}_${idx}`,
        type: 'quiz',
        title: canonicalQuiz?.title || li.title,
        quizId: canonicalQuiz?.id || liQuizId,
        url: li.url || undefined,
        visibilityWindow: visWindow,
        assignTo: 'all_students',
        sourceItemId: li.id,
      });
    }
  });

  if (matchedPracticeQuiz) {
    synthesizedBlocks.push({
      id: `blk_prac_${sess.id}`,
      type: 'quiz',
      title: matchedPracticeQuiz.title,
      quizId: matchedPracticeQuiz.id,
      text: `Complete the ${matchedPracticeQuiz.questions.length}-question interactive practice set for this lesson.`,
      visibilityWindow:
        sess.practiceReleaseMode === 'hidden'
          ? 'hidden'
          : sess.practiceReleaseMode === 'follow_session_date' ||
              sess.practiceReleaseMode === 'follow_schedule'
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
  const { endMs } = getSessionTimeBoundsMs(sess, schoolTimeZone);

  const doneKey = buildStudentSessionDoneKey(sess.classId, sess.id);
  const attRec = attendance.find(
    (a) => a.sessionId === sess.id && a.studentId === targetStudentId
  );
  const matchedQuizIdSet = new Set<string>(
    attachedPracticeQuizzes.flatMap((q) => {
      const ids = [q.id];
      for (const [aliasId, canonId] of Object.entries(aliasMap)) {
        if (canonId === q.id) ids.push(aliasId);
      }
      return ids;
    })
  );
  const hasPracticeAttempt =
    matchedQuizIdSet.size > 0 &&
    quizAttempts.some((a) => a.studentId === targetStudentId && matchedQuizIdSet.has(a.quizId));

  const sessionHasEnded = Number.isFinite(endMs) && nowMs > endMs;
  const isLocalToday = localTime.localDateYmd === studentTodayYmd;
  const isLocalPast = localTime.localDateYmd < studentTodayYmd;
  const isFutureSession = localTime.localDateYmd > studentTodayYmd && !sessionHasEnded;

  const studentAttendedThisSession =
    Boolean(attRec) && (attRec!.status === 'Present' || attRec!.status === 'Late');
  const studentMarkedThisSessionDone =
    completedLessonSet.has(doneKey) || completedLessonSet.has(sess.id);

  // Rule: A session shows Done ONLY when this student marked THIS session done or attended it
  // (never because another session with the same lessonCode is done, and NEVER for a future date).
  const isMarkedDone =
    !isFutureSession &&
    (studentMarkedThisSessionDone ||
      studentAttendedThisSession ||
      ((isLocalPast || sessionHasEnded) && (sess.status === 'Completed' || hasPracticeAttempt)));

  let sessionStatus: 'Today' | 'Done' | 'Missed' | 'Upcoming';
  if (isFutureSession) {
    sessionStatus = 'Upcoming';
  } else if (isMarkedDone) {
    sessionStatus = 'Done';
  } else if (isLocalPast || sessionHasEnded) {
    sessionStatus = attRec?.status === 'Absent' ? 'Missed' : 'Done';
  } else if (isLocalToday) {
    sessionStatus = 'Today';
  } else {
    sessionStatus = 'Upcoming';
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

  const homeMaterialBlocks = visibleNowBlocks.filter((b) =>
    [
      'slides',
      'video',
      'audio',
      'file',
      'pdf',
      'practice_website',
      'practice_embed',
      'quiz',
      'quiz_embed',
      'assignment',
      'vocabulary',
      'grammar',
      'pronunciation',
    ].includes(b.type)
  );

  const availableChips: string[] = [];
  if (
    visibleNowBlocks.some((b) => b.type === 'slides') ||
    effectiveDoc.blocks.some(
      (b) => b.type === 'slides' && (!b.visibilityWindow || b.visibilityWindow === 'always')
    )
  ) {
    availableChips.push('Slides');
  }
  if (visibleNowBlocks.some((b) => b.type === 'video')) availableChips.push('Video');
  if (visibleNowBlocks.some((b) => b.type === 'audio')) availableChips.push('Audio');
  if (visibleNowBlocks.some((b) => b.type === 'file')) availableChips.push('Worksheet');
  if (visibleNowBlocks.some((b) => b.type === 'vocabulary')) availableChips.push('Vocabulary');
  if (
    matchedPracticeQuiz ||
    visibleNowBlocks.some((b) => b.type === 'quiz' || b.type === 'practice_website')
  ) {
    availableChips.push('Practice');
  }
  if (visibleNowBlocks.some((b) => b.type === 'assignment')) {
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
 * A Done or ended session NEVER appears as Today.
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

  const todayItem = allResolved.find((r) => r.sessionStatus === 'Today') || null;
  const upcomingItems = allResolved.filter((r) => r.sessionStatus === 'Upcoming');

  // Rule 7: If Today exists (and is not Done / ended), focus = Today; otherwise automatically advance to first Upcoming!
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
