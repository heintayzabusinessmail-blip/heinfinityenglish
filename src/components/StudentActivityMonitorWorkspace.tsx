import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  DocumentData,
  getDocs,
  limit,
  orderBy,
  query,
  QueryConstraint,
  QueryDocumentSnapshot,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  CheckCircle2,
  PlusCircle,
  Send,
  ShieldCheck,
  StickyNote,
  X,
} from 'lucide-react';
import { db, isFirestoreQuotaError } from '../firebase/config';
import { isQuotaPaused, markQuotaExceeded } from '../utils/firestoreQuotaGuard';
import {
  AttendanceRecord,
  AuditLogEntry,
  ClassCohort,
  ClassSession,
  DirectMessage,
  Enrollment,
  LessonItem,
  Level,
  Quiz,
  QuizAttempt,
  StudentActivityEvent,
  StudentActivityEventType,
  StudentMasteryDoc,
  StudentPresenceDoc,
  StudentPresenceStatus,
  Submission,
  TeacherAlertSettings,
  UserProfile,
} from '../types/hq';
import {
  createDirectMessage,
  logStudentActivityEvent,
  saveQuiz,
  saveStudentPrivacyNoticeAccepted,
  saveStudentPrivateTeacherNote,
  saveTeacherAlertSettings,
  updateStudentPresence,
} from '../services/firestoreService';
import { useTranslation } from '../i18n';
import { isSameLevel } from '../utils/sessionLessonResolver';
import { ensureEmpowerStructureLoaded } from '../utils/levelTemplateEngine';
import {
  ComputedStudentRow,
  computeStudentRow,
  DEFAULT_TEACHER_TIMEZONE,
  formatDateTimeInTz,
  parsePrivateNotes,
  serializePrivateNotes,
  TeacherNoteEntry,
} from '../utils/studentActivityAnalytics';
import {
  ListDensity,
  ListSortKey,
  ListStatusFilter,
  ListViewMode,
  StudentListView,
  TeacherAlertItem,
} from './studentActivity/StudentListView';
import {
  STUDENT_REPORT_TABS,
  StudentReportTab,
  StudentReportView,
} from './studentActivity/StudentReportView';

// ==========================================
// Helper: Parse Timestamp or ISO to Epoch MS
// (Preserved export for existing callers)
// ==========================================

export function toEpochMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      return maybeTs.toMillis();
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000;
    }
  }
  return 0;
}

export function getEffectivePresenceState(
  presence: StudentPresenceDoc | undefined,
  nowMs: number,
  viewerTimeZone: string,
  isMy = false
): {
  effectiveStatus: StudentPresenceStatus;
  badgeText: string;
  dotColorClass: string;
  pillClass: string;
  lastActiveMs: number;
  idleMinutes: number;
} {
  if (!presence) {
    return {
      effectiveStatus: 'offline',
      badgeText: isMy ? 'လှုပ်ရှားမှု မရှိသေးပါ' : 'No activity yet',
      dotColorClass: 'bg-slate-300 dark:bg-slate-600',
      pillClass:
        'bg-[#F6F1F1] text-[#6E6468] dark:bg-[#2A2327] dark:text-[#AFA6AA] border-[#E8DCDD] dark:border-[#3A3136]',
      lastActiveMs: 0,
      idleMinutes: 0,
    };
  }

  const lastMs = toEpochMs(presence.lastActiveAt) || toEpochMs(presence.updatedAt);
  const elapsedMs = Math.max(0, nowMs - lastMs);
  const elapsedMin = Math.floor(elapsedMs / 60000);

  // Offline if tab closed/hidden OR no heartbeat for > 5 minutes
  const isHeartbeatStale = lastMs === 0 || elapsedMs > 5 * 60 * 1000;
  const effectiveStatus: StudentPresenceStatus =
    presence.status === 'offline' || isHeartbeatStale
      ? 'offline'
      : presence.status === 'idle'
        ? 'idle'
        : 'online';

  if (effectiveStatus === 'online') {
    return {
      effectiveStatus: 'online',
      badgeText: isMy ? 'Online ရှိနေသည်' : 'Online now',
      dotColorClass: 'bg-[#1E6B43]',
      pillClass:
        'bg-[#ECF7F1] text-[#1E6B43] dark:bg-emerald-950/60 dark:text-emerald-300 border-[#C6E6D4] dark:border-emerald-800',
      lastActiveMs: lastMs,
      idleMinutes: 0,
    };
  }

  if (effectiveStatus === 'idle') {
    const mins = Math.max(1, elapsedMin || 1);
    return {
      effectiveStatus: 'idle',
      badgeText: isMy ? `ငြိမ်နေသည် ${mins} မိနစ်` : `Idle ${mins} min`,
      dotColorClass: 'bg-[#9A6314]',
      pillClass:
        'bg-[#FEF6E7] text-[#9A6314] dark:bg-amber-950/60 dark:text-amber-300 border-[#F2D9A6] dark:border-amber-800',
      lastActiveMs: lastMs,
      idleMinutes: mins,
    };
  }

  const formattedLastSeen = formatLastSeenInTimeZone(lastMs, nowMs, viewerTimeZone, isMy);
  return {
    effectiveStatus: 'offline',
    badgeText: formattedLastSeen,
    dotColorClass: 'bg-[#9A8F93]',
    pillClass:
      'bg-[#F6F1F1] text-[#6E6468] dark:bg-[#2A2327] dark:text-[#CFC6C9] border-[#E8DCDD] dark:border-[#3A3136]',
    lastActiveMs: lastMs,
    idleMinutes: elapsedMin,
  };
}

export function formatLastSeenInTimeZone(
  lastMs: number,
  nowMs: number,
  timeZone: string,
  isMy = false
): string {
  if (!lastMs) return isMy ? 'လှုပ်ရှားမှု မရှိသေးပါ' : 'No activity yet';
  const diffSec = Math.max(0, Math.floor((nowMs - lastMs) / 1000));
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMin < 1) {
    return isMy ? 'ယခုလေးတင် ဝင်ရောက်ခဲ့သည်' : 'Active just now';
  }
  if (diffMin < 60) {
    return isMy
      ? `${diffMin} မိနစ်ခန့်က ဝင်ရောက်ခဲ့သည်`
      : `Active ${diffMin} min ago`;
  }

  const tz = timeZone || DEFAULT_TEACHER_TIMEZONE;
  try {
    const timeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(lastMs));

    const dayFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const todayIso = dayFmt.format(new Date(nowMs));
    const yesterdayIso = dayFmt.format(new Date(nowMs - 86400000));
    const targetIso = dayFmt.format(new Date(lastMs));

    if (targetIso === todayIso) {
      return isMy
        ? `ယနေ့ ${timeStr} တွင် ဝင်ရောက်ခဲ့သည်`
        : `Today, ${timeStr}`;
    }
    if (targetIso === yesterdayIso) {
      return isMy
        ? `မနေ့က ${timeStr} တွင် ဝင်ရောက်ခဲ့သည်`
        : `Yesterday, ${timeStr}`;
    }
    if (diffDays < 14) {
      return isMy
        ? `${diffDays} ရက်ခန့်က ဝင်ရောက်ခဲ့သည်`
        : `${diffDays} days ago`;
    }
    const dateStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(lastMs));
    return isMy
      ? `${dateStr} (${timeStr}) တွင် ဝင်ရောက်ခဲ့သည်`
      : `${dateStr}, ${timeStr}`;
  } catch {
    return isMy
      ? `${diffDays || 1} ရက်ခန့်က ဝင်ရောက်ခဲ့သည်`
      : `${diffDays || 1} days ago`;
  }
}

// ==========================================
// Hook: Student Live Presence & Activity Logger
// (Preserved export for StudentPortal.tsx)
// ==========================================

export interface LiveQuizProgressInfo {
  setId: string;
  title: string;
  lessonCode?: string;
  questionIndex: number;
  totalQuestions: number;
  scoreSoFar: number;
  answeredCount: number;
}

interface UseStudentActivityTrackerOptions {
  enabled: boolean;
  student: UserProfile | null;
  activeClass: ClassCohort | null;
  allStudentClasses: ClassCohort[];
  currentPage: string;
  currentActivity: string;
  liveQuizProgress: LiveQuizProgressInfo | null;
}

const PRESENCE_MIN_INTERVAL_MS = 2 * 60 * 1000; // Update online status at most once every 2 minutes, visible tab only

export function useStudentActivityTracker({
  enabled,
  student,
  activeClass,
  allStudentClasses,
  currentPage,
  currentActivity,
  liveQuizProgress,
}: UseStudentActivityTrackerOptions) {
  const lastInteractionRef = useRef<number>(Date.now());
  const lastSentAtRef = useRef<number>(0);
  const statusRef = useRef<StudentPresenceStatus>('online');
  const signedInLoggedRef = useRef<boolean>(false);

  const teacherIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeClass?.teacherIds) {
      activeClass.teacherIds.forEach((id) => ids.add(id));
    }
    allStudentClasses.forEach((c) => {
      (c.teacherIds || []).forEach((id) => ids.add(id));
    });
    return Array.from(ids);
  }, [activeClass, allStudentClasses]);

  // Keep latest page/quiz context in a ref so navigating or answering questions
  // NEVER triggers extra Firestore presence writes or restarts the 2-minute interval.
  const latestCtxRef = useRef({
    student,
    activeClass,
    teacherIds,
    currentPage,
    currentActivity,
    liveQuizProgress,
  });
  latestCtxRef.current = {
    student,
    activeClass,
    teacherIds,
    currentPage,
    currentActivity,
    liveQuizProgress,
  };

  const sendPresenceHeartbeat = useCallback(
    async (overrideStatus?: StudentPresenceStatus) => {
      const ctx = latestCtxRef.current;
      if (!enabled || !ctx.student?.uid || ctx.student.uid.startsWith('demo_')) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (isQuotaPaused()) return;

      const now = Date.now();
      if (lastSentAtRef.current > 0 && now - lastSentAtRef.current < PRESENCE_MIN_INTERVAL_MS) {
        return;
      }

      const idleMs = now - lastInteractionRef.current;
      let nextStatus: StudentPresenceStatus = overrideStatus || 'online';
      if (!overrideStatus) {
        nextStatus = idleMs >= 5 * 60 * 1000 ? 'idle' : 'online';
      }
      statusRef.current = nextStatus;
      lastSentAtRef.current = now;

      const activityLabel = ctx.liveQuizProgress
        ? `Practice ${ctx.liveQuizProgress.lessonCode || ctx.liveQuizProgress.title} · question ${
            ctx.liveQuizProgress.questionIndex + 1
          } of ${ctx.liveQuizProgress.totalQuestions}`
        : ctx.currentActivity || `Viewing ${ctx.currentPage}`;

      try {
        await updateStudentPresence({
          studentId: ctx.student.uid,
          studentName: ctx.student.displayName || ctx.student.email || 'Student',
          status: nextStatus,
          currentPage: ctx.currentPage,
          currentActivity: activityLabel,
          currentSetId: ctx.liveQuizProgress?.setId,
          currentSetTitle: ctx.liveQuizProgress?.title,
          currentLessonCode: ctx.liveQuizProgress?.lessonCode,
          currentQuestionIndex: ctx.liveQuizProgress
            ? ctx.liveQuizProgress.questionIndex + 1
            : undefined,
          currentTotalQuestions: ctx.liveQuizProgress?.totalQuestions,
          currentScoreSoFar: ctx.liveQuizProgress?.scoreSoFar,
          classId: ctx.activeClass?.id,
          className: ctx.activeClass?.name,
          levelId: ctx.activeClass?.levelId || ctx.student.activeLevelIds?.[0] || 'B2',
          teacherIds: ctx.teacherIds,
          country: ctx.student.country,
          timeZone: ctx.student.timeZone,
        });
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
        }
      }
    },
    [enabled]
  );

  const recordActivity = useCallback(
    async (
      type: StudentActivityEventType,
      details: string,
      extra?: {
        lessonCode?: string;
        setId?: string;
        setTitle?: string;
        scorePct?: number;
        isCorrect?: boolean;
        timeTakenSec?: number;
        questionIndex?: number;
        totalQuestions?: number;
      }
    ) => {
      const ctx = latestCtxRef.current;
      if (!enabled || !ctx.student?.uid || ctx.student.uid.startsWith('demo_')) return;
      if (isQuotaPaused()) return;
      lastInteractionRef.current = Date.now();
      try {
        await logStudentActivityEvent({
          studentId: ctx.student.uid,
          studentName: ctx.student.displayName || ctx.student.email || 'Student',
          classId: ctx.activeClass?.id,
          className: ctx.activeClass?.name,
          levelId: ctx.activeClass?.levelId || ctx.student.activeLevelIds?.[0] || 'B2',
          teacherIds: ctx.teacherIds,
          type,
          details,
          ...extra,
        });
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
        }
      }
    },
    [enabled]
  );

  // Track user interactions & tab visibility (never writes while hidden; enforces 2-minute minimum gap)
  useEffect(() => {
    if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;

    const markActive = () => {
      lastInteractionRef.current = Date.now();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastInteractionRef.current = Date.now();
        void sendPresenceHeartbeat('online');
      }
    };

    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('click', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('click', markActive);
      window.removeEventListener('touchstart', markActive);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled, student?.uid, sendPresenceHeartbeat]);

  // Single 2-minute interval while visible (stable deps — never restarts on page/question change)
  useEffect(() => {
    if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;
    if (document.visibilityState === 'visible') {
      void sendPresenceHeartbeat();
    }
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void sendPresenceHeartbeat();
      }
    }, PRESENCE_MIN_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [enabled, student?.uid, sendPresenceHeartbeat]);

  // Log signed_in once per browser session
  useEffect(() => {
    if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;
    if (signedInLoggedRef.current) return;
    const key = `heinfinity_signed_in_logged_${student.uid}`;
    if (sessionStorage.getItem(key)) {
      signedInLoggedRef.current = true;
      return;
    }
    sessionStorage.setItem(key, '1');
    signedInLoggedRef.current = true;
    void recordActivity('signed_in', 'Signed in to Student Portal');
  }, [enabled, student?.uid, recordActivity]);

  return { recordActivity, sendPresenceHeartbeat };
}

// ==========================================
// Student First Sign-In Privacy Notice Banner
// (Preserved export for StudentPortal.tsx)
// ==========================================

export const STUDENT_ACTIVITY_PRIVACY_NOTICE_EN =
  'Your teacher can see your activity on this website (when you were last active, which lessons and practice you did, and your answers) to help you learn. We do not track anything outside this website.';

export const STUDENT_ACTIVITY_PRIVACY_NOTICE_MY =
  'သင့်ဆရာသည် သင်၏ သင်ယူမှုကို ကူညီပေးနိုင်ရန် ဤဝက်ဘ်ဆိုက်ပေါ်ရှိ သင်၏ လှုပ်ရှားမှုများ (နောက်ဆုံး အသုံးပြုခဲ့သည့်အချိန်၊ လေ့လာခဲ့သော သင်ခန်းစာနှင့် လေ့ကျင့်ခန်းများ၊ သင်ဖြေဆိုခဲ့သော အဖြေများ) ကို ကြည့်ရှုနိုင်ပါသည်။ ဤဝက်ဘ်ဆိုက်ပြင်ပရှိ မည်သည့်အရာကိုမျှ ခြေရာခံခြင်း မပြုလုပ်ပါ။';

interface StudentPrivacyNoticeBannerProps {
  profile: UserProfile | null;
  onAccepted?: () => void;
}

export const StudentPrivacyNoticeBanner: React.FC<StudentPrivacyNoticeBannerProps> = ({
  profile,
  onAccepted,
}) => {
  const { lang } = useTranslation();
  const isMy = lang === 'my';
  const [dismissedLocal, setDismissedLocal] = useState(false);

  if (
    !profile ||
    profile.role !== 'student' ||
    profile.privacyNoticeAccepted ||
    dismissedLocal
  ) {
    return null;
  }

  const handleAccept = async () => {
    setDismissedLocal(true);
    onAccepted?.();
    if (!profile.uid.startsWith('demo_')) {
      await saveStudentPrivacyNoticeAccepted(profile.uid);
    }
  };

  return (
    <div className="mb-5 rounded-2xl border border-[#8A1F31]/25 bg-[#FFF2EC] dark:bg-slate-900 dark:border-slate-700 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3.5">
        <div className="w-10 h-10 rounded-xl bg-[#8A1F31] text-white flex items-center justify-center shrink-0 mt-0.5">
          <ShieldCheck className="w-5 h-5 text-[#FFD23F]" />
        </div>
        <div>
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300">
            {isMy
              ? 'ကျောင်းသား ကိုယ်ရေးလုံခြုံမှု အသိပေးချက် (LEARNING ACTIVITY NOTICE)'
              : 'STUDENT LEARNING ACTIVITY & PRIVACY NOTICE'}
          </div>
          <p className="text-xs sm:text-sm text-[#1B1B1F] dark:text-slate-200 mt-1 leading-relaxed">
            {isMy ? STUDENT_ACTIVITY_PRIVACY_NOTICE_MY : STUDENT_ACTIVITY_PRIVACY_NOTICE_EN}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={handleAccept}
        className="px-4 py-2.5 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-extrabold shrink-0 transition"
      >
        {isMy ? 'နားလည်ပါပြီ' : 'Got it, I understand'}
      </button>
    </div>
  );
};

// ==========================================
// URL & Per-Teacher Filter Persistence Helpers
// ==========================================

interface SavedListFilters {
  q: string;
  classId: string;
  levelId: string;
  status: ListStatusFilter;
  view: ListViewMode;
  density: ListDensity;
  sortKey: ListSortKey;
  sortDir: 'asc' | 'desc';
}

const VALID_STATUS_FILTERS: ListStatusFilter[] = [
  'ALL',
  'ONLINE',
  'ACTIVE_WEEK',
  'INACTIVE_7D',
  'LOW_AVG_60',
  'MISSED_2',
  'PENDING_MARKING',
];

const VALID_SORT_KEYS: ListSortKey[] = [
  'attention',
  'name',
  'level',
  'status',
  'lastActivity',
  'progress',
  'averageScore',
  'weekMinutes',
];

const VALID_TABS: StudentReportTab[] = STUDENT_REPORT_TABS.map((t) => t.id);

function readInitialFilters(
  viewerUid: string,
  initialClassFilter: string
): SavedListFilters {
  const defaults: SavedListFilters = {
    q: '',
    classId: initialClassFilter || 'ALL',
    levelId: 'ALL',
    status: 'ALL',
    view: 'table',
    density: 'comfortable',
    sortKey: 'attention',
    sortDir: 'desc',
  };

  if (typeof window === 'undefined') return defaults;

  // 1. Load per-teacher saved filters from localStorage
  let stored: Partial<SavedListFilters> = {};
  if (viewerUid) {
    try {
      const raw = window.localStorage.getItem(`heinfinity_sa_filters_v2_${viewerUid}`);
      if (raw) {
        stored = JSON.parse(raw) as Partial<SavedListFilters>;
      }
    } catch {
      // ignore storage errors
    }
  }

  // 2. URL query parameters override stored defaults so bookmarks always work
  const params = new URLSearchParams(window.location.search);
  const urlQ = params.get('sa_q');
  const urlClass = params.get('sa_class');
  const urlLevel = params.get('sa_level');
  const urlStatus = params.get('sa_status') as ListStatusFilter | null;
  const urlView = params.get('sa_view') as ListViewMode | null;
  const urlDensity = params.get('sa_density') as ListDensity | null;
  const urlSort = params.get('sa_sort') as ListSortKey | null;
  const urlDir = params.get('sa_dir') as 'asc' | 'desc' | null;

  const pickedStatus =
    urlStatus && VALID_STATUS_FILTERS.includes(urlStatus)
      ? urlStatus
      : stored.status && VALID_STATUS_FILTERS.includes(stored.status)
        ? stored.status
        : defaults.status;

  const pickedSort =
    urlSort && VALID_SORT_KEYS.includes(urlSort)
      ? urlSort
      : stored.sortKey && VALID_SORT_KEYS.includes(stored.sortKey)
        ? stored.sortKey
        : defaults.sortKey;

  return {
    q: urlQ !== null ? urlQ : stored.q || defaults.q,
    classId:
      initialClassFilter && initialClassFilter !== 'ALL'
        ? initialClassFilter
        : urlClass || stored.classId || defaults.classId,
    levelId: urlLevel || stored.levelId || defaults.levelId,
    status: pickedStatus,
    view:
      urlView === 'table' || urlView === 'by_class'
        ? urlView
        : stored.view === 'by_class'
          ? 'by_class'
          : 'table',
    density:
      urlDensity === 'compact' || urlDensity === 'comfortable'
        ? urlDensity
        : stored.density === 'compact'
          ? 'compact'
          : 'comfortable',
    sortKey: pickedSort,
    sortDir:
      urlDir === 'asc' || urlDir === 'desc'
        ? urlDir
        : stored.sortDir === 'asc' || stored.sortDir === 'desc'
          ? stored.sortDir
          : defaults.sortDir,
  };
}

function readInitialStudentAndTab(initialStudentId?: string | null): {
  studentId: string | null;
  tab: StudentReportTab;
} {
  if (typeof window === 'undefined') {
    return { studentId: initialStudentId || null, tab: 'overview' };
  }
  const params = new URLSearchParams(window.location.search);
  const urlStudent = params.get('sa_student');
  const urlTab = params.get('sa_tab') as StudentReportTab | null;
  return {
    studentId: initialStudentId || urlStudent || null,
    tab: urlTab && VALID_TABS.includes(urlTab) ? urlTab : 'overview',
  };
}

function csvCell(val: string | number | null | undefined): string {
  const str = val === null || val === undefined ? '' : String(val);
  return `"${str.replace(/"/g, '""')}"`;
}

// ==========================================
// Main Staff Student Activity Workspace
// ==========================================

export interface StudentActivityMonitorWorkspaceProps {
  viewerProfile: UserProfile | null;
  isOwnerOrAdmin: boolean;
  users: UserProfile[];
  classes: ClassCohort[];
  enrollments: Enrollment[];
  levels: Level[];
  sessions: ClassSession[];
  attendance: AttendanceRecord[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  submissions: Submission[];
  lessonItems: LessonItem[];
  studentMastery?: StudentMasteryDoc[];
  messages?: DirectMessage[];
  auditLogs?: AuditLogEntry[];
  initialClassFilter?: string;
  initialStudentId?: string | null;
  retentionDays?: number;
  onOpenMarkingQueue?: (studentId?: string, itemId?: string) => void;
}

export const StudentActivityMonitorWorkspace: React.FC<
  StudentActivityMonitorWorkspaceProps
> = ({
  viewerProfile,
  isOwnerOrAdmin,
  users,
  classes,
  enrollments,
  sessions,
  attendance,
  quizzes,
  quizAttempts,
  submissions,
  lessonItems,
  studentMastery = [],
  messages = [],
  auditLogs = [],
  initialClassFilter = 'ALL',
  initialStudentId = null,
  retentionDays = 180,
  onOpenMarkingQueue,
}) => {
  const viewerUid = viewerProfile?.uid || '';
  const teacherTimeZone = viewerProfile?.timeZone || DEFAULT_TEACHER_TIMEZONE;

  // Ensure Empower curriculum CSV structure is loaded (e.g. 48 B1 lessons)
  const [structureTick, setStructureTick] = useState(0);
  useEffect(() => {
    let active = true;
    void ensureEmpowerStructureLoaded().then(() => {
      if (active) setStructureTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  // Presence snapshot (bounded; 0 activityEvents reads on list page)
  const [presenceMap, setPresenceMap] = useState<Record<string, StudentPresenceDoc>>({});
  const [presenceLoading, setPresenceLoading] = useState(true);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Per-student paginated activityEvents cache (fetched ONLY for the opened student, 50 at a time)
  const ACTIVITY_LOG_PAGE_SIZE = 50;
  interface StudentActivityPageState {
    events: StudentActivityEvent[];
    lastDoc: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
    initialized: boolean;
  }
  const [activityPagesByStudentId, setActivityPagesByStudentId] = useState<
    Record<string, StudentActivityPageState>
  >({});
  const activityPagesRef = useRef<Record<string, StudentActivityPageState>>({});
  activityPagesRef.current = activityPagesByStudentId;

  // Clock tick every 30s for live status & student local time
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // URL + per-teacher localStorage synced state
  const initFilters = useMemo(
    () => readInitialFilters(viewerUid, initialClassFilter),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewerUid]
  );
  const initRoute = useMemo(
    () => readInitialStudentAndTab(initialStudentId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [searchQuery, setSearchQuery] = useState<string>(initFilters.q);
  const [classFilter, setClassFilter] = useState<string>(initFilters.classId);
  const [levelFilter, setLevelFilter] = useState<string>(initFilters.levelId);
  const [statusFilter, setStatusFilter] = useState<ListStatusFilter>(initFilters.status);
  const [viewMode, setViewMode] = useState<ListViewMode>(initFilters.view);
  const [density, setDensity] = useState<ListDensity>(initFilters.density);
  const [sortKey, setSortKey] = useState<ListSortKey>(initFilters.sortKey);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initFilters.sortDir);

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    initRoute.studentId
  );
  const [activeTab, setActiveTab] = useState<StudentReportTab>(initRoute.tab);

  // Apply external prop updates (e.g. clicking a class shortcut in TeacherPortal)
  useEffect(() => {
    if (initialClassFilter && initialClassFilter !== 'ALL') {
      setClassFilter(initialClassFilter);
    }
  }, [initialClassFilter]);

  useEffect(() => {
    if (initialStudentId) {
      setSelectedStudentId(initialStudentId);
    }
  }, [initialStudentId]);

  // Sync filters + student/tab to URL and save list filters per teacher
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);

    const setOrDel = (k: string, val: string, defaultVal: string) => {
      if (!val || val === defaultVal) params.delete(k);
      else params.set(k, val);
    };

    setOrDel('sa_q', searchQuery.trim(), '');
    setOrDel('sa_class', classFilter, 'ALL');
    setOrDel('sa_level', levelFilter, 'ALL');
    setOrDel('sa_status', statusFilter, 'ALL');
    setOrDel('sa_view', viewMode, 'table');
    setOrDel('sa_density', density, 'comfortable');
    setOrDel('sa_sort', sortKey, 'attention');
    setOrDel('sa_dir', sortDir, 'desc');

    if (selectedStudentId) {
      params.set('sa_student', selectedStudentId);
      setOrDel('sa_tab', activeTab, 'overview');
    } else {
      params.delete('sa_student');
      params.delete('sa_tab');
    }

    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);

    if (viewerUid) {
      try {
        const toStore: SavedListFilters = {
          q: searchQuery,
          classId: classFilter,
          levelId: levelFilter,
          status: statusFilter,
          view: viewMode,
          density,
          sortKey,
          sortDir,
        };
        window.localStorage.setItem(
          `heinfinity_sa_filters_v2_${viewerUid}`,
          JSON.stringify(toStore)
        );
      } catch {
        // ignore storage quota errors
      }
    }
  }, [
    searchQuery,
    classFilter,
    levelFilter,
    statusFilter,
    viewMode,
    density,
    sortKey,
    sortDir,
    selectedStudentId,
    activeTab,
    viewerUid,
  ]);

  // Alert preferences
  const [alertSettings, setAlertSettings] = useState<TeacherAlertSettings>({
    inactive7d: viewerProfile?.teacherAlertSettings?.inactive7d ?? true,
    missed2Classes: viewerProfile?.teacherAlertSettings?.missed2Classes ?? true,
    lowScore60: viewerProfile?.teacherAlertSettings?.lowScore60 ?? true,
    newMarking: viewerProfile?.teacherAlertSettings?.newMarking ?? true,
  });

  useEffect(() => {
    if (viewerProfile?.teacherAlertSettings) {
      setAlertSettings({
        inactive7d: viewerProfile.teacherAlertSettings.inactive7d ?? true,
        missed2Classes: viewerProfile.teacherAlertSettings.missed2Classes ?? true,
        lowScore60: viewerProfile.teacherAlertSettings.lowScore60 ?? true,
        newMarking: viewerProfile.teacherAlertSettings.newMarking ?? true,
      });
    }
  }, [viewerProfile?.teacherAlertSettings]);

  // Shared modals (work from both List row menu & Student Report header)
  const [modalTargetRow, setModalTargetRow] = useState<ComputedStudentRow | null>(null);
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [newNoteDraft, setNewNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedQuizIdsToAssign, setSelectedQuizIdsToAssign] = useState<string[]>([]);
  const [assignDueDate, setAssignDueDate] = useState('');
  const [assigningPractice, setAssigningPractice] = useState(false);

  // Optimistic local overrides for notes & messages so UI updates immediately
  const [localNotesByStudent, setLocalNotesByStudent] = useState<Record<string, string>>({});
  const [localSentMessages, setLocalSentMessages] = useState<DirectMessage[]>([]);

  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  useEffect(() => {
    if (!statusBanner) return;
    const t = window.setTimeout(() => setStatusBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [statusBanner]);

  // Close active modal on Escape
  useEffect(() => {
    if (!messageModalOpen && !noteModalOpen && !assignModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMessageModalOpen(false);
        setNoteModalOpen(false);
        setAssignModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [messageModalOpen, noteModalOpen, assignModalOpen]);

  // One-time bounded presence load (25 at a time, only mounted on My Students / Student Activity; no live onSnapshot)
  useEffect(() => {
    if (!viewerUid || viewerUid.startsWith('demo_')) {
      setPresenceLoading(false);
      return;
    }
    if (isQuotaPaused()) {
      setPresenceLoading(false);
      setPresenceError(
        'Could not load live student presence right now (daily Firestore quota reached).'
      );
      return;
    }

    let cancelled = false;
    setPresenceLoading(true);
    setPresenceError(null);

    const presenceQ = isOwnerOrAdmin
      ? query(collection(db, 'presence'), limit(25))
      : query(
          collection(db, 'presence'),
          where('teacherIds', 'array-contains', viewerUid),
          limit(25)
        );

    void getDocs(presenceQ)
      .then((snap) => {
        if (cancelled) return;
        const next: Record<string, StudentPresenceDoc> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as StudentPresenceDoc;
          next[data.studentId || d.id] = { ...data, studentId: data.studentId || d.id };
        });
        setPresenceMap(next);
        setPresenceLoading(false);
        setPresenceError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[StudentActivity] presence load:', err?.code, err?.message);
        setPresenceLoading(false);
        const code = (err as { code?: string })?.code || '';
        if (isFirestoreQuotaError(err) || code === 'resource-exhausted') {
          markQuotaExceeded();
          setPresenceError(
            'Could not load live student presence right now (daily Firestore quota reached).'
          );
        } else if (code === 'failed-precondition') {
          setPresenceError(
            'Live student presence needs a Firestore index on presence (teacherIds, Array-contains). Check browser console for the direct link.'
          );
        } else if (code === 'permission-denied') {
          setPresenceError(
            'Could not load live student presence (missing Firestore permission for presence).'
          );
        } else {
          setPresenceError('Could not load live student presence right now.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [viewerUid, isOwnerOrAdmin, retryNonce]);

  // Visible classes & students scoped by role
  const visibleClasses = useMemo(() => {
    if (isOwnerOrAdmin) return classes.filter((c) => c.status !== 'Archived');
    return classes.filter(
      (c) => c.status !== 'Archived' && (c.teacherIds || []).includes(viewerUid)
    );
  }, [classes, isOwnerOrAdmin, viewerUid]);

  const visibleStudents = useMemo(() => {
    const allStudents = users.filter((u) => u.role === 'student' && !u.uid.startsWith('demo_'));
    if (isOwnerOrAdmin) return allStudents;

    const assignedIds = new Set<string>();
    visibleClasses.forEach((c) => {
      (c.studentIds || []).forEach((id) => assignedIds.add(id));
    });
    const visibleClassIdSet = new Set(visibleClasses.map((c) => c.id));
    enrollments.forEach((e) => {
      if (visibleClassIdSet.has(e.classId) && e.status !== 'Dropped') {
        assignedIds.add(e.studentId);
      }
    });
    return allStudents.filter((s) => assignedIds.has(s.uid));
  }, [users, isOwnerOrAdmin, visibleClasses, enrollments]);

  const visibleStudentIdSet = useMemo(
    () => new Set(visibleStudents.map((s) => s.uid)),
    [visibleStudents]
  );

  // Per-student paginated activityEvents fetcher (50 at a time, strictly scoped to teacher's own students)
  const fetchStudentActivityPage = useCallback(
    async (studentId: string, mode: 'initial' | 'more') => {
      if (!studentId || !viewerUid || viewerUid.startsWith('demo_')) return;
      if (!isOwnerOrAdmin && !visibleStudentIdSet.has(studentId)) return;
      if (isQuotaPaused()) return;

      const current = activityPagesRef.current[studentId];
      if (mode === 'initial' && (current?.initialized || current?.loading)) return;
      if (mode === 'more' && (!current?.hasMore || current?.loadingMore || !current?.lastDoc)) {
        return;
      }

      setActivityPagesByStudentId((prev) => {
        const existing = prev[studentId] || {
          events: [],
          lastDoc: null,
          hasMore: false,
          loading: false,
          loadingMore: false,
          error: null,
          initialized: false,
        };
        return {
          ...prev,
          [studentId]: {
            ...existing,
            loading: mode === 'initial',
            loadingMore: mode === 'more',
            error: null,
          },
        };
      });

      try {
        const constraints: QueryConstraint[] = [where('studentId', '==', studentId)];
        if (!isOwnerOrAdmin) {
          constraints.push(where('teacherIds', 'array-contains', viewerUid));
        }
        constraints.push(orderBy('createdAt', 'desc'));
        if (mode === 'more' && current?.lastDoc) {
          constraints.push(startAfter(current.lastDoc));
        }
        constraints.push(limit(ACTIVITY_LOG_PAGE_SIZE));

        const q = query(collection(db, 'activityEvents'), ...constraints);
        const snap = await getDocs(q);
        const pageItems: StudentActivityEvent[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StudentActivityEvent, 'id'>),
        }));
        const nextLastDoc = snap.docs[snap.docs.length - 1] ?? null;
        const nextHasMore = snap.docs.length === ACTIVITY_LOG_PAGE_SIZE;

        setActivityPagesByStudentId((prev) => {
          const existing = prev[studentId];
          const existingEvents = mode === 'more' ? existing?.events || [] : [];
          const byId = new Map<string, StudentActivityEvent>();
          existingEvents.forEach((ev) => byId.set(ev.id, ev));
          pageItems.forEach((ev) => byId.set(ev.id, ev));
          const merged = Array.from(byId.values()).sort(
            (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt)
          );
          return {
            ...prev,
            [studentId]: {
              events: merged,
              lastDoc: nextLastDoc || existing?.lastDoc || null,
              hasMore: nextHasMore,
              loading: false,
              loadingMore: false,
              error: null,
              initialized: true,
            },
          };
        });
      } catch (err) {
        console.warn('[StudentActivity] paginated activityEvents fetch:', err);
        if (isFirestoreQuotaError(err)) markQuotaExceeded();
        const code = (err as { code?: string })?.code || '';
        const msg =
          isFirestoreQuotaError(err) || code === 'resource-exhausted'
            ? 'Could not load activity events right now (daily Firestore quota reached).'
            : code === 'failed-precondition'
              ? 'The Firestore index for per-student activity history is not deployed yet. Showing practice, submission, and attendance events.'
              : 'Could not load activity events right now. Showing practice, submission, and attendance events.';
        setActivityPagesByStudentId((prev) => {
          const existing = prev[studentId];
          return {
            ...prev,
            [studentId]: {
              events: existing?.events || [],
              lastDoc: existing?.lastDoc || null,
              hasMore: false,
              loading: false,
              loadingMore: false,
              error: msg,
              initialized: true,
            },
          };
        });
      }
    },
    [viewerUid, isOwnerOrAdmin, visibleStudentIdSet]
  );

  // Fetch page 1 (50 events) ONLY when a student report is opened
  useEffect(() => {
    if (!selectedStudentId) return;
    if (!isOwnerOrAdmin && !visibleStudentIdSet.has(selectedStudentId)) return;
    void fetchStudentActivityPage(selectedStudentId, 'initial');
  }, [selectedStudentId, isOwnerOrAdmin, visibleStudentIdSet, fetchStudentActivityPage]);

  const usersById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    users.forEach((u) => map.set(u.uid, u));
    if (viewerProfile) map.set(viewerProfile.uid, viewerProfile);
    return map;
  }, [users, viewerProfile]);

  const quizzesById = useMemo(() => {
    const map = new Map<string, Quiz>();
    quizzes.forEach((q) => map.set(q.id, q));
    return map;
  }, [quizzes]);

  const mergedMessages = useMemo(() => {
    if (localSentMessages.length === 0) return messages;
    const existingIds = new Set(messages.map((m) => m.id));
    const extras = localSentMessages.filter((m) => !existingIds.has(m.id));
    return [...messages, ...extras];
  }, [messages, localSentMessages]);

  // Compute unified rows for every visible student
  const studentRows = useMemo<ComputedStudentRow[]>(() => {
    // Depend on structureTick so once Empower CSV finishes loading, lesson totals (e.g. 48 for B1) recompute
    void structureTick;

    return visibleStudents.map((stu) => {
      const effectiveStudent =
        localNotesByStudent[stu.uid] !== undefined
          ? { ...stu, privateNotes: localNotesByStudent[stu.uid] }
          : stu;
      const stuEvents = activityPagesByStudentId[stu.uid]?.events || [];
      return computeStudentRow({
        student: effectiveStudent,
        visibleClasses,
        enrollments,
        presence: presenceMap[stu.uid],
        allAttempts: quizAttempts,
        allSubmissions: submissions,
        allEvents: stuEvents,
        allAttendance: attendance,
        allMessages: mergedMessages,
        quizzes,
        quizzesById,
        lessonItems,
        sessions,
        studentMastery,
        nowMs,
        teacherTimeZone,
      });
    });
  }, [
    structureTick,
    visibleStudents,
    localNotesByStudent,
    activityPagesByStudentId,
    visibleClasses,
    enrollments,
    presenceMap,
    quizAttempts,
    submissions,
    attendance,
    mergedMessages,
    quizzes,
    quizzesById,
    lessonItems,
    sessions,
    studentMastery,
    nowMs,
    teacherTimeZone,
  ]);

  // Teacher alerts computed from unified student rows
  const teacherAlerts = useMemo<TeacherAlertItem[]>(() => {
    const list: TeacherAlertItem[] = [];
    studentRows.forEach((r) => {
      if (alertSettings.inactive7d && r.status.isInactive7d && r.status.lastActivityMs > 0) {
        list.push({
          id: `inact_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'inactive7d',
          text: `Not active for ${r.status.inactiveDays ?? 7} days`,
          severity: 'red',
        });
      }
      if (alertSettings.missed2Classes && r.hasMissed2Flag) {
        list.push({
          id: `miss_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'missed2Classes',
          text: `${r.missedCount} missed classes`,
          severity: 'amber',
        });
      }
      if (alertSettings.lowScore60 && r.isLowAvg60) {
        list.push({
          id: `low_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'lowScore60',
          text: `Average score ${r.averageScorePct}% (below 60%)`,
          severity: 'red',
        });
      }
      if (alertSettings.newMarking && r.pendingMarkingCount > 0) {
        list.push({
          id: `mark_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'newMarking',
          text: `${r.pendingMarkingCount} ${
            r.pendingMarkingCount === 1 ? 'item' : 'items'
          } waiting for marking`,
          severity: 'amber',
        });
      }
    });
    return list;
  }, [studentRows, alertSettings]);

  const handleToggleSort = useCallback((key: ListSortKey) => {
    setSortKey((prevKey) => {
      if (prevKey === key) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prevKey;
      }
      setSortDir(key === 'name' || key === 'level' ? 'asc' : 'desc');
      return key;
    });
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchQuery('');
    setClassFilter('ALL');
    setLevelFilter('ALL');
    setStatusFilter('ALL');
    setSortKey('attention');
    setSortDir('desc');
  }, []);

  const handleToggleAlertSetting = useCallback(
    async (key: keyof TeacherAlertSettings) => {
      const next: TeacherAlertSettings = {
        ...alertSettings,
        [key]: !alertSettings[key],
      };
      setAlertSettings(next);
      if (viewerUid && !viewerUid.startsWith('demo_')) {
        await saveTeacherAlertSettings(viewerUid, next);
      }
    },
    [alertSettings, viewerUid]
  );

  // Exact 9-column CSV export for the currently visible filtered rows
  const handleExportCsv = useCallback(
    (visibleRows: ComputedStudentRow[]) => {
      const headers = [
        'name',
        'class',
        'level',
        'status',
        'last activity',
        'lessons completed',
        'average score',
        'minutes this week',
        'items waiting for marking',
      ];
      const csvRows = visibleRows.map((r) => [
        csvCell(r.student.displayName),
        csvCell(r.primaryClass?.name || 'Unassigned'),
        csvCell(r.levelInfo.displayName),
        csvCell(r.status.label),
        csvCell(
          r.status.lastActivityMs > 0
            ? formatDateTimeInTz(r.status.lastActivityMs, teacherTimeZone)
            : 'No activity'
        ),
        csvCell(`${r.lessonProgress.completedCount} / ${r.lessonProgress.totalCount}`),
        csvCell(r.averageScorePct !== null ? `${r.averageScorePct}%` : 'No data'),
        csvCell(r.weekMinutes),
        csvCell(r.pendingMarkingCount),
      ]);
      const csv = [headers.map(csvCell).join(','), ...csvRows.map((r) => r.join(','))].join(
        '\n'
      );
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `heinfinity_students_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusBanner(`Exported ${visibleRows.length} students to CSV.`);
    },
    [teacherTimeZone]
  );

  // Shared Action Handlers
  const openMessageModal = useCallback((row: ComputedStudentRow) => {
    setModalTargetRow(row);
    setMessageText('');
    setMessageModalOpen(true);
  }, []);

  const openAssignModal = useCallback((row: ComputedStudentRow) => {
    setModalTargetRow(row);
    setSelectedQuizIdsToAssign([]);
    setAssignDueDate('');
    setAssignModalOpen(true);
  }, []);

  const openNoteModal = useCallback((row: ComputedStudentRow) => {
    setModalTargetRow(row);
    setNewNoteDraft('');
    setNoteModalOpen(true);
  }, []);

  const handleSaveNotesList = useCallback(
    async (studentId: string, serialized: string) => {
      setLocalNotesByStudent((prev) => ({ ...prev, [studentId]: serialized }));
      if (!studentId.startsWith('demo_')) {
        await saveStudentPrivateTeacherNote(studentId, serialized);
      }
      setStatusBanner('Saved private teacher note.');
    },
    []
  );

  const handleSendDirectMessageForRow = useCallback(
    async (row: ComputedStudentRow, body: string) => {
      if (!viewerProfile || !body.trim()) return;
      const nowIso = new Date().toISOString();
      const created: DirectMessage = {
        id: `local_${Date.now()}`,
        threadId: `thread_${row.student.uid}_${viewerProfile.uid}`,
        studentId: row.student.uid,
        studentName: row.student.displayName,
        classId: row.primaryClass?.id,
        guardianUid: row.student.guardianUid,
        teacherIds: row.primaryClass?.teacherIds || [viewerProfile.uid],
        senderUid: viewerProfile.uid,
        senderName: viewerProfile.displayName || 'Teacher',
        senderRole: viewerProfile.role,
        body: body.trim(),
        readBy: [viewerProfile.uid],
        createdAt: nowIso,
      };
      setLocalSentMessages((prev) => [...prev, created]);
      await createDirectMessage(
        {
          studentId: created.studentId,
          studentName: created.studentName,
          classId: created.classId,
          guardianUid: created.guardianUid,
          teacherIds: created.teacherIds,
          senderUid: created.senderUid,
          senderName: created.senderName,
          senderRole: created.senderRole,
          body: created.body,
          createdAt: created.createdAt,
        },
        {
          uid: viewerProfile.uid,
          email: viewerProfile.email,
          role: viewerProfile.role,
        }
      );
      setStatusBanner(`Message sent to ${row.student.displayName}.`);
    },
    [viewerProfile]
  );

  const handleSubmitMessageModal = async () => {
    if (!modalTargetRow || !messageText.trim()) return;
    setSendingMessage(true);
    try {
      await handleSendDirectMessageForRow(modalTargetRow, messageText);
      setMessageText('');
      setMessageModalOpen(false);
    } finally {
      setSendingMessage(false);
    }
  };

  const handleSubmitNoteModal = async () => {
    if (!modalTargetRow || !newNoteDraft.trim()) return;
    setSavingNote(true);
    try {
      const existing = parsePrivateNotes(
        localNotesByStudent[modalTargetRow.student.uid] ?? modalTargetRow.student.privateNotes
      );
      const nextEntry: TeacherNoteEntry = {
        id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        authorUid: viewerProfile?.uid || 'staff',
        authorName: viewerProfile?.displayName || 'Teacher',
        createdAt: new Date().toISOString(),
        text: newNoteDraft.trim(),
      };
      const serialized = serializePrivateNotes([nextEntry, ...existing]);
      await handleSaveNotesList(modalTargetRow.student.uid, serialized);
      setNewNoteDraft('');
      setNoteModalOpen(false);
    } finally {
      setSavingNote(false);
    }
  };

  const handleSubmitAssignModal = async () => {
    if (!modalTargetRow || !viewerProfile || selectedQuizIdsToAssign.length === 0) return;
    setAssigningPractice(true);
    try {
      const actor = {
        uid: viewerProfile.uid,
        email: viewerProfile.email,
        role: viewerProfile.role,
      };
      for (const qId of selectedQuizIdsToAssign) {
        const targetQuiz = quizzes.find((q) => q.id === qId);
        if (!targetQuiz) continue;
        const nextAssignedStudents = Array.from(
          new Set([...(targetQuiz.assignedStudentIds || []), modalTargetRow.student.uid])
        );
        const nextReleaseByClass = {
          ...(targetQuiz.releaseModeByClass || {}),
          ...(modalTargetRow.primaryClass
            ? { [modalTargetRow.primaryClass.id]: 'open_now' as const }
            : {}),
        };
        await saveQuiz(
          {
            ...targetQuiz,
            published: true,
            assignedStudentIds: nextAssignedStudents,
            releaseModeByClass: nextReleaseByClass,
            closeAt: assignDueDate || targetQuiz.closeAt,
          },
          actor
        );
      }
      const count = selectedQuizIdsToAssign.length;
      setAssignModalOpen(false);
      setSelectedQuizIdsToAssign([]);
      setStatusBanner(
        `Assigned ${count} practice ${count === 1 ? 'set' : 'sets'} to ${
          modalTargetRow.student.displayName
        }.`
      );
    } finally {
      setAssigningPractice(false);
    }
  };

  const selectedRow = useMemo(
    () =>
      selectedStudentId
        ? studentRows.find((r) => r.student.uid === selectedStudentId) || null
        : null,
    [selectedStudentId, studentRows]
  );

  // Quizzes eligible to assign to the modal target student
  const assignableQuizzes = useMemo(() => {
    if (!modalTargetRow) return [];
    const sameLevel = quizzes.filter((q) =>
      isSameLevel(q.levelId, modalTargetRow.levelInfo.canonicalId)
    );
    const list = sameLevel.length > 0 ? sameLevel : quizzes;
    return list.slice(0, 60);
  }, [quizzes, modalTargetRow]);

  return (
    <div className="space-y-4">
      {/* Subtle toast feedback banner */}
      {statusBanner && (
        <div
          role="status"
          className="rounded-[8px] px-4 py-2.5 bg-[#ECF7F1] dark:bg-emerald-950/40 border border-[#C6E6D4] dark:border-emerald-800 flex items-center justify-between gap-3 text-[14px] text-[#1E6B43] dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{statusBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-[12px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content: Either Single Student Report OR Students List */}
      {selectedRow ? (
        <StudentReportView
          row={selectedRow}
          viewerProfile={viewerProfile}
          isOwnerOrAdmin={isOwnerOrAdmin}
          teacherTimeZone={teacherTimeZone}
          nowMs={nowMs}
          retentionDays={retentionDays}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          onBack={() => {
            setSelectedStudentId(null);
            setActiveTab('overview');
          }}
          studentRawEvents={activityPagesByStudentId[selectedRow.student.uid]?.events || []}
          eventsLoading={Boolean(activityPagesByStudentId[selectedRow.student.uid]?.loading)}
          hasMoreServerEvents={Boolean(activityPagesByStudentId[selectedRow.student.uid]?.hasMore)}
          loadingMoreEvents={Boolean(activityPagesByStudentId[selectedRow.student.uid]?.loadingMore)}
          eventsError={activityPagesByStudentId[selectedRow.student.uid]?.error || null}
          onLoadMoreEvents={() => void fetchStudentActivityPage(selectedRow.student.uid, 'more')}
          classes={classes}
          enrollments={enrollments}
          quizzesById={quizzesById}
          auditLogs={auditLogs}
          usersById={usersById}
          onOpenMessageModal={() => openMessageModal(selectedRow)}
          onOpenAssignModal={() => openAssignModal(selectedRow)}
          onOpenNoteModal={() => openNoteModal(selectedRow)}
          onOpenMarkingQueue={onOpenMarkingQueue}
          onSaveNotesList={handleSaveNotesList}
          onSendDirectMessage={(body) => handleSendDirectMessageForRow(selectedRow, body)}
          onNotify={(msg) => setStatusBanner(msg)}
        />
      ) : (
        <StudentListView
          isOwnerOrAdmin={isOwnerOrAdmin}
          teacherTimeZone={teacherTimeZone}
          rows={studentRows}
          visibleClasses={visibleClasses}
          loading={presenceLoading && studentRows.length === 0}
          errorMessage={presenceError}
          onRetry={() => setRetryNonce((n) => n + 1)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          classFilter={classFilter}
          onClassFilterChange={setClassFilter}
          levelFilter={levelFilter}
          onLevelFilterChange={setLevelFilter}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          sortKey={sortKey}
          sortDir={sortDir}
          onToggleSort={handleToggleSort}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          density={density}
          onDensityChange={setDensity}
          onResetFilters={handleResetFilters}
          teacherAlerts={teacherAlerts}
          alertSettings={alertSettings}
          onToggleAlertSetting={handleToggleAlertSetting}
          onSelectStudent={(studentId, initialTab) => {
            setSelectedStudentId(studentId);
            if (initialTab && VALID_TABS.includes(initialTab as StudentReportTab)) {
              setActiveTab(initialTab as StudentReportTab);
            } else {
              setActiveTab('overview');
            }
          }}
          onOpenMessageModal={openMessageModal}
          onOpenAssignModal={openAssignModal}
          onOpenNoteModal={openNoteModal}
          onExportCsv={handleExportCsv}
        />
      )}

      {/* Modal: Send message */}
      {messageModalOpen && modalTargetRow && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Send message to ${modalTargetRow.student.displayName}`}
        >
          <div className="w-full max-w-md rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_8px_24px_rgba(31,26,28,0.14)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E8DCDD] dark:border-[#2E272B] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Send className="w-4 h-4 text-[#8A1F31]" aria-hidden="true" />
                <h3 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Send message
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMessageModalOpen(false)}
                className="p-1 rounded-[6px] text-[#6E6468] hover:bg-[#FCF8F7] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-[12px] text-[#6E6468]">
                To: <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">{modalTargetRow.student.displayName}</span>{' '}
                ({modalTargetRow.levelInfo.displayName})
              </div>
              <textarea
                rows={4}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Write a message to the student..."
                className="w-full rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] px-3 py-2 text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] focus:outline-none focus:border-[#8A1F31]"
              />
            </div>
            <div className="px-4 py-3 border-t border-[#E8DCDD] dark:border-[#2E272B] flex items-center justify-end gap-2 bg-[#FCF8F7] dark:bg-[#191518]">
              <button
                type="button"
                onClick={() => setMessageModalOpen(false)}
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sendingMessage || !messageText.trim()}
                onClick={() => void handleSubmitMessageModal()}
                className="px-4 py-1.5 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                {sendingMessage ? 'Sending...' : 'Send message'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add private teacher note */}
      {noteModalOpen && modalTargetRow && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Add note for ${modalTargetRow.student.displayName}`}
        >
          <div className="w-full max-w-md rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_8px_24px_rgba(31,26,28,0.14)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E8DCDD] dark:border-[#2E272B] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StickyNote className="w-4 h-4 text-[#8A1F31]" aria-hidden="true" />
                <h3 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Add private teacher note
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setNoteModalOpen(false)}
                className="p-1 rounded-[6px] text-[#6E6468] hover:bg-[#FCF8F7] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-[12px] text-[#6E6468]">
                Private note for{' '}
                <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {modalTargetRow.student.displayName}
                </span>
                . Only staff can see this note.
              </div>
              <textarea
                rows={4}
                value={newNoteDraft}
                onChange={(e) => setNewNoteDraft(e.target.value)}
                placeholder="Write observations, learning goals, or follow-up reminders..."
                className="w-full rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] px-3 py-2 text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] focus:outline-none focus:border-[#8A1F31]"
              />
            </div>
            <div className="px-4 py-3 border-t border-[#E8DCDD] dark:border-[#2E272B] flex items-center justify-end gap-2 bg-[#FCF8F7] dark:bg-[#191518]">
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingNote || !newNoteDraft.trim()}
                onClick={() => void handleSubmitNoteModal()}
                className="px-4 py-1.5 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                {savingNote ? 'Saving...' : 'Save note'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Assign practice */}
      {assignModalOpen && modalTargetRow && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Assign practice to ${modalTargetRow.student.displayName}`}
        >
          <div className="w-full max-w-lg rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_8px_24px_rgba(31,26,28,0.14)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E8DCDD] dark:border-[#2E272B] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PlusCircle className="w-4 h-4 text-[#8A1F31]" aria-hidden="true" />
                <h3 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Assign practice
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setAssignModalOpen(false)}
                className="p-1 rounded-[6px] text-[#6E6468] hover:bg-[#FCF8F7] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-[12px] text-[#6E6468]">
                Select practice sets to open for{' '}
                <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {modalTargetRow.student.displayName}
                </span>{' '}
                ({modalTargetRow.levelInfo.displayName}).
              </div>

              <div className="max-h-64 overflow-y-auto rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] divide-y divide-[#F0E6E7] dark:divide-[#2A2327]">
                {assignableQuizzes.length === 0 ? (
                  <div className="p-4 text-[14px] text-[#6E6468] text-center">
                    No practice sets available for this level yet.
                  </div>
                ) : (
                  assignableQuizzes.map((q) => {
                    const checked = selectedQuizIdsToAssign.includes(q.id);
                    return (
                      <label
                        key={q.id}
                        className="flex items-start gap-2.5 px-3 py-2.5 hover:bg-[#FCF8F7] dark:hover:bg-[#241E22] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedQuizIdsToAssign((prev) =>
                              prev.includes(q.id)
                                ? prev.filter((id) => id !== q.id)
                                : [...prev, q.id]
                            )
                          }
                          className="mt-0.5 h-4 w-4 accent-[#8A1F31]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                            {q.title}
                          </div>
                          <div className="text-[12px] text-[#6E6468] tabular-nums">
                            {q.lessonCode ? `${q.lessonCode} · ` : ''}
                            {q.questions?.length || 0} questions
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              <div>
                <label className="block text-[12px] text-[#6E6468] mb-1">
                  Optional due date
                </label>
                <input
                  type="date"
                  value={assignDueDate}
                  onChange={(e) => setAssignDueDate(e.target.value)}
                  className="w-full rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] px-3 py-1.5 text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF]"
                />
              </div>
            </div>
            <div className="px-4 py-3 border-t border-[#E8DCDD] dark:border-[#2E272B] flex items-center justify-end gap-2 bg-[#FCF8F7] dark:bg-[#191518]">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assigningPractice || selectedQuizIdsToAssign.length === 0}
                onClick={() => void handleSubmitAssignModal()}
                className="px-4 py-1.5 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                {assigningPractice
                  ? 'Assigning...'
                  : `Assign (${selectedQuizIdsToAssign.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
