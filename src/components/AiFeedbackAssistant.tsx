import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from 'lucide-react';

export interface AiFeedbackCriterion {
  key: string;
  label: string;
  maxPoints: number;
  step?: number;
}

export interface AiFeedbackResult {
  draftFeedback: string;
  corrections?: string;
  highlights?: {
    goodPoint: string;
    fix: string;
    nextStep: string;
  };
  suggestedScores: Record<string, number>;
  suggestedScoresList: Array<{
    key: string;
    criterion: string;
    score: number;
    reason: string;
  }>;
}

interface AiFeedbackAssistantProps {
  /** Changes whenever teacher selects a different student/submission so stale drafts clear */
  contextKey: string;
  studentName: string;
  levelId?: string;
  assignmentTitle: string;
  assessmentType?: string;
  taskInstructions?: string;
  studentText?: string;
  attachmentInfo?: string;
  /** Optional data:image/..., data:audio/..., or blob: URL for multimodal review */
  mediaUrl?: string;
  scoreSummary?: string;
  currentScores?: Record<string, number | null | undefined>;
  rubricCriteria?: AiFeedbackCriterion[];
  currentFeedback: string;
  onChangeFeedback: (nextFeedback: string) => void;
  onApplyCorrections?: (correctionsText: string) => void;
  onApplySuggestedScores?: (scores: Record<string, number>) => void;
  disabled?: boolean;
  compact?: boolean;
}

async function resolveCompactMediaDataUrl(rawUrl?: string): Promise<string | undefined> {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:audio/')) {
    return trimmed.length <= 1_200_000 ? trimmed : undefined;
  }
  if (!trimmed.startsWith('blob:')) return undefined;
  try {
    const resp = await fetch(trimmed);
    const blob = await resp.blob();
    if (
      blob.size === 0 ||
      blob.size > 900_000 ||
      (!blob.type.startsWith('image/') && !blob.type.startsWith('audio/'))
    ) {
      return undefined;
    }
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : undefined;
        resolve(result && result.length <= 1_200_000 ? result : undefined);
      };
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export const AiFeedbackAssistant: React.FC<AiFeedbackAssistantProps> = ({
  contextKey,
  studentName,
  levelId,
  assignmentTitle,
  assessmentType,
  taskInstructions,
  studentText,
  attachmentInfo,
  mediaUrl,
  scoreSummary,
  currentScores,
  rubricCriteria = [],
  currentFeedback,
  onChangeFeedback,
  onApplyCorrections,
  onApplySuggestedScores,
  disabled = false,
  compact = false,
}) => {
  const [loadingMode, setLoadingMode] = useState<'draft' | 'polish' | 'shorter' | 'bilingual' | null>(
    null
  );
  const [showOptions, setShowOptions] = useState(false);
  const [teacherNotes, setTeacherNotes] = useState('');
  const [language, setLanguage] = useState<'en' | 'en_my' | 'my'>('en');
  const [tone, setTone] = useState<'warm' | 'concise' | 'detailed'>('warm');

  const [result, setResult] = useState<AiFeedbackResult | null>(null);
  const [pendingReplaceDraft, setPendingReplaceDraft] = useState<string | null>(null);
  const [previousFeedbackSnapshot, setPreviousFeedbackSnapshot] = useState<string | null>(null);
  const [scoresAppliedNotice, setScoresAppliedNotice] = useState(false);
  const [correctionsAppliedNotice, setCorrectionsAppliedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Reset AI assistant state whenever the teacher switches assignments/students
  useEffect(() => {
    setResult(null);
    setPendingReplaceDraft(null);
    setPreviousFeedbackSnapshot(null);
    setScoresAppliedNotice(false);
    setCorrectionsAppliedNotice(false);
    setErrorMsg(null);
    setTeacherNotes('');
  }, [contextKey]);

  const runAiRequest = async (mode: 'draft' | 'polish' | 'shorter' | 'bilingual') => {
    if (disabled || loadingMode) return;
    setLoadingMode(mode);
    setErrorMsg(null);
    setScoresAppliedNotice(false);
    setCorrectionsAppliedNotice(false);

    try {
      const compactMediaDataUrl = await resolveCompactMediaDataUrl(mediaUrl);

      const response = await fetch('/api/gemini/draft-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName,
          levelId,
          title: assignmentTitle,
          assessmentType,
          taskInstructions,
          contentText: studentText,
          attachmentInfo,
          mediaDataUrl: compactMediaDataUrl,
          scoreSummary,
          currentScores,
          teacherNotes: teacherNotes.trim() || undefined,
          existingFeedback: currentFeedback.trim() || undefined,
          mode,
          language: mode === 'bilingual' ? 'en_my' : language,
          tone: mode === 'shorter' ? 'concise' : tone,
          criteria: rubricCriteria.map((c) => ({
            key: c.key,
            label: c.label,
            maxPoints: c.maxPoints,
            step: c.step,
          })),
        }),
      });

      const rawText = await response.text();
      let data: Partial<AiFeedbackResult> & { error?: string } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Partial<AiFeedbackResult> & { error?: string }) : {};
      } catch {
        data = {};
      }

      if (!response.ok) {
        if (data.error) {
          throw new Error(data.error);
        }
        if (response.status === 504 || response.status === 502) {
          throw new Error('The AI server timed out. Please tap Try again.');
        }
        if (response.status === 413) {
          throw new Error('The attachment was too large to send. Please tap Try again.');
        }
        throw new Error(
          `Could not draft AI feedback (HTTP ${response.status}). Please try again.`
        );
      }

      const nextResult: AiFeedbackResult = {
        draftFeedback: (data.draftFeedback || '').trim(),
        corrections: (data.corrections || '').trim() || undefined,
        highlights: data.highlights,
        suggestedScores: data.suggestedScores || {},
        suggestedScoresList: Array.isArray(data.suggestedScoresList) ? data.suggestedScoresList : [],
      };
      setResult(nextResult);

      if (nextResult.draftFeedback) {
        const hadExistingText = currentFeedback.trim().length > 0;
        if (!hadExistingText || mode !== 'draft') {
          setPreviousFeedbackSnapshot(currentFeedback);
          setPendingReplaceDraft(null);
          onChangeFeedback(nextResult.draftFeedback);
        } else {
          // Teacher already wrote feedback: never overwrite silently — offer Replace or Append
          setPendingReplaceDraft(nextResult.draftFeedback);
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not draft AI feedback right now. Please try again.'
      );
    } finally {
      setLoadingMode(null);
    }
  };

  const handleUndo = () => {
    if (previousFeedbackSnapshot === null) return;
    onChangeFeedback(previousFeedbackSnapshot);
    setPreviousFeedbackSnapshot(null);
  };

  const handleInsertHighlights = () => {
    if (!result?.highlights) return;
    const { goodPoint, fix, nextStep } = result.highlights;
    const block = [
      goodPoint ? `Strength: ${goodPoint}` : '',
      fix ? `To fix: ${fix}` : '',
      nextStep ? `Next step: ${nextStep}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    if (!block) return;
    setPreviousFeedbackSnapshot(currentFeedback);
    onChangeFeedback(currentFeedback.trim() ? `${currentFeedback.trim()}\n\n${block}` : block);
  };

  const isBusy = loadingMode !== null;
  const hasExistingFeedback = currentFeedback.trim().length > 0;

  return (
    <div
      className={`rounded-xl border border-[#8A1F31]/25 bg-[#FFF9F7] dark:bg-[#23191D] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      {/* Primary Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || isBusy}
            onClick={() => void runAiRequest('draft')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8A1F31] hover:bg-[#6E1726] disabled:opacity-55 text-white text-xs font-semibold min-h-[34px] transition-colors cursor-pointer"
          >
            {loadingMode === 'draft' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {loadingMode === 'draft'
              ? 'Drafting...'
              : result
                ? 'Draft again with AI'
                : 'Draft feedback with AI'}
          </button>

          {hasExistingFeedback && (
            <>
              <button
                type="button"
                disabled={disabled || isBusy}
                onClick={() => void runAiRequest('polish')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#3A2F33] bg-white dark:bg-[#1B1518] hover:border-[#8A1F31] disabled:opacity-50 text-[11px] font-medium text-[#1F1A1C] dark:text-[#F4EDEF] min-h-[34px] cursor-pointer"
              >
                {loadingMode === 'polish' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Wand2 className="w-3 h-3 text-[#8A1F31]" />
                )}
                Polish
              </button>
              <button
                type="button"
                disabled={disabled || isBusy}
                onClick={() => void runAiRequest('shorter')}
                className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#3A2F33] bg-white dark:bg-[#1B1518] hover:border-[#8A1F31] disabled:opacity-50 text-[11px] font-medium text-[#1F1A1C] dark:text-[#F4EDEF] min-h-[34px] cursor-pointer"
              >
                {loadingMode === 'shorter' ? 'Shortening...' : 'Shorter'}
              </button>
              <button
                type="button"
                disabled={disabled || isBusy}
                onClick={() => void runAiRequest('bilingual')}
                className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#3A2F33] bg-white dark:bg-[#1B1518] hover:border-[#8A1F31] disabled:opacity-50 text-[11px] font-medium text-[#1F1A1C] dark:text-[#F4EDEF] min-h-[34px] cursor-pointer"
              >
                {loadingMode === 'bilingual' ? 'Adding...' : '+ Myanmar'}
              </button>
            </>
          )}

          {previousFeedbackSnapshot !== null && (
            <button
              type="button"
              disabled={disabled || isBusy}
              onClick={handleUndo}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#3A2F33] bg-white dark:bg-[#1B1518] hover:border-[#8A1F31] text-[11px] font-medium text-[#6E6468] dark:text-[#C5B9BD] min-h-[34px] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Undo
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => setShowOptions((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6468] dark:text-[#B8ACB0] hover:text-[#8A1F31] cursor-pointer"
        >
          <SlidersHorizontal className="w-3 h-3" />
          Guide AI
          {showOptions ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {/* Optional Teacher Guidance, Language & Tone Controls */}
      {showOptions && (
        <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#352A2E] space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#6E6468] dark:text-[#B8ACB0] shrink-0">
                Language:
              </span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'en' | 'en_my' | 'my')}
                className="hq-input text-xs py-1 flex-1"
              >
                <option value="en">English</option>
                <option value="en_my">English + Myanmar summary</option>
                <option value="my">Myanmar (Burmese)</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#6E6468] dark:text-[#B8ACB0] shrink-0">
                Style:
              </span>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as 'warm' | 'concise' | 'detailed')}
                className="hq-input text-xs py-1 flex-1"
              >
                <option value="warm">Warm &amp; balanced</option>
                <option value="concise">Short &amp; quick</option>
                <option value="detailed">Detailed with tips</option>
              </select>
            </div>
          </div>

          <input
            type="text"
            value={teacherNotes}
            onChange={(e) => setTeacherNotes(e.target.value)}
            placeholder="Optional note for AI (e.g. praise vocabulary, mention past tense, speaking clarity...)"
            className="hq-input text-xs w-full py-1.5"
          />
        </div>
      )}

      {/* Error State */}
      {errorMsg && (
        <div className="rounded-lg border border-[#C4342D]/35 bg-[#FDF2F2] dark:bg-[#2F181A] px-3 py-2 text-xs text-[#9E1F19] dark:text-[#FF948E] flex flex-wrap items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void runAiRequest('draft')}
            className="px-2.5 py-1 rounded bg-white dark:bg-[#1F1A1D] border border-[#C4342D]/40 text-[11px] font-semibold cursor-pointer"
          >
            Try again
          </button>
        </div>
      )}

      {/* Safe Replace / Append Banner when teacher already had text */}
      {pendingReplaceDraft && (
        <div className="rounded-lg border border-[#8A1F31]/30 bg-white dark:bg-[#1A1517] p-3 space-y-2 text-xs">
          <div className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">
            New AI draft ready (your existing text was kept safe):
          </div>
          <p className="text-[#1F1A1C] dark:text-[#F4EDEF] whitespace-pre-wrap leading-relaxed">
            {pendingReplaceDraft}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setPreviousFeedbackSnapshot(currentFeedback);
                onChangeFeedback(pendingReplaceDraft);
                setPendingReplaceDraft(null);
              }}
              className="px-2.5 py-1 rounded-md bg-[#8A1F31] text-white font-semibold text-[11px] cursor-pointer"
            >
              Replace feedback
            </button>
            <button
              type="button"
              onClick={() => {
                setPreviousFeedbackSnapshot(currentFeedback);
                onChangeFeedback(`${currentFeedback.trim()}\n\n${pendingReplaceDraft}`);
                setPendingReplaceDraft(null);
              }}
              className="px-2.5 py-1 rounded-md border border-[#EFE5E3] dark:border-[#3A2F33] bg-[#FCF8F7] dark:bg-[#231C1F] font-semibold text-[11px] cursor-pointer"
            >
              Append below mine
            </button>
            <button
              type="button"
              onClick={() => setPendingReplaceDraft(null)}
              className="px-2 py-1 text-[11px] text-[#6E6468] hover:underline cursor-pointer"
            >
              Keep mine
            </button>
          </div>
        </div>
      )}

      {/* Structured AI Suggestions (Highlights, Corrections, Suggested Rubric Scores) */}
      {result && (
        <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#352A2E] space-y-2.5 text-xs">
          <p className="text-[11px] text-[#6E6468] dark:text-[#B8ACB0]">
            AI draft placed in the feedback box — edit freely before returning to the student.
          </p>

          {result.highlights && (
            <div className="rounded-lg border border-[#EFE5E3] dark:border-[#352A2E] bg-white dark:bg-[#1B1518] p-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[11px] text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Key teaching points
                </span>
                <button
                  type="button"
                  onClick={handleInsertHighlights}
                  className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline cursor-pointer"
                >
                  + Insert into feedback
                </button>
              </div>
              {result.highlights.goodPoint && (
                <p className="text-[11px] text-[#1F1A1C] dark:text-[#E5DCE0]">
                  <span className="font-semibold text-[#1F6A41] dark:text-[#7BE0A8]">Strength:</span>{' '}
                  {result.highlights.goodPoint}
                </p>
              )}
              {result.highlights.fix && (
                <p className="text-[11px] text-[#1F1A1C] dark:text-[#E5DCE0]">
                  <span className="font-semibold text-[#9A5B13] dark:text-[#F0B45A]">Fix:</span>{' '}
                  {result.highlights.fix}
                </p>
              )}
              {result.highlights.nextStep && (
                <p className="text-[11px] text-[#1F1A1C] dark:text-[#E5DCE0]">
                  <span className="font-semibold text-[#8A1F31] dark:text-[#FF8FA3]">Next step:</span>{' '}
                  {result.highlights.nextStep}
                </p>
              )}
            </div>
          )}

          {result.corrections && (
            <div className="rounded-lg border border-[#EFE5E3] dark:border-[#352A2E] bg-white dark:bg-[#1B1518] p-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[11px] text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Suggested corrections
                </span>
                {onApplyCorrections ? (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyCorrections(result.corrections || '');
                      setCorrectionsAppliedNotice(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline cursor-pointer"
                  >
                    {correctionsAppliedNotice ? (
                      <>
                        <Check className="w-3 h-3" /> Added to Corrections
                      </>
                    ) : (
                      'Use in Corrections box'
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviousFeedbackSnapshot(currentFeedback);
                      onChangeFeedback(
                        currentFeedback.trim()
                          ? `${currentFeedback.trim()}\n\nCorrections:\n${result.corrections}`
                          : `Corrections:\n${result.corrections}`
                      );
                    }}
                    className="text-[11px] font-semibold text-[#8A1F31] dark:text-[#FF8FA3] hover:underline cursor-pointer"
                  >
                    + Insert into feedback
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#1F1A1C] dark:text-[#E5DCE0] whitespace-pre-wrap">
                {result.corrections}
              </p>
            </div>
          )}

          {onApplySuggestedScores && result.suggestedScoresList.length > 0 && (
            <div className="rounded-lg border border-[#EFE5E3] dark:border-[#352A2E] bg-white dark:bg-[#1B1518] p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[11px] text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Suggested rubric scores (editable after applying)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onApplySuggestedScores(result.suggestedScores);
                    setScoresAppliedNotice(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#8A1F31] text-[#8A1F31] dark:text-[#FF8FA3] hover:bg-[#8A1F31]/10 text-[11px] font-semibold cursor-pointer"
                >
                  {scoresAppliedNotice ? (
                    <>
                      <Check className="w-3 h-3" /> Scores applied
                    </>
                  ) : (
                    'Apply suggested scores'
                  )}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {result.suggestedScoresList.map((sc) => {
                  const crit = rubricCriteria.find((c) => c.key === sc.key);
                  return (
                    <div
                      key={sc.key}
                      className="text-[11px] text-[#6E6468] dark:text-[#C5B9BD] bg-[#FCF8F7] dark:bg-[#231C1F] rounded px-2 py-1"
                    >
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {sc.criterion}: {sc.score}/{crit?.maxPoints ?? 5}
                      </span>
                      {sc.reason ? ` — ${sc.reason}` : ''}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
