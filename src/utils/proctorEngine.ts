import type {
  ExamEssayWritingSnapshot,
  ExamOptionItem,
  ExamProctorEvent,
} from '../types/exam';

/**
 * Exam & Proctor clamping constants (strictly below Firestore security rule ceilings
 * so a maximum can NEVER block an exam from saving or submitting).
 */
export const EXAM_LIMITS = {
  MAX_PROCTOR_EVENTS: 190, // rule ceiling: 200
  MAX_ESSAY_LOG_ENTRIES: 230, // rule ceiling: 240
  MAX_SCREEN_EXIT_COUNT: 500, // rule ceiling: 500
  MAX_TOTAL_AWAY_SECONDS: 86400, // rule ceiling: 86400
  MAX_DEVICE_SWITCH_COUNT: 100, // rule ceiling: 100
  MAX_EXPLANATION_CHARS: 1500, // rule ceiling: 1500
  MAX_PHOTO_DATAURL_CHARS: 23500, // rule ceiling: 24000 (~15KB JPEG)
  LOCK_AUTO_UNLOCK_MS: 10 * 60 * 1000, // 10 minutes
  LOCK_POLL_INTERVAL_MS: 30 * 1000, // 30 seconds while visible
  MIN_EXIT_SECONDS_LOGGED: 3, // ignore brief <3s blips
} as const;

const DEVICE_ID_STORAGE_KEY = 'heinfinity_exam_device_id_v1';

export function clampInt(val: number, min: number, max: number): number {
  const n = Number.isFinite(val) ? Math.floor(val) : min;
  return Math.max(min, Math.min(max, n));
}

export function getOrCreateExamDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 6 && existing.length <= 64) {
      return existing;
    }
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    const id = `dev_${rand}`.slice(0, 64);
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    return id;
  } catch {
    return `dev_${Date.now().toString(36)}`.slice(0, 64);
  }
}

export function makeUniqueEntryId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.slice(0, 48);
}

export function makeExamReceiptCode(attemptId: string): string {
  let hash = 0;
  const seed = `${attemptId}:${Date.now()}`;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const code = hash.toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `HE-${code}`;
}

/**
 * Deterministic shuffle seeded by attempt.optionOrderSeed + questionId so options
 * stay in the exact same order after a page reload. NEVER shuffles true_false_ng.
 */
export function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const nextRand = () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getShuffledOptionsForQuestion(
  questionType: string,
  options: ExamOptionItem[] | undefined,
  seed: string,
  questionId: string
): ExamOptionItem[] {
  if (!options || options.length === 0) return [];
  if (questionType === 'true_false_ng') return options; // NEVER shuffle True / False / Not given
  return deterministicShuffle(options, `${seed}:${questionId}`);
}

/**
 * Clamp new proctor events so total events on the doc never exceed 190 (rule ceiling 200).
 * Counters ALWAYS continue to increment even after event array reaches 190.
 */
export function filterNewProctorEventsWithinLimit(
  existingCount: number,
  pendingEvents: ExamProctorEvent[]
): ExamProctorEvent[] {
  const remaining = Math.max(0, EXAM_LIMITS.MAX_PROCTOR_EVENTS - clampInt(existingCount, 0, 200));
  if (remaining <= 0) return [];
  return pendingEvents.slice(0, remaining).map((ev) => ({
    ...ev,
    id: ev.id || makeUniqueEntryId('pe'),
    atMs: Math.floor(ev.atMs || Date.now()),
    ...(ev.detail ? { detail: ev.detail.slice(0, 140) } : {}),
    ...(typeof ev.awaySeconds === 'number'
      ? { awaySeconds: clampInt(ev.awaySeconds, 0, 86400) }
      : {}),
  }));
}

export function filterNewEssayLogWithinLimit(
  existingCount: number,
  pendingEntries: ExamEssayWritingSnapshot[]
): ExamEssayWritingSnapshot[] {
  const remaining = Math.max(0, EXAM_LIMITS.MAX_ESSAY_LOG_ENTRIES - clampInt(existingCount, 0, 240));
  if (remaining <= 0) return [];
  return pendingEntries.slice(0, remaining).map((e) => ({
    id: e.id || makeUniqueEntryId('ew'),
    minuteIndex: clampInt(e.minuteIndex, 0, 600),
    atMs: Math.floor(e.atMs || Date.now()),
    wordCount: clampInt(e.wordCount, 0, 5000),
    pasteAttempts: clampInt(e.pasteAttempts, 0, 200),
  }));
}

/**
 * Computes safe increment deltas for monotonic counters so the resulting totals
 * can NEVER exceed Firestore rule ceilings.
 */
export function computeSafeCounterIncrement(
  currentValue: number,
  requestedDelta: number,
  maxCeiling: number
): number {
  const cur = clampInt(currentValue, 0, maxCeiling);
  const delta = clampInt(requestedDelta, 0, maxCeiling);
  if (cur >= maxCeiling || delta <= 0) return 0;
  return Math.min(delta, maxCeiling - cur);
}

/**
 * Captures a tiny 240px-wide JPEG photo (<= 15 KB / <= 23,500 chars base64 data URL)
 * from an active HTMLVideoElement. Returns null if camera frame isn't ready.
 */
export function captureCompactProctorPhoto(video: HTMLVideoElement | null): string | null {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  const targetWidth = 240;
  const targetHeight = Math.max(120, Math.round((video.videoHeight / video.videoWidth) * targetWidth));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);

  // Try quality 0.65 -> 0.5 -> 0.35 until <= 23,500 chars (~15 KB JPEG)
  for (const quality of [0.65, 0.5, 0.35, 0.25]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= EXAM_LIMITS.MAX_PHOTO_DATAURL_CHARS) {
      return dataUrl;
    }
  }
  return null;
}

/**
 * Checks whether the current browser appears to be an in-app browser (Messenger, Line, Viber, etc.).
 */
export function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|Viber|Telegram|TikTok|WebView|; wv\)/i.test(ua);
}

/**
 * Plays a short gentle chime so the student can test their speakers/headphones before starting.
 */
export function playSoundCheckTone(): boolean {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
    osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.16); // E5
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.48);
    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 600);
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetch authoritative server clock offset (serverNowMs - localDateNowMs) from /api/exam/time.
 */
export async function fetchServerClockOffsetMs(): Promise<number> {
  try {
    const t0 = Date.now();
    const resp = await fetch('/api/exam/time', { cache: 'no-store' });
    if (!resp.ok) return 0;
    const data = (await resp.json()) as { nowMs?: number };
    const t1 = Date.now();
    if (typeof data.nowMs === 'number' && Number.isFinite(data.nowMs)) {
      const rttMid = Math.round((t0 + t1) / 2);
      return data.nowMs - rttMid;
    }
  } catch {
    // Fall back to device clock for display; Firestore request.time remains authoritative
  }
  return 0;
}
