import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Mic,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  CommentBankItem,
  QuizAttempt,
  RubricConfig,
  Submission,
} from '../types/hq';
import { getDefaultRubricForLevel } from '../utils/assessment';
import { formatMyanmarDateTime } from '../utils/myanmar';
import { buildUnifiedMarkingItems, UnifiedMarkingItem } from '../utils/markingQueue';
import { isFirestoreAssetUrl, useResolvedAssetUrlMap } from '../utils/firestoreAssetStorage';
import { StatusChip } from './StatusChip';

interface MarkingQueueWorkspaceProps {
  submissions: Submission[];
  quizAttempts?: QuizAttempt[];
  classes?: ClassCohort[];
  rubrics: RubricConfig[];
  commentBank?: CommentBankItem[];
  initialStudentId?: string | null;
  initialItemId?: string | null;
  onClearStudentFilter?: () => void;
  onApproveGrade: (params: {
    submission: Submission;
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
  }) => Promise<void>;
  onApproveAttemptReview?: (params: {
    attempt: QuizAttempt;
    className?: string;
    rubricType?: 'writing' | 'speaking';
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
  }) => Promise<void>;
}

export const MarkingQueueWorkspace: React.FC<MarkingQueueWorkspaceProps> = ({
  submissions,
  quizAttempts = [],
  classes = [],
  rubrics,
  commentBank = [],
  initialStudentId = null,
  initialItemId = null,
  onClearStudentFilter,
  onApproveGrade,
  onApproveAttemptReview,
}) => {
  const { t } = useTranslation();
  const [filterMode, setFilterMode] = useState<'pending' | 'graded'>('pending');
  const [studentFilterId, setStudentFilterId] = useState<string | null>(initialStudentId || null);
  const [selectedId, setSelectedId] = useState<string | null>(initialItemId || null);
  // Track which pending items the teacher has explicitly opened & reviewed
  const [openedIds, setOpenedIds] = useState<Record<string, boolean>>({});
  const [draftEditsByItemId, setDraftEditsByItemId] = useState<
    Record<string, { rubricScores: Record<string, number>; feedback: string }>
  >({});

  const [rubricScores, setRubricScores] = useState<Record<string, number>>({});
  const [feedbackText, setFeedbackText] = useState('');
  const [aiDraftMeta, setAiDraftMeta] = useState<{
    isDraft: boolean;
    suggestedScores?: Record<string, number>;
    highlights?: { goodPoint: string; fix: string; nextStep: string };
    error?: string;
  }>({ isDraft: false });
  const [draftingAi, setDraftingAi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  useEffect(() => {
    setStudentFilterId(initialStudentId || null);
    if (initialStudentId) {
      setFilterMode('pending');
    }
  }, [initialStudentId]);

  useEffect(() => {
    if (initialItemId) {
      setSelectedId(initialItemId);
      setFilterMode('pending');
    }
  }, [initialItemId]);

  const allItems = useMemo(
    () =>
      buildUnifiedMarkingItems({
        submissions,
        quizAttempts,
        classes,
        studentId: studentFilterId,
      }),
    [submissions, quizAttempts, classes, studentFilterId]
  );

  const filteredStudentName = useMemo(() => {
    if (!studentFilterId) return null;
    const match =
      allItems.find((i) => i.studentId === studentFilterId)?.studentName ||
      submissions.find((s) => s.studentId === studentFilterId)?.studentName ||
      quizAttempts.find((a) => a.studentId === studentFilterId)?.studentName;
    return match || 'Selected student';
  }, [studentFilterId, allItems, submissions, quizAttempts]);

  const pendingItems = useMemo(
    () => allItems.filter((item) => item.status === 'pending'),
    [allItems]
  );

  const gradedItems = useMemo(
    () => allItems.filter((item) => item.status === 'graded'),
    [allItems]
  );

  const queueItems = useMemo(() => {
    const list = filterMode === 'pending' ? pendingItems : gradedItems;
    return [...list].sort((a, b) =>
      filterMode === 'pending'
        ? (a.submittedAt || '').localeCompare(b.submittedAt || '')
        : (b.gradedAt || b.submittedAt || '').localeCompare(a.gradedAt || a.submittedAt || '')
    );
  }, [pendingItems, gradedItems, filterMode]);

  const activeItem: UnifiedMarkingItem | null = useMemo(() => {
    if (!queueItems.length) return null;
    return queueItems.find((s) => s.id === selectedId) || queueItems[0];
  }, [queueItems, selectedId]);

  // Resolve any Firestore chunked asset URLs (e.g., uploaded audio / worksheet links)
  const assetUrlsToResolve = useMemo(() => {
    const urls: string[] = [];
    if (activeItem?.linkUrl) urls.push(activeItem.linkUrl);
    if (activeItem?.reviewAnswers) {
      activeItem.reviewAnswers.forEach((ans) => {
        if (ans.userAnswer && ans.userAnswer.startsWith('https://')) {
          urls.push(ans.userAnswer.trim());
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

  // Hydrate active item's pre-drafted AI suggestion or existing teacher edits when selected
  useEffect(() => {
    if (!activeItem) return;
    setOpenedIds((prev) => (prev[activeItem.id] ? prev : { ...prev, [activeItem.id]: true }));

    const savedEdit = draftEditsByItemId[activeItem.id];
    const rub =
      rubrics.find((r) => r.levelId === activeItem.levelId) ||
      getDefaultRubricForLevel(activeItem.levelId);
    const crit =
      activeItem.rubricType === 'speaking' || activeItem.assessmentType === 'Speaking'
        ? rub.speakingCriteria
        : rub.writingCriteria;

    const initialScores: Record<string, number> = {};
    crit.forEach((c) => {
      if (savedEdit?.rubricScores && typeof savedEdit.rubricScores[c.key] === 'number') {
        initialScores[c.key] = savedEdit.rubricScores[c.key];
      } else if (
        activeItem.rubricScores &&
        typeof activeItem.rubricScores[c.key] === 'number'
      ) {
        initialScores[c.key] = activeItem.rubricScores[c.key];
      } else if (
        activeItem.aiDraftRubricScores &&
        typeof activeItem.aiDraftRubricScores[c.key] === 'number'
      ) {
        initialScores[c.key] = activeItem.aiDraftRubricScores[c.key];
      } else {
        initialScores[c.key] = Math.min(c.maxPoints, 4);
      }
    });
    setRubricScores(initialScores);

    const initialFeedback =
      savedEdit?.feedback ??
      activeItem.approvedFeedback ??
      activeItem.aiDraftFeedback ??
      '';
    setFeedbackText(initialFeedback);

    if (
      activeItem.aiDraftFeedback ||
      activeItem.aiDraftRubricScores ||
      activeItem.aiDraftHighlights
    ) {
      setAiDraftMeta({
        isDraft: activeItem.status !== 'graded',
        suggestedScores: activeItem.aiDraftRubricScores,
        highlights: activeItem.aiDraftHighlights,
      });
    } else {
      setAiDraftMeta({ isDraft: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id]);

  const effectiveScores: Record<string, number> = useMemo(() => {
    const out: Record<string, number> = {};
    activeCriteria.forEach((c) => {
      if (typeof rubricScores[c.key] === 'number') {
        out[c.key] = rubricScores[c.key];
      } else if (
        activeItem?.rubricScores &&
        typeof activeItem.rubricScores[c.key] === 'number'
      ) {
        out[c.key] = activeItem.rubricScores[c.key];
      } else if (
        activeItem?.aiDraftRubricScores &&
        typeof activeItem.aiDraftRubricScores[c.key] === 'number'
      ) {
        out[c.key] = activeItem.aiDraftRubricScores[c.key];
      } else {
        out[c.key] = Math.min(c.maxPoints, 4);
      }
    });
    return out;
  }, [activeCriteria, rubricScores, activeItem]);

  const selectItem = (item: UnifiedMarkingItem) => {
    if (activeItem) {
      setDraftEditsByItemId((prev) => ({
        ...prev,
        [activeItem.id]: { rubricScores: effectiveScores, feedback: feedbackText },
      }));
    }
    setSelectedId(item.id);
    setSuccessBanner(null);
    setOpenedIds((prev) => ({ ...prev, [item.id]: true }));
  };

  const totalScore = activeCriteria.reduce((sum, c) => sum + (effectiveScores[c.key] ?? 0), 0);

  const handleDraftWithGemini = async () => {
    if (!activeItem) return;
    setDraftingAi(true);
    setAiDraftMeta({ isDraft: false });
    try {
      const response = await fetch('/api/gemini/draft-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          levelId: activeItem.levelId,
          assessmentType: activeItem.assessmentType,
          title: activeItem.title,
          studentName: activeItem.studentName,
          contentText:
            activeItem.contentText ||
            `Student submitted a response (${activeItem.linkUrl || 'No text provided'}). Draft constructive rubric-aligned feedback template.`,
          rubricType:
            activeItem.rubricType === 'speaking' || activeItem.assessmentType === 'Speaking'
              ? 'speaking'
              : 'writing',
          criteria: activeCriteria.map((c) => ({
            key: c.key,
            label: c.label,
            maxPoints: c.maxPoints,
          })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'AI is not available right now — you can still mark by hand.');
      }

      if (data.draftFeedback) {
        setFeedbackText(data.draftFeedback);
      }
      setAiDraftMeta({
        isDraft: true,
        suggestedScores: data.suggestedScores || undefined,
        highlights: data.highlights || undefined,
        error: data.aiUnavailableNotice || undefined,
      });
    } catch (err) {
      setAiDraftMeta({
        isDraft: false,
        error:
          err instanceof Error && err.message
            ? err.message
            : 'AI is not available right now — you can still create feedback and scores by hand.',
      });
    } finally {
      setDraftingAi(false);
    }
  };

  const applySuggestedScores = () => {
    if (!aiDraftMeta.suggestedScores) return;
    const next: Record<string, number> = { ...effectiveScores };
    activeCriteria.forEach((c) => {
      const val = aiDraftMeta.suggestedScores?.[c.key];
      if (typeof val === 'number') {
        next[c.key] = Math.max(0, Math.min(c.maxPoints, Math.round(val)));
      }
    });
    setRubricScores(next);
  };

  const approveSingleItem = async (
    item: UnifiedMarkingItem,
    scores: Record<string, number>,
    score: number,
    maxScore: number,
    feedback: string
  ) => {
    const cleanFb = feedback.trim() || 'Well done! Keep practicing out loud every day.';
    if (item.kind === 'submission' && item.submission) {
      await onApproveGrade({
        submission: item.submission,
        rubricScores: scores,
        score,
        maxScore,
        approvedFeedback: cleanFb,
      });
    } else if (item.kind === 'quiz_attempt' && item.attempt && onApproveAttemptReview) {
      await onApproveAttemptReview({
        attempt: item.attempt,
        className: item.className,
        rubricType: item.rubricType,
        rubricScores: scores,
        score,
        maxScore,
        approvedFeedback: cleanFb,
      });
    }
  };

  const handleApproveAndPublish = async () => {
    if (!activeItem) return;
    setSaving(true);
    setSuccessBanner(null);
    try {
      await approveSingleItem(
        activeItem,
        effectiveScores,
        totalScore,
        maxRubricPoints,
        feedbackText
      );
      setSuccessBanner(
        `Approved & released ${totalScore}/${maxRubricPoints} for ${activeItem.studentName}. Gradebook & Audit Log updated.`
      );
      setAiDraftMeta({ isDraft: false });
      setFeedbackText('');
      setRubricScores({});
      setSelectedId(null);
    } finally {
      setSaving(false);
    }
  };

  const openedPendingItems = useMemo(
    () => pendingItems.filter((item) => openedIds[item.id]),
    [pendingItems, openedIds]
  );

  const handleApproveAllOpened = async () => {
    if (openedPendingItems.length === 0) return;
    setBulkApproving(true);
    setSuccessBanner(null);
    try {
      let count = 0;
      for (const item of openedPendingItems) {
        if (item.kind === 'quiz_attempt' && !onApproveAttemptReview) continue;
        const rub =
          rubrics.find((r) => r.levelId === item.levelId) ||
          getDefaultRubricForLevel(item.levelId);
        const crit =
          item.rubricType === 'speaking' || item.assessmentType === 'Speaking'
            ? rub.speakingCriteria
            : rub.writingCriteria;
        const savedEdit =
          activeItem?.id === item.id
            ? { rubricScores: effectiveScores, feedback: feedbackText }
            : draftEditsByItemId[item.id];
        const scores: Record<string, number> = {};
        crit.forEach((c) => {
          scores[c.key] =
            savedEdit?.rubricScores?.[c.key] ??
            item.aiDraftRubricScores?.[c.key] ??
            Math.min(c.maxPoints, 4);
        });
        const maxPts = crit.reduce((s, c) => s + c.maxPoints, 0) || 20;
        const tot = crit.reduce((s, c) => s + (scores[c.key] ?? 0), 0);
        const fb = savedEdit?.feedback || item.aiDraftFeedback || '';
        await approveSingleItem(item, scores, tot, maxPts, fb);
        count += 1;
      }
      setSuccessBanner(`Approved & released ${count} reviewed submission(s) to students.`);
      setSelectedId(null);
    } finally {
      setBulkApproving(false);
    }
  };

  const pendingCount = pendingItems.length;
  const gradedCount = gradedItems.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
            {t('teacher.markingQueue')}
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-heading text-lg sm:text-xl font-bold">
              {t('teacher.markingQueue')}
            </h3>
            {studentFilterId && (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFF2EC] dark:bg-[#2C1A1F] border border-[#8A1F31]/30 px-2.5 py-1 text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                <User className="w-3.5 h-3.5" />
                <span>{filteredStudentName}</span>
                <button
                  type="button"
                  onClick={() => {
                    setStudentFilterId(null);
                    setSelectedId(null);
                    onClearStudentFilter?.();
                  }}
                  className="ml-1 inline-flex items-center gap-0.5 underline hover:opacity-80 cursor-pointer"
                  title="Show all students"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Show all</span>
                </button>
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filterMode === 'pending' && pendingCount > 0 && (
            <button
              type="button"
              disabled={bulkApproving || openedPendingItems.length === 0}
              onClick={handleApproveAllOpened}
              title="Only approves items you have opened and reviewed"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl text-xs font-medium border border-[#2E8B57]/40 bg-[#E8F5EE] text-[#1F6A41] disabled:opacity-45 cursor-pointer"
            >
              <CheckCheck className="w-4 h-4" />
              {bulkApproving
                ? t('common.saving')
                : `Approve all opened (${openedPendingItems.length}/${pendingCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setFilterMode('pending');
              setSelectedId(null);
            }}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
              filterMode === 'pending'
                ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
            }`}
          >
            {t('quiz.waitingForTeacher')} ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterMode('graded');
              setSelectedId(null);
            }}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
              filterMode === 'graded'
                ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B]'
            }`}
          >
            {t('common.published')} ({gradedCount})
          </button>
        </div>
      </div>

      {successBanner && (
        <div className="rounded-xl border border-[#2E8B57]/35 bg-[#E8F5EE] px-4 py-3 text-xs sm:text-sm font-medium text-[#1F6A41] dark:bg-[#2E8B57]/15 dark:text-[#86E2B0] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successBanner}
        </div>
      )}

      {queueItems.length === 0 ? (
        <div className="hq-card p-8 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-[#2E8B57] mx-auto" />
          <p className="font-semibold text-base">
            {filterMode === 'pending'
              ? t('teacher.markingQueueEmpty')
              : t('common.noDataYet')}
          </p>
          {studentFilterId && (
            <button
              type="button"
              onClick={() => {
                setStudentFilterId(null);
                onClearStudentFilter?.();
              }}
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] px-3.5 py-2 text-xs font-semibold text-[#8A1F31] dark:text-[#FF9EB0] hover:bg-[#FFF2EC] cursor-pointer"
            >
              Show all students
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Queue List */}
          <div className="lg:col-span-5 space-y-2.5">
            {queueItems.map((item) => {
              const isSelected = activeItem?.id === item.id;
              const isSpeaking = item.assessmentType === 'Speaking';
              const hasAiSuggestion = Boolean(
                item.aiDraftScore !== undefined || item.aiDraftFeedback
              );
              const isOpened = Boolean(openedIds[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectItem(item)}
                  className={`w-full text-left rounded-2xl border p-4 transition-all space-y-2 cursor-pointer ${
                    isSelected
                      ? 'border-[#8A1F31] bg-[#FFF2EC] dark:bg-[#2C1A1F]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{item.studentName}</span>
                    <StatusChip
                      label={
                        item.status === 'graded'
                          ? `${item.score ?? 0}/${item.maxScore}`
                          : 'Waiting for teacher'
                      }
                      tone={item.status === 'graded' ? 'success' : 'warning'}
                    />
                  </div>
                  <p className="text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] line-clamp-2">
                    {item.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                    <StatusChip
                      label={item.levelId}
                      tone="crimson"
                      className="text-[10px] py-0 px-2"
                    />
                    <span className="font-medium">{item.className}</span>
                    {item.lessonCode && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[10px]">{item.lessonCode}</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      {isSpeaking ? <Mic className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                      {isSpeaking && item.isOptional
                        ? 'Speaking (optional)'
                        : item.assessmentType}
                    </span>
                    {hasAiSuggestion && item.status !== 'graded' && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFF6E0] text-[#8A5A12] text-[10px] font-medium">
                        <Sparkles className="w-2.5 h-2.5" />
                        AI draft: {item.aiDraftScore ?? 'ready'}/{item.maxScore}
                      </span>
                    )}
                    {isOpened && item.status !== 'graded' && (
                      <span className="text-[10px] text-[#2E8B57] font-medium">· Opened</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Submitted {formatMyanmarDateTime(item.submittedAt)}
                    {item.wordCount ? ` · ${item.wordCount} words` : ''}
                    {item.autoScoreSummary ? ` · ${item.autoScoreSummary}` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Marking Workspace */}
          {activeItem && (
            <div className="lg:col-span-7 hq-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <StatusChip label={activeItem.levelId} tone="crimson" />
                    <StatusChip label={activeItem.className} tone="neutral" />
                    <StatusChip
                      label={
                        activeItem.assessmentType === 'Speaking' && activeItem.isOptional
                          ? 'Speaking (optional)'
                          : activeItem.assessmentType
                      }
                      tone="gold"
                    />
                    {activeItem.lessonCode && (
                      <StatusChip label={activeItem.lessonCode} tone="neutral" />
                    )}
                  </div>
                  <h4 className="font-heading font-semibold text-lg">{activeItem.title}</h4>
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] mt-0.5">
                    Student: <strong>{activeItem.studentName}</strong> · Submitted{' '}
                    {formatMyanmarDateTime(activeItem.submittedAt)}
                    {activeItem.autoScoreSummary ? ` · ${activeItem.autoScoreSummary}` : ''}
                  </p>
                  {activeItem.assessmentType === 'Speaking' && activeItem.isOptional && (
                    <p className="text-[11px] text-[#8A1F31] dark:text-[#FF9EB0] mt-1">
                      Separate optional speaking mark — never lowers the student&apos;s auto-graded %.
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-[#6E6468] dark:text-[#A89CA0]">
                    Rubric total
                  </p>
                  <p className="font-heading text-2xl font-bold text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                    {totalScore} / {maxRubricPoints}
                  </p>
                </div>
              </div>

              {/* Student Work Display */}
              <div className="space-y-3">
                {activeItem.kind === 'quiz_attempt' && activeItem.reviewAnswers.length > 0 ? (
                  <div className="space-y-2.5">
                    {activeItem.reviewAnswers.map((ans, idx) => {
                      const rawAns = (ans.userAnswer || '').trim();
                      const isDataAudio = rawAns.startsWith('data:audio/');
                      const resolvedUrl =
                        rawAns.startsWith('https://')
                          ? resolvedAssetUrls[rawAns] || rawAns
                          : undefined;
                      const isAudioUrl =
                        isDataAudio ||
                        Boolean(
                          resolvedUrl &&
                            (/\.(mp3|wav|m4a|ogg|webm)(\?|$)/i.test(rawAns) ||
                              resolvedUrl.startsWith('blob:'))
                        );
                      return (
                        <div
                          key={`${ans.questionId || idx}`}
                          className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                            <span className="font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                              {ans.skill || activeItem.assessmentType}
                              {ans.isOptional ? ' (optional)' : ''} · Question #{idx + 1}
                            </span>
                            <span className="text-[11px]">
                              {ans.status || 'Waiting for teacher'}
                            </span>
                          </div>
                          {ans.questionPrompt && (
                            <p className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {ans.questionPrompt}
                            </p>
                          )}
                          {isDataAudio ? (
                            <div className="pt-1 space-y-1.5">
                              <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                                Student Voice Recording
                              </p>
                              <audio controls src={rawAns} className="w-full" />
                            </div>
                          ) : resolvedUrl ? (
                            <div className="space-y-2">
                              {isAudioUrl && (
                                <audio controls src={resolvedUrl} className="w-full" />
                              )}
                              <a
                                href={resolvedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF6E0] dark:bg-[#B7791F]/15 text-xs font-medium"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open student link / recording
                              </a>
                            </div>
                          ) : rawAns ? (
                            <p className="text-sm leading-relaxed whitespace-pre-wrap text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {rawAns}
                            </p>
                          ) : (
                            <p className="text-xs italic text-[#6E6468] dark:text-[#A89CA0]">
                              (Student submitted without text)
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    {activeItem.contentText && (
                      <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 space-y-2">
                        <div className="flex items-center justify-between text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                          <span>Student response</span>
                          <span>{activeItem.wordCount || 0} words</span>
                        </div>
                        <p className="text-sm leading-relaxed whitespace-pre-wrap text-[#1F1A1C] dark:text-[#F4EDEF]">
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
                        (isCloudAsset &&
                          (activeItem.assessmentType === 'Speaking' ||
                            activeItem.rubricType === 'speaking'));

                      if (isAudioLink) {
                        return (
                          <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2">
                            <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                              Student Voice Recording
                            </p>
                            {isCloudAsset && !resolvedAssetUrls[rawLink] ? (
                              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                                Loading voice recording…
                              </p>
                            ) : (
                              <audio controls src={resolvedLink} className="w-full" />
                            )}
                          </div>
                        );
                      }
                      return (
                        <a
                          href={resolvedLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF6E0] dark:bg-[#B7791F]/15 hover:bg-[#FAF5F4] text-xs font-medium transition-colors"
                        >
                          <ExternalLink className="w-4 h-4" />
                          Open Student Drive / Voice Note / Video Link
                        </a>
                      );
                    })()}

                    {!activeItem.contentText && !activeItem.linkUrl && (
                      <div className="rounded-xl border border-dashed border-[#EFE5E3] dark:border-[#2E272B] p-4 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                        No written text or audio attachment was stored on this submission. You can still enter rubric marks and feedback below.
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Structured 3-Point AI Feedback Highlights (Good point, Fix, Next step) */}
              {aiDraftMeta.highlights && (
                <div className="rounded-xl border border-[#B7791F]/35 bg-[#FFF6E0]/70 dark:bg-[#B7791F]/15 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#8A5A12] dark:text-[#F6D58E] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      AI-suggested feedback notes (Private until teacher approves)
                    </span>
                  </div>
                  <ul className="space-y-1 text-[#1F1A1C] dark:text-[#F4EDEF]">
                    <li>
                      <strong>Good point:</strong> {aiDraftMeta.highlights.goodPoint}
                    </li>
                    <li>
                      <strong>One thing to fix:</strong> {aiDraftMeta.highlights.fix}
                    </li>
                    <li>
                      <strong>Next step:</strong> {aiDraftMeta.highlights.nextStep}
                    </li>
                  </ul>
                </div>
              )}

              {/* Rubric */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                    {t('teacher.rubricScores')} ({maxRubricPoints} pts)
                  </p>
                  {aiDraftMeta.suggestedScores && (
                    <button
                      type="button"
                      onClick={applySuggestedScores}
                      className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] underline cursor-pointer"
                    >
                      Apply AI suggested scores
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeCriteria.map((criterion) => {
                    const currentVal = effectiveScores[criterion.key] ?? 0;
                    const levelsArr = Array.from({ length: criterion.maxPoints + 1 }, (_, i) => i);
                    return (
                      <div
                        key={criterion.key}
                        className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-3 space-y-2 bg-white dark:bg-[#1F1A1D]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs">{criterion.label}</span>
                          <span className="text-xs font-bold text-[#8A1F31] dark:text-[#E0596F] tabular-nums">
                            {currentVal}/{criterion.maxPoints}
                          </span>
                        </div>
                        {criterion.description && (
                          <p className="text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                            {criterion.description}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1">
                          {levelsArr.map((pt) => (
                            <button
                              key={pt}
                              type="button"
                              onClick={() =>
                                setRubricScores((prev) => ({ ...prev, [criterion.key]: pt }))
                              }
                              className={`min-w-[34px] min-h-[34px] rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                currentVal === pt
                                  ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                                  : 'bg-[#FCF8F7] dark:bg-white/5 border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]'
                              }`}
                            >
                              {pt}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* AI Draft + Teacher Feedback Editor */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold">{t('teacher.teacherFeedback')}</label>
                  <button
                    type="button"
                    disabled={draftingAi}
                    onClick={handleDraftWithGemini}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#8A1F31] text-white hover:bg-[#701827] disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {draftingAi ? t('common.loading') : t('teacher.draftWithAi')}
                  </button>
                </div>

                {aiDraftMeta.isDraft && (
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF6E0] dark:bg-[#B7791F]/15 px-3.5 py-2.5 text-xs text-[#8A5A12] dark:text-[#F6D58E] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>Draft — teacher review required:</strong> Accept, edit, or replace
                      this feedback before clicking {t('teacher.approveAndPublish')}.
                    </span>
                  </div>
                )}

                {aiDraftMeta.error && (
                  <div className="rounded-xl border border-[#C4342D]/40 bg-[#FCEBEA] px-3.5 py-2.5 text-xs font-medium text-[#9E1F19]">
                    {aiDraftMeta.error}
                  </div>
                )}

                {commentBank.length > 0 && (
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                        {t('teacher.commentBank')} (<code>#</code>)
                      </span>
                      <span className="text-[10px] text-[#6E6468]">
                        {activeItem.levelId} · {activeItem.assessmentType}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {commentBank
                        .filter(
                          (cb) => cb.levelId === 'ALL' || cb.levelId === activeItem.levelId
                        )
                        .slice(0, 8)
                        .map((cb) => (
                          <button
                            key={cb.id}
                            type="button"
                            onClick={() =>
                              setFeedbackText((prev) =>
                                prev.trim() ? `${prev.trim()} ${cb.text}` : cb.text
                              )
                            }
                            title={cb.text}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] px-2.5 py-1 text-[11px] font-medium hover:border-[#8A1F31] transition cursor-pointer"
                          >
                            <span className="font-mono text-[#8A1F31] dark:text-[#E0596F]">
                              #{cb.shortcut}
                            </span>
                            <span className="text-[#6E6468] dark:text-[#CFC3C7]">{cb.skill}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                <div className="relative">
                  {(() => {
                    const hashMatch = feedbackText.match(/#([a-zA-Z0-9_-]*)$/);
                    if (!hashMatch || commentBank.length === 0) return null;
                    const q = hashMatch[1].toLowerCase();
                    const matches = commentBank.filter(
                      (cb) =>
                        cb.shortcut.toLowerCase().includes(q) ||
                        cb.skill.toLowerCase().includes(q) ||
                        cb.text.toLowerCase().includes(q)
                    );
                    if (matches.length === 0) return null;
                    return (
                      <div className="absolute bottom-full left-0 right-0 z-30 mb-1.5 max-h-48 overflow-y-auto rounded-xl border border-[#8A1F31] bg-white dark:bg-[#1F1A1D] p-1.5 shadow-xl">
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#8A1F31]">
                          Insert saved comment
                        </p>
                        {matches.slice(0, 6).map((cb) => (
                          <button
                            key={cb.id}
                            type="button"
                            onClick={() =>
                              setFeedbackText((prev) =>
                                prev.replace(/#([a-zA-Z0-9_-]*)$/, `${cb.text} `)
                              )
                            }
                            className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#FFF2EC] dark:hover:bg-white/10 cursor-pointer"
                          >
                            <span className="rounded bg-[#FFD23F] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1F1A1C] shrink-0">
                              #{cb.shortcut}
                            </span>
                            <span className="line-clamp-2 text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {cb.text}
                            </span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  <textarea
                    rows={4}
                    value={feedbackText}
                    onChange={(e) => setFeedbackText(e.target.value)}
                    placeholder="Write encouraging, specific teacher feedback — or type #tense, #fluency, #great..."
                    className="hq-input text-sm leading-relaxed"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Releases {Math.round((totalScore / maxRubricPoints) * 100)}% to Gradebook &amp;
                  Audit Log.
                </p>
                <button
                  type="button"
                  disabled={saving || (activeItem.kind === 'quiz_attempt' && !onApproveAttemptReview)}
                  onClick={handleApproveAndPublish}
                  className="hq-btn-primary text-xs disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {saving ? t('common.saving') : t('teacher.approveAndPublish')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
