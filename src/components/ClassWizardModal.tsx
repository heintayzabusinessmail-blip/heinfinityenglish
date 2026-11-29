import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Globe,
  GripVertical,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ClassDurationPreset,
  ClassPriceBillingMode,
  ClassSession,
  Coupon,
  Course,
  CustomFieldDefinition,
  LessonItem,
  LessonPlanMode,
  Level,
  MyanmarHoliday,
  PricePlan,
  Quiz,
  SpeakingMode,
  UserProfile,
} from '../types/hq';
import { TooltipHint } from './UxPrimitives';
import {
  buildAutoScheduleForLevel,
  computeSkippedDatesToShiftLesson,
  ensureEmpowerStructureLoaded,
  EXTRA_TOPIC_SUGGESTIONS,
  formatLevelDisplayCode,
  getLevelTemplateSummary,
  getRealUnitTopicsForLevel,
  isSameLevel,
  SessionLessonAssignment,
} from '../utils/levelTemplateEngine';
import {
  computeEndDateForDurationMonths,
  detectDurationPreset,
  formatDurationSummaryLabel,
  formatSessionLocalTime,
} from '../utils/worldTime';
import { generateJoinCode } from '../utils/myanmar';
import {
  DURATION_PRESET_OPTIONS,
  SessionSetLessonModal,
} from './ClassScheduleLessonsModal';

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COVER_COLORS = [
  { hex: '#8A1F31', name: 'Heinfinity Crimson' },
  { hex: '#1B1B1F', name: 'Charcoal Ink' },
  { hex: '#1E4D3B', name: 'Forest Green' },
  { hex: '#2B4570', name: 'Royal Navy' },
  { hex: '#9A4A1C', name: 'Warm Terracotta' },
  { hex: '#5B2A86', name: 'Plum Purple' },
];

const STUDENT_PREVIEW_TIMEZONES = [
  { tz: 'Asia/Bangkok', label: 'Thailand / Vietnam (Bangkok · UTC+7)' },
  { tz: 'Asia/Singapore', label: 'Singapore / Malaysia (UTC+8)' },
  { tz: 'Asia/Tokyo', label: 'Japan / Korea (Tokyo · UTC+9)' },
  { tz: 'Asia/Dubai', label: 'UAE / Dubai (UTC+4)' },
  { tz: 'Europe/London', label: 'UK / London (GMT/BST)' },
  { tz: 'America/New_York', label: 'US Eastern (New York)' },
  { tz: 'America/Los_Angeles', label: 'US Pacific (Los Angeles)' },
  { tz: 'Australia/Sydney', label: 'Australia (Sydney)' },
  { tz: 'Asia/Yangon', label: 'Myanmar (Yangon · UTC+6:30)' },
];

const DRAFT_KEY = 'heinfinity_class_wizard_draft_v2';

const STEP_LABELS = [
  '1. Basics',
  '2. Schedule',
  '3. Teachers',
  '4. Price',
  '5. Content',
  '6. Students',
];

function computeEndTime(startTime: string, durationMinutes: number): string {
  const [hStr, mStr] = (startTime || '19:30').split(':');
  const startTotal = (Number(hStr) || 19) * 60 + (Number(mStr) || 0);
  const endTotal = (startTotal + (Number(durationMinutes) || 60)) % (24 * 60);
  const eh = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const em = String(endTotal % 60).padStart(2, '0');
  return `${eh}:${em}`;
}

export function formatTeacherOptionLabel(t: UserProfile): string {
  const baseName = t.displayName || 'Teacher';
  if (t.role === 'owner') {
    const clean = baseName.replace(/\s*\(Owner\)\s*$/i, '').trim();
    return `${clean} (Owner)`;
  }
  if (t.isVolunteer) {
    return `${baseName} (Volunteer · 0 Ks)`;
  }
  return `${baseName} (Teacher)`;
}

export interface ClassWizardResult {
  cohort: ClassCohort;
  sessions: ClassSession[];
  copiedLessons: LessonItem[];
  copiedQuizzes: Quiz[];
  importedStudents: Array<{ name: string; email: string; phone?: string }>;
}

export function ClassWizardModal({
  open,
  editingCohort,
  levels,
  courses,
  teachers,
  pricePlans,
  coupons,
  existingClasses,
  allLessons,
  allQuizzes,
  holidays,
  classCustomFields,
  onClose,
  onSave,
  onPreviewCreated,
}: {
  open: boolean;
  editingCohort?: ClassCohort | null;
  levels: Level[];
  courses: Course[];
  teachers: UserProfile[];
  pricePlans: PricePlan[];
  coupons: Coupon[];
  existingClasses: ClassCohort[];
  allLessons: LessonItem[];
  allQuizzes: Quiz[];
  holidays: MyanmarHoliday[];
  classCustomFields: CustomFieldDefinition[];
  onClose: () => void;
  onSave: (result: ClassWizardResult) => Promise<ClassCohort | void>;
  onPreviewCreated?: (cohort: ClassCohort) => void;
}) {
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState('');
  const [createdCohort, setCreatedCohort] = useState<ClassCohort | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [structureReadyTick, setStructureReadyTick] = useState(0);

  // Step 1: Basics
  const [levelId, setLevelId] = useState(editingCohort?.levelId || levels[0]?.id || 'B2');
  const [courseId, setCourseId] = useState(editingCohort?.courseId || courses[0]?.id || '');
  const [name, setName] = useState(editingCohort?.name || '');
  const [classType, setClassType] = useState<'group' | '1-on-1' | 'free-charity'>(
    editingCohort?.type || 'group'
  );
  const [capacity, setCapacity] = useState(editingCohort?.capacity || 10);
  const [waitlistEnabled, setWaitlistEnabled] = useState(editingCohort?.waitlistEnabled ?? true);
  const [coverColor, setCoverColor] = useState(editingCohort?.coverColor || '#8A1F31');
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean>>(
    editingCohort?.customFields || {}
  );

  // Step 2: Schedule (Manual Start & End Date — set by the Owner, never overwritten by lesson count)
  const [scheduleDays, setScheduleDays] = useState<string[]>(
    editingCohort?.scheduleDays || ['Tue', 'Thu']
  );
  const [startTimeMmt, setStartTimeMmt] = useState(editingCohort?.scheduleTimeMmt || '19:00');
  const [durationMinutes, setDurationMinutes] = useState(editingCohort?.durationMinutes || 90);
  const [startDate, setStartDate] = useState(editingCohort?.startDate || '2026-12-01');
  const [endDate, setEndDate] = useState(
    editingCohort?.endDate || computeEndDateForDurationMonths('2026-12-01', 3)
  );
  const [durationPreset, setDurationPreset] = useState<ClassDurationPreset>(
    editingCohort?.durationPreset ||
      (editingCohort
        ? detectDurationPreset(editingCohort.startDate, editingCohort.endDate)
        : '3m')
  );
  const [meetingUrl, setMeetingUrl] = useState(editingCohort?.meetingUrl || 'https://zoom.us/j/');
  const [skipHolidays, setSkipHolidays] = useState<string[]>(holidays.map((h) => h.date));
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [newExtraDate, setNewExtraDate] = useState('2026-12-15');
  const [newExtraTopic, setNewExtraTopic] = useState('Extra Speaking Review');

  // Step 3: Teachers
  const [mainTeacherId, setMainTeacherId] = useState(
    editingCohort?.teacherIds?.[0] || teachers[0]?.uid || ''
  );
  const [coTeacherId, setCoTeacherId] = useState(editingCohort?.teacherIds?.[1] || '');
  const [volunteerTeacherId, setVolunteerTeacherId] = useState(editingCohort?.teacherIds?.[2] || '');

  // Step 4: Price & Billing Mode
  const [isFree, setIsFree] = useState(
    editingCohort?.type === 'free-charity' || (editingCohort?.priceMmk === 0 && editingCohort?.pricePlanId === 'free')
  );
  const [pricePlanId, setPricePlanId] = useState(
    editingCohort?.pricePlanId || pricePlans[0]?.id || ''
  );
  const [priceBillingMode, setPriceBillingMode] = useState<ClassPriceBillingMode>(
    editingCohort?.priceBillingMode || 'per_course'
  );
  const [customPriceMmk, setCustomPriceMmk] = useState(
    editingCohort?.priceMmk ?? pricePlans[0]?.amountMmk ?? 180000
  );
  const [discountLabel, setDiscountLabel] = useState(editingCohort?.discountLabel || '');

  // Step 5: Lesson Plan Mode & Content
  const [lessonPlanMode, setLessonPlanMode] = useState<LessonPlanMode>(
    editingCohort?.lessonPlanMode ||
      (editingCohort?.type === '1-on-1' ? 'flexible' : 'empower_order')
  );
  const [selectedLessonCodes, setSelectedLessonCodes] = useState<string[]>(
    editingCohort?.selectedLessonCodes || []
  );
  const [sessionAssignments, setSessionAssignments] = useState<
    Record<string, SessionLessonAssignment>
  >({});
  const [pickerSessionDate, setPickerSessionDate] = useState<string | null>(null);
  const [contentMode, setContentMode] = useState<'empty' | 'level' | 'class'>('level');
  const [sourceClassId, setSourceClassId] = useState(existingClasses[0]?.id || '');
  const [showAllLevelsForCopyClass, setShowAllLevelsForCopyClass] = useState(false);
  const [includeOptionalLessons, setIncludeOptionalLessons] = useState<boolean>(
    editingCohort?.includeOptionalLessons ?? true
  );
  const [defaultReleaseMode, setDefaultReleaseMode] = useState<'follow_schedule' | 'open_now' | 'hidden'>(
    editingCohort?.defaultReleaseMode || 'follow_schedule'
  );
  const [defaultSpeakingMode, setDefaultSpeakingMode] = useState<SpeakingMode>(
    editingCohort?.defaultSpeakingMode || 'optional'
  );
  const [customOrderedLessonCodes, setCustomOrderedLessonCodes] = useState<string[]>([]);
  const [customSkippedDates, setCustomSkippedDates] = useState<string[]>(
    editingCohort?.skippedDates || []
  );
  const [draggedLessonCode, setDraggedLessonCode] = useState<string | null>(null);
  const [draggedSessionDate, setDraggedSessionDate] = useState<string | null>(null);
  const [previewStudentTz, setPreviewStudentTz] = useState<string>('Asia/Bangkok');
  const [topics, setTopics] = useState<string[]>(editingCohort?.topics || []);
  const [newTopicText, setNewTopicText] = useState('');

  // Step 6: Students & Join Code
  const [joinCode, setJoinCode] = useState(
    editingCohort?.joinCode || generateJoinCode(editingCohort?.levelId || 'B2', editingCohort?.name || 'Class')
  );
  const [joinCodeExpiresAt, setJoinCodeExpiresAt] = useState(
    editingCohort?.joinCodeExpiresAt || editingCohort?.endDate || computeEndDateForDurationMonths('2026-12-01', 3)
  );
  const [directEmail, setDirectEmail] = useState('');
  const [directName, setDirectName] = useState('');
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [importedStudents, setImportedStudents] = useState<
    Array<{ name: string; email: string; phone?: string }>
  >([]);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Ensure Empower CSV structure is loaded into memory
  useEffect(() => {
    if (!open) return;
    let mounted = true;
    ensureEmpowerStructureLoaded().then(() => {
      if (mounted) setStructureReadyTick((t) => t + 1);
    });
    return () => {
      mounted = false;
    };
  }, [open]);

  // Helper to apply level change in Step 1 (updates Step 5 template, topics, course, and join code immediately)
  const handleSelectLevel = (nextLevelId: string) => {
    setLevelId(nextLevelId);
    setCustomOrderedLessonCodes([]);
    setSelectedLessonCodes([]);
    const matchingCourse = courses.find((c) => isSameLevel(c.levelId, nextLevelId));
    if (matchingCourse) {
      setCourseId(matchingCourse.id);
    }
    const realUnits = getRealUnitTopicsForLevel(nextLevelId, allLessons);
    setTopics((prev) => {
      const keptExtras = prev.filter((t) =>
        (EXTRA_TOPIC_SUGGESTIONS as readonly string[]).includes(t)
      );
      return Array.from(new Set([...realUnits, ...keptExtras]));
    });
    if (!editingCohort) {
      setJoinCode(generateJoinCode(nextLevelId, name || 'Class'));
    }
  };

  // Initialize / restore draft when modal opens
  useEffect(() => {
    if (!open) return;
    setCreatedCohort(null);
    setStep(0);
    if (editingCohort) {
      setLevelId(editingCohort.levelId);
      setCourseId(editingCohort.courseId);
      setName(editingCohort.name);
      setClassType(editingCohort.type);
      setCapacity(editingCohort.capacity);
      setWaitlistEnabled(editingCohort.waitlistEnabled);
      setCoverColor(editingCohort.coverColor || '#8A1F31');
      setCustomValues(editingCohort.customFields || {});
      setScheduleDays(editingCohort.scheduleDays || ['Tue', 'Thu']);
      setStartTimeMmt(editingCohort.scheduleTimeMmt || '19:00');
      setDurationMinutes(editingCohort.durationMinutes || 90);
      setStartDate(editingCohort.startDate);
      setEndDate(editingCohort.endDate);
      setDurationPreset(
        editingCohort.durationPreset ||
          detectDurationPreset(editingCohort.startDate, editingCohort.endDate)
      );
      setMeetingUrl(editingCohort.meetingUrl || '');
      setMainTeacherId(editingCohort.teacherIds[0] || teachers[0]?.uid || '');
      setCoTeacherId(editingCohort.teacherIds[1] || '');
      setVolunteerTeacherId(editingCohort.teacherIds[2] || '');
      setIsFree(editingCohort.type === 'free-charity' || editingCohort.priceMmk === 0);
      setPricePlanId(editingCohort.pricePlanId || pricePlans[0]?.id || '');
      setPriceBillingMode(editingCohort.priceBillingMode || 'per_course');
      setCustomPriceMmk(editingCohort.priceMmk ?? 0);
      setDiscountLabel(editingCohort.discountLabel || '');
      setLessonPlanMode(
        editingCohort.lessonPlanMode ||
          (editingCohort.type === '1-on-1' ? 'flexible' : 'empower_order')
      );
      setSelectedLessonCodes(editingCohort.selectedLessonCodes || []);
      setIncludeOptionalLessons(editingCohort.includeOptionalLessons ?? true);
      setDefaultReleaseMode(editingCohort.defaultReleaseMode || 'follow_schedule');
      setDefaultSpeakingMode(editingCohort.defaultSpeakingMode || 'optional');
      setCustomSkippedDates(editingCohort.skippedDates || []);
      setCustomOrderedLessonCodes([]);
      const realUnits = getRealUnitTopicsForLevel(editingCohort.levelId, allLessons);
      setTopics(
        editingCohort.topics && editingCohort.topics.length > 0
          ? editingCohort.topics
          : realUnits
      );
      setJoinCode(editingCohort.joinCode);
      setJoinCodeExpiresAt(editingCohort.joinCodeExpiresAt || editingCohort.endDate);
      setImportedStudents([]);
      setContentMode(
        editingCohort.lessonPlanMode === 'no_lesson_link' ? 'empty' : 'level'
      );
      return;
    }

    const defaultLvl = levels[0]?.id || 'B2';
    const defaultCourse =
      courses.find((c) => isSameLevel(c.levelId, defaultLvl))?.id ||
      courses[0]?.id ||
      `course_${defaultLvl.toLowerCase()}`;
    const defaultStart = '2026-12-01';
    const defaultEnd = computeEndDateForDurationMonths(defaultStart, 3);
    setWizardError(null);
    setLevelId(defaultLvl);
    setCourseId(defaultCourse);
    setName('');
    setMainTeacherId(teachers[0]?.uid || '');
    setCoTeacherId('');
    setVolunteerTeacherId('');
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setDurationPreset('3m');
    setJoinCode(generateJoinCode(defaultLvl, 'Class'));
    setJoinCodeExpiresAt(defaultEnd);
    setLessonPlanMode('empower_order');
    setSelectedLessonCodes([]);
    setSessionAssignments({});
    setContentMode('level');
    setIncludeOptionalLessons(true);
    setDefaultReleaseMode('follow_schedule');
    setDefaultSpeakingMode('optional');
    setCustomOrderedLessonCodes([]);
    setCustomSkippedDates([]);
    setImportedStudents([]);
    setTopics(getRealUnitTopicsForLevel(defaultLvl, allLessons));

    // Check saved draft for new class
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.name) setName(d.name);
        if (d.levelId) {
          setLevelId(d.levelId);
          setTopics(
            Array.isArray(d.topics) && d.topics.length > 0
              ? d.topics
              : getRealUnitTopicsForLevel(d.levelId, allLessons)
          );
        }
        if (d.courseId) setCourseId(d.courseId);
        if (d.classType) setClassType(d.classType);
        if (d.capacity) setCapacity(d.capacity);
        if (typeof d.waitlistEnabled === 'boolean') setWaitlistEnabled(d.waitlistEnabled);
        if (d.coverColor) setCoverColor(d.coverColor);
        if (Array.isArray(d.scheduleDays)) setScheduleDays(d.scheduleDays);
        if (d.startTimeMmt) setStartTimeMmt(d.startTimeMmt);
        if (d.durationMinutes) setDurationMinutes(d.durationMinutes);
        if (d.startDate) setStartDate(d.startDate);
        if (d.endDate) {
          setEndDate(d.endDate);
          setJoinCodeExpiresAt(d.joinCodeExpiresAt || d.endDate);
        }
        if (d.durationPreset) setDurationPreset(d.durationPreset);
        if (d.lessonPlanMode) setLessonPlanMode(d.lessonPlanMode);
        if (d.priceBillingMode) setPriceBillingMode(d.priceBillingMode);
        if (d.meetingUrl) setMeetingUrl(d.meetingUrl);
        if (d.contentMode) setContentMode(d.contentMode);
        if (typeof d.includeOptionalLessons === 'boolean') {
          setIncludeOptionalLessons(d.includeOptionalLessons);
        }
        if (d.defaultReleaseMode) setDefaultReleaseMode(d.defaultReleaseMode);
        if (d.defaultSpeakingMode) setDefaultSpeakingMode(d.defaultSpeakingMode);
        setSavedLabel('Draft restored');
      }
    } catch {
      // Ignore corrupted localStorage
    }
  }, [open, editingCohort]);

  // Refresh real topics once structure CSV finishes loading if topics are empty or legacy placeholder
  useEffect(() => {
    if (!open) return;
    const isLegacyPlaceholder =
      topics.length === 0 ||
      (topics.length <= 4 &&
        topics.every((t) => ['Unit 1', 'Unit 2', 'Speaking club', 'Exam prep'].includes(t)));
    if (isLegacyPlaceholder) {
      const realUnits = getRealUnitTopicsForLevel(levelId, allLessons);
      if (realUnits.length > 0) {
        setTopics(realUnits);
      }
    }
  }, [open, levelId, allLessons, structureReadyTick]);

  // Candidate classes for "Copy from another class"
  const copyableClasses = useMemo(() => {
    const others = existingClasses.filter((c) => c.id !== editingCohort?.id);
    if (showAllLevelsForCopyClass) {
      return [...others].sort((a, b) => {
        const aSame = isSameLevel(a.levelId, levelId) ? 0 : 1;
        const bSame = isSameLevel(b.levelId, levelId) ? 0 : 1;
        return aSame - bSame;
      });
    }
    return others.filter((c) => isSameLevel(c.levelId, levelId));
  }, [existingClasses, editingCohort?.id, levelId, showAllLevelsForCopyClass]);

  useEffect(() => {
    if (contentMode === 'class') {
      if (!copyableClasses.some((c) => c.id === sourceClassId)) {
        setSourceClassId(copyableClasses[0]?.id || '');
      }
    }
  }, [contentMode, copyableClasses, sourceClassId]);

  const handleSelectSourceClassToCopy = (clsId: string) => {
    setSourceClassId(clsId);
    const src = existingClasses.find((c) => c.id === clsId);
    if (!src) return;
    if (src.scheduleDays?.length) setScheduleDays(src.scheduleDays);
    if (src.scheduleTimeMmt) setStartTimeMmt(src.scheduleTimeMmt);
    if (src.durationMinutes) setDurationMinutes(src.durationMinutes);
    if (src.defaultReleaseMode) setDefaultReleaseMode(src.defaultReleaseMode);
    if (src.defaultSpeakingMode) setDefaultSpeakingMode(src.defaultSpeakingMode);
    if (typeof src.includeOptionalLessons === 'boolean') {
      setIncludeOptionalLessons(src.includeOptionalLessons);
    }
    if (src.lessonPlanMode) setLessonPlanMode(src.lessonPlanMode);
    if (src.topics?.length) setTopics(src.topics);
    if (src.skippedDates?.length) setCustomSkippedDates(src.skippedDates);
  };

  // Level Template Summary for the currently picked level in Step 1
  const templateSummary = useMemo(
    () => getLevelTemplateSummary(levelId, includeOptionalLessons),
    [levelId, includeOptionalLessons, structureReadyTick]
  );

  // Auto-Schedule calculation strictly bounded between manual startDate and manual endDate!
  const autoScheduleResult = useMemo(() => {
    const effectiveLevelId =
      contentMode === 'class' && sourceClassId
        ? existingClasses.find((c) => c.id === sourceClassId)?.levelId || levelId
        : levelId;

    const effectivePlanMode: LessonPlanMode =
      contentMode === 'empty' ? 'no_lesson_link' : lessonPlanMode;

    return buildAutoScheduleForLevel({
      levelId: effectiveLevelId,
      classId: editingCohort?.id || '',
      className: name || `${formatLevelDisplayCode(effectiveLevelId)} Class`,
      startDate,
      endDate,
      lessonPlanMode: effectivePlanMode,
      selectedLessonCodes: selectedLessonCodes.length > 0 ? selectedLessonCodes : undefined,
      sessionAssignments,
      scheduleDays,
      startTimeMmt,
      durationMinutes,
      meetingUrl,
      skipHolidayDates: skipHolidays,
      customSkippedDates,
      includeOptionalLessons,
      customLessonOrder: customOrderedLessonCodes.length > 0 ? customOrderedLessonCodes : undefined,
      allLessons,
      allQuizzes,
    });
  }, [
    contentMode,
    sourceClassId,
    existingClasses,
    levelId,
    editingCohort?.id,
    name,
    startDate,
    endDate,
    lessonPlanMode,
    selectedLessonCodes,
    sessionAssignments,
    scheduleDays,
    startTimeMmt,
    durationMinutes,
    meetingUrl,
    skipHolidays,
    customSkippedDates,
    includeOptionalLessons,
    customOrderedLessonCodes,
    allLessons,
    allQuizzes,
    structureReadyTick,
  ]);

  // Regenerate Step 2 sessions preview strictly from autoScheduleResult.sessions (NEVER overwriting endDate!)
  useEffect(() => {
    if (!open) return;
    setSessions(autoScheduleResult.sessions);
  }, [open, autoScheduleResult]);

  // Autosave every 10 seconds while open
  const saveDraftNow = (manual = false) => {
    if (editingCohort || createdCohort) return;
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          name,
          levelId,
          courseId,
          classType,
          capacity,
          waitlistEnabled,
          coverColor,
          scheduleDays,
          startTimeMmt,
          durationMinutes,
          startDate,
          endDate,
          durationPreset,
          lessonPlanMode,
          priceBillingMode,
          joinCodeExpiresAt,
          meetingUrl,
          contentMode,
          includeOptionalLessons,
          defaultReleaseMode,
          defaultSpeakingMode,
          topics,
          savedAt: new Date().toISOString(),
        })
      );
      setSavedLabel(manual ? 'Draft saved ✓' : 'Saved ✓');
    } catch {
      // Ignore storage quota
    }
  };

  useEffect(() => {
    if (!open || editingCohort || createdCohort) return;
    const timer = window.setInterval(() => {
      saveDraftNow(false);
    }, 10000);
    return () => window.clearInterval(timer);
  });

  const filteredCourses = useMemo(
    () => courses.filter((c) => !levelId || isSameLevel(c.levelId, levelId)),
    [courses, levelId]
  );

  // Drag-and-drop or date shift handlers for the Auto-Schedule Table
  const scheduledRowsOnly = useMemo(
    () => autoScheduleResult.rows.filter((r) => r.scheduledAsClassDay),
    [autoScheduleResult.rows]
  );

  const handleDropLessonOnTarget = (sourceLessonCode: string, targetLessonCode: string) => {
    if (!sourceLessonCode || !targetLessonCode || sourceLessonCode === targetLessonCode) return;
    const currentOrder =
      customOrderedLessonCodes.length > 0
        ? [...customOrderedLessonCodes]
        : autoScheduleResult.rows.map((r) => r.lessonCode);
    const fromIdx = currentOrder.indexOf(sourceLessonCode);
    const toIdx = currentOrder.indexOf(targetLessonCode);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = currentOrder.splice(fromIdx, 1);
    currentOrder.splice(toIdx, 0, moved);
    setCustomOrderedLessonCodes(currentOrder);
  };

  const handleSwapWizardSessionAssignments = (dateA: string, dateB: string) => {
    if (!dateA || !dateB || dateA === dateB) return;
    const sessA = sessions.find((s) => s.date === dateA);
    const sessB = sessions.find((s) => s.date === dateB);
    if (!sessA || !sessB) return;

    const toAssignment = (s: ClassSession): SessionLessonAssignment => ({
      kind: s.sessionKind || (s.lessonCode ? 'lesson' : 'custom_topic'),
      lessonCode: s.lessonCode,
      lessonLevelId: s.lessonLevelId,
      lessonTitle: s.lessonTitle,
      practiceSetId: s.practiceSetId,
      studioLessonId: s.studioLessonId,
      topic: s.topic,
      practiceReleaseMode: s.practiceReleaseMode || 'follow_session_date',
    });

    setSessionAssignments((prev) => ({
      ...prev,
      [dateA]: toAssignment(sessB),
      [dateB]: toAssignment(sessA),
    }));
  };

  const handleSkipSingleDate = (dateIso: string) => {
    if (!dateIso) return;
    setCustomSkippedDates((prev) => (prev.includes(dateIso) ? prev : [...prev, dateIso].sort()));
  };

  const handleChangeRowDate = (rowIndexInScheduled: number, newDateIso: string) => {
    if (!newDateIso) return;
    const oldDateIso = scheduledRowsOnly[rowIndexInScheduled]?.dateIso || '';
    if (!oldDateIso) return;
    if (newDateIso < oldDateIso) {
      setCustomSkippedDates((prev) => prev.filter((d) => d < newDateIso));
      return;
    }
    const addedSkips = computeSkippedDatesToShiftLesson({
      oldDateIso,
      newDateIso,
      scheduleDays,
      skipHolidayDates: skipHolidays,
    });
    if (addedSkips.length > 0) {
      setCustomSkippedDates((prev) => Array.from(new Set([...prev, ...addedSkips])).sort());
    }
  };

  if (!open) return null;

  const toggleDay = (day: string) => {
    setScheduleDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const addDirectStudent = () => {
    if (!directEmail.trim() || !directEmail.includes('@')) return;
    setImportedStudents((prev) => [
      ...prev,
      {
        name: directName.trim() || directEmail.split('@')[0],
        email: directEmail.trim().toLowerCase(),
      },
    ]);
    setDirectEmail('');
    setDirectName('');
  };

  const parseBulkStudents = () => {
    const lines = bulkPasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const added: Array<{ name: string; email: string; phone?: string }> = [];
    for (const line of lines) {
      const cols = line.split(/[,\t|]/).map((c) => c.trim());
      if (cols.length >= 2) {
        const emailCol = cols.find((c) => c.includes('@'));
        if (emailCol) {
          const nameCol = cols[0] === emailCol ? emailCol.split('@')[0] : cols[0];
          const phoneCol = cols.find((c) => c !== emailCol && c !== nameCol);
          added.push({ name: nameCol, email: emailCol.toLowerCase(), phone: phoneCol });
        }
      } else if (cols[0]?.includes('@')) {
        added.push({ name: cols[0].split('@')[0], email: cols[0].toLowerCase() });
      }
    }
    if (added.length > 0) {
      setImportedStudents((prev) => [...prev, ...added]);
      setBulkPasteText('');
    }
  };

  const handleFinish = async () => {
    const resolvedName =
      name.trim() ||
      `${formatLevelDisplayCode(levelId)} ${
        classType === '1-on-1' ? 'Private Class' : 'Class Cohort'
      }`;
    if (!name.trim()) {
      setName(resolvedName);
    }
    setWizardError(null);
    setSaving(true);
    try {
      const selectedTeacherIds = Array.from(
        new Set(
          [mainTeacherId || teachers[0]?.uid, coTeacherId, volunteerTeacherId].filter(Boolean)
        )
      ) as string[];
      const selectedTeacherNames = selectedTeacherIds.map((uid) => {
        const found = teachers.find((t) => t.uid === uid);
        if (!found) return 'Teacher Hein';
        return found.role === 'owner'
          ? `${found.displayName.replace(/\s*\(Owner\)\s*$/i, '')} (Owner)`
          : found.displayName;
      });

      const finalType = isFree ? 'free-charity' : classType;
      const effectivePlanMode: LessonPlanMode =
        contentMode === 'empty' ? 'no_lesson_link' : lessonPlanMode;

      const lessonsToSave: LessonItem[] =
        effectivePlanMode === 'no_lesson_link' ? [] : autoScheduleResult.lessonItems;

      const linkedSetIds: string[] =
        effectivePlanMode === 'no_lesson_link'
          ? []
          : autoScheduleResult.linkedPracticeSetIds;

      const scheduleMap: Record<string, string> =
        effectivePlanMode === 'no_lesson_link'
          ? {}
          : autoScheduleResult.lessonScheduleMap;

      const effectiveJoinCode =
        joinCode.trim().toUpperCase() || generateJoinCode(levelId, resolvedName);

      const cohort: ClassCohort = {
        id: editingCohort?.id || '',
        name: resolvedName,
        levelId: levelId || 'B2',
        courseId:
          courseId ||
          filteredCourses[0]?.id ||
          courses[0]?.id ||
          `course_${(levelId || 'B2').toLowerCase()}`,
        teacherIds: selectedTeacherIds,
        teacherNames: selectedTeacherNames,
        studentIds: editingCohort?.studentIds || [],
        guardianIds: editingCohort?.guardianIds || [],
        type: finalType,
        capacity: Math.max(1, Number(capacity) || 10),
        enrolledCount: editingCohort?.enrolledCount || 0,
        waitlistEnabled,
        scheduleDays: scheduleDays.length > 0 ? scheduleDays : ['Tue', 'Thu'],
        scheduleTimeMmt: startTimeMmt || '19:00',
        durationMinutes: Math.max(30, Number(durationMinutes) || 60),
        startDate,
        endDate, // NEVER overwritten by lesson count!
        durationPreset,
        lessonPlanMode: effectivePlanMode,
        ...(selectedLessonCodes.length > 0
          ? { selectedLessonCodes: selectedLessonCodes.slice(0, 120) }
          : {}),
        meetingUrl: meetingUrl.trim(),
        joinCode: effectiveJoinCode,
        joinCodeActive: true,
        joinCodeExpiresAt: (joinCodeExpiresAt || endDate).slice(0, 40),
        lessonNotes: editingCohort?.lessonNotes || '',
        coverColor,
        pricePlanId: isFree ? 'free' : pricePlanId,
        priceMmk: isFree ? 0 : Math.max(0, Number(customPriceMmk) || 0),
        priceBillingMode,
        discountLabel: isFree ? 'Free / Charity' : discountLabel.trim(),
        topics: topics.filter(Boolean),
        customFields: customValues,
        defaultReleaseMode,
        defaultSpeakingMode,
        includeOptionalLessons,
        linkedPracticeSetIds: linkedSetIds,
        lessonSchedule: scheduleMap,
        skippedDates: customSkippedDates,
        templateAppliedAt:
          effectivePlanMode !== 'no_lesson_link'
            ? new Date().toISOString()
            : editingCohort?.templateAppliedAt,
        status: editingCohort?.status || 'Active',
        published: true,
        createdAt: editingCohort?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const saved = await onSave({
        cohort,
        sessions,
        copiedLessons: lessonsToSave,
        copiedQuizzes: [],
        importedStudents,
      });

      localStorage.removeItem(DRAFT_KEY);
      setCreatedCohort(saved || cohort);
    } catch (err) {
      setWizardError(
        err instanceof Error ? err.message : 'Could not save class. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const durationSummaryLabel = formatDurationSummaryLabel(
    startDate,
    endDate,
    durationPreset
  );

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/enroll?code=${encodeURIComponent(joinCode)}`
      : `/enroll?code=${encodeURIComponent(joinCode)}`;

  const levelDisplayCode = formatLevelDisplayCode(levelId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 md:p-5 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-[#FFF2EC] shadow-2xl border border-black/10">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-black/10 bg-white px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-[#1F1A1C]">
                {editingCohort ? `Edit Class · ${editingCohort.name}` : 'Create a New Class'}
              </h2>
              {savedLabel && (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                  {savedLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-[#1F1A1C]/65">
              Step-by-step setup — autosaves every 10 seconds.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!createdCohort && !editingCohort && (
              <button
                type="button"
                onClick={() => saveDraftNow(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs font-bold text-[#1F1A1C] hover:bg-[#FFF2EC] cursor-pointer"
              >
                <Save className="h-3.5 w-3.5 text-[#8A1F31]" />
                Save draft
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close wizard"
              className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 text-[#1F1A1C] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Success Summary Screen */}
        {createdCohort ? (
          <div className="flex-1 overflow-y-auto p-6 md:p-8 text-center space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <div>
              <h3 className="font-display text-2xl font-semibold text-[#1F1A1C]">
                {editingCohort ? 'Class updated ✓' : 'Class created ✓'}
              </h3>
              <p className="mt-1 text-sm text-[#1F1A1C]/70">
                <strong>{createdCohort.name}</strong> ({formatLevelDisplayCode(createdCohort.levelId)}) is live with{' '}
                {sessions.length} scheduled class day(s),{' '}
                {createdCohort.linkedPracticeSetIds?.length || 0} linked master practice set(s), and join code{' '}
                <strong>{createdCohort.joinCode}</strong>.
              </p>
            </div>

            <div className="mx-auto max-w-md rounded-2xl border border-black/10 bg-white p-4 text-left space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#1F1A1C]/65">Student Join Code</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(createdCohort.joinCode);
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#FFF2EC] px-2.5 py-1 text-xs font-bold text-[#8A1F31] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedCode ? 'Copied!' : 'Copy code'}
                </button>
              </div>
              <p className="font-mono text-2xl font-semibold tracking-wider text-[#8A1F31]">
                {createdCohort.joinCode}
              </p>
              <p className="text-[11px] text-[#1F1A1C]/60 break-all">{inviteUrl}</p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {onPreviewCreated && (
                <button
                  type="button"
                  onClick={() => {
                    const target = createdCohort;
                    onClose();
                    onPreviewCreated(target);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#8A1F31]/30 bg-white px-5 py-2.5 text-sm font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                >
                  <Eye className="h-4 w-4" />
                  Preview as student
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8A1F31] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#701827] cursor-pointer"
              >
                Done · Go to Classes
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Step Progress Bar */}
            {wizardError && (
              <div className="mx-5 mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800">
                {wizardError}
              </div>
            )}
            <div className="border-b border-black/10 bg-white/80 px-5 py-3 overflow-x-auto">
              <div className="flex items-center gap-2 min-w-max">
                {STEP_LABELS.map((label, idx) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setStep(idx)}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                      step === idx
                        ? 'bg-[#8A1F31] text-white'
                        : idx < step
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-[#FFF2EC] text-[#1F1A1C]/65 hover:text-[#1F1A1C]'
                    }`}
                  >
                    {idx < step && <Check className="h-3.5 w-3.5" />}
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Step Body */}
            <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-5">
              {/* STEP 1: BASICS */}
              {step === 0 && (
                <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Class Name *
                      </label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={`e.g. ${levelDisplayCode} · Tue/Thu 7:00 pm · Jan 2027`}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm font-medium focus:border-[#8A1F31] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        CEFR Level *
                      </label>
                      <select
                        value={levelId}
                        onChange={(e) => handleSelectLevel(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm font-medium focus:border-[#8A1F31] focus:outline-none"
                      >
                        {levels.map((lvl) => (
                          <option key={lvl.id} value={lvl.id}>
                            {lvl.code || lvl.id} — {lvl.name}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-[11px] text-emerald-700 font-semibold">
                        Step 5 template auto-linked: {templateSummary.greenSummaryHeadline}
                      </p>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">Course</label>
                      <select
                        value={courseId}
                        onChange={(e) => setCourseId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm font-medium focus:border-[#8A1F31] focus:outline-none"
                      >
                        {(filteredCourses.length > 0 ? filteredCourses : courses).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Class Type
                        <TooltipHint text="Choose Group for regular cohorts, 1-on-1 for private coaching, or Free Charity for community classes." />
                      </label>
                      <div className="mt-1.5 grid grid-cols-3 gap-2">
                        {[
                          { id: 'group', label: 'Group' },
                          { id: '1-on-1', label: '1-on-1' },
                          { id: 'free-charity', label: 'Free charity' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setClassType(opt.id as 'group' | '1-on-1' | 'free-charity');
                              if (opt.id === '1-on-1') {
                                setCapacity(1);
                                setDurationPreset('3m');
                                const threeMonthEnd = computeEndDateForDurationMonths(startDate, 3);
                                setEndDate(threeMonthEnd);
                                setJoinCodeExpiresAt(threeMonthEnd);
                                setLessonPlanMode('flexible');
                              }
                              if (opt.id === 'free-charity') setIsFree(true);
                            }}
                            className={`min-h-[42px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                              classType === opt.id
                                ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                                : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-[#FFF2EC]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Class Capacity (max students)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={capacity}
                        onChange={(e) => setCapacity(Number(e.target.value) || 1)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm font-medium focus:border-[#8A1F31] focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-black/10 bg-[#FFF2EC]/50 px-4 py-3 mt-5">
                      <div>
                        <p className="text-xs font-bold text-[#1F1A1C]">
                          Auto Waitlist when full
                          <TooltipHint text="When seats reach capacity, new students joining with the code automatically enter the waitlist." />
                        </p>
                        <p className="text-[11px] text-[#1F1A1C]/60">
                          Recommended for popular evening classes
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={waitlistEnabled}
                        onChange={(e) => setWaitlistEnabled(e.target.checked)}
                        className="h-5 w-5 accent-[#8A1F31]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-[#1F1A1C]">
                      Class Cover Colour
                    </label>
                    <div className="mt-2 flex flex-wrap gap-2.5">
                      {COVER_COLORS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setCoverColor(c.hex)}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                            coverColor === c.hex
                              ? 'border-[#1B1B1F] ring-2 ring-[#FFD23F] bg-[#FFF2EC]'
                              : 'border-black/10 bg-white hover:bg-black/5'
                          }`}
                        >
                          <span
                            className="h-4 w-4 rounded-full"
                            style={{ backgroundColor: c.hex }}
                          />
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {classCustomFields.length > 0 && (
                    <div className="border-t border-black/10 pt-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#1F1A1C]/60 mb-3">
                        Custom Class Fields
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {classCustomFields.map((cf) => (
                          <div key={cf.id}>
                            <label className="text-xs font-bold text-[#1F1A1C]">{cf.label}</label>
                            {cf.type === 'checkbox' ? (
                              <div className="mt-1.5 flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={Boolean(customValues[cf.id])}
                                  onChange={(e) =>
                                    setCustomValues((prev) => ({
                                      ...prev,
                                      [cf.id]: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 accent-[#8A1F31]"
                                />
                                <span className="text-xs text-[#1F1A1C]/70">Enabled</span>
                              </div>
                            ) : cf.type === 'dropdown' && cf.options ? (
                              <select
                                value={String(customValues[cf.id] || '')}
                                onChange={(e) =>
                                  setCustomValues((prev) => ({ ...prev, [cf.id]: e.target.value }))
                                }
                                className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs"
                              >
                                <option value="">Select...</option>
                                {cf.options.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                                value={String(customValues[cf.id] || '')}
                                onChange={(e) =>
                                  setCustomValues((prev) => ({
                                    ...prev,
                                    [cf.id]:
                                      cf.type === 'number' ? Number(e.target.value) : e.target.value,
                                  }))
                                }
                                className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: SCHEDULE + MANUAL START/END DATE + QUICK DURATION */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Course Length Quick Buttons (sets End Date — you can still edit it manually)
                      </label>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {DURATION_PRESET_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setDurationPreset(opt.id);
                              if (opt.months !== null) {
                                const computedEnd = computeEndDateForDurationMonths(
                                  startDate,
                                  opt.months
                                );
                                setEndDate(computedEnd);
                                setJoinCodeExpiresAt(computedEnd);
                              }
                            }}
                            className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                              durationPreset === opt.id
                                ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                                : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-[#FFF2EC]'
                            }`}
                          >
                            {opt.label}
                            {opt.id === '3m' && classType === '1-on-1' ? ' (1-on-1 default)' : ''}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">Class Days *</label>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {DAYS_OF_WEEK.map((day) => (
                          <button
                            key={day}
                            type="button"
                            onClick={() => toggleDay(day)}
                            className={`min-h-[40px] min-w-[54px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                              scheduleDays.includes(day)
                                ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                                : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-[#FFF2EC]'
                            }`}
                          >
                            {day}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          Start Time (MMT · Asia/Yangon)
                        </label>
                        <input
                          type="time"
                          value={startTimeMmt}
                          onChange={(e) => setStartTimeMmt(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">Length (mins)</label>
                        <input
                          type="number"
                          min={30}
                          max={240}
                          step={15}
                          value={durationMinutes}
                          onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">Start Date *</label>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => {
                            const nextStart = e.target.value;
                            setStartDate(nextStart);
                            const presetOpt = DURATION_PRESET_OPTIONS.find(
                              (p) => p.id === durationPreset
                            );
                            if (presetOpt && presetOpt.months !== null) {
                              const nextEnd = computeEndDateForDurationMonths(
                                nextStart,
                                presetOpt.months
                              );
                              setEndDate(nextEnd);
                              setJoinCodeExpiresAt(nextEnd);
                            }
                          }}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          End Date (set by you) *
                        </label>
                        <input
                          type="date"
                          value={endDate}
                          min={startDate}
                          onChange={(e) => {
                            const nextEnd = e.target.value;
                            setEndDate(nextEnd);
                            setDurationPreset(detectDurationPreset(startDate, nextEnd));
                            setJoinCodeExpiresAt(nextEnd);
                          }}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm font-semibold"
                        />
                      </div>
                    </div>

                    {/* Clear Session Count Summary Banner */}
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-950 space-y-1">
                      <p className="text-sm font-bold">
                        This class has {sessions.length} sessions (
                        {scheduleDays.join(' & ') || 'No days selected'}, {durationSummaryLabel})
                      </p>
                      <p className="text-xs text-emerald-800">
                        Sessions are created strictly between <strong>{startDate}</strong> and{' '}
                        <strong>{endDate}</strong> on your chosen days, skipping selected Myanmar holidays.
                      </p>
                      {sessions.length > 0 && (
                        <div className="pt-1 text-[11px] font-mono text-emerald-900 space-y-0.5">
                          <div>
                            <strong>First {Math.min(5, sessions.length)} dates:</strong>{' '}
                            {sessions
                              .slice(0, 5)
                              .map((s) => s.date)
                              .join(', ')}
                          </div>
                          {sessions.length > 5 && (
                            <div>
                              <strong>Last {Math.min(5, sessions.length)} dates:</strong>{' '}
                              {sessions
                                .slice(-5)
                                .map((s) => s.date)
                                .join(', ')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Zoom / Google Meet Link
                      </label>
                      <input
                        type="url"
                        value={meetingUrl}
                        onChange={(e) => setMeetingUrl(e.target.value)}
                        placeholder="https://zoom.us/j/..."
                        className="mt-1 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    {holidays.length > 0 && (
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          Myanmar Holidays to Skip
                        </label>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {holidays.map((h) => {
                            const checked = skipHolidays.includes(h.date);
                            return (
                              <label
                                key={h.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-[#FFF2EC]/60 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSkipHolidays((prev) =>
                                      checked
                                        ? prev.filter((d) => d !== h.date)
                                        : [...prev, h.date]
                                    )
                                  }
                                  className="accent-[#8A1F31]"
                                />
                                {h.name} ({h.date})
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Calendar Preview & Single-Session Controls */}
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-[#8A1F31]" />
                        <h3 className="text-sm font-semibold text-[#1F1A1C]">
                          Generated Sessions Calendar Preview ({sessions.length})
                        </h3>
                      </div>
                      <span className="text-[11px] text-[#1F1A1C]/60">
                        Edit any date/time, remove a session, or add an extra date below. Choose lessons in Step 5.
                      </span>
                    </div>

                    <div className="max-h-56 overflow-y-auto divide-y divide-black/5 rounded-xl border border-black/10">
                      {sessions.length === 0 ? (
                        <p className="p-4 text-xs text-[#1F1A1C]/60">
                          Pick class days and a valid start/end date to preview sessions.
                        </p>
                      ) : (
                        sessions.map((s, idx) => (
                          <div
                            key={s.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#FFF2EC]/40"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-[#8A1F31] w-7">#{idx + 1}</span>
                              <input
                                type="date"
                                value={s.date}
                                onChange={(e) => {
                                  const nextDate = e.target.value;
                                  setSessions((prev) =>
                                    prev.map((item) =>
                                      item.id === s.id ? { ...item, date: nextDate } : item
                                    )
                                  );
                                }}
                                className="rounded-lg border border-black/15 px-2 py-1 text-xs"
                              />
                              <input
                                type="time"
                                value={s.startTimeMmt}
                                onChange={(e) => {
                                  const nextStart = e.target.value;
                                  setSessions((prev) =>
                                    prev.map((item) =>
                                      item.id === s.id
                                        ? {
                                            ...item,
                                            startTimeMmt: nextStart,
                                            endTimeMmt: computeEndTime(nextStart, durationMinutes),
                                          }
                                        : item
                                    )
                                  );
                                }}
                                className="rounded-lg border border-black/15 px-2 py-1 text-xs"
                              />
                              <input
                                type="text"
                                value={s.topic}
                                onChange={(e) => {
                                  const nextTopic = e.target.value;
                                  setSessions((prev) =>
                                    prev.map((item) =>
                                      item.id === s.id ? { ...item, topic: nextTopic } : item
                                    )
                                  );
                                }}
                                className="rounded-lg border border-black/15 px-2 py-1 text-xs w-64"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSessions((prev) => prev.filter((item) => item.id !== s.id))
                              }
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                              title="Remove this session"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Add single custom session */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="date"
                        value={newExtraDate}
                        onChange={(e) => setNewExtraDate(e.target.value)}
                        className="rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        value={newExtraTopic}
                        onChange={(e) => setNewExtraTopic(e.target.value)}
                        placeholder="Extra / make-up session topic"
                        className="flex-1 min-w-[160px] rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newExtraDate) return;
                          setSessions((prev) =>
                            [
                              ...prev,
                              {
                                id: `wiz_extra_${Date.now()}`,
                                classId: '',
                                className: name || 'New Class',
                                levelId,
                                teacherIds: [],
                                studentIds: [],
                                guardianIds: [],
                                date: newExtraDate,
                                startTimeMmt,
                                endTimeMmt: computeEndTime(startTimeMmt, durationMinutes),
                                durationHours: Number((durationMinutes / 60).toFixed(2)),
                                topic: newExtraTopic.trim() || 'Extra Session',
                                sessionKind: 'custom_topic' as const,
                                isExtraOrMakeup: true,
                                meetingUrl,
                                attendanceConfirmed: false,
                                status: 'Scheduled' as const,
                              },
                            ].sort((a, b) => a.date.localeCompare(b.date))
                          );
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#1B1B1F] px-3.5 py-2 text-xs font-bold text-white hover:bg-black cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add extra / make-up session
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: TEACHERS */}
              {step === 2 && (
                <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                  <p className="text-xs text-[#1F1A1C]/70">
                    Assign a main teacher (including <strong>Teacher Hein (Owner)</strong>), and optionally add a co-teacher or volunteer teacher.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">Main Teacher *</label>
                      <select
                        value={mainTeacherId}
                        onChange={(e) => setMainTeacherId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3 py-2.5 text-sm"
                      >
                        {teachers.map((t) => (
                          <option key={t.uid} value={t.uid}>
                            {formatTeacherOptionLabel(t)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Co-Teacher (optional)
                      </label>
                      <select
                        value={coTeacherId}
                        onChange={(e) => setCoTeacherId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3 py-2.5 text-sm"
                      >
                        <option value="">None</option>
                        {teachers
                          .filter((t) => t.uid !== mainTeacherId)
                          .map((t) => (
                            <option key={t.uid} value={t.uid}>
                              {formatTeacherOptionLabel(t)}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Volunteer Teacher (optional)
                      </label>
                      <select
                        value={volunteerTeacherId}
                        onChange={(e) => setVolunteerTeacherId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3 py-2.5 text-sm"
                      >
                        <option value="">None</option>
                        {teachers
                          .filter((t) => t.uid !== mainTeacherId && t.uid !== coTeacherId)
                          .map((t) => (
                            <option key={t.uid} value={t.uid}>
                              {formatTeacherOptionLabel(t)}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4: PRICE & BILLING MODE */}
              {step === 3 && (
                <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsFree(false)}
                      className={`min-h-[44px] flex-1 rounded-xl border px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                        !isFree
                          ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                          : 'border-black/15 bg-white text-[#1F1A1C]'
                      }`}
                    >
                      Paid Price Plan (MMK)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsFree(true)}
                      className={`min-h-[44px] flex-1 rounded-xl border px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                        isFree
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-black/15 bg-white text-[#1F1A1C]'
                      }`}
                    >
                      Free / Charity Class (0 Ks)
                    </button>
                  </div>

                  {!isFree && (
                    <div className="space-y-4">
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          How is this class billed? (Fees match the course)
                        </label>
                        <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {[
                            {
                              id: 'per_course' as const,
                              label: `Per course (${durationSummaryLabel} total)`,
                            },
                            { id: 'monthly' as const, label: 'Monthly' },
                            { id: 'per_session' as const, label: 'Per session / hour' },
                          ].map((bm) => (
                            <button
                              key={bm.id}
                              type="button"
                              onClick={() => setPriceBillingMode(bm.id)}
                              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                                priceBillingMode === bm.id
                                  ? 'border-[#8A1F31] bg-[#FFF2EC] text-[#8A1F31]'
                                  : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-black/5'
                              }`}
                            >
                              {bm.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-bold text-[#1F1A1C]">
                            Choose Price Plan
                          </label>
                          <select
                            value={pricePlanId}
                            onChange={(e) => {
                              const id = e.target.value;
                              setPricePlanId(id);
                              const found = pricePlans.find((p) => p.id === id);
                              if (found) setCustomPriceMmk(found.amountMmk);
                            }}
                            className="mt-1.5 w-full rounded-xl border border-black/15 px-3 py-2.5 text-sm"
                          >
                            {pricePlans.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} — {p.amountMmk.toLocaleString()} Ks
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-xs font-bold text-[#1F1A1C]">
                            Class Fee (MMK ·{' '}
                            {priceBillingMode === 'per_course'
                              ? 'total course fee'
                              : priceBillingMode === 'monthly'
                                ? 'per month'
                                : 'per session'}
                            )
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={customPriceMmk}
                            onChange={(e) => setCustomPriceMmk(Number(e.target.value) || 0)}
                            className="mt-1.5 w-full rounded-xl border border-black/15 px-3 py-2.5 text-sm font-bold"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="text-xs font-bold text-[#1F1A1C]">
                            Discount Option (optional)
                          </label>
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={discountLabel}
                              onChange={(e) => setDiscountLabel(e.target.value)}
                              placeholder="e.g. Early-Bird 15% or Sibling 10%"
                              className="flex-1 min-w-[200px] rounded-xl border border-black/15 px-3.5 py-2 text-sm"
                            />
                            {coupons.slice(0, 4).map((cp) => (
                              <button
                                key={cp.id}
                                type="button"
                                onClick={() => setDiscountLabel(`${cp.label} (${cp.code})`)}
                                className="rounded-xl border border-black/10 bg-[#FFF2EC] px-3 py-2 text-xs font-bold text-[#8A1F31] hover:bg-[#FAF5F4] cursor-pointer"
                              >
                                {cp.code}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 5: LESSON PLAN MODE & PER-SESSION LESSON PICKER */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Lesson Plan Mode (You choose what to teach in your {sessions.length} sessions)
                      </label>
                      <div className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-3">
                        {[
                          {
                            id: 'empower_order' as LessonPlanMode,
                            title: 'Follow Empower order',
                            desc: `Fill your ${sessions.length} sessions in ${levelDisplayCode} Empower order. If not all lessons fit, choose which units or lessons to include.`,
                          },
                          {
                            id: 'flexible' as LessonPlanMode,
                            title: 'Flexible (default for 1-on-1)',
                            desc: 'Sessions start empty. Pick ANY lesson (any unit, any level A1–C1), custom topic, Content Studio lesson, or Review for each session.',
                          },
                          {
                            id: 'no_lesson_link' as LessonPlanMode,
                            title: 'No lesson link',
                            desc: 'Just live sessions with a topic typed by you.',
                          },
                        ].map((modeOpt) => (
                          <button
                            key={modeOpt.id}
                            type="button"
                            onClick={() => {
                              setLessonPlanMode(modeOpt.id);
                              setContentMode(
                                modeOpt.id === 'no_lesson_link' ? 'empty' : 'level'
                              );
                            }}
                            className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
                              lessonPlanMode === modeOpt.id
                                ? 'border-[#8A1F31] bg-[#FFF2EC] ring-2 ring-[#8A1F31]/20'
                                : 'border-black/10 bg-white hover:bg-black/[0.02]'
                            }`}
                          >
                            <p className="text-sm font-semibold text-[#1F1A1C]">
                              {modeOpt.title}
                            </p>
                            <p className="mt-1 text-xs text-[#1F1A1C]/65">{modeOpt.desc}</p>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Copy from another class option */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/10 bg-[#FFF2EC]/30 px-3.5 py-2.5">
                      <span className="text-xs font-semibold text-[#1F1A1C]">
                        Want to copy settings from an existing class instead?
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setContentMode((prev) => (prev === 'class' ? 'level' : 'class'))
                        }
                        className="rounded-lg border border-[#8A1F31]/30 bg-white px-3 py-1 text-xs font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                      >
                        {contentMode === 'class'
                          ? 'Hide copy from class'
                          : 'Copy from another class'}
                      </button>
                    </div>

                    {contentMode === 'class' && (
                      <div className="rounded-xl border border-black/10 bg-[#FFF2EC]/40 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold text-[#1F1A1C]">
                            Pick {showAllLevelsForCopyClass ? 'any' : levelDisplayCode} class to copy from
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8A1F31] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={showAllLevelsForCopyClass}
                              onChange={(e) => setShowAllLevelsForCopyClass(e.target.checked)}
                              className="accent-[#8A1F31]"
                            />
                            Show all levels
                          </label>
                        </div>
                        {copyableClasses.length === 0 ? (
                          <p className="text-xs text-[#1F1A1C]/65">
                            No existing {levelDisplayCode} classes found. Enable &ldquo;Show all levels&rdquo;.
                          </p>
                        ) : (
                          <select
                            value={sourceClassId}
                            onChange={(e) => handleSelectSourceClassToCopy(e.target.value)}
                            className="w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-sm"
                          >
                            {copyableClasses.map((cls) => (
                              <option key={cls.id} value={cls.id}>
                                {cls.name} ({formatLevelDisplayCode(cls.levelId)} ·{' '}
                                {cls.scheduleDays?.join('/')} {cls.scheduleTimeMmt})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    {/* When Follow Empower order & fewer sessions than total lessons: "X of Y lessons fit — choose which ones" */}
                    {lessonPlanMode === 'empower_order' && (
                      <div className="space-y-3">
                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-emerald-900 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs md:text-sm font-bold text-emerald-900">
                              {autoScheduleResult.fitCount <
                              autoScheduleResult.totalCandidateLessons
                                ? `${autoScheduleResult.fitCount} of ${autoScheduleResult.totalCandidateLessons} lessons fit in your ${sessions.length} sessions — choose which ones below`
                                : `All ${autoScheduleResult.fitCount} planned lessons fit in your ${sessions.length} sessions`}
                            </p>
                            <span className="rounded-lg bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              End date stays {endDate}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-emerald-800">
                            Students only get the lessons and practice sets assigned to this class.
                          </p>
                        </div>

                        {autoScheduleResult.fitCount <
                          autoScheduleResult.totalCandidateLessons && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-amber-950">
                                {autoScheduleResult.fitCount} of{' '}
                                {autoScheduleResult.totalCandidateLessons} lessons fit — tick the lessons or units to teach ({selectedLessonCodes.length || autoScheduleResult.fitCount} selected):
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedLessonCodes(
                                      autoScheduleResult.rows
                                        .slice(0, sessions.length)
                                        .map((r) => r.lessonCode)
                                    )
                                  }
                                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                >
                                  First {sessions.length} lessons
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedLessonCodes(
                                      autoScheduleResult.rows
                                        .filter((r) => !r.isOptionalCD)
                                        .slice(0, sessions.length)
                                        .map((r) => r.lessonCode)
                                    )
                                  }
                                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                >
                                  Core A &amp; B lessons first
                                </button>
                                {selectedLessonCodes.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedLessonCodes([])}
                                    className="rounded-lg border border-black/15 bg-white px-2.5 py-1 text-[11px] font-bold text-[#1F1A1C]/70 cursor-pointer"
                                  >
                                    Reset selection
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 pr-1">
                              {autoScheduleResult.rows.map((row, idx) => {
                                const isChecked =
                                  selectedLessonCodes.length > 0
                                    ? selectedLessonCodes.includes(row.lessonCode)
                                    : idx < sessions.length;
                                return (
                                  <label
                                    key={row.lessonCode}
                                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                                      isChecked
                                        ? 'border-[#8A1F31]/40 bg-white font-semibold text-[#1F1A1C]'
                                        : 'border-black/10 bg-white/50 text-[#1F1A1C]/60'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => {
                                        const current =
                                          selectedLessonCodes.length > 0
                                            ? selectedLessonCodes
                                            : autoScheduleResult.rows
                                                .slice(0, sessions.length)
                                                .map((r) => r.lessonCode);
                                        setSelectedLessonCodes(
                                          current.includes(row.lessonCode)
                                            ? current.filter((c) => c !== row.lessonCode)
                                            : [...current, row.lessonCode]
                                        );
                                      }}
                                      className="accent-[#8A1F31]"
                                    />
                                    <span className="truncate">
                                      <strong>U{row.unitNumber}</strong> · {row.lessonName}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Per-class Practice Release, Speaking & Time Zone Controls */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-black/10 bg-[#FFF2EC]/35 p-3.5">
                      {lessonPlanMode === 'empower_order' && (
                        <label className="md:col-span-3 flex items-start justify-between gap-3 rounded-xl bg-white p-3 border border-black/10 cursor-pointer">
                          <div>
                            <p className="text-xs font-bold text-[#1F1A1C]">
                              Include optional Everyday English (C) and Writing (D) lessons
                            </p>
                            <p className="text-[11px] text-[#1F1A1C]/65 mt-0.5">
                              {includeOptionalLessons
                                ? `ON: Lessons A, B, C & D are included in Empower order.`
                                : `OFF: Only core A & B lessons are scheduled automatically.`}
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={includeOptionalLessons}
                            onChange={(e) => setIncludeOptionalLessons(e.target.checked)}
                            className="mt-0.5 h-5 w-5 accent-[#8A1F31] shrink-0"
                          />
                        </label>
                      )}

                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          Practice Release Mode
                        </label>
                        <select
                          value={defaultReleaseMode}
                          onChange={(e) =>
                            setDefaultReleaseMode(
                              e.target.value as 'follow_schedule' | 'open_now' | 'hidden'
                            )
                          }
                          className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-semibold"
                        >
                          <option value="follow_schedule">
                            Opens on session date (default)
                          </option>
                          <option value="open_now">Open now (all assigned unlocked)</option>
                          <option value="hidden">Hidden (until teacher opens)</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          Speaking Questions Mode
                        </label>
                        <select
                          value={defaultSpeakingMode}
                          onChange={(e) =>
                            setDefaultSpeakingMode(e.target.value as SpeakingMode)
                          }
                          className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-semibold"
                        >
                          <option value="optional">Optional (default · can skip)</option>
                          <option value="required">Required</option>
                          <option value="hidden">Hidden</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C] flex items-center gap-1">
                          <Globe className="h-3.5 w-3.5 text-[#8A1F31]" />
                          Preview Student Time Zone
                        </label>
                        <select
                          value={previewStudentTz}
                          onChange={(e) => setPreviewStudentTz(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-semibold"
                        >
                          {STUDENT_PREVIEW_TIMEZONES.map((tzOpt) => (
                            <option key={tzOpt.tz} value={tzOpt.tz}>
                              {tzOpt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Interactive Sessions & Lessons Table (Set lesson on any session + Drag & drop) */}
                    <div className="rounded-xl border border-black/10 bg-white overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 bg-[#FFF2EC]/60 px-4 py-2.5">
                        <div>
                          <h4 className="text-xs font-bold text-[#1F1A1C]">
                            Class Sessions &amp; Lesson Plan ({sessions.length} sessions ·{' '}
                            {scheduleDays.join('/')} {startTimeMmt} MMT)
                          </h4>
                          <p className="text-[11px] text-[#1F1A1C]/65">
                            Click <strong>&ldquo;Set lesson&rdquo;</strong> on any session to pick ANY lesson (A1–C1), custom topic, Content Studio lesson, or Review. Drag rows to swap lessons between sessions.
                          </p>
                        </div>
                        {(Object.keys(sessionAssignments).length > 0 ||
                          customOrderedLessonCodes.length > 0 ||
                          customSkippedDates.length > 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSessionAssignments({});
                              setCustomOrderedLessonCodes([]);
                              setCustomSkippedDates([]);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-black/15 bg-white px-2.5 py-1 text-[11px] font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Reset custom assignments
                          </button>
                        )}
                      </div>

                      <div className="max-h-72 overflow-y-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 bg-white border-b border-black/10 text-[11px] font-bold text-[#1F1A1C]/70 z-10">
                            <tr>
                              <th className="py-2 px-2.5 w-20">Session</th>
                              <th className="py-2 px-2.5">
                                Date (Myanmar Time &amp; Student TZ)
                              </th>
                              <th className="py-2 px-2.5">Assigned Lesson / Topic</th>
                              <th className="py-2 px-2.5">Practice Set</th>
                              <th className="py-2 px-2.5 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/5">
                            {sessions.map((sess, idx) => {
                              const dualTime = formatSessionLocalTime({
                                date: sess.date,
                                startTimeMmt: sess.startTimeMmt || startTimeMmt,
                                durationMinutes,
                                targetTimeZone: previewStudentTz,
                              });
                              return (
                                <tr
                                  key={sess.id}
                                  draggable
                                  onDragStart={() => setDraggedSessionDate(sess.date)}
                                  onDragOver={(e) => e.preventDefault()}
                                  onDrop={() => {
                                    if (draggedSessionDate && draggedSessionDate !== sess.date) {
                                      handleSwapWizardSessionAssignments(
                                        draggedSessionDate,
                                        sess.date
                                      );
                                      setDraggedSessionDate(null);
                                    }
                                  }}
                                  className="hover:bg-[#FFF2EC]/40 transition"
                                >
                                  <td className="py-2 px-2.5 font-bold text-[#8A1F31] whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1 cursor-grab">
                                      <GripVertical className="h-3.5 w-3.5 text-[#1F1A1C]/35" />
                                      #{idx + 1}
                                    </span>
                                  </td>
                                  <td className="py-2 px-2.5 whitespace-nowrap">
                                    <div className="font-semibold text-[#1F1A1C]">
                                      {sess.date} · {dualTime.schoolTimeShort} MMT
                                    </div>
                                    <div className="text-[10px] text-[#1F1A1C]/65">
                                      Student: {dualTime.localDateShort}, {dualTime.localTimeShort} (
                                      {dualTime.cityLabel})
                                    </div>
                                  </td>
                                  <td className="py-2 px-2.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {sess.lessonCode && (
                                        <span className="rounded bg-[#FFF2EC] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#8A1F31]">
                                          {sess.lessonCode}
                                        </span>
                                      )}
                                      {sess.sessionKind === 'review_conversation' && (
                                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                          Review / Free conversation
                                        </span>
                                      )}
                                      <span className="font-semibold text-[#1F1A1C]">
                                        {sess.topic}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2 px-2.5 font-mono text-[11px] text-emerald-800 whitespace-nowrap">
                                    {sess.practiceSetId || '—'}
                                  </td>
                                  <td className="py-2 px-2.5 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => setPickerSessionDate(sess.date)}
                                      className="rounded-lg border border-[#8A1F31]/30 bg-white px-2.5 py-1 text-[11px] font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                                    >
                                      Set lesson
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  {/* Real Empower Class Topics / Units */}
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#1F1A1C]">
                          Class Topics / Units ({levelDisplayCode} Empower 2nd Edition)
                        </h3>
                        <p className="text-xs text-[#1F1A1C]/65">
                          Automatically populated with the real units of {levelDisplayCode}. Click to add optional extra chips.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {EXTRA_TOPIC_SUGGESTIONS.map((extra) => {
                          const alreadyIn = topics.includes(extra);
                          return (
                            <button
                              key={extra}
                              type="button"
                              disabled={alreadyIn}
                              onClick={() =>
                                setTopics((prev) => (prev.includes(extra) ? prev : [...prev, extra]))
                              }
                              className="rounded-xl border border-[#8A1F31]/25 bg-[#FFF2EC] px-2.5 py-1 text-[11px] font-bold text-[#8A1F31] disabled:opacity-40 hover:bg-[#8A1F31] hover:text-white transition cursor-pointer"
                            >
                              + {extra}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() =>
                            setTopics(getRealUnitTopicsForLevel(levelId, allLessons))
                          }
                          className="rounded-xl border border-black/15 bg-white px-2.5 py-1 text-[11px] font-bold text-[#1F1A1C]/70 hover:bg-black/5 cursor-pointer"
                        >
                          Reset to {levelDisplayCode} units
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {topics.map((t, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF2EC] px-3 py-1.5 text-xs font-bold text-[#8A1F31]"
                        >
                          {t}
                          <button
                            type="button"
                            onClick={() => setTopics((prev) => prev.filter((_, i) => i !== idx))}
                            className="hover:text-red-700 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newTopicText}
                        onChange={(e) => setNewTopicText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newTopicText.trim()) {
                            setTopics((prev) => [...prev, newTopicText.trim()]);
                            setNewTopicText('');
                          }
                        }}
                        placeholder="Add custom topic (e.g. Midterm Review or Exam prep)"
                        className="flex-1 rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newTopicText.trim()) return;
                          setTopics((prev) => [...prev, newTopicText.trim()]);
                          setNewTopicText('');
                        }}
                        className="rounded-xl bg-[#1B1B1F] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        Add topic
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 6: STUDENTS & JOIN CODE VALID UNTIL */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-white p-5 border border-black/5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2.5">
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Class Join Code ({levelDisplayCode} Level Lock Enabled)
                      </label>
                      <input
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        className="w-full rounded-xl border border-black/15 px-3.5 py-2.5 font-mono text-base font-semibold tracking-wider text-[#8A1F31]"
                      />
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          Join Code Valid Until (follows class End Date, editable)
                        </label>
                        <input
                          type="date"
                          value={joinCodeExpiresAt}
                          onChange={(e) => setJoinCodeExpiresAt(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs font-semibold"
                        />
                      </div>
                      <p className="text-[11px] text-[#1F1A1C]/60">
                        Students joining with this code automatically receive this class&apos;s assigned lessons and practice sets.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(inviteUrl)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF2EC] px-3 py-2 text-xs font-bold text-[#8A1F31] hover:bg-[#FAF5F4] cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy invite link
                      </button>
                    </div>

                    {/* Visual QR Box */}
                    <div className="flex items-center gap-4 rounded-2xl border border-black/10 bg-[#FFF2EC]/50 p-4">
                      <div className="grid h-20 w-20 shrink-0 grid-cols-5 gap-0.5 rounded-xl bg-white p-2 border border-black/10">
                        {Array.from({ length: 25 }).map((_, i) => (
                          <span
                            key={i}
                            className={`rounded-[1px] ${
                              (i + joinCode.charCodeAt(i % Math.max(1, joinCode.length))) % 2 === 0
                                ? 'bg-[#1B1B1F]'
                                : 'bg-transparent'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1F1A1C]">Join QR &amp; Code Card</p>
                        <p className="mt-0.5 font-mono text-sm font-bold text-[#8A1F31]">
                          {joinCode}
                        </p>
                        <p className="text-[11px] text-[#1F1A1C]/65">
                          Valid until: {joinCodeExpiresAt || endDate}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#1F1A1C]/60 truncate">{inviteUrl}</p>
                      </div>
                    </div>
                  </div>

                  {/* Direct Add & Bulk CSV / Google Sheet Paste */}
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-[#8A1F31]" />
                      <h3 className="text-sm font-semibold text-[#1F1A1C]">
                        Add Students Directly or Paste a List ({importedStudents.length} queued)
                      </h3>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={directName}
                        onChange={(e) => setDirectName(e.target.value)}
                        placeholder="Student full name"
                        className="flex-1 min-w-[150px] rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                      <input
                        type="email"
                        value={directEmail}
                        onChange={(e) => setDirectEmail(e.target.value)}
                        placeholder="student@email.com"
                        className="flex-1 min-w-[180px] rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={addDirectStudent}
                        className="rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        + Add student
                      </button>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Or paste from CSV / Google Sheets (one per line: name, email, phone)
                      </label>
                      <textarea
                        rows={3}
                        value={bulkPasteText}
                        onChange={(e) => setBulkPasteText(e.target.value)}
                        placeholder={'Aye Chan, ayechan@gmail.com, 09-791-223344\nMin Khant, minkhant@gmail.com, 09-421-556677'}
                        className="mt-1 w-full rounded-xl border border-black/15 p-3 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={parseBulkStudents}
                        disabled={!bulkPasteText.trim()}
                        className="mt-2 rounded-xl bg-[#1B1B1F] px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                      >
                        Import pasted list
                      </button>
                    </div>

                    {importedStudents.length > 0 && (
                      <div className="max-h-36 overflow-y-auto divide-y divide-black/5 rounded-xl border border-black/10">
                        {importedStudents.map((st, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between px-3 py-2 text-xs"
                          >
                            <span>
                              <strong>{st.name}</strong> · {st.email}
                              {st.phone ? ` · ${st.phone}` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setImportedStudents((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-red-600 hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Navigation */}
            <div className="flex items-center justify-between border-t border-black/10 bg-white px-5 py-4">
              <button
                type="button"
                disabled={step === 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-black/15 px-4 py-2 text-xs font-bold text-[#1F1A1C] disabled:opacity-40 hover:bg-black/5 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>

              <div className="flex items-center gap-2">
                {step < STEP_LABELS.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.min(STEP_LABELS.length - 1, s + 1))}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#8A1F31]/30 bg-white px-4 py-2 text-xs font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                  >
                    Next step
                    <ChevronRight className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleFinish()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8A1F31] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  {saving
                    ? 'Saving class...'
                    : editingCohort
                      ? 'Save Class Changes'
                      : 'Create Class'}
                </button>
              </div>
            </div>
          </>
        )}

        {pickerSessionDate && (() => {
          const targetSess = sessions.find((s) => s.date === pickerSessionDate);
          return (
            <SessionSetLessonModal
              open={Boolean(pickerSessionDate)}
              sessionLabel={`${pickerSessionDate} · ${targetSess?.startTimeMmt || startTimeMmt} MMT`}
              defaultLevelId={levelId}
              initialAssignment={
                sessionAssignments[pickerSessionDate] ||
                (targetSess
                  ? {
                      kind: targetSess.sessionKind || (targetSess.lessonCode ? 'lesson' : 'custom_topic'),
                      lessonCode: targetSess.lessonCode,
                      lessonLevelId: targetSess.lessonLevelId,
                      lessonTitle: targetSess.lessonTitle,
                      practiceSetId: targetSess.practiceSetId,
                      studioLessonId: targetSess.studioLessonId,
                      topic: targetSess.topic,
                      practiceReleaseMode: targetSess.practiceReleaseMode || 'follow_session_date',
                    }
                  : undefined)
              }
              allLessons={allLessons}
              onClose={() => setPickerSessionDate(null)}
              onSelect={(assignment) => {
                setSessionAssignments((prev) => ({
                  ...prev,
                  [pickerSessionDate]: assignment,
                }));
                setPickerSessionDate(null);
              }}
            />
          );
        })()}
      </div>
    </div>
  );
}
