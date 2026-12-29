import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Query,
} from 'firebase/firestore';

const PROJECT_OLD = 'demo-heinfinity-before';
const PROJECT_NEW = 'demo-heinfinity-after';

const NOW_ISO = '2026-12-29T00:00:00.000Z';
const NOW_DATE = '2026-12-29';

// 9 distinct user personas matching every role in the system
const USERS = [
  { key: 'unauthenticated', uid: null, email: null, role: null },
  { key: 'pending', uid: 'pending_uid_1', email: 'pending1@test.local', role: 'pending' },
  { key: 'student', uid: 'student_uid_1', email: 'student1@test.local', role: 'student' },
  { key: 'otherStudent', uid: 'student_uid_2', email: 'student2@test.local', role: 'student' },
  { key: 'guardian', uid: 'guardian_uid_1', email: 'guardian1@test.local', role: 'guardian' },
  { key: 'assignedTeacher', uid: 'teacher_uid_1', email: 'teacher1@test.local', role: 'teacher' },
  { key: 'otherTeacher', uid: 'teacher_uid_2', email: 'teacher2@test.local', role: 'teacher' },
  { key: 'admin', uid: 'admin_uid_1', email: 'admin1@test.local', role: 'admin' },
  { key: 'owner', uid: 'owner_uid_1', email: 'owner1@test.local', role: 'owner' },
] as const;

type UserPersona = (typeof USERS)[number];
type UserKey = UserPersona['key'];

const OWNER_UID = 'owner_uid_1';
const TEACHER_1 = 'teacher_uid_1';
const STUDENT_1 = 'student_uid_1';
const STUDENT_2 = 'student_uid_2';
const GUARDIAN_1 = 'guardian_uid_1';

const CLASS_ID = 'cls_cmp_1';
const SESSION_ID = 'ses_cmp_1';
const JOIN_CODE = 'CMPJOIN1';
const INV_ID = 'inv_cmp_1';
const EXAM_ID = 'exam_cmp_1';
const EXAM_ID_2 = 'exam_cmp_2';
const ASG_ID = 'asg_cmp_1';
const ASG_ID_2 = 'asg_cmp_2';
const ATT_SUBMITTED_ID = `${EXAM_ID}_${STUDENT_1}_1`;
const ATT_ACTIVE_ID = `${EXAM_ID}_${STUDENT_1}_2`;
const ATT_FOR_CHILD_CREATE_ID = `${EXAM_ID_2}_${STUDENT_1}_1`;
const ASSET_ID = 'asset_cmp_1';

// Documented Step-1 removed unused collections (NEW strictly denies what OLD allowed)
const STEP1_REMOVED_COLLECTIONS = new Set([
  'sessionProgress',
  'lessonProgress',
  'completedLessons',
]);

// Documented Step-4 Owner/Admin-only collections (type/length checks simplified; ID, hasOnly, role preserved)
const STEP4_ADMIN_ONLY_COLLECTIONS = new Set([
  'roles',
  'levels',
  'courses',
  'settings',
  'rubrics',
  'pricePlans',
  'coupons',
  'refunds',
  'credits',
  'expenses',
  'payroll',
  'templates',
  'websiteCourses',
]);

function parseEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  const [host, portStr] = raw.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) || 8080 };
}

function getDb(env: RulesTestEnvironment, user: UserPersona): Firestore {
  if (!user.uid || !user.email) {
    return env.unauthenticatedContext().firestore() as unknown as Firestore;
  }
  return env
    .authenticatedContext(user.uid, { email: user.email, email_verified: true })
    .firestore() as unknown as Firestore;
}

async function tryOp(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch {
    return false;
  }
}

interface CollectionTestSpec {
  /** Logical collection path (e.g. 'users' or 'uploadedAssets/asset_cmp_1/chunks') */
  path: string;
  /** Rule match key name for coverage audit (e.g. 'users' or 'uploadedAssets/chunks') */
  ruleName: string;
  /** Existing seeded doc ID used for get / update / delete */
  existingId: string;
  /** Seeded document data (for initial seed and restore after update/delete) */
  seedDoc: Record<string, unknown>;
  /** Build a doc ID for create tests (must be valid for the collection's ID rule) */
  createId: (user: UserPersona, variant: 'valid' | 'extra' | 'protected') => string;
  /** Build a valid create payload for this actor */
  createValid: (user: UserPersona, docId: string) => Record<string, unknown>;
  /** Build a protected-field tamper payload for create */
  createProtected: (user: UserPersona, docId: string) => Record<string, unknown>;
  /** Patch for update:valid (applied with updateDoc) */
  updateValid: (user: UserPersona) => Record<string, unknown>;
  /** Patch for update:protected (changes a protected/immutable field) */
  updateProtected: (user: UserPersona) => Record<string, unknown>;
  /** Optional custom list query per user so scoped collections test real allow paths too */
  listQuery?: (db: Firestore, user: UserPersona) => Query;
  /** If true, remove existing doc matching createId before create (for uid-keyed collections) */
  clearCreateTargetBeforeCreate?: boolean;
}

const nowMs = Date.now();
const TS_PAST_5M = Timestamp.fromMillis(nowMs - 5 * 60 * 1000);
const TS_PAST_30M = Timestamp.fromMillis(nowMs - 30 * 60 * 1000);
const TS_FUTURE_60M = Timestamp.fromMillis(nowMs + 60 * 60 * 1000);
const TS_NOW = Timestamp.fromMillis(nowMs);

function makeUser(
  uid: string,
  email: string,
  role: 'owner' | 'admin' | 'teacher' | 'student' | 'guardian' | 'pending',
  status: 'Active' | 'Pending' = 'Active',
  extra: Record<string, unknown> = {}
) {
  return {
    uid,
    email,
    displayName: `${role} ${uid}`,
    role,
    status,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...extra,
  };
}

function makeExamDoc(id: string, createdBy: string, teacherIds: string[], forSeed = false) {
  return {
    id,
    title: 'B1 Sample Comparison Exam',
    examType: 'unit_progress',
    levelId: 'L3',
    teacherIds,
    blueprint: [{ partNumber: 1, code: 'R', title: 'Reading', itemCount: 2, points: 10 }],
    totalPoints: 100,
    durationMinutes: 60,
    passMarkPct: 60,
    difficultyMix: { easy: 30, medium: 50, hard: 20 },
    itemCount: 10,
    partCount: 2,
    status: 'published',
    isSample: false,
    lockedAfterAttempt: false,
    createdBy,
    createdAt: forSeed ? TS_PAST_30M : serverTimestamp(),
    updatedAt: forSeed ? TS_PAST_30M : serverTimestamp(),
  };
}

function makeExamAssignDoc(
  id: string,
  examId: string,
  createdBy: string,
  teacherIds: string[],
  forSeed = false
) {
  return {
    id,
    examId,
    levelId: 'L3',
    title: 'B1 Midterm Window',
    examType: 'unit_progress',
    teacherIds,
    studentIds: [STUDENT_1],
    opensAt: TS_PAST_30M,
    closesAt: TS_FUTURE_60M,
    durationMinutes: 60,
    attemptsAllowed: 2,
    extraMinutesByStudent: {},
    extraAttemptsByStudent: {},
    cameraExceptionsByStudent: {},
    contentChunkIds: [`${examId}_chunk_0`],
    proctorLevel: 'standard',
    cameraMode: 'optional',
    maxPhotosPerAttempt: 5,
    passMarkPct: 60,
    totalPoints: 100,
    partCount: 2,
    itemCount: 10,
    showAnswersAfterReturn: true,
    status: 'open',
    createdBy,
    createdAt: forSeed ? TS_PAST_30M : serverTimestamp(),
    updatedAt: forSeed ? TS_PAST_30M : serverTimestamp(),
  };
}

function makeExamAttemptDoc(
  id: string,
  examId: string,
  assignmentId: string,
  studentId: string,
  attemptNo: number,
  status: 'in_progress' | 'submitted',
  forSeed = false
) {
  return {
    id,
    examId,
    assignmentId,
    levelId: 'L3',
    studentId,
    studentName: 'Student One',
    teacherIds: [TEACHER_1],
    attemptNo,
    status,
    startedAt: forSeed ? TS_PAST_5M : serverTimestamp(),
    allowedMinutes: 60,
    submittedAt: status === 'submitted' ? TS_NOW : null,
    submittedOfflineLate: false,
    receiptCode: status === 'submitted' ? 'RCPT1234' : '',
    assignedEssayTopicIndex: 0,
    optionOrderSeed: 'seed_abc123',
    activeDeviceId: 'dev_1',
    answers: {},
    flaggedIds: [],
    listeningPlays: {},
    essayWritingLog: [],
    proctorLevel: 'standard',
    cameraMode: 'optional',
    maxPhotosPerAttempt: 5,
    proctorConsentAt: null,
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
    updatedAt: forSeed ? TS_PAST_5M : serverTimestamp(),
  };
}

function makeExamResultDoc(attemptId: string, examId: string, assignmentId: string, forSeed = false) {
  return {
    id: attemptId,
    attemptId,
    examId,
    assignmentId,
    levelId: 'L3',
    studentId: STUDENT_1,
    studentName: 'Student One',
    teacherIds: [TEACHER_1],
    examTitle: 'B1 Sample Comparison Exam',
    examType: 'unit_progress',
    attemptNo: 1,
    passMarkPct: 60,
    submittedOfflineLate: false,
    createdAt: forSeed ? TS_PAST_5M : serverTimestamp(),
    autoScore: 70,
    autoMaxScore: 80,
    essayScore: 15,
    essayMaxScore: 20,
    essayRubric: {},
    essayFeedback: 'Good work',
    totalScore: 85,
    maxScore: 100,
    scorePct: 85,
    passed: true,
    partScores: [],
    unitScores: [],
    weakPoints: [],
    questionOutcomes: [],
    fillBlankOverrides: {},
    finalDecision: 'accepted',
    finalDecisionReason: 'Verified',
    markingStatus: 'returned',
    returnedToStudent: true,
    returnedAt: TS_NOW,
    markedBy: TEACHER_1,
    markedByName: 'Teacher One',
    showAnswersAfterReturn: true,
    updatedAt: forSeed ? TS_PAST_5M : serverTimestamp(),
  };
}

function makeExamReportDoc(attemptId: string, examId: string, assignmentId: string, forSeed = false) {
  return {
    id: attemptId,
    attemptId,
    examId,
    assignmentId,
    studentId: STUDENT_1,
    teacherIds: [TEACHER_1],
    createdAt: forSeed ? TS_PAST_5M : serverTimestamp(),
    flagLevel: 'clear',
    reasons: [],
    speakingCheckQuestions: [],
    speakingCheckNotes: '',
    privateTeacherNotes: '',
    similarityMatches: [],
    decision: 'accepted',
    decisionReason: 'Clear',
    decidedBy: TEACHER_1,
    decidedAt: TS_NOW,
    updatedAt: forSeed ? TS_PAST_5M : serverTimestamp(),
  };
}

function makeStudentScopedListQuery(path: string, db: Firestore, user: UserPersona): Query {
  const col = collection(db, path);
  if (user.key === 'student' || user.key === 'otherStudent') {
    return query(col, where('studentId', '==', user.uid), limit(5));
  }
  if (user.key === 'guardian') {
    return query(col, where('guardianUid', '==', user.uid), limit(5));
  }
  return query(col, limit(5));
}

function makeClassScopedListQuery(path: string, db: Firestore, user: UserPersona): Query {
  const col = collection(db, path);
  if (user.key === 'student' || user.key === 'otherStudent') {
    return query(col, where('studentId', '==', user.uid), limit(5));
  }
  if (user.key === 'guardian') {
    return query(col, where('guardianUid', '==', user.uid), limit(5));
  }
  if (user.key === 'assignedTeacher' || user.key === 'otherTeacher') {
    return query(col, where('teacherIds', 'array-contains', user.uid), limit(5));
  }
  return query(col, limit(5));
}

function makeTeacherScopedListQuery(path: string, db: Firestore, user: UserPersona): Query {
  const col = collection(db, path);
  if (user.key === 'assignedTeacher' || user.key === 'otherTeacher') {
    return query(col, where('teacherIds', 'array-contains', user.uid), limit(5));
  }
  return query(col, limit(5));
}

function makePublishedListQuery(path: string, db: Firestore, user: UserPersona, field = 'published', val: unknown = true): Query {
  const col = collection(db, path);
  if (user.key !== 'owner' && user.key !== 'admin') {
    return query(col, where(field, '==', val), limit(5));
  }
  return query(col, limit(5));
}

function buildCollectionSpecs(): CollectionTestSpec[] {
  const baseClassDoc = {
    id: CLASS_ID,
    name: 'B1 Evening Cohort',
    levelId: 'L3',
    courseId: 'crs_cmp_1',
    teacherIds: [TEACHER_1],
    studentIds: [STUDENT_1],
    guardianIds: [GUARDIAN_1],
    type: 'group',
    capacity: 20,
    enrolledCount: 1,
    waitlistEnabled: true,
    scheduleDays: ['Mon', 'Wed'],
    scheduleTimeMmt: '19:00',
    durationMinutes: 90,
    startDate: '2026-12-01',
    endDate: '2027-03-01',
    joinCode: JOIN_CODE,
    joinCodeActive: true,
    priceMmk: 100000,
    status: 'Active',
    published: true,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };

  const baseSessionDoc = {
    id: SESSION_ID,
    classId: CLASS_ID,
    className: 'B1 Evening Cohort',
    levelId: 'L3',
    teacherIds: [TEACHER_1],
    studentIds: [STUDENT_1],
    guardianIds: [GUARDIAN_1],
    date: NOW_DATE,
    startTimeMmt: '19:00',
    endTimeMmt: '20:30',
    startAtUtc: TS_NOW,
    endAtUtc: TS_FUTURE_60M,
    durationHours: 1.5,
    topic: 'Unit 1 Grammar',
    status: 'Scheduled',
    updatedAt: NOW_ISO,
  };

  const baseJoinCodeDoc = {
    code: JOIN_CODE,
    classId: CLASS_ID,
    className: 'B1 Evening Cohort',
    levelId: 'L3',
    courseId: 'crs_cmp_1',
    teacherIds: [TEACHER_1],
    active: true,
    usedCount: 1,
    maxUses: 50,
    createdAt: NOW_ISO,
  };

  const baseInvoiceDoc = {
    id: INV_ID,
    invoiceNumber: 'INV-2026-001',
    studentId: STUDENT_1,
    studentName: 'Student One',
    guardianUid: GUARDIAN_1,
    classId: CLASS_ID,
    items: [{ label: 'Tuition', amountMmk: 100000 }],
    subtotalMmk: 100000,
    discountMmk: 0,
    totalMmk: 100000,
    paidAmountMmk: 0,
    dueDate: '2027-01-15',
    status: 'Unpaid',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };

  const baseQuestionBankDoc = (id: string, status: 'Approved' | 'Draft') => ({
    id,
    type: 'multiple_choice',
    prompt: 'Choose the right verb.',
    points: 2,
    levelId: 'L3',
    unitNumber: 1,
    skill: 'Grammar',
    status,
    authorName: 'Teacher One',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  });

  const stdCreateId = (prefix: string) => (u: UserPersona, v: string) => `${prefix}_${u.key}_${v}`;

  return [
    // 1. users
    {
      path: 'users',
      ruleName: 'users',
      existingId: STUDENT_1,
      seedDoc: makeUser(STUDENT_1, 'student1@test.local', 'student', 'Active', {
        guardianUid: GUARDIAN_1,
        activeLevelIds: ['L3'],
        levelHistory: ['L3'],
      }),
      createId: stdCreateId('usr_cr'),
      createValid: (_u, id) => makeUser(id, `${id}@test.local`, 'pending', 'Pending'),
      createProtected: (_u, id) => makeUser(id, `${id}@test.local`, 'owner', 'Active'),
      updateValid: (u) =>
        u.key === 'assignedTeacher' || u.key === 'otherTeacher'
          ? { parentProctorAgreed: true, updatedAt: NOW_ISO }
          : { displayName: 'Updated Name', updatedAt: NOW_ISO },
      updateProtected: () => ({ role: 'owner', updatedAt: NOW_ISO }),
      listQuery: (db, u) => {
        const col = collection(db, 'users');
        if (u.key === 'student' || u.key === 'otherStudent' || u.key === 'pending') {
          return query(col, where('uid', '==', u.uid), limit(5));
        }
        if (u.key === 'guardian') {
          return query(col, where('guardianUid', '==', u.uid), limit(5));
        }
        return query(col, limit(5));
      },
    },
    // 2. roles (Step 4)
    {
      path: 'roles',
      ruleName: 'roles',
      existingId: 'invitee@test.local',
      seedDoc: { email: 'invitee@test.local', role: 'teacher', invitedBy: OWNER_UID, active: true, createdAt: NOW_ISO },
      createId: (u, v) => `cmp_${u.key}_${v}@test.local`,
      createValid: (_u, id) => ({ email: id, role: 'teacher', invitedBy: OWNER_UID, active: true, createdAt: NOW_ISO }),
      createProtected: (_u, id) => ({ email: id, role: 'owner', invitedBy: OWNER_UID, active: true, createdAt: NOW_ISO }),
      updateValid: () => ({ active: false }),
      updateProtected: () => ({ role: 'owner' }),
    },
    // 3. levels (Step 4)
    {
      path: 'levels',
      ruleName: 'levels',
      existingId: 'L3',
      seedDoc: { id: 'L3', code: 'B1', name: 'Intermediate', order: 3, unitCount: 12, published: true },
      createId: stdCreateId('lvl_cr'),
      createValid: (_u, id) => ({ id, code: 'B2', name: 'Upper', order: 4, unitCount: 12, published: true }),
      createProtected: () => ({ id: 'bad id with space!', code: 'B2', name: 'Upper', order: 4, unitCount: 12, published: true }),
      updateValid: () => ({ name: 'Intermediate Updated' }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => makePublishedListQuery('levels', db, u),
    },
    // 4. courses (Step 4)
    {
      path: 'courses',
      ruleName: 'courses',
      existingId: 'crs_cmp_1',
      seedDoc: { id: 'crs_cmp_1', levelId: 'L3', title: 'B1 Core', courseType: 'Group', durationWeeks: 12, priceMmk: 100000, published: true },
      createId: stdCreateId('crs_cr'),
      createValid: (_u, id) => ({ id, levelId: 'L3', title: 'B1 New', courseType: 'Group', durationWeeks: 12, priceMmk: 100000, published: true }),
      createProtected: () => ({ id: 'bad id!', levelId: 'L3', title: 'B1 New', courseType: 'Group', durationWeeks: 12, priceMmk: 100000, published: true }),
      updateValid: () => ({ title: 'B1 Core Updated' }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => makePublishedListQuery('courses', db, u),
    },
    // 5. classes
    {
      path: 'classes',
      ruleName: 'classes',
      existingId: CLASS_ID,
      seedDoc: baseClassDoc,
      createId: stdCreateId('cls_cr'),
      createValid: (_u, id) => ({ ...baseClassDoc, id }),
      createProtected: (_u, id) => ({ ...baseClassDoc, id, capacity: 9999 }),
      updateValid: () => ({ lessonNotes: 'Updated notes', updatedAt: NOW_ISO }),
      updateProtected: () => ({ teacherIds: ['hacker_uid'], updatedAt: NOW_ISO }),
      listQuery: (db, u) => {
        const col = collection(db, 'classes');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'guardian') return query(col, where('guardianIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 6. joinCodes
    {
      path: 'joinCodes',
      ruleName: 'joinCodes',
      existingId: JOIN_CODE,
      seedDoc: baseJoinCodeDoc,
      createId: (u, v) => `JC${USERS.findIndex((x) => x.key === u.key)}${v.slice(0, 3).toUpperCase()}1`,
      createValid: (_u, id) => ({ ...baseJoinCodeDoc, code: id }),
      createProtected: (_u, id) => ({ ...baseJoinCodeDoc, code: id, maxUses: 99999 }),
      updateValid: () => ({ usedCount: 2 }),
      updateProtected: () => ({ classId: 'cls_other' }),
      listQuery: (db, u) => makeTeacherScopedListQuery('joinCodes', db, u),
    },
    // 7. enrollments
    {
      path: 'enrollments',
      ruleName: 'enrollments',
      existingId: 'enr_cmp_1',
      seedDoc: {
        id: 'enr_cmp_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        startDate: '2026-12-01',
        pricePlan: 'Monthly',
        status: 'Active',
        joinCodeUsed: JOIN_CODE,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('enr_cr'),
      createValid: (u, id) => ({
        id,
        studentId: u.key === 'student' || u.key === 'otherStudent' ? u.uid : STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        startDate: '2026-12-01',
        pricePlan: 'Monthly',
        status: 'Active',
        joinCodeUsed: JOIN_CODE,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        studentId: STUDENT_2,
        studentName: 'Spoof',
        classId: CLASS_ID,
        className: 'B1',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        startDate: '2026-12-01',
        pricePlan: 'Monthly',
        status: 'Dropped',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ notes: 'Updated', updatedAt: NOW_ISO }),
      updateProtected: () => ({ status: 'Dropped', studentId: STUDENT_2, updatedAt: NOW_ISO }),
      listQuery: (db, u) => makeClassScopedListQuery('enrollments', db, u),
    },
    // 8. waitlist
    {
      path: 'waitlist',
      ruleName: 'waitlist',
      existingId: 'wl_cmp_1',
      seedDoc: {
        id: 'wl_cmp_1',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        studentId: STUDENT_1,
        studentName: 'Student One',
        position: 1,
        status: 'Waiting',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('wl_cr'),
      createValid: (u, id) => ({
        id,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        position: 2,
        status: 'Waiting',
        createdAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        position: 2,
        status: 'Accepted',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ status: 'Offered' }),
      updateProtected: () => ({ position: 0 }),
      listQuery: (db, u) => makeStudentScopedListQuery('waitlist', db, u),
    },
    // 9. units
    {
      path: 'units',
      ruleName: 'units',
      existingId: 'unit_cmp_1',
      seedDoc: { id: 'unit_cmp_1', levelId: 'L3', unitNumber: 1, title: 'Unit 1', published: true },
      createId: stdCreateId('unit_cr'),
      createValid: (_u, id) => ({ id, levelId: 'L3', unitNumber: 2, title: 'Unit 2', published: true }),
      createProtected: (_u, id) => ({ id, levelId: 'L3', unitNumber: 999, title: 'Unit 2', published: true }),
      updateValid: () => ({ title: 'Unit 1 Revised' }),
      updateProtected: () => ({ unitNumber: 999 }),
      listQuery: (db, u) => {
        const col = collection(db, 'units');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('published', '==', true), where('levelId', '==', 'L3'), limit(5));
        return query(col, limit(5));
      },
    },
    // 10. lessonItems
    {
      path: 'lessonItems',
      ruleName: 'lessonItems',
      existingId: 'li_cmp_1',
      seedDoc: {
        id: 'li_cmp_1',
        levelId: 'L3',
        unitNumber: 1,
        classId: CLASS_ID,
        scope: 'class',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        title: 'Lesson 1A Slides',
        type: 'Slides',
        url: 'https://example.com/slides',
        order: 1,
        published: true,
      },
      createId: stdCreateId('li_cr'),
      createValid: (_u, id) => ({
        id,
        levelId: 'L3',
        unitNumber: 1,
        scope: 'level',
        teacherIds: [TEACHER_1],
        title: 'Lesson 1B',
        type: 'Slides',
        url: 'https://example.com/1b',
        order: 2,
        published: true,
      }),
      createProtected: (_u, id) => ({
        id,
        levelId: 'L3',
        unitNumber: 1,
        scope: 'invalid_scope',
        title: 'Bad',
        type: 'Slides',
        url: 'https://example.com/1b',
        order: 2,
        published: true,
      }),
      updateValid: (u) =>
        u.key === 'otherStudent'
          ? { studentIds: [STUDENT_1, STUDENT_2] }
          : { title: 'Lesson 1A Updated' },
      updateProtected: () => ({ scope: 'level', title: 'Hijack' }),
      listQuery: (db, u) => {
        const col = collection(db, 'lessonItems');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('published', '==', true), where('studentIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 11. unitProgress
    {
      path: 'unitProgress',
      ruleName: 'unitProgress',
      existingId: 'up_cmp_1',
      seedDoc: {
        id: 'up_cmp_1',
        studentId: STUDENT_1,
        guardianUid: GUARDIAN_1,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        unit: 1,
        unitTitle: 'Unit 1',
        done: 3,
        correct: 3,
        total: 5,
        completionPct: 60,
        scorePct: 100,
        bestScorePct: 100,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('up_cr'),
      createValid: (u, id) => ({
        id,
        studentId: STUDENT_1,
        levelId: 'L3',
        teacherIds: u.key === 'otherTeacher' ? [TEACHER_1] : [u.uid || TEACHER_1],
        unit: 2,
        unitTitle: 'Unit 2',
        done: 1,
        correct: 1,
        total: 5,
        completionPct: 20,
        scorePct: 100,
        bestScorePct: 100,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        unit: 2,
        unitTitle: 'Unit 2',
        done: 1,
        correct: 1,
        total: 5,
        completionPct: 999,
        scorePct: 100,
        bestScorePct: 100,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ done: 4, updatedAt: NOW_ISO }),
      updateProtected: () => ({ teacherIds: ['someone_else'], updatedAt: NOW_ISO }),
      listQuery: (db, u) => makeClassScopedListQuery('unitProgress', db, u),
    },
    // 12. sessionProgress (Step 1 removed unused collection)
    {
      path: 'sessionProgress',
      ruleName: 'sessionProgress',
      existingId: 'sp_cmp_1',
      seedDoc: { id: 'sp_cmp_1', studentId: STUDENT_1, studentIds: [STUDENT_1], teacherIds: [TEACHER_1] },
      createId: stdCreateId('sp_cr'),
      createValid: (_u, id) => ({ id, studentId: STUDENT_1, teacherIds: [TEACHER_1] }),
      createProtected: (_u, id) => ({ id, studentId: STUDENT_1, teacherIds: ['other'] }),
      updateValid: () => ({ done: true }),
      updateProtected: () => ({ teacherIds: ['other'] }),
      listQuery: (db, u) => makeClassScopedListQuery('sessionProgress', db, u),
    },
    // 13. lessonProgress (Step 1 removed unused collection)
    {
      path: 'lessonProgress',
      ruleName: 'lessonProgress',
      existingId: 'lp_cmp_1',
      seedDoc: { id: 'lp_cmp_1', studentId: STUDENT_1, studentIds: [STUDENT_1], teacherIds: [TEACHER_1] },
      createId: stdCreateId('lp_cr'),
      createValid: (_u, id) => ({ id, studentId: STUDENT_1, teacherIds: [TEACHER_1] }),
      createProtected: (_u, id) => ({ id, studentId: STUDENT_1, teacherIds: ['other'] }),
      updateValid: () => ({ done: true }),
      updateProtected: () => ({ teacherIds: ['other'] }),
      listQuery: (db, u) => makeClassScopedListQuery('lessonProgress', db, u),
    },
    // 14. completedLessons (Step 1 removed unused collection)
    {
      path: 'completedLessons',
      ruleName: 'completedLessons',
      existingId: 'cl_cmp_1',
      seedDoc: { id: 'cl_cmp_1', studentId: STUDENT_1, teacherIds: [TEACHER_1] },
      createId: stdCreateId('cl_cr'),
      createValid: (_u, id) => ({ id, studentId: STUDENT_1, teacherIds: [TEACHER_1] }),
      createProtected: (_u, id) => ({ id, studentId: STUDENT_1, teacherIds: ['other'] }),
      updateValid: () => ({ done: true }),
      updateProtected: () => ({ teacherIds: ['other'] }),
      listQuery: (db, u) => makeClassScopedListQuery('completedLessons', db, u),
    },
    // 15. sessions
    {
      path: 'sessions',
      ruleName: 'sessions',
      existingId: SESSION_ID,
      seedDoc: baseSessionDoc,
      createId: stdCreateId('ses_cr'),
      createValid: (_u, id) => ({ ...baseSessionDoc, id }),
      createProtected: (_u, id) => ({ ...baseSessionDoc, id, durationHours: 99 }),
      updateValid: (u) =>
        u.key === 'otherStudent'
          ? { studentIds: [STUDENT_1, STUDENT_2] }
          : { topic: 'Unit 1 Grammar Updated', updatedAt: NOW_ISO },
      updateProtected: () => ({ classId: 'cls_other', status: 'Completed' }),
      listQuery: (db, u) => {
        const col = collection(db, 'sessions');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'guardian') return query(col, where('guardianIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 16. attendance
    {
      path: 'attendance',
      ruleName: 'attendance',
      existingId: 'att_cmp_1',
      seedDoc: {
        id: 'att_cmp_1',
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        teacherIds: [TEACHER_1],
        sessionDate: NOW_DATE,
        status: 'Present',
        source: 'auto-join',
        confirmedByTeacher: false,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('att_cr'),
      createValid: (_u, id) => ({
        id,
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        studentId: STUDENT_1,
        studentName: 'Student One',
        teacherIds: [TEACHER_1],
        sessionDate: NOW_DATE,
        status: 'Present',
        source: 'auto-join',
        confirmedByTeacher: false,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        studentId: STUDENT_1,
        studentName: 'Student One',
        teacherIds: [TEACHER_1],
        sessionDate: NOW_DATE,
        status: 'Present',
        source: 'teacher-manual',
        confirmedByTeacher: true,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ status: 'Late', confirmedByTeacher: true, updatedAt: NOW_ISO }),
      updateProtected: () => ({ studentId: STUDENT_2, updatedAt: NOW_ISO }),
      listQuery: (db, u) => makeClassScopedListQuery('attendance', db, u),
    },
    // 17. settings (Step 4)
    {
      path: 'settings',
      ruleName: 'settings',
      existingId: 'public',
      seedDoc: { schoolName: 'Heinfinity English', tagline: 'Calm learning', updatedAt: NOW_ISO },
      createId: stdCreateId('set_cr'),
      createValid: () => ({ schoolName: 'Test Setting', updatedAt: NOW_ISO }),
      createProtected: () => ({ schoolName: 'Bad', adminPinHash: 'leaked_hash' }),
      updateValid: () => ({ tagline: 'Updated tagline', updatedAt: NOW_ISO }),
      updateProtected: () => ({ adminPinHash: 'leaked_hash' }),
    },
    // 18. auditLog
    {
      path: 'auditLog',
      ruleName: 'auditLog',
      existingId: 'aud_cmp_1',
      seedDoc: {
        id: 'aud_cmp_1',
        actorUid: OWNER_UID,
        actorEmail: 'owner1@test.local',
        actorRole: 'owner',
        action: 'create',
        entityType: 'course',
        entityId: 'crs_cmp_1',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('aud_cr'),
      createValid: (u, id) => ({
        id,
        actorUid: u.uid || OWNER_UID,
        actorEmail: u.email || 'a@b.c',
        actorRole: u.role || 'student',
        action: 'view',
        entityType: 'course',
        entityId: 'crs_cmp_1',
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        actorUid: OWNER_UID,
        actorEmail: 'owner1@test.local',
        actorRole: 'owner',
        action: 'spoof',
        entityType: 'course',
        entityId: 'crs_cmp_1',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ action: 'edit' }),
      updateProtected: () => ({ actorUid: 'hacker' }),
    },
    // 19. deletionRequests
    {
      path: 'deletionRequests',
      ruleName: 'deletionRequests',
      existingId: 'del_cmp_1',
      seedDoc: {
        id: 'del_cmp_1',
        studentId: STUDENT_1,
        studentEmail: 'student1@test.local',
        status: 'Pending',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('del_cr'),
      createValid: (u, id) => ({
        id,
        studentId: u.uid || STUDENT_1,
        studentEmail: u.email || 'student1@test.local',
        status: 'Pending',
        createdAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        studentId: u.uid || STUDENT_1,
        studentEmail: u.email || 'student1@test.local',
        status: 'Processed',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ status: 'Processed' }),
      updateProtected: () => ({ studentId: STUDENT_2, status: 'Processed' }),
      listQuery: (db, u) => makeStudentScopedListQuery('deletionRequests', db, u),
    },
    // 20. quizzes
    {
      path: 'quizzes',
      ruleName: 'quizzes',
      existingId: 'qz_cmp_1',
      seedDoc: {
        id: 'qz_cmp_1',
        levelId: 'L3',
        unitNumber: 1,
        title: 'Unit 1 Quiz',
        questions: [{ id: 'q1', prompt: 'Hi' }],
        published: true,
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('qz_cr'),
      createValid: (_u, id) => ({
        id,
        levelId: 'L3',
        unitNumber: 1,
        title: 'Unit 2 Quiz',
        questions: [{ id: 'q1', prompt: 'Hi' }],
        published: true,
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        levelId: 'L3',
        unitNumber: 1,
        title: 'Empty Quiz',
        questions: [],
        published: true,
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'Unit 1 Quiz Updated' }),
      updateProtected: () => ({ questions: [] }),
      listQuery: (db, u) => {
        const col = collection(db, 'quizzes');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('published', '==', true), where('levelId', '==', 'L3'), limit(5));
        return query(col, limit(5));
      },
    },
    // 21. quizAttempts
    {
      path: 'quizAttempts',
      ruleName: 'quizAttempts',
      existingId: 'qa_cmp_1',
      seedDoc: {
        id: 'qa_cmp_1',
        quizId: 'qz_cmp_1',
        quizTitle: 'Unit 1 Quiz',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        answers: ['A'],
        score: 8,
        maxScore: 10,
        scorePct: 80,
        timeTakenSeconds: 120,
        submittedAt: NOW_ISO,
      },
      createId: stdCreateId('qa_cr'),
      createValid: (u, id) => ({
        id,
        quizId: 'qz_cmp_1',
        quizTitle: 'Unit 1 Quiz',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        answers: ['A'],
        score: 8,
        maxScore: 10,
        scorePct: 80,
        timeTakenSeconds: 120,
        submittedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        quizId: 'qz_cmp_1',
        quizTitle: 'Unit 1 Quiz',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        levelId: 'L3',
        answers: ['A'],
        score: 10,
        maxScore: 10,
        scorePct: 100,
        timeTakenSeconds: 10,
        overriddenBy: 'student_fake',
        submittedAt: NOW_ISO,
      }),
      updateValid: () => ({ score: 9, scorePct: 90 }),
      updateProtected: () => ({ studentId: STUDENT_2 }),
      listQuery: (db, u) => makeClassScopedListQuery('quizAttempts', db, u),
    },
    // 22. submissions
    {
      path: 'submissions',
      ruleName: 'submissions',
      existingId: 'sub_cmp_1',
      seedDoc: {
        id: 'sub_cmp_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        assessmentType: 'Writing',
        title: 'Essay 1',
        status: 'Submitted',
        maxScore: 20,
        submittedAt: NOW_ISO,
      },
      createId: stdCreateId('sub_cr'),
      createValid: (u, id) => ({
        id,
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        assessmentType: 'Writing',
        title: 'Essay 2',
        status: 'Submitted',
        maxScore: 20,
        submittedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        assessmentType: 'Writing',
        title: 'Essay 2',
        status: 'Graded',
        score: 20,
        maxScore: 20,
        submittedAt: NOW_ISO,
      }),
      updateValid: (u) =>
        u.key === 'student'
          ? { contentText: 'Revised essay text' }
          : { status: 'Graded', score: 18, scorePct: 90 },
      updateProtected: () => ({ studentId: STUDENT_2, classId: 'cls_other' }),
      listQuery: (db, u) => makeClassScopedListQuery('submissions', db, u),
    },
    // 23. grades
    {
      path: 'grades',
      ruleName: 'grades',
      existingId: 'grd_cmp_1',
      seedDoc: {
        id: 'grd_cmp_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        classId: CLASS_ID,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        category: 'continuous',
        assessmentType: 'Auto Quiz',
        title: 'Unit 1 Quiz',
        score: 18,
        maxScore: 20,
        scorePct: 90,
        recordedAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('grd_cr'),
      createValid: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        category: 'continuous',
        assessmentType: 'Auto Quiz',
        title: 'Unit 2 Quiz',
        score: 18,
        maxScore: 20,
        scorePct: 90,
        recordedAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        category: 'continuous',
        assessmentType: 'Auto Quiz',
        title: 'Bad Score',
        score: 18,
        maxScore: 20,
        scorePct: 200,
        recordedAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ score: 19, scorePct: 95, updatedAt: NOW_ISO }),
      updateProtected: () => ({ studentId: STUDENT_2, updatedAt: NOW_ISO }),
      listQuery: (db, u) => makeClassScopedListQuery('grades', db, u),
    },
    // 24. rubrics (Step 4)
    {
      path: 'rubrics',
      ruleName: 'rubrics',
      existingId: 'rub_cmp_1',
      seedDoc: {
        id: 'rub_cmp_1',
        levelId: 'L3',
        speakingCriteria: ['Fluency'],
        writingCriteria: ['Task'],
        weights: { continuous: 40 },
        passMarkPct: 60,
        minAttendancePct: 75,
        canDoStatements: ['Can introduce self'],
      },
      createId: stdCreateId('rub_cr'),
      createValid: (_u, id) => ({
        id,
        levelId: 'L3',
        speakingCriteria: ['Fluency'],
        writingCriteria: ['Task'],
        weights: { continuous: 40 },
        passMarkPct: 60,
        minAttendancePct: 75,
        canDoStatements: ['Can introduce self'],
      }),
      createProtected: () => ({
        id: 'bad id!',
        levelId: 'L3',
        speakingCriteria: ['Fluency'],
        writingCriteria: ['Task'],
        weights: {},
        passMarkPct: 60,
        minAttendancePct: 75,
        canDoStatements: [],
      }),
      updateValid: () => ({ passMarkPct: 65 }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => {
        const col = collection(db, 'rubrics');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('passMarkPct', '>=', 0), limit(5));
        return query(col, limit(5));
      },
    },
    // 25. reportCards
    {
      path: 'reportCards',
      ruleName: 'reportCards',
      existingId: 'rc_cmp_1',
      seedDoc: {
        id: 'rc_cmp_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        termLabel: 'Term 1',
        attendancePct: 90,
        weightedTotalPct: 85,
        passed: true,
        issuedAt: NOW_ISO,
      },
      createId: stdCreateId('rc_cr'),
      createValid: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        termLabel: 'Term 2',
        attendancePct: 90,
        weightedTotalPct: 85,
        passed: true,
        issuedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        termLabel: 'Term 2',
        attendancePct: 150,
        weightedTotalPct: 85,
        passed: true,
        issuedAt: NOW_ISO,
      }),
      updateValid: () => ({ teacherComment: 'Great progress' }),
      updateProtected: () => ({ attendancePct: 150 }),
      listQuery: (db, u) => makeClassScopedListQuery('reportCards', db, u),
    },
    // 26. certificates
    {
      path: 'certificates',
      ruleName: 'certificates',
      existingId: 'CERTCMP1',
      seedDoc: {
        id: 'CERTCMP1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        weightedTotalPct: 88,
        attendancePct: 92,
        gradeLabel: 'Merit',
        issuedBy: 'Heinfinity English',
        issuedAt: NOW_ISO,
        revoked: false,
      },
      createId: (u, v) => `CERT${USERS.findIndex((x) => x.key === u.key)}${v.slice(0, 3).toUpperCase()}`,
      createValid: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        weightedTotalPct: 88,
        attendancePct: 92,
        gradeLabel: 'Merit',
        issuedBy: 'Heinfinity English',
        issuedAt: NOW_ISO,
        revoked: false,
      }),
      createProtected: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        weightedTotalPct: 200,
        attendancePct: 92,
        gradeLabel: 'Merit',
        issuedBy: 'Heinfinity English',
        issuedAt: NOW_ISO,
        revoked: false,
      }),
      updateValid: () => ({ revoked: true }),
      updateProtected: () => ({ weightedTotalPct: 999 }),
      listQuery: (db, u) => makeClassScopedListQuery('certificates', db, u),
    },
    // 27. pricePlans (Step 4)
    {
      path: 'pricePlans',
      ruleName: 'pricePlans',
      existingId: 'pp_cmp_1',
      seedDoc: { id: 'pp_cmp_1', name: 'Monthly Plan', planType: 'Monthly', amountMmk: 100000, active: true, updatedAt: NOW_ISO },
      createId: stdCreateId('pp_cr'),
      createValid: (_u, id) => ({ id, name: 'Course Plan', planType: 'Per Course', amountMmk: 250000, active: true, updatedAt: NOW_ISO }),
      createProtected: () => ({ id: 'bad id!', name: 'Course Plan', planType: 'Per Course', amountMmk: 250000, active: true, updatedAt: NOW_ISO }),
      updateValid: () => ({ amountMmk: 120000, updatedAt: NOW_ISO }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => makePublishedListQuery('pricePlans', db, u, 'active', true),
    },
    // 28. coupons (Step 4)
    {
      path: 'coupons',
      ruleName: 'coupons',
      existingId: 'cpn_cmp_1',
      seedDoc: {
        id: 'cpn_cmp_1',
        code: 'EARLY10',
        label: 'Early Bird',
        category: 'Early-bird',
        discountType: 'percent',
        value: 10,
        maxUses: 100,
        usedCount: 5,
        active: true,
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('cpn_cr'),
      createValid: (_u, id) => ({
        id,
        code: 'PROMO15',
        label: 'Promo',
        category: 'Promo',
        discountType: 'percent',
        value: 15,
        maxUses: 50,
        usedCount: 0,
        active: true,
        createdAt: NOW_ISO,
      }),
      createProtected: () => ({
        id: 'bad id!',
        code: 'PROMO15',
        label: 'Promo',
        category: 'Promo',
        discountType: 'percent',
        value: 15,
        maxUses: 50,
        usedCount: 0,
        active: true,
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ usedCount: 6 }),
      updateProtected: () => ({ value: 99, usedCount: 6 }),
    },
    // 29. invoices
    {
      path: 'invoices',
      ruleName: 'invoices',
      existingId: INV_ID,
      seedDoc: baseInvoiceDoc,
      createId: stdCreateId('inv_cr'),
      createValid: (u, id) => ({
        ...baseInvoiceDoc,
        id,
        studentId: u.key === 'student' || u.key === 'otherStudent' ? u.uid : STUDENT_1,
      }),
      createProtected: (u, id) => ({
        ...baseInvoiceDoc,
        id,
        studentId: u.key === 'student' || u.key === 'otherStudent' ? u.uid : STUDENT_1,
        status: 'Paid',
        paidAmountMmk: 100000,
      }),
      updateValid: (u) =>
        u.key === 'student'
          ? { status: 'Proof submitted', latestPaymentId: 'pay_cmp_1', updatedAt: NOW_ISO }
          : { notes: 'Checked', updatedAt: NOW_ISO },
      updateProtected: () => ({ status: 'Paid', paidAmountMmk: 100000, updatedAt: NOW_ISO }),
      listQuery: (db, u) => makeStudentScopedListQuery('invoices', db, u),
    },
    // 30. payments
    {
      path: 'payments',
      ruleName: 'payments',
      existingId: 'pay_cmp_1',
      seedDoc: {
        id: 'pay_cmp_1',
        invoiceId: INV_ID,
        invoiceNumber: 'INV-2026-001',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        method: 'KBZPay',
        amountMmk: 100000,
        transactionId: 'TX12345',
        paymentDate: NOW_DATE,
        status: 'Pending',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('pay_cr'),
      createValid: (u, id) => ({
        id,
        invoiceId: INV_ID,
        invoiceNumber: 'INV-2026-001',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student One',
        method: 'KBZPay',
        amountMmk: 100000,
        transactionId: 'TX999',
        paymentDate: NOW_DATE,
        status: 'Pending',
        createdAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        invoiceId: INV_ID,
        invoiceNumber: 'INV-2026-001',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student One',
        method: 'KBZPay',
        amountMmk: 100000,
        transactionId: 'TX999',
        paymentDate: NOW_DATE,
        status: 'Verified',
        verifiedBy: 'hacker',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ note: 'Attached clear slip' }),
      updateProtected: () => ({ status: 'Verified', amountMmk: 1 }),
      listQuery: (db, u) => makeStudentScopedListQuery('payments', db, u),
    },
    // 31. refunds (Step 4)
    {
      path: 'refunds',
      ruleName: 'refunds',
      existingId: 'ref_cmp_1',
      seedDoc: {
        id: 'ref_cmp_1',
        invoiceId: INV_ID,
        invoiceNumber: 'INV-2026-001',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        amountMmk: 50000,
        method: 'KBZPay',
        reason: 'Schedule change',
        issuedAsCredit: false,
        refundDate: NOW_DATE,
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('ref_cr'),
      createValid: (_u, id) => ({
        id,
        invoiceId: INV_ID,
        invoiceNumber: 'INV-2026-001',
        studentId: STUDENT_1,
        studentName: 'Student One',
        amountMmk: 50000,
        method: 'KBZPay',
        reason: 'Schedule change',
        issuedAsCredit: false,
        refundDate: NOW_DATE,
        createdAt: NOW_ISO,
      }),
      createProtected: () => ({
        id: 'bad id!',
        invoiceId: INV_ID,
        invoiceNumber: 'INV-2026-001',
        studentId: STUDENT_1,
        studentName: 'Student One',
        amountMmk: 50000,
        method: 'KBZPay',
        reason: 'Schedule change',
        issuedAsCredit: false,
        refundDate: NOW_DATE,
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ reason: 'Updated reason' }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => makeStudentScopedListQuery('refunds', db, u),
    },
    // 32. credits (Step 4)
    {
      path: 'credits',
      ruleName: 'credits',
      existingId: 'crd_cmp_1',
      seedDoc: {
        id: 'crd_cmp_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        amountMmk: 50000,
        remainingMmk: 50000,
        reason: 'Refund credit',
        status: 'Active',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('crd_cr'),
      createValid: (_u, id) => ({
        id,
        studentId: STUDENT_1,
        studentName: 'Student One',
        amountMmk: 25000,
        remainingMmk: 25000,
        reason: 'Promo credit',
        status: 'Active',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: () => ({
        id: 'bad id!',
        studentId: STUDENT_1,
        studentName: 'Student One',
        amountMmk: 25000,
        remainingMmk: 25000,
        reason: 'Promo credit',
        status: 'Active',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ remainingMmk: 10000, updatedAt: NOW_ISO }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => makeStudentScopedListQuery('credits', db, u),
    },
    // 33. expenses (Step 4)
    {
      path: 'expenses',
      ruleName: 'expenses',
      existingId: 'exp_cmp_1',
      seedDoc: {
        id: 'exp_cmp_1',
        date: NOW_DATE,
        category: 'Software',
        amountMmk: 30000,
        note: 'Zoom license',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('exp_cr'),
      createValid: (_u, id) => ({
        id,
        date: NOW_DATE,
        category: 'Software',
        amountMmk: 30000,
        note: 'Hosting',
        createdAt: NOW_ISO,
      }),
      createProtected: () => ({
        id: 'bad id!',
        date: NOW_DATE,
        category: 'Software',
        amountMmk: 30000,
        note: 'Hosting',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ note: 'Updated note' }),
      updateProtected: () => ({ id: 'bad id!' }),
    },
    // 34. payroll (Step 4)
    {
      path: 'payroll',
      ruleName: 'payroll',
      existingId: 'pr_cmp_1',
      seedDoc: {
        id: 'pr_cmp_1',
        teacherId: TEACHER_1,
        teacherName: 'Teacher One',
        isVolunteer: false,
        month: '2026-12',
        sessionsCount: 10,
        totalHours: 15,
        hourlyRateMmk: 20000,
        basePayMmk: 300000,
        bonusMmk: 0,
        deductionMmk: 0,
        netPayMmk: 300000,
        status: 'Unpaid',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('pr_cr'),
      createValid: (_u, id) => ({
        id,
        teacherId: TEACHER_1,
        teacherName: 'Teacher One',
        isVolunteer: false,
        month: '2026-12',
        sessionsCount: 8,
        totalHours: 12,
        hourlyRateMmk: 20000,
        basePayMmk: 240000,
        bonusMmk: 0,
        deductionMmk: 0,
        netPayMmk: 240000,
        status: 'Unpaid',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: () => ({
        id: 'bad id!',
        teacherId: TEACHER_1,
        teacherName: 'Teacher One',
        isVolunteer: false,
        month: '2026-12',
        sessionsCount: 8,
        totalHours: 12,
        hourlyRateMmk: 20000,
        basePayMmk: 240000,
        bonusMmk: 0,
        deductionMmk: 0,
        netPayMmk: 240000,
        status: 'Unpaid',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ status: 'Paid', updatedAt: NOW_ISO }),
      updateProtected: () => ({ id: 'bad id!' }),
      listQuery: (db, u) => {
        const col = collection(db, 'payroll');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherId', '==', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 35. leads
    {
      path: 'leads',
      ruleName: 'leads',
      existingId: 'lead_cmp_1',
      seedDoc: {
        id: 'lead_cmp_1',
        fullName: 'Prospective Student',
        phoneTelegram: '@student_lead',
        source: 'Website',
        stage: 'New inquiry',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('lead_cr'),
      createValid: (_u, id) => ({
        id,
        fullName: 'New Lead',
        phoneTelegram: '@newlead',
        source: 'Website',
        stage: 'New inquiry',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        fullName: 'Bad Lead',
        phoneTelegram: '@newlead',
        source: 'Website',
        stage: 'Enrolled',
        assignedStaffUid: OWNER_UID,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ stage: 'Trial booked', updatedAt: NOW_ISO }),
      updateProtected: () => ({ stage: 'InvalidStage', updatedAt: NOW_ISO }),
    },
    // 36. trialSlots
    {
      path: 'trialSlots',
      ruleName: 'trialSlots',
      existingId: 'ts_cmp_1',
      seedDoc: {
        id: 'ts_cmp_1',
        teacherId: TEACHER_1,
        teacherName: 'Teacher One',
        date: NOW_DATE,
        startTimeMmt: '18:00',
        endTimeMmt: '18:30',
        status: 'Available',
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('ts_cr'),
      createValid: (u, id) => ({
        id,
        teacherId: u.key === 'otherTeacher' ? u.uid : TEACHER_1,
        teacherName: 'Teacher',
        date: NOW_DATE,
        startTimeMmt: '19:00',
        endTimeMmt: '19:30',
        status: 'Available',
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        teacherId: TEACHER_1,
        teacherName: 'Teacher',
        date: NOW_DATE,
        startTimeMmt: '19:00',
        endTimeMmt: '19:30',
        status: 'BadStatus',
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ status: 'Booked', bookedLeadId: 'lead_cmp_1', bookedStudentName: 'Lead', updatedAt: NOW_ISO }),
      updateProtected: () => ({ teacherId: 'teacher_uid_2', updatedAt: NOW_ISO }),
      listQuery: (db, u) => makePublishedListQuery('trialSlots', db, u, 'status', 'Available'),
    },
    // 37. rescheduleRequests
    {
      path: 'rescheduleRequests',
      ruleName: 'rescheduleRequests',
      existingId: 'rr_cmp_1',
      seedDoc: {
        id: 'rr_cmp_1',
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        teacherIds: [TEACHER_1],
        originalDate: NOW_DATE,
        originalTimeMmt: '19:00',
        proposedDate: '2026-12-30',
        proposedTimeMmt: '20:00',
        reason: 'Doctor visit',
        status: 'Pending',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('rr_cr'),
      createValid: (u, id) => ({
        id,
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        teacherIds: [TEACHER_1],
        originalDate: NOW_DATE,
        originalTimeMmt: '19:00',
        proposedDate: '2026-12-30',
        proposedTimeMmt: '20:00',
        reason: 'Exam conflict',
        status: 'Pending',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        sessionId: SESSION_ID,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        teacherIds: [TEACHER_1],
        originalDate: NOW_DATE,
        originalTimeMmt: '19:00',
        proposedDate: '2026-12-30',
        proposedTimeMmt: '20:00',
        reason: 'Auto-approved',
        status: 'Approved',
        reviewedBy: 'self',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ status: 'Approved', reviewedBy: TEACHER_1, updatedAt: NOW_ISO }),
      updateProtected: () => ({ studentId: STUDENT_2, updatedAt: NOW_ISO }),
      listQuery: (db, u) => makeClassScopedListQuery('rescheduleRequests', db, u),
    },
    // 38. announcements
    {
      path: 'announcements',
      ruleName: 'announcements',
      existingId: 'ann_cmp_1',
      seedDoc: {
        id: 'ann_cmp_1',
        title: 'Welcome',
        body: 'Term starts Monday.',
        targetScope: 'all',
        pinned: false,
        readBy: [],
        authorUid: OWNER_UID,
        authorName: 'Owner',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('ann_cr'),
      createValid: (u, id) => ({
        id,
        title: 'Notice',
        body: 'Hello everyone',
        targetScope: 'all',
        pinned: false,
        readBy: [],
        authorUid: u.uid || OWNER_UID,
        authorName: 'Staff',
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        title: 'Spoofed Notice',
        body: 'Hello',
        targetScope: 'all',
        pinned: false,
        readBy: [],
        authorUid: 'someone_else_uid',
        authorName: 'Staff',
        createdAt: NOW_ISO,
      }),
      updateValid: (u) =>
        u.key === 'student' || u.key === 'otherStudent'
          ? { readBy: [u.uid] }
          : { title: 'Welcome Updated' },
      updateProtected: () => ({ body: 'Hijacked body', targetScope: 'all' }),
      listQuery: (db, u) => {
        const col = collection(db, 'announcements');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('targetScope', '==', 'all'), limit(5));
        return query(col, limit(5));
      },
    },
    // 39. messages
    {
      path: 'messages',
      ruleName: 'messages',
      existingId: 'msg_cmp_1',
      seedDoc: {
        id: 'msg_cmp_1',
        threadId: 'thr_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        teacherIds: [TEACHER_1],
        senderUid: TEACHER_1,
        senderName: 'Teacher One',
        senderRole: 'teacher',
        body: 'Hello!',
        readBy: [TEACHER_1],
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('msg_cr'),
      createValid: (u, id) => ({
        id,
        threadId: 'thr_1',
        studentId: u.key === 'student' || u.key === 'otherStudent' ? u.uid : STUDENT_1,
        studentName: 'Student',
        teacherIds: [TEACHER_1],
        senderUid: u.uid || OWNER_UID,
        senderName: 'Sender',
        senderRole: u.role || 'student',
        body: 'Hi there',
        readBy: [u.uid || OWNER_UID],
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        threadId: 'thr_1',
        studentId: STUDENT_1,
        studentName: 'Student',
        teacherIds: [TEACHER_1],
        senderUid: 'forged_sender_uid',
        senderName: 'Spoof',
        senderRole: 'owner',
        body: 'Spoof',
        readBy: [],
        createdAt: NOW_ISO,
      }),
      updateValid: (u) => ({ readBy: [TEACHER_1, u.uid || OWNER_UID] }),
      updateProtected: () => ({ body: 'Tampered message' }),
      listQuery: (db, u) => makeClassScopedListQuery('messages', db, u),
    },
    // 40. notifications
    {
      path: 'notifications',
      ruleName: 'notifications',
      existingId: 'ntf_cmp_1',
      seedDoc: {
        id: 'ntf_cmp_1',
        recipientUid: STUDENT_1,
        type: 'general',
        title: 'Reminder',
        body: 'Class at 7pm',
        read: false,
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('ntf_cr'),
      createValid: (_u, id) => ({
        id,
        recipientUid: STUDENT_1,
        type: 'general',
        title: 'Reminder 2',
        body: 'Homework due',
        read: false,
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        recipientUid: STUDENT_1,
        type: 'bad_type',
        title: 'Reminder 2',
        body: 'Homework due',
        read: false,
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ read: true }),
      updateProtected: () => ({ recipientUid: STUDENT_2, read: true }),
      listQuery: (db, u) => {
        const col = collection(db, 'notifications');
        if (u.key !== 'owner' && u.key !== 'admin' && u.uid) return query(col, where('recipientUid', '==', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 41. templates (Step 4)
    {
      path: 'templates',
      ruleName: 'templates',
      existingId: 'tpl_cmp_1',
      seedDoc: { id: 'tpl_cmp_1', category: 'Welcome', title: 'Welcome msg', body: 'Hello!', updatedAt: NOW_ISO },
      createId: stdCreateId('tpl_cr'),
      createValid: (_u, id) => ({ id, category: 'Welcome', title: 'Welcome 2', body: 'Hi!', updatedAt: NOW_ISO }),
      createProtected: () => ({ id: 'bad id!', category: 'Welcome', title: 'Welcome 2', body: 'Hi!', updatedAt: NOW_ISO }),
      updateValid: () => ({ body: 'Updated hello!', updatedAt: NOW_ISO }),
      updateProtected: () => ({ id: 'bad id!' }),
    },
    // 42. trash
    {
      path: 'trash',
      ruleName: 'trash',
      existingId: 'tr_cmp_1',
      seedDoc: {
        id: 'tr_cmp_1',
        collectionName: 'quizzes',
        originalId: 'qz_old',
        label: 'Old Quiz',
        payloadJson: '{}',
        deletedBy: OWNER_UID,
        deletedByEmail: 'owner1@test.local',
        deletedAt: NOW_ISO,
        expiresAt: NOW_ISO,
      },
      createId: stdCreateId('tr_cr'),
      createValid: (u, id) => ({
        id,
        collectionName: 'quizzes',
        originalId: 'qz_old',
        label: 'Old Quiz',
        payloadJson: '{}',
        deletedBy: u.uid || OWNER_UID,
        deletedByEmail: u.email || 'a@b.c',
        deletedAt: NOW_ISO,
        expiresAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        collectionName: 'quizzes',
        originalId: 'qz_old',
        label: 'Old Quiz',
        payloadJson: '{}',
        deletedBy: 'someone_else',
        deletedByEmail: 'a@b.c',
        deletedAt: NOW_ISO,
        expiresAt: NOW_ISO,
      }),
      updateValid: () => ({ label: 'Edited' }),
      updateProtected: () => ({ deletedBy: 'someone_else' }),
    },
    // 43. versionHistory
    {
      path: 'versionHistory',
      ruleName: 'versionHistory',
      existingId: 'vh_cmp_1',
      seedDoc: {
        id: 'vh_cmp_1',
        entityType: 'quiz',
        entityId: 'qz_cmp_1',
        entityLabel: 'Unit 1 Quiz',
        snapshotJson: '{}',
        changedBy: OWNER_UID,
        changedByEmail: 'owner1@test.local',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('vh_cr'),
      createValid: (u, id) => ({
        id,
        entityType: 'quiz',
        entityId: 'qz_cmp_1',
        entityLabel: 'Unit 1 Quiz',
        snapshotJson: '{}',
        changedBy: u.uid || OWNER_UID,
        changedByEmail: u.email || 'a@b.c',
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        entityType: 'quiz',
        entityId: 'qz_cmp_1',
        entityLabel: 'Unit 1 Quiz',
        snapshotJson: '{}',
        changedBy: 'someone_else',
        changedByEmail: 'a@b.c',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ entityLabel: 'Edited' }),
      updateProtected: () => ({ changedBy: 'someone_else' }),
    },
    // 44. commentBank
    {
      path: 'commentBank',
      ruleName: 'commentBank',
      existingId: 'cb_cmp_1',
      seedDoc: {
        id: 'cb_cmp_1',
        skill: 'Writing',
        levelId: 'L3',
        shortcut: '#tense',
        text: 'Check past tense verb form.',
        authorUid: TEACHER_1,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('cb_cr'),
      createValid: (u, id) => ({
        id,
        skill: 'Writing',
        levelId: 'L3',
        shortcut: '#art',
        text: 'Check articles.',
        authorUid: u.uid || TEACHER_1,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        skill: 'InvalidSkill',
        levelId: 'L3',
        shortcut: '#art',
        text: 'Check articles.',
        authorUid: TEACHER_1,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ text: 'Check verb tense.', updatedAt: NOW_ISO }),
      updateProtected: () => ({ skill: 'InvalidSkill' }),
    },
    // 45. rubricLibrary
    {
      path: 'rubricLibrary',
      ruleName: 'rubricLibrary',
      existingId: 'rl_cmp_1',
      seedDoc: {
        id: 'rl_cmp_1',
        title: 'B1 Writing Rubric',
        skill: 'Writing',
        levelId: 'L3',
        criteria: [{ name: 'Task', max: 5 }],
        maxScore: 20,
        published: true,
        createdBy: OWNER_UID,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('rl_cr'),
      createValid: (u, id) => ({
        id,
        title: 'B1 Speaking Rubric',
        skill: 'Speaking',
        levelId: 'L3',
        criteria: [{ name: 'Fluency', max: 5 }],
        maxScore: 20,
        published: true,
        createdBy: u.uid || OWNER_UID,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        title: 'Bad Rubric',
        skill: 'Speaking',
        levelId: 'L3',
        criteria: [],
        maxScore: 20,
        published: true,
        createdBy: OWNER_UID,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'B1 Writing Rubric v2', updatedAt: NOW_ISO }),
      updateProtected: () => ({ maxScore: 9999 }),
      listQuery: (db, u) => makePublishedListQuery('rubricLibrary', db, u),
    },
    // 46. questionBank
    {
      path: 'questionBank',
      ruleName: 'questionBank',
      existingId: 'qb_cmp_1',
      seedDoc: baseQuestionBankDoc('qb_cmp_1', 'Approved'),
      createId: stdCreateId('qb_cr'),
      createValid: (_u, id) => baseQuestionBankDoc(id, 'Approved'),
      createProtected: (_u, id) => baseQuestionBankDoc(id, 'Draft'),
      updateValid: () => ({ prompt: 'Updated prompt', updatedAt: NOW_ISO }),
      updateProtected: () => ({ status: 'Draft', updatedAt: NOW_ISO }),
      listQuery: (db, u) => {
        const col = collection(db, 'questionBank');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('status', '==', 'Approved'), where('levelId', '==', 'L3'), limit(5));
        return query(col, limit(5));
      },
    },
    // 47. questionDrafts
    {
      path: 'questionDrafts',
      ruleName: 'questionDrafts',
      existingId: 'qd_cmp_1',
      seedDoc: baseQuestionBankDoc('qd_cmp_1', 'Draft'),
      createId: stdCreateId('qd_cr'),
      createValid: (_u, id) => baseQuestionBankDoc(id, 'Draft'),
      createProtected: (_u, id) => baseQuestionBankDoc(id, 'Approved'),
      updateValid: () => ({ prompt: 'Updated draft', updatedAt: NOW_ISO }),
      updateProtected: () => ({ status: 'Approved', updatedAt: NOW_ISO }),
    },
    // 48. quizKeys
    {
      path: 'quizKeys',
      ruleName: 'quizKeys',
      existingId: 'qz_cmp_1',
      seedDoc: { quizId: 'qz_cmp_1', levelId: 'L3', teacherIds: [TEACHER_1], keysByQuestionId: { q1: 'A' }, updatedAt: NOW_ISO },
      createId: stdCreateId('qk_cr'),
      createValid: (_u, id) => ({ quizId: id, levelId: 'L3', teacherIds: [TEACHER_1], keysByQuestionId: { q1: 'A' }, updatedAt: NOW_ISO }),
      createProtected: (_u, id) => ({ quizId: id, levelId: 'L3', teacherIds: [TEACHER_1], keysByQuestionId: 'not_a_map', updatedAt: NOW_ISO }),
      updateValid: () => ({ keysByQuestionId: { q1: 'B' }, updatedAt: NOW_ISO }),
      updateProtected: () => ({ keysByQuestionId: 'not_a_map' }),
    },
    // 49. contentTree
    {
      path: 'contentTree',
      ruleName: 'contentTree',
      existingId: 'ct_cmp_1',
      seedDoc: {
        id: 'ct_cmp_1',
        nodeType: 'lesson',
        levelId: 'L3',
        courseId: 'crs_cmp_1',
        unitNumber: 1,
        title: 'Lesson 1A',
        skill: 'Grammar',
        order: 1,
        status: 'draft',
        blocks: [],
        visibilityScope: 'all_level',
        assignedClassIds: [],
        assignedStudentIds: [],
        points: 10,
        attemptsAllowed: 3,
        completionRequirement: 'view',
        tags: [],
        authorUid: TEACHER_1,
        authorName: 'Teacher One',
        teacherIds: [TEACHER_1],
        locked: false,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('ct_cr'),
      createValid: (u, id) => ({
        id,
        nodeType: 'lesson',
        levelId: 'L3',
        courseId: 'crs_cmp_1',
        unitNumber: 1,
        title: 'Lesson 1B',
        skill: 'Grammar',
        order: 2,
        status: 'draft',
        blocks: [],
        visibilityScope: 'all_level',
        assignedClassIds: [],
        assignedStudentIds: [],
        points: 10,
        attemptsAllowed: 3,
        completionRequirement: 'view',
        tags: [],
        authorUid: u.uid || TEACHER_1,
        authorName: 'Author',
        teacherIds: [TEACHER_1],
        locked: false,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        nodeType: 'lesson',
        levelId: 'L3',
        courseId: 'crs_cmp_1',
        unitNumber: 1,
        title: 'Lesson Locked',
        skill: 'Grammar',
        order: 2,
        status: 'published',
        blocks: [],
        visibilityScope: 'all_level',
        assignedClassIds: [],
        assignedStudentIds: [],
        points: 10,
        attemptsAllowed: 3,
        completionRequirement: 'view',
        tags: [],
        authorUid: u.uid || TEACHER_1,
        authorName: 'Author',
        teacherIds: [TEACHER_1],
        locked: true,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'Lesson 1A Edited', updatedAt: NOW_ISO }),
      updateProtected: () => ({ locked: true, createdAt: '2020-01-01T00:00:00Z' }),
      listQuery: (db, u) => {
        const col = collection(db, 'contentTree');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('status', '==', 'published'), where('levelId', '==', 'L3'), limit(5));
        return query(col, limit(5));
      },
    },
    // 50. assessments
    {
      path: 'assessments',
      ruleName: 'assessments',
      existingId: 'asmt_cmp_1',
      seedDoc: {
        id: 'asmt_cmp_1',
        title: 'Unit 1 Assessment',
        levelId: 'L3',
        courseId: 'crs_cmp_1',
        unitNumber: 1,
        skill: 'Grammar',
        kind: 'skill_assessment',
        mode: 'test',
        examMode: false,
        status: 'draft',
        sections: [],
        totalPoints: 20,
        totalTimerMinutes: 30,
        visibilityScope: 'all_level',
        assignedClassIds: [],
        assignedStudentIds: [],
        attemptsAllowed: 1,
        passingScorePct: 60,
        showAnswersMode: 'after_submit',
        resultsReleased: false,
        countsTowardGrade: true,
        completionRequirement: 'submit',
        tags: [],
        authorUid: TEACHER_1,
        authorName: 'Teacher One',
        teacherIds: [TEACHER_1],
        locked: false,
        order: 1,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('asmt_cr'),
      createValid: (u, id) => ({
        id,
        title: 'Unit 2 Assessment',
        levelId: 'L3',
        courseId: 'crs_cmp_1',
        unitNumber: 2,
        skill: 'Grammar',
        kind: 'skill_assessment',
        mode: 'test',
        examMode: false,
        status: 'draft',
        sections: [],
        totalPoints: 20,
        totalTimerMinutes: 30,
        visibilityScope: 'all_level',
        assignedClassIds: [],
        assignedStudentIds: [],
        attemptsAllowed: 1,
        passingScorePct: 60,
        showAnswersMode: 'after_submit',
        resultsReleased: false,
        countsTowardGrade: true,
        completionRequirement: 'submit',
        tags: [],
        authorUid: u.uid || TEACHER_1,
        authorName: 'Author',
        teacherIds: [TEACHER_1],
        locked: false,
        order: 2,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        title: 'Forced Publish',
        levelId: 'L3',
        courseId: 'crs_cmp_1',
        unitNumber: 2,
        skill: 'Grammar',
        kind: 'skill_assessment',
        mode: 'test',
        examMode: false,
        status: 'published',
        sections: [],
        totalPoints: 20,
        totalTimerMinutes: 30,
        visibilityScope: 'all_level',
        assignedClassIds: [],
        assignedStudentIds: [],
        attemptsAllowed: 1,
        passingScorePct: 60,
        showAnswersMode: 'after_submit',
        resultsReleased: false,
        countsTowardGrade: true,
        completionRequirement: 'submit',
        tags: [],
        authorUid: u.uid || TEACHER_1,
        authorName: 'Author',
        teacherIds: [TEACHER_1],
        locked: true,
        order: 2,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'Unit 1 Assessment v2', updatedAt: NOW_ISO }),
      updateProtected: () => ({ authorUid: 'other_author', locked: true }),
      listQuery: (db, u) => {
        const col = collection(db, 'assessments');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('status', '==', 'published'), where('levelId', '==', 'L3'), limit(5));
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('authorUid', '==', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 51. lessonTemplates
    {
      path: 'lessonTemplates',
      ruleName: 'lessonTemplates',
      existingId: 'lt_cmp_1',
      seedDoc: {
        id: 'lt_cmp_1',
        name: 'PPP Template',
        description: 'Present Practice Produce',
        category: 'CELTA',
        skill: 'Grammar',
        isBuiltIn: false,
        blocks: [],
        authorUid: TEACHER_1,
        authorName: 'Teacher One',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('lt_cr'),
      createValid: (u, id) => ({
        id,
        name: 'Custom Template',
        description: 'Desc',
        category: 'Custom',
        skill: 'Grammar',
        isBuiltIn: false,
        blocks: [],
        authorUid: u.uid || TEACHER_1,
        authorName: 'Author',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        name: 'BuiltIn Spoof',
        description: 'Desc',
        category: 'Custom',
        skill: 'Grammar',
        isBuiltIn: true,
        blocks: [],
        authorUid: u.uid || TEACHER_1,
        authorName: 'Author',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ name: 'PPP Updated', updatedAt: NOW_ISO }),
      updateProtected: () => ({ isBuiltIn: true, authorUid: 'other_uid' }),
    },
    // 52. testBlueprints
    {
      path: 'testBlueprints',
      ruleName: 'testBlueprints',
      existingId: 'tb_cmp_1',
      seedDoc: {
        id: 'tb_cmp_1',
        name: 'B1 Blueprint',
        description: 'Standard blueprint',
        isBuiltIn: false,
        examModeDefault: true,
        sections: [],
        totalPoints: 100,
        authorUid: TEACHER_1,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('tb_cr'),
      createValid: (u, id) => ({
        id,
        name: 'B2 Blueprint',
        description: 'Desc',
        isBuiltIn: false,
        examModeDefault: true,
        sections: [],
        totalPoints: 100,
        authorUid: u.uid || TEACHER_1,
        updatedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        name: 'BuiltIn Spoof',
        description: 'Desc',
        isBuiltIn: true,
        examModeDefault: true,
        sections: [],
        totalPoints: 100,
        authorUid: u.uid || TEACHER_1,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ name: 'B1 Blueprint v2', updatedAt: NOW_ISO }),
      updateProtected: () => ({ isBuiltIn: true, authorUid: 'other_uid' }),
    },
    // 53. importJobs
    {
      path: 'importJobs',
      ruleName: 'importJobs',
      existingId: 'ij_cmp_1',
      seedDoc: {
        id: 'ij_cmp_1',
        fileName: 'questions.csv',
        importType: 'questions',
        rowsTotal: 10,
        rowsOk: 10,
        rowsFailed: 0,
        rowsSkipped: 0,
        quizzesCreated: 1,
        lessonsCreated: 0,
        targetLevelId: 'L3',
        importedByUid: TEACHER_1,
        importedByName: 'Teacher One',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('ij_cr'),
      createValid: (u, id) => ({
        id,
        fileName: 'batch.csv',
        importType: 'questions',
        rowsTotal: 5,
        rowsOk: 5,
        rowsFailed: 0,
        rowsSkipped: 0,
        quizzesCreated: 1,
        lessonsCreated: 0,
        targetLevelId: 'L3',
        importedByUid: u.uid || TEACHER_1,
        importedByName: 'Staff',
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        fileName: 'spoof.csv',
        importType: 'questions',
        rowsTotal: 5,
        rowsOk: 5,
        rowsFailed: 0,
        rowsSkipped: 0,
        quizzesCreated: 1,
        lessonsCreated: 0,
        targetLevelId: 'L3',
        importedByUid: 'someone_else',
        importedByName: 'Staff',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ summary: 'Edit attempt' }),
      updateProtected: () => ({ importedByUid: 'other' }),
      listQuery: (db, u) => {
        const col = collection(db, 'importJobs');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('importedByUid', '==', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 54. approvals
    {
      path: 'approvals',
      ruleName: 'approvals',
      existingId: 'apr_cmp_1',
      seedDoc: {
        id: 'apr_cmp_1',
        itemKind: 'lesson',
        itemId: 'ct_cmp_1',
        itemTitle: 'Lesson 1A',
        levelId: 'L3',
        unitNumber: 1,
        authorUid: TEACHER_1,
        authorName: 'Teacher One',
        status: 'pending',
        submittedAt: NOW_ISO,
      },
      createId: stdCreateId('apr_cr'),
      createValid: (u, id) => ({
        id,
        itemKind: 'lesson',
        itemId: 'ct_cmp_1',
        itemTitle: 'Lesson 1A',
        levelId: 'L3',
        unitNumber: 1,
        authorUid: u.uid || TEACHER_1,
        authorName: 'Staff',
        status: 'pending',
        submittedAt: NOW_ISO,
      }),
      createProtected: (u, id) => ({
        id,
        itemKind: 'lesson',
        itemId: 'ct_cmp_1',
        itemTitle: 'Lesson 1A',
        levelId: 'L3',
        unitNumber: 1,
        authorUid: u.uid || TEACHER_1,
        authorName: 'Staff',
        status: 'approved',
        reviewerUid: u.uid || TEACHER_1,
        submittedAt: NOW_ISO,
      }),
      updateValid: () => ({ itemTitle: 'Lesson 1A Revised', status: 'pending' }),
      updateProtected: () => ({ status: 'approved', authorUid: 'other_uid' }),
      listQuery: (db, u) => {
        const col = collection(db, 'approvals');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('authorUid', '==', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 55. studentMastery
    {
      path: 'studentMastery',
      ruleName: 'studentMastery',
      existingId: STUDENT_1,
      seedDoc: {
        studentId: STUDENT_1,
        studentName: 'Student One',
        guardianUid: GUARDIAN_1,
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        streakDays: 3,
        totalXp: 120,
        totalAttempts: 4,
        averageScorePct: 85,
        updatedAt: NOW_ISO,
      },
      createId: (u, v) => (v === 'valid' && u.uid ? u.uid : `sm_cr_${u.key}_${v}`),
      createValid: (u, id) => ({
        studentId: id,
        studentName: 'Student',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        streakDays: 1,
        totalXp: 10,
        totalAttempts: 1,
        averageScorePct: 80,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, _id) => ({
        studentId: STUDENT_2,
        studentName: 'Spoof',
        levelId: 'L3',
        teacherIds: [TEACHER_1],
        streakDays: 1,
        totalXp: 10,
        totalAttempts: 1,
        averageScorePct: 999,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ totalXp: 150, updatedAt: NOW_ISO }),
      updateProtected: () => ({ studentId: STUDENT_2, averageScorePct: 200 }),
      listQuery: (db, u) => makeClassScopedListQuery('studentMastery', db, u),
      clearCreateTargetBeforeCreate: true,
    },
    // 56. presence
    {
      path: 'presence',
      ruleName: 'presence',
      existingId: STUDENT_1,
      seedDoc: {
        studentId: STUDENT_1,
        studentName: 'Student One',
        status: 'online',
        lastActiveAt: TS_NOW,
        currentPage: '/student',
        currentActivity: 'Practising',
        teacherIds: [TEACHER_1],
        updatedAt: NOW_ISO,
      },
      createId: (u, v) => (v === 'valid' && u.uid ? u.uid : `prs_cr_${u.key}_${v}`),
      createValid: (u, id) => ({
        studentId: id,
        studentName: 'User',
        status: 'online',
        lastActiveAt: serverTimestamp(),
        currentPage: '/student',
        currentActivity: 'Active',
        teacherIds: [TEACHER_1],
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        studentId: id,
        studentName: 'User',
        status: 'online',
        lastActiveAt: TS_PAST_30M,
        currentPage: '/student',
        currentActivity: 'Backdated',
        teacherIds: [TEACHER_1],
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ currentActivity: 'Reading', lastActiveAt: serverTimestamp(), updatedAt: NOW_ISO }),
      updateProtected: () => ({ studentId: STUDENT_2, lastActiveAt: TS_PAST_30M }),
      listQuery: (db, u) => {
        const col = collection(db, 'presence');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentId', '==', u.uid), limit(5));
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
      clearCreateTargetBeforeCreate: true,
    },
    // 57. activityEvents
    {
      path: 'activityEvents',
      ruleName: 'activityEvents',
      existingId: 'ae_cmp_1',
      seedDoc: {
        id: 'ae_cmp_1',
        studentId: STUDENT_1,
        studentName: 'Student One',
        teacherIds: [TEACHER_1],
        type: 'signed_in',
        details: 'Signed in',
        createdAt: TS_NOW,
        createdAtIso: NOW_ISO,
      },
      createId: stdCreateId('ae_cr'),
      createValid: (u, id) => ({
        id,
        studentId: u.uid || STUDENT_1,
        studentName: 'Student',
        teacherIds: [TEACHER_1],
        type: 'signed_in',
        details: 'Signed in',
        createdAt: serverTimestamp(),
        createdAtIso: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        studentId: STUDENT_2,
        studentName: 'Spoof',
        teacherIds: [TEACHER_1],
        type: 'signed_in',
        details: 'Backdated',
        createdAt: TS_PAST_30M,
        createdAtIso: NOW_ISO,
      }),
      updateValid: () => ({ details: 'Edited' }),
      updateProtected: () => ({ studentId: STUDENT_2 }),
      listQuery: (db, u) => {
        const col = collection(db, 'activityEvents');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentId', '==', u.uid), limit(5));
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 58. classLessons
    {
      path: 'classLessons',
      ruleName: 'classLessons',
      existingId: 'clsn_cmp_1',
      seedDoc: {
        id: 'clsn_cmp_1',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        unitNumber: 1,
        lessonCode: 'B1_U1_1A',
        title: 'Lesson 1A',
        blocks: [],
        isCustomised: false,
        lessonMode: 'master_auto_sync',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        guardianIds: [GUARDIAN_1],
        updatedByUid: TEACHER_1,
        updatedByName: 'Teacher One',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('clsn_cr'),
      createValid: (u, id) => ({
        id,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        unitNumber: 1,
        lessonCode: 'B1_U1_1B',
        title: 'Lesson 1B',
        blocks: [],
        isCustomised: false,
        lessonMode: 'master_auto_sync',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        updatedByUid: u.uid || TEACHER_1,
        updatedByName: 'Staff',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        classId: CLASS_ID,
        className: 'B1',
        levelId: 'L3',
        unitNumber: 1,
        lessonCode: 'B1_U1_1B',
        title: 'Bad Mode',
        blocks: [],
        isCustomised: false,
        lessonMode: 'invalid_mode',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        updatedByUid: TEACHER_1,
        updatedByName: 'Staff',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'Lesson 1A Edited', updatedAt: NOW_ISO }),
      updateProtected: () => ({ lessonMode: 'invalid_mode' }),
      listQuery: (db, u) => {
        const col = collection(db, 'classLessons');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'guardian') return query(col, where('guardianIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 59. lessonTeacherNotes
    {
      path: 'lessonTeacherNotes',
      ruleName: 'lessonTeacherNotes',
      existingId: 'ltn_cmp_1',
      seedDoc: {
        id: 'ltn_cmp_1',
        lessonId: 'ct_cmp_1',
        notes: 'Teacher guide',
        teacherIds: [TEACHER_1],
        updatedByUid: TEACHER_1,
        updatedByName: 'Teacher One',
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('ltn_cr'),
      createValid: (u, id) => ({
        id,
        lessonId: 'ct_cmp_1',
        notes: 'Notes',
        teacherIds: [TEACHER_1],
        updatedByUid: u.uid || TEACHER_1,
        updatedByName: 'Staff',
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        lessonId: 'ct_cmp_1',
        notes: 12345,
        teacherIds: [TEACHER_1],
        updatedByUid: TEACHER_1,
        updatedByName: 'Staff',
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ notes: 'Updated guide', updatedAt: NOW_ISO }),
      updateProtected: () => ({ notes: 12345 }),
    },
    // 60. homework
    {
      path: 'homework',
      ruleName: 'homework',
      existingId: 'hw_cmp_1',
      seedDoc: {
        id: 'hw_cmp_1',
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        title: 'Week 1 Writing',
        instructions: 'Write 120 words.',
        taskType: 'writing',
        submissionTypes: ['text'],
        attachments: [],
        dueAt: NOW_ISO,
        allowResubmit: true,
        maxScore: 20,
        status: 'published',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        guardianIds: [GUARDIAN_1],
        createdBy: TEACHER_1,
        createdByName: 'Teacher One',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('hw_cr'),
      createValid: (u, id) => ({
        id,
        classId: CLASS_ID,
        className: 'B1 Evening Cohort',
        levelId: 'L3',
        title: 'Week 2 Writing',
        instructions: 'Write 150 words.',
        taskType: 'writing',
        submissionTypes: ['text'],
        attachments: [],
        dueAt: NOW_ISO,
        allowResubmit: true,
        maxScore: 20,
        status: 'published',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        createdBy: u.uid || TEACHER_1,
        createdByName: 'Staff',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        classId: CLASS_ID,
        className: 'B1',
        levelId: 'L3',
        title: 'Draft With Students',
        instructions: 'Bad draft',
        taskType: 'writing',
        submissionTypes: ['text'],
        attachments: [],
        dueAt: NOW_ISO,
        allowResubmit: true,
        maxScore: 20,
        status: 'draft',
        teacherIds: [TEACHER_1],
        studentIds: [STUDENT_1],
        createdBy: TEACHER_1,
        createdByName: 'Staff',
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'Week 1 Writing Edited', updatedAt: NOW_ISO }),
      updateProtected: () => ({ status: 'draft', updatedAt: NOW_ISO }),
      listQuery: (db, u) => {
        const col = collection(db, 'homework');
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'guardian') return query(col, where('guardianIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 61. websiteCourses (Step 4)
    {
      path: 'websiteCourses',
      ruleName: 'websiteCourses',
      existingId: 'wc_cmp_1',
      seedDoc: {
        id: 'wc_cmp_1',
        title: 'B1 Evening',
        description: 'Interactive course',
        levelLabel: 'B1',
        format: 'Group',
        durationWeeks: 12,
        scheduleDays: ['Mon', 'Wed'],
        startTimeMmt: '19:00',
        schoolTimeZone: 'Asia/Yangon',
        flexibleSchedule: false,
        priceAmount: 100000,
        currency: 'MMK',
        isFree: false,
        buttonText: 'Enroll',
        ctaTargetType: 'enroll_form',
        visible: true,
        status: 'published',
        displayOrder: 1,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      createId: stdCreateId('wc_cr'),
      createValid: (_u, id) => ({
        id,
        title: 'B2 Evening',
        description: 'Interactive course',
        levelLabel: 'B2',
        format: 'Group',
        durationWeeks: 12,
        scheduleDays: ['Tue', 'Thu'],
        startTimeMmt: '19:00',
        schoolTimeZone: 'Asia/Yangon',
        flexibleSchedule: false,
        priceAmount: 120000,
        currency: 'MMK',
        isFree: false,
        buttonText: 'Enroll',
        ctaTargetType: 'enroll_form',
        visible: true,
        status: 'published',
        displayOrder: 2,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      createProtected: () => ({
        id: 'mismatched_course_id',
        title: 'B2 Evening',
        description: 'Interactive course',
        levelLabel: 'B2',
        format: 'Group',
        durationWeeks: 12,
        scheduleDays: ['Tue'],
        startTimeMmt: '19:00',
        schoolTimeZone: 'Asia/Yangon',
        flexibleSchedule: false,
        priceAmount: 120000,
        currency: 'MMK',
        isFree: false,
        buttonText: 'Enroll',
        ctaTargetType: 'enroll_form',
        visible: true,
        status: 'published',
        displayOrder: 2,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
      updateValid: () => ({ title: 'B1 Evening Updated', updatedAt: NOW_ISO }),
      updateProtected: () => ({ id: 'mismatched_course_id' }),
      listQuery: (db, u) => {
        const col = collection(db, 'websiteCourses');
        if (u.key !== 'owner' && u.key !== 'admin') {
          return query(col, where('visible', '==', true), where('status', '==', 'published'), limit(5));
        }
        return query(col, limit(5));
      },
    },
    // 62. errorLogs
    {
      path: 'errorLogs',
      ruleName: 'errorLogs',
      existingId: 'err_cmp_1',
      seedDoc: {
        id: 'err_cmp_1',
        message: 'Sample error',
        stack: 'Error: sample',
        route: '/student',
        userId: STUDENT_1,
        userEmail: 'student1@test.local',
        userRole: 'student',
        componentName: 'App',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('err_cr'),
      createValid: (u, id) => ({
        id,
        message: 'Client error',
        stack: 'stack',
        route: '/home',
        userId: u.uid || STUDENT_1,
        userEmail: u.email || '',
        userRole: u.role || 'student',
        componentName: 'App',
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        message: 'Spoofed error',
        stack: 'stack',
        route: '/home',
        userId: 'other_user_id',
        userEmail: '',
        userRole: 'student',
        componentName: 'App',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ message: 'Edited' }),
      updateProtected: () => ({ userId: 'other' }),
    },
    // 63. uploadedAssets
    {
      path: 'uploadedAssets',
      ruleName: 'uploadedAssets',
      existingId: ASSET_ID,
      seedDoc: {
        id: ASSET_ID,
        fileName: 'notes.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        chunkCount: 1,
        uploadedByUid: STUDENT_1,
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('ast_cr'),
      createValid: (u, id) => ({
        id,
        fileName: 'file.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512,
        chunkCount: 1,
        uploadedByUid: u.uid || STUDENT_1,
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        fileName: 'file.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512,
        chunkCount: 1,
        uploadedByUid: 'spoofed_uid',
        createdAt: NOW_ISO,
      }),
      updateValid: (u) => ({ fileName: 'renamed.pdf', uploadedByUid: u.uid || STUDENT_1 }),
      updateProtected: () => ({ id: 'wrong_id', uploadedByUid: 'spoofed_uid' }),
    },
    // 64. uploadedAssets/{assetId}/chunks
    {
      path: `uploadedAssets/${ASSET_ID}/chunks`,
      ruleName: 'chunks',
      existingId: 'chk_cmp_0',
      seedDoc: {
        id: 'chk_cmp_0',
        assetId: ASSET_ID,
        index: 0,
        data: 'base64data',
        createdAt: NOW_ISO,
      },
      createId: stdCreateId('chk_cr'),
      createValid: (_u, id) => ({
        id,
        assetId: ASSET_ID,
        index: 1,
        data: 'base64data',
        createdAt: NOW_ISO,
      }),
      createProtected: (_u, id) => ({
        id,
        assetId: 'wrong_asset_id',
        index: 1,
        data: 'base64data',
        createdAt: NOW_ISO,
      }),
      updateValid: () => ({ data: 'updateddata' }),
      updateProtected: () => ({ assetId: 'wrong_asset_id' }),
    },
    // 65. exams
    {
      path: 'exams',
      ruleName: 'exams',
      existingId: EXAM_ID,
      seedDoc: makeExamDoc(EXAM_ID, TEACHER_1, [TEACHER_1], true),
      createId: stdCreateId('ex_cr'),
      createValid: (u, id) => makeExamDoc(id, u.uid || TEACHER_1, [u.uid || TEACHER_1], false),
      createProtected: (_u, id) => makeExamDoc(id, OWNER_UID, [OWNER_UID], false),
      updateValid: () => ({ title: 'B1 Sample Updated', updatedAt: serverTimestamp() }),
      updateProtected: () => ({ createdBy: 'hacker_uid', teacherIds: ['hacker_uid'], updatedAt: serverTimestamp() }),
      listQuery: (db, u) => makeTeacherScopedListQuery('exams', db, u),
    },
    // 66. examContent
    {
      path: 'examContent',
      ruleName: 'examContent',
      existingId: `${EXAM_ID}_chunk_0`,
      seedDoc: {
        id: `${EXAM_ID}_chunk_0`,
        examId: EXAM_ID,
        teacherIds: [TEACHER_1],
        chunkIndex: 0,
        chunkCount: 2,
        items: [{ id: 'q1' }],
        passages: [],
        audioAssets: [],
        essayTopics: [],
        partMeta: [],
        instructions: 'Read carefully.',
        updatedAt: TS_PAST_30M,
      },
      createId: stdCreateId('ec_cr'),
      createValid: (_u, id) => ({
        id,
        examId: EXAM_ID,
        teacherIds: [TEACHER_1],
        chunkIndex: 1,
        chunkCount: 2,
        items: [],
        passages: [],
        audioAssets: [],
        essayTopics: [],
        partMeta: [],
        instructions: 'Part 2',
        updatedAt: serverTimestamp(),
      }),
      createProtected: (_u, id) => ({
        id,
        examId: 'nonexistent_exam',
        teacherIds: [TEACHER_1],
        chunkIndex: 1,
        chunkCount: 2,
        items: [],
        passages: [],
        audioAssets: [],
        essayTopics: [],
        partMeta: [],
        instructions: 'Part 2',
        updatedAt: serverTimestamp(),
      }),
      updateValid: () => ({ instructions: 'Updated instructions', updatedAt: serverTimestamp() }),
      updateProtected: () => ({ examId: EXAM_ID_2, chunkIndex: 5, updatedAt: serverTimestamp() }),
      listQuery: (db, u) => makeTeacherScopedListQuery('examContent', db, u),
    },
    // 67. examKeys
    {
      path: 'examKeys',
      ruleName: 'examKeys',
      existingId: EXAM_ID,
      seedDoc: {
        id: EXAM_ID,
        examId: EXAM_ID,
        teacherIds: [TEACHER_1],
        answersByQuestionId: { q1: { correctOption: 'A' } },
        acceptedOverridesByQuestionId: {},
        updatedAt: TS_PAST_30M,
      },
      createId: stdCreateId('ek_cr'),
      createValid: (_u, id) => ({
        id,
        examId: EXAM_ID,
        teacherIds: [TEACHER_1],
        answersByQuestionId: {},
        acceptedOverridesByQuestionId: {},
        updatedAt: serverTimestamp(),
      }),
      createProtected: (_u, id) => ({
        id,
        examId: 'nonexistent_exam',
        teacherIds: [TEACHER_1],
        answersByQuestionId: {},
        acceptedOverridesByQuestionId: {},
        updatedAt: serverTimestamp(),
      }),
      updateValid: () => ({ acceptedOverridesByQuestionId: { q1: ['a'] }, updatedAt: serverTimestamp() }),
      updateProtected: () => ({ examId: EXAM_ID_2, updatedAt: serverTimestamp() }),
      listQuery: (db, u) => makeTeacherScopedListQuery('examKeys', db, u),
    },
    // 68. examAssignments
    {
      path: 'examAssignments',
      ruleName: 'examAssignments',
      existingId: ASG_ID,
      seedDoc: makeExamAssignDoc(ASG_ID, EXAM_ID, TEACHER_1, [TEACHER_1], true),
      createId: stdCreateId('ea_cr'),
      createValid: (u, id) => makeExamAssignDoc(id, EXAM_ID, u.uid || TEACHER_1, [TEACHER_1], false),
      createProtected: (_u, id) => ({
        ...makeExamAssignDoc(id, EXAM_ID, TEACHER_1, [TEACHER_1], false),
        extraMinutesByStudent: { [STUDENT_1]: 15 },
      }),
      updateValid: () => ({ title: 'Updated Window Title', updatedAt: serverTimestamp() }),
      updateProtected: () => ({ examId: EXAM_ID_2, createdBy: 'other', updatedAt: serverTimestamp() }),
      listQuery: (db, u) => {
        const col = collection(db, 'examAssignments');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentIds', 'array-contains', u.uid), limit(5));
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 69. examAttempts
    {
      path: 'examAttempts',
      ruleName: 'examAttempts',
      existingId: ATT_ACTIVE_ID,
      seedDoc: makeExamAttemptDoc(ATT_ACTIVE_ID, EXAM_ID, ASG_ID, STUDENT_1, 2, 'in_progress', true),
      createId: (u, v) =>
        v === 'protected'
          ? `wrong_id_${u.key}`
          : `${EXAM_ID_2}_${u.uid || 'anon'}_2`,
      createValid: (u, id) => makeExamAttemptDoc(id, EXAM_ID_2, ASG_ID_2, u.uid || STUDENT_1, 2, 'in_progress', false),
      createProtected: (u, id) => makeExamAttemptDoc(id, EXAM_ID_2, ASG_ID_2, u.uid || STUDENT_1, 2, 'in_progress', false),
      updateValid: (u) =>
        u.key === 'assignedTeacher' || u.key === 'otherTeacher'
          ? { allowedMinutes: 75, teacherExtraMinutesAdded: 15, updatedAt: serverTimestamp() }
          : { answers: { q1: 'A' }, updatedAt: serverTimestamp() },
      updateProtected: () => ({ studentId: STUDENT_2, allowedMinutes: 300, updatedAt: serverTimestamp() }),
      listQuery: (db, u) => {
        const col = collection(db, 'examAttempts');
        if (u.key === 'student' || u.key === 'otherStudent') return query(col, where('studentId', '==', u.uid), limit(5));
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
    },
    // 70. examResults
    {
      path: 'examResults',
      ruleName: 'examResults',
      existingId: ATT_SUBMITTED_ID,
      seedDoc: makeExamResultDoc(ATT_SUBMITTED_ID, EXAM_ID, ASG_ID, true),
      createId: () => ATT_FOR_CHILD_CREATE_ID,
      createValid: () => makeExamResultDoc(ATT_FOR_CHILD_CREATE_ID, EXAM_ID_2, ASG_ID_2, false),
      createProtected: () => ({
        ...makeExamResultDoc(ATT_FOR_CHILD_CREATE_ID, EXAM_ID_2, ASG_ID_2, false),
        finalDecision: 'pending',
        returnedToStudent: true,
      }),
      updateValid: () => ({ essayFeedback: 'Updated feedback', updatedAt: serverTimestamp() }),
      updateProtected: () => ({ studentId: STUDENT_2, finalDecision: 'pending', returnedToStudent: true, updatedAt: serverTimestamp() }),
      listQuery: (db, u) => {
        const col = collection(db, 'examResults');
        if (u.key === 'student' || u.key === 'otherStudent') {
          return query(col, where('studentId', '==', u.uid), where('returnedToStudent', '==', true), limit(5));
        }
        if (u.key === 'assignedTeacher' || u.key === 'otherTeacher') return query(col, where('teacherIds', 'array-contains', u.uid), limit(5));
        return query(col, limit(5));
      },
      clearCreateTargetBeforeCreate: true,
    },
    // 71. examProctorReports
    {
      path: 'examProctorReports',
      ruleName: 'examProctorReports',
      existingId: ATT_SUBMITTED_ID,
      seedDoc: makeExamReportDoc(ATT_SUBMITTED_ID, EXAM_ID, ASG_ID, true),
      createId: () => ATT_FOR_CHILD_CREATE_ID,
      createValid: () => makeExamReportDoc(ATT_FOR_CHILD_CREATE_ID, EXAM_ID_2, ASG_ID_2, false),
      createProtected: () => ({
        ...makeExamReportDoc(ATT_FOR_CHILD_CREATE_ID, EXAM_ID_2, ASG_ID_2, false),
        studentId: STUDENT_2,
      }),
      updateValid: () => ({ privateTeacherNotes: 'Reviewed', updatedAt: serverTimestamp() }),
      updateProtected: () => ({ studentId: STUDENT_2, examId: EXAM_ID, updatedAt: serverTimestamp() }),
      listQuery: (db, u) => makeTeacherScopedListQuery('examProctorReports', db, u),
      clearCreateTargetBeforeCreate: true,
    },
    // 72. examProctorPhotos
    {
      path: 'examProctorPhotos',
      ruleName: 'examProctorPhotos',
      existingId: `${ATT_ACTIVE_ID}_0`,
      seedDoc: {
        id: `${ATT_ACTIVE_ID}_0`,
        attemptId: ATT_ACTIVE_ID,
        examId: EXAM_ID,
        studentId: STUDENT_1,
        teacherIds: [TEACHER_1],
        photoIndex: 0,
        reason: 'start',
        imageDataUrl: 'data:image/jpeg;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        capturedAt: TS_PAST_5M,
      },
      createId: (_u, v) => (v === 'protected' ? `${ATT_ACTIVE_ID}_99` : `${ATT_ACTIVE_ID}_1`),
      createValid: (u, id) => ({
        id,
        attemptId: ATT_ACTIVE_ID,
        examId: EXAM_ID,
        studentId: u.uid || STUDENT_1,
        teacherIds: [TEACHER_1],
        photoIndex: 1,
        reason: 'periodic',
        imageDataUrl: 'data:image/jpeg;base64,BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        capturedAt: serverTimestamp(),
      }),
      createProtected: (u, id) => ({
        id,
        attemptId: ATT_ACTIVE_ID,
        examId: EXAM_ID,
        studentId: u.uid || STUDENT_1,
        teacherIds: [TEACHER_1],
        photoIndex: 99,
        reason: 'periodic',
        imageDataUrl: 'data:image/jpeg;base64,BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        capturedAt: serverTimestamp(),
      }),
      updateValid: () => ({ reason: 'manual_check' }),
      updateProtected: () => ({ studentId: STUDENT_2 }),
      listQuery: (db, u) => makeTeacherScopedListQuery('examProctorPhotos', db, u),
      clearCreateTargetBeforeCreate: true,
    },
  ];
}

async function seedAll(env: RulesTestEnvironment, specs: CollectionTestSpec[]) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;

    // Seed all 8 authenticated user personas
    await Promise.all([
      setDoc(doc(db, 'users', 'pending_uid_1'), makeUser('pending_uid_1', 'pending1@test.local', 'pending', 'Pending')),
      setDoc(
        doc(db, 'users', STUDENT_1),
        makeUser(STUDENT_1, 'student1@test.local', 'student', 'Active', {
          guardianUid: GUARDIAN_1,
          activeLevelIds: ['L3'],
          levelHistory: ['L3'],
        })
      ),
      setDoc(
        doc(db, 'users', STUDENT_2),
        makeUser(STUDENT_2, 'student2@test.local', 'student', 'Active', {
          activeLevelIds: ['L1'],
          levelHistory: ['L1'],
        })
      ),
      setDoc(
        doc(db, 'users', GUARDIAN_1),
        makeUser(GUARDIAN_1, 'guardian1@test.local', 'guardian', 'Active', {
          linkedStudentId: STUDENT_1,
        })
      ),
      setDoc(doc(db, 'users', TEACHER_1), makeUser(TEACHER_1, 'teacher1@test.local', 'teacher', 'Active')),
      setDoc(doc(db, 'users', 'teacher_uid_2'), makeUser('teacher_uid_2', 'teacher2@test.local', 'teacher', 'Active')),
      setDoc(doc(db, 'users', 'admin_uid_1'), makeUser('admin_uid_1', 'admin1@test.local', 'admin', 'Active')),
      setDoc(doc(db, 'users', OWNER_UID), makeUser(OWNER_UID, 'owner1@test.local', 'owner', 'Active')),
    ]);

    // Seed extra exam fixtures needed for create tests on examAttempts / examResults / examProctorReports
    await Promise.all([
      setDoc(doc(db, 'exams', EXAM_ID_2), makeExamDoc(EXAM_ID_2, TEACHER_1, [TEACHER_1], true)),
      setDoc(doc(db, 'examAssignments', ASG_ID_2), makeExamAssignDoc(ASG_ID_2, EXAM_ID_2, TEACHER_1, [TEACHER_1], true)),
      setDoc(doc(db, 'examAttempts', ATT_SUBMITTED_ID), makeExamAttemptDoc(ATT_SUBMITTED_ID, EXAM_ID, ASG_ID, STUDENT_1, 1, 'submitted', true)),
      setDoc(doc(db, 'examAttempts', ATT_FOR_CHILD_CREATE_ID), makeExamAttemptDoc(ATT_FOR_CHILD_CREATE_ID, EXAM_ID_2, ASG_ID_2, STUDENT_1, 1, 'submitted', true)),
    ]);

    // Seed baseline doc for every collection spec
    await Promise.all(
      specs.map((spec) => setDoc(doc(db, spec.path, spec.existingId), spec.seedDoc))
    );
  });
}

describe('Firestore Rules Before-vs-After Equivalence Comparison', () => {
  let envOld: RulesTestEnvironment;
  let envNew: RulesTestEnvironment;
  const specs = buildCollectionSpecs();

  beforeAll(async () => {
    const { host, port } = parseEmulatorHost();
    const oldRules = readFileSync(resolve(process.cwd(), 'tests/firestore.rules.before'), 'utf8');
    const newRules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

    [envOld, envNew] = await Promise.all([
      initializeTestEnvironment({
        projectId: PROJECT_OLD,
        firestore: { host, port, rules: oldRules },
      }),
      initializeTestEnvironment({
        projectId: PROJECT_NEW,
        firestore: { host, port, rules: newRules },
      }),
    ]);

    await Promise.all([envOld.clearFirestore(), envNew.clearFirestore()]);
    await Promise.all([seedAll(envOld, specs), seedAll(envNew, specs)]);
  }, 60000);

  afterAll(async () => {
    await Promise.all([envOld?.cleanup(), envNew?.cleanup()]);
  });

  it('covers 100% of collections declared in tests/firestore.rules.before', () => {
    const oldRules = readFileSync(resolve(process.cwd(), 'tests/firestore.rules.before'), 'utf8');
    const declared = [...oldRules.matchAll(/match \/([a-zA-Z0-9_]+)\/\{/g)]
      .map((m) => m[1])
      .filter((c) => c !== 'databases');
    const covered = new Set(specs.map((s) => s.ruleName));
    const missing = declared.filter((c) => !covered.has(c));
    expect(missing).toEqual([]);
    expect(specs.length).toBe(declared.length);
  });

  it(
    'matches OLD vs NEW allow/deny across every collection, 9 users, 5 actions, and 3 write payloads',
    async () => {
      let actionsTested = 0;
      const unexpectedDiffs: string[] = [];
      const documentedStep1Denials: string[] = [];
      const documentedStep4Diffs: string[] = [];

      const recordComparison = (
        spec: CollectionTestSpec,
        user: UserPersona,
        action: string,
        oldAllowed: boolean,
        newAllowed: boolean
      ) => {
        actionsTested++;
        if (oldAllowed === newAllowed) return;

        const detail = `${spec.path} | user=${user.key} | action=${action} | OLD=${oldAllowed ? 'ALLOW' : 'DENY'} -> NEW=${newAllowed ? 'ALLOW' : 'DENY'}`;

        // Step 1: unused collections removed => NEW must strictly deny what OLD allowed
        if (STEP1_REMOVED_COLLECTIONS.has(spec.ruleName) && oldAllowed && !newAllowed) {
          documentedStep1Denials.push(detail);
          return;
        }

        // Everything else is an unexpected difference (FAIL!)
        unexpectedDiffs.push(detail);
      };

      const restoreDoc = async (path: string, docId: string, data: Record<string, unknown>) => {
        await Promise.all([
          envOld.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore() as unknown as Firestore, path, docId), data);
          }),
          envNew.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore() as unknown as Firestore, path, docId), data);
          }),
        ]);
      };

      const cleanupDoc = async (path: string, docId: string) => {
        await Promise.all([
          envOld.withSecurityRulesDisabled(async (ctx) => {
            await deleteDoc(doc(ctx.firestore() as unknown as Firestore, path, docId));
          }),
          envNew.withSecurityRulesDisabled(async (ctx) => {
            await deleteDoc(doc(ctx.firestore() as unknown as Firestore, path, docId));
          }),
        ]);
      };

      for (const spec of specs) {
        // 1. GET & LIST (read-only: safe to run all 9 users in parallel)
        await Promise.all(
          USERS.map(async (user) => {
            const dbOld = getDb(envOld, user);
            const dbNew = getDb(envNew, user);

            // GET
            const [oldGet, newGet] = await Promise.all([
              tryOp(() => getDoc(doc(dbOld, spec.path, spec.existingId))),
              tryOp(() => getDoc(doc(dbNew, spec.path, spec.existingId))),
            ]);
            recordComparison(spec, user, 'get', oldGet, newGet);

            // LIST (scoped query when available)
            const qOld = spec.listQuery ? spec.listQuery(dbOld, user) : query(collection(dbOld, spec.path), limit(5));
            const qNew = spec.listQuery ? spec.listQuery(dbNew, user) : query(collection(dbNew, spec.path), limit(5));
            const [oldList, newList] = await Promise.all([
              tryOp(() => getDocs(qOld)),
              tryOp(() => getDocs(qNew)),
            ]);
            recordComparison(spec, user, 'list', oldList, newList);
          })
        );

        // 2. CREATE (3 payloads: valid, extra field, protected field)
        for (const user of USERS) {
          const dbOld = getDb(envOld, user);
          const dbNew = getDb(envNew, user);

          const variants: Array<'valid' | 'extra' | 'protected'> = ['valid', 'extra', 'protected'];
          for (const variant of variants) {
            const docId = spec.createId(user, variant);
            const shouldRestoreExisting = spec.clearCreateTargetBeforeCreate && docId === spec.existingId;
            if (spec.clearCreateTargetBeforeCreate) {
              await cleanupDoc(spec.path, docId);
            }

            const payload =
              variant === 'valid'
                ? spec.createValid(user, docId)
                : variant === 'extra'
                  ? { ...spec.createValid(user, docId), __unexpectedExtraField: 'evil' }
                  : spec.createProtected(user, docId);

            const [oldCr, newCr] = await Promise.all([
              tryOp(() => setDoc(doc(dbOld, spec.path, docId), payload)),
              tryOp(() => setDoc(doc(dbNew, spec.path, docId), payload)),
            ]);
            recordComparison(spec, user, `create:${variant}`, oldCr, newCr);

            if (shouldRestoreExisting) {
              await restoreDoc(spec.path, spec.existingId, spec.seedDoc);
            } else if (oldCr || newCr) {
              await cleanupDoc(spec.path, docId);
            }
          }
        }

        // 3. UPDATE (3 payloads: valid, extra field, protected field)
        for (const user of USERS) {
          const dbOld = getDb(envOld, user);
          const dbNew = getDb(envNew, user);

          const updateCases: Array<{ name: string; patch: Record<string, unknown> }> = [
            { name: 'update:valid', patch: spec.updateValid(user) },
            { name: 'update:extra', patch: { ...spec.updateValid(user), __unexpectedExtraField: 'evil' } },
            { name: 'update:protected', patch: spec.updateProtected(user) },
          ];

          for (const tc of updateCases) {
            const [oldUp, newUp] = await Promise.all([
              tryOp(() => updateDoc(doc(dbOld, spec.path, spec.existingId), tc.patch)),
              tryOp(() => updateDoc(doc(dbNew, spec.path, spec.existingId), tc.patch)),
            ]);
            recordComparison(spec, user, tc.name, oldUp, newUp);

            if (oldUp || newUp) {
              await restoreDoc(spec.path, spec.existingId, spec.seedDoc);
            }
          }
        }

        // 4. DELETE
        for (const user of USERS) {
          const dbOld = getDb(envOld, user);
          const dbNew = getDb(envNew, user);

          const [oldDel, newDel] = await Promise.all([
            tryOp(() => deleteDoc(doc(dbOld, spec.path, spec.existingId))),
            tryOp(() => deleteDoc(doc(dbNew, spec.path, spec.existingId))),
          ]);
          recordComparison(spec, user, 'delete', oldDel, newDel);

          if (oldDel || newDel) {
            await restoreDoc(spec.path, spec.existingId, spec.seedDoc);
          }
        }
      }

      // 5. Explicit Step-4 verification on the 13 documented Owner/Admin-only collections:
      //    Verify extra fields are STILL denied, non-admin roles are STILL denied, and
      //    only Owner/Admin type/length relaxation is documented.
      const step4Specs = specs.filter((s) => STEP4_ADMIN_ONLY_COLLECTIONS.has(s.ruleName));
      expect(step4Specs.length).toBe(13);

      const ownerUser = USERS.find((u) => u.key === 'owner')!;
      const adminUser = USERS.find((u) => u.key === 'admin')!;
      const teacherUser = USERS.find((u) => u.key === 'assignedTeacher')!;
      const studentUser = USERS.find((u) => u.key === 'student')!;

      for (const spec of step4Specs) {
        const dbNewOwner = getDb(envNew, ownerUser);
        const dbNewAdmin = getDb(envNew, adminUser);
        const dbNewTeacher = getDb(envNew, teacherUser);
        const dbNewStudent = getDb(envNew, studentUser);
        const probeId = spec.createId(ownerUser, 'extra');
        const extraPayload = { ...spec.createValid(ownerUser, probeId), __step4ExtraField: 'nope' };

        const [ownerExtraAllowed, adminExtraAllowed, teacherValidAllowed, studentValidAllowed] = await Promise.all([
          tryOp(() => setDoc(doc(dbNewOwner, spec.path, probeId), extraPayload)),
          tryOp(() => setDoc(doc(dbNewAdmin, spec.path, probeId), extraPayload)),
          tryOp(() => setDoc(doc(dbNewTeacher, spec.path, probeId), spec.createValid(teacherUser, probeId))),
          tryOp(() => setDoc(doc(dbNewStudent, spec.path, probeId), spec.createValid(studentUser, probeId))),
        ]);

        // Note: levels & courses have `isOwner() || (...)` in both OLD and NEW, so owner bypasses validator on those 2;
        // admin MUST ALWAYS be denied on extra fields, and for all other 11 Step-4 collections owner MUST be denied too.
        const ownerBypassesInOld = spec.ruleName === 'levels' || spec.ruleName === 'courses';
        if (!ownerBypassesInOld && ownerExtraAllowed) {
          unexpectedDiffs.push(`${spec.path} | Step-4 hasOnly FAILED for owner!`);
        }
        if (adminExtraAllowed) {
          unexpectedDiffs.push(`${spec.path} | Step-4 hasOnly FAILED for admin!`);
        }
        if (teacherValidAllowed) {
          unexpectedDiffs.push(`${spec.path} | Step-4 role guard FAILED for teacher!`);
        }
        if (studentValidAllowed) {
          unexpectedDiffs.push(`${spec.path} | Step-4 role guard FAILED for student!`);
        }
        if (ownerExtraAllowed || adminExtraAllowed || teacherValidAllowed || studentValidAllowed) {
          await cleanupDoc(spec.path, probeId);
        }
        documentedStep4Diffs.push(spec.ruleName);
      }

      // Print concise summary for GitHub Actions logs
      console.log(
        `[Rules Compare Summary] collections tested: ${specs.length}, actions tested: ${actionsTested}, unexpected differences: ${unexpectedDiffs.length}, documented Step-1 removed-collection denials: ${documentedStep1Denials.length} (${[...STEP1_REMOVED_COLLECTIONS].join(', ')}), documented Step-4 Owner/Admin-only collections verified: ${documentedStep4Diffs.length}`
      );

      if (unexpectedDiffs.length > 0) {
        console.error('UNEXPECTED DIFFERENCES:\n' + unexpectedDiffs.join('\n'));
      }

      expect(unexpectedDiffs).toEqual([]);
      expect(documentedStep1Denials.length).toBeGreaterThan(0);
    },
    180000
  );
});
