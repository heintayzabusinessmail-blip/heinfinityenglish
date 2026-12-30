import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AlertCircle, HelpCircle, Loader2, Play, RotateCcw, WifiOff } from 'lucide-react';
import {
  clearActivePlayState,
  formatMmSs,
  getYouTubePlayerErrorMessage,
  loadActivePlayState,
  saveActivePlayState,
} from '../../utils/youtubeListening';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        config: {
          width?: number | string;
          height?: number | string;
          videoId: string;
          playerVars?: Record<string, number | string | undefined>;
          events?: {
            onReady?: (event: { target: YouTubePlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YouTubePlayerInstance }) => void;
            onError?: (event: { data: number; target: YouTubePlayerInstance }) => void;
          };
        }
      ) => YouTubePlayerInstance;
      PlayerState?: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    __heinfinityYtApiPromise?: Promise<void>;
  }
}

interface YouTubePlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
  loadVideoById?: (opts: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
  cueVideoById?: (opts: { videoId: string; startSeconds?: number; endSeconds?: number }) => void;
}

export interface YouTubeExamPlayerHandle {
  getCurrentTime: () => number;
  getDuration: () => number;
  seekTo: (seconds: number, autoplay?: boolean) => void;
  pause: () => void;
}

interface YouTubeExamPlayerProps {
  videoId: string;
  title?: string;
  startSeconds?: number;
  endSeconds?: number;
  mode: 'teacher' | 'student';
  // Student-only play tracking props
  attemptId?: string;
  audioId?: string;
  maxPlays?: number;
  playsUsed?: number;
  onPlayStarted?: (newPlaysUsed: number) => void;
  onAskTeacher?: () => void;
  teacherNotified?: boolean;
  // Teacher-only callbacks
  onReady?: (durationSeconds: number) => void;
  onError?: (code: number, message: string) => void;
  onTimeTick?: (currentSeconds: number) => void;
}

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (window.__heinfinityYtApiPromise) return window.__heinfinityYtApiPromise;

  window.__heinfinityYtApiPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    const timeoutId = window.setTimeout(() => {
      reject(new Error('YouTube player took too long to load.'));
    }, 12000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      if (typeof prevCallback === 'function') prevCallback();
      resolve();
    };

    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeoutId);
        reject(new Error('Could not load YouTube player script.'));
      };
      document.head.appendChild(tag);
    }
  });

  return window.__heinfinityYtApiPromise;
}

export const YouTubeExamPlayer = React.forwardRef<YouTubeExamPlayerHandle, YouTubeExamPlayerProps>(
  function YouTubeExamPlayer(
    {
      videoId,
      title = 'Listening video',
      startSeconds = 0,
      endSeconds,
      mode,
      attemptId = '',
      audioId = '',
      maxPlays = 2,
      playsUsed = 0,
      onPlayStarted,
      onAskTeacher,
      teacherNotified = false,
      onReady,
      onError,
      onTimeTick,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YouTubePlayerInstance | null>(null);
    const pollTimerRef = useRef<number | null>(null);
    const hasCountedCurrentPlayRef = useRef(false);
    const awaitingPlayStartRef = useRef(false);
    const activePlayNumberRef = useRef<number | null>(null);
    const resumeTargetRef = useRef<number | null>(null);
    const isResumingRef = useRef(false);
    const reloadCounterRef = useRef(0);

    const [ready, setReady] = useState(false);
    const [loading, setLoading] = useState(true);
    const [playerState, setPlayerState] = useState<'idle' | 'loading_play' | 'playing' | 'paused' | 'ended'>('idle');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [offline, setOffline] = useState(() =>
      typeof navigator !== 'undefined' ? !navigator.onLine : false
    );
    const [reloadKey, setReloadKey] = useState(0);
    const [currentTime, setCurrentTime] = useState(startSeconds);
    const [resumeFromSec, setResumeFromSec] = useState<number | null>(null);

    const safeStart = Math.max(0, Math.floor(Number(startSeconds) || 0));
    const safeEnd =
      endSeconds !== undefined && Number.isFinite(Number(endSeconds)) && Number(endSeconds) > safeStart
        ? Math.floor(Number(endSeconds))
        : undefined;

    // Load interrupted play position for student mode (resume SAME play if internet stopped)
    useEffect(() => {
      if (mode !== 'student' || !attemptId || !audioId) return;
      const saved = loadActivePlayState(attemptId, audioId);
      if (
        saved &&
        !saved.completed &&
        saved.playNumber === playsUsed &&
        saved.lastPositionSeconds > safeStart + 2 &&
        (!safeEnd || saved.lastPositionSeconds < safeEnd - 2)
      ) {
        setResumeFromSec(Math.floor(saved.lastPositionSeconds));
        activePlayNumberRef.current = saved.playNumber;
      } else {
        setResumeFromSec(null);
      }
    }, [mode, attemptId, audioId, playsUsed, safeStart, safeEnd]);

    useEffect(() => {
      const handleOnline = () => setOffline(false);
      const handleOffline = () => setOffline(true);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }, []);

    useImperativeHandle(ref, () => ({
      getCurrentTime: () => {
        try {
          return Math.max(0, playerRef.current?.getCurrentTime?.() ?? currentTime);
        } catch {
          return currentTime;
        }
      },
      getDuration: () => {
        try {
          return Math.max(0, playerRef.current?.getDuration?.() ?? 0);
        } catch {
          return 0;
        }
      },
      seekTo: (seconds: number, autoplay = false) => {
        const clamped = Math.max(0, Math.floor(seconds));
        try {
          playerRef.current?.seekTo?.(clamped, true);
          setCurrentTime(clamped);
          if (autoplay) {
            playerRef.current?.playVideo?.();
          }
        } catch {
          // Ignore if player not ready
        }
      },
      pause: () => {
        try {
          playerRef.current?.pauseVideo?.();
        } catch {
          // Ignore
        }
      },
    }));

    // Mount official YouTube IFrame API player
    useEffect(() => {
      let cancelled = false;
      setLoading(true);
      setReady(false);
      setErrorMessage(null);
      setPlayerState('idle');

      // Ensure fresh inner element for YT.Player replacement
      const host = mountRef.current;
      if (!host) return;
      host.innerHTML = '';
      const targetDiv = document.createElement('div');
      targetDiv.style.width = '100%';
      targetDiv.style.height = '100%';
      host.appendChild(targetDiv);

      loadYouTubeIframeApi()
        .then(() => {
          if (cancelled || !window.YT?.Player || !targetDiv.isConnected) return;

          const playerVars: Record<string, number | string | undefined> = {
            autoplay: 0,
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
            start: safeStart > 0 ? safeStart : undefined,
            end: safeEnd,
          };

          if (mode === 'student') {
            playerVars.controls = 0;
            playerVars.disablekb = 1;
            playerVars.fs = 0;
            playerVars.iv_load_policy = 3;
          } else {
            playerVars.controls = 1;
            playerVars.disablekb = 0;
          }

          const instance = new window.YT.Player(targetDiv, {
            width: '100%',
            height: '100%',
            videoId,
            playerVars,
            events: {
              onReady: (ev) => {
                if (cancelled) return;
                setReady(true);
                setLoading(false);
                const dur = Math.max(0, Math.floor(ev.target.getDuration?.() || 0));
                if (safeStart > 0) {
                  try {
                    ev.target.seekTo(safeStart, true);
                  } catch {
                    // Ignore
                  }
                }
                onReady?.(dur);
              },
              onStateChange: (ev) => {
                if (cancelled) return;
                const st = ev.data;
                // 1 = PLAYING, 2 = PAUSED, 3 = BUFFERING, 0 = ENDED
                if (st === 1) {
                  setPlayerState('playing');
                  setErrorMessage(null);
                  if (mode === 'student') {
                    if (isResumingRef.current) {
                      isResumingRef.current = false;
                      awaitingPlayStartRef.current = false;
                      if (resumeTargetRef.current !== null) {
                        const target = resumeTargetRef.current;
                        resumeTargetRef.current = null;
                        if (Math.abs((ev.target.getCurrentTime?.() || 0) - target) > 3) {
                          try {
                            ev.target.seekTo(target, true);
                          } catch {
                            // Ignore
                          }
                        }
                      }
                    } else if (awaitingPlayStartRef.current && !hasCountedCurrentPlayRef.current) {
                      // Count play ONLY when sound truly starts (PLAYING), never while loading/buffering
                      awaitingPlayStartRef.current = false;
                      hasCountedCurrentPlayRef.current = true;
                      const nextPlayNum = Math.min(maxPlays, playsUsed + 1);
                      activePlayNumberRef.current = nextPlayNum;
                      if (attemptId && audioId) {
                        saveActivePlayState(attemptId, audioId, {
                          playNumber: nextPlayNum,
                          lastPositionSeconds: safeStart,
                          completed: false,
                          updatedAtMs: Date.now(),
                        });
                      }
                      onPlayStarted?.(nextPlayNum);
                    }
                  }
                } else if (st === 3) {
                  if (awaitingPlayStartRef.current) {
                    setPlayerState('loading_play');
                  }
                } else if (st === 2) {
                  setPlayerState('paused');
                } else if (st === 0) {
                  setPlayerState('ended');
                  awaitingPlayStartRef.current = false;
                  hasCountedCurrentPlayRef.current = false;
                  setResumeFromSec(null);
                  if (mode === 'student' && attemptId && audioId && activePlayNumberRef.current) {
                    clearActivePlayState(attemptId, audioId);
                  }
                }
              },
              onError: (ev) => {
                if (cancelled) return;
                const code = Number(ev.data || 0);
                const msg = getYouTubePlayerErrorMessage(code);
                setLoading(false);
                setReady(false);
                setPlayerState('idle');
                awaitingPlayStartRef.current = false;
                setErrorMessage(msg);
                onError?.(code, msg);
              },
            },
          });

          playerRef.current = instance;
        })
        .catch((err) => {
          if (cancelled) return;
          const msg =
            err instanceof Error
              ? err.message
              : 'Could not load YouTube player. Please check your internet connection.';
          setLoading(false);
          setReady(false);
          setErrorMessage(msg);
          onError?.(0, msg);
        });

      return () => {
        cancelled = true;
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        try {
          playerRef.current?.destroy?.();
        } catch {
          // Ignore
        }
        playerRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [videoId, mode, reloadKey]);

    // Enforce start/end bounds and track progress for resuming interrupted student play
    useEffect(() => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
      pollTimerRef.current = window.setInterval(() => {
        const p = playerRef.current;
        if (!p || !ready) return;
        let t = 0;
        try {
          t = Number(p.getCurrentTime?.() || 0);
        } catch {
          return;
        }
        setCurrentTime(t);
        if (mode === 'teacher') {
          onTimeTick?.(t);
          return;
        }
        if (playerState === 'playing') {
          // Save active position so student can resume the SAME play if connection drops
          if (attemptId && audioId && activePlayNumberRef.current) {
            saveActivePlayState(attemptId, audioId, {
              playNumber: activePlayNumberRef.current,
              lastPositionSeconds: t,
              completed: false,
              updatedAtMs: Date.now(),
            });
          }
          // Enforce hard start bound
          if (t < safeStart - 0.5) {
            try {
              p.seekTo(safeStart, true);
            } catch {
              // Ignore
            }
          }
          // Enforce hard end bound
          if (safeEnd !== undefined && t >= safeEnd - 0.15) {
            try {
              p.pauseVideo();
              p.seekTo(safeStart, true);
            } catch {
              // Ignore
            }
            setPlayerState('ended');
            hasCountedCurrentPlayRef.current = false;
            awaitingPlayStartRef.current = false;
            setResumeFromSec(null);
            if (attemptId && audioId) {
              clearActivePlayState(attemptId, audioId);
            }
          }
        }
      }, 300);

      return () => {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      };
    }, [ready, playerState, mode, safeStart, safeEnd, attemptId, audioId, onTimeTick]);

    const playsLeft = Math.max(0, maxPlays - playsUsed);

    const handleStudentPlay = () => {
      const p = playerRef.current;
      if (!p || !ready) return;

      // Resume current interrupted play (does NOT consume another play)
      if (resumeFromSec !== null && activePlayNumberRef.current === playsUsed) {
        isResumingRef.current = true;
        resumeTargetRef.current = resumeFromSec;
        setPlayerState('loading_play');
        try {
          p.seekTo(resumeFromSec, true);
          p.playVideo();
        } catch {
          setErrorMessage('Could not resume video. Please try again.');
        }
        return;
      }

      // If currently paused mid-play (without finishing), resume same play
      if (playerState === 'paused' && hasCountedCurrentPlayRef.current) {
        isResumingRef.current = true;
        setPlayerState('loading_play');
        try {
          p.playVideo();
        } catch {
          // Ignore
        }
        return;
      }

      if (playsLeft <= 0) return;

      hasCountedCurrentPlayRef.current = false;
      awaitingPlayStartRef.current = true;
      isResumingRef.current = false;
      setPlayerState('loading_play');
      try {
        p.seekTo(safeStart, true);
        p.playVideo();
      } catch {
        awaitingPlayStartRef.current = false;
        setPlayerState('idle');
        setErrorMessage('Could not start video playback. Please tap Try again.');
      }
    };

    const handleRetry = () => {
      reloadCounterRef.current += 1;
      setReloadKey(reloadCounterRef.current);
    };

    return (
      <div
        className="space-y-2.5"
        data-yt-player="true"
        data-yt-video-id={videoId}
      >
        {/* Official uncovered YouTube player container (>= 240x200 px, logo & iframe fully unobstructed) */}
        <div className="w-full max-w-[560px] bg-black rounded-lg overflow-hidden border border-stone-300 dark:border-slate-700">
          {errorMessage ? (
            <div className="min-h-[200px] p-4 flex flex-col items-center justify-center text-center bg-stone-50 dark:bg-slate-900 text-stone-800 dark:text-slate-100 gap-2.5">
              <AlertCircle className="w-6 h-6 text-rose-700 dark:text-rose-400" />
              <div className="text-sm font-medium max-w-sm">{errorMessage}</div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-medium hover:bg-stone-50 dark:hover:bg-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Try again
                </button>
                {mode === 'student' && onAskTeacher && (
                  <button
                    type="button"
                    onClick={onAskTeacher}
                    disabled={teacherNotified}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-900 text-white text-xs font-medium hover:bg-rose-800 disabled:opacity-60"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    {teacherNotified ? 'Teacher notified' : 'Ask my teacher'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              ref={mountRef}
              aria-label={title}
              className="w-full aspect-video min-w-[240px] min-h-[200px]"
            />
          )}
        </div>

        {/* External controls (never overlay or cover the YouTube player) */}
        {mode === 'student' && !errorMessage && (
          <div className="flex flex-wrap items-center justify-between gap-2 max-w-[560px]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleStudentPlay}
                disabled={
                  !ready ||
                  playerState === 'playing' ||
                  playerState === 'loading_play' ||
                  (playsLeft <= 0 && resumeFromSec === null && !hasCountedCurrentPlayRef.current)
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-rose-900 text-white text-sm font-semibold hover:bg-rose-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {loading || playerState === 'loading_play' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                {loading
                  ? 'Loading video...'
                  : playerState === 'loading_play'
                    ? 'Starting...'
                    : playerState === 'playing'
                      ? 'Playing...'
                      : resumeFromSec !== null && activePlayNumberRef.current === playsUsed
                        ? `Continue play (${formatMmSs(resumeFromSec)})`
                        : playerState === 'paused' && hasCountedCurrentPlayRef.current
                          ? 'Continue playing'
                          : playsLeft <= 0
                            ? 'No plays left'
                            : 'Play listening'}
              </button>

              <span className="text-xs font-semibold text-stone-700 dark:text-slate-200 tabular-nums">
                Plays left: {playsLeft}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400 tabular-nums">
              <span>
                {formatMmSs(Math.max(safeStart, currentTime))} /{' '}
                {safeEnd !== undefined ? formatMmSs(safeEnd) : '--:--'}
              </span>
              {offline && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                  <WifiOff className="w-3.5 h-3.5" />
                  Offline
                </span>
              )}
              {onAskTeacher && (
                <button
                  type="button"
                  onClick={onAskTeacher}
                  disabled={teacherNotified}
                  className="text-xs text-rose-800 dark:text-rose-300 hover:underline disabled:opacity-60"
                >
                  {teacherNotified ? 'Asked teacher' : 'Video problem?'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);
