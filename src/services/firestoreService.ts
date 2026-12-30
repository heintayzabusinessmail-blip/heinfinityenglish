import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  DocumentData,
  QueryDocumentSnapshot,
  Timestamp,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  auth,
  db,
  storage,
  handleFirestoreError,
  isFirestoreQuotaError,
  OperationType,
  registerFirestoreErrorReporter,
} from '../firebase/config';
import {
  estimatePayloadWriteUnits,
  getDocsWithCacheFallback,
  isQuotaPaused,
  recordSessionWriteUnits,
  registerStudentSaveErrorReporter,
} from '../utils/firestoreQuotaGuard';
import {
  computeEndDateForDurationMonths,
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  getSessionAttendanceWindowState,
  normalizeTimeZone,
  normalizeUtcIsoString,
} from '../utils/worldTime';
import {
  getBlockedFirestoreFileMessage,
  isBlockedFirestoreMediaFile,
  MAX_INLINE_IMAGE_BYTES,
  MAX_VOICE_RECORDING_BYTES,
  uploadFileToFirestoreChunks,
} from '../utils/firestoreAssetStorage';
import {
  buildStudentSessionDoneKey,
  deduplicateClassSessions,
  deduplicatePracticeQuizzes,
  didPastSessionConsumeLesson,
  DuplicateSessionMergeGroup,
  extractCanonicalLessonCode,
  formatFullCanonicalLevelLabel,
  getEffectiveClassStartDate,
  getSessionTimeBoundsMs,
  isOrphanOrTestClass,
  isPlaceholderSession,
  isPreStartUnheldSession,
  isSessionTeacherConfirmedCompleted,
  normalizeClassNameKey,
  wasSessionActuallyHeldOrCompleted,
} from '../utils/sessionLessonResolver';
import {
  Announcement,
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  AuditLogEntry,
  Certificate,
  ClassCohort,
  ClassDurationPreset,
  ClassPriceBillingMode,
  ClassSession,
  CommentBankItem,
  Coupon,
  Course,
  DeletionRequest,
  DirectMessage,
  Enrollment,
  EnrollmentStatus,
  ExpenseRecord,
  FinanceSettings,
  GeneralSettings,
  Grade,
  HomeworkAssignment,
  HomeworkSubmissionMethod,
  Invoice,
  InvoiceStatus,
  JoinCode,
  Lead,
  LessonBlock,
  LessonItem,
  LessonPlanMode,
  Level,
  MessageTemplate,
  MyanmarHoliday,
  PaymentProof,
  PayrollRecord,
  PracticeUnitMessage,
  PricePlan,
  PublicSiteConfig,
  QuestionBankItem,
  Quiz,
  QuizAttempt,
  RefundRecord,
  ReportCard,
  RescheduleRequest,
  RescheduleStatus,
  ReusableRubric,
  RoleInvite,
  RubricConfig,
  SecuritySettings,
  SessionKind,
  SessionStatusHistoryEntry,
  StoreCredit,
  StudentMasteryDoc,
  Submission,
  TranslationsSettings,
  TrashItem,
  TrialSlot,
  Unit,
  UnitProgress,
  UserProfile,
  UserRole,
  VersionedEntityType,
  VersionSnapshot,
  ContentLessonDoc,
  LessonTemplateDoc,
  StudioAssessment,
  TestBlueprintDoc,
  ImportJobDoc,
  ContentApprovalDoc,
  WaitlistEntry,
  GuidesSettingsDoc,
  StudentActivityEvent,
  StudentActivityEventType,
  StudentPresenceDoc,
  StudentPresenceStatus,
  TeacherAlertSettings,
  UserGuideProgress,
  ClassLessonDoc,
  LessonTeacherNoteDoc,
  WebsiteCourse,
  WebsiteCourseCurrency,
  WebsiteCourseCtaTargetType,
  WebsiteCourseFormat,
  WebsiteCourseLevelLabel,
  WebsiteCourseStatus,
  ErrorLogEntry,
} from '../types/hq';
import {
  DEFAULT_WEBSITE_COURSES,
  isLegacySeededWebsiteCourse,
  WEBSITE_COURSE_CURRENCIES,
  WEBSITE_COURSE_FORMATS,
  WEBSITE_COURSE_LEVEL_LABELS,
} from '../utils/websiteCourses';
import {
  generateNextInvoiceNumber,
  generateNextReceiptNumber,
  getEffectiveInvoiceStatus,
} from '../utils/finance';
import {
  evaluateJoinAttendanceStatus,
  formatJoinCodeInput,
  generateJoinCode,
  getMyanmarTodayIso,
  safeList,
  sanitizeId,
  sha256Hex,
} from '../utils/myanmar';
import { extractQuizKeyDocument, isSameLevel, normalizeLevelId } from '../utils/quizEngine';
import {
  CANONICAL_CEFR_LEVELS,
  cleanUnitTitle,
  computeAssessmentTotals,
  extractAssessmentKeyDocument,
  normalizeLessonRecord,
  parseCanonicalLessonCode,
} from '../utils/contentStudio';
import {
  buildAutoScheduleForLevel,
  buildDeterministicSessionId,
  compareEmpowerLessonCodes,
  computeEndTime,
  ensureEmpowerStructureLoaded,
  formatCleanLessonTitle,
  getAllEmpowerStructureItems,
  getCanonicalEmpowerUnitTitle,
  getStructureItemByLessonCode,
  getStructureItemsForLevel,
  inferLevelFromLessonCode,
  isStaleCrossLevelUnitTitle,
  SessionLessonAssignment,
} from '../utils/levelTemplateEngine';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

/**
 * Recursively strips keys with `undefined` values from objects and arrays so
 * Firestore `setDoc` / `updateDoc` / `WriteBatch.set` never receive `undefined`.
 * Preserves Firestore `Timestamp` instances intact.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (
    value instanceof Timestamp ||
    (value !== null &&
      typeof value === 'object' &&
      typeof (value as { toDate?: unknown }).toDate === 'function')
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined && item !== null)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
        cleaned[k] = stripUndefinedDeep(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

/**
 * Ensures `startAtUtc` and `endAtUtc` on a ClassSession are stored as Firestore `Timestamp`s
 * so `firestore.rules` can enforce the [-15m, +7d] attendance recording window against `request.time`.
 */
export function toFirestoreSessionPayload(
  session: ClassSession,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): ClassSession {
  const zone = normalizeTimeZone(session.createdInTimeZone || schoolTimeZone);
  const computedRange = session.date
    ? computeSessionUtcRange(
        session.date,
        session.startTimeMmt || '19:00',
        session.endTimeMmt,
        Math.round((session.durationHours || 1.5) * 60),
        zone
      )
    : null;
  const startIso = computedRange?.startAtUtc || normalizeUtcIsoString(session.startAtUtc);
  const endIso = computedRange?.endAtUtc || normalizeUtcIsoString(session.endAtUtc);

  const startDateObj = new Date(startIso);
  const endDateObj = new Date(endIso);
  const startTs = !Number.isNaN(startDateObj.getTime())
    ? Timestamp.fromDate(startDateObj)
    : Timestamp.now();
  const endTs = !Number.isNaN(endDateObj.getTime())
    ? Timestamp.fromDate(endDateObj)
    : Timestamp.fromMillis(startTs.toMillis() + Math.round((session.durationHours || 1.5) * 3600 * 1000));

  const normalizedReleaseMode =
    session.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now';

  const normalizedKind =
    session.sessionKind === 'review' ? 'review_conversation' : session.sessionKind;

  return stripUndefinedDeep({
    id: session.id,
    classId: session.classId,
    className: (session.className || 'Class').slice(0, 140),
    levelId: session.levelId,
    teacherIds: Array.from(new Set(session.teacherIds || [])).slice(0, 5),
    studentIds: Array.from(new Set(session.studentIds || [])).slice(0, 50),
    ...(session.guardianIds ? { guardianIds: Array.from(new Set(session.guardianIds)).slice(0, 50) } : {}),
    ...(session.sessionNumber !== undefined ? { sessionNumber: Number(session.sessionNumber) } : {}),
    date: session.date,
    startTimeMmt: session.startTimeMmt || '19:00',
    endTimeMmt: session.endTimeMmt || '20:30',
    startAtUtc: startTs,
    endAtUtc: endTs,
    createdInTimeZone: computedRange?.createdInTimeZone || zone,
    durationHours: Math.max(0.25, Math.min(12, Number(session.durationHours) || 1.5)),
    topic: (session.topic || 'Scheduled lesson').slice(0, 200),
    ...(session.lessonCode ? { lessonCode: session.lessonCode.slice(0, 64) } : {}),
    ...(session.lessonLevelId ? { lessonLevelId: session.lessonLevelId.slice(0, 32) } : {}),
    ...(session.lessonTitle ? { lessonTitle: session.lessonTitle.slice(0, 200) } : {}),
    ...(session.practiceSetId ? { practiceSetId: session.practiceSetId.slice(0, 80) } : {}),
    ...(session.studioLessonId ? { studioLessonId: session.studioLessonId.slice(0, 120) } : {}),
    ...(normalizedKind ? { sessionKind: normalizedKind } : {}),
    practiceReleaseMode: normalizedReleaseMode,
    ...(session.practiceLockUntil ? { practiceLockUntil: session.practiceLockUntil.slice(0, 40) } : {}),
    ...(session.manuallyAssigned !== undefined ? { manuallyAssigned: Boolean(session.manuallyAssigned) } : {}),
    ...(session.unitNumber !== undefined ? { unitNumber: Number(session.unitNumber) } : {}),
    ...(session.isMakeup !== undefined ? { isMakeup: Boolean(session.isMakeup) } : {}),
    ...(session.isExtraOrMakeup !== undefined ? { isExtraOrMakeup: Boolean(session.isExtraOrMakeup) } : {}),
    ...(session.meetingUrl !== undefined ? { meetingUrl: (session.meetingUrl || '').slice(0, 500) } : {}),
    ...(session.lessonNotes !== undefined ? { lessonNotes: (session.lessonNotes || '').slice(0, 2000) } : {}),
    ...(session.attendanceConfirmed !== undefined ? { attendanceConfirmed: Boolean(session.attendanceConfirmed) } : {}),
    ...(session.completedBy ? { completedBy: session.completedBy.slice(0, 128) } : {}),
    ...(session.completedByName ? { completedByName: session.completedByName.slice(0, 120) } : {}),
    ...(session.completedByRole ? { completedByRole: session.completedByRole } : {}),
    ...(session.completedAt ? { completedAt: session.completedAt.slice(0, 40) } : {}),
    ...(session.completedEarlyConfirmed !== undefined
      ? { completedEarlyConfirmed: Boolean(session.completedEarlyConfirmed) }
      : {}),
    ...(session.archivedAt ? { archivedAt: session.archivedAt.slice(0, 40) } : {}),
    ...(session.archivedBy ? { archivedBy: session.archivedBy.slice(0, 128) } : {}),
    ...(session.archivedReason ? { archivedReason: session.archivedReason.slice(0, 240) } : {}),
    ...(session.statusHistory ? { statusHistory: session.statusHistory.slice(-25) } : {}),
    ...(session.updatedAt ? { updatedAt: session.updatedAt.slice(0, 40) } : {}),
    status: session.status || 'Scheduled',
  }) as ClassSession;
}

export async function writeAuditLog(
  actor: { uid: string; email: string; role: string },
  action: string,
  entityType: string,
  entityId: string,
  oldValue = '',
  newValue = ''
): Promise<void> {
  const id = makeId('audit');
  const entry: AuditLogEntry = {
    id,
    actorUid: sanitizeId(actor.uid),
    actorEmail: actor.email.slice(0, 200),
    actorRole: actor.role.slice(0, 32),
    action: action.slice(0, 80),
    entityType: entityType.slice(0, 64),
    entityId: entityId.slice(0, 128),
    oldValue: oldValue.slice(0, 2000),
    newValue: newValue.slice(0, 2000),
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'auditLog', id), entry);
    recordSessionWriteUnits(estimatePayloadWriteUnits(entry), 'auditLog:create');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLog/${id}`);
  }
}

export async function saveLevel(level: Level): Promise<void> {
  const cleanId = sanitizeId(level.id);
  const payload: Level = {
    id: cleanId,
    code: level.code.trim().slice(0, 16),
    name: level.name.trim().slice(0, 120),
    description: (level.description || '').slice(0, 600),
    order: Number(level.order) || 1,
    unitCount: Number(level.unitCount) || 10,
    published: Boolean(level.published),
  };
  try {
    await setDoc(doc(db, 'levels', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `levels/${cleanId}`);
  }
}

export async function saveCourse(course: Course): Promise<void> {
  const cleanId = sanitizeId(course.id || makeId('course'));
  const payload: Course = {
    id: cleanId,
    levelId: sanitizeId(course.levelId),
    title: course.title.trim().slice(0, 160),
    courseType: course.courseType,
    durationWeeks: Math.max(1, Math.min(104, Number(course.durationWeeks) || 12)),
    priceMmk: Math.max(0, Number(course.priceMmk) || 0),
    pricePlanType: course.pricePlanType || 'Per Course',
    scheduleSummary: (course.scheduleSummary || '').slice(0, 160),
    description: (course.description || '').slice(0, 800),
    published: Boolean(course.published),
  };
  try {
    await setDoc(doc(db, 'courses', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courses/${cleanId}`);
  }
}

export async function saveClassWithJoinCode(
  cohort: ClassCohort,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const cleanId = sanitizeId(cohort.id || makeId('class'));
  const cleanCode = (cohort.joinCode || generateJoinCode(cohort.levelId, cohort.name))
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);
  const now = new Date().toISOString();

  // Check if old joinCode existed and changed so we deactivate the old joinCodes doc
  let previousJoinCode = '';
  try {
    const existingSnap = await getDoc(doc(db, 'classes', cleanId));
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as ClassCohort;
      if (existingData.joinCode && existingData.joinCode !== cleanCode) {
        previousJoinCode = existingData.joinCode;
      }
    }
  } catch {
    // Non-fatal if doc doesn't exist yet
  }

  const safeLevelId = sanitizeId(cohort.levelId || 'B2');
  const safeCourseId = sanitizeId(cohort.courseId || `course_${safeLevelId.toLowerCase()}`);
  const safeTeacherIds = (cohort.teacherIds?.length ? cohort.teacherIds : [actor.uid]).filter(Boolean).slice(0, 5);
  const classPayload: ClassCohort = stripUndefinedDeep({
    ...cohort,
    id: cleanId,
    name: (cohort.name || `${safeLevelId} Class`).trim().slice(0, 140),
    levelId: safeLevelId,
    courseId: safeCourseId,
    teacherIds: safeTeacherIds,
    teacherNames: (cohort.teacherNames || []).slice(0, 5),
    studentIds: (cohort.studentIds || []).slice(0, 50),
    guardianIds: (cohort.guardianIds || []).slice(0, 50),
    type: cohort.type,
    capacity: Math.max(1, Math.min(50, Number(cohort.capacity) || 10)),
    enrolledCount: Math.max(0, Math.min(50, cohort.studentIds.length)),
    waitlistEnabled: Boolean(cohort.waitlistEnabled),
    scheduleDays: cohort.scheduleDays.slice(0, 7),
    scheduleTimeMmt: cohort.scheduleTimeMmt.slice(0, 20),
    durationMinutes: Math.max(15, Math.min(360, Number(cohort.durationMinutes) || 90)),
    startDate: cohort.startDate.slice(0, 20),
    endDate: cohort.endDate.slice(0, 20),
    meetingUrl: (cohort.meetingUrl || '').slice(0, 500),
    joinCode: cleanCode,
    joinCodeActive: Boolean(cohort.joinCodeActive),
    joinCodeExpiresAt: (cohort.joinCodeExpiresAt || cohort.endDate || '').slice(0, 40),
    lessonNotes: (cohort.lessonNotes || '').slice(0, 3000),
    status: cohort.status,
    published: Boolean(cohort.published),
    createdAt: cohort.createdAt || now,
    updatedAt: now,
  });

  const teacherDisplay =
    (classPayload.teacherNames && safeList(classPayload.teacherNames).filter(Boolean).join(', ')) ||
    'Teacher Hein';
  const scheduleSummary = `${safeList(classPayload.scheduleDays).join('/')} ${classPayload.scheduleTimeMmt || ''}`.trim();

  const joinCodePayload: JoinCode = stripUndefinedDeep({
    code: cleanCode,
    classId: cleanId,
    className: classPayload.name,
    levelId: classPayload.levelId,
    courseId: classPayload.courseId,
    teacherIds: classPayload.teacherIds,
    teacherName: teacherDisplay.slice(0, 140),
    scheduleSummary: scheduleSummary.slice(0, 140),
    startDate: classPayload.startDate.slice(0, 20),
    active: classPayload.joinCodeActive,
    expiresAt: classPayload.joinCodeExpiresAt || '',
    usedCount: classPayload.enrolledCount,
    maxUses: classPayload.capacity,
    createdAt: now,
  });

  const batch = writeBatch(db);
  if (previousJoinCode) {
    batch.update(doc(db, 'joinCodes', previousJoinCode), { active: false });
  }
  batch.set(doc(db, 'classes', cleanId), classPayload);
  batch.set(doc(db, 'joinCodes', cleanCode), joinCodePayload);
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'CLASS_SAVED',
      'class',
      cleanId,
      previousJoinCode,
      `${classPayload.name} (${classPayload.levelId}, code: ${cleanCode})`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${cleanId}`);
  }
}

export async function regenerateClassJoinCode(
  cohort: ClassCohort,
  actor: { uid: string; email: string; role: string }
): Promise<string> {
  const oldCode = cohort.joinCode;
  const newCode = generateJoinCode(cohort.levelId, cohort.name);
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  const teacherDisplay =
    (cohort.teacherNames && cohort.teacherNames.filter(Boolean).join(', ')) ||
    'Teacher Hein';
  const scheduleSummary = `${(cohort.scheduleDays || []).join('/')} ${cohort.scheduleTimeMmt || ''}`.trim();

  // Deactivate old code
  if (oldCode) {
    batch.set(
      doc(db, 'joinCodes', oldCode),
      stripUndefinedDeep({
        code: oldCode,
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId,
        courseId: cohort.courseId,
        teacherIds: cohort.teacherIds,
        teacherName: teacherDisplay.slice(0, 140),
        scheduleSummary: scheduleSummary.slice(0, 140),
        startDate: (cohort.startDate || '').slice(0, 20),
        active: false,
        expiresAt: cohort.joinCodeExpiresAt || cohort.endDate || '',
        usedCount: cohort.enrolledCount,
        maxUses: cohort.capacity || 50,
        createdAt: now,
      }) satisfies JoinCode
    );
  }

  // Create new active code
  batch.set(
    doc(db, 'joinCodes', newCode),
    stripUndefinedDeep({
      code: newCode,
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      courseId: cohort.courseId,
      teacherIds: cohort.teacherIds,
      teacherName: teacherDisplay.slice(0, 140),
      scheduleSummary: scheduleSummary.slice(0, 140),
      startDate: (cohort.startDate || '').slice(0, 20),
      active: true,
      expiresAt: cohort.joinCodeExpiresAt || cohort.endDate || '',
      usedCount: cohort.enrolledCount,
      maxUses: cohort.capacity || 50,
      createdAt: now,
    }) satisfies JoinCode
  );

  batch.update(doc(db, 'classes', cohort.id), {
    joinCode: newCode,
    joinCodeActive: true,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await writeAuditLog(actor, 'JOIN_CODE_REGENERATED', 'class', cohort.id, oldCode, newCode);
    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${cohort.id}`);
  }
}

export async function toggleJoinCodeActive(
  cohort: ClassCohort,
  active: boolean,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(doc(db, 'classes', cohort.id), { joinCodeActive: active, updatedAt: now });
  batch.update(doc(db, 'joinCodes', cohort.joinCode), { active });
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'JOIN_CODE_TOGGLED',
      'joinCode',
      cohort.joinCode,
      String(!active),
      String(active)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `joinCodes/${cohort.joinCode}`);
  }
}

export interface JoinCodeCheckResult {
  status: 'valid' | 'invalid' | 'expired' | 'full';
  code: string;
  joinCodeDoc?: JoinCode;
  className?: string;
  levelId?: string;
  teacherDisplay?: string;
  scheduleDisplay?: string;
  startDisplay?: string;
}

/**
 * Pre-validates a class join code on the public landing page or sign-in card
 * without writing anything to Firestore.
 */
export async function checkJoinCodeDetails(rawCode: string): Promise<JoinCodeCheckResult> {
  const code = formatJoinCodeInput(rawCode);
  if (code.replace(/-/g, '').length < 6) {
    return { status: 'invalid', code };
  }

  let joinCodeDoc: JoinCode | null = null;
  try {
    const snap = await getDoc(doc(db, 'joinCodes', code));
    if (snap.exists()) {
      joinCodeDoc = snap.data() as JoinCode;
    }
  } catch {
    return { status: 'invalid', code };
  }

  if (!joinCodeDoc || !joinCodeDoc.active) {
    return { status: 'invalid', code };
  }

  const todayIso = getMyanmarTodayIso();
  if (joinCodeDoc.expiresAt && joinCodeDoc.expiresAt < todayIso) {
    return {
      status: 'expired',
      code,
      joinCodeDoc,
      className: joinCodeDoc.className,
      levelId: joinCodeDoc.levelId,
    };
  }

  // If signed in, also check the real class capacity
  let clsData: ClassCohort | null = null;
  try {
    const clsSnap = await getDoc(doc(db, 'classes', joinCodeDoc.classId));
    if (clsSnap.exists()) {
      clsData = clsSnap.data() as ClassCohort;
    }
  } catch {
    // Public signed-out user can't read classes/{classId}; rely on joinCodeDoc fields
  }

  if (clsData) {
    if (!clsData.joinCodeActive || clsData.joinCode !== code) {
      return { status: 'invalid', code };
    }
    if (clsData.joinCodeExpiresAt && clsData.joinCodeExpiresAt < todayIso) {
      return {
        status: 'expired',
        code,
        joinCodeDoc,
        className: clsData.name,
        levelId: clsData.levelId,
      };
    }
    const enrolled = (clsData.studentIds || []).length;
    if (enrolled >= clsData.capacity && !clsData.waitlistEnabled) {
      return {
        status: 'full',
        code,
        joinCodeDoc,
        className: clsData.name,
        levelId: clsData.levelId,
      };
    }
  } else if (joinCodeDoc.usedCount >= joinCodeDoc.maxUses) {
    return {
      status: 'full',
      code,
      joinCodeDoc,
      className: joinCodeDoc.className,
      levelId: joinCodeDoc.levelId,
    };
  }

  const teacherDisplay =
    (clsData?.teacherNames && clsData.teacherNames.filter(Boolean).join(', ')) ||
    joinCodeDoc.teacherName ||
    'Teacher Hein';
  const scheduleDisplay =
    clsData && safeList(clsData.scheduleDays).length
      ? `${safeList(clsData.scheduleDays).join('/')} ${clsData.scheduleTimeMmt || ''}`.trim()
      : joinCodeDoc.scheduleSummary || '';
  const startRaw = clsData?.startDate || joinCodeDoc.startDate || '';
  let startDisplay = '';
  if (startRaw) {
    const d = new Date(`${startRaw}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      startDisplay = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(d);
    }
  }

  return {
    status: 'valid',
    code,
    joinCodeDoc,
    className: clsData?.name || joinCodeDoc.className,
    levelId: clsData?.levelId || joinCodeDoc.levelId,
    teacherDisplay,
    scheduleDisplay,
    startDisplay,
  };
}

/**
 * Atomic Join Code redemption:
 * Validates code (exists, active, not expired, not full), loads the real class + future sessions + class lessonItems,
 * and in ONE atomic batch:
 * 1) Adds user.uid to classes/{classId}.studentIds and increments enrolledCount
 * 2) Creates/updates enrollments/{enrId} with REAL classId, className, levelId, pricePlan (NEVER a placeholder)
 * 3) Adds user.uid to all future/today sessions.studentIds
 * 4) Adds user.uid to all class lessonItems.studentIds
 * 5) Sets users/{uid}.role='student', status='Active', activeLevelIds, joinedWithCode
 * 6) Updates joinCodes/{code}.usedCount
 * 7) Creates an initial invoice if the class has a fee (priceMmk > 0)
 */
export async function redeemJoinCode(
  rawCode: string,
  user: UserProfile
): Promise<{
  status: 'Active' | 'Waitlisted';
  className: string;
  levelId: string;
  classId: string;
  alreadyEnrolled?: boolean;
}> {
  const code = formatJoinCodeInput(rawCode);
  if (code.replace(/-/g, '').length < 6) {
    throw new Error("This code doesn't work. Check it with your teacher.");
  }

  let joinCodeDoc: JoinCode | null = null;
  try {
    const snap = await getDoc(doc(db, 'joinCodes', code));
    if (snap.exists()) {
      joinCodeDoc = snap.data() as JoinCode;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `joinCodes/${code}`);
  }

  if (!joinCodeDoc || !joinCodeDoc.active) {
    throw new Error("This code doesn't work. Check it with your teacher.");
  }

  const todayIso = getMyanmarTodayIso();
  if (joinCodeDoc.expiresAt && joinCodeDoc.expiresAt < todayIso) {
    throw new Error('This class join code has expired. Please ask your teacher for a new code.');
  }

  let cls: ClassCohort | null = null;
  try {
    const clsSnap = await getDoc(doc(db, 'classes', joinCodeDoc.classId));
    if (clsSnap.exists()) {
      cls = clsSnap.data() as ClassCohort;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `classes/${joinCodeDoc.classId}`);
  }

  if (!cls || !cls.joinCodeActive || cls.joinCode !== code) {
    throw new Error("This code doesn't work. Check it with your teacher.");
  }

  if (cls.joinCodeExpiresAt && cls.joinCodeExpiresAt < todayIso) {
    throw new Error('This class join code has expired. Please ask your teacher for a new code.');
  }

  const currentStudentIds = Array.from(new Set(safeList(cls.studentIds)));
  const alreadyInRoster = currentStudentIds.includes(user.uid);
  const enrId = sanitizeId(`enr_${user.uid}_${cls.id}`);

  let existingEnrollment: Enrollment | null = null;
  try {
    const enrSnap = await getDoc(doc(db, 'enrollments', enrId));
    if (enrSnap.exists()) {
      existingEnrollment = enrSnap.data() as Enrollment;
    }
  } catch {
    // Non-fatal check
  }

  const alreadyEnrolledActive =
    alreadyInRoster && existingEnrollment !== null && existingEnrollment.status === 'Active';

  const isFull = !alreadyInRoster && currentStudentIds.length >= (Number(cls.capacity) || 12);

  if (isFull && !cls.waitlistEnabled) {
    throw new Error('This class is full. Please contact Teacher Hein.');
  }

  const now = new Date().toISOString();
  const batch = writeBatch(db);

  const nextActiveLevels = Array.from(
    new Set([...safeList(user.activeLevelIds), cls.levelId].filter(Boolean))
  ).slice(0, 12);
  const nextLevelHistory = Array.from(
    new Set([...safeList(user.levelHistory), cls.levelId].filter(Boolean))
  ).slice(0, 12);

  // Update users/{uid} (always write explicit arrays for activeLevelIds and levelHistory)
  if (user.role === 'pending') {
    batch.update(doc(db, 'users', user.uid), {
      role: 'student',
      status: 'Active',
      joinedWithCode: code,
      activeLevelIds: [cls.levelId],
      levelHistory: [cls.levelId],
      updatedAt: now,
    });
  } else {
    batch.update(doc(db, 'users', user.uid), {
      role: user.role === 'student' ? 'student' : user.role,
      status: 'Active',
      joinedWithCode: code,
      activeLevelIds: nextActiveLevels,
      levelHistory: nextLevelHistory,
      updatedAt: now,
    });
  }

  // If the student is already enrolled and active in this class, ensure their profile levels are synced and return immediately with alreadyEnrolled: true
  if (alreadyEnrolledActive) {
    try {
      await batch.commit();
    } catch {
      // Non-fatal if profile was already up to date
    }
    try {
      sessionStorage.setItem('heinfinity_selected_class_id', cls.id);
      sessionStorage.setItem(
        'heinfinity_join_welcome_banner',
        JSON.stringify({
          classId: cls.id,
          className: cls.name,
          levelId: cls.levelId,
          status: 'Active',
          alreadyEnrolled: true,
        })
      );
    } catch {
      // Ignore sessionStorage errors
    }
    return {
      status: 'Active',
      className: cls.name,
      levelId: cls.levelId,
      classId: cls.id,
      alreadyEnrolled: true,
    };
  }

  const enrollmentStatus: 'Active' | 'Waitlisted' = isFull ? 'Waitlisted' : 'Active';
  const realPricePlan =
    cls.type === 'free-charity'
      ? 'Free / Scholarship'
      : cls.discountLabel?.trim() ||
        (cls.priceBillingMode === 'monthly'
          ? 'Monthly Plan'
          : cls.priceBillingMode === 'per_session'
            ? 'Per Session / Hour'
            : cls.type === '1-on-1'
              ? '1-on-1 Private Course'
              : 'Standard Course Plan');
  const realPriceMmk =
    cls.type === 'free-charity' ? 0 : Math.max(0, Number(cls.priceMmk) || 0);

  const enrollmentPayload: Enrollment = stripUndefinedDeep({
    id: enrId,
    studentId: user.uid,
    studentName: (user.displayName || 'Student').slice(0, 120),
    studentEmail: (user.email || '').slice(0, 200),
    guardianUid: user.guardianUid || '',
    classId: cls.id,
    className: cls.name,
    levelId: cls.levelId,
    teacherIds: safeList(cls.teacherIds),
    startDate: cls.startDate || todayIso,
    pricePlan: realPricePlan.slice(0, 80),
    priceMmk: realPriceMmk,
    discountMmk: 0,
    status: enrollmentStatus,
    joinCodeUsed: code,
    createdAt: existingEnrollment?.createdAt || now,
    updatedAt: now,
  });

  batch.set(doc(db, 'enrollments', enrId), enrollmentPayload);

  if (isFull) {
    const wlId = makeId('wl');
    const wlEntry: WaitlistEntry = {
      id: wlId,
      classId: cls.id,
      className: cls.name,
      studentId: user.uid,
      studentName: (user.displayName || 'Student').slice(0, 120),
      studentEmail: (user.email || '').slice(0, 200),
      position: currentStudentIds.length + 1,
      status: 'Waiting',
      createdAt: now,
    };
    batch.set(doc(db, 'waitlist', wlId), wlEntry);
    batch.update(doc(db, 'joinCodes', code), { usedCount: (joinCodeDoc.usedCount || 0) + 1 });
  } else {
    const nextStudentIds = alreadyInRoster
      ? currentStudentIds
      : [...currentStudentIds, user.uid].slice(0, 50);

    if (!alreadyInRoster) {
      batch.update(doc(db, 'classes', cls.id), {
        studentIds: nextStudentIds,
        enrolledCount: nextStudentIds.length,
        updatedAt: now,
      });
    }

    batch.update(doc(db, 'joinCodes', code), {
      usedCount: (joinCodeDoc.usedCount || 0) + 1,
    });

    // Create initial invoice if the class has a price > 0
    if (realPriceMmk > 0) {
      const invId = sanitizeId(`inv_${enrId}`);
      const dueDateObj = new Date(`${todayIso}T00:00:00+06:30`);
      dueDateObj.setDate(dueDateObj.getDate() + 7);
      const dueIso = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Yangon',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(dueDateObj);
      const invDoc: Invoice = {
        id: invId,
        invoiceNumber: `HE-${todayIso.slice(0, 4)}-${code.replace(/[^A-Z0-9]/g, '').slice(-4)}-${user.uid.slice(0, 4).toUpperCase()}`,
        studentId: user.uid,
        studentName: (user.displayName || 'Student').slice(0, 120),
        studentEmail: (user.email || '').slice(0, 200),
        studentPhoneTelegram: (user.phoneTelegram || '').slice(0, 80),
        guardianUid: user.guardianUid || '',
        enrollmentId: enrId,
        classId: cls.id,
        className: cls.name.slice(0, 140),
        levelId: cls.levelId,
        billingMonth: (cls.startDate || todayIso).slice(0, 7),
        pricePlan: realPricePlan.slice(0, 100),
        items: [
          {
            description: `${cls.name} — ${realPricePlan}`,
            qty: 1,
            unitPriceMmk: realPriceMmk,
            amountMmk: realPriceMmk,
          },
        ],
        subtotalMmk: realPriceMmk,
        discountMmk: 0,
        creditAppliedMmk: 0,
        totalMmk: realPriceMmk,
        paidAmountMmk: 0,
        dueDate: dueIso,
        status: 'Unpaid',
        createdBy: user.uid,
        createdAt: now,
        updatedAt: now,
      };
      batch.set(doc(db, 'invoices', invId), invDoc);
    }
  }

  try {
    await batch.commit();

    if (!isFull) {
      try {
        const [sessSnap, liSnap] = await Promise.all([
          getDocs(query(collection(db, 'sessions'), where('classId', '==', cls.id))),
          getDocs(query(collection(db, 'lessonItems'), where('classId', '==', cls.id))),
        ]);
        const postBatch = writeBatch(db);
        let postOps = 0;
        for (const sDoc of sessSnap.docs) {
          const s = sDoc.data() as ClassSession;
          const sStudents = Array.from(new Set(safeList(s.studentIds)));
          if (
            s.status !== 'Cancelled' &&
            (s.status as string) !== 'Archived' &&
            !sStudents.includes(user.uid)
          ) {
            postBatch.update(sDoc.ref, {
              studentIds: [...sStudents, user.uid].slice(0, 50),
            });
            postOps++;
          }
        }
        for (const lDoc of liSnap.docs) {
          const li = lDoc.data() as LessonItem;
          const lStudents = Array.from(new Set(safeList(li.studentIds)));
          if (!lStudents.includes(user.uid)) {
            postBatch.update(lDoc.ref, {
              studentIds: [...lStudents, user.uid].slice(0, 50),
            });
            postOps++;
          }
        }
        if (postOps > 0) {
          await postBatch.commit();
        }
      } catch {
        // Non-fatal post-commit roster backfill
      }
    }

    try {
      sessionStorage.setItem('heinfinity_selected_class_id', cls.id);
      sessionStorage.setItem(
        'heinfinity_join_welcome_banner',
        JSON.stringify({
          classId: cls.id,
          className: cls.name,
          levelId: cls.levelId,
          status: enrollmentStatus,
          alreadyEnrolled: false,
        })
      );
    } catch {
      // Ignore storage error
    }

    await writeAuditLog(
      { uid: user.uid, email: user.email, role: 'student' },
      'JOIN_CODE_REDEEMED',
      'enrollment',
      enrId,
      '',
      `${user.displayName} joined ${cls.name} (${cls.id}) via ${code} (${enrollmentStatus})`
    );
    return {
      status: enrollmentStatus,
      className: cls.name,
      levelId: cls.levelId,
      classId: cls.id,
      alreadyEnrolled: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `enrollments/${enrId}`);
  }
}

export async function adminEnrollStudent(
  student: UserProfile,
  cohort: ClassCohort,
  options: {
    pricePlan: string;
    priceMmk: number;
    discountMmk: number;
    hoursTotal?: number;
    status: EnrollmentStatus;
    notes?: string;
    autoCreateInvoice?: boolean;
    existingInvoices?: Invoice[];
    invoicePrefix?: string;
  },
  actor: { uid: string; email: string; role: string }
): Promise<{ status: EnrollmentStatus; enrollment: Enrollment; invoice?: Invoice }> {
  await ensureEmpowerStructureLoaded().catch(() => undefined);
  const now = new Date().toISOString();
  const todayIso = getMyanmarTodayIso();
  const currentStudentIds = Array.from(new Set(cohort.studentIds || []));
  const alreadyInRoster = currentStudentIds.includes(student.uid);
  const isFull = !alreadyInRoster && currentStudentIds.length >= cohort.capacity && options.status === 'Active';
  const finalStatus: EnrollmentStatus =
    isFull && cohort.waitlistEnabled ? 'Waitlisted' : options.status;

  const enrId = sanitizeId(`enr_${student.uid}_${cohort.id}`);
  const enrollment: Enrollment = stripUndefinedDeep({
    id: enrId,
    studentId: student.uid,
    studentName: student.displayName.slice(0, 120),
    studentEmail: student.email.slice(0, 200),
    guardianUid: student.guardianUid || '',
    classId: cohort.id,
    className: cohort.name,
    levelId: cohort.levelId,
    teacherIds: safeList(cohort.teacherIds),
    startDate: cohort.startDate || todayIso,
    pricePlan: options.pricePlan.slice(0, 80),
    priceMmk: Math.max(0, options.priceMmk),
    discountMmk: Math.max(0, options.discountMmk),
    hoursTotal: options.hoursTotal || 0,
    hoursRemaining: options.hoursTotal || 0,
    status: finalStatus,
    notes: (options.notes || '').slice(0, 1000),
    createdAt: now,
    updatedAt: now,
  });

  const ops: Array<{
    type: 'set' | 'update' | 'setMerge';
    col: string;
    id: string;
    data: Record<string, unknown>;
  }> = [
    { type: 'set', col: 'enrollments', id: enrId, data: enrollment as unknown as Record<string, unknown> },
  ];

  let nextStudents = currentStudentIds;
  let nextGuardians = cohort.guardianIds || [];
  let classNeedsScheduleBuild = false;

  if (finalStatus === 'Waitlisted') {
    const wlId = makeId('wl');
    const wl: WaitlistEntry = {
      id: wlId,
      classId: cohort.id,
      className: cohort.name,
      studentId: student.uid,
      studentName: student.displayName,
      studentEmail: student.email,
      position: Date.now() % 1000,
      status: 'Waiting',
      createdAt: now,
    };
    ops.push({ type: 'set', col: 'waitlist', id: wlId, data: wl as unknown as Record<string, unknown> });
  } else if (finalStatus === 'Active') {
    nextStudents = alreadyInRoster
      ? currentStudentIds
      : [...currentStudentIds, student.uid].slice(0, 50);
    nextGuardians =
      student.guardianUid && !(cohort.guardianIds || []).includes(student.guardianUid)
        ? [...(cohort.guardianIds || []), student.guardianUid].slice(0, 50)
        : cohort.guardianIds || [];

    ops.push({
      type: 'update',
      col: 'classes',
      id: cohort.id,
      data: {
        studentIds: nextStudents,
        guardianIds: nextGuardians,
        enrolledCount: nextStudents.length,
        updatedAt: now,
      },
    });

    if (cohort.joinCode) {
      const teacherDisplay =
        (cohort.teacherNames && cohort.teacherNames.filter(Boolean).join(', ')) || 'Teacher Hein';
      const scheduleSummary = `${(cohort.scheduleDays || []).join('/')} ${cohort.scheduleTimeMmt || ''}`.trim();
      const jcPayload: JoinCode = stripUndefinedDeep({
        code: cohort.joinCode,
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId,
        courseId: cohort.courseId || `course_${cohort.levelId.toLowerCase()}`,
        teacherIds: cohort.teacherIds || [actor.uid],
        teacherName: teacherDisplay.slice(0, 120),
        scheduleSummary: scheduleSummary.slice(0, 140),
        startDate: (cohort.startDate || todayIso).slice(0, 20),
        active: Boolean(cohort.joinCodeActive ?? true),
        expiresAt: cohort.joinCodeExpiresAt || cohort.endDate || '',
        usedCount: nextStudents.length,
        maxUses: cohort.capacity || 50,
        createdAt: cohort.createdAt || now,
      });
      ops.push({
        type: 'set',
        col: 'joinCodes',
        id: cohort.joinCode,
        data: jcPayload as unknown as Record<string, unknown>,
      });
    }

    // Backfill student.uid into all sessions, class lessonItems, and classLessons for this class
    try {
      const [sessSnap, liSnap, clSnap] = await Promise.all([
        getDocs(query(collection(db, 'sessions'), where('classId', '==', cohort.id))),
        getDocs(query(collection(db, 'lessonItems'), where('classId', '==', cohort.id))),
        getDocs(query(collection(db, 'classLessons'), where('classId', '==', cohort.id))).catch(
          () => null
        ),
      ]);
      const activeSessionsAfterStart = sessSnap.docs
        .map((d) => d.data() as ClassSession)
        .filter(
          (s) =>
            s.status !== 'Cancelled' &&
            (s.status as string) !== 'Archived' &&
            (!cohort.startDate || s.date >= cohort.startDate)
        );
      if (activeSessionsAfterStart.length === 0 || liSnap.empty) {
        classNeedsScheduleBuild = true;
      }
      for (const sDoc of sessSnap.docs) {
        const s = sDoc.data() as ClassSession;
        const sStudents = Array.from(new Set(s.studentIds || []));
        if (!sStudents.includes(student.uid)) {
          ops.push({
            type: 'update',
            col: 'sessions',
            id: sDoc.id,
            data: {
              studentIds: [...sStudents, student.uid].slice(0, 50),
            },
          });
        }
      }
      for (const lDoc of liSnap.docs) {
        const li = lDoc.data() as LessonItem;
        const lStudents = Array.from(new Set(li.studentIds || []));
        if (!lStudents.includes(student.uid)) {
          ops.push({
            type: 'update',
            col: 'lessonItems',
            id: lDoc.id,
            data: {
              studentIds: [...lStudents, student.uid].slice(0, 50),
            },
          });
        }
      }
      if (clSnap) {
        for (const clDoc of clSnap.docs) {
          const cl = clDoc.data() as ClassLessonDoc;
          const clStudents = Array.from(new Set(cl.studentIds || []));
          if (!clStudents.includes(student.uid)) {
            ops.push({
              type: 'update',
              col: 'classLessons',
              id: clDoc.id,
              data: {
                studentIds: [...clStudents, student.uid].slice(0, 80),
              },
            });
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Update student's activeLevelIds, role, and levelHistory when Owner/Admin enrolls them
  if (finalStatus === 'Active') {
    const nextActiveLevels = Array.from(
      new Set([...(student.activeLevelIds || student.levelHistory || []), cohort.levelId])
    ).slice(0, 12);
    const nextLevelHistory = Array.from(
      new Set([...(student.levelHistory || []), cohort.levelId])
    ).slice(0, 12);
    ops.push({
      type: 'update',
      col: 'users',
      id: student.uid,
      data: {
        ...(student.role === 'pending' ? { role: 'student' } : {}),
        activeLevelIds: nextActiveLevels,
        levelHistory: nextLevelHistory,
        status: 'Active',
        updatedAt: now,
      },
    });
  }

  let createdInvoice: Invoice | undefined;
  const shouldCreateInvoice = options.autoCreateInvoice !== false && options.priceMmk > 0 && finalStatus !== 'Waitlisted';
  if (shouldCreateInvoice) {
    const invId = sanitizeId(`inv_${enrId}`);
    const subtotal = Math.max(0, Math.round(options.priceMmk));
    const discount = Math.min(subtotal, Math.max(0, Math.round(options.discountMmk)));
    const total = Math.max(0, subtotal - discount);
    const dueDateObj = new Date(`${todayIso}T00:00:00+06:30`);
    dueDateObj.setDate(dueDateObj.getDate() + 7);
    const dueIso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Yangon',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dueDateObj);

    const invNumber = generateNextInvoiceNumber(
      options.existingInvoices || [],
      options.invoicePrefix || 'HE-2026'
    );
    createdInvoice = {
      id: invId,
      invoiceNumber: invNumber,
      studentId: student.uid,
      studentName: student.displayName.slice(0, 120),
      studentEmail: student.email.slice(0, 200),
      studentPhoneTelegram: (student.phoneTelegram || '').slice(0, 80),
      guardianUid: student.guardianUid || '',
      enrollmentId: enrId,
      classId: cohort.id,
      className: cohort.name.slice(0, 140),
      levelId: cohort.levelId,
      billingMonth: todayIso.slice(0, 7),
      pricePlan: options.pricePlan.slice(0, 100),
      items: [
        {
          description: `${cohort.name} — ${options.pricePlan}`,
          qty: 1,
          unitPriceMmk: subtotal,
          amountMmk: subtotal,
        },
      ],
      subtotalMmk: subtotal,
      discountMmk: discount,
      creditAppliedMmk: 0,
      totalMmk: total,
      paidAmountMmk: 0,
      dueDate: dueIso,
      status: total === 0 ? 'Paid' : 'Unpaid',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    };
    ops.push({
      type: 'set',
      col: 'invoices',
      id: invId,
      data: createdInvoice as unknown as Record<string, unknown>,
    });
  }

  try {
    const CHUNK = 20;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const slice = ops.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const op of slice) {
        const ref = doc(db, op.col, op.id);
        if (op.type === 'update') {
          batch.update(ref, stripUndefinedDeep(op.data));
        } else if (op.type === 'setMerge') {
          batch.set(ref, stripUndefinedDeep(op.data), { merge: true });
        } else {
          batch.set(ref, stripUndefinedDeep(op.data));
        }
      }
      await batch.commit();
    }

    if (finalStatus === 'Active' && classNeedsScheduleBuild) {
      const effectiveStart = cohort.startDate || todayIso;
      const effectiveEnd =
        cohort.endDate && cohort.endDate >= effectiveStart
          ? cohort.endDate
          : computeEndDateForDurationMonths(effectiveStart, 3);
      await updateClassScheduleAndSessions({
        cohort: {
          ...cohort,
          startDate: effectiveStart,
          endDate: effectiveEnd,
          studentIds: nextStudents,
          guardianIds: nextGuardians,
          enrolledCount: nextStudents.length,
        },
        newStartDate: effectiveStart,
        newEndDate: effectiveEnd,
        durationPreset: cohort.durationPreset || 'custom',
        scheduleDays: cohort.scheduleDays?.length ? cohort.scheduleDays : ['Mon', 'Tue'],
        scheduleTimeMmt: cohort.scheduleTimeMmt || '19:00',
        durationMinutes: cohort.durationMinutes || 90,
        lessonPlanMode:
          cohort.lessonPlanMode === 'no_lesson_link' ? 'no_lesson_link' : 'empower_order',
        selectedLessonCodes: cohort.selectedLessonCodes,
        priceMmk: cohort.priceMmk,
        priceBillingMode: cohort.priceBillingMode || 'per_course',
        joinCodeExpiresAt: cohort.joinCodeExpiresAt || effectiveEnd,
        updateUnpaidInvoices: false,
        existingSessions: [],
        existingClassLessons: [],
        skipHolidayDates: [],
        customSkippedDates: cohort.skippedDates || [],
        actor,
      }).catch(() => undefined);
    }

    await writeAuditLog(
      actor,
      'ENROLLMENT_CREATED',
      'enrollment',
      enrId,
      '',
      `${student.displayName} -> ${cohort.name} (${finalStatus})${createdInvoice ? ` · Auto Invoice ${createdInvoice.invoiceNumber}` : ''}`
    );
    return { status: finalStatus, enrollment, invoice: createdInvoice };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `enrollments/${enrId}`);
  }
}

export async function updateEnrollmentStatus(
  enrollment: Enrollment,
  cohort: ClassCohort | undefined,
  newStatus: EnrollmentStatus,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const now = new Date().toISOString();
  const todayIso = getMyanmarTodayIso();
  const oldStatus = enrollment.status;
  const batch = writeBatch(db);

  batch.update(doc(db, 'enrollments', enrollment.id), {
    status: newStatus,
    updatedAt: now,
  });

  if (cohort) {
    let nextStudents = [...cohort.studentIds];
    if (newStatus === 'Active' && !nextStudents.includes(enrollment.studentId)) {
      nextStudents.push(enrollment.studentId);
    } else if ((newStatus === 'Dropped' || newStatus === 'Completed') && nextStudents.includes(enrollment.studentId)) {
      nextStudents = nextStudents.filter((id) => id !== enrollment.studentId);
    }
    batch.update(doc(db, 'classes', cohort.id), {
      studentIds: nextStudents.slice(0, 50),
      enrolledCount: nextStudents.length,
      updatedAt: now,
    });
    if (cohort.joinCode) {
      batch.update(doc(db, 'joinCodes', cohort.joinCode), {
        usedCount: nextStudents.length,
      });
    }

    // Update future sessions' studentIds when dropping or re-activating
    try {
      const sessSnap = await getDocs(
        query(collection(db, 'sessions'), where('classId', '==', cohort.id))
      );
      for (const sDoc of sessSnap.docs) {
        const s = sDoc.data() as ClassSession;
        if (s.date >= todayIso && s.status !== 'Completed') {
          let sStudents = Array.from(new Set(s.studentIds || []));
          if (newStatus === 'Active' && !sStudents.includes(enrollment.studentId)) {
            sStudents.push(enrollment.studentId);
            batch.update(sDoc.ref, { studentIds: sStudents.slice(0, 50) });
          } else if (
            (newStatus === 'Dropped' || newStatus === 'Completed') &&
            sStudents.includes(enrollment.studentId)
          ) {
            sStudents = sStudents.filter((id) => id !== enrollment.studentId);
            batch.update(sDoc.ref, { studentIds: sStudents });
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'ENROLLMENT_STATUS_UPDATED',
      'enrollment',
      enrollment.id,
      oldStatus,
      newStatus
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `enrollments/${enrollment.id}`);
  }
}

export async function offerSeatToWaitlist(
  entry: WaitlistEntry,
  cohort: ClassCohort,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(doc(db, 'waitlist', entry.id), { status: 'Accepted' });

  // Find waitlisted enrollment or create active one
  const enrId = sanitizeId(`enr_${entry.studentId}_${cohort.id}`);
  const enrollment: Enrollment = {
    id: enrId,
    studentId: entry.studentId,
    studentName: entry.studentName,
    studentEmail: entry.studentEmail || '',
    classId: cohort.id,
    className: cohort.name,
    levelId: cohort.levelId,
    teacherIds: cohort.teacherIds,
    startDate: getMyanmarTodayIso(),
    pricePlan: cohort.discountLabel || 'Standard Course Plan',
    status: 'Active',
    createdAt: now,
    updatedAt: now,
  };
  batch.set(doc(db, 'enrollments', enrId), enrollment);

  const nextStudents = cohort.studentIds.includes(entry.studentId)
    ? cohort.studentIds
    : [...cohort.studentIds, entry.studentId].slice(0, 50);
  batch.update(doc(db, 'classes', cohort.id), {
    studentIds: nextStudents,
    enrolledCount: nextStudents.length,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'WAITLIST_PROMOTED',
      'waitlist',
      entry.id,
      'Waiting',
      `${entry.studentName} admitted into ${cohort.name}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `waitlist/${entry.id}`);
  }
}

export async function saveUnit(unit: Unit): Promise<void> {
  const cleanId = sanitizeId(unit.id || `${unit.levelId}_U${unit.unitNumber}`);
  const payload: Unit = {
    id: cleanId,
    levelId: sanitizeId(unit.levelId),
    unitNumber: Math.max(1, Math.min(50, Number(unit.unitNumber) || 1)),
    title: unit.title.trim().slice(0, 160),
    summary: (unit.summary || '').slice(0, 500),
    published: Boolean(unit.published),
  };
  try {
    await setDoc(doc(db, 'units', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `units/${cleanId}`);
  }
}

function parseReleaseDateToTimestamp(raw?: string): Timestamp | null {
  const val = (raw || '').trim();
  if (!val) return null;
  try {
    // Support YYYY-MM-DD or YYYY-MM-DDTHH:mm (assumed Asia/Yangon +06:30 if no TZ suffix)
    const normalized =
      /^\d{4}-\d{2}-\d{2}$/.test(val)
        ? `${val}T00:00:00+06:30`
        : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(val)
          ? `${val}:00+06:30`
          : val;
    const ms = Date.parse(normalized);
    if (!Number.isFinite(ms)) return null;
    return Timestamp.fromMillis(ms);
  } catch {
    return null;
  }
}

export function convertLessonItemToBlock(item: LessonItem, order = 1): LessonBlock {
  const typeMap: Record<LessonItem['type'], LessonBlock['type']> = {
    Slides: 'slides',
    Video: 'video',
    'PDF-worksheet': 'file',
    'Practice website': 'practice_website',
    Quiz: 'quiz',
    Homework: 'assignment',
    'Progress test': 'quiz',
  };
  const blockType = typeMap[item.type] || 'file';
  return stripUndefinedDeep({
    id: sanitizeId(`blk_li_${item.id}`),
    type: blockType,
    title: item.title || item.type,
    order,
    visibilityWindow: 'always' as const,
    assignTo:
      item.assignedStudentIds && item.assignedStudentIds.length > 0
        ? ('chosen_students' as const)
        : ('all_students' as const),
    ...(item.assignedStudentIds && item.assignedStudentIds.length > 0
      ? { assignedStudentIds: item.assignedStudentIds }
      : {}),
    url: item.url || undefined,
    caption: item.instructions || undefined,
    text: blockType === 'assignment' ? item.instructions || '' : undefined,
    dueDateIso: item.dueDate || undefined,
    quizId: blockType === 'quiz' ? item.practiceSetId || undefined : undefined,
    sourceItemId: item.id,
    sourceCollection: 'lessonItems',
  });
}

export async function saveLessonItem(item: LessonItem): Promise<void> {
  const cleanId = sanitizeId(item.id || makeId('li'));
  const visibleFromTs = parseReleaseDateToTimestamp(item.releaseDate);
  const payload: LessonItem = stripUndefinedDeep({
    ...item,
    id: cleanId,
    levelId: sanitizeId(item.levelId),
    unitNumber: Math.max(0, Math.min(50, Number(item.unitNumber) || 1)),
    classId: item.classId ? sanitizeId(item.classId) : '',
    scope: item.scope,
    teacherIds: (item.teacherIds || []).slice(0, 5),
    studentIds: (item.studentIds || []).slice(0, 50),
    title: item.title.trim().slice(0, 180),
    type: item.type,
    url: item.url.trim().slice(0, 1000),
    instructions: (item.instructions || '').slice(0, 2000),
    releaseDate: (item.releaseDate || '').slice(0, 30),
    dueDate: (item.dueDate || '').slice(0, 30),
    order: Number(item.order) || 1,
    published: Boolean(item.published),
    createdBy: (item.createdBy || '').slice(0, 128),
    visibleFrom: visibleFromTs,
    ...(item.sessionId ? { sessionId: sanitizeId(item.sessionId) } : {}),
    ...(item.lessonCode ? { lessonCode: item.lessonCode.trim().slice(0, 64) } : {}),
    ...(item.topic ? { topic: item.topic.trim().slice(0, 100) } : {}),
    ...(item.assignedStudentIds && item.assignedStudentIds.length > 0
      ? { assignedStudentIds: item.assignedStudentIds.slice(0, 50) }
      : {}),
  });
  try {
    await setDoc(doc(db, 'lessonItems', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lessonItems/${cleanId}`);
  }
}

/**
 * One Source of Truth helper: whenever a LessonItem is created/edited in Lessons page or Teacher Portal,
 * automatically link/upsert it as a student-safe block in the matching ClassLessonDoc(s) with zero duplicates.
 */
export async function syncLessonItemToClassLessons(params: {
  item: LessonItem;
  cohorts: ClassCohort[];
  sessions: ClassSession[];
  existingClassLessons: ClassLessonDoc[];
  actor: { uid: string; email: string; role: string };
}): Promise<number> {
  const { item, cohorts, sessions, existingClassLessons, actor } = params;
  if (!item.published) return 0;

  const targetCohorts = item.classId
    ? cohorts.filter((c) => c.id === item.classId)
    : cohorts.filter(
        (c) =>
          isSameLevel(c.levelId, item.levelId) &&
          c.status !== 'Archived'
      );

  if (targetCohorts.length === 0) return 0;

  const shortCodeFromText = (() => {
    const combined = `${item.title || ''} ${item.topic || ''}`;
    const m = combined.match(/\b(\d+[A-D])\b/i);
    return m ? m[1].toUpperCase() : '';
  })();

  let syncedCount = 0;
  for (const cohort of targetCohorts) {
    const cohortSessions = sessions
      .filter((s) => s.classId === cohort.id && s.status !== 'Cancelled')
      .sort((a, b) => (a.sessionNumber || 0) - (b.sessionNumber || 0) || a.date.localeCompare(b.date));

    const matchedSession = item.lessonCode
      ? (item.sessionId
          ? cohortSessions.find(
              (s) =>
                s.id === item.sessionId &&
                (!s.lessonCode || s.lessonCode.toUpperCase() === item.lessonCode!.toUpperCase())
            )
          : undefined) ||
        cohortSessions.find(
          (s) => (s.lessonCode || '').toUpperCase() === item.lessonCode!.toUpperCase()
        )
      : (item.sessionId ? cohortSessions.find((s) => s.id === item.sessionId) : undefined) ||
        (shortCodeFromText
          ? cohortSessions.find((s) =>
              (s.lessonCode || '').toUpperCase().endsWith(`-${shortCodeFromText}`)
            )
          : undefined) ||
        cohortSessions.find((s) => Number(s.unitNumber || 0) === Number(item.unitNumber || 0)) ||
        cohortSessions[0];

    const resolvedLessonCode =
      item.lessonCode ||
      matchedSession?.lessonCode ||
      `${cohort.levelId}-U${String(item.unitNumber || 1).padStart(2, '0')}`;

    const existing = existingClassLessons.find(
      (cl) =>
        cl.classId === cohort.id &&
        (resolvedLessonCode
          ? (cl.lessonCode || '').toUpperCase() === resolvedLessonCode.toUpperCase()
          : Boolean(matchedSession?.id && cl.sessionId === matchedSession.id))
    );

    const newBlock = convertLessonItemToBlock(item, (existing?.blocks?.length || 0) + 1);
    const existingBlocks = existing?.blocks ? [...existing.blocks] : [];
    const normUrl = (item.url || '').trim().toLowerCase();
    const normTitle = (item.title || '').trim().toLowerCase();

    const dupIdx = existingBlocks.findIndex(
      (b) =>
        b.sourceItemId === item.id ||
        b.id === newBlock.id ||
        (normUrl && (b.url || '').trim().toLowerCase() === normUrl) ||
        (!normUrl && normTitle && (b.title || '').trim().toLowerCase() === normTitle && b.type === newBlock.type)
    );

    if (dupIdx >= 0) {
      existingBlocks[dupIdx] = {
        ...existingBlocks[dupIdx],
        ...newBlock,
        id: existingBlocks[dupIdx].id,
        order: existingBlocks[dupIdx].order || dupIdx + 1,
      };
    } else {
      existingBlocks.push(newBlock);
    }

    const structureMatch = getStructureItemByLessonCode(resolvedLessonCode);
    const canonicalUnitNumber =
      structureMatch?.unitNumber ||
      Math.max(1, Number(item.unitNumber) || matchedSession?.unitNumber || 1);
    const canonicalUnitTitle = getCanonicalEmpowerUnitTitle(
      cohort.levelId,
      canonicalUnitNumber,
      resolvedLessonCode
    );
    const canonicalLessonTitle = structureMatch
      ? `${structureMatch.shortLessonCode}: ${structureMatch.lessonName}`
      : existing?.title || matchedSession?.lessonTitle || matchedSession?.topic || item.title;

    const clId = sanitizeId(existing?.id || `cl_${cohort.id}_${resolvedLessonCode}`);
    await saveClassLesson({
      classLesson: {
        id: clId,
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId || item.levelId,
        unitNumber: canonicalUnitNumber,
        unitTitle: canonicalUnitTitle,
        lessonCode: resolvedLessonCode,
        masterLessonId: existing?.masterLessonId || resolvedLessonCode,
        sessionId: matchedSession?.id || existing?.sessionId,
        sessionNumber: matchedSession?.sessionNumber || existing?.sessionNumber,
        title: existing?.title || canonicalLessonTitle,
        summary: existing?.summary || '',
        skill: existing?.skill || 'Mixed',
        isCustomised: true,
        blocks: existingBlocks,
        teacherIds: cohort.teacherIds || [actor.uid],
        studentIds: cohort.studentIds || [],
        guardianIds: cohort.guardianIds || [],
        updatedByUid: actor.uid,
        updatedByName: actor.role === 'owner' ? 'Teacher Hein' : actor.email,
        createdAt: existing?.createdAt,
      },
      cohort,
      recordVersion: false,
      notifyStudents: true,
      actor,
    });
    syncedCount += 1;
  }
  return syncedCount;
}

/**
 * Syncs real student-visible blocks (such as Google Slides, PDFs, videos, audio, notes) from a
 * published Master Lesson in Content Studio (`contentTree`) into matching active classes'
 * `classLessons` so students see updates immediately even without a composite index on `contentTree`.
 * Never removes existing teacher-customised blocks in a class lesson.
 */
export async function syncPublishedMasterLessonToClassLessons(params: {
  lesson: ContentLessonDoc;
  cohorts: ClassCohort[];
  sessions: ClassSession[];
  existingClassLessons: ClassLessonDoc[];
  actor: { uid: string; email: string; role: string };
}): Promise<number> {
  const { lesson, cohorts, sessions, existingClassLessons, actor } = params;
  if (lesson.status !== 'published') return 0;

  const lessonCodeUpper = (lesson.lessonCode || '').trim().toUpperCase();
  if (!lessonCodeUpper) return 0;

  const syncableBlocks = (lesson.blocks || []).filter((b) => {
    if (!b || b.type === 'teacher_note' || b.visibilityWindow === 'hidden') return false;
    if (
      b.type === 'slides' ||
      b.type === 'video' ||
      b.type === 'audio' ||
      b.type === 'file' ||
      b.type === 'pdf' ||
      b.type === 'image' ||
      b.type === 'practice_website' ||
      b.type === 'practice_embed'
    ) {
      return Boolean((b.url || '').trim());
    }
    return false;
  });

  if (syncableBlocks.length === 0) return 0;

  const restrictedClassIds =
    (lesson.visibilityScope === 'selected_classes' || lesson.visibilityScope === 'chosen_classes') &&
    Array.isArray(lesson.assignedClassIds) &&
    lesson.assignedClassIds.length > 0
      ? new Set(lesson.assignedClassIds)
      : null;

  const targetCohorts = cohorts.filter(
    (c) =>
      c.status !== 'Archived' &&
      isSameLevel(c.levelId, lesson.levelId) &&
      (!restrictedClassIds || restrictedClassIds.has(c.id))
  );

  let syncedCount = 0;
  for (const cohort of targetCohorts) {
    const existing = existingClassLessons.find(
      (cl) =>
        cl.classId === cohort.id &&
        (cl.lessonCode || '').trim().toUpperCase() === lessonCodeUpper
    );
    const matchedSession = sessions.find(
      (s) =>
        s.classId === cohort.id &&
        s.status !== 'Cancelled' &&
        (s.lessonCode || '').trim().toUpperCase() === lessonCodeUpper
    );

    const mergedBlocks: LessonBlock[] = existing?.blocks ? [...existing.blocks] : [];
    let changed = false;
    for (const blk of syncableBlocks) {
      const normUrl = (blk.url || '').trim().toLowerCase();
      const idx = mergedBlocks.findIndex(
        (eb) =>
          eb.id === blk.id ||
          (normUrl && (eb.url || '').trim().toLowerCase() === normUrl)
      );
      if (idx >= 0) {
        const cur = mergedBlocks[idx];
        if (
          cur.title !== blk.title ||
          cur.url !== blk.url ||
          cur.caption !== blk.caption ||
          cur.visibilityWindow !== blk.visibilityWindow
        ) {
          mergedBlocks[idx] = { ...cur, ...blk, order: cur.order || idx + 1 };
          changed = true;
        }
      } else {
        mergedBlocks.push({ ...blk, order: mergedBlocks.length + 1 });
        changed = true;
      }
    }

    if (!changed && existing) continue;

    const structureMatch = getStructureItemByLessonCode(lessonCodeUpper);
    const canonicalUnitNumber =
      structureMatch?.unitNumber ||
      Math.max(1, Number(lesson.unitNumber) || matchedSession?.unitNumber || 1);
    const canonicalUnitTitle = getCanonicalEmpowerUnitTitle(
      cohort.levelId,
      canonicalUnitNumber,
      lessonCodeUpper
    );
    const clId = sanitizeId(existing?.id || `cl_${cohort.id}_${lessonCodeUpper}`);
    await saveClassLesson({
      classLesson: {
        id: clId,
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId || lesson.levelId,
        unitNumber: canonicalUnitNumber,
        unitTitle: existing?.unitTitle || canonicalUnitTitle,
        lessonCode: lessonCodeUpper,
        masterLessonId: lesson.id,
        sessionId: matchedSession?.id || existing?.sessionId,
        sessionNumber: matchedSession?.sessionNumber || existing?.sessionNumber,
        title: existing?.title || lesson.title,
        summary: existing?.summary || lesson.summary || '',
        skill: existing?.skill || lesson.skill || 'Mixed',
        isCustomised: Boolean(existing?.isCustomised),
        lastSyncedMasterAt: lesson.updatedAt || new Date().toISOString(),
        blocks: mergedBlocks,
        teacherIds: cohort.teacherIds || [actor.uid],
        studentIds: cohort.studentIds || [],
        guardianIds: cohort.guardianIds || [],
        updatedByUid: actor.uid,
        updatedByName: actor.role === 'owner' ? 'Teacher Hein' : actor.email,
        createdAt: existing?.createdAt,
      },
      cohort,
      recordVersion: false,
      notifyStudents: true,
      actor,
    });
    syncedCount += 1;
  }

  return syncedCount;
}

export async function deleteLessonItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'lessonItems', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `lessonItems/${id}`);
  }
}

/**
 * Section G: Save Practice Website postMessage progress into unitProgress/{studentId}_{levelId}_{unit}.
 * Preserves bestScorePct and firstCompletedAt!
 */
export async function recordPracticeUnitProgress(params: {
  student: UserProfile;
  levelId: string;
  classId: string;
  teacherIds: string[];
  message: PracticeUnitMessage;
}): Promise<UnitProgress> {
  const { student, levelId, classId, teacherIds, message } = params;
  const unitNum = Math.max(1, Math.min(50, Number(message.unit) || 1));
  const docId = sanitizeId(`${student.uid}_${levelId}_${unitNum}`);
  const now = new Date().toISOString();

  let existing: UnitProgress | null = null;
  try {
    const snap = await getDoc(doc(db, 'unitProgress', docId));
    if (snap.exists()) {
      existing = snap.data() as UnitProgress;
    }
  } catch {
    // Doc doesn't exist yet
  }

  const incomingScore = Math.max(0, Math.min(100, Number(message.scorePct) || 0));
  const incomingCompletion = Math.max(0, Math.min(100, Number(message.completionPct) || 0));
  const bestScorePct = existing ? Math.max(existing.bestScorePct, incomingScore) : incomingScore;
  const firstCompletedAt =
    existing?.firstCompletedAt || (incomingCompletion >= 100 ? now : '');

  const payload: UnitProgress = {
    id: docId,
    studentId: student.uid,
    studentName: student.displayName.slice(0, 120),
    guardianUid: student.guardianUid || '',
    levelId: sanitizeId(levelId),
    classId: sanitizeId(classId),
    teacherIds: teacherIds.slice(0, 5),
    unit: unitNum,
    unitTitle: (message.unitTitle || `Unit ${unitNum}`).slice(0, 180),
    done: Math.max(0, Number(message.done) || 0),
    correct: Math.max(0, Number(message.correct) || 0),
    total: Math.max(0, Number(message.total) || 0),
    completionPct: incomingCompletion,
    scorePct: incomingScore,
    bestScorePct,
    lessons: (message.lessons || []).slice(0, 40),
    code: (message.code || '').slice(0, 64),
    firstCompletedAt,
    sentAt: (message.sentAt || now).slice(0, 40),
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'unitProgress', docId), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `unitProgress/${docId}`);
  }
}

export async function saveSession(
  session: ClassSession,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): Promise<void> {
  const cleanId = sanitizeId(session.id || makeId('sess'));
  const payload = toFirestoreSessionPayload(
    {
      ...session,
      id: cleanId,
      classId: sanitizeId(session.classId),
      className: session.className.slice(0, 140),
      levelId: sanitizeId(session.levelId),
      teacherIds: session.teacherIds.slice(0, 5),
      studentIds: session.studentIds.slice(0, 50),
      guardianIds: (session.guardianIds || []).slice(0, 50),
      topic: session.topic.slice(0, 200),
      meetingUrl: (session.meetingUrl || '').slice(0, 500),
      lessonNotes: (session.lessonNotes || '').slice(0, 2000),
    },
    schoolTimeZone
  );
  try {
    await setDoc(doc(db, 'sessions', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sessions/${cleanId}`);
  }
}

export async function updateSessionNotes(sessionId: string, lessonNotes: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'sessions', sessionId), {
      lessonNotes: lessonNotes.slice(0, 2000),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sessions/${sessionId}`);
  }
}

/**
 * Section H: Student presses "Join class" -> auto-attendance (Present or Late).
 * Blocked if session starts > 15 minutes in the future or ended > 7 days ago.
 */
export async function recordStudentJoinAttendance(
  session: ClassSession,
  student: UserProfile
): Promise<AttendanceRecord> {
  const win = getSessionAttendanceWindowState(session);
  if (win.state === 'future') {
    throw new Error('Attendance opens 15 minutes before class starts.');
  }
  if (win.state === 'past_locked') {
    throw new Error('Attendance window closed (more than 7 days after session).');
  }

  const docId = sanitizeId(`${session.id}_${student.uid}`);
  const status = evaluateJoinAttendanceStatus(session.date, session.startTimeMmt);
  const now = new Date().toISOString();

  const record: AttendanceRecord = {
    id: docId,
    sessionId: session.id,
    classId: session.classId,
    className: session.className,
    studentId: student.uid,
    studentName: student.displayName.slice(0, 120),
    guardianUid: student.guardianUid || '',
    teacherIds: session.teacherIds.slice(0, 5),
    sessionDate: session.date,
    status,
    source: 'auto-join',
    joinedAt: now,
    confirmedByTeacher: false,
    hoursDeducted: false,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'attendance', docId), record);
    return record;
  } catch (error) {
    // Students have allow create only on attendance (not update). If they tap "Join class"
    // a second time for the same session, treat the existing check-in as already saved.
    const code = (error as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      try {
        const existingSnap = await getDoc(doc(db, 'attendance', docId));
        if (existingSnap.exists()) {
          const existing = existingSnap.data() as AttendanceRecord;
          if (existing.studentId === student.uid && existing.sessionId === session.id) {
            return { ...existing, id: existingSnap.id };
          }
        }
      } catch {
        // Fall through to standard error handler
      }
    }
    handleFirestoreError(error, OperationType.CREATE, `attendance/${docId}`);
  }
}

/**
 * Section H: Teacher confirms/edits attendance and automatically deducts hour-package balance once.
 * Enforces the [-15m, +7d] attendance window (with Owner-only override + required reason for past > 7d sessions).
 */
export async function saveTeacherAttendance(params: {
  session: ClassSession;
  student: { uid: string; displayName: string; guardianUid?: string };
  status: AttendanceStatus;
  existingRecord?: AttendanceRecord;
  enrollment?: Enrollment;
  overrideReason?: string;
  actor?: { uid: string; email: string; role: string };
}): Promise<AttendanceRecord> {
  const { session, student, status, existingRecord, enrollment, overrideReason, actor } = params;
  const win = getSessionAttendanceWindowState(session);

  if (win.state === 'future') {
    throw new Error('Attendance opens 15 min before class. Future session attendance cannot be recorded.');
  }

  const cleanReason = (overrideReason || '').trim().slice(0, 500);
  if (win.state === 'past_locked') {
    if (actor?.role !== 'owner') {
      throw new Error('Attendance window closed (7 days after class). Only the School Owner can override past attendance.');
    }
    if (cleanReason.length < 3) {
      throw new Error('Please enter a reason (at least 3 characters) to override past attendance.');
    }
  }

  const docId = sanitizeId(`${session.id}_${student.uid}`);
  const now = new Date().toISOString();

  const shouldDeductHours =
    Boolean(enrollment && (enrollment.hoursTotal || 0) > 0 && (enrollment.hoursRemaining || 0) > 0) &&
    (status === 'Present' || status === 'Late') &&
    !existingRecord?.hoursDeducted;

  const record: AttendanceRecord = stripUndefinedDeep({
    id: docId,
    sessionId: session.id,
    classId: session.classId,
    className: session.className,
    studentId: student.uid,
    studentName: student.displayName.slice(0, 120),
    guardianUid: student.guardianUid || existingRecord?.guardianUid || '',
    teacherIds: session.teacherIds.slice(0, 5),
    sessionDate: session.date,
    status,
    source: 'teacher-manual',
    joinedAt: existingRecord?.joinedAt || '',
    confirmedByTeacher: true,
    hoursDeducted: existingRecord?.hoursDeducted || shouldDeductHours,
    ...(cleanReason ? { overrideReason: cleanReason } : {}),
    updatedAt: now,
  });

  // Ensure the session doc in Firestore has startAtUtc as a Firestore Timestamp before writing attendance
  const sessionNeedsTimestampUpgrade =
    !(session.startAtUtc instanceof Timestamp) &&
    typeof (session.startAtUtc as { toDate?: unknown })?.toDate !== 'function';
  if (sessionNeedsTimestampUpgrade) {
    try {
      await setDoc(doc(db, 'sessions', session.id), toFirestoreSessionPayload(session));
    } catch {
      // Proceed to batch commit
    }
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'attendance', docId), record);

  if (shouldDeductHours && enrollment) {
    const nextHours = Math.max(0, Number(((enrollment.hoursRemaining || 0) - session.durationHours).toFixed(2)));
    batch.update(doc(db, 'enrollments', enrollment.id), {
      hoursRemaining: nextHours,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    if (win.state === 'past_locked' && actor) {
      await writeAuditLog(
        actor,
        'ATTENDANCE_OWNER_OVERRIDE',
        'attendance',
        docId,
        existingRecord?.status || 'None',
        `${student.displayName} · ${session.date} (${session.className}) -> ${status} · Reason: ${cleanReason}`
      );
    }
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `attendance/${docId}`);
  }
}

export async function confirmSessionAttendance(sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'sessions', sessionId), {
      attendanceConfirmed: true,
      status: 'Completed',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sessions/${sessionId}`);
  }
}

export async function inviteStaffOrUser(
  invite: Omit<RoleInvite, 'createdAt'>,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const cleanEmail = invite.email.trim().toLowerCase();
  const payload: RoleInvite = {
    ...invite,
    email: cleanEmail,
    displayName: (invite.displayName || '').slice(0, 120),
    linkedStudentId: (invite.linkedStudentId || '').slice(0, 128),
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'roles', cleanEmail), payload);
    await writeAuditLog(
      actor,
      'ROLE_INVITED',
      'role',
      cleanEmail,
      '',
      `Invited as ${invite.role}${invite.isVolunteer ? ' (Volunteer)' : ''}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `roles/${cleanEmail}`);
  }
}

export async function ownerUpdateUserRole(
  targetUser: UserProfile,
  newRole: UserRole,
  actor: { uid: string; email: string; role: string },
  extra?: { isVolunteer?: boolean; hourlyRateMmk?: number; linkedStudentId?: string }
): Promise<void> {
  const now = new Date().toISOString();
  const updatePayload: Partial<UserProfile> = {
    role: newRole,
    status: newRole === 'pending' ? 'Pending' : 'Active',
    updatedAt: now,
  };
  if (extra?.isVolunteer !== undefined) updatePayload.isVolunteer = extra.isVolunteer;
  if (extra?.hourlyRateMmk !== undefined) updatePayload.hourlyRateMmk = extra.hourlyRateMmk;
  if (extra?.linkedStudentId !== undefined) updatePayload.linkedStudentId = extra.linkedStudentId;

  try {
    await updateDoc(doc(db, 'users', targetUser.uid), updatePayload);
    await writeAuditLog(
      actor,
      'USER_ROLE_CHANGED',
      'user',
      targetUser.uid,
      targetUser.role,
      newRole
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function updateOwnProfile(
  uid: string,
  fields: { displayName: string; phoneTelegram: string; city: string; ageGroup: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: fields.displayName.trim().slice(0, 120),
      phoneTelegram: fields.phoneTelegram.trim().slice(0, 80),
      city: fields.city.trim().slice(0, 80),
      ageGroup: fields.ageGroup.trim().slice(0, 40),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserLocationTimeZone(
  uid: string,
  payload: {
    country: string;
    countryName: string;
    timeZone: string;
    timeZoneConfirmed?: boolean;
    city?: string;
  }
): Promise<void> {
  const updateBody: Record<string, unknown> = {
    country: payload.country.trim().toUpperCase().slice(0, 12),
    countryName: payload.countryName.trim().slice(0, 80),
    timeZone: normalizeTimeZone(payload.timeZone).slice(0, 64),
    timeZoneConfirmed: payload.timeZoneConfirmed ?? true,
    updatedAt: new Date().toISOString(),
  };
  if (payload.city !== undefined && payload.city.trim()) {
    updateBody.city = payload.city.trim().slice(0, 80);
  }
  try {
    await updateDoc(doc(db, 'users', uid), updateBody);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserLanguage(uid: string, language: 'en' | 'my'): Promise<void> {
  const cleanLang: 'en' | 'my' = language === 'my' ? 'my' : 'en';
  try {
    await updateDoc(doc(db, 'users', uid), {
      language: cleanLang,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveTranslationsSettings(
  settings: TranslationsSettings,
  actor?: { uid: string; email: string; role: string }
): Promise<TranslationsSettings> {
  const cleanOverrides: Record<string, string> = {};
  if (settings.overrides && typeof settings.overrides === 'object') {
    for (const [k, v] of Object.entries(settings.overrides)) {
      const cleanKey = k.trim().slice(0, 140);
      const cleanVal = typeof v === 'string' ? v.trim().slice(0, 2000) : '';
      if (cleanKey && cleanVal) {
        cleanOverrides[cleanKey] = cleanVal;
      }
    }
  }
  const payload: TranslationsSettings = {
    overrides: cleanOverrides,
    myanmarDigits: Boolean(settings.myanmarDigits),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'settings', 'translations'), payload);
    if (actor) {
      await writeAuditLog(
        actor,
        'TRANSLATIONS_UPDATED',
        'settings',
        'translations',
        '',
        `Updated ${Object.keys(cleanOverrides).length} Myanmar override(s), Myanmar digits: ${payload.myanmarDigits ? 'ON' : 'OFF'}`
      );
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/translations');
  }
}

export async function saveGeneralSettings(
  settings: GeneralSettings,
  actor?: { uid: string; email: string; role: string }
): Promise<GeneralSettings> {
  // Strictly pick only valid GeneralSettings keys allowed by firestore.rules isValidSettings()
  // so any stray/legacy keys loaded from Firestore never cause a hasOnly() rejection.
  const payload: GeneralSettings = {
    schoolName: (settings.schoolName || 'Heinfinity English').trim().slice(0, 140),
    tagline: (settings.tagline || 'Say it out loud.').trim().slice(0, 240),
    timezone: (settings.timezone || 'Asia/Yangon').trim().slice(0, 80),
    currency: (settings.currency || 'MMK').trim().slice(0, 16),
    allowedPracticeDomains: Array.isArray(settings.allowedPracticeDomains)
      ? settings.allowedPracticeDomains.map((d) => String(d).trim()).filter(Boolean).slice(0, 30)
      : [],
    ...(settings.setupChecklistDismissed !== undefined
      ? { setupChecklistDismissed: Boolean(settings.setupChecklistDismissed) }
      : {}),
    ...(Array.isArray(settings.customFieldDefinitions)
      ? { customFieldDefinitions: settings.customFieldDefinitions }
      : {}),
    ...(settings.internationalPaymentsEnabled !== undefined
      ? { internationalPaymentsEnabled: Boolean(settings.internationalPaymentsEnabled) }
      : {}),
    ...(Array.isArray(settings.internationalCurrencies)
      ? { internationalCurrencies: settings.internationalCurrencies }
      : {}),
    ...(Array.isArray(settings.internationalPaymentMethods)
      ? { internationalPaymentMethods: settings.internationalPaymentMethods }
      : {}),
    ...(settings.developerDemoEnabled !== undefined
      ? { developerDemoEnabled: Boolean(settings.developerDemoEnabled) }
      : {}),
    ...(typeof settings.activityRetentionDays === 'number'
      ? { activityRetentionDays: settings.activityRetentionDays }
      : {}),
    ...(settings.examPortalMode === 'off' ||
    settings.examPortalMode === 'test_students' ||
    settings.examPortalMode === 'on'
      ? { examPortalMode: settings.examPortalMode }
      : {}),
    ...(Array.isArray(settings.examPortalTestStudentIds)
      ? {
          examPortalTestStudentIds: settings.examPortalTestStudentIds
            .map((id) => String(id).trim())
            .filter(Boolean)
            .slice(0, 100),
        }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'settings', 'general'), payload);
    if (actor) {
      await writeAuditLog(
        actor,
        'GENERAL_SETTINGS_UPDATED',
        'settings',
        'general',
        '',
        `${payload.schoolName} (${payload.timezone})`
      ).catch(() => undefined);
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/general');
  }
}

export async function saveSecuritySettings(
  enabled: boolean,
  pinPlaintext: string | null,
  timeoutMinutes: number,
  existingHash?: string
): Promise<SecuritySettings> {
  const hash = pinPlaintext ? await sha256Hex(pinPlaintext) : existingHash || '';
  const payload: SecuritySettings = {
    adminPinEnabled: enabled,
    adminPinHash: hash,
    adminTimeoutMinutes: Math.max(5, Math.min(240, timeoutMinutes)),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'settings', 'security'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/security');
  }
}

export async function submitDataDeletionRequest(
  student: UserProfile,
  reason: string
): Promise<void> {
  const id = makeId('delreq');
  const req: DeletionRequest = {
    id,
    studentId: student.uid,
    studentEmail: student.email,
    reason: reason.trim().slice(0, 600),
    status: 'Pending',
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'deletionRequests', id), req);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `deletionRequests/${id}`);
  }
}

/**
 * Live Security Probe: used by Student self-test or Admin security checklist
 * to confirm Firestore rules deny unauthorized cross-student & admin reads.
 */
export async function runLiveIsolationProbe(
  otherStudentUid: string
): Promise<{
  otherUserBlocked: boolean;
  securitySettingsBlocked: boolean;
  auditLogBlocked: boolean;
  joinCodesListBlocked: boolean;
  quizKeysBlocked: boolean;
  questionBankBlocked: boolean;
  questionDraftsBlocked: boolean;
}> {
  const results = {
    otherUserBlocked: false,
    securitySettingsBlocked: false,
    auditLogBlocked: false,
    joinCodesListBlocked: false,
    quizKeysBlocked: false,
    questionBankBlocked: false,
    questionDraftsBlocked: false,
  };

  try {
    await getDoc(doc(db, 'users', otherStudentUid));
  } catch {
    results.otherUserBlocked = true;
  }

  try {
    await getDoc(doc(db, 'settings', 'security'));
  } catch {
    results.securitySettingsBlocked = true;
  }

  try {
    await getDocs(query(collection(db, 'auditLog'), where('entityType', '==', 'enrollment')));
  } catch {
    results.auditLogBlocked = true;
  }

  try {
    await getDocs(collection(db, 'joinCodes'));
  } catch {
    results.joinCodesListBlocked = true;
  }

  try {
    await getDocs(collection(db, 'quizKeys'));
  } catch {
    results.quizKeysBlocked = true;
  }

  try {
    await getDocs(collection(db, 'questionBank'));
  } catch {
    results.questionBankBlocked = true;
  }

  try {
    await getDocs(collection(db, 'questionDrafts'));
  } catch {
    results.questionDraftsBlocked = true;
  }

  return results;
}

// ==========================================
// Phase 2 & Part 5B: Quizzes, Tests, Question Bank, Drafts & Assessment
// ==========================================

export async function saveQuiz(
  quiz: Omit<Quiz, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string },
  actor: { uid: string; email: string; role: string }
): Promise<Quiz> {
  const cleanId = sanitizeId(quiz.id || makeId('quiz'));
  const now = new Date().toISOString();
  const payload: Quiz = {
    id: cleanId,
    levelId: sanitizeId(quiz.levelId),
    classId: quiz.classId ? sanitizeId(quiz.classId) : '',
    unitNumber: Math.max(0, Math.min(50, Number(quiz.unitNumber ?? 1))),
    skill: quiz.skill || 'Mixed',
    mode: quiz.mode || 'practice',
    title: quiz.title.trim().slice(0, 180),
    instructions: (quiz.instructions || '').trim().slice(0, 1000),
    questions: quiz.questions.slice(0, 80),
    maxScore: Math.max(1, Math.min(1000, Number(quiz.maxScore) || quiz.questions.length || 1)),
    timeLimitMode: quiz.timeLimitMode || (quiz.timeLimitMinutes ? 'quiz' : 'none'),
    timeLimitMinutes: quiz.timeLimitMinutes ? Math.max(0, Math.min(180, Number(quiz.timeLimitMinutes))) : 0,
    perQuestionSeconds: quiz.perQuestionSeconds ? Math.max(0, Math.min(600, Number(quiz.perQuestionSeconds))) : 0,
    shuffleQuestions: Boolean(quiz.shuffleQuestions),
    shuffleOptions: Boolean(quiz.shuffleOptions),
    displayMode: quiz.displayMode || 'one_per_page',
    attemptsAllowed: Math.max(0, Math.min(50, Number(quiz.attemptsAllowed) || 0)),
    openAt: (quiz.openAt || '').slice(0, 40),
    closeAt: (quiz.closeAt || '').slice(0, 40),
    assignedTarget: quiz.assignedTarget || (quiz.classId ? 'class' : 'level'),
    assignedGroupLabel: (quiz.assignedGroupLabel || '').slice(0, 100),
    assignedStudentIds: (quiz.assignedStudentIds || []).slice(0, 50),
    passingScorePct: Math.max(0, Math.min(100, Number(quiz.passingScorePct ?? 60))),
    showAnswersMode: quiz.showAnswersMode || 'after_submit',
    autoReleaseAiScores: Boolean(quiz.autoReleaseAiScores),
    // Part 7 rule: tests ALWAYS count toward gradebook; practice quizzes default OFF unless ticked
    countsTowardGrade: quiz.mode === 'test' ? true : Boolean(quiz.countsTowardGrade),
    resultsReleased: quiz.resultsReleased ?? (quiz.mode !== 'test'),
    versionLabel: (quiz.versionLabel || '').slice(0, 40),
    authorName: quiz.authorName || 'Teacher Hein',
    status: quiz.status || (quiz.published ? 'Approved' : 'Draft'),
    ...(quiz.lessonCode ? { lessonCode: quiz.lessonCode.slice(0, 64) } : {}),
    ...(quiz.practiceCode ? { practiceCode: quiz.practiceCode.slice(0, 80) } : {}),
    ...(quiz.practiceKind ? { practiceKind: quiz.practiceKind } : {}),
    ...(typeof quiz.starterBank === 'boolean' ? { starterBank: quiz.starterBank } : {}),
    ...(typeof quiz.editedByOwner === 'boolean' ? { editedByOwner: quiz.editedByOwner } : {}),
    ...(quiz.releaseModeByClass ? { releaseModeByClass: quiz.releaseModeByClass } : {}),
    ...(quiz.speakingMode ? { speakingMode: quiz.speakingMode } : {}),
    ...(quiz.speakingModeByClass ? { speakingModeByClass: quiz.speakingModeByClass } : {}),
    teacherIds: (quiz.teacherIds || [actor.uid]).slice(0, 5),
    published: Boolean(quiz.published),
    createdBy: quiz.createdBy || actor.uid,
    createdAt: quiz.createdAt || now,
    updatedAt: now,
  };

  const cleanPayload = stripUndefinedDeep(payload);
  const keyDoc = stripUndefinedDeep(extractQuizKeyDocument(cleanPayload));
  const batch = writeBatch(db);
  batch.set(doc(db, 'quizzes', cleanId), cleanPayload);
  batch.set(doc(db, 'quizKeys', cleanId), keyDoc);

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'QUIZ_SAVED',
      'quiz',
      cleanId,
      '',
      `${payload.title} (${payload.mode}, ${payload.questions.length} items, ${payload.levelId})`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `quizzes/${cleanId}`);
  }
}

export async function deleteQuiz(
  quizId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'quizzes', quizId));
  batch.delete(doc(db, 'quizKeys', quizId));
  try {
    await batch.commit();
    await writeAuditLog(actor, 'QUIZ_DELETED', 'quiz', quizId, quizId, '');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `quizzes/${quizId}`);
  }
}

export async function submitQuizAttempt(params: {
  attempt: Omit<QuizAttempt, 'id' | 'submittedAt'>;
  attemptId?: string;
  className?: string;
  countsTowardGrade?: boolean;
}): Promise<{ attempt: QuizAttempt; grade?: Grade }> {
  const now = new Date().toISOString();
  const attemptId = params.attemptId
    ? sanitizeId(params.attemptId).slice(0, 128)
    : makeId('qa');
  const derivedQuestionIds =
    Array.isArray(params.attempt.questionIds) && params.attempt.questionIds.length > 0
      ? params.attempt.questionIds
      : (params.attempt.answers || []).map((a) => a.questionId).filter(Boolean);

  // Build Firestore payload strictly matching isValidQuizAttempt hasOnly([...]).
  // Deliberately omit `questionIds` from the Firestore write so older deployed rules
  // (which predate `questionIds` in hasOnly) never reject student submissions; every reader
  // already derives questionIds from `answers.map(a => a.questionId)`.
  const cleanTeacherIds = safeList(params.attempt.teacherIds)
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .slice(0, 5);
  const safeQuizId = sanitizeId(params.attempt.quizId || 'practice') || 'practice';
  const safeStudentId = sanitizeId(params.attempt.studentId || '') || 'student';
  const safeClassId = params.attempt.classId
    ? (sanitizeId(params.attempt.classId).slice(0, 64) || 'general')
    : 'general';
  const safeLevelId = sanitizeId(params.attempt.levelId || 'B1') || 'B1';
  const basePayload: Record<string, unknown> = {
    id: attemptId,
    quizId: safeQuizId,
    quizTitle: ((params.attempt.quizTitle || '').trim() || 'Practice').slice(0, 180),
    studentId: safeStudentId,
    studentName: ((params.attempt.studentName || '').trim() || 'Student').slice(0, 120),
    guardianUid: (params.attempt.guardianUid || '').slice(0, 128),
    classId: safeClassId,
    levelId: safeLevelId,
    ...(typeof params.attempt.unitNumber === 'number' && Number.isFinite(params.attempt.unitNumber)
      ? { unitNumber: params.attempt.unitNumber }
      : {}),
    ...(params.attempt.lessonCode ? { lessonCode: String(params.attempt.lessonCode).slice(0, 64) } : {}),
    ...(params.attempt.skill ? { skill: String(params.attempt.skill).slice(0, 40) } : {}),
    ...(params.attempt.mode === 'practice' || params.attempt.mode === 'test'
      ? { mode: params.attempt.mode }
      : {}),
    ...(typeof params.attempt.attemptNo === 'number' && Number.isFinite(params.attempt.attemptNo)
      ? { attemptNo: params.attempt.attemptNo }
      : {}),
    teacherIds: cleanTeacherIds,
    answers: (params.attempt.answers || []).slice(0, 100),
    score: Math.max(0, Number(params.attempt.score) || 0),
    maxScore: Math.max(1, Number(params.attempt.maxScore) || 1),
    scorePct: Math.max(0, Math.min(100, Math.round(Number(params.attempt.scorePct) || 0))),
    timeTakenSeconds: Math.max(0, Math.round(Number(params.attempt.timeTakenSeconds) || 0)),
    ...(typeof params.attempt.stars === 'number' ? { stars: params.attempt.stars } : {}),
    ...(typeof params.attempt.starsEarned === 'number' ? { starsEarned: params.attempt.starsEarned } : {}),
    ...(typeof params.attempt.xpEarned === 'number' ? { xpEarned: params.attempt.xpEarned } : {}),
    ...(typeof params.attempt.teacherReviewNeeded === 'boolean'
      ? { teacherReviewNeeded: params.attempt.teacherReviewNeeded }
      : {}),
    ...(params.attempt.status &&
    ['Graded', 'Waiting for teacher', 'Released'].includes(params.attempt.status)
      ? { status: params.attempt.status }
      : {}),
    ...(params.attempt.optionalSpeakingStatus &&
    ['none', 'not_done', 'waiting_teacher', 'graded'].includes(params.attempt.optionalSpeakingStatus)
      ? { optionalSpeakingStatus: params.attempt.optionalSpeakingStatus }
      : {}),
    ...(typeof params.attempt.optionalSpeakingMaxScore === 'number'
      ? { optionalSpeakingMaxScore: params.attempt.optionalSpeakingMaxScore }
      : {}),
    ...(params.attempt.isDemoPart7 ? { isDemoPart7: true } : {}),
    submittedAt: now,
  };

  const attempt: QuizAttempt = {
    ...(basePayload as unknown as QuizAttempt),
    questionIds: Array.from(new Set(derivedQuestionIds)).slice(0, 100),
  };

  const cleanAttempt = stripUndefinedDeep(basePayload);
  const attemptRef = doc(db, 'quizAttempts', attemptId);
  const batch = writeBatch(db);
  batch.set(attemptRef, cleanAttempt);

  try {
    // Create directly — never call getDoc before creating a new attempt
    await batch.commit();
    recordSessionWriteUnits(estimatePayloadWriteUnits(cleanAttempt), 'quizAttempts:submit');
    return { attempt };
  } catch (error) {
    const errCode = (error as { code?: string })?.code || '';
    const isPermErr =
      errCode === 'permission-denied' ||
      /missing or insufficient permissions|permission-denied/i.test(
        error instanceof Error ? error.message : String(error || '')
      );

    // 1) Idempotent retry safeguard: if the first attempt already committed before a network drop,
    // a student retry on the same attemptId hits allow-update denial; return the saved record cleanly.
    if (params.attemptId && isPermErr) {
      try {
        const existingSnap = await getDoc(attemptRef);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data() as QuizAttempt;
          if (
            existingData.studentId === attempt.studentId &&
            existingData.quizId === attempt.quizId
          ) {
            return { attempt: { ...existingData, id: existingSnap.id } };
          }
        }
      } catch {
        // Doc does not exist yet (get rule requires existing().studentId) — proceed to compatibility fallback
      }
    }

    // 2) Compatibility fallback for older deployed rules that may not allow newer optional fields
    if (isPermErr) {
      const compatPayload: Record<string, unknown> = { ...cleanAttempt };
      delete compatPayload.optionalSpeakingStatus;
      delete compatPayload.optionalSpeakingMaxScore;
      try {
        const compatBatch = writeBatch(db);
        compatBatch.set(attemptRef, compatPayload);
        await compatBatch.commit();
        return { attempt };
      } catch {
        // Minimal core schema fallback (strictly required keys only)
        const minimalPayload: Record<string, unknown> = {
          id: cleanAttempt.id,
          quizId: cleanAttempt.quizId,
          quizTitle: cleanAttempt.quizTitle,
          studentId: cleanAttempt.studentId,
          studentName: cleanAttempt.studentName,
          guardianUid: cleanAttempt.guardianUid || '',
          classId: cleanAttempt.classId || 'general',
          levelId: cleanAttempt.levelId,
          teacherIds: cleanAttempt.teacherIds || [],
          answers: cleanAttempt.answers || [],
          score: cleanAttempt.score,
          maxScore: cleanAttempt.maxScore,
          scorePct: cleanAttempt.scorePct,
          timeTakenSeconds: cleanAttempt.timeTakenSeconds,
          submittedAt: cleanAttempt.submittedAt,
        };
        try {
          const minBatch = writeBatch(db);
          minBatch.set(attemptRef, minimalPayload);
          await minBatch.commit();
          return { attempt };
        } catch (minErr) {
          handleFirestoreError(minErr, OperationType.CREATE, `quizAttempts/${attemptId}`);
        }
      }
    }

    handleFirestoreError(error, OperationType.CREATE, `quizAttempts/${attemptId}`);
  }
}

/**
 * Student homework/writing/speaking/short-answer submission.
 * Strictly omits score & approvedFeedback keys per Firestore rules.
 * Accepts an optional caller-generated `id` so double-clicks or retries update the same document.
 */
export async function createSubmission(
  sub: Omit<
    Submission,
    'id' | 'status' | 'score' | 'approvedFeedback' | 'markedBy' | 'gradedAt' | 'rubricScores' | 'submittedAt'
  > & { id?: string }
): Promise<Submission> {
  const id = sub.id ? sanitizeId(sub.id).slice(0, 128) : makeId('sub');
  const now = new Date().toISOString();
  const allowedAssessmentTypes: Submission['assessmentType'][] = [
    'Weekly Reflection',
    'Weekly Assignment',
    'Writing',
    'Speaking',
    'Homework',
    'Short Answer',
  ];
  const safeAssessmentType = allowedAssessmentTypes.includes(sub.assessmentType)
    ? sub.assessmentType
    : 'Homework';
  const cleanSubTeacherIds = safeList(sub.teacherIds)
    .filter((tid): tid is string => typeof tid === 'string' && tid.trim().length > 0)
    .slice(0, 5);
  const payload: Submission = {
    id,
    ...(sub.homeworkId ? { homeworkId: sanitizeId(sub.homeworkId) } : {}),
    studentId: sanitizeId(sub.studentId),
    studentName: ((sub.studentName || '').trim() || 'Student').slice(0, 120),
    guardianUid: (sub.guardianUid || '').slice(0, 128),
    classId: sanitizeId(sub.classId || 'general').slice(0, 64) || 'general',
    className: ((sub.className || '').trim() || 'General').slice(0, 140),
    levelId: sanitizeId(sub.levelId || 'B1') || 'B1',
    teacherIds: cleanSubTeacherIds,
    assessmentType: safeAssessmentType,
    title: ((sub.title || '').trim() || 'Submission').slice(0, 180),
    contentText: (sub.contentText || '').trim().slice(0, 10000),
    wordCount: Math.max(0, Number(sub.wordCount) || 0),
    linkUrl: (sub.linkUrl || '').trim().slice(0, 250000),
    ...(sub.attachmentUrl ? { attachmentUrl: sub.attachmentUrl.trim().slice(0, 2000) } : {}),
    ...(sub.attachmentName ? { attachmentName: sub.attachmentName.trim().slice(0, 200) } : {}),
    ...(sub.attachmentMime ? { attachmentMime: sub.attachmentMime.trim().slice(0, 120) } : {}),
    ...(typeof sub.isLate === 'boolean' ? { isLate: sub.isLate } : {}),
    status: 'Submitted',
    rubricType: sub.rubricType || (safeAssessmentType === 'Speaking' ? 'speaking' : 'writing'),
    maxScore: Math.max(1, Math.min(500, Number(sub.maxScore) || 20)),
    ...(sub.quizId ? { quizId: sanitizeId(sub.quizId) } : {}),
    ...(sub.questionId ? { questionId: sanitizeId(sub.questionId) } : {}),
    ...(typeof sub.unitNumber === 'number' && Number.isFinite(sub.unitNumber)
      ? { unitNumber: sub.unitNumber }
      : {}),
    ...(sub.lessonCode ? { lessonCode: String(sub.lessonCode).slice(0, 64) } : {}),
    ...(typeof sub.isOptional === 'boolean' ? { isOptional: sub.isOptional } : {}),
    submittedAt: now,
  };
  const subRef = doc(db, 'submissions', id);
  const cleanPayload = stripUndefinedDeep(payload);
  try {
    // Create directly — never call getDoc before creating a new submission
    await setDoc(subRef, cleanPayload);
    recordSessionWriteUnits(estimatePayloadWriteUnits(cleanPayload), 'submissions:create');
    return payload;
  } catch (error) {
    const errCode = (error as { code?: string })?.code || '';
    const isPermErr =
      errCode === 'permission-denied' ||
      /missing or insufficient permissions|permission-denied/i.test(
        error instanceof Error ? error.message : String(error || '')
      );

    // 1) Idempotent retry safeguard if this submissionId was already saved earlier
    if (sub.id && isPermErr) {
      try {
        const existingSnap = await getDoc(subRef);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data() as Submission;
          if (existingData.studentId === payload.studentId) {
            return { ...existingData, id: existingSnap.id };
          }
        }
      } catch {
        // Doc does not exist yet — proceed to compatibility fallback
      }
    }

    // 2) Compatibility fallback if deployed rules do not yet include newer optional fields
    if (isPermErr) {
      const compatPayload = { ...cleanPayload } as Record<string, unknown>;
      delete compatPayload.isOptional;
      try {
        await setDoc(subRef, compatPayload);
        return payload;
      } catch {
        // Minimal core schema fallback
        const minimalSub: Record<string, unknown> = {
          id: cleanPayload.id,
          studentId: cleanPayload.studentId,
          studentName: cleanPayload.studentName,
          guardianUid: cleanPayload.guardianUid || '',
          classId: cleanPayload.classId,
          className: cleanPayload.className,
          levelId: cleanPayload.levelId,
          teacherIds: cleanPayload.teacherIds || [],
          assessmentType: cleanPayload.assessmentType,
          title: cleanPayload.title,
          contentText: cleanPayload.contentText || '',
          wordCount: cleanPayload.wordCount || 0,
          linkUrl: cleanPayload.linkUrl || '',
          status: 'Submitted',
          maxScore: cleanPayload.maxScore,
          submittedAt: cleanPayload.submittedAt,
        };
        try {
          await setDoc(subRef, minimalSub);
          return payload;
        } catch {
          // Fall through to standard error handler
        }
      }
    }

    handleFirestoreError(error, OperationType.CREATE, `submissions/${id}`);
  }
}

export async function resubmitHomeworkSubmission(params: {
  submissionId: string;
  contentText: string;
  wordCount: number;
  linkUrl?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentMime?: string;
  isLate?: boolean;
}): Promise<void> {
  const cleanId = sanitizeId(params.submissionId);
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    contentText: (params.contentText || '').trim().slice(0, 10000),
    wordCount: Math.max(0, Number(params.wordCount) || 0),
    linkUrl: (params.linkUrl || '').trim().slice(0, 250000),
    submittedAt: now,
    resubmittedAt: now,
    ...(typeof params.isLate === 'boolean' ? { isLate: params.isLate } : {}),
  };
  if (params.attachmentUrl !== undefined) {
    patch.attachmentUrl = params.attachmentUrl.trim().slice(0, 2000);
  }
  if (params.attachmentName !== undefined) {
    patch.attachmentName = params.attachmentName.trim().slice(0, 200);
  }
  if (params.attachmentMime !== undefined) {
    patch.attachmentMime = params.attachmentMime.trim().slice(0, 120);
  }
  try {
    await updateDoc(doc(db, 'submissions', cleanId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `submissions/${cleanId}`);
  }
}

export async function markSubmissionFeedbackRead(submissionId: string): Promise<void> {
  const cleanId = sanitizeId(submissionId);
  try {
    await updateDoc(doc(db, 'submissions', cleanId), {
      feedbackReadAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `submissions/${cleanId}`);
  }
}

/**
 * Teacher approves & publishes a marked submission (with teacher-edited feedback, corrections, audio feedback & rubric scores).
 * Automatically writes a corresponding Gradebook entry + AuditLog + student notification.
 */
export async function gradeSubmission(params: {
  submission: Submission;
  rubricScores?: Record<string, number>;
  score: number;
  maxScore: number;
  approvedFeedback: string;
  corrections?: string;
  audioFeedbackUrl?: string;
  isEdit?: boolean;
  actor: { uid: string; email: string; role: string };
}): Promise<{ updatedSubmission: Submission; grade: Grade }> {
  const {
    submission,
    rubricScores,
    score,
    maxScore,
    approvedFeedback,
    corrections,
    audioFeedbackUrl,
    isEdit = false,
    actor,
  } = params;
  const now = new Date().toISOString();
  const safeMax = Math.max(1, Math.min(500, Number(maxScore) || 20));
  const safeScore = Math.max(0, Math.min(safeMax, Number(score) || 0));
  const scorePct = Math.round((safeScore / safeMax) * 100);
  const cleanFeedback = approvedFeedback.trim().slice(0, 4000);
  const cleanCorrections = (corrections || '').trim().slice(0, 4000);
  const cleanAudioFeedbackUrl = (audioFeedbackUrl || '').trim().slice(0, 2000);

  const updatedSubmission: Submission = {
    ...submission,
    status: 'Graded',
    rubricScores: rubricScores || {},
    score: safeScore,
    scorePct,
    maxScore: safeMax,
    approvedFeedback: cleanFeedback,
    ...(cleanCorrections ? { corrections: cleanCorrections } : {}),
    ...(cleanAudioFeedbackUrl ? { audioFeedbackUrl: cleanAudioFeedbackUrl } : {}),
    markedBy: actor.uid,
    gradedAt: now,
  };

  const gradeId = sanitizeId(`grd_sub_${submission.id}`);
  const assessmentType =
    submission.assessmentType === 'Speaking'
      ? 'Speaking'
      : submission.assessmentType === 'Writing'
        ? 'Writing'
        : submission.assessmentType === 'Weekly Reflection'
          ? 'Weekly Reflection'
          : 'Weekly Assignment';

  const grade: Grade = {
    id: gradeId,
    studentId: submission.studentId,
    studentName: submission.studentName,
    guardianUid: submission.guardianUid || '',
    classId: submission.classId,
    className: submission.className,
    levelId: submission.levelId,
    teacherIds: submission.teacherIds.slice(0, 5),
    category: 'continuous',
    assessmentType,
    title: submission.title.slice(0, 180),
    score: safeScore,
    maxScore: safeMax,
    scorePct,
    rubricScores: rubricScores || {},
    feedback: cleanFeedback,
    recordedBy: actor.uid,
    recordedAt: now,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.update(
    doc(db, 'submissions', submission.id),
    stripUndefinedDeep({
      status: 'Graded',
      rubricType: submission.rubricType || 'writing',
      rubricScores: rubricScores || {},
      score: safeScore,
      scorePct,
      maxScore: safeMax,
      approvedFeedback: cleanFeedback,
      ...(cleanCorrections ? { corrections: cleanCorrections } : {}),
      ...(cleanAudioFeedbackUrl ? { audioFeedbackUrl: cleanAudioFeedbackUrl } : {}),
      markedBy: actor.uid,
      gradedAt: now,
    })
  );
  batch.set(doc(db, 'grades', gradeId), grade);

  // Send in-app notification to the student when their work is returned (or updated)
  const notifId = makeId('notif');
  const notif: AppNotification = {
    id: notifId,
    recipientUid: sanitizeId(submission.studentId),
    type: 'grade_posted',
    title: isEdit
      ? `${submission.homeworkId ? 'Homework' : submission.assessmentType} mark updated: ${safeScore}/${safeMax}`
      : `${submission.homeworkId ? 'Homework' : submission.assessmentType} returned: ${safeScore}/${safeMax}`,
    body: cleanFeedback
      ? `${submission.title} received ${safeScore}/${safeMax} (${scorePct}%). ${cleanFeedback.slice(0, 220)}`
      : `${submission.title} received ${safeScore}/${safeMax} (${scorePct}%).`,
    linkPath: submission.homeworkId
      ? `/app/homework?homeworkId=${encodeURIComponent(submission.homeworkId)}`
      : '/app?tab=results',
    read: false,
    createdAt: now,
  };
  batch.set(doc(db, 'notifications', notifId), notif);

  try {
    await batch.commit();

    // Keep linked QuizAttempt status in sync so returning a Submission updates the linked attempt too
    if (submission.quizId && submission.studentId) {
      try {
        const qaSnap = await getDocs(
          query(
            collection(db, 'quizAttempts'),
            where('studentId', '==', submission.studentId),
            where('quizId', '==', submission.quizId)
          )
        );
        for (const qaDoc of qaSnap.docs) {
          const qa = qaDoc.data() as QuizAttempt;
          const needsUpdate =
            isEdit ||
            qa.status === 'Waiting for teacher' ||
            qa.optionalSpeakingStatus === 'waiting_teacher' ||
            qa.teacherReviewNeeded === true;
          if (!needsUpdate) continue;
          const nextAnswers = (Array.isArray(qa.answers) ? qa.answers : []).map((ans) => {
            const matchesQuestion =
              !submission.questionId || ans.questionId === submission.questionId;
            if (
              matchesQuestion &&
              (ans.status === 'Waiting for teacher' || ans.needsTeacherReview || (isEdit && ans.status === 'Approved'))
            ) {
              return stripUndefinedDeep({
                ...ans,
                status: 'Approved' as const,
                needsTeacherReview: false,
                teacherScore: safeScore,
                teacherComment: cleanFeedback.slice(0, 600),
              });
            }
            return ans;
          });
          const stillWaiting = nextAnswers.some(
            (ans) => !ans.skipped && (ans.status === 'Waiting for teacher' || ans.needsTeacherReview)
          );
          const isSpeakingSub =
            submission.assessmentType === 'Speaking' || submission.rubricType === 'speaking';
          await updateDoc(
            doc(db, 'quizAttempts', qa.id),
            stripUndefinedDeep({
              answers: nextAnswers,
              teacherReviewNeeded: stillWaiting,
              status: stillWaiting ? 'Waiting for teacher' : 'Graded',
              ...(isSpeakingSub
                ? {
                    optionalSpeakingStatus: 'graded',
                    optionalSpeakingScore: safeScore,
                    optionalSpeakingMaxScore: safeMax,
                  }
                : {}),
              manualOverrideReason: cleanFeedback.slice(0, 500),
              overriddenBy: actor.email,
              overriddenAt: now,
            })
          );
        }
      } catch {
        // Non-blocking sync if teacher lacks scope on an old attempt doc
      }
    }

    await writeAuditLog(
      actor,
      isEdit ? 'SUBMISSION_GRADE_UPDATED' : 'SUBMISSION_GRADED',
      'grade',
      gradeId,
      submission.status,
      `${submission.studentName} · ${submission.title}: ${safeScore}/${safeMax} (${scorePct}%)`
    );
    return { updatedSubmission, grade };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `submissions/${submission.id}`);
  }
}

export async function gradeQuizAttemptReview(params: {
  attempt: QuizAttempt;
  className?: string;
  rubricType?: 'writing' | 'speaking';
  rubricScores?: Record<string, number>;
  score: number;
  maxScore: number;
  approvedFeedback: string;
  isEdit?: boolean;
  actor: { uid: string; email: string; role: string };
}): Promise<{ updatedAttempt: QuizAttempt; grade: Grade }> {
  const {
    attempt,
    className,
    rubricType,
    rubricScores,
    score,
    maxScore,
    approvedFeedback,
    isEdit = false,
    actor,
  } = params;
  const now = new Date().toISOString();
  const safeMax = Math.max(1, Math.min(500, Number(maxScore) || 20));
  const safeScore = Math.max(0, Math.min(safeMax, Number(score) || 0));
  const scorePct = Math.round((safeScore / safeMax) * 100);
  const cleanFeedback = approvedFeedback.trim().slice(0, 4000);
  const isSpeaking =
    rubricType === 'speaking' ||
    attempt.optionalSpeakingStatus === 'waiting_teacher' ||
    attempt.optionalSpeakingStatus === 'graded' ||
    attempt.skill === 'Speaking';

  const nextAnswers = (Array.isArray(attempt.answers) ? attempt.answers : []).map((ans) => {
    const isTargetAnswer =
      !ans.skipped &&
      (ans.status === 'Waiting for teacher' ||
        ans.needsTeacherReview === true ||
        (isEdit && ans.status === 'Approved') ||
        ans.skill === 'Speaking' ||
        ans.skill === 'Writing' ||
        (ans.userAnswer || '').startsWith('data:audio/'));
    if (!isTargetAnswer) return ans;
    return stripUndefinedDeep({
      ...ans,
      status: 'Approved' as const,
      needsTeacherReview: false,
      teacherScore: safeScore,
      teacherComment: cleanFeedback.slice(0, 600),
    });
  });

  const updatedAttempt: QuizAttempt = {
    ...attempt,
    answers: nextAnswers,
    teacherReviewNeeded: false,
    status: 'Graded',
    ...(isSpeaking
      ? {
          optionalSpeakingStatus: 'graded' as const,
          optionalSpeakingScore: safeScore,
          optionalSpeakingMaxScore: safeMax,
        }
      : {}),
    manualOverrideReason: cleanFeedback.slice(0, 500),
    overriddenBy: actor.email,
    overriddenAt: now,
  };

  const gradeId = sanitizeId(`grd_qa_${attempt.id}`);
  const grade: Grade = {
    id: gradeId,
    studentId: attempt.studentId,
    studentName: attempt.studentName,
    guardianUid: attempt.guardianUid || '',
    classId: attempt.classId || 'general',
    className: (className || `Level ${attempt.levelId}`).slice(0, 140),
    levelId: attempt.levelId,
    teacherIds: (attempt.teacherIds || [actor.uid]).slice(0, 5),
    category: 'continuous',
    assessmentType: isSpeaking ? 'Speaking' : 'Writing',
    title: attempt.quizTitle.slice(0, 180),
    score: safeScore,
    maxScore: safeMax,
    scorePct,
    rubricScores: rubricScores || {},
    feedback: cleanFeedback,
    recordedBy: actor.uid,
    recordedAt: now,
    updatedAt: now,
  };

  const notifId = makeId('notif');
  const notif: AppNotification = {
    id: notifId,
    recipientUid: sanitizeId(attempt.studentId),
    type: 'grade_posted',
    title: isEdit
      ? `${isSpeaking ? 'Speaking' : 'Writing'} mark updated: ${safeScore}/${safeMax}`
      : `${isSpeaking ? 'Speaking' : 'Writing'} returned: ${safeScore}/${safeMax}`,
    body: cleanFeedback
      ? `${attempt.quizTitle} received ${safeScore}/${safeMax} (${scorePct}%). ${cleanFeedback.slice(0, 220)}`
      : `${attempt.quizTitle} received ${safeScore}/${safeMax} (${scorePct}%).`,
    linkPath: '/app?tab=results',
    read: false,
    createdAt: now,
  };

  const batch = writeBatch(db);
  batch.update(
    doc(db, 'quizAttempts', attempt.id),
    stripUndefinedDeep({
      answers: nextAnswers,
      teacherReviewNeeded: false,
      status: 'Graded',
      ...(isSpeaking
        ? {
            optionalSpeakingStatus: 'graded',
            optionalSpeakingScore: safeScore,
            optionalSpeakingMaxScore: safeMax,
          }
        : {}),
      manualOverrideReason: cleanFeedback.slice(0, 500),
      overriddenBy: actor.email,
      overriddenAt: now,
    })
  );
  batch.set(doc(db, 'grades', gradeId), grade);
  batch.set(doc(db, 'notifications', notifId), notif);

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      isEdit ? 'QUIZ_REVIEW_UPDATED' : 'QUIZ_REVIEW_APPROVED',
      'quizAttempt',
      attempt.id,
      attempt.status || 'Waiting for teacher',
      `${attempt.studentName} · ${attempt.quizTitle}: ${safeScore}/${safeMax} (${scorePct}%)`
    );
    return { updatedAttempt, grade };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `quizAttempts/${attempt.id}`);
  }
}

export interface MarkingSubmissionsPageResult {
  items: Submission[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  failed: boolean;
}

export async function fetchMarkingSubmissionsPage(options: {
  status: 'Submitted' | 'Graded';
  teacherUid?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<MarkingSubmissionsPageResult> {
  const pageSize = Math.max(1, Math.min(50, options.pageSize ?? 25));
  const { status, teacherUid, cursor = null } = options;

  const runPaged = async (useStatusWhere: boolean) => {
    const constraints = [];
    if (teacherUid) constraints.push(where('teacherIds', 'array-contains', teacherUid));
    if (useStatusWhere) constraints.push(where('status', '==', status));
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(pageSize + 1));
    const snap = await getDocs(query(collection(db, 'submissions'), ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const allItems = pageDocs.map((d) => d.data() as Submission);
    const items = useStatusWhere ? allItems : allItems.filter((s) => s.status === status);
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    return { items, lastDoc, hasMore, failed: false };
  };

  try {
    return await runPaged(true);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (teacherUid && code === 'failed-precondition') {
      try {
        return await runPaged(false);
      } catch {
        return { items: [], lastDoc: null, hasMore: false, failed: true };
      }
    }
    return { items: [], lastDoc: null, hasMore: false, failed: true };
  }
}

export interface MarkingQuizAttemptsPageResult {
  items: QuizAttempt[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  failed: boolean;
}

export async function fetchMarkingQuizAttemptsPage(options: {
  mode: 'pending' | 'graded';
  teacherUid?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<MarkingQuizAttemptsPageResult> {
  const pageSize = Math.max(1, Math.min(50, options.pageSize ?? 25));
  const { mode, teacherUid, cursor = null } = options;

  try {
    if (mode === 'pending' && !teacherUid) {
      const qMain = cursor
        ? query(
            collection(db, 'quizAttempts'),
            where('status', '==', 'Waiting for teacher'),
            startAfter(cursor),
            limit(pageSize + 1)
          )
        : query(
            collection(db, 'quizAttempts'),
            where('status', '==', 'Waiting for teacher'),
            limit(pageSize + 1)
          );
      const [mainSnap, optSnap] = await Promise.all([
        getDocs(qMain),
        !cursor
          ? getDocs(
              query(
                collection(db, 'quizAttempts'),
                where('optionalSpeakingStatus', '==', 'waiting_teacher'),
                limit(pageSize)
              )
            ).catch(() => null)
          : Promise.resolve(null),
      ]);
      const hasMore = mainSnap.docs.length > pageSize;
      const pageDocs = hasMore ? mainSnap.docs.slice(0, pageSize) : mainSnap.docs;
      const merged = new Map<string, QuizAttempt>();
      pageDocs.forEach((d) => {
        const qa = d.data() as QuizAttempt;
        if (qa?.id) merged.set(qa.id, qa);
      });
      if (optSnap) {
        optSnap.docs.forEach((d) => {
          const qa = d.data() as QuizAttempt;
          if (qa?.id && !merged.has(qa.id)) merged.set(qa.id, qa);
        });
      }
      const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
      return { items: Array.from(merged.values()), lastDoc, hasMore, failed: false };
    }

    const constraints = [];
    if (teacherUid) {
      constraints.push(where('teacherIds', 'array-contains', teacherUid));
    } else if (mode === 'graded') {
      constraints.push(where('status', '==', 'Graded'));
    }
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(pageSize + 1));

    const snap = await getDocs(query(collection(db, 'quizAttempts'), ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = pageDocs.map((d) => d.data() as QuizAttempt);
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    return { items, lastDoc, hasMore, failed: false };
  } catch {
    return { items: [], lastDoc: null, hasMore: false, failed: true };
  }
}

export interface MarkingServerCounts {
  pendingSubmissions: number | null;
  gradedSubmissions: number | null;
  pendingAttempts: number | null;
  confirmed: boolean;
}

export async function fetchMarkingQueueServerCounts(options?: {
  teacherUid?: string;
}): Promise<MarkingServerCounts> {
  const teacherUid = options?.teacherUid;
  try {
    const { getCountFromServer } = await import('firebase/firestore');
    if (teacherUid) {
      const [subPendingRes, subGradedRes] = await Promise.all([
        getCountFromServer(
          query(
            collection(db, 'submissions'),
            where('teacherIds', 'array-contains', teacherUid),
            where('status', '==', 'Submitted')
          )
        ).catch(() => null),
        getCountFromServer(
          query(
            collection(db, 'submissions'),
            where('teacherIds', 'array-contains', teacherUid),
            where('status', '==', 'Graded')
          )
        ).catch(() => null),
      ]);
      return {
        pendingSubmissions: subPendingRes ? subPendingRes.data().count : null,
        gradedSubmissions: subGradedRes ? subGradedRes.data().count : null,
        pendingAttempts: null,
        confirmed: Boolean(subPendingRes || subGradedRes),
      };
    }

    const [subPending, subGraded, qaWaiting] = await Promise.all([
      getCountFromServer(query(collection(db, 'submissions'), where('status', '==', 'Submitted'))),
      getCountFromServer(query(collection(db, 'submissions'), where('status', '==', 'Graded'))),
      getCountFromServer(
        query(collection(db, 'quizAttempts'), where('status', '==', 'Waiting for teacher'))
      ),
    ]);
    return {
      pendingSubmissions: subPending.data().count,
      gradedSubmissions: subGraded.data().count,
      pendingAttempts: qaWaiting.data().count,
      confirmed: true,
    };
  } catch {
    return {
      pendingSubmissions: null,
      gradedSubmissions: null,
      pendingAttempts: null,
      confirmed: false,
    };
  }
}

export async function saveGrade(
  grade: Omit<Grade, 'id' | 'scorePct' | 'recordedAt' | 'updatedAt'> & {
    id?: string;
    recordedAt?: string;
  },
  actor: { uid: string; email: string; role: string },
  previousScoreLabel = ''
): Promise<Grade> {
  const cleanId = sanitizeId(grade.id || makeId('grd'));
  const now = new Date().toISOString();
  const safeMax = Math.max(1, Math.min(100, Number(grade.maxScore) || 100));
  const safeScore = Math.max(0, Math.min(safeMax, Number(grade.score) || 0));
  const scorePct = Math.round((safeScore / safeMax) * 100);

  const payload: Grade = {
    id: cleanId,
    studentId: sanitizeId(grade.studentId),
    studentName: grade.studentName.slice(0, 120),
    guardianUid: grade.guardianUid || '',
    classId: sanitizeId(grade.classId),
    className: (grade.className || '').slice(0, 140),
    levelId: sanitizeId(grade.levelId),
    teacherIds: grade.teacherIds.slice(0, 5),
    category: grade.category,
    assessmentType: grade.assessmentType,
    title: grade.title.trim().slice(0, 180),
    score: safeScore,
    maxScore: safeMax,
    scorePct,
    ...(grade.skillBreakdown ? { skillBreakdown: grade.skillBreakdown } : {}),
    ...(grade.rubricScores ? { rubricScores: grade.rubricScores } : {}),
    feedback: (grade.feedback || '').trim().slice(0, 4000),
    recordedBy: actor.uid,
    recordedAt: grade.recordedAt || now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'grades', cleanId), payload);
    await writeAuditLog(
      actor,
      grade.id ? 'GRADE_UPDATED' : 'GRADE_CREATED',
      'grade',
      cleanId,
      previousScoreLabel,
      `${payload.studentName} · ${payload.title}: ${safeScore}/${safeMax} (${scorePct}%)`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `grades/${cleanId}`);
  }
}

export async function deleteGrade(
  grade: Grade,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'grades', grade.id));
    await writeAuditLog(
      actor,
      'GRADE_DELETED',
      'grade',
      grade.id,
      `${grade.studentName} · ${grade.title}: ${grade.score}/${grade.maxScore}`,
      'Deleted'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `grades/${grade.id}`);
  }
}

export async function saveRubricConfig(
  config: RubricConfig,
  actor: { uid: string; email: string; role: string }
): Promise<RubricConfig> {
  const cleanId = sanitizeId(config.id || `rubric_${config.levelId}`);
  const payload: RubricConfig = {
    id: cleanId,
    levelId: sanitizeId(config.levelId),
    speakingCriteria: config.speakingCriteria.slice(0, 10),
    writingCriteria: config.writingCriteria.slice(0, 10),
    weights: config.weights,
    passMarkPct: Math.max(0, Math.min(100, Number(config.passMarkPct) || 60)),
    minAttendancePct: Math.max(0, Math.min(100, Number(config.minAttendancePct) || 75)),
    canDoStatements: config.canDoStatements.slice(0, 20),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'rubrics', cleanId), payload);
    await writeAuditLog(
      actor,
      'RUBRIC_UPDATED',
      'rubric',
      cleanId,
      '',
      `Level ${payload.levelId} · Pass ${payload.passMarkPct}% · Attendance ${payload.minAttendancePct}%`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rubrics/${cleanId}`);
  }
}

export async function saveReportCard(
  report: Omit<ReportCard, 'id' | 'issuedAt'> & { id?: string },
  actor: { uid: string; email: string; role: string }
): Promise<ReportCard> {
  const cleanId = sanitizeId(report.id || `rc_${report.studentId}_${report.classId}`);
  const payload: ReportCard = {
    ...report,
    id: cleanId,
    studentId: sanitizeId(report.studentId),
    studentName: report.studentName.slice(0, 120),
    guardianUid: report.guardianUid || '',
    classId: sanitizeId(report.classId),
    className: report.className.slice(0, 140),
    levelId: sanitizeId(report.levelId),
    teacherIds: report.teacherIds.slice(0, 5),
    termLabel: report.termLabel.trim().slice(0, 80),
    attendancePct: Math.max(0, Math.min(100, Math.round(report.attendancePct))),
    weightedTotalPct: Math.max(0, Math.min(100, Math.round(report.weightedTotalPct))),
    achievedCanDos: (report.achievedCanDos || []).slice(0, 20),
    teacherComment: (report.teacherComment || '').trim().slice(0, 2000),
    nextLevelRecommendation: (report.nextLevelRecommendation || '').trim().slice(0, 160),
    issuedBy: (report.issuedBy || actor.email).slice(0, 120),
    issuedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'reportCards', cleanId), payload);
    await writeAuditLog(
      actor,
      'REPORT_CARD_SAVED',
      'reportCard',
      cleanId,
      '',
      `${payload.studentName} · ${payload.className} (${payload.weightedTotalPct}%)`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `reportCards/${cleanId}`);
  }
}

export async function issueCertificate(
  cert: Omit<Certificate, 'issuedAt' | 'revoked'>,
  actor: { uid: string; email: string; role: string }
): Promise<Certificate> {
  const cleanCode = cert.id.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
  const payload: Certificate = {
    ...cert,
    id: cleanCode,
    studentId: sanitizeId(cert.studentId),
    studentName: cert.studentName.slice(0, 120),
    guardianUid: cert.guardianUid || '',
    classId: sanitizeId(cert.classId),
    className: cert.className.slice(0, 140),
    courseTitle: (cert.courseTitle || cert.className).slice(0, 180),
    levelId: sanitizeId(cert.levelId),
    teacherIds: cert.teacherIds.slice(0, 5),
    weightedTotalPct: Math.max(0, Math.min(100, Math.round(cert.weightedTotalPct))),
    attendancePct: Math.max(0, Math.min(100, Math.round(cert.attendancePct))),
    gradeLabel: cert.gradeLabel.slice(0, 40),
    issuedBy: cert.issuedBy.slice(0, 120),
    issuedAt: new Date().toISOString(),
    revoked: false,
  };
  try {
    await setDoc(doc(db, 'certificates', cleanCode), payload);
    await writeAuditLog(
      actor,
      'CERTIFICATE_ISSUED',
      'certificate',
      cleanCode,
      '',
      `${payload.studentName} · ${payload.levelId} (${payload.gradeLabel}, ${payload.weightedTotalPct}%)`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `certificates/${cleanCode}`);
  }
}

export async function toggleCertificateRevoked(
  cert: Certificate,
  revoked: boolean,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'certificates', cert.id), { revoked });
    await writeAuditLog(
      actor,
      revoked ? 'CERTIFICATE_REVOKED' : 'CERTIFICATE_RESTORED',
      'certificate',
      cert.id,
      String(cert.revoked),
      String(revoked)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `certificates/${cert.id}`);
  }
}

export async function lookupCertificateById(certId: string): Promise<Certificate | null> {
  const cleanCode = certId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (cleanCode.length < 4) return null;
  try {
    const snap = await getDoc(doc(db, 'certificates', cleanCode));
    if (!snap.exists()) return null;
    return snap.data() as Certificate;
  } catch {
    return null;
  }
}

// ==========================================
// Phase 3: Payments, Invoices, Price Plans, Coupons, Refunds, Expenses & Payroll
// ==========================================

export async function saveFinanceSettings(
  settings: FinanceSettings,
  actor: { uid: string; email: string; role: string }
): Promise<FinanceSettings> {
  const payload: FinanceSettings = {
    ...settings,
    paymentMethods: settings.paymentMethods.slice(0, 15),
    softLockGraceDays: Math.max(0, Math.min(90, Number(settings.softLockGraceDays) || 0)),
    invoicePrefix: (settings.invoicePrefix || 'HE-2026').slice(0, 20),
    receiptPrefix: (settings.receiptPrefix || 'HE-REC-2026').slice(0, 20),
    telegramAdminHandle: (settings.telegramAdminHandle || '').slice(0, 80),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'settings', 'finance'), payload);
    await writeAuditLog(
      actor,
      'FINANCE_SETTINGS_UPDATED',
      'settings',
      'finance',
      '',
      `SoftLock: ${payload.softLockEnabled ? `ON (${payload.softLockGraceDays}d)` : 'OFF'}`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/finance');
  }
}

export async function savePricePlan(
  plan: Omit<PricePlan, 'id' | 'updatedAt'> & { id?: string },
  actor: { uid: string; email: string; role: string }
): Promise<PricePlan> {
  const cleanId = sanitizeId(plan.id || makeId('plan'));
  const payload: PricePlan = {
    id: cleanId,
    name: plan.name.trim().slice(0, 140),
    planType: plan.planType,
    amountMmk: Math.max(0, Math.round(Number(plan.amountMmk) || 0)),
    hoursIncluded: Math.max(0, Number(plan.hoursIncluded) || 0),
    installmentParts: Math.max(1, Number(plan.installmentParts) || 1),
    levelId: (plan.levelId || '').slice(0, 32),
    description: (plan.description || '').trim().slice(0, 500),
    active: Boolean(plan.active),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'pricePlans', cleanId), payload);
    await writeAuditLog(
      actor,
      'PRICE_PLAN_SAVED',
      'pricePlan',
      cleanId,
      '',
      `${payload.name} (${payload.planType} · ${payload.amountMmk.toLocaleString()} Ks)`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `pricePlans/${cleanId}`);
  }
}

export async function deletePricePlan(
  planId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pricePlans', planId));
    await writeAuditLog(actor, 'PRICE_PLAN_DELETED', 'pricePlan', planId, planId, 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pricePlans/${planId}`);
  }
}

export async function saveCoupon(
  coupon: Omit<Coupon, 'id' | 'createdAt' | 'usedCount'> & { id?: string; createdAt?: string; usedCount?: number },
  actor: { uid: string; email: string; role: string }
): Promise<Coupon> {
  const cleanCode = coupon.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  const now = new Date().toISOString();
  const payload: Coupon = {
    id: cleanCode,
    code: cleanCode,
    label: coupon.label.trim().slice(0, 120),
    category: coupon.category,
    discountType: coupon.discountType,
    value: Math.max(0, Number(coupon.value) || 0),
    expiresAt: (coupon.expiresAt || '').slice(0, 30),
    maxUses: Math.max(0, Math.round(Number(coupon.maxUses) || 0)),
    usedCount: Math.max(0, Math.round(Number(coupon.usedCount) || 0)),
    active: Boolean(coupon.active),
    createdAt: coupon.createdAt || now,
  };
  try {
    await setDoc(doc(db, 'coupons', cleanCode), payload);
    await writeAuditLog(
      actor,
      'COUPON_SAVED',
      'coupon',
      cleanCode,
      '',
      `${payload.code} (${payload.category}: ${payload.value}${payload.discountType === 'percent' ? '%' : ' Ks'})`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `coupons/${cleanCode}`);
  }
}

export async function deleteCoupon(
  couponId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'coupons', couponId));
    await writeAuditLog(actor, 'COUPON_DELETED', 'coupon', couponId, couponId, 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `coupons/${couponId}`);
  }
}

export async function createInvoice(
  params: {
    invoice: Omit<Invoice, 'id' | 'createdAt' | 'updatedAt'>;
    couponToIncrement?: Coupon;
    creditToConsume?: { credit: StoreCredit; amountUsedMmk: number };
    existingInvoicesForReceipt?: Invoice[];
    initialPayment?: {
      amountMmk: number;
      method: string;
      paymentDate: string;
      transactionId?: string;
      proofUrls?: string[];
      note?: string;
      existingInvoices?: Invoice[];
      receiptPrefix?: string;
      recordedByName?: string;
      enrollment?: Enrollment;
      cohort?: ClassCohort;
    };
  },
  actor: { uid: string; email: string; role: string; displayName?: string }
): Promise<Invoice> {
  const id = makeId('inv');
  const now = new Date().toISOString();
  const totalMmk = Math.max(0, Math.round(params.invoice.totalMmk));
  const initPay = params.initialPayment;
  const hasInitPayment = Boolean(initPay && initPay.amountMmk > 0);
  const payId = hasInitPayment ? makeId('pay') : '';
  const paidAmountMmk = hasInitPayment
    ? Math.min(totalMmk, Math.max(1, Math.round(initPay!.amountMmk)))
    : Math.max(0, Math.round(params.invoice.paidAmountMmk));
  const finalStatus: InvoiceStatus = hasInitPayment
    ? paidAmountMmk >= totalMmk
      ? 'Paid'
      : 'Partially paid'
    : params.invoice.status;
  const receiptNumber = hasInitPayment
    ? generateNextReceiptNumber(initPay!.existingInvoices || [], initPay!.receiptPrefix || 'RC-2026')
    : params.invoice.receiptNumber;

  const payload: Invoice = stripUndefinedDeep({
    ...params.invoice,
    id,
    invoiceNumber: params.invoice.invoiceNumber.trim().slice(0, 40),
    studentId: sanitizeId(params.invoice.studentId),
    studentName: params.invoice.studentName.trim().slice(0, 120),
    studentEmail: (params.invoice.studentEmail || '').slice(0, 200),
    studentPhoneTelegram: (params.invoice.studentPhoneTelegram || '').slice(0, 80),
    guardianUid: (params.invoice.guardianUid || '').slice(0, 128),
    enrollmentId: (params.invoice.enrollmentId || '').slice(0, 128),
    classId: (params.invoice.classId || '').slice(0, 64),
    className: (params.invoice.className || '').slice(0, 140),
    courseTitle: (params.invoice.courseTitle || '').slice(0, 180),
    levelId: (params.invoice.levelId || '').slice(0, 32),
    billingMonth: (params.invoice.billingMonth || '').slice(0, 20),
    pricePlan: (params.invoice.pricePlan || '').slice(0, 100),
    items: params.invoice.items.slice(0, 20),
    subtotalMmk: Math.max(0, Math.round(params.invoice.subtotalMmk)),
    discountMmk: Math.max(0, Math.round(params.invoice.discountMmk)),
    discountLabel: (params.invoice.discountLabel || '').slice(0, 120),
    couponCode: (params.invoice.couponCode || '').slice(0, 32),
    creditAppliedMmk: Math.max(0, Math.round(params.invoice.creditAppliedMmk || 0)),
    totalMmk,
    paidAmountMmk,
    status: finalStatus,
    dueDate: params.invoice.dueDate.slice(0, 20),
    ...(hasInitPayment ? { paidAt: now, latestPaymentId: payId } : {}),
    ...(receiptNumber ? { receiptNumber: receiptNumber.slice(0, 48) } : {}),
    notes: (params.invoice.notes || '').trim().slice(0, 1000),
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'invoices', id), payload);

  if (params.couponToIncrement) {
    batch.update(doc(db, 'coupons', params.couponToIncrement.id), {
      usedCount: params.couponToIncrement.usedCount + 1,
    });
  }

  if (params.creditToConsume && params.creditToConsume.amountUsedMmk > 0) {
    const { credit, amountUsedMmk } = params.creditToConsume;
    const nextRem = Math.max(0, credit.remainingMmk - amountUsedMmk);
    batch.update(doc(db, 'credits', credit.id), {
      remainingMmk: nextRem,
      status: nextRem === 0 ? 'Used' : 'Active',
      updatedAt: now,
    });
  }

  if (hasInitPayment && initPay) {
    const cleanProofUrls = (initPay.proofUrls || []).filter(Boolean).slice(0, 6);
    const paymentPayload: PaymentProof = stripUndefinedDeep({
      id: payId,
      invoiceId: id,
      invoiceNumber: payload.invoiceNumber,
      enrollmentId: payload.enrollmentId || '',
      studentId: payload.studentId,
      studentName: payload.studentName,
      guardianUid: payload.guardianUid || '',
      className: payload.className || '',
      levelId: payload.levelId || '',
      method: (initPay.method || 'KBZPay').trim().slice(0, 60),
      amountMmk: paidAmountMmk,
      transactionId: (initPay.transactionId || '').trim().slice(0, 120),
      paymentDate: (initPay.paymentDate || getMyanmarTodayIso()).slice(0, 20),
      proofUrl: (cleanProofUrls[0] || '').slice(0, 200000),
      ...(cleanProofUrls.length > 0 ? { proofUrls: cleanProofUrls } : {}),
      note: (initPay.note || '').trim().slice(0, 600),
      status: 'Verified',
      receiptNumber: receiptNumber || 'RC-2026-0001',
      verifiedBy: actor.uid,
      verifiedAt: now,
      recordedBy: actor.uid,
      recordedByName: (initPay.recordedByName || (actor.role === 'owner' ? 'Hein' : actor.email)).slice(0, 120),
      source: 'staff',
      createdAt: now,
    });
    batch.set(doc(db, 'payments', payId), paymentPayload);

    // Auto-activate enrollment if Pending payment
    if (initPay.enrollment && initPay.enrollment.status === 'Pending payment') {
      batch.update(doc(db, 'enrollments', initPay.enrollment.id), {
        status: 'Active',
        updatedAt: now,
      });
      if (initPay.cohort && !initPay.cohort.studentIds.includes(initPay.enrollment.studentId)) {
        const nextStudents = [...initPay.cohort.studentIds, initPay.enrollment.studentId].slice(0, 50);
        batch.update(doc(db, 'classes', initPay.cohort.id), {
          studentIds: nextStudents,
          enrolledCount: nextStudents.length,
          updatedAt: now,
        });
      }
    }

    // Notify student in EN + Myanmar
    if (payload.studentId) {
      const notifId = makeId('ntf');
      const notifPayload: AppNotification = {
        id: notifId,
        recipientUid: payload.studentId,
        type: 'payment_verified',
        title: `Payment received · ${paidAmountMmk.toLocaleString()} MMK · Receipt ${receiptNumber}`,
        body: `ငွေပေးချေမှု လက်ခံရရှိပါသည် (${paidAmountMmk.toLocaleString()} MMK · ပြေစာ ${receiptNumber})။ Invoice ${payload.invoiceNumber} is now ${finalStatus}.`,
        linkTab: 'invoices',
        read: false,
        createdAt: now,
      };
      batch.set(doc(db, 'notifications', notifId), notifPayload);
    }
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      hasInitPayment ? 'INVOICE_CREATED_WITH_PAYMENT' : 'INVOICE_CREATED',
      'invoice',
      id,
      '',
      `${payload.invoiceNumber} · ${payload.studentName} · ${payload.totalMmk.toLocaleString()} Ks (${payload.status}${receiptNumber ? ` · Receipt ${receiptNumber}` : ''})`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invoices/${id}`);
  }
}

export async function updateInvoiceStatus(
  invoice: Invoice,
  newStatus: InvoiceStatus,
  actor: { uid: string; email: string; role: string },
  note?: string
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'invoices', invoice.id), {
      status: newStatus,
      ...(note !== undefined ? { notes: note.slice(0, 1000) } : {}),
      updatedAt: now,
    });
    await writeAuditLog(
      actor,
      'INVOICE_STATUS_CHANGED',
      'invoice',
      invoice.id,
      invoice.status,
      `${invoice.invoiceNumber} -> ${newStatus}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invoices/${invoice.id}`);
  }
}

export async function syncOverdueInvoices(
  invoices: Invoice[],
  actor: { uid: string; email: string; role: string }
): Promise<number> {
  const today = getMyanmarTodayIso();
  const toUpdate = invoices.filter(
    (inv) => inv.status !== 'Overdue' && getEffectiveInvoiceStatus(inv, today) === 'Overdue'
  );
  if (toUpdate.length === 0) return 0;

  const now = new Date().toISOString();
  const batch = writeBatch(db);
  for (const inv of toUpdate) {
    batch.update(doc(db, 'invoices', inv.id), {
      status: 'Overdue',
      updatedAt: now,
    });
  }
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'OVERDUE_SYNC',
      'invoice',
      'batch',
      '',
      `Marked ${toUpdate.length} invoice(s) Overdue`
    );
    return toUpdate.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'invoices/overdue-sync');
  }
}

/**
 * Student submits manual Myanmar payment proof.
 * Strictly omits verifiedBy, verifiedAt, and receiptNumber per Firestore rules,
 * and atomically updates invoice status -> 'Proof submitted'.
 */
export async function submitPaymentProof(params: {
  invoice: Invoice;
  method: string;
  amountMmk: number;
  transactionId: string;
  paymentDate: string;
  proofUrl?: string;
  proofUrls?: string[];
  note?: string;
}): Promise<PaymentProof> {
  const { invoice, method, amountMmk, transactionId, paymentDate, proofUrl, proofUrls, note } = params;
  const payId = makeId('pay');
  const now = new Date().toISOString();
  const cleanUrls = (proofUrls || (proofUrl ? [proofUrl] : [])).filter(Boolean).slice(0, 6);
  const payload: PaymentProof = stripUndefinedDeep({
    id: payId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    enrollmentId: invoice.enrollmentId || '',
    studentId: invoice.studentId,
    studentName: invoice.studentName.slice(0, 120),
    guardianUid: invoice.guardianUid || '',
    className: (invoice.className || '').slice(0, 140),
    levelId: (invoice.levelId || '').slice(0, 32),
    method: method.trim().slice(0, 60),
    amountMmk: Math.max(1, Math.round(amountMmk)),
    transactionId: transactionId.trim().slice(0, 120),
    paymentDate: paymentDate.slice(0, 20),
    proofUrl: (cleanUrls[0] || proofUrl || '').trim().slice(0, 200000),
    ...(cleanUrls.length > 0 ? { proofUrls: cleanUrls } : {}),
    note: (note || '').trim().slice(0, 600),
    status: 'Pending',
    source: 'student',
    recordedBy: invoice.studentId,
    recordedByName: invoice.studentName.slice(0, 120),
    createdAt: now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'payments', payId), payload);
  // Per firestore.rules, students may only move invoices from ['Unpaid', 'Overdue', 'Partially paid'] -> 'Proof submitted'
  const canUpdateInvoice = ['Unpaid', 'Overdue', 'Partially paid'].includes(invoice.status);
  if (canUpdateInvoice) {
    batch.update(doc(db, 'invoices', invoice.id), {
      status: 'Proof submitted',
      latestPaymentId: payId,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    return payload;
  } catch (error) {
    // If invoice status changed concurrently to 'Proof submitted', still save the payment proof doc itself
    if (canUpdateInvoice) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        try {
          await setDoc(doc(db, 'payments', payId), payload);
          return payload;
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.CREATE, `payments/${payId}`);
        }
      }
    }
    handleFirestoreError(error, OperationType.CREATE, `payments/${payId}`);
  }
}

/**
 * Admin/Owner verifies a payment proof:
 * 1) Payment status -> Verified + official receipt number
 * 2) Invoice paidAmountMmk updated, status -> Paid (or Partially paid), receiptNumber set
 * 3) If linked enrollment is 'Pending payment', auto-activates to 'Active' and adds student to class roster
 * 4) Writes mandatory AuditLog entry & sends bilingual notification
 */
export async function verifyPaymentProof(params: {
  payment: PaymentProof;
  invoice: Invoice;
  existingInvoices: Invoice[];
  receiptPrefix?: string;
  enrollment?: Enrollment;
  cohort?: ClassCohort;
  actor: { uid: string; email: string; role: string };
}): Promise<{ receiptNumber: string; nextInvoiceStatus: InvoiceStatus; nextPaidAmountMmk: number }> {
  const { payment, invoice, existingInvoices, receiptPrefix, enrollment, cohort, actor } = params;
  const now = new Date().toISOString();
  const receiptNumber =
    invoice.receiptNumber && !invoice.receiptVoided
      ? invoice.receiptNumber
      : generateNextReceiptNumber(existingInvoices, receiptPrefix || 'RC-2026');
  const nextPaidAmountMmk = Math.round((invoice.paidAmountMmk || 0) + payment.amountMmk);
  const nextInvoiceStatus: InvoiceStatus =
    nextPaidAmountMmk >= invoice.totalMmk ? 'Paid' : 'Partially paid';

  const batch = writeBatch(db);
  batch.update(doc(db, 'payments', payment.id), {
    status: 'Verified',
    receiptNumber,
    verifiedBy: actor.uid,
    verifiedAt: now,
  });
  batch.update(doc(db, 'invoices', invoice.id), {
    paidAmountMmk: nextPaidAmountMmk,
    status: nextInvoiceStatus,
    receiptNumber,
    receiptVoided: false,
    paidAt: now,
    updatedAt: now,
  });

  // Auto-activate enrollment if Pending payment
  if (enrollment && enrollment.status === 'Pending payment') {
    batch.update(doc(db, 'enrollments', enrollment.id), {
      status: 'Active',
      updatedAt: now,
    });
    if (cohort && !cohort.studentIds.includes(enrollment.studentId)) {
      const nextStudents = [...cohort.studentIds, enrollment.studentId].slice(0, 50);
      const nextGuardians =
        enrollment.guardianUid && !(cohort.guardianIds || []).includes(enrollment.guardianUid)
          ? [...(cohort.guardianIds || []), enrollment.guardianUid].slice(0, 50)
          : cohort.guardianIds || [];
      batch.update(doc(db, 'classes', cohort.id), {
        studentIds: nextStudents,
        guardianIds: nextGuardians,
        enrolledCount: nextStudents.length,
        updatedAt: now,
      });
    }
  }

  // Send notification to student
  if (invoice.studentId) {
    const notifId = makeId('ntf');
    const notifPayload: AppNotification = {
      id: notifId,
      recipientUid: invoice.studentId,
      type: 'payment_verified',
      title: `Payment received · ${payment.amountMmk.toLocaleString()} MMK · Receipt ${receiptNumber}`,
      body: `ငွေပေးချေမှု လက်ခံရရှိပါသည် (${payment.amountMmk.toLocaleString()} MMK · ပြေစာ ${receiptNumber})။ Invoice ${invoice.invoiceNumber} is now ${nextInvoiceStatus}.`,
      linkTab: 'invoices',
      read: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notifPayload);
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'PAYMENT_VERIFIED',
      'payment',
      payment.id,
      `Invoice ${invoice.invoiceNumber}: ${invoice.status}`,
      `Verified ${payment.amountMmk.toLocaleString()} Ks (${payment.method} #${payment.transactionId}) · Receipt ${receiptNumber} · Invoice ${nextInvoiceStatus}`
    );
    return { receiptNumber, nextInvoiceStatus, nextPaidAmountMmk };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${payment.id}`);
  }
}

/**
 * Staff records a payment directly on an existing invoice ("Record payment / Mark as paid").
 * If there are any Pending student payment proofs for this invoice, links/verifies the matching
 * pending proof instead of creating a duplicate so payments are never double-counted.
 */
export async function recordStaffPaymentOnInvoice(params: {
  invoice: Invoice;
  amountMmk: number;
  method: string;
  paymentDate: string;
  transactionId?: string;
  proofUrls?: string[];
  note?: string;
  notes?: string;
  existingInvoices?: Invoice[];
  existingInvoicesForReceipt?: Invoice[];
  existingInvoicePayments?: PaymentProof[];
  receiptPrefix?: string;
  recordedByName?: string;
  enrollment?: Enrollment;
  cohort?: ClassCohort;
  actor: { uid: string; email: string; role: string; displayName?: string };
}): Promise<{ payment: PaymentProof; receiptNumber: string; nextInvoiceStatus: InvoiceStatus; nextPaidAmountMmk: number }> {
  const {
    invoice,
    amountMmk,
    method,
    paymentDate,
    transactionId,
    proofUrls,
    note,
    notes,
    existingInvoices = params.existingInvoicesForReceipt || [],
    existingInvoicePayments = [],
    receiptPrefix,
    recordedByName,
    enrollment,
    cohort,
    actor,
  } = params;
  const now = new Date().toISOString();
  const cleanAmount = Math.max(1, Math.round(amountMmk));
  const receiptNumber =
    invoice.receiptNumber && !invoice.receiptVoided
      ? invoice.receiptNumber
      : generateNextReceiptNumber(existingInvoices, receiptPrefix || 'RC-2026');
  const nextPaidAmountMmk = Math.round((invoice.paidAmountMmk || 0) + cleanAmount);
  const nextInvoiceStatus: InvoiceStatus =
    nextPaidAmountMmk >= invoice.totalMmk ? 'Paid' : 'Partially paid';

  const cleanUrls = (proofUrls || []).filter(Boolean).slice(0, 6);
  const pendingProof = existingInvoicePayments.find(
    (p) => p.invoiceId === invoice.id && p.status === 'Pending'
  );
  const payId = pendingProof ? pendingProof.id : makeId('pay');
  const mergedUrls = Array.from(
    new Set([
      ...(pendingProof?.proofUrls || (pendingProof?.proofUrl ? [pendingProof.proofUrl] : [])),
      ...cleanUrls,
    ])
  ).filter(Boolean).slice(0, 6);

  const paymentPayload: PaymentProof = stripUndefinedDeep({
    id: payId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    enrollmentId: invoice.enrollmentId || '',
    studentId: invoice.studentId,
    studentName: invoice.studentName.slice(0, 120),
    guardianUid: invoice.guardianUid || '',
    className: (invoice.className || '').slice(0, 140),
    levelId: (invoice.levelId || '').slice(0, 32),
    method: (method || pendingProof?.method || 'KBZPay').trim().slice(0, 60),
    amountMmk: cleanAmount,
    transactionId: (transactionId || pendingProof?.transactionId || '').trim().slice(0, 120),
    paymentDate: (paymentDate || pendingProof?.paymentDate || getMyanmarTodayIso()).slice(0, 20),
    proofUrl: (mergedUrls[0] || '').slice(0, 200000),
    ...(mergedUrls.length > 0 ? { proofUrls: mergedUrls } : {}),
    ...(pendingProof?.studentProofUrls ? { studentProofUrls: pendingProof.studentProofUrls } : {}),
    note: (note || notes || pendingProof?.note || '').trim().slice(0, 600),
    status: 'Verified',
    receiptNumber,
    verifiedBy: actor.uid,
    verifiedAt: now,
    recordedBy: pendingProof?.recordedBy || actor.uid,
    recordedByName:
      (recordedByName || (actor.role === 'owner' ? 'Hein' : actor.email)).slice(0, 120),
    source: pendingProof ? pendingProof.source || 'student' : 'staff',
    createdAt: pendingProof?.createdAt || now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'payments', payId), paymentPayload);
  batch.update(doc(db, 'invoices', invoice.id), {
    paidAmountMmk: nextPaidAmountMmk,
    status: nextInvoiceStatus,
    receiptNumber,
    receiptVoided: false,
    latestPaymentId: payId,
    paidAt: now,
    updatedAt: now,
  });

  if (enrollment && enrollment.status === 'Pending payment') {
    batch.update(doc(db, 'enrollments', enrollment.id), {
      status: 'Active',
      updatedAt: now,
    });
    if (cohort && !cohort.studentIds.includes(enrollment.studentId)) {
      const nextStudents = [...cohort.studentIds, enrollment.studentId].slice(0, 50);
      batch.update(doc(db, 'classes', cohort.id), {
        studentIds: nextStudents,
        enrolledCount: nextStudents.length,
        updatedAt: now,
      });
    }
  }

  if (invoice.studentId) {
    const notifId = makeId('ntf');
    const notifPayload: AppNotification = {
      id: notifId,
      recipientUid: invoice.studentId,
      type: 'payment_verified',
      title: `Payment received · ${cleanAmount.toLocaleString()} MMK · Receipt ${receiptNumber}`,
      body: `ငွေပေးချေမှု လက်ခံရရှိပါသည် (${cleanAmount.toLocaleString()} MMK · ပြေစာ ${receiptNumber})။ Invoice ${invoice.invoiceNumber} is now ${nextInvoiceStatus}.`,
      linkTab: 'invoices',
      read: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', notifId), notifPayload);
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'STAFF_PAYMENT_RECORDED',
      'payment',
      payId,
      `Invoice ${invoice.invoiceNumber} (${invoice.status})`,
      `Recorded ${cleanAmount.toLocaleString()} Ks via ${paymentPayload.method} · Receipt ${receiptNumber} · Invoice ${nextInvoiceStatus}`
    );
    return { payment: paymentPayload, receiptNumber, nextInvoiceStatus, nextPaidAmountMmk };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payments/${payId}`);
  }
}

/**
 * Owner can Undo a verified payment (with a reason saved in auditLog; the receipt is marked void, never deleted).
 */
export async function undoVerifiedPayment(params: {
  payment: PaymentProof;
  invoice: Invoice;
  reason: string;
  allInvoicePayments: PaymentProof[];
  actor: { uid: string; email: string; role: string };
}): Promise<{ nextPaidAmountMmk: number; nextStatus: InvoiceStatus }> {
  const { payment, invoice, reason, allInvoicePayments, actor } = params;
  const now = new Date().toISOString();
  const cleanReason = reason.trim().slice(0, 600) || 'Reversed by Owner';

  const remainingVerifiedPayments = allInvoicePayments.filter(
    (p) => p.invoiceId === invoice.id && p.id !== payment.id && p.status === 'Verified'
  );
  const nextPaidAmountMmk = Math.max(
    0,
    remainingVerifiedPayments.reduce((sum, p) => sum + (Number(p.amountMmk) || 0), 0)
  );
  const baseStatus: InvoiceStatus =
    nextPaidAmountMmk >= invoice.totalMmk
      ? 'Paid'
      : nextPaidAmountMmk > 0
      ? 'Partially paid'
      : 'Unpaid';
  const nextStatus = getEffectiveInvoiceStatus({
    ...invoice,
    paidAmountMmk: nextPaidAmountMmk,
    status: baseStatus,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'payments', payment.id), {
    status: 'Voided',
    voidReason: cleanReason,
    voidedAt: now,
    voidedBy: actor.uid,
  });
  batch.update(doc(db, 'invoices', invoice.id), {
    paidAmountMmk: nextPaidAmountMmk,
    status: nextStatus,
    ...(remainingVerifiedPayments.length === 0 ? { receiptVoided: true } : {}),
    updatedAt: now,
  });

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'PAYMENT_UNDONE_RECEIPT_VOIDED',
      'payment',
      payment.id,
      `Receipt ${payment.receiptNumber || invoice.receiptNumber || ''} (${payment.amountMmk.toLocaleString()} Ks)`,
      `Voided payment on ${invoice.invoiceNumber} · Reason: ${cleanReason} · New balance paid: ${nextPaidAmountMmk.toLocaleString()} Ks (${nextStatus})`
    );
    return { nextPaidAmountMmk, nextStatus };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${payment.id}`);
  }
}

/**
 * Student attaches supplementary payment screenshot(s) to an already-paid/verified payment
 * on their invoice ("Add my payment screenshot") without double-counting the payment.
 */
export async function attachStudentScreenshotToExistingPayment(
  params:
    | {
        payment: PaymentProof;
        newProofUrls: string[];
      }
    | {
        paymentId: string;
        screenshotUrl: string;
        student?: { uid: string; displayName: string };
      }
): Promise<PaymentProof | void> {
  if ('paymentId' in params) {
    const snap = await getDoc(doc(db, 'payments', params.paymentId));
    if (!snap.exists()) return;
    const existing = snap.data() as PaymentProof;
    return attachStudentScreenshotToExistingPayment({
      payment: existing,
      newProofUrls: [params.screenshotUrl],
    });
  }
  const { payment, newProofUrls } = params;
  const mergedStudentUrls = Array.from(
    new Set([...(payment.studentProofUrls || []), ...newProofUrls.filter(Boolean)])
  ).slice(0, 6);
  const mergedAllUrls = Array.from(
    new Set([
      ...(payment.proofUrls || (payment.proofUrl ? [payment.proofUrl] : [])),
      ...newProofUrls.filter(Boolean),
    ])
  ).slice(0, 6);

  try {
    await updateDoc(doc(db, 'payments', payment.id), {
      studentProofUrls: mergedStudentUrls,
      proofUrls: mergedAllUrls,
      proofUrl: (mergedAllUrls[0] || payment.proofUrl || '').slice(0, 200000),
    });
    return {
      ...payment,
      studentProofUrls: mergedStudentUrls,
      proofUrls: mergedAllUrls,
      proofUrl: mergedAllUrls[0] || payment.proofUrl,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${payment.id}`);
  }
}

export async function rejectPaymentProof(params: {
  payment: PaymentProof;
  invoice: Invoice;
  reason: string;
  actor: { uid: string; email: string; role: string };
}): Promise<{ revertedStatus: InvoiceStatus }> {
  const { payment, invoice, reason, actor } = params;
  const now = new Date().toISOString();
  const cleanReason = reason.trim().slice(0, 600) || 'Payment could not be matched in account statement.';
  const baseStatus: InvoiceStatus =
    invoice.paidAmountMmk > 0 ? 'Partially paid' : 'Unpaid';
  const revertedStatus = getEffectiveInvoiceStatus({ ...invoice, status: baseStatus });

  const batch = writeBatch(db);
  batch.update(doc(db, 'payments', payment.id), {
    status: 'Rejected',
    rejectionReason: cleanReason,
    verifiedBy: actor.uid,
    verifiedAt: now,
  });
  batch.update(doc(db, 'invoices', invoice.id), {
    status: revertedStatus,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'PAYMENT_REJECTED',
      'payment',
      payment.id,
      'Pending',
      `Rejected ${payment.invoiceNumber} (${payment.amountMmk.toLocaleString()} Ks): ${cleanReason}`
    );
    return { revertedStatus };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${payment.id}`);
  }
}

export async function recordRefund(params: {
  invoice: Invoice;
  amountMmk: number;
  method: string;
  reason: string;
  issuedAsCredit: boolean;
  actor: { uid: string; email: string; role: string };
}): Promise<{ refund: RefundRecord; credit?: StoreCredit }> {
  const { invoice, amountMmk, method, reason, issuedAsCredit, actor } = params;
  const now = new Date().toISOString();
  const refId = makeId('ref');
  const safeAmt = Math.max(1, Math.round(amountMmk));

  const refund: RefundRecord = {
    id: refId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    studentId: invoice.studentId,
    studentName: invoice.studentName.slice(0, 120),
    guardianUid: invoice.guardianUid || '',
    amountMmk: safeAmt,
    method: (issuedAsCredit ? 'Store Credit' : method).slice(0, 60),
    reason: reason.trim().slice(0, 600),
    issuedAsCredit,
    refundDate: getMyanmarTodayIso(),
    recordedBy: actor.uid,
    createdAt: now,
  };

  let credit: StoreCredit | undefined;
  const batch = writeBatch(db);
  batch.set(doc(db, 'refunds', refId), refund);
  batch.update(doc(db, 'invoices', invoice.id), {
    status: 'Refunded',
    updatedAt: now,
  });

  if (issuedAsCredit) {
    const crdId = makeId('crd');
    credit = {
      id: crdId,
      studentId: invoice.studentId,
      studentName: invoice.studentName.slice(0, 120),
      guardianUid: invoice.guardianUid || '',
      amountMmk: safeAmt,
      remainingMmk: safeAmt,
      reason: `Refund credit from ${invoice.invoiceNumber}: ${reason.trim()}`.slice(0, 400),
      sourceRefundId: refId,
      status: 'Active',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'credits', crdId), credit);
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'REFUND_RECORDED',
      'refund',
      refId,
      invoice.status,
      `Refunded ${safeAmt.toLocaleString()} Ks on ${invoice.invoiceNumber} (${refund.method})`
    );
    return { refund, credit };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `refunds/${refId}`);
  }
}

export async function saveExpense(
  expense: Omit<ExpenseRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  actor: { uid: string; email: string; role: string }
): Promise<ExpenseRecord> {
  const id = sanitizeId(expense.id || makeId('exp'));
  const now = new Date().toISOString();
  const payload: ExpenseRecord = {
    id,
    date: expense.date.slice(0, 20),
    category: expense.category,
    amountMmk: Math.max(1, Math.round(Number(expense.amountMmk) || 0)),
    note: expense.note.trim().slice(0, 600),
    receiptUrl: (expense.receiptUrl || '').trim().slice(0, 1000),
    recordedBy: actor.uid,
    createdAt: expense.createdAt || now,
  };
  try {
    await setDoc(doc(db, 'expenses', id), payload);
    await writeAuditLog(
      actor,
      'EXPENSE_RECORDED',
      'expense',
      id,
      '',
      `${payload.category} · ${payload.amountMmk.toLocaleString()} Ks (${payload.note})`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `expenses/${id}`);
  }
}

export async function deleteExpense(
  expense: ExpenseRecord,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'expenses', expense.id));
    await writeAuditLog(
      actor,
      'EXPENSE_DELETED',
      'expense',
      expense.id,
      `${expense.category} ${expense.amountMmk.toLocaleString()} Ks`,
      'Deleted'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `expenses/${expense.id}`);
  }
}

export async function savePayrollRecord(
  record: Omit<PayrollRecord, 'createdAt' | 'updatedAt'> & { createdAt?: string },
  actor: { uid: string; email: string; role: string }
): Promise<PayrollRecord> {
  const cleanId = sanitizeId(record.id || `pay_${record.month}_${record.teacherId}`);
  const now = new Date().toISOString();
  const payload: PayrollRecord = {
    ...record,
    id: cleanId,
    teacherId: sanitizeId(record.teacherId),
    teacherName: record.teacherName.trim().slice(0, 120),
    teacherEmail: (record.teacherEmail || '').slice(0, 200),
    month: record.month.slice(0, 10),
    sessionsCount: Math.max(0, Math.round(record.sessionsCount)),
    totalHours: Math.max(0, Number(record.totalHours.toFixed(2))),
    hourlyRateMmk: record.isVolunteer ? 0 : Math.max(0, Math.round(record.hourlyRateMmk)),
    basePayMmk: record.isVolunteer ? 0 : Math.max(0, Math.round(record.basePayMmk)),
    bonusMmk: Math.max(0, Math.round(record.bonusMmk)),
    deductionMmk: Math.max(0, Math.round(record.deductionMmk)),
    netPayMmk: Math.max(0, Math.round(record.netPayMmk)),
    paymentMethod: (record.paymentMethod || '').slice(0, 60),
    paidAt: (record.paidAt || '').slice(0, 40),
    note: (record.note || '').trim().slice(0, 600),
    createdAt: record.createdAt || now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'payroll', cleanId), payload);
    await writeAuditLog(
      actor,
      'PAYROLL_SAVED',
      'payroll',
      cleanId,
      '',
      `${payload.teacherName} (${payload.month}): ${payload.totalHours}h · Net ${payload.netPayMmk.toLocaleString()} Ks (${payload.status})`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payroll/${cleanId}`);
  }
}

export async function markPayrollPaid(
  record: PayrollRecord,
  paymentMethod: string,
  actor: { uid: string; email: string; role: string }
): Promise<PayrollRecord> {
  const now = new Date().toISOString();
  const updated: PayrollRecord = {
    ...record,
    status: 'Paid',
    paymentMethod: paymentMethod.slice(0, 60),
    paidAt: now,
    updatedAt: now,
  };
  try {
    await updateDoc(doc(db, 'payroll', record.id), {
      status: 'Paid',
      paymentMethod: updated.paymentMethod,
      paidAt: now,
      updatedAt: now,
    });
    await writeAuditLog(
      actor,
      'PAYROLL_PAID',
      'payroll',
      record.id,
      record.status,
      `Paid ${record.teacherName} (${record.month}) ${record.netPayMmk.toLocaleString()} Ks via ${updated.paymentMethod}`
    );
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payroll/${record.id}`);
  }
}

// ==========================================
// Phase 4: Public Leads, CRM, Trial Slots, Calendar, Communication & Settings
// ==========================================

export async function submitPublicLead(
  leadInput: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<Lead> {
  const now = new Date().toISOString();
  const todayCompact = now.slice(0, 10).replace(/-/g, '');
  const contactSlug = sanitizeId(
    (leadInput.phoneTelegram || leadInput.email || leadInput.fullName || 'visitor')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
  ).slice(0, 48);
  const id = sanitizeId(leadInput.id || `lead_${todayCompact}_${contactSlug}`);
  const payload: Lead = {
    id,
    fullName: leadInput.fullName.trim().slice(0, 120),
    email: (leadInput.email || '').trim().toLowerCase().slice(0, 200),
    phoneTelegram: leadInput.phoneTelegram.trim().slice(0, 80),
    ...(leadInput.city ? { city: leadInput.city.trim().slice(0, 80) } : {}),
    ...(leadInput.country ? { country: leadInput.country.trim().toUpperCase().slice(0, 12) } : {}),
    ...(leadInput.countryName ? { countryName: leadInput.countryName.trim().slice(0, 80) } : {}),
    ...(leadInput.timeZone ? { timeZone: normalizeTimeZone(leadInput.timeZone).slice(0, 64) } : {}),
    ...(leadInput.ageGroup ? { ageGroup: leadInput.ageGroup.trim().slice(0, 40) } : {}),
    ...(leadInput.goals ? { goals: leadInput.goals.trim().slice(0, 600) } : {}),
    ...(leadInput.preferredSchedule ? { preferredSchedule: leadInput.preferredSchedule.trim().slice(0, 160) } : {}),
    source: leadInput.source,
    ...(leadInput.referredByCode ? { referredByCode: leadInput.referredByCode.trim().toUpperCase().slice(0, 32) } : {}),
    ...(leadInput.chosenCourseId ? { chosenCourseId: sanitizeId(leadInput.chosenCourseId) } : {}),
    ...(leadInput.chosenCourseTitle ? { chosenCourseTitle: leadInput.chosenCourseTitle.trim().slice(0, 180) } : {}),
    ...(typeof leadInput.placementScore === 'number' ? { placementScore: leadInput.placementScore } : {}),
    ...(typeof leadInput.placementTotal === 'number' ? { placementTotal: leadInput.placementTotal } : {}),
    ...(typeof leadInput.placementPct === 'number' ? { placementPct: leadInput.placementPct } : {}),
    ...(leadInput.recommendedLevel ? { recommendedLevel: leadInput.recommendedLevel.slice(0, 32) } : {}),
    ...(leadInput.speakingSampleUrl ? { speakingSampleUrl: leadInput.speakingSampleUrl.trim().slice(0, 1000) } : {}),
    ...(leadInput.trialSlotId ? { trialSlotId: sanitizeId(leadInput.trialSlotId) } : {}),
    ...(leadInput.trialDate ? { trialDate: leadInput.trialDate.slice(0, 20) } : {}),
    ...(leadInput.trialTimeMmt ? { trialTimeMmt: leadInput.trialTimeMmt.slice(0, 20) } : {}),
    ...(leadInput.trialStartAtUtc ? { trialStartAtUtc: leadInput.trialStartAtUtc.slice(0, 40) } : {}),
    ...(leadInput.trialTeacherId ? { trialTeacherId: sanitizeId(leadInput.trialTeacherId) } : {}),
    ...(leadInput.trialTeacherName ? { trialTeacherName: leadInput.trialTeacherName.slice(0, 120) } : {}),
    stage: leadInput.stage,
    ...(leadInput.notes ? { notes: leadInput.notes.trim().slice(0, 2000) } : {}),
    ...(leadInput.nextFollowUpDate ? { nextFollowUpDate: leadInput.nextFollowUpDate.slice(0, 20) } : {}),
    ...(typeof leadInput.agreedToTerms === 'boolean' ? { agreedToTerms: leadInput.agreedToTerms } : {}),
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(doc(db, 'leads', id), payload);
  return payload;
}

export async function bookPublicTrialSlot(
  slot: TrialSlot,
  leadInput: Omit<Lead, 'id' | 'createdAt' | 'updatedAt' | 'stage' | 'trialSlotId' | 'trialDate' | 'trialTimeMmt' | 'trialTeacherId' | 'trialTeacherName'>
): Promise<{ lead: Lead; updatedSlot: TrialSlot }> {
  const leadId = makeId('lead');
  const now = new Date().toISOString();
  const bookedTz = normalizeTimeZone(leadInput.timeZone || DEFAULT_SCHOOL_TIMEZONE);
  const utcRange =
    slot.startAtUtc
      ? { startAtUtc: slot.startAtUtc }
      : computeSessionUtcRange(
          slot.date,
          slot.startTimeMmt,
          slot.endTimeMmt,
          25,
          slot.createdInTimeZone || DEFAULT_SCHOOL_TIMEZONE
        );

  // Atomically mark Available -> Booked first (Firestore rules enforce existing().status == 'Available' to prevent double-booking!)
  await updateDoc(doc(db, 'trialSlots', slot.id), {
    status: 'Booked',
    bookedLeadId: leadId,
    bookedStudentName: leadInput.fullName.trim().slice(0, 120),
    bookedTimeZone: bookedTz.slice(0, 64),
    updatedAt: now,
  });

  const lead = await submitPublicLead({
    ...leadInput,
    id: leadId,
    stage: 'Trial booked',
    trialSlotId: slot.id,
    trialDate: slot.date,
    trialTimeMmt: slot.startTimeMmt,
    trialStartAtUtc: utcRange.startAtUtc,
    trialTeacherId: slot.teacherId,
    trialTeacherName: slot.teacherName,
    nextFollowUpDate: slot.date,
  });

  const updatedSlot: TrialSlot = {
    ...slot,
    status: 'Booked',
    bookedLeadId: leadId,
    bookedStudentName: lead.fullName,
    bookedTimeZone: bookedTz,
    updatedAt: now,
  };
  return { lead, updatedSlot };
}

export async function saveLeadAdmin(
  lead: Lead,
  actor: { uid: string; email: string; role: string }
): Promise<Lead> {
  const id = sanitizeId(lead.id || makeId('lead'));
  const now = new Date().toISOString();
  const payload: Lead = {
    ...lead,
    id,
    fullName: lead.fullName.trim().slice(0, 120),
    email: (lead.email || '').trim().toLowerCase().slice(0, 200),
    phoneTelegram: lead.phoneTelegram.trim().slice(0, 80),
    notes: (lead.notes || '').trim().slice(0, 2000),
    updatedAt: now,
    createdAt: lead.createdAt || now,
  };
  try {
    await setDoc(doc(db, 'leads', id), payload);
    await writeAuditLog(
      actor,
      'LEAD_UPDATED',
      'lead',
      id,
      '',
      `${payload.fullName} -> ${payload.stage}`
    );
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leads/${id}`);
  }
}

export async function deleteLeadAdmin(
  lead: Lead,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'leads', lead.id));
    await writeAuditLog(actor, 'LEAD_DELETED', 'lead', lead.id, lead.fullName, 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `leads/${lead.id}`);
  }
}

export async function convertLeadToStudent(
  lead: Lead,
  cohort: ClassCohort,
  options: {
    pricePlan: string;
    priceMmk: number;
    discountMmk: number;
    dueDate: string;
    existingInvoices: Invoice[];
    invoicePrefix?: string;
    hoursTotal?: number;
  },
  actor: { uid: string; email: string; role: string }
): Promise<{
  student: UserProfile;
  enrollment: Enrollment;
  invoice: Invoice;
  updatedLead: Lead;
}> {
  const now = new Date().toISOString();
  const studentUid = makeId('stu');
  const cleanEmail = (lead.email || `${studentUid}@heinfinity.student`).trim().toLowerCase();
  const refPrefix = lead.fullName.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4) || 'HEIN';
  const referralCode = `${refPrefix}${Math.floor(1000 + Math.random() * 9000)}`;

  const student: UserProfile = {
    uid: studentUid,
    email: cleanEmail,
    displayName: lead.fullName.trim().slice(0, 120),
    role: 'student',
    phoneTelegram: lead.phoneTelegram.slice(0, 80),
    city: (lead.city || 'Yangon').slice(0, 80),
    country: (lead.country || 'MM').slice(0, 12),
    countryName: (lead.countryName || 'Myanmar').slice(0, 80),
    timeZone: normalizeTimeZone(lead.timeZone || DEFAULT_SCHOOL_TIMEZONE),
    timeZoneConfirmed: Boolean(lead.timeZone),
    ageGroup: (lead.ageGroup || 'Adult (18+)').slice(0, 40),
    levelHistory: [cohort.levelId],
    referralCode,
    status: 'Active',
    createdAt: now,
    updatedAt: now,
  };

  const safePriceMmk = Math.max(0, Math.round(options.priceMmk));
  const safeDiscountMmk = Math.max(0, Math.round(options.discountMmk));
  const enrId = makeId('enr');
  const enrollment: Enrollment = {
    id: enrId,
    studentId: studentUid,
    studentName: student.displayName,
    studentEmail: student.email,
    classId: cohort.id,
    className: cohort.name,
    levelId: cohort.levelId,
    teacherIds: cohort.teacherIds,
    startDate: getMyanmarTodayIso(),
    pricePlan: options.pricePlan.slice(0, 80),
    priceMmk: safePriceMmk,
    discountMmk: safeDiscountMmk,
    ...(options.hoursTotal ? { hoursTotal: options.hoursTotal, hoursRemaining: options.hoursTotal } : {}),
    status: 'Active',
    sourceLeadId: lead.id,
    notes: lead.referredByCode ? `Converted from lead (Ref: ${lead.referredByCode})` : 'Converted from CRM lead',
    createdAt: now,
    updatedAt: now,
  };

  const invoiceNumber = generateNextInvoiceNumber(options.existingInvoices, options.invoicePrefix || 'HE');
  const netMmk = Math.max(0, safePriceMmk - safeDiscountMmk);
  const invId = makeId('inv');
  const invoice: Invoice = {
    id: invId,
    invoiceNumber,
    studentId: studentUid,
    studentName: student.displayName,
    studentEmail: student.email,
    studentPhoneTelegram: student.phoneTelegram,
    enrollmentId: enrId,
    classId: cohort.id,
    className: cohort.name,
    courseTitle: lead.chosenCourseTitle || cohort.name,
    levelId: cohort.levelId,
    pricePlan: options.pricePlan,
    items: [
      {
        description: `${cohort.name} — ${options.pricePlan}`,
        qty: 1,
        unitPriceMmk: safePriceMmk,
        amountMmk: safePriceMmk,
      },
    ],
    subtotalMmk: safePriceMmk,
    discountMmk: safeDiscountMmk,
    discountLabel: safeDiscountMmk > 0 ? (lead.referredByCode ? `Referral (${lead.referredByCode})` : 'Enrollment discount') : '',
    creditAppliedMmk: 0,
    totalMmk: netMmk,
    paidAmountMmk: netMmk === 0 ? 0 : 0,
    dueDate: options.dueDate,
    status: netMmk === 0 ? 'Paid' : 'Unpaid',
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  };

  const updatedLead: Lead = {
    ...lead,
    stage: 'Enrolled',
    convertedStudentId: studentUid,
    convertedEnrollmentId: enrId,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', studentUid), student);
  if (lead.email && lead.email.includes('@')) {
    const invite: RoleInvite = {
      email: cleanEmail,
      role: 'student',
      displayName: student.displayName,
      invitedBy: actor.uid,
      active: true,
      createdAt: now,
    };
    batch.set(doc(db, 'roles', cleanEmail), invite);
  }
  batch.set(doc(db, 'enrollments', enrId), enrollment);
  batch.set(doc(db, 'invoices', invId), invoice);
  batch.set(doc(db, 'leads', lead.id), updatedLead);

  const nextStudentIds = cohort.studentIds.includes(studentUid)
    ? cohort.studentIds
    : [...cohort.studentIds, studentUid];
  batch.update(doc(db, 'classes', cohort.id), {
    studentIds: nextStudentIds,
    enrolledCount: nextStudentIds.length,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'LEAD_CONVERTED',
      'lead',
      lead.id,
      lead.stage,
      `Converted ${lead.fullName} to student in ${cohort.name} (Invoice ${invoiceNumber}: ${netMmk.toLocaleString()} Ks)`
    );
    return { student, enrollment, invoice, updatedLead };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leads/${lead.id}/convert`);
  }
}

export async function saveTrialSlot(
  slot: Omit<TrialSlot, 'id' | 'updatedAt'> & { id?: string },
  actor: { uid: string; email: string; role: string },
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): Promise<TrialSlot> {
  const id = sanitizeId(slot.id || makeId('tslot'));
  const now = new Date().toISOString();
  const zone = normalizeTimeZone(slot.createdInTimeZone || schoolTimeZone);
  const utcRange =
    slot.startAtUtc && slot.endAtUtc
      ? { startAtUtc: slot.startAtUtc, endAtUtc: slot.endAtUtc, createdInTimeZone: zone }
      : computeSessionUtcRange(slot.date, slot.startTimeMmt, slot.endTimeMmt, 25, zone);

  const payload: TrialSlot = {
    id,
    teacherId: sanitizeId(slot.teacherId),
    teacherName: slot.teacherName.trim().slice(0, 120),
    date: slot.date.slice(0, 20),
    startTimeMmt: slot.startTimeMmt.slice(0, 20),
    endTimeMmt: slot.endTimeMmt.slice(0, 20),
    startAtUtc: utcRange.startAtUtc,
    endAtUtc: utcRange.endAtUtc,
    createdInTimeZone: utcRange.createdInTimeZone,
    ...(slot.meetingUrl ? { meetingUrl: slot.meetingUrl.trim().slice(0, 500) } : {}),
    status: slot.status,
    ...(slot.bookedLeadId ? { bookedLeadId: sanitizeId(slot.bookedLeadId) } : {}),
    ...(slot.bookedStudentName ? { bookedStudentName: slot.bookedStudentName.trim().slice(0, 120) } : {}),
    ...(slot.bookedTimeZone ? { bookedTimeZone: normalizeTimeZone(slot.bookedTimeZone).slice(0, 64) } : {}),
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'trialSlots', id), payload);
    await writeAuditLog(actor, 'TRIAL_SLOT_SAVED', 'trialSlot', id, '', `${payload.date} ${payload.startTimeMmt} (${zone})`);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `trialSlots/${id}`);
  }
}

export async function deleteTrialSlot(
  slotId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'trialSlots', slotId));
    await writeAuditLog(actor, 'TRIAL_SLOT_DELETED', 'trialSlot', slotId, '', 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `trialSlots/${slotId}`);
  }
}

export async function generateRecurringSessionsSkippingHolidays(
  cohort: ClassCohort,
  startDateIso: string,
  weeksCount: number,
  holidays: MyanmarHoliday[],
  existingSessions: ClassSession[],
  actor: { uid: string; email: string; role: string },
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): Promise<{ created: ClassSession[]; skippedHolidays: string[] }> {
  const zone = normalizeTimeZone(cohort.createdInTimeZone || schoolTimeZone);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const holidayMap = new Map(holidays.map((h) => [h.date, h.name]));
  const existingKeySet = new Set(existingSessions.map((s) => `${s.classId}_${s.date}_${s.startTimeMmt}`));

  const start = new Date(`${startDateIso}T00:00:00Z`);
  const totalDays = Math.max(1, Math.min(weeksCount, 16)) * 7;
  const created: ClassSession[] = [];
  const skippedHolidays: string[] = [];

  // Calculate endTimeMmt from scheduleTimeMmt + durationMinutes
  const [sh, sm] = (cohort.scheduleTimeMmt || '19:00').split(':').map(Number);
  const startTotalMins = (sh || 19) * 60 + (sm || 0);
  const endTotalMins = (startTotalMins + (cohort.durationMinutes || 90)) % (24 * 60);
  const endTimeMmt = `${String(Math.floor(endTotalMins / 60)).padStart(2, '0')}:${String(endTotalMins % 60).padStart(2, '0')}`;
  const durationHours = Number(((cohort.durationMinutes || 90) / 60).toFixed(2));

  let sessionIndex = existingSessions.filter((s) => s.classId === cohort.id).length;

  for (let i = 0; i < totalDays; i++) {
    const cur = new Date(start.getTime());
    cur.setUTCDate(start.getUTCDate() + i);
    const iso = cur.toISOString().slice(0, 10);
    const dayShort = dayNames[cur.getUTCDay()];
    if (!cohort.scheduleDays.includes(dayShort)) continue;

    const holName = holidayMap.get(iso);
    if (holName) {
      skippedHolidays.push(`${iso} (${holName})`);
      continue;
    }

    const dupKey = `${cohort.id}_${iso}_${cohort.scheduleTimeMmt}`;
    if (existingKeySet.has(dupKey)) continue;

    sessionIndex += 1;
    const utcRange = computeSessionUtcRange(iso, cohort.scheduleTimeMmt, endTimeMmt, cohort.durationMinutes || 90, zone);
    const sess: ClassSession = {
      id: buildDeterministicSessionId(cohort.id, iso, cohort.scheduleTimeMmt),
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      teacherIds: cohort.teacherIds,
      studentIds: cohort.studentIds,
      guardianIds: cohort.guardianIds || [],
      date: iso,
      startTimeMmt: cohort.scheduleTimeMmt,
      endTimeMmt,
      startAtUtc: utcRange.startAtUtc,
      endAtUtc: utcRange.endAtUtc,
      createdInTimeZone: utcRange.createdInTimeZone,
      durationHours,
      topic: `${cohort.levelId} Live Session #${sessionIndex}`,
      meetingUrl: cohort.meetingUrl || '',
      attendanceConfirmed: false,
      status: 'Scheduled',
    };
    created.push(sess);
  }

  if (created.length > 0) {
    const batch = writeBatch(db);
    for (const s of created) {
      batch.set(doc(db, 'sessions', s.id), s);
    }
    try {
      await batch.commit();
      await writeAuditLog(
        actor,
        'RECURRING_SESSIONS_GENERATED',
        'class',
        cohort.id,
        '',
        `Generated ${created.length} sessions (skipped ${skippedHolidays.length} Myanmar holidays)`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `sessions/batch_${cohort.id}`);
    }
  }

  return { created, skippedHolidays };
}

export async function createRescheduleRequest(
  reqInput: Omit<RescheduleRequest, 'id' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<RescheduleRequest> {
  const id = makeId('resch');
  const now = new Date().toISOString();
  const payload: RescheduleRequest = {
    ...reqInput,
    id,
    sessionId: sanitizeId(reqInput.sessionId),
    classId: sanitizeId(reqInput.classId),
    studentId: sanitizeId(reqInput.studentId),
    reason: reqInput.reason.trim().slice(0, 600),
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'rescheduleRequests', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rescheduleRequests/${id}`);
  }
}

export async function reviewRescheduleRequest(
  req: RescheduleRequest,
  decision: Extract<RescheduleStatus, 'Approved' | 'Declined'>,
  reviewNote: string,
  actor: { uid: string; email: string; role: string }
): Promise<RescheduleRequest> {
  const now = new Date().toISOString();
  const updated: RescheduleRequest = {
    ...req,
    status: decision,
    reviewedBy: actor.uid,
    reviewNote: reviewNote.trim().slice(0, 600),
    updatedAt: now,
  };
  try {
    await updateDoc(doc(db, 'rescheduleRequests', req.id), {
      status: decision,
      reviewedBy: actor.uid,
      reviewNote: updated.reviewNote,
      updatedAt: now,
    });
    await writeAuditLog(
      actor,
      'RESCHEDULE_REVIEWED',
      'rescheduleRequest',
      req.id,
      req.status,
      `${decision} for ${req.studentName} (${req.proposedDate} ${req.proposedTimeMmt})`
    );
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rescheduleRequests/${req.id}`);
  }
}

export async function saveAnnouncement(
  annInput: Omit<Announcement, 'id' | 'readBy' | 'createdAt'> & { id?: string; readBy?: string[]; createdAt?: string },
  actor: { uid: string; email: string; role: string }
): Promise<Announcement> {
  const id = sanitizeId(annInput.id || makeId('ann'));
  const now = new Date().toISOString();
  const payload: Announcement = {
    id,
    title: annInput.title.trim().slice(0, 180),
    body: annInput.body.trim().slice(0, 4000),
    targetScope: annInput.targetScope,
    ...(annInput.targetLevelId ? { targetLevelId: annInput.targetLevelId.slice(0, 32) } : {}),
    ...(annInput.targetClassId ? { targetClassId: sanitizeId(annInput.targetClassId) } : {}),
    ...(annInput.targetStudentId ? { targetStudentId: sanitizeId(annInput.targetStudentId) } : {}),
    pinned: Boolean(annInput.pinned),
    readBy: annInput.readBy && annInput.readBy.length > 0 ? annInput.readBy : [actor.uid],
    authorUid: sanitizeId(annInput.authorUid || actor.uid),
    authorName: annInput.authorName.trim().slice(0, 120),
    createdAt: annInput.createdAt || now,
  };
  try {
    await setDoc(doc(db, 'announcements', id), payload);
    await writeAuditLog(actor, 'ANNOUNCEMENT_POSTED', 'announcement', id, '', payload.title);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `announcements/${id}`);
  }
}

export async function markAnnouncementRead(announcement: Announcement, readerUid: string): Promise<string[]> {
  if (announcement.readBy.includes(readerUid)) return announcement.readBy;
  const nextReadBy = [...announcement.readBy, readerUid].slice(0, 200);
  try {
    await updateDoc(doc(db, 'announcements', announcement.id), { readBy: nextReadBy });
    return nextReadBy;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `announcements/${announcement.id}`);
  }
}

export async function deleteAnnouncement(
  annId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'announcements', annId));
    await writeAuditLog(actor, 'ANNOUNCEMENT_DELETED', 'announcement', annId, '', 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `announcements/${annId}`);
  }
}

export async function sendDirectMessage(
  msgInput: Omit<DirectMessage, 'id' | 'readBy' | 'createdAt'>
): Promise<DirectMessage> {
  const id = makeId('msg');
  const now = new Date().toISOString();
  // Explicitly include ONLY the 12 fields allowed by isValidDirectMessage (never send `classId`)
  const firestorePayload = stripUndefinedDeep({
    id,
    threadId: (msgInput.threadId || `thread_${sanitizeId(msgInput.studentId)}`).slice(0, 128),
    studentId: sanitizeId(msgInput.studentId),
    studentName: (msgInput.studentName || 'Student').trim().slice(0, 120),
    ...(msgInput.guardianUid ? { guardianUid: msgInput.guardianUid.slice(0, 128) } : {}),
    teacherIds: (msgInput.teacherIds || []).slice(0, 5),
    senderUid: sanitizeId(msgInput.senderUid),
    senderName: (msgInput.senderName || 'User').trim().slice(0, 120),
    senderRole: msgInput.senderRole,
    body: msgInput.body.trim().slice(0, 3000),
    readBy: [sanitizeId(msgInput.senderUid)],
    createdAt: now,
  });
  try {
    await setDoc(doc(db, 'messages', id), firestorePayload);
    return {
      ...(firestorePayload as unknown as DirectMessage),
      ...(msgInput.classId ? { classId: msgInput.classId } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${id}`);
  }
}

export async function createDirectMessage(
  msgInput: Partial<DirectMessage> & {
    studentId: string;
    studentName: string;
    senderUid: string;
    senderName: string;
    senderRole: DirectMessage['senderRole'];
    body: string;
  },
  _actor?: { uid: string; email: string; role: string; displayName?: string }
): Promise<DirectMessage> {
  return sendDirectMessage({
    threadId: msgInput.threadId || `thread_${sanitizeId(msgInput.studentId)}`,
    studentId: msgInput.studentId,
    studentName: msgInput.studentName,
    classId: msgInput.classId,
    teacherIds: msgInput.teacherIds || [],
    guardianUid: msgInput.guardianUid,
    senderUid: msgInput.senderUid,
    senderName: msgInput.senderName,
    senderRole: msgInput.senderRole,
    body: msgInput.body,
  });
}

export async function createNotification(
  notifInput: Omit<AppNotification, 'id' | 'read' | 'createdAt'>
): Promise<AppNotification> {
  const id = makeId('notif');
  const now = new Date().toISOString();
  const payload: AppNotification = {
    ...notifInput,
    id,
    recipientUid: sanitizeId(notifInput.recipientUid),
    title: notifInput.title.trim().slice(0, 180),
    body: notifInput.body.trim().slice(0, 800),
    read: false,
    createdAt: now,
  };
  try {
    await setDoc(doc(db, 'notifications', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function saveMessageTemplate(
  tpl: Omit<MessageTemplate, 'updatedAt'>,
  actor: { uid: string; email: string; role: string }
): Promise<MessageTemplate> {
  const id = sanitizeId(tpl.id || makeId('tpl'));
  const now = new Date().toISOString();
  const payload: MessageTemplate = {
    id,
    category: tpl.category,
    title: tpl.title.trim().slice(0, 140),
    body: tpl.body.trim().slice(0, 3000),
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'templates', id), payload);
    await writeAuditLog(actor, 'TEMPLATE_SAVED', 'template', id, '', payload.title);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `templates/${id}`);
  }
}

export async function deleteMessageTemplate(
  tplId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'templates', tplId));
    await writeAuditLog(actor, 'TEMPLATE_DELETED', 'template', tplId, '', 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `templates/${tplId}`);
  }
}

export async function savePublicSiteConfig(
  config: PublicSiteConfig,
  actor: { uid: string; email: string; role: string }
): Promise<PublicSiteConfig> {
  const payload: PublicSiteConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'settings', 'public'), payload);
    await writeAuditLog(actor, 'PUBLIC_SETTINGS_UPDATED', 'settings', 'public', '', 'Updated public testimonials, FAQs, holidays, placement bank & legal docs');
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/public');
  }
}

// ==========================================
// Phase 5A: User-Friendly + Full Manual Control
// ==========================================

export async function recordVersionSnapshot(
  entityType: VersionedEntityType,
  entityId: string,
  entityLabel: string,
  snapshotObj: unknown,
  actor: { uid: string; email: string; role: string },
  reason?: string
): Promise<VersionSnapshot> {
  const id = makeId('ver');
  const now = new Date().toISOString();
  const payload: VersionSnapshot = {
    id,
    entityType,
    entityId: sanitizeId(entityId),
    entityLabel: entityLabel.trim().slice(0, 180),
    snapshotJson: JSON.stringify(snapshotObj).slice(0, 48000),
    changedBy: sanitizeId(actor.uid),
    changedByEmail: actor.email.slice(0, 200),
    ...(reason ? { reason: reason.trim().slice(0, 500) } : {}),
    createdAt: now,
  };
  try {
    await setDoc(doc(db, 'versionHistory', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `versionHistory/${id}`);
  }
}

const VERSION_ENTITY_TO_COLLECTION: Record<VersionedEntityType, string> = {
  quiz: 'quizzes',
  lesson: 'lessonItems',
  grade: 'grades',
  invoice: 'invoices',
  settings: 'settings',
  class: 'classes',
  course: 'courses',
  student: 'users',
};

export async function restoreVersionSnapshot(
  snapshot: VersionSnapshot,
  actor: { uid: string; email: string; role: string }
): Promise<Record<string, unknown>> {
  const col = VERSION_ENTITY_TO_COLLECTION[snapshot.entityType];
  const parsed = JSON.parse(snapshot.snapshotJson) as Record<string, unknown>;
  const restored = { ...parsed, updatedAt: new Date().toISOString() };
  try {
    await setDoc(doc(db, col, snapshot.entityId), restored);
    await writeAuditLog(
      actor,
      'VERSION_RESTORED',
      snapshot.entityType,
      snapshot.entityId,
      '',
      `Restored "${snapshot.entityLabel}" to snapshot from ${snapshot.createdAt}`
    );
    return restored;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${col}/${snapshot.entityId}`);
  }
}

export async function moveToTrash(params: {
  collectionName: string;
  docId: string;
  label: string;
  payload: unknown;
  actor: { uid: string; email: string; role: string };
  reason?: string;
}): Promise<TrashItem> {
  const { collectionName, docId, label, payload, actor, reason } = params;
  const id = makeId('trash');
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const trashDoc: TrashItem = {
    id,
    collectionName: collectionName.slice(0, 60),
    originalId: sanitizeId(docId),
    label: label.trim().slice(0, 180),
    payloadJson: JSON.stringify(payload).slice(0, 48000),
    deletedBy: sanitizeId(actor.uid),
    deletedByEmail: actor.email.slice(0, 200),
    ...(reason ? { reason: reason.trim().slice(0, 500) } : {}),
    deletedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'trash', id), trashDoc);
  batch.delete(doc(db, collectionName, docId));
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'MOVED_TO_TRASH',
      collectionName,
      docId,
      label,
      `Moved to Trash (30 days)${reason ? ` · Reason: ${reason}` : ''}`
    );
    return trashDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `trash/${id}`);
  }
}

export async function restoreFromTrash(
  item: TrashItem,
  actor: { uid: string; email: string; role: string }
): Promise<Record<string, unknown>> {
  const parsed = JSON.parse(item.payloadJson) as Record<string, unknown>;
  const restored = { ...parsed, updatedAt: new Date().toISOString() };
  try {
    await setDoc(doc(db, item.collectionName, item.originalId), restored);
    if (actor.role === 'owner') {
      await deleteDoc(doc(db, 'trash', item.id));
    }
    await writeAuditLog(
      actor,
      'RESTORED_FROM_TRASH',
      item.collectionName,
      item.originalId,
      'Trash',
      `Restored "${item.label}"`
    );
    return restored;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${item.collectionName}/${item.originalId}`);
  }
}

export async function emptyTrashPermanently(
  items: TrashItem[],
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  if (items.length === 0) return;
  const batch = writeBatch(db);
  for (const item of items) {
    batch.delete(doc(db, 'trash', item.id));
  }
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'TRASH_EMPTIED',
      'trash',
      'batch',
      `${items.length} item(s)`,
      'Permanently deleted by Owner'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'trash');
  }
}

export async function saveCommentBankItem(
  item: Omit<CommentBankItem, 'id' | 'updatedAt'> & { id?: string }
): Promise<CommentBankItem> {
  const id = sanitizeId(item.id || makeId('cb'));
  const cleanShortcut = item.shortcut
    .trim()
    .toLowerCase()
    .replace(/^#/, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  const payload: CommentBankItem = {
    id,
    skill: item.skill,
    levelId: (item.levelId || 'ALL').slice(0, 32),
    shortcut: cleanShortcut || 'note',
    text: item.text.trim().slice(0, 2000),
    authorUid: sanitizeId(item.authorUid),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'commentBank', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `commentBank/${id}`);
  }
}

export async function deleteCommentBankItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'commentBank', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `commentBank/${id}`);
  }
}

export async function saveReusableRubric(
  rubric: Omit<ReusableRubric, 'id' | 'updatedAt'> & { id?: string },
  actor: { uid: string; email: string; role: string }
): Promise<ReusableRubric> {
  const id = sanitizeId(rubric.id || makeId('rrub'));
  const maxScore = rubric.criteria.reduce((sum, c) => sum + Math.max(1, Number(c.maxPoints) || 5), 0);
  const payload: ReusableRubric = {
    id,
    title: rubric.title.trim().slice(0, 140),
    skill: rubric.skill,
    levelId: (rubric.levelId || 'ALL').slice(0, 32),
    ...(rubric.description ? { description: rubric.description.trim().slice(0, 500) } : {}),
    criteria: rubric.criteria.slice(0, 12),
    maxScore: Math.max(1, maxScore),
    published: Boolean(rubric.published),
    createdBy: sanitizeId(rubric.createdBy || actor.uid),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'rubricLibrary', id), payload);
    await writeAuditLog(actor, 'RUBRIC_LIBRARY_SAVED', 'rubricLibrary', id, '', payload.title);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rubricLibrary/${id}`);
  }
}

export async function deleteReusableRubric(
  id: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rubricLibrary', id));
    await writeAuditLog(actor, 'RUBRIC_LIBRARY_DELETED', 'rubricLibrary', id, id, 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rubricLibrary/${id}`);
  }
}

export async function reorderItemsOrder(
  collectionName: 'lessonItems' | 'units',
  orderedItems: Array<{ id: string; order?: number; unitNumber?: number }>
): Promise<void> {
  if (orderedItems.length === 0) return;
  const batch = writeBatch(db);
  for (const item of orderedItems) {
    if (collectionName === 'lessonItems') {
      batch.update(doc(db, 'lessonItems', item.id), { order: Number(item.order) || 1 });
    } else {
      batch.update(doc(db, 'units', item.id), { unitNumber: Number(item.unitNumber) || 1 });
    }
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, collectionName);
  }
}

export async function updateRecordWithAuditAndHistory(params: {
  collectionName: string;
  docId: string;
  previousRecord: Record<string, unknown>;
  nextRecord: Record<string, unknown>;
  actor: { uid: string; email: string; role: string };
  label: string;
  versionEntityType?: VersionedEntityType;
  reason?: string;
}): Promise<Record<string, unknown>> {
  const { collectionName, docId, previousRecord, nextRecord, actor, label, versionEntityType, reason } = params;
  const now = new Date().toISOString();
  const merged: Record<string, unknown> = {
    ...nextRecord,
    updatedAt: now,
  };
  try {
    if (versionEntityType) {
      await recordVersionSnapshot(versionEntityType, docId, label, previousRecord, actor, reason);
    }
    await setDoc(doc(db, collectionName, docId), merged);
    await writeAuditLog(
      actor,
      'MANUAL_RECORD_EDITED',
      collectionName,
      docId,
      label,
      reason ? `Edited "${label}" · Reason: ${reason}` : `Edited "${label}"`
    );
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${docId}`);
  }
}

export interface ClassWizardSavePayload {
  cohort: ClassCohort;
  sessions: ClassSession[];
  copiedLessons: LessonItem[];
  copiedQuizzes: Quiz[];
  importedStudents: Array<{ name: string; email: string; phone?: string }>;
  existingUsers: UserProfile[];
}

export async function saveClassFromWizard(
  payload: ClassWizardSavePayload,
  actor: { uid: string; email: string; role: string }
): Promise<{
  cohort: ClassCohort;
  joinCode: JoinCode;
  sessions: ClassSession[];
  copiedLessons: LessonItem[];
  copiedQuizzes: Quiz[];
  createdEnrollments: Enrollment[];
  createdUsers: UserProfile[];
}> {
  const now = new Date().toISOString();
  const classId = sanitizeId(payload.cohort.id || makeId('class'));
  const cleanJoinCode = (
    payload.cohort.joinCode ||
    `${payload.cohort.levelId}-WIZ-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  )
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);

  const createdUsers: UserProfile[] = [];
  const createdEnrollments: Enrollment[] = [];
  const studentIds = new Set<string>(payload.cohort.studentIds || []);

  const ops: Array<{ col: string; id: string; data: unknown }> = [];

  const safeLevelId = sanitizeId(payload.cohort.levelId || 'B2');

  // Process imported/added students
  for (const stu of payload.importedStudents) {
    const cleanEmail = stu.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) continue;
    const matched = payload.existingUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    let stuUid = matched?.uid;
    const stuName = matched?.displayName || stu.name.trim() || cleanEmail.split('@')[0];

    if (!stuUid) {
      stuUid = makeId('stu');
      const newProfile: UserProfile = {
        uid: stuUid,
        email: cleanEmail,
        displayName: stuName.slice(0, 120),
        role: 'student',
        phoneTelegram: (stu.phone || '').trim().slice(0, 80),
        joinedWithCode: cleanJoinCode,
        activeLevelIds: [safeLevelId],
        levelHistory: [safeLevelId],
        status: 'Active',
        createdAt: now,
        updatedAt: now,
      };
      createdUsers.push(newProfile);
      ops.push({ col: 'users', id: stuUid, data: newProfile });
      ops.push({
        col: 'roles',
        id: cleanEmail,
        data: {
          email: cleanEmail,
          role: 'student',
          displayName: stuName.slice(0, 120),
          active: true,
          invitedBy: actor.uid || actor.email,
          createdAt: now,
        },
      });
    } else if (matched) {
      const nextActiveLevels = Array.from(
        new Set([...(matched.activeLevelIds || []), safeLevelId])
      ).slice(0, 12);
      const nextLevelHistory = Array.from(
        new Set([...(matched.levelHistory || []), safeLevelId])
      ).slice(0, 12);
      ops.push({
        col: 'users',
        id: matched.uid,
        data: stripUndefinedDeep({
          ...matched,
          role: matched.role === 'pending' ? 'student' : matched.role,
          status: 'Active',
          joinedWithCode: matched.joinedWithCode || cleanJoinCode,
          activeLevelIds: nextActiveLevels,
          levelHistory: nextLevelHistory,
          updatedAt: now,
        }),
      });
    }

    studentIds.add(stuUid);
    const enrId = sanitizeId(`enr_${stuUid}_${classId}`);
    const enr: Enrollment = {
      id: enrId,
      studentId: stuUid,
      studentName: stuName.slice(0, 120),
      studentEmail: cleanEmail,
      classId,
      className: payload.cohort.name.trim().slice(0, 140),
      levelId: payload.cohort.levelId,
      teacherIds: payload.cohort.teacherIds.slice(0, 5),
      startDate: payload.cohort.startDate,
      pricePlan:
        payload.cohort.type === 'free-charity'
          ? 'Free / Scholarship'
          : payload.cohort.discountLabel || 'Standard',
      priceMmk:
        payload.cohort.type === 'free-charity'
          ? 0
          : Math.max(0, Number(payload.cohort.priceMmk) || 0),
      discountMmk: 0,
      status: 'Active',
      joinCodeUsed: cleanJoinCode,
      createdAt: now,
      updatedAt: now,
    };
    createdEnrollments.push(enr);
    ops.push({ col: 'enrollments', id: enrId, data: enr });
  }

  const finalStudentIds = Array.from(studentIds).slice(0, 50);

  // Also ensure any existing user selected directly into finalStudentIds has safeLevelId in activeLevelIds
  for (const stuUid of finalStudentIds) {
    const existingStu = payload.existingUsers.find((u) => u.uid === stuUid);
    if (!existingStu) continue;
    const hasLevel = (existingStu.activeLevelIds || []).some((l) => isSameLevel(l, safeLevelId));
    if (!hasLevel || existingStu.role === 'pending') {
      const nextActiveLevels = Array.from(
        new Set([...(existingStu.activeLevelIds || []), safeLevelId])
      ).slice(0, 12);
      const nextLevelHistory = Array.from(
        new Set([...(existingStu.levelHistory || []), safeLevelId])
      ).slice(0, 12);
      ops.push({
        col: 'users',
        id: existingStu.uid,
        data: stripUndefinedDeep({
          ...existingStu,
          role: existingStu.role === 'pending' ? 'student' : existingStu.role,
          status: 'Active',
          joinedWithCode: existingStu.joinedWithCode || cleanJoinCode,
          activeLevelIds: nextActiveLevels,
          levelHistory: nextLevelHistory,
          updatedAt: now,
        }),
      });
    }
  }
  const safeCourseId = sanitizeId(
    payload.cohort.courseId || `course_${safeLevelId.toLowerCase()}`
  );
  const safeTeacherIds = (
    payload.cohort.teacherIds?.length ? payload.cohort.teacherIds : [actor.uid]
  )
    .filter(Boolean)
    .slice(0, 5);
  const finalCohort: ClassCohort = stripUndefinedDeep({
    ...payload.cohort,
    id: classId,
    name: (payload.cohort.name || `${safeLevelId} Class`).trim().slice(0, 140),
    levelId: safeLevelId,
    courseId: safeCourseId,
    teacherIds: safeTeacherIds,
    joinCode: cleanJoinCode,
    joinCodeExpiresAt: (payload.cohort.joinCodeExpiresAt || payload.cohort.endDate || '').slice(0, 40),
    studentIds: finalStudentIds,
    enrolledCount: finalStudentIds.length,
    topics: (payload.cohort.topics || []).slice(0, 150),
    linkedPracticeSetIds: (payload.cohort.linkedPracticeSetIds || []).slice(0, 150),
    skippedDates: (payload.cohort.skippedDates || []).slice(0, 150),
    defaultReleaseMode: payload.cohort.defaultReleaseMode === 'hidden' ? 'hidden' : 'open_now',
    updatedAt: now,
    createdAt: payload.cohort.createdAt || now,
  });

  const teacherDisplay =
    (finalCohort.teacherNames && finalCohort.teacherNames.filter(Boolean).join(', ')) ||
    'Teacher Hein';
  const scheduleSummary = `${(finalCohort.scheduleDays || []).join('/')} ${finalCohort.scheduleTimeMmt || ''}`.trim();

  const joinCodeDoc: JoinCode = stripUndefinedDeep({
    code: cleanJoinCode,
    classId,
    className: finalCohort.name,
    levelId: finalCohort.levelId,
    courseId: finalCohort.courseId,
    teacherIds: finalCohort.teacherIds,
    teacherName: teacherDisplay.slice(0, 140),
    scheduleSummary: scheduleSummary.slice(0, 140),
    startDate: (finalCohort.startDate || '').slice(0, 20),
    active: finalCohort.joinCodeActive,
    expiresAt: finalCohort.joinCodeExpiresAt,
    usedCount: finalCohort.enrolledCount,
    maxUses: finalCohort.capacity,
    createdAt: now,
  });

  ops.push({ col: 'classes', id: classId, data: finalCohort });
  ops.push({ col: 'joinCodes', id: cleanJoinCode, data: joinCodeDoc });

  const savedSessions: ClassSession[] = payload.sessions.map((s, idx) => {
    const sid = sanitizeId(
      s.date
        ? buildDeterministicSessionId(classId, s.date, s.startTimeMmt)
        : s.id && !s.id.startsWith('wiz_sess_')
          ? s.id
          : `${classId}_sess_${idx + 1}`
    );
    const sessionDoc: ClassSession = toFirestoreSessionPayload({
      ...s,
      id: sid,
      classId,
      className: finalCohort.name,
      levelId: finalCohort.levelId,
      teacherIds: finalCohort.teacherIds,
      studentIds: finalStudentIds,
      guardianIds: finalCohort.guardianIds || [],
    });
    ops.push({ col: 'sessions', id: sid, data: sessionDoc });
    return sessionDoc;
  });

  const savedLessons: LessonItem[] = payload.copiedLessons.map((li, idx) => {
    const lid = sanitizeId(
      li.lessonCode ? `li_${classId}_${li.lessonCode}` : makeId('li')
    );
    const lessonDoc: LessonItem = stripUndefinedDeep({
      ...li,
      id: lid,
      classId,
      levelId: finalCohort.levelId,
      scope: 'class',
      teacherIds: finalCohort.teacherIds,
      studentIds: finalStudentIds,
      order: li.order || idx + 1,
      practiceSetId:
        li.practiceSetId || (li.lessonCode ? `${li.lessonCode}-PRAC` : undefined),
      createdBy: actor.uid,
    });
    ops.push({ col: 'lessonItems', id: lid, data: lessonDoc });
    return lessonDoc;
  });

  // Never duplicate master practice sets when using level template; only write copiedQuizzes if explicitly non-empty
  const savedQuizzes: Quiz[] = payload.copiedQuizzes.map((qz) => {
    const qid = makeId('quiz');
    const quizDoc: Quiz = stripUndefinedDeep({
      ...qz,
      id: qid,
      classId,
      levelId: finalCohort.levelId,
      teacherIds: finalCohort.teacherIds,
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
    ops.push({ col: 'quizzes', id: qid, data: quizDoc });
    return quizDoc;
  });

  try {
    // Commit in safe chunks of 25 docs per batch to stay well under Firestore's 1,000 rule function-call limit
    const CHUNK_SIZE = 25;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(doc(db, op.col, op.id), stripUndefinedDeep(op.data));
      }
      await batch.commit();
    }

    await writeAuditLog(
      actor,
      'CLASS_WIZARD_SAVED',
      'class',
      classId,
      '',
      `${finalCohort.name} · ${savedSessions.length} sessions · ${savedLessons.length} lessons · ${finalCohort.linkedPracticeSetIds?.length || 0} linked practice sets`
    );
    return {
      cohort: finalCohort,
      joinCode: joinCodeDoc,
      sessions: savedSessions,
      copiedLessons: savedLessons,
      copiedQuizzes: savedQuizzes,
      createdEnrollments,
      createdUsers,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${classId}`);
  }
}

export async function applyLevelTemplateToExistingClass(
  params: {
    cohort: ClassCohort;
    missingLessons: LessonItem[];
    mergedLinkedPracticeSetIds: string[];
    mergedLessonSchedule: Record<string, string>;
    mergedTopics: string[];
    defaultReleaseMode: 'follow_schedule' | 'open_now' | 'hidden';
    defaultSpeakingMode: 'optional' | 'required' | 'hidden';
    includeOptionalLessons: boolean;
  },
  actor: { uid: string; email: string; role: string }
): Promise<{
  updatedCohort: ClassCohort;
  savedLessons: LessonItem[];
}> {
  const now = new Date().toISOString();
  const classId = sanitizeId(params.cohort.id);
  const updatedCohort: ClassCohort = stripUndefinedDeep({
    ...params.cohort,
    id: classId,
    defaultReleaseMode: params.defaultReleaseMode,
    defaultSpeakingMode: params.defaultSpeakingMode,
    includeOptionalLessons: params.includeOptionalLessons,
    linkedPracticeSetIds: params.mergedLinkedPracticeSetIds.slice(0, 150),
    lessonSchedule: params.mergedLessonSchedule,
    topics: params.mergedTopics.slice(0, 40),
    templateAppliedAt: now,
    updatedAt: now,
  });

  const ops: Array<{ col: string; id: string; data: unknown }> = [
    { col: 'classes', id: classId, data: updatedCohort },
  ];

  const savedLessons: LessonItem[] = params.missingLessons.map((li, idx) => {
    const lid = sanitizeId(
      li.lessonCode ? `li_${classId}_${li.lessonCode}` : makeId('li')
    );
    const lessonDoc: LessonItem = stripUndefinedDeep({
      ...li,
      id: lid,
      classId,
      levelId: updatedCohort.levelId,
      scope: 'class',
      teacherIds: updatedCohort.teacherIds,
      studentIds: updatedCohort.studentIds,
      order: li.order || idx + 1,
      practiceSetId:
        li.practiceSetId || (li.lessonCode ? `${li.lessonCode}-PRAC` : undefined),
      createdBy: actor.uid,
    });
    ops.push({ col: 'lessonItems', id: lid, data: lessonDoc });
    return lessonDoc;
  });

  try {
    const CHUNK_SIZE = 25;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(doc(db, op.col, op.id), stripUndefinedDeep(op.data));
      }
      await batch.commit();
    }

    await writeAuditLog(
      actor,
      'CLASS_TEMPLATE_APPLIED',
      'class',
      classId,
      '',
      `${updatedCohort.name} · +${savedLessons.length} missing lessons added · ${updatedCohort.linkedPracticeSetIds?.length || 0} linked sets`
    );

    return { updatedCohort, savedLessons };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${classId}`);
  }
}

export async function restoreFullJsonBackup(
  backup: Record<string, unknown>,
  actor: { uid: string; email: string; role: string }
): Promise<number> {
  const collectionMap: Record<string, string> = {
    levels: 'levels',
    courses: 'courses',
    classes: 'classes',
    sessions: 'sessions',
    enrollments: 'enrollments',
    units: 'units',
    lessonItems: 'lessonItems',
    quizzes: 'quizzes',
    grades: 'grades',
    invoices: 'invoices',
    pricePlans: 'pricePlans',
    coupons: 'coupons',
    expenses: 'expenses',
    payroll: 'payroll',
    leads: 'leads',
    announcements: 'announcements',
    templates: 'templates',
    commentBank: 'commentBank',
    rubricLibrary: 'rubricLibrary',
  };

  let count = 0;
  const writes: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  for (const [key, colName] of Object.entries(collectionMap)) {
    const arr = backup[key];
    if (Array.isArray(arr)) {
      for (const entry of arr) {
        if (entry && typeof entry === 'object') {
          const rec = entry as Record<string, unknown>;
          const id = String(rec.id || rec.code || rec.uid || '');
          if (id) {
            writes.push({ col: colName, id: sanitizeId(id), data: rec });
          }
        }
      }
    }
  }

  // Commit in chunks of 350 to stay safely under Firestore's 500 batch limit
  for (let i = 0; i < writes.length; i += 350) {
    const chunk = writes.slice(i, i + 350);
    const batch = writeBatch(db);
    for (const w of chunk) {
      batch.set(doc(db, w.col, w.id), w.data);
      count++;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'backupRestore');
    }
  }

  await writeAuditLog(
    actor,
    'JSON_BACKUP_RESTORED',
    'settings',
    'backup',
    '',
    `Restored ${count} record(s) from JSON backup`
  );
  return count;
}

// ==========================================
// Part 5B: Question Bank, AI Drafts Tray & Manual Score Override
// ==========================================

export async function saveQuestionBankItem(
  item: QuestionBankItem,
  actor: { uid: string; email: string; role: string }
): Promise<QuestionBankItem> {
  const cleanId = sanitizeId(item.id || makeId('qb'));
  const now = new Date().toISOString();
  const payload: QuestionBankItem = {
    ...item,
    id: cleanId,
    levelId: sanitizeId(item.levelId || 'B2'),
    unitNumber: Math.max(0, Math.min(50, Number(item.unitNumber ?? 1))),
    skill: item.skill || 'Grammar',
    difficulty: item.difficulty || 'medium',
    tags: (item.tags || []).slice(0, 20),
    authorName: 'Teacher Hein',
    status: 'Approved',
    createdAt: item.createdAt || now,
    updatedAt: now,
  };
  const cleanPayload = stripUndefinedDeep(payload);
  try {
    await setDoc(doc(db, 'questionBank', cleanId), cleanPayload);

    // Master Practice Set Sync: if this question belongs to a lesson practice set (<lessonCode>-PRAC),
    // update the question inside that master Quiz document too so all classes of that level see the update immediately!
    const masterSetId = cleanPayload.lessonCode ? `${cleanPayload.lessonCode}-PRAC` : '';
    if (masterSetId) {
      try {
        const quizRef = doc(db, 'quizzes', sanitizeId(masterSetId));
        const quizSnap = await getDoc(quizRef);
        if (quizSnap.exists()) {
          const quizData = quizSnap.data() as Quiz;
          if (Array.isArray(quizData.questions)) {
            let changed = false;
            const updatedQuestions = quizData.questions.map((q) => {
              if (q.id === cleanId) {
                changed = true;
                return stripUndefinedDeep({
                  ...q,
                  type: cleanPayload.type,
                  prompt: cleanPayload.prompt,
                  options: cleanPayload.options,
                  correctLetter: cleanPayload.correctLetter,
                  correctLetters: cleanPayload.correctLetters,
                  correctBoolean: cleanPayload.correctBoolean,
                  acceptedAnswers: cleanPayload.acceptedAnswers,
                  ignoreCaseAndSpaces: cleanPayload.ignoreCaseAndSpaces,
                  explanation: cleanPayload.explanation,
                  points: cleanPayload.points,
                  isOptional: cleanPayload.isOptional,
                });
              }
              return q;
            });
            if (changed) {
              await setDoc(
                quizRef,
                stripUndefinedDeep({
                  ...quizData,
                  questions: updatedQuestions,
                  updatedAt: now,
                })
              );
            }
          }
        }
      } catch {
        // Non-fatal if master quiz doc wasn't found
      }
    }

    await writeAuditLog(
      actor,
      'QUESTION_BANK_SAVED',
      'questionBank',
      cleanId,
      '',
      `${cleanPayload.levelId} U${cleanPayload.unitNumber} · ${cleanPayload.prompt.slice(0, 120)}`
    );
    return cleanPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `questionBank/${cleanId}`);
  }
}

export async function deleteQuestionBankItem(
  itemId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'questionBank', itemId));
    await writeAuditLog(actor, 'QUESTION_BANK_DELETED', 'questionBank', itemId, itemId, '');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `questionBank/${itemId}`);
  }
}

export async function saveQuestionDraft(draft: QuestionBankItem): Promise<QuestionBankItem> {
  const cleanId = sanitizeId(draft.id || makeId('qdraft'));
  const now = new Date().toISOString();
  const payload: QuestionBankItem = stripUndefinedDeep({
    ...draft,
    id: cleanId,
    levelId: sanitizeId(draft.levelId || 'B2'),
    unitNumber: Math.max(1, Math.min(50, Number(draft.unitNumber) || 1)),
    skill: draft.skill || 'Grammar',
    difficulty: draft.difficulty || 'medium',
    tags: (draft.tags || []).slice(0, 20),
    authorName: 'Teacher Hein',
    status: 'Draft',
    aiAssisted: draft.aiAssisted !== false,
    aiDraftNote: draft.aiDraftNote || 'AI-assisted draft (private staff history)',
    createdAt: draft.createdAt || now,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'questionDrafts', cleanId), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `questionDrafts/${cleanId}`);
  }
}

export async function deleteQuestionDraft(draftId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'questionDrafts', draftId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `questionDrafts/${draftId}`);
  }
}

export async function approveQuestionDraft(
  draft: QuestionBankItem,
  actor: { uid: string; email: string; role: string }
): Promise<QuestionBankItem> {
  const approvedId = sanitizeId(`qb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const now = new Date().toISOString();
  const approved: QuestionBankItem = stripUndefinedDeep({
    ...draft,
    id: approvedId,
    authorName: 'Teacher Hein',
    status: 'Approved',
    aiAssisted: draft.aiAssisted ?? true,
    aiDraftNote: draft.aiDraftNote || 'AI-assisted draft — reviewed and approved by Teacher Hein',
    createdAt: now,
    updatedAt: now,
  });
  const batch = writeBatch(db);
  batch.set(doc(db, 'questionBank', approvedId), approved);
  batch.delete(doc(db, 'questionDrafts', draft.id));
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'QUESTION_DRAFT_APPROVED',
      'questionBank',
      approvedId,
      `draft:${draft.id}`,
      `Approved as Teacher Hein: ${approved.prompt.slice(0, 100)}`
    );
    return approved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `questionBank/${approvedId}`);
  }
}

export async function overrideQuizAttemptScore(params: {
  attempt: QuizAttempt;
  newScore: number;
  reason: string;
  actor: { uid: string; email: string; role: string };
}): Promise<QuizAttempt> {
  const { attempt, newScore, reason, actor } = params;
  const clampedScore = Math.max(0, Math.min(attempt.maxScore, Number(newScore) || 0));
  const newPct = attempt.maxScore > 0 ? Math.round((clampedScore / attempt.maxScore) * 100) : 0;
  const now = new Date().toISOString();

  const historyEntry = {
    previousScore: attempt.score,
    newScore: clampedScore,
    reason: reason.trim().slice(0, 500),
    overriddenBy: actor.email,
    overriddenAt: now,
  };
  const nextHistory = [...(attempt.overrideHistory || []), historyEntry];

  const updated: QuizAttempt = {
    ...attempt,
    score: clampedScore,
    scorePct: newPct,
    overrideHistory: nextHistory,
  };

  try {
    await updateDoc(doc(db, 'quizAttempts', attempt.id), {
      score: clampedScore,
      scorePct: newPct,
      overrideHistory: nextHistory,
    });
    await writeAuditLog(
      actor,
      'QUIZ_SCORE_OVERRIDDEN',
      'quizAttempt',
      attempt.id,
      `${attempt.score}/${attempt.maxScore} (${attempt.scorePct}%)`,
      `${clampedScore}/${attempt.maxScore} (${newPct}%) — Reason: ${historyEntry.reason}`
    );
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quizAttempts/${attempt.id}`);
  }
}

// ==========================================
// Part 6A: Content Studio (contentTree, lessonTemplates, assessments, testBlueprints)
// ==========================================

export async function saveContentLesson(
  lesson: ContentLessonDoc,
  actor: { uid: string; email: string; role: string },
  recordVersion = false
): Promise<ContentLessonDoc> {
  const normalizedResult = normalizeLessonRecord(lesson);
  const normalizedLesson = normalizedResult.item;
  const cleanId = sanitizeId(normalizedLesson.id || makeId('cl'));
  const now = new Date().toISOString();
  const payload: ContentLessonDoc = {
    ...normalizedLesson,
    id: cleanId,
    nodeType: 'lesson',
    levelId: sanitizeId(normalizedLesson.levelId || 'B2'),
    courseId: sanitizeId(normalizedLesson.courseId || 'course_b2'),
    unitNumber: Math.max(1, Math.min(50, Number(normalizedLesson.unitNumber) || 1)),
    title: (normalizedLesson.title || 'Untitled lesson').trim().slice(0, 180),
    summary: (normalizedLesson.summary || '').slice(0, 600),
    skill: normalizedLesson.skill || 'Mixed',
    order: Math.max(0, Number(normalizedLesson.order) || 1),
    status: normalizedLesson.status || 'draft',
    templateName: (normalizedLesson.templateName || '').slice(0, 120),
    blocks: (normalizedLesson.blocks || []).slice(0, 60).map((b, idx) => ({ ...b, order: idx + 1 })),
    visibilityScope: normalizedLesson.visibilityScope || 'all_level',
    assignedClassIds: (normalizedLesson.assignedClassIds || []).slice(0, 30),
    assignedStudentIds: (normalizedLesson.assignedStudentIds || []).slice(0, 80),
    releaseAt: (normalizedLesson.releaseAt || '').slice(0, 40),
    visibleFrom: parseReleaseDateToTimestamp(normalizedLesson.releaseAt),
    dueAt: (normalizedLesson.dueAt || '').slice(0, 40),
    closeAt: (normalizedLesson.closeAt || '').slice(0, 40),
    points: Math.max(0, Math.min(500, Number(normalizedLesson.points) || 0)),
    attemptsAllowed: Math.max(0, Math.min(50, Number(normalizedLesson.attemptsAllowed) || 0)),
    prerequisiteItemId: (normalizedLesson.prerequisiteItemId || '').slice(0, 128),
    prerequisiteLabel: (normalizedLesson.prerequisiteLabel || '').slice(0, 200),
    prerequisiteMinPct: Math.max(0, Math.min(100, Number(normalizedLesson.prerequisiteMinPct) || 0)),
    prerequisiteOverrides: normalizedLesson.prerequisiteOverrides || {},
    differentiationGroup: (normalizedLesson.differentiationGroup || '').slice(0, 80),
    completionRequirement: normalizedLesson.completionRequirement || 'view',
    completionMinPct: Math.max(0, Math.min(100, Number(normalizedLesson.completionMinPct) || 0)),
    tags: (normalizedLesson.tags || []).slice(0, 20).map((t) => t.trim().slice(0, 50)).filter(Boolean),
    authorUid: sanitizeId(normalizedLesson.authorUid || actor.uid),
    authorName: (normalizedLesson.authorName || (actor.role === 'owner' ? 'Teacher Hein' : actor.email)).slice(0, 120),
    teacherIds: (normalizedLesson.teacherIds && normalizedLesson.teacherIds.length > 0 ? normalizedLesson.teacherIds : [actor.uid]).slice(0, 10),
    locked: Boolean(normalizedLesson.locked),
    approvalComment: (normalizedLesson.approvalComment || '').slice(0, 600),
    createdAt: normalizedLesson.createdAt || now,
    updatedAt: now,
  };

  const cleanPayload = stripUndefinedDeep(payload);
  try {
    await setDoc(doc(db, 'contentTree', cleanId), cleanPayload);

    // Sync any teacher_note blocks to staff-only /lessonTeacherNotes collection (B8)
    const teacherNotesText = (cleanPayload.blocks || [])
      .filter((b) => b.type === 'teacher_note')
      .map((b) => `${b.title ? `${b.title}: ` : ''}${b.text || ''}`.trim())
      .filter(Boolean)
      .join('\n\n');
    if (teacherNotesText) {
      const noteId = sanitizeId(`tn_master_${cleanId}`);
      await setDoc(
        doc(db, 'lessonTeacherNotes', noteId),
        stripUndefinedDeep({
          id: noteId,
          targetType: 'master',
          lessonId: cleanId,
          lessonCode: cleanPayload.lessonCode || cleanId,
          notes: teacherNotesText.slice(0, 15000),
          notesText: teacherNotesText.slice(0, 15000),
          teacherIds: cleanPayload.teacherIds || [actor.uid],
          updatedBy: actor.uid,
          updatedByUid: actor.uid,
          updatedByName: cleanPayload.authorName || actor.email,
          updatedAt: now,
        })
      );
    }

    // One Source of Truth: propagate master lesson edits live to all non-customised ("Using master") classLessons
    if (cleanPayload.status === 'published') {
      try {
        const studentSafeBlocks = (cleanPayload.blocks || [])
          .filter((b) => b.type !== 'teacher_note')
          .slice(0, 60)
          .map((b, idx) => ({
            ...b,
            visibilityWindow: b.visibilityWindow || 'always',
            order: idx + 1,
          }));

        const qByMaster = query(collection(db, 'classLessons'), where('masterLessonId', '==', cleanId));
        const snapByMaster = await getDocs(qByMaster);
        const docsToSync = new Map<string, ClassLessonDoc>();
        snapByMaster.forEach((d) => {
          const data = d.data() as ClassLessonDoc;
          if (!data.isCustomised) docsToSync.set(d.id, data);
        });
        if (cleanPayload.lessonCode) {
          const qByCode = query(
            collection(db, 'classLessons'),
            where('lessonCode', '==', cleanPayload.lessonCode)
          );
          const snapByCode = await getDocs(qByCode);
          snapByCode.forEach((d) => {
            const data = d.data() as ClassLessonDoc;
            if (!data.isCustomised) docsToSync.set(d.id, data);
          });
        }
        if (docsToSync.size > 0) {
          const syncBatch = writeBatch(db);
          docsToSync.forEach((clDoc, docId) => {
            syncBatch.set(
              doc(db, 'classLessons', docId),
              stripUndefinedDeep({
                ...clDoc,
                title: cleanPayload.title,
                summary: cleanPayload.summary || '',
                skill: cleanPayload.skill,
                lessonMode: clDoc.lessonMode || 'master_auto_sync',
                blocks: studentSafeBlocks,
                lastSyncedMasterAt: now,
                lastSyncedMasterUpdatedAt: now,
                updatedByUid: actor.uid,
                updatedByName: cleanPayload.authorName || actor.email,
                updatedAt: now,
              })
            );
          });
          await syncBatch.commit();
        }
      } catch {
        // Non-fatal: master lesson itself is already saved and live-read by StudentPortal
      }
    }

    if (recordVersion) {
      const verId = makeId('ver');
      await setDoc(doc(db, 'versionHistory', verId), {
        id: verId,
        entityType: 'lesson',
        entityId: cleanId,
        entityLabel: cleanPayload.title,
        snapshotJson: JSON.stringify(cleanPayload).slice(0, 79000),
        changedBy: actor.uid,
        changedByEmail: actor.email,
        reason: 'Content Studio save',
        createdAt: now,
      });
    }
    return cleanPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `contentTree/${cleanId}`);
  }
}

export async function deleteContentLesson(
  lessonId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'contentTree', lessonId));
    await writeAuditLog(actor, 'CONTENT_LESSON_DELETED', 'contentTree', lessonId, lessonId, '');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `contentTree/${lessonId}`);
  }
}

export async function saveLessonTemplate(
  template: LessonTemplateDoc,
  actor: { uid: string; email: string; role: string }
): Promise<LessonTemplateDoc> {
  const cleanId = sanitizeId(template.id || makeId('ltpl'));
  const now = new Date().toISOString();
  const payload: LessonTemplateDoc = {
    ...template,
    id: cleanId,
    name: template.name.trim().slice(0, 140),
    description: (template.description || '').slice(0, 400),
    category: template.category || 'Custom',
    skill: template.skill || 'Mixed',
    isBuiltIn: Boolean(template.isBuiltIn),
    blocks: (template.blocks || []).slice(0, 60),
    authorUid: sanitizeId(template.authorUid || actor.uid),
    authorName: (template.authorName || 'Teacher Hein').slice(0, 120),
    createdAt: template.createdAt || now,
    updatedAt: now,
  };
  const cleanPayload = stripUndefinedDeep(payload);
  try {
    await setDoc(doc(db, 'lessonTemplates', cleanId), cleanPayload);
    return cleanPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lessonTemplates/${cleanId}`);
  }
}

export async function deleteLessonTemplate(templateId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'lessonTemplates', templateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `lessonTemplates/${templateId}`);
  }
}

export async function saveStudioAssessment(
  assessment: StudioAssessment,
  actor: { uid: string; email: string; role: string },
  recordVersion = false
): Promise<StudioAssessment> {
  const cleanId = sanitizeId(assessment.id || makeId('asm'));
  const now = new Date().toISOString();
  const sections = (assessment.sections || []).slice(0, 12).map((sec, idx) => ({
    ...sec,
    order: idx + 1,
    questions: (sec.questions || []).slice(0, 60),
  }));
  const totals = computeAssessmentTotals(sections);

  const payload: StudioAssessment = {
    ...assessment,
    id: cleanId,
    title: (assessment.title || 'Untitled assessment').trim().slice(0, 180),
    levelId: sanitizeId(assessment.levelId || 'B2'),
    courseId: sanitizeId(assessment.courseId || 'course_b2'),
    unitNumber: Math.max(1, Math.min(50, Number(assessment.unitNumber) || 1)),
    skill: assessment.skill || 'Mixed',
    kind: assessment.kind || 'skill_assessment',
    mode: assessment.mode || 'practice',
    examMode: Boolean(assessment.examMode),
    status: assessment.status || 'draft',
    instructions: (assessment.instructions || '').slice(0, 1500),
    sections,
    totalPoints: totals.totalPoints,
    totalTimerMinutes: totals.totalTimerMinutes,
    blueprintId: (assessment.blueprintId || '').slice(0, 128),
    blueprintName: (assessment.blueprintName || '').slice(0, 140),
    visibilityScope: assessment.visibilityScope || 'all_level',
    assignedClassIds: (assessment.assignedClassIds || []).slice(0, 30),
    assignedStudentIds: (assessment.assignedStudentIds || []).slice(0, 80),
    releaseAt: (assessment.releaseAt || '').slice(0, 40),
    dueAt: (assessment.dueAt || '').slice(0, 40),
    closeAt: (assessment.closeAt || '').slice(0, 40),
    attemptsAllowed: Math.max(0, Math.min(50, Number(assessment.attemptsAllowed) || 0)),
    passingScorePct: Math.max(0, Math.min(100, Number(assessment.passingScorePct ?? 60))),
    showAnswersMode: assessment.showAnswersMode || 'after_submit',
    resultsReleased: Boolean(assessment.resultsReleased),
    countsTowardGrade: Boolean(assessment.countsTowardGrade),
    prerequisiteItemId: (assessment.prerequisiteItemId || '').slice(0, 128),
    prerequisiteLabel: (assessment.prerequisiteLabel || '').slice(0, 200),
    prerequisiteMinPct: Math.max(0, Math.min(100, Number(assessment.prerequisiteMinPct) || 0)),
    prerequisiteOverrides: assessment.prerequisiteOverrides || {},
    differentiationGroup: (assessment.differentiationGroup || '').slice(0, 80),
    completionRequirement: assessment.completionRequirement || 'submit',
    completionMinPct: Math.max(0, Math.min(100, Number(assessment.completionMinPct) || 0)),
    tags: (assessment.tags || []).slice(0, 20).map((t) => t.trim().slice(0, 50)).filter(Boolean),
    authorUid: sanitizeId(assessment.authorUid || actor.uid),
    authorName: (assessment.authorName || (actor.role === 'owner' ? 'Teacher Hein' : actor.email)).slice(0, 120),
    teacherIds: (assessment.teacherIds && assessment.teacherIds.length > 0 ? assessment.teacherIds : [actor.uid]).slice(0, 10),
    locked: Boolean(assessment.locked),
    approvalComment: (assessment.approvalComment || '').slice(0, 600),
    order: Math.max(0, Number(assessment.order) || 1),
    createdAt: assessment.createdAt || now,
    updatedAt: now,
  };

  // Mirror private keys, transcripts & model answers into strictly staff-only /quizKeys/{assessmentId}
  const cleanPayload = stripUndefinedDeep(payload);
  const keyDoc = stripUndefinedDeep(extractAssessmentKeyDocument(cleanPayload));
  const batch = writeBatch(db);
  batch.set(doc(db, 'assessments', cleanId), cleanPayload);
  batch.set(doc(db, 'quizKeys', cleanId), keyDoc);

  try {
    await batch.commit();
    if (recordVersion) {
      const verId = makeId('ver');
      await setDoc(doc(db, 'versionHistory', verId), {
        id: verId,
        entityType: 'quiz',
        entityId: cleanId,
        entityLabel: cleanPayload.title,
        snapshotJson: JSON.stringify(cleanPayload).slice(0, 79000),
        changedBy: actor.uid,
        changedByEmail: actor.email,
        reason: 'Content Studio assessment save',
        createdAt: now,
      });
    }
    return cleanPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assessments/${cleanId}`);
  }
}

export async function deleteStudioAssessment(
  assessmentId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'assessments', assessmentId));
  batch.delete(doc(db, 'quizKeys', assessmentId));
  try {
    await batch.commit();
    await writeAuditLog(actor, 'STUDIO_ASSESSMENT_DELETED', 'assessments', assessmentId, assessmentId, '');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `assessments/${assessmentId}`);
  }
}

export async function saveTestBlueprint(
  blueprint: TestBlueprintDoc,
  actor: { uid: string; email: string; role: string }
): Promise<TestBlueprintDoc> {
  const cleanId = sanitizeId(blueprint.id || makeId('bp'));
  const now = new Date().toISOString();
  const totalPoints = (blueprint.sections || []).reduce((s, sec) => s + (Number(sec.points) || 0), 0);
  const payload: TestBlueprintDoc = {
    ...blueprint,
    id: cleanId,
    name: blueprint.name.trim().slice(0, 140),
    description: (blueprint.description || '').slice(0, 500),
    isBuiltIn: Boolean(blueprint.isBuiltIn),
    examModeDefault: Boolean(blueprint.examModeDefault),
    sections: (blueprint.sections || []).slice(0, 12),
    totalPoints,
    authorUid: sanitizeId(blueprint.authorUid || actor.uid),
    updatedAt: now,
  };
  const cleanPayload = stripUndefinedDeep(payload);
  try {
    await setDoc(doc(db, 'testBlueprints', cleanId), cleanPayload);
    return cleanPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `testBlueprints/${cleanId}`);
  }
}

export async function deleteTestBlueprint(blueprintId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'testBlueprints', blueprintId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `testBlueprints/${blueprintId}`);
  }
}

// ==========================================
// Part 6B: Import Jobs, Approvals, Trusted Teacher & Batch Importers
// ==========================================

export async function saveImportJob(job: ImportJobDoc): Promise<ImportJobDoc> {
  const cleanId = sanitizeId(job.id || makeId('imp'));
  const now = new Date().toISOString();
  const payload: ImportJobDoc = {
    id: cleanId,
    fileName: (job.fileName || 'import.csv').slice(0, 180),
    importType: job.importType === 'lessons' ? 'lessons' : 'questions',
    rowsTotal: Math.max(0, Number(job.rowsTotal) || 0),
    rowsOk: Math.max(0, Number(job.rowsOk) || 0),
    rowsFailed: Math.max(0, Number(job.rowsFailed) || 0),
    rowsSkipped: Math.max(0, Number(job.rowsSkipped) || 0),
    quizzesCreated: Math.max(0, Number(job.quizzesCreated) || 0),
    lessonsCreated: Math.max(0, Number(job.lessonsCreated) || 0),
    targetLevelId: (job.targetLevelId || 'B2').slice(0, 32),
    importedByUid: sanitizeId(job.importedByUid),
    importedByName: (job.importedByName || 'Staff').slice(0, 120),
    summary: (job.summary || '').slice(0, 300),
    createdAt: job.createdAt || now,
  };
  try {
    await setDoc(doc(db, 'importJobs', cleanId), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `importJobs/${cleanId}`);
  }
}

export async function saveContentApproval(
  approval: ContentApprovalDoc,
  actor?: { uid: string; email: string; role: string }
): Promise<ContentApprovalDoc> {
  const cleanId = sanitizeId(approval.id || `appr_${approval.itemId}`);
  const now = new Date().toISOString();
  const payload: ContentApprovalDoc = {
    id: cleanId,
    itemKind: approval.itemKind === 'assessment' ? 'assessment' : 'lesson',
    itemId: sanitizeId(approval.itemId),
    itemTitle: (approval.itemTitle || 'Untitled').slice(0, 180),
    levelId: sanitizeId(approval.levelId || 'B2'),
    unitNumber: Math.max(1, Math.min(50, Number(approval.unitNumber) || 1)),
    authorUid: sanitizeId(approval.authorUid),
    authorName: (approval.authorName || 'Teacher').slice(0, 120),
    status: approval.status || 'pending',
    reviewerUid: approval.reviewerUid ? sanitizeId(approval.reviewerUid) : '',
    reviewerName: (approval.reviewerName || '').slice(0, 120),
    comment: (approval.comment || '').slice(0, 600),
    submittedAt: approval.submittedAt || now,
    reviewedAt: approval.reviewedAt || '',
  };
  try {
    await setDoc(doc(db, 'approvals', cleanId), payload);
    if (actor) {
      await writeAuditLog(
        actor,
        `CONTENT_APPROVAL_${payload.status.toUpperCase()}`,
        'approvals',
        cleanId,
        payload.itemTitle,
        payload.comment || payload.status
      );
    }
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `approvals/${cleanId}`);
  }
}

export async function setTeacherTrustedStatus(
  teacherUid: string,
  trusted: boolean,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const cleanUid = sanitizeId(teacherUid);
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', cleanUid), {
      trustedTeacher: Boolean(trusted),
      updatedAt: now,
    });
    await writeAuditLog(
      actor,
      trusted ? 'TRUSTED_TEACHER_ENABLED' : 'TRUSTED_TEACHER_DISABLED',
      'users',
      cleanUid,
      String(!trusted),
      String(trusted)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${cleanUid}`);
  }
}

export async function saveQuestionBankBatch(
  items: QuestionBankItem[],
  actor: { uid: string; email: string; role: string },
  onProgress?: (completed: number, total: number) => void
): Promise<number> {
  const now = new Date().toISOString();
  const CHUNK = 40; // Stay well under Firestore's 1,000 rule function calls per batch request
  let saved = 0;
  try {
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const item of slice) {
        const cleanId = sanitizeId(item.id || makeId('qb'));
        const docPayload: QuestionBankItem = stripUndefinedDeep({
          ...item,
          id: cleanId,
          levelId: sanitizeId(item.levelId || 'B2'),
          unitNumber: Math.max(1, Math.min(50, Number(item.unitNumber) || 1)),
          authorUid: sanitizeId(item.authorUid || actor.uid),
          authorName: (item.authorName || 'Teacher Hein').slice(0, 120),
          status: 'Approved',
          editedByOwner: item.editedByOwner ?? true,
          createdAt: item.createdAt || now,
          updatedAt: now,
        });
        batch.set(doc(db, 'questionBank', cleanId), docPayload);
        saved += 1;
      }
      await batch.commit();
      onProgress?.(saved, items.length);
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'questionBank');
  }
}

export async function saveQuizzesBatch(
  quizzes: Quiz[],
  actor: { uid: string; email: string; role: string },
  onProgress?: (completed: number, total: number) => void
): Promise<number> {
  const now = new Date().toISOString();
  const CHUNK = 25; // 2 writes per quiz (quizzes + quizKeys) = 50 writes per batch
  let saved = 0;
  try {
    for (let i = 0; i < quizzes.length; i += CHUNK) {
      const slice = quizzes.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const qz of slice) {
        const cleanId = sanitizeId(qz.id || makeId('qz'));
        const payload: Quiz = stripUndefinedDeep({
          ...qz,
          id: cleanId,
          levelId: sanitizeId(qz.levelId || 'B2'),
          unitNumber: Math.max(0, Math.min(50, Number(qz.unitNumber ?? 1))),
          title: (qz.title || 'Imported Quiz').slice(0, 180),
          published: Boolean(qz.published),
          createdBy: sanitizeId(qz.createdBy || actor.uid),
          teacherIds: (qz.teacherIds?.length ? qz.teacherIds : [actor.uid]).slice(0, 5),
          createdAt: qz.createdAt || now,
          updatedAt: now,
        });
        batch.set(doc(db, 'quizzes', cleanId), payload);
        batch.set(doc(db, 'quizKeys', cleanId), stripUndefinedDeep(extractQuizKeyDocument(payload)));
        saved += 1;
      }
      await batch.commit();
      onProgress?.(saved, quizzes.length);
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'quizzes');
  }
}

export async function saveContentLessonsBatch(
  lessons: ContentLessonDoc[],
  actor: { uid: string; email: string; role: string }
): Promise<ContentLessonDoc[]> {
  const saved: ContentLessonDoc[] = [];
  for (const lesson of lessons) {
    const res = await saveContentLesson(lesson, actor, false);
    saved.push(res);
  }
  return saved;
}

const EMPOWER_B2_UNIT_TITLES: Record<number, string> = {
  1: 'Unit 1 — Outstanding People',
  2: 'Unit 2 — Survival & Narrative Tenses',
  3: 'Unit 3 — Talent & Success',
  4: 'Unit 4 — Life Changes',
  5: 'Unit 5 — Chance & Future Probability',
  6: 'Unit 6 — Around the Globe',
  7: 'Unit 7 — City Living',
  8: 'Unit 8 — Dilemmas & Conditionals',
  9: 'Unit 9 — Discoveries & Passives',
  10: 'Unit 10 — Possibilities & Speculation',
};

/**
 * Ensures Level "B2 Upper-Intermediate" (code B2, 10 units) and Course "Empower B2 General English"
 * exist in Firestore, and optionally migrates/removes legacy placeholder "L1 — Custom Level L1".
 */
export async function ensureB2LevelAndCourse(
  actor: { uid: string; email: string; role: string },
  options?: { removeCustomLevelL1?: boolean }
): Promise<void> {
  const batch = writeBatch(db);
  const b2Level: Level = {
    id: 'B2',
    code: 'B2',
    name: 'B2 Upper-Intermediate',
    description: 'CEFR B2 Upper-Intermediate — Cambridge Empower B2 General English (Units 1–10)',
    order: 4,
    unitCount: 10,
    published: true,
  };
  const b2Course: Course = {
    id: 'course_b2',
    levelId: 'B2',
    title: 'Empower B2 General English',
    courseType: 'Group',
    durationWeeks: 12,
    priceMmk: 180000,
    pricePlanType: 'Per Course',
    scheduleSummary: 'Units 1–10 · 4-Skill Cambridge Empower B2 Curriculum',
    description: 'Cambridge Empower B2 General English course covering Units 1–10.',
    published: true,
  };

  batch.set(doc(db, 'levels', 'B2'), b2Level);
  batch.set(doc(db, 'courses', 'course_b2'), b2Course);

  for (let u = 1; u <= 10; u++) {
    const unitDoc: Unit = {
      id: `B2_U${u}`,
      levelId: 'B2',
      unitNumber: u,
      title: EMPOWER_B2_UNIT_TITLES[u] || `Unit ${u}`,
      summary: `Empower B2 General English — Unit ${u}`,
      published: true,
    };
    batch.set(doc(db, 'units', unitDoc.id), unitDoc);
  }

  if (options?.removeCustomLevelL1) {
    batch.delete(doc(db, 'levels', 'L1'));
    batch.delete(doc(db, 'courses', 'course_l1'));
    batch.delete(doc(db, 'courses', 'course_L1'));
    try {
      const [lSnap, cSnap, clSnap, aSnap] = await Promise.all([
        getDocs(query(collection(db, 'courses'), where('levelId', '==', 'L1'))),
        getDocs(query(collection(db, 'units'), where('levelId', '==', 'L1'))),
        getDocs(query(collection(db, 'contentLessons'), where('levelId', '==', 'L1'))),
        getDocs(query(collection(db, 'assessments'), where('levelId', '==', 'L1'))),
      ]);
      lSnap.docs.forEach((d) => batch.delete(d.ref));
      cSnap.docs.forEach((d) => batch.delete(d.ref));
      clSnap.docs.forEach((d) =>
        batch.update(d.ref, {
          levelId: 'B2',
          courseId: 'course_b2',
          title: String(d.data().title || '').replace(/^L1\b/i, 'B2'),
        })
      );
      aSnap.docs.forEach((d) =>
        batch.update(d.ref, {
          levelId: 'B2',
          courseId: 'course_b2',
          title: String(d.data().title || '').replace(/^L1\b/i, 'B2'),
        })
      );
    } catch {
      // non-blocking cleanup
    }
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'LEVEL_COURSE_ENSURED',
      'levels',
      'B2',
      options?.removeCustomLevelL1 ? 'L1 migrated to B2' : '',
      'B2 Upper-Intermediate · Empower B2 General English (Units 1–10)'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'levels/B2');
  }
}

export async function deleteLevelAndCourses(
  levelId: string,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const cleanId = sanitizeId(levelId);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'levels', cleanId));
  try {
    const cSnap = await getDocs(query(collection(db, 'courses'), where('levelId', '==', cleanId)));
    cSnap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    await writeAuditLog(actor, 'LEVEL_DELETED', 'levels', cleanId, cleanId, 'Deleted');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `levels/${cleanId}`);
  }
}

export async function logAiUsage(params: {
  feature: string;
  details: string;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await writeAuditLog(
    params.actor,
    `AI_${params.feature.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}`,
    'ai_assistant',
    makeId('ai'),
    params.feature,
    params.details
  );
}

// ==========================================
// Part 7: Practice Hub Mastery, Nickname, Leaderboard, Weak-Tag Assignment & 1-Click Demo Cleanup
// ==========================================

export async function saveStudentMastery(mastery: StudentMasteryDoc): Promise<StudentMasteryDoc> {
  const cleanId = sanitizeId(mastery.studentId);
  const now = new Date().toISOString();
  const byUnitEntries = Object.values(mastery.byUnit || {});
  const totalAttempts = byUnitEntries.reduce((sum, u) => sum + (Number(u.attempted) || 0), 0);
  const averageScorePct =
    byUnitEntries.length > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              byUnitEntries.reduce((sum, u) => sum + (Number(u.avgPct) || 0), 0) /
                byUnitEntries.length
            )
          )
        )
      : 0;

  // Strictly match isValidStudentMastery hasAll/hasOnly in firestore.rules
  const cleanMasteryTeachers = safeList(mastery.teacherIds)
    .filter((tid): tid is string => typeof tid === 'string' && tid.trim().length > 0)
    .slice(0, 5);
  const cleanMasteryBadges = safeList(mastery.badges)
    .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
    .slice(0, 30);
  const firestorePayload = stripUndefinedDeep({
    studentId: cleanId,
    studentName: ((mastery.studentName || '').trim() || 'Student').slice(0, 120),
    nickname: (mastery.nickname || '').slice(0, 32),
    guardianUid: mastery.guardianUid ? sanitizeId(mastery.guardianUid) : '',
    levelId: sanitizeId(mastery.levelId || 'B2') || 'B2',
    classId: mastery.classId ? (sanitizeId(mastery.classId).slice(0, 64) || 'general') : 'general',
    teacherIds: cleanMasteryTeachers,
    streakDays: Math.max(0, Math.min(3650, Math.round(Number(mastery.streakDays) || 0))),
    lastPracticeDate: (mastery.lastPractisedDate || '').slice(0, 30),
    totalXp: Math.max(0, Math.round(Number(mastery.xp) || 0)),
    weeklyPracticeMinutes: Math.max(0, Math.round(Number(mastery.weeklyMinutes) || 0)),
    totalAttempts: Math.max(0, Math.round(totalAttempts)),
    averageScorePct,
    badges: cleanMasteryBadges,
    byUnit: mastery.byUnit || {},
    bySkill: mastery.bySkill || {},
    byTag: mastery.byTag || {},
    ...(mastery.isDemoPart7 ? { isDemoPart7: true } : {}),
    updatedAt: now,
  });

  const payload: StudentMasteryDoc = {
    ...mastery,
    id: cleanId,
    studentId: cleanId,
    nickname: (mastery.nickname || '').slice(0, 32),
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'studentMastery', cleanId), firestorePayload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `studentMastery/${cleanId}`);
  }
}

export async function updateUserNickname(uid: string, nickname: string): Promise<void> {
  const cleanUid = sanitizeId(uid);
  try {
    await updateDoc(doc(db, 'users', cleanUid), {
      nickname: nickname.trim().slice(0, 40),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${cleanUid}`);
  }
}

export async function setClassLeaderboardEnabled(
  classId: string,
  enabled: boolean,
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const cleanId = sanitizeId(classId);
  try {
    await updateDoc(doc(db, 'classes', cleanId), {
      leaderboardEnabled: Boolean(enabled),
      updatedAt: new Date().toISOString(),
    });
    await writeAuditLog(
      actor,
      enabled ? 'CLASS_LEADERBOARD_ENABLED' : 'CLASS_LEADERBOARD_DISABLED',
      'classes',
      cleanId,
      String(!enabled),
      String(enabled)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${cleanId}`);
  }
}

/**
 * Part 7: One-click "Assign practice on weak tag" to a student or class group.
 */
export async function assignWeakTagPracticeQuiz(params: {
  tag: string;
  levelId: string;
  unitNumber: number;
  skill: Quiz['skill'];
  questions: Quiz['questions'];
  classId?: string;
  studentIds?: string[];
  teacherIds?: string[];
  targetLabel: string;
  actor: { uid: string; email: string; role: string; displayName: string };
}): Promise<Quiz> {
  const now = new Date().toISOString();
  const maxScore = Math.max(
    1,
    params.questions.reduce((s, q) => s + (Number(q.points) || 1), 0)
  );
  const mergedTeacherIds = Array.from(
    new Set([params.actor.uid, ...(params.teacherIds || [])].filter(Boolean))
  );
  const saved = await saveQuiz(
    {
      levelId: params.levelId || 'B2',
      classId: params.classId || '',
      unitNumber: Math.max(1, params.unitNumber || 1),
      skill: params.skill || 'Grammar',
      mode: 'practice',
      title: `Practice Boost: ${params.tag} (${params.targetLabel})`,
      instructions: `Assigned by ${params.actor.displayName} to strengthen "${params.tag}". Practise one question at a time with instant explanations.`,
      questions: params.questions.slice(0, 12),
      maxScore,
      displayMode: 'one_per_page',
      timeLimitMode: 'none',
      timeLimitMinutes: 0,
      attemptsAllowed: 0,
      assignedTarget: params.studentIds?.length ? 'students' : params.classId ? 'class' : 'level',
      assignedStudentIds: params.studentIds || [],
      passingScorePct: 70,
      showAnswersMode: 'after_submit',
      autoReleaseAiScores: false,
      countsTowardGrade: false,
      resultsReleased: true,
      authorName: params.actor.displayName,
      status: 'Published',
      teacherIds: mergedTeacherIds,
      published: true,
    },
    params.actor
  );

  // Send gentle in-app notifications to assigned students
  const notifyUids = (params.studentIds || []).slice(0, 30);
  if (notifyUids.length > 0) {
    const batch = writeBatch(db);
    for (const uid of notifyUids) {
      const nId = makeId('ntf');
      batch.set(doc(db, 'notifications', nId), {
        id: nId,
        recipientUid: sanitizeId(uid),
        type: 'announcement',
        title: `New practice assigned: ${params.tag}`,
        body: `${params.actor.displayName} assigned a short practice quiz on "${params.tag}". Open Practice Hub to start!`,
        linkPath: '/app/practice',
        read: false,
        createdAt: now,
      });
    }
    try {
      await batch.commit();
    } catch {
      // non-blocking notification failure
    }
  }

  return saved;
}

/**
 * Part 7: One-click Delete Demo Data button — removes all Part 7 simulated demo attempts,
 * demo mastery profiles, and demo Writing/Speaking submissions cleanly without touching real records.
 */
export async function deletePart7DemoData(
  actor: { uid: string; email: string; role: string }
): Promise<{ deletedAttempts: number; deletedMastery: number; deletedSubmissions: number }> {
  let deletedAttempts = 0;
  let deletedMastery = 0;
  let deletedSubmissions = 0;

  try {
    const [attSnap, mastSnap, subSnap] = await Promise.all([
      getDocs(query(collection(db, 'quizAttempts'), where('isDemoPart7', '==', true))),
      getDocs(query(collection(db, 'studentMastery'), where('isDemoPart7', '==', true))),
      getDocs(query(collection(db, 'submissions'), where('isDemoPart7', '==', true))),
    ]);

    const refs = [
      ...attSnap.docs.map((d) => {
        deletedAttempts += 1;
        return d.ref;
      }),
      ...mastSnap.docs.map((d) => {
        deletedMastery += 1;
        return d.ref;
      }),
      ...subSnap.docs.map((d) => {
        deletedSubmissions += 1;
        return d.ref;
      }),
    ];

    for (let i = 0; i < refs.length; i += 40) {
      const batch = writeBatch(db);
      refs.slice(i, i + 40).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    await writeAuditLog(
      actor,
      'PART7_DEMO_DATA_DELETED',
      'practice_demo',
      'demo_p7',
      `${deletedAttempts} attempts, ${deletedMastery} mastery docs, ${deletedSubmissions} submissions`,
      'Deleted cleanly'
    );

    return { deletedAttempts, deletedMastery, deletedSubmissions };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'part7_demo_data');
  }
}

export async function saveTeacherProfileFields(
  params: {
    uid: string;
    displayName?: string;
    photoUrl?: string;
    teacherTitle?: string;
    bio?: string;
    credentials?: string[];
    languages?: string[];
    availableTrialTimes?: string[];
  },
  actor: { uid: string; email: string; role: string }
): Promise<void> {
  const cleanUid = sanitizeId(params.uid);
  const now = new Date().toISOString();
  const updateData = stripUndefinedDeep({
    ...(params.displayName ? { displayName: params.displayName.trim().slice(0, 120) } : {}),
    ...(params.photoUrl !== undefined ? { photoUrl: params.photoUrl.trim().slice(0, 500) } : {}),
    ...(params.teacherTitle !== undefined
      ? { teacherTitle: params.teacherTitle.trim().slice(0, 120) }
      : {}),
    ...(params.bio !== undefined ? { bio: params.bio.trim().slice(0, 1200) } : {}),
    ...(params.credentials !== undefined
      ? { credentials: params.credentials.map((c) => c.trim().slice(0, 140)).filter(Boolean).slice(0, 15) }
      : {}),
    ...(params.languages !== undefined
      ? { languages: params.languages.map((l) => l.trim().slice(0, 80)).filter(Boolean).slice(0, 10) }
      : {}),
    ...(params.availableTrialTimes !== undefined
      ? {
          availableTrialTimes: params.availableTrialTimes
            .map((t) => t.trim().slice(0, 120))
            .filter(Boolean)
            .slice(0, 15),
        }
      : {}),
    updatedAt: now,
  });

  try {
    await updateDoc(doc(db, 'users', cleanUid), updateData);
    await writeAuditLog(
      actor,
      'TEACHER_PROFILE_UPDATED',
      'user',
      cleanUid,
      '',
      `${params.displayName || cleanUid} teacher profile updated`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${cleanUid}`);
  }
}

export async function assignTeachersToClass(
  params: {
    cohort: ClassCohort;
    teacherIds: string[];
    teacherNames: string[];
  },
  actor: { uid: string; email: string; role: string }
): Promise<ClassCohort> {
  const cleanId = sanitizeId(params.cohort.id);
  const now = new Date().toISOString();
  const cleanTeacherIds = Array.from(new Set(params.teacherIds.filter(Boolean))).slice(0, 5);
  const cleanTeacherNames = params.teacherNames.filter(Boolean).slice(0, 5);

  const updatedCohort: ClassCohort = stripUndefinedDeep({
    ...params.cohort,
    id: cleanId,
    teacherIds: cleanTeacherIds,
    teacherNames: cleanTeacherNames,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'classes', cleanId), updatedCohort);
    if (updatedCohort.joinCode) {
      try {
        await updateDoc(doc(db, 'joinCodes', sanitizeId(updatedCohort.joinCode)), {
          teacherIds: cleanTeacherIds,
        });
      } catch {
        // Ignore if joinCode doc missing
      }
    }
    // Propagate updated teacherIds to related class records so Teacher view
    // (Marking Queue, Attendance, Results, Schedule, Messages) immediately reflects the assignment.
    const relatedCollections = [
      'sessions',
      'enrollments',
      'submissions',
      'attendance',
      'lessonItems',
      'quizAttempts',
      'unitProgress',
      'studentMastery',
      'rescheduleRequests',
    ] as const;

    const refsToUpdate: Array<ReturnType<typeof doc>> = [];
    for (const colName of relatedCollections) {
      try {
        const snap = await getDocs(query(collection(db, colName), where('classId', '==', cleanId)));
        snap.docs.forEach((d) => refsToUpdate.push(d.ref));
      } catch {
        // Non-blocking if a collection has no docs or query index is not needed
      }
    }

    for (let i = 0; i < refsToUpdate.length; i += 25) {
      const batch = writeBatch(db);
      refsToUpdate.slice(i, i + 25).forEach((ref) => {
        batch.update(ref, { teacherIds: cleanTeacherIds });
      });
      try {
        await batch.commit();
      } catch {
        // Non-blocking partial propagation fallback
      }
    }

    await writeAuditLog(
      actor,
      'CLASS_TEACHERS_UPDATED',
      'class',
      cleanId,
      (params.cohort.teacherIds || []).join(','),
      cleanTeacherIds.join(',')
    );
    return updatedCohort;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${cleanId}`);
  }
}

// ==========================================
// Flexible Class Dates, Per-Session Lesson Assignment & Single-Session Controls
// ==========================================

export async function assignLessonOrTopicToSession(params: {
  session: ClassSession;
  cohort: ClassCohort;
  assignment: SessionLessonAssignment;
  allLessons?: LessonItem[];
  actor: { uid: string; email: string; role: string };
}): Promise<{
  updatedSession: ClassSession;
  updatedCohort: ClassCohort;
  savedLessonItem?: LessonItem;
}> {
  const { session, cohort, assignment, allLessons = [], actor } = params;
  const now = new Date().toISOString();
  const allStructure = getAllEmpowerStructureItems(allLessons);
  const matched = assignment.lessonCode
    ? allStructure.find((item) => item.lessonCode === assignment.lessonCode)
    : undefined;

  let nextTopic = session.topic;
  let lessonCode: string | undefined;
  let lessonLevelId: string | undefined;
  let lessonTitle: string | undefined;
  let practiceSetId: string | undefined;
  let studioLessonId: string | undefined;
  const sessionKind: SessionKind = assignment.kind;
  const practiceReleaseMode =
    assignment.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now';

  let savedLessonItem: LessonItem | undefined;
  const nextLinkedPracticeSets = new Set<string>(cohort.linkedPracticeSetIds || []);
  const nextLessonSchedule: Record<string, string> = { ...(cohort.lessonSchedule || {}) };

  if (sessionKind === 'lesson' && matched) {
    lessonCode = matched.lessonCode;
    lessonLevelId = matched.levelId;
    lessonTitle = `${matched.lessonCode} · ${matched.lessonName}`.slice(0, 180);
    practiceSetId = matched.practiceSetId;
    nextTopic = lessonTitle;
    nextLinkedPracticeSets.add(matched.practiceSetId);
    nextLessonSchedule[matched.lessonCode] = session.date;

    const lid = sanitizeId(`li_${cohort.id}_${matched.lessonCode}`);
    savedLessonItem = stripUndefinedDeep({
      id: lid,
      levelId: cohort.levelId, // Assigned through the class's levelId so level lock works even for cross-level lessons!
      unitNumber: matched.unitNumber,
      classId: cohort.id,
      scope: 'class',
      teacherIds: (cohort.teacherIds || []).slice(0, 5),
      studentIds: (cohort.studentIds || []).slice(0, 50),
      topic: matched.unitTopicLabel.slice(0, 120),
      title: lessonTitle,
      type: 'Quiz',
      url: `/app/practice?set=${matched.practiceSetId}`,
      instructions: (matched.objective || `Complete lesson practice ${matched.practiceSetId}.`).slice(0, 2000),
      releaseDate: practiceReleaseMode === 'open_now' ? cohort.startDate : session.date,
      order: matched.order || 1,
      published: practiceReleaseMode !== 'hidden',
      lessonCode: matched.lessonCode,
      shortLessonCode: matched.shortLessonCode,
      lessonType: matched.lessonType,
      countsAsClassDay: true,
      ...(matched.objective ? { objective: matched.objective.slice(0, 400) } : {}),
      ...(matched.grammar ? { grammar: matched.grammar.slice(0, 400) } : {}),
      ...(matched.vocabulary ? { vocabulary: matched.vocabulary.slice(0, 400) } : {}),
      ...(matched.pronunciation ? { pronunciation: matched.pronunciation.slice(0, 400) } : {}),
      ...(matched.everydayEnglishOrWriting
        ? { everydayEnglishOrWriting: matched.everydayEnglishOrWriting.slice(0, 400) }
        : {}),
      ...(matched.framework ? { framework: matched.framework.slice(0, 80) } : {}),
      practiceSetId: matched.practiceSetId,
      createdBy: actor.uid,
    });
  } else if (sessionKind === 'studio_lesson' && assignment.studioLessonId) {
    studioLessonId = assignment.studioLessonId;
    lessonTitle = (assignment.lessonTitle || assignment.topic || 'Content Studio Lesson').slice(0, 180);
    nextTopic = lessonTitle;
    if (assignment.practiceSetId) {
      practiceSetId = assignment.practiceSetId;
      nextLinkedPracticeSets.add(assignment.practiceSetId);
    }
  } else if (sessionKind === 'review') {
    nextTopic = (assignment.topic?.trim() || 'Review / Free conversation').slice(0, 180);
  } else {
    nextTopic = (assignment.topic?.trim() || 'Custom topic').slice(0, 180);
  }

  const rawSession: ClassSession = {
    ...session,
    topic: nextTopic,
    lessonCode,
    lessonLevelId,
    lessonTitle,
    unitNumber: matched?.unitNumber || session.unitNumber,
    practiceSetId,
    studioLessonId,
    sessionKind,
    practiceReleaseMode,
    manuallyAssigned: true,
  };
  if (!lessonCode) delete rawSession.lessonCode;
  if (!lessonLevelId) delete rawSession.lessonLevelId;
  if (!lessonTitle) delete rawSession.lessonTitle;
  if (!practiceSetId) delete rawSession.practiceSetId;
  if (!studioLessonId) delete rawSession.studioLessonId;

  const updatedSession = toFirestoreSessionPayload(rawSession);
  const updatedCohort: ClassCohort = stripUndefinedDeep({
    ...cohort,
    linkedPracticeSetIds: Array.from(nextLinkedPracticeSets).slice(0, 150),
    lessonSchedule: nextLessonSchedule,
    updatedAt: now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'sessions', updatedSession.id), updatedSession);
  batch.set(doc(db, 'classes', updatedCohort.id), updatedCohort);
  if (savedLessonItem) {
    batch.set(doc(db, 'lessonItems', savedLessonItem.id), savedLessonItem);
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'SESSION_LESSON_SET',
      'session',
      updatedSession.id,
      session.topic,
      `${updatedSession.date} -> ${updatedSession.topic}`
    );
    return { updatedSession, updatedCohort, savedLessonItem };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sessions/${updatedSession.id}`);
  }
}

export async function swapSessionLessons(params: {
  sessionA: ClassSession;
  sessionB: ClassSession;
  cohort: ClassCohort;
  actor: { uid: string; email: string; role: string };
}): Promise<{ updatedA: ClassSession; updatedB: ClassSession; updatedCohort: ClassCohort }> {
  const { sessionA, sessionB, cohort, actor } = params;
  const now = new Date().toISOString();

  const pickLessonFields = (src: ClassSession) => ({
    topic: src.topic,
    lessonCode: src.lessonCode,
    lessonLevelId: src.lessonLevelId,
    lessonTitle: src.lessonTitle,
    practiceSetId: src.practiceSetId,
    studioLessonId: src.studioLessonId,
    sessionKind: src.sessionKind,
    practiceReleaseMode: src.practiceReleaseMode,
  });

  const fieldsA = pickLessonFields(sessionA);
  const fieldsB = pickLessonFields(sessionB);

  const applyFields = (target: ClassSession, f: ReturnType<typeof pickLessonFields>): ClassSession => {
    const next: ClassSession = {
      ...target,
      topic: f.topic,
      lessonCode: f.lessonCode,
      lessonLevelId: f.lessonLevelId,
      lessonTitle: f.lessonTitle,
      practiceSetId: f.practiceSetId,
      studioLessonId: f.studioLessonId,
      sessionKind: f.sessionKind,
      practiceReleaseMode: f.practiceReleaseMode,
    };
    if (!f.lessonCode) delete next.lessonCode;
    if (!f.lessonLevelId) delete next.lessonLevelId;
    if (!f.lessonTitle) delete next.lessonTitle;
    if (!f.practiceSetId) delete next.practiceSetId;
    if (!f.studioLessonId) delete next.studioLessonId;
    if (!f.sessionKind) delete next.sessionKind;
    if (!f.practiceReleaseMode) delete next.practiceReleaseMode;
    return toFirestoreSessionPayload(next);
  };

  const updatedA = applyFields(sessionA, fieldsB);
  const updatedB = applyFields(sessionB, fieldsA);

  const nextSchedule: Record<string, string> = { ...(cohort.lessonSchedule || {}) };
  if (updatedA.lessonCode) nextSchedule[updatedA.lessonCode] = updatedA.date;
  if (updatedB.lessonCode) nextSchedule[updatedB.lessonCode] = updatedB.date;

  const updatedCohort: ClassCohort = stripUndefinedDeep({
    ...cohort,
    lessonSchedule: nextSchedule,
    updatedAt: now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'sessions', updatedA.id), updatedA);
  batch.set(doc(db, 'sessions', updatedB.id), updatedB);
  batch.set(doc(db, 'classes', updatedCohort.id), updatedCohort);

  if (updatedA.lessonCode) {
    const lidA = sanitizeId(`li_${cohort.id}_${updatedA.lessonCode}`);
    try {
      const snap = await getDoc(doc(db, 'lessonItems', lidA));
      if (snap.exists()) {
        batch.update(doc(db, 'lessonItems', lidA), {
          releaseDate:
            updatedA.practiceReleaseMode === 'open_now' ? cohort.startDate : updatedA.date,
        });
      }
    } catch {
      // Non-fatal
    }
  }
  if (updatedB.lessonCode) {
    const lidB = sanitizeId(`li_${cohort.id}_${updatedB.lessonCode}`);
    try {
      const snap = await getDoc(doc(db, 'lessonItems', lidB));
      if (snap.exists()) {
        batch.update(doc(db, 'lessonItems', lidB), {
          releaseDate:
            updatedB.practiceReleaseMode === 'open_now' ? cohort.startDate : updatedB.date,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'SESSION_LESSONS_SWAPPED',
      'class',
      cohort.id,
      `${sessionA.date}: ${sessionA.topic} <-> ${sessionB.date}: ${sessionB.topic}`,
      `${updatedA.date}: ${updatedA.topic} <-> ${updatedB.date}: ${updatedB.topic}`
    );
    return { updatedA, updatedB, updatedCohort };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classes/${cohort.id}`);
  }
}

export async function rescheduleOrCancelSingleSession(params: {
  session: ClassSession;
  newDate?: string;
  newStartTimeMmt?: string;
  durationMinutes?: number;
  cancel?: boolean;
  restoreScheduled?: boolean;
  isMakeup?: boolean;
  topic?: string;
  actor: { uid: string; email: string; role: string };
}): Promise<ClassSession> {
  const {
    session,
    newDate,
    newStartTimeMmt,
    durationMinutes,
    cancel,
    restoreScheduled,
    isMakeup,
    topic,
    actor,
  } = params;
  const now = new Date().toISOString();
  const nextDate = (newDate || session.date).slice(0, 20);
  const nextStart = (newStartTimeMmt || session.startTimeMmt).slice(0, 20);
  const durMins =
    durationMinutes || Math.max(15, Math.round((session.durationHours || 1.5) * 60));
  const nextEnd = computeEndTime(nextStart, durMins);
  const nextStatus: ClassSession['status'] = cancel
    ? 'Cancelled'
    : restoreScheduled
      ? 'Scheduled'
      : session.status;

  const updatedSession = toFirestoreSessionPayload({
    ...session,
    date: nextDate,
    startTimeMmt: nextStart,
    endTimeMmt: nextEnd,
    durationHours: Number((durMins / 60).toFixed(2)),
    status: nextStatus,
    ...(isMakeup !== undefined ? { isMakeup } : {}),
    ...(topic !== undefined ? { topic: topic.trim().slice(0, 190) } : {}),
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'sessions', updatedSession.id), updatedSession);

  if (updatedSession.lessonCode && nextDate !== session.date) {
    const lid = sanitizeId(`li_${updatedSession.classId}_${updatedSession.lessonCode}`);
    try {
      const snap = await getDoc(doc(db, 'lessonItems', lid));
      if (snap.exists()) {
        batch.update(doc(db, 'lessonItems', lid), { releaseDate: nextDate });
      }
    } catch {
      // Non-fatal
    }
  }

  // Notify enrolled students of this class
  for (const stuUid of (updatedSession.studentIds || []).slice(0, 30)) {
    const ntfId = makeId('ntf');
    const title = cancel
      ? `Class session cancelled (${session.date})`
      : nextDate !== session.date || nextStart !== session.startTimeMmt
        ? `Class session moved to ${nextDate} at ${nextStart}`
        : `Class session updated (${nextDate})`;
    const body = cancel
      ? `${updatedSession.className}: the session on ${session.date} (${updatedSession.topic}) has been cancelled.`
      : `${updatedSession.className}: "${updatedSession.topic}" is scheduled for ${nextDate} at ${nextStart} (Myanmar Time).`;
    const ntf: AppNotification = {
      id: ntfId,
      recipientUid: sanitizeId(stuUid),
      type: 'announcement',
      title: title.slice(0, 140),
      body: body.slice(0, 500),
      linkPath: '/app',
      read: false,
      createdAt: now,
    };
    batch.set(doc(db, 'notifications', ntfId), ntf);
  }

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      cancel ? 'SESSION_CANCELLED' : 'SESSION_RESCHEDULED',
      'session',
      updatedSession.id,
      `${session.date} ${session.startTimeMmt} (${session.status})`,
      `${updatedSession.date} ${updatedSession.startTimeMmt} (${updatedSession.status})`
    );
    return updatedSession;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sessions/${updatedSession.id}`);
  }
}

export async function addExtraOrMakeupSession(params: {
  cohort: ClassCohort;
  date: string;
  startTimeMmt: string;
  durationMinutes: number;
  isMakeup: boolean;
  assignment: SessionLessonAssignment;
  allLessons?: LessonItem[];
  actor: { uid: string; email: string; role: string };
}): Promise<{
  createdSession: ClassSession;
  updatedCohort: ClassCohort;
  savedLessonItem?: LessonItem;
}> {
  const { cohort, date, startTimeMmt, durationMinutes, isMakeup, assignment, allLessons = [], actor } = params;
  const now = new Date().toISOString();
  const sid = sanitizeId(`${cohort.id}_sess_${date}_${Date.now().toString(36).slice(-4)}`);
  const endTimeMmt = computeEndTime(startTimeMmt, durationMinutes);

  const baseSession: ClassSession = toFirestoreSessionPayload({
    id: sid,
    classId: cohort.id,
    className: cohort.name,
    levelId: cohort.levelId,
    teacherIds: cohort.teacherIds || [],
    studentIds: cohort.studentIds || [],
    guardianIds: cohort.guardianIds || [],
    date,
    startTimeMmt,
    endTimeMmt,
    durationHours: Number((durationMinutes / 60).toFixed(2)),
    topic: assignment.topic?.trim() || (isMakeup ? 'Make-up class' : 'Extra session'),
    meetingUrl: cohort.meetingUrl || '',
    attendanceConfirmed: false,
    isMakeup,
    status: 'Scheduled',
  });

  const assigned = await assignLessonOrTopicToSession({
    session: baseSession,
    cohort,
    assignment,
    allLessons,
    actor,
  });

  // Notify students of the extra or make-up class
  if ((cohort.studentIds || []).length > 0) {
    const batch = writeBatch(db);
    for (const stuUid of (cohort.studentIds || []).slice(0, 30)) {
      const ntfId = makeId('ntf');
      const ntf: AppNotification = {
        id: ntfId,
        recipientUid: sanitizeId(stuUid),
        type: 'announcement',
        title: isMakeup
          ? `Make-up class added on ${date}`
          : `Extra session added on ${date}`,
        body: `${cohort.name}: "${assigned.updatedSession.topic}" on ${date} at ${startTimeMmt} (Myanmar Time).`,
        linkPath: '/app',
        read: false,
        createdAt: now,
      };
      batch.set(doc(db, 'notifications', ntfId), ntf);
    }
    try {
      await batch.commit();
    } catch {
      // Non-fatal
    }
  }

  return {
    createdSession: assigned.updatedSession,
    updatedCohort: assigned.updatedCohort,
    savedLessonItem: assigned.savedLessonItem,
  };
}

export async function updateClassScheduleAndSessions(params: {
  cohort: ClassCohort;
  newStartDate: string;
  newEndDate: string;
  durationPreset: ClassDurationPreset;
  scheduleDays: string[];
  scheduleTimeMmt: string;
  durationMinutes: number;
  lessonPlanMode: LessonPlanMode;
  selectedLessonCodes?: string[];
  priceMmk?: number;
  priceBillingMode?: ClassPriceBillingMode;
  joinCodeExpiresAt?: string;
  updateUnpaidInvoices?: boolean;
  existingSessions: ClassSession[];
  existingClassLessons: LessonItem[];
  skipHolidayDates: string[];
  customSkippedDates?: string[];
  allLessons?: LessonItem[];
  allQuizzes?: Quiz[];
  actor: { uid: string; email: string; role: string };
}): Promise<{
  updatedCohort: ClassCohort;
  finalSessions: ClassSession[];
  addedCount: number;
  removedCount: number;
  updatedInvoicesCount: number;
}> {
  const {
    cohort,
    newStartDate,
    newEndDate,
    durationPreset,
    scheduleDays,
    scheduleTimeMmt,
    durationMinutes,
    lessonPlanMode,
    selectedLessonCodes,
    priceMmk,
    priceBillingMode,
    joinCodeExpiresAt,
    updateUnpaidInvoices = false,
    existingSessions,
    existingClassLessons,
    skipHolidayDates,
    customSkippedDates = cohort.skippedDates || [],
    allLessons = [],
    allQuizzes = [],
    actor,
  } = params;

  await ensureEmpowerStructureLoaded().catch(() => undefined);
  const now = new Date().toISOString();
  const todayIso = getMyanmarTodayIso();
  const nextJoinCodeExpiry = (joinCodeExpiresAt || newEndDate || cohort.joinCodeExpiresAt || '').slice(0, 40);

  // Merge live studentIds and guardianIds from classes/{classId} and active enrollments so student schedules always show on Student Portal
  const mergedStudentIdsSet = new Set<string>(cohort.studentIds || []);
  const mergedGuardianIdsSet = new Set<string>(cohort.guardianIds || []);
  try {
    const [liveClassSnap, liveEnrSnap] = await Promise.all([
      getDoc(doc(db, 'classes', cohort.id)),
      getDocs(query(collection(db, 'enrollments'), where('classId', '==', cohort.id))),
    ]);
    if (liveClassSnap.exists()) {
      const liveCls = liveClassSnap.data() as ClassCohort;
      for (const sid of liveCls.studentIds || []) {
        if (sid) mergedStudentIdsSet.add(sid);
      }
      for (const gid of liveCls.guardianIds || []) {
        if (gid) mergedGuardianIdsSet.add(gid);
      }
    }
    for (const d of liveEnrSnap.docs) {
      const enr = d.data() as Enrollment;
      if (enr.status !== 'Dropped' && enr.studentId) {
        mergedStudentIdsSet.add(enr.studentId);
        if (enr.guardianUid) mergedGuardianIdsSet.add(enr.guardianUid);
      }
    }
  } catch {
    // Use in-memory cohort.studentIds if offline
  }

  for (const s of existingSessions) {
    if (s.classId === cohort.id) {
      for (const sid of s.studentIds || []) {
        if (sid) mergedStudentIdsSet.add(sid);
      }
    }
  }

  const activeStudentIds = Array.from(mergedStudentIdsSet).slice(0, 50);
  const activeGuardianIds = Array.from(mergedGuardianIdsSet).slice(0, 50);

  // Separate genuinely held past/completed sessions from pre-start unheld sessions and future scheduled sessions.
  // Sessions before newStartDate that were NOT held (no teacher completion and no attendance) are archived so the class starts from 1A on newStartDate!
  const classSessions = existingSessions
    .filter((s) => s.classId === cohort.id && (s.status as string) !== 'Archived')
    .sort((a, b) => a.date.localeCompare(b.date));

  const preStartSessionsToArchive = classSessions.filter(
    (s) =>
      s.date < newStartDate &&
      !isSessionTeacherConfirmedCompleted(s) &&
      !s.attendanceConfirmed
  );
  const preStartArchiveIds = new Set(preStartSessionsToArchive.map((s) => s.id));

  const remainingClassSessions = classSessions.filter((s) => !preStartArchiveIds.has(s.id));

  const pastOrCompletedSessions = remainingClassSessions.filter(
    (s) =>
      isSessionTeacherConfirmedCompleted(s) ||
      Boolean(s.attendanceConfirmed) ||
      (s.date >= newStartDate && s.date < todayIso)
  );
  const futureScheduledSessions = remainingClassSessions.filter(
    (s) =>
      !(
        isSessionTeacherConfirmedCompleted(s) ||
        Boolean(s.attendanceConfirmed) ||
        (s.date >= newStartDate && s.date < todayIso)
      )
  );

  // Build ordered list of existing lesson assignments so changing dates NEVER scrambles or loses lesson order or quizzes
  const orderedExistingAssignments: SessionLessonAssignment[] = [];
  const existingAssignmentsByKey: Record<string, SessionLessonAssignment> = {};

  for (const s of futureScheduledSessions) {
    if (s.isMakeup) continue;
    const hasAssignedLesson = Boolean(
      s.lessonCode || (s.topic && s.topic !== 'Lesson to be set')
    );
    if (hasAssignedLesson) {
      const assignment: SessionLessonAssignment = {
        kind: s.sessionKind || (s.lessonCode ? 'lesson' : 'custom_topic'),
        lessonCode: s.lessonCode,
        lessonLevelId: s.lessonLevelId || cohort.levelId,
        lessonTitle: s.lessonTitle || s.topic,
        practiceSetId: s.practiceSetId,
        studioLessonId: s.studioLessonId,
        topic: s.topic,
        practiceReleaseMode: s.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now',
      };
      orderedExistingAssignments.push(assignment);
      existingAssignmentsByKey[s.date] = assignment;
    }
  }

  // Also backfill from existingClassLessons (in Empower lesson order) if sessions were partially missing
  const sortedClassLessons = [...existingClassLessons]
    .filter((li) => li.classId === cohort.id && isSameLevel(li.levelId || cohort.levelId, cohort.levelId))
    .sort((a, b) =>
      compareEmpowerLessonCodes(
        a.lessonCode || a.id,
        b.lessonCode || b.id,
        a.unitNumber,
        b.unitNumber,
        a.order,
        b.order
      )
    );

  // Only mark a lesson code as already taught if a past/completed session genuinely completed it!
  const taughtPastLessonCodes = new Set<string>(
    pastOrCompletedSessions
      .filter((s) => isSessionTeacherConfirmedCompleted(s) || Boolean(s.attendanceConfirmed))
      .map((s) => (s.lessonCode || '').trim())
      .filter(Boolean)
  );
  if (lessonPlanMode === 'empower_order') {
    // Remove untaught lessons from orderedExistingAssignments so we rebuild in strict Empower order starting from the first untaught lesson (1A for a new class)
    orderedExistingAssignments.length = 0;
  }

  const usedLessonCodesInOrder = new Set<string>([
    ...Array.from(taughtPastLessonCodes),
    ...orderedExistingAssignments.map((a) => a.lessonCode || '').filter(Boolean),
  ]);
  for (const li of sortedClassLessons) {
    if (li.lessonCode && !usedLessonCodesInOrder.has(li.lessonCode)) {
      usedLessonCodesInOrder.add(li.lessonCode);
      orderedExistingAssignments.push({
        kind: 'lesson',
        lessonCode: li.lessonCode,
        lessonLevelId: cohort.levelId,
        lessonTitle: li.title,
        practiceSetId: li.practiceSetId,
        topic: li.title,
        practiceReleaseMode: 'open_now',
      });
    }
  }

  // Also fill any remaining slots in Empower order so all lessons and quizzes stay intact
  const levelStructure = getStructureItemsForLevel(cohort.levelId, allLessons);
  for (const item of levelStructure) {
    if (!usedLessonCodesInOrder.has(item.lessonCode)) {
      usedLessonCodesInOrder.add(item.lessonCode);
      orderedExistingAssignments.push({
        kind: 'lesson',
        lessonCode: item.lessonCode,
        lessonLevelId: cohort.levelId,
        lessonTitle: `${item.shortLessonCode}: ${item.lessonName}`,
        practiceSetId: item.practiceSetId,
        topic: `Unit ${item.unitNumber} · ${item.shortLessonCode}: ${item.lessonName}`,
        practiceReleaseMode: 'open_now',
      });
    }
  }

  // CRITICAL: For classes with lessonPlanMode === 'empower_order', ALWAYS sort assignments by Empower course order
  // (Unit 1: 1A, 1B, 1C, 1D -> Unit 2: 2A...) so session #1 is 1A, session #2 is 1B, etc.
  if (lessonPlanMode === 'empower_order') {
    orderedExistingAssignments.sort((a, b) =>
      compareEmpowerLessonCodes(a.lessonCode, b.lessonCode)
    );
  }

  orderedExistingAssignments.forEach((assignment, idx) => {
    existingAssignmentsByKey[String(idx)] = assignment;
  });

  // If the class already had Empower lessons assigned (or user chose empower_order / flexible with existing lessons),
  // pass existingAssignmentsByKey so lesson order, lessons, and quizzes are preserved 100%
  const built = buildAutoScheduleForLevel({
    levelId: cohort.levelId,
    classId: cohort.id,
    className: cohort.name,
    scheduleDays,
    startTimeMmt: scheduleTimeMmt,
    durationMinutes,
    startDate: newStartDate,
    endDate: newEndDate,
    lessonPlanMode,
    selectedLessonCodes,
    sessionAssignments: existingAssignmentsByKey,
    meetingUrl: cohort.meetingUrl || '',
    skipHolidayDates,
    customSkippedDates,
    includeOptionalLessons: cohort.includeOptionalLessons ?? true,
    allLessons,
    allQuizzes,
    existingClassLessons,
  });

  const pastDatesSet = new Set(pastOrCompletedSessions.map((s) => s.date));
  const futureByDate = new Map<string, ClassSession>();
  for (const s of futureScheduledSessions) {
    if (!futureByDate.has(s.date)) {
      futureByDate.set(s.date, s);
    }
  }

  const targetFutureBuilt = built.sessions.filter((s) => !pastDatesSet.has(s.date));
  const targetFutureDatesSet = new Set(targetFutureBuilt.map((s) => s.date));

  const keptMakeupSessions = futureScheduledSessions.filter(
    (s) =>
      !targetFutureDatesSet.has(s.date) &&
      Boolean(s.isMakeup && s.date >= newStartDate && s.date <= newEndDate)
  );

  let addedCount = 0;
  const savedFutureSessions: ClassSession[] = targetFutureBuilt.map((builtSess, idx) => {
    const existingOnDate = futureByDate.get(builtSess.date);
    if (!existingOnDate) {
      addedCount++;
    }
    const preservedAssignment = orderedExistingAssignments[idx];
    const shouldPreserveOrderedLesson =
      lessonPlanMode !== 'no_lesson_link' &&
      Boolean(preservedAssignment) &&
      (!builtSess.lessonCode || lessonPlanMode === 'flexible');

    const merged: ClassSession = toFirestoreSessionPayload({
      ...builtSess,
      id: existingOnDate ? existingOnDate.id : builtSess.id,
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      teacherIds: cohort.teacherIds || [],
      studentIds: activeStudentIds,
      guardianIds: activeGuardianIds,
      practiceReleaseMode: 'open_now',
      ...(shouldPreserveOrderedLesson && preservedAssignment
        ? {
            topic:
              preservedAssignment.topic ||
              preservedAssignment.lessonTitle ||
              builtSess.topic,
            lessonCode: preservedAssignment.lessonCode,
            lessonLevelId: preservedAssignment.lessonLevelId || cohort.levelId,
            lessonTitle: preservedAssignment.lessonTitle || preservedAssignment.topic,
            practiceSetId: preservedAssignment.practiceSetId || builtSess.practiceSetId,
            studioLessonId: preservedAssignment.studioLessonId,
            sessionKind: preservedAssignment.kind || 'lesson',
            practiceReleaseMode:
              preservedAssignment.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now',
          }
        : {}),
    });
    return merged;
  });

  // Deduplicate finalSessions by id so no duplicate session records can exist
  const finalSessionsMap = new Map<string, ClassSession>();
  for (const s of pastOrCompletedSessions) {
    const payload = toFirestoreSessionPayload({
      ...s,
      studentIds: Array.from(new Set([...(s.studentIds || []), ...activeStudentIds])).slice(0, 50),
      guardianIds: Array.from(new Set([...(s.guardianIds || []), ...activeGuardianIds])).slice(0, 50),
    });
    finalSessionsMap.set(payload.id, payload);
  }
  for (const s of savedFutureSessions) {
    finalSessionsMap.set(s.id, s);
  }
  for (const s of keptMakeupSessions) {
    const payload = toFirestoreSessionPayload({
      ...s,
      studentIds: activeStudentIds,
      guardianIds: activeGuardianIds,
    });
    finalSessionsMap.set(payload.id, payload);
  }

  const finalSessions = Array.from(finalSessionsMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s, idx) => ({
      ...s,
      sessionNumber: idx + 1,
    }));
  const finalSessionIds = new Set(finalSessions.map((s) => s.id));

  // Only remove future sessions whose ID is no longer in finalSessions
  const sessionsToRemove = futureScheduledSessions.filter(
    (s) => !finalSessionIds.has(s.id)
  );

  // Keep ALL existing quizzes & practice sets + newly scheduled practice sets
  const mergedPracticeSets = new Set<string>([
    ...(cohort.linkedPracticeSetIds || []),
    ...built.linkedPracticeSetIds,
  ]);
  for (const s of finalSessions) {
    if (s.practiceSetId) mergedPracticeSets.add(s.practiceSetId);
  }
  for (const li of sortedClassLessons) {
    if (li.practiceSetId) mergedPracticeSets.add(li.practiceSetId);
  }

  const nextPriceMmk =
    priceMmk !== undefined ? Math.max(0, Number(priceMmk) || 0) : cohort.priceMmk;
  const nextBillingMode = priceBillingMode || cohort.priceBillingMode || 'per_course';

  // Build updated lessonSchedule map from finalSessions so lesson release dates follow the new session dates in order
  const nextLessonSchedule: Record<string, string> = {
    ...(cohort.lessonSchedule || {}),
    ...built.lessonScheduleMap,
  };
  for (const s of finalSessions) {
    if (s.lessonCode && s.date) {
      nextLessonSchedule[s.lessonCode] = s.date;
    }
  }

  const safeLevelId = sanitizeId(cohort.levelId || 'B2');
  const safeCourseId = sanitizeId(
    cohort.courseId || `course_${safeLevelId.toLowerCase()}`
  );
  const safeTeacherIds = (cohort.teacherIds?.length ? cohort.teacherIds : [actor.uid])
    .filter(Boolean)
    .slice(0, 5);

  const updatedCohort: ClassCohort = stripUndefinedDeep({
    ...cohort,
    levelId: safeLevelId,
    courseId: safeCourseId,
    teacherIds: safeTeacherIds,
    startDate: newStartDate,
    endDate: newEndDate,
    durationPreset,
    scheduleDays: scheduleDays.slice(0, 7),
    scheduleTimeMmt: scheduleTimeMmt.slice(0, 20),
    durationMinutes: Math.max(15, Math.min(360, Number(durationMinutes) || 90)),
    lessonPlanMode,
    defaultReleaseMode: cohort.defaultReleaseMode === 'hidden' ? 'hidden' : 'open_now',
    studentIds: activeStudentIds,
    guardianIds: activeGuardianIds,
    enrolledCount: activeStudentIds.length,
    ...(selectedLessonCodes ? { selectedLessonCodes: selectedLessonCodes.slice(0, 120) } : {}),
    ...(nextPriceMmk !== undefined ? { priceMmk: nextPriceMmk } : {}),
    priceBillingMode: nextBillingMode,
    joinCodeExpiresAt: nextJoinCodeExpiry,
    linkedPracticeSetIds: Array.from(mergedPracticeSets).slice(0, 150),
    lessonSchedule: nextLessonSchedule,
    skippedDates: customSkippedDates.slice(0, 150),
    updatedAt: now,
  });

  // IMPORTANT: Queue all SET operations FIRST (classes, joinCodes, sessions, lessonItems, invoices)
  // and queue DELETE operations LAST so a class is never left without sessions!
  const ops: Array<{ type: 'set' | 'delete'; col: string; id: string; data?: unknown }> = [
    { type: 'set', col: 'classes', id: updatedCohort.id, data: updatedCohort },
  ];

  if (updatedCohort.joinCode) {
    const teacherDisplay =
      (updatedCohort.teacherNames && safeList(updatedCohort.teacherNames).filter(Boolean).join(', ')) ||
      'Teacher Hein';
    const scheduleSummary = `${safeList(updatedCohort.scheduleDays).join('/')} ${updatedCohort.scheduleTimeMmt || ''}`.trim();
    const jcPayload: JoinCode = stripUndefinedDeep({
      code: updatedCohort.joinCode,
      classId: updatedCohort.id,
      className: updatedCohort.name,
      levelId: updatedCohort.levelId,
      courseId: updatedCohort.courseId,
      teacherIds: updatedCohort.teacherIds,
      teacherName: teacherDisplay.slice(0, 120),
      scheduleSummary: scheduleSummary.slice(0, 140),
      startDate: updatedCohort.startDate.slice(0, 20),
      active: updatedCohort.joinCodeActive,
      expiresAt: nextJoinCodeExpiry,
      usedCount: activeStudentIds.length,
      maxUses: updatedCohort.capacity,
      createdAt: updatedCohort.createdAt || now,
    });
    ops.push({ type: 'set', col: 'joinCodes', id: updatedCohort.joinCode, data: jcPayload });
  }

  for (const s of finalSessions) {
    ops.push({ type: 'set', col: 'sessions', id: s.id, data: s });
  }

  // Archive pre-start unheld sessions (hidden from students, kept for Owner history, never consumes a lesson)
  for (const archSess of preStartSessionsToArchive) {
    const archivedPayload = toFirestoreSessionPayload({
      ...archSess,
      status: 'Archived',
      archivedAt: now,
      archivedBy: actor.uid,
      archivedReason: `Before class start date (${newStartDate}) with 0 attendance`,
      updatedAt: now,
    });
    ops.push({ type: 'set', col: 'sessions', id: archivedPayload.id, data: archivedPayload });
  }

  // Merge existingClassLessons + built.lessonItems so no lesson item or quiz link is ever lost
  const lessonItemsByCodeOrId = new Map<string, LessonItem>();
  for (const existingLi of sortedClassLessons) {
    const key = existingLi.lessonCode || existingLi.id;
    lessonItemsByCodeOrId.set(key, existingLi);
  }
  for (const builtLi of built.lessonItems) {
    const key = builtLi.lessonCode || builtLi.id;
    const prev = lessonItemsByCodeOrId.get(key);
    lessonItemsByCodeOrId.set(key, {
      ...(prev || {}),
      ...builtLi,
      releaseDate:
        (builtLi.lessonCode && nextLessonSchedule[builtLi.lessonCode]) ||
        builtLi.releaseDate ||
        prev?.releaseDate ||
        newStartDate,
    });
  }

  let orderCounter = 1;
  for (const li of lessonItemsByCodeOrId.values()) {
    const lid = sanitizeId(
      li.lessonCode ? `li_${updatedCohort.id}_${li.lessonCode}` : li.id
    );
    const releaseDate =
      (li.lessonCode && nextLessonSchedule[li.lessonCode]) ||
      li.releaseDate ||
      newStartDate;
    ops.push({
      type: 'set',
      col: 'lessonItems',
      id: lid,
      data: stripUndefinedDeep({
        ...li,
        id: lid,
        classId: updatedCohort.id,
        levelId: updatedCohort.levelId,
        scope: 'class',
        order: li.order ?? orderCounter++,
        releaseDate,
        dueDate: releaseDate,
        teacherIds: updatedCohort.teacherIds || [],
        studentIds: activeStudentIds,
        createdBy: li.createdBy || actor.uid,
      }),
    });
  }

  let updatedInvoicesCount = 0;
  if (updateUnpaidInvoices && nextPriceMmk !== undefined) {
    try {
      const invSnap = await getDocs(
        query(collection(db, 'invoices'), where('classId', '==', updatedCohort.id))
      );
      const billingLabel =
        nextBillingMode === 'monthly'
          ? 'Monthly Plan'
          : nextBillingMode === 'per_session'
            ? 'Per Session / Hour'
            : 'Per Course Plan';
      for (const d of invSnap.docs) {
        const inv = d.data() as Invoice;
        if (inv.status === 'Unpaid' && (inv.paidAmountMmk || 0) === 0) {
          const subtotal = Math.max(0, Math.round(nextPriceMmk));
          const discount = Math.min(subtotal, inv.discountMmk || 0);
          const credit = Math.min(subtotal - discount, inv.creditAppliedMmk || 0);
          const total = Math.max(0, subtotal - discount - credit);
          const updatedInv: Invoice = {
            ...inv,
            pricePlan: billingLabel,
            items: [
              {
                description: `${updatedCohort.name} (${newStartDate} to ${newEndDate}) — ${billingLabel}`,
                qty: 1,
                unitPriceMmk: subtotal,
                amountMmk: subtotal,
              },
            ],
            subtotalMmk: subtotal,
            totalMmk: total,
            updatedAt: now,
          };
          ops.push({ type: 'set', col: 'invoices', id: inv.id, data: updatedInv });
          updatedInvoicesCount++;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Also ensure all enrolled students have this class's levelId in their activeLevelIds and levelHistory
  // so Student Portal level lock rules allow them to view lessons, quizzes, and practice sets immediately
  if (activeStudentIds.length > 0) {
    try {
      const studentSnaps = await Promise.all(
        activeStudentIds.map((sid) => getDoc(doc(db, 'users', sid)).catch(() => null))
      );
      for (const snap of studentSnaps) {
        if (!snap || !snap.exists()) continue;
        const u = snap.data() as UserProfile;
        if (u.role === 'owner' || u.role === 'teacher' || u.role === 'admin') continue;
        const hasActiveLevel = (u.activeLevelIds || []).includes(updatedCohort.levelId);
        const hasHistoryLevel = (u.levelHistory || []).includes(updatedCohort.levelId);
        if (!hasActiveLevel || !hasHistoryLevel || u.role === 'pending') {
          const updatedUser: UserProfile = stripUndefinedDeep({
            ...u,
            role: u.role === 'pending' ? 'student' : u.role,
            status: 'Active',
            activeLevelIds: Array.from(
              new Set([...(u.activeLevelIds || []), updatedCohort.levelId])
            ).slice(0, 12),
            levelHistory: Array.from(
              new Set([...(u.levelHistory || []), updatedCohort.levelId])
            ).slice(0, 12),
            updatedAt: now,
          });
          ops.push({ type: 'set', col: 'users', id: u.uid, data: updatedUser });
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Delete obsolete sessions LAST after all sets succeed
  for (const s of sessionsToRemove) {
    ops.push({ type: 'delete', col: 'sessions', id: s.id });
  }

  let lastBatchTarget = `classes/${updatedCohort.id}`;
  try {
    const CHUNK = 25;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const slice = ops.slice(i, i + CHUNK);
      if (slice.length > 0) {
        lastBatchTarget = slice.map((op) => `${op.col}/${op.id}`).slice(0, 3).join(', ');
      }
      const batch = writeBatch(db);
      for (const op of slice) {
        if (op.type === 'delete') {
          batch.delete(doc(db, op.col, op.id));
        } else {
          batch.set(doc(db, op.col, op.id), stripUndefinedDeep(op.data));
        }
      }
      await batch.commit();
    }

    await writeAuditLog(
      actor,
      'CLASS_SCHEDULE_UPDATED',
      'class',
      updatedCohort.id,
      `${cohort.startDate}..${cohort.endDate}`,
      `${newStartDate}..${newEndDate} (${finalSessions.length} sessions, +${addedCount} added, -${sessionsToRemove.length} removed, mode: ${lessonPlanMode})`
    );

    return {
      updatedCohort,
      finalSessions,
      addedCount,
      removedCount: sessionsToRemove.length,
      updatedInvoicesCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, lastBatchTarget);
  }
}

// ==========================================
// Enrolment & Roster Repair + Data Health Check
// ==========================================

export interface EnrollmentRepairReport {
  repairedStudents: Array<{
    studentUid: string;
    studentName: string;
    studentEmail: string;
    classId: string;
    className: string;
    levelId: string;
    joinCodeUsed: string;
    sessionsUpdated: number;
    lessonItemsUpdated: number;
    details: string;
  }>;
  sessionsUpgradedToTimestamp: number;
  joinCodesSynced: number;
  placeholderEnrollmentsRemoved: number;
}

export async function repairAllEnrollmentsAndRosters(
  actor: { uid: string; email: string; role: string }
): Promise<EnrollmentRepairReport> {
  await ensureEmpowerStructureLoaded().catch(() => undefined);
  const now = new Date().toISOString();
  const todayIso = getMyanmarTodayIso();
  const [
    usersSnap,
    classesSnap,
    joinCodesSnap,
    enrollmentsSnap,
    sessionsSnap,
    lessonItemsSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'joinCodes')),
    getDocs(collection(db, 'enrollments')),
    getDocs(collection(db, 'sessions')),
    getDocs(collection(db, 'lessonItems')),
  ]);

  const users = usersSnap.docs.map((d) => d.data() as UserProfile);
  const classes = classesSnap.docs.map((d) => d.data() as ClassCohort);
  const joinCodes = joinCodesSnap.docs.map((d) => d.data() as JoinCode);
  const enrollments = enrollmentsSnap.docs.map((d) => d.data() as Enrollment);
  const sessions = sessionsSnap.docs.map((d) => d.data() as ClassSession);
  const lessonItems = lessonItemsSnap.docs.map((d) => d.data() as LessonItem);

  const classById = new Map<string, ClassCohort>();
  const classByCode = new Map<string, ClassCohort>();
  for (const c of classes) {
    classById.set(c.id, { ...c, studentIds: Array.from(new Set(c.studentIds || [])) });
    if (c.joinCode) {
      classByCode.set(c.joinCode.toUpperCase(), c);
    }
  }

  const joinCodeByCode = new Map<string, JoinCode>();
  for (const jc of joinCodes) {
    joinCodeByCode.set(jc.code.toUpperCase(), jc);
  }

  const ops: Array<{ type: 'set' | 'delete'; col: string; id: string; data?: unknown }> = [];
  const repairedStudents: EnrollmentRepairReport['repairedStudents'] = [];
  let placeholderEnrollmentsRemoved = 0;

  const activeClassesList = Array.from(classById.values()).filter((c) => c.status === 'Active');

  // Map student -> target ClassCohort(s)
  for (const user of users) {
    if (user.role === 'owner' || user.role === 'teacher' || user.role === 'admin' || user.role === 'guardian') continue;
    const studentEnrollments = enrollments.filter(
      (e) =>
        e.studentId === user.uid ||
        (Boolean(user.email) && e.studentEmail?.toLowerCase() === user.email.toLowerCase())
    );
    const codeFromUser = (user.joinedWithCode || '').trim().toUpperCase();

    // Determine target classes for this student
    const targetClassMap = new Map<string, { cls: ClassCohort; codeUsed: string }>();

    for (const enr of studentEnrollments) {
      if (enr.status === 'Dropped') continue;
      let targetCls = classById.get(enr.classId);
      const codeUsed = (enr.joinCodeUsed || codeFromUser || '').toUpperCase();
      if (!targetCls && codeUsed) {
        const jc = joinCodeByCode.get(codeUsed);
        if (jc) targetCls = classById.get(jc.classId);
        if (!targetCls) targetCls = classByCode.get(codeUsed);
      }
      // If still not matched (e.g. legacy placeholder classId), match by levelId if there is a class for that level
      if (!targetCls && enr.levelId) {
        const sameLevelClasses = Array.from(classById.values()).filter((c) =>
          isSameLevel(c.levelId, enr.levelId)
        );
        if (sameLevelClasses.length === 1) {
          targetCls = sameLevelClasses[0];
        } else if (sameLevelClasses.length > 1) {
          targetCls =
            sameLevelClasses.find((c) => c.name.toLowerCase().includes('henary')) ||
            sameLevelClasses[0];
        }
      }

      if (targetCls) {
        targetClassMap.set(targetCls.id, {
          cls: targetCls,
          codeUsed: codeUsed || targetCls.joinCode || '',
        });
      }
    }

    // Also check if user has joinedWithCode
    if (targetClassMap.size === 0 && codeFromUser) {
      const jc = joinCodeByCode.get(codeFromUser);
      const targetCls =
        (jc ? classById.get(jc.classId) : undefined) || classByCode.get(codeFromUser);
      if (targetCls) {
        targetClassMap.set(targetCls.id, { cls: targetCls, codeUsed: codeFromUser });
      }
    }

    // Also check if student is already in any class.studentIds
    for (const cls of classById.values()) {
      if ((cls.studentIds || []).includes(user.uid) && !targetClassMap.has(cls.id)) {
        targetClassMap.set(cls.id, { cls, codeUsed: cls.joinCode || codeFromUser });
      }
    }

    // If a student still has 0 matched classes (e.g. earlier enrollment write failed due to batch/permission error),
    // automatically link them to their matching active class by levelId, nickname/name, "henary", or the active class
    if (targetClassMap.size === 0 && (user.role === 'student' || (user.activeLevelIds && user.activeLevelIds.length > 0)) && activeClassesList.length > 0) {
      const userFirstToken = (user.nickname || user.displayName || '')
        .toLowerCase()
        .split(/\s+/)[0]
        .trim();
      const matchedByLevelOrName =
        activeClassesList.find((c) =>
          (user.activeLevelIds || []).some((lvl) => isSameLevel(c.levelId, lvl))
        ) ||
        (userFirstToken.length >= 3
          ? activeClassesList.find((c) => c.name.toLowerCase().includes(userFirstToken))
          : undefined) ||
        activeClassesList.find((c) => c.name.toLowerCase().includes('henary')) ||
        activeClassesList[0];

      if (matchedByLevelOrName) {
        targetClassMap.set(matchedByLevelOrName.id, {
          cls: matchedByLevelOrName,
          codeUsed: matchedByLevelOrName.joinCode || codeFromUser,
        });
      }
    }

    if (targetClassMap.size === 0) continue;

    const enrolledClassLevels = new Set<string>();
    const historyLevels = new Set<string>(user.levelHistory || []);
    for (const oldLvl of user.activeLevelIds || []) {
      historyLevels.add(oldLvl);
    }

    for (const { cls, codeUsed } of targetClassMap.values()) {
      enrolledClassLevels.add(cls.levelId);
      historyLevels.add(cls.levelId);

      const wasInClassRoster = cls.studentIds.includes(user.uid);
      if (!wasInClassRoster) {
        cls.studentIds = [...cls.studentIds, user.uid].slice(0, 50);
      }
      cls.enrolledCount = cls.studentIds.length;

      const canonicalEnrId = sanitizeId(`enr_${user.uid}_${cls.id}`);
      const existingCanonical = studentEnrollments.find((e) => e.id === canonicalEnrId);
      const realPricePlan =
        cls.type === 'free-charity'
          ? 'Free / Scholarship'
          : cls.discountLabel?.trim() ||
            (cls.type === '1-on-1' ? '1-on-1 Private Course' : 'Standard Course Plan');
      const realPriceMmk =
        cls.type === 'free-charity' ? 0 : Math.max(0, Number(cls.priceMmk) || 0);

      // Remove any duplicate or placeholder enrollments for this student in the same level/class
      for (const oldEnr of studentEnrollments) {
        if (
          oldEnr.id !== canonicalEnrId &&
          (oldEnr.classId === cls.id ||
            isSameLevel(oldEnr.levelId, cls.levelId) ||
            oldEnr.pricePlan === 'Join Code Enrollment')
        ) {
          ops.push({ type: 'delete', col: 'enrollments', id: oldEnr.id });
          placeholderEnrollmentsRemoved++;
        }
      }

      const fixedEnr: Enrollment = stripUndefinedDeep({
        ...(existingCanonical || {}),
        id: canonicalEnrId,
        studentId: user.uid,
        studentName: user.displayName.slice(0, 120),
        studentEmail: user.email.slice(0, 200),
        guardianUid: user.guardianUid || '',
        classId: cls.id,
        className: cls.name,
        levelId: cls.levelId,
        teacherIds: cls.teacherIds || [],
        startDate: cls.startDate || existingCanonical?.startDate || todayIso,
        pricePlan:
          existingCanonical?.pricePlan &&
          existingCanonical.pricePlan !== 'Join Code Enrollment'
            ? existingCanonical.pricePlan
            : realPricePlan,
        priceMmk: existingCanonical?.priceMmk ?? realPriceMmk,
        discountMmk: existingCanonical?.discountMmk ?? 0,
        status: 'Active',
        joinCodeUsed: codeUsed || existingCanonical?.joinCodeUsed || cls.joinCode,
        createdAt: existingCanonical?.createdAt || now,
        updatedAt: now,
      });
      ops.push({ type: 'set', col: 'enrollments', id: canonicalEnrId, data: fixedEnr });

      // Count sessions & lessonItems updated for this student
      let studentSessionsUpdated = 0;
      for (const s of sessions) {
        if (s.classId === cls.id) {
          const sStudents = Array.from(new Set(s.studentIds || []));
          if (!sStudents.includes(user.uid)) {
            s.studentIds = [...sStudents, user.uid].slice(0, 50);
            studentSessionsUpdated++;
          }
        }
      }

      let studentLessonsUpdated = 0;
      for (const li of lessonItems) {
        if (li.classId === cls.id) {
          const lStudents = Array.from(new Set(li.studentIds || []));
          if (!lStudents.includes(user.uid)) {
            li.studentIds = [...lStudents, user.uid].slice(0, 50);
            ops.push({
              type: 'set',
              col: 'lessonItems',
              id: li.id,
              data: stripUndefinedDeep(li),
            });
            studentLessonsUpdated++;
          }
        }
      }

      repairedStudents.push({
        studentUid: user.uid,
        studentName: user.displayName,
        studentEmail: user.email,
        classId: cls.id,
        className: cls.name,
        levelId: cls.levelId,
        joinCodeUsed: codeUsed || cls.joinCode,
        sessionsUpdated: studentSessionsUpdated,
        lessonItemsUpdated: studentLessonsUpdated,
        details: `${wasInClassRoster ? 'Verified in roster' : 'Added to classes.studentIds'} (${cls.enrolledCount}/${cls.capacity}) · Enrollment linked to "${cls.name}" · ${studentSessionsUpdated} session(s) backfilled`,
      });
    }

    const beforeActiveLevels = user.activeLevelIds || [];
    const wasManuallyEdited = user.customFields?.practiceLevelsManuallyEdited === 'true';
    const nextActiveLevels = wasManuallyEdited
      ? Array.from(new Set([...beforeActiveLevels, ...Array.from(enrolledClassLevels)]))
      : Array.from(enrolledClassLevels);
    const hadStaleLevels =
      beforeActiveLevels.length !== nextActiveLevels.length ||
      beforeActiveLevels.some((l) => !nextActiveLevels.includes(l));

    const updatedUser: UserProfile = stripUndefinedDeep({
      ...user,
      role: user.role === 'pending' ? 'student' : user.role,
      status: 'Active',
      activeLevelIds: nextActiveLevels.slice(0, 12),
      levelHistory: Array.from(historyLevels).slice(0, 12),
      customFields: {
        ...(user.customFields || {}),
        ...(hadStaleLevels && !user.customFields?.previousActiveLevelIds
          ? {
              previousActiveLevelIds: beforeActiveLevels.join(', '),
              practiceLevelsCleanedV2: 'true',
            }
          : {}),
      },
      updatedAt: now,
    });
    ops.push({ type: 'set', col: 'users', id: user.uid, data: updatedUser });
  }

  // Save all updated classes and sync joinCodes
  let joinCodesSynced = 0;
  for (const cls of classById.values()) {
    const cleanCls: ClassCohort = stripUndefinedDeep({
      ...cls,
      studentIds: Array.from(new Set(cls.studentIds || [])).slice(0, 50),
      enrolledCount: Array.from(new Set(cls.studentIds || [])).length,
      joinCodeExpiresAt: cls.joinCodeExpiresAt || cls.endDate || '',
      updatedAt: now,
    });
    ops.push({ type: 'set', col: 'classes', id: cleanCls.id, data: cleanCls });

    if (cleanCls.joinCode) {
      const teacherDisplay =
        (cleanCls.teacherNames && cleanCls.teacherNames.filter(Boolean).join(', ')) ||
        'Teacher Hein';
      const scheduleSummary = `${(cleanCls.scheduleDays || []).join('/')} ${cleanCls.scheduleTimeMmt || ''}`.trim();
      const jcDoc: JoinCode = stripUndefinedDeep({
        code: cleanCls.joinCode,
        classId: cleanCls.id,
        className: cleanCls.name,
        levelId: cleanCls.levelId,
        courseId: cleanCls.courseId,
        teacherIds: cleanCls.teacherIds,
        teacherName: teacherDisplay.slice(0, 120),
        scheduleSummary: scheduleSummary.slice(0, 140),
        startDate: (cleanCls.startDate || '').slice(0, 20),
        active: cleanCls.joinCodeActive,
        expiresAt: cleanCls.joinCodeExpiresAt || cleanCls.endDate || '',
        usedCount: cleanCls.enrolledCount,
        maxUses: cleanCls.capacity,
        createdAt: cleanCls.createdAt || now,
      });
      ops.push({ type: 'set', col: 'joinCodes', id: cleanCls.joinCode, data: jcDoc });
      joinCodesSynced++;
    }
  }

  // Upgrade all existing sessions to have Firestore Timestamps for startAtUtc & endAtUtc and synced studentIds
  let sessionsUpgradedToTimestamp = 0;
  for (const s of sessions) {
    const parentCls = classById.get(s.classId);
    const mergedStudents = parentCls
      ? Array.from(new Set([...(s.studentIds || []), ...(parentCls.studentIds || [])])).slice(0, 50)
      : Array.from(new Set(s.studentIds || [])).slice(0, 50);
    const upgraded = toFirestoreSessionPayload({
      ...s,
      studentIds: mergedStudents,
      teacherIds: parentCls?.teacherIds?.length ? parentCls.teacherIds : s.teacherIds,
    });
    ops.push({ type: 'set', col: 'sessions', id: upgraded.id, data: upgraded });
    sessionsUpgradedToTimestamp++;
  }

  const CHUNK = 25;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const op of slice) {
      if (op.type === 'delete') {
        batch.delete(doc(db, op.col, op.id));
      } else {
        batch.set(doc(db, op.col, op.id), stripUndefinedDeep(op.data));
      }
    }
    await batch.commit();
  }

  // Finally, check if any active class lost its sessions (or has missing active sessions for its startDate..endDate)
  // and restore them in Empower lesson order with all enrolled studentIds
  for (const cls of classById.values()) {
    if (cls.status !== 'Active') continue;
    const effectiveStart = cls.startDate || todayIso;
    const effectiveEnd =
      cls.endDate && cls.endDate >= effectiveStart
        ? cls.endDate
        : computeEndDateForDurationMonths(effectiveStart, 3);
    const clsSessions = sessions.filter((s) => s.classId === cls.id);
    const activeClsSessions = clsSessions.filter(
      (s) =>
        s.status !== 'Cancelled' &&
        (s.status as string) !== 'Archived' &&
        s.date >= effectiveStart
    );
    const clsLessons = lessonItems.filter((li) => li.classId === cls.id);
    const preview = buildAutoScheduleForLevel({
      levelId: cls.levelId,
      classId: cls.id,
      className: cls.name,
      scheduleDays: cls.scheduleDays || ['Mon', 'Tue'],
      startTimeMmt: cls.scheduleTimeMmt || '19:00',
      durationMinutes: cls.durationMinutes || 90,
      startDate: effectiveStart,
      endDate: effectiveEnd,
      lessonPlanMode: 'empower_order',
      skipHolidayDates: [],
      customSkippedDates: cls.skippedDates || [],
      includeOptionalLessons: cls.includeOptionalLessons ?? true,
      allLessons: lessonItems,
      existingClassLessons: clsLessons,
    });
    const hasUnsetFutureTopics = activeClsSessions.some(
      (s) => !s.lessonCode && (!s.topic || s.topic === 'Lesson to be set')
    );
    const missingLessonsOrPractice =
      clsLessons.length === 0 || !(cls.linkedPracticeSetIds && cls.linkedPracticeSetIds.length > 0);
    if (
      activeClsSessions.length < preview.validDates.length ||
      hasUnsetFutureTopics ||
      missingLessonsOrPractice
    ) {
      await updateClassScheduleAndSessions({
        cohort: {
          ...cls,
          startDate: effectiveStart,
          endDate: effectiveEnd,
        },
        newStartDate: effectiveStart,
        newEndDate: effectiveEnd,
        durationPreset: cls.durationPreset || 'custom',
        scheduleDays: cls.scheduleDays || ['Mon', 'Tue'],
        scheduleTimeMmt: cls.scheduleTimeMmt || '19:00',
        durationMinutes: cls.durationMinutes || 90,
        lessonPlanMode:
          cls.lessonPlanMode === 'no_lesson_link' ? 'no_lesson_link' : 'empower_order',
        selectedLessonCodes: cls.selectedLessonCodes,
        priceMmk: cls.priceMmk,
        priceBillingMode: cls.priceBillingMode || 'per_course',
        joinCodeExpiresAt: cls.joinCodeExpiresAt || effectiveEnd,
        updateUnpaidInvoices: false,
        existingSessions: clsSessions,
        existingClassLessons: clsLessons,
        skipHolidayDates: [],
        customSkippedDates: cls.skippedDates || [],
        allLessons: lessonItems,
        actor,
      });
      sessionsUpgradedToTimestamp += preview.validDates.length;
    }
  }

  await writeAuditLog(
    actor,
    'ENROLLMENTS_ROSTERS_REPAIRED',
    'system',
    'repair_enrolments',
    '',
    `Repaired ${repairedStudents.length} student enrollment(s), upgraded ${sessionsUpgradedToTimestamp} session(s) to Timestamp, synced ${joinCodesSynced} join code(s)`
  );

  return {
    repairedStudents,
    sessionsUpgradedToTimestamp,
    joinCodesSynced,
    placeholderEnrollmentsRemoved,
  };
}

export interface DataHealthFinding {
  id: string;
  collectionName: string;
  docId: string;
  category:
    | 'future_or_invalid_attendance'
    | 'unbacked_progress_or_grade'
    | 'unbacked_invoice_or_payment'
    | 'demo_or_sample_record';
  title: string;
  studentName?: string;
  studentId?: string;
  className?: string;
  sessionDate?: string;
  createdAt: string;
  createdBy: string;
  reason: string;
  rawPayload: Record<string, unknown>;
}

export async function scanDataHealth(): Promise<DataHealthFinding[]> {
  const todayIso = getMyanmarTodayIso();
  const [
    usersSnap,
    classesSnap,
    enrollmentsSnap,
    sessionsSnap,
    attendanceSnap,
    attemptsSnap,
    submissionsSnap,
    gradesSnap,
    unitProgressSnap,
    masterySnap,
    invoicesSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'enrollments')),
    getDocs(collection(db, 'sessions')),
    getDocs(collection(db, 'attendance')),
    getDocs(collection(db, 'quizAttempts')),
    getDocs(collection(db, 'submissions')),
    getDocs(collection(db, 'grades')),
    getDocs(collection(db, 'unitProgress')),
    getDocs(collection(db, 'studentMastery')),
    getDocs(collection(db, 'invoices')),
  ]);

  const findings: DataHealthFinding[] = [];
  const sessionsById = new Map<string, ClassSession>();
  for (const d of sessionsSnap.docs) {
    sessionsById.set(d.id, d.data() as ClassSession);
  }
  const classesById = new Map<string, ClassCohort>();
  for (const d of classesSnap.docs) {
    classesById.set(d.id, d.data() as ClassCohort);
  }
  const enrolledClassIdsByStudent = new Map<string, Set<string>>();
  for (const d of enrollmentsSnap.docs) {
    const e = d.data() as Enrollment;
    if (e.status === 'Active' || e.status === 'Completed') {
      if (!enrolledClassIdsByStudent.has(e.studentId)) {
        enrolledClassIdsByStudent.set(e.studentId, new Set());
      }
      enrolledClassIdsByStudent.get(e.studentId)!.add(e.classId);
    }
  }
  for (const c of classesById.values()) {
    for (const sid of c.studentIds || []) {
      if (!enrolledClassIdsByStudent.has(sid)) {
        enrolledClassIdsByStudent.set(sid, new Set());
      }
      enrolledClassIdsByStudent.get(sid)!.add(c.id);
    }
  }

  // 1. Check attendance records for future dates, missing sessions, or unenrolled students
  for (const d of attendanceSnap.docs) {
    const att = d.data() as AttendanceRecord;
    const linkedSession = sessionsById.get(att.sessionId);
    const isFutureDate = att.sessionDate > todayIso;
    const winState = linkedSession ? getSessionAttendanceWindowState(linkedSession) : null;
    const isFutureWindow = winState?.state === 'future';
    const isMissingSession = !linkedSession;
    const studentClasses = enrolledClassIdsByStudent.get(att.studentId);
    const isNotEnrolled = !studentClasses || !studentClasses.has(att.classId);

    if (isFutureDate || isFutureWindow || isMissingSession || isNotEnrolled) {
      const reasons: string[] = [];
      if (isFutureDate || isFutureWindow) {
        reasons.push(`Recorded for future session date ${att.sessionDate} (today is ${todayIso})`);
      }
      if (isMissingSession) {
        reasons.push(`Session ${att.sessionId} does not exist`);
      }
      if (isNotEnrolled) {
        reasons.push(`Student is not enrolled in class ${att.className || att.classId}`);
      }
      const creatorLabel =
        att.source === 'teacher-manual'
          ? `Teacher Update (confirmedByTeacher: ${Boolean(att.confirmedByTeacher)}, teacherIds: ${(att.teacherIds || []).join(', ') || 'Owner'})`
          : `Auto-join (${att.studentId})`;

      findings.push({
        id: `attendance_${d.id}`,
        collectionName: 'attendance',
        docId: d.id,
        category: 'future_or_invalid_attendance',
        title: `${att.sessionDate} · ${att.className} · ${att.status} (${att.studentName})`,
        studentName: att.studentName,
        studentId: att.studentId,
        className: att.className,
        sessionDate: att.sessionDate,
        createdAt: att.updatedAt || att.joinedAt || 'Unknown',
        createdBy: creatorLabel,
        reason: reasons.join(' · '),
        rawPayload: d.data() as Record<string, unknown>,
      });
    }
  }

  // 2. Check quizAttempts, submissions, grades, unitProgress, studentMastery for demo flags or unbacked data
  const realAttemptsByStudent = new Set<string>();
  for (const d of attemptsSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const att = d.data() as QuizAttempt;
    if (raw.isDemoPart7 || raw.isDemo) {
      findings.push({
        id: `quizAttempts_${d.id}`,
        collectionName: 'quizAttempts',
        docId: d.id,
        category: 'demo_or_sample_record',
        title: `Demo Quiz Attempt: ${att.quizTitle} (${att.studentName})`,
        studentName: att.studentName,
        studentId: att.studentId,
        createdAt: att.submittedAt || 'Unknown',
        createdBy: att.studentId,
        reason: 'Flagged as demo data (isDemoPart7 / isDemo)',
        rawPayload: raw,
      });
    } else {
      realAttemptsByStudent.add(att.studentId);
    }
  }

  const realSubmissionsByStudent = new Set<string>();
  for (const d of submissionsSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const sub = d.data() as Submission;
    if (raw.isDemoPart7 || raw.isDemo) {
      findings.push({
        id: `submissions_${d.id}`,
        collectionName: 'submissions',
        docId: d.id,
        category: 'demo_or_sample_record',
        title: `Demo Submission: ${sub.title || sub.assessmentType} (${sub.studentName})`,
        studentName: sub.studentName,
        studentId: sub.studentId,
        createdAt: sub.submittedAt || 'Unknown',
        createdBy: sub.studentId,
        reason: 'Flagged as demo data (isDemoPart7 / isDemo)',
        rawPayload: raw,
      });
    } else {
      realSubmissionsByStudent.add(sub.studentId);
    }
  }

  for (const d of masterySnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const m = d.data() as StudentMasteryDoc;
    const hasRealActivity =
      realAttemptsByStudent.has(m.studentId) || realSubmissionsByStudent.has(m.studentId);
    if (raw.isDemoPart7 || raw.isDemo || (!hasRealActivity && (m.xp > 0 || m.streakDays > 0 || (m.badges || []).length > 0))) {
      findings.push({
        id: `studentMastery_${d.id}`,
        collectionName: 'studentMastery',
        docId: d.id,
        category: raw.isDemoPart7 || raw.isDemo ? 'demo_or_sample_record' : 'unbacked_progress_or_grade',
        title: `Mastery / XP (${m.xp} XP, ${m.streakDays}d streak) — ${m.studentName}`,
        studentName: m.studentName,
        studentId: m.studentId,
        createdAt: m.updatedAt || 'Unknown',
        createdBy: m.studentId,
        reason:
          raw.isDemoPart7 || raw.isDemo
            ? 'Flagged as demo mastery profile'
            : 'XP, streak, or badges exist with 0 real quiz attempts or submissions',
        rawPayload: raw,
      });
    }
  }

  for (const d of unitProgressSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const up = d.data() as UnitProgress;
    if (raw.isDemo || (up.done === 0 && up.completionPct > 0)) {
      findings.push({
        id: `unitProgress_${d.id}`,
        collectionName: 'unitProgress',
        docId: d.id,
        category: 'unbacked_progress_or_grade',
        title: `Unit Progress ${up.levelId} U${up.unit} (${up.completionPct}%) — ${up.studentName}`,
        studentName: up.studentName,
        studentId: up.studentId,
        createdAt: up.updatedAt || 'Unknown',
        createdBy: up.studentId,
        reason: 'Unbacked unit progress with 0 completed exercises',
        rawPayload: raw,
      });
    }
  }

  for (const d of gradesSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const g = d.data() as Grade;
    if (raw.isDemo) {
      findings.push({
        id: `grades_${d.id}`,
        collectionName: 'grades',
        docId: d.id,
        category: 'demo_or_sample_record',
        title: `Demo Grade: ${g.title || g.assessmentType} (${g.studentName})`,
        studentName: g.studentName,
        studentId: g.studentId,
        createdAt: g.updatedAt || 'Unknown',
        createdBy: String(raw.gradedBy || raw.gradedByUid || 'System'),
        reason: 'Flagged as demo grade',
        rawPayload: raw,
      });
    }
  }

  // 3. Check invoices for non-existent classes or unenrolled students
  for (const d of invoicesSnap.docs) {
    const inv = d.data() as Invoice;
    const invClassId = inv.classId || '';
    const clsExists = Boolean(invClassId && classesById.has(invClassId));
    const stuClasses = enrolledClassIdsByStudent.get(inv.studentId);
    if (!clsExists || !stuClasses || !stuClasses.has(invClassId)) {
      findings.push({
        id: `invoices_${d.id}`,
        collectionName: 'invoices',
        docId: d.id,
        category: 'unbacked_invoice_or_payment',
        title: `Invoice ${inv.invoiceNumber} (${inv.totalMmk.toLocaleString()} MMK) — ${inv.studentName}`,
        studentName: inv.studentName,
        studentId: inv.studentId,
        className: inv.className,
        createdAt: inv.createdAt || 'Unknown',
        createdBy: inv.createdBy || 'System',
        reason: !clsExists
          ? `Class ${inv.className || inv.classId} no longer exists`
          : `Student ${inv.studentName} is not enrolled in ${inv.className}`,
        rawPayload: d.data() as Record<string, unknown>,
      });
    }
  }

  // 4. Check users for seeded demo accounts in real database
  for (const d of usersSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const u = d.data() as UserProfile;
    if (raw.isDemo || u.email.endsWith('@demo.heinfinity.org') || u.uid.startsWith('demo_')) {
      findings.push({
        id: `users_${d.id}`,
        collectionName: 'users',
        docId: d.id,
        category: 'demo_or_sample_record',
        title: `Demo User Account: ${u.displayName} (${u.email})`,
        studentName: u.displayName,
        studentId: u.uid,
        createdAt: u.createdAt || 'Unknown',
        createdBy: 'Demo Seeder',
        reason: 'Demo/sample user account inside real database',
        rawPayload: raw,
      });
    }
  }

  return findings;
}

export async function removeDataHealthFindings(
  findings: DataHealthFinding[],
  actor: { uid: string; email: string; role: string }
): Promise<number> {
  if (findings.length === 0) return 0;
  let removed = 0;
  for (const f of findings) {
    await moveToTrash({
      collectionName: f.collectionName,
      docId: f.docId,
      label: `[Data Health Check] ${f.title}`,
      payload: f.rawPayload,
      actor,
      reason: f.reason,
    });
    removed++;
  }
  await writeAuditLog(
    actor,
    'DATA_HEALTH_CLEANUP',
    'system',
    'data_health_check',
    `${findings.length} finding(s)`,
    `Moved ${removed} invalid/future/demo record(s) to Trash (30-day restore)`
  );
  return removed;
}

// ==========================================
// Part 8 & 9: Interactive "How to Use" Guides & Live Student Activity Monitor
// ==========================================

export async function saveUserGuideProgress(
  uid: string,
  guideProgress: UserGuideProgress
): Promise<void> {
  if (!uid) return;
  const now = new Date().toISOString();
  const cleanProgress = stripUndefinedDeep({
    ...guideProgress,
    completedStepIds: (guideProgress.completedStepIds || []).slice(0, 20),
    updatedAt: now,
  });
  try {
    await updateDoc(doc(db, 'users', uid), {
      guideProgress: cleanProgress,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveStudentPrivacyNoticeAccepted(uid: string): Promise<void> {
  if (!uid) return;
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', uid), {
      privacyNoticeAccepted: true,
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveTeacherAlertSettings(
  uid: string,
  settings: TeacherAlertSettings
): Promise<void> {
  if (!uid) return;
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', uid), {
      teacherAlertSettings: {
        inactive7d: Boolean(settings.inactive7d),
        lowScore60: Boolean(settings.lowScore60),
        missed2Classes: Boolean(settings.missed2Classes),
        newMarking: Boolean(settings.newMarking),
      },
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveStudentPrivateTeacherNote(
  studentId: string,
  privateNotes: string
): Promise<void> {
  if (!studentId) return;
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', studentId), {
      privateNotes: (privateNotes || '').slice(0, 2000),
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${studentId}`);
  }
}

export async function getGuidesSettings(): Promise<GuidesSettingsDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'guides'));
    if (!snap.exists()) return null;
    return snap.data() as GuidesSettingsDoc;
  } catch {
    return null;
  }
}

export async function saveGuidesSettings(
  docData: GuidesSettingsDoc,
  actor?: { uid: string; email: string; role: string }
): Promise<void> {
  const now = new Date().toISOString();
  const payload = stripUndefinedDeep({
    roleGuides: docData.roleGuides,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'settings', 'guides'), payload);
    if (actor) {
      await writeAuditLog(
        actor,
        'GUIDES_SETTINGS_UPDATED',
        'settings',
        'guides',
        'How to use guides',
        'Updated role walkthrough steps'
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/guides');
  }
}

export async function updateStudentPresence(input: {
  studentId: string;
  studentName: string;
  status: StudentPresenceStatus;
  currentPage: string;
  currentActivity: string;
  currentSetId?: string;
  currentSetTitle?: string;
  currentLessonCode?: string;
  currentQuestionIndex?: number;
  currentTotalQuestions?: number;
  currentScoreSoFar?: number;
  classId?: string;
  className?: string;
  levelId?: string;
  teacherIds: string[];
  country?: string;
  timeZone?: string;
}): Promise<void> {
  if (!input.studentId) return;
  const cleanUid = sanitizeId(input.studentId);
  const now = new Date().toISOString();
  const base = stripUndefinedDeep({
    studentId: cleanUid,
    studentName: (input.studentName || 'Student').trim().slice(0, 120),
    status: input.status,
    currentPage: (input.currentPage || 'Home').trim().slice(0, 120),
    currentActivity: (input.currentActivity || 'Viewing Student Portal').trim().slice(0, 240),
    currentSetId: input.currentSetId ? input.currentSetId.slice(0, 128) : undefined,
    currentSetTitle: input.currentSetTitle ? input.currentSetTitle.slice(0, 180) : undefined,
    currentLessonCode: input.currentLessonCode ? input.currentLessonCode.slice(0, 64) : undefined,
    currentQuestionIndex:
      typeof input.currentQuestionIndex === 'number' ? input.currentQuestionIndex : undefined,
    currentTotalQuestions:
      typeof input.currentTotalQuestions === 'number' ? input.currentTotalQuestions : undefined,
    currentScoreSoFar:
      typeof input.currentScoreSoFar === 'number' ? input.currentScoreSoFar : undefined,
    classId: input.classId ? input.classId.slice(0, 128) : undefined,
    className: input.className ? input.className.slice(0, 140) : undefined,
    levelId: input.levelId ? input.levelId.slice(0, 64) : undefined,
    teacherIds: Array.from(new Set((input.teacherIds || []).filter(Boolean))).slice(0, 10),
    country: input.country ? input.country.slice(0, 12) : undefined,
    timeZone: input.timeZone ? input.timeZone.slice(0, 64) : undefined,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'presence', cleanUid), {
      ...base,
      lastActiveAt: serverTimestamp(),
    });
    recordSessionWriteUnits(estimatePayloadWriteUnits(base), 'presence:heartbeat');
  } catch {
    // Non-blocking background presence heartbeat
  }
}

export async function logStudentActivityEvent(input: {
  studentId: string;
  studentName: string;
  classId?: string;
  className?: string;
  levelId?: string;
  teacherIds: string[];
  type: StudentActivityEventType;
  lessonCode?: string;
  setId?: string;
  setTitle?: string;
  details: string;
  scorePct?: number;
  isCorrect?: boolean;
  timeTakenSec?: number;
  questionIndex?: number;
  totalQuestions?: number;
}): Promise<void> {
  if (!input.studentId) return;
  const cleanId = makeId('act');
  const now = new Date().toISOString();
  const base = stripUndefinedDeep({
    id: cleanId,
    studentId: sanitizeId(input.studentId),
    studentName: (input.studentName || 'Student').trim().slice(0, 120),
    classId: input.classId ? input.classId.slice(0, 128) : undefined,
    className: input.className ? input.className.slice(0, 140) : undefined,
    levelId: input.levelId ? input.levelId.slice(0, 64) : undefined,
    teacherIds: Array.from(new Set((input.teacherIds || []).filter(Boolean))).slice(0, 10),
    type: input.type,
    lessonCode: input.lessonCode ? input.lessonCode.slice(0, 64) : undefined,
    setId: input.setId ? input.setId.slice(0, 128) : undefined,
    setTitle: input.setTitle ? input.setTitle.slice(0, 180) : undefined,
    details: (input.details || input.type).trim().slice(0, 400),
    scorePct: typeof input.scorePct === 'number' ? Math.round(input.scorePct) : undefined,
    isCorrect: typeof input.isCorrect === 'boolean' ? input.isCorrect : undefined,
    timeTakenSec: typeof input.timeTakenSec === 'number' ? Math.max(0, Math.round(input.timeTakenSec)) : undefined,
    questionIndex: typeof input.questionIndex === 'number' ? input.questionIndex : undefined,
    totalQuestions: typeof input.totalQuestions === 'number' ? input.totalQuestions : undefined,
    createdAtIso: now,
  });
  try {
    await setDoc(doc(db, 'activityEvents', cleanId), {
      ...base,
      createdAt: serverTimestamp(),
    });
    recordSessionWriteUnits(estimatePayloadWriteUnits(base), `activityEvents:${input.type}`);
  } catch {
    // Non-blocking background activity logger
  }
}

export async function cleanupExpiredActivityEvents(
  retentionDays = 180,
  actor?: { uid: string; email: string; role: string }
): Promise<number> {
  const days = Math.max(7, Math.min(730, Number(retentionDays) || 180));
  const cutoffMs = Date.now() - days * 86400000;
  try {
    const snap = await getDocs(collection(db, 'activityEvents'));
    const expiredDocs = snap.docs.filter((d) => {
      const data = d.data() as StudentActivityEvent;
      const iso = data.createdAtIso;
      if (iso) {
        const ms = Date.parse(iso);
        if (!Number.isNaN(ms) && ms < cutoffMs) return true;
      }
      const ts = data.createdAt as { toMillis?: () => number } | undefined;
      if (ts && typeof ts.toMillis === 'function') {
        return ts.toMillis() < cutoffMs;
      }
      return false;
    });
    if (expiredDocs.length === 0) return 0;
    let deleted = 0;
    for (let i = 0; i < expiredDocs.length; i += 400) {
      const chunk = expiredDocs.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const docSnap of chunk) {
        batch.delete(docSnap.ref);
        deleted++;
      }
      await batch.commit();
    }
    if (actor && deleted > 0) {
      await writeAuditLog(
        actor,
        'ACTIVITY_EVENTS_RETENTION_CLEANUP',
        'activityEvents',
        'retention_cleanup',
        `${days} days`,
        `Automatically deleted ${deleted} activity event(s) older than ${days} days`
      );
    }
    return deleted;
  } catch {
    return 0;
  }
}

// ==========================================
// PART B & B7: Class Lessons, Staff-Only Teacher Notes & Curriculum Auto-Repair
// ==========================================

export async function saveLessonTeacherNotes(params: {
  id: string;
  lessonId: string;
  classId?: string;
  lessonCode?: string;
  notes: string;
  teacherIds: string[];
  actor: { uid: string; email: string; role: string };
}): Promise<LessonTeacherNoteDoc> {
  const cleanId = sanitizeId(params.id);
  const now = new Date().toISOString();
  const payload: LessonTeacherNoteDoc = stripUndefinedDeep({
    id: cleanId,
    targetType: params.classId ? 'class' : 'master',
    lessonId: sanitizeId(params.lessonId),
    ...(params.classId ? { classId: sanitizeId(params.classId) } : {}),
    ...(params.lessonCode ? { lessonCode: params.lessonCode.slice(0, 64) } : {}),
    notes: (params.notes || '').slice(0, 15000),
    notesText: (params.notes || '').slice(0, 15000),
    teacherIds: Array.from(new Set([...(params.teacherIds || []), params.actor.uid])).slice(0, 10),
    updatedBy: params.actor.uid,
    updatedByUid: params.actor.uid,
    updatedByName: (params.actor.role === 'owner' ? 'Teacher Hein' : params.actor.email).slice(0, 120),
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'lessonTeacherNotes', cleanId), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lessonTeacherNotes/${cleanId}`);
  }
}

export async function getLessonTeacherNotes(noteDocId: string): Promise<LessonTeacherNoteDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'lessonTeacherNotes', sanitizeId(noteDocId)));
    if (!snap.exists()) return null;
    const data = snap.data() as LessonTeacherNoteDoc;
    return {
      ...data,
      notesText: data.notesText || data.notes || '',
      notes: data.notes || data.notesText || '',
    };
  } catch {
    return null;
  }
}

export async function saveClassLesson(params: {
  classLesson: Omit<ClassLessonDoc, 'createdAt' | 'updatedAt'> & { createdAt?: string };
  cohort: ClassCohort;
  teacherNotesText?: string;
  recordVersion?: boolean;
  notifyStudents?: boolean;
  actor: { uid: string; email: string; role: string };
}): Promise<ClassLessonDoc> {
  const { classLesson, cohort, teacherNotesText, recordVersion = true, notifyStudents = true, actor } = params;
  const cleanId = sanitizeId(
    classLesson.id || `cl_${cohort.id}_${classLesson.lessonCode || classLesson.masterLessonId}`
  );
  const now = new Date().toISOString();

  // Strip teacher_note blocks from classLessons document so students can never read them (B8)
  const studentSafeBlocks = (classLesson.blocks || [])
    .filter((b) => b.type !== 'teacher_note')
    .slice(0, 60)
    .map((b, idx) => ({
      ...b,
      visibilityWindow: b.visibilityWindow || 'always',
      order: idx + 1,
    }));

  const teacherNoteBlocksText = (classLesson.blocks || [])
    .filter((b) => b.type === 'teacher_note')
    .map((b) => `${b.title ? `${b.title}: ` : ''}${b.text || b.body || ''}`.trim())
    .filter(Boolean)
    .join('\n\n');

  const combinedTeacherNotes = [teacherNotesText || '', teacherNoteBlocksText]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n');

  const teacherIds = Array.from(
    new Set(
      [cohort.teacherUid, ...(cohort.coTeacherUids || []), ...(cohort.teacherIds || []), actor.uid].filter(
        (id): id is string => Boolean(id)
      )
    )
  ).slice(0, 10);

  const resolvedLessonMode =
    classLesson.lessonMode ||
    cohort.classLessonMode ||
    cohort.lessonMode ||
    (classLesson.isCustomised ? 'customised_per_class' : 'master_auto_sync');

  const payload: ClassLessonDoc = stripUndefinedDeep({
    ...classLesson,
    id: cleanId,
    classId: sanitizeId(cohort.id),
    className: (cohort.name || classLesson.className || '').slice(0, 140),
    masterLessonId: sanitizeId(classLesson.masterLessonId || classLesson.lessonCode || cleanId),
    lessonCode: (classLesson.lessonCode || classLesson.masterLessonId || '').slice(0, 64),
    levelId: sanitizeId(classLesson.levelId || cohort.levelId || 'B1'),
    unitNumber: Math.max(1, Math.min(50, Number(classLesson.unitNumber) || 1)),
    title: (classLesson.title || 'Class Lesson').trim().slice(0, 180),
    summary: (classLesson.summary || '').slice(0, 600),
    skill: classLesson.skill || 'Mixed',
    lessonMode: resolvedLessonMode,
    isCustomised: Boolean(classLesson.isCustomised),
    lastSyncedMasterAt: classLesson.lastSyncedMasterAt || now,
    lastSyncedMasterUpdatedAt: classLesson.lastSyncedMasterUpdatedAt || now,
    blocks: studentSafeBlocks,
    teacherIds,
    studentIds: Array.from(new Set([...(cohort.studentIds || []), ...(classLesson.studentIds || [])])).slice(0, 80),
    guardianIds: Array.from(new Set([...(cohort.guardianIds || []), ...(classLesson.guardianIds || [])])).slice(0, 80),
    updatedByUid: actor.uid,
    updatedByName: (actor.role === 'owner' ? 'Teacher Hein' : actor.email).slice(0, 120),
    createdAt: classLesson.createdAt || now,
    updatedAt: now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'classLessons', cleanId), payload);

  const noteDocId = sanitizeId(`tn_class_${cohort.id}_${payload.lessonCode || payload.masterLessonId}`);
  if (teacherNotesText !== undefined || teacherNoteBlocksText) {
    batch.set(
      doc(db, 'lessonTeacherNotes', noteDocId),
      stripUndefinedDeep({
        id: noteDocId,
        targetType: 'class',
        lessonId: payload.masterLessonId || cleanId,
        classId: cohort.id,
        lessonCode: payload.lessonCode,
        notesText: combinedTeacherNotes.slice(0, 15000),
        notes: combinedTeacherNotes.slice(0, 15000),
        teacherIds,
        updatedByUid: actor.uid,
        updatedBy: actor.uid,
        updatedByName: payload.updatedByName,
        updatedAt: now,
      })
    );
  }

  if (recordVersion) {
    const verId = makeId('ver');
    batch.set(doc(db, 'versionHistory', verId), {
      id: verId,
      entityType: 'lesson',
      entityId: cleanId,
      entityLabel: `${cohort.name} · ${payload.lessonCode} ${payload.title}`.slice(0, 180),
      snapshotJson: JSON.stringify(payload).slice(0, 79000),
      changedBy: actor.uid,
      changedByEmail: actor.email,
      reason: payload.isCustomised ? 'Class lesson customised save' : 'Class lesson synced from master',
      createdAt: now,
    });
  }

  const shouldNotify =
    notifyStudents &&
    cohort.notifyStudentsOnLessonUpdate !== false &&
    Array.isArray(cohort.studentIds) &&
    cohort.studentIds.length > 0;

  if (shouldNotify) {
    const shortCode = (payload.lessonCode || '').split('-').pop() || payload.lessonCode || '';
    for (const studentUid of cohort.studentIds.slice(0, 50)) {
      const notifId = makeId('ntf');
      const notifPayload: AppNotification = {
        id: notifId,
        recipientUid: studentUid,
        type: 'announcement',
        title: `New materials for ${shortCode} · ${payload.title}`,
        body: `${cohort.name}: Lesson materials and activities were updated just now.`,
        linkTab: 'lessons',
        read: false,
        createdAt: now,
      };
      batch.set(doc(db, 'notifications', notifId), notifPayload);
    }
  }

  try {
    await batch.commit();
    const extraNotifs = shouldNotify ? Math.min(50, cohort.studentIds.length) : 0;
    const writeUnits =
      estimatePayloadWriteUnits(payload) +
      (recordVersion ? estimatePayloadWriteUnits(payload) : 0) +
      extraNotifs +
      (teacherNotesText !== undefined || teacherNoteBlocksText ? 2 : 0);
    recordSessionWriteUnits(writeUnits, 'classLessons:save');
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `classLessons/${cleanId}`);
  }
}

export async function resetClassLessonToMaster(params: {
  classLessonId: string;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  const cleanId = sanitizeId(params.classLessonId);
  try {
    await deleteDoc(doc(db, 'classLessons', cleanId));
    await writeAuditLog(
      params.actor,
      'CLASS_LESSON_RESET_TO_MASTER',
      'classLessons',
      cleanId,
      'Customised copy',
      'Reset class lesson to live master'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `classLessons/${cleanId}`);
  }
}

export async function toggleStudentLessonCompleted(
  studentUidOrParams:
    | string
    | {
        studentUid: string;
        lessonKey: string;
        completed: boolean;
        currentCompletedIds?: string[];
      },
  lessonKeyArg?: string,
  completedArg?: boolean,
  currentCompletedIdsArg?: string[]
): Promise<string[]> {
  const studentUid =
    typeof studentUidOrParams === 'string' ? studentUidOrParams : studentUidOrParams.studentUid;
  const lessonKey =
    typeof studentUidOrParams === 'string' ? lessonKeyArg || '' : studentUidOrParams.lessonKey;
  const completed =
    typeof studentUidOrParams === 'string' ? Boolean(completedArg) : studentUidOrParams.completed;
  const currentCompletedIds =
    typeof studentUidOrParams === 'string'
      ? currentCompletedIdsArg || []
      : studentUidOrParams.currentCompletedIds || [];
  const cleanKey = lessonKey.trim().slice(0, 128);
  const nextSet = new Set(currentCompletedIds.filter(Boolean));
  if (completed) {
    nextSet.add(cleanKey);
  } else {
    nextSet.delete(cleanKey);
  }
  const nextList = Array.from(nextSet).slice(0, 500);
  try {
    await updateDoc(doc(db, 'users', studentUid), {
      completedLessonIds: nextList,
      updatedAt: new Date().toISOString(),
    });
    return nextList;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${studentUid}`);
  }
}

/**
 * PART B7: Checks ALL lessons (contentTree + lessonItems), quizzes, questionBank, and units:
 * - Ensures all 6 canonical CEFR levels (A1, A2, B1, B1P, B2, C1) exist in /levels
 * - Ensures L1=A1, L2=A2, L3=B1, L4=B1+, L5=B2, L6=C1 (e.g. L1-A1-U01-1A -> Level A1, Unit 1)
 * - Fixes doubled unit titles ("Unit 1: Unit 01 · Communicating" -> "Unit 1 · Communicating")
 * Returns exact counts of records checked and fixed.
 */
export async function auditAndRepairCurriculumMismatches(
  actor?: { uid: string; email: string; role: string }
): Promise<{
  checkedCount: number;
  fixedCount: number;
  fixedLevelsCount: number;
  fixedLessonsCount: number;
  fixedQuizzesCount: number;
  fixedQuestionsCount: number;
  fixedUnitsCount: number;
  sampleFixes: string[];
}> {
  const now = new Date().toISOString();
  const operations: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [];
  const sampleFixes: string[] = [];
  let checkedCount = 0;
  let fixedLevelsCount = 0;
  let fixedLessonsCount = 0;
  let fixedQuizzesCount = 0;
  let fixedQuestionsCount = 0;
  let fixedUnitsCount = 0;

  // 1. Ensure all 6 canonical levels exist in /levels
  const levelsSnap = await getDocs(collection(db, 'levels'));
  const existingLevelIds = new Set(levelsSnap.docs.map((d) => d.id.toUpperCase()));
  for (const canonical of CANONICAL_CEFR_LEVELS) {
    checkedCount++;
    if (!existingLevelIds.has(canonical.id.toUpperCase())) {
      operations.push({
        ref: doc(db, 'levels', canonical.id),
        data: { ...canonical, createdAt: now },
      });
      fixedLevelsCount++;
      sampleFixes.push(`Added missing CEFR Level ${canonical.id} (${canonical.code})`);
    }
  }

  // 2. Check & repair /contentTree
  const contentSnap = await getDocs(collection(db, 'contentTree'));
  for (const d of contentSnap.docs) {
    checkedCount++;
    const raw = d.data() as ContentLessonDoc;
    const { item: record, changed: fixed, fixSummary } = normalizeLessonRecord({
      ...raw,
      id: raw.id || d.id,
    });
    if (fixed) {
      operations.push({
        ref: doc(db, 'contentTree', d.id),
        data: stripUndefinedDeep({ ...record, updatedAt: now }),
      });
      fixedLessonsCount++;
      if (sampleFixes.length < 15) {
        sampleFixes.push(fixSummary || `Lesson ${raw.lessonCode || d.id} normalized`);
      }
    }
  }

  // 3. Check & repair /lessonItems
  const lessonItemsSnap = await getDocs(collection(db, 'lessonItems'));
  for (const d of lessonItemsSnap.docs) {
    checkedCount++;
    const raw = d.data() as LessonItem;
    const { item: record, changed: fixed, fixSummary } = normalizeLessonRecord({
      ...raw,
      id: raw.id || d.id,
    });
    if (fixed) {
      operations.push({
        ref: doc(db, 'lessonItems', d.id),
        data: stripUndefinedDeep({ ...record, updatedAt: now }),
      });
      fixedLessonsCount++;
      if (sampleFixes.length < 15) {
        sampleFixes.push(fixSummary || `LessonItem ${raw.lessonCode || d.id} normalized`);
      }
    }
  }

  // 4. Check & repair /quizzes
  const quizzesSnap = await getDocs(collection(db, 'quizzes'));
  for (const d of quizzesSnap.docs) {
    checkedCount++;
    const raw = d.data() as Quiz;
    const parsed = parseCanonicalLessonCode(raw.lessonCode || raw.id || d.id);
    if (parsed) {
      const wrongLevel = (raw.levelId || '').toUpperCase() !== parsed.levelId.toUpperCase();
      const wrongUnit = Number(raw.unitNumber) !== parsed.unitNumber;
      if (wrongLevel || wrongUnit) {
        operations.push({
          ref: doc(db, 'quizzes', d.id),
          data: stripUndefinedDeep({
            ...raw,
            levelId: parsed.levelId,
            unitNumber: parsed.unitNumber,
            updatedAt: now,
          }),
        });
        fixedQuizzesCount++;
        if (sampleFixes.length < 15) {
          sampleFixes.push(
            `Quiz ${raw.id || d.id}: levelId ${raw.levelId}->${parsed.levelId}, unit ${raw.unitNumber}->${parsed.unitNumber}`
          );
        }
      }
    }
  }

  // 5. Check & repair /questionBank
  const qbSnap = await getDocs(collection(db, 'questionBank'));
  for (const d of qbSnap.docs) {
    checkedCount++;
    const raw = d.data() as QuestionBankItem;
    const parsed = parseCanonicalLessonCode(raw.lessonCode || raw.id || d.id);
    if (parsed) {
      const wrongLevel = (raw.levelId || '').toUpperCase() !== parsed.levelId.toUpperCase();
      const wrongUnit = Number(raw.unitNumber) !== parsed.unitNumber;
      if (wrongLevel || wrongUnit) {
        operations.push({
          ref: doc(db, 'questionBank', d.id),
          data: stripUndefinedDeep({
            ...raw,
            levelId: parsed.levelId,
            unitNumber: parsed.unitNumber,
            updatedAt: now,
          }),
        });
        fixedQuestionsCount++;
      }
    }
  }

  // 6. Check & repair /units (fix doubled titles like "Unit 1: Unit 01 · Communicating" -> "Unit 1 · Communicating" and levelId mismatches)
  const unitsSnap = await getDocs(collection(db, 'units'));
  for (const d of unitsSnap.docs) {
    checkedCount++;
    const raw = d.data() as Unit;
    const cleanedTitle = cleanUnitTitle(raw.unitNumber, raw.title);
    const idMatch = d.id.toUpperCase().match(/^UNIT_(A1|A2|B1P|B1|B2|C1)_U(\d{1,2})$/);
    const expectedLevelId = idMatch ? idMatch[1] : raw.levelId;
    const expectedNumber = idMatch ? parseInt(idMatch[2], 10) : raw.unitNumber;
    if (
      cleanedTitle !== raw.title ||
      (expectedLevelId && raw.levelId !== expectedLevelId) ||
      (expectedNumber && raw.unitNumber !== expectedNumber)
    ) {
      operations.push({
        ref: doc(db, 'units', d.id),
        data: stripUndefinedDeep({
          ...raw,
          title: cleanedTitle,
          levelId: expectedLevelId || raw.levelId,
          unitNumber: expectedNumber || raw.unitNumber,
        }),
      });
      fixedUnitsCount++;
      if (sampleFixes.length < 15) {
        sampleFixes.push(`Unit ${d.id}: "${raw.title}" -> "${cleanedTitle}"`);
      }
    }
  }

  // Commit in safe batches of 400
  for (let i = 0; i < operations.length; i += 400) {
    const chunk = operations.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(op.ref, op.data);
    }
    await batch.commit();
  }

  const fixedCount =
    fixedLevelsCount + fixedLessonsCount + fixedQuizzesCount + fixedQuestionsCount + fixedUnitsCount;

  if (actor && fixedCount > 0) {
    await writeAuditLog(
      actor,
      'CURRICULUM_MISMATCH_REPAIR',
      'contentTree',
      'batch_audit',
      `Checked ${checkedCount} items`,
      `Fixed ${fixedCount} items (Levels: ${fixedLevelsCount}, Lessons: ${fixedLessonsCount}, Quizzes: ${fixedQuizzesCount}, Questions: ${fixedQuestionsCount}, Units: ${fixedUnitsCount})`
    );
  }

  return {
    checkedCount,
    fixedCount,
    fixedLevelsCount,
    fixedLessonsCount,
    fixedQuizzesCount,
    fixedQuestionsCount,
    fixedUnitsCount,
    sampleFixes,
  };
}

// =============================================================================
// HOMEWORK ASSIGNMENTS (Dedicated Homework-only collection /homework)
// =============================================================================

export async function saveHomeworkAssignment(params: {
  homework: Omit<HomeworkAssignment, 'id' | 'createdAt' | 'updatedAt' | 'visibleFrom'> & {
    id?: string;
    createdAt?: string;
  };
  cohort: ClassCohort;
  notifyStudents?: boolean;
  actor: { uid: string; email: string; role: string; displayName?: string };
}): Promise<HomeworkAssignment> {
  const { homework, cohort, notifyStudents = true, actor } = params;
  const id = sanitizeId(homework.id || `hw_${cohort.id}_${Date.now()}`);
  const now = new Date().toISOString();
  const visibleFromTs = homework.visibleFromIso
    ? parseReleaseDateToTimestamp(homework.visibleFromIso)
    : null;

  const cleanAssigned = Array.isArray(homework.assignedStudentIds)
    ? homework.assignedStudentIds.filter(Boolean).map((s) => sanitizeId(s)).slice(0, 80)
    : [];

  // Merge cohort.studentIds with active enrollments for this class so no enrolled student is ever missed
  const studentIdSet = new Set<string>(
    (cohort.studentIds || []).filter(Boolean).map((s) => sanitizeId(s))
  );
  const guardianIdSet = new Set<string>(
    (cohort.guardianIds || []).filter(Boolean).map((g) => sanitizeId(g))
  );
  cleanAssigned.forEach((s) => studentIdSet.add(s));

  try {
    const enrSnap = await getDocs(
      query(collection(db, 'enrollments'), where('classId', '==', sanitizeId(cohort.id)))
    );
    enrSnap.docs.forEach((d) => {
      const e = d.data() as Enrollment;
      if (e.status !== 'Dropped' && e.studentId) {
        studentIdSet.add(sanitizeId(e.studentId));
        if (e.guardianUid) guardianIdSet.add(sanitizeId(e.guardianUid));
      }
    });
    // Also check latest class doc in Firestore in case cohort prop in memory was slightly stale
    const clsSnap = await getDoc(doc(db, 'classes', sanitizeId(cohort.id)));
    if (clsSnap.exists()) {
      const clsData = clsSnap.data() as ClassCohort;
      (clsData.studentIds || []).filter(Boolean).forEach((s) => studentIdSet.add(sanitizeId(s)));
      (clsData.guardianIds || []).filter(Boolean).forEach((g) => guardianIdSet.add(sanitizeId(g)));
      // Backfill class doc if enrollment had extra studentIds not yet in classes.studentIds
      if (studentIdSet.size > (clsData.studentIds || []).length) {
        await updateDoc(doc(db, 'classes', sanitizeId(cohort.id)), {
          studentIds: Array.from(studentIdSet).slice(0, 80),
          guardianIds: Array.from(guardianIdSet).slice(0, 80),
        }).catch(() => undefined);
      }
    }
  } catch {
    // Non-fatal fallback to cohort.studentIds
  }

  const allClassStudentIds = Array.from(studentIdSet).slice(0, 80);
  const allClassGuardianIds = Array.from(guardianIdSet).slice(0, 80);
  const targetStudentIds = cleanAssigned.length > 0 ? cleanAssigned : allClassStudentIds;

  const payload: HomeworkAssignment = {
    id,
    classId: sanitizeId(cohort.id),
    className: cohort.name.slice(0, 140),
    levelId: sanitizeId(cohort.levelId),
    ...(homework.sessionId ? { sessionId: sanitizeId(homework.sessionId) } : {}),
    ...(homework.sessionLabel ? { sessionLabel: homework.sessionLabel.slice(0, 140) } : {}),
    ...(homework.lessonCode ? { lessonCode: homework.lessonCode.slice(0, 64) } : {}),
    ...(homework.lessonTitle ? { lessonTitle: homework.lessonTitle.slice(0, 180) } : {}),
    title: homework.title.trim().slice(0, 180),
    instructions: homework.instructions.trim().slice(0, 6000),
    ...(homework.wordLimitHint?.trim() ? { wordLimitHint: homework.wordLimitHint.trim().slice(0, 120) } : {}),
    ...(homework.exampleText?.trim() ? { exampleText: homework.exampleText.trim().slice(0, 2000) } : {}),
    taskType: homework.taskType,
    submissionTypes: (
      homework.submissionTypes?.length ? homework.submissionTypes : (['text'] as HomeworkSubmissionMethod[])
    ).slice(0, 5),
    attachments: (homework.attachments || []).slice(0, 15).map((a) => ({
      id: sanitizeId(a.id || makeId('att')),
      title: (a.title || 'Material').trim().slice(0, 140),
      kind: a.kind || 'link',
      url: (a.url || '').trim().slice(0, 1500),
    })),
    ...(homework.linkedQuizId ? { linkedQuizId: sanitizeId(homework.linkedQuizId) } : {}),
    ...(homework.linkedQuizTitle ? { linkedQuizTitle: homework.linkedQuizTitle.slice(0, 180) } : {}),
    dueAt: homework.dueAt.trim().slice(0, 40),
    ...(homework.dueTimeZone ? { dueTimeZone: homework.dueTimeZone.slice(0, 64) } : {}),
    visibleFrom: visibleFromTs,
    ...(homework.visibleFromIso ? { visibleFromIso: homework.visibleFromIso.slice(0, 40) } : {}),
    allowResubmit: Boolean(homework.allowResubmit),
    maxScore: Math.max(1, Math.min(500, Number(homework.maxScore) || 20)),
    ...(homework.rubricType ? { rubricType: homework.rubricType } : {}),
    ...(homework.rubricId ? { rubricId: sanitizeId(homework.rubricId) } : {}),
    status: homework.status === 'published' ? 'published' : 'draft',
    teacherIds: Array.from(new Set([...(cohort.teacherIds || []), actor.uid])).slice(0, 10),
    studentIds: homework.status === 'published' ? targetStudentIds : [],
    guardianIds:
      homework.status === 'published' && cleanAssigned.length === 0 ? allClassGuardianIds : [],
    assignedStudentIds: cleanAssigned,
    createdBy: sanitizeId(homework.createdBy || actor.uid),
    createdByName: (homework.createdByName || actor.displayName || actor.email || 'Teacher').slice(0, 120),
    createdAt: homework.createdAt || now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'homework', id), stripUndefinedDeep(payload));

    if (notifyStudents && payload.status === 'published') {
      const recipients = targetStudentIds;
      if (recipients.length > 0) {
        const batch = writeBatch(db);
        for (const stuUid of recipients) {
          const notifId = makeId('notif');
          batch.set(doc(db, 'notifications', notifId), {
            id: notifId,
            recipientUid: sanitizeId(stuUid),
            type: 'announcement',
            title: `New homework: ${payload.title}`.slice(0, 180),
            body: `${cohort.name}${payload.lessonCode ? ` · ${payload.lessonCode}` : ''} — Open Homework to read "What to do" and submit before the deadline.`.slice(0, 800),
            linkPath: `/app/homework?homeworkId=${encodeURIComponent(id)}`,
            read: false,
            createdAt: now,
          });
        }
        await batch.commit().catch(() => undefined);
      }
    }

    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `homework/${id}`);
  }
}

export async function deleteHomeworkAssignment(homeworkId: string): Promise<void> {
  const cleanId = sanitizeId(homeworkId);
  try {
    await deleteDoc(doc(db, 'homework', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `homework/${cleanId}`);
  }
}

export async function sendHomeworkReminder(params: {
  homework: HomeworkAssignment;
  studentUid: string;
  studentName: string;
}): Promise<void> {
  const { homework, studentUid } = params;
  const cleanStuUid = sanitizeId(studentUid);
  const cleanHwId = sanitizeId(homework.id);

  // Self-heal homework.studentIds in Firestore so the reminded student is guaranteed to see the homework immediately
  if (cleanHwId && cleanStuUid && !(homework.studentIds || []).includes(cleanStuUid)) {
    const mergedStudentIds = Array.from(
      new Set([...(homework.studentIds || []), cleanStuUid])
    ).slice(0, 80);
    await updateDoc(doc(db, 'homework', cleanHwId), {
      studentIds: mergedStudentIds,
      updatedAt: new Date().toISOString(),
    }).catch(() => undefined);
  }

  await createNotification({
    recipientUid: cleanStuUid,
    type: 'announcement',
    title: `Homework reminder: ${homework.title}`.slice(0, 180),
    body: `Please complete and submit "${homework.title}" for ${homework.className} before the deadline.`.slice(0, 800),
    linkPath: `/app/homework?homeworkId=${encodeURIComponent(homework.id)}`,
  });
}

export async function uploadHomeworkFile(params: {
  scope: 'attachment' | 'submission' | 'feedback';
  classId: string;
  homeworkId: string;
  studentId?: string;
  file: File;
  visibleFromMs?: number | null;
  assignedStudentIds?: string[];
}): Promise<{ url: string; fileName: string; mimeType: string }> {
  // Never store new PDFs, slides, or videos in Firestore; ask for a Google Drive or YouTube link instead.
  const blockedKind = isBlockedFirestoreMediaFile(params.file);
  if (blockedKind) {
    throw new Error(getBlockedFirestoreFileMessage(blockedKind));
  }
  const mimeLower = (params.file.type || '').toLowerCase();
  const nameLower = (params.file.name || '').toLowerCase();
  const isAudio = mimeLower.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|webm)$/i.test(nameLower);
  const isImage = mimeLower.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(nameLower);
  if (isAudio && params.file.size > MAX_VOICE_RECORDING_BYTES) {
    throw new Error('Voice recordings must be under 2 MB. Please record a shorter clip or paste a Google Drive link.');
  }
  if (isImage && params.file.size > MAX_INLINE_IMAGE_BYTES) {
    throw new Error('Images must be under 1.5 MB. Please choose a smaller photo or paste a Google Drive link.');
  }
  if (!isAudio && !isImage) {
    throw new Error(
      'Please paste a Google Drive or YouTube link for documents and slides. Direct upload supports voice recordings (max 2 MB) and photos (max 1.5 MB).'
    );
  }

  const cleanClassId = sanitizeId(params.classId);
  const cleanHwId = sanitizeId(params.homeworkId);
  const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 90);
  const uniqueName = `${Date.now()}_${safeName}`;
  const path =
    params.scope === 'attachment'
      ? `homework/${cleanClassId}/${cleanHwId}/attachments/${uniqueName}`
      : params.scope === 'feedback'
        ? `homework/${cleanClassId}/${cleanHwId}/feedback/${sanitizeId(params.studentId || 'student')}/${uniqueName}`
        : `homework/${cleanClassId}/${cleanHwId}/submissions/${sanitizeId(params.studentId || 'student')}/${uniqueName}`;

  const customMetadata: Record<string, string> = {};
  if (params.scope === 'attachment') {
    if (typeof params.visibleFromMs === 'number' && Number.isFinite(params.visibleFromMs)) {
      customMetadata.visibleFrom = String(Math.floor(params.visibleFromMs));
    }
    if (params.assignedStudentIds && params.assignedStudentIds.length > 0) {
      customMetadata.assignedStudentIds = params.assignedStudentIds.join(',');
    }
  }

  try {
    const refObj = storageRef(storage, path);
    await uploadBytes(refObj, params.file, {
      contentType: params.file.type || 'application/octet-stream',
      ...(Object.keys(customMetadata).length > 0 ? { customMetadata } : {}),
    });
    const url = await getDownloadURL(refObj);
    return {
      url,
      fileName: params.file.name,
      mimeType: params.file.type || 'application/octet-stream',
    };
  } catch {
    const uploaded = await uploadFileToFirestoreChunks({
      file: params.file,
      classId: cleanClassId,
      lessonId: cleanHwId,
      scope: `homework_${params.scope}`,
    });
    return {
      url: uploaded.url,
      fileName: uploaded.fileName,
      mimeType: uploaded.fileMimeType,
    };
  }
}

const HGH_ONE_TIME_MIGRATION_KEY = 'heinfinity_one_time_hgh_migration_v2';

/**
 * Safe one-time migration (Requirement 5):
 * Ensures the pre-existing "hgh" homework in "Private class with Henary" has no future visibleFrom
 * and has all enrolled studentIds linked, without running on every page load or altering new scheduled homework.
 */
export async function runOneTimeHghHomeworkMigration(actor?: {
  uid: string;
  email: string;
  displayName?: string;
}): Promise<{
  alreadyMigrated: boolean;
  repairedCount: number;
  hghDocAfter?: Record<string, unknown> | null;
}> {
  try {
    if (typeof window !== 'undefined' && localStorage.getItem(HGH_ONE_TIME_MIGRATION_KEY) === 'done') {
      return { alreadyMigrated: true, repairedCount: 0 };
    }
  } catch {
    // ignore storage errors
  }

  const [hwSnap, clsSnap, enrSnap] = await Promise.all([
    getDocs(collection(db, 'homework')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'enrollments')),
  ]);

  const classMap = new Map<string, ClassCohort>();
  clsSnap.forEach((d) => classMap.set(d.id, d.data() as ClassCohort));

  const enrolledByClass = new Map<string, Set<string>>();
  clsSnap.forEach((d) => {
    const c = d.data() as ClassCohort;
    enrolledByClass.set(d.id, new Set(c.studentIds || []));
  });
  enrSnap.forEach((d) => {
    const e = d.data() as Enrollment;
    if (e.classId && e.studentId && (e.status === 'Active' || e.status === 'Pending payment')) {
      if (!enrolledByClass.has(e.classId)) enrolledByClass.set(e.classId, new Set());
      enrolledByClass.get(e.classId)!.add(e.studentId);
    }
  });

  let repairedCount = 0;
  let hghDocAfter: Record<string, unknown> | null = null;
  const nowIso = new Date().toISOString();

  for (const d of hwSnap.docs) {
    const hw = d.data() as HomeworkAssignment;
    const isHgh =
      hw.title?.trim().toLowerCase() === 'hgh' ||
      d.id.toLowerCase().includes('hgh') ||
      (hw.className || '').toLowerCase().includes('henary');
    if (!isHgh) continue;

    const cohort = classMap.get(hw.classId);
    const enrolledUids = Array.from(enrolledByClass.get(hw.classId) || cohort?.studentIds || []);
    const mergedStudentIds = Array.from(new Set([...(hw.studentIds || []), ...enrolledUids]));
    const hadFutureVisible = Boolean(hw.visibleFrom || hw.visibleFromIso);
    const missingStudents = mergedStudentIds.length !== (hw.studentIds || []).length;

    const cleaned: Record<string, unknown> = {
      ...hw,
      status: 'published',
      studentIds: mergedStudentIds,
      updatedAt: nowIso,
    };
    delete cleaned.visibleFrom;
    delete cleaned.visibleFromIso;

    if (hadFutureVisible || missingStudents || hw.status !== 'published') {
      await setDoc(doc(db, 'homework', d.id), stripUndefinedDeep(cleaned));
      repairedCount++;
    }
    hghDocAfter = {
      id: d.id,
      title: cleaned.title,
      classId: cleaned.classId,
      className: cleaned.className,
      status: cleaned.status,
      studentIds: cleaned.studentIds,
      visibleFrom: null,
      visibleFromIso: null,
    };
  }

  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(HGH_ONE_TIME_MIGRATION_KEY, 'done');
    }
  } catch {
    // ignore
  }

  if (repairedCount > 0 && actor) {
    await writeAuditLog(
      { uid: actor.uid, email: actor.email, role: 'owner' },
      'ONE_TIME_HGH_HOMEWORK_MIGRATION',
      'homework',
      'hgh',
      'Cleared future visibleFrom & synced studentIds',
      `Repaired ${repairedCount} pre-existing homework record(s) in Private class with Henary`
    ).catch(() => undefined);
  }

  return { alreadyMigrated: false, repairedCount, hghDocAfter };
}

// ==========================================
// Part 10: Owner-Editable Website Courses (/websiteCourses)
// ==========================================

let websiteCoursesSeedPromise: Promise<WebsiteCourse[]> | null = null;

export function sanitizeWebsiteCourse(raw: WebsiteCourse): WebsiteCourse {
  const nowIso = new Date().toISOString();
  const id = sanitizeId(raw.id || `wc_${Date.now()}`).slice(0, 128);
  const levelLabel: WebsiteCourseLevelLabel = WEBSITE_COURSE_LEVEL_LABELS.includes(raw.levelLabel)
    ? raw.levelLabel
    : 'B1';
  const format: WebsiteCourseFormat = WEBSITE_COURSE_FORMATS.includes(raw.format)
    ? raw.format
    : 'Group';
  const currency: WebsiteCourseCurrency = WEBSITE_COURSE_CURRENCIES.includes(raw.currency)
    ? raw.currency
    : 'MMK';
  const ctaTargetType: WebsiteCourseCtaTargetType = ['enroll_form', 'join_code', 'external_link'].includes(
    raw.ctaTargetType
  )
    ? raw.ctaTargetType
    : 'enroll_form';
  const status: WebsiteCourseStatus = raw.status === 'draft' ? 'draft' : 'published';
  const isFree = Boolean(raw.isFree) || format === 'Free community';
  const priceAmount = isFree
    ? 0
    : Math.max(0, Math.min(100000000, Math.round(Number(raw.priceAmount) || 0)));
  const durationWeeks = Math.max(1, Math.min(104, Math.round(Number(raw.durationWeeks) || 12)));
  const displayOrder = Math.max(0, Math.min(1000, Math.round(Number(raw.displayOrder) || 1)));
  const allowedDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const filteredDays = Array.isArray(raw.scheduleDays)
    ? raw.scheduleDays.filter((d) => allowedDays.includes(d)).slice(0, 7)
    : [];

  return {
    id,
    title: (raw.title || 'English Course').trim().slice(0, 160),
    titleMy: (raw.titleMy || '').trim().slice(0, 200),
    description: (raw.description || 'Live online English course with Heinfinity English.').trim().slice(0, 600),
    descriptionMy: (raw.descriptionMy || '').trim().slice(0, 800),
    levelLabel,
    format,
    durationWeeks,
    badgeText: (raw.badgeText || '').trim().slice(0, 60),
    badgeTextMy: (raw.badgeTextMy || '').trim().slice(0, 80),
    scheduleDays: filteredDays,
    startTimeMmt: (/^\d{2}:\d{2}$/.test((raw.startTimeMmt || '').trim())
      ? raw.startTimeMmt.trim()
      : '19:30'
    ).slice(0, 10),
    schoolTimeZone: (raw.schoolTimeZone || DEFAULT_SCHOOL_TIMEZONE).trim().slice(0, 64),
    flexibleSchedule: Boolean(raw.flexibleSchedule),
    priceAmount,
    currency,
    isFree,
    priceNote: (raw.priceNote || '').trim().slice(0, 80),
    priceNoteMy: (raw.priceNoteMy || '').trim().slice(0, 100),
    buttonText: ((raw.buttonText || '').trim() || 'Join this course').slice(0, 80),
    buttonTextMy: (raw.buttonTextMy || '').trim().slice(0, 100),
    ctaTargetType,
    ctaJoinCode: (raw.ctaJoinCode || '').trim().toUpperCase().slice(0, 32),
    ctaExternalUrl: (raw.ctaExternalUrl || '').trim().slice(0, 500),
    linkedClassId: (raw.linkedClassId || '').trim().slice(0, 128),
    visible: Boolean(raw.visible),
    status,
    displayOrder,
    createdAt: (raw.createdAt || nowIso).slice(0, 40),
    updatedAt: nowIso.slice(0, 40),
  };
}

export async function cleanupLegacySeededWebsiteCourses(actor?: {
  uid: string;
  email: string;
}): Promise<number> {
  try {
    const snap = await getDocs(collection(db, 'websiteCourses'));
    const legacyDocs = snap.docs.filter((d) => isLegacySeededWebsiteCourse({ id: d.id }));
    if (legacyDocs.length === 0) return 0;

    const batch = writeBatch(db);
    legacyDocs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    if (actor) {
      await writeAuditLog(
        { uid: actor.uid, email: actor.email, role: 'owner' },
        'WEBSITE_COURSES_CLEANED_LEGACY',
        'websiteCourses',
        'legacy_seed_cleanup',
        `Removed ${legacyDocs.length} sample website courses`,
        legacyDocs.map((d) => d.id).join(', ')
      ).catch(() => undefined);
    }

    return legacyDocs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'websiteCourses/cleanupLegacy');
    return 0;
  }
}

export async function ensureWebsiteCoursesSeeded(_actor?: {
  uid: string;
  email: string;
}): Promise<WebsiteCourse[]> {
  if (websiteCoursesSeedPromise) return websiteCoursesSeedPromise;

  websiteCoursesSeedPromise = (async () => {
    try {
      const snap = await getDocs(collection(db, 'websiteCourses'));
      return snap.docs
        .map((d) => d.data() as WebsiteCourse)
        .filter((c) => !isLegacySeededWebsiteCourse(c))
        .sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, 'websiteCourses/list');
      throw error;
    } finally {
      websiteCoursesSeedPromise = null;
    }
  })();

  return websiteCoursesSeedPromise;
}

export async function saveWebsiteCourse(params: {
  course: WebsiteCourse;
  alsoUpdateClassPrice?: boolean;
  actor?: { uid: string; email: string };
}): Promise<WebsiteCourse> {
  const sanitized = sanitizeWebsiteCourse(params.course);
  try {
    await setDoc(doc(db, 'websiteCourses', sanitized.id), sanitized);

    // Only update linked class price when the Owner explicitly ticks "Also update class price"
    if (params.alsoUpdateClassPrice && sanitized.linkedClassId) {
      const classRef = doc(db, 'classes', sanitized.linkedClassId);
      const classSnap = await getDoc(classRef);
      if (classSnap.exists()) {
        const nextPriceMmk = sanitized.isFree ? 0 : sanitized.priceAmount;
        await updateDoc(classRef, {
          priceMmk: nextPriceMmk,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    if (params.actor) {
      await writeAuditLog(
        { uid: params.actor.uid, email: params.actor.email, role: 'owner' },
        'WEBSITE_COURSE_SAVED',
        'websiteCourses',
        sanitized.id,
        sanitized.title,
        `${sanitized.status} · visible=${sanitized.visible} · ${sanitized.priceAmount} ${sanitized.currency}`
      ).catch(() => undefined);
    }

    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `websiteCourses/${sanitized.id}`);
    throw error;
  }
}

export async function deleteWebsiteCourse(
  courseId: string,
  actor?: { uid: string; email: string }
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'websiteCourses', courseId));
    if (actor) {
      await writeAuditLog(
        { uid: actor.uid, email: actor.email, role: 'owner' },
        'WEBSITE_COURSE_DELETED',
        'websiteCourses',
        courseId,
        courseId,
        'Deleted website course card'
      ).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `websiteCourses/${courseId}`);
    throw error;
  }
}

export async function reorderWebsiteCourses(
  orderedCourses: WebsiteCourse[],
  actor?: { uid: string; email: string }
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    orderedCourses.forEach((c, idx) => {
      const sanitized = sanitizeWebsiteCourse({
        ...c,
        displayOrder: idx + 1,
        updatedAt: nowIso,
      });
      batch.set(doc(db, 'websiteCourses', sanitized.id), sanitized);
    });
    await batch.commit();
    if (actor) {
      await writeAuditLog(
        { uid: actor.uid, email: actor.email, role: 'owner' },
        'WEBSITE_COURSES_REORDERED',
        'websiteCourses',
        'reorder',
        'Reordered website course cards',
        orderedCourses.map((c, i) => `${i + 1}:${c.id}`).join(', ')
      ).catch(() => undefined);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'websiteCourses/reorder');
    throw error;
  }
}

export async function resetWebsiteCoursesToDefault(actor?: {
  uid: string;
  email: string;
}): Promise<WebsiteCourse[]> {
  try {
    const existingSnap = await getDocs(collection(db, 'websiteCourses'));
    const batch = writeBatch(db);
    const defaultIds = new Set(DEFAULT_WEBSITE_COURSES.map((c) => c.id));
    existingSnap.docs.forEach((d) => {
      if (!defaultIds.has(d.id)) {
        batch.delete(d.ref);
      }
    });
    const resetList: WebsiteCourse[] = [];
    for (const def of DEFAULT_WEBSITE_COURSES) {
      const sanitized = sanitizeWebsiteCourse(def);
      resetList.push(sanitized);
      batch.set(doc(db, 'websiteCourses', sanitized.id), sanitized);
    }
    await batch.commit();
    if (actor) {
      await writeAuditLog(
        { uid: actor.uid, email: actor.email, role: 'owner' },
        'WEBSITE_COURSES_RESET_DEFAULT',
        'websiteCourses',
        'reset_all',
        'Reset to 6 default website courses',
        'Restored default 6 course cards'
      ).catch(() => undefined);
    }
    return resetList;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'websiteCourses/resetDefault');
    throw error;
  }
}

export interface EmpowerReorderPreviewRow {
  sessionId: string;
  sessionNumber: number;
  date: string;
  startTimeMmt: string;
  previousLessonCode: string;
  previousLessonTitle: string;
  nextLessonCode: string;
  nextLessonTitle: string;
  nextUnitNumber: number;
  nextUnitTitle: string;
  nextPracticeSetId: string;
  changed: boolean;
  skippedManualFlexible: boolean;
  customBlocksCount: number;
  customClassLessonId?: string;
}

export function buildReorderSessionsToEmpowerPreview(params: {
  cohort: ClassCohort;
  sessions: ClassSession[];
  classLessons: ClassLessonDoc[];
  lessonItems: LessonItem[];
  allLessons?: ContentLessonDoc[];
}): EmpowerReorderPreviewRow[] {
  const { cohort, sessions, classLessons, lessonItems, allLessons } = params;
  const rawClassSessions = sessions.filter(
    (s) =>
      s.classId === cohort.id &&
      s.status !== 'Cancelled' &&
      (s.status as string) !== 'Archived'
  );
  const effectiveStartDate = getEffectiveClassStartDate(cohort, rawClassSessions);
  const dedupedClassSessions = deduplicateClassSessions({
    sessions: rawClassSessions,
    classLessons,
    lessonItems,
  }).keptSessions;
  const classSessions = [...dedupedClassSessions]
    .filter((s) => !isPreStartUnheldSession(s, effectiveStartDate))
    .sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );

  const includeOptional = cohort.includeOptionalLessons ?? true;
  const selectedCodesSet =
    cohort.selectedLessonCodes && cohort.selectedLessonCodes.length > 0
      ? new Set(cohort.selectedLessonCodes.map((c) => c.toUpperCase()))
      : null;

  const fullStructure = getStructureItemsForLevel(cohort.levelId, allLessons)
    .filter((item) => {
      if (selectedCodesSet) {
        return selectedCodesSet.has(item.lessonCode.toUpperCase());
      }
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

  const isFlexibleClass = cohort.lessonPlanMode === 'flexible';
  const structureCodeSet = new Set(fullStructure.map((item) => item.lessonCode.toUpperCase()));

  let empowerCursor = 0;
  return classSessions.map((sess, idx) => {
    const sessionNumber = idx + 1;
    const prevCode = (sess.lessonCode || '').trim();
    const prevTitle = sess.lessonTitle || sess.topic || 'Unassigned';

    // In flexible mode, if a session has a manually set custom non-Empower topic or buffer, do not touch it
    const isManualCustomFlexible =
      isFlexibleClass &&
      ((sess.sessionKind && sess.sessionKind !== 'lesson') ||
        (!prevCode && Boolean(sess.topic && sess.topic !== 'Lesson to be set')) ||
        (Boolean(prevCode) && !structureCodeSet.has(prevCode.toUpperCase())));

    if (isManualCustomFlexible) {
      const existingCl = classLessons.find(
        (cl) =>
          cl.classId === cohort.id &&
          ((prevCode && (cl.lessonCode || '').toUpperCase() === prevCode.toUpperCase()) ||
            cl.sessionId === sess.id)
      );
      return {
        sessionId: sess.id,
        sessionNumber,
        date: sess.date,
        startTimeMmt: sess.startTimeMmt,
        previousLessonCode: prevCode,
        previousLessonTitle: prevTitle,
        nextLessonCode: prevCode,
        nextLessonTitle: prevTitle,
        nextUnitNumber: sess.unitNumber || 1,
        nextUnitTitle: getCanonicalEmpowerUnitTitle(
          cohort.levelId,
          sess.unitNumber || 1,
          prevCode
        ),
        nextPracticeSetId: sess.practiceSetId || '',
        changed: false,
        skippedManualFlexible: true,
        customBlocksCount: existingCl?.blocks?.length || 0,
        customClassLessonId: existingCl?.id,
      };
    }

    const targetItem = fullStructure[empowerCursor];
    empowerCursor += 1;

    if (!targetItem) {
      return {
        sessionId: sess.id,
        sessionNumber,
        date: sess.date,
        startTimeMmt: sess.startTimeMmt,
        previousLessonCode: prevCode,
        previousLessonTitle: prevTitle,
        nextLessonCode: prevCode,
        nextLessonTitle: prevTitle,
        nextUnitNumber: sess.unitNumber || 1,
        nextUnitTitle: getCanonicalEmpowerUnitTitle(
          cohort.levelId,
          sess.unitNumber || 1,
          prevCode
        ),
        nextPracticeSetId: sess.practiceSetId || '',
        changed: false,
        skippedManualFlexible: false,
        customBlocksCount: 0,
      };
    }

    const nextCode = targetItem.lessonCode;
    const nextUnitTitle = getCanonicalEmpowerUnitTitle(
      cohort.levelId,
      targetItem.unitNumber,
      nextCode
    );
    const nextTitle = formatCleanLessonTitle(
      targetItem.lessonName,
      nextCode,
      targetItem.shortLessonCode
    );

    // Custom materials stay attached to the SAME lessonCode!
    const customClForTargetCode = classLessons.find(
      (cl) =>
        cl.classId === cohort.id &&
        (cl.lessonCode || '').toUpperCase() === nextCode.toUpperCase()
    );
    const customItemsCount = lessonItems.filter(
      (li) =>
        (li.classId === cohort.id || !li.classId) &&
        (li.lessonCode || '').toUpperCase() === nextCode.toUpperCase()
    ).length;

    const changed =
      prevCode.toUpperCase() !== nextCode.toUpperCase() ||
      Number(sess.sessionNumber || 0) !== sessionNumber ||
      Number(sess.unitNumber || 0) !== Number(targetItem.unitNumber);

    return {
      sessionId: sess.id,
      sessionNumber,
      date: sess.date,
      startTimeMmt: sess.startTimeMmt,
      previousLessonCode: prevCode,
      previousLessonTitle: prevTitle,
      nextLessonCode: nextCode,
      nextLessonTitle: nextTitle,
      nextUnitNumber: targetItem.unitNumber,
      nextUnitTitle,
      nextPracticeSetId: targetItem.practiceSetId || nextCode,
      changed,
      skippedManualFlexible: false,
      customBlocksCount: (customClForTargetCode?.blocks?.length || 0) + customItemsCount,
      customClassLessonId: customClForTargetCode?.id,
    };
  });
}

/**
 * Re-orders a class's sessions to canonical Empower order (Unit 1: 1A, 1B, 1C, 1D -> Unit 2: 2A...)
 * while keeping all customised slides/materials attached to the SAME lessonCode.
 */
export async function reorderClassSessionsToEmpowerOrder(params: {
  cohort: ClassCohort;
  sessions: ClassSession[];
  classLessons: ClassLessonDoc[];
  lessonItems: LessonItem[];
  allLessons?: ContentLessonDoc[];
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{ updatedSessionsCount: number; relinkedClassLessonsCount: number }> {
  const { cohort, sessions, classLessons, lessonItems, allLessons, actor } = params;
  await ensureEmpowerStructureLoaded();
  const previewRows = buildReorderSessionsToEmpowerPreview({
    cohort,
    sessions,
    classLessons,
    lessonItems,
    allLessons,
  });

  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  let opCount = 0;
  let updatedSessionsCount = 0;
  let relinkedClassLessonsCount = 0;

  const sessionMapByLessonCode = new Map<
    string,
    { sessionId: string; sessionNumber: number; date: string; unitNumber: number; unitTitle: string; lessonTitle: string }
  >();

  for (const row of previewRows) {
    if (row.nextLessonCode) {
      sessionMapByLessonCode.set(row.nextLessonCode.toUpperCase(), {
        sessionId: row.sessionId,
        sessionNumber: row.sessionNumber,
        date: row.date,
        unitNumber: row.nextUnitNumber,
        unitTitle: row.nextUnitTitle,
        lessonTitle: row.nextLessonTitle,
      });
    }
    if (row.skippedManualFlexible || !row.nextLessonCode) continue;

    const existingSess = sessions.find((s) => s.id === row.sessionId);
    if (!existingSess) continue;

    const targetStructure = getStructureItemByLessonCode(row.nextLessonCode, allLessons);
    const topicText = targetStructure
      ? `Unit ${row.nextUnitNumber} · ${formatCleanLessonTitle(targetStructure.lessonName, row.nextLessonCode, targetStructure.shortLessonCode)}`
      : row.nextLessonTitle;

    const updatedSessionPayload = stripUndefinedDeep({
      ...existingSess,
      sessionNumber: row.sessionNumber,
      levelId: cohort.levelId,
      lessonLevelId: cohort.levelId,
      unitNumber: row.nextUnitNumber,
      lessonCode: row.nextLessonCode,
      lessonTitle: row.nextLessonTitle,
      topic: topicText,
      practiceSetId: row.nextPracticeSetId || row.nextLessonCode,
      studioLessonId: row.nextLessonCode,
      sessionKind: 'lesson' as SessionKind,
      updatedAt: nowIso,
    });

    batch.set(doc(db, 'sessions', row.sessionId), updatedSessionPayload, { merge: true });
    opCount += 1;
    if (row.changed) updatedSessionsCount += 1;
  }

  // Re-link all classLessons for this cohort by lessonCode so customised slides stay on the SAME lessonCode
  // and point to that lessonCode's new sessionId & sessionNumber, while cleaning any stale cross-level unitTitle!
  const cohortClassLessons = classLessons.filter((cl) => cl.classId === cohort.id);
  for (const cl of cohortClassLessons) {
    const codeKey = (cl.lessonCode || '').toUpperCase();
    const mappedSession = codeKey ? sessionMapByLessonCode.get(codeKey) : undefined;
    const inferredLevel = inferLevelFromLessonCode(cl.lessonCode, cohort.levelId) || cohort.levelId;
    if (!isSameLevel(inferredLevel, cohort.levelId)) {
      continue;
    }
    const unitNum = mappedSession?.unitNumber || cl.unitNumber || 1;
    const staleCheck = isStaleCrossLevelUnitTitle(
      cohort.levelId,
      unitNum,
      cl.unitTitle,
      cl.lessonCode
    );
    const cleanedUnitTitle = staleCheck.isStale
      ? staleCheck.canonicalUnitTitle
      : cl.unitTitle || staleCheck.canonicalUnitTitle;

    const needsUpdate =
      (mappedSession &&
        (cl.sessionId !== mappedSession.sessionId ||
          cl.sessionNumber !== mappedSession.sessionNumber ||
          cl.unitNumber !== mappedSession.unitNumber)) ||
      staleCheck.isStale ||
      cl.levelId !== cohort.levelId;

    if (needsUpdate) {
      batch.set(
        doc(db, 'classLessons', cl.id),
        stripUndefinedDeep({
          ...cl,
          levelId: cohort.levelId,
          unitNumber: unitNum,
          unitTitle: cleanedUnitTitle,
          sessionId: mappedSession?.sessionId || cl.sessionId,
          sessionNumber: mappedSession?.sessionNumber || cl.sessionNumber,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
      opCount += 1;
      relinkedClassLessonsCount += 1;
    }
  }

  // Re-link class-scoped lessonItems by lessonCode so their sessionId and releaseDate match the lessonCode's session
  const cohortLessonItems = lessonItems.filter(
    (li) => li.classId === cohort.id && Boolean(li.lessonCode)
  );
  for (const li of cohortLessonItems) {
    const codeKey = (li.lessonCode || '').toUpperCase();
    const mappedSession = sessionMapByLessonCode.get(codeKey);
    if (
      mappedSession &&
      (li.sessionId !== mappedSession.sessionId || li.unitNumber !== mappedSession.unitNumber)
    ) {
      batch.set(
        doc(db, 'lessonItems', li.id),
        stripUndefinedDeep({
          ...li,
          levelId: cohort.levelId,
          unitNumber: mappedSession.unitNumber,
          sessionId: mappedSession.sessionId,
          releaseDate: mappedSession.date || li.releaseDate,
        }),
        { merge: true }
      );
      opCount += 1;
    }
  }

  if (opCount > 0) {
    await batch.commit();
  }

  await writeAuditLog(
    actor,
    'REORDER_SESSIONS_EMPOWER_ORDER',
    'classes',
    cohort.id,
    cohort.name,
    `Re-ordered ${updatedSessionsCount} sessions to Empower order (${cohort.levelId}) and kept ${relinkedClassLessonsCount} customised classLessons attached by lessonCode.`
  ).catch(() => undefined);

  return { updatedSessionsCount, relinkedClassLessonsCount };
}

/**
 * Cleans a stale cross-level unitTitle or title on a ClassLessonDoc or ContentLessonDoc.
 */
export async function cleanStaleLessonTitles(params: {
  cohort: ClassCohort;
  lessonCode: string;
  classLesson?: ClassLessonDoc | null;
  masterLesson?: ContentLessonDoc | null;
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{ canonicalUnitTitle: string; canonicalLessonTitle: string }> {
  const { cohort, lessonCode, classLesson, masterLesson, actor } = params;
  await ensureEmpowerStructureLoaded();
  const structureItem = getStructureItemByLessonCode(lessonCode);
  const unitNumber =
    structureItem?.unitNumber || classLesson?.unitNumber || masterLesson?.unitNumber || 1;
  const canonicalUnitTitle = getCanonicalEmpowerUnitTitle(
    cohort.levelId,
    unitNumber,
    lessonCode
  );
  const canonicalLessonTitle = structureItem
    ? `${structureItem.shortLessonCode}: ${structureItem.lessonName}`
    : classLesson?.title || masterLesson?.title || lessonCode;

  const nowIso = new Date().toISOString();
  if (classLesson) {
    await setDoc(
      doc(db, 'classLessons', classLesson.id),
      stripUndefinedDeep({
        ...classLesson,
        levelId: cohort.levelId,
        unitNumber,
        unitTitle: canonicalUnitTitle,
        updatedAt: nowIso,
      }),
      { merge: true }
    );
  }
  if (masterLesson) {
    const staleMasterCheck = isStaleCrossLevelUnitTitle(
      cohort.levelId,
      unitNumber,
      masterLesson.unitTitle,
      lessonCode
    );
    if (staleMasterCheck.isStale) {
      await setDoc(
        doc(db, 'contentTree', masterLesson.id),
        stripUndefinedDeep({
          ...masterLesson,
          levelId: cohort.levelId,
          unitNumber,
          unitTitle: canonicalUnitTitle,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    }
  }

  await writeAuditLog(
    actor,
    'CLEAN_STALE_LESSON_TITLE',
    'classLessons',
    classLesson?.id || lessonCode,
    lessonCode,
    `Cleaned unit title to canonical "${canonicalUnitTitle}" (${cohort.levelId})`
  ).catch(() => undefined);

  return { canonicalUnitTitle, canonicalLessonTitle };
}

/**
 * Updates a student's Practice & Quizzes allowed levels (activeLevelIds) without deleting any results.
 */
export async function updateStudentPracticeLevels(params: {
  student: UserProfile;
  nextActiveLevelIds: string[];
  previousActiveLevelIds?: string[];
  actor: { uid: string; email: string; role: UserRole };
}): Promise<string[]> {
  const { student, nextActiveLevelIds, previousActiveLevelIds, actor } = params;
  const normalizedLevels = Array.from(
    new Set(
      nextActiveLevelIds
        .map((lvl) => lvl.trim().toUpperCase())
        .filter((lvl) => ['A1', 'A2', 'B1', 'B1P', 'B1+', 'B2', 'C1'].includes(lvl))
        .map((lvl) => (lvl === 'B1+' ? 'B1P' : lvl))
    )
  );
  const beforeLevels = previousActiveLevelIds || student.activeLevelIds || [];
  const mergedHistory = Array.from(
    new Set([...(student.levelHistory || []), ...beforeLevels, ...normalizedLevels])
  );
  const nowIso = new Date().toISOString();

  try {
    await updateDoc(doc(db, 'users', student.uid), {
      activeLevelIds: normalizedLevels,
      levelHistory: mergedHistory,
      customFields: {
        ...(student.customFields || {}),
        practiceLevelsCleanedV2: 'true',
        practiceLevelsManuallyEdited: 'true',
        previousActiveLevelIds:
          student.customFields?.previousActiveLevelIds || beforeLevels.join(', '),
        updatedPracticeLevelsAt: nowIso,
        updatedPracticeLevelsBy: actor.email,
      },
      updatedAt: nowIso,
    });

    await writeAuditLog(
      actor,
      'UPDATE_STUDENT_PRACTICE_LEVELS',
      'users',
      student.uid,
      student.displayName,
      `Practice levels updated: [${beforeLevels.join(', ')}] -> [${normalizedLevels.join(', ')}] (quiz results preserved)`
    ).catch(() => undefined);

    return normalizedLevels;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${student.uid}`);
    throw error;
  }
}

export interface DuplicatePracticeQuizEntry {
  id: string;
  title: string;
  questionCount: number;
  attemptsToMove: number;
  submissionsToMove: number;
}

export interface DuplicatePracticeMergeGroup {
  levelId: string;
  lessonCode: string;
  keptQuizId: string;
  keptQuizTitle: string;
  keptQuestionCount: number;
  duplicateQuizzes: DuplicatePracticeQuizEntry[];
}

export interface DuplicateClassLessonBlockEntry {
  classLessonId: string;
  classId: string;
  className: string;
  lessonCode: string;
  duplicateBlockCount: number;
}

export interface DuplicateLessonItemQuizEntry {
  lessonItemId: string;
  classId: string;
  lessonCode: string;
  title: string;
  canonicalQuizId: string;
}

export interface DuplicatePracticeScanReport {
  scannedAt: string;
  totalQuizzesScanned: number;
  duplicateQuizGroups: DuplicatePracticeMergeGroup[];
  duplicateClassLessonBlocks: DuplicateClassLessonBlockEntry[];
  duplicateLessonItems: DuplicateLessonItemQuizEntry[];
  totalDuplicateQuizzes: number;
  totalAttemptsToMigrate: number;
  totalSubmissionsToMigrate: number;
}

/**
 * Preview-only scan for duplicate lesson practice sets across quizzes, classLessons, and lessonItems.
 * Selects the canonical seed set (`${lessonCode}-PRAC`) as the kept set and counts every student
 * attempt & submission that will be safely migrated without losing any student results.
 */
export async function scanDuplicatePracticeSets(): Promise<DuplicatePracticeScanReport> {
  const [quizzesSnap, attemptsSnap, submissionsSnap, classLessonsSnap, lessonItemsSnap] =
    await Promise.all([
      getDocs(collection(db, 'quizzes')),
      getDocs(collection(db, 'quizAttempts')),
      getDocs(collection(db, 'submissions')),
      getDocs(collection(db, 'classLessons')),
      getDocs(collection(db, 'lessonItems')),
    ]);

  const allQuizzes = quizzesSnap.docs.map((d) => ({ ...(d.data() as Quiz), id: d.id }));
  const allAttempts = attemptsSnap.docs.map((d) => ({ ...(d.data() as QuizAttempt), id: d.id }));
  const allSubmissions = submissionsSnap.docs.map((d) => ({
    ...(d.data() as Submission),
    id: d.id,
  }));
  const allClassLessons = classLessonsSnap.docs.map((d) => ({
    ...(d.data() as ClassLessonDoc),
    id: d.id,
  }));
  const allLessonItems = lessonItemsSnap.docs.map((d) => ({
    ...(d.data() as LessonItem),
    id: d.id,
  }));

  const deduped = deduplicatePracticeQuizzes(allQuizzes);
  const quizById = new Map(allQuizzes.map((q) => [q.id, q]));

  const attemptsCountByQuizId = new Map<string, number>();
  for (const a of allAttempts) {
    attemptsCountByQuizId.set(a.quizId, (attemptsCountByQuizId.get(a.quizId) || 0) + 1);
  }
  const submissionsCountByQuizId = new Map<string, number>();
  for (const s of allSubmissions) {
    if (s.quizId) {
      submissionsCountByQuizId.set(s.quizId, (submissionsCountByQuizId.get(s.quizId) || 0) + 1);
    }
  }

  const duplicateQuizGroups: DuplicatePracticeMergeGroup[] = [];
  let totalDuplicateQuizzes = 0;
  let totalAttemptsToMigrate = 0;
  let totalSubmissionsToMigrate = 0;

  for (const [keptId, allIds] of Object.entries(deduped.canonicalToAllIds)) {
    const dupIds = allIds.filter((id) => id !== keptId);
    if (dupIds.length === 0) continue;
    const keptQuiz = quizById.get(keptId);
    if (!keptQuiz) continue;
    const lessonCode =
      extractCanonicalLessonCode(keptQuiz.lessonCode || keptQuiz.practiceCode || keptQuiz.id) ||
      keptQuiz.lessonCode ||
      keptId;

    const duplicateQuizzes: DuplicatePracticeQuizEntry[] = dupIds
      .map((did) => {
        const dq = quizById.get(did);
        if (!dq) return null;
        const attemptsToMove = attemptsCountByQuizId.get(did) || 0;
        const submissionsToMove = submissionsCountByQuizId.get(did) || 0;
        totalAttemptsToMigrate += attemptsToMove;
        totalSubmissionsToMigrate += submissionsToMove;
        return {
          id: dq.id,
          title: dq.title,
          questionCount: dq.questions?.length || 0,
          attemptsToMove,
          submissionsToMove,
        };
      })
      .filter((x): x is DuplicatePracticeQuizEntry => Boolean(x));

    if (duplicateQuizzes.length > 0) {
      totalDuplicateQuizzes += duplicateQuizzes.length;
      duplicateQuizGroups.push({
        levelId: keptQuiz.levelId,
        lessonCode,
        keptQuizId: keptQuiz.id,
        keptQuizTitle: keptQuiz.title,
        keptQuestionCount: keptQuiz.questions?.length || 0,
        duplicateQuizzes,
      });
    }
  }

  // Detect classLessons with duplicate quiz blocks for the same lessonCode / canonical quizId
  const duplicateClassLessonBlocks: DuplicateClassLessonBlockEntry[] = [];
  for (const cl of allClassLessons) {
    const blocks = cl.blocks || [];
    const seenQuizKeys = new Set<string>();
    let dupCount = 0;
    for (const blk of blocks) {
      if (blk.type !== 'quiz' && blk.type !== 'quiz_embed') continue;
      const code = extractCanonicalLessonCode(blk.quizId || blk.url || blk.title || cl.lessonCode);
      const rawQid = blk.quizId || (code ? `${code}-PRAC` : '');
      const canonical = (deduped.aliasToCanonicalId[rawQid] || rawQid || code).toUpperCase();
      if (!canonical) continue;
      if (seenQuizKeys.has(canonical)) {
        dupCount += 1;
      } else {
        seenQuizKeys.add(canonical);
      }
    }
    if (dupCount > 0) {
      duplicateClassLessonBlocks.push({
        classLessonId: cl.id,
        classId: cl.classId,
        className: cl.className || cl.classId,
        lessonCode: cl.lessonCode || '',
        duplicateBlockCount: dupCount,
      });
    }
  }

  // Detect redundant published quiz lessonItems duplicating a canonical seed quiz
  const canonicalQuizByLessonCode = new Map<string, Quiz>();
  for (const q of deduped.quizzes) {
    const code = extractCanonicalLessonCode(q.lessonCode || q.practiceCode || q.id);
    if (code) canonicalQuizByLessonCode.set(code, q);
  }
  const duplicateLessonItems: DuplicateLessonItemQuizEntry[] = [];
  for (const li of allLessonItems) {
    if (li.published === false) continue;
    if (li.type !== 'Quiz' && li.type !== 'Progress test') continue;
    const code = extractCanonicalLessonCode(li.lessonCode || li.practiceSetId || li.url || li.title);
    if (!code) continue;
    const canonical = canonicalQuizByLessonCode.get(code);
    if (!canonical) continue;
    const liTarget = (li.practiceSetId || '').trim();
    const isPointingToDuplicateOrMissing =
      !liTarget ||
      liTarget !== canonical.id ||
      allLessonItems.filter(
        (other) =>
          other.published !== false &&
          (other.type === 'Quiz' || other.type === 'Progress test') &&
          other.classId === li.classId &&
          extractCanonicalLessonCode(other.lessonCode || other.practiceSetId || other.url || other.title) ===
            code
      ).length > 1;
    if (isPointingToDuplicateOrMissing) {
      duplicateLessonItems.push({
        lessonItemId: li.id,
        classId: li.classId || '',
        lessonCode: code,
        title: li.title,
        canonicalQuizId: canonical.id,
      });
    }
  }

  return {
    scannedAt: new Date().toISOString(),
    totalQuizzesScanned: allQuizzes.length,
    duplicateQuizGroups: duplicateQuizGroups.sort((a, b) =>
      a.lessonCode.localeCompare(b.lessonCode)
    ),
    duplicateClassLessonBlocks,
    duplicateLessonItems,
    totalDuplicateQuizzes,
    totalAttemptsToMigrate,
    totalSubmissionsToMigrate,
  };
}

/**
 * Safely merges duplicate practice sets into their canonical seed set (`${lessonCode}-PRAC`):
 * - Migrates ALL quizAttempts and submissions to the kept set (ZERO results lost)
 * - Repoints sessions & lessonItems to the kept set
 * - Removes duplicate quiz blocks in classLessons (keeps slides/audio/PDFs untouched)
 * - Moves duplicate quiz documents to Trash (restorable for 30 days)
 */
export async function mergeDuplicatePracticeSets(
  report: DuplicatePracticeScanReport,
  actor: { uid: string; email: string; role: string }
): Promise<{
  mergedQuizzesCount: number;
  migratedAttemptsCount: number;
  migratedSubmissionsCount: number;
  cleanedClassLessonsCount: number;
  updatedLessonItemsCount: number;
}> {
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
  let mergedQuizzesCount = 0;
  let migratedAttemptsCount = 0;
  let migratedSubmissionsCount = 0;
  let cleanedClassLessonsCount = 0;
  let updatedLessonItemsCount = 0;

  const dupToKept = new Map<string, { keptId: string; keptTitle: string }>();
  for (const grp of report.duplicateQuizGroups) {
    for (const dq of grp.duplicateQuizzes) {
      dupToKept.set(dq.id, { keptId: grp.keptQuizId, keptTitle: grp.keptQuizTitle });
    }
  }

  if (dupToKept.size > 0) {
    const [attemptsSnap, submissionsSnap, sessionsSnap, quizzesSnap] = await Promise.all([
      getDocs(collection(db, 'quizAttempts')),
      getDocs(collection(db, 'submissions')),
      getDocs(collection(db, 'sessions')),
      getDocs(collection(db, 'quizzes')),
    ]);

    // 1. Migrate quizAttempts
    for (const d of attemptsSnap.docs) {
      const data = d.data() as QuizAttempt;
      const target = dupToKept.get(data.quizId);
      if (!target) continue;
      await updateDoc(doc(db, 'quizAttempts', d.id), {
        quizId: target.keptId,
        quizTitle: target.keptTitle,
      });
      migratedAttemptsCount += 1;
    }

    // 2. Migrate submissions
    for (const d of submissionsSnap.docs) {
      const data = d.data() as Submission;
      if (!data.quizId) continue;
      const target = dupToKept.get(data.quizId);
      if (!target) continue;
      await updateDoc(doc(db, 'submissions', d.id), {
        quizId: target.keptId,
      });
      migratedSubmissionsCount += 1;
    }

    // 3. Repoint sessions.practiceSetId
    for (const d of sessionsSnap.docs) {
      const data = d.data() as ClassSession;
      if (!data.practiceSetId) continue;
      const target = dupToKept.get(data.practiceSetId);
      if (!target) continue;
      await updateDoc(doc(db, 'sessions', d.id), {
        practiceSetId: target.keptId,
        updatedAt: nowIso,
      });
    }

    // 4. Move duplicate quiz docs to Trash (30-day restore) and delete duplicates
    const quizMap = new Map(quizzesSnap.docs.map((d) => [d.id, d.data() as Quiz]));
    for (const [dupId, target] of dupToKept.entries()) {
      const orig = quizMap.get(dupId);
      if (!orig) continue;
      const trashId = makeId('trash');
      await setDoc(doc(db, 'trash', trashId), {
        id: trashId,
        sourceCollection: 'quizzes',
        originalId: dupId,
        title: `${orig.title} (merged into ${target.keptId})`,
        payload: orig,
        deletedByUid: actor.uid,
        deletedByEmail: actor.email,
        deletedAt: nowIso,
        expiresAt: expiresIso,
      });
      await deleteDoc(doc(db, 'quizzes', dupId));
      mergedQuizzesCount += 1;
    }
  }

  // 5. Deduplicate quiz blocks inside classLessons (never touching slides/audio/PDFs/notes)
  for (const entry of report.duplicateClassLessonBlocks) {
    const snap = await getDoc(doc(db, 'classLessons', entry.classLessonId));
    if (!snap.exists()) continue;
    const cl = snap.data() as ClassLessonDoc;
    const seen = new Set<string>();
    const cleanedBlocks: LessonBlock[] = [];
    for (const blk of cl.blocks || []) {
      if (blk.type !== 'quiz' && blk.type !== 'quiz_embed') {
        cleanedBlocks.push(blk);
        continue;
      }
      const code = extractCanonicalLessonCode(blk.quizId || blk.url || blk.title || cl.lessonCode);
      const rawQid = blk.quizId || (code ? `${code}-PRAC` : '');
      const remapped = dupToKept.get(rawQid)?.keptId || rawQid || (code ? `${code}-PRAC` : '');
      const key = (remapped || code).toUpperCase();
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      cleanedBlocks.push(
        remapped ? { ...blk, quizId: remapped } : blk
      );
    }
    await updateDoc(doc(db, 'classLessons', entry.classLessonId), {
      blocks: cleanedBlocks,
      updatedAt: nowIso,
    });
    cleanedClassLessonsCount += 1;
  }

  // 6. Standardize redundant quiz lessonItems so they point cleanly to canonicalQuizId (or hide exact duplicates)
  const seenItemKeys = new Set<string>();
  for (const item of report.duplicateLessonItems) {
    const key = `${item.classId}::${item.lessonCode}`;
    if (seenItemKeys.has(key)) {
      await updateDoc(doc(db, 'lessonItems', item.lessonItemId), {
        published: false,
        practiceSetId: item.canonicalQuizId,
      });
    } else {
      seenItemKeys.add(key);
      await updateDoc(doc(db, 'lessonItems', item.lessonItemId), {
        practiceSetId: item.canonicalQuizId,
      });
    }
    updatedLessonItemsCount += 1;
  }

  await writeAuditLog(
    actor,
    'MERGE_DUPLICATE_PRACTICE_SETS',
    'quizzes',
    'bulk_merge',
    'Duplicate Practice Sets',
    `Merged ${mergedQuizzesCount} duplicate quiz(zes), migrated ${migratedAttemptsCount} attempt(s) & ${migratedSubmissionsCount} submission(s), deduplicated ${cleanedClassLessonsCount} classLesson(s) & ${updatedLessonItemsCount} lessonItem(s).`
  ).catch(() => undefined);

  return {
    mergedQuizzesCount,
    migratedAttemptsCount,
    migratedSubmissionsCount,
    cleanedClassLessonsCount,
    updatedLessonItemsCount,
  };
}

export interface ClassAuditPreviewRow {
  sessionNumber: number;
  keptSessionId: string;
  mergedSessionIds: string[];
  date: string;
  startTimeMmt: string;
  beforeLessonCode: string;
  beforeLessonTitle: string;
  beforeStatus: string;
  afterLessonCode: string;
  afterLessonTitle: string;
  afterUnitNumber: number;
  afterUnitTitle: string;
  afterPracticeSetId: string;
  afterStatus: ClassSession['status'];
  isDuplicateMerge: boolean;
  isOrderMismatch: boolean;
  wasMissingLesson: boolean;
  hadWrongFutureDone: boolean;
  preservedDetails: string[];
}

export interface ClassAuditReport {
  classId: string;
  className: string;
  levelId: string;
  lessonPlanMode: LessonPlanMode;
  currentStartDate: string;
  effectiveStartDate: string;
  startDateNeedsUpdate: boolean;
  preStartSessionsToArchive: Array<{
    sessionId: string;
    date: string;
    startTimeMmt: string;
    lessonCode: string;
    title: string;
    status: string;
  }>;
  untaughtPastSessionsSkippedCount: number;
  rawSessionCount: number;
  cleanSessionCount: number;
  duplicateGroups: DuplicateSessionMergeGroup[];
  duplicateExtraSessionsCount: number;
  orderMismatchCount: number;
  missingLessonCount: number;
  wrongFutureDoneSessionCount: number;
  studentWrongDoneCleanups: Array<{
    studentId: string;
    studentName: string;
    removedFutureOrBareKeys: string[];
    addedSessionKeys: string[];
  }>;
  previewRows: ClassAuditPreviewRow[];
  needsAnyFix: boolean;
}

/**
 * Audits all classes (or a subset) for:
 * 1) Pre-start unheld sessions before the class's effective Start Date (e.g. Mon 30 Nov & Tue 1 Dec on Private Class with Henary before Mon 7 Dec start)
 * 2) Duplicate sessions (same class + date + time, or same class + date + lessonCode)
 * 3) Empower order mismatches & untaught past sessions that shifted lesson progression
 * 4) Sessions missing a lesson code
 * 5) Wrong "Done" flags on future sessions (or bare lessonCodes in student completedLessonIds)
 */
export function buildCheckAllClassesAuditReport(params: {
  classes: ClassCohort[];
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  lessonItems: LessonItem[];
  classLessons: ClassLessonDoc[];
  users: UserProfile[];
  allLessons?: ContentLessonDoc[];
  todayMmtIso?: string;
}): ClassAuditReport[] {
  const {
    classes,
    sessions,
    attendance,
    lessonItems,
    classLessons,
    users,
    allLessons,
    todayMmtIso = getMyanmarTodayIso(),
  } = params;

  const reports: ClassAuditReport[] = [];

  const activeClassIdSet = new Set(classes.map((c) => c.id));
  for (const cohort of classes) {
    const classLevel = cohort.levelId;
    const cohortNormName = normalizeClassNameKey(cohort.name);
    const rawClassSessions = sessions
      .filter((s) => {
        if (s.status === 'Cancelled' || (s.status as string) === 'Archived') return false;
        if (s.classId === cohort.id) return true;
        if (
          !activeClassIdSet.has(s.classId) &&
          cohortNormName &&
          normalizeClassNameKey(s.className) === cohortNormName
        ) {
          return true;
        }
        return false;
      })
      .map((s) =>
        s.classId === cohort.id
          ? s
          : { ...s, classId: cohort.id, className: cohort.name, levelId: cohort.levelId }
      );

    const currentStartDate = (cohort.startDate || '').trim();
    const effectiveStartDate = getEffectiveClassStartDate(
      cohort,
      rawClassSessions,
      attendance
    );
    const startDateNeedsUpdate = Boolean(
      effectiveStartDate && effectiveStartDate !== currentStartDate
    );

    const preStartUnheld = rawClassSessions
      .filter((s) => isPreStartUnheldSession(s, effectiveStartDate, attendance))
      .sort((a, b) => `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`));
    const preStartUnheldIds = new Set(preStartUnheld.map((s) => s.id));

    const postStartSessions = rawClassSessions.filter((s) => !preStartUnheldIds.has(s.id));

    const { keptSessions, duplicateGroups } = deduplicateClassSessions({
      sessions: postStartSessions,
      attendance,
      lessonItems,
      classLessons,
      activeClassIds: activeClassIdSet,
    });

    // Also filter out standalone empty "Session 1" placeholder if the class already has a 1A session and 0 attendance
    const hasRealLesson1A = keptSessions.some((s) =>
      /-1A$/i.test((s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle)).trim())
    );
    const attSessionIds = new Set(attendance.map((a) => a.sessionId));
    const extraRedundantPlaceholders: ClassSession[] = [];
    const postPlaceholderKept = keptSessions.filter((s) => {
      if (!isPlaceholderSession(s)) return true;
      if (attSessionIds.has(s.id) || s.attendanceConfirmed || (s.lessonNotes && s.lessonNotes.trim())) {
        return true;
      }
      if (
        hasRealLesson1A &&
        /^(?:[a-z0-9+]+\s+)?(?:live\s+)?session\s*#?1$/i.test((s.topic || s.lessonTitle || '').trim())
      ) {
        extraRedundantPlaceholders.push(s);
        return false;
      }
      return true;
    });

    const preStartSessionsToArchive = [...preStartUnheld, ...extraRedundantPlaceholders].map(
      (s) => ({
        sessionId: s.id,
        date: s.date,
        startTimeMmt: s.startTimeMmt,
        lessonCode: s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle) || '',
        title: s.lessonTitle || s.topic || 'Unheld pre-start session',
        status: s.status,
      })
    );

    const sortedClean = [...postPlaceholderKept].sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );

    const dupGroupByKeptId = new Map<string, DuplicateSessionMergeGroup>();
    for (const grp of duplicateGroups) {
      dupGroupByKeptId.set(grp.keptSession.id, grp);
    }

    const isEmpowerOrder = (cohort.lessonPlanMode || 'empower_order') === 'empower_order';
    const includeOptional = cohort.includeOptionalLessons ?? true;
    const selectedCodesSet =
      cohort.selectedLessonCodes && cohort.selectedLessonCodes.length > 0
        ? new Set(cohort.selectedLessonCodes.map((c) => c.toUpperCase()))
        : null;

    const structureItems = getStructureItemsForLevel(classLevel, allLessons)
      .filter((item) => {
        if (selectedCodesSet) {
          return selectedCodesSet.has(item.lessonCode.toUpperCase());
        }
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

    // Enrolled students for this class
    const enrolledIds = new Set(cohort.studentIds || []);
    const enrolledStudents = users.filter((u) => enrolledIds.has(u.uid));

    const previewRows: ClassAuditPreviewRow[] = [];
    let orderMismatchCount = 0;
    let missingLessonCount = 0;
    let wrongFutureDoneSessionCount = 0;
    let untaughtPastSessionsSkippedCount = 0;

    // Map of sessionId -> whether it is a future session
    const futureSessionIds = new Set<string>();
    const pastOrTodaySessionByCode = new Map<string, string[]>();

    const manuallyAssignedLessonCodes = new Set(
      sortedClean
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
    sortedClean.forEach((sess, idx) => {
      const sessionNumber = idx + 1;
      const dupGroup = dupGroupByKeptId.get(sess.id);
      const mergedIds = dupGroup ? dupGroup.mergedSessions.map((m) => m.id) : [];
      const isFuture = sess.date > todayMmtIso;
      if (isFuture) {
        futureSessionIds.add(sess.id);
        for (const mid of mergedIds) futureSessionIds.add(mid);
      }

      const rawCode = (sess.lessonCode || '').trim();
      const rawLevel = inferLevelFromLessonCode(rawCode, sess.lessonLevelId || sess.levelId);
      const codeBelongsToClassLevel =
        Boolean(rawCode) && (!rawLevel || isSameLevel(rawLevel, classLevel));
      const beforeCode = codeBelongsToClassLevel ? rawCode : '';
      const beforeTitle = sess.lessonTitle || sess.topic || 'Unassigned';

      const isManualOrCustom =
        sess.manuallyAssigned || (sess.sessionKind && sess.sessionKind !== 'lesson');

      let targetStructure = undefined;
      if (isEmpowerOrder && isManualOrCustom) {
        if (beforeCode && (!sess.sessionKind || sess.sessionKind === 'lesson')) {
          usedEmpowerCodes.add(beforeCode.toUpperCase());
          while (
            empowerCursor < structureItems.length &&
            usedEmpowerCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase())
          ) {
            empowerCursor += 1;
          }
        }
      } else if (isEmpowerOrder && !isManualOrCustom) {
        while (
          empowerCursor < structureItems.length &&
          (usedEmpowerCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase()) ||
            manuallyAssignedLessonCodes.has(structureItems[empowerCursor].lessonCode.toUpperCase()))
        ) {
          empowerCursor += 1;
        }
        targetStructure = structureItems[empowerCursor];
        const consumed = didPastSessionConsumeLesson(sess, cohort, idx, attendance);
        if (consumed) {
          if (targetStructure) {
            usedEmpowerCodes.add(targetStructure.lessonCode.toUpperCase());
          }
          empowerCursor += 1;
        } else {
          untaughtPastSessionsSkippedCount += 1;
        }
      }

      const afterCode =
        isEmpowerOrder && targetStructure
          ? targetStructure.lessonCode
          : beforeCode || (targetStructure ? targetStructure.lessonCode : '');

      const afterStruct =
        targetStructure ||
        (afterCode ? getStructureItemByLessonCode(afterCode, allLessons) : undefined);

      const afterTitle = afterStruct
        ? formatCleanLessonTitle(
            afterStruct.lessonName,
            afterStruct.lessonCode,
            afterStruct.shortLessonCode
          )
        : formatCleanLessonTitle(
            beforeTitle,
            afterCode,
            afterCode ? parseCanonicalLessonCode(afterCode)?.lessonCode : undefined
          );

      const afterUnitNumber = afterStruct?.unitNumber || sess.unitNumber || 1;
      const afterUnitTitle = getCanonicalEmpowerUnitTitle(classLevel, afterUnitNumber, afterCode);
      const afterPracticeSetId =
        afterStruct?.practiceSetId || (afterCode ? `${afterCode}-PRAC` : sess.practiceSetId || '');

      if (!isFuture && afterCode) {
        const list = pastOrTodaySessionByCode.get(afterCode.toUpperCase()) || [];
        list.push(sess.id);
        pastOrTodaySessionByCode.set(afterCode.toUpperCase(), list);
      }

      const wasMissingLesson = !beforeCode;
      const isOrderMismatch =
        Boolean(afterCode) &&
        (beforeCode.toUpperCase() !== afterCode.toUpperCase() ||
          beforeTitle !== afterTitle ||
          Number(sess.sessionNumber || 0) !== sessionNumber);

      if (wasMissingLesson) missingLessonCount += 1;
      if (isOrderMismatch && !wasMissingLesson) orderMismatchCount += 1;

      const teacherConfirmed = isSessionTeacherConfirmedCompleted(sess);
      const sessionStatusUnconfirmedDone =
        (sess.status === 'Completed' && !teacherConfirmed) ||
        (isFuture && sess.status === 'Completed' && !sess.completedEarlyConfirmed);
      const studentMarkedSessionDone = enrolledStudents.some((stu) => {
        const completed = new Set(stu.completedLessonIds || []);
        const compositeKey = buildStudentSessionDoneKey(cohort.id, sess.id);
        return (
          completed.has(compositeKey) ||
          completed.has(sess.id) ||
          mergedIds.some(
            (mid) =>
              completed.has(mid) || completed.has(buildStudentSessionDoneKey(cohort.id, mid))
          ) ||
          (beforeCode && completed.has(beforeCode)) ||
          (afterCode && completed.has(afterCode))
        );
      });

      const isPastDate = sess.date < todayMmtIso;
      const hadWrongFutureDone =
        sessionStatusUnconfirmedDone ||
        studentMarkedSessionDone ||
        (isPastDate && sess.status === 'Scheduled');
      if (hadWrongFutureDone) wrongFutureDoneSessionCount += 1;

      const afterStatus: ClassSession['status'] = sessionStatusUnconfirmedDone
        ? isPastDate
          ? 'Not marked'
          : 'Scheduled'
        : isPastDate && sess.status === 'Scheduled'
          ? 'Not marked'
          : sess.status;

      const preservedDetails: string[] = [];
      const allGroupIds = new Set([sess.id, ...mergedIds]);
      const attCount = attendance.filter((a) => allGroupIds.has(a.sessionId)).length;
      if (attCount > 0) preservedDetails.push(`${attCount} attendance record(s)`);
      if (sess.lessonNotes && sess.lessonNotes.trim()) preservedDetails.push('Teacher notes');
      if (sess.meetingUrl && sess.meetingUrl.trim()) preservedDetails.push('Zoom link');
      const customCl = classLessons.find(
        (cl) =>
          cl.classId === cohort.id &&
          ((afterCode && (cl.lessonCode || '').toUpperCase() === afterCode.toUpperCase()) ||
            allGroupIds.has(cl.sessionId || ''))
      );
      if (customCl && (customCl.blocks?.length || 0) > 0) {
        preservedDetails.push(`${customCl.blocks.length} custom block(s)`);
      }

      previewRows.push({
        sessionNumber,
        keptSessionId: sess.id,
        mergedSessionIds: mergedIds,
        date: sess.date,
        startTimeMmt: sess.startTimeMmt,
        beforeLessonCode: beforeCode || 'Unassigned',
        beforeLessonTitle: beforeTitle,
        beforeStatus: sessionStatusUnconfirmedDone
          ? isFuture
            ? 'Done (Future / Unconfirmed!)'
            : 'Done (Unconfirmed by teacher!)'
          : studentMarkedSessionDone
            ? 'Student-marked Done'
            : isPastDate && sess.status === 'Scheduled'
              ? 'Past · Still Scheduled'
              : teacherConfirmed
                ? `Completed (by ${sess.completedByName || 'Teacher'})`
                : sess.status,
        afterLessonCode: afterCode || 'Unassigned',
        afterLessonTitle: afterTitle,
        afterUnitNumber,
        afterUnitTitle,
        afterPracticeSetId,
        afterStatus,
        isDuplicateMerge: mergedIds.length > 0,
        isOrderMismatch,
        wasMissingLesson,
        hadWrongFutureDone,
        preservedDetails,
      });
    });

    // Clear all student self-marked completedLessonIds keys belonging to this class or level (only teacher/owner can mark sessions Completed)
    const classLevelCodes = new Set(structureItems.map((i) => i.lessonCode.toUpperCase()));
    const allClassSessionIds = new Set(rawClassSessions.map((s) => s.id));

    const studentWrongDoneCleanups: ClassAuditReport['studentWrongDoneCleanups'] = [];
    for (const stu of enrolledStudents) {
      const currentList = stu.completedLessonIds || [];
      const removedFutureOrBareKeys: string[] = [];

      for (const rawKey of currentList) {
        const upper = rawKey.toUpperCase();
        const isCompositeForThisClass = rawKey.startsWith(`${cohort.id}__`);
        const extractedSessId = isCompositeForThisClass
          ? rawKey.slice(`${cohort.id}__`.length)
          : rawKey;

        if (
          isCompositeForThisClass ||
          allClassSessionIds.has(extractedSessId) ||
          futureSessionIds.has(extractedSessId) ||
          classLevelCodes.has(upper)
        ) {
          removedFutureOrBareKeys.push(rawKey);
        }
      }

      if (removedFutureOrBareKeys.length > 0) {
        studentWrongDoneCleanups.push({
          studentId: stu.uid,
          studentName: stu.name || stu.displayName || stu.email,
          removedFutureOrBareKeys,
          addedSessionKeys: [],
        });
      }
    }

    const duplicateExtraSessionsCount = duplicateGroups.reduce(
      (sum, g) => sum + g.mergedSessions.length,
      0
    );

    const needsAnyFix =
      startDateNeedsUpdate ||
      preStartSessionsToArchive.length > 0 ||
      untaughtPastSessionsSkippedCount > 0 ||
      duplicateExtraSessionsCount > 0 ||
      orderMismatchCount > 0 ||
      missingLessonCount > 0 ||
      wrongFutureDoneSessionCount > 0 ||
      studentWrongDoneCleanups.length > 0;

    reports.push({
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      lessonPlanMode: cohort.lessonPlanMode || 'empower_order',
      currentStartDate,
      effectiveStartDate,
      startDateNeedsUpdate,
      preStartSessionsToArchive,
      untaughtPastSessionsSkippedCount,
      rawSessionCount: rawClassSessions.length,
      cleanSessionCount: sortedClean.length,
      duplicateGroups,
      duplicateExtraSessionsCount,
      orderMismatchCount,
      missingLessonCount,
      wrongFutureDoneSessionCount,
      studentWrongDoneCleanups,
      previewRows,
      needsAnyFix,
    });
  }

  return reports;
}

/**
 * Applies the audited fixes for a SINGLE class after the Owner/Teacher previews and confirms:
 * - Archives unheld pre-start sessions (e.g. Mon 30 Nov & Tue 1 Dec on Private Class with Henary) with status: 'Archived'.
 * - Updates the class's Start Date and lessonSchedule map so Session #1 on the real Start Date is Unit 1 · 1A.
 * - Merges duplicate sessions into the richest kept session, re-pointing attendance, homework,
 *   classLessons, and lessonItems so ZERO attendance, homework, or quiz results are ever deleted.
 * - Re-orders sessions to canonical Empower order by what was really taught.
 * - Cleans wrong "Done" flags on future sessions and student self-marked completedLessonIds.
 */
export async function applyClassAuditFixes(params: {
  report: ClassAuditReport;
  cohort: ClassCohort;
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  homework: HomeworkAssignment[];
  lessonItems: LessonItem[];
  classLessons: ClassLessonDoc[];
  users: UserProfile[];
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{
  archivedPreStartSessions: number;
  mergedDuplicateSessions: number;
  updatedSessions: number;
  repointedAttendance: number;
  repointedHomework: number;
  cleanedStudentProfiles: number;
}> {
  const {
    report,
    cohort,
    sessions,
    attendance,
    homework,
    lessonItems,
    classLessons,
    users,
    actor,
  } = params;

  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  let archivedPreStartSessions = 0;
  let mergedDuplicateSessions = 0;
  let updatedSessions = 0;
  let repointedAttendance = 0;
  let repointedHomework = 0;
  let cleanedStudentProfiles = 0;

  // Map mergedSessionId -> keptSessionId
  const mergedToKept = new Map<string, string>();
  for (const grp of report.duplicateGroups) {
    for (const m of grp.mergedSessions) {
      mergedToKept.set(m.id, grp.keptSession.id);
    }
  }

  // 0. Archive pre-start unheld sessions (hidden from students, kept for Owner history, never consumes a lesson)
  const sessionMapById = new Map(sessions.map((s) => [s.id, s]));
  for (const preRow of report.preStartSessionsToArchive) {
    const preSess = sessionMapById.get(preRow.sessionId);
    if (preSess) {
      batch.set(
        doc(db, 'sessions', preRow.sessionId),
        stripUndefinedDeep({
          ...preSess,
          status: 'Archived' as const,
          archivedAt: nowIso,
          archivedBy: actor.uid,
          archivedReason: `Before class start date (${report.effectiveStartDate || cohort.startDate}) with 0 attendance`,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    } else {
      batch.update(doc(db, 'sessions', preRow.sessionId), {
        status: 'Archived',
        archivedAt: nowIso,
        archivedBy: actor.uid,
        archivedReason: `Before class start date (${report.effectiveStartDate || cohort.startDate}) with 0 attendance`,
        updatedAt: nowIso,
      });
    }
    archivedPreStartSessions += 1;
  }

  // 1. Re-point any attendance records from mergedSessionIds to keptSessionId (never delete attendance!)
  for (const att of attendance) {
    const targetKeptId = mergedToKept.get(att.sessionId);
    if (!targetKeptId) continue;
    const existingForStudent = attendance.find(
      (a) => a.sessionId === targetKeptId && a.studentId === att.studentId
    );
    if (!existingForStudent) {
      batch.set(
        doc(db, 'attendance', att.id),
        stripUndefinedDeep({
          ...att,
          sessionId: targetKeptId,
          classId: cohort.id,
        }),
        { merge: true }
      );
      repointedAttendance += 1;
    }
  }

  // 2. Re-point any homework records referencing mergedSessionIds to keptSessionId
  for (const hw of homework) {
    if (hw.classId !== cohort.id || !hw.sessionId) continue;
    const targetKeptId = mergedToKept.get(hw.sessionId);
    if (!targetKeptId) continue;
    batch.set(
      doc(db, 'homework', hw.id),
      stripUndefinedDeep({
        ...hw,
        sessionId: targetKeptId,
      }),
      { merge: true }
    );
    repointedHomework += 1;
  }

  // 3. Update kept sessions with canonical Empower order, clean title, and status, and close redundant duplicate session docs
  const dupGroupByKeptId = new Map(report.duplicateGroups.map((g) => [g.keptSession.id, g]));
  const sessionByLessonCode = new Map<
    string,
    { sessionId: string; sessionNumber: number; date: string; unitNumber: number; unitTitle: string }
  >();
  const nextLessonSchedule: Record<string, string> = {};

  for (const row of report.previewRows) {
    const dupGroup = dupGroupByKeptId.get(row.keptSessionId);
    const baseSess = dupGroup?.keptSession || sessionMapById.get(row.keptSessionId);
    if (!baseSess) continue;

    if (row.afterLessonCode && row.afterLessonCode !== 'Unassigned') {
      sessionByLessonCode.set(row.afterLessonCode.toUpperCase(), {
        sessionId: row.keptSessionId,
        sessionNumber: row.sessionNumber,
        date: row.date,
        unitNumber: row.afterUnitNumber,
        unitTitle: row.afterUnitTitle,
      });
      nextLessonSchedule[row.afterLessonCode] = row.date;
    }

    const updatedPayload = stripUndefinedDeep({
      ...baseSess,
      sessionNumber: row.sessionNumber,
      levelId: cohort.levelId,
      lessonLevelId: cohort.levelId,
      unitNumber: row.afterUnitNumber,
      lessonCode: row.afterLessonCode !== 'Unassigned' ? row.afterLessonCode : baseSess.lessonCode,
      lessonTitle: row.afterLessonTitle,
      topic: `Unit ${row.afterUnitNumber} · ${row.afterLessonTitle}`,
      practiceSetId: row.afterPracticeSetId || baseSess.practiceSetId,
      studioLessonId:
        row.afterLessonCode !== 'Unassigned' ? row.afterLessonCode : baseSess.studioLessonId,
      sessionKind: (baseSess.sessionKind || 'lesson') as SessionKind,
      practiceReleaseMode: baseSess.practiceReleaseMode === 'hidden' ? 'hidden' : 'open_now',
      status: row.afterStatus,
      updatedAt: nowIso,
    });

    batch.set(doc(db, 'sessions', row.keptSessionId), updatedPayload, { merge: true });
    updatedSessions += 1;

    for (const mergedId of row.mergedSessionIds) {
      const mergedSess = sessionMapById.get(mergedId);
      if (mergedSess) {
        batch.set(
          doc(db, 'sessions', mergedId),
          stripUndefinedDeep({
            ...mergedSess,
            status: 'Cancelled' as const,
            updatedAt: nowIso,
          }),
          { merge: true }
        );
      } else {
        batch.update(doc(db, 'sessions', mergedId), {
          status: 'Cancelled',
          updatedAt: nowIso,
        });
      }
      mergedDuplicateSessions += 1;
    }
  }

  // Update cohort startDate, lessonSchedule, and defaultReleaseMode ('open_now')
  const effectiveStart =
    report.effectiveStartDate || report.previewRows[0]?.date || cohort.startDate;
  batch.set(
    doc(db, 'classes', cohort.id),
    stripUndefinedDeep({
      ...cohort,
      ...(effectiveStart ? { startDate: effectiveStart } : {}),
      defaultReleaseMode: cohort.defaultReleaseMode === 'hidden' ? 'hidden' : 'open_now',
      ...(Object.keys(nextLessonSchedule).length > 0
        ? { lessonSchedule: nextLessonSchedule }
        : {}),
      updatedAt: nowIso,
    }),
    { merge: true }
  );

  // 4. Re-link classLessons and lessonItems for this cohort so custom materials stay attached to their lessonCode & keptSessionId
  for (const cl of classLessons) {
    if (cl.classId !== cohort.id) continue;
    const codeKey = (cl.lessonCode || '').toUpperCase();
    const mapped = codeKey ? sessionByLessonCode.get(codeKey) : undefined;
    const remappedSid = cl.sessionId ? mergedToKept.get(cl.sessionId) : undefined;
    const nextSid = mapped?.sessionId || remappedSid || cl.sessionId;
    const nextNum = mapped?.sessionNumber || cl.sessionNumber;
    const nextUnitNum = mapped?.unitNumber || cl.unitNumber || 1;
    const nextUnitTitle = mapped?.unitTitle || cl.unitTitle;

    if (
      nextSid !== cl.sessionId ||
      nextNum !== cl.sessionNumber ||
      nextUnitNum !== cl.unitNumber ||
      nextUnitTitle !== cl.unitTitle ||
      cl.levelId !== cohort.levelId
    ) {
      batch.set(
        doc(db, 'classLessons', cl.id),
        stripUndefinedDeep({
          ...cl,
          levelId: cohort.levelId,
          sessionId: nextSid,
          sessionNumber: nextNum,
          unitNumber: nextUnitNum,
          unitTitle: nextUnitTitle,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    }
  }

  for (const li of lessonItems) {
    if (li.classId !== cohort.id) continue;
    const codeKey = (li.lessonCode || '').toUpperCase();
    const mapped = codeKey ? sessionByLessonCode.get(codeKey) : undefined;
    const remappedSid = li.sessionId ? mergedToKept.get(li.sessionId) : undefined;
    const nextSid = mapped?.sessionId || remappedSid || li.sessionId;
    const cleanTitle = li.lessonCode
      ? formatCleanLessonTitle(
          li.title,
          li.lessonCode,
          parseCanonicalLessonCode(li.lessonCode)?.lessonCode
        )
      : li.title;
    const openReleaseDate = effectiveStart || mapped?.date || li.releaseDate;

    if (
      nextSid !== li.sessionId ||
      cleanTitle !== li.title ||
      li.levelId !== cohort.levelId ||
      li.releaseDate !== openReleaseDate ||
      !li.published
    ) {
      batch.set(
        doc(db, 'lessonItems', li.id),
        stripUndefinedDeep({
          ...li,
          levelId: cohort.levelId,
          title: cleanTitle,
          sessionId: nextSid,
          releaseDate: openReleaseDate,
          published: true,
        }),
        { merge: true }
      );
    }
  }

  // 5. Clean wrong future/bare Done keys on enrolled students' profiles
  const userMap = new Map(users.map((u) => [u.uid, u]));
  for (const cleanup of report.studentWrongDoneCleanups) {
    const stu = userMap.get(cleanup.studentId);
    if (!stu) continue;
    const removeSet = new Set(cleanup.removedFutureOrBareKeys);
    const filtered = (stu.completedLessonIds || []).filter((k) => !removeSet.has(k));
    const nextSet = new Set([...filtered, ...cleanup.addedSessionKeys]);
    batch.set(
      doc(db, 'users', stu.uid),
      {
        completedLessonIds: Array.from(nextSet),
      },
      { merge: true }
    );
    cleanedStudentProfiles += 1;
  }

  await batch.commit();

  await writeAuditLog(
    actor,
    'CLASS_AUDIT_FIX_APPLIED',
    'class',
    cohort.id,
    cohort.name,
    `Archived ${archivedPreStartSessions} pre-start unheld session(s), merged ${mergedDuplicateSessions} duplicate session(s), updated ${updatedSessions} session(s) to Empower order (Start: ${effectiveStart}), re-pointed ${repointedAttendance} attendance & ${repointedHomework} homework record(s), cleaned ${cleanedStudentProfiles} student Done profile(s).`
  ).catch(() => undefined);

  return {
    archivedPreStartSessions,
    mergedDuplicateSessions,
    updatedSessions,
    repointedAttendance,
    repointedHomework,
    cleanedStudentProfiles,
  };
}

// ==========================================
// SCHEDULE CLEANUP AUDIT & FIX ("Clean schedule")
// ==========================================

export interface ScheduleCleanupActionRow {
  id: string;
  category: 'duplicate' | 'placeholder' | 'orphan' | 'stale_past_status';
  classId: string;
  className: string;
  levelId: string;
  date: string;
  startTimeMmt: string;
  beforeSummary: string;
  afterSummary: string;
  keptSessionId?: string;
  closedSessionIds: string[];
  updatedSessionPayload?: Partial<ClassSession>;
  preservedItems: string[];
}

export interface ScheduleCleanupReport {
  totalRawActiveSessions: number;
  totalCleanActiveSessions: number;
  duplicateSessionsCount: number;
  placeholderSessionsCount: number;
  orphanSessionsCount: number;
  stalePastScheduledCount: number;
  orphanClassIdsToArchive: string[];
  actions: ScheduleCleanupActionRow[];
  hasAnyChanges: boolean;
}

export function buildScheduleCleanupReport(params: {
  classes: ClassCohort[];
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  homework?: HomeworkAssignment[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
  allLessons?: ContentLessonDoc[];
  schoolTimeZone?: string;
  nowMs?: number;
}): ScheduleCleanupReport {
  const {
    classes,
    sessions,
    attendance,
    homework = [],
    lessonItems = [],
    classLessons = [],
    allLessons = [],
    schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
    nowMs = Date.now(),
  } = params;

  const activeRawSessions = sessions.filter(
    (s) => s.status !== 'Cancelled' && (s.status as string) !== 'Archived'
  );

  // Identify valid active classes vs test/orphan classes (like "Pre-Inter")
  const cohortById = new Map<string, ClassCohort>(classes.map((c) => [c.id, c]));
  const primaryCohortByNormName = new Map<string, ClassCohort>();
  const orphanClassIdsToArchive = new Set<string>();

  for (const c of classes) {
    if (isOrphanOrTestClass(c.id, c.name, c)) {
      if (c.status !== 'Archived') {
        orphanClassIdsToArchive.add(c.id);
      }
      continue;
    }
    const key = normalizeClassNameKey(c.name);
    if (!key) continue;
    if (!primaryCohortByNormName.has(key)) {
      primaryCohortByNormName.set(key, c);
    }
  }

  const validClassIdSet = new Set(
    Array.from(primaryCohortByNormName.values()).map((c) => c.id)
  );

  const actions: ScheduleCleanupActionRow[] = [];
  let duplicateSessionsCount = 0;
  let placeholderSessionsCount = 0;
  let orphanSessionsCount = 0;
  let stalePastScheduledCount = 0;

  const validSessionsByCohort = new Map<string, ClassSession[]>();

  // 1. Separate orphan/test sessions (e.g. "Pre-Inter" or deleted classes) from valid class sessions
  for (const s of activeRawSessions) {
    const directCohort = cohortById.get(s.classId);
    const nameCohort =
      directCohort && !isOrphanOrTestClass(directCohort.id, directCohort.name, directCohort)
        ? directCohort
        : primaryCohortByNormName.get(normalizeClassNameKey(s.className));

    const isOrphan =
      !nameCohort || isOrphanOrTestClass(nameCohort.id, s.className || nameCohort.name, nameCohort);

    if (isOrphan) {
      orphanSessionsCount += 1;
      const attCount = attendance.filter((a) => a.sessionId === s.id).length;
      const preserved: string[] = [];
      if (attCount > 0) preserved.push(`${attCount} attendance record(s) kept`);
      if (s.lessonNotes?.trim()) preserved.push('Teacher notes kept');

      actions.push({
        id: `orphan_${s.id}`,
        category: 'orphan',
        classId: s.classId,
        className: s.className || directCohort?.name || 'Orphan / Deleted Class',
        levelId: s.levelId || directCohort?.levelId || 'B1',
        date: s.date,
        startTimeMmt: s.startTimeMmt,
        beforeSummary: `${s.className || 'Orphan class'} — ${s.lessonCode ? `${s.lessonCode} · ` : ''}${s.lessonTitle || s.topic || 'Session'} (${s.status})`,
        afterSummary: 'Archive / Mark Cancelled (hide from active schedule)',
        closedSessionIds: [s.id],
        preservedItems: preserved,
      });
      continue;
    }

    const reassociated: ClassSession =
      s.classId === nameCohort.id
        ? s
        : {
            ...s,
            classId: nameCohort.id,
            className: nameCohort.name,
            levelId: nameCohort.levelId,
          };

    const list = validSessionsByCohort.get(nameCohort.id) || [];
    list.push(reassociated);
    validSessionsByCohort.set(nameCohort.id, list);
  }

  let totalCleanActiveSessions = 0;

  // 2. For each valid class, deduplicate sessions, handle empty placeholders ("Session 1"), and fix stale past "Scheduled" statuses
  for (const [cid, classSessList] of validSessionsByCohort.entries()) {
    const cohort = cohortById.get(cid) || primaryCohortByNormName.get(normalizeClassNameKey(classSessList[0]?.className));
    if (!cohort) continue;

    const { keptSessions, duplicateGroups } = deduplicateClassSessions({
      sessions: classSessList,
      attendance,
      lessonItems,
      classLessons,
      activeClassIds: validClassIdSet,
    });

    const dupByKeptId = new Map<string, DuplicateSessionMergeGroup>();
    for (const dg of duplicateGroups) {
      dupByKeptId.set(dg.keptSession.id, dg);
      const mergedPlaceholders = dg.mergedSessions.filter((m) => isPlaceholderSession(m));
      const mergedNonPlaceholders = dg.mergedSessions.filter((m) => !isPlaceholderSession(m));

      placeholderSessionsCount += mergedPlaceholders.length;
      duplicateSessionsCount += mergedNonPlaceholders.length + (mergedPlaceholders.length > 0 && mergedNonPlaceholders.length === 0 ? mergedPlaceholders.length : 0);

      const allGroupIds = new Set([dg.keptSession.id, ...dg.mergedSessions.map((m) => m.id)]);
      const attCount = attendance.filter((a) => allGroupIds.has(a.sessionId)).length;
      const hwCount = homework.filter((h) => h.sessionId && allGroupIds.has(h.sessionId)).length;
      const preserved: string[] = [];
      if (attCount > 0) preserved.push(`${attCount} attendance record(s)`);
      if (hwCount > 0) preserved.push(`${hwCount} homework link(s)`);
      if (dg.keptSession.lessonNotes?.trim()) preserved.push('Teacher notes');
      if (dg.keptSession.meetingUrl?.trim()) preserved.push('Zoom link');

      const mergedLabels = dg.mergedSessions
        .map((m) => `${m.topic || m.lessonTitle || m.id}${isPlaceholderSession(m) ? ' [empty placeholder]' : ''}`)
        .join(' + ');

      actions.push({
        id: `dup_${dg.keptSession.id}`,
        category: mergedPlaceholders.length > 0 ? 'placeholder' : 'duplicate',
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId,
        date: dg.date,
        startTimeMmt: dg.startTimeMmt,
        beforeSummary: `${dg.mergedSessions.length + 1} sessions at ${dg.date} ${dg.startTimeMmt}: kept "${dg.keptSession.lessonTitle || dg.keptSession.topic}" + duplicate (${mergedLabels})`,
        afterSummary: `Merge into 1 session (${dg.keptSession.id}) & close ${dg.mergedSessions.length} duplicate/placeholder record(s)`,
        keptSessionId: dg.keptSession.id,
        closedSessionIds: dg.mergedSessions.map((m) => m.id),
        preservedItems: preserved,
      });
    }

    // Check for standalone redundant "Session 1" placeholder if the class already has a 1A session and 0 attendance on the placeholder
    const hasRealLesson1A = keptSessions.some((s) =>
      /-1A$/i.test((s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle)).trim())
    );
    const attSessionIds = new Set(attendance.map((a) => a.sessionId));
    const finalKept: ClassSession[] = [];

    for (const s of keptSessions) {
      if (
        isPlaceholderSession(s) &&
        !attSessionIds.has(s.id) &&
        !s.attendanceConfirmed &&
        !(s.lessonNotes && s.lessonNotes.trim()) &&
        hasRealLesson1A &&
        /^(?:[a-z0-9+]+\s+)?(?:live\s+)?session\s*#?1$/i.test((s.topic || s.lessonTitle || '').trim())
      ) {
        placeholderSessionsCount += 1;
        actions.push({
          id: `placeholder_${s.id}`,
          category: 'placeholder',
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          date: s.date,
          startTimeMmt: s.startTimeMmt,
          beforeSummary: `Empty placeholder "${s.topic || 'Session 1'}" with no lesson`,
          afterSummary: 'Close redundant placeholder (mark Cancelled)',
          closedSessionIds: [s.id],
          preservedItems: [],
        });
        continue;
      }
      finalKept.push(s);
    }

    const sortedKept = [...finalKept].sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );

    totalCleanActiveSessions += sortedKept.length;

    const isEmpowerOrder = (cohort.lessonPlanMode || 'empower_order') === 'empower_order';
    const includeOptional = cohort.includeOptionalLessons ?? true;
    const selectedSet =
      cohort.selectedLessonCodes && cohort.selectedLessonCodes.length > 0
        ? new Set(cohort.selectedLessonCodes.map((c) => c.toUpperCase()))
        : null;

    const structureItems = getStructureItemsForLevel(cohort.levelId, allLessons)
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

    sortedKept.forEach((sess, idx) => {
      const sessionNumber = idx + 1;
      const dupGroup = dupByKeptId.get(sess.id);
      const allIds = new Set([sess.id, ...(dupGroup ? dupGroup.mergedSessions.map((m) => m.id) : [])]);
      const { endMs } = getSessionTimeBoundsMs(sess, schoolTimeZone);
      const isPast = Number.isFinite(endMs) && endMs < nowMs;

      const hasAttendance =
        Boolean(sess.attendanceConfirmed) ||
        attendance.some(
          (a) =>
            allIds.has(a.sessionId) &&
            (a.status === 'Present' || a.status === 'Late' || a.confirmedByTeacher)
        );

      const targetStructure = isEmpowerOrder ? structureItems[idx] : undefined;
      const rawCode =
        sess.lessonCode || extractCanonicalLessonCode(sess.topic || sess.lessonTitle);
      const nextCode =
        isEmpowerOrder && targetStructure
          ? targetStructure.lessonCode
          : rawCode || targetStructure?.lessonCode || '';
      const nextStruct =
        targetStructure ||
        (nextCode ? getStructureItemByLessonCode(nextCode, allLessons) : undefined);
      const nextTitle = nextStruct
        ? formatCleanLessonTitle(
            nextStruct.lessonName,
            nextStruct.lessonCode,
            nextStruct.shortLessonCode
          )
        : formatCleanLessonTitle(sess.lessonTitle || sess.topic, nextCode);
      const nextUnitNum = nextStruct?.unitNumber || sess.unitNumber || 1;

      const wasPlaceholderWithoutLesson = isPlaceholderSession(sess) && Boolean(nextCode);
      if (wasPlaceholderWithoutLesson && !dupGroup) {
        placeholderSessionsCount += 1;
      }

      const teacherConfirmed = isSessionTeacherConfirmedCompleted(sess, schoolTimeZone, nowMs);
      const isUnconfirmedCompleted = sess.status === 'Completed' && !teacherConfirmed;
      const isStalePastScheduled =
        (isPast && sess.status === 'Scheduled') || isUnconfirmedCompleted;
      // Never auto-complete a past session without explicit teacher confirmation!
      const nextStatus: ClassSession['status'] = isStalePastScheduled
        ? isPast
          ? 'Not marked'
          : 'Scheduled'
        : sess.status;

      const titleOrCodeChanged =
        sess.classId !== cohort.id ||
        sess.className !== cohort.name ||
        sess.sessionNumber !== sessionNumber ||
        (nextCode && sess.lessonCode !== nextCode) ||
        (nextTitle && (sess.lessonTitle !== nextTitle || sess.topic !== nextTitle));

      if (isStalePastScheduled) {
        stalePastScheduledCount += 1;
      }

      if (isStalePastScheduled || wasPlaceholderWithoutLesson || titleOrCodeChanged || dupGroup) {
        const updatedPayload: Partial<ClassSession> = {
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          lessonLevelId: cohort.levelId,
          sessionNumber,
          unitNumber: nextUnitNum,
          ...(nextCode
            ? {
                lessonCode: nextCode,
                practiceSetId: nextStruct?.practiceSetId || `${nextCode}-PRAC`,
                studioLessonId: nextCode,
              }
            : {}),
          ...(nextTitle ? { lessonTitle: nextTitle, topic: nextTitle } : {}),
          attendanceConfirmed: hasAttendance,
          status: nextStatus,
        };

        if (isStalePastScheduled || wasPlaceholderWithoutLesson) {
          actions.push({
            id: `update_${sess.id}`,
            category: wasPlaceholderWithoutLesson ? 'placeholder' : 'stale_past_status',
            classId: cohort.id,
            className: cohort.name,
            levelId: cohort.levelId,
            date: sess.date,
            startTimeMmt: sess.startTimeMmt,
            beforeSummary: `${sess.topic || sess.lessonTitle || 'Session'} · status: "${sess.status}"${isUnconfirmedCompleted ? ' (unconfirmed)' : ''}`,
            afterSummary: `${nextCode ? `${nextCode} · ` : ''}${nextTitle} · status: "${nextStatus}"`,
            keptSessionId: sess.id,
            closedSessionIds: [],
            updatedSessionPayload: updatedPayload,
            preservedItems: hasAttendance ? ['Attendance kept (teacher can confirm Completed)'] : [],
          });
        } else if (dupGroup) {
          // Attach updatedSessionPayload onto the duplicate action row so the kept session also gets clean title & Empower order
          const existingDupAction = actions.find((a) => a.id === `dup_${sess.id}`);
          if (existingDupAction) {
            existingDupAction.updatedSessionPayload = updatedPayload;
          }
        } else if (titleOrCodeChanged) {
          actions.push({
            id: `norm_${sess.id}`,
            category: 'duplicate',
            classId: cohort.id,
            className: cohort.name,
            levelId: cohort.levelId,
            date: sess.date,
            startTimeMmt: sess.startTimeMmt,
            beforeSummary: `${sess.topic || sess.lessonTitle || 'Session'}`,
            afterSummary: `Session #${sessionNumber} · ${nextCode ? `${nextCode} · ` : ''}${nextTitle}`,
            keptSessionId: sess.id,
            closedSessionIds: [],
            updatedSessionPayload: updatedPayload,
            preservedItems: [],
          });
        }
      }
    });
  }

  const hasAnyChanges =
    duplicateSessionsCount > 0 ||
    placeholderSessionsCount > 0 ||
    orphanSessionsCount > 0 ||
    stalePastScheduledCount > 0 ||
    actions.length > 0;

  return {
    totalRawActiveSessions: activeRawSessions.length,
    totalCleanActiveSessions,
    duplicateSessionsCount,
    placeholderSessionsCount,
    orphanSessionsCount,
    stalePastScheduledCount,
    orphanClassIdsToArchive: Array.from(orphanClassIdsToArchive),
    actions,
    hasAnyChanges,
  };
}

export async function applyScheduleCleanupFixes(params: {
  report: ScheduleCleanupReport;
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  homework?: HomeworkAssignment[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{
  mergedOrClosedCount: number;
  updatedSessionsCount: number;
  archivedOrphanClassesCount: number;
  repointedRecordsCount: number;
}> {
  const {
    report,
    sessions,
    attendance,
    homework = [],
    lessonItems = [],
    classLessons = [],
    actor,
  } = params;

  const nowIso = new Date().toISOString();
  const sessionById = new Map(sessions.map((s) => [s.id, s]));

  // Map closedSessionId -> keptSessionId (when merged)
  const mergedToKept = new Map<string, string>();
  const keptPayloadById = new Map<string, Partial<ClassSession>>();
  const closedSessionIdSet = new Set<string>();

  for (const act of report.actions) {
    if (act.keptSessionId && act.updatedSessionPayload) {
      keptPayloadById.set(act.keptSessionId, {
        ...(keptPayloadById.get(act.keptSessionId) || {}),
        ...act.updatedSessionPayload,
      });
    }
    for (const cid of act.closedSessionIds) {
      closedSessionIdSet.add(cid);
      if (act.keptSessionId) {
        mergedToKept.set(cid, act.keptSessionId);
      }
    }
  }

  // Use chunked batches (max 400 operations per batch)
  const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  let mergedOrClosedCount = 0;
  let updatedSessionsCount = 0;
  let archivedOrphanClassesCount = 0;
  let repointedRecordsCount = 0;

  // 1. Re-point attendance, homework, lessonItems, and classLessons from merged sessions to kept sessions (never delete!)
  for (const att of attendance) {
    const targetKeptId = mergedToKept.get(att.sessionId);
    if (!targetKeptId) continue;
    const newAttId = `${targetKeptId}_${att.studentId}`;
    ops.push((b) => {
      b.set(
        doc(db, 'attendance', newAttId),
        stripUndefinedDeep({
          ...att,
          id: newAttId,
          sessionId: targetKeptId,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    });
    repointedRecordsCount += 1;
  }

  for (const hw of homework) {
    if (!hw.sessionId) continue;
    const targetKeptId = mergedToKept.get(hw.sessionId);
    if (!targetKeptId) continue;
    ops.push((b) => {
      b.set(
        doc(db, 'homework', hw.id),
        stripUndefinedDeep({
          ...hw,
          sessionId: targetKeptId,
        }),
        { merge: true }
      );
    });
    repointedRecordsCount += 1;
  }

  for (const li of lessonItems) {
    if (!li.sessionId) continue;
    const targetKeptId = mergedToKept.get(li.sessionId);
    if (!targetKeptId) continue;
    ops.push((b) => {
      b.set(
        doc(db, 'lessonItems', li.id),
        stripUndefinedDeep({
          ...li,
          sessionId: targetKeptId,
        }),
        { merge: true }
      );
    });
    repointedRecordsCount += 1;
  }

  for (const cl of classLessons) {
    if (!cl.sessionId) continue;
    const targetKeptId = mergedToKept.get(cl.sessionId);
    if (!targetKeptId) continue;
    ops.push((b) => {
      b.set(
        doc(db, 'classLessons', cl.id),
        stripUndefinedDeep({
          ...cl,
          sessionId: targetKeptId,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    });
    repointedRecordsCount += 1;
  }

  // 2. Update kept sessions (with merged notes/Zoom/students + updated status Not marked + clean lesson title)
  for (const [keptId, patch] of keptPayloadById.entries()) {
    if (closedSessionIdSet.has(keptId)) continue;
    const baseSess = sessionById.get(keptId);
    if (!baseSess) continue;

    // Also merge any notes, meetingUrl, or studentIds from sessions merged into keptId
    let mergedNotes = baseSess.lessonNotes || '';
    let mergedMeetingUrl = baseSess.meetingUrl || '';
    const mergedStudents = new Set<string>(baseSess.studentIds || []);
    for (const [closedId, targetId] of mergedToKept.entries()) {
      if (targetId !== keptId) continue;
      const dupSess = sessionById.get(closedId);
      if (!dupSess) continue;
      if (dupSess.lessonNotes && dupSess.lessonNotes.trim() && !mergedNotes.includes(dupSess.lessonNotes.trim())) {
        mergedNotes = mergedNotes
          ? `${mergedNotes}\n${dupSess.lessonNotes.trim()}`.slice(0, 1900)
          : dupSess.lessonNotes.trim().slice(0, 1900);
      }
      if (!mergedMeetingUrl && dupSess.meetingUrl) {
        mergedMeetingUrl = dupSess.meetingUrl;
      }
      for (const sid of dupSess.studentIds || []) mergedStudents.add(sid);
    }

    const nextPayload: Record<string, unknown> = {
      ...baseSess,
      ...patch,
      studentIds: Array.from(mergedStudents).slice(0, 50),
      ...(mergedMeetingUrl ? { meetingUrl: mergedMeetingUrl } : {}),
      ...(mergedNotes ? { lessonNotes: mergedNotes } : {}),
      updatedAt: nowIso,
    };
    if (patch.status && patch.status !== 'Completed') {
      delete nextPayload.completedBy;
      delete nextPayload.completedByName;
      delete nextPayload.completedByRole;
      delete nextPayload.completedAt;
      delete nextPayload.completedEarlyConfirmed;
    }

    ops.push((b) => {
      b.set(doc(db, 'sessions', keptId), stripUndefinedDeep(nextPayload));
    });
    updatedSessionsCount += 1;
  }

  // 3. Close duplicate, placeholder, and orphan sessions by marking status: 'Cancelled' (never delete!)
  for (const closedId of closedSessionIdSet) {
    const baseSess = sessionById.get(closedId);
    if (!baseSess) continue;
    ops.push((b) => {
      b.set(
        doc(db, 'sessions', closedId),
        stripUndefinedDeep({
          ...baseSess,
          status: 'Cancelled' as const,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    });
    mergedOrClosedCount += 1;
  }

  // 4. Archive orphan/test class cohorts (like "Pre-Inter") if Owner/Admin
  if (actor.role === 'owner' || actor.role === 'admin') {
    for (const orphanClassId of report.orphanClassIdsToArchive) {
      ops.push((b) => {
        b.update(doc(db, 'classes', orphanClassId), {
          status: 'Archived',
          joinCodeActive: false,
          published: false,
          updatedAt: nowIso,
        });
      });
      archivedOrphanClassesCount += 1;
    }
  }

  const CHUNK_SIZE = 380;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }

  await writeAuditLog(
    actor,
    'SCHEDULE_CLEANUP_APPLIED',
    'schedule',
    'all_sessions',
    'Clean Schedule',
    `Merged/closed ${mergedOrClosedCount} duplicate, placeholder & orphan session(s), updated ${updatedSessionsCount} session(s) (past status Not marked & Empower titles), re-pointed ${repointedRecordsCount} record(s), archived ${archivedOrphanClassesCount} test/orphan class(es).`
  ).catch(() => undefined);

  return {
    mergedOrClosedCount,
    updatedSessionsCount,
    archivedOrphanClassesCount,
    repointedRecordsCount,
  };
}

// ==========================================
// SESSION STATUS CONTROL (OWNER / CLASS TEACHER ONLY) & UNCONFIRMED DONE CLEANUP
// ==========================================

export async function updateSessionCompletionStatus(params: {
  session: ClassSession;
  cohort?: ClassCohort | null;
  nextStatus: 'Scheduled' | 'Completed' | 'Missed' | 'Cancelled' | 'Not marked';
  actor: {
    uid: string;
    email?: string;
    displayName?: string;
    role: UserRole;
  };
  earlyConfirmed?: boolean;
  note?: string;
}): Promise<ClassSession> {
  const { session, cohort, nextStatus, actor, earlyConfirmed = false, note } = params;
  const isOwnerOrAdmin = actor.role === 'owner' || actor.role === 'admin';
  const isTeacherOfClass =
    actor.role === 'teacher' &&
    ((session.teacherIds || []).includes(actor.uid) ||
      (cohort?.teacherIds || []).includes(actor.uid));

  if (!isOwnerOrAdmin && !isTeacherOfClass) {
    throw new Error(
      'Permission denied: Only the Owner/Admin or an assigned teacher of this class can update session status.'
    );
  }

  const todayMmtIso = getMyanmarTodayIso();
  const isFutureDate = session.date > todayMmtIso;
  if (nextStatus === 'Completed' && isFutureDate && !earlyConfirmed) {
    throw new Error(
      `This session is scheduled in the future (${session.date}). Please confirm if you want to mark it Completed early.`
    );
  }

  const nowIso = new Date().toISOString();
  const actorName = (actor.displayName || actor.email || 'Teacher').slice(0, 120);
  const historyEntry: SessionStatusHistoryEntry = {
    status: nextStatus,
    fromStatus: session.status,
    toStatus: nextStatus,
    changedBy: actor.uid,
    changedByName: actorName,
    changedByRole: actor.role,
    changedAt: nowIso,
    ...(isFutureDate && nextStatus === 'Completed' ? { earlyConfirmed: true } : {}),
    ...(note?.trim() ? { note: note.trim().slice(0, 300) } : {}),
  };

  const nextHistory = [...(session.statusHistory || []), historyEntry].slice(-25);

  const updatedSession: ClassSession = {
    ...session,
    status: nextStatus,
    statusHistory: nextHistory,
    updatedAt: nowIso,
    ...(nextStatus === 'Completed'
      ? {
          completedBy: actor.uid,
          completedByName: actorName,
          completedByRole: actor.role,
          completedAt: nowIso,
          completedEarlyConfirmed: Boolean(isFutureDate && earlyConfirmed),
        }
      : {
          completedBy: undefined,
          completedByName: undefined,
          completedByRole: undefined,
          completedAt: undefined,
          completedEarlyConfirmed: undefined,
        }),
  };

  const mergedStudentIds = Array.from(
    new Set([...(session.studentIds || []), ...(cohort?.studentIds || [])].filter(Boolean))
  ).slice(0, 50);
  const shouldSyncStudentIds =
    mergedStudentIds.length > (session.studentIds || []).length;

  try {
    const runStatusUpdate = async () => {
      if (nextStatus === 'Completed') {
        await updateDoc(doc(db, 'sessions', session.id), {
          status: 'Completed',
          completedBy: actor.uid,
          completedByName: actorName,
          completedByRole: actor.role,
          completedAt: nowIso,
          completedEarlyConfirmed: Boolean(isFutureDate && earlyConfirmed),
          statusHistory: nextHistory,
          updatedAt: nowIso,
          ...(shouldSyncStudentIds ? { studentIds: mergedStudentIds } : {}),
        });
      } else {
        await updateDoc(doc(db, 'sessions', session.id), {
          status: nextStatus,
          completedBy: deleteField(),
          completedByName: deleteField(),
          completedByRole: deleteField(),
          completedAt: deleteField(),
          completedEarlyConfirmed: deleteField(),
          statusHistory: nextHistory,
          updatedAt: nowIso,
          ...(shouldSyncStudentIds ? { studentIds: mergedStudentIds } : {}),
        });
      }
    };

    try {
      await runStatusUpdate();
    } catch (updateErr) {
      const errCode = (updateErr as { code?: string })?.code || '';
      const errMsg = updateErr instanceof Error ? updateErr.message : String(updateErr || '');
      const isNotFound =
        errCode === 'not-found' || /no document to update|not-found/i.test(errMsg);
      if (!isNotFound) {
        throw updateErr;
      }
      // Session was synthesized client-side or not yet persisted — materialize it cleanly
      const enrichedSession: ClassSession = {
        ...updatedSession,
        teacherIds:
          updatedSession.teacherIds && updatedSession.teacherIds.length > 0
            ? updatedSession.teacherIds
            : cohort?.teacherIds || [],
        studentIds:
          updatedSession.studentIds && updatedSession.studentIds.length > 0
            ? updatedSession.studentIds
            : cohort?.studentIds || [],
        ...(cohort?.guardianIds && !updatedSession.guardianIds
          ? { guardianIds: cohort.guardianIds }
          : {}),
      };
      await setDoc(doc(db, 'sessions', session.id), toFirestoreSessionPayload(enrichedSession));
    }

    await writeAuditLog(
      {
        uid: actor.uid,
        email: actor.email || actorName,
        role: actor.role,
      },
      nextStatus === 'Completed'
        ? isFutureDate
          ? 'SESSION_MARKED_COMPLETED_EARLY'
          : 'SESSION_MARKED_COMPLETED'
        : 'SESSION_STATUS_UPDATED',
      'sessions',
      session.id,
      `${session.className} · ${session.lessonCode || session.topic} (${session.date})`,
      `Status changed from "${session.status}" to "${nextStatus}" by ${actorName} (${actor.role})${isFutureDate && nextStatus === 'Completed' ? ' [Early completion confirmed]' : ''}`
    ).catch(() => undefined);

    return updatedSession;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sessions/${session.id}`);
    throw error;
  }
}

export interface UnconfirmedDoneSessionRow {
  sessionId: string;
  classId: string;
  className: string;
  levelId: string;
  sessionNumber: number;
  date: string;
  startTimeMmt: string;
  lessonCode: string;
  lessonTitle: string;
  currentStatus: string;
  reason: 'unconfirmed_completed' | 'future_completed' | 'stale_past_scheduled';
  targetStatus: 'Scheduled' | 'Not marked';
}

export interface UnconfirmedStudentDoneRow {
  studentId: string;
  studentName: string;
  studentEmail: string;
  classNames: string[];
  completedLessonIdsToClear: string[];
}

export interface UnconfirmedDoneClassSummary {
  classId: string;
  className: string;
  levelId: string;
  teacherConfirmedCompletedCount: number;
  unconfirmedSessionsCount: number;
  futureDoneSessionsCount: number;
  pastUnmarkedScheduledCount: number;
  studentsWithSelfMarkedDoneCount: number;
  sessionsToReset: UnconfirmedDoneSessionRow[];
}

export interface UnconfirmedDoneCleanupReport {
  totalSessionsToReset: number;
  totalFutureDoneSessions: number;
  totalUnconfirmedCompletedSessions: number;
  totalPastScheduledToUnmarked: number;
  totalStudentsToClear: number;
  totalStudentDoneKeysToClear: number;
  classSummaries: UnconfirmedDoneClassSummary[];
  studentsToClear: UnconfirmedStudentDoneRow[];
  hasAnyChanges: boolean;
}

export function buildUnconfirmedDoneCleanupReport(params: {
  classes: ClassCohort[];
  sessions: ClassSession[];
  users: UserProfile[];
  todayMmtIso?: string;
}): UnconfirmedDoneCleanupReport {
  const {
    classes,
    sessions,
    users,
    todayMmtIso = getMyanmarTodayIso(),
  } = params;

  const sessionsByClass = new Map<string, ClassSession[]>();

  for (const s of sessions) {
    if (s.status === 'Cancelled' || (s.status as string) === 'Archived') continue;
    const list = sessionsByClass.get(s.classId) || [];
    list.push(s);
    sessionsByClass.set(s.classId, list);
  }

  const classSummaries: UnconfirmedDoneClassSummary[] = [];
  let totalSessionsToReset = 0;
  let totalFutureDoneSessions = 0;
  let totalUnconfirmedCompletedSessions = 0;
  let totalPastScheduledToUnmarked = 0;

  for (const cohort of classes) {
    const rawList = (sessionsByClass.get(cohort.id) || []).sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );
    const sessionsToReset: UnconfirmedDoneSessionRow[] = [];
    let teacherConfirmedCompletedCount = 0;
    let unconfirmedSessionsCount = 0;
    let futureDoneSessionsCount = 0;
    let pastUnmarkedScheduledCount = 0;

    rawList.forEach((sess, idx) => {
      const sessionNumber = sess.sessionNumber || idx + 1;
      const isFuture = sess.date > todayMmtIso;
      const isPast = sess.date < todayMmtIso;
      const teacherConfirmed = isSessionTeacherConfirmedCompleted(sess);

      if (teacherConfirmed) {
        teacherConfirmedCompletedCount += 1;
      }

      if (sess.status === 'Completed' && !teacherConfirmed) {
        const targetStatus: 'Scheduled' | 'Not marked' = isPast ? 'Not marked' : 'Scheduled';
        const reason = isFuture ? 'future_completed' : 'unconfirmed_completed';
        if (isFuture) {
          futureDoneSessionsCount += 1;
          totalFutureDoneSessions += 1;
        } else {
          unconfirmedSessionsCount += 1;
          totalUnconfirmedCompletedSessions += 1;
        }
        sessionsToReset.push({
          sessionId: sess.id,
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          sessionNumber,
          date: sess.date,
          startTimeMmt: sess.startTimeMmt,
          lessonCode: sess.lessonCode || '',
          lessonTitle: sess.lessonTitle || sess.topic || `Session #${sessionNumber}`,
          currentStatus: isFuture
            ? 'Completed (Future date — unconfirmed)'
            : 'Completed (No teacher completedBy)',
          reason,
          targetStatus,
        });
      } else if (isPast && sess.status === 'Scheduled') {
        pastUnmarkedScheduledCount += 1;
        totalPastScheduledToUnmarked += 1;
        sessionsToReset.push({
          sessionId: sess.id,
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          sessionNumber,
          date: sess.date,
          startTimeMmt: sess.startTimeMmt,
          lessonCode: sess.lessonCode || '',
          lessonTitle: sess.lessonTitle || sess.topic || `Session #${sessionNumber}`,
          currentStatus: 'Scheduled (Past date — showed auto-Done in student view)',
          reason: 'stale_past_scheduled',
          targetStatus: 'Not marked',
        });
      }
    });

    const enrolledSet = new Set(cohort.studentIds || []);
    const studentsWithSelfMarkedDoneCount = users.filter(
      (u) => enrolledSet.has(u.uid) && (u.completedLessonIds || []).length > 0
    ).length;

    totalSessionsToReset += sessionsToReset.length;

    if (sessionsToReset.length > 0 || studentsWithSelfMarkedDoneCount > 0) {
      classSummaries.push({
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId,
        teacherConfirmedCompletedCount,
        unconfirmedSessionsCount,
        futureDoneSessionsCount,
        pastUnmarkedScheduledCount,
        studentsWithSelfMarkedDoneCount,
        sessionsToReset,
      });
    }
  }

  const studentsToClear: UnconfirmedStudentDoneRow[] = [];
  let totalStudentDoneKeysToClear = 0;

  for (const u of users) {
    const keys = u.completedLessonIds || [];
    if (keys.length === 0) continue;
    const enrolledClasses = classes
      .filter((c) => (c.studentIds || []).includes(u.uid))
      .map((c) => c.name);
    totalStudentDoneKeysToClear += keys.length;
    studentsToClear.push({
      studentId: u.uid,
      studentName: u.displayName || u.name || u.email,
      studentEmail: u.email,
      classNames: enrolledClasses,
      completedLessonIdsToClear: keys,
    });
  }

  return {
    totalSessionsToReset,
    totalFutureDoneSessions,
    totalUnconfirmedCompletedSessions,
    totalPastScheduledToUnmarked,
    totalStudentsToClear: studentsToClear.length,
    totalStudentDoneKeysToClear,
    classSummaries,
    studentsToClear,
    hasAnyChanges: totalSessionsToReset > 0 || studentsToClear.length > 0,
  };
}

export async function applyUnconfirmedDoneCleanup(params: {
  report: UnconfirmedDoneCleanupReport;
  sessions: ClassSession[];
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{
  resetSessionsCount: number;
  clearedStudentProfilesCount: number;
}> {
  const { report, sessions, actor } = params;
  const nowIso = new Date().toISOString();
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  let resetSessionsCount = 0;
  let clearedStudentProfilesCount = 0;

  for (const summary of report.classSummaries) {
    for (const row of summary.sessionsToReset) {
      const existing = sessionById.get(row.sessionId);
      if (!existing) continue;
      ops.push((b) => {
        b.update(doc(db, 'sessions', row.sessionId), {
          status: row.targetStatus,
          completedBy: deleteField(),
          completedByName: deleteField(),
          completedByRole: deleteField(),
          completedAt: deleteField(),
          completedEarlyConfirmed: deleteField(),
          updatedAt: nowIso,
        });
      });
      resetSessionsCount += 1;
    }
  }

  for (const stu of report.studentsToClear) {
    ops.push((b) => {
      b.update(doc(db, 'users', stu.studentId), {
        completedLessonIds: [],
        updatedAt: nowIso,
      });
    });
    clearedStudentProfilesCount += 1;
  }

  const CHUNK_SIZE = 380;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }

  await writeAuditLog(
    actor,
    'UNCONFIRMED_DONE_CLEANUP_APPLIED',
    'sessions',
    'all_classes',
    'Clean Unconfirmed Done Status',
    `Reset ${resetSessionsCount} unconfirmed/auto-Done session(s) to real status (Scheduled / Not marked) and cleared self-marked completedLessonIds on ${clearedStudentProfilesCount} student profile(s). Attendance, practice attempts, homework, and scores kept intact.`
  ).catch(() => undefined);

  return {
    resetSessionsCount,
    clearedStudentProfilesCount,
  };
}

// ==========================================
// PRACTICE OPEN_NOW MIGRATION (Preview First, Apply After Confirmation)
// ==========================================

export interface PracticeOpenNowQuizMigrationRow {
  quizId: string;
  lessonCode: string;
  title: string;
  levelId: string;
  levelLabel: string;
  beforeDefaultMode: string;
  beforeReleaseAt: string | null;
  classOverrides: Array<{ classId: string; className: string; mode: string }>;
  isOwnerDeliberateHidden: boolean;
  afterMode: 'open_now' | 'hidden';
}

export interface PracticeOpenNowLevelSummary {
  levelId: string;
  levelLabel: string;
  quizzesToOpenCount: number;
  sessionsToOpenCount: number;
  lessonItemsToOpenCount: number;
}

export interface PracticeOpenNowClassSummary {
  classId: string;
  className: string;
  levelId: string;
  levelLabel: string;
  beforeDefaultReleaseMode: string;
  scheduledSessionsCount: number;
  quizClassOverridesCount: number;
  futureLessonItemsCount: number;
  wrongDec31DatesCount: number;
  sampleLessonCodes: string[];
  needsMigration: boolean;
}

export interface PracticeOpenNowMigrationReport {
  totalQuizzesToOpen: number;
  totalClassesToOpen: number;
  totalSessionsToOpen: number;
  totalLessonItemsToOpen: number;
  totalWrongDec31Dates: number;
  ownerDeliberateHiddenQuizzes: PracticeOpenNowQuizMigrationRow[];
  quizRows: PracticeOpenNowQuizMigrationRow[];
  levelSummaries: PracticeOpenNowLevelSummary[];
  classSummaries: PracticeOpenNowClassSummary[];
  sessionIdsToOpen: string[];
  lessonItemIdsToOpen: Array<{ id: string; targetReleaseDate: string }>;
  hasAnyChanges: boolean;
}

export function buildPracticeOpenNowMigrationReport(params: {
  quizzes: Quiz[];
  classes: ClassCohort[];
  sessions: ClassSession[];
  lessonItems: LessonItem[];
  todayMmtIso?: string;
}): PracticeOpenNowMigrationReport {
  const {
    quizzes,
    classes,
    sessions,
    lessonItems,
    todayMmtIso = getMyanmarTodayIso(),
  } = params;

  const classById = new Map<string, ClassCohort>(classes.map((c) => [c.id, c]));
  const quizRows: PracticeOpenNowQuizMigrationRow[] = [];
  const ownerDeliberateHiddenQuizzes: PracticeOpenNowQuizMigrationRow[] = [];
  let totalWrongDec31Dates = 0;

  const levelMap = new Map<string, PracticeOpenNowLevelSummary>();
  const ensureLevelEntry = (rawLevelId: string): PracticeOpenNowLevelSummary => {
    const norm = normalizeLevelId(rawLevelId || 'B1');
    const existing = levelMap.get(norm);
    if (existing) return existing;
    const created: PracticeOpenNowLevelSummary = {
      levelId: norm,
      levelLabel: formatFullCanonicalLevelLabel(norm),
      quizzesToOpenCount: 0,
      sessionsToOpenCount: 0,
      lessonItemsToOpenCount: 0,
    };
    levelMap.set(norm, created);
    return created;
  };

  for (const q of quizzes) {
    const beforeDefaultMode = q.defaultReleaseMode || 'open_now';
    const beforeReleaseAt = q.releaseAt || null;
    const hasFutureOrStaleReleaseAt = Boolean(
      beforeReleaseAt && beforeReleaseAt.slice(0, 10) > todayMmtIso
    );
    if (beforeReleaseAt && beforeReleaseAt.includes('12-31')) {
      totalWrongDec31Dates += 1;
    }

    const classOverrides: Array<{ classId: string; className: string; mode: string }> = [];
    if (q.releaseModeByClass) {
      for (const [cid, mode] of Object.entries(q.releaseModeByClass)) {
        if (mode !== 'open_now') {
          classOverrides.push({
            classId: cid,
            className: classById.get(cid)?.name || cid,
            mode,
          });
        }
      }
    }

    const isOwnerDeliberateHidden =
      Boolean(q.editedByOwner) &&
      (beforeDefaultMode === 'hidden' ||
        classOverrides.some((o) => o.mode === 'hidden'));

    const needsQuizMigration =
      beforeDefaultMode !== 'open_now' ||
      Boolean(beforeReleaseAt) ||
      hasFutureOrStaleReleaseAt ||
      classOverrides.length > 0 ||
      q.published === false;

    if (!needsQuizMigration) continue;

    const row: PracticeOpenNowQuizMigrationRow = {
      quizId: q.id,
      lessonCode: q.lessonCode || extractCanonicalLessonCode(q.id || q.title) || q.id,
      title: q.title,
      levelId: normalizeLevelId(q.levelId || 'B1'),
      levelLabel: formatFullCanonicalLevelLabel(q.levelId || 'B1'),
      beforeDefaultMode,
      beforeReleaseAt,
      classOverrides,
      isOwnerDeliberateHidden,
      afterMode: isOwnerDeliberateHidden ? 'hidden' : 'open_now',
    };

    if (isOwnerDeliberateHidden) {
      ownerDeliberateHiddenQuizzes.push(row);
    } else {
      quizRows.push(row);
      ensureLevelEntry(q.levelId).quizzesToOpenCount += 1;
    }
  }

  const sessionIdsToOpen: string[] = [];
  const sessionsToOpenByClass = new Map<string, ClassSession[]>();
  for (const s of sessions) {
    if (s.status === 'Cancelled' || (s.status as string) === 'Archived') continue;
    const mode = s.practiceReleaseMode;
    if (!mode || mode !== 'open_now') {
      sessionIdsToOpen.push(s.id);
      const list = sessionsToOpenByClass.get(s.classId) || [];
      list.push(s);
      sessionsToOpenByClass.set(s.classId, list);
      ensureLevelEntry(s.levelId).sessionsToOpenCount += 1;
    }
  }

  const lessonItemIdsToOpen: Array<{ id: string; targetReleaseDate: string }> = [];
  const lessonItemsByClass = new Map<string, LessonItem[]>();
  for (const li of lessonItems) {
    const isFutureRelease = Boolean(li.releaseDate && li.releaseDate.slice(0, 10) > todayMmtIso);
    const isDec31 = Boolean(li.releaseDate && li.releaseDate.includes('12-31'));
    if (isDec31) {
      totalWrongDec31Dates += 1;
    }
    if (isFutureRelease || isDec31 || li.published === false) {
      const parentCls = li.classId ? classById.get(li.classId) : undefined;
      const targetDate = parentCls?.startDate || todayMmtIso;
      lessonItemIdsToOpen.push({ id: li.id, targetReleaseDate: targetDate });
      if (li.classId) {
        const list = lessonItemsByClass.get(li.classId) || [];
        list.push(li);
        lessonItemsByClass.set(li.classId, list);
      }
      ensureLevelEntry(li.levelId).lessonItemsToOpenCount += 1;
    }
  }

  const classSummaries: PracticeOpenNowClassSummary[] = [];
  let totalClassesToOpen = 0;

  for (const cohort of classes) {
    if (isOrphanOrTestClass(cohort.id, cohort.name, cohort)) continue;
    const clsSessionsToOpen = sessionsToOpenByClass.get(cohort.id) || [];
    const clsLessonItemsToOpen = lessonItemsByClass.get(cohort.id) || [];
    const quizOverridesCount = quizRows.filter((qr) =>
      qr.classOverrides.some((co) => co.classId === cohort.id)
    ).length;

    let wrongDec31InSchedule = 0;
    const futureScheduleCodes: string[] = [];
    for (const [code, dateStr] of Object.entries(cohort.lessonSchedule || {})) {
      if (dateStr.includes('12-31')) {
        wrongDec31InSchedule += 1;
        totalWrongDec31Dates += 1;
      }
      if (dateStr > todayMmtIso) {
        futureScheduleCodes.push(`${code} (${dateStr})`);
      }
    }

    const beforeDefaultReleaseMode = cohort.defaultReleaseMode || 'follow_schedule';
    const classNeedsOpen =
      beforeDefaultReleaseMode !== 'open_now' ||
      clsSessionsToOpen.length > 0 ||
      quizOverridesCount > 0 ||
      clsLessonItemsToOpen.length > 0;

    if (classNeedsOpen) {
      totalClassesToOpen += 1;
    }

    const sampleCodes = Array.from(
      new Set([
        ...clsSessionsToOpen
          .map((s) => s.lessonCode || extractCanonicalLessonCode(s.topic || s.lessonTitle))
          .filter(Boolean),
        ...futureScheduleCodes.slice(0, 6),
      ])
    ).slice(0, 8) as string[];

    classSummaries.push({
      classId: cohort.id,
      className: cohort.name,
      levelId: normalizeLevelId(cohort.levelId),
      levelLabel: formatFullCanonicalLevelLabel(cohort.levelId),
      beforeDefaultReleaseMode,
      scheduledSessionsCount: clsSessionsToOpen.length,
      quizClassOverridesCount: quizOverridesCount,
      futureLessonItemsCount: clsLessonItemsToOpen.length,
      wrongDec31DatesCount: wrongDec31InSchedule,
      sampleLessonCodes: sampleCodes,
      needsMigration: classNeedsOpen,
    });
  }

  const levelSummaries = Array.from(levelMap.values()).sort((a, b) =>
    a.levelId.localeCompare(b.levelId)
  );

  const hasAnyChanges =
    quizRows.length > 0 ||
    totalClassesToOpen > 0 ||
    sessionIdsToOpen.length > 0 ||
    lessonItemIdsToOpen.length > 0;

  return {
    totalQuizzesToOpen: quizRows.length,
    totalClassesToOpen,
    totalSessionsToOpen: sessionIdsToOpen.length,
    totalLessonItemsToOpen: lessonItemIdsToOpen.length,
    totalWrongDec31Dates,
    ownerDeliberateHiddenQuizzes,
    quizRows,
    levelSummaries,
    classSummaries,
    sessionIdsToOpen,
    lessonItemIdsToOpen,
    hasAnyChanges,
  };
}

export async function applyPracticeOpenNowMigration(params: {
  report: PracticeOpenNowMigrationReport;
  quizzes: Quiz[];
  classes: ClassCohort[];
  keepOwnerHidden?: boolean;
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{
  migratedQuizzesCount: number;
  migratedClassesCount: number;
  migratedSessionsCount: number;
  migratedLessonItemsCount: number;
}> {
  const { report, quizzes, classes, keepOwnerHidden = true, actor } = params;
  const nowIso = new Date().toISOString();
  const quizById = new Map<string, Quiz>(quizzes.map((q) => [q.id, q]));
  const classById = new Map<string, ClassCohort>(classes.map((c) => [c.id, c]));

  const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  let migratedQuizzesCount = 0;
  let migratedClassesCount = 0;
  let migratedSessionsCount = 0;
  let migratedLessonItemsCount = 0;

  const targetQuizRows = keepOwnerHidden
    ? report.quizRows
    : [...report.quizRows, ...report.ownerDeliberateHiddenQuizzes];

  for (const row of targetQuizRows) {
    const q = quizById.get(row.quizId);
    if (!q) continue;
    const cleanedOverrides: Record<string, 'follow_schedule' | 'open_now' | 'hidden'> = {};
    for (const cid of Object.keys(q.releaseModeByClass || {})) {
      cleanedOverrides[cid] = 'open_now';
    }
    ops.push((b) => {
      b.update(doc(db, 'quizzes', q.id), {
        defaultReleaseMode: 'open_now',
        releaseModeByClass: cleanedOverrides,
        releaseAt: deleteField(),
        published: true,
        updatedAt: nowIso,
      });
    });
    migratedQuizzesCount += 1;
  }

  for (const cs of report.classSummaries) {
    if (!cs.needsMigration) continue;
    const cohort = classById.get(cs.classId);
    if (!cohort) continue;
    ops.push((b) => {
      b.update(doc(db, 'classes', cohort.id), {
        defaultReleaseMode: 'open_now',
        updatedAt: nowIso,
      });
    });
    migratedClassesCount += 1;
  }

  for (const sid of report.sessionIdsToOpen) {
    ops.push((b) => {
      b.update(doc(db, 'sessions', sid), {
        practiceReleaseMode: 'open_now',
        updatedAt: nowIso,
      });
    });
    migratedSessionsCount += 1;
  }

  for (const liRow of report.lessonItemIdsToOpen) {
    ops.push((b) => {
      b.update(doc(db, 'lessonItems', liRow.id), {
        releaseDate: liRow.targetReleaseDate,
        published: true,
      });
    });
    migratedLessonItemsCount += 1;
  }

  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }

  await writeAuditLog(
    actor,
    'PRACTICE_OPEN_NOW_MIGRATION_APPLIED',
    'quizzes',
    'all_practice_sets',
    'Practice Release Mode -> open_now',
    `Opened ${migratedQuizzesCount} practice set(s), ${migratedClassesCount} class default(s), ${migratedSessionsCount} session(s), and ${migratedLessonItemsCount} lesson item(s) to open_now. Student attempts, scores, and results untouched.`
  ).catch(() => undefined);

  return {
    migratedQuizzesCount,
    migratedClassesCount,
    migratedSessionsCount,
    migratedLessonItemsCount,
  };
}

// ==========================================
// Part 11: Client Error Logging (/errorLogs) & Missing-Array-Field Repair Tool
// ==========================================

let lastClientErrorLogAtMs = 0;
const recentClientErrorFingerprints = new Map<string, number>();

function redactEmailsFromLogText(text: string): string {
  return String(text || '').replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    '[redacted-email]'
  );
}

function resolveSignedInErrorIdentity(
  explicitUserId?: string,
  explicitUserRole?: string
): { userId: string; userRole: string } {
  const authUid = auth.currentUser?.uid || '';
  const uid = (explicitUserId || authUid || '').trim().slice(0, 128);
  // Firestore rules strictly require incoming().userId == request.auth.uid
  if (!uid || !authUid || uid !== authUid) {
    return { userId: '', userRole: 'unknown' };
  }
  let role = (explicitUserRole || '').trim();
  if ((!role || role === 'unknown') && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`heinfinity_cached_profile_${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { role?: string };
        if (parsed?.role) role = String(parsed.role);
      }
    } catch {
      // Ignore storage parse errors
    }
    if (!role || role === 'unknown') {
      const path = window.location.pathname || '';
      if (path.startsWith('/app')) role = 'student';
      else if (path.startsWith('/teach')) role = 'teacher';
      else if (path.startsWith('/admin')) role = 'owner';
    }
  }
  return { userId: uid, userRole: (role || 'unknown').slice(0, 40) };
}

export async function logClientErrorToFirestore(params: {
  message: string;
  stack?: string;
  route?: string;
  userId?: string;
  userEmail?: string;
  userRole?: string;
  componentName?: string;
}): Promise<void> {
  // Never write to Firestore when quota is paused or if the error itself is a quota error
  if (isQuotaPaused()) return;
  const rawMessage = redactEmailsFromLogText(params.message || 'Unknown client error').trim();
  if (!rawMessage || isFirestoreQuotaError(rawMessage) || /errorLogs/i.test(rawMessage)) {
    return;
  }

  const identity = resolveSignedInErrorIdentity(params.userId, params.userRole);
  if (!identity.userId) return;

  const compName = String(params.componentName || 'App').trim().slice(0, 120) || 'App';
  const nowMs = Date.now();
  const fingerprint = `${compName}::${rawMessage.slice(0, 180)}`;
  const lastSameAt = recentClientErrorFingerprints.get(fingerprint) || 0;
  // Deduplicate identical errors within 60 seconds so retry loops never spam Firestore
  if (nowMs - lastSameAt < 60_000) return;
  // Client-side rate limit: at most 1 error log write every 10 seconds per tab
  if (nowMs - lastClientErrorLogAtMs < 10_000) return;

  lastClientErrorLogAtMs = nowMs;
  recentClientErrorFingerprints.set(fingerprint, nowMs);
  if (recentClientErrorFingerprints.size > 40) {
    const oldestKey = recentClientErrorFingerprints.keys().next().value;
    if (oldestKey) recentClientErrorFingerprints.delete(oldestKey);
  }

  const nowIso = new Date(nowMs).toISOString();
  const safeUidPart = identity.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'usr';
  const id = `err_${nowMs}_${safeUidPart}_${Math.random().toString(36).slice(2, 6)}`.slice(0, 128);
  const routeStr =
    String(
      params.route ||
        (typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/')
    )
      .trim()
      .slice(0, 300) || '/';

  const entry: ErrorLogEntry = {
    id,
    message: rawMessage.slice(0, 600),
    stack: redactEmailsFromLogText(params.stack || '').slice(0, 3500),
    route: routeStr,
    userId: identity.userId,
    userEmail: '',
    userRole: identity.userRole,
    componentName: compName,
    createdAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'errorLogs', id), entry);
  } catch (err) {
    console.warn('[Heinfinity ErrorLogger] Could not persist errorLog to Firestore:', err);
  }
}

// Wire automatic quota-safe reporting for Firestore errors, Student save errors, and unhandled runtime crashes
registerFirestoreErrorReporter(({ code, operationType, path, message }) => {
  const pathLabel = path || 'unknown-path';
  logClientErrorToFirestore({
    message: `[${code}] ${operationType.toUpperCase()} on ${pathLabel}: ${message}`,
    stack: `operationType: ${operationType}\npath: ${pathLabel}\ncode: ${code}`,
    componentName: `Firestore:${operationType}:${pathLabel.split('/')[0] || 'db'}`.slice(0, 120),
  }).catch(() => undefined);
});

registerStudentSaveErrorReporter(({ context, code, operationType, path, message }) => {
  const details = [
    operationType ? `operation: ${operationType}` : '',
    path ? `path: ${path}` : '',
    `code: ${code}`,
    `context: ${context}`,
  ]
    .filter(Boolean)
    .join('\n');
  logClientErrorToFirestore({
    message: `[${code}] ${context}: ${message}`,
    stack: details,
    componentName: `Save:${context}`.slice(0, 120),
  }).catch(() => undefined);
});

let globalWindowErrorHooksAttached = false;
if (typeof window !== 'undefined' && !globalWindowErrorHooksAttached) {
  globalWindowErrorHooksAttached = true;
  window.addEventListener('error', (event) => {
    const msg = event.message || event.error?.message || '';
    // Ignore benign browser ResizeObserver / HMR WebSocket noise
    if (!msg || /ResizeObserver loop|WebSocket/i.test(msg)) return;
    logClientErrorToFirestore({
      message: msg,
      stack: event.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`,
      componentName: 'WindowRuntimeError',
    }).catch(() => undefined);
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : String((reason as { message?: string })?.message || '');
    if (!msg || /ResizeObserver loop|WebSocket|quota/i.test(msg)) return;
    logClientErrorToFirestore({
      message: msg,
      stack: reason instanceof Error ? reason.stack || '' : '',
      componentName: 'UnhandledPromiseRejection',
    }).catch(() => undefined);
  });
}

export interface ErrorLogsPageResult {
  items: ErrorLogEntry[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function fetchErrorLogsPage(options?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<ErrorLogsPageResult> {
  const pageSize = Math.max(1, Math.min(50, options?.pageSize ?? 25));
  const cursor = options?.cursor ?? null;

  try {
    const orderedQuery = cursor
      ? query(
          collection(db, 'errorLogs'),
          orderBy('createdAt', 'desc'),
          startAfter(cursor),
          limit(pageSize + 1)
        )
      : query(collection(db, 'errorLogs'), orderBy('createdAt', 'desc'), limit(pageSize + 1));

    const snap = await getDocsWithCacheFallback(orderedQuery);
    if (!snap) return { items: [], lastDoc: null, hasMore: false };

    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = pageDocs.map((d) => d.data() as ErrorLogEntry);
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    return { items, lastDoc, hasMore };
  } catch {
    // Bounded fallback if createdAt index is unavailable
    try {
      const fallbackSnap = await getDocsWithCacheFallback(
        query(collection(db, 'errorLogs'), limit(pageSize))
      );
      if (!fallbackSnap) return { items: [], lastDoc: null, hasMore: false };
      const items = fallbackSnap.docs
        .map((d) => d.data() as ErrorLogEntry)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      return { items, lastDoc: null, hasMore: false };
    } catch {
      return { items: [], lastDoc: null, hasMore: false };
    }
  }
}

export async function fetchRecentErrorLogs(maxCount = 25): Promise<ErrorLogEntry[]> {
  const page = await fetchErrorLogsPage({ pageSize: Math.max(1, Math.min(50, maxCount)) });
  return page.items;
}

export async function deleteErrorLogEntry(logId: string): Promise<void> {
  const cleanId = (logId || '').trim();
  if (!cleanId) return;
  try {
    await deleteDoc(doc(db, 'errorLogs', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `errorLogs/${cleanId}`);
  }
}

export async function deleteErrorLogEntries(logIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(logIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    uniqueIds.slice(0, 50).forEach((id) => {
      batch.delete(doc(db, 'errorLogs', id));
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'errorLogs');
  }
}

export interface MissingArrayFieldDocIssue {
  collection: 'users' | 'classes' | 'enrollments' | 'sessions';
  docId: string;
  label: string;
  missingFields: string[];
  patch: Record<string, unknown>;
}

export interface MissingArrayFieldsAuditReport {
  usersMissingCount: number;
  classesMissingCount: number;
  enrollmentsMissingCount: number;
  sessionsMissingCount: number;
  totalDocsNeedingRepair: number;
  issues: MissingArrayFieldDocIssue[];
}

/**
 * Preview-first non-destructive audit of existing Firestore documents (`users`, `classes`, `enrollments`, `sessions`)
 * that are missing required array fields (`activeLevelIds`, `levelHistory`, `completedLessonIds`, `scheduleDays`,
 * `teacherIds`, `teacherNames`, `studentIds`, `guardianIds`, `topics`, etc.).
 */
export function buildMissingArrayFieldsAuditReport(params: {
  users: UserProfile[];
  classes: ClassCohort[];
  enrollments: Enrollment[];
  sessions: ClassSession[];
}): MissingArrayFieldsAuditReport {
  const issues: MissingArrayFieldDocIssue[] = [];
  let usersMissingCount = 0;
  let classesMissingCount = 0;
  let enrollmentsMissingCount = 0;
  let sessionsMissingCount = 0;

  const classById = new Map<string, ClassCohort>(params.classes.map((c) => [c.id, c]));
  const activeEnrLevelsByStudent = new Map<string, string[]>();
  for (const e of params.enrollments) {
    if (e.status === 'Active' && e.studentId && e.levelId) {
      const list = activeEnrLevelsByStudent.get(e.studentId) || [];
      if (!list.includes(e.levelId)) list.push(e.levelId);
      activeEnrLevelsByStudent.set(e.studentId, list);
    }
  }
  for (const c of params.classes) {
    if (c.status !== 'Archived' && c.levelId) {
      for (const sid of safeList(c.studentIds)) {
        const list = activeEnrLevelsByStudent.get(sid) || [];
        if (!list.includes(c.levelId)) list.push(c.levelId);
        activeEnrLevelsByStudent.set(sid, list);
      }
    }
  }

  for (const u of params.users) {
    const raw = u as unknown as Record<string, unknown>;
    const missing: string[] = [];
    const patch: Record<string, unknown> = {};
    const inferredLevels = activeEnrLevelsByStudent.get(u.uid) || [];

    if (!Array.isArray(raw.activeLevelIds)) {
      missing.push('activeLevelIds');
      patch.activeLevelIds = inferredLevels;
    } else if (u.role === 'student' && raw.activeLevelIds.length === 0 && inferredLevels.length > 0) {
      missing.push('activeLevelIds (empty despite active class)');
      patch.activeLevelIds = inferredLevels;
    }
    if (!Array.isArray(raw.levelHistory)) {
      missing.push('levelHistory');
      patch.levelHistory = Array.isArray(raw.activeLevelIds) && raw.activeLevelIds.length > 0
        ? raw.activeLevelIds
        : inferredLevels;
    }
    if (!Array.isArray(raw.completedLessonIds)) {
      missing.push('completedLessonIds');
      patch.completedLessonIds = [];
    }

    if (missing.length > 0) {
      usersMissingCount += 1;
      issues.push({
        collection: 'users',
        docId: u.uid,
        label: `${u.displayName || u.email || u.uid} (${u.role})`,
        missingFields: missing,
        patch,
      });
    }
  }

  for (const c of params.classes) {
    const raw = c as unknown as Record<string, unknown>;
    const missing: string[] = [];
    const patch: Record<string, unknown> = {};

    const arrayDefaults: Array<[string, unknown[]]> = [
      ['scheduleDays', []],
      ['teacherIds', []],
      ['teacherNames', ['Teacher Hein']],
      ['studentIds', []],
      ['guardianIds', []],
      ['topics', []],
      ['selectedLessonCodes', []],
      ['linkedPracticeSetIds', []],
      ['skippedDates', []],
    ];

    for (const [field, fallback] of arrayDefaults) {
      if (!Array.isArray(raw[field])) {
        missing.push(field);
        patch[field] = fallback;
      }
    }

    if (missing.length > 0) {
      classesMissingCount += 1;
      issues.push({
        collection: 'classes',
        docId: c.id,
        label: `${c.name} (${c.levelId})`,
        missingFields: missing,
        patch,
      });
    }
  }

  for (const e of params.enrollments) {
    const raw = e as unknown as Record<string, unknown>;
    if (!Array.isArray(raw.teacherIds)) {
      const cls = classById.get(e.classId);
      enrollmentsMissingCount += 1;
      issues.push({
        collection: 'enrollments',
        docId: e.id,
        label: `${e.studentName} → ${e.className}`,
        missingFields: ['teacherIds'],
        patch: {
          teacherIds: safeList(cls?.teacherIds),
        },
      });
    }
  }

  for (const s of params.sessions) {
    const raw = s as unknown as Record<string, unknown>;
    const missing: string[] = [];
    const patch: Record<string, unknown> = {};
    const cls = classById.get(s.classId);

    if (!Array.isArray(raw.teacherIds)) {
      missing.push('teacherIds');
      patch.teacherIds = safeList(cls?.teacherIds);
    }
    if (!Array.isArray(raw.studentIds)) {
      missing.push('studentIds');
      patch.studentIds = safeList(cls?.studentIds);
    }
    if (!Array.isArray(raw.guardianIds)) {
      missing.push('guardianIds');
      patch.guardianIds = safeList(cls?.guardianIds);
    }

    if (missing.length > 0) {
      sessionsMissingCount += 1;
      issues.push({
        collection: 'sessions',
        docId: s.id,
        label: `${s.className} · ${s.date}`,
        missingFields: missing,
        patch,
      });
    }
  }

  return {
    usersMissingCount,
    classesMissingCount,
    enrollmentsMissingCount,
    sessionsMissingCount,
    totalDocsNeedingRepair: issues.length,
    issues,
  };
}

/**
 * Non-destructively repairs missing array fields across `users`, `classes`, `enrollments`, and `sessions`.
 * Never deletes any document or overwrites existing non-empty arrays.
 */
export async function applyMissingArrayFieldsRepair(params: {
  report: MissingArrayFieldsAuditReport;
  actor: { uid: string; email: string; role: UserRole };
}): Promise<{
  repairedUsers: number;
  repairedClasses: number;
  repairedEnrollments: number;
  repairedSessions: number;
}> {
  const { report, actor } = params;
  const nowIso = new Date().toISOString();
  const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  let repairedUsers = 0;
  let repairedClasses = 0;
  let repairedEnrollments = 0;
  let repairedSessions = 0;

  for (const issue of report.issues) {
    ops.push((b) => {
      b.update(doc(db, issue.collection, issue.docId), {
        ...issue.patch,
        updatedAt: nowIso,
      });
    });
    if (issue.collection === 'users') repairedUsers += 1;
    else if (issue.collection === 'classes') repairedClasses += 1;
    else if (issue.collection === 'enrollments') repairedEnrollments += 1;
    else if (issue.collection === 'sessions') repairedSessions += 1;
  }

  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }

  if (ops.length > 0) {
    await writeAuditLog(
      actor,
      'MISSING_ARRAY_FIELDS_REPAIRED',
      'users',
      'array_fields_backfill',
      'Missing Array Fields Backfill',
      `Repaired ${repairedUsers} user(s), ${repairedClasses} class(es), ${repairedEnrollments} enrollment(s), and ${repairedSessions} session(s) missing array fields.`
    ).catch(() => undefined);
  }

  return {
    repairedUsers,
    repairedClasses,
    repairedEnrollments,
    repairedSessions,
  };
}

export async function fetchMissingArrayFieldsAuditFromFirestore(): Promise<MissingArrayFieldsAuditReport> {
  try {
    const [uSnap, cSnap, eSnap, sSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'classes')),
      getDocs(collection(db, 'enrollments')),
      getDocs(collection(db, 'sessions')),
    ]);
    return buildMissingArrayFieldsAuditReport({
      users: uSnap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })),
      classes: cSnap.docs.map((d) => ({ ...(d.data() as ClassCohort), id: d.id })),
      enrollments: eSnap.docs.map((d) => ({ ...(d.data() as Enrollment), id: d.id })),
      sessions: sSnap.docs.map((d) => ({ ...(d.data() as ClassSession), id: d.id })),
    });
  } catch {
    return {
      usersMissingCount: 0,
      classesMissingCount: 0,
      enrollmentsMissingCount: 0,
      sessionsMissingCount: 0,
      totalDocsNeedingRepair: 0,
      issues: [],
    };
  }
}








