import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ClassSession,
  Coupon,
  Course,
  CustomFieldDefinition,
  LessonItem,
  Level,
  MyanmarHoliday,
  PricePlan,
  Quiz,
  UserProfile,
} from '../types/hq';
import { TooltipHint } from './UxPrimitives';

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COVER_COLORS = [
  { hex: '#8A1F31', name: 'Heinfinity Crimson' },
  { hex: '#1B1B1F', name: 'Charcoal Ink' },
  { hex: '#1E4D3B', name: 'Forest Green' },
  { hex: '#2B4570', name: 'Royal Navy' },
  { hex: '#9A4A1C', name: 'Warm Terracotta' },
  { hex: '#5B2A86', name: 'Plum Purple' },
];

const DRAFT_KEY = 'heinfinity_class_wizard_draft_v1';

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

function buildSessionsFromSchedule(params: {
  startDate: string;
  endDate: string;
  days: string[];
  startTimeMmt: string;
  durationMinutes: number;
  meetingUrl: string;
  skipHolidayDates: string[];
  className: string;
  levelId: string;
}): ClassSession[] {
  const { startDate, endDate, days, startTimeMmt, durationMinutes, meetingUrl, skipHolidayDates, className, levelId } = params;
  if (!startDate || !endDate || days.length === 0) return [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];

  const dayMap: Record<number, string> = {
    0: 'Sun',
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
  };
  const skipSet = new Set(skipHolidayDates);
  const endTimeMmt = computeEndTime(startTimeMmt, durationMinutes);
  const out: ClassSession[] = [];
  const cursor = new Date(start);
  let safety = 0;

  while (cursor <= end && safety < 180 && out.length < 48) {
    safety++;
    const iso = cursor.toISOString().slice(0, 10);
    const dayName = dayMap[cursor.getUTCDay()];
    if (days.includes(dayName) && !skipSet.has(iso)) {
      out.push({
        id: `wiz_sess_${iso}_${out.length + 1}`,
        classId: '',
        className: className || 'New Class',
        levelId,
        teacherIds: [],
        studentIds: [],
        guardianIds: [],
        date: iso,
        startTimeMmt,
        endTimeMmt,
        durationHours: Number((durationMinutes / 60).toFixed(2)),
        topic: `Session ${out.length + 1}`,
        meetingUrl,
        attendanceConfirmed: false,
        status: 'Scheduled',
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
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

  // Step 2: Schedule
  const [scheduleDays, setScheduleDays] = useState<string[]>(
    editingCohort?.scheduleDays || ['Mon', 'Wed', 'Fri']
  );
  const [startTimeMmt, setStartTimeMmt] = useState(editingCohort?.scheduleTimeMmt || '19:30');
  const [durationMinutes, setDurationMinutes] = useState(editingCohort?.durationMinutes || 90);
  const [startDate, setStartDate] = useState(editingCohort?.startDate || '2026-12-01');
  const [endDate, setEndDate] = useState(editingCohort?.endDate || '2027-01-31');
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

  // Step 4: Price
  const [isFree, setIsFree] = useState(
    editingCohort?.type === 'free-charity' || (editingCohort?.priceMmk === 0 && editingCohort?.pricePlanId === 'free')
  );
  const [pricePlanId, setPricePlanId] = useState(
    editingCohort?.pricePlanId || pricePlans[0]?.id || ''
  );
  const [customPriceMmk, setCustomPriceMmk] = useState(
    editingCohort?.priceMmk ?? pricePlans[0]?.amountMmk ?? 180000
  );
  const [discountLabel, setDiscountLabel] = useState(editingCohort?.discountLabel || '');

  // Step 5: Content & Topics
  const [contentMode, setContentMode] = useState<'empty' | 'level' | 'class'>('empty');
  const [sourceClassId, setSourceClassId] = useState(existingClasses[0]?.id || '');
  const [topics, setTopics] = useState<string[]>(
    editingCohort?.topics || ['Unit 1', 'Unit 2', 'Speaking club', 'Exam prep']
  );
  const [newTopicText, setNewTopicText] = useState('');

  // Step 6: Students
  const [joinCode, setJoinCode] = useState(
    editingCohort?.joinCode ||
      `${(editingCohort?.levelId || 'B2').toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  );
  const [directEmail, setDirectEmail] = useState('');
  const [directName, setDirectName] = useState('');
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [importedStudents, setImportedStudents] = useState<
    Array<{ name: string; email: string; phone?: string }>
  >([]);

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
      setScheduleDays(editingCohort.scheduleDays || ['Mon', 'Wed']);
      setStartTimeMmt(editingCohort.scheduleTimeMmt || '19:30');
      setDurationMinutes(editingCohort.durationMinutes || 90);
      setStartDate(editingCohort.startDate);
      setEndDate(editingCohort.endDate);
      setMeetingUrl(editingCohort.meetingUrl || '');
      setMainTeacherId(editingCohort.teacherIds[0] || teachers[0]?.uid || '');
      setCoTeacherId(editingCohort.teacherIds[1] || '');
      setVolunteerTeacherId(editingCohort.teacherIds[2] || '');
      setIsFree(editingCohort.type === 'free-charity' || editingCohort.priceMmk === 0);
      setPricePlanId(editingCohort.pricePlanId || pricePlans[0]?.id || '');
      setCustomPriceMmk(editingCohort.priceMmk ?? 0);
      setDiscountLabel(editingCohort.discountLabel || '');
      setTopics(editingCohort.topics || ['Unit 1', 'Unit 2', 'Speaking club', 'Exam prep']);
      setJoinCode(editingCohort.joinCode);
      setImportedStudents([]);
      setContentMode('empty');
      return;
    }

    // Check saved draft for new class
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.name) setName(d.name);
        if (d.levelId) setLevelId(d.levelId);
        if (d.courseId) setCourseId(d.courseId);
        if (d.classType) setClassType(d.classType);
        if (d.capacity) setCapacity(d.capacity);
        if (typeof d.waitlistEnabled === 'boolean') setWaitlistEnabled(d.waitlistEnabled);
        if (d.coverColor) setCoverColor(d.coverColor);
        if (Array.isArray(d.scheduleDays)) setScheduleDays(d.scheduleDays);
        if (d.startTimeMmt) setStartTimeMmt(d.startTimeMmt);
        if (d.durationMinutes) setDurationMinutes(d.durationMinutes);
        if (d.startDate) setStartDate(d.startDate);
        if (d.endDate) setEndDate(d.endDate);
        if (d.meetingUrl) setMeetingUrl(d.meetingUrl);
        if (Array.isArray(d.topics)) setTopics(d.topics);
        setSavedLabel('Draft restored');
      }
    } catch {
      // Ignore corrupted localStorage
    }
  }, [open, editingCohort, teachers, pricePlans]);

  // Regenerate sessions preview when schedule fields change (only if user hasn't manually edited or on demand)
  useEffect(() => {
    if (!open) return;
    setSessions(
      buildSessionsFromSchedule({
        startDate,
        endDate,
        days: scheduleDays,
        startTimeMmt,
        durationMinutes,
        meetingUrl,
        skipHolidayDates: skipHolidays,
        className: name || 'New Class',
        levelId,
      })
    );
  }, [open, startDate, endDate, scheduleDays, startTimeMmt, durationMinutes, meetingUrl, skipHolidays, levelId]);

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
          meetingUrl,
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
    () => courses.filter((c) => !levelId || c.levelId === levelId),
    [courses, levelId]
  );

  const previewCopyCounts = useMemo(() => {
    if (contentMode === 'level') {
      return {
        lessons: allLessons.filter((l) => l.levelId === levelId && l.scope === 'level'),
        quizzes: allQuizzes.filter((q) => q.levelId === levelId),
      };
    }
    if (contentMode === 'class' && sourceClassId) {
      return {
        lessons: allLessons.filter((l) => l.classId === sourceClassId),
        quizzes: allQuizzes.filter((q) => q.classId === sourceClassId),
      };
    }
    return { lessons: [], quizzes: [] };
  }, [contentMode, levelId, sourceClassId, allLessons, allQuizzes]);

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
    if (!name.trim()) return;
    setSaving(true);
    try {
      const selectedTeacherIds = Array.from(
        new Set([mainTeacherId, coTeacherId, volunteerTeacherId].filter(Boolean))
      );
      const selectedTeacherNames = selectedTeacherIds.map(
        (uid) => teachers.find((t) => t.uid === uid)?.displayName || 'Teacher'
      );

      const finalType = isFree ? 'free-charity' : classType;
      const cohort: ClassCohort = {
        id: editingCohort?.id || '',
        name: name.trim(),
        levelId,
        courseId: courseId || filteredCourses[0]?.id || courses[0]?.id || 'course_general',
        teacherIds: selectedTeacherIds,
        teacherNames: selectedTeacherNames,
        studentIds: editingCohort?.studentIds || [],
        guardianIds: editingCohort?.guardianIds || [],
        type: finalType,
        capacity: Math.max(1, Number(capacity) || 10),
        enrolledCount: editingCohort?.enrolledCount || 0,
        waitlistEnabled,
        scheduleDays: scheduleDays.length > 0 ? scheduleDays : ['Mon'],
        scheduleTimeMmt: startTimeMmt,
        durationMinutes: Math.max(30, Number(durationMinutes) || 60),
        startDate,
        endDate,
        meetingUrl: meetingUrl.trim(),
        joinCode: joinCode.trim().toUpperCase(),
        joinCodeActive: true,
        joinCodeExpiresAt: endDate,
        lessonNotes: editingCohort?.lessonNotes || '',
        coverColor,
        pricePlanId: isFree ? 'free' : pricePlanId,
        priceMmk: isFree ? 0 : Math.max(0, Number(customPriceMmk) || 0),
        discountLabel: isFree ? 'Free / Charity' : discountLabel.trim(),
        topics: topics.filter(Boolean),
        customFields: customValues,
        status: editingCohort?.status || 'Active',
        published: true,
        createdAt: editingCohort?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const saved = await onSave({
        cohort,
        sessions,
        copiedLessons: previewCopyCounts.lessons,
        copiedQuizzes: previewCopyCounts.quizzes,
        importedStudents,
      });

      localStorage.removeItem(DRAFT_KEY);
      setCreatedCohort(saved || cohort);
    } finally {
      setSaving(false);
    }
  };

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/enroll?code=${encodeURIComponent(joinCode)}`
      : `/enroll?code=${encodeURIComponent(joinCode)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 md:p-5 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-[#FFF2EC] shadow-2xl border border-black/10">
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
                <strong>{createdCohort.name}</strong> is live with {sessions.length} scheduled
                session(s) and join code <strong>{createdCohort.joinCode}</strong>.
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
                        placeholder="e.g. B2 Evening Speaking Club — Dec 2026"
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm font-medium focus:border-[#8A1F31] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        CEFR Level *
                      </label>
                      <select
                        value={levelId}
                        onChange={(e) => setLevelId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-sm font-medium focus:border-[#8A1F31] focus:outline-none"
                      >
                        {levels.map((lvl) => (
                          <option key={lvl.id} value={lvl.id}>
                            {lvl.id} — {lvl.name}
                          </option>
                        ))}
                      </select>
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
                              if (opt.id === '1-on-1') setCapacity(1);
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

              {/* STEP 2: SCHEDULE + INTERACTIVE CALENDAR PREVIEW */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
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
                        <label className="text-xs font-bold text-[#1F1A1C]">Start Time (MMT)</label>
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
                        <label className="text-xs font-bold text-[#1F1A1C]">Start Date</label>
                        <input
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">End Date</label>
                        <input
                          type="date"
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                        />
                      </div>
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
                        Edit any date/time, remove a session, or add an extra date below.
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
                                className="rounded-lg border border-black/15 px-2 py-1 text-xs w-44"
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
                        placeholder="Extra session topic"
                        className="flex-1 min-w-[160px] rounded-xl border border-black/15 px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newExtraDate) return;
                          setSessions((prev) => [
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
                              meetingUrl,
                              attendanceConfirmed: false,
                              status: 'Scheduled' as const,
                            },
                          ].sort((a, b) => a.date.localeCompare(b.date)));
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#1B1B1F] px-3.5 py-2 text-xs font-bold text-white hover:bg-black cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add single session
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: TEACHERS */}
              {step === 2 && (
                <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
                  <p className="text-xs text-[#1F1A1C]/70">
                    Assign a main teacher, and optionally add a co-teacher or volunteer teacher.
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
                            {t.displayName} ({t.isVolunteer ? 'Volunteer' : t.role})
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
                              {t.displayName}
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
                              {t.displayName} {t.isVolunteer ? '(Volunteer · 0 Ks)' : ''}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4: PRICE */}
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
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-[#1F1A1C]">Choose Price Plan</label>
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
                          Class Fee (MMK)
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
                              className="rounded-xl border border-black/10 bg-[#FFF2EC] px-3 py-2 text-xs font-bold text-[#8A1F31] hover:bg-[#FAF5F4] dark:hover:bg-white/5 cursor-pointer"
                            >
                              {cp.code}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 5: CONTENT & TOPICS */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-3">
                    <label className="text-xs font-bold text-[#1F1A1C]">
                      How would you like to start class content?
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[
                        {
                          id: 'empty',
                          title: 'Start empty',
                          desc: 'Add fresh lessons and quizzes manually later.',
                        },
                        {
                          id: 'level',
                          title: `Copy ${levelId} level template`,
                          desc: 'Copy all level units, lessons & quizzes into this class.',
                        },
                        {
                          id: 'class',
                          title: 'Copy from another class',
                          desc: 'Reuse lessons & quizzes from an existing cohort.',
                        },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setContentMode(opt.id as 'empty' | 'level' | 'class')}
                          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
                            contentMode === opt.id
                              ? 'border-[#8A1F31] bg-[#FFF2EC] ring-2 ring-[#8A1F31]/20'
                              : 'border-black/10 bg-white hover:bg-black/[0.02]'
                          }`}
                        >
                          <p className="text-sm font-semibold text-[#1F1A1C]">{opt.title}</p>
                          <p className="mt-1 text-xs text-[#1F1A1C]/65">{opt.desc}</p>
                        </button>
                      ))}
                    </div>

                    {contentMode === 'class' && (
                      <div className="pt-2">
                        <label className="text-xs font-bold text-[#1F1A1C]">
                          Pick class to copy from
                        </label>
                        <select
                          value={sourceClassId}
                          onChange={(e) => setSourceClassId(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                        >
                          {existingClasses.map((cls) => (
                            <option key={cls.id} value={cls.id}>
                              {cls.name} ({cls.levelId})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {contentMode !== 'empty' && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
                        Ready to copy: {previewCopyCounts.lessons.length} lesson(s) and{' '}
                        {previewCopyCounts.quizzes.length} quiz(zes).
                      </div>
                    )}
                  </div>

                  {/* Topics / Units */}
                  <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#1F1A1C]">
                      Class Topics / Units
                    </h3>
                    <p className="text-xs text-[#1F1A1C]/65">
                      Organise lessons and assignments by topic (e.g. Unit 1, Speaking club, Exam prep).
                    </p>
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
                        placeholder="Add topic (e.g. Unit 3 or IELTS Speaking)"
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

              {/* STEP 6: STUDENTS */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-white p-5 border border-black/5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-[#1F1A1C]">
                        Class Join Code
                      </label>
                      <input
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        className="w-full rounded-xl border border-black/15 px-3.5 py-2.5 font-mono text-base font-semibold tracking-wider text-[#8A1F31]"
                      />
                      <p className="text-[11px] text-[#1F1A1C]/60">
                        Share this code or invite link with students so they can join directly.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(inviteUrl)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF2EC] px-3 py-2 text-xs font-bold text-[#8A1F31] hover:bg-[#FAF5F4] dark:hover:bg-white/5 cursor-pointer"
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
                        <p className="text-xs font-semibold text-[#1F1A1C]">Join QR & Code Card</p>
                        <p className="mt-0.5 font-mono text-sm font-bold text-[#8A1F31]">
                          {joinCode}
                        </p>
                        <p className="mt-1 text-[11px] text-[#1F1A1C]/60 truncate">{inviteUrl}</p>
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
                {step < STEP_LABELS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.min(STEP_LABELS.length - 1, s + 1))}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#8A1F31] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#701827] cursor-pointer"
                  >
                    Next step
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving || !name.trim()}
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
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
