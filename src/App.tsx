import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Camera,
  ChevronDown,
  CloudUpload,
  Cpu,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import { AuthProvider, formatCompanyCode, useAuth } from './context/AuthContext.tsx';
import {
  CUSTOM_ROLE_SENTINEL,
  CompanyDirectoryItem,
  NavSectionId,
  ONBOARDING_SHIFTS,
  OnboardingRole,
  OnboardingShift,
  PLANT_ROLES,
  PLANT_SHIFTS,
  PlantStateData,
  SUPER_ADMIN_EMAILS,
  UpdateRequestItem,
  computeRunningHourPmStatus,
  getEffectiveMachineRunningHours,
  normalizeShiftLabel,
  toOnboardingShiftCode,
} from './types.ts';
import { DashboardScreen } from './components/DashboardScreen.tsx';
import { AssetFolderSelection, AssetsScreen } from './components/AssetsScreen.tsx';
import { AlertsScreen } from './components/AlertsScreen.tsx';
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
  findSimilarCompanies,
} from './components/CompanyPortalScreens.tsx';
import { SuperAdminPanel } from './components/SuperAdminPanel.tsx';
import { OnboardingScreen } from './components/OnboardingScreen.tsx';
import {
  ModalShell,
  StatusBadge,
} from './components/ui/CmmsPrimitives.tsx';
import {
  buildLocalCompaniesDirectory,
  buildSeedPlantState,
  isRetiredOrDeletedCompany,
  saveLocalPlantState,
} from './lib/clientFallbackStore.ts';
import { auth, formatFirestoreErrorForUi } from './lib/firebase.ts';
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
import {
  AppLanguage,
  ONBOARDING_COPY,
  detectInitialLanguage,
  persistLanguage,
} from './lib/onboardingI18n.ts';
import { DASHBOARD_COPY, ShellNavKey } from './lib/dashboardI18n.ts';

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

const SIDEBAR_ITEMS: {
  id: ShellNavKey;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'assets', icon: Cpu },
  { id: 'store', icon: Package },
  { id: 'alerts', icon: Bell },
  { id: 'reports', icon: BarChart3 },
  { id: 'settings', icon: Settings },
];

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
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: light)').matches
    ) {
      return 'light';
    }
    return 'dark';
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

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 768 && window.innerWidth < 1024;
    }
    return false;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [plantData, setPlantData] = useState<PlantStateData>(INITIAL_EMPTY_STATE);
  const [syncing, setSyncing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showInlineCompanyForm, setShowInlineCompanyForm] = useState(false);
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showScreenshotModal, setShowScreenshotModal] = useState(false);
  const [screenshotTarget, setScreenshotTarget] = useState<{
    companyName: string;
    companyCode: string;
  } | null>(null);
  const [alertsDropdownOpen, setAlertsDropdownOpen] = useState(false);

  // Global Quick Search & Alerts Dropdown outside-click + "/" keyboard shortcut
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const alertsBellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (alertsBellRef.current && !alertsBellRef.current.contains(e.target as Node)) {
        setAlertsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        setAlertsDropdownOpen(false);
        if (document.activeElement === searchInputRef.current) {
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Bilingual session state (auto-matched to browser language, toggleable at top-right)
  const [language, setLanguage] = useState<AppLanguage>(() => detectInitialLanguage());
  useEffect(() => {
    document.documentElement.lang = language;
    persistLanguage(language);
  }, [language]);

  // Streamlined 3-field Onboarding state
  const [onboardingCompanyCode, setOnboardingCompanyCode] = useState('');
  const [onboardingRole, setOnboardingRole] = useState<OnboardingRole>(() => {
    const saved = (workspaceProfile.selectedRole || '').trim();
    return saved && saved !== CUSTOM_ROLE_SENTINEL ? saved : PLANT_ROLES[0];
  });
  const [onboardingShift, setOnboardingShift] = useState<OnboardingShift>(() =>
    toOnboardingShiftCode(workspaceProfile.selectedShift)
  );
  const [onboardingSubmitting, setOnboardingSubmitting] = useState(false);
  const [onboardingInlineError, setOnboardingInlineError] = useState<string | null>(null);
  const [onboardingCompanyCodeError, setOnboardingCompanyCodeError] = useState<string | null>(null);
  const [onboardingRoleError, setOnboardingRoleError] = useState<string | null>(null);

  // Forgot Company Code state (inside Help Modal)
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
  const [modalCustomRoleMode, setModalCustomRoleMode] = useState<boolean>(() => {
    const r = workspaceProfile.selectedRole || PLANT_ROLES[0];
    return !(PLANT_ROLES as readonly string[]).includes(r);
  });
  const [modalShift, setModalShift] = useState(workspaceProfile.selectedShift || PLANT_SHIFTS[0]);

  const initModalRole = useCallback((nextRole: string) => {
    const clean = (nextRole || '').trim() || PLANT_ROLES[0];
    setModalRole(clean);
    setModalCustomRoleMode(!(PLANT_ROLES as readonly string[]).includes(clean));
  }, []);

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
    starterSeed?: Partial<PlantStateData>;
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
        targetShift,
        updates.starterSeed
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
    setModalCompanyName('');
    setModalCompanyCode('');
    setOnboardingInlineError(null);
    setOnboardingCompanyCodeError(null);
    setForgotMatchedCompany(null);
    setForgotLookupMsg(null);
    setForgotSuccessMsg(null);
    setShowAccountModal(false);
    setShowCompanyModal(false);
    setMobileMenuOpen(false);
    setAssetFocus(null);
    setActiveNav('dashboard');
  };

  const handleCheckValidCompanyForForgotCode = async () => {
    const helpCopy = ONBOARDING_COPY[language].helpModal;
    const trimmedName = forgotCompanyName.trim();
    if (!trimmedName) {
      setForgotLookupMsg(helpCopy.emptyCompanyNameError);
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
        setForgotLookupMsg(helpCopy.noCompanyFoundError);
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
    const helpCopy = ONBOARDING_COPY[language].helpModal;
    if (!forgotMatchedCompany) {
      setForgotLookupMsg(helpCopy.noCompanyFoundError);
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
        setForgotLookupMsg(ONBOARDING_COPY[language].validation.signInCancelled);
        return;
      }
      const created = await submitForgotCompanyCodeRequestInFirestore({
        companyCode: forgotMatchedCompany.companyCode,
        companyName: forgotMatchedCompany.companyName,
        requesterRole: onboardingRole,
        note:
          forgotNote.trim() ||
          `Requesting Company Access Code recovery for ${forgotMatchedCompany.companyName} (${onboardingRole}).`,
      });
      setMyForgotRequests((prev) => [created, ...prev]);
      setForgotSuccessMsg(
        `${helpCopy.requestSubmittedPrefix} ${created.requestCode} (${forgotMatchedCompany.companyName})`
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

  const handleOnboardingGoogleSubmit = async () => {
    const copy = ONBOARDING_COPY[language];
    setOnboardingInlineError(null);
    setOnboardingCompanyCodeError(null);
    setOnboardingRoleError(null);

    const cleanRole = onboardingRole.trim().slice(0, 80);
    if (!cleanRole || cleanRole === CUSTOM_ROLE_SENTINEL) {
      setOnboardingRoleError(copy.validation.emptyCustomRole);
      return;
    }

    const rawCode = onboardingCompanyCode.trim();
    let formattedCode = '';
    if (rawCode.length > 0) {
      formattedCode = formatCompanyCode(rawCode);
      if (!formattedCode || !isValidCompanyCodeForDoc(formattedCode)) {
        setOnboardingCompanyCodeError(copy.validation.invalidCompanyCode);
        return;
      }
      if (isRetiredOrDeletedCompany(formattedCode, rawCode)) {
        setOnboardingCompanyCodeError(copy.validation.reservedCompanyCode);
        return;
      }
    }

    setOnboardingSubmitting(true);
    try {
      let signedIn = Boolean(auth.currentUser && auth.currentUser.emailVerified);
      if (!signedIn) {
        signedIn = await signInWithGoogleAccountSelector();
      }
      if (!signedIn || !auth.currentUser) {
        setOnboardingInlineError(copy.validation.signInCancelled);
        return;
      }

      const normalizedShift = normalizeShiftLabel(onboardingShift);

      if (formattedCode) {
        await handleSwitchProfileAndRole({
          companyCode: formattedCode,
          companyName: rawCode,
          role: cleanRole,
          shift: normalizedShift,
        });
      } else {
        const uidPrefix =
          (auth.currentUser.uid || 'PLANT')
            .replace(/[^a-zA-Z0-9]/g, '')
            .slice(0, 8)
            .toUpperCase() || 'PLANT';
        const starterCode = `STARTER-${uidPrefix}`;
        const starterName =
          language === 'bn' ? 'স্টার্টার প্ল্যান্ট ওয়ার্কস্পেস' : 'Starter Plant Workspace';
        const starterSeed = buildSeedPlantState(
          starterCode,
          starterName,
          'Zone Alpha',
          'Industrial'
        );
        await handleSwitchProfileAndRole({
          companyCode: starterCode,
          companyName: starterName,
          role: cleanRole,
          shift: normalizedShift,
          starterSeed,
        });
      }
    } catch (err: any) {
      setOnboardingInlineError(formatFirestoreErrorForUi(err));
    } finally {
      setOnboardingSubmitting(false);
    }
  };

  const shellCopy = DASHBOARD_COPY[language];

  // Top-bar alerts summary (overdue PM + due within 50h + open breakdowns + unresolved low stock)
  const shellAlertsSummary = useMemo(() => {
    const now = Date.now();
    const items: {
      id: string;
      title: string;
      subtitle: string;
      severity: 'critical' | 'warning';
    }[] = [];

    for (const pm of plantData.preventiveSchedules) {
      const m = plantData.machines.find((x) => x.id === pm.machineId);
      const hr = m ? getEffectiveMachineRunningHours(m, now) : 0;
      const st = computeRunningHourPmStatus(pm, hr);
      if (st.state === 'overdue') {
        items.push({
          id: `pm-${pm.id}`,
          title: `${m?.code || `MCH-${pm.machineId}`} · ${pm.title}`,
          subtitle: `${st.remainingHours.toFixed(1)}h (${shellCopy.countdown.overdueLabel})`,
          severity: 'critical',
        });
      } else if (st.state === 'due_soon') {
        items.push({
          id: `pm-${pm.id}`,
          title: `${m?.code || `MCH-${pm.machineId}`} · ${pm.title}`,
          subtitle: `${st.remainingHours.toFixed(1)}h (${shellCopy.countdown.dueSoonLabel})`,
          severity: 'warning',
        });
      }
    }

    for (const bd of plantData.breakdownLogs) {
      if (bd.status !== 'Resolved' && bd.status !== 'Closed') {
        items.push({
          id: `bd-${bd.id}`,
          title: `${bd.ticketCode} · ${bd.failureMode}`,
          subtitle: shellCopy.attentionTable.statuses.breakdown,
          severity: 'critical',
        });
      }
    }

    for (const al of plantData.lowStockAlerts) {
      if (al.alertStatus !== 'Resolved') {
        const part = plantData.spareParts.find((p) => p.id === al.sparePartId);
        items.push({
          id: `ls-${al.id}`,
          title: part ? `${part.partNumber} · ${part.name}` : `Part #${al.sparePartId}`,
          subtitle: `${al.currentQty}/${al.thresholdQty} (${shellCopy.attentionTable.statuses.lowStock})`,
          severity: 'warning',
        });
      }
    }

    const hasCritical = items.some((i) => i.severity === 'critical');
    return { items, count: items.length, hasCritical };
  }, [plantData, shellCopy]);

  const userInitials = useMemo(() => {
    const source =
      plantData.currentUser?.displayName ||
      user?.displayName ||
      user?.email ||
      'M';
    const parts = source.trim().split(/[\s@._-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [plantData.currentUser?.displayName, user?.displayName, user?.email]);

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

  // =========================================================================
  // STREAMLINED BILINGUAL SPLIT-SCREEN ONBOARDING
  // =========================================================================
  if (!user || !workspaceProfile.companyCode) {
    return (
      <OnboardingScreen
        language={language}
        onChangeLanguage={setLanguage}
        companyCode={onboardingCompanyCode}
        onChangeCompanyCode={setOnboardingCompanyCode}
        role={onboardingRole}
        onChangeRole={setOnboardingRole}
        shift={onboardingShift}
        onChangeShift={setOnboardingShift}
        submitting={onboardingSubmitting}
        inlineError={onboardingInlineError || authError}
        companyCodeError={onboardingCompanyCodeError}
        roleError={onboardingRoleError}
        onClearErrors={() => {
          setOnboardingInlineError(null);
          setOnboardingCompanyCodeError(null);
          setOnboardingRoleError(null);
        }}
        onSubmitGoogle={handleOnboardingGoogleSubmit}
        forgotCompanyName={forgotCompanyName}
        onChangeForgotCompanyName={(val) => {
          setForgotCompanyName(val);
          setForgotMatchedCompany(null);
          setForgotLookupMsg(null);
          setForgotSuccessMsg(null);
        }}
        forgotNote={forgotNote}
        onChangeForgotNote={setForgotNote}
        forgotMatchedCompany={forgotMatchedCompany}
        forgotLookupError={forgotLookupMsg}
        forgotSuccessMsg={forgotSuccessMsg}
        forgotChecking={forgotChecking}
        forgotSubmitting={forgotSubmitting}
        myForgotRequests={myForgotRequests}
        onCheckCompanyForRecovery={handleCheckValidCompanyForForgotCode}
        onSubmitRecoveryRequest={handleSubmitForgotCodeRequest}
        onResetRecoveryState={() => {
          setForgotLookupMsg(null);
          setForgotSuccessMsg(null);
          if (isFirebaseAuthenticated) {
            void fetchMyForgotCodeRequestsFromFirestore().then(setMyForgotRequests);
          }
        }}
      />
    );
  }

  const currentActiveRole =
    plantData.currentUser?.role || workspaceProfile.selectedRole || PLANT_ROLES[0];
  const currentActiveShift = normalizeShiftLabel(
    plantData.currentUser?.shift || workspaceProfile.selectedShift || PLANT_SHIFTS[0]
  );

  const activeCompanyName = workspaceProfile.companyName;
  const activeCompanyCode = workspaceProfile.companyCode;

  const activeSidebarKey: ShellNavKey =
    activeNav === 'assets'
      ? 'assets'
      : activeNav === 'store' || activeNav === 'procurement'
      ? 'store'
      : activeNav === 'alerts' || activeNav === 'maintenance' || activeNav === 'complaints'
      ? 'alerts'
      : activeNav === 'reports' || activeNav === 'activity' || activeNav === 'documents'
      ? 'reports'
      : activeNav === 'settings' ||
        activeNav === 'users' ||
        activeNav === 'update-requests' ||
        activeNav === 'instructions' ||
        activeNav === 'companies'
      ? 'settings'
      : 'dashboard';

  return (
    <div
      className="min-h-screen flex"
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
        fontFamily: 'var(--font-body)',
      }}
    >
      {/* Global Alert Banner */}
      {apiError && (
        <div
          role="alert"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:max-w-lg z-[70] p-3.5 rounded-[6px] border cmms-badge-critical flex items-start justify-between gap-3 no-print text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-xs">Cloud Firestore Sync Error</div>
              <div className="break-words leading-relaxed">{apiError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setApiError(null)}
            className="p-1.5 rounded-[4px] hover:bg-black/10 shrink-0 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Mobile Sidebar Backdrop (<768px) */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 md:hidden no-print"
          style={{ backgroundColor: 'rgba(10, 11, 13, 0.72)' }}
        />
      )}

      {/* =====================================================================
          FIXED LEFT SIDEBAR — 260px EXPANDED / 64px ICON RAIL
          ===================================================================== */}
      <aside
        aria-label="Primary sidebar"
        className={`no-print shrink-0 flex flex-col justify-between border-r z-50 transition-all duration-150 ${
          mobileMenuOpen
            ? 'fixed inset-y-0 left-0 w-[260px]'
            : `hidden md:flex sticky top-0 h-screen ${
                sidebarCollapsed ? 'w-[64px]' : 'w-[260px]'
              }`
        }`}
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* 56px Brand Header matching Top Bar height */}
          <div
            className={`h-[56px] border-b flex items-center shrink-0 ${
              sidebarCollapsed && !mobileMenuOpen ? 'justify-center px-2' : 'justify-between px-4'
            }`}
            style={{ borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              onClick={() => {
                setActiveNav('dashboard');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
              title="MAINTEX"
            >
              <div
                className="w-8 h-8 rounded-[6px] border flex items-center justify-center font-bold shrink-0"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--accent)',
                  fontFamily: 'var(--font-heading)',
                  fontSize: '16px',
                }}
              >
                M
              </div>
              {(!sidebarCollapsed || mobileMenuOpen) && (
                <span
                  className="font-bold tracking-tight truncate"
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontSize: '20px',
                    color: 'var(--text)',
                  }}
                >
                  MAINTEX
                </span>
              )}
            </button>

            {mobileMenuOpen && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="md:hidden min-w-[40px] min-h-[40px] rounded-[6px] flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label={shellCopy.sidebar.closeMenu}
              >
                <X className="w-5 h-5" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {/* 6 Sidebar Items (Line icons only; active = 3px amber left border + elevated surface) */}
          <nav className="flex-1 overflow-y-auto py-3 space-y-1">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeSidebarKey === item.id;
              const label = shellCopy.sidebar.items[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'assets') setAssetFocus(null);
                    setActiveNav(item.id);
                    setMobileMenuOpen(false);
                  }}
                  title={label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 min-h-[44px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F5A524] ${
                    sidebarCollapsed && !mobileMenuOpen ? 'justify-center px-0' : 'px-4'
                  }`}
                  style={{
                    borderLeft: isActive
                      ? '3px solid var(--accent)'
                      : '3px solid transparent',
                    backgroundColor: isActive ? 'var(--surface-elevated)' : 'transparent',
                    color: isActive ? 'var(--text)' : 'var(--text-muted)',
                    fontSize: 'var(--text-sm)',
                    fontWeight: isActive ? 600 : 500,
                  }}
                >
                  <Icon
                    className="w-5 h-5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {(!sidebarCollapsed || mobileMenuOpen) && (
                    <span className="truncate">{label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Facility Exit Action */}
        {workspaceProfile.companyCode && (
          <div className="p-2 border-t shrink-0" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              onClick={handleLogoutCompany}
              title={shellCopy.sidebar.signOutFacility}
              className={`w-full flex items-center gap-3 min-h-[44px] rounded-[6px] border cursor-pointer transition-colors hover:border-[var(--critical)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524] ${
                sidebarCollapsed && !mobileMenuOpen ? 'justify-center px-0' : 'px-3'
              }`}
              style={{
                backgroundColor: 'var(--surface-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
                fontSize: 'var(--text-sm)',
              }}
            >
              <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {(!sidebarCollapsed || mobileMenuOpen) && (
                <span className="truncate font-medium">
                  {shellCopy.sidebar.signOutFacility}
                </span>
              )}
            </button>
          </div>
        )}
      </aside>

      {/* =====================================================================
          MAIN WORKSPACE VIEWPORT
          ===================================================================== */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* FIXED / STICKY 56px TOP BAR (No glassmorphism, no shadows, 1px border) */}
        <header
          className="no-print sticky top-0 z-30 h-[56px] border-b shrink-0"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="h-full px-3 lg:px-5 flex items-center justify-between gap-2 lg:gap-3">
            {/* Left: Drawer / Rail Toggle + Global Search with "/" shortcut */}
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="md:hidden min-h-[40px] min-w-[40px] rounded-[6px] border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
                aria-label={shellCopy.sidebar.openMenu}
              >
                <Menu className="w-4 h-4" strokeWidth={1.75} />
              </button>

              <button
                type="button"
                onClick={() => setSidebarCollapsed((prev) => !prev)}
                className="hidden md:inline-flex min-h-[36px] min-w-[36px] lg:min-h-[38px] lg:min-w-[38px] rounded-[6px] border items-center justify-center cursor-pointer shrink-0 transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                }}
                title={sidebarCollapsed ? shellCopy.sidebar.expand : shellCopy.sidebar.collapse}
                aria-label={
                  sidebarCollapsed ? shellCopy.sidebar.expand : shellCopy.sidebar.collapse
                }
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" strokeWidth={1.75} />
                ) : (
                  <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
                )}
              </button>

              {/* Global Search with "/" shortcut hint */}
              <div ref={searchBoxRef} className="relative flex-1 max-w-md min-w-[56px]">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={globalQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setGlobalQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  aria-label={shellCopy.topBar.searchAriaLabel}
                  placeholder={shellCopy.topBar.searchPlaceholder}
                  className="w-full h-[38px] pl-9 pr-9 rounded-[6px] border text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#F5A524]"
                  style={{
                    backgroundColor: 'var(--bg)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    fontSize: 'var(--text-sm)',
                  }}
                />
                {globalQuery ? (
                  <button
                    type="button"
                    onClick={() => setGlobalQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label={shellCopy.topBar.clearSearch}
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="mono hidden sm:inline-flex items-center justify-center px-1.5 h-[22px] rounded-[4px] border absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{
                      backgroundColor: 'var(--surface-elevated)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-muted)',
                      fontSize: '12px',
                    }}
                  >
                    /
                  </kbd>
                )}

                {searchFocused && globalQuery.trim() && (
                  <div
                    className="absolute left-0 right-0 mt-1.5 rounded-[6px] border overflow-hidden z-50 max-h-80 overflow-y-auto"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      boxShadow: 'none',
                    }}
                  >
                    {searchResults.length === 0 ? (
                      <div
                        className="p-4 text-center"
                        style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}
                      >
                        {shellCopy.topBar.noSearchResults}
                      </div>
                    ) : (
                      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                        {searchResults.map((res) => (
                          <button
                            key={res.id}
                            type="button"
                            onClick={res.onSelect}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--surface-elevated)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div
                                className="font-semibold truncate"
                                style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}
                              >
                                {res.title}
                              </div>
                              <div
                                className="truncate"
                                style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                              >
                                {res.subtitle}
                              </div>
                            </div>
                            <span
                              className="mono shrink-0"
                              style={{ fontSize: '11px', color: 'var(--accent)' }}
                            >
                              {res.category}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Top Bar Controls: Facility Selector, Theme Toggle, Language Toggle, Alerts Bell, User Avatar */}
            <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
              {/* Facility Selector */}
              <button
                type="button"
                onClick={() => {
                  setModalCompanyName(workspaceProfile.companyName);
                  setModalCompanyCode(workspaceProfile.companyCode);
                  setModalRole(currentActiveRole);
                  setModalShift(workspaceProfile.selectedShift);
                  setShowCompanyModal(true);
                }}
                title={shellCopy.topBar.facilitySelectorTitle}
                className="inline-flex items-center gap-1.5 px-2 lg:px-2.5 h-[36px] lg:h-[38px] rounded-[6px] border cursor-pointer transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  fontSize: 'var(--text-label)',
                }}
              >
                <Building2
                  className="w-4 h-4 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: 'var(--accent)' }}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline mono font-semibold max-w-[64px] lg:max-w-[140px] truncate">
                  {activeCompanyCode}
                </span>
                <ChevronDown
                  className="hidden sm:inline w-3.5 h-3.5 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                />
              </button>

              {/* Language Toggle (বাংলা / English) */}
              <div
                role="group"
                aria-label={shellCopy.topBar.languageToggleAria}
                className="inline-flex items-center p-0.5 rounded-[6px] border h-[36px] lg:h-[38px]"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={language === 'bn'}
                  onClick={() => setLanguage('bn')}
                  className="px-1.5 lg:px-2.5 h-[30px] lg:h-[32px] rounded-[4px] font-medium cursor-pointer whitespace-nowrap transition-colors"
                  style={{
                    fontSize: '12px',
                    backgroundColor: language === 'bn' ? 'var(--surface)' : 'transparent',
                    color: language === 'bn' ? 'var(--text)' : 'var(--text-muted)',
                    border:
                      language === 'bn' ? '1px solid var(--border)' : '1px solid transparent',
                  }}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  aria-pressed={language === 'en'}
                  onClick={() => setLanguage('en')}
                  className="px-1.5 lg:px-2.5 h-[30px] lg:h-[32px] rounded-[4px] font-medium cursor-pointer whitespace-nowrap transition-colors"
                  style={{
                    fontSize: '12px',
                    backgroundColor: language === 'en' ? 'var(--surface)' : 'transparent',
                    color: language === 'en' ? 'var(--text)' : 'var(--text-muted)',
                    border:
                      language === 'en' ? '1px solid var(--border)' : '1px solid transparent',
                  }}
                >
                  English
                </button>
              </div>

              {/* Theme Toggle (Sun / Moon) */}
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
                title={
                  theme === 'light'
                    ? shellCopy.topBar.switchToDark
                    : shellCopy.topBar.switchToLight
                }
                aria-label={
                  theme === 'light'
                    ? shellCopy.topBar.switchToDark
                    : shellCopy.topBar.switchToLight
                }
                className="inline-flex items-center justify-center w-[36px] h-[36px] lg:w-[38px] lg:h-[38px] rounded-[6px] border cursor-pointer transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              >
                {theme === 'light' ? (
                  <Moon className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Sun
                    className="w-4 h-4"
                    strokeWidth={1.75}
                    style={{ color: 'var(--accent)' }}
                    aria-hidden="true"
                  />
                )}
              </button>

              {/* Alerts Bell with Numeric Badge */}
              <div ref={alertsBellRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAlertsDropdownOpen((prev) => !prev)}
                  aria-expanded={alertsDropdownOpen}
                  aria-label={`${shellCopy.topBar.alertsButtonAria} (${shellAlertsSummary.count})`}
                  className="relative inline-flex items-center justify-center w-[36px] h-[36px] lg:w-[38px] lg:h-[38px] rounded-[6px] border cursor-pointer transition-colors hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Bell className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  {shellAlertsSummary.count > 0 && (
                    <span
                      className="mono absolute -top-1.5 -right-1.5 min-w-[20px] h-[18px] px-1 rounded-[4px] font-bold flex items-center justify-center border"
                      style={{
                        fontSize: '11px',
                        backgroundColor: shellAlertsSummary.hasCritical
                          ? 'var(--critical)'
                          : 'var(--warning)',
                        borderColor: 'var(--surface)',
                        color: theme === 'dark' ? '#0A0B0D' : '#FFFFFF',
                      }}
                    >
                      {shellAlertsSummary.count}
                    </span>
                  )}
                </button>

                {alertsDropdownOpen && (
                  <div
                    className="absolute right-0 mt-1.5 w-80 max-w-[90vw] rounded-[6px] border z-50 overflow-hidden"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      boxShadow: 'none',
                    }}
                  >
                    <div
                      className="px-3.5 py-2.5 border-b flex items-center justify-between"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <span
                        className="font-semibold"
                        style={{ fontSize: 'var(--text-label)', color: 'var(--text)' }}
                      >
                        {shellCopy.topBar.alertsHeading}
                      </span>
                      <span
                        className="mono font-semibold"
                        style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                      >
                        {shellAlertsSummary.count}
                      </span>
                    </div>

                    {shellAlertsSummary.items.length === 0 ? (
                      <div
                        className="p-4 text-center"
                        style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}
                      >
                        {shellCopy.topBar.noActiveAlerts}
                      </div>
                    ) : (
                      <div className="divide-y max-h-72 overflow-y-auto" style={{ borderColor: 'var(--border)' }}>
                        {shellAlertsSummary.items.slice(0, 5).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setAlertsDropdownOpen(false);
                              setActiveNav('alerts');
                            }}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--surface-elevated)] transition-colors cursor-pointer"
                          >
                            <div
                              className="font-semibold truncate"
                              style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}
                            >
                              {item.title}
                            </div>
                            <div
                              className="mono mt-0.5"
                              style={{
                                fontSize: '12px',
                                color:
                                  item.severity === 'critical'
                                    ? 'var(--critical)'
                                    : 'var(--warning)',
                              }}
                            >
                              {item.subtitle}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="p-2 border-t" style={{ borderColor: 'var(--border)' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsDropdownOpen(false);
                          setActiveNav('alerts');
                        }}
                        className="w-full min-h-[36px] rounded-[4px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                          fontSize: '12px',
                        }}
                      >
                        {shellCopy.topBar.viewAllAlerts}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* User Avatar */}
              <button
                type="button"
                onClick={() => {
                  setModalCompanyName(workspaceProfile.companyName);
                  setModalCompanyCode(workspaceProfile.companyCode);
                  initModalRole(currentActiveRole);
                  setModalShift(workspaceProfile.selectedShift);
                  setShowInlineCompanyForm(!workspaceProfile.companyCode);
                  setShowAccountModal(true);
                }}
                aria-label={shellCopy.topBar.accountMenuAria}
                title={user?.email || currentActiveRole}
                className="mono inline-flex items-center justify-center w-[36px] h-[36px] lg:w-[38px] lg:h-[38px] rounded-[6px] border font-bold cursor-pointer transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  fontSize: '12px',
                }}
              >
                {userInitials}
              </button>
            </div>
          </div>
        </header>

        {/* Unauthenticated / Local-Only Session Warning Banner */}
        {!isFirebaseAuthenticated && (
          <div
            className="no-print border-b"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Lock
                  className="w-4 h-4 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: 'var(--warning)' }}
                />
                <span>
                  <strong>Local Preview Only:</strong> Google Sign-In is not active, so changes are saved locally only.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  signInWithGoogleAccountSelector(user?.email || undefined, workspaceProfile)
                }
                className="px-3.5 min-h-[36px] rounded-[6px] font-semibold text-xs shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--on-accent)',
                }}
              >
                Verify Google Sign-In
              </button>
            </div>
          </div>
        )}

        {/* Global Broadcast Announcements */}
        {(plantData.globalAnnouncements || []).length > 0 && (
          <div className="border-b" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 space-y-2">
              {(plantData.globalAnnouncements || []).map((notice) => (
                <div
                  key={notice.id}
                  className={`px-3.5 py-2.5 rounded-[6px] text-xs flex flex-wrap items-center justify-between gap-2 ${
                    notice.severity === 'Critical'
                      ? 'cmms-badge-critical'
                      : notice.severity === 'Warning'
                      ? 'cmms-badge-warning'
                      : 'cmms-badge-info'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Megaphone className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span className="break-words">
                      <strong className="font-bold">{notice.title}:</strong> {notice.message}
                    </span>
                  </div>
                  <span className="mono text-[11px] font-semibold shrink-0">
                    {notice.targetCompanyCode}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Screen Viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto p-3.5 sm:p-4 lg:p-5">
          {/* Official Print Header (Shown only during actual printing) */}
          <div className="print-only mb-6 pb-4 border-b-2 border-slate-800 text-black">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-lg font-bold uppercase tracking-wider text-black">
                  {activeCompanyName} ({activeCompanyCode})
                </div>
                <div className="text-xs text-slate-700 font-mono">
                  MAINTEX Industrial CMMS &bull; Module:{' '}
                  {shellCopy.sidebar.items[activeSidebarKey]} &bull; Role:{' '}
                  {currentActiveRole} ({currentActiveShift})
                </div>
              </div>
              <div className="text-right text-xs font-mono text-slate-700">
                <div>Printed: {new Date().toLocaleString()}</div>
                <div>User: {user?.email || 'operator@maintex.local'}</div>
              </div>
            </div>
          </div>

          {activeNav === 'dashboard' && (
            <DashboardScreen
              data={plantData}
              language={language}
              companyName={activeCompanyName}
              companyCode={activeCompanyCode}
              onNavigate={(sec) => {
                if (sec === 'assets') setAssetFocus(null);
                setActiveNav(sec);
              }}
              onOpenMachineFolder={openMachineFolder}
              onCreatePreventiveSchedule={(p) =>
                mutateAndRefresh('/api/preventive-schedules', 'POST', p)
              }
              onUpdatePreventiveSchedule={(id, p) =>
                mutateAndRefresh(`/api/preventive-schedules/${id}`, 'PATCH', p)
              }
            />
          )}

          {activeNav === 'assets' && (
            <AssetsScreen
              data={plantData}
              companyName={activeCompanyName}
              companyCode={activeCompanyCode}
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
              onToggleMachineStatus={(id, status) =>
                mutateAndRefresh(`/api/machines/${id}/status`, 'PATCH', { status })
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

          {(activeNav === 'alerts' ||
            activeNav === 'maintenance' ||
            activeNav === 'complaints') && (
            <AlertsScreen
              key={activeNav}
              data={plantData}
              language={language}
              companyName={activeCompanyName}
              companyCode={activeCompanyCode}
              initialView={
                activeNav === 'complaints'
                  ? 'complaints'
                  : activeNav === 'maintenance'
                  ? 'maintenance'
                  : 'queue'
              }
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
              onToggleMachineStatus={(id, status) =>
                mutateAndRefresh(`/api/machines/${id}/status`, 'PATCH', { status })
              }
              onCreateComplaint={(p) => mutateAndRefresh('/api/complaints', 'POST', p)}
              onAdvanceComplaintWorkflow={(
                id,
                workflowStage,
                assignedTo,
                workNotes,
                verifiedByProduction
              ) =>
                mutateAndRefresh(`/api/complaints/${id}/stage`, 'PATCH', {
                  workflowStage,
                  assignedTo,
                  workNotes,
                  verifiedByProduction,
                })
              }
            />
          )}

          {(activeNav === 'store' || activeNav === 'procurement') && (
            <div className="space-y-4">
              <div
                className="inline-flex items-center p-1 rounded-[6px] border"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveNav('store')}
                  className="px-3 min-h-[36px] rounded-[4px] font-semibold cursor-pointer"
                  style={{
                    fontSize: 'var(--text-label)',
                    backgroundColor: activeNav === 'store' ? 'var(--surface)' : 'transparent',
                    color: activeNav === 'store' ? 'var(--text)' : 'var(--text-muted)',
                    border:
                      activeNav === 'store' ? '1px solid var(--border)' : '1px solid transparent',
                  }}
                >
                  {shellCopy.subBar.sparePartsInventory}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('procurement')}
                  className="px-3 min-h-[36px] rounded-[4px] font-semibold cursor-pointer"
                  style={{
                    fontSize: 'var(--text-label)',
                    backgroundColor:
                      activeNav === 'procurement' ? 'var(--surface)' : 'transparent',
                    color: activeNav === 'procurement' ? 'var(--text)' : 'var(--text-muted)',
                    border:
                      activeNav === 'procurement'
                        ? '1px solid var(--border)'
                        : '1px solid transparent',
                  }}
                >
                  {shellCopy.subBar.procurement}
                </button>
              </div>

              {activeNav === 'store' ? (
                <StoreScreen
                  data={plantData}
                  companyName={activeCompanyName}
                  companyCode={activeCompanyCode}
                  onNavigate={(sec) => setActiveNav(sec)}
                  onOpenMachineFolder={openMachineFolder}
                  onIssueStock={(p) => mutateAndRefresh('/api/store/issue', 'POST', p)}
                  onReceiveStock={(p) => mutateAndRefresh('/api/store/receive', 'POST', p)}
                  onCreateComponent={(p) => mutateAndRefresh('/api/components', 'POST', p)}
                  onCreateSparePart={(p) => mutateAndRefresh('/api/spare-parts', 'POST', p)}
                  authedFetch={authedFetch}
                />
              ) : (
                <ProcurementScreen
                  data={plantData}
                  companyName={activeCompanyName}
                  companyCode={activeCompanyCode}
                  onNavigate={(sec) => setActiveNav(sec)}
                  onCreateRequisition={(p) =>
                    mutateAndRefresh('/api/procurement/requisitions', 'POST', p)
                  }
                  onApproveRequisition={(p) =>
                    mutateAndRefresh('/api/procurement/approvals', 'POST', p)
                  }
                />
              )}
            </div>
          )}

          {(activeNav === 'reports' ||
            activeNav === 'activity' ||
            activeNav === 'documents') && (
            <div className="space-y-4">
              <div
                className="inline-flex items-center p-1 rounded-[6px] border overflow-x-auto no-scrollbar max-w-full"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                }}
              >
                {(
                  [
                    { id: 'reports', label: shellCopy.subBar.reportsAnalytics },
                    { id: 'activity', label: shellCopy.subBar.activityLog },
                    { id: 'documents', label: shellCopy.subBar.documents },
                  ] as const
                ).map((tab) => {
                  const active = activeNav === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveNav(tab.id)}
                      className="px-3 min-h-[36px] rounded-[4px] font-semibold whitespace-nowrap cursor-pointer"
                      style={{
                        fontSize: 'var(--text-label)',
                        backgroundColor: active ? 'var(--surface)' : 'transparent',
                        color: active ? 'var(--text)' : 'var(--text-muted)',
                        border: active ? '1px solid var(--border)' : '1px solid transparent',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeNav === 'reports' && (
                <ReportsScreen
                  data={plantData}
                  companyName={activeCompanyName}
                  companyCode={activeCompanyCode}
                  onNavigate={(sec) => setActiveNav(sec)}
                  onOpenMachineFolder={openMachineFolder}
                />
              )}
              {activeNav === 'activity' && (
                <ActivityLogScreen
                  data={plantData}
                  companyName={activeCompanyName}
                  companyCode={activeCompanyCode}
                  onNavigate={(sec) => setActiveNav(sec)}
                />
              )}
              {activeNav === 'documents' && (
                <DocumentsScreen
                  data={plantData}
                  companyName={activeCompanyName}
                  companyCode={activeCompanyCode}
                  onNavigate={(sec) => setActiveNav(sec)}
                  onOpenMachineFolder={openMachineFolder}
                  onCreateDocument={(p) => mutateAndRefresh('/api/documents', 'POST', p)}
                />
              )}
            </div>
          )}

          {(activeNav === 'settings' ||
            activeNav === 'users' ||
            activeNav === 'update-requests' ||
            activeNav === 'instructions' ||
            activeNav === 'companies') && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1
                    className="font-bold tracking-tight"
                    style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: 'var(--text-h2)',
                      lineHeight: 'var(--leading-heading)',
                      color: 'var(--text)',
                    }}
                  >
                    {shellCopy.settingsScreen.title}
                  </h1>
                  <p className="mt-1" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                    {shellCopy.settingsScreen.subtitle}
                  </p>
                </div>
              </div>

              <div
                className="inline-flex items-center p-1 rounded-[6px] border overflow-x-auto no-scrollbar max-w-full"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                }}
              >
                {(
                  [
                    { id: 'settings', label: shellCopy.settingsScreen.tabs.facility },
                    { id: 'users', label: shellCopy.settingsScreen.tabs.crew },
                    { id: 'update-requests', label: shellCopy.settingsScreen.tabs.support },
                    { id: 'instructions', label: shellCopy.settingsScreen.tabs.instructions },
                    ...(isWebsiteSuperAdmin
                      ? [
                          {
                            id: 'companies' as const,
                            label: shellCopy.settingsScreen.tabs.superAdmin,
                          },
                        ]
                      : []),
                  ] as const
                ).map((tab) => {
                  const active = activeNav === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveNav(tab.id)}
                      className="px-3 min-h-[36px] rounded-[4px] font-semibold whitespace-nowrap cursor-pointer"
                      style={{
                        fontSize: 'var(--text-label)',
                        backgroundColor: active ? 'var(--surface)' : 'transparent',
                        color: active ? 'var(--text)' : 'var(--text-muted)',
                        border: active ? '1px solid var(--border)' : '1px solid transparent',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeNav === 'settings' && (
                <div
                  className="rounded-[6px] border p-5 sm:p-6 space-y-5"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="font-bold"
                    style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}
                  >
                    {shellCopy.settingsScreen.facilityCardTitle}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div
                      className="p-3.5 rounded-[6px] border"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {shellCopy.settingsScreen.companyNameLabel}
                      </div>
                      <div className="font-semibold mt-1 truncate" style={{ color: 'var(--text)' }}>
                        {activeCompanyName}
                      </div>
                    </div>
                    <div
                      className="p-3.5 rounded-[6px] border"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {shellCopy.settingsScreen.companyCodeLabel}
                      </div>
                      <div
                        className="mono font-semibold mt-1 truncate"
                        style={{ color: 'var(--accent)' }}
                      >
                        {activeCompanyCode}
                      </div>
                    </div>
                    <div
                      className="p-3.5 rounded-[6px] border"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {shellCopy.settingsScreen.activeRoleLabel}
                      </div>
                      <div className="font-semibold mt-1 truncate" style={{ color: 'var(--text)' }}>
                        {currentActiveRole}
                      </div>
                    </div>
                    <div
                      className="p-3.5 rounded-[6px] border"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {shellCopy.settingsScreen.activeShiftLabel}
                      </div>
                      <div className="mono font-semibold mt-1 truncate" style={{ color: 'var(--text)' }}>
                        {currentActiveShift}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModalCompanyName(workspaceProfile.companyName);
                        setModalCompanyCode(workspaceProfile.companyCode);
                        initModalRole(currentActiveRole);
                        setModalShift(workspaceProfile.selectedShift);
                        setShowCompanyModal(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      <Building2 className="w-4 h-4" strokeWidth={1.75} />
                      <span>{shellCopy.settingsScreen.switchFacilityBtn}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleManualBackupSync}
                      disabled={syncing}
                      className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      {syncing ? (
                        <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                      ) : (
                        <CloudUpload className="w-4 h-4" strokeWidth={1.75} />
                      )}
                      <span>{shellCopy.settingsScreen.syncCloudBtn}</span>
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
                      className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      <Camera className="w-4 h-4" strokeWidth={1.75} />
                      <span>{shellCopy.settingsScreen.accessCardBtn}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleLogoutCompany}
                      className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--critical)',
                        color: 'var(--critical)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      <LogOut className="w-4 h-4" strokeWidth={1.75} />
                      <span>{shellCopy.settingsScreen.logoutFacilityBtn}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeNav === 'users' && (
                <UsersScreen
                  data={plantData}
                  currentCompanyName={activeCompanyName}
                  currentCompanyCode={activeCompanyCode}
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
                    initModalRole(currentActiveRole);
                    setModalShift(workspaceProfile.selectedShift);
                    setShowCompanyModal(true);
                  }}
                  onLogoutCompany={handleLogoutCompany}
                />
              )}

              {activeNav === 'update-requests' && (
                <UpdateRequestsScreen
                  requests={plantData.updateRequests || []}
                  currentCompanyCode={activeCompanyCode}
                  currentCompanyName={activeCompanyName}
                  currentUserEmail={user?.email || 'operator@maintex.local'}
                  currentUserName={
                    plantData.currentUser?.displayName ||
                    user?.displayName ||
                    (user?.email ? user.email.split('@')[0] : 'Operator')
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
                  companyName={activeCompanyName}
                  companyCode={activeCompanyCode}
                  onNavigate={(sec) => setActiveNav(sec)}
                />
              )}

              {activeNav === 'companies' && isWebsiteSuperAdmin && (
                <SuperAdminPanel
                  knownCompanies={allKnownCompanies}
                  activeCompanyCode={workspaceProfile.companyCode}
                  superAdminEmail={user?.email || 'mdmahfuj0987@gmail.com'}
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
                    initModalRole('GM');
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
            </div>
          )}
        </main>
      </div>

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
                  const cleanRole = modalRole.trim().slice(0, 80);
                  if (!cleanRole || cleanRole === CUSTOM_ROLE_SENTINEL) {
                    setApiError('Please select a role or type your role in your industry.');
                    return;
                  }
                  const ok = await handleVerifyGmailAndLoginCompany(
                    modalCompanyName,
                    modalCompanyCode,
                    cleanRole,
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
                  const cleanRole = modalRole.trim().slice(0, 80);
                  if (!cleanRole || cleanRole === CUSTOM_ROLE_SENTINEL) {
                    setApiError('Please select a role or type your role in your industry.');
                    return;
                  }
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
                      role: cleanRole,
                      shift: modalShift,
                    });
                    setShowCompanyModal(false);
                    if (cleanRole.toLowerCase().includes('admin')) {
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
                className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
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
                value={
                  modalCustomRoleMode || !(PLANT_ROLES as readonly string[]).includes(modalRole)
                    ? CUSTOM_ROLE_SENTINEL
                    : modalRole
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === CUSTOM_ROLE_SENTINEL) {
                    setModalCustomRoleMode(true);
                    if ((PLANT_ROLES as readonly string[]).includes(modalRole)) {
                      setModalRole('');
                    }
                  } else {
                    setModalCustomRoleMode(false);
                    setModalRole(val);
                  }
                }}
                className="w-full cmms-input px-3.5 py-2 text-xs min-h-[40px]"
              >
                {PLANT_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
                <option value={CUSTOM_ROLE_SENTINEL}>Custom (Type your role)</option>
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
          {(modalCustomRoleMode || !(PLANT_ROLES as readonly string[]).includes(modalRole)) && (
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Custom Industry Role
              </label>
              <input
                type="text"
                maxLength={80}
                value={(PLANT_ROLES as readonly string[]).includes(modalRole) ? '' : modalRole}
                onChange={(e) => setModalRole(e.target.value)}
                placeholder="Type your role (e.g. Chief Boiler Engineer)"
                className="w-full cmms-input px-3.5 py-2 text-xs min-h-[40px]"
              />
            </div>
          )}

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
        adminEmail={user?.email || 'admin@factory.io'}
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
                    initModalRole(currentActiveRole);
                    setModalShift(workspaceProfile.selectedShift);
                    setShowInlineCompanyForm((prev) => !prev);
                  }}
                  className="py-2 px-3 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-pointer"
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
                  value={
                    modalCustomRoleMode || !(PLANT_ROLES as readonly string[]).includes(modalRole)
                      ? CUSTOM_ROLE_SENTINEL
                      : modalRole
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === CUSTOM_ROLE_SENTINEL) {
                      setModalCustomRoleMode(true);
                      if ((PLANT_ROLES as readonly string[]).includes(modalRole)) {
                        setModalRole('');
                      }
                    } else {
                      setModalCustomRoleMode(false);
                      setModalRole(val);
                    }
                  }}
                  className="w-full cmms-input px-3 py-2 text-xs"
                >
                  {PLANT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  <option value={CUSTOM_ROLE_SENTINEL}>Custom (Type your role)</option>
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
              {(modalCustomRoleMode || !(PLANT_ROLES as readonly string[]).includes(modalRole)) && (
                <input
                  type="text"
                  maxLength={80}
                  value={(PLANT_ROLES as readonly string[]).includes(modalRole) ? '' : modalRole}
                  onChange={(e) => setModalRole(e.target.value)}
                  placeholder="Type your custom industry role"
                  className="w-full cmms-input px-3 py-2 text-xs"
                />
              )}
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
                    const cleanRole = modalRole.trim().slice(0, 80);
                    if (!cleanRole || cleanRole === CUSTOM_ROLE_SENTINEL) {
                      setApiError('Please select a role or type your role in your industry.');
                      return;
                    }
                    const ok = await handleVerifyGmailAndLoginCompany(
                      modalCompanyName,
                      modalCompanyCode,
                      cleanRole,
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
                    const cleanRole = modalRole.trim().slice(0, 80);
                    if (!cleanRole || cleanRole === CUSTOM_ROLE_SENTINEL) {
                      setApiError('Please select a role or type your role in your industry.');
                      return;
                    }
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
                        role: cleanRole,
                        shift: modalShift,
                      });
                      setShowInlineCompanyForm(false);
                    } catch {
                      // surfaced via apiError
                    }
                  }}
                  className="py-2 px-3 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] font-semibold min-h-[38px] cursor-pointer"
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
                void signInWithGoogleAccountSelector(user?.email || undefined, workspaceProfile);
              }}
              className="w-full py-2 px-3 rounded-lg cmms-badge-warning text-xs font-semibold cursor-pointer"
            >
              Verify Google Sign-In
            </button>
          )}

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {(() => {
              const accountMap = new Map<string, { email: string; subtitle: string }>();
              if (user?.email) {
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
                } else if (key === user?.email?.toLowerCase()) {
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
                const isCurrent = acc.email.toLowerCase() === user?.email?.toLowerCase();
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
            className="w-full py-2.5 px-4 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold flex items-center justify-center gap-2 min-h-[42px] cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add / Choose Another Gmail Account</span>
          </button>
        </div>
      </ModalShell>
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
