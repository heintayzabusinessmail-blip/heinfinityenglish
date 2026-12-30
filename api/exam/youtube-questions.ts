import 'dotenv/config';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';

interface ApiRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
}

// Vercel Serverless Function configuration
export const config = {
  maxDuration: 60,
};

const FIREBASE_PROJECT_ID = 'rich-ego-vlcf1';
const FIRESTORE_DATABASE_ID = 'ai-studio-texttask-41f1c016-ac4c-4752-b845-09bcdeb0e8f0';
const BOOTSTRAP_OWNER_EMAIL = 'heintayzabusinessmail@gmail.com';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const MAX_CLIP_SECONDS = 300;
const MIN_CLIP_SECONDS = 5;
const DAILY_SCHOOL_LIMIT = 20;
const INTERNAL_TIMEOUT_MS = 48_000;

const GEMINI_FREE_LIMIT_MESSAGE =
  'The free AI limit is finished for now. Your work is safe. Please try later or write questions yourself.';

const ALLOWED_LEVELS = new Set(['A1', 'A2', 'B1', 'B1+', 'B2', 'C1']);
const ALLOWED_TYPES = new Set(['multiple_choice', 'true_false_ng', 'fill_blank', 'matching']);
const ALLOWED_STAFF_ROLES = new Set(['owner', 'admin', 'teacher', 'super_admin', 'superadmin']);
const BLOCKED_STATUSES = new Set(['inactive', 'suspended', 'disabled', 'pending', 'archived', 'rejected']);

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

// In-memory rate limits (best effort per warm serverless instance — Vercel cold starts reset this)
const activeUserLocks = new Map<string, number>();
let dailyCounter = { date: new Date().toISOString().slice(0, 10), count: 0 };

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

function getHeader(req: ApiRequest, name: string): string {
  const headers = req.headers || {};
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? String(v[0] || '') : String(v || '');
    }
  }
  return '';
}

function base64UrlDecode(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('Could not fetch Google token signing certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 6 * 3600 * 1000) : 3600 * 1000;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

interface VerifiedUser {
  uid: string;
  email: string;
  role: string;
}

async function verifyActiveStaffRequest(req: ApiRequest): Promise<
  { ok: true; user: VerifiedUser } | { ok: false; status: number; error: string }
> {
  const authHeader = getHeader(req, 'authorization');
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Please sign in as a teacher, admin, or owner first.' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Invalid sign-in token. Please sign in again.' };
  }

  let headerJson: { alg?: string; kid?: string };
  let payloadJson: {
    aud?: string;
    iss?: string;
    sub?: string;
    user_id?: string;
    email?: string;
    email_verified?: boolean;
    exp?: number;
    iat?: number;
  };
  try {
    headerJson = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    payloadJson = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, status: 401, error: 'Could not read sign-in token. Please sign in again.' };
  }

  if (headerJson.alg !== 'RS256' || !headerJson.kid) {
    return { ok: false, status: 401, error: 'Unsupported sign-in token format.' };
  }

  let certs: Record<string, string>;
  try {
    certs = await getGoogleSecureTokenCerts();
  } catch {
    return { ok: false, status: 503, error: 'Auth verification is temporarily unavailable. Please try again.' };
  }

  const cert = certs[headerJson.kid];
  if (!cert) {
    return { ok: false, status: 401, error: 'Sign-in token key expired. Please refresh and try again.' };
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sigValid = verifier.verify(cert, base64UrlDecode(parts[2]));
  if (!sigValid) {
    return { ok: false, status: 401, error: 'Invalid sign-in signature.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const uid = String(payloadJson.sub || payloadJson.user_id || '').trim();
  const email = String(payloadJson.email || '').trim().toLowerCase();

  if (
    !uid ||
    payloadJson.aud !== FIREBASE_PROJECT_ID ||
    payloadJson.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    !payloadJson.exp ||
    payloadJson.exp <= nowSec
  ) {
    return { ok: false, status: 401, error: 'Your sign-in session expired. Please sign in again.' };
  }

  if (!payloadJson.email_verified) {
    return { ok: false, status: 403, error: 'Please verify your email address before using this tool.' };
  }

  // Bootstrap owner allowed immediately
  if (email === BOOTSTRAP_OWNER_EMAIL) {
    return { ok: true, user: { uid, email, role: 'owner' } };
  }

  // Verify active staff role directly from Firestore using the caller's own Bearer ID token
  const docUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/users/${encodeURIComponent(uid)}`;
  try {
    const fsResp = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!fsResp.ok) {
      return {
        ok: false,
        status: 403,
        error: 'Only active owners, admins, and teachers can create YouTube listening questions.',
      };
    }
    const docData = (await fsResp.json()) as {
      fields?: Record<string, { stringValue?: string }>;
    };
    const role = String(docData.fields?.role?.stringValue || '').trim().toLowerCase();
    const status = String(docData.fields?.status?.stringValue || 'active').trim().toLowerCase();

    if (!ALLOWED_STAFF_ROLES.has(role) || BLOCKED_STATUSES.has(status)) {
      return {
        ok: false,
        status: 403,
        error: 'Only active owners, admins, and teachers can create YouTube listening questions.',
      };
    }
    return { ok: true, user: { uid, email, role } };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Could not verify your staff role right now. Please try again.',
    };
  }
}

function parseSafeYouTubeId(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_RE.test(trimmed)) return trimmed;
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  let videoId = '';
  if (host === 'youtu.be') {
    videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
      videoId = parts[1] || '';
    }
  } else {
    return null;
  }
  return YOUTUBE_ID_RE.test(videoId) ? videoId : null;
}

async function checkYouTubeOEmbed(videoId: string): Promise<{
  ok: boolean;
  title?: string;
  authorName?: string;
  reason?: string;
  statusCode?: number;
}> {
  const target = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(target)}&format=json`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(oembedUrl, { signal: ctrl.signal });
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        statusCode: resp.status,
        reason: 'This video is private or the owner blocked embedding on other websites.',
      };
    }
    if (resp.status === 404) {
      return {
        ok: false,
        statusCode: 404,
        reason: 'This video was deleted, does not exist, or is set to private.',
      };
    }
    if (!resp.ok) {
      return {
        ok: false,
        statusCode: resp.status,
        reason: 'YouTube could not confirm this video is public and embeddable.',
      };
    }
    const data = (await resp.json()) as { title?: string; author_name?: string };
    return {
      ok: true,
      title: String(data.title || '').trim(),
      authorName: String(data.author_name || '').trim(),
    };
  } catch {
    return {
      ok: false,
      reason: 'Could not reach YouTube to check this video. Please check the link and try again.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clampWords(str: string, maxWords: number): string {
  const words = String(str || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ')}…`;
}

function isQuotaError(msg: string): boolean {
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('rate limit')
  );
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    (err instanceof Error && err.name === 'AbortError') ||
    msg.toLowerCase().includes('timeout') ||
    msg.toLowerCase().includes('aborted') ||
    msg.includes('504')
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Request timed out')), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

function expectedMcqOptions(level: string): 3 | 4 {
  return level === 'A1' || level === 'A2' ? 3 : 4;
}

const CEFR_RUBRIC: Record<string, string> = {
  A1: 'A1: Ask about names, numbers, places, and times. Use very short, simple questions. Exactly 3 options (A, B, C) for multiple choice.',
  A2: 'A2: Ask about simple facts, reasons, and daily life. Use short, clear questions. Exactly 3 options (A, B, C) for multiple choice.',
  B1: 'B1: Ask about main ideas, details, reasons, and simple opinions. Exactly 4 options (A, B, C, D) for multiple choice.',
  'B1+': 'B1+: Ask about main ideas, details, opinions, and simple inference. Exactly 4 options (A, B, C, D) for multiple choice.',
  B2: 'B2: Ask about speaker attitude, purpose, inference, and paraphrase. Exactly 4 options (A, B, C, D) for multiple choice.',
  C1: 'C1: Ask about implied meaning, tone, and how ideas connect. Exactly 4 options (A, B, C, D) for multiple choice.',
};

async function runYouTubeInteraction<T>(params: {
  videoId: string;
  startSeconds: number;
  endSeconds: number;
  prompt: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
  deadlineMs: number;
}): Promise<T> {
  const ai = getGeminiClient();
  const canonicalUrl = `https://www.youtube.com/watch?v=${params.videoId}`;
  const videoPartWithProcessing = {
    type: 'video' as const,
    uri: canonicalUrl,
    mime_type: 'video/mp4',
    processing: {
      type: 'static',
      start_offset: `${params.startSeconds}s`,
      end_offset: `${params.endSeconds}s`,
    },
  };

  const models: Array<{ model: string; thinkingLevel: 'low' | 'minimal' }> = [
    { model: 'gemini-helium', thinkingLevel: 'low' },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
  ];

  let lastError: unknown = null;
  for (const m of models) {
    const remaining = params.deadlineMs - Date.now();
    if (remaining < 4000) {
      throw new Error('Request timed out');
    }
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: m.model,
          input: [
            videoPartWithProcessing as unknown as Record<string, unknown>,
            {
              type: 'text',
              text: params.prompt,
            },
          ] as never,
          system_instruction: params.systemInstruction,
          generation_config: { thinking_level: m.thinkingLevel },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
          store: false,
        }),
        remaining
      );
      const rawText = (interaction.output_text ?? '').trim();
      if (!rawText) {
        throw new Error(`Model ${m.model} returned an empty response.`);
      }
      return JSON.parse(rawText) as T;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('GEMINI_API_KEY') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('API_KEY_INVALID') ||
        isQuotaError(msg) ||
        isTimeoutError(err)
      ) {
        throw err;
      }
      // Retry once with standard video part (without `processing` field) if SDK/endpoint rejects that property
      const rem2 = params.deadlineMs - Date.now();
      if (rem2 > 5000 && msg.toLowerCase().includes('processing')) {
        try {
          const interaction = await withTimeout(
            ai.interactions.create({
              model: m.model,
              input: [
                {
                  type: 'video',
                  uri: canonicalUrl,
                  mime_type: 'video/mp4',
                },
                {
                  type: 'text',
                  text: `ONLY listen to the segment from ${params.startSeconds} seconds to ${params.endSeconds} seconds. Ignore everything outside that time range.\n\n${params.prompt}`,
                },
              ] as never,
              system_instruction: params.systemInstruction,
              generation_config: { thinking_level: m.thinkingLevel },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: params.schema,
              },
              store: false,
            }),
            rem2
          );
          const rawText = (interaction.output_text ?? '').trim();
          if (rawText) return JSON.parse(rawText) as T;
        } catch (err2) {
          lastError = err2;
        }
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini request failed.');
}

interface RawGeneratedQuestion {
  type?: string;
  prompt?: string;
  options?: string[];
  correctIndex?: number;
  correctTfNg?: string;
  acceptedAnswers?: string[];
  matchingPairs?: Array<{ leftText?: string; rightText?: string }>;
  explanation?: string;
  difficulty?: string;
  answerTimeSeconds?: number;
  evidenceNote?: string;
}

interface RawGenerateResponse {
  usableSpeech?: boolean;
  unusableReason?: string;
  videoLevelCheck?: {
    estimatedLevel?: string;
    verdict?: string;
    reason?: string;
  };
  questions?: RawGeneratedQuestion[];
}

function rebalanceMcqOptions(
  q: { options: string[]; correctIndex: number },
  targetIndex: number
): { options: string[]; correctIndex: number } {
  const len = q.options.length;
  if (len < 2) return q;
  const safeCurrent = Math.max(0, Math.min(len - 1, q.correctIndex));
  const safeTarget = Math.max(0, Math.min(len - 1, targetIndex));
  if (safeCurrent === safeTarget) return q;
  const copy = [...q.options];
  const tmp = copy[safeTarget];
  copy[safeTarget] = copy[safeCurrent];
  copy[safeCurrent] = tmp;
  return { options: copy, correctIndex: safeTarget };
}

function verdictLabel(verdict: string, targetLevel: string): string {
  if (verdict === 'too_hard') return 'Too hard';
  if (verdict === 'a_little_hard') return 'A little hard';
  return `Good for ${targetLevel}`;
}

function validateAndSanitizeQuestions(
  raw: RawGeneratedQuestion[],
  params: {
    startSeconds: number;
    endSeconds: number;
    level: string;
    allowedTypes: string[];
    expectedCount: number;
  }
) {
  const reqOpts = expectedMcqOptions(params.level);
  const valid: Array<Record<string, unknown>> = [];
  let mcqIdx = 0;

  for (const item of raw) {
    if (valid.length >= params.expectedCount) break;
    const type = String(item.type || '').trim();
    if (!ALLOWED_TYPES.has(type) || !params.allowedTypes.includes(type)) continue;
    const prompt = String(item.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (prompt.length < 5) continue;

    const rawTime = Math.floor(Number(item.answerTimeSeconds));
    const answerTimeSeconds = Number.isFinite(rawTime)
      ? Math.max(params.startSeconds, Math.min(params.endSeconds, rawTime))
      : params.startSeconds;

    const explanation = String(item.explanation || '').replace(/\s+/g, ' ').trim().slice(0, 320);
    const evidenceNote = clampWords(item.evidenceNote || '', 12);
    const diffRaw = String(item.difficulty || 'medium').toLowerCase();
    const difficulty = diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'medium';

    const baseId = `ytq_${Date.now().toString(36)}_${valid.length + 1}_${Math.random().toString(36).slice(2, 6)}`;

    if (type === 'multiple_choice') {
      const opts = Array.isArray(item.options)
        ? item.options.map((o) => String(o || '').replace(/\s+/g, ' ').trim().slice(0, 220)).filter(Boolean)
        : [];
      const uniqueOpts = Array.from(new Set(opts));
      if (uniqueOpts.length < reqOpts) continue;
      const trimmedOpts = opts.slice(0, reqOpts);
      const rawCorrect = Number(item.correctIndex);
      if (!Number.isInteger(rawCorrect) || rawCorrect < 0 || rawCorrect >= trimmedOpts.length) continue;

      const balanced = rebalanceMcqOptions(
        { options: trimmedOpts, correctIndex: rawCorrect },
        mcqIdx % reqOpts
      );
      mcqIdx += 1;

      valid.push({
        id: baseId,
        type,
        prompt,
        options: balanced.options,
        correctIndex: balanced.correctIndex,
        explanation,
        difficulty,
        answerTimeSeconds,
        evidenceNote,
        checked: false,
      });
    } else if (type === 'true_false_ng') {
      const ans = String(item.correctTfNg || '').trim().toUpperCase().replace(/_/g, ' ');
      const normalized =
        ans === 'TRUE' ? 'TRUE' : ans === 'FALSE' ? 'FALSE' : ans === 'NOT GIVEN' ? 'NOT GIVEN' : '';
      if (!normalized) continue;
      valid.push({
        id: baseId,
        type,
        prompt,
        correctTfNg: normalized,
        explanation,
        difficulty,
        answerTimeSeconds,
        evidenceNote,
        checked: false,
      });
    } else if (type === 'fill_blank') {
      const accepted = Array.isArray(item.acceptedAnswers)
        ? item.acceptedAnswers.map((a) => String(a || '').trim().slice(0, 80)).filter(Boolean)
        : [];
      if (accepted.length === 0) continue;
      valid.push({
        id: baseId,
        type,
        prompt,
        acceptedAnswers: accepted.slice(0, 5),
        explanation,
        difficulty,
        answerTimeSeconds,
        evidenceNote,
        checked: false,
      });
    } else if (type === 'matching') {
      const pairs = Array.isArray(item.matchingPairs)
        ? item.matchingPairs
            .map((p) => ({
              leftText: String(p?.leftText || '').trim().slice(0, 140),
              rightText: String(p?.rightText || '').trim().slice(0, 180),
            }))
            .filter((p) => p.leftText && p.rightText)
        : [];
      if (pairs.length < 2) continue;
      valid.push({
        id: baseId,
        type,
        prompt,
        matchingPairs: pairs.slice(0, 5),
        explanation,
        difficulty,
        answerTimeSeconds,
        evidenceNote,
        checked: false,
      });
    }
  }

  // Sort strictly in chronological video order
  valid.sort((a, b) => Number(a.answerTimeSeconds || 0) - Number(b.answerTimeSeconds || 0));
  return valid;
}

export async function handleYouTubeQuestionsRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  // 1) Authenticate & verify active Owner / Admin / Teacher role on the server
  const authResult = await verifyActiveStaffRequest(req);
  if (!authResult.ok) {
    res.status(authResult.status).json({ error: authResult.error });
    return;
  }
  const { uid } = authResult.user;

  let body: Record<string, unknown>;
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}) as Record<
      string,
      unknown
    >;
  } catch {
    res.status(400).json({ error: 'Invalid request body.' });
    return;
  }

  const action = String(body.action || 'generate').trim();
  const rawUrl = String(body.videoUrl || body.videoId || '').trim();
  const videoId = parseSafeYouTubeId(rawUrl);
  if (!videoId) {
    res.status(400).json({
      error: 'Please paste a valid YouTube link (youtube.com, youtu.be, or YouTube Shorts).',
    });
    return;
  }

  // Action: quick video public & embeddable check
  if (action === 'check_video') {
    const check = await checkYouTubeOEmbed(videoId);
    if (!check.ok) {
      res.status(400).json({
        ok: false,
        videoId,
        error: check.reason || 'This video cannot be embedded.',
      });
      return;
    }
    res.status(200).json({
      ok: true,
      videoId,
      title: check.title || 'YouTube video',
      authorName: check.authorName || '',
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    });
    return;
  }

  // Validate start/end clip window
  const startSeconds = Math.max(0, Math.floor(Number(body.startSeconds) || 0));
  const endSeconds = Math.floor(Number(body.endSeconds) || 0);
  const clipDuration = endSeconds - startSeconds;
  if (!Number.isFinite(endSeconds) || clipDuration < MIN_CLIP_SECONDS) {
    res.status(400).json({
      error: `Please choose a video segment at least ${MIN_CLIP_SECONDS} seconds long.`,
    });
    return;
  }
  if (clipDuration > MAX_CLIP_SECONDS) {
    res.status(400).json({
      error: 'The chosen segment is too long. Please choose 5 minutes or less (1–3 minutes recommended).',
    });
    return;
  }

  // Rate limit: 1 concurrent job per teacher
  const now = Date.now();
  const existingLock = activeUserLocks.get(uid);
  if (existingLock && now - existingLock < 60_000) {
    res.status(429).json({
      error: 'You already have a YouTube question job running. Please wait for it to finish or cancel it.',
    });
    return;
  }

  // Rate limit: 20 creations/day (best-effort in-memory on warm server instance)
  const today = new Date().toISOString().slice(0, 10);
  if (dailyCounter.date !== today) {
    dailyCounter = { date: today, count: 0 };
  }
  if (action === 'generate' && dailyCounter.count >= DAILY_SCHOOL_LIMIT) {
    res.status(429).json({
      error: GEMINI_FREE_LIMIT_MESSAGE,
      limitReached: true,
    });
    return;
  }

  activeUserLocks.set(uid, now);
  const deadlineMs = Date.now() + INTERNAL_TIMEOUT_MS;

  try {
    // Verify public + embeddable before spending Gemini tokens
    const embedCheck = await checkYouTubeOEmbed(videoId);
    if (!embedCheck.ok) {
      res.status(400).json({
        error: embedCheck.reason || 'This YouTube video cannot be embedded in exams.',
      });
      return;
    }

    if (action === 'recheck') {
      const questions = Array.isArray(body.questions) ? body.questions.slice(0, 20) : [];
      if (questions.length === 0) {
        res.status(400).json({ error: 'No questions provided to check.' });
        return;
      }
      const recheckSchema = {
        type: 'object',
        properties: {
          results: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                status: { type: 'string', enum: ['ok', 'maybe_wrong', 'unclear'] },
                note: { type: 'string' },
              },
              required: ['id', 'status', 'note'],
            },
          },
        },
        required: ['results'],
      };

      const recheckInput = questions.map((q) => {
        const rec = q as Record<string, unknown>;
        return {
          id: String(rec.id || ''),
          type: String(rec.type || ''),
          prompt: String(rec.prompt || ''),
          options: Array.isArray(rec.options) ? rec.options : undefined,
          correctIndex: typeof rec.correctIndex === 'number' ? rec.correctIndex : undefined,
          correctTfNg: rec.correctTfNg,
          acceptedAnswers: Array.isArray(rec.acceptedAnswers) ? rec.acceptedAnswers : undefined,
          matchingPairs: Array.isArray(rec.matchingPairs) ? rec.matchingPairs : undefined,
          answerTimeSeconds: Number(rec.answerTimeSeconds || startSeconds),
        };
      });

      const recheckResult = await runYouTubeInteraction<{
        results?: Array<{ id?: string; status?: string; note?: string }>;
      }>({
        videoId,
        startSeconds,
        endSeconds,
        deadlineMs,
        systemInstruction:
          'You are a strict English exam QA reviewer. Listen ONLY to what speakers actually SAY between start_offset and end_offset in this video. Do not guess from the title, visuals, on-screen text, or outside knowledge. Mark each question as "ok" if the given answer is clearly supported by speech, "maybe_wrong" if the given answer conflicts with speech or another option is better, or "unclear" if speech does not clearly confirm it. Write a short plain-English note (max 20 words).',
        prompt: `Check these teacher exam questions against the spoken audio from ${startSeconds}s to ${endSeconds}s:\n${JSON.stringify(recheckInput)}`,
        schema: recheckSchema,
      });

      const safeResults = Array.isArray(recheckResult?.results)
        ? recheckResult.results.map((r) => ({
            id: String(r?.id || ''),
            status:
              r?.status === 'maybe_wrong' || r?.status === 'unclear' ? r.status : 'ok',
            note: String(r?.note || '').replace(/\s+/g, ' ').trim().slice(0, 180),
          }))
        : [];

      res.status(200).json({ ok: true, results: safeResults });
      return;
    }

    // --- GENERATE ACTION ---
    const rawLevel = String(body.cefrLevel || 'B1').trim().toUpperCase();
    const level = ALLOWED_LEVELS.has(rawLevel) ? rawLevel : 'B1';
    const rawCount = Number(body.questionCount || 5);
    const questionCount = rawCount === 1 ? 1 : rawCount === 15 ? 15 : rawCount === 10 ? 10 : 5;
    const rawTypes = Array.isArray(body.questionTypes)
      ? body.questionTypes.map((t) => String(t).trim()).filter((t) => ALLOWED_TYPES.has(t))
      : [];
    const allowedTypes = rawTypes.length > 0 ? Array.from(new Set(rawTypes)) : ['multiple_choice'];
    const excludePrompts = Array.isArray(body.excludePrompts)
      ? body.excludePrompts.map((p) => String(p || '').slice(0, 180)).slice(0, 20)
      : [];
    const reqOpts = expectedMcqOptions(level);

    const generateSchema = {
      type: 'object',
      properties: {
        usableSpeech: { type: 'boolean' },
        unusableReason: { type: 'string' },
        videoLevelCheck: {
          type: 'object',
          properties: {
            estimatedLevel: { type: 'string', enum: ['A1', 'A2', 'B1', 'B1+', 'B2', 'C1'] },
            verdict: { type: 'string', enum: ['good', 'a_little_hard', 'too_hard'] },
            reason: { type: 'string' },
          },
          required: ['estimatedLevel', 'verdict', 'reason'],
        },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['multiple_choice', 'true_false_ng', 'fill_blank', 'matching'] },
              prompt: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              correctIndex: { type: 'integer' },
              correctTfNg: { type: 'string', enum: ['TRUE', 'FALSE', 'NOT GIVEN'] },
              acceptedAnswers: { type: 'array', items: { type: 'string' } },
              matchingPairs: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    leftText: { type: 'string' },
                    rightText: { type: 'string' },
                  },
                  required: ['leftText', 'rightText'],
                },
              },
              explanation: { type: 'string' },
              difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
              answerTimeSeconds: { type: 'integer' },
              evidenceNote: { type: 'string' },
            },
            required: ['type', 'prompt', 'explanation', 'difficulty', 'answerTimeSeconds', 'evidenceNote'],
          },
        },
      },
      required: ['usableSpeech', 'unusableReason', 'videoLevelCheck', 'questions'],
    };

    const systemInstruction = [
      'You are an expert Cambridge/Empower English listening exam writer.',
      'Listen ONLY to the spoken audio between the requested start and end seconds.',
      'CRITICAL ANTI-HALLUCINATION RULE: Do NOT guess from the video title, thumbnail, picture, text on screen, or general knowledge. If the speech is unclear, missing, silent, or mostly music, set usableSpeech=false, return questions=[], and explain why in plain English inside unusableReason.',
      'Every answer must be unambiguously proven by what people SAY in the chosen segment.',
      'Order questions chronologically by answerTimeSeconds.',
      'Use paraphrasing and new words in questions — do not copy long sentences from the video.',
      'Keep question language at or below the chosen CEFR level.',
      CEFR_RUBRIC[level] || CEFR_RUBRIC.B1,
      `For multiple_choice, always provide EXACTLY ${reqOpts} believable options of similar length (do NOT make the correct option always the longest). Vary correctIndex evenly across 0..${reqOpts - 1}.`,
      'For true_false_ng, write a clear statement and set correctTfNg to TRUE, FALSE, or NOT GIVEN.',
      'For fill_blank, include a blank "_____" in prompt and 1-3 short acceptedAnswers heard directly in the clip.',
      'For matching, provide 3 short pairs (speaker/topic/item -> detail) with matchingPairs.',
      'For evidenceNote, write a SHORT teacher-only note of 12 words or fewer summarizing the clue. NEVER output a full transcript.',
      'Estimate the video spoken CEFR level from speaking speed, vocabulary, grammar, and accent. Set verdict to "good", "a_little_hard", or "too_hard" compared to the target level, with one short sentence reason.',
    ].join('\n');

    const prompt = [
      `Target CEFR level: ${level}`,
      `Chosen video segment: ${startSeconds}s to ${endSeconds}s (${clipDuration}s long).`,
      `Number of questions to create: ${questionCount}.`,
      `Allowed question types ONLY: ${allowedTypes.join(', ')}.`,
      excludePrompts.length > 0
        ? `Do NOT repeat or closely copy these existing questions:\n${excludePrompts.map((p) => `- ${p}`).join('\n')}`
        : '',
      'Return valid JSON matching the schema.',
    ]
      .filter(Boolean)
      .join('\n');

    dailyCounter.count += 1;

    const rawResult = await runYouTubeInteraction<RawGenerateResponse>({
      videoId,
      startSeconds,
      endSeconds,
      deadlineMs,
      systemInstruction,
      prompt,
      schema: generateSchema,
    });

    if (!rawResult || rawResult.usableSpeech === false) {
      res.status(200).json({
        ok: true,
        usableSpeech: false,
        unusableReason:
          String(rawResult?.unusableReason || '').trim() ||
          'The speech in this video part is unclear or mostly music, so no questions were made.',
        videoLevelCheck: rawResult?.videoLevelCheck
          ? {
              estimatedLevel: ALLOWED_LEVELS.has(String(rawResult.videoLevelCheck.estimatedLevel || ''))
                ? String(rawResult.videoLevelCheck.estimatedLevel)
                : level,
              verdict:
                rawResult.videoLevelCheck.verdict === 'too_hard' ||
                rawResult.videoLevelCheck.verdict === 'a_little_hard'
                  ? rawResult.videoLevelCheck.verdict
                  : 'good',
              label: verdictLabel(String(rawResult.videoLevelCheck.verdict || 'good'), level),
              reason: String(rawResult.videoLevelCheck.reason || '').trim().slice(0, 180),
            }
          : null,
        questions: [],
        dailyRemaining: Math.max(0, DAILY_SCHOOL_LIMIT - dailyCounter.count),
      });
      return;
    }

    const questions = validateAndSanitizeQuestions(
      Array.isArray(rawResult.questions) ? rawResult.questions : [],
      {
        startSeconds,
        endSeconds,
        level,
        allowedTypes,
        expectedCount: questionCount,
      }
    );

    if (questions.length === 0) {
      res.status(200).json({
        ok: true,
        usableSpeech: false,
        unusableReason:
          'Could not create valid questions from what people say in this clip. Try a clearer part with more speech.',
        videoLevelCheck: null,
        questions: [],
        dailyRemaining: Math.max(0, DAILY_SCHOOL_LIMIT - dailyCounter.count),
      });
      return;
    }

    const vlcRaw = rawResult.videoLevelCheck;
    const verdict =
      vlcRaw?.verdict === 'too_hard' || vlcRaw?.verdict === 'a_little_hard'
        ? vlcRaw.verdict
        : 'good';

    res.status(200).json({
      ok: true,
      usableSpeech: true,
      videoTitle: embedCheck.title || 'YouTube listening video',
      channelName: embedCheck.authorName || '',
      videoLevelCheck: {
        estimatedLevel: ALLOWED_LEVELS.has(String(vlcRaw?.estimatedLevel || ''))
          ? String(vlcRaw?.estimatedLevel)
          : level,
        verdict,
        label: verdictLabel(verdict, level),
        reason: String(vlcRaw?.reason || 'Estimated from speaking speed, vocabulary, and grammar.')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180),
      },
      questions,
      dailyRemaining: Math.max(0, DAILY_SCHOOL_LIMIT - dailyCounter.count),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (isQuotaError(rawMsg)) {
      res.status(429).json({
        error: GEMINI_FREE_LIMIT_MESSAGE,
        limitReached: true,
      });
      return;
    }
    if (isTimeoutError(err)) {
      res.status(504).json({
        error:
          'This video clip took too long to process. Please choose a shorter part (1–3 minutes) and try again.',
      });
      return;
    }
    if (rawMsg.includes('GEMINI_API_KEY')) {
      res.status(503).json({
        error: 'The server Gemini API key is not configured yet.',
      });
      return;
    }
    res.status(500).json({
      error: rawMsg.slice(0, 220) || 'Could not create questions from this video right now.',
    });
  } finally {
    activeUserLocks.delete(uid);
  }
}

export default handleYouTubeQuestionsRequest;
