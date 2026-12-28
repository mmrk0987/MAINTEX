import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
  ...(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim()
    ? { measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID.trim() }
    : {}),
};

export const firestoreDatabaseId = (
  import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || ''
).trim();

const requiredEnvEntries: Array<[string, string]> = [
  ['VITE_FIREBASE_API_KEY', firebaseConfig.apiKey],
  ['VITE_FIREBASE_AUTH_DOMAIN', firebaseConfig.authDomain],
  ['VITE_FIREBASE_PROJECT_ID', firebaseConfig.projectId],
  ['VITE_FIREBASE_APP_ID', firebaseConfig.appId],
];

export const missingFirebaseEnvVars = requiredEnvEntries
  .filter(([, value]) => !value)
  .map(([key]) => key);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (isFirebaseConfigured) {
  appInstance = initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  const resolvedDbId =
    firestoreDatabaseId && firestoreDatabaseId !== '(default)'
      ? firestoreDatabaseId
      : undefined;
  try {
    // Auto-detect long-polling so Firestore stays reachable inside iframes, proxies,
    // mobile networks, and browsers where WebChannel streaming stalls for 10s+.
    dbInstance = initializeFirestore(
      appInstance,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      resolvedDbId
    );
  } catch {
    dbInstance = resolvedDbId
      ? getFirestore(appInstance, resolvedDbId)
      : getFirestore(appInstance);
  }
} else {
  console.warn(
    `Firebase is not configured. Missing environment variables: ${missingFirebaseEnvVars.join(', ')}`
  );
}

export const app = appInstance as FirebaseApp;
export const auth = authInstance as Auth;
export const db = dbInstance as Firestore;
export const googleAuthProvider = new GoogleAuthProvider();

// Always show the Google account selector so users on phone/desktop can pick from multiple Gmail accounts
googleAuthProvider.setCustomParameters({
  prompt: 'select_account',
});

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

export function isOfflineOrUnavailableError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('backend didn\'t respond') ||
    msg.includes('failed to fetch') ||
    msg.includes('network error')
  );
}

export async function retryFirestoreNetwork(): Promise<void> {
  if (!isFirebaseConfigured || !db) return;
  try {
    await enableNetwork(db);
  } catch {
    // Ignore enableNetwork errors when already enabled or browser is offline
  }
}

export function formatFirestoreErrorForUi(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'Unknown Firestore error');
  const activeDb = firestoreDatabaseId || '(default)';
  const activeProject = firebaseConfig.projectId || 'your Firebase project';
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error && parsed?.operationType) {
      const target = parsed.path ? ` (${parsed.path})` : '';
      const base = `Firestore ${String(parsed.operationType).toUpperCase()}${target}: ${parsed.error}`;
      const lower = String(parsed.error).toLowerCase();
      if (lower.includes('insufficient permissions')) {
        return `${base} — Publish firestore.rules to project "${activeProject}" database "${activeDb}" in Firebase Console.`;
      }
      if (
        lower.includes('client is offline') ||
        lower.includes('could not reach cloud firestore') ||
        lower.includes('unavailable')
      ) {
        return `Firestore ${String(parsed.operationType).toUpperCase()}${target}: Could not reach database "${activeDb}" in project "${activeProject}". Check your internet connection, disable blockers/VPN filtering firestore.googleapis.com, confirm database "${activeDb}" exists, and click Retry.`;
      }
      return base;
    }
  } catch {
    // Not JSON-wrapped
  }
  if (isOfflineOrUnavailableError(raw)) {
    return `Could not reach Firestore database "${activeDb}" in project "${activeProject}". Check your internet connection, disable blockers/VPN filtering firestore.googleapis.com, confirm database "${activeDb}" exists, and click Retry.`;
  }
  return raw;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', errInfo);
  throw new Error(JSON.stringify(errInfo));
}

let connectionTestRunning = false;

export async function testFirestoreConnection(): Promise<boolean> {
  if (!isFirebaseConfigured || !db || connectionTestRunning) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  connectionTestRunning = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isOfflineOrUnavailableError(error)) {
      const activeDb = firestoreDatabaseId || '(default)';
      const activeProject = firebaseConfig.projectId || '(unset)';
      console.warn(
        `Firestore connection unavailable for project "${activeProject}" database "${activeDb}". Will retry with auto-detected long-polling.`
      );
      await retryFirestoreNetwork();
      return false;
    }
    return true;
  } finally {
    connectionTestRunning = false;
  }
}

let inMemoryAccessToken: string | null = null;
let inMemoryAccessTokenUserEmail: string | null = null;

export function setInMemoryAccessToken(token: string | null, email?: string | null) {
  inMemoryAccessToken = token;
  inMemoryAccessTokenUserEmail = email || null;
}

export function getInMemoryAccessToken(): { token: string | null; email: string | null } {
  return {
    token: inMemoryAccessToken,
    email: inMemoryAccessTokenUserEmail,
  };
}
