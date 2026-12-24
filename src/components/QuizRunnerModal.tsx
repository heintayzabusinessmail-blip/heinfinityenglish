import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lightbulb,
  Mic,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Square,
  Star,
  Trophy,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { Quiz, QuizAnswerRecord, QuizQuestion, SpeakingMode } from '../types/hq';
import { getScoreTone } from '../utils/assessment';
import { STUDENT_SAVE_ERROR_MSG, logStudentSaveError } from '../utils/firestoreQuotaGuard';
import {
  deterministicShuffle,
  flattenQuizQuestions,
  formatLevelDisplayCode,
  gradeAdvancedQuiz,
  gradeSingleQuestion,
  isPassageHeaderOnly,
  isQuestionHiddenForStudent,
  isQuestionOptional,
  isSpeakingQuestion,
  LETTERS,
  normalizeQuestionType,
  QUESTION_TYPE_META,
} from '../utils/quizEngine';
import { isServerGradableB2QuestionId } from '../utils/b2BankLoader';
import { auth } from '../firebase/config';
import {
  isFirestoreAssetUrl,
  uploadFileToFirestoreChunks,
  useResolvedAssetUrlMap,
} from '../utils/firestoreAssetStorage';
import { StatusChip } from './StatusChip';

export interface QuizRunnerOpenResponse {
  submissionId: string;
  questionId: string;
  questionType: 'short_answer' | 'writing' | 'speaking';
  prompt: string;
  responseText: string;
  linkUrl?: string;
  wordCount: number;
  maxPoints: number;
  isOptional?: boolean;
}

export interface QuizRunnerSubmitPayload {
  attemptId: string;
  answers: QuizAnswerRecord[];
  questionIds?: string[];
  score: number;
  maxScore: number;
  scorePct: number;
  timeTakenSeconds: number;
  starsEarned?: number;
  xpEarned?: number;
  teacherReviewNeeded?: boolean;
  optionalSpeakingStatus?: 'none' | 'not_done' | 'waiting_teacher';
  optionalSpeakingMaxScore?: number;
  openResponses?: QuizRunnerOpenResponse[];
}

function makeClientDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function makeDeterministicSubId(attemptId: string, questionId: string): string {
  const base = attemptId.replace(/^qa_/, 'sub_').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanQ = questionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${base}_${cleanQ}`.slice(0, 128);
}

interface QuizRunnerModalProps {
  quiz: Quiz;
  classId?: string;
  classDefaultSpeakingMode?: SpeakingMode;
  onClose: () => void;
  onSubmitAttempt: (result: QuizRunnerSubmitPayload) => Promise<void>;
  onRebuildForTryAgain?: (lastResult: QuizRunnerSubmitPayload) => boolean | void;
  studentSeed?: string;
  onLiveProgressChange?: (info: {
    setId: string;
    title: string;
    lessonCode?: string;
    questionIndex: number;
    totalQuestions: number;
    scoreSoFar: number;
    answeredCount: number;
  }) => void;
  onQuestionAnswered?: (info: {
    questionId: string;
    questionIndex: number;
    totalQuestions: number;
    isCorrect: boolean;
    timeTakenSec: number;
  }) => void;
  onSkipSpeaking?: (info: {
    questionId: string;
    questionIndex: number;
    totalQuestions: number;
  }) => void;
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

function hasAnswerValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.some((x) => String(x || '').trim().length > 0);
  if (typeof val === 'object') {
    return Object.values(val as Record<string, unknown>).some((v) => String(v || '').trim().length > 0);
  }
  return false;
}

// Browser MediaRecorder speaking component with unlimited duration + cloud chunked upload + audio playback
const SpeakingRecorderControl: React.FC<{
  value: string;
  onChange: (nextVal: string) => void;
  timeLimitSec?: number;
  prepTip?: string;
  isOptional?: boolean;
}> = ({ value, onChange, prepTip, isOptional = true }) => {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const isAudioDataUrl = value.startsWith('data:audio/');
  const isCloudAudioUrl = isFirestoreAssetUrl(value);
  const hasRecordedAudio = isAudioDataUrl || isCloudAudioUrl || Boolean(localPreviewUrl);
  const resolvedUrls = useResolvedAssetUrlMap(isCloudAudioUrl ? [value] : []);
  const playbackSrc =
    localPreviewUrl ||
    (isAudioDataUrl ? value : isCloudAudioUrl ? resolvedUrls[value] || '' : '');

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (localPreviewUrl && localPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const startRecording = async () => {
    setRecError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setRecError(
        'Microphone recording is not supported in this browser. You can paste a Vocaroo / Drive link or type your response below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size === 0) return;

        // Immediate local playback preview
        const preview = URL.createObjectURL(blob);
        setLocalPreviewUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return preview;
        });

        // Enforce 2 MB cap on voice recordings (at 32 kbps Opus, 2 MB is ~8 minutes of clear speech)
        if (blob.size > 2 * 1024 * 1024) {
          setRecError(
            'This voice recording is larger than 2 MB. Please record a shorter clip or paste a Google Drive / Vocaroo link below.'
          );
          return;
        }

        // Upload recording via Firestore chunked storage (bounded to 2 MB)
        const uid = auth.currentUser?.uid;
        if (uid) {
          setUploading(true);
          setUploadPct(5);
          try {
            const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
            const file = new File([blob], `speaking_voice_${Date.now()}.${ext}`, { type: mime });
            const uploaded = await uploadFileToFirestoreChunks({
              file,
              scope: 'speaking_practice',
              onProgress: (pct) => {
                setUploadPct(pct);
              },
            });
            onChange(uploaded.url);
          } catch (err) {
            // Fallback to inline data URL for small clips if offline
            if (blob.size <= 500_000) {
              const reader = new FileReader();
              reader.onloadend = () => {
                const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                if (dataUrl) onChange(dataUrl);
              };
              reader.readAsDataURL(blob);
            } else {
              const msg = err instanceof Error ? err.message : 'Upload failed';
              setRecError(`Could not save recording (${msg}). Please try again or paste a voice-note link below.`);
            }
          } finally {
            setUploading(false);
          }
        } else {
          // Local demo / guest fallback
          const reader = new FileReader();
          reader.onloadend = () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            if (dataUrl) onChange(dataUrl);
          };
          reader.readAsDataURL(blob);
        }
      };

      mediaRecorderRef.current = recorder;
      setElapsedSec(0);
      recorder.start(1000);
      setRecording(true);

      // Unlimited recording — count up freely until student clicks Stop
      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      setRecError(
        'Microphone permission was blocked. Please allow microphone access or paste a voice-note link / transcript below.'
      );
    }
  };

  return (
    <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!recording ? (
            <button
              type="button"
              disabled={uploading}
              onClick={() => void startRecording()}
              className="hq-btn-primary text-xs py-2 px-3.5 disabled:opacity-50"
            >
              <Mic className="w-3.5 h-3.5" />
              {uploading
                ? `Saving recording… ${uploadPct}%`
                : hasRecordedAudio
                  ? 'Re-record voice answer'
                  : 'Record voice answer'}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C4342D] text-white text-xs font-semibold cursor-pointer"
            >
              <Square className="w-3 h-3 fill-white" />
              Stop recording
            </button>
          )}
          <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#6E6468] dark:text-[#A89CA0]">
            <Clock className="w-3.5 h-3.5 text-[#8A1F31]" />
            {recording
              ? `Recording ${formatDuration(elapsedSec)} · No time limit`
              : 'Unlimited time · Stop when finished'}
          </span>
        </div>
        <span className="text-[11px] font-medium text-[#8A1F31] dark:text-[#E0596F]">
          {isOptional
            ? 'Optional · Marked separately (never lowers your %)'
            : 'Sent to Teacher Marking Queue'}
        </span>
      </div>

      {prepTip && (
        <p className="text-xs text-[#6E6468] dark:text-[#CFC3C7]">
          <strong>Prep tip:</strong> {prepTip}
        </p>
      )}

      {uploading && (
        <div className="rounded-lg bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#B7791F]/30 px-3 py-2 text-xs text-[#8A5A12] dark:text-[#F6D58E] font-medium">
          Saving your voice recording ({uploadPct}%) — please wait a moment before submitting…
        </div>
      )}

      {playbackSrc && (
        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-medium text-[#2E8B57]">
            Voice recording ready ✓ Listen back before submitting:
          </p>
          <audio controls src={playbackSrc} className="w-full h-9" />
        </div>
      )}

      {recError && (
        <p className="text-xs text-[#C4342D] bg-[#FCEBEA] border border-[#C4342D]/30 rounded-lg px-3 py-2">
          {recError}
        </p>
      )}

      <div className="pt-1 border-t border-[#EFE5E3]/70 dark:border-[#2E272B] space-y-1">
        <label className="block text-[11px] text-[#6E6468] dark:text-[#A89CA0]">
          Or paste a Vocaroo / Google Drive link, or type your speaking notes:
        </label>
        <input
          type="text"
          value={isAudioDataUrl || isCloudAudioUrl ? '' : value}
          onChange={(e) => {
            setLocalPreviewUrl(null);
            onChange(e.target.value);
          }}
          placeholder={
            hasRecordedAudio
              ? 'Recording attached above (typing here will replace it)'
              : 'https://voca.ro/... or type your spoken answer'
          }
          className="hq-input text-xs"
        />
      </div>
    </div>
  );
};

export const QuizRunnerModal: React.FC<QuizRunnerModalProps> = ({
  quiz,
  classId,
  classDefaultSpeakingMode,
  onClose,
  onSubmitAttempt,
  onRebuildForTryAgain,
  studentSeed = 'student',
  onLiveProgressChange,
  onQuestionAnswered,
  onSkipSpeaking,
}) => {
  const { t, i18n } = useTranslation();
  const isMy = i18n.language === 'my';
  const storageKey = `hq_quiz_autosave_${quiz.id}`;
  const isPractice = (quiz.mode || 'practice') === 'practice';
  const onePerPage = quiz.displayMode === 'one_per_page';

  // Active question list (can shrink to missed questions for "Practise my mistakes"!)
  const [mistakeIds, setMistakeIds] = useState<string[] | null>(null);
  const [attemptKey, setAttemptKey] = useState(0);
  const [dragOrderIndex, setDragOrderIndex] = useState<number | null>(null);
  const [skippedIds, setSkippedIds] = useState<Record<string, boolean>>({});

  const orderedTopQuestions = useMemo(() => {
    const rawBase = quiz.questions || [];
    // Propagate groupId passages from reading_passage header rows & exclude scoreless passage-only header rows and hidden questions (e.g. Speaking: Hidden)
    const passageByGroup = new Map<string, string>();
    rawBase.forEach((q) => {
      if (q.groupId && q.passageText && q.passageText.trim()) {
        passageByGroup.set(q.groupId, q.passageText.trim());
      }
    });
    const base = rawBase
      .filter(
        (q) =>
          !isPassageHeaderOnly(q) &&
          !isQuestionHiddenForStudent(q, quiz, classId, classDefaultSpeakingMode)
      )
      .map((q) => {
        const withPassage =
          q.groupId && !q.passageText && passageByGroup.has(q.groupId)
            ? { ...q, passageText: passageByGroup.get(q.groupId) }
            : q;
        if (withPassage.subQuestions && withPassage.subQuestions.length > 0) {
          return {
            ...withPassage,
            subQuestions: withPassage.subQuestions.filter(
              (sub) => !isQuestionHiddenForStudent(sub, quiz, classId, classDefaultSpeakingMode)
            ),
          };
        }
        return withPassage;
      });

    const list = quiz.shuffleQuestions
      ? deterministicShuffle(base, `${quiz.id}_${studentSeed}_${attemptKey}`)
      : base;
    if (mistakeIds && mistakeIds.length > 0) {
      return flattenQuizQuestions(list).filter((q) => mistakeIds.includes(q.id));
    }
    return list;
  }, [quiz, classId, classDefaultSpeakingMode, studentSeed, mistakeIds, attemptKey]);

  const flatGradable = useMemo(
    () =>
      flattenQuizQuestions(orderedTopQuestions).filter(
        (q) => !isQuestionHiddenForStudent(q, quiz, classId, classDefaultSpeakingMode)
      ),
    [orderedTopQuestions, quiz, classId, classDefaultSpeakingMode]
  );

  const requiredQuestions = useMemo(
    () =>
      flatGradable.filter(
        (q) => !isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode)
      ),
    [flatGradable, quiz, classId, classDefaultSpeakingMode]
  );

  const optionalQuestions = useMemo(
    () =>
      flatGradable.filter((q) => isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode)),
    [flatGradable, quiz, classId, classDefaultSpeakingMode]
  );

  // Restore autosaved answers if available (only for questions in the current attempt draw)
  const initialDraft = useMemo(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const isEnvelope =
            'answers' in parsed &&
            parsed.answers &&
            typeof parsed.answers === 'object' &&
            !Array.isArray(parsed.answers);
          const rawAnswers = isEnvelope
            ? (parsed.answers as Record<string, unknown>)
            : (parsed as Record<string, unknown>);
          const savedAttemptId =
            isEnvelope && typeof parsed.attemptId === 'string' && parsed.attemptId.trim()
              ? parsed.attemptId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
              : null;
          const validIds = new Set(flatGradable.map((q) => q.id));
          const filtered: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(rawAnswers)) {
            if (validIds.has(k)) filtered[k] = v;
          }
          return { answers: filtered, attemptId: savedAttemptId };
        }
      }
    } catch {
      // ignore storage errors
    }
    return { answers: {} as Record<string, unknown>, attemptId: null as string | null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const [answers, setAnswers] = useState<Record<string, unknown>>(initialDraft.answers);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [showReviewScreen, setShowReviewScreen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [questionSecondsLeft, setQuestionSecondsLeft] = useState<number>(
    quiz.timeLimitMode === 'per_question' && quiz.perQuestionSeconds ? quiz.perQuestionSeconds : 0
  );
  const [savedIndicator, setSavedIndicator] = useState<string | null>(null);
  const [audioPlays, setAudioPlays] = useState<Record<string, number>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [practiceChecked, setPracticeChecked] = useState<Record<string, QuizAnswerRecord>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<QuizRunnerSubmitPayload | null>(null);
  const attemptIdRef = useRef<string>(initialDraft.attemptId || makeClientDocId('qa'));
  const submittingRef = useRef<boolean>(false);
  const autoSubmittedRef = useRef(false);
  const questionStartMsRef = useRef<Record<string, number>>({});
  const questionTimeSpentSecRef = useRef<Record<string, number>>({});

  // Determine timer settings (show timer ONLY if set)
  const hasQuizCountdown =
    quiz.timeLimitMode === 'quiz'
      ? (quiz.timeLimitMinutes || 0) > 0
      : !quiz.timeLimitMode && quiz.mode === 'test' && (quiz.timeLimitMinutes || 0) > 0;
  const totalQuizSeconds = hasQuizCountdown ? (quiz.timeLimitMinutes || 10) * 60 : 0;
  const remainingQuizSeconds = hasQuizCountdown ? Math.max(0, totalQuizSeconds - elapsedSeconds) : 0;
  const hasPerQuestionTimer =
    quiz.timeLimitMode === 'per_question' && (quiz.perQuestionSeconds || 0) > 0 && onePerPage;

  // Autosave answers + attemptId to localStorage so refresh always restores unsent answers with the same attemptId
  useEffect(() => {
    if (result) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            attemptId: attemptIdRef.current,
            answers,
          })
        );
        setSavedIndicator('Saved ✓');
      } catch {
        // ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [answers, result, storageKey]);

  // Reset per-question countdown when moving to a new page
  useEffect(() => {
    if (hasPerQuestionTimer && quiz.perQuestionSeconds) {
      setQuestionSecondsLeft(quiz.perQuestionSeconds);
    }
  }, [currentIndex, hasPerQuestionTimer, quiz.perQuestionSeconds]);

  // Elapsed timer + auto-submit on expiry
  useEffect(() => {
    if (result) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      if (hasPerQuestionTimer) {
        setQuestionSecondsLeft((prev) => {
          if (prev <= 1) {
            if (currentIndex < orderedTopQuestions.length - 1) {
              setCurrentIndex((i) => i + 1);
            }
            return quiz.perQuestionSeconds || 45;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [result, hasPerQuestionTimer, currentIndex, orderedTopQuestions.length, quiz.perQuestionSeconds]);

  // Track question view start timestamp for per-question timeTakenSec
  useEffect(() => {
    const activeQ = orderedTopQuestions[currentIndex];
    if (activeQ && !questionStartMsRef.current[activeQ.id]) {
      questionStartMsRef.current[activeQ.id] = Date.now();
    }
  }, [currentIndex, orderedTopQuestions]);

  // Emit live progress to parent tracker so teacher sees current question & score so far
  useEffect(() => {
    if (!onLiveProgressChange || result) return;
    const answeredIds = flatGradable.filter((q) => hasAnswerValue(answers[q.id]));
    const checkedVals = Object.values(practiceChecked);
    const correctSoFar = checkedVals.filter((r) => r.isCorrect).length;
    const scoreSoFar =
      checkedVals.length > 0
        ? Math.round((correctSoFar / checkedVals.length) * 100)
        : answeredIds.length > 0
        ? Math.round((answeredIds.length / Math.max(1, flatGradable.length)) * 100)
        : 0;
    onLiveProgressChange({
      setId: quiz.id,
      title: quiz.title,
      lessonCode: quiz.lessonCode || quiz.practiceCode,
      questionIndex: currentIndex,
      totalQuestions: Math.max(1, flatGradable.length),
      scoreSoFar,
      answeredCount: answeredIds.length,
    });
  }, [
    currentIndex,
    answers,
    practiceChecked,
    flatGradable,
    quiz.id,
    quiz.title,
    quiz.lessonCode,
    quiz.practiceCode,
    result,
    onLiveProgressChange,
  ]);

  const setAnswerFor = (qId: string, val: unknown) => {
    if (!questionStartMsRef.current[qId]) {
      questionStartMsRef.current[qId] = Date.now();
    } else {
      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - questionStartMsRef.current[qId]) / 1000)
      );
      questionTimeSpentSecRef.current[qId] = elapsedSec;
    }
    setAnswers((prev) => ({ ...prev, [qId]: val }));
    if (skippedIds[qId] && hasAnswerValue(val)) {
      setSkippedIds((prev) => {
        const next = { ...prev };
        delete next[qId];
        return next;
      });
    }
    if (practiceChecked[qId]) {
      setPracticeChecked((prev) => {
        const copy = { ...prev };
        delete copy[qId];
        return copy;
      });
    }
  };

  const handleSkipOptionalQuestion = (q: QuizQuestion) => {
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[q.id];
      return next;
    });
    setSkippedIds((prev) => ({ ...prev, [q.id]: true }));
    const qIdx = Math.max(0, flatGradable.findIndex((item) => item.id === q.id));
    onSkipSpeaking?.({
      questionId: q.id,
      questionIndex: qIdx + 1,
      totalQuestions: Math.max(1, flatGradable.length),
    });
    if (onePerPage) {
      if (currentIndex < orderedTopQuestions.length - 1) {
        setCurrentIndex((i) => i + 1);
      } else {
        setShowReviewScreen(true);
      }
    }
  };

  const handleCheckSinglePracticeQuestion = async (q: QuizQuestion, val: unknown) => {
    const startMs = questionStartMsRef.current[q.id] || Date.now();
    const spentSec =
      questionTimeSpentSecRef.current[q.id] ||
      Math.max(1, Math.round((Date.now() - startMs) / 1000));
    questionTimeSpentSecRef.current[q.id] = spentSec;
    const qIdx = Math.max(0, flatGradable.findIndex((item) => item.id === q.id));

    if (isServerGradableB2QuestionId(q.id)) {
      try {
        const res = await fetch('/api/practice/grade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: [
              {
                questionId: q.id,
                answer: val,
                isOptional: isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode),
              },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { answers?: QuizAnswerRecord[] };
          if (data.answers && data.answers[0]) {
            const gradedAns = data.answers[0];
            setPracticeChecked((prev) => ({ ...prev, [q.id]: gradedAns }));
            onQuestionAnswered?.({
              questionId: q.id,
              questionIndex: qIdx + 1,
              totalQuestions: Math.max(1, flatGradable.length),
              isCorrect: Boolean(gradedAns.isCorrect),
              timeTakenSec: spentSec,
            });
            return;
          }
        }
      } catch {
        // Fallback to local grading if question is custom or offline
      }
    }
    const rec = gradeSingleQuestion(q, val, {
      isOptional: isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode),
    });
    setPracticeChecked((prev) => ({ ...prev, [q.id]: rec }));
    onQuestionAnswered?.({
      questionId: q.id,
      questionIndex: qIdx + 1,
      totalQuestions: Math.max(1, flatGradable.length),
      isCorrect: Boolean(rec.isCorrect),
      timeTakenSec: spentSec,
    });
  };

  const handleSubmitFinal = async () => {
    if (submittingRef.current || submitting) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    const currentAttemptId = attemptIdRef.current;
    try {
      const effectiveQuiz: Quiz = mistakeIds
        ? { ...quiz, questions: orderedTopQuestions }
        : quiz;
      const flat = flattenQuizQuestions(effectiveQuiz.questions).filter(
        (q) => !isQuestionHiddenForStudent(q, effectiveQuiz, classId, classDefaultSpeakingMode)
      );
      const allServerGradable =
        flat.length > 0 && flat.every((q) => isServerGradableB2QuestionId(q.id));

      let graded = gradeAdvancedQuiz(effectiveQuiz, answers, classId, classDefaultSpeakingMode);

      if (allServerGradable) {
        try {
          const res = await fetch('/api/practice/grade', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              items: flat.map((q) => ({
                questionId: q.id,
                answer: answers[q.id] ?? '',
                isOptional: isQuestionOptional(
                  q,
                  effectiveQuiz,
                  classId,
                  classDefaultSpeakingMode
                ),
              })),
            }),
          });
          if (res.ok) {
            const serverGraded = (await res.json()) as typeof graded;
            if (Array.isArray(serverGraded.answers) && serverGraded.answers.length === flat.length) {
              graded = serverGraded;
            }
          }
        } catch {
          // Graceful fallback if dev server momentarily restarts
        }
      }

      // Collect open-ended responses (Writing, Speaking, Short Answer) for teacher marking queue
      // Skipped optional speaking answers are NEVER sent to the Marking Queue
      const openResponses: QuizRunnerOpenResponse[] = [];
      flatGradable.forEach((q) => {
        const norm = normalizeQuestionType(q.type);
        if (norm === 'writing' || norm === 'speaking' || norm === 'short_answer') {
          const raw = answers[q.id];
          const text = typeof raw === 'string' ? raw.trim() : '';
          if (text) {
            const isUrlOrAudio = /^https?:\/\//i.test(text) || text.startsWith('data:audio/');
            openResponses.push({
              submissionId: makeDeterministicSubId(currentAttemptId, q.id),
              questionId: q.id,
              questionType: norm,
              prompt: q.prompt,
              responseText: isUrlOrAudio && norm === 'speaking' ? 'Voice recording submitted' : text,
              linkUrl: isUrlOrAudio ? text : undefined,
              wordCount: isUrlOrAudio ? 0 : countWords(text),
              maxPoints: q.points || (norm === 'short_answer' ? 2 : 10),
              isOptional: isQuestionOptional(q, effectiveQuiz, classId, classDefaultSpeakingMode),
            });
          }
        }
      });

      const avgSecPerQ = Math.max(
        1,
        Math.round(elapsedSeconds / Math.max(1, graded.answers.length))
      );
      const enrichedAnswers: QuizAnswerRecord[] = graded.answers.map((ans) => {
        const qMatch = flatGradable.find((q) => q.id === ans.questionId);
        return {
          ...ans,
          timeTakenSec:
            questionTimeSpentSecRef.current[ans.questionId] || avgSecPerQ,
          questionPrompt: qMatch?.prompt
            ? qMatch.prompt.slice(0, 180)
            : undefined,
        };
      });

      const payload: QuizRunnerSubmitPayload = {
        attemptId: currentAttemptId,
        answers: enrichedAnswers,
        questionIds: flatGradable.map((q) => q.id),
        score: graded.score,
        maxScore: graded.maxScore,
        scorePct: graded.scorePct,
        timeTakenSeconds: elapsedSeconds,
        starsEarned: graded.starsEarned,
        xpEarned: graded.xpEarned,
        teacherReviewNeeded: graded.teacherReviewNeeded,
        optionalSpeakingStatus: graded.optionalSpeakingStatus,
        ...(graded.optionalSpeakingMaxScore
          ? { optionalSpeakingMaxScore: graded.optionalSpeakingMaxScore }
          : {}),
        openResponses,
      };

      // Record full attempt (and practice-mistakes rounds also update progress when quiz is a standalone mistakes quiz)
      if (!mistakeIds) {
        await onSubmitAttempt(payload);
      }
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      setShowReviewScreen(false);
      setResult(payload);
    } catch (err) {
      // Immediately persist answers + attemptId on device so refresh restores unsent work with the exact same ID
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            attemptId: currentAttemptId,
            answers,
          })
        );
      } catch {
        // ignore storage errors
      }
      logStudentSaveError(`QuizRunnerModal.submit:${quiz.id}`, err);
      setSubmitError(STUDENT_SAVE_ERROR_MSG);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Auto-submit if whole-quiz countdown hits 0
  useEffect(() => {
    if (hasQuizCountdown && remainingQuizSeconds === 0 && elapsedSeconds > 0 && !result && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void handleSubmitFinal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasQuizCountdown, remainingQuizSeconds, elapsedSeconds, result]);

  const answeredCount = flatGradable.filter((q) => hasAnswerValue(answers[q.id])).length;
  const requiredAnsweredCount = requiredQuestions.filter((q) => hasAnswerValue(answers[q.id])).length;
  const unansweredRequiredCount = requiredQuestions.length - requiredAnsweredCount;
  const progressPct =
    requiredQuestions.length > 0
      ? Math.round((requiredAnsweredCount / requiredQuestions.length) * 100)
      : flatGradable.length > 0
        ? Math.round((answeredCount / flatGradable.length) * 100)
        : 0;

  const canShowDetailedAnswers = useMemo(() => {
    if (isPractice) return true;
    const policy = quiz.showAnswersMode || 'after_submit';
    if (policy === 'never') return false;
    if (policy === 'after_close') return Boolean(quiz.resultsReleased);
    return true;
  }, [isPractice, quiz.showAnswersMode, quiz.resultsReleased]);

  const startPracticeMistakes = () => {
    if (!result) return;
    const missed = result.answers
      .filter((a) => !a.isCorrect && !a.needsTeacherReview && !a.skipped)
      .map((a) => a.questionId);
    if (missed.length === 0) return;
    attemptIdRef.current = makeClientDocId('qa');
    setSubmitError(null);
    setMistakeIds(missed);
    setAnswers({});
    setSkippedIds({});
    setPracticeChecked({});
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setResult(null);
    setShowReviewScreen(false);
    setAttemptKey((k) => k + 1);
  };

  const handleTryAgain = () => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore storage errors
    }
    if (onRebuildForTryAgain && result) {
      const rebuilt = onRebuildForTryAgain(result);
      if (rebuilt) return;
    }
    attemptIdRef.current = makeClientDocId('qa');
    setSubmitError(null);
    setMistakeIds(null);
    setAnswers({});
    setSkippedIds({});
    setPracticeChecked({});
    setRevealedHints({});
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setResult(null);
    setShowReviewScreen(false);
    setAttemptKey((k) => k + 1);
    autoSubmittedRef.current = false;
  };

  // Render an individual interactive question (all 16 types!)
  const renderInteractiveQuestion = (q: QuizQuestion, displayNum: string) => {
    const norm = normalizeQuestionType(q.type);
    const meta = QUESTION_TYPE_META[norm];
    const val = answers[q.id];
    const checkedRec = practiceChecked[q.id];

    // Reading Passage Set or Listening Audio Set wrapper
    if (norm === 'reading_set' || norm === 'listening_set') {
      const playsUsed = audioPlays[q.id] || 0;
      const maxPlays = q.playLimit || 0;
      const playBlocked = maxPlays > 0 && playsUsed >= maxPlays;

      return (
        <div
          key={q.id}
          className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                {norm === 'reading_set' ? 'Reading Passage' : 'Listening Task'} · {displayNum}
              </span>
              <h4 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5">
                {q.passageTitle || q.prompt}
              </h4>
            </div>
            <StatusChip label={meta.shortLabel} tone="neutral" />
          </div>

          {norm === 'reading_set' && q.passageText && (
            <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 text-sm leading-relaxed whitespace-pre-wrap text-[#1F1A1C] dark:text-[#F4EDEF]">
              {q.passageText}
            </div>
          )}

          {norm === 'listening_set' && (
            <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4 text-[#8A1F31]" />
                  Listen carefully before answering
                </span>
                {maxPlays > 0 && (
                  <span className="text-[#6E6468]">
                    Plays used: {playsUsed} / {maxPlays}
                  </span>
                )}
              </div>
              {q.audioUrl ? (
                playBlocked ? (
                  <p className="text-xs text-[#C4342D] font-medium">
                    Play limit reached ({maxPlays} plays). Answer the questions below from your notes.
                  </p>
                ) : (
                  <audio
                    controls
                    src={q.audioUrl}
                    onPlay={() =>
                      setAudioPlays((prev) => ({ ...prev, [q.id]: (prev[q.id] || 0) + 1 }))
                    }
                    className="w-full"
                  />
                )
              ) : (
                <p className="text-xs text-[#6E6468]">Audio track provided by your teacher in class.</p>
              )}
            </div>
          )}

          <div className="space-y-3 pt-1">
            {(q.subQuestions || []).map((sub, si) =>
              renderInteractiveQuestion(sub, `${displayNum}${LETTERS[si].toLowerCase()}`)
            )}
          </div>
        </div>
      );
    }

    // Prepare options with optional deterministic shuffle (stores ORIGINAL CSV letter so grading always matches!)
    const optionEntries = (q.options || []).map((text, idx) => ({
      letter: LETTERS[idx],
      text,
    }));
    const shouldShuffleOptions = quiz.shuffleOptions !== false;
    const shownOptions =
      shouldShuffleOptions && (norm === 'mcq' || norm === 'multi_select')
        ? deterministicShuffle(optionEntries, `${quiz.id}_${q.id}_${studentSeed}_${attemptKey}`)
        : optionEntries;

    // Detect multi-gap fill-in-the-blank from accepted_answers (`||`) or multiple `___` blanks in prompt
    const acceptedRaw = (q.acceptedAnswers || []).join('|');
    const gapGroups = acceptedRaw.includes('||') ? acceptedRaw.split('||') : [acceptedRaw];
    const promptBlankCount = norm === 'fill_blank' ? (q.prompt.match(/_{3,}/g) || []).length : 0;
    const gapCount = Math.max(1, gapGroups.length, promptBlankCount > 1 ? promptBlankCount : 1);

    const qIsOptional = isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode);
    const qIsSkipped = Boolean(skippedIds[q.id]) && !hasAnswerValue(val);

    return (
      <div
        key={q.id}
        className={`rounded-2xl border p-5 space-y-3.5 ${
          qIsSkipped
            ? 'border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4]/80 dark:bg-[#191518]'
            : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]'
        }`}
      >
        {/* Reading Passage / Transcript box shown cleanly above grouped questions */}
        {q.passageText && (
          <div className="rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-4 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Reading Passage
            </p>
            <div className="text-sm leading-relaxed whitespace-pre-wrap text-[#1F1A1C] dark:text-[#F4EDEF] max-h-60 overflow-y-auto pr-1">
              {q.passageText}
            </div>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-medium text-sm sm:text-[15px] text-[#1F1A1C] dark:text-[#F4EDEF] leading-relaxed">
              <span className="text-[#8A1F31] dark:text-[#E0596F] font-semibold mr-2 tabular-nums">
                {displayNum}.
              </span>
              {q.prompt}
              {q.baseWord && (
                <span className="ml-2 inline-block px-2 py-0.5 rounded-lg bg-[#FFF2EC] dark:bg-[#2C1A1F] border border-[#EFE5E3] dark:border-[#2E272B] font-mono text-xs font-semibold text-[#8A1F31]">
                  {q.baseWord}
                </span>
              )}
            </p>
            {/* Subtle Myanmar helper line under English question instructions when Myanmar is selected */}
            {isMy && (
              <p className="text-[11px] text-[#8A1F31]/85 dark:text-[#FF9EB0]/85 leading-relaxed">
                {t(`quiz.instructions.${norm}`, { defaultValue: '' })}
              </p>
            )}
            {norm === 'error_correction' && q.wrongSegment && (
              <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                Spot &amp; fix the underlined/mistaken part — type only the corrected word or phrase.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
            {qIsOptional && (
              <StatusChip label={t('quiz.optional')} tone="warning" className="text-[10px]" />
            )}
            <StatusChip label={meta.shortLabel} tone="neutral" className="text-[10px]" />
            {qIsOptional && isSpeakingQuestion(q) ? (
              <span className="text-[11px] font-medium text-[#6E6468]">
                {t('quiz.separateMark')}
              </span>
            ) : (
              (q.points ?? 1) > 0 && (
                <span className="text-[11px] font-medium text-[#6E6468] tabular-nums">
                  {q.points} pt{q.points === 1 ? '' : 's'}
                </span>
              )
            )}
            {qIsOptional && !qIsSkipped && (
              <button
                type="button"
                onClick={() => handleSkipOptionalQuestion(q)}
                className="px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4] dark:bg-white/5 hover:border-[#8A1F31] text-[11px] font-semibold text-[#6E6468] hover:text-[#8A1F31] cursor-pointer"
              >
                {t('quiz.skip')}
              </button>
            )}
          </div>
        </div>

        {qIsOptional && qIsSkipped && (
          <div className="rounded-xl bg-[#FFF2EC]/70 dark:bg-[#2A2023] border border-[#EFE5E3] dark:border-[#2E272B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#6E6468] dark:text-[#CFC3C7]">
              <strong>Skipped (optional)</strong> — this won&apos;t count in your score or block completion.
            </span>
            <button
              type="button"
              onClick={() =>
                setSkippedIds((prev) => {
                  const next = { ...prev };
                  delete next[q.id];
                  return next;
                })
              }
              className="text-xs font-semibold text-[#8A1F31] hover:underline cursor-pointer"
            >
              Answer instead
            </button>
          </div>
        )}

        {/* Optional Image / Audio / Video */}
        {q.imageUrl && (
          <img
            src={q.imageUrl}
            alt="Question visual"
            className="rounded-xl max-h-56 object-contain border border-[#EFE5E3] dark:border-[#2E272B]"
          />
        )}
        {(q.audioUrl || q.mediaUrl) && (
          <audio controls src={q.audioUrl || q.mediaUrl} className="w-full" />
        )}
        {q.videoUrl && (
          <a
            href={q.videoUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8A1F31] underline"
          >
            Watch video clip
          </a>
        )}

        {/* TYPE 1: Multiple Choice */}
        {norm === 'mcq' && shownOptions.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {shownOptions.map((opt, displayIdx) => {
              const selected = val === opt.letter;
              const displayLetter = LETTERS[displayIdx] || opt.letter;
              return (
                <button
                  key={opt.letter}
                  type="button"
                  onClick={() => setAnswerFor(q.id, opt.letter)}
                  className={`min-h-[46px] text-left px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-all flex items-center gap-3 cursor-pointer ${
                    selected
                      ? 'border-[#8A1F31] ring-2 ring-[#8A1F31]/20 bg-[#F9ECEE]/70 dark:bg-[#2C1A1F] text-[#8A1F31] dark:text-[#F4EDEF]'
                      : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417] text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31]/40'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-[#8A1F31] text-white'
                        : 'bg-[#FAF5F4] dark:bg-white/10 text-[#6E6468] dark:text-[#CFC3C7]'
                    }`}
                  >
                    {displayLetter}
                  </span>
                  <span>{opt.text}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* TYPE 2: Multi-Select */}
        {norm === 'multi_select' && shownOptions.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-[#6E6468]">Select all correct answers:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {shownOptions.map((opt) => {
                const current = Array.isArray(val) ? (val as string[]) : [];
                const selected = current.includes(opt.letter);
                return (
                  <button
                    key={opt.letter}
                    type="button"
                    onClick={() => {
                      const next = selected
                        ? current.filter((x) => x !== opt.letter)
                        : [...current, opt.letter].sort();
                      setAnswerFor(q.id, next);
                    }}
                    className={`min-h-[44px] text-left px-3.5 py-2 rounded-xl border text-sm font-medium transition-all flex items-center gap-3 cursor-pointer ${
                      selected
                        ? 'border-[#8A1F31] bg-[#F9ECEE]/70 dark:bg-[#2C1A1F] text-[#8A1F31] dark:text-[#F4EDEF]'
                        : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417]'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-md border text-[11px] flex items-center justify-center shrink-0 ${
                        selected ? 'bg-[#8A1F31] text-white border-[#8A1F31]' : 'border-[#CFC3C7]'
                      }`}
                    >
                      {selected ? '✓' : ''}
                    </span>
                    <span>
                      <strong>{opt.letter}.</strong> {opt.text}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TYPE 3: True / False / Not given */}
        {norm === 'true_false' && (
          <div className="flex flex-wrap gap-2.5">
            {(['True', 'False', ...(q.includeNotGiven ? ['Not given'] : [])] as string[]).map(
              (choice) => {
                const selected = val === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => setAnswerFor(q.id, choice)}
                    className={`min-h-[44px] px-5 py-2 rounded-xl border text-sm font-medium transition-all cursor-pointer ${
                      selected
                        ? 'border-[#8A1F31] bg-[#8A1F31] text-white'
                        : 'border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417] hover:border-[#8A1F31]/40'
                    }`}
                  >
                    {choice}
                  </button>
                );
              }
            )}
          </div>
        )}

        {/* TYPES 4, 9, 10: Fill in the blank, Word formation, Error correction */}
        {(norm === 'fill_blank' || norm === 'word_formation' || norm === 'error_correction') && (
          <div className="space-y-2">
            {gapCount > 1 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {Array.from({ length: gapCount }, (_, gi) => {
                  const arr = Array.isArray(val) ? [...(val as string[])] : Array(gapCount).fill('');
                  return (
                    <div key={gi}>
                      <label className="block text-[11px] font-medium text-[#6E6468] mb-1">
                        Gap {gi + 1}
                      </label>
                      <input
                        type="text"
                        value={arr[gi] || ''}
                        onChange={(e) => {
                          arr[gi] = e.target.value;
                          setAnswerFor(q.id, arr);
                        }}
                        placeholder={`Type answer for gap ${gi + 1}…`}
                        className="hq-input text-sm"
                        autoComplete="off"
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <input
                type="text"
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => setAnswerFor(q.id, e.target.value)}
                placeholder={
                  norm === 'word_formation'
                    ? `Change "${q.baseWord || 'the base word'}" to fit the sentence…`
                    : norm === 'error_correction'
                      ? 'Type the corrected word or phrase…'
                      : 'Type your answer…'
                }
                className="hq-input text-sm"
                autoComplete="off"
              />
            )}
          </div>
        )}

        {/* TYPE 5: Dropdown Gaps */}
        {norm === 'dropdown_gaps' && q.dropdownGaps && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {q.dropdownGaps.map((gap, gi) => {
              const arr = Array.isArray(val) ? [...(val as string[])] : Array(q.dropdownGaps!.length).fill('');
              return (
                <div key={gi}>
                  <label className="block text-xs font-medium text-[#6E6468] mb-1">
                    Gap [[{gi + 1}]]
                  </label>
                  <select
                    value={arr[gi] || ''}
                    onChange={(e) => {
                      arr[gi] = e.target.value;
                      setAnswerFor(q.id, arr);
                    }}
                    className="hq-input text-sm"
                  >
                    <option value="">Choose an answer…</option>
                    {gap.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}

        {/* TYPE 6: Matching Pairs */}
        {norm === 'matching' && q.matchingPairs && (
          <div className="space-y-2">
            {(() => {
              const rightChoices = deterministicShuffle(
                q.matchingPairs.map((p) => p.right),
                `${q.id}_match`
              );
              const currentMap =
                val && typeof val === 'object' && !Array.isArray(val)
                  ? { ...(val as Record<string, string>) }
                  : {};
              return q.matchingPairs.map((pair, pi) => (
                <div
                  key={pi}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] p-2.5"
                >
                  <span className="text-sm font-medium">{pair.left}</span>
                  <select
                    value={currentMap[pair.left] || ''}
                    onChange={(e) => {
                      currentMap[pair.left] = e.target.value;
                      setAnswerFor(q.id, currentMap);
                    }}
                    className="hq-input text-xs"
                  >
                    <option value="">Match with…</option>
                    {rightChoices.map((rc) => (
                      <option key={rc} value={rc}>
                        {rc}
                      </option>
                    ))}
                  </select>
                </div>
              ));
            })()}
          </div>
        )}

        {/* TYPE 7: Ordering / Sentence Builder (desktop drag-and-drop + mobile tap-to-order) */}
        {norm === 'ordering' && q.correctOrder && (
          <div className="space-y-3">
            {(() => {
              const chosen = Array.isArray(val) ? (val as string[]) : [];
              const pool = deterministicShuffle(q.correctOrder, `${q.id}_order_${attemptKey}`);
              // Track usage counts so duplicate words still work
              const chosenCounts: Record<string, number> = {};
              chosen.forEach((w) => {
                chosenCounts[w] = (chosenCounts[w] || 0) + 1;
              });
              const usedTracker: Record<string, number> = {};

              return (
                <>
                  <div className="min-h-[52px] rounded-xl border border-dashed border-[#8A1F31]/40 bg-[#FCF8F7] dark:bg-white/5 p-3 flex flex-wrap gap-1.5 items-center">
                    {chosen.length === 0 ? (
                      <span className="text-xs text-[#6E6468]">
                        Tap words below in order (or drag tiles here to rearrange)…
                      </span>
                    ) : (
                      chosen.map((word, wi) => (
                        <button
                          key={`${word}_${wi}`}
                          type="button"
                          draggable
                          onDragStart={() => setDragOrderIndex(wi)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragOrderIndex === null || dragOrderIndex === wi) return;
                            const next = [...chosen];
                            const [moved] = next.splice(dragOrderIndex, 1);
                            next.splice(wi, 0, moved);
                            setAnswerFor(q.id, next);
                            setDragOrderIndex(null);
                          }}
                          onDragEnd={() => setDragOrderIndex(null)}
                          onClick={() => setAnswerFor(q.id, chosen.filter((_, i) => i !== wi))}
                          title="Drag to reorder or tap to remove"
                          className="px-3 py-1.5 rounded-lg bg-[#8A1F31] text-white text-xs font-medium cursor-grab active:cursor-grabbing"
                        >
                          {word} ×
                        </button>
                      ))
                    )}
                    {chosen.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAnswerFor(q.id, [])}
                        className="ml-auto text-xs text-[#6E6468] hover:text-[#8A1F31] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Clear
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {pool.map((word, wi) => {
                      usedTracker[word] = (usedTracker[word] || 0) + 1;
                      const isUsed = usedTracker[word] <= (chosenCounts[word] || 0);
                      return (
                        <button
                          key={`${word}_${wi}`}
                          type="button"
                          disabled={isUsed}
                          onClick={() => setAnswerFor(q.id, [...chosen, word])}
                          className="px-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#181417] text-xs font-medium hover:border-[#8A1F31] disabled:opacity-30 cursor-pointer"
                        >
                          {word}
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* TYPE 8: Categorise / Sort */}
        {norm === 'categorise' && q.categories && q.categoriseItems && (
          <div className="space-y-2">
            {(() => {
              const currentMap =
                val && typeof val === 'object' && !Array.isArray(val)
                  ? { ...(val as Record<string, string>) }
                  : {};
              return q.categoriseItems.map((ci, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FCF8F7] dark:bg-white/5 border border-[#EFE5E3] dark:border-[#2E272B] px-3 py-2"
                >
                  <span className="text-sm font-medium">{ci.item}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {q.categories!.map((cat) => {
                      const picked = currentMap[ci.item] === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            currentMap[ci.item] = cat;
                            setAnswerFor(q.id, currentMap);
                          }}
                          className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${
                            picked
                              ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                              : 'bg-white dark:bg-[#181417] border-[#EFE5E3] dark:border-[#2E272B]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}
          </div>
        )}

        {/* TYPES 11 & 12: Short Answer & Writing */}
        {(norm === 'short_answer' || norm === 'writing') && (
          <div className="space-y-2">
            {q.rubricName && (
              <p className="text-xs text-[#8A1F31] dark:text-[#E0596F] font-medium">
                Rubric: {q.rubricName}
              </p>
            )}
            <textarea
              rows={norm === 'writing' ? 6 : 3}
              value={typeof val === 'string' ? val : ''}
              onChange={(e) => setAnswerFor(q.id, e.target.value)}
              placeholder={
                norm === 'writing'
                  ? 'Write your paragraph clearly. Your teacher will review and share warm feedback…'
                  : 'Write your short answer in 1–2 clear sentences…'
              }
              className="hq-input text-sm leading-relaxed"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6468]">
              <span>Sent to Teacher Marking Queue</span>
              <span className="tabular-nums font-medium">
                {countWords(typeof val === 'string' ? val : '')} words
                {q.wordLimit
                  ? ` · target: ${q.wordLimit}`
                  : q.minWords || q.maxWords
                    ? ` (guide: ${q.minWords || 0}–${q.maxWords || 200})`
                    : ''}
              </span>
            </div>
          </div>
        )}

        {/* TYPE 13: Speaking (browser audio recorder + countdown timer + fallback link/notes) */}
        {norm === 'speaking' && !qIsSkipped && (
          <SpeakingRecorderControl
            value={typeof val === 'string' ? val : ''}
            onChange={(nextVal) => setAnswerFor(q.id, nextVal)}
            timeLimitSec={q.timeLimitSec || q.speakSeconds || 90}
            prepTip={q.hint}
            isOptional={qIsOptional}
          />
        )}

        {/* TYPE 14: Poll / Word Cloud */}
        {norm === 'poll' && (
          <div className="space-y-2">
            {q.pollMode === 'wordcloud' ? (
              <input
                type="text"
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => setAnswerFor(q.id, e.target.value)}
                placeholder="Type 1–3 words to share with the class (not graded)…"
                className="hq-input text-sm"
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {(q.options || []).map((opt, idx) => {
                  const selected = val === opt;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setAnswerFor(q.id, opt)}
                      className={`px-4 py-2 rounded-xl border text-sm cursor-pointer ${
                        selected
                          ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                          : 'bg-white dark:bg-[#181417] border-[#EFE5E3]'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-[#6E6468]">Unscored class poll</p>
          </div>
        )}

        {/* Practice Mode Helper Row: Hint + Instant Check */}
        {isPractice && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              {q.hint && (
                <button
                  type="button"
                  onClick={() => setRevealedHints((p) => ({ ...p, [q.id]: !p[q.id] }))}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#8A1F31] hover:underline cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {revealedHints[q.id] ? t('quiz.hideHint') : t('quiz.showHint')}
                </button>
              )}
            </div>
            {norm !== 'poll' && norm !== 'writing' && norm !== 'speaking' && norm !== 'short_answer' && (
              <button
                type="button"
                disabled={!hasAnswerValue(val)}
                onClick={() => void handleCheckSinglePracticeQuestion(q, val)}
                className="text-xs font-semibold text-[#8A1F31] hover:underline disabled:opacity-40 cursor-pointer"
              >
                {t('quiz.checkAnswer')}
              </button>
            )}
          </div>
        )}

        {revealedHints[q.id] && q.hint && (
          <div className="rounded-xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] px-3 py-2 text-xs text-[#8A5A12] dark:text-[#F6D58E]">
            <strong>{t('quiz.hint')}:</strong> {q.hint}
          </div>
        )}

        {checkedRec && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
              checkedRec.isCorrect
                ? 'border-[#2E8B57]/35 bg-[#E8F5EE] text-[#1F6A41]'
                : 'border-[#C4342D]/35 bg-[#FCEBEA] text-[#9E1F19]'
            }`}
          >
            <p className="font-semibold">
              {checkedRec.isCorrect
                ? 'Spot on! Great job.'
                : `Not quite yet — correct answer: ${checkedRec.correctAnswer}`}
            </p>
            {(checkedRec.explanation || q.explanation) && (
              <p className="text-[#1F1A1C]/80">{checkedRec.explanation || q.explanation}</p>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[65] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] rounded-2xl shadow-[0_20px_50px_rgba(31,26,28,0.18)] overflow-hidden my-auto max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-white dark:bg-[#1F1A1D] border-b border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
              {formatLevelDisplayCode(quiz.levelId)} · Unit {quiz.unitNumber}
              {quiz.lessonCode ? ` · ${quiz.lessonCode}` : ''} ·{' '}
              {mistakeIds ? 'Practise my mistakes' : isPractice ? 'Practice Set' : 'Timed Test'}
            </p>
            <h3 className="font-heading font-semibold text-base sm:text-lg text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
              {quiz.title}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!result && savedIndicator && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-[#2E8B57]">
                <Save className="w-3 h-3" />
                {savedIndicator}
              </span>
            )}
            {!result && (hasQuizCountdown || hasPerQuestionTimer) && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium font-mono tabular-nums ${
                  (hasQuizCountdown && remainingQuizSeconds < 60) ||
                  (hasPerQuestionTimer && questionSecondsLeft < 10)
                    ? 'bg-[#FCEBEA] border-[#C4342D]/40 text-[#C4342D]'
                    : 'bg-[#FAF5F4] dark:bg-white/5 border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468] dark:text-[#A89CA0]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {hasPerQuestionTimer
                  ? `${questionSecondsLeft}s`
                  : formatDuration(remainingQuizSeconds)}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quiz"
              className="w-9 h-9 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center justify-center text-[#6E6468] dark:text-[#A89CA0] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Thin Progress Bar + Question X of Y */}
        {!result && (
          <div className="bg-white dark:bg-[#1F1A1D] border-b border-[#EFE5E3] dark:border-[#2E272B] shrink-0">
            <div className="px-5 sm:px-6 py-2 flex items-center justify-between text-xs text-[#6E6468] dark:text-[#A89CA0]">
              <span className="font-medium">
                {showReviewScreen
                  ? t('quiz.reviewBeforeSubmit')
                  : onePerPage
                    ? t('quiz.questionOf', {
                        current: currentIndex + 1,
                        total: orderedTopQuestions.length,
                      })
                    : t('quiz.answeredCount', {
                        answered: answeredCount,
                        total: flatGradable.length,
                      })}
              </span>
              <span className="tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-1 bg-[#F4ECEA] dark:bg-[#2E272B]">
              <div
                className="h-full bg-[#8A1F31] dark:bg-[#E0596F] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4 bg-[#FCF8F7]/60 dark:bg-[#151214]/40">
          {!result && !showReviewScreen && (
            <>
              {quiz.instructions && currentIndex === 0 && (
                <div className="rounded-xl bg-[#FFF2EC] dark:bg-[#2A2023] border border-[#EFE5E3] dark:border-[#2E272B] px-4 py-3 text-xs sm:text-sm text-[#6E6468] dark:text-[#CFC3C7]">
                  {quiz.instructions}
                </div>
              )}

              {onePerPage
                ? orderedTopQuestions[currentIndex] &&
                  renderInteractiveQuestion(
                    orderedTopQuestions[currentIndex],
                    String(currentIndex + 1)
                  )
                : orderedTopQuestions.map((q, idx) =>
                    renderInteractiveQuestion(q, String(idx + 1))
                  )}
            </>
          )}

          {/* Review Before Submit Screen */}
          {!result && showReviewScreen && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-5 space-y-3">
                <h4 className="font-heading font-semibold text-base text-[#1F1A1C] dark:text-[#F4EDEF]">
                  Review before you submit
                </h4>
                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  You answered <strong>{requiredAnsweredCount}</strong> of{' '}
                  <strong>{requiredQuestions.length}</strong> required questions
                  {optionalQuestions.length > 0
                    ? ` (${optionalQuestions.filter((q) => hasAnswerValue(answers[q.id])).length} of ${optionalQuestions.length} optional answered)`
                    : ''}
                  . Tap any question to go back and check it.
                </p>

                {unansweredRequiredCount > 0 && (
                  <div className="rounded-xl border border-[#B7791F]/35 bg-[#FFF6E0] px-3.5 py-2.5 text-xs text-[#8A5A12] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {unansweredRequiredCount} required question(s) are still unanswered.
                  </div>
                )}

                {unansweredRequiredCount === 0 &&
                  optionalQuestions.some((q) => !hasAnswerValue(answers[q.id])) && (
                    <div className="rounded-xl border border-[#2E8B57]/30 bg-[#E8F5EE] px-3.5 py-2.5 text-xs text-[#1F6A41] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      All required questions are answered! You can submit now — skipped optional questions won&apos;t affect your score.
                    </div>
                  )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {flatGradable.map((q, idx) => {
                    const isDone = hasAnswerValue(answers[q.id]);
                    const opt = isQuestionOptional(q, quiz, classId, classDefaultSpeakingMode);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          const topIdx = orderedTopQuestions.findIndex(
                            (top) =>
                              top.id === q.id ||
                              (top.subQuestions || []).some((sub) => sub.id === q.id)
                          );
                          if (topIdx >= 0) setCurrentIndex(topIdx);
                          setShowReviewScreen(false);
                        }}
                        className={`text-left rounded-xl border p-3 text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          isDone
                            ? 'border-[#2E8B57]/30 bg-[#E8F5EE]/40'
                            : opt
                              ? 'border-[#EFE5E3] bg-[#FAF5F4]'
                              : 'border-[#C4342D]/30 bg-[#FCEBEA]/40'
                        }`}
                      >
                        <span className="truncate font-medium">
                          Q{idx + 1}. {q.prompt}
                        </span>
                        <StatusChip
                          label={
                            isDone
                              ? opt
                                ? 'Optional · Answered'
                                : 'Answered'
                              : opt
                                ? 'Optional · Skipped'
                                : 'Unanswered'
                          }
                          tone={isDone ? 'success' : opt ? 'neutral' : 'danger'}
                          className="text-[10px] shrink-0"
                        />
                      </button>
                    );
                  })}
                </div>
                {submitError && (
                  <div className="rounded-xl border border-[#C4342D]/35 bg-[#FCEBEA] dark:bg-[#C4342D]/15 px-3.5 py-2.5 text-xs text-[#9E241E] dark:text-[#FCA5A5] flex items-start gap-2 min-w-0 max-w-full">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="min-w-0 flex-1 break-words leading-relaxed">{submitError}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Friendly Result Screen */}
          {result && (
            <div className="space-y-5">
              <div
                className={`rounded-2xl border p-6 text-center space-y-3 ${
                  getScoreTone(result.scorePct) === 'green'
                    ? 'border-[#2E8B57]/30 bg-[#E8F5EE] dark:bg-[#2E8B57]/15'
                    : getScoreTone(result.scorePct) === 'gold'
                      ? 'border-[#B7791F]/30 bg-[#FFF6E0] dark:bg-[#B7791F]/15'
                      : 'border-[#EFE5E3] bg-[#FFF2EC] dark:bg-[#2A2023]'
                }`}
              >
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-[#8A1F31] mx-auto">
                  <Trophy className="w-6 h-6" />
                </div>

                {/* Stars + XP Row */}
                <div className="flex items-center justify-center gap-1.5">
                  {[1, 2, 3].map((s) => (
                    <Star
                      key={s}
                      className={`w-5 h-5 ${
                        s <= (result.starsEarned || 1)
                          ? 'text-[#D4A017] fill-[#FFD23F]'
                          : 'text-[#CFC3C7]'
                      }`}
                    />
                  ))}
                  <span className="ml-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] text-xs font-semibold text-[#8A1F31]">
                    <Sparkles className="w-3 h-3" />+{result.xpEarned || 15} XP
                  </span>
                </div>

                <p className="font-heading text-3xl sm:text-4xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF] tabular-nums">
                  {result.score} / {result.maxScore}{' '}
                  <span className="text-xl sm:text-2xl text-[#8A1F31] dark:text-[#E0596F]">
                    ({result.scorePct}%)
                  </span>
                </p>

                <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {result.scorePct >= 85
                    ? 'Brilliant work! Try saying two of the new sentences out loud today.'
                    : result.scorePct >= 60
                      ? 'Solid progress! Review any missed items below and keep going.'
                      : 'Great effort for completing this! Practice the tricky ones again — every try builds confidence.'}
                </p>

                <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
                  Completed in {formatDuration(result.timeTakenSeconds)}
                  {result.teacherReviewNeeded
                    ? ' · Writing / required teacher-marked answers sent to Marking Queue'
                    : ' · Auto-marked score saved'}
                </p>

                {/* Separate Optional Speaking status box — never lowers auto-graded % */}
                {result.optionalSpeakingStatus && result.optionalSpeakingStatus !== 'none' && (
                  <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-white/90 dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-xs">
                    <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      {t('quiz.speakingOptional')}:
                    </span>
                    {result.optionalSpeakingStatus === 'waiting_teacher' ? (
                      <span className="font-medium text-[#B7791F]">
                        {t('quiz.optionalWaitingTeacher')}
                      </span>
                    ) : (
                      <span className="text-[#6E6468]">
                        {t('quiz.optionalNotDone')}
                      </span>
                    )}
                  </div>
                )}

                {/* End-of-set action buttons: Practice again / Try again + Practise my mistakes */}
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleTryAgain}
                    className="hq-btn-primary text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {quiz.practiceKind === 'unit_review'
                      ? 'Practice again'
                      : t('quiz.tryAgain')}
                  </button>
                  {result.answers.some((a) => !a.isCorrect && !a.needsTeacherReview && !a.skipped) && (
                    <button
                      type="button"
                      onClick={startPracticeMistakes}
                      className="hq-btn-secondary text-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#8A1F31]" />
                      {t('quiz.practiseMistakes')} ({result.answers.filter((a) => !a.isCorrect && !a.needsTeacherReview && !a.skipped).length})
                    </button>
                  )}
                </div>
              </div>

              {/* Detailed Answer Breakdown (respects Test showAnswersMode) */}
              {canShowDetailedAnswers ? (
                <div className="space-y-2.5">
                  {flatGradable.map((q, idx) => {
                    const rec = result.answers.find((a) => a.questionId === q.id);
                    if (!rec) return null;
                    const isOptSpeakingSubmitted =
                      rec.isOptional && rec.questionType === 'speaking' && !rec.skipped;
                    return (
                      <div
                        key={q.id}
                        className={`rounded-xl border p-4 text-sm space-y-1.5 ${
                          rec.skipped
                            ? 'border-[#EFE5E3] dark:border-[#2E272B] bg-[#FAF5F4]/80 dark:bg-white/5'
                            : rec.needsTeacherReview
                              ? 'border-[#B7791F]/30 bg-[#FFF6E0]/50'
                              : rec.isCorrect
                                ? 'border-[#2E8B57]/30 bg-[#E8F5EE]/50 dark:bg-[#2E8B57]/10'
                                : 'border-[#C4342D]/30 bg-[#FCEBEA]/50 dark:bg-[#C4342D]/10'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {idx + 1}. {q.prompt}
                          </p>
                          {rec.skipped ? (
                            <StatusChip label={t('quiz.optionalNotDone')} tone="neutral" className="shrink-0" />
                          ) : isOptSpeakingSubmitted ? (
                            <StatusChip label={t('quiz.optionalWaitingTeacher')} tone="warning" className="shrink-0" />
                          ) : rec.needsTeacherReview ? (
                            <StatusChip label={t('quiz.waitingTeacher')} tone="warning" className="shrink-0" />
                          ) : rec.isCorrect ? (
                            <CheckCircle2 className="w-5 h-5 text-[#2E8B57] shrink-0" />
                          ) : (
                            <XCircle className="w-5 h-5 text-[#C4342D] shrink-0" />
                          )}
                        </div>
                        <div className="text-xs flex flex-wrap gap-x-4 gap-y-1 text-[#6E6468] dark:text-[#A89CA0]">
                          <span>
                            {t('quiz.yourAnswer')}:{' '}
                            <strong className="text-[#1F1A1C] dark:text-[#F4EDEF]">
                              {rec.userAnswer.startsWith('data:audio/') ||
                              isFirestoreAssetUrl(rec.userAnswer)
                                ? t('quiz.voiceSubmitted')
                                : rec.userAnswer}
                            </strong>
                          </span>
                          {!rec.isCorrect && !rec.needsTeacherReview && !rec.skipped && (
                            <span className="text-[#1F6A41] dark:text-[#86E2B0] font-medium">
                              {t('quiz.correctAnswer')}: {rec.correctAnswer}
                            </span>
                          )}
                          <span className="tabular-nums">
                            {rec.skipped
                              ? t('quiz.optionalNotDone')
                              : isOptSpeakingSubmitted
                                ? `${t('quiz.speakingOptional')} · ${t('quiz.separateMark')}`
                                : `${rec.pointsEarned} / ${rec.maxPoints ?? q.points ?? 1} pts`}
                          </span>
                        </div>
                        {(rec.explanation || q.explanation) && !rec.needsTeacherReview && !rec.skipped && (
                          <p className="text-xs text-[#6E6468] dark:text-[#CFC3C7] pt-0.5">
                            <strong>{t('quiz.explanation')}:</strong> {rec.explanation || q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 text-xs text-[#6E6468] flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-[#8A1F31] shrink-0" />
                  Your answers are saved safely. Detailed answer keys will appear once your teacher releases results.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-5 sm:px-6 py-4 border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          {!result && !showReviewScreen && (
            <>
              <div className="flex items-center gap-2">
                {onePerPage && currentIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className="hq-btn-secondary text-xs"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {t('quiz.previous')}
                  </button>
                )}
                <span className="text-xs text-[#6E6468] dark:text-[#A89CA0] tabular-nums">
                  {t('quiz.answeredCount', {
                    answered: answeredCount,
                    total: flatGradable.length,
                  })}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {onePerPage && currentIndex < orderedTopQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.min(orderedTopQuestions.length - 1, i + 1))}
                    className="hq-btn-primary text-xs"
                  >
                    {t('quiz.next')}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowReviewScreen(true)}
                    className="hq-btn-primary text-xs"
                  >
                    {t('quiz.reviewBeforeSubmit')}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </>
          )}

          {!result && showReviewScreen && (
            <>
              <button
                type="button"
                onClick={() => setShowReviewScreen(false)}
                className="hq-btn-secondary text-xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('quiz.backToQuestions')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitFinal}
                className="hq-btn-primary text-xs disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Submitting...' : t('quiz.submit')}
              </button>
            </>
          )}

          {result && (
            <button type="button" onClick={onClose} className="hq-btn-primary text-xs ml-auto">
              {t('quiz.doneReturn')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
