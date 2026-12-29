import {
  Timestamp,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import type {
  ExamAssignmentDoc,
  ExamAttemptDoc,
  ExamCameraMode,
  ExamContentChunkDoc,
  ExamDoc,
  ExamEssayRubricScores,
  ExamEssayWritingSnapshot,
  ExamFinalDecision,
  ExamKeyDoc,
  ExamProctorEvent,
  ExamProctorPhotoDoc,
  ExamProctorReportDoc,
  ExamResultDoc,
  ExamStudentAnswerValue,
  ExamStudentItem,
} from '../types/exam';
import { buildSampleExamBundle, SAMPLE_EXAM_ID } from '../utils/examBlueprint';
import {
  buildProctorSummaryFromAttempt,
  computeClassEssaySimilarity,
  gradeExamAttempt,
  sanitizeFillBlankOverridesForResult,
} from '../utils/examGrading';
import {
  EXAM_LIMITS,
  clampInt,
  computeSafeCounterIncrement,
  filterNewEssayLogWithinLimit,
  filterNewProctorEventsWithinLimit,
  getOrCreateExamDeviceId,
  makeExamReceiptCode,
} from '../utils/proctorEngine';
import {
  estimatePayloadWriteUnits,
  recordSessionReadUnits,
  recordSessionWriteUnits,
} from '../utils/firestoreQuotaGuard';

/**
 * Exam Portal Firestore Service.
 * CRITICAL INVARIANTS:
 * - Exam student saves and submissions are NEVER blocked by the usage safety brake.
 * - Exam saving sends ONLY changed fields: dot paths `answers.<qId>`, `arrayUnion(...)`, `increment(...)`.
 * - Students find assignments via ONE query: `studentIds array-contains uid`.
 * - Students find results via ONE query: `studentId == uid` AND `returnedToStudent == true`.
 * - Students NEVER access `/exams`, `/examKeys`, `/examProctorReports`, or `/examProctorPhotos`.
 * - Exam creation follows the safe 3-step sequence: save exam as `draft` -> save chunks & keys -> mark `ready`.
 */

const OFFLINE_EXAM_STORAGE_PREFIX = 'heinfinity_exam_local_v1_';

export interface LocalExamBackup {
  attemptId: string;
  answers: Record<string, ExamStudentAnswerValue>;
  flaggedIds: string[];
  listeningPlays: Record<string, number>;
  savedAtMs: number;
}

export function saveLocalExamBackup(backup: LocalExamBackup): void {
  try {
    window.localStorage.setItem(
      `${OFFLINE_EXAM_STORAGE_PREFIX}${backup.attemptId}`,
      JSON.stringify(backup)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalExamBackup(attemptId: string): LocalExamBackup | null {
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_EXAM_STORAGE_PREFIX}${attemptId}`);
    if (!raw) return null;
    return JSON.parse(raw) as LocalExamBackup;
  } catch {
    return null;
  }
}

export function clearLocalExamBackup(attemptId: string): void {
  try {
    window.localStorage.removeItem(`${OFFLINE_EXAM_STORAGE_PREFIX}${attemptId}`);
  } catch {
    // Ignore
  }
}

export function timestampToMs(ts: Timestamp | { seconds?: number; toMillis?: () => number } | null | undefined): number {
  if (!ts) return 0;
  if (typeof (ts as Timestamp).toMillis === 'function') return (ts as Timestamp).toMillis();
  if (typeof (ts as { seconds?: number }).seconds === 'number') {
    return ((ts as { seconds: number }).seconds || 0) * 1000;
  }
  return 0;
}

/**
 * Safe 3-step exam creation (Correction 7):
 * 1) Save `/exams/{examId}` as `draft`
 * 2) Save `/examContent/{chunkId}` and `/examKeys/{examId}`
 * 3) Mark `/exams/{examId}` as `ready` (or keep `draft` for SAMPLE exam / if a step fails)
 */
export async function createOrSeedSampleExam(params: {
  actorUid: string;
  teacherIds: string[];
  levelId?: string;
}): Promise<{ exam: ExamDoc; chunkIds: string[]; status: 'ready' | 'draft'; errorStep?: string }> {
  const bundle = buildSampleExamBundle({
    createdBy: params.actorUid,
    teacherIds: params.teacherIds,
    levelId: params.levelId || 'B1',
  });
  const examRef = doc(db, 'exams', bundle.exam.id);
  const existingSnap = await getDoc(examRef).catch(() => null);
  const chunkIds = bundle.chunks.map((c) => c.id);

  // Step 1: Save exam doc first as draft (so content & key create rules pass exists(exams/{examId}))
  if (!existingSnap || !existingSnap.exists()) {
    const examPayload = {
      ...bundle.exam,
      status: 'draft' as const,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(examRef, examPayload);
    recordSessionWriteUnits(estimatePayloadWriteUnits(examPayload), 'exams:createSample');
  }

  // Step 2: Save content chunks and keys
  try {
    for (const chunk of bundle.chunks) {
      const chunkRef = doc(db, 'examContent', chunk.id);
      const existingChunk = await getDoc(chunkRef).catch(() => null);
      if (!existingChunk || !existingChunk.exists()) {
        const chunkPayload = { ...chunk, updatedAt: serverTimestamp() };
        await setDoc(chunkRef, chunkPayload);
        recordSessionWriteUnits(estimatePayloadWriteUnits(chunkPayload), 'examContent:createSample');
      }
    }

    const keyRef = doc(db, 'examKeys', bundle.key.id);
    const existingKey = await getDoc(keyRef).catch(() => null);
    if (!existingKey || !existingKey.exists()) {
      const keyPayload = { ...bundle.key, updatedAt: serverTimestamp() };
      await setDoc(keyRef, keyPayload);
      recordSessionWriteUnits(estimatePayloadWriteUnits(keyPayload), 'examKeys:createSample');
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to save exam content or keys.';
    const snap = await getDoc(examRef);
    return {
      exam: (snap.exists() ? snap.data() : { ...bundle.exam, createdAt: null, updatedAt: null }) as ExamDoc,
      chunkIds,
      status: 'draft',
      errorStep: msg,
    };
  }

  // Step 3: SAMPLE stays marked `draft` (per spec: "SAMPLE - do not use" is draft by default,
  // and teachers can still assign it for test runs)
  const freshSnap = await getDoc(examRef);
  recordSessionReadUnits(2, 'exams:createSampleRead');
  return {
    exam: freshSnap.data() as ExamDoc,
    chunkIds,
    status: (freshSnap.data() as ExamDoc)?.status === 'ready' ? 'ready' : 'draft',
  };
}

/**
 * Counts how many students already have open exam assignments on the same UTC date.
 * Correction 9: if > 40 students have exams on the same day, cap photos to 6 instead of 12.
 */
export async function computeMaxPhotosForDay(
  opensAtDate: Date,
  newStudentCount: number
): Promise<{ maxPhotos: number; totalStudentsThatDay: number }> {
  try {
    const startOfDay = new Date(opensAtDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(opensAtDate);
    endOfDay.setHours(23, 59, 59, 999);
    const snap = await getDocs(
      query(
        collection(db, 'examAssignments'),
        where('opensAt', '>=', Timestamp.fromDate(startOfDay)),
        where('opensAt', '<=', Timestamp.fromDate(endOfDay)),
        limit(40)
      )
    );
    recordSessionReadUnits(Math.max(1, snap.size), 'examAssignments:dayCount');
    let existingTotal = 0;
    snap.docs.forEach((d) => {
      const data = d.data() as ExamAssignmentDoc;
      if (data.status === 'open') {
        existingTotal += Array.isArray(data.studentIds) ? data.studentIds.length : 0;
      }
    });
    const total = existingTotal + newStudentCount;
    return {
      maxPhotos: total > 40 ? 6 : 12,
      totalStudentsThatDay: total,
    };
  } catch {
    return {
      maxPhotos: newStudentCount > 40 ? 6 : 12,
      totalStudentsThatDay: newStudentCount,
    };
  }
}

export async function createExamAssignment(params: {
  exam: ExamDoc;
  contentChunkIds: string[];
  actorUid: string;
  teacherIds: string[];
  studentIds: string[];
  classId?: string;
  className?: string;
  opensAt: Date;
  closesAt: Date;
  durationMinutes: number;
  attemptsAllowed: number;
  proctorLevel: ExamAssignmentDoc['proctorLevel'];
  cameraMode: ExamCameraMode;
  showAnswersAfterReturn: boolean;
  cameraExceptionStudentIds?: string[];
}): Promise<{ assignment: ExamAssignmentDoc; reducedPhotosNotice: boolean }> {
  const assignmentId = `asg_${params.exam.id.slice(0, 24)}_${Date.now().toString(36)}`.slice(0, 80);
  const { maxPhotos, totalStudentsThatDay } = await computeMaxPhotosForDay(
    params.opensAt,
    params.studentIds.length
  );

  // Create assignment with EMPTY extra/exception maps as required by firestore.rules!
  const createPayload = {
    id: assignmentId,
    examId: params.exam.id,
    levelId: params.exam.levelId,
    title: params.exam.title,
    examType: params.exam.examType,
    teacherIds: params.teacherIds,
    studentIds: Array.from(new Set(params.studentIds)).slice(0, 250),
    opensAt: Timestamp.fromDate(params.opensAt),
    closesAt: Timestamp.fromDate(params.closesAt),
    durationMinutes: clampInt(params.durationMinutes, 5, 300),
    attemptsAllowed: clampInt(params.attemptsAllowed, 1, 5),
    extraMinutesByStudent: {},
    extraAttemptsByStudent: {},
    cameraExceptionsByStudent: {},
    contentChunkIds: params.contentChunkIds,
    proctorLevel: params.proctorLevel,
    cameraMode: params.cameraMode,
    maxPhotosPerAttempt: params.cameraMode === 'off' ? 0 : maxPhotos,
    passMarkPct: clampInt(params.exam.passMarkPct, 1, 100),
    totalPoints: clampInt(params.exam.totalPoints, 1, 500),
    partCount: clampInt(params.exam.partCount, 1, 12),
    itemCount: clampInt(params.exam.itemCount, 1, 200),
    showAnswersAfterReturn: Boolean(params.showAnswersAfterReturn),
    status: 'open' as const,
    ...(params.classId ? { classId: params.classId } : {}),
    ...(params.className ? { className: params.className } : {}),
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = doc(db, 'examAssignments', assignmentId);
  await setDoc(ref, createPayload);
  recordSessionWriteUnits(estimatePayloadWriteUnits(createPayload), 'examAssignments:create');

  // If teacher selected camera exceptions, apply in follow-up update storing ONLY `true` (Correction 3)
  if (params.cameraExceptionStudentIds && params.cameraExceptionStudentIds.length > 0) {
    const excMap: Record<string, boolean> = {};
    params.cameraExceptionStudentIds.forEach((uid) => {
      if (uid) excMap[uid] = true;
    });
    await updateDoc(ref, {
      cameraExceptionsByStudent: excMap,
      updatedAt: serverTimestamp(),
    });
    recordSessionWriteUnits(2, 'examAssignments:setCamExceptions');
  }

  const saved = await getDoc(ref);
  return {
    assignment: saved.data() as ExamAssignmentDoc,
    reducedPhotosNotice: totalStudentsThatDay > 40 && params.cameraMode !== 'off',
  };
}

export async function updateExamAssignmentStudents(
  assignmentId: string,
  studentIds: string[]
): Promise<void> {
  await updateDoc(doc(db, 'examAssignments', assignmentId), {
    studentIds: Array.from(new Set(studentIds)).slice(0, 250),
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(3, 'examAssignments:syncStudents');
}

export async function grantStudentExtraAttempt(
  assignment: ExamAssignmentDoc,
  studentId: string,
  extraAttemptsToAdd = 1
): Promise<void> {
  const current = clampInt(assignment.extraAttemptsByStudent?.[studentId] ?? 0, 0, 5);
  const nextMap = {
    ...(assignment.extraAttemptsByStudent || {}),
    [studentId]: clampInt(current + extraAttemptsToAdd, 1, 5),
  };
  await updateDoc(doc(db, 'examAssignments', assignment.id), {
    extraAttemptsByStudent: nextMap,
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(2, 'examAssignments:extraAttempt');
}

export async function setStudentCameraException(
  assignment: ExamAssignmentDoc,
  studentId: string,
  enabled: boolean
): Promise<void> {
  const nextMap = { ...(assignment.cameraExceptionsByStudent || {}) };
  if (enabled) {
    nextMap[studentId] = true; // Store ONLY true — private reason stays in examProctorReports
  } else {
    delete nextMap[studentId];
  }
  await updateDoc(doc(db, 'examAssignments', assignment.id), {
    cameraExceptionsByStudent: nextMap,
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(2, 'examAssignments:camException');
}

// ============================================================================
// STUDENT QUERIES & EXAM TAKING OPERATIONS
// ============================================================================

export async function loadStudentExamPortalData(studentUid: string): Promise<{
  assignments: ExamAssignmentDoc[];
  attempts: ExamAttemptDoc[];
  results: ExamResultDoc[];
}> {
  // 1) ONE query for assignments matching `studentIds array-contains uid`
  const assignSnap = await getDocs(
    query(
      collection(db, 'examAssignments'),
      where('studentIds', 'array-contains', studentUid),
      limit(40)
    )
  );
  // 2) Student's own attempts
  const attSnap = await getDocs(
    query(collection(db, 'examAttempts'), where('studentId', '==', studentUid), limit(40))
  );
  // 3) Student's returned results ONLY (Correction 6: never getDoc on a draft result!)
  const resSnap = await getDocs(
    query(
      collection(db, 'examResults'),
      where('studentId', '==', studentUid),
      where('returnedToStudent', '==', true),
      limit(40)
    )
  );

  recordSessionReadUnits(
    Math.max(1, assignSnap.size) + Math.max(1, attSnap.size) + Math.max(1, resSnap.size) + 3,
    'studentExams:list'
  );

  return {
    assignments: assignSnap.docs.map((d) => ({ ...(d.data() as ExamAssignmentDoc), id: d.id })),
    attempts: attSnap.docs.map((d) => ({ ...(d.data() as ExamAttemptDoc), id: d.id })),
    results: resSnap.docs.map((d) => ({ ...(d.data() as ExamResultDoc), id: d.id })),
  };
}

/**
 * Starts a new exam attempt (strict ID `examId_uid_attemptNo`, all 37 fields initialized)
 * or resumes an existing in-progress attempt.
 */
export async function startOrResumeStudentAttempt(params: {
  assignment: ExamAssignmentDoc;
  studentUid: string;
  studentName: string;
  existingAttempts: ExamAttemptDoc[];
  essayTopicCount: number;
  proctorConsented: boolean;
}): Promise<{ attempt: ExamAttemptDoc; wasExisting: boolean; deviceConflict: boolean }> {
  const { assignment, studentUid, studentName, existingAttempts, essayTopicCount, proctorConsented } = params;
  const deviceId = getOrCreateExamDeviceId();

  // Check if an in-progress attempt already exists
  const inProgress = existingAttempts.find(
    (a) => a.examId === assignment.examId && a.status === 'in_progress'
  );
  if (inProgress) {
    // Re-read fresh copy from Firestore
    const freshSnap = await getDoc(doc(db, 'examAttempts', inProgress.id));
    recordSessionReadUnits(2, 'examAttempts:resume');
    const fresh = (freshSnap.exists() ? freshSnap.data() : inProgress) as ExamAttemptDoc;
    return {
      attempt: fresh,
      wasExisting: true,
      deviceConflict: Boolean(fresh.activeDeviceId && fresh.activeDeviceId !== deviceId),
    };
  }

  const priorForExam = existingAttempts.filter((a) => a.examId === assignment.examId);
  const nextAttemptNo = clampInt(priorForExam.length + 1, 1, 10);
  const attemptId = `${assignment.examId}_${studentUid}_${nextAttemptNo}`;

  // Double-check if attemptId already exists on server (allowed by missing-doc get rule!)
  const probeSnap = await getDoc(doc(db, 'examAttempts', attemptId));
  recordSessionReadUnits(1, 'examAttempts:probe');
  if (probeSnap.exists()) {
    const existing = probeSnap.data() as ExamAttemptDoc;
    return {
      attempt: existing,
      wasExisting: true,
      deviceConflict: Boolean(existing.activeDeviceId && existing.activeDeviceId !== deviceId),
    };
  }

  const hasCamExc = assignment.cameraExceptionsByStudent?.[studentUid] === true;
  const effectiveCameraMode: ExamCameraMode = hasCamExc ? 'off' : assignment.cameraMode;
  const extraMin = clampInt(assignment.extraMinutesByStudent?.[studentUid] ?? 0, 0, 180);
  const allowedMinutes = clampInt(assignment.durationMinutes + extraMin, 5, 480);

  // Deterministic essay topic assignment from studentUid + attemptId
  let topicHash = 0;
  for (let i = 0; i < attemptId.length; i += 1) {
    topicHash = (topicHash * 33 + attemptId.charCodeAt(i)) >>> 0;
  }
  const assignedEssayTopicIndex =
    essayTopicCount > 0 ? clampInt(topicHash % essayTopicCount, 0, 10) : 0;

  const optionOrderSeed = `seed_${attemptId.slice(0, 24)}_${topicHash.toString(36)}`.slice(0, 64);

  const createPayload = {
    id: attemptId,
    examId: assignment.examId,
    assignmentId: assignment.id,
    levelId: assignment.levelId,
    studentId: studentUid,
    studentName: (studentName || 'Student').trim().slice(0, 120),
    teacherIds: assignment.teacherIds,
    attemptNo: nextAttemptNo,
    status: 'in_progress' as const,
    startedAt: serverTimestamp(),
    allowedMinutes,
    submittedAt: null,
    submittedOfflineLate: false,
    receiptCode: '',
    assignedEssayTopicIndex,
    optionOrderSeed,
    activeDeviceId: deviceId,
    answers: {},
    flaggedIds: [],
    listeningPlays: {},
    essayWritingLog: [],
    proctorLevel: assignment.proctorLevel,
    cameraMode: effectiveCameraMode,
    maxPhotosPerAttempt: clampInt(assignment.maxPhotosPerAttempt, 0, 12),
    proctorConsentAt:
      effectiveCameraMode === 'required' || proctorConsented ? serverTimestamp() : null,
    proctorEvents: [],
    screenExitCount: 0,
    totalAwaySeconds: 0,
    deviceSwitchCount: 0,
    photoCount: 0,
    lockedByProctor: false,
    lockedAt: null,
    studentExplanation: '',
    teacherUnlockedAt: null,
    teacherEndedAt: null,
    teacherExtraMinutesAdded: 0,
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'examAttempts', attemptId), createPayload);
  recordSessionWriteUnits(estimatePayloadWriteUnits(createPayload), 'examAttempts:create');

  const createdSnap = await getDoc(doc(db, 'examAttempts', attemptId));
  return {
    attempt: createdSnap.data() as ExamAttemptDoc,
    wasExisting: false,
    deviceConflict: false,
  };
}

/**
 * Loads student exam content chunks via `getDoc` ONLY (no list query; requires attempt 1 to exist).
 */
export async function loadExamContentChunksForStudent(
  chunkIds: string[]
): Promise<{
  chunks: ExamContentChunkDoc[];
  items: ExamStudentItem[];
}> {
  const chunks: ExamContentChunkDoc[] = [];
  for (const cid of chunkIds) {
    const snap = await getDoc(doc(db, 'examContent', cid));
    if (snap.exists()) {
      chunks.push(snap.data() as ExamContentChunkDoc);
    }
  }
  recordSessionReadUnits(Math.max(1, chunks.length * 4), 'examContent:studentGet');
  chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
  const items = chunks.flatMap((c) => c.items || []).sort((a, b) => a.orderIndex - b.orderIndex);
  return { chunks, items };
}

export type StudentSaveOutcome =
  | { ok: true }
  | {
      ok: false;
      reason: 'teacher_ended' | 'time_finished' | 'another_device' | 'unlocked_by_teacher' | 'device_switch_limit' | 'network_or_other';
      freshAttempt?: ExamAttemptDoc;
      message?: string;
    };

/**
 * Delta-only student exam save (Corrections 1 & 2):
 * - Sends ONLY changed answers using `answers.<qId>` dot paths
 * - Uses `arrayUnion` for `proctorEvents` (clamped at 190) and `essayWritingLog` (clamped at 230)
 * - Uses `increment` for counters (clamped to never exceed 500 / 86400 / 100)
 * - Always includes `activeDeviceId` and `updatedAt: serverTimestamp()`
 * - On refused save: reads newest attempt ONCE and classifies the exact reason so it NEVER loops!
 */
export async function saveStudentAttemptDelta(params: {
  attempt: ExamAttemptDoc;
  changedAnswers: Record<string, ExamStudentAnswerValue>;
  flaggedIds?: string[];
  changedListeningPlays?: Record<string, number>;
  newProctorEvents?: ExamProctorEvent[];
  newEssayLogEntries?: ExamEssayWritingSnapshot[];
  screenExitDelta?: number;
  awaySecondsDelta?: number;
  photoCountDelta?: number;
  triggerLock?: boolean;
  tryStudentUnlock?: boolean;
  submit?: {
    isLate: boolean;
    studentExplanation: string;
    receiptCode?: string;
  };
}): Promise<StudentSaveOutcome> {
  const { attempt } = params;
  const deviceId = getOrCreateExamDeviceId();
  const payload: Record<string, unknown> = {
    activeDeviceId: deviceId,
    updatedAt: serverTimestamp(),
  };

  for (const [qId, value] of Object.entries(params.changedAnswers || {})) {
    if (qId && /^[a-zA-Z0-9_-]+$/.test(qId)) {
      payload[`answers.${qId}`] = value;
    }
  }

  if (params.flaggedIds) {
    payload.flaggedIds = params.flaggedIds.slice(0, 200);
  }

  for (const [audioId, count] of Object.entries(params.changedListeningPlays || {})) {
    if (audioId && /^[a-zA-Z0-9_-]+$/.test(audioId)) {
      payload[`listeningPlays.${audioId}`] = clampInt(count, 0, 10);
    }
  }

  const safeEvents = filterNewProctorEventsWithinLimit(
    attempt.proctorEvents?.length || 0,
    params.newProctorEvents || []
  );
  if (safeEvents.length > 0) {
    payload.proctorEvents = arrayUnion(...safeEvents);
  }

  const safeEssayLogs = filterNewEssayLogWithinLimit(
    attempt.essayWritingLog?.length || 0,
    params.newEssayLogEntries || []
  );
  if (safeEssayLogs.length > 0) {
    payload.essayWritingLog = arrayUnion(...safeEssayLogs);
  }

  const exitInc = computeSafeCounterIncrement(
    attempt.screenExitCount || 0,
    params.screenExitDelta || 0,
    EXAM_LIMITS.MAX_SCREEN_EXIT_COUNT
  );
  if (exitInc > 0) payload.screenExitCount = increment(exitInc);

  const awayInc = computeSafeCounterIncrement(
    attempt.totalAwaySeconds || 0,
    params.awaySecondsDelta || 0,
    EXAM_LIMITS.MAX_TOTAL_AWAY_SECONDS
  );
  if (awayInc > 0) payload.totalAwaySeconds = increment(awayInc);

  const photoInc = computeSafeCounterIncrement(
    attempt.photoCount || 0,
    params.photoCountDelta || 0,
    clampInt(attempt.maxPhotosPerAttempt, 0, 12)
  );
  if (photoInc > 0) payload.photoCount = increment(photoInc);

  if (params.triggerLock && !attempt.lockedByProctor) {
    payload.lockedByProctor = true;
    payload.lockedAt = serverTimestamp();
  } else if (params.tryStudentUnlock && attempt.lockedByProctor) {
    payload.lockedByProctor = false;
    payload.lockedAt = null;
  }

  if (params.submit) {
    const code = params.submit.receiptCode || makeExamReceiptCode(attempt.id);
    payload.status = 'submitted';
    payload.submittedAt = serverTimestamp();
    payload.submittedOfflineLate = Boolean(params.submit.isLate);
    payload.receiptCode = code.slice(0, 40);
    payload.studentExplanation = (params.submit.studentExplanation || '')
      .trim()
      .slice(0, EXAM_LIMITS.MAX_EXPLANATION_CHARS);
  }

  try {
    await updateDoc(doc(db, 'examAttempts', attempt.id), payload);
    recordSessionWriteUnits(estimatePayloadWriteUnits(payload), 'examAttempts:deltaSave');
    return { ok: true };
  } catch (err) {
    // Refused save -> read newest attempt ONCE to determine exact cause (Correction 1)
    try {
      const freshSnap = await getDoc(doc(db, 'examAttempts', attempt.id));
      recordSessionReadUnits(2, 'examAttempts:refusedRecheck');
      if (freshSnap.exists()) {
        const fresh = freshSnap.data() as ExamAttemptDoc;
        if (fresh.status === 'submitted') {
          return {
            ok: false,
            reason: fresh.teacherEndedAt ? 'teacher_ended' : 'time_finished',
            freshAttempt: fresh,
          };
        }
        if (fresh.activeDeviceId && fresh.activeDeviceId !== deviceId) {
          return {
            ok: false,
            reason: 'another_device',
            freshAttempt: fresh,
          };
        }
        if (attempt.lockedByProctor && !fresh.lockedByProctor) {
          return {
            ok: false,
            reason: 'unlocked_by_teacher',
            freshAttempt: fresh,
          };
        }
        // Check if time limit expired (startedAt + allowedMinutes + 3m)
        const startMs = timestampToMs(fresh.startedAt);
        const deadlineMs = startMs + (fresh.allowedMinutes + 3) * 60 * 1000;
        if (startMs > 0 && Date.now() > deadlineMs && !params.submit?.isLate) {
          return {
            ok: false,
            reason: 'time_finished',
            freshAttempt: fresh,
          };
        }
        return {
          ok: false,
          reason: 'network_or_other',
          freshAttempt: fresh,
          message: err instanceof Error ? err.message : 'Save was refused.',
        };
      }
    } catch {
      // Offline or unreachable
    }
    return {
      ok: false,
      reason: 'network_or_other',
      message: err instanceof Error ? err.message : 'Unable to save right now.',
    };
  }
}

/**
 * Takeover on second device ("Continue here" button — Correction 1 & 2):
 * Reads newest attempt, merges answers from BOTH devices (keeping non-empty local edits
 * without losing answers from the other device), increments deviceSwitchCount by 1.
 * Refuses if deviceSwitchCount >= 100.
 */
export async function takeOverExamOnThisDevice(params: {
  attemptId: string;
  localAnswers: Record<string, ExamStudentAnswerValue>;
  localFlaggedIds: string[];
}): Promise<{ ok: true; attempt: ExamAttemptDoc } | { ok: false; reason: 'device_switch_limit' | 'already_submitted' | 'error'; message: string }> {
  const deviceId = getOrCreateExamDeviceId();
  const ref = doc(db, 'examAttempts', params.attemptId);
  const freshSnap = await getDoc(ref);
  recordSessionReadUnits(2, 'examAttempts:takeoverRead');
  if (!freshSnap.exists()) {
    return { ok: false, reason: 'error', message: 'Attempt not found.' };
  }
  const fresh = freshSnap.data() as ExamAttemptDoc;
  if (fresh.status === 'submitted') {
    return { ok: false, reason: 'already_submitted', message: 'This exam has already been submitted.' };
  }
  if ((fresh.deviceSwitchCount || 0) >= EXAM_LIMITS.MAX_DEVICE_SWITCH_COUNT) {
    return {
      ok: false,
      reason: 'device_switch_limit',
      message: 'Device switch limit reached. Please ask your teacher for help.',
    };
  }

  // Merge answers from both devices (newer local non-empty edits added without deleting remote answers)
  const updatePayload: Record<string, unknown> = {
    activeDeviceId: deviceId,
    updatedAt: serverTimestamp(),
  };
  if (fresh.activeDeviceId !== deviceId) {
    updatePayload.deviceSwitchCount = increment(1);
    const safeSwitchEvents = filterNewProctorEventsWithinLimit(fresh.proctorEvents?.length || 0, [
      {
        id: `dsw_${Date.now().toString(36)}`,
        type: 'device_switch',
        atMs: Date.now(),
        detail: 'Continued exam on this device',
      },
    ]);
    if (safeSwitchEvents.length > 0) {
      updatePayload.proctorEvents = arrayUnion(...safeSwitchEvents);
    }
  }
  for (const [qId, val] of Object.entries(params.localAnswers || {})) {
    if (qId && /^[a-zA-Z0-9_-]+$/.test(qId) && fresh.answers?.[qId] === undefined && val !== '') {
      updatePayload[`answers.${qId}`] = val;
    }
  }
  const mergedFlags = Array.from(
    new Set([...(fresh.flaggedIds || []), ...(params.localFlaggedIds || [])])
  ).slice(0, 200);
  updatePayload.flaggedIds = mergedFlags;

  await updateDoc(ref, updatePayload);
  recordSessionWriteUnits(estimatePayloadWriteUnits(updatePayload), 'examAttempts:takeoverWrite');

  const updatedSnap = await getDoc(ref);
  return { ok: true, attempt: updatedSnap.data() as ExamAttemptDoc };
}

export async function uploadProctorPhoto(params: {
  attempt: ExamAttemptDoc;
  photoIndex: number;
  reason: ExamProctorPhotoDoc['reason'];
  imageDataUrl: string;
}): Promise<boolean> {
  const idx = clampInt(params.photoIndex, 0, Math.min(11, Math.max(0, params.attempt.maxPhotosPerAttempt - 1)));
  if (idx >= params.attempt.maxPhotosPerAttempt) return false;
  if (!params.imageDataUrl || params.imageDataUrl.length > EXAM_LIMITS.MAX_PHOTO_DATAURL_CHARS) {
    return false;
  }
  const photoId = `${params.attempt.id}_${idx}`;
  const payload = {
    id: photoId,
    attemptId: params.attempt.id,
    examId: params.attempt.examId,
    studentId: params.attempt.studentId,
    teacherIds: params.attempt.teacherIds,
    photoIndex: idx,
    reason: params.reason,
    imageDataUrl: params.imageDataUrl,
    capturedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'examProctorPhotos', photoId), payload);
  recordSessionWriteUnits(estimatePayloadWriteUnits(payload), 'examProctorPhotos:create');
  // Also increment photoCount on the attempt
  await updateDoc(doc(db, 'examAttempts', params.attempt.id), {
    activeDeviceId: getOrCreateExamDeviceId(),
    photoCount: increment(1),
    updatedAt: serverTimestamp(),
  }).catch(() => undefined);
  return true;
}

export async function pollAttemptLockStatus(attemptId: string): Promise<ExamAttemptDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'examAttempts', attemptId));
    recordSessionReadUnits(1, 'examAttempts:lockPoll');
    return snap.exists() ? (snap.data() as ExamAttemptDoc) : null;
  } catch {
    return null;
  }
}

// ============================================================================
// STAFF (OWNER & TEACHER) OPERATIONS: LIST, MONITOR, MARKING, RETURN, CLEANUP
// ============================================================================

export async function loadStaffExamWorkspaceData(params: {
  actorUid: string;
  isOwnerOrAdmin: boolean;
}): Promise<{
  exams: ExamDoc[];
  assignments: ExamAssignmentDoc[];
  attempts: ExamAttemptDoc[];
  results: ExamResultDoc[];
  reports: ExamProctorReportDoc[];
}> {
  const qExams = params.isOwnerOrAdmin
    ? query(collection(db, 'exams'), limit(50))
    : query(collection(db, 'exams'), where('teacherIds', 'array-contains', params.actorUid), limit(50));
  const qAssign = params.isOwnerOrAdmin
    ? query(collection(db, 'examAssignments'), limit(50))
    : query(collection(db, 'examAssignments'), where('teacherIds', 'array-contains', params.actorUid), limit(50));
  const qAtt = params.isOwnerOrAdmin
    ? query(collection(db, 'examAttempts'), limit(120))
    : query(collection(db, 'examAttempts'), where('teacherIds', 'array-contains', params.actorUid), limit(120));
  const qRes = params.isOwnerOrAdmin
    ? query(collection(db, 'examResults'), limit(120))
    : query(collection(db, 'examResults'), where('teacherIds', 'array-contains', params.actorUid), limit(120));
  const qRep = params.isOwnerOrAdmin
    ? query(collection(db, 'examProctorReports'), limit(120))
    : query(collection(db, 'examProctorReports'), where('teacherIds', 'array-contains', params.actorUid), limit(120));

  const [exSnap, asSnap, atSnap, rsSnap, rpSnap] = await Promise.all([
    getDocs(qExams),
    getDocs(qAssign),
    getDocs(qAtt),
    getDocs(qRes),
    getDocs(qRep),
  ]);

  recordSessionReadUnits(
    Math.max(1, exSnap.size + asSnap.size + atSnap.size + rsSnap.size + rpSnap.size),
    'staffExams:load'
  );

  return {
    exams: exSnap.docs.map((d) => ({ ...(d.data() as ExamDoc), id: d.id })),
    assignments: asSnap.docs.map((d) => ({ ...(d.data() as ExamAssignmentDoc), id: d.id })),
    attempts: atSnap.docs.map((d) => ({ ...(d.data() as ExamAttemptDoc), id: d.id })),
    results: rsSnap.docs.map((d) => ({ ...(d.data() as ExamResultDoc), id: d.id })),
    reports: rpSnap.docs.map((d) => ({ ...(d.data() as ExamProctorReportDoc), id: d.id })),
  };
}

export async function loadExamContentAndKeyForStaff(examId: string): Promise<{
  chunks: ExamContentChunkDoc[];
  items: ExamStudentItem[];
  keyDoc: ExamKeyDoc | null;
}> {
  const [chunkSnap, keySnap] = await Promise.all([
    getDocs(query(collection(db, 'examContent'), where('examId', '==', examId), limit(6))),
    getDoc(doc(db, 'examKeys', examId)),
  ]);
  recordSessionReadUnits(Math.max(2, chunkSnap.size * 3 + 2), 'staffExams:loadContentKey');
  const chunks = chunkSnap.docs
    .map((d) => d.data() as ExamContentChunkDoc)
    .sort((a, b) => a.chunkIndex - b.chunkIndex);
  const items = chunks.flatMap((c) => c.items || []).sort((a, b) => a.orderIndex - b.orderIndex);
  return {
    chunks,
    items,
    keyDoc: keySnap.exists() ? (keySnap.data() as ExamKeyDoc) : null,
  };
}

export async function loadProctorPhotosForAttempt(attemptId: string): Promise<ExamProctorPhotoDoc[]> {
  const snap = await getDocs(
    query(collection(db, 'examProctorPhotos'), where('attemptId', '==', attemptId), limit(12))
  );
  recordSessionReadUnits(Math.max(1, snap.size * 4), 'examProctorPhotos:staffView');
  return snap.docs
    .map((d) => d.data() as ExamProctorPhotoDoc)
    .sort((a, b) => a.photoIndex - b.photoIndex);
}

// Teacher Monitor disjoint-field actions
export async function teacherUnlockAttempt(attemptId: string): Promise<void> {
  await updateDoc(doc(db, 'examAttempts', attemptId), {
    lockedByProctor: false,
    lockedAt: null,
    teacherUnlockedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(2, 'examAttempts:teacherUnlock');
}

export async function teacherAddMinutesToAttempt(
  attempt: ExamAttemptDoc,
  extraMinutes: number
): Promise<void> {
  const add = clampInt(extraMinutes, 1, 60);
  const nextAllowed = clampInt(attempt.allowedMinutes + add, 5, 480);
  const nextAdded = clampInt((attempt.teacherExtraMinutesAdded || 0) + add, 0, 180);
  await updateDoc(doc(db, 'examAttempts', attempt.id), {
    allowedMinutes: nextAllowed,
    teacherExtraMinutesAdded: nextAdded,
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(2, 'examAttempts:teacherAddTime');
}

export async function teacherEndAttempt(attemptId: string): Promise<void> {
  await updateDoc(doc(db, 'examAttempts', attemptId), {
    status: 'submitted',
    submittedAt: serverTimestamp(),
    teacherEndedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(2, 'examAttempts:teacherEnd');
}

/**
 * Teacher/Owner saves marking draft OR returns a marked result + staff-only proctor report.
 * Runs the standalone examGrading engine so Parts 1-7 are authoritatively marked without
 * ever sending examKeys to student browsers.
 */
export async function saveOrReturnExamMarking(params: {
  exam: ExamDoc;
  assignment: ExamAssignmentDoc;
  attempt: ExamAttemptDoc;
  items: ExamStudentItem[];
  keyDoc: ExamKeyDoc;
  classAttempts: ExamAttemptDoc[];
  essayRubric: ExamEssayRubricScores;
  essayFeedback: string;
  fillBlankOverrides: Record<string, { accepted: boolean; note?: string }>;
  finalDecision: ExamFinalDecision;
  finalDecisionReason: string;
  speakingCheckQuestions: string[];
  speakingCheckNotes: string;
  privateTeacherNotes: string;
  returnToStudent: boolean;
  actorUid: string;
  actorName: string;
  existingResult: ExamResultDoc | null;
  existingReport: ExamProctorReportDoc | null;
}): Promise<{ result: ExamResultDoc; report: ExamProctorReportDoc }> {
  const {
    exam,
    assignment,
    attempt,
    items,
    keyDoc,
    classAttempts,
    essayRubric,
    essayFeedback,
    fillBlankOverrides,
    returnToStudent,
    actorUid,
    actorName,
    existingResult,
    existingReport,
  } = params;

  const showAnswers = Boolean(assignment.showAnswersAfterReturn);
  const graded = gradeExamAttempt({
    items,
    blueprint: exam.blueprint,
    keyDoc,
    attempt,
    essayRubric,
    fillBlankOverrides,
    passMarkPct: assignment.passMarkPct,
    showAnswersAfterReturn: showAnswers,
  });

  // Compute class essay similarity
  const essayItem = items.find((i) => i.type === 'essay');
  const studentEssayText =
    essayItem && typeof attempt.answers?.[essayItem.id] === 'string'
      ? (attempt.answers[essayItem.id] as string)
      : '';
  const similarityMatches = essayItem
    ? computeClassEssaySimilarity(
        attempt.id,
        studentEssayText,
        classAttempts
          .filter((a) => a.examId === attempt.examId && a.id !== attempt.id)
          .map((a) => ({
            attemptId: a.id,
            studentName: a.studentName,
            essay: typeof a.answers?.[essayItem.id] === 'string' ? (a.answers[essayItem.id] as string) : '',
          }))
      )
    : [];

  const proctorSummary = buildProctorSummaryFromAttempt(attempt, similarityMatches);

  // Correction 6: returnedToStudent can be true ONLY when finalDecision != 'pending'.
  // For a Clear report, returning automatically sets decision to 'accepted'.
  let resolvedDecision: ExamFinalDecision = params.finalDecision;
  if (returnToStudent && resolvedDecision === 'pending') {
    if (proctorSummary.flagLevel === 'clear') {
      resolvedDecision = 'accepted';
    } else {
      throw new Error('Please choose a final decision before returning this exam.');
    }
  }

  const safeOverrides = sanitizeFillBlankOverridesForResult(fillBlankOverrides, showAnswers);
  const markingStatus = returnToStudent ? 'returned' : 'draft';

  const resultRef = doc(db, 'examResults', attempt.id);
  const reportRef = doc(db, 'examProctorReports', attempt.id);

  const resultMutable = {
    autoScore: graded.autoScore,
    autoMaxScore: graded.autoMaxScore,
    essayScore: graded.essayScore,
    essayMaxScore: graded.essayMaxScore,
    essayRubric,
    essayFeedback: essayFeedback.trim().slice(0, 4000),
    totalScore: graded.totalScore,
    maxScore: graded.maxScore,
    scorePct: graded.scorePct,
    passed: graded.passed,
    partScores: graded.partScores,
    unitScores: graded.unitScores,
    weakPoints: graded.weakPoints,
    questionOutcomes: graded.questionOutcomes,
    fillBlankOverrides: safeOverrides,
    finalDecision: resolvedDecision,
    finalDecisionReason: params.finalDecisionReason.trim().slice(0, 1000),
    markingStatus,
    returnedToStudent: returnToStudent,
    returnedAt: returnToStudent ? serverTimestamp() : existingResult?.returnedAt || null,
    markedBy: actorUid,
    markedByName: (actorName || 'Teacher').slice(0, 120),
    showAnswersAfterReturn: showAnswers,
    updatedAt: serverTimestamp(),
  };

  if (!existingResult) {
    const createRes = {
      id: attempt.id,
      attemptId: attempt.id,
      examId: attempt.examId,
      assignmentId: attempt.assignmentId,
      levelId: attempt.levelId,
      studentId: attempt.studentId,
      studentName: attempt.studentName,
      teacherIds: attempt.teacherIds,
      examTitle: assignment.title,
      examType: assignment.examType,
      attemptNo: attempt.attemptNo,
      passMarkPct: assignment.passMarkPct,
      submittedOfflineLate: Boolean(attempt.submittedOfflineLate),
      createdAt: serverTimestamp(),
      ...resultMutable,
    };
    await setDoc(resultRef, createRes);
    recordSessionWriteUnits(estimatePayloadWriteUnits(createRes), 'examResults:create');
  } else {
    await updateDoc(resultRef, resultMutable);
    recordSessionWriteUnits(estimatePayloadWriteUnits(resultMutable), 'examResults:update');
  }

  const reportMutable = {
    flagLevel: proctorSummary.flagLevel,
    reasons: proctorSummary.reasons.slice(0, 30),
    speakingCheckQuestions: (
      params.speakingCheckQuestions.length > 0
        ? params.speakingCheckQuestions
        : proctorSummary.speakingCheckQuestions
    ).slice(0, 6),
    speakingCheckNotes: params.speakingCheckNotes.trim().slice(0, 2000),
    privateTeacherNotes: params.privateTeacherNotes.trim().slice(0, 3000),
    similarityMatches,
    decision: resolvedDecision,
    decisionReason: params.finalDecisionReason.trim().slice(0, 1000),
    decidedBy: resolvedDecision !== 'pending' ? actorUid : '',
    decidedAt: resolvedDecision !== 'pending' ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  };

  if (!existingReport) {
    const createRep = {
      id: attempt.id,
      attemptId: attempt.id,
      examId: attempt.examId,
      assignmentId: attempt.assignmentId,
      studentId: attempt.studentId,
      teacherIds: attempt.teacherIds,
      createdAt: serverTimestamp(),
      ...reportMutable,
    };
    await setDoc(reportRef, createRep);
    recordSessionWriteUnits(estimatePayloadWriteUnits(createRep), 'examProctorReports:create');
  } else {
    await updateDoc(reportRef, reportMutable);
    recordSessionWriteUnits(estimatePayloadWriteUnits(reportMutable), 'examProctorReports:update');
  }

  const [freshRes, freshRep] = await Promise.all([getDoc(resultRef), getDoc(reportRef)]);
  return {
    result: freshRes.data() as ExamResultDoc,
    report: freshRep.data() as ExamProctorReportDoc,
  };
}

/**
 * Owner-only cleanup: deletes proctor photos older than 30 days.
 */
export async function deleteOldExamProctorPhotos(daysOld = 30): Promise<number> {
  const cutoff = Timestamp.fromDate(new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000));
  const snap = await getDocs(
    query(collection(db, 'examProctorPhotos'), where('capturedAt', '<=', cutoff), limit(100))
  );
  let deleted = 0;
  for (const d of snap.docs) {
    await deleteDoc(d.ref);
    deleted += 1;
  }
  if (deleted > 0) {
    recordSessionWriteUnits(deleted, 'examProctorPhotos:ownerCleanup');
  }
  return deleted;
}

export const EXAM_SAMPLE_ID = SAMPLE_EXAM_ID;
