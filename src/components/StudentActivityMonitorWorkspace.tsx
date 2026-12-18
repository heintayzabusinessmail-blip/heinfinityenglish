import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileCheck,
  FileText,
  Filter,
  Flame,
  Globe,
  MessageSquare,
  Mic,
  PlusCircle,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '../firebase/config';
import {
  AttendanceRecord,
  ClassCohort,
  ClassSession,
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
  cleanupExpiredActivityEvents,
  createDirectMessage,
  logStudentActivityEvent,
  saveQuiz,
  saveStudentPrivacyNoticeAccepted,
  saveStudentPrivateTeacherNote,
  saveTeacherAlertSettings,
  updateStudentPresence,
} from '../services/firestoreService';
import { getCountryFlag, getShortTimeZoneLabel } from '../utils/worldTime';
import { useTranslation } from '../i18n';
import { StudentPracticeLevelsCard } from './StudentPracticeLevelsCard';
import { isSameLevel } from '../utils/sessionLessonResolver';
import { buildUnifiedMarkingItems } from '../utils/markingQueue';
import { isFirestoreAssetUrl, useResolvedAssetUrlMap } from '../utils/firestoreAssetStorage';

// ==========================================
// Helper: Parse Timestamp or ISO to Epoch MS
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
      badgeText: isMy ? '⚪ လှုပ်ရှားမှု မရှိသေးပါ' : '⚪ No activity yet',
      dotColorClass: 'bg-slate-300 dark:bg-slate-600',
      pillClass:
        'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700',
      lastActiveMs: 0,
      idleMinutes: 0,
    };
  }

  const lastMs = toEpochMs(presence.lastActiveAt) || toEpochMs(presence.updatedAt);
  const elapsedMs = Math.max(0, nowMs - lastMs);
  const elapsedMin = Math.floor(elapsedMs / 60000);

  // Offline if tab closed/hidden OR no heartbeat for > 3 minutes
  const isHeartbeatStale = lastMs === 0 || elapsedMs > 3 * 60 * 1000;
  const effectiveStatus: StudentPresenceStatus =
    presence.status === 'offline' || isHeartbeatStale
      ? 'offline'
      : presence.status === 'idle'
      ? 'idle'
      : 'online';

  if (effectiveStatus === 'online') {
    return {
      effectiveStatus: 'online',
      badgeText: isMy ? '🟢 Online ရှိနေသည်' : '🟢 Online now',
      dotColorClass: 'bg-emerald-500 animate-pulse',
      pillClass:
        'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      lastActiveMs: lastMs,
      idleMinutes: 0,
    };
  }

  if (effectiveStatus === 'idle') {
    const mins = Math.max(1, elapsedMin || 3);
    return {
      effectiveStatus: 'idle',
      badgeText: isMy ? `🟡 ငြိမ်နေသည် ${mins} မိနစ်` : `🟡 Idle ${mins} min`,
      dotColorClass: 'bg-amber-400',
      pillClass:
        'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
      lastActiveMs: lastMs,
      idleMinutes: mins,
    };
  }

  const formattedLastSeen = formatLastSeenInTimeZone(lastMs, nowMs, viewerTimeZone, isMy);
  return {
    effectiveStatus: 'offline',
    badgeText: `⚪ ${formattedLastSeen}`,
    dotColorClass: 'bg-slate-400',
    pillClass:
      'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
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
    return isMy ? 'ယခုလေးတင် ဝင်ရောက်ခဲ့သည်' : 'Last seen just now';
  }
  if (diffMin < 60) {
    return isMy
      ? `${diffMin} မိနစ်ခန့်က ဝင်ရောက်ခဲ့သည်`
      : `Last seen ${diffMin} min ago`;
  }

  const tz = timeZone || 'Asia/Yangon';
  try {
    const timeStr = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(new Date(lastMs))
      .toLowerCase();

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
        : `Last seen today ${timeStr}`;
    }
    if (targetIso === yesterdayIso) {
      return isMy
        ? `မနေ့က ${timeStr} တွင် ဝင်ရောက်ခဲ့သည်`
        : `Last seen yesterday ${timeStr}`;
    }
    if (diffDays < 14) {
      return isMy
        ? `${diffDays} ရက်ခန့်က ဝင်ရောက်ခဲ့သည်`
        : `Last seen ${diffDays} days ago`;
    }
    const dateStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: 'numeric',
      month: 'short',
    }).format(new Date(lastMs));
    return isMy
      ? `${dateStr} (${timeStr}) တွင် ဝင်ရောက်ခဲ့သည်`
      : `Last seen ${dateStr} · ${timeStr}`;
  } catch {
    return isMy
      ? `${diffDays || 1} ရက်ခန့်က ဝင်ရောက်ခဲ့သည်`
      : `Last seen ${diffDays || 1}d ago`;
  }
}

// ==========================================
// Hook: Student Live Presence & Activity Logger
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

  const sendPresenceHeartbeat = useCallback(
    async (overrideStatus?: StudentPresenceStatus) => {
      if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;
      const now = Date.now();
      const idleMs = now - lastInteractionRef.current;
      let nextStatus: StudentPresenceStatus = overrideStatus || 'online';
      if (!overrideStatus) {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          nextStatus = 'offline';
        } else if (idleMs >= 5 * 60 * 1000) {
          nextStatus = 'idle';
        } else {
          nextStatus = 'online';
        }
      }
      statusRef.current = nextStatus;

      const activityLabel = liveQuizProgress
        ? `Practice ${liveQuizProgress.lessonCode || liveQuizProgress.title} · question ${
            liveQuizProgress.questionIndex + 1
          } of ${liveQuizProgress.totalQuestions}`
        : currentActivity || `Viewing ${currentPage}`;

      await updateStudentPresence({
        studentId: student.uid,
        studentName: student.displayName || student.email || 'Student',
        status: nextStatus,
        currentPage,
        currentActivity: activityLabel,
        currentSetId: liveQuizProgress?.setId,
        currentSetTitle: liveQuizProgress?.title,
        currentLessonCode: liveQuizProgress?.lessonCode,
        currentQuestionIndex: liveQuizProgress
          ? liveQuizProgress.questionIndex + 1
          : undefined,
        currentTotalQuestions: liveQuizProgress?.totalQuestions,
        currentScoreSoFar: liveQuizProgress?.scoreSoFar,
        classId: activeClass?.id,
        className: activeClass?.name,
        levelId: activeClass?.levelId || student.activeLevelIds?.[0] || 'B2',
        teacherIds,
        country: student.country,
        timeZone: student.timeZone,
      });
    },
    [
      enabled,
      student,
      activeClass,
      teacherIds,
      currentPage,
      currentActivity,
      liveQuizProgress,
    ]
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
      if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;
      lastInteractionRef.current = Date.now();
      await logStudentActivityEvent({
        studentId: student.uid,
        studentName: student.displayName || student.email || 'Student',
        classId: activeClass?.id,
        className: activeClass?.name,
        levelId: activeClass?.levelId || student.activeLevelIds?.[0] || 'B2',
        teacherIds,
        type,
        details,
        ...extra,
      });
    },
    [enabled, student, activeClass, teacherIds]
  );

  // Track user interactions & visibility changes
  useEffect(() => {
    if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;

    const markActive = () => {
      const wasIdle = statusRef.current === 'idle';
      lastInteractionRef.current = Date.now();
      if (wasIdle && document.visibilityState === 'visible') {
        void sendPresenceHeartbeat('online');
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void sendPresenceHeartbeat('offline');
      } else {
        lastInteractionRef.current = Date.now();
        void sendPresenceHeartbeat('online');
      }
    };

    const handlePageHide = () => {
      void sendPresenceHeartbeat('offline');
    };

    window.addEventListener('mousemove', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('click', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });
    window.addEventListener('scroll', markActive, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('mousemove', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('click', markActive);
      window.removeEventListener('touchstart', markActive);
      window.removeEventListener('scroll', markActive);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [enabled, student?.uid, sendPresenceHeartbeat]);

  // Immediate heartbeat when page or live quiz question changes + 60-second interval while visible
  useEffect(() => {
    if (!enabled || !student?.uid || student.uid.startsWith('demo_')) return;
    if (document.visibilityState === 'visible') {
      void sendPresenceHeartbeat();
    }
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void sendPresenceHeartbeat();
      }
    }, 60000);
    return () => window.clearInterval(interval);
  }, [
    enabled,
    student?.uid,
    currentPage,
    currentActivity,
    liveQuizProgress?.setId,
    liveQuizProgress?.questionIndex,
    liveQuizProgress?.scoreSoFar,
    sendPresenceHeartbeat,
  ]);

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
// Student First Sign-In Privacy Notice Banner / Modal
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
        {isMy ? 'နားလည်ပါပြီ ✓' : 'Got it, I understand ✓'}
      </button>
    </div>
  );
};

// ==========================================
// Main Teacher & Owner Student Activity Monitor Workspace
// ==========================================

interface StudentActivityMonitorWorkspaceProps {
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
  initialClassFilter?: string;
  initialStudentId?: string | null;
  retentionDays?: number;
  onOpenMarkingQueue?: (studentId?: string, itemId?: string) => void;
}

type SortKey =
  | 'name'
  | 'status'
  | 'weekMinutes'
  | 'weekSets'
  | 'weekAvg'
  | 'overallLessons'
  | 'overallAvg'
  | 'attendancePct'
  | 'streak'
  | 'pendingCount'
  | 'flagsCount';

export const StudentActivityMonitorWorkspace: React.FC<
  StudentActivityMonitorWorkspaceProps
> = ({
  viewerProfile,
  isOwnerOrAdmin,
  users,
  classes,
  enrollments,
  levels,
  sessions,
  attendance,
  quizzes,
  quizAttempts,
  submissions,
  lessonItems,
  studentMastery = [],
  initialClassFilter = 'ALL',
  initialStudentId = null,
  retentionDays = 180,
  onOpenMarkingQueue,
}) => {
  const { lang } = useTranslation();
  const isMy = lang === 'my';
  const viewerTimeZone = viewerProfile?.timeZone || 'Asia/Yangon';
  const viewerUid = viewerProfile?.uid || '';

  const [presenceMap, setPresenceMap] = useState<Record<string, StudentPresenceDoc>>({});
  const [activityEvents, setActivityEvents] = useState<StudentActivityEvent[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [classFilter, setClassFilter] = useState<string>(initialClassFilter);
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [flagFilter, setFlagFilter] = useState<
    'ALL' | 'ONLINE' | 'INACTIVE_7D' | 'LOW_AVG_60' | 'MISSED_2' | 'PENDING_MARKING'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    initialStudentId
  );

  // Detail sub-filters & modals
  const [eventTypeFilter, setEventTypeFilter] = useState<string>('ALL');
  const [eventDateFilter, setEventDateFilter] = useState<string>('');
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);

  // Modals for Student Detail Actions
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedQuizIdsToAssign, setSelectedQuizIdsToAssign] = useState<string[]>([]);
  const [assignDueDate, setAssignDueDate] = useState('');
  const [assigningPractice, setAssigningPractice] = useState(false);

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [privateNoteDraft, setPrivateNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [alertPopoverOpen, setAlertPopoverOpen] = useState(false);
  const [alertSettings, setAlertSettings] = useState<TeacherAlertSettings>(
    viewerProfile?.teacherAlertSettings || {
      inactive7d: true,
      lowScore60: true,
      missed2Classes: true,
      newMarking: true,
    }
  );
  const [statusBanner, setStatusBanner] = useState('');

  useEffect(() => {
    setClassFilter(initialClassFilter);
  }, [initialClassFilter]);

  useEffect(() => {
    if (initialStudentId) setSelectedStudentId(initialStudentId);
  }, [initialStudentId]);

  // Refresh clock every 30s so "Idle 3 min" / "Last seen X min ago" stays accurate
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe live to presence & activityEvents (strictly scoped by role)
  useEffect(() => {
    if (!viewerUid || viewerUid.startsWith('demo_')) return;

    const presenceQuery = isOwnerOrAdmin
      ? query(collection(db, 'presence'), limit(200))
      : query(collection(db, 'presence'), where('teacherIds', 'array-contains', viewerUid), limit(200));

    const eventsQuery = isOwnerOrAdmin
      ? query(collection(db, 'activityEvents'), limit(250))
      : query(
          collection(db, 'activityEvents'),
          where('teacherIds', 'array-contains', viewerUid),
          limit(250)
        );

    const unsubPresence = onSnapshot(
      presenceQuery,
      (snap) => {
        const next: Record<string, StudentPresenceDoc> = {};
        snap.docs.forEach((d) => {
          const docData = d.data() as StudentPresenceDoc;
          next[docData.studentId || d.id] = docData;
        });
        setPresenceMap(next);
      },
      () => {}
    );

    const unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StudentActivityEvent);
        list.sort(
          (a, b) =>
            (toEpochMs(b.createdAt) || toEpochMs(b.createdAtIso)) -
            (toEpochMs(a.createdAt) || toEpochMs(a.createdAtIso))
        );
        setActivityEvents(list);
      },
      () => {}
    );

    return () => {
      unsubPresence();
      unsubEvents();
    };
  }, [viewerUid, isOwnerOrAdmin]);

  // Automatic 180-day cleanup trigger for Owner once per session
  useEffect(() => {
    if (!isOwnerOrAdmin || viewerProfile?.role !== 'owner' || !viewerUid) return;
    if (viewerUid.startsWith('demo_')) return;
    const key = `heinfinity_activity_cleanup_${viewerUid}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    void cleanupExpiredActivityEvents(retentionDays, {
      uid: viewerProfile.uid,
      email: viewerProfile.email,
      role: viewerProfile.role,
    });
  }, [isOwnerOrAdmin, viewerProfile, viewerUid, retentionDays]);

  // Visible classes for this teacher or owner
  const visibleClasses = useMemo(() => {
    if (isOwnerOrAdmin) return classes;
    return classes.filter((c) => (c.teacherIds || []).includes(viewerUid));
  }, [classes, isOwnerOrAdmin, viewerUid]);

  // Assigned students (Teachers ONLY see students in classes where they are in teacherIds)
  const assignedStudents = useMemo(() => {
    const visibleClassIds = new Set(visibleClasses.map((c) => c.id));
    const allowedStudentIds = new Set<string>();

    visibleClasses.forEach((c) => {
      (c.studentIds || []).forEach((sid) => allowedStudentIds.add(sid));
    });
    enrollments.forEach((enr) => {
      if (visibleClassIds.has(enr.classId) && enr.status !== 'Dropped') {
        allowedStudentIds.add(enr.studentId);
      }
    });

    if (isOwnerOrAdmin) {
      return users.filter(
        (u) => u.role === 'student' || allowedStudentIds.has(u.uid)
      );
    }
    return users.filter((u) => allowedStudentIds.has(u.uid));
  }, [users, visibleClasses, enrollments, isOwnerOrAdmin]);

  // Compute rich row metrics per student
  const studentRows = useMemo(() => {
    const sevenDaysAgoMs = nowMs - 7 * 86400000;
    const startOfTodayMs = new Date(nowMs).setHours(0, 0, 0, 0);
    const todayIso = new Date(nowMs).toISOString().slice(0, 10);

    return assignedStudents.map((stu) => {
      const stuClasses = visibleClasses.filter(
        (c) =>
          (c.studentIds || []).includes(stu.uid) ||
          enrollments.some(
            (e) =>
              e.studentId === stu.uid &&
              e.classId === c.id &&
              e.status !== 'Dropped'
          )
      );
      const primaryClass = stuClasses[0] || null;
      const levelId =
        primaryClass?.levelId || stu.activeLevelIds?.[0] || 'B2';

      const presence = presenceMap[stu.uid];
      const presenceInfo = getEffectivePresenceState(
        presence,
        nowMs,
        viewerTimeZone,
        isMy
      );

      const stuAttempts = quizAttempts
        .filter((a) => a.studentId === stu.uid && !a.isDemoPart7)
        .sort(
          (a, b) =>
            Date.parse(b.submittedAt || '') - Date.parse(a.submittedAt || '')
        );

      const stuSubmissions = submissions.filter(
        (s) => s.studentId === stu.uid && !s.isDemoPart7
      );

      const stuEvents = activityEvents.filter((e) => e.studentId === stu.uid);

      // Last active time across presence, events, attempts, submissions
      const latestAttemptMs = stuAttempts[0]
        ? Date.parse(stuAttempts[0].submittedAt || '') || 0
        : 0;
      const latestEventMs = stuEvents[0]
        ? toEpochMs(stuEvents[0].createdAt) || toEpochMs(stuEvents[0].createdAtIso)
        : 0;
      const lastSeenMs = Math.max(
        presenceInfo.lastActiveMs,
        latestAttemptMs,
        latestEventMs
      );

      // If presence document doesn't exist yet, derive badge from latest event/attempt
      const displayBadgeText =
        presenceInfo.lastActiveMs > 0
          ? presenceInfo.badgeText
          : lastSeenMs > 0
          ? `⚪ ${formatLastSeenInTimeZone(lastSeenMs, nowMs, viewerTimeZone, isMy)}`
          : isMy
          ? '⚪ လှုပ်ရှားမှု မရှိသေးပါ'
          : '⚪ No activity yet';

      // What they're doing now
      const currentActivityText =
        presenceInfo.effectiveStatus === 'online' ||
        presenceInfo.effectiveStatus === 'idle'
          ? presence?.currentActivity ||
            (presence?.currentPage
              ? `Viewing ${presence.currentPage}`
              : 'Online on Student Portal')
          : stuEvents[0]
          ? stuEvents[0].details
          : stuAttempts[0]
          ? `Completed ${stuAttempts[0].quizTitle} (${stuAttempts[0].scorePct}%)`
          : isMy
          ? 'လှုပ်ရှားမှု မရှိသေးပါ'
          : 'No activity yet';

      // This week stats (last 7 days)
      const weekAttempts = stuAttempts.filter(
        (a) => (Date.parse(a.submittedAt || '') || 0) >= sevenDaysAgoMs
      );
      const weekMinutes = Math.round(
        weekAttempts.reduce((sum, a) => sum + (a.timeTakenSeconds || 0), 0) / 60
      );
      const weekSetsDone = new Set(weekAttempts.map((a) => a.quizId)).size;
      const weekAvgPct =
        weekAttempts.length > 0
          ? Math.round(
              weekAttempts.reduce((sum, a) => sum + (a.scorePct || 0), 0) /
                weekAttempts.length
            )
          : null;

      // Overall stats
      const plannedSessions = primaryClass
        ? sessions.filter(
            (s) => s.classId === primaryClass.id && s.status !== 'Cancelled'
          )
        : [];
      const plannedLessonsCount =
        plannedSessions.length > 0
          ? plannedSessions.length
          : primaryClass?.selectedLessonCodes?.length || 36;

      const completedLessonCodes = new Set<string>();
      stuAttempts.forEach((a) => {
        if (a.lessonCode) completedLessonCodes.add(a.lessonCode);
        else if (a.quizId) completedLessonCodes.add(a.quizId);
      });
      const lessonsDoneCount = completedLessonCodes.size;

      const overallAvgPct =
        stuAttempts.length > 0
          ? Math.round(
              stuAttempts.reduce((sum, a) => sum + (a.scorePct || 0), 0) /
                stuAttempts.length
            )
          : null;

      // Attendance % & consecutive missed classes
      const stuClassIds = new Set(stuClasses.map((c) => c.id));
      const pastClassSessions = sessions
        .filter(
          (s) =>
            stuClassIds.has(s.classId) &&
            s.status !== 'Cancelled' &&
            s.date <= todayIso
        )
        .sort((a, b) => b.date.localeCompare(a.date));

      const stuAttendance = attendance.filter((a) => a.studentId === stu.uid);
      const attendedCount = stuAttendance.filter(
        (a) => a.status === 'Present' || a.status === 'Late'
      ).length;
      const totalRecordedAttendance = stuAttendance.filter(
        (a) => a.status !== 'Excused'
      ).length;
      const attendancePct =
        totalRecordedAttendance > 0
          ? Math.round((attendedCount / totalRecordedAttendance) * 100)
          : null;

      // Check missed classes (2+ missed classes or 2 in a row)
      const absentRecords = stuAttendance.filter((a) => a.status === 'Absent');
      let missedTwoInARow = false;
      if (pastClassSessions.length >= 2) {
        const latestTwo = pastClassSessions.slice(0, 2);
        missedTwoInARow = latestTwo.every((sess) =>
          stuAttendance.some(
            (a) => a.sessionId === sess.id && a.status === 'Absent'
          )
        );
      }
      const hasMissed2Flag = absentRecords.length >= 2 || missedTwoInARow;

      // Streak from StudentMasteryDoc or distinct practice dates
      const masteryDoc = studentMastery.find((m) => m.studentId === stu.uid);
      const streakDays = masteryDoc?.streakDays || 0;

      // Pending writing/speaking waiting for marking (unified & deduplicated with Marking Queue)
      const pendingMarkingItems = buildUnifiedMarkingItems({
        submissions: stuSubmissions,
        quizAttempts: stuAttempts,
        classes: stuClasses,
        studentId: stu.uid,
      }).filter((item) => item.status === 'pending');
      const pendingMarkingCount = pendingMarkingItems.length;

      // Overdue practice sets
      const attemptedQuizIds = new Set(stuAttempts.map((a) => a.quizId));
      const overduePracticeCount = quizzes.filter((q) => {
        if (!q.published) return false;
        const matchesClassOrLevel =
          (primaryClass && q.classId === primaryClass.id) ||
          (!q.classId && q.levelId === levelId);
        if (!matchesClassOrLevel) return false;
        if (
          q.assignedTarget === 'students' &&
          !(q.assignedStudentIds || []).includes(stu.uid)
        ) {
          return false;
        }
        if (!q.closeAt) return false;
        const closeDate = q.closeAt.slice(0, 10);
        return closeDate < todayIso && !attemptedQuizIds.has(q.id);
      }).length;

      // Flags
      const isInactive7d =
        lastSeenMs === 0 || nowMs - lastSeenMs >= 7 * 86400000;
      const isLowAvg60 =
        overallAvgPct !== null && overallAvgPct < 60;

      const flags: { id: string; label: string; color: 'red' | 'orange' }[] = [];
      if (isInactive7d) {
        flags.push({
          id: 'INACTIVE_7D',
          label: isMy ? '🔴 ၇ ရက်+ ပျက်ကွက်' : '🔴 inactive 7+ days',
          color: 'red',
        });
      }
      if (isLowAvg60) {
        flags.push({
          id: 'LOW_AVG_60',
          label: isMy ? '🟠 ပျမ်းမျှ 60% အောက်' : '🟠 average below 60%',
          color: 'orange',
        });
      }
      if (hasMissed2Flag) {
        flags.push({
          id: 'MISSED_2',
          label: isMy ? '🟠 အတန်း ၂ ကြိမ်+ ပျက်' : '🟠 2+ missed classes',
          color: 'orange',
        });
      }

      const activeToday = lastSeenMs >= startOfTodayMs;
      const activeThisWeek = lastSeenMs >= sevenDaysAgoMs;

      return {
        student: stu,
        stuClasses,
        primaryClass,
        levelId,
        presence,
        presenceInfo,
        displayBadgeText,
        lastSeenMs,
        currentActivityText,
        weekMinutes,
        weekSetsDone,
        weekAvgPct,
        lessonsDoneCount,
        plannedLessonsCount,
        overallAvgPct,
        attendancePct,
        streakDays,
        pendingMarkingCount,
        pendingMarkingItems,
        overduePracticeCount,
        flags,
        isInactive7d,
        isLowAvg60,
        hasMissed2Flag,
        activeToday,
        activeThisWeek,
        stuAttempts,
        stuSubmissions,
        stuEvents,
        stuAttendance,
      };
    });
  }, [
    assignedStudents,
    visibleClasses,
    enrollments,
    presenceMap,
    nowMs,
    viewerTimeZone,
    isMy,
    quizAttempts,
    submissions,
    activityEvents,
    sessions,
    attendance,
    studentMastery,
    quizzes,
  ]);

  // Filter & sort rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = studentRows.filter((row) => {
      if (
        classFilter !== 'ALL' &&
        !row.stuClasses.some((c) => c.id === classFilter)
      ) {
        return false;
      }
      if (levelFilter !== 'ALL' && !isSameLevel(row.levelId, levelFilter)) {
        return false;
      }
      if (flagFilter === 'ONLINE' && row.presenceInfo.effectiveStatus !== 'online') {
        return false;
      }
      if (flagFilter === 'INACTIVE_7D' && !row.isInactive7d) {
        return false;
      }
      if (flagFilter === 'LOW_AVG_60' && !row.isLowAvg60) {
        return false;
      }
      if (flagFilter === 'MISSED_2' && !row.hasMissed2Flag) {
        return false;
      }
      if (flagFilter === 'PENDING_MARKING' && row.pendingMarkingCount === 0) {
        return false;
      }
      if (q) {
        const hay = `${row.student.displayName} ${row.student.nickname || ''} ${
          row.student.email
        } ${row.primaryClass?.name || ''} ${row.levelId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const statusWeight = (s: StudentPresenceStatus) =>
      s === 'online' ? 3 : s === 'idle' ? 2 : 1;

    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = (a.student.displayName || '').localeCompare(
            b.student.displayName || ''
          );
          break;
        case 'status':
          cmp =
            statusWeight(a.presenceInfo.effectiveStatus) -
              statusWeight(b.presenceInfo.effectiveStatus) ||
            a.lastSeenMs - b.lastSeenMs;
          break;
        case 'weekMinutes':
          cmp = a.weekMinutes - b.weekMinutes;
          break;
        case 'weekSets':
          cmp = a.weekSetsDone - b.weekSetsDone;
          break;
        case 'weekAvg':
          cmp = (a.weekAvgPct ?? -1) - (b.weekAvgPct ?? -1);
          break;
        case 'overallLessons':
          cmp = a.lessonsDoneCount - b.lessonsDoneCount;
          break;
        case 'overallAvg':
          cmp = (a.overallAvgPct ?? -1) - (b.overallAvgPct ?? -1);
          break;
        case 'attendancePct':
          cmp = (a.attendancePct ?? -1) - (b.attendancePct ?? -1);
          break;
        case 'streak':
          cmp = a.streakDays - b.streakDays;
          break;
        case 'pendingCount':
          cmp =
            a.pendingMarkingCount +
            a.overduePracticeCount -
            (b.pendingMarkingCount + b.overduePracticeCount);
          break;
        case 'flagsCount':
          cmp = a.flags.length - b.flags.length;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return filtered;
  }, [studentRows, classFilter, levelFilter, flagFilter, searchQuery, sortKey, sortDir]);

  // School Overview Metrics (Owner view & Teacher summary)
  const overviewStats = useMemo(() => {
    const onlineNow = studentRows.filter(
      (r) => r.presenceInfo.effectiveStatus === 'online'
    ).length;
    const idleNow = studentRows.filter(
      (r) => r.presenceInfo.effectiveStatus === 'idle'
    ).length;
    const activeToday = studentRows.filter((r) => r.activeToday).length;
    const activeThisWeek = studentRows.filter((r) => r.activeThisWeek).length;
    const inactive7d = studentRows.filter((r) => r.isInactive7d).length;
    const totalMarkingBacklog = studentRows.reduce(
      (s, r) => s + r.pendingMarkingCount,
      0
    );

    // Average % per level
    const byLevel: { levelId: string; avgPct: number | null; count: number }[] = [];
    const levelMap = new Map<string, number[]>();
    studentRows.forEach((r) => {
      if (!levelMap.has(r.levelId)) levelMap.set(r.levelId, []);
      if (r.overallAvgPct !== null) {
        levelMap.get(r.levelId)!.push(r.overallAvgPct);
      }
    });
    levelMap.forEach((scores, lvl) => {
      const count = studentRows.filter((r) => r.levelId === lvl).length;
      const avgPct =
        scores.length > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : null;
      byLevel.push({ levelId: lvl, avgPct, count });
    });

    // Average % per class
    const byClass = visibleClasses.map((cls) => {
      const clsRows = studentRows.filter((r) =>
        r.stuClasses.some((c) => c.id === cls.id)
      );
      const validScores = clsRows
        .map((r) => r.overallAvgPct)
        .filter((v): v is number => v !== null);
      const avgPct =
        validScores.length > 0
          ? Math.round(
              validScores.reduce((a, b) => a + b, 0) / validScores.length
            )
          : null;
      return {
        classId: cls.id,
        className: cls.name,
        levelId: cls.levelId,
        studentCount: clsRows.length,
        avgPct,
      };
    });

    return {
      onlineNow,
      idleNow,
      activeToday,
      activeThisWeek,
      inactive7d,
      totalMarkingBacklog,
      byLevel,
      byClass,
    };
  }, [studentRows, visibleClasses]);

  // Active Teacher Alerts list
  const teacherAlerts = useMemo(() => {
    const list: {
      id: string;
      studentId: string;
      studentName: string;
      type: 'inactive7d' | 'lowScore60' | 'missed2Classes' | 'newMarking';
      text: string;
      severity: 'red' | 'orange' | 'crimson';
    }[] = [];

    studentRows.forEach((r) => {
      if (alertSettings.newMarking && r.pendingMarkingCount > 0) {
        list.push({
          id: `mark_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'newMarking',
          text: `${r.student.displayName}: ${r.pendingMarkingCount} writing/speaking submission(s) waiting to mark`,
          severity: 'crimson',
        });
      }
      if (alertSettings.inactive7d && r.isInactive7d) {
        list.push({
          id: `inact_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'inactive7d',
          text: `${r.student.displayName} has been inactive for 7+ days`,
          severity: 'red',
        });
      }
      if (alertSettings.lowScore60 && r.isLowAvg60) {
        list.push({
          id: `low_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'lowScore60',
          text: `${r.student.displayName} has a practice average of ${r.overallAvgPct}% (below 60%)`,
          severity: 'orange',
        });
      }
      if (alertSettings.missed2Classes && r.hasMissed2Flag) {
        list.push({
          id: `miss_${r.student.uid}`,
          studentId: r.student.uid,
          studentName: r.student.displayName,
          type: 'missed2Classes',
          text: `${r.student.displayName} missed 2+ classes`,
          severity: 'orange',
        });
      }
    });
    return list;
  }, [studentRows, alertSettings]);

  const handleToggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Student Name',
      'Email',
      'Class',
      'Level',
      'Status',
      'Doing Now',
      'This Week Practice Mins',
      'This Week Sets Done',
      'This Week Average %',
      'Overall Lessons Done',
      'Overall Planned Lessons',
      'Overall Practice Average %',
      'Attendance %',
      'Streak Days',
      'Pending Marking',
      'Overdue Practice',
      'Flags',
    ];
    const rows = filteredRows.map((r) => [
      r.student.displayName,
      r.student.email,
      r.primaryClass?.name || 'Unassigned',
      r.levelId,
      r.displayBadgeText,
      r.currentActivityText,
      String(r.weekMinutes),
      String(r.weekSetsDone),
      r.weekAvgPct !== null ? `${r.weekAvgPct}%` : '—',
      String(r.lessonsDoneCount),
      String(r.plannedLessonsCount),
      r.overallAvgPct !== null ? `${r.overallAvgPct}%` : '—',
      r.attendancePct !== null ? `${r.attendancePct}%` : '—',
      String(r.streakDays),
      String(r.pendingMarkingCount),
      String(r.overduePracticeCount),
      r.flags.map((f) => f.label).join(' | '),
    ]);

    const csvContent = [headers, ...rows]
      .map((line) =>
        line.map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heinfinity_students_activity_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleAlertSetting = async (key: keyof TeacherAlertSettings) => {
    const next: TeacherAlertSettings = {
      ...alertSettings,
      [key]: !alertSettings[key],
    };
    setAlertSettings(next);
    if (viewerUid && !viewerUid.startsWith('demo_')) {
      await saveTeacherAlertSettings(viewerUid, next);
    }
  };

  const selectedRow = useMemo(
    () =>
      selectedStudentId
        ? studentRows.find((r) => r.student.uid === selectedStudentId) || null
        : null,
    [selectedStudentId, studentRows]
  );

  // ==========================================
  // Student Detail Actions
  // ==========================================

  const handleSendMessageToStudent = async () => {
    if (!selectedRow || !viewerProfile || !messageText.trim()) return;
    setSendingMessage(true);
    try {
      await createDirectMessage(
        {
          id: '',
          studentId: selectedRow.student.uid,
          studentName: selectedRow.student.displayName,
          guardianUid: selectedRow.student.guardianUid,
          teacherIds: selectedRow.primaryClass?.teacherIds || [viewerProfile.uid],
          senderUid: viewerProfile.uid,
          senderName: viewerProfile.displayName || 'Teacher Hein',
          senderRole: viewerProfile.role,
          body: messageText.trim(),
          createdAt: new Date().toISOString(),
        },
        {
          uid: viewerProfile.uid,
          email: viewerProfile.email,
          role: viewerProfile.role,
        }
      );
      setMessageText('');
      setMessageModalOpen(false);
      setStatusBanner(`Message sent to ${selectedRow.student.displayName}.`);
    } finally {
      setSendingMessage(false);
    }
  };

  const handleSavePrivateNote = async () => {
    if (!selectedRow) return;
    setSavingNote(true);
    try {
      await saveStudentPrivateTeacherNote(
        selectedRow.student.uid,
        privateNoteDraft
      );
      setNoteModalOpen(false);
      setStatusBanner(
        `Saved private teacher note for ${selectedRow.student.displayName}.`
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleAssignPracticeSets = async () => {
    if (!selectedRow || !viewerProfile || selectedQuizIdsToAssign.length === 0)
      return;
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
          new Set([
            ...(targetQuiz.assignedStudentIds || []),
            selectedRow.student.uid,
          ])
        );
        const nextReleaseByClass = {
          ...(targetQuiz.releaseModeByClass || {}),
          ...(selectedRow.primaryClass
            ? { [selectedRow.primaryClass.id]: 'open_now' as const }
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
      setAssignModalOpen(false);
      setSelectedQuizIdsToAssign([]);
      setStatusBanner(
        `Assigned ${selectedQuizIdsToAssign.length} practice set(s) to ${selectedRow.student.displayName}.`
      );
    } finally {
      setAssigningPractice(false);
    }
  };

  // Resolve any Firestore-chunked audio/file URLs in the selected student's pending marking items
  const selectedPendingAssetUrls = useMemo(() => {
    const urls: string[] = [];
    const items = selectedRow?.pendingMarkingItems || [];
    items.forEach((item) => {
      if (item.linkUrl && isFirestoreAssetUrl(item.linkUrl)) urls.push(item.linkUrl);
      item.reviewAnswers.forEach((ans) => {
        const raw = (ans.userAnswer || '').trim();
        if (isFirestoreAssetUrl(raw)) urls.push(raw);
      });
    });
    return urls;
  }, [selectedRow]);
  const resolvedPendingAssetUrls = useResolvedAssetUrlMap(selectedPendingAssetUrls);

  // ==========================================
  // Render Student Detail Page when a student is clicked
  // ==========================================

  if (selectedRow) {
    const stu = selectedRow.student;
    const pres = selectedRow.presence;
    const isPractisingLive =
      selectedRow.presenceInfo.effectiveStatus !== 'offline' &&
      Boolean(pres?.currentSetId || pres?.currentQuestionIndex);

    // Filter student events
    const filteredEvents = selectedRow.stuEvents.filter((ev) => {
      if (eventTypeFilter !== 'ALL' && ev.type !== eventTypeFilter) return false;
      if (eventDateFilter) {
        const iso = (ev.createdAtIso || '').slice(0, 10);
        if (iso !== eventDateFilter) return false;
      }
      return true;
    });

    // Per-skill breakdown (Grammar, Vocabulary, Pronunciation, Communication, Writing, optional Speaking)
    const targetSkills = [
      'Grammar',
      'Vocabulary',
      'Pronunciation',
      'Communication',
      'Writing',
      'Speaking',
    ] as const;

    const skillMetrics = targetSkills.map((sk) => {
      let earned = 0;
      let total = 0;
      selectedRow.stuAttempts.forEach((att) => {
        (att.answers || []).forEach((ans) => {
          if (ans.skipped) return;
          const ansSkill = ans.skill || att.skill || 'Grammar';
          if (ansSkill.toLowerCase() === sk.toLowerCase()) {
            earned += ans.pointsEarned || 0;
            total += ans.maxPoints || 1;
          }
        });
      });
      selectedRow.stuSubmissions.forEach((sub) => {
        if (
          sub.status === 'Graded' &&
          typeof sub.score === 'number' &&
          sub.assessmentType.toLowerCase() === sk.toLowerCase()
        ) {
          earned += sub.score;
          total += sub.maxScore || 20;
        }
      });
      const pct = total > 0 ? Math.round((earned / total) * 100) : null;
      return {
        skill: sk,
        isOptional: sk === 'Speaking',
        pct,
      };
    });

    // Per-lesson progress table & weakest lessons
    const studentLevelLessons = lessonItems
      .filter(
        (li) =>
          li.levelId === selectedRow.levelId &&
          (!li.classId ||
            selectedRow.stuClasses.some((c) => c.id === li.classId))
      )
      .sort((a, b) => a.unitNumber - b.unitNumber || a.order - b.order);

    const perLessonStats = studentLevelLessons.map((li) => {
      const code = li.lessonCode || li.id;
      const matchingAttempts = selectedRow.stuAttempts.filter(
        (a) =>
          a.lessonCode === li.lessonCode ||
          a.quizId === li.practiceSetId ||
          (li.lessonCode && a.quizTitle.includes(li.lessonCode))
      );
      const done = matchingAttempts.length > 0;
      const bestPct = done
        ? Math.max(...matchingAttempts.map((a) => a.scorePct || 0))
        : null;
      const totalSec = matchingAttempts.reduce(
        (s, a) => s + (a.timeTakenSeconds || 0),
        0
      );
      return {
        id: li.id,
        code,
        unitNumber: li.unitNumber,
        title: li.title,
        done,
        bestPct,
        attemptsCount: matchingAttempts.length,
        timeSpentMinutes: Math.max(done ? 1 : 0, Math.round(totalSec / 60)),
      };
    });

    const weakestLessons = [...perLessonStats]
      .filter((l) => l.done && l.bestPct !== null)
      .sort((a, b) => (a.bestPct ?? 100) - (b.bestPct ?? 100))
      .slice(0, 5);

    // Practice-minutes chart by week (last 6 weeks)
    const weeklyChart = Array.from({ length: 6 }, (_, i) => {
      const weekEndMs = nowMs - (5 - i) * 7 * 86400000;
      const weekStartMs = weekEndMs - 7 * 86400000;
      const label = new Date(weekStartMs).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
      });
      const mins = Math.round(
        selectedRow.stuAttempts
          .filter((a) => {
            const ms = Date.parse(a.submittedAt || '') || 0;
            return ms >= weekStartMs && ms <= weekEndMs;
          })
          .reduce((s, a) => s + (a.timeTakenSeconds || 0), 0) / 60
      );
      return { label, mins };
    });
    const maxWeekMins = Math.max(15, ...weeklyChart.map((w) => w.mins));

    // Available practice sets for Assign Practice modal
    const assignableQuizzes = quizzes.filter(
      (q) =>
        q.published &&
        (q.levelId === selectedRow.levelId ||
          (selectedRow.primaryClass && q.classId === selectedRow.primaryClass.id))
    );

    return (
      <div className="space-y-6">
        {/* Back button & status banner */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedStudentId(null)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#1B1B1F] dark:text-white hover:bg-[#FFF2EC] transition"
          >
            <ArrowLeft className="w-4 h-4 text-[#8A1F31]" />
            <span>
              {isMy ? 'ကျောင်းသားစာရင်းသို့ ပြန်သွားရန်' : 'Back to My Students'}
            </span>
          </button>

          {statusBanner && (
            <div className="px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200">
              {statusBanner}
            </div>
          )}
        </div>

        {/* 1. Student Header Card */}
        <div className="rounded-2xl border border-[#8A1F31]/20 bg-[#FFF2EC] dark:bg-slate-900 dark:border-slate-800 p-6 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-16 h-16 rounded-2xl bg-[#8A1F31] text-white font-extrabold text-2xl flex items-center justify-center shrink-0 shadow">
                {(stu.displayName || 'S').slice(0, 1).toUpperCase()}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-2xl font-extrabold text-[#1B1B1F] dark:text-white">
                    {stu.displayName}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border ${selectedRow.presenceInfo.pillClass}`}
                  >
                    {selectedRow.displayBadgeText}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white text-xs font-extrabold">
                    Level {selectedRow.levelId}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2">
                  <span className="font-semibold">
                    {selectedRow.primaryClass?.name || 'No class assigned'}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5 text-[#8A1F31]" />
                    {getCountryFlag(stu.country)}{' '}
                    {stu.countryName || stu.country || 'Myanmar'} (
                    {getShortTimeZoneLabel(stu.timeZone || 'Asia/Yangon')})
                  </span>
                  <span>·</span>
                  <span>
                    {isMy ? 'စတင်ဝင်ရောက်သည့်ရက်:' : 'Joined:'}{' '}
                    {(stu.createdAt || '').slice(0, 10) || '—'}
                  </span>
                </div>

                {selectedRow.flags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    {selectedRow.flags.map((f) => (
                      <span
                        key={f.id}
                        className={`px-2.5 py-1 rounded-md text-xs font-extrabold border ${
                          f.color === 'red'
                            ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                            : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {f.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons: Send message, Assign practice, Add private teacher note, Mark writing/speaking */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMessageModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-bold shadow-sm transition"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{isMy ? 'စာပို့ရန်' : 'Send message'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAssignModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300 hover:bg-[#FFF2EC] text-xs font-bold transition"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{isMy ? 'လေ့ကျင့်ခန်း တာဝန်ပေးရန်' : 'Assign practice'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrivateNoteDraft(stu.privateNotes || '');
                  setNoteModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 text-xs font-bold transition"
              >
                <StickyNote className="w-4 h-4" />
                <span>{isMy ? 'ဆရာ သီးသန့်မှတ်စု' : 'Add private teacher note'}</span>
              </button>
              {onOpenMarkingQueue && (
                <button
                  type="button"
                  onClick={() => onOpenMarkingQueue(stu.uid)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#FFD23F] hover:bg-amber-300 text-[#1B1B1F] text-xs font-extrabold transition cursor-pointer"
                >
                  <FileCheck className="w-4 h-4" />
                  <span>
                    {isMy ? 'Writing/Speaking အမှတ်ခြစ်ရန်' : 'Mark writing/speaking'}
                    {selectedRow.pendingMarkingCount > 0
                      ? ` (${selectedRow.pendingMarkingCount})`
                      : ''}
                  </span>
                </button>
              )}
            </div>
          </div>

          {stu.privateNotes && (
            <div className="mt-4 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-[#8A1F31]/15 p-3.5 text-xs text-slate-700 dark:text-slate-200">
              <span className="font-extrabold text-[#8A1F31] dark:text-amber-300 uppercase mr-2">
                {isMy ? 'ဆရာ၏ သီးသန့်မှတ်စု:' : 'Private Teacher Note:'}
              </span>
              {stu.privateNotes}
            </div>
          )}
        </div>

        {/* Pending Writing / Speaking Items Waiting for Teacher Marking */}
        {selectedRow.pendingMarkingItems.length > 0 && (
          <div className="rounded-2xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/25 p-5 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#8A5A12] dark:text-amber-300">
                  <FileCheck className="w-4 h-4" />
                  <span>
                    {isMy
                      ? `အမှတ်ခြစ်ရန် စောင့်နေသော Writing/Speaking (${selectedRow.pendingMarkingItems.length})`
                      : `Waiting for Teacher Marking (${selectedRow.pendingMarkingItems.length})`}
                  </span>
                </div>
                <p className="text-xs text-[#6E6468] dark:text-slate-300 mt-0.5">
                  {isMy
                    ? 'အောက်ပါ ကျောင်းသားတင်သွင်းထားသော အဖြေများကို တိုက်ရိုက်ဖတ်ရှုပြီး အမှတ်ခြစ်နိုင်ပါသည်။'
                    : 'Review what the student submitted below, or open any item directly in the Marking Queue to score and send feedback.'}
                </p>
              </div>
              {onOpenMarkingQueue && (
                <button
                  type="button"
                  onClick={() => onOpenMarkingQueue(stu.uid)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-bold transition cursor-pointer"
                >
                  <FileCheck className="w-3.5 h-3.5" />
                  <span>
                    {isMy ? 'Marking Queue တွင် အားလုံးဖွင့်ရန်' : 'Open all in Marking Queue'}
                  </span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              {selectedRow.pendingMarkingItems.map((item) => {
                const isSpeaking = item.assessmentType === 'Speaking';
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#EFE5E3] dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF2EC] dark:bg-[#2C1A1F] px-2 py-0.5 text-[11px] font-bold text-[#8A1F31] dark:text-[#FF9EB0]">
                            {isSpeaking ? (
                              <Mic className="w-3 h-3" />
                            ) : (
                              <FileText className="w-3 h-3" />
                            )}
                            {isSpeaking && item.isOptional
                              ? 'Speaking (optional)'
                              : item.assessmentType}
                          </span>
                          {item.lessonCode && (
                            <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                              {item.lessonCode}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.submittedAt
                              ? new Date(item.submittedAt).toLocaleString('en-GB', {
                                  timeZone: viewerTimeZone,
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : ''}
                          </span>
                          {item.autoScoreSummary && (
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              · {item.autoScoreSummary}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-bold text-[#1B1B1F] dark:text-white">
                          {item.title}
                        </h4>
                      </div>

                      {onOpenMarkingQueue && (
                        <button
                          type="button"
                          onClick={() => onOpenMarkingQueue(stu.uid, item.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFD23F] hover:bg-amber-300 text-[#1B1B1F] text-xs font-extrabold transition shrink-0 cursor-pointer"
                        >
                          <span>{isMy ? 'ဖွင့်ပြီး အမှတ်ခြစ်ရန် →' : 'Open & mark →'}</span>
                        </button>
                      )}
                    </div>

                    {/* Inline preview of what the student submitted */}
                    {item.kind === 'quiz_attempt' && item.reviewAnswers.length > 0 ? (
                      <div className="space-y-2">
                        {item.reviewAnswers.map((ans, idx) => {
                          const rawAns = (ans.userAnswer || '').trim();
                          const isCloudAudio =
                            isFirestoreAssetUrl(rawAns) &&
                            (isSpeaking || /\.(mp3|wav|m4a|ogg|webm)(\?|$)/i.test(rawAns));
                          const resolvedAnsUrl = resolvedPendingAssetUrls[rawAns] || rawAns;
                          return (
                            <div
                              key={`${ans.questionId || idx}`}
                              className="rounded-lg bg-[#FCF8F7] dark:bg-slate-800/70 border border-[#EFE5E3] dark:border-slate-700 p-3 text-xs space-y-1.5"
                            >
                              {ans.questionPrompt && (
                                <p className="font-semibold text-[#5C5256] dark:text-slate-300">
                                  {ans.questionPrompt}
                                </p>
                              )}
                              {rawAns.startsWith('data:audio/') ? (
                                <audio controls src={rawAns} className="w-full" />
                              ) : isCloudAudio ? (
                                resolvedPendingAssetUrls[rawAns] ? (
                                  <audio controls src={resolvedAnsUrl} className="w-full" />
                                ) : (
                                  <p className="text-[11px] text-slate-500">Loading voice recording…</p>
                                )
                              ) : rawAns.startsWith('http://') || rawAns.startsWith('https://') ? (
                                <a
                                  href={resolvedAnsUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 text-[#8A1F31] dark:text-[#FF9EB0] font-semibold underline"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  Open student link / voice note
                                </a>
                              ) : rawAns ? (
                                <p className="whitespace-pre-wrap text-[#1F1A1C] dark:text-slate-100 leading-relaxed">
                                  {rawAns}
                                </p>
                              ) : (
                                <p className="italic text-slate-400">(Submitted without text)</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {item.contentText && (
                          <div className="rounded-lg bg-[#FCF8F7] dark:bg-slate-800/70 border border-[#EFE5E3] dark:border-slate-700 p-3 text-xs whitespace-pre-wrap text-[#1F1A1C] dark:text-slate-100 leading-relaxed">
                            {item.contentText}
                          </div>
                        )}
                        {item.linkUrl &&
                          (item.linkUrl.startsWith('data:audio/') ? (
                            <audio controls src={item.linkUrl} className="w-full" />
                          ) : isFirestoreAssetUrl(item.linkUrl) &&
                            (isSpeaking || /\.(mp3|wav|m4a|ogg|webm)(\?|$)/i.test(item.linkUrl)) ? (
                            resolvedPendingAssetUrls[item.linkUrl] ? (
                              <audio
                                controls
                                src={resolvedPendingAssetUrls[item.linkUrl]}
                                className="w-full"
                              />
                            ) : (
                              <p className="text-[11px] text-slate-500">Loading voice recording…</p>
                            )
                          ) : (
                            <a
                              href={resolvedPendingAssetUrls[item.linkUrl] || item.linkUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0] underline"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open student attachment / link
                            </a>
                          ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Practice Levels Section (Owner & Teacher) */}
        <StudentPracticeLevelsCard
          student={stu}
          classes={classes}
          enrollments={enrollments}
          actor={{
            uid: viewerProfile?.uid || viewerUid,
            email: viewerProfile?.email || 'teacher@heinfinity.org',
            role: viewerProfile?.role || (isOwnerOrAdmin ? 'owner' : 'teacher'),
          }}
          onNotify={(msg) => setStatusBanner(msg)}
        />

        {/* 2. LIVE NOW Card (updates live when student is practising or online) */}
        <div
          className={`rounded-2xl border p-5 shadow-sm ${
            isPractisingLive
              ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span
                className={`w-3 h-3 rounded-full ${selectedRow.presenceInfo.dotColorClass}`}
              />
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300">
                  {isMy ? 'လက်ရှိ လုပ်ဆောင်နေမှု (LIVE NOW)' : 'LIVE NOW'}
                </div>
                <div className="text-base sm:text-lg font-extrabold text-[#1B1B1F] dark:text-white mt-0.5">
                  {selectedRow.currentActivityText}
                </div>
              </div>
            </div>

            {isPractisingLive && pres && (
              <div className="flex flex-wrap items-center gap-3">
                {pres.currentSetTitle && (
                  <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800 text-xs font-bold">
                    <span className="text-slate-400 mr-1.5">Set:</span>
                    <span className="text-[#1B1B1F] dark:text-white">
                      {pres.currentLessonCode || pres.currentSetTitle}
                    </span>
                  </div>
                )}
                {typeof pres.currentQuestionIndex === 'number' && (
                  <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800 text-xs font-bold">
                    <span className="text-slate-400 mr-1.5">Question:</span>
                    <span className="text-emerald-700 dark:text-emerald-300 font-extrabold">
                      {pres.currentQuestionIndex} of {pres.currentTotalQuestions || 10}
                    </span>
                  </div>
                )}
                {typeof pres.currentScoreSoFar === 'number' && (
                  <div className="px-3.5 py-2 rounded-xl bg-[#8A1F31] text-white text-xs font-extrabold">
                    Score so far: {pres.currentScoreSoFar}%
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 3. Progress Grid: Per Skill Chart, Weekly Practice Minutes Chart, Weakest Lessons */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Per Skill Chart */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300 mb-4">
              {isMy ? 'ဘာသာရပ် စွမ်းရည်အလိုက် ရမှတ်' : 'Per-Skill Accuracy Chart'}
            </h3>
            <div className="space-y-3">
              {skillMetrics.map((sm) => (
                <div key={sm.skill}>
                  <div className="flex items-center justify-between text-xs font-bold mb-1">
                    <span className="text-[#1B1B1F] dark:text-slate-200">
                      {sm.skill}{' '}
                      {sm.isOptional && (
                        <span className="text-[10px] text-slate-400 font-normal">
                          (optional)
                        </span>
                      )}
                    </span>
                    <span
                      className={
                        sm.pct === null
                          ? 'text-slate-400'
                          : sm.pct < 60
                          ? 'text-amber-600 font-extrabold'
                          : 'text-emerald-700 dark:text-emerald-400 font-extrabold'
                      }
                    >
                      {sm.pct !== null ? `${sm.pct}%` : 'No data yet'}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        sm.pct === null
                          ? 'w-0'
                          : sm.pct < 60
                          ? 'bg-amber-500'
                          : 'bg-[#8A1F31]'
                      }`}
                      style={{ width: `${sm.pct ?? 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Practice Minutes by Week Chart */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300 mb-1">
                {isMy ? 'အပတ်စဉ် လေ့ကျင့်ချိန် (မိနစ်)' : 'Practice Minutes by Week'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {isMy
                  ? `ယခုအပတ် စုစုပေါင်း: ${selectedRow.weekMinutes} မိနစ် (${selectedRow.weekSetsDone} စုံ)`
                  : `This week: ${selectedRow.weekMinutes} mins across ${selectedRow.weekSetsDone} set(s)`}
              </p>
            </div>
            <div className="grid grid-cols-6 gap-2 items-end h-36 pt-4">
              {weeklyChart.map((w, idx) => {
                const heightPct = Math.max(
                  6,
                  Math.round((w.mins / maxWeekMins) * 100)
                );
                return (
                  <div
                    key={idx}
                    className="flex flex-col items-center justify-end h-full gap-1.5"
                  >
                    <span className="text-[10px] font-extrabold text-slate-600 dark:text-slate-300">
                      {w.mins}m
                    </span>
                    <div className="w-full bg-[#FFF2EC] dark:bg-slate-800 rounded-lg h-24 flex items-end overflow-hidden">
                      <div
                        className="w-full bg-[#8A1F31] rounded-t-lg transition-all"
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 truncate max-w-full">
                      {w.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Weakest Lessons & Attendance Summary */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300 mb-3">
                {isMy ? 'အားနည်းသော သင်ခန်းစာများ' : 'Weakest Lessons'}
              </h3>
              {weakestLessons.length === 0 ? (
                <p className="text-xs text-slate-400">
                  {isMy ? 'လေ့ကျင့်ခန်း မှတ်တမ်း မရှိသေးပါ' : 'No activity yet'}
                </p>
              ) : (
                <div className="space-y-2">
                  {weakestLessons.map((wl) => (
                    <div
                      key={wl.id}
                      className="flex items-center justify-between rounded-xl bg-[#FFF2EC]/60 dark:bg-slate-800 px-3 py-2 text-xs"
                    >
                      <div className="truncate pr-2">
                        <span className="font-extrabold text-[#8A1F31] dark:text-amber-300 mr-1.5">
                          {wl.code}
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {wl.title}
                        </span>
                      </div>
                      <span
                        className={`font-extrabold shrink-0 ${
                          (wl.bestPct ?? 0) < 60
                            ? 'text-red-600'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {wl.bestPct}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-extrabold text-slate-500 mb-2">
                <span>{isMy ? 'ကျောင်းတက်ရောက်မှု မှတ်တမ်း' : 'RECENT ATTENDANCE'}</span>
                <span className="text-[#8A1F31] dark:text-amber-300">
                  {selectedRow.attendancePct !== null
                    ? `${selectedRow.attendancePct}% overall`
                    : '—'}
                </span>
              </div>
              {selectedRow.stuAttendance.length === 0 ? (
                <p className="text-xs text-slate-400">No attendance records yet</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedRow.stuAttendance.slice(0, 8).map((att) => (
                    <span
                      key={att.id}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold border ${
                        att.status === 'Present'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : att.status === 'Late'
                          ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300'
                          : att.status === 'Absent'
                          ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {att.sessionDate}: {att.status}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 4. Every Practice Attempt (click to inspect each question, student answer, correct answer, right/wrong, time per question) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-extrabold text-[#1B1B1F] dark:text-white">
                {isMy
                  ? 'ဖြေဆိုခဲ့သော လေ့ကျင့်ခန်းများနှင့် မေးခွန်းတစ်ခုချင်း အဖြေအသေးစိတ်'
                  : 'Every Practice Attempt — Question-by-Question Inspector'}
              </h3>
              <p className="text-xs text-slate-500">
                {isMy
                  ? 'လေ့ကျင့်ခန်းတစ်ခုစီကို နှိပ်၍ မေးခွန်း၊ ကျောင်းသား၏အဖြေ၊ အဖြေမှန်၊ မှန်/မှား နှင့် ကြာချိန်တို့ကို စစ်ဆေးပါ။'
                  : 'Click any practice attempt to inspect each question, the student’s answer, the correct answer, right/wrong, and time spent.'}
              </p>
            </div>
            <span className="px-3 py-1 rounded-lg bg-[#FFF2EC] dark:bg-slate-800 text-[#8A1F31] dark:text-amber-300 text-xs font-extrabold">
              {selectedRow.stuAttempts.length} attempt(s)
            </span>
          </div>

          {selectedRow.stuAttempts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-400">
              {isMy ? 'လှုပ်ရှားမှု မရှိသေးပါ (No activity yet)' : 'No activity yet'}
            </div>
          ) : (
            <div className="space-y-3">
              {selectedRow.stuAttempts.map((att) => {
                const isExpanded = expandedAttemptId === att.id;
                const matchingQuiz = quizzes.find((q) => q.id === att.quizId);
                return (
                  <div
                    key={att.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAttemptId(isExpanded ? null : att.id)
                      }
                      className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 bg-[#FFF2EC]/40 dark:bg-slate-800/50 hover:bg-[#FFF2EC] transition text-left"
                    >
                      <div className="flex items-center gap-3">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-[#8A1F31]" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        )}
                        <div>
                          <div className="font-extrabold text-sm text-[#1B1B1F] dark:text-white">
                            {att.lessonCode ? `[${att.lessonCode}] ` : ''}
                            {att.quizTitle}
                          </div>
                          <div className="text-xs text-slate-500">
                            Submitted{' '}
                            {new Date(att.submittedAt).toLocaleString('en-GB', {
                              timeZone: viewerTimeZone,
                            })}{' '}
                            · Total time: {Math.round(att.timeTakenSeconds || 0)}s
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`px-3 py-1 rounded-lg text-xs font-extrabold ${
                            att.scorePct >= 80
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : att.scorePct >= 60
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          }`}
                        >
                          {att.scorePct}% ({att.score}/{att.maxScore})
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                              <th className="py-2 pr-3 font-bold">#</th>
                              <th className="py-2 pr-3 font-bold">Question</th>
                              <th className="py-2 pr-3 font-bold">Student Answer</th>
                              <th className="py-2 pr-3 font-bold">Correct Answer</th>
                              <th className="py-2 pr-3 font-bold">Result</th>
                              <th className="py-2 font-bold">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(att.answers || []).map((ans, qIdx) => {
                              const qObj = matchingQuiz?.questions?.find(
                                (q) => q.id === ans.questionId
                              );
                              const promptText =
                                ans.questionPrompt ||
                                qObj?.prompt ||
                                `Question ${qIdx + 1}`;
                              const avgPerQ = Math.max(
                                1,
                                Math.round(
                                  (att.timeTakenSeconds || 0) /
                                    Math.max(1, (att.answers || []).length)
                                )
                              );
                              const qTime =
                                typeof ans.timeTakenSec === 'number'
                                  ? ans.timeTakenSec
                                  : avgPerQ;

                              return (
                                <tr key={ans.questionId || qIdx}>
                                  <td className="py-2.5 pr-3 font-extrabold text-slate-400">
                                    Q{qIdx + 1}
                                  </td>
                                  <td className="py-2.5 pr-3 font-semibold text-[#1B1B1F] dark:text-slate-200 max-w-xs">
                                    {promptText}
                                  </td>
                                  <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                                    {ans.skipped
                                      ? 'Skipped (optional speaking)'
                                      : ans.userAnswer || '—'}
                                  </td>
                                  <td className="py-2.5 pr-3 font-mono text-emerald-700 dark:text-emerald-400">
                                    {ans.correctAnswer || 'Rubric / Teacher review'}
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    {ans.skipped ? (
                                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 font-bold">
                                        Skipped
                                      </span>
                                    ) : ans.isCorrect ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold">
                                        <CheckCircle2 className="w-3.5 h-3.5" /> Right
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300 font-bold">
                                        <XCircle className="w-3.5 h-3.5" /> Wrong
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 font-semibold text-slate-500">
                                    {qTime}s
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 5. Per-Lesson Progress Table & Live Activity Timeline */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Per-Lesson Progress */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-extrabold text-[#1B1B1F] dark:text-white mb-1">
              {isMy
                ? 'သင်ခန်းစာ တစ်ခုချင်းစီအလိုက် တိုးတက်မှု'
                : 'Per-Lesson Progress'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              {selectedRow.lessonsDoneCount} of {selectedRow.plannedLessonsCount} planned
              lessons completed
            </p>
            <div className="max-h-96 overflow-y-auto pr-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-2 font-bold">Lesson</th>
                    <th className="py-2 pr-2 font-bold">Status</th>
                    <th className="py-2 pr-2 font-bold">Best %</th>
                    <th className="py-2 pr-2 font-bold">Attempts</th>
                    <th className="py-2 font-bold">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {perLessonStats.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        No lessons found for Level {selectedRow.levelId}
                      </td>
                    </tr>
                  ) : (
                    perLessonStats.map((ls) => (
                      <tr key={ls.id}>
                        <td className="py-2.5 pr-2">
                          <div className="font-extrabold text-[#8A1F31] dark:text-amber-300">
                            {ls.code}
                          </div>
                          <div className="text-slate-600 dark:text-slate-300 truncate max-w-[180px]">
                            {ls.title}
                          </div>
                        </td>
                        <td className="py-2.5 pr-2">
                          {ls.done ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold">
                              Done
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-semibold">
                              Not done
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-2 font-extrabold">
                          {ls.bestPct !== null ? `${ls.bestPct}%` : '—'}
                        </td>
                        <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-400">
                          {ls.attemptsCount}
                        </td>
                        <td className="py-2.5 text-slate-500">
                          {ls.timeSpentMinutes > 0 ? `${ls.timeSpentMinutes} min` : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Activity Timeline (newest first, filter by type & date) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-extrabold text-[#1B1B1F] dark:text-white">
                  {isMy
                    ? 'လှုပ်ရှားမှု မှတ်တမ်း အချိန်ဇယား (Activity Timeline)'
                    : 'Timeline of All Activity Events'}
                </h3>
                <p className="text-xs text-slate-500">
                  Newest first · stored for {retentionDays} days
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={eventTypeFilter}
                  onChange={(e) => setEventTypeFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="ALL">All event types</option>
                  <option value="signed_in">Signed in</option>
                  <option value="opened_lesson">Opened lesson</option>
                  <option value="opened_practice_set">Opened practice set</option>
                  <option value="answered_question">Answered question</option>
                  <option value="skipped_speaking">Skipped optional speaking</option>
                  <option value="submitted_set">Submitted practice set</option>
                  <option value="submitted_writing_speaking">
                    Submitted writing/speaking
                  </option>
                  <option value="joined_live_class">Joined live class</option>
                  <option value="viewed_results">Viewed results</option>
                  <option value="viewed_paid_invoice">Viewed/paid invoice</option>
                  <option value="uploaded_payment_proof">
                    Uploaded payment proof
                  </option>
                </select>
                <input
                  type="date"
                  value={eventDateFilter}
                  onChange={(e) => setEventDateFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            {filteredEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-400">
                {isMy ? 'လှုပ်ရှားမှု မရှိသေးပါ (No activity yet)' : 'No activity yet'}
              </div>
            ) : (
              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {filteredEvents.map((ev) => {
                  const evMs =
                    toEpochMs(ev.createdAt) || toEpochMs(ev.createdAtIso);
                  return (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-[#FFF2EC]/30 dark:bg-slate-800/40 p-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-[#1B1B1F] dark:text-white">
                          {ev.details}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ev.lessonCode ? `Lesson ${ev.lessonCode} · ` : ''}
                          {typeof ev.timeTakenSec === 'number'
                            ? `${ev.timeTakenSec}s · `
                            : ''}
                          {typeof ev.scorePct === 'number'
                            ? `Score: ${ev.scorePct}%`
                            : ''}
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                        {evMs
                          ? new Date(evMs).toLocaleString('en-GB', {
                              timeZone: viewerTimeZone,
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : ev.createdAtIso.slice(0, 16)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Send Message Modal */}
        {messageModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-[#1B1B1F] dark:text-white">
                  Send message to {stu.displayName}
                </h3>
                <button
                  type="button"
                  onClick={() => setMessageModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <textarea
                rows={4}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Write a helpful check-in or encouragement message..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMessageModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sendingMessage || !messageText.trim()}
                  onClick={handleSendMessageToStudent}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8A1F31] text-white text-xs font-bold disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingMessage ? 'Sending...' : 'Send message'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Assign Practice Modal */}
        {assignModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-[#1B1B1F] dark:text-white">
                  Assign Practice to {stu.displayName}
                </h3>
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">
                  Due Date (optional)
                </label>
                <input
                  type="date"
                  value={assignDueDate}
                  onChange={(e) => setAssignDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                />
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1.5 border border-slate-100 dark:border-slate-800 rounded-xl p-3">
                {assignableQuizzes.map((qz) => {
                  const checked = selectedQuizIdsToAssign.includes(qz.id);
                  return (
                    <label
                      key={qz.id}
                      className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-[#FFF2EC]/50 dark:hover:bg-slate-800 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedQuizIdsToAssign((prev) => [...prev, qz.id]);
                          } else {
                            setSelectedQuizIdsToAssign((prev) =>
                              prev.filter((id) => id !== qz.id)
                            );
                          }
                        }}
                        className="rounded border-slate-300 text-[#8A1F31]"
                      />
                      <span className="font-bold text-[#8A1F31]">
                        {qz.lessonCode || qz.levelId}
                      </span>
                      <span className="text-[#1B1B1F] dark:text-slate-200 truncate">
                        {qz.title}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    assigningPractice || selectedQuizIdsToAssign.length === 0
                  }
                  onClick={handleAssignPracticeSets}
                  className="px-4 py-2 rounded-xl bg-[#8A1F31] text-white text-xs font-bold disabled:opacity-40"
                >
                  {assigningPractice
                    ? 'Assigning...'
                    : `Assign (${selectedQuizIdsToAssign.length})`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Private Teacher Note Modal */}
        {noteModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-[#1B1B1F] dark:text-white">
                  Private Teacher Note · {stu.displayName}
                </h3>
                <button
                  type="button"
                  onClick={() => setNoteModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Visible only to assigned teachers and Owner/Admin. Students and
                parents never see this note.
              </p>
              <textarea
                rows={4}
                value={privateNoteDraft}
                onChange={(e) => setPrivateNoteDraft(e.target.value)}
                placeholder="Add learning goals, weak areas, or private observations..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent p-3 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNoteModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={handleSavePrivateNote}
                  className="px-4 py-2 rounded-xl bg-[#8A1F31] text-white text-xs font-bold"
                >
                  {savingNote ? 'Saving...' : 'Save private note'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // Main Table View (Teacher "My Students" & Owner All Students Monitor)
  // ==========================================

  return (
    <div
      id={
        isOwnerOrAdmin
          ? 'admin-student-activity-monitor'
          : 'teacher-my-students-monitor'
      }
      className="space-y-6"
    >
      {/* Top Header Banner */}
      <div className="rounded-2xl border border-[#8A1F31]/15 bg-[#FFF2EC] dark:bg-slate-900 dark:border-slate-800 p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#8A1F31] text-white text-xs font-bold uppercase tracking-wider">
              <Activity className="w-3.5 h-3.5 text-[#FFD23F]" />
              <span>
                {isOwnerOrAdmin
                  ? isMy
                    ? 'ကျောင်းတစ်ခုလုံး၏ ကျောင်းသား လှုပ်ရှားမှု (LIVE)'
                    : 'SCHOOL-WIDE LIVE STUDENT ACTIVITY MONITOR'
                  : isMy
                  ? 'ကျွန်ုပ်၏ ကျောင်းသားများ (LIVE PROGRESS & ACTIVITY)'
                  : 'MY STUDENTS · LIVE PROGRESS & ACTIVITY'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1B1B1F] dark:text-white mt-2">
              {isOwnerOrAdmin
                ? isMy
                  ? 'ကျောင်းသားများ၏ Online အခြေအနေနှင့် သင်ယူမှု တိုးတက်မှု'
                  : 'All Students — Live Status & Learning Activity'
                : isMy
                ? 'ကျွန်ုပ်၏ အတန်းမှ ကျောင်းသားများ'
                : 'My Assigned Students — Live Status & Progress'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
              {isMy
                ? `အချိန်များအားလုံးကို သင့်စံတော်ချိန် (${getShortTimeZoneLabel(
                    viewerTimeZone
                  )}) ဖြင့် ပြသထားပါသည်။ ကျောင်းသားတစ်ဦးချင်းစီကို နှိပ်၍ အဖြေအသေးစိတ်ကို စစ်ဆေးပါ။`
                : `All times shown in your time zone (${getShortTimeZoneLabel(
                    viewerTimeZone
                  )}). Click any student to inspect live question progress, activity timeline, and every practice attempt.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Teacher Alerts Toggle Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAlertPopoverOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-[#8A1F31]/25 text-xs font-bold text-[#1B1B1F] dark:text-white hover:bg-slate-50 transition"
              >
                <Bell className="w-4 h-4 text-[#8A1F31]" />
                <span>{isMy ? 'သတိပေးချက်များ' : 'Teacher Alerts'}</span>
                {teacherAlerts.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#8A1F31] text-white text-[10px] font-extrabold">
                    {teacherAlerts.length}
                  </span>
                )}
              </button>

              {alertPopoverOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 shadow-2xl z-30 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300">
                      {isMy ? 'ဆရာ သတိပေးချက် အပြင်အဆင်' : 'ALERT SETTINGS (ON / OFF)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAlertPopoverOpen(false)}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {(
                    [
                      {
                        key: 'inactive7d',
                        label: 'Student inactive for 7+ days',
                      },
                      {
                        key: 'lowScore60',
                        label: 'Practice average below 60%',
                      },
                      {
                        key: 'missed2Classes',
                        label: 'Missed 2+ classes',
                      },
                      {
                        key: 'newMarking',
                        label: 'New writing/speaking to mark',
                      },
                    ] as { key: keyof TeacherAlertSettings; label: string }[]
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={alertSettings[item.key]}
                        onChange={() => handleToggleAlertSetting(item.key)}
                        className="rounded border-slate-300 text-[#8A1F31]"
                      />
                    </label>
                  ))}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 max-h-48 overflow-y-auto space-y-1.5">
                    {teacherAlerts.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        No active alerts right now.
                      </p>
                    ) : (
                      teacherAlerts.slice(0, 12).map((al) => (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => {
                            setSelectedStudentId(al.studentId);
                            setAlertPopoverOpen(false);
                          }}
                          className="w-full text-left p-2 rounded-lg bg-[#FFF2EC]/60 dark:bg-slate-800 hover:bg-[#FFF2EC] text-[11px] font-semibold text-[#1B1B1F] dark:text-slate-200"
                        >
                          {al.text}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-bold shadow-sm transition"
            >
              <Download className="w-4 h-4" />
              <span>{isMy ? 'CSV ထုတ်ယူရန်' : 'Export to CSV'}</span>
            </button>
          </div>
        </div>

        {/* School Overview KPI Strip (Owner sees all school metrics + per-level & per-class averages; Teachers see their assigned cohort metrics) */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-emerald-200 dark:border-emerald-900">
            <div className="text-[11px] font-bold text-slate-500 uppercase">
              {isMy ? 'လက်ရှိ Online' : 'Online Now'}
            </div>
            <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
              🟢 {overviewStats.onlineNow}
              {overviewStats.idleNow > 0 && (
                <span className="text-xs font-bold text-amber-600 ml-2">
                  (🟡 {overviewStats.idleNow} idle)
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-[#8A1F31]/15 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500 uppercase">
              {isMy ? 'ယနေ့ / ယခုအပတ် တက်ကြွသူ' : 'Active Today / Week'}
            </div>
            <div className="text-2xl font-extrabold text-[#1B1B1F] dark:text-white mt-1">
              {overviewStats.activeToday}{' '}
              <span className="text-sm font-bold text-slate-400">
                / {overviewStats.activeThisWeek} this wk
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-red-200 dark:border-red-900/60">
            <div className="text-[11px] font-bold text-slate-500 uppercase">
              {isMy ? '၇ ရက်+ မဝင်ရောက်သူ' : 'Inactive 7+ Days'}
            </div>
            <div className="text-2xl font-extrabold text-red-600 dark:text-red-400 mt-1">
              🔴 {overviewStats.inactive7d}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-[#8A1F31]/15 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500 uppercase">
              {isMy ? 'အမှတ်ခြစ်ရန် ကျန်ရှိမှု' : 'Teacher Marking Backlog'}
            </div>
            <div className="text-2xl font-extrabold text-[#8A1F31] dark:text-amber-300 mt-1">
              {overviewStats.totalMarkingBacklog}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-[#8A1F31]/15 dark:border-slate-700 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-bold text-slate-500 uppercase">
              {isMy ? 'Level အလိုက် ပျမ်းမျှ %' : 'Avg % Per Level'}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {overviewStats.byLevel.length === 0 ? (
                <span className="text-xs text-slate-400">—</span>
              ) : (
                overviewStats.byLevel.map((lvl) => (
                  <span
                    key={lvl.levelId}
                    className="px-2 py-0.5 rounded bg-[#FFF2EC] dark:bg-slate-700 text-[#8A1F31] dark:text-amber-300 text-[11px] font-extrabold"
                  >
                    {lvl.levelId}: {lvl.avgPct !== null ? `${lvl.avgPct}%` : '—'}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Owner Per-Class Average Strip */}
        {isOwnerOrAdmin && overviewStats.byClass.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 pt-3 border-t border-[#8A1F31]/10">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              {isMy ? 'အတန်းအလိုက် ပျမ်းမျှရမှတ်:' : 'Average % per class:'}
            </span>
            {overviewStats.byClass.map((c) => (
              <button
                key={c.classId}
                type="button"
                onClick={() =>
                  setClassFilter(classFilter === c.classId ? 'ALL' : c.classId)
                }
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                  classFilter === c.classId
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {c.className} ({c.levelId}):{' '}
                <span className="font-extrabold">
                  {c.avgPct !== null ? `${c.avgPct}%` : 'No attempts'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isMy ? 'ကျောင်းသားအမည်ဖြင့် ရှာရန်...' : 'Search by student name...'
              }
              className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold w-56"
            />
          </div>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
          >
            <option value="ALL">
              {isMy ? 'အတန်းအားလုံး' : 'All Assigned Classes'}
            </option>
            {visibleClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.levelId})
              </option>
            ))}
          </select>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold"
          >
            <option value="ALL">{isMy ? 'Level အားလုံး' : 'All levels'}</option>
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        {/* Quick Flag Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: isMy ? 'အားလုံး' : 'All' },
              { id: 'ONLINE', label: '🟢 Online now' },
              { id: 'INACTIVE_7D', label: '🔴 Inactive 7+ days' },
              { id: 'LOW_AVG_60', label: '🟠 Avg < 60%' },
              { id: 'MISSED_2', label: '🟠 2+ missed classes' },
              { id: 'PENDING_MARKING', label: 'Waiting for marking' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFlagFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                flagFilter === f.id
                  ? 'bg-[#8A1F31] text-white'
                  : 'bg-[#FFF2EC]/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#FFF2EC]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Students Activity Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#FFF2EC]/60 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <th className="py-3.5 px-4 font-extrabold">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-[#8A1F31]"
                  >
                    <span>{isMy ? 'ကျောင်းသား' : 'Student'}</span>
                    {sortKey === 'name' &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                </th>
                <th className="py-3.5 px-3 font-extrabold">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-[#8A1F31]"
                  >
                    <span>
                      {isMy ? 'အခြေအနေ (Status)' : 'Status (Online / Last seen)'}
                    </span>
                    {sortKey === 'status' &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                </th>
                <th className="py-3.5 px-3 font-extrabold">
                  {isMy ? 'လက်ရှိ လုပ်ဆောင်နေမှု' : "What they're doing now"}
                </th>
                <th className="py-3.5 px-3 font-extrabold">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('weekMinutes')}
                    className="inline-flex items-center gap-1 hover:text-[#8A1F31]"
                  >
                    <span>
                      {isMy
                        ? 'ယခုအပတ် (မိနစ် · စုံ · %)'
                        : 'This week (mins · sets · avg %)'}
                    </span>
                    {sortKey === 'weekMinutes' &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                </th>
                <th className="py-3.5 px-3 font-extrabold">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('overallAvg')}
                    className="inline-flex items-center gap-1 hover:text-[#8A1F31]"
                  >
                    <span>
                      {isMy
                        ? 'စုစုပေါင်း (သင်ခန်းစာ · % · ကျောင်းတက် · ရက်ဆက်)'
                        : 'Overall (lessons · avg % · att % · streak)'}
                    </span>
                    {sortKey === 'overallAvg' &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                </th>
                <th className="py-3.5 px-3 font-extrabold">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('pendingCount')}
                    className="inline-flex items-center gap-1 hover:text-[#8A1F31]"
                  >
                    <span>{isMy ? 'စစ်ဆေးရန် / ရက်လွန်' : 'Pending'}</span>
                    {sortKey === 'pendingCount' &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                </th>
                <th className="py-3.5 px-4 font-extrabold">
                  <button
                    type="button"
                    onClick={() => handleToggleSort('flagsCount')}
                    className="inline-flex items-center gap-1 hover:text-[#8A1F31]"
                  >
                    <span>{isMy ? 'သတိပေးချက် (Flags)' : 'Flags'}</span>
                    {sortKey === 'flagsCount' &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-sm text-slate-400"
                  >
                    {isMy
                      ? 'သတ်မှတ်ထားသော စစ်ထုတ်မှုနှင့် ကိုက်ညီသည့် ကျောင်းသား မရှိသေးပါ။'
                      : 'No assigned students match the current filter.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr
                    key={row.student.uid}
                    onClick={() => setSelectedStudentId(row.student.uid)}
                    className="hover:bg-[#FFF2EC]/40 dark:hover:bg-slate-800/60 cursor-pointer transition"
                  >
                    {/* Student Name, Class, Level */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-[#8A1F31] text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                          {(row.student.displayName || 'S')
                            .slice(0, 1)
                            .toUpperCase()}
                        </div>
                        <div>
                          <div className="font-extrabold text-sm text-[#1B1B1F] dark:text-white">
                            {row.student.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-bold text-[#8A1F31] dark:text-amber-300">
                              {row.levelId}
                            </span>{' '}
                            · {row.primaryClass?.name || 'Unassigned'} ·{' '}
                            {getCountryFlag(row.student.country)}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Status (Online / Idle / Last seen) */}
                    <td className="py-3.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${row.presenceInfo.pillClass}`}
                      >
                        {row.displayBadgeText}
                      </span>
                    </td>

                    {/* What they're doing now */}
                    <td className="py-3.5 px-3 max-w-xs">
                      <div className="font-semibold text-[#1B1B1F] dark:text-slate-200 truncate">
                        {row.currentActivityText}
                      </div>
                      {row.presenceInfo.effectiveStatus !== 'offline' &&
                        typeof row.presence?.currentScoreSoFar === 'number' && (
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            Live score so far: {row.presence.currentScoreSoFar}%
                          </div>
                        )}
                    </td>

                    {/* This week: practice minutes, sets done, average % */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="font-bold text-[#1B1B1F] dark:text-white">
                        {row.weekMinutes} min · {row.weekSetsDone} set(s)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Avg:{' '}
                        <span className="font-extrabold text-[#8A1F31] dark:text-amber-300">
                          {row.weekAvgPct !== null ? `${row.weekAvgPct}%` : '—'}
                        </span>
                      </div>
                    </td>

                    {/* Overall: lessons done of planned, practice average, attendance %, streak */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="font-bold text-[#1B1B1F] dark:text-white">
                        {row.lessonsDoneCount}/{row.plannedLessonsCount} lessons ·{' '}
                        <span
                          className={
                            row.overallAvgPct !== null && row.overallAvgPct < 60
                              ? 'text-amber-600 font-extrabold'
                              : 'text-emerald-700 dark:text-emerald-400 font-extrabold'
                          }
                        >
                          {row.overallAvgPct !== null
                            ? `${row.overallAvgPct}% avg`
                            : 'No avg'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2">
                        <span>
                          Att:{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {row.attendancePct !== null
                              ? `${row.attendancePct}%`
                              : '—'}
                          </strong>
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold">
                          <Flame className="w-3 h-3" /> {row.streakDays}d streak
                        </span>
                      </div>
                    </td>

                    {/* Pending: writing/speaking waiting for marking, overdue practice */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex flex-col gap-1">
                        {row.pendingMarkingCount > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-[#FFF2EC] text-[#8A1F31] font-extrabold text-[11px]">
                            {row.pendingMarkingCount} to mark
                          </span>
                        ) : (
                          <span className="text-slate-400">0 to mark</span>
                        )}
                        {row.overduePracticeCount > 0 && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-bold text-[11px]">
                            {row.overduePracticeCount} overdue
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Flags */}
                    <td className="py-3.5 px-4">
                      {row.flags.length === 0 ? (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          ✓ On track
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.flags.map((f) => (
                            <span
                              key={f.id}
                              className={`px-2 py-0.5 rounded text-[11px] font-extrabold whitespace-nowrap border ${
                                f.color === 'red'
                                  ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                              }`}
                            >
                              {f.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
