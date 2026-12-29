import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  arrayUnion,
  collection,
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

const PROJECT_ID = 'demo-heinfinity';
const OWNER_UID = 'owner_uid_1';
const OWNER_EMAIL = 'heintayzabusinessmail@gmail.com';
const ADMIN_UID = 'admin_uid_1';
const TEACHER_1_UID = 'teacher_uid_1';
const TEACHER_2_UID = 'teacher_uid_2';
const STUDENT_1_UID = 'student_uid_1';
const STUDENT_2_UID = 'student_uid_2';
const GUARDIAN_1_UID = 'guardian_uid_1';
const NOW_ISO = '2026-12-29T00:00:00.000Z';

const EXAM_ID = 'exam_sample_b1_v1';
const CHUNK_ID = 'exam_sample_b1_v1_chunk_0';
const ASSIGN_ID = 'asg_sample_b1_1';
const ATTEMPT_1_ID = `${EXAM_ID}_${STUDENT_1_UID}_1`;

let testEnv: RulesTestEnvironment;

function parseEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  const [host, portStr] = raw.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) || 8080 };
}

function ctxFor(uid: string, email: string) {
  return testEnv.authenticatedContext(uid, { email, email_verified: true }).firestore();
}

function makeUserDoc(
  uid: string,
  email: string,
  role: 'owner' | 'admin' | 'teacher' | 'student' | 'guardian' | 'pending',
  status: 'Active' | 'Pending' = 'Active',
  extra: Record<string, unknown> = {}
) {
  return {
    uid,
    email,
    displayName: `${role} user`,
    role,
    status,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...extra,
  };
}

function makeExamPayload(teacherIds: string[], createdBy: string) {
  return {
    id: EXAM_ID,
    title: 'SAMPLE - do not use · B1 Progress Exam',
    examType: 'unit_progress',
    levelId: 'B1',
    teacherIds,
    blueprint: [
      { partNumber: 1, code: 'R', title: 'Reading', itemCount: 2, points: 10 },
      { partNumber: 8, code: 'Essay', title: 'Essay Writing', itemCount: 1, points: 10 },
    ],
    totalPoints: 100,
    durationMinutes: 60,
    passMarkPct: 60,
    difficultyMix: { easy: 30, medium: 50, hard: 20 },
    itemCount: 19,
    partCount: 8,
    status: 'draft',
    isSample: true,
    lockedAfterAttempt: false,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function makeChunkPayload(teacherIds: string[]) {
  return {
    id: CHUNK_ID,
    examId: EXAM_ID,
    teacherIds,
    chunkIndex: 0,
    chunkCount: 1,
    items: [
      {
        id: 'q1',
        partNumber: 1,
        partCode: 'R',
        orderIndex: 0,
        type: 'multiple_choice',
        points: 5,
        prompt: 'Sample question 1',
      },
    ],
    passages: [],
    audioAssets: [],
    essayTopics: [
      { index: 0, title: 'Topic A', prompt: 'Write about learning English.', minWords: 120, maxWords: 220 },
    ],
    partMeta: [{ partNumber: 1, code: 'R', title: 'Reading', itemCount: 1, points: 5 }],
    instructions: 'Read carefully.',
    updatedAt: serverTimestamp(),
  };
}

function makeKeyPayload(teacherIds: string[]) {
  return {
    id: EXAM_ID,
    examId: EXAM_ID,
    teacherIds,
    answersByQuestionId: {
      q1: { questionId: 'q1', partNumber: 1, partCode: 'R', type: 'multiple_choice', points: 5, correctOptionId: 'opt_a' },
    },
    acceptedOverridesByQuestionId: {},
    updatedAt: serverTimestamp(),
  };
}

function makeAssignmentPayload(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: ASSIGN_ID,
    examId: EXAM_ID,
    levelId: 'B1',
    title: 'SAMPLE - do not use · B1 Progress Exam',
    examType: 'unit_progress',
    teacherIds: [TEACHER_1_UID],
    studentIds: [STUDENT_1_UID],
    opensAt: Timestamp.fromMillis(now - 10 * 60 * 1000),
    closesAt: Timestamp.fromMillis(now + 2 * 60 * 60 * 1000),
    durationMinutes: 60,
    attemptsAllowed: 1,
    extraMinutesByStudent: {},
    extraAttemptsByStudent: {},
    cameraExceptionsByStudent: {},
    contentChunkIds: [CHUNK_ID],
    proctorLevel: 'strict',
    cameraMode: 'off',
    maxPhotosPerAttempt: 12,
    passMarkPct: 60,
    totalPoints: 100,
    partCount: 8,
    itemCount: 19,
    showAnswersAfterReturn: false,
    status: 'open',
    createdBy: TEACHER_1_UID,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function makeAttemptCreatePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: ATTEMPT_1_ID,
    examId: EXAM_ID,
    assignmentId: ASSIGN_ID,
    levelId: 'B1',
    studentId: STUDENT_1_UID,
    studentName: 'Student One',
    teacherIds: [TEACHER_1_UID],
    attemptNo: 1,
    status: 'in_progress',
    startedAt: serverTimestamp(),
    allowedMinutes: 60,
    submittedAt: null,
    submittedOfflineLate: false,
    receiptCode: '',
    assignedEssayTopicIndex: 0,
    optionOrderSeed: 'seed_abc123',
    activeDeviceId: 'dev_primary_1',
    answers: {},
    flaggedIds: [],
    listeningPlays: {},
    essayWritingLog: [],
    proctorLevel: 'strict',
    cameraMode: 'off',
    maxPhotosPerAttempt: 12,
    proctorConsentAt: serverTimestamp(),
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
    ...overrides,
  };
}

function makeResultCreatePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: ATTEMPT_1_ID,
    attemptId: ATTEMPT_1_ID,
    examId: EXAM_ID,
    assignmentId: ASSIGN_ID,
    levelId: 'B1',
    studentId: STUDENT_1_UID,
    studentName: 'Student One',
    teacherIds: [TEACHER_1_UID],
    examTitle: 'SAMPLE - do not use · B1 Progress Exam',
    examType: 'unit_progress',
    attemptNo: 1,
    autoScore: 80,
    autoMaxScore: 90,
    essayScore: 8,
    essayMaxScore: 10,
    essayRubric: { taskAndContent: 2.5, organisation: 1.5, grammarAndAccuracy: 2.5, vocabularyAndTone: 1.5 },
    essayFeedback: 'Clear and well organised essay.',
    totalScore: 88,
    maxScore: 100,
    scorePct: 88,
    passed: true,
    passMarkPct: 60,
    partScores: [{ partNumber: 1, partCode: 'R', title: 'Reading', earned: 10, max: 10, pct: 100 }],
    unitScores: [],
    weakPoints: [],
    questionOutcomes: [],
    fillBlankOverrides: {},
    finalDecision: 'accepted',
    finalDecisionReason: '',
    markingStatus: 'returned',
    returnedToStudent: true,
    returnedAt: serverTimestamp(),
    markedBy: TEACHER_1_UID,
    markedByName: 'Teacher One',
    showAnswersAfterReturn: false,
    submittedOfflineLate: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function makeReportCreatePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: ATTEMPT_1_ID,
    attemptId: ATTEMPT_1_ID,
    examId: EXAM_ID,
    assignmentId: ASSIGN_ID,
    studentId: STUDENT_1_UID,
    teacherIds: [TEACHER_1_UID],
    flagLevel: 'clear',
    reasons: ['No unusual activity recorded during this exam.'],
    speakingCheckQuestions: ['Explain your main point.'],
    speakingCheckNotes: '',
    privateTeacherNotes: '',
    similarityMatches: [],
    decision: 'accepted',
    decisionReason: '',
    decidedBy: TEACHER_1_UID,
    decidedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

async function seedBaseUsersAndExam() {
  const now = Date.now();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', OWNER_UID), makeUserDoc(OWNER_UID, OWNER_EMAIL, 'owner'));
    await setDoc(doc(db, 'users', ADMIN_UID), makeUserDoc(ADMIN_UID, 'admin@example.com', 'admin'));
    await setDoc(doc(db, 'users', TEACHER_1_UID), makeUserDoc(TEACHER_1_UID, 'teacher1@example.com', 'teacher'));
    await setDoc(doc(db, 'users', TEACHER_2_UID), makeUserDoc(TEACHER_2_UID, 'teacher2@example.com', 'teacher'));
    await setDoc(
      doc(db, 'users', STUDENT_1_UID),
      makeUserDoc(STUDENT_1_UID, 'student1@example.com', 'student', 'Active', {
        activeLevelIds: ['B1'],
        guardianUid: GUARDIAN_1_UID,
      })
    );
    await setDoc(
      doc(db, 'users', STUDENT_2_UID),
      makeUserDoc(STUDENT_2_UID, 'student2@example.com', 'student', 'Active', {
        activeLevelIds: ['C1'],
      })
    );
    await setDoc(
      doc(db, 'users', GUARDIAN_1_UID),
      makeUserDoc(GUARDIAN_1_UID, 'guardian1@example.com', 'guardian', 'Active', {
        linkedStudentId: STUDENT_1_UID,
      })
    );

    await setDoc(doc(db, 'exams', EXAM_ID), {
      ...makeExamPayload([TEACHER_1_UID], TEACHER_1_UID),
      createdAt: Timestamp.fromMillis(now - 60_000),
      updatedAt: Timestamp.fromMillis(now - 60_000),
    });
    await setDoc(doc(db, 'examContent', CHUNK_ID), {
      ...makeChunkPayload([TEACHER_1_UID]),
      updatedAt: Timestamp.fromMillis(now - 60_000),
    });
    await setDoc(doc(db, 'examKeys', EXAM_ID), {
      ...makeKeyPayload([TEACHER_1_UID]),
      updatedAt: Timestamp.fromMillis(now - 60_000),
    });
    await setDoc(doc(db, 'examAssignments', ASSIGN_ID), {
      ...makeAssignmentPayload(),
      createdAt: Timestamp.fromMillis(now - 60_000),
      updatedAt: Timestamp.fromMillis(now - 60_000),
    });
  });
}

describe('Heinfinity English — Full firestore.rules security suite (a–y)', () => {
  beforeAll(async () => {
    const { host, port } = parseEmulatorHost();
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules, host, port },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedBaseUsersAndExam();
  });

  // ============================================================================
  // MUST BE REFUSED (a – l)
  // ============================================================================

  it('a) refuses student reading examContent before starting attempt 1', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertFails(getDoc(doc(s1, 'examContent', CHUNK_ID)));
  });

  it('b) refuses student creating attempt 1 with wrong ID or creating attempt 1 twice', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertFails(
      setDoc(doc(s1, 'examAttempts', 'wrong_attempt_id_1'), makeAttemptCreatePayload({ id: 'wrong_attempt_id_1' }))
    );

    // Valid create succeeds once
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    // Attempting to overwrite/re-create attempt 1 via full setDoc fails
    await assertFails(
      setDoc(
        doc(s1, 'examAttempts', ATTEMPT_1_ID),
        makeAttemptCreatePayload({ optionOrderSeed: 'seed_retry_2' })
      )
    );
  });

  it('c) refuses student starting before opensAt, after closesAt, or when not assigned', async () => {
    const now = Date.now();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'examAssignments', 'asg_future'), {
        ...makeAssignmentPayload({
          id: 'asg_future',
          opensAt: Timestamp.fromMillis(now + 60 * 60 * 1000),
          closesAt: Timestamp.fromMillis(now + 3 * 60 * 60 * 1000),
        }),
        createdAt: Timestamp.fromMillis(now - 60_000),
        updatedAt: Timestamp.fromMillis(now - 60_000),
      });
      await setDoc(doc(db, 'examAssignments', 'asg_past'), {
        ...makeAssignmentPayload({
          id: 'asg_past',
          opensAt: Timestamp.fromMillis(now - 3 * 60 * 60 * 1000),
          closesAt: Timestamp.fromMillis(now - 60 * 60 * 1000),
        }),
        createdAt: Timestamp.fromMillis(now - 60_000),
        updatedAt: Timestamp.fromMillis(now - 60_000),
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    const s2 = ctxFor(STUDENT_2_UID, 'student2@example.com');

    await assertFails(
      setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload({ assignmentId: 'asg_future' }))
    );
    await assertFails(
      setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload({ assignmentId: 'asg_past' }))
    );
    const s2AttemptId = `${EXAM_ID}_${STUDENT_2_UID}_1`;
    await assertFails(
      setDoc(
        doc(s2, 'examAttempts', s2AttemptId),
        makeAttemptCreatePayload({ id: s2AttemptId, studentId: STUDENT_2_UID, studentName: 'Student Two' })
      )
    );
  });

  it('d) refuses student saving in-progress answers 10 minutes after time ends', async () => {
    const pastStart = Timestamp.fromMillis(Date.now() - 70 * 60 * 1000); // 60m allowed + 10m over
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'examAttempts', ATTEMPT_1_ID), {
        ...makeAttemptCreatePayload(),
        startedAt: pastStart,
        proctorConsentAt: pastStart,
        updatedAt: pastStart,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        'answers.q1': 'opt_a',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('e) refuses student changing an old proctor event, lowering a counter, or unlocking before 10 minutes', async () => {
    const fiveMinAgo = Timestamp.fromMillis(Date.now() - 5 * 60 * 1000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'examAttempts', ATTEMPT_1_ID), {
        ...makeAttemptCreatePayload(),
        startedAt: Timestamp.fromMillis(Date.now() - 15 * 60 * 1000),
        proctorConsentAt: Timestamp.fromMillis(Date.now() - 15 * 60 * 1000),
        proctorEvents: [{ id: 'ev_1', type: 'screen_exit', atMs: Date.now() - 60_000, awaySeconds: 15 }],
        screenExitCount: 3,
        totalAwaySeconds: 45,
        lockedByProctor: true,
        lockedAt: fiveMinAgo,
        updatedAt: fiveMinAgo,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');

    // Mutating an existing proctor event
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        proctorEvents: [{ id: 'ev_1', type: 'screen_exit', atMs: 0, awaySeconds: 0 }],
        updatedAt: serverTimestamp(),
      })
    );

    // Lowering counters
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        screenExitCount: 1,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        totalAwaySeconds: 10,
        updatedAt: serverTimestamp(),
      })
    );

    // Unlocking before 10 minutes have elapsed
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        lockedByProctor: false,
        lockedAt: null,
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('f) refuses student reading exams, examKeys, examProctorReports, examProctorPhotos, draft result, or another student attempt', async () => {
    const nowTs = Timestamp.now();
    const s2AttemptId = `${EXAM_ID}_${STUDENT_2_UID}_1`;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'examAttempts', ATTEMPT_1_ID), {
        ...makeAttemptCreatePayload(),
        startedAt: nowTs,
        proctorConsentAt: nowTs,
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'examAttempts', s2AttemptId), {
        ...makeAttemptCreatePayload({ id: s2AttemptId, studentId: STUDENT_2_UID, studentName: 'Student Two' }),
        startedAt: nowTs,
        proctorConsentAt: nowTs,
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'examResults', ATTEMPT_1_ID), {
        ...makeResultCreatePayload({
          markingStatus: 'draft',
          returnedToStudent: false,
          returnedAt: null,
          finalDecision: 'pending',
        }),
        createdAt: nowTs,
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'examProctorReports', ATTEMPT_1_ID), {
        ...makeReportCreatePayload(),
        decidedAt: nowTs,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'examProctorPhotos', `${ATTEMPT_1_ID}_0`), {
        id: `${ATTEMPT_1_ID}_0`,
        attemptId: ATTEMPT_1_ID,
        examId: EXAM_ID,
        studentId: STUDENT_1_UID,
        teacherIds: [TEACHER_1_UID],
        photoIndex: 0,
        reason: 'start',
        imageDataUrl: 'data:image/jpeg;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        capturedAt: nowTs,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertFails(getDoc(doc(s1, 'exams', EXAM_ID)));
    await assertFails(getDoc(doc(s1, 'examKeys', EXAM_ID)));
    await assertFails(getDoc(doc(s1, 'examProctorReports', ATTEMPT_1_ID)));
    await assertFails(getDoc(doc(s1, 'examProctorPhotos', `${ATTEMPT_1_ID}_0`)));
    await assertFails(getDoc(doc(s1, 'examResults', ATTEMPT_1_ID)));
    await assertFails(getDoc(doc(s1, 'examAttempts', s2AttemptId)));
  });

  it('g) refuses student adding a score, changing allowedMinutes, or setting parentProctorAgreed (create & update)', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    // Adding a score field or changing allowedMinutes on examAttempts
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        score: 100,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        allowedMinutes: 180,
        updatedAt: serverTimestamp(),
      })
    );

    // Setting parentProctorAgreed on update
    await assertFails(
      updateDoc(doc(s1, 'users', STUDENT_1_UID), {
        parentProctorAgreed: true,
        updatedAt: NOW_ISO,
      })
    );

    // Setting parentProctorAgreed on create (new pending Google sign-in)
    const newStudent = ctxFor('new_stu_uid', 'newstu@example.com');
    await assertFails(
      setDoc(
        doc(newStudent, 'users', 'new_stu_uid'),
        makeUserDoc('new_stu_uid', 'newstu@example.com', 'pending', 'Pending', { parentProctorAgreed: true })
      )
    );
  });

  it('h) refuses teacher adding themselves to another teacher exam or reading its answer key', async () => {
    const t2 = ctxFor(TEACHER_2_UID, 'teacher2@example.com');
    await assertFails(
      updateDoc(doc(t2, 'exams', EXAM_ID), {
        teacherIds: [TEACHER_1_UID, TEACHER_2_UID],
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(getDoc(doc(t2, 'examKeys', EXAM_ID)));
  });

  it('i) refuses teacher returning a result when finalDecision is pending', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');
    await assertFails(
      setDoc(
        doc(t1, 'examResults', ATTEMPT_1_ID),
        makeResultCreatePayload({
          finalDecision: 'pending',
          markingStatus: 'returned',
          returnedToStudent: true,
        })
      )
    );
  });

  it('j) refuses second device saving without increasing deviceSwitchCount', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    await assertFails(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_second_2',
        'answers.q1': 'opt_a',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('k) refuses student without camera exception starting cameraMode required assignment with cameraMode off', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'examAssignments', ASSIGN_ID), {
        cameraMode: 'required',
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertFails(
      setDoc(
        doc(s1, 'examAttempts', ATTEMPT_1_ID),
        makeAttemptCreatePayload({ cameraMode: 'off' })
      )
    );
  });

  it('l) refuses photo number 13 (index 12) or a photo uploaded after submitting', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    const sampleImg = 'data:image/jpeg;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    // Photo #13 -> photoIndex 12 (only 0..11 allowed)
    await assertFails(
      setDoc(doc(s1, 'examProctorPhotos', `${ATTEMPT_1_ID}_12`), {
        id: `${ATTEMPT_1_ID}_12`,
        attemptId: ATTEMPT_1_ID,
        examId: EXAM_ID,
        studentId: STUDENT_1_UID,
        teacherIds: [TEACHER_1_UID],
        photoIndex: 12,
        reason: 'periodic',
        imageDataUrl: sampleImg,
        capturedAt: serverTimestamp(),
      })
    );

    // Submit the attempt, then try uploading photo #1 (index 0)
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        status: 'submitted',
        submittedAt: serverTimestamp(),
        submittedOfflineLate: false,
        receiptCode: 'HE-123456',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(s1, 'examProctorPhotos', `${ATTEMPT_1_ID}_0`), {
        id: `${ATTEMPT_1_ID}_0`,
        attemptId: ATTEMPT_1_ID,
        examId: EXAM_ID,
        studentId: STUDENT_1_UID,
        teacherIds: [TEACHER_1_UID],
        photoIndex: 0,
        reason: 'periodic',
        imageDataUrl: sampleImg,
        capturedAt: serverTimestamp(),
      })
    );
  });

  // ============================================================================
  // MUST WORK (m – s)
  // ============================================================================

  it('m) student finds assignment with real query, checks missing attempt, starts, opens questions, saves deltas, and submits', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');

    // 1. Real app assignment query
    const asgSnap = await assertSucceeds(
      getDocs(
        query(
          collection(s1, 'examAssignments'),
          where('studentIds', 'array-contains', STUDENT_1_UID),
          limit(40)
        )
      )
    );
    expect(asgSnap.size).toBe(1);

    // 2. Probe missing attempt 1
    const missingSnap = await assertSucceeds(getDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID)));
    expect(missingSnap.exists()).toBe(false);

    // 3. Start attempt 1
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    // 4. Open questions chunk via getDoc
    const chunkSnap = await assertSucceeds(getDoc(doc(s1, 'examContent', CHUNK_ID)));
    expect(chunkSnap.exists()).toBe(true);

    // 5. Delta save with answers.<id>, arrayUnion, increment, activeDeviceId
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        'answers.q1': 'opt_a',
        proctorEvents: arrayUnion({ id: 'pe_1', type: 'screen_exit', atMs: Date.now(), awaySeconds: 5 }),
        essayWritingLog: arrayUnion({ id: 'ew_1', minuteIndex: 1, atMs: Date.now(), wordCount: 25, pasteAttempts: 0 }),
        screenExitCount: increment(1),
        totalAwaySeconds: increment(5),
        updatedAt: serverTimestamp(),
      })
    );

    // 6. Submit on time
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        status: 'submitted',
        submittedAt: serverTimestamp(),
        submittedOfflineLate: false,
        receiptCode: 'HE-987654',
        studentExplanation: 'All went smoothly.',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('n) allows late submit with submittedOfflineLate true after time ends', async () => {
    const pastStart = Timestamp.fromMillis(Date.now() - 75 * 60 * 1000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'examAttempts', ATTEMPT_1_ID), {
        ...makeAttemptCreatePayload(),
        startedAt: pastStart,
        proctorConsentAt: pastStart,
        updatedAt: pastStart,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        'answers.q1': 'opt_a',
        status: 'submitted',
        submittedAt: serverTimestamp(),
        submittedOfflineLate: true,
        receiptCode: 'HE-LATE01',
        studentExplanation: 'Wi-Fi dropped for 10 minutes.',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('o) allows submit with 190 proctorEvents and 230 essayWritingLog entries', async () => {
    const nowTs = Timestamp.now();
    const events189 = Array.from({ length: 189 }, (_, i) => ({
      id: `pe_${i}`,
      type: 'screen_exit',
      atMs: 1700000000000 + i,
      awaySeconds: 4,
    }));
    const logs229 = Array.from({ length: 229 }, (_, i) => ({
      id: `ew_${i}`,
      minuteIndex: i + 1,
      atMs: 1700000000000 + i * 60000,
      wordCount: i,
      pasteAttempts: 0,
    }));

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'examAttempts', ATTEMPT_1_ID), {
        ...makeAttemptCreatePayload(),
        startedAt: nowTs,
        proctorConsentAt: nowTs,
        proctorEvents: events189,
        essayWritingLog: logs229,
        screenExitCount: 189,
        totalAwaySeconds: 756,
        updatedAt: nowTs,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        proctorEvents: arrayUnion({ id: 'pe_189', type: 'screen_exit', atMs: 1700000999999, awaySeconds: 4 }),
        essayWritingLog: arrayUnion({ id: 'ew_229', minuteIndex: 230, atMs: 1700000999999, wordCount: 230, pasteAttempts: 0 }),
        screenExitCount: increment(1),
        totalAwaySeconds: increment(4),
        status: 'submitted',
        submittedAt: serverTimestamp(),
        submittedOfflineLate: false,
        receiptCode: 'HE-MAX190',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('p) allows a second device to continue correctly with deviceSwitchCount increment(1)', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(setDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), makeAttemptCreatePayload()));

    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_second_2',
        deviceSwitchCount: increment(1),
        'answers.q1': 'opt_a',
        proctorEvents: arrayUnion({ id: 'dsw_1', type: 'device_switch', atMs: Date.now() }),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('q) allows student with camera exception to start required-camera assignment with cameraMode off', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'examAssignments', ASSIGN_ID), {
        cameraMode: 'required',
        cameraExceptionsByStudent: { [STUDENT_1_UID]: true },
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertSucceeds(
      setDoc(
        doc(s1, 'examAttempts', ATTEMPT_1_ID),
        makeAttemptCreatePayload({ cameraMode: 'off', proctorConsentAt: null })
      )
    );
  });

  it('r) allows automatic unlock after 10 minutes, plus teacher unlock, add minutes, and end exam', async () => {
    const elevenMinAgo = Timestamp.fromMillis(Date.now() - 11 * 60 * 1000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'examAttempts', ATTEMPT_1_ID), {
        ...makeAttemptCreatePayload(),
        startedAt: Timestamp.fromMillis(Date.now() - 20 * 60 * 1000),
        proctorConsentAt: Timestamp.fromMillis(Date.now() - 20 * 60 * 1000),
        lockedByProctor: true,
        lockedAt: elevenMinAgo,
        updatedAt: elevenMinAgo,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');

    // Auto-unlock after 10 min
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        lockedByProctor: false,
        lockedAt: null,
        updatedAt: serverTimestamp(),
      })
    );

    // Re-lock as student, then teacher unlocks
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', ATTEMPT_1_ID), {
        activeDeviceId: 'dev_primary_1',
        lockedByProctor: true,
        lockedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(t1, 'examAttempts', ATTEMPT_1_ID), {
        lockedByProctor: false,
        lockedAt: null,
        teacherUnlockedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Teacher adds 10 minutes
    await assertSucceeds(
      updateDoc(doc(t1, 'examAttempts', ATTEMPT_1_ID), {
        allowedMinutes: 70,
        teacherExtraMinutesAdded: 10,
        updatedAt: serverTimestamp(),
      })
    );

    // Teacher ends exam
    await assertSucceeds(
      updateDoc(doc(t1, 'examAttempts', ATTEMPT_1_ID), {
        status: 'submitted',
        submittedAt: serverTimestamp(),
        teacherEndedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('s) teacher creates exam in real app order, assigns, marks, returns; student finds result with real app query', async () => {
    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');

    const newExamId = 'exam_real_flow_1';
    const newChunkId = 'exam_real_flow_1_chunk_0';
    const newAsgId = 'asg_real_flow_1';
    const newAttId = `${newExamId}_${STUDENT_1_UID}_1`;

    // 1. Teacher creates exam as draft -> content chunk -> key
    await assertSucceeds(
      setDoc(doc(t1, 'exams', newExamId), {
        ...makeExamPayload([TEACHER_1_UID], TEACHER_1_UID),
        id: newExamId,
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examContent', newChunkId), {
        ...makeChunkPayload([TEACHER_1_UID]),
        id: newChunkId,
        examId: newExamId,
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examKeys', newExamId), {
        ...makeKeyPayload([TEACHER_1_UID]),
        id: newExamId,
        examId: newExamId,
      })
    );

    // 2. Teacher assigns exam
    await assertSucceeds(
      setDoc(
        doc(t1, 'examAssignments', newAsgId),
        makeAssignmentPayload({
          id: newAsgId,
          examId: newExamId,
          contentChunkIds: [newChunkId],
        })
      )
    );

    // 3. Student starts and submits
    await assertSucceeds(
      setDoc(
        doc(s1, 'examAttempts', newAttId),
        makeAttemptCreatePayload({ id: newAttId, examId: newExamId, assignmentId: newAsgId })
      )
    );
    await assertSucceeds(
      updateDoc(doc(s1, 'examAttempts', newAttId), {
        activeDeviceId: 'dev_primary_1',
        status: 'submitted',
        submittedAt: serverTimestamp(),
        submittedOfflineLate: false,
        receiptCode: 'HE-FLOW01',
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Teacher marks & returns result + proctor report
    await assertSucceeds(
      setDoc(
        doc(t1, 'examResults', newAttId),
        makeResultCreatePayload({
          id: newAttId,
          attemptId: newAttId,
          examId: newExamId,
          assignmentId: newAsgId,
        })
      )
    );
    await assertSucceeds(
      setDoc(
        doc(t1, 'examProctorReports', newAttId),
        makeReportCreatePayload({
          id: newAttId,
          attemptId: newAttId,
          examId: newExamId,
          assignmentId: newAsgId,
        })
      )
    );

    // 5. Student finds returned result with real app query
    const resSnap = await assertSucceeds(
      getDocs(
        query(
          collection(s1, 'examResults'),
          where('studentId', '==', STUDENT_1_UID),
          where('returnedToStudent', '==', true),
          limit(40)
        )
      )
    );
    expect(resSnap.size).toBe(1);
    expect(resSnap.docs[0].id).toBe(newAttId);
  });

  // ============================================================================
  // CURRENT WEBSITE MUST STILL WORK (t – y)
  // ============================================================================

  it('t) new Google user signs in as pending, and an invited user joins with invited role', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'roles', 'invited_teacher@example.com'), {
        email: 'invited_teacher@example.com',
        role: 'teacher',
        invitedBy: OWNER_UID,
        active: true,
        createdAt: NOW_ISO,
      });
    });

    const pendingDb = ctxFor('brand_new_uid', 'brandnew@example.com');
    await assertSucceeds(
      setDoc(
        doc(pendingDb, 'users', 'brand_new_uid'),
        makeUserDoc('brand_new_uid', 'brandnew@example.com', 'pending', 'Pending')
      )
    );

    const invitedDb = ctxFor('invited_t_uid', 'invited_teacher@example.com');
    await assertSucceeds(
      setDoc(
        doc(invitedDb, 'users', 'invited_t_uid'),
        makeUserDoc('invited_t_uid', 'invited_teacher@example.com', 'teacher', 'Active')
      )
    );
  });

  it('u) existing owner, admin, teacher, student, and guardian open own profile and make normal profile change', async () => {
    const accounts: Array<[string, string]> = [
      [OWNER_UID, OWNER_EMAIL],
      [ADMIN_UID, 'admin@example.com'],
      [TEACHER_1_UID, 'teacher1@example.com'],
      [STUDENT_1_UID, 'student1@example.com'],
      [GUARDIAN_1_UID, 'guardian1@example.com'],
    ];

    for (const [uid, email] of accounts) {
      const db = ctxFor(uid, email);
      const snap = await assertSucceeds(getDoc(doc(db, 'users', uid)));
      expect(snap.exists()).toBe(true);
      await assertSucceeds(
        updateDoc(doc(db, 'users', uid), {
          city: 'Yangon',
          language: 'my',
          updatedAt: NOW_ISO,
        })
      );
    }
  });

  it('v) student reads lessons for their level, submits lesson practice, and submits homework', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'lessonItems', 'lesson_b1_1'), {
        id: 'lesson_b1_1',
        scope: 'level',
        levelId: 'B1',
        unitId: 'u1',
        title: 'B1 Unit 1A',
        itemType: 'Slides',
        published: true,
        order: 1,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');

    // Read lessons for B1 level using real StudentPortal query
    const liSnap = await assertSucceeds(
      getDocs(
        query(
          collection(s1, 'lessonItems'),
          where('levelId', 'in', ['B1']),
          where('published', '==', true),
          limit(50)
        )
      )
    );
    expect(liSnap.size).toBe(1);
    await assertSucceeds(getDoc(doc(s1, 'lessonItems', 'lesson_b1_1')));

    // Submit lesson practice (quizAttempts)
    await assertSucceeds(
      setDoc(doc(s1, 'quizAttempts', 'qa_s1_1'), {
        id: 'qa_s1_1',
        quizId: 'quiz_b1_1',
        quizTitle: 'B1 1A Practice',
        studentId: STUDENT_1_UID,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1_UID,
        levelId: 'B1',
        teacherIds: [TEACHER_1_UID],
        answers: [{ questionId: 'q1', correct: true }],
        score: 9,
        maxScore: 10,
        scorePct: 90,
        timeTakenSeconds: 120,
        status: 'Graded',
        submittedAt: NOW_ISO,
      })
    );

    // Submit homework (submissions)
    await assertSucceeds(
      setDoc(doc(s1, 'submissions', 'sub_hw_1'), {
        id: 'sub_hw_1',
        studentId: STUDENT_1_UID,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1_UID,
        classId: 'class_b1_1',
        className: 'B1 Evening',
        levelId: 'B1',
        teacherIds: [TEACHER_1_UID],
        assessmentType: 'Homework',
        title: 'Unit 1 Writing Homework',
        contentText: 'My daily routine paragraph...',
        status: 'Submitted',
        maxScore: 20,
        submittedAt: NOW_ISO,
      })
    );
  });

  it('w) student checks a quizAttempts ID that does not exist without being refused', async () => {
    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    const snap = await assertSucceeds(getDoc(doc(s1, 'quizAttempts', 'missing_quiz_attempt_999')));
    expect(snap.exists()).toBe(false);
  });

  it('x) teacher opens Marking Queue, marks and returns work', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'submissions', 'sub_mark_1'), {
        id: 'sub_mark_1',
        studentId: STUDENT_1_UID,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1_UID,
        classId: 'class_b1_1',
        className: 'B1 Evening',
        levelId: 'B1',
        teacherIds: [TEACHER_1_UID],
        assessmentType: 'Homework',
        title: 'Unit 1 Homework',
        contentText: 'Student response text.',
        status: 'Submitted',
        maxScore: 20,
        submittedAt: NOW_ISO,
      });
    });

    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');
    const queueSnap = await assertSucceeds(
      getDocs(
        query(
          collection(t1, 'submissions'),
          where('teacherIds', 'array-contains', TEACHER_1_UID),
          where('status', '==', 'Submitted'),
          limit(26)
        )
      )
    );
    expect(queueSnap.size).toBe(1);

    await assertSucceeds(
      updateDoc(doc(t1, 'submissions', 'sub_mark_1'), {
        status: 'Graded',
        score: 18,
        scorePct: 90,
        approvedFeedback: 'Well written paragraph.',
        markedBy: TEACHER_1_UID,
        gradedAt: NOW_ISO,
      })
    );
  });

  it('y) student cannot read another student data or another level lessons', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'lessonItems', 'lesson_c1_1'), {
        id: 'lesson_c1_1',
        scope: 'level',
        levelId: 'C1',
        unitId: 'u_c1_1',
        title: 'C1 Advanced Unit 1',
        itemType: 'Slides',
        published: true,
        order: 1,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      });
      await setDoc(doc(db, 'submissions', 'sub_s2_1'), {
        id: 'sub_s2_1',
        studentId: STUDENT_2_UID,
        studentName: 'Student Two',
        classId: 'class_c1_1',
        className: 'C1 Class',
        levelId: 'C1',
        teacherIds: [TEACHER_1_UID],
        assessmentType: 'Homework',
        title: 'C1 Essay',
        contentText: 'Private C1 essay.',
        status: 'Submitted',
        maxScore: 20,
        submittedAt: NOW_ISO,
      });
      await setDoc(doc(db, 'quizAttempts', 'qa_s2_1'), {
        id: 'qa_s2_1',
        quizId: 'quiz_c1_1',
        quizTitle: 'C1 Practice',
        studentId: STUDENT_2_UID,
        studentName: 'Student Two',
        levelId: 'C1',
        teacherIds: [TEACHER_1_UID],
        answers: [],
        score: 8,
        maxScore: 10,
        scorePct: 80,
        timeTakenSeconds: 90,
        status: 'Graded',
        submittedAt: NOW_ISO,
      });
    });

    const s1 = ctxFor(STUDENT_1_UID, 'student1@example.com');
    await assertFails(getDoc(doc(s1, 'users', STUDENT_2_UID)));
    await assertFails(getDoc(doc(s1, 'submissions', 'sub_s2_1')));
    await assertFails(getDoc(doc(s1, 'quizAttempts', 'qa_s2_1')));
    await assertFails(getDoc(doc(s1, 'lessonItems', 'lesson_c1_1')));
    await assertFails(
      getDocs(
        query(
          collection(s1, 'lessonItems'),
          where('levelId', 'in', ['C1']),
          where('published', '==', true),
          limit(50)
        )
      )
    );
  });

  // ============================================================================
  // EXAM STUDIO REAL-ORDER RULES TESTS (CREATE EMPTY, EDIT DELTA, IMPORT 91Q)
  // ============================================================================

  it('z1) teacher creates empty Exam Studio template exam in real save order (draft -> chunk -> key)', async () => {
    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');
    const examId = 'exam_studio_empty_1';
    const chunkId = `${examId}_chunk_0`;

    // 1. Create empty exam as draft (planned itemCount/totalPoints satisfy >= 1 rules)
    await assertSucceeds(
      setDoc(doc(t1, 'exams', examId), {
        ...makeExamPayload([TEACHER_1_UID], TEACHER_1_UID),
        id: examId,
        title: 'B1 Unit 1 Progress Test',
        itemCount: 41,
        totalPoints: 50,
        partCount: 8,
        status: 'draft',
      })
    );
    // 2. Create empty content chunk 0
    await assertSucceeds(
      setDoc(doc(t1, 'examContent', chunkId), {
        ...makeChunkPayload([TEACHER_1_UID]),
        id: chunkId,
        examId,
        items: [],
      })
    );
    // 3. Create empty answer key
    await assertSucceeds(
      setDoc(doc(t1, 'examKeys', examId), {
        ...makeKeyPayload([TEACHER_1_UID]),
        id: examId,
        examId,
        answersByQuestionId: {},
        acceptedOverridesByQuestionId: {},
      })
    );
  });

  it('z2) teacher edits 1 question in Exam Studio (updates chunk, key, and marks exam ready)', async () => {
    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');
    const examId = 'exam_studio_edit_1';
    const chunkId = `${examId}_chunk_0`;

    await assertSucceeds(
      setDoc(doc(t1, 'exams', examId), {
        ...makeExamPayload([TEACHER_1_UID], TEACHER_1_UID),
        id: examId,
        status: 'draft',
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examContent', chunkId), {
        ...makeChunkPayload([TEACHER_1_UID]),
        id: chunkId,
        examId,
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examKeys', examId), {
        ...makeKeyPayload([TEACHER_1_UID]),
        id: examId,
        examId,
      })
    );

    // Edit question 1 in chunk 0 + update key + mark ready (preserving createdBy & teacherIds)
    await assertSucceeds(
      updateDoc(doc(t1, 'examContent', chunkId), {
        items: [
          {
            id: 'q1',
            partNumber: 1,
            partCode: 'G',
            orderIndex: 1,
            type: 'multiple_choice',
            prompt: 'Updated grammar question?',
            points: 1,
            options: [
              { id: 'opt_a', text: 'goes' },
              { id: 'opt_b', text: 'go' },
            ],
          },
        ],
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(t1, 'examKeys', examId), {
        answersByQuestionId: {
          q1: {
            questionId: 'q1',
            partNumber: 1,
            partCode: 'G',
            type: 'multiple_choice',
            points: 1,
            correctOptionId: 'opt_a',
            explanation: 'Third person singular.',
            difficulty: 'easy',
          },
        },
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(t1, 'exams', examId), {
        status: 'ready',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('z3) teacher imports 91-question exam across 2 chunks (50 + 41 items) with transcripts only in examKeys', async () => {
    const t1 = ctxFor(TEACHER_1_UID, 'teacher1@example.com');
    const examId = 'exam_studio_import_91';
    const chunk0Id = `${examId}_chunk_0`;
    const chunk1Id = `${examId}_chunk_1`;

    const itemsChunk0 = Array.from({ length: 50 }, (_, i) => ({
      id: `q_${i + 1}`,
      partNumber: 1,
      partCode: 'G',
      orderIndex: i + 1,
      type: 'multiple_choice',
      prompt: `Imported question ${i + 1}`,
      points: 1,
    }));
    const itemsChunk1 = Array.from({ length: 41 }, (_, i) => ({
      id: `q_${i + 51}`,
      partNumber: 2,
      partCode: 'V',
      orderIndex: i + 51,
      type: 'multiple_choice',
      prompt: `Imported question ${i + 51}`,
      points: 1,
    }));

    await assertSucceeds(
      setDoc(doc(t1, 'exams', examId), {
        ...makeExamPayload([TEACHER_1_UID], TEACHER_1_UID),
        id: examId,
        title: 'B1 Full 91Q Imported Exam',
        itemCount: 91,
        totalPoints: 100,
        partCount: 8,
        status: 'draft',
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examContent', chunk0Id), {
        ...makeChunkPayload([TEACHER_1_UID]),
        id: chunk0Id,
        examId,
        chunkIndex: 0,
        chunkCount: 2,
        items: itemsChunk0,
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examContent', chunk1Id), {
        ...makeChunkPayload([TEACHER_1_UID]),
        id: chunk1Id,
        examId,
        chunkIndex: 1,
        chunkCount: 2,
        items: itemsChunk1,
      })
    );
    await assertSucceeds(
      setDoc(doc(t1, 'examKeys', examId), {
        ...makeKeyPayload([TEACHER_1_UID]),
        id: examId,
        examId,
        acceptedOverridesByQuestionId: {
          __audio_aud1: { reason: 'Teacher-only listening transcript.' },
        },
      })
    );
  });

  it('z4) owner and teacher can list exams and examAssignments on empty and populated collections; student refused on exams', async () => {
    const owner = ctxFor(OWNER_UID, OWNER_EMAIL);
    const t1 = ctxFor(TEACHER_1_UID, 't1@test.local');
    const s1 = ctxFor(STUDENT_1_UID, 's1@test.local');

    // Empty collections (exact StaffExamsWorkspace home queries)
    await assertSucceeds(getDocs(query(collection(owner, 'exams'), limit(120))));
    await assertSucceeds(getDocs(query(collection(owner, 'examAssignments'), limit(120))));
    await assertSucceeds(
      getDocs(query(collection(t1, 'exams'), where('teacherIds', 'array-contains', TEACHER_1_UID), limit(120)))
    );
    await assertSucceeds(
      getDocs(
        query(collection(t1, 'examAssignments'), where('teacherIds', 'array-contains', TEACHER_1_UID), limit(120))
      )
    );
    await assertFails(getDocs(query(collection(s1, 'exams'), limit(120))));

    // Populated collections
    await assertSucceeds(setDoc(doc(owner, 'exams', EXAM_ID), makeExamPayload([TEACHER_1_UID], OWNER_UID)));
    await assertSucceeds(getDocs(query(collection(owner, 'exams'), limit(120))));
    await assertSucceeds(
      getDocs(query(collection(t1, 'exams'), where('teacherIds', 'array-contains', TEACHER_1_UID), limit(120)))
    );
  });
});


