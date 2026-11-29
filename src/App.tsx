import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  Camera,
  CheckCircle2,
  ChevronsUpDown,
  ClipboardList,
  CloudUpload,
  Cpu,
  Download,
  FileText,
  FolderTree,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MessageSquarePlus,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AuthProvider, formatCompanyCode, useAuth } from './context/AuthContext.tsx';
import {
  CompanyDirectoryItem,
  NavSectionId,
  PLANT_ROLES,
  PLANT_SHIFTS,
  PlantStateData,
  SUPER_ADMIN_EMAILS,
  UpdateRequestItem,
  normalizeShiftLabel,
} from './types.ts';
import { DashboardScreen } from './components/DashboardScreen.tsx';
import { AssetFolderSelection, AssetsScreen } from './components/AssetsScreen.tsx';
import { MaintenanceScreen } from './components/MaintenanceScreen.tsx';
import { ComplaintsScreen } from './components/ComplaintsScreen.tsx';
import { StoreScreen } from './components/StoreScreen.tsx';
import { ProcurementScreen } from './components/ProcurementScreen.tsx';
import {
  ActivityLogScreen,
  DocumentsScreen,
  ReportsScreen,
  UsersScreen,
} from './components/ManagementScreens.tsx';
import { InstructionsBookScreen } from './components/InstructionsBookScreen.tsx';
import {
  CompanyScreenshotModal,
  UpdateRequestsScreen,
  downloadCompanyCardPng,
  findSimilarCompanies,
} from './components/CompanyPortalScreens.tsx';
import { SuperAdminPanel } from './components/SuperAdminPanel.tsx';
import {
  CollapsibleFormSection,
  ModalShell,
  StatusBadge,
} from './components/ui/CmmsPrimitives.tsx';
import {
  buildLocalCompaniesDirectory,
  isRetiredOrDeletedCompany,
  saveLocalPlantState,
} from './lib/clientFallbackStore.ts';
import { formatFirestoreErrorForUi } from './lib/firebase.ts';
import {
  CompanyLookupMatch,
  deleteCompanyFromFirestore,
  fetchMyForgotCodeRequestsFromFirestore,
  isFirestoreReadyForAuth,
  isValidCompanyCodeForDoc,
  loadPlantStateFromFirestore,
  lookupValidCompanyInFirestore,
  mutatePlantWorkspaceInFirestore,
  submitForgotCompanyCodeRequestInFirestore,
  subscribeToPlantWorkspace,
} from './lib/firestoreStore.ts';

const INITIAL_EMPTY_STATE: PlantStateData = {
  updateRequests: [],
  departments: [],
  users: [],
  sections: [],
  machines: [],
  components: [],
  spareParts: [],
  breakdownLogs: [],
  dailyMaintenance: [],
  preventiveSchedules: [],
  machineHistory: [],
  complaints: [],
  spareStock: [],
  stockIssues: [],
  stockReceives: [],
  lowStockAlerts: [],
  requisitions: [],
  approvals: [],
  purchaseHistory: [],
  activityLogs: [],
  documents: [],
  syncedAt: new Date().toISOString(),
};

type NavGroupId = 'Overview' | 'Plant Hierarchy' | 'Inventory & Supply' | 'Governance & Docs' | 'Support';

const NAV_ITEMS: {
  id: NavSectionId;
  label: string;
  group: NavGroupId;
  icon: React.FC<any>;
}[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: LayoutDashboard },
  { id: 'companies', label: 'Super Admin Panel', group: 'Overview', icon: ShieldCheck },
  { id: 'assets', label: 'Asset Hierarchy', group: 'Plant Hierarchy', icon: Cpu },
  { id: 'maintenance', label: 'Maintenance', group: 'Plant Hierarchy', icon: Wrench },
  { id: 'complaints', label: 'Complaints', group: 'Plant Hierarchy', icon: ShieldAlert },
  { id: 'store', label: 'Store & Inventory', group: 'Inventory & Supply', icon: Boxes },
  { id: 'procurement', label: 'Procurement', group: 'Inventory & Supply', icon: ClipboardList },
  { id: 'users', label: 'Departments & Crew', group: 'Governance & Docs', icon: Users },
  { id: 'reports', label: 'Reports & Analytics', group: 'Governance & Docs', icon: BarChart3 },
  { id: 'documents', label: 'Documents', group: 'Governance & Docs', icon: FileText },
  { id: 'activity', label: 'Activity Log', group: 'Governance & Docs', icon: Activity },
  { id: 'update-requests', label: 'Update Requests', group: 'Support', icon: MessageSquarePlus },
  { id: 'instructions', label: 'Instructions Book', group: 'Support', icon: BookOpen },
];

const NAV_GROUPS: NavGroupId[] = [
  'Overview',
  'Plant Hierarchy',
  'Inventory & Supply',
  'Governance & Docs',
  'Support',
];

const ROLE_DESCRIPTIONS: Record<string, string> = {
  'Plant Admin': 'Full factory setup, users, departments & all modules',
  'Maintenance Engineer': 'Breakdowns, PM schedules, repairs & machine history',
  'Production Supervisor': 'Daily machine inspections, floor monitoring & maintenance coordination',
  'Store Keeper': 'Catalog spare parts, issue stock & receive GRN',
  'Procurement Officer': 'Purchase requisitions, approvals & PO tracking',
};

const SCREENSHOT_ACK_PREFIX = 'cmms_screenshot_ack_v1_';

function hasTakenScreenshotForCompany(companyCode: string): boolean {
  try {
    return localStorage.getItem(`${SCREENSHOT_ACK_PREFIX}${companyCode}`) === '1';
  } catch {
    return false;
  }
}

function markScreenshotTakenForCompany(companyCode: string) {
  try {
    localStorage.setItem(`${SCREENSHOT_ACK_PREFIX}${companyCode}`, '1');
  } catch {
    // ignore
  }
}

interface GlobalSearchResult {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  onSelect: () => void;
}

function FactoryMaintenanceShell() {
  const {
    user,
    isFirebaseAuthenticated,
    loading,
    authError,
    knownGmailAccounts,
    workspaceProfile,
    savedCompanies,
    updateWorkspaceProfile,
    removeSavedCompanyProfile,
    signInWithGoogleAccountSelector,
    signInDirectWithGmail,
    switchGmailAccount,
    logoutCompany,
    logout,
    authedFetch,
  } = useAuth();

  const [activeNav, setActiveNav] = useState<NavSectionId>('dashboard');
  const [assetFocus, setAssetFocus] = useState<AssetFolderSelection | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('cmms_ui_theme_v1');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    try {
      localStorage.setItem('cmms_ui_theme_v1', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [plantData, setPlantData] = useState<PlantStateData>(INITIAL_EMPTY_STATE);
  const [syncing, setSyncing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showInlineCompanyForm, setShowInlineCompanyForm] = useState(false);
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showLoginGuideModal, setShowLoginGuideModal] = useState(false);
  const [showScreenshotModal, setShowScreenshotModal] = useState(false);
  const [screenshotTarget, setScreenshotTarget] = useState<{
    companyName: string;
    companyCode: string;
  } | null>(null);
  const [customGmailHint, setCustomGmailHint] = useState('');
  const [showMoreModal, setShowMoreModal] = useState(false);

  // Global Quick Search
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Login Screen / Landing Home Page form states (Sign In / Sign Up / Forgot Code)
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [loginCompanyName, setLoginCompanyName] = useState('');
  const [loginCompanyCode, setLoginCompanyCode] = useState('');
  const [loginRole, setLoginRole] = useState(workspaceProfile.selectedRole || PLANT_ROLES[0]);
  const [loginShift, setLoginShift] = useState(workspaceProfile.selectedShift || PLANT_SHIFTS[0]);
  const [loginValidationMsg, setLoginValidationMsg] = useState<string | null>(null);

  // Forgot Company Code state
  const [forgotCompanyName, setForgotCompanyName] = useState('');
  const [forgotNote, setForgotNote] = useState('');
  const [forgotMatchedCompany, setForgotMatchedCompany] = useState<CompanyLookupMatch | null>(null);
  const [forgotLookupMsg, setForgotLookupMsg] = useState<string | null>(null);
  const [forgotChecking, setForgotChecking] = useState(false);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);
  const [myForgotRequests, setMyForgotRequests] = useState<UpdateRequestItem[]>([]);

  // Switch Company Modal form state
  const [modalCompanyName, setModalCompanyName] = useState(workspaceProfile.companyName);
  const [modalCompanyCode, setModalCompanyCode] = useState(workspaceProfile.companyCode);
  const [modalRole, setModalRole] = useState(workspaceProfile.selectedRole || PLANT_ROLES[0]);
  const [modalShift, setModalShift] = useState(workspaceProfile.selectedShift || PLANT_SHIFTS[0]);

  const isWebsiteSuperAdmin = Boolean(
    user?.email &&
      SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === user.email!.toLowerCase())
  );

  useEffect(() => {
    if (!isWebsiteSuperAdmin && activeNav === 'companies') {
      setActiveNav('dashboard');
    }
  }, [isWebsiteSuperAdmin, activeNav]);

  const openSectionFolder = useCallback((sectionId: number) => {
    setAssetFocus({ sectionId, machineId: null, componentId: null, viewMode: 'folders' });
    setActiveNav('assets');
    setMobileMenuOpen(false);
  }, []);

  const openMachineFolder = useCallback(
    (machineId: number) => {
      const m = plantData.machines.find((x) => x.id === machineId);
      setAssetFocus({
        sectionId: m?.sectionId || null,
        machineId,
        componentId: null,
        viewMode: 'folders',
      });
      setActiveNav('assets');
      setMobileMenuOpen(false);
    },
    [plantData.machines]
  );

  // Global Quick Search Results across the active workspace
  const searchResults: GlobalSearchResult[] = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    const results: GlobalSearchResult[] = [];

    for (const sec of plantData.sections) {
      if (sec.name.toLowerCase().includes(q) || sec.code.toLowerCase().includes(q)) {
        results.push({
          id: `sec-${sec.id}`,
          category: 'Section Folder',
          title: `${sec.code} — ${sec.name}`,
          subtitle: sec.supervisor || sec.floorZone || 'Plant Section',
          onSelect: () => {
            openSectionFolder(sec.id);
            setGlobalQuery('');
            setSearchFocused(false);
          },
        });
      }
    }

    for (const m of plantData.machines) {
      if (
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.manufacturer.toLowerCase().includes(q)
      ) {
        results.push({
          id: `mach-${m.id}`,
          category: 'Machine Folder',
          title: `${m.code} — ${m.name}`,
          subtitle: `${m.status} · Health ${m.healthScore}%`,
          onSelect: () => {
            openMachineFolder(m.id);
            setGlobalQuery('');
            setSearchFocused(false);
          },
        });
      }
    }

    for (const part of plantData.spareParts) {
      if (part.name.toLowerCase().includes(q) || part.partNumber.toLowerCase().includes(q)) {
        results.push({
          id: `part-${part.id}`,
          category: 'Spare Part',
          title: `${part.partNumber} — ${part.name}`,
          subtitle: part.category,
          onSelect: () => {
            setActiveNav('store');
            setGlobalQuery('');
            setSearchFocused(false);
          },
        });
      }
    }

    for (const bd of plantData.breakdownLogs) {
      if (
        bd.ticketCode.toLowerCase().includes(q) ||
        bd.failureMode.toLowerCase().includes(q)
      ) {
        results.push({
          id: `bd-${bd.id}`,
          category: 'Breakdown',
          title: `${bd.ticketCode} — ${bd.failureMode}`,
          subtitle: `${bd.severity} · ${bd.status}`,
          onSelect: () => {
            setActiveNav('maintenance');
            setGlobalQuery('');
            setSearchFocused(false);
          },
        });
      }
    }

    for (const cmp of plantData.complaints) {
      if (cmp.complaintCode.toLowerCase().includes(q) || cmp.title.toLowerCase().includes(q)) {
        results.push({
          id: `cmp-${cmp.id}`,
          category: 'Complaint',
          title: `${cmp.complaintCode} — ${cmp.title}`,
          subtitle: cmp.workflowStage,
          onSelect: () => {
            setActiveNav('complaints');
            setGlobalQuery('');
            setSearchFocused(false);
          },
        });
      }
    }

    for (const req of plantData.requisitions) {
      if (req.reqNumber.toLowerCase().includes(q) || req.itemDescription.toLowerCase().includes(q)) {
        results.push({
          id: `req-${req.id}`,
          category: 'Requisition',
          title: `${req.reqNumber} — ${req.itemDescription}`,
          subtitle: req.status,
          onSelect: () => {
            setActiveNav('procurement');
            setGlobalQuery('');
            setSearchFocused(false);
          },
        });
      }
    }

    return results.slice(0, 10);
  }, [
    globalQuery,
    plantData.sections,
    plantData.machines,
    plantData.spareParts,
    plantData.breakdownLogs,
    plantData.complaints,
    plantData.requisitions,
    openSectionFolder,
    openMachineFolder,
  ]);

  // Only merge all companies across the platform when the logged-in user is Website Super Admin
  const allKnownCompanies: CompanyDirectoryItem[] = useMemo(() => {
    if (!isWebsiteSuperAdmin) {
      if (
        !workspaceProfile.companyCode ||
        isRetiredOrDeletedCompany(workspaceProfile.companyCode, workspaceProfile.companyName)
      ) {
        return [];
      }
      return [
        {
          companyCode: workspaceProfile.companyCode,
          companyName: workspaceProfile.companyName,
          plantAdmins: user?.email ? [user.email] : [],
          userCount: plantData.users.length || 1,
          departmentCount: plantData.departments.length,
          machineCount: plantData.machines.length,
          openBreakdowns: plantData.breakdownLogs.filter(
            (b) => b.status !== 'Resolved' && b.status !== 'Closed'
          ).length,
          sparePartCount: plantData.spareParts.length,
          lastActiveAt: plantData.syncedAt || new Date().toISOString(),
        },
      ];
    }

    const map = new Map<string, CompanyDirectoryItem>();
    const serverList = plantData.companyDirectory || [];
    const localList = buildLocalCompaniesDirectory();

    for (const item of serverList) {
      if (
        item.companyCode &&
        !isRetiredOrDeletedCompany(item.companyCode, item.companyName)
      ) {
        map.set(item.companyCode, item);
      }
    }
    for (const item of localList) {
      if (
        item.companyCode &&
        !map.has(item.companyCode) &&
        !isRetiredOrDeletedCompany(item.companyCode, item.companyName)
      ) {
        map.set(item.companyCode, item);
      }
    }
    for (const sc of savedCompanies) {
      if (
        sc.companyCode &&
        !map.has(sc.companyCode) &&
        !isRetiredOrDeletedCompany(sc.companyCode, sc.companyName)
      ) {
        map.set(sc.companyCode, {
          companyCode: sc.companyCode,
          companyName: sc.companyName,
          plantAdmins: [],
          userCount: 1,
          departmentCount: 0,
          machineCount: 0,
          openBreakdowns: 0,
          sparePartCount: 0,
          lastActiveAt: new Date().toISOString(),
        });
      }
    }
    if (
      workspaceProfile.companyCode &&
      !map.has(workspaceProfile.companyCode) &&
      !isRetiredOrDeletedCompany(workspaceProfile.companyCode, workspaceProfile.companyName)
    ) {
      map.set(workspaceProfile.companyCode, {
        companyCode: workspaceProfile.companyCode,
        companyName: workspaceProfile.companyName,
        plantAdmins: user?.email ? [user.email] : [],
        userCount: plantData.users.length || 1,
        departmentCount: plantData.departments.length,
        machineCount: plantData.machines.length,
        openBreakdowns: plantData.breakdownLogs.filter(
          (b) => b.status !== 'Resolved' && b.status !== 'Closed'
        ).length,
        sparePartCount: plantData.spareParts.length,
        lastActiveAt: plantData.syncedAt || new Date().toISOString(),
      });
    }
    return Array.from(map.values());
  }, [isWebsiteSuperAdmin, plantData, savedCompanies, workspaceProfile, user]);

  // Prompt Plant Admin to take a screenshot when they first log into or create a company profile
  useEffect(() => {
    if (!user) return;
    if (
      !workspaceProfile.companyCode ||
      isRetiredOrDeletedCompany(workspaceProfile.companyCode, workspaceProfile.companyName)
    ) {
      return;
    }
    const activeRole =
      plantData.currentUser?.role || workspaceProfile.selectedRole || PLANT_ROLES[0];
    if (
      activeRole.toLowerCase().includes('admin') &&
      !hasTakenScreenshotForCompany(workspaceProfile.companyCode)
    ) {
      setScreenshotTarget({
        companyName: workspaceProfile.companyName,
        companyCode: workspaceProfile.companyCode,
      });
      setShowScreenshotModal(true);
    }
  }, [user, workspaceProfile.companyCode, workspaceProfile.companyName, workspaceProfile.selectedRole, plantData.currentUser?.role]);

  const fetchPlantState = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    if (!workspaceProfile.companyCode) {
      setPlantData(INITIAL_EMPTY_STATE);
      return false;
    }
    setSyncing(true);
    setApiError(null);
    try {
      if (!isFirestoreReadyForAuth()) {
        const msg =
          'Cloud Firestore is not connected: Google Gmail verification is required to load or create companies in Cloud Firestore.';
        console.error(msg);
        setApiError(msg);
        setPlantData(INITIAL_EMPTY_STATE);
        return false;
      }

      const data = await loadPlantStateFromFirestore(
        workspaceProfile.companyCode,
        workspaceProfile.companyName,
        workspaceProfile.selectedRole,
        workspaceProfile.selectedShift
      );
      setPlantData(data);
      saveLocalPlantState(data, workspaceProfile.companyCode);
      return true;
    } catch (err: any) {
      console.error('Failed to load workspace from Cloud Firestore:', err);
      setApiError(formatFirestoreErrorForUi(err));
      return false;
    } finally {
      setSyncing(false);
    }
  }, [user, workspaceProfile]);

  useEffect(() => {
    if (!user) return;
    if (!workspaceProfile.companyCode) {
      setPlantData(INITIAL_EMPTY_STATE);
      return;
    }
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    setPlantData(INITIAL_EMPTY_STATE);

    const initAndSubscribe = async () => {
      const firestoreReady = await fetchPlantState();
      if (cancelled) return;
      if (firestoreReady && isFirestoreReadyForAuth() && workspaceProfile.companyCode) {
        unsubscribe = subscribeToPlantWorkspace(
          workspaceProfile.companyCode,
          (partial) => {
            setPlantData((prev) => {
              const next = { ...prev, ...partial };
              saveLocalPlantState(next, workspaceProfile.companyCode);
              return next;
            });
          },
          (err) => {
            console.error('Firestore real-time sync error:', err);
            setApiError(formatFirestoreErrorForUi(err));
          }
        );
      }
    };

    void initAndSubscribe();
    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [user, fetchPlantState, workspaceProfile.companyCode]);

  const handleSwitchProfileAndRole = async (updates: {
    companyName?: string;
    companyCode?: string;
    role?: string;
    shift?: string;
  }) => {
    const targetCode = formatCompanyCode(
      updates.companyCode ?? updates.companyName ?? workspaceProfile.companyCode
    );
    const targetName =
      (updates.companyName ?? workspaceProfile.companyName ?? '').trim() || targetCode;
    const targetRole = updates.role ?? workspaceProfile.selectedRole ?? PLANT_ROLES[0];
    const targetShift = updates.shift ?? workspaceProfile.selectedShift ?? PLANT_SHIFTS[0];

    if (!targetCode || !isValidCompanyCodeForDoc(targetCode) || isRetiredOrDeletedCompany(targetCode, targetName)) {
      const invalidMsg =
        'Invalid Company Access Code. Use 1-128 English letters, numbers, "-" or "_" (e.g. SQUARE-TEXTILES).';
      console.error('Company creation/switch validation error:', invalidMsg);
      setApiError(invalidMsg);
      throw new Error(invalidMsg);
    }

    if (!isFirestoreReadyForAuth()) {
      const authErrMsg =
        'Cloud Firestore write blocked: Please complete Google Gmail verification so the company profile and its data save directly to Cloud Firestore.';
      console.error(authErrMsg);
      setApiError(authErrMsg);
      throw new Error(authErrMsg);
    }

    setSyncing(true);
    setApiError(null);
    try {
      const freshState = await loadPlantStateFromFirestore(
        targetCode,
        targetName,
        targetRole,
        targetShift
      );
      updateWorkspaceProfile({
        companyName: targetName,
        companyCode: targetCode,
        selectedRole: targetRole,
        selectedShift: targetShift,
      });
      setPlantData(freshState);
      saveLocalPlantState(freshState, targetCode);
      setAssetFocus(null);
    } catch (err: any) {
      console.error('Failed to create or switch company profile in Cloud Firestore:', err);
      setApiError(formatFirestoreErrorForUi(err));
      throw err;
    } finally {
      setSyncing(false);
    }
  };

  const handleLogoutCompany = () => {
    logoutCompany();
    setPlantData(INITIAL_EMPTY_STATE);
    setApiError(null);
    setLoginCompanyName('');
    setLoginCompanyCode('');
    setModalCompanyName('');
    setModalCompanyCode('');
    setLoginValidationMsg(null);
    setForgotMatchedCompany(null);
    setForgotLookupMsg(null);
    setForgotSuccessMsg(null);
    setShowAccountModal(false);
    setShowCompanyModal(false);
    setMobileMenuOpen(false);
    setAssetFocus(null);
    setAuthMode('signin');
    setActiveNav('dashboard');
  };

  useEffect(() => {
    if ((!user || !workspaceProfile.companyCode) && authMode === 'forgot' && isFirebaseAuthenticated) {
      void fetchMyForgotCodeRequestsFromFirestore().then(setMyForgotRequests);
    }
  }, [user, workspaceProfile.companyCode, authMode, isFirebaseAuthenticated]);

  const handleCheckValidCompanyForForgotCode = async () => {
    const trimmedName = forgotCompanyName.trim();
    if (!trimmedName) {
      setForgotLookupMsg('Please enter your Company / Factory Name first.');
      setForgotMatchedCompany(null);
      return;
    }
    setForgotChecking(true);
    setForgotLookupMsg(null);
    setForgotSuccessMsg(null);
    setForgotMatchedCompany(null);
    try {
      if (!isFirestoreReadyForAuth()) {
        await signInWithGoogleAccountSelector();
      }
      const localKnown = [
        ...savedCompanies.map((c) => ({ companyCode: c.companyCode, companyName: c.companyName })),
        ...buildLocalCompaniesDirectory().map((c) => ({
          companyCode: c.companyCode,
          companyName: c.companyName,
        })),
      ];
      const match = await lookupValidCompanyInFirestore(trimmedName, localKnown);
      if (!match) {
        setForgotLookupMsg(
          isFirestoreReadyForAuth()
            ? 'No valid existing company profile matched that name. Please verify the spelling or go to Sign Up to create a new company.'
            : 'Gmail verification is required to verify existing companies in Cloud Firestore.'
        );
        return;
      }
      setForgotMatchedCompany(match);
      if (isFirestoreReadyForAuth()) {
        const prevReqs = await fetchMyForgotCodeRequestsFromFirestore();
        setMyForgotRequests(prevReqs);
      }
    } catch (err: any) {
      setForgotLookupMsg(formatFirestoreErrorForUi(err));
    } finally {
      setForgotChecking(false);
    }
  };

  const handleSubmitForgotCodeRequest = async () => {
    if (!forgotMatchedCompany) {
      setForgotLookupMsg('Please verify a valid existing company first.');
      return;
    }
    setForgotSubmitting(true);
    setForgotLookupMsg(null);
    setForgotSuccessMsg(null);
    try {
      if (!isFirestoreReadyForAuth()) {
        await signInWithGoogleAccountSelector();
      }
      if (!isFirestoreReadyForAuth()) {
        setForgotLookupMsg('Please complete Google Gmail verification to send a code recovery request.');
        return;
      }
      const created = await submitForgotCompanyCodeRequestInFirestore({
        companyCode: forgotMatchedCompany.companyCode,
        companyName: forgotMatchedCompany.companyName,
        requesterRole: loginRole,
        note:
          forgotNote.trim() ||
          `Requesting Company Access Code recovery for ${forgotMatchedCompany.companyName} (${loginRole}).`,
      });
      setMyForgotRequests((prev) => [created, ...prev]);
      setForgotSuccessMsg(
        `Forgot Code Request (${created.requestCode}) submitted for ${forgotMatchedCompany.companyName}. Super Admin / Plant Admin will review and reply here.`
      );
      setForgotNote('');
    } catch (err: any) {
      setForgotLookupMsg(formatFirestoreErrorForUi(err));
    } finally {
      setForgotSubmitting(false);
    }
  };

  const handleVerifyGmailAndLoginCompany = async (
    companyNameInput: string,
    companyCodeInput: string,
    roleInput: string,
    shiftInput: string,
    emailHint?: string
  ): Promise<boolean> => {
    const finalName = companyNameInput.trim() || companyCodeInput.trim();
    const finalCode = formatCompanyCode(companyCodeInput || companyNameInput);
    if (
      !finalName ||
      !finalCode ||
      !isValidCompanyCodeForDoc(finalCode) ||
      isRetiredOrDeletedCompany(finalCode, finalName)
    ) {
      const msg =
        'অনুগ্রহ করে আপনার কোম্পানি বা ফ্যাক্টরির আসল নাম ও ইংরেজি Access Code লিখুন (e.g. SQUARE-TEXTILES)।';
      console.error('Company login validation failed:', msg);
      setApiError(msg);
      return false;
    }
    setApiError(null);
    const ok = await signInWithGoogleAccountSelector(emailHint);
    if (!ok) {
      return false;
    }
    try {
      await handleSwitchProfileAndRole({
        companyName: finalName,
        companyCode: finalCode,
        role: roleInput,
        shift: shiftInput,
      });
      return true;
    } catch (err: any) {
      console.error('Failed to save company to Cloud Firestore after Gmail login:', err);
      setApiError(formatFirestoreErrorForUi(err));
      return false;
    }
  };

  const handleManualBackupSync = async () => {
    setSyncing(true);
    setApiError(null);
    const payload = {
      deviceLabel: navigator.userAgent.includes('Mobile')
        ? 'Mobile Phone Gmail Terminal'
        : 'Industrial Control Workstation',
    };
    try {
      if (isFirestoreReadyForAuth()) {
        if (!workspaceProfile.companyCode) {
          throw new Error('No active Company Access Code selected for Firestore sync.');
        }
        const updated = await mutatePlantWorkspaceInFirestore(
          '/api/sync-backup',
          'POST',
          payload,
          workspaceProfile.companyCode
        );
        setPlantData(updated);
        saveLocalPlantState(updated, workspaceProfile.companyCode);
        return;
      }

      setApiError(
        'Cloud Firestore sync requires verified Google Sign-In. Click "Verify Google Sign-In" to connect live cloud sync.'
      );
    } catch (err: any) {
      console.error('Firestore manual sync failed:', err);
      setApiError(formatFirestoreErrorForUi(err));
    } finally {
      setSyncing(false);
    }
  };

  const mutateAndRefresh = async (url: string, method: string, payload: any) => {
    setSyncing(true);
    setApiError(null);
    try {
      if (!isFirestoreReadyForAuth()) {
        throw new Error(
          'Cloud Firestore write blocked: Google Gmail verification is required to save plant records to Cloud Firestore.'
        );
      }
      if (!workspaceProfile.companyCode || !isValidCompanyCodeForDoc(workspaceProfile.companyCode)) {
        throw new Error('No valid active Company Access Code selected. Cannot save to Cloud Firestore.');
      }
      const freshState = await mutatePlantWorkspaceInFirestore(
        url,
        method,
        payload,
        workspaceProfile.companyCode
      );
      setPlantData((prev) => ({
        ...prev,
        ...freshState,
      }));
      saveLocalPlantState(freshState, workspaceProfile.companyCode);
    } catch (err: any) {
      console.error(`Firestore mutation failed (${method} ${url}):`, err);
      setApiError(formatFirestoreErrorForUi(err));
      throw err;
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteCompanyProfile = async (companyCode: string, _companyName: string) => {
    setSyncing(true);
    setApiError(null);
    try {
      if (isFirestoreReadyForAuth()) {
        await deleteCompanyFromFirestore(companyCode);
      }
      removeSavedCompanyProfile(companyCode);
      await fetchPlantState();
    } catch (err: any) {
      console.error('Failed to delete company profile from Firestore:', err);
      setApiError(formatFirestoreErrorForUi(err));
      throw err;
    } finally {
      setSyncing(false);
    }
  };

  const handleStartLoginWithProfile = async (emailHint?: string) => {
    const trimmedName = loginCompanyName.trim();
    const trimmedCode = formatCompanyCode(loginCompanyCode || trimmedName);
    if (!trimmedName || !trimmedCode || !isValidCompanyCodeForDoc(trimmedCode)) {
      setLoginValidationMsg(
        'অনুগ্রহ করে প্রথমে আপনার কোম্পানির নাম ও ইংরেজি অক্ষর/সংখ্যার Access Code লিখুন (e.g. SQUARE-TEXTILES)।'
      );
      return;
    }
    if (isRetiredOrDeletedCompany(trimmedCode, trimmedName)) {
      setLoginValidationMsg(
        '"Default Factory" এবং "Main Industrial Factory" ডিলিট করা হয়েছে। অনুগ্রহ করে আপনার নিজস্ব ফ্যাক্টরি বা কোম্পানির আসল নাম ও কোড লিখুন।'
      );
      return;
    }
    setLoginValidationMsg(null);
    const effectiveEmail = emailHint || customGmailHint.trim() || undefined;
    const ok = await signInWithGoogleAccountSelector(effectiveEmail);
    if (!ok) {
      return;
    }
    try {
      await handleSwitchProfileAndRole({
        companyName: trimmedName,
        companyCode: trimmedCode,
        role: loginRole,
        shift: loginShift,
      });
    } catch (err: any) {
      const formatted = formatFirestoreErrorForUi(err);
      console.error('Failed to create/login company in Cloud Firestore:', err);
      setLoginValidationMsg(formatted);
    }
  };

  const handleDirectGmailLogin = async (emailToUse?: string) => {
    const trimmedName = loginCompanyName.trim();
    const trimmedCode = formatCompanyCode(loginCompanyCode || trimmedName);
    if (!trimmedName || !trimmedCode) {
      setLoginValidationMsg('অনুগ্রহ করে প্রথমে আপনার নিজস্ব কোম্পানি বা ফ্যাক্টরির নাম ও কোড লিখুন (Please enter your Company / Factory Name & Code).');
      return;
    }
    if (isRetiredOrDeletedCompany(trimmedCode, trimmedName)) {
      setLoginValidationMsg(
        '"Default Factory" এবং "Main Industrial Factory" ডিলিট করা হয়েছে। অনুগ্রহ করে আপনার নিজস্ব ফ্যাক্টরি বা কোম্পানির আসল নাম ও কোড লিখুন।'
      );
      return;
    }
    const targetEmail = (emailToUse || customGmailHint).trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setLoginValidationMsg('অনুগ্রহ করে নিচের Gmail বক্সে আপনার পূর্ণ Gmail ঠিকানা লিখুন (যেমন: yourname@gmail.com)।');
      return;
    }
    setLoginValidationMsg(null);
    await signInDirectWithGmail(targetEmail, {
      companyName: trimmedName,
      companyCode: trimmedCode,
      selectedRole: loginRole,
      selectedShift: loginShift,
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex items-center justify-center p-4">
        <div className="cmms-card px-6 py-5 flex items-center gap-3">
          <RefreshCw className="w-5 h-5 text-[var(--accent-color)] animate-spin" />
          <span className="text-xs font-mono-tech uppercase tracking-wider">
            Initializing Industrial CMMS Terminal...
          </span>
        </div>
      </div>
    );
  }

  const handleContinueWithVerifiedGmail = async () => {
    const trimmedName = loginCompanyName.trim();
    const trimmedCode = formatCompanyCode(loginCompanyCode || trimmedName);
    if (!trimmedName || !trimmedCode) {
      setLoginValidationMsg(
        'অনুগ্রহ করে প্রথমে আপনার নিজস্ব কোম্পানি বা ফ্যাক্টরির নাম ও কোড লিখুন (Please enter your Company / Factory Name & Code).'
      );
      return;
    }
    if (isRetiredOrDeletedCompany(trimmedCode, trimmedName)) {
      setLoginValidationMsg(
        '"Default Factory" এবং "Main Industrial Factory" ডিলিট করা হয়েছে। অনুগ্রহ করে আপনার নিজস্ব ফ্যাক্টরি বা কোম্পানির আসল নাম ও কোড লিখুন।'
      );
      return;
    }
    setLoginValidationMsg(null);
    try {
      await handleSwitchProfileAndRole({
        companyName: trimmedName,
        companyCode: trimmedCode,
        role: loginRole,
        shift: loginShift,
      });
    } catch (err: any) {
      setLoginValidationMsg(formatFirestoreErrorForUi(err));
    }
  };

  // =========================================================================
  // LANDING / MULTI-COMPANY PORTAL (SIGN IN / SIGN UP / FORGOT CODE)
  // =========================================================================
  if (!user || !workspaceProfile.companyCode) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col justify-center items-center p-4 sm:p-6">
        <div className="max-w-xl w-full cmms-card p-5 sm:p-7 space-y-5 shadow-lg">
          {/* Header */}
          <div className="border-b border-[var(--border-color)] pb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--accent-color)] flex items-center justify-center text-white shrink-0">
                <Wrench className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-[var(--text-heading)] flex items-center gap-2">
                  <span>MAINTEX</span>
                  <StatusBadge tone="info">CMMS</StatusBadge>
                </h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Multi-Tenant Factory Maintenance &amp; Asset Portal
                </p>
              </div>
            </div>

            <div
              className="inline-flex items-center p-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]"
              role="group"
              aria-label="Theme mode toggle"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors min-h-[34px] cursor-pointer ${
                  theme === 'light'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-heading)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5 text-amber-500" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors min-h-[34px] cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-heading)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          {/* Active Gmail Session Strip when user is signed in to Gmail but logged out of Company */}
          {user && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-[var(--accent-color)] shrink-0" />
                <div className="min-w-0">
                  <div className="font-mono-tech font-bold text-[var(--text-heading)] truncate">
                    {user.email}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {isFirebaseAuthenticated
                      ? 'Gmail Verified — Enter your Company Profile & Code below'
                      : 'Local Preview Session — Verify Gmail via Google Sign-In below'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => logout()}
                className="px-3 py-1.5 rounded-lg cmms-badge-critical text-xs font-semibold shrink-0 cursor-pointer min-h-[36px]"
              >
                Sign Out Gmail
              </button>
            </div>
          )}

          {/* Segmented Portal Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)]">
            <button
              type="button"
              onClick={() => {
                setAuthMode('signin');
                setLoginValidationMsg(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors min-h-[40px] cursor-pointer ${
                authMode === 'signin'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setLoginRole('Plant Admin');
                setLoginValidationMsg(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors min-h-[40px] cursor-pointer ${
                authMode === 'signup'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              New Company
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('forgot');
                if (loginCompanyName && !forgotCompanyName) {
                  setForgotCompanyName(loginCompanyName);
                }
                setForgotLookupMsg(null);
                setForgotSuccessMsg(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors min-h-[40px] cursor-pointer ${
                authMode === 'forgot'
                  ? 'bg-[var(--bg-surface)] text-amber-600 dark:text-amber-400 shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Forgot Code
            </button>
          </div>

          {authMode === 'forgot' ? (
            /* FORGOT COMPANY CODE MODE */
            <div className="space-y-4">
              <div className="bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-heading)]">
                    <KeyRound className="w-4 h-4 text-amber-500" />
                    <span>Forgot Company Code (কোড পুনরুদ্ধার)</span>
                  </div>
                  <StatusBadge tone="warning">RECOVERY</StatusBadge>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Enter your Company / Factory Name and verify with Gmail. If it matches a registered company in Cloud Firestore, you can submit a code recovery request.
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Existing Company / Factory Name (কোম্পানির নাম) *
                    </label>
                    <input
                      type="text"
                      value={forgotCompanyName}
                      onChange={(e) => {
                        setForgotCompanyName(e.target.value);
                        setForgotMatchedCompany(null);
                        setForgotLookupMsg(null);
                        setForgotSuccessMsg(null);
                      }}
                      placeholder="e.g. Square Textiles Ltd"
                      className="w-full cmms-input px-3.5 py-2.5 text-xs min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Your Department / Role / Note
                    </label>
                    <textarea
                      rows={2}
                      value={forgotNote}
                      onChange={(e) => setForgotNote(e.target.value)}
                      placeholder="e.g. Maintenance Engineer requesting our Company Access Code."
                      className="w-full cmms-input px-3.5 py-2 text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={forgotChecking}
                    onClick={handleCheckValidCompanyForForgotCode}
                    className="w-full py-2.5 px-5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 min-h-[42px] cursor-pointer"
                  >
                    <Mail className="w-4 h-4" />
                    <span>
                      {forgotChecking
                        ? 'Checking Company & Verifying Gmail...'
                        : isFirebaseAuthenticated
                        ? 'Verify Existing Company Profile'
                        : 'Verify Gmail & Check Existing Company'}
                    </span>
                  </button>
                </div>

                {forgotMatchedCompany && (
                  <div className="p-4 rounded-xl cmms-badge-success space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Valid Existing Company Verified!</span>
                        </div>
                        <div className="text-sm font-bold mt-1">
                          {forgotMatchedCompany.companyName}
                        </div>
                        {forgotMatchedCompany.plantLocation && (
                          <div className="text-[11px] opacity-85">
                            Location: {forgotMatchedCompany.plantLocation}
                          </div>
                        )}
                      </div>
                      <StatusBadge tone="success">
                        {forgotMatchedCompany.status || 'Active'}
                      </StatusBadge>
                    </div>

                    <button
                      type="button"
                      disabled={forgotSubmitting}
                      onClick={handleSubmitForgotCodeRequest}
                      className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-bold min-h-[42px] cursor-pointer"
                    >
                      {forgotSubmitting
                        ? 'Submitting Recovery Request...'
                        : 'Submit Forgot Company Code Request'}
                    </button>
                  </div>
                )}

                {forgotLookupMsg && (
                  <div className="p-3 rounded-xl cmms-badge-warning text-xs space-y-2">
                    <div>{forgotLookupMsg}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('signup');
                        setLoginCompanyName(forgotCompanyName);
                        setLoginCompanyCode(formatCompanyCode(forgotCompanyName));
                        setLoginRole('Plant Admin');
                      }}
                      className="text-xs font-bold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Need to register a new company? Switch to New Company &rarr;
                    </button>
                  </div>
                )}

                {forgotSuccessMsg && (
                  <div className="p-3 rounded-xl cmms-badge-success text-xs">{forgotSuccessMsg}</div>
                )}
              </div>

              {myForgotRequests.length > 0 && (
                <div className="bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl p-4 space-y-2.5">
                  <div className="text-xs font-bold text-[var(--text-secondary)]">
                    Submitted Recovery Requests
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {myForgotRequests.map((req) => (
                      <div
                        key={req.requestCode}
                        className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[var(--text-heading)] truncate">
                            {req.companyName}
                          </span>
                          <StatusBadge tone="info">{req.status}</StatusBadge>
                        </div>
                        <div className="text-[11px] font-mono-tech text-[var(--text-muted)]">
                          Ref: {req.requestCode} &middot; {new Date(req.createdAt).toLocaleString()}
                        </div>
                        {req.superAdminReply && (
                          <div className="p-2 rounded-lg cmms-badge-success text-[11px] mt-1">
                            <strong>Admin Reply:</strong> {req.superAdminReply}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setAuthMode('signin')}
                className="w-full py-2.5 px-4 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] min-h-[42px] cursor-pointer"
              >
                &larr; Back to Sign In
              </button>
            </div>
          ) : (
            /* SIGN IN / NEW COMPANY SIGN UP MODE */
            <div className="space-y-4">
              {/* Step 1: Company Profile */}
              <div className="bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-heading)]">
                    <Building2 className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>
                      {authMode === 'signup'
                        ? 'Step 1. নতুন কোম্পানি তৈরি করুন (New Company)'
                        : 'Step 1. কোম্পানি / ফ্যাক্টরি প্রোফাইল (Company Sign In)'}
                    </span>
                  </div>
                  <StatusBadge tone="info">
                    {authMode === 'signup' ? 'NEW TENANT' : 'ISOLATED'}
                  </StatusBadge>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {authMode === 'signup'
                    ? 'নতুন কোম্পানি প্রোফাইল খুলতে নিচে আপনার কোম্পানির নাম ও একটি ইউনিক কোড দিন।'
                    : 'আপনার কোম্পানির নাম ও কোড দিন—এক কোম্পানির তথ্য অন্য কোম্পানি দেখতে পারবে না।'}
                </p>

                {authMode === 'signin' && savedCompanies.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Saved Company Profiles on Device:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {savedCompanies.map((sc) => {
                        const isCurrent = sc.companyCode === loginCompanyCode;
                        return (
                          <button
                            key={sc.companyCode}
                            type="button"
                            onClick={() => {
                              setLoginCompanyName(sc.companyName);
                              setLoginCompanyCode(sc.companyCode);
                              if (sc.selectedRole) setLoginRole(sc.selectedRole);
                              if (sc.selectedShift) setLoginShift(sc.selectedShift);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono-tech transition-colors border min-h-[36px] cursor-pointer ${
                              isCurrent
                                ? 'bg-[var(--accent-color)] border-[var(--accent-color)] text-white font-bold'
                                : 'bg-[var(--bg-surface)] border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--accent-color)]'
                            }`}
                          >
                            {sc.companyName} ({sc.companyCode})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Company / Factory Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={loginCompanyName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLoginCompanyName(val);
                        setLoginCompanyCode(formatCompanyCode(val));
                      }}
                      placeholder="e.g. Square Textiles Ltd"
                      className="w-full cmms-input px-3.5 py-2 text-xs min-h-[42px]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                        Company Access Code *
                      </label>
                      {authMode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('forgot');
                            if (loginCompanyName) setForgotCompanyName(loginCompanyName);
                            setForgotLookupMsg(null);
                            setForgotSuccessMsg(null);
                          }}
                          className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          Forgot Code?
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      value={loginCompanyCode}
                      onChange={(e) => setLoginCompanyCode(formatCompanyCode(e.target.value))}
                      placeholder="e.g. SQUARE-TEXTILES"
                      className="w-full cmms-input px-3.5 py-2 text-xs text-[var(--accent-text)] font-mono-tech font-bold min-h-[42px]"
                    />
                  </div>
                </div>

                {/* Duplicate Spelling Mistake Warning */}
                {(() => {
                  const similar = findSimilarCompanies(
                    loginCompanyName,
                    loginCompanyCode,
                    allKnownCompanies
                  ).filter((m) => !m.exactMatch);
                  if (similar.length === 0) return null;
                  return (
                    <div className="p-3.5 rounded-xl cmms-badge-warning text-xs space-y-2">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>বানান সতর্কতা: কাছাকাছি নামের কোম্পানি ইতিমধ্যে নিবন্ধিত রয়েছে!</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {similar.map((sim) => (
                          <button
                            key={sim.companyCode}
                            type="button"
                            onClick={() => {
                              setLoginCompanyName(sim.companyName);
                              setLoginCompanyCode(sim.companyCode);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-mono-tech text-[var(--accent-text)] cursor-pointer"
                          >
                            Use Existing: {sim.companyName} ({sim.companyCode})
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Screenshot Notice Bar */}
                {loginCompanyCode && (
                  <div className="p-3 rounded-xl cmms-badge-info flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Camera className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        Code: <strong className="font-mono-tech">{formatCompanyCode(loginCompanyCode || loginCompanyName)}</strong> — টিমের জন্য কার্ড সেভ রাখুন
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadCompanyCardPng({
                          companyName: loginCompanyName.trim() || loginCompanyCode,
                          companyCode: formatCompanyCode(loginCompanyCode || loginCompanyName),
                          adminEmail: user?.email || customGmailHint.trim() || 'Plant Admin',
                          role: loginRole,
                          shift: loginShift,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-xs font-semibold text-emerald-600 dark:text-emerald-400 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Card (.PNG)</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Step 2: Role & Shift */}
              <div className="bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-heading)]">
                  <UserCheck className="w-4 h-4 text-emerald-500" />
                  <span>Step 2. পদবী ও শিফট নির্বাচন করুন (Role &amp; Shift)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PLANT_ROLES.map((roleOption) => {
                    const selected = loginRole === roleOption;
                    return (
                      <button
                        key={roleOption}
                        type="button"
                        onClick={() => setLoginRole(roleOption)}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-color)] text-[var(--text-heading)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{roleOption}</span>
                          {selected && <StatusBadge tone="success">Selected</StatusBadge>}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                          {ROLE_DESCRIPTIONS[roleOption]}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Duty Shift (ডিউটি শিফট)
                  </label>
                  <select
                    value={loginShift}
                    onChange={(e) => setLoginShift(e.target.value)}
                    className="w-full cmms-input px-3.5 py-2 text-xs font-mono-tech min-h-[42px]"
                  >
                    {PLANT_SHIFTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {loginValidationMsg && (
                <div className="p-3.5 rounded-xl cmms-badge-warning text-xs">
                  {loginValidationMsg}
                </div>
              )}

              {/* Step 3: Google / Gmail Verification */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-secondary)]">
                  <Smartphone className="w-4 h-4 text-[var(--accent-color)]" />
                  <span>Step 3. Google / Gmail Verification দিয়ে লগইন করুন</span>
                </div>

                {user && isFirebaseAuthenticated && (
                  <button
                    type="button"
                    onClick={handleContinueWithVerifiedGmail}
                    className="w-full py-3 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-2 min-h-[44px] cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {authMode === 'signup'
                        ? `Create Company with Verified Gmail (${user.email})`
                        : `Continue with Verified Gmail (${user.email})`}
                    </span>
                  </button>
                )}

                {knownGmailAccounts.length > 0 && (
                  <div className="space-y-2">
                    {knownGmailAccounts.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        onClick={() => handleStartLoginWithProfile(acc.email)}
                        className="w-full text-left p-3 rounded-xl bg-[var(--bg-primary)] hover:border-[var(--accent-color)] border border-[var(--border-color)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-mono-tech text-xs font-bold flex items-center justify-center shrink-0">
                            G
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[var(--text-heading)] truncate">
                              {acc.email}
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">
                              Verify Gmail &amp; Login as {loginRole}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-[var(--accent-text)] shrink-0">
                          Verify &rarr;
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleStartLoginWithProfile()}
                  className="w-full py-3 px-5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-sm font-bold flex items-center justify-center gap-2 min-h-[44px] cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                  <span>
                    {authMode === 'signup'
                      ? `Verify Gmail & Create Company as [${loginRole}]`
                      : `Verify Gmail & Sign In as [${loginRole}]`}
                  </span>
                </button>

                {!user && (
                  <CollapsibleFormSection
                    title="Offline / Local Browser Preview Only"
                    subtitle="Cloud Firestore সিঙ্কের জন্য উপরের Verify Gmail বাটন ব্যবহার করুন"
                    defaultOpen={false}
                  >
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        value={customGmailHint}
                        onChange={(e) => setCustomGmailHint(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleDirectGmailLogin();
                          }
                        }}
                        placeholder="আপনার Gmail লিখুন (e.g. user@gmail.com)..."
                        className="flex-1 cmms-input px-3.5 py-2 text-xs font-mono-tech min-h-[42px]"
                      />
                      <button
                        type="button"
                        onClick={() => handleDirectGmailLogin()}
                        className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-amber-600 dark:text-amber-400 text-xs font-bold shrink-0 min-h-[42px] cursor-pointer"
                      >
                        Local Preview &rarr;
                      </button>
                    </div>
                  </CollapsibleFormSection>
                )}

                <button
                  type="button"
                  onClick={() => setShowLoginGuideModal(true)}
                  className="w-full py-2.5 px-4 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--accent-text)] flex items-center justify-center gap-2 min-h-[42px] cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Instructions Book (ব্যবহারবিধি দেখুন)</span>
                </button>
              </div>
            </div>
          )}

          {authError && (
            <div className="p-3.5 rounded-xl cmms-badge-critical text-xs">{authError}</div>
          )}
        </div>

        <ModalShell
          isOpen={showLoginGuideModal}
          onClose={() => setShowLoginGuideModal(false)}
          title="Instructions Book — ব্যবহারবিধি ও নির্দেশিকা"
          subtitle="Step-by-step guide to MAINTEX CMMS modules"
          maxWidthClass="max-w-5xl"
          footer={
            <button
              type="button"
              onClick={() => setShowLoginGuideModal(false)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-primary)] min-h-[40px] cursor-pointer"
            >
              Close
            </button>
          }
        >
          <InstructionsBookScreen />
        </ModalShell>
      </div>
    );
  }

  const currentActiveRole =
    plantData.currentUser?.role || workspaceProfile.selectedRole || PLANT_ROLES[0];
  const currentActiveShift = normalizeShiftLabel(
    plantData.currentUser?.shift || workspaceProfile.selectedShift || PLANT_SHIFTS[0]
  );

  const visibleNavItems = NAV_ITEMS.filter((item) => item.id !== 'companies' || isWebsiteSuperAdmin);

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex">
      {/* Global Floating Firestore Error Banner */}
      {apiError && (
        <div
          role="alert"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:max-w-lg z-[70] p-3.5 rounded-xl cmms-badge-critical shadow-xl flex items-start justify-between gap-3 no-print text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold uppercase tracking-wider text-[11px]">
                Cloud Firestore Sync / Write Error
              </div>
              <div className="break-words leading-relaxed">{apiError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setApiError(null)}
            className="p-1.5 rounded-lg hover:bg-black/10 shrink-0 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden no-print"
        />
      )}

      {/* =====================================================================
          COLLAPSIBLE FOLDER-TREE LEFT SIDEBAR
          ===================================================================== */}
      <aside
        className={`no-print bg-[var(--bg-surface)] border-r border-[var(--border-color)] shrink-0 flex flex-col justify-between transition-all duration-200 z-50 ${
          mobileMenuOpen
            ? 'fixed inset-y-0 left-0 w-72 p-4 shadow-2xl overflow-y-auto'
            : `hidden lg:flex sticky top-0 h-screen py-3 ${
                sidebarCollapsed ? 'w-16 px-2' : 'w-64 px-3'
              }`
        }`}
      >
        <div className="space-y-4 min-h-0 flex-1 flex flex-col">
          {/* Brand Header */}
          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={() => {
                setActiveNav('dashboard');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
              title="MAINTEX CMMS Home"
            >
              <div className="w-9 h-9 rounded-lg bg-[var(--accent-color)] flex items-center justify-center text-white font-bold shrink-0">
                <FolderTree className="w-5 h-5" />
              </div>
              {(!sidebarCollapsed || mobileMenuOpen) && (
                <div className="min-w-0">
                  <div className="text-sm font-bold tracking-tight text-[var(--text-heading)] truncate">
                    MAINTEX
                  </div>
                  <div className="text-[10px] font-mono-tech text-[var(--text-muted)] truncate">
                    {workspaceProfile.companyCode}
                  </div>
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-2 rounded-lg hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] cursor-pointer"
              aria-label="Close Menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Grouped Folder-Style Navigation */}
          <nav className="flex-1 overflow-y-auto space-y-4 pr-0.5 no-scrollbar">
            {NAV_GROUPS.map((group) => {
              const items = visibleNavItems.filter((item) => item.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="space-y-1">
                  {(!sidebarCollapsed || mobileMenuOpen) && (
                    <div className="px-2.5 text-[10px] font-mono-tech font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {group}
                    </div>
                  )}
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeNav === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (item.id === 'assets') setAssetFocus(null);
                            setActiveNav(item.id);
                            setMobileMenuOpen(false);
                          }}
                          title={item.label}
                          className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-xs transition-colors min-h-[40px] cursor-pointer ${
                            sidebarCollapsed && !mobileMenuOpen ? 'justify-center' : ''
                          } ${
                            isActive
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] font-medium'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          {(!sidebarCollapsed || mobileMenuOpen) && (
                            <span className="truncate">{item.label}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          {/* Primary Quick Shortcut */}
          <button
            type="button"
            onClick={() => {
              setActiveNav('maintenance');
              setMobileMenuOpen(false);
            }}
            title="Log Maintenance"
            className="w-full py-2.5 px-3 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2 min-h-[42px] cursor-pointer shrink-0"
          >
            <Wrench className="w-4 h-4 shrink-0" />
            {(!sidebarCollapsed || mobileMenuOpen) && <span>Log Maintenance</span>}
          </button>
        </div>

        {/* User Profile & Multi-Account Chooser + Company Logout */}
        <div className="pt-3 border-t border-[var(--border-color)] mt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setModalCompanyName(workspaceProfile.companyName);
              setModalCompanyCode(workspaceProfile.companyCode);
              setModalRole(currentActiveRole);
              setModalShift(workspaceProfile.selectedShift);
              setShowInlineCompanyForm(!workspaceProfile.companyCode);
              setShowAccountModal(true);
            }}
            title="Company Profile & Multi-Account"
            className={`w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-[var(--bg-secondary)] cursor-pointer transition-colors text-left ${
              sidebarCollapsed && !mobileMenuOpen ? 'justify-center' : 'justify-between'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold text-xs flex items-center justify-center shrink-0">
                {user.email ? user.email.charAt(0).toUpperCase() : 'U'}
              </div>
              {(!sidebarCollapsed || mobileMenuOpen) && (
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-heading)] truncate">
                    {workspaceProfile.companyName || workspaceProfile.companyCode}
                  </div>
                  <div className="text-[11px] font-mono-tech text-[var(--text-secondary)] truncate">
                    {currentActiveRole}
                  </div>
                </div>
              )}
            </div>
            {(!sidebarCollapsed || mobileMenuOpen) && (
              <ChevronsUpDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            )}
          </button>

          {workspaceProfile.companyCode && (!sidebarCollapsed || mobileMenuOpen) && (
            <button
              type="button"
              onClick={handleLogoutCompany}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg cmms-badge-critical text-xs font-semibold min-h-[38px] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Logout Company</span>
            </button>
          )}
        </div>
      </aside>

      {/* =====================================================================
          MAIN WORKSPACE VIEWPORT
          ===================================================================== */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        {/* Sticky Top Utility Header */}
        <header className="no-print sticky top-0 z-30 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-color)]">
          <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
            {/* Left: Mobile Drawer + Desktop Collapse + Quick Global Search */}
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-lg hover:bg-[var(--bg-secondary)] text-[var(--text-primary)] min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
                aria-label="Open Navigation Drawer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarCollapsed((prev) => !prev)}
                className="hidden lg:inline-flex p-2 rounded-lg hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[38px] min-w-[38px] items-center justify-center cursor-pointer"
                title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
                aria-label={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>

              {/* Global Quick Search */}
              <div ref={searchBoxRef} className="relative flex-1 max-w-md min-w-0">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-3" />
                <input
                  type="text"
                  value={globalQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setGlobalQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  placeholder="Jump to machine, section, part, breakdown..."
                  className="w-full cmms-input pl-8 pr-8 py-1.5 text-xs min-h-[38px]"
                />
                {globalQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalQuery('')}
                    className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    aria-label="Clear quick search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {searchFocused && globalQuery.trim() && (
                  <div className="absolute left-0 right-0 mt-1.5 cmms-card shadow-xl overflow-hidden z-50 max-h-80 overflow-y-auto">
                    {searchResults.length === 0 ? (
                      <div className="p-4 text-xs text-[var(--text-secondary)] text-center">
                        No matching sections, machines, parts, or tickets found.
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--border-color)]">
                        {searchResults.map((res) => (
                          <button
                            key={res.id}
                            type="button"
                            onClick={res.onSelect}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-secondary)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[var(--text-heading)] truncate">
                                {res.title}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                                {res.subtitle}
                              </div>
                            </div>
                            <StatusBadge tone="info">{res.category}</StatusBadge>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Utility Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setModalCompanyName(workspaceProfile.companyName);
                  setModalCompanyCode(workspaceProfile.companyCode);
                  setModalRole(currentActiveRole);
                  setModalShift(workspaceProfile.selectedShift);
                  setShowCompanyModal(true);
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[38px] cursor-pointer"
                title="Switch Company or Role"
              >
                <Building2 className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                <span className="max-w-[130px] truncate">{workspaceProfile.companyCode}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setScreenshotTarget({
                    companyName: workspaceProfile.companyName,
                    companyCode: workspaceProfile.companyCode,
                  });
                  setShowScreenshotModal(true);
                }}
                title="Company Access Card"
                className="hidden md:inline-flex items-center justify-center p-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[38px] min-w-[38px] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleManualBackupSync}
                disabled={syncing}
                title="Sync Cloud Data"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--accent-text)] min-h-[38px] cursor-pointer"
              >
                {syncing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{syncing ? 'Syncing' : 'Sync'}</span>
              </button>

              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
                title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
                aria-label="Toggle color theme"
                className="inline-flex items-center justify-center p-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-[var(--text-primary)] min-h-[38px] min-w-[38px] cursor-pointer"
              >
                {theme === 'light' ? (
                  <Moon className="w-4 h-4 text-[var(--accent-text)]" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-400" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Unauthenticated / Local-Only Session Warning Banner */}
        {!isFirebaseAuthenticated && (
          <div className="border-b border-[var(--badge-warning-border)] bg-[var(--badge-warning-bg)] text-[var(--badge-warning-text)]">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  <strong>Local Preview Only:</strong> Google Sign-In is not active, so changes are saved locally only.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  signInWithGoogleAccountSelector(user.email || undefined, workspaceProfile)
                }
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white font-semibold text-xs shrink-0 cursor-pointer"
              >
                Verify Google Sign-In
              </button>
            </div>
          </div>
        )}

        {/* Global Broadcast Announcements */}
        {(plantData.globalAnnouncements || []).length > 0 && (
          <div className="border-b border-[var(--border-color)] bg-[var(--bg-surface)]">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 space-y-2">
              {(plantData.globalAnnouncements || []).map((notice) => (
                <div
                  key={notice.id}
                  className={`px-3.5 py-2.5 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 ${
                    notice.severity === 'Critical'
                      ? 'cmms-badge-critical'
                      : notice.severity === 'Warning'
                      ? 'cmms-badge-warning'
                      : 'cmms-badge-info'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Megaphone className="w-4 h-4 shrink-0" />
                    <span className="break-words">
                      <strong className="font-bold">{notice.title}:</strong> {notice.message}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-tech font-semibold shrink-0">
                    {notice.targetCompanyCode}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Screen Viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto p-4 sm:p-6">
          {/* Official Print Header (Shown only during actual printing) */}
          <div className="print-only mb-6 pb-4 border-b-2 border-slate-800 text-black">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-lg font-bold uppercase tracking-wider text-black">
                  {workspaceProfile.companyName} ({workspaceProfile.companyCode})
                </div>
                <div className="text-xs text-slate-700 font-mono">
                  MAINTEX Industrial CMMS &bull; Module:{' '}
                  {NAV_ITEMS.find((n) => n.id === activeNav)?.label} &bull; Role:{' '}
                  {currentActiveRole} ({currentActiveShift})
                </div>
              </div>
              <div className="text-right text-xs font-mono text-slate-700">
                <div>Printed: {new Date().toLocaleString()}</div>
                <div>User: {user.email}</div>
              </div>
            </div>
          </div>

          {activeNav === 'dashboard' && (
            <DashboardScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => {
                if (sec === 'assets') setAssetFocus(null);
                setActiveNav(sec);
              }}
              onOpenSectionFolder={openSectionFolder}
              onOpenMachineFolder={openMachineFolder}
            />
          )}

          {activeNav === 'companies' && isWebsiteSuperAdmin && (
            <SuperAdminPanel
              knownCompanies={allKnownCompanies}
              activeCompanyCode={workspaceProfile.companyCode}
              superAdminEmail={user.email || 'mdmahfuj0987@gmail.com'}
              currentPlantData={plantData}
              authedFetch={authedFetch}
              onNavigate={(sec) => setActiveNav(sec)}
              onSelectCompanyWorkspace={async (companyCode, companyName) => {
                await handleSwitchProfileAndRole({
                  companyCode,
                  companyName,
                  role: currentActiveRole,
                  shift: workspaceProfile.selectedShift,
                });
                setActiveNav('dashboard');
              }}
              onDeleteCompanyProfile={handleDeleteCompanyProfile}
              onOpenCreateCompanyModal={() => {
                setModalCompanyName('');
                setModalCompanyCode('');
                setModalRole('Plant Admin');
                setModalShift(workspaceProfile.selectedShift);
                setShowCompanyModal(true);
              }}
              onOpenScreenshotCard={(companyCode, companyName) => {
                setScreenshotTarget({ companyCode, companyName });
                setShowScreenshotModal(true);
              }}
              onRespondToUpdateRequest={(id, status, superAdminReply) =>
                mutateAndRefresh(`/api/update-requests/${id}`, 'PATCH', {
                  status,
                  superAdminReply,
                })
              }
              onRefreshGlobalState={async () => {
                await fetchPlantState();
              }}
            />
          )}

          {activeNav === 'assets' && (
            <AssetsScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              initialFocus={assetFocus}
              onClearInitialFocus={() => setAssetFocus(null)}
              onNavigate={(sec) => setActiveNav(sec)}
              onCreateSection={(p) => mutateAndRefresh('/api/sections', 'POST', p)}
              onUpdateSection={(id, p) => mutateAndRefresh(`/api/sections/${id}`, 'PATCH', p)}
              onDeleteSection={(id) => mutateAndRefresh(`/api/sections/${id}`, 'DELETE', {})}
              onCreateMachine={(p) => mutateAndRefresh('/api/machines', 'POST', p)}
              onUpdateMachine={(id, p) => mutateAndRefresh(`/api/machines/${id}`, 'PATCH', p)}
              onDeleteMachine={(id) => mutateAndRefresh(`/api/machines/${id}`, 'DELETE', {})}
              onUpdateRunningHours={(id, operatingHours) =>
                mutateAndRefresh(`/api/machines/${id}/running-hours`, 'PATCH', { operatingHours })
              }
              onCreateComponent={(p) => mutateAndRefresh('/api/components', 'POST', p)}
              onUpdateComponent={(id, p) => mutateAndRefresh(`/api/components/${id}`, 'PATCH', p)}
              onDeleteComponent={(id) => mutateAndRefresh(`/api/components/${id}`, 'DELETE', {})}
              onCreateSparePart={(p) => mutateAndRefresh('/api/spare-parts', 'POST', p)}
              onUpdateSparePart={(id, p) => mutateAndRefresh(`/api/spare-parts/${id}`, 'PATCH', p)}
              onDeleteSparePart={(id) => mutateAndRefresh(`/api/spare-parts/${id}`, 'DELETE', {})}
              onCreatePreventiveSchedule={(p) =>
                mutateAndRefresh('/api/preventive-schedules', 'POST', p)
              }
              onUpdatePreventiveSchedule={(id, p) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}`, 'PATCH', p)
              }
              onDeletePreventiveSchedule={(id) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}`, 'DELETE', {})
              }
              onCompletePreventiveSchedule={(id, p) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}/complete`, 'POST', p)
              }
            />
          )}

          {activeNav === 'maintenance' && (
            <MaintenanceScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenMachineFolder={openMachineFolder}
              onLogBreakdown={(p) => mutateAndRefresh('/api/breakdowns', 'POST', p)}
              onUpdateBreakdownStatus={(id, status, actionTaken) =>
                mutateAndRefresh(`/api/breakdowns/${id}`, 'PATCH', { status, actionTaken })
              }
              onLogDailyMaintenance={(p) => mutateAndRefresh('/api/daily-maintenance', 'POST', p)}
              onCreatePreventiveSchedule={(p) =>
                mutateAndRefresh('/api/preventive-schedules', 'POST', p)
              }
              onUpdatePreventiveSchedule={(id, p) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}`, 'PATCH', p)
              }
              onDeletePreventiveSchedule={(id) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}`, 'DELETE', {})
              }
              onCompletePreventiveSchedule={(id, p) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}/complete`, 'POST', p)
              }
              onUpdateRunningHours={(id, operatingHours) =>
                mutateAndRefresh(`/api/machines/${id}/running-hours`, 'PATCH', { operatingHours })
              }
            />
          )}

          {activeNav === 'complaints' && (
            <ComplaintsScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenMachineFolder={openMachineFolder}
              onCreateComplaint={(p) => mutateAndRefresh('/api/complaints', 'POST', p)}
              onAdvanceWorkflow={(id, workflowStage, assignedTo, workNotes, verifiedByProduction) =>
                mutateAndRefresh(`/api/complaints/${id}/stage`, 'PATCH', {
                  workflowStage,
                  assignedTo,
                  workNotes,
                  verifiedByProduction,
                })
              }
            />
          )}

          {activeNav === 'store' && (
            <StoreScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenMachineFolder={openMachineFolder}
              onIssueStock={(p) => mutateAndRefresh('/api/store/issue', 'POST', p)}
              onReceiveStock={(p) => mutateAndRefresh('/api/store/receive', 'POST', p)}
            />
          )}

          {activeNav === 'procurement' && (
            <ProcurementScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
              onCreateRequisition={(p) =>
                mutateAndRefresh('/api/procurement/requisitions', 'POST', p)
              }
              onApproveRequisition={(p) =>
                mutateAndRefresh('/api/procurement/approvals', 'POST', p)
              }
            />
          )}

          {activeNav === 'users' && (
            <UsersScreen
              data={plantData}
              currentCompanyName={workspaceProfile.companyName}
              currentCompanyCode={workspaceProfile.companyCode}
              currentRole={currentActiveRole}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenSectionFolder={openSectionFolder}
              onUpdateUserRole={(userId, role, departmentId, shift, rlsPolicyLevel) =>
                mutateAndRefresh(`/api/users/${userId}/role`, 'PATCH', {
                  role,
                  departmentId,
                  shift,
                  rlsPolicyLevel,
                })
              }
              onSwitchOwnRole={(role, shift) => handleSwitchProfileAndRole({ role, shift })}
              onCreateDepartment={(p) => mutateAndRefresh('/api/departments', 'POST', p)}
              onOpenCompanyModal={() => {
                setModalCompanyName(workspaceProfile.companyName);
                setModalCompanyCode(workspaceProfile.companyCode);
                setModalRole(currentActiveRole);
                setModalShift(workspaceProfile.selectedShift);
                setShowCompanyModal(true);
              }}
              onLogoutCompany={handleLogoutCompany}
            />
          )}

          {activeNav === 'activity' && (
            <ActivityLogScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
            />
          )}

          {activeNav === 'reports' && (
            <ReportsScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenMachineFolder={openMachineFolder}
            />
          )}

          {activeNav === 'documents' && (
            <DocumentsScreen
              data={plantData}
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenMachineFolder={openMachineFolder}
              onCreateDocument={(p) => mutateAndRefresh('/api/documents', 'POST', p)}
            />
          )}

          {activeNav === 'update-requests' && (
            <UpdateRequestsScreen
              requests={plantData.updateRequests || []}
              currentCompanyCode={workspaceProfile.companyCode}
              currentCompanyName={workspaceProfile.companyName}
              currentUserEmail={user.email || 'operator@factory.io'}
              currentUserName={
                plantData.currentUser?.displayName ||
                user.displayName ||
                (user.email ? user.email.split('@')[0] : 'Plant Operator')
              }
              currentUserRole={currentActiveRole}
              isWebsiteSuperAdmin={isWebsiteSuperAdmin}
              onNavigate={(sec) => setActiveNav(sec)}
              onSubmitUpdateRequest={(payload) =>
                mutateAndRefresh('/api/update-requests', 'POST', payload)
              }
              onRespondToUpdateRequest={(id, status, superAdminReply) =>
                mutateAndRefresh(`/api/update-requests/${id}`, 'PATCH', {
                  status,
                  superAdminReply,
                })
              }
            />
          )}

          {activeNav === 'instructions' && (
            <InstructionsBookScreen
              companyName={workspaceProfile.companyName}
              companyCode={workspaceProfile.companyCode}
              onNavigate={(sec) => setActiveNav(sec)}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (1. Home, 2. Assets, 3. Maintenance, 4. Store, 5. More) */}
      <nav aria-label="Mobile Navigation" className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)] border-t border-[var(--border-color)] px-2 py-1.5 flex items-center justify-around shadow-2xl">
        {[
          { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
          { id: 'assets', label: 'Assets', icon: Cpu },
          { id: 'maintenance', label: 'Maintenance', icon: Wrench },
          { id: 'store', label: 'Store', icon: Boxes },
          { id: 'more', label: 'More', icon: MoreHorizontal },
        ].map((tab) => {
          const isMore = tab.id === 'more';
          const isActive = !isMore && activeNav === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (isMore) {
                  setShowMoreModal(true);
                } else {
                  if (tab.id === 'assets') setAssetFocus(null);
                  setActiveNav(tab.id as NavSectionId);
                }
              }}
              className={`flex flex-col items-center justify-center py-1.5 px-3 rounded-xl min-w-[56px] min-h-[48px] transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--accent-text)] font-bold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-5 h-5 mb-1" />
              <span className="text-[10px] tracking-tight">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* More Menu Modal for Secondary Modules */}
      <ModalShell
        isOpen={showMoreModal}
        onClose={() => setShowMoreModal(false)}
        title="Plant Management & Support Modules"
        subtitle="Access secondary operational tools and governance logs"
        maxWidthClass="max-w-md"
        footer={
          <button
            type="button"
            onClick={() => setShowMoreModal(false)}
            className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-primary)] min-h-[40px] cursor-pointer"
          >
            Close
          </button>
        }
      >
        <div className="grid grid-cols-1 gap-2.5">
          {visibleNavItems
            .filter((item) => !['dashboard', 'assets', 'maintenance', 'store'].includes(item.id))
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveNav(item.id);
                    setShowMoreModal(false);
                  }}
                  className={`w-full flex items-center justify-between p-3 rounded-xl border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-color)] text-[var(--accent-text)] font-bold'
                      : 'bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--accent-color)]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="text-left">
                      <div className="text-xs font-bold">{item.label}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {item.group} Module
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[var(--accent-text)]">&rarr;</span>
                </button>
              );
            })}
        </div>
      </ModalShell>

      {/* Multi-Company Workspace & Role Switcher Modal */}
      <ModalShell
        isOpen={showCompanyModal}
        onClose={() => setShowCompanyModal(false)}
        title="Multi-Factory Company & Role Switcher"
        subtitle="Switch between isolated company workspaces or create a new plant profile"
        maxWidthClass="max-w-lg"
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            {workspaceProfile.companyCode ? (
              <button
                type="button"
                onClick={() => {
                  handleLogoutCompany();
                  setShowCompanyModal(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cmms-badge-critical text-xs font-semibold min-h-[40px] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout Company</span>
              </button>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCompanyModal(false)}
                className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  const ok = await handleVerifyGmailAndLoginCompany(
                    modalCompanyName,
                    modalCompanyCode,
                    modalRole,
                    modalShift
                  );
                  if (ok) setShowCompanyModal(false);
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{syncing ? 'Saving...' : 'Verify Gmail & Log In'}</span>
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  const finalName = modalCompanyName.trim() || modalCompanyCode.trim();
                  const finalCode = formatCompanyCode(modalCompanyCode || modalCompanyName);
                  if (
                    !finalName ||
                    !finalCode ||
                    !isValidCompanyCodeForDoc(finalCode) ||
                    isRetiredOrDeletedCompany(finalCode, finalName)
                  ) {
                    setApiError(
                      'অনুগ্রহ করে আপনার কোম্পানি বা ফ্যাক্টরির নাম ও বৈধ ইংরেজি Company Access Code লিখুন (e.g. AKIJ-PLASTICS)।'
                    );
                    return;
                  }
                  try {
                    await handleSwitchProfileAndRole({
                      companyName: finalName,
                      companyCode: finalCode,
                      role: modalRole,
                      shift: modalShift,
                    });
                    setShowCompanyModal(false);
                    if (modalRole.toLowerCase().includes('admin')) {
                      setScreenshotTarget({
                        companyName: finalName,
                        companyCode: finalCode,
                      });
                      setShowScreenshotModal(true);
                    }
                  } catch {
                    // surfaced via apiError
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
              >
                {syncing
                  ? 'Saving...'
                  : workspaceProfile.companyCode
                  ? 'Save & Switch'
                  : 'Create Workspace'}
              </button>
            </div>
          </div>
        }
      >
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          এক কোম্পানির প্রোফাইলের তথ্য অন্য কোম্পানি দেখতে পাবে না। নতুন কোম্পানি প্রোফাইল তৈরি করতে বা অন্য কোম্পানিতে সুইচ করতে নিচে কোম্পানির নাম ও কোড দিন:
        </p>

        {savedCompanies.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Saved Company Profiles on Device
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {savedCompanies.map((sc) => {
                const isCurrent = sc.companyCode === workspaceProfile.companyCode;
                return (
                  <button
                    key={sc.companyCode}
                    type="button"
                    onClick={async () => {
                      setModalCompanyName(sc.companyName);
                      setModalCompanyCode(sc.companyCode);
                      await handleSwitchProfileAndRole({
                        companyName: sc.companyName,
                        companyCode: sc.companyCode,
                        role: sc.selectedRole || modalRole,
                        shift: sc.selectedShift || modalShift,
                      });
                      setShowCompanyModal(false);
                    }}
                    className={`p-3 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-color)]'
                        : 'bg-[var(--bg-primary)] border-[var(--border-color)] hover:border-[var(--accent-color)]'
                    }`}
                  >
                    <div className="truncate pr-2">
                      <div className="text-xs font-bold text-[var(--text-heading)] truncate">
                        {sc.companyName}
                      </div>
                      <div className="text-[11px] font-mono-tech text-[var(--accent-text)] font-semibold mt-0.5">
                        {sc.companyCode}
                      </div>
                    </div>
                    {isCurrent && <StatusBadge tone="success">ACTIVE</StatusBadge>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-3 pt-2 border-t border-[var(--border-color)] text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Company / Factory Name
              </label>
              <input
                type="text"
                value={modalCompanyName}
                onChange={(e) => {
                  setModalCompanyName(e.target.value);
                  setModalCompanyCode(formatCompanyCode(e.target.value));
                }}
                placeholder="e.g. Akij Plastics Ltd"
                className="w-full cmms-input px-3.5 py-2 text-xs min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Company Unique Code
              </label>
              <input
                type="text"
                value={modalCompanyCode}
                onChange={(e) => setModalCompanyCode(formatCompanyCode(e.target.value))}
                placeholder="e.g. AKIJ-PLASTICS"
                className="w-full cmms-input px-3.5 py-2 text-xs text-[var(--accent-text)] font-mono-tech font-bold min-h-[40px]"
              />
            </div>
          </div>

          {(() => {
            const similar = findSimilarCompanies(
              modalCompanyName,
              modalCompanyCode,
              allKnownCompanies
            ).filter((m) => !m.exactMatch);
            if (similar.length === 0) return null;
            return (
              <div className="p-3 rounded-xl cmms-badge-warning text-xs space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>বানান সতর্কতা: কাছাকাছি নামের কোম্পানি ইতিমধ্যে নিবন্ধিত রয়েছে!</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {similar.map((sim) => (
                    <button
                      key={sim.companyCode}
                      type="button"
                      onClick={() => {
                        setModalCompanyName(sim.companyName);
                        setModalCompanyCode(sim.companyCode);
                      }}
                      className="px-3 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-mono-tech text-[var(--accent-text)] cursor-pointer"
                    >
                      Select Existing: {sim.companyName} ({sim.companyCode})
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Your Role in This Company
              </label>
              <select
                value={modalRole}
                onChange={(e) => setModalRole(e.target.value)}
                className="w-full cmms-input px-3.5 py-2 text-xs min-h-[40px]"
              >
                {PLANT_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Shift
              </label>
              <select
                value={modalShift}
                onChange={(e) => setModalShift(e.target.value)}
                className="w-full cmms-input px-3.5 py-2 text-xs font-mono-tech min-h-[40px]"
              >
                {PLANT_SHIFTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(apiError || authError) && (
            <div className="p-3 rounded-xl cmms-badge-critical text-xs break-words">
              {apiError || authError}
            </div>
          )}
        </div>
      </ModalShell>

      {/* Official Company Profile Screenshot Modal */}
      <CompanyScreenshotModal
        isOpen={showScreenshotModal}
        companyName={screenshotTarget?.companyName || workspaceProfile.companyName}
        companyCode={screenshotTarget?.companyCode || workspaceProfile.companyCode}
        adminEmail={user.email || 'admin@factory.io'}
        role={currentActiveRole}
        shift={workspaceProfile.selectedShift}
        onConfirmScreenshotTaken={() => {
          const codeToAck = screenshotTarget?.companyCode || workspaceProfile.companyCode;
          markScreenshotTakenForCompany(codeToAck);
          setShowScreenshotModal(false);
        }}
        onClose={() => setShowScreenshotModal(false)}
      />

      {/* Profile, Company Selection & Multi-Account Modal */}
      <ModalShell
        isOpen={showAccountModal}
        onClose={() => setShowAccountModal(false)}
        title="Company Profile & Multi-Account"
        subtitle="Manage active plant profile and linked Gmail accounts"
        maxWidthClass="max-w-md"
        footer={
          <div className="w-full grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={async () => {
                setShowAccountModal(false);
                await logout();
              }}
              className="py-2 px-3 rounded-lg cmms-badge-critical text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[40px] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out Gmail</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAccountModal(false)}
              className="py-2 px-3 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Done
            </button>
          </div>
        }
      >
        {/* Step 1: Company Profile */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-heading)] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[var(--accent-color)]" />
              <span>1. Active Company Profile</span>
            </span>
            <StatusBadge tone={workspaceProfile.companyCode ? 'success' : 'warning'}>
              {workspaceProfile.companyCode ? 'SELECTED' : 'REQUIRED'}
            </StatusBadge>
          </div>

          {workspaceProfile.companyCode && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)] space-y-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--text-heading)] truncate">
                  {workspaceProfile.companyName || workspaceProfile.companyCode}
                </div>
                <div className="text-xs font-mono-tech text-[var(--accent-text)] truncate">
                  {workspaceProfile.companyCode}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-1">
                  Role: <span className="text-[var(--text-primary)] font-semibold">{currentActiveRole}</span> &middot; Shift:{' '}
                  <span className="text-[var(--text-primary)] font-mono-tech">{currentActiveShift}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-color)]">
                <button
                  type="button"
                  onClick={() => {
                    setModalCompanyName('');
                    setModalCompanyCode('');
                    setModalRole(currentActiveRole);
                    setModalShift(workspaceProfile.selectedShift);
                    setShowInlineCompanyForm((prev) => !prev);
                  }}
                  className="py-2 px-3 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>{showInlineCompanyForm ? 'Hide Form' : 'Switch / New'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleLogoutCompany();
                    setShowInlineCompanyForm(true);
                  }}
                  className="py-2 px-3 rounded-lg cmms-badge-critical text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout Company</span>
                </button>
              </div>
            </div>
          )}

          {savedCompanies.filter((sc) => sc.companyCode !== workspaceProfile.companyCode).length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Other Saved Companies
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {savedCompanies
                  .filter((sc) => sc.companyCode !== workspaceProfile.companyCode)
                  .map((sc) => (
                    <div
                      key={sc.companyCode}
                      className="p-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-heading)] truncate">
                          {sc.companyName}
                        </div>
                        <div className="text-[11px] font-mono-tech text-[var(--text-secondary)] truncate">
                          {sc.companyCode} &middot; {sc.selectedRole || PLANT_ROLES[0]}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await handleSwitchProfileAndRole({
                            companyName: sc.companyName,
                            companyCode: sc.companyCode,
                            role: sc.selectedRole || currentActiveRole,
                            shift: sc.selectedShift || workspaceProfile.selectedShift,
                          });
                          setShowInlineCompanyForm(false);
                        }}
                        className="px-3 py-1.5 rounded-lg cmms-badge-info text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Select
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {(!workspaceProfile.companyCode || showInlineCompanyForm) && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)] space-y-2.5 text-xs">
              <div className="text-xs font-bold text-[var(--accent-text)]">
                {workspaceProfile.companyCode
                  ? 'Enter Different Company Profile'
                  : 'Enter Company Profile to Log In'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={modalCompanyName}
                  onChange={(e) => {
                    setModalCompanyName(e.target.value);
                    setModalCompanyCode(formatCompanyCode(e.target.value));
                  }}
                  placeholder="Company / Factory Name"
                  className="w-full cmms-input px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={modalCompanyCode}
                  onChange={(e) => setModalCompanyCode(formatCompanyCode(e.target.value))}
                  placeholder="Code (e.g. AKIJ-PLASTICS)"
                  className="w-full cmms-input px-3 py-2 text-xs text-[var(--accent-text)] font-mono-tech font-bold"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={modalRole}
                  onChange={(e) => setModalRole(e.target.value)}
                  className="w-full cmms-input px-3 py-2 text-xs"
                >
                  {PLANT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select
                  value={modalShift}
                  onChange={(e) => setModalShift(e.target.value)}
                  className="w-full cmms-input px-3 py-2 text-xs font-mono-tech"
                >
                  {PLANT_SHIFTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              {(apiError || authError) && (
                <div className="p-2.5 rounded-lg cmms-badge-critical text-xs break-words">
                  {apiError || authError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={async () => {
                    const ok = await handleVerifyGmailAndLoginCompany(
                      modalCompanyName,
                      modalCompanyCode,
                      modalRole,
                      modalShift
                    );
                    if (ok) setShowInlineCompanyForm(false);
                  }}
                  className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{syncing ? 'Saving...' : 'Verify & Log In'}</span>
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={async () => {
                    const finalName = modalCompanyName.trim() || modalCompanyCode.trim();
                    const finalCode = formatCompanyCode(modalCompanyCode || modalCompanyName);
                    if (
                      !finalName ||
                      !finalCode ||
                      !isValidCompanyCodeForDoc(finalCode) ||
                      isRetiredOrDeletedCompany(finalCode, finalName)
                    ) {
                      setApiError(
                        'Please enter a valid Company / Factory Name and English Access Code (e.g. AKIJ-PLASTICS).'
                      );
                      return;
                    }
                    try {
                      await handleSwitchProfileAndRole({
                        companyName: finalName,
                        companyCode: finalCode,
                        role: modalRole,
                        shift: modalShift,
                      });
                      setShowInlineCompanyForm(false);
                    } catch {
                      // surfaced via apiError
                    }
                  }}
                  className="py-2 px-3 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-semibold min-h-[38px] cursor-pointer"
                >
                  {syncing ? 'Saving...' : 'Save & Select'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Step 2: Multi-Account Chooser */}
        <div className="space-y-3 pt-3 border-t border-[var(--border-color)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-heading)] flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[var(--accent-color)]" />
              <span>2. Multi-Account ({workspaceProfile.companyCode})</span>
            </span>
            <StatusBadge tone={isFirebaseAuthenticated ? 'success' : 'warning'}>
              {isFirebaseAuthenticated ? 'CLOUD SYNC' : 'LOCAL ONLY'}
            </StatusBadge>
          </div>

          {!isFirebaseAuthenticated && (
            <button
              type="button"
              onClick={() => {
                void signInWithGoogleAccountSelector(user.email || undefined, workspaceProfile);
              }}
              className="w-full py-2 px-3 rounded-lg cmms-badge-warning text-xs font-semibold cursor-pointer"
            >
              Verify Google Sign-In
            </button>
          )}

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {(() => {
              const accountMap = new Map<string, { email: string; subtitle: string }>();
              if (user.email) {
                accountMap.set(user.email.toLowerCase(), {
                  email: user.email,
                  subtitle: isFirebaseAuthenticated
                    ? `Signed in · ${currentActiveRole}`
                    : `Local Session · ${currentActiveRole}`,
                });
              }
              for (const acc of knownGmailAccounts) {
                const key = acc.email.toLowerCase();
                if (!accountMap.has(key)) {
                  accountMap.set(key, { email: acc.email, subtitle: acc.deviceSource });
                } else if (key === user.email?.toLowerCase()) {
                  accountMap.set(key, {
                    email: acc.email,
                    subtitle: `${acc.deviceSource} · ${currentActiveRole}`,
                  });
                }
              }
              for (const companyUser of plantData.users || []) {
                const em = (companyUser.email || '').trim();
                if (!em) continue;
                const key = em.toLowerCase();
                if (!accountMap.has(key)) {
                  accountMap.set(key, {
                    email: em,
                    subtitle: `${companyUser.role || 'Company Member'} · ${normalizeShiftLabel(
                      companyUser.shift
                    )}`,
                  });
                }
              }
              return Array.from(accountMap.values()).map((acc) => {
                const isCurrent = acc.email.toLowerCase() === user.email?.toLowerCase();
                return (
                  <div
                    key={acc.email}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                      isCurrent
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-color)]'
                        : 'bg-[var(--bg-primary)] border-[var(--border-color)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-bold text-xs flex items-center justify-center shrink-0">
                        {acc.email.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-mono-tech font-bold text-[var(--text-heading)] truncate">
                          {acc.email}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {acc.subtitle}
                        </div>
                      </div>
                    </div>
                    {isCurrent ? (
                      <StatusBadge tone="success">ACTIVE</StatusBadge>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await switchGmailAccount(acc.email);
                          setShowAccountModal(false);
                        }}
                        className="px-3 py-1.5 rounded-lg cmms-badge-info text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Switch
                      </button>
                    )}
                  </div>
                );
              });
            })()}
          </div>

          <button
            type="button"
            onClick={async () => {
              await switchGmailAccount();
              setShowAccountModal(false);
            }}
            className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-2 min-h-[42px] cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add / Choose Another Gmail Account</span>
          </button>
        </div>
      </ModalShell>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-color)] lg:hidden no-print">
        <div className="grid grid-cols-5 items-center h-14 px-1 max-w-lg mx-auto">
          {[
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'assets', label: 'Assets', icon: Cpu },
            { id: 'maintenance', label: 'Maintain', icon: Wrench },
            { id: 'store', label: 'Store', icon: Boxes },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeNav === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'assets') setAssetFocus(null);
                  setActiveNav(tab.id as NavSectionId);
                }}
                className={`flex flex-col items-center justify-center py-1 gap-0.5 text-[10px] font-semibold transition-colors min-h-[44px] cursor-pointer ${
                  isActive
                    ? 'text-[var(--accent-text)] font-bold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-[56px] leading-tight">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center py-1 gap-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[44px] cursor-pointer"
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="truncate max-w-[56px] leading-tight">More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <FactoryMaintenanceShell />
    </AuthProvider>
  );
}
