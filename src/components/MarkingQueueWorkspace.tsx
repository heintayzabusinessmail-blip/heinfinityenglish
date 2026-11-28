import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import { CommentBankItem, RubricConfig, Submission } from '../types/hq';
import { getDefaultRubricForLevel } from '../utils/assessment';
import { formatMyanmarDateTime } from '../utils/myanmar';
import { StatusChip } from './StatusChip';

interface MarkingQueueWorkspaceProps {
  submissions: Submission[];
  rubrics: RubricConfig[];
  commentBank?: CommentBankItem[];
  onApproveGrade: (params: {
    submission: Submission;
    rubricScores: Record<string, number>;
    score: number;
    maxScore: number;
    approvedFeedback: string;
  }) => Promise<void>;
}

export const MarkingQueueWorkspace: React.FC<MarkingQueueWorkspaceProps> = ({
  submissions,
  rubrics,
  commentBank = [],
  onApproveGrade,
}) => {
  const [filterMode, setFilterMode] = useState<'pending' | 'graded'>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Track which pending submissions the teacher has explicitly opened & reviewed
  const [openedIds, setOpenedIds] = useState<Record<string, boolean>>({});
  const [draftEditsBySubId, setDraftEditsBySubId] = useState<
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

  const queueItems = useMemo(() => {
    const list = submissions.filter((s) =>
      filterMode === 'pending' ? s.status === 'Submitted' : s.status === 'Graded'
    );
    return [...list].sort((a, b) =>
      filterMode === 'pending'
        ? a.submittedAt.localeCompare(b.submittedAt)
        : (b.gradedAt || b.submittedAt).localeCompare(a.gradedAt || a.submittedAt)
    );
  }, [submissions, filterMode]);

  const activeSubmission = useMemo(() => {
    if (!queueItems.length) return null;
    return queueItems.find((s) => s.id === selectedId) || queueItems[0];
  }, [queueItems, selectedId]);

  const activeRubric = useMemo(() => {
    if (!activeSubmission) return getDefaultRubricForLevel('B2');
    return (
      rubrics.find((r) => r.levelId === activeSubmission.levelId) ||
      getDefaultRubricForLevel(activeSubmission.levelId)
    );
  }, [activeSubmission, rubrics]);

  const activeCriteria = useMemo(() => {
    if (!activeSubmission) return activeRubric.writingCriteria;
    const isSpeaking =
      activeSubmission.rubricType === 'speaking' ||
      activeSubmission.assessmentType === 'Speaking';
    return isSpeaking ? activeRubric.speakingCriteria : activeRubric.writingCriteria;
  }, [activeSubmission, activeRubric]);

  const maxRubricPoints = useMemo(
    () => activeCriteria.reduce((sum, c) => sum + c.maxPoints, 0) || 20,
    [activeCriteria]
  );

  // Hydrate active submission's pre-drafted AI suggestion or existing teacher edits when selected
  useEffect(() => {
    if (!activeSubmission) return;
    setOpenedIds((prev) =>
      prev[activeSubmission.id] ? prev : { ...prev, [activeSubmission.id]: true }
    );

    const savedEdit = draftEditsBySubId[activeSubmission.id];
    const rub =
      rubrics.find((r) => r.levelId === activeSubmission.levelId) ||
      getDefaultRubricForLevel(activeSubmission.levelId);
    const crit =
      activeSubmission.rubricType === 'speaking' || activeSubmission.assessmentType === 'Speaking'
        ? rub.speakingCriteria
        : rub.writingCriteria;

    const initialScores: Record<string, number> = {};
    crit.forEach((c) => {
      if (savedEdit?.rubricScores && typeof savedEdit.rubricScores[c.key] === 'number') {
        initialScores[c.key] = savedEdit.rubricScores[c.key];
      } else if (
        activeSubmission.rubricScores &&
        typeof activeSubmission.rubricScores[c.key] === 'number'
      ) {
        initialScores[c.key] = activeSubmission.rubricScores[c.key];
      } else if (
        activeSubmission.aiDraftRubricScores &&
        typeof activeSubmission.aiDraftRubricScores[c.key] === 'number'
      ) {
        initialScores[c.key] = activeSubmission.aiDraftRubricScores[c.key];
      } else {
        initialScores[c.key] = Math.min(c.maxPoints, 4);
      }
    });
    setRubricScores(initialScores);

    const initialFeedback =
      savedEdit?.feedback ??
      activeSubmission.approvedFeedback ??
      activeSubmission.aiDraftFeedback ??
      '';
    setFeedbackText(initialFeedback);

    if (activeSubmission.aiDraftFeedback || activeSubmission.aiDraftRubricScores || activeSubmission.aiDraftHighlights) {
      setAiDraftMeta({
        isDraft: activeSubmission.status !== 'Graded',
        suggestedScores: activeSubmission.aiDraftRubricScores,
        highlights: activeSubmission.aiDraftHighlights,
      });
    } else {
      setAiDraftMeta({ isDraft: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSubmission?.id]);

  const selectSubmission = (sub: Submission) => {
    // Preserve current teacher edits before switching
    if (activeSubmission) {
      setDraftEditsBySubId((prev) => ({
        ...prev,
        [activeSubmission.id]: { rubricScores: effectiveScores, feedback: feedbackText },
      }));
    }
    setSelectedId(sub.id);
    setSuccessBanner(null);
    setOpenedIds((prev) => ({ ...prev, [sub.id]: true }));
  };

  const effectiveScores: Record<string, number> = useMemo(() => {
    const out: Record<string, number> = {};
    activeCriteria.forEach((c) => {
      if (typeof rubricScores[c.key] === 'number') {
        out[c.key] = rubricScores[c.key];
      } else if (
        activeSubmission?.rubricScores &&
        typeof activeSubmission.rubricScores[c.key] === 'number'
      ) {
        out[c.key] = activeSubmission.rubricScores[c.key];
      } else if (
        activeSubmission?.aiDraftRubricScores &&
        typeof activeSubmission.aiDraftRubricScores[c.key] === 'number'
      ) {
        out[c.key] = activeSubmission.aiDraftRubricScores[c.key];
      } else {
        out[c.key] = Math.min(c.maxPoints, 4);
      }
    });
    return out;
  }, [activeCriteria, rubricScores, activeSubmission]);

  const totalScore = activeCriteria.reduce((sum, c) => sum + (effectiveScores[c.key] ?? 0), 0);

  const handleDraftWithGemini = async () => {
    if (!activeSubmission) return;
    setDraftingAi(true);
    setAiDraftMeta({ isDraft: false });
    try {
      const response = await fetch('/api/gemini/draft-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          levelId: activeSubmission.levelId,
          assessmentType: activeSubmission.assessmentType,
          title: activeSubmission.title,
          studentName: activeSubmission.studentName,
          contentText:
            activeSubmission.contentText ||
            `Student submitted a link (${activeSubmission.linkUrl || 'No text provided'}). Draft constructive rubric-aligned feedback template.`,
          rubricType:
            activeSubmission.rubricType === 'speaking' ||
            activeSubmission.assessmentType === 'Speaking'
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
    } catch {
      setAiDraftMeta({
        isDraft: false,
        error: 'AI is not available right now — you can still create feedback and scores by hand.',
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

  const handleApproveAndPublish = async () => {
    if (!activeSubmission) return;
    setSaving(true);
    setSuccessBanner(null);
    try {
      await onApproveGrade({
        submission: activeSubmission,
        rubricScores: effectiveScores,
        score: totalScore,
        maxScore: maxRubricPoints,
        approvedFeedback: feedbackText.trim() || 'Well done! Keep practicing out loud every day.',
      });
      setSuccessBanner(
        `Approved & released ${totalScore}/${maxRubricPoints} for ${activeSubmission.studentName}. Gradebook & Audit Log updated.`
      );
      setAiDraftMeta({ isDraft: false });
      setFeedbackText('');
      setRubricScores({});
      setSelectedId(null);
    } finally {
      setSaving(false);
    }
  };

  const pendingItems = useMemo(
    () => submissions.filter((s) => s.status === 'Submitted'),
    [submissions]
  );
  const openedPendingItems = useMemo(
    () => pendingItems.filter((s) => openedIds[s.id]),
    [pendingItems, openedIds]
  );

  const handleApproveAllOpened = async () => {
    if (openedPendingItems.length === 0) return;
    setBulkApproving(true);
    setSuccessBanner(null);
    try {
      let count = 0;
      for (const sub of openedPendingItems) {
        const rub =
          rubrics.find((r) => r.levelId === sub.levelId) || getDefaultRubricForLevel(sub.levelId);
        const crit =
          sub.rubricType === 'speaking' || sub.assessmentType === 'Speaking'
            ? rub.speakingCriteria
            : rub.writingCriteria;
        const savedEdit =
          activeSubmission?.id === sub.id
            ? { rubricScores: effectiveScores, feedback: feedbackText }
            : draftEditsBySubId[sub.id];
        const scores: Record<string, number> = {};
        crit.forEach((c) => {
          scores[c.key] =
            savedEdit?.rubricScores?.[c.key] ??
            sub.aiDraftRubricScores?.[c.key] ??
            Math.min(c.maxPoints, 4);
        });
        const maxPts = crit.reduce((s, c) => s + c.maxPoints, 0) || 20;
        const tot = crit.reduce((s, c) => s + (scores[c.key] ?? 0), 0);
        const fb =
          (savedEdit?.feedback || sub.aiDraftFeedback || '').trim() ||
          'Well done! Keep practicing out loud every day.';
        await onApproveGrade({
          submission: sub,
          rubricScores: scores,
          score: tot,
          maxScore: maxPts,
          approvedFeedback: fb,
        });
        count += 1;
      }
      setSuccessBanner(`Approved & released ${count} reviewed submission(s) to students.`);
      setSelectedId(null);
    } finally {
      setBulkApproving(false);
    }
  };

  const pendingCount = pendingItems.length;
  const gradedCount = submissions.filter((s) => s.status === 'Graded').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
            Teacher Marking Queue · Oldest First
          </p>
          <h3 className="font-heading text-lg sm:text-xl font-bold">
            Writing, Speaking &amp; Open-Answer Marking
          </h3>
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
                ? 'Approving…'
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
            Waiting for teacher ({pendingCount})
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
            Released ({gradedCount})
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
              ? 'Marking queue is completely clear!'
              : 'No released submissions yet.'}
          </p>
          <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
            New student writing, speaking, and short-answer submissions appear here sorted oldest-first.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Queue List */}
          <div className="lg:col-span-5 space-y-2.5">
            {queueItems.map((sub) => {
              const isSelected = activeSubmission?.id === sub.id;
              const isSpeaking = sub.assessmentType === 'Speaking';
              const hasAiSuggestion = Boolean(sub.aiDraftScore !== undefined || sub.aiDraftFeedback);
              const isOpened = Boolean(openedIds[sub.id]);
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => selectSubmission(sub)}
                  className={`w-full text-left rounded-2xl border p-4 transition-all space-y-2 cursor-pointer ${
                    isSelected
                      ? 'border-[#8A1F31] bg-[#FFF2EC] dark:bg-[#2C1A1F]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:border-[#8A1F31]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{sub.studentName}</span>
                    <StatusChip
                      label={
                        sub.status === 'Graded'
                          ? `${sub.score}/${sub.maxScore}`
                          : 'Waiting for teacher'
                      }
                      tone={sub.status === 'Graded' ? 'success' : 'warning'}
                    />
                  </div>
                  <p className="text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] line-clamp-2">
                    {sub.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
                    <StatusChip label={sub.levelId} tone="crimson" className="text-[10px] py-0 px-2" />
                    <span className="font-medium">{sub.className}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      {isSpeaking ? <Mic className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                      {isSpeaking && sub.isOptional !== false
                        ? 'Speaking (optional)'
                        : sub.assessmentType}
                    </span>
                    {hasAiSuggestion && sub.status !== 'Graded' && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFF6E0] text-[#8A5A12] text-[10px] font-medium">
                        <Sparkles className="w-2.5 h-2.5" />
                        AI draft: {sub.aiDraftScore ?? 'ready'}/{sub.maxScore}
                      </span>
                    )}
                    {isOpened && sub.status !== 'Graded' && (
                      <span className="text-[10px] text-[#2E8B57] font-medium">· Opened</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Submitted {formatMyanmarDateTime(sub.submittedAt)}
                    {sub.wordCount ? ` · ${sub.wordCount} words` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Marking Workspace */}
          {activeSubmission && (
            <div className="lg:col-span-7 hq-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <StatusChip label={activeSubmission.levelId} tone="crimson" />
                    <StatusChip label={activeSubmission.className} tone="neutral" />
                    <StatusChip
                      label={
                        activeSubmission.assessmentType === 'Speaking' &&
                        activeSubmission.isOptional !== false
                          ? 'Speaking (optional)'
                          : activeSubmission.assessmentType
                      }
                      tone="gold"
                    />
                  </div>
                  <h4 className="font-heading font-semibold text-lg">{activeSubmission.title}</h4>
                  <p className="text-xs text-[#6E6468] dark:text-[#A89CA0] mt-0.5">
                    Student: <strong>{activeSubmission.studentName}</strong> · Submitted{' '}
                    {formatMyanmarDateTime(activeSubmission.submittedAt)}
                  </p>
                  {activeSubmission.assessmentType === 'Speaking' &&
                    activeSubmission.isOptional !== false && (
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
                {activeSubmission.contentText && (
                  <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                      <span>Student response</span>
                      <span>{activeSubmission.wordCount || 0} words</span>
                    </div>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {activeSubmission.contentText}
                    </p>
                  </div>
                )}

                {activeSubmission.linkUrl && (
                  activeSubmission.linkUrl.startsWith('data:audio/') ? (
                    <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3.5 space-y-2">
                      <p className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                        Student Voice Recording
                      </p>
                      <audio controls src={activeSubmission.linkUrl} className="w-full" />
                    </div>
                  ) : (
                    <a
                      href={activeSubmission.linkUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF6E0] dark:bg-[#B7791F]/15 hover:bg-[#FAF5F4] text-xs font-medium transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Open Student Drive / Voice Note / Video Link
                    </a>
                  )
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
                    {activeSubmission.assessmentType === 'Speaking' ||
                    activeSubmission.rubricType === 'speaking'
                      ? 'Speaking Rubric'
                      : 'Writing Rubric'}{' '}
                    ({maxRubricPoints} pts)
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
                  <label className="text-xs font-semibold">
                    Teacher Feedback (Shown to student only after approval)
                  </label>
                  <button
                    type="button"
                    disabled={draftingAi}
                    onClick={handleDraftWithGemini}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#8A1F31] text-white hover:bg-[#701827] disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {draftingAi ? 'Drafting feedback…' : 'Draft score & feedback (AI)'}
                  </button>
                </div>

                {aiDraftMeta.isDraft && (
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF6E0] dark:bg-[#B7791F]/15 px-3.5 py-2.5 text-xs text-[#8A5A12] dark:text-[#F6D58E] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>Draft — teacher review required:</strong> Accept, edit, or replace this feedback before clicking Approve &amp; Release. Students never see unapproved AI drafts.
                    </span>
                  </div>
                )}

                {aiDraftMeta.error && (
                  <div className="rounded-xl border border-[#C4342D]/40 bg-[#FCEBEA] px-3.5 py-2.5 text-xs font-medium text-[#9E1F19]">
                    AI Draft unavailable: {aiDraftMeta.error}
                  </div>
                )}

                {commentBank.length > 0 && (
                  <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-white/5 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                        Comment Bank (click to insert, or type <code>#</code> below)
                      </span>
                      <span className="text-[10px] text-[#6E6468]">
                        {activeSubmission.levelId} · {activeSubmission.assessmentType}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {commentBank
                        .filter(
                          (cb) =>
                            cb.levelId === 'ALL' || cb.levelId === activeSubmission.levelId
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
                  Releases {Math.round((totalScore / maxRubricPoints) * 100)}% to Gradebook &amp; Audit Log.
                </p>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleApproveAndPublish}
                  className="hq-btn-primary text-xs disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {saving ? 'Releasing…' : 'Approve & Release Grade'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
