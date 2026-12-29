import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import {
  Video,
  BookOpen,
  CheckCircle2,
  CalendarCheck,
  KeyRound,
  User,
  ExternalLink,
  Play,
  FileText,
  Globe,
  Shield,
  Trash2,
  Eye,
  Clock,
  Award,
  AlertCircle,
  ClipboardList,
  GraduationCap,
  Send,
  Mic,
  PenTool,
  Printer,
  ShieldCheck,
  Receipt,
  Upload,
  Lock,
  AlertTriangle,
  Wallet,
  CalendarDays,
  Megaphone,
  Copy,
  Check,
  Sparkles,
  Share2,
  Home,
  HelpCircle,
  Menu,
  Flame,
  BarChart3,
  Presentation,
  Headphones,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { db, handleFirestoreError, isFirestoreQuotaError, OperationType } from '../firebase/config';
import {
  enqueueStudentWork,
  estimateSnapshotReadUnits,
  flushPendingStudentWork,
  getDocsWithCacheFallback,
  getDocWithCacheFallback,
  getPendingStudentWork,
  isAutomaticFirestorePaused,
  isQuotaPaused,
  isSessionSafetyBrakeTripped,
  loadScopedQuestionBank,
  logStudentSaveError,
  markQuotaExceeded,
  QUOTA_RETRY_INTERVAL_MS,
  QUOTA_SAVED_ON_DEVICE_MSG,
  recordSessionReadUnits,
  setCurrentUsagePageName,
  setPendingStudentWork,
  STUDENT_SAVE_ERROR_MSG,
  subscribeSafetyBrake,
} from '../utils/firestoreQuotaGuard';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_PUBLIC_SITE_CONFIG } from '../data/placementBank';
import {
  AttendanceRecord,
  Certificate,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  Enrollment,
  FinanceSettings,
  GeneralSettings,
  Grade,
  Invoice,
  LessonBlock,
  LessonItem,
  HomeworkAssignment,
  Level,
  PaymentProof,
  PracticeUnitMessage,
  QuestionBankItem,
  Quiz,
  QuizAnswerRecord,
  QuizAttempt,
  ReportCard,
  RubricConfig,
  StoreCredit,
  StudentMasteryDoc,
  StudioAssessment,
  Submission,
  SubmissionAssessmentType,
  Unit,
  UnitProgress,
  UserGuideProgress,
  UserProfile,
  Announcement,
  DirectMessage,
  PublicSiteConfig,
  RescheduleRequest,
} from '../types/hq';
import {
  attachStudentScreenshotToExistingPayment,
  createSubmission,
  markSubmissionFeedbackRead,
  recordStudentJoinAttendance,
  redeemJoinCode,
  resubmitHomeworkSubmission,
  saveStudentMastery,
  submitDataDeletionRequest,
  submitPaymentProof,
  submitQuizAttempt,
  updateOwnProfile,
  updateUserNickname,
  uploadHomeworkFile,
} from '../services/firestoreService';
import {
  computeHonestAttendanceRate,
  evaluateJoinAttendanceStatus,
  formatJoinCodeInput,
  formatMmk,
  formatMyanmarDate,
  formatMyanmarDateTime,
  getMyanmarTodayIso,
  isJoinCodeComplete,
  MYANMAR_CITIES,
  normalizeClassCohort,
  normalizeEnrollment,
  normalizeSession,
  normalizeUserProfile,
  safeList,
  sanitizeId,
} from '../utils/myanmar';
import { SectionErrorBoundary } from '../components/ErrorBoundary';
import {
  DEFAULT_FINANCE_SETTINGS,
  evaluateStudentSoftLock,
  getEffectiveInvoiceStatus,
  getInvoiceDaysOverdue,
  getInvoiceReminderType,
  uploadPaymentProofFile,
} from '../utils/finance';
import {
  calculateStudentGradeSummary,
  countWords,
  getDefaultRubricForLevel,
  getScoreTone,
} from '../utils/assessment';
import {
  Layout,
  MobileBottomTab,
  NotificationBannerConfig,
  PageHeaderConfig,
  SidebarNavGroup,
} from '../components/Layout';
import { StatusChip } from '../components/StatusChip';
import { LessonViewerModal } from '../components/LessonViewerModal';
import { QuizRunnerModal, QuizRunnerSubmitPayload } from '../components/QuizRunnerModal';
import { LessonBlockStudentView } from '../components/LessonBlockEditor';
import { AssessmentStudentRunner } from '../components/SkillAssessmentEditor';
import {
  checkPrerequisiteMet,
  cleanUnitTitle,
  evaluateBlockVisibilityForStudent,
  formatSessionOpenTimeForStudent,
  getCurrentSessionStage,
  isContentVisibleToStudent,
  isItemClosedForStudent,
  normalizeLessonRecord,
  sanitizeAssessmentForStudent,
} from '../utils/contentStudio';
import {
  ActiveSpotlight,
  computeGuideBadgeText,
  FirstSignInTourModal,
  InteractiveGuideWorkspace,
  SpotlightTooltipBanner,
} from '../components/InteractiveGuideWorkspace';
import { LazyStudentHomeVillageCard } from '../components/seasonal/LazyChristmasVillage';
import {
  StudentHowToUsePage,
  StudentTabHelpBox,
} from '../components/StudentGuideHub';
import {
  StudentPrivacyNoticeBanner,
  useStudentActivityTracker,
} from '../components/StudentActivityMonitorWorkspace';
import { PrintableReportCard } from '../components/PrintableReportCard';
import { PrintableCertificate } from '../components/PrintableCertificate';
import { PaymentProofModal } from '../components/PaymentProofModal';
import { PrintableReceipt } from '../components/PrintableReceipt';
import { CalendarWorkspace } from '../components/CalendarWorkspace';
import { CommunicationWorkspace } from '../components/CommunicationWorkspace';
import { GlobalSearchItem } from '../components/GlobalSearchModal';
import { StudentPracticeHub } from '../components/StudentPracticeHub';
import { StudentResultsPage } from '../components/StudentResultsPage';
import { StudentHomeworkWorkspace } from '../components/StudentHomeworkWorkspace';
import {
  buildLessonPracticeAttemptQuiz,
  buildUnitReviewAttemptQuiz,
  computeStudentMasteryDoc,
  getLessonPracticeQuestionPool,
  LESSON_PRACTICE_ATTEMPT_SIZE,
} from '../utils/practiceHub';
import {
  CountryTimeZoneSelector,
  CountryTimeZoneValue,
  SessionLocalTimeDisplay,
} from '../components/WorldTimeComponents';
import {
  DEFAULT_SCHOOL_TIMEZONE,
  findCountryByCode,
  formatDeadlineInTimeZone,
  formatRecurringScheduleInTimeZone,
  getCityLabelForTimeZone,
  normalizeTimeZone,
  suggestCountryFromTimeZone,
} from '../utils/worldTime';
import { formatLevelDisplayCode, isSameLevel } from '../utils/quizEngine';
import {
  compareEmpowerLessonCodes,
  ensureEmpowerStructureLoaded,
  formatCleanLessonTitle,
  getCanonicalEmpowerUnitTitle,
  getStructureItemByLessonCode,
  getStructureItemsForLevel,
  inferLevelFromLessonCode,
  isStaleCrossLevelUnitTitle,
} from '../utils/levelTemplateEngine';
import {
  evaluatePracticeReleaseForClass,
  loadStaticStarterBundle,
  ParsedStarterBundle,
} from '../services/starterSeedService';
import { stripQuizKeysForStudent } from '../utils/b2BankLoader';
import {
  buildStudentSessionDoneKey,
  deduplicatePracticeQuizzes,
  DEMO_CONTENT_LESSON_IDS,
  getHomeFocusAndUpcomingSessions,
  getSessionLesson,
  getStudentTodayYmd,
  hasRealTeacherUploadedContent,
  isRealUploadedLessonItem,
  normalizeClassSessionsForStudent,
  SessionLessonResolverContext,
} from '../utils/sessionLessonResolver';
import { StudentExamsWorkspace } from '../components/exam/StudentExamsWorkspace';

type StudentTab =
  | 'guide'
  | 'overview'
  | 'practice'
  | 'results'
  | 'lessons'
  | 'schedule'
  | 'comms'
  | 'work'
  | 'exams'
  | 'grades'
  | 'invoices'
  | 'attendance'
  | 'profile';

export const StudentPortal: React.FC = () => {
  const {
    profile,
    effectiveProfile,
    effectiveRole,
    isDemoSandbox,
    demoData,
    setDemoData,
    previewRole,
    userTimeZone,
    updateMyTimeZone,
  } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();

  const isGuardian = effectiveRole === 'guardian';
  const useLocalDemo = isDemoSandbox || (profile?.role === 'owner' && previewRole !== 'none' && previewRole !== 'owner');
  const targetStudentId = isGuardian
    ? effectiveProfile?.linkedStudentId || 'demo_stu_htet'
    : effectiveProfile?.uid || '';

  const [activeTab, setActiveTab] = useState<StudentTab>(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (location.pathname.startsWith('/app/practice')) return 'practice';
    if (location.pathname.startsWith('/app/results') || tabParam === 'results') return 'results';
    if (
      location.pathname.startsWith('/app/homework') ||
      location.pathname.startsWith('/app/quizzes') ||
      tabParam === 'work' ||
      tabParam === 'homework' ||
      tabParam === 'quizzes'
    ) {
      return 'work';
    }
    return 'overview';
  });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (
      location.pathname.startsWith('/app/quizzes') ||
      tabParam === 'work' ||
      tabParam === 'homework' ||
      tabParam === 'quizzes'
    ) {
      setActiveTab('work');
      const nextParams = new URLSearchParams(location.search);
      nextParams.delete('tab');
      const qs = nextParams.toString();
      navigate(qs ? `/app/homework?${qs}` : '/app/homework', { replace: true });
      return;
    }
    if (location.pathname.startsWith('/app/homework')) {
      if (activeTab !== 'work') setActiveTab('work');
    } else if (location.pathname.startsWith('/app/practice') || tabParam === 'practice') {
      if (activeTab !== 'practice') setActiveTab('practice');
    } else if (location.pathname.startsWith('/app/results') || tabParam === 'results') {
      if (activeTab !== 'results') setActiveTab('results');
    } else if (
      tabParam &&
      [
        'overview',
        'lessons',
        'schedule',
        'exams',
        'attendance',
        'reports',
        'billing',
        'messages',
        'profile',
        'howto',
      ].includes(tabParam)
    ) {
      if (activeTab !== tabParam) setActiveTab(tabParam as StudentTab);
    } else if (
      activeTab === 'practice' ||
      activeTab === 'results' ||
      activeTab === 'work'
    ) {
      setActiveTab('overview');
    }
  }, [location.pathname, location.search]);

  const [openExamsCount, setOpenExamsCount] = useState(0);

  const selectStudentTab = (tab: StudentTab) => {
    setActiveTab(tab);
    if (tab === 'practice' && !location.pathname.startsWith('/app/practice')) {
      navigate('/app/practice');
    } else if (tab === 'results' && !location.pathname.startsWith('/app/results')) {
      navigate('/app/results');
    } else if (tab === 'work' && !location.pathname.startsWith('/app/homework')) {
      navigate('/app/homework');
    } else if (
      tab !== 'practice' &&
      tab !== 'results' &&
      tab !== 'work' &&
      (location.pathname.startsWith('/app/practice') ||
        location.pathname.startsWith('/app/results') ||
        location.pathname.startsWith('/app/homework'))
    ) {
      navigate(tab === 'overview' ? '/app' : `/app?tab=${tab}`);
    }
  };

  const [linkedStudent, setLinkedStudent] = useState<UserProfile | null>(null);
  const [starterBundle, setStarterBundle] = useState<ParsedStarterBundle | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [studentMasteryDoc, setStudentMasteryDoc] = useState<StudentMasteryDoc | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [classes, setClasses] = useState<ClassCohort[]>([]);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [firestoreUnits, setUnits] = useState<Unit[]>([]);
  const [levelLessonItems, setLevelLessonItems] = useState<LessonItem[]>([]);
  const [classLessonItems, setClassLessonItems] = useState<LessonItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    loadStaticStarterBundle()
      .then((bundle) => {
        if (!cancelled) setStarterBundle(bundle);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const units = useMemo(() => {
    const byId = new Map<string, Unit>();
    if (starterBundle) {
      for (const u of starterBundle.units) {
        if (u.published !== false) byId.set(u.id, u);
      }
    }
    for (const u of firestoreUnits) {
      if (u.published !== false) byId.set(u.id, u);
    }
    return Array.from(byId.values()).sort((a, b) => a.unitNumber - b.unitNumber);
  }, [starterBundle, firestoreUnits]);

  const lessonItems = useMemo(() => {
    const byId = new Map<string, LessonItem>();
    for (const li of levelLessonItems) {
      if (isRealUploadedLessonItem(li)) {
        byId.set(li.id, li);
      }
    }
    for (const li of classLessonItems) {
      if (isRealUploadedLessonItem(li)) {
        byId.set(li.id, li);
      }
    }
    return Array.from(byId.values()).sort((a, b) => (a.order || 0) - (b.order || 0));
  }, [levelLessonItems, classLessonItems]);
  const [unitProgress, setUnitProgress] = useState<UnitProgress[]>([]);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([
    typeof window !== 'undefined' ? window.location.origin : '',
  ]);
  const [generalSettings, setGeneralSettings] = useState<GeneralSettings>(
    demoData.generalSettings
  );
  const [generalSettingsLoaded, setGeneralSettingsLoaded] = useState<boolean>(false);
  const schoolTimeZone = useMemo(
    () => normalizeTimeZone(generalSettings?.timezone || DEFAULT_SCHOOL_TIMEZONE),
    [generalSettings?.timezone]
  );

  const [selectedLevelId, setSelectedLevelId] = useState<string>('');
  const [activeLesson, setActiveLesson] = useState<LessonItem | null>(null);
  const [joinBanner, setJoinBanner] = useState<string | null>(null);

  // Join another class form
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinStatusMsg, setJoinStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [joiningCode, setJoiningCode] = useState(false);

  // Profile edit form
  const [editName, setEditName] = useState(effectiveProfile?.displayName || '');
  const [editPhone, setEditPhone] = useState(effectiveProfile?.phoneTelegram || '');
  const [editCity, setEditCity] = useState(
    effectiveProfile?.city || getCityLabelForTimeZone(userTimeZone)
  );
  const [editAgeGroup, setEditAgeGroup] = useState(effectiveProfile?.ageGroup || 'Adult (18+)');
  const [editLocation, setEditLocation] = useState<CountryTimeZoneValue>(() => {
    const tz = normalizeTimeZone(effectiveProfile?.timeZone || userTimeZone);
    const c = findCountryByCode(effectiveProfile?.country) || suggestCountryFromTimeZone(tz).country;
    return { country: c.code, countryName: c.name, timeZone: tz };
  });
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  // Data deletion request
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteRequested, setDeleteRequested] = useState(false);

  // Phase 2 Assessment state
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [classAssignedQuizzes, setClassAssignedQuizzes] = useState<Quiz[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [rubrics, setRubrics] = useState<RubricConfig[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);

  const [firestoreQuestionBank, setFirestoreQuestionBank] = useState<QuestionBankItem[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [activeQuizSource, setActiveQuizSource] = useState<Quiz | null>(null);
  const [activeQuizDrawNonce, setActiveQuizDrawNonce] = useState(0);
  const [sessionSeenIdsByQuiz, setSessionSeenIdsByQuiz] = useState<Record<string, string[]>>({});
  const [sessionWrongIdsByQuiz, setSessionWrongIdsByQuiz] = useState<Record<string, string[]>>({});
  const [lockedLevelNotice, setLockedLevelNotice] = useState<{
    requestedLevel: string;
    setTitle: string;
  } | null>(null);
  const handledDeepLinkSetRef = useRef<string | null>(null);
  const [viewingReport, setViewingReport] = useState<ReportCard | null>(null);
  const [viewingCert, setViewingCert] = useState<Certificate | null>(null);
  // Part 6A/6B & Part B: Published Content Studio lessons, classLessons & assessments (NEVER drafts or private templates)
  const [firestoreStudioLessons, setPublishedStudioLessons] = useState<ContentLessonDoc[]>([]);
  const publishedStudioLessons = useMemo(() => {
    const byKey = new Map<string, ContentLessonDoc>();
    if (starterBundle) {
      for (const raw of starterBundle.contentLessons) {
        if (raw.status === 'published' && !DEMO_CONTENT_LESSON_IDS.has(raw.id)) {
          const item = normalizeLessonRecord(raw).item;
          const key = item.lessonCode ? item.lessonCode.toUpperCase() : item.id;
          byKey.set(key, item);
        }
      }
    }
    for (const raw of firestoreStudioLessons) {
      if (raw.status === 'published' && !DEMO_CONTENT_LESSON_IDS.has(raw.id)) {
        const item = normalizeLessonRecord(raw).item;
        const key = item.lessonCode ? item.lessonCode.toUpperCase() : item.id;
        const existing = byKey.get(key);
        if (
          !existing ||
          hasRealTeacherUploadedContent(item) ||
          !hasRealTeacherUploadedContent(existing)
        ) {
          byKey.set(key, item);
        }
      }
    }
    return Array.from(byKey.values());
  }, [starterBundle, firestoreStudioLessons]);
  const [classLessonsDocs, setClassLessonsDocs] = useState<ClassLessonDoc[]>([]);
  const [empowerStructureReady, setEmpowerStructureReady] = useState(false);
  const [recentlyUpdatedLessonKeys, setRecentlyUpdatedLessonKeys] = useState<Record<string, number>>({});
  const [liveLessonUpdateBannerItem, setLiveLessonUpdateBannerItem] = useState<{
    updateKey: string;
    lessonCode: string;
    title: string;
    classId?: string;
    levelId: string;
    updatedAtMs: number;
  } | null>(null);
  const [dismissedLessonUpdateKeys, setDismissedLessonUpdateKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('heinfinity_dismissed_lesson_updates_v2');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [selectedClassId, setSelectedClassId] = useState<string>(() => {
    try {
      return sessionStorage.getItem('heinfinity_selected_class_id') || '';
    } catch {
      return '';
    }
  });
  const [showMoreUnitPractice, setShowMoreUnitPractice] = useState<boolean>(false);

  // Pick up welcome banner and newly joined class selection from join-code redemption
  useEffect(() => {
    try {
      const rawBanner = sessionStorage.getItem('heinfinity_join_welcome_banner');
      if (rawBanner) {
        sessionStorage.removeItem('heinfinity_join_welcome_banner');
        const parsed = JSON.parse(rawBanner) as {
          classId?: string;
          className?: string;
          levelId?: string;
          status?: string;
          alreadyEnrolled?: boolean;
        };
        if (parsed.classId) {
          setSelectedClassId(parsed.classId);
        }
        if (parsed.className) {
          setJoinBanner(
            parsed.alreadyEnrolled
              ? `You are already in this class (${parsed.className}${parsed.levelId ? ` · Level ${parsed.levelId}` : ''}).`
              : parsed.status === 'Waitlisted'
                ? `${parsed.className} is full — you have been placed on the waitlist.`
                : `Welcome to ${parsed.className}${parsed.levelId ? ` (Level ${parsed.levelId})` : ''}! Your lessons, practice sets, and schedule are ready below.`
          );
        }
      }
    } catch {
      // Ignore storage error
    }
  }, []);
  const [activeStudioLessonContext, setActiveStudioLessonContext] = useState<{
    lesson: ContentLessonDoc;
    session?: ClassSession;
    classCohort?: ClassCohort;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    ensureEmpowerStructureLoaded()
      .then(() => {
        if (!cancelled) setEmpowerStructureReady(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const dismissLessonUpdateKey = (updateKey: string) => {
    if (!updateKey) return;
    setDismissedLessonUpdateKeys((prev) => {
      if (prev.includes(updateKey)) return prev;
      const next = [...prev.slice(-80), updateKey];
      try {
        localStorage.setItem('heinfinity_dismissed_lesson_updates_v2', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const [publishedStudioAssessments, setPublishedStudioAssessments] = useState<StudioAssessment[]>([]);
  const [activeStudioLesson, setActiveStudioLesson] = useState<ContentLessonDoc | null>(null);
  const [activeStudioAssessment, setActiveStudioAssessment] = useState<StudioAssessment | null>(null);
  const [viewedStudioLessonIds, setViewedStudioLessonIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('hq_viewed_studio_lessons');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [localCompletedLessonIds, setLocalCompletedLessonIds] = useState<string[]>([]);
  const [activeSpotlight, setActiveSpotlight] = useState<ActiveSpotlight | null>(null);
  const [localGuideProgress, setLocalGuideProgress] = useState<UserGuideProgress | undefined>(
    effectiveProfile?.guideProgress
  );

  // Phase 3: Student Invoices, Payments, Credits & Soft Lock state
  const [financeSettings, setFinanceSettings] = useState<FinanceSettings>(DEFAULT_FINANCE_SETTINGS);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentProof[]>([]);
  const [credits, setCredits] = useState<StoreCredit[]>([]);
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [viewingReceipt, setViewingReceipt] = useState<Invoice | null>(null);
  const [paymentBanner, setPaymentBanner] = useState<string | null>(null);
  const [uploadingExtraProofPayId, setUploadingExtraProofPayId] = useState<string | null>(null);

  // Phase 4: Student/Guardian-scoped Schedule, Reschedule Requests, Announcements & Direct Messages
  const [rescheduleRequests, setRescheduleRequests] = useState<RescheduleRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [publicSiteConfig, setPublicSiteConfig] = useState<PublicSiteConfig>(
    DEFAULT_PUBLIC_SITE_CONFIG
  );
  const [copiedRef, setCopiedRef] = useState(false);

  // Dedicated Homework assignments (real data only from /homework)
  const [homeworkList, setHomeworkList] = useState<HomeworkAssignment[]>([]);
  const [subType, setSubType] = useState<SubmissionAssessmentType>('Writing');
  const [subClassId, setSubClassId] = useState('');
  const [subTitle, setSubTitle] = useState('');
  const [subText, setSubText] = useState('');
  const [subLink, setSubLink] = useState('');
  const [submittingWork, setSubmittingWork] = useState(false);
  const submittingWorkRef = useRef(false);
  const standaloneSubIdRef = useRef<string>(
    `sub_work_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const [workStatusMsg, setWorkStatusMsg] = useState<string | null>(null);
  const [pendingWorkCount, setPendingWorkCount] = useState<number>(0);
  const [quotaSavedNotice, setQuotaSavedNotice] = useState<boolean>(false);
  const [flushingPendingWork, setFlushingPendingWork] = useState<boolean>(false);
  const [pendingFlushMsg, setPendingFlushMsg] = useState<string | null>(null);
  const [pendingNonQuotaFailure, setPendingNonQuotaFailure] = useState<boolean>(false);
  const demoDataRef = useRef(demoData);
  demoDataRef.current = demoData;
  const loadedStudentGroupsRef = useRef<Set<string>>(new Set());

  const runPendingWorkFlush = async (ignoreQuotaPause = false) => {
    const uid = effectiveProfile?.uid;
    if (!uid || useLocalDemo || isGuardian) return;
    if (ignoreQuotaPause) {
      setFlushingPendingWork(true);
      setPendingFlushMsg(null);
      setPendingNonQuotaFailure(false);
    }
    try {
      const result = await flushPendingStudentWork(
        uid,
        {
          sendQuizAttempt: async (payload) => {
            const res = await submitQuizAttempt(payload);
            if (res?.attempt) {
              setQuizAttempts((prev) => [
                res.attempt,
                ...prev.filter((a) => a.id !== res.attempt.id),
              ]);
            }
          },
          sendSubmission: async (payload) => {
            const saved = await createSubmission(payload);
            setSubmissions((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
          },
          sendMastery: async (payload) => {
            await saveStudentMastery(payload);
            setStudentMasteryDoc(payload);
          },
        },
        { ignoreQuotaPause }
      );
      setPendingWorkCount(result.remainingCount);
      if (result.remainingCount === 0) {
        setQuotaSavedNotice(false);
        setPendingNonQuotaFailure(false);
        if (ignoreQuotaPause && result.sentCount > 0) {
          setPendingFlushMsg('All saved work has been sent.');
        }
      } else if (ignoreQuotaPause) {
        if (result.pausedForQuota) {
          setPendingFlushMsg(
            'Still waiting for the website to be ready. Your work stays safe on this device.'
          );
        } else {
          setPendingNonQuotaFailure(true);
          setPendingFlushMsg(
            'These older saved items were rejected by the server (they may already be saved or from an earlier version).'
          );
        }
      }
    } finally {
      if (ignoreQuotaPause) {
        setFlushingPendingWork(false);
      }
    }
  };

  const clearStuckPendingWork = () => {
    const uid = effectiveProfile?.uid;
    if (!uid) return;
    setPendingStudentWork(uid, []);
    setPendingWorkCount(0);
    setQuotaSavedNotice(false);
    setPendingNonQuotaFailure(false);
    setPendingFlushMsg(null);
  };

  // Sync queued offline/quota-protected student work count & retry at most once every 15 minutes
  useEffect(() => {
    const uid = effectiveProfile?.uid;
    if (!uid || useLocalDemo || isGuardian) {
      setPendingWorkCount(0);
      return;
    }

    const syncCount = () => {
      const items = getPendingStudentWork(uid);
      setPendingWorkCount(items.length);
      if (items.length === 0) setQuotaSavedNotice(false);
    };
    syncCount();

    const attemptFlush = () => runPendingWorkFlush(false);

    void attemptFlush();
    const timer = window.setInterval(() => {
      void attemptFlush();
    }, QUOTA_RETRY_INTERVAL_MS);
    const onOnline = () => {
      void attemptFlush();
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [effectiveProfile?.uid, useLocalDemo, isGuardian]);

  useEffect(() => {
    if (effectiveProfile) {
      setEditName(effectiveProfile.displayName || '');
      setEditPhone(effectiveProfile.phoneTelegram || '');
      setEditCity(effectiveProfile.city || 'Yangon');
      setEditAgeGroup(effectiveProfile.ageGroup || 'Adult (18+)');
    }
  }, [effectiveProfile?.uid, effectiveProfile?.displayName, effectiveProfile?.phoneTelegram, effectiveProfile?.city, effectiveProfile?.ageGroup]);

  // Demo mode hydration (never triggers Firestore listener teardown!)
  useEffect(() => {
    if (!effectiveProfile || !useLocalDemo) return;
    const dd = demoDataRef.current;
    const stu = dd.users.find((u) => u.uid === targetStudentId) || effectiveProfile;
    setLinkedStudent(stu);
    const stuEnr = dd.enrollments.filter((e) => e.studentId === targetStudentId);
    setEnrollments(stuEnr);
    const classIds = new Set(stuEnr.map((e) => e.classId));
    setClasses(dd.classes.filter((c) => classIds.has(c.id) || c.studentIds.includes(targetStudentId)));
    setSessions(dd.sessions.filter((s) => s.studentIds.includes(targetStudentId)));
    setAttendance(dd.attendance.filter((a) => a.studentId === targetStudentId));
    setUnits(dd.units);
    setLevelLessonItems(dd.lessonItems.filter((li) => li.scope !== 'class'));
    setClassLessonItems(
      dd.lessonItems.filter(
        (li) =>
          li.scope === 'class' &&
          ((li.classId && classIds.has(li.classId)) || (li.studentIds || []).includes(targetStudentId))
      )
    );
    setUnitProgress(dd.unitProgress.filter((up) => up.studentId === targetStudentId));
    setAllowedDomains(dd.generalSettings.allowedPracticeDomains);
    setGeneralSettings(dd.generalSettings);
    setGeneralSettingsLoaded(true);
    setQuizzes(dd.quizzes.filter((q) => q.published));
    setQuizAttempts(dd.quizAttempts.filter((a) => a.studentId === targetStudentId));
    setSubmissions(dd.submissions.filter((s) => s.studentId === targetStudentId));
    setGrades(dd.grades.filter((g) => g.studentId === targetStudentId));
    setRubrics(dd.rubrics);
    setReportCards(dd.reportCards.filter((r) => r.studentId === targetStudentId));
    setCertificates(dd.certificates.filter((c) => c.studentId === targetStudentId));
    setFinanceSettings(dd.financeSettings);
    setInvoices(dd.invoices.filter((i) => i.studentId === targetStudentId));
    setPayments(dd.payments.filter((p) => p.studentId === targetStudentId));
    setCredits(dd.credits.filter((c) => c.studentId === targetStudentId));
    setRescheduleRequests(dd.rescheduleRequests.filter((r) => r.studentId === targetStudentId));
    setAnnouncements(dd.announcements);
    setMessages(dd.messages.filter((m) => m.studentId === targetStudentId));
    setPublicSiteConfig(dd.publicSiteConfig);
    setPublishedStudioLessons((dd.contentTree || []).filter((l) => l.status === 'published'));
    setPublishedStudioAssessments((dd.assessments || []).filter((a) => a.status === 'published'));
    setLevels(dd.levels || []);
    setStudentMasteryDoc(
      (dd.studentMastery || []).find((m) => m.studentId === targetStudentId) || null
    );
  }, [useLocalDemo, effectiveProfile?.uid, targetStudentId, demoData]);

  const [coreLoaded, setCoreLoaded] = useState(false);
  const [safetyBrakeTripped, setSafetyBrakeTripped] = useState(() => isSessionSafetyBrakeTripped());

  useEffect(() => {
    setSafetyBrakeTripped(isSessionSafetyBrakeTripped());
    return subscribeSafetyBrake((info) => setSafetyBrakeTripped(info.tripped));
  }, []);

  useEffect(() => {
    setCurrentUsagePageName(`Student Portal · ${activeTab}`);
  }, [activeTab]);

  // Core live Firestore loader (stable deps: uid + role only — NEVER restarts on demoData/profile rerenders)
  // Live onSnapshot is reserved ONLY for messages (+ 1 sessions listener below). Everything else uses one-time getDocs/getDoc.
  useEffect(() => {
    if (!effectiveProfile?.uid || useLocalDemo) {
      setCoreLoaded(true);
      return;
    }
    loadedStudentGroupsRef.current = new Set();
    setCoreLoaded(false);

    let cancelled = false;
    const unsubs: (() => void)[] = [];
    const fieldFilter = isGuardian ? 'guardianUid' : 'studentId';
    const uidToMatch = effectiveProfile.uid;

    if (isGuardian && targetStudentId) {
      if (!isAutomaticFirestorePaused()) {
        getDocWithCacheFallback(doc(db, 'users', targetStudentId))
          .then((snap) => {
            if (!cancelled && snap && snap.exists()) {
              setLinkedStudent(normalizeUserProfile(snap.data() as UserProfile));
            }
          })
          .catch((err) => {
            if (isFirestoreQuotaError(err)) markQuotaExceeded();
          });
      }
    } else {
      setLinkedStudent(normalizeUserProfile(effectiveProfile));
    }

    // Live listener #1 (allowed): Direct messages (bounded to 50)
    if (!isAutomaticFirestorePaused() && !safetyBrakeTripped) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'messages'), where(fieldFilter, '==', uidToMatch), limit(50)),
          (snap) => {
            recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'student:messages:live');
            setMessages(
              snap.docs
                .map((d) => d.data() as DirectMessage)
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            );
          },
          (err) => {
            if (isFirestoreQuotaError(err)) markQuotaExceeded();
            else handleFirestoreError(err, OperationType.LIST, 'messages');
          }
        )
      );
    }

    // One-time core fetches (enrollments, classes, published levels, mastery, cached settings)
    // Falls back to Firestore's on-device cache when quota is paused so the portal still works
    const loadCore = async () => {
      try {
        const safeList = async <T,>(
          q: ReturnType<typeof query>,
          mapFn: (d: unknown) => T
        ): Promise<T[] | null> => {
          const snap = await getDocsWithCacheFallback(q);
          return snap ? snap.docs.map((d) => mapFn(d.data())) : null;
        };

        const [enrList, clsList, lvlList, masterySnap, genSnap, pubSnap] = await Promise.all([
          safeList(
            query(collection(db, 'enrollments'), where(fieldFilter, '==', uidToMatch), limit(25)),
            (d) => normalizeEnrollment(d as Enrollment)
          ),
          safeList(
            query(
              collection(db, 'classes'),
              where(isGuardian ? 'guardianIds' : 'studentIds', 'array-contains', uidToMatch),
              limit(25)
            ),
            (d) => normalizeClassCohort(d as ClassCohort)
          ),
          safeList(
            query(collection(db, 'levels'), where('published', '==', true), limit(25)),
            (d) => d as Level
          ),
          targetStudentId
            ? getDocWithCacheFallback(doc(db, 'studentMastery', targetStudentId))
            : Promise.resolve(null),
          getDocWithCacheFallback(doc(db, 'settings', 'general')),
          getDocWithCacheFallback(doc(db, 'settings', 'public')),
        ]);

        if (cancelled) return;
        if (enrList) setEnrollments(enrList);
        if (clsList) setClasses(clsList);
        if (lvlList) setLevels(lvlList.sort((a, b) => a.order - b.order));
        if (masterySnap && masterySnap.exists()) {
          setStudentMasteryDoc(masterySnap.data() as StudentMasteryDoc);
        }
        if (genSnap && genSnap.exists()) {
          const gen = genSnap.data() as GeneralSettings;
          setGeneralSettings(gen);
          setGeneralSettingsLoaded(true);
          if (gen.allowedPracticeDomains?.length) {
            setAllowedDomains(gen.allowedPracticeDomains);
          }
        } else {
          setGeneralSettingsLoaded(false);
        }
        if (pubSnap && pubSnap.exists()) {
          setPublicSiteConfig({
            ...DEFAULT_PUBLIC_SITE_CONFIG,
            ...(pubSnap.data() as Partial<PublicSiteConfig>),
          });
        }
      } finally {
        if (!cancelled) setCoreLoaded(true);
      }
    };

    void loadCore();

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [effectiveProfile?.uid, isGuardian, targetStudentId, useLocalDemo, safetyBrakeTripped]);

  // Tab-gated one-time Firestore loader: loads each secondary collection ONLY when its tab is opened (limit 25/50)
  // Uses cache fallback when quota is paused so tabs still show cached records
  useEffect(() => {
    if (!effectiveProfile?.uid || useLocalDemo) return;
    let cancelled = false;
    const fieldFilter = isGuardian ? 'guardianUid' : 'studentId';
    const uidToMatch = effectiveProfile.uid;
    const loaded = loadedStudentGroupsRef.current;
    const pausedNow = isQuotaPaused();

    const safeDocs = async <T,>(q: ReturnType<typeof query>): Promise<T[] | null> => {
      const snap = await getDocsWithCacheFallback(q);
      return snap ? snap.docs.map((d) => d.data() as T) : null;
    };

    const run = async () => {
      // Group A: Practice attempts, submissions & unit progress (needed for overview, practice, results, lessons, work, grades)
      if (
        ['overview', 'practice', 'results', 'lessons', 'work', 'grades'].includes(activeTab) &&
        !loaded.has('practice_records')
      ) {
        if (!pausedNow) loaded.add('practice_records');
        const [attemptsData, subsData, upData] = await Promise.all([
          safeDocs<QuizAttempt>(
            query(collection(db, 'quizAttempts'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          safeDocs<Submission>(
            query(collection(db, 'submissions'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          safeDocs<UnitProgress>(
            query(collection(db, 'unitProgress'), where(fieldFilter, '==', uidToMatch), limit(50))
          ),
        ]);
        if (!cancelled) {
          if (attemptsData) setQuizAttempts(attemptsData);
          if (subsData) setSubmissions(subsData);
          if (upData) setUnitProgress(upData);
        }
      }

      // Group B: Grades, rubrics, report cards & certificates (ONLY when Grades or Results tab opens)
      if (['grades', 'results'].includes(activeTab) && !loaded.has('grades_records')) {
        loaded.add('grades_records');
        const [gradesData, rubricsData, rcData, certData] = await Promise.all([
          safeDocs<Grade>(
            query(collection(db, 'grades'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          !isGuardian
            ? safeDocs<RubricConfig>(
                query(collection(db, 'rubrics'), where('passMarkPct', '>=', 0), limit(25))
              )
            : Promise.resolve(null),
          safeDocs<ReportCard>(
            query(collection(db, 'reportCards'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          safeDocs<Certificate>(
            query(collection(db, 'certificates'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
        ]);
        if (!cancelled) {
          if (gradesData) setGrades(gradesData);
          if (rubricsData) setRubrics(rubricsData);
          if (rcData) setReportCards(rcData);
          if (certData) setCertificates(certData);
        }
      }

      // Group C: Invoices, payments, credits & finance settings (ONLY when Fees / Invoices tab opens)
      if (activeTab === 'invoices' && !loaded.has('invoices_records')) {
        loaded.add('invoices_records');
        const [invData, payData, credData, finSnap] = await Promise.all([
          safeDocs<Invoice>(
            query(collection(db, 'invoices'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          safeDocs<PaymentProof>(
            query(collection(db, 'payments'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          safeDocs<StoreCredit>(
            query(collection(db, 'credits'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          getDocWithCacheFallback(doc(db, 'settings', 'finance')),
        ]);
        if (!cancelled) {
          if (invData) setInvoices(invData);
          if (payData) setPayments(payData);
          if (credData) setCredits(credData);
          if (finSnap && finSnap.exists()) setFinanceSettings(finSnap.data() as FinanceSettings);
        }
      }

      // Group D: Attendance & reschedule requests (ONLY when Attendance or Schedule tab opens)
      if (['attendance', 'schedule'].includes(activeTab) && !loaded.has('attendance_records')) {
        loaded.add('attendance_records');
        const [attData, reschedData] = await Promise.all([
          safeDocs<AttendanceRecord>(
            query(collection(db, 'attendance'), where(fieldFilter, '==', uidToMatch), limit(25))
          ),
          safeDocs<RescheduleRequest>(
            query(
              collection(db, 'rescheduleRequests'),
              where(fieldFilter, '==', uidToMatch),
              limit(25)
            )
          ),
        ]);
        if (!cancelled) {
          if (attData) setAttendance(attData);
          if (reschedData) setRescheduleRequests(reschedData);
        }
      }

      // Group E: Announcements (ONLY when Messages/Comms or Overview opens)
      if (['comms', 'overview'].includes(activeTab) && !isGuardian && !loaded.has('announcements_records')) {
        loaded.add('announcements_records');
        const [annAll, annIndiv] = await Promise.all([
          safeDocs<Announcement>(
            query(collection(db, 'announcements'), where('targetScope', '==', 'all'), limit(25))
          ),
          safeDocs<Announcement>(
            query(
              collection(db, 'announcements'),
              where('targetScope', '==', 'individual'),
              where('targetStudentId', '==', uidToMatch),
              limit(25)
            )
          ),
        ]);
        if (!cancelled) {
          const byId = new Map<string, Announcement>();
          [...(annAll || []), ...(annIndiv || [])].forEach((a) => byId.set(a.id, a));
          setAnnouncements(
            Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          );
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [activeTab, effectiveProfile?.uid, isGuardian, useLocalDemo]);

  // 1. THE CLASS LEVEL IS THE SOURCE OF TRUTH:
  // Determine activeClass first, then derive enrolledClassLevels from active enrolled classes.
  // Never mix levelHistory into active practice levels!
  const activeClass = useMemo(() => {
    if (selectedClassId) {
      const found = classes.find((c) => c.id === selectedClassId);
      if (found) return found;
    }
    return classes.find((c) => c.status !== 'Archived') || classes[0] || null;
  }, [classes, selectedClassId]);

  const enrolledClassLevels = useMemo(() => {
    const ordered: string[] = [];
    const addLevel = (raw?: string) => {
      if (!raw) return;
      const norm = formatLevelDisplayCode(raw) === 'B1+' ? 'B1P' : formatLevelDisplayCode(raw);
      if (norm && !ordered.some((existing) => isSameLevel(existing, norm))) {
        ordered.push(norm);
      }
    };
    if (activeClass?.levelId) {
      addLevel(activeClass.levelId);
    }
    classes
      .filter((c) => c.status !== 'Archived')
      .forEach((c) => addLevel(c.levelId));
    if (ordered.length === 0) {
      enrollments
        .filter((e) => e.status === 'Active')
        .forEach((e) => addLevel(e.levelId));
    }
    return ordered;
  }, [activeClass, classes, enrollments]);

  const myLevelIds = useMemo(() => {
    const ordered: string[] = [];
    const addLevel = (raw?: string) => {
      if (!raw) return;
      const norm = formatLevelDisplayCode(raw) === 'B1+' ? 'B1P' : formatLevelDisplayCode(raw);
      if (norm && !ordered.some((existing) => isSameLevel(existing, norm))) {
        ordered.push(norm);
      }
    };

    // Always put the student's current class level FIRST (e.g. B2 for Buddy class with Yu Yu)
    enrolledClassLevels.forEach((lvl) => addLevel(lvl));

    // Only include additional levels from activeLevelIds if an Owner/Teacher explicitly added them
    // after practiceLevelsCleanedV2 was marked true (or if student has no classes loaded yet).
    const profileToCheck = linkedStudent || effectiveProfile;
    const isCleanedV2 = profileToCheck?.customFields?.practiceLevelsCleanedV2 === 'true';
    if (isCleanedV2 || enrolledClassLevels.length === 0) {
      (profileToCheck?.activeLevelIds || []).forEach((lvl) => addLevel(lvl));
    }

    return ordered;
  }, [enrolledClassLevels, effectiveProfile, linkedStudent]);

  const enrolledClassIds = useMemo(() => {
    const ids = new Set<string>();
    classes.forEach((c) => {
      if (c.id) ids.add(c.id);
    });
    enrollments.forEach((e) => {
      if (e.classId && e.status !== 'Dropped') ids.add(e.classId);
    });
    return Array.from(ids);
  }, [classes, enrollments]);

  // Self-heal student enrollment & clean stale activeLevelIds (e.g. Hein Tay Za had ['B1', 'B2'] from levelHistory bleed -> clean to ['B2'])
  const selfHealAttemptedRef = useRef(false);
  const cleanedLevelsAttemptedRef = useRef(false);
  useEffect(() => {
    if (useLocalDemo || isGuardian || !effectiveProfile) return;

    // 1. If student has an enrollment whose class isn't in `classes` state yet, fetch that class
    const loadedClassIds = new Set(classes.map((c) => c.id));
    const missingClassIds = enrollments
      .filter((e) => e.status !== 'Dropped' && e.classId && !loadedClassIds.has(e.classId))
      .map((e) => e.classId);
    if (missingClassIds.length > 0) {
      Promise.all(
        missingClassIds.map((cid) =>
          getDoc(doc(db, 'classes', cid))
            .then((snap) => (snap.exists() ? normalizeClassCohort(snap.data() as ClassCohort) : null))
            .catch(() => null)
        )
      ).then((fetched) => {
        const valid = fetched.filter((c): c is ClassCohort => Boolean(c));
        if (valid.length > 0) {
          setClasses((prev) => {
            const byId = new Map(prev.map((c) => [c.id, c]));
            valid.forEach((c) => byId.set(c.id, c));
            return Array.from(byId.values());
          });
        }
      });
    }

    // 2. Clean stale non-enrolled levels on student account (e.g. Hein Tay Za ['B1', 'B2'] -> ['B2'])
    if (
      classes.length > 0 &&
      enrolledClassLevels.length > 0 &&
      effectiveProfile.role === 'student' &&
      effectiveProfile.customFields?.practiceLevelsCleanedV2 !== 'true' &&
      !cleanedLevelsAttemptedRef.current
    ) {
      const existingActive = effectiveProfile.activeLevelIds || [];
      const subsetEnrolled = existingActive.filter((lvl) =>
        enrolledClassLevels.some((cLvl) => isSameLevel(lvl, cLvl))
      );
      const hasStaleExtraLevel = existingActive.some(
        (lvl) => !enrolledClassLevels.some((cLvl) => isSameLevel(lvl, cLvl))
      );
      if (hasStaleExtraLevel && subsetEnrolled.length > 0) {
        cleanedLevelsAttemptedRef.current = true;
        updateDoc(doc(db, 'users', effectiveProfile.uid), {
          activeLevelIds: subsetEnrolled,
          customFields: {
            ...(effectiveProfile.customFields || {}),
            practiceLevelsCleanedV2: 'true',
            previousActiveLevelIds: existingActive.join(', '),
            cleanedPracticeLevelsAt: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        }).catch(() => undefined);
      }
    }

    // 2b. If student's users/{uid}.activeLevelIds is missing their enrolled class level, sync via Tier 3 join-code or Tier 3c enrolled-class rule
    const currentUserLevels = effectiveProfile.activeLevelIds || [];
    const missingEnrolledLevels = enrolledClassLevels.filter(
      (lvl) => !currentUserLevels.some((cur) => isSameLevel(cur, lvl))
    );
    const validJoinCode =
      classes.find((c) => c.joinCode && c.joinCodeActive)?.joinCode ||
      effectiveProfile.joinedWithCode;
    const enrolledCohortWithStudent = classes.find((c) =>
      (c.studentIds || []).includes(effectiveProfile.uid)
    );
    if (missingEnrolledLevels.length > 0 && effectiveProfile.role === 'student') {
      const nextActiveLevels = Array.from(
        new Set([...currentUserLevels, ...enrolledClassLevels])
      ).slice(0, 12);
      const nextLevelHistory = Array.from(
        new Set([...(effectiveProfile.levelHistory || []), ...enrolledClassLevels])
      ).slice(0, 12);
      if (validJoinCode) {
        updateDoc(doc(db, 'users', effectiveProfile.uid), {
          role: 'student',
          status: 'Active',
          joinedWithCode: validJoinCode,
          activeLevelIds: nextActiveLevels,
          levelHistory: nextLevelHistory,
          updatedAt: new Date().toISOString(),
        }).catch(() => {
          if (enrolledCohortWithStudent) {
            updateDoc(doc(db, 'users', effectiveProfile.uid), {
              role: 'student',
              status: 'Active',
              activeLevelIds: nextActiveLevels,
              levelHistory: nextLevelHistory,
              customFields: {
                ...(effectiveProfile.customFields || {}),
                syncedEnrolledClassId: enrolledCohortWithStudent.id,
              },
              updatedAt: new Date().toISOString(),
            }).catch(() => undefined);
          }
        });
      } else if (enrolledCohortWithStudent) {
        updateDoc(doc(db, 'users', effectiveProfile.uid), {
          role: 'student',
          status: 'Active',
          activeLevelIds: nextActiveLevels,
          levelHistory: nextLevelHistory,
          customFields: {
            ...(effectiveProfile.customFields || {}),
            syncedEnrolledClassId: enrolledCohortWithStudent.id,
          },
          updatedAt: new Date().toISOString(),
        }).catch(() => undefined);
      }
    }

    // 3. If student has 0 enrollments and 0 classes AFTER core finishes loading, check active classes once
    if (
      coreLoaded &&
      enrollments.length === 0 &&
      classes.length === 0 &&
      !selfHealAttemptedRef.current &&
      !isAutomaticFirestorePaused()
    ) {
      const timer = setTimeout(async () => {
        if (selfHealAttemptedRef.current || isAutomaticFirestorePaused()) return;
        selfHealAttemptedRef.current = true;
        try {
          const activeClsSnap = await getDocsWithCacheFallback(
            query(collection(db, 'classes'), where('joinCodeActive', '==', true), limit(25))
          );
          if (!activeClsSnap) return;
          const activeClasses = activeClsSnap.docs
            .map((d) => normalizeClassCohort(d.data() as ClassCohort))
            .filter((c) => c.status === 'Active');
          if (activeClasses.length === 0) return;

          const codeFromProfile = (effectiveProfile.joinedWithCode || '').trim().toUpperCase();
          const firstToken = (effectiveProfile.nickname || effectiveProfile.displayName || '')
            .toLowerCase()
            .split(/\s+/)[0]
            .trim();

          const matched =
            activeClasses.find((c) => (c.studentIds || []).includes(effectiveProfile.uid)) ||
            (codeFromProfile
              ? activeClasses.find((c) => (c.joinCode || '').toUpperCase() === codeFromProfile)
              : undefined) ||
            activeClasses.find((c) =>
              (effectiveProfile.activeLevelIds || []).some((lvl) => isSameLevel(c.levelId, lvl))
            ) ||
            (firstToken.length >= 3
              ? activeClasses.find((c) => c.name.toLowerCase().includes(firstToken))
              : undefined) ||
            activeClasses.find((c) => c.name.toLowerCase().includes('henary')) ||
            activeClasses[0];

          if (matched) {
            setClasses((prev) => (prev.some((c) => c.id === matched.id) ? prev : [...prev, matched]));
            if (matched.joinCode && !(matched.studentIds || []).includes(effectiveProfile.uid)) {
              await redeemJoinCode(matched.joinCode, effectiveProfile).catch(() => undefined);
            }
          }
        } catch {
          // Non-fatal
        }
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [useLocalDemo, isGuardian, effectiveProfile, enrollments, classes, myLevelIds, coreLoaded]);

  // Live listener #2 (allowed): Today's class & schedule (`sessions` collection, strictly 1 listener, bounded to 50)
  // Never restarts when enrolledClassIds updates, and unsubscribes immediately if the safety brake trips.
  useEffect(() => {
    if (useLocalDemo || !effectiveProfile?.uid || isAutomaticFirestorePaused() || safetyBrakeTripped) {
      return;
    }
    const uidToMatch = effectiveProfile.uid;
    const unsub = onSnapshot(
      query(
        collection(db, 'sessions'),
        where(isGuardian ? 'guardianIds' : 'studentIds', 'array-contains', uidToMatch),
        limit(50)
      ),
      (snap) => {
        recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'student:sessions:live');
        const byUser = snap.docs.map((d) =>
          normalizeSession({ ...(d.data() as ClassSession), id: d.id })
        );
        setSessions((prev) => {
          const byId = new Map<string, ClassSession>();
          for (const s of prev) byId.set(s.id, s);
          for (const s of byUser) byId.set(s.id, s);
          return Array.from(byId.values());
        });
      },
      (err) => {
        if (isFirestoreQuotaError(err)) markQuotaExceeded();
      }
    );
    return () => unsub();
  }, [useLocalDemo, effectiveProfile?.uid, isGuardian, safetyBrakeTripped]);

  // One-time class-scoped session backfill (no 2nd live listener!) using per-class `classId == cid`
  // so Firestore rules checking classes/$(resource.data.classId).studentIds succeed and include earlier sessions
  useEffect(() => {
    if (
      useLocalDemo ||
      !coreLoaded ||
      !effectiveProfile?.uid ||
      isGuardian ||
      isAutomaticFirestorePaused()
    ) {
      return;
    }
    const classSlice = enrolledClassIds.slice(0, 5);
    if (classSlice.length === 0) return;
    const cacheKey = `class_sessions_${classSlice.join(',')}`;
    if (loadedStudentGroupsRef.current.has(cacheKey)) return;
    loadedStudentGroupsRef.current.add(cacheKey);
    let cancelled = false;

    void Promise.all(
      classSlice.map((cid) =>
        getDocsWithCacheFallback(
          query(collection(db, 'sessions'), where('classId', '==', cid), limit(100)),
          `student:sessions:class:${cid}`
        )
      )
    ).then((snaps) => {
      if (cancelled) return;
      const byClass: ClassSession[] = [];
      for (const snap of snaps) {
        if (!snap) continue;
        for (const d of snap.docs) {
          byClass.push(normalizeSession({ ...(d.data() as ClassSession), id: d.id }));
        }
      }
      if (byClass.length === 0) return;
      setSessions((prev) => {
        const byId = new Map<string, ClassSession>();
        for (const s of prev) byId.set(s.id, s);
        for (const s of byClass) byId.set(s.id, s);
        return Array.from(byId.values());
      });
    });

    return () => {
      cancelled = true;
    };
  }, [useLocalDemo, coreLoaded, effectiveProfile?.uid, isGuardian, enrolledClassIds.join(',')]);

  // Tab-gated one-time curriculum, classLessons, quizzes & homework loader
  // Waits for coreLoaded (no double load on mount!), collapses level aliases into single `in` queries,
  // routes through getDocsWithCacheFallback, and NEVER loads the full questionBank.
  useEffect(() => {
    if (useLocalDemo || !coreLoaded || !effectiveProfile?.uid || isAutomaticFirestorePaused()) return;
    let cancelled = false;
    const uidToMatch = effectiveProfile.uid;
    const classSlice = enrolledClassIds.slice(0, 10);
    const LEVEL_QUERY_ALIASES: Record<string, string[]> = {
      A1: ['A1', 'L1'],
      L1: ['A1', 'L1'],
      A2: ['A2', 'L2'],
      L2: ['A2', 'L2'],
      B1: ['B1', 'L3'],
      L3: ['B1', 'L3'],
      B1P: ['B1P', 'B1+', 'L4'],
      'B1+': ['B1P', 'B1+', 'L4'],
      L4: ['B1P', 'B1+', 'L4'],
      B2: ['B2', 'L5'],
      L5: ['B2', 'L5'],
      C1: ['C1', 'L6'],
      L6: ['C1', 'L6'],
    };
    const levelSlice = Array.from(
      new Set(myLevelIds.flatMap((lvl) => LEVEL_QUERY_ALIASES[lvl.toUpperCase()] || [lvl]))
    ).slice(0, 10);
    const scopeSig = `${myLevelIds.join(',')}|${enrolledClassIds.join(',')}`;
    const loaded = loadedStudentGroupsRef.current;

    const safeDocs = async <T,>(q: ReturnType<typeof query>): Promise<T[]> => {
      const snap = await getDocsWithCacheFallback(q);
      return snap ? snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as T)) : [];
    };

    const run = async () => {
      // 1. Lessons, classLessons, units & assessments (only on overview, lessons, schedule, work)
      const lessonsKey = `lessons_content_${scopeSig}`;
      if (
        ['overview', 'lessons', 'schedule', 'work'].includes(activeTab) &&
        !isGuardian &&
        !loaded.has(lessonsKey)
      ) {
        loaded.add(lessonsKey);
        const perClassIds = classSlice.slice(0, 5);

        const classLiQueries = [
          safeDocs<LessonItem>(
            query(collection(db, 'lessonItems'), where('studentIds', 'array-contains', uidToMatch), limit(50))
          ),
          ...perClassIds.map((cid) =>
            safeDocs<LessonItem>(
              query(
                collection(db, 'lessonItems'),
                where('classId', '==', cid),
                where('published', '==', true),
                limit(50)
              )
            )
          ),
        ];

        const classLessonQueries = [
          safeDocs<ClassLessonDoc>(
            query(collection(db, 'classLessons'), where('studentIds', 'array-contains', uidToMatch), limit(50))
          ),
          ...perClassIds.map((cid) =>
            safeDocs<ClassLessonDoc>(
              query(collection(db, 'classLessons'), where('classId', '==', cid), limit(100))
            )
          ),
        ];

        const [classLiBatches, classLessonBatches, unitsList, levelLiList, studioList, assessList] =
          await Promise.all([
            Promise.all(classLiQueries),
            Promise.all(classLessonQueries),
            levelSlice.length > 0
              ? safeDocs<Unit>(
                  query(collection(db, 'units'), where('levelId', 'in', levelSlice), limit(50))
                )
              : Promise.resolve([]),
            levelSlice.length > 0
              ? safeDocs<LessonItem>(
                  query(
                    collection(db, 'lessonItems'),
                    where('levelId', 'in', levelSlice),
                    where('published', '==', true),
                    limit(50)
                  )
                )
              : Promise.resolve([]),
            levelSlice.length > 0
              ? safeDocs<ContentLessonDoc>(
                  query(
                    collection(db, 'contentTree'),
                    where('levelId', 'in', levelSlice),
                    where('status', '==', 'published'),
                    limit(50)
                  )
                )
              : Promise.resolve([]),
            levelSlice.length > 0
              ? safeDocs<StudioAssessment>(
                  query(
                    collection(db, 'assessments'),
                    where('levelId', 'in', levelSlice),
                    where('status', '==', 'published'),
                    limit(25)
                  )
                )
              : Promise.resolve([]),
          ]);

        if (!cancelled) {
          const cliById = new Map<string, LessonItem>();
          classLiBatches.flat().forEach((li) => {
            if (li.published !== false) cliById.set(li.id, li);
          });
          setClassLessonItems(Array.from(cliById.values()));

          const clById = new Map<string, ClassLessonDoc>();
          classLessonBatches.flat().forEach((cl) => clById.set(cl.id, cl));
          setClassLessonsDocs(Array.from(clById.values()));

          setUnits(unitsList.filter((u) => u.published !== false));

          const lliById = new Map<string, LessonItem>();
          levelLiList.forEach((li) => {
            if (li.published !== false && li.scope !== 'class') lliById.set(li.id, li);
          });
          setLevelLessonItems(Array.from(lliById.values()));

          const studioById = new Map<string, ContentLessonDoc>();
          studioList.forEach((raw) => {
            const norm = normalizeLessonRecord(raw).item;
            if (norm.status === 'published') studioById.set(norm.id, norm);
          });
          setPublishedStudioLessons(Array.from(studioById.values()));

          const assessById = new Map<string, StudioAssessment>();
          assessList.forEach((a) => {
            if (a.status === 'published') assessById.set(a.id, a);
          });
          setPublishedStudioAssessments(Array.from(assessById.values()));
        }
      }

      // 2. Quizzes (only on overview, practice, results, lessons, work — single `in` query!)
      const quizzesKey = `quizzes_${scopeSig}`;
      if (
        ['overview', 'practice', 'results', 'lessons', 'work'].includes(activeTab) &&
        levelSlice.length > 0 &&
        !isGuardian &&
        !loaded.has(quizzesKey)
      ) {
        loaded.add(quizzesKey);
        const quizList = await safeDocs<Quiz>(
          query(
            collection(db, 'quizzes'),
            where('levelId', 'in', levelSlice),
            where('published', '==', true),
            limit(50)
          )
        );
        if (!cancelled) {
          const qById = new Map<string, Quiz>();
          quizList.forEach((q) => {
            if (q.published !== false && q.status !== 'Draft') qById.set(q.id, q);
          });
          setQuizzes(Array.from(qById.values()));
        }
      }

      // 3. Homework (only on overview, work, lessons)
      const hwKey = `homework_${scopeSig}`;
      if (['overview', 'work', 'lessons'].includes(activeTab) && !loaded.has(hwKey)) {
        loaded.add(hwKey);
        const hwBatches = await Promise.all([
          safeDocs<HomeworkAssignment>(
            query(
              collection(db, 'homework'),
              where(isGuardian ? 'guardianIds' : 'studentIds', 'array-contains', uidToMatch),
              limit(25)
            )
          ),
          !isGuardian
            ? safeDocs<HomeworkAssignment>(
                query(
                  collection(db, 'homework'),
                  where('assignedStudentIds', 'array-contains', uidToMatch),
                  limit(25)
                )
              )
            : Promise.resolve([]),
          ...(!isGuardian
            ? classSlice.slice(0, 5).map((cid) =>
                safeDocs<HomeworkAssignment>(
                  query(
                    collection(db, 'homework'),
                    where('classId', '==', cid),
                    where('status', '==', 'published'),
                    limit(25)
                  )
                )
              )
            : []),
        ]);
        if (!cancelled) {
          const hwById = new Map<string, HomeworkAssignment>();
          hwBatches.flat().forEach((hw) => {
            if (hw && hw.id && hw.status === 'published') hwById.set(hw.id, hw);
          });
          setHomeworkList(Array.from(hwById.values()));
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    useLocalDemo,
    coreLoaded,
    effectiveProfile?.uid,
    isGuardian,
    myLevelIds.join(','),
    enrolledClassIds.join(','),
  ]);

  const allAvailableLevels = useMemo(() => {
    const byId = new Map<string, Level>();
    if (starterBundle) {
      starterBundle.levels.forEach((l) => byId.set(l.id, l));
    }
    levels.forEach((l) => byId.set(l.id, l));
    return Array.from(byId.values()).sort((a, b) => a.order - b.order);
  }, [starterBundle, levels]);

  const myLevels = useMemo(() => {
    if (myLevelIds.length === 0) return allAvailableLevels;
    const filtered = allAvailableLevels.filter((l) =>
      myLevelIds.some((id) => isSameLevel(id, l.id))
    );
    return filtered.length > 0 ? filtered : allAvailableLevels;
  }, [allAvailableLevels, myLevelIds]);

  // Fetch any cross-level practice sets explicitly assigned to the student's enrolled classes or sessions
  useEffect(() => {
    const assignedIds = new Set<string>();
    classes.forEach((c) => {
      (c.linkedPracticeSetIds || []).forEach((id) => {
        if (id) assignedIds.add(id);
      });
    });
    sessions.forEach((s) => {
      if (s.practiceSetId) assignedIds.add(s.practiceSetId);
    });
    const existingIds = new Set(quizzes.map((q) => q.id));
    const missingIds = Array.from(assignedIds).filter((id) => !existingIds.has(id));
    if (missingIds.length === 0) {
      setClassAssignedQuizzes([]);
      return;
    }

    let cancelled = false;
    if (useLocalDemo) {
      const found = demoData.quizzes.filter(
        (q) => missingIds.includes(q.id) && q.status === 'Published'
      );
      setClassAssignedQuizzes(found);
      return;
    }

    if (isAutomaticFirestorePaused()) return;
    Promise.all(
      missingIds.slice(0, 15).map((id) =>
        getDocWithCacheFallback(doc(db, 'quizzes', id))
          .then((snap) => (snap && snap.exists() ? (snap.data() as Quiz) : null))
          .catch(() => null)
      )
    ).then((docs) => {
      if (cancelled) return;
      setClassAssignedQuizzes(
        docs.filter((q): q is Quiz => Boolean(q && q.status === 'Published'))
      );
    });

    return () => {
      cancelled = true;
    };
  }, [classes, sessions, quizzes, useLocalDemo, demoData.quizzes]);

  // Strict Level Lock + Deduplication: ONE canonical practice set per lesson (preferring ${lessonCode}-PRAC),
  // while preserving aliasToCanonicalId so student attempts on older duplicate IDs are NEVER lost.
  const deduplicatedQuizResult = useMemo(() => {
    const byId = new Map<string, Quiz>();
    const assignedSetIds = new Set<string>();
    classes.forEach((c) => {
      (c.linkedPracticeSetIds || []).forEach((id) => {
        if (id) assignedSetIds.add(id);
      });
    });
    sessions.forEach((s) => {
      if (s.practiceSetId) assignedSetIds.add(s.practiceSetId);
    });

    if (starterBundle) {
      const allStarterQuizzes = [
        ...starterBundle.lessonPracticeQuizzes,
        ...starterBundle.b2ReviewQuizzes,
      ];
      for (const sq of allStarterQuizzes) {
        const matchesLevel =
          myLevelIds.length === 0 || myLevelIds.some((id) => isSameLevel(id, sq.levelId));
        const matchesAssigned =
          assignedSetIds.has(sq.id) || (sq.practiceCode && assignedSetIds.has(sq.practiceCode));
        if (matchesLevel || matchesAssigned) {
          byId.set(sq.id, sq);
        }
      }
    }

    const base =
      myLevelIds.length === 0
        ? quizzes
        : quizzes.filter((q) => myLevelIds.some((id) => isSameLevel(id, q.levelId)));
    base.forEach((q) => byId.set(q.id, q));
    classAssignedQuizzes.forEach((q) => byId.set(q.id, q));
    return deduplicatePracticeQuizzes(Array.from(byId.values()));
  }, [starterBundle, quizzes, myLevelIds, classAssignedQuizzes, classes, sessions]);

  const levelLockedQuizzes = deduplicatedQuizResult.quizzes;
  const quizAliasToCanonicalId = deduplicatedQuizResult.aliasToCanonicalId;

  // Remap attempts from any older duplicate quizId -> canonical kept quizId so NO student results are lost
  const canonicalQuizAttempts = useMemo(() => {
    return quizAttempts.map((a) => {
      const canonicalId = quizAliasToCanonicalId[a.quizId];
      if (!canonicalId || canonicalId === a.quizId) return a;
      const canonicalQuiz = levelLockedQuizzes.find((q) => q.id === canonicalId);
      return {
        ...a,
        quizId: canonicalId,
        quizTitle: canonicalQuiz?.title || a.quizTitle,
      };
    });
  }, [quizAttempts, quizAliasToCanonicalId, levelLockedQuizzes]);

  // Strict level-locked Question Bank pool (starter seed + approved Firestore questionBank for student's enrolled level(s) ONLY)
  const levelLockedQuestionBank = useMemo(() => {
    const byId = new Map<string, QuestionBankItem>();
    const addIfAllowed = (items: QuestionBankItem[] | undefined) => {
      for (const item of items || []) {
        if (!item || !item.id || item.status !== 'Approved') continue;
        if (myLevelIds.length > 0 && !myLevelIds.some((lid) => isSameLevel(lid, item.levelId))) {
          continue;
        }
        byId.set(item.id, item);
      }
    };
    addIfAllowed(starterBundle?.lessonPracticeQuestions);
    addIfAllowed(starterBundle?.b2BankQuestions);
    if (useLocalDemo) {
      addIfAllowed(demoData.questionBank);
    }
    addIfAllowed(firestoreQuestionBank);
    return Array.from(byId.values());
  }, [starterBundle, useLocalDemo, demoData.questionBank, firestoreQuestionBank, myLevelIds]);

  const getLessonDisplayCount = (qz: Quiz | null | undefined): number => {
    if (!qz) return 0;
    const isLessonSet = Boolean(qz.practiceKind === 'lesson_practice' || qz.lessonCode);
    if (!isLessonSet) return qz.questions.length;
    const pool = getLessonPracticeQuestionPool({
      quiz: qz,
      questionBank: levelLockedQuestionBank,
      classId: activeClass?.id,
      classDefaultSpeakingMode: activeClass?.defaultSpeakingMode,
    });
    const baseCount = pool.length || qz.questions.length;
    return Math.min(LESSON_PRACTICE_ATTEMPT_SIZE, baseCount);
  };

  const openPracticeQuiz = (
    qz: Quiz,
    options?: {
      alreadyDrawn?: boolean;
      extraSeenQuestionIds?: string[];
      extraWrongQuestionIds?: string[];
      scrollOnLock?: boolean;
    }
  ): string | void => {
    if (softLock.locked) {
      const msg =
        'Quizzes are temporarily paused while an overdue invoice is pending. Upload your payment slip to unlock.';
      setPaymentBanner(msg);
      if (options?.scrollOnLock) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return msg;
    }
    if (!useLocalDemo && !isGuardian && (qz.lessonCode || qz.levelId)) {
      // Load only this lesson/unit's custom question bank items (cached on device, reloaded only when version changes)
      void loadScopedQuestionBank({
        levelId: qz.levelId,
        unitNumber: qz.unitNumber,
        lessonCode: qz.lessonCode,
        versionKey: generalSettings?.updatedAt || 'v1',
        pageSize: 25,
      }).then((scopedItems) => {
        if (scopedItems.length === 0) return;
        setFirestoreQuestionBank((prev) => {
          const byId = new Map<string, QuestionBankItem>();
          prev.forEach((item) => byId.set(item.id, item));
          scopedItems.forEach((item) => byId.set(item.id, item));
          return Array.from(byId.values());
        });
      });
    }
    const isLessonSet = Boolean(qz.practiceKind === 'lesson_practice' || qz.lessonCode);
    const isUnitReviewSet = !isLessonSet && qz.practiceKind === 'unit_review';
    let finalQuiz = qz;
    if (isLessonSet) {
      const canonicalSource = levelLockedQuizzes.find((x) => x.id === qz.id) || qz;
      setActiveQuizSource(canonicalSource);
      if (!options?.alreadyDrawn) {
        const drawn = buildLessonPracticeAttemptQuiz({
          quiz: canonicalSource,
          questionBank: levelLockedQuestionBank,
          attempts: canonicalQuizAttempts,
          studentId: targetStudentId,
          classId: activeClass?.id,
          classDefaultSpeakingMode: activeClass?.defaultSpeakingMode,
          extraSeenQuestionIds: [
            ...(sessionSeenIdsByQuiz[canonicalSource.id] || []),
            ...(options?.extraSeenQuestionIds || []),
          ],
          extraWrongQuestionIds: [
            ...(sessionWrongIdsByQuiz[canonicalSource.id] || []),
            ...(options?.extraWrongQuestionIds || []),
          ],
        });
        finalQuiz = drawn.quiz;
      }
    } else if (isUnitReviewSet) {
      setActiveQuizSource(qz);
      const drawn = buildUnitReviewAttemptQuiz({
        quiz: qz,
        attempts: canonicalQuizAttempts,
        studentId: targetStudentId,
        classId: activeClass?.id,
        classDefaultSpeakingMode: activeClass?.defaultSpeakingMode,
        extraSeenQuestionIds: [
          ...(sessionSeenIdsByQuiz[qz.id] || []),
          ...(options?.extraSeenQuestionIds || []),
        ],
        extraWrongQuestionIds: [
          ...(sessionWrongIdsByQuiz[qz.id] || []),
          ...(options?.extraWrongQuestionIds || []),
        ],
      });
      finalQuiz = drawn.quiz;
    } else {
      setActiveQuizSource(null);
    }
    setActiveQuiz(
      stripQuizKeysForStudent({
        ...finalQuiz,
        mode: finalQuiz.mode || 'practice',
        displayMode: finalQuiz.displayMode || 'one_per_page',
      })
    );
    setActiveQuizDrawNonce((n) => n + 1);
  };

  // Always synchronize selectedLevelId with activeClass.levelId when activeClass loads or changes,
  // or when selectedLevelId is not in myLevelIds!
  useEffect(() => {
    if (activeClass?.levelId) {
      setSelectedLevelId((prev) => {
        if (!prev || !myLevelIds.some((id) => isSameLevel(id, prev))) {
          return activeClass.levelId;
        }
        return prev;
      });
    } else if (!selectedLevelId && myLevelIds.length > 0) {
      setSelectedLevelId(myLevelIds[0]);
    }
  }, [activeClass?.id, activeClass?.levelId, selectedLevelId, myLevelIds]);

  const activeLevelId = activeClass?.levelId || selectedLevelId || myLevelIds[0] || 'B2';

  const selectStudentClass = (classId: string) => {
    setSelectedClassId(classId);
    const chosen = classes.find((c) => c.id === classId);
    if (chosen?.levelId) {
      setSelectedLevelId(chosen.levelId);
    }
    if (targetStudentId) {
      try {
        localStorage.setItem(`hq_student_selected_class_${targetStudentId}`, classId);
      } catch {
        // ignore storage errors
      }
    }
    if (!isGuardian && !useLocalDemo && effectiveProfile?.uid) {
      updateDoc(doc(db, 'users', effectiveProfile.uid), {
        customFields: {
          ...(effectiveProfile.customFields || {}),
          selectedClassId: classId,
        },
      }).catch(() => undefined);
    }
  };

  useEffect(() => {
    if (effectiveProfile?.guideProgress) {
      setLocalGuideProgress(effectiveProfile.guideProgress);
    }
  }, [effectiveProfile?.guideProgress]);

  useEffect(() => {
    if (effectiveProfile?.completedLessonIds) {
      setLocalCompletedLessonIds(effectiveProfile.completedLessonIds);
    }
  }, [effectiveProfile?.completedLessonIds]);

  const completedLessonSet = useMemo(() => {
    const s = new Set<string>(localCompletedLessonIds);
    (effectiveProfile?.completedLessonIds || []).forEach((id) => s.add(id));
    (linkedStudent?.completedLessonIds || []).forEach((id) => s.add(id));
    return s;
  }, [localCompletedLessonIds, effectiveProfile?.completedLessonIds, linkedStudent?.completedLessonIds]);

  const { recordActivity } = useStudentActivityTracker({
    enabled: !isGuardian && !useLocalDemo,
    student: effectiveProfile || null,
    activeClass: activeClass || null,
    allStudentClasses: classes,
    currentPage: activeTab,
    currentActivity: activeQuiz
      ? `Practising ${activeQuiz.lessonCode || activeQuiz.title}`
      : activeStudioLessonContext
        ? `Studying ${activeStudioLessonContext.lesson.lessonCode || activeStudioLessonContext.lesson.title}`
        : activeStudioLesson
          ? `Studying ${activeStudioLesson.lessonCode || activeStudioLesson.title}`
          : activeLesson
            ? `Viewing ${activeLesson.title}`
            : `Viewing ${activeTab}`,
    liveQuizProgress: null,
  });

  const hasActiveEnrollment = useMemo(
    () => enrollments.some((e) => e.status === 'Active'),
    [enrollments]
  );

  // Handle direct deep-link ?set=<quizId> with strict Level Lock enforcement
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const requestedSetId = params.get('set');
    if (!requestedSetId) {
      setLockedLevelNotice(null);
      handledDeepLinkSetRef.current = null;
      return;
    }
    if (levelLockedQuizzes.length === 0 && quizzes.length === 0) return;
    if (myLevelIds.length === 0) return;

    const assignedMatch = levelLockedQuizzes.find(
      (q) => q.id === requestedSetId || q.practiceCode === requestedSetId
    );
    const foundQuiz =
      assignedMatch || quizzes.find((q) => q.id === requestedSetId || q.practiceCode === requestedSetId);
    if (!foundQuiz) {
      // Infer requested level code from standard ID format like L3-B1-U01-1A-PRAC
      const m = requestedSetId.match(/^L\d-([A-Z0-9+]+)-/i);
      const inferredLevel = m ? m[1] : '';
      if (inferredLevel && !myLevelIds.some((id) => isSameLevel(id, inferredLevel))) {
        setLockedLevelNotice({
          requestedLevel: formatLevelDisplayCode(inferredLevel),
          setTitle: requestedSetId,
        });
      }
      return;
    }

    const allowed =
      Boolean(assignedMatch) || myLevelIds.some((id) => isSameLevel(id, foundQuiz.levelId));
    if (!allowed) {
      setLockedLevelNotice({
        requestedLevel: formatLevelDisplayCode(foundQuiz.levelId),
        setTitle: foundQuiz.title,
      });
      return;
    }

    setLockedLevelNotice(null);
    if (handledDeepLinkSetRef.current !== foundQuiz.id) {
      handledDeepLinkSetRef.current = foundQuiz.id;
      openPracticeQuiz(foundQuiz);
    }
  }, [location.search, quizzes, levelLockedQuizzes, myLevelIds]);

  const todayMmt = getMyanmarTodayIso();

  // ONE shared session normalizer (deduplicates sessions per class+date+time/lessonCode, honors Teacher manual overrides & Empower order, filters strictly by class level)
  const normalizedSessions = useMemo(() => {
    void empowerStructureReady;
    return normalizeClassSessionsForStudent({
      sessions,
      classes,
      publishedStudioLessons,
      attendance,
      lessonItems,
      classLessons: classLessonsDocs,
    });
  }, [
    sessions,
    classes,
    publishedStudioLessons,
    attendance,
    lessonItems,
    classLessonsDocs,
    empowerStructureReady,
  ]);

  // ONE shared context passed to getSessionLesson() across Home, Lessons, Schedule, Practice, and the live banner
  const sessionResolverCtx: SessionLessonResolverContext = useMemo(
    () => ({
      sessions: normalizedSessions,
      classes,
      classLessonsDocs,
      publishedStudioLessons,
      lessonItems,
      quizzes: levelLockedQuizzes,
      quizAliasToCanonicalId,
      targetStudentId,
      completedLessonSet,
      attendance,
      quizAttempts: canonicalQuizAttempts,
      recentlyUpdatedLessonKeys,
      userTimeZone,
      schoolTimeZone,
    }),
    [
      normalizedSessions,
      classes,
      classLessonsDocs,
      publishedStudioLessons,
      lessonItems,
      levelLockedQuizzes,
      quizAliasToCanonicalId,
      targetStudentId,
      completedLessonSet,
      attendance,
      canonicalQuizAttempts,
      recentlyUpdatedLessonKeys,
      userTimeZone,
      schoolTimeZone,
    ]
  );

  // Per-class summary cards for Home "My classes" selector & "Also today/soon" link
  const myClassCards = useMemo(() => {
    const activeClasses = classes.filter((c) => c.status !== 'Archived');
    const list = activeClasses.length > 0 ? activeClasses : classes;
    return list.map((cls) => {
      const clsSessions = [...normalizedSessions]
        .filter(
          (s) =>
            s.classId === cls.id &&
            s.status !== 'Cancelled' &&
            (!s.levelId || isSameLevel(s.levelId, cls.levelId))
        )
        .sort((a, b) =>
          `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
        );
      const focusInfo = getHomeFocusAndUpcomingSessions(cls.id, sessionResolverCtx);
      const completedCount = clsSessions.filter((s) => {
        const res = getSessionLesson(s.classId, s.id, sessionResolverCtx);
        return res?.sessionStatus === 'Completed';
      }).length;
      const totalCount = clsSessions.length;
      const pct = totalCount > 0 ? Math.min(100, Math.round((completedCount / totalCount) * 100)) : 0;
      return {
        cohort: cls,
        focus: focusInfo.todayOrNext,
        completedCount,
        totalCount,
        pct,
      };
    });
  }, [classes, normalizedSessions, sessionResolverCtx]);

  // Initialize selectedClassId: restore saved preference (localStorage / profile), or default to the class with the SOONEST session across all enrolled classes
  useEffect(() => {
    if (classes.length === 0) return;
    if (selectedClassId && classes.some((c) => c.id === selectedClassId)) return;

    let savedId = '';
    if (targetStudentId) {
      try {
        savedId = localStorage.getItem(`hq_student_selected_class_${targetStudentId}`) || '';
      } catch {
        savedId = '';
      }
    }
    if (!savedId) {
      const prof = linkedStudent || effectiveProfile;
      savedId = String(prof?.customFields?.selectedClassId || '');
    }
    if (savedId && classes.some((c) => c.id === savedId)) {
      const matched = classes.find((c) => c.id === savedId)!;
      setSelectedClassId(matched.id);
      if (matched.levelId) setSelectedLevelId(matched.levelId);
      return;
    }

    // Default to the class with the soonest upcoming/today session across all classes
    const cardsWithFocus = myClassCards
      .filter((card) => Boolean(card.focus))
      .sort((a, b) =>
        (a.focus!.localTime.startAtUtc || '').localeCompare(b.focus!.localTime.startAtUtc || '')
      );
    const chosen =
      cardsWithFocus[0]?.cohort ||
      classes.find((c) => c.status !== 'Archived') ||
      classes[0];
    if (chosen) {
      setSelectedClassId(chosen.id);
      if (chosen.levelId) setSelectedLevelId(chosen.levelId);
    }
  }, [
    classes,
    selectedClassId,
    targetStudentId,
    linkedStudent,
    effectiveProfile,
    myClassCards,
  ]);

  // Note: Students do not write completedLessonIds; session completion is strictly controlled by Teacher/Owner.

  const alsoSoonOtherClass = useMemo(() => {
    if (myClassCards.length <= 1) return null;
    const othersWithFocus = myClassCards
      .filter((c) => c.cohort.id !== activeClass?.id && Boolean(c.focus))
      .sort((a, b) =>
        (a.focus!.localTime.startAtUtc || '').localeCompare(b.focus!.localTime.startAtUtc || '')
      );
    return othersWithFocus[0] || null;
  }, [myClassCards, activeClass?.id]);

  // ONE shared resolver for Home focus (Today or auto-advanced Next; Done/ended NEVER appears as Today) & Upcoming
  const homeSessions = useMemo(
    () => getHomeFocusAndUpcomingSessions(activeClass?.id, sessionResolverCtx),
    [activeClass?.id, sessionResolverCtx]
  );

  const focusResolved = homeSessions.todayOrNext;
  const upcomingResolved = homeSessions.upcomingAfterFocus;
  const nextSession = focusResolved?.session || null;

  useEffect(() => {
    setShowMoreUnitPractice(false);
  }, [focusResolved?.session.id]);

  // Enrich Schedule sessions via the exact same getSessionLesson() so Home, Lessons, and Schedule match 100%
  const scheduleSessions = useMemo(() => {
    return normalizedSessions.map((s) => {
      if (s.status === 'Cancelled') return s;
      const resolved = getSessionLesson(s.classId, s.id, sessionResolverCtx);
      if (!resolved) return s;
      return {
        ...s,
        sessionNumber: resolved.sessionNumber,
        unitNumber: resolved.unitNumber,
        lessonCode: resolved.lessonCode || s.lessonCode,
        lessonTitle: resolved.title,
        topic: resolved.displayTitle,
      };
    });
  }, [normalizedSessions, sessionResolverCtx]);

  // Never include impossible future-dated attendance records in student KPIs or tables
  const pastAttendance = useMemo(
    () => attendance.filter((a) => !a.sessionDate || a.sessionDate <= todayMmt),
    [attendance, todayMmt]
  );
  const pastSessionsCount = useMemo(
    () =>
      normalizedSessions.filter(
        (s) =>
          s.status !== 'Cancelled' &&
          s.date <= todayMmt &&
          (!activeClass || s.classId === activeClass.id)
      ).length,
    [normalizedSessions, todayMmt, activeClass]
  );
  const honestAttendanceRate = useMemo(
    () =>
      computeHonestAttendanceRate(
        activeClass ? pastAttendance.filter((a) => a.classId === activeClass.id) : pastAttendance,
        pastSessionsCount
      ),
    [pastAttendance, pastSessionsCount, activeClass]
  );

  const levelUnits = useMemo(() => {
    const byUnitNum = new Map<number, Unit>();
    if (starterBundle) {
      for (const u of starterBundle.units) {
        if (isSameLevel(u.levelId, activeLevelId)) {
          byUnitNum.set(u.unitNumber, u);
        }
      }
    }
    for (const u of units) {
      if (isSameLevel(u.levelId, activeLevelId)) {
        byUnitNum.set(u.unitNumber, u);
      }
    }
    // Also synthesize unit containers for any unitNumber present in lessonItems, sessions, or quizzes for activeLevelId
    for (const li of lessonItems) {
      if (isSameLevel(li.levelId, activeLevelId) && li.unitNumber && !byUnitNum.has(li.unitNumber)) {
        byUnitNum.set(li.unitNumber, {
          id: `unit_${activeLevelId}_${li.unitNumber}`,
          levelId: activeLevelId,
          unitNumber: li.unitNumber,
          title: li.topic || `Unit ${li.unitNumber}`,
          summary: '',
          published: true,
        });
      }
    }
    return Array.from(byUnitNum.values()).sort((a, b) => a.unitNumber - b.unitNumber);
  }, [starterBundle, units, lessonItems, activeLevelId]);

  // Reconciled session list: Home progress ("X of N planned lessons"), Lessons ("N sessions"), Schedule, and Attendance all use this exact same list for activeClass!
  const plannedSessionsForClass = useMemo(() => {
    if (!activeClass) return [];
    return [...normalizedSessions]
      .filter(
        (s) =>
          s.classId === activeClass.id &&
          s.status !== 'Cancelled' &&
          (!s.levelId || isSameLevel(s.levelId, activeClass.levelId))
      )
      .sort((a, b) =>
        `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
      );
  }, [normalizedSessions, activeClass]);

  const progressSummary = useMemo(() => {
    const forLevel = unitProgress.filter((up) => isSameLevel(up.levelId, activeLevelId));
    const avgFromUnits =
      forLevel.length > 0
        ? Math.round(forLevel.reduce((sum, u) => sum + u.bestScorePct, 0) / forLevel.length)
        : 0;
    const attemptsForLevel = canonicalQuizAttempts.filter((a) =>
      isSameLevel(a.levelId, activeLevelId)
    );
    const avgFromAttempts =
      attemptsForLevel.length > 0
        ? Math.round(
            attemptsForLevel.reduce((sum, a) => sum + a.scorePct, 0) /
              attemptsForLevel.length
          )
        : 0;
    const avgBest = avgFromUnits || avgFromAttempts;

    if (plannedSessionsForClass.length > 0) {
      const completedPlannedCount = plannedSessionsForClass.filter((s) => {
        const resolved = getSessionLesson(s.classId, s.id, sessionResolverCtx);
        return resolved?.sessionStatus === 'Completed';
      }).length;
      const totalPlanned = plannedSessionsForClass.length;
      const pct = Math.min(100, Math.round((completedPlannedCount / totalPlanned) * 100));
      return {
        isClassPlanned: true,
        completedCount: completedPlannedCount,
        totalUnits: totalPlanned,
        pct,
        avgBest,
        count: forLevel.length + attemptsForLevel.length,
      };
    }

    const completedCount = forLevel.filter((up) => up.completionPct >= 100).length;
    const totalUnits = Math.max(levelUnits.length, 1);
    const pct = Math.min(100, Math.round((completedCount / totalUnits) * 100));
    return {
      isClassPlanned: false,
      completedCount,
      totalUnits,
      pct,
      avgBest,
      count: forLevel.length,
    };
  }, [
    unitProgress,
    activeLevelId,
    levelUnits.length,
    plannedSessionsForClass,
    canonicalQuizAttempts,
    sessionResolverCtx,
  ]);

  // Handle "Join class" -> automatic Present / Late attendance!
  const handleJoinSession = async (session: ClassSession) => {
    if (isGuardian || !effectiveProfile) return;

    const status = evaluateJoinAttendanceStatus(session.date, session.startTimeMmt);
    if (useLocalDemo) {
      const recId = sanitizeId(`${session.id}_${targetStudentId}`);
      const newRec: AttendanceRecord = {
        id: recId,
        sessionId: session.id,
        classId: session.classId,
        className: session.className,
        studentId: targetStudentId,
        studentName: linkedStudent?.displayName || effectiveProfile.displayName,
        teacherIds: session.teacherIds,
        sessionDate: session.date,
        status,
        source: 'auto-join',
        joinedAt: new Date().toISOString(),
        confirmedByTeacher: false,
        updatedAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        attendance: [...prev.attendance.filter((a) => a.id !== recId), newRec],
      }));
      setJoinBanner(
        `Attendance recorded as "${status}" for ${session.className} (Asia/Yangon). Meeting link ready!`
      );
    } else {
      const existingCheckIn = attendance.find(
        (a) => a.sessionId === session.id && a.studentId === effectiveProfile.uid
      );
      if (existingCheckIn) {
        setJoinBanner(
          `Attendance already recorded as "${existingCheckIn.status}" for ${session.className}.`
        );
      } else {
        try {
          const rec = await recordStudentJoinAttendance(session, effectiveProfile);
          setAttendance((prev) => [...prev.filter((a) => a.id !== rec.id), rec]);
          setJoinBanner(
            `Attendance recorded automatically as "${rec.status}" for ${session.className}.`
          );
        } catch (err) {
          logStudentSaveError(`joinClassAttendance:${session.id}`, err);
          setJoinBanner('Opening class link. Attendance check-in will sync shortly.');
        }
      }
    }

    if (session.meetingUrl) {
      const link = document.createElement('a');
      link.href = session.meetingUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    }
  };

  // Handle Practice Website postMessage progress save (saves a practice attempt & mastery; never modifies unitProgress or session completion as student)
  const handleSavePracticeProgress = async (
    payload: PracticeUnitMessage
  ): Promise<UnitProgress | null> => {
    if (isGuardian || !effectiveProfile) return null;
    const unitNum = Math.max(1, Number(payload.unit) || 1);
    const levelId = activeLesson?.levelId || activeLevelId;
    const cls = classes.find((c) => c.levelId === levelId) || activeClass;
    const docId = sanitizeId(`${targetStudentId}_${levelId}_${unitNum}`);
    const now = new Date().toISOString();
    const existing = (useLocalDemo ? demoData.unitProgress : unitProgress).find(
      (u) => u.id === docId
    );
    const scorePct = Math.max(0, Math.min(100, Number(payload.scorePct) || 0));
    const completionPct = Math.max(0, Math.min(100, Number(payload.completionPct) || 0));
    const saved: UnitProgress = {
      id: docId,
      studentId: targetStudentId,
      studentName: linkedStudent?.displayName || effectiveProfile.displayName,
      levelId,
      classId: cls?.id || '',
      teacherIds: cls?.teacherIds || [],
      unit: unitNum,
      unitTitle: payload.unitTitle || `Unit ${unitNum}`,
      done: Number(payload.done) || 0,
      correct: Number(payload.correct) || 0,
      total: Number(payload.total) || 0,
      completionPct,
      scorePct,
      bestScorePct: existing ? Math.max(existing.bestScorePct, scorePct) : scorePct,
      lessons: payload.lessons || [],
      code: payload.code || '',
      firstCompletedAt: existing?.firstCompletedAt || (completionPct >= 100 ? now : ''),
      sentAt: payload.sentAt || now,
      updatedAt: now,
    };

    if (useLocalDemo) {
      setDemoData((prev) => {
        const nextUnitProgress = [...prev.unitProgress.filter((u) => u.id !== docId), saved];
        const nextMastery = computeStudentMasteryDoc({
          studentId: targetStudentId,
          studentName: linkedStudent?.displayName || effectiveProfile.displayName,
          nickname: linkedStudent?.nickname || '',
          guardianUid: linkedStudent?.guardianUid || '',
          levelId,
          classId: cls?.id || '',
          teacherIds: cls?.teacherIds || [],
          attempts: prev.quizAttempts.filter((a) => a.studentId === targetStudentId),
          unitProgress: nextUnitProgress.filter((up) => up.studentId === targetStudentId),
          submissions: prev.submissions.filter((s) => s.studentId === targetStudentId),
          quizzes: prev.quizzes,
        });
        return {
          ...prev,
          unitProgress: nextUnitProgress,
          studentMastery: [
            ...(prev.studentMastery || []).filter((m) => m.studentId !== targetStudentId),
            nextMastery,
          ],
        };
      });
      return saved;
    }

    const totalQs = Math.max(1, Number(payload.total) || 10);
    const correctQs = Math.max(0, Math.min(totalQs, Number(payload.correct) || 0));
    const attemptQuizId = sanitizeId(`web_practice_${levelId}_u${unitNum}`);
    const webAttemptId = sanitizeId(
      `qa_wp_${effectiveProfile.uid.slice(0, 12)}_${levelId}_u${unitNum}_${payload.sentAt || payload.code || Date.now()}`
    ).slice(0, 120);
    const webPayload = {
      attemptId: webAttemptId,
      attempt: {
        quizId: attemptQuizId,
        quizTitle: payload.unitTitle || `${levelId} Unit ${unitNum} Practice`,
        studentId: effectiveProfile.uid,
        studentName: effectiveProfile.displayName,
        guardianUid: effectiveProfile.guardianUid || '',
        classId: cls?.id || 'general',
        levelId,
        unitNumber: unitNum,
        skill: 'Grammar' as const,
        mode: 'practice' as const,
        teacherIds: cls?.teacherIds || [],
        answers: [],
        score: correctQs,
        maxScore: totalQs,
        scorePct,
        teacherReviewNeeded: false,
        status: 'Graded' as const,
        timeTakenSeconds: 60,
      },
      className: cls?.name || `Level ${levelId}`,
      countsTowardGrade: false,
    };

    let savedWebAttempt: QuizAttempt | null = null;
    if (isQuotaPaused()) {
      const queued = enqueueStudentWork(effectiveProfile.uid, {
        kind: 'quiz_attempt',
        id: webAttemptId,
        createdAt: new Date().toISOString(),
        payload: webPayload,
      });
      setPendingWorkCount(queued.length);
      setQuotaSavedNotice(true);
      savedWebAttempt = {
        ...webPayload.attempt,
        id: webAttemptId,
        submittedAt: new Date().toISOString(),
      };
      setQuizAttempts((prev) => [
        savedWebAttempt!,
        ...prev.filter((a) => a.id !== savedWebAttempt!.id),
      ]);
    } else {
      try {
        const res = await submitQuizAttempt(webPayload);
        savedWebAttempt = res.attempt;
        setQuizAttempts((prev) => [res.attempt, ...prev.filter((a) => a.id !== res.attempt.id)]);
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
        } else {
          logStudentSaveError(`handleSavePracticeProgress:${webAttemptId}`, err);
        }
        // Keep unsent web practice attempt on device for later sync with the same attemptId
        const queued = enqueueStudentWork(effectiveProfile.uid, {
          kind: 'quiz_attempt',
          id: webAttemptId,
          createdAt: new Date().toISOString(),
          payload: webPayload,
        });
        setPendingWorkCount(queued.length);
        setQuotaSavedNotice(true);
        savedWebAttempt = {
          ...webPayload.attempt,
          id: webAttemptId,
          submittedAt: new Date().toISOString(),
        };
        setQuizAttempts((prev) => [
          savedWebAttempt!,
          ...prev.filter((a) => a.id !== savedWebAttempt!.id),
        ]);
      }
    }

    const nextMastery = computeStudentMasteryDoc({
      studentId: effectiveProfile.uid,
      studentName: effectiveProfile.displayName,
      nickname: effectiveProfile.nickname || '',
      guardianUid: effectiveProfile.guardianUid || '',
      levelId,
      classId: cls?.id || '',
      teacherIds: cls?.teacherIds || [],
      attempts: savedWebAttempt
        ? [savedWebAttempt, ...quizAttempts.filter((a) => a.id !== savedWebAttempt!.id)]
        : quizAttempts,
      unitProgress,
      submissions,
      quizzes,
    });
    if (isQuotaPaused()) {
      const queued = enqueueStudentWork(effectiveProfile.uid, {
        kind: 'mastery',
        id: nextMastery.studentId,
        createdAt: new Date().toISOString(),
        payload: nextMastery,
      });
      setPendingWorkCount(queued.length);
      setStudentMasteryDoc(nextMastery);
    } else {
      saveStudentMastery(nextMastery).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
          const queued = enqueueStudentWork(effectiveProfile.uid, {
            kind: 'mastery',
            id: nextMastery.studentId,
            createdAt: new Date().toISOString(),
            payload: nextMastery,
          });
          setPendingWorkCount(queued.length);
          setQuotaSavedNotice(true);
        }
      });
    }
    return saved;
  };

  const handleJoinWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuardian || !effectiveProfile || !joinCodeInput.trim()) return;
    setJoiningCode(true);
    setJoinStatusMsg(null);
    try {
      if (useLocalDemo) {
        const clean = joinCodeInput.trim().toUpperCase();
        const found = demoData.classes.find((c) => c.joinCode === clean && c.joinCodeActive);
        if (!found) {
          throw new Error('Invalid or expired join code. Try A2-TEN-7K3Q or B2-EVE-4M9P.');
        }
        const isFull = found.enrolledCount >= found.capacity;
        const status = isFull ? 'Waitlisted' : 'Active';
        const newEnr: Enrollment = {
          id: `enr_demo_${Date.now()}`,
          studentId: targetStudentId,
          studentName: linkedStudent?.displayName || effectiveProfile.displayName,
          studentEmail: effectiveProfile.email,
          classId: found.id,
          className: found.name,
          levelId: found.levelId,
          teacherIds: found.teacherIds,
          startDate: new Date().toISOString().slice(0, 10),
          pricePlan:
            found.priceBillingMode === 'monthly'
              ? 'Monthly Plan'
              : found.type === '1-on-1'
                ? '1-on-1 Private Course'
                : 'Standard Course Plan',
          status,
          joinCodeUsed: clean,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setDemoData((prev) => ({
          ...prev,
          enrollments: [...prev.enrollments, newEnr],
          classes: isFull
            ? prev.classes
            : prev.classes.map((c) =>
                c.id === found.id && !c.studentIds.includes(targetStudentId)
                  ? {
                      ...c,
                      studentIds: [...c.studentIds, targetStudentId],
                      enrolledCount: c.enrolledCount + 1,
                    }
                  : c
              ),
        }));
        setJoinStatusMsg({
          type: 'ok',
          text:
            status === 'Waitlisted'
              ? `${found.name} is currently full — you were placed on the waitlist!`
              : `Successfully joined ${found.name}!`,
        });
      } else {
        const res = await redeemJoinCode(joinCodeInput, effectiveProfile);
        if (res.classId) {
          selectStudentClass(res.classId);
        }
        const welcomeText = res.alreadyEnrolled
          ? `You are already in this class (${res.className} · Level ${res.levelId}).`
          : res.status === 'Waitlisted'
            ? `${res.className} is full — you've been added to the waitlist.`
            : `Welcome to ${res.className} (Level ${res.levelId})! Successfully joined.`;
        setJoinStatusMsg({
          type: 'ok',
          text: welcomeText,
        });
        setJoinBanner(welcomeText);
        selectStudentTab('overview');
      }
      setJoinCodeInput('');
    } catch (err) {
      setJoinStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to redeem join code.',
      });
    } finally {
      setJoiningCode(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuardian || !effectiveProfile) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.uid === targetStudentId
            ? {
                ...u,
                displayName: editName,
                phoneTelegram: editPhone,
                city: editCity,
                country: editLocation.country,
                countryName: editLocation.countryName,
                timeZone: editLocation.timeZone,
                timeZoneConfirmed: true,
                ageGroup: editAgeGroup,
              }
            : u
        ),
      }));
      await updateMyTimeZone({
        country: editLocation.country,
        countryName: editLocation.countryName,
        timeZone: editLocation.timeZone,
        city: editCity,
      });
      setProfileSavedMsg('Profile & local time zone updated in demo workspace.');
    } else {
      await updateOwnProfile(effectiveProfile.uid, {
        displayName: editName,
        phoneTelegram: editPhone,
        city: editCity,
        ageGroup: editAgeGroup,
      });
      await updateMyTimeZone({
        country: editLocation.country,
        countryName: editLocation.countryName,
        timeZone: editLocation.timeZone,
        city: editCity,
      });
      setProfileSavedMsg('Profile & local time zone saved.');
    }
    setTimeout(() => setProfileSavedMsg(null), 2500);
  };

  const handleDeletionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuardian || !effectiveProfile) return;
    if (!useLocalDemo) {
      await submitDataDeletionRequest(effectiveProfile, deleteReason);
    }
    setDeleteRequested(true);
    setDeleteReason('');
  };

  // Part 7: Optional privacy-safe nickname updater
  const handleSaveNickname = async (nickname: string) => {
    if (isGuardian || !effectiveProfile) return;
    const clean = nickname.trim().slice(0, 32);
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.uid === targetStudentId ? { ...u, nickname: clean } : u)),
        studentMastery: (prev.studentMastery || []).map((m) =>
          m.studentId === targetStudentId ? { ...m, nickname: clean } : m
        ),
      }));
      return;
    }
    await updateUserNickname(effectiveProfile.uid, clean);
    if (studentMasteryDoc) {
      await saveStudentMastery({ ...studentMasteryDoc, nickname: clean }).catch(() => undefined);
    }
  };

  // Phase 2, Part 5B & Part 7: Quiz attempt handler (auto-marks + practice gradebook default + auto studentMastery sync)
  const handleQuizAttemptSubmit = async (quiz: Quiz, result: QuizRunnerSubmitPayload) => {
    if (isGuardian || !effectiveProfile) return;
    const cls = classes.find((c) => c.id === quiz.classId || c.levelId === quiz.levelId) || activeClass;
    const now = new Date().toISOString();
    const { openResponses = [], attemptId: clientAttemptId, ...attemptCore } = result;
    // Part 7 rule: Practice defaults to countsTowardGrade: false; Timed Tests always count.
    const countsTowardGrade = quiz.mode === 'test' || Boolean(quiz.countsTowardGrade);
    const priorForQuiz = quizAttempts.filter((a) => a.quizId === quiz.id).length;

    if (useLocalDemo) {
      const attemptId = clientAttemptId || `qa_demo_${Date.now()}`;
      const newAttempt: QuizAttempt = {
        id: attemptId,
        quizId: quiz.id,
        quizTitle: quiz.title,
        studentId: targetStudentId,
        studentName: linkedStudent?.displayName || effectiveProfile.displayName,
        guardianUid: linkedStudent?.guardianUid || '',
        classId: cls?.id || 'general',
        levelId: quiz.levelId,
        unitNumber: quiz.unitNumber,
        lessonCode: quiz.lessonCode,
        skill: quiz.skill,
        attemptNo: priorForQuiz + 1,
        mode: quiz.mode || 'practice',
        teacherIds: cls?.teacherIds || quiz.teacherIds || [],
        ...attemptCore,
        submittedAt: now,
      };
      const newGrades: Grade[] = countsTowardGrade
        ? [
            {
              id: `grd_${attemptId}`,
              studentId: targetStudentId,
              studentName: linkedStudent?.displayName || effectiveProfile.displayName,
              guardianUid: linkedStudent?.guardianUid || '',
              classId: cls?.id || 'general',
              className: cls?.name || `Level ${quiz.levelId}`,
              levelId: quiz.levelId,
              teacherIds: cls?.teacherIds || quiz.teacherIds || [],
              category: quiz.mode === 'test' ? 'progress_test' : 'continuous',
              assessmentType: quiz.mode === 'test' ? 'Progress Test' : 'Auto Quiz',
              title: quiz.title,
              score: result.score,
              maxScore: result.maxScore,
              scorePct: result.scorePct,
              recordedBy: targetStudentId,
              recordedAt: now,
              updatedAt: now,
            },
          ]
        : [];
      const newSubs: Submission[] = openResponses.map((openItem, idx) => ({
        id: openItem.submissionId || `sub_demo_${Date.now()}_${idx}`,
        studentId: targetStudentId,
        studentName: linkedStudent?.displayName || effectiveProfile.displayName,
        guardianUid: linkedStudent?.guardianUid || '',
        classId: cls?.id || 'general',
        className: cls?.name || `Level ${quiz.levelId}`,
        levelId: quiz.levelId,
        teacherIds: cls?.teacherIds || quiz.teacherIds || [],
        assessmentType:
          openItem.questionType === 'speaking'
            ? 'Speaking'
            : openItem.questionType === 'writing'
              ? 'Writing'
              : 'Short Answer',
        title: `${quiz.title} — ${openItem.prompt.slice(0, 70)}`,
        contentText: openItem.responseText,
        linkUrl: openItem.linkUrl || '',
        wordCount: openItem.wordCount,
        status: 'Submitted',
        rubricType: openItem.questionType === 'speaking' ? 'speaking' : 'writing',
        maxScore: openItem.maxPoints || 20,
        quizId: quiz.id,
        questionId: openItem.questionId,
        unitNumber: quiz.unitNumber,
        lessonCode: quiz.lessonCode,
        ...(typeof openItem.isOptional === 'boolean' ? { isOptional: openItem.isOptional } : {}),
        submittedAt: now,
      }));
      const newSubIds = new Set(newSubs.map((s) => s.id));
      const newGradeIds = new Set(newGrades.map((g) => g.id));
      setDemoData((prev) => {
        const nextAttempts = [
          newAttempt,
          ...prev.quizAttempts.filter((a) => a.id !== newAttempt.id),
        ];
        const nextSubmissions = [
          ...newSubs,
          ...prev.submissions.filter((s) => !newSubIds.has(s.id)),
        ];
        const nextMastery = computeStudentMasteryDoc({
          studentId: targetStudentId,
          studentName: linkedStudent?.displayName || effectiveProfile.displayName,
          nickname: linkedStudent?.nickname || '',
          guardianUid: linkedStudent?.guardianUid || '',
          levelId: quiz.levelId || activeLevelId,
          classId: cls?.id || 'general',
          teacherIds: cls?.teacherIds || quiz.teacherIds || [],
          attempts: nextAttempts.filter((a) => a.studentId === targetStudentId),
          unitProgress: prev.unitProgress.filter((up) => up.studentId === targetStudentId),
          submissions: nextSubmissions.filter((s) => s.studentId === targetStudentId),
          quizzes: prev.quizzes,
        });
        return {
          ...prev,
          quizAttempts: nextAttempts,
          grades: [...newGrades, ...prev.grades.filter((g) => !newGradeIds.has(g.id))],
          submissions: nextSubmissions,
          studentMastery: [
            ...(prev.studentMastery || []).filter((m) => m.studentId !== targetStudentId),
            nextMastery,
          ],
        };
      });
      return;
    }

    const attemptPayload = {
      attemptId: clientAttemptId,
      attempt: {
        quizId: quiz.id,
        quizTitle: quiz.title,
        studentId: effectiveProfile.uid,
        studentName: effectiveProfile.displayName,
        guardianUid: effectiveProfile.guardianUid || '',
        classId: cls?.id || 'general',
        levelId: quiz.levelId,
        unitNumber: quiz.unitNumber,
        lessonCode: quiz.lessonCode,
        skill: quiz.skill,
        attemptNo: priorForQuiz + 1,
        mode: quiz.mode || 'practice',
        teacherIds: cls?.teacherIds || quiz.teacherIds || [],
        ...attemptCore,
      },
      className: cls?.name || `Level ${quiz.levelId}`,
      countsTowardGrade,
    };

    const nowIso = new Date().toISOString();
    let savedAttempt: QuizAttempt;
    let savedLocallyForQuota = isQuotaPaused();
    let nonQuotaSaveError: unknown = null;

    if (savedLocallyForQuota) {
      const queued = enqueueStudentWork(effectiveProfile.uid, {
        kind: 'quiz_attempt',
        id: clientAttemptId,
        createdAt: nowIso,
        payload: attemptPayload,
      });
      setPendingWorkCount(queued.length);
      setQuotaSavedNotice(true);
      savedAttempt = { ...attemptPayload.attempt, id: clientAttemptId, submittedAt: nowIso };
    } else {
      try {
        const res = await submitQuizAttempt(attemptPayload);
        savedAttempt = res.attempt;
      } catch (err) {
        // For ANY save error, keep the attempt on the device with the exact same attemptId for later retry
        const queued = enqueueStudentWork(effectiveProfile.uid, {
          kind: 'quiz_attempt',
          id: clientAttemptId,
          createdAt: nowIso,
          payload: attemptPayload,
        });
        setPendingWorkCount(queued.length);
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
          savedLocallyForQuota = true;
          setQuotaSavedNotice(true);
          savedAttempt = { ...attemptPayload.attempt, id: clientAttemptId, submittedAt: nowIso };
        } else {
          logStudentSaveError(`submitQuizAttempt:${clientAttemptId}`, err);
          // Also queue any open speaking/writing responses with their deterministic submissionIds so nothing is lost
          for (const openItem of openResponses) {
            const pendingSub = {
              id: openItem.submissionId,
              studentId: effectiveProfile.uid,
              studentName: effectiveProfile.displayName,
              guardianUid: effectiveProfile.guardianUid || '',
              classId: cls?.id || 'general',
              className: cls?.name || `Level ${quiz.levelId}`,
              levelId: quiz.levelId,
              teacherIds: cls?.teacherIds || quiz.teacherIds || [],
              assessmentType: (openItem.questionType === 'speaking'
                ? 'Speaking'
                : openItem.questionType === 'writing'
                  ? 'Writing'
                  : 'Short Answer') as SubmissionAssessmentType,
              title: `${quiz.title} — ${openItem.prompt.slice(0, 70)}`,
              contentText: openItem.responseText,
              linkUrl: openItem.linkUrl || '',
              wordCount: openItem.wordCount,
              rubricType: (openItem.questionType === 'speaking' ? 'speaking' : 'writing') as 'speaking' | 'writing',
              maxScore: openItem.maxPoints || 20,
              quizId: quiz.id,
              questionId: openItem.questionId,
              unitNumber: quiz.unitNumber,
              lessonCode: quiz.lessonCode,
              ...(typeof openItem.isOptional === 'boolean' ? { isOptional: openItem.isOptional } : {}),
            };
            const q2 = enqueueStudentWork(effectiveProfile.uid, {
              kind: 'submission',
              id: pendingSub.id,
              createdAt: nowIso,
              payload: pendingSub,
            });
            setPendingWorkCount(q2.length);
          }
          throw err;
        }
      }
    }
    setQuizAttempts((prev) => [savedAttempt, ...prev.filter((a) => a.id !== savedAttempt.id)]);

    const createdSubs: Submission[] = [];
    for (const openItem of openResponses) {
      const subPayload = {
        id: openItem.submissionId,
        studentId: effectiveProfile.uid,
        studentName: effectiveProfile.displayName,
        guardianUid: effectiveProfile.guardianUid || '',
        classId: cls?.id || 'general',
        className: cls?.name || `Level ${quiz.levelId}`,
        levelId: quiz.levelId,
        teacherIds: cls?.teacherIds || quiz.teacherIds || [],
        assessmentType: (openItem.questionType === 'speaking'
          ? 'Speaking'
          : openItem.questionType === 'writing'
            ? 'Writing'
            : 'Short Answer') as SubmissionAssessmentType,
        title: `${quiz.title} — ${openItem.prompt.slice(0, 70)}`,
        contentText: openItem.responseText,
        linkUrl: openItem.linkUrl || '',
        wordCount: openItem.wordCount,
        rubricType: (openItem.questionType === 'speaking' ? 'speaking' : 'writing') as 'speaking' | 'writing',
        maxScore: openItem.maxPoints || 20,
        quizId: quiz.id,
        questionId: openItem.questionId,
        unitNumber: quiz.unitNumber,
        lessonCode: quiz.lessonCode,
        ...(typeof openItem.isOptional === 'boolean' ? { isOptional: openItem.isOptional } : {}),
      };

      if (savedLocallyForQuota || isQuotaPaused()) {
        const queued = enqueueStudentWork(effectiveProfile.uid, {
          kind: 'submission',
          id: subPayload.id,
          createdAt: nowIso,
          payload: subPayload,
        });
        setPendingWorkCount(queued.length);
        setQuotaSavedNotice(true);
        createdSubs.push({ ...subPayload, status: 'Submitted', submittedAt: nowIso });
      } else {
        try {
          const sub = await createSubmission(subPayload);
          createdSubs.push(sub);
        } catch (err) {
          // For ANY save error, preserve the writing/speaking submission on device with the same submissionId
          const queued = enqueueStudentWork(effectiveProfile.uid, {
            kind: 'submission',
            id: subPayload.id,
            createdAt: nowIso,
            payload: subPayload,
          });
          setPendingWorkCount(queued.length);
          if (isFirestoreQuotaError(err)) {
            markQuotaExceeded();
            savedLocallyForQuota = true;
            setQuotaSavedNotice(true);
            createdSubs.push({ ...subPayload, status: 'Submitted', submittedAt: nowIso });
          } else {
            logStudentSaveError(`createSubmission:${subPayload.id}`, err);
            nonQuotaSaveError = err;
          }
        }
      }
    }
    if (createdSubs.length > 0) {
      setSubmissions((prev) => [
        ...createdSubs,
        ...prev.filter((s) => !createdSubs.some((cs) => cs.id === s.id)),
      ]);
    }

    // Automatically update studentMastery/{studentId} — secondary write must NEVER block or fail practice submit
    const nextMastery = computeStudentMasteryDoc({
      studentId: effectiveProfile.uid,
      studentName: effectiveProfile.displayName,
      nickname: effectiveProfile.nickname || '',
      guardianUid: effectiveProfile.guardianUid || '',
      levelId: quiz.levelId || activeLevelId,
      classId: cls?.id || 'general',
      teacherIds: cls?.teacherIds || quiz.teacherIds || [],
      attempts: [savedAttempt, ...quizAttempts.filter((a) => a.id !== savedAttempt.id)],
      unitProgress,
      submissions: [
        ...createdSubs,
        ...submissions.filter((s) => !createdSubs.some((cs) => cs.id === s.id)),
      ],
      quizzes,
    });
    setStudentMasteryDoc(nextMastery);
    if (savedLocallyForQuota || isQuotaPaused()) {
      const queued = enqueueStudentWork(effectiveProfile.uid, {
        kind: 'mastery',
        id: nextMastery.studentId,
        createdAt: nowIso,
        payload: nextMastery,
      });
      setPendingWorkCount(queued.length);
      setQuotaSavedNotice(true);
    } else {
      saveStudentMastery(nextMastery).catch((err) => {
        if (isFirestoreQuotaError(err)) {
          markQuotaExceeded();
          const queued = enqueueStudentWork(effectiveProfile.uid, {
            kind: 'mastery',
            id: nextMastery.studentId,
            createdAt: nowIso,
            payload: nextMastery,
          });
          setPendingWorkCount(queued.length);
          setQuotaSavedNotice(true);
        } else {
          logStudentSaveError(`saveStudentMastery:${nextMastery.studentId}`, err);
        }
      });
    }

    // If an open writing/speaking submission failed after the quiz attempt saved, surface clean retry notice
    if (nonQuotaSaveError) {
      throw nonQuotaSaveError;
    }
  };

  // Phase 2: Homework / Writing / Speaking submission handler
  const handleCreateSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingWorkRef.current || submittingWork) return;
    if (isGuardian || !effectiveProfile || !subTitle.trim()) return;
    if (!subText.trim() && !subLink.trim()) {
      setWorkStatusMsg('Please write your response or paste a Google Doc / voice note link.');
      return;
    }
    const targetCls = classes.find((c) => c.id === subClassId) || activeClass;
    if (!targetCls) {
      setWorkStatusMsg('Join a class first before submitting homework.');
      return;
    }

    submittingWorkRef.current = true;
    setSubmittingWork(true);
    setWorkStatusMsg(null);
    const wc = countWords(subText);
    const rubricType = subType === 'Speaking' ? 'speaking' : 'writing';
    const maxScore = subType === 'Speaking' || subType === 'Writing' ? 20 : 10;
    const draftSubmissionId = standaloneSubIdRef.current;

    try {
      if (useLocalDemo) {
        const newSub: Submission = {
          id: draftSubmissionId,
          studentId: targetStudentId,
          studentName: linkedStudent?.displayName || effectiveProfile.displayName,
          guardianUid: linkedStudent?.guardianUid || '',
          classId: targetCls.id,
          className: targetCls.name,
          levelId: targetCls.levelId,
          teacherIds: targetCls.teacherIds,
          assessmentType: subType,
          title: subTitle.trim(),
          contentText: subText.trim(),
          wordCount: wc,
          linkUrl: subLink.trim(),
          status: 'Submitted',
          rubricType,
          maxScore,
          submittedAt: new Date().toISOString(),
        };
        setDemoData((prev) => ({
          ...prev,
          submissions: [newSub, ...prev.submissions.filter((s) => s.id !== newSub.id)],
        }));
      } else {
        const subPayload = {
          id: draftSubmissionId,
          studentId: effectiveProfile.uid,
          studentName: effectiveProfile.displayName,
          guardianUid: effectiveProfile.guardianUid || '',
          classId: targetCls.id,
          className: targetCls.name,
          levelId: targetCls.levelId,
          teacherIds: targetCls.teacherIds,
          assessmentType: subType,
          title: subTitle.trim(),
          contentText: subText.trim(),
          wordCount: wc,
          linkUrl: subLink.trim(),
          rubricType: rubricType as 'speaking' | 'writing',
          maxScore,
        };
        if (isQuotaPaused()) {
          const nowIso = new Date().toISOString();
          const queued = enqueueStudentWork(effectiveProfile.uid, {
            kind: 'submission',
            id: draftSubmissionId,
            createdAt: nowIso,
            payload: subPayload,
          });
          setPendingWorkCount(queued.length);
          setQuotaSavedNotice(true);
          setSubmissions((prev) => [
            { ...subPayload, status: 'Submitted', submittedAt: nowIso },
            ...prev.filter((s) => s.id !== draftSubmissionId),
          ]);
          standaloneSubIdRef.current = `sub_work_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          setSubTitle('');
          setSubText('');
          setSubLink('');
          setWorkStatusMsg(QUOTA_SAVED_ON_DEVICE_MSG);
          return;
        }
        const savedSub = await createSubmission(subPayload);
        setSubmissions((prev) => [savedSub, ...prev.filter((s) => s.id !== savedSub.id)]);
      }
      standaloneSubIdRef.current = `sub_work_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setSubTitle('');
      setSubText('');
      setSubLink('');
      setWorkStatusMsg('Submitted to your teacher’s marking queue! You will see approved feedback once marked.');
    } catch (err) {
      const nowIso = new Date().toISOString();
      const fallbackPayload = {
        id: draftSubmissionId,
        studentId: effectiveProfile.uid,
        studentName: effectiveProfile.displayName,
        guardianUid: effectiveProfile.guardianUid || '',
        classId: targetCls.id,
        className: targetCls.name,
        levelId: targetCls.levelId,
        teacherIds: targetCls.teacherIds,
        assessmentType: subType,
        title: subTitle.trim(),
        contentText: subText.trim(),
        wordCount: wc,
        linkUrl: subLink.trim(),
        rubricType: rubricType as 'speaking' | 'writing',
        maxScore,
      };
      // For ANY save error, preserve student's submission on device with the same draftSubmissionId
      const queued = enqueueStudentWork(effectiveProfile.uid, {
        kind: 'submission',
        id: draftSubmissionId,
        createdAt: nowIso,
        payload: fallbackPayload,
      });
      setPendingWorkCount(queued.length);
      if (isFirestoreQuotaError(err)) {
        markQuotaExceeded();
        setQuotaSavedNotice(true);
        setSubmissions((prev) => [
          { ...fallbackPayload, status: 'Submitted', submittedAt: nowIso },
          ...prev.filter((s) => s.id !== draftSubmissionId),
        ]);
        standaloneSubIdRef.current = `sub_work_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        setSubTitle('');
        setSubText('');
        setSubLink('');
        setWorkStatusMsg(QUOTA_SAVED_ON_DEVICE_MSG);
        return;
      }
      logStudentSaveError(`handleCreateSubmission:${draftSubmissionId}`, err);
      // Preserve student's inputs and draftSubmissionId so retrying sends the same record
      setWorkStatusMsg(STUDENT_SAVE_ERROR_MSG);
    } finally {
      submittingWorkRef.current = false;
      setSubmittingWork(false);
    }
  };

  const activeRubricConfig = useMemo(() => {
    return rubrics.find((r) => r.levelId === activeLevelId) || getDefaultRubricForLevel(activeLevelId);
  }, [rubrics, activeLevelId]);

  const gradeSummary = useMemo(() => {
    const levelGrades = grades.filter((g) => g.levelId === activeLevelId);
    const levelProg = unitProgress.filter((u) => u.levelId === activeLevelId);
    const levelAtt = activeClass
      ? pastAttendance.filter((a) => a.classId === activeClass.id)
      : pastAttendance;
    return calculateStudentGradeSummary({
      grades: levelGrades,
      unitProgress: levelProg,
      attendance: levelAtt,
      rubricConfig: activeRubricConfig,
    });
  }, [grades, unitProgress, pastAttendance, activeLevelId, activeClass, activeRubricConfig]);

  const availableQuizzes = useMemo(
    () =>
      quizzes.filter(
        (q) =>
          myLevelIds.length === 0 ||
          myLevelIds.includes(q.levelId) ||
          (q.classId && classes.some((c) => c.id === q.classId))
      ),
    [quizzes, myLevelIds, classes]
  );

  const activeReportCard = useMemo(
    () => reportCards.find((r) => r.levelId === activeLevelId) || reportCards[0] || null,
    [reportCards, activeLevelId]
  );

  const activeCertificate = useMemo(
    () =>
      certificates.find((c) => c.levelId === activeLevelId && !c.revoked) ||
      certificates.find((c) => !c.revoked) ||
      null,
    [certificates, activeLevelId]
  );

  // Phase 3: Soft Lock & Invoice Reminders
  const softLock = useMemo(
    () => evaluateStudentSoftLock(invoices, financeSettings),
    [invoices, financeSettings]
  );

  const unpaidInvoicesCount = useMemo(
    () =>
      invoices.filter((inv) =>
        ['Unpaid', 'Overdue', 'Partially paid'].includes(getEffectiveInvoiceStatus(inv))
      ).length,
    [invoices]
  );

  const dueSoonInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        const rem = getInvoiceReminderType(inv);
        return rem === 'due_soon' || rem === 'due_today';
      }),
    [invoices]
  );

  const softLockOverdueMmk = useMemo(
    () =>
      softLock.overdueInvoices.reduce(
        (sum, inv) => sum + Math.max(0, inv.totalMmk - inv.paidAmountMmk),
        0
      ),
    [softLock.overdueInvoices]
  );

  const activeCreditMmk = useMemo(
    () =>
      credits
        .filter((c) => c.status === 'Active')
        .reduce((sum, c) => sum + (c.remainingMmk || 0), 0),
    [credits]
  );

  const outstandingBalanceMmk = useMemo(
    () =>
      invoices
        .filter((inv) => !['Paid', 'Refunded', 'Cancelled'].includes(inv.status))
        .reduce((sum, inv) => sum + Math.max(0, inv.totalMmk - inv.paidAmountMmk), 0),
    [invoices]
  );

  const totalPaidMmk = useMemo(
    () => invoices.reduce((sum, inv) => sum + (inv.paidAmountMmk || 0), 0),
    [invoices]
  );

  const handleSubmitPaymentProof = async (
    invoice: Invoice,
    payload: {
      method: string;
      amountMmk: number;
      transactionId: string;
      paymentDate: string;
      proofUrl: string;
      note: string;
    }
  ) => {
    if (isGuardian) return;
    if (useLocalDemo) {
      const payId = `pay_demo_${Date.now()}`;
      const now = new Date().toISOString();
      const newProof: PaymentProof = {
        id: payId,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        enrollmentId: invoice.enrollmentId || '',
        studentId: invoice.studentId,
        studentName: invoice.studentName,
        guardianUid: invoice.guardianUid || '',
        className: invoice.className || '',
        levelId: invoice.levelId || '',
        method: payload.method,
        amountMmk: payload.amountMmk,
        transactionId: payload.transactionId,
        paymentDate: payload.paymentDate,
        proofUrl: payload.proofUrl,
        note: payload.note,
        status: 'Pending',
        createdAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        payments: [newProof, ...prev.payments],
        invoices: prev.invoices.map((inv) =>
          inv.id === invoice.id
            ? { ...inv, status: 'Proof submitted', latestPaymentId: payId, updatedAt: now }
            : inv
        ),
      }));
    } else {
      await submitPaymentProof({
        invoice,
        ...payload,
      });
    }
    setPayingInvoice(null);
    setPaymentBanner(
      `Payment proof submitted for ${invoice.invoiceNumber} (${formatMmk(payload.amountMmk)} via ${payload.method}). Admin will verify and issue your official receipt shortly.`
    );
  };

  const displayName = linkedStudent?.displayName || effectiveProfile?.displayName || 'Student';
  const ringCircumference = 2 * Math.PI * 42;
  const ringOffset = ringCircumference * (1 - progressSummary.pct / 100);

  // Phase 5A: Strictly student-scoped global search (own classes, lessons, quizzes, invoices ONLY)
  const studentSearchItems = useMemo<GlobalSearchItem[]>(() => {
    const items: GlobalSearchItem[] = [];
    for (const c of classes) {
      items.push({
        id: `s_cls_${c.id}`,
        category: 'Class',
        title: c.name,
        subtitle: `${c.levelId} · ${safeList(c.scheduleDays).join(', ')} ${c.scheduleTimeMmt || ''} MMT`.trim(),
        badge: c.status,
        onSelect: () => setActiveTab('overview'),
      });
    }
    for (const li of lessonItems) {
      items.push({
        id: `s_li_${li.id}`,
        category: 'Lesson',
        title: li.title,
        subtitle: `${li.levelId} Unit ${li.unitNumber} · ${li.type}`,
        badge: li.topic || li.levelId,
        onSelect: () => {
          setActiveTab('lessons');
          setActiveLesson(li);
        },
      });
    }
    for (const hw of homeworkList) {
      if (hw.status !== 'published') continue;
      items.push({
        id: `s_hw_${hw.id}`,
        category: 'Lesson',
        title: hw.title,
        subtitle: `${hw.className}${hw.lessonCode ? ` · ${hw.lessonCode}` : ''}`,
        badge: t('nav.homework', 'Homework'),
        onSelect: () => selectStudentTab('work'),
      });
    }
    for (const qz of quizzes) {
      items.push({
        id: `s_qz_${qz.id}`,
        category: 'Quiz',
        title: qz.title,
        subtitle: `${qz.levelId} · ${qz.questions.length} questions`,
        badge: 'Quiz',
        onSelect: () => selectStudentTab('practice'),
      });
    }
    for (const inv of invoices) {
      items.push({
        id: `s_inv_${inv.id}`,
        category: 'Invoice',
        title: inv.invoiceNumber,
        subtitle: `${formatMmk(inv.totalMmk)} · Due ${inv.dueDate}`,
        badge: inv.status,
        onSelect: () => setActiveTab('invoices'),
      });
    }
    return items;
  }, [classes, lessonItems, homeworkList, quizzes, invoices]);

  const openMobileDrawerRef = useRef<(() => void) | null>(null);

  const guideBadgeInfo = useMemo(
    () =>
      computeGuideBadgeText(
        isGuardian ? 'guardian' : 'student',
        localGuideProgress || effectiveProfile?.guideProgress
      ),
    [isGuardian, localGuideProgress, effectiveProfile?.guideProgress]
  );

  const examPortalMode = generalSettingsLoaded
    ? generalSettings?.examPortalMode || 'off'
    : 'off';
  const canStudentAccessExams =
    !isGuardian &&
    Boolean(targetStudentId) &&
    (examPortalMode === 'on' ||
      (examPortalMode === 'test_students' &&
        Array.isArray(generalSettings?.examPortalTestStudentIds) &&
        generalSettings.examPortalTestStudentIds.includes(targetStudentId)));

  useEffect(() => {
    if (activeTab === 'exams' && !canStudentAccessExams) {
      setActiveTab('overview');
    }
  }, [activeTab, canStudentAccessExams]);

  const studentSidebarGroups: SidebarNavGroup[] = [
    {
      title: t('nav.myClasses'),
      items: [
        {
          id: 'guide',
          label: t('nav.howToUse', { defaultValue: 'How to use' }),
          icon: <Sparkles className="w-[18px] h-[18px] text-[#8A1F31]" />,
          active: activeTab === 'guide',
          badge: guideBadgeInfo.isFinished ? undefined : guideBadgeInfo.badgeText,
          onClick: () => selectStudentTab('guide'),
        },
        {
          id: 'overview',
          label: t('nav.home'),
          icon: <Home className="w-[18px] h-[18px]" />,
          active: activeTab === 'overview',
          onClick: () => selectStudentTab('overview'),
        },
        {
          id: 'practice',
          label: t('nav.practice'),
          icon: <Flame className="w-[18px] h-[18px]" />,
          active: activeTab === 'practice',
          onClick: () => selectStudentTab('practice'),
        },
        {
          id: 'lessons',
          label: t('nav.lessons'),
          icon: <BookOpen className="w-[18px] h-[18px]" />,
          active: activeTab === 'lessons',
          onClick: () => selectStudentTab('lessons'),
        },
        {
          id: 'schedule',
          label: t('nav.schedule'),
          icon: <CalendarDays className="w-[18px] h-[18px]" />,
          active: activeTab === 'schedule',
          onClick: () => selectStudentTab('schedule'),
        },
        {
          id: 'work',
          label: t('nav.homework', 'Homework'),
          icon: <ClipboardList className="w-[18px] h-[18px]" />,
          active: activeTab === 'work',
          onClick: () => selectStudentTab('work'),
        },
        ...(canStudentAccessExams
          ? [
              {
                id: 'exams',
                label: t('nav.exams', 'Exams'),
                icon: <FileText className="w-[18px] h-[18px]" />,
                active: activeTab === 'exams',
                badge: openExamsCount > 0 ? openExamsCount : undefined,
                onClick: () => selectStudentTab('exams'),
              },
            ]
          : []),
      ],
    },
    {
      title: t('nav.myProgress'),
      items: [
        {
          id: 'results',
          label: t('nav.results'),
          icon: <BarChart3 className="w-[18px] h-[18px]" />,
          active: activeTab === 'results',
          onClick: () => {
            selectStudentTab('results');
            void recordActivity('viewed_results', 'Viewed My Results & Mastery');
          },
        },
        {
          id: 'grades',
          label: t('nav.certificates'),
          icon: <GraduationCap className="w-[18px] h-[18px]" />,
          active: activeTab === 'grades',
          onClick: () => selectStudentTab('grades'),
        },
        {
          id: 'attendance',
          label: t('nav.attendance'),
          icon: <CalendarCheck className="w-[18px] h-[18px]" />,
          active: activeTab === 'attendance',
          onClick: () => selectStudentTab('attendance'),
        },
        {
          id: 'invoices',
          label: t('nav.feesReceipts'),
          icon: <Receipt className="w-[18px] h-[18px]" />,
          active: activeTab === 'invoices',
          badge: unpaidInvoicesCount,
          onClick: () => {
            selectStudentTab('invoices');
            void recordActivity('viewed_paid_invoice', 'Viewed Fees & Receipts');
          },
        },
        {
          id: 'comms',
          label: t('nav.messages'),
          icon: <Megaphone className="w-[18px] h-[18px]" />,
          active: activeTab === 'comms',
          onClick: () => selectStudentTab('comms'),
        },
      ],
    },
    {
      title: t('nav.profile'),
      items: [
        {
          id: 'profile',
          label: t('nav.profile'),
          icon: <User className="w-[18px] h-[18px]" />,
          active: activeTab === 'profile',
          onClick: () => selectStudentTab('profile'),
        },
      ],
    },
  ];

  const studentNotificationBanner: NotificationBannerConfig | null = softLock.locked
    ? {
        id: `student-softlock-${softLock.overdueInvoices.length}`,
        count: softLock.overdueInvoices.length,
        title: `Fee payment due — ${formatMmk(softLockOverdueMmk)}`,
        detail:
          'You can still open your lessons. Upload your KBZPay, WavePay, or AYA slip to unlock quizzes.',
        timeLabel: 'Myanmar Time (MMT)',
        actions: [
          {
            label: 'Pay & upload slip',
            onClick: () => setActiveTab('invoices'),
          },
        ],
      }
    : dueSoonInvoices.length > 0
      ? {
          id: `student-duesoon-${dueSoonInvoices.length}`,
          count: dueSoonInvoices.length,
          title: `Reminder: ${dueSoonInvoices.length} class fee${dueSoonInvoices.length !== 1 ? 's' : ''} due soon`,
          detail: dueSoonInvoices
            .map(
              (inv) =>
                `${inv.invoiceNumber} (${formatMmk(Math.max(0, inv.totalMmk - inv.paidAmountMmk))} · Due ${inv.dueDate})`
            )
            .join(' · '),
          timeLabel: 'Myanmar Time (MMT)',
          actions: [
            {
              label: 'View & pay',
              onClick: () => setActiveTab('invoices'),
            },
          ],
        }
      : null;

  const studentPageHeader: PageHeaderConfig = (() => {
    switch (activeTab) {
      case 'guide':
        return isGuardian
          ? {
              title: '6 Easy Steps to Use Heinfinity English',
              summary: 'Interactive step-by-step walkthrough for Parents & Guardians.',
            }
          : {
              title: t('nav.howToUse', { defaultValue: 'How to use' }),
              summary: t('studentGuide.pageSummary'),
            };
      case 'overview':
        return {
          title: t('student.welcomeBack', { name: displayName.split(' ')[0] }),
          summary: isGuardian ? t('student.guardianSummary') : t('student.portalSummary'),
          primaryAction: !isGuardian ? (
            <button
              type="button"
              onClick={() => selectStudentTab('practice')}
              className="hq-btn-primary relative z-10 cursor-pointer touch-manipulation"
            >
              <Flame className="w-4 h-4" />
              {t('student.startPractice')}
            </button>
          ) : undefined,
        };
      case 'practice':
        return {
          title: t('student.practiceHeading'),
          summary: t('student.practiceSub'),
          primaryAction: (
            <button
              type="button"
              onClick={() => selectStudentTab('results')}
              className="hq-btn-secondary relative z-10 cursor-pointer touch-manipulation"
            >
              <BarChart3 className="w-4 h-4" />
              {t('nav.results')}
            </button>
          ),
        };
      case 'results':
        return {
          title: t('student.resultsHeading'),
          summary: t('student.resultsSub'),
          primaryAction: !isGuardian ? (
            <button
              type="button"
              onClick={() => selectStudentTab('practice')}
              className="hq-btn-primary relative z-10 cursor-pointer touch-manipulation"
            >
              <Flame className="w-4 h-4" />
              {t('student.startPractice')}
            </button>
          ) : undefined,
        };
      case 'lessons':
        return {
          title: t('student.lessonsHeading'),
          summary: t('student.lessonsSub'),
        };
      case 'schedule':
        return {
          title: t('nav.schedule'),
          summary: t('student.scheduleSub'),
        };
      case 'work':
        return {
          title: t('nav.homework', 'Homework'),
          summary: t('student.workSub'),
        };
      case 'exams':
        return {
          title: t('nav.exams', 'Exams'),
          summary: t('nav.examStudentSub', 'Calm, timed exams assigned for your class and level.'),
        };
      case 'grades':
        return {
          title: t('student.certificatesHeading'),
          summary: t('student.gradesSub'),
        };
      case 'attendance':
        return {
          title: t('nav.attendance'),
          summary: t('student.attendanceSub'),
        };
      case 'invoices':
        return {
          title: t('student.feesHeading'),
          summary: t('student.invoicesSub'),
        };
      case 'comms':
        return {
          title: t('student.messagesHeading'),
          summary: t('student.commsSub'),
        };
      case 'profile':
        return {
          title: t('student.profileHeading'),
          summary: isGuardian ? t('student.guardianSummary') : t('student.profileSub'),
        };
    }
  })();

  const studentMobileBottomTabs: MobileBottomTab[] = [
    {
      id: 'overview',
      label: t('nav.home'),
      icon: <Home className="w-5 h-5" />,
      active: activeTab === 'overview',
      onClick: () => selectStudentTab('overview'),
    },
    {
      id: 'practice',
      label: t('nav.practice'),
      icon: <Flame className="w-5 h-5" />,
      active: activeTab === 'practice',
      onClick: () => selectStudentTab('practice'),
    },
    {
      id: 'lessons',
      label: t('nav.lessons'),
      icon: <BookOpen className="w-5 h-5" />,
      active: activeTab === 'lessons',
      onClick: () => selectStudentTab('lessons'),
    },
    {
      id: 'results',
      label: t('nav.results'),
      icon: <BarChart3 className="w-5 h-5" />,
      active: activeTab === 'results',
      onClick: () => selectStudentTab('results'),
    },
    {
      id: 'more',
      label: t('common.menu'),
      icon: <Menu className="w-5 h-5" />,
      active: false,
      onClick: () => openMobileDrawerRef.current?.(),
      badge: unpaidInvoicesCount,
    },
  ];

  return (
    <Layout
      sidebarGroups={studentSidebarGroups}
      portalSubtitle={isGuardian ? t('roles.guardianView') : t('roles.studentPortal')}
      pageHeader={studentPageHeader}
      notificationBanner={studentNotificationBanner}
      searchItems={studentSearchItems}
      mobileBottomTabs={studentMobileBottomTabs}
      seasonalMode={
        activeQuiz || activeStudioLesson || activeStudioLessonContext || activeStudioAssessment
          ? 'none'
          : activeTab === 'overview'
            ? 'student_home'
            : ['guide', 'schedule', 'attendance', 'comms', 'profile'].includes(activeTab)
              ? 'student_other'
              : 'none'
      }
      onOpenGuide={() => selectStudentTab('guide')}
      onOpenMobileDrawerRef={(fn) => {
        openMobileDrawerRef.current = fn;
      }}
    >
      <div className="space-y-6">
        {!isGuardian && activeTab !== 'guide' && activeTab !== 'exams' && (
          <StudentTabHelpBox studentId={targetStudentId} tabId={activeTab} />
        )}
        <FirstSignInTourModal
          profile={effectiveProfile || null}
          role={isGuardian ? 'guardian' : 'student'}
          onStartTour={() => selectStudentTab('guide')}
          onProgressUpdated={(next) => setLocalGuideProgress(next)}
        />
        <SpotlightTooltipBanner
          spotlight={activeSpotlight}
          onBackToGuide={() => {
            setActiveSpotlight(null);
            selectStudentTab('guide');
          }}
          onDismiss={() => setActiveSpotlight(null)}
        />
        {!isGuardian && <StudentPrivacyNoticeBanner profile={effectiveProfile || null} />}
        {!isGuardian && (pendingWorkCount > 0 || quotaSavedNotice || pendingFlushMsg) && (
          <div className="rounded-2xl p-4 bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#B7791F]/30 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm text-[#6B460B] dark:text-[#F4C46A]">
              <Clock className="w-4 h-4 shrink-0" />
              <span className="font-medium">
                {pendingWorkCount > 0 || quotaSavedNotice
                  ? `${QUOTA_SAVED_ON_DEVICE_MSG}${pendingWorkCount > 1 ? ` (${pendingWorkCount} items queued)` : ''}`
                  : pendingFlushMsg}
                {pendingWorkCount > 0 && pendingFlushMsg ? ` — ${pendingFlushMsg}` : ''}
              </span>
            </div>
            {pendingWorkCount > 0 && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={flushingPendingWork}
                  onClick={() => void runPendingWorkFlush(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#8A1F31] hover:bg-[#701827] disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer"
                >
                  {flushingPendingWork ? 'Sending...' : 'Send now'}
                </button>
                {pendingNonQuotaFailure && (
                  <button
                    type="button"
                    onClick={clearStuckPendingWork}
                    className="px-3 py-1.5 rounded-xl bg-white/80 hover:bg-white text-[#6B460B] border border-[#B7791F]/30 text-xs font-semibold transition cursor-pointer"
                  >
                    Clear old items
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <SectionErrorBoundary
          title={activeTab}
          componentName={`StudentPortal:${activeTab}`}
        >
        {/* INTERACTIVE HOW TO USE WALKTHROUGH */}
        {activeTab === 'guide' &&
          (isGuardian ? (
            <InteractiveGuideWorkspace
              role="guardian"
              profile={
                effectiveProfile
                  ? {
                      ...effectiveProfile,
                      guideProgress: localGuideProgress || effectiveProfile.guideProgress,
                    }
                  : null
              }
              onProgressUpdated={(next) => setLocalGuideProgress(next)}
              onNavigateToStepTarget={(targetTab, spotlight) => {
                const tabMap: Record<string, StudentTab> = {
                  profile: 'profile',
                  overview: 'overview',
                  lessons: 'lessons',
                  practice: 'practice',
                  work: 'work',
                  grades: 'grades',
                  results: 'results',
                  fees: 'invoices',
                  invoices: 'invoices',
                  messages: 'comms',
                  comms: 'comms',
                  schedule: 'schedule',
                };
                selectStudentTab(tabMap[targetTab] || 'overview');
                setActiveSpotlight(spotlight);
              }}
            />
          ) : (
            <StudentHowToUsePage
              profile={
                effectiveProfile
                  ? {
                      ...effectiveProfile,
                      guideProgress: localGuideProgress || effectiveProfile.guideProgress,
                    }
                  : null
              }
              onOpenTab={(tabId) => selectStudentTab(tabId)}
              onProgressUpdated={(next) => setLocalGuideProgress(next)}
            />
          ))}

        {/* Guardian Read-Only Banner */}
        {isGuardian && (
          <div className="rounded-2xl p-4 bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#B7791F]/25 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Eye className="w-5 h-5 text-[#8F5B14] dark:text-[#F4C46A]" />
              <div>
                <div className="font-semibold text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Parent view (view only)
                </div>
                <p className="text-xs text-[#6E6468] dark:text-[#CFC3C7]">
                  You are viewing classes, lessons, and attendance for <strong>{displayName}</strong>.
                </p>
              </div>
            </div>
            <StatusChip label="View only" tone="gold" />
          </div>
        )}

        {paymentBanner && (
          <div className="hq-card p-4 bg-[#2E8B57]/12 border-[#2E8B57] flex items-center justify-between gap-3 text-sm font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>{paymentBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setPaymentBanner(null)}
              className="text-xs underline font-bold cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {(activeTab === 'lessons' || activeTab === 'overview') &&
          liveLessonUpdateBannerItem &&
          !dismissedLessonUpdateKeys.includes(liveLessonUpdateBannerItem.updateKey) &&
          Date.now() - liveLessonUpdateBannerItem.updatedAtMs <= 10 * 60 * 1000 &&
          ((liveLessonUpdateBannerItem.classId &&
            activeClass &&
            liveLessonUpdateBannerItem.classId === activeClass.id) ||
            (!liveLessonUpdateBannerItem.classId &&
              Boolean(liveLessonUpdateBannerItem.lessonCode) &&
              homeSessions.allResolved.some(
                (r) =>
                  r.lessonCode.toUpperCase() ===
                  liveLessonUpdateBannerItem.lessonCode.toUpperCase()
              ))) &&
          (!liveLessonUpdateBannerItem.levelId ||
            isSameLevel(
              liveLessonUpdateBannerItem.levelId,
              activeClass?.levelId || activeLevelId
            )) && (
            <div className="hq-card p-3.5 bg-[#FFF2EC] dark:bg-[#2A1D21] border border-[#8A1F31]/40 flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  {t('student.updatedJustNow') || 'Updated just now'}:{' '}
                  {(() => {
                    const targetCode = (liveLessonUpdateBannerItem.lessonCode || '').toUpperCase();
                    const matched = targetCode
                      ? homeSessions.allResolved.find(
                          (r) => r.lessonCode.toUpperCase() === targetCode
                        )
                      : null;
                    return matched ? matched.displayTitle : liveLessonUpdateBannerItem.title;
                  })()}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const targetCode = (liveLessonUpdateBannerItem.lessonCode || '').toUpperCase();
                    dismissLessonUpdateKey(liveLessonUpdateBannerItem.updateKey);
                    setLiveLessonUpdateBannerItem(null);
                    const matched = targetCode
                      ? homeSessions.allResolved.find(
                          (r) => r.lessonCode.toUpperCase() === targetCode
                        )
                      : null;
                    if (matched) {
                      setActiveStudioLessonContext({
                        lesson: matched.lessonDoc,
                        session: matched.session,
                        classCohort: matched.cohort || activeClass,
                      });
                      if (activeTab !== 'lessons') {
                        selectStudentTab('lessons');
                      }
                    } else {
                      if (activeTab !== 'lessons') {
                        selectStudentTab('lessons');
                      }
                      if (targetCode) {
                        setTimeout(() => {
                          const el = document.getElementById(`student-lesson-card-${targetCode}`);
                          if (el) {
                            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }
                        }, 150);
                      }
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white text-xs font-semibold cursor-pointer"
                >
                  {t('student.openLessons') || 'Open lessons'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissLessonUpdateKey(liveLessonUpdateBannerItem.updateKey);
                    setLiveLessonUpdateBannerItem(null);
                  }}
                  className="text-xs underline cursor-pointer"
                >
                  {t('common.close') || 'Close'}
                </button>
              </div>
            </div>
          )}

        {joinBanner && (
          <div className="hq-card p-4 bg-[#2E8B57]/12 border-[#2E8B57] flex items-center justify-between gap-3 text-sm font-semibold text-[#1E633D] dark:text-[#7BE0A8]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>{joinBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setJoinBanner(null)}
              className="text-xs underline font-bold cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {/* STRICT LEVEL LOCK SCREEN when a student opens a direct URL for another level */}
        {lockedLevelNotice && (
          <div className="rounded-2xl border border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#2C1A1F] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-center text-[#8A1F31] shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Level Locked — {lockedLevelNotice.requestedLevel} Practice
                </h3>
                <p className="text-xs sm:text-sm text-[#6E6468] dark:text-[#CFC3C7] mt-0.5">
                  "{lockedLevelNotice.setTitle}" belongs to Level {lockedLevelNotice.requestedLevel}. Your enrollment gives you access to{' '}
                  <strong>{myLevelIds.map((id) => formatLevelDisplayCode(id)).join(', ') || formatLevelDisplayCode(activeLevelId)}</strong>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setLockedLevelNotice(null);
                navigate('/app/practice', { replace: true });
              }}
              className="hq-btn-primary text-xs"
            >
              Go to my {formatLevelDisplayCode(activeLevelId)} practice
            </button>
          </div>
        )}

        {/* PART 7: STUDENT PRACTICE HUB (/app/practice) */}
        {activeTab === 'practice' && (
          <StudentPracticeHub
            studentId={targetStudentId}
            studentName={displayName}
            studentNickname={linkedStudent?.nickname || effectiveProfile?.nickname || ''}
            guardianUid={linkedStudent?.guardianUid || effectiveProfile?.guardianUid || ''}
            activeLevelId={activeLevelId}
            enrolledLevelIds={myLevelIds}
            activeCohort={activeClass}
            classes={classes}
            onSelectClass={selectStudentClass}
            levels={myLevels}
            units={units}
            lessonItems={lessonItems}
            quizzes={levelLockedQuizzes}
            questionBank={levelLockedQuestionBank}
            attempts={canonicalQuizAttempts}
            unitProgress={unitProgress}
            submissions={submissions}
            masteryDoc={studentMasteryDoc}
            allMasteryDocs={useLocalDemo ? demoData.studentMastery || [] : studentMasteryDoc ? [studentMasteryDoc] : []}
            users={useLocalDemo ? demoData.users : []}
            userTimeZone={userTimeZone}
            schoolTimeZone={schoolTimeZone}
            onStartQuiz={(quiz) => openPracticeQuiz(quiz)}
            onSaveNickname={!isGuardian ? handleSaveNickname : undefined}
            onOpenResults={() => selectStudentTab('results')}
          />
        )}

        {/* PART 7: STUDENT MY RESULTS (/app/results) */}
        {activeTab === 'results' && (
          <StudentResultsPage
            studentId={targetStudentId}
            studentName={displayName}
            studentEmail={linkedStudent?.email || effectiveProfile?.email}
            classId={activeClass?.id}
            className={activeClass?.name || `Level ${formatLevelDisplayCode(activeLevelId)}`}
            levelId={activeLevelId}
            levels={myLevels}
            units={units}
            lessonItems={lessonItems}
            quizzes={levelLockedQuizzes}
            questionBank={levelLockedQuestionBank}
            attempts={canonicalQuizAttempts}
            unitProgress={unitProgress}
            submissions={submissions}
            masteryDoc={studentMasteryDoc}
            onStartQuiz={(quiz) => openPracticeQuiz(quiz)}
          />
        )}

        {/* TAB 1: OVERVIEW (LEARNER HOMEPAGE) */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <LazyStudentHomeVillageCard language={i18n.language} />

            {/* CLASS CHOICE ON HOME (Students with 2, 3, or More Classes) */}
            {myClassCards.length > 1 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF8FA3]">
                    <GraduationCap className="w-4 h-4" />
                    <span>{t('student.myClasses', 'My classes')}</span>
                  </div>
                  <span className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                    {t(
                      'student.selectClassHint',
                      'Select a class to view its live sessions, materials, practice & progress'
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {myClassCards.map((card) => {
                    const isSelected = activeClass?.id === card.cohort.id;
                    const nextLocalLabel = card.focus
                      ? `${card.focus.localTime.localDateShort}, ${card.focus.localTime.localTimeShort} (${card.focus.localTime.cityLabel})`
                      : t('student.schedulePending', 'Schedule pending');
                    return (
                      <button
                        key={card.cohort.id}
                        type="button"
                        onClick={() => selectStudentClass(card.cohort.id)}
                        className={`text-left rounded-2xl p-4 border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                          isSelected
                            ? 'border-2 border-[#8A1F31] bg-[#FFF8F5] dark:bg-[#2A1D21] ring-4 ring-[#8A1F31]/10 shadow-xs'
                            : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31]/60'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                isSelected
                                  ? 'bg-[#8A1F31] text-white'
                                  : 'bg-[#FFF2EC] dark:bg-white/10 text-[#8A1F31] dark:text-[#FF8FA3]'
                              }`}
                            >
                              Level {formatLevelDisplayCode(card.cohort.levelId)}
                            </span>
                            <span className="text-xs font-bold tabular-nums text-[#8A1F31] dark:text-[#FF8FA3]">
                              {card.pct}%
                            </span>
                          </div>
                          <div className="font-heading font-bold text-base text-[#1F1A1C] dark:text-white truncate">
                            {card.cohort.name}
                          </div>
                        </div>

                        <div className="space-y-1 pt-1 border-t border-[#EFE5E3]/80 dark:border-[#2E272B]">
                          <div className="text-xs text-[#6E6468] dark:text-[#CFC3C7] flex items-center gap-1.5 truncate">
                            <Clock className="w-3.5 h-3.5 text-[#8A1F31] shrink-0" />
                            <span className="truncate">
                              {t('student.nextSessionShort', 'Next')}: <strong>{nextLocalLabel}</strong>
                            </span>
                          </div>
                          <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                            {card.completedCount} of {card.totalCount}{' '}
                            {t('student.plannedLessonsLabel', 'planned lessons')}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Next Class + Progress Ring Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Next Class Card — powered by shared getSessionLesson() */}
              <div className="lg:col-span-8 hq-card p-6 flex flex-col justify-between gap-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                      {focusResolved?.sessionStatus === 'Today'
                        ? t('student.todaysLiveClass', "Today's live class")
                        : t('student.yourNextLiveClass', 'Your next live class')}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-semibold mt-1">
                      {focusResolved
                        ? focusResolved.cohort?.name || focusResolved.session.className
                        : activeClass?.name || 'No class scheduled yet'}
                    </h2>
                  </div>
                  {focusResolved && (
                    <StatusChip
                      label={focusResolved.sessionStatus}
                      tone={focusResolved.sessionStatus === 'Today' ? 'crimson' : 'gold'}
                    />
                  )}
                </div>

                {focusResolved ? (
                  <>
                    <div className="space-y-2.5 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[#8A1F31] text-white text-xs font-bold tabular-nums">
                          Session #{focusResolved.sessionNumber}
                        </span>
                        <span className="text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3]">
                          {focusResolved.unitTitle}
                        </span>
                        {focusResolved.lessonCode && (
                          <span className="px-2 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 border border-[#8A1F31]/20 font-mono text-[11px] font-bold text-[#8A1F31] dark:text-[#FFD23F]">
                            {focusResolved.lessonCode}
                          </span>
                        )}
                        <span className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                          · Level {formatLevelDisplayCode(focusResolved.levelId)}
                        </span>
                      </div>
                      <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {focusResolved.displayTitle}
                      </div>
                      <SessionLocalTimeDisplay
                        startAtUtc={focusResolved.session.startAtUtc}
                        endAtUtc={focusResolved.session.endAtUtc}
                        date={focusResolved.session.date}
                        startTimeMmt={focusResolved.session.startTimeMmt}
                        endTimeMmt={focusResolved.session.endTimeMmt}
                        sourceTimeZone={focusResolved.session.createdInTimeZone || schoolTimeZone}
                        targetTimeZone={userTimeZone}
                        schoolTimeZone={schoolTimeZone}
                        contextLabel="your time"
                        showReminders
                        showCalendarButtons
                        compactCalendar={false}
                        eventUid={`sess-${focusResolved.session.id}`}
                        eventTitle={`${focusResolved.cohort?.name || focusResolved.session.className} — ${focusResolved.displayTitle}`}
                        eventDescription={`Live class at Heinfinity English (${formatLevelDisplayCode(focusResolved.levelId)})`}
                        eventLocation={focusResolved.session.meetingUrl || 'Online'}
                      />
                    </div>

                    <div className="space-y-2.5 pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                      <div className="flex flex-wrap items-center gap-3">
                        {!isGuardian && (
                          <button
                            type="button"
                            onClick={() => handleJoinSession(focusResolved.session)}
                            className="hq-btn-primary"
                          >
                            <Video className="w-4 h-4" />
                            Join live class
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab('lessons')}
                          className="hq-btn-secondary"
                        >
                          <BookOpen className="w-4 h-4" />
                          Open lessons
                        </button>
                      </div>
                      {alsoSoonOtherClass?.focus && (
                        <div className="pt-0.5">
                          <button
                            type="button"
                            onClick={() => selectStudentClass(alsoSoonOtherClass.cohort.id)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline cursor-pointer"
                          >
                            <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {alsoSoonOtherClass.focus.sessionStatus === 'Today'
                                ? t('student.alsoToday', 'Also today')
                                : t('student.alsoSoon', 'Also soon')}
                              : <strong>{alsoSoonOtherClass.cohort.name}</strong> (Level{' '}
                              {formatLevelDisplayCode(alsoSoonOtherClass.cohort.levelId)}) at{' '}
                              {alsoSoonOtherClass.focus.localTime.localDateShort},{' '}
                              {alsoSoonOtherClass.focus.localTime.localTimeShort} (
                              {alsoSoonOtherClass.focus.localTime.cityLabel}) →
                            </span>
                          </button>
                        </div>
                      )}
                      {!isGuardian && (
                        <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                          Your attendance is marked automatically when you tap Join live class.
                        </p>
                      )}
                    </div>
                  </>
                ) : hasActiveEnrollment ? (
                  <div className="space-y-3">
                    <p className="text-sm text-[#6E6468] dark:text-[#A89CA0]">
                      Your teacher is scheduling upcoming sessions for{' '}
                      <strong>
                        {activeClass?.name ||
                          enrollments.find((e) => e.status === 'Active')?.className ||
                          'your class'}
                      </strong>
                      .
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveTab('lessons')}
                        className="hq-btn-secondary text-xs"
                      >
                        <BookOpen className="w-4 h-4" />
                        Open lessons
                      </button>
                      {!isGuardian && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('profile')}
                          className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] hover:underline"
                        >
                          Join another class
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-[#6E6468] dark:text-[#A89CA0]">
                      Enter a class code from Teacher Hein to see your live classes and lessons.
                    </p>
                    {!isGuardian && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('profile')}
                        className="hq-btn-primary"
                      >
                        <KeyRound className="w-4 h-4" />
                        Enter class code
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Progress Ring Card */}
              <div className="lg:col-span-4 hq-card p-6 flex flex-col items-center justify-center text-center gap-3">
                <div className="relative w-28 h-28">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      fill="none"
                      stroke="currentColor"
                      className="text-[#1F1A1C]/10 dark:text-white/15"
                      strokeWidth="10"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      fill="none"
                      stroke="#8A1F31"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-heading text-2xl font-semibold tabular-nums">{progressSummary.pct}%</span>
                    <span className="text-[11px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                      {progressSummary.isClassPlanned ? 'Lessons done' : 'Units done'}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="font-heading text-base font-semibold">
                    {progressSummary.isClassPlanned && activeClass
                      ? activeClass.name
                      : `Level ${formatLevelDisplayCode(activeLevelId)}`}{' '}
                    progress
                  </div>
                  <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums mt-0.5">
                    {progressSummary.isClassPlanned
                      ? `${progressSummary.completedCount} of ${progressSummary.totalUnits} planned lessons`
                      : `${progressSummary.completedCount} of ${progressSummary.totalUnits} units finished`}{' '}
                    · Average score {progressSummary.avgBest > 0 ? `${progressSummary.avgBest}%` : '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Today's / Next Lesson Materials Card — powered strictly by shared getSessionLesson() */}
            {focusResolved && (
              <div className="hq-card p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF8FA3]">
                        <Presentation className="w-3.5 h-3.5" />
                        {focusResolved.sessionStatus === 'Today'
                          ? t('student.todaysLessonMaterials') || "Today's lesson materials"
                          : t('student.nextLessonMaterials') || 'Next lesson materials'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#8A1F31] text-white text-[11px] font-bold tabular-nums">
                        Session #{focusResolved.sessionNumber}
                      </span>
                      <StatusChip
                        label={focusResolved.sessionStatus}
                        tone={
                          focusResolved.sessionStatus === 'Completed'
                            ? 'success'
                            : focusResolved.sessionStatus === 'Today' ||
                                focusResolved.sessionStatus === 'Live now'
                              ? 'crimson'
                              : focusResolved.sessionStatus === 'Missed'
                                ? 'danger'
                                : 'gold'
                        }
                      />
                      {focusResolved.practiceSummaryBadge && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#2E8B57]/15 text-[#1E633D] dark:text-[#7BE0A8] border border-[#2E8B57]/35 text-[11px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          {focusResolved.practiceSummaryBadge}
                        </span>
                      )}
                      <span className="text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3]">
                        {focusResolved.unitTitle}
                      </span>
                      {focusResolved.lessonCode && (
                        <span className="px-2 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 border border-[#8A1F31]/20 font-mono text-[11px] font-bold text-[#8A1F31] dark:text-[#FFD23F]">
                          {focusResolved.lessonCode}
                        </span>
                      )}
                      {focusResolved.skill && (
                        <span className="px-2 py-0.5 rounded bg-[#FAF5F4] dark:bg-white/10 border border-[#EFE5E3] dark:border-white/15 text-[11px] font-semibold text-[#6E6468] dark:text-[#CFC3C7]">
                          {focusResolved.skill}
                        </span>
                      )}
                      {focusResolved.isRecentlyUpdated && (
                        <span className="px-2 py-0.5 rounded-md bg-[#EEF7F1] text-[#1E633D] text-[11px] font-semibold">
                          {t('student.updatedJustNow') || 'Updated just now'}
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {focusResolved.displayTitle}
                    </h3>
                    <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                      {focusResolved.cohort?.name || focusResolved.session.className}
                    </div>
                    <SessionLocalTimeDisplay
                      startAtUtc={focusResolved.session.startAtUtc}
                      endAtUtc={focusResolved.session.endAtUtc}
                      date={focusResolved.session.date}
                      startTimeMmt={focusResolved.session.startTimeMmt}
                      endTimeMmt={focusResolved.session.endTimeMmt}
                      sourceTimeZone={focusResolved.session.createdInTimeZone || schoolTimeZone}
                      targetTimeZone={userTimeZone}
                      schoolTimeZone={schoolTimeZone}
                      contextLabel="your time"
                      compactCalendar
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveStudioLessonContext({
                          lesson: focusResolved.lessonDoc,
                          session: focusResolved.session,
                          classCohort: focusResolved.cohort || activeClass,
                        });
                      }}
                      className="hq-btn-secondary text-xs cursor-pointer shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      {t('student.openFullLesson') || 'Open full lesson'}
                    </button>
                    {focusResolved.matchedPracticeQuiz &&
                      evaluatePracticeReleaseForClass({
                        quiz: focusResolved.matchedPracticeQuiz,
                        cohort: focusResolved.cohort || activeClass,
                        session: focusResolved.session,
                        todayIso: getStudentTodayYmd(userTimeZone),
                      }).isOpen && (
                        <button
                          type="button"
                          onClick={() => openPracticeQuiz(focusResolved.matchedPracticeQuiz!)}
                          className="hq-btn-primary text-xs cursor-pointer shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {t('practice.startPractice', 'Start practice')} (
                          {getLessonDisplayCount(focusResolved.matchedPracticeQuiz)} Qs)
                        </button>
                      )}
                  </div>
                </div>

                {focusResolved.homeMaterialBlocks.length > 0 ? (
                  <LessonBlockStudentView
                    lesson={{
                      ...focusResolved.lessonDoc,
                      blocks: focusResolved.homeMaterialBlocks,
                    }}
                    hideHeader
                    quizzes={levelLockedQuizzes}
                    studentName={displayName}
                    studentUid={targetStudentId}
                    studentTimeZone={userTimeZone}
                    schoolTimeZone={schoolTimeZone}
                    session={focusResolved.session}
                    classNameLabel={focusResolved.cohort?.name || focusResolved.session.className}
                    allowedDomains={generalSettings.allowedPracticeDomains}
                    existingSubmissions={submissions}
                    onLaunchQuiz={(qz) => {
                      openPracticeQuiz(qz, { scrollOnLock: true });
                    }}
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-4 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                    {focusResolved.scheduledOpenMessage ||
                      'Lesson slides and study materials for this session will appear here as soon as your teacher opens them.'}
                  </div>
                )}

                {/* Collapsed "More practice from Unit X" section (1A, 1C, 1D when today is 1B) */}
                {focusResolved.moreUnitPracticeQuizzes.length > 0 && (
                  <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                    <button
                      type="button"
                      onClick={() => setShowMoreUnitPractice((prev) => !prev)}
                      className="w-full flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-[#FAF5F4] dark:bg-white/5 hover:bg-[#FFF2EC] dark:hover:bg-white/10 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] transition cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        {showMoreUnitPractice ? (
                          <ChevronDown className="w-4 h-4 text-[#8A1F31]" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-[#8A1F31]" />
                        )}
                        {t('student.morePracticeFromUnit', {
                          unit: focusResolved.unitNumber,
                          defaultValue: `More practice from Unit ${focusResolved.unitNumber}`,
                        })}
                      </span>
                      <span className="text-[11px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        {focusResolved.moreUnitPracticeQuizzes.length}{' '}
                        {focusResolved.moreUnitPracticeQuizzes.length === 1 ? 'set' : 'sets'}
                      </span>
                    </button>

                    {showMoreUnitPractice && (
                      <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {focusResolved.moreUnitPracticeQuizzes.map((qz) => {
                          const bestAttempt = canonicalQuizAttempts
                            .filter((a) => a.quizId === qz.id)
                            .sort((a, b) => b.scorePct - a.scorePct)[0];
                          return (
                            <div
                              key={qz.id}
                              className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417] p-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0 space-y-0.5">
                                {qz.lessonCode && (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 font-mono text-[10px] font-bold text-[#8A1F31] dark:text-[#FFD23F]">
                                    {qz.lessonCode}
                                  </span>
                                )}
                                <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                                  {formatCleanLessonTitle(qz.title, qz.lessonCode)}
                                </div>
                                <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                                  {getLessonDisplayCount(qz)} questions
                                  {bestAttempt ? ` · Best: ${bestAttempt.scorePct}%` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => openPracticeQuiz(qz)}
                                className="hq-btn-secondary text-xs shrink-0 cursor-pointer"
                              >
                                <Play className="w-3.5 h-3.5" />
                                Practice
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Upcoming / Next Lesson Card on Home — powered by the exact same shared getSessionLesson() */}
            {upcomingResolved && (
              <div className="hq-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#6E6468] dark:text-[#A89CA0]">
                      {t('student.upcomingNextLesson', 'Upcoming · Next lesson')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#FAF5F4] dark:bg-white/10 border border-[#EFE5E3] dark:border-white/15 text-[11px] font-bold text-[#8A1F31] dark:text-[#FF8FA3] tabular-nums">
                      Session #{upcomingResolved.sessionNumber}
                    </span>
                    <StatusChip label={upcomingResolved.sessionStatus} tone="gold" />
                    <span className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                      {upcomingResolved.unitTitle}
                    </span>
                    {upcomingResolved.lessonCode && (
                      <span className="px-2 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 border border-[#8A1F31]/20 font-mono text-[11px] font-bold text-[#8A1F31] dark:text-[#FFD23F]">
                        {upcomingResolved.lessonCode}
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    {upcomingResolved.displayTitle}
                  </h3>
                  <SessionLocalTimeDisplay
                    startAtUtc={upcomingResolved.session.startAtUtc}
                    endAtUtc={upcomingResolved.session.endAtUtc}
                    date={upcomingResolved.session.date}
                    startTimeMmt={upcomingResolved.session.startTimeMmt}
                    endTimeMmt={upcomingResolved.session.endTimeMmt}
                    sourceTimeZone={upcomingResolved.session.createdInTimeZone || schoolTimeZone}
                    targetTimeZone={userTimeZone}
                    schoolTimeZone={schoolTimeZone}
                    contextLabel="your time"
                    compactCalendar
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStudioLessonContext({
                        lesson: upcomingResolved.lessonDoc,
                        session: upcomingResolved.session,
                        classCohort: upcomingResolved.cohort || activeClass,
                      });
                    }}
                    className="hq-btn-secondary text-xs cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Open lesson
                  </button>
                  {upcomingResolved.matchedPracticeQuiz &&
                    evaluatePracticeReleaseForClass({
                      quiz: upcomingResolved.matchedPracticeQuiz,
                      cohort: upcomingResolved.cohort || activeClass,
                      session: upcomingResolved.session,
                      todayIso: getStudentTodayYmd(userTimeZone),
                    }).isOpen && (
                      <button
                        type="button"
                        onClick={() => openPracticeQuiz(upcomingResolved.matchedPracticeQuiz!)}
                        className="hq-btn-secondary text-xs cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {t('practice.startPractice', 'Start practice')} (
                        {getLessonDisplayCount(upcomingResolved.matchedPracticeQuiz)} Qs)
                      </button>
                    )}
                </div>
              </div>
            )}

            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="hq-card p-5">
                <div className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">My classes</div>
                <div className="font-heading text-3xl font-semibold mt-1 tabular-nums">{enrollments.filter((e) => e.status === 'Active').length}</div>
              </div>
              <div className="hq-card p-5">
                <div className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">Attendance</div>
                <div className="font-heading text-3xl font-semibold mt-1 tabular-nums text-[#1F6A41] dark:text-[#86E2B0]">
                  {honestAttendanceRate !== null ? `${honestAttendanceRate}%` : '—'}
                </div>
              </div>
              <div className="hq-card p-5">
                <div className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">Practice average</div>
                <div className="font-heading text-3xl font-semibold mt-1 tabular-nums text-[#8A1F31] dark:text-[#E0596F]">
                  {progressSummary.avgBest > 0 ? `${progressSummary.avgBest}%` : '—'}
                </div>
              </div>
              <div className="hq-card p-5">
                <div className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">Hours left</div>
                <div className="font-heading text-2xl sm:text-3xl font-semibold mt-1 tabular-nums">
                  {enrollments.some((e) => (e.hoursTotal || 0) > 0)
                    ? `${enrollments.reduce((s, e) => s + (e.hoursRemaining || 0), 0)} h`
                    : 'Full course'}
                </div>
              </div>
            </div>

            {/* My Enrolled Classes */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">My classes</h2>
                {hasActiveEnrollment && !isGuardian && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('profile')}
                    className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] hover:underline"
                  >
                    + Join another class
                  </button>
                )}
              </div>
              {enrollments.length === 0 ? (
                <div className="hq-card p-6 text-sm text-[#6E6468] dark:text-[#A89CA0]">
                  You have not joined a class yet. Open <strong>Join class &amp; profile</strong> to enter your class code.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {enrollments.map((enr) => {
                    const cls = classes.find((c) => c.id === enr.classId);
                    return (
                      <div key={enr.id} className="hq-card p-5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
                              Level {enr.levelId} · {enr.pricePlan}
                            </div>
                            <h3 className="text-lg font-semibold">{enr.className}</h3>
                          </div>
                          <StatusChip label={enr.status} />
                        </div>
                        {cls && (() => {
                          const rec = formatRecurringScheduleInTimeZone({
                            scheduleDays: cls.scheduleDays,
                            scheduleTimeMmt: cls.scheduleTimeMmt,
                            durationMinutes: cls.durationMinutes,
                            sourceTimeZone: cls.createdInTimeZone || schoolTimeZone,
                            targetTimeZone: userTimeZone,
                            schoolTimeZone,
                          });
                          const sameAsSchool =
                            normalizeTimeZone(userTimeZone) === normalizeTimeZone(schoolTimeZone);
                          return (
                            <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] space-y-1">
                              <div>
                                Days &amp; time:{' '}
                                <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                                  {rec.localSummary}
                                </strong>{' '}
                                ({cls.durationMinutes} min)
                              </div>
                              {!sameAsSchool && (
                                <div className="text-[11px]">
                                  {rec.schoolSummary}
                                  {rec.dayShifted ? ' · Day differs from Myanmar' : ''}
                                </div>
                              )}
                              {cls.startDate && cls.endDate && (
                                <div className="tabular-nums">
                                  Course dates: <strong>{cls.startDate}</strong> → <strong>{cls.endDate}</strong>
                                </div>
                              )}
                              <div>
                                Teacher:{' '}
                                {(safeList(cls.teacherNames).length > 0
                                  ? safeList(cls.teacherNames)
                                  : ['Teacher Hein']
                                ).join(', ')}
                              </div>
                              {safeList(cls.teacherNames).some((n) => (n || '').toLowerCase().includes('hein')) &&
                                publicSiteConfig.landingConfig?.aboutBio && (
                                  <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417] p-2.5">
                                    {publicSiteConfig.landingConfig.aboutPhotoUrl ? (
                                      <img
                                        src={publicSiteConfig.landingConfig.aboutPhotoUrl}
                                        alt="Teacher Hein"
                                        className="w-9 h-9 rounded-full object-cover border border-[#8A1F31]/30 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-9 h-9 rounded-full bg-[#8A1F31] text-white font-heading text-xs flex items-center justify-center shrink-0">
                                        TH
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                        Teacher Hein · Founder &amp; Lead Teacher
                                      </div>
                                      <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] line-clamp-2">
                                        {publicSiteConfig.landingConfig.aboutBio}
                                      </div>
                                    </div>
                                  </div>
                                )}
                            </div>
                          );
                        })()}
                        {(enr.hoursTotal || 0) > 0 && (
                          <div className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                            Hours left: {enr.hoursRemaining} of {enr.hoursTotal} hours
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Referral Code & Achievement Badges */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 hq-card p-5 space-y-3 bg-[#FFF6E0] dark:bg-[#B7791F]/15">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  <Share2 className="w-4 h-4" />
                  Invite a friend &amp; save
                </div>
                <p className="text-xs text-[#6E6468] dark:text-[#CFC3C7]">
                  Share your code when a friend books a free trial or joins a class at Heinfinity English.
                </p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417] px-3.5 py-2.5 font-mono text-base font-semibold tracking-widest text-[#8A1F31] dark:text-[#E0596F]">
                    {(linkedStudent || effectiveProfile)?.referralCode ||
                      `HEIN${targetStudentId.slice(-4).toUpperCase()}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const code =
                        (linkedStudent || effectiveProfile)?.referralCode ||
                        `HEIN${targetStudentId.slice(-4).toUpperCase()}`;
                      navigator.clipboard?.writeText(code).catch(() => undefined);
                      setCopiedRef(true);
                      setTimeout(() => setCopiedRef(false), 2000);
                    }}
                    className="hq-btn-primary text-xs shrink-0"
                  >
                    {copiedRef ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copiedRef ? 'Copied!' : 'Copy code'}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 hq-card p-5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  <Sparkles className="w-4 h-4" />
                  Your study badges
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    {
                      title: 'Great Attendance',
                      sub: '90%+ classes joined',
                      earned:
                        honestAttendanceRate !== null &&
                        honestAttendanceRate >= 90 &&
                        pastAttendance.length > 0,
                    },
                    {
                      title: 'Unit Finisher',
                      sub: 'Finish 1 unit',
                      earned: progressSummary.completedCount >= 1,
                    },
                    {
                      title: 'Quiz Star',
                      sub: '80%+ quiz score',
                      earned:
                        quizAttempts.length > 0 &&
                        quizAttempts.reduce((s, a) => s + a.scorePct, 0) / quizAttempts.length >= 80,
                    },
                    {
                      title: 'Course Complete',
                      sub: 'Earn certificate',
                      earned: certificates.some((c) => !c.revoked),
                    },
                  ].map((b) => (
                    <div
                      key={b.title}
                      className={`rounded-xl border p-3 text-center transition-all ${
                        b.earned
                          ? 'bg-[#FFF6E0] dark:bg-[#B7791F]/15 border-[#E6C56B] dark:border-[#B7791F]/50'
                          : 'bg-[#FAF5F4] dark:bg-white/5 border-dashed border-[#EFE5E3] dark:border-white/15 opacity-60'
                      }`}
                    >
                      <Award
                        className={`w-5 h-5 mx-auto mb-1 ${
                          b.earned ? 'text-[#8A1F31] dark:text-[#E0596F]' : 'text-[#6E6468]'
                        }`}
                      />
                      <div className="text-xs font-semibold leading-tight">{b.title}</div>
                      <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] mt-0.5">
                        {b.earned ? 'Earned' : b.sub}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: LESSONS & STUDY MATERIALS (Powered by the exact same shared getSessionLesson() as Home & Schedule) */}
        {activeTab === 'lessons' && (() => {
          const selectedCohort = activeClass;
          const cohortLevelId = selectedCohort?.levelId || activeLevelId;
          const classSessionsForPlan = selectedCohort
            ? [...normalizedSessions]
                .filter(
                  (s) =>
                    s.classId === selectedCohort.id &&
                    s.status !== 'Cancelled' &&
                    (!s.levelId || isSameLevel(s.levelId, cohortLevelId))
                )
                .sort((a, b) =>
                  `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
                )
            : [...normalizedSessions]
                .filter((s) => s.status !== 'Cancelled' && isSameLevel(s.levelId, cohortLevelId))
                .sort((a, b) =>
                  `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
                );

          return (
            <div className="space-y-5">
              {/* Top Header + Class Switcher ONLY when student is in 2+ classes (no level pills that mix lessons!) */}
              <div className="hq-card p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF8FA3]">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      {selectedCohort
                        ? `${selectedCohort.name} · Level ${formatLevelDisplayCode(selectedCohort.levelId)} Session Plan`
                        : `Level ${formatLevelDisplayCode(cohortLevelId)} Lessons & Study Materials`}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold mt-0.5">
                    Lessons &amp; Study Materials ({classSessionsForPlan.length} sessions)
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E6468] dark:text-neutral-400 mt-0.5">
                    Every lesson follows your class schedule in session order. Changes prepared by Teacher Hein or your teacher appear here live.
                  </p>
                </div>

                {classes.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-[#6E6468] mr-1">
                      {t('student.classSelectorLabel', 'Class')}:
                    </span>
                    {classes.map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => selectStudentClass(cls.id)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          selectedCohort?.id === cls.id
                            ? 'bg-[#8A1F31] text-white border-[#8A1F31] shadow-xs'
                            : 'bg-white dark:bg-[#1F1A1D] text-[#1B1B1F] dark:text-white border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                        }`}
                      >
                        {cls.name} (Level {formatLevelDisplayCode(cls.levelId)})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* CLASS SESSION PLAN IN ORDER */}
              {classSessionsForPlan.length > 0 ? (
                <div className="space-y-3.5">
                  {classSessionsForPlan.map((sess) => {
                    const resolved = getSessionLesson(sess.classId, sess.id, sessionResolverCtx);
                    if (!resolved) return null;
                    const {
                      lessonDoc,
                      unitTitle: cleanedUnitTitle,
                      sourceMode,
                      isRecentlyUpdated,
                      sessionStatus,
                      availableChips,
                      lockedLaterBlocks,
                      scheduledOpenMessage,
                      lessonGoals,
                      sessionNumber,
                      displayTitle,
                    } = resolved;
                    const lessonAvailableChips = availableChips.filter(
                      (chip) => chip.trim().toLowerCase() !== 'practice'
                    );

                    return (
                      <div
                        key={sess.id}
                        id={
                          lessonDoc.lessonCode
                            ? `student-lesson-card-${lessonDoc.lessonCode.toUpperCase()}`
                            : undefined
                        }
                        className={`hq-card p-5 transition-all ${
                          sessionStatus === 'Today' || sessionStatus === 'Live now'
                            ? 'border-2 border-[#8A1F31] ring-4 ring-[#8A1F31]/10'
                            : isRecentlyUpdated
                              ? 'border-2 border-[#2E8B57]'
                              : ''
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="space-y-2 min-w-0 flex-1">
                            {/* Top Badge Strip: Session #, Read-Only Session Status, Unit, Live Sync */}
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white text-xs font-extrabold tabular-nums">
                                Session #{sessionNumber}
                              </span>
                              <StatusChip
                                label={sessionStatus}
                                tone={
                                  sessionStatus === 'Completed'
                                    ? 'success'
                                    : sessionStatus === 'Today' || sessionStatus === 'Live now'
                                      ? 'crimson'
                                      : sessionStatus === 'Missed'
                                        ? 'danger'
                                        : 'gold'
                                }
                              />
                              <span className="text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3]">
                                {cleanedUnitTitle}
                              </span>
                              {lessonDoc.lessonCode && (
                                <span className="px-2 py-0.5 rounded bg-[#FFF2EC] dark:bg-white/10 border border-[#8A1F31]/20 font-mono text-[11px] font-bold text-[#8A1F31] dark:text-[#FFD23F]">
                                  {lessonDoc.lessonCode}
                                </span>
                              )}
                              {resolved.skill && (
                                <span className="px-2 py-0.5 rounded bg-[#FAF5F4] dark:bg-white/10 border border-[#EFE5E3] dark:border-white/15 text-[11px] font-semibold text-[#6E6468] dark:text-[#CFC3C7]">
                                  {resolved.skill}
                                </span>
                              )}
                              {sourceMode === 'customised' && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 text-[11px] font-bold">
                                  Customised for this class
                                </span>
                              )}
                              {isRecentlyUpdated && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-extrabold animate-pulse">
                                  <Sparkles className="w-3 h-3" />
                                  Updated just now
                                </span>
                              )}
                            </div>

                            {/* Lesson Title */}
                            <h3 className="text-base sm:text-lg font-extrabold text-[#1B1B1F] dark:text-white leading-snug">
                              {displayTitle}
                            </h3>

                            {/* Session Date & Time in Student's Local Time + Myanmar Time */}
                            <SessionLocalTimeDisplay
                              startAtUtc={sess.startAtUtc}
                              endAtUtc={sess.endAtUtc}
                              date={sess.date}
                              startTimeMmt={sess.startTimeMmt}
                              endTimeMmt={sess.endTimeMmt}
                              sourceTimeZone={sess.createdInTimeZone || schoolTimeZone}
                              targetTimeZone={userTimeZone}
                              schoolTimeZone={schoolTimeZone}
                              contextLabel="your time"
                              compactCalendar
                            />

                            {/* Lesson Goals / Can-Do Preview */}
                            {lessonGoals.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {lessonGoals.slice(0, 2).map((goal: string, gIdx: number) => (
                                  <span
                                    key={gIdx}
                                    className="inline-flex items-center gap-1 text-xs text-[#6E6468] dark:text-neutral-300 bg-[#FFF2EC]/60 dark:bg-white/5 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B]"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2E8B57] shrink-0" />
                                    <span className="truncate max-w-md">{goal}</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Available Now Chips */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {lessonAvailableChips.length > 0 ? (
                                <>
                                  <span className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400 mr-1">
                                    Available now:
                                  </span>
                                  {lessonAvailableChips.map((chip) => (
                                    <span
                                      key={chip}
                                      className="px-2.5 py-0.5 rounded-md bg-[#FFF2EC] dark:bg-[#292125] border border-[#8A1F31]/20 text-[11px] font-bold text-[#8A1F31] dark:text-[#FF9EB0]"
                                    >
                                      {chip}
                                    </span>
                                  ))}
                                </>
                              ) : (
                                <span className="text-xs text-[#6E6468] dark:text-neutral-400">
                                  {scheduledOpenMessage ||
                                    formatSessionOpenTimeForStudent(
                                      sess,
                                      'before class',
                                      userTimeZone
                                    )}
                                </span>
                              )}

                              {scheduledOpenMessage && lessonAvailableChips.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-2.5 py-0.5 rounded-md">
                                  <Clock className="w-3 h-3" />
                                  {lockedLaterBlocks.length} more item
                                  {lockedLaterBlocks.length !== 1 ? 's' : ''}: {scheduledOpenMessage}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Action Button: Open Lesson */}
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              data-open-lesson-btn="true"
                              onClick={() => {
                                setActiveStudioLessonContext({
                                  lesson: lessonDoc,
                                  session: resolved.session,
                                  classCohort: selectedCohort,
                                });
                                void recordActivity(
                                  'opened_lesson',
                                  `Opened lesson ${lessonDoc.lessonCode || lessonDoc.title}`,
                                  { lessonCode: lessonDoc.lessonCode }
                                );
                                if (!viewedStudioLessonIds.includes(lessonDoc.id)) {
                                  const next = [...viewedStudioLessonIds, lessonDoc.id];
                                  setViewedStudioLessonIds(next);
                                  try {
                                    localStorage.setItem(
                                      'hq_viewed_studio_lessons',
                                      JSON.stringify(next)
                                    );
                                  } catch {
                                    // ignore
                                  }
                                }
                              }}
                              className="hq-btn-primary text-xs"
                            >
                              <BookOpen className="w-4 h-4" />
                              Open lesson
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Fallback when the student has no scheduled class sessions yet: show published Content Studio lessons & units cleanly (read-only status) */
                <div className="space-y-4">
                  {publishedStudioLessons
                    .filter((l) => isSameLevel(l.levelId, cohortLevelId))
                    .sort((a, b) =>
                      compareEmpowerLessonCodes(
                        a.lessonCode || a.id,
                        b.lessonCode || b.id,
                        a.unitNumber,
                        b.unitNumber,
                        a.order,
                        b.order
                      )
                    )
                    .map((lesson) => {
                      const canonicalFallbackUnitTitle = getCanonicalEmpowerUnitTitle(
                        cohortLevelId,
                        lesson.unitNumber,
                        lesson.lessonCode
                      );
                      return (
                        <div
                          key={lesson.id}
                          className="hq-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3]">
                                {canonicalFallbackUnitTitle}
                              </span>
                              {lesson.lessonCode && (
                                <span className="px-2 py-0.5 rounded bg-[#FFF2EC] font-mono text-[11px] font-bold text-[#8A1F31]">
                                  {lesson.lessonCode}
                                </span>
                              )}
                              <StatusChip label="Available" tone="gold" />
                            </div>
                            <h3 className="font-bold text-base">{lesson.title}</h3>
                            {lesson.summary && (
                              <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                                {lesson.summary}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setActiveStudioLessonContext({
                                  lesson,
                                  classCohort: selectedCohort,
                                })
                              }
                              className="hq-btn-primary text-xs"
                            >
                              <BookOpen className="w-4 h-4" />
                              Open lesson
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          );
        })()}

        {/* EXAMS PORTAL (strictly gated by Owner examPortalMode setting) */}
        {activeTab === 'exams' && canStudentAccessExams && targetStudentId && (
          <StudentExamsWorkspace
            studentUid={targetStudentId}
            studentName={displayName}
            onPracticeWeakPoint={() => selectStudentTab('practice')}
            onOpenCountChange={setOpenExamsCount}
          />
        )}

        {/* TAB 2B: HOMEWORK ONLY (/app/homework) — Quizzes live strictly in Practice & Quizzes */}
        {activeTab === 'work' && (
          <StudentHomeworkWorkspace
            studentId={targetStudentId}
            studentName={displayName}
            guardianUid={linkedStudent?.guardianUid || effectiveProfile?.guardianUid || ''}
            isGuardian={isGuardian}
            hideHowToBox={!isGuardian}
            classes={classes}
            selectedClassId={activeClass?.id}
            onSelectClass={selectStudentClass}
            enrolledClassIds={enrolledClassIds}
            homeworkList={(() => {
              const byId = new Map<string, HomeworkAssignment>();
              for (const hw of homeworkList) {
                if (hw && hw.id) byId.set(hw.id, hw);
              }
              const existingTitles = new Set(
                Array.from(byId.values()).map((h) => `${h.classId}::${h.title.trim().toLowerCase()}`)
              );
              const defaultDue = new Date(Date.now() + 7 * 86_400_000).toISOString();
              for (const cl of classLessonsDocs) {
                for (const blk of cl.blocks || []) {
                  if (blk.type !== 'assignment' && blk.stageLabel !== 'Homework') continue;
                  if (blk.visibilityWindow === 'hidden') continue;
                  const title = (blk.title || `${cl.lessonCode} Homework`).trim();
                  const dedupKey = `${cl.classId}::${title.toLowerCase()}`;
                  if (existingTitles.has(dedupKey)) continue;
                  const synthId = `hw_cl_${cl.id}_${blk.id}`;
                  if (byId.has(synthId)) continue;
                  existingTitles.add(dedupKey);
                  byId.set(synthId, {
                    id: synthId,
                    classId: cl.classId,
                    className: cl.className,
                    levelId: cl.levelId,
                    sessionId: cl.sessionId,
                    lessonCode: cl.lessonCode,
                    lessonTitle: cl.title,
                    title,
                    instructions:
                      blk.body ||
                      blk.text ||
                      blk.prompt ||
                      `Complete the homework for ${cl.lessonCode}: ${cl.title}.`,
                    taskType: 'writing',
                    submissionTypes: ['text', 'file', 'link'],
                    attachments: blk.url
                      ? [
                          {
                            id: `att_${blk.id}`,
                            title,
                            kind: 'link',
                            url: blk.url,
                          },
                        ]
                      : [],
                    dueAt: blk.dueDateIso || defaultDue,
                    visibleFrom: null,
                    allowResubmit: true,
                    maxScore: blk.maxPoints || 20,
                    rubricType: 'writing',
                    status: 'published',
                    teacherIds: cl.teacherIds || [],
                    studentIds: cl.studentIds || [targetStudentId],
                    guardianIds: cl.guardianIds || [],
                    assignedStudentIds: blk.assignedStudentIds || [],
                    createdBy: cl.updatedByUid || 'teacher',
                    createdByName: cl.updatedByName || 'Teacher',
                    createdAt: cl.createdAt || new Date().toISOString(),
                    updatedAt: cl.updatedAt || new Date().toISOString(),
                  });
                }
              }
              for (const li of classLessonItems) {
                if (li.type !== 'Homework' || li.published === false || !li.classId) continue;
                const title = (li.title || 'Class Homework').trim();
                const dedupKey = `${li.classId}::${title.toLowerCase()}`;
                if (existingTitles.has(dedupKey)) continue;
                const synthId = `hw_li_${li.id}`;
                if (byId.has(synthId)) continue;
                existingTitles.add(dedupKey);
                const cls = classes.find((c) => c.id === li.classId);
                byId.set(synthId, {
                  id: synthId,
                  classId: li.classId,
                  className: cls?.name || 'Class',
                  levelId: li.levelId,
                  sessionId: li.sessionId,
                  lessonCode: li.lessonCode,
                  title,
                  instructions:
                    li.instructions || `Complete and submit "${title}".`,
                  taskType: 'writing',
                  submissionTypes: ['text', 'file', 'link'],
                  attachments: li.url
                    ? [
                        {
                          id: `att_${li.id}`,
                          title,
                          kind: 'link',
                          url: li.url,
                        },
                      ]
                    : [],
                  dueAt: li.dueDate || defaultDue,
                  visibleFrom: null,
                  allowResubmit: true,
                  maxScore: 20,
                  rubricType: 'writing',
                  status: 'published',
                  teacherIds: li.teacherIds || cls?.teacherIds || [],
                  studentIds: li.studentIds || cls?.studentIds || [targetStudentId],
                  guardianIds: cls?.guardianIds || [],
                  assignedStudentIds: li.assignedStudentIds || [],
                  createdBy: li.createdBy || 'teacher',
                  createdByName: 'Teacher',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                });
              }
              return Array.from(byId.values());
            })()}
            submissions={submissions}
            quizzes={levelLockedQuizzes}
            quizAttempts={canonicalQuizAttempts}
            userTimeZone={userTimeZone}
            schoolTimeZone={schoolTimeZone}
            onGoToPractice={() => selectStudentTab('practice')}
            onOpenLinkedQuiz={(quizId) => {
              const found =
                levelLockedQuizzes.find((q) => q.id === quizId) ||
                quizzes.find((q) => q.id === quizId);
              if (found) {
                openPracticeQuiz(found);
              } else {
                selectStudentTab('practice');
              }
            }}
            onUploadFile={async ({ classId, homeworkId, studentId: sid, file }) => {
              return uploadHomeworkFile({
                scope: 'submission',
                classId,
                homeworkId,
                studentId: sid,
                file,
              });
            }}
            onSubmitHomework={async ({
              homework,
              cohort,
              existingSubmission,
              draftSubmissionId,
              contentText,
              wordCount,
              linkUrl,
              attachmentUrl,
              attachmentName,
              attachmentMime,
              isLate,
            }) => {
              if (!effectiveProfile) return;
              if (useLocalDemo) {
                const now = new Date().toISOString();
                if (existingSubmission) {
                  setDemoData((prev) => ({
                    ...prev,
                    submissions: prev.submissions.map((s) =>
                      s.id === existingSubmission.id
                        ? {
                            ...s,
                            contentText,
                            wordCount,
                            linkUrl,
                            attachmentUrl,
                            attachmentName,
                            attachmentMime,
                            isLate,
                            submittedAt: now,
                            resubmittedAt: now,
                          }
                        : s
                    ),
                  }));
                } else {
                  const newSub: Submission = {
                    id: draftSubmissionId || `sub_hw_${Date.now()}`,
                    homeworkId: homework.id,
                    studentId: targetStudentId,
                    studentName: displayName,
                    guardianUid: linkedStudent?.guardianUid || effectiveProfile.guardianUid || '',
                    classId: cohort.id,
                    className: cohort.name,
                    levelId: cohort.levelId,
                    teacherIds: cohort.teacherIds || [],
                    assessmentType:
                      homework.taskType === 'speaking'
                        ? 'Speaking'
                        : homework.taskType === 'writing'
                          ? 'Writing'
                          : 'Homework',
                    title: homework.title,
                    lessonCode: homework.lessonCode,
                    contentText,
                    wordCount,
                    linkUrl,
                    attachmentUrl,
                    attachmentName,
                    attachmentMime,
                    isLate,
                    status: 'Submitted',
                    rubricType: homework.rubricType || 'none',
                    maxScore: homework.maxScore || 20,
                    submittedAt: now,
                  };
                  setDemoData((prev) => ({
                    ...prev,
                    submissions: [newSub, ...prev.submissions.filter((s) => s.id !== newSub.id)],
                  }));
                }
                return;
              }

              const hwSubId =
                existingSubmission?.id ||
                draftSubmissionId ||
                `sub_hw_${homework.id}_${effectiveProfile.uid}_${Date.now()}`;
              const hwPayload = {
                id: hwSubId,
                homeworkId: homework.id,
                studentId: effectiveProfile.uid,
                studentName: effectiveProfile.displayName,
                guardianUid: effectiveProfile.guardianUid || '',
                classId: cohort.id,
                className: cohort.name,
                levelId: cohort.levelId,
                teacherIds: cohort.teacherIds || [],
                assessmentType: (homework.taskType === 'speaking'
                  ? 'Speaking'
                  : homework.taskType === 'writing'
                    ? 'Writing'
                    : 'Homework') as SubmissionAssessmentType,
                title: homework.title,
                lessonCode: homework.lessonCode,
                contentText,
                wordCount,
                linkUrl,
                attachmentUrl,
                attachmentName,
                attachmentMime,
                isLate,
                rubricType: homework.rubricType || 'none',
                maxScore: homework.maxScore || 20,
              };
              const saveHwLocallyForQuota = () => {
                const nowIso = new Date().toISOString();
                const queued = enqueueStudentWork(effectiveProfile.uid, {
                  kind: 'submission',
                  id: hwSubId,
                  createdAt: nowIso,
                  payload: hwPayload,
                });
                setPendingWorkCount(queued.length);
                setQuotaSavedNotice(true);
                setSubmissions((prev) => [
                  { ...hwPayload, status: 'Submitted', submittedAt: nowIso },
                  ...prev.filter((s) => s.id !== hwSubId),
                ]);
              };
              if (isQuotaPaused()) {
                saveHwLocallyForQuota();
                return;
              }
              try {
                if (existingSubmission) {
                  await resubmitHomeworkSubmission({
                    submissionId: existingSubmission.id,
                    contentText,
                    wordCount,
                    linkUrl,
                    attachmentUrl,
                    attachmentName,
                    attachmentMime,
                    isLate,
                  });
                } else {
                  const savedHw = await createSubmission(hwPayload);
                  setSubmissions((prev) => [savedHw, ...prev.filter((s) => s.id !== savedHw.id)]);
                }
              } catch (err) {
                const queued = enqueueStudentWork(effectiveProfile.uid, {
                  kind: 'submission',
                  id: hwSubId,
                  createdAt: new Date().toISOString(),
                  payload: hwPayload,
                });
                setPendingWorkCount(queued.length);
                if (isFirestoreQuotaError(err)) {
                  markQuotaExceeded();
                  saveHwLocallyForQuota();
                } else {
                  logStudentSaveError(`submitHomework:${hwSubId}`, err);
                  throw err;
                }
              }
            }}
            onMarkFeedbackRead={async (submissionId) => {
              if (useLocalDemo) {
                const now = new Date().toISOString();
                setDemoData((prev) => ({
                  ...prev,
                  submissions: prev.submissions.map((s) =>
                    s.id === submissionId ? { ...s, feedbackReadAt: now } : s
                  ),
                }));
                return;
              }
              await markSubmissionFeedbackRead(submissionId);
            }}
          />
        )}

        {/* TAB 2C: GRADES, REPORT CARD & CERTIFICATE (Phase 2) */}
        {activeTab === 'grades' && (
          <div className="space-y-6">
            {/* Weighted Summary Banner */}
            <div className="hq-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF8FA3]">
                    CEFR {activeLevelId} Academic Standing
                    {activeClass?.startDate && activeClass?.endDate
                      ? ` · ${activeClass.startDate} → ${activeClass.endDate}`
                      : ''}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold">
                    Weighted Course Summary &amp; Official Certificate
                  </h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeReportCard && (
                    <button
                      type="button"
                      onClick={() => setViewingReport(activeReportCard)}
                      className="hq-btn-secondary text-xs"
                    >
                      <Printer className="w-4 h-4" />
                      Print A4 Report Card
                    </button>
                  )}
                  {activeCertificate && (
                    <button
                      type="button"
                      onClick={() => setViewingCert(activeCertificate)}
                      className="hq-btn-primary text-xs"
                    >
                      <Award className="w-4 h-4" />
                      Open Official Certificate
                    </button>
                  )}
                </div>
              </div>

              {/* 5 KPI Weighting Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 bg-[#FFF2EC]/50 dark:bg-white/5">
                  <div className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                    Continuous ({activeRubricConfig.weights.continuous}%)
                  </div>
                  <div className="text-2xl font-bold mt-1">
                    {gradeSummary.continuousPct !== null ? `${gradeSummary.continuousPct}%` : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 bg-[#FFF2EC]/50 dark:bg-white/5">
                  <div className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                    Progress Tests ({activeRubricConfig.weights.progressTests}%)
                  </div>
                  <div className="text-2xl font-bold mt-1">
                    {gradeSummary.progressTestsPct !== null ? `${gradeSummary.progressTestsPct}%` : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 bg-[#FFF2EC]/50 dark:bg-white/5">
                  <div className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                    Midterm ({activeRubricConfig.weights.midterm}%)
                  </div>
                  <div className="text-2xl font-bold mt-1">
                    {gradeSummary.midtermPct !== null ? `${gradeSummary.midtermPct}%` : '—'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 bg-[#FFF2EC]/50 dark:bg-white/5">
                  <div className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                    Final Exam ({activeRubricConfig.weights.final}%)
                  </div>
                  <div className="text-2xl font-bold mt-1">
                    {gradeSummary.finalPct !== null ? `${gradeSummary.finalPct}%` : '—'}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-2xl border border-[#8A1F31] ring-2 ring-[#8A1F31]/15 p-3.5 bg-[#8A1F31] text-white">
                  <div className="text-[11px] font-bold text-[#FFD23F]">Weighted Total</div>
                  <div className="text-2xl font-bold mt-1">{gradeSummary.weightedTotalPct}%</div>
                  <div className="text-[11px] font-bold opacity-90">{gradeSummary.gradeLabel}</div>
                </div>
              </div>

              {/* Certificate Unlock Status */}
              <div
                className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                  activeCertificate || gradeSummary.certificateEligible
                    ? 'border-[#2E8B57] bg-[#2E8B57]/12'
                    : 'border-[#1B1B1F]/15 dark:border-white/15 bg-[#FFF2EC]/40 dark:bg-white/5'
                }`}
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck
                    className={`w-6 h-6 shrink-0 mt-0.5 ${
                      activeCertificate || gradeSummary.certificateEligible
                        ? 'text-[#2E8B57]'
                        : 'text-[#6E6468]'
                    }`}
                  />
                  <div className="space-y-0.5">
                    <div className="font-bold text-sm">
                      {activeCertificate
                        ? `Certificate Unlocked & Issued (${activeCertificate.id})`
                        : gradeSummary.certificateEligible
                          ? 'Certificate Requirements Met! Awaiting Teacher Issue'
                          : 'Certificate of Completion Unlock Checklist'}
                    </div>
                    <p className="text-xs text-[#6E6468] dark:text-neutral-300">
                      Requires Weighted Total ≥ {activeRubricConfig.passMarkPct}% ({gradeSummary.weightedTotalPct}%),
                      Final Exam marked ({gradeSummary.finalMarked ? 'Done ✓' : 'Pending'}), and Attendance ≥{' '}
                      {activeRubricConfig.minAttendancePct}% ({gradeSummary.attendancePct}%).
                    </p>
                  </div>
                </div>
                {activeCertificate && (
                  <button
                    type="button"
                    onClick={() => setViewingCert(activeCertificate)}
                    className="hq-btn-primary text-xs"
                  >
                    <Award className="w-4 h-4" />
                    View &amp; Print A4 Certificate
                  </button>
                )}
              </div>
            </div>

            {/* Detailed Marks List */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 hq-card p-5 space-y-3">
                <h3 className="font-bold text-base">Recorded Scores &amp; Exams ({grades.length})</h3>
                {grades.length === 0 ? (
                  <p className="text-sm text-[#6E6468] dark:text-neutral-400">
                    Your quiz marks, writing/speaking rubrics, and exam scores will appear here.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {[...grades]
                      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
                      .map((g) => {
                        const tone = getScoreTone(g.scorePct);
                        return (
                          <div
                            key={g.id}
                            className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <StatusChip label={g.assessmentType} tone="neutral" className="text-[10px] py-0 px-2" />
                                  <span className="font-bold text-sm truncate">{g.title}</span>
                                </div>
                              </div>
                              <StatusChip
                                label={`${g.score}/${g.maxScore} (${g.scorePct}%)`}
                                tone={tone === 'green' ? 'success' : tone === 'gold' ? 'warning' : 'danger'}
                              />
                            </div>
                            {g.skillBreakdown && (
                              <p className="text-[11px] text-[#6E6468] dark:text-neutral-400">
                                5 Skills (/20): Listening {g.skillBreakdown.listening} · Reading{' '}
                                {g.skillBreakdown.reading} · Grammar {g.skillBreakdown.grammar} ·
                                Vocabulary {g.skillBreakdown.vocabulary} · Speaking{' '}
                                {g.skillBreakdown.speaking}
                              </p>
                            )}
                            {g.feedback && (
                              <p className="text-xs text-[#6E6468] dark:text-neutral-300 italic">
                                “{g.feedback}”
                              </p>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* CEFR Can-Do Checklist */}
              <div className="lg:col-span-5 hq-card p-5 space-y-3">
                <h3 className="font-bold text-base">
                  CEFR {activeLevelId} Can-Do Milestones
                </h3>
                <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                  Skills checked off by your teacher on your Heinfinity Report Card:
                </p>
                <div className="space-y-2">
                  {activeRubricConfig.canDoStatements.map((stmt, idx) => {
                    const achieved = activeReportCard?.achievedCanDos?.includes(stmt);
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl border p-3 text-xs flex items-start gap-2.5 ${
                          achieved
                            ? 'border-[#2E8B57]/50 bg-[#2E8B57]/10'
                            : 'border-[#1B1B1F]/10 dark:border-white/10'
                        }`}
                      >
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            achieved ? 'text-[#2E8B57]' : 'text-[#6E6468]/40'
                          }`}
                        />
                        <span className="font-medium">{stmt}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2D: INVOICES, MYANMAR PAYMENT PROOF & RECEIPTS (Phase 3) */}
        {activeTab === 'invoices' && (
          <div className="space-y-6">
            {/* Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="hq-card p-5">
                <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                  Outstanding Balance (MMK)
                </div>
                <div
                  className={`font-heading text-2xl mt-1 tabular-nums ${
                    outstandingBalanceMmk > 0
                      ? 'text-[#C4342D]'
                      : 'text-[#2E8B57]'
                  }`}
                >
                  {formatMmk(outstandingBalanceMmk)}
                </div>
                <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                  {unpaidInvoicesCount} unpaid/open invoice{unpaidInvoicesCount !== 1 ? 's' : ''}
                </div>
              </div>
              <div className="hq-card p-5">
                <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                  Total Verified Paid (MMK)
                </div>
                <div className="font-heading text-2xl mt-1 tabular-nums text-[#2E8B57]">
                  {formatMmk(totalPaidMmk)}
                </div>
                <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                  Official receipts available for printing
                </div>
              </div>
              <div className="hq-card p-5">
                <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400 flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-[#8A1F31]" />
                  Store Credit Balance
                </div>
                <div className="font-heading text-2xl mt-1 tabular-nums text-[#8A1F31] dark:text-[#E0596F]">
                  {formatMmk(activeCreditMmk)}
                </div>
                <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                  {activeCreditMmk > 0
                    ? 'Ask Admin to apply to your next invoice'
                    : 'No active store credit'}
                </div>
              </div>
            </div>

            {/* Invoices List */}
            <div className="hq-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                    Myanmar MMK Tuition Invoices
                  </p>
                  <h2 className="text-xl font-semibold">My Invoices ({invoices.length})</h2>
                </div>
                <span className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                  KBZPay · WavePay · AYA · CB · UAB · Bank Transfer
                </span>
              </div>

              {invoices.length === 0 ? (
                <p className="text-sm text-[#6E6468] dark:text-neutral-400">
                  No invoices have been issued for this account yet.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {[...invoices]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .map((inv) => {
                      const effectiveStatus = getEffectiveInvoiceStatus(inv);
                      const daysOver = getInvoiceDaysOverdue(inv);
                      const balanceDue = Math.max(0, inv.totalMmk - inv.paidAmountMmk);
                      const canPay =
                        !isGuardian &&
                        ['Unpaid', 'Overdue', 'Partially paid'].includes(effectiveStatus) &&
                        balanceDue > 0;
                      const invPayments = payments.filter((p) => p.invoiceId === inv.id);
                      const latestRejected = invPayments.find((p) => p.status === 'Rejected');

                      return (
                        <div
                          key={inv.id}
                          className={`rounded-2xl border p-4 space-y-3 ${
                            effectiveStatus === 'Overdue'
                              ? 'border-[#C4342D] bg-[#C4342D]/5'
                              : 'border-[#1B1B1F]/20 dark:border-white/15 bg-[#FFF2EC]/40 dark:bg-[#181417]'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-[#8A1F31] dark:text-[#E0596F]">
                                  {inv.invoiceNumber}
                                </span>
                                <StatusChip label={effectiveStatus} />
                                {daysOver > 0 && (
                                  <StatusChip label={`${daysOver}d overdue`} tone="danger" />
                                )}
                                {inv.levelId && <StatusChip label={inv.levelId} tone="neutral" />}
                              </div>
                              <div className="font-semibold text-sm sm:text-base">
                                {inv.className || inv.courseTitle || 'Tuition Invoice'}
                              </div>
                              <div className="text-xs text-[#6E6468] dark:text-neutral-400 tabular-nums">
                                {inv.pricePlan ? `${inv.pricePlan} · ` : ''}
                                Due: <strong>{inv.dueDate}</strong>
                                {inv.receiptNumber ? ` · Receipt: ${inv.receiptNumber}` : ''}
                              </div>
                            </div>

                            <div className="text-left sm:text-right tabular-nums">
                              <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                                Total: <strong>{formatMmk(inv.totalMmk)}</strong>
                              </div>
                              {inv.paidAmountMmk > 0 && (
                                <div className="text-xs text-[#2E8B57] font-bold">
                                  Paid: {formatMmk(inv.paidAmountMmk)}
                                </div>
                              )}
                              {balanceDue > 0 && (
                                <div className="font-heading text-lg text-[#8A1F31] dark:text-[#E0596F]">
                                  Due: {formatMmk(balanceDue)}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Breakdown line if discount/credit applied */}
                          {(inv.discountMmk > 0 || (inv.creditAppliedMmk || 0) > 0) && (
                            <div className="text-xs text-[#6E6468] dark:text-neutral-300 flex flex-wrap gap-3 tabular-nums">
                              <span>Subtotal: {formatMmk(inv.subtotalMmk)}</span>
                              {inv.discountMmk > 0 && (
                                <span className="text-[#2E8B57] font-semibold">
                                  Discount{inv.couponCode ? ` (${inv.couponCode})` : ''}: −{formatMmk(inv.discountMmk)}
                                </span>
                              )}
                              {(inv.creditAppliedMmk || 0) > 0 && (
                                <span className="text-[#2E8B57] font-semibold">
                                  Store Credit: −{formatMmk(inv.creditAppliedMmk || 0)}
                                </span>
                              )}
                            </div>
                          )}

                          {latestRejected && effectiveStatus !== 'Proof submitted' && (
                            <div className="rounded-xl border border-[#C4342D]/50 bg-[#C4342D]/10 px-3 py-2 text-xs text-[#9E1F19] dark:text-[#FF948E]">
                              <strong>Previous proof rejected:</strong> {latestRejected.rejectionReason || 'Please re-upload a clear screenshot and transaction ID.'}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                            <span className="text-[11px] text-[#6E6468] dark:text-neutral-400">
                              Issued {formatMyanmarDate(inv.createdAt)}
                              {inv.notes ? ` · ${inv.notes}` : ''}
                              {invPayments.some((p) => p.source === 'staff' && p.status === 'Verified') && (
                                <strong className="ml-1.5 text-[#2E8B57]">
                                  · Paid · recorded by Teacher Hein
                                </strong>
                              )}
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              {canPay && (
                                <button
                                  type="button"
                                  onClick={() => setPayingInvoice(inv)}
                                  className="hq-btn-primary text-xs"
                                >
                                  <Upload className="w-4 h-4" />
                                  Pay / Upload Proof
                                </button>
                              )}
                              {!isGuardian &&
                                (inv.status === 'Paid' || inv.status === 'Partially paid') &&
                                invPayments.some((p) => p.status === 'Verified') && (
                                  <label className="hq-btn-ghost text-xs cursor-pointer">
                                    <Upload className="w-3.5 h-3.5" />
                                    {uploadingExtraProofPayId === inv.id
                                      ? 'Uploading...'
                                      : 'Add my payment screenshot'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      disabled={uploadingExtraProofPayId === inv.id}
                                      onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        e.target.value = '';
                                        if (!file || !effectiveProfile) return;
                                        const verifiedPay = invPayments.find(
                                          (p) => p.status === 'Verified'
                                        );
                                        if (!verifiedPay) return;
                                        setUploadingExtraProofPayId(inv.id);
                                        try {
                                          const url = await uploadPaymentProofFile(
                                            file,
                                            effectiveProfile.uid,
                                            verifiedPay.id
                                          );
                                          await attachStudentScreenshotToExistingPayment({
                                            payment: verifiedPay,
                                            newProofUrls: [url],
                                          });
                                          setPaymentBanner(
                                            `Attached your payment screenshot to ${inv.invoiceNumber} (${verifiedPay.receiptNumber || 'Verified payment'}).`
                                          );
                                        } catch (err) {
                                          setPaymentBanner(
                                            err instanceof Error
                                              ? err.message
                                              : 'Failed to attach payment screenshot.'
                                          );
                                        } finally {
                                          setUploadingExtraProofPayId(null);
                                        }
                                      }}
                                    />
                                  </label>
                                )}
                              {effectiveStatus === 'Proof submitted' && (
                                <span className="text-xs font-bold text-[#8A1F31] dark:text-[#E0596F]">
                                  Proof submitted — awaiting verification
                                </span>
                              )}
                              {(inv.paidAmountMmk > 0 || inv.status === 'Paid') && (
                                <button
                                  type="button"
                                  onClick={() => setViewingReceipt(inv)}
                                  className="hq-btn-secondary text-xs"
                                >
                                  <Printer className="w-4 h-4" />
                                  Receipt PDF
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Payment Proof Submissions History */}
            {payments.length > 0 && (
              <div className="hq-card p-5 sm:p-6 space-y-3">
                <h3 className="text-lg font-semibold">
                  Submitted Payment Proofs ({payments.length})
                </h3>
                <div className="space-y-2.5">
                  {[...payments]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#1F1A1D]"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#8A1F31] dark:text-[#E0596F]">
                              {p.invoiceNumber}
                            </span>
                            <StatusChip label={p.status} />
                            <span className="font-semibold text-sm tabular-nums">
                              {formatMmk(p.amountMmk)}
                            </span>
                          </div>
                          <div className="text-xs text-[#6E6468] dark:text-neutral-400 tabular-nums">
                            {p.method} · TxID: <strong className="font-mono">{p.transactionId}</strong> · Paid {p.paymentDate}
                          </div>
                          {p.status === 'Rejected' && p.rejectionReason && (
                            <div className="text-xs text-[#C4342D] font-semibold">
                              Rejection note: {p.rejectionReason}
                            </div>
                          )}
                        </div>
                        {p.receiptNumber && (
                          <span className="font-mono text-xs font-bold text-[#2E8B57]">
                            {p.receiptNumber}
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ATTENDANCE */}
        {activeTab === 'attendance' && (
          <div className="space-y-5">
            <div className="hq-card p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold">My Attendance Record</h2>
                <p className="text-xs sm:text-sm text-[#6E6468] dark:text-neutral-400">
                  Pressing &quot;Join class&quot; from 15 min before to 10 min after start logs <strong>Present</strong>; after 10 min logs <strong>Late</strong>.
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold text-[#6E6468] dark:text-neutral-400">Overall Rate</div>
                <div className="font-heading text-3xl text-[#2E8B57] tabular-nums">
                  {honestAttendanceRate !== null ? `${honestAttendanceRate}%` : '—'}
                </div>
              </div>
            </div>

            {pastAttendance.length === 0 ? (
              <div className="hq-card p-6 text-sm text-[#6E6468] dark:text-neutral-400">
                No attendance records yet. Join your next live class to log attendance automatically.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block hq-card overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#FFF2EC] dark:bg-[#181417] border-t border-[#EFE5E3] dark:border-[#2E272B] dark:border-[#363642] text-xs font-semibold">
                      <tr>
                        <th className="px-4 py-3">Date (MMT)</th>
                        <th className="px-4 py-3">Class</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Recorded By</th>
                        <th className="px-4 py-3">Teacher Confirmed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1B1B1F]/12 dark:divide-white/10">
                      {[...pastAttendance]
                        .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))
                        .map((rec) => (
                          <tr key={rec.id} className="hover:bg-[#FFF2EC]/40 dark:hover:bg-white/5">
                            <td className="px-4 py-3 font-mono font-semibold tabular-nums">{rec.sessionDate}</td>
                            <td className="px-4 py-3 font-bold">{rec.className || rec.classId}</td>
                            <td className="px-4 py-3">
                              <StatusChip label={rec.status} />
                            </td>
                            <td className="px-4 py-3 text-xs text-[#6E6468] dark:text-neutral-400">
                              {rec.source === 'auto-join' ? 'Auto Join-Class' : 'Teacher Update'}
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold">
                              {rec.confirmedByTeacher ? 'Confirmed' : 'Awaiting confirmation'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden space-y-3">
                  {[...pastAttendance]
                    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))
                    .map((rec) => (
                      <div key={rec.id} className="hq-card p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-sm">{rec.className || rec.classId}</div>
                          <div className="text-xs text-[#6E6468] dark:text-neutral-400 tabular-nums mt-0.5">
                            {rec.sessionDate} · {rec.confirmedByTeacher ? 'Confirmed' : 'Auto check-in'}
                          </div>
                        </div>
                        <StatusChip label={rec.status} />
                      </div>
                    ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: JOIN CLASS & PROFILE */}
        {activeTab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Profile Details */}
            <div className="hq-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  {isGuardian ? 'Linked Student Profile' : 'My Student Profile'}
                </h2>
                <StatusChip label={linkedStudent?.referralCode || 'HEIN2026'} tone="gold" />
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Full Name</label>
                  <input
                    type="text"
                    value={isGuardian ? linkedStudent?.displayName || '' : editName}
                    onChange={(e) => setEditName(e.target.value)}
                    disabled={isGuardian}
                    className="hq-input"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Google Email</label>
                  <input
                    type="email"
                    value={linkedStudent?.email || effectiveProfile?.email || ''}
                    disabled
                    className="hq-input opacity-70"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Phone / Telegram</label>
                    <input
                      type="text"
                      value={isGuardian ? linkedStudent?.phoneTelegram || '' : editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      disabled={isGuardian}
                      placeholder="09xxxxxxxxx or @handle"
                      className="hq-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">City</label>
                    <input
                      type="text"
                      value={isGuardian ? linkedStudent?.city || 'Yangon' : editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      disabled={isGuardian}
                      placeholder="Yangon, Bangkok, Tokyo, New York..."
                      list="hq-myanmar-cities-list"
                      className="hq-input"
                    />
                    <datalist id="hq-myanmar-cities-list">
                      {MYANMAR_CITIES.map((city) => (
                        <option key={city} value={city} />
                      ))}
                    </datalist>
                  </div>
                </div>
                {!isGuardian && (
                  <CountryTimeZoneSelector
                    value={editLocation}
                    onChange={(next) => {
                      setEditLocation(next);
                      setEditCity(getCityLabelForTimeZone(next.timeZone));
                    }}
                    label="Country & time zone"
                  />
                )}
                <div>
                  <label className="block text-xs font-bold mb-1">Age Group</label>
                  <select
                    value={isGuardian ? linkedStudent?.ageGroup || 'Adult (18+)' : editAgeGroup}
                    onChange={(e) => setEditAgeGroup(e.target.value)}
                    disabled={isGuardian}
                    className="hq-input"
                  >
                    <option value="Kids (Under 13)">Kids (Under 13)</option>
                    <option value="Teen (13-17)">Teen (13–17)</option>
                    <option value="Adult (18+)">Adult (18+)</option>
                  </select>
                </div>

                {!isGuardian && (
                  <div className="pt-2 flex items-center gap-3">
                    <button type="submit" className="hq-btn-primary">
                      Save Profile
                    </button>
                    {profileSavedMsg && (
                      <span className="text-xs font-bold text-[#2E8B57]">{profileSavedMsg}</span>
                    )}
                  </div>
                )}
              </form>
            </div>

            {/* Right Column: Join Class with Code + Privacy Data Deletion */}
            <div className="space-y-6">
              {!isGuardian && (
                <div className="hq-card p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-[#8A1F31]" />
                    <h2 className="text-lg font-semibold">Join Another Class</h2>
                  </div>
                  <p className="text-xs sm:text-sm text-[#6E6468] dark:text-neutral-300">
                    Enter a class join code from Teacher Hein (e.g. <code className="font-mono font-bold">B2-K7Q-4M9P</code>).
                  </p>
                  <form onSubmit={handleJoinWithCode} className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <KeyRound className="w-4 h-4 text-[#9A8F93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(formatJoinCodeInput(e.target.value))}
                        placeholder={t('landing.joinCodePlaceholder')}
                        autoComplete="off"
                        spellCheck={false}
                        className="hq-input hq-input-with-icon font-mono uppercase tracking-wider"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!isJoinCodeComplete(joinCodeInput) || joiningCode}
                      className="hq-btn-secondary w-full sm:w-auto disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {joiningCode ? t('landing.joiningClass') : t('landing.joinClassBtn')}
                    </button>
                  </form>
                  {joinStatusMsg && (
                    <div
                      className={`text-xs font-bold px-3 py-2.5 rounded-xl border flex items-center gap-2 ${
                        joinStatusMsg.type === 'ok'
                          ? 'bg-[#2E8B57]/15 border-[#2E8B57] text-[#1E633D] dark:text-[#7BE0A8]'
                          : 'bg-[#C4342D]/10 border-[#C4342D] text-[#C4342D]'
                      }`}
                    >
                      {joinStatusMsg.type === 'ok' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      {joinStatusMsg.text}
                    </div>
                  )}
                </div>
              )}

              {/* Privacy & Delete My Data Request (Section N) */}
              {!isGuardian && (
                <div className="hq-card p-6 space-y-3">
                  <div className="flex items-center gap-2 text-[#8A1F31] dark:text-[#E0596F]">
                    <Shield className="w-5 h-5" />
                    <h2 className="text-base font-semibold">Privacy & Data Control</h2>
                  </div>
                  <p className="text-xs text-[#6E6468] dark:text-neutral-300">
                    Your account only stores minimum learning details. You can request removal of your personal data at any time.
                  </p>
                  {deleteRequested ? (
                    <div className="text-xs font-bold text-[#2E8B57] bg-[#2E8B57]/15 border border-[#2E8B57] rounded-xl p-3">
                      Your data deletion request has been logged for Teacher Hein to process.
                    </div>
                  ) : (
                    <form onSubmit={handleDeletionRequest} className="space-y-2">
                      <input
                        type="text"
                        value={deleteReason}
                        onChange={(e) => setDeleteReason(e.target.value)}
                        placeholder="Optional note (e.g. completed course)"
                        className="hq-input text-xs"
                      />
                      <button type="submit" className="hq-btn-ghost text-xs text-[#C4342D] border-[#C4342D]">
                        <Trash2 className="w-3.5 h-3.5" />
                        Request &quot;Delete My Data&quot;
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PHASE 4: STUDENT / GUARDIAN SCHEDULE, MYANMAR HOLIDAYS & MAKE-UP REQUESTS */}
        {activeTab === 'schedule' && effectiveProfile && (
          <CalendarWorkspace
            mode={isGuardian ? 'guardian' : 'student'}
            currentUser={linkedStudent || effectiveProfile}
            classes={classes}
            sessions={scheduleSessions}
            trialSlots={[]}
            rescheduleRequests={rescheduleRequests}
            holidays={publicSiteConfig.holidays}
            attendance={attendance}
            lessonItems={lessonItems}
            classLessons={classLessonsDocs}
            publishedStudioLessons={publishedStudioLessons}
            completedLessonSet={completedLessonSet}
            selectedClassId={selectedClassId}
            onSelectClass={(classId) => {
              if (classId && classId !== 'all') {
                selectStudentClass(classId);
              }
            }}
            onOpenLesson={(sess) => {
              const resolved = getSessionLesson(sess.classId, sess.id, sessionResolverCtx);
              if (resolved) {
                setActiveStudioLessonContext({
                  lesson: resolved.lessonDoc,
                  session: resolved.session,
                  classCohort: classes.find((c) => c.id === sess.classId),
                });
                void recordActivity(
                  'opened_lesson',
                  `Opened lesson ${resolved.lessonDoc.lessonCode || resolved.lessonDoc.title}`,
                  { lessonCode: resolved.lessonDoc.lessonCode }
                );
              } else {
                if (sess.classId) selectStudentClass(sess.classId);
                selectStudentTab('lessons');
              }
            }}
            onJoinLiveClass={(sess) => {
              void handleJoinSession(sess);
            }}
            schoolTimeZone={schoolTimeZone}
            displayTimeZone={userTimeZone}
            isDemoSandbox={useLocalDemo}
            onDemoAddReschedule={(req) =>
              setDemoData((prev) => ({
                ...prev,
                rescheduleRequests: [req, ...prev.rescheduleRequests],
              }))
            }
            onToast={(msg) => setJoinBanner(msg)}
          />
        )}

        {/* PHASE 4: STUDENT / GUARDIAN ANNOUNCEMENTS & DIRECT MESSAGES */}
        {activeTab === 'comms' && effectiveProfile && (
          <CommunicationWorkspace
            mode={isGuardian ? 'guardian' : 'student'}
            currentUser={effectiveProfile}
            announcements={announcements.filter((a) => {
              if (a.targetScope === 'all') return true;
              if (a.targetScope === 'level') return Boolean(a.targetLevelId && myLevelIds.includes(a.targetLevelId));
              if (a.targetScope === 'class') return Boolean(a.targetClassId && classes.some((c) => c.id === a.targetClassId));
              if (a.targetScope === 'individual') return a.targetStudentId === targetStudentId;
              return false;
            })}
            messages={messages}
            classes={classes}
            isDemoSandbox={useLocalDemo}
            onDemoMarkAnnRead={(annId, uid) =>
              setDemoData((prev) => ({
                ...prev,
                announcements: prev.announcements.map((a) =>
                  a.id === annId && !a.readBy.includes(uid)
                    ? { ...a, readBy: [...a.readBy, uid] }
                    : a
                ),
              }))
            }
            onDemoAddMessage={(msg) =>
              setDemoData((prev) => ({ ...prev, messages: [...prev.messages, msg] }))
            }
            onToast={(msg) => setJoinBanner(msg)}
          />
        )}
        </SectionErrorBoundary>
      </div>

      {/* Interactive Lesson & Practice Website Auto-Tracking Modal */}
      {activeLesson && (
        <LessonViewerModal
          lesson={activeLesson}
          studentName={displayName}
          classNameLabel={activeClass?.name || `Level ${activeLesson.levelId}`}
          allowedDomains={allowedDomains}
          onClose={() => setActiveLesson(null)}
          onPracticeProgress={handleSavePracticeProgress}
          readOnly={isGuardian}
        />
      )}

      {/* Phase 2 & Part 5B: Interactive Quiz & Test Runner Modal */}
      {activeQuiz && (
        <QuizRunnerModal
          key={`${activeQuiz.id}_${activeQuizDrawNonce}`}
          quiz={activeQuiz}
          classId={activeClass?.id}
          classDefaultSpeakingMode={activeClass?.defaultSpeakingMode}
          studentSeed={targetStudentId}
          onClose={() => {
            setActiveQuiz(null);
            setActiveQuizSource(null);
          }}
          onSubmitAttempt={async (res) => {
            await handleQuizAttemptSubmit(activeQuiz, res);
            if (activeQuizSource && activeQuizSource.id === activeQuiz.id) {
              const seenNow =
                res.questionIds && res.questionIds.length > 0
                  ? res.questionIds
                  : res.answers.map((a) => a.questionId);
              const wrongNow = res.answers
                .filter((a) => !a.isCorrect && !a.needsTeacherReview && !a.skipped)
                .map((a) => a.questionId);
              const rightNow = new Set(
                res.answers
                  .filter((a) => a.isCorrect && !a.needsTeacherReview && !a.skipped)
                  .map((a) => a.questionId)
              );
              setSessionSeenIdsByQuiz((prev) => ({
                ...prev,
                [activeQuizSource.id]: Array.from(
                  new Set([...(prev[activeQuizSource.id] || []), ...seenNow])
                ),
              }));
              setSessionWrongIdsByQuiz((prev) => ({
                ...prev,
                [activeQuizSource.id]: Array.from(
                  new Set([
                    ...(prev[activeQuizSource.id] || []).filter((id) => !rightNow.has(id)),
                    ...wrongNow,
                  ])
                ),
              }));
            }
          }}
          onRebuildForTryAgain={(lastResult) => {
            if (!activeQuizSource || activeQuizSource.id !== activeQuiz.id) return false;
            const seenNow =
              lastResult.questionIds && lastResult.questionIds.length > 0
                ? lastResult.questionIds
                : lastResult.answers.map((a) => a.questionId);
            const wrongNow = lastResult.answers
              .filter((a) => !a.isCorrect && !a.needsTeacherReview && !a.skipped)
              .map((a) => a.questionId);
            const rightNow = new Set(
              lastResult.answers
                .filter((a) => a.isCorrect && !a.needsTeacherReview && !a.skipped)
                .map((a) => a.questionId)
            );
            const mergedSeen = Array.from(
              new Set([...(sessionSeenIdsByQuiz[activeQuizSource.id] || []), ...seenNow])
            );
            const mergedWrong = Array.from(
              new Set([
                ...(sessionWrongIdsByQuiz[activeQuizSource.id] || []).filter(
                  (id) => !rightNow.has(id)
                ),
                ...wrongNow,
              ])
            );
            if (activeQuizSource.practiceKind === 'unit_review') {
              const drawn = buildUnitReviewAttemptQuiz({
                quiz: activeQuizSource,
                attempts: canonicalQuizAttempts,
                studentId: targetStudentId,
                classId: activeClass?.id,
                classDefaultSpeakingMode: activeClass?.defaultSpeakingMode,
                extraSeenQuestionIds: mergedSeen,
                extraWrongQuestionIds: mergedWrong,
              });
              setActiveQuiz(
                stripQuizKeysForStudent({
                  ...drawn.quiz,
                  mode: drawn.quiz.mode || 'practice',
                  displayMode: drawn.quiz.displayMode || 'one_per_page',
                })
              );
              setActiveQuizDrawNonce((n) => n + 1);
              return true;
            }
            const drawn = buildLessonPracticeAttemptQuiz({
              quiz: activeQuizSource,
              questionBank: levelLockedQuestionBank,
              attempts: canonicalQuizAttempts,
              studentId: targetStudentId,
              classId: activeClass?.id,
              classDefaultSpeakingMode: activeClass?.defaultSpeakingMode,
              extraSeenQuestionIds: mergedSeen,
              extraWrongQuestionIds: mergedWrong,
            });
            if (drawn.poolCount <= LESSON_PRACTICE_ATTEMPT_SIZE) return false;
            setActiveQuiz(
              stripQuizKeysForStudent({
                ...drawn.quiz,
                mode: drawn.quiz.mode || 'practice',
                displayMode: drawn.quiz.displayMode || 'one_per_page',
              })
            );
            setActiveQuizDrawNonce((n) => n + 1);
            return true;
          }}
        />
      )}

      {/* Part 6A & Part B: Published Interactive Lesson Modal (with Session Stage Visibility, Read-Only Status, and In-Lesson Homework Submission) */}
      {(activeStudioLessonContext || activeStudioLesson) && (() => {
        const ctxLesson = activeStudioLessonContext?.lesson || activeStudioLesson!;
        const ctxSession = activeStudioLessonContext?.session;
        const ctxClass =
          activeStudioLessonContext?.classCohort ||
          classes.find((c) => c.levelId === ctxLesson.levelId) ||
          activeClass;
        const ctxResolved = ctxSession
          ? getSessionLesson(ctxSession.classId, ctxSession.id, sessionResolverCtx)
          : null;
        const ctxStage = getCurrentSessionStage(ctxSession, Date.now(), schoolTimeZone);

        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-5">
            <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
                    Heinfinity English · {ctxClass?.name || `Level ${ctxLesson.levelId}`}
                  </span>
                  {ctxLesson.lessonCode && (
                    <span className="px-2 py-0.5 rounded bg-[#FFF2EC] font-mono text-[11px] font-bold text-[#8A1F31]">
                      {ctxLesson.lessonCode}
                    </span>
                  )}
                  {ctxResolved && (
                    <StatusChip
                      label={ctxResolved.sessionStatus}
                      tone={
                        ctxResolved.sessionStatus === 'Completed'
                          ? 'success'
                          : ctxResolved.sessionStatus === 'Today' ||
                              ctxResolved.sessionStatus === 'Live now'
                            ? 'crimson'
                            : ctxResolved.sessionStatus === 'Missed'
                              ? 'danger'
                              : 'gold'
                      }
                    />
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStudioLessonContext(null);
                      setActiveStudioLesson(null);
                    }}
                    className="hq-btn-secondary text-xs"
                  >
                    Close lesson
                  </button>
                </div>
              </div>
              <LessonBlockStudentView
                lesson={{
                  ...ctxLesson,
                  blocks: (ctxLesson.blocks || []).filter(
                    (blk) =>
                      blk.type !== 'quiz' &&
                      !blk.id.startsWith('blk_prac_') &&
                      blk.stageLabel !== 'Practice'
                  ),
                }}
                quizzes={levelLockedQuizzes}
                studentName={displayName}
                studentUid={targetStudentId}
                classNameLabel={ctxClass?.name || `Level ${ctxLesson.levelId}`}
                allowedDomains={allowedDomains}
                session={ctxSession}
                sessionStage={ctxStage}
                studentTimeZone={userTimeZone}
                schoolTimeZone={schoolTimeZone}
                onLaunchQuiz={(qz) => {
                  setActiveStudioLessonContext(null);
                  setActiveStudioLesson(null);
                  openPracticeQuiz(qz);
                }}
                onPracticeProgress={handleSavePracticeProgress}
                onSubmitHomework={
                  !isGuardian && effectiveProfile
                    ? async (block, { content: responseText, attachmentUrl: linkUrl, draftSubmissionId }) => {
                        const targetCls = ctxClass || activeClass;
                        const resolvedBlockSubId =
                          draftSubmissionId ||
                          `sub_blk_${ctxLesson.id}_${block.id}_${effectiveProfile.uid}_${Date.now()}`;
                        const blockSubPayload = {
                          id: resolvedBlockSubId,
                          studentId: effectiveProfile.uid,
                          studentName: effectiveProfile.displayName,
                          guardianUid: effectiveProfile.guardianUid || '',
                          classId: targetCls?.id || 'general',
                          className: targetCls?.name || `Level ${ctxLesson.levelId}`,
                          levelId: ctxLesson.levelId,
                          teacherIds: targetCls?.teacherIds || ctxLesson.teacherIds || [],
                          assessmentType: 'Homework' as const,
                          title: `${ctxLesson.lessonCode ? `${ctxLesson.lessonCode} · ` : ''}${block.title || 'Lesson Homework'}`,
                          contentText: responseText,
                          linkUrl: linkUrl || '',
                          wordCount: countWords(responseText),
                          rubricType: 'writing' as const,
                          maxScore: block.maxPoints || 20,
                          unitNumber: ctxLesson.unitNumber,
                          lessonCode: ctxLesson.lessonCode,
                        };
                        const queueBlockSub = () => {
                          const nowIso = new Date().toISOString();
                          const queued = enqueueStudentWork(effectiveProfile.uid, {
                            kind: 'submission',
                            id: resolvedBlockSubId,
                            createdAt: nowIso,
                            payload: blockSubPayload,
                          });
                          setPendingWorkCount(queued.length);
                          setQuotaSavedNotice(true);
                          setSubmissions((prev) => [
                            { ...blockSubPayload, status: 'Submitted', submittedAt: nowIso },
                            ...prev.filter((s) => s.id !== resolvedBlockSubId),
                          ]);
                        };
                        if (isQuotaPaused()) {
                          queueBlockSub();
                        } else {
                          try {
                            const savedBlockSub = await createSubmission(blockSubPayload);
                            setSubmissions((prev) => [
                              savedBlockSub,
                              ...prev.filter((s) => s.id !== savedBlockSub.id),
                            ]);
                          } catch (err) {
                            const queued = enqueueStudentWork(effectiveProfile.uid, {
                              kind: 'submission',
                              id: resolvedBlockSubId,
                              createdAt: new Date().toISOString(),
                              payload: blockSubPayload,
                            });
                            setPendingWorkCount(queued.length);
                            if (isFirestoreQuotaError(err)) {
                              markQuotaExceeded();
                              queueBlockSub();
                            } else {
                              logStudentSaveError(`lessonBlockSubmit:${resolvedBlockSubId}`, err);
                              throw err;
                            }
                          }
                        }
                        void recordActivity(
                          'submitted_writing_speaking',
                          `Submitted homework for ${ctxLesson.lessonCode || ctxLesson.title}`,
                          { lessonCode: ctxLesson.lessonCode }
                        );
                      }
                    : undefined
                }
              />
            </div>
          </div>
        );
      })()}

      {/* Part 6A/6B: Published 4-Skill Assessment / Exam Mode Runner Modal (sanitized: no transcripts/model answers before release) */}
      {activeStudioAssessment && (
        <AssessmentStudentRunner
          assessment={sanitizeAssessmentForStudent(activeStudioAssessment)}
          studentName={displayName}
          fullScreenModal
          onClose={() => setActiveStudioAssessment(null)}
          onSubmitAttempt={async (payload) => {
            if (isGuardian || !effectiveProfile) return;
            const cls =
              classes.find((c) => c.levelId === activeStudioAssessment.levelId) || activeClass;
            const now = new Date().toISOString();
            const teacherReviewNeeded =
              payload.writingResponses.length > 0 || payload.speakingResponses.length > 0;
            const baseSubPrefix = payload.attemptId.replace(/^qa_/, 'sub_');

            if (useLocalDemo) {
              const newAttempt: QuizAttempt = {
                id: payload.attemptId,
                quizId: activeStudioAssessment.id,
                quizTitle: activeStudioAssessment.title,
                studentId: targetStudentId,
                studentName: linkedStudent?.displayName || effectiveProfile.displayName,
                guardianUid: linkedStudent?.guardianUid || '',
                classId: cls?.id || 'general',
                levelId: activeStudioAssessment.levelId,
                mode: activeStudioAssessment.mode,
                teacherIds: cls?.teacherIds || activeStudioAssessment.teacherIds || [],
                answers: payload.answers,
                score: payload.score,
                maxScore: payload.maxScore,
                scorePct: payload.scorePct,
                teacherReviewNeeded,
                status: teacherReviewNeeded ? 'Waiting for teacher' : 'Graded',
                timeTakenSeconds: payload.timeTakenSeconds,
                submittedAt: now,
              };
              const writingSubs: Submission[] = payload.writingResponses.map((w, idx) => ({
                id: `${baseSubPrefix}_w_${idx}`,
                quizId: activeStudioAssessment.id,
                title: `${activeStudioAssessment.title} — ${w.sectionTitle}`,
                studentId: targetStudentId,
                studentName: linkedStudent?.displayName || effectiveProfile.displayName,
                guardianUid: linkedStudent?.guardianUid || '',
                classId: cls?.id || 'general',
                className: cls?.name || `Level ${activeStudioAssessment.levelId}`,
                levelId: activeStudioAssessment.levelId,
                teacherIds: cls?.teacherIds || activeStudioAssessment.teacherIds || [],
                assessmentType: 'Writing',
                contentText: w.text,
                wordCount: w.wordCount,
                rubricType: 'writing',
                maxScore: w.maxPoints,
                status: 'Submitted',
                submittedAt: now,
              }));
              const speakingSubs: Submission[] = payload.speakingResponses.map((sp, idx) => ({
                id: `${baseSubPrefix}_s_${idx}`,
                quizId: activeStudioAssessment.id,
                title: `${activeStudioAssessment.title} — ${sp.sectionTitle}`,
                studentId: targetStudentId,
                studentName: linkedStudent?.displayName || effectiveProfile.displayName,
                guardianUid: linkedStudent?.guardianUid || '',
                classId: cls?.id || 'general',
                className: cls?.name || `Level ${activeStudioAssessment.levelId}`,
                levelId: activeStudioAssessment.levelId,
                teacherIds: cls?.teacherIds || activeStudioAssessment.teacherIds || [],
                assessmentType: 'Speaking',
                contentText: sp.notes || sp.prompt,
                linkUrl: sp.linkUrl,
                rubricType: 'speaking',
                maxScore: sp.maxPoints,
                status: 'Submitted',
                submittedAt: now,
              }));
              const createdSubIds = new Set([
                ...writingSubs.map((s) => s.id),
                ...speakingSubs.map((s) => s.id),
              ]);
              setDemoData((prev) => ({
                ...prev,
                quizAttempts: [
                  newAttempt,
                  ...(prev.quizAttempts || []).filter((a) => a.id !== newAttempt.id),
                ],
                submissions: [
                  ...writingSubs,
                  ...speakingSubs,
                  ...(prev.submissions || []).filter((s) => !createdSubIds.has(s.id)),
                ],
              }));
              return;
            }

            const assessAttemptPayload = {
              attemptId: payload.attemptId,
              attempt: {
                quizId: activeStudioAssessment.id,
                quizTitle: activeStudioAssessment.title,
                studentId: targetStudentId,
                studentName: linkedStudent?.displayName || effectiveProfile.displayName,
                guardianUid: linkedStudent?.guardianUid || '',
                classId: cls?.id || 'general',
                levelId: activeStudioAssessment.levelId,
                unitNumber: activeStudioAssessment.unitNumber,
                skill: activeStudioAssessment.skill,
                mode: activeStudioAssessment.mode,
                teacherIds: cls?.teacherIds || activeStudioAssessment.teacherIds || [],
                answers: payload.answers,
                score: payload.score,
                maxScore: payload.maxScore,
                scorePct: payload.scorePct,
                teacherReviewNeeded,
                status: (teacherReviewNeeded ? 'Waiting for teacher' : 'Graded') as QuizAttempt['status'],
                timeTakenSeconds: payload.timeTakenSeconds,
              },
              className: cls?.name || `Level ${activeStudioAssessment.levelId}`,
              countsTowardGrade: activeStudioAssessment.countsTowardGrade,
            };

            let assessQueued = isQuotaPaused();
            if (assessQueued) {
              const queued = enqueueStudentWork(effectiveProfile.uid, {
                kind: 'quiz_attempt',
                id: payload.attemptId,
                createdAt: now,
                payload: assessAttemptPayload,
              });
              setPendingWorkCount(queued.length);
              setQuotaSavedNotice(true);
              setQuizAttempts((prev) => [
                { ...assessAttemptPayload.attempt, id: payload.attemptId, submittedAt: now },
                ...prev.filter((a) => a.id !== payload.attemptId),
              ]);
            } else {
              try {
                const res = await submitQuizAttempt(assessAttemptPayload);
                setQuizAttempts((prev) => [res.attempt, ...prev.filter((a) => a.id !== res.attempt.id)]);
              } catch (err) {
                const queued = enqueueStudentWork(effectiveProfile.uid, {
                  kind: 'quiz_attempt',
                  id: payload.attemptId,
                  createdAt: now,
                  payload: assessAttemptPayload,
                });
                setPendingWorkCount(queued.length);
                if (isFirestoreQuotaError(err)) {
                  markQuotaExceeded();
                  assessQueued = true;
                  setQuotaSavedNotice(true);
                  setQuizAttempts((prev) => [
                    { ...assessAttemptPayload.attempt, id: payload.attemptId, submittedAt: now },
                    ...prev.filter((a) => a.id !== payload.attemptId),
                  ]);
                } else {
                  logStudentSaveError(`submitAssessmentAttempt:${payload.attemptId}`, err);
                  throw err;
                }
              }
            }

            const sendOrQueueAssessSub = async (subPayload: Omit<Submission, 'id' | 'submittedAt' | 'status'> & { id: string }) => {
              if (assessQueued || isQuotaPaused()) {
                const queued = enqueueStudentWork(effectiveProfile.uid, {
                  kind: 'submission',
                  id: subPayload.id,
                  createdAt: now,
                  payload: subPayload,
                });
                setPendingWorkCount(queued.length);
                setQuotaSavedNotice(true);
                setSubmissions((prev) => [
                  { ...subPayload, status: 'Submitted', submittedAt: now },
                  ...prev.filter((s) => s.id !== subPayload.id),
                ]);
                return;
              }
              try {
                const savedSub = await createSubmission(subPayload);
                setSubmissions((prev) => [savedSub, ...prev.filter((s) => s.id !== savedSub.id)]);
              } catch (err) {
                const queued = enqueueStudentWork(effectiveProfile.uid, {
                  kind: 'submission',
                  id: subPayload.id,
                  createdAt: now,
                  payload: subPayload,
                });
                setPendingWorkCount(queued.length);
                if (isFirestoreQuotaError(err)) {
                  markQuotaExceeded();
                  assessQueued = true;
                  setQuotaSavedNotice(true);
                  setSubmissions((prev) => [
                    { ...subPayload, status: 'Submitted', submittedAt: now },
                    ...prev.filter((s) => s.id !== subPayload.id),
                  ]);
                } else {
                  logStudentSaveError(`submitAssessmentSub:${subPayload.id}`, err);
                  throw err;
                }
              }
            };

            for (let idx = 0; idx < payload.writingResponses.length; idx++) {
              const w = payload.writingResponses[idx];
              await sendOrQueueAssessSub({
                id: `${baseSubPrefix}_w_${idx}`,
                quizId: activeStudioAssessment.id,
                title: `${activeStudioAssessment.title} — ${w.sectionTitle}`,
                studentId: targetStudentId,
                studentName: linkedStudent?.displayName || effectiveProfile.displayName,
                guardianUid: linkedStudent?.guardianUid || '',
                classId: cls?.id || 'general',
                className: cls?.name || `Level ${activeStudioAssessment.levelId}`,
                levelId: activeStudioAssessment.levelId,
                teacherIds: cls?.teacherIds || activeStudioAssessment.teacherIds || [],
                assessmentType: 'Writing',
                contentText: w.text,
                wordCount: w.wordCount,
                rubricType: 'writing',
                maxScore: w.maxPoints,
              });
            }
            for (let idx = 0; idx < payload.speakingResponses.length; idx++) {
              const sp = payload.speakingResponses[idx];
              await sendOrQueueAssessSub({
                id: `${baseSubPrefix}_s_${idx}`,
                quizId: activeStudioAssessment.id,
                title: `${activeStudioAssessment.title} — ${sp.sectionTitle}`,
                studentId: targetStudentId,
                studentName: linkedStudent?.displayName || effectiveProfile.displayName,
                guardianUid: linkedStudent?.guardianUid || '',
                classId: cls?.id || 'general',
                className: cls?.name || `Level ${activeStudioAssessment.levelId}`,
                levelId: activeStudioAssessment.levelId,
                teacherIds: cls?.teacherIds || activeStudioAssessment.teacherIds || [],
                assessmentType: 'Speaking',
                contentText: sp.notes || sp.prompt,
                linkUrl: sp.linkUrl,
                rubricType: 'speaking',
                maxScore: sp.maxPoints,
              });
            }
          }}
        />
      )}

      {/* Phase 2: A4 Printable Report Card */}
      {viewingReport && (
        <PrintableReportCard
          report={viewingReport}
          rubricConfig={activeRubricConfig}
          onClose={() => setViewingReport(null)}
        />
      )}

      {/* Phase 2: A4 Printable Certificate */}
      {viewingCert && (
        <PrintableCertificate
          certificate={viewingCert}
          onClose={() => setViewingCert(null)}
        />
      )}

      {/* Phase 3 & Part B: Myanmar + Optional International Payment Proof Modal */}
      {payingInvoice && (
        <PaymentProofModal
          invoice={payingInvoice}
          financeSettings={financeSettings}
          generalSettings={generalSettings}
          studentCountry={linkedStudent?.country || effectiveProfile?.country || 'MM'}
          onSubmit={(payload) => handleSubmitPaymentProof(payingInvoice, payload)}
          onClose={() => setPayingInvoice(null)}
        />
      )}

      {/* Phase 3: Printable A4 Payment Receipt */}
      {viewingReceipt && (
        <PrintableReceipt
          invoice={viewingReceipt}
          payments={payments}
          onClose={() => setViewingReceipt(null)}
        />
      )}
    </Layout>
  );
};
