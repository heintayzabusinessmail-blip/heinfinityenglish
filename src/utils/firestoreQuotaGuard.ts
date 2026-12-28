import {
  collection,
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  getCountFromServer,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  limit,
  Query,
  query,
  QueryConstraint,
  QuerySnapshot,
  where,
} from 'firebase/firestore';
import { db, isFirestorePermissionError, isFirestoreQuotaError } from '../firebase/config';
import type { QuestionBankItem, QuizAttempt, StudentMasteryDoc, Submission } from '../types/hq';

// Exact user-requested message shown whenever Firestore quota blocks a student save
export const QUOTA_SAVED_ON_DEVICE_MSG =
  'Your work is saved on this device. We will send it when the website is ready.';

// Exact user-requested message shown to students on ANY save error (never show raw errors, user IDs or emails)
export const STUDENT_SAVE_ERROR_MSG =
  "We couldn't send your answers yet. They are saved on this device. Please try again in a few minutes.";

// ==========================================
// Session Usage Counter & Safety Brake (On-Device Only, 0 Firestore Reads/Writes)
// ==========================================

export const SAFETY_BRAKE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const SAFETY_BRAKE_MAX_READS_10M = 3000;
export const SAFETY_BRAKE_MAX_WRITES_10M = 500;

const SAFETY_EVENTS_SESSION_KEY = 'heinfinity_session_usage_events_v1';
const SAFETY_TRIPPED_SESSION_KEY = 'heinfinity_session_safety_brake_v1';

interface UsageEventRecord {
  ts: number;
  r: number;
  w: number;
  src: string;
}

export interface SessionSafetyBrakeInfo {
  tripped: boolean;
  reason: 'reads' | 'writes' | null;
  readsLast10m: number;
  writesLast10m: number;
  pageName: string;
  trippedAt: number | null;
  topSources: Array<{ source: string; reads: number; writes: number }>;
}

type SafetyBrakeListener = (info: SessionSafetyBrakeInfo) => void;
const safetyBrakeListeners = new Set<SafetyBrakeListener>();

let currentUsagePageName = 'Home';
let inMemoryEvents: UsageEventRecord[] | null = null;
let inMemoryTrippedState: {
  tripped: boolean;
  reason: 'reads' | 'writes' | null;
  pageName: string;
  trippedAt: number | null;
} | null = null;

function loadUsageEvents(): UsageEventRecord[] {
  if (inMemoryEvents) return inMemoryEvents;
  if (typeof window === 'undefined') {
    inMemoryEvents = [];
    return inMemoryEvents;
  }
  try {
    const raw = window.sessionStorage.getItem(SAFETY_EVENTS_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryEvents = parsed.filter(
          (e) => e && typeof e.ts === 'number' && (typeof e.r === 'number' || typeof e.w === 'number')
        );
        return inMemoryEvents;
      }
    }
  } catch {
    // Safari Private Browsing / restricted storage — fall back to memory only
  }
  inMemoryEvents = [];
  return inMemoryEvents;
}

function saveUsageEvents(events: UsageEventRecord[]): void {
  inMemoryEvents = events;
  if (typeof window === 'undefined') return;
  try {
    // Keep at most last 400 entries in sessionStorage to keep serialization tiny
    const compact = events.length > 400 ? events.slice(-400) : events;
    window.sessionStorage.setItem(SAFETY_EVENTS_SESSION_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage full / Safari private mode
  }
}

function loadTrippedState(): {
  tripped: boolean;
  reason: 'reads' | 'writes' | null;
  pageName: string;
  trippedAt: number | null;
} {
  if (inMemoryTrippedState) return inMemoryTrippedState;
  const fallback = { tripped: false, reason: null, pageName: currentUsagePageName, trippedAt: null };
  if (typeof window === 'undefined') {
    inMemoryTrippedState = fallback;
    return fallback;
  }
  try {
    const raw = window.sessionStorage.getItem(SAFETY_TRIPPED_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.tripped === 'boolean') {
        inMemoryTrippedState = {
          tripped: Boolean(parsed.tripped),
          reason: parsed.reason === 'reads' || parsed.reason === 'writes' ? parsed.reason : null,
          pageName: typeof parsed.pageName === 'string' && parsed.pageName ? parsed.pageName : currentUsagePageName,
          trippedAt: typeof parsed.trippedAt === 'number' ? parsed.trippedAt : null,
        };
        return inMemoryTrippedState;
      }
    }
  } catch {
    // Ignore storage error
  }
  inMemoryTrippedState = fallback;
  return fallback;
}

function persistTrippedState(next: {
  tripped: boolean;
  reason: 'reads' | 'writes' | null;
  pageName: string;
  trippedAt: number | null;
}): void {
  inMemoryTrippedState = next;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SAFETY_TRIPPED_SESSION_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
}

function pruneAndAggregateUsage(now = Date.now()): {
  events: UsageEventRecord[];
  readsLast10m: number;
  writesLast10m: number;
  topSources: Array<{ source: string; reads: number; writes: number }>;
} {
  const cutoff = now - SAFETY_BRAKE_WINDOW_MS;
  const raw = loadUsageEvents();
  const events = raw.filter((e) => e.ts >= cutoff);
  if (events.length !== raw.length) {
    saveUsageEvents(events);
  }
  let readsLast10m = 0;
  let writesLast10m = 0;
  const bySrc = new Map<string, { reads: number; writes: number }>();
  for (const e of events) {
    readsLast10m += e.r || 0;
    writesLast10m += e.w || 0;
    const prev = bySrc.get(e.src) || { reads: 0, writes: 0 };
    prev.reads += e.r || 0;
    prev.writes += e.w || 0;
    bySrc.set(e.src, prev);
  }
  const topSources = Array.from(bySrc.entries())
    .map(([source, v]) => ({ source, reads: v.reads, writes: v.writes }))
    .sort((a, b) => b.reads + b.writes - (a.reads + a.writes))
    .slice(0, 8);
  return { events, readsLast10m, writesLast10m, topSources };
}

export function setCurrentUsagePageName(pageName: string): void {
  const clean = (pageName || '').trim();
  if (clean) {
    currentUsagePageName = clean;
  }
}

export function getSessionSafetyBrakeInfo(): SessionSafetyBrakeInfo {
  const now = Date.now();
  const state = loadTrippedState();
  const { readsLast10m, writesLast10m, topSources } = pruneAndAggregateUsage(now);

  // Auto-reset brake only if 10 full minutes have passed since it tripped AND rolling totals are below limits
  if (
    state.tripped &&
    state.trippedAt &&
    now - state.trippedAt >= SAFETY_BRAKE_WINDOW_MS &&
    readsLast10m < SAFETY_BRAKE_MAX_READS_10M &&
    writesLast10m < SAFETY_BRAKE_MAX_WRITES_10M
  ) {
    const cleared = { tripped: false, reason: null, pageName: currentUsagePageName, trippedAt: null };
    persistTrippedState(cleared);
    return {
      tripped: false,
      reason: null,
      readsLast10m,
      writesLast10m,
      pageName: currentUsagePageName,
      trippedAt: null,
      topSources,
    };
  }

  return {
    tripped: state.tripped,
    reason: state.reason,
    readsLast10m,
    writesLast10m,
    pageName: state.tripped ? state.pageName : currentUsagePageName,
    trippedAt: state.trippedAt,
    topSources,
  };
}

export function isSessionSafetyBrakeTripped(): boolean {
  return getSessionSafetyBrakeInfo().tripped;
}

export function subscribeSafetyBrake(listener: SafetyBrakeListener): () => void {
  safetyBrakeListeners.add(listener);
  return () => {
    safetyBrakeListeners.delete(listener);
  };
}

function notifySafetyBrakeListeners(info: SessionSafetyBrakeInfo): void {
  safetyBrakeListeners.forEach((fn) => {
    try {
      fn(info);
    } catch {
      // Never break caller
    }
  });
}

function recordSessionUsage(reads: number, writes: number, source: string): void {
  const safeReads = Math.max(0, Math.round(reads));
  const safeWrites = Math.max(0, Math.round(writes));
  if (safeReads === 0 && safeWrites === 0) return;

  const now = Date.now();
  const { events } = pruneAndAggregateUsage(now);
  events.push({
    ts: now,
    r: safeReads,
    w: safeWrites,
    src: (source || currentUsagePageName || 'app').slice(0, 60),
  });
  saveUsageEvents(events);

  const agg = pruneAndAggregateUsage(now);
  const prevState = loadTrippedState();

  const exceededReads = agg.readsLast10m >= SAFETY_BRAKE_MAX_READS_10M;
  const exceededWrites = agg.writesLast10m >= SAFETY_BRAKE_MAX_WRITES_10M;

  if (!prevState.tripped && (exceededReads || exceededWrites)) {
    const reason: 'reads' | 'writes' = exceededReads ? 'reads' : 'writes';
    const nextState = {
      tripped: true,
      reason,
      pageName: currentUsagePageName || 'App',
      trippedAt: now,
    };
    persistTrippedState(nextState);
    const fullInfo: SessionSafetyBrakeInfo = {
      ...nextState,
      readsLast10m: agg.readsLast10m,
      writesLast10m: agg.writesLast10m,
      topSources: agg.topSources,
    };
    console.warn(`[Heinfinity Safety Brake] High usage detected on ${fullInfo.pageName}`, {
      reason: fullInfo.reason,
      readsLast10m: fullInfo.readsLast10m,
      writesLast10m: fullInfo.writesLast10m,
      maxReads10m: SAFETY_BRAKE_MAX_READS_10M,
      maxWrites10m: SAFETY_BRAKE_MAX_WRITES_10M,
      pageName: fullInfo.pageName,
      topSources: fullInfo.topSources,
    });
    notifySafetyBrakeListeners(fullInfo);
  }
}

export function recordSessionReadUnits(units: number, source = 'query'): void {
  recordSessionUsage(units, 0, source);
}

export function recordSessionWriteUnits(units: number, source = 'write'): void {
  recordSessionUsage(0, units, source);
}

/**
 * Estimates Firestore Enterprise read units (1 unit per 4 KiB per document, min 1 per doc).
 * Avoids heavy serialization by sampling/estimating size safely.
 */
export function estimateSnapshotReadUnits<T>(snap: QuerySnapshot<T>, defaultUnitsPerDoc = 1): number {
  if (!snap || snap.empty) return 1;
  // Ignore reads served purely from local IndexedDB cache
  if (snap.metadata?.fromCache) return 0;
  let total = 0;
  const sampleCount = Math.min(snap.docs.length, 6);
  let sampleBytes = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    try {
      sampleBytes += JSON.stringify(snap.docs[i].data()).length;
    } catch {
      sampleBytes += defaultUnitsPerDoc * 4096;
    }
  }
  const avgUnits =
    sampleCount > 0
      ? Math.max(defaultUnitsPerDoc, Math.ceil(sampleBytes / sampleCount / 4096))
      : defaultUnitsPerDoc;
  total = Math.max(1, snap.docs.length * avgUnits);
  return total;
}

export function estimateDocReadUnits<T>(snap: DocumentSnapshot<T>, defaultUnits = 1): number {
  if (!snap) return 0;
  if (snap.metadata?.fromCache) return 0;
  if (!snap.exists()) return 1;
  try {
    const bytes = JSON.stringify(snap.data()).length;
    return Math.max(defaultUnits, Math.ceil(bytes / 4096));
  } catch {
    return defaultUnits;
  }
}

export function estimatePayloadWriteUnits(payload: unknown): number {
  try {
    const bytes = JSON.stringify(payload).length;
    return Math.max(1, Math.ceil(bytes / 1024));
  } catch {
    return 1;
  }
}

/**
 * Helper for automatic background operations (loading, refreshing, live listeners, online presence).
 * Returns true if either daily quota is paused OR the 10-minute session safety brake is tripped.
 * NEVER use this to block explicit student work submissions!
 */
export function isAutomaticFirestorePaused(): boolean {
  return isQuotaPaused() || isSessionSafetyBrakeTripped();
}

// ==========================================
// Bounded Retry Helper (Max 3 retries with exponential backoff)
// ==========================================

export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  options?: {
    maxRetries?: number;
    baseDelayMs?: number;
    context?: string;
    retryOnSafetyBrake?: boolean;
  }
): Promise<T> {
  const maxRetries = Math.min(3, Math.max(0, options?.maxRetries ?? 3));
  const baseDelayMs = Math.max(250, options?.baseDelayMs ?? 800);

  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      // Never retry quota errors or permission denials
      if (isFirestoreQuotaError(err)) {
        markQuotaExceeded();
        throw err;
      }
      if (isFirestorePermissionError(err)) {
        throw err;
      }
      const code = (err as { code?: string })?.code || '';
      if (code === 'invalid-argument' || code === 'not-found' || code === 'failed-precondition') {
        throw err;
      }
      if (!options?.retryOnSafetyBrake && isSessionSafetyBrakeTripped()) {
        throw err;
      }
      if (attempt >= maxRetries) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt); // 800ms -> 1600ms -> 3200ms
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

type StudentSaveErrorReporter = (info: {
  context: string;
  code: string;
  operationType?: string;
  path?: string | null;
  message: string;
}) => void;

let studentSaveErrorReporter: StudentSaveErrorReporter | null = null;

export function registerStudentSaveErrorReporter(reporter: StudentSaveErrorReporter): void {
  studentSaveErrorReporter = reporter;
}

/**
 * Logs technical error details to the browser console only, with any email addresses redacted,
 * and forwards non-quota errors to the Owner App Errors log (rate-limited).
 */
export function logStudentSaveError(context: string, err: unknown): void {
  const e = err as { code?: string; message?: string; operationType?: string; path?: string | null };
  const safeMsg = String(e?.message || err || 'Unknown error').replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    '[redacted-email]'
  );
  const code = e?.code || 'unknown';
  console.error(`[Heinfinity Save Error] ${context}`, {
    code,
    operationType: e?.operationType || undefined,
    path: e?.path || undefined,
    message: safeMsg,
  });
  if (studentSaveErrorReporter && !isFirestoreQuotaError(err) && !isSessionSafetyBrakeTripped()) {
    try {
      studentSaveErrorReporter({
        context,
        code,
        operationType: e?.operationType,
        path: e?.path,
        message: safeMsg,
      });
    } catch {
      // Never throw from error logging
    }
  }
}

/**
 * Reads a Firestore query with automatic fallback to Firestore's on-device persistent IndexedDB cache
 * whenever quota is paused, safety brake is tripped, or a quota/network error occurs.
 * Counts estimated Enterprise read units and retries transient errors at most 3 times with backoff.
 */
export async function getDocsWithCacheFallback<T = DocumentData>(
  q: Query<T>,
  sourceLabel = 'query'
): Promise<QuerySnapshot<T> | null> {
  if (isAutomaticFirestorePaused()) {
    try {
      const cached = await getDocsFromCache(q);
      return cached.empty ? null : cached;
    } catch {
      return null;
    }
  }
  try {
    const snap = await withExponentialBackoff(() => getDocs(q), {
      maxRetries: 3,
      baseDelayMs: 600,
      context: sourceLabel,
    });
    recordSessionReadUnits(estimateSnapshotReadUnits(snap), sourceLabel);
    return snap;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markQuotaExceeded();
    }
    try {
      const cached = await getDocsFromCache(q);
      return cached.empty ? null : cached;
    } catch {
      return null;
    }
  }
}

export async function getDocWithCacheFallback<T = DocumentData>(
  ref: DocumentReference<T>,
  sourceLabel?: string
): Promise<DocumentSnapshot<T> | null> {
  const label = sourceLabel || ref.path || 'doc';
  if (isAutomaticFirestorePaused()) {
    try {
      return await getDocFromCache(ref);
    } catch {
      return null;
    }
  }
  try {
    const snap = await withExponentialBackoff(() => getDoc(ref), {
      maxRetries: 3,
      baseDelayMs: 600,
      context: label,
    });
    recordSessionReadUnits(estimateDocReadUnits(snap), label);
    return snap;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markQuotaExceeded();
    }
    try {
      return await getDocFromCache(ref);
    } catch {
      return null;
    }
  }
}

// When quota is reached, stop automatic retries except one every 15 minutes
export const QUOTA_RETRY_INTERVAL_MS = 15 * 60 * 1000;

const QUOTA_PAUSE_KEY = 'heinfinity_firestore_quota_paused_at_v1';
const QBANK_CACHE_PREFIX = 'heinfinity_qbank_cache_v2_';
const PENDING_WORK_PREFIX = 'heinfinity_pending_student_work_v1_';

type QuotaListener = (paused: boolean) => void;
const quotaListeners = new Set<QuotaListener>();

export function getQuotaPausedAtMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(QUOTA_PAUSE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function getPacificDateKey(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function isQuotaPaused(): boolean {
  const pausedAt = getQuotaPausedAtMs();
  if (!pausedAt) return false;
  const now = Date.now();
  // Automatically clear immediately once Google's midnight Pacific Time quota reset occurs
  const pausedDay = getPacificDateKey(pausedAt);
  const currentDay = getPacificDateKey(now);
  if (pausedDay && currentDay && pausedDay !== currentDay) {
    clearQuotaExceeded();
    return false;
  }
  return now - pausedAt < QUOTA_RETRY_INTERVAL_MS;
}

export function getNextQuotaRetryAtMs(): number {
  const pausedAt = getQuotaPausedAtMs();
  return pausedAt ? pausedAt + QUOTA_RETRY_INTERVAL_MS : 0;
}

export function markQuotaExceeded(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUOTA_PAUSE_KEY, String(Date.now()));
  } catch {
    // Ignore storage quota errors
  }
  quotaListeners.forEach((fn) => {
    try {
      fn(true);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function clearQuotaExceeded(): void {
  if (typeof window === 'undefined') return;
  const hadPause = getQuotaPausedAtMs() > 0;
  try {
    window.localStorage.removeItem(QUOTA_PAUSE_KEY);
  } catch {
    // Ignore
  }
  if (hadPause) {
    quotaListeners.forEach((fn) => {
      try {
        fn(false);
      } catch {
        // Ignore
      }
    });
  }
}

export function subscribeQuotaPaused(listener: QuotaListener): () => void {
  quotaListeners.add(listener);
  return () => {
    quotaListeners.delete(listener);
  };
}

// ==========================================
// Versioned On-Device Question Bank Cache
// ==========================================

interface CachedQuestionBankSlice {
  version: string;
  cachedAt: number;
  items: QuestionBankItem[];
}

const QBANK_TTL_MS = 24 * 60 * 60 * 1000;

export function clearQuestionBankDeviceCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(QBANK_CACHE_PREFIX)) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

export async function loadScopedQuestionBank(params: {
  levelId?: string;
  unitNumber?: number;
  lessonCode?: string;
  versionKey?: string;
  pageSize?: number;
  forceRefresh?: boolean;
}): Promise<QuestionBankItem[]> {
  const {
    levelId = '',
    unitNumber,
    lessonCode = '',
    versionKey = 'v1',
    pageSize = 25,
    forceRefresh = false,
  } = params;

  const scopeKey = [
    (levelId || 'ALL').toUpperCase(),
    lessonCode ? lessonCode.toUpperCase() : unitNumber ? `U${unitNumber}` : 'PAGE',
    String(pageSize),
  ].join('_');
  const storageKey = `${QBANK_CACHE_PREFIX}${scopeKey}`;

  // 1. Check on-device cache first (reload only when versionKey changes or forceRefresh is requested)
  if (!forceRefresh && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedQuestionBankSlice;
        const fresh =
          parsed &&
          Array.isArray(parsed.items) &&
          parsed.version === versionKey &&
          Date.now() - (parsed.cachedAt || 0) < QBANK_TTL_MS;
        if (fresh) {
          return parsed.items;
        }
      }
    } catch {
      // Fall through to Firestore fetch
    }
  }

  if (isAutomaticFirestorePaused()) {
    // Serve any stale on-device cache when quota is paused or safety brake tripped
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as CachedQuestionBankSlice;
          if (parsed && Array.isArray(parsed.items)) return parsed.items;
        }
      } catch {
        // Ignore
      }
    }
    return [];
  }

  try {
    const constraints: QueryConstraint[] = [where('status', '==', 'Approved')];
    if (lessonCode) {
      constraints.push(where('lessonCode', '==', lessonCode));
    } else if (levelId && levelId.toUpperCase() !== 'ALL') {
      constraints.push(where('levelId', '==', levelId));
    }
    constraints.push(limit(Math.max(1, Math.min(100, pageSize))));

    const snap = await withExponentialBackoff(
      () => getDocs(query(collection(db, 'questionBank'), ...constraints)),
      { maxRetries: 3, baseDelayMs: 600, context: `questionBank:${scopeKey}` }
    );
    recordSessionReadUnits(estimateSnapshotReadUnits(snap), `questionBank:${scopeKey}`);
    let items = snap.docs.map((d) => d.data() as QuestionBankItem);
    if (unitNumber && !lessonCode) {
      items = items.filter((q) => Number(q.unitNumber || 0) === Number(unitNumber));
    }
    clearQuotaExceeded();

    if (typeof window !== 'undefined') {
      try {
        const cacheEntry: CachedQuestionBankSlice = {
          version: versionKey,
          cachedAt: Date.now(),
          items,
        };
        window.localStorage.setItem(storageKey, JSON.stringify(cacheEntry));
      } catch {
        // Ignore storage full
      }
    }
    return items;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markQuotaExceeded();
    }
    // Fallback to any cached copy on error
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as CachedQuestionBankSlice;
          if (parsed && Array.isArray(parsed.items)) return parsed.items;
        }
      } catch {
        // Ignore
      }
    }
    return [];
  }
}

/**
 * Lightweight count helper using Firestore server-side aggregation (1 read unit per 1,000 entries).
 * Skips Firestore completely if quota is paused or safety brake is tripped.
 */
export async function safeGetCollectionCount(
  colName: string,
  constraints: QueryConstraint[] = []
): Promise<number | null> {
  if (isAutomaticFirestorePaused()) return null;
  try {
    const q = constraints.length > 0 ? query(collection(db, colName), ...constraints) : collection(db, colName);
    const snap = await withExponentialBackoff(() => getCountFromServer(q), {
      maxRetries: 3,
      baseDelayMs: 600,
      context: `count:${colName}`,
    });
    const count = snap.data().count;
    recordSessionReadUnits(Math.max(1, Math.ceil(count / 1000)), `count:${colName}`);
    return count;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markQuotaExceeded();
    }
    return null;
  }
}

// ==========================================
// Offline / Quota-Safe Student Work Queue
// ==========================================

export type PendingStudentWorkItem =
  | {
      kind: 'quiz_attempt';
      id: string; // deterministic attemptId
      createdAt: string;
      retryCount?: number;
      nextRetryAt?: number;
      payload: {
        attemptId: string;
        attempt: Omit<QuizAttempt, 'id' | 'submittedAt'> & { submittedAt?: string };
        className: string;
        countsTowardGrade?: boolean;
      };
    }
  | {
      kind: 'submission';
      id: string; // deterministic submissionId
      createdAt: string;
      retryCount?: number;
      nextRetryAt?: number;
      payload: Omit<Submission, 'id' | 'submittedAt' | 'status'> & {
        id: string;
        status?: Submission['status'];
      };
    }
  | {
      kind: 'mastery';
      id: string; // studentId
      createdAt: string;
      retryCount?: number;
      nextRetryAt?: number;
      payload: StudentMasteryDoc;
    };

function getPendingKey(uid: string): string {
  return `${PENDING_WORK_PREFIX}${uid}`;
}

export function getPendingStudentWork(uid: string): PendingStudentWorkItem[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getPendingKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingStudentWorkItem[]) : [];
  } catch {
    return [];
  }
}

export function setPendingStudentWork(uid: string, items: PendingStudentWorkItem[]): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(getPendingKey(uid));
    } else {
      window.localStorage.setItem(getPendingKey(uid), JSON.stringify(items));
    }
  } catch {
    // Ignore storage full
  }
}

export function enqueueStudentWork(uid: string, item: PendingStudentWorkItem): PendingStudentWorkItem[] {
  const existing = getPendingStudentWork(uid);
  const next = [
    ...existing.filter((x) => !(x.kind === item.kind && x.id === item.id)),
    { ...item, retryCount: 0, nextRetryAt: 0 },
  ];
  setPendingStudentWork(uid, next);
  return next;
}

export function removePendingStudentWork(
  uid: string,
  kind: PendingStudentWorkItem['kind'],
  id: string
): PendingStudentWorkItem[] {
  const existing = getPendingStudentWork(uid);
  const next = existing.filter((x) => !(x.kind === kind && x.id === id));
  setPendingStudentWork(uid, next);
  return next;
}

export interface FlushStudentWorkHandlers {
  sendQuizAttempt: (payload: Extract<PendingStudentWorkItem, { kind: 'quiz_attempt' }>['payload']) => Promise<void>;
  sendSubmission: (payload: Extract<PendingStudentWorkItem, { kind: 'submission' }>['payload']) => Promise<void>;
  sendMastery: (payload: StudentMasteryDoc) => Promise<void>;
}

const MAX_AUTO_QUEUE_RETRIES = 3;

/**
 * Attempts to send queued student work using the original deterministic attemptId / submissionId.
 * - Respects the 15-minute quota pause and safety brake for automatic background flushes.
 * - Manual student retries (`ignoreQuotaPause: true`) ALWAYS run so students can always submit work.
 * - Caps automatic retries per failed item to 3 attempts with exponential backoff (2m -> 6m -> 18m).
 */
export async function flushPendingStudentWork(
  uid: string,
  handlers: FlushStudentWorkHandlers,
  options?: { ignoreQuotaPause?: boolean }
): Promise<{
  sentCount: number;
  remainingCount: number;
  pausedForQuota: boolean;
  failedKinds: PendingStudentWorkItem['kind'][];
}> {
  const queue = getPendingStudentWork(uid);
  if (queue.length === 0) {
    return { sentCount: 0, remainingCount: 0, pausedForQuota: false, failedKinds: [] };
  }
  const isManual = Boolean(options?.ignoreQuotaPause);
  if (!isManual && isAutomaticFirestorePaused()) {
    return { sentCount: 0, remainingCount: queue.length, pausedForQuota: true, failedKinds: [] };
  }

  let sentCount = 0;
  let remaining = [...queue];
  const failedKinds: PendingStudentWorkItem['kind'][] = [];
  const now = Date.now();

  for (const item of queue) {
    if (!isManual) {
      const retries = item.retryCount || 0;
      if (retries >= MAX_AUTO_QUEUE_RETRIES) {
        continue;
      }
      if (item.nextRetryAt && now < item.nextRetryAt) {
        continue;
      }
    }

    try {
      if (item.kind === 'quiz_attempt') {
        const normalizedPayload = {
          ...item.payload,
          attempt: {
            ...item.payload.attempt,
            studentId: uid,
          },
        };
        await handlers.sendQuizAttempt(normalizedPayload);
      } else if (item.kind === 'submission') {
        await handlers.sendSubmission({
          ...item.payload,
          studentId: uid,
        });
      } else if (item.kind === 'mastery') {
        await handlers.sendMastery({
          ...item.payload,
          id: uid,
          studentId: uid,
        });
      }
      remaining = removePendingStudentWork(uid, item.kind, item.id);
      sentCount += 1;
      clearQuotaExceeded();
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        markQuotaExceeded();
        return {
          sentCount,
          remainingCount: remaining.length,
          pausedForQuota: true,
          failedKinds,
        };
      }
      // `mastery` is a derived progress summary recomputed automatically — never leave it stuck blocking the banner
      if (item.kind === 'mastery') {
        remaining = removePendingStudentWork(uid, item.kind, item.id);
        console.warn('[StudentWorkQueue] Dropped derived mastery cache item after send error:', err);
        continue;
      }
      failedKinds.push(item.kind);
      const nextRetryCount = (item.retryCount || 0) + 1;
      const backoffMs = 2 * 60 * 1000 * Math.pow(3, Math.min(nextRetryCount - 1, 2)); // 2m -> 6m -> 18m
      remaining = remaining.map((entry) =>
        entry.kind === item.kind && entry.id === item.id
          ? { ...entry, retryCount: nextRetryCount, nextRetryAt: Date.now() + backoffMs }
          : entry
      );
      setPendingStudentWork(uid, remaining);
      console.warn('[StudentWorkQueue] Could not send queued item yet:', item.kind, item.id, err);
    }
  }

  return { sentCount, remainingCount: remaining.length, pausedForQuota: false, failedKinds };
}
