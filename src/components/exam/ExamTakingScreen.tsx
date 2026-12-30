import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  GripHorizontal,
  Lock,
  Menu,
  Moon,
  RefreshCw,
  Send,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ExamAssignmentDoc,
  ExamAttemptDoc,
  ExamContentChunkDoc,
  ExamEssayWritingSnapshot,
  ExamProctorEvent,
  ExamProctorPhotoDoc,
  ExamStudentAnswerValue,
  ExamStudentItem,
} from '../../types/exam';
import { countEssayWords } from '../../utils/examGrading';
import {
  EXAM_LIMITS,
  captureCompactProctorPhoto,
  fetchServerClockOffsetMs,
  isVideoFrameTooDark,
  makeExamReceiptCode,
  makeUniqueEntryId,
  stopMediaStream,
} from '../../utils/proctorEngine';
import {
  clearLocalExamBackup,
  loadLocalExamBackup,
  pollAttemptLockStatus,
  saveLocalExamBackup,
  saveStudentAttemptDelta,
  takeOverExamOnThisDevice,
  timestampToMs,
  uploadProctorPhoto,
} from '../../services/examService';
import { ExamQuestionRenderer } from './ExamQuestionRenderer';
import { isActiveElementYouTubePlayer } from '../../utils/youtubeListening';

interface ExamTakingScreenProps {
  assignment: ExamAssignmentDoc;
  initialAttempt: ExamAttemptDoc;
  initialDeviceConflict?: boolean;
  initialStartPhotoDataUrl?: string | null;
  chunks: ExamContentChunkDoc[];
  items: ExamStudentItem[];
  onExitToPortal: () => void;
}

function isAnswerProvided(item: ExamStudentItem, val: ExamStudentAnswerValue | undefined): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'object') {
    if (item.type === 'find_mistake') {
      const fm = val as { segmentId?: string; correctionId?: string };
      return Boolean(fm.segmentId && fm.correctionId);
    }
    return Object.keys(val).length > 0;
  }
  return false;
}

function formatCountdown(remainingSec: number): string {
  const s = Math.max(0, Math.floor(remainingSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamTakingScreen: React.FC<ExamTakingScreenProps> = ({
  assignment,
  initialAttempt,
  initialDeviceConflict = false,
  initialStartPhotoDataUrl = null,
  chunks,
  items,
  onExitToPortal,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';
  // Merge local offline backup if newer than attempt answers
  const mergedInitialAnswers = useMemo(() => {
    const backup = loadLocalExamBackup(initialAttempt.id);
    if (!backup) return { ...(initialAttempt.answers || {}) };
    return { ...(initialAttempt.answers || {}), ...(backup.answers || {}) };
  }, [initialAttempt.id, initialAttempt.answers]);

  const [attempt, setAttempt] = useState<ExamAttemptDoc>(initialAttempt);
  const [answers, setAnswers] = useState<Record<string, ExamStudentAnswerValue>>(mergedInitialAnswers);
  const [flaggedIds, setFlaggedIds] = useState<string[]>(() => {
    const backup = loadLocalExamBackup(initialAttempt.id);
    return Array.from(new Set([...(initialAttempt.flaggedIds || []), ...(backup?.flaggedIds || [])]));
  });
  const [listeningPlays, setListeningPlays] = useState<Record<string, number>>(() => {
    const backup = loadLocalExamBackup(initialAttempt.id);
    return { ...(initialAttempt.listeningPlays || {}), ...(backup?.listeningPlays || {}) };
  });
  const [notifiedAudioIds, setNotifiedAudioIds] = useState<Record<string, boolean>>({});

  const [currentIndex, setCurrentIndex] = useState(0);
  const [fontSizeScale, setFontSizeScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [darkMode, setDarkMode] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Screen states
  const [viewMode, setViewMode] = useState<'taking' | 'review' | 'receipt' | 'teacher_ended'>(
    initialAttempt.status === 'submitted'
      ? initialAttempt.teacherEndedAt
        ? 'teacher_ended'
        : 'receipt'
      : 'taking'
  );
  const [receiptCode, setReceiptCode] = useState(initialAttempt.receiptCode || '');
  const [studentExplanation, setStudentExplanation] = useState(initialAttempt.studentExplanation || '');
  const [submittedLateFlag, setSubmittedLateFlag] = useState(Boolean(initialAttempt.submittedOfflineLate));
  const [submitting, setSubmitting] = useState(false);

  // Device conflict, lock, offline & proctor notices
  const [deviceConflict, setDeviceConflict] = useState(initialDeviceConflict);
  const [deviceSwitchBlockedMsg, setDeviceSwitchBlockedMsg] = useState<string | null>(null);
  const [takingOver, setTakingOver] = useState(false);
  const [offlineBanner, setOfflineBanner] = useState(false);
  const [proctorNotice, setProctorNotice] = useState<string | null>(null);
  const [lastSavedAtMs, setLastSavedAtMs] = useState<number>(Date.now());
  const [savingNow, setSavingNow] = useState(false);
  const [localLockStartedAtMs, setLocalLockStartedAtMs] = useState<number | null>(() =>
    initialAttempt.lockedByProctor ? timestampToMs(initialAttempt.lockedAt) || Date.now() : null
  );
  const [unlockingNow, setUnlockingNow] = useState(false);

  // Clock offset & countdown
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  // Camera state (Optional + no consent stays off; Required or Optional+consented turns camera on)
  const cameraEnabled =
    attempt.maxPhotosPerAttempt > 0 &&
    (attempt.cameraMode === 'required' ||
      (attempt.cameraMode === 'optional' && Boolean(attempt.proctorConsentAt)));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStoppedAtMs, setCameraStoppedAtMs] = useState<number | null>(null);
  const [cameraBypassedAfterWait, setCameraBypassedAfterWait] = useState(false);
  const [restartingCamera, setRestartingCamera] = useState(false);
  const [cameraRestartNonce, setCameraRestartNonce] = useState(0);
  const [cameraPipMinimized, setCameraPipMinimized] = useState(false);
  const [pipPos, setPipPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 148) : 16,
    y: 68,
  }));
  const pipDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    dragging: boolean;
  }>({ startX: 0, startY: 0, origX: 0, origY: 0, dragging: false });
  const photoCountRef = useRef<number>(initialAttempt.photoCount || 0);
  const startPhotoUploadedRef = useRef(false);
  const lastEventPhotoAtRef = useRef<number>(0);
  const lastDarkEventAtRef = useRef<number>(0);
  const darkConsecutiveRef = useRef<number>(0);
  const tryCapturePhotoRef = useRef<
    ((reason: ExamProctorPhotoDoc['reason'], preCapturedDataUrl?: string | null) => Promise<void>) | null
  >(null);

  const stopExamCamera = useCallback(() => {
    stopMediaStream(mediaStreamRef.current, videoRef.current);
    mediaStreamRef.current = null;
    setCameraActive(false);
  }, []);

  // Delta tracking refs (NEVER send whole attempt!)
  const attemptRef = useRef<ExamAttemptDoc>(initialAttempt);
  const answersRef = useRef(answers);
  const flaggedRef = useRef(flaggedIds);
  const listeningPlaysRef = useRef(listeningPlays);
  const dirtyAnswersRef = useRef<Record<string, ExamStudentAnswerValue>>({});
  const dirtyListeningPlaysRef = useRef<Record<string, number>>({});
  const flaggedDirtyRef = useRef(false);
  const pendingEventsRef = useRef<ExamProctorEvent[]>([]);
  const pendingEssayLogsRef = useRef<ExamEssayWritingSnapshot[]>([]);
  const pendingExitDeltaRef = useRef(0);
  const pendingAwayDeltaRef = useRef(0);
  const localScreenExitsRef = useRef(initialAttempt.screenExitCount || 0);
  const essayPasteAttemptsRef = useRef(0);
  const essayMinuteIndexRef = useRef(initialAttempt.essayWritingLog?.length || 0);
  const leaveStartedAtRef = useRef<number | null>(null);
  const saveHaltedRef = useRef(initialDeviceConflict || initialAttempt.status === 'submitted');
  const autoSubmittedRef = useRef(false);
  const prevPartRef = useRef<number | null>(null);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    flaggedRef.current = flaggedIds;
  }, [flaggedIds]);
  useEffect(() => {
    listeningPlaysRef.current = listeningPlays;
  }, [listeningPlays]);

  // Content lookup maps
  const passagesById = useMemo(() => {
    const map = new Map<string, ExamContentChunkDoc['passages'][number]>();
    chunks.forEach((c) => (c.passages || []).forEach((p) => map.set(p.id, p)));
    return map;
  }, [chunks]);

  const audioById = useMemo(() => {
    const map = new Map<string, ExamContentChunkDoc['audioAssets'][number]>();
    chunks.forEach((c) => (c.audioAssets || []).forEach((a) => map.set(a.id, a)));
    return map;
  }, [chunks]);

  const essayTopics = useMemo(() => {
    const list: ExamContentChunkDoc['essayTopics'] = [];
    chunks.forEach((c) => (c.essayTopics || []).forEach((t) => list.push(t)));
    return list;
  }, [chunks]);

  const partMeta = useMemo(() => {
    const first = chunks.find((c) => (c.partMeta || []).length > 0);
    return first?.partMeta || [];
  }, [chunks]);

  const currentItem = items[currentIndex] || items[0];
  const assignedEssayTopic = essayTopics[attempt.assignedEssayTopicIndex] || essayTopics[0];
  const essayItem = useMemo(() => items.find((i) => i.type === 'essay'), [items]);

  const answeredCount = useMemo(
    () => items.reduce((acc, it) => acc + (isAnswerProvided(it, answers[it.id]) ? 1 : 0), 0),
    [items, answers]
  );

  // Sync server clock once on mount
  useEffect(() => {
    let active = true;
    fetchServerClockOffsetMs().then((offset) => {
      if (active) setClockOffsetMs(offset);
    });
    return () => {
      active = false;
    };
  }, []);

  // 1-second ticker for countdown and lock auto-unlock countdown
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const serverNowMs = nowMs + clockOffsetMs;
  const startedAtMs = timestampToMs(attempt.startedAt) || Date.now();
  const examEndsAtMs = startedAtMs + attempt.allowedMinutes * 60 * 1000;
  const remainingSeconds = Math.max(0, Math.floor((examEndsAtMs - serverNowMs) / 1000));
  const isLowTime = remainingSeconds > 0 && remainingSeconds <= 300; // last 5 minutes

  // Persist local backup on answer/flag/audio changes
  const persistLocalBackup = useCallback(
    (
      nextAnswers: Record<string, ExamStudentAnswerValue>,
      nextFlags: string[],
      nextPlays: Record<string, number>
    ) => {
      saveLocalExamBackup({
        attemptId: attemptRef.current.id,
        answers: nextAnswers,
        flaggedIds: nextFlags,
        listeningPlays: nextPlays,
        savedAtMs: Date.now(),
      });
    },
    []
  );

  // Core delta-save routine (ONLY changed fields, never loops on refused save)
  const flushDeltaSave = useCallback(
    async (opts?: {
      triggerLock?: boolean;
      tryStudentUnlock?: boolean;
      submit?: { isLate: boolean; explanation: string };
      force?: boolean;
    }): Promise<boolean> => {
      if (saveHaltedRef.current && !opts?.submit && !opts?.tryStudentUnlock) return false;
      if (viewMode === 'receipt' || viewMode === 'teacher_ended') return false;

      const changedAnswers = { ...dirtyAnswersRef.current };
      const changedPlays = { ...dirtyListeningPlaysRef.current };
      const sendFlags = flaggedDirtyRef.current ? [...flaggedRef.current] : undefined;
      const newEvents = [...pendingEventsRef.current];
      const newEssayLogs = [...pendingEssayLogsRef.current];
      const exitDelta = pendingExitDeltaRef.current;
      const awayDelta = pendingAwayDeltaRef.current;

      const hasWork =
        Object.keys(changedAnswers).length > 0 ||
        Object.keys(changedPlays).length > 0 ||
        Boolean(sendFlags) ||
        newEvents.length > 0 ||
        newEssayLogs.length > 0 ||
        exitDelta > 0 ||
        awayDelta > 0 ||
        Boolean(opts?.triggerLock) ||
        Boolean(opts?.tryStudentUnlock) ||
        Boolean(opts?.submit) ||
        Boolean(opts?.force);

      if (!hasWork) return true;

      setSavingNow(true);
      const code = opts?.submit ? receiptCode || makeExamReceiptCode(attemptRef.current.id) : undefined;

      const res = await saveStudentAttemptDelta({
        attempt: attemptRef.current,
        changedAnswers,
        flaggedIds: sendFlags,
        changedListeningPlays: changedPlays,
        newProctorEvents: newEvents,
        newEssayLogEntries: newEssayLogs,
        screenExitDelta: exitDelta,
        awaySecondsDelta: awayDelta,
        triggerLock: opts?.triggerLock,
        tryStudentUnlock: opts?.tryStudentUnlock,
        submit: opts?.submit
          ? {
              isLate: opts.submit.isLate,
              studentExplanation: opts.submit.explanation,
              receiptCode: code,
            }
          : undefined,
      });

      setSavingNow(false);

      if (res.ok) {
        // Clear only the exact deltas that were just persisted
        Object.keys(changedAnswers).forEach((k) => {
          if (dirtyAnswersRef.current[k] === changedAnswers[k]) {
            delete dirtyAnswersRef.current[k];
          }
        });
        Object.keys(changedPlays).forEach((k) => {
          if (dirtyListeningPlaysRef.current[k] === changedPlays[k]) {
            delete dirtyListeningPlaysRef.current[k];
          }
        });
        if (sendFlags) flaggedDirtyRef.current = false;
        pendingEventsRef.current = pendingEventsRef.current.slice(newEvents.length);
        pendingEssayLogsRef.current = pendingEssayLogsRef.current.slice(newEssayLogs.length);
        pendingExitDeltaRef.current = Math.max(0, pendingExitDeltaRef.current - exitDelta);
        pendingAwayDeltaRef.current = Math.max(0, pendingAwayDeltaRef.current - awayDelta);

        setOfflineBanner(false);
        setLastSavedAtMs(Date.now());

        // Keep local attempt counters in sync so clampers stay accurate
        setAttempt((prev) => ({
          ...prev,
          screenExitCount: Math.min(EXAM_LIMITS.MAX_SCREEN_EXIT_COUNT, (prev.screenExitCount || 0) + exitDelta),
          totalAwaySeconds: Math.min(EXAM_LIMITS.MAX_TOTAL_AWAY_SECONDS, (prev.totalAwaySeconds || 0) + awayDelta),
          proctorEvents: [...(prev.proctorEvents || []), ...newEvents].slice(0, EXAM_LIMITS.MAX_PROCTOR_EVENTS),
          essayWritingLog: [...(prev.essayWritingLog || []), ...newEssayLogs].slice(0, EXAM_LIMITS.MAX_ESSAY_LOG_ENTRIES),
          lockedByProctor: opts?.triggerLock ? true : opts?.tryStudentUnlock ? false : prev.lockedByProctor,
          ...(opts?.submit ? { status: 'submitted' as const, submittedOfflineLate: opts.submit.isLate, receiptCode: code || prev.receiptCode } : {}),
        }));

        if (opts?.triggerLock) {
          setLocalLockStartedAtMs(Date.now());
        }
        if (opts?.tryStudentUnlock) {
          setLocalLockStartedAtMs(null);
        }
        if (opts?.submit) {
          saveHaltedRef.current = true;
          clearLocalExamBackup(attemptRef.current.id);
          setReceiptCode(code || '');
          setSubmittedLateFlag(opts.submit.isLate);
          setViewMode('receipt');
        }
        return true;
      }

      // Refused save handling (Correction 1: NEVER repeat refused saves in a loop!)
      if (res.reason === 'teacher_ended') {
        saveHaltedRef.current = true;
        if (res.freshAttempt) setAttempt(res.freshAttempt);
        setViewMode('teacher_ended');
        return false;
      }
      if (res.reason === 'another_device') {
        saveHaltedRef.current = true;
        if (res.freshAttempt) setAttempt(res.freshAttempt);
        setDeviceConflict(true);
        return false;
      }
      if (res.reason === 'unlocked_by_teacher') {
        if (res.freshAttempt) setAttempt(res.freshAttempt);
        setLocalLockStartedAtMs(null);
        setProctorNotice('Your teacher unlocked your exam. You may continue.');
        return false;
      }
      if (res.reason === 'time_finished') {
        if (res.freshAttempt?.status === 'submitted') {
          saveHaltedRef.current = true;
          clearLocalExamBackup(attemptRef.current.id);
          setReceiptCode(res.freshAttempt.receiptCode || makeExamReceiptCode(attemptRef.current.id));
          setSubmittedLateFlag(Boolean(res.freshAttempt.submittedOfflineLate));
          setViewMode('receipt');
          return true;
        }
        // Send the one-time late submit automatically
        if (!opts?.submit?.isLate) {
          return flushDeltaSave({
            submit: { isLate: true, explanation: studentExplanation },
          });
        }
        return false;
      }

      // Network / transient error
      setOfflineBanner(true);
      return false;
    },
    [receiptCode, studentExplanation, viewMode]
  );

  // Auto-submit once when timer reaches 0
  useEffect(() => {
    if (
      viewMode === 'taking' &&
      !deviceConflict &&
      !autoSubmittedRef.current &&
      remainingSeconds <= 0 &&
      startedAtMs > 0
    ) {
      autoSubmittedRef.current = true;
      void flushDeltaSave({
        submit: { isLate: false, explanation: studentExplanation },
      });
    }
  }, [remainingSeconds, viewMode, deviceConflict, startedAtMs, flushDeltaSave, studentExplanation]);

  // Auto-save every 3 minutes while active
  useEffect(() => {
    if (viewMode === 'receipt' || viewMode === 'teacher_ended') return;
    const interval = window.setInterval(() => {
      if (!saveHaltedRef.current) {
        void flushDeltaSave();
      }
    }, 3 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [flushDeltaSave, viewMode]);

  // Save on part change
  useEffect(() => {
    if (!currentItem) return;
    if (prevPartRef.current !== null && prevPartRef.current !== currentItem.partNumber) {
      void flushDeltaSave();
    }
    prevPartRef.current = currentItem.partNumber;
  }, [currentItem, flushDeltaSave]);

  // Sync automatically when coming back online
  useEffect(() => {
    const onOnline = () => {
      setOfflineBanner(false);
      if (!saveHaltedRef.current && viewMode !== 'receipt' && viewMode !== 'teacher_ended') {
        void flushDeltaSave();
      }
    };
    const onOffline = () => {
      setOfflineBanner(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushDeltaSave, viewMode]);

  // Proctor: screen exit / tab switch detection (ignores < 3 seconds)
  useEffect(() => {
    if (viewMode === 'receipt' || viewMode === 'teacher_ended') return;

    const handleLeave = () => {
      if (leaveStartedAtRef.current === null) {
        leaveStartedAtRef.current = Date.now();
      }
    };

    const handleReturn = () => {
      if (leaveStartedAtRef.current === null) return;
      const elapsedSec = Math.round((Date.now() - leaveStartedAtRef.current) / 1000);
      leaveStartedAtRef.current = null;
      if (elapsedSec < EXAM_LIMITS.MIN_EXIT_SECONDS_LOGGED) return;

      localScreenExitsRef.current += 1;
      pendingExitDeltaRef.current += 1;
      pendingAwayDeltaRef.current += elapsedSec;
      pendingEventsRef.current.push({
        id: makeUniqueEntryId('exit'),
        type: 'screen_exit',
        atMs: Date.now(),
        awaySeconds: elapsedSec,
        detail: `Away for ${elapsedSec}s`,
      });

      const exits = localScreenExitsRef.current;
      // Capture an event photo when returning from a logged screen exit (throttled to avoid burning all slots)
      if (Date.now() - lastEventPhotoAtRef.current > 45 * 1000) {
        lastEventPhotoAtRef.current = Date.now();
        window.setTimeout(() => {
          void tryCapturePhotoRef.current?.('screen_exit');
        }, 1200);
      }

      if (attemptRef.current.proctorLevel === 'strict' && exits >= 3 && !attemptRef.current.lockedByProctor) {
        setProctorNotice('You left the exam screen 3 times. The exam is paused for teacher review.');
        void flushDeltaSave({ triggerLock: true });
      } else if (exits === 1) {
        setProctorNotice('Please stay on the exam screen. This exit has been noted.');
        void flushDeltaSave();
      } else {
        setProctorNotice(`Screen exit #${exits} noted. Please stay on this page until you finish.`);
        void flushDeltaSave();
      }
    };

    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        handleLeave();
      } else {
        handleReturn();
      }
    };
    const onBlur = () => {
      // Tapping inside our official YouTube player fires window blur while the page stays visible.
      // Do NOT count a screen exit if the page is visible and focus moved into our YouTube player.
      window.setTimeout(() => {
        if (document.visibilityState === 'visible' && isActiveElementYouTubePlayer(document)) {
          return;
        }
        handleLeave();
      }, 0);
    };
    const onFocus = () => handleReturn();

    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [flushDeltaSave, viewMode]);

  // Essay writing log: sample every 1 minute (clamped at 230 entries)
  useEffect(() => {
    if (!essayItem || viewMode === 'receipt' || viewMode === 'teacher_ended') return;
    const timer = window.setInterval(() => {
      const text = answersRef.current[essayItem.id];
      const wc = countEssayWords(typeof text === 'string' ? text : '');
      if (wc > 0 || essayPasteAttemptsRef.current > 0) {
        essayMinuteIndexRef.current += 1;
        pendingEssayLogsRef.current.push({
          id: makeUniqueEntryId('ew'),
          minuteIndex: essayMinuteIndexRef.current,
          atMs: Date.now(),
          wordCount: wc,
          pasteAttempts: essayPasteAttemptsRef.current,
        });
        essayPasteAttemptsRef.current = 0;
      }
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [essayItem, viewMode]);

  // While locked: poll teacher unlock every 30s ONLY when page is visible (Correction 1)
  useEffect(() => {
    if (!attempt.lockedByProctor || viewMode === 'receipt' || viewMode === 'teacher_ended') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pollAttemptLockStatus(attemptRef.current.id).then((fresh) => {
        if (!fresh) return;
        if (fresh.status === 'submitted') {
          saveHaltedRef.current = true;
          setAttempt(fresh);
          setViewMode(fresh.teacherEndedAt ? 'teacher_ended' : 'receipt');
          return;
        }
        if (!fresh.lockedByProctor) {
          setAttempt(fresh);
          setLocalLockStartedAtMs(null);
          setProctorNotice('Your teacher unlocked your exam. You may continue.');
        }
      });
    }, EXAM_LIMITS.LOCK_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [attempt.lockedByProctor, viewMode]);

  // Always turn camera OFF cleanly when tab closes, navigates away, or exam ends
  useEffect(() => {
    const onPageExit = () => {
      stopExamCamera();
    };
    window.addEventListener('pagehide', onPageExit);
    window.addEventListener('beforeunload', onPageExit);
    return () => {
      window.removeEventListener('pagehide', onPageExit);
      window.removeEventListener('beforeunload', onPageExit);
      stopExamCamera();
    };
  }, [stopExamCamera]);

  // Keep movable camera picture strictly inside viewport on window resize / phone rotate
  useEffect(() => {
    const onResize = () => {
      setPipPos((prev) => ({
        x: Math.max(8, Math.min(window.innerWidth - 132, prev.x)),
        y: Math.max(60, Math.min(window.innerHeight - 132, prev.y)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Optional/required webcam stream + compact <=240px/<=15KB JPEG photo capture + camera-stopped safeguard
  useEffect(() => {
    if (
      !cameraEnabled ||
      cameraBypassedAfterWait ||
      viewMode === 'receipt' ||
      viewMode === 'teacher_ended'
    ) {
      stopExamCamera();
      tryCapturePhotoRef.current = null;
      return;
    }

    let cancelled = false;
    let startTimeout: number | undefined;
    let periodicTimeout: number | undefined;
    let healthInterval: number | undefined;
    let muteGraceTimeout: number | undefined;

    const triggerCameraStopped = () => {
      if (cancelled || saveHaltedRef.current) return;
      setCameraActive(false);
      // Save student answers immediately when camera stops
      void flushDeltaSave();
      setCameraStoppedAtMs((prev) => prev ?? Date.now());
    };

    const tryCapture = async (
      reason: ExamProctorPhotoDoc['reason'],
      preCapturedDataUrl?: string | null
    ) => {
      if (cancelled || saveHaltedRef.current) return;
      if (photoCountRef.current >= attemptRef.current.maxPhotosPerAttempt) return;
      const dataUrl = preCapturedDataUrl || captureCompactProctorPhoto(videoRef.current);
      if (!dataUrl) return;
      const idx = photoCountRef.current;
      photoCountRef.current += 1;
      // If upload fails, exam MUST continue seamlessly
      const ok = await uploadProctorPhoto({
        attempt: attemptRef.current,
        photoIndex: idx,
        reason,
        imageDataUrl: dataUrl,
      }).catch(() => false);
      if (!ok) {
        photoCountRef.current = Math.max(0, photoCountRef.current - 1);
      }
    };

    tryCapturePhotoRef.current = tryCapture;

    const scheduleNextRandomPhoto = () => {
      if (cancelled) return;
      const maxSlots = Math.max(2, attemptRef.current.maxPhotosPerAttempt);
      const baseMs = Math.max(
        3 * 60 * 1000,
        Math.floor((attemptRef.current.allowedMinutes * 60 * 1000) / maxSlots)
      );
      // Randomize ±25% so check-in photos occur at natural varied times
      const jitter = 0.75 + Math.random() * 0.5;
      const delayMs = Math.max(90 * 1000, Math.round(baseMs * jitter));
      periodicTimeout = window.setTimeout(async () => {
        if (cancelled) return;
        await tryCapture('periodic');
        scheduleNextRandomPhoto();
      }, delayMs);
    };

    const initCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          triggerCameraStopped();
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }
        mediaStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
        setCameraActive(true);
        setCameraStoppedAtMs(null);
        setRestartingCamera(false);
        darkConsecutiveRef.current = 0;

        // Monitor hardware track stop / mute
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => triggerCameraStopped();
          videoTrack.onmute = () => {
            if (muteGraceTimeout) window.clearTimeout(muteGraceTimeout);
            muteGraceTimeout = window.setTimeout(() => {
              if (!cancelled && videoTrack.muted) {
                triggerCameraStopped();
              }
            }, 4000);
          };
          videoTrack.onunmute = () => {
            if (muteGraceTimeout) window.clearTimeout(muteGraceTimeout);
          };
        }

        // Start photo: use confirmed Step 3 start photo immediately if provided, else capture from live video
        if (photoCountRef.current === 0 && !startPhotoUploadedRef.current) {
          startPhotoUploadedRef.current = true;
          if (initialStartPhotoDataUrl) {
            void tryCapture('start', initialStartPhotoDataUrl);
          } else {
            startTimeout = window.setTimeout(() => void tryCapture('start'), 3000);
          }
        }

        // Random periodic photos across the exam
        scheduleNextRandomPhoto();

        // Gentle 8-second health + dark-covered lens check
        healthInterval = window.setInterval(() => {
          if (cancelled || saveHaltedRef.current) return;
          const activeTrack = mediaStreamRef.current?.getVideoTracks()[0];
          if (!activeTrack || activeTrack.readyState !== 'live' || !mediaStreamRef.current?.active) {
            triggerCameraStopped();
            return;
          }
          if (isVideoFrameTooDark(videoRef.current)) {
            darkConsecutiveRef.current += 1;
            if (
              darkConsecutiveRef.current >= 2 &&
              Date.now() - lastDarkEventAtRef.current > 3 * 60 * 1000
            ) {
              lastDarkEventAtRef.current = Date.now();
              pendingEventsRef.current.push({
                id: makeUniqueEntryId('dark'),
                type: 'camera_dark',
                atMs: Date.now(),
                detail: 'Camera picture looked very dark or covered',
              });
              void tryCapture('dark_camera');
              void flushDeltaSave();
            }
          } else {
            darkConsecutiveRef.current = 0;
          }
        }, 8000);
      } catch {
        setRestartingCamera(false);
        triggerCameraStopped();
      }
    };

    void initCamera();

    return () => {
      cancelled = true;
      if (startTimeout) window.clearTimeout(startTimeout);
      if (periodicTimeout) window.clearTimeout(periodicTimeout);
      if (healthInterval) window.clearInterval(healthInterval);
      if (muteGraceTimeout) window.clearTimeout(muteGraceTimeout);
      tryCapturePhotoRef.current = null;
      stopExamCamera();
    };
  }, [
    cameraEnabled,
    cameraBypassedAfterWait,
    cameraRestartNonce,
    viewMode,
    initialStartPhotoDataUrl,
    flushDeltaSave,
    stopExamCamera,
  ]);

  // Keyboard shortcuts (1-4 for options, N next, B back, F flag) when not typing
  useEffect(() => {
    if (viewMode !== 'taking' || attempt.lockedByProctor || deviceConflict) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;

      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(items.length - 1, i + 1));
      } else if (key === 'b') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (key === 'f' && currentItem) {
        e.preventDefault();
        setFlaggedIds((prev) => {
          const next = prev.includes(currentItem.id)
            ? prev.filter((id) => id !== currentItem.id)
            : [...prev, currentItem.id];
          flaggedDirtyRef.current = true;
          persistLocalBackup(answersRef.current, next, listeningPlaysRef.current);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, attempt.lockedByProctor, deviceConflict, items.length, currentItem, persistLocalBackup]);

  // Handlers
  const handleAnswerChange = (questionId: string, val: ExamStudentAnswerValue) => {
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: val };
      dirtyAnswersRef.current[questionId] = val;
      persistLocalBackup(next, flaggedRef.current, listeningPlaysRef.current);
      return next;
    });
  };

  const handleToggleFlag = (questionId: string) => {
    setFlaggedIds((prev) => {
      const next = prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId];
      flaggedDirtyRef.current = true;
      persistLocalBackup(answersRef.current, next, listeningPlaysRef.current);
      return next;
    });
  };

  const handleIncrementAudioPlay = (audioId: string) => {
    const nextCount = (listeningPlaysRef.current[audioId] || 0) + 1;
    dirtyListeningPlaysRef.current[audioId] = nextCount;
    setListeningPlays((prev) => {
      const next = { ...prev, [audioId]: nextCount };
      listeningPlaysRef.current = next;
      persistLocalBackup(answersRef.current, flaggedRef.current, next);
      return next;
    });
    // Persist immediately so reloading the page never grants extra plays
    void flushDeltaSave();
  };

  const handleAskTeacherAboutAudio = (audioId: string) => {
    setNotifiedAudioIds((prev) => ({ ...prev, [audioId]: true }));
    pendingEventsRef.current.push({
      id: makeUniqueEntryId('yt_help'),
      type: 'offline_detected',
      detail: `Student asked teacher for help: video/audio ${audioId} failed to load`,
      atMs: Date.now(),
    });
    setProctorNotice('Your teacher has been notified that the video had a problem. Please answer the other questions while you wait.');
    void flushDeltaSave();
  };

  const handleBlockedCopyPaste = (type: 'copy_blocked' | 'paste_blocked' | 'context_blocked') => {
    if (type === 'paste_blocked') {
      essayPasteAttemptsRef.current += 1;
    }
    pendingEventsRef.current.push({
      id: makeUniqueEntryId('cp'),
      type,
      atMs: Date.now(),
    });
  };

  const handleContinueOnThisDevice = async () => {
    setTakingOver(true);
    setDeviceSwitchBlockedMsg(null);
    const res = await takeOverExamOnThisDevice({
      attemptId: attemptRef.current.id,
      localAnswers: answersRef.current,
      localFlaggedIds: flaggedRef.current,
    });
    setTakingOver(false);

    if (!res.ok) {
      if (res.reason === 'already_submitted') {
        saveHaltedRef.current = true;
        setViewMode('receipt');
        return;
      }
      setDeviceSwitchBlockedMsg(res.message);
      return;
    }

    setAttempt(res.attempt);
    setAnswers({ ...(res.attempt.answers || {}) });
    setFlaggedIds([...(res.attempt.flaggedIds || [])]);
    dirtyAnswersRef.current = {};
    flaggedDirtyRef.current = false;
    saveHaltedRef.current = false;
    setDeviceConflict(false);
    setProctorNotice('Your answers from both devices have been combined safely.');
  };

  const handleConfirmSubmit = async () => {
    setSubmitting(true);
    stopExamCamera();
    const isLate = serverNowMs > examEndsAtMs + 2 * 60 * 1000;
    await flushDeltaSave({
      submit: { isLate, explanation: studentExplanation },
    });
    setSubmitting(false);
  };

  const handleStudentSelfUnlock = async () => {
    setUnlockingNow(true);
    await flushDeltaSave({ tryStudentUnlock: true });
    setUnlockingNow(false);
  };

  const handleContinueAfterCameraOffWait = async () => {
    pendingEventsRef.current.push({
      id: makeUniqueEntryId('camoff'),
      type: 'camera_off',
      atMs: Date.now(),
      detail: 'Camera off - check (continued after 2-minute camera stop)',
    });
    setCameraBypassedAfterWait(true);
    setCameraStoppedAtMs(null);
    setProctorNotice(
      isMy
        ? 'ကင်မရာပိတ်သွားကြောင်း မှတ်တမ်းတင်ပြီး စာမေးပွဲ ဆက်ဖြေနိုင်ပါပြီ။'
        : 'Marked as "Camera off - check". You may finish your exam.'
    );
    await flushDeltaSave();
  };

  // Lock auto-unlock countdown & 2-minute camera-off wait countdown
  const lockRefMs = localLockStartedAtMs || timestampToMs(attempt.lockedAt) || Date.now();
  const lockSecondsLeft = Math.max(
    0,
    Math.ceil((lockRefMs + EXAM_LIMITS.LOCK_AUTO_UNLOCK_MS - nowMs) / 1000)
  );
  const cameraOffSecondsLeft = cameraStoppedAtMs
    ? Math.max(0, Math.ceil((cameraStoppedAtMs + EXAM_LIMITS.CAMERA_OFF_WAIT_MS - nowMs) / 1000))
    : 0;

  // Styling tokens (Cambridge paper-like calm light & dark modes)
  const bgCls = darkMode ? 'bg-slate-950 text-slate-100' : 'bg-[#FAF8F5] text-stone-900';
  const barCls = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-stone-200 text-stone-900';
  const cardCls = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-stone-200 text-stone-900';
  const mutedCls = darkMode ? 'text-slate-400' : 'text-stone-500';

  // ==================== RECEIPT SCREEN ====================
  if (viewMode === 'receipt') {
    return (
      <div className={`fixed inset-0 z-50 overflow-y-auto ${bgCls}`}>
        <div className="max-w-xl mx-auto px-4 py-14">
          <div className={`border rounded-lg p-7 space-y-5 ${cardCls}`}>
            <div className="w-11 h-11 rounded-md bg-emerald-700 text-white flex items-center justify-center">
              <Check className="w-6 h-6" />
            </div>
            <div>
              <p className={`text-xs ${mutedCls}`}>Heinfinity English · Exam submitted</p>
              <h1 className="text-2xl font-semibold mt-1">{assignment.title}</h1>
            </div>
            <p className="text-sm leading-relaxed">
              Your exam answers have been safely received. Your teacher will mark Part 8 (Essay) and
              review your paper before releasing your full result.
            </p>
            <div
              className={`p-4 border rounded-md space-y-1.5 text-sm ${
                darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-stone-50 border-stone-200'
              }`}
            >
              <div className="flex justify-between">
                <span className={mutedCls}>Receipt number</span>
                <span className="font-mono font-semibold">{receiptCode || attempt.receiptCode || 'HE-SAVED'}</span>
              </div>
              <div className="flex justify-between">
                <span className={mutedCls}>Student</span>
                <span className="font-medium">{attempt.studentName}</span>
              </div>
              <div className="flex justify-between">
                <span className={mutedCls}>Questions answered</span>
                <span className="tabular-nums font-medium">
                  {answeredCount} / {items.length}
                </span>
              </div>
              {submittedLateFlag && (
                <p className="text-xs text-amber-700 dark:text-amber-300 pt-1">
                  Submitted after reconnect (marked for teacher review).
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onExitToPortal}
              className="w-full py-3 px-4 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[48px]"
            >
              Return to My Exams
            </button>
          </div>
          <p className={`text-center text-xs mt-8 ${mutedCls}`}>Heinfinity English · Say it out loud.</p>
        </div>
      </div>
    );
  }

  // ==================== TEACHER ENDED SCREEN ====================
  if (viewMode === 'teacher_ended') {
    return (
      <div className={`fixed inset-0 z-50 overflow-y-auto ${bgCls}`}>
        <div className="max-w-xl mx-auto px-4 py-14">
          <div className={`border rounded-lg p-7 space-y-5 ${cardCls}`}>
            <h1 className="text-xl font-semibold">Your teacher ended the exam.</h1>
            <p className="text-sm leading-relaxed">
              All answers saved up to this moment have been kept for marking. Please return to your
              Exams page or speak with your teacher if you have questions.
            </p>
            <button
              type="button"
              onClick={onExitToPortal}
              className="w-full py-3 px-4 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[48px]"
            >
              Return to My Exams
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== MAIN EXAM SHELL ====================
  const partsWithRanges = partMeta.map((p) => {
    const partIndices = items
      .map((it, idx) => (it.partNumber === p.partNumber ? idx : -1))
      .filter((idx) => idx >= 0);
    return { ...p, indices: partIndices };
  });

  const renderNavigator = () => (
    <div className="space-y-5">
      <div>
        <p className={`text-xs font-medium mb-2 ${mutedCls}`}>Parts</p>
        <div className="space-y-1">
          {partsWithRanges.map((p) => {
            if (p.indices.length === 0) return null;
            const isCurrentPart = currentItem?.partNumber === p.partNumber;
            const doneInPart = p.indices.filter((idx) =>
              isAnswerProvided(items[idx], answers[items[idx].id])
            ).length;
            return (
              <button
                key={p.partNumber}
                type="button"
                onClick={() => {
                  setCurrentIndex(p.indices[0]);
                  setViewMode('taking');
                  setMobileNavOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-md text-xs flex items-center justify-between transition-colors min-h-[38px] ${
                  isCurrentPart
                    ? darkMode
                      ? 'bg-slate-800 text-white font-semibold'
                      : 'bg-stone-200/80 text-stone-900 font-semibold'
                    : darkMode
                      ? 'text-slate-300 hover:bg-slate-800/60'
                      : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <span className="truncate">
                  {p.partNumber}. {p.title}
                </span>
                <span className={`tabular-nums ml-2 shrink-0 ${mutedCls}`}>
                  {doneInPart}/{p.indices.length}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className={`text-xs font-medium mb-2 ${mutedCls}`}>Questions</p>
        <div className="grid grid-cols-5 gap-1.5">
          {items.map((it, idx) => {
            const answered = isAnswerProvided(it, answers[it.id]);
            const flagged = flaggedIds.includes(it.id);
            const active = viewMode === 'taking' && idx === currentIndex;
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  setCurrentIndex(idx);
                  setViewMode('taking');
                  setMobileNavOpen(false);
                }}
                aria-label={`Question ${idx + 1}${answered ? ', answered' : ''}${flagged ? ', flagged' : ''}`}
                className={`relative h-10 rounded-md border text-xs font-medium tabular-nums flex items-center justify-center transition-colors ${
                  active
                    ? 'border-rose-800 bg-rose-800 text-white'
                    : answered
                      ? darkMode
                        ? 'border-emerald-700 bg-emerald-950/40 text-emerald-200'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-900'
                      : darkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-300'
                        : 'border-stone-300 bg-white text-stone-700'
                }`}
              >
                <span>{idx + 1}</span>
                {answered && !active && (
                  <Check className="w-2.5 h-2.5 absolute bottom-0.5 right-0.5 text-emerald-700 dark:text-emerald-300" />
                )}
                {flagged && (
                  <Flag className="w-2.5 h-2.5 absolute top-0.5 right-0.5 text-amber-600 dark:text-amber-400 fill-current" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div
      translate="no"
      onCopy={(e) => {
        e.preventDefault();
        handleBlockedCopyPaste('copy_blocked');
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        handleBlockedCopyPaste('context_blocked');
      }}
      className={`notranslate fixed inset-0 z-50 flex flex-col ${bgCls} select-none`}
    >
      {/* Top Bar */}
      <header className={`border-b px-4 py-2.5 flex items-center justify-between gap-3 shrink-0 ${barCls}`}>
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="lg:hidden p-2 border rounded-md min-h-[40px] min-w-[40px] flex items-center justify-center border-stone-300 dark:border-slate-700"
            aria-label="Open question list"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{assignment.title}</div>
            <div className={`text-xs truncate ${mutedCls}`}>
              Heinfinity English · {attempt.studentName} ·{' '}
              <span className="tabular-nums">
                {answeredCount} / {items.length} answered
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Countdown */}
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-md text-sm font-semibold tabular-nums ${
              isLowTime
                ? 'border-rose-700 bg-rose-50 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-500'
                : darkMode
                  ? 'border-slate-700 bg-slate-800 text-slate-100'
                  : 'border-stone-300 bg-stone-50 text-stone-900'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>{formatCountdown(remainingSeconds)}</span>
          </div>

          {/* Font size toggle */}
          <div className="hidden sm:inline-flex border rounded-md overflow-hidden border-stone-300 dark:border-slate-700">
            {(['sm', 'md', 'lg'] as const).map((sz, i) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSizeScale(sz)}
                className={`px-2 py-1.5 text-xs font-medium min-h-[36px] ${
                  fontSizeScale === sz
                    ? 'bg-rose-800 text-white'
                    : darkMode
                      ? 'bg-slate-900 text-slate-300'
                      : 'bg-white text-stone-700'
                }`}
              >
                {i === 0 ? 'A-' : i === 1 ? 'A' : 'A+'}
              </button>
            ))}
          </div>

          {/* Dark mode */}
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle dark mode"
            className="p-2 border rounded-md min-h-[38px] min-w-[38px] flex items-center justify-center border-stone-300 dark:border-slate-700"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Review & Submit */}
          <button
            type="button"
            onClick={() => {
              void flushDeltaSave();
              setViewMode((v) => (v === 'review' ? 'taking' : 'review'));
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs sm:text-sm font-medium min-h-[40px]"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{viewMode === 'review' ? 'Back to exam' : 'Submit'}</span>
          </button>
        </div>
      </header>

      {/* Banners (offline / proctor notice) */}
      {offlineBanner && (
        <div className="px-4 py-2 bg-amber-100 border-b border-amber-300 text-amber-950 text-xs flex items-center justify-center gap-2 shrink-0">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Connection lost — your answers are saved safely on this device and will sync automatically when you reconnect.
          </span>
        </div>
      )}
      {proctorNotice && (
        <div className="px-4 py-2 bg-stone-200 dark:bg-slate-800 border-b border-stone-300 dark:border-slate-700 text-xs flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>{proctorNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setProctorNotice(null)}
            className="p-1 hover:underline text-xs font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Sidebar Navigator */}
        <aside
          className={`hidden lg:flex flex-col w-64 border-r p-4 overflow-y-auto shrink-0 ${barCls}`}
        >
          {renderNavigator()}

          <div className={`mt-auto pt-4 border-t border-stone-200 dark:border-slate-800 text-[11px] ${mutedCls}`}>
            {savingNow
              ? 'Saving answers...'
              : `Last synced ${new Date(lastSavedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
          </div>
        </aside>

        {/* Question / Review Area */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 select-text">
          {viewMode === 'review' ? (
            <div className="max-w-2xl mx-auto space-y-6">
              <div className={`border rounded-lg p-6 space-y-5 ${cardCls}`}>
                <div>
                  <h2 className="text-xl font-semibold">Review before submitting</h2>
                  <p className={`text-sm mt-1 ${mutedCls}`}>
                    Check any unanswered or flagged questions before you finish.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3 text-sm border-y py-4 border-stone-200 dark:border-slate-800">
                  <div>
                    <p className={`text-xs ${mutedCls}`}>Answered</p>
                    <p className="text-lg font-semibold tabular-nums">{answeredCount}</p>
                  </div>
                  <div>
                    <p className={`text-xs ${mutedCls}`}>Unanswered</p>
                    <p className="text-lg font-semibold tabular-nums">{items.length - answeredCount}</p>
                  </div>
                  <div>
                    <p className={`text-xs ${mutedCls}`}>Flagged</p>
                    <p className="text-lg font-semibold tabular-nums">{flaggedIds.length}</p>
                  </div>
                </div>

                {items.some((it) => !isAnswerProvided(it, answers[it.id])) && (
                  <div>
                    <p className="text-xs font-medium mb-2">Jump to unanswered questions:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {items.map((it, idx) =>
                        !isAnswerProvided(it, answers[it.id]) ? (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => {
                              setCurrentIndex(idx);
                              setViewMode('taking');
                            }}
                            className="px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium tabular-nums min-h-[36px]"
                          >
                            Q{idx + 1}
                          </button>
                        ) : null
                      )}
                    </div>
                  </div>
                )}

                {flaggedIds.length > 0 && (
                  <div>
                    <p className="text-xs font-medium mb-2">Jump to flagged questions:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {items.map((it, idx) =>
                        flaggedIds.includes(it.id) ? (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => {
                              setCurrentIndex(idx);
                              setViewMode('taking');
                            }}
                            className="px-3 py-1.5 border border-amber-500 text-amber-800 dark:text-amber-300 rounded-md text-xs font-medium tabular-nums min-h-[36px]"
                          >
                            Q{idx + 1}
                          </button>
                        ) : null
                      )}
                    </div>
                  </div>
                )}

                {/* Optional student explanation */}
                <div>
                  <label className="block text-sm font-medium mb-1.5">
                    Do you want to tell your teacher anything? (optional)
                  </label>
                  <p className={`text-xs mb-2 ${mutedCls}`}>
                    For example, if your internet dropped or a phone call interrupted you.
                  </p>
                  <textarea
                    value={studentExplanation}
                    onChange={(e) => setStudentExplanation(e.target.value.slice(0, EXAM_LIMITS.MAX_EXPLANATION_CHARS))}
                    rows={3}
                    placeholder="Optional note for your teacher..."
                    className={`w-full p-3 border rounded-md text-sm ${
                      darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-100'
                        : 'bg-white border-stone-300 text-stone-900'
                    }`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setViewMode('taking')}
                    className="px-4 py-2.5 border border-stone-300 dark:border-slate-600 rounded-md text-sm font-medium min-h-[48px]"
                  >
                    Continue checking
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmSubmit}
                    className="px-6 py-2.5 bg-rose-800 hover:bg-rose-900 disabled:opacity-60 text-white rounded-md text-sm font-medium min-h-[48px]"
                  >
                    {submitting ? 'Submitting...' : 'Confirm and submit exam'}
                  </button>
                </div>
              </div>
            </div>
          ) : currentItem ? (
            <div className="space-y-6">
              <ExamQuestionRenderer
                item={currentItem}
                questionNumber={currentIndex + 1}
                totalQuestions={items.length}
                answer={answers[currentItem.id]}
                onChangeAnswer={(val) => handleAnswerChange(currentItem.id, val)}
                optionOrderSeed={attempt.optionOrderSeed}
                passage={currentItem.passageId ? passagesById.get(currentItem.passageId) : undefined}
                audioAsset={currentItem.audioId ? audioById.get(currentItem.audioId) : undefined}
                audioPlaysUsed={currentItem.audioId ? listeningPlays[currentItem.audioId] || 0 : 0}
                onIncrementAudioPlay={handleIncrementAudioPlay}
                attemptId={attempt.id}
                onAskTeacherAboutAudio={handleAskTeacherAboutAudio}
                notifiedAudioIds={notifiedAudioIds}
                essayTopic={currentItem.type === 'essay' ? assignedEssayTopic : undefined}
                fontSizeScale={fontSizeScale}
                darkMode={darkMode}
                onPasteBlocked={() => handleBlockedCopyPaste('paste_blocked')}
              />

              {/* Bottom Navigation */}
              <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3 pb-8">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 border rounded-md text-sm font-medium min-h-[48px] disabled:opacity-40 ${
                    darkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-100'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  Back
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleFlag(currentItem.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 border rounded-md text-sm font-medium min-h-[48px] ${
                    flaggedIds.includes(currentItem.id)
                      ? 'border-amber-600 bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
                      : darkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-200'
                        : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  <Flag className="w-4 h-4" />
                  {flaggedIds.includes(currentItem.id) ? 'Flagged' : 'Flag for review'}
                </button>

                {currentIndex < items.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.min(items.length - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[48px]"
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void flushDeltaSave();
                      setViewMode('review');
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[48px]"
                  >
                    Review & Submit
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </main>
      </div>

      {/* Mobile Navigator Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
          <div className={`relative w-72 max-w-[85vw] h-full p-4 overflow-y-auto ${barCls}`}>
            <div className="flex items-center justify-between mb-4">
              <span className="text-sm font-semibold">Exam Navigator</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavigator()}
          </div>
        </div>
      )}

      {/* Two-Device Conflict Overlay (Correction 1) */}
      {deviceConflict && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`max-w-md w-full border rounded-lg p-6 space-y-4 ${cardCls}`}>
            <h2 className="text-lg font-semibold">Your exam is open on another device.</h2>
            <p className={`text-sm leading-relaxed ${mutedCls}`}>
              Saving on this screen has paused so answers are not overwritten. If you want to finish
              the exam here, tap Continue here and we will combine your saved answers from both
              devices.
            </p>
            {deviceSwitchBlockedMsg && (
              <p className="text-sm text-rose-700 dark:text-rose-300 font-medium">
                {deviceSwitchBlockedMsg}
              </p>
            )}
            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                disabled={takingOver || Boolean(deviceSwitchBlockedMsg)}
                onClick={handleContinueOnThisDevice}
                className="flex-1 py-2.5 px-4 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white rounded-md text-sm font-medium min-h-[46px]"
              >
                {takingOver ? 'Syncing...' : 'Continue here'}
              </button>
              <button
                type="button"
                onClick={onExitToPortal}
                className="py-2.5 px-4 border border-stone-300 dark:border-slate-600 rounded-md text-sm font-medium min-h-[46px]"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Small Movable Camera Picture ("Camera on") — works on phones & desktop without covering buttons */}
      {cameraEnabled && !cameraBypassedAfterWait && (
        <div
          style={{ left: `${pipPos.x}px`, top: `${pipPos.y}px` }}
          className={`fixed z-40 rounded-lg overflow-hidden shadow-lg border transition-shadow select-none ${
            darkMode
              ? 'bg-slate-900 border-slate-700 text-slate-100'
              : 'bg-white border-stone-300 text-stone-900'
          } ${cameraPipMinimized ? 'w-28' : 'w-28 sm:w-36'}`}
        >
          <div
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              pipDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: pipPos.x,
                origY: pipPos.y,
                dragging: true,
              };
            }}
            onPointerMove={(e) => {
              if (!pipDragRef.current.dragging) return;
              const nextX = pipDragRef.current.origX + (e.clientX - pipDragRef.current.startX);
              const nextY = pipDragRef.current.origY + (e.clientY - pipDragRef.current.startY);
              const maxX = Math.max(8, window.innerWidth - 132);
              const maxY = Math.max(60, window.innerHeight - 132);
              setPipPos({
                x: Math.max(8, Math.min(maxX, nextX)),
                y: Math.max(60, Math.min(maxY, nextY)),
              });
            }}
            onPointerUp={() => {
              pipDragRef.current.dragging = false;
            }}
            onPointerCancel={() => {
              pipDragRef.current.dragging = false;
            }}
            title={isMy ? 'ဆွဲရွှေ့နိုင်သည်' : 'Drag to move'}
            className="px-2 py-1 flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing touch-none text-[10px] font-semibold bg-stone-100 dark:bg-slate-800 border-b border-stone-200 dark:border-slate-700"
          >
            <span className="inline-flex items-center gap-1 truncate">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  cameraActive ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {cameraActive
                ? isMy
                  ? 'ကင်မရာ ဖွင့်ထားသည်'
                  : 'Camera on'
                : isMy
                  ? 'ကင်မရာ စစ်နေသည်'
                  : 'Camera'}
            </span>
            <span className="inline-flex items-center gap-1 shrink-0">
              <GripHorizontal className="w-3 h-3 text-stone-400" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCameraPipMinimized((v) => !v);
                }}
                aria-label="Resize camera box"
                className="text-[10px] px-1 rounded hover:bg-stone-200 dark:hover:bg-slate-700"
              >
                {cameraPipMinimized ? '+' : '−'}
              </button>
            </span>
          </div>
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full bg-black object-cover ${
              cameraPipMinimized ? 'h-0 opacity-0 pointer-events-none' : 'h-20 sm:h-24'
            }`}
          />
        </div>
      )}

      {/* Camera Stopped Overlay: saves answers immediately, covers questions, allows continue after 2 minutes as "Camera off - check" */}
      {cameraEnabled &&
        cameraStoppedAtMs !== null &&
        !cameraBypassedAfterWait &&
        !deviceConflict &&
        !attempt.lockedByProctor && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <div className={`max-w-md w-full border rounded-xl p-6 space-y-4 ${cardCls}`}>
              <div className="w-11 h-11 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center justify-center">
                <Camera className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-semibold">
                {isMy
                  ? 'ကျေးဇူးပြုပြီး သင့်ကင်မရာကို ပြန်ဖွင့်ပေးပါ။'
                  : 'Please turn your camera on again.'}
              </h2>
              <p className={`text-sm leading-relaxed ${mutedCls}`}>
                {isMy
                  ? 'သင့်အဖြေများကို လုံခြုံစွာ သိမ်းထားပြီးပါပြီ။ ကင်မရာကို ပြန်ဖွင့်ပြီး စာမေးပွဲ ဆက်ဖြေပါ။'
                  : 'Your answers have been saved safely. Turn your camera back on to see your questions again.'}
              </p>

              <button
                type="button"
                disabled={restartingCamera}
                onClick={() => {
                  setRestartingCamera(true);
                  setCameraRestartNonce((n) => n + 1);
                }}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-rose-800 hover:bg-rose-900 disabled:opacity-60 text-white rounded-lg text-sm font-semibold min-h-[48px]"
              >
                <RefreshCw className={`w-4 h-4 ${restartingCamera ? 'animate-spin' : ''}`} />
                {restartingCamera
                  ? isMy
                    ? 'ကင်မရာ ဖွင့်နေပါတယ်...'
                    : 'Turning camera on...'
                  : isMy
                    ? 'ကင်မရာ ပြန်ဖွင့်မယ်'
                    : 'Turn camera on'}
              </button>

              <div className="pt-2 border-t border-stone-200 dark:border-slate-700 space-y-2.5">
                {cameraOffSecondsLeft > 0 ? (
                  <p className={`text-xs tabular-nums ${mutedCls}`}>
                    {isMy
                      ? `ကင်မရာ ပြန်ဖွင့်မရပါက ${formatCountdown(cameraOffSecondsLeft)} အကြာတွင် "Camera off - check" မှတ်တမ်းဖြင့် ဆက်ဖြေနိုင်ပါမည်။`
                      : `If your camera cannot turn back on, you can continue in ${formatCountdown(cameraOffSecondsLeft)} (marked "Camera off - check").`}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleContinueAfterCameraOffWait()}
                    className="w-full py-2.5 px-4 border border-stone-300 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-800 rounded-lg text-sm font-medium min-h-[44px]"
                  >
                    {isMy ? 'စာမေးပွဲ ဆက်ဖြေမယ်' : 'Continue exam'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

      {/* Proctor Lock Overlay (polls teacher unlock every 30s while visible + 10-min auto-unlock) */}
      {attempt.lockedByProctor && !deviceConflict && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <div className={`max-w-md w-full border rounded-lg p-6 space-y-4 ${cardCls}`}>
            <div className="w-10 h-10 rounded-md bg-stone-200 dark:bg-slate-800 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-semibold">Exam paused</h2>
            <p className={`text-sm leading-relaxed ${mutedCls}`}>
              You left the exam screen multiple times. Your answers are safely saved. Your teacher
              can unlock your exam right away, or you may resume automatically after the wait timer.
            </p>
            <div className="text-sm font-medium tabular-nums">
              {lockSecondsLeft > 0
                ? `Auto-unlock available in ${formatCountdown(lockSecondsLeft)}`
                : 'You can now continue your exam.'}
            </div>
            {lockSecondsLeft <= 0 && (
              <button
                type="button"
                disabled={unlockingNow}
                onClick={handleStudentSelfUnlock}
                className="w-full py-2.5 px-4 bg-rose-800 hover:bg-rose-900 disabled:opacity-60 text-white rounded-md text-sm font-medium min-h-[46px]"
              >
                {unlockingNow ? 'Resuming...' : 'Continue exam'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
