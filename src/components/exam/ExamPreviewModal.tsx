import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Pencil,
  RotateCcw,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import type { ExamAttemptDoc, ExamStudentAnswerValue } from '../../types/exam';
import { type ExamStudioDraft, packExamDraftForFirestore } from '../../utils/examStudio';
import { gradeExamAttempt } from '../../utils/examGrading';
import { ExamQuestionRenderer } from './ExamQuestionRenderer';

interface ExamPreviewModalProps {
  draft: ExamStudioDraft;
  onEditQuestion?: (questionId: string) => void;
  onClose: () => void;
}

export const ExamPreviewModal: React.FC<ExamPreviewModalProps> = ({
  draft,
  onEditQuestion,
  onClose,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  const [viewport, setViewport] = useState<'phone' | 'ipad' | 'computer'>('computer');
  const [activeIndex, setActiveIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ExamStudentAnswerValue>>({});
  const [audioPlays, setAudioPlays] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);

  const orderedItems = useMemo(
    () =>
      [...draft.items].sort(
        (a, b) => a.partNumber - b.partNumber || a.orderIndex - b.orderIndex
      ),
    [draft.items]
  );

  const currentItem = orderedItems[activeIndex] || null;
  const currentPassage = currentItem?.passageId
    ? draft.passages.find((p) => p.id === currentItem.passageId)
    : undefined;
  const currentAudio = currentItem?.audioId
    ? draft.audioAssets.find((a) => a.id === currentItem.audioId)
    : undefined;
  const currentEssayTopic = currentItem?.type === 'essay' ? draft.essayTopics[0] : undefined;

  // In-memory auto-marking when teacher clicks "Submit preview" (zero Firestore writes)
  const previewGrade = useMemo(() => {
    if (!submitted) return null;
    const packed = packExamDraftForFirestore(draft, 1);
    const fakeAttempt = {
      id: 'preview_only',
      examId: draft.id,
      assignmentId: 'preview_only',
      levelId: draft.levelId,
      studentId: 'preview_only',
      studentName: 'Preview',
      teacherIds: draft.teacherIds,
      attemptNo: 1,
      status: 'submitted',
      startedAt: null,
      allowedMinutes: draft.durationMinutes,
      submittedAt: null,
      submittedOfflineLate: false,
      receiptCode: 'PREVIEW',
      assignedEssayTopicIndex: 0,
      optionOrderSeed: 'preview_seed',
      activeDeviceId: 'preview',
      answers,
      flaggedIds: [],
      listeningPlays: audioPlays,
      essayWritingLog: [],
      proctorLevel: 'standard',
      cameraMode: 'off',
      maxPhotosPerAttempt: 0,
      proctorConsentAt: null,
      proctorEvents: [],
      screenExitCount: 0,
      totalAwaySeconds: 0,
      deviceSwitchCount: 0,
      photoCount: 0,
      lockedByProctor: false,
      lockedAt: null,
      studentExplanation: '',
      teacherUnlockedAt: null,
      teacherEndedAt: null,
      teacherExtraMinutesAdded: 0,
      updatedAt: null,
    } as ExamAttemptDoc;

    return gradeExamAttempt({
      items: orderedItems,
      blueprint: draft.blueprint,
      keyDoc: { ...packed.key, updatedAt: null },
      attempt: fakeAttempt,
      essayRubric: {
        taskAndContent: null,
        organisation: null,
        grammarAndAccuracy: null,
        vocabularyAndTone: null,
      },
      fillBlankOverrides: {},
      passMarkPct: draft.passMarkPct,
      showAnswersAfterReturn: true,
    });
  }, [submitted, draft, orderedItems, answers, audioPlays]);

  const jumpToPart = (partNo: number) => {
    const idx = orderedItems.findIndex((i) => i.partNumber === partNo);
    if (idx >= 0) {
      setActiveIndex(idx);
      setSubmitted(false);
    }
  };

  const frameWidthClass =
    viewport === 'phone'
      ? 'max-w-[390px] mx-auto border-x border-stone-300 dark:border-slate-700'
      : viewport === 'ipad'
        ? 'max-w-[820px] mx-auto border-x border-stone-300 dark:border-slate-700'
        : 'max-w-5xl mx-auto';

  return (
    <div className="fixed inset-0 z-50 bg-stone-100 dark:bg-slate-950 flex flex-col overflow-hidden">
      {/* CLEAR PREVIEW BANNER */}
      <header className="bg-amber-900 text-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 text-sm font-semibold">
          <span className="px-2 py-0.5 bg-amber-200 text-amber-950 rounded text-xs font-bold tracking-wider">
            PREVIEW
          </span>
          <span className="truncate">
            {draft.title} ·{' '}
            {isMy
              ? 'အစမ်းကြည့်ရှုမှုတွင် ကင်မရာ မသုံးပါ။ ဒေတာ မသိမ်းပါ။'
              : 'The camera is not used in Preview. No data saved.'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Phone / iPad / Computer viewport toggles */}
          <div className="inline-flex rounded-md bg-amber-950/60 p-0.5 text-xs">
            {(
              [
                { id: 'phone', label: 'Phone', Icon: Smartphone },
                { id: 'ipad', label: 'iPad', Icon: Tablet },
                { id: 'computer', label: 'Computer', Icon: Monitor },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium ${
                  viewport === id ? 'bg-white text-stone-900' : 'text-amber-100 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-white text-stone-900 rounded text-xs font-semibold min-h-[36px]"
          >
            <X className="w-4 h-4" />
            {isMy ? 'ပိတ်မည်' : 'Exit preview'}
          </button>
        </div>
      </header>

      {/* Part Jumper Bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-stone-200 dark:border-slate-700 px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {draft.blueprint.map((bp) => {
            const count = orderedItems.filter((i) => i.partNumber === bp.partNumber).length;
            const isActive = !submitted && currentItem?.partNumber === bp.partNumber;
            return (
              <button
                key={bp.partNumber}
                type="button"
                disabled={count === 0}
                onClick={() => jumpToPart(bp.partNumber)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-40 ${
                  isActive
                    ? 'bg-rose-800 text-white'
                    : 'border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800'
                }`}
              >
                P{bp.partNumber} {bp.title} ({count})
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setSubmitted(true)}
          disabled={orderedItems.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white rounded text-xs font-medium min-h-[36px]"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {isMy ? 'အဖြေစစ်ကြည့်မည်' : 'Submit preview & see auto-marks'}
        </button>
      </div>

      {/* Main Preview Viewport */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className={`${frameWidthClass} bg-stone-50 dark:bg-slate-950 min-h-full p-4 rounded-lg`}>
          {orderedItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-stone-500">
              No questions in this exam yet. Add questions in the editor first.
            </div>
          ) : submitted && previewGrade ? (
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200 dark:border-slate-700">
                <div>
                  <h3 className="text-lg font-semibold text-stone-900 dark:text-slate-100">
                    Preview auto-marking result
                  </h3>
                  <p className="text-xs text-stone-500">
                    Automatic parts marked right away · Essays are marked by the teacher.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setAnswers({});
                    setActiveIndex(0);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs font-medium"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Try again
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm tabular-nums">
                <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700">
                  <div className="text-xs text-stone-500">Auto-marked score</div>
                  <div className="text-xl font-semibold text-stone-900 dark:text-slate-100 mt-0.5">
                    {previewGrade.autoScore} / {previewGrade.autoMaxScore}
                  </div>
                </div>
                <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700">
                  <div className="text-xs text-stone-500">Essay (teacher-marked)</div>
                  <div className="text-xl font-semibold text-stone-900 dark:text-slate-100 mt-0.5">
                    — / {previewGrade.essayMaxScore}
                  </div>
                </div>
                <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700">
                  <div className="text-xs text-stone-500">Questions answered</div>
                  <div className="text-xl font-semibold text-stone-900 dark:text-slate-100 mt-0.5">
                    {Object.keys(answers).length} / {orderedItems.length}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-stone-200 dark:divide-slate-700 border border-stone-200 dark:border-slate-700 rounded-md">
                {previewGrade.questionOutcomes.map((out, idx) => (
                  <div
                    key={out.questionId}
                    className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold">Q{idx + 1}:</span>{' '}
                      <span className="text-stone-700 dark:text-slate-300">
                        {orderedItems[idx]?.prompt}
                      </span>
                      {out.correctDisplay && (
                        <div className="text-emerald-700 dark:text-emerald-300 mt-0.5">
                          Right answer: {out.correctDisplay}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-semibold tabular-nums ${
                          out.correct
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {out.earned} / {out.max}
                      </span>
                      {onEditQuestion && (
                        <button
                          type="button"
                          onClick={() => onEditQuestion(out.questionId)}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded hover:bg-stone-50 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : currentItem ? (
            <div className="space-y-4">
              {onEditQuestion && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onEditQuestion(currentItem.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-md text-xs font-medium text-stone-800 dark:text-slate-200 hover:bg-stone-50"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {isMy ? 'ဒီမေးခွန်းကို ပြင်မည်' : 'Edit this question'}
                  </button>
                </div>
              )}

              <ExamQuestionRenderer
                item={currentItem}
                questionNumber={activeIndex + 1}
                totalQuestions={orderedItems.length}
                answer={answers[currentItem.id]}
                onChangeAnswer={(val) =>
                  setAnswers((prev) => ({ ...prev, [currentItem.id]: val }))
                }
                optionOrderSeed="preview_seed"
                passage={currentPassage}
                audioAsset={currentAudio}
                audioPlaysUsed={currentAudio ? audioPlays[currentAudio.id] || 0 : 0}
                onIncrementAudioPlay={(aid) =>
                  setAudioPlays((prev) => ({ ...prev, [aid]: (prev[aid] || 0) + 1 }))
                }
                essayTopic={currentEssayTopic}
                fontSizeScale="md"
                darkMode={false}
              />

              {/* Prev / Next Navigation */}
              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-md text-sm font-medium disabled:opacity-40 min-h-[44px]"
                >
                  <ChevronLeft className="w-4 h-4" /> Previous
                </button>
                <span className="text-xs text-stone-500 tabular-nums">
                  {activeIndex + 1} / {orderedItems.length}
                </span>
                <button
                  type="button"
                  disabled={activeIndex >= orderedItems.length - 1}
                  onClick={() =>
                    setActiveIndex((i) => Math.min(orderedItems.length - 1, i + 1))
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium disabled:opacity-40 min-h-[44px]"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
};
