import { doc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/config';
import {
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  LessonBlock,
  LessonItem,
  Quiz,
  StudioAssessment,
  UserProfile,
} from '../types/hq';
import { evaluateBlockVisibilityForStudent } from './contentStudio';
import {
  checkGoogleFileSharing,
  GoogleShareCheckResult,
  isGoogleDriveOrSlidesUrl,
  sanitizeId,
} from './myanmar';
import {
  convertLessonItemToBlock,
  saveClassLesson,
  saveContentLesson,
  saveLessonItem,
} from '../services/firestoreService';

export type MaterialSourceCollection =
  | 'classLessons'
  | 'contentTree'
  | 'lessonItems'
  | 'sessions.lessonNotes'
  | 'classes.lessonNotes'
  | 'quizzes'
  | 'assessments';

export interface InventoryMaterialItem {
  id: string;
  sourceCollection: MaterialSourceCollection;
  sourceDocId: string;
  blockId?: string;
  title: string;
  type: string;
  url?: string;
  classId?: string;
  className: string;
  levelId: string;
  sessionId?: string;
  sessionLabel: string;
  lessonCode: string;
  unitNumber?: number;
  visibilitySetting: string;
  status: string;
  isDraftByStaff: boolean;
  authorLabel?: string;
  totalClassStudents: number;
  visibleStudentCount: number;
  canStudentSee: boolean;
  hiddenReasons: string[];
  googleShareStatus?: GoogleShareCheckResult['status'] | 'unchecked';
  needsSyncToClassLesson: boolean;
  suggestedClassId?: string;
  suggestedClassName?: string;
  suggestedSessionId?: string;
  suggestedSessionLabel?: string;
  suggestedLessonCode?: string;
  rawLessonItem?: LessonItem;
  rawContentLesson?: ContentLessonDoc;
  rawClassLesson?: ClassLessonDoc;
  rawSession?: ClassSession;
  rawCohort?: ClassCohort;
  rawBlock?: LessonBlock;
}

export interface InventorySummary {
  totalFound: number;
  visibleCount: number;
  hiddenCount: number;
  draftCount: number;
  needsSyncCount: number;
  googlePrivateCount: number;
  bySource: Record<MaterialSourceCollection, number>;
  reasonCounts: Record<string, number>;
  items: InventoryMaterialItem[];
}

export interface SyncReportRow {
  itemId: string;
  title: string;
  sourceCollection: MaterialSourceCollection;
  className: string;
  sessionLabel: string;
  lessonCode: string;
  action: 'linked' | 'skipped';
  reason: string;
}

export interface SyncExistingMaterialsResult {
  linked: SyncReportRow[];
  skipped: SyncReportRow[];
  publishedDrafts: number;
  backfilledStudentDocs: number;
  completedAt: string;
}

function normalizeUrl(url?: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

function normalizeTitle(title?: string): string {
  return (title || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isFutureIsoDate(raw?: string): boolean {
  const val = (raw || '').trim();
  if (!val) return false;
  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(val)
      ? `${val}T00:00:00+06:30`
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(val)
        ? `${val}:00+06:30`
        : val;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) && ms > Date.now();
}

function isBlockAlreadyInClassLesson(
  cl: ClassLessonDoc | undefined,
  opts: { sourceItemId?: string; url?: string; title?: string; type?: string }
): boolean {
  if (!cl || !Array.isArray(cl.blocks)) return false;
  const nUrl = normalizeUrl(opts.url);
  const nTitle = normalizeTitle(opts.title);
  return cl.blocks.some((b) => {
    if (opts.sourceItemId && (b.sourceItemId === opts.sourceItemId || b.id === sanitizeId(`blk_li_${opts.sourceItemId}`))) {
      return true;
    }
    if (nUrl && normalizeUrl(b.url) === nUrl) return true;
    if (!nUrl && nTitle && normalizeTitle(b.title) === nTitle && (!opts.type || b.type === opts.type)) {
      return true;
    }
    return false;
  });
}

function findBestSessionForMaterial(
  cohortSessions: ClassSession[],
  opts: { sessionId?: string; lessonCode?: string; unitNumber?: number }
): ClassSession | undefined {
  if (cohortSessions.length === 0) return undefined;
  if (opts.lessonCode) {
    const upper = opts.lessonCode.toUpperCase();
    const byCode = cohortSessions.find((s) => (s.lessonCode || '').toUpperCase() === upper);
    if (byCode) return byCode;
    if (opts.sessionId) {
      const exactUnassigned = cohortSessions.find(
        (s) => s.id === opts.sessionId && (!s.lessonCode || s.lessonCode.toUpperCase() === upper)
      );
      if (exactUnassigned) return exactUnassigned;
    }
    return undefined;
  }
  if (opts.sessionId) {
    const exact = cohortSessions.find((s) => s.id === opts.sessionId);
    if (exact) return exact;
  }
  if (typeof opts.unitNumber === 'number' && opts.unitNumber > 0) {
    const byUnit = cohortSessions.find((s) => Number(s.unitNumber || 0) === opts.unitNumber);
    if (byUnit) return byUnit;
  }
  return cohortSessions[0];
}

export function scanAllMaterialsInventory(params: {
  classes: ClassCohort[];
  sessions: ClassSession[];
  classLessons: ClassLessonDoc[];
  contentLessons: ContentLessonDoc[];
  lessonItems: LessonItem[];
  quizzes: Quiz[];
  assessments: StudioAssessment[];
  users: UserProfile[];
  googleShareCache?: Record<string, GoogleShareCheckResult>;
}): InventorySummary {
  const {
    classes,
    sessions,
    classLessons,
    contentLessons,
    lessonItems,
    quizzes,
    assessments,
    users,
    googleShareCache = {},
  } = params;

  const items: InventoryMaterialItem[] = [];
  const activeClasses = classes.filter((c) => c.status !== 'Archived');
  const classById = new Map(classes.map((c) => [c.id, c]));
  const userById = new Map(users.map((u) => [u.uid, u]));
  const sessionsByClass = new Map<string, ClassSession[]>();

  sessions
    .filter((s) => s.status !== 'Cancelled')
    .sort((a, b) => (a.sessionNumber || 0) - (b.sessionNumber || 0) || a.date.localeCompare(b.date))
    .forEach((s) => {
      const arr = sessionsByClass.get(s.classId) || [];
      arr.push(s);
      sessionsByClass.set(s.classId, arr);
    });

  const getCohortStudents = (cohort?: ClassCohort): UserProfile[] => {
    if (!cohort) return [];
    return (cohort.studentIds || [])
      .map((uid) => userById.get(uid))
      .filter((u): u is UserProfile => Boolean(u));
  };

  // 1. Scan classLessons & their blocks
  for (const cl of classLessons) {
    const cohort = classById.get(cl.classId);
    const cohortSessions = sessionsByClass.get(cl.classId) || [];
    const matchedSession = findBestSessionForMaterial(cohortSessions, {
      sessionId: cl.sessionId,
      lessonCode: cl.lessonCode,
      unitNumber: cl.unitNumber,
    });
    const students = getCohortStudents(cohort);
    const rosterMismatch =
      Boolean(cohort) &&
      (cohort!.studentIds || []).some((uid) => !(cl.studentIds || []).includes(uid));

    const blocks = (cl.blocks || []).filter((b) => b.type !== 'divider');
    if (blocks.length === 0) {
      items.push({
        id: `cl_${cl.id}_empty`,
        sourceCollection: 'classLessons',
        sourceDocId: cl.id,
        title: `${cl.title} (no material blocks yet)`,
        type: 'Class lesson',
        classId: cl.classId,
        className: cohort?.name || cl.className || 'Unknown class',
        levelId: cl.levelId,
        sessionId: matchedSession?.id || cl.sessionId,
        sessionLabel: matchedSession
          ? `Session #${matchedSession.sessionNumber || '?'} (${matchedSession.date})`
          : cl.sessionNumber
            ? `Session #${cl.sessionNumber}`
            : 'No session linked',
        lessonCode: cl.lessonCode || cl.masterLessonId || '',
        unitNumber: cl.unitNumber,
        visibilitySetting: cl.isCustomised ? 'Customised for class' : 'Using master',
        status: 'published',
        isDraftByStaff: false,
        totalClassStudents: cohort?.studentIds?.length || 0,
        visibleStudentCount: 0,
        canStudentSee: false,
        hiddenReasons: ['Class lesson has 0 material blocks added yet'],
        needsSyncToClassLesson: rosterMismatch,
        suggestedClassId: cl.classId,
        suggestedClassName: cohort?.name || cl.className,
        suggestedSessionId: matchedSession?.id,
        suggestedLessonCode: cl.lessonCode,
        rawClassLesson: cl,
      });
      continue;
    }

    for (const blk of blocks) {
      const reasons: string[] = [];
      const visWindow = blk.visibilityWindow || 'always';
      const isTeacherNote = blk.type === 'teacher_note';
      const shareCheck = blk.url && isGoogleDriveOrSlidesUrl(blk.url) ? googleShareCache[blk.url] : undefined;

      if (!cohort) {
        reasons.push('Not linked to an existing class');
      } else if (
        cl.levelId &&
        cohort.levelId &&
        cl.levelId.toUpperCase() !== cohort.levelId.toUpperCase()
      ) {
        reasons.push(`Wrong levelId (${cl.levelId} vs class ${cohort.levelId})`);
      }

      if (rosterMismatch) {
        reasons.push('Class lesson studentIds is missing newly enrolled students (blocked by firestore.rules)');
      }

      if (isTeacherNote) {
        reasons.push('Teacher note — staff only (strictly hidden from students)');
      } else if (visWindow === 'hidden') {
        reasons.push('Block visibility is set to Hidden from students');
      } else if (blk.assignTo === 'chosen_students' && (!blk.assignedStudentIds || blk.assignedStudentIds.length === 0)) {
        reasons.push('Assigned to chosen students only, but 0 students selected');
      }

      if (shareCheck?.status === 'private') {
        reasons.push("Google file is private — set sharing to 'Anyone with the link can view'");
      } else if (shareCheck?.status === 'not_found') {
        reasons.push('Google file URL returned 404 (not found)');
      }

      let visibleStudentCount = 0;
      const totalStudents = cohort?.studentIds?.length || 0;
      if (!isTeacherNote && cohort && totalStudents > 0) {
        for (const uid of cohort.studentIds) {
          const stu = userById.get(uid);
          const ev = evaluateBlockVisibilityForStudent({
            block: blk,
            session: matchedSession || null,
            studentUid: uid,
            studentTimeZone: stu?.timeZone || 'Asia/Yangon',
          });
          if (ev.visibleNow && !rosterMismatch && shareCheck?.status !== 'private') {
            visibleStudentCount += 1;
          } else if (ev.assignedToStudent && !ev.visibleNow && ev.lockedMessage && !reasons.includes(ev.lockedMessage)) {
            reasons.push(ev.lockedMessage);
          }
        }
      } else if (!isTeacherNote && totalStudents === 0) {
        reasons.push('Class has 0 enrolled students');
      }

      const canSee =
        !isTeacherNote &&
        reasons.length === 0 &&
        (totalStudents === 0 ? visWindow === 'always' || visWindow === 'before_class' : visibleStudentCount > 0);

      items.push({
        id: `cl_${cl.id}_${blk.id}`,
        sourceCollection: 'classLessons',
        sourceDocId: cl.id,
        blockId: blk.id,
        title: blk.title || `${cl.title} · ${blk.type}`,
        type: blk.type,
        url: blk.url,
        classId: cl.classId,
        className: cohort?.name || cl.className || 'Unknown class',
        levelId: cl.levelId,
        sessionId: matchedSession?.id || cl.sessionId,
        sessionLabel: matchedSession
          ? `Session #${matchedSession.sessionNumber || '?'} (${matchedSession.date})`
          : cl.sessionNumber
            ? `Session #${cl.sessionNumber}`
            : 'Class lesson',
        lessonCode: cl.lessonCode || cl.masterLessonId || '',
        unitNumber: cl.unitNumber,
        visibilitySetting: blk.visibilityWindow ? visWindow : 'No visibility set (defaults to always)',
        status: 'published',
        isDraftByStaff: false,
        authorLabel: cl.updatedByName,
        totalClassStudents: totalStudents,
        visibleStudentCount,
        canStudentSee: canSee,
        hiddenReasons: reasons,
        googleShareStatus:
          blk.url && isGoogleDriveOrSlidesUrl(blk.url)
            ? shareCheck?.status || 'unchecked'
            : undefined,
        needsSyncToClassLesson: rosterMismatch || !blk.visibilityWindow,
        suggestedClassId: cl.classId,
        suggestedClassName: cohort?.name || cl.className,
        suggestedSessionId: matchedSession?.id,
        suggestedLessonCode: cl.lessonCode,
        rawClassLesson: cl,
        rawBlock: blk,
      });
    }
  }

  // 2. Scan legacy / standalone lessonItems
  for (const li of lessonItems) {
    const reasons: string[] = [];
    const targetCohorts = li.classId
      ? classes.filter((c) => c.id === li.classId)
      : activeClasses.filter(
          (c) => (c.levelId || '').toUpperCase() === (li.levelId || '').toUpperCase()
        );

    const primaryCohort = targetCohorts[0];
    const cohortSessions = primaryCohort ? sessionsByClass.get(primaryCohort.id) || [] : [];
    const matchedSession = findBestSessionForMaterial(cohortSessions, {
      sessionId: li.sessionId,
      lessonCode: li.lessonCode,
      unitNumber: li.unitNumber,
    });
    const shareCheck = li.url && isGoogleDriveOrSlidesUrl(li.url) ? googleShareCache[li.url] : undefined;

    if (!li.published) {
      reasons.push('Status is Draft / unpublished (published = false)');
    }
    if (li.scope === 'class' && !li.classId) {
      reasons.push('Scope is "class" but not linked to any classId');
    }
    if (targetCohorts.length === 0) {
      reasons.push(`Not linked to any active class at level ${li.levelId || '(missing)'}`);
    } else if (
      li.classId &&
      primaryCohort &&
      li.levelId &&
      primaryCohort.levelId &&
      li.levelId.toUpperCase() !== primaryCohort.levelId.toUpperCase()
    ) {
      reasons.push(`Wrong levelId (${li.levelId} vs class ${primaryCohort.levelId})`);
    }
    if (li.releaseDate && isFutureIsoDate(li.releaseDate)) {
      reasons.push(`Scheduled releaseDate in the future (${li.releaseDate})`);
    }
    if (li.assignedStudentIds && li.assignedStudentIds.length > 0 && primaryCohort) {
      const matched = primaryCohort.studentIds.filter((uid) => li.assignedStudentIds!.includes(uid));
      if (matched.length === 0) {
        reasons.push('assignedStudentIds does not include any student in this class');
      }
    }
    if (primaryCohort && li.scope === 'class') {
      const missingFromItem = primaryCohort.studentIds.some((uid) => !(li.studentIds || []).includes(uid));
      if (missingFromItem) {
        reasons.push('lessonItem studentIds is missing enrolled students (may be blocked by firestore.rules)');
      }
    }
    if (shareCheck?.status === 'private') {
      reasons.push("Google file is private — set sharing to 'Anyone with the link can view'");
    }

    // Check whether already linked into a classLesson for the primary cohort
    const matchingClassLesson = primaryCohort
      ? classLessons.find(
          (cl) =>
            cl.classId === primaryCohort.id &&
            ((matchedSession?.id && cl.sessionId === matchedSession.id) ||
              (li.lessonCode &&
                (cl.lessonCode || '').toUpperCase() === li.lessonCode.toUpperCase()) ||
              (matchedSession?.lessonCode &&
                (cl.lessonCode || '').toUpperCase() === matchedSession.lessonCode.toUpperCase()))
        )
      : undefined;

    const alreadyLinked = isBlockAlreadyInClassLesson(matchingClassLesson, {
      sourceItemId: li.id,
      url: li.url,
      title: li.title,
    });

    if (!alreadyLinked && primaryCohort) {
      reasons.push('Stored only in legacy lessonItems — not yet linked into classLessons');
    }

    const totalStudents = primaryCohort?.studentIds?.length || 0;
    const blockingForStudent = reasons.filter(
      (r) => !r.startsWith('Stored only in legacy lessonItems')
    );
    const visibleStudentCount =
      blockingForStudent.length === 0
        ? li.assignedStudentIds && li.assignedStudentIds.length > 0 && primaryCohort
          ? primaryCohort.studentIds.filter((uid) => li.assignedStudentIds!.includes(uid)).length
          : totalStudents
        : 0;

    items.push({
      id: `li_${li.id}`,
      sourceCollection: 'lessonItems',
      sourceDocId: li.id,
      title: li.title || `${li.type} material`,
      type: li.type,
      url: li.url,
      classId: primaryCohort?.id || li.classId,
      className:
        primaryCohort?.name ||
        (li.scope === 'level' ? `All ${li.levelId} classes (${targetCohorts.length})` : 'Unlinked'),
      levelId: li.levelId,
      sessionId: matchedSession?.id || li.sessionId,
      sessionLabel: matchedSession
        ? `Session #${matchedSession.sessionNumber || '?'} (${matchedSession.date})`
        : `Unit ${li.unitNumber || 1}`,
      lessonCode: li.lessonCode || matchedSession?.lessonCode || `${li.levelId}-U${String(li.unitNumber || 1).padStart(2, '0')}`,
      unitNumber: li.unitNumber,
      visibilitySetting: li.releaseDate
        ? `Release ${li.releaseDate}`
        : 'No visibility set (→ Always visible)',
      status: li.published ? 'published' : 'draft',
      isDraftByStaff: !li.published,
      authorLabel: li.createdBy,
      totalClassStudents: totalStudents,
      visibleStudentCount,
      canStudentSee: blockingForStudent.length === 0 && totalStudents > 0,
      hiddenReasons: reasons,
      googleShareStatus:
        li.url && isGoogleDriveOrSlidesUrl(li.url) ? shareCheck?.status || 'unchecked' : undefined,
      needsSyncToClassLesson: !alreadyLinked && Boolean(primaryCohort),
      suggestedClassId: primaryCohort?.id,
      suggestedClassName: primaryCohort?.name,
      suggestedSessionId: matchedSession?.id,
      suggestedSessionLabel: matchedSession
        ? `Session #${matchedSession.sessionNumber || '?'} (${matchedSession.date})`
        : undefined,
      suggestedLessonCode:
        li.lessonCode ||
        matchedSession?.lessonCode ||
        (primaryCohort ? `${primaryCohort.levelId}-U${String(li.unitNumber || 1).padStart(2, '0')}` : undefined),
      rawLessonItem: li,
    });
  }

  // 3. Scan contentTree master lessons (focus on lessons with actual materials/blocks or linked to classes)
  for (const clMaster of contentLessons) {
    const blocks = (clMaster.blocks || []).filter((b) => b.type !== 'teacher_note' && b.type !== 'divider');
    const linkedSessions = sessions.filter(
      (s) =>
        s.status !== 'Cancelled' &&
        ((s.studioLessonId && s.studioLessonId === clMaster.id) ||
          (clMaster.lessonCode &&
            s.lessonCode &&
            s.lessonCode.toUpperCase() === clMaster.lessonCode.toUpperCase()))
    );
    const hasCustomUrlOrMedia = blocks.some(
      (b) =>
        Boolean(b.url) ||
        b.type === 'slides' ||
        b.type === 'video' ||
        b.type === 'audio' ||
        b.type === 'file' ||
        b.type === 'pdf' ||
        b.type === 'assignment'
    );
    // Include if linked to any session, assigned to a class, draft by staff, or contains media/materials
    if (
      linkedSessions.length === 0 &&
      (clMaster.assignedClassIds || []).length === 0 &&
      clMaster.status === 'published' &&
      !hasCustomUrlOrMedia
    ) {
      continue;
    }

    const targetClassIds = Array.from(
      new Set([
        ...(clMaster.assignedClassIds || []),
        ...linkedSessions.map((s) => s.classId),
      ])
    );
    const matchedClasses =
      targetClassIds.length > 0
        ? targetClassIds.map((id) => classById.get(id)).filter((c): c is ClassCohort => Boolean(c))
        : activeClasses.filter(
            (c) => (c.levelId || '').toUpperCase() === (clMaster.levelId || '').toUpperCase()
          );

    const primaryCohort = matchedClasses[0];
    const primarySession = linkedSessions[0];
    const reasons: string[] = [];

    if (clMaster.status !== 'published') {
      reasons.push(`Status is "${clMaster.status}" (unpublished — students cannot read contentTree draft)`);
    }
    if (clMaster.releaseAt && isFutureIsoDate(clMaster.releaseAt)) {
      reasons.push(`Scheduled releaseAt in the future (${clMaster.releaseAt})`);
    }
    if (matchedClasses.length === 0) {
      reasons.push(`Not linked to any active class at level ${clMaster.levelId}`);
    }
    if (
      clMaster.visibilityScope === 'chosen_classes' ||
      clMaster.visibilityScope === 'selected_classes'
    ) {
      if (!clMaster.assignedClassIds || clMaster.assignedClassIds.length === 0) {
        reasons.push('visibilityScope is chosen_classes but assignedClassIds is empty');
      }
    }
    if (clMaster.visibilityScope === 'chosen_students' && (!clMaster.assignedStudentIds || clMaster.assignedStudentIds.length === 0)) {
      reasons.push('visibilityScope is chosen_students but assignedStudentIds is empty');
    }

    const googleBlockWithPrivate = blocks.find(
      (b) => b.url && isGoogleDriveOrSlidesUrl(b.url) && googleShareCache[b.url]?.status === 'private'
    );
    if (googleBlockWithPrivate) {
      reasons.push("Contains a private Google Slides/Drive link — set sharing to 'Anyone with the link can view'");
    }

    const hasClassLessonLink = Boolean(
      primaryCohort &&
        classLessons.some(
          (cl) =>
            cl.classId === primaryCohort.id &&
            (cl.masterLessonId === clMaster.id ||
              (clMaster.lessonCode &&
                (cl.lessonCode || '').toUpperCase() === clMaster.lessonCode.toUpperCase()))
        )
    );

    const totalStudents = primaryCohort?.studentIds?.length || 0;
    const canSee = reasons.length === 0 && totalStudents > 0;
    const firstGoogleUrl = blocks.find((b) => b.url && isGoogleDriveOrSlidesUrl(b.url))?.url;

    items.push({
      id: `ct_${clMaster.id}`,
      sourceCollection: 'contentTree',
      sourceDocId: clMaster.id,
      title: `${clMaster.title} (${blocks.length} blocks)`,
      type: 'Master lesson',
      url: firstGoogleUrl,
      classId: primaryCohort?.id,
      className:
        matchedClasses.length === 1
          ? matchedClasses[0].name
          : matchedClasses.length > 1
            ? `${matchedClasses[0].name} (+${matchedClasses.length - 1} more)`
            : `Level ${clMaster.levelId} (unlinked)`,
      levelId: clMaster.levelId,
      sessionId: primarySession?.id,
      sessionLabel: primarySession
        ? `Session #${primarySession.sessionNumber || '?'} (${primarySession.date})`
        : `Unit ${clMaster.unitNumber}`,
      lessonCode: clMaster.lessonCode || clMaster.id,
      unitNumber: clMaster.unitNumber,
      visibilitySetting:
        clMaster.visibilityScope === 'all_level'
          ? 'All classes in level'
          : clMaster.visibilityScope === 'chosen_students'
            ? `Chosen students (${clMaster.assignedStudentIds?.length || 0})`
            : `Chosen classes (${clMaster.assignedClassIds?.length || 0})`,
      status: clMaster.status,
      isDraftByStaff: clMaster.status === 'draft' || clMaster.status === 'waiting_approval',
      authorLabel: clMaster.authorName,
      totalClassStudents: totalStudents,
      visibleStudentCount: canSee ? totalStudents : 0,
      canStudentSee: canSee,
      hiddenReasons: reasons,
      googleShareStatus: firstGoogleUrl
        ? googleShareCache[firstGoogleUrl]?.status || 'unchecked'
        : undefined,
      needsSyncToClassLesson: Boolean(primaryCohort && primarySession && !hasClassLessonLink),
      suggestedClassId: primaryCohort?.id,
      suggestedClassName: primaryCohort?.name,
      suggestedSessionId: primarySession?.id,
      suggestedSessionLabel: primarySession
        ? `Session #${primarySession.sessionNumber || '?'} (${primarySession.date})`
        : undefined,
      suggestedLessonCode: clMaster.lessonCode || primarySession?.lessonCode,
      rawContentLesson: clMaster,
    });
  }

  // 4. Scan session.lessonNotes (old session notes field)
  for (const sess of sessions) {
    if (sess.status === 'Cancelled') continue;
    const notes = (sess.lessonNotes || '').trim();
    if (!notes) continue;
    const cohort = classById.get(sess.classId);
    const matchingCl = classLessons.find(
      (cl) =>
        cl.classId === sess.classId &&
        (cl.sessionId === sess.id ||
          (sess.lessonCode && (cl.lessonCode || '').toUpperCase() === sess.lessonCode.toUpperCase()))
    );
    const alreadySynced = isBlockAlreadyInClassLesson(matchingCl, {
      sourceItemId: `sess_note_${sess.id}`,
      title: `Session #${sess.sessionNumber || 1} Notes`,
    });
    const rosterMismatch =
      Boolean(cohort) &&
      (cohort!.studentIds || []).some((uid) => !(sess.studentIds || []).includes(uid));

    const reasons: string[] = [];
    if (!cohort) reasons.push('Session class not found');
    if (rosterMismatch) reasons.push('Session studentIds missing enrolled students (blocked by firestore.rules)');
    if (!alreadySynced) reasons.push('Stored only in legacy session.lessonNotes — not yet linked into classLessons');

    const totalStudents = cohort?.studentIds?.length || 0;
    items.push({
      id: `sessnote_${sess.id}`,
      sourceCollection: 'sessions.lessonNotes',
      sourceDocId: sess.id,
      title: `Session #${sess.sessionNumber || '?'} notes: ${notes.slice(0, 65)}${notes.length > 65 ? '…' : ''}`,
      type: 'Student notes',
      classId: sess.classId,
      className: cohort?.name || sess.className || 'Unknown class',
      levelId: sess.levelId || cohort?.levelId || '',
      sessionId: sess.id,
      sessionLabel: `Session #${sess.sessionNumber || '?'} (${sess.date})`,
      lessonCode: sess.lessonCode || `S${sess.sessionNumber || 1}`,
      unitNumber: sess.unitNumber || 1,
      visibilitySetting: 'No visibility set (→ Always visible)',
      status: 'published',
      isDraftByStaff: false,
      totalClassStudents: totalStudents,
      visibleStudentCount: !rosterMismatch ? totalStudents : 0,
      canStudentSee: !rosterMismatch && totalStudents > 0,
      hiddenReasons: reasons,
      needsSyncToClassLesson: !alreadySynced && Boolean(cohort),
      suggestedClassId: cohort?.id,
      suggestedClassName: cohort?.name,
      suggestedSessionId: sess.id,
      suggestedSessionLabel: `Session #${sess.sessionNumber || '?'} (${sess.date})`,
      suggestedLessonCode: sess.lessonCode || `${cohort?.levelId || sess.levelId}-S${sess.sessionNumber || 1}`,
      rawSession: sess,
    });
  }

  // 5. Scan classes.lessonNotes (legacy class-level notes field)
  for (const cohort of activeClasses) {
    const notes = (cohort.lessonNotes || '').trim();
    if (!notes) continue;
    const cohortSessions = sessionsByClass.get(cohort.id) || [];
    const firstSession = cohortSessions[0];
    const matchingCl = classLessons.find(
      (cl) =>
        cl.classId === cohort.id &&
        ((firstSession?.id && cl.sessionId === firstSession.id) ||
          (firstSession?.lessonCode &&
            (cl.lessonCode || '').toUpperCase() === firstSession.lessonCode.toUpperCase()))
    );
    const alreadySynced = isBlockAlreadyInClassLesson(matchingCl, {
      sourceItemId: `class_note_${cohort.id}`,
      title: `${cohort.name} Class Notes`,
    });
    const reasons: string[] = [];
    if (!alreadySynced) {
      reasons.push('Stored only in legacy classes.lessonNotes — not yet linked into classLessons');
    }

    items.push({
      id: `clsnote_${cohort.id}`,
      sourceCollection: 'classes.lessonNotes',
      sourceDocId: cohort.id,
      title: `Class notes: ${notes.slice(0, 65)}${notes.length > 65 ? '…' : ''}`,
      type: 'Class notes',
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      sessionId: firstSession?.id,
      sessionLabel: firstSession
        ? `Session #${firstSession.sessionNumber || 1} (${firstSession.date})`
        : 'Class overview',
      lessonCode: firstSession?.lessonCode || `${cohort.levelId}-NOTES`,
      unitNumber: firstSession?.unitNumber || 1,
      visibilitySetting: 'No visibility set (→ Always visible)',
      status: 'published',
      isDraftByStaff: false,
      totalClassStudents: cohort.studentIds.length,
      visibleStudentCount: alreadySynced ? cohort.studentIds.length : 0,
      canStudentSee: alreadySynced && cohort.studentIds.length > 0,
      hiddenReasons: reasons,
      needsSyncToClassLesson: !alreadySynced,
      suggestedClassId: cohort.id,
      suggestedClassName: cohort.name,
      suggestedSessionId: firstSession?.id,
      suggestedLessonCode: firstSession?.lessonCode || `${cohort.levelId}-NOTES`,
      rawCohort: cohort,
    });
  }

  // 6. Scan custom / non-starter quizzes & practice sets
  for (const qz of quizzes) {
    if (qz.starterBank && qz.published) continue; // Only flag custom/teacher-created or hidden/draft quizzes
    const targetCohorts = qz.classId
      ? classes.filter((c) => c.id === qz.classId)
      : activeClasses.filter(
          (c) => (c.levelId || '').toUpperCase() === (qz.levelId || '').toUpperCase()
        );
    const primaryCohort = targetCohorts[0];
    const reasons: string[] = [];
    if (!qz.published || qz.status === 'Draft' || qz.status === 'Archived') {
      reasons.push(`Quiz status is "${qz.status || 'Draft'}" (published = ${String(qz.published)})`);
    }
    if (qz.openAt && isFutureIsoDate(qz.openAt)) {
      reasons.push(`Scheduled to open later on ${qz.openAt}`);
    }
    if (primaryCohort && qz.releaseModeByClass?.[primaryCohort.id] === 'hidden') {
      reasons.push(`Hidden for ${primaryCohort.name} (releaseModeByClass = hidden)`);
    }
    if (targetCohorts.length === 0) {
      reasons.push(`Not linked to any active class at level ${qz.levelId}`);
    }

    const totalStudents = primaryCohort?.studentIds?.length || 0;
    const canSee = reasons.length === 0 && totalStudents > 0;
    items.push({
      id: `qz_${qz.id}`,
      sourceCollection: 'quizzes',
      sourceDocId: qz.id,
      title: qz.title,
      type: qz.mode === 'test' ? 'Quiz / Test' : 'Practice set',
      classId: primaryCohort?.id || qz.classId,
      className: primaryCohort?.name || `Level ${qz.levelId}`,
      levelId: qz.levelId,
      sessionLabel: `Unit ${qz.unitNumber || 1}`,
      lessonCode: qz.lessonCode || qz.practiceCode || '',
      unitNumber: qz.unitNumber,
      visibilitySetting:
        primaryCohort && qz.releaseModeByClass?.[primaryCohort.id]
          ? qz.releaseModeByClass[primaryCohort.id]
          : qz.assignedTarget || 'all_level',
      status: qz.published ? 'published' : 'draft',
      isDraftByStaff: !qz.published || qz.status === 'Draft',
      authorLabel: qz.authorName || qz.createdBy,
      totalClassStudents: totalStudents,
      visibleStudentCount: canSee ? totalStudents : 0,
      canStudentSee: canSee,
      hiddenReasons: reasons,
      needsSyncToClassLesson: false,
    });
  }

  // 7. Scan Studio Assessments (homework / 4-skill tests)
  for (const a of assessments) {
    const targetCohorts =
      a.assignedClassIds && a.assignedClassIds.length > 0
        ? a.assignedClassIds.map((id) => classById.get(id)).filter((c): c is ClassCohort => Boolean(c))
        : activeClasses.filter(
            (c) => (c.levelId || '').toUpperCase() === (a.levelId || '').toUpperCase()
          );
    const primaryCohort = targetCohorts[0];
    const reasons: string[] = [];
    if (a.status !== 'published') {
      reasons.push(`Assessment status is "${a.status}" (unpublished)`);
    }
    if (a.releaseAt && isFutureIsoDate(a.releaseAt)) {
      reasons.push(`Scheduled releaseAt in the future (${a.releaseAt})`);
    }
    if (targetCohorts.length === 0) {
      reasons.push(`Not linked to any active class at level ${a.levelId}`);
    }
    if (a.visibilityScope === 'chosen_students' && (!a.assignedStudentIds || a.assignedStudentIds.length === 0)) {
      reasons.push('Assigned to chosen students only, but 0 students selected');
    }

    const totalStudents = primaryCohort?.studentIds?.length || 0;
    const canSee = reasons.length === 0 && totalStudents > 0;
    items.push({
      id: `asmt_${a.id}`,
      sourceCollection: 'assessments',
      sourceDocId: a.id,
      title: a.title,
      type: a.kind === 'sectioned_test' ? 'Sectioned Test' : 'Assessment / Homework',
      classId: primaryCohort?.id,
      className: primaryCohort?.name || `Level ${a.levelId}`,
      levelId: a.levelId,
      sessionLabel: `Unit ${a.unitNumber || 1}`,
      lessonCode: '',
      unitNumber: a.unitNumber,
      visibilitySetting: a.visibilityScope || 'all_level',
      status: a.status,
      isDraftByStaff: a.status === 'draft' || a.status === 'waiting_approval',
      authorLabel: a.authorName,
      totalClassStudents: totalStudents,
      visibleStudentCount: canSee ? totalStudents : 0,
      canStudentSee: canSee,
      hiddenReasons: reasons,
      needsSyncToClassLesson: false,
    });
  }

  // Build summary counts
  const bySource: Record<MaterialSourceCollection, number> = {
    classLessons: 0,
    contentTree: 0,
    lessonItems: 0,
    'sessions.lessonNotes': 0,
    'classes.lessonNotes': 0,
    quizzes: 0,
    assessments: 0,
  };
  const reasonCounts: Record<string, number> = {};
  let visibleCount = 0;
  let hiddenCount = 0;
  let draftCount = 0;
  let needsSyncCount = 0;
  let googlePrivateCount = 0;

  for (const item of items) {
    bySource[item.sourceCollection] += 1;
    if (item.canStudentSee) visibleCount += 1;
    else hiddenCount += 1;
    if (item.isDraftByStaff) draftCount += 1;
    if (item.needsSyncToClassLesson) needsSyncCount += 1;
    if (item.googleShareStatus === 'private') googlePrivateCount += 1;
    for (const r of item.hiddenReasons) {
      reasonCounts[r] = (reasonCounts[r] || 0) + 1;
    }
  }

  return {
    totalFound: items.length,
    visibleCount,
    hiddenCount,
    draftCount,
    needsSyncCount,
    googlePrivateCount,
    bySource,
    reasonCounts,
    items,
  };
}

/**
 * Checks all Google Slides / Drive URLs found in the inventory via /api/check-google-share.
 */
export async function checkAllGoogleLinksInInventory(
  items: InventoryMaterialItem[]
): Promise<Record<string, GoogleShareCheckResult>> {
  const uniqueUrls = Array.from(
    new Set(
      items
        .map((it) => (it.url || '').trim())
        .filter((url) => url && isGoogleDriveOrSlidesUrl(url))
    )
  );
  const results: Record<string, GoogleShareCheckResult> = {};
  for (const url of uniqueUrls) {
    results[url] = await checkGoogleFileSharing(url, true);
  }
  return results;
}

/**
 * One-time Owner action: "Sync existing materials"
 * - Links every existing item (lessonItems, session.lessonNotes, classes.lessonNotes, contentTree) to the right class + session + lesson in classLessons & blocks.
 * - Zero duplicates; keeps files and links verbatim.
 * - Items with no visibility setting → "always" (Always visible to this class).
 * - Draft items follow Owner's per-item decision: 'publish' | 'keep_draft'.
 * - Backfills studentIds/guardianIds across sessions, classLessons, lessonItems so Firestore rules allow enrolled students to read them.
 */
export async function syncExistingMaterialsToClassLessons(params: {
  inventory: InventorySummary;
  classes: ClassCohort[];
  sessions: ClassSession[];
  classLessons: ClassLessonDoc[];
  draftDecisions: Record<string, 'publish' | 'keep_draft'>;
  actor: { uid: string; email: string; role: string };
}): Promise<SyncExistingMaterialsResult> {
  const { inventory, classes, sessions, classLessons, draftDecisions, actor } = params;

  const classById = new Map(classes.map((c) => [c.id, c]));
  const sessionsByClass = new Map<string, ClassSession[]>();
  sessions
    .filter((s) => s.status !== 'Cancelled')
    .sort((a, b) => (a.sessionNumber || 0) - (b.sessionNumber || 0) || a.date.localeCompare(b.date))
    .forEach((s) => {
      const arr = sessionsByClass.get(s.classId) || [];
      arr.push(s);
      sessionsByClass.set(s.classId, arr);
    });

  // Working copy of classLessons by id so multiple items for the same session accumulate cleanly without duplicates
  const workingClassLessons = new Map<string, ClassLessonDoc>();
  for (const cl of classLessons) {
    workingClassLessons.set(cl.id, JSON.parse(JSON.stringify(cl)) as ClassLessonDoc);
  }
  const dirtyClassLessonIds = new Set<string>();

  const linked: SyncReportRow[] = [];
  const skipped: SyncReportRow[] = [];
  let publishedDrafts = 0;
  let backfilledStudentDocs = 0;

  const getOrCreateClassLesson = (
    cohort: ClassCohort,
    session: ClassSession | undefined,
    lessonCode: string,
    title: string,
    unitNumber: number,
    masterLessonId?: string
  ): ClassLessonDoc => {
    const existing = Array.from(workingClassLessons.values()).find(
      (cl) =>
        cl.classId === cohort.id &&
        ((session?.id && cl.sessionId === session.id) ||
          (lessonCode && (cl.lessonCode || '').toUpperCase() === lessonCode.toUpperCase()))
    );
    if (existing) {
      // Ensure studentIds and missing block visibility are fixed
      const mergedStudents = Array.from(new Set([...(existing.studentIds || []), ...(cohort.studentIds || [])]));
      if (mergedStudents.length !== (existing.studentIds || []).length) {
        existing.studentIds = mergedStudents;
        dirtyClassLessonIds.add(existing.id);
      }
      if (!existing.sessionId && session?.id) {
        existing.sessionId = session.id;
        existing.sessionNumber = session.sessionNumber;
        dirtyClassLessonIds.add(existing.id);
      }
      return existing;
    }
    const cleanId = sanitizeId(`cl_${cohort.id}_${lessonCode || session?.id || `u${unitNumber}`}`);
    const now = new Date().toISOString();
    const fresh: ClassLessonDoc = {
      id: cleanId,
      classId: cohort.id,
      className: cohort.name,
      levelId: cohort.levelId,
      unitNumber: Math.max(1, unitNumber || 1),
      lessonCode: lessonCode || session?.lessonCode || `${cohort.levelId}-U${String(unitNumber || 1).padStart(2, '0')}`,
      masterLessonId: masterLessonId || lessonCode || cleanId,
      sessionId: session?.id,
      sessionNumber: session?.sessionNumber,
      title: session?.lessonTitle || session?.topic || title || lessonCode,
      summary: '',
      skill: 'Mixed',
      lessonMode: cohort.classLessonMode || 'customised_per_class',
      isCustomised: true,
      blocks: [],
      teacherIds: Array.from(new Set([...(cohort.teacherIds || []), actor.uid])),
      studentIds: [...(cohort.studentIds || [])],
      guardianIds: [...(cohort.guardianIds || [])],
      updatedByUid: actor.uid,
      updatedByName: actor.role === 'owner' ? 'Teacher Hein' : actor.email,
      createdAt: now,
      updatedAt: now,
    };
    workingClassLessons.set(cleanId, fresh);
    dirtyClassLessonIds.add(cleanId);
    return fresh;
  };

  for (const item of inventory.items) {
    // Handle Draft decisions first
    if (item.isDraftByStaff) {
      const decision = draftDecisions[item.id] || 'keep_draft';
      if (decision === 'keep_draft') {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: item.sourceCollection,
          className: item.className,
          sessionLabel: item.sessionLabel,
          lessonCode: item.lessonCode,
          action: 'skipped',
          reason: 'Kept as Draft per Owner choice',
        });
        continue;
      }

      // Publish draft
      if (item.sourceCollection === 'lessonItems' && item.rawLessonItem) {
        const cohort = item.suggestedClassId ? classById.get(item.suggestedClassId) : undefined;
        await saveLessonItem({
          ...item.rawLessonItem,
          published: true,
          studentIds: cohort ? cohort.studentIds : item.rawLessonItem.studentIds || [],
        });
        publishedDrafts += 1;
      } else if (item.sourceCollection === 'contentTree' && item.rawContentLesson) {
        await saveContentLesson(
          {
            ...item.rawContentLesson,
            status: 'published',
            blocks: (item.rawContentLesson.blocks || []).map((b) => ({
              ...b,
              visibilityWindow: b.visibilityWindow || 'always',
            })),
          },
          actor,
          false
        );
        publishedDrafts += 1;
      }
    }

    // 1. Existing classLessons block missing visibilityWindow or studentIds
    if (item.sourceCollection === 'classLessons' && item.rawClassLesson) {
      const cl = workingClassLessons.get(item.rawClassLesson.id);
      const cohort = classById.get(item.rawClassLesson.classId);
      if (!cl || !cohort) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: item.sourceCollection,
          className: item.className,
          sessionLabel: item.sessionLabel,
          lessonCode: item.lessonCode,
          action: 'skipped',
          reason: 'Class not found',
        });
        continue;
      }

      let changed = false;
      const mergedStudents = Array.from(new Set([...(cl.studentIds || []), ...(cohort.studentIds || [])]));
      if (mergedStudents.length !== (cl.studentIds || []).length) {
        cl.studentIds = mergedStudents;
        changed = true;
      }
      if (item.blockId) {
        const blk = cl.blocks.find((b) => b.id === item.blockId);
        if (blk && !blk.visibilityWindow) {
          blk.visibilityWindow = 'always';
          changed = true;
        }
      }
      if (changed) {
        dirtyClassLessonIds.add(cl.id);
        linked.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: item.sourceCollection,
          className: cohort.name,
          sessionLabel: item.sessionLabel,
          lessonCode: cl.lessonCode || '',
          action: 'linked',
          reason: 'Set missing visibility to "Always visible" and synced class student roster',
        });
      } else {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: item.sourceCollection,
          className: cohort.name,
          sessionLabel: item.sessionLabel,
          lessonCode: cl.lessonCode || '',
          action: 'skipped',
          reason: 'Already linked in classLessons',
        });
      }
      continue;
    }

    // 2. Legacy lessonItems → link into classLessons (no duplicates)
    if (item.sourceCollection === 'lessonItems' && item.rawLessonItem) {
      const li = item.rawLessonItem;
      const targetCohorts = li.classId
        ? classes.filter((c) => c.id === li.classId)
        : classes.filter(
            (c) =>
              c.status !== 'Archived' &&
              (c.levelId || '').toUpperCase() === (li.levelId || '').toUpperCase()
          );

      if (targetCohorts.length === 0) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: item.sourceCollection,
          className: item.className,
          sessionLabel: item.sessionLabel,
          lessonCode: item.lessonCode,
          action: 'skipped',
          reason: `No active class matches level ${li.levelId}`,
        });
        continue;
      }

      let linkedAtLeastOne = false;
      for (const cohort of targetCohorts) {
        const cohortSessions = sessionsByClass.get(cohort.id) || [];
        const sess = findBestSessionForMaterial(cohortSessions, {
          sessionId: li.sessionId,
          lessonCode: li.lessonCode,
          unitNumber: li.unitNumber,
        });
        const code =
          li.lessonCode ||
          sess?.lessonCode ||
          `${cohort.levelId}-U${String(li.unitNumber || 1).padStart(2, '0')}`;
        const cl = getOrCreateClassLesson(
          cohort,
          sess,
          code,
          li.title,
          li.unitNumber || sess?.unitNumber || 1
        );

        if (
          isBlockAlreadyInClassLesson(cl, {
            sourceItemId: li.id,
            url: li.url,
            title: li.title,
          })
        ) {
          continue;
        }

        const newBlock = convertLessonItemToBlock(li, cl.blocks.length + 1);
        cl.blocks.push(newBlock);
        cl.isCustomised = true;
        dirtyClassLessonIds.add(cl.id);
        linkedAtLeastOne = true;

        linked.push({
          itemId: item.id,
          title: li.title,
          sourceCollection: 'lessonItems',
          className: cohort.name,
          sessionLabel: sess ? `Session #${sess.sessionNumber || '?'} (${sess.date})` : `Unit ${li.unitNumber || 1}`,
          lessonCode: code,
          action: 'linked',
          reason: 'Linked legacy lessonItem into classLessons (Always visible, link preserved)',
        });
      }

      if (!linkedAtLeastOne) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: 'lessonItems',
          className: item.className,
          sessionLabel: item.sessionLabel,
          lessonCode: item.lessonCode,
          action: 'skipped',
          reason: 'Already linked in classLessons (duplicate prevented)',
        });
      }
      continue;
    }

    // 3. Legacy session.lessonNotes → link as student-visible text block in classLessons
    if (item.sourceCollection === 'sessions.lessonNotes' && item.rawSession) {
      const sess = item.rawSession;
      const cohort = classById.get(sess.classId);
      if (!cohort) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: item.sourceCollection,
          className: item.className,
          sessionLabel: item.sessionLabel,
          lessonCode: item.lessonCode,
          action: 'skipped',
          reason: 'Session class not found',
        });
        continue;
      }

      const code = sess.lessonCode || `${cohort.levelId}-S${sess.sessionNumber || 1}`;
      const cl = getOrCreateClassLesson(
        cohort,
        sess,
        code,
        sess.lessonTitle || sess.topic || `Session #${sess.sessionNumber || 1}`,
        sess.unitNumber || 1
      );
      const sourceKey = `sess_note_${sess.id}`;
      if (isBlockAlreadyInClassLesson(cl, { sourceItemId: sourceKey, title: `Session #${sess.sessionNumber || 1} Notes` })) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: 'sessions.lessonNotes',
          className: cohort.name,
          sessionLabel: item.sessionLabel,
          lessonCode: code,
          action: 'skipped',
          reason: 'Session notes already linked in classLessons',
        });
        continue;
      }

      cl.blocks.push({
        id: sanitizeId(`blk_${sourceKey}`),
        type: 'text',
        title: `Session #${sess.sessionNumber || 1} Notes`,
        text: (sess.lessonNotes || '').trim(),
        order: cl.blocks.length + 1,
        visibilityWindow: 'always',
        assignTo: 'all_students',
        sourceItemId: sourceKey,
        sourceCollection: 'sessions.lessonNotes',
      });
      cl.isCustomised = true;
      dirtyClassLessonIds.add(cl.id);
      linked.push({
        itemId: item.id,
        title: `Session #${sess.sessionNumber || 1} Notes`,
        sourceCollection: 'sessions.lessonNotes',
        className: cohort.name,
        sessionLabel: item.sessionLabel,
        lessonCode: code,
        action: 'linked',
        reason: 'Linked legacy session.lessonNotes into classLessons (Always visible)',
      });
      continue;
    }

    // 4. Legacy classes.lessonNotes → link as text block on Session #1
    if (item.sourceCollection === 'classes.lessonNotes' && item.rawCohort) {
      const cohort = item.rawCohort;
      const cohortSessions = sessionsByClass.get(cohort.id) || [];
      const firstSess = cohortSessions[0];
      const code = firstSess?.lessonCode || `${cohort.levelId}-NOTES`;
      const cl = getOrCreateClassLesson(
        cohort,
        firstSess,
        code,
        firstSess?.lessonTitle || firstSess?.topic || `${cohort.name} Notes`,
        firstSess?.unitNumber || 1
      );
      const sourceKey = `class_note_${cohort.id}`;
      if (isBlockAlreadyInClassLesson(cl, { sourceItemId: sourceKey, title: `${cohort.name} Class Notes` })) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: 'classes.lessonNotes',
          className: cohort.name,
          sessionLabel: item.sessionLabel,
          lessonCode: code,
          action: 'skipped',
          reason: 'Class notes already linked in classLessons',
        });
        continue;
      }
      cl.blocks.push({
        id: sanitizeId(`blk_${sourceKey}`),
        type: 'text',
        title: `${cohort.name} Class Notes`,
        text: (cohort.lessonNotes || '').trim(),
        order: cl.blocks.length + 1,
        visibilityWindow: 'always',
        assignTo: 'all_students',
        sourceItemId: sourceKey,
        sourceCollection: 'classes.lessonNotes',
      });
      cl.isCustomised = true;
      dirtyClassLessonIds.add(cl.id);
      linked.push({
        itemId: item.id,
        title: `${cohort.name} Class Notes`,
        sourceCollection: 'classes.lessonNotes',
        className: cohort.name,
        sessionLabel: item.sessionLabel,
        lessonCode: code,
        action: 'linked',
        reason: 'Linked legacy classes.lessonNotes into classLessons (Always visible)',
      });
      continue;
    }

    // 5. contentTree master lessons linked to sessions → ensure classLessons doc exists in "Using master" mode
    if (item.sourceCollection === 'contentTree' && item.rawContentLesson) {
      const master = item.rawContentLesson;
      if (!item.needsSyncToClassLesson || !item.suggestedClassId) {
        skipped.push({
          itemId: item.id,
          title: item.title,
          sourceCollection: 'contentTree',
          className: item.className,
          sessionLabel: item.sessionLabel,
          lessonCode: item.lessonCode,
          action: 'skipped',
          reason: item.needsSyncToClassLesson ? 'No matching class session' : 'Already synced with classLessons',
        });
        continue;
      }
      const cohort = classById.get(item.suggestedClassId);
      const sess = (sessionsByClass.get(item.suggestedClassId) || []).find(
        (s) => s.id === item.suggestedSessionId
      );
      if (!cohort) continue;
      const cl = getOrCreateClassLesson(
        cohort,
        sess,
        master.lessonCode || master.id,
        master.title,
        master.unitNumber || 1,
        master.id
      );
      cl.isCustomised = false;
      cl.lessonMode = 'master_auto_sync';
      cl.blocks = (master.blocks || [])
        .filter((b) => b.type !== 'teacher_note')
        .map((b, idx) => ({
          ...b,
          visibilityWindow: b.visibilityWindow || 'always',
          order: idx + 1,
        }));
      dirtyClassLessonIds.add(cl.id);
      linked.push({
        itemId: item.id,
        title: master.title,
        sourceCollection: 'contentTree',
        className: cohort.name,
        sessionLabel: item.sessionLabel,
        lessonCode: master.lessonCode || master.id,
        action: 'linked',
        reason: 'Linked Content Studio master lesson into classLessons (Using master)',
      });
    }
  }

  // Persist all modified classLessons through saveClassLesson (One Source of Truth)
  for (const clId of dirtyClassLessonIds) {
    const cl = workingClassLessons.get(clId);
    if (!cl) continue;
    const cohort = classById.get(cl.classId);
    if (!cohort) continue;
    await saveClassLesson({
      classLesson: cl,
      cohort,
      recordVersion: false,
      notifyStudents: true,
      actor,
    });
  }

  // Backfill studentIds on sessions & class-scoped lessonItems whose roster fell out of sync
  const backfillBatch = writeBatch(db);
  let backfillOps = 0;

  for (const sess of sessions) {
    if (sess.status === 'Cancelled') continue;
    const cohort = classById.get(sess.classId);
    if (!cohort) continue;
    const mergedStudents = Array.from(new Set([...(sess.studentIds || []), ...(cohort.studentIds || [])]));
    const mergedGuardians = Array.from(new Set([...(sess.guardianIds || []), ...(cohort.guardianIds || [])]));
    if (
      mergedStudents.length !== (sess.studentIds || []).length ||
      mergedGuardians.length !== (sess.guardianIds || []).length
    ) {
      backfillBatch.update(doc(db, 'sessions', sess.id), {
        studentIds: mergedStudents.slice(0, 80),
        guardianIds: mergedGuardians.slice(0, 80),
      });
      backfillOps += 1;
      backfilledStudentDocs += 1;
    }
  }

  for (const item of inventory.items) {
    if (item.sourceCollection === 'lessonItems' && item.rawLessonItem && item.rawLessonItem.classId) {
      const cohort = classById.get(item.rawLessonItem.classId);
      if (!cohort) continue;
      const mergedStudents = Array.from(
        new Set([...(item.rawLessonItem.studentIds || []), ...(cohort.studentIds || [])])
      );
      if (mergedStudents.length !== (item.rawLessonItem.studentIds || []).length) {
        backfillBatch.update(doc(db, 'lessonItems', item.rawLessonItem.id), {
          studentIds: mergedStudents.slice(0, 50),
        });
        backfillOps += 1;
        backfilledStudentDocs += 1;
      }
    }
  }

  if (backfillOps > 0) {
    await backfillBatch.commit();
  }

  return {
    linked,
    skipped,
    publishedDrafts,
    backfilledStudentDocs,
    completedAt: new Date().toISOString(),
  };
}
