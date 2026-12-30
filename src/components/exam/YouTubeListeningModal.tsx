import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import { auth } from '../../firebase/config';
import type {
  ExamAudioAsset,
  ExamQuestionKeyEntry,
  ExamStudentItem,
} from '../../types/exam';
import { makeOpaqueToken } from '../../utils/examStudio';
import {
  buildYouTubeUrlWithBounds,
  clampEvidenceNote,
  clearYouTubeReviewDraft,
  DEFAULT_YOUTUBE_MAX_PLAYS,
  expectedMcqOptionCount,
  formatMmSs,
  GEMINI_FREE_LIMIT_MESSAGE,
  getDeviceYouTubeAiUsage,
  incrementDeviceYouTubeAiUsage,
  loadYouTubeReviewDraft,
  MAX_YOUTUBE_CLIP_SECONDS,
  MIN_YOUTUBE_CLIP_SECONDS,
  normalizeExamLevelToCefr,
  parseTimeTokenToSeconds,
  parseYouTubeUrl,
  RECOMMENDED_MAX_CLIP_SECONDS,
  RECOMMENDED_MIN_CLIP_SECONDS,
  saveYouTubeReviewDraft,
  YOUTUBE_CEFR_LEVELS,
  YOUTUBE_QUESTION_TYPES,
  type YouTubeCefrLevel,
  type YouTubeGeneratedQuestionDraft,
  type YouTubeQuestionType,
  type YouTubeReviewDraft,
  type YouTubeVideoLevelCheck,
} from '../../utils/youtubeListening';
import { YouTubeExamPlayer, type YouTubeExamPlayerHandle } from './YouTubeExamPlayer';

interface YouTubeListeningModalProps {
  isOpen: boolean;
  examId: string;
  examLevelId: string;
  partNumber: number;
  defaultUnitTag?: string;
  onClose: () => void;
  onAddToExam: (payload: {
    audioAsset: ExamAudioAsset;
    items: ExamStudentItem[];
    answersByQuestionId: Record<string, ExamQuestionKeyEntry>;
  }) => void;
}

const QUESTION_TYPE_LABELS: Record<YouTubeQuestionType, string> = {
  multiple_choice: 'Multiple choice',
  true_false_ng: 'True / False / Not Given',
  fill_blank: 'Fill in the blank',
  matching: 'Matching',
};

const LETTERS = ['A', 'B', 'C', 'D'];

export function YouTubeListeningModal({
  isOpen,
  examId,
  examLevelId,
  partNumber,
  defaultUnitTag = '',
  onClose,
  onAddToExam,
}: YouTubeListeningModalProps) {
  const playerRef = useRef<YouTubeExamPlayerHandle | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const defaultCefr = normalizeExamLevelToCefr(examLevelId);

  const [step, setStep] = useState<'setup' | 'creating' | 'review'>('setup');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoId, setVideoId] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [channelName, setChannelName] = useState('');
  const [videoChecked, setVideoChecked] = useState(false);
  const [checkingVideo, setCheckingVideo] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [playerError, setPlayerError] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [currentMoment, setCurrentMoment] = useState(0);

  const [startSeconds, setStartSeconds] = useState(0);
  const [endSeconds, setEndSeconds] = useState(120);
  const [startInput, setStartInput] = useState('0:00');
  const [endInput, setEndInput] = useState('2:00');

  const [cefrLevel, setCefrLevel] = useState<YouTubeCefrLevel>(defaultCefr);
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(5);
  const [questionTypes, setQuestionTypes] = useState<YouTubeQuestionType[]>([
    'multiple_choice',
    'true_false_ng',
  ]);
  const [unitTag, setUnitTag] = useState(defaultUnitTag);
  const [lessonCode, setLessonCode] = useState('');
  const [pointsPerQuestion, setPointsPerQuestion] = useState(1);
  const [maxPlays, setMaxPlays] = useState(DEFAULT_YOUTUBE_MAX_PLAYS);

  const [progressText, setProgressText] = useState('');
  const [apiError, setApiError] = useState('');
  const [restoredBanner, setRestoredBanner] = useState(false);

  const [videoLevelCheck, setVideoLevelCheck] = useState<YouTubeVideoLevelCheck | null>(null);
  const [questions, setQuestions] = useState<YouTubeGeneratedQuestionDraft[]>([]);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [addingOne, setAddingOne] = useState(false);
  const [recheckSummary, setRecheckSummary] = useState('');
  const [deviceUsage, setDeviceUsage] = useState(() => getDeviceYouTubeAiUsage());

  // Load saved unfinished review draft from this device on open
  useEffect(() => {
    if (!isOpen) return;
    setDeviceUsage(getDeviceYouTubeAiUsage());
    setApiError('');
    setRecheckSummary('');
    const saved = loadYouTubeReviewDraft(examId, partNumber);
    if (saved) {
      setVideoUrl(saved.videoUrl);
      setVideoId(saved.videoId);
      setVideoTitle(saved.videoTitle);
      setChannelName(saved.channelName || '');
      setVideoChecked(true);
      setStartSeconds(saved.startSeconds);
      setEndSeconds(saved.endSeconds);
      setStartInput(formatMmSs(saved.startSeconds));
      setEndInput(formatMmSs(saved.endSeconds));
      setCefrLevel(saved.cefrLevel);
      setQuestionCount(saved.questionCount);
      setQuestionTypes(saved.questionTypes);
      setUnitTag(saved.unitTag);
      setLessonCode(saved.lessonCode);
      setPointsPerQuestion(saved.pointsPerQuestion);
      setMaxPlays(saved.maxPlays);
      setVideoLevelCheck(saved.videoLevelCheck || null);
      setQuestions(saved.questions || []);
      setStep(saved.questions && saved.questions.length > 0 ? 'review' : 'setup');
      setRestoredBanner(Boolean(saved.questions && saved.questions.length > 0));
    } else {
      setCefrLevel(normalizeExamLevelToCefr(examLevelId));
      setUnitTag(defaultUnitTag);
      setRestoredBanner(false);
    }
  }, [isOpen, examId, partNumber, examLevelId, defaultUnitTag]);

  // Persist unfinished review automatically on this device
  useEffect(() => {
    if (!isOpen || !videoId || questions.length === 0) return;
    const draft: YouTubeReviewDraft = {
      version: 1,
      examId,
      partNumber,
      videoUrl,
      videoId,
      videoTitle,
      channelName,
      startSeconds,
      endSeconds,
      cefrLevel,
      questionCount,
      questionTypes,
      unitTag,
      lessonCode,
      pointsPerQuestion,
      maxPlays,
      videoLevelCheck,
      questions,
      updatedAtMs: Date.now(),
    };
    saveYouTubeReviewDraft(draft);
  }, [
    isOpen,
    examId,
    partNumber,
    videoUrl,
    videoId,
    videoTitle,
    channelName,
    startSeconds,
    endSeconds,
    cefrLevel,
    questionCount,
    questionTypes,
    unitTag,
    lessonCode,
    pointsPerQuestion,
    maxPlays,
    videoLevelCheck,
    questions,
  ]);

  if (!isOpen) return null;

  const clipSeconds = Math.max(0, endSeconds - startSeconds);
  const clipValid = clipSeconds >= MIN_YOUTUBE_CLIP_SECONDS && clipSeconds <= MAX_YOUTUBE_CLIP_SECONDS;
  const clipRecommended =
    clipSeconds >= RECOMMENDED_MIN_CLIP_SECONDS && clipSeconds <= RECOMMENDED_MAX_CLIP_SECONDS;
  const allChecked = questions.length > 0 && questions.every((q) => Boolean(q.checked));
  const checkedCount = questions.filter((q) => q.checked).length;

  const getBearerHeader = async (): Promise<Record<string, string>> => {
    const token = await auth.currentUser?.getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const handleCheckVideo = async () => {
    setVideoError('');
    setPlayerError('');
    setVideoChecked(false);
    setApiError('');

    const parsed = parseYouTubeUrl(videoUrl);
    if (!parsed) {
      setVideoError('Please paste a valid YouTube link (youtube.com, youtu.be, or YouTube Shorts).');
      return;
    }

    setCheckingVideo(true);
    try {
      const headers = await getBearerHeader();
      const resp = await fetch('/api/exam/youtube-questions', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'check_video', videoUrl: parsed.canonicalUrl }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        videoId?: string;
        title?: string;
        authorName?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setVideoError(
          data.error || 'This video is not public or cannot be embedded. Please pick another video.'
        );
        return;
      }

      setVideoId(parsed.videoId);
      setVideoTitle(data.title || 'YouTube listening video');
      setChannelName(data.authorName || '');
      setVideoChecked(true);

      const s = parsed.startSeconds ?? 0;
      const e =
        parsed.endSeconds && parsed.endSeconds > s
          ? Math.min(s + MAX_YOUTUBE_CLIP_SECONDS, parsed.endSeconds)
          : s + 120;
      setStartSeconds(s);
      setEndSeconds(e);
      setStartInput(formatMmSs(s));
      setEndInput(formatMmSs(e));
    } catch {
      setVideoError('Could not check this YouTube link. Please check your internet and try again.');
    } finally {
      setCheckingVideo(false);
    }
  };

  const applyTimeInput = (which: 'start' | 'end', raw: string) => {
    if (which === 'start') {
      setStartInput(raw);
      const sec = parseTimeTokenToSeconds(raw);
      if (sec !== undefined) setStartSeconds(sec);
    } else {
      setEndInput(raw);
      const sec = parseTimeTokenToSeconds(raw);
      if (sec !== undefined) setEndSeconds(sec);
    }
  };

  const handleUseCurrentMoment = (which: 'start' | 'end') => {
    const sec = Math.floor(playerRef.current?.getCurrentTime?.() ?? currentMoment);
    if (which === 'start') {
      setStartSeconds(sec);
      setStartInput(formatMmSs(sec));
      if (endSeconds <= sec) {
        const nextEnd = Math.min(
          videoDuration > 0 ? Math.floor(videoDuration) : sec + 120,
          sec + 120
        );
        setEndSeconds(nextEnd);
        setEndInput(formatMmSs(nextEnd));
      }
    } else {
      setEndSeconds(sec);
      setEndInput(formatMmSs(sec));
    }
  };

  const toggleType = (t: YouTubeQuestionType) => {
    setQuestionTypes((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== t);
      }
      return [...prev, t];
    });
  };

  const handleCreateQuestions = async () => {
    setApiError('');
    if (!videoChecked || !videoId) {
      setVideoError('Please check a valid public YouTube video first.');
      return;
    }
    if (playerError) {
      setVideoError(playerError);
      return;
    }
    if (!clipValid) {
      setApiError(
        `Please pick a part between ${MIN_YOUTUBE_CLIP_SECONDS} seconds and 5 minutes (1–3 minutes recommended).`
      );
      return;
    }
    const usage = getDeviceYouTubeAiUsage();
    if (usage.remaining <= 0) {
      setApiError(GEMINI_FREE_LIMIT_MESSAGE);
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setStep('creating');
    setProgressText('Checking that the YouTube video is public and embeddable...');

    const progressTimer = window.setTimeout(() => {
      setProgressText(
        `Listening to ${formatMmSs(startSeconds)} – ${formatMmSs(endSeconds)} and drafting ${questionCount} ${cefrLevel} questions...`
      );
    }, 1800);
    const progressTimer2 = window.setTimeout(() => {
      setProgressText('Checking answer clarity, option balance, and CEFR difficulty...');
    }, 9000);

    try {
      const headers = await getBearerHeader();
      const resp = await fetch('/api/exam/youtube-questions', {
        method: 'POST',
        headers,
        signal: ctrl.signal,
        body: JSON.stringify({
          action: 'generate',
          videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
          startSeconds,
          endSeconds,
          cefrLevel,
          questionCount,
          questionTypes,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        usableSpeech?: boolean;
        unusableReason?: string;
        videoTitle?: string;
        channelName?: string;
        videoLevelCheck?: YouTubeVideoLevelCheck | null;
        questions?: YouTubeGeneratedQuestionDraft[];
        error?: string;
        limitReached?: boolean;
      };

      if (resp.status === 429 || data.limitReached) {
        setApiError(data.error || GEMINI_FREE_LIMIT_MESSAGE);
        setStep('setup');
        return;
      }

      if (!resp.ok || !data.ok) {
        setApiError(data.error || 'Could not create questions. Please try again.');
        setStep('setup');
        return;
      }

      incrementDeviceYouTubeAiUsage();
      setDeviceUsage(getDeviceYouTubeAiUsage());

      if (data.videoTitle) setVideoTitle(data.videoTitle);
      if (data.channelName) setChannelName(data.channelName);
      setVideoLevelCheck(data.videoLevelCheck || null);

      if (!data.usableSpeech || !Array.isArray(data.questions) || data.questions.length === 0) {
        setApiError(
          data.unusableReason ||
            'The speech in this part is unclear or mostly music. No questions were made.'
        );
        setStep('setup');
        return;
      }

      setQuestions(data.questions.map((q) => ({ ...q, checked: false })));
      setRestoredBanner(false);
      setRecheckSummary('');
      setStep('review');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setApiError('Cancelled. Your settings are still here.');
        setStep('setup');
      } else {
        setApiError('Could not connect to the question maker. Please try again.');
        setStep('setup');
      }
    } finally {
      window.clearTimeout(progressTimer);
      window.clearTimeout(progressTimer2);
      abortRef.current = null;
    }
  };

  const handleCancelCreating = () => {
    abortRef.current?.abort();
  };

  const handleMakeAnotherOne = async () => {
    if (!videoId || addingOne) return;
    const usage = getDeviceYouTubeAiUsage();
    if (usage.remaining <= 0) {
      setApiError(GEMINI_FREE_LIMIT_MESSAGE);
      return;
    }
    setAddingOne(true);
    setApiError('');
    try {
      const headers = await getBearerHeader();
      const resp = await fetch('/api/exam/youtube-questions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'generate',
          videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
          startSeconds,
          endSeconds,
          cefrLevel,
          questionCount: 1,
          questionTypes,
          excludePrompts: questions.map((q) => q.prompt),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        usableSpeech?: boolean;
        unusableReason?: string;
        questions?: YouTubeGeneratedQuestionDraft[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setApiError(data.error || 'Could not make another question right now.');
        return;
      }
      if (!data.usableSpeech || !data.questions?.length) {
        setApiError(data.unusableReason || 'No extra clear question found in this clip.');
        return;
      }
      incrementDeviceYouTubeAiUsage();
      setDeviceUsage(getDeviceYouTubeAiUsage());
      setQuestions((prev) => [
        ...prev,
        ...data.questions!.map((q) => ({ ...q, checked: false })),
      ]);
    } catch {
      setApiError('Could not connect to the question maker.');
    } finally {
      setAddingOne(false);
    }
  };

  const handleCheckAllAnswersAgain = async () => {
    if (!videoId || questions.length === 0 || rechecking) return;
    setRechecking(true);
    setApiError('');
    setRecheckSummary('');
    try {
      const headers = await getBearerHeader();
      const resp = await fetch('/api/exam/youtube-questions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'recheck',
          videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
          startSeconds,
          endSeconds,
          questions,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        results?: Array<{ id: string; status: 'ok' | 'maybe_wrong' | 'unclear'; note: string }>;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setApiError(data.error || 'Could not re-check answers right now.');
        return;
      }
      const map = new Map((data.results || []).map((r) => [r.id, r]));
      let flagged = 0;
      setQuestions((prev) =>
        prev.map((q) => {
          const res = map.get(q.id);
          if (!res) return q;
          if (res.status !== 'ok') flagged += 1;
          return { ...q, recheckFlag: res.status, recheckNote: res.note };
        })
      );
      setRecheckSummary(
        flagged === 0
          ? 'AI listened again: every answer looks supported by the video. Nothing was changed automatically.'
          : `AI listened again: ${flagged} question(s) may need another look. Nothing was changed automatically.`
      );
    } catch {
      setApiError('Could not connect for the answer check. Please try again.');
    } finally {
      setRechecking(false);
    }
  };

  const moveQuestion = (index: number, delta: -1 | 1) => {
    setQuestions((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const tmp = next[index];
      next[index] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  const updateQuestion = (id: string, patch: Partial<YouTubeGeneratedQuestionDraft>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const handlePlayMoment = (sec: number) => {
    const clamped = Math.max(startSeconds, Math.min(endSeconds, Math.floor(sec)));
    playerRef.current?.seekTo(clamped, true);
  };

  const handleAddToExam = () => {
    if (!allChecked || !videoId) return;

    const audioId = makeOpaqueToken('aud');
    const canonicalWithBounds = buildYouTubeUrlWithBounds(videoId, startSeconds, endSeconds);

    // Student-safe audio metadata ONLY (no answers, explanations, transcript, or evidence)
    const audioAsset: ExamAudioAsset = {
      id: audioId,
      partNumber,
      title: (videoTitle || 'YouTube listening').slice(0, 140),
      sourceType: 'youtube',
      youtubeVideoId: videoId,
      startSeconds,
      endSeconds,
      url: canonicalWithBounds,
      maxPlays: Math.min(5, Math.max(1, maxPlays || DEFAULT_YOUTUBE_MAX_PLAYS)),
    };

    const items: ExamStudentItem[] = [];
    const answersByQuestionId: Record<string, ExamQuestionKeyEntry> = {};

    questions.forEach((q, idx) => {
      const qId = makeOpaqueToken('q');
      const baseItem: ExamStudentItem = {
        id: qId,
        partNumber,
        partCode: 'L',
        orderIndex: idx,
        type: q.type,
        points: Math.max(0.5, Number(pointsPerQuestion) || 1),
        prompt: q.prompt.trim(),
        audioId,
        unitTag: unitTag.trim() || undefined,
        lessonCode: lessonCode.trim() || undefined,
      };
      const baseKey: ExamQuestionKeyEntry = {
        questionId: qId,
        partNumber,
        partCode: 'L',
        type: q.type,
        points: baseItem.points,
        unitTag: baseItem.unitTag,
        lessonCode: baseItem.lessonCode,
        difficulty: q.difficulty,
        explanation: q.explanation.trim().slice(0, 320),
        answerTimeSeconds: Math.max(startSeconds, Math.min(endSeconds, Math.floor(q.answerTimeSeconds))),
        evidenceNote: clampEvidenceNote(q.evidenceNote, 12),
      };

      if (q.type === 'multiple_choice') {
        const opts = (q.options || []).map((text) => ({
          id: makeOpaqueToken('o'),
          text: text.trim(),
        }));
        baseItem.options = opts;
        const cIdx = Math.max(0, Math.min(opts.length - 1, q.correctIndex ?? 0));
        baseKey.correctOptionId = opts[cIdx]?.id;
        baseKey.correctDisplay = opts[cIdx]?.text;
      } else if (q.type === 'true_false_ng') {
        baseItem.options = [
          { id: 'tf_true', text: 'True' },
          { id: 'tf_false', text: 'False' },
          { id: 'tf_ng', text: 'Not given' },
        ];
        baseKey.correctOptionId =
          q.correctTfNg === 'FALSE' ? 'tf_false' : q.correctTfNg === 'NOT GIVEN' ? 'tf_ng' : 'tf_true';
        baseKey.correctDisplay =
          q.correctTfNg === 'FALSE' ? 'False' : q.correctTfNg === 'NOT GIVEN' ? 'Not given' : 'True';
      } else if (q.type === 'fill_blank') {
        baseItem.placeholder = 'Type what you hear...';
        const accepted = (q.acceptedAnswers || []).map((s) => s.trim()).filter(Boolean);
        baseKey.acceptedAnswers = accepted;
        baseKey.correctDisplay = accepted.join(' / ');
      } else if (q.type === 'matching') {
        const pairs = q.matchingPairs || [];
        const left = pairs.map((p) => ({ leftId: makeOpaqueToken('ml'), leftText: p.leftText.trim() }));
        const right = pairs.map((p) => ({ rightId: makeOpaqueToken('mr'), rightText: p.rightText.trim() }));
        baseItem.matchingLeft = left;
        // Shuffle right column for students
        baseItem.matchingRight = [...right].sort(() => Math.random() - 0.5);
        const matchMap: Record<string, string> = {};
        pairs.forEach((_p, i) => {
          matchMap[left[i].leftId] = right[i].rightId;
        });
        baseKey.correctMatchMap = matchMap;
        baseKey.correctDisplay = pairs.map((p) => `${p.leftText} → ${p.rightText}`).join('; ');
      }

      items.push(baseItem);
      answersByQuestionId[qId] = baseKey;
    });

    clearYouTubeReviewDraft(examId, partNumber);
    onAddToExam({ audioAsset, items, answersByQuestionId });
    onClose();
  };

  const handleDiscardDraft = () => {
    clearYouTubeReviewDraft(examId, partNumber);
    setQuestions([]);
    setVideoLevelCheck(null);
    setRestoredBanner(false);
    setStep('setup');
    setRecheckSummary('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5">
      <div className="w-full max-w-4xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-stone-200 dark:border-slate-700 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/70">
          <div className="flex items-center gap-2 min-w-0">
            <Youtube className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100 truncate">
                Make questions from YouTube
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                Part {partNumber} · Device creations left today: {deviceUsage.remaining}/20 · Nothing saves until you press &ldquo;Add to exam&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-stone-500 hover:bg-stone-200/70 dark:hover:bg-slate-700"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {restoredBanner && step === 'review' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              <span>Unfinished review restored from this device so you didn&apos;t lose your work.</span>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="font-semibold underline"
              >
                Start over
              </button>
            </div>
          )}

          {apiError && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{apiError}</span>
            </div>
          )}

          {/* Persistent video preview once checked */}
          {videoChecked && videoId && (
            <div className="p-3 rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/40 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-stone-900 dark:text-slate-100 truncate">
                    {videoTitle}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">
                    {channelName ? `${channelName} · ` : ''}
                    Public &amp; embeddable OK · Clip: {formatMmSs(startSeconds)} – {formatMmSs(endSeconds)} ({clipSeconds}s)
                  </div>
                </div>
                {step === 'review' && (
                  <button
                    type="button"
                    onClick={() => setStep('setup')}
                    className="text-xs text-rose-800 dark:text-rose-300 font-medium hover:underline"
                  >
                    Change video or settings
                  </button>
                )}
              </div>

              <YouTubeExamPlayer
                ref={playerRef}
                videoId={videoId}
                title={videoTitle}
                startSeconds={0}
                mode="teacher"
                onReady={(dur) => setVideoDuration(dur)}
                onTimeTick={(sec) => setCurrentMoment(sec)}
                onError={(_code, msg) => setPlayerError(msg)}
              />

              {playerError && (
                <div className="text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {playerError}
                </div>
              )}
            </div>
          )}

          {/* STEP 1-3: SETUP */}
          {step === 'setup' && (
            <div className="space-y-4">
              {/* Step 1: Link */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-stone-800 dark:text-slate-200">
                  Step 1 · Paste a YouTube link (youtube.com, youtu.be, or Shorts)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={videoUrl}
                    onChange={(e) => {
                      setVideoUrl(e.target.value);
                      setVideoError('');
                      setVideoChecked(false);
                    }}
                    placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                    className="flex-1 px-3 py-2 rounded-md border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleCheckVideo}
                    disabled={checkingVideo || !videoUrl.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-stone-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {checkingVideo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {checkingVideo ? 'Checking...' : 'Check video'}
                  </button>
                </div>
                {videoError && (
                  <p className="text-xs text-rose-700 dark:text-rose-300">{videoError}</p>
                )}
              </div>

              {/* Step 2: Start & End */}
              {videoChecked && (
                <div className="p-3 rounded-lg border border-stone-200 dark:border-slate-700 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-800 dark:text-slate-200">
                      Step 2 · Choose start and end time
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        !clipValid
                          ? 'text-rose-700 dark:text-rose-300'
                          : clipRecommended
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      Length: {formatMmSs(clipSeconds)} · Recommend 1–3 min · Max 5 min
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-stone-600 dark:text-slate-400">
                        Start time (mm:ss)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={startInput}
                          onChange={(e) => applyTimeInput('start', e.target.value)}
                          className="w-24 px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs tabular-nums bg-white dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => handleUseCurrentMoment('start')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-stone-300 dark:border-slate-600 text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-800"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          Use this moment ({formatMmSs(currentMoment)})
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] text-stone-600 dark:text-slate-400">
                        End time (mm:ss)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={endInput}
                          onChange={(e) => applyTimeInput('end', e.target.value)}
                          className="w-24 px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs tabular-nums bg-white dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => handleUseCurrentMoment('end')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-stone-300 dark:border-slate-600 text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-800"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          Use this moment ({formatMmSs(currentMoment)})
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3: Options */}
              {videoChecked && (
                <div className="p-3 rounded-lg border border-stone-200 dark:border-slate-700 space-y-3">
                  <div className="text-xs font-bold text-stone-800 dark:text-slate-200">
                    Step 3 · Question settings
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-[11px] text-stone-600 dark:text-slate-400">
                        CEFR level ({expectedMcqOptionCount(cefrLevel)} options)
                      </span>
                      <select
                        value={cefrLevel}
                        onChange={(e) => setCefrLevel(e.target.value as YouTubeCefrLevel)}
                        className="w-full px-2 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                      >
                        {YOUTUBE_CEFR_LEVELS.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {lvl}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-stone-600 dark:text-slate-400">
                        Questions
                      </span>
                      <select
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value) as 5 | 10 | 15)}
                        className="w-full px-2 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                      >
                        <option value={5}>5 questions</option>
                        <option value={10}>10 questions</option>
                        <option value={15}>15 questions</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-stone-600 dark:text-slate-400">
                        Points each
                      </span>
                      <input
                        type="number"
                        min={0.5}
                        max={10}
                        step={0.5}
                        value={pointsPerQuestion}
                        onChange={(e) =>
                          setPointsPerQuestion(Math.max(0.5, Number(e.target.value) || 1))
                        }
                        className="w-full px-2 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 tabular-nums"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-stone-600 dark:text-slate-400">
                        Number of plays
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={maxPlays}
                        onChange={(e) =>
                          setMaxPlays(Math.min(5, Math.max(1, Number(e.target.value) || 2)))
                        }
                        className="w-full px-2 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] text-stone-600 dark:text-slate-400">
                      Question types
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {YOUTUBE_QUESTION_TYPES.map((t) => {
                        const active = questionTypes.includes(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => toggleType(t)}
                            className={`px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
                              active
                                ? 'bg-rose-900 border-rose-900 text-white'
                                : 'bg-white dark:bg-slate-800 border-stone-300 dark:border-slate-600 text-stone-700 dark:text-slate-300'
                            }`}
                          >
                            {QUESTION_TYPE_LABELS[t]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-[11px] text-stone-600 dark:text-slate-400">Unit</span>
                      <input
                        type="text"
                        value={unitTag}
                        onChange={(e) => setUnitTag(e.target.value)}
                        placeholder="e.g. Unit 3"
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-stone-600 dark:text-slate-400">Lesson</span>
                      <input
                        type="text"
                        value={lessonCode}
                        onChange={(e) => setLessonCode(e.target.value)}
                        placeholder="e.g. 3A"
                        className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: CREATING */}
          {step === 'creating' && (
            <div className="py-10 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-rose-800 dark:text-rose-400" />
              <div className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                Creating questions from the video...
              </div>
              <div className="text-xs text-stone-500 dark:text-slate-400 max-w-md">
                {progressText}
              </div>
              <button
                type="button"
                onClick={handleCancelCreating}
                className="mt-2 px-4 py-1.5 rounded-md border border-stone-300 dark:border-slate-600 text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          )}

          {/* STEP 5: REVIEW */}
          {step === 'review' && (
            <div className="space-y-3">
              {/* Video level estimate */}
              {videoLevelCheck && (
                <div
                  className={`flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-md border text-xs ${
                    videoLevelCheck.verdict === 'too_hard'
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                      : videoLevelCheck.verdict === 'a_little_hard'
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  <div>
                    <span className="font-bold">Video level estimate: {videoLevelCheck.label}</span>
                    {' '}(around {videoLevelCheck.estimatedLevel}) — {videoLevelCheck.reason}
                  </div>
                  <span className="text-[11px] opacity-80">Estimate only — you can still continue.</span>
                </div>
              )}

              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-stone-700 dark:text-slate-200">
                  Review every question ({checkedCount} of {questions.length} ticked)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMakeAnotherOne}
                    disabled={addingOne}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-stone-300 dark:border-slate-600 text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {addingOne ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    Make another one
                  </button>
                  <button
                    type="button"
                    onClick={handleCheckAllAnswersAgain}
                    disabled={rechecking || questions.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-rose-800/40 dark:border-rose-500/40 text-rose-900 dark:text-rose-200 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                  >
                    {rechecking ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Check all answers again
                  </button>
                </div>
              </div>

              {recheckSummary && (
                <div className="px-3 py-2 rounded-md bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
                  {recheckSummary}
                </div>
              )}

              {/* Question cards */}
              <div className="space-y-3">
                {questions.map((q, idx) => {
                  const isEditing = editingQuestionId === q.id;
                  return (
                    <div
                      key={q.id}
                      className={`p-3 rounded-lg border text-xs space-y-2 ${
                        q.recheckFlag === 'maybe_wrong'
                          ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20'
                          : q.recheckFlag === 'unclear'
                            ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                            : q.checked
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/20 dark:bg-emerald-950/10'
                              : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-stone-900 dark:text-slate-100">
                            Q{idx + 1} · {QUESTION_TYPE_LABELS[q.type]}
                          </span>
                          <span className="text-[11px] text-stone-500 capitalize">
                            {q.difficulty}
                          </span>
                          <button
                            type="button"
                            onClick={() => handlePlayMoment(q.answerTimeSeconds)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-[11px] font-medium tabular-nums"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Play this moment ({formatMmSs(q.answerTimeSeconds)})
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-30"
                            aria-label="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, 1)}
                            disabled={idx === questions.length - 1}
                            className="p-1 rounded hover:bg-stone-100 dark:hover:bg-slate-800 disabled:opacity-30"
                            aria-label="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingQuestionId(isEditing ? null : q.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="w-3 h-3" />
                            {isEditing ? 'Done' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setQuestions((prev) => prev.filter((item) => item.id !== q.id))
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-200 dark:border-slate-700 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </div>
                      </div>

                      {q.recheckFlag && q.recheckFlag !== 'ok' && (
                        <div className="px-2.5 py-1.5 rounded bg-rose-100/70 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 text-[11px] font-medium">
                          AI re-check warning ({q.recheckFlag === 'maybe_wrong' ? 'may be wrong' : 'unclear'}):{' '}
                          {q.recheckNote || 'Please listen again and verify this answer.'}
                        </div>
                      )}

                      {isEditing ? (
                        <div className="space-y-2 pt-1">
                          <textarea
                            rows={2}
                            value={q.prompt}
                            onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })}
                            className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                          />
                          {q.type === 'multiple_choice' && (
                            <div className="space-y-1.5">
                              {(q.options || []).map((opt, oi) => (
                                <div key={oi} className="flex items-center gap-2">
                                  <input
                                    type="radio"
                                    name={`yt_correct_${q.id}`}
                                    checked={q.correctIndex === oi}
                                    onChange={() => updateQuestion(q.id, { correctIndex: oi })}
                                  />
                                  <span className="font-semibold w-4">{LETTERS[oi]}.</span>
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) => {
                                      const nextOpts = [...(q.options || [])];
                                      nextOpts[oi] = e.target.value;
                                      updateQuestion(q.id, { options: nextOpts });
                                    }}
                                    className="flex-1 px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          {q.type === 'true_false_ng' && (
                            <select
                              value={q.correctTfNg || 'TRUE'}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  correctTfNg: e.target.value as 'TRUE' | 'FALSE' | 'NOT GIVEN',
                                })
                              }
                              className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                            >
                              <option value="TRUE">TRUE</option>
                              <option value="FALSE">FALSE</option>
                              <option value="NOT GIVEN">NOT GIVEN</option>
                            </select>
                          )}
                          {q.type === 'fill_blank' && (
                            <input
                              type="text"
                              value={(q.acceptedAnswers || []).join(', ')}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  acceptedAnswers: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="Accepted answers, separated by commas"
                              className="w-full px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                            />
                          )}
                          {q.type === 'matching' && (
                            <div className="space-y-1.5">
                              {(q.matchingPairs || []).map((p, pi) => (
                                <div key={pi} className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    value={p.leftText}
                                    onChange={(e) => {
                                      const next = [...(q.matchingPairs || [])];
                                      next[pi] = { ...next[pi], leftText: e.target.value };
                                      updateQuestion(q.id, { matchingPairs: next });
                                    }}
                                    className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                                  />
                                  <input
                                    type="text"
                                    value={p.rightText}
                                    onChange={(e) => {
                                      const next = [...(q.matchingPairs || [])];
                                      next[pi] = { ...next[pi], rightText: e.target.value };
                                      updateQuestion(q.id, { matchingPairs: next });
                                    }}
                                    className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={q.explanation}
                              onChange={(e) => updateQuestion(q.id, { explanation: e.target.value })}
                              placeholder="Short explanation"
                              className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                            />
                            <input
                              type="text"
                              value={q.evidenceNote}
                              onChange={(e) =>
                                updateQuestion(q.id, {
                                  evidenceNote: clampEvidenceNote(e.target.value, 12),
                                })
                              }
                              placeholder="Short clue note (max 12 words)"
                              className="px-2 py-1 border border-stone-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="font-medium text-stone-900 dark:text-slate-100">
                            {q.prompt}
                          </div>
                          {q.type === 'multiple_choice' && (
                            <ul className="space-y-0.5 pl-1">
                              {(q.options || []).map((opt, oi) => (
                                <li
                                  key={oi}
                                  className={
                                    q.correctIndex === oi
                                      ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                                      : 'text-stone-600 dark:text-slate-300'
                                  }
                                >
                                  {LETTERS[oi]}. {opt} {q.correctIndex === oi ? '✓' : ''}
                                </li>
                              ))}
                            </ul>
                          )}
                          {q.type === 'true_false_ng' && (
                            <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                              Correct answer: {q.correctTfNg}
                            </div>
                          )}
                          {q.type === 'fill_blank' && (
                            <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                              Accepted answer(s): {(q.acceptedAnswers || []).join(' / ')}
                            </div>
                          )}
                          {q.type === 'matching' && (
                            <ul className="space-y-0.5 pl-1 text-stone-700 dark:text-slate-300">
                              {(q.matchingPairs || []).map((p, pi) => (
                                <li key={pi}>
                                  {p.leftText} → <span className="font-semibold">{p.rightText}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="text-[11px] text-stone-500 dark:text-slate-400">
                            Explanation: {q.explanation || '—'}
                            {q.evidenceNote ? ` · Clue: "${q.evidenceNote}"` : ''}
                          </div>
                        </div>
                      )}

                      <label className="inline-flex items-center gap-2 pt-1 cursor-pointer select-none font-medium text-stone-800 dark:text-slate-200">
                        <input
                          type="checkbox"
                          checked={Boolean(q.checked)}
                          onChange={(e) => updateQuestion(q.id, { checked: e.target.checked })}
                          className="rounded border-stone-400 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span>I checked this</span>
                        {q.checked && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800/70">
          <div className="text-[11px] text-stone-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Answers &amp; clue notes save only in the teacher key — never to students.</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md border border-stone-300 dark:border-slate-600 text-xs font-medium hover:bg-stone-100 dark:hover:bg-slate-800"
            >
              Close
            </button>

            {step === 'setup' && (
              <button
                type="button"
                onClick={handleCreateQuestions}
                disabled={!videoChecked || !clipValid || Boolean(playerError)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-rose-900 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Create questions
              </button>
            )}

            {step === 'review' && (
              <button
                type="button"
                onClick={handleAddToExam}
                disabled={!allChecked}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-45 disabled:cursor-not-allowed"
                title={allChecked ? 'Add reviewed questions to exam' : 'Tick "I checked this" on every question first'}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Add to exam ({checkedCount}/{questions.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
