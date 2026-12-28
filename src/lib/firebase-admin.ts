import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

export const configuredProjectId = (
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  ''
).trim();

const primaryApp = configuredProjectId
  ? getApps().find((a) => a.name === '[DEFAULT]') ||
    initializeApp({
      projectId: configuredProjectId,
    })
  : null;

export const adminAuth: Auth | null = primaryApp ? getAuth(primaryApp) : null;

export function getAdminAuthForProject(projectId: string): Auth | null {
  if (configuredProjectId) {
    return adminAuth;
  }
  const cleanId = (projectId || '').trim();
  if (!cleanId) {
    return adminAuth;
  }
  const appName = `project-${cleanId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) {
    return getAuth(existing);
  }
  const secondaryApp = initializeApp({ projectId: cleanId }, appName);
  return getAuth(secondaryApp);
}
