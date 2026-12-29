export type UserRole = 'owner' | 'admin' | 'teacher' | 'student' | 'guardian' | 'pending';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  name?: string;
  nickname?: string;
  photoUrl?: string;
  role: UserRole;
  phoneTelegram?: string;
  city?: string;
  country?: string; // ISO-2 country code e.g. MM, TH, JP, US
  countryName?: string;
  timeZone?: string; // IANA timezone e.g. Asia/Yangon, Asia/Tokyo
  timeZoneConfirmed?: boolean;
  language?: 'en' | 'my';
  ageGroup?: string;
  isVolunteer?: boolean;
  trustedTeacher?: boolean;
  hourlyRateMmk?: number;
  linkedStudentId?: string;
  guardianUid?: string;
  referralCode?: string;
  joinedWithCode?: string;
  levelHistory?: string[];
  activeLevelIds?: string[];
  privateNotes?: string;
  customFields?: Record<string, string | number | boolean>;
  bio?: string;
  credentials?: string[];
  languages?: string[];
  availableTrialTimes?: string[];
  teacherTitle?: string;
  guideProgress?: UserGuideProgress;
  privacyNoticeAccepted?: boolean;
  teacherAlertSettings?: TeacherAlertSettings;
  parentProctorAgreed?: boolean;
  completedLessonIds?: string[];
  status: 'Active' | 'Pending' | 'Inactive';
  createdAt: string;
  updatedAt: string;
}

export interface UserGuideProgress {
  completedStepIds: string[];
  currentStepIndex?: number;
  tourDismissCount?: number;
  tourFinished?: boolean;
  tourPermanentlyDismissed?: boolean;
  updatedAt: string;
}

export interface TeacherAlertSettings {
  inactive7d: boolean;
  lowScore60: boolean;
  missed2Classes: boolean;
  newMarking: boolean;
}

export interface RoleInvite {
  email: string;
  role: 'admin' | 'teacher' | 'guardian' | 'student';
  displayName?: string;
  isVolunteer?: boolean;
  hourlyRateMmk?: number;
  linkedStudentId?: string;
  invitedBy: string;
  active: boolean;
  createdAt: string;
}

export interface Level {
  id: string;
  code: string;
  name: string;
  description?: string;
  order: number;
  unitCount: number;
  published: boolean;
}

export type CourseType = 'Group' | '1-on-1' | 'IELTS / Exam Prep' | 'Free Charity Program';
export type PricePlanType =
  | 'Per Course'
  | 'Monthly'
  | 'Hour Package'
  | '1-on-1 Hourly'
  | 'Installments'
  | 'Free / Scholarship';

export interface Course {
  id: string;
  levelId: string;
  title: string;
  courseType: CourseType;
  durationWeeks: number;
  priceMmk: number;
  pricePlanType?: PricePlanType;
  scheduleSummary?: string;
  description?: string;
  published: boolean;
}

export type ClassDurationPreset = '1m' | '2m' | '3m' | '6m' | 'custom';
export type LessonPlanMode = 'empower_order' | 'flexible' | 'no_lesson_link';
export type ClassLessonMode = 'master_auto_sync' | 'customised_per_class' | 'teacher_prepared_only';
export type ClassPriceBillingMode = 'per_course' | 'monthly' | 'per_session';
export type SessionKind =
  | 'lesson'
  | 'studio_lesson'
  | 'custom_topic'
  | 'review_conversation'
  | 'review'
  | 'makeup'
  | 'extra';

export interface ClassCohort {
  id: string;
  name: string;
  levelId: string;
  courseId: string;
  teacherIds: string[];
  teacherUid?: string;
  coTeacherUids?: string[];
  teacherNames?: string[];
  studentIds: string[];
  guardianIds?: string[];
  type: 'group' | '1-on-1' | 'free-charity';
  capacity: number;
  enrolledCount: number;
  waitlistEnabled: boolean;
  coverColor?: string;
  pricePlanId?: string;
  priceMmk?: number;
  priceBillingMode?: ClassPriceBillingMode;
  discountLabel?: string;
  topics?: string[];
  customFields?: Record<string, string | number | boolean>;
  scheduleDays: string[];
  scheduleTimeMmt: string; // e.g. "19:30" (school time zone)
  createdInTimeZone?: string; // IANA timezone used when schedule was set
  durationMinutes: number;
  startDate: string;
  endDate: string;
  durationPreset?: ClassDurationPreset;
  lessonPlanMode?: LessonPlanMode;
  classLessonMode?: ClassLessonMode;
  lessonMode?: ClassLessonMode;
  notifyStudentsOnLessonUpdate?: boolean;
  selectedLessonCodes?: string[];
  meetingUrl?: string;
  joinCode: string;
  joinCodeActive: boolean;
  joinCodeExpiresAt?: string;
  lessonNotes?: string;
  leaderboardEnabled?: boolean;
  defaultReleaseMode?: 'follow_schedule' | 'open_now' | 'hidden';
  practiceLockUntil?: string | null;
  defaultSpeakingMode?: SpeakingMode;
  includeOptionalLessons?: boolean;
  linkedPracticeSetIds?: string[];
  lessonSchedule?: Record<string, string>; // lessonCode -> YYYY-MM-DD
  skippedDates?: string[];
  templateAppliedAt?: string;
  status: 'Active' | 'Upcoming' | 'Completed' | 'Archived';
  published: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface JoinCode {
  code: string;
  classId: string;
  className: string;
  levelId: string;
  courseId: string;
  teacherIds: string[];
  teacherName?: string;
  scheduleSummary?: string;
  startDate?: string;
  active: boolean;
  expiresAt?: string;
  usedCount: number;
  maxUses: number;
  createdAt?: string;
}

export type EnrollmentStatus =
  | 'Pending payment'
  | 'Active'
  | 'Paused'
  | 'Completed'
  | 'Dropped'
  | 'Waitlisted';

export interface Enrollment {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  guardianUid?: string;
  classId: string;
  className: string;
  levelId: string;
  teacherIds: string[];
  startDate: string;
  pricePlan: string;
  priceMmk?: number;
  discountMmk?: number;
  hoursTotal?: number;
  hoursRemaining?: number;
  status: EnrollmentStatus;
  joinCodeUsed?: string;
  sourceLeadId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaitlistEntry {
  id: string;
  classId: string;
  className: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  position: number;
  status: 'Waiting' | 'Offered' | 'Accepted' | 'Expired';
  createdAt: string;
}

export interface Unit {
  id: string;
  levelId: string;
  unitNumber: number;
  number?: number;
  title: string;
  summary?: string;
  published: boolean;
}

export type LessonItemType =
  | 'Slides'
  | 'Video'
  | 'PDF-worksheet'
  | 'Practice website'
  | 'Quiz'
  | 'Homework'
  | 'Progress test';

export interface LessonItem {
  id: string;
  levelId: string;
  unitNumber: number;
  classId?: string;
  scope: 'level' | 'class';
  topic?: string;
  teacherIds?: string[];
  studentIds?: string[];
  assignedStudentIds?: string[];
  title: string;
  type: LessonItemType;
  url: string;
  instructions?: string;
  releaseDate?: string;
  dueDate?: string;
  order: number;
  published: boolean;
  createdBy?: string;
  lessonCode?: string; // e.g. L5-B2-U03-3A
  shortLessonCode?: string; // e.g. 3A
  lessonType?: string;
  countsAsClassDay?: boolean;
  dayNo?: number;
  objective?: string;
  grammar?: string;
  vocabulary?: string;
  pronunciation?: string;
  everydayEnglishOrWriting?: string;
  framework?: string;
  practiceSetId?: string; // e.g. L5-B2-U03-3A-PRAC
  sessionId?: string;
  visibleFrom?: unknown; // optional Firestore Timestamp or ISO date for strict rule enforcement
}

export interface PracticeLessonScore {
  id: string;
  done: boolean;
  points: number;
}

export interface UnitProgress {
  id: string; // {studentId}_{levelId}_{unit}
  studentId: string;
  studentName?: string;
  guardianUid?: string;
  levelId: string;
  classId?: string;
  teacherIds?: string[];
  unit: number;
  unitTitle: string;
  done: number;
  correct: number;
  total: number;
  completionPct: number;
  scorePct: number;
  bestScorePct: number;
  lessons?: PracticeLessonScore[];
  code?: string;
  firstCompletedAt?: string;
  sentAt?: string;
  updatedAt: string;
}

export interface SessionStatusHistoryEntry {
  status: 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Not marked' | 'Cancelled' | 'Archived';
  fromStatus?: 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Not marked' | 'Cancelled' | 'Archived';
  toStatus?: 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Not marked' | 'Cancelled' | 'Archived';
  changedBy: string;
  changedByName: string;
  changedByRole: string;
  changedAt: string;
  earlyConfirmed?: boolean;
  note?: string;
}

export interface ClassSession {
  id: string;
  classId: string;
  className: string;
  levelId: string;
  teacherIds: string[];
  studentIds: string[];
  guardianIds?: string[];
  sessionNumber?: number;
  date: string; // YYYY-MM-DD in school time zone
  startTimeMmt: string; // HH:mm
  startTime?: string;
  endTimeMmt: string; // HH:mm
  startTimeUtc?: string;
  startAtUtc?: string | unknown; // Firestore Timestamp in DB or ISO UTC string in memory
  endAtUtc?: string | unknown; // Firestore Timestamp in DB or ISO UTC string in memory
  createdInTimeZone?: string; // IANA timezone when created
  durationHours: number;
  topic: string;
  lessonCode?: string;
  lessonLevelId?: string;
  lessonTitle?: string;
  unitNumber?: number;
  practiceSetId?: string;
  studioLessonId?: string;
  sessionKind?: SessionKind;
  isMakeup?: boolean;
  isExtraOrMakeup?: boolean;
  practiceReleaseMode?: 'follow_schedule' | 'follow_session_date' | 'open_now' | 'hidden';
  practiceLockUntil?: string | null;
  meetingUrl?: string;
  lessonNotes?: string;
  manuallyAssigned?: boolean;
  attendanceConfirmed?: boolean;
  completedBy?: string;
  completedByName?: string;
  completedByRole?: string;
  completedAt?: string;
  completedEarlyConfirmed?: boolean;
  statusHistory?: SessionStatusHistoryEntry[];
  archivedAt?: string;
  archivedBy?: string;
  archivedReason?: string;
  updatedAt?: string;
  status: 'Scheduled' | 'Live' | 'Completed' | 'Missed' | 'Not marked' | 'Cancelled' | 'Archived';
}

export type AttendanceStatus = 'Present' | 'Late' | 'Absent' | 'Excused';

export interface AttendanceRecord {
  id: string; // {sessionId}_{studentId}
  sessionId: string;
  classId: string;
  className?: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  teacherIds: string[];
  sessionDate: string;
  status: AttendanceStatus;
  source: 'auto-join' | 'teacher-manual';
  joinedAt?: string;
  confirmedByTeacher: boolean;
  hoursDeducted?: boolean;
  overrideReason?: string;
  updatedAt: string;
}

export interface InternationalCurrencyOption {
  code: string; // e.g. USD, THB, SGD, JPY
  symbol: string; // e.g. $, ฿, S$, ¥
  label: string;
  rateFromMmk: number; // Approximate conversion rate (MMK per 1 unit of currency) or custom multiplier
  customPrices?: Record<string, number>; // optional per-course custom price
  enabled: boolean;
}

export interface InternationalPaymentMethod {
  id: string;
  name: string; // e.g. Wise Transfer, PayPal, Bangkok Bank PromptPay, DBS PayNow
  type: 'Bank Transfer' | 'PayPal' | 'Wise' | 'Local Wallet' | 'Card / Link';
  currency: string;
  accountName: string;
  accountDetails: string;
  instructions?: string;
  countries: string[]; // ISO-2 codes e.g. ['TH', 'SG', 'US'] or ['ALL_INTL']
  enabled: boolean;
}

export interface GeneralSettings {
  schoolName: string;
  tagline: string;
  timezone: string;
  currency: string;
  allowedPracticeDomains: string[];
  setupChecklistDismissed?: boolean;
  customFieldDefinitions?: CustomFieldDefinition[];
  internationalPaymentsEnabled?: boolean; // OFF by default
  internationalCurrencies?: InternationalCurrencyOption[];
  internationalPaymentMethods?: InternationalPaymentMethod[];
  developerDemoEnabled?: boolean; // Owner-only developer demo workspace switch (default OFF)
  activityRetentionDays?: number; // Default 180 days for student activityEvents
  examPortalMode?: 'off' | 'test_students' | 'on'; // Default 'off'
  examPortalTestStudentIds?: string[]; // Allowed student UIDs when examPortalMode === 'test_students'
  updatedAt?: string;
}

export interface TranslationsSettings {
  overrides?: Record<string, string>;
  myanmarDigits?: boolean; // Default OFF: "150,000 ကျပ်" vs ON: "၁၅၀,၀၀၀ ကျပ်"
  updatedAt?: string;
}

export interface SecuritySettings {
  adminPinEnabled: boolean;
  adminPinHash?: string;
  adminTimeoutMinutes: number;
  updatedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: string;
  newValue?: string;
  createdAt: string;
}

export interface DeletionRequest {
  id: string;
  studentId: string;
  studentEmail: string;
  reason?: string;
  status: 'Pending' | 'Processed';
  createdAt: string;
}

export interface PracticeUnitMessage {
  source: 'heinfinity-unit';
  type?: 'ready' | 'progress';
  unit?: number;
  unitTitle?: string;
  done?: number;
  correct?: number;
  total?: number;
  completionPct?: number;
  scorePct?: number;
  lessons?: PracticeLessonScore[];
  code?: string;
  sentAt?: string;
}

// ==========================================
// Phase 2: Assessment, Rubrics, Gradebook, Reports & Certificates
// ==========================================

export type QuestionSkill =
  | 'Grammar'
  | 'Vocabulary'
  | 'Reading'
  | 'Listening'
  | 'Writing'
  | 'Speaking'
  | 'Pronunciation'
  | 'Communication'
  | 'Mixed';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard' | 'Easy' | 'Medium' | 'Hard';

export type CanonicalQuestionType =
  | 'mcq'
  | 'multi_select'
  | 'true_false'
  | 'fill_blank'
  | 'dropdown_gaps'
  | 'matching'
  | 'ordering'
  | 'categorise'
  | 'word_formation'
  | 'error_correction'
  | 'short_answer'
  | 'writing'
  | 'speaking'
  | 'poll'
  | 'reading_set'
  | 'listening_set';

export type QuestionType =
  | 'mcq'
  | 'gap'
  | 'multiple_choice'
  | 'multi_select'
  | 'true_false'
  | 'true_false_ng'
  | 'fill_blank'
  | 'dropdown'
  | 'dropdown_gaps'
  | 'matching'
  | 'ordering'
  | 'categorise'
  | 'word_formation'
  | 'error_correction'
  | 'short_answer'
  | 'writing'
  | 'speaking'
  | 'poll'
  | 'word_cloud'
  | 'reading_passage'
  | 'reading_set'
  | 'listening_audio'
  | 'listening_set';

export interface DropdownGapSpec {
  options: string[];
  correct?: string;
  correctOption?: string;
}

export interface MatchingPair {
  left: string;
  right: string;
}

export interface CategoriseItem {
  item: string;
  category: string;
}

export interface QuizQuestion {
  id: string;
  bankQuestionId?: string;
  type: QuestionType;
  prompt: string;
  options?: string[]; // 2-6 options for mcq / multi_select / poll
  correctLetter?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  correctLetters?: string[]; // for multi_select
  correctBoolean?: 'TRUE' | 'FALSE' | 'NOT GIVEN' | 'True' | 'False' | 'Not given' | 'Not Given';
  includeNotGiven?: boolean;
  acceptedAnswers?: string[]; // for fill_blank / word_formation / error_correction / short_answer
  ignoreCaseAndSpaces?: boolean;
  allowSmallTypos?: boolean;
  dropdownGaps?: DropdownGapSpec[]; // for dropdown / dropdown_gaps [[1]], [[2]]
  pairs?: MatchingPair[]; // alias for matchingPairs
  matchingPairs?: MatchingPair[]; // for matching
  orderItems?: string[]; // alias for correctOrder
  correctOrder?: string[]; // stored in correct order; shuffled in student player
  categories?: string[]; // for categorise
  categoriseItems?: CategoriseItem[]; // for categorise
  baseWord?: string; // for word_formation
  wrongSegment?: string; // for error_correction
  points: number;
  partialCredit?: boolean;
  typoTolerance?: boolean;
  timeLimitSec?: number;
  maxPlays?: number; // alias for playLimit
  playLimit?: number; // for listening_set / listening_audio
  wordLimit?: string; // e.g. "180-220" for writing
  minWords?: number;
  maxWords?: number;
  prepSeconds?: number; // for speaking
  speakSeconds?: number; // for speaking
  pollMode?: 'poll' | 'wordcloud' | 'word_cloud';
  rubricId?: string;
  rubricName?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'audio' | 'video';
  imageUrl?: string;
  audioUrl?: string;
  videoUrl?: string;
  passageTitle?: string;
  passageText?: string; // for reading_set / reading_passage
  transcript?: string; // for listening_set / listening_audio (hidden from students until released)
  groupId?: string; // links reading/listening group items
  subQuestions?: QuizQuestion[]; // nested sub-questions for reading_set / listening_set
  hint?: string;
  explanation?: string;
  tags?: string[];
  difficulty?: QuestionDifficulty;
  skill?: QuestionSkill;
  levelId?: string;
  unitNumber?: number;
  lessonCode?: string; // e.g. L1-A1-U01-1A
  setTitle?: string;
  authorName?: string;
  status?: 'Draft' | 'Approved';
  aiAssisted?: boolean; // private teacher/history metadata only — never shown to students
  starterBank?: boolean;
  editedByOwner?: boolean;
  hidden?: boolean;
  isOptional?: boolean; // default true for speaking, false for other question types
}

export type SpeakingMode = 'optional' | 'required' | 'hidden';

export interface QuestionBankItem extends QuizQuestion {
  levelId: string;
  unitNumber: number;
  skill: QuestionSkill;
  status: 'Draft' | 'Approved';
  authorUid?: string;
  authorName: string;
  aiAssisted?: boolean;
  aiNote?: string;
  aiDraftNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuizKeyDocument {
  quizId: string;
  levelId: string;
  teacherIds: string[];
  keysByQuestionId: Record<
    string,
    {
      correctLetter?: string;
      correctLetters?: string[];
      correctBoolean?: string;
      acceptedAnswers?: string[];
      dropdownGaps?: DropdownGapSpec[];
      pairs?: MatchingPair[];
      orderItems?: string[];
      categoriseItems?: CategoriseItem[];
      wrongSegment?: string;
      explanation?: string;
      transcript?: string;
    }
  >;
  updatedAt: string;
}

export interface Quiz {
  id: string;
  levelId: string;
  courseId?: string;
  classId?: string;
  unitNumber: number;
  skill?: QuestionSkill;
  title: string;
  instructions?: string;
  mode?: 'practice' | 'test';
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  displayMode?: 'one_per_page' | 'all_on_one';
  timeLimitMinutes?: number;
  timeLimitMode?: 'none' | 'quiz' | 'per_quiz' | 'per_question';
  perQuestionSeconds?: number;
  attemptsAllowed?: number; // 0 = unlimited
  openAt?: string;
  closeAt?: string;
  assignedTarget?: 'all_level' | 'level' | 'class' | 'group' | 'students';
  assignedGroupLabel?: string;
  assignedStudentIds?: string[];
  passingScorePct?: number;
  showAnswersMode?: 'after_submit' | 'after_close' | 'never';
  autoReleaseAiScores?: boolean; // default false
  countsTowardGrade?: boolean;
  resultsReleased?: boolean;
  versionLabel?: string;
  authorName?: string;
  status?: 'Draft' | 'Approved' | 'Published' | 'Archived';
  questions: QuizQuestion[];
  maxScore: number;
  lessonCode?: string; // e.g. L1-A1-U01-1A
  practiceCode?: string; // e.g. L1-A1-U01-1A-PRAC or L5-B2-U01-PRAC-GRAMMAR
  practiceKind?: 'lesson_practice' | 'unit_review';
  starterBank?: boolean;
  editedByOwner?: boolean;
  defaultReleaseMode?: 'open_now' | 'follow_schedule' | 'hidden';
  releaseAt?: string | null;
  releaseModeByClass?: Record<string, 'open_now' | 'follow_schedule' | 'hidden'>;
  practiceLockUntil?: string | null;
  practiceLockByClass?: Record<string, string>;
  speakingMode?: SpeakingMode; // default 'optional'
  speakingModeByClass?: Record<string, SpeakingMode>; // per-class teacher/owner override
  teacherIds?: string[];
  published: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface QuizAnswerRecord {
  questionId: string;
  questionType?: QuestionType;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  pointsEarned: number;
  maxPoints?: number;
  tags?: string[];
  skill?: QuestionSkill;
  isOptional?: boolean;
  skipped?: boolean;
  needsTeacherReview?: boolean;
  aiSuggestedScore?: number;
  aiFeedback?: string;
  teacherScore?: number;
  teacherComment?: string;
  status?: 'Auto-graded' | 'Waiting for teacher' | 'Approved' | 'Skipped (optional)';
  overrideReason?: string;
  explanation?: string;
  timeTakenSec?: number;
  questionPrompt?: string;
}

export interface QuizScoreOverrideEntry {
  previousScore: number;
  newScore: number;
  reason: string;
  overriddenBy: string;
  overriddenAt: string;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  quizTitle: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  classId?: string;
  levelId: string;
  unitNumber?: number;
  lessonCode?: string;
  skill?: QuestionSkill;
  mode?: 'practice' | 'test';
  attemptNo?: number;
  teacherIds?: string[];
  questionIds?: string[];
  answers: QuizAnswerRecord[];
  score: number;
  maxScore: number;
  scorePct: number;
  timeTakenSeconds: number;
  xpEarned?: number;
  stars?: number;
  starsEarned?: number;
  teacherReviewNeeded?: boolean;
  optionalSpeakingStatus?: 'none' | 'not_done' | 'waiting_teacher' | 'graded';
  optionalSpeakingScore?: number;
  optionalSpeakingMaxScore?: number;
  status?: 'Graded' | 'Waiting for teacher' | 'Released';
  manualOverrideReason?: string;
  overriddenBy?: string;
  overriddenAt?: string;
  overrideHistory?: QuizScoreOverrideEntry[];
  isDemoPart7?: boolean;
  submittedAt: string;
}

export type SubmissionAssessmentType =
  | 'Weekly Reflection'
  | 'Weekly Assignment'
  | 'Writing'
  | 'Speaking'
  | 'Homework'
  | 'Short Answer';

export type HomeworkTaskType =
  | 'writing'
  | 'speaking'
  | 'worksheet_pdf'
  | 'link'
  | 'quiz_linked';

export type HomeworkSubmissionMethod = 'text' | 'file' | 'audio' | 'link' | 'quiz';

export interface HomeworkAttachment {
  id: string;
  title: string;
  kind: 'pdf' | 'slides' | 'audio' | 'video' | 'link' | 'file';
  url: string;
}

export interface HomeworkAssignment {
  id: string;
  classId: string;
  className: string;
  levelId: string;
  sessionId?: string;
  sessionLabel?: string;
  lessonCode?: string;
  lessonTitle?: string;
  title: string;
  instructions: string;
  wordLimitHint?: string;
  exampleText?: string;
  taskType: HomeworkTaskType;
  submissionTypes: HomeworkSubmissionMethod[];
  attachments: HomeworkAttachment[];
  linkedQuizId?: string;
  linkedQuizTitle?: string;
  dueAt: string;
  dueTimeZone?: string;
  visibleFrom?: unknown;
  visibleFromIso?: string;
  allowResubmit: boolean;
  maxScore: number;
  rubricType?: 'writing' | 'speaking' | 'none';
  rubricId?: string;
  status: 'draft' | 'published';
  teacherIds: string[];
  studentIds: string[];
  guardianIds?: string[];
  assignedStudentIds?: string[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface Submission {
  id: string;
  homeworkId?: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  classId: string;
  className: string;
  levelId: string;
  teacherIds: string[];
  assessmentType: SubmissionAssessmentType;
  title: string;
  assignmentTitle?: string;
  quizId?: string;
  questionId?: string;
  unitNumber?: number;
  lessonCode?: string;
  isOptional?: boolean;
  contentText?: string;
  content?: string;
  wordCount?: number;
  linkUrl?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentMime?: string;
  status: 'Submitted' | 'Graded';
  rubricType?: 'writing' | 'speaking' | 'none';
  rubricScores?: Record<string, number>;
  score?: number;
  scorePct?: number;
  maxScore: number;
  approvedFeedback?: string;
  feedback?: string;
  corrections?: string;
  audioFeedbackUrl?: string;
  feedbackReadAt?: string;
  resubmittedAt?: string;
  isLate?: boolean;
  aiDraftScore?: number;
  aiDraftRubricScores?: Record<string, number>;
  aiDraftFeedback?: string;
  aiDraftHighlights?: {
    goodPoint: string;
    fix: string;
    nextStep: string;
  };
  markedBy?: string;
  isDemoPart7?: boolean;
  submittedAt: string;
  gradedAt?: string;
}

export type GradeCategory = 'continuous' | 'progress_test' | 'midterm' | 'final';

export type GradeAssessmentType =
  | 'Auto Quiz'
  | 'Practice Website'
  | 'Weekly Reflection'
  | 'Weekly Assignment'
  | 'In-Class Quiz'
  | 'Progress Test'
  | 'Midterm'
  | 'Final'
  | 'Writing'
  | 'Speaking';

export interface ExamSkillBreakdown {
  listening: number; // /20
  reading: number; // /20
  grammar: number; // /20
  vocabulary: number; // /20
  speaking: number; // /20
}

export interface Grade {
  id: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  classId: string;
  className?: string;
  levelId: string;
  teacherIds: string[];
  category: GradeCategory;
  assessmentType: GradeAssessmentType;
  title: string;
  score: number;
  maxScore: number;
  scorePct: number;
  skillBreakdown?: ExamSkillBreakdown;
  rubricScores?: Record<string, number>;
  feedback?: string;
  recordedBy?: string;
  recordedAt: string;
  updatedAt: string;
}

export interface RubricCriterion {
  key: string;
  label: string;
  maxPoints: number;
  description?: string;
}

export interface CourseWeights {
  continuous: number; // default 30
  progressTests: number; // default 20
  midterm: number; // default 20
  final: number; // default 30
}

export interface RubricConfig {
  id: string; // rubric_{levelId}
  levelId: string;
  speakingCriteria: RubricCriterion[];
  writingCriteria: RubricCriterion[];
  weights: CourseWeights;
  passMarkPct: number; // default 60
  minAttendancePct: number; // default 75
  canDoStatements: string[];
  updatedAt?: string;
}

export interface ReportCard {
  id: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  classId: string;
  className: string;
  levelId: string;
  teacherIds: string[];
  termLabel: string;
  attendancePct: number;
  continuousPct?: number;
  progressTestsPct?: number;
  midtermPct?: number;
  finalPct?: number;
  weightedTotalPct: number;
  passed: boolean;
  speakingRubricAvg?: Record<string, number>;
  writingRubricAvg?: Record<string, number>;
  achievedCanDos?: string[];
  teacherComment?: string;
  nextLevelRecommendation?: string;
  issuedBy?: string;
  issuedAt: string;
}

export interface Certificate {
  id: string; // e.g. HE-CERT-2026-B2-8421
  studentId: string;
  studentName: string;
  guardianUid?: string;
  classId: string;
  className: string;
  courseTitle?: string;
  levelId: string;
  teacherIds: string[];
  weightedTotalPct: number;
  attendancePct: number;
  gradeLabel: string; // Distinction / Merit / Pass
  issuedBy: string;
  issuedAt: string;
  revoked: boolean;
}

// ==========================================
// Phase 3: Payments, Invoices, Expenses, Payroll & Finance
// ==========================================

export type PaymentMethodName =
  | 'KBZPay'
  | 'WavePay'
  | 'AYA Pay'
  | 'CB Pay'
  | 'UAB Pay'
  | 'KBZ Bank Transfer'
  | 'AYA Bank Transfer'
  | 'CB Bank Transfer'
  | 'Yoma Bank Transfer'
  | 'Cash';

export type PaymentMethod =
  | PaymentMethodName
  | 'Bank transfer'
  | 'Other'
  | (string & {});

export interface PaymentMethodConfig {
  id: string;
  name: PaymentMethodName;
  type: 'Mobile Wallet' | 'Bank Transfer';
  accountName: string;
  accountNumber: string;
  qrImageUrl?: string;
  enabled: boolean;
  instructions?: string;
}

export interface FinanceSettings {
  paymentMethods: PaymentMethodConfig[];
  softLockEnabled: boolean;
  softLockGraceDays: number;
  invoicePrefix: string; // e.g. HE-2026
  receiptPrefix: string; // e.g. HE-REC-2026
  telegramAdminHandle: string; // e.g. +959988265078 or @heinfinityenglish
  includeOwnerInPayroll?: boolean;
  updatedAt?: string;
}

export interface PricePlan {
  id: string;
  name: string;
  planType: PricePlanType;
  amountMmk: number;
  hoursIncluded?: number;
  installmentParts?: number;
  levelId?: string;
  description?: string;
  active: boolean;
  updatedAt: string;
}

export type DiscountCategory = 'Early-bird' | 'Referral' | 'Sibling' | 'Scholarship' | 'Promo';

export interface Coupon {
  id: string; // uppercase code e.g. EARLYBIRD15
  code: string;
  label: string;
  category: DiscountCategory;
  discountType: 'percent' | 'fixed_mmk';
  value: number; // % (1-100) or MMK amount
  expiresAt?: string; // YYYY-MM-DD
  maxUses: number;
  usedCount: number;
  active: boolean;
  createdAt: string;
}

export type InvoiceStatus =
  | 'Unpaid'
  | 'Proof submitted'
  | 'Paid'
  | 'Partially paid'
  | 'Overdue'
  | 'Refunded'
  | 'Cancelled';

export interface InvoiceLineItem {
  description: string;
  qty: number;
  unitPriceMmk: number;
  amountMmk: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string; // e.g. HE-2026-0001
  studentId: string;
  studentName: string;
  studentEmail?: string;
  studentPhoneTelegram?: string;
  guardianUid?: string;
  enrollmentId?: string;
  classId?: string;
  className?: string;
  courseTitle?: string;
  levelId?: string;
  billingMonth?: string; // YYYY-MM for monthly plans
  pricePlan?: string;
  items: InvoiceLineItem[];
  subtotalMmk: number;
  discountMmk: number;
  discountLabel?: string;
  couponCode?: string;
  creditAppliedMmk?: number;
  totalMmk: number;
  paidAmountMmk: number;
  dueDate: string; // YYYY-MM-DD
  status: InvoiceStatus;
  latestPaymentId?: string;
  receiptNumber?: string; // e.g. RC-2026-0001
  paidAt?: string;
  notes?: string;
  createdBy?: string;
  recordedByRole?: 'owner' | 'admin' | 'staff' | 'student';
  recordedByName?: string;
  receiptVoided?: boolean;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentProofStatus = 'Pending' | 'Verified' | 'Rejected' | 'Voided';

export interface PaymentProof {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  enrollmentId?: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  className?: string;
  levelId?: string;
  method: string;
  amountMmk: number;
  transactionId: string;
  paymentDate: string; // YYYY-MM-DD
  proofUrl?: string; // Primary URL or compressed thumbnail data URL
  proofUrls?: string[]; // Multiple uploaded screenshots/PDFs (staff or student)
  studentProofUrls?: string[]; // Supplementary screenshots added by student on an already-paid invoice
  note?: string;
  notes?: string;
  status: PaymentProofStatus;
  source?: 'student' | 'staff';
  recordedBy?: string;
  recordedByName?: string;
  rejectionReason?: string;
  receiptNumber?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
  // Extensible fields for future server-side merchant API integration (no secrets in frontend!)
  gatewayProvider?: string;
  gatewayRef?: string;
  submittedAt?: string;
  createdAt: string;
}

export interface RefundRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  amountMmk: number;
  method: string;
  reason: string;
  issuedAsCredit: boolean;
  refundDate: string;
  recordedBy?: string;
  createdAt: string;
}

export interface StoreCredit {
  id: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  amountMmk: number;
  remainingMmk: number;
  reason: string;
  sourceRefundId?: string;
  status: 'Active' | 'Used';
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory = 'Software' | 'Ads' | 'Equipment' | 'Teacher pay' | 'Other';

export interface ExpenseRecord {
  id: string;
  date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  amountMmk: number;
  note: string;
  receiptUrl?: string;
  recordedBy?: string;
  createdAt: string;
}

export interface PayrollRecord {
  id: string; // pay_{month}_{teacherId}
  teacherId: string;
  teacherName: string;
  teacherEmail?: string;
  isVolunteer: boolean;
  month: string; // YYYY-MM
  sessionsCount: number;
  totalHours: number;
  hourlyRateMmk: number; // 0 for volunteer teachers
  basePayMmk: number;
  bonusMmk: number;
  deductionMmk: number;
  netPayMmk: number;
  status: 'Unpaid' | 'Paid';
  paymentMethod?: string;
  paidAt?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// Phase 4: Public Pages, Placement, CRM, Calendar, Communication & Settings
// ==========================================

export type LeadStage =
  | 'New inquiry'
  | 'Placement test done'
  | 'Trial booked'
  | 'Trial attended'
  | 'Offer sent'
  | 'Enrolled'
  | 'Lost'
  | 'Waitlist';

export type LeadSource =
  | 'Facebook'
  | 'TikTok'
  | 'YouTube'
  | 'Telegram'
  | 'Friend referral'
  | 'Website'
  | 'Other';

export interface Lead {
  id: string;
  fullName: string;
  email: string;
  phoneTelegram: string;
  city?: string;
  country?: string; // ISO-2
  countryName?: string;
  timeZone?: string; // IANA
  ageGroup?: string;
  goals?: string;
  preferredSchedule?: string;
  source: LeadSource;
  referredByCode?: string;
  referredByStudentId?: string;
  chosenCourseId?: string;
  chosenCourseTitle?: string;
  placementScore?: number;
  placementTotal?: number;
  placementPct?: number;
  recommendedLevel?: string;
  speakingSampleUrl?: string;
  trialSlotId?: string;
  trialDate?: string;
  trialTimeMmt?: string;
  trialStartAtUtc?: string;
  trialTeacherId?: string;
  trialTeacherName?: string;
  stage: LeadStage;
  notes?: string;
  nextFollowUpDate?: string; // YYYY-MM-DD
  assignedStaffUid?: string;
  convertedStudentId?: string;
  convertedEnrollmentId?: string;
  agreedToTerms?: boolean;
  customFields?: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface PlacementQuestion {
  id: string;
  skill: 'Grammar' | 'Vocabulary' | 'Reading';
  cefrLevel: 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
  prompt: string;
  passage?: string;
  options: string[]; // 4 choices
  correctIndex: number; // 0..3
}

export interface TestimonialItem {
  id: string;
  studentName: string;
  city: string;
  levelLabel: string;
  quote: string;
  resultBadge?: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface MyanmarHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
}

export interface LandingMetricItem {
  value: string;
  label: string;
}

export interface LandingPricingTier {
  id: string;
  name: string;
  priceLabel: string;
  cadence: string;
  summary: string;
  features: string[];
  highlighted?: boolean;
  ctaLabel: string;
  ctaPath: string;
}

export interface LandingPageConfig {
  announcementEnabled?: boolean;
  announcementText?: string;
  heroKicker: string;
  heroHeadline: string;
  heroHighlight: string;
  heroSubheadline: string;
  heroPrimaryCtaLabel: string;
  heroSecondaryCtaLabel: string;
  heroPhotoUrl?: string;
  heroCaptionTitle: string;
  heroCaptionBody: string;
  studentsFrom?: string[];
  trustMetrics: LandingMetricItem[];
  aboutTitle: string;
  aboutBio: string;
  aboutCredentials: string[];
  aboutPhotoUrl?: string;
  aboutLanguages?: string[];
  aboutTrialTimes?: string[];
  pricingHeading: string;
  pricingSubheading: string;
  pricingTiers: LandingPricingTier[];
  telegramUrl: string;
  telegramLabel: string;
  tiktokUrl: string;
  youtubeUrl: string;
  showMetrics?: boolean;
  showPracticeShowcase?: boolean;
  showPricing?: boolean;
  showQuickInquiry?: boolean;
  showTestimonials?: boolean;
  showFaqs?: boolean;
}

export interface PublicSiteConfig {
  testimonials: TestimonialItem[];
  faqs: FaqItem[];
  holidays: MyanmarHoliday[];
  placementQuestions: PlacementQuestion[];
  privacyPolicy: string;
  termsOfService: string;
  landingConfig?: LandingPageConfig;
  updatedAt: string;
}

export type TrialSlotStatus = 'Available' | 'Booked' | 'Completed' | 'Cancelled';

export interface TrialSlot {
  id: string;
  teacherId: string;
  teacherName: string;
  date: string; // YYYY-MM-DD
  startTimeMmt: string; // HH:mm
  endTimeMmt: string; // HH:mm
  startAtUtc?: string;
  endAtUtc?: string;
  createdInTimeZone?: string;
  meetingUrl?: string;
  status: TrialSlotStatus;
  bookedLeadId?: string;
  bookedStudentName?: string;
  bookedTimeZone?: string;
  updatedAt: string;
}

export type RescheduleStatus = 'Pending' | 'Approved' | 'Declined';

export interface RescheduleRequest {
  id: string;
  sessionId: string;
  classId: string;
  className: string;
  studentId: string;
  studentName: string;
  guardianUid?: string;
  teacherIds: string[];
  originalDate: string;
  originalTimeMmt: string;
  proposedDate: string;
  proposedTimeMmt: string;
  reason: string;
  status: RescheduleStatus;
  reviewedBy?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type AnnouncementScope = 'all' | 'level' | 'class' | 'individual';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  targetScope: AnnouncementScope;
  targetLevelId?: string;
  targetClassId?: string;
  targetStudentId?: string;
  pinned: boolean;
  readBy: string[]; // up to 200 UIDs
  authorUid: string;
  authorName: string;
  createdAt: string;
}

export interface DirectMessage {
  id: string;
  threadId: string; // e.g. thread_{studentId}_{teacherId} or thread_{studentId}_admin
  studentId: string;
  studentName: string;
  classId?: string;
  guardianUid?: string;
  teacherIds: string[];
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  readBy: string[];
  createdAt: string;
}

export type NotificationType =
  | 'class_reminder'
  | 'grade_posted'
  | 'invoice_due'
  | 'payment_verified'
  | 'announcement'
  | 'reschedule'
  | 'message'
  | 'lesson_updated'
  | 'general';

export interface AppNotification {
  id: string;
  recipientUid: string;
  type: NotificationType;
  title: string;
  body: string;
  linkPath?: string;
  linkTab?: string;
  read: boolean;
  createdAt: string;
}

export interface MessageTemplate {
  id: string;
  category: 'Welcome' | 'Payment reminder' | 'Missed class' | 'Congratulations' | 'Renewal' | 'Custom';
  title: string;
  body: string; // supports {name}, {class}, {amount}, {dueDate}, {date}, {time}
  updatedAt: string;
}

// ==========================================
// Phase 5A: User-Friendly + Full Manual Control
// ==========================================

export type CustomFieldTarget = 'student' | 'class' | 'lead';
export type CustomFieldType = 'text' | 'number' | 'date' | 'dropdown' | 'checkbox';

export interface CustomFieldDefinition {
  id: string;
  target: CustomFieldTarget;
  label: string;
  type: CustomFieldType;
  options?: string[]; // for dropdown
  required?: boolean;
}

export interface TrashItem {
  id: string;
  collectionName: string;
  originalId: string;
  label: string;
  payloadJson: string; // serialized full document snapshot
  deletedBy: string;
  deletedByEmail: string;
  reason?: string;
  deletedAt: string;
  expiresAt: string; // +30 days
}

export type VersionedEntityType = 'quiz' | 'lesson' | 'grade' | 'invoice' | 'settings' | 'class' | 'course' | 'student';

export interface VersionSnapshot {
  id: string;
  entityType: VersionedEntityType;
  entityId: string;
  entityLabel: string;
  snapshotJson: string;
  changedBy: string;
  changedByEmail: string;
  reason?: string;
  createdAt: string;
}

export type CommentBankSkill =
  | 'Grammar'
  | 'Vocabulary'
  | 'Reading'
  | 'Listening'
  | 'Writing'
  | 'Speaking'
  | 'Pronunciation'
  | 'General';

export interface CommentBankItem {
  id: string;
  skill: CommentBankSkill;
  levelId: string; // e.g. 'ALL', 'A1'..'C1'
  shortcut: string; // e.g. 'tense', 'fluency' (triggered by #tense)
  text: string;
  authorUid: string;
  updatedAt: string;
}

export interface ReusableRubric {
  id: string;
  title: string;
  skill: 'Writing' | 'Speaking' | 'General';
  levelId: string;
  description?: string;
  criteria: RubricCriterion[];
  maxScore: number;
  published: boolean;
  createdBy: string;
  updatedAt: string;
}

// ==========================================
// Part 6A: Content Studio (Lessons, Blocks, Templates, 4-Skill Assessments & Test Blueprints)
// ==========================================

export type ContentStatus =
  | 'draft'
  | 'waiting_approval'
  | 'published'
  | 'scheduled'
  | 'archived';

export type ContentVisibilityScope = 'all_level' | 'chosen_classes' | 'chosen_students' | 'selected_classes';

export type LessonBlockType =
  | 'heading'
  | 'text'
  | 'goals'
  | 'image'
  | 'video'
  | 'audio'
  | 'slides'
  | 'file'
  | 'pdf'
  | 'practice_website'
  | 'practice_embed'
  | 'vocabulary'
  | 'vocab_list'
  | 'grammar'
  | 'pronunciation'
  | 'quiz'
  | 'quiz_embed'
  | 'assignment'
  | 'discussion'
  | 'live_class'
  | 'divider'
  | 'teacher_note';

export interface VocabularyCardItem {
  id: string;
  word: string;
  partOfSpeech: string;
  meaning: string;
  example: string;
  audioUrl?: string;
}

export interface PronunciationCardItem {
  id: string;
  word: string;
  stressPattern: string;
  ipa?: string;
  audioUrl?: string;
}

export interface DiscussionReplyItem {
  id: string;
  authorUid: string;
  authorName: string;
  body: string;
  score?: number;
  maxScore?: number;
  teacherFeedback?: string;
  createdAt: string;
}

export type BlockVisibilityWindow =
  | 'before_class'
  | 'during_class'
  | 'after_class'
  | 'always'
  | 'hidden';

export type BlockAssignTarget = 'all_students' | 'chosen_students' | 'all';

export interface LessonBlockLinkItem {
  id: string;
  label: string;
  url: string;
}

export interface LessonBlock {
  id: string;
  type: LessonBlockType;
  title?: string;
  stageLabel?: string; // e.g. Lead-in, Warm-up, Pre-teach, Gist, Detail, Clarification, Controlled practice, Freer practice, DEC, Homework
  order?: number;
  // Block visibility & per-student assignment (Part B2 & B4)
  visibilityWindow?: BlockVisibilityWindow; // default 'always'
  assignTo?: BlockAssignTarget; // default 'all_students'
  assignedStudentIds?: string[]; // when assignTo === 'chosen_students'
  // File upload metadata (Firebase Storage)
  fileName?: string;
  fileSizeBytes?: number;
  fileMimeType?: string;
  storagePath?: string;
  dueDateIso?: string;
  links?: LessonBlockLinkItem[];
  // Heading / Text / Goals / Teacher Note
  headingLevel?: 'h2' | 'h3';
  text?: string;
  body?: string;
  prompt?: string;
  maxPoints?: number;
  accentColor?: 'ink' | 'crimson' | 'gold' | 'blush';
  goals?: string[];
  // Media & Embeds
  url?: string;
  caption?: string;
  maxPlays?: number; // 0 = unlimited, 1, 2, 3
  transcript?: string;
  unitNumber?: number; // for practice_website
  // Vocabulary
  vocabItems?: VocabularyCardItem[];
  // Grammar box
  grammarForm?: string;
  grammarMeaning?: string;
  grammarExamples?: string[];
  grammarMistakes?: string[];
  // Pronunciation box
  pronunciationItems?: PronunciationCardItem[];
  // Quiz & Assignment links
  quizId?: string;
  assessmentId?: string;
  assignmentMode?: 'writing' | 'speaking' | 'file_link';
  wordLimit?: string;
  rubricId?: string;
  points?: number;
  // Discussion
  discussionPrompt?: string;
  discussionGraded?: boolean;
  discussionReplies?: DiscussionReplyItem[];
  // Live class link
  meetingUrl?: string;
  sessionDateTimeMmt?: string;
  durationMinutes?: number;
  // Sync provenance for zero-duplicate linking
  sourceItemId?: string;
  sourceCollection?: string;
}

export interface ClassLessonDoc {
  id: string; // e.g. cl_{classId}_{lessonKey}
  classId: string;
  className: string;
  levelId: string;
  unitNumber: number;
  unitTitle?: string;
  lessonCode?: string; // e.g. L1-A1-U01-1B
  shortLessonCode?: string; // e.g. 1B
  masterLessonId?: string;
  sessionId?: string;
  sessionNumber?: number;
  title: string;
  summary?: string;
  skill: QuestionSkill;
  lessonMode?: ClassLessonMode;
  isCustomised: boolean; // false = using master (auto-sync), true = customised for this class
  lastSyncedMasterAt?: string;
  lastSyncedMasterUpdatedAt?: string;
  practiceSetId?: string;
  canDoStatements?: string[];
  warmUpText?: string;
  version?: number;
  visibleFrom?: unknown;
  assignedStudentIds?: string[];
  blocks: LessonBlock[]; // Student-safe blocks (teacher_note blocks are stored in /lessonTeacherNotes)
  teacherIds: string[];
  studentIds: string[];
  guardianIds?: string[];
  updatedByUid: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface LessonTeacherNoteDoc {
  id: string; // e.g. tn_master_{lessonId} or tn_class_{classId}_{lessonKey}
  targetType?: 'master' | 'class';
  lessonId: string;
  classId?: string;
  lessonCode?: string;
  teacherIds: string[];
  notesText?: string;
  notes?: string;
  noteBlocks?: LessonBlock[];
  updatedByUid?: string;
  updatedBy?: string;
  updatedByName: string;
  updatedAt: string;
}

export interface ContentLessonDoc {
  id: string;
  nodeType: 'lesson';
  levelId: string;
  courseId: string;
  unitNumber: number;
  unitTitle?: string;
  lessonNumber?: number;
  lessonCode?: string; // e.g. L5-B2-U03-3A
  shortLessonCode?: string; // e.g. 3A
  lessonType?: string;
  countsAsClassDay?: boolean;
  dayNo?: number;
  objective?: string;
  grammar?: string;
  vocabulary?: string;
  pronunciation?: string;
  everydayEnglishOrWriting?: string;
  framework?: string;
  practiceSetId?: string; // e.g. L5-B2-U03-3A-PRAC
  title: string;
  summary?: string;
  canDoStatements?: string[];
  warmUpText?: string;
  version?: number;
  skill: QuestionSkill;
  order: number;
  status: ContentStatus;
  templateName?: string;
  blocks: LessonBlock[];
  // Right-panel Settings
  visibilityScope: ContentVisibilityScope;
  assignedClassIds: string[];
  assignedStudentIds: string[];
  releaseAt?: string; // YYYY-MM-DDTHH:mm (Myanmar Time)
  visibleFrom?: unknown;
  dueAt?: string;
  closeAt?: string;
  points: number;
  attemptsAllowed: number;
  prerequisiteItemId?: string;
  prerequisiteLabel?: string;
  prerequisiteMinPct?: number;
  prerequisiteOverrides?: Record<string, boolean>;
  differentiationGroup?: string;
  completionRequirement: 'view' | 'submit' | 'min_score';
  completionMinPct?: number;
  tags: string[];
  // Ownership & Locking
  authorUid: string;
  authorName: string;
  teacherIds: string[];
  locked?: boolean;
  approvalComment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LessonTemplateDoc {
  id: string;
  name: string;
  description: string;
  category: 'CELTA' | 'Skills' | 'Language' | 'Custom';
  skill: QuestionSkill;
  isBuiltIn?: boolean;
  blocks: LessonBlock[];
  authorUid: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListeningSectionMarker {
  id: string;
  label: string;
  startTime: string; // e.g. "00:00", "01:45"
}

export interface AssessmentSection {
  id: string;
  title: string;
  skill: QuestionSkill;
  instructions: string;
  timerMinutes: number; // 0 = untimed
  points: number; // auto-calculated or explicit max
  order: number;
  questions: QuizQuestion[];
  // Reading-specific
  passageTitle?: string;
  passageText?: string;
  autoParagraphNumbers?: boolean;
  paragraphLabelStyle?: 'numbers' | 'letters';
  cefrLabel?: string;
  // Listening-specific
  audioUrl?: string;
  maxPlays?: number; // 0 = unlimited, 1, 2
  sectionStartTimes?: ListeningSectionMarker[];
  transcript?: string; // Teacher-only until results are released
  // Writing-specific
  writingPrompt?: string;
  promptImageUrl?: string;
  minWords?: number;
  maxWords?: number;
  rubricId?: string;
  modelAnswer?: string; // Teacher-only until results are released
  enableAiOriginalityHint?: boolean;
  // Speaking-specific
  speakingPromptCard?: string;
  prepSeconds?: number; // default 60
  speakSeconds?: number; // default 120
  allowBrowserRecording?: boolean;
}

export interface StudioAssessment {
  id: string;
  title: string;
  levelId: string;
  courseId: string;
  unitNumber: number;
  skill: QuestionSkill;
  kind: 'skill_assessment' | 'sectioned_test';
  mode: 'practice' | 'test';
  examMode: boolean; // one attempt, full-screen, no going back to finished timed sections, autosaved, auto-submit
  status: ContentStatus;
  instructions?: string;
  sections: AssessmentSection[];
  totalPoints: number;
  totalTimerMinutes: number;
  blueprintId?: string;
  blueprintName?: string;
  // Right-panel Settings
  visibilityScope: ContentVisibilityScope;
  assignedClassIds: string[];
  assignedStudentIds: string[];
  releaseAt?: string;
  dueAt?: string;
  closeAt?: string;
  attemptsAllowed: number;
  passingScorePct: number;
  showAnswersMode: 'after_submit' | 'after_close' | 'never';
  resultsReleased: boolean;
  countsTowardGrade: boolean;
  prerequisiteItemId?: string;
  prerequisiteLabel?: string;
  prerequisiteMinPct?: number;
  prerequisiteOverrides?: Record<string, boolean>;
  differentiationGroup?: string;
  completionRequirement: 'view' | 'submit' | 'min_score';
  completionMinPct?: number;
  tags: string[];
  // Ownership & Locking
  authorUid: string;
  authorName: string;
  teacherIds: string[];
  locked?: boolean;
  approvalComment?: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface TestBlueprintSectionSpec {
  id: string;
  title: string;
  skill: QuestionSkill;
  points: number;
  timerMinutes: number;
  instructions: string;
}

export interface TestBlueprintDoc {
  id: string;
  name: string;
  description: string;
  isBuiltIn?: boolean;
  examModeDefault: boolean;
  sections: TestBlueprintSectionSpec[];
  totalPoints: number;
  authorUid: string;
  updatedAt: string;
}

// ==========================================
// Part 6B: Content Studio Import Jobs & Approval Workflow
// ==========================================

export interface ImportJobDoc {
  id: string;
  fileName: string;
  importType: 'questions' | 'lessons';
  rowsTotal: number;
  rowsOk: number;
  rowsFailed: number;
  rowsSkipped: number;
  quizzesCreated?: number;
  lessonsCreated?: number;
  targetLevelId?: string;
  importedByUid: string;
  importedByName: string;
  summary: string;
  createdAt: string;
}

export interface ContentApprovalDoc {
  id: string;
  itemKind: 'lesson' | 'assessment';
  itemId: string;
  itemTitle: string;
  levelId: string;
  unitNumber: number;
  authorUid: string;
  authorName: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewerUid?: string;
  reviewerName?: string;
  comment?: string;
  submittedAt: string;
  reviewedAt?: string;
}

// ==========================================
// Part 7: Practice Hub, Mastery, Streaks, XP & Badges
// ==========================================

export interface MasteryUnitStats {
  attempted: number;
  done: number;
  total: number;
  bestPct: number;
  avgPct: number;
  stars: number;
}

export interface MasteryBucketStats {
  earned: number;
  possible: number;
  pct: number;
  attempts: number;
}

export interface StudentMasteryDoc {
  id: string; // equals studentId
  studentId: string;
  studentName: string;
  nickname?: string;
  guardianUid?: string;
  classId?: string;
  levelId: string;
  teacherIds: string[];
  xp: number;
  streakDays: number;
  lastPractisedDate?: string; // YYYY-MM-DD (Asia/Yangon)
  practisedDates: string[]; // up to 60 recent dates
  weeklyMinutes: number;
  badges: string[];
  byUnit: Record<string, MasteryUnitStats>;
  bySkill: Record<string, MasteryBucketStats>;
  byTag: Record<string, MasteryBucketStats>;
  isDemoPart7?: boolean;
  updatedAt: string;
}

export interface SeedStatusDoc {
  empowerStructure?: {
    version: number;
    count: number;
    loadedAt: string;
  };
  lessonPractice?: {
    version: number;
    count: number;
    setsCount: number;
    loadedAt: string;
  };
  b2UnitBank?: {
    version: number;
    count: number;
    setsCount: number;
    loadedAt: string;
  };
  updatedAt?: string;
}

// ==========================================
// Part 8: Interactive Role-Locked "How to Use" Walkthrough Guides
// ==========================================

export type GuidePortalRole = 'student' | 'teacher' | 'owner' | 'guardian';

export interface GuideMiniCard {
  titleEn: string;
  titleMy: string;
  descEn: string;
  descMy: string;
}

export interface GuideStepConfig {
  id: string;
  order: number;
  iconName: string;
  estimatedMinutes: number;
  tabNameEn: string;
  tabNameMy: string;
  titleEn: string;
  titleMy: string;
  descriptionEn: string;
  descriptionMy: string;
  openButtonLabelEn: string;
  openButtonLabelMy: string;
  targetTab: string;
  spotlightId: string;
  spotlightTextEn: string;
  spotlightTextMy: string;
  miniCards: [GuideMiniCard, GuideMiniCard, GuideMiniCard];
  tipEn: string;
  tipMy: string;
  hidden?: boolean;
}

export interface RoleGuideConfig {
  role: GuidePortalRole;
  steps: GuideStepConfig[];
}

export interface GuidesSettingsDoc {
  roleGuides: Record<GuidePortalRole, GuideStepConfig[]>;
  updatedAt: string;
}

// ==========================================
// Part 9: Live Student Activity Monitor (Presence & Activity Events)
// ==========================================

export type StudentPresenceStatus = 'online' | 'idle' | 'offline';

export interface StudentPresenceDoc {
  studentId: string;
  studentName: string;
  status: StudentPresenceStatus;
  lastActiveAt: unknown; // Firestore serverTimestamp() / Timestamp / ISO string in memory
  currentPage: string;
  currentActivity: string;
  currentSetId?: string;
  currentSetTitle?: string;
  currentLessonCode?: string;
  currentQuestionIndex?: number;
  currentTotalQuestions?: number;
  currentScoreSoFar?: number;
  classId?: string;
  className?: string;
  levelId?: string;
  teacherIds: string[];
  country?: string;
  timeZone?: string;
  updatedAt: string;
}

export type StudentActivityEventType =
  | 'signed_in'
  | 'opened_lesson'
  | 'opened_practice_set'
  | 'answered_question'
  | 'skipped_speaking'
  | 'submitted_set'
  | 'submitted_writing_speaking'
  | 'joined_live_class'
  | 'viewed_results'
  | 'viewed_invoice'
  | 'viewed_paid_invoice'
  | 'uploaded_payment_proof';

export interface StudentActivityEvent {
  id: string;
  studentId: string;
  studentName: string;
  classId?: string;
  className?: string;
  levelId?: string;
  teacherIds: string[];
  type: StudentActivityEventType;
  lessonCode?: string;
  setId?: string;
  setTitle?: string;
  details: string;
  scorePct?: number;
  isCorrect?: boolean;
  timeTakenSec?: number;
  questionIndex?: number;
  totalQuestions?: number;
  createdAt: unknown; // Firestore serverTimestamp() / Timestamp
  createdAtIso: string;
}

// ==========================================
// Part 10: Owner-Editable Website Courses (/websiteCourses)
// ==========================================

export type WebsiteCourseLevelLabel = 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'C1';
export type WebsiteCourseFormat = 'Group' | '1-on-1' | 'Free community';
export type WebsiteCourseCurrency = 'MMK' | 'THB' | 'USD' | 'SGD' | 'IDR';
export type WebsiteCourseCtaTargetType = 'enroll_form' | 'join_code' | 'external_link';
export type WebsiteCourseStatus = 'published' | 'draft';

export interface WebsiteCourse {
  id: string;
  title: string;
  titleMy?: string;
  description: string;
  descriptionMy?: string;
  levelLabel: WebsiteCourseLevelLabel;
  format: WebsiteCourseFormat;
  durationWeeks: number;
  badgeText?: string;
  badgeTextMy?: string;
  scheduleDays: string[];
  startTimeMmt: string; // HH:mm in schoolTimeZone (Asia/Yangon)
  schoolTimeZone: string; // 'Asia/Yangon'
  flexibleSchedule: boolean;
  priceAmount: number;
  currency: WebsiteCourseCurrency;
  isFree: boolean;
  priceNote?: string;
  priceNoteMy?: string;
  buttonText: string;
  buttonTextMy?: string;
  ctaTargetType: WebsiteCourseCtaTargetType;
  ctaJoinCode?: string;
  ctaExternalUrl?: string;
  linkedClassId?: string;
  visible: boolean;
  status: WebsiteCourseStatus;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// Part 11: Client Error Logging (/errorLogs)
// ==========================================

export interface ErrorLogEntry {
  id: string;
  message: string;
  stack: string;
  route: string;
  userId: string;
  userEmail: string;
  userRole: string;
  componentName: string;
  createdAt: string;
}



