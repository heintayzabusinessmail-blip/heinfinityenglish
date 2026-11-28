import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';
import rawFirebaseConfig from '../../firebase-applet-config.json';

// In AI Studio preview (*.run.app) or localhost, keep the Firebase project authDomain
// because server.ts does not proxy /__/auth/*. On Vercel / custom production domains
// (where vercel.json proxies /__/auth/(.*) to rich-ego-vlcf1.firebaseapp.com/__/auth/$1),
// use window.location.hostname so the auth hand-over stays first-party on the app's own domain.
const isLocalOrAiStudioPreview =
  typeof window === 'undefined' ||
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname.endsWith('.run.app');

const resolvedAuthDomain =
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
  (import.meta.env.PROD && !isLocalOrAiStudioPreview && typeof window !== 'undefined'
    ? window.location.hostname
    : rawFirebaseConfig.authDomain);

export const firebaseConfig = {
  ...rawFirebaseConfig,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || rawFirebaseConfig.apiKey,
  authDomain: resolvedAuthDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || rawFirebaseConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || rawFirebaseConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || rawFirebaseConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || rawFirebaseConfig.appId,
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || rawFirebaseConfig.firestoreDatabaseId,
};

const app = initializeApp(firebaseConfig);
try {
  initializeFirestore(app, { ignoreUndefinedProperties: true }, firebaseConfig.firestoreDatabaseId);
} catch {
  // Already initialized in current session
}
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Keep users signed in across page loads and tabs using browserLocalPersistence
export const authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.error('[Heinfinity Auth] Failed to configure browserLocalPersistence:', err);
});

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export let firestoreConnectionStatus: 'checking' | 'connected' | 'offline' = 'checking';

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    firestoreConnectionStatus = 'connected';
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      firestoreConnectionStatus = 'offline';
      console.error('Please check your Firebase configuration.');
    } else {
      // Permission denied on test/connection confirms live server round-trip
      firestoreConnectionStatus = 'connected';
    }
  }
}

testConnection();
