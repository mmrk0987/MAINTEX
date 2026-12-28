import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BellOff,
  Building2,
  Camera,
  CheckCheck,
  ChevronDown,
  CloudUpload,
  Cpu,
  Layers,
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
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Settings2,
  Sun,
  UserPlus,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  isAlertCleared,
  loadClearedAlertsFromStorage,
  saveClearedAlertsToStorage,
} from './lib/alertsManager.ts';
import { AuthProvider, formatCompanyCode, useAuth } from './context/AuthContext.tsx';
import { LocalFirstSyncProvider } from './context/LocalFirstSyncContext.tsx';
import {
  AssetQuickAddType,
  CUSTOM_ROLE_SENTINEL,
  CompanyDirectoryItem,
  CompanyInvite,
  NavSectionId,
  ONBOARDING_SHIFTS,
  OnboardingRole,
  OnboardingShift,
  PLANT_ROLES,
  PLANT_SHIFTS,
  PlantStateData,
  SUPER_ADMIN_EMAILS,
  Section,
  SectionInvite,
  UpdateRequestItem,
  applyMachineRunningHourDelta,
  commitMachineAndLinkedSessionHours,
  computeComponentLifetimeStatus,
  computeRunningHourPmStatus,
  computeSparePartLifetimeStatus,
  getEffectiveComponentRunningHours,
  getEffectiveMachineRunningHours,
  getEffectiveSparePartRunningHours,
  getSparePartParentMachineId,
  isAdminRoleName,
  isMemberSectionScoped,
  mergeAvailableRoles,
  moveOrderedSubset,
  moveSparePartOrdered,
  normalizeShiftLabel,
  scopePlantStateToUserSections,
  toOnboardingShiftCode,
} from './types.ts';
import { DashboardScreen } from './components/DashboardScreen.tsx';
import type { AssetFolderSelection } from './components/AssetsScreen.tsx';
import { findSimilarCompanies } from './lib/companySimilarity.ts';

const AssetsScreen = React.lazy(() =>
  import('./components/AssetsScreen.tsx').then((m) => ({ default: m.AssetsScreen }))
);
const ActivityLogScreen = React.lazy(() =>
  import('./components/ManagementScreens.tsx').then((m) => ({ default: m.ActivityLogScreen }))
);
const DocumentsScreen = React.lazy(() =>
  import('./components/ManagementScreens.tsx').then((m) => ({ default: m.DocumentsScreen }))
);
const ReportsScreen = React.lazy(() =>
  import('./components/ManagementScreens.tsx').then((m) => ({ default: m.ReportsScreen }))
);
const UsersScreen = React.lazy(() =>
  import('./components/ManagementScreens.tsx').then((m) => ({ default: m.UsersScreen }))
);
const CompanyScreenshotModal = React.lazy(() =>
  import('./components/CompanyPortalScreens.tsx').then((m) => ({
    default: m.CompanyScreenshotModal,
  }))
);
const UpdateRequestsScreen = React.lazy(() =>
  import('./components/CompanyPortalScreens.tsx').then((m) => ({
    default: m.UpdateRequestsScreen,
  }))
);
const AlertsScreen = React.lazy(() =>
  import('./components/AlertsScreen.tsx').then((m) => ({ default: m.AlertsScreen }))
);
const StoreScreen = React.lazy(() =>
  import('./components/StoreScreen.tsx').then((m) => ({ default: m.StoreScreen }))
);
const ProcurementScreen = React.lazy(() =>
  import('./components/ProcurementScreen.tsx').then((m) => ({ default: m.ProcurementScreen }))
);
const InstructionsBookScreen = React.lazy(() =>
  import('./components/InstructionsBookScreen.tsx').then((m) => ({
    default: m.InstructionsBookScreen,
  }))
);
const SuperAdminPanel = React.lazy(() =>
  import('./components/SuperAdminPanel.tsx').then((m) => ({ default: m.SuperAdminPanel }))
);
const EnergyReportsScreen = React.lazy(() =>
  import('./components/EnergyReportsScreen.tsx').then((m) => ({
    default: m.EnergyReportsScreen,
  }))
);
import { ActiveInviteContext, OnboardingScreen } from './components/OnboardingScreen.tsx';
import {
  BreadcrumbBar,
  BreadcrumbSegment,
  ModalShell,
  SkeletonDashboard,
  StatusBadge,
  ToastNotice,
  ToastStack,
} from './components/ui/CmmsPrimitives.tsx';
import {
  buildDemoPowerPlantState,
  buildLocalCompaniesDirectory,
  buildSeedPlantState,
  isRetiredOrDeletedCompany,
  loadLocalPlantState,
  saveLocalPlantState,
} from './lib/clientFallbackStore.ts';
import { copyTextToClipboard } from './lib/clipboard.ts';
import {
  auth,
  formatFirestoreErrorForUi,
  isOfflineOrUnavailableError,
  retryFirestoreNetwork,
  testFirestoreConnection,
} from './lib/firebase.ts';
import {
  CompanyLookupMatch,
  buildCompanyInviteUrl,
  buildSectionInviteUrl,
  createCompanyInviteInFirestore,
  createSectionInviteInFirestore,
  deleteCompanyFromFirestore,
  fetchCompanyInvitesFromFirestore,
  fetchMyForgotCodeRequestsFromFirestore,
  fetchSectionInvitesFromFirestore,
  isFirestoreReadyForAuth,
  isValidCompanyCodeForDoc,
  loadPlantStateFromFirestore,
  lookupCompanyInviteInFirestore,
  lookupSectionInviteInFirestore,
  lookupValidCompanyInFirestore,
  mutatePlantWorkspaceInFirestore,
  revokeCompanyInviteInFirestore,
  revokeSectionInviteInFirestore,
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
  { id: 'energy', icon: Zap },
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

let pendingCacheSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveLocalPlantState(data: PlantStateData, companyCode: string) {
  if (!companyCode) return;
  if (pendingCacheSaveTimer) clearTimeout(pendingCacheSaveTimer);
  pendingCacheSaveTimer = setTimeout(() => {
    pendingCacheSaveTimer = null;
    const run = () => saveLocalPlantState(data, companyCode);
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as unknown as { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(run);
    } else {
      run();
    }
  }, 350);
}

function hasUsablePlantCache(data: PlantStateData): boolean {
  return (
    data.departments.length > 0 ||
    data.sections.length > 0 ||
    data.machines.length > 0 ||
    data.users.length > 0
  );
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

  const [activeNav, setActiveNav] = useState<NavSectionId>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (path.startsWith('/machines/') || path.startsWith('/assets')) return 'assets';
      if (path.startsWith('/energy')) return 'energy';
      if (path.startsWith('/spare-parts') || path.startsWith('/store')) return 'store';
      if (path.startsWith('/alerts')) return 'alerts';
      if (path.startsWith('/reports')) return 'reports';
      if (path.startsWith('/settings')) return 'settings';
    }
    return 'dashboard';
  });
  const [assetFocus, setAssetFocus] = useState<AssetFolderSelection | null>(() => {
    if (typeof window !== 'undefined') {
      const m = window.location.pathname.match(/^\/machines\/(\d+)/i);
      if (m) {
        const machineId = Number(m[1]);
        if (Number.isFinite(machineId) && machineId > 0) {
          return { machineId, machineSubTab: 'components', viewMode: 'folders' };
        }
      }
    }
    return null;
  });
  const [pendingAssetFocus, setPendingAssetFocus] = useState<AssetFolderSelection | null>(() => {
    if (typeof window !== 'undefined') {
      const m = window.location.pathname.match(/^\/machines\/(\d+)/i);
      if (m) {
        const machineId = Number(m[1]);
        if (Number.isFinite(machineId) && machineId > 0) {
          return { machineId, machineSubTab: 'components', viewMode: 'folders' };
        }
      }
    }
    return null;
  });

  const handleAssetFocusChange = useCallback((next: AssetFolderSelection) => {
    setAssetFocus((prev) => {
      if (
        prev &&
        prev.sectionId === next.sectionId &&
        prev.machineId === next.machineId &&
        prev.componentId === next.componentId &&
        prev.sparePartId === next.sparePartId &&
        prev.machineSubTab === next.machineSubTab &&
        prev.viewMode === next.viewMode
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const handleClearPendingAssetFocus = useCallback(() => {
    setPendingAssetFocus(null);
  }, []);

  const navigateAssetFocus = useCallback((next: AssetFolderSelection | null) => {
    setAssetFocus(next);
    setPendingAssetFocus(next);
  }, []);

  // Lightweight navigation history stack & active sub-view back handler for universal Back button
  const navHistoryRef = useRef<NavSectionId[]>([]);
  const prevNavRef = useRef<NavSectionId>(activeNav);
  const navigatingBackRef = useRef(false);
  const activeScreenBackRef = useRef<(() => boolean) | null>(null);

  const handleRegisterScreenBack = useCallback((handler: (() => boolean) | null) => {
    activeScreenBackRef.current = handler;
  }, []);

  useEffect(() => {
    if (prevNavRef.current !== activeNav) {
      if (navigatingBackRef.current) {
        navigatingBackRef.current = false;
      } else {
        const history = navHistoryRef.current;
        if (history[history.length - 1] !== prevNavRef.current) {
          history.push(prevNavRef.current);
          if (history.length > 25) history.shift();
        }
      }
      prevNavRef.current = activeNav;
    }
  }, [activeNav]);

  const handleGoBack = useCallback(() => {
    if (activeScreenBackRef.current && activeScreenBackRef.current()) {
      return;
    }
    const prev = navHistoryRef.current.pop();
    if (prev && prev !== activeNav) {
      navigatingBackRef.current = true;
      setActiveNav(prev);
      return;
    }
    if (activeNav !== 'dashboard') {
      navigatingBackRef.current = true;
      navigateAssetFocus(null);
      setActiveNav('dashboard');
      return;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeNav, navigateAssetFocus]);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(() => new Date());
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const pushToast = useCallback((tone: ToastNotice['tone'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('cmms_ui_theme_v1');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#F4F5F7' : '#111317');
    }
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
  const lastLoadedCompanyCodeRef = useRef<string>('');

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
    if (language === 'bn' && typeof document !== 'undefined') {
      const id = 'maintex-bn-font';
      if (!document.getElementById(id)) {
        const link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.href =
          'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap';
        document.head.appendChild(link);
      }
    }
  }, [language]);

  // Streamlined 3-field Onboarding state (plus section invite URL detection & validation)
  const [inviteLinkError, setInviteLinkError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const sp = new URLSearchParams(window.location.search);
      const hasAnyInviteParam =
        sp.has('invite') || sp.has('token') || sp.has('sec') || sp.has('scope');
      if (!hasAnyInviteParam) return null;
      const rawInvite = (sp.get('invite') || '').trim();
      const rawToken = (sp.get('token') || '').trim();
      const rawScope = (sp.get('scope') || '').trim().toLowerCase();
      const code = rawInvite ? formatCompanyCode(rawInvite) : '';
      const rawSecStr = (sp.get('sec') || '').trim();
      const rawSecNum = rawSecStr ? Number(rawSecStr) : 0;
      if (!rawInvite || !rawToken || !code || !isValidCompanyCodeForDoc(code)) {
        return 'Invalid or incomplete invite link. Check that you copied the full URL, or clear this invite to sign in normally.';
      }
      if (!/^[a-zA-Z0-9_-]{4,128}$/.test(rawToken)) {
        return 'Invalid invite token in this link. Ask your Plant Admin or Department Head for a fresh invite link or clear this invite.';
      }
      if (rawScope !== 'company' && rawSecStr && (!Number.isFinite(rawSecNum) || rawSecNum <= 0)) {
        return 'This invite link contains an invalid section ID. Clear this invite or ask your Plant Admin for a fresh link.';
      }
      return null;
    } catch {
      return 'Could not read the invite link. Clear this invite to sign in normally.';
    }
  });
  const [inviteLookupPending, setInviteLookupPending] = useState(false);
  const [inviteContext, setInviteContext] = useState<ActiveInviteContext | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const sp = new URLSearchParams(window.location.search);
      const rawInvite = (sp.get('invite') || '').trim();
      const rawToken = (sp.get('token') || '').trim();
      const rawScope = (sp.get('scope') || '').trim().toLowerCase();
      const rawSecStr = (sp.get('sec') || '').trim();
      const rawSec = Number(rawSecStr || 0);
      if (!rawInvite || !rawToken) return null;
      const code = formatCompanyCode(rawInvite);
      if (!code || !isValidCompanyCodeForDoc(code)) return null;
      if (!/^[a-zA-Z0-9_-]{4,128}$/.test(rawToken)) return null;
      const isCompanyScope = rawScope === 'company' || rawToken.startsWith('co_');
      if (!isCompanyScope && rawSecStr && (!Number.isFinite(rawSec) || rawSec <= 0)) return null;
      return {
        scope: isCompanyScope ? 'company' : 'section',
        companyCode: code,
        sectionId: !isCompanyScope && Number.isFinite(rawSec) && rawSec > 0 ? Math.floor(rawSec) : 0,
        token: rawToken,
      };
    } catch {
      return null;
    }
  });
  const [onboardingCompanyCode, setOnboardingCompanyCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const sp = new URLSearchParams(window.location.search);
      const rawInvite = (sp.get('invite') || '').trim();
      return rawInvite ? formatCompanyCode(rawInvite) : '';
    } catch {
      return '';
    }
  });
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

  // Section & company-wide invites & mobile hierarchy quick-add state
  const [sectionInvites, setSectionInvites] = useState<SectionInvite[]>([]);
  const [companyInvites, setCompanyInvites] = useState<CompanyInvite[]>([]);
  const [quickAddRequest, setQuickAddRequest] = useState<{
    seq: number;
    type?: AssetQuickAddType;
  } | null>(null);
  const [isViewingReadOnlySection, setIsViewingReadOnlySection] = useState(false);
  const [showMobileQuickAddModal, setShowMobileQuickAddModal] = useState(false);

  const CUSTOM_ROLES_CACHE_PREFIX = 'cmms_company_custom_roles_v1_';
  const loadCachedCustomRoles = useCallback((companyCode: string): string[] => {
    const norm = formatCompanyCode(companyCode || '');
    if (!norm || typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(`${CUSTOM_ROLES_CACHE_PREFIX}${norm}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    const norm = formatCompanyCode(workspaceProfile.companyCode || '');
    if (!norm || isDemoMode || typeof window === 'undefined') return;
    if (!plantData.customRoles || plantData.customRoles.length === 0) return;
    try {
      localStorage.setItem(
        `${CUSTOM_ROLES_CACHE_PREFIX}${norm}`,
        JSON.stringify(plantData.customRoles)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [workspaceProfile.companyCode, plantData.customRoles, isDemoMode]);

  const availableCompanyRoles = useMemo(
    () =>
      mergeAvailableRoles(
        plantData.customRoles,
        plantData.users.map((u) => u.role)
      ),
    [plantData.customRoles, plantData.users]
  );

  const onboardingAvailableRoles = useMemo(() => {
    const code = formatCompanyCode(
      onboardingCompanyCode || inviteContext?.companyCode || workspaceProfile.companyCode
    );
    const cached = loadCachedCustomRoles(code);
    return mergeAvailableRoles(cached, inviteContext?.companyCode === code ? plantData.customRoles : undefined);
  }, [
    onboardingCompanyCode,
    inviteContext?.companyCode,
    workspaceProfile.companyCode,
    plantData.customRoles,
    loadCachedCustomRoles,
  ]);

  const clearInviteFromUrl = useCallback(() => {
    setInviteContext(null);
    setInviteLinkError(null);
    setInviteLookupPending(false);
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      url.searchParams.delete('sec');
      url.searchParams.delete('scope');
      url.searchParams.delete('token');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!inviteContext?.companyCode || !inviteContext?.token) {
      setInviteLookupPending(false);
      return;
    }
    if (!user?.emailVerified) {
      setInviteLookupPending(false);
      return;
    }
    let cancelled = false;
    setInviteLookupPending(true);
    const isCompanyInviteLink =
      inviteContext.scope === 'company' || inviteContext.token.startsWith('co_');

    if (isCompanyInviteLink) {
      void lookupCompanyInviteInFirestore(inviteContext.companyCode, inviteContext.token)
        .then((found) => {
          if (cancelled) return;
          if (!found) {
            setInviteLinkError(
              'This company invite link does not exist or could not be found. Ask your Department Head or Plant Admin for a fresh link.'
            );
            return;
          }
          if (!found.active) {
            setInviteLinkError(
              'This company invite link has been revoked by a company admin. Request a new invite link or clear this invite to continue.'
            );
            return;
          }
          setInviteLinkError(null);
          setInviteContext((prev) =>
            prev
              ? {
                  ...prev,
                  scope: 'company',
                  companyName: found.companyName,
                  sectionId: 0,
                  defaultRole: found.defaultRole,
                }
              : prev
          );
          if (found.defaultRole) {
            setOnboardingRole(found.defaultRole);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setInviteLinkError(
              'Could not verify this company invite link. Clear this invite or ask your Plant Admin for a fresh link.'
            );
          }
        })
        .finally(() => {
          if (!cancelled) setInviteLookupPending(false);
        });
    } else {
      void lookupSectionInviteInFirestore(inviteContext.companyCode, inviteContext.token)
        .then((found) => {
          if (cancelled) return;
          if (!found) {
            setInviteLinkError(
              'This section invite link does not exist or could not be found. Check with your Plant Admin or clear this invite to continue.'
            );
            return;
          }
          if (!found.active) {
            setInviteLinkError(
              'This section invite link has been revoked by the Plant Admin. Request a new invite link or clear this invite to continue.'
            );
            return;
          }
          if (inviteContext.sectionId > 0 && found.sectionId !== inviteContext.sectionId) {
            setInviteLinkError(
              'This invite link is mismatched (section ID does not match token). Clear this invite or ask your Plant Admin for a fresh link.'
            );
            return;
          }
          setInviteLinkError(null);
          setInviteContext((prev) =>
            prev
              ? {
                  ...prev,
                  scope: 'section',
                  companyName: found.companyName,
                  sectionId: found.sectionId || prev.sectionId,
                  sectionCode: found.sectionCode,
                  sectionName: found.sectionName,
                  defaultRole: found.defaultRole,
                }
              : prev
          );
          if (found.defaultRole && !isAdminRoleName(found.defaultRole)) {
            setOnboardingRole((curr) =>
              isAdminRoleName(curr) || !curr ? found.defaultRole : curr
            );
          }
        })
        .catch(() => {
          if (!cancelled) {
            setInviteLinkError(
              'Could not verify this section invite link. Clear this invite or ask your Plant Admin for a fresh link.'
            );
          }
        })
        .finally(() => {
          if (!cancelled) setInviteLookupPending(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [
    inviteContext?.companyCode,
    inviteContext?.token,
    inviteContext?.scope,
    inviteContext?.sectionId,
    user?.emailVerified,
  ]);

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

  const initModalRole = useCallback(
    (nextRole: string) => {
      const clean = (nextRole || '').trim() || PLANT_ROLES[0];
      setModalRole(clean);
      setModalCustomRoleMode(!availableCompanyRoles.includes(clean));
    },
    [availableCompanyRoles]
  );

  const isWebsiteSuperAdmin = Boolean(
    user?.email &&
      SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === user.email!.toLowerCase())
  );

  const derivedCurrentRole = isDemoMode
    ? 'Plant Manager'
    : plantData.currentUser?.role || workspaceProfile.selectedRole || PLANT_ROLES[0];
  const isCompanyOwner = Boolean(
    !isDemoMode && user?.uid && plantData.companyOwnerUid && user.uid === plantData.companyOwnerUid
  );
  const isCompanyAdmin = Boolean(
    isDemoMode || isWebsiteSuperAdmin || isCompanyOwner || isAdminRoleName(derivedCurrentRole)
  );
  const isCurrentUserSectionScoped = useMemo(
    () => !isDemoMode && isMemberSectionScoped(plantData.currentUser, isCompanyAdmin),
    [isDemoMode, plantData.currentUser, isCompanyAdmin]
  );
  const sectionScopedPlantData = useMemo(
    () => (isDemoMode ? plantData : scopePlantStateToUserSections(plantData, isCompanyAdmin)),
    [isDemoMode, plantData, isCompanyAdmin]
  );

  useEffect(() => {
    if (isDemoMode || !user?.emailVerified || !workspaceProfile.companyCode || !isCompanyAdmin) {
      setSectionInvites((prev) => (prev.length === 0 ? prev : []));
      setCompanyInvites((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    let cancelled = false;
    void fetchSectionInvitesFromFirestore(workspaceProfile.companyCode)
      .then((list) => {
        if (!cancelled) setSectionInvites(list);
      })
      .catch(() => {
        if (!cancelled) setSectionInvites((prev) => (prev.length === 0 ? prev : []));
      });
    void fetchCompanyInvitesFromFirestore(workspaceProfile.companyCode)
      .then((list) => {
        if (!cancelled) setCompanyInvites(list);
      })
      .catch(() => {
        if (!cancelled) setCompanyInvites((prev) => (prev.length === 0 ? prev : []));
      });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, user?.emailVerified, workspaceProfile.companyCode, isCompanyAdmin]);

  useEffect(() => {
    if (!isWebsiteSuperAdmin && activeNav === 'companies') {
      setActiveNav('dashboard');
    }
  }, [isWebsiteSuperAdmin, activeNav]);

  const openSectionFolder = useCallback(
    (sectionId: number) => {
      navigateAssetFocus({
        sectionId,
        machineId: null,
        componentId: null,
        sparePartId: null,
        viewMode: 'folders',
      });
      setActiveNav('assets');
      setMobileMenuOpen(false);
    },
    [navigateAssetFocus]
  );

  const openMachineFolder = useCallback(
    (machineId: number, componentId?: number | null, sparePartId?: number | null) => {
      const m = plantData.machines.find((x) => x.id === machineId);
      navigateAssetFocus({
        sectionId: m?.sectionId || null,
        machineId,
        componentId: componentId || null,
        sparePartId: sparePartId || null,
        machineSubTab: sparePartId ? 'spares' : 'components',
        viewMode: 'folders',
      });
      setActiveNav('assets');
      setMobileMenuOpen(false);
    },
    [plantData.machines, navigateAssetFocus]
  );

  // Sync URL pathname for routed views (/login, /dashboard, /assets, /machines/:id, /spare-parts, /alerts, /reports, /settings)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isAuthenticatedSession = isDemoMode || (Boolean(user) && Boolean(workspaceProfile.companyCode));
    let targetPath = '/login';
    if (isAuthenticatedSession) {
      if (activeNav === 'assets') {
        targetPath = assetFocus?.machineId ? `/machines/${assetFocus.machineId}` : '/assets';
      } else if (activeNav === 'energy') {
        targetPath = '/energy';
      } else if (activeNav === 'store' || activeNav === 'procurement') {
        targetPath = '/spare-parts';
      } else if (activeNav === 'alerts' || activeNav === 'maintenance' || activeNav === 'complaints') {
        targetPath = '/alerts';
      } else if (activeNav === 'reports' || activeNav === 'activity' || activeNav === 'documents') {
        targetPath = '/reports';
      } else if (
        activeNav === 'settings' ||
        activeNav === 'users' ||
        activeNav === 'update-requests' ||
        activeNav === 'instructions' ||
        activeNav === 'companies'
      ) {
        targetPath = '/settings';
      } else {
        targetPath = '/dashboard';
      }
    }
    if (window.location.pathname !== targetPath) {
      try {
        const keepSearch = !isAuthenticatedSession && (inviteContext || inviteLinkError) ? window.location.search : '';
        window.history.replaceState(null, '', `${targetPath}${keepSearch}`);
      } catch {
        // ignore sandbox history errors
      }
    }
  }, [isDemoMode, user, workspaceProfile.companyCode, activeNav, assetFocus?.machineId, inviteContext, inviteLinkError]);

  // Global Quick Search Results across the active workspace (scoped to assigned section when invited)
  const searchResults: GlobalSearchResult[] = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    const results: GlobalSearchResult[] = [];

    for (const sec of sectionScopedPlantData.sections) {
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

    for (const m of sectionScopedPlantData.machines) {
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

    for (const part of sectionScopedPlantData.spareParts) {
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

    for (const bd of sectionScopedPlantData.breakdownLogs) {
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

    for (const cmp of sectionScopedPlantData.complaints) {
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

    for (const req of sectionScopedPlantData.requisitions) {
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
    sectionScopedPlantData.sections,
    sectionScopedPlantData.machines,
    sectionScopedPlantData.spareParts,
    sectionScopedPlantData.breakdownLogs,
    sectionScopedPlantData.complaints,
    sectionScopedPlantData.requisitions,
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
      setScreenshotTarget((prev) =>
        prev &&
        prev.companyCode === workspaceProfile.companyCode &&
        prev.companyName === workspaceProfile.companyName
          ? prev
          : {
              companyName: workspaceProfile.companyName,
              companyCode: workspaceProfile.companyCode,
            }
      );
      setShowScreenshotModal(true);
    }
  }, [user, workspaceProfile.companyCode, workspaceProfile.companyName, workspaceProfile.selectedRole, plantData.currentUser?.role]);

  const fetchPlantState = useCallback(async (): Promise<boolean> => {
    if (isDemoMode) {
      setPlantData((prev) => ({
        ...prev,
        syncedAt: new Date().toISOString(),
      }));
      setLastRefreshedAt(new Date());
      return true;
    }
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
        workspaceProfile.selectedShift,
        undefined,
        {
          onSyncWarning: (warnErr) => {
            setApiError(formatFirestoreErrorForUi(warnErr));
          },
        }
      );
      setPlantData(data);
      setLastRefreshedAt(new Date());
      scheduleSaveLocalPlantState(data, workspaceProfile.companyCode);
      return true;
    } catch (err: any) {
      console.error('Failed to load workspace from Cloud Firestore:', err);
      if (isOfflineOrUnavailableError(err)) {
        void testFirestoreConnection();
        const cached = loadLocalPlantState(undefined, { companyCode: workspaceProfile.companyCode });
        if (hasUsablePlantCache(cached)) {
          setPlantData(cached);
        }
      }
      setApiError(formatFirestoreErrorForUi(err));
      return false;
    } finally {
      setSyncing(false);
    }
  }, [isDemoMode, user, workspaceProfile]);

  useEffect(() => {
    if (!user) return;
    if (!workspaceProfile.companyCode) {
      lastLoadedCompanyCodeRef.current = '';
      setPlantData(INITIAL_EMPTY_STATE);
      return;
    }
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    if (lastLoadedCompanyCodeRef.current !== workspaceProfile.companyCode) {
      lastLoadedCompanyCodeRef.current = workspaceProfile.companyCode;
      // Show cached workspace immediately (stale-while-revalidate) while fresh Firestore data loads
      const cached = loadLocalPlantState(undefined, { companyCode: workspaceProfile.companyCode });
      setPlantData(hasUsablePlantCache(cached) ? cached : INITIAL_EMPTY_STATE);
    }

    const initAndSubscribe = async () => {
      const firestoreReady = await fetchPlantState();
      if (cancelled) return;
      if (firestoreReady && isFirestoreReadyForAuth() && workspaceProfile.companyCode) {
        unsubscribe = subscribeToPlantWorkspace(
          workspaceProfile.companyCode,
          (partial) => {
            setPlantData((prev) => {
              // Skip exact redundant initial echo matching the just-fetched workspace snapshot
              if (
                'machines' in partial &&
                partial.syncedAt &&
                prev.syncedAt &&
                partial.syncedAt === prev.syncedAt
              ) {
                return prev;
              }
              const next = { ...prev, ...partial };
              if ('machines' in partial) {
                scheduleSaveLocalPlantState(next, workspaceProfile.companyCode);
              }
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
    inviteToken?: string;
    inviteScope?: 'section' | 'company';
    expectedSectionId?: number;
    explicitRoleChange?: boolean;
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
        updates.starterSeed,
        {
          inviteToken: updates.inviteToken,
          inviteScope: updates.inviteScope,
          expectedSectionId: updates.expectedSectionId,
          explicitRoleChange: updates.explicitRoleChange,
        }
      );
      const syncedRole = freshState.currentUser?.role || targetRole;
      updateWorkspaceProfile({
        companyName: targetName,
        companyCode: targetCode,
        selectedRole: syncedRole,
        selectedShift: targetShift,
      });
      setPlantData(freshState);
      saveLocalPlantState(freshState, targetCode);
      navigateAssetFocus(null);
      if (updates.inviteToken) {
        clearInviteFromUrl();
      }
    } catch (err: any) {
      console.error('Failed to create or switch company profile in Cloud Firestore:', err);
      setApiError(formatFirestoreErrorForUi(err));
      throw err;
    } finally {
      setSyncing(false);
    }
  };

  const handleEnterDemoFacility = useCallback(() => {
    setIsDemoMode(true);
    setPlantData(buildDemoPowerPlantState());
    setLastRefreshedAt(new Date());
    setApiError(null);
    navigateAssetFocus(null);
    setActiveNav('dashboard');
  }, [navigateAssetFocus]);

  const handleLogoutCompany = () => {
    if (isDemoMode) {
      setIsDemoMode(false);
      setPlantData(INITIAL_EMPTY_STATE);
      setApiError(null);
      navigateAssetFocus(null);
      setActiveNav('dashboard');
      return;
    }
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
    navigateAssetFocus(null);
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
        'Please enter a valid company name and alphanumeric Access Code (e.g. SQUARE-TEXTILES).';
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

  const mutateAndRefreshWithState = async (
    url: string,
    method: string,
    payload: any
  ): Promise<PlantStateData> => {
    if (isDemoMode) {
      // Allow live Running/Stopped switch & hour simulation in Demo Facility so operators can inspect the live counters
      const statusMatch = url.match(/^\/api\/machines\/(\d+)\/status$/);
      if (statusMatch && method === 'PATCH') {
        const machineId = Number(statusMatch[1]);
        const nextStatus = payload?.status || 'Stopped';
        let updatedState = plantData;
        setPlantData((prev) => {
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const draft = {
            machines: prev.machines.map((m) => ({ ...m })),
            components: prev.components.map((c) => ({ ...c })),
            spareParts: prev.spareParts.map((sp) => ({ ...sp })),
            preventiveSchedules: prev.preventiveSchedules.map((pm) => ({ ...pm })),
          };
          const target = draft.machines.find((m) => m.id === machineId);
          if (target) {
            if (target.status === 'Running') {
              commitMachineAndLinkedSessionHours(draft, machineId, nowMs);
            }
            target.status = nextStatus;
            target.lastStartedAt = nextStatus === 'Running' ? nowIso : null;
            for (const pm of draft.preventiveSchedules) {
              if (pm.machineId === machineId) {
                pm.complianceStatus = computeRunningHourPmStatus(pm, target.operatingHours).complianceStatus;
              }
            }
          }
          updatedState = { ...prev, ...draft, syncedAt: nowIso };
          return updatedState;
        });
        pushToast('info', `Demo preview: Unit status set to ${nextStatus} (local preview only).`);
        return updatedState;
      }
      const runningHoursMatch = url.match(/^\/api\/machines\/(\d+)\/running-hours$/);
      if (runningHoursMatch && method === 'PATCH') {
        const machineId = Number(runningHoursMatch[1]);
        const nextHr = Math.max(0, Number(payload?.operatingHours) || 0);
        let updatedState = plantData;
        setPlantData((prev) => {
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const draft = {
            machines: prev.machines.map((m) => ({ ...m })),
            components: prev.components.map((c) => ({ ...c })),
            spareParts: prev.spareParts.map((sp) => ({ ...sp })),
            preventiveSchedules: prev.preventiveSchedules.map((pm) => ({ ...pm })),
          };
          applyMachineRunningHourDelta(draft, machineId, nextHr, nowMs);
          updatedState = { ...prev, ...draft, syncedAt: nowIso };
          return updatedState;
        });
        pushToast('info', 'Demo preview: Meter updated and cascaded to linked items (local preview only).');
        return updatedState;
      }
      const resetCmpMatch = url.match(/^\/api\/components\/(\d+)\/reset-lifetime$/);
      if (resetCmpMatch && method === 'POST') {
        const compId = Number(resetCmpMatch[1]);
        let updatedState = plantData;
        setPlantData((prev) => {
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const draft = {
            machines: prev.machines.map((m) => ({ ...m })),
            components: prev.components.map((c) => ({ ...c })),
            spareParts: prev.spareParts.map((sp) => ({ ...sp })),
            preventiveSchedules: prev.preventiveSchedules.map((pm) => ({ ...pm })),
          };
          const comp = draft.components.find((c) => c.id === compId);
          if (comp) {
            const parent = draft.machines.find((m) => m.id === comp.machineId);
            if (parent?.status === 'Running') {
              commitMachineAndLinkedSessionHours(draft, parent.id, nowMs);
            }
            comp.runningHours = 0;
            comp.lastResetAt = nowIso;
            if (payload?.installedDate) comp.installedDate = String(payload.installedDate).slice(0, 10);
            if (payload?.lifetimeHours !== undefined && payload?.lifetimeHours !== '') {
              comp.lifetimeHours = Math.max(0, Number(payload.lifetimeHours) || 0);
            }
          }
          updatedState = { ...prev, ...draft, syncedAt: nowIso };
          return updatedState;
        });
        pushToast('info', 'Demo preview: Component hours reset (local preview only).');
        return updatedState;
      }
      const resetSpMatch = url.match(/^\/api\/spare-parts\/(\d+)\/reset-lifetime$/);
      if (resetSpMatch && method === 'POST') {
        const spId = Number(resetSpMatch[1]);
        let updatedState = plantData;
        setPlantData((prev) => {
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const draft = {
            machines: prev.machines.map((m) => ({ ...m })),
            components: prev.components.map((c) => ({ ...c })),
            spareParts: prev.spareParts.map((sp) => ({ ...sp })),
            preventiveSchedules: prev.preventiveSchedules.map((pm) => ({ ...pm })),
          };
          const sp = draft.spareParts.find((p) => p.id === spId);
          if (sp) {
            const parentId = getSparePartParentMachineId(sp, draft.components);
            const parent = parentId ? draft.machines.find((m) => m.id === parentId) : undefined;
            if (parent?.status === 'Running') {
              commitMachineAndLinkedSessionHours(draft, parent.id, nowMs);
            }
            sp.runningHours = 0;
            sp.lastResetAt = nowIso;
            sp.lastReplacedAt = String(payload?.installedDate || nowIso.slice(0, 10)).slice(0, 10);
            if (payload?.lifetimeHours !== undefined && payload?.lifetimeHours !== '') {
              sp.lifetimeHours = Math.max(0, Number(payload.lifetimeHours) || 0);
            }
          }
          updatedState = { ...prev, ...draft, syncedAt: nowIso };
          return updatedState;
        });
        pushToast('info', 'Demo preview: Spare part hours reset (local preview only).');
        return updatedState;
      }
      const moveCompMatch = url.match(/^\/api\/components\/(\d+)\/move$/);
      if (moveCompMatch && method === 'POST') {
        const compId = Number(moveCompMatch[1]);
        const dir = payload?.direction === 'up' ? 'up' : 'down';
        let updatedState = plantData;
        setPlantData((prev) => {
          const target = prev.components.find((c) => c.id === compId);
          if (!target) return prev;
          const components = moveOrderedSubset(
            prev.components,
            (c) => c.machineId === target.machineId,
            compId,
            dir
          );
          updatedState = { ...prev, components };
          return updatedState;
        });
        return updatedState;
      }
      const moveSpMatch = url.match(/^\/api\/spare-parts\/(\d+)\/move$/);
      if (moveSpMatch && method === 'POST') {
        const spId = Number(moveSpMatch[1]);
        const dir = payload?.direction === 'up' ? 'up' : 'down';
        let updatedState = plantData;
        setPlantData((prev) => {
          const spareParts = moveSparePartOrdered(prev.spareParts, prev.components, spId, dir, {
            scope: payload?.scope,
            componentId: payload?.componentId ?? null,
            machineId: payload?.machineId ?? null,
          });
          updatedState = { ...prev, spareParts };
          return updatedState;
        });
        return updatedState;
      }
      if (url === '/api/machine-history' && method === 'POST') {
        let updatedState = plantData;
        setPlantData((prev) => {
          const nextId = prev.machineHistory.reduce((max, h) => (h.id > max ? h.id : max), 0) + 1;
          const eventDate = String(payload?.eventDate || new Date().toISOString().slice(0, 10)).trim();
          const newEntry = {
            id: nextId,
            machineId: Number(payload?.machineId),
            eventType: String(payload?.eventType || 'Scheduled Maintenance').trim(),
            summary: String(payload?.summary || 'Maintenance log entry').trim(),
            partsReplaced: String(payload?.partsReplaced || '').trim(),
            technician: String(payload?.technician || '').trim(),
            costIncurred: Number(payload?.costIncurred) || 0,
            eventDate,
            completedAt: payload?.completedAt ? String(payload.completedAt) : new Date().toISOString(),
            counterName: payload?.counterName ? String(payload.counterName).trim() : undefined,
            runningHrAtCompletion:
              payload?.runningHrAtCompletion !== undefined && payload?.runningHrAtCompletion !== null && payload?.runningHrAtCompletion !== ''
                ? Number(payload.runningHrAtCompletion)
                : undefined,
            workDescription: String(payload?.workDescription || '').trim(),
            notes: String(payload?.notes || '').trim(),
          };
          updatedState = {
            ...prev,
            machineHistory: [newEntry, ...prev.machineHistory],
            syncedAt: new Date().toISOString(),
          };
          return updatedState;
        });
        pushToast('info', 'Demo preview: Log book entry added (local preview only).');
        return updatedState;
      }
      const historyItemMatch = url.match(/^\/api\/machine-history\/(\d+)$/);
      if (historyItemMatch && method === 'PATCH') {
        const entryId = Number(historyItemMatch[1]);
        let updatedState = plantData;
        setPlantData((prev) => {
          const machineHistory = prev.machineHistory.map((h) => {
            if (h.id !== entryId) return h;
            return {
              ...h,
              eventType: payload?.eventType !== undefined ? String(payload.eventType).trim() : h.eventType,
              summary: payload?.summary !== undefined ? String(payload.summary).trim() : h.summary,
              partsReplaced: payload?.partsReplaced !== undefined ? String(payload.partsReplaced).trim() : h.partsReplaced,
              technician: payload?.technician !== undefined ? String(payload.technician).trim() : h.technician,
              costIncurred: payload?.costIncurred !== undefined ? Number(payload.costIncurred) || 0 : h.costIncurred,
              eventDate: payload?.eventDate !== undefined ? String(payload.eventDate).trim() : h.eventDate,
              counterName: payload?.counterName !== undefined ? String(payload.counterName || '').trim() || undefined : h.counterName,
              runningHrAtCompletion:
                payload?.runningHrAtCompletion !== undefined
                  ? payload.runningHrAtCompletion === null || payload.runningHrAtCompletion === ''
                    ? undefined
                    : Number(payload.runningHrAtCompletion)
                  : h.runningHrAtCompletion,
              workDescription: payload?.workDescription !== undefined ? String(payload.workDescription).trim() : h.workDescription,
              notes: payload?.notes !== undefined ? String(payload.notes).trim() : h.notes,
            };
          });
          updatedState = { ...prev, machineHistory, syncedAt: new Date().toISOString() };
          return updatedState;
        });
        pushToast('info', 'Demo preview: Log book entry updated (local preview only).');
        return updatedState;
      }
      if (historyItemMatch && method === 'DELETE') {
        const entryId = Number(historyItemMatch[1]);
        let updatedState = plantData;
        setPlantData((prev) => {
          updatedState = {
            ...prev,
            machineHistory: prev.machineHistory.filter((h) => h.id !== entryId),
            syncedAt: new Date().toISOString(),
          };
          return updatedState;
        });
        pushToast('info', 'Demo preview: Log book entry removed (local preview only).');
        return updatedState;
      }
      const msg = 'Demo facility is read-only. Sign in with Google to save changes.';
      pushToast('info', msg);
      throw new Error(msg);
    }

    // Optimistic instant swap for Component / Spare Part reordering so arrow taps feel immediate
    const moveCompMatch = url.match(/^\/api\/components\/(\d+)\/move$/);
    const moveSpMatch = url.match(/^\/api\/spare-parts\/(\d+)\/move$/);
    const previousSnapshot = moveCompMatch || moveSpMatch ? plantData : null;
    if (moveCompMatch && method === 'POST') {
      const compId = Number(moveCompMatch[1]);
      const dir = payload?.direction === 'up' ? 'up' : 'down';
      setPlantData((prev) => {
        const target = prev.components.find((c) => c.id === compId);
        if (!target) return prev;
        return {
          ...prev,
          components: moveOrderedSubset(
            prev.components,
            (c) => c.machineId === target.machineId,
            compId,
            dir
          ),
        };
      });
    } else if (moveSpMatch && method === 'POST') {
      const spId = Number(moveSpMatch[1]);
      const dir = payload?.direction === 'up' ? 'up' : 'down';
      setPlantData((prev) => ({
        ...prev,
        spareParts: moveSparePartOrdered(prev.spareParts, prev.components, spId, dir, {
          scope: payload?.scope,
          componentId: payload?.componentId ?? null,
          machineId: payload?.machineId ?? null,
        }),
      }));
    }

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
      setLastRefreshedAt(new Date());
      saveLocalPlantState(freshState, workspaceProfile.companyCode);
      if (!moveCompMatch && !moveSpMatch) {
        pushToast('success', 'Saved to plant workspace.');
      }
      return freshState;
    } catch (err: any) {
      if (previousSnapshot) {
        setPlantData(previousSnapshot);
      }
      console.error(`Firestore mutation failed (${method} ${url}):`, err);
      const errMsg = formatFirestoreErrorForUi(err);
      setApiError(errMsg);
      pushToast('error', errMsg);
      throw err;
    } finally {
      setSyncing(false);
    }
  };

  const mutateAndRefresh = async (url: string, method: string, payload: any): Promise<void> => {
    await mutateAndRefreshWithState(url, method, payload);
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

    if (inviteLinkError) {
      setOnboardingInlineError(inviteLinkError);
      return;
    }

    const cleanRole = onboardingRole.trim().slice(0, 80);
    if (!cleanRole || cleanRole === CUSTOM_ROLE_SENTINEL) {
      setOnboardingRoleError(copy.validation.emptyCustomRole);
      return;
    }

    const rawCode = inviteContext ? inviteContext.companyCode : onboardingCompanyCode.trim();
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

    const isCompanyInviteLink =
      inviteContext?.scope === 'company' || Boolean(inviteContext?.token?.startsWith('co_'));
    if (inviteContext && !isCompanyInviteLink && isAdminRoleName(cleanRole)) {
      setOnboardingRoleError('Invited section members must select a non-admin role.');
      return;
    }

    setOnboardingSubmitting(true);
    try {
      let signedIn = Boolean(auth?.currentUser && auth.currentUser.emailVerified);
      if (!signedIn) {
        signedIn = await signInWithGoogleAccountSelector();
      }
      if (!signedIn || !auth?.currentUser) {
        setOnboardingInlineError(copy.validation.signInCancelled);
        return;
      }

      const normalizedShift = normalizeShiftLabel(onboardingShift);

      if (formattedCode) {
        await handleSwitchProfileAndRole({
          companyCode: formattedCode,
          companyName: inviteContext?.companyName || rawCode,
          role: isCompanyInviteLink && inviteContext?.defaultRole ? inviteContext.defaultRole : cleanRole,
          shift: normalizedShift,
          inviteToken: inviteContext?.token,
          inviteScope: isCompanyInviteLink ? 'company' : inviteContext ? 'section' : undefined,
          expectedSectionId: isCompanyInviteLink ? undefined : inviteContext?.sectionId,
          explicitRoleChange: true,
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
          explicitRoleChange: true,
        });
      }
    } catch (err: any) {
      setOnboardingInlineError(formatFirestoreErrorForUi(err));
    } finally {
      setOnboardingSubmitting(false);
    }
  };

  const currentCompanyCode = isDemoMode ? 'DEMO-UNIT-04' : workspaceProfile.companyCode;

  const [clearedAlertIds, setClearedAlertIds] = useState<string[]>(() =>
    loadClearedAlertsFromStorage(isDemoMode ? 'DEMO-UNIT-04' : workspaceProfile.companyCode)
  );

  useEffect(() => {
    setClearedAlertIds(loadClearedAlertsFromStorage(currentCompanyCode));
  }, [currentCompanyCode]);

  const handleClearAlert = useCallback(
    (id: string) => {
      setClearedAlertIds((prev) => {
        const next = prev.includes(id) ? prev : [...prev, id];
        saveClearedAlertsToStorage(next, currentCompanyCode);
        return next;
      });
      pushToast('info', 'Alert stopped & silenced');
    },
    [currentCompanyCode, pushToast]
  );

  const handleRestoreAlert = useCallback(
    (id: string) => {
      setClearedAlertIds((prev) => {
        const next = prev.filter((x) => x !== id);
        saveClearedAlertsToStorage(next, currentCompanyCode);
        return next;
      });
      pushToast('info', 'Alert restored to active notifications');
    },
    [currentCompanyCode, pushToast]
  );

  const handleClearAllAlerts = useCallback(
    (ids: string[]) => {
      setClearedAlertIds((prev) => {
        const next = Array.from(new Set([...prev, ...ids]));
        saveClearedAlertsToStorage(next, currentCompanyCode);
        return next;
      });
      pushToast('info', 'All active alerts cleared & silenced');
    },
    [currentCompanyCode, pushToast]
  );

  const handleRestoreAllAlerts = useCallback(() => {
    setClearedAlertIds([]);
    saveClearedAlertsToStorage([], currentCompanyCode);
    pushToast('info', 'All alerts restored to active feed');
  }, [currentCompanyCode, pushToast]);

  const shellCopy = DASHBOARD_COPY[language];

  // Top-bar alerts summary (overdue PM + due within 50h + open breakdowns + unresolved low stock)
  const shellAlertsSummary = useMemo(() => {
    const now = Date.now();
    const items: {
      id: string;
      title: string;
      subtitle: string;
      severity: 'critical' | 'warning';
      machineId?: number;
      componentId?: number;
    }[] = [];

    for (const cmp of sectionScopedPlantData.components) {
      const liveCmpHr = getEffectiveComponentRunningHours(
        cmp,
        sectionScopedPlantData.machines,
        now
      );
      const life = computeComponentLifetimeStatus(cmp, liveCmpHr);
      const m = sectionScopedPlantData.machines.find((x) => x.id === cmp.machineId);
      if (life.state === 'overdue') {
        items.push({
          id: `cmp-life-ov-${cmp.id}`,
          title: `${m?.code || `MCH-${cmp.machineId}`} · ${cmp.code} ${cmp.name}`,
          subtitle:
            life.overdueHours > 0
              ? `OVERDUE +${life.overdueHours.toFixed(1)}h (${life.runningHours.toFixed(0)}/${life.lifetimeHours.toFixed(0)}h)`
              : `OVERDUE (${life.runningHours.toFixed(0)}/${life.lifetimeHours.toFixed(0)}h)`,
          severity: 'critical',
          machineId: cmp.machineId,
          componentId: cmp.id,
        });
      } else if (life.state === 'warning') {
        items.push({
          id: `cmp-life-warn-${cmp.id}`,
          title: `${m?.code || `MCH-${cmp.machineId}`} · ${cmp.code} ${cmp.name}`,
          subtitle: `${Math.round(life.percentUsed)}% Lifetime · ${life.remainingHours.toFixed(0)}h left`,
          severity: 'warning',
          machineId: cmp.machineId,
          componentId: cmp.id,
        });
      }
    }

    for (const sp of sectionScopedPlantData.spareParts) {
      const parentMachineId = getSparePartParentMachineId(sp, sectionScopedPlantData.components);
      if (!parentMachineId) continue;
      const liveSpHr = getEffectiveSparePartRunningHours(
        sp,
        sectionScopedPlantData.machines,
        sectionScopedPlantData.components,
        now
      );
      const life = computeSparePartLifetimeStatus(sp, liveSpHr);
      if (life.state === 'overdue') {
        const m = sectionScopedPlantData.machines.find((x) => x.id === parentMachineId);
        items.push({
          id: `sp-life-ov-${sp.id}`,
          title: `${m?.code || `MCH-${parentMachineId}`} · ${sp.partNumber} ${sp.name}`,
          subtitle:
            life.overdueHours > 0
              ? `OVERDUE +${life.overdueHours.toFixed(1)}h (${life.runningHours.toFixed(0)}/${life.lifetimeHours.toFixed(0)}h)`
              : `OVERDUE (${life.runningHours.toFixed(0)}/${life.lifetimeHours.toFixed(0)}h)`,
          severity: 'critical',
          machineId: parentMachineId,
          componentId: sp.componentId ?? undefined,
        });
      } else if (life.state === 'warning') {
        const m = sectionScopedPlantData.machines.find((x) => x.id === parentMachineId);
        items.push({
          id: `sp-life-warn-${sp.id}`,
          title: `${m?.code || `MCH-${parentMachineId}`} · ${sp.partNumber} ${sp.name}`,
          subtitle: `${Math.round(life.percentUsed)}% Spare Life · ${life.remainingHours.toFixed(0)}h left`,
          severity: 'warning',
          machineId: parentMachineId,
          componentId: sp.componentId ?? undefined,
        });
      }
    }

    for (const pm of sectionScopedPlantData.preventiveSchedules) {
      const m = sectionScopedPlantData.machines.find((x) => x.id === pm.machineId);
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

    for (const bd of sectionScopedPlantData.breakdownLogs) {
      if (bd.status !== 'Resolved' && bd.status !== 'Closed') {
        items.push({
          id: `bd-${bd.id}`,
          title: `${bd.ticketCode} · ${bd.failureMode}`,
          subtitle: shellCopy.attentionTable.statuses.breakdown,
          severity: 'critical',
        });
      }
    }

    for (const al of sectionScopedPlantData.lowStockAlerts) {
      if (al.alertStatus !== 'Resolved') {
        const part = sectionScopedPlantData.spareParts.find((p) => p.id === al.sparePartId);
        // Exclude asset-linked parts: low stock status is strictly for general store stock balance
        if (
          part &&
          ((part.machineId !== null && part.machineId !== undefined) ||
            (part.componentId !== null && part.componentId !== undefined))
        ) {
          continue;
        }
        items.push({
          id: `ls-${al.id}`,
          title: part ? `${part.partNumber} · ${part.name}` : `Part #${al.sparePartId}`,
          subtitle: `${al.currentQty}/${al.thresholdQty} (${shellCopy.attentionTable.statuses.lowStock})`,
          severity: 'warning',
        });
      }
    }

    const activeItems = items.filter((item) => !isAlertCleared(item.id, clearedAlertIds));
    const hasCritical = activeItems.some((i) => i.severity === 'critical');
    return { items: activeItems, allItems: items, count: activeItems.length, hasCritical };
  }, [sectionScopedPlantData, shellCopy, clearedAlertIds]);

  const inAppInviteDialog = useMemo<{
    title: string;
    message: string;
    canSwitchAccount: boolean;
  } | null>(() => {
    if (isDemoMode || !user || !workspaceProfile.companyCode) return null;
    if (inviteLookupPending) return null;
    if (inviteLinkError) {
      return {
        title: 'Invalid or Blocked Invite Link',
        message: inviteLinkError,
        canSwitchAccount: false,
      };
    }
    if (!inviteContext) return null;
    const activeCode = workspaceProfile.companyCode;
    const activeName = workspaceProfile.companyName || activeCode;
    if (inviteContext.companyCode !== activeCode) {
      return {
        title: 'Invite Belongs to Another Workspace',
        message: `You opened a ${
          inviteContext.scope === 'company' ? 'company' : 'section'
        } invite link for ${
          inviteContext.companyName || inviteContext.companyCode
        }, but you are currently signed into ${activeName} (${
          user.email || 'active session'
        }). Sign out to switch accounts, or exit this invite link to stay in your current workspace.`,
        canSwitchAccount: true,
      };
    }
    if (!plantData.currentUser || isCompanyAdmin || inviteContext.scope === 'company') return null;
    if (
      inviteContext.sectionId > 0 &&
      !plantData.currentUser.assignedSectionIds?.includes(inviteContext.sectionId)
    ) {
      const targetSecLabel =
        inviteContext.sectionName || `Section #${inviteContext.sectionId}`;
      return {
        title: 'Section Assignment Locked',
        message: `You opened an invite link for ${targetSecLabel}, but your account (${
          user.email || 'current user'
        }) is already registered in ${activeName}. Only a Plant Admin can move or reassign your section in Users & Roles.`,
        canSwitchAccount: true,
      };
    }
    return null;
  }, [
    isDemoMode,
    user,
    workspaceProfile.companyCode,
    workspaceProfile.companyName,
    inviteLookupPending,
    inviteLinkError,
    inviteContext,
    plantData.currentUser,
    isCompanyAdmin,
  ]);

  useEffect(() => {
    if (isDemoMode || !user || !workspaceProfile.companyCode) return;
    if (inviteLookupPending || inviteLinkError || !inviteContext) return;
    if (inviteContext.companyCode !== workspaceProfile.companyCode) return;
    if (!plantData.currentUser) return;
    if (inviteContext.scope === 'company') {
      clearInviteFromUrl();
      pushToast('info', 'Verified: your account is already a member of this company workspace.');
      return;
    }
    if (isCompanyAdmin) {
      clearInviteFromUrl();
      pushToast('info', 'Signed in as Plant Admin — you already have access to all sections.');
      return;
    }
    if (
      inviteContext.sectionId > 0 &&
      plantData.currentUser.assignedSectionIds?.includes(inviteContext.sectionId)
    ) {
      clearInviteFromUrl();
      pushToast('info', 'Verified: your account is already assigned to this section.');
    }
  }, [
    isDemoMode,
    user,
    workspaceProfile.companyCode,
    inviteLookupPending,
    inviteLinkError,
    inviteContext,
    plantData.currentUser,
    isCompanyAdmin,
    clearInviteFromUrl,
    pushToast,
  ]);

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
          <span className="text-xs font-mono-tech">
            Initializing Industrial CMMS Terminal...
          </span>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STREAMLINED BILINGUAL SPLIT-SCREEN ONBOARDING
  // =========================================================================
  if (!isDemoMode && (!user || !workspaceProfile.companyCode)) {
    return (
      <OnboardingScreen
        language={language}
        onChangeLanguage={setLanguage}
        companyCode={onboardingCompanyCode}
        onChangeCompanyCode={setOnboardingCompanyCode}
        role={onboardingRole}
        onChangeRole={setOnboardingRole}
        availableRoles={onboardingAvailableRoles}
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
        onEnterDemoFacility={handleEnterDemoFacility}
        inviteContext={inviteContext}
        inviteLinkError={inviteLinkError}
        onClearInvite={() => {
          clearInviteFromUrl();
          setOnboardingCompanyCode('');
          setOnboardingInlineError(null);
        }}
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

  const currentActiveRole = isDemoMode
    ? 'Plant Manager'
    : plantData.currentUser?.role || workspaceProfile.selectedRole || PLANT_ROLES[0];
  const currentActiveShift = isDemoMode
    ? PLANT_SHIFTS[1]
    : normalizeShiftLabel(
        plantData.currentUser?.shift || workspaceProfile.selectedShift || PLANT_SHIFTS[0]
      );

  const activeCompanyName = isDemoMode
    ? 'Unit 4 Thermal Power Plant'
    : workspaceProfile.companyName;
  const activeCompanyCode = isDemoMode ? 'DEMO-UNIT-04' : workspaceProfile.companyCode;

  const handleCreateSectionInvite = async (
    sectionId: number,
    defaultRole: string
  ): Promise<{ invite: SectionInvite; copied: boolean } | void> => {
    const sec = plantData.sections.find((s) => s.id === sectionId);
    if (!sec || isDemoMode) {
      pushToast('info', 'Invite links are available in live company workspaces.');
      return;
    }
    try {
      const created = await createSectionInviteInFirestore({
        companyCode: activeCompanyCode,
        companyName: activeCompanyName,
        sectionId: sec.id,
        sectionCode: sec.code,
        sectionName: sec.name,
        defaultRole,
      });
      setSectionInvites((prev) => [created, ...prev.filter((i) => i.token !== created.token)]);
      const url = buildSectionInviteUrl(activeCompanyCode, sec.id, created.token);
      const copied = await copyTextToClipboard(url);
      if (copied) {
        pushToast('success', `Invite link created & copied for ${sec.name}`);
      } else {
        pushToast(
          'info',
          `Invite link created for ${sec.name}. Auto-copy was blocked — select the link box to copy.`
        );
      }
      return { invite: created, copied };
    } catch (err: any) {
      pushToast('error', formatFirestoreErrorForUi(err));
      throw err;
    }
  };

  const handleRevokeSectionInvite = async (token: string): Promise<void> => {
    if (isDemoMode) return;
    try {
      await revokeSectionInviteInFirestore(activeCompanyCode, token);
      setSectionInvites((prev) =>
        prev.map((inv) =>
          inv.token === token ? { ...inv, active: false, updatedAt: new Date().toISOString() } : inv
        )
      );
      pushToast('info', 'Section invite link revoked.');
    } catch (err: any) {
      pushToast('error', formatFirestoreErrorForUi(err));
      throw err;
    }
  };

  const handleCopySectionInviteLink = async (sec: Section): Promise<void> => {
    if (isDemoMode) {
      pushToast('info', 'Sign in to a live workspace to share section invite links.');
      return;
    }
    const existing = sectionInvites.find((i) => i.sectionId === sec.id && i.active);
    if (existing) {
      const url = buildSectionInviteUrl(activeCompanyCode, sec.id, existing.token);
      const copied = await copyTextToClipboard(url);
      if (copied) {
        pushToast('success', `Invite link copied for ${sec.name}`);
      } else {
        pushToast(
          'info',
          `Auto-copy is blocked in this window. Open Settings → Users to select and copy the link for ${sec.name}.`
        );
      }
      return;
    }
    await handleCreateSectionInvite(sec.id, 'Technician');
  };

  const handleCreateCompanyInvite = async (
    defaultRole: string
  ): Promise<{ invite: CompanyInvite; copied: boolean } | void> => {
    if (isDemoMode) {
      pushToast('info', 'Invite links are available in live company workspaces.');
      return;
    }
    try {
      const created = await createCompanyInviteInFirestore({
        companyCode: activeCompanyCode,
        companyName: activeCompanyName,
        defaultRole,
      });
      setCompanyInvites((prev) => [created, ...prev.filter((i) => i.token !== created.token)]);
      const url = buildCompanyInviteUrl(activeCompanyCode, created.token);
      const copied = await copyTextToClipboard(url);
      if (copied) {
        pushToast('success', `Company invite link (${created.defaultRole}) created & copied`);
      } else {
        pushToast(
          'info',
          `Company invite link (${created.defaultRole}) created. Auto-copy was blocked — press Ctrl/Cmd+C to copy.`
        );
      }
      return { invite: created, copied };
    } catch (err: any) {
      pushToast('error', formatFirestoreErrorForUi(err));
      throw err;
    }
  };

  const handleRevokeCompanyInvite = async (token: string): Promise<void> => {
    if (isDemoMode) return;
    try {
      await revokeCompanyInviteInFirestore(activeCompanyCode, token);
      setCompanyInvites((prev) =>
        prev.map((inv) =>
          inv.token === token ? { ...inv, active: false, updatedAt: new Date().toISOString() } : inv
        )
      );
      pushToast('info', 'Company invite link revoked.');
    } catch (err: any) {
      pushToast('error', formatFirestoreErrorForUi(err));
      throw err;
    }
  };

  const handleAddCustomRole = async (role: string): Promise<void> => {
    const clean = role.trim().slice(0, 80);
    if (!clean) return;
    await mutateAndRefresh('/api/custom-roles', 'POST', { role: clean });
  };

  const activeSidebarKey: ShellNavKey =
    activeNav === 'assets'
      ? 'assets'
      : activeNav === 'energy'
      ? 'energy'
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

  const shellBreadcrumbSegments: BreadcrumbSegment[] = (() => {
    if (activeNav === 'dashboard') {
      return [{ id: 'dash', label: shellCopy.sidebar.items.dashboard }];
    }
    if (activeNav === 'energy') {
      return [{ id: 'energy', label: shellCopy.sidebar.items.energy }];
    }
    if (activeNav === 'assets') {
      const segs: BreadcrumbSegment[] = [
        {
          id: 'assets-root',
          label: shellCopy.sidebar.items.assets,
          onClick: () =>
            navigateAssetFocus({ sectionId: null, machineId: null, componentId: null, sparePartId: null }),
        },
      ];
      const sec = assetFocus?.sectionId
        ? plantData.sections.find((s) => s.id === assetFocus.sectionId)
        : assetFocus?.machineId
        ? plantData.sections.find(
            (s) => s.id === plantData.machines.find((m) => m.id === assetFocus.machineId)?.sectionId
          )
        : undefined;
      if (sec) {
        segs.push({
          id: `sec-${sec.id}`,
          label: `${sec.code} · ${sec.name}`,
          onClick: () =>
            navigateAssetFocus({
              sectionId: sec.id,
              machineId: null,
              componentId: null,
              sparePartId: null,
              viewMode: 'folders',
            }),
        });
      }
      const mch = assetFocus?.machineId
        ? plantData.machines.find((m) => m.id === assetFocus.machineId)
        : undefined;
      if (mch) {
        segs.push({
          id: `mch-${mch.id}`,
          label: `${mch.code} · ${mch.name}`,
          onClick: () =>
            navigateAssetFocus({
              sectionId: mch.sectionId,
              machineId: mch.id,
              componentId: null,
              sparePartId: null,
              machineSubTab: 'components',
              viewMode: 'folders',
            }),
        });
      }
      const cmp = assetFocus?.componentId
        ? plantData.components.find((c) => c.id === assetFocus.componentId)
        : undefined;
      if (cmp) {
        segs.push({
          id: `cmp-${cmp.id}`,
          label: `${cmp.code} · ${cmp.name}`,
          onClick: () =>
            navigateAssetFocus({
              sectionId: mch?.sectionId ?? sec?.id ?? null,
              machineId: mch?.id ?? cmp.machineId,
              componentId: cmp.id,
              sparePartId: null,
              machineSubTab: 'components',
              viewMode: 'folders',
            }),
        });
      }
      const sp = assetFocus?.sparePartId
        ? plantData.spareParts.find((p) => p.id === assetFocus.sparePartId)
        : undefined;
      if (sp) {
        segs.push({
          id: `sp-${sp.id}`,
          label: `${sp.partNumber} · ${sp.name}`,
        });
      }
      return segs;
    }
    if (activeNav === 'store' || activeNav === 'procurement') {
      return [
        {
          id: 'spares',
          label: shellCopy.sidebar.items.store,
          onClick: () => setActiveNav('store'),
        },
        ...(activeNav === 'procurement'
          ? [{ id: 'proc', label: shellCopy.subBar.procurement }]
          : []),
      ];
    }
    if (activeNav === 'alerts' || activeNav === 'maintenance' || activeNav === 'complaints') {
      return [
        {
          id: 'alerts',
          label: shellCopy.sidebar.items.alerts,
          onClick: () => setActiveNav('alerts'),
        },
        ...(activeNav !== 'alerts'
          ? [{ id: activeNav, label: activeNav === 'maintenance' ? 'PM & Breakdowns' : 'Complaints' }]
          : []),
      ];
    }
    if (activeNav === 'reports' || activeNav === 'activity' || activeNav === 'documents') {
      return [
        {
          id: 'reports',
          label: shellCopy.sidebar.items.reports,
          onClick: () => setActiveNav('reports'),
        },
        ...(activeNav !== 'reports'
          ? [
              {
                id: activeNav,
                label:
                  activeNav === 'activity'
                    ? shellCopy.subBar.activityLog
                    : shellCopy.subBar.documents,
              },
            ]
          : []),
      ];
    }
    return [{ id: 'settings', label: shellCopy.sidebar.items.settings }];
  })();

  const handleManualRefreshClick = async () => {
    const ok = await fetchPlantState();
    if (ok) {
      pushToast('success', 'Plant data refreshed.');
    }
  };

  return (
    <div
      className="min-h-screen flex"
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
        fontFamily: 'var(--font-body)',
      }}
    >
      <a href="#main-content" className="skip-to-content">
        Skip to main content
      </a>
      {/* Global Alert Banner */}
      {apiError && (
        <div
          role="alert"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:max-w-lg z-[70] p-3.5 rounded-[6px] border cmms-badge-critical flex items-start justify-between gap-3 no-print text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
            <div className="space-y-1.5 min-w-0">
              <div className="font-semibold text-xs">Cloud Firestore Sync Error</div>
              <div className="break-words leading-relaxed">{apiError}</div>
              {isOfflineOrUnavailableError(apiError) && (
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      await retryFirestoreNetwork();
                      await fetchPlantState();
                    })();
                  }}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border border-current/40 hover:bg-black/10 font-semibold cursor-pointer disabled:opacity-60"
                >
                  {syncing ? 'Retrying...' : 'Retry Connection'}
                </button>
              )}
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
                className="w-8 h-8 rounded-[6px] border flex items-center justify-center font-semibold shrink-0"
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
                  className="font-semibold tracking-tight truncate"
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
                    if (item.id === 'assets') navigateAssetFocus(null);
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
        {(workspaceProfile.companyCode || isDemoMode) && (
          <div className="p-2 border-t shrink-0" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              onClick={handleLogoutCompany}
              title={isDemoMode ? shellCopy.topBar.exitDemo : shellCopy.sidebar.signOutFacility}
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
                  {isDemoMode ? shellCopy.topBar.exitDemo : shellCopy.sidebar.signOutFacility}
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
                      className="mono absolute -top-1.5 -right-1.5 min-w-[20px] h-[18px] px-1 rounded-[4px] font-semibold flex items-center justify-center border"
                      style={{
                        fontSize: '11px',
                        backgroundColor: shellAlertsSummary.hasCritical
                          ? 'var(--critical)'
                          : 'var(--warning)',
                        borderColor: 'var(--surface)',
                        color: 'var(--on-accent)',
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
                      className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="font-semibold"
                          style={{ fontSize: 'var(--text-label)', color: 'var(--text)' }}
                        >
                          {shellCopy.topBar.alertsHeading}
                        </span>
                        <span
                          className="mono font-semibold px-1.5 py-0.5 rounded-[4px] border text-xs"
                          style={{
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {shellAlertsSummary.count}
                        </span>
                      </div>

                      {shellAlertsSummary.count > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleClearAllAlerts(shellAlertsSummary.items.map((i) => i.id))
                          }
                          title="Mark all notifications as read & stop alerts"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--accent)] hover:text-[var(--text)]"
                          style={{
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <CheckCheck className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                          <span>Read All</span>
                        </button>
                      )}
                    </div>

                    {shellAlertsSummary.items.length === 0 ? (
                      <div
                        className="p-4 text-center space-y-1"
                        style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}
                      >
                        <div>{shellCopy.topBar.noActiveAlerts}</div>
                        {clearedAlertIds.length > 0 && (
                          <div className="text-xs text-[var(--text-muted)]">
                            {clearedAlertIds.length} alert{clearedAlertIds.length === 1 ? '' : 's'} silenced.
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y max-h-72 overflow-y-auto" style={{ borderColor: 'var(--border)' }}>
                        {shellAlertsSummary.items.slice(0, 5).map((item) => (
                          <div
                            key={item.id}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--surface-elevated)] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setAlertsDropdownOpen(false);
                                if (item.machineId) {
                                  openMachineFolder(item.machineId, item.componentId);
                                } else {
                                  setActiveNav('alerts');
                                }
                              }}
                              className="min-w-0 flex-1 text-left cursor-pointer"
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

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearAlert(item.id);
                              }}
                              title="Stop this alert"
                              className="inline-flex items-center justify-center w-7 h-7 rounded-[4px] border cursor-pointer hover:border-[var(--critical)] text-[var(--text-muted)] hover:text-[var(--critical)] shrink-0 transition-colors"
                              style={{
                                backgroundColor: 'var(--surface)',
                                borderColor: 'var(--border)',
                              }}
                            >
                              <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {clearedAlertIds.length > 0 && (
                      <div
                        className="px-3 py-1.5 border-t text-xs flex items-center justify-between text-[var(--text-muted)]"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)' }}
                      >
                        <span>{clearedAlertIds.length} alert{clearedAlertIds.length === 1 ? '' : 's'} silenced</span>
                        <button
                          type="button"
                          onClick={handleRestoreAllAlerts}
                          className="text-[var(--accent-text)] font-semibold hover:underline cursor-pointer"
                        >
                          Restore All
                        </button>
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
                className="mono inline-flex items-center justify-center w-[36px] h-[36px] lg:w-[38px] lg:h-[38px] rounded-[6px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)]"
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

        {/* Unified Slim Context Bar: Breadcrumb + Session Mode + Last Updated & Refresh */}
        <div
          className="no-print border-b"
          style={{
            backgroundColor: 'var(--bg)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-1">
            <BreadcrumbBar
              flat
              companyLabel={`${activeCompanyCode}`}
              segments={shellBreadcrumbSegments}
              onBack={handleGoBack}
              onHome={() => {
                navigateAssetFocus(null);
                setActiveNav('dashboard');
              }}
              rightSlot={
                <div className="flex flex-wrap items-center gap-2.5">
                  {isDemoMode && (
                    <div className="flex items-center gap-2 pr-2.5 border-r border-[var(--border-color)]">
                      <span className="px-1.5 py-0.5 rounded-[4px] font-mono-tech font-semibold text-xs cmms-badge-info">
                        {shellCopy.topBar.demoReadOnlyBadge}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsDemoMode(false);
                          setPlantData(INITIAL_EMPTY_STATE);
                        }}
                        className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer whitespace-nowrap min-h-[32px] px-1"
                      >
                        {shellCopy.topBar.signInToEdit}
                      </button>
                      <button
                        type="button"
                        onClick={handleLogoutCompany}
                        className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap min-h-[32px] px-1"
                      >
                        {shellCopy.topBar.exitDemo}
                      </button>
                    </div>
                  )}

                  {!isDemoMode && !isFirebaseAuthenticated && (
                    <div className="flex items-center gap-2 pr-2.5 border-r border-[var(--border-color)]">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--warning)]">
                        <Lock className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                        <span>Local only</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          signInWithGoogleAccountSelector(user?.email || undefined, workspaceProfile)
                        }
                        className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer whitespace-nowrap min-h-[32px] px-1"
                      >
                        Sign in
                      </button>
                    </div>
                  )}

                  <span
                    className="mono text-[12px] text-[var(--text-muted)] whitespace-nowrap"
                    title={lastRefreshedAt.toLocaleString()}
                  >
                    {shellCopy.topBar.lastUpdatedLabel}:{' '}
                    <span className="text-[var(--text-primary)] font-semibold">
                      {lastRefreshedAt.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleManualRefreshClick}
                    disabled={syncing}
                    title={shellCopy.topBar.refreshLabel}
                    aria-label={shellCopy.topBar.refreshLabel}
                    className="inline-flex items-center gap-1.5 px-2.5 min-h-[32px] rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-surface)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
                      strokeWidth={1.75}
                    />
                    <span className="hidden sm:inline">{shellCopy.topBar.refreshLabel}</span>
                  </button>
                </div>
              }
            />
          </div>
        </div>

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
                      <strong className="font-semibold">{notice.title}:</strong> {notice.message}
                    </span>
                  </div>
                  <span className="mono text-xs font-semibold shrink-0">
                    {notice.targetCompanyCode}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Screen Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 md:pb-8 outline-none"
        >
          {/* Official Print Header (Shown only during actual printing) */}
          <div className="print-only mb-6 pb-4 border-b-2 border-slate-800 text-black">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-lg font-semibold text-black">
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

          {syncing && plantData.machines.length === 0 && !isDemoMode ? (
            <SkeletonDashboard />
          ) : (
            <React.Suspense fallback={<SkeletonDashboard />}>

          {activeNav === 'dashboard' && (
            <DashboardScreen
              data={sectionScopedPlantData}
              language={language}
              companyName={activeCompanyName}
              isSectionScoped={isCurrentUserSectionScoped}
              onNavigate={(sec) => {
                if (sec === 'assets') navigateAssetFocus(null);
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
              initialFocus={pendingAssetFocus}
              onFocusChange={handleAssetFocusChange}
              onClearInitialFocus={handleClearPendingAssetFocus}
              onNavigate={(sec) => setActiveNav(sec)}
              onCreateSection={(p) => mutateAndRefresh('/api/sections', 'POST', p)}
              onUpdateSection={(id, p) => mutateAndRefresh(`/api/sections/${id}`, 'PATCH', p)}
              onDeleteSection={(id) => mutateAndRefresh(`/api/sections/${id}`, 'DELETE', {})}
              onCreateMachine={(p) => mutateAndRefresh('/api/machines', 'POST', p)}
              onUpdateMachine={(id, p) => mutateAndRefresh(`/api/machines/${id}`, 'PATCH', p)}
              onDeleteMachine={(id) => mutateAndRefresh(`/api/machines/${id}`, 'DELETE', {})}
              onDuplicateMachine={(id, p) =>
                mutateAndRefreshWithState(`/api/machines/${id}/duplicate`, 'POST', p)
              }
              onUpdateRunningHours={(id, operatingHours) =>
                mutateAndRefresh(`/api/machines/${id}/running-hours`, 'PATCH', { operatingHours })
              }
              onToggleMachineStatus={(id, status) =>
                mutateAndRefresh(`/api/machines/${id}/status`, 'PATCH', { status })
              }
              onCreateComponent={(p) => mutateAndRefreshWithState('/api/components', 'POST', p)}
              onUpdateComponent={(id, p) => mutateAndRefresh(`/api/components/${id}`, 'PATCH', p)}
              onDeleteComponent={(id) => mutateAndRefresh(`/api/components/${id}`, 'DELETE', {})}
              onResetComponentLifetime={(id, p) =>
                mutateAndRefresh(`/api/components/${id}/reset-lifetime`, 'POST', p)
              }
              onMoveComponent={(id, direction) =>
                mutateAndRefresh(`/api/components/${id}/move`, 'POST', { direction })
              }
              onCreateSparePart={(p) => mutateAndRefreshWithState('/api/spare-parts', 'POST', p)}
              onUpdateSparePart={(id, p) => mutateAndRefresh(`/api/spare-parts/${id}`, 'PATCH', p)}
              onDeleteSparePart={(id) => mutateAndRefresh(`/api/spare-parts/${id}`, 'DELETE', {})}
              onResetSparePartLifetime={(id, p) =>
                mutateAndRefresh(`/api/spare-parts/${id}/reset-lifetime`, 'POST', p)
              }
              onMoveSparePart={(id, direction, opts) =>
                mutateAndRefresh(`/api/spare-parts/${id}/move`, 'POST', {
                  direction,
                  scope: opts?.scope,
                  componentId: opts?.componentId ?? null,
                  machineId: opts?.machineId ?? null,
                })
              }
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
              onCreateHistoryEntry={(p) => mutateAndRefresh('/api/machine-history', 'POST', p)}
              onUpdateHistoryEntry={(id, p) =>
                mutateAndRefresh(`/api/machine-history/${id}`, 'PATCH', p)
              }
              onDeleteHistoryEntry={(id) =>
                mutateAndRefresh(`/api/machine-history/${id}`, 'DELETE', {})
              }
              authedFetch={authedFetch}
              currentUser={plantData.currentUser}
              isCompanyAdmin={isCompanyAdmin}
              isCompanyOwner={isCompanyOwner}
              onCopySectionInviteLink={handleCopySectionInviteLink}
              quickAddRequest={quickAddRequest}
              onConsumeQuickAddRequest={() => setQuickAddRequest(null)}
              onViewOnlyChange={setIsViewingReadOnlySection}
              onRegisterBack={handleRegisterScreenBack}
              isDemoMode={isDemoMode}
              onToast={pushToast}
            />
          )}

          {activeNav === 'energy' && (
            <EnergyReportsScreen
              data={sectionScopedPlantData}
              companyCode={activeCompanyCode}
              isDemoMode={isDemoMode}
              isCompanyAdmin={isCompanyAdmin}
              isSectionScoped={isCurrentUserSectionScoped}
              onOpenAssets={() => setActiveNav('assets')}
              onToast={pushToast}
            />
          )}

          {(activeNav === 'alerts' ||
            activeNav === 'maintenance' ||
            activeNav === 'complaints') && (
            <AlertsScreen
              key={activeNav}
              data={sectionScopedPlantData}
              language={language}
              companyName={activeCompanyName}
              companyCode={activeCompanyCode}
              clearedAlertIds={clearedAlertIds}
              onClearAlert={handleClearAlert}
              onRestoreAlert={handleRestoreAlert}
              onClearAllAlerts={handleClearAllAlerts}
              onRestoreAllAlerts={handleRestoreAllAlerts}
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
            <div className="space-y-6">
              <div
                className="flex items-center gap-6 border-b overflow-x-auto no-scrollbar"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={() => setActiveNav('store')}
                  className="py-2.5 text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors -mb-px min-h-[44px]"
                  style={{
                    color: activeNav === 'store' ? 'var(--text)' : 'var(--text-muted)',
                    borderBottom:
                      activeNav === 'store'
                        ? '2px solid var(--accent)'
                        : '2px solid transparent',
                  }}
                >
                  {shellCopy.subBar.sparePartsInventory}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('procurement')}
                  className="py-2.5 text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors -mb-px min-h-[44px]"
                  style={{
                    color: activeNav === 'procurement' ? 'var(--text)' : 'var(--text-muted)',
                    borderBottom:
                      activeNav === 'procurement'
                        ? '2px solid var(--accent)'
                        : '2px solid transparent',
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
                  onCreateComponent={(p) => mutateAndRefreshWithState('/api/components', 'POST', p)}
                  onCreateSparePart={(p) => mutateAndRefreshWithState('/api/spare-parts', 'POST', p)}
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
            <div className="space-y-6">
              <div
                className="flex items-center gap-6 border-b overflow-x-auto no-scrollbar"
                style={{ borderColor: 'var(--border)' }}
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
                      className="py-2.5 text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors -mb-px min-h-[44px]"
                      style={{
                        color: active ? 'var(--text)' : 'var(--text-muted)',
                        borderBottom: active
                          ? '2px solid var(--accent)'
                          : '2px solid transparent',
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
                    className="font-semibold tracking-tight"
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
                className="flex items-center gap-6 border-b overflow-x-auto no-scrollbar"
                style={{ borderColor: 'var(--border)' }}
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
                      className="py-2.5 text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors -mb-px min-h-[44px]"
                      style={{
                        color: active ? 'var(--text)' : 'var(--text-muted)',
                        borderBottom: active
                          ? '2px solid var(--accent)'
                          : '2px solid transparent',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeNav === 'settings' && (
                <div className="space-y-6">
                  {/* 1. Workspace Identity (Flat hairline-divided definition grid) */}
                  <section
                    className="rounded-[6px] border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div
                      className="px-5 py-4 border-b flex items-center justify-between gap-2"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <h2
                        className="font-semibold"
                        style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}
                      >
                        {shellCopy.settingsScreen.facilityCardTitle}
                      </h2>
                      <span className="mono text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                        {activeCompanyCode}
                      </span>
                    </div>

                    <div
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="p-5">
                        <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          {shellCopy.settingsScreen.companyNameLabel}
                        </div>
                        <div className="font-semibold mt-1.5 truncate" style={{ color: 'var(--text)' }}>
                          {activeCompanyName}
                        </div>
                      </div>
                      <div className="p-5">
                        <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          {shellCopy.settingsScreen.companyCodeLabel}
                        </div>
                        <div
                          className="mono font-semibold mt-1.5 truncate"
                          style={{ color: 'var(--accent)' }}
                        >
                          {activeCompanyCode}
                        </div>
                      </div>
                      <div className="p-5">
                        <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          {shellCopy.settingsScreen.activeRoleLabel}
                        </div>
                        <div className="font-semibold mt-1.5 truncate" style={{ color: 'var(--text)' }}>
                          {currentActiveRole}
                        </div>
                      </div>
                      <div className="p-5">
                        <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          {shellCopy.settingsScreen.activeShiftLabel}
                        </div>
                        <div className="mono font-semibold mt-1.5 truncate" style={{ color: 'var(--text)' }}>
                          {currentActiveShift}
                        </div>
                      </div>
                    </div>

                    <div
                      className="px-5 py-4 border-t flex flex-wrap items-center gap-3"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModalCompanyName(workspaceProfile.companyName);
                          setModalCompanyCode(workspaceProfile.companyCode);
                          initModalRole(currentActiveRole);
                          setModalShift(workspaceProfile.selectedShift);
                          setShowCompanyModal(true);
                        }}
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)]"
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
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)]"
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
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)]"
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
                        className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-[6px] border font-semibold cursor-pointer ml-auto transition-colors hover:opacity-85"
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
                  </section>

                  {/* 2. Display & Language Preferences */}
                  <section
                    className="rounded-[6px] border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div
                      className="px-5 py-4 border-b"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <h2
                        className="font-semibold"
                        style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}
                      >
                        Display &amp; Regional Preferences
                      </h2>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Configure control-room contrast mode and interface language.
                      </p>
                    </div>

                    <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                      <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                            Appearance Theme
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            Night Shift for low-light control rooms; Daylight for high-glare plant floors.
                          </div>
                        </div>
                        <div
                          role="group"
                          aria-label="Theme selection"
                          className="inline-flex items-center p-0.5 rounded-[6px] border shrink-0 self-start sm:self-auto"
                          style={{
                            backgroundColor: 'var(--surface-elevated)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <button
                            type="button"
                            aria-pressed={theme === 'dark'}
                            onClick={() => setTheme('dark')}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[4px] text-xs font-semibold cursor-pointer transition-colors"
                            style={{
                              backgroundColor: theme === 'dark' ? 'var(--surface)' : 'transparent',
                              color: theme === 'dark' ? 'var(--text)' : 'var(--text-muted)',
                              border:
                                theme === 'dark'
                                  ? '1px solid var(--border)'
                                  : '1px solid transparent',
                            }}
                          >
                            <Moon className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Night Shift</span>
                          </button>
                          <button
                            type="button"
                            aria-pressed={theme === 'light'}
                            onClick={() => setTheme('light')}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[4px] text-xs font-semibold cursor-pointer transition-colors"
                            style={{
                              backgroundColor: theme === 'light' ? 'var(--surface)' : 'transparent',
                              color: theme === 'light' ? 'var(--text)' : 'var(--text-muted)',
                              border:
                                theme === 'light'
                                  ? '1px solid var(--border)'
                                  : '1px solid transparent',
                            }}
                          >
                            <Sun className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Daylight</span>
                          </button>
                        </div>
                      </div>

                      <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                            Interface Language
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            Default is clean English across all modules; switch to Bengali if preferred.
                          </div>
                        </div>
                        <div
                          role="group"
                          aria-label={shellCopy.topBar.languageToggleAria}
                          className="inline-flex items-center p-0.5 rounded-[6px] border shrink-0 self-start sm:self-auto"
                          style={{
                            backgroundColor: 'var(--surface-elevated)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <button
                            type="button"
                            aria-pressed={language === 'en'}
                            onClick={() => setLanguage('en')}
                            className="px-3 min-h-[36px] rounded-[4px] text-xs font-semibold cursor-pointer transition-colors"
                            style={{
                              backgroundColor: language === 'en' ? 'var(--surface)' : 'transparent',
                              color: language === 'en' ? 'var(--text)' : 'var(--text-muted)',
                              border:
                                language === 'en'
                                  ? '1px solid var(--border)'
                                  : '1px solid transparent',
                            }}
                          >
                            English
                          </button>
                          <button
                            type="button"
                            aria-pressed={language === 'bn'}
                            onClick={() => setLanguage('bn')}
                            className="px-3 min-h-[36px] rounded-[4px] text-xs font-semibold cursor-pointer transition-colors"
                            style={{
                              backgroundColor: language === 'bn' ? 'var(--surface)' : 'transparent',
                              color: language === 'bn' ? 'var(--text)' : 'var(--text-muted)',
                              border:
                                language === 'bn'
                                  ? '1px solid var(--border)'
                                  : '1px solid transparent',
                            }}
                          >
                            Bengali
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {activeNav === 'users' && (
                <UsersScreen
                  data={plantData}
                  currentCompanyName={activeCompanyName}
                  currentCompanyCode={activeCompanyCode}
                  currentRole={currentActiveRole}
                  isCompanyAdmin={isCompanyAdmin}
                  sectionInvites={sectionInvites}
                  onCreateSectionInvite={handleCreateSectionInvite}
                  onRevokeSectionInvite={handleRevokeSectionInvite}
                  companyInvites={companyInvites}
                  onCreateCompanyInvite={handleCreateCompanyInvite}
                  onRevokeCompanyInvite={handleRevokeCompanyInvite}
                  onAddCustomRole={handleAddCustomRole}
                  onNavigate={(sec) => setActiveNav(sec)}
                  onOpenSectionFolder={openSectionFolder}
                  onUpdateUserRole={(
                    userId,
                    role,
                    departmentId,
                    shift,
                    rlsPolicyLevel,
                    assignedSectionIds
                  ) =>
                    mutateAndRefresh(`/api/users/${userId}/role`, 'PATCH', {
                      role,
                      departmentId,
                      shift,
                      rlsPolicyLevel,
                      ...(assignedSectionIds !== undefined ? { assignedSectionIds } : {}),
                    })
                  }
                  onSwitchOwnRole={(role, shift) =>
                    handleSwitchProfileAndRole({ role, shift, explicitRoleChange: true })
                  }
                  onCreateDepartment={(p) => mutateAndRefresh('/api/departments', 'POST', p)}
                  onUpdateDepartmentSections={(departmentId, p) =>
                    mutateAndRefresh(`/api/departments/${departmentId}/sections`, 'POST', p)
                  }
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
                  onNotify={pushToast}
                />
              )}
            </div>
          )}
            </React.Suspense>
          )}
        </main>
      </div>

      {/* Mobile Sticky Bottom-Right FAB (56x56px asset hierarchy quick-add) */}
      {!(activeSidebarKey === 'assets' && isViewingReadOnlySection) && (
        <button
          type="button"
          onClick={() => {
            if (activeSidebarKey === 'assets') {
              setQuickAddRequest({ seq: Date.now() });
            } else {
              setShowMobileQuickAddModal(true);
            }
          }}
          aria-label="Quick create in asset hierarchy"
          title="Add Section, Machine, Component or Spare Part"
          className="md:hidden no-print fixed bottom-[60px] right-4 z-40 w-[56px] h-[56px] rounded-[6px] flex items-center justify-center border border-[var(--border-color)] cursor-pointer"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--on-accent)',
          }}
        >
          <Plus className="w-6 h-6" strokeWidth={2.25} />
        </button>
      )}

      {/* Mobile Quick Create Hierarchy Picker */}
      <ModalShell
        isOpen={showMobileQuickAddModal}
        onClose={() => setShowMobileQuickAddModal(false)}
        title="Quick Create in Hierarchy"
        subtitle="Choose what to add under your plant structure"
        maxWidthClass="max-w-sm"
      >
        <div className="grid grid-cols-1 gap-2.5">
          {(
            [
              {
                type: 'section' as AssetQuickAddType,
                label: 'New Section',
                desc: 'Add a top-level plant floor or bay section',
                icon: Layers,
                hidden: Boolean(
                  !isCompanyAdmin &&
                    plantData.currentUser?.assignedSectionIds &&
                    plantData.currentUser.assignedSectionIds.length > 0
                ),
              },
              {
                type: 'machine' as AssetQuickAddType,
                label: 'New Machine / Engine',
                desc: 'Register a machine or engine under a section',
                icon: Cpu,
                hidden: false,
              },
              {
                type: 'component' as AssetQuickAddType,
                label: 'New Component',
                desc: 'Add a sub-assembly under a machine or engine',
                icon: Settings2,
                hidden: false,
              },
              {
                type: 'spare_part' as AssetQuickAddType,
                label: 'New Spare Part',
                desc: 'Add a spare part under a machine or component',
                icon: Wrench,
                hidden: false,
              },
            ] as const
          )
            .filter((item) => !item.hidden)
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => {
                    setShowMobileQuickAddModal(false);
                    setActiveNav('assets');
                    setQuickAddRequest({ seq: Date.now(), type: item.type });
                  }}
                  className="w-full p-3.5 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-primary)] hover:border-[var(--accent-color)] hover:bg-[var(--bg-secondary)] flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-text)] inline-flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[var(--text-heading)]">
                      {item.label}
                    </span>
                    <span className="block text-xs text-[var(--text-secondary)]">
                      {item.desc}
                    </span>
                  </span>
                </button>
              );
            })}
        </div>
      </ModalShell>

      {/* Mobile Bottom Tab Bar (6 items, 48px tall) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden no-print fixed bottom-0 inset-x-0 z-40 h-[48px] border-t grid grid-cols-6"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        {(
          [
            { id: 'dashboard', icon: LayoutDashboard, label: 'Home' },
            { id: 'assets', icon: Cpu, label: shellCopy.sidebar.items.assets },
            { id: 'energy', icon: Zap, label: 'Energy' },
            { id: 'store', icon: Package, label: 'Parts' },
            { id: 'alerts', icon: Bell, label: shellCopy.sidebar.items.alerts },
            { id: 'settings', icon: Settings, label: 'More' },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSidebarKey === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'assets') navigateAssetFocus(null);
                setActiveNav(tab.id);
              }}
              aria-current={isActive ? 'page' : undefined}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-0.5 cursor-pointer transition-colors"
              style={{
                borderTop: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                backgroundColor: isActive ? 'var(--surface-elevated)' : 'transparent',
                color: isActive ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span className="text-[10.5px] font-semibold truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />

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
                className="px-4 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 min-h-[40px] cursor-pointer"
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
                      'Please enter your factory name and a valid alphanumeric Company Access Code (e.g. AKIJ-PLASTICS).'
                    );
                    return;
                  }
                  try {
                    await handleSwitchProfileAndRole({
                      companyName: finalName,
                      companyCode: finalCode,
                      role: cleanRole,
                      shift: modalShift,
                      explicitRoleChange: true,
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
          Each company workspace is strictly isolated. Enter a company name and access code below to switch or create a new plant profile:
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
                    className={`p-3 rounded-[6px] border text-left flex items-center justify-between transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-color)]'
                        : 'bg-[var(--bg-primary)] border-[var(--border-color)] hover:border-[var(--accent-color)]'
                    }`}
                  >
                    <div className="truncate pr-2">
                      <div className="text-xs font-semibold text-[var(--text-heading)] truncate">
                        {sc.companyName}
                      </div>
                      <div className="text-xs font-mono-tech text-[var(--accent-text)] font-semibold mt-0.5">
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
                className="w-full cmms-input px-3.5 py-2 text-xs text-[var(--accent-text)] font-mono-tech font-semibold min-h-[40px]"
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
              <div className="p-3 rounded-[6px] cmms-badge-warning text-xs space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Spelling Alert: A similarly named company is already registered!</span>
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
                  modalCustomRoleMode || !availableCompanyRoles.includes(modalRole)
                    ? CUSTOM_ROLE_SENTINEL
                    : modalRole
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === CUSTOM_ROLE_SENTINEL) {
                    setModalCustomRoleMode(true);
                    if (availableCompanyRoles.includes(modalRole)) {
                      setModalRole('');
                    }
                  } else {
                    setModalCustomRoleMode(false);
                    setModalRole(val);
                  }
                }}
                className="w-full cmms-input px-3.5 py-2 text-xs min-h-[40px]"
              >
                {availableCompanyRoles.map((r) => (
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
          {(modalCustomRoleMode || !availableCompanyRoles.includes(modalRole)) && (
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Custom Industry Role
              </label>
              <input
                type="text"
                maxLength={80}
                value={availableCompanyRoles.includes(modalRole) ? '' : modalRole}
                onChange={(e) => setModalRole(e.target.value)}
                placeholder="Type your role (e.g. Chief Boiler Engineer)"
                className="w-full cmms-input px-3.5 py-2 text-xs min-h-[40px]"
              />
            </div>
          )}

          {(apiError || authError) && (
            <div className="p-3 rounded-[6px] cmms-badge-critical text-xs break-words">
              {apiError || authError}
            </div>
          )}
        </div>
      </ModalShell>

      {/* Official Company Profile Screenshot Modal (lazy-loaded) */}
      {showScreenshotModal && (
        <React.Suspense fallback={null}>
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
        </React.Suspense>
      )}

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
            <span className="text-xs font-semibold text-[var(--text-heading)] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[var(--accent-color)]" />
              <span>1. Active Company Profile</span>
            </span>
            <StatusBadge tone={workspaceProfile.companyCode ? 'success' : 'warning'}>
              {workspaceProfile.companyCode ? 'SELECTED' : 'REQUIRED'}
            </StatusBadge>
          </div>

          {workspaceProfile.companyCode && (
            <div className="p-3.5 rounded-[6px] bg-[var(--bg-primary)] border border-[var(--border-color)] space-y-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-heading)] truncate">
                  {workspaceProfile.companyName || workspaceProfile.companyCode}
                </div>
                <div className="text-xs font-mono-tech text-[var(--accent-text)] truncate">
                  {workspaceProfile.companyCode}
                </div>
                <div className="text-xs text-[var(--text-secondary)] mt-1">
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
                      className="p-2.5 rounded-[6px] bg-[var(--bg-primary)] border border-[var(--border-color)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text-heading)] truncate">
                          {sc.companyName}
                        </div>
                        <div className="text-xs font-mono-tech text-[var(--text-secondary)] truncate">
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
            <div className="p-3.5 rounded-[6px] bg-[var(--bg-primary)] border border-[var(--border-color)] space-y-2.5 text-xs">
              <div className="text-xs font-semibold text-[var(--accent-text)]">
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
                  className="w-full cmms-input px-3 py-2 text-xs text-[var(--accent-text)] font-mono-tech font-semibold"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={
                    modalCustomRoleMode || !availableCompanyRoles.includes(modalRole)
                      ? CUSTOM_ROLE_SENTINEL
                      : modalRole
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === CUSTOM_ROLE_SENTINEL) {
                      setModalCustomRoleMode(true);
                      if (availableCompanyRoles.includes(modalRole)) {
                        setModalRole('');
                      }
                    } else {
                      setModalCustomRoleMode(false);
                      setModalRole(val);
                    }
                  }}
                  className="w-full cmms-input px-3 py-2 text-xs"
                >
                  {availableCompanyRoles.map((r) => (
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
              {(modalCustomRoleMode || !availableCompanyRoles.includes(modalRole)) && (
                <input
                  type="text"
                  maxLength={80}
                  value={availableCompanyRoles.includes(modalRole) ? '' : modalRole}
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
                  className="py-2 px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-pointer"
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
                        explicitRoleChange: true,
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
            <span className="text-xs font-semibold text-[var(--text-heading)] flex items-center gap-1.5">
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
                    className={`p-3 rounded-[6px] border flex items-center justify-between gap-2 ${
                      isCurrent
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-color)]'
                        : 'bg-[var(--bg-primary)] border-[var(--border-color)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold text-xs flex items-center justify-center shrink-0">
                        {acc.email.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-mono-tech font-semibold text-[var(--text-heading)] truncate">
                          {acc.email}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] truncate">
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

      <ModalShell
        isOpen={Boolean(inAppInviteDialog)}
        onClose={clearInviteFromUrl}
        title={inAppInviteDialog?.title || 'Section Invite Notice'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={clearInviteFromUrl}
              className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] text-xs font-semibold min-h-[42px] cursor-pointer"
            >
              Exit Invite Link
            </button>
            {inAppInviteDialog?.canSwitchAccount && (
              <button
                type="button"
                onClick={async () => {
                  await logout();
                }}
                className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out &amp; Switch Account</span>
              </button>
            )}
          </>
        }
      >
        <div className="flex items-start gap-3 text-xs">
          <div className="w-10 h-10 rounded-[6px] cmms-badge-critical flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <p className="text-[var(--text-primary)] leading-relaxed">
            {inAppInviteDialog?.message}
          </p>
        </div>
      </ModalShell>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <LocalFirstSyncProvider>
        <FactoryMaintenanceShell />
      </LocalFirstSyncProvider>
    </AuthProvider>
  );
}
