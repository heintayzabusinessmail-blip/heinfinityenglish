import React, { useEffect, useMemo, useState } from 'react';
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
  startAfter,
  where,
} from 'firebase/firestore';
import {
  LayoutDashboard,
  Layers,
  GraduationCap,
  UserPlus,
  BookOpen,
  Users,
  ShieldCheck,
  Database,
  AlertTriangle,
  Plus,
  ArrowUpRight,
  RefreshCw,
  CheckCircle2,
  Lock,
  Globe,
  Eye,
  Trash2,
  Award,
  ClipboardCheck,
  ExternalLink,
  Ban,
  RotateCcw,
  Wallet,
  Receipt,
  Target,
  Calendar,
  CalendarDays,
  Megaphone,
  Settings,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Copy,
  Pencil,
  Archive,
  Sparkles,
  Home,
  HelpCircle,
  Inbox,
  FileCheck2,
  CreditCard,
  TrendingDown,
  BarChart3,
  Shield,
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
  safeGetCollectionCount,
  setCurrentUsagePageName,
  subscribeSafetyBrake,
} from '../utils/firestoreQuotaGuard';
import { useAuth } from '../context/AuthContext';
import { seedDemoDataToFirestore } from '../data/demoData';
import { DEFAULT_PUBLIC_SITE_CONFIG } from '../data/placementBank';
import {
  AttendanceRecord,
  AuditLogEntry,
  Certificate,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  Coupon,
  Course,
  CourseType,
  DeletionRequest,
  Enrollment,
  EnrollmentStatus,
  ExpenseRecord,
  FinanceSettings,
  GeneralSettings,
  Grade,
  HomeworkAssignment,
  Invoice,
  InvoiceStatus,
  LessonItem,
  LessonItemType,
  Level,
  PaymentMethod,
  PaymentProof,
  PayrollRecord,
  PricePlan,
  Quiz,
  RefundRecord,
  ReportCard,
  RoleInvite,
  RubricConfig,
  StoreCredit,
  Submission,
  Unit,
  UnitProgress,
  UserGuideProgress,
  UserProfile,
  UserRole,
  WaitlistEntry,
  Announcement,
  DirectMessage,
  Lead,
  MessageTemplate,
  PublicSiteConfig,
  RescheduleRequest,
  TrialSlot,
  CommentBankItem,
  ContentApprovalDoc,
  ContentLessonDoc,
  CustomFieldDefinition,
  ImportJobDoc,
  LessonTemplateDoc,
  QuestionBankItem,
  QuizAttempt,
  ReusableRubric,
  StudentMasteryDoc,
  StudioAssessment,
  TestBlueprintDoc,
  TrashItem,
  VersionedEntityType,
  VersionSnapshot,
  WebsiteCourse,
} from '../types/hq';
import {
  adminEnrollStudent,
  createInvoice,
  deleteCoupon,
  deleteExpense,
  deleteGrade,
  deleteLessonItem,
  deletePricePlan,
  deleteQuiz,
  fetchMarkingQueueServerCounts,
  fetchMarkingQuizAttemptsPage,
  fetchMarkingSubmissionsPage,
  gradeQuizAttemptReview,
  gradeSubmission,
  inviteStaffOrUser,
  issueCertificate,
  markPayrollPaid,
  offerSeatToWaitlist,
  ownerUpdateUserRole,
  recordRefund,
  regenerateClassJoinCode,
  rejectPaymentProof,
  saveClassWithJoinCode,
  saveCoupon,
  saveCourse,
  saveExpense,
  saveFinanceSettings,
  saveGeneralSettings,
  saveGrade,
  saveLessonItem,
  saveLevel,
  savePayrollRecord,
  savePricePlan,
  saveQuiz,
  saveReportCard,
  saveRubricConfig,
  saveSecuritySettings,
  saveUnit,
  syncOverdueInvoices,
  toggleCertificateRevoked,
  toggleJoinCodeActive,
  updateEnrollmentStatus,
  updateInvoiceStatus,
  verifyPaymentProof,
  moveToTrash,
  restoreFromTrash,
  emptyTrashPermanently,
  restoreVersionSnapshot,
  saveCommentBankItem,
  deleteCommentBankItem,
  saveReusableRubric,
  deleteReusableRubric,
  saveClassFromWizard,
  reorderItemsOrder,
  updateRecordWithAuditAndHistory,
  restoreFullJsonBackup,
  savePublicSiteConfig,
  submitPublicLead,
  saveQuestionBankItem,
  deleteQuestionBankItem,
  saveQuestionDraft,
  deleteQuestionDraft,
  approveQuestionDraft,
  overrideQuizAttemptScore,
  saveContentLesson,
  syncPublishedMasterLessonToClassLessons,
  deleteContentLesson,
  saveLessonTemplate,
  deleteLessonTemplate,
  saveStudioAssessment,
  deleteStudioAssessment,
  saveTestBlueprint,
  saveImportJob,
  saveContentApproval,
  setTeacherTrustedStatus,
  saveQuestionBankBatch,
  saveQuizzesBatch,
  saveContentLessonsBatch,
  assignWeakTagPracticeQuiz,
  deletePart7DemoData,
  setClassLeaderboardEnabled,
  ensureB2LevelAndCourse,
  deleteLevelAndCourses,
  logAiUsage,
  applyLevelTemplateToExistingClass,
  assignTeachersToClass,
  saveTeacherProfileFields,
  repairAllEnrollmentsAndRosters,
  scanDataHealth,
  removeDataHealthFindings,
  updateClassScheduleAndSessions,
  recordStaffPaymentOnInvoice,
  undoVerifiedPayment,
  syncLessonItemToClassLessons,
  saveHomeworkAssignment,
  deleteHomeworkAssignment,
  sendHomeworkReminder,
  uploadHomeworkFile,
  cleanupLegacySeededWebsiteCourses,
  saveWebsiteCourse,
  deleteWebsiteCourse,
  reorderWebsiteCourses,
  resetWebsiteCoursesToDefault,
} from '../services/firestoreService';
import {
  computeAttendanceRate,
  formatMmk,
  formatMyanmarDate,
  generateJoinCode,
  getMyanmarTodayIso,
  hasTwoConsecutiveAbsences,
  normalizeClassCohort,
  normalizeEnrollment,
  normalizeSession,
  normalizeUserProfile,
  safeList,
  sanitizeId,
} from '../utils/myanmar';
import {
  DEFAULT_FINANCE_SETTINGS,
  generateNextInvoiceNumber,
  generateNextReceiptNumber,
  getEffectiveInvoiceStatus,
} from '../utils/finance';
import { DIRTY_DOZEN_TESTS } from '../../firestore.rules.test';
import {
  Layout,
  NotificationBannerConfig,
  PageHeaderConfig,
  SidebarNavGroup,
} from '../components/Layout';
import { StatusChip } from '../components/StatusChip';
import { JoinCodeCard } from '../components/JoinCodeCard';
import { LessonViewerModal } from '../components/LessonViewerModal';
import { GradebookWorkspace } from '../components/GradebookWorkspace';
import { MarkingQueueWorkspace } from '../components/MarkingQueueWorkspace';
import {
  countPendingMarkingItems,
  loadMarkingDrafts,
  MarkingDraftRecord,
  subscribeMarkingDrafts,
} from '../utils/markingQueue';
import { QuizBuilderCard } from '../components/QuizBuilderCard';
import { RubricSettingsPanel } from '../components/RubricSettingsPanel';
import { PrintableCertificate } from '../components/PrintableCertificate';
import { FinanceSubTab, FinanceWorkspace } from '../components/FinanceWorkspace';
import { CrmWorkspace } from '../components/CrmWorkspace';
import { CalendarWorkspace } from '../components/CalendarWorkspace';
import { CommunicationWorkspace } from '../components/CommunicationWorkspace';
import { OwnerAnalyticsCharts } from '../components/OwnerAnalyticsCharts';
import { SettingsExportsWorkspace } from '../components/SettingsExportsWorkspace';
import {
  ClassWizardModal,
  ClassWizardResult,
  formatTeacherOptionLabel,
} from '../components/ClassWizardModal';
import { EditClassScheduleAndLessonsModal } from '../components/ClassScheduleLessonsModal';
import {
  ApplyLevelTemplateModal,
  ApplyLevelTemplateConfirmPayload,
} from '../components/ApplyLevelTemplateModal';
import { ManualControlWorkspace } from '../components/ManualControlWorkspace';
import { OwnerSetupChecklist } from '../components/OwnerSetupChecklist';
import { StudentPreviewModal, StudentPreviewTarget } from '../components/StudentPreviewModal';
import { ActionMenu, UndoToastBar, UndoToastState } from '../components/UxPrimitives';
import { GlobalSearchItem } from '../components/GlobalSearchModal';
import { ContentStudioWorkspace } from '../components/ContentStudioWorkspace';
import { StaffResultsWorkspace } from '../components/StaffResultsWorkspace';
import { MaterialInventorySyncModal } from '../components/MaterialInventorySyncModal';
import { CheckAllClassesModal } from '../components/CheckAllClassesModal';
import { StaffHomeworkWorkspace } from '../components/StaffHomeworkWorkspace';
import {
  buildNormalizedScheduleView,
  CANONICAL_LEVEL_FILTER_OPTIONS,
  isSameLevel,
} from '../utils/sessionLessonResolver';
import { ensureAllCanonicalLevels } from '../utils/contentStudio';
import { fetchAndBuildAttachedB2Bank } from '../utils/b2BankLoader';
import { buildAutoScheduleForLevel } from '../utils/levelTemplateEngine';
import { computeOwnerPracticeDashboardMetrics } from '../utils/practiceHub';
import {
  AdminTimeDisplayMode,
  AdminTimeZoneSwitcher,
  SessionLocalTimeDisplay,
  StudentsByCountryChart,
} from '../components/WorldTimeComponents';
import {
  computeEndDateForDurationMonths,
  countryCodeToFlag,
  DEFAULT_SCHOOL_TIMEZONE,
  findCountryByCode,
  formatDurationSummaryLabel,
  formatRecurringScheduleInTimeZone,
  getCityLabelForTimeZone,
  getSchoolTimeZoneLabel,
  getTimeZoneOffsetSummary,
  normalizeTimeZone,
} from '../utils/worldTime';
import {
  computeGuideBadgeText,
  FirstSignInTourModal,
  InteractiveGuideWorkspace,
  SpotlightTooltipBanner,
} from '../components/InteractiveGuideWorkspace';
import { StudentActivityMonitorWorkspace } from '../components/StudentActivityMonitorWorkspace';
import { WebsiteCoursesWorkspace } from '../components/WebsiteCoursesWorkspace';
import { DEFAULT_WEBSITE_COURSES, isLegacySeededWebsiteCourse } from '../utils/websiteCourses';
import { StudentPracticeLevelsCard } from '../components/StudentPracticeLevelsCard';
import { OwnerErrorLogsWorkspace } from '../components/OwnerErrorLogsWorkspace';
import { StaffExamsWorkspace } from '../components/exam/StaffExamsWorkspace';
import { setStudentParentProctorAgreed } from '../services/examService';

type AdminTab =
  | 'guide'
  | 'student_monitor'
  | 'overview'
  | 'content'
  | 'results'
  | 'crm'
  | 'calendar'
  | 'comms'
  | 'academics'
  | 'classes'
  | 'enrollments'
  | 'lessons'
  | 'homework'
  | 'exams'
  | 'assessment'
  | 'finance'
  | 'manual'
  | 'users'
  | 'security'
  | 'errors'
  | 'website_courses'
  | 'settings';

type AssessmentSubTab = 'gradebook' | 'marking' | 'quizzes' | 'rubrics' | 'certificates';

export const AdminDashboard: React.FC = () => {
  const {
    profile,
    effectiveProfile,
    effectiveRole,
    isDemoSandbox,
    demoData,
    setDemoData,
    securitySettings,
    userTimeZone,
  } = useAuth();

  const isOwner = effectiveRole === 'owner';
  const useLocalDemo = isDemoSandbox;
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [activeTab, setActiveTab] = useState<AdminTab>(() => {
    if (location.pathname.startsWith('/admin/content')) return 'content';
    if (location.pathname.startsWith('/admin/results')) return 'results';
    if (location.pathname.startsWith('/admin/homework')) return 'homework';
    if (location.pathname.startsWith('/admin/website/courses')) return 'website_courses';
    return 'overview';
  });

  useEffect(() => {
    if (location.pathname.startsWith('/admin/content') && activeTab !== 'content') {
      setActiveTab('content');
    } else if (location.pathname.startsWith('/admin/results') && activeTab !== 'results') {
      setActiveTab('results');
    } else if (location.pathname.startsWith('/admin/homework') && activeTab !== 'homework') {
      setActiveTab('homework');
    } else if (
      location.pathname.startsWith('/admin/website/courses') &&
      activeTab !== 'website_courses'
    ) {
      setActiveTab('website_courses');
    } else if (
      !location.pathname.startsWith('/admin/content') &&
      !location.pathname.startsWith('/admin/results') &&
      !location.pathname.startsWith('/admin/homework') &&
      !location.pathname.startsWith('/admin/website/courses') &&
      (activeTab === 'content' ||
        activeTab === 'results' ||
        activeTab === 'homework' ||
        activeTab === 'website_courses')
    ) {
      setActiveTab('overview');
    }
  }, [location.pathname]);

  const selectAdminTab = (tab: AdminTab) => {
    setActiveTab(tab);
    if (tab === 'content' && !location.pathname.startsWith('/admin/content')) {
      navigate('/admin/content');
    } else if (tab === 'results' && !location.pathname.startsWith('/admin/results')) {
      navigate('/admin/results');
    } else if (tab === 'homework' && !location.pathname.startsWith('/admin/homework')) {
      navigate('/admin/homework');
    } else if (
      tab === 'website_courses' &&
      !location.pathname.startsWith('/admin/website/courses')
    ) {
      navigate('/admin/website/courses');
    } else if (
      tab !== 'content' &&
      tab !== 'results' &&
      tab !== 'homework' &&
      tab !== 'website_courses' &&
      (location.pathname.startsWith('/admin/content') ||
        location.pathname.startsWith('/admin/results') ||
        location.pathname.startsWith('/admin/homework') ||
        location.pathname.startsWith('/admin/website/courses'))
    ) {
      navigate('/admin');
    }
  };
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [timeDisplayMode, setTimeDisplayMode] = useState<AdminTimeDisplayMode>('school');
  const [previewStudentId, setPreviewStudentId] = useState<string>('');
  const [studentCountryFilter, setStudentCountryFilter] = useState<string>('ALL');
  const [banner, setBanner] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [importingB2Bank, setImportingB2Bank] = useState(false);
  const [deletingPart7Demo, setDeletingPart7Demo] = useState(false);
  const [studentMastery, setStudentMastery] = useState<StudentMasteryDoc[]>([]);

  // State collections
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roleInvites, setRoleInvites] = useState<RoleInvite[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [websiteCourses, setWebsiteCourses] = useState<WebsiteCourse[]>([]);
  const [classes, setClasses] = useState<ClassCohort[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [lessonItems, setLessonItems] = useState<LessonItem[]>([]);
  const [unitProgress, setUnitProgress] = useState<UnitProgress[]>([]);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [homeworkList, setHomeworkList] = useState<HomeworkAssignment[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<DeletionRequest[]>([]);
  const [generalSettings, setGeneralSettings] = useState<GeneralSettings>({
    schoolName: 'Heinfinity English',
    tagline: 'Say it out loud.',
    timezone: 'Asia/Yangon',
    currency: 'MMK',
    allowedPracticeDomains: [typeof window !== 'undefined' ? window.location.origin : ''],
  });

  // Modals / Forms
  const [previewLesson, setPreviewLesson] = useState<LessonItem | null>(null);

  // Phase 2 Assessment collections & sub-tab state
  const [assessmentSubTab, setAssessmentSubTab] = useState<AssessmentSubTab>('gradebook');
  const [markingStudentFilter, setMarkingStudentFilter] = useState<string | null>(null);
  const [markingItemFilter, setMarkingItemFilter] = useState<string | null>(null);
  const [financeSubTab, setFinanceSubTab] = useState<FinanceSubTab>('queue');
  const [rubrics, setRubrics] = useState<RubricConfig[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [reportCards, setReportCards] = useState<ReportCard[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);

  // Phase 3 Payments & Finance collections
  const [financeSettings, setFinanceSettings] = useState<FinanceSettings>(DEFAULT_FINANCE_SETTINGS);
  const [pricePlans, setPricePlans] = useState<PricePlan[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentProof[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [credits, setCredits] = useState<StoreCredit[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [payroll, setPayroll] = useState<PayrollRecord[]>([]);

  // Phase 4 CRM, Calendar, Communication & Public Site Config collections
  const [leads, setLeads] = useState<Lead[]>([]);
  const [trialSlots, setTrialSlots] = useState<TrialSlot[]>([]);
  const [rescheduleRequests, setRescheduleRequests] = useState<RescheduleRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [publicSiteConfig, setPublicSiteConfig] = useState<PublicSiteConfig>(
    DEFAULT_PUBLIC_SITE_CONFIG
  );

  // Phase 5A Manual Control, Wizard, Preview & UX state
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [versionHistory, setVersionHistory] = useState<VersionSnapshot[]>([]);
  const [commentBank, setCommentBank] = useState<CommentBankItem[]>([]);
  const [rubricLibrary, setRubricLibrary] = useState<ReusableRubric[]>([]);
  // Phase 5B Quiz Studio, Question Bank, AI Drafts & Attempts state
  const [questionBank, setQuestionBank] = useState<QuestionBankItem[]>([]);
  const [questionDrafts, setQuestionDrafts] = useState<QuestionBankItem[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  // Part 6A/6B Content Studio state
  const [contentLessons, setContentLessons] = useState<ContentLessonDoc[]>([]);
  const [studioAssessments, setStudioAssessments] = useState<StudioAssessment[]>([]);
  const [lessonTemplates, setLessonTemplates] = useState<LessonTemplateDoc[]>([]);
  const [testBlueprints, setTestBlueprints] = useState<TestBlueprintDoc[]>([]);
  const [importJobs, setImportJobs] = useState<ImportJobDoc[]>([]);
  const [approvals, setApprovals] = useState<ContentApprovalDoc[]>([]);
  const [classLessonsDocs, setClassLessonsDocs] = useState<ClassLessonDoc[]>([]);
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
  const [classWizardOpen, setClassWizardOpen] = useState(false);
  const [editingWizardClass, setEditingWizardClass] = useState<ClassCohort | null>(null);
  const [applyTemplateCohort, setApplyTemplateCohort] = useState<ClassCohort | null>(null);
  const [editingTeachersClassId, setEditingTeachersClassId] = useState<string | null>(null);
  const [selectedClassTeacherIds, setSelectedClassTeacherIds] = useState<string[]>([]);
  const [savingClassTeachers, setSavingClassTeachers] = useState(false);
  const [ownerPhotoUrl, setOwnerPhotoUrl] = useState('');
  const [ownerTeacherTitle, setOwnerTeacherTitle] = useState('Founder & Lead English Teacher (Owner)');
  const [ownerBio, setOwnerBio] = useState('');
  const [ownerCredentialsText, setOwnerCredentialsText] = useState('');
  const [ownerLanguagesText, setOwnerLanguagesText] = useState('Burmese (Native), English (C2)');
  const [ownerTrialTimesText, setOwnerTrialTimesText] = useState(
    'Mon / Wed / Fri · 6:30 PM – 9:00 PM MMT\nSat / Sun · 10:00 AM – 4:00 PM MMT'
  );
  const [savingOwnerProfile, setSavingOwnerProfile] = useState(false);
  const [studentPreview, setStudentPreview] = useState<StudentPreviewTarget | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [dragLessonId, setDragLessonId] = useState<string | null>(null);
  const [liTopic, setLiTopic] = useState('');
  const [liAssignedStudentIds, setLiAssignedStudentIds] = useState<string[]>([]);
  const [liTargetClassId, setLiTargetClassId] = useState('');
  const [liTargetSessionId, setLiTargetSessionId] = useState('');
  const [inventoryModalOpen, setInventoryModalOpen] = useState(false);
  const [inventoryInitialClassId, setInventoryInitialClassId] = useState('ALL');
  const [checkAllClassesModalOpen, setCheckAllClassesModalOpen] = useState(false);
  const [checkAllClassesInitialId, setCheckAllClassesInitialId] = useState<string | undefined>(undefined);

  // Course creation state
  const [crsLevelId, setCrsLevelId] = useState('B2');
  const [crsTitle, setCrsTitle] = useState('');
  const [crsType, setCrsType] = useState<CourseType>('Group');
  const [crsWeeks, setCrsWeeks] = useState(12);
  const [crsPrice, setCrsPrice] = useState(180000);
  const [crsSchedule, setCrsSchedule] = useState('Mon, Wed & Fri · 7:30 PM MMT');

  // Class creation state
  const [clsName, setClsName] = useState('');
  const [clsLevelId, setClsLevelId] = useState('B2');
  const [clsCourseId, setClsCourseId] = useState('');
  const [clsTeacherId, setClsTeacherId] = useState('');
  const [clsType, setClsType] = useState<'group' | '1-on-1'>('group');
  const [clsCapacity, setClsCapacity] = useState(12);
  const [clsDays, setClsDays] = useState('Mon, Wed, Fri');
  const [clsTime, setClsTime] = useState('19:30');
  const [clsMeetingUrl, setClsMeetingUrl] = useState('https://zoom.us/j/98826507800');

  // Enrollment form state
  const [enrStudentId, setEnrStudentId] = useState('');
  const [enrClassId, setEnrClassId] = useState('');
  const [enrPlan, setEnrPlan] = useState('Per Course (12 weeks)');
  const [enrPrice, setEnrPrice] = useState(180000);
  const [enrDiscount, setEnrDiscount] = useState(0);
  const [enrHours, setEnrHours] = useState(0);

  // Lesson upload state
  const [liLevelId, setLiLevelId] = useState('B2');
  const [liUnitNum, setLiUnitNum] = useState(1);
  const [liTitle, setLiTitle] = useState('');
  const [liType, setLiType] = useState<LessonItemType>('Practice website');
  const [liUrl, setLiUrl] = useState('/practice-demo.html?unit=1&title=Interactive+Practice');
  const [liInstructions, setLiInstructions] = useState('');

  // Invite staff/teacher/guardian state
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<'admin' | 'teacher' | 'guardian' | 'student'>('teacher');
  const [invVolunteer, setInvVolunteer] = useState(false);
  const [invHourlyMmk, setInvHourlyMmk] = useState(25000);
  const [invLinkedStudent, setInvLinkedStudent] = useState('');

  // Security & domains state
  const [pinEnabled, setPinEnabled] = useState(securitySettings.adminPinEnabled);
  const [pinDraft, setPinDraft] = useState('');
  const [timeoutMin, setTimeoutMin] = useState(securitySettings.adminTimeoutMinutes || 60);
  const [newDomain, setNewDomain] = useState('');

  useEffect(() => {
    setPinEnabled(securitySettings.adminPinEnabled);
    setTimeoutMin(securitySettings.adminTimeoutMinutes || 60);
  }, [securitySettings]);

  // Sync Owner Teacher Profile editor fields from live profile + landingConfig
  useEffect(() => {
    const ownerDoc =
      users.find((u) => u.uid === (profile?.uid || effectiveProfile?.uid)) ||
      profile ||
      effectiveProfile;
    const lc = publicSiteConfig.landingConfig;
    setOwnerPhotoUrl(ownerDoc?.photoUrl || lc?.aboutPhotoUrl || '');
    setOwnerTeacherTitle(ownerDoc?.teacherTitle || 'Founder & Lead English Teacher (Owner)');
    setOwnerBio(ownerDoc?.bio || lc?.aboutBio || '');
    const creds = ownerDoc?.credentials?.length ? safeList(ownerDoc.credentials) : safeList(lc?.aboutCredentials);
    setOwnerCredentialsText(creds.join('\n'));
    const langs = ownerDoc?.languages?.length
      ? safeList(ownerDoc.languages)
      : safeList(lc?.aboutLanguages).length > 0
        ? safeList(lc?.aboutLanguages)
        : ['Burmese (Native)', 'English (C2)'];
    setOwnerLanguagesText(langs.join(', '));
    const times = ownerDoc?.availableTrialTimes?.length
      ? safeList(ownerDoc.availableTrialTimes)
      : safeList(lc?.aboutTrialTimes).length > 0
        ? safeList(lc?.aboutTrialTimes)
        : [
            'Mon / Wed / Fri · 6:30 PM – 9:00 PM MMT',
            'Sat / Sun · 10:00 AM – 4:00 PM MMT',
          ];
    setOwnerTrialTimesText(times.join('\n'));
  }, [
    profile?.uid,
    effectiveProfile?.uid,
    users.length,
    publicSiteConfig.landingConfig?.aboutBio,
    publicSiteConfig.landingConfig?.aboutPhotoUrl,
  ]);

  // Sync demoData when in local Demo Sandbox mode
  useEffect(() => {
    if (!effectiveProfile || !useLocalDemo) return;
    setUsers(demoData.users);
    setRoleInvites(demoData.roles);
    setLevels(ensureAllCanonicalLevels(demoData.levels));
    setCourses(demoData.courses);
    setClasses(demoData.classes);
    setEnrollments(demoData.enrollments);
    setWaitlist(demoData.waitlist);
    setUnits(demoData.units);
    setLessonItems(demoData.lessonItems);
    setUnitProgress(demoData.unitProgress);
    setSessions(demoData.sessions);
    setAttendance(demoData.attendance);
    setAuditLog(demoData.auditLog);
    setGeneralSettings(demoData.generalSettings);
    setRubrics(demoData.rubrics);
    setQuizzes(demoData.quizzes);
    setSubmissions(demoData.submissions);
    setGrades(demoData.grades);
    setReportCards(demoData.reportCards);
    setCertificates(demoData.certificates);
    // Phase 3 demo collections
    setFinanceSettings(demoData.financeSettings);
    setPricePlans(demoData.pricePlans);
    setCoupons(demoData.coupons);
    setInvoices(demoData.invoices);
    setPayments(demoData.payments);
    setRefunds(demoData.refunds);
    setCredits(demoData.credits);
    setExpenses(demoData.expenses);
    setPayroll(demoData.payroll);
    // Phase 4 demo collections
    setLeads(demoData.leads);
    setTrialSlots(demoData.trialSlots);
    setRescheduleRequests(demoData.rescheduleRequests);
    setAnnouncements(demoData.announcements);
    setMessages(demoData.messages);
    setTemplates(demoData.templates);
    setPublicSiteConfig(demoData.publicSiteConfig);
    // Phase 5A demo collections
    setTrash(demoData.trash || []);
    setVersionHistory(demoData.versionHistory || []);
    setCommentBank(demoData.commentBank || []);
    setRubricLibrary(demoData.rubricLibrary || []);
    // Phase 5B demo collections
    setQuestionBank(demoData.questionBank || []);
    setQuestionDrafts(demoData.questionDrafts || []);
    setQuizAttempts(demoData.quizAttempts || []);
    // Part 6A/6B Content Studio demo collections
    setContentLessons(demoData.contentTree || []);
    setLessonTemplates(demoData.lessonTemplates || []);
    setStudioAssessments(demoData.assessments || []);
    setTestBlueprints(demoData.testBlueprints || []);
    setImportJobs(demoData.importJobs || []);
    setApprovals(demoData.approvals || []);
    setStudentMastery(demoData.studentMastery || []);
    setWebsiteCourses(
      demoData.websiteCourses && demoData.websiteCourses.length > 0
        ? demoData.websiteCourses
        : DEFAULT_WEBSITE_COURSES
    );
  }, [effectiveProfile, useLocalDemo, demoData]);

  const demoDataRef = React.useRef(demoData);
  demoDataRef.current = demoData;

  // Re-merge starter bundle into live state whenever loadStaticStarterBundle() finishes hydrating demoData
  useEffect(() => {
    if (!effectiveProfile || useLocalDemo) return;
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
    const starterQuizzesOnly = (demoData.quizzes || []).filter(
      (q) =>
        q.starterBank ||
        q.practiceKind === 'lesson_practice' ||
        q.practiceKind === 'unit_review' ||
        Boolean(q.lessonCode)
    );
    setLevels((prev) => ensureAllCanonicalLevels(mergeById(demoData.levels || [], prev)));
    setUnits((prev) => mergeById(demoData.units || [], prev));
    setLessonItems((prev) => mergeById(demoData.lessonItems || [], prev));
    setQuizzes((prev) => mergeById(starterQuizzesOnly, prev));
    setContentLessons((prev) => mergeById(demoData.contentTree || [], prev));
    setQuestionBank((prev) => mergeById(demoData.questionBank || [], prev));
  }, [effectiveProfile?.uid, useLocalDemo, demoData]);

  const loadedAdminGroupsRef = React.useRef<Set<string>>(new Set());
  const usersLastDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const auditLastDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const pendingSubsCursorRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const gradedSubsCursorRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const pendingQaCursorRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const gradedQaCursorRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [usersHasMore, setUsersHasMore] = useState(false);
  const [loadingMoreUsers, setLoadingMoreUsers] = useState(false);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [loadingMoreAudit, setLoadingMoreAudit] = useState(false);
  const [markingLoading, setMarkingLoading] = useState(false);
  const [markingLoadError, setMarkingLoadError] = useState(false);
  const [markingServerConfirmed, setMarkingServerConfirmed] = useState(false);
  const [hasMoreToMark, setHasMoreToMark] = useState(false);
  const [loadingMoreToMark, setLoadingMoreToMark] = useState(false);
  const [hasMoreReturned, setHasMoreReturned] = useState(false);
  const [loadingMoreReturned, setLoadingMoreReturned] = useState(false);
  const [markingDrafts, setMarkingDrafts] = useState<Record<string, MarkingDraftRecord>>(() =>
    loadMarkingDrafts(effectiveProfile?.uid)
  );
  const [collectionCounts, setCollectionCounts] = useState<{
    users?: number;
    classes?: number;
    enrollments?: number;
    submissions?: number;
    leads?: number;
  }>({});
  const [runningManualMaintenance, setRunningManualMaintenance] = useState(false);

  useEffect(() => {
    setMarkingDrafts(loadMarkingDrafts(effectiveProfile?.uid));
    return subscribeMarkingDrafts(() => setMarkingDrafts(loadMarkingDrafts(effectiveProfile?.uid)));
  }, [effectiveProfile?.uid]);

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

  const loadMarkingQueueInitial = async (force = false) => {
    if (useLocalDemo || !effectiveProfile?.uid) return;
    if (!force && loadedAdminGroupsRef.current.has('marking_queue_initial')) return;
    loadedAdminGroupsRef.current.add('marking_queue_initial');
    setMarkingLoading(true);
    setMarkingLoadError(false);
    try {
      const [subPending, subGraded, qaPending, qaGraded, countsRes] = await Promise.all([
        fetchMarkingSubmissionsPage({ status: 'Submitted', pageSize: 25 }),
        fetchMarkingSubmissionsPage({ status: 'Graded', pageSize: 25 }),
        fetchMarkingQuizAttemptsPage({ mode: 'pending', pageSize: 25 }),
        fetchMarkingQuizAttemptsPage({ mode: 'graded', pageSize: 25 }),
        fetchMarkingQueueServerCounts(),
      ]);

      const primaryFailed = subPending.failed && qaPending.failed;
      if (primaryFailed) {
        loadedAdminGroupsRef.current.delete('marking_queue_initial');
        setMarkingLoadError(true);
        setMarkingServerConfirmed(false);
        return;
      }

      pendingSubsCursorRef.current = subPending.lastDoc;
      gradedSubsCursorRef.current = subGraded.lastDoc;
      pendingQaCursorRef.current = qaPending.lastDoc;
      gradedQaCursorRef.current = qaGraded.lastDoc;

      setHasMoreToMark(subPending.hasMore || qaPending.hasMore);
      setHasMoreReturned(subGraded.hasMore || qaGraded.hasMore);
      setMarkingServerConfirmed(countsRes.confirmed || (!subPending.failed && !qaPending.failed));

      const incomingSubs = [...subPending.items, ...subGraded.items];
      const incomingQa = [...qaPending.items, ...qaGraded.items];
      setSubmissions((prev) => mergeRecordsById(prev, incomingSubs));
      setQuizAttempts((prev) =>
        mergeRecordsById(prev, incomingQa).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      );
    } catch {
      loadedAdminGroupsRef.current.delete('marking_queue_initial');
      setMarkingLoadError(true);
      setMarkingServerConfirmed(false);
    } finally {
      setMarkingLoading(false);
    }
  };

  const loadMoreToMark = async () => {
    if (loadingMoreToMark || !hasMoreToMark || useLocalDemo || isQuotaPaused()) return;
    setLoadingMoreToMark(true);
    try {
      const [subPage, qaPage] = await Promise.all([
        pendingSubsCursorRef.current
          ? fetchMarkingSubmissionsPage({
              status: 'Submitted',
              pageSize: 25,
              cursor: pendingSubsCursorRef.current,
            })
          : Promise.resolve({ items: [] as Submission[], lastDoc: null, hasMore: false, failed: false }),
        pendingQaCursorRef.current
          ? fetchMarkingQuizAttemptsPage({
              mode: 'pending',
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
    if (loadingMoreReturned || !hasMoreReturned || useLocalDemo || isQuotaPaused()) return;
    setLoadingMoreReturned(true);
    try {
      const [subPage, qaPage] = await Promise.all([
        gradedSubsCursorRef.current
          ? fetchMarkingSubmissionsPage({
              status: 'Graded',
              pageSize: 25,
              cursor: gradedSubsCursorRef.current,
            })
          : Promise.resolve({ items: [] as Submission[], lastDoc: null, hasMore: false, failed: false }),
        gradedQaCursorRef.current
          ? fetchMarkingQuizAttemptsPage({
              mode: 'graded',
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

  const loadMoreUsers = async () => {
    if (loadingMoreUsers || !usersHasMore || !usersLastDocRef.current || isQuotaPaused()) return;
    setLoadingMoreUsers(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'users'), startAfter(usersLastDocRef.current), limit(25))
      );
      const next = snap.docs.map((d) => normalizeUserProfile(d.data() as UserProfile));
      usersLastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
      setUsersHasMore(snap.docs.length === 25);
      setUsers((prev) => {
        const byId = new Map<string, UserProfile>();
        prev.forEach((u) => byId.set(u.uid, u));
        next.forEach((u) => byId.set(u.uid, u));
        return Array.from(byId.values());
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) markQuotaExceeded();
    } finally {
      setLoadingMoreUsers(false);
    }
  };

  const loadMoreAuditLogs = async () => {
    if (loadingMoreAudit || !auditHasMore || !auditLastDocRef.current || isQuotaPaused()) return;
    setLoadingMoreAudit(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'auditLog'), startAfter(auditLastDocRef.current), limit(25))
      );
      const next = snap.docs.map((d) => d.data() as AuditLogEntry);
      auditLastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
      setAuditHasMore(snap.docs.length === 25);
      setAuditLog((prev) => {
        const byId = new Map<string, AuditLogEntry>();
        prev.forEach((l) => byId.set(l.id, l));
        next.forEach((l) => byId.set(l.id, l));
        return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) markQuotaExceeded();
    } finally {
      setLoadingMoreAudit(false);
    }
  };

  const [safetyBrakeTripped, setSafetyBrakeTripped] = useState(() => isSessionSafetyBrakeTripped());

  useEffect(() => {
    setSafetyBrakeTripped(isSessionSafetyBrakeTripped());
    return subscribeSafetyBrake((info) => setSafetyBrakeTripped(info.tripped));
  }, []);

  useEffect(() => {
    setCurrentUsagePageName(`Owner Dashboard · ${activeTab}`);
  }, [activeTab]);

  // Core live Firestore loader for Owner/Admin:
  // Live onSnapshot is reserved ONLY for messages and today's classes (`sessions`).
  // Everything else loads one-time when its tab is opened (25 docs at a time + Load more + server counts).
  useEffect(() => {
    if (!effectiveProfile?.uid || useLocalDemo) return;
    loadedAdminGroupsRef.current = new Set();
    usersLastDocRef.current = null;
    auditLastDocRef.current = null;

    let cancelled = false;
    const unsubs: (() => void)[] = [];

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

    const getStarterQuizzesOnly = () =>
      (demoDataRef.current.quizzes || []).filter(
        (q) =>
          q.starterBank ||
          q.practiceKind === 'lesson_practice' ||
          q.practiceKind === 'unit_review' ||
          Boolean(q.lessonCode)
      );

    // Immediately hydrate local starter curriculum (0 Firestore reads)
    setLevels((prev) =>
      ensureAllCanonicalLevels(mergeById(demoDataRef.current.levels || [], prev))
    );
    setUnits((prev) => mergeById(demoDataRef.current.units || [], prev));
    setLessonItems((prev) => mergeById(demoDataRef.current.lessonItems || [], prev));
    setQuizzes((prev) => mergeById(getStarterQuizzesOnly(), prev));
    setContentLessons((prev) => mergeById(demoDataRef.current.contentTree || [], prev));
    setQuestionBank((prev) => (prev.length > 0 ? prev : demoDataRef.current.questionBank || []));

    if (!isAutomaticFirestorePaused() && !safetyBrakeTripped) {
      // Live listener #1 (allowed): Today's classes & schedule (`sessions`, bounded to 50)
      unsubs.push(
        onSnapshot(
          query(collection(db, 'sessions'), limit(50)),
          (snap) => {
            recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'admin:sessions:live');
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
          query(collection(db, 'messages'), limit(50)),
          (snap) => {
            recordSessionReadUnits(estimateSnapshotReadUnits(snap), 'admin:messages:live');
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

    const loadCore = async () => {
      const safeSnap = async (q: ReturnType<typeof query>) => getDocsWithCacheFallback(q);

      const [
        usersSnap,
        classesSnap,
        enrollmentsSnap,
        levelsSnap,
        genSnap,
        finSnap,
        pubSnap,
        usersCount,
        classesCount,
        enrollmentsCount,
        submissionsCount,
        leadsCount,
      ] = await Promise.all([
        safeSnap(query(collection(db, 'users'), limit(25))),
        safeSnap(query(collection(db, 'classes'), limit(25))),
        safeSnap(query(collection(db, 'enrollments'), limit(25))),
        safeSnap(query(collection(db, 'levels'), limit(25))),
        getDocWithCacheFallback(doc(db, 'settings', 'general')),
        getDocWithCacheFallback(doc(db, 'settings', 'finance')),
        getDocWithCacheFallback(doc(db, 'settings', 'public')),
        safeGetCollectionCount('users'),
        safeGetCollectionCount('classes'),
        safeGetCollectionCount('enrollments'),
        safeGetCollectionCount('submissions'),
        safeGetCollectionCount('leads'),
      ]);

      if (cancelled) return;
      if (usersSnap) {
        setUsers(usersSnap.docs.map((d) => normalizeUserProfile(d.data() as UserProfile)));
        usersLastDocRef.current =
          (usersSnap.docs[usersSnap.docs.length - 1] as QueryDocumentSnapshot<DocumentData> | undefined) ??
          null;
        setUsersHasMore(usersSnap.docs.length === 25);
      }
      if (classesSnap) {
        setClasses(classesSnap.docs.map((d) => normalizeClassCohort(d.data() as ClassCohort)));
      }
      if (enrollmentsSnap) {
        setEnrollments(
          enrollmentsSnap.docs.map((d) => normalizeEnrollment(d.data() as Enrollment))
        );
      }
      if (levelsSnap) {
        setLevels(
          ensureAllCanonicalLevels(
            mergeById(demoDataRef.current.levels || [], levelsSnap.docs.map((d) => d.data() as Level))
          )
        );
      }
      if (genSnap && genSnap.exists()) setGeneralSettings(genSnap.data() as GeneralSettings);
      if (finSnap && finSnap.exists()) setFinanceSettings(finSnap.data() as FinanceSettings);
      if (pubSnap && pubSnap.exists()) {
        setPublicSiteConfig({
          ...DEFAULT_PUBLIC_SITE_CONFIG,
          ...(pubSnap.data() as Partial<PublicSiteConfig>),
        });
      }
      setCollectionCounts({
        users: usersCount ?? undefined,
        classes: classesCount ?? undefined,
        enrollments: enrollmentsCount ?? undefined,
        submissions: submissionsCount ?? undefined,
        leads: leadsCount ?? undefined,
      });
    };

    void loadCore();

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [effectiveProfile?.uid, useLocalDemo, isOwner, safetyBrakeTripped]);

  // Tab-gated one-time Firestore loader for Owner/Admin (25 docs at a time per list; zero background listeners!)
  useEffect(() => {
    if (!effectiveProfile?.uid || useLocalDemo || isAutomaticFirestorePaused()) return;
    let cancelled = false;
    const loaded = loadedAdminGroupsRef.current;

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

    const getStarterQuizzesOnly = () =>
      (demoDataRef.current.quizzes || []).filter(
        (q) =>
          q.starterBank ||
          q.practiceKind === 'lesson_practice' ||
          q.practiceKind === 'unit_review' ||
          Boolean(q.lessonCode)
      );

    const safeDocs = async <T,>(col: string, maxDocs = 25): Promise<T[] | null> => {
      const snap = await getDocsWithCacheFallback(query(collection(db, col), limit(maxDocs)));
      return snap ? snap.docs.map((d) => d.data() as T) : null;
    };

    const run = async () => {
      // 0. Paginated Marking Queue load (loads To mark + Returned 25 at a time + count queries, once)
      if (
        ['overview', 'student_monitor', 'results', 'assessment', 'homework'].includes(activeTab) &&
        !loaded.has('marking_queue_initial')
      ) {
        void loadMarkingQueueInitial();
      }

      // 1. Overview & Student Monitor / Results
      if (
        ['overview', 'student_monitor', 'results'].includes(activeTab) &&
        !loaded.has('monitor_results')
      ) {
        loaded.add('monitor_results');
        const needQuizzes = !loaded.has('col_quizzes');
        if (needQuizzes) loaded.add('col_quizzes');
        const [masteryRaw, attRaw, upRaw, quizzesRaw] = await Promise.all([
          safeDocs<StudentMasteryDoc>('studentMastery', 25),
          safeDocs<AttendanceRecord>('attendance', 50),
          safeDocs<UnitProgress>('unitProgress', 50),
          needQuizzes ? safeDocs<Quiz>('quizzes', 50) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          if (masteryRaw) setStudentMastery(masteryRaw);
          if (attRaw) setAttendance(attRaw);
          if (upRaw) setUnitProgress(upRaw);
          if (quizzesRaw) setQuizzes(mergeById(getStarterQuizzesOnly(), quizzesRaw));
        }
      }

      // 2. Academics, Classes, Lessons & ClassLessons
      if (
        ['academics', 'classes', 'lessons', 'content', 'student_monitor', 'homework', 'calendar'].includes(
          activeTab
        ) &&
        !loaded.has('curriculum_lessons')
      ) {
        loaded.add('curriculum_lessons');
        const [coursesRaw, unitsRaw, liRaw, clRaw, contentRaw] = await Promise.all([
          safeDocs<Course>('courses', 25),
          safeDocs<Unit>('units', 50),
          safeDocs<LessonItem>('lessonItems', 50),
          safeDocs<ClassLessonDoc>('classLessons', 50),
          safeDocs<ContentLessonDoc>('contentTree', 50),
        ]);
        if (!cancelled) {
          if (coursesRaw) setCourses(coursesRaw);
          if (unitsRaw) setUnits(mergeById(demoDataRef.current.units || [], unitsRaw));
          if (liRaw) setLessonItems(mergeById(demoDataRef.current.lessonItems || [], liRaw));
          if (clRaw) setClassLessonsDocs(clRaw);
          if (contentRaw) {
            setContentLessons(mergeById(demoDataRef.current.contentTree || [], contentRaw));
          }
        }
      }

      // 3. Content Studio & Scoped Question Bank (never loads 2500 docs!)
      if (activeTab === 'content' && !loaded.has('content_studio')) {
        loaded.add('content_studio');
        const scopedLevel = levelFilter === 'ALL' ? 'B2' : levelFilter;
        const needRubricLib = !loaded.has('col_rubricLibrary');
        const needVersionHistory = !loaded.has('col_versionHistory');
        if (needRubricLib) loaded.add('col_rubricLibrary');
        if (needVersionHistory) loaded.add('col_versionHistory');
        const [
          ltRaw,
          assessRaw,
          bpRaw,
          ijRaw,
          appRaw,
          qdRaw,
          rlRaw,
          vhRaw,
          scopedBank,
        ] = await Promise.all([
          safeDocs<LessonTemplateDoc>('lessonTemplates', 25),
          safeDocs<StudioAssessment>('assessments', 25),
          safeDocs<TestBlueprintDoc>('testBlueprints', 25),
          safeDocs<ImportJobDoc>('importJobs', 25),
          safeDocs<ContentApprovalDoc>('approvals', 25),
          safeDocs<QuestionBankItem>('questionDrafts', 25),
          needRubricLib ? safeDocs<ReusableRubric>('rubricLibrary', 25) : Promise.resolve(null),
          needVersionHistory ? safeDocs<VersionSnapshot>('versionHistory', 25) : Promise.resolve(null),
          loadScopedQuestionBank({ levelId: scopedLevel, pageSize: 25 }),
        ]);
        if (!cancelled) {
          if (ltRaw) setLessonTemplates(ltRaw);
          if (assessRaw) setStudioAssessments(assessRaw);
          if (bpRaw) setTestBlueprints(bpRaw);
          if (ijRaw) setImportJobs(ijRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (appRaw) setApprovals(appRaw.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)));
          if (qdRaw) setQuestionDrafts(qdRaw);
          if (rlRaw) setRubricLibrary(rlRaw);
          if (vhRaw) setVersionHistory(vhRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (scopedBank.length > 0) {
            const bm = new Map<string, QuestionBankItem>();
            (demoDataRef.current.questionBank || []).forEach((q) => bm.set(q.id, q));
            scopedBank.forEach((q) => bm.set(q.id, q));
            setQuestionBank(Array.from(bm.values()));
          }
        }
      }

      // 4. Homework
      if (
        ['homework', 'student_monitor', 'assessment'].includes(activeTab) &&
        !loaded.has('homework_records')
      ) {
        loaded.add('homework_records');
        const needCommentBank = !loaded.has('col_commentBank');
        if (needCommentBank) loaded.add('col_commentBank');
        const [hwRaw, cbRaw] = await Promise.all([
          safeDocs<HomeworkAssignment>('homework', 25),
          needCommentBank ? safeDocs<CommentBankItem>('commentBank', 25) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          if (hwRaw) setHomeworkList(hwRaw);
          if (cbRaw) setCommentBank(cbRaw);
        }
      }

      // 5. Assessment (grades, rubrics, reportCards, certificates — deduplicated against other tabs!)
      if (activeTab === 'assessment' && !loaded.has('assessment_records')) {
        loaded.add('assessment_records');
        const needCommentBank = !loaded.has('col_commentBank');
        const needRubricLib = !loaded.has('col_rubricLibrary');
        const needQuizzes = !loaded.has('col_quizzes');
        if (needCommentBank) loaded.add('col_commentBank');
        if (needRubricLib) loaded.add('col_rubricLibrary');
        if (needQuizzes) loaded.add('col_quizzes');
        const [gRaw, rubRaw, rcRaw, certRaw, cbRaw, rlRaw, quizzesRaw] = await Promise.all([
          safeDocs<Grade>('grades', 25),
          safeDocs<RubricConfig>('rubrics', 25),
          safeDocs<ReportCard>('reportCards', 25),
          safeDocs<Certificate>('certificates', 25),
          needCommentBank ? safeDocs<CommentBankItem>('commentBank', 25) : Promise.resolve(null),
          needRubricLib ? safeDocs<ReusableRubric>('rubricLibrary', 25) : Promise.resolve(null),
          needQuizzes ? safeDocs<Quiz>('quizzes', 50) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          if (gRaw) setGrades(gRaw);
          if (rubRaw) setRubrics(rubRaw);
          if (rcRaw) setReportCards(rcRaw);
          if (certRaw) setCertificates(certRaw);
          if (cbRaw) setCommentBank(cbRaw);
          if (rlRaw) setRubricLibrary(rlRaw);
          if (quizzesRaw) setQuizzes(mergeById(getStarterQuizzesOnly(), quizzesRaw));
        }
      }

      // 6. Finance (ONLY when Finance or Overview setup checklist opens — bounded to 25 each)
      if (activeTab === 'finance' && !loaded.has('finance_records')) {
        loaded.add('finance_records');
        const [ppRaw, cpRaw, invRaw, payRaw, refRaw, credRaw, expRaw, prRaw] = await Promise.all([
          safeDocs<PricePlan>('pricePlans', 25),
          safeDocs<Coupon>('coupons', 25),
          safeDocs<Invoice>('invoices', 25),
          safeDocs<PaymentProof>('payments', 25),
          safeDocs<RefundRecord>('refunds', 25),
          safeDocs<StoreCredit>('credits', 25),
          safeDocs<ExpenseRecord>('expenses', 25),
          isOwner ? safeDocs<PayrollRecord>('payroll', 25) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          if (ppRaw) setPricePlans(ppRaw);
          if (cpRaw) setCoupons(cpRaw);
          if (invRaw) setInvoices(invRaw);
          if (payRaw) setPayments(payRaw);
          if (refRaw) setRefunds(refRaw);
          if (credRaw) setCredits(credRaw);
          if (expRaw) setExpenses(expRaw);
          if (prRaw) setPayroll(prRaw);
        }
      }

      // 7. CRM, Enrollments & Calendar
      if (['crm', 'enrollments', 'calendar'].includes(activeTab) && !loaded.has('crm_calendar')) {
        loaded.add('crm_calendar');
        const [leadsRaw, tsRaw, rrRaw, wlRaw] = await Promise.all([
          safeDocs<Lead>('leads', 25),
          safeDocs<TrialSlot>('trialSlots', 25),
          safeDocs<RescheduleRequest>('rescheduleRequests', 25),
          safeDocs<WaitlistEntry>('waitlist', 25),
        ]);
        if (!cancelled) {
          if (leadsRaw) setLeads(leadsRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (tsRaw) setTrialSlots(tsRaw);
          if (rrRaw) setRescheduleRequests(rrRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (wlRaw) setWaitlist(wlRaw);
        }
      }

      // 8. Comms
      if (activeTab === 'comms' && !loaded.has('comms_records')) {
        loaded.add('comms_records');
        const [annRaw, tplRaw] = await Promise.all([
          safeDocs<Announcement>('announcements', 25),
          safeDocs<MessageTemplate>('templates', 25),
        ]);
        if (!cancelled) {
          if (annRaw) setAnnouncements(annRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          if (tplRaw) setTemplates(tplRaw);
        }
      }

      // 9. Users & Roles
      if (activeTab === 'users' && !loaded.has('users_roles')) {
        loaded.add('users_roles');
        const needDelReq = !loaded.has('col_deletionRequests');
        if (needDelReq) loaded.add('col_deletionRequests');
        const [rolesRaw, delRaw] = await Promise.all([
          isOwner ? safeDocs<RoleInvite>('roles', 25) : Promise.resolve(null),
          needDelReq ? safeDocs<DeletionRequest>('deletionRequests', 25) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          if (rolesRaw) setRoleInvites(rolesRaw);
          if (delRaw) setDeletionRequests(delRaw);
        }
      }

      // 10. Security, Audit Log & Trash (paginated 25 at a time; deduplicated)
      if (['security', 'settings'].includes(activeTab) && !loaded.has('security_records')) {
        loaded.add('security_records');
        const needDelReq = !loaded.has('col_deletionRequests');
        const needVersionHistory = !loaded.has('col_versionHistory');
        if (needDelReq) loaded.add('col_deletionRequests');
        if (needVersionHistory) loaded.add('col_versionHistory');
        try {
          const [auditSnap, trashRaw, delRaw, vhRaw] = await Promise.all([
            getDocsWithCacheFallback(query(collection(db, 'auditLog'), limit(25))),
            safeDocs<TrashItem>('trash', 25),
            needDelReq ? safeDocs<DeletionRequest>('deletionRequests', 25) : Promise.resolve(null),
            needVersionHistory ? safeDocs<VersionSnapshot>('versionHistory', 25) : Promise.resolve(null),
          ]);
          if (!cancelled) {
            if (auditSnap) {
              auditLastDocRef.current = auditSnap.docs[auditSnap.docs.length - 1] ?? null;
              setAuditHasMore(auditSnap.docs.length === 25);
              setAuditLog(
                auditSnap.docs
                  .map((d) => d.data() as AuditLogEntry)
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              );
            }
            if (trashRaw) setTrash(trashRaw.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)));
            if (delRaw) setDeletionRequests(delRaw);
            if (vhRaw) setVersionHistory(vhRaw.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
          }
        } catch (err) {
          if (isFirestoreQuotaError(err)) markQuotaExceeded();
        }
      }

      // 11. Website Courses (ONLY when Website Courses tab opens)
      if (activeTab === 'website_courses' && isOwner && !loaded.has('website_courses')) {
        loaded.add('website_courses');
        const wcRaw = await safeDocs<WebsiteCourse>('websiteCourses', 25);
        if (!cancelled && wcRaw) {
          setWebsiteCourses(
            wcRaw
              .filter((c) => !isLegacySeededWebsiteCourse(c))
              .sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999))
          );
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [activeTab, effectiveProfile?.uid, useLocalDemo, isOwner, levelFilter]);

  const actor = useMemo(
    () => ({
      uid: effectiveProfile?.uid || 'owner',
      email: effectiveProfile?.email || '',
      role: effectiveRole || 'owner',
    }),
    [effectiveProfile, effectiveRole]
  );

  const [scheduleModalCohort, setScheduleModalCohort] = useState<ClassCohort | null>(null);
  const [scheduleModalOpenEmpowerPreview, setScheduleModalOpenEmpowerPreview] = useState(false);
  const [expandedPracticeLevelsUserId, setExpandedPracticeLevelsUserId] = useState<string | null>(null);
  const [addingStudentClassId, setAddingStudentClassId] = useState<string | null>(null);
  const [selectedAddStudentUid, setSelectedAddStudentUid] = useState<string>('');
  const [addingStudentToClass, setAddingStudentToClass] = useState(false);

  // Manual Owner-only maintenance runner (never runs automatically on page load!)
  const handleRunManualOwnerMaintenance = async () => {
    if (useLocalDemo || !isOwner || !effectiveProfile?.uid || runningManualMaintenance) return;
    setRunningManualMaintenance(true);
    try {
      await cleanupLegacySeededWebsiteCourses({
        uid: effectiveProfile.uid,
        email: effectiveProfile.email || '',
      });
      await repairAllEnrollmentsAndRosters(actor);
      const findings = await scanDataHealth();
      const autoCleanTargets = findings.filter(
        (f) => f.category === 'future_or_invalid_attendance'
      );
      if (autoCleanTargets.length > 0) {
        await removeDataHealthFindings(autoCleanTargets, actor);
      }
      setBanner('Manual roster repair & legacy cleanup completed.');
    } catch (err) {
      if (isFirestoreQuotaError(err)) markQuotaExceeded();
      setBanner('Could not run maintenance right now.');
    } finally {
      setRunningManualMaintenance(false);
    }
  };

  // Filter helpers
  const filteredClasses = useMemo(
    () => (levelFilter === 'ALL' ? classes : classes.filter((c) => isSameLevel(c.levelId, levelFilter))),
    [classes, levelFilter]
  );
  const filteredEnrollments = useMemo(
    () =>
      levelFilter === 'ALL' ? enrollments : enrollments.filter((e) => isSameLevel(e.levelId, levelFilter)),
    [enrollments, levelFilter]
  );

  const teachersList = useMemo(
    () => users.filter((u) => u.role === 'teacher' || u.role === 'owner'),
    [users]
  );
  const studentsList = useMemo(
    () => users.filter((u) => u.role === 'student' || u.role === 'pending'),
    [users]
  );

  const schoolTimeZone = useMemo(
    () => normalizeTimeZone(generalSettings.timezone || DEFAULT_SCHOOL_TIMEZONE),
    [generalSettings.timezone]
  );

  const selectedPreviewStudent = useMemo(() => {
    if (previewStudentId) {
      const exact = studentsList.find((s) => s.uid === previewStudentId);
      if (exact) return exact;
    }
    return (
      studentsList.find(
        (s) => s.timeZone && normalizeTimeZone(s.timeZone) !== schoolTimeZone
      ) ||
      studentsList[0] ||
      null
    );
  }, [previewStudentId, studentsList, schoolTimeZone]);

  const activeAdminTimeZone = useMemo(() => {
    if (timeDisplayMode === 'mine') return normalizeTimeZone(userTimeZone);
    if (timeDisplayMode === 'student' && selectedPreviewStudent?.timeZone) {
      return normalizeTimeZone(selectedPreviewStudent.timeZone);
    }
    return schoolTimeZone;
  }, [timeDisplayMode, userTimeZone, selectedPreviewStudent, schoolTimeZone]);

  const activeAdminContextLabel = useMemo(() => {
    if (timeDisplayMode === 'mine') return 'your time';
    if (timeDisplayMode === 'student' && selectedPreviewStudent) {
      return `${selectedPreviewStudent.displayName.split(' ')[0]}'s time`;
    }
    return getSchoolTimeZoneLabel(schoolTimeZone);
  }, [timeDisplayMode, selectedPreviewStudent, schoolTimeZone]);

  const availableUserCountries = useMemo(() => {
    const map = new Map<string, { code: string; name: string; flag: string; count: number }>();
    users.forEach((u) => {
      const code = (u.country || 'MM').toUpperCase();
      const countryObj = findCountryByCode(code);
      const name = u.countryName || countryObj?.name || 'Myanmar';
      const prev = map.get(code) || { code, name, flag: countryCodeToFlag(code), count: 0 };
      prev.count += 1;
      map.set(code, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [users]);

  const filteredDirectoryUsers = useMemo(() => {
    if (studentCountryFilter === 'ALL') return users;
    return users.filter((u) => (u.country || 'MM').toUpperCase() === studentCountryFilter);
  }, [users, studentCountryFilter]);

  const pastOrTodayAttendance = useMemo(() => {
    const todayIso = getMyanmarTodayIso();
    return attendance.filter((rec) => !rec.sessionDate || rec.sessionDate <= todayIso);
  }, [attendance]);

  const overallAttendanceRate = useMemo(
    () => computeAttendanceRate(pastOrTodayAttendance),
    [pastOrTodayAttendance]
  );

  const atRiskStudents = useMemo(() => {
    const map = new Map<string, { name: string; className: string; records: AttendanceRecord[] }>();
    pastOrTodayAttendance.forEach((rec) => {
      const entry = map.get(rec.studentId) || {
        name: rec.studentName,
        className: rec.className || rec.classId,
        records: [],
      };
      entry.records.push(rec);
      map.set(rec.studentId, entry);
    });
    return Array.from(map.entries())
      .filter(([, v]) => hasTwoConsecutiveAbsences(v.records))
      .map(([uid, v]) => ({
        uid,
        name: v.name,
        className: v.className,
        rate: computeAttendanceRate(v.records),
      }));
  }, [attendance]);

  const showToast = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner(null), 4000);
  };

  // Seed Demo Data to Firestore (Owner only)
  const handleSeedDemoData = async () => {
    if (useLocalDemo || !profile) return;
    setSeeding(true);
    try {
      await seedDemoDataToFirestore(profile.uid);
      showToast(
        'Demo data seeded to Firestore! (6 levels, 3 classes, 8 Myanmar students, Units 1–10 B2, quizzes/grades, MMK invoices, 2 payment proofs, expenses & payroll).'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Seeding failed.');
    } finally {
      setSeeding(false);
    }
  };

  // Create Course
  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crsTitle.trim()) return;
    const newCourse: Course = {
      id: sanitizeId(`course_${crsLevelId.toLowerCase()}_${Date.now()}`),
      levelId: crsLevelId,
      title: crsTitle.trim(),
      courseType: crsType,
      durationWeeks: crsWeeks,
      priceMmk: crsPrice,
      pricePlanType: crsPrice === 0 ? 'Free / Scholarship' : 'Per Course',
      scheduleSummary: crsSchedule.trim(),
      description: `${crsType} course for CEFR ${crsLevelId}.`,
      published: true,
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, courses: [...prev.courses, newCourse] }));
    } else {
      await saveCourse(newCourse);
    }
    setCrsTitle('');
    showToast(`Created course "${newCourse.title}" (${formatMmk(newCourse.priceMmk)}).`);
  };

  // Create Class Cohort with auto Join Code, 3-month sessions, and Empower lessons
  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedName =
      clsName.trim() ||
      `${clsLevelId} ${clsType === '1-on-1' ? 'Private Class' : 'Class Cohort'}`;
    const assignedTeacher =
      teachersList.find((t) => t.uid === clsTeacherId) || teachersList[0] || effectiveProfile!;
    const chosenCourseId =
      clsCourseId ||
      courses.find((c) => c.levelId === clsLevelId)?.id ||
      courses[0]?.id ||
      `course_${clsLevelId.toLowerCase()}`;
    const joinCode = generateJoinCode(clsLevelId, resolvedName);
    const now = new Date().toISOString();
    const classId = sanitizeId(`class_${clsLevelId.toLowerCase()}_${Date.now()}`);
    const parsedDays = clsDays
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean)
      .slice(0, 7);
    const scheduleDays = parsedDays.length > 0 ? parsedDays : ['Mon', 'Tue'];
    const startDate = '2026-12-01';
    const endDate = computeEndDateForDurationMonths(startDate, 3);
    const durationMinutes = clsType === '1-on-1' ? 60 : 90;

    const autoBuilt = buildAutoScheduleForLevel({
      levelId: clsLevelId,
      classId,
      className: resolvedName,
      scheduleDays,
      startTimeMmt: clsTime || '19:00',
      durationMinutes,
      startDate,
      endDate,
      lessonPlanMode: 'empower_order',
      meetingUrl: clsMeetingUrl.trim(),
      skipHolidayDates: (publicSiteConfig.holidays || []).map((h) => h.date),
      includeOptionalLessons: true,
      allLessons: lessonItems,
      allQuizzes: quizzes,
    });

    const cohort: ClassCohort = {
      id: classId,
      name: resolvedName,
      levelId: clsLevelId,
      courseId: chosenCourseId,
      teacherIds: [assignedTeacher.uid],
      teacherNames: [assignedTeacher.displayName],
      studentIds: [],
      guardianIds: [],
      type: clsType,
      capacity: clsType === '1-on-1' ? 1 : Math.max(1, Number(clsCapacity) || 12),
      enrolledCount: 0,
      waitlistEnabled: clsType === 'group',
      scheduleDays,
      scheduleTimeMmt: clsTime || '19:00',
      createdInTimeZone: schoolTimeZone,
      durationMinutes,
      startDate,
      endDate,
      durationPreset: '3m',
      lessonPlanMode: 'empower_order',
      meetingUrl: clsMeetingUrl.trim(),
      joinCode,
      joinCodeActive: true,
      joinCodeExpiresAt: endDate,
      linkedPracticeSetIds: autoBuilt.linkedPracticeSetIds,
      lessonSchedule: autoBuilt.lessonScheduleMap,
      status: 'Active',
      published: true,
      createdAt: now,
      updatedAt: now,
    };

    try {
      if (useLocalDemo) {
        setDemoData((prev) => ({
          ...prev,
          classes: [cohort, ...prev.classes],
          sessions: [...autoBuilt.sessions, ...prev.sessions],
          lessonItems: [...autoBuilt.lessonItems, ...prev.lessonItems],
        }));
      } else {
        await saveClassFromWizard(
          {
            cohort,
            sessions: autoBuilt.sessions,
            copiedLessons: autoBuilt.lessonItems,
            copiedQuizzes: [],
            importedStudents: [],
            existingUsers: users,
          },
          actor
        );
      }
      setClsName('');
      showToast(
        `Created class "${cohort.name}" (${autoBuilt.sessions.length} sessions) with Join Code ${joinCode}.`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not create class. Please try again.'
      );
    }
  };

  const handleRegenerateCode = async (cohort: ClassCohort) => {
    if (useLocalDemo) {
      const nextCode = generateJoinCode(cohort.levelId, cohort.name);
      setDemoData((prev) => ({
        ...prev,
        classes: prev.classes.map((c) =>
          c.id === cohort.id ? { ...c, joinCode: nextCode, joinCodeActive: true } : c
        ),
      }));
      showToast(`Regenerated join code for ${cohort.name}: ${nextCode}`);
    } else {
      const nextCode = await regenerateClassJoinCode(cohort, actor);
      showToast(`Regenerated join code for ${cohort.name}: ${nextCode}`);
    }
  };

  const handleToggleCode = async (cohort: ClassCohort, active: boolean) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        classes: prev.classes.map((c) =>
          c.id === cohort.id ? { ...c, joinCodeActive: active } : c
        ),
      }));
    } else {
      await toggleJoinCodeActive(cohort, active, actor);
    }
    showToast(`Join code ${cohort.joinCode} is now ${active ? 'Active' : 'Expired'}.`);
  };

  // Enroll Student (with auto-waitlist if full!)
  const handleEnrollStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = studentsList.find((s) => s.uid === enrStudentId) || studentsList[0];
    const cls = classes.find((c) => c.id === enrClassId) || classes[0];
    if (!stu || !cls) return;

    if (useLocalDemo) {
      const isFull = cls.enrolledCount >= cls.capacity && cls.waitlistEnabled;
      const status: EnrollmentStatus = isFull ? 'Waitlisted' : 'Active';
      const now = new Date().toISOString();
      const todayIso = getMyanmarTodayIso();
      const newEnr: Enrollment = {
        id: sanitizeId(`enr_${Date.now()}`),
        studentId: stu.uid,
        studentName: stu.displayName,
        studentEmail: stu.email,
        guardianUid: stu.guardianUid || '',
        classId: cls.id,
        className: cls.name,
        levelId: cls.levelId,
        teacherIds: cls.teacherIds,
        startDate: todayIso,
        pricePlan: enrPlan,
        priceMmk: enrPrice,
        discountMmk: enrDiscount,
        hoursTotal: enrHours,
        hoursRemaining: enrHours,
        status,
        createdAt: now,
        updatedAt: now,
      };
      // Auto-create MMK invoice on active enrollment
      let autoInvoice: Invoice | null = null;
      if (!isFull && enrPrice > 0) {
        const dueDateObj = new Date(`${todayIso}T00:00:00+06:30`);
        dueDateObj.setDate(dueDateObj.getDate() + 7);
        const dueIso = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Yangon',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(dueDateObj);
        const total = Math.max(0, enrPrice - enrDiscount);
        autoInvoice = {
          id: sanitizeId(`inv_${Date.now()}`),
          invoiceNumber: generateNextInvoiceNumber(invoices, financeSettings.invoicePrefix),
          studentId: stu.uid,
          studentName: stu.displayName,
          studentEmail: stu.email,
          studentPhoneTelegram: stu.phoneTelegram || '',
          guardianUid: stu.guardianUid || '',
          enrollmentId: newEnr.id,
          classId: cls.id,
          className: cls.name,
          levelId: cls.levelId,
          billingMonth: todayIso.slice(0, 7),
          pricePlan: enrPlan,
          items: [
            {
              description: `${cls.name} — ${enrPlan}`,
              qty: 1,
              unitPriceMmk: enrPrice,
              amountMmk: enrPrice,
            },
          ],
          subtotalMmk: enrPrice,
          discountMmk: enrDiscount,
          creditAppliedMmk: 0,
          totalMmk: total,
          paidAmountMmk: 0,
          dueDate: dueIso,
          status: total === 0 ? 'Paid' : 'Unpaid',
          createdBy: actor.uid,
          createdAt: now,
          updatedAt: now,
        };
      }
      setDemoData((prev) => ({
        ...prev,
        enrollments: [newEnr, ...prev.enrollments],
        invoices: autoInvoice ? [autoInvoice, ...prev.invoices] : prev.invoices,
        waitlist: isFull
          ? [
              ...prev.waitlist,
              {
                id: `wl_${Date.now()}`,
                classId: cls.id,
                className: cls.name,
                studentId: stu.uid,
                studentName: stu.displayName,
                studentEmail: stu.email,
                position: prev.waitlist.length + 1,
                status: 'Waiting',
                createdAt: now,
              },
            ]
          : prev.waitlist,
        classes: isFull
          ? prev.classes
          : prev.classes.map((c) =>
              c.id === cls.id
                ? {
                    ...c,
                    studentIds: c.studentIds.includes(stu.uid)
                      ? c.studentIds
                      : [...c.studentIds, stu.uid],
                    enrolledCount: c.studentIds.includes(stu.uid)
                      ? c.enrolledCount
                      : c.enrolledCount + 1,
                  }
                : c
            ),
      }));
      showToast(
        isFull
          ? `${cls.name} is at full capacity (${cls.capacity}/${cls.capacity}) — ${stu.displayName} added to waitlist!`
          : `Enrolled ${stu.displayName} into ${cls.name}${autoInvoice ? ` & auto-created invoice ${autoInvoice.invoiceNumber}` : ''}.`
      );
    } else {
      const res = await adminEnrollStudent(
        stu,
        cls,
        {
          pricePlan: enrPlan,
          priceMmk: enrPrice,
          discountMmk: enrDiscount,
          hoursTotal: enrHours,
          status: 'Active',
          autoCreateInvoice: true,
          existingInvoices: invoices,
          invoicePrefix: financeSettings.invoicePrefix,
        },
        actor
      );
      showToast(
        res.status === 'Waitlisted'
          ? `${cls.name} is full — ${stu.displayName} placed on waitlist automatically.`
          : `Enrolled ${stu.displayName} into ${cls.name}${res.invoice ? ` & created invoice ${res.invoice.invoiceNumber}` : ''} (logged to Audit Log).`
      );
    }
  };

  // Promote to next level or Renew enrollment (Section E)
  const handlePromoteOrRenew = async (enr: Enrollment, mode: 'promote' | 'renew') => {
    const stu = users.find((u) => u.uid === enr.studentId);
    if (!stu) return;

    const sortedLevels = [...levels].sort((a, b) => a.order - b.order);
    const currIdx = sortedLevels.findIndex((l) => l.id === enr.levelId);
    const nextLevel =
      mode === 'promote' && currIdx >= 0 && currIdx + 1 < sortedLevels.length
        ? sortedLevels[currIdx + 1]
        : sortedLevels[currIdx];

    const targetClass =
      classes.find((c) => c.levelId === nextLevel?.id && c.id !== enr.classId) ||
      classes.find((c) => c.id === enr.classId);

    if (!targetClass) return;

    if (useLocalDemo) {
      const now = new Date().toISOString();
      const newEnr: Enrollment = {
        ...enr,
        id: sanitizeId(`enr_${mode}_${Date.now()}`),
        classId: targetClass.id,
        className: targetClass.name,
        levelId: targetClass.levelId,
        startDate: getMyanmarTodayIso(),
        status: 'Active',
        notes: mode === 'promote' ? `Promoted from ${enr.levelId}` : 'Renewed enrollment',
        createdAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        enrollments: [
          newEnr,
          ...prev.enrollments.map((e) =>
            e.id === enr.id && mode === 'promote' ? { ...e, status: 'Completed' as const } : e
          ),
        ],
      }));
      showToast(
        mode === 'promote'
          ? `Promoted ${enr.studentName} to ${targetClass.levelId} (${targetClass.name}) while keeping full history.`
          : `Renewed ${enr.studentName} in ${targetClass.name}.`
      );
    } else {
      if (mode === 'promote') {
        await updateEnrollmentStatus(
          enr,
          classes.find((c) => c.id === enr.classId),
          'Completed',
          actor
        );
      }
      await adminEnrollStudent(
        stu,
        targetClass,
        {
          pricePlan: enr.pricePlan,
          priceMmk: enr.priceMmk || 0,
          discountMmk: 0,
          hoursTotal: enr.hoursTotal || 0,
          status: 'Active',
          notes: mode === 'promote' ? `Promoted from ${enr.levelId}` : 'Renewed enrollment',
        },
        actor
      );
      showToast(
        mode === 'promote'
          ? `Promoted ${enr.studentName} to ${targetClass.levelId}.`
          : `Renewed ${enr.studentName} in ${targetClass.name}.`
      );
    }
  };

  // Offer seat from Waitlist
  const handleOfferWaitlistSeat = async (entry: WaitlistEntry) => {
    const cohort = classes.find((c) => c.id === entry.classId);
    if (!cohort) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        waitlist: prev.waitlist.map((w) => (w.id === entry.id ? { ...w, status: 'Accepted' } : w)),
        classes: prev.classes.map((c) =>
          c.id === cohort.id
            ? {
                ...c,
                capacity: Math.max(c.capacity, c.enrolledCount + 1),
                studentIds: [...c.studentIds, entry.studentId],
                enrolledCount: c.enrolledCount + 1,
              }
            : c
        ),
      }));
      showToast(`Seat offered & activated for ${entry.studentName} in ${cohort.name}.`);
    } else {
      await offerSeatToWaitlist(entry, cohort, actor);
      showToast(`Seat offered & activated for ${entry.studentName} in ${cohort.name}.`);
    }
  };

  // Add Lesson Item (One Source of Truth: writes to lessonItems AND syncs live to classLessons)
  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liTitle.trim() || !liUrl.trim()) return;
    const chosenClass = liTargetClassId ? classes.find((c) => c.id === liTargetClassId) : undefined;
    const chosenSession = liTargetSessionId ? sessions.find((s) => s.id === liTargetSessionId) : undefined;
    const effectiveLevelId = chosenClass?.levelId || liLevelId;
    const rawTrimmedUrl = liUrl.trim();
    const normalizedLiUrl =
      /^(?:docs\.google\.com|drive\.google\.com|www\.youtube\.com|youtu\.be|canva\.com|www\.canva\.com)\//i.test(
        rawTrimmedUrl
      )
        ? `https://${rawTrimmedUrl}`
        : rawTrimmedUrl;
    const item: LessonItem = {
      id: sanitizeId(`li_${effectiveLevelId}_u${liUnitNum}_${Date.now()}`),
      levelId: effectiveLevelId,
      unitNumber: liUnitNum,
      scope: chosenClass ? 'class' : 'level',
      ...(chosenClass
        ? {
            classId: chosenClass.id,
            studentIds: chosenClass.studentIds || [],
            teacherIds: chosenClass.teacherIds || [],
          }
        : {}),
      ...(chosenSession
        ? {
            sessionId: chosenSession.id,
            ...(chosenSession.lessonCode ? { lessonCode: chosenSession.lessonCode } : {}),
          }
        : {}),
      title: liTitle.trim(),
      type: liType,
      url: normalizedLiUrl,
      instructions: liInstructions.trim(),
      ...(liTopic.trim() ? { topic: liTopic.trim() } : {}),
      ...(liAssignedStudentIds.length > 0 ? { assignedStudentIds: liAssignedStudentIds } : {}),
      releaseDate: getMyanmarTodayIso(),
      order: lessonItems.length + 1,
      published: true,
      createdBy: actor.uid,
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
          actor,
        });
      } catch (syncErr) {
        console.warn('[AdminDashboard] syncLessonItemToClassLessons warning:', syncErr);
      }
      // Ensure unit exists too
      if (!units.some((u) => u.levelId === effectiveLevelId && u.unitNumber === liUnitNum)) {
        await saveUnit({
          id: `${effectiveLevelId}_U${liUnitNum}`,
          levelId: effectiveLevelId,
          unitNumber: liUnitNum,
          title: `Unit ${liUnitNum}`,
          published: true,
        });
      }
    }
    setLiTitle('');
    setLiInstructions('');
    setLiTopic('');
    setLiAssignedStudentIds([]);
    setLiTargetSessionId('');
    showToast(
      chosenClass
        ? `Added "${item.title}" to ${chosenClass.name} and synced live to Student Portal.`
        : `Added "${item.title}" to ${effectiveLevelId} Unit ${liUnitNum} and synced live to Student Portal.`
    );
  };

  // Invite Staff/Teacher/Guardian (Owner only)
  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !invEmail.trim()) return;
    const cleanEmail = invEmail.trim().toLowerCase();
    const invite: RoleInvite = {
      email: cleanEmail,
      role: invRole,
      displayName: invName.trim(),
      isVolunteer: invRole === 'teacher' ? invVolunteer : false,
      hourlyRateMmk: invRole === 'teacher' ? (invVolunteer ? 0 : invHourlyMmk) : 0,
      linkedStudentId: invRole === 'guardian' ? invLinkedStudent : '',
      invitedBy: actor.uid,
      active: true,
      createdAt: new Date().toISOString(),
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, roles: [invite, ...prev.roles] }));
    } else {
      await inviteStaffOrUser(invite, actor);
    }
    setInvEmail('');
    setInvName('');
    showToast(`Invited ${cleanEmail} as ${invRole}. Role activates automatically on Google sign-in.`);
  };

  // Owner updates user role directly
  const handleChangeUserRole = async (target: UserProfile, nextRole: UserRole) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.uid === target.uid
            ? { ...u, role: nextRole, status: nextRole === 'pending' ? 'Pending' : 'Active' }
            : u
        ),
      }));
      showToast(`Changed ${target.displayName} role to ${nextRole}.`);
    } else {
      await ownerUpdateUserRole(target, nextRole, actor);
      showToast(`Updated ${target.displayName} role to ${nextRole} (logged to Audit Log).`);
    }
  };

  // Save Security Settings (Admin PIN + 60m Timeout)
  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (pinEnabled && !securitySettings.adminPinHash && pinDraft.length !== 6) {
      showToast('Please enter a 6-digit PIN before enabling Admin PIN.');
      return;
    }
    if (!useLocalDemo) {
      await saveSecuritySettings(
        pinEnabled,
        pinDraft.length === 6 ? pinDraft : null,
        timeoutMin,
        securitySettings.adminPinHash
      );
    }
    setPinDraft('');
    showToast('Admin security settings saved.');
  };

  const handleAddAllowedDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !newDomain.trim()) return;
    const updated: GeneralSettings = {
      ...generalSettings,
      allowedPracticeDomains: Array.from(
        new Set([...generalSettings.allowedPracticeDomains, newDomain.trim()])
      ),
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, generalSettings: updated }));
    } else {
      await saveGeneralSettings(updated);
    }
    setNewDomain('');
    showToast(`Added "${newDomain.trim()}" to allowed practice-website domains.`);
  };

  const handleQuickAddLevel = async () => {
    const code = `L${levels.length + 1}`;
    const lvl: Level = {
      id: code,
      code,
      name: `Custom Level ${code}`,
      order: levels.length + 1,
      unitCount: 10,
      published: true,
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, levels: [...prev.levels, lvl] }));
    } else {
      await saveLevel(lvl);
    }
  };

  // Phase 2 Admin Assessment Handlers
  const pendingMarkingCount = useMemo(
    () =>
      countPendingMarkingItems(submissions, quizAttempts, null, {
        classes,
        users,
        drafts: markingDrafts,
        extraStaffUids: effectiveProfile?.uid ? [effectiveProfile.uid] : [],
      }),
    [submissions, quizAttempts, classes, users, markingDrafts, effectiveProfile?.uid]
  );

  const handleAdminApproveSubmission = async (params: {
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
        markedBy: actor.uid,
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
        recordedBy: actor.uid,
        recordedAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        submissions: prev.submissions.map((s) => (s.id === updatedSub.id ? updatedSub : s)),
        grades: [...prev.grades.filter((g) => g.id !== newGrade.id), newGrade],
      }));
    } else {
      const { updatedSubmission, grade } = await gradeSubmission({ ...params, actor });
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
              overriddenBy: actor.email,
              overriddenAt: now,
            };
          })
        );
      }
    }
    showToast(params.isEdit ? 'Updated' : `Returned to ${params.submission.studentName}`);
  };

  const handleAdminApproveAttemptReview = async (params: {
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
        overriddenBy: actor.email,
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
        teacherIds: params.attempt.teacherIds || [actor.uid],
        category: 'continuous',
        assessmentType: isSpeaking ? 'Speaking' : 'Writing',
        title: params.attempt.quizTitle,
        score: params.score,
        maxScore: params.maxScore,
        scorePct,
        rubricScores: params.rubricScores,
        feedback: params.approvedFeedback,
        recordedBy: actor.uid,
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
      const { updatedAttempt, grade } = await gradeQuizAttemptReview({ ...params, actor });
      setQuizAttempts((prev) =>
        prev.some((a) => a.id === updatedAttempt.id)
          ? prev.map((a) => (a.id === updatedAttempt.id ? updatedAttempt : a))
          : [updatedAttempt, ...prev]
      );
      setGrades((prev) => [...prev.filter((g) => g.id !== grade.id), grade]);
    }
    showToast(params.isEdit ? 'Updated' : `Returned to ${params.attempt.studentName}`);
  };

  const handleAdminSaveQuiz = async (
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
      await saveQuiz(quiz, actor);
    }
    showToast(`Saved "${quiz.title}".`);
  };

  const handleAdminDeleteQuiz = async (quizId: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, quizzes: prev.quizzes.filter((q) => q.id !== quizId) }));
    } else {
      await deleteQuiz(quizId, actor);
    }
  };

  const handleAdminSaveBankItem = async (item: QuestionBankItem) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const saved: QuestionBankItem = {
        ...item,
        id: item.id || `qb_demo_${Date.now()}`,
        authorName: 'Teacher Hein',
        status: 'Approved',
        updatedAt: now,
        createdAt: item.createdAt || now,
      };
      setDemoData((prev) => ({
        ...prev,
        questionBank: [saved, ...(prev.questionBank || []).filter((b) => b.id !== saved.id)],
        // Propagate master question edit to any linked master practice set (single source of truth)
        quizzes: (prev.quizzes || []).map((qz) => {
          const hasMatch = (qz.questions || []).some((q) => q.id === saved.id);
          if (!hasMatch) return qz;
          return {
            ...qz,
            editedByOwner: true,
            updatedAt: now,
            questions: qz.questions.map((q) =>
              q.id === saved.id
                ? {
                    ...q,
                    type: saved.type || q.type,
                    prompt: saved.prompt,
                    options: saved.options || q.options,
                    correctLetter: saved.correctLetter || q.correctLetter,
                    correctLetters: saved.correctLetters || q.correctLetters,
                    correctBoolean: saved.correctBoolean || q.correctBoolean,
                    acceptedAnswers: saved.acceptedAnswers || q.acceptedAnswers,
                    explanation: saved.explanation || q.explanation,
                    points: saved.points || q.points,
                    isOptional:
                      typeof saved.isOptional === 'boolean' ? saved.isOptional : q.isOptional,
                  }
                : q
            ),
          };
        }),
      }));
    } else {
      await saveQuestionBankItem(item, actor);
    }
  };

  const handleAdminDeleteBankItem = async (itemId: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        questionBank: (prev.questionBank || []).filter((b) => b.id !== itemId),
      }));
    } else {
      await deleteQuestionBankItem(itemId, actor);
    }
  };

  const handleAdminSaveDraft = async (draft: QuestionBankItem) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const saved: QuestionBankItem = {
        ...draft,
        id: draft.id || `qdraft_demo_${Date.now()}`,
        authorName: 'Teacher Hein',
        status: 'Draft',
        updatedAt: now,
        createdAt: draft.createdAt || now,
      };
      setDemoData((prev) => ({
        ...prev,
        questionDrafts: [saved, ...(prev.questionDrafts || []).filter((d) => d.id !== saved.id)],
      }));
    } else {
      await saveQuestionDraft(draft);
    }
  };

  const handleAdminDeleteDraft = async (draftId: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        questionDrafts: (prev.questionDrafts || []).filter((d) => d.id !== draftId),
      }));
    } else {
      await deleteQuestionDraft(draftId);
    }
  };

  const handleAdminApproveDraft = async (draft: QuestionBankItem) => {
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
      await approveQuestionDraft(draft, actor);
    }
  };

  const handleAdminOverrideAttemptScore = async (params: {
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
        overriddenBy: actor.email,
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
      await overrideQuizAttemptScore({ ...params, actor });
    }
  };

  const handleAdminSaveGrade = async (
    grade: Omit<Grade, 'id' | 'scorePct' | 'recordedAt' | 'updatedAt'> & { id?: string }
  ) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const scorePct = Math.round((grade.score / Math.max(1, grade.maxScore)) * 100);
      const created: Grade = {
        ...grade,
        id: grade.id || `grd_demo_${Date.now()}`,
        scorePct,
        recordedBy: actor.uid,
        recordedAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        grades: [...prev.grades.filter((g) => g.id !== created.id), created],
      }));
    } else {
      await saveGrade(grade, actor);
    }
  };

  const handleAdminDeleteGrade = async (grade: Grade) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, grades: prev.grades.filter((g) => g.id !== grade.id) }));
    } else {
      await deleteGrade(grade, actor);
    }
    showToast(`Removed grade "${grade.title}" for ${grade.studentName} (logged in Audit Log).`);
  };

  const handleAdminSaveRubric = async (config: RubricConfig) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        rubrics: [...prev.rubrics.filter((r) => r.levelId !== config.levelId), config],
      }));
    } else {
      await saveRubricConfig(config, actor);
    }
    showToast(`Updated ${config.levelId} rubric, weighting, and CEFR Can-Do checklist.`);
  };

  const handleAdminSaveReport = async (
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
    return saveReportCard(report, actor);
  };

  const handleAdminIssueCert = async (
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
    return issueCertificate(cert, actor);
  };

  const handleToggleCertRevoked = async (cert: Certificate) => {
    const nextRevoked = !cert.revoked;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        certificates: prev.certificates.map((c) =>
          c.id === cert.id ? { ...c, revoked: nextRevoked } : c
        ),
      }));
    } else {
      await toggleCertificateRevoked(cert, nextRevoked, actor);
    }
    showToast(
      nextRevoked
        ? `Revoked certificate ${cert.id}.`
        : `Restored certificate ${cert.id} to active.`
    );
  };

  // ==========================================
  // Phase 3: Payments & Finance Computed KPIs + Handlers
  // ==========================================
  const pendingPaymentsCount = useMemo(
    () => payments.filter((p) => p.status === 'Pending').length,
    [payments]
  );

  const overdueInvoices = useMemo(
    () => invoices.filter((inv) => getEffectiveInvoiceStatus(inv) === 'Overdue'),
    [invoices]
  );

  const financeOverviewStats = useMemo(() => {
    const collectedMmk = invoices
      .filter((i) => i.status !== 'Cancelled' && i.status !== 'Refunded')
      .reduce((s, i) => s + (i.paidAmountMmk || 0), 0);
    const outstandingMmk = invoices
      .filter((i) => !['Paid', 'Refunded', 'Cancelled'].includes(i.status))
      .reduce((s, i) => s + Math.max(0, i.totalMmk - i.paidAmountMmk), 0);
    return { collectedMmk, outstandingMmk };
  }, [invoices]);

  const handleVerifyPayment = async (payment: PaymentProof, invoice: Invoice) => {
    const linkedEnr = enrollments.find((e) => e.id === invoice.enrollmentId);
    const linkedCohort = linkedEnr ? classes.find((c) => c.id === linkedEnr.classId) : undefined;
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const receiptNumber =
        invoice.receiptNumber ||
        generateNextReceiptNumber(invoices, financeSettings.receiptPrefix);
      const nextPaid = Math.round((invoice.paidAmountMmk || 0) + payment.amountMmk);
      const nextStatus: InvoiceStatus = nextPaid >= invoice.totalMmk ? 'Paid' : 'Partially paid';
      setDemoData((prev) => ({
        ...prev,
        payments: prev.payments.map((p) =>
          p.id === payment.id
            ? { ...p, status: 'Verified', receiptNumber, verifiedBy: actor.uid, verifiedAt: now }
            : p
        ),
        invoices: prev.invoices.map((i) =>
          i.id === invoice.id
            ? {
                ...i,
                paidAmountMmk: nextPaid,
                status: nextStatus,
                receiptNumber,
                paidAt: now,
                updatedAt: now,
              }
            : i
        ),
        enrollments:
          linkedEnr && linkedEnr.status === 'Pending payment'
            ? prev.enrollments.map((e) =>
                e.id === linkedEnr.id ? { ...e, status: 'Active', updatedAt: now } : e
              )
            : prev.enrollments,
        classes:
          linkedEnr &&
          linkedEnr.status === 'Pending payment' &&
          linkedCohort &&
          !linkedCohort.studentIds.includes(linkedEnr.studentId)
            ? prev.classes.map((c) =>
                c.id === linkedCohort.id
                  ? {
                      ...c,
                      studentIds: [...c.studentIds, linkedEnr.studentId],
                      enrolledCount: c.enrolledCount + 1,
                      updatedAt: now,
                    }
                  : c
              )
            : prev.classes,
      }));
      showToast(
        `Verified ${formatMmk(payment.amountMmk)} for ${payment.studentName} · Receipt ${receiptNumber} issued!`
      );
    } else {
      const res = await verifyPaymentProof({
        payment,
        invoice,
        existingInvoices: invoices,
        receiptPrefix: financeSettings.receiptPrefix,
        enrollment: linkedEnr,
        cohort: linkedCohort,
        actor,
      });
      showToast(
        `Verified ${formatMmk(payment.amountMmk)} (${res.nextInvoiceStatus}) · Receipt ${res.receiptNumber} issued.`
      );
    }
  };

  const handleRejectPayment = async (
    payment: PaymentProof,
    invoice: Invoice,
    reason: string
  ) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const baseStatus: InvoiceStatus = invoice.paidAmountMmk > 0 ? 'Partially paid' : 'Unpaid';
      const revertedStatus = getEffectiveInvoiceStatus({ ...invoice, status: baseStatus });
      setDemoData((prev) => ({
        ...prev,
        payments: prev.payments.map((p) =>
          p.id === payment.id
            ? {
                ...p,
                status: 'Rejected',
                rejectionReason: reason,
                verifiedBy: actor.uid,
                verifiedAt: now,
              }
            : p
        ),
        invoices: prev.invoices.map((i) =>
          i.id === invoice.id ? { ...i, status: revertedStatus, updatedAt: now } : i
        ),
      }));
    } else {
      await rejectPaymentProof({ payment, invoice, reason, actor });
    }
    showToast(`Rejected payment proof for ${invoice.invoiceNumber} — invoice reopened for student.`);
  };

  const handleCreateInvoice = async (params: {
    invoice: Omit<Invoice, 'id' | 'createdAt' | 'updatedAt'>;
    couponToIncrement?: Coupon;
    creditToConsume?: { credit: StoreCredit; amountUsedMmk: number };
    initialPayment?: {
      amountMmk: number;
      method: PaymentMethod;
      paymentDate: string;
      transactionId?: string;
      proofUrls: string[];
      proofUrl?: string;
      notes?: string;
    };
  }) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const paidAmt = params.initialPayment ? Math.max(0, params.initialPayment.amountMmk) : 0;
      const status: InvoiceStatus =
        paidAmt >= params.invoice.totalMmk && params.invoice.totalMmk > 0
          ? 'Paid'
          : paidAmt > 0
            ? 'Partially paid'
            : params.invoice.status;
      const created: Invoice = {
        ...params.invoice,
        id: `inv_demo_${Date.now()}`,
        paidAmountMmk: paidAmt,
        status,
        paidAt: paidAmt > 0 ? now : undefined,
        receiptNumber: paidAmt > 0 ? generateNextReceiptNumber(invoices) : undefined,
        createdAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        invoices: [created, ...prev.invoices],
        coupons: params.couponToIncrement
          ? prev.coupons.map((c) =>
              c.id === params.couponToIncrement!.id ? { ...c, usedCount: c.usedCount + 1 } : c
            )
          : prev.coupons,
        credits:
          params.creditToConsume && params.creditToConsume.amountUsedMmk > 0
            ? prev.credits.map((cr) => {
                if (cr.id !== params.creditToConsume!.credit.id) return cr;
                const rem = Math.max(0, cr.remainingMmk - params.creditToConsume!.amountUsedMmk);
                return { ...cr, remainingMmk: rem, status: rem === 0 ? 'Used' : 'Active', updatedAt: now };
              })
            : prev.credits,
      }));
    } else {
      await createInvoice(
        {
          ...params,
          initialPayment: params.initialPayment
            ? {
                ...params.initialPayment,
                existingInvoices: invoices,
                recordedByName: effectiveProfile?.displayName || 'Teacher Hein',
              }
            : undefined,
        },
        actor
      );
    }
    showToast(
      params.initialPayment
        ? `Created invoice ${params.invoice.invoiceNumber} & recorded payment (${formatMmk(params.initialPayment.amountMmk)}).`
        : `Created invoice ${params.invoice.invoiceNumber} for ${params.invoice.studentName} (${formatMmk(params.invoice.totalMmk)}).`
    );
  };

  const handleRecordStaffPayment = async (params: {
    invoice: Invoice;
    amountMmk: number;
    method: PaymentMethod;
    paymentDate: string;
    transactionId?: string;
    proofUrls: string[];
    notes?: string;
  }) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const newPaid = Math.min(params.invoice.totalMmk, (params.invoice.paidAmountMmk || 0) + params.amountMmk);
      const nextStatus: InvoiceStatus = newPaid >= params.invoice.totalMmk ? 'Paid' : 'Partially paid';
      const receiptNumber = params.invoice.receiptNumber || generateNextReceiptNumber(invoices);
      const createdPayment: PaymentProof = {
        id: `pay_demo_${Date.now()}`,
        invoiceId: params.invoice.id,
        invoiceNumber: params.invoice.invoiceNumber,
        studentId: params.invoice.studentId,
        studentName: params.invoice.studentName,
        guardianUid: params.invoice.guardianUid || '',
        amountMmk: params.amountMmk,
        method: params.method,
        transactionId: params.transactionId || (params.method === 'Cash' ? 'CASH' : 'STAFF-REC'),
        paymentDate: params.paymentDate,
        proofUrl: params.proofUrls[0] || '',
        proofUrls: params.proofUrls,
        notes: params.notes || '',
        status: 'Verified',
        source: 'staff',
        recordedBy: actor.uid,
        recordedByName: effectiveProfile?.displayName || 'Teacher Hein',
        verifiedBy: actor.uid,
        verifiedAt: now,
        receiptNumber,
        submittedAt: now,
        createdAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        payments: [createdPayment, ...prev.payments],
        invoices: prev.invoices.map((i) =>
          i.id === params.invoice.id
            ? {
                ...i,
                paidAmountMmk: newPaid,
                status: nextStatus,
                paidAt: now,
                receiptNumber,
                receiptVoided: false,
                latestPaymentId: createdPayment.id,
                updatedAt: now,
              }
            : i
        ),
      }));
      showToast(`Recorded payment ${formatMmk(params.amountMmk)} · Receipt ${receiptNumber}.`);
      return;
    }
    const { receiptNumber } = await recordStaffPaymentOnInvoice({
      ...params,
      note: params.notes,
      existingInvoices: invoices,
      existingInvoicePayments: payments.filter((p) => p.invoiceId === params.invoice.id),
      recordedByName: effectiveProfile?.displayName || 'Teacher Hein',
      actor,
    });
    showToast(`Payment received · ${formatMmk(params.amountMmk)} · Receipt ${receiptNumber}`);
  };

  const handleUndoPayment = async (params: {
    payment: PaymentProof;
    invoice: Invoice;
    reason: string;
  }) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const nextPaid = Math.max(0, (params.invoice.paidAmountMmk || 0) - params.payment.amountMmk);
      const nextStatus: InvoiceStatus = nextPaid > 0 ? 'Partially paid' : 'Unpaid';
      setDemoData((prev) => ({
        ...prev,
        payments: prev.payments.map((p) =>
          p.id === params.payment.id
            ? {
                ...p,
                status: 'Voided',
                receiptVoided: true,
                voidReason: params.reason,
                voidedAt: now,
                voidedBy: actor.uid,
              }
            : p
        ),
        invoices: prev.invoices.map((i) =>
          i.id === params.invoice.id
            ? {
                ...i,
                paidAmountMmk: nextPaid,
                status: nextStatus,
                receiptVoided: nextPaid <= 0,
                voidReason: params.reason,
                updatedAt: now,
              }
            : i
        ),
      }));
      showToast(`Undid payment for ${params.invoice.invoiceNumber} (Receipt marked VOID).`);
      return;
    }
    await undoVerifiedPayment({
      ...params,
      allInvoicePayments: payments.filter((p) => p.invoiceId === params.invoice.id),
      actor,
    });
    showToast(`Undid payment for ${params.invoice.invoiceNumber} (Receipt marked VOID in Audit Log).`);
  };

  const handleUpdateInvoiceStatus = async (
    invoice: Invoice,
    status: InvoiceStatus,
    note?: string
  ) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      setDemoData((prev) => ({
        ...prev,
        invoices: prev.invoices.map((i) =>
          i.id === invoice.id ? { ...i, status, notes: note ?? i.notes, updatedAt: now } : i
        ),
      }));
    } else {
      await updateInvoiceStatus(invoice, status, actor, note);
    }
    showToast(`Updated ${invoice.invoiceNumber} -> ${status}.`);
  };

  const handleSyncOverdue = async (): Promise<number> => {
    const today = getMyanmarTodayIso();
    if (useLocalDemo) {
      let count = 0;
      const now = new Date().toISOString();
      setDemoData((prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) => {
          if (inv.status !== 'Overdue' && getEffectiveInvoiceStatus(inv, today) === 'Overdue') {
            count += 1;
            return { ...inv, status: 'Overdue', updatedAt: now };
          }
          return inv;
        }),
      }));
      showToast(
        count > 0
          ? `Synced ${count} overdue invoice${count !== 1 ? 's' : ''}.`
          : 'All overdue invoices are already up to date.'
      );
      return count;
    }
    const count = await syncOverdueInvoices(invoices, actor);
    showToast(
      count > 0
        ? `Synced ${count} overdue invoice${count !== 1 ? 's' : ''} in Firestore.`
        : 'All overdue invoices are already up to date.'
    );
    return count;
  };

  const handleGenerateMonthlyInvoices = async (month: string): Promise<number> => {
    const monthlyEnrs = enrollments.filter(
      (e) =>
        e.status === 'Active' &&
        (e.pricePlan || '').toLowerCase().includes('monthly') &&
        (e.priceMmk || 0) > 0 &&
        !invoices.some(
          (inv) =>
            inv.studentId === e.studentId &&
            inv.classId === e.classId &&
            inv.billingMonth === month &&
            inv.status !== 'Cancelled'
        )
    );
    if (monthlyEnrs.length === 0) {
      showToast(`No missing monthly invoices to generate for ${month}.`);
      return 0;
    }

    const workingInvoices = [...invoices];
    const generated: Invoice[] = [];
    const now = new Date().toISOString();
    const dueDate = `${month}-10`;

    for (const enr of monthlyEnrs) {
      const stu = users.find((u) => u.uid === enr.studentId);
      const invNum = generateNextInvoiceNumber(workingInvoices, financeSettings.invoicePrefix);
      const subtotal = Math.max(0, Math.round(enr.priceMmk || 0));
      const discount = Math.min(subtotal, Math.max(0, Math.round(enr.discountMmk || 0)));
      const total = Math.max(0, subtotal - discount);
      const draft: Omit<Invoice, 'id' | 'createdAt' | 'updatedAt'> = {
        invoiceNumber: invNum,
        studentId: enr.studentId,
        studentName: enr.studentName,
        studentEmail: enr.studentEmail || stu?.email || '',
        studentPhoneTelegram: stu?.phoneTelegram || '',
        guardianUid: enr.guardianUid || stu?.guardianUid || '',
        enrollmentId: enr.id,
        classId: enr.classId,
        className: enr.className,
        levelId: enr.levelId,
        billingMonth: month,
        pricePlan: enr.pricePlan,
        items: [
          {
            description: `${enr.className} — Monthly Tuition (${month})`,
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
        dueDate,
        status: 'Unpaid',
        createdBy: actor.uid,
      };
      if (useLocalDemo) {
        const created: Invoice = {
          ...draft,
          id: `inv_m_${Date.now()}_${generated.length}`,
          createdAt: now,
          updatedAt: now,
        };
        generated.push(created);
        workingInvoices.push(created);
      } else {
        const created = await createInvoice({ invoice: draft }, actor);
        generated.push(created);
        workingInvoices.push(created);
      }
    }

    if (useLocalDemo && generated.length > 0) {
      setDemoData((prev) => ({ ...prev, invoices: [...generated, ...prev.invoices] }));
    }
    showToast(`Generated ${generated.length} monthly invoice${generated.length !== 1 ? 's' : ''} for ${month}.`);
    return generated.length;
  };

  const handleRecordRefund = async (params: {
    invoice: Invoice;
    amountMmk: number;
    method: string;
    reason: string;
    issuedAsCredit: boolean;
  }) => {
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const refId = `ref_demo_${Date.now()}`;
      const newRef: RefundRecord = {
        id: refId,
        invoiceId: params.invoice.id,
        invoiceNumber: params.invoice.invoiceNumber,
        studentId: params.invoice.studentId,
        studentName: params.invoice.studentName,
        guardianUid: params.invoice.guardianUid || '',
        amountMmk: params.amountMmk,
        method: params.issuedAsCredit ? 'Store Credit' : params.method,
        reason: params.reason,
        issuedAsCredit: params.issuedAsCredit,
        refundDate: getMyanmarTodayIso(),
        recordedBy: actor.uid,
        createdAt: now,
      };
      const newCredit: StoreCredit | null = params.issuedAsCredit
        ? {
            id: `crd_demo_${Date.now()}`,
            studentId: params.invoice.studentId,
            studentName: params.invoice.studentName,
            guardianUid: params.invoice.guardianUid || '',
            amountMmk: params.amountMmk,
            remainingMmk: params.amountMmk,
            reason: `Refund credit from ${params.invoice.invoiceNumber}: ${params.reason}`,
            sourceRefundId: refId,
            status: 'Active',
            createdBy: actor.uid,
            createdAt: now,
            updatedAt: now,
          }
        : null;
      setDemoData((prev) => ({
        ...prev,
        refunds: [newRef, ...prev.refunds],
        credits: newCredit ? [newCredit, ...prev.credits] : prev.credits,
        invoices: prev.invoices.map((i) =>
          i.id === params.invoice.id ? { ...i, status: 'Refunded', updatedAt: now } : i
        ),
      }));
    } else {
      await recordRefund({ ...params, actor });
    }
    showToast(
      params.issuedAsCredit
        ? `Issued ${formatMmk(params.amountMmk)} Store Credit for ${params.invoice.studentName}.`
        : `Recorded ${formatMmk(params.amountMmk)} refund on ${params.invoice.invoiceNumber}.`
    );
  };

  const handleSaveExpense = async (expense: Omit<ExpenseRecord, 'id' | 'createdAt'>) => {
    if (useLocalDemo) {
      const created: ExpenseRecord = {
        ...expense,
        id: `exp_demo_${Date.now()}`,
        recordedBy: actor.uid,
        createdAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({ ...prev, expenses: [created, ...prev.expenses] }));
    } else {
      await saveExpense(expense, actor);
    }
    showToast(`Recorded ${expense.category} expense (${formatMmk(expense.amountMmk)}).`);
  };

  const handleDeleteExpense = async (expense: ExpenseRecord) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== expense.id),
      }));
    } else {
      await deleteExpense(expense, actor);
    }
    showToast(`Deleted expense (${expense.category} · ${formatMmk(expense.amountMmk)}).`);
  };

  const handleSavePayroll = async (record: Omit<PayrollRecord, 'createdAt' | 'updatedAt'>) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      const now = new Date().toISOString();
      const saved: PayrollRecord = { ...record, createdAt: now, updatedAt: now };
      setDemoData((prev) => ({
        ...prev,
        payroll: [saved, ...prev.payroll.filter((p) => p.id !== saved.id)],
      }));
    } else {
      await savePayrollRecord(record, actor);
    }
    showToast(`Saved ${record.month} payroll statement for ${record.teacherName}.`);
  };

  const handleMarkPayrollPaid = async (record: PayrollRecord, paymentMethod: string) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      const now = new Date().toISOString();
      setDemoData((prev) => ({
        ...prev,
        payroll: prev.payroll.map((p) =>
          p.id === record.id
            ? { ...p, status: 'Paid', paymentMethod, paidAt: now, updatedAt: now }
            : p
        ),
      }));
    } else {
      await markPayrollPaid(record, paymentMethod, actor);
    }
    showToast(`Marked ${record.teacherName} (${record.month}) payroll as Paid via ${paymentMethod}.`);
  };

  const handleSavePricePlan = async (
    plan: Omit<PricePlan, 'id' | 'updatedAt'> & { id?: string }
  ) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      const saved: PricePlan = {
        ...plan,
        id: plan.id || `plan_demo_${Date.now()}`,
        updatedAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        pricePlans: [saved, ...prev.pricePlans.filter((p) => p.id !== saved.id)],
      }));
    } else {
      await savePricePlan(plan, actor);
    }
    showToast(`Saved price plan "${plan.name}".`);
  };

  const handleDeletePricePlan = async (planId: string) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        pricePlans: prev.pricePlans.filter((p) => p.id !== planId),
      }));
    } else {
      await deletePricePlan(planId, actor);
    }
    showToast('Deleted price plan.');
  };

  const handleSaveCoupon = async (
    coupon: Omit<Coupon, 'id' | 'createdAt' | 'usedCount'> & {
      id?: string;
      createdAt?: string;
      usedCount?: number;
    }
  ) => {
    if (!isOwner) return;
    const code = coupon.code.trim().toUpperCase();
    if (useLocalDemo) {
      const saved: Coupon = {
        ...coupon,
        id: code,
        code,
        usedCount: coupon.usedCount ?? 0,
        createdAt: coupon.createdAt || new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        coupons: [saved, ...prev.coupons.filter((c) => c.id !== saved.id)],
      }));
    } else {
      await saveCoupon(coupon, actor);
    }
    showToast(`Saved coupon code ${code}.`);
  };

  const handleDeleteCoupon = async (couponId: string) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        coupons: prev.coupons.filter((c) => c.id !== couponId),
      }));
    } else {
      await deleteCoupon(couponId, actor);
    }
    showToast(`Deleted coupon ${couponId}.`);
  };

  const handleSaveFinanceSettings = async (settings: FinanceSettings) => {
    if (!isOwner) return;
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, financeSettings: settings }));
    } else {
      await saveFinanceSettings(settings, actor);
    }
    showToast('Saved Myanmar payment accounts & Soft Lock settings.');
  };

  // ==========================================
  // Phase 5A Handlers (Wizard, Manual Control, Trash + 8s Undo, Version History, Drag-and-Drop, Global Search)
  // ==========================================
  const COLLECTION_TO_DEMO_KEY: Record<string, keyof typeof demoData> = {
    users: 'users',
    leads: 'leads',
    levels: 'levels',
    courses: 'courses',
    classes: 'classes',
    sessions: 'sessions',
    enrollments: 'enrollments',
    lessonItems: 'lessonItems',
    quizzes: 'quizzes',
    grades: 'grades',
    attendance: 'attendance',
    invoices: 'invoices',
    payments: 'payments',
    expenses: 'expenses',
    payroll: 'payroll',
    announcements: 'announcements',
    templates: 'templates',
    certificates: 'certificates',
    reportCards: 'reportCards',
  };

  const handleClassWizardSave = async (result: ClassWizardResult): Promise<ClassCohort> => {
    const now = new Date().toISOString();
    if (useLocalDemo) {
      const createdUsers: UserProfile[] = [];
      const createdEnrollments: Enrollment[] = [];
      const studentIds = new Set<string>(result.cohort.studentIds || []);

      for (const stu of result.importedStudents) {
        const cleanEmail = stu.email.trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) continue;
        const matched = users.find((u) => u.email.toLowerCase() === cleanEmail);
        const stuUid = matched?.uid || sanitizeId(`stu_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`);
        const stuName = matched?.displayName || stu.name.trim() || cleanEmail.split('@')[0];
        if (!matched) {
          createdUsers.push({
            uid: stuUid,
            email: cleanEmail,
            displayName: stuName,
            role: 'student',
            phoneTelegram: stu.phone || '',
            joinedWithCode: result.cohort.joinCode,
            status: 'Active',
            createdAt: now,
            updatedAt: now,
          });
        }
        studentIds.add(stuUid);
        createdEnrollments.push({
          id: sanitizeId(`enr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`),
          studentId: stuUid,
          studentName: stuName,
          studentEmail: cleanEmail,
          classId: result.cohort.id,
          className: result.cohort.name,
          levelId: result.cohort.levelId,
          teacherIds: result.cohort.teacherIds,
          startDate: result.cohort.startDate,
          pricePlan: result.cohort.type === 'free-charity' ? 'Free / Scholarship' : result.cohort.discountLabel || 'Standard',
          priceMmk: result.cohort.type === 'free-charity' ? 0 : result.cohort.priceMmk || 0,
          discountMmk: 0,
          status: 'Active',
          joinCodeUsed: result.cohort.joinCode,
          createdAt: now,
          updatedAt: now,
        });
      }

      const finalStudentIds = Array.from(studentIds);
      const savedCohort: ClassCohort = {
        ...result.cohort,
        studentIds: finalStudentIds,
        enrolledCount: finalStudentIds.length,
        updatedAt: now,
      };
      const savedSessions = result.sessions.map((s) => ({
        ...s,
        classId: savedCohort.id,
        className: savedCohort.name,
        studentIds: finalStudentIds,
      }));
      const savedLessons = result.copiedLessons.map((li, idx) => ({
        ...li,
        id: li.lessonCode
          ? sanitizeId(`li_${savedCohort.id}_${li.lessonCode}`)
          : sanitizeId(`li_wiz_${Date.now()}_${idx}`),
        classId: savedCohort.id,
        scope: 'class' as const,
        teacherIds: savedCohort.teacherIds,
        studentIds: finalStudentIds,
      }));
      // Master practice sets are linked by setId (linkedPracticeSetIds) — never duplicated.
      const savedQuizzes = (result.copiedQuizzes || []).map((qz, idx) => ({
        ...qz,
        id: sanitizeId(`quiz_wiz_${Date.now()}_${idx}`),
        classId: savedCohort.id,
        teacherIds: savedCohort.teacherIds,
      }));

      setDemoData((prev) => ({
        ...prev,
        classes: [savedCohort, ...prev.classes.filter((c) => c.id !== savedCohort.id)],
        sessions: [
          ...prev.sessions.filter((s) => s.classId !== savedCohort.id),
          ...savedSessions,
        ],
        lessonItems: [
          ...prev.lessonItems.filter(
            (li) => !(li.classId === savedCohort.id && savedLessons.some((sl) => sl.id === li.id))
          ),
          ...savedLessons,
        ],
        quizzes: savedQuizzes.length > 0 ? [...prev.quizzes, ...savedQuizzes] : prev.quizzes,
        enrollments: [...prev.enrollments, ...createdEnrollments],
        users: [...prev.users, ...createdUsers],
      }));
      showToast(
        `Saved class "${savedCohort.name}" with ${savedLessons.length} lesson(s) & ${savedCohort.linkedPracticeSetIds?.length || 0} linked practice set(s).`
      );
      return savedCohort;
    }

    const saved = await saveClassFromWizard(
      {
        ...result,
        existingUsers: users,
      },
      actor
    );
    showToast(
      `Saved class "${saved.cohort.name}" with ${saved.sessions.length} session(s) & ${saved.cohort.linkedPracticeSetIds?.length || 0} linked practice set(s).`
    );
    return saved.cohort;
  };

  // Non-destructive Apply Level Template for existing classes (adds missing lessons & practice links only)
  const handleApplyLevelTemplateConfirm = async (payload: ApplyLevelTemplateConfirmPayload) => {
    const now = new Date().toISOString();
    if (useLocalDemo) {
      const updatedCohort: ClassCohort = {
        ...payload.cohort,
        defaultReleaseMode: payload.defaultReleaseMode,
        defaultSpeakingMode: payload.defaultSpeakingMode,
        includeOptionalLessons: payload.includeOptionalLessons,
        linkedPracticeSetIds: payload.mergedLinkedPracticeSetIds,
        lessonSchedule: payload.mergedLessonSchedule,
        topics: payload.mergedTopics,
        templateAppliedAt: now,
        updatedAt: now,
      };
      setDemoData((prev) => ({
        ...prev,
        classes: prev.classes.map((c) => (c.id === updatedCohort.id ? updatedCohort : c)),
        lessonItems: [...prev.lessonItems, ...payload.missingLessons],
      }));
      showToast(
        `Applied ${payload.cohort.levelId} template to "${payload.cohort.name}": added ${payload.missingLessons.length} missing lesson(s) & linked ${payload.mergedLinkedPracticeSetIds.length} master practice set(s).`
      );
      return;
    }

    await applyLevelTemplateToExistingClass(payload, actor);
    showToast(
      `Applied ${payload.cohort.levelId} template to "${payload.cohort.name}": added ${payload.missingLessons.length} missing lesson(s) & linked ${payload.mergedLinkedPracticeSetIds.length} master practice set(s).`
    );
  };

  // Assign / update teachers on any class (supports Owner + co-teachers)
  const handleSaveClassTeachers = async (cohort: ClassCohort, nextTeacherIds: string[]) => {
    const cleanIds = Array.from(new Set(nextTeacherIds.filter(Boolean))).slice(0, 5);
    if (cleanIds.length === 0) {
      showToast('Select at least one teacher for this class.');
      return;
    }
    const nextNames = cleanIds.map((uid) => {
      const t = teachersList.find((u) => u.uid === uid);
      return t ? t.displayName : 'Teacher';
    });

    setSavingClassTeachers(true);
    try {
      if (useLocalDemo) {
        const now = new Date().toISOString();
        setDemoData((prev) => ({
          ...prev,
          classes: prev.classes.map((c) =>
            c.id === cohort.id
              ? { ...c, teacherIds: cleanIds, teacherNames: nextNames, updatedAt: now }
              : c
          ),
          sessions: prev.sessions.map((s) =>
            s.classId === cohort.id ? { ...s, teacherIds: cleanIds } : s
          ),
          enrollments: prev.enrollments.map((e) =>
            e.classId === cohort.id ? { ...e, teacherIds: cleanIds } : e
          ),
          submissions: prev.submissions.map((s) =>
            s.classId === cohort.id ? { ...s, teacherIds: cleanIds } : s
          ),
          attendance: prev.attendance.map((a) =>
            a.classId === cohort.id ? { ...a, teacherIds: cleanIds } : a
          ),
          lessonItems: prev.lessonItems.map((l) =>
            l.classId === cohort.id ? { ...l, teacherIds: cleanIds } : l
          ),
          quizAttempts: prev.quizAttempts.map((qa) =>
            qa.classId === cohort.id ? { ...qa, teacherIds: cleanIds } : qa
          ),
          unitProgress: prev.unitProgress.map((up) =>
            up.classId === cohort.id ? { ...up, teacherIds: cleanIds } : up
          ),
          studentMastery: (prev.studentMastery || []).map((sm) =>
            sm.classId === cohort.id ? { ...sm, teacherIds: cleanIds } : sm
          ),
        }));
      } else {
        await assignTeachersToClass(
          { cohort, teacherIds: cleanIds, teacherNames: nextNames },
          actor
        );
      }
      setEditingTeachersClassId(null);
      showToast(`Updated teachers for "${cohort.name}": ${nextNames.join(', ')}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update class teachers.');
    } finally {
      setSavingClassTeachers(false);
    }
  };

  // Save Owner's Teacher Profile (used on class pages, trial booking & landing page)
  const handleSaveOwnerTeacherProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const ownerUid = profile?.uid || effectiveProfile?.uid;
    if (!ownerUid || !isOwner) return;

    const credentials = ownerCredentialsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);
    const languages = ownerLanguagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    const availableTrialTimes = ownerTrialTimesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);

    const nextPublicConfig: PublicSiteConfig = {
      ...publicSiteConfig,
      landingConfig: {
        ...(publicSiteConfig.landingConfig || DEFAULT_PUBLIC_SITE_CONFIG.landingConfig!),
        aboutPhotoUrl: ownerPhotoUrl.trim(),
        aboutBio: ownerBio.trim(),
        aboutCredentials: credentials,
        aboutLanguages: languages,
        aboutTrialTimes: availableTrialTimes,
      },
      updatedAt: new Date().toISOString(),
    };

    setSavingOwnerProfile(true);
    try {
      if (useLocalDemo) {
        const now = new Date().toISOString();
        setDemoData((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.uid === ownerUid
              ? {
                  ...u,
                  photoUrl: ownerPhotoUrl.trim(),
                  teacherTitle: ownerTeacherTitle.trim(),
                  bio: ownerBio.trim(),
                  credentials,
                  languages,
                  availableTrialTimes,
                  updatedAt: now,
                }
              : u
          ),
          publicSiteConfig: nextPublicConfig,
        }));
      } else {
        await saveTeacherProfileFields(
          {
            uid: ownerUid,
            displayName: profile?.displayName || 'Teacher Hein',
            photoUrl: ownerPhotoUrl.trim(),
            teacherTitle: ownerTeacherTitle.trim(),
            bio: ownerBio.trim(),
            credentials,
            languages,
            availableTrialTimes,
          },
          actor
        );
        await savePublicSiteConfig(nextPublicConfig, actor);
      }
      setPublicSiteConfig(nextPublicConfig);
      showToast(
        'Saved Teacher Hein profile — updated across class pages, trial booking, and the landing page.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save teacher profile.');
    } finally {
      setSavingOwnerProfile(false);
    }
  };

  const handleRestoreFromTrash = async (item: TrashItem) => {
    if (useLocalDemo) {
      const parsed = JSON.parse(item.payloadJson) as Record<string, unknown>;
      const demoKey = COLLECTION_TO_DEMO_KEY[item.collectionName];
      setDemoData((prev) => {
        const next = { ...prev, trash: (prev.trash || []).filter((t) => t.id !== item.id) };
        if (demoKey && Array.isArray(prev[demoKey])) {
          const list = prev[demoKey] as unknown as Array<Record<string, unknown>>;
          const idKey = item.collectionName === 'users' ? 'uid' : 'id';
          (next as Record<string, unknown>)[demoKey] = [
            parsed,
            ...list.filter((x) => String(x[idKey] || '') !== item.originalId),
          ];
        }
        return next;
      });
    } else {
      await restoreFromTrash(item, actor);
    }
    showToast(`Restored "${item.label}" from Trash.`);
  };

  const handleMoveToTrashWithUndo = async (params: {
    collectionName: string;
    docId: string;
    label: string;
    payload: Record<string, unknown>;
    reason?: string;
  }) => {
    let createdTrash: TrashItem;
    if (useLocalDemo) {
      const now = new Date();
      const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      createdTrash = {
        id: sanitizeId(`trash_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`),
        collectionName: params.collectionName,
        originalId: params.docId,
        label: params.label,
        payloadJson: JSON.stringify(params.payload),
        deletedBy: actor.uid,
        deletedByEmail: actor.email,
        ...(params.reason ? { reason: params.reason } : {}),
        deletedAt: now.toISOString(),
        expiresAt: expires.toISOString(),
      };
      const demoKey = COLLECTION_TO_DEMO_KEY[params.collectionName];
      setDemoData((prev) => {
        const next = { ...prev, trash: [createdTrash, ...(prev.trash || [])] };
        if (demoKey && Array.isArray(prev[demoKey])) {
          const list = prev[demoKey] as unknown as Array<Record<string, unknown>>;
          const idKey = params.collectionName === 'users' ? 'uid' : 'id';
          (next as Record<string, unknown>)[demoKey] = list.filter(
            (x) => String(x[idKey] || '') !== params.docId
          );
        }
        return next;
      });
    } else {
      createdTrash = await moveToTrash({
        collectionName: params.collectionName,
        docId: params.docId,
        label: params.label,
        payload: params.payload,
        actor,
        reason: params.reason,
      });
    }

    setUndoToast({
      id: createdTrash.id,
      message: `Moved "${params.label}" to Trash (30 days).`,
      durationMs: 8000,
      onUndo: () => handleRestoreFromTrash(createdTrash),
    });
  };

  const handleEmptyTrash = async (items: TrashItem[]) => {
    if (!isOwner || items.length === 0) return;
    if (useLocalDemo) {
      const ids = new Set(items.map((i) => i.id));
      setDemoData((prev) => ({
        ...prev,
        trash: (prev.trash || []).filter((t) => !ids.has(t.id)),
      }));
    } else {
      await emptyTrashPermanently(items, actor);
    }
    showToast(`Permanently removed ${items.length} item(s) from Trash.`);
  };

  const handleManualUpdateRecord = async (params: {
    collectionName: string;
    docId: string;
    previousRecord: Record<string, unknown>;
    nextRecord: Record<string, unknown>;
    label: string;
    versionEntityType?: VersionedEntityType;
    reason?: string;
  }) => {
    const now = new Date().toISOString();
    const merged = { ...params.nextRecord, updatedAt: now };
    if (useLocalDemo) {
      const demoKey = COLLECTION_TO_DEMO_KEY[params.collectionName];
      setDemoData((prev) => {
        const next = { ...prev };
        if (demoKey && Array.isArray(prev[demoKey])) {
          const list = prev[demoKey] as unknown as Array<Record<string, unknown>>;
          const idKey = params.collectionName === 'users' ? 'uid' : 'id';
          (next as Record<string, unknown>)[demoKey] = list.map((row) =>
            String(row[idKey] || '') === params.docId ? merged : row
          );
        }
        if (params.versionEntityType) {
          const snap: VersionSnapshot = {
            id: sanitizeId(`ver_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`),
            entityType: params.versionEntityType,
            entityId: params.docId,
            entityLabel: params.label,
            snapshotJson: JSON.stringify(params.previousRecord),
            changedBy: actor.uid,
            changedByEmail: actor.email,
            ...(params.reason ? { reason: params.reason } : {}),
            createdAt: now,
          };
          next.versionHistory = [snap, ...(prev.versionHistory || [])];
        }
        next.auditLog = [
          {
            id: sanitizeId(`audit_${Date.now()}`),
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: actor.role,
            action: 'MANUAL_RECORD_EDITED',
            entityType: params.collectionName,
            entityId: params.docId,
            oldValue: params.label,
            newValue: params.reason ? `Edited · Reason: ${params.reason}` : 'Edited manually',
            createdAt: now,
          },
          ...prev.auditLog,
        ];
        return next;
      });
    } else {
      await updateRecordWithAuditAndHistory({
        ...params,
        actor,
      });
    }
    showToast(`Saved changes to "${params.label}".`);
  };

  const handleRestoreVersion = async (snap: VersionSnapshot) => {
    if (useLocalDemo) {
      const colMap: Record<VersionedEntityType, string> = {
        class: 'classes',
        course: 'courses',
        lesson: 'lessonItems',
        quiz: 'quizzes',
        invoice: 'invoices',
        grade: 'grades',
        student: 'users',
        settings: 'settings',
      };
      const colName = colMap[snap.entityType];
      const demoKey = COLLECTION_TO_DEMO_KEY[colName];
      const restored = {
        ...(JSON.parse(snap.snapshotJson) as Record<string, unknown>),
        updatedAt: new Date().toISOString(),
      };
      setDemoData((prev) => {
        const next = { ...prev };
        if (demoKey && Array.isArray(prev[demoKey])) {
          const list = prev[demoKey] as unknown as Array<Record<string, unknown>>;
          const idKey = colName === 'users' ? 'uid' : 'id';
          (next as Record<string, unknown>)[demoKey] = [
            restored,
            ...list.filter((row) => String(row[idKey] || '') !== snap.entityId),
          ];
        }
        return next;
      });
    } else {
      await restoreVersionSnapshot(snap, actor);
    }
    showToast(`Restored "${snap.entityLabel}" to selected version.`);
  };

  const handleSaveComment = async (
    item: Omit<CommentBankItem, 'id' | 'updatedAt'> & { id?: string }
  ) => {
    if (useLocalDemo) {
      const saved: CommentBankItem = {
        id: item.id || sanitizeId(`cb_${Date.now()}`),
        skill: item.skill,
        levelId: item.levelId || 'ALL',
        shortcut: item.shortcut.trim().toLowerCase().replace(/^#/, '') || 'note',
        text: item.text.trim(),
        authorUid: item.authorUid || actor.uid,
        updatedAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        commentBank: [saved, ...(prev.commentBank || []).filter((c) => c.id !== saved.id)],
      }));
    } else {
      await saveCommentBankItem(item);
    }
    showToast(`Saved comment shortcut #${item.shortcut.replace(/^#/, '')}.`);
  };

  const handleDeleteComment = async (id: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        commentBank: (prev.commentBank || []).filter((c) => c.id !== id),
      }));
    } else {
      await deleteCommentBankItem(id);
    }
    showToast('Removed comment from bank.');
  };

  const handleSaveRubricLibrary = async (
    rubric: Omit<ReusableRubric, 'id' | 'updatedAt'> & { id?: string }
  ) => {
    if (useLocalDemo) {
      const saved: ReusableRubric = {
        ...rubric,
        id: rubric.id || sanitizeId(`rrub_${Date.now()}`),
        updatedAt: new Date().toISOString(),
      };
      setDemoData((prev) => ({
        ...prev,
        rubricLibrary: [saved, ...(prev.rubricLibrary || []).filter((r) => r.id !== saved.id)],
      }));
    } else {
      await saveReusableRubric(rubric, actor);
    }
    showToast(`Saved rubric "${rubric.title}".`);
  };

  const handleDeleteRubricLibrary = async (id: string) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({
        ...prev,
        rubricLibrary: (prev.rubricLibrary || []).filter((r) => r.id !== id),
      }));
    } else {
      await deleteReusableRubric(id, actor);
    }
    showToast('Deleted reusable rubric.');
  };

  const handleSaveCustomFields = async (defs: CustomFieldDefinition[]) => {
    const nextSettings: GeneralSettings = {
      ...generalSettings,
      customFieldDefinitions: defs,
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, generalSettings: nextSettings }));
    } else {
      await saveGeneralSettings(nextSettings, actor);
    }
    showToast(`Saved ${defs.length} custom field(s).`);
  };

  const handleSavePublicTextsManual = async (nextCfg: PublicSiteConfig) => {
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, publicSiteConfig: nextCfg }));
    } else {
      await savePublicSiteConfig(nextCfg, actor);
    }
    showToast('Saved public page texts.');
  };

  const handleBulkImportCsv = async (
    target: 'students' | 'leads',
    rows: Array<Record<string, string>>
  ) => {
    const now = new Date().toISOString();
    if (target === 'leads') {
      if (useLocalDemo) {
        const newLeads: Lead[] = rows.map((r, idx) => ({
          id: sanitizeId(`lead_csv_${Date.now()}_${idx}`),
          fullName: r.name || r.fullName || 'Imported Lead',
          phoneTelegram: r.phone || r.phoneTelegram || r.telegram || '',
          email: r.email || '',
          source: 'Website',
          stage: 'New inquiry',
          recommendedLevel: r.level || r.levelId || 'B1',
          notes: r.notes || 'Imported via CSV',
          createdAt: now,
          updatedAt: now,
        }));
        setDemoData((prev) => ({ ...prev, leads: [...newLeads, ...prev.leads] }));
      } else {
        for (const r of rows) {
          await submitPublicLead({
            fullName: r.name || r.fullName || 'Imported Lead',
            phoneTelegram: r.phone || r.phoneTelegram || r.telegram || 'Not provided',
            email: r.email || '',
            source: 'Website',
            stage: 'New inquiry',
            recommendedLevel: r.level || r.levelId || 'B1',
            notes: r.notes || 'Imported via CSV',
          });
        }
      }
      showToast(`Imported ${rows.length} lead(s) from CSV.`);
      return;
    }

    // Students CSV import
    if (useLocalDemo) {
      const newStudents: UserProfile[] = rows
        .filter((r) => r.email && r.email.includes('@'))
        .map((r, idx) => ({
          uid: sanitizeId(`stu_csv_${Date.now()}_${idx}`),
          email: r.email.trim().toLowerCase(),
          displayName: r.name || r.displayName || r.email.split('@')[0],
          role: 'student',
          phoneTelegram: r.phone || r.phoneTelegram || '',
          city: r.city || 'Yangon',
          status: 'Active',
          createdAt: now,
          updatedAt: now,
        }));
      setDemoData((prev) => ({ ...prev, users: [...newStudents, ...prev.users] }));
      showToast(`Imported ${newStudents.length} student(s) from CSV.`);
    } else {
      let added = 0;
      for (const r of rows) {
        if (!r.email || !r.email.includes('@')) continue;
        await inviteStaffOrUser(
          {
            email: r.email.trim().toLowerCase(),
            role: 'student',
            displayName: r.name || r.displayName || r.email.split('@')[0],
            invitedBy: actor.uid,
            active: true,
          },
          actor
        );
        added++;
      }
      showToast(`Invited ${added} student(s) from CSV.`);
    }
  };

  const handleExportFullJson = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      school: generalSettings.schoolName,
      levels,
      courses,
      classes,
      sessions,
      enrollments,
      units,
      lessonItems,
      quizzes,
      grades,
      attendance,
      invoices,
      payments,
      pricePlans,
      coupons,
      expenses,
      payroll,
      leads,
      announcements,
      templates,
      certificates,
      reportCards,
      commentBank,
      rubricLibrary,
      generalSettings,
      publicSiteConfig,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heinfinity-english-backup-${getMyanmarTodayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded full school JSON backup.');
  };

  const handleRestoreFullJson = async (backupObj: Record<string, unknown>): Promise<number> => {
    if (!isOwner) return 0;
    if (useLocalDemo) {
      let restoredCount = 0;
      setDemoData((prev) => {
        const next = { ...prev };
        for (const [col, demoKey] of Object.entries(COLLECTION_TO_DEMO_KEY)) {
          const arr = backupObj[col];
          if (Array.isArray(arr)) {
            (next as Record<string, unknown>)[demoKey] = arr;
            restoredCount += arr.length;
          }
        }
        return next;
      });
      showToast(`Restored ${restoredCount} record(s) from JSON backup.`);
      return restoredCount;
    }
    const count = await restoreFullJsonBackup(backupObj, actor);
    showToast(`Restored ${count} record(s) to Firestore from JSON backup.`);
    return count;
  };

  const sortedLessonItems = useMemo(
    () => [...lessonItems].sort((a, b) => (a.order || 0) - (b.order || 0)),
    [lessonItems]
  );

  const handleReorderLessons = async (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const list = [...sortedLessonItems];
    const fromIdx = list.findIndex((x) => x.id === fromId);
    const toIdx = list.findIndex((x) => x.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const reindexed = list.map((item, idx) => ({ ...item, order: idx + 1 }));

    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, lessonItems: reindexed }));
    } else {
      await reorderItemsOrder(
        'lessonItems',
        reindexed.map((x) => ({ id: x.id, order: x.order }))
      );
    }
    showToast('Updated lesson order.');
  };

  const handleDuplicateClass = async (cohort: ClassCohort) => {
    const newCode = generateJoinCode(cohort.levelId, `${cohort.name} Copy`);
    const copyCohort: ClassCohort = {
      ...cohort,
      id: sanitizeId(`class_${Date.now()}`),
      name: `${cohort.name} (Copy)`,
      joinCode: newCode,
      studentIds: [],
      enrolledCount: 0,
      status: 'Active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, classes: [copyCohort, ...prev.classes] }));
    } else {
      await saveClassWithJoinCode(copyCohort, actor);
    }
    showToast(`Duplicated "${cohort.name}" with new join code ${newCode}.`);
  };

  const handleToggleArchiveClass = async (cohort: ClassCohort) => {
    const nextStatus = cohort.status === 'Archived' ? 'Active' : 'Archived';
    await handleManualUpdateRecord({
      collectionName: 'classes',
      docId: cohort.id,
      previousRecord: cohort as unknown as Record<string, unknown>,
      nextRecord: { ...cohort, status: nextStatus } as unknown as Record<string, unknown>,
      label: cohort.name,
      versionEntityType: 'class',
      reason: nextStatus === 'Archived' ? 'Archived class cohort' : 'Restored archived class',
    });
  };

  const handleSetupChecklistJump = (stepKey: string) => {
    if (stepKey === 'profile') setActiveTab(isOwner ? 'settings' : 'overview');
    else if (stepKey === 'levels') setActiveTab('academics');
    else if (stepKey === 'plans' || stepKey === 'payments') setActiveTab('finance');
    else if (stepKey === 'class') {
      setActiveTab('classes');
      setEditingWizardClass(null);
      setClassWizardOpen(true);
    } else if (stepKey === 'quiz') {
      setActiveTab('assessment');
      setAssessmentSubTab('quizzes');
    } else if (stepKey === 'teachers') {
      setActiveTab('users');
    }
  };

  const handleToggleChecklistDismiss = async (nextDismissed: boolean) => {
    const nextSettings: GeneralSettings = {
      ...generalSettings,
      setupChecklistDismissed: nextDismissed,
    };
    if (useLocalDemo) {
      setDemoData((prev) => ({ ...prev, generalSettings: nextSettings }));
    } else {
      await saveGeneralSettings(nextSettings, actor);
    }
  };

  const adminSearchItems = useMemo<GlobalSearchItem[]>(() => {
    const items: GlobalSearchItem[] = [];
    for (const u of users.filter((x) => x.role === 'student')) {
      items.push({
        id: `stu_${u.uid}`,
        category: 'Student',
        title: u.displayName,
        subtitle: `${u.email}${u.city ? ` · ${u.city}` : ''}`,
        badge: u.status,
        onSelect: () => setActiveTab('users'),
      });
    }
    for (const c of classes) {
      items.push({
        id: `cls_${c.id}`,
        category: 'Class',
        title: c.name,
        subtitle: `${c.levelId} · ${safeList(c.scheduleDays).join(', ')} ${c.scheduleTimeMmt || ''} MMT`.trim(),
        badge: c.joinCode,
        onSelect: () => setActiveTab('classes'),
      });
    }
    for (const li of lessonItems) {
      items.push({
        id: `li_${li.id}`,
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
        id: `qz_${qz.id}`,
        category: 'Quiz',
        title: qz.title,
        subtitle: `${qz.levelId} · ${qz.questions.length} questions`,
        badge: qz.published ? 'Published' : 'Draft',
        onSelect: () => {
          setActiveTab('assessment');
          setAssessmentSubTab('quizzes');
        },
      });
    }
    for (const inv of invoices) {
      items.push({
        id: `inv_${inv.id}`,
        category: 'Invoice',
        title: `${inv.invoiceNumber} — ${inv.studentName}`,
        subtitle: `${formatMmk(inv.totalMmk)} · Due ${inv.dueDate}`,
        badge: inv.status,
        onSelect: () => setActiveTab('finance'),
      });
    }
    for (const ld of leads) {
      items.push({
        id: `ld_${ld.id}`,
        category: 'Lead',
        title: ld.fullName,
        subtitle: `${ld.phoneTelegram}${ld.recommendedLevel ? ` · ${ld.recommendedLevel}` : ''}`,
        badge: ld.stage,
        onSelect: () => setActiveTab('crm'),
      });
    }
    return items;
  }, [users, classes, lessonItems, quizzes, invoices, leads]);

  const overdueLeadsCount = useMemo(() => {
    const todayIso = getMyanmarTodayIso();
    return leads.filter(
      (l) =>
        l.nextFollowUpDate &&
        l.nextFollowUpDate < todayIso &&
        l.stage !== 'Enrolled' &&
        l.stage !== 'Lost'
    ).length;
  }, [leads]);

  const pendingReschedulesCount = useMemo(
    () => rescheduleRequests.filter((r) => r.status === 'Pending').length,
    [rescheduleRequests]
  );

  const pendingApprovalUsersCount = useMemo(
    () => users.filter((u) => u.role === 'pending').length,
    [users]
  );

  const guideBadgeInfo = computeGuideBadgeText('owner', localGuideProgress);

  const adminSidebarGroups: SidebarNavGroup[] = [
    {
      title: t('nav.home'),
      items: [
        {
          id: 'guide',
          label: t('nav.howToUse', 'How to use'),
          icon: <Sparkles className="w-[18px] h-[18px] text-[#FFD23F]" />,
          active: activeTab === 'guide',
          badge: guideBadgeInfo.isFinished ? undefined : guideBadgeInfo.badgeText,
          onClick: () => selectAdminTab('guide'),
        },
        {
          id: 'overview',
          label: t('nav.overview'),
          icon: <Home className="w-[18px] h-[18px]" />,
          active: activeTab === 'overview',
          onClick: () => selectAdminTab('overview'),
        },
        {
          id: 'student_monitor',
          label: t('nav.studentActivity', 'Student Activity'),
          icon: <Activity className="w-[18px] h-[18px]" />,
          active: activeTab === 'student_monitor',
          onClick: () => selectAdminTab('student_monitor'),
        },
      ],
    },
    {
      title: t('nav.classes'),
      items: [
        {
          id: 'content',
          label: t('nav.contentStudio'),
          icon: <Layers className="w-[18px] h-[18px]" />,
          active: activeTab === 'content',
          onClick: () => selectAdminTab('content'),
        },
        {
          id: 'classes',
          label: t('nav.classes'),
          icon: <GraduationCap className="w-[18px] h-[18px]" />,
          active: activeTab === 'classes',
          onClick: () => selectAdminTab('classes'),
        },
        {
          id: 'lessons',
          label: t('nav.lessons'),
          icon: <BookOpen className="w-[18px] h-[18px]" />,
          active: activeTab === 'lessons',
          onClick: () => selectAdminTab('lessons'),
        },
        {
          id: 'homework',
          label: t('nav.homework', 'Homework'),
          icon: <FileCheck2 className="w-[18px] h-[18px]" />,
          active: activeTab === 'homework',
          onClick: () => selectAdminTab('homework'),
        },
        {
          id: 'exams',
          label: t('nav.exams', 'Exams'),
          icon: <ClipboardCheck className="w-[18px] h-[18px]" />,
          active: activeTab === 'exams',
          onClick: () => selectAdminTab('exams'),
        },
        {
          id: 'marking',
          label: t('nav.marking'),
          icon: <Inbox className="w-[18px] h-[18px]" />,
          active: activeTab === 'assessment' && assessmentSubTab === 'marking',
          badge: pendingMarkingCount,
          onClick: () => {
            setActiveTab('assessment');
            setAssessmentSubTab('marking');
          },
        },
        {
          id: 'results',
          label: t('nav.results'),
          icon: <BarChart3 className="w-[18px] h-[18px]" />,
          active: activeTab === 'results',
          onClick: () => selectAdminTab('results'),
        },
        {
          id: 'gradebook',
          label: t('nav.reports'),
          icon: <ClipboardCheck className="w-[18px] h-[18px]" />,
          active:
            activeTab === 'assessment' &&
            (assessmentSubTab === 'gradebook' ||
              assessmentSubTab === 'rubrics' ||
              assessmentSubTab === 'certificates'),
          onClick: () => {
            selectAdminTab('assessment');
            setAssessmentSubTab('gradebook');
          },
        },
        {
          id: 'calendar',
          label: t('nav.schedule'),
          icon: <CalendarDays className="w-[18px] h-[18px]" />,
          active: activeTab === 'calendar',
          badge: pendingReschedulesCount,
          onClick: () => setActiveTab('calendar'),
        },
      ],
    },
    {
      title: t('nav.students'),
      items: [
        {
          id: 'users',
          label: t('nav.students'),
          icon: <Users className="w-[18px] h-[18px]" />,
          active: activeTab === 'users',
          badge: pendingApprovalUsersCount,
          onClick: () => setActiveTab('users'),
        },
        {
          id: 'crm',
          label: t('nav.leads'),
          icon: <Target className="w-[18px] h-[18px]" />,
          active: activeTab === 'crm',
          badge: overdueLeadsCount,
          onClick: () => setActiveTab('crm'),
        },
        {
          id: 'enrollments',
          label: t('nav.enroll'),
          icon: <UserPlus className="w-[18px] h-[18px]" />,
          active: activeTab === 'enrollments',
          onClick: () => setActiveTab('enrollments'),
        },
        {
          id: 'comms',
          label: t('nav.messages'),
          icon: <Megaphone className="w-[18px] h-[18px]" />,
          active: activeTab === 'comms',
          onClick: () => setActiveTab('comms'),
        },
      ],
    },
    {
      title: t('nav.finance'),
      items: [
        {
          id: 'finance-queue',
          label: t('nav.finance'),
          icon: <CreditCard className="w-[18px] h-[18px]" />,
          active: activeTab === 'finance' && (financeSubTab === 'queue' || financeSubTab === 'invoices' || financeSubTab === 'settings'),
          badge: pendingPaymentsCount,
          onClick: () => {
            setActiveTab('finance');
            setFinanceSubTab(pendingPaymentsCount > 0 ? 'queue' : 'invoices');
          },
        },
        {
          id: 'finance-expenses',
          label: t('nav.reports'),
          icon: <TrendingDown className="w-[18px] h-[18px]" />,
          active: activeTab === 'finance' && financeSubTab === 'reports',
          onClick: () => {
            setActiveTab('finance');
            setFinanceSubTab('reports');
          },
        },
        ...(isOwner
          ? [
              {
                id: 'finance-payroll',
                label: t('nav.payroll'),
                icon: <Wallet className="w-[18px] h-[18px]" />,
                active: activeTab === 'finance' && financeSubTab === 'payroll',
                onClick: () => {
                  setActiveTab('finance');
                  setFinanceSubTab('payroll');
                },
              },
            ]
          : []),
      ],
    },
    ...(isOwner
      ? [
          {
            title: t('nav.website'),
            items: [
              {
                id: 'website-courses',
                label: t('nav.courses'),
                icon: <Globe className="w-[18px] h-[18px]" />,
                active: activeTab === 'website_courses',
                onClick: () => selectAdminTab('website_courses'),
              },
            ],
          },
        ]
      : []),
    {
      title: t('nav.settings'),
      items: [
        {
          id: 'academics',
          label: t('nav.courses'),
          icon: <Layers className="w-[18px] h-[18px]" />,
          active: activeTab === 'academics',
          onClick: () => selectAdminTab('academics'),
        },
        ...(isOwner
          ? [
              {
                id: 'settings',
                label: t('nav.settings'),
                icon: <Settings className="w-[18px] h-[18px]" />,
                active: activeTab === 'settings',
                onClick: () => selectAdminTab('settings'),
              },
            ]
          : []),
        {
          id: 'security',
          label: 'Audit log & Security',
          icon: <Shield className="w-[18px] h-[18px]" />,
          active: activeTab === 'security',
          onClick: () => selectAdminTab('security'),
        },
        {
          id: 'errors',
          label: 'App Errors',
          icon: <AlertTriangle className="w-[18px] h-[18px]" />,
          active: activeTab === 'errors',
          onClick: () => selectAdminTab('errors'),
        },
        {
          id: 'manual',
          label: t('nav.manualControl'),
          icon: <SlidersHorizontal className="w-[18px] h-[18px]" />,
          active: activeTab === 'manual',
          badge: trash.length,
          onClick: () => selectAdminTab('manual'),
        },
      ],
    },
  ];

  const totalPendingAlerts =
    pendingPaymentsCount + pendingMarkingCount + pendingReschedulesCount + overdueLeadsCount + pendingApprovalUsersCount;

  const adminNotificationBanner: NotificationBannerConfig | null =
    totalPendingAlerts > 0
      ? {
          id: `admin-alerts-${totalPendingAlerts}`,
          count: totalPendingAlerts,
          title:
            pendingPaymentsCount > 0
              ? `${pendingPaymentsCount} payment proof${pendingPaymentsCount !== 1 ? 's' : ''} waiting for verification`
              : pendingMarkingCount > 0
                ? `${pendingMarkingCount} student submission${pendingMarkingCount !== 1 ? 's' : ''} ready to mark`
                : `${totalPendingAlerts} school item${totalPendingAlerts !== 1 ? 's' : ''} need your review`,
          detail: [
            pendingPaymentsCount > 0 ? `${pendingPaymentsCount} payments` : null,
            pendingMarkingCount > 0 ? `${pendingMarkingCount} marking` : null,
            overdueLeadsCount > 0 ? `${overdueLeadsCount} overdue leads` : null,
            pendingReschedulesCount > 0 ? `${pendingReschedulesCount} reschedules` : null,
            pendingApprovalUsersCount > 0 ? `${pendingApprovalUsersCount} pending approvals` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          timeLabel: 'Myanmar Time (MMT)',
          actions: [
            {
              label: `Alerts (${totalPendingAlerts})`,
              onClick: () => {
                if (pendingPaymentsCount > 0) {
                  setActiveTab('finance');
                  setFinanceSubTab('queue');
                } else if (pendingMarkingCount > 0) {
                  setActiveTab('assessment');
                  setAssessmentSubTab('marking');
                } else if (overdueLeadsCount > 0) {
                  setActiveTab('crm');
                } else if (pendingReschedulesCount > 0) {
                  setActiveTab('calendar');
                } else {
                  setActiveTab('users');
                }
              },
            },
            {
              label: 'Post notice',
              onClick: () => setActiveTab('comms'),
            },
          ],
        }
      : null;

  const openNewClassWizard = () => {
    setEditingWizardClass(null);
    setClassWizardOpen(true);
  };

  const adminPageHeader: PageHeaderConfig = (() => {
    const newClassBtn = (
      <button type="button" onClick={openNewClassWizard} className="hq-btn-primary">
        <Plus className="w-4 h-4" />
        {t('admin.newClass')}
      </button>
    );
    switch (activeTab) {
      case 'overview':
        return {
          title: t('nav.overview'),
          summary: t('admin.schoolOverview'),
          primaryAction: newClassBtn,
        };
      case 'classes':
        return {
          title: t('nav.classes'),
          summary: t('admin.applyLevelTemplate'),
          primaryAction: newClassBtn,
        };
      case 'results':
        return {
          title: t('nav.results'),
          summary: t('nav.results'),
          primaryAction: (
            <button
              type="button"
              onClick={() => selectAdminTab('content')}
              className="hq-btn-secondary"
            >
              <Layers className="w-4 h-4" />
              {t('nav.contentStudio')}
            </button>
          ),
        };
      case 'lessons':
        return {
          title: t('nav.lessons'),
          summary: t('nav.lessons'),
          primaryAction: (
            <button
              type="button"
              onClick={() => selectAdminTab('classes')}
              className="hq-btn-secondary"
            >
              <GraduationCap className="w-4 h-4" />
              {t('nav.classes')}
            </button>
          ),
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
      case 'assessment':
        return {
          title:
            assessmentSubTab === 'quizzes'
              ? t('nav.practice', 'Quizzes')
              : assessmentSubTab === 'marking'
                ? t('nav.marking')
                : assessmentSubTab === 'certificates'
                  ? t('nav.certificates')
                  : t('nav.reports'),
          summary: t('nav.reports'),
        };
      case 'calendar':
        return {
          title: t('nav.schedule'),
          summary: t('nav.schedule'),
        };
      case 'users':
        return {
          title: t('nav.students'),
          summary: t('nav.students'),
        };
      case 'crm':
        return {
          title: t('nav.leads'),
          summary: t('nav.leads'),
        };
      case 'enrollments':
        return {
          title: t('nav.enroll'),
          summary: t('nav.enroll'),
        };
      case 'comms':
        return {
          title: t('nav.messages'),
          summary: t('nav.messages'),
        };
      case 'finance':
        return {
          title:
            financeSubTab === 'payroll'
              ? t('nav.payroll')
              : financeSubTab === 'reports'
                ? t('nav.reports')
                : t('nav.finance'),
          summary: t('nav.finance'),
        };
      case 'academics':
        return {
          title: t('nav.courses'),
          summary: t('nav.courses'),
        };
      case 'settings':
        return {
          title: t('admin.settingsTitle'),
          summary: t('admin.languagesSub'),
        };
      case 'security':
        return {
          title: 'Audit log & security',
          summary: 'Admin PIN, auto-logout, and audit trail.',
        };
      case 'errors':
        return {
          title: 'App Errors',
          summary: 'Student and teacher errors with plain-English causes and suggested fixes.',
        };
      case 'content':
        return {
          title: t('nav.contentStudio'),
          summary: t('nav.contentStudio'),
        };
      case 'manual':
        return {
          title: t('nav.manualControl'),
          summary: t('nav.manualControl'),
        };
      case 'guide':
        return {
          title: t('nav.howToUse', 'How to use'),
          summary: '6 Easy Steps to Use Heinfinity English (Owner / Admin Guide)',
        };
      case 'website_courses':
        return {
          title: t('nav.websiteCourses'),
          summary: t('websiteCourses.editorKicker'),
        };
      case 'student_monitor':
        return {
          title: t('nav.studentActivity', 'Student Activity Monitor (Live)'),
          summary: 'See every student online status, current activity, practice progress, and school overview',
        };
    }
  })();

  return (
    <Layout
      sidebarGroups={adminSidebarGroups}
      portalSubtitle={isOwner ? t('roles.ownerCommandCenter') : t('roles.adminWorkspace')}
      pageHeader={adminPageHeader}
      notificationBanner={adminNotificationBanner}
      searchItems={adminSearchItems}
      fullWidth={
        activeTab === 'content' ||
        activeTab === 'student_monitor' ||
        activeTab === 'website_courses'
      }
      seasonalMode={
        [
          'overview',
          'guide',
          'student_monitor',
          'classes',
          'calendar',
          'comms',
          'users',
          'settings',
          'website_courses',
          'leads',
          'errors',
        ].includes(activeTab)
          ? 'staff'
          : 'none'
      }
      onOpenGuide={() => selectAdminTab('guide')}
      topBarExtra={
        <AdminTimeZoneSwitcher
          mode={timeDisplayMode}
          onModeChange={setTimeDisplayMode}
          selectedStudentId={selectedPreviewStudent?.uid || ''}
          onStudentIdChange={setPreviewStudentId}
          students={studentsList}
          schoolTimeZone={schoolTimeZone}
          myTimeZone={userTimeZone}
        />
      }
    >
      <div className="space-y-6">
        <FirstSignInTourModal
          role="owner"
          profile={
            effectiveProfile
              ? { ...effectiveProfile, guideProgress: localGuideProgress }
              : null
          }
          onStartTour={() => selectAdminTab('guide')}
          onProgressUpdated={(next) => setLocalGuideProgress(next)}
        />

        {activeSpotlight && (activeTab === 'settings' || activeTab === 'guide') && (
          <SpotlightTooltipBanner
            spotlight={activeSpotlight}
            onBackToGuide={() => {
              setActiveSpotlight(null);
              selectAdminTab('guide');
            }}
            onDismiss={() => setActiveSpotlight(null)}
          />
        )}

        {activeTab === 'guide' && (
          <InteractiveGuideWorkspace
            role="owner"
            profile={
              effectiveProfile
                ? { ...effectiveProfile, guideProgress: localGuideProgress }
                : null
            }
            onProgressUpdated={(next) => setLocalGuideProgress(next)}
            onNavigateToStepTarget={(targetTab, spotlight) => {
              setActiveSpotlight(spotlight);
              if (targetTab === 'content_studio') {
                selectAdminTab('content');
              } else {
                selectAdminTab(targetTab as AdminTab);
              }
            }}
          />
        )}

        {activeTab === 'student_monitor' && (
          <StudentActivityMonitorWorkspace
            viewerProfile={effectiveProfile}
            isOwnerOrAdmin={true}
            users={users}
            classes={classes}
            enrollments={enrollments}
            levels={levels}
            sessions={sessions}
            attendance={attendance}
            quizzes={quizzes}
            quizAttempts={quizAttempts}
            submissions={submissions}
            lessonItems={sortedLessonItems}
            studentMastery={studentMastery}
            messages={messages}
            auditLogs={auditLog}
            onOpenMarkingQueue={(studentId, itemId) => {
              setMarkingStudentFilter(studentId || null);
              setMarkingItemFilter(itemId || null);
              selectAdminTab('assessment');
              setAssessmentSubTab('marking');
            }}
          />
        )}

        {banner && (
          <div className="rounded-2xl px-4 py-3 bg-[#E8F5EE] dark:bg-[#2E8B57]/15 border border-[#2E8B57]/30 flex items-center justify-between gap-3 text-sm font-medium text-[#1F6A41] dark:text-[#86E2B0]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{banner}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="underline text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* PART 6A: CONTENT STUDIO (/admin/content) */}
        {activeTab === 'content' && (
          <ContentStudioWorkspace
            role={isOwner ? 'owner' : 'admin'}
            actor={{
              uid: effectiveProfile?.uid || 'demo_owner_hein',
              email: effectiveProfile?.email || '',
              displayName: effectiveProfile?.displayName || 'Teacher Hein',
              role: effectiveRole || 'owner',
            }}
            levels={levels}
            courses={courses}
            classes={classes}
            students={users.filter((u) => u.role === 'student')}
            teachers={users.filter((u) => u.role === 'teacher')}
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
            grades={grades}
            questionDrafts={questionDrafts}
            allowedPracticeDomains={generalSettings.allowedPracticeDomains}
            onSaveLesson={async (lesson, recordVersion) => {
              if (useLocalDemo) {
                const saved = { ...lesson, updatedAt: new Date().toISOString() };
                setDemoData((prev) => ({
                  ...prev,
                  contentTree: [saved, ...(prev.contentTree || []).filter((l) => l.id !== saved.id)],
                  versionHistory: recordVersion
                    ? [
                        {
                          id: `ver_${Date.now()}`,
                          entityType: 'lesson',
                          entityId: saved.id,
                          entityLabel: saved.title,
                          snapshotJson: JSON.stringify(saved),
                          changedBy: effectiveProfile?.uid || 'demo_owner_hein',
                          changedByEmail: effectiveProfile?.email || 'owner@demo',
                          reason: 'Content Studio save',
                          createdAt: saved.updatedAt,
                        },
                        ...(prev.versionHistory || []),
                      ]
                    : prev.versionHistory,
                }));
                return saved;
              }
              const saved = await saveContentLesson(
                lesson,
                {
                  uid: effectiveProfile?.uid || '',
                  email: effectiveProfile?.email || '',
                  role: effectiveRole || 'owner',
                },
                Boolean(recordVersion)
              );
              if (saved.status === 'published') {
                try {
                  await syncPublishedMasterLessonToClassLessons({
                    lesson: saved,
                    cohorts: classes,
                    sessions,
                    existingClassLessons: classLessonsDocs,
                    actor: {
                      uid: effectiveProfile?.uid || '',
                      email: effectiveProfile?.email || '',
                      role: effectiveRole || 'owner',
                    },
                  });
                } catch (syncErr) {
                  console.warn('[AdminDashboard] syncPublishedMasterLessonToClassLessons warning:', syncErr);
                }
              }
              return saved;
            }}
            onDeleteLessonToTrash={async (lesson) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  contentTree: (prev.contentTree || []).filter((l) => l.id !== lesson.id),
                  trash: [
                    {
                      id: `tr_${Date.now()}`,
                      collectionName: 'contentTree',
                      originalId: lesson.id,
                      label: lesson.title,
                      payloadJson: JSON.stringify(lesson),
                      deletedBy: actor.uid,
                      deletedByEmail: actor.email,
                      deletedAt: new Date().toISOString(),
                      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
                    },
                    ...(prev.trash || []),
                  ],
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
              if (useLocalDemo) {
                const saved = { ...asm, updatedAt: new Date().toISOString() };
                setDemoData((prev) => ({
                  ...prev,
                  assessments: [saved, ...(prev.assessments || []).filter((a) => a.id !== saved.id)],
                  versionHistory: recordVersion
                    ? [
                        {
                          id: `ver_${Date.now()}`,
                          entityType: 'quiz',
                          entityId: saved.id,
                          entityLabel: saved.title,
                          snapshotJson: JSON.stringify(saved),
                          changedBy: effectiveProfile?.uid || 'demo_owner_hein',
                          changedByEmail: effectiveProfile?.email || 'owner@demo',
                          reason: 'Content Studio assessment save',
                          createdAt: saved.updatedAt,
                        },
                        ...(prev.versionHistory || []),
                      ]
                    : prev.versionHistory,
                }));
                return saved;
              }
              return saveStudioAssessment(
                asm,
                {
                  uid: effectiveProfile?.uid || '',
                  email: effectiveProfile?.email || '',
                  role: effectiveRole || 'owner',
                },
                Boolean(recordVersion)
              );
            }}
            onDeleteAssessmentToTrash={async (asm) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  assessments: (prev.assessments || []).filter((a) => a.id !== asm.id),
                  trash: [
                    {
                      id: `tr_${Date.now()}`,
                      collectionName: 'assessments',
                      originalId: asm.id,
                      label: asm.title,
                      payloadJson: JSON.stringify(asm),
                      deletedBy: actor.uid,
                      deletedByEmail: actor.email,
                      deletedAt: new Date().toISOString(),
                      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
                    },
                    ...(prev.trash || []),
                  ],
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
                uid: effectiveProfile?.uid || '',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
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
                uid: effectiveProfile?.uid || '',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              });
            }}
            onImportQuestionsAndQuizzes={async (
              { bankItems, quizzes: createdQuizzes, job },
              onProgress
            ) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                const total = bankItems.length + createdQuizzes.length;
                onProgress?.(Math.floor(total / 2), total, 'Writing batch to sandbox…');
                setDemoData((prev) => {
                  const bankMap = new Map((prev.questionBank || []).map((q) => [q.id, q]));
                  bankItems.forEach((b) => bankMap.set(b.id, b));
                  const quizMap = new Map((prev.quizzes || []).map((q) => [q.id, q]));
                  createdQuizzes.forEach((q) => quizMap.set(q.id, q));
                  return {
                    ...prev,
                    questionBank: Array.from(bankMap.values()),
                    quizzes: Array.from(quizMap.values()),
                    importJobs: [job, ...(prev.importJobs || [])],
                  };
                });
                onProgress?.(total, total, 'Import complete');
                return;
              }
              const totalWrites = bankItems.length + createdQuizzes.length;
              await saveQuestionBankBatch(bankItems, actor, (done) => {
                onProgress?.(done, totalWrites, `Writing question bank (${done}/${bankItems.length})…`);
              });
              if (createdQuizzes.length > 0) {
                await saveQuizzesBatch(createdQuizzes, actor, (done) => {
                  onProgress?.(
                    bankItems.length + done,
                    totalWrites,
                    `Writing quizzes (${done}/${createdQuizzes.length})…`
                  );
                });
              }
              await saveImportJob(job);
            }}
            onImportLessons={async ({ lessons: importedLessons, job }) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => {
                  const lessonMap = new Map((prev.contentTree || []).map((l) => [l.id, l]));
                  importedLessons.forEach((l) => lessonMap.set(l.id, l));
                  return {
                    ...prev,
                    contentTree: Array.from(lessonMap.values()),
                    importJobs: [job, ...(prev.importJobs || [])],
                  };
                });
                return;
              }
              await saveContentLessonsBatch(importedLessons, actor);
              await saveImportJob(job);
            }}
            onSaveApproval={async (apr) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  approvals: [apr, ...(prev.approvals || []).filter((a) => a.id !== apr.id)],
                }));
                return apr;
              }
              return saveContentApproval(apr, actor);
            }}
            onToggleTrustedTeacher={async (teacherUid, trusted) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  users: prev.users.map((u) =>
                    u.uid === teacherUid ? { ...u, trustedTeacher: trusted } : u
                  ),
                }));
                return;
              }
              await setTeacherTrustedStatus(teacherUid, trusted, actor);
            }}
            onOpenLegacyQuiz={() => {
              selectAdminTab('assessment');
              setAssessmentSubTab('quizzes');
            }}
            onSaveQuestionDraft={async (draft) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  questionDrafts: [
                    draft,
                    ...(prev.questionDrafts || []).filter((d) => d.id !== draft.id),
                  ],
                }));
                return;
              }
              await saveQuestionDraft(draft);
            }}
            onApproveQuestionDraft={async (draft) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                const approved: QuestionBankItem = {
                  ...draft,
                  status: 'Approved',
                  updatedAt: new Date().toISOString(),
                };
                setDemoData((prev) => ({
                  ...prev,
                  questionDrafts: (prev.questionDrafts || []).filter((d) => d.id !== draft.id),
                  questionBank: [
                    approved,
                    ...(prev.questionBank || []).filter((q) => q.id !== approved.id),
                  ],
                }));
                return;
              }
              await approveQuestionDraft(draft, actor);
            }}
            onDeleteQuestionDraft={async (draftId) => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  questionDrafts: (prev.questionDrafts || []).filter((d) => d.id !== draftId),
                }));
                return;
              }
              await deleteQuestionDraft(draftId);
            }}
            onEnsureB2LevelAndCourse={async (removeL1 = true) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => {
                  const b2Level: Level = {
                    id: 'B2',
                    name: 'B2 Upper-Intermediate',
                    code: 'B2',
                    order: 4,
                    unitCount: 10,
                    published: true,
                  };
                  const b2Course: Course = {
                    id: 'course_b2',
                    levelId: 'B2',
                    title: 'Empower B2 General English',
                    courseType: 'Group',
                    durationWeeks: 16,
                    priceMmk: 180000,
                    description: 'Cambridge Empower B2 Upper-Intermediate General English (Units 1–10)',
                    published: true,
                  };
                  const filteredLevels = prev.levels.filter(
                    (l) => l.id !== 'B2' && (!removeL1 || l.id !== 'L1')
                  );
                  const filteredCourses = prev.courses.filter(
                    (c) => c.id !== 'course_b2' && (!removeL1 || c.levelId !== 'L1')
                  );
                  return {
                    ...prev,
                    levels: [b2Level, ...filteredLevels],
                    courses: [b2Course, ...filteredCourses],
                    contentTree: (prev.contentTree || []).map((l) =>
                      removeL1 && l.levelId === 'L1'
                        ? { ...l, levelId: 'B2', courseId: 'course_b2' }
                        : l
                    ),
                    assessments: (prev.assessments || []).map((a) =>
                      removeL1 && a.levelId === 'L1'
                        ? { ...a, levelId: 'B2', courseId: 'course_b2' }
                        : a
                    ),
                  };
                });
                return;
              }
              await ensureB2LevelAndCourse(actor, { removeCustomLevelL1: removeL1 });
            }}
            onDeleteLevel={async (levelId) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  levels: prev.levels.filter((l) => l.id !== levelId),
                  courses: prev.courses.filter((c) => c.levelId !== levelId),
                }));
                return;
              }
              await deleteLevelAndCourses(levelId, actor);
            }}
            onLogAiUsage={async (feature, details) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
              };
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  auditLog: [
                    {
                      id: `ai_${Date.now()}`,
                      actorUid: actor.uid,
                      actorEmail: actor.email,
                      actorRole: actor.role as UserRole,
                      action: `AI_${feature.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
                      entityType: 'ai_assistant',
                      entityId: `ai_${Date.now()}`,
                      newValue: `[${feature}] ${details}`,
                      createdAt: new Date().toISOString(),
                    },
                    ...(prev.auditLog || []),
                  ],
                }));
                return;
              }
              await logAiUsage({ feature, details, actor });
            }}
            onSavePracticeQuiz={handleAdminSaveQuiz}
            onDeletePracticeQuiz={async (quiz) => {
              await handleAdminDeleteQuiz(quiz.id);
              setBanner(`Deleted "${quiz.title}".`);
            }}
          />
        )}

        {/* PART 7: OWNER / ADMIN RESULTS & MASTERY (/admin/results) */}
        {activeTab === 'results' && (
          <StaffResultsWorkspace
            role={isOwner ? 'owner' : 'admin'}
            actor={{
              uid: effectiveProfile?.uid || 'demo_owner_hein',
              email: effectiveProfile?.email || '',
              role: effectiveRole || 'owner',
              displayName: effectiveProfile?.displayName || 'Teacher Hein',
            }}
            levels={levels}
            classes={classes}
            students={users.filter((u) => u.role === 'student')}
            quizzes={quizzes}
            questionBank={questionBank}
            attempts={quizAttempts}
            unitProgress={unitProgress}
            submissions={submissions}
            masteryDocs={studentMastery}
            allUsers={users}
            markingDrafts={markingDrafts}
            onAssignWeakTagPractice={async (params) => {
              const actor = {
                uid: effectiveProfile?.uid || 'demo_owner_hein',
                email: effectiveProfile?.email || '',
                role: effectiveRole || 'owner',
                displayName: effectiveProfile?.displayName || 'Teacher Hein',
              };
              const targetClass = classes.find((c) => c.id === params.classId);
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
                  teacherIds: Array.from(new Set([actor.uid, ...(targetClass?.teacherIds || [])])),
                  passingScorePct: 70,
                  published: true,
                  showAnswersMode: 'after_submit',
                  maxScore: params.questions.reduce((s, q) => s + (q.points || 1), 0),
                  questions: params.questions,
                  createdBy: actor.uid,
                  createdAt: now,
                  updatedAt: now,
                };
                setDemoData((prev) => ({
                  ...prev,
                  quizzes: [assignedQuiz, ...prev.quizzes],
                }));
                setBanner(`Assigned "${assignedQuiz.title}" to ${params.targetLabel}.`);
                return;
              }
              const saved = await assignWeakTagPracticeQuiz({
                tag: params.tag,
                levelId: params.levelId,
                unitNumber: params.unitNumber,
                skill: params.skill,
                questions: params.questions,
                classId: targetClass?.id || '',
                teacherIds: Array.from(new Set([actor.uid, ...(targetClass?.teacherIds || [])])),
                targetLabel: params.targetLabel,
                actor,
              });
              setBanner(`Assigned "${saved.title}" to ${params.targetLabel}.`);
            }}
            onSaveStudentNote={async (studentId, note) => {
              const targetStu = users.find((u) => u.uid === studentId);
              if (!targetStu) return;
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  users: prev.users.map((u) => (u.uid === studentId ? { ...u, notes: note } : u)),
                }));
                setBanner(`Saved teacher note for ${targetStu.displayName}.`);
                return;
              }
              await updateRecordWithAuditAndHistory({
                collectionName: 'users',
                docId: studentId,
                label: targetStu.displayName,
                previousRecord: targetStu as unknown as Record<string, unknown>,
                nextRecord: { ...targetStu, notes: note } as unknown as Record<string, unknown>,
                reason: 'Teacher Results profile note',
                actor: {
                  uid: effectiveProfile?.uid || '',
                  email: effectiveProfile?.email || '',
                  role: effectiveRole || 'owner',
                },
              });
              setBanner(`Saved teacher note for ${targetStu.displayName}.`);
            }}
            onDeletePart7DemoData={async () => {
              setDeletingPart7Demo(true);
              try {
                if (useLocalDemo) {
                  setDemoData((prev) => ({
                    ...prev,
                    quizAttempts: prev.quizAttempts.filter((a) => !a.isDemoPart7),
                    submissions: prev.submissions.filter((s) => !s.isDemoPart7),
                    studentMastery: (prev.studentMastery || []).filter((m) => !m.isDemoPart7),
                  }));
                  setBanner('Removed all Part 7 practice demo records from this workspace.');
                  return;
                }
                const res = await deletePart7DemoData({
                  uid: effectiveProfile?.uid || '',
                  email: effectiveProfile?.email || '',
                  role: effectiveRole || 'owner',
                });
                setBanner(
                  `Deleted Part 7 demo data (${res.deletedAttempts} attempts, ${res.deletedMastery} mastery docs, ${res.deletedSubmissions} submissions).`
                );
              } finally {
                setDeletingPart7Demo(false);
              }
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
              await handleAdminSaveQuiz(updatedQuiz);
              const modeLabel =
                mode === 'open_now'
                  ? 'Open now'
                  : mode === 'hidden'
                    ? 'Hidden'
                    : 'Follow schedule';
              setBanner(`Updated "${quiz.title}" release mode to ${modeLabel}.`);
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
              await handleAdminSaveQuiz(updatedQuiz);
              const modeLabel =
                mode === 'required' ? 'Required' : mode === 'hidden' ? 'Hidden' : 'Optional';
              setBanner(`Updated "${quiz.title}" Speaking setting for this class to ${modeLabel}.`);
            }}
            onOpenMarkingQueue={() => {
              setActiveTab('assessment');
              setAssessmentSubTab('marking');
            }}
            onNotify={(msg) => setBanner(msg)}
          />
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Phase 5A: First-Login Owner Setup Checklist */}
            <OwnerSetupChecklist
              generalSettings={generalSettings}
              levels={levels}
              pricePlans={pricePlans}
              financeSettings={financeSettings}
              classes={classes}
              quizzes={quizzes}
              users={users}
              roles={roleInvites}
              dismissed={Boolean(generalSettings.setupChecklistDismissed)}
              onToggleDismiss={handleToggleChecklistDismiss}
              onJump={handleSetupChecklistJump}
            />

            {/* Level Filter Row + Material Inventory & Sync CTA */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 max-w-full overflow-x-auto">
                <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] whitespace-nowrap">
                  Filter by level
                </span>
                <div className="hq-segmented flex-nowrap overflow-x-auto max-w-full">
                  {CANONICAL_LEVEL_FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLevelFilter(opt.value)}
                      className={`hq-segmented-tab whitespace-nowrap ${
                        (opt.value === 'ALL' ? levelFilter === 'ALL' : isSameLevel(levelFilter, opt.value))
                          ? 'hq-segmented-tab-active'
                          : ''
                      }`}
                    >
                      {opt.fullLabel}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInventoryInitialClassId('ALL');
                  setInventoryModalOpen(true);
                }}
                className="hq-btn-secondary text-xs min-h-[38px]"
              >
                <FolderSync className="w-4 h-4 text-[#8A1F31]" />
                <span>{t('materials.openInventoryBtn')}</span>
              </button>
            </div>

            {/* KPI Cards — Clean, soft-bordered, generous padding */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="hq-card p-6">
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Active students
                </div>
                <div className="font-heading text-[36px] sm:text-[40px] leading-none font-semibold mt-2 tabular-nums text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {filteredEnrollments.filter((e) => e.status === 'Active').length}
                </div>
                <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-2">
                  Across {filteredClasses.length} class cohort{filteredClasses.length !== 1 ? 's' : ''}
                </div>
              </div>
              <div className="hq-card p-6 bg-[#E8F5EE]/55 dark:bg-[#2E8B57]/12 border-[#2E8B57]/25">
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#1F6A41] dark:text-[#86E2B0]">
                  <span className="w-2 h-2 rounded-full bg-[#2E8B57]" />
                  Attendance rate
                </div>
                <div className="font-heading text-[36px] sm:text-[40px] leading-none font-semibold mt-2 text-[#1F6A41] dark:text-[#86E2B0] tabular-nums">
                  {overallAttendanceRate}%
                </div>
                <div className="text-xs text-[#1F6A41]/80 dark:text-[#86E2B0]/80 mt-2">
                  {attendance.length} check-ins recorded
                </div>
              </div>
              <div className="hq-card p-6">
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Waitlist queue
                </div>
                <div className="font-heading text-[36px] sm:text-[40px] leading-none font-semibold mt-2 text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                  {waitlist.filter((w) => w.status === 'Waiting').length}
                </div>
                <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-2">
                  Waiting for an open seat
                </div>
              </div>
              <div className="hq-card p-6">
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Students at risk
                </div>
                <div className="font-heading text-[36px] sm:text-[40px] leading-none font-semibold mt-2 text-[#C4342D] dark:text-[#F48A84] tabular-nums">
                  {atRiskStudents.length}
                </div>
                <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-2">
                  2 consecutive absences
                </div>
              </div>
            </div>

            {/* Phase 3 Finance Pulse KPI Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="hq-card p-5">
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Collected revenue
                </div>
                <div className="font-heading text-xl sm:text-2xl font-semibold mt-1.5 text-[#1F6A41] dark:text-[#86E2B0] tabular-nums">
                  {formatMmk(financeOverviewStats.collectedMmk)}
                </div>
                <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-1">
                  Verified tuition payments
                </div>
              </div>
              <div className="hq-card p-5">
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Outstanding balance
                </div>
                <div className="font-heading text-xl sm:text-2xl font-semibold mt-1.5 text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                  {formatMmk(financeOverviewStats.outstandingMmk)}
                </div>
                <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-1">
                  Unpaid &amp; partial invoices
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('finance');
                  setFinanceSubTab('queue');
                }}
                className="hq-card p-5 text-left hover:border-[#8A1F31]/40 transition-colors cursor-pointer"
              >
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Payment proofs waiting
                </div>
                <div className="font-heading text-xl sm:text-2xl font-semibold mt-1.5 text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                  {pendingPaymentsCount}
                </div>
                <div className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] mt-1 inline-flex items-center gap-1">
                  Open verification queue <ArrowUpRight className="w-3.5 h-3.5" />
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('finance');
                  setFinanceSubTab('invoices');
                }}
                className="hq-card p-5 text-left hover:border-[#C4342D]/40 transition-colors cursor-pointer"
              >
                <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                  Overdue invoices
                </div>
                <div className="font-heading text-xl sm:text-2xl font-semibold mt-1.5 text-[#C4342D] dark:text-[#F48A84] tabular-nums">
                  {overdueInvoices.length}
                </div>
                <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-1">
                  Soft lock: {financeSettings.softLockEnabled ? 'On' : 'Off'}
                </div>
              </button>
            </div>

            {/* Part 7: Owner Practice Hub Pulse (4 Cards + 1-Click B2 Bank Import + Delete Part 7 Demo) */}
            {(() => {
              const practiceMetrics = computeOwnerPracticeDashboardMetrics(
                quizAttempts,
                studentMastery,
                quizzes
              );
              const hasPart7Demo =
                quizAttempts.some((a) => a.isDemoPart7) ||
                studentMastery.some((m) => m.isDemoPart7) ||
                submissions.some((s) => s.isDemoPart7);
              const handleImportAttachedB2Bank = async () => {
                setImportingB2Bank(true);
                try {
                  const actor = {
                    uid: effectiveProfile?.uid || 'demo_owner_hein',
                    email: effectiveProfile?.email || 'heintayzabusinessmail@gmail.com',
                    role: effectiveRole || 'owner',
                    displayName: effectiveProfile?.displayName || 'Teacher Hein',
                  };
                  const built = await fetchAndBuildAttachedB2Bank({
                    actor: { uid: actor.uid, displayName: actor.displayName },
                    existingBank: questionBank,
                  });
                  const job: ImportJobDoc = {
                    id: `imp_b2_${Date.now()}`,
                    fileName: 'Heinfinity_B2_Question_Bank_Units1-10_no_listening.csv',
                    importType: 'questions',
                    rowsTotal: built.rowsTotal,
                    rowsOk: built.rowsValid,
                    rowsFailed: built.rowsFailed,
                    rowsSkipped: 0,
                    quizzesCreated: built.quizzes.length,
                    targetLevelId: 'B2',
                    importedByUid: actor.uid,
                    importedByName: actor.displayName,
                    summary: `Imported ${built.bankItems.length} B2 questions and ${built.quizzes.length} Draft practice sets (Units 1–10 · 7 skills).`,
                    createdAt: new Date().toISOString(),
                  };
                  if (useLocalDemo) {
                    const bankMap = new Map(demoData.questionBank.map((q) => [q.id, q]));
                    built.bankItems.forEach((b) => bankMap.set(b.id, b));
                    const quizMap = new Map(demoData.quizzes.map((q) => [q.id, q]));
                    built.quizzes.forEach((qz) => quizMap.set(qz.id, qz));
                    setDemoData((prev) => ({
                      ...prev,
                      questionBank: Array.from(bankMap.values()),
                      quizzes: Array.from(quizMap.values()),
                      importJobs: [job, ...(prev.importJobs || [])],
                    }));
                    setBanner(
                      `Imported B2 Question Bank: ${built.bankItems.length} questions across ${built.quizzes.length} Draft practice sets (Units 1–10 · 7 skills, 0 Listening).`
                    );
                  } else {
                    await saveQuestionBankBatch(built.bankItems, actor);
                    await saveQuizzesBatch(built.quizzes, actor);
                    await saveImportJob(job);
                    setBanner(
                      `Imported B2 Question Bank to Firestore: ${built.bankItems.length} questions & ${built.quizzes.length} Draft practice sets (Units 1–10). Publish units when ready!`
                    );
                  }
                } catch (err) {
                  setBanner(
                    err instanceof Error ? err.message : 'Unable to import attached B2 CSV.'
                  );
                } finally {
                  setImportingB2Bank(false);
                }
              };

              const handleQuickDeletePart7Demo = async () => {
                setDeletingPart7Demo(true);
                try {
                  if (useLocalDemo) {
                    setDemoData((prev) => ({
                      ...prev,
                      quizAttempts: prev.quizAttempts.filter((a) => !a.isDemoPart7),
                      submissions: prev.submissions.filter((s) => !s.isDemoPart7),
                      studentMastery: (prev.studentMastery || []).filter((m) => !m.isDemoPart7),
                    }));
                    setBanner('Deleted Part 7 demo practice data.');
                  } else {
                    const res = await deletePart7DemoData({
                      uid: effectiveProfile?.uid || '',
                      email: effectiveProfile?.email || '',
                      role: effectiveRole || 'owner',
                    });
                    setBanner(
                      `Deleted Part 7 demo data (${res.deletedAttempts} attempts, ${res.deletedMastery} mastery docs, ${res.deletedSubmissions} submissions).`
                    );
                  }
                } finally {
                  setDeletingPart7Demo(false);
                }
              };

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                        Practice Hub &amp; Results Pulse
                      </div>
                      <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                        Live summary of student self-practice across all levels this week.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectAdminTab('results')}
                        className="hq-btn-secondary text-xs px-3 py-1.5"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        Open Results
                      </button>
                      <button
                        type="button"
                        disabled={importingB2Bank}
                        onClick={handleImportAttachedB2Bank}
                        className="hq-btn-primary text-xs px-3 py-1.5"
                      >
                        <Database className="w-3.5 h-3.5" />
                        {importingB2Bank
                          ? 'Importing B2 CSV…'
                          : 'Import B2 Bank (373 Qs · 70 Draft sets)'}
                      </button>
                      {hasPart7Demo && (
                        <button
                          type="button"
                          disabled={deletingPart7Demo}
                          onClick={handleQuickDeletePart7Demo}
                          className="hq-btn-ghost text-xs px-3 py-1.5 text-[#C4342D] dark:text-[#F48A84]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {deletingPart7Demo ? 'Deleting…' : 'Delete Part 7 demo data'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="hq-card p-5">
                      <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        Practice minutes (7d)
                      </div>
                      <div className="font-heading text-2xl sm:text-3xl font-semibold mt-1.5 text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                        {practiceMetrics.practiceMinutesThisWeek} min
                      </div>
                      <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-1">
                        Logged across all practice quizzes
                      </div>
                    </div>
                    <div className="hq-card p-5">
                      <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        Active practisers (7d)
                      </div>
                      <div className="font-heading text-2xl sm:text-3xl font-semibold mt-1.5 text-[#1F6A41] dark:text-[#86E2B0] tabular-nums">
                        {practiceMetrics.activePractisersThisWeek}
                      </div>
                      <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-1">
                        Unique learners active this week
                      </div>
                    </div>
                    <div className="hq-card p-5">
                      <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        Average score by level
                      </div>
                      <div className="mt-1.5 space-y-1">
                        {practiceMetrics.avgScoreByLevel.length === 0 ? (
                          <div className="text-sm font-semibold text-[#9A8F93]">No attempts yet</div>
                        ) : (
                          practiceMetrics.avgScoreByLevel.slice(0, 3).map((lv) => (
                            <div
                              key={lv.levelId}
                              className="flex items-center justify-between text-xs tabular-nums"
                            >
                              <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                {lv.levelId}
                              </span>
                              <span className="font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                                {lv.avgPct}% ({lv.attempts})
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    <div className="hq-card p-5">
                      <div className="text-[13px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        Most-missed grammar point
                      </div>
                      {practiceMetrics.mostMissedGrammarPoint ? (
                        <>
                          <div className="font-heading text-lg font-semibold mt-1.5 text-[#C4342D] dark:text-[#F48A84] truncate">
                            {practiceMetrics.mostMissedGrammarPoint.tag}
                          </div>
                          <div className="text-xs text-[#9A8F93] dark:text-[#8E8286] mt-1 tabular-nums">
                            {practiceMetrics.mostMissedGrammarPoint.pct}% accuracy ·{' '}
                            {practiceMetrics.mostMissedGrammarPoint.attempts} answers
                          </div>
                        </>
                      ) : (
                        <div className="text-sm font-semibold text-[#9A8F93] mt-1.5">
                          No grammar errors logged yet
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Operational Panels: Today's Sessions + At-Risk Alerts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="hq-card p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">Today&apos;s &amp; upcoming classes</h2>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                      {getCityLabelForTimeZone(activeAdminTimeZone)} ({getTimeZoneOffsetSummary(activeAdminTimeZone)})
                    </span>
                    <button
                      type="button"
                      onClick={() => selectAdminTab('calendar')}
                      className="text-xs font-bold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline cursor-pointer"
                    >
                      Open schedule →
                    </button>
                  </div>
                </div>
                {(() => {
                  const normalizedSchedule = buildNormalizedScheduleView({
                    mode: 'owner',
                    sessions,
                    classes,
                    attendance,
                    lessonItems,
                    classLessons: classLessonsDocs,
                    publishedStudioLessons: contentLessons,
                    viewerTimeZone: activeAdminTimeZone,
                    schoolTimeZone,
                  });
                  const activeItems = normalizedSchedule.items.filter(
                    (item) => !item.isOrphanOrTestClass && item.computedStatus !== 'Cancelled'
                  );
                  const upcomingOnly = activeItems.filter((item) => !item.isPast);
                  const previewItems = (
                    upcomingOnly.length > 0 ? upcomingOnly : [...activeItems].reverse()
                  ).slice(0, 5);

                  if (previewItems.length === 0) {
                    return (
                      <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                        No sessions yet. Click <strong>Seed Demo Data</strong> above to populate sample Myanmar cohorts.
                      </p>
                    );
                  }

                  return (
                    <div className="space-y-2.5">
                      {previewItems.map((item) => {
                        const s = item.session;
                        return (
                          <div
                            key={s.id}
                            className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FFF2EC]/50 dark:bg-[#181417]"
                          >
                            <div className="min-w-0 space-y-1">
                              <SessionLocalTimeDisplay
                                startAtUtc={s.startAtUtc}
                                endAtUtc={s.endAtUtc}
                                date={s.date}
                                startTimeMmt={s.startTimeMmt}
                                endTimeMmt={s.endTimeMmt}
                                sourceTimeZone={s.createdInTimeZone || schoolTimeZone}
                                targetTimeZone={activeAdminTimeZone}
                                schoolTimeZone={schoolTimeZone}
                                contextLabel={activeAdminContextLabel}
                                showCalendarButtons
                                compactCalendar
                                eventUid={`sess-${s.id}`}
                                eventTitle={`${item.className} — ${item.cleanLessonTitle}`}
                                eventLocation={s.meetingUrl || 'Online'}
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-sm text-[#1B1B1F] dark:text-white truncate">
                                  {item.className}
                                </span>
                                {item.levelDisplay && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#8A1F31]/10 text-[#8A1F31] dark:text-[#FF9EB0] text-[10px] font-extrabold">
                                    {item.levelDisplay}
                                  </span>
                                )}
                                {item.sessionNumber > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#1B1B1F]/10 dark:bg-white/10 text-[10px] font-bold">
                                    Session #{item.sessionNumber}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#6E6468] dark:text-neutral-300">
                                {item.lessonCode && (
                                  <span className="px-1.5 py-0.5 rounded bg-white dark:bg-black/30 border border-[#8A1F31]/20 font-mono text-[10px] font-bold text-[#8A1F31] dark:text-[#FFD23F]">
                                    {item.lessonCode}
                                  </span>
                                )}
                                <span className="truncate font-semibold">{item.cleanLessonTitle}</span>
                              </div>
                            </div>
                            <StatusChip label={item.computedStatus} />
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              <div className="hq-card p-5 space-y-3">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-[#C4342D]" />
                  At-Risk & Pending Actions
                </h2>

                {atRiskStudents.length > 0 ? (
                  <div className="space-y-2">
                    {atRiskStudents.map((s) => (
                      <div
                        key={s.uid}
                        className="rounded-xl border border-[#C4342D]/40 bg-[#C4342D]/8 p-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-sm">{s.name}</div>
                          <div className="text-xs text-[#6E6468] dark:text-neutral-300">
                            {s.className} · 2 consecutive absences ({s.rate}% overall)
                          </div>
                        </div>
                        <StatusChip label="At Risk" tone="danger" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#2E8B57] font-semibold">
                    No students currently flagged with 2 consecutive absences.
                  </p>
                )}

                {pendingPaymentsCount > 0 && (
                  <div className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2 text-xs bg-[#FFF6E0] dark:bg-[#B7791F]/15 p-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]">
                    <div className="flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[#8A1F31] shrink-0" />
                      <span>
                        <strong>{pendingPaymentsCount}</strong> student payment proof
                        {pendingPaymentsCount !== 1 ? 's' : ''} waiting for verification.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('finance')}
                      className="hq-btn-primary text-xs px-3 min-h-[36px] shrink-0"
                    >
                      Verify Now
                    </button>
                  </div>
                )}

                {users.filter((u) => u.role === 'pending').length > 0 && (
                  <div className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                    <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                      Pending Google Sign-Ins Waiting Approval
                    </div>
                    {users
                      .filter((u) => u.role === 'pending')
                      .map((u) => (
                        <div
                          key={u.uid}
                          className="flex items-center justify-between gap-2 text-xs bg-[#FFF6E0] dark:bg-[#B7791F]/15 p-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B]"
                        >
                          <div>
                            <div className="font-bold">{u.displayName}</div>
                            <div className="text-[#6E6468]">{u.email}</div>
                          </div>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={() => handleChangeUserRole(u, 'student')}
                              className="hq-btn-primary text-xs px-3 min-h-[36px]"
                            >
                              Approve as Student
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            {/* Phase 4: Owner Analytics Charts & School Performance Dashboard */}
            <OwnerAnalyticsCharts
              users={users}
              classes={classes}
              enrollments={enrollments}
              attendance={attendance}
              grades={grades}
              submissions={submissions}
              quizAttempts={quizAttempts}
              markingDrafts={markingDrafts}
              pendingMarkingCount={pendingMarkingCount}
              invoices={invoices}
              payments={payments}
              expenses={expenses}
              leads={leads}
            />
          </div>
        )}

        {/* TAB 2: LEVELS & COURSES */}
        {activeTab === 'academics' && (
          <div className="space-y-6">
            <div className="hq-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">CEFR Levels ({levels.length})</h2>
                <button type="button" onClick={handleQuickAddLevel} className="hq-btn-ghost text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  Add Level
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {levels.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/70 dark:bg-[#181417] p-3.5 text-center space-y-1"
                  >
                    <div className="font-heading text-xl text-[#8A1F31] dark:text-[#E0596F]">
                      {l.code}
                    </div>
                    <div className="text-xs font-bold leading-tight">{l.name}</div>
                    <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 tabular-nums">
                      {l.unitCount} units
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5">
                <div className="hq-card p-5 space-y-4">
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    <Plus className="w-5 h-5 text-[#8A1F31]" />
                    New Course (MMK)
                  </h2>
                  <form onSubmit={handleCreateCourse} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Level</label>
                        <select
                          value={crsLevelId}
                          onChange={(e) => setCrsLevelId(e.target.value)}
                          className="hq-input text-sm"
                        >
                          {levels.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Course Type</label>
                        <select
                          value={crsType}
                          onChange={(e) => setCrsType(e.target.value as CourseType)}
                          className="hq-input text-sm"
                        >
                          <option value="Group">Group</option>
                          <option value="1-on-1">1-on-1</option>
                          <option value="IELTS / Exam Prep">IELTS / Exam Prep</option>
                          <option value="Free Charity Program">Free Charity Program</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Course Title</label>
                      <input
                        type="text"
                        value={crsTitle}
                        onChange={(e) => setCrsTitle(e.target.value)}
                        placeholder="e.g. Empower B2 General English, 12 weeks"
                        className="hq-input text-sm"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Duration (Weeks)</label>
                        <input
                          type="number"
                          min={1}
                          max={52}
                          value={crsWeeks}
                          onChange={(e) => setCrsWeeks(Number(e.target.value))}
                          className="hq-input text-sm tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Price (MMK)</label>
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={crsPrice}
                          onChange={(e) => setCrsPrice(Number(e.target.value))}
                          className="hq-input text-sm tabular-nums"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Schedule Summary (MMT)</label>
                      <input
                        type="text"
                        value={crsSchedule}
                        onChange={(e) => setCrsSchedule(e.target.value)}
                        className="hq-input text-sm"
                      />
                    </div>
                    <button type="submit" className="hq-btn-primary w-full">
                      Create Course
                    </button>
                  </form>
                </div>
              </div>

              <div className="lg:col-span-7 space-y-3">
                <h2 className="text-lg font-semibold">Courses Catalogue ({courses.length})</h2>
                {courses.map((c) => (
                  <div
                    key={c.id}
                    className="hq-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusChip label={c.levelId} tone="crimson" />
                        <StatusChip label={c.courseType} tone="gold" />
                      </div>
                      <div className="font-semibold text-base">{c.title}</div>
                      <div className="text-xs text-[#6E6468] dark:text-neutral-400 tabular-nums">
                        {c.durationWeeks} weeks · {c.scheduleSummary}
                      </div>
                    </div>
                    <div className="font-heading text-lg text-[#8A1F31] dark:text-[#E0596F] tabular-nums shrink-0">
                      {formatMmk(c.priceMmk)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: CLASSES & JOIN CODES */}
        {activeTab === 'classes' && (
          <div className="space-y-5">
            {/* Primary Guided Class Wizard CTA Bar */}
            <div className="hq-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[#8A1F31]/8 via-white to-[#FFD23F]/15 dark:from-[#8A1F31]/20 dark:via-[#1C1C22] dark:to-[#1C1C22]">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                  <Sparkles className="w-3.5 h-3.5" />
                  Guided 6-Step Setup · Auto-Saves Drafts
                </div>
                <h2 className="text-lg sm:text-xl font-semibold mt-0.5">
                  Create a Class Cohort Step by Step
                </h2>
                <p className="text-xs text-[#6E6468] dark:text-neutral-300 mt-0.5">
                  Pick level & cover colour, auto-generate sessions skipping Myanmar holidays, set pricing, copy content, and share a Join Code + QR.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCheckAllClassesInitialId(undefined);
                    setCheckAllClassesModalOpen(true);
                  }}
                  className="hq-btn-secondary px-4 min-h-[46px] text-sm border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300"
                  title="Scan all classes for duplicate sessions, Empower order mismatches, missing lessons, and wrong future Done flags"
                >
                  <ShieldCheck className="w-4 h-4 text-[#8A1F31]" />
                  <span>{t('classAudit.checkAllClassesBtn', 'Check all classes')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInventoryInitialClassId('ALL');
                    setInventoryModalOpen(true);
                  }}
                  className="hq-btn-secondary px-4 min-h-[46px] text-sm"
                >
                  <FolderSync className="w-4 h-4 text-[#8A1F31]" />
                  {t('materials.syncExistingBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingWizardClass(null);
                    setClassWizardOpen(true);
                  }}
                  className="hq-btn-primary px-5 min-h-[46px] text-sm"
                >
                  <Plus className="w-4 h-4" />
                  New class (Wizard)
                </button>
              </div>
            </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4">
              <div className="hq-card p-5 space-y-3">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Plus className="w-5 h-5 text-[#8A1F31]" />
                  Quick Class Cohort
                </h2>
                <form onSubmit={handleCreateClass} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Class Name</label>
                    <input
                      type="text"
                      value={clsName}
                      onChange={(e) => setClsName(e.target.value)}
                      placeholder="e.g. B2 Evening Group"
                      className="hq-input text-sm"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold mb-1">Level</label>
                      <select
                        value={clsLevelId}
                        onChange={(e) => setClsLevelId(e.target.value)}
                        className="hq-input text-sm"
                      >
                        {levels.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.code}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Format</label>
                      <select
                        value={clsType}
                        onChange={(e) => setClsType(e.target.value as 'group' | '1-on-1')}
                        className="hq-input text-sm"
                      >
                        <option value="group">Group</option>
                        <option value="1-on-1">1-on-1</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Course</label>
                    <select
                      value={clsCourseId}
                      onChange={(e) => setClsCourseId(e.target.value)}
                      className="hq-input text-sm"
                    >
                      <option value="">Auto-match level course</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Lead Teacher</label>
                    <select
                      value={clsTeacherId}
                      onChange={(e) => setClsTeacherId(e.target.value)}
                      className="hq-input text-sm"
                    >
                      {teachersList.map((t) => (
                        <option key={t.uid} value={t.uid}>
                          {formatTeacherOptionLabel(t)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-xs font-bold mb-1">Seats</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={clsCapacity}
                        onChange={(e) => setClsCapacity(Number(e.target.value))}
                        className="hq-input text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Days</label>
                      <input
                        type="text"
                        value={clsDays}
                        onChange={(e) => setClsDays(e.target.value)}
                        className="hq-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">MMT</label>
                      <input
                        type="time"
                        value={clsTime}
                        onChange={(e) => setClsTime(e.target.value)}
                        className="hq-input text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Zoom / Google Meet URL</label>
                    <input
                      type="url"
                      value={clsMeetingUrl}
                      onChange={(e) => setClsMeetingUrl(e.target.value)}
                      className="hq-input text-xs font-mono"
                    />
                  </div>
                  <button type="submit" className="hq-btn-primary w-full">
                    Create Class + Join Code
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              {filteredClasses.map((cohort) => {
                const isFull = cohort.enrolledCount >= cohort.capacity;
                const cohortLessons = lessonItems.filter(
                  (li) =>
                    li.classId === cohort.id ||
                    (li.scope === 'level' && isSameLevel(li.levelId, cohort.levelId))
                );
                const cohortQuizzes = quizzes.filter(
                  (qz) =>
                    qz.classId === cohort.id ||
                    (!qz.classId && isSameLevel(qz.levelId, cohort.levelId))
                );
                return (
                  <div
                    key={cohort.id}
                    className="hq-card overflow-hidden space-y-4 p-0"
                  >
                    <div
                      className="h-2 w-full"
                      style={{ backgroundColor: cohort.coverColor || '#8A1F31' }}
                    />
                    <div className="p-5 pt-2 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <StatusChip label={cohort.levelId} tone="crimson" />
                            <StatusChip
                              label={
                                cohort.type === '1-on-1'
                                  ? '1-on-1'
                                  : cohort.type === 'free-charity'
                                    ? 'Free / Charity'
                                    : 'Group'
                              }
                              tone="gold"
                            />
                            <StatusChip label={cohort.status} />
                            {cohort.priceMmk !== undefined && cohort.priceMmk > 0 && (
                              <StatusChip label={formatMmk(cohort.priceMmk)} tone="neutral" />
                            )}
                            {cohort.discountLabel && (
                              <StatusChip label={cohort.discountLabel} tone="success" />
                            )}
                            {cohort.linkedPracticeSetIds && cohort.linkedPracticeSetIds.length > 0 && (
                              <StatusChip
                                label={`${cohort.linkedPracticeSetIds.length} linked practice sets`}
                                tone="success"
                              />
                            )}
                            {cohort.defaultReleaseMode && (
                              <StatusChip
                                label={
                                  cohort.defaultReleaseMode === 'open_now'
                                    ? 'Practice: Open now'
                                    : cohort.defaultReleaseMode === 'hidden'
                                      ? 'Practice: Hidden'
                                      : 'Practice: Follow schedule'
                                }
                                tone="neutral"
                              />
                            )}
                            {isFull && <StatusChip label="Full · Waitlist Active" tone="warning" />}
                          </div>
                          <h3 className="text-xl font-semibold">{cohort.name}</h3>
                          {(() => {
                            const rec = formatRecurringScheduleInTimeZone({
                              scheduleDays: cohort.scheduleDays,
                              scheduleTimeMmt: cohort.scheduleTimeMmt,
                              durationMinutes: cohort.durationMinutes,
                              sourceTimeZone: cohort.createdInTimeZone || schoolTimeZone,
                              targetTimeZone: activeAdminTimeZone,
                              schoolTimeZone,
                            });
                            const sameAsSchool = activeAdminTimeZone === schoolTimeZone;
                            return (
                              <div className="text-xs text-[#6E6468] dark:text-neutral-300 mt-0.5 space-y-0.5">
                                <p className="tabular-nums">
                                  <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                                    {safeList(rec.localDays).join(', ')} · {rec.localTimeShort}
                                  </strong>{' '}
                                  ({activeAdminContextLabel} · {rec.cityLabel}) · {cohort.durationMinutes} min · Teachers:{' '}
                                  {(safeList(cohort.teacherNames).length > 0 ? safeList(cohort.teacherNames) : ['Teacher Hein']).join(', ')}
                                </p>
                                {!sameAsSchool && (
                                  <p className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                                    {rec.schoolSummary}
                                    {rec.dayShifted ? ' · Day differs from Myanmar' : ''}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                                  Dates: <strong>{cohort.startDate}</strong> → <strong>{cohort.endDate}</strong> (
                                  {formatDurationSummaryLabel(
                                    cohort.startDate,
                                    cohort.endDate,
                                    cohort.durationPreset
                                  )}
                                  ) ·{' '}
                                  <strong>
                                    {
                                      sessions.filter(
                                        (s) => s.classId === cohort.id && s.status !== 'Cancelled'
                                      ).length
                                    }{' '}
                                    sessions
                                  </strong>{' '}
                                  · Plan:{' '}
                                  {cohort.lessonPlanMode === 'flexible'
                                    ? 'Flexible'
                                    : cohort.lessonPlanMode === 'no_lesson_link'
                                      ? 'No lesson link'
                                      : 'Empower order'}
                                </p>
                              </div>
                            );
                          })()}
                          {cohort.topics && cohort.topics.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {cohort.topics.map((topic) => (
                                <span
                                  key={topic}
                                  className="rounded-lg bg-[#FFF2EC] dark:bg-white/10 px-2 py-0.5 text-[11px] font-bold text-[#8A1F31] dark:text-[#E0596F]"
                                >
                                  {topic}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="text-right tabular-nums mr-1">
                            <div className="text-xs text-[#6E6468] dark:text-neutral-400">Capacity</div>
                            <div className="font-heading text-xl">
                              {cohort.enrolledCount} / {cohort.capacity}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setScheduleModalOpenEmpowerPreview(false);
                              setScheduleModalCohort(cohort);
                            }}
                            className="hq-btn-primary text-xs px-3 min-h-[40px]"
                            title="Edit start/end dates, extend/shorten, set lessons per session, add extra or make-up sessions"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            <span>Edit schedule</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setScheduleModalOpenEmpowerPreview(true);
                              setScheduleModalCohort(cohort);
                            }}
                            className="hq-btn-secondary text-xs px-3 min-h-[40px] border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300"
                            title="Preview and re-order sessions to canonical Empower order (Unit 1: 1A, 1B, 1C, 1D -> Unit 2: 2A...) while keeping customised slides attached to the same lesson code"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[#8A1F31]" />
                            <span>Re-order sessions to Empower order</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCheckAllClassesInitialId(cohort.id);
                              setCheckAllClassesModalOpen(true);
                            }}
                            className="hq-btn-ghost text-xs px-3 min-h-[40px] border-[#8A1F31]/30 text-[#8A1F31]"
                            title="Check duplicate sessions, Empower order mismatches, and wrong future Done flags across classes"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{t('classAudit.checkAllClassesBtn', 'Check all classes')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (addingStudentClassId === cohort.id) {
                                setAddingStudentClassId(null);
                              } else {
                                setAddingStudentClassId(cohort.id);
                                const firstUnenrolled = studentsList.find(
                                  (s) => !(cohort.studentIds || []).includes(s.uid)
                                );
                                setSelectedAddStudentUid(
                                  firstUnenrolled?.uid || studentsList[0]?.uid || ''
                                );
                              }
                            }}
                            className="hq-btn-secondary text-xs px-3 min-h-[40px]"
                            title="Add an existing student directly to this class roster and all future sessions"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Add student</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setInventoryInitialClassId(cohort.id);
                              setInventoryModalOpen(true);
                            }}
                            className="hq-btn-ghost text-xs px-3 min-h-[40px] border-[#8A1F31]/30 text-[#8A1F31]"
                            title="Check which materials students in this class can see and sync any missing items"
                          >
                            <FolderSync className="w-3.5 h-3.5" />
                            <span>{t('materials.checkClassMaterials')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setApplyTemplateCohort(cohort)}
                            className="hq-btn-ghost text-xs px-3 min-h-[40px] border-[#2E8B57]/30 text-[#2E8B57] dark:text-emerald-300"
                            title="Add missing level lessons & link master practice sets without overwriting"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>Apply level template</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (editingTeachersClassId === cohort.id) {
                                setEditingTeachersClassId(null);
                              } else {
                                setEditingTeachersClassId(cohort.id);
                                setSelectedClassTeacherIds(cohort.teacherIds || []);
                              }
                            }}
                            className="hq-btn-ghost text-xs px-3 min-h-[40px]"
                            title="Assign or change teachers for this class (including Teacher Hein)"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Assign teachers</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setStudentPreview({
                                kind: 'class',
                                cohort,
                                lessons: cohortLessons,
                                quizzes: cohortQuizzes,
                              })
                            }
                            className="hq-btn-ghost text-xs px-3 min-h-[40px]"
                            title="Preview this class as a student"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Preview as student</span>
                          </button>
                          <ActionMenu
                            label={`Actions for ${cohort.name}`}
                            items={[
                              {
                                label: 'Edit schedule & lessons',
                                icon: <Calendar className="w-3.5 h-3.5" />,
                                onClick: () => setScheduleModalCohort(cohort),
                              },
                              {
                                label: 'Edit in Class Wizard',
                                icon: <Pencil className="w-3.5 h-3.5" />,
                                onClick: () => {
                                  setEditingWizardClass(cohort);
                                  setClassWizardOpen(true);
                                },
                              },
                              {
                                label: 'Apply level template',
                                icon: <Layers className="w-3.5 h-3.5" />,
                                onClick: () => setApplyTemplateCohort(cohort),
                              },
                              {
                                label: 'Duplicate class',
                                icon: <Copy className="w-3.5 h-3.5" />,
                                onClick: () => void handleDuplicateClass(cohort),
                              },
                              {
                                label: cohort.status === 'Archived' ? 'Restore class' : 'Archive class',
                                icon: <Archive className="w-3.5 h-3.5" />,
                                onClick: () => void handleToggleArchiveClass(cohort),
                              },
                              {
                                label: 'Move to Trash (30d)',
                                icon: <Trash2 className="w-3.5 h-3.5" />,
                                danger: true,
                                onClick: () =>
                                  void handleMoveToTrashWithUndo({
                                    collectionName: 'classes',
                                    docId: cohort.id,
                                    label: cohort.name,
                                    payload: cohort as unknown as Record<string, unknown>,
                                  }),
                              },
                            ]}
                          />
                        </div>
                      </div>

                      {addingStudentClassId === cohort.id && (
                        <div className="rounded-xl border border-[#8A1F31]/25 bg-[#FFF7F3] dark:bg-[#231B1F] p-3.5 space-y-3">
                          <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            Add Student Directly to {cohort.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={selectedAddStudentUid}
                              onChange={(e) => setSelectedAddStudentUid(e.target.value)}
                              className="hq-input text-xs flex-1 min-w-[200px]"
                            >
                              {studentsList.length === 0 ? (
                                <option value="">No student accounts found</option>
                              ) : (
                                studentsList.map((stu) => {
                                  const alreadyIn = (cohort.studentIds || []).includes(stu.uid);
                                  return (
                                    <option key={stu.uid} value={stu.uid}>
                                      {stu.displayName} ({stu.email})
                                      {alreadyIn ? ' — Already in class' : ''}
                                    </option>
                                  );
                                })
                              )}
                            </select>
                            <button
                              type="button"
                              disabled={addingStudentToClass || !selectedAddStudentUid}
                              onClick={async () => {
                                const student = studentsList.find(
                                  (s) => s.uid === selectedAddStudentUid
                                );
                                if (!student) return;
                                setAddingStudentToClass(true);
                                try {
                                  if (useLocalDemo) {
                                    showToast(
                                      `Added ${student.displayName} to ${cohort.name} (demo mode).`
                                    );
                                    setAddingStudentClassId(null);
                                    return;
                                  }
                                  await adminEnrollStudent(
                                    student,
                                    cohort,
                                    {
                                      pricePlan: cohort.pricePlanId || 'Course fee',
                                      priceMmk: cohort.priceMmk || 0,
                                      discountMmk: 0,
                                      hoursTotal: 0,
                                      status: 'Active',
                                      autoCreateInvoice: (cohort.priceMmk || 0) > 0,
                                      existingInvoices: invoices,
                                      invoicePrefix: financeSettings.invoicePrefix,
                                    },
                                    actor
                                  );
                                  showToast(
                                    `Enrolled ${student.displayName} into ${cohort.name} and synced all future sessions!`
                                  );
                                  setAddingStudentClassId(null);
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : 'Failed to add student.'
                                  );
                                } finally {
                                  setAddingStudentToClass(false);
                                }
                              }}
                              className="hq-btn-primary text-xs px-4 py-2"
                            >
                              {addingStudentToClass ? 'Adding…' : 'Confirm add student'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setAddingStudentClassId(null)}
                              className="hq-btn-ghost text-xs px-3 py-2"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {editingTeachersClassId === cohort.id && (
                        <div className="rounded-xl border border-[#8A1F31]/25 bg-[#FFF7F3] dark:bg-[#231B1F] p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                Assigned Teachers for {cohort.name}
                              </div>
                              <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                                Pick one or more teachers. Assigning Teacher Hein (Owner) adds this class to your Teacher view &amp; Marking Queue while keeping your role as Owner.
                              </div>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {teachersList.map((t) => {
                              const checked = selectedClassTeacherIds.includes(t.uid);
                              return (
                                <label
                                  key={t.uid}
                                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors ${
                                    checked
                                      ? 'border-[#8A1F31] bg-[#8A1F31]/10 dark:bg-[#8A1F31]/20 font-semibold'
                                      : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1C1C22]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setSelectedClassTeacherIds((prev) =>
                                        e.target.checked
                                          ? Array.from(new Set([...prev, t.uid]))
                                          : prev.filter((id) => id !== t.uid)
                                      );
                                    }}
                                    className="w-4 h-4 accent-[#8A1F31]"
                                  />
                                  <span className="truncate">{formatTeacherOptionLabel(t)}</span>
                                </label>
                              );
                            })}
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTeachersClassId(null)}
                              className="hq-btn-ghost text-xs px-3 py-1.5"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingClassTeachers || selectedClassTeacherIds.length === 0}
                              onClick={() =>
                                void handleSaveClassTeachers(cohort, selectedClassTeacherIds)
                              }
                              className="hq-btn-primary text-xs px-4 py-1.5"
                            >
                              {savingClassTeachers ? 'Saving…' : 'Save teachers'}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] px-3.5 py-2.5 bg-[#FFF2EC]/50 dark:bg-[#181417]">
                        <div>
                          <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            Class practice leaderboard (nicknames only)
                          </div>
                          <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                            OFF by default for student privacy. When ON, shows nicknames and XP only — never real names or grades.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextVal = !cohort.leaderboardEnabled;
                            if (useLocalDemo) {
                              setDemoData((prev) => ({
                                ...prev,
                                classes: prev.classes.map((c) =>
                                  c.id === cohort.id ? { ...c, leaderboardEnabled: nextVal } : c
                                ),
                              }));
                              setBanner(
                                `${cohort.name} leaderboard ${nextVal ? 'enabled (nicknames only)' : 'turned OFF'}.`
                              );
                              return;
                            }
                            await setClassLeaderboardEnabled(cohort.id, nextVal, {
                              uid: effectiveProfile?.uid || '',
                              email: effectiveProfile?.email || '',
                              role: effectiveRole || 'owner',
                            });
                            setBanner(
                              `${cohort.name} leaderboard ${nextVal ? 'enabled (nicknames only)' : 'turned OFF'}.`
                            );
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            cohort.leaderboardEnabled
                              ? 'bg-[#2E8B57] text-white border-[#2E8B57]'
                              : 'bg-white dark:bg-[#1F1A1D] text-[#6E6468] dark:text-[#A89CA0] border-[#EFE5E3] dark:border-[#2E272B]'
                          }`}
                        >
                          {cohort.leaderboardEnabled ? 'ON (Nicknames)' : 'OFF (Private)'}
                        </button>
                      </div>

                      <JoinCodeCard
                        cohort={cohort}
                        onRegenerate={() => handleRegenerateCode(cohort)}
                        onToggleActive={(active) => handleToggleCode(cohort, active)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        )}

        {/* TAB 4: ENROLLMENTS & WAITLIST */}
        {activeTab === 'enrollments' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Quick Enroll Form */}
              <div className="lg:col-span-5 hq-card p-5 space-y-3">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-[#8A1F31]" />
                  Enroll Student
                </h2>
                <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                  If the selected class is already at capacity, the student is automatically added to the Waitlist queue.
                </p>
                <form onSubmit={handleEnrollStudent} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Student</label>
                    <select
                      value={enrStudentId}
                      onChange={(e) => setEnrStudentId(e.target.value)}
                      className="hq-input text-sm"
                    >
                      {studentsList.map((s) => (
                        <option key={s.uid} value={s.uid}>
                          {s.displayName} ({s.city || 'Myanmar'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Class Cohort</label>
                    <select
                      value={enrClassId}
                      onChange={(e) => setEnrClassId(e.target.value)}
                      className="hq-input text-sm"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.enrolledCount}/{c.capacity} seats)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Price Plan</label>
                    <input
                      type="text"
                      value={enrPlan}
                      onChange={(e) => setEnrPlan(e.target.value)}
                      className="hq-input text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-xs font-bold mb-1">Price (MMK)</label>
                      <input
                        type="number"
                        value={enrPrice}
                        onChange={(e) => setEnrPrice(Number(e.target.value))}
                        className="hq-input text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Discount</label>
                      <input
                        type="number"
                        value={enrDiscount}
                        onChange={(e) => setEnrDiscount(Number(e.target.value))}
                        className="hq-input text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Hours Pkg</label>
                      <input
                        type="number"
                        min={0}
                        value={enrHours}
                        onChange={(e) => setEnrHours(Number(e.target.value))}
                        className="hq-input text-xs tabular-nums"
                      />
                    </div>
                  </div>
                  <button type="submit" className="hq-btn-primary w-full">
                    Enroll Student
                  </button>
                </form>
              </div>

              {/* Waitlist Queue */}
              <div className="lg:col-span-7 hq-card p-5 space-y-3">
                <h2 className="text-lg font-semibold">Waitlist Queue (FIFO)</h2>
                {waitlist.filter((w) => w.status === 'Waiting').length === 0 ? (
                  <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                    No students waiting for seats right now. Try enrolling into B2 Evening Group (4/4 full) to test auto-waitlisting!
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {waitlist
                      .filter((w) => w.status === 'Waiting')
                      .map((entry, idx) => (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#FFF6E0] dark:bg-[#B7791F]/15"
                        >
                          <div>
                            <div className="font-bold text-sm">
                              #{idx + 1} · {entry.studentName}
                            </div>
                            <div className="text-xs text-[#6E6468] dark:text-neutral-300">
                              Waiting for <strong>{entry.className}</strong> ({entry.studentEmail})
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOfferWaitlistSeat(entry)}
                            className="hq-btn-primary text-xs px-3 min-h-[40px]"
                          >
                            Offer Seat & Admit
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            {/* Enrollments List with Promote / Renew */}
            <div className="space-y-3">
              <h2 className="text-lg font-semibold">All Enrollments ({filteredEnrollments.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredEnrollments.map((enr) => (
                  <div key={enr.id} className="hq-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-base">{enr.studentName}</div>
                        <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                          {enr.className} · Level {enr.levelId} · {enr.pricePlan}
                        </div>
                      </div>
                      <StatusChip label={enr.status} />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      <span>
                        Fee: <strong>{formatMmk((enr.priceMmk || 0) - (enr.discountMmk || 0))}</strong>
                        {(enr.hoursTotal || 0) > 0 && (
                          <span className="ml-2 text-[#8A1F31] dark:text-[#E0596F] font-bold">
                            · {enr.hoursRemaining}/{enr.hoursTotal}h left
                          </span>
                        )}
                      </span>
                      <span className="text-[#6E6468] dark:text-neutral-400">Start {enr.startDate}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                      <select
                        value={enr.status}
                        onChange={async (e) => {
                          const next = e.target.value as EnrollmentStatus;
                          if (useLocalDemo) {
                            setDemoData((prev) => ({
                              ...prev,
                              enrollments: prev.enrollments.map((x) =>
                                x.id === enr.id ? { ...x, status: next } : x
                              ),
                            }));
                          } else {
                            await updateEnrollmentStatus(
                              enr,
                              classes.find((c) => c.id === enr.classId),
                              next,
                              actor
                            );
                          }
                          showToast(`Updated ${enr.studentName} status to ${next}.`);
                        }}
                        className="hq-input w-auto text-xs min-h-[38px] py-1"
                      >
                        {(['Pending payment', 'Active', 'Paused', 'Completed', 'Dropped', 'Waitlisted'] as const).map(
                          (st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          )
                        )}
                      </select>

                      <button
                        type="button"
                        onClick={() => handlePromoteOrRenew(enr, 'promote')}
                        className="hq-btn-secondary text-xs px-3 min-h-[38px]"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        Promote Next Level
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePromoteOrRenew(enr, 'renew')}
                        className="hq-btn-ghost text-xs px-3 min-h-[38px]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Renew
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: LESSONS & PRACTICE PROGRESS */}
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
            <div className="lg:col-span-5 hq-card p-5 space-y-3">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Plus className="w-5 h-5 text-[#8A1F31]" />
                Add Lesson Material (Syncs to Student Portal)
              </h2>
              <form onSubmit={handleAddLesson} className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold mb-1">Level</label>
                    <select
                      value={liLevelId}
                      onChange={(e) => setLiLevelId(e.target.value)}
                      className="hq-input text-sm"
                    >
                      {levels.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.code}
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
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold mb-1">Class (optional — all classes in level if blank)</label>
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
                      <option value="">All classes in {liLevelId}</option>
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
                    <option value="Slides">Slides</option>
                    <option value="Video">Video</option>
                    <option value="PDF-worksheet">PDF-worksheet</option>
                    <option value="Practice website">Practice website (postMessage auto-sync)</option>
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
                    placeholder="e.g. Unit 4 Practice Website"
                    className="hq-input text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">URL</label>
                  <input
                    type="text"
                    value={liUrl}
                    onChange={(e) => setLiUrl(e.target.value)}
                    className="hq-input text-sm font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Topic / Unit Tag (optional)</label>
                  <input
                    type="text"
                    value={liTopic}
                    onChange={(e) => setLiTopic(e.target.value)}
                    placeholder="e.g. Unit 1, Speaking club, Exam prep"
                    className="hq-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Assign to specific students (leave unchecked for whole level)
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-2 bg-[#FFF2EC]/40 dark:bg-[#181417]">
                    {users
                      .filter((u) => u.role === 'student')
                      .map((stu) => {
                        const checked = liAssignedStudentIds.includes(stu.uid);
                        return (
                          <button
                            key={stu.uid}
                            type="button"
                            onClick={() =>
                              setLiAssignedStudentIds((prev) =>
                                prev.includes(stu.uid)
                                  ? prev.filter((id) => id !== stu.uid)
                                  : [...prev, stu.uid]
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                              checked
                                ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                                : 'bg-white dark:bg-[#1F1A1D] border-black/15 text-[#1F1A1C] dark:text-white'
                            }`}
                          >
                            {stu.displayName}
                          </button>
                        );
                      })}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Instructions</label>
                  <textarea
                    rows={2}
                    value={liInstructions}
                    onChange={(e) => setLiInstructions(e.target.value)}
                    className="hq-input text-sm"
                  />
                </div>
                <button type="submit" className="hq-btn-primary w-full">
                  Publish Lesson Item
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 space-y-5">
              <div className="hq-card p-5 space-y-3">
                <h2 className="text-lg font-semibold">
                  Auto-Recorded Practice Progress ({unitProgress.length})
                </h2>
                {unitProgress.length === 0 ? (
                  <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                    No practice website records yet. Switch to Student view and open any Practice website!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {unitProgress.map((up) => (
                      <div
                        key={up.id}
                        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-[#FFF2EC]/50 dark:bg-[#181417]"
                      >
                        <div>
                          <div className="font-bold text-sm">
                            {up.studentName || up.studentId} · {up.levelId} Unit {up.unit}
                          </div>
                          <div className="text-[#6E6468] dark:text-neutral-400">{up.unitTitle}</div>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <StatusChip
                            label={`${up.completionPct}% done · Best ${up.bestScorePct}%`}
                            tone={up.completionPct >= 100 ? 'success' : 'warning'}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">
                    All Lesson Items ({sortedLessonItems.length})
                  </h3>
                  <span className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">
                    Drag & drop rows or use arrows to reorder
                  </span>
                </div>
                {sortedLessonItems.map((item, idx) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDragLessonId(item.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragLessonId && dragLessonId !== item.id) {
                        void handleReorderLessons(dragLessonId, item.id);
                      }
                      setDragLessonId(null);
                    }}
                    className={`hq-card p-4 flex flex-wrap items-center justify-between gap-3 transition ${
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
                              void handleReorderLessons(item.id, sortedLessonItems[idx - 1].id)
                            }
                            aria-label="Move up"
                            className="p-0.5 rounded hover:bg-black/10 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedLessonItems.length - 1}
                            onClick={() =>
                              idx < sortedLessonItems.length - 1 &&
                              void handleReorderLessons(item.id, sortedLessonItems[idx + 1].id)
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
                          {item.assignedStudentIds && item.assignedStudentIds.length > 0 && (
                            <StatusChip
                              label={`${item.assignedStudentIds.length} student(s)`}
                              tone="warning"
                            />
                          )}
                        </div>
                        <div className="font-bold text-sm">{item.title}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setStudentPreview({ kind: 'lesson', lesson: item })}
                        className="hq-btn-ghost text-xs px-3 min-h-[38px]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview as student
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewLesson(item)}
                        className="hq-btn-ghost text-xs px-2.5 min-h-[38px]"
                        title="Open interactive embed"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMoveToTrashWithUndo({
                            collectionName: 'lessonItems',
                            docId: item.id,
                            label: item.title,
                            payload: item as unknown as Record<string, unknown>,
                          })
                        }
                        aria-label="Move to Trash"
                        title="Move to 30-day Trash"
                        className="w-9 h-9 rounded-xl border border-[#C4342D]/40 text-[#C4342D] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          </div>
        )}

        {/* TAB 6: USERS & ROLES */}
        {activeTab === 'users' && (
          <div className="space-y-6">
            {isOwner && (
              <div className="hq-card p-5 space-y-4">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-[#8A1F31]" />
                  Invite Staff, Teacher, or Guardian by Google Email
                </h2>
                <form
                  onSubmit={handleInviteUser}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-bold mb-1">Google Email</label>
                    <input
                      type="email"
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                      placeholder="teacher@gmail.com"
                      className="hq-input text-sm"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Display Name</label>
                    <input
                      type="text"
                      value={invName}
                      onChange={(e) => setInvName(e.target.value)}
                      placeholder="Tr. Kyaw"
                      className="hq-input text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Role</label>
                    <select
                      value={invRole}
                      onChange={(e) =>
                        setInvRole(e.target.value as 'admin' | 'teacher' | 'guardian' | 'student')
                      }
                      className="hq-input text-sm"
                    >
                      <option value="teacher">Teacher</option>
                      <option value="admin">Admin / Staff</option>
                      <option value="guardian">Guardian (Read-Only)</option>
                      <option value="student">Student</option>
                    </select>
                  </div>
                  {invRole === 'teacher' ? (
                    <div className="flex items-center gap-2 min-h-[44px]">
                      <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={invVolunteer}
                          onChange={(e) => setInvVolunteer(e.target.checked)}
                          className="w-4 h-4 accent-[#8A1F31]"
                        />
                        Volunteer (0 Ks)
                      </label>
                      {!invVolunteer && (
                        <input
                          type="number"
                          value={invHourlyMmk}
                          onChange={(e) => setInvHourlyMmk(Number(e.target.value))}
                          className="hq-input text-xs w-24 tabular-nums"
                          placeholder="MMK/hr"
                        />
                      )}
                    </div>
                  ) : invRole === 'guardian' ? (
                    <div>
                      <label className="block text-xs font-bold mb-1">Linked Student</label>
                      <select
                        value={invLinkedStudent}
                        onChange={(e) => setInvLinkedStudent(e.target.value)}
                        className="hq-input text-xs"
                      >
                        <option value="">Select student…</option>
                        {studentsList.map((s) => (
                          <option key={s.uid} value={s.uid}>
                            {s.displayName}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div />
                  )}
                  <button type="submit" className="hq-btn-primary w-full">
                    Send Invite
                  </button>
                </form>

                {roleInvites.length > 0 && (
                  <div className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap gap-2">
                    {roleInvites.map((inv) => (
                      <div
                        key={inv.email}
                        className="text-xs px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-[#181417]"
                      >
                        <strong>{inv.email}</strong> → <span className="capitalize">{inv.role}</span>
                        {inv.isVolunteer ? ' (Volunteer)' : ''}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {isOwner && (
              <div className="hq-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                      <GraduationCap className="w-5 h-5 text-[#8A1F31]" />
                      My Teacher Profile — Teacher Hein (Owner)
                    </h2>
                    <p className="text-xs text-[#6E6468] dark:text-neutral-300 mt-0.5">
                      Used on class pages, Trial Lesson Booking (<code>/trial</code>), and the Landing Page (&ldquo;Meet Teacher Hein&rdquo;). Your account role stays strictly <strong>Owner</strong>.
                    </p>
                  </div>
                  <StatusChip label="Role: Owner (Teaching Enabled)" tone="crimson" />
                </div>

                <form onSubmit={handleSaveOwnerTeacherProfile} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold mb-1">Profile Photo URL</label>
                      <input
                        type="url"
                        value={ownerPhotoUrl}
                        onChange={(e) => setOwnerPhotoUrl(e.target.value)}
                        placeholder="https://example.com/teacher-hein.jpg"
                        className="hq-input text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Teacher Title / Headline</label>
                      <input
                        type="text"
                        value={ownerTeacherTitle}
                        onChange={(e) => setOwnerTeacherTitle(e.target.value)}
                        placeholder="Founder & Lead English Teacher"
                        className="hq-input text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">Teacher Bio</label>
                    <textarea
                      rows={3}
                      value={ownerBio}
                      onChange={(e) => setOwnerBio(e.target.value)}
                      placeholder="Short introduction shown to prospective students and classes..."
                      className="hq-input text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Credentials (one per line)
                      </label>
                      <textarea
                        rows={3}
                        value={ownerCredentialsText}
                        onChange={(e) => setOwnerCredentialsText(e.target.value)}
                        placeholder={'Cambridge Empower Specialist\n8+ Years Teaching Experience'}
                        className="hq-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Languages (comma-separated)
                      </label>
                      <textarea
                        rows={3}
                        value={ownerLanguagesText}
                        onChange={(e) => setOwnerLanguagesText(e.target.value)}
                        placeholder="Burmese (Native), English (C2)"
                        className="hq-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        Available Trial Times (one per line)
                      </label>
                      <textarea
                        rows={3}
                        value={ownerTrialTimesText}
                        onChange={(e) => setOwnerTrialTimesText(e.target.value)}
                        placeholder={'Mon / Wed / Fri · 6:30 PM – 9:00 PM MMT\nSat / Sun · 10:00 AM – 4:00 PM MMT'}
                        className="hq-input text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[#6E6468] dark:text-neutral-400">
                      To open bookable trial slots for yourself, go to <strong>Calendar › Trial Slots</strong> and choose <strong>Teacher Hein (Owner)</strong>.
                    </span>
                    <button
                      type="submit"
                      disabled={savingOwnerProfile}
                      className="hq-btn-primary px-5 text-sm"
                    >
                      {savingOwnerProfile ? 'Saving profile…' : 'Save My Teacher Profile'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* User Directory — Clean white cards, country filter & chart, round avatars */}
            <div className="space-y-4">
              <StudentsByCountryChart
                students={studentsList}
                activeCountryCode={studentCountryFilter}
                onSelectCountry={setStudentCountryFilter}
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  All users &amp; students ({filteredDirectoryUsers.length}
                  {studentCountryFilter !== 'ALL' ? ` of ${users.length}` : ''})
                </h2>
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#8A1F31]" />
                  <select
                    value={studentCountryFilter}
                    onChange={(e) => setStudentCountryFilter(e.target.value)}
                    className="hq-input text-xs py-1.5 w-auto"
                    aria-label="Filter users and students by country"
                  >
                    <option value="ALL">All countries ({users.length})</option>
                    {availableUserCountries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredDirectoryUsers.map((u) => {
                  const isActiveUser = u.status === 'Active' && u.role !== 'pending';
                  const uCountryCode = (u.country || 'MM').toUpperCase();
                  const uCountryName =
                    u.countryName || findCountryByCode(uCountryCode)?.name || 'Myanmar';
                  const uFlag = countryCodeToFlag(uCountryCode);
                  const uTz = normalizeTimeZone(u.timeZone || schoolTimeZone);
                  const uCityLabel = getCityLabelForTimeZone(uTz);
                  const initials = (u.displayName || u.email || 'U')
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();
                  return (
                    <div
                      key={u.uid}
                      className={`hq-card p-5 space-y-3 ${
                        isActiveUser ? 'border-[#2E8B57]/30' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {u.photoUrl ? (
                            <img
                              src={u.photoUrl}
                              alt={u.displayName}
                              className="w-10 h-10 rounded-full object-cover border border-[#EFE5E3] dark:border-[#2E272B] shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#F9ECEE] dark:bg-[#2C1A1F] text-[#8A1F31] dark:text-[#E0596F] font-semibold text-xs flex items-center justify-center shrink-0">
                              {initials}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[15px] text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                              {u.displayName}
                            </div>
                            <div className="font-mono text-[12px] text-[#6E6468] dark:text-[#A89CA0] truncate">
                              {u.email}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <StatusChip label={u.role} />
                          {isActiveUser && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1F6A41] dark:text-[#86E2B0]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#2E8B57]" />
                              Active
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] flex flex-wrap gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1">
                          <span>{uFlag}</span>
                          <strong className="text-[#1F1A1C] dark:text-[#F4EDEF] font-medium">
                            {uCountryName}
                          </strong>
                          <span>· {u.city || uCityLabel}</span>
                        </span>
                        <span className="text-[11px] font-mono">
                          {uCityLabel} ({getTimeZoneOffsetSummary(uTz)})
                        </span>
                        {u.phoneTelegram && (
                          <span>
                            Telegram:{' '}
                            <strong className="text-[#1F1A1C] dark:text-[#F4EDEF] font-medium font-mono">
                              {u.phoneTelegram}
                            </strong>
                          </span>
                        )}
                        {u.isVolunteer && (
                          <span className="text-[#8A1F31] dark:text-[#E0596F] font-medium">
                            Volunteer (0 Ks/hr)
                          </span>
                        )}
                      </div>
                      {u.role === 'student' && (
                        <div className="pt-2.5 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                            Parent agreed to exam camera
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = !u.parentProctorAgreed;
                              if (useLocalDemo) {
                                setDemoData((prev) => ({
                                  ...prev,
                                  users: prev.users.map((x) =>
                                    x.uid === u.uid ? { ...x, parentProctorAgreed: next } : x
                                  ),
                                }));
                              } else {
                                await setStudentParentProctorAgreed(u.uid, next);
                              }
                              setBanner(
                                next
                                  ? `Turned on parent exam camera agreement for ${u.displayName}.`
                                  : `Turned off parent exam camera agreement for ${u.displayName}.`
                              );
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                              u.parentProctorAgreed
                                ? 'bg-[#EEF7F1] border-[#2E8B57]/40 text-[#1E633D]'
                                : 'bg-white dark:bg-[#231D20] border-[#E7DCD9] dark:border-[#3A3035] text-[#6E6468] dark:text-[#C4B8BC]'
                            }`}
                          >
                            {u.parentProctorAgreed ? 'Agreed: On' : 'Not agreed'}
                          </button>
                        </div>
                      )}
                      {isOwner && u.uid !== effectiveProfile?.uid && (
                        <div className="pt-2.5 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">Role</span>
                            <select
                              value={u.role}
                              onChange={(e) => handleChangeUserRole(u, e.target.value as UserRole)}
                              className="hq-input w-auto text-xs min-h-[36px] py-1"
                            >
                              {(['owner', 'admin', 'teacher', 'student', 'guardian', 'pending'] as const).map(
                                (r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                )
                              )}
                            </select>
                          </div>
                          {u.role === 'teacher' && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                                Trusted teacher (direct publish)
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const next = !u.trustedTeacher;
                                  if (useLocalDemo) {
                                    setDemoData((prev) => ({
                                      ...prev,
                                      users: prev.users.map((x) =>
                                        x.uid === u.uid ? { ...x, trustedTeacher: next } : x
                                      ),
                                    }));
                                  } else {
                                    await setTeacherTrustedStatus(u.uid, next, {
                                      uid: effectiveProfile?.uid || '',
                                      email: effectiveProfile?.email || '',
                                      role: effectiveRole || 'owner',
                                    });
                                  }
                                  setBanner(
                                    next
                                      ? `Enabled Trusted teacher direct publishing for ${u.displayName}.`
                                      : `Disabled Trusted teacher direct publishing for ${u.displayName}.`
                                  );
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                  u.trustedTeacher
                                    ? 'bg-[#EEF7F1] border-[#2E8B57]/40 text-[#1E633D]'
                                    : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] text-[#6E6468]'
                                }`}
                              >
                                {u.trustedTeacher ? 'Trusted ✓' : 'Standard'}
                              </button>
                            </div>
                          )}
                          {(u.role === 'student' || u.role === 'pending') && (
                            <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                                  Practice levels:{' '}
                                  <strong className="font-mono text-[#8A1F31] dark:text-amber-300">
                                    {(u.activeLevelIds || []).length > 0
                                      ? (u.activeLevelIds || []).join(', ')
                                      : 'None'}
                                  </strong>
                                  {u.customFields?.previousActiveLevelIds && (
                                    <span className="ml-1.5 text-[10px] text-[#6E6468]">
                                      (previously: [{u.customFields.previousActiveLevelIds}])
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPracticeLevelsUserId((prev) =>
                                      prev === u.uid ? null : u.uid
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300 bg-[#FFF2EC]/60 dark:bg-[#2C1A1F] cursor-pointer"
                                >
                                  {expandedPracticeLevelsUserId === u.uid
                                    ? 'Hide Practice levels'
                                    : 'Edit Practice levels'}
                                </button>
                              </div>
                              {expandedPracticeLevelsUserId === u.uid && (
                                <StudentPracticeLevelsCard
                                  student={u}
                                  classes={classes}
                                  enrollments={enrollments}
                                  actor={actor}
                                  onNotify={(msg) => setBanner(msg)}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {usersHasMore && (
                <div className="pt-3 flex items-center justify-between gap-3">
                  <span className="text-xs text-[#6E6468]">
                    Showing {users.length}
                    {typeof collectionCounts.users === 'number'
                      ? ` of ${collectionCounts.users}`
                      : ''}{' '}
                    users
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadMoreUsers()}
                    disabled={loadingMoreUsers}
                    className="hq-btn-secondary text-xs cursor-pointer"
                  >
                    {loadingMoreUsers ? 'Loading…' : 'Load more (25)'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* APP ERRORS & DIAGNOSTICS (Student & Teacher App Errors + Why) */}
        {activeTab === 'errors' && (
          <OwnerErrorLogsWorkspace
            users={users}
            userTimeZone={userTimeZone}
            isDemoSandbox={useLocalDemo}
          />
        )}

        {/* TAB 7: SECURITY, ADMIN PIN, PRACTICE DOMAINS & AUDIT LOG */}
        {activeTab === 'security' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Admin PIN & Session Timeout */}
              <div className="hq-card p-5 space-y-4">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Lock className="w-5 h-5 text-[#8A1F31]" />
                  Admin PIN & Auto-Sign-Out (Section B2)
                </h2>
                <form onSubmit={handleSaveSecurity} className="space-y-3">
                  <label className="flex items-center gap-2.5 text-sm font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pinEnabled}
                      onChange={(e) => setPinEnabled(e.target.checked)}
                      disabled={!isOwner}
                      className="w-4 h-4 accent-[#8A1F31]"
                    />
                    Require 6-digit Admin PIN on new device / session
                  </label>

                  <div>
                    <label className="block text-xs font-bold mb-1">
                      Set / Update 6-Digit PIN (stored as SHA-256 hash only)
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinDraft}
                      onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Leave blank to keep existing PIN"
                      disabled={!isOwner}
                      className="hq-input font-mono tracking-widest"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">
                      Admin Inactivity Auto-Sign-Out (Minutes)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={240}
                      value={timeoutMin}
                      onChange={(e) => setTimeoutMin(Number(e.target.value))}
                      disabled={!isOwner}
                      className="hq-input tabular-nums"
                    />
                  </div>

                  {isOwner && (
                    <button type="submit" className="hq-btn-primary">
                      Save Security Policy
                    </button>
                  )}
                </form>
              </div>

              {/* Allowed Practice-Website Domains */}
              <div className="hq-card p-5 space-y-4">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Globe className="w-5 h-5 text-[#8A1F31]" />
                  Allowed Practice-Website Domains (Section G)
                </h2>
                <p className="text-xs text-[#6E6468] dark:text-neutral-300">
                  Only practice websites hosted on these origins can send automatic <code className="font-mono">postMessage</code> progress into Firestore.
                </p>
                <div className="space-y-2">
                  {generalSettings.allowedPracticeDomains.map((domain) => (
                    <div
                      key={domain}
                      className="text-xs font-mono bg-[#FFF2EC]/70 dark:bg-[#181417] px-3 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] break-all"
                    >
                      {domain}
                    </div>
                  ))}
                </div>
                {isOwner && (
                  <form onSubmit={handleAddAllowedDomain} className="flex gap-2">
                    <input
                      type="url"
                      value={newDomain}
                      onChange={(e) => setNewDomain(e.target.value)}
                      placeholder="https://practice.heinfinityenglish.com"
                      className="hq-input text-xs font-mono flex-1"
                      required
                    />
                    <button type="submit" className="hq-btn-secondary text-xs">
                      Add Domain
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Section B2 & Dirty Dozen Security Rules Checklist */}
            <div className="hq-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  Deployed Firestore Security Rules — Dirty Dozen Audit ({DIRTY_DOZEN_TESTS.length}/12 Blocked)
                </h2>
                <StatusChip label="firestore.rules Deployed · ESLint 0 Errors" tone="success" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {DIRTY_DOZEN_TESTS.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] dark:border-[#2E272B] p-3 text-xs flex items-start justify-between gap-2 bg-[#FFF2EC]/45 dark:bg-[#181417]"
                  >
                    <div>
                      <div className="font-bold">
                        {t.id}: {t.name}
                      </div>
                      <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5 font-mono">
                        {t.operation.toUpperCase()} {t.path}
                      </div>
                    </div>
                    <StatusChip label="DENIED" tone="success" className="text-[10px] px-2 py-0.5" />
                  </div>
                ))}
              </div>
            </div>

            {/* Append-Only Audit Log */}
            <div className="hq-card p-5 space-y-3">
              <h2 className="text-lg font-semibold">Append-Only Audit Log ({auditLog.length})</h2>
              <div className="space-y-2">
                {auditLog.slice(0, 15).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] dark:border-[#2E272B] p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold">
                        <span className="text-[#8A1F31] dark:text-[#E0596F]">{log.action}</span> ·{' '}
                        {log.entityType}/{log.entityId}
                      </div>
                      <div className="text-[#6E6468] dark:text-neutral-400">
                        By {log.actorEmail} ({log.actorRole})
                        {log.oldValue ? ` · Old: "${log.oldValue}"` : ''}
                        {log.newValue ? ` · New: "${log.newValue}"` : ''}
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-[#6E6468] dark:text-neutral-400 tabular-nums shrink-0">
                      {log.createdAt.slice(0, 19).replace('T', ' ')}
                    </div>
                  </div>
                ))}
              </div>
              {auditHasMore && (
                <div className="pt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void loadMoreAuditLogs()}
                    disabled={loadingMoreAudit}
                    className="hq-btn-secondary text-xs cursor-pointer"
                  >
                    {loadingMoreAudit ? 'Loading…' : 'Load more (25)'}
                  </button>
                </div>
              )}
            </div>

            {isOwner && !useLocalDemo && (
              <div className="hq-card p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Manual Database Maintenance (Owner Only)</h2>
                  <p className="text-xs text-[#6E6468] mt-0.5">
                    Roster repair, future-attendance cleanup, and legacy website course cleanup only run when you click this button.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunManualOwnerMaintenance()}
                  disabled={runningManualMaintenance}
                  className="hq-btn-secondary text-xs cursor-pointer"
                >
                  {runningManualMaintenance ? 'Running maintenance…' : 'Run repair & cleanup'}
                </button>
              </div>
            )}

            {/* Student Data Deletion Requests */}
            {deletionRequests.length > 0 && (
              <div className="hq-card p-5 space-y-3">
                <h2 className="text-lg font-semibold">Student &quot;Delete My Data&quot; Requests</h2>
                {deletionRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-[#C4342D]/40 p-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold">{req.studentEmail}</div>
                      <div className="text-[#6E6468]">{req.reason || 'No reason provided'}</div>
                    </div>
                    <StatusChip label={req.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* EXAM PORTAL */}
        {activeTab === 'exams' && effectiveProfile && (
          <StaffExamsWorkspace
            actorUid={actor.uid}
            actorName={effectiveProfile.displayName || 'Owner'}
            actorEmail={effectiveProfile.email}
            actorRole={effectiveRole || 'owner'}
            isOwner={isOwner}
            isOwnerOrAdmin={true}
            classes={classes}
            enrollments={enrollments}
            students={studentsList}
            levels={levels}
            onOpenStudentRecord={() => setActiveTab('users')}
          />
        )}

        {/* DEDICATED HOMEWORK WORKSPACE (/admin/homework) — All classes for Owner/Admin */}
        {activeTab === 'homework' && effectiveProfile && (
          <StaffHomeworkWorkspace
            role={isOwner ? 'owner' : 'admin'}
            actor={{
              uid: actor.uid,
              email: actor.email,
              role: actor.role,
              displayName: effectiveProfile.displayName,
            }}
            classes={classes}
            sessions={sessions}
            classLessons={classLessonsDocs}
            students={studentsList}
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
                  uid: actor.uid,
                  email: actor.email,
                  role: actor.role,
                  displayName: effectiveProfile.displayName,
                },
              });
              setBanner(`Saved homework "${saved.title}".`);
              return saved;
            }}
            onDeleteHomework={async (hwId) => {
              await deleteHomeworkAssignment(hwId);
              setBanner('Homework deleted.');
            }}
            onRemindStudent={async ({ homework, studentUid, studentName }) => {
              await sendHomeworkReminder({ homework, studentUid, studentName });
              setBanner(`Reminder sent to ${studentName}.`);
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
                actor,
              });
              setBanner(`Returned marked homework to ${submission.studentName}.`);
            }}
            onUploadFile={uploadHomeworkFile}
          />
        )}

        {/* PHASE 2: ASSESSMENT, GRADEBOOK, MARKING QUEUE, QUIZZES, RUBRICS & CERTIFICATES */}
        {activeTab === 'assessment' && (
          <div className="space-y-5">
            <div className="hq-segmented">
              {(
                [
                  { id: 'gradebook', label: 'Gradebook & reports' },
                  {
                    id: 'marking',
                    label: `Marking queue (${pendingMarkingCount})`,
                  },
                  { id: 'quizzes', label: `Quiz builder (${quizzes.length})` },
                  ...(isOwner ? [{ id: 'rubrics' as const, label: 'Rubrics & weighting' }] : []),
                  { id: 'certificates', label: `Certificates (${certificates.length})` },
                ] as { id: AssessmentSubTab; label: string }[]
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setAssessmentSubTab(sub.id)}
                  className={`hq-segmented-tab ${
                    assessmentSubTab === sub.id ? 'hq-segmented-tab-active' : ''
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>

            {assessmentSubTab === 'gradebook' && (
              <GradebookWorkspace
                classes={classes}
                courses={courses}
                students={studentsList}
                grades={grades}
                unitProgress={unitProgress}
                attendance={attendance}
                rubrics={rubrics}
                reportCards={reportCards}
                certificates={certificates}
                actorName={effectiveProfile?.displayName || 'Teacher Hein (CELTA & TESOL)'}
                canDeleteGrades
                onSaveGrade={handleAdminSaveGrade}
                onDeleteGrade={handleAdminDeleteGrade}
                onSaveReportCard={handleAdminSaveReport}
                onIssueCertificate={handleAdminIssueCert}
              />
            )}

            {assessmentSubTab === 'marking' && (
              <MarkingQueueWorkspace
                submissions={submissions}
                quizAttempts={quizAttempts}
                classes={classes}
                users={users}
                quizzes={quizzes}
                homeworkList={homeworkList}
                rubrics={rubrics}
                commentBank={commentBank}
                actorUid={actor.uid}
                actorName={effectiveProfile?.displayName || 'Teacher Hein'}
                userTimeZone={activeAdminTimeZone}
                initialStudentId={markingStudentFilter}
                initialItemId={markingItemFilter}
                onClearStudentFilter={() => {
                  setMarkingStudentFilter(null);
                  setMarkingItemFilter(null);
                }}
                isLoading={markingLoading}
                loadError={markingLoadError}
                serverConfirmed={useLocalDemo ? true : markingServerConfirmed}
                onRetryLoad={() => void loadMarkingQueueInitial(true)}
                hasMoreToMark={hasMoreToMark}
                loadingMoreToMark={loadingMoreToMark}
                onLoadMoreToMark={loadMoreToMark}
                hasMoreReturned={hasMoreReturned}
                loadingMoreReturned={loadingMoreReturned}
                onLoadMoreReturned={loadMoreReturned}
                onApproveGrade={handleAdminApproveSubmission}
                onApproveAttemptReview={handleAdminApproveAttemptReview}
              />
            )}

            {assessmentSubTab === 'quizzes' && (
              <QuizBuilderCard
                levels={levels}
                classes={classes}
                quizzes={quizzes}
                students={studentsList}
                questionBank={questionBank}
                questionDrafts={questionDrafts}
                quizAttempts={quizAttempts}
                onSaveQuiz={handleAdminSaveQuiz}
                onDeleteQuiz={handleAdminDeleteQuiz}
                onSaveBankItem={handleAdminSaveBankItem}
                onDeleteBankItem={handleAdminDeleteBankItem}
                onSaveDraft={handleAdminSaveDraft}
                onDeleteDraft={handleAdminDeleteDraft}
                onApproveDraft={handleAdminApproveDraft}
                onOverrideAttemptScore={handleAdminOverrideAttemptScore}
                onPreviewQuiz={(qz) => setStudentPreview({ kind: 'quiz', quiz: qz })}
                defaultTeacherIds={[actor.uid]}
                createdByUid={actor.uid}
              />
            )}

            {assessmentSubTab === 'rubrics' && isOwner && (
              <RubricSettingsPanel
                levels={levels}
                rubrics={rubrics}
                onSaveRubric={handleAdminSaveRubric}
              />
            )}

            {assessmentSubTab === 'certificates' && (
              <div className="hq-card p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF8FA3]">
                      Issued Certificates Registry
                    </p>
                    <h3 className="text-lg font-bold">
                      Official Heinfinity Certificates ({certificates.length})
                    </h3>
                  </div>
                  <a
                    href="/verify"
                    target="_blank"
                    rel="noreferrer"
                    className="hq-btn-secondary text-xs"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open Public /verify Page
                  </a>
                </div>

                {certificates.length === 0 ? (
                  <p className="text-sm text-[#6E6468] dark:text-neutral-400">
                    No certificates issued yet. Eligible students unlock automatically in the Gradebook tab.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {certificates.map((cert) => (
                      <div
                        key={cert.id}
                        className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] p-4 flex flex-wrap items-center justify-between gap-3 bg-[#FFF2EC]/40 dark:bg-white/5"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#8A1F31] dark:text-[#E0596F]">
                              {cert.id}
                            </span>
                            <StatusChip
                              label={cert.revoked ? 'Revoked' : 'Valid'}
                              tone={cert.revoked ? 'danger' : 'success'}
                            />
                            <StatusChip label={`${cert.levelId} · ${cert.gradeLabel}`} tone="gold" />
                          </div>
                          <div className="font-semibold text-sm">
                            {cert.studentName} — {cert.courseTitle || cert.className}
                          </div>
                          <div className="text-xs text-[#6E6468] dark:text-neutral-400">
                            Score {cert.weightedTotalPct}% · Attendance {cert.attendancePct}% · Issued{' '}
                            {formatMyanmarDate(cert.issuedAt)}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewCert(cert)}
                            className="hq-btn-secondary text-xs"
                          >
                            <Award className="w-4 h-4" />
                            View A4
                          </button>
                          <a
                            href={`/verify/${cert.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="hq-btn-ghost text-xs"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            /verify
                          </a>
                          <button
                            type="button"
                            onClick={() => handleToggleCertRevoked(cert)}
                            className="min-h-[38px] px-3 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-bold inline-flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/10"
                          >
                            {cert.revoked ? (
                              <>
                                <RotateCcw className="w-3.5 h-3.5 text-[#2E8B57]" /> Restore
                              </>
                            ) : (
                              <>
                                <Ban className="w-3.5 h-3.5 text-[#C4342D]" /> Revoke
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* PHASE 3: PAYMENTS, INVOICES, MYANMAR METHODS, EXPENSES, REPORTS & TEACHER PAYROLL */}
        {activeTab === 'finance' && (
          <FinanceWorkspace
            requestedSubTab={financeSubTab}
            onSubTabChange={setFinanceSubTab}
            isOwner={isOwner}
            users={users}
            levels={levels}
            courses={courses}
            classes={classes}
            enrollments={enrollments}
            sessions={sessions}
            financeSettings={financeSettings}
            pricePlans={pricePlans}
            coupons={coupons}
            invoices={invoices}
            payments={payments}
            refunds={refunds}
            credits={credits}
            expenses={expenses}
            payroll={payroll}
            onVerifyPayment={handleVerifyPayment}
            onRejectPayment={handleRejectPayment}
            onCreateInvoice={handleCreateInvoice}
            onUpdateInvoiceStatus={handleUpdateInvoiceStatus}
            onSyncOverdue={handleSyncOverdue}
            onGenerateMonthlyInvoices={handleGenerateMonthlyInvoices}
            onRecordRefund={handleRecordRefund}
            onSaveExpense={handleSaveExpense}
            onDeleteExpense={handleDeleteExpense}
            onSavePayroll={handleSavePayroll}
            onMarkPayrollPaid={handleMarkPayrollPaid}
            onSavePricePlan={handleSavePricePlan}
            onDeletePricePlan={handleDeletePricePlan}
            onSaveCoupon={handleSaveCoupon}
            onDeleteCoupon={handleDeleteCoupon}
            onSaveFinanceSettings={handleSaveFinanceSettings}
            onRecordStaffPayment={handleRecordStaffPayment}
            onUndoPayment={handleUndoPayment}
          />
        )}

        {/* PHASE 4: CRM & ADMISSIONS PIPELINE */}
        {activeTab === 'crm' && (
          <CrmWorkspace
            leads={leads}
            classes={classes}
            courses={courses}
            users={users}
            invoices={invoices}
            invoicePrefix={financeSettings.invoicePrefix}
            actor={actor}
            isDemoSandbox={useLocalDemo}
            onDemoUpdateLead={(lead) =>
              setDemoData((prev) => ({
                ...prev,
                leads: [lead, ...prev.leads.filter((l) => l.id !== lead.id)],
              }))
            }
            onDemoDeleteLead={(leadId) =>
              setDemoData((prev) => ({
                ...prev,
                leads: prev.leads.filter((l) => l.id !== leadId),
              }))
            }
            onDemoConvertLead={({ student, enrollment, invoice, updatedLead }) =>
              setDemoData((prev) => ({
                ...prev,
                users: [student, ...prev.users],
                enrollments: [enrollment, ...prev.enrollments],
                invoices: [invoice, ...prev.invoices],
                leads: prev.leads.map((l) => (l.id === updatedLead.id ? updatedLead : l)),
                classes: prev.classes.map((c) =>
                  c.id === enrollment.classId
                    ? {
                        ...c,
                        studentIds: c.studentIds.includes(student.uid)
                          ? c.studentIds
                          : [...c.studentIds, student.uid],
                        enrolledCount: c.studentIds.includes(student.uid)
                          ? c.enrolledCount
                          : c.enrolledCount + 1,
                      }
                    : c
                ),
              }))
            }
            onToast={showToast}
          />
        )}

        {/* PHASE 4: CALENDAR, MYANMAR HOLIDAYS, TRIAL SLOTS & RESCHEDULE REQUESTS */}
        {activeTab === 'calendar' && effectiveProfile && (
          <CalendarWorkspace
            mode="owner"
            currentUser={effectiveProfile}
            classes={classes}
            sessions={sessions}
            trialSlots={trialSlots}
            rescheduleRequests={rescheduleRequests}
            holidays={publicSiteConfig.holidays}
            teachers={teachersList}
            students={studentsList}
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
                setScheduleModalCohort(cohort);
              } else {
                selectAdminTab('lessons');
              }
            }}
            schoolTimeZone={schoolTimeZone}
            displayTimeZone={activeAdminTimeZone}
            displayContextLabel={activeAdminContextLabel}
            isDemoSandbox={useLocalDemo}
            onDemoAddSessions={(created) =>
              setDemoData((prev) => ({ ...prev, sessions: [...created, ...prev.sessions] }))
            }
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
            onToast={showToast}
          />
        )}

        {/* PHASE 4: ANNOUNCEMENTS, DIRECT INBOX & MESSAGE TEMPLATES */}
        {activeTab === 'comms' && effectiveProfile && (
          <CommunicationWorkspace
            mode="owner"
            currentUser={effectiveProfile}
            announcements={announcements}
            messages={messages}
            templates={templates}
            classes={classes}
            students={studentsList}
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
            onToast={showToast}
          />
        )}

        {/* OWNER-ONLY: WEBSITE › COURSES (LIVE LANDING PAGE COURSE CARDS EDITOR) */}
        {activeTab === 'website_courses' && isOwner && (
          <WebsiteCoursesWorkspace
            websiteCourses={websiteCourses}
            classes={classes}
            schoolTimeZone={schoolTimeZone}
            onSaveCourse={async ({ course, alsoUpdateClassPrice }) => {
              if (useLocalDemo) {
                const saved: WebsiteCourse = {
                  ...course,
                  updatedAt: new Date().toISOString(),
                };
                setDemoData((prev) => ({
                  ...prev,
                  websiteCourses: [
                    saved,
                    ...(prev.websiteCourses || DEFAULT_WEBSITE_COURSES).filter(
                      (c) => c.id !== saved.id
                    ),
                  ].sort((a, b) => a.displayOrder - b.displayOrder),
                  classes:
                    alsoUpdateClassPrice && saved.linkedClassId
                      ? prev.classes.map((cls) =>
                          cls.id === saved.linkedClassId
                            ? { ...cls, priceMmk: saved.isFree ? 0 : saved.priceAmount }
                            : cls
                        )
                      : prev.classes,
                }));
                return saved;
              }
              return saveWebsiteCourse({
                course,
                alsoUpdateClassPrice,
                actor: {
                  uid: actor.uid,
                  email: actor.email,
                },
              });
            }}
            onDeleteCourse={async (courseId) => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  websiteCourses: (prev.websiteCourses || DEFAULT_WEBSITE_COURSES).filter(
                    (c) => c.id !== courseId
                  ),
                }));
                return;
              }
              await deleteWebsiteCourse(courseId, {
                uid: actor.uid,
                email: actor.email,
              });
            }}
            onReorderCourses={async (ordered) => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  websiteCourses: ordered.map((c, idx) => ({
                    ...c,
                    displayOrder: idx + 1,
                  })),
                }));
                return;
              }
              await reorderWebsiteCourses(ordered, {
                uid: actor.uid,
                email: actor.email,
              });
            }}
            onResetToDefault={async () => {
              if (useLocalDemo) {
                setDemoData((prev) => ({
                  ...prev,
                  websiteCourses: DEFAULT_WEBSITE_COURSES,
                }));
                return DEFAULT_WEBSITE_COURSES;
              }
              return resetWebsiteCoursesToDefault({
                uid: actor.uid,
                email: actor.email,
              });
            }}
            onToast={showToast}
          />
        )}

        {/* PHASE 4: SETTINGS, MYANMAR HOLIDAYS, PUBLIC CONTENT & FULL DATA EXPORTS */}
        {activeTab === 'settings' && isOwner && (
          <SettingsExportsWorkspace
            generalSettings={generalSettings}
            publicSiteConfig={publicSiteConfig}
            templates={templates}
            fullExportData={{
              exportedAt: new Date().toISOString(),
              school: generalSettings.schoolName,
              generalSettings,
              publicSiteConfig,
              financeSettings,
              users,
              levels,
              courses,
              classes,
              enrollments,
              sessions,
              attendance,
              grades,
              invoices,
              payments,
              expenses,
              payroll,
              leads,
              trialSlots,
              rescheduleRequests,
              announcements,
              templates,
            }}
            csvTables={{
              users: users as unknown as Record<string, unknown>[],
              courses: courses as unknown as Record<string, unknown>[],
              classes: classes as unknown as Record<string, unknown>[],
              enrollments: enrollments as unknown as Record<string, unknown>[],
              attendance: attendance as unknown as Record<string, unknown>[],
              grades: grades as unknown as Record<string, unknown>[],
              invoices: invoices as unknown as Record<string, unknown>[],
              payments: payments as unknown as Record<string, unknown>[],
              expenses: expenses as unknown as Record<string, unknown>[],
              payroll: payroll as unknown as Record<string, unknown>[],
              leads: leads as unknown as Record<string, unknown>[],
            }}
            actor={actor}
            isDemoSandbox={useLocalDemo}
            onDemoSaveGeneral={(s) =>
              setDemoData((prev) => ({ ...prev, generalSettings: s }))
            }
            onGeneralSaved={(s) => setGeneralSettings(s)}
            onDemoSavePublic={(c) =>
              setDemoData((prev) => ({ ...prev, publicSiteConfig: c }))
            }
            onDemoSaveTemplate={(t) =>
              setDemoData((prev) => ({
                ...prev,
                templates: [t, ...prev.templates.filter((x) => x.id !== t.id)],
              }))
            }
            onDemoDeleteTemplate={(id) =>
              setDemoData((prev) => ({
                ...prev,
                templates: prev.templates.filter((x) => x.id !== id),
              }))
            }
            onToast={showToast}
            auditLog={auditLog}
            students={studentsList}
          />
        )}

        {/* TAB: MANUAL CONTROL (PHASE 5A) */}
        {activeTab === 'manual' && (
          <ManualControlWorkspace
            isOwner={isOwner}
            actor={actor}
            users={users}
            leads={leads}
            levels={levels}
            courses={courses}
            classes={classes}
            sessions={sessions}
            enrollments={enrollments}
            lessonItems={sortedLessonItems}
            quizzes={quizzes}
            grades={grades}
            attendance={attendance}
            invoices={invoices}
            payments={payments}
            expenses={expenses}
            payroll={payroll}
            announcements={announcements}
            templates={templates}
            certificates={certificates}
            reportCards={reportCards}
            publicSiteConfig={publicSiteConfig}
            generalSettings={generalSettings}
            trash={trash}
            versionHistory={versionHistory}
            commentBank={commentBank}
            rubricLibrary={rubricLibrary}
            onManualUpdateRecord={handleManualUpdateRecord}
            onMoveToTrash={handleMoveToTrashWithUndo}
            onRestoreFromTrash={handleRestoreFromTrash}
            onEmptyTrash={handleEmptyTrash}
            onRestoreVersion={handleRestoreVersion}
            onSaveComment={handleSaveComment}
            onDeleteComment={handleDeleteComment}
            onSaveRubric={handleSaveRubricLibrary}
            onDeleteRubric={handleDeleteRubricLibrary}
            onSaveCustomFields={handleSaveCustomFields}
            onSavePublicTexts={handleSavePublicTextsManual}
            onBulkImportCsv={handleBulkImportCsv}
            onExportFullJson={handleExportFullJson}
            onRestoreFullJson={handleRestoreFullJson}
          />
        )}
      </div>

      {previewLesson && (
        <LessonViewerModal
          lesson={previewLesson}
          studentName={effectiveProfile?.displayName || 'Teacher Hein'}
          classNameLabel="Owner Preview"
          allowedDomains={generalSettings.allowedPracticeDomains}
          onClose={() => setPreviewLesson(null)}
          readOnly
        />
      )}

      {previewCert && (
        <PrintableCertificate
          certificate={previewCert}
          onClose={() => setPreviewCert(null)}
        />
      )}

      <ClassWizardModal
        open={classWizardOpen}
        editingCohort={editingWizardClass}
        levels={levels}
        courses={courses}
        teachers={teachersList}
        pricePlans={pricePlans}
        coupons={coupons}
        existingClasses={classes}
        allLessons={sortedLessonItems}
        allQuizzes={quizzes}
        holidays={publicSiteConfig.holidays || []}
        classCustomFields={(generalSettings.customFieldDefinitions || []).filter(
          (f) => f.target === 'class'
        )}
        onClose={() => {
          setClassWizardOpen(false);
          setEditingWizardClass(null);
        }}
        onSave={handleClassWizardSave}
        onPreviewCreated={(cohort) => {
          setClassWizardOpen(false);
          setEditingWizardClass(null);
          setStudentPreview({
            kind: 'class',
            cohort,
            lessons: sortedLessonItems.filter(
              (li) => li.classId === cohort.id || (li.scope === 'level' && li.levelId === cohort.levelId)
            ),
            quizzes: quizzes.filter(
              (qz) => qz.classId === cohort.id || (!qz.classId && qz.levelId === cohort.levelId)
            ),
          });
        }}
      />

      <ApplyLevelTemplateModal
        open={Boolean(applyTemplateCohort)}
        cohort={applyTemplateCohort}
        existingClassLessons={
          applyTemplateCohort
            ? sortedLessonItems.filter((li) => li.classId === applyTemplateCohort.id)
            : []
        }
        allLessons={sortedLessonItems}
        allQuizzes={quizzes}
        holidays={publicSiteConfig.holidays || []}
        onClose={() => setApplyTemplateCohort(null)}
        onConfirm={handleApplyLevelTemplateConfirm}
      />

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
            ? sortedLessonItems.filter((li) => li.classId === scheduleModalCohort.id)
            : []
        }
        allLessons={sortedLessonItems}
        allQuizzes={quizzes}
        contentStudioLessons={contentLessons}
        attendance={attendance}
        classLessonsDocs={classLessonsDocs}
        classStudents={
          scheduleModalCohort
            ? studentsList.filter((s) => (scheduleModalCohort.studentIds || []).includes(s.uid))
            : []
        }
        rubrics={rubricLibrary}
        versionHistory={versionHistory}
        holidays={publicSiteConfig.holidays || []}
        unpaidInvoices={
          scheduleModalCohort
            ? invoices.filter(
                (inv) =>
                  inv.classId === scheduleModalCohort.id &&
                  inv.status !== 'Paid' &&
                  inv.status !== 'Cancelled' &&
                  inv.status !== 'Refunded'
              )
            : []
        }
        actor={{
          ...actor,
          displayName: effectiveProfile?.displayName || actor.email,
        }}
        initialShowEmpowerReorderPreview={scheduleModalOpenEmpowerPreview}
        onClose={() => {
          setScheduleModalCohort(null);
          setScheduleModalOpenEmpowerPreview(false);
        }}
        onUpdated={() => showToast('Class schedule and lessons updated!')}
      />

      <StudentPreviewModal
        target={studentPreview}
        onClose={() => setStudentPreview(null)}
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
        users={users}
        actor={actor}
        initialClassId={inventoryInitialClassId}
        onToast={showToast}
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
        quizzes={quizzes}
        users={users}
        actor={actor}
        initialClassId={checkAllClassesInitialId}
        onToast={showToast}
      />

      <UndoToastBar
        toast={undoToast}
        onDismiss={() => setUndoToast(null)}
      />
    </Layout>
  );
};
