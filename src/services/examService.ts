import {
  type QueryDocumentSnapshot,
  type DocumentData,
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
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, firebaseConfig } from '../firebase/config';
import type { QuestionBankItem } from '../types/hq';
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
  ExamStatus,
  ExamStudentAnswerValue,
  ExamStudentItem,
} from '../types/exam';
import { buildSampleExamBundle, SAMPLE_EXAM_ID } from '../utils/examBlueprint';
import {
  type ExamStudioDraft,
  type PackedExamForFirestore,
  getChangedChunkIndices,
  hydrateStudioDraft,
  makeSafeExamId,
  packExamDraftForFirestore,
} from '../utils/examStudio';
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
  actorEmail?: string;
  actorRole?: string;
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
  requestedMaxPhotos?: 6 | 12;
  showAnswersAfterReturn: boolean;
  cameraExceptionStudentIds?: string[];
  cameraExceptionReasonsByStudent?: Record<string, string>;
}): Promise<{ assignment: ExamAssignmentDoc; reducedPhotosNotice: boolean }> {
  const assignmentId = `asg_${params.exam.id.slice(0, 24)}_${Date.now().toString(36)}`.slice(0, 80);
  const { maxPhotos: dayCapPhotos, totalStudentsThatDay } = await computeMaxPhotosForDay(
    params.opensAt,
    params.studentIds.length
  );
  const chosenMaxPhotos = params.requestedMaxPhotos === 6 ? 6 : 12;
  const effectiveMaxPhotos =
    params.cameraMode === 'off' ? 0 : Math.min(chosenMaxPhotos, dayCapPhotos);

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
    maxPhotosPerAttempt: effectiveMaxPhotos,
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

    // Store private teacher reasons strictly off the student-readable assignment doc (in staff-only auditLog)
    const reasons = params.cameraExceptionReasonsByStudent || {};
    for (const uid of params.cameraExceptionStudentIds) {
      const reason = (reasons[uid] || '').trim();
      if (reason) {
        await logPrivateCameraExceptionAudit({
          assignmentId,
          studentId: uid,
          allowed: true,
          reason,
          actorUid: params.actorUid,
          actorEmail: params.actorEmail,
          actorRole: params.actorRole,
        });
      }
    }
  }

  const saved = await getDoc(ref);
  return {
    assignment: saved.data() as ExamAssignmentDoc,
    reducedPhotosNotice:
      totalStudentsThatDay > 40 && params.cameraMode !== 'off' && chosenMaxPhotos > 6,
  };
}

/**
 * Staff-only private audit log for camera exception reasons (NEVER readable by students).
 */
async function logPrivateCameraExceptionAudit(params: {
  assignmentId: string;
  studentId: string;
  allowed: boolean;
  reason: string;
  actorUid: string;
  actorEmail?: string;
  actorRole?: string;
}): Promise<void> {
  try {
    const email = (params.actorEmail || auth.currentUser?.email || 'staff@heinfinity.local').slice(
      0,
      200
    );
    const logId = `camexc_${params.assignmentId.slice(0, 28)}_${Date.now().toString(36)}`.slice(
      0,
      120
    );
    await setDoc(doc(db, 'auditLog', logId), {
      id: logId,
      actorUid: params.actorUid,
      actorEmail: email,
      actorRole: (params.actorRole || 'teacher').slice(0, 32),
      action: params.allowed ? 'exam_camera_exception_allowed' : 'exam_camera_exception_removed',
      entityType: 'examAssignment',
      entityId: params.assignmentId.slice(0, 128),
      newValue: JSON.stringify({
        studentId: params.studentId,
        allowed: params.allowed,
        reason: params.reason.trim().slice(0, 400),
      }).slice(0, 1800),
      createdAt: new Date().toISOString(),
    });
    recordSessionWriteUnits(1, 'auditLog:camException');
  } catch {
    // Non-blocking: private reason is also kept in examProctorReports when an attempt exists
  }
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
  enabled: boolean,
  privateMeta?: {
    reason?: string;
    actorUid?: string;
    actorEmail?: string;
    actorRole?: string;
    latestAttempt?: ExamAttemptDoc | null;
  }
): Promise<void> {
  const nextMap = { ...(assignment.cameraExceptionsByStudent || {}) };
  if (enabled) {
    nextMap[studentId] = true; // Store ONLY true — private reason stays strictly staff-only
  } else {
    delete nextMap[studentId];
  }
  await updateDoc(doc(db, 'examAssignments', assignment.id), {
    cameraExceptionsByStudent: nextMap,
    updatedAt: serverTimestamp(),
  });
  recordSessionWriteUnits(2, 'examAssignments:camException');

  const trimmedReason = (privateMeta?.reason || '').trim();
  if (enabled && trimmedReason && privateMeta?.actorUid) {
    await logPrivateCameraExceptionAudit({
      assignmentId: assignment.id,
      studentId,
      allowed: true,
      reason: trimmedReason,
      actorUid: privateMeta.actorUid,
      actorEmail: privateMeta.actorEmail,
      actorRole: privateMeta.actorRole,
    });

    // If an attempt already exists, also save the private note into staff-only examProctorReports
    const att = privateMeta.latestAttempt;
    if (att) {
      try {
        const repRef = doc(db, 'examProctorReports', att.id);
        const repSnap = await getDoc(repRef).catch(() => null);
        const noteLine = `[Allow no camera reason]: ${trimmedReason}`;
        if (repSnap && repSnap.exists()) {
          const existing = repSnap.data() as ExamProctorReportDoc;
          const mergedNotes = existing.privateTeacherNotes
            ? `${existing.privateTeacherNotes}\n${noteLine}`.slice(0, 3000)
            : noteLine.slice(0, 3000);
          await updateDoc(repRef, {
            privateTeacherNotes: mergedNotes,
            updatedAt: serverTimestamp(),
          });
        } else {
          const summary = buildProctorSummaryFromAttempt(att, []);
          await setDoc(repRef, {
            id: att.id,
            attemptId: att.id,
            examId: att.examId,
            assignmentId: att.assignmentId,
            studentId: att.studentId,
            teacherIds: att.teacherIds,
            flagLevel: summary.flagLevel,
            reasons: summary.reasons.slice(0, 30),
            speakingCheckQuestions: summary.speakingCheckQuestions.slice(0, 6),
            speakingCheckNotes: '',
            privateTeacherNotes: noteLine.slice(0, 3000),
            similarityMatches: [],
            decision: 'pending',
            decisionReason: '',
            decidedBy: '',
            decidedAt: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking
      }
    }
  }
}

/**
 * Updates `parentProctorAgreed` on a student's user record.
 * Strictly obeys firestore.rules (onlyChanged(['parentProctorAgreed', 'updatedAt']), ISO string updatedAt).
 */
export async function setStudentParentProctorAgreed(
  studentUid: string,
  agreed: boolean
): Promise<void> {
  await updateDoc(doc(db, 'users', studentUid), {
    parentProctorAgreed: Boolean(agreed),
    updatedAt: new Date().toISOString(),
  });
  recordSessionWriteUnits(1, 'users:parentProctorAgreed');
}

/**
 * Re-reads a single assignment for a student (used by "Check again" after teacher allows no camera).
 */
export async function reloadSingleAssignmentForStudent(
  assignmentId: string
): Promise<ExamAssignmentDoc | null> {
  const snap = await getDoc(doc(db, 'examAssignments', assignmentId));
  recordSessionReadUnits(1, 'examAssignments:studentRecheck');
  return snap.exists() ? ({ ...(snap.data() as ExamAssignmentDoc), id: snap.id }) : null;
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
  const loadChunks = async (): Promise<ExamContentChunkDoc[]> => {
    try {
      const chunkSnap = await getDocs(
        query(collection(db, 'examContent'), where('examId', '==', examId), limit(6))
      );
      return chunkSnap.docs.map((d) => d.data() as ExamContentChunkDoc);
    } catch {
      // Fallback for non-admin teachers (who cannot list without teacherIds filter) or partial drafts:
      // read deterministic chunk IDs via getDoc, which uses allow get with isAdminOrTeacher(existing()).
      const firstSnap = await getDoc(doc(db, 'examContent', `${examId}_chunk_0`)).catch(() => null);
      if (!firstSnap || !firstSnap.exists()) return [];
      const first = firstSnap.data() as ExamContentChunkDoc;
      const total = clampInt(first.chunkCount || 1, 1, 6);
      const rest = await Promise.all(
        Array.from({ length: total - 1 }, (_, i) =>
          getDoc(doc(db, 'examContent', `${examId}_chunk_${i + 1}`)).catch(() => null)
        )
      );
      return [
        first,
        ...rest
          .filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists()))
          .map((s) => s.data() as ExamContentChunkDoc),
      ];
    }
  };

  // Note: firestore.rules enforces `resource != null` on `examKeys` get, so a missing key doc
  // (e.g. a partial draft where Step 3 did not finish yet) returns permission-denied on getDoc.
  // Treat a missing/unreadable key doc as null here so the staff member can still open and save the draft.
  const [chunksRaw, keySnap] = await Promise.all([
    loadChunks(),
    getDoc(doc(db, 'examKeys', examId)).catch(() => null),
  ]);
  recordSessionReadUnits(Math.max(2, chunksRaw.length * 3 + 2), 'staffExams:loadContentKey');
  const chunks = chunksRaw.sort((a, b) => a.chunkIndex - b.chunkIndex);
  const items = chunks.flatMap((c) => c.items || []).sort((a, b) => a.orderIndex - b.orderIndex);
  return {
    chunks,
    items,
    keyDoc: keySnap && keySnap.exists() ? (keySnap.data() as ExamKeyDoc) : null,
  };
}

export async function loadProctorPhotosForAttempt(attemptId: string): Promise<ExamProctorPhotoDoc[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'examProctorPhotos'), where('attemptId', '==', attemptId), limit(12))
    );
    recordSessionReadUnits(Math.max(1, snap.size * 4), 'examProctorPhotos:staffView');
    return snap.docs
      .map((d) => d.data() as ExamProctorPhotoDoc)
      .sort((a, b) => a.photoIndex - b.photoIndex);
  } catch {
    // Fallback for non-admin teachers via deterministic photo IDs `${attemptId}_${idx}`
    const photos: ExamProctorPhotoDoc[] = [];
    for (let idx = 0; idx < 12; idx += 1) {
      const snap = await getDoc(doc(db, 'examProctorPhotos', `${attemptId}_${idx}`)).catch(() => null);
      if (!snap || !snap.exists()) break;
      photos.push(snap.data() as ExamProctorPhotoDoc);
    }
    recordSessionReadUnits(Math.max(1, photos.length * 4), 'examProctorPhotos:staffViewFallback');
    return photos.sort((a, b) => a.photoIndex - b.photoIndex);
  }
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
 * Owner-only check: returns true if at least one proctor photo is older than 30 days (1 read).
 */
export async function checkHasOldExamProctorPhotos(daysOld = 30): Promise<boolean> {
  try {
    const cutoff = Timestamp.fromDate(new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000));
    const snap = await getDocs(
      query(collection(db, 'examProctorPhotos'), where('capturedAt', '<=', cutoff), limit(1))
    );
    recordSessionReadUnits(1, 'examProctorPhotos:ownerOldCheck');
    return !snap.empty;
  } catch {
    return false;
  }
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

// ============================================================================
// EXAM STUDIO OPERATIONS (LOW-READ HOME, DIFF-ONLY SAVES, CONFLICT GUARD, BANK)
// ============================================================================

/**
 * Low-read Exams Home loader: reads ONLY `/exams`, `/examAssignments`, and `settings/general`.
 * Never loads examContent, examKeys, attempts, results, reports, or photos on home load.
 */
function tagExamQueryError(step: string, err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : 'unknown';
  const msg = err instanceof Error ? err.message : String(err || 'Unknown error');
  const user = auth.currentUser;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const tagged = new Error(
    `[${step}] ${msg} (code=${code}, signedIn=${Boolean(user)}, verified=${Boolean(user?.emailVerified)}, db=${dbId})`
  ) as Error & { code?: string; examStep?: string };
  tagged.code = code;
  tagged.examStep = step;
  return tagged;
}

export async function loadStaffExamsHomeData(params: {
  actorUid: string;
  isOwnerOrAdmin: boolean;
}): Promise<{
  exams: ExamDoc[];
  assignments: ExamAssignmentDoc[];
  examPortalMode: 'off' | 'test_only' | 'on';
}> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  if (!auth.currentUser) {
    throw new Error('Please sign in with your Google account to load live exams.');
  }

  const qExams = params.isOwnerOrAdmin
    ? query(collection(db, 'exams'), limit(120))
    : query(collection(db, 'exams'), where('teacherIds', 'array-contains', params.actorUid), limit(120));
  const qAssign = params.isOwnerOrAdmin
    ? query(collection(db, 'examAssignments'), limit(120))
    : query(
        collection(db, 'examAssignments'),
        where('teacherIds', 'array-contains', params.actorUid),
        limit(120)
      );

  const [exSnap, asSnap, settingsSnap] = await Promise.all([
    getDocs(qExams).catch((err) => {
      throw tagExamQueryError('exams:list', err);
    }),
    getDocs(qAssign).catch((err) => {
      throw tagExamQueryError('examAssignments:list', err);
    }),
    getDoc(doc(db, 'settings', 'general')).catch(() => null),
  ]);

  recordSessionReadUnits(Math.max(1, exSnap.size + asSnap.size + 1), 'staffExams:homeList');

  const rawMode = settingsSnap?.exists()
    ? (settingsSnap.data() as { examPortalMode?: string }).examPortalMode
    : undefined;
  const examPortalMode: 'off' | 'test_only' | 'on' =
    rawMode === 'on'
      ? 'on'
      : rawMode === 'test_students' || rawMode === 'test_only'
        ? 'test_only'
        : 'off';

  return {
    exams: exSnap.docs.map((d) => ({ ...(d.data() as ExamDoc), id: d.id })),
    assignments: asSnap.docs.map((d) => ({ ...(d.data() as ExamAssignmentDoc), id: d.id })),
    examPortalMode,
  };
}

/**
 * Lazy-loaded only when the staff member opens Marking, Live Monitor, or Assign Progress.
 */
export async function loadStaffAttemptsResultsReports(params: {
  actorUid: string;
  isOwnerOrAdmin: boolean;
}): Promise<{
  attempts: ExamAttemptDoc[];
  results: ExamResultDoc[];
  reports: ExamProctorReportDoc[];
}> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  if (!auth.currentUser) {
    throw new Error('Please sign in with your Google account to load exam submissions.');
  }

  const qAtt = params.isOwnerOrAdmin
    ? query(collection(db, 'examAttempts'), limit(120))
    : query(collection(db, 'examAttempts'), where('teacherIds', 'array-contains', params.actorUid), limit(120));
  const qRes = params.isOwnerOrAdmin
    ? query(collection(db, 'examResults'), limit(120))
    : query(collection(db, 'examResults'), where('teacherIds', 'array-contains', params.actorUid), limit(120));
  const qRep = params.isOwnerOrAdmin
    ? query(collection(db, 'examProctorReports'), limit(120))
    : query(collection(db, 'examProctorReports'), where('teacherIds', 'array-contains', params.actorUid), limit(120));

  const [atSnap, rsSnap, rpSnap] = await Promise.all([
    getDocs(qAtt).catch((err) => {
      throw tagExamQueryError('examAttempts:list', err);
    }),
    getDocs(qRes).catch((err) => {
      throw tagExamQueryError('examResults:list', err);
    }),
    getDocs(qRep).catch((err) => {
      throw tagExamQueryError('examProctorReports:list', err);
    }),
  ]);
  recordSessionReadUnits(Math.max(1, atSnap.size + rsSnap.size + rpSnap.size), 'staffExams:markingMonitorLoad');

  return {
    attempts: atSnap.docs.map((d) => ({ ...(d.data() as ExamAttemptDoc), id: d.id })),
    results: rsSnap.docs.map((d) => ({ ...(d.data() as ExamResultDoc), id: d.id })),
    reports: rpSnap.docs.map((d) => ({ ...(d.data() as ExamProctorReportDoc), id: d.id })),
  };
}

/**
 * Checks in 1 read whether any student has started this exam (used to lock editing).
 */
export async function checkExamHasAttempts(params: {
  examId: string;
  actorUid: string;
  isOwnerOrAdmin: boolean;
}): Promise<boolean> {
  try {
    const q = params.isOwnerOrAdmin
      ? query(collection(db, 'examAttempts'), where('examId', '==', params.examId), limit(1))
      : query(
          collection(db, 'examAttempts'),
          where('examId', '==', params.examId),
          where('teacherIds', 'array-contains', params.actorUid),
          limit(1)
        );
    const snap = await getDocs(q);
    recordSessionReadUnits(1, 'examAttempts:hasAnyCheck');
    return !snap.empty;
  } catch {
    return false;
  }
}

/**
 * Opens an exam into ExamStudioDraft (reads 1 exam doc + content chunks + 1 key doc + 1 attempt-lock check).
 */
export async function loadExamForStudioEditor(params: {
  examId: string;
  actorUid: string;
  isOwnerOrAdmin: boolean;
}): Promise<{
  draft: ExamStudioDraft;
  packedChunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>;
  hasAttempts: boolean;
}> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const [examSnap, contentAndKey, hasAttempts] = await Promise.all([
    getDoc(doc(db, 'exams', params.examId)).catch((err) => {
      throw tagExamQueryError('exams:get', err);
    }),
    loadExamContentAndKeyForStaff(params.examId),
    checkExamHasAttempts(params),
  ]);
  if (!examSnap.exists()) {
    throw new Error('Exam could not be found.');
  }
  recordSessionReadUnits(1, 'exams:editorOpen');
  const examData = { ...(examSnap.data() as ExamDoc), id: examSnap.id };
  const serverUpdatedAtMs = timestampToMs(examData.updatedAt);
  const draft = hydrateStudioDraft({
    exam: examData,
    chunks: contentAndKey.chunks,
    keyDoc: contentAndKey.keyDoc,
    serverUpdatedAtMs,
  });
  draft.lockedAfterAttempt = Boolean(examData.lockedAfterAttempt || hasAttempts);
  const packedChunks = contentAndKey.chunks.map(({ updatedAt: _u, ...rest }) => rest);
  return { draft, packedChunks, hasAttempts: draft.lockedAfterAttempt };
}

/**
 * Safe 3-step creation for a brand new Exam Studio exam:
 * 1) Create `/exams/{examId}` as `draft` (throws immediately if permission denied — nothing was saved)
 * 2) Create `/examContent/{examId}_chunk_i` (<= 50 items/chunk, zero secrets)
 * 3) Create `/examKeys/{examId}` (teacher-only answers, explanations, transcripts)
 */
export async function createExamDraftInFirestore(draft: ExamStudioDraft): Promise<{
  packed: PackedExamForFirestore;
  serverUpdatedAtMs: number;
  writtenChunks: number;
  partialError?: string;
}> {
  const draftToPack: ExamStudioDraft = { ...draft, status: 'draft' };
  const packed = packExamDraftForFirestore(draftToPack, 1);

  // Step 1: Create exam doc first so examContent & examKeys create rules pass exists(/exams/{examId})
  const examRef = doc(db, 'exams', packed.exam.id);
  const examPayload = {
    ...packed.exam,
    status: 'draft' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(examRef, examPayload).catch((err) => {
    throw tagExamQueryError('exams:create', err);
  });
  recordSessionWriteUnits(estimatePayloadWriteUnits(examPayload), 'exams:studioCreate');

  // Step 2 & 3: Create chunks and key doc
  let writtenChunks = 0;
  try {
    for (const chunk of packed.chunks) {
      const chunkPayload = { ...chunk, updatedAt: serverTimestamp() };
      await setDoc(doc(db, 'examContent', chunk.id), chunkPayload);
      recordSessionWriteUnits(estimatePayloadWriteUnits(chunkPayload), 'examContent:studioCreate');
      writtenChunks += 1;
    }

    const keyPayload = { ...packed.key, updatedAt: serverTimestamp() };
    await setDoc(doc(db, 'examKeys', packed.key.id), keyPayload);
    recordSessionWriteUnits(estimatePayloadWriteUnits(keyPayload), 'examKeys:studioCreate');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to save exam questions or answer key.';
    return {
      packed,
      serverUpdatedAtMs: Date.now(),
      writtenChunks,
      partialError: msg,
    };
  }

  // If caller wanted ready right away (e.g. clean CSV import -> ready stays draft until Finish), keep draft here
  const freshSnap = await getDoc(examRef).catch(() => null);
  const serverUpdatedAtMs = freshSnap?.exists()
    ? timestampToMs((freshSnap.data() as ExamDoc).updatedAt)
    : Date.now();
  return { packed, serverUpdatedAtMs, writtenChunks };
}

export type SaveStudioDraftResult =
  | {
      conflict: true;
      serverUpdatedAtMs: number;
      localUpdatedAtMs: number;
    }
  | {
      conflict: false;
      packed: PackedExamForFirestore;
      serverUpdatedAtMs: number;
      writtenChunks: number;
    };

/**
 * Diff-only Exam Studio save with optimistic conflict detection:
 * - Reads `/exams/{id}` once to check if another teacher saved newer changes.
 * - Writes ONLY changed `/examContent` chunks (never deletes chunks for teachers since delete is owner-only).
 * - Updates `/examKeys/{id}` and `/exams/{id}` preserving immutable fields (`createdBy`, `createdAt`, and `teacherIds` for teachers).
 */
export async function saveExamDraftToFirestore(params: {
  draft: ExamStudioDraft;
  prevChunks: Array<Omit<ExamContentChunkDoc, 'updatedAt'>>;
  isOwnerOrAdmin: boolean;
  forceOverwrite?: boolean;
}): Promise<SaveStudioDraftResult> {
  const { draft, prevChunks, isOwnerOrAdmin, forceOverwrite } = params;
  const examRef = doc(db, 'exams', draft.id);
  const serverSnap = await getDoc(examRef);
  recordSessionReadUnits(1, 'exams:studioConflictCheck');

  if (!serverSnap.exists()) {
    // Exam does not exist yet on Firestore — run safe create flow
    const created = await createExamDraftInFirestore(draft);
    if (created.partialError) {
      throw new Error(created.partialError);
    }
    return {
      conflict: false,
      packed: created.packed,
      serverUpdatedAtMs: created.serverUpdatedAtMs,
      writtenChunks: created.writtenChunks,
    };
  }

  const serverExam = serverSnap.data() as ExamDoc;
  const serverMs = timestampToMs(serverExam.updatedAt);
  if (
    !forceOverwrite &&
    draft.serverUpdatedAtMs > 0 &&
    serverMs > draft.serverUpdatedAtMs + 1500
  ) {
    return {
      conflict: true,
      serverUpdatedAtMs: serverMs,
      localUpdatedAtMs: draft.serverUpdatedAtMs,
    };
  }

  // Keep existing teacherIds intact for non-owner teachers (required by firestore.rules)
  const effectiveDraft: ExamStudioDraft = {
    ...draft,
    teacherIds: isOwnerOrAdmin ? draft.teacherIds : serverExam.teacherIds,
    createdBy: serverExam.createdBy,
  };

  // Teachers cannot delete examContent chunks; keep at least prevChunks.length chunks (empty tail chunks if shrunk)
  const minChunkCount = isOwnerOrAdmin ? 1 : Math.max(1, prevChunks.length);
  const packed = packExamDraftForFirestore(effectiveDraft, minChunkCount);

  const prevChunkIds = new Set(prevChunks.map((c) => c.id));
  const changedIndices = getChangedChunkIndices(prevChunks, packed.chunks);

  let writtenChunks = 0;
  for (const idx of changedIndices) {
    const chunk = packed.chunks[idx];
    const chunkRef = doc(db, 'examContent', chunk.id);
    if (prevChunkIds.has(chunk.id)) {
      const updateChunkPayload = {
        teacherIds: chunk.teacherIds,
        chunkCount: chunk.chunkCount,
        items: chunk.items,
        passages: chunk.passages,
        audioAssets: chunk.audioAssets,
        essayTopics: chunk.essayTopics,
        partMeta: chunk.partMeta,
        instructions: chunk.instructions,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(chunkRef, updateChunkPayload);
      recordSessionWriteUnits(estimatePayloadWriteUnits(updateChunkPayload), 'examContent:studioUpdate');
    } else {
      const createChunkPayload = { ...chunk, updatedAt: serverTimestamp() };
      await setDoc(chunkRef, createChunkPayload);
      recordSessionWriteUnits(estimatePayloadWriteUnits(createChunkPayload), 'examContent:studioAddChunk');
    }
    writtenChunks += 1;
  }

  // Owner cleanup if chunk count decreased
  if (isOwnerOrAdmin && prevChunks.length > packed.chunks.length) {
    for (let i = packed.chunks.length; i < prevChunks.length; i += 1) {
      await deleteDoc(doc(db, 'examContent', prevChunks[i].id)).catch(() => undefined);
    }
  }

  // Write examKeys (update if exists, setDoc if missing)
  const keyRef = doc(db, 'examKeys', packed.key.id);
  const keySnap = await getDoc(keyRef).catch(() => null);
  if (keySnap?.exists()) {
    const keyUpdate = {
      teacherIds: packed.key.teacherIds,
      answersByQuestionId: packed.key.answersByQuestionId,
      acceptedOverridesByQuestionId: packed.key.acceptedOverridesByQuestionId,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(keyRef, keyUpdate);
    recordSessionWriteUnits(estimatePayloadWriteUnits(keyUpdate), 'examKeys:studioUpdate');
  } else {
    const keyCreate = { ...packed.key, updatedAt: serverTimestamp() };
    await setDoc(keyRef, keyCreate);
    recordSessionWriteUnits(estimatePayloadWriteUnits(keyCreate), 'examKeys:studioCreate');
  }

  // Update exam metadata doc (never mutating id, createdBy, createdAt)
  const examUpdate: Record<string, unknown> = {
    title: packed.exam.title,
    examType: packed.exam.examType,
    levelId: packed.exam.levelId,
    teacherIds: packed.exam.teacherIds,
    blueprint: packed.exam.blueprint,
    totalPoints: packed.exam.totalPoints,
    durationMinutes: packed.exam.durationMinutes,
    passMarkPct: packed.exam.passMarkPct,
    difficultyMix: packed.exam.difficultyMix,
    itemCount: packed.exam.itemCount,
    partCount: packed.exam.partCount,
    status: packed.exam.status,
    isSample: packed.exam.isSample,
    lockedAfterAttempt: packed.exam.lockedAfterAttempt,
    description: packed.exam.description || '',
    instructions: packed.exam.instructions || '',
    essayTopics: packed.exam.essayTopics || [],
    unitTags: packed.exam.unitTags || [],
    updatedAt: serverTimestamp(),
  };
  await updateDoc(examRef, examUpdate);
  recordSessionWriteUnits(estimatePayloadWriteUnits(examUpdate), 'exams:studioUpdate');

  const refreshed = await getDoc(examRef).catch(() => null);
  const nextServerMs = refreshed?.exists()
    ? timestampToMs((refreshed.data() as ExamDoc).updatedAt)
    : Date.now();

  return {
    conflict: false,
    packed,
    serverUpdatedAtMs: nextServerMs,
    writtenChunks,
  };
}

export async function setExamStatusInFirestore(
  examId: string,
  status: ExamStatus
): Promise<void> {
  await updateDoc(doc(db, 'exams', examId), {
    status,
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    throw tagExamQueryError(`exams:setStatus(${status})`, err);
  });
  recordSessionWriteUnits(2, `exams:setStatus_${status}`);
}

export async function duplicateExamInFirestore(params: {
  sourceExamId: string;
  actorUid: string;
  teacherIds: string[];
  newTitle?: string;
  isOwnerOrAdmin: boolean;
}): Promise<{ draft: ExamStudioDraft; packed: PackedExamForFirestore }> {
  const loaded = await loadExamForStudioEditor({
    examId: params.sourceExamId,
    actorUid: params.actorUid,
    isOwnerOrAdmin: params.isOwnerOrAdmin,
  });
  const copyId = makeSafeExamId(`exam_${(loaded.draft.levelId || 'b1').toLowerCase()}`);
  const mergedTeachers = Array.from(
    new Set([...params.teacherIds, params.actorUid].filter(Boolean))
  ).slice(0, 10);
  const copyDraft: ExamStudioDraft = {
    ...loaded.draft,
    id: copyId,
    title: (params.newTitle || `${loaded.draft.title} (Copy)`).trim().slice(0, 160),
    teacherIds: mergedTeachers.length > 0 ? mergedTeachers : [params.actorUid],
    status: 'draft',
    lockedAfterAttempt: false,
    copiedFromExamId: params.sourceExamId,
    createdBy: params.actorUid,
    serverUpdatedAtMs: 0,
  };
  const created = await createExamDraftInFirestore(copyDraft);
  if (created.partialError) {
    throw new Error(created.partialError);
  }
  copyDraft.serverUpdatedAtMs = created.serverUpdatedAtMs;
  return { draft: copyDraft, packed: created.packed };
}

export async function updateExamAssignmentSettings(params: {
  assignmentId: string;
  closesAt?: Date;
  status?: 'open' | 'closed';
  cameraMode?: ExamCameraMode;
  proctorLevel?: ExamAssignmentDoc['proctorLevel'];
  maxPhotosPerAttempt?: number;
  extraMinutesByStudent?: Record<string, number>;
  extraAttemptsByStudent?: Record<string, number>;
  cameraExceptionsByStudent?: Record<string, boolean>;
}): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (params.closesAt) {
    payload.closesAt = Timestamp.fromDate(params.closesAt);
  }
  if (params.status) {
    payload.status = params.status;
  }
  if (params.cameraMode) {
    payload.cameraMode = params.cameraMode;
  }
  if (params.proctorLevel) {
    payload.proctorLevel = params.proctorLevel;
  }
  if (typeof params.maxPhotosPerAttempt === 'number') {
    payload.maxPhotosPerAttempt = clampInt(params.maxPhotosPerAttempt, 0, 12);
  }
  if (params.extraMinutesByStudent) {
    payload.extraMinutesByStudent = params.extraMinutesByStudent;
  }
  if (params.extraAttemptsByStudent) {
    payload.extraAttemptsByStudent = params.extraAttemptsByStudent;
  }
  if (params.cameraExceptionsByStudent) {
    payload.cameraExceptionsByStudent = params.cameraExceptionsByStudent;
  }
  await updateDoc(doc(db, 'examAssignments', params.assignmentId), payload);
  recordSessionWriteUnits(3, 'examAssignments:updateSettings');
}

/**
 * Loads Question Bank items for ONE level and ONE unit, 20 at a time (low reads).
 * Never loads the whole questionBank collection.
 */
export async function loadQuestionBankByLevelUnit(params: {
  levelIds: string[];
  unitNumber: number;
  pageSize?: number;
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<{
  items: QuestionBankItem[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const pageSize = clampInt(params.pageSize ?? 20, 1, 25);
  const cleanLevels = Array.from(new Set(params.levelIds.map((l) => l.trim()).filter(Boolean))).slice(0, 10);
  const unitNum = clampInt(params.unitNumber, 1, 50);

  if (cleanLevels.length === 0) {
    return { items: [], lastDoc: null, hasMore: false };
  }

  try {
    const constraints = [
      cleanLevels.length === 1
        ? where('levelId', '==', cleanLevels[0])
        : where('levelId', 'in', cleanLevels),
      where('unitNumber', '==', unitNum),
      ...(params.lastDoc ? [startAfter(params.lastDoc)] : []),
      limit(pageSize + 1),
    ];
    const snap = await getDocs(query(collection(db, 'questionBank'), ...constraints));
    recordSessionReadUnits(Math.max(1, snap.size), 'questionBank:examPicker');
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = docs.map((d) => ({ ...(d.data() as QuestionBankItem), id: d.id }));
    return {
      items,
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  } catch {
    // Fallback if composite index (levelId + unitNumber) is not deployed: query by unitNumber only (bounded) and filter client-side
    const snap = await getDocs(
      query(collection(db, 'questionBank'), where('unitNumber', '==', unitNum), limit(80))
    );
    recordSessionReadUnits(Math.max(1, snap.size), 'questionBank:examPickerFallback');
    const normalizedLevels = new Set(cleanLevels.map((l) => l.toLowerCase()));
    const filtered = snap.docs
      .map((d) => ({ ...(d.data() as QuestionBankItem), id: d.id }))
      .filter((item) => normalizedLevels.has((item.levelId || '').toLowerCase()));
    return {
      items: filtered.slice(0, pageSize),
      lastDoc: null,
      hasMore: false,
    };
  }
}

