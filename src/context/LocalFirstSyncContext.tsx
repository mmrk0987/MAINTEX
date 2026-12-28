import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  clearWorkspaceData,
  exportBackupJsonFile,
  flushPendingSync,
  getPendingCount,
  importBlueprintSeed,
  loadDatasetWithStatus,
  readLocalDataset,
  readSyncState,
  removeRecord as engineRemoveRecord,
  restoreBackupJsonText,
  saveWorkspaceMeta,
  upsertRecord as engineUpsertRecord,
  convertPlantStateToCollections,
} from '../lib/localFirstSyncEngine.ts';
import {
  clearInMemoryGmailToken,
  connectGmailForSend,
  getGmailConnectionInfo,
  sendPdfEmailViaGmail,
} from '../lib/gmailOAuth.ts';

function getPreviousMonthKey(referenceDate: Date = new Date()): string {
  const prev = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - 1, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

function getCurrentMonthDay(): number {
  return new Date().getDate();
}
import {
  LATEST_RULES_VERSION,
  LocalWorkspaceDataset,
  SYNC_ADMIN_EMAIL,
  SyncCollectionName,
  SyncRecordBase,
  SyncStatusSnapshot,
  UpsertResult,
  WorkspaceMeta,
  countTotalRecords,
  isVerifiedAdminEmail,
} from '../lib/syncConfig.ts';
import type { PlantStateData } from '../types.ts';

interface LocalFirstSyncContextValue {
  dataset: LocalWorkspaceDataset;
  meta: WorkspaceMeta;
  syncStatus: SyncStatusSnapshot;
  totalRecordCount: number;
  isVerifiedAdmin: boolean;
  rulesOutdated: boolean;
  needsRulesAttention: boolean;
  gmailConnected: boolean;
  gmailEmail: string | null;
  monthlyReportDuePrompt: boolean;
  previousMonthKey: string;
  previousMonthLabel: string;
  upsertRecord: (
    collectionName: SyncCollectionName,
    record: Record<string, unknown>
  ) => Promise<UpsertResult>;
  removeRecord: (collectionName: SyncCollectionName, recordId: string) => Promise<UpsertResult>;
  updateMeta: (updates: Partial<WorkspaceMeta>) => Promise<UpsertResult>;
  acknowledgePublishedRules: () => Promise<void>;
  syncNow: () => Promise<void>;
  importSeed: (customFromPlant?: Partial<PlantStateData>) => Promise<number>;
  exportBackup: () => string;
  restoreBackup: (rawJson: string) => Promise<number>;
  clearWorkspace: () => Promise<number>;
  connectGmail: () => Promise<void>;
  disconnectGmail: () => void;
  downloadMonthlyReportPdf: (monthKey?: string) => Promise<string>;
  sendMonthlyReportNow: (monthKey?: string, emailOverride?: string) => Promise<void>;
  dismissMonthlyPrompt: () => void;
  mirrorPlantState: (plantState: PlantStateData) => Promise<number>;
}

const LocalFirstSyncContext = createContext<LocalFirstSyncContextValue | undefined>(undefined);

export const LocalFirstSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isFirebaseAuthenticated } = useAuth();
  const activeUid = isFirebaseAuthenticated && user?.uid ? user.uid : null;

  const [dataset, setDataset] = useState<LocalWorkspaceDataset>(() => readLocalDataset(activeUid));
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(() => {
    const outbox = readSyncState(activeUid);
    return {
      pendingCount: getPendingCount(outbox),
      lastSyncedAt: outbox.lastSyncedAt,
      permissionDeniedPaths: [],
      offlineFallback: typeof navigator !== 'undefined' ? !navigator.onLine : false,
      quotaExceeded: false,
      quotaMessage: null,
      isSyncing: false,
    };
  });
  const [gmailConnected, setGmailConnected] = useState<boolean>(
    () => getGmailConnectionInfo().connected
  );
  const [gmailEmail, setGmailEmail] = useState<string | null>(() => getGmailConnectionInfo().email);
  const [monthlyPromptDismissed, setMonthlyPromptDismissed] = useState(false);
  const autoAttemptedMonthRef = useRef<string | null>(null);

  const isVerifiedAdmin = useMemo(
    () => isVerifiedAdminEmail(user ? { email: user.email, emailVerified: user.emailVerified } : null),
    [user]
  );

  const previousMonthKey = useMemo(() => getPreviousMonthKey(), []);
  const previousMonthLabel = useMemo(() => formatMonthLabel(previousMonthKey), [previousMonthKey]);

  const refreshFromCloudAndLocal = useCallback(async (uid: string | null) => {
    setSyncStatus((prev) => ({ ...prev, isSyncing: true }));
    try {
      const { dataset: nextDataset, status } = await loadDatasetWithStatus(uid);
      setDataset(nextDataset);
      setSyncStatus({ ...status, isSyncing: false });
    } catch (err) {
      console.error('Local-first reconciliation failed:', err);
      setSyncStatus((prev) => ({
        ...prev,
        offlineFallback: true,
        isSyncing: false,
      }));
    }
  }, []);

  const hasSyncedCloudRef = useRef(false);

  // Hydrate local cache immediately on auth change without firing 20 Firestore reads on startup.
  // Cloud reconciliation runs on demand when opening Backup/Sync or clicking Sync Now.
  useEffect(() => {
    hasSyncedCloudRef.current = false;
    if (!activeUid) {
      clearInMemoryGmailToken();
      setGmailConnected(false);
      setGmailEmail(null);
    }
    const local = readLocalDataset(activeUid);
    const outbox = readSyncState(activeUid);
    setDataset(local);
    setSyncStatus({
      pendingCount: getPendingCount(outbox),
      lastSyncedAt: outbox.lastSyncedAt,
      permissionDeniedPaths: [],
      offlineFallback: typeof navigator !== 'undefined' ? !navigator.onLine : false,
      quotaExceeded: false,
      quotaMessage: null,
      isSyncing: false,
    });
  }, [activeUid]);

  // Flush pending queue automatically when the browser regains connectivity (only after backup sync was activated)
  useEffect(() => {
    const handleOnline = () => {
      if (activeUid && hasSyncedCloudRef.current) {
        void refreshFromCloudAndLocal(activeUid);
      } else {
        setSyncStatus((prev) => ({ ...prev, offlineFallback: false }));
      }
    };
    const handleOffline = () => {
      setSyncStatus((prev) => ({ ...prev, offlineFallback: true }));
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [activeUid, refreshFromCloudAndLocal]);

  const applyFlushResultToStatus = useCallback(
    (flushResult: Awaited<ReturnType<typeof flushPendingSync>>) => {
      setSyncStatus((prev) => ({
        ...prev,
        pendingCount: getPendingCount(flushResult.syncState),
        lastSyncedAt: flushResult.syncState.lastSyncedAt,
        permissionDeniedPaths: flushResult.permissionDeniedPaths,
        offlineFallback: flushResult.offlineFallback,
        quotaExceeded: flushResult.quotaExceeded,
        quotaMessage: flushResult.quotaMessage,
        isSyncing: false,
      }));
    },
    []
  );

  const syncNow = useCallback(async () => {
    hasSyncedCloudRef.current = true;
    await refreshFromCloudAndLocal(activeUid);
  }, [activeUid, refreshFromCloudAndLocal]);

  const upsertRecord = useCallback(
    async (collectionName: SyncCollectionName, record: Record<string, unknown>): Promise<UpsertResult> => {
      const { dataset: nextDataset, syncState, result } = await engineUpsertRecord(
        activeUid,
        collectionName,
        record
      );
      setDataset({ ...nextDataset, collections: { ...nextDataset.collections } });
      setSyncStatus((prev) => ({
        ...prev,
        pendingCount: getPendingCount(syncState),
        lastSyncedAt: syncState.lastSyncedAt,
        permissionDeniedPaths: result.savedLocallyDueToRules
          ? Array.from(
              new Set([
                ...prev.permissionDeniedPaths,
                `users/${activeUid || 'guest'}/${collectionName}`,
              ])
            )
          : prev.permissionDeniedPaths,
        offlineFallback: Boolean(result.queuedOffline),
        quotaExceeded: Boolean(result.quotaExceeded) || prev.quotaExceeded,
      }));
      return result;
    },
    [activeUid]
  );

  const removeRecord = useCallback(
    async (collectionName: SyncCollectionName, recordId: string): Promise<UpsertResult> => {
      const { dataset: nextDataset, syncState, result } = await engineRemoveRecord(
        activeUid,
        collectionName,
        recordId
      );
      setDataset({ ...nextDataset, collections: { ...nextDataset.collections } });
      setSyncStatus((prev) => ({
        ...prev,
        pendingCount: getPendingCount(syncState),
        lastSyncedAt: syncState.lastSyncedAt,
        permissionDeniedPaths: result.savedLocallyDueToRules
          ? Array.from(
              new Set([
                ...prev.permissionDeniedPaths,
                `users/${activeUid || 'guest'}/${collectionName}`,
              ])
            )
          : prev.permissionDeniedPaths,
        offlineFallback: Boolean(result.queuedOffline),
        quotaExceeded: Boolean(result.quotaExceeded) || prev.quotaExceeded,
      }));
      return result;
    },
    [activeUid]
  );

  const updateMeta = useCallback(
    async (updates: Partial<WorkspaceMeta>): Promise<UpsertResult> => {
      const { dataset: nextDataset, syncState, result } = await saveWorkspaceMeta(activeUid, updates);
      setDataset({ ...nextDataset });
      setSyncStatus((prev) => ({
        ...prev,
        pendingCount: getPendingCount(syncState),
        lastSyncedAt: syncState.lastSyncedAt,
        permissionDeniedPaths: result.savedLocallyDueToRules
          ? Array.from(
              new Set([...prev.permissionDeniedPaths, `users/${activeUid || 'guest'}/meta/workspace`])
            )
          : prev.permissionDeniedPaths,
        offlineFallback: Boolean(result.queuedOffline),
      }));
      return result;
    },
    [activeUid]
  );

  const acknowledgePublishedRules = useCallback(async () => {
    await updateMeta({ acknowledgedRulesVersion: LATEST_RULES_VERSION });
    await refreshFromCloudAndLocal(activeUid);
  }, [activeUid, refreshFromCloudAndLocal, updateMeta]);

  const importSeed = useCallback(
    async (customFromPlant?: Partial<PlantStateData>): Promise<number> => {
      setSyncStatus((prev) => ({ ...prev, isSyncing: true }));
      const converted = customFromPlant
        ? (convertPlantStateToCollections(customFromPlant) as Record<SyncCollectionName, SyncRecordBase[]>)
        : undefined;
      const { dataset: nextDataset, importedCount, flushResult } = await importBlueprintSeed(
        activeUid,
        converted
      );
      setDataset({ ...nextDataset, collections: { ...nextDataset.collections } });
      applyFlushResultToStatus(flushResult);
      return importedCount;
    },
    [activeUid, applyFlushResultToStatus]
  );

  const mirrorPlantState = useCallback(
    async (plantState: PlantStateData): Promise<number> => {
      return await importSeed(plantState);
    },
    [importSeed]
  );

  const exportBackup = useCallback((): string => {
    return exportBackupJsonFile(dataset);
  }, [dataset]);

  const restoreBackup = useCallback(
    async (rawJson: string): Promise<number> => {
      setSyncStatus((prev) => ({ ...prev, isSyncing: true }));
      try {
        const { dataset: nextDataset, restoredCount, flushResult } = await restoreBackupJsonText(
          activeUid,
          rawJson
        );
        setDataset({ ...nextDataset, collections: { ...nextDataset.collections } });
        applyFlushResultToStatus(flushResult);
        return restoredCount;
      } catch (err) {
        setSyncStatus((prev) => ({ ...prev, isSyncing: false }));
        throw err;
      }
    },
    [activeUid, applyFlushResultToStatus]
  );

  const clearWorkspace = useCallback(async (): Promise<number> => {
    setSyncStatus((prev) => ({ ...prev, isSyncing: true }));
    const { dataset: nextDataset, queuedDeletes, flushResult } = await clearWorkspaceData(activeUid);
    setDataset({ ...nextDataset, collections: { ...nextDataset.collections } });
    applyFlushResultToStatus(flushResult);
    return queuedDeletes;
  }, [activeUid, applyFlushResultToStatus]);

  const connectGmail = useCallback(async () => {
    const { user: gmailUser } = await connectGmailForSend(user?.email || undefined);
    setGmailConnected(true);
    setGmailEmail(gmailUser.email || null);
  }, [user?.email]);

  const disconnectGmail = useCallback(() => {
    clearInMemoryGmailToken();
    setGmailConnected(false);
    setGmailEmail(null);
  }, []);

  const downloadMonthlyReportPdf = useCallback(
    async (monthKey?: string): Promise<string> => {
      const targetMonth = monthKey || previousMonthKey;
      const { generateMonthlySummaryPdf, downloadMonthlyPdf } = await import(
        '../lib/monthlyReportPdf.ts'
      );
      const pdf = generateMonthlySummaryPdf(dataset, targetMonth, user?.email || 'Local workspace');
      downloadMonthlyPdf(pdf);
      return pdf.filename;
    },
    [dataset, previousMonthKey, user?.email]
  );

  const sendMonthlyReportNow = useCallback(
    async (monthKey?: string, emailOverride?: string): Promise<void> => {
      const targetMonth = monthKey || previousMonthKey;
      const recipient = (emailOverride ?? dataset.meta.monthlyReportEmail ?? SYNC_ADMIN_EMAIL).trim();
      const { generateMonthlySummaryPdf } = await import('../lib/monthlyReportPdf.ts');
      const pdf = generateMonthlySummaryPdf(dataset, targetMonth, user?.email || null);
      await sendPdfEmailViaGmail({
        to: recipient,
        subject: `Aegis CMMS Monthly Summary — ${pdf.monthLabel} (${pdf.monthKey})`,
        bodyText: pdf.summaryText,
        attachmentFilename: pdf.filename,
        pdfBytes: pdf.bytes,
      });
      await updateMeta({
        monthlyReportEmail: recipient,
        lastMonthlyReportMonth: targetMonth,
        lastMonthlyReportSentAt: new Date().toISOString(),
      });
      setMonthlyPromptDismissed(true);
    },
    [dataset, previousMonthKey, updateMeta, user?.email]
  );

  const monthlyReportDue = useMemo(() => {
    return (
      dataset.meta.monthlyReportEnabled &&
      getCurrentMonthDay() >= 1 &&
      dataset.meta.lastMonthlyReportMonth !== previousMonthKey
    );
  }, [dataset.meta.lastMonthlyReportMonth, dataset.meta.monthlyReportEnabled, previousMonthKey]);

  // Automated Monthly 1st PDF flow: if enabled and due, send automatically when in-memory token exists
  // (otherwise surface the gentle prompt banner so the user can connect Gmail).
  useEffect(() => {
    if (!monthlyReportDue || !gmailConnected || !activeUid) return;
    if (autoAttemptedMonthRef.current === previousMonthKey) return;
    autoAttemptedMonthRef.current = previousMonthKey;
    void sendMonthlyReportNow(previousMonthKey).catch((err) => {
      console.warn('Monthly report auto-send deferred (reconnect Gmail if expired):', err);
      if (String(err?.message || '').includes('GMAIL_TOKEN')) {
        setGmailConnected(false);
        setGmailEmail(null);
      }
    });
  }, [activeUid, gmailConnected, monthlyReportDue, previousMonthKey, sendMonthlyReportNow]);

  const totalRecordCount = useMemo(() => countTotalRecords(dataset), [dataset]);
  const rulesOutdated = dataset.meta.acknowledgedRulesVersion !== LATEST_RULES_VERSION;
  const needsRulesAttention = syncStatus.permissionDeniedPaths.length > 0 || rulesOutdated;

  const value = useMemo<LocalFirstSyncContextValue>(
    () => ({
      dataset,
      meta: dataset.meta,
      syncStatus,
      totalRecordCount,
      isVerifiedAdmin,
      rulesOutdated,
      needsRulesAttention,
      gmailConnected,
      gmailEmail,
      monthlyReportDuePrompt: monthlyReportDue && !gmailConnected && !monthlyPromptDismissed,
      previousMonthKey,
      previousMonthLabel,
      upsertRecord,
      removeRecord,
      updateMeta,
      acknowledgePublishedRules,
      syncNow,
      importSeed,
      exportBackup,
      restoreBackup,
      clearWorkspace,
      connectGmail,
      disconnectGmail,
      downloadMonthlyReportPdf,
      sendMonthlyReportNow,
      dismissMonthlyPrompt: () => setMonthlyPromptDismissed(true),
      mirrorPlantState,
    }),
    [
      dataset,
      syncStatus,
      totalRecordCount,
      isVerifiedAdmin,
      rulesOutdated,
      needsRulesAttention,
      gmailConnected,
      gmailEmail,
      monthlyReportDue,
      monthlyPromptDismissed,
      previousMonthKey,
      previousMonthLabel,
      upsertRecord,
      removeRecord,
      updateMeta,
      acknowledgePublishedRules,
      syncNow,
      importSeed,
      exportBackup,
      restoreBackup,
      clearWorkspace,
      connectGmail,
      disconnectGmail,
      downloadMonthlyReportPdf,
      sendMonthlyReportNow,
      mirrorPlantState,
    ]
  );

  return (
    <LocalFirstSyncContext.Provider value={value}>{children}</LocalFirstSyncContext.Provider>
  );
};

export function useLocalFirstSync() {
  const ctx = useContext(LocalFirstSyncContext);
  if (!ctx) {
    throw new Error('useLocalFirstSync must be used within LocalFirstSyncProvider');
  }
  return ctx;
}
