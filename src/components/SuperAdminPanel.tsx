import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  HardDriveDownload,
  LayoutDashboard,
  Mail,
  MapPin,
  Megaphone,
  MessageSquarePlus,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  CompanyDirectoryItem,
  CompanySubscriptionConfig,
  EmailBroadcastAttachment,
  EmailBroadcastLogItem,
  GlobalAnnouncementItem,
  NavSectionId,
  OFFICIAL_SENDER_EMAIL,
  OFFICIAL_SENDER_NAME,
  PLANT_ROLES,
  PLANT_SHIFTS,
  PlantStateData,
  PlantUser,
  SubscriptionPlanTier,
  SuperAdminOverviewData,
} from '../types.ts';
import {
  buildMergedSuperAdminOverview,
  createLocalAnnouncement,
  deleteLocalAnnouncement,
  getAllLocalStorageCompanyStates,
  isDemoOrPlaceholderEmail,
  loadLocalPlantState,
  recordLocalBackupTimestamp,
  recordLocalEmailBroadcast,
  restoreLocalPlantStateFromBackup,
  toggleLocalAnnouncement,
  updateLocalCompanySubscription,
  updateLocalSuperAdminUser,
} from '../lib/clientFallbackStore.ts';
import { formatFirestoreErrorForUi } from '../lib/firebase.ts';
import {
  fetchAllWorkspacesForBackupFromFirestore,
  fetchSuperAdminOverviewFromFirestore,
  inspectCompanyWorkspaceFromFirestore,
  isFirestoreReadyForAuth,
  superAdminCreateAnnouncementInFirestore,
  superAdminDeleteAnnouncementInFirestore,
  superAdminRecordEmailBroadcastInFirestore,
  superAdminRestoreBackupToFirestore,
  superAdminToggleAnnouncementInFirestore,
  superAdminUpdateMemberInFirestore,
  superAdminUpdateSubscriptionInFirestore,
} from '../lib/firestoreStore.ts';
import {
  BreadcrumbBar,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';
import { DataBackupPanel } from './DataBackupPanel.tsx';
import { useLocalFirstSync } from '../context/LocalFirstSyncContext.tsx';

export type SuperAdminTabId =
  | 'overview'
  | 'email-broadcast'
  | 'users'
  | 'companies'
  | 'subscriptions'
  | 'health'
  | 'data-backup'
  | 'audit'
  | 'announcements';

const SUPER_ADMIN_ROLE_OPTIONS = [
  ...PLANT_ROLES,
  'System Admin',
] as const;

const PLAN_PRESETS: Record<
  SubscriptionPlanTier,
  { maxMachines: number; maxUsers: number; maxStoreItems: number; description: string }
> = {
  Free: {
    maxMachines: 15,
    maxUsers: 10,
    maxStoreItems: 150,
    description: 'For single-floor pilot workshops & small teams',
  },
  Pro: {
    maxMachines: 75,
    maxUsers: 40,
    maxStoreItems: 750,
    description: 'For mid-sized manufacturing plants & multi-shift teams',
  },
  Enterprise: {
    maxMachines: 250,
    maxUsers: 100,
    maxStoreItems: 2000,
    description: 'For large-scale industrial complexes with full RBAC & audit',
  },
};

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

interface SuperAdminPanelProps {
  knownCompanies: CompanyDirectoryItem[];
  activeCompanyCode: string;
  superAdminEmail: string;
  currentPlantData: PlantStateData;
  authedFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onNavigate?: (section: NavSectionId) => void;
  onSelectCompanyWorkspace: (companyCode: string, companyName: string) => void;
  onDeleteCompanyProfile: (companyCode: string, companyName: string) => Promise<void> | void;
  onOpenCreateCompanyModal: () => void;
  onOpenScreenshotCard: (companyCode: string, companyName: string) => void;
  onRespondToUpdateRequest: (id: number, status: string, superAdminReply: string) => Promise<void> | void;
  onRefreshGlobalState: () => Promise<void> | void;
  onNotify?: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({
  knownCompanies,
  activeCompanyCode,
  superAdminEmail,
  currentPlantData,
  authedFetch,
  onNavigate,
  onSelectCompanyWorkspace,
  onDeleteCompanyProfile,
  onOpenCreateCompanyModal,
  onOpenScreenshotCard,
  onRespondToUpdateRequest,
  onRefreshGlobalState,
  onNotify,
}) => {
  const { syncStatus, needsRulesAttention } = useLocalFirstSync();
  const [activeTab, setActiveTab] = useState<SuperAdminTabId>('overview');
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'info' | 'warning';
    text: string;
  } | null>(null);

  const [serverOverview, setServerOverview] = useState<SuperAdminOverviewData | null>(null);
  const [liveUptimeOffset, setLiveUptimeOffset] = useState(0);

  // Filters & search states
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userStatusFilter, setUserStatusFilter] = useState('ALL');

  const [companySearch, setCompanySearch] = useState('');
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);

  // Inspect Workspace Modal state
  const [inspectTarget, setInspectTarget] = useState<{
    companyCode: string;
    companyName: string;
    data: PlantStateData | null;
    loading: boolean;
  } | null>(null);

  // Edit User Modal state
  const [editingUser, setEditingUser] = useState<PlantUser | null>(null);
  const [editUserRole, setEditUserRole] = useState('');
  const [editUserShift, setEditUserShift] = useState('');
  const [editUserStatus, setEditUserStatus] = useState<'Active' | 'Suspended'>('Active');
  const [savingUser, setSavingUser] = useState(false);

  // Edit Subscription Modal state
  const [editingSub, setEditingSub] = useState<CompanySubscriptionConfig | null>(null);
  const [savingSub, setSavingSub] = useState(false);

  // Backup state
  const [backupTargetCompany, setBackupTargetCompany] = useState('ALL');
  const [runningBackup, setRunningBackup] = useState(false);

  // Audit Log filters
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCompanyFilter, setAuditCompanyFilter] = useState('ALL');
  const [auditModuleFilter, setAuditModuleFilter] = useState('ALL');

  // Announcements & Update Requests state
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeSeverity, setNoticeSeverity] = useState<'Info' | 'Warning' | 'Critical'>('Info');
  const [noticeTargetCompany, setNoticeTargetCompany] = useState('ALL');
  const [publishingNotice, setPublishingNotice] = useState(false);

  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<number, string>>({});

  // Mass Email Broadcast state
  const [emailStep, setEmailStep] = useState(0);
  const [emailTargetMode, setEmailTargetMode] = useState<
    'ALL_USERS' | 'BY_COMPANY' | 'BY_ROLE' | 'MANUAL'
  >('ALL_USERS');
  const [emailCompanyFilter, setEmailCompanyFilter] = useState('ALL');
  const [emailRoleFilter, setEmailRoleFilter] = useState('Plant Admin');
  const [excludeSuspendedUsers, setExcludeSuspendedUsers] = useState(true);
  const [manualSelectedEmails, setManualSelectedEmails] = useState<string[]>([]);
  const [recipientSearchQuery, setRecipientSearchQuery] = useState('');
  const [extraRecipientEmails, setExtraRecipientEmails] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBodyText, setEmailBodyText] = useState('');
  const [emailAttachments, setEmailAttachments] = useState<EmailBroadcastAttachment[]>([]);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [confirmSendModalOpen, setConfirmSendModalOpen] = useState(false);
  const [sendingEmailBroadcast, setSendingEmailBroadcast] = useState(false);
  const [lastDispatchedRecord, setLastDispatchedRecord] = useState<{
    record: EmailBroadcastLogItem;
    attachments: EmailBroadcastAttachment[];
  } | null>(null);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      if (!isFirestoreReadyForAuth()) {
        setServerOverview(null);
        return;
      }
      const data = await fetchSuperAdminOverviewFromFirestore();
      try {
        const smtpRes = await authedFetch('/api/super-admin/smtp-status');
        if (smtpRes.ok) {
          const smtpJson = await smtpRes.json().catch(() => null);
          if (smtpJson && typeof smtpJson.smtpConfigured === 'boolean') {
            data.smtpConfigured = smtpJson.smtpConfigured;
          }
        }
      } catch {
        // ignore optional SMTP status probe failure
      }
      setServerOverview(data);
      setLiveUptimeOffset(0);
    } catch (err) {
      console.error('Super Admin Firestore overview load failed:', err);
      setServerOverview(null);
      setStatusBanner({
        type: 'warning',
        text: `Failed to load Super Admin overview from Cloud Firestore: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      setLoadingOverview(false);
    }
  }, [authedFetch]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview, activeCompanyCode]);

  useEffect(() => {
    const timer = setInterval(() => {
      setLiveUptimeOffset((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const overview: SuperAdminOverviewData = useMemo(
    () => buildMergedSuperAdminOverview(serverOverview, knownCompanies, currentPlantData),
    [serverOverview, knownCompanies, currentPlantData]
  );

  // Filtered Users
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return overview.allUsers.filter((u) => {
      const matchSearch =
        !q ||
        u.email.toLowerCase().includes(q) ||
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.companyName || '').toLowerCase().includes(q) ||
        (u.companyCode || '').toLowerCase().includes(q);
      const matchRole = userRoleFilter === 'ALL' || u.role === userRoleFilter;
      const uStatus = u.status || (u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT' ? 'Suspended' : 'Active');
      const matchStatus = userStatusFilter === 'ALL' || uStatus === userStatusFilter;
      return matchSearch && matchRole && matchStatus;
    });
  }, [overview.allUsers, userSearch, userRoleFilter, userStatusFilter]);

  // Filtered Companies
  const filteredCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    if (!q) return overview.companies;
    return overview.companies.filter(
      (c) =>
        c.companyName.toLowerCase().includes(q) ||
        c.companyCode.toLowerCase().includes(q) ||
        (c.plantLocation || '').toLowerCase().includes(q) ||
        c.plantAdmins.some((em) => em.toLowerCase().includes(q))
    );
  }, [overview.companies, companySearch]);

  // Filtered Audit Logs
  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return overview.globalLogs.filter((l) => {
      const matchSearch =
        !q ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.entityCode.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        (l.companyCode || '').toLowerCase().includes(q);
      const matchCompany =
        auditCompanyFilter === 'ALL' || (l.companyCode || '') === auditCompanyFilter;
      const matchModule = auditModuleFilter === 'ALL' || l.module === auditModuleFilter;
      return matchSearch && matchCompany && matchModule;
    });
  }, [overview.globalLogs, auditSearch, auditCompanyFilter, auditModuleFilter]);

  const auditModules = useMemo(() => {
    const set = new Set<string>();
    for (const l of overview.globalLogs) {
      if (l.module) set.add(l.module);
    }
    return Array.from(set);
  }, [overview.globalLogs]);

  // Handlers
  const handleInspectWorkspace = async (company: CompanyDirectoryItem) => {
    setInspectTarget({
      companyCode: company.companyCode,
      companyName: company.companyName,
      data: null,
      loading: true,
    });
    try {
      if (isFirestoreReadyForAuth()) {
        const state = await inspectCompanyWorkspaceFromFirestore(company.companyCode);
        setInspectTarget({
          companyCode: company.companyCode,
          companyName: company.companyName,
          data: state,
          loading: false,
        });
        return;
      }
      const localState = loadLocalPlantState(undefined, {
        companyCode: company.companyCode,
        companyName: company.companyName,
      });
      setInspectTarget({
        companyCode: company.companyCode,
        companyName: company.companyName,
        data: localState,
        loading: false,
      });
    } catch (err) {
      console.error(`Failed to inspect workspace ${company.companyCode} in Firestore:`, err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to inspect ${company.companyCode} in Cloud Firestore: ${formatFirestoreErrorForUi(err)}`,
      });
      setInspectTarget(null);
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    try {
      if (isFirestoreReadyForAuth()) {
        await superAdminUpdateMemberInFirestore(
          editingUser.uid || '',
          editingUser.companyCode || activeCompanyCode,
          {
            email: editingUser.email,
            role: editUserRole,
            shift: editUserShift,
            status: editUserStatus,
          }
        );
      }
      updateLocalSuperAdminUser(
        editingUser.id,
        editingUser.email,
        editingUser.companyCode || activeCompanyCode,
        {
          role: editUserRole,
          shift: editUserShift,
          status: editUserStatus,
        }
      );

      setStatusBanner({
        type: 'success',
        text: `Updated user ${editingUser.email} — Role: ${editUserRole}, Status: ${editUserStatus}`,
      });
      setEditingUser(null);
      await fetchOverview();
      await onRefreshGlobalState();
    } catch (err) {
      console.error('Failed to update user in Firestore:', err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to update user ${editingUser.email}: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      setSavingUser(false);
    }
  };

  const handleQuickToggleUserSuspend = async (u: PlantUser) => {
    const currentStatus =
      u.status || (u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT' ? 'Suspended' : 'Active');
    const nextStatus: 'Active' | 'Suspended' =
      currentStatus === 'Suspended' ? 'Active' : 'Suspended';

    try {
      if (isFirestoreReadyForAuth()) {
        await superAdminUpdateMemberInFirestore(
          u.uid || '',
          u.companyCode || activeCompanyCode,
          {
            email: u.email,
            role: u.role,
            shift: u.shift,
            status: nextStatus,
          }
        );
      }
      updateLocalSuperAdminUser(u.id, u.email, u.companyCode || activeCompanyCode, {
        role: u.role,
        shift: u.shift,
        status: nextStatus,
      });

      setStatusBanner({
        type: nextStatus === 'Suspended' ? 'warning' : 'success',
        text: `User account ${u.email} is now marked as [${nextStatus}].`,
      });
      await fetchOverview();
    } catch (err) {
      console.error('Failed to toggle user status in Firestore:', err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to update user ${u.email}: ${formatFirestoreErrorForUi(err)}`,
      });
    }
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSub) return;
    setSavingSub(true);
    try {
      if (isFirestoreReadyForAuth()) {
        await superAdminUpdateSubscriptionInFirestore(editingSub.companyCode, editingSub);
      }
      updateLocalCompanySubscription(editingSub.companyCode, editingSub);

      setStatusBanner({
        type: 'success',
        text: `Saved [${editingSub.plan}] subscription & usage limits for ${editingSub.companyName} (${editingSub.companyCode}).`,
      });
      setEditingSub(null);
      await fetchOverview();
    } catch (err) {
      console.error('Failed to save subscription in Firestore:', err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to save subscription for ${editingSub.companyCode}: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      setSavingSub(false);
    }
  };

  const handleTriggerManualBackup = async (targetCode: string) => {
    setRunningBackup(true);
    try {
      let backupPayload: any = null;
      if (isFirestoreReadyForAuth()) {
        if (targetCode === 'ALL') {
          const fsOverview = await fetchSuperAdminOverviewFromFirestore();
          const fsStates = await fetchAllWorkspacesForBackupFromFirestore();
          backupPayload = {
            backupTimestamp: new Date().toISOString(),
            scope: 'ALL',
            triggeredBy: superAdminEmail,
            data: fsOverview,
            allCompanyStates: fsStates,
          };
        } else {
          const singleState = await inspectCompanyWorkspaceFromFirestore(targetCode);
          backupPayload = {
            backupTimestamp: new Date().toISOString(),
            scope: targetCode,
            triggeredBy: superAdminEmail,
            data: singleState,
          };
        }
      } else {
        backupPayload = {
          backupTimestamp: new Date().toISOString(),
          scope: targetCode,
          triggeredBy: superAdminEmail,
          data:
            targetCode === 'ALL'
              ? overview
              : loadLocalPlantState(undefined, { companyCode: targetCode }),
        };
        if (targetCode === 'ALL') {
          backupPayload.allCompanyStates = getAllLocalStorageCompanyStates();
        }
      }

      recordLocalBackupTimestamp();

      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      a.href = url;
      a.download = `MAINTEX-BACKUP-${targetCode}-${dateStamp}.json`;
      a.click();
      URL.revokeObjectURL(url);

      setStatusBanner({
        type: 'success',
        text: `Manual Firestore backup completed & downloaded for [${targetCode === 'ALL' ? 'All Registered Companies' : targetCode}].`,
      });
      await fetchOverview();
    } catch (err) {
      console.error('Manual Firestore backup failed:', err);
      setStatusBanner({
        type: 'warning',
        text: `Manual Firestore backup failed: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      setRunningBackup(false);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeMessage.trim()) return;
    setPublishingNotice(true);
    try {
      if (isFirestoreReadyForAuth()) {
        await superAdminCreateAnnouncementInFirestore(
          {
            title: noticeTitle,
            message: noticeMessage,
            severity: noticeSeverity,
            targetCompanyCode: noticeTargetCompany,
          },
          superAdminEmail
        );
      }
      createLocalAnnouncement(
        {
          title: noticeTitle,
          message: noticeMessage,
          severity: noticeSeverity,
          targetCompanyCode: noticeTargetCompany,
        },
        superAdminEmail
      );

      setNoticeTitle('');
      setNoticeMessage('');
      setStatusBanner({
        type: 'success',
        text: `Global broadcast notice published to [${noticeTargetCompany === 'ALL' ? 'All Active Users' : noticeTargetCompany}].`,
      });
      await fetchOverview();
      await onRefreshGlobalState();
    } catch (err) {
      console.error('Failed to publish announcement to Firestore:', err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to publish broadcast notice: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      setPublishingNotice(false);
    }
  };

  const handleToggleAnnouncement = async (item: GlobalAnnouncementItem) => {
    const nextActive = !item.active;
    try {
      if (isFirestoreReadyForAuth()) {
        await superAdminToggleAnnouncementInFirestore(item.id, nextActive);
      }
      toggleLocalAnnouncement(item.id, nextActive);
      await fetchOverview();
      await onRefreshGlobalState();
    } catch (err) {
      console.error('Failed to toggle announcement in Firestore:', err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to update announcement status: ${formatFirestoreErrorForUi(err)}`,
      });
    }
  };

  const handleDeleteAnnouncement = async (id: number) => {
    try {
      if (isFirestoreReadyForAuth()) {
        await superAdminDeleteAnnouncementInFirestore(id);
      }
      deleteLocalAnnouncement(id);
      await fetchOverview();
      await onRefreshGlobalState();
    } catch (err) {
      console.error('Failed to delete announcement in Firestore:', err);
      setStatusBanner({
        type: 'warning',
        text: `Failed to delete announcement: ${formatFirestoreErrorForUi(err)}`,
      });
    }
  };

  const handleExportAuditLogsCsv = () => {
    const headers = [
      'ID',
      'Timestamp',
      'CompanyCode',
      'ActorEmail',
      'ActorRole',
      'Module',
      'Action',
      'EntityCode',
      'Details',
      'IP/Session',
    ];
    const rows = filteredLogs.map((l) => [
      l.id,
      l.createdAt,
      l.companyCode || 'GLOBAL',
      l.actorEmail,
      l.actorRole,
      l.module,
      l.action,
      l.entityCode,
      `"${(l.details || '').replace(/"/g, '""')}"`,
      l.ipAddress || 'Verified Token',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MAINTEX-GLOBAL-AUDIT-LOG-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pendingUpdateCount = overview.updateRequests.filter(
    (r) => r.status === 'Pending Review' || r.status === 'In Progress'
  ).length;

  const activeBroadcastCount = overview.announcements.filter((a) => a.active).length;

  const uniqueDirectoryUsers = useMemo(() => {
    const map = new Map<string, PlantUser>();
    for (const u of overview.allUsers) {
      const cleanEmail = (u.email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@') || isDemoOrPlaceholderEmail(cleanEmail)) continue;
      if (!map.has(cleanEmail)) {
        map.set(cleanEmail, u);
      }
    }
    return Array.from(map.values());
  }, [overview.allUsers]);

  const eligibleRecipientUsers = useMemo(() => {
    return uniqueDirectoryUsers.filter((u) => {
      const isSusp = u.status === 'Suspended' || u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT';
      if (excludeSuspendedUsers && isSusp) return false;
      if (emailTargetMode === 'BY_COMPANY') {
        if (emailCompanyFilter !== 'ALL' && u.companyCode !== emailCompanyFilter) return false;
      } else if (emailTargetMode === 'BY_ROLE') {
        if (u.role !== emailRoleFilter) return false;
      }
      return true;
    });
  }, [
    uniqueDirectoryUsers,
    excludeSuspendedUsers,
    emailTargetMode,
    emailCompanyFilter,
    emailRoleFilter,
  ]);

  const finalRecipientEmails = useMemo(() => {
    const baseEmails =
      emailTargetMode === 'MANUAL'
        ? manualSelectedEmails.filter((em) => !isDemoOrPlaceholderEmail(em))
        : eligibleRecipientUsers.map((u) => u.email.trim().toLowerCase());
    const extraList = extraRecipientEmails
      .split(/[,;\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@') && !isDemoOrPlaceholderEmail(s));
    return Array.from(new Set([...baseEmails, ...extraList]));
  }, [emailTargetMode, manualSelectedEmails, eligibleRecipientUsers, extraRecipientEmails]);

  const targetAudienceSummaryLabel = useMemo(() => {
    if (emailTargetMode === 'ALL_USERS') return 'All Active Registered Users';
    if (emailTargetMode === 'BY_COMPANY')
      return emailCompanyFilter === 'ALL'
        ? 'All Companies'
        : `Company: ${emailCompanyFilter}`;
    if (emailTargetMode === 'BY_ROLE') return `Role: ${emailRoleFilter}`;
    return `Manual Selection (${finalRecipientEmails.length} Users)`;
  }, [emailTargetMode, emailCompanyFilter, emailRoleFilter, finalRecipientEmails.length]);

  const handleAttachmentFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const filesArray = Array.from(fileList);
    const readPromises = filesArray.map(
      (file) =>
        new Promise<EmailBroadcastAttachment>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const base64Data = result.includes(',') ? result.split(',')[1] : result;
            resolve({
              name: file.name,
              mimeType: file.type || 'application/octet-stream',
              sizeBytes: file.size,
              base64Data,
            });
          };
          reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
          reader.readAsDataURL(file);
        })
    );
    try {
      const loaded = await Promise.all(readPromises);
      setEmailAttachments((prev) => [...prev, ...loaded]);
    } catch {
      setStatusBanner({
        type: 'warning',
        text: 'Could not read one or more attached files. Please try again.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadEmlFile = (
    record: EmailBroadcastLogItem,
    attachmentsToEmbed: EmailBroadcastAttachment[] = []
  ) => {
    const boundary = `----=_MaintexBoundary_${Date.now()}`;
    const lines: string[] = [
      `From: "${record.senderName}" <${record.senderEmail}>`,
      `To: "${record.senderName}" <${record.senderEmail}>`,
      `Bcc: ${record.recipientEmails.join(', ')}`,
      `Subject: ${record.subject}`,
      `Date: ${new Date(record.sentAt).toUTCString()}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      record.bodyText,
      '',
      '---',
      `${record.senderName}`,
      `Official Email: ${record.senderEmail}`,
      '',
    ];

    for (const att of attachmentsToEmbed) {
      lines.push(`--${boundary}`);
      lines.push(`Content-Type: ${att.mimeType}; name="${att.name}"`);
      lines.push(`Content-Disposition: attachment; filename="${att.name}"`);
      lines.push('Content-Transfer-Encoding: base64');
      lines.push('');
      lines.push(att.base64Data || '');
      lines.push('');
    }

    lines.push(`--${boundary}--`);
    const blob = new Blob([lines.join('\r\n')], { type: 'message/rfc822;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${record.broadcastCode}-MAINTEX-ADMINISTRATION.eml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const buildGmailComposeUrl = (
    recipients: string[],
    subject: string,
    bodyText: string,
    attachmentNames: string[] = []
  ) => {
    const attachmentNote =
      attachmentNames.length > 0
        ? `\n\n[Attached Files: ${attachmentNames.join(', ')}]`
        : '';
    const fullFooter = `\n\n---\n${OFFICIAL_SENDER_NAME}\nOfficial Email: ${OFFICIAL_SENDER_EMAIL}`;
    const params = new URLSearchParams({
      view: 'cm',
      fs: '1',
      tf: '1',
      authuser: OFFICIAL_SENDER_EMAIL,
      to: OFFICIAL_SENDER_EMAIL,
      bcc: recipients.join(','),
      su: subject,
      body: `${bodyText}${attachmentNote}${fullFooter}`,
    });
    return `https://mail.google.com/mail/?${params.toString()}`;
  };

  const handleConfirmAndSendMassEmail = async () => {
    if (!emailSubject.trim() || !emailBodyText.trim() || finalRecipientEmails.length === 0) {
      return;
    }
    setSendingEmailBroadcast(true);
    const currentAttachments = [...emailAttachments];
    try {
      let serverRecord: EmailBroadcastLogItem | null = null;
      try {
        const res = await authedFetch('/api/super-admin/email-broadcast', {
          method: 'POST',
          body: JSON.stringify({
            subject: emailSubject.trim(),
            bodyText: emailBodyText.trim(),
            targetAudienceLabel: targetAudienceSummaryLabel,
            recipientEmails: finalRecipientEmails,
            attachments: currentAttachments,
          }),
        });
        if (res.ok) {
          serverRecord = await res.json();
        }
      } catch {
        // fallback handled below
      }

      const localRec = recordLocalEmailBroadcast(
        {
          subject: emailSubject.trim(),
          bodyText: emailBodyText.trim(),
          targetAudienceLabel: targetAudienceSummaryLabel,
          recipientEmails: finalRecipientEmails,
          attachments: currentAttachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
          })),
          deliveryMode: serverRecord?.deliveryMode || 'QUEUED_GMAIL_DISPATCH',
          broadcastCode: serverRecord?.broadcastCode,
        },
        superAdminEmail
      );

      const finalRecord = serverRecord || localRec;
      if (isFirestoreReadyForAuth()) {
        await superAdminRecordEmailBroadcastInFirestore(finalRecord, superAdminEmail);
      }
      setLastDispatchedRecord({
        record: finalRecord,
        attachments: currentAttachments,
      });
      setConfirmSendModalOpen(false);
      setEmailStep(0);
      setStatusBanner({
        type: 'success',
        text:
          finalRecord.deliveryMode === 'SMTP_VERIFIED'
            ? `Mass Email [${finalRecord.broadcastCode}] sent via "${OFFICIAL_SENDER_NAME} <${OFFICIAL_SENDER_EMAIL}>" to ${finalRecord.recipientCount} user(s) in BCC!`
            : `Mass Email [${finalRecord.broadcastCode}] prepared from "${OFFICIAL_SENDER_NAME} <${OFFICIAL_SENDER_EMAIL}>" for ${finalRecord.recipientCount} user(s). Click "Open in Gmail" below to dispatch!`,
      });
      setEmailSubject('');
      setEmailBodyText('');
      setEmailAttachments([]);
      await fetchOverview();
      await onRefreshGlobalState();
    } catch (err) {
      console.error('Failed to record email broadcast in Firestore:', err);
      setConfirmSendModalOpen(false);
      setStatusBanner({
        type: 'warning',
        text: `Failed to save email broadcast to Cloud Firestore: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      setSendingEmailBroadcast(false);
    }
  };

  const SIDEBAR_TABS: {
    id: SuperAdminTabId;
    label: string;
    subtitle: string;
    icon: React.FC<any>;
    badge?: number | string;
  }[] = [
    {
      id: 'overview',
      label: 'Executive Overview',
      subtitle: 'KPIs & Controls',
      icon: LayoutDashboard,
    },
    {
      id: 'email-broadcast',
      label: 'Mass Email Broadcast',
      subtitle: 'MAINTEX Mail (BCC)',
      icon: Mail,
      badge: uniqueDirectoryUsers.length,
    },
    {
      id: 'users',
      label: 'All User Directory',
      subtitle: 'Roles & Access Status',
      icon: Users,
      badge: overview.allUsers.length,
    },
    {
      id: 'companies',
      label: 'All Company List',
      subtitle: 'Workspaces & Bypass',
      icon: Building2,
      badge: overview.companies.length,
    },
    {
      id: 'subscriptions',
      label: 'Plans & Usage Quotas',
      subtitle: 'Tier & Limit Control',
      icon: CreditCard,
    },
    {
      id: 'health',
      label: 'System Health & Backups',
      subtitle: 'Firestore & Snapshots',
      icon: Database,
      badge: overview.systemHealth.totalRecordsCount,
    },
    {
      id: 'data-backup',
      label: 'Data & Backup',
      subtitle: 'Sync, Rules & PDF',
      icon: ShieldCheck,
      badge: needsRulesAttention
        ? '!'
        : syncStatus.pendingCount > 0
        ? syncStatus.pendingCount
        : undefined,
    },
    {
      id: 'audit',
      label: 'Global Audit Trail',
      subtitle: 'Cross-Company Logs',
      icon: Activity,
      badge: overview.globalLogs.length,
    },
    {
      id: 'announcements',
      label: 'Notices & Approvals',
      subtitle: 'Banners & Requests',
      icon: Megaphone,
      badge: pendingUpdateCount > 0 ? pendingUpdateCount : activeBroadcastCount,
    },
  ];

  const activeTabMeta = SIDEBAR_TABS.find((t) => t.id === activeTab) || SIDEBAR_TABS[0];

  const handleRestoreJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (isFirestoreReadyForAuth()) {
        await superAdminRestoreBackupToFirestore(json);
      }
      const result = restoreLocalPlantStateFromBackup(json);

      if (result.success) {
        setStatusBanner({
          type: 'success',
          text: `Backup restored cleanly! (${result.restoredCompanies.length || 1} company profile, ${result.userCount} users, ${result.machineCount} machines)`,
        });
        await fetchOverview();
        await onRefreshGlobalState();
      } else {
        setStatusBanner({
          type: 'warning',
          text: `Restore failed: ${result.message}`,
        });
      }
    } catch (err: any) {
      console.error('Backup restore to Firestore failed:', err);
      setStatusBanner({
        type: 'warning',
        text: `Restore failed: ${formatFirestoreErrorForUi(err)}`,
      });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={activeCompanyCode || 'Platform Root'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        onBack={activeTab !== 'overview' ? () => setActiveTab('overview') : undefined}
        segments={[
          {
            id: 'super-admin',
            label: 'Super Admin',
            onClick: activeTab !== 'overview' ? () => setActiveTab('overview') : undefined,
          },
          ...(activeTab !== 'overview' ? [{ id: activeTab, label: activeTabMeta.label }] : []),
        ]}
        rightSlot={
          <StatusBadge
            tone={overview.systemHealth.dbStatus === 'Connected' ? 'success' : 'warning'}
          >
            Firestore: {overview.systemHealth.dbStatus}
          </StatusBadge>
        }
      />

      <PageHeader
        title="Super Admin Command Center"
        description={`Root Account: ${superAdminEmail} — Multi-company governance, user RBAC, backups, and official broadcasts.`}
        icon={<ShieldCheck className="w-5 h-5" />}
        actions={
          <>
            <button
              type="button"
              onClick={() => setActiveTab('email-broadcast')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Mass Email ({uniqueDirectoryUsers.length})</span>
            </button>
            <button
              type="button"
              onClick={fetchOverview}
              disabled={loadingOverview}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[40px] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => handleTriggerManualBackup('ALL')}
              disabled={runningBackup}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--accent-text)] min-h-[40px] cursor-pointer"
            >
              <HardDriveDownload className="w-3.5 h-3.5" />
              <span>{runningBackup ? 'Backing Up...' : 'Backup All (.JSON)'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenCreateCompanyModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Company</span>
            </button>
          </>
        }
      />

      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl flex items-center justify-between gap-3 text-xs font-medium ${
            statusBanner.type === 'warning'
              ? 'cmms-badge-warning'
              : statusBanner.type === 'info'
              ? 'cmms-badge-info'
              : 'cmms-badge-success'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="break-words">{statusBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-xs underline font-mono-tech shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Dedicated Responsive Super Admin Folder Navigation + Main Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-3 cmms-card p-3 space-y-1.5">
          <div className="px-2.5 py-2 border-b border-[var(--border-color)] flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Admin Folders
            </span>
            <span className="text-xs font-mono-tech text-[var(--text-muted)]">
              {SIDEBAR_TABS.length}
            </span>
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar pt-1">
            {SIDEBAR_TABS.map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`text-left px-3 py-2.5 rounded-lg transition-colors flex items-center justify-between gap-2 whitespace-nowrap lg:whitespace-normal shrink-0 lg:w-full min-h-[42px] cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isSelected ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{tab.label}</div>
                      <div className="text-xs text-[var(--text-muted)] hidden xl:block truncate">
                        {tab.subtitle}
                      </div>
                    </div>
                  </div>
                  {tab.badge !== undefined && (
                    <span className="text-xs font-mono-tech font-semibold text-[var(--text-secondary)] shrink-0 tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Super Admin Viewport */}
        <section className="lg:col-span-9 space-y-5 min-w-0">
          {/* =================================================================
              TAB 1: OVERVIEW DASHBOARD
              ================================================================= */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="cmms-card p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Registered Companies</span>
                    <Building2 className="w-4 h-4 text-[var(--accent-color)]" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                      {overview.companies.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('companies')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Inspect All &rarr;
                    </button>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-muted)]">
                    Isolated workspaces via companyCode
                  </div>
                </div>

                <div className="cmms-card p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Total User Emails</span>
                    <Users className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                      {overview.allUsers.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('users')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Manage Users &rarr;
                    </button>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-muted)] tabular-nums">
                    {
                      overview.allUsers.filter(
                        (u) =>
                          u.status !== 'Suspended' && u.rlsPolicyLevel !== 'SUSPENDED_ACCOUNT'
                      ).length
                    }{' '}
                    Active &middot;{' '}
                    {
                      overview.allUsers.filter(
                        (u) =>
                          u.status === 'Suspended' || u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT'
                      ).length
                    }{' '}
                    Suspended
                  </div>
                </div>

                <div className="cmms-card p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Firestore Total Records</span>
                    <Database className="w-4 h-4 text-[var(--accent-color)]" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                      {overview.systemHealth.totalRecordsCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('health')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      DB Health &rarr;
                    </button>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-muted)] font-mono-tech tabular-nums">
                    Uptime: {formatUptime(overview.systemHealth.serverUptimeSeconds + liveUptimeOffset)}
                  </div>
                </div>

                <div className="cmms-card p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Active Subscriptions</span>
                    <CreditCard className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                      {overview.subscriptions.filter((s) => s.status === 'Active').length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('subscriptions')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Configure Plans &rarr;
                    </button>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-muted)]">
                    Free / Pro / Enterprise quota control
                  </div>
                </div>

                <div className="cmms-card p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Global Audit Events</span>
                    <Activity className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                      {overview.globalLogs.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('audit')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Audit Trail &rarr;
                    </button>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-muted)]">
                    Cross-company mutations &amp; logs
                  </div>
                </div>

                <div className="cmms-card p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Pending Update Approvals</span>
                    <MessageSquarePlus className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                      {pendingUpdateCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('announcements')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Review Queue &rarr;
                    </button>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-muted)] tabular-nums">
                    {activeBroadcastCount} active broadcast banner(s)
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <div className="cmms-card overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[var(--text-heading)]">
                      Registered Company Workspaces
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('companies')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      View All ({overview.companies.length})
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--border-color)]">
                    {overview.companies.length === 0 ? (
                      <EmptyState
                        icon={<Building2 className="w-6 h-6" />}
                        title="No companies registered yet"
                        description="Create a new isolated company workspace to onboard a plant."
                        actionLabel="New Company"
                        onAction={onOpenCreateCompanyModal}
                      />
                    ) : (
                      overview.companies.slice(0, 5).map((comp) => (
                        <div
                          key={comp.companyCode}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-secondary)]/50 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {comp.companyName}
                            </div>
                            <div className="text-xs font-mono-tech text-[var(--text-secondary)] truncate">
                              {comp.companyCode} &middot; {comp.userCount} Users &middot;{' '}
                              {comp.machineCount} Machines
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleInspectWorkspace(comp)}
                              className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-color)] min-h-[36px] cursor-pointer"
                            >
                              Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSelectCompanyWorkspace(comp.companyCode, comp.companyName)
                              }
                              className="px-3 py-1.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[36px] cursor-pointer"
                            >
                              Open &rarr;
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="cmms-card overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[var(--text-heading)]">
                      Latest Cross-Company Audit Events
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('audit')}
                      className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Full Audit Log
                    </button>
                  </div>
                  {overview.globalLogs.length === 0 ? (
                    <EmptyState
                      icon={<Activity className="w-6 h-6" />}
                      title="No audit events recorded yet"
                      description="Mutations across company workspaces will appear here automatically."
                    />
                  ) : (
                    <div className="divide-y divide-[var(--border-color)]">
                      {overview.globalLogs.slice(0, 5).map((log) => (
                        <div key={`${log.id}-${log.createdAt}`} className="px-4 py-3 space-y-0.5">
                          <div className="flex items-center justify-between text-xs font-mono-tech gap-2">
                            <span className="font-semibold text-[var(--accent-text)] truncate">
                              [{log.companyCode || 'GLOBAL'}] {log.action}
                            </span>
                            <span className="text-[var(--text-muted)] shrink-0 tabular-nums">
                              {new Date(log.createdAt).toLocaleTimeString()}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--text-primary)] truncate">
                            {log.details}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)] font-mono-tech truncate">
                            {log.actorEmail} &middot; {log.actorRole}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 2: MASS EMAIL BROADCAST (STEP-BY-STEP WORKFLOW)
              ================================================================= */}
          {activeTab === 'email-broadcast' && (
            <div className="space-y-5">
              {/* Official Sender Banner */}
              <div className="cmms-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 max-w-xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone="info" icon={<Mail className="w-3.5 h-3.5" />}>
                        {OFFICIAL_SENDER_NAME} &lt;{OFFICIAL_SENDER_EMAIL}&gt;
                      </StatusBadge>
                      <StatusBadge tone="success" icon={<ShieldCheck className="w-3.5 h-3.5" />}>
                        BCC Privacy Active
                      </StatusBadge>
                    </div>
                    <h3 className="text-base font-semibold text-[var(--text-heading)]">
                      Mass Email Broadcast &amp; File Attachment System
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Send official announcements and attachments using <strong>BCC</strong> privacy so users from separate facilities cannot see each other&apos;s email addresses.
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)] text-xs space-y-1 min-w-[230px]">
                    <div className="text-xs text-[var(--text-muted)]">Selected Audience</div>
                    <div className="text-lg font-semibold font-mono-tech text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {finalRecipientEmails.length} User(s) in BCC
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] truncate">
                      {targetAudienceSummaryLabel}
                    </div>
                  </div>
                </div>

                {lastDispatchedRecord && (
                  <div className="p-4 rounded-xl cmms-badge-success flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          Ready [{lastDispatchedRecord.record.broadcastCode}] — &ldquo;
                          {lastDispatchedRecord.record.subject}&rdquo; (
                          {lastDispatchedRecord.record.recipientCount} BCC)
                        </span>
                      </div>
                      <p className="text-xs opacity-90">
                        {lastDispatchedRecord.record.deliveryMode === 'SMTP_VERIFIED'
                          ? `Sent via "${OFFICIAL_SENDER_NAME} <${OFFICIAL_SENDER_EMAIL}>".`
                          : `Click "Open in Gmail" to send immediately from ${OFFICIAL_SENDER_EMAIL} with pre-filled BCC recipients.`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={buildGmailComposeUrl(
                          lastDispatchedRecord.record.recipientEmails,
                          lastDispatchedRecord.record.subject,
                          lastDispatchedRecord.record.bodyText,
                          lastDispatchedRecord.record.attachments.map((a) => a.name)
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px]"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Open in Gmail &amp; Send</span>
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          handleDownloadEmlFile(
                            lastDispatchedRecord.record,
                            lastDispatchedRecord.attachments
                          )
                        }
                        className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 min-h-[40px] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                        <span>Download .EML</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--border-color)]">
                  <FormStepHeader
                    steps={[
                      `Select Recipients (${finalRecipientEmails.length})`,
                      'Compose Email & Attachments',
                      'Preview & Dispatch',
                    ]}
                    currentStep={emailStep}
                    onStepClick={(idx) => setEmailStep(idx)}
                  />
                </div>
              </div>

              {/* Step 1: Audience Selection */}
              {emailStep === 0 && (
                <div className="cmms-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
                    <div>
                      <h4 className="text-sm font-semibold text-[var(--text-heading)]">
                        Step 1: Select Target Recipients (BCC)
                      </h4>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Choose all active users, filter by company or role, or select manually.
                      </p>
                    </div>
                    <StatusBadge tone="info">{finalRecipientEmails.length} Selected</StatusBadge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                    {[
                      { id: 'ALL_USERS', label: 'All Users' },
                      { id: 'BY_COMPANY', label: 'By Company' },
                      { id: 'BY_ROLE', label: 'By Role' },
                      { id: 'MANUAL', label: 'Manual Pick' },
                    ].map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          setEmailTargetMode(mode.id as any);
                          if (mode.id === 'MANUAL' && manualSelectedEmails.length === 0) {
                            setManualSelectedEmails(
                              eligibleRecipientUsers.map((u) => u.email.trim().toLowerCase())
                            );
                          }
                        }}
                        className={`p-3 rounded-lg border text-left font-semibold min-h-[44px] transition-colors cursor-pointer ${
                          emailTargetMode === mode.id
                            ? 'cmms-badge-info border-[var(--accent-color)]'
                            : 'bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  {emailTargetMode === 'BY_COMPANY' && (
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                        Target Company Workspace
                      </label>
                      <select
                        value={emailCompanyFilter}
                        onChange={(e) => setEmailCompanyFilter(e.target.value)}
                        className="w-full cmms-input px-3 py-2 text-xs font-mono-tech min-h-[42px]"
                      >
                        <option value="ALL">ALL REGISTERED COMPANIES</option>
                        {overview.companies.map((c) => (
                          <option key={c.companyCode} value={c.companyCode}>
                            {c.companyName} ({c.companyCode}) — {c.userCount} Users
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {emailTargetMode === 'BY_ROLE' && (
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                        Target User Role
                      </label>
                      <select
                        value={emailRoleFilter}
                        onChange={(e) => setEmailRoleFilter(e.target.value)}
                        className="w-full cmms-input px-3 py-2 text-xs min-h-[42px]"
                      >
                        {SUPER_ADMIN_ROLE_OPTIONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={excludeSuspendedUsers}
                      onChange={(e) => setExcludeSuspendedUsers(e.target.checked)}
                      className="rounded border-[var(--border-color)]"
                    />
                    <span>Exclude Suspended Accounts automatically</span>
                  </label>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-3" />
                        <input
                          type="text"
                          value={recipientSearchQuery}
                          onChange={(e) => setRecipientSearchQuery(e.target.value)}
                          placeholder="Filter user email or company..."
                          className="w-full cmms-input pl-8 pr-3 py-2 text-xs min-h-[40px]"
                        />
                      </div>
                      {emailTargetMode === 'MANUAL' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setManualSelectedEmails(
                                uniqueDirectoryUsers.map((u) => u.email.trim().toLowerCase())
                              )
                            }
                            className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[38px] cursor-pointer"
                          >
                            Select All
                          </button>
                          <button
                            type="button"
                            onClick={() => setManualSelectedEmails([])}
                            className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] min-h-[38px] cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="max-h-60 overflow-y-auto border border-[var(--border-color)] rounded-xl divide-y divide-[var(--border-color)] bg-[var(--bg-primary)]">
                      {uniqueDirectoryUsers
                        .filter((u) => {
                          const q = recipientSearchQuery.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            u.email.toLowerCase().includes(q) ||
                            (u.displayName || '').toLowerCase().includes(q) ||
                            (u.companyCode || '').toLowerCase().includes(q)
                          );
                        })
                        .map((u) => {
                          const emailLower = u.email.trim().toLowerCase();
                          const isChecked = finalRecipientEmails.includes(emailLower);
                          return (
                            <label
                              key={`${u.email}-${u.companyCode}`}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-[var(--bg-secondary)]/60 cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (emailTargetMode !== 'MANUAL') {
                                      const startSet = new Set(finalRecipientEmails);
                                      if (e.target.checked) startSet.add(emailLower);
                                      else startSet.delete(emailLower);
                                      setEmailTargetMode('MANUAL');
                                      setManualSelectedEmails(Array.from(startSet));
                                    } else {
                                      setManualSelectedEmails((prev) =>
                                        e.target.checked
                                          ? Array.from(new Set([...prev, emailLower]))
                                          : prev.filter((item) => item !== emailLower)
                                      );
                                    }
                                  }}
                                  className="rounded border-[var(--border-color)]"
                                />
                                <div className="min-w-0">
                                  <div className="font-mono-tech font-semibold text-[var(--text-primary)] truncate">
                                    {u.email}
                                  </div>
                                  <div className="text-xs text-[var(--text-secondary)] truncate">
                                    {u.displayName} &middot; {u.companyCode || 'GLOBAL'} &middot;{' '}
                                    {u.role}
                                  </div>
                                </div>
                              </div>
                              {isChecked && <StatusBadge tone="success">BCC</StatusBadge>}
                            </label>
                          );
                        })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Additional Recipient Emails (Optional, comma-separated)
                    </label>
                    <input
                      type="text"
                      value={extraRecipientEmails}
                      onChange={(e) => setExtraRecipientEmails(e.target.value)}
                      placeholder="e.g. director@company.com, manager@plant.com"
                      className="w-full cmms-input px-3.5 py-2 text-xs font-mono-tech min-h-[42px]"
                    />
                  </div>

                  <div className="pt-2 border-t border-[var(--border-color)] flex justify-end">
                    <button
                      type="button"
                      disabled={finalRecipientEmails.length === 0}
                      onClick={() => setEmailStep(1)}
                      className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer"
                    >
                      Next: Compose Email ({finalRecipientEmails.length} Recipients) &rarr;
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: Compose Official Email */}
              {emailStep === 1 && (
                <div className="cmms-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
                    <div>
                      <h4 className="text-sm font-semibold text-[var(--text-heading)]">
                        Step 2: Compose Official Email &amp; Attach Files
                      </h4>
                      <p className="text-xs text-[var(--text-secondary)]">
                        From: <span className="font-mono-tech font-semibold">{OFFICIAL_SENDER_NAME} &lt;{OFFICIAL_SENDER_EMAIL}&gt;</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowEmailPreview((prev) => !prev)}
                      className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 min-h-[38px] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                      <span>{showEmailPreview ? 'Hide Preview' : 'Inline Preview'}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--text-secondary)]">
                      Quick Official Templates:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        {
                          label: 'System Update Notice',
                          subject: 'Official System Update & New Features — MAINTEX CMMS',
                          body: `Dear Plant Administrators & Maintenance Engineers,\n\nNew updates and performance optimizations have been deployed on MAINTEX Industrial CMMS.\n\nHighlights:\n1. Improved asset hierarchy explorer and machine telemetry\n2. Print-ready work orders, gate passes, and purchase orders\n3. Enhanced multi-company workspace isolation\n\nPlease contact support if you need assistance.\n\nBest Regards,\n${OFFICIAL_SENDER_NAME}`,
                        },
                        {
                          label: 'Monthly PM Audit Directive',
                          subject: 'Monthly Preventive Maintenance & Store Audit Directive',
                          body: `Dear Plant Management & Maintenance Team,\n\nPlease ensure that all pending Preventive Maintenance (PM) schedules and Low Stock Spare Part requisitions for this month are updated in your company workspace.\n\nPlease find any attached guidelines or checklists with this email.\n\nBest Regards,\n${OFFICIAL_SENDER_NAME}`,
                        },
                        {
                          label: 'Database Maintenance Notice',
                          subject: 'Scheduled Cloud Database Backup & Maintenance Notice',
                          body: `Dear Users,\n\nRoutine cloud database backup and security upgrades have been completed successfully. All plant records remain intact and operational.\n\nBest Regards,\n${OFFICIAL_SENDER_NAME}`,
                        },
                      ].map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => {
                            setEmailSubject(tpl.subject);
                            setEmailBodyText(tpl.body);
                          }}
                          className="px-3 py-1.5 rounded-[6px] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] border border-[var(--border-color)] text-xs font-medium text-[var(--text-primary)] min-h-[36px] cursor-pointer"
                        >
                          + {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Email Subject *
                    </label>
                    <input
                      type="text"
                      required
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Write official email subject line..."
                      className="w-full cmms-input px-3.5 py-2 text-xs font-semibold min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Email Message Text *
                    </label>
                    <textarea
                      rows={6}
                      required
                      value={emailBodyText}
                      onChange={(e) => setEmailBodyText(e.target.value)}
                      placeholder="Write your message to all selected users here..."
                      className="w-full cmms-input px-3.5 py-2.5 text-xs leading-relaxed"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                        <Paperclip className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                        <span>
                          Attachments (PDF, Excel, Word, Images) — {emailAttachments.length} Attached
                        </span>
                      </label>
                      <label className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-1.5 min-h-[38px]">
                        <Plus className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                        <span>Attach Files</span>
                        <input
                          type="file"
                          multiple
                          onChange={handleAttachmentFilesChange}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {emailAttachments.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {emailAttachments.map((att, idx) => (
                          <div
                            key={`${att.name}-${idx}`}
                            className="px-3 py-2 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-color)] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Paperclip className="w-3.5 h-3.5 text-[var(--accent-color)] shrink-0" />
                              <div className="min-w-0">
                                <div className="font-semibold text-[var(--text-primary)] truncate">
                                  {att.name}
                                </div>
                                <div className="text-xs font-mono-tech text-[var(--text-muted)] tabular-nums">
                                  {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setEmailAttachments((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 rounded-lg hover:bg-[var(--bg-secondary)] text-red-500 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {showEmailPreview && (
                    <div className="p-4 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)] space-y-2">
                      <div className="text-xs font-semibold text-[var(--text-heading)]">
                        {emailSubject || '(No Subject Yet)'}
                      </div>
                      <div className="text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
                        {emailBodyText || '(Write your email body to preview here...)'}
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setEmailStep(0)}
                      className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-primary)] min-h-[42px] cursor-pointer"
                    >
                      &larr; Back to Recipients
                    </button>
                    <button
                      type="button"
                      disabled={!emailSubject.trim() || !emailBodyText.trim()}
                      onClick={() => setEmailStep(2)}
                      className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer"
                    >
                      Next: Preview &amp; Dispatch &rarr;
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Preview & Dispatch */}
              {emailStep === 2 && (
                <div className="cmms-card p-5 space-y-4">
                  <div className="border-b border-[var(--border-color)] pb-3">
                    <h4 className="text-sm font-semibold text-[var(--text-heading)]">
                      Step 3: Review Broadcast &amp; Dispatch
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Verify recipient count, subject line, and attachments before sending.
                    </p>
                  </div>

                  <div className="rounded-xl overflow-hidden border border-[var(--border-color)] bg-white text-slate-900">
                    <div className="bg-[#0070F3] text-white px-5 py-3.5">
                      <div className="text-xs font-mono-tech opacity-90">
                        OFFICIAL PLATFORM COMMUNICATION
                      </div>
                      <div className="text-base font-semibold mt-0.5">{OFFICIAL_SENDER_NAME}</div>
                      <div className="text-xs opacity-90 font-mono-tech">
                        &lt;{OFFICIAL_SENDER_EMAIL}&gt;
                      </div>
                    </div>
                    <div className="p-5 space-y-3 text-xs leading-relaxed">
                      <div className="font-semibold text-sm border-b border-slate-200 pb-2">
                        {emailSubject || '(No Subject Yet)'}
                      </div>
                      <div className="whitespace-pre-wrap text-slate-700">
                        {emailBodyText || '(Empty body)'}
                      </div>
                      {emailAttachments.length > 0 && (
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                          <strong>Attached Files ({emailAttachments.length}):</strong>
                          <ul className="list-disc list-inside mt-1">
                            {emailAttachments.map((a, i) => (
                              <li key={i}>
                                {a.name} ({Math.max(1, Math.round(a.sizeBytes / 1024))} KB)
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                    <div className="bg-slate-100 px-5 py-2.5 text-xs text-slate-600 border-t border-slate-200">
                      Recipients: <strong>{finalRecipientEmails.length} User(s) in BCC</strong> &middot; {targetAudienceSummaryLabel}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setEmailStep(1)}
                      className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-primary)] min-h-[42px] cursor-pointer"
                    >
                      &larr; Edit Message
                    </button>
                    <button
                      type="button"
                      disabled={
                        !emailSubject.trim() ||
                        !emailBodyText.trim() ||
                        finalRecipientEmails.length === 0
                      }
                      onClick={() => setConfirmSendModalOpen(true)}
                      className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--on-accent)] text-xs font-semibold inline-flex items-center gap-2 min-h-[42px] cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Confirm &amp; Send ({finalRecipientEmails.length} Users)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Sent Broadcast History */}
              <div className="cmms-card overflow-hidden">
                <div className="px-4 py-3.5 border-b border-[var(--border-color)]">
                  <h4 className="text-xs font-semibold text-[var(--text-heading)]">
                    Sent Mass Email History ({(overview.emailBroadcasts || []).length})
                  </h4>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Audit log of broadcasts sent from {OFFICIAL_SENDER_NAME} &lt;{OFFICIAL_SENDER_EMAIL}&gt;
                  </p>
                </div>

                {(overview.emailBroadcasts || []).length === 0 ? (
                  <EmptyState
                    icon={<Mail className="w-6 h-6" />}
                    title="No mass email broadcasts yet"
                    description="Complete steps 1-3 above to compose and log your first broadcast."
                  />
                ) : (
                  <>
                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {(overview.emailBroadcasts || []).map((b) => (
                        <div key={b.broadcastCode} className="p-4 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tech font-semibold text-[var(--accent-text)]">
                              {b.broadcastCode}
                            </span>
                            <StatusBadge tone="info">{b.recipientCount} BCC</StatusBadge>
                          </div>
                          <div className="font-semibold text-[var(--text-heading)]">{b.subject}</div>
                          <p className="text-[var(--text-secondary)] line-clamp-2">{b.bodyText}</p>
                          <div className="text-xs text-[var(--text-muted)] font-mono-tech">
                            {new Date(b.sentAt).toLocaleString()}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <a
                              href={buildGmailComposeUrl(
                                b.recipientEmails,
                                b.subject,
                                b.bodyText,
                                b.attachments.map((a) => a.name)
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[36px] inline-flex items-center"
                            >
                              Send via Gmail
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDownloadEmlFile(b)}
                              className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[36px] cursor-pointer"
                            >
                              Download .EML
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-mono-tech text-[var(--text-secondary)]">
                            <th className="py-2.5 px-4">Code &amp; Date</th>
                            <th className="py-2.5 px-3">Subject &amp; Message</th>
                            <th className="py-2.5 px-3">Audience &amp; BCC</th>
                            <th className="py-2.5 px-3">Attachments</th>
                            <th className="py-2.5 px-4 text-right">Dispatch</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)]">
                          {(overview.emailBroadcasts || []).map((b) => (
                            <tr
                              key={b.broadcastCode}
                              className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                            >
                              <td className="py-2.5 px-4 font-mono-tech">
                                <div className="font-semibold text-[var(--accent-text)]">
                                  {b.broadcastCode}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                                  {new Date(b.sentAt).toLocaleString()}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 max-w-xs">
                                <div className="font-semibold text-[var(--text-primary)] truncate">
                                  {b.subject}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] truncate">
                                  {b.bodyText}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                                  {b.recipientCount} Users (BCC)
                                </div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  {b.targetAudienceLabel}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                {b.attachments.length === 0 ? (
                                  <span className="text-xs text-[var(--text-muted)]">None</span>
                                ) : (
                                  <div className="space-y-0.5">
                                    {b.attachments.map((att, idx) => (
                                      <div
                                        key={idx}
                                        className="text-xs font-mono-tech text-[var(--text-primary)] truncate max-w-[160px]"
                                      >
                                        {att.name}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <a
                                    href={buildGmailComposeUrl(
                                      b.recipientEmails,
                                      b.subject,
                                      b.bodyText,
                                      b.attachments.map((a) => a.name)
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                                  >
                                    Send via Gmail
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadEmlFile(b)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                                  >
                                    .EML
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 3: ALL USER DIRECTORY
              ================================================================= */}
          {activeTab === 'users' && (
            <div className="cmms-card overflow-hidden">
              <div className="p-4 border-b border-[var(--border-color)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                    Registered User Directory ({filteredUsers.length})
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Manage roles, inspect last login timestamps, or suspend/activate accounts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-3" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search email or company..."
                      className="cmms-input pl-8 pr-8 py-2 text-xs w-full sm:w-52 min-h-[40px]"
                    />
                    {userSearch && (
                      <button
                        type="button"
                        onClick={() => setUserSearch('')}
                        className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    className="cmms-input px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="ALL">All Roles</option>
                    {SUPER_ADMIN_ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value)}
                    className="cmms-input px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="ALL">All Status</option>
                    <option value="Active">Active</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <EmptyState
                  icon={<Users className="w-6 h-6" />}
                  title="No matching users found"
                  description="Try clearing the search query or changing the role/status filters."
                />
              ) : (
                <>
                  {/* Mobile User Cards */}
                  <div className="md:hidden divide-y divide-[var(--border-color)]">
                    {filteredUsers.map((u) => {
                      const isSuspended =
                        u.status === 'Suspended' || u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT';
                      return (
                        <div key={`${u.id}-${u.email}-${u.companyCode}`} className="p-4 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-mono-tech font-semibold text-[var(--text-heading)] truncate">
                                {u.email}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)] truncate">
                                {u.displayName} &middot; {u.companyCode}
                              </div>
                            </div>
                            <StatusBadge tone={isSuspended ? 'critical' : 'success'}>
                              {isSuspended ? 'Suspended' : 'Active'}
                            </StatusBadge>
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            Role: <strong className="text-[var(--text-primary)]">{u.role}</strong> &middot;{' '}
                            <span className="font-mono-tech">{u.shift}</span>
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUser(u);
                                setEditUserRole(u.role);
                                setEditUserShift(u.shift || PLANT_SHIFTS[0]);
                                setEditUserStatus(isSuspended ? 'Suspended' : 'Active');
                              }}
                              className="flex-1 py-2 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 min-h-[40px] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit Role</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickToggleUserSuspend(u)}
                              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px] cursor-pointer ${
                                isSuspended ? 'cmms-badge-success' : 'cmms-badge-critical'
                              }`}
                            >
                              {isSuspended ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                              <span>{isSuspended ? 'Activate' : 'Suspend'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-mono-tech text-[var(--text-secondary)]">
                          <th className="py-2.5 px-4">User Email &amp; Name</th>
                          <th className="py-2.5 px-3">Company Workspace</th>
                          <th className="py-2.5 px-3">Role &amp; Shift</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Last Login</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)] text-xs">
                        {filteredUsers.map((u) => {
                          const isSuspended =
                            u.status === 'Suspended' || u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT';
                          return (
                            <tr
                              key={`${u.id}-${u.email}-${u.companyCode}`}
                              className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                            >
                              <td className="py-2.5 px-4">
                                <div className="font-mono-tech font-semibold text-[var(--text-primary)]">
                                  {u.email}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  {u.displayName}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-[var(--text-primary)]">
                                  {u.companyName || u.companyCode}
                                </div>
                                <div className="text-xs font-mono-tech text-[var(--accent-text)]">
                                  {u.companyCode}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-[var(--text-primary)]">{u.role}</div>
                                <div className="text-xs font-mono-tech text-[var(--text-secondary)]">
                                  {u.shift}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <StatusBadge tone={isSuspended ? 'critical' : 'success'}>
                                  {isSuspended ? 'Suspended' : 'Active'}
                                </StatusBadge>
                              </td>
                              <td className="py-2.5 px-3 font-mono-tech text-xs text-[var(--text-secondary)] tabular-nums">
                                {new Date(u.lastSyncedAt).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingUser(u);
                                      setEditUserRole(u.role);
                                      setEditUserShift(u.shift || PLANT_SHIFTS[0]);
                                      setEditUserStatus(isSuspended ? 'Suspended' : 'Active');
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:border-[var(--accent-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickToggleUserSuspend(u)}
                                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                      isSuspended ? 'cmms-badge-success' : 'cmms-badge-critical'
                                    }`}
                                  >
                                    {isSuspended ? (
                                      <>
                                        <UserCheck className="w-3 h-3" />
                                        <span>Activate</span>
                                      </>
                                    ) : (
                                      <>
                                        <UserX className="w-3 h-3" />
                                        <span>Suspend</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* =================================================================
              TAB 4: ALL COMPANY LIST (FULL INFO & WORKSPACE BYPASS)
              ================================================================= */}
          {activeTab === 'companies' && (
            <div className="space-y-4">
              <div className="cmms-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                    All Registered Companies ({filteredCompanies.length})
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Inspect plant data, restore JSON backups, or bypass directly into any workspace.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer min-h-[40px]">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore Backup (.JSON)</span>
                    <input
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={handleRestoreJsonFile}
                    />
                  </label>

                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-3" />
                    <input
                      type="text"
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                      placeholder="Filter company, code, location..."
                      className="cmms-input pl-8 pr-8 py-2 text-xs w-full sm:w-56 min-h-[40px]"
                    />
                    {companySearch && (
                      <button
                        type="button"
                        onClick={() => setCompanySearch('')}
                        className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label="Clear filter"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredCompanies.length === 0 ? (
                <EmptyState
                  icon={<Building2 className="w-6 h-6" />}
                  title="No matching companies"
                  description="Clear the search filter or create a new company workspace."
                  actionLabel="New Company"
                  onAction={onOpenCreateCompanyModal}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredCompanies.map((comp) => {
                    const isCurrent = comp.companyCode === activeCompanyCode;
                    const sub = overview.subscriptions.find(
                      (s) => s.companyCode === comp.companyCode
                    );
                    return (
                      <div
                        key={comp.companyCode}
                        className={`cmms-card p-5 flex flex-col justify-between space-y-4 ${
                          isCurrent ? 'ring-2 ring-[var(--accent-color)]' : ''
                        }`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h4 className="text-sm font-semibold text-[var(--text-heading)] truncate">
                                {comp.companyName}
                              </h4>
                              <div className="text-xs font-mono-tech text-[var(--accent-text)] font-semibold mt-0.5">
                                {comp.companyCode} &middot; {sub?.plan || 'Enterprise'}
                              </div>
                            </div>
                            <StatusBadge tone={isCurrent ? 'success' : 'neutral'}>
                              {isCurrent ? 'ACTIVE' : sub?.status || 'Active'}
                            </StatusBadge>
                          </div>

                          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                            <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                            <span className="truncate">
                              {comp.plantLocation || 'Industrial Zone, Bangladesh'}
                            </span>
                          </div>

                          <div className="text-xs text-[var(--text-secondary)] font-mono-tech truncate">
                            Admins:{' '}
                            {comp.plantAdmins.length > 0
                              ? comp.plantAdmins.join(', ')
                              : superAdminEmail}
                          </div>

                          <div className="pt-2.5 border-t border-[var(--border-color)] grid grid-cols-5 gap-2 text-center font-mono-tech tabular-nums">
                            <div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {comp.userCount}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">Users</div>
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {comp.departmentCount}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">Depts</div>
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {comp.machineCount}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">Machines</div>
                            </div>
                            <div>
                              <div
                                className={`text-sm font-semibold ${
                                  comp.openBreakdowns > 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {comp.openBreakdowns}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">Faults</div>
                            </div>
                            <div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {comp.sparePartCount}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">Spares</div>
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[var(--border-color)] space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleInspectWorkspace(comp)}
                              className="flex-1 py-2 px-3 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center gap-1.5 min-h-[40px] cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                              <span>Inspect</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSelectCompanyWorkspace(comp.companyCode, comp.companyName)
                              }
                              className="flex-1 py-2 px-3 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[40px] cursor-pointer"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              <span>Enter Workspace</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenScreenshotCard(comp.companyCode, comp.companyName)
                              }
                              title="Company Screenshot Card"
                              className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
                            >
                              <Camera className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteCode(
                                  confirmDeleteCode === comp.companyCode ? null : comp.companyCode
                                )
                              }
                              title="Delete Company Workspace"
                              className="p-2 rounded-lg cmms-badge-critical min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {confirmDeleteCode === comp.companyCode && (
                            <div className="p-3 rounded-lg cmms-badge-critical space-y-2 text-xs">
                              <div className="font-semibold">
                                Confirm permanent deletion of &ldquo;{comp.companyName}&rdquo; (
                                {comp.companyCode})?
                              </div>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCode(null)}
                                  className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-[var(--text-primary)] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingCode === comp.companyCode}
                                  onClick={async () => {
                                    setDeletingCode(comp.companyCode);
                                    try {
                                      await onDeleteCompanyProfile(
                                        comp.companyCode,
                                        comp.companyName
                                      );
                                      setConfirmDeleteCode(null);
                                      await fetchOverview();
                                    } finally {
                                      setDeletingCode(null);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
                                >
                                  {deletingCode === comp.companyCode
                                    ? 'Deleting...'
                                    : 'Confirm Delete'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* =================================================================
              TAB 5: SUBSCRIPTION & USAGE CONTROL
              ================================================================= */}
          {activeTab === 'subscriptions' && (
            <div className="space-y-4">
              <div className="cmms-card p-4">
                <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                  Subscription Plans, Expiration &amp; Resource Quota Control
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Assign Free, Pro, or Enterprise tiers and enforce maximum machines, users, and store item limits.
                </p>
              </div>

              <div className="cmms-card overflow-hidden">
                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-[var(--border-color)]">
                  {overview.subscriptions.map((sub) => {
                    const comp = overview.companies.find(
                      (c) => c.companyCode === sub.companyCode
                    );
                    const usedMachines = comp?.machineCount || 0;
                    const usedUsers = comp?.userCount || 1;
                    const usedStore = comp?.sparePartCount || 0;

                    return (
                      <div key={sub.companyCode} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-[var(--text-heading)]">
                              {sub.companyName}
                            </div>
                            <div className="text-xs font-mono-tech text-[var(--text-secondary)]">
                              {sub.companyCode} &middot; Exp: {sub.expiresAt}
                            </div>
                          </div>
                          <StatusBadge tone={sub.status === 'Active' ? 'success' : 'warning'}>
                            {sub.plan} &middot; {sub.status}
                          </StatusBadge>
                        </div>
                        <div className="grid grid-cols-3 gap-2 font-mono-tech text-xs tabular-nums">
                          <div>Machines: {usedMachines}/{sub.maxMachines}</div>
                          <div>Users: {usedUsers}/{sub.maxUsers}</div>
                          <div>Spares: {usedStore}/{sub.maxStoreItems}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingSub({ ...sub })}
                          className="w-full py-2 px-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 min-h-[40px] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                          <span>Configure Plan &amp; Quotas</span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-mono-tech text-[var(--text-secondary)]">
                        <th className="py-2.5 px-4">Company &amp; Location</th>
                        <th className="py-2.5 px-3">Plan Tier</th>
                        <th className="py-2.5 px-3">Status &amp; Expiry</th>
                        <th className="py-2.5 px-3">Machines Usage</th>
                        <th className="py-2.5 px-3">Users Usage</th>
                        <th className="py-2.5 px-3">Store Items</th>
                        <th className="py-2.5 px-4 text-right">Manage Quota</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)] text-xs">
                      {overview.subscriptions.map((sub) => {
                        const comp = overview.companies.find(
                          (c) => c.companyCode === sub.companyCode
                        );
                        const usedMachines = comp?.machineCount || 0;
                        const usedUsers = comp?.userCount || 1;
                        const usedStore = comp?.sparePartCount || 0;

                        return (
                          <tr
                            key={sub.companyCode}
                            className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[var(--text-primary)]">
                                {sub.companyName}
                              </div>
                              <div className="text-xs font-mono-tech text-[var(--text-secondary)]">
                                {sub.companyCode} &middot; {sub.plantLocation}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <StatusBadge tone="info">{sub.plan}</StatusBadge>
                            </td>
                            <td className="py-3 px-3 font-mono-tech tabular-nums">
                              <StatusBadge tone={sub.status === 'Active' ? 'success' : 'warning'}>
                                {sub.status}
                              </StatusBadge>
                              <div className="text-xs text-[var(--text-secondary)] mt-1">
                                Exp: {sub.expiresAt}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono-tech tabular-nums">
                              <div>
                                {usedMachines} / {sub.maxMachines}
                              </div>
                              <div className="w-24 h-1.5 bg-[var(--bg-secondary)] rounded overflow-hidden mt-1">
                                <div
                                  className="h-full bg-[var(--accent-color)]"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round((usedMachines / Math.max(1, sub.maxMachines)) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono-tech tabular-nums">
                              <div>
                                {usedUsers} / {sub.maxUsers}
                              </div>
                              <div className="w-24 h-1.5 bg-[var(--bg-secondary)] rounded overflow-hidden mt-1">
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round((usedUsers / Math.max(1, sub.maxUsers)) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono-tech tabular-nums">
                              <div>
                                {usedStore} / {sub.maxStoreItems}
                              </div>
                              <div className="w-24 h-1.5 bg-[var(--bg-secondary)] rounded overflow-hidden mt-1">
                                <div
                                  className="h-full bg-amber-500"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round((usedStore / Math.max(1, sub.maxStoreItems)) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => setEditingSub({ ...sub })}
                                className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:border-[var(--accent-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                                <span>Configure</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 6: SYSTEM HEALTH & DATABASE
              ================================================================= */}
          {activeTab === 'health' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="cmms-card p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Firestore Connection</span>
                    <Server className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="text-lg font-semibold font-mono-tech text-emerald-600 dark:text-emerald-400">
                    {overview.systemHealth.dbStatus}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {overview.systemHealth.databaseEngine}
                  </div>
                </div>

                <div className="cmms-card p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Total Firestore Records</span>
                    <Database className="w-4 h-4 text-[var(--accent-color)]" />
                  </div>
                  <div className="text-lg font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                    {overview.systemHealth.totalRecordsCount} Records
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    Across Firestore Collections
                  </div>
                </div>

                <div className="cmms-card p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Server Uptime &amp; Snapshot</span>
                    <Clock className="w-4 h-4 text-amber-500" />
                  </div>
                  <div className="text-lg font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                    {formatUptime(overview.systemHealth.serverUptimeSeconds + liveUptimeOffset)}
                  </div>
                  <div className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
                    Last Snapshot: {new Date(overview.systemHealth.lastBackupAt).toLocaleTimeString()}
                  </div>
                </div>
              </div>

              <div className="cmms-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 max-w-xl">
                  <h3 className="text-sm font-semibold text-[var(--text-heading)] flex items-center gap-2">
                    <HardDriveDownload className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>Manual Backup &amp; Snapshot Recovery</span>
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Export a complete JSON snapshot of all CMMS records for a single company or the entire cluster, or restore from an existing snapshot file.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={backupTargetCompany}
                    onChange={(e) => setBackupTargetCompany(e.target.value)}
                    className="cmms-input px-3 py-2 text-xs font-mono-tech min-h-[40px]"
                  >
                    <option value="ALL">ALL COMPANIES (Full Cluster)</option>
                    {overview.companies.map((c) => (
                      <option key={c.companyCode} value={c.companyCode}>
                        {c.companyName} ({c.companyCode})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleTriggerManualBackup(backupTargetCompany)}
                    disabled={runningBackup}
                    className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{runningBackup ? 'Generating...' : 'Download Backup (.JSON)'}</span>
                  </button>

                  <label className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer min-h-[40px]">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore (.JSON)</span>
                    <input
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={handleRestoreJsonFile}
                    />
                  </label>
                </div>
              </div>

              <div className="cmms-card overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text-heading)]">
                    Firestore Collection Breakdown
                  </h3>
                  <span className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
                    Total: {overview.systemHealth.totalRecordsCount}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-px bg-[var(--border-color)]">
                  {overview.systemHealth.tableBreakdown.map((tbl) => (
                    <div
                      key={tbl.tableName}
                      className="bg-[var(--bg-surface)] p-3.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-mono-tech text-[var(--text-secondary)] truncate">
                        {tbl.tableName}
                      </span>
                      <span className="text-sm font-semibold font-mono-tech text-[var(--text-heading)] tabular-nums">
                        {tbl.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 6B: DATA & BACKUP (LOCAL-FIRST SYNC, RULES & MONTHLY PDF)
              ================================================================= */}
          {activeTab === 'data-backup' && (
            <DataBackupPanel currentPlantState={currentPlantData} onNotify={onNotify} />
          )}

          {/* =================================================================
              TAB 7: GLOBAL AUDIT TRAIL & LOGS
              ================================================================= */}
          {activeTab === 'audit' && (
            <div className="cmms-card overflow-hidden">
              <div className="p-4 border-b border-[var(--border-color)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                    Global Real-Time Audit Trail ({filteredLogs.length})
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Cross-company immutable log of data creations, edits, deletions, and backups.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-3" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Search actor, action, entity..."
                      className="cmms-input pl-8 pr-8 py-2 text-xs w-full sm:w-52 min-h-[40px]"
                    />
                    {auditSearch && (
                      <button
                        type="button"
                        onClick={() => setAuditSearch('')}
                        className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    value={auditCompanyFilter}
                    onChange={(e) => setAuditCompanyFilter(e.target.value)}
                    className="cmms-input px-3 py-2 text-xs font-mono-tech min-h-[40px]"
                  >
                    <option value="ALL">All Companies</option>
                    {overview.companies.map((c) => (
                      <option key={c.companyCode} value={c.companyCode}>
                        {c.companyCode}
                      </option>
                    ))}
                  </select>
                  <select
                    value={auditModuleFilter}
                    onChange={(e) => setAuditModuleFilter(e.target.value)}
                    className="cmms-input px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="ALL">All Modules</option>
                    {auditModules.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleExportAuditLogsCsv}
                    className="px-3.5 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 min-h-[40px] cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <EmptyState
                  icon={<Activity className="w-6 h-6" />}
                  title="No matching audit events"
                  description="Clear filters or wait for new workspace activity."
                />
              ) : (
                <>
                  {/* Mobile Cards */}
                  <div className="md:hidden divide-y divide-[var(--border-color)]">
                    {filteredLogs.map((log) => (
                      <div key={`${log.id}-${log.createdAt}-${log.entityCode}`} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge tone="info">{log.companyCode || 'GLOBAL'}</StatusBadge>
                          <span className="text-xs font-mono-tech text-[var(--text-muted)] tabular-nums">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="font-mono-tech font-semibold text-[var(--text-heading)]">
                          {log.action} &middot; {log.entityCode}
                        </div>
                        <p className="text-[var(--text-primary)]">{log.details}</p>
                        <div className="text-xs font-mono-tech text-[var(--text-secondary)]">
                          {log.actorEmail} ({log.actorRole}) &middot; {log.module}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-mono-tech text-[var(--text-secondary)]">
                          <th className="py-2.5 px-4">Timestamp</th>
                          <th className="py-2.5 px-3">Company</th>
                          <th className="py-2.5 px-3">Actor Email &amp; Role</th>
                          <th className="py-2.5 px-3">Module &amp; Action</th>
                          <th className="py-2.5 px-3">Entity</th>
                          <th className="py-2.5 px-3">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)] text-xs">
                        {filteredLogs.map((log) => (
                          <tr
                            key={`${log.id}-${log.createdAt}-${log.entityCode}`}
                            className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                          >
                            <td className="py-2.5 px-4 font-mono-tech text-xs text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tech font-semibold text-[var(--accent-text)]">
                              {log.companyCode || 'GLOBAL'}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono-tech font-semibold text-[var(--text-primary)]">
                                {log.actorEmail}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {log.actorRole}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono-tech font-semibold text-[var(--text-primary)]">
                                {log.action}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {log.module}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono-tech text-[var(--accent-text)]">
                              {log.entityCode}
                            </td>
                            <td className="py-2.5 px-3 text-[var(--text-primary)] max-w-md">
                              {log.details}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* =================================================================
              TAB 8: SYSTEM ANNOUNCEMENTS & APPROVAL REQUESTS
              ================================================================= */}
          {activeTab === 'announcements' && (
            <div className="space-y-6">
              <div className="cmms-card p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-heading)] flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>Global Broadcast Banner System</span>
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Broadcast system notices, maintenance windows, or alerts to all companies or a specific workspace.
                  </p>
                </div>

                <form onSubmit={handlePublishAnnouncement} className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Announcement Title *
                      </label>
                      <input
                        type="text"
                        required
                        value={noticeTitle}
                        onChange={(e) => setNoticeTitle(e.target.value)}
                        placeholder="e.g. Scheduled Maintenance"
                        className="w-full cmms-input px-3 py-2 text-xs min-h-[40px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Severity Level
                      </label>
                      <select
                        value={noticeSeverity}
                        onChange={(e) =>
                          setNoticeSeverity(e.target.value as 'Info' | 'Warning' | 'Critical')
                        }
                        className="w-full cmms-input px-3 py-2 text-xs min-h-[40px]"
                      >
                        <option value="Info">Info (Blue Notice)</option>
                        <option value="Warning">Warning (Amber Alert)</option>
                        <option value="Critical">Critical (Red Urgent Banner)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Target Audience
                      </label>
                      <select
                        value={noticeTargetCompany}
                        onChange={(e) => setNoticeTargetCompany(e.target.value)}
                        className="w-full cmms-input px-3 py-2 text-xs font-mono-tech min-h-[40px]"
                      >
                        <option value="ALL">ALL COMPANIES (Global)</option>
                        {overview.companies.map((c) => (
                          <option key={c.companyCode} value={c.companyCode}>
                            {c.companyName} ({c.companyCode})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      required
                      value={noticeMessage}
                      onChange={(e) => setNoticeMessage(e.target.value)}
                      placeholder="Write broadcast banner message visible at the top of user screens..."
                      className="flex-1 cmms-input px-3.5 py-2 text-xs min-h-[42px]"
                    />
                    <button
                      type="submit"
                      disabled={publishingNotice}
                      className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold whitespace-nowrap min-h-[42px] cursor-pointer"
                    >
                      {publishingNotice ? 'Broadcasting...' : 'Publish Banner'}
                    </button>
                  </div>
                </form>

                <div className="pt-3 border-t border-[var(--border-color)] space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-secondary)]">
                    Configured Broadcast Banners ({overview.announcements.length})
                  </div>
                  {overview.announcements.length === 0 ? (
                    <div className="text-xs text-[var(--text-muted)] py-3">
                      No active broadcast banners configured.
                    </div>
                  ) : (
                    overview.announcements.map((item) => (
                      <div
                        key={item.id}
                        className={`p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs ${
                          item.severity === 'Critical'
                            ? 'cmms-badge-critical'
                            : item.severity === 'Warning'
                            ? 'cmms-badge-warning'
                            : 'cmms-badge-info'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-semibold flex flex-wrap items-center gap-2">
                            <span>{item.title}</span>
                            <span className="font-mono-tech text-xs opacity-85">
                              Target: {item.targetCompanyCode} &middot;{' '}
                              {item.active ? 'LIVE' : 'PAUSED'}
                            </span>
                          </div>
                          <div>{item.message}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleAnnouncement(item)}
                            className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[36px] cursor-pointer"
                          >
                            {item.active ? 'Pause' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAnnouncement(item.id)}
                            className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-red-600 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="cmms-card overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border-color)]">
                  <h3 className="text-sm font-semibold text-[var(--text-heading)] flex items-center gap-2">
                    <MessageSquarePlus className="w-4 h-4 text-emerald-500" />
                    <span>
                      Cross-Company Update &amp; Feature Requests ({overview.updateRequests.length})
                    </span>
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Review, approve, or reply to pending requests from Plant Admins and staff.
                  </p>
                </div>

                {overview.updateRequests.length === 0 ? (
                  <EmptyState
                    icon={<MessageSquarePlus className="w-6 h-6" />}
                    title="No update requests submitted"
                    description="Requests from companies will appear here for review."
                  />
                ) : (
                  <div className="divide-y divide-[var(--border-color)]">
                    {overview.updateRequests.map((req) => {
                      const replyVal =
                        replyDrafts[req.id] !== undefined
                          ? replyDrafts[req.id]
                          : req.superAdminReply || '';
                      const statusVal =
                        statusDrafts[req.id] !== undefined ? statusDrafts[req.id] : req.status;

                      return (
                        <div key={req.id} className="p-4 sm:p-5 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-mono-tech text-[var(--accent-text)] font-semibold">
                                {req.requestCode} &middot; {req.companyName} ({req.companyCode})
                                &middot; {req.targetModule}
                              </div>
                              <h4 className="text-sm font-semibold text-[var(--text-heading)] mt-0.5">
                                {req.title}
                              </h4>
                              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                                {req.description}
                              </p>
                            </div>
                            <StatusBadge
                              tone={
                                req.status === 'Completed / Live' || req.status === 'Approved'
                                  ? 'success'
                                  : req.status === 'Rejected'
                                  ? 'critical'
                                  : 'warning'
                              }
                            >
                              {req.status}
                            </StatusBadge>
                          </div>

                          <div className="text-xs font-mono-tech text-[var(--text-muted)]">
                            Submitted by: {req.senderName} ({req.senderEmail} &middot; {req.senderRole})
                            on {new Date(req.createdAt).toLocaleString()}
                          </div>

                          <div className="pt-2 grid grid-cols-1 md:grid-cols-4 gap-2.5">
                            <select
                              value={statusVal}
                              onChange={(e) =>
                                setStatusDrafts((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              className="cmms-input px-3 py-2 text-xs min-h-[40px]"
                            >
                              <option value="Pending Review">Pending Review</option>
                              <option value="Approved">Approved</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Completed / Live">Completed / Live</option>
                              <option value="Rejected">Rejected</option>
                            </select>
                            <input
                              type="text"
                              value={replyVal}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              placeholder="Write Super Admin approval note or response..."
                              className="md:col-span-2 cmms-input px-3 py-2 text-xs min-h-[40px]"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await onRespondToUpdateRequest(req.id, statusVal, replyVal);
                                setStatusBanner({
                                  type: 'success',
                                  text: `Updated request ${req.requestCode} to [${statusVal}].`,
                                });
                                await fetchOverview();
                              }}
                              className="py-2 px-3 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
                            >
                              Save Decision
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* CONFIRMATION MODAL FOR MASS EMAIL BROADCAST */}
      <ModalShell
        isOpen={confirmSendModalOpen}
        onClose={() => setConfirmSendModalOpen(false)}
        title="Confirm Mass Email Broadcast"
        subtitle={`${OFFICIAL_SENDER_NAME} <${OFFICIAL_SENDER_EMAIL}>`}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmSendModalOpen(false)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={sendingEmailBroadcast}
              onClick={handleConfirmAndSendMassEmail}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {sendingEmailBroadcast
                  ? 'Dispatching...'
                  : `Send to ${finalRecipientEmails.length} Users`}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-xl cmms-badge-info space-y-1">
            <div>
              From: <strong>{OFFICIAL_SENDER_NAME} &lt;{OFFICIAL_SENDER_EMAIL}&gt;</strong>
            </div>
            <div>
              Recipients (BCC): <strong>{finalRecipientEmails.length} User(s)</strong> (
              {targetAudienceSummaryLabel})
            </div>
            <div>
              Attachments: <strong>{emailAttachments.length} File(s)</strong>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Subject
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-color)] font-semibold text-[var(--text-primary)]">
              {emailSubject}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">
              BCC Recipient List ({finalRecipientEmails.length})
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-primary)] border border-[var(--border-color)] font-mono-tech text-xs text-[var(--text-secondary)] max-h-28 overflow-y-auto break-all">
              {finalRecipientEmails.join(', ')}
            </div>
          </div>
        </div>
      </ModalShell>

      {/* EDIT / SUSPEND USER MODAL */}
      <ModalShell
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="Edit User Role & Access Status"
        subtitle={editingUser ? `${editingUser.email} (${editingUser.companyCode})` : undefined}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="super-admin-edit-user-form"
              disabled={savingUser}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {savingUser ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        {editingUser && (
          <form id="super-admin-edit-user-form" onSubmit={handleSaveUserEdit} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Assigned Role
              </label>
              <select
                value={
                  (SUPER_ADMIN_ROLE_OPTIONS as readonly string[]).includes(editUserRole)
                    ? editUserRole
                    : '__CUSTOM__'
                }
                onChange={(e) => {
                  if (e.target.value === '__CUSTOM__') {
                    setEditUserRole(
                      (SUPER_ADMIN_ROLE_OPTIONS as readonly string[]).includes(editUserRole)
                        ? ''
                        : editUserRole
                    );
                  } else {
                    setEditUserRole(e.target.value);
                  }
                }}
                className="w-full cmms-input px-3 py-2 text-xs min-h-[42px]"
              >
                {SUPER_ADMIN_ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
                <option value="__CUSTOM__">Custom (Type industry role)</option>
              </select>
              {!(SUPER_ADMIN_ROLE_OPTIONS as readonly string[]).includes(editUserRole) && (
                <input
                  type="text"
                  maxLength={80}
                  required
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value)}
                  placeholder="Enter custom industry role title"
                  className="mt-2 w-full cmms-input px-3 py-2 text-xs min-h-[42px]"
                />
              )}
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Duty Shift
              </label>
              <select
                value={editUserShift}
                onChange={(e) => setEditUserShift(e.target.value)}
                className="w-full cmms-input px-3 py-2 text-xs font-mono-tech min-h-[42px]"
              >
                {PLANT_SHIFTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Account Status
              </label>
              <select
                value={editUserStatus}
                onChange={(e) => setEditUserStatus(e.target.value as 'Active' | 'Suspended')}
                className="w-full cmms-input px-3 py-2 text-xs min-h-[42px]"
              >
                <option value="Active">Active (Full Role Access)</option>
                <option value="Suspended">Suspended (Block Workspace Access)</option>
              </select>
            </div>
          </form>
        )}
      </ModalShell>

      {/* EDIT SUBSCRIPTION & USAGE QUOTAS MODAL */}
      <ModalShell
        isOpen={Boolean(editingSub)}
        onClose={() => setEditingSub(null)}
        title={editingSub ? `Configure Plan — ${editingSub.companyName}` : 'Configure Plan'}
        subtitle={editingSub?.companyCode}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingSub(null)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="super-admin-edit-sub-form"
              disabled={savingSub}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {savingSub ? 'Saving...' : 'Save Subscription & Quotas'}
            </button>
          </>
        }
      >
        {editingSub && (
          <form id="super-admin-edit-sub-form" onSubmit={handleSaveSubscription} className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                Quick Select Plan Preset
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['Free', 'Pro', 'Enterprise'] as SubscriptionPlanTier[]).map((tier) => {
                  const preset = PLAN_PRESETS[tier];
                  const selected = editingSub.plan === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() =>
                        setEditingSub({
                          ...editingSub,
                          plan: tier,
                          maxMachines: preset.maxMachines,
                          maxUsers: preset.maxUsers,
                          maxStoreItems: preset.maxStoreItems,
                        })
                      }
                      className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'cmms-badge-info border-[var(--accent-color)]'
                          : 'bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <div className="font-semibold text-[var(--text-heading)]">{tier}</div>
                      <div className="text-xs font-mono-tech mt-0.5">
                        {preset.maxMachines} Mach &middot; {preset.maxUsers} Users
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  Plant Location
                </label>
                <input
                  type="text"
                  value={editingSub.plantLocation}
                  onChange={(e) =>
                    setEditingSub({ ...editingSub, plantLocation: e.target.value })
                  }
                  className="w-full cmms-input px-3 py-2 text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  Subscription Status
                </label>
                <select
                  value={editingSub.status}
                  onChange={(e) =>
                    setEditingSub({
                      ...editingSub,
                      status: e.target.value as CompanySubscriptionConfig['status'],
                    })
                  }
                  className="w-full cmms-input px-3 py-2 text-xs min-h-[40px]"
                >
                  <option value="Active">Active</option>
                  <option value="Trial">Trial</option>
                  <option value="Past Due">Past Due</option>
                  <option value="Suspended">Suspended</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  Expires On
                </label>
                <input
                  type="date"
                  value={editingSub.expiresAt}
                  onChange={(e) => setEditingSub({ ...editingSub, expiresAt: e.target.value })}
                  className="w-full cmms-input px-2.5 py-2 font-mono-tech text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  Max Machines
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingSub.maxMachines}
                  onChange={(e) =>
                    setEditingSub({ ...editingSub, maxMachines: Number(e.target.value) })
                  }
                  className="w-full cmms-input px-2.5 py-2 font-mono-tech text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  Max Users
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingSub.maxUsers}
                  onChange={(e) =>
                    setEditingSub({ ...editingSub, maxUsers: Number(e.target.value) })
                  }
                  className="w-full cmms-input px-2.5 py-2 font-mono-tech text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                  Max Spares
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingSub.maxStoreItems}
                  onChange={(e) =>
                    setEditingSub({ ...editingSub, maxStoreItems: Number(e.target.value) })
                  }
                  className="w-full cmms-input px-2.5 py-2 font-mono-tech text-xs min-h-[40px]"
                />
              </div>
            </div>
          </form>
        )}
      </ModalShell>

      {/* WORKSPACE INSPECTOR MODAL */}
      <ModalShell
        isOpen={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={
          inspectTarget
            ? `Workspace Inspector — ${inspectTarget.companyName} (${inspectTarget.companyCode})`
            : 'Workspace Inspector'
        }
        subtitle="Read-only live data inspection or enter full workspace."
        maxWidthClass="max-w-4xl"
        footer={
          inspectTarget && (
            <>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const code = inspectTarget.companyCode;
                  const name = inspectTarget.companyName;
                  setInspectTarget(null);
                  onSelectCompanyWorkspace(code, name);
                }}
                className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
              >
                Enter Full Workspace &rarr;
              </button>
            </>
          )
        }
      >
        {inspectTarget && (
          inspectTarget.loading || !inspectTarget.data ? (
            <div className="py-12 text-center text-xs font-mono-tech text-[var(--text-secondary)]">
              Loading isolated workspace records for {inspectTarget.companyCode}...
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tech tabular-nums">
                <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]">
                  <div className="text-[var(--text-secondary)]">Users</div>
                  <div className="text-lg font-semibold text-[var(--text-heading)]">
                    {inspectTarget.data.users.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]">
                  <div className="text-[var(--text-secondary)]">Machines</div>
                  <div className="text-lg font-semibold text-[var(--text-heading)]">
                    {inspectTarget.data.machines.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]">
                  <div className="text-[var(--text-secondary)]">Breakdowns</div>
                  <div className="text-lg font-semibold text-[var(--text-heading)]">
                    {inspectTarget.data.breakdownLogs.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]">
                  <div className="text-[var(--text-secondary)]">Spare Parts</div>
                  <div className="text-lg font-semibold text-[var(--text-heading)]">
                    {inspectTarget.data.spareParts.length}
                  </div>
                </div>
              </div>

              <div>
                <div className="font-semibold text-[var(--text-heading)] mb-1.5">
                  Registered Users ({inspectTarget.data.users.length})
                </div>
                <div className="border border-[var(--border-color)] rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-secondary)] text-xs font-mono-tech text-[var(--text-secondary)]">
                        <th className="py-2 px-3">Email</th>
                        <th className="py-2 px-3">Role</th>
                        <th className="py-2 px-3">Shift</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)]">
                      {inspectTarget.data.users.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2 px-3 font-mono-tech">{u.email}</td>
                          <td className="py-2 px-3">{u.role}</td>
                          <td className="py-2 px-3 font-mono-tech">{u.shift}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="font-semibold text-[var(--text-heading)] mb-1.5">
                  Machines &amp; Fleet Status ({inspectTarget.data.machines.length})
                </div>
                {inspectTarget.data.machines.length === 0 ? (
                  <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)] text-[var(--text-secondary)]">
                    No machines registered in this workspace yet.
                  </div>
                ) : (
                  <div className="border border-[var(--border-color)] rounded-xl overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-secondary)] text-xs font-mono-tech text-[var(--text-secondary)]">
                          <th className="py-2 px-3">Code</th>
                          <th className="py-2 px-3">Machine Name</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Health</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)]">
                        {inspectTarget.data.machines.map((m) => (
                          <tr key={m.id}>
                            <td className="py-2 px-3 font-mono-tech">{m.code}</td>
                            <td className="py-2 px-3">{m.name}</td>
                            <td className="py-2 px-3 font-mono-tech">{m.status}</td>
                            <td className="py-2 px-3 font-mono-tech tabular-nums">{m.healthScore}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )
        )}
      </ModalShell>
    </div>
  );
};
