import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import rawFirebaseConfig from '../../firebase-applet-config.json';

const viteEnv: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const isBrowser = typeof window !== 'undefined';

export const firebaseConfig = {
  ...rawFirebaseConfig,
  apiKey: viteEnv.VITE_FIREBASE_API_KEY || rawFirebaseConfig.apiKey,
  authDomain: 'rich-ego-vlcf1.firebaseapp.com',
  projectId: viteEnv.VITE_FIREBASE_PROJECT_ID || rawFirebaseConfig.projectId,
  storageBucket: viteEnv.VITE_FIREBASE_STORAGE_BUCKET || rawFirebaseConfig.storageBucket,
  messagingSenderId:
    viteEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || rawFirebaseConfig.messagingSenderId,
  appId: viteEnv.VITE_FIREBASE_APP_ID || rawFirebaseConfig.appId,
  firestoreDatabaseId:
    viteEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID || rawFirebaseConfig.firestoreDatabaseId,
};

const app = initializeApp(firebaseConfig);
try {
  initializeFirestore(
    app,
    isBrowser
      ? {
          ignoreUndefinedProperties: true,
          experimentalAutoDetectLongPolling: true,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        }
      : { ignoreUndefinedProperties: true },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  // Fallback cleanly if persistent IndexedDB cache is unavailable (e.g., restricted iframe) or already initialized
  try {
    initializeFirestore(
      app,
      {
        ignoreUndefinedProperties: true,
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Already initialized in current session
  }
}
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

// Keep users signed in across page loads and tabs using browserLocalPersistence
export const authPersistenceReady = isBrowser
  ? setPersistence(auth, browserLocalPersistence).catch((err) => {
      console.error('[Heinfinity Auth] Failed to configure browserLocalPersistence:', err);
    })
  : Promise.resolve();

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    code === 'resource-exhausted' ||
    /quota limit exceeded|quota exceeded|resource-exhausted/i.test(msg)
  );
}

export function isFirestorePermissionError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    code === 'permission-denied' ||
    /missing or insufficient permissions|permission-denied/i.test(msg)
  );
}

function redactEmails(text: string): string {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]');
}

export interface ReportedFirestoreError {
  code: string;
  operationType: OperationType;
  path: string | null;
  message: string;
}

type FirestoreErrorReporter = (info: ReportedFirestoreError) => void;
let firestoreErrorReporter: FirestoreErrorReporter | null = null;

export function registerFirestoreErrorReporter(reporter: FirestoreErrorReporter): void {
  firestoreErrorReporter = reporter;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawCode = (error as { code?: string })?.code || '';
  const rawMsg = redactEmails(error instanceof Error ? error.message : String(error || 'Unknown error'));

  if (isFirestoreQuotaError(error)) {
    try {
      window.localStorage.setItem('heinfinity_firestore_quota_paused_at_v1', String(Date.now()));
    } catch {
      // Ignore storage error
    }
    console.warn('[Firestore Quota]', {
      operationType,
      path,
      code: rawCode || 'resource-exhausted',
    });
    if (operationType === OperationType.LIST) {
      return undefined as never;
    }
    const quotaErr = new Error(
      'Daily database read/write quota is temporarily full. Cached data is shown.'
    ) as Error & { code?: string; operationType?: OperationType; path?: string | null };
    quotaErr.code = 'resource-exhausted';
    quotaErr.operationType = operationType;
    quotaErr.path = path;
    throw quotaErr;
  }

  const resolvedCode = rawCode || (isFirestorePermissionError(error) ? 'permission-denied' : 'unknown');

  // Technical log to browser console only — strictly NO emails, userIds, or providerInfo
  console.warn('[Firestore Error]', {
    operationType,
    path,
    code: resolvedCode,
    message: rawMsg,
  });

  if (firestoreErrorReporter && !(path && path.startsWith('errorLogs'))) {
    try {
      firestoreErrorReporter({
        code: resolvedCode,
        operationType,
        path,
        message: rawMsg,
      });
    } catch {
      // Never let error reporting interfere with app flow
    }
  }

  if (operationType === OperationType.LIST) {
    return undefined as never;
  }

  const cleanErr = new Error(
    isFirestorePermissionError(error)
      ? 'Could not save right now. Please try again in a few minutes.'
      : 'Could not complete the request. Please try again.'
  ) as Error & { code?: string; operationType?: OperationType; path?: string | null };
  cleanErr.code = resolvedCode;
  cleanErr.operationType = operationType;
  cleanErr.path = path;
  throw cleanErr;
}

/**
 * Clears Firestore's on-device IndexedDB local cache + app caches on sign-out
 * so shared devices do not retain another user's cached Firestore records.
 */
export async function clearFirestoreLocalCacheOnSignOut(): Promise<void> {
  if (!isBrowser) return;
  try {
    // Delete IndexedDB databases owned by Firestore and our asset cache
    const idbAny = window.indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof idbAny.databases === 'function') {
      const dbs = await idbAny.databases();
      await Promise.all(
        dbs
          .map((d) => d.name || '')
          .filter(
            (name) =>
              name.startsWith('firestore/') ||
              name.startsWith('heinfinity_asset_cache')
          )
          .map(
            (name) =>
              new Promise<void>((resolve) => {
                try {
                  const req = window.indexedDB.deleteDatabase(name);
                  req.onsuccess = () => resolve();
                  req.onerror = () => resolve();
                  req.onblocked = () => resolve();
                } catch {
                  resolve();
                }
              })
          )
      );
    }
  } catch {
    // Non-fatal on browsers without indexedDB.databases()
  }
}

export let firestoreConnectionStatus: 'checking' | 'connected' | 'offline' = 'checking';

async function testConnection() {
  try {
    const pausedAtRaw = window.localStorage.getItem('heinfinity_firestore_quota_paused_at_v1');
    const pausedAt = pausedAtRaw ? Number(pausedAtRaw) : 0;
    if (pausedAt && Date.now() - pausedAt < 15 * 60 * 1000) {
      firestoreConnectionStatus = 'connected';
      return;
    }
  } catch {
    // Ignore storage error
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    firestoreConnectionStatus = 'connected';
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      try {
        window.localStorage.setItem('heinfinity_firestore_quota_paused_at_v1', String(Date.now()));
      } catch {
        // Ignore
      }
      firestoreConnectionStatus = 'connected';
    } else if (error instanceof Error && error.message.includes('the client is offline')) {
      firestoreConnectionStatus = 'offline';
      console.warn('[Firestore] Client is temporarily offline or quota-throttled; cached data will be used.');
    } else {
      // Permission denied on test/connection confirms live server round-trip
      firestoreConnectionStatus = 'connected';
    }
  }
}

if (isBrowser) {
  testConnection();
}
