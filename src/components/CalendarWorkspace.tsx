import React, { useEffect, useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AttendanceRecord,
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  HomeworkAssignment,
  LessonItem,
  MyanmarHoliday,
  RescheduleRequest,
  TrialSlot,
  UserProfile,
} from '../types/hq';
import {
  createRescheduleRequest,
  deleteTrialSlot,
  generateRecurringSessionsSkippingHolidays,
  reviewRescheduleRequest,
  saveTrialSlot,
  ScheduleCleanupReport,
} from '../services/firestoreService';
import {
  buildDeterministicSessionId,
  ensureEmpowerStructureLoaded,
  getStructureItemsForLevel,
  formatCleanLessonTitle,
} from '../utils/levelTemplateEngine';
import { getMyanmarTodayIso } from '../utils/myanmar';
import {
  buildNormalizedScheduleView,
  ComputedScheduleStatus,
  formatShortLevelBadge,
  getStudentTodayYmd,
  NormalizedScheduleSessionItem,
} from '../utils/sessionLessonResolver';
import {
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  formatSessionLocalTime,
  getCityLabelForTimeZone,
  getSchoolTimeZoneLabel,
  getTimeZoneOffsetSummary,
  normalizeTimeZone,
} from '../utils/worldTime';
import { CleanScheduleModal } from './CleanScheduleModal';
import { SessionStatusControl } from './SessionStatusControl';
import { StatusChip } from './StatusChip';
import { AddToCalendarButtons } from './WorldTimeComponents';

interface CalendarWorkspaceProps {
  mode: 'owner' | 'teacher' | 'student' | 'guardian';
  currentUser: UserProfile;
  classes: ClassCohort[];
  sessions: ClassSession[];
  attendance?: AttendanceRecord[];
  homework?: HomeworkAssignment[];
  lessonItems?: LessonItem[];
  classLessons?: ClassLessonDoc[];
  publishedStudioLessons?: ContentLessonDoc[];
  completedLessonSet?: Set<string>;
  selectedClassId?: string;
  onSelectClass?: (classId: string) => void;
  onOpenLesson?: (session: ClassSession) => void;
  onJoinLiveClass?: (session: ClassSession) => void;
  onOpenCheckAllClasses?: () => void;
  trialSlots: TrialSlot[];
  rescheduleRequests: RescheduleRequest[];
  holidays: MyanmarHoliday[];
  teachers?: UserProfile[];
  students?: UserProfile[];
  schoolTimeZone?: string;
  displayTimeZone?: string;
  displayContextLabel?: string;
  isDemoSandbox: boolean;
  onDemoAddSessions?: (created: ClassSession[]) => void;
  onDemoSaveTrialSlot?: (slot: TrialSlot) => void;
  onDemoDeleteTrialSlot?: (slotId: string) => void;
  onDemoAddReschedule?: (req: RescheduleRequest) => void;
  onDemoUpdateReschedule?: (req: RescheduleRequest) => void;
  onDemoApplyScheduleCleanup?: (report: ScheduleCleanupReport) => void;
  onToast: (msg: string) => void;
}

export const CalendarWorkspace: React.FC<CalendarWorkspaceProps> = ({
  mode,
  currentUser,
  classes,
  sessions,
  attendance = [],
  homework = [],
  lessonItems = [],
  classLessons = [],
  publishedStudioLessons = [],
  completedLessonSet,
  selectedClassId,
  onSelectClass,
  onOpenLesson,
  onJoinLiveClass,
  onOpenCheckAllClasses,
  trialSlots,
  rescheduleRequests,
  holidays,
  teachers = [],
  students = [],
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  displayTimeZone,
  displayContextLabel,
  isDemoSandbox,
  onDemoAddSessions,
  onDemoSaveTrialSlot,
  onDemoDeleteTrialSlot,
  onDemoAddReschedule,
  onDemoUpdateReschedule,
  onDemoApplyScheduleCleanup,
  onToast,
}) => {
  const { t } = useTranslation();
  const schoolTz = normalizeTimeZone(schoolTimeZone);
  const activeTz = normalizeTimeZone(
    displayTimeZone || currentUser.timeZone || schoolTz
  );
  const activeContextLabel =
    displayContextLabel ||
    (activeTz === schoolTz && mode === 'owner'
      ? getSchoolTimeZoneLabel(schoolTz)
      : 'your time');
  const activeCity = getCityLabelForTimeZone(activeTz);

  const todayMmt = getMyanmarTodayIso();
  const viewerTodayYmd = useMemo(() => getStudentTodayYmd(activeTz), [activeTz]);
  const viewerTomorrowYmd = useMemo(() => {
    const dt = DateTime.fromISO(viewerTodayYmd, { zone: activeTz }).plus({ days: 1 });
    return dt.isValid ? dt.toFormat('yyyy-MM-dd') : '';
  }, [viewerTodayYmd, activeTz]);
  const cutoff14DaysYmd = useMemo(() => {
    const dt = DateTime.fromISO(viewerTodayYmd, { zone: activeTz }).plus({ days: 14 });
    return dt.isValid ? dt.toFormat('yyyy-MM-dd') : '9999-12-31';
  }, [viewerTodayYmd, activeTz]);

  const [empowerReady, setEmpowerReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    ensureEmpowerStructureLoaded().then(() => {
      if (mounted) setEmpowerReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const [viewMode, setViewMode] = useState<'list' | 'week' | 'month'>('list');
  const [classFilter, setClassFilter] = useState<string>(() => {
    if (selectedClassId && classes.some((c) => c.id === selectedClassId)) {
      return selectedClassId;
    }
    return 'ALL';
  });

  // Sync when StudentPortal selectedClassId changes externally
  useEffect(() => {
    if (
      (mode === 'student' || mode === 'guardian') &&
      selectedClassId &&
      classes.some((c) => c.id === selectedClassId) &&
      classFilter !== 'ALL' &&
      classFilter !== selectedClassId
    ) {
      setClassFilter(selectedClassId);
    }
  }, [selectedClassId, mode, classes, classFilter]);

  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [pastExpanded, setPastExpanded] = useState(false);
  const [showCancelledForStaff, setShowCancelledForStaff] = useState(false);
  const [cleanScheduleOpen, setCleanScheduleOpen] = useState(false);
  const [monthCursor, setMonthCursor] = useState(viewerTodayYmd.slice(0, 7)); // YYYY-MM

  // Build normalized, deduplicated schedule view across all modes
  const normalizedView = useMemo(() => {
    void empowerReady;
    return buildNormalizedScheduleView({
      mode,
      sessions,
      classes,
      publishedStudioLessons,
      attendance,
      lessonItems,
      classLessons,
      completedLessonSet,
      targetStudentId:
        mode === 'student' || mode === 'guardian' ? currentUser.uid : undefined,
      students,
      viewerTimeZone: activeTz,
      schoolTimeZone: schoolTz,
      includeCancelledForStaff: showCancelledForStaff,
    });
  }, [
    empowerReady,
    mode,
    sessions,
    classes,
    publishedStudioLessons,
    attendance,
    lessonItems,
    classLessons,
    completedLessonSet,
    currentUser.uid,
    students,
    activeTz,
    schoolTz,
    showCancelledForStaff,
  ]);

  const cleanClasses = normalizedView.cleanClasses;

  // Per-class session count map (matches Lessons & Home counts 100%)
  const countByClassId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of normalizedView.items) {
      if (item.computedStatus === 'Cancelled') continue;
      map.set(item.classId, (map.get(item.classId) || 0) + 1);
    }
    return map;
  }, [normalizedView.items]);

  const orphanItemsCount = useMemo(
    () => normalizedView.items.filter((i) => i.isOrphanOrTestClass).length,
    [normalizedView.items]
  );

  // Filter items by selected class chip
  const filteredItems = useMemo(() => {
    return normalizedView.items.filter((item) => {
      if (classFilter === 'ALL') return true;
      if (classFilter === '__ORPHAN__') return item.isOrphanOrTestClass;
      return item.classId === classFilter;
    });
  }, [normalizedView.items, classFilter]);

  // Split into Upcoming (including Live now / Starting soon / Today) vs Past
  const upcomingItems = useMemo(
    () =>
      filteredItems
        .filter((item) => !item.isPast && item.computedStatus !== 'Cancelled')
        .sort((a, b) => a.startMs - b.startMs),
    [filteredItems]
  );

  const pastItems = useMemo(
    () =>
      filteredItems
        .filter((item) => item.isPast || item.computedStatus === 'Cancelled')
        .sort((a, b) => b.startMs - a.startMs), // Newest first!
    [filteredItems]
  );

  // Next 14 days first for Upcoming
  const { visibleUpcomingItems, hiddenUpcomingCount } = useMemo(() => {
    if (showAllUpcoming) {
      return { visibleUpcomingItems: upcomingItems, hiddenUpcomingCount: 0 };
    }
    const within14Days = upcomingItems.filter(
      (item) => item.localDateYmd <= cutoff14DaysYmd
    );
    if (within14Days.length > 0) {
      return {
        visibleUpcomingItems: within14Days,
        hiddenUpcomingCount: Math.max(0, upcomingItems.length - within14Days.length),
      };
    }
    // If no session falls in the next 14 days, show the first 14 upcoming sessions
    const firstBatch = upcomingItems.slice(0, 14);
    return {
      visibleUpcomingItems: firstBatch,
      hiddenUpcomingCount: Math.max(0, upcomingItems.length - firstBatch.length),
    };
  }, [upcomingItems, showAllUpcoming, cutoff14DaysYmd]);

  const formatDayHeaderLabel = (dateYmd: string): string => {
    const dt = DateTime.fromISO(dateYmd, { zone: activeTz });
    const formattedDate = dt.isValid
      ? dt.toFormat(dt.year !== DateTime.now().year ? 'ccc d LLL yyyy' : 'ccc d LLL')
      : dateYmd;
    if (dateYmd === viewerTodayYmd) {
      return `${t('schedule.todayLabel', 'Today')} · ${formattedDate}`;
    }
    if (dateYmd === viewerTomorrowYmd) {
      return `${t('schedule.tomorrowLabel', 'Tomorrow')} · ${formattedDate}`;
    }
    return formattedDate;
  };

  // Group visible upcoming items by localDateYmd
  const upcomingDayGroups = useMemo(() => {
    const groups: Array<{
      dateYmd: string;
      headerLabel: string;
      holidayName?: string;
      items: NormalizedScheduleSessionItem[];
    }> = [];
    const byDay = new Map<string, NormalizedScheduleSessionItem[]>();
    for (const item of visibleUpcomingItems) {
      const list = byDay.get(item.localDateYmd) || [];
      list.push(item);
      byDay.set(item.localDateYmd, list);
    }
    for (const [dateYmd, dayItems] of byDay.entries()) {
      const hol = holidays.find((h) => h.date === dateYmd);
      groups.push({
        dateYmd,
        headerLabel: formatDayHeaderLabel(dateYmd),
        holidayName: hol?.name,
        items: dayItems,
      });
    }
    return groups;
  }, [visibleUpcomingItems, holidays, viewerTodayYmd, viewerTomorrowYmd, activeTz]);

  // Group past items by localDateYmd (newest day first)
  const pastDayGroups = useMemo(() => {
    const groups: Array<{
      dateYmd: string;
      headerLabel: string;
      items: NormalizedScheduleSessionItem[];
    }> = [];
    const byDay = new Map<string, NormalizedScheduleSessionItem[]>();
    for (const item of pastItems) {
      const list = byDay.get(item.localDateYmd) || [];
      list.push(item);
      byDay.set(item.localDateYmd, list);
    }
    for (const [dateYmd, dayItems] of byDay.entries()) {
      groups.push({
        dateYmd,
        headerLabel: formatDayHeaderLabel(dateYmd),
        items: dayItems,
      });
    }
    return groups;
  }, [pastItems, viewerTodayYmd, viewerTomorrowYmd, activeTz]);

  // Past status breakdown counts
  const pastStatusSummary = useMemo(() => {
    let attended = 0;
    let done = 0;
    let missedOrNotMarked = 0;
    for (const item of pastItems) {
      if (item.computedStatus === 'Attended') attended += 1;
      else if (item.computedStatus === 'Completed' || item.computedStatus === 'Done') done += 1;
      else if (item.computedStatus === 'Missed' || item.computedStatus === 'Not marked') {
        missedOrNotMarked += 1;
      }
    }
    return { attended, done, missedOrNotMarked };
  }, [pastItems]);

  // Recurring session generator (Owner)
  const [genClassId, setGenClassId] = useState(cleanClasses[0]?.id || classes[0]?.id || '');
  const [genStartDate, setGenStartDate] = useState(todayMmt);
  const [genWeeks, setGenWeeks] = useState(4);
  const [genResult, setGenResult] = useState('');

  // Teacher trial availability slot creator (Owner / Teacher)
  const [slotTeacherId, setSlotTeacherId] = useState(
    mode === 'teacher' ? currentUser.uid : teachers[0]?.uid || currentUser.uid
  );
  const [slotDate, setSlotDate] = useState(todayMmt);
  const [slotStart, setSlotStart] = useState('18:00');
  const [slotEnd, setSlotEnd] = useState('18:25');
  const [slotUrl] = useState('https://zoom.us/j/98826507899');

  // Student reschedule request form
  const [reqSessionId, setReqSessionId] = useState(upcomingItems[0]?.session.id || '');
  const [reqPropDate, setReqPropDate] = useState(todayMmt);
  const [reqPropTime, setReqPropTime] = useState('19:30');
  const [reqReason, setReqReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!reqSessionId && upcomingItems.length > 0) {
      setReqSessionId(upcomingItems[0].session.id);
    }
  }, [reqSessionId, upcomingItems]);

  const actor = { uid: currentUser.uid, email: currentUser.email, role: currentUser.role };

  const monthHolidays = useMemo(
    () => holidays.filter((h) => h.date.startsWith(monthCursor)),
    [holidays, monthCursor]
  );

  // Build month grid cells
  const monthGridDays = useMemo(() => {
    const [yr, mo] = monthCursor.split('-').map(Number);
    const first = new Date(Date.UTC(yr, (mo || 1) - 1, 1));
    const daysInMonth = new Date(Date.UTC(yr, mo || 1, 0)).getUTCDate();
    const startPad = first.getUTCDay();
    const cells: Array<{ dateIso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startPad; i++) cells.push({ dateIso: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateIso: `${monthCursor}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  }, [monthCursor]);

  // Next 7 days for Week view
  const weekDays = useMemo(() => {
    const base = new Date(`${viewerTodayYmd}T00:00:00Z`);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base.getTime());
      d.setUTCDate(base.getUTCDate() + i);
      return {
        iso: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        }),
      };
    });
  }, [viewerTodayYmd]);

  const translateStatusLabel = (status: ComputedScheduleStatus): string => {
    switch (status) {
      case 'Live now':
        return t('schedule.statusLiveNow', 'Live now');
      case 'Starting soon':
        return t('schedule.statusStartingSoon', 'Starting soon');
      case 'Today':
        return t('schedule.statusToday', 'Today');
      case 'Upcoming':
        return t('schedule.statusUpcoming', 'Upcoming');
      case 'Attended':
        return t('schedule.statusAttended', 'Attended');
      case 'Completed':
        return t('schedule.statusCompleted', 'Completed');
      case 'Done':
        return t('schedule.statusDone', 'Done');
      case 'Missed':
        return t('schedule.statusMissed', 'Missed');
      case 'Not marked':
        return t('schedule.statusNotMarked', 'Not marked');
      case 'Cancelled':
        return t('schedule.statusCancelled', 'Cancelled');
    }
  };

  const handleClassChipClick = (cid: string) => {
    setClassFilter(cid);
    if (cid !== 'ALL' && cid !== '__ORPHAN__' && onSelectClass) {
      onSelectClass(cid);
    }
  };

  const handleJoinClass = (item: NormalizedScheduleSessionItem) => {
    if (onJoinLiveClass) {
      onJoinLiveClass(item.session);
      return;
    }
    const cohort = classes.find((c) => c.id === item.classId);
    const url = (item.session.meetingUrl || cohort?.meetingUrl || '').trim();
    if (!url) {
      onToast(
        t(
          'schedule.noMeetingLinkYet',
          'Live class link will appear here before class starts.'
        )
      );
      return;
    }
    window.location.assign(url);
  };

  const handleGenerateSessions = async (e: React.FormEvent) => {
    e.preventDefault();
    const cohort = classes.find((c) => c.id === genClassId);
    if (!cohort) return;
    setBusy(true);
    try {
      if (isDemoSandbox) {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const holidayMap = new Map(holidays.map((h) => [h.date, h.name]));
        const existingKeys = new Set(
          sessions.map((s) => `${s.classId}_${s.date}_${s.startTimeMmt}`)
        );
        const start = new Date(`${genStartDate}T00:00:00Z`);
        const created: ClassSession[] = [];
        const skipped: string[] = [];
        const [sh, sm] = (cohort.scheduleTimeMmt || '19:00').split(':').map(Number);
        const endMins =
          ((sh || 19) * 60 + (sm || 0) + (cohort.durationMinutes || 90)) % (24 * 60);
        const endTimeMmt = `${String(Math.floor(endMins / 60)).padStart(2, '0')}:${String(
          endMins % 60
        ).padStart(2, '0')}`;
        const structureItems = getStructureItemsForLevel(
          cohort.levelId,
          publishedStudioLessons
        );
        let idx = sessions.filter(
          (s) => s.classId === cohort.id && s.status !== 'Cancelled'
        ).length;

        for (let i = 0; i < genWeeks * 7; i++) {
          const cur = new Date(start.getTime());
          cur.setUTCDate(start.getUTCDate() + i);
          const iso = cur.toISOString().slice(0, 10);
          if (!cohort.scheduleDays.includes(dayNames[cur.getUTCDay()])) continue;
          const hol = holidayMap.get(iso);
          if (hol) {
            skipped.push(`${iso} (${hol})`);
            continue;
          }
          if (existingKeys.has(`${cohort.id}_${iso}_${cohort.scheduleTimeMmt}`)) continue;
          const structItem = structureItems[idx];
          idx += 1;
          const cleanTitle = structItem
            ? formatCleanLessonTitle(
                structItem.lessonName,
                structItem.lessonCode,
                structItem.shortLessonCode
              )
            : `Session #${idx}`;
          const utcRange = computeSessionUtcRange(
            iso,
            cohort.scheduleTimeMmt,
            endTimeMmt,
            cohort.durationMinutes || 90,
            cohort.createdInTimeZone || schoolTz
          );
          created.push({
            id: buildDeterministicSessionId(cohort.id, iso, cohort.scheduleTimeMmt),
            classId: cohort.id,
            className: cohort.name,
            levelId: cohort.levelId,
            teacherIds: cohort.teacherIds,
            studentIds: cohort.studentIds,
            guardianIds: cohort.guardianIds || [],
            sessionNumber: idx,
            unitNumber: structItem?.unitNumber || 1,
            lessonCode: structItem?.lessonCode,
            lessonLevelId: cohort.levelId,
            lessonTitle: cleanTitle,
            practiceSetId: structItem
              ? structItem.practiceSetId || `${structItem.lessonCode}-PRAC`
              : undefined,
            studioLessonId: structItem?.lessonCode,
            date: iso,
            startTimeMmt: cohort.scheduleTimeMmt,
            endTimeMmt,
            startAtUtc: utcRange.startAtUtc,
            endAtUtc: utcRange.endAtUtc,
            createdInTimeZone: utcRange.createdInTimeZone,
            durationHours: Number(((cohort.durationMinutes || 90) / 60).toFixed(2)),
            topic: cleanTitle,
            meetingUrl: cohort.meetingUrl || '',
            attendanceConfirmed: false,
            status: 'Scheduled',
          });
        }
        onDemoAddSessions?.(created);
        setGenResult(
          `Generated ${created.length} sessions · Skipped ${skipped.length} Myanmar holidays${
            skipped.length ? `: ${skipped.join(', ')}` : ''
          }.`
        );
        onToast(`Generated ${created.length} recurring sessions for ${cohort.name}!`);
      } else {
        const res = await generateRecurringSessionsSkippingHolidays(
          cohort,
          genStartDate,
          genWeeks,
          holidays,
          sessions,
          actor,
          schoolTz
        );
        setGenResult(
          `Generated ${res.created.length} sessions · Skipped ${res.skippedHolidays.length} Myanmar holidays.`
        );
        onToast(`Generated ${res.created.length} recurring sessions!`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddTrialSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const clash = trialSlots.find(
      (s) =>
        s.teacherId === slotTeacherId &&
        s.date === slotDate &&
        s.startTimeMmt === slotStart &&
        s.status !== 'Cancelled'
    );
    if (clash) {
      onToast(
        'Double-booking prevented: that teacher already has a trial slot at this exact time.'
      );
      return;
    }
    const teacherObj = teachers.find((t) => t.uid === slotTeacherId) || currentUser;
    const now = new Date().toISOString();
    const utcRange = computeSessionUtcRange(slotDate, slotStart, slotEnd, 25, schoolTz);
    const slotInput = {
      teacherId: teacherObj.uid,
      teacherName: teacherObj.displayName,
      date: slotDate,
      startTimeMmt: slotStart,
      endTimeMmt: slotEnd,
      startAtUtc: utcRange.startAtUtc,
      endAtUtc: utcRange.endAtUtc,
      createdInTimeZone: utcRange.createdInTimeZone,
      meetingUrl: slotUrl.trim(),
      status: 'Available' as const,
    };
    setBusy(true);
    try {
      if (isDemoSandbox) {
        onDemoSaveTrialSlot?.({ ...slotInput, id: `tslot_${Date.now()}`, updatedAt: now });
      } else {
        await saveTrialSlot(slotInput, actor, schoolTz);
      }
      onToast(
        `Published free trial slot on ${slotDate} at ${slotStart} (${getCityLabelForTimeZone(
          schoolTz
        )}).`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSlot = async (slot: TrialSlot) => {
    if (isDemoSandbox) {
      onDemoDeleteTrialSlot?.(slot.id);
      onToast('Removed trial slot.');
      return;
    }
    await deleteTrialSlot(slot.id, actor);
    onToast('Removed trial slot.');
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedItem = normalizedView.items.find((i) => i.session.id === reqSessionId);
    const sess = matchedItem?.session || sessions.find((s) => s.id === reqSessionId);
    if (!sess || !reqReason.trim()) return;
    setBusy(true);
    const now = new Date().toISOString();
    try {
      if (isDemoSandbox) {
        const created: RescheduleRequest = {
          id: `resch_${Date.now()}`,
          sessionId: sess.id,
          classId: sess.classId,
          className: sess.className,
          studentId: currentUser.uid,
          studentName: currentUser.displayName,
          guardianUid: currentUser.guardianUid,
          teacherIds: sess.teacherIds,
          originalDate: sess.date,
          originalTimeMmt: sess.startTimeMmt,
          proposedDate: reqPropDate,
          proposedTimeMmt: reqPropTime,
          reason: reqReason.trim(),
          status: 'Pending',
          createdAt: now,
          updatedAt: now,
        };
        onDemoAddReschedule?.(created);
      } else {
        await createRescheduleRequest({
          sessionId: sess.id,
          classId: sess.classId,
          className: sess.className,
          studentId: currentUser.uid,
          studentName: currentUser.displayName,
          guardianUid: currentUser.guardianUid,
          teacherIds: sess.teacherIds,
          originalDate: sess.date,
          originalTimeMmt: sess.startTimeMmt,
          proposedDate: reqPropDate,
          proposedTimeMmt: reqPropTime,
          reason: reqReason.trim(),
        });
      }
      setReqReason('');
      onToast('Reschedule / make-up request sent to your teacher!');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewReschedule = async (
    req: RescheduleRequest,
    decision: 'Approved' | 'Declined'
  ) => {
    setBusy(true);
    const note =
      decision === 'Approved'
        ? 'Approved in Heinfinity English.'
        : 'Unable to accommodate this time—please suggest another slot.';
    try {
      if (isDemoSandbox) {
        onDemoUpdateReschedule?.({
          ...req,
          status: decision,
          reviewedBy: currentUser.uid,
          reviewNote: note,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await reviewRescheduleRequest(req, decision, note, actor);
      }
      onToast(`${decision} reschedule request for ${req.studentName}.`);
    } finally {
      setBusy(false);
    }
  };

  // Consistent 3-Line Session Card Component (Requirement #4)
  const renderSessionCard = (item: NormalizedScheduleSessionItem) => {
    const { session: s, localTime } = item;
    const isStaff = mode === 'owner' || mode === 'teacher';
    const hasDuplicateOrOrphanWarning =
      isStaff &&
      (item.mergedSessionIds.length > 0 ||
        item.hadPlaceholderMerged ||
        item.isOrphanOrTestClass);

    return (
      <div
        key={s.id}
        className="p-4 rounded-xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors hover:border-[#8A1F31]/40"
      >
        <div className="space-y-1.5 min-w-0 flex-1">
          {/* LINE 1: Time in viewer's time zone (big), with school time (Myanmar) small below */}
          <div>
            <div className="text-sm sm:text-base font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
              <span>{localTime.primary}</span>
            </div>
            <div className="text-xs text-[#6E6468] dark:text-[#A99EA2] pl-5.5 tabular-nums">
              {localTime.schoolSecondary}
              {isStaff && item.studentTimeLabels.length > 0 && (
                <span className="ml-2 text-[#8A1F31] dark:text-[#FF9EB0]">
                  · {t('schedule.studentTimeLabel', "Student's time")}:{' '}
                  {item.studentTimeLabels.slice(0, 3).join(' · ')}
                </span>
              )}
            </div>
          </div>

          {/* LINE 2: Class name + level tag (B1/B2) + Session number */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C5256] dark:text-[#D5CBD0] pl-5.5">
            <span className="font-bold text-[#1F1A1C] dark:text-white">
              {item.className}
            </span>
            <span aria-hidden="true">·</span>
            <span className="px-1.5 py-0.5 rounded bg-[#F9ECEE] dark:bg-[#E0596F]/20 text-[#8A1F31] dark:text-[#FF9EB0] font-bold text-[11px]">
              {item.levelDisplay}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold tabular-nums">
              {t('student.sessionNum', 'Session #{{num}}', { num: item.sessionNumber })}
            </span>
            {item.unitTitle && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#6E6468] dark:text-[#A89CA0]">
                  {item.unitTitle}
                </span>
              </>
            )}

            {/* Owner/Teacher Duplicate or Orphan warning badge + Clean up trigger */}
            {hasDuplicateOrOrphanWarning && (
              <span className="inline-flex items-center gap-1.5 ml-1 px-2 py-0.5 rounded-md bg-[#FFF6E0] dark:bg-[#B7791F]/25 text-[#8F5B14] dark:text-[#FFD23F] text-[11px] font-semibold">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>
                  {item.isOrphanOrTestClass
                    ? t('schedule.orphanWarningTag', 'Orphan / Duplicate class')
                    : t('schedule.duplicateMergedTag', 'Duplicate merged')}
                </span>
                <button
                  type="button"
                  onClick={() => setCleanScheduleOpen(true)}
                  className="underline font-bold text-[#8A1F31] dark:text-[#FF9EB0] hover:opacity-80 cursor-pointer ml-0.5"
                >
                  {t('schedule.cleanUpInlineBtn', 'Clean up')}
                </button>
              </span>
            )}
          </div>

          {/* LINE 3: Lesson title once ("1A · Ask and answer personal questions") with code in a small tag (L3-B1-U01-1A) */}
          <div className="flex flex-wrap items-center gap-2 pl-5.5 pt-0.5">
            {item.lessonCode && (
              <span className="px-2 py-0.5 rounded bg-[#F6F1EE] dark:bg-[#2A2326] border border-[#E8DFD5] dark:border-[#3A3135] font-mono text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF9EB0] shrink-0">
                {item.lessonCode}
              </span>
            )}
            <span className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {item.cleanLessonTitle}
            </span>
          </div>
        </div>

        {/* Right-aligned Status & Small Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 pl-5.5 lg:pl-0">
          {/* Join live class — ONLY from 15 minutes before start through end of class */}
          {item.canJoinNow && (
            <button
              type="button"
              onClick={() => handleJoinClass(item)}
              className="px-3 py-1.5 rounded-lg bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Video className="w-3.5 h-3.5" />
              <span>{t('student.joinLiveClass', 'Join live class')}</span>
            </button>
          )}

          {/* Open lesson */}
          {onOpenLesson && (
            <button
              type="button"
              onClick={() => onOpenLesson(s)}
              className="px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFFDF9] dark:bg-[#262023] hover:border-[#8A1F31] text-[#1F1A1C] dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F]" />
              <span>{t('student.openLesson', 'Open lesson')}</span>
            </button>
          )}

          {/* Add to calendar (Google / .ics) */}
          <AddToCalendarButtons
            uid={s.id}
            title={`${item.className}: ${item.lessonCode ? `${item.lessonCode} · ` : ''}${item.cleanLessonTitle}`}
            description={`Heinfinity English live session (${item.levelDisplay} · Session #${item.sessionNumber}).`}
            location={s.meetingUrl || 'Online live class'}
            startAtUtc={localTime.startAtUtc}
            endAtUtc={localTime.endAtUtc}
            timeZone={activeTz}
            compact
          />

          {/* Owner/Teacher Session Completion Control */}
          {isStaff && (
            <SessionStatusControl
              session={s}
              cohort={classes.find((c) => c.id === s.classId)}
              attendance={attendance}
              actor={{
                uid: currentUser.uid,
                email: currentUser.email,
                displayName: currentUser.displayName,
                role: currentUser.role,
              }}
              isDemoSandbox={isDemoSandbox}
              compact
              onToast={onToast}
            />
          )}

          {/* Computed Status Badge (NEVER "Scheduled" on past dates) */}
          <StatusChip label={translateStatusLabel(item.computedStatus)} />
        </div>
      </div>
    );
  };

  const totalActiveForFilter = upcomingItems.length + pastItems.length;

  return (
    <div className="space-y-5">
      {/* Top Bar: Class Filter Chips, Upcoming/Past Counters, Cleanup Tools & View Mode Toggle */}
      <div className="hq-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-base sm:text-lg font-bold text-[#1F1A1C] dark:text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 text-[#8A1F31]" />
                <span>{t('schedule.pageTitle', 'Class Schedule')}</span>
              </h2>
              <span className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                · {activeCity} ({getTimeZoneOffsetSummary(activeTz)})
              </span>
            </div>

            {/* Counter shows Upcoming (N) and Past (M), not 272 in one pile */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5256] dark:text-[#D5CBD0] tabular-nums">
              <span className="font-bold text-[#8A1F31] dark:text-[#FF9EB0]">
                {t('schedule.upcomingCountBadge', 'Upcoming ({{count}})', {
                  count: upcomingItems.length,
                })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold">
                {t('schedule.pastCountBadge', 'Past ({{count}})', {
                  count: pastItems.length,
                })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#6E6468] dark:text-[#A89CA0]">
                {t('schedule.totalPlannedCount', '{{count}} total sessions', {
                  count: totalActiveForFilter,
                })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Owner / Teacher "Clean schedule" tool */}
            {(mode === 'owner' || mode === 'teacher') && (
              <button
                type="button"
                onClick={() => setCleanScheduleOpen(true)}
                className="px-3.5 py-2 rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#8A1F31]/20 text-[#8A1F31] dark:text-[#FF9EB0] hover:bg-[#8A1F31] hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('schedule.cleanScheduleBtn', 'Clean schedule')}</span>
                {normalizedView.totalCleanupIssueCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-md bg-[#8A1F31] text-white text-[10px] font-bold tabular-nums">
                    {normalizedView.totalCleanupIssueCount}
                  </span>
                )}
              </button>
            )}

            {(mode === 'owner' || mode === 'teacher') && onOpenCheckAllClasses && (
              <button
                type="button"
                onClick={onOpenCheckAllClasses}
                className="px-3 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {t('classAudit.buttonLabel', 'Check all classes')}
              </button>
            )}

            {viewMode === 'month' && (
              <input
                type="month"
                value={monthCursor}
                onChange={(e) => setMonthCursor(e.target.value)}
                className="hq-input w-auto text-xs"
              />
            )}

            {/* Toggle: List | Week | Month */}
            <div className="flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden bg-[#F6F1EE] dark:bg-[#1F1A1D] p-0.5">
              {(
                [
                  { id: 'list', label: t('schedule.viewList', 'List') },
                  { id: 'week', label: t('schedule.viewWeek', 'Week') },
                  { id: 'month', label: t('schedule.viewMonth', 'Month') },
                ] as const
              ).map((vm) => (
                <button
                  key={vm.id}
                  type="button"
                  onClick={() => setViewMode(vm.id)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === vm.id
                      ? 'bg-[#8A1F31] text-white shadow-2xs'
                      : 'text-[#5C5256] dark:text-[#D5CBD0] hover:text-[#1F1A1C] dark:hover:text-white'
                  }`}
                >
                  {vm.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Class Filter Chips */}
        {cleanClasses.length === 1 && mode !== 'owner' && orphanItemsCount === 0 ? (
          <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[#1F1A1C] dark:text-white">
                {cleanClasses[0].name}
              </span>
              <span className="text-[#6E6468]">·</span>
              <span className="font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                Level {formatShortLevelBadge(cleanClasses[0].levelId)}
              </span>
              <span className="text-[#6E6468]">·</span>
              <span className="tabular-nums text-[#6E6468] dark:text-[#A89CA0]">
                {countByClassId.get(cleanClasses[0].id) || totalActiveForFilter}{' '}
                {t('student.sessionsUnit', 'sessions')}
              </span>
            </div>
          </div>
        ) : (
          <div className="pt-3 border-t border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleClassChipClick('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  classFilter === 'ALL'
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-white border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                }`}
              >
                {t('schedule.allClassesChip', 'All classes')} (
                {
                  normalizedView.items.filter((i) => i.computedStatus !== 'Cancelled')
                    .length
                }
                )
              </button>

              {cleanClasses.map((cls) => {
                const count = countByClassId.get(cls.id) || 0;
                const active = classFilter === cls.id;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => handleClassChipClick(cls.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                        : 'bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-white border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                    }`}
                  >
                    {cls.name} · {formatShortLevelBadge(cls.levelId)} ({count})
                  </button>
                );
              })}

              {(mode === 'owner' || mode === 'teacher') && orphanItemsCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleClassChipClick('__ORPHAN__')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums inline-flex items-center gap-1 ${
                    classFilter === '__ORPHAN__'
                      ? 'bg-[#C4342D] text-white border-[#C4342D]'
                      : 'bg-[#FCEBEA] dark:bg-[#C4342D]/20 text-[#A42620] dark:text-[#FF948E] border-[#C4342D]/30'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>
                    {t('schedule.orphanFilterChip', 'Orphan / Duplicate')} ({orphanItemsCount})
                  </span>
                </button>
              )}
            </div>

            {(mode === 'owner' || mode === 'teacher') && (
              <label className="inline-flex items-center gap-1.5 text-xs text-[#6E6468] dark:text-[#A89CA0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCancelledForStaff}
                  onChange={(e) => setShowCancelledForStaff(e.target.checked)}
                  className="rounded border-[#EFE5E3]"
                />
                <span>{t('schedule.showCancelledToggle', 'Show cancelled')}</span>
              </label>
            )}
          </div>
        )}
      </div>

      {/* VIEW 1: LIST VIEW (Upcoming grouped by day with sticky date header + collapsed Past sessions) */}
      {viewMode === 'list' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-5">
            {/* UPCOMING SECTION */}
            <div className="hq-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading text-base font-bold text-[#1F1A1C] dark:text-white flex items-center gap-2 tabular-nums">
                  <CalendarDays className="w-5 h-5 text-[#8A1F31]" />
                  <span>
                    {t('schedule.upcomingSectionTitle', 'Upcoming')} ({upcomingItems.length})
                  </span>
                </h3>
                {upcomingItems.length > 0 && (
                  <span className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                    {showAllUpcoming
                      ? t('schedule.showingAllUpcoming', 'Showing all upcoming sessions')
                      : t('schedule.showingNext14Days', 'Showing next 14 days first')}
                  </span>
                )}
              </div>

              {upcomingDayGroups.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#FFFDF9] dark:bg-[#1E191B] border border-[#EFE5E3] dark:border-[#2E272B] text-center space-y-1">
                  <p className="text-sm font-semibold text-[#1F1A1C] dark:text-white">
                    {t('schedule.noUpcomingTitle', 'No upcoming sessions scheduled')}
                  </p>
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                    {pastItems.length > 0
                      ? t(
                          'schedule.checkPastBelow',
                          'Open Past sessions below to review completed lessons.'
                        )
                      : t('schedule.noSessionsForFilter', 'No sessions match your current filter.')}
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {upcomingDayGroups.map((group) => (
                    <div key={group.dateYmd} className="space-y-2.5">
                      {/* Sticky Date Header */}
                      <div className="sticky top-0 z-10 py-1.5 px-3 rounded-lg bg-[#FFF8F3]/95 dark:bg-[#241E21]/95 backdrop-blur-xs border border-[#E8DFD5] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#8A1F31] dark:text-[#FF9EB0]">
                          {group.headerLabel}
                        </span>
                        {group.holidayName && (
                          <span className="text-[11px] font-semibold text-[#8F5B14] dark:text-[#FFD23F]">
                            {t('schedule.publicHolidayPrefix', 'Holiday')}: {group.holidayName}
                          </span>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        {group.items.map((item) => renderSessionCard(item))}
                      </div>
                    </div>
                  ))}

                  {/* Show more / Show next 14 days button */}
                  {(hiddenUpcomingCount > 0 || showAllUpcoming) && (
                    <div className="pt-1 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setShowAllUpcoming((prev) => !prev)}
                        className="px-4 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31] text-xs font-bold text-[#8A1F31] dark:text-[#FF9EB0] inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
                      >
                        {showAllUpcoming ? (
                          <>
                            <ChevronUp className="w-4 h-4" />
                            <span>
                              {t('schedule.showNext14DaysOnlyBtn', 'Show next 14 days only')}
                            </span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-4 h-4" />
                            <span>
                              {t(
                                'schedule.showMoreUpcomingBtn',
                                'Show more ({{count}} more upcoming)',
                                { count: hiddenUpcomingCount }
                              )}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PAST SESSIONS SECTION (Collapsed by default, newest first) */}
            <div className="hq-card overflow-hidden">
              <button
                type="button"
                onClick={() => setPastExpanded((prev) => !prev)}
                className="w-full p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[#FFF8F3]/60 dark:hover:bg-[#241E21]/50 transition cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-heading text-base font-bold text-[#1F1A1C] dark:text-white tabular-nums">
                    {t('schedule.pastSessionsHeading', 'Past sessions ({{count}})', {
                      count: pastItems.length,
                    })}
                  </span>
                  {pastItems.length > 0 && (
                    <span className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                      · {pastStatusSummary.attended}{' '}
                      {t('schedule.statusAttended', 'Attended')} · {pastStatusSummary.done}{' '}
                      {t('schedule.statusDone', 'Done')} · {pastStatusSummary.missedOrNotMarked}{' '}
                      {mode === 'student' || mode === 'guardian'
                        ? t('schedule.statusMissed', 'Missed')
                        : t('schedule.statusNotMarked', 'Not marked')}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#8A1F31] dark:text-[#FF9EB0]">
                  <span>
                    {pastExpanded
                      ? t('schedule.hidePastBtn', 'Hide past sessions')
                      : t('schedule.showPastBtn', 'Show past sessions (newest first)')}
                  </span>
                  {pastExpanded ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {pastExpanded && (
                <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-5">
                  {pastDayGroups.length === 0 ? (
                    <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] py-2">
                      {t('schedule.noPastSessions', 'No past sessions yet.')}
                    </p>
                  ) : (
                    pastDayGroups.map((group) => (
                      <div key={group.dateYmd} className="space-y-2.5">
                        <div className="sticky top-0 z-10 py-1.5 px-3 rounded-lg bg-[#F6F1EE]/95 dark:bg-[#241E21]/95 backdrop-blur-xs border border-[#E8DFD5] dark:border-[#2E272B] flex items-center justify-between">
                          <span className="text-xs font-bold text-[#5C5256] dark:text-[#D5CBD0]">
                            {group.headerLabel}
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {group.items.map((item) => renderSessionCard(item))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: Myanmar Public Holidays */}
          <div className="lg:col-span-4 hq-card p-5 space-y-3">
            <h3 className="font-heading text-base flex items-center gap-2">
              <Flag className="w-5 h-5 text-[#8A1F31]" />
              <span>{t('schedule.myanmarHolidaysTitle', 'Myanmar Public Holidays')}</span>
            </h3>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {holidays.map((h) => (
                <div
                  key={h.id}
                  className="p-2.5 rounded-xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between text-xs"
                >
                  <span className="font-bold">{h.name}</span>
                  <span className="font-mono text-[11px] text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                    {h.date}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: WEEK VIEW */}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((wd) => {
            const dayItems = filteredItems.filter((item) => item.localDateYmd === wd.iso);
            const dayTrials =
              mode === 'owner' || mode === 'teacher'
                ? trialSlots
                    .map((tSlot) => ({
                      slot: tSlot,
                      fmt: formatSessionLocalTime({
                        startAtUtc: tSlot.startAtUtc,
                        endAtUtc: tSlot.endAtUtc,
                        date: tSlot.date,
                        startTimeMmt: tSlot.startTimeMmt,
                        endTimeMmt: tSlot.endTimeMmt,
                        durationMinutes: 25,
                        sourceTimeZone: tSlot.createdInTimeZone || schoolTz,
                        targetTimeZone: activeTz,
                        schoolTimeZone: schoolTz,
                      }),
                    }))
                    .filter(({ fmt }) => fmt.localDateYmd === wd.iso)
                : [];
            const hol = holidays.find((h) => h.date === wd.iso);
            return (
              <div
                key={wd.iso}
                className={`hq-card p-3 space-y-2 ${
                  wd.iso === viewerTodayYmd ? 'ring-2 ring-[#8A1F31]' : ''
                }`}
              >
                <div className="text-xs font-bold border-b border-[#1B1B1F]/15 pb-1.5 flex items-center justify-between">
                  <span>{wd.label}</span>
                  {wd.iso === viewerTodayYmd && (
                    <span className="text-[10px] text-[#8A1F31] dark:text-[#FF9EB0]">
                      {t('schedule.todayLabel', 'Today')}
                    </span>
                  )}
                </div>
                {hol && (
                  <div className="p-1.5 rounded-lg bg-[#8A1F31] text-white text-[10px] font-bold">
                    {t('schedule.publicHolidayPrefix', 'Holiday')}: {hol.name}
                  </div>
                )}
                {dayItems.map((item) => (
                  <div
                    key={item.session.id}
                    onClick={() => onOpenLesson?.(item.session)}
                    className="p-2.5 rounded-xl bg-[#FFF8F3] dark:bg-[#241E21] border border-[#E8DFD5] dark:border-[#2E272B] text-[11px] space-y-1 cursor-pointer hover:border-[#8A1F31]"
                  >
                    <div className="font-bold text-[#8A1F31] dark:text-[#FF9EB0] tabular-nums">
                      {item.localTime.localTimeShort} ({item.localTime.cityLabel})
                    </div>
                    <div className="font-semibold text-[#1F1A1C] dark:text-white truncate">
                      {item.className} · {item.levelDisplay}
                    </div>
                    <div className="text-[10px] text-[#5C5256] dark:text-[#D5CBD0] truncate">
                      {item.lessonCode ? `${item.lessonCode} · ` : ''}
                      {item.cleanLessonTitle}
                    </div>
                    <div className="pt-0.5">
                      <StatusChip label={translateStatusLabel(item.computedStatus)} />
                    </div>
                  </div>
                ))}
                {dayTrials.map(({ slot: tSlot, fmt }) => (
                  <div
                    key={tSlot.id}
                    className="p-2 rounded-xl bg-[#2E8B57]/15 border border-[#2E8B57] text-[10px] font-bold"
                  >
                    Trial {fmt.localTimeShort} ({tSlot.status})
                  </div>
                ))}
                {dayItems.length === 0 && dayTrials.length === 0 && !hol && (
                  <div className="text-[10px] text-[#6E6468] py-2">
                    {t('schedule.noClassesOnDay', 'No classes')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 3: MONTH VIEW */}
      {viewMode === 'month' && (
        <div className="hq-card p-4 space-y-3">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-[#6E6468]">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthGridDays.map((cell, i) => {
              if (!cell.dateIso) {
                return <div key={i} className="min-h-[76px] rounded-xl bg-[#1B1B1F]/5" />;
              }
              const dayItems = filteredItems.filter(
                (item) => item.localDateYmd === cell.dateIso
              );
              const hol = monthHolidays.find((h) => h.date === cell.dateIso);
              return (
                <div
                  key={cell.dateIso}
                  className={`min-h-[82px] p-1.5 rounded-xl border text-[10px] space-y-1 ${
                    cell.dateIso === viewerTodayYmd
                      ? 'border-[#8A1F31] bg-[#FFF6E0] dark:bg-[#B7791F]/15'
                      : 'border-[#1B1B1F]/15 bg-white dark:bg-[#1F1A1D]'
                  }`}
                >
                  <div className="font-bold tabular-nums">{cell.dayNum}</div>
                  {hol && (
                    <div className="px-1 py-0.5 rounded bg-[#8A1F31] text-white font-bold truncate">
                      {hol.name}
                    </div>
                  )}
                  {dayItems.slice(0, 2).map((item) => (
                    <div
                      key={item.session.id}
                      onClick={() => onOpenLesson?.(item.session)}
                      className="px-1.5 py-0.5 rounded bg-[#8A1F31] text-white font-bold truncate cursor-pointer tabular-nums"
                      title={`${item.className} · ${item.cleanLessonTitle} (${translateStatusLabel(
                        item.computedStatus
                      )})`}
                    >
                      {item.localTime.localTimeShort} {item.levelDisplay} · #{item.sessionNumber}
                    </div>
                  ))}
                  {dayItems.length > 2 && (
                    <div className="text-[9px] font-bold text-[#8A1F31] tabular-nums">
                      +{dayItems.length - 2} more
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Owner Recurring Session Generator (Skipping Myanmar Public Holidays) */}
      {mode === 'owner' && (
        <form onSubmit={handleGenerateSessions} className="hq-card p-5 space-y-4">
          <div>
            <h3 className="font-heading text-base flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-[#8A1F31]" />
              <span>
                Recurring Session Generator (Auto-Skips Myanmar Public Holidays)
              </span>
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-neutral-400 mt-0.5">
              Automatically creates sessions with deterministic IDs using a cohort’s schedule days &amp; Myanmar Time while skipping any Myanmar Public Holiday.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <select
              value={genClassId}
              onChange={(e) => setGenClassId(e.target.value)}
              className="hq-input text-xs sm:col-span-2"
            >
              {cleanClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.scheduleDays.join('/')} · {c.scheduleTimeMmt} MMT)
                </option>
              ))}
            </select>
            <input
              type="date"
              value={genStartDate}
              onChange={(e) => setGenStartDate(e.target.value)}
              className="hq-input text-xs"
            />
            <input
              type="number"
              min={1}
              max={12}
              value={genWeeks}
              onChange={(e) => setGenWeeks(Number(e.target.value) || 4)}
              className="hq-input text-xs"
              placeholder="Weeks"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
              Generate Recurring Sessions
            </button>
            {genResult && <span className="text-xs font-bold text-[#2E8B57]">{genResult}</span>}
          </div>
        </form>
      )}

      {/* Teacher / Owner Trial Availability Slots Manager */}
      {(mode === 'owner' || mode === 'teacher') && (
        <div className="hq-card p-5 space-y-4">
          <h3 className="font-heading text-base flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#8A1F31]" />
            <span>Free Trial Availability Slots (Double-Booking Protected)</span>
          </h3>
          <form
            onSubmit={handleAddTrialSlot}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs"
          >
            {mode === 'owner' ? (
              <select
                value={slotTeacherId}
                onChange={(e) => setSlotTeacherId(e.target.value)}
                className="hq-input text-xs"
              >
                {teachers.map((tUser) => (
                  <option key={tUser.uid} value={tUser.uid}>
                    {tUser.role === 'owner'
                      ? `${tUser.displayName.replace(/\s*\(Owner\)\s*$/i, '')} (Owner)`
                      : tUser.displayName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                disabled
                value={currentUser.displayName}
                className="hq-input text-xs opacity-70"
              />
            )}
            <input
              type="date"
              required
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              className="hq-input text-xs"
            />
            <input
              type="time"
              required
              value={slotStart}
              onChange={(e) => setSlotStart(e.target.value)}
              className="hq-input text-xs"
            />
            <input
              type="time"
              required
              value={slotEnd}
              onChange={(e) => setSlotEnd(e.target.value)}
              className="hq-input text-xs"
            />
            <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
              <Plus className="w-4 h-4" />
              Publish Slot
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {trialSlots.map((slot) => (
              <div
                key={slot.id}
                className="p-3.5 rounded-2xl bg-[#FFF2EC]/70 dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold tabular-nums">
                    {slot.date} · {slot.startTimeMmt}–{slot.endTimeMmt}
                  </span>
                  <StatusChip label={slot.status} />
                </div>
                <div className="text-[#6E6468] dark:text-neutral-300">{slot.teacherName}</div>
                {slot.bookedStudentName && (
                  <div className="font-bold text-[#8A1F31] dark:text-[#E0596F]">
                    Booked by: {slot.bookedStudentName}
                  </div>
                )}
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDeleteSlot(slot)}
                    className="text-[11px] font-bold text-[#C4342D] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reschedule / Make-Up Requests Section */}
      <div className="hq-card p-5 space-y-4">
        <h3 className="font-heading text-base">
          {t('schedule.rescheduleRequestsTitle', 'Reschedule & Make-Up Requests')}
        </h3>

        {mode === 'student' && (
          <form
            onSubmit={handleSubmitReschedule}
            className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] space-y-3 text-xs"
          >
            <div className="font-semibold">
              {t('schedule.requestRescheduleHeading', 'Request a Reschedule or Make-Up Slot')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={reqSessionId}
                onChange={(e) => setReqSessionId(e.target.value)}
                className="hq-input text-xs"
              >
                {normalizedView.items
                  .filter((i) => i.computedStatus !== 'Cancelled')
                  .map((item) => (
                    <option key={item.session.id} value={item.session.id}>
                      {item.localTime.localDateShort} · {item.className} (#
                      {item.sessionNumber} {item.cleanLessonTitle})
                    </option>
                  ))}
              </select>
              <input
                type="date"
                required
                value={reqPropDate}
                onChange={(e) => setReqPropDate(e.target.value)}
                className="hq-input text-xs"
              />
              <input
                type="time"
                required
                value={reqPropTime}
                onChange={(e) => setReqPropTime(e.target.value)}
                className="hq-input text-xs"
              />
            </div>
            <textarea
              rows={2}
              required
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Explain why you need to reschedule or request a make-up check-in..."
              className="hq-input text-xs"
            />
            <button
              type="submit"
              disabled={busy || normalizedView.items.length === 0}
              className="hq-btn-primary text-xs"
            >
              Submit Request to Teacher
            </button>
          </form>
        )}

        <div className="space-y-2.5">
          {rescheduleRequests.length === 0 ? (
            <p className="text-xs text-[#6E6468]">No reschedule requests yet.</p>
          ) : (
            rescheduleRequests.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">{req.studentName}</span>
                    <span className="text-[#6E6468]">· {req.className}</span>
                    <StatusChip label={req.status} />
                  </div>
                  <div className="tabular-nums">
                    Original: <strong>{req.originalDate} {req.originalTimeMmt}</strong> →
                    Proposed:{' '}
                    <strong className="text-[#8A1F31] dark:text-[#E0596F]">
                      {req.proposedDate} {req.proposedTimeMmt} MMT
                    </strong>
                  </div>
                  <p className="text-[#6E6468] dark:text-neutral-300">“{req.reason}”</p>
                  {req.reviewNote && (
                    <div className="text-[#2E8B57] font-bold">
                      Teacher note: {req.reviewNote}
                    </div>
                  )}
                </div>

                {(mode === 'owner' || mode === 'teacher') && req.status === 'Pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviewReschedule(req, 'Approved')}
                      className="px-3 py-2 rounded-xl bg-[#2E8B57] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviewReschedule(req, 'Declined')}
                      className="px-3 py-2 rounded-xl bg-[#C4342D] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Owner / Teacher "Clean schedule" Preview & Apply Modal */}
      {(mode === 'owner' || mode === 'teacher') && (
        <CleanScheduleModal
          open={cleanScheduleOpen}
          onClose={() => setCleanScheduleOpen(false)}
          classes={classes}
          sessions={sessions}
          attendance={attendance}
          homework={homework}
          lessonItems={lessonItems}
          classLessons={classLessons}
          contentLessons={publishedStudioLessons}
          users={students}
          schoolTimeZone={schoolTz}
          actor={actor}
          isDemoSandbox={isDemoSandbox}
          onDemoApplyCleanup={onDemoApplyScheduleCleanup}
          onToast={onToast}
        />
      )}
    </div>
  );
};
