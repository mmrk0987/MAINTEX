import firestoreRulesRaw from '../../firestore.rules?raw';

export const SYNC_APP_NAME = 'Aegis CMMS';
export const SYNC_APP_SLUG = 'aegis-cmms';
export const SYNC_ADMIN_EMAIL = 'mdmahfuj0987@gmail.com';
export const SYNC_CURRENCY = 'USD';

export const WORKSPACE_BASE_KEY = 'aegis_cmms_workspace_v1';
export const SYNC_STATE_BASE_KEY = 'aegis_cmms_sync_state_v1';

const RULES_VERSION_HEADER_REGEX = /Firestore Security Rules Version:\s*([A-Za-z0-9._-]+)/;
const FALLBACK_RULES_VERSION = '2026-12-27-v6';

export const LATEST_RULES_RAW = firestoreRulesRaw;
export const LATEST_RULES_VERSION =
  firestoreRulesRaw.match(RULES_VERSION_HEADER_REGEX)?.[1]?.slice(0, 64) ||
  FALLBACK_RULES_VERSION;

export const FIRESTORE_READ_LIMIT = 250;
export const FIRESTORE_BATCH_MAX_OPS = 400;

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export const SYNC_COLLECTIONS = [
  'departments',
  'sections',
  'machines',
  'components',
  'spareParts',
  'breakdownLogs',
  'dailyMaintenance',
  'preventiveSchedules',
  'machineHistory',
  'complaints',
  'spareStock',
  'stockIssues',
  'stockReceives',
  'lowStockAlerts',
  'requisitions',
  'approvals',
  'purchaseHistory',
  'activityLogs',
  'documents',
] as const;

export type SyncCollectionName = (typeof SYNC_COLLECTIONS)[number];

export const SYNC_COLLECTION_LABELS: Record<SyncCollectionName, string> = {
  departments: 'Departments',
  sections: 'Plant Sections',
  machines: 'Machines & Engines',
  components: 'Components',
  spareParts: 'Spare Parts Catalog',
  breakdownLogs: 'Breakdown Logs',
  dailyMaintenance: 'Daily Maintenance',
  preventiveSchedules: 'Preventive Schedules',
  machineHistory: 'Machine History',
  complaints: 'Complaints',
  spareStock: 'Spare Stock',
  stockIssues: 'Stock Issues',
  stockReceives: 'Stock Receives',
  lowStockAlerts: 'Low Stock Alerts',
  requisitions: 'Requisitions',
  approvals: 'Approvals',
  purchaseHistory: 'Purchase History',
  activityLogs: 'Activity Logs',
  documents: 'Documents',
};

export interface SyncRecordBase {
  id: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface WorkspaceMeta {
  acknowledgedRulesVersion: string;
  monthlyReportEnabled: boolean;
  monthlyReportEmail: string;
  lastMonthlyReportMonth: string; // YYYY-MM or ''
  lastMonthlyReportSentAt: string | null;
  updatedAt: string;
}

export interface LocalWorkspaceDataset {
  meta: WorkspaceMeta;
  collections: Record<SyncCollectionName, SyncRecordBase[]>;
}

export interface PendingSyncOp {
  key: string; // `${collectionName}:${recordId}`
  collectionName: SyncCollectionName;
  recordId: string;
  kind: 'upsert' | 'delete';
  record?: SyncRecordBase;
  queuedAt: string;
}

export interface SyncOutboxState {
  pendingOps: Record<string, PendingSyncOp>;
  metaDirty: boolean;
  initialMigrationDone: boolean;
  lastSyncedAt: string | null;
}

export interface SyncStatusSnapshot {
  pendingCount: number;
  lastSyncedAt: string | null;
  permissionDeniedPaths: string[];
  offlineFallback: boolean;
  quotaExceeded: boolean;
  quotaMessage: string | null;
  isSyncing: boolean;
}

export interface UpsertResult {
  savedLocallyDueToRules: boolean;
  deniedCollection?: SyncCollectionName;
  queuedOffline?: boolean;
  quotaExceeded?: boolean;
}

export function createDefaultMeta(defaultEmail = ''): WorkspaceMeta {
  return {
    acknowledgedRulesVersion: '',
    monthlyReportEnabled: false,
    monthlyReportEmail: defaultEmail || SYNC_ADMIN_EMAIL,
    lastMonthlyReportMonth: '',
    lastMonthlyReportSentAt: null,
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptyCollections(): Record<SyncCollectionName, SyncRecordBase[]> {
  const cols = {} as Record<SyncCollectionName, SyncRecordBase[]>;
  for (const name of SYNC_COLLECTIONS) {
    cols[name] = [];
  }
  return cols;
}

export function createEmptyDataset(defaultEmail = ''): LocalWorkspaceDataset {
  return {
    meta: createDefaultMeta(defaultEmail),
    collections: createEmptyCollections(),
  };
}

export function createEmptySyncState(): SyncOutboxState {
  return {
    pendingOps: {},
    metaDirty: false,
    initialMigrationDone: false,
    lastSyncedAt: null,
  };
}

export function isValidRecordId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.trim().length >= 1 &&
    id.trim().length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(id.trim())
  );
}

export function sanitizeRecordId(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  return cleaned;
}

export function isVerifiedAdminEmail(user?: { email?: string | null; emailVerified?: boolean } | null): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return user.email.trim().toLowerCase() === SYNC_ADMIN_EMAIL.toLowerCase();
}

export function countTotalRecords(dataset: LocalWorkspaceDataset): number {
  return SYNC_COLLECTIONS.reduce((sum, name) => sum + (dataset.collections[name]?.length || 0), 0);
}
