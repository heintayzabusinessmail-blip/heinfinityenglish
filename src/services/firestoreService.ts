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
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import {
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  normalizeTimeZone,
} from '../utils/worldTime';
import {
  Announcement,
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  AuditLogEntry,
  Certificate,
  ClassCohort,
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
  Invoice,
  InvoiceStatus,
  JoinCode,
  Lead,
  LessonItem,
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
} from '../types/hq';
import {
  generateNextInvoiceNumber,
  generateNextReceiptNumber,
  getEffectiveInvoiceStatus,
} from '../utils/finance';
import {
  evaluateJoinAttendanceStatus,
  generateJoinCode,
  getMyanmarTodayIso,
  sanitizeId,
  sha256Hex,
} from '../utils/myanmar';
import { extractQuizKeyDocument } from '../utils/quizEngine';
import { computeAssessmentTotals, extractAssessmentKeyDocument } from '../utils/contentStudio';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

/**
 * Recursively strips keys with `undefined` values from objects and arrays so
 * Firestore `setDoc` / `updateDoc` / `WriteBatch.set` never receive `undefined`.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefinedDeep(v);
      }
    }
    return cleaned as T;
  }
  return value;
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

  const classPayload: ClassCohort = {
    id: cleanId,
    name: cohort.name.trim().slice(0, 140),
    levelId: sanitizeId(cohort.levelId),
    courseId: sanitizeId(cohort.courseId),
    teacherIds: cohort.teacherIds.slice(0, 5),
    teacherNames: (cohort.teacherNames || []).slice(0, 5),
    studentIds: cohort.studentIds.slice(0, 50),
    guardianIds: (cohort.guardianIds || []).slice(0, 50),
    type: cohort.type,
    capacity: Math.max(1, Math.min(50, Number(cohort.capacity) || 10)),
    enrolledCount: Math.max(0, Math.min(50, Number(cohort.enrolledCount) || cohort.studentIds.length)),
    waitlistEnabled: Boolean(cohort.waitlistEnabled),
    scheduleDays: cohort.scheduleDays.slice(0, 7),
    scheduleTimeMmt: cohort.scheduleTimeMmt.slice(0, 20),
    durationMinutes: Math.max(15, Math.min(360, Number(cohort.durationMinutes) || 90)),
    startDate: cohort.startDate.slice(0, 20),
    endDate: cohort.endDate.slice(0, 20),
    meetingUrl: (cohort.meetingUrl || '').slice(0, 500),
    joinCode: cleanCode,
    joinCodeActive: Boolean(cohort.joinCodeActive),
    joinCodeExpiresAt: (cohort.joinCodeExpiresAt || '').slice(0, 40),
    lessonNotes: (cohort.lessonNotes || '').slice(0, 3000),
    status: cohort.status,
    published: Boolean(cohort.published),
    createdAt: cohort.createdAt || now,
    updatedAt: now,
  };

  const joinCodePayload: JoinCode = {
    code: cleanCode,
    classId: cleanId,
    className: classPayload.name,
    levelId: classPayload.levelId,
    courseId: classPayload.courseId,
    teacherIds: classPayload.teacherIds,
    active: classPayload.joinCodeActive,
    expiresAt: classPayload.joinCodeExpiresAt || '',
    usedCount: classPayload.enrolledCount,
    maxUses: 50,
    createdAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'classes', cleanId), classPayload);
  batch.set(doc(db, 'joinCodes', cleanCode), joinCodePayload);
  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'CLASS_SAVED',
      'class',
      cleanId,
      '',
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

  // Deactivate old code
  if (oldCode) {
    batch.set(
      doc(db, 'joinCodes', oldCode),
      {
        code: oldCode,
        classId: cohort.id,
        className: cohort.name,
        levelId: cohort.levelId,
        courseId: cohort.courseId,
        teacherIds: cohort.teacherIds,
        active: false,
        usedCount: cohort.enrolledCount,
        maxUses: 50,
        createdAt: now,
      } satisfies JoinCode
    );
  }

  // Create new active code
  batch.set(
    doc(db, 'joinCodes', newCode),
    {
      code: newCode,
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      courseId: cohort.courseId,
      teacherIds: cohort.teacherIds,
      active: true,
      expiresAt: cohort.joinCodeExpiresAt || '',
      usedCount: 0,
      maxUses: 50,
      createdAt: now,
    } satisfies JoinCode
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

/**
 * Redeem a class join code (works for both 'pending' users unlocking Student portal
 * AND existing students joining an additional class). Enforces capacity + waitlist!
 */
export async function redeemJoinCode(
  rawCode: string,
  user: UserProfile
): Promise<{ status: 'Active' | 'Waitlisted'; className: string; levelId: string }> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (code.length < 4) {
    throw new Error('Please enter a valid join code (e.g. B2-EVE-4M9P).');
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
    throw new Error('This join code is invalid or has expired. Ask Teacher Hein for a fresh code.');
  }

  if (joinCodeDoc.expiresAt && joinCodeDoc.expiresAt < getMyanmarTodayIso()) {
    throw new Error('This join code has expired. Please contact Heinfinity English.');
  }

  if (joinCodeDoc.usedCount >= joinCodeDoc.maxUses) {
    throw new Error('This join code has reached its maximum number of uses.');
  }

  const now = new Date().toISOString();
  const enrId = sanitizeId(`enr_${user.uid}_${joinCodeDoc.classId}`);
  const batch = writeBatch(db);

  // If user is currently 'pending', upgrade to 'student' using the valid joinCode and lock activeLevelIds to the joinCode's levelId
  if (user.role === 'pending') {
    batch.update(doc(db, 'users', user.uid), {
      role: 'student',
      status: 'Active',
      joinedWithCode: code,
      activeLevelIds: [joinCodeDoc.levelId],
      levelHistory: [joinCodeDoc.levelId],
      updatedAt: now,
    });
  }

  // Try checking class capacity if already accessible; otherwise default Active & let rules validate
  let isFull = false;
  let existingStudentIds: string[] = [];
  let existingEnrolledCount = 0;
  try {
    const clsSnap = await getDoc(doc(db, 'classes', joinCodeDoc.classId));
    if (clsSnap.exists()) {
      const cls = clsSnap.data() as ClassCohort;
      existingStudentIds = cls.studentIds || [];
      existingEnrolledCount = cls.enrolledCount || existingStudentIds.length;
      if (existingStudentIds.includes(user.uid)) {
        return { status: 'Active', className: joinCodeDoc.className, levelId: joinCodeDoc.levelId };
      }
      isFull = existingEnrolledCount >= cls.capacity;
    }
  } catch {
    // Non-enrolled student can't read class doc before joining; check via usedCount fallback
    isFull = false;
  }

  const enrollmentStatus: 'Active' | 'Waitlisted' = isFull ? 'Waitlisted' : 'Active';

  const enrollmentPayload: Enrollment = {
    id: enrId,
    studentId: user.uid,
    studentName: user.displayName.slice(0, 120),
    studentEmail: user.email.slice(0, 200),
    classId: joinCodeDoc.classId,
    className: joinCodeDoc.className,
    levelId: joinCodeDoc.levelId,
    teacherIds: joinCodeDoc.teacherIds,
    startDate: getMyanmarTodayIso(),
    pricePlan: 'Join Code Enrollment',
    status: enrollmentStatus,
    joinCodeUsed: code,
    createdAt: now,
    updatedAt: now,
  };

  batch.set(doc(db, 'enrollments', enrId), enrollmentPayload);
  batch.update(doc(db, 'joinCodes', code), { usedCount: joinCodeDoc.usedCount + 1 });

  if (isFull) {
    const wlId = makeId('wl');
    const wlEntry: WaitlistEntry = {
      id: wlId,
      classId: joinCodeDoc.classId,
      className: joinCodeDoc.className,
      studentId: user.uid,
      studentName: user.displayName.slice(0, 120),
      studentEmail: user.email.slice(0, 200),
      position: existingEnrolledCount + 1,
      status: 'Waiting',
      createdAt: now,
    };
    batch.set(doc(db, 'waitlist', wlId), wlEntry);
  } else if (existingStudentIds.length > 0 || user.role !== 'pending') {
    // When class was readable and has space, atomically append student to class roster
    try {
      const clsSnap = await getDoc(doc(db, 'classes', joinCodeDoc.classId));
      if (clsSnap.exists()) {
        const cls = clsSnap.data() as ClassCohort;
        if (!cls.studentIds.includes(user.uid) && cls.enrolledCount < cls.capacity) {
          batch.update(doc(db, 'classes', joinCodeDoc.classId), {
            studentIds: [...cls.studentIds, user.uid],
            enrolledCount: cls.enrolledCount + 1,
            updatedAt: now,
          });
        }
      }
    } catch {
      // Admin approval / sync handles roster mirror if class wasn't pre-readable
    }
  }

  try {
    await batch.commit();
    await writeAuditLog(
      { uid: user.uid, email: user.email, role: 'student' },
      'JOIN_CODE_REDEEMED',
      'enrollment',
      enrId,
      '',
      `${user.displayName} joined ${joinCodeDoc.className} via ${code} (${enrollmentStatus})`
    );
    return { status: enrollmentStatus, className: joinCodeDoc.className, levelId: joinCodeDoc.levelId };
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
  const now = new Date().toISOString();
  const isFull = cohort.enrolledCount >= cohort.capacity && options.status === 'Active';
  const finalStatus: EnrollmentStatus =
    isFull && cohort.waitlistEnabled ? 'Waitlisted' : options.status;

  const enrId = makeId('enr');
  const enrollment: Enrollment = {
    id: enrId,
    studentId: student.uid,
    studentName: student.displayName.slice(0, 120),
    studentEmail: student.email.slice(0, 200),
    guardianUid: student.guardianUid || '',
    classId: cohort.id,
    className: cohort.name,
    levelId: cohort.levelId,
    teacherIds: cohort.teacherIds,
    startDate: getMyanmarTodayIso(),
    pricePlan: options.pricePlan.slice(0, 80),
    priceMmk: Math.max(0, options.priceMmk),
    discountMmk: Math.max(0, options.discountMmk),
    hoursTotal: options.hoursTotal || 0,
    hoursRemaining: options.hoursTotal || 0,
    status: finalStatus,
    notes: (options.notes || '').slice(0, 1000),
    createdAt: now,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'enrollments', enrId), enrollment);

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
    batch.set(doc(db, 'waitlist', wlId), wl);
  } else if (finalStatus === 'Active' && !cohort.studentIds.includes(student.uid)) {
    const nextStudents = [...cohort.studentIds, student.uid].slice(0, 50);
    const nextGuardians =
      student.guardianUid && !(cohort.guardianIds || []).includes(student.guardianUid)
        ? [...(cohort.guardianIds || []), student.guardianUid].slice(0, 50)
        : cohort.guardianIds || [];
    batch.update(doc(db, 'classes', cohort.id), {
      studentIds: nextStudents,
      guardianIds: nextGuardians,
      enrolledCount: nextStudents.length,
      updatedAt: now,
    });
  }

  // Update student's activeLevelIds and levelHistory when Owner/Admin enrolls them
  if (finalStatus === 'Active') {
    const nextActiveLevels = Array.from(
      new Set([...(student.activeLevelIds || student.levelHistory || []), cohort.levelId])
    ).slice(0, 12);
    const nextLevelHistory = Array.from(
      new Set([...(student.levelHistory || []), cohort.levelId])
    ).slice(0, 12);
    batch.update(doc(db, 'users', student.uid), {
      activeLevelIds: nextActiveLevels,
      levelHistory: nextLevelHistory,
      status: 'Active',
      updatedAt: now,
    });
  }

  let createdInvoice: Invoice | undefined;
  const shouldCreateInvoice = options.autoCreateInvoice !== false && options.priceMmk > 0 && finalStatus !== 'Waitlisted';
  if (shouldCreateInvoice) {
    const invId = makeId('inv');
    const subtotal = Math.max(0, Math.round(options.priceMmk));
    const discount = Math.min(subtotal, Math.max(0, Math.round(options.discountMmk)));
    const total = Math.max(0, subtotal - discount);
    const todayIso = getMyanmarTodayIso();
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
    batch.set(doc(db, 'invoices', invId), createdInvoice);
  }

  try {
    await batch.commit();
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
  const enrId = makeId('enr');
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
    pricePlan: 'Waitlist Seat Offer',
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

export async function saveLessonItem(item: LessonItem): Promise<void> {
  const cleanId = sanitizeId(item.id || makeId('li'));
  const payload: LessonItem = {
    id: cleanId,
    levelId: sanitizeId(item.levelId),
    unitNumber: Math.max(1, Math.min(50, Number(item.unitNumber) || 1)),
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
    ...(item.topic ? { topic: item.topic.trim().slice(0, 100) } : {}),
    ...(item.assignedStudentIds && item.assignedStudentIds.length > 0
      ? { assignedStudentIds: item.assignedStudentIds.slice(0, 50) }
      : {}),
  };
  try {
    await setDoc(doc(db, 'lessonItems', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `lessonItems/${cleanId}`);
  }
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
  const zone = normalizeTimeZone(session.createdInTimeZone || schoolTimeZone);
  const utcRange =
    session.startAtUtc && session.endAtUtc
      ? {
          startAtUtc: session.startAtUtc,
          endAtUtc: session.endAtUtc,
          createdInTimeZone: zone,
        }
      : computeSessionUtcRange(
          session.date,
          session.startTimeMmt,
          session.endTimeMmt,
          Math.round((session.durationHours || 1.5) * 60),
          zone
        );

  const payload: ClassSession = {
    ...session,
    id: cleanId,
    classId: sanitizeId(session.classId),
    className: session.className.slice(0, 140),
    levelId: sanitizeId(session.levelId),
    teacherIds: session.teacherIds.slice(0, 5),
    studentIds: session.studentIds.slice(0, 50),
    guardianIds: (session.guardianIds || []).slice(0, 50),
    startAtUtc: utcRange.startAtUtc,
    endAtUtc: utcRange.endAtUtc,
    createdInTimeZone: utcRange.createdInTimeZone,
    topic: session.topic.slice(0, 200),
    meetingUrl: (session.meetingUrl || '').slice(0, 500),
    lessonNotes: (session.lessonNotes || '').slice(0, 2000),
  };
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
 */
export async function recordStudentJoinAttendance(
  session: ClassSession,
  student: UserProfile
): Promise<AttendanceRecord> {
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
    handleFirestoreError(error, OperationType.CREATE, `attendance/${docId}`);
  }
}

/**
 * Section H: Teacher confirms/edits attendance and automatically deducts hour-package balance once.
 */
export async function saveTeacherAttendance(params: {
  session: ClassSession;
  student: { uid: string; displayName: string; guardianUid?: string };
  status: AttendanceStatus;
  existingRecord?: AttendanceRecord;
  enrollment?: Enrollment;
}): Promise<AttendanceRecord> {
  const { session, student, status, existingRecord, enrollment } = params;
  const docId = sanitizeId(`${session.id}_${student.uid}`);
  const now = new Date().toISOString();

  const shouldDeductHours =
    Boolean(enrollment && (enrollment.hoursTotal || 0) > 0 && (enrollment.hoursRemaining || 0) > 0) &&
    (status === 'Present' || status === 'Late') &&
    !existingRecord?.hoursDeducted;

  const record: AttendanceRecord = {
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
    updatedAt: now,
  };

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
  const payload: GeneralSettings = {
    ...settings,
    allowedPracticeDomains: (settings.allowedPracticeDomains || []).slice(0, 30),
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
      );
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
  className?: string;
  countsTowardGrade?: boolean;
}): Promise<{ attempt: QuizAttempt; grade?: Grade }> {
  const now = new Date().toISOString();
  const attemptId = makeId('qa');
  const attempt: QuizAttempt = {
    ...params.attempt,
    id: attemptId,
    quizId: sanitizeId(params.attempt.quizId),
    quizTitle: params.attempt.quizTitle.slice(0, 180),
    studentId: sanitizeId(params.attempt.studentId),
    studentName: params.attempt.studentName.slice(0, 120),
    guardianUid: params.attempt.guardianUid || '',
    classId: params.attempt.classId ? sanitizeId(params.attempt.classId) : 'general',
    levelId: sanitizeId(params.attempt.levelId),
    teacherIds: (params.attempt.teacherIds || []).slice(0, 5),
    answers: params.attempt.answers.slice(0, 100),
    scorePct: Math.max(0, Math.min(100, Math.round(params.attempt.scorePct))),
    timeTakenSeconds: Math.max(0, Math.round(params.attempt.timeTakenSeconds)),
    submittedAt: now,
  };

  const cleanAttempt = stripUndefinedDeep(attempt);
  const batch = writeBatch(db);
  batch.set(doc(db, 'quizAttempts', attemptId), cleanAttempt);

  let grade: Grade | undefined;
  // Section 10 rule: students may NOT create grades with assessmentType in ['Progress Test', 'Midterm', 'Final'] or category != 'continuous'.
  // Progress Test, Midterm, and Final grades count only after teacher/admin confirmation.
  const shouldRecordGrade = attempt.mode !== 'test' && Boolean(params.countsTowardGrade);
  if (shouldRecordGrade) {
    const gradeId = makeId('grd');
    grade = {
      id: gradeId,
      studentId: attempt.studentId,
      studentName: attempt.studentName,
      guardianUid: attempt.guardianUid || '',
      classId: attempt.classId || 'general',
      className: (params.className || '').slice(0, 140),
      levelId: attempt.levelId,
      teacherIds: attempt.teacherIds || [],
      category: 'continuous',
      assessmentType: 'Auto Quiz',
      title: attempt.quizTitle,
      score: attempt.score,
      maxScore: attempt.maxScore,
      scorePct: attempt.scorePct,
      recordedBy: attempt.studentId,
      recordedAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'grades', gradeId), grade);
  }

  try {
    await batch.commit();
    return { attempt, grade };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `quizAttempts/${attemptId}`);
  }
}

/**
 * Student homework/writing/speaking/short-answer submission.
 * Strictly omits score & approvedFeedback keys per Firestore rules.
 */
export async function createSubmission(
  sub: Omit<
    Submission,
    'id' | 'status' | 'score' | 'approvedFeedback' | 'markedBy' | 'gradedAt' | 'rubricScores' | 'submittedAt'
  >
): Promise<Submission> {
  const id = makeId('sub');
  const now = new Date().toISOString();
  const payload: Submission = {
    id,
    studentId: sanitizeId(sub.studentId),
    studentName: sub.studentName.slice(0, 120),
    guardianUid: sub.guardianUid || '',
    classId: sanitizeId(sub.classId || 'general'),
    className: (sub.className || 'General').slice(0, 140),
    levelId: sanitizeId(sub.levelId),
    teacherIds: sub.teacherIds.slice(0, 5),
    assessmentType: sub.assessmentType,
    title: sub.title.trim().slice(0, 180),
    contentText: (sub.contentText || '').trim().slice(0, 10000),
    wordCount: Math.max(0, Number(sub.wordCount) || 0),
    linkUrl: (sub.linkUrl || '').trim().slice(0, 250000),
    status: 'Submitted',
    rubricType: sub.rubricType || (sub.assessmentType === 'Speaking' ? 'speaking' : 'writing'),
    maxScore: Math.max(1, Math.min(500, Number(sub.maxScore) || 20)),
    ...(sub.quizId ? { quizId: sanitizeId(sub.quizId) } : {}),
    ...(sub.questionId ? { questionId: sanitizeId(sub.questionId) } : {}),
    ...(typeof sub.unitNumber === 'number' ? { unitNumber: sub.unitNumber } : {}),
    ...(sub.lessonCode ? { lessonCode: sub.lessonCode.slice(0, 64) } : {}),
    ...(typeof sub.isOptional === 'boolean' ? { isOptional: sub.isOptional } : {}),
    submittedAt: now,
  };
  try {
    await setDoc(doc(db, 'submissions', id), stripUndefinedDeep(payload));
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `submissions/${id}`);
  }
}

/**
 * Teacher approves & publishes a marked submission (with teacher-edited feedback & rubric scores).
 * Automatically writes a corresponding Gradebook entry + AuditLog.
 */
export async function gradeSubmission(params: {
  submission: Submission;
  rubricScores?: Record<string, number>;
  score: number;
  maxScore: number;
  approvedFeedback: string;
  actor: { uid: string; email: string; role: string };
}): Promise<{ updatedSubmission: Submission; grade: Grade }> {
  const { submission, rubricScores, score, maxScore, approvedFeedback, actor } = params;
  const now = new Date().toISOString();
  const safeMax = Math.max(1, Math.min(100, Number(maxScore) || 20));
  const safeScore = Math.max(0, Math.min(safeMax, Number(score) || 0));
  const scorePct = Math.round((safeScore / safeMax) * 100);
  const cleanFeedback = approvedFeedback.trim().slice(0, 4000);

  const updatedSubmission: Submission = {
    ...submission,
    status: 'Graded',
    rubricScores: rubricScores || {},
    score: safeScore,
    maxScore: safeMax,
    approvedFeedback: cleanFeedback,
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
  batch.update(doc(db, 'submissions', submission.id), {
    status: 'Graded',
    rubricType: submission.rubricType || 'writing',
    rubricScores: rubricScores || {},
    score: safeScore,
    maxScore: safeMax,
    approvedFeedback: cleanFeedback,
    markedBy: actor.uid,
    gradedAt: now,
  });
  batch.set(doc(db, 'grades', gradeId), grade);

  // Send in-app notification to the student when their Writing/Speaking answer is marked
  const notifId = makeId('notif');
  const notif: AppNotification = {
    id: notifId,
    recipientUid: sanitizeId(submission.studentId),
    type: 'grade_posted',
    title: `${submission.assessmentType} marked: ${scorePct}%`,
    body: `${submission.title} received ${safeScore}/${safeMax} (${scorePct}%). ${cleanFeedback.slice(0, 220)}`,
    linkPath: '/app?tab=results',
    read: false,
    createdAt: now,
  };
  batch.set(doc(db, 'notifications', notifId), notif);

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'SUBMISSION_GRADED',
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
  },
  actor: { uid: string; email: string; role: string }
): Promise<Invoice> {
  const id = makeId('inv');
  const now = new Date().toISOString();
  const payload: Invoice = {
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
    totalMmk: Math.max(0, Math.round(params.invoice.totalMmk)),
    paidAmountMmk: Math.max(0, Math.round(params.invoice.paidAmountMmk)),
    dueDate: params.invoice.dueDate.slice(0, 20),
    notes: (params.invoice.notes || '').trim().slice(0, 1000),
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  };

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

  try {
    await batch.commit();
    await writeAuditLog(
      actor,
      'INVOICE_CREATED',
      'invoice',
      id,
      '',
      `${payload.invoiceNumber} · ${payload.studentName} · ${payload.totalMmk.toLocaleString()} Ks (${payload.status})`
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
  note?: string;
}): Promise<PaymentProof> {
  const { invoice, method, amountMmk, transactionId, paymentDate, proofUrl, note } = params;
  const payId = makeId('pay');
  const now = new Date().toISOString();
  const payload: PaymentProof = {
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
    proofUrl: (proofUrl || '').trim().slice(0, 200000),
    note: (note || '').trim().slice(0, 600),
    status: 'Pending',
    createdAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'payments', payId), payload);
  batch.update(doc(db, 'invoices', invoice.id), {
    status: 'Proof submitted',
    latestPaymentId: payId,
    updatedAt: now,
  });

  try {
    await batch.commit();
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `payments/${payId}`);
  }
}

/**
 * Admin/Owner verifies a payment proof:
 * 1) Payment status -> Verified + official receipt number
 * 2) Invoice paidAmountMmk updated, status -> Paid (or Partially paid), receiptNumber set
 * 3) If linked enrollment is 'Pending payment', auto-activates to 'Active' and adds student to class roster
 * 4) Writes mandatory AuditLog entry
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
    invoice.receiptNumber || generateNextReceiptNumber(existingInvoices, receiptPrefix || 'HE-REC-2026');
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
  const id = sanitizeId(leadInput.id || makeId('lead'));
  const now = new Date().toISOString();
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
      id: sanitizeId(`sess_${cohort.id}_${iso.replace(/-/g, '')}`),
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
  const payload: DirectMessage = {
    ...msgInput,
    id,
    threadId: msgInput.threadId.slice(0, 128),
    studentId: sanitizeId(msgInput.studentId),
    studentName: msgInput.studentName.trim().slice(0, 120),
    senderUid: sanitizeId(msgInput.senderUid),
    senderName: msgInput.senderName.trim().slice(0, 120),
    body: msgInput.body.trim().slice(0, 3000),
    readBy: [sanitizeId(msgInput.senderUid)],
    createdAt: now,
  };
  try {
    await setDoc(doc(db, 'messages', id), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${id}`);
  }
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
    }

    studentIds.add(stuUid);
    const enrId = makeId('enr');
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
  const finalCohort: ClassCohort = stripUndefinedDeep({
    ...payload.cohort,
    id: classId,
    name: payload.cohort.name.trim().slice(0, 140),
    joinCode: cleanJoinCode,
    studentIds: finalStudentIds,
    enrolledCount: finalStudentIds.length,
    topics: (payload.cohort.topics || []).slice(0, 40),
    linkedPracticeSetIds: (payload.cohort.linkedPracticeSetIds || []).slice(0, 150),
    skippedDates: (payload.cohort.skippedDates || []).slice(0, 60),
    updatedAt: now,
    createdAt: payload.cohort.createdAt || now,
  });

  const joinCodeDoc: JoinCode = stripUndefinedDeep({
    code: cleanJoinCode,
    classId,
    className: finalCohort.name,
    levelId: finalCohort.levelId,
    courseId: finalCohort.courseId,
    teacherIds: finalCohort.teacherIds,
    active: finalCohort.joinCodeActive,
    expiresAt: finalCohort.joinCodeExpiresAt,
    usedCount: finalCohort.enrolledCount,
    maxUses: Math.max(50, finalCohort.capacity * 2),
    createdAt: now,
  });

  ops.push({ col: 'classes', id: classId, data: finalCohort });
  ops.push({ col: 'joinCodes', id: cleanJoinCode, data: joinCodeDoc });

  const savedSessions: ClassSession[] = payload.sessions.map((s, idx) => {
    const sid = sanitizeId(
      s.id && !s.id.startsWith('wiz_sess_') ? s.id : `${classId}_sess_${idx + 1}`
    );
    const sessionDoc: ClassSession = stripUndefinedDeep({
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
  const cleanId = sanitizeId(lesson.id || makeId('cl'));
  const now = new Date().toISOString();
  const payload: ContentLessonDoc = {
    ...lesson,
    id: cleanId,
    nodeType: 'lesson',
    levelId: sanitizeId(lesson.levelId || 'B2'),
    courseId: sanitizeId(lesson.courseId || 'course_b2'),
    unitNumber: Math.max(1, Math.min(50, Number(lesson.unitNumber) || 1)),
    title: (lesson.title || 'Untitled lesson').trim().slice(0, 180),
    summary: (lesson.summary || '').slice(0, 600),
    skill: lesson.skill || 'Mixed',
    order: Math.max(0, Number(lesson.order) || 1),
    status: lesson.status || 'draft',
    templateName: (lesson.templateName || '').slice(0, 120),
    blocks: (lesson.blocks || []).slice(0, 60).map((b, idx) => ({ ...b, order: idx + 1 })),
    visibilityScope: lesson.visibilityScope || 'all_level',
    assignedClassIds: (lesson.assignedClassIds || []).slice(0, 30),
    assignedStudentIds: (lesson.assignedStudentIds || []).slice(0, 80),
    releaseAt: (lesson.releaseAt || '').slice(0, 40),
    dueAt: (lesson.dueAt || '').slice(0, 40),
    closeAt: (lesson.closeAt || '').slice(0, 40),
    points: Math.max(0, Math.min(500, Number(lesson.points) || 0)),
    attemptsAllowed: Math.max(0, Math.min(50, Number(lesson.attemptsAllowed) || 0)),
    prerequisiteItemId: (lesson.prerequisiteItemId || '').slice(0, 128),
    prerequisiteLabel: (lesson.prerequisiteLabel || '').slice(0, 200),
    prerequisiteMinPct: Math.max(0, Math.min(100, Number(lesson.prerequisiteMinPct) || 0)),
    prerequisiteOverrides: lesson.prerequisiteOverrides || {},
    differentiationGroup: (lesson.differentiationGroup || '').slice(0, 80),
    completionRequirement: lesson.completionRequirement || 'view',
    completionMinPct: Math.max(0, Math.min(100, Number(lesson.completionMinPct) || 0)),
    tags: (lesson.tags || []).slice(0, 20).map((t) => t.trim().slice(0, 50)).filter(Boolean),
    authorUid: sanitizeId(lesson.authorUid || actor.uid),
    authorName: (lesson.authorName || (actor.role === 'owner' ? 'Teacher Hein' : actor.email)).slice(0, 120),
    teacherIds: (lesson.teacherIds && lesson.teacherIds.length > 0 ? lesson.teacherIds : [actor.uid]).slice(0, 10),
    locked: Boolean(lesson.locked),
    approvalComment: (lesson.approvalComment || '').slice(0, 600),
    createdAt: lesson.createdAt || now,
    updatedAt: now,
  };

  const cleanPayload = stripUndefinedDeep(payload);
  try {
    await setDoc(doc(db, 'contentTree', cleanId), cleanPayload);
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
  const payload: StudentMasteryDoc = {
    id: cleanId,
    studentId: cleanId,
    studentName: (mastery.studentName || 'Student').slice(0, 120),
    nickname: (mastery.nickname || '').slice(0, 40),
    guardianUid: mastery.guardianUid ? sanitizeId(mastery.guardianUid) : '',
    classId: mastery.classId ? sanitizeId(mastery.classId) : 'general',
    levelId: sanitizeId(mastery.levelId || 'B2'),
    teacherIds: (mastery.teacherIds || []).slice(0, 5),
    xp: Math.max(0, Math.round(Number(mastery.xp) || 0)),
    streakDays: Math.max(0, Math.min(365, Math.round(Number(mastery.streakDays) || 0))),
    lastPractisedDate: (mastery.lastPractisedDate || '').slice(0, 20),
    practisedDates: (mastery.practisedDates || []).slice(-60),
    weeklyMinutes: Math.max(0, Math.round(Number(mastery.weeklyMinutes) || 0)),
    badges: (mastery.badges || []).slice(0, 24),
    byUnit: mastery.byUnit || {},
    bySkill: mastery.bySkill || {},
    byTag: mastery.byTag || {},
    ...(mastery.isDemoPart7 ? { isDemoPart7: true } : {}),
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'studentMastery', cleanId), payload);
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






