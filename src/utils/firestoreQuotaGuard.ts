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
import { db, isFirestoreQuotaError } from '../firebase/config';
import type { QuestionBankItem, QuizAttempt, StudentMasteryDoc, Submission } from '../types/hq';

// Exact user-requested message shown whenever Firestore quota blocks a student save
export const QUOTA_SAVED_ON_DEVICE_MSG =
  'Your work is saved on this device. We will send it when the website is ready.';

// Exact user-requested message shown to students on ANY save error (never show raw errors, user IDs or emails)
export const STUDENT_SAVE_ERROR_MSG =
  "We couldn't send your answers yet. They are saved on this device. Please try again in a few minutes.";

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
  if (studentSaveErrorReporter && !isFirestoreQuotaError(err)) {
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
 * whenever quota is paused or a quota/network error occurs, so pages still show cached data.
 */
export async function getDocsWithCacheFallback<T = DocumentData>(
  q: Query<T>
): Promise<QuerySnapshot<T> | null> {
  if (isQuotaPaused()) {
    try {
      const cached = await getDocsFromCache(q);
      return cached.empty ? null : cached;
    } catch {
      return null;
    }
  }
  try {
    return await getDocs(q);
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
  ref: DocumentReference<T>
): Promise<DocumentSnapshot<T> | null> {
  if (isQuotaPaused()) {
    try {
      return await getDocFromCache(ref);
    } catch {
      return null;
    }
  }
  try {
    return await getDoc(ref);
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

  if (isQuotaPaused()) {
    // Serve any stale on-device cache when quota is paused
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

    const snap = await getDocs(query(collection(db, 'questionBank'), ...constraints));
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
 * Skips Firestore completely if quota is currently paused.
 */
export async function safeGetCollectionCount(
  colName: string,
  constraints: QueryConstraint[] = []
): Promise<number | null> {
  if (isQuotaPaused()) return null;
  try {
    const q = constraints.length > 0 ? query(collection(db, colName), ...constraints) : collection(db, colName);
    const snap = await getCountFromServer(q);
    return snap.data().count;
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
      payload: Omit<Submission, 'id' | 'submittedAt' | 'status'> & {
        id: string;
        status?: Submission['status'];
      };
    }
  | {
      kind: 'mastery';
      id: string; // studentId
      createdAt: string;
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
    item,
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

/**
 * Attempts to send queued student work using the original deterministic attemptId / submissionId.
 * Respects the 15-minute quota pause so it never spams Firestore while quota is exceeded.
 */
export async function flushPendingStudentWork(
  uid: string,
  handlers: FlushStudentWorkHandlers,
  options?: { ignoreQuotaPause?: boolean }
): Promise<{ sentCount: number; remainingCount: number; pausedForQuota: boolean }> {
  const queue = getPendingStudentWork(uid);
  if (queue.length === 0) {
    return { sentCount: 0, remainingCount: 0, pausedForQuota: false };
  }
  if (!options?.ignoreQuotaPause && isQuotaPaused()) {
    return { sentCount: 0, remainingCount: queue.length, pausedForQuota: true };
  }

  let sentCount = 0;
  let remaining = [...queue];

  for (const item of queue) {
    try {
      if (item.kind === 'quiz_attempt') {
        await handlers.sendQuizAttempt(item.payload);
      } else if (item.kind === 'submission') {
        await handlers.sendSubmission(item.payload);
      } else if (item.kind === 'mastery') {
        await handlers.sendMastery(item.payload);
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
        };
      }
      // Keep item queued for next retry if transient network error
      console.warn('[StudentWorkQueue] Could not send queued item yet:', item.kind, item.id, err);
    }
  }

  return { sentCount, remainingCount: remaining.length, pausedForQuota: false };
}
