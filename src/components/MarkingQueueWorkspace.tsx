import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileText,
  Mic,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  CommentBankItem,
  HomeworkAssignment,
  Quiz,
  QuizAttempt,
  RubricConfig,
  Submission,
  UserProfile,
} from '../types/hq';
import { getDefaultRubricForLevel } from '../utils/assessment';
import {
  buildUnifiedMarkingItems,
  clearMarkingDraft,
  formatReturnedBannerText,
  formatShortDateTime24,
  formatTime24Only,
  formatWaitingDuration,
  hasNonEmptyDraft,
  loadMarkingDrafts,
  MarkingDisplayStatus,
  MarkingDraftRecord,
  resolveMarkerDisplayName,
  saveMarkingDraft,
  subscribeMarkingDrafts,
  UnifiedMarkingItem,
} from '../utils/markingQueue';
import { isFirestoreAssetUrl, useResolvedAssetUrlMap } from '../utils/firestoreAssetStorage';
import { AiFeedbackAssistant } from './AiFeedbackAssistant';

interface MarkingQueueWorkspaceProps {
  submissions: Submission[];
  quizAttempts?: QuizAttempt[];
  classes?: ClassCohort[];
  users?: UserProfile[];
  quizzes?: Quiz[];
  homeworkList?: HomeworkAssignment[];
  rubrics: RubricConfig[];
  commentBank?: CommentBankItem[];
  actorUid?: string;
  actorName?: string;
  userTimeZone?: string;
  initialStudentId?: string | null;
  initialItemId?: string | null;
  onClearStudentFilter?: () => void;
  isLoading?: boolean;
  loadError?: boolean;
  serverConfirmed?: boolean;
  onRetryLoad?: () => void;
  hasMoreToMark?: boolean;
  loadingMoreToMark?: boolean;
  onLoadMoreToMark?: () => void;
  hasMoreReturned?: boolean;
  loadingMoreReturned?: boolean;
  onLoadMoreReturned?: () => void;
  onApproveGrade: (params: {
    submission: Submission;
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
    isEdit?: boolean;
  }) => Promise<void>;
  onApproveAttemptReview?: (params: {
    attempt: QuizAttempt;
    className?: string;
    rubricType?: 'writing' | 'speaking';
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
    isEdit?: boolean;
  }) => Promise<void>;
}

function formatAudioSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const rounded = Math.round(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

const AudioPlayerWithLength: React.FC<{ src: string; label?: string }> = ({ src, label }) => {
  const [durationSec, setDurationSec] = useState<number>(0);
  const lengthLabel = formatAudioSeconds(durationSec);

  return (
    <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] inline-flex items-center gap-1.5">
          <Mic className="w-3.5 h-3.5 text-[#8A1F31]" />
          {label || 'Voice recording'}
        </span>
        <span className="text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
          {lengthLabel ? `Length ${lengthLabel}` : 'Audio'}
        </span>
      </div>
      <audio
        controls
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDurationSec(d);
        }}
        className="w-full"
      />
    </div>
  );
};

export const MarkingQueueWorkspace: React.FC<MarkingQueueWorkspaceProps> = ({
  submissions,
  quizAttempts = [],
  classes = [],
  users = [],
  quizzes = [],
  homeworkList = [],
  rubrics,
  commentBank = [],
  actorUid,
  actorName,
  userTimeZone,
  initialStudentId = null,
  initialItemId = null,
  onClearStudentFilter,
  isLoading = false,
  loadError = false,
  serverConfirmed = true,
  onRetryLoad,
  hasMoreToMark = false,
  loadingMoreToMark = false,
  onLoadMoreToMark,
  hasMoreReturned = false,
  loadingMoreReturned = false,
  onLoadMoreReturned,
  onApproveGrade,
  onApproveAttemptReview,
}) => {
  const [activeTab, setActiveTab] = useState<MarkingDisplayStatus>('to_mark');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [studentFilter, setStudentFilter] = useState<string>(initialStudentId || 'ALL');
  const [skillFilter, setSkillFilter] = useState<'ALL' | 'writing' | 'speaking'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showTestWork, setShowTestWork] = useState(false);

  // Mobile detail view toggle
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(Boolean(initialItemId));
  const [selectedId, setSelectedId] = useState<string | null>(initialItemId || null);
  // Keeps the currently edited item on screen when auto-save moves its status between To mark <-> Draft
  const [pinnedEditingId, setPinnedEditingId] = useState<string | null>(null);
  const [collapsedStudents, setCollapsedStudents] = useState<Record<string, boolean>>({});

  // Device-local drafts (never visible to students)
  const [draftsMap, setDraftsMap] = useState<Record<string, MarkingDraftRecord>>(() =>
    loadMarkingDrafts(actorUid)
  );

  // Active item form state — ALL rubric scores start EMPTY (`undefined`)
  const [rubricScores, setRubricScores] = useState<Record<string, number | undefined>>({});
  const [feedbackText, setFeedbackText] = useState('');
  const [draftSavedAtIso, setDraftSavedAtIso] = useState<string | null>(null);
  const [isEditingReturned, setIsEditingReturned] = useState(false);
  const [confirmNoFeedback, setConfirmNoFeedback] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const hydratedItemIdRef = useRef<string | null>(null);
  const userTouchedRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);

  // Keep drafts synced across tabs/portals
  useEffect(() => {
    setDraftsMap(loadMarkingDrafts(actorUid));
    return subscribeMarkingDrafts(() => {
      setDraftsMap(loadMarkingDrafts(actorUid));
    });
  }, [actorUid]);

  // Sync external initial filters (e.g. clicking "Open Marking Queue" from Student Activity)
  useEffect(() => {
    if (initialStudentId) {
      setStudentFilter(initialStudentId);
      setActiveTab('to_mark');
    } else {
      setStudentFilter('ALL');
    }
  }, [initialStudentId]);

  useEffect(() => {
    if (initialItemId) {
      setSelectedId(initialItemId);
      setMobileShowDetail(true);
    }
  }, [initialItemId]);

  const extraStaffUids = useMemo(() => (actorUid ? [actorUid] : []), [actorUid]);

  // Build full unified list (including test work so we know test work count, then hide by default)
  const allUnifiedItems = useMemo(
    () =>
      buildUnifiedMarkingItems({
        submissions,
        quizAttempts,
        classes,
        users,
        quizzes,
        homeworkList,
        drafts: draftsMap,
        includeTestWork: true,
        extraStaffUids,
      }),
    [submissions, quizAttempts, classes, users, quizzes, homeworkList, draftsMap, extraStaffUids]
  );

  const testWorkCount = useMemo(
    () => allUnifiedItems.filter((item) => item.isTestWork).length,
    [allUnifiedItems]
  );

  // Tab counts NEVER include test work (Rule 4: "Hide it by default, do not count it")
  const tabCounts = useMemo(() => {
    let toMark = 0;
    let drafts = 0;
    let returned = 0;
    allUnifiedItems.forEach((item) => {
      if (item.isTestWork) return;
      if (item.displayStatus === 'to_mark') toMark += 1;
      else if (item.displayStatus === 'draft') drafts += 1;
      else returned += 1;
    });
    return { toMark, drafts, returned };
  }, [allUnifiedItems]);

  // Items visible under the current test-work setting
  const visibleBaseItems = useMemo(
    () => (showTestWork ? allUnifiedItems : allUnifiedItems.filter((item) => !item.isTestWork)),
    [allUnifiedItems, showTestWork]
  );

  // Filter options derived from visible items + classes
  const classOptions = useMemo(() => {
    const map = new Map<string, string>();
    classes.forEach((c) => {
      if (c.id && c.name) map.set(c.id, c.name);
    });
    visibleBaseItems.forEach((item) => {
      const key = item.classId || item.className;
      if (key && !map.has(key)) map.set(key, item.className || 'Class');
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [classes, visibleBaseItems]);

  const studentOptions = useMemo(() => {
    const map = new Map<string, string>();
    visibleBaseItems.forEach((item) => {
      if (item.studentId && !map.has(item.studentId)) {
        map.set(item.studentId, item.studentName);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [visibleBaseItems]);

  // Apply tab + 4 filters (Class, Student, Writing/Speaking, Search)
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleBaseItems.filter((item) => {
      const isPinnedActiveItem =
        pinnedEditingId !== null &&
        item.id === pinnedEditingId &&
        ((activeTab === 'to_mark' && item.displayStatus === 'draft') ||
          (activeTab === 'draft' && item.displayStatus === 'to_mark'));
      if (item.displayStatus !== activeTab && !isPinnedActiveItem) return false;
      if (classFilter !== 'ALL' && item.classId !== classFilter && item.className !== classFilter) {
        return false;
      }
      if (studentFilter !== 'ALL' && item.studentId !== studentFilter) {
        return false;
      }
      if (skillFilter !== 'ALL' && item.rubricType !== skillFilter) {
        return false;
      }
      if (q) {
        const hay = [
          item.studentName,
          item.className,
          item.shortLessonName,
          item.title,
          item.lessonCode || '',
          item.contentText || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Oldest first for To mark & Drafts; newest returned first for Returned
    return [...list].sort((a, b) => {
      if (activeTab === 'returned') {
        return (b.gradedAt || b.submittedAt || '').localeCompare(a.gradedAt || a.submittedAt || '');
      }
      return a.submittedAtMs - b.submittedAtMs;
    });
  }, [visibleBaseItems, activeTab, pinnedEditingId, classFilter, studentFilter, skillFilter, searchQuery]);

  // Group filtered items by student (ordered by oldest waiting item in each group)
  const studentGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        studentId: string;
        studentName: string;
        className: string;
        items: UnifiedMarkingItem[];
        oldestMs: number;
      }
    >();

    filteredItems.forEach((item) => {
      const existing = map.get(item.studentId);
      if (existing) {
        existing.items.push(item);
        if (item.submittedAtMs > 0 && (existing.oldestMs === 0 || item.submittedAtMs < existing.oldestMs)) {
          existing.oldestMs = item.submittedAtMs;
        }
      } else {
        map.set(item.studentId, {
          studentId: item.studentId,
          studentName: item.studentName,
          className: item.className,
          items: [item],
          oldestMs: item.submittedAtMs,
        });
      }
    });

    const groups = Array.from(map.values());
    if (activeTab === 'returned') {
      return groups;
    }
    return groups.sort((a, b) => a.oldestMs - b.oldestMs);
  }, [filteredItems, activeTab]);

  // Flat ordered list matching the visual order of the grouped list (for Previous / Next & Item X of Y)
  const flatOrderedItems = useMemo(
    () => studentGroups.flatMap((g) => g.items),
    [studentGroups]
  );

  const activeIndex = useMemo(() => {
    if (flatOrderedItems.length === 0) return -1;
    const idx = flatOrderedItems.findIndex((item) => item.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [flatOrderedItems, selectedId]);

  const activeItem: UnifiedMarkingItem | null =
    activeIndex >= 0 ? flatOrderedItems[activeIndex] : null;

  // Resolve Firestore chunked asset URLs ONLY for the currently opened item (quota-safe)
  const assetUrlsToResolve = useMemo(() => {
    const urls: string[] = [];
    if (activeItem?.linkUrl) urls.push(activeItem.linkUrl);
    if (activeItem?.reviewAnswers) {
      activeItem.reviewAnswers.forEach((ans) => {
        const raw = (ans.userAnswer || '').trim();
        if (raw.startsWith('https://') || isFirestoreAssetUrl(raw)) {
          urls.push(raw);
        }
      });
    }
    return urls;
  }, [activeItem]);
  const resolvedAssetUrls = useResolvedAssetUrlMap(assetUrlsToResolve);

  const activeRubric = useMemo(() => {
    if (!activeItem) return getDefaultRubricForLevel('B2');
    return (
      rubrics.find((r) => r.levelId === activeItem.levelId) ||
      getDefaultRubricForLevel(activeItem.levelId)
    );
  }, [activeItem, rubrics]);

  const activeCriteria = useMemo(() => {
    if (!activeItem) return activeRubric.writingCriteria;
    const isSpeaking =
      activeItem.rubricType === 'speaking' || activeItem.assessmentType === 'Speaking';
    return isSpeaking ? activeRubric.speakingCriteria : activeRubric.writingCriteria;
  }, [activeItem, activeRubric]);

  const maxRubricPoints = useMemo(
    () => activeCriteria.reduce((sum, c) => sum + c.maxPoints, 0) || 20,
    [activeCriteria]
  );

  // Hydrate active item when selection changes — NEVER pre-fill unmarked scores!
  useEffect(() => {
    if (!activeItem) {
      hydratedItemIdRef.current = null;
      return;
    }
    if (hydratedItemIdRef.current === activeItem.id) return;
    hydratedItemIdRef.current = activeItem.id;
    userTouchedRef.current = false;
    setConfirmNoFeedback(false);
    setSaveErrorMsg(null);
    setIsEditingReturned(false);

    if (activeItem.displayStatus === 'returned') {
      // Returned items display their saved returned scores (read-only until "Edit mark" is clicked)
      const returnedScores: Record<string, number | undefined> = {};
      activeCriteria.forEach((c) => {
        if (activeItem.rubricScores && typeof activeItem.rubricScores[c.key] === 'number') {
          returnedScores[c.key] = activeItem.rubricScores[c.key];
        } else {
          returnedScores[c.key] = undefined;
        }
      });
      setRubricScores(returnedScores);
      setFeedbackText(activeItem.approvedFeedback || '');
      setDraftSavedAtIso(null);
    } else if (activeItem.draft) {
      // Saved Draft: restore teacher's own saved scores & feedback ONLY
      const draftScores: Record<string, number | undefined> = {};
      activeCriteria.forEach((c) => {
        if (typeof activeItem.draft?.rubricScores?.[c.key] === 'number') {
          draftScores[c.key] = activeItem.draft.rubricScores[c.key];
        } else {
          draftScores[c.key] = undefined;
        }
      });
      setRubricScores(draftScores);
      setFeedbackText(activeItem.draft.feedback || '');
      setDraftSavedAtIso(activeItem.draft.savedAt || null);
    } else {
      // Unmarked ("To mark"): ALL rubric scores MUST start EMPTY! Never select suggested scores!
      const emptyScores: Record<string, number | undefined> = {};
      activeCriteria.forEach((c) => {
        emptyScores[c.key] = undefined;
      });
      setRubricScores(emptyScores);
      setFeedbackText('');
      setDraftSavedAtIso(null);
    }
  }, [activeItem, activeCriteria]);

  // Helper to extract only numeric scores selected by teacher
  const cleanNumericScores = useMemo(() => {
    const out: Record<string, number> = {};
    activeCriteria.forEach((c) => {
      const val = rubricScores[c.key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[c.key] = val;
      }
    });
    return out;
  }, [activeCriteria, rubricScores]);

  const allCriteriaScored = useMemo(
    () =>
      activeCriteria.length > 0 &&
      activeCriteria.every((c) => typeof rubricScores[c.key] === 'number'),
    [activeCriteria, rubricScores]
  );

  const totalScore = useMemo(() => {
    if (!allCriteriaScored) return null;
    return activeCriteria.reduce((sum, c) => sum + (rubricScores[c.key] ?? 0), 0);
  }, [allCriteriaScored, activeCriteria, rubricScores]);

  // Auto-save draft for unmarked / draft items after teacher touches a score or feedback
  useEffect(() => {
    if (!activeItem || activeItem.displayStatus === 'returned' || !userTouchedRef.current) {
      return;
    }
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      const draftPayload: MarkingDraftRecord = {
        rubricScores: cleanNumericScores,
        feedback: feedbackText,
        savedAt: nowIso,
        savedByUid: actorUid,
        savedByName: actorName,
      };
      if (hasNonEmptyDraft(draftPayload)) {
        setPinnedEditingId(activeItem.id);
        setSelectedId(activeItem.id);
        const nextMap = saveMarkingDraft(activeItem.id, draftPayload, actorUid);
        setDraftsMap(nextMap);
        setDraftSavedAtIso(nowIso);
      } else {
        setPinnedEditingId(activeItem.id);
        setSelectedId(activeItem.id);
        const nextMap = clearMarkingDraft(activeItem.id, actorUid);
        setDraftsMap(nextMap);
        setDraftSavedAtIso(null);
      }
    }, 650);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [activeItem, cleanNumericScores, feedbackText, actorUid, actorName]);

  const handleSelectItem = (item: UnifiedMarkingItem) => {
    if (item.id !== pinnedEditingId) {
      setPinnedEditingId(null);
    }
    setSelectedId(item.id);
    setMobileShowDetail(true);
    setConfirmNoFeedback(false);
    setSaveErrorMsg(null);
    rightPaneRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateOffset = (delta: number) => {
    if (flatOrderedItems.length === 0 || activeIndex < 0) return;
    const nextIdx = activeIndex + delta;
    if (nextIdx >= 0 && nextIdx < flatOrderedItems.length) {
      handleSelectItem(flatOrderedItems[nextIdx]);
    }
  };

  const handleManualSaveDraft = () => {
    if (!activeItem || activeItem.displayStatus === 'returned') return;
    const nowIso = new Date().toISOString();
    const draftPayload: MarkingDraftRecord = {
      rubricScores: cleanNumericScores,
      feedback: feedbackText,
      savedAt: nowIso,
      savedByUid: actorUid,
      savedByName: actorName,
    };
    if (!hasNonEmptyDraft(draftPayload)) {
      setStatusToast('Select at least one score or write a note to save a draft.');
      return;
    }
    setPinnedEditingId(activeItem.id);
    setSelectedId(activeItem.id);
    const nextMap = saveMarkingDraft(activeItem.id, draftPayload, actorUid);
    setDraftsMap(nextMap);
    setDraftSavedAtIso(nowIso);
    userTouchedRef.current = false;
    setStatusToast(`Draft saved ${formatTime24Only(nowIso, userTimeZone)}`);
  };

  const executeReturnToStudent = async () => {
    if (!activeItem || !allCriteriaScored || totalScore === null) return;
    setSaving(true);
    setSaveErrorMsg(null);
    setConfirmNoFeedback(false);

    const isEdit = activeItem.displayStatus === 'returned';
    // Capture next item in current list BEFORE removing this item from To mark / Drafts
    const nextCandidateId =
      !isEdit && flatOrderedItems.length > 1
        ? flatOrderedItems[activeIndex + 1]?.id || flatOrderedItems[activeIndex - 1]?.id || null
        : activeItem.id;

    try {
      const cleanFb = feedbackText.trim();
      if (activeItem.kind === 'submission' && activeItem.submission) {
        await onApproveGrade({
          submission: activeItem.submission,
          rubricScores: cleanNumericScores,
          score: totalScore,
          maxScore: maxRubricPoints,
          approvedFeedback: cleanFb,
          isEdit,
        });
      } else if (activeItem.kind === 'quiz_attempt' && activeItem.attempt && onApproveAttemptReview) {
        await onApproveAttemptReview({
          attempt: activeItem.attempt,
          className: activeItem.className,
          rubricType: activeItem.rubricType,
          rubricScores: cleanNumericScores,
          score: totalScore,
          maxScore: maxRubricPoints,
          approvedFeedback: cleanFb,
          isEdit,
        });
      }

      if (isEdit) {
        setIsEditingReturned(false);
        setStatusToast('Updated');
      } else {
        // Clear any local drafts for this item (and its duplicate-save IDs)
        let nextDrafts = draftsMap;
        activeItem.duplicateIds.forEach((dupId) => {
          nextDrafts = clearMarkingDraft(dupId, actorUid);
        });
        setDraftsMap(nextDrafts);
        userTouchedRef.current = false;
        hydratedItemIdRef.current = null;
        setPinnedEditingId(null);
        setStatusToast(`Returned to ${activeItem.studentName}`);
        setSelectedId(nextCandidateId);
        if (!nextCandidateId) {
          setMobileShowDetail(false);
        }
      }
    } catch {
      setSaveErrorMsg('Could not save right now. Your draft is still on this device.');
    } finally {
      setSaving(false);
    }
  };

  const handleReturnButtonClick = () => {
    if (!activeItem || !allCriteriaScored || totalScore === null) return;
    if (!feedbackText.trim() && !confirmNoFeedback) {
      setConfirmNoFeedback(true);
      return;
    }
    void executeReturnToStudent();
  };

  const toggleStudentGroup = (studentId: string) => {
    setCollapsedStudents((prev) => ({ ...prev, [studentId]: !prev[studentId] }));
  };

  const renderStatusText = (item: UnifiedMarkingItem, size: 'sm' | 'lg' = 'sm') => {
    if (item.displayStatus === 'returned') {
      const teacherName =
        item.markedByName ||
        resolveMarkerDisplayName(item.markedBy, users, actorName || 'Teacher');
      const fullStamp = formatReturnedBannerText({
        gradedAt: item.gradedAt,
        submittedAt: item.submittedAt,
        score: item.score,
        maxScore: item.maxScore,
        teacherName,
        timeZone: userTimeZone,
      });
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-semibold text-[#1F6A41] dark:text-[#7BE0A8] ${
            size === 'lg' ? 'text-sm' : 'text-xs'
          }`}
        >
          <CheckCircle2 className={size === 'lg' ? 'w-4 h-4 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
          <span>{size === 'lg' ? fullStamp : 'Returned'}</span>
        </span>
      );
    }
    if (item.displayStatus === 'draft') {
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-semibold text-[#57534E] dark:text-[#B5ACB0] ${
            size === 'lg' ? 'text-sm' : 'text-xs'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-[#78716C] shrink-0" aria-hidden="true" />
          <span>Draft</span>
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1.5 font-semibold text-[#9A5B13] dark:text-[#F0B45A] ${
          size === 'lg' ? 'text-sm' : 'text-xs'
        }`}
      >
        <span className="w-2 h-2 rounded-full bg-[#D97706] shrink-0" aria-hidden="true" />
        <span>To mark</span>
      </span>
    );
  };

  const activeTabGroupCountLabel = (count: number) => {
    if (activeTab === 'to_mark') return `${count} to mark`;
    if (activeTab === 'draft') return `${count} ${count === 1 ? 'draft' : 'drafts'}`;
    return `${count} returned`;
  };

  const canLoadMoreForActiveTab =
    activeTab === 'returned' ? hasMoreReturned && Boolean(onLoadMoreReturned) : hasMoreToMark && Boolean(onLoadMoreToMark);
  const loadingMoreForActiveTab =
    activeTab === 'returned' ? loadingMoreReturned : loadingMoreToMark;
  const triggerLoadMoreForActiveTab =
    activeTab === 'returned' ? onLoadMoreReturned : onLoadMoreToMark;

  const isReadOnly = activeItem?.displayStatus === 'returned' && !isEditingReturned;

  return (
    <div className="space-y-4">
      {/* Top Tabs Bar + Show Test Work Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-3">
        <div
          role="tablist"
          aria-label="Marking Queue status tabs"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5EEEC] dark:bg-[#231D20]"
        >
          {(
            [
              { id: 'to_mark', label: 'To mark', count: tabCounts.toMark },
              { id: 'draft', label: 'Drafts', count: tabCounts.drafts },
              { id: 'returned', label: 'Returned', count: tabCounts.returned },
            ] as const
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => {
                  setActiveTab(tab.id);
                  setPinnedEditingId(null);
                  setSelectedId(null);
                  setMobileShowDetail(false);
                  setConfirmNoFeedback(false);
                }}
                className={`min-h-[38px] px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer tabular-nums ${
                  selected
                    ? 'bg-white dark:bg-[#161215] text-[#1F1A1C] dark:text-[#F4EDEF] shadow-xs font-semibold'
                    : 'text-[#6E6468] dark:text-[#A89CA0] hover:text-[#1F1A1C] dark:hover:text-[#F4EDEF]'
                }`}
              >
                {tab.label} ({loadError && !serverConfirmed && tab.count === 0 ? '—' : tab.count})
              </button>
            );
          })}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-[#6E6468] dark:text-[#A89CA0] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showTestWork}
            onChange={(e) => setShowTestWork(e.target.checked)}
            className="w-4 h-4 accent-[#8A1F31] rounded cursor-pointer"
          />
          <span>
            Show test work{testWorkCount > 0 ? ` (${testWorkCount})` : ''}
          </span>
        </label>
      </div>

      {/* Filters: ONLY Class, Student, Writing/Speaking, and Search */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <select
          value={classFilter}
          onChange={(e) => {
            setClassFilter(e.target.value);
            setSelectedId(null);
          }}
          aria-label="Filter by class"
          className="hq-input text-xs lg:col-span-3"
        >
          <option value="ALL">All classes</option>
          {classOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={studentFilter}
          onChange={(e) => {
            setStudentFilter(e.target.value);
            setSelectedId(null);
            if (e.target.value === 'ALL') onClearStudentFilter?.();
          }}
          aria-label="Filter by student"
          className="hq-input text-xs lg:col-span-3"
        >
          <option value="ALL">All students</option>
          {studentOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={skillFilter}
          onChange={(e) => {
            setSkillFilter(e.target.value as 'ALL' | 'writing' | 'speaking');
            setSelectedId(null);
          }}
          aria-label="Filter by Writing or Speaking"
          className="hq-input text-xs lg:col-span-2"
        >
          <option value="ALL">Writing &amp; Speaking</option>
          <option value="writing">Writing</option>
          <option value="speaking">Speaking</option>
        </select>

        <div className="relative lg:col-span-4">
          <Search className="w-3.5 h-3.5 text-[#6E6468] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student or lesson..."
            className="hq-input pl-8 pr-8 text-xs w-full"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Action Confirmation Toast */}
      {statusToast && (
        <div
          role="status"
          className="rounded-xl border border-[#2E8B57]/35 bg-[#E8F5EE] dark:bg-[#192B21] px-4 py-2.5 text-xs sm:text-sm font-medium text-[#1F6A41] dark:text-[#7BE0A8] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusToast}
          </span>
          <button
            type="button"
            onClick={() => setStatusToast(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Load Failure State — NEVER show 0 or "All done" unless server confirmed */}
      {loadError && !serverConfirmed && flatOrderedItems.length === 0 ? (
        <div className="hq-card p-8 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-[#9A5B13] mx-auto" />
          <p className="font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
            We can&apos;t load this right now. Your data is safe.
          </p>
          {onRetryLoad && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="hq-btn-secondary text-xs inline-flex items-center gap-1.5 mx-auto cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try again
            </button>
          )}
        </div>
      ) : isLoading && flatOrderedItems.length === 0 ? (
        /* Loading Skeleton Rows */
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4 space-y-2.5">
            {[0, 1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="hq-card p-4 space-y-2 animate-pulse"
              >
                <div className="h-3.5 w-2/5 rounded bg-[#EFE5E3] dark:bg-[#2E272B]" />
                <div className="h-3 w-4/5 rounded bg-[#F5EEEC] dark:bg-[#262024]" />
                <div className="h-2.5 w-1/2 rounded bg-[#F5EEEC] dark:bg-[#262024]" />
              </div>
            ))}
          </div>
          <div className="hidden md:block md:col-span-8 hq-card p-6 space-y-4 animate-pulse">
            <div className="h-5 w-1/2 rounded bg-[#EFE5E3] dark:bg-[#2E272B]" />
            <div className="h-24 w-full rounded-xl bg-[#F5EEEC] dark:bg-[#262024]" />
            <div className="grid grid-cols-2 gap-3">
              <div className="h-20 rounded-xl bg-[#F5EEEC] dark:bg-[#262024]" />
              <div className="h-20 rounded-xl bg-[#F5EEEC] dark:bg-[#262024]" />
            </div>
          </div>
        </div>
      ) : flatOrderedItems.length === 0 ? (
        /* Confirmed Empty State */
        <div className="hq-card p-10 text-center space-y-2">
          <CheckCircle2 className="w-9 h-9 text-[#1F6A41] mx-auto" />
          <p className="font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
            {activeTab === 'to_mark'
              ? 'Nothing to mark right now'
              : activeTab === 'draft'
                ? 'No saved drafts'
                : 'No returned items found'}
          </p>
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
            {studentFilter !== 'ALL' || classFilter !== 'ALL' || skillFilter !== 'ALL' || searchQuery
              ? 'Try clearing one of your filters above.'
              : activeTab === 'to_mark' && testWorkCount > 0 && !showTestWork
                ? `${testWorkCount} staff test item${testWorkCount === 1 ? '' : 's'} hidden.`
                : 'New student writing and speaking work will appear here.'}
          </p>
          {canLoadMoreForActiveTab && (
            <button
              type="button"
              onClick={triggerLoadMoreForActiveTab}
              disabled={loadingMoreForActiveTab}
              className="hq-btn-secondary text-xs mt-2 cursor-pointer"
            >
              {loadingMoreForActiveTab ? 'Loading...' : 'Load more (25)'}
            </button>
          )}
        </div>
      ) : (
        /* Split Layout: iPad & Laptop (35% left / 65% right, independent scroll); Phone (list -> detail with Back) */
        <div className="flex flex-col md:flex-row gap-4 md:h-[calc(100vh-230px)] md:min-h-[580px]">
          {/* LEFT SIDE: Grouped Student List (~35% width) */}
          <div
            className={`${
              mobileShowDetail ? 'hidden md:flex' : 'flex'
            } flex-col md:w-[36%] lg:w-[35%] shrink-0 hq-card overflow-hidden`}
          >
            <div className="flex-1 overflow-y-auto divide-y divide-[#EFE5E3] dark:divide-[#2E272B]">
              {studentGroups.map((group) => {
                const isCollapsed = Boolean(collapsedStudents[group.studentId]);
                return (
                  <div key={group.studentId}>
                    {/* Student Group Header */}
                    <button
                      type="button"
                      onClick={() => toggleStudentGroup(group.studentId)}
                      className="w-full px-4 py-3 bg-[#FCF8F7] dark:bg-[#191518] hover:bg-[#F6EEEC] dark:hover:bg-[#221C20] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                          {group.studentName}
                        </div>
                        <div className="text-xs text-[#6E6468] dark:text-[#A89CA0] truncate">
                          {group.className} · {activeTabGroupCountLabel(group.items.length)}
                        </div>
                      </div>
                      {isCollapsed ? (
                        <ChevronDown className="w-4 h-4 text-[#6E6468] shrink-0" />
                      ) : (
                        <ChevronUp className="w-4 h-4 text-[#6E6468] shrink-0" />
                      )}
                    </button>

                    {/* Compact Rows */}
                    {!isCollapsed && (
                      <div className="divide-y divide-[#F3EAE8] dark:divide-[#272125]">
                        {group.items.map((item) => {
                          const isSelected = activeItem?.id === item.id;
                          const isSpeaking = item.rubricType === 'speaking';
                          const waitInfo = formatWaitingDuration(item.submittedAt);
                          const highlightOverdue =
                            item.displayStatus !== 'returned' && waitInfo.isOverdue3Days;

                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleSelectItem(item)}
                              className={`w-full text-left px-4 py-3 transition-colors cursor-pointer border-l-[3px] ${
                                isSelected
                                  ? 'bg-[#FFF2EC] dark:bg-[#2B1A20] border-l-[#8A1F31]'
                                  : highlightOverdue
                                    ? 'bg-[#FFFDF9] dark:bg-[#211A16] border-l-[#D97706] hover:bg-[#FFF6EB] dark:hover:bg-[#281F1A]'
                                    : 'bg-white dark:bg-[#1F1A1D] border-l-transparent hover:bg-[#FAF6F5] dark:hover:bg-[#252023]'
                              }`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <span className="mt-0.5 text-[#6E6468] dark:text-[#A89CA0] shrink-0">
                                  {isSpeaking ? (
                                    <Mic className="w-4 h-4" aria-label="Speaking" />
                                  ) : (
                                    <FileText className="w-4 h-4" aria-label="Writing" />
                                  )}
                                </span>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="text-[13px] font-medium text-[#1F1A1C] dark:text-[#F4EDEF] leading-snug line-clamp-2">
                                    {item.shortLessonName}
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
                                    <span
                                      className={
                                        highlightOverdue
                                          ? 'font-semibold text-[#9A5B13] dark:text-[#F0B45A]'
                                          : 'text-[#6E6468] dark:text-[#A89CA0]'
                                      }
                                    >
                                      {item.displayStatus === 'returned'
                                        ? `Returned ${formatShortDateTime24(item.gradedAt || item.submittedAt, userTimeZone)}`
                                        : waitInfo.label}
                                      {item.duplicateSaveCount > 1 ? ` · ${item.duplicateSaveCount} saves` : ''}
                                      {item.totalAttemptsForTask && item.totalAttemptsForTask > 1 && item.attemptNumber
                                        ? ` · Attempt ${item.attemptNumber}`
                                        : ''}
                                      {item.isTestWork ? ' · Test work' : ''}
                                    </span>
                                    {renderStatusText(item, 'sm')}
                                  </div>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {canLoadMoreForActiveTab && (
                <div className="p-3 text-center bg-[#FCF8F7] dark:bg-[#191518]">
                  <button
                    type="button"
                    onClick={triggerLoadMoreForActiveTab}
                    disabled={loadingMoreForActiveTab}
                    className="hq-btn-secondary text-xs w-full justify-center cursor-pointer"
                  >
                    {loadingMoreForActiveTab ? 'Loading...' : 'Load more (25)'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT SIDE: Mark One Item (scrollable body + fixed bottom action bar) */}
          {activeItem && (
            <div
              className={`${
                mobileShowDetail ? 'flex' : 'hidden md:flex'
              } flex-1 min-w-0 flex-col hq-card overflow-hidden`}
            >
              {/* Navigation Strip: Back (phone) + Item X of Y + Previous / Next */}
              <div className="px-4 sm:px-6 py-3 border-b border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowDetail(false)}
                    className="md:hidden inline-flex items-center gap-1 text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F] min-h-[36px] pr-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back
                  </button>
                  <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                    Item {activeIndex + 1} of {flatOrderedItems.length}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleNavigateOffset(-1)}
                    disabled={activeIndex <= 0}
                    className="min-h-[36px] px-2.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigateOffset(1)}
                    disabled={activeIndex >= flatOrderedItems.length - 1}
                    className="min-h-[36px] px-2.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Marking Body (strict order a -> e) */}
              <div ref={rightPaneRef} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
                {/* (a) Student, lesson, date submitted, and large status label */}
                <div className="space-y-2 pb-4 border-b border-[#EFE5E3] dark:border-[#2E272B]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                        {activeItem.studentName} · {activeItem.className}
                        {activeItem.isTestWork ? ' · Test work' : ''}
                      </p>
                      <h3 className="font-heading text-lg sm:text-xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] break-words">
                        {activeItem.shortLessonName}
                      </h3>
                      <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                        Submitted {formatShortDateTime24(activeItem.submittedAt, userTimeZone)}
                        {activeItem.lessonCode ? ` · ${activeItem.lessonCode}` : ''}
                        {activeItem.rubricType === 'speaking' && activeItem.isOptional
                          ? ' · Speaking (optional)'
                          : ` · ${activeItem.rubricType === 'speaking' ? 'Speaking' : 'Writing'}`}
                        {activeItem.totalAttemptsForTask && activeItem.totalAttemptsForTask > 1 && activeItem.attemptNumber
                          ? ` · Attempt ${activeItem.attemptNumber} of ${activeItem.totalAttemptsForTask}`
                          : ''}
                        {activeItem.duplicateSaveCount > 1
                          ? ` · ${activeItem.duplicateSaveCount} saves`
                          : ''}
                      </p>
                    </div>

                    {/* Large Status Label */}
                    <div
                      className={`px-3.5 py-2 rounded-xl border shrink-0 ${
                        activeItem.displayStatus === 'returned'
                          ? 'border-[#2E8B57]/35 bg-[#E8F5EE] dark:bg-[#192B21]'
                          : activeItem.displayStatus === 'draft'
                            ? 'border-[#D6D3D1] dark:border-[#3A3538] bg-[#F5F5F4] dark:bg-[#262225]'
                            : 'border-[#D97706]/35 bg-[#FEF3C7] dark:bg-[#2F2414]'
                      }`}
                    >
                      {renderStatusText(activeItem, 'lg')}
                    </div>
                  </div>
                </div>

                {/* (b) Task instructions */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-[#6E6468] dark:text-[#A89CA0]">
                    Task instructions
                  </h4>
                  <p className="text-sm leading-relaxed text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap break-words">
                    {activeItem.taskInstructions || activeItem.title}
                  </p>
                </div>

                {/* (c) Student's full writing with word count, or audio player with length */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-[#6E6468] dark:text-[#A89CA0]">
                      Student work
                    </h4>
                    {activeItem.contentText && (
                      <span className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                        {activeItem.wordCount} {activeItem.wordCount === 1 ? 'word' : 'words'}
                      </span>
                    )}
                  </div>

                  {activeItem.kind === 'quiz_attempt' && activeItem.reviewAnswers.length > 0 ? (
                    <div className="space-y-3">
                      {activeItem.reviewAnswers.map((ans, idx) => {
                        const rawAns = (ans.userAnswer || '').trim();
                        const isDataAudio = rawAns.startsWith('data:audio/');
                        const resolvedUrl =
                          rawAns.startsWith('https://') || isFirestoreAssetUrl(rawAns)
                            ? resolvedAssetUrls[rawAns] || rawAns
                            : undefined;
                        const isAudioUrl =
                          isDataAudio ||
                          Boolean(
                            resolvedUrl &&
                              (/\.(mp3|wav|m4a|ogg|webm)(\?|$)/i.test(rawAns) ||
                                resolvedUrl.startsWith('blob:') ||
                                activeItem.rubricType === 'speaking')
                          );

                        return (
                          <div
                            key={`${ans.questionId || idx}`}
                            className="space-y-2"
                          >
                            {activeItem.reviewAnswers.length > 1 && ans.questionPrompt && (
                              <p className="text-xs font-semibold text-[#6E6468] dark:text-[#A89CA0]">
                                Part {idx + 1}: {ans.questionPrompt}
                              </p>
                            )}
                            {isDataAudio ? (
                              <AudioPlayerWithLength src={rawAns} />
                            ) : resolvedUrl && isAudioUrl ? (
                              <AudioPlayerWithLength src={resolvedUrl} />
                            ) : resolvedUrl ? (
                              <a
                                href={resolvedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] text-xs font-medium hover:border-[#8A1F31]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open student link
                              </a>
                            ) : rawAns ? (
                              <div className="rounded-xl bg-[#FCF8F7] dark:bg-[#191518] border border-[#EFE5E3] dark:border-[#2E272B] p-4">
                                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-[#1F1A1C] dark:text-[#F4EDEF]">
                                  {rawAns}
                                </p>
                              </div>
                            ) : (
                              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                                No written response attached.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {activeItem.contentText && (
                        <div className="rounded-xl bg-[#FCF8F7] dark:bg-[#191518] border border-[#EFE5E3] dark:border-[#2E272B] p-4">
                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {activeItem.contentText}
                          </p>
                        </div>
                      )}

                      {activeItem.linkUrl && (() => {
                        const rawLink = activeItem.linkUrl;
                        const isDataAudio = rawLink.startsWith('data:audio/');
                        const isCloudAsset = isFirestoreAssetUrl(rawLink);
                        const resolvedLink = resolvedAssetUrls[rawLink] || rawLink;
                        const isAudioLink =
                          isDataAudio ||
                          /\.(mp3|wav|m4a|ogg|webm)(\?|$)/i.test(rawLink) ||
                          (isCloudAsset && activeItem.rubricType === 'speaking');

                        if (isAudioLink) {
                          if (isCloudAsset && !resolvedAssetUrls[rawLink]) {
                            return (
                              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] p-4 text-xs text-[#6E6468]">
                                Loading voice recording...
                              </div>
                            );
                          }
                          return <AudioPlayerWithLength src={resolvedLink} />;
                        }

                        return (
                          <a
                            href={resolvedLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] hover:border-[#8A1F31] text-xs font-medium"
                          >
                            <ExternalLink className="w-4 h-4" />
                            Open attached file or link
                          </a>
                        );
                      })()}

                      {!activeItem.contentText && !activeItem.linkUrl && (
                        <div className="rounded-xl border border-dashed border-[#EFE5E3] dark:border-[#2E272B] p-4 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                          No written text or recording was stored on this submission.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* (d) Rubric — ALL scores start EMPTY; suggested scores are small grey text ONLY */}
                <div className="space-y-3 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-[#6E6468] dark:text-[#A89CA0]">
                      Rubric ({maxRubricPoints} pts)
                    </h4>
                    <div className="text-right">
                      {allCriteriaScored && totalScore !== null ? (
                        <span className="font-heading text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                          {totalScore} / {maxRubricPoints}
                        </span>
                      ) : activeItem.displayStatus === 'returned' &&
                        !isEditingReturned &&
                        typeof activeItem.score === 'number' ? (
                        <span className="font-heading text-lg font-bold text-[#1F6A41] dark:text-[#7BE0A8] tabular-nums">
                          {activeItem.score} / {activeItem.maxScore}
                        </span>
                      ) : (
                        <span className="text-sm font-medium text-[#6E6468] dark:text-[#A89CA0]">
                          Not marked yet
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeCriteria.map((criterion) => {
                      const selectedVal = rubricScores[criterion.key];
                      const suggestedVal = activeItem.aiDraftRubricScores?.[criterion.key];
                      const levelsArr = Array.from({ length: criterion.maxPoints + 1 }, (_, i) => i);

                      return (
                        <div
                          key={criterion.key}
                          className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3.5 space-y-2 bg-white dark:bg-[#1F1A1D]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-xs text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {criterion.label}
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {typeof selectedVal === 'number'
                                ? `${selectedVal}/${criterion.maxPoints}`
                                : `—/${criterion.maxPoints}`}
                            </span>
                          </div>

                          {criterion.description && (
                            <p className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                              {criterion.description}
                            </p>
                          )}

                          {typeof suggestedVal === 'number' && (
                            <p className="text-[11px] text-[#8B8185] dark:text-[#90868A]">
                              Suggested: {suggestedVal}/{criterion.maxPoints}
                            </p>
                          )}

                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {levelsArr.map((pt) => {
                              const isPicked = selectedVal === pt;
                              return (
                                <button
                                  key={pt}
                                  type="button"
                                  disabled={isReadOnly}
                                  onClick={() => {
                                    if (isReadOnly) return;
                                    userTouchedRef.current = true;
                                    setPinnedEditingId(activeItem.id);
                                    setSelectedId(activeItem.id);
                                    setRubricScores((prev) => ({ ...prev, [criterion.key]: pt }));
                                  }}
                                  className={`min-w-[36px] min-h-[36px] rounded-lg text-xs font-semibold border transition-colors tabular-nums ${
                                    isPicked
                                      ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                                      : 'bg-[#FCF8F7] dark:bg-[#191518] text-[#1F1A1C] dark:text-[#F4EDEF] border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                                  } ${isReadOnly ? 'opacity-75 cursor-default' : 'cursor-pointer'}`}
                                >
                                  {pt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* (e) Feedback box */}
                <div className="space-y-2.5 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="marking-feedback-box"
                      className="text-xs font-semibold uppercase tracking-wide text-[#6E6468] dark:text-[#A89CA0]"
                    >
                      Feedback
                    </label>
                    {draftSavedAtIso && activeItem.displayStatus !== 'returned' && (
                      <span className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                        Draft saved {formatTime24Only(draftSavedAtIso, userTimeZone)}
                      </span>
                    )}
                  </div>

                  {!isReadOnly && commentBank.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {commentBank
                        .filter(
                          (cb) => cb.levelId === 'ALL' || cb.levelId === activeItem.levelId
                        )
                        .slice(0, 6)
                        .map((cb) => (
                          <button
                            key={cb.id}
                            type="button"
                            onClick={() => {
                              userTouchedRef.current = true;
                              setPinnedEditingId(activeItem.id);
                              setSelectedId(activeItem.id);
                              setFeedbackText((prev) =>
                                prev.trim() ? `${prev.trim()} ${cb.text}` : cb.text
                              );
                            }}
                            title={cb.text}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] px-2.5 py-1 text-[11px] font-medium hover:border-[#8A1F31] cursor-pointer"
                          >
                            <span className="font-mono text-[#8A1F31] dark:text-[#E0596F]">
                              #{cb.shortcut}
                            </span>
                            <span className="text-[#6E6468] dark:text-[#A89CA0]">{cb.skill}</span>
                          </button>
                        ))}
                    </div>
                  )}

                  {!isReadOnly && (() => {
                    const reviewTextParts = (activeItem.reviewAnswers || [])
                      .map((ans, idx) => {
                        const raw = (ans.userAnswer || '').trim();
                        if (!raw || raw.startsWith('data:audio/') || raw.startsWith('https://') || isFirestoreAssetUrl(raw)) {
                          return '';
                        }
                        return ans.questionPrompt ? `Part ${idx + 1} (${ans.questionPrompt}): ${raw}` : raw;
                      })
                      .filter(Boolean);
                    const combinedStudentText = (
                      activeItem.contentText ||
                      reviewTextParts.join('\n\n')
                    ).trim();

                    // Resolve first audio/image media URL if present (for multimodal AI review)
                    let mediaUrlCandidate: string | undefined;
                    const attachmentNotes: string[] = [];
                    if (activeItem.linkUrl) {
                      const rawLink = activeItem.linkUrl;
                      const resolved = resolvedAssetUrls[rawLink] || rawLink;
                      if (
                        rawLink.startsWith('data:audio/') ||
                        rawLink.startsWith('data:image/') ||
                        resolved.startsWith('blob:')
                      ) {
                        mediaUrlCandidate = resolved;
                      }
                      attachmentNotes.push(
                        activeItem.rubricType === 'speaking'
                          ? 'Student voice recording attached.'
                          : `Student attached file or link: ${rawLink.slice(0, 120)}`
                      );
                    }
                    if (!mediaUrlCandidate && activeItem.reviewAnswers?.length) {
                      for (const ans of activeItem.reviewAnswers) {
                        const raw = (ans.userAnswer || '').trim();
                        const resolved = resolvedAssetUrls[raw] || raw;
                        if (
                          raw.startsWith('data:audio/') ||
                          raw.startsWith('data:image/') ||
                          resolved.startsWith('blob:')
                        ) {
                          mediaUrlCandidate = resolved;
                          attachmentNotes.push('Student voice/media response attached.');
                          break;
                        }
                      }
                    }

                    return (
                      <AiFeedbackAssistant
                        contextKey={`${activeItem.id}:${isEditingReturned ? 'edit' : 'mark'}`}
                        studentName={activeItem.studentName}
                        levelId={activeItem.levelId}
                        assignmentTitle={activeItem.shortLessonName || activeItem.title}
                        assessmentType={
                          activeItem.rubricType === 'speaking' ? 'Speaking' : activeItem.assessmentType || 'Writing'
                        }
                        taskInstructions={activeItem.taskInstructions || activeItem.title}
                        studentText={combinedStudentText}
                        attachmentInfo={attachmentNotes.join(' ')}
                        mediaUrl={mediaUrlCandidate}
                        scoreSummary={
                          totalScore !== null ? `${totalScore} / ${maxRubricPoints}` : undefined
                        }
                        currentScores={cleanNumericScores}
                        rubricCriteria={activeCriteria.map((c) => ({
                          key: c.key,
                          label: c.label,
                          maxPoints: c.maxPoints,
                        }))}
                        currentFeedback={feedbackText}
                        onChangeFeedback={(next) => {
                          userTouchedRef.current = true;
                          setPinnedEditingId(activeItem.id);
                          setSelectedId(activeItem.id);
                          setFeedbackText(next);
                          if (confirmNoFeedback && next.trim()) {
                            setConfirmNoFeedback(false);
                          }
                        }}
                        onApplySuggestedScores={(scores) => {
                          userTouchedRef.current = true;
                          setPinnedEditingId(activeItem.id);
                          setSelectedId(activeItem.id);
                          setRubricScores((prev) => {
                            const updated = { ...prev };
                            activeCriteria.forEach((c) => {
                              if (typeof scores[c.key] === 'number') {
                                updated[c.key] = Math.max(0, Math.min(c.maxPoints, Math.round(scores[c.key])));
                              }
                            });
                            return updated;
                          });
                        }}
                        disabled={saving}
                      />
                    );
                  })()}

                  {isReadOnly ? (
                    <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#191518] p-4 text-sm leading-relaxed whitespace-pre-wrap break-words text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {feedbackText.trim() || 'No written feedback.'}
                    </div>
                  ) : (
                    <textarea
                      id="marking-feedback-box"
                      rows={4}
                      value={feedbackText}
                      onChange={(e) => {
                        userTouchedRef.current = true;
                        setPinnedEditingId(activeItem.id);
                        setSelectedId(activeItem.id);
                        setFeedbackText(e.target.value);
                        if (confirmNoFeedback && e.target.value.trim()) {
                          setConfirmNoFeedback(false);
                        }
                      }}
                      placeholder="Write clear feedback for the student..."
                      className="hq-input text-sm leading-relaxed w-full"
                    />
                  )}
                </div>
              </div>

              {/* (f) Fixed Bottom Action Bar */}
              <div className="px-4 sm:px-6 py-3.5 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shrink-0 space-y-2.5">
                {saveErrorMsg && (
                  <p className="text-xs font-medium text-[#C4342D] dark:text-[#F48A84]">
                    {saveErrorMsg}
                  </p>
                )}

                {confirmNoFeedback && !isReadOnly && (
                  <div className="rounded-xl border border-[#D97706]/40 bg-[#FEF3C7] dark:bg-[#2F2414] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#9A5B13] dark:text-[#F0B45A]">
                      Return without feedback?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmNoFeedback(false)}
                        className="px-3 py-1.5 rounded-lg border border-[#D97706]/40 bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void executeReturnToStudent()}
                        className="px-3 py-1.5 rounded-lg bg-[#8A1F31] text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {saving ? 'Returning...' : 'Yes, return'}
                      </button>
                    </div>
                  </div>
                )}

                {isReadOnly ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                      Already returned to {activeItem.studentName}.
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsEditingReturned(true)}
                      className="hq-btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit mark
                    </button>
                  </div>
                ) : activeItem.displayStatus === 'returned' && isEditingReturned ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setIsEditingReturned(false);
                        hydratedItemIdRef.current = null;
                      }}
                      className="hq-btn-secondary text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving || !allCriteriaScored}
                      onClick={handleReturnButtonClick}
                      className="hq-btn-primary text-xs disabled:opacity-45 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Saving...' : 'Save changes'}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleManualSaveDraft}
                      className="hq-btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save draft
                    </button>

                    <div className="flex items-center gap-3">
                      {!allCriteriaScored && (
                        <span className="hidden sm:inline text-xs text-[#6E6468] dark:text-[#A89CA0]">
                          Score every criterion to return
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={
                          saving ||
                          !allCriteriaScored ||
                          (activeItem.kind === 'quiz_attempt' && !onApproveAttemptReview)
                        }
                        onClick={handleReturnButtonClick}
                        className="hq-btn-primary text-xs inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {saving ? 'Returning...' : 'Return to student'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
