import type { ExamAudioAsset, ExamQuestionType } from '../types/exam';

export const MAX_YOUTUBE_CLIP_SECONDS = 300; // 5 minutes max
export const RECOMMENDED_MIN_CLIP_SECONDS = 60; // 1 minute recommended
export const RECOMMENDED_MAX_CLIP_SECONDS = 180; // 3 minutes recommended
export const MIN_YOUTUBE_CLIP_SECONDS = 5;
export const DEFAULT_YOUTUBE_MAX_PLAYS = 2;
export const DAILY_YOUTUBE_AI_LIMIT = 20;

export const GEMINI_FREE_LIMIT_MESSAGE =
  'The free AI limit is finished for now. Your work is safe. Please try later or write questions yourself.';

export const YOUTUBE_CEFR_LEVELS = ['A1', 'A2', 'B1', 'B1+', 'B2', 'C1'] as const;
export type YouTubeCefrLevel = (typeof YOUTUBE_CEFR_LEVELS)[number];

export const YOUTUBE_QUESTION_TYPES = [
  'multiple_choice',
  'true_false_ng',
  'fill_blank',
  'matching',
] as const;
export type YouTubeQuestionType = (typeof YOUTUBE_QUESTION_TYPES)[number];

export type VideoLevelVerdict = 'good' | 'a_little_hard' | 'too_hard';

export interface YouTubeVideoLevelCheck {
  estimatedLevel: YouTubeCefrLevel;
  verdict: VideoLevelVerdict;
  label: string; // e.g. "Good for B1", "A little hard", "Too hard"
  reason: string;
}

export interface YouTubeMatchingPairDraft {
  leftText: string;
  rightText: string;
}

export interface YouTubeGeneratedQuestionDraft {
  id: string;
  type: YouTubeQuestionType;
  prompt: string;
  // For multiple_choice (3 options for A1/A2, 4 for B1-C1)
  options?: string[];
  correctIndex?: number; // 0-based for multiple_choice
  // For true_false_ng
  correctTfNg?: 'TRUE' | 'FALSE' | 'NOT GIVEN';
  // For fill_blank
  acceptedAnswers?: string[];
  // For matching (3-4 pairs)
  matchingPairs?: YouTubeMatchingPairDraft[];
  // Metadata (answer key only — never in student examContent)
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
  answerTimeSeconds: number;
  evidenceNote: string; // <= 12 words max
  // Teacher review state (device-only)
  checked?: boolean;
  recheckFlag?: 'ok' | 'maybe_wrong' | 'unclear';
  recheckNote?: string;
}

export interface YouTubeReviewDraft {
  version: 1;
  examId: string;
  partNumber: number;
  videoUrl: string;
  videoId: string;
  videoTitle: string;
  channelName?: string;
  startSeconds: number;
  endSeconds: number;
  cefrLevel: YouTubeCefrLevel;
  questionCount: 5 | 10 | 15;
  questionTypes: YouTubeQuestionType[];
  unitTag: string;
  lessonCode: string;
  pointsPerQuestion: number;
  maxPlays: number;
  videoLevelCheck?: YouTubeVideoLevelCheck | null;
  questions: YouTubeGeneratedQuestionDraft[];
  updatedAtMs: number;
}

export interface ParsedYouTubeUrl {
  videoId: string;
  canonicalUrl: string;
  startSeconds?: number;
  endSeconds?: number;
}

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function isValidYouTubeVideoId(id: string | undefined | null): id is string {
  return typeof id === 'string' && YOUTUBE_ID_REGEX.test(id.trim());
}

/**
 * Parse a YouTube time string such as "90", "90s", "1m30s", "2m", "01:30", or "1:02:03".
 */
export function parseTimeTokenToSeconds(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim().toLowerCase();
  if (!s) return undefined;

  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
  }

  // hh:mm:ss or mm:ss
  if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(s)) {
    const parts = s.split(':').map((p) => Number(p));
    if (parts.some((p) => !Number.isFinite(p) || p < 0)) return undefined;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  // 1h2m3s
  const hmsMatch = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const h = Number(hmsMatch[1] || 0);
    const m = Number(hmsMatch[2] || 0);
    const sec = Number(hmsMatch[3] || 0);
    return h * 3600 + m * 60 + sec;
  }

  return undefined;
}

export function formatMmSs(totalSeconds: number | undefined | null): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Safely parse youtube.com, youtu.be, Shorts, embed, or live URLs without allowing non-YouTube hosts.
 */
export function parseYouTubeUrl(rawInput: string | null | undefined): ParsedYouTubeUrl | null {
  const raw = (rawInput || '').trim();
  if (!raw) return null;

  let normalized = raw;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

  let videoId = '';
  if (host === 'youtu.be') {
    videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else if (
      pathParts.length >= 2 &&
      (pathParts[0] === 'shorts' ||
        pathParts[0] === 'embed' ||
        pathParts[0] === 'live' ||
        pathParts[0] === 'v')
    ) {
      videoId = pathParts[1] || '';
    }
  } else {
    return null;
  }

  videoId = videoId.trim();
  if (!isValidYouTubeVideoId(videoId)) return null;

  const startParam = parsed.searchParams.get('start') ?? parsed.searchParams.get('t');
  const endParam = parsed.searchParams.get('end');
  const startSeconds = parseTimeTokenToSeconds(startParam);
  const endSeconds = parseTimeTokenToSeconds(endParam);

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    ...(startSeconds !== undefined ? { startSeconds } : {}),
    ...(endSeconds !== undefined ? { endSeconds } : {}),
  };
}

export function buildYouTubeUrlWithBounds(
  videoId: string,
  startSeconds?: number,
  endSeconds?: number
): string {
  const safeStart = Math.max(0, Math.floor(Number(startSeconds) || 0));
  const safeEnd =
    endSeconds !== undefined && Number.isFinite(Number(endSeconds))
      ? Math.max(safeStart, Math.floor(Number(endSeconds)))
      : undefined;
  const params = new URLSearchParams();
  params.set('v', videoId);
  if (safeStart > 0 || safeEnd !== undefined) {
    params.set('start', String(safeStart));
  }
  if (safeEnd !== undefined && safeEnd > safeStart) {
    params.set('end', String(safeEnd));
  }
  return `https://www.youtube.com/watch?${params.toString()}`;
}

export function isYouTubeAudioAsset(asset: Pick<ExamAudioAsset, 'sourceType' | 'youtubeVideoId' | 'url'>): boolean {
  if (asset.sourceType === 'youtube' || asset.sourceType === 'youtube_unlisted') return true;
  if (isValidYouTubeVideoId(asset.youtubeVideoId)) return true;
  if (asset.url && parseYouTubeUrl(asset.url)) return true;
  return false;
}

export function resolveYouTubeAssetMeta(asset: ExamAudioAsset): {
  videoId: string;
  startSeconds: number;
  endSeconds?: number;
  canonicalUrl: string;
} | null {
  const parsed = asset.url ? parseYouTubeUrl(asset.url) : null;
  const videoId = isValidYouTubeVideoId(asset.youtubeVideoId)
    ? asset.youtubeVideoId.trim()
    : parsed?.videoId;
  if (!videoId) return null;

  const startSeconds = Math.max(
    0,
    Math.floor(Number(asset.startSeconds ?? parsed?.startSeconds ?? 0) || 0)
  );
  const rawEnd = asset.endSeconds ?? parsed?.endSeconds;
  const endSeconds =
    rawEnd !== undefined && Number.isFinite(Number(rawEnd)) && Number(rawEnd) > startSeconds
      ? Math.floor(Number(rawEnd))
      : undefined;

  return {
    videoId,
    startSeconds,
    endSeconds,
    canonicalUrl: buildYouTubeUrlWithBounds(videoId, startSeconds, endSeconds),
  };
}

export function clampEvidenceNote(note: string | undefined | null, maxWords = 12): string {
  const cleaned = String(note || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length <= maxWords) return cleaned;
  return `${words.slice(0, maxWords).join(' ')}…`;
}

export function getYouTubePlayerErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'This YouTube link looks invalid. Please check the video ID.';
    case 5:
      return 'This video could not play in your browser. Try reloading or use another browser.';
    case 100:
      return 'This video was deleted or set to Private on YouTube.';
    case 101:
    case 150:
      return 'The video owner blocked embedding on other websites. Please pick a different video.';
    default:
      return 'This video could not load right now. It may be private, deleted, or blocked on this network.';
  }
}

export function normalizeExamLevelToCefr(levelId: string | undefined | null): YouTubeCefrLevel {
  const upper = String(levelId || '').toUpperCase().replace(/\s+/g, '');
  if (upper.includes('C1')) return 'C1';
  if (upper.includes('B2')) return 'B2';
  if (upper.includes('B1+') || upper.includes('B1PLUS')) return 'B1+';
  if (upper.includes('B1') || upper.includes('L3') || upper.includes('LEVEL3')) return 'B1';
  if (upper.includes('A2') || upper.includes('L2') || upper.includes('LEVEL2')) return 'A2';
  if (upper.includes('A1') || upper.includes('L1') || upper.includes('LEVEL1')) return 'A1';
  return 'B1';
}

export function expectedMcqOptionCount(level: YouTubeCefrLevel): 3 | 4 {
  return level === 'A1' || level === 'A2' ? 3 : 4;
}

export function excuseAudioKey(audioId: string): string {
  return `__excuse_audio_${audioId}`;
}

export function getExcusedAudioIds(
  fillBlankOverrides: Record<string, { accepted: boolean; note?: string }> | undefined
): Set<string> {
  const set = new Set<string>();
  if (!fillBlankOverrides) return set;
  for (const [k, v] of Object.entries(fillBlankOverrides)) {
    if (k.startsWith('__excuse_audio_') && v?.accepted) {
      set.add(k.slice('__excuse_audio_'.length));
    }
  }
  return set;
}

// --- Client-side review persistence (teacher's device only) ---

function reviewStorageKey(examId: string, partNumber: number): string {
  return `heinfinity_yt_review_${examId}_p${partNumber}`;
}

export function loadYouTubeReviewDraft(examId: string, partNumber: number): YouTubeReviewDraft | null {
  try {
    const raw = localStorage.getItem(reviewStorageKey(examId, partNumber));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as YouTubeReviewDraft;
    if (!parsed || parsed.version !== 1 || !isValidYouTubeVideoId(parsed.videoId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveYouTubeReviewDraft(draft: YouTubeReviewDraft): void {
  try {
    localStorage.setItem(reviewStorageKey(draft.examId, draft.partNumber), JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearYouTubeReviewDraft(examId: string, partNumber: number): void {
  try {
    localStorage.removeItem(reviewStorageKey(examId, partNumber));
  } catch {
    // Ignore
  }
}

// --- Client-side daily creation limit fallback (20/day on this device) ---

const DAILY_LIMIT_KEY = 'heinfinity_yt_ai_daily_usage_v1';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getDeviceYouTubeAiUsage(): { date: string; count: number; remaining: number } {
  const date = todayKey();
  try {
    const raw = localStorage.getItem(DAILY_LIMIT_KEY);
    if (!raw) return { date, count: 0, remaining: DAILY_YOUTUBE_AI_LIMIT };
    const parsed = JSON.parse(raw) as { date?: string; count?: number };
    if (parsed.date !== date) return { date, count: 0, remaining: DAILY_YOUTUBE_AI_LIMIT };
    const count = Math.max(0, Math.floor(Number(parsed.count) || 0));
    return { date, count, remaining: Math.max(0, DAILY_YOUTUBE_AI_LIMIT - count) };
  } catch {
    return { date, count: 0, remaining: DAILY_YOUTUBE_AI_LIMIT };
  }
}

export function incrementDeviceYouTubeAiUsage(): number {
  const cur = getDeviceYouTubeAiUsage();
  const next = cur.count + 1;
  try {
    localStorage.setItem(DAILY_LIMIT_KEY, JSON.stringify({ date: cur.date, count: next }));
  } catch {
    // Ignore
  }
  return next;
}

// --- Client-side active play session (allows resuming interrupted play without granting extra plays on reload) ---

export function getActivePlayStorageKey(attemptId: string, audioId: string): string {
  return `heinfinity_yt_play_${attemptId}_${audioId}`;
}

export interface StoredActivePlayState {
  playNumber: number;
  lastPositionSeconds: number;
  completed: boolean;
  updatedAtMs: number;
}

export function loadActivePlayState(attemptId: string, audioId: string): StoredActivePlayState | null {
  try {
    const raw = localStorage.getItem(getActivePlayStorageKey(attemptId, audioId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredActivePlayState;
    if (!parsed || typeof parsed.playNumber !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveActivePlayState(attemptId: string, audioId: string, state: StoredActivePlayState): void {
  try {
    localStorage.setItem(getActivePlayStorageKey(attemptId, audioId), JSON.stringify(state));
  } catch {
    // Ignore
  }
}

export function clearActivePlayState(attemptId: string, audioId: string): void {
  try {
    localStorage.removeItem(getActivePlayStorageKey(attemptId, audioId));
  } catch {
    // Ignore
  }
}

export function buildQuestionIdFromIndex(prefix = 'ytq'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Check if a DOM event's active element is inside our official YouTube player container.
 * Used by exam proctoring so tapping inside the YouTube iframe does NOT count as a screen exit
 * when document.visibilityState is still 'visible'.
 */
export function isActiveElementYouTubePlayer(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false;
  const active = doc.activeElement;
  if (!active) return false;
  if (active.closest && active.closest('[data-yt-player="true"]')) return true;
  if (active.tagName === 'IFRAME') {
    const src = (active as HTMLIFrameElement).src || '';
    if (/youtube(?:-nocookie)?\.com\/embed\//i.test(src)) return true;
  }
  return false;
}
