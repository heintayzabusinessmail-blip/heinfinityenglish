import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FileCheck,
  FileText,
  HelpCircle,
  Lock,
  MessageSquare,
  Mic,
  PlusCircle,
  Send,
  StickyNote,
  Trash2,
} from 'lucide-react';
import {
  AuditLogEntry,
  ClassCohort,
  Enrollment,
  Quiz,
  StudentActivityEvent,
  UserProfile,
} from '../../types/hq';
import {
  ALL_CANONICAL_LEVELS,
  AVERAGE_SCORE_DEFINITION,
  buildRecurringMistakes,
  buildUnifiedActivityLog,
  buildWeeklyMinutesSeries,
  CleanWritingSpeakingItem,
  ComputedStudentRow,
  computeSkillAccuracy,
  downloadStudentReportPdf,
  formatDateOnlyInTz,
  formatDateTimeInTz,
  formatDayHeadingInTz,
  formatDurationCompact,
  formatStudentLocationAndLocalTime,
  formatTimeOnlyInTz,
  getInitials,
  getIsoDayInTz,
  getLevelDisplayInfo,
  parseTimestampMs,
  serializePrivateNotes,
  StudentLessonRow,
  TARGET_SKILLS,
  TeacherNoteEntry,
  UnifiedActivityCategory,
} from '../../utils/studentActivityAnalytics';
import { isFirestoreAssetUrl, useResolvedAssetUrlMap } from '../../utils/firestoreAssetStorage';
import { isSameLevel } from '../../utils/quizEngine';
import { updateStudentPracticeLevels } from '../../services/firestoreService';
import { AttemptReviewDrawer, LessonAttemptsDrawer } from './AttemptReviewDrawer';

export type StudentReportTab =
  | 'overview'
  | 'lessons'
  | 'practice'
  | 'writing_speaking'
  | 'attendance'
  | 'activity_log'
  | 'notes_messages'
  | 'settings';

export const STUDENT_REPORT_TABS: Array<{ id: StudentReportTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'lessons', label: 'Lessons' },
  { id: 'practice', label: 'Practice' },
  { id: 'writing_speaking', label: 'Writing and speaking' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'activity_log', label: 'Activity log' },
  { id: 'notes_messages', label: 'Notes and messages' },
  { id: 'settings', label: 'Settings' },
];

interface StudentReportViewProps {
  row: ComputedStudentRow;
  viewerProfile: UserProfile | null;
  isOwnerOrAdmin: boolean;
  teacherTimeZone: string;
  nowMs: number;
  retentionDays: number;
  activeTab: StudentReportTab;
  onChangeTab: (tab: StudentReportTab) => void;
  onBack: () => void;

  // Data passed from parent (paginated 50-at-a-time events for this student only)
  studentRawEvents: StudentActivityEvent[];
  eventsLoading?: boolean;
  hasMoreServerEvents?: boolean;
  loadingMoreEvents?: boolean;
  eventsError?: string | null;
  onLoadMoreEvents?: () => void;
  classes: ClassCohort[];
  enrollments: Enrollment[];
  quizzesById: Map<string, Quiz>;
  auditLogs: AuditLogEntry[];
  usersById: Map<string, UserProfile>;

  // Actions
  onOpenMessageModal: () => void;
  onOpenAssignModal: () => void;
  onOpenNoteModal: () => void;
  onOpenMarkingQueue?: (studentId?: string, itemId?: string) => void;
  onSaveNotesList: (studentId: string, serialized: string) => Promise<void>;
  onSendDirectMessage: (body: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

const LOG_PAGE_SIZE = 50;

export const StudentReportView: React.FC<StudentReportViewProps> = ({
  row,
  viewerProfile,
  isOwnerOrAdmin,
  teacherTimeZone,
  nowMs,
  retentionDays,
  activeTab,
  onChangeTab,
  onBack,
  studentRawEvents,
  eventsLoading = false,
  hasMoreServerEvents = false,
  loadingMoreEvents = false,
  eventsError = null,
  onLoadMoreEvents,
  classes,
  enrollments,
  quizzesById,
  auditLogs,
  usersById,
  onOpenMessageModal,
  onOpenAssignModal,
  onOpenNoteModal,
  onOpenMarkingQueue,
  onSaveNotesList,
  onSendDirectMessage,
  onNotify,
}) => {
  const stu = row.student;
  const studentTz = stu.timeZone || 'Asia/Yangon';
  const viewerUid = viewerProfile?.uid || '';
  const viewerName = viewerProfile?.displayName || viewerProfile?.email || 'Teacher';

  const [showAvgHelp, setShowAvgHelp] = useState(false);

  // Overview state
  const [selectedWeekIndex, setSelectedWeekIndex] = useState<number>(7);
  const [weekInspectorOpen, setWeekInspectorOpen] = useState<boolean>(false);

  // Lessons tab state
  const [lessonStatusFilter, setLessonStatusFilter] = useState<'ALL' | 'Completed' | 'In progress' | 'Not started'>('ALL');
  const [lessonUnitFilter, setLessonUnitFilter] = useState<string>('ALL');
  const [collapsedUnits, setCollapsedUnits] = useState<Record<number, boolean>>({});
  const [activeLessonDrawer, setActiveLessonDrawer] = useState<StudentLessonRow | null>(null);

  // Practice tab state
  const [practiceSubView, setPracticeSubView] = useState<'attempts' | 'mistakes'>('attempts');
  const [practiceDateRange, setPracticeDateRange] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [practiceLessonFilter, setPracticeLessonFilter] = useState<string>('ALL');
  const [practiceUnitFilter, setPracticeUnitFilter] = useState<string>('ALL');
  const [practiceSkillFilter, setPracticeSkillFilter] = useState<string>('ALL');
  const [practiceScoreFilter, setPracticeScoreFilter] = useState<'all' | 'below60' | '60to79' | '80plus'>('all');
  const [practiceTypeFilter, setPracticeTypeFilter] = useState<'all' | 'Lesson practice' | 'Review bank'>('all');
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);

  // Mistakes sort
  const [mistakeSkillFilter, setMistakeSkillFilter] = useState<string>('ALL');
  const [mistakeSortKey, setMistakeSortKey] = useState<'missedCount' | 'skill' | 'lesson' | 'lastMissed'>('missedCount');
  const [mistakeSortDir, setMistakeSortDir] = useState<'asc' | 'desc'>('desc');

  // Writing & speaking expandable rows
  const [expandedWsIds, setExpandedWsIds] = useState<Record<string, boolean>>({});

  // Activity log filters & pagination
  const [logCategoryFilter, setLogCategoryFilter] = useState<string>('ALL');
  const [logDateRange, setLogDateRange] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [logVisibleCount, setLogVisibleCount] = useState<number>(LOG_PAGE_SIZE);

  // Notes & messages state
  const [localNotes, setLocalNotes] = useState<TeacherNoteEntry[]>(row.privateNotes);
  const [newNoteText, setNewNoteText] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [savingNoteInline, setSavingNoteInline] = useState(false);
  const [inlineMessageText, setInlineMessageText] = useState('');
  const [sendingInlineMsg, setSendingInlineMsg] = useState(false);

  // Settings tab (Practice levels)
  const enrolledClassLevelIds = useMemo(() => {
    const map = new Map<string, string[]>();
    const enrolledIds = new Set(
      enrollments
        .filter((e) => e.studentId === stu.uid && e.status !== 'Dropped')
        .map((e) => e.classId)
    );
    classes
      .filter(
        (c) =>
          c.status !== 'Archived' &&
          ((c.studentIds || []).includes(stu.uid) || enrolledIds.has(c.id))
      )
      .forEach((cls) => {
        const key = getLevelDisplayInfo(cls.levelId).canonicalId;
        const arr = map.get(key) || [];
        if (!arr.includes(cls.name)) arr.push(cls.name);
        map.set(key, arr);
      });
    return map;
  }, [classes, enrollments, stu.uid]);

  const savedActiveLevels = useMemo(() => {
    const list: string[] = [];
    (stu.activeLevelIds || []).forEach((lvl) => {
      const id = getLevelDisplayInfo(lvl).canonicalId;
      if (!list.includes(id)) list.push(id);
    });
    if (list.length === 0 && enrolledClassLevelIds.size > 0) {
      return Array.from(enrolledClassLevelIds.keys());
    }
    return list;
  }, [stu.activeLevelIds, enrolledClassLevelIds]);

  const [draftLevels, setDraftLevels] = useState<string[]>(savedActiveLevels);
  const [savingLevels, setSavingLevels] = useState(false);
  const [levelsFeedback, setLevelsFeedback] = useState<string | null>(null);

  useEffect(() => {
    setLocalNotes(row.privateNotes);
  }, [stu.uid, row.student.privateNotes]);

  useEffect(() => {
    setDraftLevels(savedActiveLevels);
    setLevelsFeedback(null);
  }, [stu.uid, savedActiveLevels.join(',')]);

  // Tab keyboard navigation
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = STUDENT_REPORT_TABS[(idx + 1) % STUDENT_REPORT_TABS.length];
      onChangeTab(next.id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev =
        STUDENT_REPORT_TABS[(idx - 1 + STUDENT_REPORT_TABS.length) % STUDENT_REPORT_TABS.length];
      onChangeTab(prev.id);
    }
  };

  // Computed analytics (memoized cleanly)
  const skillAccuracy = useMemo(
    () =>
      computeSkillAccuracy({
        dedupedAttempts: row.dedupedAttempts,
        markedWritingSpeaking: row.writingSpeaking.marked,
        quizzesById,
      }),
    [row.dedupedAttempts, row.writingSpeaking.marked, quizzesById]
  );

  const eightWeekSeries = useMemo(
    () => buildWeeklyMinutesSeries(row.dedupedAttempts, nowMs, 8, teacherTimeZone),
    [row.dedupedAttempts, nowMs, teacherTimeZone]
  );

  const { weakestLessons, strongestLessons } = useMemo(() => {
    const completedWithScore = row.lessonProgress.lessons.filter(
      (l) => l.attemptsCount > 0 && l.bestScorePct !== null
    );
    const byAsc = [...completedWithScore].sort(
      (a, b) => (a.bestScorePct ?? 100) - (b.bestScorePct ?? 100)
    );
    const byDesc = [...completedWithScore].sort(
      (a, b) => (b.bestScorePct ?? -1) - (a.bestScorePct ?? -1)
    );
    return {
      weakestLessons: byAsc.slice(0, 3),
      strongestLessons: byDesc.slice(0, 3),
    };
  }, [row.lessonProgress.lessons]);

  // Unified activity log (only built when on Overview or Activity log)
  const unifiedEvents = useMemo(() => {
    if (activeTab !== 'overview' && activeTab !== 'activity_log') return [];
    return buildUnifiedActivityLog({
      student: stu,
      rawEvents: studentRawEvents,
      dedupedAttempts: row.dedupedAttempts,
      writingSpeakingItems: row.writingSpeaking.items,
      messages: row.stuMessages,
      attendance: row.stuAttendance,
      notes: localNotes,
      auditLogs,
    });
  }, [
    activeTab,
    stu,
    studentRawEvents,
    row.dedupedAttempts,
    row.writingSpeaking.items,
    row.stuMessages,
    row.stuAttendance,
    localNotes,
    auditLogs,
  ]);

  // Mistakes list (only built when Practice tab -> Mistakes view is active)
  const recurringMistakes = useMemo(() => {
    if (activeTab !== 'practice' || practiceSubView !== 'mistakes') return [];
    const base = buildRecurringMistakes(row.dedupedAttempts, quizzesById);
    const filtered =
      mistakeSkillFilter === 'ALL'
        ? base
        : base.filter((m) => m.skill.toLowerCase() === mistakeSkillFilter.toLowerCase());
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (mistakeSortKey === 'missedCount') cmp = a.missedCount - b.missedCount;
      else if (mistakeSortKey === 'skill') cmp = a.skill.localeCompare(b.skill);
      else if (mistakeSortKey === 'lesson') cmp = a.lessonCode.localeCompare(b.lessonCode);
      else cmp = a.lastMissedMs - b.lastMissedMs;
      return mistakeSortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    activeTab,
    practiceSubView,
    row.dedupedAttempts,
    quizzesById,
    mistakeSkillFilter,
    mistakeSortKey,
    mistakeSortDir,
  ]);

  // Filtered Practice Attempts
  const filteredAttempts = useMemo(() => {
    if (activeTab !== 'practice') return row.dedupedAttempts;
    const cutoff =
      practiceDateRange === '7d'
        ? nowMs - 7 * 86400000
        : practiceDateRange === '30d'
          ? nowMs - 30 * 86400000
          : practiceDateRange === '90d'
            ? nowMs - 90 * 86400000
            : 0;

    return row.dedupedAttempts.filter((att) => {
      if (cutoff && att.submittedAtMs < cutoff) return false;
      if (practiceLessonFilter !== 'ALL' && att.lessonCode !== practiceLessonFilter) return false;
      if (practiceUnitFilter !== 'ALL' && String(att.unitNumber ?? '') !== practiceUnitFilter) {
        return false;
      }
      if (practiceSkillFilter !== 'ALL') {
        const hasSkill =
          (att.primary.skill || '').toLowerCase() === practiceSkillFilter.toLowerCase() ||
          (att.primary.answers || []).some(
            (ans) => (ans.skill || '').toLowerCase() === practiceSkillFilter.toLowerCase()
          );
        if (!hasSkill) return false;
      }
      if (practiceTypeFilter !== 'all' && att.attemptType !== practiceTypeFilter) return false;
      if (practiceScoreFilter !== 'all') {
        const pct = att.autoGradedPct;
        if (pct === null) return false;
        if (practiceScoreFilter === 'below60' && pct >= 60) return false;
        if (practiceScoreFilter === '60to79' && (pct < 60 || pct >= 80)) return false;
        if (practiceScoreFilter === '80plus' && pct < 80) return false;
      }
      return true;
    });
  }, [
    activeTab,
    row.dedupedAttempts,
    nowMs,
    practiceDateRange,
    practiceLessonFilter,
    practiceUnitFilter,
    practiceSkillFilter,
    practiceTypeFilter,
    practiceScoreFilter,
  ]);

  // Resolve Firestore audio asset URLs ONLY when Writing & Speaking tab is open
  const wsAssetUrls = useMemo(() => {
    if (activeTab !== 'writing_speaking') return [];
    const urls: string[] = [];
    row.writingSpeaking.items.forEach((item) => {
      if (item.linkUrl && isFirestoreAssetUrl(item.linkUrl)) urls.push(item.linkUrl);
      item.reviewAnswers.forEach((ans) => {
        const raw = (ans.userAnswer || '').trim();
        if (isFirestoreAssetUrl(raw)) urls.push(raw);
      });
    });
    return urls;
  }, [activeTab, row.writingSpeaking.items]);
  const resolvedWsAssets = useResolvedAssetUrlMap(wsAssetUrls);

  // Needs Attention action list for Overview
  const overviewActionItems = useMemo(() => {
    const items: Array<{
      id: string;
      text: string;
      tone: 'red' | 'amber';
      cta: string;
      onClick: () => void;
    }> = [];

    if (row.pendingMarkingCount > 0) {
      items.push({
        id: 'pending_mark',
        text: `${row.pendingMarkingCount} ${
          row.pendingMarkingCount === 1 ? 'item' : 'items'
        } waiting for your marking`,
        tone: 'amber',
        cta: 'Review items',
        onClick: () => onChangeTab('writing_speaking'),
      });
    }

    const lowSkills = skillAccuracy.filter(
      (s) => s.hasEnoughData && s.pct !== null && s.pct < 65
    );
    if (lowSkills.length > 0) {
      const lowest = [...lowSkills].sort((a, b) => (a.pct ?? 100) - (b.pct ?? 100))[0];
      items.push({
        id: 'low_skill',
        text: `${lowest.skill} accuracy is ${lowest.pct}% across ${lowest.questionCount} questions`,
        tone: 'amber',
        cta: 'View mistakes',
        onClick: () => {
          setPracticeSubView('mistakes');
          setMistakeSkillFilter(lowest.skill);
          onChangeTab('practice');
        },
      });
    }

    if (row.status.isInactive7d && row.status.lastActivityMs > 0) {
      items.push({
        id: 'inactive',
        text: `Not active for ${row.status.inactiveDays ?? 7} days`,
        tone: 'red',
        cta: 'Send message',
        onClick: onOpenMessageModal,
      });
    }

    if (row.hasMissed2Flag) {
      items.push({
        id: 'missed_classes',
        text: `${row.missedCount} missed classes recorded`,
        tone: 'amber',
        cta: 'View attendance',
        onClick: () => onChangeTab('attendance'),
      });
    }

    return items;
  }, [
    row.pendingMarkingCount,
    row.status.isInactive7d,
    row.status.lastActivityMs,
    row.status.inactiveDays,
    row.hasMissed2Flag,
    row.missedCount,
    skillAccuracy,
    onChangeTab,
    onOpenMessageModal,
  ]);

  // Filtered Activity Log grouped by day
  const groupedActivityDays = useMemo(() => {
    if (activeTab !== 'activity_log') return { days: [], totalCount: 0 };
    const cutoff =
      logDateRange === '7d'
        ? nowMs - 7 * 86400000
        : logDateRange === '30d'
          ? nowMs - 30 * 86400000
          : logDateRange === '90d'
            ? nowMs - 90 * 86400000
            : 0;

    const filtered = unifiedEvents.filter((ev) => {
      if (cutoff && ev.timestampMs < cutoff) return false;
      if (logCategoryFilter !== 'ALL' && ev.category !== logCategoryFilter) return false;
      return true;
    });

    const sliced = filtered.slice(0, logVisibleCount);
    const map = new Map<string, { heading: string; events: typeof sliced }>();
    for (const ev of sliced) {
      const isoDay = getIsoDayInTz(ev.timestampMs, teacherTimeZone) || 'unknown';
      const existing = map.get(isoDay);
      if (existing) {
        existing.events.push(ev);
      } else {
        map.set(isoDay, {
          heading: formatDayHeadingInTz(ev.timestampMs, nowMs, teacherTimeZone),
          events: [ev],
        });
      }
    }
    return { days: Array.from(map.values()), totalCount: filtered.length };
  }, [activeTab, unifiedEvents, logCategoryFilter, logDateRange, logVisibleCount, nowMs, teacherTimeZone]);

  // Inline note handlers
  const handleAddInlineNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    setSavingNoteInline(true);
    try {
      const next: TeacherNoteEntry[] = [
        {
          id: `note_${Date.now()}`,
          authorUid: viewerUid,
          authorName: viewerName,
          createdAt: new Date().toISOString(),
          text: newNoteText.trim(),
        },
        ...localNotes,
      ];
      await onSaveNotesList(stu.uid, serializePrivateNotes(next));
      setLocalNotes(next);
      setNewNoteText('');
      onNotify('Private note saved.');
    } finally {
      setSavingNoteInline(false);
    }
  };

  const handleSaveEditNote = async (noteId: string) => {
    if (!editingNoteText.trim()) return;
    setSavingNoteInline(true);
    try {
      const next = localNotes.map((n) =>
        n.id === noteId
          ? { ...n, text: editingNoteText.trim(), updatedAt: new Date().toISOString() }
          : n
      );
      await onSaveNotesList(stu.uid, serializePrivateNotes(next));
      setLocalNotes(next);
      setEditingNoteId(null);
      setEditingNoteText('');
      onNotify('Private note updated.');
    } finally {
      setSavingNoteInline(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    setSavingNoteInline(true);
    try {
      const next = localNotes.filter((n) => n.id !== noteId);
      await onSaveNotesList(stu.uid, serializePrivateNotes(next));
      setLocalNotes(next);
      onNotify('Private note deleted.');
    } finally {
      setSavingNoteInline(false);
    }
  };

  const handleInlineMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineMessageText.trim()) return;
    setSendingInlineMsg(true);
    try {
      await onSendDirectMessage(inlineMessageText.trim());
      setInlineMessageText('');
    } finally {
      setSendingInlineMsg(false);
    }
  };

  const handleSavePracticeLevels = async () => {
    const finalLevels =
      draftLevels.length > 0
        ? draftLevels
        : enrolledClassLevelIds.size > 0
          ? Array.from(enrolledClassLevelIds.keys())
          : [row.levelInfo.canonicalId];
    setSavingLevels(true);
    setLevelsFeedback(null);
    try {
      const saved = await updateStudentPracticeLevels({
        student: stu,
        nextActiveLevelIds: finalLevels,
        previousActiveLevelIds: stu.activeLevelIds || [],
        actor: {
          uid: viewerUid,
          email: viewerProfile?.email || 'staff@heinfinity.org',
          role: viewerProfile?.role || (isOwnerOrAdmin ? 'owner' : 'teacher'),
        },
      });
      setDraftLevels(saved.map((l) => getLevelDisplayInfo(l).canonicalId));
      setLevelsFeedback('Practice level changes saved.');
      onNotify(`Updated practice levels for ${stu.displayName}.`);
    } catch (err) {
      setLevelsFeedback(
        err instanceof Error ? err.message : 'Could not save practice levels. Please try again.'
      );
    } finally {
      setSavingLevels(false);
    }
  };

  const handleJumpToLesson = (lesson: StudentLessonRow) => {
    setLessonStatusFilter('ALL');
    setLessonUnitFilter('ALL');
    setCollapsedUnits((prev) => ({ ...prev, [lesson.unitNumber]: false }));
    onChangeTab('lessons');
    setActiveLessonDrawer(lesson);
  };

  // Attendance 8-week calendar strip
  const attendanceEightWeeks = useMemo(() => {
    if (activeTab !== 'attendance') return [];
    const byDay = new Map<string, string>();
    row.stuAttendance.forEach((a) => {
      if (a.sessionDate) byDay.set(a.sessionDate, a.status);
    });
    return Array.from({ length: 56 }, (_, idx) => {
      const ms = nowMs - (55 - idx) * 86400000;
      const iso = getIsoDayInTz(ms, teacherTimeZone);
      const status = byDay.get(iso) || null;
      return { iso, status, label: formatDateOnlyInTz(ms, teacherTimeZone) };
    });
  }, [activeTab, row.stuAttendance, nowMs, teacherTimeZone]);

  // Distinct lessons & units for Practice filter dropdowns
  const practiceFilterOptions = useMemo(() => {
    const lessonsSet = new Set<string>();
    const unitsSet = new Set<number>();
    row.dedupedAttempts.forEach((a) => {
      if (a.lessonCode) lessonsSet.add(a.lessonCode);
      if (typeof a.unitNumber === 'number') unitsSet.add(a.unitNumber);
    });
    return {
      lessons: Array.from(lessonsSet).sort(),
      units: Array.from(unitsSet).sort((a, b) => a - b),
    };
  }, [row.dedupedAttempts]);

  // Render helper for Writing & Speaking row
  const renderWritingSpeakingRow = (item: CleanWritingSpeakingItem) => {
    const isExpanded = Boolean(expandedWsIds[item.id]);
    const isSpeaking = item.rubricType === 'speaking';
    const isPending = item.status === 'pending';

    const audioSrcs: string[] = [];
    if (item.linkUrl) {
      if (item.linkUrl.startsWith('data:audio/')) {
        audioSrcs.push(item.linkUrl);
      } else if (isFirestoreAssetUrl(item.linkUrl) && resolvedWsAssets[item.linkUrl]) {
        audioSrcs.push(resolvedWsAssets[item.linkUrl]);
      }
    }
    item.reviewAnswers.forEach((ans) => {
      const raw = (ans.userAnswer || '').trim();
      if (raw.startsWith('data:audio/')) audioSrcs.push(raw);
      else if (isFirestoreAssetUrl(raw) && resolvedWsAssets[raw]) {
        audioSrcs.push(resolvedWsAssets[raw]);
      }
    });
    const isLoadingAudio =
      (item.linkUrl && isFirestoreAssetUrl(item.linkUrl) && !resolvedWsAssets[item.linkUrl]) ||
      item.reviewAnswers.some((ans) => {
        const raw = (ans.userAnswer || '').trim();
        return isFirestoreAssetUrl(raw) && !resolvedWsAssets[raw];
      });

    return (
      <div
        key={item.id}
        className="border-b last:border-b-0 border-[#E8DCDD] dark:border-[#2E272B]"
      >
        <div className="p-4 flex flex-wrap items-start justify-between gap-4 hover:bg-[#FCF8F7] dark:hover:bg-[#262024] transition-colors duration-150">
          <button
            type="button"
            onClick={() =>
              setExpandedWsIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
            }
            aria-expanded={isExpanded}
            className="flex-1 min-w-[240px] text-left flex items-start gap-2.5 cursor-pointer"
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-[#6E6468] mt-0.5 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#6E6468] mt-0.5 shrink-0" />
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#6E6468]">
                <span className="inline-flex items-center gap-1 font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {isSpeaking ? (
                    <Mic className="w-3.5 h-3.5 text-[#8A1F31]" aria-hidden="true" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-[#8A1F31]" aria-hidden="true" />
                  )}
                  {item.assessmentType}
                </span>
                {item.lessonCode && (
                  <>
                    <span>·</span>
                    <span>{item.lessonCode}</span>
                  </>
                )}
                <span>·</span>
                <span className="tabular-nums">
                  {formatDateTimeInTz(parseTimestampMs(item.submittedAt), teacherTimeZone)}
                </span>
                {!isSpeaking && item.wordCount > 0 && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums">{item.wordCount} words</span>
                  </>
                )}
                {isSpeaking && (
                  <>
                    <span>·</span>
                    <span>{audioSrcs.length > 0 ? 'Audio attached' : 'Speaking response'}</span>
                  </>
                )}
              </div>
              <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                {item.title}
              </div>
              <p className="text-[14px] text-[#6E6468] dark:text-[#A89CA0] line-clamp-1">
                {item.promptPreview}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-3 shrink-0">
            {item.displayStatus === 'to_mark' ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#9A6314]">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>To mark</span>
              </span>
            ) : item.displayStatus === 'draft' ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5C5356] dark:text-[#B9AFB3]">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Draft</span>
              </span>
            ) : (
              <div className="text-right">
                <div className="text-[14px] font-semibold text-[#1E6B43] tabular-nums">
                  {typeof item.score === 'number'
                    ? `Returned · ${item.score}/${item.maxScore}`
                    : 'Returned'}
                </div>
                <div className="text-[12px] text-[#6E6468] tabular-nums">
                  {item.gradedAt
                    ? formatDateOnlyInTz(parseTimestampMs(item.gradedAt), teacherTimeZone)
                    : ''}
                  {item.markerName ? ` · by ${item.markerName}` : ''}
                </div>
              </div>
            )}

            {onOpenMarkingQueue && (
              <button
                type="button"
                onClick={() => onOpenMarkingQueue(stu.uid, item.id)}
                className={`px-3 py-1.5 rounded-[8px] text-[14px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                  isPending
                    ? 'bg-[#8A1F31] hover:bg-[#74192A] text-white'
                    : 'bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7]'
                }`}
              >
                {isPending ? 'Open and mark' : 'View in queue'}
              </button>
            )}
          </div>
        </div>

        {isExpanded && (
          <div className="px-4 pb-4 pl-10 space-y-3 bg-[#FCF8F7]/60 dark:bg-[#191518]">
            {item.contentText && (
              <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-3.5 text-[14px] text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap leading-relaxed">
                {item.contentText}
              </div>
            )}

            {isLoadingAudio && (
              <p className="text-[12px] text-[#6E6468]">Loading audio recording…</p>
            )}

            {audioSrcs.map((src, idx) => (
              <audio key={idx} controls src={src} className="w-full max-w-lg" />
            ))}

            {item.linkUrl &&
              !item.linkUrl.startsWith('data:audio/') &&
              !isFirestoreAssetUrl(item.linkUrl) && (
                <a
                  href={item.linkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#8A1F31] hover:underline"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Open student attachment</span>
                </a>
              )}

            {!isPending && item.approvedFeedback && (
              <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-3.5 space-y-1">
                <div className="text-[12px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Teacher feedback
                  {item.markerName ? ` · ${item.markerName}` : ''}
                  {item.gradedAt
                    ? ` · ${formatDateTimeInTz(parseTimestampMs(item.gradedAt), teacherTimeZone)}`
                    : ''}
                </div>
                <p className="text-[14px] text-[#1F1A1C] dark:text-[#E7DDE0] whitespace-pre-wrap leading-relaxed">
                  {item.approvedFeedback}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const selectedWeekBucket = eightWeekSeries[selectedWeekIndex] || eightWeekSeries[eightWeekSeries.length - 1];
  const maxWeekMinutes = Math.max(15, ...eightWeekSeries.map((b) => b.minutes));

  return (
    <div className="space-y-6">
      {/* Sticky Student Report Header */}
      <div className="sticky top-0 z-20 -mx-1 px-1 pt-1 pb-2 bg-[#FCF8F7]/95 dark:bg-[#151214]/95 backdrop-blur-sm">
        <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_1px_2px_rgba(31,26,28,0.04)]">
          {/* Top navigation & actions */}
          <div className="p-4 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#6E6468] hover:text-[#1F1A1C] dark:hover:text-[#F4EDEF] transition-colors duration-150 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Back to students</span>
                </button>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-[8px] bg-[#F5EAEB] dark:bg-[#2E2125] border border-[#E8DCDD] dark:border-[#3D2C31] text-[#8A1F31] dark:text-[#F4B4BF] text-[16px] font-semibold flex items-center justify-center shrink-0">
                  {getInitials(stu.displayName)}
                </div>

                <div className="min-w-0 space-y-1">
                  <h1 className="text-[24px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] leading-tight truncate">
                    {stu.displayName}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] text-[#6E6468] dark:text-[#A89CA0]">
                    <span
                      title={`Internal level code: ${row.levelInfo.internalCode}`}
                      className="font-semibold text-[#1F1A1C] dark:text-[#E7DDE0]"
                    >
                      {row.levelInfo.displayName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{row.primaryClass?.name || 'No class assigned'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatStudentLocationAndLocalTime(stu, nowMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Joined{' '}
                      {stu.createdAt
                        ? formatDateOnlyInTz(parseTimestampMs(stu.createdAt), teacherTimeZone)
                        : '—'}
                    </span>
                  </div>
                  <div
                    className={`text-[14px] ${
                      row.status.isOnlineNow
                        ? 'text-[#1E6B43] font-semibold'
                        : row.status.isInactive7d && row.status.lastActivityMs > 0
                          ? 'text-[#B42318] font-semibold'
                          : 'text-[#6E6468] dark:text-[#A89CA0]'
                    }`}
                  >
                    {row.status.headerSentence}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenMessageModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white dark:bg-[#191518] border border-[#E8DCDD] dark:border-[#2E272B] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-4 h-4 text-[#6E6468]" aria-hidden="true" />
                <span>Send message</span>
              </button>
              <button
                type="button"
                onClick={onOpenAssignModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white dark:bg-[#191518] border border-[#E8DCDD] dark:border-[#2E272B] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <PlusCircle className="w-4 h-4 text-[#6E6468]" aria-hidden="true" />
                <span>Assign practice</span>
              </button>
              <button
                type="button"
                onClick={onOpenNoteModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white dark:bg-[#191518] border border-[#E8DCDD] dark:border-[#2E272B] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <StickyNote className="w-4 h-4 text-[#6E6468]" aria-hidden="true" />
                <span>Add note</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadStudentReportPdf({
                    row,
                    skillAccuracy,
                    teacherTimeZone,
                    nowMs,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white dark:bg-[#191518] border border-[#E8DCDD] dark:border-[#2E272B] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-[#6E6468]" aria-hidden="true" />
                <span>Download report (PDF)</span>
              </button>
              {onOpenMarkingQueue && (
                <button
                  type="button"
                  onClick={() => onOpenMarkingQueue(stu.uid)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap"
                >
                  <FileCheck className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Mark work
                    {row.pendingMarkingCount > 0 ? ` (${row.pendingMarkingCount})` : ''}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 5 Key Figures Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border-t border-[#E8DCDD] dark:border-[#2E272B] divide-y sm:divide-y-0 sm:divide-x divide-[#E8DCDD] dark:divide-[#2E272B]">
            <div className="px-4 py-3">
              <div className="text-[12px] text-[#6E6468]">Lessons completed</div>
              <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
                {row.lessonProgress.completedCount} of {row.lessonProgress.totalCount}
              </div>
            </div>

            <div className="px-4 py-3 relative">
              <div className="flex items-center gap-1 text-[12px] text-[#6E6468]">
                <span>Average score</span>
                <button
                  type="button"
                  aria-label="How is average score calculated?"
                  title={AVERAGE_SCORE_DEFINITION}
                  onClick={() => setShowAvgHelp((v) => !v)}
                  className="text-[#9A8F93] hover:text-[#1F1A1C] cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              </div>
              <div
                className={`text-[16px] font-semibold tabular-nums mt-0.5 ${
                  row.averageScorePct === null
                    ? 'text-[#6E6468]'
                    : row.averageScorePct >= 75
                      ? 'text-[#1E6B43]'
                      : row.averageScorePct >= 60
                        ? 'text-[#9A6314]'
                        : 'text-[#B42318]'
                }`}
              >
                {row.averageScorePct !== null ? `${row.averageScorePct}%` : 'No data'}
              </div>
              {showAvgHelp && (
                <div
                  role="tooltip"
                  className="absolute left-4 top-full mt-1 w-72 rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] shadow-[0_4px_12px_rgba(31,26,28,0.08)] p-3 z-30 text-[12px] text-[#6E6468]"
                >
                  {AVERAGE_SCORE_DEFINITION}
                </div>
              )}
            </div>

            <div className="px-4 py-3">
              <div className="text-[12px] text-[#6E6468]">Practice time this week</div>
              <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
                {row.weekMinutes} min
              </div>
            </div>

            <div className="px-4 py-3">
              <div className="text-[12px] text-[#6E6468]">Attendance rate</div>
              <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
                {row.attendancePct !== null ? `${row.attendancePct}%` : 'No data'}
              </div>
            </div>

            <div className="px-4 py-3">
              <div className="text-[12px] text-[#6E6468]">To mark</div>
              <div
                className={`text-[16px] font-semibold tabular-nums mt-0.5 ${
                  row.pendingMarkingCount > 0
                    ? 'text-[#9A6314]'
                    : 'text-[#1F1A1C] dark:text-[#F4EDEF]'
                }`}
              >
                {row.pendingMarkingCount}
              </div>
            </div>
          </div>

          {/* Horizontal Tab Bar */}
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="Student report sections"
            className="flex items-center gap-1 px-3 border-t border-[#E8DCDD] dark:border-[#2E272B] overflow-x-auto"
          >
            {STUDENT_REPORT_TABS.map((tab, idx) => {
              const active = activeTab === tab.id;
              let countBadge: string | null = null;
              if (tab.id === 'lessons') {
                countBadge = `${row.lessonProgress.completedCount}/${row.lessonProgress.totalCount}`;
              } else if (tab.id === 'practice' && row.dedupedAttempts.length > 0) {
                countBadge = String(row.dedupedAttempts.length);
              } else if (tab.id === 'writing_speaking' && row.pendingMarkingCount > 0) {
                countBadge = String(row.pendingMarkingCount);
              } else if (tab.id === 'notes_messages' && localNotes.length + row.stuMessages.length > 0) {
                countBadge = String(localNotes.length + row.stuMessages.length);
              }

              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => onChangeTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`relative px-3 py-2.5 text-[14px] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8A1F31] ${
                    active
                      ? 'font-semibold text-[#8A1F31]'
                      : 'font-normal text-[#6E6468] hover:text-[#1F1A1C] dark:hover:text-[#F4EDEF]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {countBadge && (
                    <span
                      className={`ml-1.5 text-[12px] tabular-nums ${
                        tab.id === 'writing_speaking' && row.pendingMarkingCount > 0
                          ? 'text-[#9A6314] font-semibold'
                          : 'text-[#6E6468]'
                      }`}
                    >
                      {countBadge}
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-3 right-3 h-0.5 bg-[#8A1F31]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: OVERVIEW                                          */}
      {/* ======================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Needs attention card */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
            <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Needs attention
            </h2>
            {overviewActionItems.length === 0 ? (
              <p className="text-[14px] text-[#6E6468]">Nothing needs attention.</p>
            ) : (
              <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327]">
                {overviewActionItems.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2 text-[14px]">
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 ${
                          item.tone === 'red' ? 'text-[#B42318]' : 'text-[#9A6314]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-[#1F1A1C] dark:text-[#F4EDEF]">{item.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={item.onClick}
                      className="px-3 py-1 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] hover:border-[#8A1F31] text-[12px] font-semibold text-[#8A1F31] transition-colors duration-150 cursor-pointer"
                    >
                      {item.cta}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Skill Accuracy + 8-Week Practice Time */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Skill accuracy */}
            <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Skill accuracy
                </h2>
                <span className="text-[12px] text-[#6E6468]">Minimum 5 questions</span>
              </div>

              <div className="space-y-3">
                {skillAccuracy.map((sm) => {
                  const barColor =
                    !sm.hasEnoughData || sm.pct === null
                      ? 'bg-[#E8DCDD]'
                      : sm.pct >= 75
                        ? 'bg-[#2E8B57]'
                        : sm.pct >= 60
                          ? 'bg-[#C4821A]'
                          : 'bg-[#C4342D]';

                  return (
                    <div key={sm.skill} className="space-y-1">
                      <div className="flex items-center justify-between text-[14px]">
                        <span className="text-[#1F1A1C] dark:text-[#F4EDEF]">{sm.skill}</span>
                        {sm.hasEnoughData && sm.pct !== null ? (
                          <span className="tabular-nums text-[#1F1A1C] dark:text-[#F4EDEF]">
                            <strong className="font-semibold">{sm.pct}%</strong>
                            <span className="text-[12px] text-[#6E6468] ml-1.5">
                              {sm.questionCount} questions
                            </span>
                          </span>
                        ) : (
                          <span className="text-[12px] text-[#6E6468] tabular-nums">
                            Not enough data
                            {sm.questionCount > 0 ? ` (${sm.questionCount} Qs)` : ''}
                          </span>
                        )}
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#F2E9EA] dark:bg-[#2A2327] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-150 ${barColor}`}
                          style={{
                            width: sm.hasEnoughData && sm.pct !== null ? `${sm.pct}%` : '0%',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Practice time (8 weeks) */}
            <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    Practice time
                  </h2>
                  <p className="text-[12px] text-[#6E6468] mt-0.5">
                    Last 8 weeks · click a bar to inspect
                  </p>
                </div>
                {selectedWeekBucket && (
                  <div className="text-right tabular-nums">
                    <div className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {selectedWeekBucket.minutes} min
                    </div>
                    <div className="text-[12px] text-[#6E6468]">
                      {selectedWeekBucket.rangeLabel} · {selectedWeekBucket.setsCount}{' '}
                      {selectedWeekBucket.setsCount === 1 ? 'set' : 'sets'}
                      {selectedWeekBucket.latestPracticeLabel
                        ? ` · Last: ${selectedWeekBucket.latestPracticeLabel}`
                        : ''}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-8 gap-2 items-end h-44 pt-4">
                {eightWeekSeries.map((bucket) => {
                  const active = bucket.index === selectedWeekIndex;
                  const heightPct =
                    bucket.minutes > 0
                      ? Math.max(8, Math.round((bucket.minutes / maxWeekMinutes) * 100))
                      : 4;
                  return (
                    <button
                      key={bucket.index}
                      type="button"
                      onClick={() => {
                        if (selectedWeekIndex === bucket.index && weekInspectorOpen) {
                          setWeekInspectorOpen(false);
                        } else {
                          setSelectedWeekIndex(bucket.index);
                          setWeekInspectorOpen(true);
                        }
                      }}
                      title={`${bucket.rangeLabel}: ${bucket.minutes} min — click to inspect`}
                      className="flex flex-col items-center justify-end h-full gap-1.5 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] rounded-[6px]"
                    >
                      <span className="text-[12px] tabular-nums text-[#6E6468]">
                        {bucket.minutes}m
                      </span>
                      <div className="w-full bg-[#F5EEEF] dark:bg-[#2A2327] rounded-[4px] h-28 flex items-end overflow-hidden">
                        <div
                          className={`w-full rounded-t-[4px] transition-colors duration-150 ${
                            bucket.minutes === 0
                              ? 'bg-[#E8DCDD] dark:bg-[#3A3136]'
                              : active
                                ? 'bg-[#8A1F31]'
                                : 'bg-[#C9949D] group-hover:bg-[#8A1F31]'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span
                        className={`text-[12px] truncate max-w-full ${
                          active ? 'font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]' : 'text-[#6E6468]'
                        }`}
                      >
                        {bucket.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {weekInspectorOpen && selectedWeekBucket && (
                <div className="mt-1 pt-3 border-t border-[#F0E6E7] dark:border-[#2A2327] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {selectedWeekBucket.rangeLabel} · {selectedWeekBucket.minutes} min ({selectedWeekBucket.setsCount}{' '}
                      {selectedWeekBucket.setsCount === 1 ? 'set' : 'sets'})
                    </div>
                    <button
                      type="button"
                      onClick={() => setWeekInspectorOpen(false)}
                      className="text-[12px] font-medium text-[#6E6468] hover:text-[#1F1A1C] dark:hover:text-[#F4EDEF] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  {selectedWeekBucket.attempts.length === 0 ? (
                    <p className="text-[13px] text-[#6E6468]">
                      No practice sets recorded during this week.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327] max-h-48 overflow-y-auto pr-1">
                      {selectedWeekBucket.attempts.map((item) => {
                        const mins = Math.round((item.primary.timeTakenSeconds || 0) / 60);
                        const durationLabel =
                          mins > 0
                            ? `${mins} min`
                            : (item.primary.timeTakenSeconds || 0) > 0
                              ? '<1 min'
                              : '0 min';
                        const scorePct =
                          item.autoGradedPct !== null
                            ? Math.min(100, Math.max(0, Math.round(item.autoGradedPct)))
                            : null;
                        return (
                          <button
                            key={item.primary.id}
                            type="button"
                            onClick={() => {
                              setPracticeSubView('attempts');
                              setPracticeDateRange('all');
                              setPracticeLessonFilter('ALL');
                              setPracticeUnitFilter('ALL');
                              setPracticeSkillFilter('ALL');
                              setPracticeScoreFilter('all');
                              setPracticeTypeFilter('all');
                              setActiveAttemptId(item.primary.id);
                              onChangeTab('practice');
                            }}
                            className="w-full py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:text-[#8A1F31] transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                                {item.primary.quizTitle || item.lessonCode || 'Practice set'}
                              </div>
                              <div className="text-[11px] text-[#6E6468]">
                                {formatDateTimeInTz(item.submittedAtMs, teacherTimeZone)}
                                {item.lessonCode ? ` · ${item.lessonCode}` : ''}
                              </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <div className="text-[12px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                {durationLabel}
                              </div>
                              {scorePct !== null && (
                                <div className="text-[11px] text-[#6E6468]">{scorePct}%</div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Weakest & Strongest Lessons */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Weakest lessons
              </h2>
              {weakestLessons.length === 0 ? (
                <p className="text-[14px] text-[#6E6468]">
                  No scored lesson practice attempts yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327]">
                  {weakestLessons.map((ls) => (
                    <button
                      key={ls.id}
                      type="button"
                      onClick={() => handleJumpToLesson(ls)}
                      className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:text-[#8A1F31] transition-colors duration-150 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                          {ls.shortCode} · {ls.title}
                        </div>
                        <div className="text-[12px] text-[#6E6468]">
                          Unit {ls.unitNumber} · {ls.attemptsCount}{' '}
                          {ls.attemptsCount === 1 ? 'attempt' : 'attempts'}
                        </div>
                      </div>
                      <span
                        className={`text-[14px] font-semibold tabular-nums shrink-0 ${
                          (ls.bestScorePct ?? 0) < 60
                            ? 'text-[#B42318]'
                            : (ls.bestScorePct ?? 0) < 75
                              ? 'text-[#9A6314]'
                              : 'text-[#1E6B43]'
                        }`}
                      >
                        {ls.bestScorePct}%
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Strongest lessons
              </h2>
              {strongestLessons.length === 0 ? (
                <p className="text-[14px] text-[#6E6468]">
                  No scored lesson practice attempts yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327]">
                  {strongestLessons.map((ls) => (
                    <button
                      key={ls.id}
                      type="button"
                      onClick={() => handleJumpToLesson(ls)}
                      className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:text-[#8A1F31] transition-colors duration-150 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                          {ls.shortCode} · {ls.title}
                        </div>
                        <div className="text-[12px] text-[#6E6468]">
                          Unit {ls.unitNumber} · {ls.attemptsCount}{' '}
                          {ls.attemptsCount === 1 ? 'attempt' : 'attempts'}
                        </div>
                      </div>
                      <span className="text-[14px] font-semibold text-[#1E6B43] tabular-nums shrink-0">
                        {ls.bestScorePct}%
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Recent activity (last 8 events, one line each) */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Recent activity
              </h2>
              <button
                type="button"
                onClick={() => onChangeTab('activity_log')}
                className="text-[14px] font-semibold text-[#8A1F31] hover:underline cursor-pointer"
              >
                View all
              </button>
            </div>

            {eventsLoading && unifiedEvents.length === 0 ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-7 rounded-[6px] bg-[#F5EEEF] dark:bg-[#2A2327] animate-pulse"
                  />
                ))}
              </div>
            ) : unifiedEvents.length === 0 ? (
              <p className="text-[14px] text-[#6E6468]">No activity recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327]">
                {unifiedEvents.slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-[14px]"
                  >
                    <div className="min-w-0 truncate text-[#1F1A1C] dark:text-[#F4EDEF]">
                      <span>{ev.summary}</span>
                      {ev.detailMeta && (
                        <span className="text-[12px] text-[#6E6468] ml-2">· {ev.detailMeta}</span>
                      )}
                    </div>
                    <span
                      title={`Student local time: ${formatDateTimeInTz(ev.timestampMs, studentTz)}`}
                      className="text-[12px] text-[#6E6468] tabular-nums whitespace-nowrap shrink-0"
                    >
                      {formatDateTimeInTz(ev.timestampMs, teacherTimeZone)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: LESSONS                                           */}
      {/* ======================================================== */}
      {activeTab === 'lessons' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={lessonStatusFilter}
                onChange={(e) =>
                  setLessonStatusFilter(
                    e.target.value as 'ALL' | 'Completed' | 'In progress' | 'Not started'
                  )
                }
                aria-label="Filter lessons by status"
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px]"
              >
                <option value="ALL">All statuses</option>
                <option value="Completed">Completed</option>
                <option value="In progress">In progress</option>
                <option value="Not started">Not started</option>
              </select>

              <select
                value={lessonUnitFilter}
                onChange={(e) => setLessonUnitFilter(e.target.value)}
                aria-label="Filter lessons by unit"
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px]"
              >
                <option value="ALL">All units</option>
                {row.lessonProgress.units.map((u) => (
                  <option key={u.unitNumber} value={String(u.unitNumber)}>
                    Unit {u.unitNumber}: {u.unitName}
                  </option>
                ))}
              </select>
            </div>

            <div className="text-[14px] text-[#6E6468] tabular-nums">
              {row.lessonProgress.completedCount} of {row.lessonProgress.totalCount} lessons
              completed · {row.levelInfo.displayName}
            </div>
          </div>

          {/* Grouped per-lesson table */}
          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
            {row.lessonProgress.units.length === 0 ? (
              <div className="p-8 text-center text-[14px] text-[#6E6468]">
                No curriculum lessons are available for {row.levelInfo.displayName} yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] text-[12px] font-semibold text-[#6E6468]">
                      <th className="py-3 pl-4 pr-3 font-semibold">Lesson</th>
                      <th className="py-3 px-3 font-semibold">Unit</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 px-3 font-semibold text-right">Best score</th>
                      <th className="py-3 px-3 font-semibold text-right">Latest score</th>
                      <th className="py-3 px-3 font-semibold text-right">Attempts</th>
                      <th className="py-3 px-3 font-semibold text-right">Total time</th>
                      <th className="py-3 px-3 font-semibold">Last attempt</th>
                      <th className="py-3 pl-3 pr-4 font-semibold">Writing or speaking</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.lessonProgress.units
                      .filter(
                        (u) =>
                          lessonUnitFilter === 'ALL' || String(u.unitNumber) === lessonUnitFilter
                      )
                      .map((unit) => {
                        const visibleLessons = unit.lessons.filter(
                          (ls) =>
                            lessonStatusFilter === 'ALL' || ls.status === lessonStatusFilter
                        );
                        if (visibleLessons.length === 0) return null;
                        const isCollapsed = Boolean(collapsedUnits[unit.unitNumber]);

                        return (
                          <React.Fragment key={unit.unitNumber}>
                            {/* Collapsible Unit Row */}
                            <tr className="bg-[#FCF8F7] dark:bg-[#191518] border-b border-[#E8DCDD] dark:border-[#2E272B]">
                              <td colSpan={9} className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedUnits((prev) => ({
                                      ...prev,
                                      [unit.unitNumber]: !prev[unit.unitNumber],
                                    }))
                                  }
                                  className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                                >
                                  <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                    {isCollapsed ? (
                                      <ChevronRight className="w-4 h-4 text-[#6E6468]" />
                                    ) : (
                                      <ChevronDown className="w-4 h-4 text-[#6E6468]" />
                                    )}
                                    <span>
                                      Unit {unit.unitNumber}: {unit.unitName}
                                    </span>
                                  </span>
                                  <span className="text-[12px] text-[#6E6468] tabular-nums">
                                    {unit.completedCount} of {unit.totalCount} completed · Unit
                                    average:{' '}
                                    <strong className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                      {unit.averageScorePct !== null
                                        ? `${unit.averageScorePct}%`
                                        : 'No data'}
                                    </strong>
                                  </span>
                                </button>
                              </td>
                            </tr>

                            {!isCollapsed &&
                              visibleLessons.map((ls) => (
                                <tr
                                  key={ls.id}
                                  tabIndex={0}
                                  role="button"
                                  onClick={() => setActiveLessonDrawer(ls)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      setActiveLessonDrawer(ls);
                                    }
                                  }}
                                  className="border-b border-[#E8DCDD] dark:border-[#2E272B] hover:bg-[#FCF8F7] dark:hover:bg-[#262024] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8A1F31] cursor-pointer text-[14px]"
                                >
                                  <td className="py-2.5 pl-4 pr-3">
                                    <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                      {ls.shortCode} · {ls.title}
                                    </div>
                                    <div className="text-[12px] text-[#6E6468]">{ls.lessonCode}</div>
                                  </td>
                                  <td className="py-2.5 px-3 text-[#6E6468] whitespace-nowrap tabular-nums">
                                    Unit {ls.unitNumber}
                                  </td>
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    {ls.status === 'Completed' ? (
                                      <span className="inline-flex items-center gap-1 text-[#1E6B43] font-semibold">
                                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Completed</span>
                                      </span>
                                    ) : ls.status === 'In progress' ? (
                                      <span className="inline-flex items-center gap-1 text-[#9A6314] font-semibold">
                                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>In progress</span>
                                      </span>
                                    ) : (
                                      <span className="text-[#6E6468]">Not started</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                                    {ls.bestScorePct !== null ? (
                                      <span
                                        className={
                                          ls.bestScorePct >= 75
                                            ? 'text-[#1E6B43]'
                                            : ls.bestScorePct >= 60
                                              ? 'text-[#9A6314]'
                                              : 'text-[#B42318]'
                                        }
                                      >
                                        {ls.bestScorePct}%
                                      </span>
                                    ) : (
                                      <span className="text-[#6E6468] font-normal">—</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums text-[#6E6468]">
                                    {ls.latestScorePct !== null ? `${ls.latestScorePct}%` : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums text-[#1F1A1C] dark:text-[#E7DDE0]">
                                    {ls.attemptsCount}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums text-[#6E6468]">
                                    {formatDurationCompact(ls.totalTimeSec)}
                                  </td>
                                  <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-[#6E6468]">
                                    {ls.lastAttemptMs
                                      ? formatDateOnlyInTz(ls.lastAttemptMs, teacherTimeZone)
                                      : '—'}
                                  </td>
                                  <td className="py-2.5 pl-3 pr-4 whitespace-nowrap text-[12px]">
                                    {ls.writingSpeakingStatus === 'To mark' ? (
                                      <span className="text-[#9A6314] font-semibold">
                                        To mark
                                      </span>
                                    ) : ls.writingSpeakingStatus === 'Draft' ? (
                                      <span className="text-[#5C5356] font-semibold">Draft</span>
                                    ) : ls.writingSpeakingStatus === 'Returned' ? (
                                      <span className="text-[#1E6B43] font-semibold">Returned</span>
                                    ) : ls.writingSpeakingStatus === 'To submit' ? (
                                      <span className="text-[#6E6468]">To submit</span>
                                    ) : (
                                      <span className="text-[#9A8F93]">Not required</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                          </React.Fragment>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: PRACTICE                                          */}
      {/* ======================================================== */}
      {activeTab === 'practice' && (
        <div className="space-y-4">
          {/* Sub-view Toggle & Filters */}
          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Practice view"
                className="inline-flex rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] p-0.5 bg-[#FCF8F7] dark:bg-[#151214]"
              >
                <button
                  type="button"
                  onClick={() => setPracticeSubView('attempts')}
                  className={`px-3 py-1.5 rounded-[6px] text-[14px] font-semibold cursor-pointer ${
                    practiceSubView === 'attempts'
                      ? 'bg-white dark:bg-[#262024] text-[#8A1F31]'
                      : 'text-[#6E6468]'
                  }`}
                >
                  Practice attempts ({row.dedupedAttempts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPracticeSubView('mistakes')}
                  className={`px-3 py-1.5 rounded-[6px] text-[14px] font-semibold cursor-pointer ${
                    practiceSubView === 'mistakes'
                      ? 'bg-white dark:bg-[#262024] text-[#8A1F31]'
                      : 'text-[#6E6468]'
                  }`}
                >
                  Most missed questions
                </button>
              </div>

              {practiceSubView === 'attempts' && (
                <span className="text-[12px] text-[#6E6468] tabular-nums">
                  Showing {filteredAttempts.length} of {row.dedupedAttempts.length} attempts
                </span>
              )}
            </div>

            {practiceSubView === 'attempts' ? (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F2E9EA] dark:border-[#2A2327]">
                <select
                  value={practiceDateRange}
                  onChange={(e) =>
                    setPracticeDateRange(e.target.value as 'all' | '7d' | '30d' | '90d')
                  }
                  aria-label="Filter attempts by date range"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="all">All dates</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                </select>

                <select
                  value={practiceUnitFilter}
                  onChange={(e) => setPracticeUnitFilter(e.target.value)}
                  aria-label="Filter attempts by unit"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="ALL">All units</option>
                  {practiceFilterOptions.units.map((u) => (
                    <option key={u} value={String(u)}>
                      Unit {u}
                    </option>
                  ))}
                </select>

                <select
                  value={practiceLessonFilter}
                  onChange={(e) => setPracticeLessonFilter(e.target.value)}
                  aria-label="Filter attempts by lesson"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="ALL">All lessons</option>
                  {practiceFilterOptions.lessons.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>

                <select
                  value={practiceSkillFilter}
                  onChange={(e) => setPracticeSkillFilter(e.target.value)}
                  aria-label="Filter attempts by skill"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="ALL">All skills</option>
                  {TARGET_SKILLS.map((sk) => (
                    <option key={sk} value={sk}>
                      {sk}
                    </option>
                  ))}
                </select>

                <select
                  value={practiceScoreFilter}
                  onChange={(e) =>
                    setPracticeScoreFilter(
                      e.target.value as 'all' | 'below60' | '60to79' | '80plus'
                    )
                  }
                  aria-label="Filter attempts by score range"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="all">All scores</option>
                  <option value="below60">Below 60%</option>
                  <option value="60to79">60% – 79%</option>
                  <option value="80plus">80% and above</option>
                </select>

                <select
                  value={practiceTypeFilter}
                  onChange={(e) =>
                    setPracticeTypeFilter(
                      e.target.value as 'all' | 'Lesson practice' | 'Review bank'
                    )
                  }
                  aria-label="Filter attempts by practice type"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="all">All types</option>
                  <option value="Lesson practice">Lesson practice</option>
                  <option value="Review bank">Review bank</option>
                </select>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F2E9EA] dark:border-[#2A2327]">
                <select
                  value={mistakeSkillFilter}
                  onChange={(e) => setMistakeSkillFilter(e.target.value)}
                  aria-label="Filter mistakes by skill"
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[12px]"
                >
                  <option value="ALL">All skills</option>
                  {TARGET_SKILLS.map((sk) => (
                    <option key={sk} value={sk}>
                      {sk}
                    </option>
                  ))}
                </select>
                <span className="text-[12px] text-[#6E6468] tabular-nums">
                  {recurringMistakes.length} missed{' '}
                  {recurringMistakes.length === 1 ? 'question' : 'questions'}
                </span>
              </div>
            )}
          </div>

          {/* Attempts Table */}
          {practiceSubView === 'attempts' ? (
            <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
              {filteredAttempts.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-[14px] text-[#6E6468]">
                    {row.dedupedAttempts.length === 0
                      ? 'This student has not submitted any practice attempts yet.'
                      : 'No practice attempts match the selected filters.'}
                  </p>
                  {row.dedupedAttempts.length === 0 && (
                    <button
                      type="button"
                      onClick={onOpenAssignModal}
                      className="px-3.5 py-2 rounded-[8px] bg-[#8A1F31] text-white text-[14px] font-semibold cursor-pointer"
                    >
                      Assign practice
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[14px]">
                    <thead>
                      <tr className="border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] text-[12px] font-semibold text-[#6E6468]">
                        <th className="py-3 pl-4 pr-3 font-semibold">Date and time</th>
                        <th className="py-3 px-3 font-semibold">Set name</th>
                        <th className="py-3 px-3 font-semibold">Type</th>
                        <th className="py-3 px-3 font-semibold text-right">Score</th>
                        <th className="py-3 px-3 font-semibold text-right">Time taken</th>
                        <th className="py-3 pl-3 pr-4 font-semibold">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8DCDD] dark:divide-[#2E272B]">
                      {filteredAttempts.map((att) => {
                        const pct = att.autoGradedPct;
                        return (
                          <tr
                            key={att.primary.id}
                            tabIndex={0}
                            role="button"
                            onClick={() => setActiveAttemptId(att.primary.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveAttemptId(att.primary.id);
                              }
                            }}
                            className="hover:bg-[#FCF8F7] dark:hover:bg-[#262024] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8A1F31] cursor-pointer"
                          >
                            <td
                              className="py-3 pl-4 pr-3 whitespace-nowrap tabular-nums text-[#6E6468]"
                              title={`Student local time: ${formatDateTimeInTz(
                                att.submittedAtMs,
                                studentTz
                              )}`}
                            >
                              {formatDateTimeInTz(att.submittedAtMs, teacherTimeZone)}
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                {att.primary.quizTitle || att.lessonCode || 'Practice set'}
                              </div>
                              <div className="text-[12px] text-[#6E6468] flex items-center gap-2">
                                {att.lessonCode && <span>{att.lessonCode}</span>}
                                {att.duplicateSaveCount > 1 && (
                                  <span className="text-[#9A6314]">
                                    · {att.duplicateSaveCount} saves
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap text-[#6E6468]">
                              {att.attemptType}
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                              {pct !== null ? (
                                <span>
                                  <strong className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                                    {pct}%
                                  </strong>
                                  <span className="text-[12px] text-[#6E6468] ml-1.5">
                                    ({att.autoGradedScore}/{att.autoGradedMax})
                                  </span>
                                </span>
                              ) : (
                                <span className="text-[#6E6468]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums text-[#6E6468]">
                              {formatDurationCompact(att.primary.timeTakenSeconds || 0)}
                            </td>
                            <td className="py-3 pl-3 pr-4 whitespace-nowrap">
                              {pct === null ? (
                                <span className="text-[12px] text-[#6E6468]">Submitted</span>
                              ) : pct >= 80 ? (
                                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#1E6B43]">
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>On track</span>
                                </span>
                              ) : pct >= 60 ? (
                                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#9A6314]">
                                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Needs review</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#B42318]">
                                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Needs support</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            /* Mistakes View */
            <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
              {recurringMistakes.length === 0 ? (
                <div className="p-8 text-center text-[14px] text-[#6E6468]">
                  No missed questions recorded for this filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[14px]">
                    <thead>
                      <tr className="border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] text-[12px] font-semibold text-[#6E6468]">
                        <th className="py-3 pl-4 pr-3 font-semibold">Question</th>
                        <th className="py-3 px-3 font-semibold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              if (mistakeSortKey === 'skill') {
                                setMistakeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                              } else {
                                setMistakeSortKey('skill');
                                setMistakeSortDir('asc');
                              }
                            }}
                            className="inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Skill</span>
                            {mistakeSortKey === 'skill' &&
                              (mistakeSortDir === 'asc' ? (
                                <ArrowUp className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ) : (
                                <ArrowDown className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ))}
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              if (mistakeSortKey === 'lesson') {
                                setMistakeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                              } else {
                                setMistakeSortKey('lesson');
                                setMistakeSortDir('asc');
                              }
                            }}
                            className="inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Lesson</span>
                            {mistakeSortKey === 'lesson' &&
                              (mistakeSortDir === 'asc' ? (
                                <ArrowUp className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ) : (
                                <ArrowDown className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ))}
                          </button>
                        </th>
                        <th className="py-3 px-3 font-semibold whitespace-nowrap">
                          Last answer / Correct
                        </th>
                        <th className="py-3 pl-3 pr-4 font-semibold text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              if (mistakeSortKey === 'missedCount') {
                                setMistakeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                              } else {
                                setMistakeSortKey('missedCount');
                                setMistakeSortDir('desc');
                              }
                            }}
                            className="inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Missed</span>
                            {mistakeSortKey === 'missedCount' &&
                              (mistakeSortDir === 'asc' ? (
                                <ArrowUp className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ) : (
                                <ArrowDown className="w-3.5 h-3.5 text-[#8A1F31]" />
                              ))}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8DCDD] dark:divide-[#2E272B]">
                      {recurringMistakes.map((m) => (
                        <tr key={m.key} className="align-top">
                          <td className="py-3 pl-4 pr-3 max-w-md">
                            <div className="text-[#1F1A1C] dark:text-[#F4EDEF] leading-relaxed">
                              {m.prompt}
                            </div>
                            {m.explanation && (
                              <div className="text-[12px] text-[#6E6468] mt-1">
                                {m.explanation}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-[#6E6468]">{m.skill}</td>
                          <td className="py-3 px-3 whitespace-nowrap text-[#6E6468]">
                            {m.lessonCode || m.quizTitle}
                          </td>
                          <td className="py-3 px-3 text-[12px] space-y-0.5 max-w-xs">
                            <div className="text-[#B42318] break-words">
                              Student: {m.lastStudentAnswer}
                            </div>
                            <div className="text-[#1E6B43] break-words">
                              Correct: {m.correctAnswer}
                            </div>
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap tabular-nums">
                            <span className="font-semibold text-[#B42318]">
                              {m.missedCount} {m.missedCount === 1 ? 'time' : 'times'}
                            </span>
                            <div className="text-[12px] text-[#6E6468]">
                              of {m.seenCount} seen
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: WRITING AND SPEAKING                              */}
      {/* ======================================================== */}
      {activeTab === 'writing_speaking' && (
        <div className="space-y-6">
          {row.writingSpeaking.pending.length > 0 && onOpenMarkingQueue && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[14px] text-[#6E6468]">
                {row.writingSpeaking.pending.length}{' '}
                {row.writingSpeaking.pending.length === 1 ? 'item' : 'items'} waiting for your
                marking
              </p>
              <button
                type="button"
                onClick={() => onOpenMarkingQueue(stu.uid)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold cursor-pointer"
              >
                <FileCheck className="w-4 h-4" />
                <span>Open all in Marking Queue</span>
              </button>
            </div>
          )}

          {/* To mark */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                To mark
              </h2>
              <span className="text-[12px] text-[#6E6468] tabular-nums">
                {row.writingSpeaking.pending.length}
              </span>
            </div>
            {row.writingSpeaking.pending.length === 0 ? (
              <div className="p-6 text-[14px] text-[#6E6468]">
                No writing or speaking items to mark.
              </div>
            ) : (
              <div>{row.writingSpeaking.pending.map(renderWritingSpeakingRow)}</div>
            )}
          </section>

          {/* Drafts */}
          {row.writingSpeaking.drafts.length > 0 && (
            <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Drafts
                </h2>
                <span className="text-[12px] text-[#6E6468] tabular-nums">
                  {row.writingSpeaking.drafts.length}
                </span>
              </div>
              <div>{row.writingSpeaking.drafts.map(renderWritingSpeakingRow)}</div>
            </section>
          )}

          {/* Returned */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Returned
              </h2>
              <span className="text-[12px] text-[#6E6468] tabular-nums">
                {row.writingSpeaking.marked.length}
              </span>
            </div>
            {row.writingSpeaking.marked.length === 0 ? (
              <div className="p-6 text-[14px] text-[#6E6468]">
                No returned writing or speaking items yet.
              </div>
            ) : (
              <div>{row.writingSpeaking.marked.map(renderWritingSpeakingRow)}</div>
            )}
          </section>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 5: ATTENDANCE                                        */}
      {/* ======================================================== */}
      {activeTab === 'attendance' && (
        <div className="space-y-6">
          {/* Summary + 8-week calendar strip */}
          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-[12px] text-[#6E6468]">Attended</div>
                <div className="text-[24px] font-semibold text-[#1E6B43] tabular-nums mt-0.5">
                  {row.attendedCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#6E6468]">Missed</div>
                <div className="text-[24px] font-semibold text-[#B42318] tabular-nums mt-0.5">
                  {row.missedCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#6E6468]">Late</div>
                <div className="text-[24px] font-semibold text-[#9A6314] tabular-nums mt-0.5">
                  {row.lateCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#6E6468]">Attendance rate</div>
                <div className="text-[24px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums mt-0.5">
                  {row.attendancePct !== null ? `${row.attendancePct}%` : 'No data'}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E8DCDD] dark:border-[#2E272B] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6E6468]">
                <span>Last 8 weeks</span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[#2E8B57]" /> Present
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C4821A]" /> Late
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C4342D]" /> Absent
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EFE5E3]" /> No class
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] sm:grid-cols-[repeat(28,minmax(0,1fr))] gap-1">
                {attendanceEightWeeks.map((d) => {
                  const bg =
                    d.status === 'Present'
                      ? 'bg-[#2E8B57]'
                      : d.status === 'Late'
                        ? 'bg-[#C4821A]'
                        : d.status === 'Absent'
                          ? 'bg-[#C4342D]'
                          : d.status === 'Excused'
                            ? 'bg-[#9A8F93]'
                            : 'bg-[#F2E9EA] dark:bg-[#2A2327]';
                  return (
                    <div
                      key={d.iso}
                      title={`${d.label}: ${d.status || 'No attendance recorded'}`}
                      className={`h-3.5 rounded-[2px] ${bg}`}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Attendance Table */}
          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
            {row.stuAttendance.length === 0 ? (
              <div className="p-8 text-center text-[14px] text-[#6E6468]">
                No attendance has been recorded yet. Attendance is recorded by the teacher during
                class.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-[#E8DCDD] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] text-[12px] font-semibold text-[#6E6468]">
                      <th className="py-3 pl-4 pr-3 font-semibold">Date</th>
                      <th className="py-3 px-3 font-semibold">Class</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 px-3 font-semibold">Note</th>
                      <th className="py-3 pl-3 pr-4 font-semibold">Recorded by</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DCDD] dark:divide-[#2E272B]">
                    {row.stuAttendance.map((rec) => {
                      const cls = classes.find((c) => c.id === rec.classId);
                      const teacherName =
                        rec.teacherIds?.[0] ? usersById.get(rec.teacherIds[0])?.displayName : undefined;
                      const recordedByLabel =
                        rec.source === 'auto-join'
                          ? 'Auto-join'
                          : teacherName || (rec.confirmedByTeacher ? 'Teacher' : '—');
                      return (
                        <tr key={rec.id}>
                          <td className="py-3 pl-4 pr-3 whitespace-nowrap tabular-nums">
                            {formatDateOnlyInTz(
                              parseTimestampMs(`${rec.sessionDate}T12:00:00Z`),
                              teacherTimeZone
                            )}
                          </td>
                          <td className="py-3 px-3 text-[#6E6468]">
                            {cls?.name || rec.className || row.primaryClass?.name || '—'}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-semibold">
                            <span
                              className={
                                rec.status === 'Present'
                                  ? 'text-[#1E6B43]'
                                  : rec.status === 'Late'
                                    ? 'text-[#9A6314]'
                                    : rec.status === 'Absent'
                                      ? 'text-[#B42318]'
                                      : 'text-[#6E6468]'
                              }
                            >
                              {rec.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[#6E6468]">
                            {rec.overrideReason || '—'}
                          </td>
                          <td className="py-3 pl-3 pr-4 text-[#6E6468] whitespace-nowrap">
                            {recordedByLabel}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 6: ACTIVITY LOG                                      */}
      {/* ======================================================== */}
      {activeTab === 'activity_log' && (
        <div className="space-y-4">
          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logCategoryFilter}
                onChange={(e) => {
                  setLogCategoryFilter(e.target.value);
                  setLogVisibleCount(LOG_PAGE_SIZE);
                }}
                aria-label="Filter activity log by event type"
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px]"
              >
                <option value="ALL">All event types</option>
                {(
                  [
                    ['signed_in', 'Sign-ins'],
                    ['opened_lesson', 'Lessons opened'],
                    ['opened_practice_set', 'Practice sets opened'],
                    ['submitted_set', 'Practice submitted'],
                    ['submitted_writing_speaking', 'Writing and speaking submitted'],
                    ['mark_received', 'Marks received'],
                    ['message', 'Messages'],
                    ['note_added', 'Teacher notes'],
                    ['attendance_recorded', 'Attendance'],
                    ['level_changed', 'Level changes'],
                  ] as Array<[UnifiedActivityCategory, string]>
                ).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={logDateRange}
                onChange={(e) => {
                  setLogDateRange(e.target.value as 'all' | '7d' | '30d' | '90d');
                  setLogVisibleCount(LOG_PAGE_SIZE);
                }}
                aria-label="Filter activity log by date range"
                className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] text-[14px]"
              >
                <option value="all">All dates</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
              </select>
            </div>

            <span className="text-[12px] text-[#6E6468] tabular-nums">
              {groupedActivityDays.totalCount}{' '}
              {groupedActivityDays.totalCount === 1 ? 'event' : 'events'}
            </span>
          </div>

          <div className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] overflow-hidden">
            {eventsError && (
              <div className="px-4 py-2.5 bg-[#FEF6E7] dark:bg-amber-950/30 border-b border-[#F2D9A6] dark:border-amber-800 text-[12px] text-[#9A6314] dark:text-amber-200">
                {eventsError}
              </div>
            )}
            {eventsLoading && groupedActivityDays.days.length === 0 ? (
              <div className="p-4 space-y-2.5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-9 rounded-[6px] bg-[#F5EEEF] dark:bg-[#2A2327] animate-pulse"
                  />
                ))}
              </div>
            ) : groupedActivityDays.days.length === 0 ? (
              <div className="p-8 text-center text-[14px] text-[#6E6468]">
                No activity events match this filter.
              </div>
            ) : (
              <div>
                {groupedActivityDays.days.map((day) => (
                  <div key={day.heading}>
                    <div className="px-4 py-2 bg-[#FCF8F7] dark:bg-[#191518] border-b border-[#E8DCDD] dark:border-[#2E272B] text-[12px] font-semibold text-[#6E6468]">
                      {day.heading}
                    </div>
                    <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327]">
                      {day.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="px-4 py-3 flex items-start justify-between gap-4 text-[14px]"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[#1F1A1C] dark:text-[#F4EDEF]">{ev.summary}</div>
                            <div className="text-[12px] text-[#6E6468]">
                              {ev.label}
                              {ev.detailMeta ? ` · ${ev.detailMeta}` : ''}
                            </div>
                          </div>
                          <span
                            title={`Student local time: ${formatDateTimeInTz(
                              ev.timestampMs,
                              studentTz
                            )}`}
                            className="text-[12px] text-[#6E6468] tabular-nums whitespace-nowrap shrink-0"
                          >
                            {formatTimeOnlyInTz(ev.timestampMs, teacherTimeZone)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {(groupedActivityDays.totalCount > logVisibleCount || hasMoreServerEvents) && (
                  <div className="p-4 border-t border-[#E8DCDD] dark:border-[#2E272B] text-center">
                    <button
                      type="button"
                      disabled={loadingMoreEvents}
                      onClick={() => {
                        const nextVisible = logVisibleCount + LOG_PAGE_SIZE;
                        setLogVisibleCount(nextVisible);
                        if (
                          hasMoreServerEvents &&
                          groupedActivityDays.totalCount <= nextVisible
                        ) {
                          onLoadMoreEvents?.();
                        }
                      }}
                      className="px-4 py-2 rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#191518] text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FCF8F7] disabled:opacity-50 cursor-pointer"
                    >
                      {loadingMoreEvents
                        ? 'Loading...'
                        : groupedActivityDays.totalCount > logVisibleCount && !hasMoreServerEvents
                          ? `Load more (${groupedActivityDays.totalCount - logVisibleCount} remaining)`
                          : 'Load more'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="text-[12px] text-[#6E6468] text-center">
            Retained for {retentionDays} days
          </p>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 7: NOTES AND MESSAGES                                */}
      {/* ======================================================== */}
      {activeTab === 'notes_messages' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Private Teacher Notes */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Private teacher notes
                </h2>
                <p className="text-[12px] text-[#6E6468] inline-flex items-center gap-1 mt-0.5">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Private - not visible to the student</span>
                </p>
              </div>
            </div>

            <form onSubmit={handleAddInlineNote} className="space-y-2">
              <textarea
                rows={3}
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder="Add a private note about learning goals, support needs, or class observations..."
                className="w-full rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] p-3 text-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31]"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingNoteInline || !newNoteText.trim()}
                  className="px-3.5 py-2 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
                >
                  {savingNoteInline ? 'Saving...' : 'Add note'}
                </button>
              </div>
            </form>

            {localNotes.length === 0 ? (
              <p className="text-[14px] text-[#6E6468] pt-2 border-t border-[#F0E6E7] dark:border-[#2A2327]">
                No private notes yet.
              </p>
            ) : (
              <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327] border-t border-[#F0E6E7] dark:border-[#2A2327]">
                {localNotes.map((note) => {
                  const canEditDelete =
                    isOwnerOrAdmin || !note.authorUid || note.authorUid === viewerUid;
                  const isEditing = editingNoteId === note.id;

                  return (
                    <div key={note.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6468]">
                        <span>
                          <strong className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {note.authorName}
                          </strong>
                          {note.createdAt && (
                            <span className="ml-1.5 tabular-nums">
                              · {formatDateTimeInTz(parseTimestampMs(note.createdAt), teacherTimeZone)}
                            </span>
                          )}
                        </span>
                        {canEditDelete && !isEditing && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label="Edit note"
                              onClick={() => {
                                setEditingNoteId(note.id);
                                setEditingNoteText(note.text);
                              }}
                              className="text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete note"
                              onClick={() => void handleDeleteNote(note.id)}
                              className="text-[#6E6468] hover:text-[#B42318] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={3}
                            value={editingNoteText}
                            onChange={(e) => setEditingNoteText(e.target.value)}
                            className="w-full rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] p-2.5 text-[14px]"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(null);
                                setEditingNoteText('');
                              }}
                              className="px-3 py-1.5 rounded-[8px] border border-[#E8DCDD] text-[12px] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingNoteInline || !editingNoteText.trim()}
                              onClick={() => void handleSaveEditNote(note.id)}
                              className="px-3 py-1.5 rounded-[8px] bg-[#8A1F31] text-white text-[12px] font-semibold cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[14px] text-[#1F1A1C] dark:text-[#E7DDE0] whitespace-pre-wrap leading-relaxed">
                          {note.text}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Direct Message History & Composer */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div>
                <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Messages with {stu.displayName}
                </h2>
                <p className="text-[12px] text-[#6E6468] mt-0.5">
                  Visible to the student in their portal inbox
                </p>
              </div>

              <div className="max-h-80 overflow-y-auto space-y-2.5 pr-1">
                {row.stuMessages.length === 0 ? (
                  <p className="text-[14px] text-[#6E6468] py-4">
                    No messages exchanged with this student yet.
                  </p>
                ) : (
                  row.stuMessages.map((msg) => {
                    const isStaffMsg = msg.senderRole !== 'student';
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-[8px] border p-3 text-[14px] space-y-1 ${
                          isStaffMsg
                            ? 'bg-[#FCF8F7] dark:bg-[#262024] border-[#E8DCDD] dark:border-[#342B30]'
                            : 'bg-white dark:bg-[#191518] border-[#E8DCDD] dark:border-[#2E272B]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px] text-[#6E6468]">
                          <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {msg.senderName}
                          </span>
                          <span className="tabular-nums">
                            {formatDateTimeInTz(parseTimestampMs(msg.createdAt), teacherTimeZone)}
                          </span>
                        </div>
                        <p className="text-[#1F1A1C] dark:text-[#E7DDE0] whitespace-pre-wrap leading-relaxed">
                          {msg.body}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <form
              onSubmit={handleInlineMessageSubmit}
              className="pt-3 border-t border-[#E8DCDD] dark:border-[#2E272B] space-y-2"
            >
              <textarea
                rows={2}
                value={inlineMessageText}
                onChange={(e) => setInlineMessageText(e.target.value)}
                placeholder={`Write a message to ${stu.displayName}...`}
                className="w-full rounded-[8px] border border-[#E8DCDD] dark:border-[#2E272B] bg-white dark:bg-[#151214] p-3 text-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31]"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingInlineMsg || !inlineMessageText.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{sendingInlineMsg ? 'Sending...' : 'Send message'}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 8: SETTINGS                                          */}
      {/* ======================================================== */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Practice levels control */}
          <section className="lg:col-span-2 rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-4">
            <div>
              <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Practice levels
              </h2>
              <p className="text-[14px] text-[#6E6468] mt-1">
                Students only see practice for the levels turned on here. Turning a level off hides
                it but never deletes results.
              </p>
            </div>

            <div className="divide-y divide-[#F0E6E7] dark:divide-[#2A2327] border-t border-b border-[#E8DCDD] dark:border-[#2E272B]">
              {ALL_CANONICAL_LEVELS.map((lvl) => {
                const enabled = draftLevels.some((id) => isSameLevel(id, lvl.canonicalId));
                const enrolledClassesForLvl = enrolledClassLevelIds.get(lvl.canonicalId) || [];

                return (
                  <label
                    key={lvl.canonicalId}
                    className="py-3 flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div>
                      <div
                        title={`Internal level code: ${lvl.internalCode}`}
                        className="text-[14px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]"
                      >
                        {lvl.displayName}
                      </div>
                      {enrolledClassesForLvl.length > 0 && (
                        <div className="text-[12px] text-[#6E6468]">
                          Enrolled through class ({enrolledClassesForLvl.join(', ')})
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle ${lvl.displayName}`}
                      onClick={() => {
                        setDraftLevels((prev) =>
                          prev.some((id) => isSameLevel(id, lvl.canonicalId))
                            ? prev.filter((id) => !isSameLevel(id, lvl.canonicalId))
                            : [...prev, lvl.canonicalId]
                        );
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8A1F31] ${
                        enabled
                          ? 'bg-[#8A1F31] border-[#8A1F31]'
                          : 'bg-[#E8DCDD] dark:bg-[#2E272B] border-[#D8C9CA] dark:border-[#3D3338]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform duration-150 ${
                          enabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {levelsFeedback ? (
                <span className="text-[12px] text-[#1E6B43] font-semibold">{levelsFeedback}</span>
              ) : (
                <span className="text-[12px] text-[#6E6468]">
                  Select at least one level before saving.
                </span>
              )}

              <button
                type="button"
                disabled={savingLevels || draftLevels.length === 0}
                onClick={() => void handleSavePracticeLevels()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#8A1F31] hover:bg-[#74192A] text-white text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{savingLevels ? 'Saving...' : 'Save changes'}</span>
              </button>
            </div>
          </section>

          {/* Enrolment & Account Details */}
          <section className="rounded-[8px] bg-white dark:bg-[#1F1A1D] border border-[#E8DCDD] dark:border-[#2E272B] p-4 space-y-4">
            <h2 className="text-[16px] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
              Enrolment details
            </h2>

            <dl className="space-y-3 text-[14px]">
              <div>
                <dt className="text-[12px] text-[#6E6468]">Classes</dt>
                <dd className="text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                  {row.stuClasses.length > 0
                    ? row.stuClasses
                        .map((c) => `${c.name} (${getLevelDisplayInfo(c.levelId).displayName})`)
                        .join(', ')
                    : 'No class assigned'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[#6E6468]">Join date</dt>
                <dd className="text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5 tabular-nums">
                  {stu.createdAt
                    ? formatDateOnlyInTz(parseTimestampMs(stu.createdAt), teacherTimeZone)
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[#6E6468]">Local time zone</dt>
                <dd className="text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                  {formatStudentLocationAndLocalTime(stu, nowMs)}
                </dd>
              </div>

              {isOwnerOrAdmin && (
                <>
                  <div className="pt-3 border-t border-[#E8DCDD] dark:border-[#2E272B]">
                    <dt className="text-[12px] text-[#6E6468]">Email</dt>
                    <dd className="text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5 break-all">
                      {stu.email || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#6E6468]">Account status</dt>
                    <dd className="text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                      {stu.status || 'Active'}
                    </dd>
                  </div>
                  {stu.phoneTelegram && (
                    <div>
                      <dt className="text-[12px] text-[#6E6468]">Phone / Telegram</dt>
                      <dd className="text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                        {stu.phoneTelegram}
                      </dd>
                    </div>
                  )}
                </>
              )}
            </dl>
          </section>
        </div>
      )}

      {/* Right-Side Drawers */}
      <LessonAttemptsDrawer
        lesson={activeLessonDrawer}
        onClose={() => setActiveLessonDrawer(null)}
        onOpenAttemptReview={(attemptId) => setActiveAttemptId(attemptId)}
        teacherTimeZone={teacherTimeZone}
      />

      <AttemptReviewDrawer
        attemptsList={
          activeLessonDrawer && activeLessonDrawer.attempts.some((a) => a.primary.id === activeAttemptId)
            ? activeLessonDrawer.attempts
            : filteredAttempts
        }
        activeAttemptId={activeAttemptId}
        onSelectAttemptId={setActiveAttemptId}
        quizzesById={quizzesById}
        teacherTimeZone={teacherTimeZone}
        studentTimeZone={studentTz}
      />
    </div>
  );
};
