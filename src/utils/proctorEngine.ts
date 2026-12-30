import type {
  ExamCameraMode,
  ExamEssayWritingSnapshot,
  ExamOptionItem,
  ExamProctorEvent,
  ExamType,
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
  MAX_PHOTO_BYTES: 15 * 1024, // 15 KB binary JPEG max
  MAX_PHOTO_DATAURL_CHARS: 20500, // <= 15 KB JPEG in base64 (rule ceiling: 24000)
  MAX_PHOTO_WIDTH_PX: 240, // max 240 px wide
  LOCK_AUTO_UNLOCK_MS: 10 * 60 * 1000, // 10 minutes
  CAMERA_OFF_WAIT_MS: 2 * 60 * 1000, // 2 minutes before student can continue as "Camera off - check"
  LOCK_POLL_INTERVAL_MS: 30 * 1000, // 30 seconds while visible
  MIN_EXIT_SECONDS_LOGGED: 3, // ignore brief <3s blips
} as const;

const DEVICE_ID_STORAGE_KEY = 'heinfinity_exam_device_id_v1';
const PRIVATE_CAM_EXC_KEY_PREFIX = 'heinfinity_exam_cam_exc_reason_v1_';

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
 * Estimates decoded binary byte size of a base64 data URL.
 */
export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return 0;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * Captures a tiny <= 240px-wide JPEG photo (<= 15 KB binary / <= 20,500 chars base64 data URL)
 * from an active HTMLVideoElement. Returns null if camera frame isn't ready.
 */
export function captureCompactProctorPhoto(video: HTMLVideoElement | null): string | null {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  const widths = [EXAM_LIMITS.MAX_PHOTO_WIDTH_PX, 200, 160];
  const qualities = [0.62, 0.48, 0.35, 0.25, 0.18];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  for (const targetWidth of widths) {
    const clampedWidth = Math.min(targetWidth, video.videoWidth);
    const targetHeight = Math.max(
      90,
      Math.round((video.videoHeight / video.videoWidth) * clampedWidth)
    );
    canvas.width = clampedWidth;
    canvas.height = targetHeight;
    ctx.drawImage(video, 0, 0, clampedWidth, targetHeight);

    for (const quality of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (
        dataUrl.length <= EXAM_LIMITS.MAX_PHOTO_DATAURL_CHARS &&
        estimateDataUrlBytes(dataUrl) <= EXAM_LIMITS.MAX_PHOTO_BYTES
      ) {
        return dataUrl;
      }
    }
  }
  return null;
}

/**
 * Checks whether the current video frame appears completely dark/covered (e.g. lens blocked).
 * Never runs face recognition — purely checks average pixel brightness.
 */
export function isVideoFrameTooDark(video: HTMLVideoElement | null): boolean {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 24;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, 32, 24);
    const { data } = ctx.getImageData(0, 0, 32, 24);
    let totalLum = 0;
    let maxLum = 0;
    const pixelCount = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      totalLum += lum;
      if (lum > maxLum) maxLum = lum;
    }
    const meanLum = totalLum / Math.max(1, pixelCount);
    return meanLum < 12 && maxLum < 32;
  } catch {
    return false;
  }
}

/**
 * Cleanly stops every camera track and detaches the video element so the hardware camera LED turns off immediately.
 */
export function stopMediaStream(
  stream: MediaStream | null | undefined,
  videoEl?: HTMLVideoElement | null
): void {
  if (stream) {
    try {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  }
  if (videoEl) {
    try {
      videoEl.pause();
    } catch {
      // ignore
    }
    try {
      videoEl.srcObject = null;
    } catch {
      // ignore
    }
  }
}

/**
 * Default camera mode for assigning an exam:
 * - Required for Unit Progress Test, Mid-Term, and Final Exam.
 * - Optional for a quick practice / sample exam.
 */
export function getDefaultCameraModeForExam(exam: {
  examType: ExamType;
  title?: string;
  isSample?: boolean;
  durationMinutes?: number;
  itemCount?: number;
}): ExamCameraMode {
  const titleLower = (exam.title || '').toLowerCase();
  const isQuickPractice =
    Boolean(exam.isSample) ||
    titleLower.includes('quick practice') ||
    titleLower.includes('practice exam') ||
    titleLower.includes('practice test') ||
    titleLower.includes('sample');
  if (isQuickPractice) return 'optional';
  if (exam.examType === 'unit_progress' || exam.examType === 'mid_term' || exam.examType === 'final') {
    return 'required';
  }
  return 'optional';
}

/**
 * Checks whether a student profile represents an under-18 student.
 */
export function isStudentUnder18(profile: {
  ageGroup?: string;
  isUnder18?: boolean;
  age?: number;
} | null | undefined): boolean {
  if (!profile) return false;
  if (profile.isUnder18 === true) return true;
  if (typeof profile.age === 'number' && Number.isFinite(profile.age) && profile.age < 18) {
    return true;
  }
  const ag = (profile.ageGroup || '').trim().toLowerCase();
  if (!ag) return false;
  if (ag.includes('adult') || ag.includes('18+') || ag.includes('over 18') || ag.includes('18 and')) {
    return false;
  }
  return (
    ag.includes('under') ||
    ag.includes('<18') ||
    ag.includes('minor') ||
    ag.includes('teen') ||
    ag.includes('child') ||
    ag.includes('kid') ||
    ag.includes('youth') ||
    ag.includes('junior') ||
    /\b(1[0-7]|[6-9])\s*[-–]\s*1[0-7]\b/.test(ag)
  );
}

/**
 * Detects whether the current browser is an in-app browser (Telegram, Facebook, Messenger, etc.).
 */
export function detectInAppBrowserName(userAgent?: string): string | null {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (!ua) return null;
  if (/Telegram/i.test(ua)) return 'Telegram';
  if (/Messenger|FB_IAB\/MESSENGER/i.test(ua)) return 'Messenger';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Viber/i.test(ua)) return 'Viber';
  if (/Line\//i.test(ua)) return 'Line';
  if (/TikTok/i.test(ua)) return 'TikTok';
  if (/WebView|; wv\)/i.test(ua)) return 'In-app browser';
  return null;
}

export function detectInAppBrowser(userAgent?: string): boolean {
  return detectInAppBrowserName(userAgent) !== null;
}

export type CameraDevicePlatform = 'ios_safari' | 'android_chrome' | 'mac' | 'windows' | 'other';

export function detectDevicePlatform(userAgent?: string): CameraDevicePlatform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios_safari';
  if (/Android/i.test(ua)) return 'android_chrome';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  if (/Windows/i.test(ua)) return 'windows';
  return 'other';
}

export type CameraErrorKind =
  | 'in_app'
  | 'permission_denied'
  | 'in_use'
  | 'no_camera'
  | 'unsupported';

/**
 * Classifies a getUserMedia error into a friendly, non-technical category.
 */
export function classifyCameraError(err: unknown, userAgent?: string): CameraErrorKind {
  if (detectInAppBrowser(userAgent)) return 'in_app';
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const combined = `${name} ${message}`.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    combined.includes('permission') ||
    combined.includes('denied') ||
    combined.includes('not allowed')
  ) {
    return 'permission_denied';
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError' ||
    combined.includes('in use') ||
    combined.includes('could not start video source') ||
    combined.includes('device in use')
  ) {
    return 'in_use';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError' ||
    combined.includes('not found') ||
    combined.includes('no camera') ||
    combined.includes('requested device not found')
  ) {
    return 'no_camera';
  }
  return 'unsupported';
}

/**
 * Local staff-only cache for private camera exception reasons (NEVER stored on student-readable examAssignments).
 */
export function savePrivateCameraExceptionReason(
  assignmentId: string,
  studentUid: string,
  reason: string
): void {
  try {
    const key = `${PRIVATE_CAM_EXC_KEY_PREFIX}${assignmentId}_${studentUid}`;
    const trimmed = reason.trim().slice(0, 300);
    if (trimmed) {
      window.localStorage.setItem(key, trimmed);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function loadPrivateCameraExceptionReason(
  assignmentId: string,
  studentUid: string
): string {
  try {
    return window.localStorage.getItem(`${PRIVATE_CAM_EXC_KEY_PREFIX}${assignmentId}_${studentUid}`) || '';
  } catch {
    return '';
  }
}

export function clearPrivateCameraExceptionReason(
  assignmentId: string,
  studentUid: string
): void {
  try {
    window.localStorage.removeItem(`${PRIVATE_CAM_EXC_KEY_PREFIX}${assignmentId}_${studentUid}`);
  } catch {
    // ignore
  }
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

