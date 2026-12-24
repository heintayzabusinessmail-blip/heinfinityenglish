import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Eye,
  EyeOff,
  FileEdit,
  GripVertical,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AttendanceRecord,
  ClassCohort,
  ClassDurationPreset,
  ClassLessonDoc,
  ClassLessonMode,
  ClassPriceBillingMode,
  ClassSession,
  ContentLessonDoc,
  Invoice,
  LessonItem,
  LessonPlanMode,
  MyanmarHoliday,
  Quiz,
  ReusableRubric,
  SessionKind,
  UserProfile,
  VersionSnapshot,
} from '../types/hq';
import {
  buildAutoScheduleForLevel,
  EmpowerLessonStructureItem,
  ensureEmpowerStructureLoaded,
  formatLevelDisplayCode,
  getAllEmpowerStructureItems,
  getCanonicalEmpowerUnitTitle,
  getStructureItemByLessonCode,
  getStructureItemsForLevel,
  isSameLevel,
  isStaleCrossLevelUnitTitle,
  SessionLessonAssignment,
} from '../utils/levelTemplateEngine';
import {
  computeEndDateForDurationMonths,
  detectDurationPreset,
  formatDurationSummaryLabel,
  formatSessionLocalTime,
  normalizeUtcIsoString,
} from '../utils/worldTime';
import {
  addExtraOrMakeupSession,
  assignLessonOrTopicToSession,
  buildReorderSessionsToEmpowerPreview,
  cleanStaleLessonTitles,
  reorderClassSessionsToEmpowerOrder,
  rescheduleOrCancelSingleSession,
  saveClassLesson,
  swapSessionLessons,
  updateClassScheduleAndSessions,
} from '../services/firestoreService';
import { evaluateBlockVisibilityForStudent } from '../utils/contentStudio';
import { normalizeClassSessionsForStudent } from '../utils/sessionLessonResolver';
import { collection, doc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { getMyanmarTodayIso } from '../utils/myanmar';
import { ClassLessonPrepareModal } from './ClassLessonPrepareModal';
import { SessionStatusControl } from './SessionStatusControl';

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const DURATION_PRESET_OPTIONS: Array<{
  id: ClassDurationPreset;
  label: string;
  months: 1 | 2 | 3 | 6 | null;
}> = [
  { id: '1m', label: '1 month', months: 1 },
  { id: '2m', label: '2 months', months: 2 },
  { id: '3m', label: '3 months', months: 3 },
  { id: '6m', label: '6 months', months: 6 },
  { id: 'custom', label: 'Custom', months: null },
];

export function SessionSetLessonModal({
  open,
  sessionLabel,
  defaultLevelId,
  initialAssignment,
  allLessons = [],
  contentStudioLessons = [],
  onClose,
  onSelect,
}: {
  open: boolean;
  sessionLabel: string;
  defaultLevelId: string;
  initialAssignment?: SessionLessonAssignment;
  allLessons?: LessonItem[];
  contentStudioLessons?: ContentLessonDoc[];
  onClose: () => void;
  onSelect: (assignment: SessionLessonAssignment) => void;
}) {
  const [kind, setKind] = useState<SessionKind>(initialAssignment?.kind || 'lesson');
  const [levelFilter, setLevelFilter] = useState<string>(
    initialAssignment?.lessonLevelId || defaultLevelId || 'ALL'
  );
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLessonCode, setSelectedLessonCode] = useState<string>(
    initialAssignment?.lessonCode || ''
  );
  const [customTopic, setCustomTopic] = useState<string>(
    initialAssignment?.topic && initialAssignment.topic !== 'Lesson to be set'
      ? initialAssignment.topic
      : ''
  );
  const [selectedStudioId, setSelectedStudioId] = useState<string>(
    initialAssignment?.studioLessonId || contentStudioLessons[0]?.id || ''
  );
  const [practiceReleaseMode, setPracticeReleaseMode] = useState<
    'follow_session_date' | 'open_now' | 'hidden'
  >(
    initialAssignment?.practiceReleaseMode === 'hidden'
      ? 'hidden'
      : 'open_now'
  );
  const [structureTick, setStructureTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    ensureEmpowerStructureLoaded().then(() => setStructureTick((t) => t + 1));
  }, [open]);

  const allEmpowerItems = useMemo(
    () => getAllEmpowerStructureItems(allLessons),
    [allLessons, structureTick]
  );

  const filteredEmpowerItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEmpowerItems.filter((item) => {
      if (levelFilter !== 'ALL' && !isSameLevel(item.levelId, levelFilter)) return false;
      if (unitFilter !== 'ALL' && String(item.unitNumber) !== unitFilter) return false;
      if (!q) return true;
      return (
        item.lessonCode.toLowerCase().includes(q) ||
        item.shortLessonCode.toLowerCase().includes(q) ||
        item.lessonName.toLowerCase().includes(q) ||
        item.unitName.toLowerCase().includes(q) ||
        item.grammar.toLowerCase().includes(q) ||
        item.vocabulary.toLowerCase().includes(q)
      );
    });
  }, [allEmpowerItems, levelFilter, unitFilter, searchQuery]);

  const availableUnits = useMemo(() => {
    const units = new Map<number, string>();
    for (const item of allEmpowerItems) {
      if (levelFilter === 'ALL' || isSameLevel(item.levelId, levelFilter)) {
        if (!units.has(item.unitNumber)) {
          units.set(item.unitNumber, item.unitTopicLabel);
        }
      }
    }
    return Array.from(units.entries()).sort((a, b) => a[0] - b[0]);
  }, [allEmpowerItems, levelFilter]);

  if (!open) return null;

  const handleConfirm = () => {
    if (kind === 'lesson') {
      const chosen = allEmpowerItems.find((i) => i.lessonCode === selectedLessonCode);
      if (!chosen) return;
      onSelect({
        kind: 'lesson',
        lessonCode: chosen.lessonCode,
        lessonLevelId: chosen.levelId,
        lessonTitle: `${chosen.lessonCode} · ${chosen.lessonName}`,
        practiceSetId: chosen.practiceSetId,
        topic: `${chosen.lessonCode} · ${chosen.lessonName}`,
        practiceReleaseMode,
      });
      onClose();
      return;
    }
    if (kind === 'studio_lesson') {
      const st = contentStudioLessons.find((c) => c.id === selectedStudioId);
      onSelect({
        kind: 'studio_lesson',
        studioLessonId: st?.id || selectedStudioId || 'studio_custom',
        lessonTitle: st ? `${st.levelId} U${st.unitNumber} · ${st.title}` : customTopic || 'Content Studio Lesson',
        topic: st ? `${st.levelId} U${st.unitNumber} · ${st.title}` : customTopic || 'Content Studio Lesson',
        practiceReleaseMode,
      });
      onClose();
      return;
    }
    if (kind === 'review') {
      onSelect({
        kind: 'review',
        topic: customTopic.trim() || 'Review / Free conversation',
        practiceReleaseMode,
      });
      onClose();
      return;
    }
    onSelect({
      kind: 'custom_topic',
      topic: customTopic.trim() || 'Custom topic',
      practiceReleaseMode,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3 md:p-5 backdrop-blur-[1px]">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl border border-black/10">
        <div className="flex items-center justify-between border-b border-black/10 bg-[#FFF2EC] px-5 py-4">
          <div>
            <h3 className="font-display text-base font-bold text-[#1F1A1C]">
              Set Lesson or Topic · {sessionLabel}
            </h3>
            <p className="text-xs text-[#1F1A1C]/70">
              Pick any Empower lesson (any unit, any level A1–C1), a custom topic, Content Studio lesson, or Review / Free conversation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl hover:bg-black/5 text-[#1F1A1C] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 'lesson', label: 'Empower Lesson (A1–C1)' },
              { id: 'custom_topic', label: 'Custom Topic' },
              { id: 'review', label: 'Review / Free Conversation' },
              { id: 'studio_lesson', label: 'Content Studio Lesson' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKind(tab.id as SessionKind)}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition cursor-pointer ${
                  kind === tab.id
                    ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                    : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-[#FFF2EC]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {kind === 'lesson' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[11px] font-bold text-[#1F1A1C]/70">Level (A1–C1)</label>
                  <select
                    value={levelFilter}
                    onChange={(e) => {
                      setLevelFilter(e.target.value);
                      setUnitFilter('ALL');
                    }}
                    className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs font-bold"
                  >
                    <option value="ALL">All levels</option>
                    <option value="A1">Level 1 · A1 Starter</option>
                    <option value="A2">Level 2 · A2 Elementary</option>
                    <option value="B1">Level 3 · B1 Pre-Intermediate</option>
                    <option value="B1+">Level 4 · B1+ Intermediate</option>
                    <option value="B2">Level 5 · B2 Upper-Intermediate</option>
                    <option value="C1">Level 6 · C1 Advanced</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#1F1A1C]/70">Unit</label>
                  <select
                    value={unitFilter}
                    onChange={(e) => setUnitFilter(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="ALL">All Units</option>
                    {availableUnits.map(([uNum, uLabel]) => (
                      <option key={uNum} value={String(uNum)}>
                        {uLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-[#1F1A1C]/70">Search Lesson</label>
                  <div className="relative mt-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#1F1A1C]/45" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Code, title, grammar..."
                      className="w-full rounded-xl border border-black/15 pl-8 pr-3 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-black/5 rounded-2xl border border-black/10">
                {filteredEmpowerItems.length === 0 ? (
                  <p className="p-4 text-xs text-[#1F1A1C]/60">No matching Empower lessons found.</p>
                ) : (
                  filteredEmpowerItems.map((item) => {
                    const active = selectedLessonCode === item.lessonCode;
                    return (
                      <button
                        key={item.lessonCode}
                        type="button"
                        onClick={() => setSelectedLessonCode(item.lessonCode)}
                        className={`flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition cursor-pointer ${
                          active
                            ? 'bg-[#FFF2EC] border-l-4 border-l-[#8A1F31]'
                            : 'hover:bg-black/[0.02]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-[#8A1F31]/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#8A1F31]">
                              {item.lessonCode}
                            </span>
                            <span className="font-bold text-[#1F1A1C]">{item.lessonName}</span>
                            <span className="text-[11px] text-[#1F1A1C]/60">
                              ({item.unitTopicLabel})
                            </span>
                          </div>
                          {(item.grammar || item.vocabulary || item.objective) && (
                            <p className="mt-0.5 text-[11px] text-[#1F1A1C]/65 truncate">
                              {[item.grammar, item.vocabulary, item.objective]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md">
                          {item.practiceSetId}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="rounded-xl border border-black/10 bg-[#FFF2EC]/40 p-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1F1A1C]">
                  Linked Practice Release for Students:
                </span>
                <select
                  value={practiceReleaseMode}
                  onChange={(e) =>
                    setPracticeReleaseMode(
                      e.target.value as 'follow_session_date' | 'open_now' | 'hidden'
                    )
                  }
                  className="rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="open_now">Open now (default · unlocked immediately)</option>
                  <option value="hidden">Hidden</option>
                </select>
              </div>
            </div>
          )}

          {kind === 'custom_topic' && (
            <div className="space-y-3 rounded-2xl border border-black/10 bg-[#FFF2EC]/30 p-4">
              <label className="text-xs font-bold text-[#1F1A1C]">
                Custom Session Topic *
              </label>
              <input
                type="text"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="e.g. Job interview practice, Business email writing, Speaking fluency..."
                className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-sm font-medium"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Job interview practice',
                  'Speaking & pronunciation coaching',
                  'Grammar clinic & Q&A',
                  'Business communication & emails',
                  'Exam preparation workshop',
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setCustomTopic(suggestion)}
                    className="rounded-lg border border-black/10 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
                  >
                    + {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {kind === 'review' && (
            <div className="space-y-3 rounded-2xl border border-black/10 bg-[#FFF2EC]/30 p-4">
              <label className="text-xs font-bold text-[#1F1A1C]">
                Review / Free Conversation Topic Label
              </label>
              <input
                type="text"
                value={customTopic || 'Review / Free conversation'}
                onChange={(e) => setCustomTopic(e.target.value)}
                className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-sm font-medium"
              />
              <p className="text-xs text-[#1F1A1C]/65">
                Marks this session as a review or free conversation day without linking a mandatory practice test.
              </p>
            </div>
          )}

          {kind === 'studio_lesson' && (
            <div className="space-y-3 rounded-2xl border border-black/10 bg-[#FFF2EC]/30 p-4">
              {contentStudioLessons.length > 0 ? (
                <>
                  <label className="text-xs font-bold text-[#1F1A1C]">
                    Pick Content Studio Lesson
                  </label>
                  <select
                    value={selectedStudioId}
                    onChange={(e) => setSelectedStudioId(e.target.value)}
                    className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-sm"
                  >
                    {contentStudioLessons.map((cl) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.levelId} U{cl.unitNumber} · {cl.title}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <label className="text-xs font-bold text-[#1F1A1C]">
                    Content Studio Lesson Title
                  </label>
                  <input
                    type="text"
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="e.g. Custom Studio Lesson: Narrative Tenses"
                    className="w-full rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-sm"
                  />
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-black/10 bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-black/15 px-4 py-2 text-xs font-bold text-[#1F1A1C] hover:bg-black/5 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={kind === 'lesson' && !selectedLessonCode}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#8A1F31] px-5 py-2 text-xs font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
          >
            <Check className="h-4 w-4" />
            Save Session Lesson
          </button>
        </div>
      </div>
    </div>
  );
}

export function EditClassScheduleAndLessonsModal({
  open,
  cohort,
  existingSessions,
  existingClassLessons,
  classLessonsDocs = [],
  classStudents = [],
  rubrics = [],
  versionHistory = [],
  allLessons,
  allQuizzes,
  contentStudioLessons = [],
  attendance = [],
  holidays,
  unpaidInvoices = [],
  actor,
  initialShowEmpowerReorderPreview = false,
  onClose,
  onUpdated,
}: {
  open: boolean;
  cohort: ClassCohort | null;
  existingSessions: ClassSession[];
  existingClassLessons: LessonItem[];
  classLessonsDocs?: ClassLessonDoc[];
  classStudents?: UserProfile[];
  rubrics?: ReusableRubric[];
  versionHistory?: VersionSnapshot[];
  allLessons: LessonItem[];
  allQuizzes: Quiz[];
  contentStudioLessons?: ContentLessonDoc[];
  attendance?: AttendanceRecord[];
  holidays: MyanmarHoliday[];
  unpaidInvoices?: Invoice[];
  actor: { uid: string; email: string; role: string; displayName?: string; trustedTeacher?: boolean };
  initialShowEmpowerReorderPreview?: boolean;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const [startDate, setStartDate] = useState(cohort?.startDate || '2026-12-01');
  const [endDate, setEndDate] = useState(cohort?.endDate || '2027-02-28');
  const [durationPreset, setDurationPreset] = useState<ClassDurationPreset>(
    cohort?.durationPreset ||
      (cohort ? detectDurationPreset(cohort.startDate, cohort.endDate) : '3m')
  );
  const [scheduleDays, setScheduleDays] = useState<string[]>(
    cohort?.scheduleDays || ['Mon', 'Tue']
  );
  const [scheduleTimeMmt, setScheduleTimeMmt] = useState(
    cohort?.scheduleTimeMmt || '19:00'
  );
  const [durationMinutes, setDurationMinutes] = useState(
    cohort?.durationMinutes || 90
  );
  const [lessonPlanMode, setLessonPlanMode] = useState<LessonPlanMode>(
    cohort?.lessonPlanMode || (cohort?.type === '1-on-1' ? 'flexible' : 'empower_order')
  );
  const [classLessonMode, setClassLessonMode] = useState<ClassLessonMode>(
    cohort?.classLessonMode || (cohort?.type === '1-on-1' ? 'customised_per_class' : 'master_auto_sync')
  );
  const [notifyStudentsOnLessonUpdate, setNotifyStudentsOnLessonUpdate] = useState<boolean>(
    cohort?.notifyStudentsOnLessonUpdate !== false
  );
  const [selectedLessonCodes, setSelectedLessonCodes] = useState<string[]>(
    cohort?.selectedLessonCodes || []
  );
  const [priceMmk, setPriceMmk] = useState<number>(cohort?.priceMmk || 0);
  const [priceBillingMode, setPriceBillingMode] = useState<ClassPriceBillingMode>(
    cohort?.priceBillingMode || 'per_course'
  );
  const [joinCodeExpiresAt, setJoinCodeExpiresAt] = useState(
    cohort?.joinCodeExpiresAt || cohort?.endDate || '2027-02-28'
  );
  const [updateUnpaidInvoicesChoice, setUpdateUnpaidInvoicesChoice] = useState(false);
  const [confirmShortenRemove, setConfirmShortenRemove] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  // Per-session modal & drag-and-drop state
  const [pickerSession, setPickerSession] = useState<ClassSession | null>(null);
  const [prepareModalState, setPrepareModalState] = useState<{
    session: ClassSession;
    tab: 'edit' | 'preview';
  } | null>(null);
  const [diagSessionId, setDiagSessionId] = useState<string | null>(null);
  const [fixingSessionId, setFixingSessionId] = useState<string | null>(null);
  const [cleaningTitleSessionId, setCleaningTitleSessionId] = useState<string | null>(null);
  const [draggedSessionId, setDraggedSessionId] = useState<string | null>(null);
  const [showEmpowerReorderPreview, setShowEmpowerReorderPreview] = useState(
    Boolean(initialShowEmpowerReorderPreview)
  );
  const [applyingEmpowerReorder, setApplyingEmpowerReorder] = useState(false);

  // Add extra / make-up session state
  const [extraDate, setExtraDate] = useState('');
  const [extraTimeMmt, setExtraTimeMmt] = useState(cohort?.scheduleTimeMmt || '19:00');
  const [extraIsMakeup, setExtraIsMakeup] = useState(false);
  const [extraTopic, setExtraTopic] = useState('');
  const [addingExtra, setAddingExtra] = useState(false);
  const [structureTick, setStructureTick] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);
  const [fetchedClassSessions, setFetchedClassSessions] = useState<ClassSession[] | null>(null);
  const [fetchedClassLessons, setFetchedClassLessons] = useState<ClassLessonDoc[] | null>(null);
  const [localSessionOverrides, setLocalSessionOverrides] = useState<Record<string, ClassSession>>({});

  // Load ALL real Firestore sessions & classLessons for this specific cohort when the modal opens
  // so the global portal limit(50) listener never hides this class's real sessions or causes synthetic fallback docs.
  useEffect(() => {
    if (!open || !cohort?.id) {
      setFetchedClassSessions(null);
      setFetchedClassLessons(null);
      setLocalSessionOverrides({});
      return;
    }
    let cancelled = false;
    const isAdminActor = actor.role === 'owner' || actor.role === 'admin';
    const loadCohortRecords = async () => {
      try {
        const sessQuery = isAdminActor
          ? query(collection(db, 'sessions'), where('classId', '==', cohort.id), limit(200))
          : query(
              collection(db, 'sessions'),
              where('teacherIds', 'array-contains', actor.uid),
              limit(250)
            );
        const classLessonsQuery = isAdminActor
          ? query(collection(db, 'classLessons'), where('classId', '==', cohort.id), limit(200))
          : query(
              collection(db, 'classLessons'),
              where('teacherIds', 'array-contains', actor.uid),
              limit(250)
            );

        const [sessSnap, clSnap] = await Promise.all([
          getDocs(sessQuery).catch(() => null),
          getDocs(classLessonsQuery).catch(() => null),
        ]);
        if (cancelled) return;

        if (sessSnap) {
          const loaded = sessSnap.docs
            .map((d) => {
              const raw = d.data() as ClassSession;
              return {
                ...raw,
                id: d.id,
                startAtUtc: normalizeUtcIsoString(raw.startAtUtc),
                endAtUtc: normalizeUtcIsoString(raw.endAtUtc),
              } as ClassSession;
            })
            .filter((s) => s.classId === cohort.id);
          setFetchedClassSessions(loaded);
        }

        if (clSnap) {
          const loadedCl = clSnap.docs
            .map((d) => ({ ...(d.data() as ClassLessonDoc), id: d.id }))
            .filter((cl) => cl.classId === cohort.id);
          setFetchedClassLessons(loadedCl);
        }
      } catch {
        // Fallback cleanly to parent-supplied existingSessions/classLessonsDocs
      }
    };
    void loadCohortRecords();
    return () => {
      cancelled = true;
    };
  }, [open, cohort?.id, actor.role, actor.uid, reloadTick]);

  const effectiveClassLessonsDocs = useMemo(() => {
    const merged = new Map<string, ClassLessonDoc>();
    for (const cl of classLessonsDocs) {
      if (cl?.id) merged.set(cl.id, cl);
    }
    if (fetchedClassLessons) {
      for (const cl of fetchedClassLessons) {
        if (cl?.id) merged.set(cl.id, cl);
      }
    }
    return Array.from(merged.values());
  }, [classLessonsDocs, fetchedClassLessons]);

  const classSessions = useMemo(() => {
    if (!cohort) return [];
    const baseSessions =
      fetchedClassSessions !== null
        ? fetchedClassSessions
        : existingSessions.filter((s) => s.classId === cohort.id);
    const mergedById = new Map<string, ClassSession>();
    for (const s of baseSessions) {
      mergedById.set(s.id, s);
    }
    for (const [sid, override] of Object.entries(localSessionOverrides)) {
      mergedById.set(sid, override);
    }
    return normalizeClassSessionsForStudent({
      sessions: Array.from(mergedById.values()),
      classes: [cohort],
      publishedStudioLessons: contentStudioLessons,
      attendance,
      classLessons: effectiveClassLessonsDocs,
    }).sort((a, b) =>
      `${a.date} ${a.startTimeMmt}`.localeCompare(`${b.date} ${b.startTimeMmt}`)
    );
  }, [
    fetchedClassSessions,
    existingSessions,
    localSessionOverrides,
    cohort,
    contentStudioLessons,
    attendance,
    effectiveClassLessonsDocs,
  ]);

  useEffect(() => {
    if (!open || !cohort) return;
    ensureEmpowerStructureLoaded().then(() => setStructureTick((t) => t + 1));
    setShowEmpowerReorderPreview(Boolean(initialShowEmpowerReorderPreview));
    setStartDate(cohort.startDate);
    setEndDate(cohort.endDate);
    setDurationPreset(
      cohort.durationPreset || detectDurationPreset(cohort.startDate, cohort.endDate)
    );
    setScheduleDays(cohort.scheduleDays || ['Mon', 'Tue']);
    setScheduleTimeMmt(cohort.scheduleTimeMmt || '19:00');
    setDurationMinutes(cohort.durationMinutes || 90);
    const hasExistingEmpowerLessons =
      existingSessions.some((s) => s.classId === cohort.id && Boolean(s.lessonCode)) ||
      existingClassLessons.some((li) => li.classId === cohort.id && Boolean(li.lessonCode));
    setLessonPlanMode(
      cohort.lessonPlanMode ||
        (hasExistingEmpowerLessons
          ? 'empower_order'
          : cohort.type === '1-on-1'
            ? 'flexible'
            : 'empower_order')
    );
    setClassLessonMode(
      cohort.classLessonMode || (cohort.type === '1-on-1' ? 'customised_per_class' : 'master_auto_sync')
    );
    setNotifyStudentsOnLessonUpdate(cohort.notifyStudentsOnLessonUpdate !== false);
    setSelectedLessonCodes(cohort.selectedLessonCodes || []);
    setPriceMmk(cohort.priceMmk || 0);
    setPriceBillingMode(cohort.priceBillingMode || 'per_course');
    setJoinCodeExpiresAt(cohort.joinCodeExpiresAt || cohort.endDate);
    setConfirmShortenRemove(false);
    setStatusBanner('');
    setErrorBanner('');
  }, [open, cohort?.id, initialShowEmpowerReorderPreview]);

  const skipHolidayDates = useMemo(() => holidays.map((h) => h.date), [holidays]);

  const orderedSessionAssignments = useMemo(() => {
    const map: Record<string, SessionLessonAssignment> = {};
    let idx = 0;
    for (const s of classSessions) {
      if (s.isMakeup) continue;
      if (s.lessonCode || (s.topic && s.topic !== 'Lesson to be set')) {
        const assignment: SessionLessonAssignment = {
          kind: s.sessionKind || (s.lessonCode ? 'lesson' : 'custom_topic'),
          lessonCode: s.lessonCode,
          lessonLevelId: s.lessonLevelId,
          lessonTitle: s.lessonTitle,
          practiceSetId: s.practiceSetId,
          studioLessonId: s.studioLessonId,
          topic: s.topic,
          practiceReleaseMode: s.practiceReleaseMode || 'follow_schedule',
        };
        map[s.date] = assignment;
        map[String(idx)] = assignment;
        idx++;
      }
    }
    return map;
  }, [classSessions]);

  const previewBuilt = useMemo(() => {
    if (!cohort) return null;
    return buildAutoScheduleForLevel({
      levelId: cohort.levelId,
      classId: cohort.id,
      className: cohort.name,
      scheduleDays,
      startTimeMmt: scheduleTimeMmt,
      durationMinutes,
      startDate,
      endDate,
      lessonPlanMode,
      selectedLessonCodes: selectedLessonCodes.length > 0 ? selectedLessonCodes : undefined,
      sessionAssignments: orderedSessionAssignments,
      meetingUrl: cohort.meetingUrl || '',
      skipHolidayDates,
      customSkippedDates: cohort.skippedDates || [],
      includeOptionalLessons: cohort.includeOptionalLessons ?? true,
      allLessons,
      allQuizzes,
      existingClassLessons,
    });
  }, [
    cohort,
    scheduleDays,
    scheduleTimeMmt,
    durationMinutes,
    startDate,
    endDate,
    lessonPlanMode,
    selectedLessonCodes,
    orderedSessionAssignments,
    skipHolidayDates,
    allLessons,
    allQuizzes,
    existingClassLessons,
    structureTick,
  ]);

  const levelStructureItems = useMemo(
    () => (cohort ? getStructureItemsForLevel(cohort.levelId, allLessons) : []),
    [cohort, allLessons, structureTick]
  );

  const empowerReorderPreviewRows = useMemo(() => {
    if (!cohort) return [];
    return buildReorderSessionsToEmpowerPreview({
      cohort,
      sessions: classSessions,
      classLessons: effectiveClassLessonsDocs,
      lessonItems: existingClassLessons,
      allLessons: contentStudioLessons,
    });
  }, [
    cohort,
    classSessions,
    effectiveClassLessonsDocs,
    existingClassLessons,
    contentStudioLessons,
    structureTick,
  ]);

  const todayIso = getMyanmarTodayIso();
  // Only ask confirmation when the user explicitly shortens the end date to fewer total sessions than currently scheduled
  const futureSessionsToBeRemovedCount = useMemo(() => {
    if (!previewBuilt || !cohort) return 0;
    const isShorteningEndDate = endDate < cohort.endDate;
    if (!isShorteningEndDate) return 0;
    return classSessions.filter(
      (s) =>
        !(s.date < todayIso || s.status === 'Completed' || s.attendanceConfirmed) &&
        s.date > endDate
    ).length;
  }, [previewBuilt, cohort, classSessions, todayIso, endDate]);

  const classUnpaidInvoices = useMemo(
    () =>
      unpaidInvoices.filter(
        (inv) =>
          inv.classId === cohort?.id &&
          inv.status === 'Unpaid' &&
          (inv.paidAmountMmk || 0) === 0
      ),
    [unpaidInvoices, cohort?.id]
  );

  if (!open || !cohort) return null;

  const durationSummaryLabel = formatDurationSummaryLabel(
    startDate,
    endDate,
    durationPreset
  );

  const handleSelectDurationPreset = (preset: ClassDurationPreset, months: 1 | 2 | 3 | 6 | null) => {
    setDurationPreset(preset);
    if (months !== null) {
      const computed = computeEndDateForDurationMonths(startDate, months);
      setEndDate(computed);
      setJoinCodeExpiresAt(computed);
      setConfirmShortenRemove(false);
    }
  };

  const handleSaveSchedule = async () => {
    if (futureSessionsToBeRemovedCount > 0 && !confirmShortenRemove) {
      setConfirmShortenRemove(true);
      return;
    }
    setSavingSchedule(true);
    setErrorBanner('');
    try {
      const res = await updateClassScheduleAndSessions({
        cohort,
        newStartDate: startDate,
        newEndDate: endDate,
        durationPreset,
        scheduleDays,
        scheduleTimeMmt,
        durationMinutes,
        lessonPlanMode,
        selectedLessonCodes: selectedLessonCodes.length > 0 ? selectedLessonCodes : undefined,
        priceMmk,
        priceBillingMode,
        joinCodeExpiresAt,
        updateUnpaidInvoices: updateUnpaidInvoicesChoice,
        existingSessions: classSessions,
        existingClassLessons,
        skipHolidayDates,
        customSkippedDates: cohort.skippedDates || [],
        allLessons,
        allQuizzes,
        actor,
      });
      try {
        await updateDoc(doc(db, 'classes', cohort.id), {
          classLessonMode,
          notifyStudentsOnLessonUpdate,
        });
      } catch {
        // Non-fatal
      }
      setConfirmShortenRemove(false);
      setLocalSessionOverrides({});
      setReloadTick((t) => t + 1);
      setStatusBanner(
        `Saved schedule & dates (${startDate} to ${endDate}) ✓ Kept all lessons & quizzes in order (${res.finalSessions.length} sessions${
          res.updatedInvoicesCount > 0 ? ` · ${res.updatedInvoicesCount} unpaid invoice(s) updated` : ''
        })`
      );
      onUpdated?.();
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Failed to save schedule changes. Please try again.'
      );
    } finally {
      setSavingSchedule(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-3 md:p-5 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-[#FFF2EC] shadow-2xl border border-black/10">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-black/10 bg-white px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1F1A1C]">
              Edit Schedule &amp; Lessons · {cohort.name}
            </h2>
            <p className="text-xs text-[#1F1A1C]/65">
              You decide the start date, end date, and what is taught in each session. Lesson order, lessons, and quizzes are kept intact when updating dates.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 text-[#1F1A1C] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorBanner && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-bold text-red-900 flex items-center justify-between">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner('')}
                className="text-red-700 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
          {statusBanner && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-bold text-emerald-900 flex items-center justify-between">
              <span>{statusBanner}</span>
              <button
                type="button"
                onClick={() => setStatusBanner('')}
                className="text-emerald-700 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* 1. Manual Start & End Date + Quick Duration Buttons */}
          <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#1F1A1C]">
                  1. Course Dates, Duration &amp; Weekly Days
                </h3>
                <p className="text-xs text-[#1F1A1C]/65">
                  Pick a quick duration or type your own start and end dates. Sessions are created ONLY between your start and end date.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {DURATION_PRESET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectDurationPreset(opt.id, opt.months)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      durationPreset === opt.id
                        ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                        : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-[#FFF2EC]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="text-xs font-bold text-[#1F1A1C]">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    const matchedOpt = DURATION_PRESET_OPTIONS.find((o) => o.id === durationPreset);
                    if (matchedOpt?.months) {
                      const nextEnd = computeEndDateForDurationMonths(nextStart, matchedOpt.months);
                      setEndDate(nextEnd);
                      setJoinCodeExpiresAt(nextEnd);
                    }
                    setConfirmShortenRemove(false);
                  }}
                  className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#1F1A1C]">End Date (you decide)</label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    setEndDate(nextEnd);
                    setDurationPreset(detectDurationPreset(startDate, nextEnd));
                    setJoinCodeExpiresAt(nextEnd);
                    setConfirmShortenRemove(false);
                  }}
                  className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#1F1A1C]">Time (MMT · Yangon)</label>
                <input
                  type="time"
                  value={scheduleTimeMmt}
                  onChange={(e) => setScheduleTimeMmt(e.target.value)}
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
                <label className="text-xs font-bold text-[#1F1A1C]">Join Code Valid Until</label>
                <input
                  type="date"
                  value={joinCodeExpiresAt}
                  onChange={(e) => setJoinCodeExpiresAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-[#1F1A1C] mr-1">Class Days:</span>
                {DAYS_OF_WEEK.map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      setScheduleDays((prev) =>
                        prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                      );
                      setConfirmShortenRemove(false);
                    }}
                    className={`min-h-[36px] min-w-[48px] rounded-xl border text-xs font-bold transition cursor-pointer ${
                      scheduleDays.includes(day)
                        ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                        : 'border-black/15 bg-white text-[#1F1A1C] hover:bg-[#FFF2EC]'
                    }`}
                  >
                    {day}
                  </button>
                ))}
              </div>

              {/* Prominent Summary Line */}
              <div className="rounded-xl bg-[#FFF2EC] border border-[#8A1F31]/25 px-3.5 py-2 text-xs font-bold text-[#8A1F31]">
                This class has {previewBuilt?.validDates.length || 0} sessions (
                {scheduleDays.join(' & ')}, {durationSummaryLabel})
              </div>
            </div>

            {/* First 5 and Last 5 session dates preview */}
            {previewBuilt && previewBuilt.validDates.length > 0 && (
              <div className="rounded-xl border border-black/10 bg-[#FFF2EC]/40 px-3.5 py-2.5 text-[11px] text-[#1F1A1C]/80 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>First {Math.min(5, previewBuilt.validDates.length)}:</strong>{' '}
                  <span className="font-mono">
                    {previewBuilt.validDates.slice(0, 5).join(', ')}
                  </span>
                </div>
                {previewBuilt.validDates.length > 5 && (
                  <div>
                    <strong>Last {Math.min(5, previewBuilt.validDates.length)}:</strong>{' '}
                    <span className="font-mono">
                      {previewBuilt.validDates.slice(-5).join(', ')}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Course Fee & Billing Mode */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-black/10 pt-3">
              <div>
                <label className="text-xs font-bold text-[#1F1A1C]">
                  Fee Billing Mode
                </label>
                <select
                  value={priceBillingMode}
                  onChange={(e) =>
                    setPriceBillingMode(e.target.value as ClassPriceBillingMode)
                  }
                  className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs font-bold"
                >
                  <option value="per_course">
                    Per course (e.g. {durationSummaryLabel} total)
                  </option>
                  <option value="monthly">Monthly</option>
                  <option value="per_session">Per session / hour</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#1F1A1C]">
                  Fee Amount (MMK)
                </label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={priceMmk}
                  onChange={(e) => setPriceMmk(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-xl border border-black/15 px-3 py-2 text-xs font-bold"
                />
              </div>
              {classUnpaidInvoices.length > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 mt-4">
                  <div>
                    <p className="text-xs font-bold text-amber-950">
                      Update unpaid invoices? ({classUnpaidInvoices.length})
                    </p>
                    <p className="text-[10px] text-amber-900">
                      Sync unpaid invoice dates &amp; fee
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={updateUnpaidInvoicesChoice}
                    onChange={(e) => setUpdateUnpaidInvoicesChoice(e.target.checked)}
                    className="h-4 w-4 accent-[#8A1F31]"
                  />
                </div>
              )}
            </div>

            {/* Lesson Plan Mode Selector */}
            <div className="border-t border-black/10 pt-3 space-y-2.5">
              <label className="text-xs font-bold text-[#1F1A1C]">
                2. Lesson Plan Mode (Per Class)
              </label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'empower_order',
                    title: 'Follow Empower order',
                    desc: 'Fill sessions in Empower order. Pick which lessons/units to include if not all fit.',
                  },
                  {
                    id: 'flexible',
                    title: 'Flexible (default for 1-on-1)',
                    desc: 'Sessions start empty or keep custom picks. Pick any lesson (A1–C1) or topic per session.',
                  },
                  {
                    id: 'no_lesson_link',
                    title: 'No lesson link',
                    desc: 'Live sessions with a custom topic typed by you.',
                  },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLessonPlanMode(m.id as LessonPlanMode)}
                    className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                      lessonPlanMode === m.id
                        ? 'border-[#8A1F31] bg-[#FFF2EC] ring-2 ring-[#8A1F31]/20'
                        : 'border-black/10 bg-white hover:bg-black/[0.02]'
                    }`}
                  >
                    <p className="text-xs font-bold text-[#1F1A1C]">{m.title}</p>
                    <p className="mt-0.5 text-[11px] text-[#1F1A1C]/65">{m.desc}</p>
                  </button>
                ))}
              </div>

              {lessonPlanMode === 'empower_order' &&
                previewBuilt &&
                previewBuilt.fitCount < levelStructureItems.length && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-amber-950">
                        {previewBuilt.fitCount} of {levelStructureItems.length} lessons fit — choose which ones ({selectedLessonCodes.length || previewBuilt.fitCount} selected)
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedLessonCodes(
                              levelStructureItems
                                .slice(0, previewBuilt.fitCount)
                                .map((i) => i.lessonCode)
                            )
                          }
                          className="rounded-lg bg-white border border-amber-300 px-2.5 py-1 text-[11px] font-bold text-amber-950 cursor-pointer"
                        >
                          Select first {previewBuilt.fitCount}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedLessonCodes(
                              levelStructureItems
                                .filter((i) => i.countsAsClassDay)
                                .slice(0, previewBuilt.fitCount)
                                .map((i) => i.lessonCode)
                            )
                          }
                          className="rounded-lg bg-white border border-amber-300 px-2.5 py-1 text-[11px] font-bold text-amber-950 cursor-pointer"
                        >
                          Core A/B lessons only
                        </button>
                      </div>
                    </div>
                    <div className="max-h-36 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 pt-1">
                      {levelStructureItems.map((item) => {
                        const checked =
                          selectedLessonCodes.length > 0
                            ? selectedLessonCodes.includes(item.lessonCode)
                            : previewBuilt.sessions.some((s) => s.lessonCode === item.lessonCode);
                        return (
                          <label
                            key={item.lessonCode}
                            className="flex items-center gap-1.5 rounded-lg bg-white border border-black/10 px-2 py-1 text-[11px] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const current =
                                  selectedLessonCodes.length > 0
                                    ? selectedLessonCodes
                                    : levelStructureItems
                                        .slice(0, previewBuilt.fitCount)
                                        .map((i) => i.lessonCode);
                                setSelectedLessonCodes(
                                  current.includes(item.lessonCode)
                                    ? current.filter((c) => c !== item.lessonCode)
                                    : [...current, item.lessonCode]
                                );
                              }}
                              className="accent-[#8A1F31]"
                            />
                            <span className="truncate font-medium">
                              <strong>{item.shortLessonCode}</strong> {item.lessonName}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* B1: Per-Class Setting "Lesson mode" & Student Live Notification toggle */}
              <div className="border-t border-black/10 pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#1F1A1C]">
                    2B. Lesson Materials Sync Mode (Per Class)
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F1A1C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(cohort.practiceLockUntil)}
                        onChange={async (e) => {
                          const enabled = e.target.checked;
                          const nextDate = enabled ? cohort.endDate || startDate : '';
                          try {
                            await updateDoc(doc(db, 'classes', cohort.id), {
                              practiceLockUntil: nextDate || null,
                              defaultReleaseMode: 'open_now',
                            });
                          } catch {
                            // non-fatal
                          }
                        }}
                        className="accent-[#8A1F31]"
                      />
                      <span>Lock this practice until:</span>
                    </label>
                    {cohort.practiceLockUntil && (
                      <input
                        type="date"
                        value={cohort.practiceLockUntil.slice(0, 10)}
                        onChange={async (e) => {
                          const nextVal = e.target.value;
                          try {
                            await updateDoc(doc(db, 'classes', cohort.id), {
                              practiceLockUntil: nextVal || null,
                            });
                          } catch {
                            // non-fatal
                          }
                        }}
                        className="rounded-lg border border-black/15 px-2 py-1 text-xs font-mono"
                      />
                    )}
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F1A1C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notifyStudentsOnLessonUpdate}
                        onChange={async (e) => {
                          const val = e.target.checked;
                          setNotifyStudentsOnLessonUpdate(val);
                          try {
                            await updateDoc(doc(db, 'classes', cohort.id), {
                              notifyStudentsOnLessonUpdate: val,
                            });
                          } catch {
                            // saved on Apply Schedule
                          }
                        }}
                        className="accent-[#8A1F31]"
                      />
                      <span>Notify students in-app when lesson materials are updated</span>
                    </label>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {[
                    {
                      id: 'master_auto_sync',
                      title: 'a) Master lessons (auto-sync)',
                      desc: 'Default for group classes. Uses the live Master Lesson automatically.',
                    },
                    {
                      id: 'customised_per_class',
                      title: 'b) Customised per class',
                      desc: 'Default for 1-on-1 classes. Edits on a lesson change ONLY this class.',
                    },
                    {
                      id: 'teacher_prepared_only',
                      title: 'c) Teacher-prepared only',
                      desc: 'Class starts with empty lessons that the teacher prepares per session.',
                    },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={async () => {
                        const nextMode = mode.id as ClassLessonMode;
                        setClassLessonMode(nextMode);
                        try {
                          await updateDoc(doc(db, 'classes', cohort.id), {
                            classLessonMode: nextMode,
                          });
                        } catch {
                          // saved on Apply Schedule
                        }
                      }}
                      className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                        classLessonMode === mode.id
                          ? 'border-[#8A1F31] bg-[#FFF2EC] ring-2 ring-[#8A1F31]/20'
                          : 'border-black/10 bg-white hover:bg-black/[0.02]'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#1F1A1C]">{mode.title}</p>
                      <p className="mt-0.5 text-[11px] text-[#1F1A1C]/65">{mode.desc}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Confirmation prompt before shortening and removing future sessions */}
            {confirmShortenRemove && futureSessionsToBeRemovedCount > 0 && (
              <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-4 space-y-2">
                <div className="flex items-center gap-2 text-red-900 font-bold text-xs">
                  <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  <span>
                    Shortening or changing dates will remove {futureSessionsToBeRemovedCount} future session(s) outside {startDate} – {endDate}. Past sessions, attendance, and results are never changed.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveSchedule()}
                    disabled={savingSchedule}
                    className="rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 cursor-pointer"
                  >
                    Yes, remove {futureSessionsToBeRemovedCount} future session(s) &amp; save
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmShortenRemove(false)}
                    className="rounded-xl border border-black/15 bg-white px-3.5 py-2 text-xs font-bold text-[#1F1A1C] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingSchedule}
                onClick={() => void handleSaveSchedule()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#8A1F31] px-5 py-2 text-xs font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-4 w-4" />
                {savingSchedule
                  ? 'Updating schedule...'
                  : 'Apply Schedule & Date Changes'}
              </button>
            </div>
          </div>

          {/* 3. Live Sessions & Per-Session "Set lesson" + Drag-and-Drop + Move/Cancel */}
          <div className="rounded-2xl bg-white p-5 border border-black/5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#1F1A1C]">
                  3. Class Sessions ({classSessions.length}) — Click &ldquo;Set lesson&rdquo; or Drag to Swap Lessons
                </h3>
                <p className="text-xs text-[#1F1A1C]/65">
                  You can set or change the lesson for any session any time (even after class), move or cancel a single session, or add a make-up class.
                </p>
              </div>
              {classSessions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowEmpowerReorderPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#8A1F31] bg-[#FFF2EC] px-3.5 py-2 text-xs font-bold text-[#8A1F31] hover:bg-[#8A1F31] hover:text-white transition cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Re-order sessions to Empower order
                </button>
              )}
            </div>

            {showEmpowerReorderPreview && (
              <div className="rounded-2xl border-2 border-[#8A1F31]/30 bg-[#FFF2EC]/80 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-[#1F1A1C]">
                      Preview: Re-order {cohort.name} ({formatLevelDisplayCode(cohort.levelId)}) to Empower course order
                    </h4>
                    <p className="text-[11px] text-[#1F1A1C]/75 mt-0.5">
                      Sorts sessions by (Unit number, Lesson letter: Unit 1: 1A, 1B, 1C, 1D → Unit 2: 2A…). All customised slides &amp; materials stay attached to the <strong>same lesson code</strong> (nothing is lost or moved to the wrong lesson), and manually set custom sessions in flexible mode are left untouched.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={applyingEmpowerReorder}
                      onClick={async () => {
                        setApplyingEmpowerReorder(true);
                        setErrorBanner('');
                        try {
                          const res = await reorderClassSessionsToEmpowerOrder({
                            cohort,
                            sessions: classSessions,
                            classLessons: effectiveClassLessonsDocs,
                            lessonItems: existingClassLessons,
                            allLessons: contentStudioLessons,
                            actor: {
                              uid: actor.uid,
                              email: actor.email,
                              role: (actor.role as any) || 'owner',
                            },
                          });
                          setShowEmpowerReorderPreview(false);
                          setLocalSessionOverrides({});
                          setReloadTick((t) => t + 1);
                          setStatusBanner(
                            `Re-ordered ${res.updatedSessionsCount} session(s) to Empower order (Unit 1: 1A, 1B, 1C, 1D → Unit 2: 2A…) and kept ${res.relinkedClassLessonsCount} customised lesson copy/copies attached to their lesson code ✓`
                          );
                          onUpdated?.();
                        } catch (err) {
                          setErrorBanner(
                            err instanceof Error
                              ? err.message
                              : 'Failed to re-order sessions to Empower order.'
                          );
                        } finally {
                          setApplyingEmpowerReorder(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#8A1F31] px-4 py-2 text-xs font-bold text-white hover:bg-[#701827] disabled:opacity-40 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {applyingEmpowerReorder ? 'Applying Empower order...' : 'Confirm & Apply Empower Order'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowEmpowerReorderPreview(false)}
                      className="rounded-xl border border-black/15 bg-white px-3 py-2 text-xs font-bold text-[#1F1A1C] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto rounded-xl border border-black/10 bg-white divide-y divide-black/5 text-xs">
                  {empowerReorderPreviewRows.map((row) => (
                    <div
                      key={row.sessionId}
                      className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                        row.changed ? 'bg-amber-50/70' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-bold text-[#8A1F31] w-20">
                          Session #{row.sessionNumber}
                        </span>
                        <span className="font-mono text-[11px] text-[#1F1A1C]/70">
                          {row.date}
                        </span>
                        {row.skippedManualFlexible ? (
                          <span className="rounded bg-neutral-100 px-2 py-0.5 text-[10px] font-bold text-neutral-700">
                            Manual flexible topic kept: {row.previousLessonTitle}
                          </span>
                        ) : row.changed ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="line-through text-red-700/80 font-mono text-[11px]">
                              {row.previousLessonCode || row.previousLessonTitle}
                            </span>
                            <span className="font-bold text-[#1F1A1C]">→</span>
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
                              {row.nextLessonCode}
                            </span>
                            <span className="font-semibold text-[#1F1A1C]">
                              {row.nextUnitTitle} · {row.nextLessonTitle}
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1F1A1C]">
                              {row.nextLessonCode}
                            </span>
                            <span className="text-[#1F1A1C]/80">
                              {row.nextUnitTitle} · {row.nextLessonTitle}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {row.customBlocksCount > 0 && (
                          <span className="rounded-md bg-[#FFF2EC] border border-[#8A1F31]/25 px-2 py-0.5 text-[10px] font-bold text-[#8A1F31]">
                            {row.customBlocksCount} custom item(s) kept with {row.nextLessonCode}
                          </span>
                        )}
                        {row.changed && (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                            Will reorder
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="max-h-80 overflow-y-auto divide-y divide-black/5 rounded-2xl border border-black/10">
              {classSessions.length === 0 ? (
                <p className="p-4 text-xs text-[#1F1A1C]/60">
                  No sessions saved yet. Click &ldquo;Apply Schedule &amp; Date Changes&rdquo; above to generate sessions between {startDate} and {endDate}.
                </p>
              ) : (
                classSessions.map((sess, idx) => {
                  const isCancelled = sess.status === 'Cancelled';
                  const isUnset =
                    !sess.lessonCode &&
                    (!sess.topic || sess.topic === 'Lesson to be set');
                  return (
                    <div
                      key={sess.id}
                      draggable
                      onDragStart={() => setDraggedSessionId(sess.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={async () => {
                        if (!draggedSessionId || draggedSessionId === sess.id) return;
                        const sourceSess = classSessions.find((s) => s.id === draggedSessionId);
                        setDraggedSessionId(null);
                        if (!sourceSess) return;
                        await swapSessionLessons({
                          sessionA: sourceSess,
                          sessionB: sess,
                          cohort,
                          actor,
                        });
                        setStatusBanner(
                          `Swapped lessons between ${sourceSess.date} and ${sess.date} ✓`
                        );
                        onUpdated?.();
                      }}
                      className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs transition ${
                        isCancelled
                          ? 'bg-red-50/40 text-[#1F1A1C]/50 line-through'
                          : 'hover:bg-[#FFF2EC]/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1 font-bold text-[#8A1F31] w-14 cursor-grab">
                          <GripVertical className="h-3.5 w-3.5 text-[#1F1A1C]/35" />#{idx + 1}
                        </span>
                        <input
                          type="date"
                          value={sess.date}
                          onChange={async (e) => {
                            const nextDate = e.target.value;
                            if (!nextDate || nextDate === sess.date) return;
                            await rescheduleOrCancelSingleSession({
                              session: sess,
                              newDate: nextDate,
                              actor,
                            });
                            setStatusBanner(
                              `Moved session #${idx + 1} to ${nextDate} (student notified) ✓`
                            );
                            onUpdated?.();
                          }}
                          className="rounded-lg border border-black/15 px-2 py-1 font-mono text-xs font-semibold"
                        />
                        <input
                          type="time"
                          value={sess.startTimeMmt}
                          onChange={async (e) => {
                            const nextTime = e.target.value;
                            if (!nextTime || nextTime === sess.startTimeMmt) return;
                            await rescheduleOrCancelSingleSession({
                              session: sess,
                              newStartTimeMmt: nextTime,
                              actor,
                            });
                            setStatusBanner(
                              `Updated time for ${sess.date} to ${nextTime} MMT ✓`
                            );
                            onUpdated?.();
                          }}
                          className="rounded-lg border border-black/15 px-2 py-1 text-xs"
                        />
                        {sess.isMakeup && (
                          <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                            Make-up
                          </span>
                        )}
                        <span
                          className={`truncate font-semibold ${
                            isUnset ? 'italic text-amber-800' : 'text-[#1F1A1C]'
                          }`}
                        >
                          {sess.topic || 'Lesson to be set'}
                        </span>
                        {sess.practiceSetId && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                            {sess.practiceSetId}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(() => {
                          const code = sess.lessonCode || `SESS-${sess.sessionNumber || idx + 1}`;
                          // Match class copy by lessonCode first when sess.lessonCode is present so custom materials stay with their lessonCode!
                          const customCopy = sess.lessonCode
                            ? effectiveClassLessonsDocs.find(
                                (cl) =>
                                  cl.classId === cohort.id &&
                                  (cl.lessonCode || '').toUpperCase() === sess.lessonCode!.toUpperCase()
                              )
                            : effectiveClassLessonsDocs.find(
                                (cl) =>
                                  cl.classId === cohort.id &&
                                  (cl.sessionId === sess.id || cl.lessonCode === code)
                              );
                          const masterMatch = contentStudioLessons.find(
                            (m) =>
                              (sess.lessonCode &&
                                (m.lessonCode === sess.lessonCode || m.id === sess.lessonCode)) ||
                              (sess.studioLessonId && m.id === sess.studioLessonId)
                          );
                          const structureItem = getStructureItemByLessonCode(
                            sess.lessonCode,
                            contentStudioLessons
                          );
                          const canonicalUnitTitle = getCanonicalEmpowerUnitTitle(
                            cohort.levelId,
                            structureItem?.unitNumber || sess.unitNumber || 1,
                            sess.lessonCode
                          );
                          const customStaleUnitCheck = isStaleCrossLevelUnitTitle(
                            cohort.levelId,
                            structureItem?.unitNumber || customCopy?.unitNumber || sess.unitNumber || 1,
                            customCopy?.unitTitle,
                            sess.lessonCode
                          );
                          const masterStaleUnitCheck = isStaleCrossLevelUnitTitle(
                            cohort.levelId,
                            structureItem?.unitNumber || masterMatch?.unitNumber || sess.unitNumber || 1,
                            masterMatch?.unitTitle,
                            sess.lessonCode
                          );
                          const hasStaleUnitMismatch =
                            customStaleUnitCheck.isStale || masterStaleUnitCheck.isStale;

                          const activeBlocks =
                            customCopy && (customCopy.blocks || []).length > 0
                              ? customCopy.blocks
                              : masterMatch && masterMatch.status === 'published'
                                ? masterMatch.blocks || []
                                : [];
                          const matchingLegacyItems = allLessons.filter(
                            (li) =>
                              li.published &&
                              (sess.lessonCode && li.lessonCode
                                ? li.lessonCode.toUpperCase() === sess.lessonCode.toUpperCase()
                                : li.sessionId === sess.id ||
                                  (li.classId === cohort.id && !li.lessonCode))
                          );
                          const enrolledUids = cohort.studentIds || [];
                          const totalStudents = enrolledUids.length;
                          const studentFacingBlocks = activeBlocks.filter((b) => b.type !== 'teacher_note');
                          let visibleToCount = 0;
                          if (totalStudents > 0) {
                            visibleToCount = enrolledUids.filter((uid) => {
                              const hasVisibleBlock = studentFacingBlocks.some((b) =>
                                evaluateBlockVisibilityForStudent({ block: b, session: sess, studentUid: uid }).visible
                              );
                              const hasLegacy = matchingLegacyItems.some(
                                (li) => !li.assignedStudentIds || li.assignedStudentIds.length === 0 || li.assignedStudentIds.includes(uid)
                              );
                              const hasNote = Boolean(sess.lessonNotes?.trim());
                              return hasVisibleBlock || hasLegacy || hasNote;
                            }).length;
                          }
                          const isDiagOpen = diagSessionId === sess.id;
                          const diagReasons: string[] = [];
                          if (totalStudents === 0) diagReasons.push('No students enrolled in this class yet.');
                          if (studentFacingBlocks.length === 0 && matchingLegacyItems.length === 0 && !sess.lessonNotes?.trim()) {
                            diagReasons.push('No student-facing materials linked to this session yet.');
                          }
                          if (!customCopy && masterMatch && masterMatch.status !== 'published') {
                            diagReasons.push(`Master lesson is "${masterMatch.status}" (not published).`);
                          }
                          if (hasStaleUnitMismatch) {
                            diagReasons.push(
                              `Stale cross-level unit title detected (${
                                customStaleUnitCheck.isStale
                                  ? `Class copy has "${customCopy?.unitTitle}" from Level ${customStaleUnitCheck.staleFromLevel}`
                                  : `Master lesson has "${masterMatch?.unitTitle}" from Level ${masterStaleUnitCheck.staleFromLevel}`
                              } instead of "${canonicalUnitTitle}"). Student Portal automatically displays "${canonicalUnitTitle}". Click "Clean stale title" below to update Firestore.`
                            );
                          }
                          const hiddenBlocks = studentFacingBlocks.filter((b) =>
                            enrolledUids.length === 0
                              ? b.visibilityWindow === 'hidden'
                              : !enrolledUids.some((uid) =>
                                  evaluateBlockVisibilityForStudent({ block: b, session: sess, studentUid: uid }).visible
                                )
                          );
                          if (hiddenBlocks.length > 0) {
                            diagReasons.push(
                              `${hiddenBlocks.length} material block(s) hidden or scheduled for later (${hiddenBlocks
                                .map((b) => `${b.title}: ${b.visibilityWindow || 'always'}`)
                                .slice(0, 3)
                                .join(', ')}).`
                            );
                          }

                          return (
                            <>
                              {customCopy?.isCustomised ? (
                                <span className="rounded-md bg-[#FFF2EC] border border-[#8A1F31]/30 px-2 py-0.5 text-[10px] font-bold text-[#8A1F31]">
                                  Customised
                                </span>
                              ) : sess.lessonCode ? (
                                <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  Using master
                                </span>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setDiagSessionId(isDiagOpen ? null : sess.id)}
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold cursor-pointer transition ${
                                  visibleToCount > 0 && visibleToCount === totalStudents && !hasStaleUnitMismatch
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                    : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                                }`}
                                title="Why can't the student see this? Check student view & title sources"
                              >
                                {visibleToCount > 0 ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                                Visible to:{' '}
                                {totalStudents > 0 && visibleToCount === totalStudents
                                  ? `all ${totalStudents} student${totalStudents === 1 ? '' : 's'}`
                                  : `${visibleToCount} / ${totalStudents} student${totalStudents === 1 ? '' : 's'}`}
                              </button>
                              {isDiagOpen && (
                                <div className="w-full basis-full mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[11px] space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <strong className="text-[#1F1A1C]">
                                      Why can&apos;t the student see this? · Session #{idx + 1} ({sess.date} · {sess.lessonCode || 'Custom'})
                                    </strong>
                                    <button
                                      type="button"
                                      onClick={() => setDiagSessionId(null)}
                                      className="text-[10px] font-bold text-[#6E6468] hover:underline cursor-pointer"
                                    >
                                      Close
                                    </button>
                                  </div>

                                  {/* Title & Unit Title Source Diagnostics */}
                                  <div className="rounded-lg border border-black/10 bg-white p-2.5 space-y-1 text-[11px]">
                                    <div className="font-bold text-[#1F1A1C]">
                                      Lesson &amp; Unit Title Source Inspector ({sess.lessonCode || 'Session'})
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                                      <div className="rounded border border-black/10 bg-[#FCF8F7] p-2">
                                        <span className="text-[10px] font-bold uppercase text-[#6E6468]">
                                          1. Empower Structure (Canonical)
                                        </span>
                                        <p className="font-bold text-emerald-800 mt-0.5">
                                          {canonicalUnitTitle}
                                        </p>
                                        <p className="text-[#1F1A1C]/80 truncate">
                                          {structureItem
                                            ? `${structureItem.shortLessonCode}: ${structureItem.lessonName}`
                                            : sess.lessonTitle || sess.topic}
                                        </p>
                                      </div>
                                      <div className="rounded border border-black/10 bg-[#FCF8F7] p-2">
                                        <span className="text-[10px] font-bold uppercase text-[#6E6468]">
                                          2. Master Lesson (contentTree)
                                        </span>
                                        <p
                                          className={`font-bold mt-0.5 ${
                                            masterStaleUnitCheck.isStale
                                              ? 'text-red-700 line-through'
                                              : 'text-[#1F1A1C]'
                                          }`}
                                        >
                                          {masterMatch?.unitTitle || 'Not set (uses canonical)'}
                                        </p>
                                        <p className="text-[#1F1A1C]/80 truncate">
                                          {masterMatch?.title || 'No master override'}
                                        </p>
                                      </div>
                                      <div className="rounded border border-black/10 bg-[#FCF8F7] p-2">
                                        <span className="text-[10px] font-bold uppercase text-[#6E6468]">
                                          3. Class Copy (classLessons)
                                        </span>
                                        <p
                                          className={`font-bold mt-0.5 ${
                                            customStaleUnitCheck.isStale
                                              ? 'text-red-700 line-through'
                                              : 'text-[#8A1F31]'
                                          }`}
                                        >
                                          {customCopy?.unitTitle ||
                                            (customCopy ? canonicalUnitTitle : 'No class copy yet')}
                                        </p>
                                        <p className="text-[#1F1A1C]/80 truncate">
                                          {customCopy?.title || 'Uses canonical title'}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="pt-1 text-[11px] text-[#1F1A1C]/85 flex flex-wrap items-center justify-between gap-2">
                                      <span>
                                        <strong>Shown to students:</strong>{' '}
                                        <span className="font-bold text-[#8A1F31]">
                                          {customCopy && !customStaleUnitCheck.isStale && customCopy.unitTitle
                                            ? customCopy.unitTitle
                                            : canonicalUnitTitle}
                                        </span>{' '}
                                        ·{' '}
                                        <span className="font-semibold">
                                          {customCopy?.title ||
                                            (structureItem
                                              ? `${structureItem.shortLessonCode}: ${structureItem.lessonName}`
                                              : masterMatch?.title || sess.lessonTitle || sess.topic)}
                                        </span>{' '}
                                        ({customCopy ? 'Class copy priority — master duplicate ignored' : 'Master / Structure'})
                                      </span>
                                      {(hasStaleUnitMismatch || customCopy) && sess.lessonCode && (
                                        <button
                                          type="button"
                                          disabled={cleaningTitleSessionId === sess.id}
                                          onClick={async () => {
                                            if (!sess.lessonCode) return;
                                            setCleaningTitleSessionId(sess.id);
                                            try {
                                              const res = await cleanStaleLessonTitles({
                                                cohort,
                                                lessonCode: sess.lessonCode,
                                                classLesson: customCopy,
                                                masterLesson: masterMatch,
                                                actor: {
                                                  uid: actor.uid,
                                                  email: actor.email,
                                                  role: (actor.role as any) || 'owner',
                                                },
                                              });
                                              setStatusBanner(
                                                `Cleaned title for ${sess.lessonCode} to canonical "${res.canonicalUnitTitle}" ✓`
                                              );
                                              onUpdated?.();
                                            } finally {
                                              setCleaningTitleSessionId(null);
                                            }
                                          }}
                                          className="rounded-lg bg-amber-800 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-amber-900 cursor-pointer"
                                        >
                                          {cleaningTitleSessionId === sess.id
                                            ? 'Cleaning...'
                                            : 'Clean stale unit title'}
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <div className="text-[#1F1A1C]/80">
                                    Linked materials: <strong>{studentFacingBlocks.length}</strong> block(s)
                                    {matchingLegacyItems.length > 0 ? ` + ${matchingLegacyItems.length} legacy item(s)` : ''}
                                    {sess.lessonNotes?.trim() ? ' + session notes' : ''}.
                                  </div>
                                  {diagReasons.length === 0 ? (
                                    <p className="text-emerald-800 font-semibold">
                                      All enrolled students in this class can see this session&apos;s materials right now.
                                    </p>
                                  ) : (
                                    <ul className="list-disc pl-4 space-y-0.5 text-amber-950">
                                      {diagReasons.map((r, rIdx) => (
                                        <li key={rIdx}>{r}</li>
                                      ))}
                                    </ul>
                                  )}
                                  <div className="flex flex-wrap items-center gap-2 pt-1">
                                    {customCopy && hiddenBlocks.length > 0 && (
                                      <button
                                        type="button"
                                        disabled={fixingSessionId === sess.id}
                                        onClick={async () => {
                                          setFixingSessionId(sess.id);
                                          try {
                                            await saveClassLesson({
                                              classLesson: {
                                                ...customCopy,
                                                blocks: (customCopy.blocks || []).map((b) =>
                                                  b.type === 'teacher_note'
                                                    ? b
                                                    : { ...b, visibilityWindow: 'always', assignedStudentIds: [] }
                                                ),
                                                updatedByUid: actor.uid,
                                                updatedByName: actor.email || 'Teacher',
                                              },
                                              cohort,
                                              notifyStudents: false,
                                              actor,
                                            });
                                            setStatusBanner(
                                              `Made all materials in session #${idx + 1} visible immediately ✓`
                                            );
                                            onUpdated?.();
                                          } finally {
                                            setFixingSessionId(null);
                                          }
                                        }}
                                        className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 cursor-pointer"
                                      >
                                        {fixingSessionId === sess.id ? 'Updating...' : 'Make visible now'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setPrepareModalState({ session: sess, tab: 'edit' })}
                                      className="rounded-lg bg-[#8A1F31] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                                    >
                                      Open Prepare lesson
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPrepareModalState({ session: sess, tab: 'preview' })}
                                      className="rounded-lg border border-black/15 bg-white px-2.5 py-1 text-[11px] font-bold text-[#1F1A1C] cursor-pointer"
                                    >
                                      Preview as student
                                    </button>
                                  </div>
                                </div>
                              )}
                            </>
                          );
                        })()}
                        <SessionStatusControl
                          session={sess}
                          cohort={cohort}
                          attendance={attendance}
                          actor={{
                            uid: actor.uid,
                            email: actor.email,
                            displayName: actor.displayName || actor.email,
                            role: (actor.role as 'owner' | 'admin' | 'teacher') || 'owner',
                          }}
                          compact
                          onSessionUpdated={(updated) => {
                            setLocalSessionOverrides((prev) => ({ ...prev, [updated.id]: updated }));
                          }}
                          onUpdated={(updated, msg) => {
                            setLocalSessionOverrides((prev) => ({ ...prev, [updated.id]: updated }));
                            if (msg) setStatusBanner(msg);
                            onUpdated?.();
                          }}
                          onToast={(msg) => setStatusBanner(msg)}
                        />
                        <button
                          type="button"
                          onClick={() => setPickerSession(sess)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#8A1F31]/30 bg-[#FFF2EC] px-2.5 py-1 text-[11px] font-bold text-[#8A1F31] hover:bg-[#8A1F31] hover:text-white transition cursor-pointer"
                        >
                          <BookOpen className="h-3 w-3" />
                          Set lesson
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrepareModalState({ session: sess, tab: 'edit' })}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#8A1F31] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#701827] transition cursor-pointer"
                          title="Prepare & edit lesson blocks for this class session"
                        >
                          <FileEdit className="h-3 w-3" />
                          Prepare lesson
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrepareModalState({ session: sess, tab: 'preview' })}
                          className="inline-flex items-center gap-1 rounded-xl border border-black/15 bg-white px-2.5 py-1 text-[11px] font-bold text-[#1F1A1C] hover:bg-[#FFF2EC] transition cursor-pointer"
                          title="Preview lesson as a student in this class"
                        >
                          <Eye className="h-3 w-3" />
                          Preview as student
                        </button>
                        {isCancelled && (
                          <button
                            type="button"
                            onClick={async () => {
                              await rescheduleOrCancelSingleSession({
                                session: sess,
                                restoreScheduled: true,
                                actor,
                              });
                              setStatusBanner(`Restored session on ${sess.date} ✓`);
                              onUpdated?.();
                            }}
                            className="rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
                          >
                            Restore
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add Extra One-Off Session or Make-up Class */}
            <div className="rounded-xl border border-black/10 bg-[#FFF2EC]/50 p-3.5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#1F1A1C]">
                + Add one-off / make-up session:
              </span>
              <input
                type="date"
                value={extraDate}
                onChange={(e) => setExtraDate(e.target.value)}
                className="rounded-xl border border-black/15 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="time"
                value={extraTimeMmt}
                onChange={(e) => setExtraTimeMmt(e.target.value)}
                className="rounded-xl border border-black/15 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={extraTopic}
                onChange={(e) => setExtraTopic(e.target.value)}
                placeholder="Topic or lesson (can also click Set lesson after adding)"
                className="flex-1 min-w-[180px] rounded-xl border border-black/15 bg-white px-3 py-1.5 text-xs"
              />
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F1A1C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={extraIsMakeup}
                  onChange={(e) => setExtraIsMakeup(e.target.checked)}
                  className="accent-[#8A1F31]"
                />
                Make-up class
              </label>
              <button
                type="button"
                disabled={!extraDate || addingExtra}
                onClick={async () => {
                  if (!extraDate) return;
                  setAddingExtra(true);
                  try {
                    await addExtraOrMakeupSession({
                      cohort,
                      date: extraDate,
                      startTimeMmt: extraTimeMmt || scheduleTimeMmt,
                      durationMinutes,
                      isMakeup: extraIsMakeup,
                      assignment: {
                        kind: 'custom_topic',
                        topic:
                          extraTopic.trim() ||
                          (extraIsMakeup ? 'Make-up class' : 'Extra session'),
                      },
                      allLessons,
                      actor,
                    });
                    setExtraDate('');
                    setExtraTopic('');
                    setStatusBanner(
                      `Added ${extraIsMakeup ? 'make-up class' : 'extra session'} on ${extraDate} ✓`
                    );
                    onUpdated?.();
                  } finally {
                    setAddingExtra(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[#1B1B1F] px-3.5 py-2 text-xs font-bold text-white hover:bg-black disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {extraIsMakeup ? 'Add make-up class' : 'Add extra session'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-black/10 bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#1B1B1F] px-5 py-2 text-xs font-bold text-white hover:bg-black cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>

      <SessionSetLessonModal
        open={Boolean(pickerSession)}
        sessionLabel={
          pickerSession ? `${pickerSession.date} (${pickerSession.startTimeMmt} MMT)` : ''
        }
        defaultLevelId={cohort.levelId}
        initialAssignment={
          pickerSession
            ? {
                kind:
                  pickerSession.sessionKind ||
                  (pickerSession.lessonCode ? 'lesson' : 'custom_topic'),
                lessonCode: pickerSession.lessonCode,
                lessonLevelId: pickerSession.lessonLevelId,
                lessonTitle: pickerSession.lessonTitle,
                practiceSetId: pickerSession.practiceSetId,
                studioLessonId: pickerSession.studioLessonId,
                topic: pickerSession.topic,
                practiceReleaseMode:
                  pickerSession.practiceReleaseMode || 'follow_session_date',
              }
            : undefined
        }
        allLessons={allLessons}
        contentStudioLessons={contentStudioLessons}
        onClose={() => setPickerSession(null)}
        onSelect={async (assignment) => {
          if (!pickerSession) return;
          await assignLessonOrTopicToSession({
            session: pickerSession,
            cohort,
            assignment,
            allLessons,
            actor,
          });
          setStatusBanner(
            `Updated session ${pickerSession.date} -> ${assignment.lessonTitle || assignment.topic} ✓`
          );
          setReloadTick((t) => t + 1);
          onUpdated?.();
        }}
      />

      {prepareModalState && (
        <ClassLessonPrepareModal
          cohort={{
            ...cohort,
            classLessonMode,
            notifyStudentsOnLessonUpdate,
          }}
          session={prepareModalState.session}
          lessonCode={
            prepareModalState.session.lessonCode ||
            `S${String(prepareModalState.session.sessionNumber || 1).padStart(2, '0')}`
          }
          lessonTitle={
            prepareModalState.session.lessonTitle ||
            prepareModalState.session.topic ||
            `Session #${prepareModalState.session.sessionNumber || 1}`
          }
          masterLesson={
            contentStudioLessons.find(
              (m) =>
                (prepareModalState.session.lessonCode &&
                  (m.lessonCode === prepareModalState.session.lessonCode ||
                    m.id === prepareModalState.session.lessonCode)) ||
                (prepareModalState.session.studioLessonId &&
                  m.id === prepareModalState.session.studioLessonId)
            ) || null
          }
          existingClassLesson={
            (prepareModalState.session.lessonCode
              ? effectiveClassLessonsDocs.find(
                  (cl) =>
                    cl.classId === cohort.id &&
                    (cl.lessonCode || '').toUpperCase() ===
                      prepareModalState.session.lessonCode!.toUpperCase()
                )
              : effectiveClassLessonsDocs.find(
                  (cl) =>
                    cl.classId === cohort.id && cl.sessionId === prepareModalState.session.id
                )) || null
          }
          classStudents={classStudents}
          quizzes={allQuizzes}
          rubrics={rubrics}
          versionHistory={versionHistory}
          initialTab={prepareModalState.tab}
          actor={actor}
          onClose={() => setPrepareModalState(null)}
          onSaved={() => {
            setStatusBanner(
              `Prepared & synced lesson for session ${prepareModalState.session.date} live to Student Portal ✓`
            );
            setReloadTick((t) => t + 1);
            onUpdated?.();
          }}
        />
      )}
    </div>
  );
}
