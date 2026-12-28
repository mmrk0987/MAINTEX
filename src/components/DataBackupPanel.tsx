import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLocalFirstSync } from '../context/LocalFirstSyncContext.tsx';
import { copyTextToClipboard } from '../lib/clipboard.ts';
import { getFirebaseConsoleRulesUrl } from '../lib/localFirstSyncEngine.ts';
import {
  LATEST_RULES_RAW,
  LATEST_RULES_VERSION,
  SYNC_ADMIN_EMAIL,
  SYNC_COLLECTIONS,
  SYNC_COLLECTION_LABELS,
  SYNC_CURRENCY,
} from '../lib/syncConfig.ts';
import type { PlantStateData } from '../types.ts';

interface DataBackupPanelProps {
  currentPlantState?: PlantStateData;
  onNotify?: (tone: 'success' | 'error' | 'info', message: string) => void;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Not yet synced';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DataBackupPanel: React.FC<DataBackupPanelProps> = ({ currentPlantState, onNotify }) => {
  const { user, isFirebaseAuthenticated, signInWithGoogleAccountSelector, logout } = useAuth();
  const {
    dataset,
    meta,
    syncStatus,
    totalRecordCount,
    isVerifiedAdmin,
    rulesOutdated,
    needsRulesAttention,
    gmailConnected,
    gmailEmail,
    monthlyReportDuePrompt,
    previousMonthKey,
    previousMonthLabel,
    syncNow,
    importSeed,
    mirrorPlantState,
    exportBackup,
    restoreBackup,
    clearWorkspace,
    acknowledgePublishedRules,
    updateMeta,
    connectGmail,
    disconnectGmail,
    downloadMonthlyReportPdf,
    sendMonthlyReportNow,
    dismissMonthlyPrompt,
  } = useLocalFirstSync();

  const [managementOpen, setManagementOpen] = useState<boolean>(needsRulesAttention);
  const [confirmClearOpen, setConfirmClearOpen] = useState<boolean>(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState<boolean>(false);
  const [copiedRules, setCopiedRules] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelSuccess, setPanelSuccess] = useState<string | null>(null);
  const [reportEmailDraft, setReportEmailDraft] = useState<string>(
    meta.monthlyReportEmail || user?.email || SYNC_ADMIN_EMAIL
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  const didAutoSyncRef = useRef(false);
  useEffect(() => {
    if (isFirebaseAuthenticated && !didAutoSyncRef.current) {
      didAutoSyncRef.current = true;
      void syncNow();
    }
  }, [isFirebaseAuthenticated, syncNow]);

  // Auto-expand Backup & Data Management whenever rules drift or permission-denied occurs
  useEffect(() => {
    if (needsRulesAttention) {
      setManagementOpen(true);
    }
  }, [needsRulesAttention]);

  useEffect(() => {
    if (meta.monthlyReportEmail) {
      setReportEmailDraft(meta.monthlyReportEmail);
    }
  }, [meta.monthlyReportEmail]);

  const reportSuccess = (msg: string) => {
    setPanelError(null);
    setPanelSuccess(msg);
    onNotify?.('success', msg);
  };

  const reportError = (msg: string) => {
    setPanelSuccess(null);
    setPanelError(msg);
    onNotify?.('error', msg);
  };

  const handleCopyRules = async () => {
    const copied = await copyTextToClipboard(LATEST_RULES_RAW);
    if (copied) {
      setCopiedRules(true);
      reportSuccess(
        `Copied full Firestore rules (${LATEST_RULES_VERSION}, ${LATEST_RULES_RAW.length.toLocaleString()} chars) to clipboard.`
      );
      setTimeout(() => setCopiedRules(false), 3000);
      return;
    }
    reportError('Clipboard copy failed. Use "Download .rules" instead.');
  };

  const handleDownloadRulesFile = () => {
    try {
      const blob = new Blob([LATEST_RULES_RAW], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `firestore-${LATEST_RULES_VERSION}.rules`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reportSuccess(
        `Downloaded firestore-${LATEST_RULES_VERSION}.rules (${LATEST_RULES_RAW.length.toLocaleString()} chars).`
      );
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to download rules file.');
    }
  };

  const handleAcknowledgeRules = async () => {
    setBusyAction('ack-rules');
    setPanelError(null);
    try {
      await acknowledgePublishedRules();
      reportSuccess(`Rules version ${LATEST_RULES_VERSION} acknowledged and sync re-verified.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to acknowledge published rules.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncNow = async () => {
    setBusyAction('sync');
    setPanelError(null);
    try {
      await syncNow();
      reportSuccess('Local mirror and cloud outbox synchronized.');
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportSeed = async () => {
    setBusyAction('seed');
    setPanelError(null);
    try {
      const count = await importSeed();
      reportSuccess(`Imported / merged ${count} blueprint seed records and queued cloud sync.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to import blueprint seed data.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMirrorCurrentCompany = async () => {
    if (!currentPlantState) return;
    setBusyAction('mirror-company');
    setPanelError(null);
    try {
      const count = await mirrorPlantState(currentPlantState);
      reportSuccess(`Mirrored ${count} records from the active facility into your local-first outbox.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to mirror facility records.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportJson = () => {
    try {
      const filename = exportBackup();
      reportSuccess(`Exported JSON backup as ${filename}.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleRestoreFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusyAction('restore');
    setPanelError(null);
    setPanelSuccess(null);
    try {
      const text = await file.text();
      const restoredCount = await restoreBackup(text);
      reportSuccess(`Restored ${restoredCount} validated records from ${file.name} and queued cloud sync.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Restore failed: invalid backup JSON.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmClear = async () => {
    setBusyAction('clear');
    setPanelError(null);
    try {
      const deletedCount = await clearWorkspace();
      setConfirmClearOpen(false);
      reportSuccess(`Workspace cleared locally (${deletedCount} delete tombstone(s) queued for cloud sync).`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to clear workspace.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveReportEmail = async () => {
    const clean = reportEmailDraft.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      reportError('Please enter a valid recipient email address for monthly reports.');
      return;
    }
    setBusyAction('save-email');
    try {
      await updateMeta({ monthlyReportEmail: clean });
      reportSuccess(`Monthly report recipient saved as ${clean}.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to save report email.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMonthlyReport = async () => {
    const nextEnabled = !meta.monthlyReportEnabled;
    setBusyAction('toggle-report');
    try {
      await updateMeta({
        monthlyReportEnabled: nextEnabled,
        monthlyReportEmail: reportEmailDraft.trim() || SYNC_ADMIN_EMAIL,
      });
      reportSuccess(
        nextEnabled
          ? 'Monthly 1st PDF summary email enabled.'
          : 'Monthly 1st PDF summary email disabled.'
      );
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to update report preference.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectGmail = async () => {
    setBusyAction('connect-gmail');
    setPanelError(null);
    try {
      await connectGmail();
      reportSuccess('Gmail connected in memory for sending monthly PDF summary emails.');
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Gmail connection cancelled or failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    setBusyAction('download-pdf');
    try {
      const filename = await downloadMonthlyReportPdf(previousMonthKey);
      reportSuccess(`Downloaded ${filename}.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmSendPdf = async () => {
    const recipient = reportEmailDraft.trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      reportError('Please enter a valid recipient email address before sending.');
      setConfirmSendOpen(false);
      return;
    }
    setBusyAction('send-pdf');
    setPanelError(null);
    try {
      await sendMonthlyReportNow(previousMonthKey, recipient);
      setConfirmSendOpen(false);
      reportSuccess(`Sent ${previousMonthLabel} PDF summary report to ${recipient} via Gmail.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send monthly PDF email.';
      if (msg === 'GMAIL_TOKEN_MISSING' || msg === 'GMAIL_TOKEN_EXPIRED') {
        reportError('Your in-memory Gmail session is missing or expired. Click "Connect Gmail" and try again.');
      } else {
        reportError(msg);
      }
      setConfirmSendOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const syncStatusLabel = syncStatus.isSyncing
    ? 'Synchronizing...'
    : syncStatus.pendingCount > 0
    ? `${syncStatus.pendingCount} pending cloud sync`
    : syncStatus.offlineFallback
    ? 'Offline — saved locally'
    : syncStatus.lastSyncedAt
    ? `Synced ${formatTimestamp(syncStatus.lastSyncedAt)}`
    : 'Cloud auto-sync active';

  const canManageDestructive = isVerifiedAdmin || !isFirebaseAuthenticated;
  const rulesUrl = getFirebaseConsoleRulesUrl();
  const hasCompanyMirrorRecords = Boolean(
    currentPlantState &&
      (currentPlantState.machines.length > 0 ||
        currentPlantState.spareParts.length > 0 ||
        currentPlantState.breakdownLogs.length > 0)
  );

  return (
    <div className="space-y-6">
      {/* Monthly 1st Report Due Prompt Banner */}
      {monthlyReportDuePrompt && (
        <div
          className="rounded-[6px] border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--badge-warning-bg)',
            borderColor: 'var(--badge-warning-border)',
            color: 'var(--badge-warning-text)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <Mail className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.75} />
            <div className="text-xs leading-relaxed">
              <strong className="font-semibold">Monthly PDF report due ({previousMonthLabel}):</strong>{' '}
              Your scheduled 1st-of-month summary email is ready, but your in-memory Gmail session needs
              reconnection.
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleConnectGmail}
              disabled={busyAction === 'connect-gmail'}
              className="px-3 min-h-[34px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              Connect Gmail
            </button>
            <button
              type="button"
              onClick={dismissMonthlyPrompt}
              className="px-2.5 min-h-[34px] rounded-[6px] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 opacity-85 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Quota Exceeded Banner */}
      {syncStatus.quotaExceeded && syncStatus.quotaMessage && (
        <div
          className="rounded-[6px] border px-4 py-3 flex items-start gap-2.5 text-xs"
          style={{
            backgroundColor: 'var(--badge-critical-bg)',
            borderColor: 'var(--badge-critical-border)',
            color: 'var(--badge-critical-text)',
          }}
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.75} />
          <span className="leading-relaxed">{syncStatus.quotaMessage}</span>
        </div>
      )}

      {/* Feedback Notices */}
      {panelError && (
        <div
          role="alert"
          className="rounded-[6px] border px-4 py-3 flex items-start gap-2.5 text-xs"
          style={{
            backgroundColor: 'var(--badge-critical-bg)',
            borderColor: 'var(--badge-critical-border)',
            color: 'var(--badge-critical-text)',
          }}
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.75} />
          <span className="leading-relaxed">{panelError}</span>
        </div>
      )}
      {panelSuccess && (
        <div
          role="status"
          className="rounded-[6px] border px-4 py-3 flex items-start gap-2.5 text-xs"
          style={{
            backgroundColor: 'var(--badge-success-bg)',
            borderColor: 'var(--badge-success-border)',
            color: 'var(--badge-success-text)',
          }}
        >
          <Check className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.75} />
          <span className="leading-relaxed">{panelSuccess}</span>
        </div>
      )}

      {/* 1. Account & Sync Summary Card */}
      <section
        className="rounded-[6px] border overflow-hidden"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div
          className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4" strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
            <h2 className="font-semibold" style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}>
              Local-First Account &amp; Cloud Sync
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Rules {LATEST_RULES_VERSION}</span>
            <span aria-hidden="true">·</span>
            <span>Currency {SYNC_CURRENCY}</span>
          </div>
        </div>

        <div
          className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="p-5">
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Active Account
            </div>
            <div className="font-semibold mt-1.5 truncate text-sm" style={{ color: 'var(--text)' }}>
              {isFirebaseAuthenticated && user?.email ? user.email : 'Local workspace'}
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              {isFirebaseAuthenticated
                ? isVerifiedAdmin
                  ? 'Verified Admin'
                  : 'Verified Cloud Account'
                : 'Offline guest mirror'}
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Saved Records
            </div>
            <div className="mono font-semibold mt-1.5 text-xl tabular-nums" style={{ color: 'var(--text)' }}>
              {totalRecordCount.toLocaleString()}
            </div>
            <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Across {SYNC_COLLECTIONS.length} synced collections
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Sync Status
            </div>
            <div className="flex items-center gap-2 mt-1.5 text-sm font-semibold" style={{
              color:
                syncStatus.permissionDeniedPaths.length > 0
                  ? 'var(--critical)'
                  : syncStatus.pendingCount > 0
                  ? 'var(--warning)'
                  : 'var(--ok)',
            }}>
              {syncStatus.offlineFallback ? (
                <CloudOff className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              ) : (
                <Cloud className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              )}
              <span className="truncate tabular-nums">{syncStatusLabel}</span>
            </div>
            <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {syncStatus.lastSyncedAt
                ? `Last cloud commit: ${formatTimestamp(syncStatus.lastSyncedAt)}`
                : 'Queued changes flush automatically on sign-in'}
            </div>
          </div>
        </div>

        <div
          className="px-5 py-4 border-t flex flex-wrap items-center gap-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={syncStatus.isSyncing || busyAction === 'sync'}
            className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--accent)',
              borderColor: 'var(--accent)',
              color: 'var(--on-accent)',
              fontSize: 'var(--text-sm)',
            }}
          >
            <RefreshCw
              className={`w-4 h-4 ${syncStatus.isSyncing ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            <span className="tabular-nums">
              {syncStatus.pendingCount > 0 ? `Sync Now (${syncStatus.pendingCount})` : 'Sync Now'}
            </span>
          </button>

          {!isFirebaseAuthenticated ? (
            <button
              type="button"
              onClick={() => void signInWithGoogleAccountSelector()}
              className="inline-flex items-center gap-2.5 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:border-[var(--accent)]"
              style={{
                backgroundColor: '#FFFFFF',
                borderColor: '#DADCE0',
                color: '#1F1F1F',
                fontSize: 'var(--text-sm)',
              }}
            >
              <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>Sign in with Google</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer whitespace-nowrap shrink-0 ml-auto transition-colors hover:border-[var(--critical)]"
              style={{
                backgroundColor: 'var(--surface-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                fontSize: 'var(--text-sm)',
              }}
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </section>

      {/* 2. Collapsible Backup & Data Management Section */}
      <section
        className="rounded-[6px] border overflow-hidden"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => setManagementOpen((prev) => !prev)}
          aria-expanded={managementOpen}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 cursor-pointer text-left transition-colors hover:bg-[var(--surface-elevated)]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {needsRulesAttention ? (
              <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: 'var(--critical)' }} strokeWidth={1.75} />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--ok)' }} strokeWidth={1.75} />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-sm" style={{ color: 'var(--text)' }}>
                Backup &amp; Data Management
              </div>
              <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                {needsRulesAttention
                  ? 'Action required: Firestore rules update or permission check needed'
                  : 'Seed import · JSON backup/restore · Workspace reset · Security rules'}
              </div>
            </div>
          </div>
          {managementOpen ? (
            <ChevronUp className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          )}
        </button>

        {managementOpen && (
          <div className="border-t divide-y" style={{ borderColor: 'var(--border)' }}>
            {/* Admin Restriction Note */}
            {isFirebaseAuthenticated && !isVerifiedAdmin && (
              <div
                className="px-5 py-3 flex items-center gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  color: 'var(--text-muted)',
                }}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                <span>
                  Destructive data controls and Firestore rules acknowledgement are restricted to the verified admin account ({SYNC_ADMIN_EMAIL}).
                </span>
              </div>
            )}

            {/* Seed, Export, Restore, Clear Controls */}
            <div className="px-5 py-5 space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleImportSeed}
                  disabled={busyAction === 'seed' || !canManageDestructive}
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Database className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Import Blueprint Seed</span>
                </button>

                {hasCompanyMirrorRecords && (
                  <button
                    type="button"
                    onClick={handleMirrorCurrentCompany}
                    disabled={busyAction === 'mirror-company'}
                    className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 hover:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--surface-elevated)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  >
                    <Cloud className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Mirror Active Facility</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Export JSON Backup</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleRestoreFileChange}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busyAction === 'restore' || !canManageDestructive}
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>{busyAction === 'restore' ? 'Restoring...' : 'Restore JSON Backup'}</span>
                </button>

                {!confirmClearOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    disabled={!canManageDestructive || totalRecordCount === 0}
                    className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ml-auto disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: 'var(--surface-elevated)',
                      borderColor: 'var(--critical)',
                      color: 'var(--critical)',
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Clear Workspace</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                    <span className="text-xs font-semibold" style={{ color: 'var(--critical)' }}>
                      Remove all records?
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmClear}
                      disabled={busyAction === 'clear'}
                      className="px-3 min-h-[36px] rounded-[6px] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                      style={{
                        backgroundColor: 'var(--critical)',
                        color: '#FFFFFF',
                      }}
                    >
                      {busyAction === 'clear' ? 'Clearing...' : 'Confirm Clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearOpen(false)}
                      className="px-3 min-h-[36px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {/* Compact Collection Record Breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-x-6 gap-y-2 pt-3 border-t text-xs" style={{ borderColor: 'var(--border)' }}>
                {SYNC_COLLECTIONS.map((name) => {
                  const count = dataset.collections[name]?.length || 0;
                  return (
                    <div key={name} className="flex items-center justify-between gap-2 py-0.5">
                      <span className="truncate" style={{ color: 'var(--text-muted)' }}>
                        {SYNC_COLLECTION_LABELS[name]}
                      </span>
                      <span className="mono font-semibold tabular-nums" style={{ color: count > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Latest Firestore Database Rules Block */}
            <div className="px-5 py-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>
                  Latest Firestore Database Rules
                </h3>
                <div className="text-xs mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  Required {LATEST_RULES_VERSION} ({LATEST_RULES_RAW.length.toLocaleString()} chars) · Acknowledged {meta.acknowledgedRulesVersion || 'none'}
                </div>
              </div>

              {needsRulesAttention && (
                <div
                  role="alert"
                  className="rounded-[6px] border px-4 py-3 text-xs space-y-1"
                  style={{
                    backgroundColor: 'var(--badge-critical-bg)',
                    borderColor: 'var(--badge-critical-border)',
                    color: 'var(--badge-critical-text)',
                  }}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>
                      {syncStatus.permissionDeniedPaths.length > 0
                        ? `Permission denied on ${syncStatus.permissionDeniedPaths.length} Firestore path(s)`
                        : `Firestore rules acknowledgement pending (${LATEST_RULES_VERSION})`}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    {syncStatus.permissionDeniedPaths.length > 0
                      ? `Blocked path(s): ${syncStatus.permissionDeniedPaths.join(', ')}. Copy and publish the latest rules in Firebase Console, then click "I've Published Rules".`
                      : rulesOutdated
                      ? 'Publish the latest owner-isolated security rules in Firebase Console, then confirm below to clear this warning.'
                      : null}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopyRules}
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  {copiedRules ? (
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok)' }} strokeWidth={2} />
                  ) : (
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  )}
                  <span>{copiedRules ? 'Copied Latest Rules' : 'Copy Latest Firestore Rules'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadRulesFile}
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Download .rules</span>
                </button>

                <a
                  href={rulesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Open Firebase Console Rules</span>
                </a>

                <button
                  type="button"
                  onClick={handleAcknowledgeRules}
                  disabled={busyAction === 'ack-rules' || !canManageDestructive}
                  className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed hover:border-[var(--ok)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--ok)',
                    color: 'var(--ok)',
                  }}
                >
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>
                    {busyAction === 'ack-rules' ? 'Verifying...' : "I've Published Rules"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. Monthly 1st PDF Summary Email via Gmail OAuth */}
      <section
        className="rounded-[6px] border overflow-hidden"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div
          className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4" strokeWidth={1.75} style={{ color: 'var(--accent)' }} />
            <h2 className="font-semibold" style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}>
              Monthly 1st PDF Summary Email
            </h2>
          </div>
          <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
            Period {previousMonthLabel} ({previousMonthKey})
            {meta.lastMonthlyReportSentAt && (
              <>
                {' · '}Last sent {formatTimestamp(meta.lastMonthlyReportSentAt)}
              </>
            )}
          </div>
        </div>

        <div className="px-5 py-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <label className="flex-1 min-w-0 block">
              <span className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-muted)' }}>
                Recipient Email Address
              </span>
              <input
                type="email"
                value={reportEmailDraft}
                onChange={(e) => setReportEmailDraft(e.target.value)}
                placeholder={SYNC_ADMIN_EMAIL}
                className="cmms-input w-full px-3 min-h-[40px] text-sm"
              />
            </label>
            <button
              type="button"
              onClick={handleSaveReportEmail}
              disabled={busyAction === 'save-email'}
              className="px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--surface-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              Save Recipient
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--surface-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Download {previousMonthLabel} PDF</span>
            </button>

            {!gmailConnected ? (
              <button
                type="button"
                onClick={handleConnectGmail}
                disabled={busyAction === 'connect-gmail'}
                className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              >
                <Mail className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{busyAction === 'connect-gmail' ? 'Connecting...' : 'Connect Gmail'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={disconnectGmail}
                className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--badge-success-bg)',
                  borderColor: 'var(--badge-success-border)',
                  color: 'var(--badge-success-text)',
                }}
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                <span>Gmail Connected{gmailEmail ? ` (${gmailEmail})` : ''}</span>
              </button>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={meta.monthlyReportEnabled}
              onClick={handleToggleMonthlyReport}
              disabled={busyAction === 'toggle-report'}
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              style={{
                backgroundColor: meta.monthlyReportEnabled
                  ? 'var(--accent-soft)'
                  : 'var(--surface-elevated)',
                borderColor: meta.monthlyReportEnabled ? 'var(--accent)' : 'var(--border)',
                color: meta.monthlyReportEnabled ? 'var(--accent-text)' : 'var(--text)',
              }}
            >
              <span>
                Monthly 1st Email: {meta.monthlyReportEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </button>

            {!confirmSendOpen ? (
              <button
                type="button"
                onClick={() => setConfirmSendOpen(true)}
                disabled={!gmailConnected || busyAction === 'send-pdf'}
                className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ml-auto disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'var(--accent)',
                  borderColor: 'var(--accent)',
                  color: 'var(--on-accent)',
                }}
              >
                <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Send {previousMonthLabel} PDF Now</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <span className="text-xs font-medium" style={{ color: 'var(--text)' }}>
                  Send PDF to <strong>{reportEmailDraft.trim()}</strong>?
                </span>
                <button
                  type="button"
                  onClick={handleConfirmSendPdf}
                  disabled={busyAction === 'send-pdf'}
                  className="px-3 min-h-[36px] rounded-[6px] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--on-accent)',
                  }}
                >
                  {busyAction === 'send-pdf' ? 'Sending...' : 'Confirm Send'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSendOpen(false)}
                  className="px-3 min-h-[36px] rounded-[6px] border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Gmail authorization tokens are kept strictly in memory and never stored in localStorage or sessionStorage.
            When enabled, Aegis CMMS checks on or after the 1st of each month and prompts you to reconnect if your Gmail session has expired.
          </p>
        </div>
      </section>
    </div>
  );
};
