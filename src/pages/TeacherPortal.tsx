import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  collection,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  where,
} from 'firebase/firestore';
import {
  Video,
  ClipboardCheck,
  BookOpen,
  Layers,
  Users,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Save,
  Trash2,
  Eye,
  Clock,
  Inbox,
  FileCheck2,
  Award,
  Wallet,
  HeartHandshake,
  Printer,
  ShieldCheck,
  CalendarDays,
  Megaphone,
  GripVertical,
  ArrowUp,
  ArrowDown,
  HelpCircle,
  Lock,
  Menu,
  BarChart3,
  Sparkles,
  Activity,
  FolderSync,
} from 'lucide-react';
import { db, handleFirestoreError, isFirestoreQuotaError, OperationType } from '../firebase/config';
import {
  estimateSnapshotReadUnits,
  getDocsWithCacheFallback,
  getDocWithCacheFallback,
  isAutomaticFirestorePaused,
  isQuotaPaused,
  isSessionSafetyBrakeTripped,
  loadScopedQuestionBank,
  markQuotaExceeded,
  recordSessionReadUnits,
  setCurrentUsagePageName,
  subscribeSafetyBrake,
} from '../utils/firestoreQuotaGuard';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_PUBLIC_SITE_CONFIG } from '../data/placementBank';
import {
  AttendanceRecord,
  AttendanceStatus,
  Certificate,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  Course,
  Enrollment,
  GeneralSettings,
  Grade,
  LessonItem,
  LessonItemType,
  Level,
  PayrollRecord,
  Quiz,
  ReportCard,
  RubricConfig,
  Submission,
  Unit,
  UnitProgress,
  UserGuideProgress,
  UserProfile,
  Announcement,
  DirectMessage,
  MessageTemplate,
  PublicSiteConfig,
  RescheduleRequest,
  TrialSlot,
  CommentBankItem,
  ContentLessonDoc,
  LessonTemplateDoc,
  ContentApprovalDoc,
  ImportJobDoc,
  HomeworkAssignment,
  QuestionBankItem,
  QuizAttempt,
  ReusableRubric,
  StudentMasteryDoc,
  StudioAssessment,
  TestBlueprintDoc,
  VersionSnapshot,
} from '../types/hq';
import {
  confirmSessionAttendance,
  deleteLessonItem,
  deleteQuiz,
  fetchMarkingQueueServerCounts,
  fetchMarkingQuizAttemptsPage,
  fetchMarkingSubmissionsPage,
  gradeQuizAttemptReview,
  gradeSubmission,
  issueCertificate,
  saveGrade,
  saveLessonItem,
  saveQuiz,
  saveReportCard,
  saveSession,
  saveTeacherAttendance,
  updateSessionNotes,
  reorderItemsOrder,
  saveQuestionBankItem,
  deleteQuestionBankItem,
  saveQuestionDraft,
  deleteQuestionDraft,
  approveQuestionDraft,
  overrideQuizAttemptScore,
  moveToTrash,
  saveContentLesson,
  deleteContentLesson,
  saveLessonTemplate,
  deleteLessonTemplate,
  saveStudioAssessment,
  deleteStudioAssessment,
  saveTestBlueprint,
  saveImportJob,
  saveContentApproval,
  saveQuestionBankBatch,
  saveQuizzesBatch,
  saveContentLessonsBatch,
  assignWeakTagPracticeQuiz,
  assignLessonOrTopicToSession,
  saveClassLesson,
  syncLessonItemToClassLessons,
  saveHomeworkAssignment,
  deleteHomeworkAssignment,
  sendHomeworkReminder,
  uploadHomeworkFile,
} from '../services/firestoreService';
import {
  computeAttendanceRate,
  formatMmk,
  formatMyanmarDate,
  getMyanmarTodayIso,
  hasTwoConsecutiveAbsences,
  normalizeClassCohort,
  normalizeEnrollment,
  normalizeSession,
  safeList,
  sanitizeId,
} from '../utils/myanmar';
import {
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  formatRecurringScheduleInTimeZone,
  formatSessionLocalTime,
  getSessionAttendanceWindowState,
  normalizeTimeZone,
} from '../utils/worldTime';
import { SessionLocalTimeDisplay } from '../components/WorldTimeComponents';
import {
  Layout,
  MobileBottomTab,
  NotificationBannerConfig,
  PageHeaderConfig,
  SidebarNavGroup,
} from '../components/Layout';
import { StatusChip } from '../components/StatusChip';
import { JoinCodeCard } from '../components/JoinCodeCard';
import { LessonViewerModal } from '../components/LessonViewerModal';
import { MarkingQueueWorkspace } from '../components/MarkingQueueWorkspace';
import {
  countPendingMarkingItems,
  loadMarkingDrafts,
  MarkingDraftRecord,
  subscribeMarkingDrafts,
} from '../utils/markingQueue';
import { QuizBuilderCard } from '../components/QuizBuilderCard';
import { GradebookWorkspace } from '../components/GradebookWorkspace';
import { PrintablePayslip } from '../components/PrintablePayslip';
import { CalendarWorkspace } from '../components/CalendarWorkspace';
import { CommunicationWorkspace } from '../components/CommunicationWorkspace';
import { GlobalSearchItem } from '../components/GlobalSearchModal';
import { StudentPreviewModal, StudentPreviewTarget } from '../components/StudentPreviewModal';
import { ContentStudioWorkspace } from '../components/ContentStudioWorkspace';
import { StaffResultsWorkspace } from '../components/StaffResultsWorkspace';
import {
  EditClassScheduleAndLessonsModal,
  SessionSetLessonModal,
} from '../components/ClassScheduleLessonsModal';
import { ClassLessonPrepareModal } from '../components/ClassLessonPrepareModal';
import {
  computeGuideBadgeText,
  FirstSignInTourModal,
  InteractiveGuideWorkspace,
  SpotlightTooltipBanner,
} from '../components/InteractiveGuideWorkspace';
import { StudentActivityMonitorWorkspace } from '../components/StudentActivityMonitorWorkspace';
import { MaterialInventorySyncModal } from '../components/MaterialInventorySyncModal';
import { CheckAllClassesModal } from '../components/CheckAllClassesModal';
import { StaffHomeworkWorkspace } from '../components/StaffHomeworkWorkspace';
import { SessionStatusControl } from '../components/SessionStatusControl';
import { buildNormalizedScheduleView, NormalizedScheduleSessionItem } from '../utils/sessionLessonResolver';
import { isSameLevel } from '../utils/quizEngine';
import { StaffExamsWorkspace } from '../components/exam/StaffExamsWorkspace';

type TeacherTab =
  | 'guide'
  | 'my_students'
  | 'attendance'
  | 'content'
  | 'results'
  | 'schedule'
  | 'comms'
  | 'marking'
  | 'gradebook'
  | 'homework'
  | 'exams'
  | 'quizzes'
  | 'classes'
  | 'lessons'
  | 'progress'
  | 'payroll';

export const TeacherPortal: React.FC = () => {
  const {
    profile,
    effectiveProfile,
    effectiveRole,
    isDemoSandbox,
    demoData,
    setDemoData,
    previewRole,
    userTimeZone,
  } = useAuth();

  const useLocalDemo =
    isDemoSandbox ||
    (profile?.role === 'owner' && (previewRole === 'student' || previewRole === 'guardian'));
  const teacherUid = effectiveProfile?.uid || '';
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [activeTab, setActiveTab] = useState<TeacherTab>(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (location.pathname.startsWith('/teach/content')) return 'content';
    if (location.pathname.startsWith('/teach/results')) return 'results';
    if (
      location.pathname.startsWith('/teach/homework') ||
      location.pathname.startsWith('/teach/quizzes') ||
      tabParam === 'homework' ||
      tabParam === 'quizzes'
    ) {
      return 'homework';
    }
    return 'attendance';
  });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (
      location.pathname.startsWith('/teach/quizzes') ||
      tabParam === 'homework' ||
      tabParam === 'quizzes'
    ) {
      setActiveTab('homework');
      navigate('/teach/homework', { replace: true });
      return;
    }
    if (location.pathname.startsWith('/teach/homework')) {
      if (activeTab !== 'homework') setActiveTab('homework');
    } else if (location.pathname.startsWith('/teach/content')) {
      if (activeTab !== 'content') setActiveTab('content');
    } else if (location.pathname.startsWith('/teach/results')) {
      if (activeTab !== 'results') setActiveTab('results');
    } else if (
      activeTab === 'content' ||
      activeTab === 'results' ||
      activeTab === 'homework'
    ) {
      setActiveTab('attendance');
    }
  }, [location.pathname, location.search]);

  const selectTeacherTab = (tab: TeacherTab) => {
    setActiveTab(tab);
    if (tab === 'content' && !location.pathname.startsWith('/teach/content')) {
      navigate('/teach/content');
    } else if (tab === 'results' && !location.pathname.startsWith('/teach/results')) {
      navigate('/teach/results');
    } else if (tab === 'homework' && !location.pathname.startsWith('/teach/homework')) {
      navigate('/teach/homework');
    } else if (
      tab !== 'content' &&
      tab !== 'results' &&
      tab !== 'homework' &&
      (location.pathname.startsWith('/teach/content') ||
        location.pathname.startsWith('/teach/results') ||
        location.pathname.startsWith('/teach/homework'))
    ) {
      navigate('/teach');
    }
  };
  const [studentMastery, setStudentMastery] = useState<StudentMasteryDoc[]>([]);
  const [classes, setClasses] = useState<ClassCohort[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [inventoryModalOpen, setInventoryModalOpen] = useState(false);
  const [inventoryInitialClassId, setInventoryInitialClassId] = useState('ALL');
  const [liTargetClassId, setLiTargetClassId] = useState('');
  const [liTargetSessionId, setLiTargetSessionId] = useState('');
  const [lessonItems, setLessonItems] = useState<LessonItem[]>([]);
  const [unitProgress, setUnitProgress] = useState<UnitProgress[]>([]);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([
    typeof window !== 'undefined' ? window.location.origin : '',
  ]);
  const [schoolTimeZone, setSchoolTimeZone] = useState<string>(DEFAULT_SCHOOL_TIMEZONE);

  // Phase 2 teacher-scoped assessment state
  const [levels, setLevels] = useState<Level[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [allPublishedQuizzes, setAllPublishedQuizzes] = useState<Quiz[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [homeworkList, setHomeworkList] = useState<HomeworkAssignment[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [rubrics, setRubrics] = useState<RubricConfig[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);

  // Phase 3: Teacher's own payroll & hours ONLY (strictly isolated from other teachers & school finance)
  const [payroll, setPayroll] = useState<PayrollRecord[]>([]);
  const [viewingPayslip, setViewingPayslip] = useState<PayrollRecord | null>(null);

  // Phase 4: Teacher-scoped Schedule, Trial Slots, Reschedules, Announcements & Messages (never reads leads/expenses)
  const [trialSlots, setTrialSlots] = useState<TrialSlot[]>([]);
  const [rescheduleRequests, setRescheduleRequests] = useState<RescheduleRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [publicSiteConfig, setPublicSiteConfig] = useState<PublicSiteConfig>(
    DEFAULT_PUBLIC_SITE_CONFIG
  );

  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [notesDraft, setNotesDraft] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [previewLesson, setPreviewLesson] = useState<LessonItem | null>(null);
  // Phase 5A: Comment bank, Student preview & Drag-and-drop lesson order
  const [commentBank, setCommentBank] = useState<CommentBankItem[]>([]);
  const [studentPreview, setStudentPreview] = useState<StudentPreviewTarget | null>(null);
  const [dragLessonId, setDragLessonId] = useState<string | null>(null);
  // Phase 5B: Question Bank, AI Drafts Tray & Quiz Attempts
  const [questionBank, setQuestionBank] = useState<QuestionBankItem[]>([]);
  const [questionDrafts, setQuestionDrafts] = useState<QuestionBankItem[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  // Part 6A/6B: Content Studio state (published master content + teacher's own drafts)
  const [contentLessons, setContentLessons] = useState<ContentLessonDoc[]>([]);
  const [studioAssessments, setStudioAssessments] = useState<StudioAssessment[]>([]);
  const [lessonTemplates, setLessonTemplates] = useState<LessonTemplateDoc[]>([]);
  const [testBlueprints, setTestBlueprints] = useState<TestBlueprintDoc[]>([]);
  const [rubricLibrary, setRubricLibrary] = useState<ReusableRubric[]>([]);
  const [versionHistory, setVersionHistory] = useState<VersionSnapshot[]>([]);
  const [importJobs, setImportJobs] = useState<ImportJobDoc[]>([]);
  const [approvals, setApprovals] = useState<ContentApprovalDoc[]>([]);
  const [classLessonsDocs, setClassLessonsDocs] = useState<ClassLessonDoc[]>([]);
  const [prepareSessionTarget, setPrepareSessionTarget] = useState<{
    session: ClassSession;
    cohort: ClassCohort;
    initialPreview?: boolean;
  } | null>(null);
  const [scheduleModalCohort, setScheduleModalCohort] = useState<ClassCohort | null>(null);
  const [scheduleModalOpenEmpowerPreview, setScheduleModalOpenEmpowerPreview] = useState(false);
  const [checkAllClassesModalOpen, setCheckAllClassesModalOpen] = useState(false);
  const [checkAllClassesInitialId, setCheckAllClassesInitialId] = useState<string | undefined>(undefined);
  const [monitorClassFilter, setMonitorClassFilter] = useState<string>('ALL');
  const [markingStudentFilter, setMarkingStudentFilter] = useState<string | null>(null);
  const [markingItemFilter, setMarkingItemFilter] = useState<string | null>(null);
  const [localGuideProgress, setLocalGuideProgress] = useState<UserGuideProgress | undefined>(
    effectiveProfile?.guideProgress
  );
  const [activeSpotlight, setActiveSpotlight] = useState<{
    id: string;
    title: string;
    text: string;
  } | null>(null);
  useEffect(() => {
    setLocalGuideProgress(effectiveProfile?.guideProgress);
  }, [effectiveProfile?.guideProgress]);
  const isTrustedTeacher = Boolean(
    effectiveProfile?.trustedTeacher || effectiveProfile?.role === 'owner'
  );

  // Scope quizzes strictly to the teacher's assigned classes / levels
  const quizzes = useMemo(() => {
    const myLevelIds = Array.from(new Set(classes.map((c) => c.levelId)));
    const myClassIds = new Set(classes.map((c) => c.id));
    return allPublishedQuizzes.filter(
      (q) =>
        (q.teacherIds || []).includes(teacherUid) ||
        (q.classId && myClassIds.has(q.classId)) ||
        myLevelIds.some((lvl) => isSameLevel(lvl, q.levelId))
    );
  }, [allPublishedQuizzes, classes, teacherUid]);

  // Add session form
  const [newSessClassId, setNewSessClassId] = useState('');
  const [newSessDate, setNewSessDate] = useState(getMyanmarTodayIso());
  const [newSessStart, setNewSessStart] = useState('19:30');
  const [newSessEnd, setNewSessEnd] = useState('21:00');
  const [newSessTopic, setNewSessTopic] = useState('');

  // Add lesson item form
  const [liLevelId, setLiLevelId] = useState('A2');
  const [liUnitNum, setLiUnitNum] = useState(1);
  const [liTitle, setLiTitle] = useState('');
  const [liType, setLiType] = useState<LessonItemType>('Practice website');
  const [liUrl, setLiUrl] = useState('/practice-demo.html?unit=1&title=Interactive+Unit');
  const [liInstructions, setLiInstructions] = useState('');
  const [liDueDate, setLiDueDate] = useState('');

  const demoDataRef = useRef(demoData);
  demoDataRef.current = demoData;
  const loadedTeacherGroupsRef = useRef<Set<string>>(new Set());
  const pendingSubsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const gradedSubsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const pendingQaCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const gradedQaCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [markingLoading, setMarkingLoading] = useState(false);
  const [markingLoadError, setMarkingLoadError] = useState(false);
  const [markingServerConfirmed, setMarkingServerConfirmed] = useState(false);
  const [hasMoreToMark, setHasMoreToMark] = useState(false);
  const [loadingMoreToMark, setLoadingMoreToMark] = useState(false);
  const [hasMoreReturned, setHasMoreReturned] = useState(false);
  const [loadingMoreReturned, setLoadingMoreReturned] = useState(false);
  const [markingDrafts, setMarkingDrafts] = useState<Record<string, MarkingDraftRecord>>(() =>
    loadMarkingDrafts(teacherUid)
  );

  useEffect(() => {
    setMarkingDrafts(loadMarkingDrafts(teacherUid));
    return subscribeMarkingDrafts(() => setMarkingDrafts(loadMarkingDrafts(teacherUid)));
  }, [teacherUid]);

  const mergeRecordsById = <T extends { id: string }>(prev: T[], incoming: T[]): T[] => {
    const map = new Map<string, T>();
    prev.forEach((item) => {
      if (item?.id) map.set(item.id, item);
    });
    incoming.forEach((item) => {
      if (item?.id) map.set(item.id, item);
    });
    return Array.from(map.values());
  };

  const loadTeacherMarkingQueueInitial = async (force = false) => {
    if (useLocalDemo || !teacherUid) return;
    if (!force && loadedTeacherGroupsRef.current.has('marking_queue_initial')) return;
    loadedTeacherGroupsRef.current.add('marking_queue_initial');
    setMarkingLoading(true);
    setMarkingLoadError(false);
    try {
      const [subPending, subGraded, qaPage, countsRes] = await Promise.all([
        fetchMarkingSubmissionsPage({ status: 'Submitted', teacherUid, pageSize: 25 }),
        fetchMarkingSubmissionsPage({ status: 'Graded', teacherUid, pageSize: 25 }),
        fetchMarkingQuizAttemptsPage({ mode: 'pending', teacherUid, pageSize: 25 }),
        fetchMarkingQueueServerCounts({ teacherUid }),
      ]);

      const primaryFailed = subPending.failed && qaPage.failed;
      if (primaryFailed) {
        loadedTeacherGroupsRef.current.delete('marking_queue_initial');
        setMarkingLoadError(true);
        setMarkingServerConfirmed(false);
        return;
      }

      pendingSubsCursorRef.current = subPending.lastDoc;
      gradedSubsCursorRef.current = subGraded.lastDoc;
      pendingQaCursorRef.current = qaPage.lastDoc;
      gradedQaCursorRef.current = qaPage.lastDoc;

      setHasMoreToMark(subPending.hasMore || qaPage.hasMore);
      setHasMoreReturned(subGraded.hasMore || qaPage.hasMore);
      setMarkingServerConfirmed(countsRes.confirmed || (!subPending.failed && !qaPage.failed));

      const incomingSubs = [...subPending.items, ...subGraded.items];
      setSubmissions((prev) => mergeRecordsById(prev, incomingSubs));
      setQuizAttempts((prev) =>
        mergeRecordsById(prev, qaPage.items).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      );
    } catch {
      loadedTeacherGroupsRef.current.delete('marking_queue_initial');
      setMarkingLoadError(true);
      setMarkingServerConfirmed(false);
    } finally {
      setMarkingLoading(false);
    }
  };

  const loadMoreToMark = async () => {
    if (loadingMoreToMark || !hasMoreToMark || useLocalDemo || !teacherUid || isQuotaPaused()) return;
    setLoadingMoreToMark(true);
    try {
      const [subPage, qaPage] = await Promise.all([
        pendingSubsCursorRef.current
          ? fetchMarkingSubmissionsPage({
              status: 'Submitted',
              teacherUid,
              pageSize: 25,
              cursor: pendingSubsCursorRef.current,
            })
          : Promise.resolve({ items: [] as Submission[], lastDoc: null, hasMore: false, failed: false }),
        pendingQaCursorRef.current
          ? fetchMarkingQuizAttemptsPage({
              mode: 'pending',
              teacherUid,
              pageSize: 25,
              cursor: pendingQaCursorRef.current,
            })
          : Promise.resolve({ items: [] as QuizAttempt[], lastDoc: null, hasMore: false, failed: false }),
      ]);
      if (subPage.lastDoc) pendingSubsCursorRef.current = subPage.lastDoc;
      else if (!subPage.hasMore) pendingSubsCursorRef.current = null;
      if (qaPage.lastDoc) pendingQaCursorRef.current = qaPage.lastDoc;
      else if (!qaPage.hasMore) pendingQaCursorRef.current = null;
      setHasMoreToMark(subPage.hasMore || qaPage.hasMore);
      if (subPage.items.length > 0) {
        setSubmissions((prev) => mergeRecordsById(prev, subPage.items));
      }
      if (qaPage.items.length > 0) {
        setQuizAttempts((prev) =>
          mergeRecordsById(prev, qaPage.items).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
        );
      }
    } finally {
      setLoadingMoreToMark(false);
    }
  };

  const loadMoreReturned = async () => {
    if (loadingMoreReturned || !hasMoreReturned || useLocalDemo || !teacherUid || isQuotaPaused()) return;
    setLoadingMoreReturned(true);
    try {
      const [subPage, qaPage] = await Promise.all([
        gradedSubsCursorRef.current
          ? fetchMarkingSubmissionsPage({
              status: 'Graded',
              teacherUid,
              pageSize: 25,
              cursor: gradedSubsCursorRef.current,
            })
          : Promise.resolve({ items: [] as Submission[], lastDoc: null, hasMore: false, failed: false }),
        gradedQaCursorRef.current
          ? fetchMarkingQuizAttemptsPage({
              mode: 'graded',
              teacherUid,
              pageSize: 25,
              cursor: gradedQaCursorRef.current,
            })
          : Promise.resolve({ items: [] as QuizAttempt[], lastDoc: null, hasMore: false, failed: false }),
      ]);
      if (subPage.lastDoc) gradedSubsCursorRef.current = subPage.lastDoc;
      else if (!subPage.hasMore) gradedSubsCursorRef.current = null;
      if (qaPage.lastDoc) gradedQaCursorRef.current = qaPage.lastDoc;
      else if (!qaPage.hasMore) gradedQaCursorRef.current = null;
      setHasMoreReturned(subPage.hasMore || qaPage.hasMore);
      if (subPage.items.length > 0) {
        setSubmissions((prev) => mergeRecordsById(prev, subPage.items));
      }
      if (qaPage.items.length > 0) {
        setQuizAttempts((prev) =>
          mergeRecordsById(prev, qaPage.items).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
        );
      }
    } finally {
      setLoadingMoreReturned(false);
    }
  };

  // Demo mode hydration (isolated from live Firestore listeners so demoData updates never trigger re-reads)
  useEffect(() => {
    if (!effectiveProfile || !useLocalDemo) return;
    const dd = demoDataRef.current;
    const myClasses = dd.classes.filter((c) => c.teacherIds.includes(teacherUid));
    setClasses(myClasses);
    setEnrollments(dd.enrollments.filter((e) => e.teacherIds.includes(teacherUid)));
    setSessions(dd.sessions.filter((s) => s.teacherIds.includes(teacherUid)));
    setAttendance(dd.attendance.filter((a) => a.teacherIds.includes(teacherUid)));
    setUnits(dd.units);
    setLessonItems(dd.lessonItems);
    setUnitProgress(dd.unitProgress.filter((up) => (up.teacherIds || []).includes(teacherUid)));
    setAllowedDomains(dd.generalSettings.allowedPracticeDomains);
    setSchoolTimeZone(normalizeTimeZone(dd.generalSettings.timezone || DEFAULT_SCHOOL_TIMEZONE));
    setLevels(dd.levels);
    setCourses(dd.courses);
    setAllPublishedQuizzes(dd.quizzes);
    setSubmissions(dd.submissions.filter((s) => s.teacherIds.includes(teacherUid)));
    setGrades(dd.grades.filter((g) => g.teacherIds.includes(teacherUid)));
    setRubrics(dd.rubrics);
    setReportCards(dd.reportCards.filter((r) => r.teacherIds.includes(teacherUid)));
    setCertificates(dd.certificates.filter((c) => c.teacherIds.includes(teacherUid)));
    setPayroll(dd.payroll.filter((p) => p.teacherId === teacherUid));
    setTrialSlots(dd.trialSlots.filter((t) => t.teacherId === teacherUid));
    setRescheduleRequests(dd.rescheduleRequests.filter((r) => r.teacherIds.includes(teacherUid)));
    setAnnouncements(dd.announcements);
    setMessages(dd.messages.filter((m) => m.teacherIds.includes(teacherUid)));
    setTemplates(dd.templates);
    setPublicSiteConfig(dd.publicSiteConfig);
    setCommentBank(dd.commentBank || []);
    setQuestionBank(dd.questionBank || []);
    setQuestionDrafts(dd.questionDrafts || []);
    setQuizAttempts((dd.quizAttempts || []).filter((qa) => (qa.teacherIds || []).includes(teacherUid)));
    setContentLessons(
      (dd.contentTree || []).filter((l) => l.status === 'published' || l.authorUid === teacherUid)
    );
    setStudioAssessments(
      (dd.assessments || []).filter((a) => a.status === 'published' || a.authorUid === teacherUid)
    );
    setLessonTemplates(dd.lessonTemplates || []);
    setTestBlueprints(dd.testBlueprints || []);
    setRubricLibrary(dd.rubricLibrary || []);
    setVersionHistory((dd.versionHistory || []).filter((v) => v.changedBy === teacherUid));
    setImportJobs((dd.importJobs || []).filter((j) => j.importedByUid === teacherUid));
    setApprovals((dd.approvals || []).filter((a) => a.authorUid === teacherUid));
    setStudentMastery((dd.studentMastery || []).filter((m) => (m.teacherIds || []).includes(teacherUid)));
  }, [useLocalDemo, teacherUid, effectiveProfile?.uid, demoData]);

  const [safetyBrakeTripped, setSafetyBrakeTripped] = useState(() => isSessionSafetyBrakeTripped());

  useEffect(() => {
    setSafetyBrakeTripped(isSessionSafetyBrakeTripped());
    return subscribeSafetyBrake((info) => setSafetyBrakeTripped(info.tripped));
  }, []);

  useEffect(() => {
    setCurrentUsagePageName(`Teacher Workspace · ${activeTab}`);
  }, [activeTab]);

  // Core live Firestore loader (stable deps: teacherUid + useLocalDemo only — NEVER restarts on demoData/profile rerenders)
  // Live onSnapshot is reserved ONLY for messages and today's class (`sessions`). Everything else uses one-time tab-gated getDocs.
  useEffect(() => {
    if (!teacherUid || useLocalDemo) return;
    loadedTeacherGroupsRef.current = new Set();

    let cancelled = false;
    const unsubs: (() => void)[] = [];
    const dd = demoDataRef.current;

    const mergeById = <T extends { id: string }>(starterList: T[], liveList: T[]): T[] => {
      const merged = new Map<string, T>();
      (starterList || []).forEach((item) => {
        if (item?.id) merged.set(item.id, item);
      });
      (liveList || []).forEach((item) => {
        if (item?.id) merged.set(item.id, item);
      });
      return Array.from(merged.values());
    };

    // Hydrate local starter curriculum immediately (0 Firestore reads)
    setUnits((prev) => mergeById(dd.units || [], prev));
    setLessonItems((prev) => mergeById(dd.lessonItems || [], prev));
    setLevels((prev) => mergeById(dd.levels || [], prev).sort((a, b) => a.order - b.order));
    setAllPublishedQuizzes((prev) => mergeById(dd.quizzes || [], prev));
    setContentLessons((prev) => mergeById(dd.contentTree || [], prev));
    setQuestionBank((prev) => (prev.length > 0 ? prev : dd.questionBank || []));

    if (!isAutomaticFirestorePaused() && !safetyBrakeTripped) {
      // Live listener #1 (allowed): Today's class & schedule (`sessions`, bounded to 50)
      unsubs.push(
        onSnapshot(
          query(collection(db, 'sessions'), where('teacherIds', 'array-contains', teacherUid), limit(50)),
          (snap) => {
            recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'teacher:sessions:live');
            setSessions(snap.docs.map((d) => normalizeSession(d.data() as ClassSession)));
          },
          (err) => {
            if (isFirestoreQuotaError(err)) markQuotaExceeded();
            else handleFirestoreError(err, OperationType.LIST, 'sessions');
          }
        )
      );

      // Live listener #2 (allowed): Direct messages (`messages`, bounded to 50)
      unsubs.push(
        onSnapshot(
          query(collection(db, 'messages'), where('teacherIds', 'array-contains', teacherUid), limit(50)),
          (snap) => {
            recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'teacher:messages:live');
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

    // One-time core load (classes, enrollments, levels, pending submissions slice, settings)
    // Uses Firestore's on-device cache fallback when quota is paused so teacher portal still shows cached data
    const loadCore = async () => {
      const safeDocs = async <T,>(q: ReturnType<typeof query>): Promise<T[] | null> => {
        const snap = await getDocsWithCacheFallback(q);
        return snap ? snap.docs.map((d) => d.data() as T) : null;
      };

      const [clsRaw, enrRaw, lvlRaw, pubSnap, genSnap] = await Promise.all([
        safeDocs<ClassCohort>(
          query(collection(db, 'classes'), where('teacherIds', 'array-contains', teacherUid), limit(25))
        ),
        safeDocs<Enrollment>(
          query(collection(db, 'enrollments'), where('teacherIds', 'array-contains', teacherUid), limit(50))
        ),
        safeDocs<Level>(query(collection(db, 'levels'), where('published', '==', true), limit(25))),
        getDocWithCacheFallback(doc(db, 'settings', 'public')),
        getDocWithCacheFallback(doc(db, 'settings', 'general')),
      ]);

      if (cancelled) return;
      if (clsRaw) setClasses(clsRaw.map((c) => normalizeClassCohort(c)));
      if (enrRaw) setEnrollments(enrRaw.map((e) => normalizeEnrollment(e)));
      if (lvlRaw) setLevels(mergeById(dd.levels || [], lvlRaw).sort((a, b) => a.order - b.order));
      if (pubSnap && pubSnap.exists()) {
        setPublicSiteConfig({
          ...DEFAULT_PUBLIC_SITE_CONFIG,
          ...(pubSnap.data() as Partial<PublicSiteConfig>),
        });
      }
      if (genSnap && genSnap.exists()) {
        const gen = genSnap.data() as GeneralSettings;
        if (gen.allowedPracticeDomains?.length) setAllowedDomains(gen.allowedPracticeDomains);
        if (gen.timezone) setSchoolTimeZone(normalizeTimeZone(gen.timezone));
      }
    };

    void loadCore();
    void loadTeacherMarkingQueueInitial();

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [teacherUid, useLocalDemo, safetyBrakeTripped]);

  // Tab-gated one-time Firestore loader: loads each group ONCE when the teacher opens that tab (limit 25/50)
  useEffect(() => {
    if (!teacherUid || useLocalDemo || isAutomaticFirestorePaused()) return;
    let cancelled = false;
    const loaded = loadedTeacherGroupsRef.current;
    const dd = demoDataRef.current;

    const mergeById = <T extends { id: string }>(starterList: T[], liveList: T[]): T[] => {
      const merged = new Map<string, T>();
      (starterList || []).forEach((item) => {
        if (item?.id) merged.set(item.id, item);
      });
      (liveList || []).forEach((item) => {
        if (item?.id) merged.set(item.id, item);
      });
      return Array.from(merged.values());
    };

    const safeDocs = async <T,>(q: ReturnType<typeof query>): Promise<T[] | null> => {
      const snap = await getDocsWithCacheFallback(q);
      return snap ? snap.docs.map((d) => d.data() as T) : null;
    };

    const run = async () => {
      // Attendance & Class Lessons (attendance, schedule, my_students, progress, classes)
      if (
        ['attendance', 'schedule', 'my_students', 'progress', 'classes'].includes(activeTab) &&
        !loaded.has('attendance_classlessons')
      ) {
        loaded.add('attendance_classlessons');
        const [attRaw, clRaw] = await Promise.all([
          safeDocs<AttendanceRecord>(
            query(collection(db, 'attendance'), where('teacherIds', 'array-contains', teacherUid), limit(50))
          ),
          safeDocs<ClassLessonDoc>(
            query(collection(db, 'classLessons'), where('teacherIds', 'array-contains', teacherUid), limit(50))
          ),
        ]);
        if (!cancelled) {
          if (attRaw) setAttendance(attRaw);
          if (clRaw) setClassLessonsDocs(clRaw);
        }
      }

      // Homework & Comment Bank (homework, marking, my_students)
      if (['homework', 'marking', 'my_students'].includes(activeTab) && !loaded.has('homework_marking')) {
        loaded.add('homework_marking');
        const [hwRaw, cbRaw] = await Promise.all([
          safeDocs<HomeworkAssignment>(
            query(collection(db, 'homework'), where('teacherIds', 'array-contains', teacherUid), limit(25))
          ),
          safeDocs<CommentBankItem>(query(collection(db, 'commentBank'), limit(25))),
        ]);
        if (!cancelled) {
          if (hwRaw) setHomeworkList(hwRaw);
          if (cbRaw) setCommentBank(cbRaw);
        }
      }

      // Results, Practice Attempts, Mastery, UnitProgress & Quizzes
      if (
        ['marking', 'results', 'my_students', 'progress', 'gradebook', 'homework', 'quizzes'].includes(activeTab) &&
        !loaded.has('results_mastery')
      ) {
        loaded.add('results_mastery');
        const [masteryRaw, upRaw, quizzesRaw] = await Promise.all([
          safeDocs<StudentMasteryDoc>(
            query(collection(db, 'studentMastery'), where('teacherIds', 'array-contains', teacherUid), limit(25))
          ),
          safeDocs<UnitProgress>(
            query(collection(db, 'unitProgress'), where('teacherIds', 'array-contains', teacherUid), limit(50))
          ),
          safeDocs<Quiz>(query(collection(db, 'quizzes'), where('published', '==', true), limit(50))),
        ]);
        if (!cancelled) {
          if (masteryRaw) setStudentMastery(masteryRaw);
          if (upRaw) setUnitProgress(upRaw);
          if (quizzesRaw) setAllPublishedQuizzes(mergeById(dd.quizzes || [], quizzesRaw));
        }
      }

      // Gradebook, Rubrics, Report Cards & Certificates (marking, gradebook, progress)
      if (['marking', 'gradebook', 'progress'].includes(activeTab) && !loaded.has('gradebook_records')) {
        loaded.add('gradebook_records');
        const [gRaw, rubRaw, rcRaw, certRaw] = await Promise.all([
          safeDocs<Grade>(
            query(collection(db, 'grades'), where('teacherIds', 'array-contains', teacherUid), limit(25))
          ),
          safeDocs<RubricConfig>(query(collection(db, 'rubrics'), where('passMarkPct', '>=', 0), limit(25))),
          safeDocs<ReportCard>(
            query(collection(db, 'reportCards'), where('teacherIds', 'array-contains', teacherUid), limit(25))
          ),
          safeDocs<Certificate>(
            query(collection(db, 'certificates'), where('teacherIds', 'array-contains', teacherUid), limit(25))
          ),
        ]);
        if (!cancelled) {
          if (gRaw) setGrades(gRaw);
          if (rubRaw) setRubrics(rubRaw);
          if (rcRaw) setReportCards(rcRaw);
          if (certRaw) setCertificates(certRaw);
        }
      }

      // Lessons & Units (lessons, content, attendance, classes, my_students)
      if (
        ['lessons', 'content', 'attendance', 'classes', 'my_students'].includes(activeTab) &&
        !loaded.has('lessons_curriculum')
      ) {
        loaded.add('lessons_curriculum');
        const [unitsRaw, lvlLiRaw, tLiRaw, pubContentRaw, ownContentRaw] = await Promise.all([
          safeDocs<Unit>(query(collection(db, 'units'), where('published', '==', true), limit(50))),
          safeDocs<LessonItem>(
            query(collection(db, 'lessonItems'), where('published', '==', true), where('scope', '==', 'level'), limit(50))
          ),
          safeDocs<LessonItem>(
            query(collection(db, 'lessonItems'), where('teacherIds', 'array-contains', teacherUid), limit(50))
          ),
          safeDocs<ContentLessonDoc>(
            query(collection(db, 'contentTree'), where('status', '==', 'published'), limit(50))
          ),
          safeDocs<ContentLessonDoc>(
            query(collection(db, 'contentTree'), where('authorUid', '==', teacherUid), limit(25))
          ),
        ]);
        if (!cancelled) {
          if (unitsRaw) setUnits(mergeById(dd.units || [], unitsRaw));
          if (lvlLiRaw || tLiRaw) {
            const m = new Map<string, LessonItem>();
            (dd.lessonItems || []).forEach((l) => m.set(l.id, l));
            (lvlLiRaw || []).forEach((l) => m.set(l.id, l));
            (tLiRaw || []).forEach((l) => m.set(l.id, l));
            setLessonItems(Array.from(m.values()));
          }
          if (pubContentRaw || ownContentRaw) {
            const m = new Map<string, ContentLessonDoc>();
            (dd.contentTree || []).forEach((l) => m.set(l.id, l));
            (pubContentRaw || []).forEach((l) => m.set(l.id, l));
            (ownContentRaw || []).forEach((l) => m.set(l.id, l));
            setContentLessons(Array.from(m.values()));
          }
        }
      }

      // Content Studio & Scoped Question Bank (ONLY when Content or Quizzes tab opens; never loads 2500 docs!)
      if (['content', 'quizzes'].includes(activeTab) && !loaded.has('content_studio')) {
        loaded.add('content_studio');
        const primaryLevel = classes[0]?.levelId || 'B2';
        const [
          pubAssessRaw,
          ownAssessRaw,
          tmplRaw,
          bpRaw,
          rlRaw,
          vhRaw,
          ijRaw,
          appRaw,
          qdRaw,
          scopedBank,
        ] = await Promise.all([
          safeDocs<StudioAssessment>(
            query(collection(db, 'assessments'), where('status', '==', 'published'), limit(25))
          ),
          safeDocs<StudioAssessment>(
            query(collection(db, 'assessments'), where('authorUid', '==', teacherUid), limit(25))
          ),
          safeDocs<LessonTemplateDoc>(query(collection(db, 'lessonTemplates'), limit(25))),
          safeDocs<TestBlueprintDoc>(query(collection(db, 'testBlueprints'), limit(25))),
          safeDocs<ReusableRubric>(query(collection(db, 'rubricLibrary'), limit(25))),
          safeDocs<VersionSnapshot>(
            query(collection(db, 'versionHistory'), where('changedBy', '==', teacherUid), limit(25))
          ),
          safeDocs<ImportJobDoc>(
            query(collection(db, 'importJobs'), where('importedByUid', '==', teacherUid), limit(25))
          ),
          safeDocs<ContentApprovalDoc>(
            query(collection(db, 'approvals'), where('authorUid', '==', teacherUid), limit(25))
          ),
          safeDocs<QuestionBankItem>(query(collection(db, 'questionDrafts'), limit(25))),
          loadScopedQuestionBank({ levelId: primaryLevel, pageSize: 25 }),
        ]);
        if (!cancelled) {
          if (pubAssessRaw || ownAssessRaw) {
            const m = new Map<string, StudioAssessment>();
            (pubAssessRaw || []).forEach((a) => m.set(a.id, a));
            (ownAssessRaw || []).forEach((a) => m.set(a.id, a));
            setStudioAssessments(Array.from(m.values()));
          }
          if (tmplRaw) setLessonTemplates(tmplRaw);
          if (bpRaw) setTestBlueprints(bpRaw);
          if (rlRaw) setRubricLibrary(rlRaw);
          if (vhRaw) setVersionHistory(vhRaw);
          if (ijRaw) setImportJobs(ijRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (appRaw) setApprovals(appRaw.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)));
          if (qdRaw) setQuestionDrafts(qdRaw);
          if (scopedBank.length > 0) {
            const bm = new Map<string, QuestionBankItem>();
            (dd.questionBank || []).forEach((q) => bm.set(q.id, q));
            scopedBank.forEach((q) => bm.set(q.id, q));
            setQuestionBank(Array.from(bm.values()));
          }
        }
      }

      // Schedule extras (schedule, classes)
      if (['schedule', 'classes'].includes(activeTab) && !loaded.has('schedule_extras')) {
        loaded.add('schedule_extras');
        const [tsRaw, rrRaw, cRaw] = await Promise.all([
          safeDocs<TrialSlot>(
            query(collection(db, 'trialSlots'), where('teacherId', '==', teacherUid), limit(25))
          ),
          safeDocs<RescheduleRequest>(
            query(collection(db, 'rescheduleRequests'), where('teacherIds', 'array-contains', teacherUid), limit(25))
          ),
          safeDocs<Course>(query(collection(db, 'courses'), where('published', '==', true), limit(25))),
        ]);
        if (!cancelled) {
          if (tsRaw) setTrialSlots(tsRaw);
          if (rrRaw) setRescheduleRequests(rrRaw);
          if (cRaw) setCourses(cRaw);
        }
      }

      // Comms (announcements + message templates)
      if (['comms', 'attendance'].includes(activeTab) && !loaded.has('comms_extras')) {
        loaded.add('comms_extras');
        const [annRaw, tplRaw] = await Promise.all([
          safeDocs<Announcement>(query(collection(db, 'announcements'), limit(25))),
          safeDocs<MessageTemplate>(query(collection(db, 'templates'), limit(25))),
        ]);
        if (!cancelled) {
          if (annRaw) setAnnouncements(annRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (tplRaw) setTemplates(tplRaw);
        }
      }

      // Payroll (ONLY when Payroll tab opens)
      if (activeTab === 'payroll' && !loaded.has('payroll_records')) {
        loaded.add('payroll_records');
        const payRaw = await safeDocs<PayrollRecord>(
          query(collection(db, 'payroll'), where('teacherId', '==', teacherUid), limit(25))
        );
        if (!cancelled && payRaw) setPayroll(payRaw);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [activeTab, teacherUid, useLocalDemo]);

  useEffect(() => {
    if (!newSessClassId && classes.length > 0) {
      setNewSessClassId(classes[0].id);
      setLiLevelId(classes[0].levelId);
    }
  }, [classes, newSessClassId]);

  const normalizedTeacherSchedule = useMemo(
    () =>
      buildNormalizedScheduleView({
        mode: 'teacher',
        sessions,
        classes,
        attendance,
        lessonItems,
        classLessons: classLessonsDocs,
        publishedStudioLessons: contentLessons,
        viewerTimeZone: userTimeZone,
        schoolTimeZone,
      }),
    [
      sessions,
      classes,
      attendance,
      lessonItems,
      classLessonsDocs,
      contentLessons,
      userTimeZone,
      schoolTimeZone,
    ]
  );

  const normalizedSessionMap = useMemo(() => {
    const map = new Map<string, NormalizedScheduleSessionItem>();
    normalizedTeacherSchedule.items.forEach((item) => {
      map.set(item.session.id, item);
    });
    return map;
  }, [normalizedTeacherSchedule.items]);

  const sortedSessions = useMemo(
    () =>
      normalizedTeacherSchedule.items
        .filter((item) => !item.isOrphanOrTestClass && item.computedStatus !== 'Cancelled')
        .map((item) => item.session),
    [normalizedTeacherSchedule.items]
  );

  const [showPastMySessions, setShowPastMySessions] = useState(false);

  // Default to TODAY's or the NEXT upcoming session (never a far-future session like 2027-05-17!)
  const defaultActiveSession = useMemo(() => {
    if (sortedSessions.length === 0) return null;
    const todayIso = getMyanmarTodayIso();
    const todayOrNext = sortedSessions.find(
      (s) => s.status !== 'Cancelled' && s.date >= todayIso
    );
    if (todayOrNext) return todayOrNext;
    // If all sessions are in the past, pick the most recent past session
    return sortedSessions[sortedSessions.length - 1];
  }, [sortedSessions]);

  const activeSession =
    sortedSessions.find((s) => s.id === selectedSessionId) || defaultActiveSession;

  const [overrideReasonDraft, setOverrideReasonDraft] = useState('');
  const [setLessonSession, setSetLessonSession] = useState<ClassSession | null>(null);

  const activeWindow = useMemo(
    () =>
      activeSession
        ? getSessionAttendanceWindowState(activeSession, Date.now(), schoolTimeZone)
        : null,
    [activeSession, schoolTimeZone]
  );

  useEffect(() => {
    if (activeSession) {
      setNotesDraft(activeSession.lessonNotes || '');
    }
  }, [activeSession?.id, activeSession?.lessonNotes]);

  // At-Risk Alerts: students in my classes with 2 consecutive absences (past/today only)
  const atRiskStudents = useMemo(() => {
    const todayIso = getMyanmarTodayIso();
    const byStudent = new Map<string, { name: string; className: string; records: AttendanceRecord[] }>();
    attendance
      .filter((rec) => rec.sessionDate <= todayIso)
      .forEach((rec) => {
        const entry = byStudent.get(rec.studentId) || {
          name: rec.studentName,
          className: rec.className || rec.classId,
          records: [],
        };
        entry.records.push(rec);
        byStudent.set(rec.studentId, entry);
      });
    return Array.from(byStudent.entries())
      .filter(([, v]) => hasTwoConsecutiveAbsences(v.records))
      .map(([studentId, v]) => ({
        studentId,
        studentName: v.name,
        className: v.className,
        rate: computeAttendanceRate(v.records),
      }));
  }, [attendance]);

  const handleMarkAttendance = async (
    session: ClassSession,
    enrollment: Enrollment,
    status: AttendanceStatus
  ) => {
    const win = getSessionAttendanceWindowState(session, Date.now(), schoolTimeZone);
    if (win.state === 'future') {
      setFeedbackBanner(
        'Attendance opens 15 min before class. Future session attendance cannot be recorded.'
      );
      return;
    }
    if (win.state === 'past_locked') {
      if (effectiveRole !== 'owner') {
        setFeedbackBanner(
          'Attendance for sessions more than 7 days ago is locked. Only the School Owner can override with a reason.'
        );
        return;
      }
      if (!overrideReasonDraft.trim()) {
        setFeedbackBanner(
          'Please enter an Owner override reason below before editing attendance older than 7 days.'
        );
        return;
      }
    }

    const existing = attendance.find(
      (a) => a.sessionId === session.id && a.studentId === enrollment.studentId
    );
    if (useLocalDemo) {
      const recId = sanitizeId(`${session.id}_${enrollment.studentId}`);
      const shouldDeduct =
        (enrollment.hoursTotal || 0) > 0 &&
        (enrollment.hoursRemaining || 0) > 0 &&
        (status === 'Present' || status === 'Late') &&
        !existing?.hoursDeducted;
      const updated: AttendanceRecord = {
        id: recId,
        sessionId: session.id,
        classId: session.classId,
        className: session.className,
        studentId: enrollment.studentId,
        studentName: enrollment.studentName,
        guardianUid: enrollment.guardianUid || '',
        teacherIds: session.teacherIds,
        sessionDate: session.date,
        status,
        source: 'teacher-manual',
        joinedAt: existing?.joinedAt || '',
        confirmedByTeacher: true,
        hoursDeducted: existing?.hoursDeducted || shouldDeduct,
        updatedAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        attendance: [...prev.attendance.filter((a) => a.id !== recId), updated],
        enrollments: shouldDeduct
          ? prev.enrollments.map((e) =>
              e.id === enrollment.id
                ? {
                    ...e,
                    hoursRemaining: Math.max(
                      0,
                      Number(((e.hoursRemaining || 0) - session.durationHours).toFixed(2))
                    ),
                  }
                : e
            )
          : prev.enrollments,
      }));
      setFeedbackBanner(
        `Marked ${enrollment.studentName} as ${status}${shouldDeduct ? ` (−${session.durationHours}h deducted)` : ''}.`
      );
    } else {
      try {
        await saveTeacherAttendance({
          session,
          student: {
            uid: enrollment.studentId,
            displayName: enrollment.studentName,
            guardianUid: enrollment.guardianUid,
          },
          status,
          existingRecord: existing,
          enrollment,
          overrideReason:
            win.state === 'past_locked' ? overrideReasonDraft.trim() : undefined,
          actor: {
            uid: effectiveProfile?.uid || '',
            email: effectiveProfile?.email || '',
            role: effectiveRole || 'teacher',
          },
        });
        setFeedbackBanner(`Saved ${enrollment.studentName}: ${status}.`);
      } catch (err) {
        setFeedbackBanner(
          err instanceof Error ? err.message : 'Unable to save attendance.'
        );
      }
    }
  };

  const handleConfirmSession = async (session: ClassSession) => {
    const win = getSessionAttendanceWindowState(session, Date.now(), schoolTimeZone);
    if (win.state === 'future') {
      setFeedbackBanner('Attendance opens 15 min before class.');
      return;
    }
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id === session.id ? { ...s, attendanceConfirmed: true } : s
        ),
      }));
    } else {
      await confirmSessionAttendance(session.id);
    }
    setFeedbackBanner(
      `Attendance confirmed for "${session.topic}". You can now click "Mark session completed" when the lesson is finished.`
    );
  };

  const handleSaveNotes = async () => {
    if (!activeSession) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id === activeSession.id ? { ...s, lessonNotes: notesDraft } : s
        ),
      }));
    } else {
      await updateSessionNotes(activeSession.id, notesDraft);
      // One Source of Truth: mirror student-facing session notes into classLessons so Student Portal updates live
      const cls = classes.find((c) => c.id === activeSession.classId);
      if (cls && notesDraft.trim()) {
        try {
          const code =
            activeSession.lessonCode ||
            `S${String(activeSession.sessionNumber || 1).padStart(2, '0')}`;
          const existing = classLessonsDocs.find(
            (cl) =>
              cl.classId === cls.id &&
              (cl.sessionId === activeSession.id ||
                (activeSession.lessonCode && cl.lessonCode === activeSession.lessonCode))
          );
          const noteBlockId = `session_notes_${activeSession.id}`;
          const noteBlock = {
            id: noteBlockId,
            type: 'text' as const,
            title: 'Lesson notes for students',
            body: notesDraft.trim(),
            visibilityWindow: 'always' as const,
            sourceItemId: activeSession.id,
            sourceCollection: 'sessions.lessonNotes',
          };
          const prevBlocks = existing?.blocks || [];
          const hasNote = prevBlocks.some((b) => b.id === noteBlockId || b.sourceItemId === activeSession.id);
          const nextBlocks = hasNote
            ? prevBlocks.map((b) => (b.id === noteBlockId || b.sourceItemId === activeSession.id ? { ...b, body: notesDraft.trim() } : b))
            : [...prevBlocks, noteBlock];
          const nowIso = new Date().toISOString();
          await saveClassLesson({
            classLesson: {
              id: existing?.id || sanitizeId(`cl_${cls.id}_${activeSession.id}`),
              classId: cls.id,
              className: cls.name,
              sessionId: activeSession.id,
              levelId: cls.levelId,
              unitNumber: existing?.unitNumber ?? 1,
              lessonCode: existing?.lessonCode || code,
              title: existing?.title || activeSession.lessonTitle || activeSession.topic || 'Session Lesson',
              skill: existing?.skill || 'Mixed',
              blocks: nextBlocks,
              isCustomised: true,
              lessonMode: existing?.lessonMode || cls.classLessonMode || 'customised_per_class',
              teacherIds: cls.teacherIds || [teacherUid],
              studentIds: cls.studentIds || [],
              guardianIds: cls.guardianIds || [],
              updatedByUid: teacherUid,
              updatedByName: effectiveProfile?.displayName || 'Teacher',
              createdAt: existing?.createdAt || nowIso,
            },
            cohort: cls,
            notifyStudents: false,
            actor: teacherActor,
          });
        } catch {
          // Non-fatal; session.lessonNotes is already saved
        }
      }
    }
    setFeedbackBanner('Lesson notes saved and synced live to Student Portal.');
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const cls = classes.find((c) => c.id === newSessClassId);
    if (!cls || !newSessTopic.trim()) return;
    const utcRange = computeSessionUtcRange(
      newSessDate,
      newSessStart,
      newSessEnd,
      cls.durationMinutes,
      schoolTimeZone
    );
    const sess: ClassSession = {
      id: sanitizeId(`sess_${cls.id}_${Date.now()}`),
      classId: cls.id,
      className: cls.name,
      levelId: cls.levelId,
      teacherIds: cls.teacherIds,
      studentIds: cls.studentIds,
      guardianIds: cls.guardianIds || [],
      date: newSessDate,
      startTimeMmt: newSessStart,
      endTimeMmt: newSessEnd,
      startAtUtc: utcRange.startAtUtc,
      endAtUtc: utcRange.endAtUtc,
      createdInTimeZone: utcRange.createdInTimeZone,
      durationHours: Number((cls.durationMinutes / 60).toFixed(2)),
      topic: newSessTopic.trim(),
      meetingUrl: cls.meetingUrl || '',
      attendanceConfirmed: false,
      status: newSessDate === getMyanmarTodayIso() ? 'Live' : 'Scheduled',
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, sessions: [sess, ...prev.sessions] }));
    } else {
      await saveSession(sess);
    }
    setNewSessTopic('');
    setSelectedSessionId(sess.id);
    setFeedbackBanner(`Scheduled session "${sess.topic}" for ${cls.name}.`);
  };

  const handleAddLessonItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liTitle.trim() || !liUrl.trim()) return;
    const chosenClass = liTargetClassId ? classes.find((c) => c.id === liTargetClassId) : undefined;
    const chosenSession = liTargetSessionId ? sessions.find((s) => s.id === liTargetSessionId) : undefined;
    const effectiveLevelId = chosenClass?.levelId || liLevelId;
    const item: LessonItem = {
      id: sanitizeId(`li_${effectiveLevelId}_u${liUnitNum}_${Date.now()}`),
      levelId: effectiveLevelId,
      unitNumber: liUnitNum,
      scope: chosenClass ? 'class' : 'level',
      ...(chosenClass
        ? {
            classId: chosenClass.id,
            studentIds: chosenClass.studentIds || [],
          }
        : {}),
      ...(chosenSession
        ? {
            sessionId: chosenSession.id,
            ...(chosenSession.lessonCode ? { lessonCode: chosenSession.lessonCode } : {}),
          }
        : {}),
      teacherIds: chosenClass?.teacherIds?.length ? Array.from(new Set([...chosenClass.teacherIds, teacherUid])) : [teacherUid],
      title: liTitle.trim(),
      type: liType,
      url: liUrl.trim(),
      instructions: liInstructions.trim(),
      releaseDate: getMyanmarTodayIso(),
      dueDate: liDueDate,
      order: lessonItems.length + 1,
      published: true,
      createdBy: teacherUid,
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, lessonItems: [...prev.lessonItems, item] }));
    } else {
      await saveLessonItem(item);
      try {
        await syncLessonItemToClassLessons({
          item,
          cohorts: classes,
          sessions,
          existingClassLessons: classLessonsDocs,
          actor: teacherActor,
        });
      } catch {
        // Non-fatal fallback
      }
    }
    setLiTitle('');
    setLiInstructions('');
    setLiTargetSessionId('');
    setFeedbackBanner(
      chosenClass
        ? `Uploaded "${item.title}" to ${chosenClass.name} and synced live to Student Portal.`
        : `Uploaded "${item.title}" to Level ${effectiveLevelId} Unit ${liUnitNum} and synced live to Student Portal.`
    );
  };

  const handleDeleteLessonItem = async (id: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        lessonItems: prev.lessonItems.filter((li) => li.id !== id),
      }));
    } else {
      await deleteLessonItem(id);
    }
  };

  const myLevelIds = useMemo(() => Array.from(new Set(classes.map((c) => c.levelId))), [classes]);

  const teacherActor = useMemo(
    () => ({
      uid: teacherUid,
      email: effectiveProfile?.email || '',
      role: effectiveProfile?.role || 'teacher',
    }),
    [teacherUid, effectiveProfile]
  );

  // Derive student roster strictly from teacher's enrollments (respects /users PII isolation!)
  const enrolledStudentProfiles: UserProfile[] = useMemo(() => {
    const map = new Map<string, UserProfile>();
    const demoUsersById = new Map((demoData.users || []).map((u) => [u.uid, u]));
    enrollments.forEach((e) => {
      if (!map.has(e.studentId)) {
        const demoMatch = useLocalDemo ? demoUsersById.get(e.studentId) : undefined;
        map.set(e.studentId, {
          uid: e.studentId,
          email: e.studentEmail || demoMatch?.email || '',
          displayName: e.studentName,
          role: 'student',
          guardianUid: e.guardianUid || '',
          city: demoMatch?.city,
          country: demoMatch?.country,
          countryName: demoMatch?.countryName,
          timeZone: demoMatch?.timeZone,
          status: 'Active',
          createdAt: e.createdAt,
          updatedAt: e.updatedAt,
        });
      }
    });
    return Array.from(map.values());
  }, [enrollments, demoData.users, useLocalDemo]);

  const getStudentTimesForSession = (sess: ClassSession): string[] => {
    const stuProfiles = enrolledStudentProfiles.filter((s) =>
      (sess.studentIds || []).includes(s.uid)
    );
    const normViewerTz = normalizeTimeZone(userTimeZone);
    const normSchoolTz = normalizeTimeZone(schoolTimeZone);
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const stu of stuProfiles) {
      if (!stu.timeZone) continue;
      const tz = normalizeTimeZone(stu.timeZone);
      if (tz === normViewerTz || tz === normSchoolTz) continue;
      if (seen.has(tz)) continue;
      seen.add(tz);
      const fmt = formatSessionLocalTime({
        startAtUtc: sess.startAtUtc,
        endAtUtc: sess.endAtUtc,
        date: sess.date,
        startTimeMmt: sess.startTimeMmt,
        endTimeMmt: sess.endTimeMmt,
        sourceTimeZone: sess.createdInTimeZone || schoolTimeZone,
        targetTimeZone: tz,
        schoolTimeZone,
        contextLabel: '',
      });
      labels.push(
        fmt.dateShifted
          ? `${fmt.localDateShort} ${fmt.localTimeShort} ${fmt.cityLabel}`
          : `${fmt.localTimeShort} ${fmt.cityLabel}`
      );
    }
    return labels;
  };

  const pendingMarkingCount = useMemo(
    () =>
      countPendingMarkingItems(submissions, quizAttempts, null, {
        classes,
        users: enrolledStudentProfiles,
        drafts: markingDrafts,
        extraStaffUids: teacherUid ? [teacherUid] : [],
      }),
    [submissions, quizAttempts, classes, enrolledStudentProfiles, markingDrafts, teacherUid]
  );

  // Phase 3: Current month teaching hours derived from teacher's own scheduled sessions
  const currentMonth = getMyanmarTodayIso().slice(0, 7);
  const currentMonthTeaching = useMemo(() => {
    const monthSessions = sessions.filter((s) => s.date.startsWith(currentMonth));
    const totalHours = Number(
      monthSessions.reduce((sum, s) => sum + (Number(s.durationHours) || 0), 0).toFixed(2)
    );
    return {
      month: currentMonth,
      sessionsCount: monthSessions.length,
      totalHours,
    };
  }, [sessions, currentMonth]);

  const sortedPayroll = useMemo(
    () => [...payroll].sort((a, b) => b.month.localeCompare(a.month)),
    [payroll]
  );

  const handleTeacherApproveSubmission = async (params: {
    submission: Submission;
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
    isEdit?: boolean;
  }) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const scorePct = Math.round((params.score / Math.max(1, params.maxScore)) * 100);
      const updatedSub: Submission = {
        ...params.submission,
        status: 'Graded',
        rubricScores: params.rubricScores,
        score: params.score,
        maxScore: params.maxScore,
        approvedFeedback: params.approvedFeedback,
        markedBy: teacherUid,
        gradedAt: now,
      };
      const newGrade: Grade = {
        id: sanitizeId(`grd_sub_${params.submission.id}`),
        studentId: params.submission.studentId,
        studentName: params.submission.studentName,
        guardianUid: params.submission.guardianUid || '',
        classId: params.submission.classId,
        className: params.submission.className,
        levelId: params.submission.levelId,
        teacherIds: params.submission.teacherIds,
        category: 'continuous',
        assessmentType: params.submission.assessmentType === 'Speaking' ? 'Speaking' : 'Writing',
        title: params.submission.title,
        score: params.score,
        maxScore: params.maxScore,
        scorePct,
        rubricScores: params.rubricScores,
        feedback: params.approvedFeedback,
        recordedBy: teacherUid,
        recordedAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        submissions: prev.submissions.map((s) => (s.id === updatedSub.id ? updatedSub : s)),
        grades: [...prev.grades.filter((g) => g.id !== newGrade.id), newGrade],
      }));
    } else {
      const { updatedSubmission, grade } = await gradeSubmission({ ...params, actor: teacherActor });
      setSubmissions((prev) =>
        prev.some((s) => s.id === updatedSubmission.id)
          ? prev.map((s) => (s.id === updatedSubmission.id ? updatedSubmission : s))
          : [updatedSubmission, ...prev]
      );
      setGrades((prev) => [...prev.filter((g) => g.id !== grade.id), grade]);
      if (params.submission.quizId && params.submission.studentId) {
        const now = updatedSubmission.gradedAt || new Date().toISOString();
        setQuizAttempts((prev) =>
          prev.map((qa) => {
            if (qa.studentId !== params.submission.studentId || qa.quizId !== params.submission.quizId) {
              return qa;
            }
            const isSpeaking =
              params.submission.assessmentType === 'Speaking' ||
              params.submission.rubricType === 'speaking' ||
              qa.optionalSpeakingStatus === 'waiting_teacher';
            return {
              ...qa,
              teacherReviewNeeded: false,
              status: 'Graded',
              ...(isSpeaking
                ? {
                    optionalSpeakingStatus: 'graded' as const,
                    optionalSpeakingScore: updatedSubmission.score,
                    optionalSpeakingMaxScore: updatedSubmission.maxScore,
                  }
                : {}),
              manualOverrideReason: updatedSubmission.approvedFeedback || '',
              overriddenBy: teacherActor.email,
              overriddenAt: now,
            };
          })
        );
      }
    }
    setFeedbackBanner(params.isEdit ? 'Updated' : `Returned to ${params.submission.studentName}`);
  };

  const handleTeacherApproveAttemptReview = async (params: {
    attempt: QuizAttempt;
    className?: string;
    rubricType?: 'writing' | 'speaking';
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
    isEdit?: boolean;
  }) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const scorePct = Math.round((params.score / Math.max(1, params.maxScore)) * 100);
      const isSpeaking =
        params.rubricType === 'speaking' ||
        params.attempt.optionalSpeakingStatus === 'waiting_teacher' ||
        params.attempt.optionalSpeakingStatus === 'graded';
      const nextAnswers = (params.attempt.answers || []).map((ans) =>
        ans.status === 'Waiting for teacher' ||
        ans.needsTeacherReview ||
        (params.isEdit && ans.status === 'Approved')
          ? {
              ...ans,
              status: 'Approved' as const,
              needsTeacherReview: false,
              teacherScore: params.score,
              teacherComment: params.approvedFeedback,
            }
          : ans
      );
      const updatedAttempt: QuizAttempt = {
        ...params.attempt,
        answers: nextAnswers,
        teacherReviewNeeded: false,
        status: 'Graded',
        ...(isSpeaking
          ? {
              optionalSpeakingStatus: 'graded' as const,
              optionalSpeakingScore: params.score,
              optionalSpeakingMaxScore: params.maxScore,
            }
          : {}),
        manualOverrideReason: params.approvedFeedback,
        overriddenBy: teacherActor.email,
        overriddenAt: now,
      };
      const newGrade: Grade = {
        id: sanitizeId(`grd_qa_${params.attempt.id}`),
        studentId: params.attempt.studentId,
        studentName: params.attempt.studentName,
        guardianUid: params.attempt.guardianUid || '',
        classId: params.attempt.classId || 'general',
        className: params.className || `Level ${params.attempt.levelId}`,
        levelId: params.attempt.levelId,
        teacherIds: params.attempt.teacherIds || [teacherUid],
        category: 'continuous',
        assessmentType: isSpeaking ? 'Speaking' : 'Writing',
        title: params.attempt.quizTitle,
        score: params.score,
        maxScore: params.maxScore,
        scorePct,
        rubricScores: params.rubricScores,
        feedback: params.approvedFeedback,
        recordedBy: teacherUid,
        recordedAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        quizAttempts: prev.quizAttempts.map((a) =>
          a.id === updatedAttempt.id ? updatedAttempt : a
        ),
        grades: [...prev.grades.filter((g) => g.id !== newGrade.id), newGrade],
      }));
    } else {
      const { updatedAttempt, grade } = await gradeQuizAttemptReview({ ...params, actor: teacherActor });
      setQuizAttempts((prev) =>
        prev.some((a) => a.id === updatedAttempt.id)
          ? prev.map((a) => (a.id === updatedAttempt.id ? updatedAttempt : a))
          : [updatedAttempt, ...prev]
      );
      setGrades((prev) => [...prev.filter((g) => g.id !== grade.id), grade]);
    }
    setFeedbackBanner(params.isEdit ? 'Updated' : `Returned to ${params.attempt.studentName}`);
  };

  const handleTeacherSaveQuiz = async (
    quiz: Omit<Quiz, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: string }
  ) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const id = quiz.id || `quiz_demo_${Date.now()}`;
      const saved: Quiz = {
        ...quiz,
        id,
        createdAt: quiz.createdAt || now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        quizzes: [saved, ...prev.quizzes.filter((q) => q.id !== id)],
      }));
    } else {
      await saveQuiz(quiz, teacherActor);
    }
    setFeedbackBanner(`Saved "${quiz.title}".`);
  };

  const handleTeacherDeleteQuiz = async (quizId: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, quizzes: prev.quizzes.filter((q) => q.id !== quizId) }));
    } else {
      await deleteQuiz(quizId, teacherActor);
    }
  };

  const handleTeacherSaveBankItem = async (item: QuestionBankItem) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const saved: QuestionBankItem = {
        ...item,
        id: item.id || `qb_demo_${Date.now()}`,
        authorName: 'Teacher Hein',
        status: 'Approved',
        createdAt: item.createdAt || now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        questionBank: [saved, ...(prev.questionBank || []).filter((b) => b.id !== saved.id)],
      }));
    } else {
      await saveQuestionBankItem(item, teacherActor);
    }
  };

  const handleTeacherDeleteBankItem = async (itemId: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        questionBank: (prev.questionBank || []).filter((b) => b.id !== itemId),
      }));
    } else {
      await deleteQuestionBankItem(itemId, teacherActor);
    }
  };

  const handleTeacherSaveDraft = async (draft: QuestionBankItem) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const saved: QuestionBankItem = {
        ...draft,
        id: draft.id || `qdraft_demo_${Date.now()}`,
        authorName: 'Teacher Hein',
        status: 'Draft',
        createdAt: draft.createdAt || now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        questionDrafts: [saved, ...(prev.questionDrafts || []).filter((d) => d.id !== saved.id)],
      }));
    } else {
      await saveQuestionDraft(draft);
    }
  };

  const handleTeacherDeleteDraft = async (draftId: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        questionDrafts: (prev.questionDrafts || []).filter((d) => d.id !== draftId),
      }));
    } else {
      await deleteQuestionDraft(draftId);
    }
  };

  const handleTeacherApproveDraft = async (draft: QuestionBankItem) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const approved: QuestionBankItem = {
        ...draft,
        id: `qb_demo_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        authorName: 'Teacher Hein',
        status: 'Approved',
        createdAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        questionBank: [approved, ...(prev.questionBank || [])],
        questionDrafts: (prev.questionDrafts || []).filter((d) => d.id !== draft.id),
      }));
    } else {
      await approveQuestionDraft(draft, teacherActor);
    }
  };

  const handleTeacherOverrideAttemptScore = async (params: {
    attempt: QuizAttempt;
    newScore: number;
    reason: string;
  }) => {
    if (useLocalDemo) {
      const clamped = Math.max(0, Math.min(params.attempt.maxScore, params.newScore));
      const newPct =
        params.attempt.maxScore > 0 ? Math.round((clamped / params.attempt.maxScore) * 100) : 0;
      const entry = {
        previousScore: params.attempt.score,
        newScore: clamped,
        reason: params.reason,
        overriddenBy: teacherActor.email,
        overriddenAt: new Date().toISOString(),
      };
      const updated: QuizAttempt = {
        ...params.attempt,
        score: clamped,
        scorePct: newPct,
        overrideHistory: [...(params.attempt.overrideHistory || []), entry],
      };
      setDemoData((prev) => ({
        ...prev,
        quizAttempts: prev.quizAttempts.map((a) => (a.id === updated.id ? updated : a)),
      }));
    } else {
      await overrideQuizAttemptScore({ ...params, actor: teacherActor });
    }
  };

  const handleTeacherSaveGrade = async (
    grade: Omit<Grade, 'id' | 'scorePct' | 'recordedAt' | 'updatedAt'> & { id?: string }
  ) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const scorePct = Math.round((grade.score / Math.max(1, grade.maxScore)) * 100);
      const created: Grade = {
        ...grade,
        id: grade.id || `grd_demo_${Date.now()}`,
        scorePct,
        recordedBy: teacherUid,
        recordedAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        grades: [...prev.grades.filter((g) => g.id !== created.id), created],
      }));
    } else {
      await saveGrade(grade, teacherActor);
    }
  };

  const handleTeacherSaveReport = async (
    report: Omit<ReportCard, 'id' | 'issuedAt'> & { id?: string }
  ): Promise<ReportCard> => {
    if (useLocalDemo) {
      const created: ReportCard = {
        ...report,
        id: report.id || sanitizeId(`rc_${report.studentId}_${report.classId}`),
        issuedAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        reportCards: [...prev.reportCards.filter((r) => r.id !== created.id), created],
      }));
      return created;
    }
    return saveReportCard(report, teacherActor);
  };

  const handleTeacherIssueCert = async (
    cert: Omit<Certificate, 'issuedAt' | 'revoked'>
  ): Promise<Certificate> => {
    if (useLocalDemo) {
      const created: Certificate = {
        ...cert,
        issuedAt: new Date().toISOString(),
        revoked: false,
      };
      setDemoData((prev) => ({
        ...prev,
        certificates: [...prev.certificates.filter((c) => c.id !== created.id), created],
      }));
      return created;
    }
    return issueCertificate(cert, teacherActor);
  };

  // Phase 5A: Sorted teacher lessons, drag-and-drop reorder, teacher-scoped global search & mobile bottom bar
  const sortedTeacherLessons = useMemo(
    () =>
      lessonItems
        .filter(
          (li) => myLevelIds.length === 0 || myLevelIds.some((lvl) => isSameLevel(lvl, li.levelId))
        )
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
    [lessonItems, myLevelIds]
  );

  const handleReorderTeacherLessons = async (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const list = [...sortedTeacherLessons];
    const fromIdx = list.findIndex((x) => x.id === fromId);
    const toIdx = list.findIndex((x) => x.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const reindexed = list.map((item, idx) => ({ ...item, order: idx + 1 }));
    const orderMap = new Map(reindexed.map((x) => [x.id, x.order]));

    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        lessonItems: prev.lessonItems.map((li) =>
          orderMap.has(li.id) ? { ...li, order: orderMap.get(li.id)! } : li
        ),
      }));
    } else {
      await reorderItemsOrder(
        'lessonItems',
        reindexed.map((x) => ({ id: x.id, order: x.order }))
      );
    }
    setFeedbackBanner('Updated lesson order.');
  };

  const teacherSearchItems = useMemo<GlobalSearchItem[]>(() => {
    const items: GlobalSearchItem[] = [];
    for (const c of classes) {
      items.push({
        id: `t_cls_${c.id}`,
        category: 'Class',
        title: c.name,
        subtitle: `${c.levelId} · ${safeList(c.scheduleDays).join(', ')} ${c.scheduleTimeMmt || ''} MMT`.trim(),
        badge: c.joinCode,
        onSelect: () => setActiveTab('classes'),
      });
    }
    for (const enr of enrollments) {
      items.push({
        id: `t_stu_${enr.id}`,
        category: 'Student',
        title: enr.studentName,
        subtitle: `${enr.className} · ${enr.levelId}`,
        badge: enr.status,
        onSelect: () => setActiveTab('progress'),
      });
    }
    for (const li of sortedTeacherLessons) {
      items.push({
        id: `t_li_${li.id}`,
        category: 'Lesson',
        title: li.title,
        subtitle: `${li.levelId} Unit ${li.unitNumber} · ${li.type}`,
        badge: li.topic || li.levelId,
        onSelect: () => {
          setActiveTab('lessons');
          setStudentPreview({ kind: 'lesson', lesson: li });
        },
      });
    }
    for (const qz of quizzes) {
      items.push({
        id: `t_qz_${qz.id}`,
        category: 'Quiz',
        title: qz.title,
        subtitle: `${qz.levelId} · ${qz.questions.length} questions`,
        badge: qz.published ? 'Published' : 'Draft',
        onSelect: () => setActiveTab('quizzes'),
      });
    }
    return items;
  }, [classes, enrollments, sortedTeacherLessons, quizzes]);

  const openMobileDrawerRef = useRef<(() => void) | null>(null);
  const pendingReschedulesCount = useMemo(
    () => rescheduleRequests.filter((r) => r.status === 'Pending').length,
    [rescheduleRequests]
  );

  const guideBadgeInfo = computeGuideBadgeText('teacher', localGuideProgress);

  const teacherSidebarGroups: SidebarNavGroup[] = [
    {
      title: t('nav.today'),
      items: [
        {
          id: 'guide',
          label: t('nav.howToUse', 'How to use'),
          icon: <Sparkles className="w-[18px] h-[18px] text-[#FFD23F]" />,
          active: activeTab === 'guide',
          badge: guideBadgeInfo.isFinished ? undefined : guideBadgeInfo.badgeText,
          onClick: () => selectTeacherTab('guide'),
        },
        {
          id: 'attendance',
          label: t('nav.attendance'),
          icon: <ClipboardCheck className="w-[18px] h-[18px]" />,
          active: activeTab === 'attendance',
          onClick: () => selectTeacherTab('attendance'),
        },
        {
          id: 'my_students',
          label: t('nav.myStudents', 'My Students'),
          icon: <Activity className="w-[18px] h-[18px]" />,
          active: activeTab === 'my_students',
          onClick: () => {
            setMonitorClassFilter('ALL');
            selectTeacherTab('my_students');
          },
        },
        {
          id: 'schedule',
          label: t('nav.schedule'),
          icon: <CalendarDays className="w-[18px] h-[18px]" />,
          active: activeTab === 'schedule',
          badge: pendingReschedulesCount,
          onClick: () => selectTeacherTab('schedule'),
        },
      ],
    },
    {
      title: t('teacher.myClasses'),
      items: [
        {
          id: 'content',
          label: t('nav.contentStudio'),
          icon: <Layers className="w-[18px] h-[18px]" />,
          active: activeTab === 'content',
          onClick: () => selectTeacherTab('content'),
        },
        {
          id: 'classes',
          label: t('nav.myClasses'),
          icon: <Users className="w-[18px] h-[18px]" />,
          active: activeTab === 'classes',
          onClick: () => selectTeacherTab('classes'),
        },
        {
          id: 'lessons',
          label: t('nav.lessons'),
          icon: <BookOpen className="w-[18px] h-[18px]" />,
          active: activeTab === 'lessons',
          onClick: () => selectTeacherTab('lessons'),
        },
        {
          id: 'homework',
          label: t('nav.homework', 'Homework'),
          icon: <FileCheck2 className="w-[18px] h-[18px]" />,
          active: activeTab === 'homework',
          onClick: () => selectTeacherTab('homework'),
        },
        {
          id: 'exams',
          label: t('nav.exams', 'Exams'),
          icon: <ClipboardCheck className="w-[18px] h-[18px]" />,
          active: activeTab === 'exams',
          onClick: () => selectTeacherTab('exams'),
        },
        {
          id: 'marking',
          label: t('nav.marking'),
          icon: <Inbox className="w-[18px] h-[18px]" />,
          active: activeTab === 'marking',
          badge: pendingMarkingCount,
          onClick: () => selectTeacherTab('marking'),
        },
        {
          id: 'gradebook',
          label: t('nav.reports'),
          icon: <Award className="w-[18px] h-[18px]" />,
          active: activeTab === 'gradebook',
          onClick: () => selectTeacherTab('gradebook'),
        },
      ],
    },
    {
      title: t('nav.students'),
      items: [
        {
          id: 'results',
          label: t('nav.results'),
          icon: <BarChart3 className="w-[18px] h-[18px]" />,
          active: activeTab === 'results',
          onClick: () => selectTeacherTab('results'),
        },
        {
          id: 'progress',
          label: t('nav.myProgress'),
          icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
          active: activeTab === 'progress',
          onClick: () => selectTeacherTab('progress'),
        },
        {
          id: 'comms',
          label: t('nav.messages'),
          icon: <Megaphone className="w-[18px] h-[18px]" />,
          active: activeTab === 'comms',
          onClick: () => selectTeacherTab('comms'),
        },
        {
          id: 'payroll',
          label: t('teacher.myHoursPayroll'),
          icon: <Wallet className="w-[18px] h-[18px]" />,
          active: activeTab === 'payroll',
          onClick: () => selectTeacherTab('payroll'),
        },
      ],
    },
  ];

  const teacherAlertCount = pendingMarkingCount + pendingReschedulesCount + atRiskStudents.length;

  const teacherNotificationBanner: NotificationBannerConfig | null =
    teacherAlertCount > 0
      ? {
          id: `teacher-alerts-${teacherAlertCount}`,
          count: teacherAlertCount,
          title:
            pendingMarkingCount > 0
              ? `${pendingMarkingCount} submission${pendingMarkingCount !== 1 ? 's' : ''} ready for your feedback`
              : atRiskStudents.length > 0
                ? `${atRiskStudents.length} student${atRiskStudents.length !== 1 ? 's' : ''} missed 2 consecutive classes`
                : `${pendingReschedulesCount} schedule request${pendingReschedulesCount !== 1 ? 's' : ''} waiting`,
          detail: [
            pendingMarkingCount > 0 ? `${pendingMarkingCount} to mark` : null,
            pendingReschedulesCount > 0 ? `${pendingReschedulesCount} reschedule requests` : null,
            atRiskStudents.length > 0 ? `${atRiskStudents.length} at-risk attendance` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          timeLabel: 'Myanmar Time (MMT)',
          actions: [
            {
              label: pendingMarkingCount > 0 ? `Open marking (${pendingMarkingCount})` : 'View schedule',
              onClick: () => setActiveTab(pendingMarkingCount > 0 ? 'marking' : 'schedule'),
            },
            {
              label: 'Message class',
              onClick: () => setActiveTab('comms'),
            },
          ],
        }
      : null;

  const teacherPageHeader: PageHeaderConfig = (() => {
    switch (activeTab) {
      case 'attendance':
        return {
          title: t('student.welcomeBack', { name: effectiveProfile?.displayName || t('roles.teacher') }),
          summary: t('teacher.todaySchedule'),
          primaryAction:
            pendingMarkingCount > 0 ? (
              <button
                type="button"
                onClick={() => setActiveTab('marking')}
                className="hq-btn-primary"
              >
                <Inbox className="w-4 h-4" />
                {t('nav.marking')} ({pendingMarkingCount})
              </button>
            ) : undefined,
        };
      case 'schedule':
        return {
          title: t('nav.schedule'),
          summary: t('teacher.todaySchedule'),
        };
      case 'classes':
        return {
          title: t('teacher.myClasses'),
          summary: t('teacher.todaySchedule'),
        };
      case 'lessons':
        return {
          title: t('nav.lessons'),
          summary: t('teacher.lessonNotes'),
        };
      case 'homework':
        return {
          title: t('nav.homework', 'Homework'),
          summary: t('homework.staffHeaderSummary', 'Set class homework, remind students, and return marked feedback.'),
        };
      case 'exams':
        return {
          title: t('nav.exams', 'Exams'),
          summary: t('nav.examStaffSub', 'Create timed exams, watch progress and mark papers.'),
        };
      case 'quizzes':
        return {
          title: t('nav.homework', 'Homework'),
          summary: t('homework.staffHeaderSummary', 'Set class homework, remind students, and return marked feedback.'),
        };
      case 'marking':
        return {
          title: t('teacher.markingQueue'),
          summary: t('teacher.teacherFeedback'),
        };
      case 'gradebook':
        return {
          title: t('nav.reports'),
          summary: t('teacher.teacherFeedback'),
        };
      case 'progress':
        return {
          title: t('nav.myProgress'),
          summary: t('teacher.myClasses'),
        };
      case 'comms':
        return {
          title: t('nav.messages'),
          summary: t('teacher.myClasses'),
        };
      case 'content':
        return {
          title: t('nav.contentStudio'),
          summary: t('teacher.lessonNotes'),
        };
      case 'results':
        return {
          title: t('nav.results'),
          summary: t('teacher.myClasses'),
        };
      case 'payroll':
        return {
          title: t('teacher.myHoursPayroll'),
          summary: t('teacher.myHoursPayroll'),
        };
      case 'guide':
        return {
          title: t('nav.howToUse', 'How to use'),
          summary: '6 Easy Steps to Use Heinfinity English (Teacher Guide)',
        };
      case 'my_students':
        return {
          title: t('nav.myStudents', 'My Students (Live Activity & Progress)'),
          summary: 'See who is online, what they are doing right now, and full progress for your assigned students',
        };
    }
  })();

  const teacherMobileBottomTabs: MobileBottomTab[] = [
    {
      id: 'attendance',
      label: t('nav.today'),
      icon: <ClipboardCheck className="w-5 h-5" />,
      active: activeTab === 'attendance',
      onClick: () => selectTeacherTab('attendance'),
    },
    {
      id: 'my_students',
      label: t('nav.myStudents', 'Students'),
      icon: <Activity className="w-5 h-5" />,
      active: activeTab === 'my_students',
      onClick: () => selectTeacherTab('my_students'),
    },
    {
      id: 'content',
      label: t('nav.contentStudio'),
      icon: <Layers className="w-5 h-5" />,
      active: activeTab === 'content',
      onClick: () => selectTeacherTab('content'),
    },
    {
      id: 'marking',
      label: t('nav.marking'),
      icon: <Inbox className="w-5 h-5" />,
      active: activeTab === 'marking',
      onClick: () => selectTeacherTab('marking'),
      badge: pendingMarkingCount,
    },
    {
      id: 'more',
      label: t('common.menu'),
      icon: <Menu className="w-5 h-5" />,
      active: false,
      onClick: () => openMobileDrawerRef.current?.(),
    },
  ];

  return (
    <Layout
      sidebarGroups={teacherSidebarGroups}
      portalSubtitle={t('roles.teacherWorkspace')}
      pageHeader={teacherPageHeader}
      notificationBanner={teacherNotificationBanner}
      searchItems={teacherSearchItems}
      mobileBottomTabs={teacherMobileBottomTabs}
      fullWidth={activeTab === 'content' || activeTab === 'my_students'}
      seasonalMode={
        ['attendance', 'guide', 'my_students', 'schedule', 'classes', 'comms'].includes(activeTab)
          ? 'staff'
          : 'none'
      }
      onOpenGuide={() => selectTeacherTab('guide')}
      onOpenMobileDrawerRef={(fn) => {
        openMobileDrawerRef.current = fn;
      }}
    >
      <div className="space-y-6">
        <FirstSignInTourModal
          role="teacher"
          profile={
            effectiveProfile
              ? { ...effectiveProfile, guideProgress: localGuideProgress }
              : null
          }
          onStartTour={() => selectTeacherTab('guide')}
          onProgressUpdated={(next) => setLocalGuideProgress(next)}
        />

        {activeSpotlight && activeTab === 'guide' && (
          <SpotlightTooltipBanner
            spotlight={activeSpotlight}
            onBackToGuide={() => {
              setActiveSpotlight(null);
              selectTeacherTab('guide');
            }}
            onDismiss={() => setActiveSpotlight(null)}
          />
        )}

        {activeTab === 'guide' && (
          <InteractiveGuideWorkspace
            role="teacher"
            profile={
              effectiveProfile
                ? { ...effectiveProfile, guideProgress: localGuideProgress }
                : null
            }
            onProgressUpdated={(next) => setLocalGuideProgress(next)}
            onNavigateToStepTarget={(targetTab, spotlight) => {
              setActiveSpotlight(spotlight);
              selectTeacherTab(targetTab as TeacherTab);
            }}
          />
        )}

        {activeTab === 'my_students' && (
          <StudentActivityMonitorWorkspace
            viewerProfile={effectiveProfile}
            isOwnerOrAdmin={false}
            users={enrolledStudentProfiles}
            classes={classes}
            enrollments={enrollments}
            levels={levels}
            sessions={sessions}
            attendance={attendance}
            quizzes={quizzes}
            quizAttempts={quizAttempts}
            submissions={submissions}
            lessonItems={lessonItems}
            studentMastery={studentMastery}
            messages={messages}
            initialClassFilter={monitorClassFilter}
            onOpenMarkingQueue={(studentId, itemId) => {
              setMarkingStudentFilter(studentId || null);
              setMarkingItemFilter(itemId || null);
              selectTeacherTab('marking');
            }}
          />
        )}
        {/* At-Risk Alert Banner (2 consecutive absences) */}
        {atRiskStudents.length > 0 && (
          <div className="rounded-2xl p-4 bg-[#FCEBEA] dark:bg-[#C4342D]/15 border border-[#C4342D]/25 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#C4342D] dark:text-[#F48A84] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-sm text-[#A42620] dark:text-[#F48A84]">
                  At-risk attendance ({atRiskStudents.length} student{atRiskStudents.length > 1 ? 's' : ''})
                </div>
                <p className="text-xs text-[#6E6468] dark:text-[#CFC3C7] mt-0.5">
                  {atRiskStudents.map((s) => `${s.studentName} (${s.className})`).join(', ')} missed 2 consecutive classes.
                </p>
              </div>
            </div>
            <StatusChip label="At Risk" tone="danger" />
          </div>
        )}

        {feedbackBanner && (
          <div className="rounded-2xl px-4 py-3 bg-[#E8F5EE] dark:bg-[#2E8B57]/15 border border-[#2E8B57]/30 flex items-center justify-between text-sm font-medium text-[#1F6A41] dark:text-[#86E2B0]">
            <span>{feedbackBanner}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="underline text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* PART 7: TEACHER RESULTS & MASTERY (/teach/results) */}
        {activeTab === 'results' && (
          <StaffResultsWorkspace
            role="teacher"
            actor={{
              uid: teacherUid,
              email: effectiveProfile?.email || '',
              role: effectiveProfile?.role || 'teacher',
              displayName: effectiveProfile?.displayName || 'Teacher',
            }}
            levels={levels}
            classes={classes}
            students={enrolledStudentProfiles}
            quizzes={quizzes}
            questionBank={questionBank}
            attempts={quizAttempts}
            unitProgress={unitProgress}
            submissions={submissions}
            masteryDocs={studentMastery}
            markingDrafts={markingDrafts}
            onAssignWeakTagPractice={async (params) => {
              const targetClass = classes.find((c) => c.id === params.classId) || classes[0];
              if (useLocalDemo) {
                const now = new Date().toISOString();
                const assignedQuiz: Quiz = {
                  id: sanitizeId(`qz_tag_${params.levelId}_u${params.unitNumber}_${params.tag}_${Date.now()}`),
                  title: `Targeted Practice: ${params.tag} (${params.targetLabel})`,
                  levelId: params.levelId,
                  classId: targetClass?.id || '',
                  unitNumber: params.unitNumber,
                  skill: params.skill,
                  mode: 'practice',
                  countsTowardGrade: false,
                  teacherIds: Array.from(new Set([teacherUid, ...(targetClass?.teacherIds || [])])),
                  passingScorePct: 70,
                  published: true,
                  showAnswersMode: 'after_submit',
                  maxScore: params.questions.reduce((s, q) => s + (q.points || 1), 0),
                  questions: params.questions,
                  createdBy: teacherUid,
                  createdAt: now,
                  updatedAt: now,
                };
                setDemoData((prev) => ({
                  ...prev,
                  quizzes: [assignedQuiz, ...prev.quizzes],
                }));
                setFeedbackBanner(`Assigned "${assignedQuiz.title}" to ${params.targetLabel}.`);
                return;
              }
              const saved = await assignWeakTagPracticeQuiz({
                tag: params.tag,
                levelId: params.levelId,
                unitNumber: params.unitNumber,
                skill: params.skill,
                questions: params.questions,
                classId: targetClass?.id || '',
                teacherIds: Array.from(new Set([teacherUid, ...(targetClass?.teacherIds || [])])),
                targetLabel: params.targetLabel,
                actor: {
                  ...teacherActor,
                  displayName: effectiveProfile?.displayName || 'Teacher',
                },
              });
              setFeedbackBanner(`Assigned "${saved.title}" to ${params.targetLabel}.`);
            }}
            onUpdateQuizReleaseMode={async (quiz, classId, mode) => {
              const updatedQuiz: Quiz = {
                ...quiz,
                releaseModeByClass: {
                  ...(quiz.releaseModeByClass || {}),
                  [classId]: mode,
                },
                updatedAt: new Date().toISOString(),
              };
              await handleTeacherSaveQuiz(updatedQuiz);
              const modeLabel =
                mode === 'open_now'
                  ? 'Open now'
                  : mode === 'hidden'
                    ? 'Hidden'
                    : 'Follow schedule';
              setFeedbackBanner(`Updated "${quiz.title}" release mode to ${modeLabel}.`);
            }}
            onUpdateQuizSpeakingMode={async (quiz, classId, mode) => {
              const updatedQuiz: Quiz = {
                ...quiz,
                speakingModeByClass: {
                  ...(quiz.speakingModeByClass || {}),
                  [classId]: mode,
                },
                editedByOwner: true,
                updatedAt: new Date().toISOString(),
              };
              await handleTeacherSaveQuiz(updatedQuiz);
              const modeLabel =
                mode === 'required' ? 'Required' : mode === 'hidden' ? 'Hidden' : 'Optional';
              setFeedbackBanner(`Updated "${quiz.title}" Speaking setting for this class to ${modeLabel}.`);
            }}
            onOpenMarkingQueue={() => setActiveTab('marking')}
            onNotify={(msg) => setFeedbackBanner(msg)}
          />
        )}

        {/* PART 6A/6B: CONTENT STUDIO (/teach/content) */}
        {activeTab === 'content' && (
          <ContentStudioWorkspace
            role="teacher"
            isTrustedTeacher={isTrustedTeacher}
            actor={{
              uid: teacherUid,
              email: effectiveProfile?.email || '',
              displayName: effectiveProfile?.displayName || 'Teacher',
              role: 'teacher',
            }}
            levels={levels}
            courses={courses}
            classes={classes}
            students={[]}
            contentLessons={contentLessons}
            assessments={studioAssessments}
            lessonTemplates={lessonTemplates}
            testBlueprints={testBlueprints}
            quizzes={quizzes}
            questionBank={questionBank}
            rubrics={rubricLibrary}
            quizAttempts={quizAttempts}
            submissions={submissions}
            versionHistory={versionHistory}
            importJobs={importJobs}
            approvals={approvals}
            allowedPracticeDomains={allowedDomains}
            onSaveLesson={async (lesson, recordVersion) => {
              const safeStatus = isTrustedTeacher
                ? lesson.status
                : lesson.status === 'waiting_approval'
                  ? 'waiting_approval'
                  : 'draft';
              const teacherScoped: ContentLessonDoc = {
                ...lesson,
                status: safeStatus,
                authorUid: teacherUid,
                authorName: effectiveProfile?.displayName || effectiveProfile?.email || 'Teacher',
                teacherIds: Array.from(new Set([teacherUid, ...(lesson.teacherIds || [])])),
                locked: false,
              };
              if (useLocalDemo) {
                const saved = { ...teacherScoped, updatedAt: new Date().toISOString() };
                setDemoData((prev) => ({
                  ...prev,
                  contentTree: [
                    saved,
                    ...(prev.contentTree || []).filter((l) => l.id !== saved.id),
                  ],
                }));
                return saved;
              }
              return saveContentLesson(
                teacherScoped,
                { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' },
                Boolean(recordVersion)
              );
            }}
            onDeleteLessonToTrash={async (lesson) => {
              const actor = { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  contentTree: (prev.contentTree || []).filter((l) => l.id !== lesson.id),
                }));
                return;
              }
              await moveToTrash({
                collectionName: 'contentTree',
                docId: lesson.id,
                label: lesson.title,
                payload: lesson,
                actor,
              });
              await deleteContentLesson(lesson.id, actor);
            }}
            onSaveAssessment={async (asm, recordVersion) => {
              const safeStatus = isTrustedTeacher
                ? asm.status
                : asm.status === 'waiting_approval'
                  ? 'waiting_approval'
                  : 'draft';
              const teacherScoped: StudioAssessment = {
                ...asm,
                status: safeStatus,
                authorUid: teacherUid,
                authorName: effectiveProfile?.displayName || effectiveProfile?.email || 'Teacher',
                teacherIds: Array.from(new Set([teacherUid, ...(asm.teacherIds || [])])),
                locked: false,
              };
              if (useLocalDemo) {
                const saved = { ...teacherScoped, updatedAt: new Date().toISOString() };
                setDemoData((prev) => ({
                  ...prev,
                  assessments: [
                    saved,
                    ...(prev.assessments || []).filter((a) => a.id !== saved.id),
                  ],
                }));
                return saved;
              }
              return saveStudioAssessment(
                teacherScoped,
                { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' },
                Boolean(recordVersion)
              );
            }}
            onDeleteAssessmentToTrash={async (asm) => {
              const actor = { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  assessments: (prev.assessments || []).filter((a) => a.id !== asm.id),
                }));
                return;
              }
              await moveToTrash({
                collectionName: 'assessments',
                docId: asm.id,
                label: asm.title,
                payload: asm,
                actor,
              });
              await deleteStudioAssessment(asm.id, actor);
            }}
            onSaveTemplate={async (tpl) => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  lessonTemplates: [
                    tpl,
                    ...(prev.lessonTemplates || []).filter((t) => t.id !== tpl.id),
                  ],
                }));
                return tpl;
              }
              return saveLessonTemplate(tpl, {
                uid: teacherUid,
                email: effectiveProfile?.email || '',
                role: 'teacher',
              });
            }}
            onDeleteTemplate={async (tplId) => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  lessonTemplates: (prev.lessonTemplates || []).filter((t) => t.id !== tplId),
                }));
                return;
              }
              await deleteLessonTemplate(tplId);
            }}
            onSaveBlueprint={async (bp) => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  testBlueprints: [
                    bp,
                    ...(prev.testBlueprints || []).filter((b) => b.id !== bp.id),
                  ],
                }));
                return bp;
              }
              return saveTestBlueprint(bp, {
                uid: teacherUid,
                email: effectiveProfile?.email || '',
                role: 'teacher',
              });
            }}
            onImportQuestionsAndQuizzes={async ({ bankItems, quizzes: createdQuizzes, job }) => {
              const actor = { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' };
              const teacherQuizzes = createdQuizzes.map((q) => ({
                ...q,
                teacherIds: Array.from(new Set([teacherUid, ...(q.teacherIds || [])])),
                published: isTrustedTeacher ? q.published : false,
              }));
              if (useLocalDemo) {
                setDemoData((prev) => {
                  const bankMap = new Map((prev.questionBank || []).map((q) => [q.id, q]));
                  bankItems.forEach((b) => bankMap.set(b.id, b));
                  const quizMap = new Map((prev.quizzes || []).map((q) => [q.id, q]));
                  teacherQuizzes.forEach((q) => quizMap.set(q.id, q));
                  return {
                    ...prev,
                    questionBank: Array.from(bankMap.values()),
                    quizzes: Array.from(quizMap.values()),
                    importJobs: [job, ...(prev.importJobs || [])],
                  };
                });
                return;
              }
              await saveQuestionBankBatch(bankItems, actor);
              if (teacherQuizzes.length > 0) {
                await saveQuizzesBatch(teacherQuizzes, actor);
              }
              await saveImportJob(job);
            }}
            onImportLessons={async ({ lessons: importedLessons, job }) => {
              const actor = { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' };
              const scoped = importedLessons.map((l) => ({
                ...l,
                status: 'draft' as const,
                authorUid: teacherUid,
                authorName: effectiveProfile?.displayName || effectiveProfile?.email || 'Teacher',
                teacherIds: Array.from(new Set([teacherUid, ...(l.teacherIds || [])])),
                locked: false,
              }));
              if (useLocalDemo) {
                setDemoData((prev) => {
                  const lessonMap = new Map((prev.contentTree || []).map((l) => [l.id, l]));
                  scoped.forEach((l) => lessonMap.set(l.id, l));
                  return {
                    ...prev,
                    contentTree: Array.from(lessonMap.values()),
                    importJobs: [job, ...(prev.importJobs || [])],
                  };
                });
                return;
              }
              await saveContentLessonsBatch(scoped, actor);
              await saveImportJob(job);
            }}
            onSaveApproval={async (apr) => {
              const actor = { uid: teacherUid, email: effectiveProfile?.email || '', role: 'teacher' };
              const pendingOnly = { ...apr, status: 'pending' as const, authorUid: teacherUid };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  approvals: [
                    pendingOnly,
                    ...(prev.approvals || []).filter((a) => a.id !== pendingOnly.id),
                  ],
                }));
                return pendingOnly;
              }
              return saveContentApproval(pendingOnly, actor);
            }}
            onOpenLegacyQuiz={() => selectTeacherTab('quizzes')}
            onSavePracticeQuiz={handleTeacherSaveQuiz}
            onDeletePracticeQuiz={async (quiz) => {
              await handleTeacherDeleteQuiz(quiz.id);
              setFeedbackBanner(`Deleted "${quiz.title}".`);
            }}
          />
        )}

        {/* TAB 1: TODAY'S SESSIONS & ATTENDANCE */}
        {activeTab === 'attendance' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Session List + Quick Scheduler */}
            <div className="lg:col-span-5 space-y-5">
              <div className="hq-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">My Sessions</h2>
                  <button
                    type="button"
                    onClick={() => selectTeacherTab('schedule')}
                    className="text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline cursor-pointer"
                  >
                    Open full schedule →
                  </button>
                </div>
                {sortedSessions.length === 0 ? (
                  <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                    No sessions scheduled for your assigned classes yet.
                  </p>
                ) : (
                  (() => {
                    const upcomingItems = sortedSessions.filter((s) => {
                      const norm = normalizedSessionMap.get(s.id);
                      return norm ? !norm.isPast : s.date >= getMyanmarTodayIso();
                    });
                    const pastItems = sortedSessions
                      .filter((s) => {
                        const norm = normalizedSessionMap.get(s.id);
                        return norm ? norm.isPast : s.date < getMyanmarTodayIso();
                      })
                      .reverse();

                    const renderMySessionCard = (sess: ClassSession) => {
                      const selected = activeSession?.id === sess.id;
                      const norm = normalizedSessionMap.get(sess.id);
                      const statusLabel =
                        norm?.computedStatus ||
                        (sess.attendanceConfirmed ? 'Attended' : sess.status);
                      const fmt = formatSessionLocalTime({
                        startAtUtc: sess.startAtUtc,
                        endAtUtc: sess.endAtUtc,
                        date: sess.date,
                        startTimeMmt: sess.startTimeMmt,
                        endTimeMmt: sess.endTimeMmt,
                        sourceTimeZone: sess.createdInTimeZone || schoolTimeZone,
                        targetTimeZone: userTimeZone,
                        schoolTimeZone,
                        contextLabel: 'your time',
                      });
                      const stuTimes = getStudentTimesForSession(sess);
                      const sameAsSchool =
                        normalizeTimeZone(userTimeZone) === normalizeTimeZone(schoolTimeZone);

                      return (
                        <button
                          key={sess.id}
                          type="button"
                          onClick={() => setSelectedSessionId(sess.id)}
                          className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                            selected
                              ? 'bg-[#FFF6E0] dark:bg-[#B7791F]/15 border-[#1B1B1F]'
                              : 'bg-[#FFF2EC]/50 dark:bg-[#181417] border-[#1B1B1F]/25 dark:border-[#2E272B] hover:border-[#1B1B1F]'
                          }`}
                        >
                          {/* Line 1: Time in viewer's timezone + Myanmar time */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-xs font-extrabold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[#8A1F31] shrink-0" />
                                <span className="truncate">{fmt.primary}</span>
                              </div>
                              {!sameAsSchool && (
                                <div className="text-[10px] text-[#6E6468] dark:text-neutral-400 pl-5">
                                  {fmt.schoolSecondary}
                                </div>
                              )}
                              {stuTimes.length > 0 && (
                                <div className="text-[10px] text-[#8A1F31] dark:text-[#FF9EB0] pl-5">
                                  Student&apos;s time: {stuTimes.join(' · ')}
                                </div>
                              )}
                            </div>
                            <StatusChip label={statusLabel} />
                          </div>

                          {/* Line 2: Class name + Level tag + Session # */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-xs text-[#1B1B1F] dark:text-white">
                              {norm?.className || sess.className}
                            </span>
                            {norm?.levelDisplay && (
                              <span className="px-1.5 py-0.5 rounded bg-[#8A1F31]/10 text-[#8A1F31] dark:text-[#FF9EB0] text-[10px] font-extrabold">
                                {norm.levelDisplay}
                              </span>
                            )}
                            {norm && norm.sessionNumber > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-[#1B1B1F]/10 dark:bg-white/10 text-[10px] font-bold">
                                Session #{norm.sessionNumber}
                              </span>
                            )}
                          </div>

                          {/* Line 3: Lesson code tag + clean title once */}
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                            {norm?.lessonCode && (
                              <span className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-black/30 border border-[#8A1F31]/20 font-mono text-[10px] font-bold">
                                {norm.lessonCode}
                              </span>
                            )}
                            <span className="truncate">{norm?.cleanLessonTitle || sess.topic}</span>
                          </div>
                        </button>
                      );
                    };

                    return (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                          <span>Upcoming ({upcomingItems.length})</span>
                          <span>Past ({pastItems.length})</span>
                        </div>
                        {upcomingItems.length > 0 ? (
                          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                            {upcomingItems.slice(0, 10).map(renderMySessionCard)}
                          </div>
                        ) : (
                          <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                            No upcoming sessions scheduled.
                          </p>
                        )}
                        {pastItems.length > 0 && (
                          <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                            <button
                              type="button"
                              onClick={() => setShowPastMySessions((p) => !p)}
                              className="w-full flex items-center justify-between text-xs font-bold text-[#6E6468] dark:text-neutral-300 hover:text-[#8A1F31] py-1 cursor-pointer"
                            >
                              <span>Past sessions ({pastItems.length})</span>
                              <span>{showPastMySessions ? 'Hide ▲' : 'Show ▼'}</span>
                            </button>
                            {showPastMySessions && (
                              <div className="mt-2 space-y-2 max-h-[320px] overflow-y-auto pr-1">
                                {pastItems.map(renderMySessionCard)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>

              {/* Schedule Session Form */}
              {classes.length > 0 && (
                <div className="hq-card p-5 space-y-3">
                  <h3 className="text-base font-semibold flex items-center gap-2">
                    <Plus className="w-4 h-4 text-[#8A1F31]" />
                    Schedule New Session
                  </h3>
                  <form onSubmit={handleCreateSession} className="space-y-2.5">
                    <select
                      value={newSessClassId}
                      onChange={(e) => setNewSessClassId(e.target.value)}
                      className="hq-input text-sm"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.levelId})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newSessTopic}
                      onChange={(e) => setNewSessTopic(e.target.value)}
                      placeholder="Session topic (e.g. Unit 4 Speaking Practice)"
                      className="hq-input text-sm"
                      required
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="date"
                        value={newSessDate}
                        onChange={(e) => setNewSessDate(e.target.value)}
                        className="hq-input text-xs"
                        required
                      />
                      <input
                        type="time"
                        value={newSessStart}
                        onChange={(e) => setNewSessStart(e.target.value)}
                        className="hq-input text-xs"
                        required
                      />
                      <input
                        type="time"
                        value={newSessEnd}
                        onChange={(e) => setNewSessEnd(e.target.value)}
                        className="hq-input text-xs"
                        required
                      />
                    </div>
                    <button type="submit" className="hq-btn-secondary w-full text-xs">
                      Add Session
                    </button>
                  </form>
                </div>
              )}
            </div>

            {/* Active Session Attendance & Lesson Notes */}
            <div className="lg:col-span-7 space-y-5">
              {activeSession ? (
                <div className="hq-card p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
                    <div className="space-y-1.5">
                      <h2 className="text-xl font-semibold">{activeSession.className}</h2>
                      <p className="text-sm text-[#6E6468] dark:text-neutral-300">{activeSession.topic}</p>
                      <SessionLocalTimeDisplay
                        startAtUtc={activeSession.startAtUtc}
                        endAtUtc={activeSession.endAtUtc}
                        date={activeSession.date}
                        startTimeMmt={activeSession.startTimeMmt}
                        endTimeMmt={activeSession.endTimeMmt}
                        sourceTimeZone={activeSession.createdInTimeZone || schoolTimeZone}
                        targetTimeZone={userTimeZone}
                        schoolTimeZone={schoolTimeZone}
                        contextLabel="your time"
                        showCalendarButtons
                        compactCalendar
                        eventUid={`sess-${activeSession.id}`}
                        eventTitle={`${activeSession.className} — ${activeSession.topic}`}
                        eventLocation={activeSession.meetingUrl || 'Online'}
                      />
                      {(() => {
                        const stuTimes = getStudentTimesForSession(activeSession);
                        if (stuTimes.length === 0) return null;
                        return (
                          <div className="text-xs font-medium text-[#8A1F31] dark:text-[#FF9EB0] pl-5">
                            Student&apos;s time: {stuTimes.join(' · ')}
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSetLessonSession(activeSession)}
                        className="hq-btn-ghost text-xs"
                        title="Pick any Empower lesson (A1–C1), custom topic, Content Studio lesson, or Review"
                      >
                        <BookOpen className="w-4 h-4" />
                        Set lesson
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cohort = classes.find((c) => c.id === activeSession.classId);
                          if (cohort) {
                            setPrepareSessionTarget({
                              session: activeSession,
                              cohort,
                              initialPreview: false,
                            });
                          }
                        }}
                        className="hq-btn-secondary text-xs"
                        title="Prepare lesson materials, goals, slides, audio, practice & homework for this session"
                      >
                        <Layers className="w-4 h-4 text-[#8A1F31]" />
                        Prepare lesson
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cohort = classes.find((c) => c.id === activeSession.classId);
                          if (cohort) {
                            setPrepareSessionTarget({
                              session: activeSession,
                              cohort,
                              initialPreview: true,
                            });
                          }
                        }}
                        className="hq-btn-ghost text-xs"
                        title="Preview this session's lesson exactly as students see it"
                      >
                        <Eye className="w-4 h-4" />
                        Preview as student
                      </button>
                      {activeSession.meetingUrl && (
                        <a
                          href={activeSession.meetingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hq-btn-primary text-xs"
                        >
                          <Video className="w-4 h-4" />
                          Join class
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={activeWindow?.state === 'future'}
                        onClick={() => handleConfirmSession(activeSession)}
                        className="hq-btn-secondary text-xs disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Confirm Attendance
                      </button>
                      <SessionStatusControl
                        session={activeSession}
                        cohort={classes.find((c) => c.id === activeSession.classId)}
                        attendance={attendance}
                        actor={{
                          uid: teacherUid,
                          email: effectiveProfile?.email || '',
                          displayName: effectiveProfile?.displayName || 'Teacher',
                          role: effectiveRole || 'teacher',
                        }}
                        isDemoSandbox={useLocalDemo}
                        onUpdated={(updated, msg) => {
                          if (useLocalDemo) {
                            setDemoData((prev) => ({
                              ...prev,
                              sessions: prev.sessions.map((s) =>
                                s.id === updated.id ? updated : s
                              ),
                            }));
                          }
                          if (msg) setFeedbackBanner(msg);
                        }}
                        onToast={(msg) => setFeedbackBanner(msg)}
                      />
                    </div>
                  </div>

                  {/* Roster Attendance Controls with Window Enforcement */}
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-[#6E6468] dark:text-neutral-400">
                      Student Attendance Roster (opens 15 min before class · closes 7 days after)
                    </div>

                    {activeWindow?.state === 'future' && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800/50 px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                        <Lock className="w-4 h-4 shrink-0" />
                        <span>
                          Attendance opens 15 min before class. Future session attendance cannot be recorded early.
                        </span>
                      </div>
                    )}

                    {activeWindow?.state === 'past_locked' && (
                      <div className="rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#231B1F] px-4 py-3 space-y-2 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                          <Lock className="w-4 h-4 shrink-0" />
                          <span>
                            {effectiveRole === 'owner'
                              ? 'This session is older than 7 days. Owner override requires a reason (saved in Audit Log).'
                              : 'Attendance window closed (more than 7 days after class). Contact School Owner to edit.'}
                          </span>
                        </div>
                        {effectiveRole === 'owner' && (
                          <input
                            type="text"
                            value={overrideReasonDraft}
                            onChange={(e) => setOverrideReasonDraft(e.target.value)}
                            placeholder="Required Owner override reason (e.g. Late verification from Zoom log)"
                            className="hq-input text-xs"
                          />
                        )}
                      </div>
                    )}

                    <div
                      className={
                        activeWindow?.state === 'future' ||
                        (activeWindow?.state === 'past_locked' && effectiveRole !== 'owner')
                          ? 'opacity-50 pointer-events-none select-none space-y-3'
                          : 'space-y-3'
                      }
                    >
                      {enrollments
                        .filter((e) => e.classId === activeSession.classId && e.status === 'Active')
                        .map((enr) => {
                          const rec = attendance.find(
                            (a) => a.sessionId === activeSession.id && a.studentId === enr.studentId
                          );
                          const disabledButtons =
                            activeWindow?.state === 'future' ||
                            (activeWindow?.state === 'past_locked' &&
                              (effectiveRole !== 'owner' || !overrideReasonDraft.trim()));
                          return (
                            <div
                              key={enr.id}
                              className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FFF2EC]/45 dark:bg-[#181417]"
                            >
                              <div>
                                <div className="font-bold text-sm">{enr.studentName}</div>
                                <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                                  {rec
                                    ? `${rec.source === 'auto-join' ? 'Auto Join-Class' : 'Confirmed by teacher'}`
                                    : activeWindow?.state === 'future'
                                      ? 'Attendance opens 15 min before class'
                                      : 'Not checked in yet'}
                                  {(enr.hoursTotal || 0) > 0 && (
                                    <span className="ml-2 font-bold text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                                      · {enr.hoursRemaining}/{enr.hoursTotal}h left
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                {(['Present', 'Late', 'Absent', 'Excused'] as const).map((st) => {
                                  const isCurrent = rec?.status === st;
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      disabled={disabledButtons}
                                      onClick={() => handleMarkAttendance(activeSession, enr, st)}
                                      className={`px-3 min-h-[38px] rounded-full text-xs font-bold border transition-colors ${
                                        disabledButtons
                                          ? 'cursor-not-allowed opacity-60 bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/20'
                                          : isCurrent
                                            ? st === 'Present'
                                              ? 'cursor-pointer bg-[#2E8B57] text-white border-[#1B1B1F]'
                                              : st === 'Absent'
                                                ? 'cursor-pointer bg-[#C4342D] text-white border-[#1B1B1F]'
                                                : 'cursor-pointer bg-[#8A1F31] text-white border-[#1B1B1F]'
                                            : 'cursor-pointer bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/30 hover:border-[#1B1B1F]'
                                      }`}
                                    >
                                      {st}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  {/* Session Lesson Notes */}
                  <div className="pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                    <label className="block text-xs font-semibold">Teacher Lesson Notes</label>
                    <textarea
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Record speaking observations, homework reminders, or pronunciation focus for next session…"
                      className="hq-input text-sm"
                    />
                    <button type="button" onClick={handleSaveNotes} className="hq-btn-ghost text-xs">
                      <Save className="w-3.5 h-3.5" />
                      Save Lesson Notes
                    </button>
                  </div>
                </div>
              ) : (
                <div className="hq-card p-6 text-sm text-[#6E6468] dark:text-neutral-400">
                  Select or schedule a session to take attendance.
                </div>
              )}
            </div>
          </div>
        )}

        {/* PHASE 2: MARKING QUEUE */}
        {activeTab === 'marking' && (
          <MarkingQueueWorkspace
            submissions={submissions}
            quizAttempts={quizAttempts}
            classes={classes}
            users={enrolledStudentProfiles}
            quizzes={allPublishedQuizzes}
            homeworkList={homeworkList}
            rubrics={rubrics}
            commentBank={commentBank}
            actorUid={teacherUid}
            actorName={effectiveProfile?.displayName || 'Teacher'}
            userTimeZone={userTimeZone}
            initialStudentId={markingStudentFilter}
            initialItemId={markingItemFilter}
            onClearStudentFilter={() => {
              setMarkingStudentFilter(null);
              setMarkingItemFilter(null);
            }}
            isLoading={markingLoading}
            loadError={markingLoadError}
            serverConfirmed={useLocalDemo ? true : markingServerConfirmed}
            onRetryLoad={() => void loadTeacherMarkingQueueInitial(true)}
            hasMoreToMark={hasMoreToMark}
            loadingMoreToMark={loadingMoreToMark}
            onLoadMoreToMark={loadMoreToMark}
            hasMoreReturned={hasMoreReturned}
            loadingMoreReturned={loadingMoreReturned}
            onLoadMoreReturned={loadMoreReturned}
            onApproveGrade={handleTeacherApproveSubmission}
            onApproveAttemptReview={handleTeacherApproveAttemptReview}
          />
        )}

        {/* PHASE 2: GRADEBOOK, REPORT CARDS & CERTIFICATES */}
        {activeTab === 'gradebook' && (
          <GradebookWorkspace
            classes={classes}
            courses={courses}
            students={enrolledStudentProfiles}
            grades={grades}
            unitProgress={unitProgress}
            attendance={attendance}
            rubrics={rubrics}
            reportCards={reportCards}
            certificates={certificates}
            actorName={effectiveProfile?.displayName || 'Teacher'}
            onSaveGrade={handleTeacherSaveGrade}
            onSaveReportCard={handleTeacherSaveReport}
            onIssueCertificate={handleTeacherIssueCert}
          />
        )}

        {/* EXAM PORTAL */}
        {activeTab === 'exams' && effectiveProfile && (
          <StaffExamsWorkspace
            actorUid={teacherUid}
            actorName={effectiveProfile.displayName || 'Teacher'}
            actorEmail={effectiveProfile.email}
            actorRole={effectiveProfile.role}
            isOwner={effectiveProfile.role === 'owner'}
            isOwnerOrAdmin={effectiveProfile.role === 'owner' || effectiveProfile.role === 'admin'}
            classes={classes}
            enrollments={enrollments}
            students={enrolledStudentProfiles}
            levels={levels}
          />
        )}

        {/* HOMEWORK ONLY (/teach/homework) — Quizzes stay managed in Content Studio */}
        {activeTab === 'homework' && effectiveProfile && (
          <StaffHomeworkWorkspace
            role={effectiveProfile.role === 'owner' ? 'owner' : 'teacher'}
            actor={{
              uid: teacherUid,
              email: effectiveProfile.email,
              role: effectiveProfile.role,
              displayName: effectiveProfile.displayName,
            }}
            classes={classes}
            sessions={sessions}
            classLessons={classLessonsDocs}
            students={enrolledStudentProfiles}
            quizzes={quizzes}
            quizAttempts={quizAttempts}
            homeworkList={homeworkList}
            submissions={submissions}
            rubrics={rubrics}
            commentBank={commentBank}
            userTimeZone={userTimeZone}
            schoolTimeZone={schoolTimeZone}
            onSaveHomework={async ({ homework, cohort, notifyStudents }) => {
              const saved = await saveHomeworkAssignment({
                homework,
                cohort,
                notifyStudents,
                actor: {
                  uid: teacherUid,
                  email: effectiveProfile.email,
                  role: effectiveProfile.role,
                  displayName: effectiveProfile.displayName,
                },
              });
              setFeedbackBanner(`Saved homework "${saved.title}".`);
              return saved;
            }}
            onDeleteHomework={async (hwId) => {
              await deleteHomeworkAssignment(hwId);
              setFeedbackBanner('Homework deleted.');
            }}
            onRemindStudent={async ({ homework, studentUid, studentName }) => {
              await sendHomeworkReminder({ homework, studentUid, studentName });
              setFeedbackBanner(`Reminder sent to ${studentName}.`);
            }}
            onGradeSubmission={async ({
              submission,
              rubricScores,
              score,
              maxScore,
              approvedFeedback,
              corrections,
              audioFeedbackUrl,
            }) => {
              await gradeSubmission({
                submission,
                rubricScores,
                score,
                maxScore,
                approvedFeedback,
                corrections,
                audioFeedbackUrl,
                actor: {
                  uid: teacherUid,
                  email: effectiveProfile.email,
                  role: effectiveProfile.role,
                },
              });
              setFeedbackBanner(`Returned marked homework to ${submission.studentName}.`);
            }}
            onUploadFile={uploadHomeworkFile}
          />
        )}

        {/* PHASE 2 & PART 5B: QUIZ & TEST STUDIO */}
        {activeTab === 'quizzes' && (
          <QuizBuilderCard
            levels={levels.filter(
              (l) => myLevelIds.length === 0 || myLevelIds.some((lvl) => isSameLevel(lvl, l.id))
            )}
            classes={classes}
            quizzes={quizzes}
            students={enrolledStudentProfiles}
            questionBank={questionBank}
            questionDrafts={questionDrafts}
            quizAttempts={quizAttempts}
            onSaveQuiz={handleTeacherSaveQuiz}
            onDeleteQuiz={handleTeacherDeleteQuiz}
            onSaveBankItem={handleTeacherSaveBankItem}
            onDeleteBankItem={handleTeacherDeleteBankItem}
            onSaveDraft={handleTeacherSaveDraft}
            onDeleteDraft={handleTeacherDeleteDraft}
            onApproveDraft={handleTeacherApproveDraft}
            onOverrideAttemptScore={handleTeacherOverrideAttemptScore}
            onPreviewQuiz={(qz) => setStudentPreview({ kind: 'quiz', quiz: qz })}
            defaultTeacherIds={[teacherUid]}
            createdByUid={teacherUid}
          />
        )}

        {/* TAB 2: MY CLASSES */}
        {activeTab === 'classes' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                {t('materials.oneSourceBannerDesc')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCheckAllClassesInitialId(undefined);
                    setCheckAllClassesModalOpen(true);
                  }}
                  className="hq-btn-secondary text-xs min-h-[36px] border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A1F31]" />
                  <span>{t('classAudit.checkAllClassesBtn', 'Check all classes')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInventoryInitialClassId('ALL');
                    setInventoryModalOpen(true);
                  }}
                  className="hq-btn-secondary text-xs min-h-[36px]"
                >
                  <FolderSync className="w-3.5 h-3.5 text-[#8A1F31]" />
                  {t('materials.openInventoryBtn')}
                </button>
              </div>
            </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {classes.map((cls) => {
              const clsLessons = lessonItems.filter(
                (li) =>
                  li.classId === cls.id ||
                  (li.scope === 'level' && isSameLevel(li.levelId, cls.levelId))
              );
              const clsQuizzes = quizzes.filter(
                (qz) =>
                  qz.classId === cls.id ||
                  (!qz.classId && isSameLevel(qz.levelId, cls.levelId))
              );
              return (
                <div key={cls.id} className="hq-card overflow-hidden p-0">
                  <div
                    className="h-2 w-full"
                    style={{ backgroundColor: cls.coverColor || '#8A1F31' }}
                  />
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#8A1F31] dark:text-[#E0596F]">
                          Level {cls.levelId} ·{' '}
                          {cls.type === '1-on-1'
                            ? '1-on-1'
                            : cls.type === 'free-charity'
                              ? 'Free / Charity'
                              : 'Group Class'}
                        </div>
                        <h2 className="text-xl font-semibold">{cls.name}</h2>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setStudentPreview({
                              kind: 'class',
                              cohort: cls,
                              lessons: clsLessons,
                              quizzes: clsQuizzes,
                            })
                          }
                          className="hq-btn-ghost text-xs px-2.5 min-h-[36px]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Preview
                        </button>
                        <StatusChip label={cls.status} />
                      </div>
                    </div>

                    <div className="text-xs sm:text-sm text-[#6E6468] dark:text-neutral-300 space-y-1">
                      {(() => {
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
                          <div>
                            <div>
                              Schedule:{' '}
                              <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                                {rec.localSummary}
                              </strong>{' '}
                              ({cls.durationMinutes} min)
                            </div>
                            {!sameAsSchool && (
                              <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                                {rec.schoolSummary}
                                {rec.dayShifted ? ' · Day differs from Myanmar' : ''}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      <div className="tabular-nums">
                        Seats: <strong>{cls.enrolledCount} / {cls.capacity}</strong>
                      </div>
                      {cls.lessonNotes && (
                        <p className="pt-1 text-xs italic">Notes: {cls.lessonNotes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMonitorClassFilter(cls.id);
                          selectTeacherTab('my_students');
                        }}
                        className="hq-btn-secondary text-xs min-h-[36px]"
                      >
                        <Activity className="w-3.5 h-3.5 text-[#8A1F31]" />
                        My Students (Live)
                      </button>
                      {(() => {
                        const clsSessions = sortedSessions.filter((s) => s.classId === cls.id);
                        const nextOrFirst =
                          clsSessions.find((s) => s.date >= getMyanmarTodayIso()) ||
                          clsSessions[0];
                        if (!nextOrFirst) return null;
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              setPrepareSessionTarget({
                                session: nextOrFirst,
                                cohort: cls,
                                initialPreview: false,
                              })
                            }
                            className="hq-btn-ghost text-xs min-h-[36px]"
                          >
                            <Layers className="w-3.5 h-3.5 text-[#8A1F31]" />
                            Prepare next lesson
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleModalOpenEmpowerPreview(false);
                          setScheduleModalCohort(cls);
                        }}
                        className="hq-btn-secondary text-xs min-h-[36px]"
                      >
                        <CalendarDays className="w-3.5 h-3.5 text-[#8A1F31]" />
                        {t('sessionStatus.manageSessionsBtn', 'Sessions & status')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleModalOpenEmpowerPreview(true);
                          setScheduleModalCohort(cls);
                        }}
                        className="hq-btn-secondary text-xs min-h-[36px] border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#8A1F31]" />
                        Re-order sessions to Empower order
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInventoryInitialClassId(cls.id);
                          setInventoryModalOpen(true);
                        }}
                        className="hq-btn-ghost text-xs min-h-[36px] text-[#8A1F31]"
                      >
                        <FolderSync className="w-3.5 h-3.5" />
                        {t('materials.checkClassMaterials')}
                      </button>
                    </div>

                    <JoinCodeCard cohort={cls} readOnly />
                  </div>
                </div>
              );
            })}
          </div>
          </div>
        )}

        {/* TAB 3: LESSONS & UNITS UPLOADER */}
        {activeTab === 'lessons' && (
          <div className="space-y-4">
            <div className="hq-card p-4 flex flex-wrap items-center justify-between gap-3 bg-[#FFF2EC]/50 dark:bg-[#1E191B]">
              <div>
                <p className="text-sm font-bold text-[#1F1A1C] dark:text-white">
                  {t('materials.oneSourceBannerTitle')}
                </p>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  {t('materials.oneSourceBannerDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInventoryInitialClassId('ALL');
                  setInventoryModalOpen(true);
                }}
                className="hq-btn-primary text-xs min-h-[38px]"
              >
                <FolderSync className="w-4 h-4" />
                {t('materials.openInventoryBtn')}
              </button>
            </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5">
              <div className="hq-card p-5 space-y-4">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Plus className="w-5 h-5 text-[#8A1F31]" />
                  Upload Lesson Item
                </h2>
                <form onSubmit={handleAddLessonItem} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">Level</label>
                      <select
                        value={liLevelId}
                        onChange={(e) => setLiLevelId(e.target.value)}
                        className="hq-input text-sm"
                      >
                        {(myLevelIds.length > 0 ? myLevelIds : ['A2', 'B2', 'C1']).map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {lvl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Unit #</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={liUnitNum}
                        onChange={(e) => setLiUnitNum(Number(e.target.value))}
                        className="hq-input text-sm tabular-nums"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">Class (optional)</label>
                      <select
                        value={liTargetClassId}
                        onChange={(e) => {
                          setLiTargetClassId(e.target.value);
                          setLiTargetSessionId('');
                          const c = classes.find((cls) => cls.id === e.target.value);
                          if (c) setLiLevelId(c.levelId);
                        }}
                        className="hq-input text-sm"
                      >
                        <option value="">All my classes in {liLevelId}</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.levelId})
                          </option>
                        ))}
                      </select>
                    </div>
                    {liTargetClassId && (
                      <div>
                        <label className="block text-xs font-bold mb-1">Session (optional)</label>
                        <select
                          value={liTargetSessionId}
                          onChange={(e) => setLiTargetSessionId(e.target.value)}
                          className="hq-input text-sm"
                        >
                          <option value="">Auto-match session</option>
                          {sessions
                            .filter((s) => s.classId === liTargetClassId)
                            .sort((a, b) => a.date.localeCompare(b.date))
                            .map((s, idx) => (
                              <option key={s.id} value={s.id}>
                                #{s.sessionNumber || idx + 1} · {s.date} · {s.topic}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Type</label>
                    <select
                      value={liType}
                      onChange={(e) => setLiType(e.target.value as LessonItemType)}
                      className="hq-input text-sm"
                    >
                      <option value="Slides">Slides (Google Slides embed)</option>
                      <option value="Video">Video (YouTube embed)</option>
                      <option value="PDF-worksheet">PDF-worksheet</option>
                      <option value="Practice website">Practice website (Auto-tracked iframe)</option>
                      <option value="Quiz">Quiz</option>
                      <option value="Homework">Homework</option>
                      <option value="Progress test">Progress test</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Title</label>
                    <input
                      type="text"
                      value={liTitle}
                      onChange={(e) => setLiTitle(e.target.value)}
                      placeholder="e.g. Unit 4 Practice Website — Reported Speech"
                      className="hq-input text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Resource Link (URL)</label>
                    <input
                      type="text"
                      value={liUrl}
                      onChange={(e) => setLiUrl(e.target.value)}
                      placeholder="https://… or /practice-demo.html?unit=4"
                      className="hq-input text-sm font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Instructions</label>
                    <textarea
                      rows={2}
                      value={liInstructions}
                      onChange={(e) => setLiInstructions(e.target.value)}
                      placeholder="Tell students what to complete before class…"
                      className="hq-input text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Due Date (optional)</label>
                    <input
                      type="date"
                      value={liDueDate}
                      onChange={(e) => setLiDueDate(e.target.value)}
                      className="hq-input text-sm"
                    />
                  </div>
                  <button type="submit" className="hq-btn-primary w-full">
                    Publish Lesson Item
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Published Materials for My Levels</h2>
                <span className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                  Drag & drop rows or use arrows to reorder
                </span>
              </div>
              {sortedTeacherLessons.map((item, idx) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={() => setDragLessonId(item.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragLessonId && dragLessonId !== item.id) {
                      void handleReorderTeacherLessons(dragLessonId, item.id);
                    }
                    setDragLessonId(null);
                  }}
                  className={`hq-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    dragLessonId === item.id ? 'opacity-60 border-[#8A1F31]' : ''
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="flex flex-col items-center gap-0.5 pt-0.5 text-[#6E6468] cursor-grab">
                      <GripVertical className="w-4 h-4" />
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            idx > 0 &&
                            void handleReorderTeacherLessons(
                              item.id,
                              sortedTeacherLessons[idx - 1].id
                            )
                          }
                          aria-label="Move up"
                          className="p-0.5 rounded hover:bg-black/10 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === sortedTeacherLessons.length - 1}
                          onClick={() =>
                            idx < sortedTeacherLessons.length - 1 &&
                            void handleReorderTeacherLessons(
                              item.id,
                              sortedTeacherLessons[idx + 1].id
                            )
                          }
                          aria-label="Move down"
                          className="p-0.5 rounded hover:bg-black/10 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusChip label={`${item.levelId} · U${item.unitNumber}`} tone="gold" />
                        <StatusChip label={item.type} tone="crimson" />
                        {item.topic && <StatusChip label={item.topic} tone="neutral" />}
                      </div>
                      <div className="font-bold text-sm">{item.title}</div>
                      {item.instructions && (
                        <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                          {item.instructions}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setStudentPreview({ kind: 'lesson', lesson: item })}
                      className="hq-btn-ghost text-xs px-3 min-h-[40px]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview as student
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewLesson(item)}
                      className="hq-btn-ghost text-xs px-2.5 min-h-[40px]"
                      title="Open live lesson viewer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLessonItem(item.id)}
                      aria-label="Delete lesson item"
                      className="w-10 h-10 rounded-xl border border-[#C4342D]/40 text-[#C4342D] flex items-center justify-center cursor-pointer hover:bg-[#C4342D]/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          </div>
        )}

        {/* TAB 4: STUDENT PRACTICE PROGRESS & ATTENDANCE */}
        {activeTab === 'progress' && (
          <div className="space-y-4">
            <h2 className="text-xl font-semibold">My Students&apos; Progress & Attendance</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {enrollments.map((enr) => {
                const stuAtt = attendance.filter((a) => a.studentId === enr.studentId);
                const attRate = computeAttendanceRate(stuAtt);
                const isAtRisk = hasTwoConsecutiveAbsences(stuAtt);
                const stuProg = unitProgress.filter((up) => up.studentId === enr.studentId);

                return (
                  <div key={enr.id} className="hq-card p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-base">{enr.studentName}</h3>
                        <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                          {enr.className} · Level {enr.levelId}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isAtRisk && <StatusChip label="At Risk" tone="danger" />}
                        <StatusChip label={`${attRate}% Att.`} tone={attRate >= 75 ? 'success' : 'warning'} />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-1.5">
                      <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                        Auto-Tracked Practice Websites ({stuProg.length} units)
                      </div>
                      {stuProg.length === 0 ? (
                        <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                          No practice unit submissions yet.
                        </div>
                      ) : (
                        stuProg.map((up) => (
                          <div
                            key={up.id}
                            className="flex items-center justify-between text-xs bg-[#FFF2EC]/60 dark:bg-[#181417] px-3 py-2 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B]"
                          >
                            <span className="font-semibold">
                              Unit {up.unit}: {up.unitTitle}
                            </span>
                            <span className="font-mono font-bold text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                              {up.completionPct}% · Best {up.bestScorePct}%
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 8: MY HOURS & PAYROLL (Phase 3 — Strictly Teacher's Own Records Only) */}
        {activeTab === 'payroll' && (
          <div className="space-y-6">
            <div className="hq-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                    Private Teacher Statement · Asia/Yangon
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold mt-0.5">
                    My Teaching Hours &amp; Monthly Payslips
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E6468] dark:text-neutral-400 mt-1 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#2E8B57] shrink-0" />
                    Private to you — only your own sessions, volunteer/teaching hours, and monthly payslips are shown.
                  </p>
                </div>
                {effectiveProfile?.isVolunteer ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8A1F31] text-white border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-semibold">
                    <HeartHandshake className="w-4 h-4 text-[#8A1F31]" />
                    Volunteer Teacher · 0 Ks/hr (Hours Tracked)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8A1F31]/12 text-[#8A1F31] dark:text-[#E0596F] border border-[#8A1F31] ring-2 ring-[#8A1F31]/15 text-xs font-semibold tabular-nums">
                    Hourly Rate: {formatMmk(effectiveProfile?.hourlyRateMmk || 0)}/hr
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-[#181417] p-4">
                  <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                    Scheduled Hours ({currentMonthTeaching.month})
                  </div>
                  <div className="font-heading text-2xl mt-1 tabular-nums text-[#8A1F31] dark:text-[#E0596F]">
                    {currentMonthTeaching.totalHours} hrs
                  </div>
                  <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5 tabular-nums">
                    {currentMonthTeaching.sessionsCount} session{currentMonthTeaching.sessionsCount !== 1 ? 's' : ''} this month
                  </div>
                </div>
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-[#181417] p-4">
                  <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                    Total Hours Recorded (Payslips)
                  </div>
                  <div className="font-heading text-2xl mt-1 tabular-nums">
                    {Number(
                      sortedPayroll.reduce((sum, p) => sum + (p.totalHours || 0), 0).toFixed(2)
                    )}{' '}
                    hrs
                  </div>
                  <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5 tabular-nums">
                    Across {sortedPayroll.length} monthly statement{sortedPayroll.length !== 1 ? 's' : ''}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-[#181417] p-4">
                  <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">
                    {effectiveProfile?.isVolunteer ? 'Volunteer Status' : 'Total Paid (MMK)'}
                  </div>
                  <div className="font-heading text-2xl mt-1 tabular-nums text-[#2E8B57]">
                    {effectiveProfile?.isVolunteer
                      ? 'Volunteer'
                      : formatMmk(
                          sortedPayroll
                            .filter((p) => p.status === 'Paid')
                            .reduce((sum, p) => sum + (p.netPayMmk || 0), 0)
                        )}
                  </div>
                  <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                    {effectiveProfile?.isVolunteer
                      ? 'Thank you for supporting Heinfinity learners!'
                      : 'Verified payroll disbursements'}
                  </div>
                </div>
              </div>
            </div>

            <div className="hq-card p-5 sm:p-6 space-y-4">
              <h3 className="text-lg font-semibold">Monthly Payslip History ({sortedPayroll.length})</h3>
              {sortedPayroll.length === 0 ? (
                <p className="text-sm text-[#6E6468] dark:text-neutral-400">
                  No monthly payslips have been generated for your account yet. Once Teacher Hein finalizes a payroll month, your statement and printable A4 PDF will appear here.
                </p>
              ) : (
                <div className="space-y-3">
                  {sortedPayroll.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#FFF2EC]/40 dark:bg-[#181417]"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-heading text-base tabular-nums">{rec.month}</span>
                          <StatusChip label={rec.status} />
                          {rec.isVolunteer && <StatusChip label="Volunteer" tone="gold" />}
                        </div>
                        <div className="text-xs text-[#6E6468] dark:text-neutral-300 tabular-nums">
                          <strong>{rec.totalHours} hrs</strong> ({rec.sessionsCount} sessions) · Rate{' '}
                          {rec.isVolunteer ? '0 Ks/hr (Volunteer)' : `${formatMmk(rec.hourlyRateMmk)}/hr`}
                          {rec.bonusMmk > 0 ? ` · Bonus +${formatMmk(rec.bonusMmk)}` : ''}
                          {rec.deductionMmk > 0 ? ` · Deduction −${formatMmk(rec.deductionMmk)}` : ''}
                        </div>
                        <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                          Net Pay:{' '}
                          <strong className="text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                            {formatMmk(rec.netPayMmk)}
                          </strong>
                          {rec.paidAt ? ` · Paid ${formatMyanmarDate(rec.paidAt)} via ${rec.paymentMethod || 'Transfer'}` : ''}
                        </div>
                        {rec.note && (
                          <p className="text-xs italic text-[#6E6468] dark:text-neutral-400">
                            Note: {rec.note}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewingPayslip(rec)}
                        className="hq-btn-secondary text-xs shrink-0"
                      >
                        <Printer className="w-4 h-4" />
                        View / Print Payslip PDF
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PHASE 4: TEACHER SCHEDULE, TRIAL SLOTS & RESCHEDULE APPROVALS */}
        {activeTab === 'schedule' && effectiveProfile && (
          <CalendarWorkspace
            mode="teacher"
            currentUser={effectiveProfile}
            classes={classes}
            sessions={sessions}
            trialSlots={trialSlots}
            rescheduleRequests={rescheduleRequests}
            holidays={publicSiteConfig.holidays}
            teachers={[effectiveProfile]}
            students={enrolledStudentProfiles}
            attendance={attendance}
            homework={homeworkList}
            lessonItems={lessonItems}
            classLessons={classLessonsDocs}
            publishedStudioLessons={contentLessons}
            onOpenCheckAllClasses={() => {
              setCheckAllClassesInitialId(undefined);
              setCheckAllClassesModalOpen(true);
            }}
            onOpenLesson={(sess) => {
              const cohort = classes.find((c) => c.id === sess.classId);
              if (cohort) {
                setPrepareSessionTarget({ cohort, session: sess });
              } else {
                setSelectedSessionId(sess.id);
                selectTeacherTab('attendance');
              }
            }}
            schoolTimeZone={schoolTimeZone}
            displayTimeZone={userTimeZone}
            isDemoSandbox={useLocalDemo}
            onDemoSaveTrialSlot={(slot) =>
              setDemoData((prev) => ({
                ...prev,
                trialSlots: [slot, ...prev.trialSlots.filter((s) => s.id !== slot.id)],
              }))
            }
            onDemoDeleteTrialSlot={(slotId) =>
              setDemoData((prev) => ({
                ...prev,
                trialSlots: prev.trialSlots.filter((s) => s.id !== slotId),
              }))
            }
            onDemoUpdateReschedule={(req) =>
              setDemoData((prev) => ({
                ...prev,
                rescheduleRequests: prev.rescheduleRequests.map((r) =>
                  r.id === req.id ? req : r
                ),
              }))
            }
            onToast={(msg) => setFeedbackBanner(msg)}
          />
        )}

        {/* PHASE 4: TEACHER ANNOUNCEMENTS, DIRECT STUDENT MESSAGES & TEMPLATES */}
        {activeTab === 'comms' && effectiveProfile && (
          <CommunicationWorkspace
            mode="teacher"
            currentUser={effectiveProfile}
            announcements={announcements}
            messages={messages}
            templates={templates}
            classes={classes}
            students={Array.from(
              new Map(
                enrollments.map((e) => [
                  e.studentId,
                  {
                    uid: e.studentId,
                    email: e.studentEmail || '',
                    displayName: e.studentName,
                    role: 'student' as const,
                    guardianUid: e.guardianUid,
                    status: 'Active' as const,
                    createdAt: e.createdAt,
                    updatedAt: e.updatedAt || e.createdAt,
                  },
                ])
              ).values()
            )}
            isDemoSandbox={useLocalDemo}
            onDemoSaveAnnouncement={(ann) =>
              setDemoData((prev) => ({
                ...prev,
                announcements: [ann, ...prev.announcements.filter((a) => a.id !== ann.id)],
              }))
            }
            onDemoDeleteAnnouncement={(annId) =>
              setDemoData((prev) => ({
                ...prev,
                announcements: prev.announcements.filter((a) => a.id !== annId),
              }))
            }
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
            onToast={(msg) => setFeedbackBanner(msg)}
          />
        )}
      </div>

      {previewLesson && (
        <LessonViewerModal
          lesson={previewLesson}
          studentName={effectiveProfile?.displayName || 'Teacher Preview'}
          classNameLabel={classes[0]?.name || 'Teacher Preview'}
          allowedDomains={allowedDomains}
          onClose={() => setPreviewLesson(null)}
          readOnly
        />
      )}

      {viewingPayslip && (
        <PrintablePayslip
          record={viewingPayslip}
          onClose={() => setViewingPayslip(null)}
        />
      )}

      <StudentPreviewModal
        target={studentPreview}
        onClose={() => setStudentPreview(null)}
      />

      {setLessonSession && (
        <SessionSetLessonModal
          open={Boolean(setLessonSession)}
          sessionLabel={`${setLessonSession.className} · ${setLessonSession.date} (${setLessonSession.startTimeMmt} MMT)`}
          defaultLevelId={setLessonSession.levelId}
          initialAssignment={{
            kind:
              setLessonSession.sessionKind ||
              (setLessonSession.lessonCode ? 'lesson' : 'custom_topic'),
            lessonCode: setLessonSession.lessonCode,
            lessonLevelId: setLessonSession.lessonLevelId,
            lessonTitle: setLessonSession.lessonTitle,
            practiceSetId: setLessonSession.practiceSetId,
            studioLessonId: setLessonSession.studioLessonId,
            topic: setLessonSession.topic,
            practiceReleaseMode: setLessonSession.practiceReleaseMode || 'follow_session_date',
          }}
          allLessons={lessonItems}
          contentStudioLessons={contentLessons}
          onClose={() => setSetLessonSession(null)}
          onSelect={async (assignment) => {
            const cohort = classes.find((c) => c.id === setLessonSession.classId);
            if (!cohort || useLocalDemo) {
              setDemoData((prev) => ({
                ...prev,
                sessions: prev.sessions.map((s) =>
                  s.id === setLessonSession.id
                    ? {
                        ...s,
                        topic: assignment.topic || s.topic,
                        lessonCode: assignment.lessonCode,
                        lessonLevelId: assignment.lessonLevelId,
                        lessonTitle: assignment.lessonTitle,
                        practiceSetId: assignment.practiceSetId,
                        sessionKind: assignment.kind,
                        practiceReleaseMode: assignment.practiceReleaseMode,
                      }
                    : s
                ),
              }));
              setFeedbackBanner(`Updated session lesson to "${assignment.topic}".`);
              setSetLessonSession(null);
              return;
            }
            try {
              await assignLessonOrTopicToSession({
                session: setLessonSession,
                cohort,
                assignment,
                allLessons: lessonItems,
                actor: {
                  uid: effectiveProfile?.uid || '',
                  email: effectiveProfile?.email || '',
                  role: effectiveRole || 'teacher',
                },
              });
              setFeedbackBanner(`Updated session lesson to "${assignment.topic}".`);
            } catch (err) {
              setFeedbackBanner(
                err instanceof Error ? err.message : 'Failed to update session lesson.'
              );
            } finally {
              setSetLessonSession(null);
            }
          }}
        />
      )}

      {prepareSessionTarget && (
        <ClassLessonPrepareModal
          onClose={() => setPrepareSessionTarget(null)}
          cohort={prepareSessionTarget.cohort}
          session={prepareSessionTarget.session}
          sessionNumber={
            Math.max(
              1,
              sortedSessions
                .filter((s) => s.classId === prepareSessionTarget.cohort.id)
                .findIndex((s) => s.id === prepareSessionTarget.session.id) + 1
            )
          }
          lessonCode={
            prepareSessionTarget.session.lessonCode ||
            `S${String(
              Math.max(
                1,
                sortedSessions
                  .filter((s) => s.classId === prepareSessionTarget.cohort.id)
                  .findIndex((s) => s.id === prepareSessionTarget.session.id) + 1
              )
            ).padStart(2, '0')}`
          }
          lessonTitle={
            prepareSessionTarget.session.lessonTitle ||
            prepareSessionTarget.session.topic
          }
          masterLesson={contentLessons.find(
            (l) =>
              l.id === prepareSessionTarget.session.studioLessonId ||
              (prepareSessionTarget.session.lessonCode &&
                l.lessonCode === prepareSessionTarget.session.lessonCode)
          )}
          existingClassLesson={classLessonsDocs.find(
            (cl) =>
              cl.classId === prepareSessionTarget.cohort.id &&
              (cl.sessionId === prepareSessionTarget.session.id ||
                (prepareSessionTarget.session.lessonCode &&
                  cl.lessonCode === prepareSessionTarget.session.lessonCode))
          )}
          quizzes={quizzes}
          rubrics={rubricLibrary}
          classStudents={enrolledStudentProfiles.filter((stu) =>
            (prepareSessionTarget.cohort.studentIds || []).includes(stu.uid)
          )}
          versionHistory={versionHistory}
          actor={{
            uid: teacherUid,
            email: effectiveProfile?.email || '',
            displayName: effectiveProfile?.displayName || 'Teacher',
            role: 'teacher',
            trustedTeacher: Boolean(effectiveProfile?.trustedTeacher),
          }}
          initialTab={prepareSessionTarget.initialPreview ? 'preview' : 'edit'}
          onToast={(msg: string) => setFeedbackBanner(msg)}
        />
      )}

      <EditClassScheduleAndLessonsModal
        open={Boolean(scheduleModalCohort)}
        cohort={
          scheduleModalCohort
            ? classes.find((c) => c.id === scheduleModalCohort.id) || scheduleModalCohort
            : null
        }
        existingSessions={
          scheduleModalCohort
            ? sessions.filter((s) => s.classId === scheduleModalCohort.id)
            : []
        }
        existingClassLessons={
          scheduleModalCohort
            ? lessonItems.filter((li) => li.classId === scheduleModalCohort.id)
            : []
        }
        allLessons={lessonItems}
        allQuizzes={quizzes}
        contentStudioLessons={contentLessons}
        attendance={attendance}
        classLessonsDocs={classLessonsDocs}
        classStudents={
          scheduleModalCohort
            ? enrolledStudentProfiles.filter((s) =>
                (scheduleModalCohort.studentIds || []).includes(s.uid)
              )
            : []
        }
        rubrics={rubricLibrary}
        versionHistory={versionHistory}
        holidays={[]}
        actor={{
          uid: teacherUid,
          email: effectiveProfile?.email || '',
          displayName: effectiveProfile?.displayName || 'Teacher',
          role: effectiveRole || 'teacher',
          trustedTeacher: Boolean(effectiveProfile?.trustedTeacher),
        }}
        initialShowEmpowerReorderPreview={scheduleModalOpenEmpowerPreview}
        onClose={() => {
          setScheduleModalCohort(null);
          setScheduleModalOpenEmpowerPreview(false);
        }}
        onUpdated={() => setFeedbackBanner('Class schedule and lessons updated!')}
      />

      <MaterialInventorySyncModal
        open={inventoryModalOpen}
        onClose={() => setInventoryModalOpen(false)}
        classes={classes}
        sessions={sessions}
        classLessons={classLessonsDocs}
        contentLessons={contentLessons}
        lessonItems={lessonItems}
        quizzes={quizzes}
        assessments={studioAssessments}
        users={enrolledStudentProfiles}
        actor={teacherActor}
        initialClassId={inventoryInitialClassId}
        onToast={(msg: string) => setFeedbackBanner(msg)}
      />

      <CheckAllClassesModal
        open={checkAllClassesModalOpen}
        onClose={() => setCheckAllClassesModalOpen(false)}
        classes={classes}
        sessions={sessions}
        attendance={attendance}
        homework={homeworkList}
        lessonItems={lessonItems}
        classLessons={classLessonsDocs}
        contentLessons={contentLessons}
        users={enrolledStudentProfiles}
        actor={{
          uid: teacherUid,
          email: effectiveProfile?.email || '',
          role: (effectiveRole || 'teacher') as 'teacher' | 'admin' | 'owner',
        }}
        initialClassId={checkAllClassesInitialId}
        onToast={(msg: string) => setFeedbackBanner(msg)}
      />
    </Layout>
  );
};
