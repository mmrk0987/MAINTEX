import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, firebaseConfig, firestoreDatabaseId, isFirebaseConfigured } from './firebase.ts';
import { buildSeedPlantState } from './clientFallbackStore.ts';
import {
  FIRESTORE_BATCH_MAX_OPS,
  FIRESTORE_READ_LIMIT,
  LATEST_RULES_VERSION,
  LocalWorkspaceDataset,
  PendingSyncOp,
  SYNC_ADMIN_EMAIL,
  SYNC_APP_SLUG,
  SYNC_COLLECTIONS,
  SyncCollectionName,
  SyncOutboxState,
  SyncRecordBase,
  SyncStatusSnapshot,
  SYNC_STATE_BASE_KEY,
  UpsertResult,
  WORKSPACE_BASE_KEY,
  WorkspaceMeta,
  createDefaultMeta,
  createEmptyCollections,
  createEmptyDataset,
  createEmptySyncState,
  isValidRecordId,
  sanitizeRecordId,
} from './syncConfig.ts';
import type { PlantStateData } from '../types.ts';

// ---------------------------------------------------------------------------
// Storage Key & Sanitization Helpers
// ---------------------------------------------------------------------------
function getWorkspaceKey(uid?: string | null): string {
  return uid ? `${WORKSPACE_BASE_KEY}_uid_${uid}` : WORKSPACE_BASE_KEY;
}

function getSyncStateKey(uid?: string | null): string {
  return uid ? `${SYNC_STATE_BASE_KEY}_uid_${uid}` : SYNC_STATE_BASE_KEY;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (value === undefined) {
    return undefined as T;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      result[k] = stripUndefinedDeep(v);
    }
  }
  return result as T;
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

function isQuotaExceededError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  return code === 'resource-exhausted' || msg.includes('quota exceeded') || msg.includes('resource-exhausted');
}

function formatQuotaMessage(): string {
  const project = firebaseConfig.projectId || 'your-project';
  const dbId = firestoreDatabaseId || '(default)';
  return `Firestore daily free-tier quota exceeded. Your changes remain safely stored locally and will sync once quota resets (midnight Pacific). Upgrade or inspect usage: https://console.firebase.google.com/project/${project}/firestore/databases/${dbId}/data`;
}

function getEffectiveUid(uid?: string | null): string | null {
  if (uid && !uid.startsWith('domain-uid-')) return uid;
  return null;
}

function canCallCloudFirestore(uid?: string | null): boolean {
  const validUid = getEffectiveUid(uid);
  return Boolean(
    isFirebaseConfigured &&
      db &&
      validUid &&
      auth?.currentUser &&
      auth.currentUser.uid === validUid &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
  );
}

function normalizeIso(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim().length >= 10) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

function isStrictlyNewer(isoA: string | undefined, isoB: string | undefined): boolean {
  if (!isoA) return false;
  if (!isoB) return true;
  const a = Date.parse(isoA);
  const b = Date.parse(isoB);
  if (Number.isNaN(a)) return false;
  if (Number.isNaN(b)) return true;
  return a > b;
}

function normalizeMeta(raw: unknown, defaultEmail = ''): WorkspaceMeta {
  const base = createDefaultMeta(defaultEmail);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const monthRaw = typeof obj.lastMonthlyReportMonth === 'string' ? obj.lastMonthlyReportMonth.trim() : '';
  return {
    acknowledgedRulesVersion:
      typeof obj.acknowledgedRulesVersion === 'string' ? obj.acknowledgedRulesVersion.slice(0, 64) : '',
    monthlyReportEnabled: Boolean(obj.monthlyReportEnabled),
    monthlyReportEmail:
      typeof obj.monthlyReportEmail === 'string' && obj.monthlyReportEmail.trim()
        ? obj.monthlyReportEmail.trim().slice(0, 200)
        : base.monthlyReportEmail,
    lastMonthlyReportMonth: /^\d{4}-\d{2}$/.test(monthRaw) ? monthRaw : '',
    lastMonthlyReportSentAt:
      typeof obj.lastMonthlyReportSentAt === 'string' && obj.lastMonthlyReportSentAt.trim()
        ? obj.lastMonthlyReportSentAt.trim().slice(0, 64)
        : null,
    updatedAt: normalizeIso(obj.updatedAt),
  };
}

function normalizeDateOnlyIfPresent(record: Record<string, unknown>, field: string) {
  const v = record[field];
  if (typeof v === 'string' && v.trim()) {
    const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) {
      record[field] = m[1];
    } else {
      delete record[field];
    }
  }
}

function normalizeRecord(raw: unknown, fallbackPrefix = 'rec'): SyncRecordBase | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const copy = stripUndefinedDeep({ ...(raw as Record<string, unknown>) });
  const rawId = copy.id;
  let id = '';
  if (typeof rawId === 'string') {
    id = sanitizeRecordId(rawId);
  } else if (typeof rawId === 'number' && Number.isFinite(rawId)) {
    id = sanitizeRecordId(`${fallbackPrefix}-${rawId}`);
  }
  if (!id || !isValidRecordId(id)) return null;
  copy.id = id;
  copy.updatedAt = normalizeIso(copy.updatedAt);

  normalizeDateOnlyIfPresent(copy, 'installedDate');
  normalizeDateOnlyIfPresent(copy, 'eventDate');
  normalizeDateOnlyIfPresent(copy, 'nextDueDate');
  normalizeDateOnlyIfPresent(copy, 'lastReplacedAt');
  normalizeDateOnlyIfPresent(copy, 'orderDate');
  normalizeDateOnlyIfPresent(copy, 'uploadedAt');

  return copy as SyncRecordBase;
}

// ---------------------------------------------------------------------------
// LocalStorage Mirror & Outbox Read/Write
// ---------------------------------------------------------------------------
export function readLocalDataset(uid?: string | null): LocalWorkspaceDataset {
  const key = getWorkspaceKey(getEffectiveUid(uid));
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return createEmptyDataset();
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceDataset>;
    const cols = createEmptyCollections();
    if (parsed?.collections && typeof parsed.collections === 'object') {
      for (const name of SYNC_COLLECTIONS) {
        const list = (parsed.collections as Record<string, unknown>)[name];
        if (Array.isArray(list)) {
          cols[name] = list
            .map((item) => normalizeRecord(item, name))
            .filter((item): item is SyncRecordBase => item !== null);
        }
      }
    }
    return {
      meta: normalizeMeta(parsed?.meta),
      collections: cols,
    };
  } catch {
    return createEmptyDataset();
  }
}

export function writeLocalDataset(dataset: LocalWorkspaceDataset, uid?: string | null): void {
  const key = getWorkspaceKey(getEffectiveUid(uid));
  try {
    localStorage.setItem(key, JSON.stringify(stripUndefinedDeep(dataset)));
  } catch (err) {
    console.warn('Unable to write local workspace mirror:', err);
  }
}

export function readSyncState(uid?: string | null): SyncOutboxState {
  const key = getSyncStateKey(getEffectiveUid(uid));
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return createEmptySyncState();
    const parsed = JSON.parse(raw) as Partial<SyncOutboxState>;
    return {
      pendingOps:
        parsed?.pendingOps && typeof parsed.pendingOps === 'object' ? parsed.pendingOps : {},
      metaDirty: Boolean(parsed?.metaDirty),
      initialMigrationDone: Boolean(parsed?.initialMigrationDone),
      lastSyncedAt: typeof parsed?.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return createEmptySyncState();
  }
}

export function writeSyncState(state: SyncOutboxState, uid?: string | null): void {
  const key = getSyncStateKey(getEffectiveUid(uid));
  try {
    localStorage.setItem(key, JSON.stringify(stripUndefinedDeep(state)));
  } catch (err) {
    console.warn('Unable to write local sync outbox:', err);
  }
}

export function getPendingCount(state: SyncOutboxState): number {
  return Object.keys(state.pendingOps).length + (state.metaDirty ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Seed / Blueprint Converter (from existing Aegis CMMS PlantStateData)
// ---------------------------------------------------------------------------
export function convertPlantStateToCollections(
  plantState: Partial<PlantStateData>
): Record<SyncCollectionName, SyncRecordBase[]> {
  const out = createEmptyCollections();
  const nowIso = new Date().toISOString();
  for (const name of SYNC_COLLECTIONS) {
    const rawArr = (plantState as Record<string, unknown>)[name];
    if (!Array.isArray(rawArr)) continue;
    const seen = new Set<string>();
    for (const item of rawArr) {
      if (!item || typeof item !== 'object') continue;
      const obj = { ...(item as Record<string, unknown>) };
      if (!obj.updatedAt) {
        obj.updatedAt =
          typeof obj.createdAt === 'string'
            ? obj.createdAt
            : typeof obj.lastSyncedAt === 'string'
            ? obj.lastSyncedAt
            : nowIso;
      }
      const normalized = normalizeRecord(obj, name);
      if (normalized && !seen.has(normalized.id)) {
        seen.add(normalized.id);
        out[name].push(normalized);
      }
    }
  }
  return out;
}

export function buildBlueprintSeedCollections(): Record<SyncCollectionName, SyncRecordBase[]> {
  const seed = buildSeedPlantState(
    'AEGIS-BLUEPRINT-01',
    'Aegis Reference Power & Process Plant',
    'Industrial Zone Alpha',
    'Power Generation'
  );
  return convertPlantStateToCollections(seed);
}

// ---------------------------------------------------------------------------
// Core Operations: upsertRecord, removeRecord, saveMeta
// ---------------------------------------------------------------------------
export async function upsertRecord(
  uid: string | null | undefined,
  collectionName: SyncCollectionName,
  rawRecord: Record<string, unknown>
): Promise<{
  dataset: LocalWorkspaceDataset;
  syncState: SyncOutboxState;
  result: UpsertResult;
}> {
  const effectiveUid = getEffectiveUid(uid);
  const nowIso = new Date().toISOString();
  const normalized = normalizeRecord({ ...rawRecord, updatedAt: nowIso }, collectionName);
  if (!normalized) {
    throw new Error(`Invalid record ID for collection "${collectionName}".`);
  }

  const dataset = readLocalDataset(effectiveUid);
  const list = dataset.collections[collectionName] || [];
  const idx = list.findIndex((item) => item.id === normalized.id);
  if (idx >= 0) {
    list[idx] = normalized;
  } else {
    list.unshift(normalized);
  }
  dataset.collections[collectionName] = list;
  writeLocalDataset(dataset, effectiveUid);

  const syncState = readSyncState(effectiveUid);
  const opKey = `${collectionName}:${normalized.id}`;
  syncState.pendingOps[opKey] = {
    key: opKey,
    collectionName,
    recordId: normalized.id,
    kind: 'upsert',
    record: normalized,
    queuedAt: nowIso,
  };
  writeSyncState(syncState, effectiveUid);

  if (!canCallCloudFirestore(effectiveUid)) {
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false, queuedOffline: true },
    };
  }

  try {
    const ref = doc(db, 'users', effectiveUid!, collectionName, normalized.id);
    await setDoc(ref, stripUndefinedDeep(normalized));
    delete syncState.pendingOps[opKey];
    syncState.lastSyncedAt = new Date().toISOString();
    writeSyncState(syncState, effectiveUid);
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false },
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn(`Firestore permission-denied on ${collectionName}/${normalized.id}; kept queued locally.`);
      return {
        dataset,
        syncState,
        result: { savedLocallyDueToRules: true, deniedCollection: collectionName },
      };
    }
    if (isQuotaExceededError(err)) {
      console.warn('Firestore quota exceeded during upsertRecord; kept queued locally.');
      return {
        dataset,
        syncState,
        result: { savedLocallyDueToRules: false, queuedOffline: true, quotaExceeded: true },
      };
    }
    console.warn(`Offline/transient error writing ${collectionName}/${normalized.id}; queued in pendingOps.`, err);
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false, queuedOffline: true },
    };
  }
}

export async function removeRecord(
  uid: string | null | undefined,
  collectionName: SyncCollectionName,
  recordId: string
): Promise<{
  dataset: LocalWorkspaceDataset;
  syncState: SyncOutboxState;
  result: UpsertResult;
}> {
  const effectiveUid = getEffectiveUid(uid);
  const cleanId = sanitizeRecordId(recordId);
  if (!cleanId) {
    throw new Error(`Invalid record ID "${recordId}" for delete.`);
  }
  const nowIso = new Date().toISOString();

  const dataset = readLocalDataset(effectiveUid);
  dataset.collections[collectionName] = (dataset.collections[collectionName] || []).filter(
    (item) => item.id !== cleanId
  );
  writeLocalDataset(dataset, effectiveUid);

  const syncState = readSyncState(effectiveUid);
  const opKey = `${collectionName}:${cleanId}`;
  syncState.pendingOps[opKey] = {
    key: opKey,
    collectionName,
    recordId: cleanId,
    kind: 'delete',
    queuedAt: nowIso,
  };
  writeSyncState(syncState, effectiveUid);

  if (!canCallCloudFirestore(effectiveUid)) {
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false, queuedOffline: true },
    };
  }

  try {
    const ref = doc(db, 'users', effectiveUid!, collectionName, cleanId);
    await deleteDoc(ref);
    delete syncState.pendingOps[opKey];
    syncState.lastSyncedAt = new Date().toISOString();
    writeSyncState(syncState, effectiveUid);
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false },
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn(`Firestore permission-denied deleting ${collectionName}/${cleanId}; tombstone queued.`);
      return {
        dataset,
        syncState,
        result: { savedLocallyDueToRules: true, deniedCollection: collectionName },
      };
    }
    if (isQuotaExceededError(err)) {
      return {
        dataset,
        syncState,
        result: { savedLocallyDueToRules: false, queuedOffline: true, quotaExceeded: true },
      };
    }
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false, queuedOffline: true },
    };
  }
}

export async function saveWorkspaceMeta(
  uid: string | null | undefined,
  updates: Partial<WorkspaceMeta>
): Promise<{
  dataset: LocalWorkspaceDataset;
  syncState: SyncOutboxState;
  result: UpsertResult;
}> {
  const effectiveUid = getEffectiveUid(uid);
  const nowIso = new Date().toISOString();
  const dataset = readLocalDataset(effectiveUid);
  const nextMeta = normalizeMeta({
    ...dataset.meta,
    ...updates,
    updatedAt: nowIso,
  });
  dataset.meta = nextMeta;
  writeLocalDataset(dataset, effectiveUid);

  const syncState = readSyncState(effectiveUid);
  syncState.metaDirty = true;
  writeSyncState(syncState, effectiveUid);

  if (!canCallCloudFirestore(effectiveUid)) {
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false, queuedOffline: true },
    };
  }

  try {
    const metaRef = doc(db, 'users', effectiveUid!, 'meta', 'workspace');
    await setDoc(metaRef, stripUndefinedDeep(nextMeta));
    syncState.metaDirty = false;
    syncState.lastSyncedAt = new Date().toISOString();
    writeSyncState(syncState, effectiveUid);
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false },
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return {
        dataset,
        syncState,
        result: { savedLocallyDueToRules: true },
      };
    }
    if (isQuotaExceededError(err)) {
      return {
        dataset,
        syncState,
        result: { savedLocallyDueToRules: false, queuedOffline: true, quotaExceeded: true },
      };
    }
    return {
      dataset,
      syncState,
      result: { savedLocallyDueToRules: false, queuedOffline: true },
    };
  }
}

// ---------------------------------------------------------------------------
// Outbox Flush (Grouped by Collection, Max 400 ops per writeBatch)
// ---------------------------------------------------------------------------
export async function flushPendingSync(uid: string | null | undefined): Promise<{
  syncState: SyncOutboxState;
  permissionDeniedPaths: string[];
  offlineFallback: boolean;
  quotaExceeded: boolean;
  quotaMessage: string | null;
  flushedCount: number;
}> {
  const effectiveUid = getEffectiveUid(uid);
  const syncState = readSyncState(effectiveUid);
  const permissionDeniedPaths = new Set<string>();
  let quotaExceeded = false;
  let quotaMessage: string | null = null;
  let flushedCount = 0;

  if (!canCallCloudFirestore(effectiveUid)) {
    return {
      syncState,
      permissionDeniedPaths: [],
      offlineFallback: true,
      quotaExceeded: false,
      quotaMessage: null,
      flushedCount: 0,
    };
  }

  // 1. Flush meta/workspace first if dirty
  if (syncState.metaDirty) {
    const dataset = readLocalDataset(effectiveUid);
    try {
      const metaRef = doc(db, 'users', effectiveUid!, 'meta', 'workspace');
      await setDoc(metaRef, stripUndefinedDeep(dataset.meta));
      syncState.metaDirty = false;
      flushedCount += 1;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        permissionDeniedPaths.add(`users/${effectiveUid}/meta/workspace`);
      } else if (isQuotaExceededError(err)) {
        quotaExceeded = true;
        quotaMessage = formatQuotaMessage();
      } else {
        writeSyncState(syncState, effectiveUid);
        return {
          syncState,
          permissionDeniedPaths: Array.from(permissionDeniedPaths),
          offlineFallback: true,
          quotaExceeded,
          quotaMessage,
          flushedCount,
        };
      }
    }
  }

  // 2. Group pendingOps by collection so one blocked collection never blocks others
  const byCollection = new Map<SyncCollectionName, PendingSyncOp[]>();
  for (const op of Object.values(syncState.pendingOps)) {
    const list = byCollection.get(op.collectionName) || [];
    list.push(op);
    byCollection.set(op.collectionName, list);
  }

  for (const [collectionName, ops] of byCollection.entries()) {
    for (let i = 0; i < ops.length; i += FIRESTORE_BATCH_MAX_OPS) {
      const chunk = ops.slice(i, i + FIRESTORE_BATCH_MAX_OPS);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'users', effectiveUid!, collectionName, op.recordId);
        if (op.kind === 'delete') {
          batch.delete(ref);
        } else if (op.record) {
          batch.set(ref, stripUndefinedDeep(op.record));
        }
      }

      try {
        await batch.commit();
        for (const op of chunk) {
          delete syncState.pendingOps[op.key];
          flushedCount += 1;
        }
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          permissionDeniedPaths.add(`users/${effectiveUid}/${collectionName}`);
          // Skip remaining chunks for this blocked collection, continue other collections
          break;
        }
        if (isQuotaExceededError(err)) {
          quotaExceeded = true;
          quotaMessage = formatQuotaMessage();
          writeSyncState(syncState, effectiveUid);
          return {
            syncState,
            permissionDeniedPaths: Array.from(permissionDeniedPaths),
            offlineFallback: false,
            quotaExceeded,
            quotaMessage,
            flushedCount,
          };
        }
        // Network/transient error: stop further writes cleanly without losing queue
        writeSyncState(syncState, effectiveUid);
        return {
          syncState,
          permissionDeniedPaths: Array.from(permissionDeniedPaths),
          offlineFallback: true,
          quotaExceeded,
          quotaMessage,
          flushedCount,
        };
      }
    }
  }

  if (flushedCount > 0 || (getPendingCount(syncState) === 0 && permissionDeniedPaths.size === 0)) {
    syncState.lastSyncedAt = new Date().toISOString();
  }
  writeSyncState(syncState, effectiveUid);

  return {
    syncState,
    permissionDeniedPaths: Array.from(permissionDeniedPaths),
    offlineFallback: false,
    quotaExceeded,
    quotaMessage,
    flushedCount,
  };
}

// ---------------------------------------------------------------------------
// Guest-to-Account Migration
// ---------------------------------------------------------------------------
export function absorbGuestDataIntoAccount(uid: string): {
  mergedRecords: number;
  mergedDeletes: number;
} {
  const effectiveUid = getEffectiveUid(uid);
  if (!effectiveUid) return { mergedRecords: 0, mergedDeletes: 0 };

  const guestKey = getWorkspaceKey(null);
  const guestSyncKey = getSyncStateKey(null);
  const hasGuestWorkspace = Boolean(localStorage.getItem(guestKey));
  const hasGuestSync = Boolean(localStorage.getItem(guestSyncKey));
  if (!hasGuestWorkspace && !hasGuestSync) {
    return { mergedRecords: 0, mergedDeletes: 0 };
  }

  const guestDataset = readLocalDataset(null);
  const guestSync = readSyncState(null);
  const accountDataset = readLocalDataset(effectiveUid);
  const accountSync = readSyncState(effectiveUid);

  let mergedRecords = 0;
  let mergedDeletes = 0;
  const nowIso = new Date().toISOString();

  // Merge guest delete tombstones if newer than existing account items
  for (const op of Object.values(guestSync.pendingOps)) {
    if (op.kind !== 'delete') continue;
    const list = accountDataset.collections[op.collectionName] || [];
    const existing = list.find((r) => r.id === op.recordId);
    if (!existing || isStrictlyNewer(op.queuedAt, existing.updatedAt)) {
      accountDataset.collections[op.collectionName] = list.filter((r) => r.id !== op.recordId);
      accountSync.pendingOps[op.key] = {
        ...op,
        queuedAt: op.queuedAt || nowIso,
      };
      mergedDeletes += 1;
    }
  }

  // Merge guest records into account local mirror & queue for sync
  for (const collectionName of SYNC_COLLECTIONS) {
    const guestItems = guestDataset.collections[collectionName] || [];
    if (guestItems.length === 0) continue;
    const accountMap = new Map<string, SyncRecordBase>();
    for (const item of accountDataset.collections[collectionName] || []) {
      accountMap.set(item.id, item);
    }

    for (const guestItem of guestItems) {
      const opKey = `${collectionName}:${guestItem.id}`;
      // Respect newer account delete tombstone
      const existingDelete = accountSync.pendingOps[opKey];
      if (existingDelete?.kind === 'delete' && isStrictlyNewer(existingDelete.queuedAt, guestItem.updatedAt)) {
        continue;
      }

      const existingAcc = accountMap.get(guestItem.id);
      if (!existingAcc || isStrictlyNewer(guestItem.updatedAt, existingAcc.updatedAt)) {
        accountMap.set(guestItem.id, guestItem);
        accountSync.pendingOps[opKey] = {
          key: opKey,
          collectionName,
          recordId: guestItem.id,
          kind: 'upsert',
          record: guestItem,
          queuedAt: nowIso,
        };
        mergedRecords += 1;
      }
    }

    accountDataset.collections[collectionName] = Array.from(accountMap.values());
  }

  // Merge guest meta preferences if newer
  if (
    isStrictlyNewer(guestDataset.meta.updatedAt, accountDataset.meta.updatedAt) &&
    (guestDataset.meta.acknowledgedRulesVersion || guestDataset.meta.monthlyReportEnabled)
  ) {
    accountDataset.meta = normalizeMeta({
      ...accountDataset.meta,
      ...guestDataset.meta,
      updatedAt: nowIso,
    });
    accountSync.metaDirty = true;
  }

  writeLocalDataset(accountDataset, effectiveUid);
  writeSyncState(accountSync, effectiveUid);

  // Clear guest localStorage keys once merged so they don't re-merge later
  try {
    localStorage.removeItem(guestKey);
    localStorage.removeItem(guestSyncKey);
  } catch {
    // ignore
  }

  return { mergedRecords, mergedDeletes };
}

// ---------------------------------------------------------------------------
// Load & Reconcile Cloud vs Local Dataset
// ---------------------------------------------------------------------------
export async function loadDatasetWithStatus(uid?: string | null): Promise<{
  dataset: LocalWorkspaceDataset;
  status: SyncStatusSnapshot;
}> {
  const effectiveUid = getEffectiveUid(uid);

  if (effectiveUid) {
    absorbGuestDataIntoAccount(effectiveUid);
  }

  const localDataset = readLocalDataset(effectiveUid);
  const syncState = readSyncState(effectiveUid);
  const permissionDeniedPaths = new Set<string>();
  let quotaExceeded = false;
  let quotaMessage: string | null = null;
  let offlineFallback = false;

  if (!canCallCloudFirestore(effectiveUid)) {
    return {
      dataset: localDataset,
      status: {
        pendingCount: getPendingCount(syncState),
        lastSyncedAt: syncState.lastSyncedAt,
        permissionDeniedPaths: [],
        offlineFallback: true,
        quotaExceeded: false,
        quotaMessage: null,
        isSyncing: false,
      },
    };
  }

  // 1. Read meta/workspace
  try {
    const metaSnap = await getDoc(doc(db, 'users', effectiveUid!, 'meta', 'workspace'));
    if (metaSnap.exists()) {
      const cloudMeta = normalizeMeta(metaSnap.data());
      if (!syncState.metaDirty && isStrictlyNewer(cloudMeta.updatedAt, localDataset.meta.updatedAt)) {
        localDataset.meta = cloudMeta;
      } else if (isStrictlyNewer(localDataset.meta.updatedAt, cloudMeta.updatedAt) || syncState.metaDirty) {
        syncState.metaDirty = true;
      }
    } else if (
      localDataset.meta.acknowledgedRulesVersion ||
      localDataset.meta.monthlyReportEnabled ||
      syncState.metaDirty
    ) {
      syncState.metaDirty = true;
    }
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      permissionDeniedPaths.add(`users/${effectiveUid}/meta/workspace`);
    } else if (isQuotaExceededError(err)) {
      quotaExceeded = true;
      quotaMessage = formatQuotaMessage();
    } else {
      offlineFallback = true;
    }
  }

  // 2. Reconcile each collection with bounded limit(250) reads in parallel batches
  if (!offlineFallback && !quotaExceeded) {
    const nowIso = new Date().toISOString();
    const fetchResults = await Promise.all(
      SYNC_COLLECTIONS.map(async (collectionName) => {
        const cloudMap = new Map<string, SyncRecordBase>();
        try {
          const q = query(
            collection(db, 'users', effectiveUid!, collectionName),
            limit(FIRESTORE_READ_LIMIT)
          );
          const snap = await getDocs(q);
          snap.forEach((docSnap) => {
            const normalized = normalizeRecord(
              { id: docSnap.id, ...docSnap.data() },
              collectionName
            );
            if (normalized) {
              cloudMap.set(normalized.id, normalized);
            }
          });
          return { collectionName, cloudMap, error: null as unknown };
        } catch (err) {
          return { collectionName, cloudMap, error: err };
        }
      })
    );

    for (const { collectionName, cloudMap, error } of fetchResults) {
      if (error) {
        if (isPermissionDeniedError(error)) {
          permissionDeniedPaths.add(`users/${effectiveUid}/${collectionName}`);
          continue;
        }
        if (isQuotaExceededError(error)) {
          quotaExceeded = true;
          quotaMessage = formatQuotaMessage();
          break;
        }
        offlineFallback = true;
        break;
      }

      const localMap = new Map<string, SyncRecordBase>();
      for (const localItem of localDataset.collections[collectionName] || []) {
        localMap.set(localItem.id, localItem);
      }

      const merged = new Map<string, SyncRecordBase>();

      // Reconcile cloud items against local items and tombstones
      for (const [recordId, cloudItem] of cloudMap.entries()) {
        const opKey = `${collectionName}:${recordId}`;
        const pendingOp = syncState.pendingOps[opKey];

        // Omit cloud items that have a local delete tombstone pending
        if (pendingOp?.kind === 'delete') {
          continue;
        }

        const localItem = localMap.get(recordId);
        if (!localItem) {
          merged.set(recordId, cloudItem);
          continue;
        }

        if (isStrictlyNewer(cloudItem.updatedAt, localItem.updatedAt)) {
          // Cloud is strictly newer: accept cloud copy and clear stale local upsert
          merged.set(recordId, cloudItem);
          if (pendingOp?.kind === 'upsert') {
            delete syncState.pendingOps[opKey];
          }
        } else if (isStrictlyNewer(localItem.updatedAt, cloudItem.updatedAt)) {
          // Local is strictly newer: keep local and ensure queued for upload
          merged.set(recordId, localItem);
          syncState.pendingOps[opKey] = {
            key: opKey,
            collectionName,
            recordId,
            kind: 'upsert',
            record: localItem,
            queuedAt: pendingOp?.queuedAt || nowIso,
          };
        } else {
          // Equal timestamps
          merged.set(recordId, localItem);
          if (pendingOp?.kind === 'upsert') {
            // Keep if queued explicitly; otherwise already matched
          }
        }
      }

      // Check local-only items not present in cloud
      for (const [recordId, localItem] of localMap.entries()) {
        if (cloudMap.has(recordId)) continue;
        const opKey = `${collectionName}:${recordId}`;
        const pendingOp = syncState.pendingOps[opKey];
        if (pendingOp?.kind === 'delete') continue;

        merged.set(recordId, localItem);
        if (pendingOp?.kind === 'upsert' || !syncState.initialMigrationDone) {
          syncState.pendingOps[opKey] = {
            key: opKey,
            collectionName,
            recordId,
            kind: 'upsert',
            record: localItem,
            queuedAt: pendingOp?.queuedAt || nowIso,
          };
        }
      }

      // Clean up delete tombstones once the document is gone from Firestore
      for (const op of Object.values(syncState.pendingOps)) {
        if (op.collectionName === collectionName && op.kind === 'delete' && !cloudMap.has(op.recordId)) {
          delete syncState.pendingOps[op.key];
        }
      }

      localDataset.collections[collectionName] = Array.from(merged.values());
    }
  }

  if (!offlineFallback && !quotaExceeded && permissionDeniedPaths.size === 0) {
    syncState.initialMigrationDone = true;
  }

  writeLocalDataset(localDataset, effectiveUid);
  writeSyncState(syncState, effectiveUid);

  // Immediately flush any remaining queued ops
  let flushDenied: string[] = [];
  if (!offlineFallback && !quotaExceeded && getPendingCount(syncState) > 0) {
    const flushed = await flushPendingSync(effectiveUid);
    flushDenied = flushed.permissionDeniedPaths;
    offlineFallback = flushed.offlineFallback;
    if (flushed.quotaExceeded) {
      quotaExceeded = true;
      quotaMessage = flushed.quotaMessage;
    }
    const afterSync = flushed.syncState;
    for (const p of flushDenied) permissionDeniedPaths.add(p);
    return {
      dataset: localDataset,
      status: {
        pendingCount: getPendingCount(afterSync),
        lastSyncedAt: afterSync.lastSyncedAt,
        permissionDeniedPaths: Array.from(permissionDeniedPaths),
        offlineFallback,
        quotaExceeded,
        quotaMessage,
        isSyncing: false,
      },
    };
  }

  return {
    dataset: localDataset,
    status: {
      pendingCount: getPendingCount(syncState),
      lastSyncedAt: syncState.lastSyncedAt,
      permissionDeniedPaths: Array.from(permissionDeniedPaths),
      offlineFallback,
      quotaExceeded,
      quotaMessage,
      isSyncing: false,
    },
  };
}

// ---------------------------------------------------------------------------
// Backup, Restore, Seed Import, & Clear Controls
// ---------------------------------------------------------------------------
export async function importBlueprintSeed(
  uid?: string | null,
  customCollections?: Record<SyncCollectionName, SyncRecordBase[]>
): Promise<{
  dataset: LocalWorkspaceDataset;
  importedCount: number;
  flushResult: Awaited<ReturnType<typeof flushPendingSync>>;
}> {
  const effectiveUid = getEffectiveUid(uid);
  const seedCols = customCollections || buildBlueprintSeedCollections();
  const dataset = readLocalDataset(effectiveUid);
  const syncState = readSyncState(effectiveUid);
  const nowIso = new Date().toISOString();
  let importedCount = 0;

  for (const name of SYNC_COLLECTIONS) {
    const incoming = seedCols[name] || [];
    const map = new Map<string, SyncRecordBase>();
    for (const existingItem of dataset.collections[name] || []) {
      map.set(existingItem.id, existingItem);
    }
    for (const item of incoming) {
      const normalized = normalizeRecord({ ...item, updatedAt: nowIso }, name);
      if (!normalized) continue;
      map.set(normalized.id, normalized);
      const opKey = `${name}:${normalized.id}`;
      syncState.pendingOps[opKey] = {
        key: opKey,
        collectionName: name,
        recordId: normalized.id,
        kind: 'upsert',
        record: normalized,
        queuedAt: nowIso,
      };
      importedCount += 1;
    }
    dataset.collections[name] = Array.from(map.values());
  }

  writeLocalDataset(dataset, effectiveUid);
  writeSyncState(syncState, effectiveUid);
  const flushResult = await flushPendingSync(effectiveUid);

  return { dataset, importedCount, flushResult };
}

export function exportBackupJsonFile(dataset: LocalWorkspaceDataset): string {
  const today = new Date().toISOString().slice(0, 10);
  const filename = `${SYNC_APP_SLUG}-backup-${today}.json`;
  const payload = {
    app: SYNC_APP_SLUG,
    exportedAt: new Date().toISOString(),
    rulesVersion: LATEST_RULES_VERSION,
    meta: dataset.meta,
    collections: dataset.collections,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export async function restoreBackupJsonText(
  uid: string | null | undefined,
  rawJsonText: string
): Promise<{
  dataset: LocalWorkspaceDataset;
  restoredCount: number;
  flushResult: Awaited<ReturnType<typeof flushPendingSync>>;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    throw new Error('Invalid JSON file. Please upload a valid Aegis CMMS backup (.json) file.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup root must be a JSON object containing "meta" and "collections".');
  }

  const root = parsed as Record<string, unknown>;
  const rawCollections =
    root.collections && typeof root.collections === 'object' && !Array.isArray(root.collections)
      ? (root.collections as Record<string, unknown>)
      : root;

  const normalizedCols = createEmptyCollections();
  const nowIso = new Date().toISOString();
  let restoredCount = 0;

  for (const name of SYNC_COLLECTIONS) {
    const rawList = rawCollections[name];
    if (rawList === undefined) continue;
    if (!Array.isArray(rawList)) {
      throw new Error(`Invalid backup format: collection "${name}" must be an array.`);
    }

    const validatedList: SyncRecordBase[] = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const entry = rawList[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error(`Invalid record at "${name}[${i}]": expected an object with a non-empty string "id".`);
      }
      const rawId = (entry as Record<string, unknown>).id;
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new Error(
          `Restore rejected: record at "${name}[${i}]" is missing a valid non-empty string "id".`
        );
      }
      const safeRecord = normalizeRecord({ ...(entry as Record<string, unknown>), updatedAt: nowIso }, name);
      if (!safeRecord) {
        throw new Error(
          `Restore rejected: record ID "${rawId}" in "${name}[${i}]" contains invalid characters (use letters, numbers, "-" or "_").`
        );
      }
      validatedList.push(safeRecord);
      restoredCount += 1;
    }
    normalizedCols[name] = validatedList;
  }

  const effectiveUid = getEffectiveUid(uid);
  const nextMeta = normalizeMeta(root.meta, SYNC_ADMIN_EMAIL);
  nextMeta.updatedAt = nowIso;

  const dataset: LocalWorkspaceDataset = {
    meta: nextMeta,
    collections: normalizedCols,
  };
  writeLocalDataset(dataset, effectiveUid);

  const syncState = readSyncState(effectiveUid);
  syncState.metaDirty = true;
  for (const name of SYNC_COLLECTIONS) {
    for (const rec of normalizedCols[name]) {
      const opKey = `${name}:${rec.id}`;
      syncState.pendingOps[opKey] = {
        key: opKey,
        collectionName: name,
        recordId: rec.id,
        kind: 'upsert',
        record: rec,
        queuedAt: nowIso,
      };
    }
  }
  writeSyncState(syncState, effectiveUid);
  const flushResult = await flushPendingSync(effectiveUid);

  return { dataset, restoredCount, flushResult };
}

export async function clearWorkspaceData(uid?: string | null): Promise<{
  dataset: LocalWorkspaceDataset;
  queuedDeletes: number;
  flushResult: Awaited<ReturnType<typeof flushPendingSync>>;
}> {
  const effectiveUid = getEffectiveUid(uid);
  const existing = readLocalDataset(effectiveUid);
  const syncState = readSyncState(effectiveUid);
  const nowIso = new Date().toISOString();
  let queuedDeletes = 0;

  for (const name of SYNC_COLLECTIONS) {
    for (const item of existing.collections[name] || []) {
      const opKey = `${name}:${item.id}`;
      syncState.pendingOps[opKey] = {
        key: opKey,
        collectionName: name,
        recordId: item.id,
        kind: 'delete',
        queuedAt: nowIso,
      };
      queuedDeletes += 1;
    }
  }

  // Also clear any pending upserts for records that existed locally
  const clearedDataset: LocalWorkspaceDataset = {
    meta: existing.meta,
    collections: createEmptyCollections(),
  };

  writeLocalDataset(clearedDataset, effectiveUid);
  writeSyncState(syncState, effectiveUid);

  const flushResult = await flushPendingSync(effectiveUid);
  return { dataset: clearedDataset, queuedDeletes, flushResult };
}

export function getFirebaseConsoleRulesUrl(): string {
  const project = firebaseConfig.projectId || 'maintex-firestore';
  const dbSegment =
    !firestoreDatabaseId || firestoreDatabaseId === '(default)' ? '-default-' : firestoreDatabaseId;
  return `https://console.firebase.google.com/project/${encodeURIComponent(project)}/firestore/databases/${encodeURIComponent(dbSegment)}/security/rules`;
}
