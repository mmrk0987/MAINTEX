import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Boxes,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  Cpu,
  Eye,
  FileText,
  Flag,
  Flame,
  FolderOpen,
  Gauge,
  History,
  Layers,
  Link2,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  ASSET_TYPES,
  AssetQuickAddType,
  AssetType,
  ComponentItem,
  Machine,
  NavSectionId,
  PlantStateData,
  PlantUser,
  PreventiveSchedule,
  Section,
  SparePart,
  canEditSectionForUser,
  computeComponentLifetimeStatus,
  computeRunningHourPmStatus,
  computeSparePartLifetimeStatus,
  formatElapsedSession,
  formatRunningHours,
  generateDuplicateAssetEntries,
  getEffectiveComponentRunningHours,
  getEffectiveMachineRunningHours,
  getEffectiveSparePartRunningHours,
  getSparePartParentMachineId,
  isMemberSectionScoped,
  sanitizeAssetType,
  sortByDisplayOrder,
} from '../types.ts';
import {
  ConfirmDeleteDialog,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';
import {
  AssetCategorySymbol,
  type AssetSymbolCategory,
  getAssetCategoryLabel,
  getCategoryFromAssetType,
  getCategoryVisualSpec,
} from './ui/AssetCategorySymbol.tsx';
import { OcrScannerModal } from './ui/OcrScannerModal.tsx';
import { MaintenanceLogBook } from './MaintenanceLogBook.tsx';

export interface AssetFolderSelection {
  sectionId?: number | null;
  machineId?: number | null;
  componentId?: number | null;
  sparePartId?: number | null;
  machineSubTab?: 'components' | 'spares' | 'breakdowns' | 'daily' | 'pm' | 'history' | 'docs';
  viewMode?: 'folders' | 'catalog';
}

interface AssetsScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  initialFocus?: AssetFolderSelection | null;
  onClearInitialFocus?: () => void;
  onFocusChange?: (focus: AssetFolderSelection) => void;
  onNavigate?: (section: NavSectionId) => void;
  onCreateSection: (payload: any) => Promise<void>;
  onUpdateSection: (id: number, payload: any) => Promise<void>;
  onDeleteSection: (id: number) => Promise<void>;
  onCreateMachine: (payload: any) => Promise<void>;
  onUpdateMachine: (id: number, payload: any) => Promise<void>;
  onDeleteMachine: (id: number) => Promise<void>;
  onDuplicateMachine?: (
    id: number,
    payload: { targetSectionId: number; copyCount: number; baseCode: string; baseName: string }
  ) => Promise<PlantStateData | void>;
  onUpdateRunningHours: (id: number, operatingHours: number) => Promise<void>;
  onToggleMachineStatus?: (id: number, status: string) => Promise<void>;
  onCreateComponent: (payload: any) => Promise<PlantStateData | void>;
  onUpdateComponent: (id: number, payload: any) => Promise<void>;
  onDeleteComponent: (id: number) => Promise<void>;
  onResetComponentLifetime?: (
    id: number,
    payload: { installedDate: string; lifetimeHours?: number; partReference?: string; notes?: string }
  ) => Promise<void>;
  onMoveComponent?: (id: number, direction: 'up' | 'down') => Promise<void>;
  onCreateSparePart: (payload: any) => Promise<PlantStateData | void>;
  onUpdateSparePart: (id: number, payload: any) => Promise<void>;
  onDeleteSparePart: (id: number) => Promise<void>;
  onResetSparePartLifetime?: (
    id: number,
    payload: { installedDate: string; lifetimeHours?: number; partReference?: string; notes?: string }
  ) => Promise<void>;
  onMoveSparePart?: (
    id: number,
    direction: 'up' | 'down',
    opts?: { scope?: 'component' | 'machine' | 'unassigned'; componentId?: number | null; machineId?: number | null }
  ) => Promise<void>;
  onCreatePreventiveSchedule: (payload: any) => Promise<void>;
  onUpdatePreventiveSchedule: (id: number, payload: any) => Promise<void>;
  onDeletePreventiveSchedule: (id: number) => Promise<void>;
  onCompletePreventiveSchedule: (id: number, payload: any) => Promise<void>;
  authedFetch?: (url: string, options?: RequestInit) => Promise<Response>;
  currentUser?: PlantUser | null;
  isCompanyAdmin?: boolean;
  isCompanyOwner?: boolean;
  onCopySectionInviteLink?: (section: Section) => Promise<void>;
  quickAddRequest?: { seq: number; type?: AssetQuickAddType } | null;
  onConsumeQuickAddRequest?: () => void;
  onViewOnlyChange?: (isReadOnly: boolean) => void;
  onRegisterBack?: (handler: (() => boolean) | null) => void;
  onCreateHistoryEntry?: (payload: any) => Promise<void>;
  onUpdateHistoryEntry?: (id: number, payload: any) => Promise<void>;
  onDeleteHistoryEntry?: (id: number) => Promise<void>;
  isDemoMode?: boolean;
  onToast?: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const LiveElapsedTimer: React.FC<{ lastStartedAt?: string | null }> = React.memo(
  ({ lastStartedAt }) => {
    const [tick, setTick] = useState(() => Date.now());
    useEffect(() => {
      if (!lastStartedAt) return;
      setTick(Date.now());
      const id = setInterval(() => setTick(Date.now()), 1000);
      return () => clearInterval(id);
    }, [lastStartedAt]);
    const text = formatElapsedSession(lastStartedAt, tick) || '00:00:00';
    return <span className="font-medium text-[var(--text-heading)]">{text}</span>;
  }
);
LiveElapsedTimer.displayName = 'LiveElapsedTimer';

type ModalEntityType = 'section' | 'machine' | 'component' | 'spare_part' | null;

type DeleteTarget =
  | { type: 'section'; id: number; name: string; code: string }
  | { type: 'machine'; id: number; name: string; code: string }
  | { type: 'component'; id: number; name: string; code: string }
  | { type: 'spare_part'; id: number; name: string; code: string }
  | { type: 'schedule'; id: number; name: string; code: string }
  | null;



export const AssetsScreen: React.FC<AssetsScreenProps> = ({
  data,
  companyName,
  companyCode,
  initialFocus,
  onClearInitialFocus,
  onFocusChange,
  onNavigate,
  onCreateSection,
  onUpdateSection,
  onDeleteSection,
  onCreateMachine,
  onUpdateMachine,
  onDeleteMachine,
  onDuplicateMachine,
  onUpdateRunningHours,
  onToggleMachineStatus,
  onCreateComponent,
  onUpdateComponent,
  onDeleteComponent,
  onResetComponentLifetime,
  onMoveComponent,
  onCreateSparePart,
  onUpdateSparePart,
  onDeleteSparePart,
  onResetSparePartLifetime,
  onMoveSparePart,
  onCreatePreventiveSchedule,
  onUpdatePreventiveSchedule,
  onDeletePreventiveSchedule,
  onCompletePreventiveSchedule,
  authedFetch,
  currentUser,
  isCompanyAdmin = false,
  isCompanyOwner = false,
  onCopySectionInviteLink,
  quickAddRequest,
  onConsumeQuickAddRequest,
  onViewOnlyChange,
  onRegisterBack,
  onCreateHistoryEntry,
  onUpdateHistoryEntry,
  onDeleteHistoryEntry,
  isDemoMode = false,
  onToast,
}) => {
  const [showOtherSections, setShowOtherSections] = useState(false);
  const [copyingInviteSectionId, setCopyingInviteSectionId] = useState<number | null>(null);
  const hasAdminPrivilege = Boolean(isCompanyOwner || isCompanyAdmin);
  const userRole = currentUser?.role || '';
  const isPlantAdminOrDeptHead = hasAdminPrivilege || userRole === 'Plant Admin' || userRole === 'Department Head';
  const isSectionScoped = isMemberSectionScoped(currentUser, hasAdminPrivilege);
  const assignedSectionIdSet = useMemo(
    () => new Set(currentUser?.assignedSectionIds || []),
    [currentUser?.assignedSectionIds]
  );
  const otherSectionsCount = useMemo(
    () =>
      isSectionScoped
        ? data.sections.filter((s) => !assignedSectionIdSet.has(s.id)).length
        : 0,
    [isSectionScoped, data.sections, assignedSectionIdSet]
  );
  const canEditSection = (sectionId?: number | null): boolean => {
    if (!sectionId) return !isSectionScoped;
    return canEditSectionForUser(sectionId, currentUser, hasAdminPrivilege);
  };
  const [viewMode, setViewMode] = useState<'folders' | 'catalog'>('folders');
  const [catalogTab, setCatalogTab] = useState<
    'sections' | 'machines' | 'components' | 'spare_parts'
  >('machines');

  // Strict progressive hierarchy state: Sections -> Section -> Machine -> Component -> Spare Part
  const [selectedSectionId, setSelectedSectionId] = useState<number | null>(null);
  const [selectedMachineId, setSelectedMachineId] = useState<number | null>(null);
  const [selectedComponentId, setSelectedComponentId] = useState<number | null>(null);
  const [selectedSparePartId, setSelectedSparePartId] = useState<number | null>(null);
  const [machineFolderTab, setMachineFolderTab] = useState<
    'components' | 'spares' | 'breakdowns' | 'daily' | 'pm' | 'history' | 'docs'
  >('components');

  // Collapsible hierarchy tree expansion state
  const [expandedSections, setExpandedSections] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    if (data.sections[0]) initial[data.sections[0].id] = true;
    return initial;
  });
  const [expandedMachines, setExpandedMachines] = useState<Record<number, boolean>>({});
  const [expandedComponents, setExpandedComponents] = useState<Record<number, boolean>>({});
  const [treeFilter, setTreeFilter] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [assetTypeFilter, setAssetTypeFilter] = useState<'all' | AssetType>('all');
  const [modalType, setModalType] = useState<ModalEntityType>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingInitialHours, setEditingInitialHours] = useState<number | null>(null);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Refresh running-hour snapshot every 1s while any Engine/Machine is Running so
  // Maintenance Counters, Components, and linked Spare Parts tick live and freeze when Stopped.
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hasRunningMachine = useMemo(
    () => data.machines.some((m) => m.status === 'Running'),
    [data.machines]
  );
  useEffect(() => {
    setNowMs(Date.now());
    if (!hasRunningMachine) return;
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        setNowMs(Date.now());
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [hasRunningMachine]);

  // Inline Running Hour meter & status toggle state
  const [runningHrInput, setRunningHrInput] = useState<string>('');
  const [savingRunningHr, setSavingRunningHr] = useState(false);
  const [togglingStatusId, setTogglingStatusId] = useState<number | null>(null);
  const [movingItemKey, setMovingItemKey] = useState<string | null>(null);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [deleting, setDeleting] = useState(false);

  // Machine / Engine OCR Scan modal state
  const [ocrTargetMachineId, setOcrTargetMachineId] = useState<number | null>(null);

  // Quick-link state for unassigned Engine-linked parts in Components view
  const [quickLinkDrafts, setQuickLinkDrafts] = useState<
    Record<number, { target: string; newName: string; newQty: number }>
  >({});
  const [quickLinkingPartId, setQuickLinkingPartId] = useState<number | null>(null);
  const [quickLinkError, setQuickLinkError] = useState<string | null>(null);

  // Scheduled Maintenance Counter modal (Create/Edit inside Machine Hub)
  const [pmModalOpen, setPmModalOpen] = useState(false);
  const [editingPmId, setEditingPmId] = useState<number | null>(null);
  const [pmError, setPmError] = useState<string | null>(null);
  const [pmRemainingManuallyEdited, setPmRemainingManuallyEdited] = useState(false);
  const [pmForm, setPmForm] = useState({
    counterNumber: 1,
    scheduleCode: 'Counter 1',
    machineId: 0,
    title: '',
    intervalHours: 2000,
    remainingHours: '2000',
    assignedEngineer: '',
    nextDueDate: new Date().toISOString().slice(0, 10),
    estimatedHours: 4,
    workDescription: '',
    notes: '',
  });

  // Complete Maintenance modal
  const [completingPm, setCompletingPm] = useState<PreventiveSchedule | null>(null);
  const [completeForm, setCompleteForm] = useState({
    runningHrAtCompletion: 0,
    eventDate: new Date().toISOString().slice(0, 10),
    technician: '',
    workDescription: '',
    notes: '',
    partsUsedText: '',
    selectedPartId: 0,
    selectedPartQty: 1,
  });
  const [usedPartsList, setUsedPartsList] = useState<{ sparePartId: number; qty: number }[]>([]);

  const onClearInitialFocusRef = useRef(onClearInitialFocus);
  onClearInitialFocusRef.current = onClearInitialFocus;

  // Sync external folder drill-down requests (one-shot, never looped back from onFocusChange)
  useEffect(() => {
    if (!initialFocus) return;
    if (initialFocus.sparePartId) {
      const sp = data.spareParts.find((x) => x.id === initialFocus.sparePartId);
      const comp = sp?.componentId
        ? data.components.find((c) => c.id === sp.componentId)
        : initialFocus.componentId
        ? data.components.find((c) => c.id === initialFocus.componentId)
        : null;
      const mId = comp?.machineId || sp?.machineId || initialFocus.machineId || null;
      const m = mId ? data.machines.find((x) => x.id === mId) : null;
      const sId = m?.sectionId || initialFocus.sectionId || null;
      setSelectedSectionId(sId);
      setSelectedMachineId(mId);
      setSelectedComponentId(comp?.id || null);
      setSelectedSparePartId(initialFocus.sparePartId);
      if (sId) setExpandedSections((p) => (p[sId] ? p : { ...p, [sId]: true }));
      if (mId) setExpandedMachines((p) => (p[mId] ? p : { ...p, [mId]: true }));
      if (comp?.id) setExpandedComponents((p) => (p[comp.id] ? p : { ...p, [comp.id]: true }));
      setViewMode(initialFocus.viewMode || 'folders');
    } else if (initialFocus.machineId) {
      const m = data.machines.find((x) => x.id === initialFocus.machineId);
      const sId = m?.sectionId || initialFocus.sectionId || null;
      setSelectedSectionId(sId);
      setSelectedMachineId(initialFocus.machineId);
      setSelectedComponentId(initialFocus.componentId || null);
      setSelectedSparePartId(null);
      if (sId) setExpandedSections((p) => (p[sId] ? p : { ...p, [sId]: true }));
      setExpandedMachines((p) => (p[initialFocus.machineId!] ? p : { ...p, [initialFocus.machineId!]: true }));
      if (initialFocus.componentId) {
        setExpandedComponents((p) => (p[initialFocus.componentId!] ? p : { ...p, [initialFocus.componentId!]: true }));
      }
      if (initialFocus.machineSubTab) setMachineFolderTab(initialFocus.machineSubTab);
      setViewMode(initialFocus.viewMode || 'folders');
    } else if (initialFocus.sectionId !== undefined) {
      setSelectedSectionId(initialFocus.sectionId || null);
      setSelectedMachineId(null);
      setSelectedComponentId(null);
      setSelectedSparePartId(null);
      if (initialFocus.sectionId) {
        setExpandedSections((p) => (p[initialFocus.sectionId!] ? p : { ...p, [initialFocus.sectionId!]: true }));
      }
      setViewMode(initialFocus.viewMode || 'folders');
    } else if (initialFocus.viewMode) {
      setViewMode(initialFocus.viewMode);
    }
    onClearInitialFocusRef.current?.();
  }, [initialFocus, data.machines, data.components, data.spareParts]);

  // Report current focus upward so top shell breadcrumb and URL remain synced
  useEffect(() => {
    onFocusChange?.({
      sectionId: selectedSectionId,
      machineId: selectedMachineId,
      componentId: selectedComponentId,
      sparePartId: selectedSparePartId,
      machineSubTab: machineFolderTab,
      viewMode,
    });
  }, [
    selectedSectionId,
    selectedMachineId,
    selectedComponentId,
    selectedSparePartId,
    machineFolderTab,
    viewMode,
    onFocusChange,
  ]);
  useEffect(() => {
    if (!onRegisterBack) return;
    const stepUp = (): boolean => {
      if (selectedSparePartId) {
        setSelectedSparePartId(null);
        return true;
      }
      if (selectedComponentId) {
        setSelectedComponentId(null);
        return true;
      }
      if (selectedMachineId) {
        setSelectedMachineId(null);
        return true;
      }
      if (selectedSectionId) {
        setSelectedSectionId(null);
        return true;
      }
      if (viewMode === 'catalog') {
        setViewMode('folders');
        return true;
      }
      return false;
    };
    onRegisterBack(stepUp);
    return () => onRegisterBack(null);
  }, [
    onRegisterBack,
    selectedSparePartId,
    selectedComponentId,
    selectedMachineId,
    selectedSectionId,
    viewMode,
  ]);
  const activeSection = useMemo(
    () => data.sections.find((s) => s.id === selectedSectionId) || null,
    [data.sections, selectedSectionId]
  );

  const activeMachine = useMemo(
    () => data.machines.find((m) => m.id === selectedMachineId) || null,
    [data.machines, selectedMachineId]
  );

  const activeComponent = useMemo(
    () => data.components.find((c) => c.id === selectedComponentId) || null,
    [data.components, selectedComponentId]
  );

  const activeSparePart = useMemo(
    () => data.spareParts.find((sp) => sp.id === selectedSparePartId) || null,
    [data.spareParts, selectedSparePartId]
  );

  useEffect(() => {
    if (activeMachine) {
      const effectiveHr = getEffectiveMachineRunningHours(activeMachine, Date.now());
      setRunningHrInput(String(Math.round(effectiveHr * 10) / 10));
    }
  }, [activeMachine]);

  // Entity Form states
  const [secForm, setSecForm] = useState({
    code: '',
    name: '',
    departmentId: data.departments[0]?.id || 0,
    supervisor: '',
    floorZone: '',
    status: 'Operational',
  });

  const [mchForm, setMchForm] = useState({
    code: '',
    name: '',
    assetType: 'Machine' as AssetType,
    sectionId: 0,
    manufacturer: '',
    modelNumber: '',
    serialNumber: '',
    criticality: 'Critical',
    status: 'Running',
    operatingHours: 0,
    installedDate: new Date().toISOString().slice(0, 10),
  });

  const [cmpForm, setCmpForm] = useState({
    code: '',
    name: '',
    machineId: 0,
    category: 'Mechanical',
    specification: '',
    quantity: '0',
    condition: 'Optimal',
    installedDate: new Date().toISOString().slice(0, 10),
    nameplatePartNumber: '',
    lifetimeHours: '',
    runningHours: '0',
  });

  // Quick update running hours modal state
  const [hoursEditTarget, setHoursEditTarget] = useState<ComponentItem | null>(null);
  const [hoursEditValue, setHoursEditValue] = useState('');
  const [savingHours, setSavingHours] = useState(false);
  const [hoursEditError, setHoursEditError] = useState<string | null>(null);

  // Reset / Replaced component lifetime modal state
  const [resetTarget, setResetTarget] = useState<ComponentItem | null>(null);
  const [resetForm, setResetForm] = useState({
    installedDate: new Date().toISOString().slice(0, 10),
    lifetimeHours: '',
    partReference: '',
    notes: '',
  });
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Quick update spare part running hours modal state
  const [spHoursEditTarget, setSpHoursEditTarget] = useState<SparePart | null>(null);
  const [spHoursEditValue, setSpHoursEditValue] = useState('');
  const [savingSpHours, setSavingSpHours] = useState(false);
  const [spHoursEditError, setSpHoursEditError] = useState<string | null>(null);

  // Reset / Replaced spare part lifetime modal state
  const [spResetTarget, setSpResetTarget] = useState<SparePart | null>(null);
  const [spResetForm, setSpResetForm] = useState({
    installedDate: new Date().toISOString().slice(0, 10),
    lifetimeHours: '',
    partReference: '',
    notes: '',
  });
  const [resettingSp, setResettingSp] = useState(false);
  const [spResetError, setSpResetError] = useState<string | null>(null);

  // Duplicate Machine / Engine modal state
  const [duplicateTarget, setDuplicateTarget] = useState<Machine | null>(null);
  const [dupForm, setDupForm] = useState({
    targetSectionId: 0,
    copyCount: '1',
    baseCode: '',
    baseName: '',
  });
  const [duplicating, setDuplicating] = useState(false);
  const [dupError, setDupError] = useState<string | null>(null);

  const editableSections = useMemo(
    () =>
      data.sections.filter((s) =>
        canEditSectionForUser(s.id, currentUser, hasAdminPrivilege)
      ),
    [data.sections, currentUser, hasAdminPrivilege]
  );

  const duplicatePreviewEntries = useMemo(() => {
    if (!duplicateTarget) return [];
    const parsedCount = Math.max(1, Math.min(20, Math.floor(Number(dupForm.copyCount) || 1)));
    return generateDuplicateAssetEntries(
      dupForm.baseCode || duplicateTarget.code,
      dupForm.baseName || `${duplicateTarget.name} (Copy)`,
      parsedCount,
      data.machines.map((m) => m.code)
    );
  }, [duplicateTarget, dupForm.baseCode, dupForm.baseName, dupForm.copyCount, data.machines]);

  const duplicateSourceCounts = useMemo(() => {
    if (!duplicateTarget) return { components: 0, spareParts: 0 };
    const comps = data.components.filter((c) => c.machineId === duplicateTarget.id);
    const compIds = new Set(comps.map((c) => c.id));
    const spares = data.spareParts.filter(
      (sp) =>
        sp.machineId === duplicateTarget.id ||
        (sp.componentId !== null && compIds.has(sp.componentId))
    );
    return { components: comps.length, spareParts: spares.length };
  }, [duplicateTarget, data.components, data.spareParts]);

  const openDuplicateMachine = (m: Machine) => {
    const canEditSource = editableSections.some((s) => s.id === m.sectionId);
    const defaultSectionId = canEditSource
      ? m.sectionId
      : editableSections[0]?.id || m.sectionId;
    setDuplicateTarget(m);
    setDupForm({
      targetSectionId: defaultSectionId,
      copyCount: '1',
      baseCode: m.code,
      baseName: `${m.name} (Copy)`,
    });
    setDupError(null);
  };

  const handleConfirmDuplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicateTarget || !onDuplicateMachine) return;
    const rawCount = dupForm.copyCount.trim();
    const copyCount = rawCount === '' ? NaN : Math.floor(Number(rawCount));
    if (!Number.isFinite(copyCount) || copyCount < 1 || copyCount > 20) {
      setDupError('Enter a valid copy count between 1 and 20.');
      return;
    }
    if (!dupForm.baseCode.trim() || !dupForm.baseName.trim()) {
      setDupError('Base Code and Base Name are required.');
      return;
    }
    if (!dupForm.targetSectionId) {
      setDupError('Please select a target section.');
      return;
    }
    if (data.machines.length + copyCount > 500) {
      setDupError(`Limit exceeded: workspace allows up to 500 machines/engines.`);
      return;
    }
    if (data.components.length + duplicateSourceCounts.components * copyCount > 800) {
      setDupError(
        `Limit exceeded: cloning ${duplicateSourceCounts.components * copyCount} components exceeds the 800 component limit.`
      );
      return;
    }
    if (data.spareParts.length + duplicateSourceCounts.spareParts * copyCount > 800) {
      setDupError(
        `Limit exceeded: cloning ${duplicateSourceCounts.spareParts * copyCount} spare parts exceeds the 800 spare part limit.`
      );
      return;
    }

    setDuplicating(true);
    setDupError(null);
    try {
      const prevIds = new Set(data.machines.map((m) => m.id));
      const freshState = await onDuplicateMachine(duplicateTarget.id, {
        targetSectionId: Number(dupForm.targetSectionId),
        copyCount,
        baseCode: dupForm.baseCode.trim(),
        baseName: dupForm.baseName.trim(),
      });
      const targetSecId = Number(dupForm.targetSectionId);
      setDuplicateTarget(null);
      setSearchQuery('');
      setSelectedSectionId(targetSecId);
      setViewMode('folders');
      if (copyCount === 1 && freshState?.machines) {
        const created = freshState.machines.find((m) => !prevIds.has(m.id));
        if (created) {
          setSelectedMachineId(created.id);
          setSelectedComponentId(null);
          setSelectedSparePartId(null);
          setMachineFolderTab('components');
          return;
        }
      }
      setSelectedMachineId(null);
      setSelectedComponentId(null);
      setSelectedSparePartId(null);
    } catch (err: any) {
      setDupError(err?.message || 'Failed to duplicate asset.');
    } finally {
      setDuplicating(false);
    }
  };

  const [spForm, setSpForm] = useState({
    partNumber: '',
    name: '',
    componentId: 0,
    machineId: 0,
    category: 'Hydraulic',
    specification: '',
    installedQty: 1,
    unit: 'PCS',
    unitCost: 0,
    minStockLevel: 2,
    leadTimeDays: 7,
    initialStock: 5,
    binLocation: 'BIN-01',
    lifecycleStatus: 'Active' as 'Active' | 'Phase-out / Obsolete' | 'Discontinued',
    replacementPartNumber: '',
    lastReplacedAt: new Date().toISOString().slice(0, 10),
    lifetimeHours: '',
    runningHours: '0',
  });

  const getStockQtyForPart = (partId: number) =>
    data.spareStock.find((s) => s.sparePartId === partId)?.quantityOnHand ?? 0;

  const getBinForPart = (partId: number) =>
    data.spareStock.find((s) => s.sparePartId === partId)?.binLocation ?? 'BIN-01';

  const openCreateModal = (type: ModalEntityType) => {
    setEditingId(null);
    setEditingInitialHours(null);
    setFormStep(0);
    setFormError(null);
    if (type === 'section') {
      setSecForm({
        code: `SEC-${String(data.sections.length + 1).padStart(2, '0')}`,
        name: '',
        departmentId: data.departments[0]?.id || 0,
        supervisor: '',
        floorZone: '',
        status: 'Operational',
      });
    } else if (type === 'machine') {
      const defaultType: AssetType = assetTypeFilter === 'Engine' ? 'Engine' : 'Machine';
      setMchForm({
        code: `${defaultType === 'Engine' ? 'ENG' : 'MCH'}-${String(101 + data.machines.length)}`,
        name: '',
        assetType: defaultType,
        sectionId: selectedSectionId || data.sections[0]?.id || 0,
        manufacturer: '',
        modelNumber: '',
        serialNumber: `SN-${Math.floor(100000 + Math.random() * 900000)}`,
        criticality: 'Critical',
        status: 'Stopped',
        operatingHours: 0,
        installedDate: new Date().toISOString().slice(0, 10),
      });
    } else if (type === 'component') {
      setCmpForm({
        code: `CMP-${String(data.components.length + 1).padStart(2, '0')}`,
        name: '',
        machineId: selectedMachineId || data.machines[0]?.id || 0,
        category: 'Mechanical',
        specification: '',
        quantity: '0',
        condition: 'Optimal',
        installedDate: new Date().toISOString().slice(0, 10),
        nameplatePartNumber: '',
        lifetimeHours: '',
        runningHours: '0',
      });
    } else if (type === 'spare_part') {
      setSpForm({
        partNumber: `SP-OEM-${Math.floor(100 + Math.random() * 899)}`,
        name: '',
        componentId: selectedComponentId || 0,
        machineId: selectedMachineId || data.machines[0]?.id || 0,
        category: 'Hydraulic',
        specification: '',
        installedQty: 1,
        unit: 'PCS',
        unitCost: 120,
        minStockLevel: 2,
        leadTimeDays: 7,
        initialStock: 6,
        binLocation: 'BIN-01',
        lifecycleStatus: 'Active',
        replacementPartNumber: '',
        lastReplacedAt: new Date().toISOString().slice(0, 10),
        lifetimeHours: '',
        runningHours: '0',
      });
    }
    setModalType(type);
  };

  const openEditSection = (sec: Section) => {
    setEditingId(sec.id);
    setFormStep(0);
    setFormError(null);
    setSecForm({
      code: sec.code,
      name: sec.name,
      departmentId: sec.departmentId ?? 0,
      supervisor: sec.supervisor || '',
      floorZone: sec.floorZone || '',
      status: sec.status || 'Operational',
    });
    setModalType('section');
  };

  const openEditMachine = (m: Machine) => {
    const liveHr = Math.round(getEffectiveMachineRunningHours(m, Date.now()) * 10) / 10;
    setEditingId(m.id);
    setEditingInitialHours(liveHr);
    setFormStep(0);
    setFormError(null);
    setMchForm({
      code: m.code,
      name: m.name,
      assetType: sanitizeAssetType(m.assetType),
      sectionId: m.sectionId,
      manufacturer: m.manufacturer || '',
      modelNumber: m.modelNumber || '',
      serialNumber: m.serialNumber || '',
      criticality: m.criticality || 'Critical',
      status: m.status || 'Stopped',
      operatingHours: liveHr,
      installedDate: m.installedDate || new Date().toISOString().slice(0, 10),
    });
    setModalType('machine');
  };

  const openEditComponent = (c: ComponentItem) => {
    const liveHr = Math.round(getEffectiveComponentRunningHours(c, data.machines, Date.now()) * 10) / 10;
    setEditingId(c.id);
    setFormStep(0);
    setFormError(null);
    setCmpForm({
      code: c.code,
      name: c.name,
      machineId: c.machineId,
      category: c.category || 'Mechanical',
      specification: c.specification || '',
      quantity: String(Math.max(0, Number(c.quantity ?? 0))),
      condition: c.condition || 'Optimal',
      installedDate: c.installedDate || new Date().toISOString().slice(0, 10),
      nameplatePartNumber: c.nameplatePartNumber || '',
      lifetimeHours:
        c.lifetimeHours !== undefined && Number(c.lifetimeHours) > 0 ? String(c.lifetimeHours) : '',
      runningHours: String(Math.max(0, liveHr)),
    });
    setModalType('component');
  };

  const openQuickHoursModal = (c: ComponentItem) => {
    const liveHr = Math.round(getEffectiveComponentRunningHours(c, data.machines, Date.now()) * 10) / 10;
    setHoursEditTarget(c);
    setHoursEditValue(String(Math.max(0, liveHr)));
    setHoursEditError(null);
  };

  const handleSaveQuickHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hoursEditTarget) return;
    const raw = hoursEditValue.trim();
    const parsed = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setHoursEditError('Please enter a valid running hour value (0 or more).');
      return;
    }
    setSavingHours(true);
    setHoursEditError(null);
    try {
      await onUpdateComponent(hoursEditTarget.id, {
        runningHours: Math.min(10000000, parsed),
      });
      setHoursEditTarget(null);
    } catch (err: any) {
      setHoursEditError(err?.message || 'Failed to update running hours.');
    } finally {
      setSavingHours(false);
    }
  };

  const openResetLifetimeModal = (c: ComponentItem) => {
    setResetTarget(c);
    setResetForm({
      installedDate: new Date().toISOString().slice(0, 10),
      lifetimeHours:
        c.lifetimeHours !== undefined && Number(c.lifetimeHours) > 0 ? String(c.lifetimeHours) : '',
      partReference: c.nameplatePartNumber || '',
      notes: '',
    });
    setResetError(null);
  };

  const handleConfirmResetLifetime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const rawLife = resetForm.lifetimeHours.trim();
    const parsedLife = rawLife === '' ? 0 : Number(rawLife);
    if (!Number.isFinite(parsedLife) || parsedLife < 0) {
      setResetError('Lifetime hours must be 0 or more.');
      return;
    }
    if (!resetForm.installedDate.trim()) {
      setResetError('Please select the new installed date.');
      return;
    }
    setResetting(true);
    setResetError(null);
    try {
      if (onResetComponentLifetime) {
        await onResetComponentLifetime(resetTarget.id, {
          installedDate: resetForm.installedDate,
          lifetimeHours: Math.min(10000000, parsedLife),
          partReference: resetForm.partReference.trim() || undefined,
          notes: resetForm.notes.trim() || undefined,
        });
      } else {
        await onUpdateComponent(resetTarget.id, {
          runningHours: 0,
          installedDate: resetForm.installedDate,
          lifetimeHours: Math.min(10000000, parsedLife),
        });
      }
      setResetTarget(null);
    } catch (err: any) {
      setResetError(err?.message || 'Failed to reset component lifetime hours.');
    } finally {
      setResetting(false);
    }
  };

  const renderComponentLifetimeBlock = (cmp: ComponentItem, compact = false) => {
    const effectiveHr = getEffectiveComponentRunningHours(cmp, data.machines, nowMs);
    const st = computeComponentLifetimeStatus(cmp, effectiveHr);
    const barPct = st.lifetimeHours > 0 ? Math.min(100, Math.max(0, st.percentUsed)) : 0;
    const barColor =
      st.state === 'overdue'
        ? 'var(--critical)'
        : st.state === 'warning'
        ? 'var(--warning)'
        : 'var(--accent-color)';
    const parentMachine = data.machines.find((m) => m.id === cmp.machineId);
    const isParentRunning = parentMachine?.status === 'Running';
    const canMutateCmp = !isReadOnlyView && (!parentMachine || canEditSectionForUser(parentMachine.sectionId, currentUser, hasAdminPrivilege));

    return (
      <div
        className={`${
          compact ? 'mt-2' : 'mt-2.5 pt-2.5 border-t border-[var(--border-color)]'
        } space-y-1.5`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tech tabular-nums">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[var(--text-muted)]">
              Installed: {cmp.installedDate || '—'}
            </span>
            <span className="text-[var(--text-muted)]">&middot;</span>
            <span className="font-medium text-[var(--text-primary)]">
              {formatRunningHours(st.runningHours, 1)}
              {st.lifetimeHours > 0 ? ` / ${formatRunningHours(st.lifetimeHours, 0)} hr` : ' hr run'}
            </span>
            {parentMachine && (
              <>
                <span className="text-[var(--text-muted)]">&middot;</span>
                <span
                  className="font-semibold"
                  style={{ color: isParentRunning ? 'var(--status-success)' : 'var(--text-muted)' }}
                >
                  {isParentRunning ? 'Counting' : `Paused (${parentMachine.status || 'Stopped'})`}
                </span>
              </>
            )}
          </div>

          {st.state === 'overdue' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] cmms-badge-critical font-medium text-xs">
              <Flag className="w-3 h-3" aria-hidden="true" />
              <span>
                OVERDUE {st.overdueHours > 0 ? `+${formatRunningHours(st.overdueHours, 1)}h` : '(100%)'}
              </span>
            </span>
          )}
          {st.state === 'warning' && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border font-medium text-xs"
              style={{
                color: 'var(--warning)',
                borderColor: 'var(--warning)',
                backgroundColor: 'color-mix(in srgb, var(--warning) 12%, transparent)',
              }}
            >
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              <span>{Math.round(st.percentUsed)}% &middot; {formatRunningHours(st.remainingHours, 0)}h left</span>
            </span>
          )}
          {st.state === 'normal' && (
            <span className="text-xs text-[var(--text-muted)]">
              {formatRunningHours(st.remainingHours, 0)}h left ({Math.round(st.percentUsed)}%)
            </span>
          )}
        </div>

        {st.lifetimeHours > 0 && (
          <div className="w-full h-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] overflow-hidden">
            <div
              className="h-full transition-all"
              style={{
                width: `${barPct}%`,
                backgroundColor: barColor,
              }}
            />
          </div>
        )}

        {canMutateCmp && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => openQuickHoursModal(cmp)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border border-[var(--border-color)] bg-[var(--surface)] hover:border-[var(--accent-color)] text-xs font-medium text-[var(--text-primary)] cursor-pointer min-h-[28px]"
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              <span>Update Hours</span>
            </button>
            <button
              type="button"
              onClick={() => openResetLifetimeModal(cmp)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border border-[var(--border-color)] bg-[var(--surface)] hover:border-[var(--warning)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer min-h-[28px]"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset / Replaced</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const openSpQuickHoursModal = (sp: SparePart) => {
    const liveHr = Math.round(
      getEffectiveSparePartRunningHours(sp, data.machines, data.components, Date.now()) * 10
    ) / 10;
    setSpHoursEditTarget(sp);
    setSpHoursEditValue(String(Math.max(0, liveHr)));
    setSpHoursEditError(null);
  };

  const handleSaveSpQuickHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spHoursEditTarget) return;
    const raw = spHoursEditValue.trim();
    const parsed = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setSpHoursEditError('Please enter a valid running hour value (0 or more).');
      return;
    }
    setSavingSpHours(true);
    setSpHoursEditError(null);
    try {
      await onUpdateSparePart(spHoursEditTarget.id, {
        runningHours: Math.min(10000000, parsed),
      });
      setSpHoursEditTarget(null);
    } catch (err: any) {
      setSpHoursEditError(err?.message || 'Failed to update spare part running hours.');
    } finally {
      setSavingSpHours(false);
    }
  };

  const openSpResetLifetimeModal = (sp: SparePart) => {
    setSpResetTarget(sp);
    setSpResetForm({
      installedDate: new Date().toISOString().slice(0, 10),
      lifetimeHours:
        sp.lifetimeHours !== undefined && Number(sp.lifetimeHours) > 0 ? String(sp.lifetimeHours) : '',
      partReference: sp.partNumber || '',
      notes: '',
    });
    setSpResetError(null);
  };

  const handleConfirmSpResetLifetime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spResetTarget) return;
    const rawLife = spResetForm.lifetimeHours.trim();
    const parsedLife = rawLife === '' ? 0 : Number(rawLife);
    if (!Number.isFinite(parsedLife) || parsedLife < 0) {
      setSpResetError('Lifetime hours must be 0 or more.');
      return;
    }
    if (!spResetForm.installedDate.trim()) {
      setSpResetError('Please select the replacement date.');
      return;
    }
    setResettingSp(true);
    setSpResetError(null);
    try {
      if (onResetSparePartLifetime) {
        await onResetSparePartLifetime(spResetTarget.id, {
          installedDate: spResetForm.installedDate,
          lifetimeHours: Math.min(10000000, parsedLife),
          partReference: spResetForm.partReference.trim() || undefined,
          notes: spResetForm.notes.trim() || undefined,
        });
      } else {
        await onUpdateSparePart(spResetTarget.id, {
          runningHours: 0,
          lastReplacedAt: spResetForm.installedDate,
          lifetimeHours: Math.min(10000000, parsedLife),
        });
      }
      setSpResetTarget(null);
    } catch (err: any) {
      setSpResetError(err?.message || 'Failed to reset spare part running hours.');
    } finally {
      setResettingSp(false);
    }
  };

  const renderSparePartLifetimeBlock = (sp: SparePart, compact = false) => {
    const parentMachineId = getSparePartParentMachineId(sp, data.components);
    if (parentMachineId === null) return null;
    const parentMachine = data.machines.find((m) => m.id === parentMachineId);
    const effectiveHr = getEffectiveSparePartRunningHours(sp, data.machines, data.components, nowMs);
    const st = computeSparePartLifetimeStatus(sp, effectiveHr);
    const barPct = st.lifetimeHours > 0 ? Math.min(100, Math.max(0, st.percentUsed)) : 0;
    const barColor =
      st.state === 'overdue'
        ? 'var(--critical)'
        : st.state === 'warning'
        ? 'var(--warning)'
        : 'var(--accent-color)';
    const isParentRunning = parentMachine?.status === 'Running';
    const canMutateSp =
      !isReadOnlyView &&
      (!parentMachine ||
        canEditSectionForUser(parentMachine.sectionId, currentUser, hasAdminPrivilege));

    return (
      <div
        className={`${
          compact ? 'mt-2' : 'mt-2.5 pt-2.5 border-t border-[var(--border-color)]'
        } space-y-1.5`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tech tabular-nums">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[var(--text-muted)]">
              Replaced: {sp.lastReplacedAt || '—'}
            </span>
            <span className="text-[var(--text-muted)]">&middot;</span>
            <span className="font-medium text-[var(--text-primary)]">
              {formatRunningHours(st.runningHours, 1)}
              {st.lifetimeHours > 0 ? ` / ${formatRunningHours(st.lifetimeHours, 0)} hr` : ' hr run'}
            </span>
            {parentMachine && (
              <>
                <span className="text-[var(--text-muted)]">&middot;</span>
                <span
                  className="font-semibold"
                  style={{ color: isParentRunning ? 'var(--status-success)' : 'var(--text-muted)' }}
                >
                  {isParentRunning ? 'Counting' : `Paused (${parentMachine.status || 'Stopped'})`}
                </span>
              </>
            )}
          </div>

          {st.state === 'overdue' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] cmms-badge-critical font-medium text-xs">
              <Flag className="w-3 h-3" aria-hidden="true" />
              <span>
                OVERDUE {st.overdueHours > 0 ? `+${formatRunningHours(st.overdueHours, 1)}h` : '(100%)'}
              </span>
            </span>
          )}
          {st.state === 'warning' && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border font-medium text-xs"
              style={{
                color: 'var(--warning)',
                borderColor: 'var(--warning)',
                backgroundColor: 'color-mix(in srgb, var(--warning) 12%, transparent)',
              }}
            >
              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              <span>{Math.round(st.percentUsed)}% &middot; {formatRunningHours(st.remainingHours, 0)}h left</span>
            </span>
          )}
          {st.state === 'normal' && (
            <span className="text-xs text-[var(--text-muted)]">
              {formatRunningHours(st.remainingHours, 0)}h left ({Math.round(st.percentUsed)}%)
            </span>
          )}
        </div>

        {st.lifetimeHours > 0 && (
          <div className="w-full h-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] overflow-hidden">
            <div
              className="h-full transition-all"
              style={{
                width: `${barPct}%`,
                backgroundColor: barColor,
              }}
            />
          </div>
        )}

        {canMutateSp && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => openSpQuickHoursModal(sp)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border border-[var(--border-color)] bg-[var(--surface)] hover:border-[var(--accent-color)] text-xs font-medium text-[var(--text-primary)] cursor-pointer min-h-[28px]"
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              <span>Update Hours</span>
            </button>
            <button
              type="button"
              onClick={() => openSpResetLifetimeModal(sp)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border border-[var(--border-color)] bg-[var(--surface)] hover:border-[var(--warning)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer min-h-[28px]"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset / Replaced</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const openEditSparePart = (sp: SparePart) => {
    const liveHr = Math.round(
      getEffectiveSparePartRunningHours(sp, data.machines, data.components, Date.now()) * 10
    ) / 10;
    setEditingId(sp.id);
    setFormStep(0);
    setFormError(null);
    setSpForm({
      partNumber: sp.partNumber,
      name: sp.name,
      componentId: sp.componentId || 0,
      machineId: sp.machineId || 0,
      category: sp.category || 'Mechanical',
      specification: sp.specification || '',
      installedQty: sp.installedQty ?? 1,
      unit: sp.unit || 'PCS',
      unitCost: sp.unitCost || 0,
      minStockLevel: sp.minStockLevel || 0,
      leadTimeDays: sp.leadTimeDays || 7,
      initialStock: getStockQtyForPart(sp.id),
      binLocation: getBinForPart(sp.id),
      lifecycleStatus: sp.lifecycleStatus || 'Active',
      replacementPartNumber: sp.replacementPartNumber || '',
      lastReplacedAt: sp.lastReplacedAt || new Date().toISOString().slice(0, 10),
      lifetimeHours:
        sp.lifetimeHours !== undefined && Number(sp.lifetimeHours) > 0 ? String(sp.lifetimeHours) : '',
      runningHours: String(Math.max(0, liveHr)),
    });
    setModalType('spare_part');
  };

  const validateCurrentStep = (): boolean => {
    setFormError(null);
    if (modalType === 'section') {
      if (formStep === 0 && (!secForm.code.trim() || !secForm.name.trim())) {
        setFormError('Please enter both a Section Code and Section Name.');
        return false;
      }
      if (formStep === 1 && (!secForm.supervisor.trim() || !secForm.floorZone.trim())) {
        setFormError('Please specify the Floor Zone and Section Incharge.');
        return false;
      }
    } else if (modalType === 'machine') {
      if (formStep === 0 && (!mchForm.code.trim() || !mchForm.name.trim())) {
        setFormError(`Please enter a ${mchForm.assetType} Code and ${mchForm.assetType} Name.`);
        return false;
      }
      if (formStep === 1 && (!mchForm.manufacturer.trim() || !mchForm.modelNumber.trim())) {
        setFormError('Please provide the OEM Manufacturer and Model Number.');
        return false;
      }
    } else if (modalType === 'component') {
      const rawQty = cmpForm.quantity.trim();
      const parsedQty = rawQty === '' ? NaN : Number(rawQty);
      if (
        formStep === 0 &&
        (!cmpForm.code.trim() ||
          !cmpForm.name.trim() ||
          !Number.isFinite(parsedQty) ||
          parsedQty < 0)
      ) {
        setFormError('Please enter an Item Code, Component Name, and valid Quantity (0 or more).');
        return false;
      }
      if (formStep === 1 && !cmpForm.specification.trim()) {
        setFormError('Please provide the Component Technical Specification.');
        return false;
      }
      if (formStep === 1) {
        const rawLife = cmpForm.lifetimeHours.trim();
        const rawRun = cmpForm.runningHours.trim();
        const parsedLife = rawLife === '' ? 0 : Number(rawLife);
        const parsedRun = rawRun === '' ? 0 : Number(rawRun);
        if (!Number.isFinite(parsedLife) || parsedLife < 0) {
          setFormError('Lifetime Hours must be 0 or more.');
          return false;
        }
        if (!Number.isFinite(parsedRun) || parsedRun < 0) {
          setFormError('Running Hours must be 0 or more.');
          return false;
        }
      }
    } else if (modalType === 'spare_part') {
      if (formStep === 0 && (!spForm.partNumber.trim() || !spForm.name.trim())) {
        setFormError('Please enter a Part / Nameplate Number and Part Name.');
        return false;
      }
      const isStoreOnly = Number(spForm.machineId) === 0;
      if (formStep === 1 && ((isStoreOnly && !spForm.binLocation.trim()) || spForm.unitCost < 0)) {
        setFormError(
          isStoreOnly
            ? 'Please enter a valid Bin Location and Unit Cost.'
            : 'Please enter a valid Unit Cost.'
        );
        return false;
      }
      if (formStep === 1 && !isStoreOnly) {
        const rawLife = spForm.lifetimeHours.trim();
        const rawRun = spForm.runningHours.trim();
        const parsedLife = rawLife === '' ? 0 : Number(rawLife);
        const parsedRun = rawRun === '' ? 0 : Number(rawRun);
        if (!Number.isFinite(parsedLife) || parsedLife < 0) {
          setFormError('Lifetime Hours must be 0 or more.');
          return false;
        }
        if (!Number.isFinite(parsedRun) || parsedRun < 0) {
          setFormError('Running Hours must be 0 or more.');
          return false;
        }
      }
    }
    return true;
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateCurrentStep()) return;
    if (formStep === 0) {
      setFormStep(1);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      if (modalType === 'section') {
        const payload = {
          ...secForm,
          departmentId: Number(secForm.departmentId) || null,
        };
        if (editingId) await onUpdateSection(editingId, payload);
        else await onCreateSection(payload);
      } else if (modalType === 'machine') {
        const hoursEdited =
          !editingId ||
          editingInitialHours === null ||
          Number(mchForm.operatingHours) !== editingInitialHours;
        const payload: any = {
          code: mchForm.code,
          name: mchForm.name,
          assetType: sanitizeAssetType(mchForm.assetType),
          sectionId: Number(mchForm.sectionId) || selectedSectionId || data.sections[0]?.id || 1,
          manufacturer: mchForm.manufacturer,
          modelNumber: mchForm.modelNumber,
          serialNumber: mchForm.serialNumber,
          criticality: mchForm.criticality,
          status: mchForm.status,
          installedDate: mchForm.installedDate,
        };
        if (hoursEdited) {
          payload.operatingHours = Math.max(0, Number(mchForm.operatingHours) || 0);
        }
        if (editingId) await onUpdateMachine(editingId, payload);
        else await onCreateMachine(payload);
      } else if (modalType === 'component') {
        const parsedQty = Math.max(0, Math.floor(Number(cmpForm.quantity) || 0));
        const parsedLifetime =
          cmpForm.lifetimeHours.trim() === ''
            ? 0
            : Math.max(0, Math.min(10000000, Number(cmpForm.lifetimeHours) || 0));
        const parsedRunning =
          cmpForm.runningHours.trim() === ''
            ? 0
            : Math.max(0, Math.min(10000000, Number(cmpForm.runningHours) || 0));
        const payload = {
          ...cmpForm,
          quantity: parsedQty,
          lifetimeHours: parsedLifetime,
          runningHours: parsedRunning,
          machineId: Number(cmpForm.machineId) || selectedMachineId || data.machines[0]?.id || 1,
        };
        if (editingId) await onUpdateComponent(editingId, payload);
        else await onCreateComponent(payload);
      } else if (modalType === 'spare_part') {
        const resolvedMachineId = Number(spForm.machineId) || null;
        const resolvedComponentId =
          resolvedMachineId &&
          data.components.some(
            (c) =>
              c.id === Number(spForm.componentId) &&
              c.machineId === resolvedMachineId
          )
            ? Number(spForm.componentId)
            : null;
        const isLinkedAsset = Boolean(resolvedMachineId || resolvedComponentId);
        const parsedLifetime =
          !isLinkedAsset || spForm.lifetimeHours.trim() === ''
            ? 0
            : Math.max(0, Math.min(10000000, Number(spForm.lifetimeHours) || 0));
        const parsedRunning =
          !isLinkedAsset || spForm.runningHours.trim() === ''
            ? 0
            : Math.max(0, Math.min(10000000, Number(spForm.runningHours) || 0));
        const payload = {
          ...spForm,
          componentId: resolvedComponentId,
          machineId: resolvedMachineId,
          installedQty: Math.max(1, Number(spForm.installedQty) || 1),
          unitCost: Math.max(0, Number(spForm.unitCost) || 0),
          minStockLevel: Math.max(0, Number(spForm.minStockLevel) || 0),
          leadTimeDays: Math.max(0, Number(spForm.leadTimeDays) || 7),
          initialStock: Math.max(0, Number(spForm.initialStock) || 0),
          availableStock: Math.max(0, Number(spForm.initialStock) || 0),
          lifecycleStatus: spForm.lifecycleStatus,
          replacementPartNumber: spForm.replacementPartNumber.trim(),
          lastReplacedAt: isLinkedAsset ? spForm.lastReplacedAt : undefined,
          lifetimeHours: parsedLifetime,
          runningHours: parsedRunning,
        };
        if (editingId) await onUpdateSparePart(editingId, payload);
        else await onCreateSparePart(payload);
      }
      setModalType(null);
      setEditingId(null);
      setEditingInitialHours(null);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save record.');
    } finally {
      setSubmitting(false);
    }
  };

  // Scheduled Maintenance Counter handlers inside Machine Hub
  const openAddScheduleModal = (machine: Machine) => {
    const interval = 2000;
    const existingForMachine = data.preventiveSchedules.filter((p) => p.machineId === machine.id);
    const nextNum =
      Math.max(
        existingForMachine.length,
        existingForMachine.reduce((mx, p) => Math.max(mx, Number(p.counterNumber) || 0), 0)
      ) + 1;
    setEditingPmId(null);
    setPmError(null);
    setPmRemainingManuallyEdited(false);
    setPmForm({
      counterNumber: nextNum,
      scheduleCode: `Counter ${nextNum}`,
      machineId: machine.id,
      title: '',
      intervalHours: interval,
      remainingHours: String(interval),
      assignedEngineer: '',
      nextDueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      estimatedHours: 4,
      workDescription: '',
      notes: '',
    });
    setPmModalOpen(true);
  };

  const openEditScheduleModal = (pm: PreventiveSchedule) => {
    const machine = data.machines.find((m) => m.id === pm.machineId);
    const effectiveHr = machine ? getEffectiveMachineRunningHours(machine, Date.now()) : 0;
    const status = computeRunningHourPmStatus(pm, effectiveHr);
    const interval = Number(pm.intervalHours) > 0 ? Number(pm.intervalHours) : 500;
    const machinePms = data.preventiveSchedules.filter((p) => p.machineId === pm.machineId);
    const fallbackIdx = Math.max(1, machinePms.findIndex((p) => p.id === pm.id) + 1);
    const counterNum = pm.counterNumber || fallbackIdx;
    setEditingPmId(pm.id);
    setPmError(null);
    setPmRemainingManuallyEdited(true);
    setPmForm({
      counterNumber: counterNum,
      scheduleCode: pm.scheduleCode || `Counter ${counterNum}`,
      machineId: pm.machineId,
      title: pm.title,
      intervalHours: interval,
      remainingHours: String(Math.round(status.remainingHours * 10) / 10),
      assignedEngineer: pm.assignedEngineer || '',
      nextDueDate: pm.nextDueDate || new Date().toISOString().slice(0, 10),
      estimatedHours: pm.estimatedHours || 4,
      workDescription: pm.workDescription || '',
      notes: pm.notes || '',
    });
    setPmModalOpen(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setPmError(null);
    if (!pmForm.title.trim()) {
      setPmError('Counter Name is required (e.g. Lube Oil Filter Change, Bearing Inspection).');
      return;
    }
    if (Number(pmForm.intervalHours) <= 0) {
      setPmError('Interval Hours must be greater than 0.');
      return;
    }
    setSubmitting(true);
    try {
      const intervalHrs = Math.max(1, Number(pmForm.intervalHours) || 500);
      const parsedRemaining =
        pmForm.remainingHours.trim() === '' || !Number.isFinite(Number(pmForm.remainingHours))
          ? intervalHrs
          : Number(pmForm.remainingHours);
      const payload = {
        counterNumber: pmForm.counterNumber,
        scheduleCode: pmForm.scheduleCode.trim() || `Counter ${pmForm.counterNumber}`,
        machineId: pmForm.machineId,
        title: pmForm.title.trim(),
        intervalHours: intervalHrs,
        remainingHours: parsedRemaining,
        assignedEngineer: pmForm.assignedEngineer,
        nextDueDate: pmForm.nextDueDate,
        estimatedHours: Number(pmForm.estimatedHours) || 2,
        workDescription: pmForm.workDescription.trim(),
        notes: pmForm.notes,
        frequency: `Every ${intervalHrs} hr`,
      };
      if (editingPmId) {
        await onUpdatePreventiveSchedule(editingPmId, payload);
      } else {
        await onCreatePreventiveSchedule(payload);
      }
      setPmModalOpen(false);
    } catch (err: any) {
      setPmError(err?.message || 'Failed to save maintenance counter.');
    } finally {
      setSubmitting(false);
    }
  };

  const openCompletePmModal = (pm: PreventiveSchedule) => {
    const machine = data.machines.find((m) => m.id === pm.machineId);
    const liveHr = machine ? getEffectiveMachineRunningHours(machine, Date.now()) : 0;
    setCompletingPm(pm);
    setUsedPartsList([]);
    setCompleteForm({
      runningHrAtCompletion: Math.round(liveHr * 10) / 10,
      eventDate: new Date().toISOString().slice(0, 10),
      technician: pm.assignedEngineer || '',
      workDescription: pm.workDescription || '',
      notes: '',
      partsUsedText: '',
      selectedPartId: machineSpareParts[0]?.id || data.spareParts[0]?.id || 0,
      selectedPartQty: 1,
    });
  };

  const handleConfirmCompletePm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingPm) return;
    setSubmitting(true);
    try {
      await onCompletePreventiveSchedule(completingPm.id, {
        runningHrAtCompletion: Number(completeForm.runningHrAtCompletion) || 0,
        eventDate: completeForm.eventDate,
        technician: completeForm.technician,
        workDescription: completeForm.workDescription.trim(),
        notes: completeForm.notes,
        partsUsedText: completeForm.partsUsedText,
        partsUsed: usedPartsList,
      });
      setCompletingPm(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'section') {
        await onDeleteSection(deleteTarget.id);
        if (selectedSectionId === deleteTarget.id) {
          setSelectedSectionId(null);
          setSelectedMachineId(null);
          setSelectedComponentId(null);
        }
      } else if (deleteTarget.type === 'machine') {
        await onDeleteMachine(deleteTarget.id);
        if (selectedMachineId === deleteTarget.id) {
          setSelectedMachineId(null);
          setSelectedComponentId(null);
        }
      } else if (deleteTarget.type === 'component') {
        await onDeleteComponent(deleteTarget.id);
        if (selectedComponentId === deleteTarget.id) {
          setSelectedComponentId(null);
        }
      } else if (deleteTarget.type === 'spare_part') {
        await onDeleteSparePart(deleteTarget.id);
      } else if (deleteTarget.type === 'schedule') {
        await onDeletePreventiveSchedule(deleteTarget.id);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleMachineRunStop = async (machine: Machine, nextStatus: string) => {
    if (!onToggleMachineStatus || togglingStatusId === machine.id) return;
    setTogglingStatusId(machine.id);
    try {
      await onToggleMachineStatus(machine.id, nextStatus);
    } finally {
      setTogglingStatusId(null);
    }
  };

  const handleSaveRunningHours = async () => {
    if (!activeMachine) return;
    const parsed = Math.max(0, Number(runningHrInput) || 0);
    setSavingRunningHr(true);
    try {
      await onUpdateRunningHours(activeMachine.id, parsed);
    } finally {
      setSavingRunningHr(false);
    }
  };

  const handleMoveComponent = async (id: number, direction: 'up' | 'down') => {
    if (!onMoveComponent || movingItemKey) return;
    const key = `cmp-${id}`;
    setMovingItemKey(key);
    try {
      await onMoveComponent(id, direction);
    } finally {
      setMovingItemKey(null);
    }
  };

  const handleMoveSparePart = async (
    id: number,
    direction: 'up' | 'down',
    opts?: { scope?: 'component' | 'machine' | 'unassigned'; componentId?: number | null; machineId?: number | null }
  ) => {
    if (!onMoveSparePart || movingItemKey) return;
    const key = `sp-${id}`;
    setMovingItemKey(key);
    try {
      await onMoveSparePart(id, direction, opts);
    } finally {
      setMovingItemKey(null);
    }
  };

  const handleQuickLinkEnginePart = async (
    sp: SparePart,
    machineId: number,
    existingMachineComps: ComponentItem[]
  ) => {
    const defaultTarget = existingMachineComps[0] ? String(existingMachineComps[0].id) : '__NEW__';
    const draft = quickLinkDrafts[sp.id] || {
      target: defaultTarget,
      newName: '',
      newQty: 1,
    };
    setQuickLinkError(null);
    setQuickLinkingPartId(sp.id);
    try {
      let targetCompId: number | null = null;
      if (draft.target === '__NEW__') {
        const compName = draft.newName.trim();
        if (!compName) {
          setQuickLinkError(`Please type a Component name for "${sp.name}".`);
          return;
        }
        const existingMatch = existingMachineComps.find(
          (c) => c.name.trim().toLowerCase() === compName.toLowerCase()
        );
        if (existingMatch) {
          targetCompId = existingMatch.id;
        } else {
          const compCode = `CMP-${String(Date.now()).slice(-4)}`;
          const freshState = await onCreateComponent({
            code: compCode,
            name: compName,
            machineId,
            category: 'Mechanical',
            specification: sp.specification || compName,
            quantity: Math.max(1, Number(draft.newQty) || 1),
            condition: 'Optimal',
            nameplatePartNumber: sp.partNumber || '',
          });
          const comps = freshState?.components || [];
          const created =
            comps.find((c) => c.code === compCode) ||
            comps.find((c) => c.machineId === machineId && c.name === compName) ||
            comps[comps.length - 1];
          targetCompId = created ? created.id : null;
        }
      } else {
        const parsedId = Number(draft.target);
        if (!parsedId) {
          setQuickLinkError(`Please select or type a Component for "${sp.name}".`);
          return;
        }
        targetCompId = parsedId;
      }

      if (targetCompId) {
        await onUpdateSparePart(sp.id, {
          componentId: targetCompId,
          machineId,
        });
        setQuickLinkDrafts((prev) => {
          const next = { ...prev };
          delete next[sp.id];
          return next;
        });
      }
    } catch (err: any) {
      setQuickLinkError(err?.message || 'Failed to link spare part to component.');
    } finally {
      setQuickLinkingPartId(null);
    }
  };

  // Filtered lists
  const q = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    const visibleBase =
      isSectionScoped && !showOtherSections
        ? data.sections.filter((s) => assignedSectionIdSet.has(s.id))
        : data.sections;
    if (!q) return visibleBase;
    return visibleBase.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.floorZone.toLowerCase().includes(q) ||
        s.supervisor.toLowerCase().includes(q)
    );
  }, [data.sections, q, isSectionScoped, showOtherSections, assignedSectionIdSet]);

  const activeContextSectionId = useMemo(() => {
    if (activeSection) return activeSection.id;
    if (activeMachine) return activeMachine.sectionId;
    if (activeComponent) {
      return data.machines.find((m) => m.id === activeComponent.machineId)?.sectionId || null;
    }
    if (activeSparePart?.machineId) {
      return data.machines.find((m) => m.id === activeSparePart.machineId)?.sectionId || null;
    }
    return null;
  }, [activeSection, activeMachine, activeComponent, activeSparePart, data.machines]);

  const isReadOnlyView = useMemo(() => {
    if (!isSectionScoped) return false;
    if (activeContextSectionId) return !canEditSectionForUser(activeContextSectionId, currentUser, hasAdminPrivilege);
    return showOtherSections && assignedSectionIdSet.size === 0;
  }, [isSectionScoped, activeContextSectionId, currentUser, hasAdminPrivilege, showOtherSections, assignedSectionIdSet]);

  const canCreateAtCurrentLevel = useMemo(() => {
    if (isReadOnlyView) return false;
    if (isSectionScoped && !selectedSectionId && !selectedMachineId && !selectedComponentId && !selectedSparePartId) {
      return false;
    }
    return true;
  }, [isReadOnlyView, isSectionScoped, selectedSectionId, selectedMachineId, selectedComponentId, selectedSparePartId]);

  useEffect(() => {
    onViewOnlyChange?.(isReadOnlyView);
  }, [isReadOnlyView, onViewOnlyChange]);

  const handleCopyInviteForSection = async (sec: Section) => {
    if (!onCopySectionInviteLink || copyingInviteSectionId === sec.id) return;
    setCopyingInviteSectionId(sec.id);
    try {
      await onCopySectionInviteLink(sec);
    } finally {
      setCopyingInviteSectionId((prev) => (prev === sec.id ? null : prev));
    }
  };

  const sectionAllMachines = useMemo(() => {
    return viewMode === 'folders' && selectedSectionId
      ? data.machines.filter((m) => m.sectionId === selectedSectionId)
      : data.machines;
  }, [data.machines, selectedSectionId, viewMode]);

  const sectionMachines = useMemo(() => {
    const byType =
      assetTypeFilter === 'all'
        ? sectionAllMachines
        : sectionAllMachines.filter((m) => sanitizeAssetType(m.assetType) === assetTypeFilter);
    if (!q) return byType;
    return byType.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        sanitizeAssetType(m.assetType).toLowerCase().includes(q) ||
        m.manufacturer.toLowerCase().includes(q) ||
        m.modelNumber.toLowerCase().includes(q) ||
        m.serialNumber.toLowerCase().includes(q)
    );
  }, [sectionAllMachines, assetTypeFilter, q]);

  const machineComponents = useMemo(() => {
    const base = sortByDisplayOrder(
      viewMode === 'folders' && selectedMachineId
        ? data.components.filter((c) => c.machineId === selectedMachineId)
        : data.components
    );
    if (!q) return base;
    return base.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.specification.toLowerCase().includes(q)
    );
  }, [data.components, selectedMachineId, viewMode, q]);

  const machineSpareParts = useMemo(() => {
    let base = data.spareParts;
    if (viewMode === 'folders') {
      if (selectedComponentId) {
        base = base.filter((sp) => sp.componentId === selectedComponentId);
      } else if (selectedMachineId) {
        const compIds = new Set(
          data.components.filter((c) => c.machineId === selectedMachineId).map((c) => c.id)
        );
        base = base.filter(
          (sp) =>
            sp.machineId === selectedMachineId || (sp.componentId && compIds.has(sp.componentId))
        );
      }
    }
    const ordered = sortByDisplayOrder(base);
    if (!q) return ordered;
    return ordered.filter(
      (sp) =>
        sp.name.toLowerCase().includes(q) ||
        sp.partNumber.toLowerCase().includes(q) ||
        (sp.specification || '').toLowerCase().includes(q) ||
        sp.category.toLowerCase().includes(q)
    );
  }, [data.spareParts, data.components, selectedMachineId, selectedComponentId, viewMode, q]);

  const allActiveMachineComponents = useMemo(() => {
    if (!selectedMachineId) return [];
    return sortByDisplayOrder(data.components.filter((c) => c.machineId === selectedMachineId));
  }, [data.components, selectedMachineId]);

  const machineById = useMemo(() => {
    const map = new Map<number, Machine>();
    for (const m of data.machines) map.set(m.id, m);
    return map;
  }, [data.machines]);

  const componentById = useMemo(() => {
    const map = new Map<number, ComponentItem>();
    for (const c of data.components) map.set(c.id, c);
    return map;
  }, [data.components]);

  const sparePartCountByComponentId = useMemo(() => {
    const map = new Map<number, number>();
    for (const sp of data.spareParts) {
      if (sp.componentId) {
        map.set(sp.componentId, (map.get(sp.componentId) || 0) + 1);
      }
    }
    return map;
  }, [data.spareParts]);

  const componentCountByMachineId = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of data.components) {
      map.set(c.machineId, (map.get(c.machineId) || 0) + 1);
    }
    return map;
  }, [data.components]);

  const componentSiblingIndexMap = useMemo(() => {
    const byMachine = new Map<number, ComponentItem[]>();
    for (const c of data.components) {
      const list = byMachine.get(c.machineId);
      if (list) list.push(c);
      else byMachine.set(c.machineId, [c]);
    }
    const indexMap = new Map<number, { idx: number; total: number }>();
    for (const list of byMachine.values()) {
      const ordered = sortByDisplayOrder(list);
      ordered.forEach((c, idx) => indexMap.set(c.id, { idx, total: ordered.length }));
    }
    return indexMap;
  }, [data.components]);

  const sparePartSiblingIndexMap = useMemo(() => {
    const byGroup = new Map<string, SparePart[]>();
    for (const sp of data.spareParts) {
      const key = sp.componentId
        ? `cmp-${sp.componentId}`
        : sp.machineId
        ? `mch-${sp.machineId}`
        : 'unassigned';
      const list = byGroup.get(key);
      if (list) list.push(sp);
      else byGroup.set(key, [sp]);
    }
    const indexMap = new Map<number, { idx: number; total: number }>();
    for (const list of byGroup.values()) {
      const ordered = sortByDisplayOrder(list);
      ordered.forEach((sp, idx) => indexMap.set(sp.id, { idx, total: ordered.length }));
    }
    return indexMap;
  }, [data.spareParts]);

  const unassignedEngineSpareParts = useMemo(() => {
    if (!selectedMachineId) return [];
    const compIds = new Set(allActiveMachineComponents.map((c) => c.id));
    const base = sortByDisplayOrder(
      data.spareParts.filter(
        (sp) => sp.machineId === selectedMachineId && (!sp.componentId || !compIds.has(sp.componentId))
      )
    );
    if (!q) return base;
    return base.filter(
      (sp) =>
        sp.name.toLowerCase().includes(q) ||
        sp.partNumber.toLowerCase().includes(q) ||
        (sp.specification || '').toLowerCase().includes(q) ||
        sp.category.toLowerCase().includes(q)
    );
  }, [data.spareParts, allActiveMachineComponents, selectedMachineId, q]);

  //Contextual "+ Add" CTA based on folder depth
  const primaryAddAction = () => {
    if (!canCreateAtCurrentLevel) return;
    if (viewMode === 'catalog') {
      if (catalogTab === 'sections') openCreateModal('section');
      else if (catalogTab === 'machines') openCreateModal('machine');
      else if (catalogTab === 'components') openCreateModal('component');
      else openCreateModal('spare_part');
      return;
    }
    if (selectedComponentId || selectedSparePartId) openCreateModal('spare_part');
    else if (selectedMachineId) {
      if (machineFolderTab === 'pm' && activeMachine) openAddScheduleModal(activeMachine);
      else if (machineFolderTab === 'spares') openCreateModal('spare_part');
      else openCreateModal('component');
    } else if (selectedSectionId) openCreateModal('machine');
    else openCreateModal('section');
  };

  useEffect(() => {
    if (!quickAddRequest?.seq) return;
    if (quickAddRequest.type) {
      if (!isReadOnlyView && !(isSectionScoped && quickAddRequest.type === 'section')) {
        openCreateModal(quickAddRequest.type);
      }
    } else if (canCreateAtCurrentLevel) {
      primaryAddAction();
    }
    onConsumeQuickAddRequest?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickAddRequest?.seq]);

  const primaryAddLabel = (() => {
    if (viewMode === 'catalog') {
      if (catalogTab === 'sections') return 'Add Section';
      if (catalogTab === 'machines') return 'Add Machine / Engine';
      if (catalogTab === 'components') return 'Add Component';
      return 'Add Spare Part';
    }
    if (selectedComponentId || selectedSparePartId) return 'Add Spare Part';
    if (selectedMachineId) {
      if (machineFolderTab === 'pm') return 'Add Counter';
      if (machineFolderTab === 'spares') return 'Add Spare Part';
      return 'Add Component';
    }
    if (selectedSectionId) return 'Add Machine / Engine';
    return 'Add Section';
  })();

  const renderEditDeleteButtons = (
    onEdit: () => void,
    onDelete: () => void,
    label: string
  ) => (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
        title={`Edit ${label}`}
        aria-label={`Edit ${label}`}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] hover:text-[var(--accent-text)] text-[var(--text-primary)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-colors cursor-pointer"
      >
        <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Edit</span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        title={`Delete ${label}`}
        aria-label={`Delete ${label}`}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-red-500/60 hover:text-red-500 text-[var(--text-secondary)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-colors cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Delete</span>
      </button>
    </div>
  );

  const renderMoveButtons = (
    canMoveUp: boolean,
    canMoveDown: boolean,
    onMoveUp: () => void,
    onMoveDown: () => void,
    label: string,
    isBusy: boolean
  ) => (
    <div
      className="inline-flex items-center gap-1 shrink-0"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        disabled={!canMoveUp || isBusy}
        onClick={(e) => {
          e.stopPropagation();
          onMoveUp();
        }}
        title={`Move ${label} up`}
        aria-label={`Move ${label} up`}
        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] hover:text-[var(--accent-text)] text-[var(--text-primary)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
      >
        <ArrowUp className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
        <span className="hidden sm:inline">Up</span>
      </button>
      <button
        type="button"
        disabled={!canMoveDown || isBusy}
        onClick={(e) => {
          e.stopPropagation();
          onMoveDown();
        }}
        title={`Move ${label} down`}
        aria-label={`Move ${label} down`}
        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] hover:text-[var(--accent-text)] text-[var(--text-primary)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
      >
        <ArrowDown className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
        <span className="hidden sm:inline">Down</span>
      </button>
    </div>
  );

  const renderModalSubmitLabel = () => {
    if (formStep === 0) return 'Next Step';
    if (submitting) return editingId ? 'Updating...' : 'Saving...';
    if (editingId) return 'Update';
    if (modalType === 'machine') return `Add ${mchForm.assetType}`;
    if (modalType === 'component') return 'Add Component';
    if (modalType === 'spare_part') return 'Add Spare Part';
    return 'Save';
  };

  const treeQ = treeFilter.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          activeSparePart
            ? activeSparePart.name
            : activeComponent
            ? activeComponent.name
            : activeMachine
            ? activeMachine.name
            : activeSection
            ? activeSection.name
            : 'Plant Sections & Assets'
        }
        description={
          activeSparePart
            ? `OEM ${activeSparePart.partNumber} · ${activeSparePart.manufacturer || activeSparePart.category}`
            : activeComponent
            ? `${activeComponent.code} · Spare Parts & Sub-Assemblies`
            : activeMachine
            ? `${sanitizeAssetType(activeMachine.assetType)} · ${activeMachine.code} · ${activeMachine.manufacturer || 'Industrial Asset'}`
            : activeSection
            ? `${activeSection.code} · Incharge: ${activeSection.supervisor || 'Unassigned'}`
            : 'Hierarchical plant explorer: Section > Machine > Component > Spare Part'
        }
        icon={
          activeMachine && sanitizeAssetType(activeMachine.assetType) === 'Engine' ? (
            <Gauge className="w-5 h-5" />
          ) : (
            <Cpu className="w-5 h-5" />
          )
        }
        actions={
          canCreateAtCurrentLevel ? (
            <button
              type="button"
              onClick={primaryAddAction}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-medium min-h-[44px] cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{primaryAddLabel}</span>
            </button>
          ) : isReadOnlyView ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] text-xs font-medium text-[var(--text-secondary)] min-h-[36px]">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View Only</span>
            </span>
          ) : null
        }
      />

      {isReadOnlyView && activeContextSectionId && (
        <div className="cmms-card px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
            <Lock className="w-4 h-4 text-[var(--status-warning)] shrink-0" aria-hidden="true" />
            <span>
              <span className="font-medium">View Only Mode:</span> You joined another section via invite link, so edits and deletions in this section are disabled.
            </span>
          </div>
          {currentUser?.assignedSectionIds && currentUser.assignedSectionIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedSectionId(currentUser.assignedSectionIds![0]);
                setSelectedMachineId(null);
                setSelectedComponentId(null);
                setSelectedSparePartId(null);
              }}
              className="px-3 py-1.5 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] text-xs font-medium text-[var(--text-primary)] min-h-[34px] cursor-pointer"
            >
              Back to My Section
            </button>
          )}
        </div>
      )}

      {/* ===================================================================
          FULL-WIDTH SELECTED NODE DETAIL (NO ASSET TREE)
          =================================================================== */}
          {!selectedSectionId && !selectedMachineId && !selectedSparePartId && (
            <div className="space-y-4">
              {isSectionScoped && otherSectionsCount > 0 && (
                <div className="cmms-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Eye className="w-4 h-4 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                    <span>
                      {showOtherSections
                        ? 'Showing all sections. Unassigned sections are strictly view-only.'
                        : `Showing only your assigned section${assignedSectionIdSet.size === 1 ? '' : 's'} to avoid clutter.`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOtherSections((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-medium min-h-[36px] cursor-pointer transition-colors ${
                      showOtherSections
                        ? 'border-[var(--accent-color)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {showOtherSections
                        ? 'Hide Other Sections'
                        : `Other Sections (View Only) · ${otherSectionsCount}`}
                    </span>
                  </button>
                </div>
              )}

              {filteredSections.length === 0 ? (
                <div className="cmms-card">
                  <EmptyState
                    icon={<Layers className="w-6 h-6" />}
                    title={
                      data.sections.length === 0
                        ? 'No Plant Sections Created Yet'
                        : isSectionScoped && !showOtherSections && otherSectionsCount > 0
                        ? 'No Assigned Section Found'
                        : 'No Matching Sections'
                    }
                    description={
                      data.sections.length === 0
                        ? 'Create your first plant section (e.g., Boiler & Feedwater Bay, ID Fan & Draft Ducting) to organize machines and components.'
                        : isSectionScoped && !showOtherSections && otherSectionsCount > 0
                        ? 'Your assigned section may have been removed. You can browse other sections in view-only mode.'
                        : 'No sections match your current search term.'
                    }
                    actionLabel={
                      data.sections.length === 0 && !isSectionScoped
                        ? 'Add Section'
                        : isSectionScoped && !showOtherSections && otherSectionsCount > 0
                        ? 'View Other Sections'
                        : 'Clear Search'
                    }
                    onAction={() => {
                      if (data.sections.length === 0 && !isSectionScoped) openCreateModal('section');
                      else if (isSectionScoped && !showOtherSections && otherSectionsCount > 0)
                        setShowOtherSections(true);
                      else setSearchQuery('');
                    }}
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredSections.map((sec) => {
                    const secEditable = canEditSection(sec.id);

                    const handleSelectSection = () => {
                      setSelectedSectionId(sec.id);
                      setSelectedMachineId(null);
                      setSelectedComponentId(null);
                      setSelectedSparePartId(null);
                      setExpandedSections((p) => ({ ...p, [sec.id]: true }));
                      setSearchQuery('');
                    };

                    const secSpec = getCategoryVisualSpec('section');

                    return (
                      <div key={sec.id} className={`${secSpec.cardClass} overflow-hidden`}>
                        {/* Slim rectangular name-only card */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={handleSelectSection}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectSection();
                            }
                          }}
                          className={`px-3.5 py-2.5 ${secSpec.rowHoverClass} transition-colors group cursor-pointer flex items-center justify-between gap-3`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <AssetCategorySymbol category="section" size="row" />
                            <div className={`text-[15px] font-normal text-[var(--text-heading)] ${secSpec.groupHoverInkClass} transition-colors truncate`}>
                              {sec.name}
                            </div>
                          </div>
                          <ChevronRight
                            className={`w-4 h-4 ${secSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`}
                            aria-hidden="true"
                          />
                        </div>

                        {/* Tidy action bar directly beneath the name card */}
                        {secEditable && (
                          <div
                            className={`px-3.5 py-1.5 ${secSpec.actionBarClass} flex flex-wrap items-center justify-end gap-1.5`}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            {hasAdminPrivilege && onCopySectionInviteLink && (
                              <button
                                type="button"
                                disabled={copyingInviteSectionId === sec.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleCopyInviteForSection(sec);
                                }}
                                title={`Copy invite link for ${sec.name}`}
                                aria-label={`Copy invite link for ${sec.name}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--accent-color)]/40 bg-[var(--accent-soft)] hover:opacity-85 text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-opacity cursor-pointer disabled:opacity-50"
                              >
                                <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {copyingInviteSectionId === sec.id ? 'Copying...' : 'Copy Link'}
                                </span>
                              </button>
                            )}
                            {renderEditDeleteButtons(
                              () => openEditSection(sec),
                              () =>
                                setDeleteTarget({
                                  type: 'section',
                                  id: sec.id,
                                  name: sec.name,
                                  code: sec.code,
                                }),
                              sec.name
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* LEVEL 2: MACHINES INSIDE SELECTED SECTION */}
          {selectedSectionId && !selectedMachineId && !selectedSparePartId && (
            <div className="space-y-4">
              {activeSection && (
                <div className={`${getCategoryVisualSpec('section').cardClass} overflow-hidden`}>
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <AssetCategorySymbol category="section" size="header" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="font-sans text-[20px] font-normal leading-snug text-[var(--text-heading)] truncate">
                          {activeSection.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                          <span>
                            Code:{' '}
                            <span className="font-mono-tech font-normal text-[var(--accent-text)]">
                              {activeSection.code}
                            </span>
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span>
                            Zone:{' '}
                            <span className="font-normal text-[var(--text-primary)]">
                              {activeSection.floorZone || '—'}
                            </span>
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span>
                            Incharge:{' '}
                            <span className="font-normal text-[var(--text-primary)]">
                              {activeSection.supervisor || '—'}
                            </span>
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono-tech tabular-nums">
                            {sectionMachines.length} Assets
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="text-[var(--ok)] font-semibold">
                            {activeSection.status}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                  {!isReadOnlyView && (
                    <div className="px-4 py-2 bg-[var(--surface-elevated)] border-t border-[var(--text-muted)]/20 flex flex-wrap items-center justify-end gap-1.5">
                      {hasAdminPrivilege && onCopySectionInviteLink && (
                        <button
                          type="button"
                          disabled={copyingInviteSectionId === activeSection.id}
                          onClick={() => void handleCopyInviteForSection(activeSection)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--accent-color)]/40 bg-[var(--accent-soft)] hover:opacity-85 text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {copyingInviteSectionId === activeSection.id
                              ? 'Copying...'
                              : 'Copy Link'}
                          </span>
                        </button>
                      )}
                      {renderEditDeleteButtons(
                        () => openEditSection(activeSection),
                        () =>
                          setDeleteTarget({
                            type: 'section',
                            id: activeSection.id,
                            name: activeSection.name,
                            code: activeSection.code,
                          }),
                        activeSection.name
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Filter by asset type"
                  className="inline-flex items-center p-1 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)]"
                >
                  {(
                    [
                      { id: 'all', label: 'All', count: sectionAllMachines.length },
                      {
                        id: 'Machine',
                        label: 'Machines',
                        count: sectionAllMachines.filter(
                          (m) => sanitizeAssetType(m.assetType) === 'Machine'
                        ).length,
                      },
                      {
                        id: 'Engine',
                        label: 'Engines',
                        count: sectionAllMachines.filter(
                          (m) => sanitizeAssetType(m.assetType) === 'Engine'
                        ).length,
                      },
                    ] as const
                  ).map((tab) => {
                    const active = assetTypeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setAssetTypeFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[4px] text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-color)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className="font-mono-tech tabular-nums text-xs opacity-80">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {sectionMachines.length === 0 ? (
                <div className="cmms-card">
                  <EmptyState
                    icon={<Cpu className="w-6 h-6" />}
                    title={
                      assetTypeFilter === 'Engine'
                        ? 'No Engines in This Section'
                        : 'No Machines or Engines in This Section'
                    }
                    description="Register a Machine or Engine to this section folder to track running hours, components, maintenance counters, and spare parts."
                    actionLabel={isReadOnlyView ? undefined : 'Add Machine / Engine'}
                    onAction={isReadOnlyView ? undefined : () => openCreateModal('machine')}
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {sectionMachines.map((m) => {
                    const assetType = sanitizeAssetType(m.assetType);
                    const machCategory = getCategoryFromAssetType(assetType);
                    const machSpec = getCategoryVisualSpec(machCategory);

                    return (
                      <div key={m.id} className={`${machSpec.cardClass} overflow-hidden`}>
                        {/* Slim rectangular name-only card */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setSelectedMachineId(m.id);
                            setSelectedComponentId(null);
                            setSelectedSparePartId(null);
                            setExpandedMachines((p) => ({ ...p, [m.id]: true }));
                            setMachineFolderTab('components');
                            setSearchQuery('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedMachineId(m.id);
                              setSelectedComponentId(null);
                              setSelectedSparePartId(null);
                              setExpandedMachines((p) => ({ ...p, [m.id]: true }));
                              setMachineFolderTab('components');
                              setSearchQuery('');
                            }
                          }}
                          className={`px-3.5 py-2.5 ${machSpec.rowHoverClass} transition-colors group cursor-pointer flex items-center justify-between gap-3`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <AssetCategorySymbol
                              category={machCategory}
                              size="row"
                            />
                            <div className={`text-[15px] font-normal text-[var(--text-heading)] ${machSpec.groupHoverInkClass} transition-colors truncate`}>
                              {m.name}
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 ${machSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`} />
                        </div>

                        {/* Tidy action bar directly beneath the name card */}
                        {!isReadOnlyView && (
                          <div
                            className={`px-3.5 py-1.5 ${machSpec.actionBarClass} flex flex-wrap items-center justify-end gap-1.5`}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOcrTargetMachineId(m.id);
                              }}
                              title={`OCR Scan parts for ${m.name}`}
                              aria-label={`OCR Scan ${m.name}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--accent-color)]/40 bg-[var(--accent-soft)] hover:opacity-85 text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-opacity cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>OCR</span>
                            </button>
                            {onDuplicateMachine && editableSections.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDuplicateMachine(m);
                                }}
                                title={`Duplicate ${m.name}`}
                                aria-label={`Duplicate ${m.name}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] text-[var(--text-primary)] hover:text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Copy</span>
                              </button>
                            )}
                            {renderEditDeleteButtons(
                              () => openEditMachine(m),
                              () =>
                                setDeleteTarget({
                                  type: 'machine',
                                  id: m.id,
                                  name: m.name,
                                  code: m.code,
                                }),
                              m.name
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* LEVEL 3: MACHINE DETAIL HUB + LIFETIME HOURS VS MAINTENANCE COUNTERS */}
          {selectedMachineId && !selectedComponentId && !selectedSparePartId && activeMachine && (() => {
            const effectiveActiveHr = getEffectiveMachineRunningHours(activeMachine, nowMs);
            const isToggling = togglingStatusId === activeMachine.id;
            const isRunning = activeMachine.status === 'Running';

            const activeMachinePms = data.preventiveSchedules.filter(
              (p) => p.machineId === activeMachine.id
            );
            const machineSection = activeMachine ? data.sections.find((s) => s.id === activeMachine.sectionId) : null;
            const assetLabel = sanitizeAssetType(activeMachine.assetType);

            const renderMaintenanceCountersPanel = (compactEmpty: boolean) => (
              <section
                aria-label="Maintenance Counters"
                className="cmms-card overflow-hidden bg-[var(--bg-surface)]"
              >
                <div className="px-4 py-3.5 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-secondary)]/50">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[var(--accent-text)]">
                        MAINTENANCE COUNTERS
                      </span>
                      <span className="font-mono-tech text-xs tabular-nums text-[var(--text-secondary)]">
                        ({activeMachinePms.length})
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      Service countdown intervals reset upon completion without altering cumulative Lifetime Running Hours.
                    </p>
                  </div>
                  {!isReadOnlyView && (
                    <button
                      type="button"
                      onClick={() => openAddScheduleModal(activeMachine)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-medium min-h-[44px] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Add Counter</span>
                    </button>
                  )}
                </div>

                {isPlantAdminOrDeptHead && activeMachine && (
                  <div className="px-4 py-2 bg-[var(--surface-elevated)] border-b border-[var(--border-color)] text-xs flex items-center gap-2">
                    <span className="font-semibold text-[var(--accent-text)]">Linkup Source:</span>
                    <span className="text-[var(--text-primary)] font-mono-tech">
                      {machineSection ? `${machineSection.name} (${machineSection.code})` : 'Unassigned Plant'} &gt; {activeMachine.name} ({activeMachine.code})
                    </span>
                  </div>
                )}

                {activeMachinePms.length === 0 ? (
                  compactEmpty ? (
                    <div className="px-4 py-4 text-xs text-[var(--text-secondary)]">
                      No maintenance counters configured for this {assetLabel.toLowerCase()} yet.
                    </div>
                  ) : (
                    <EmptyState
                      icon={<CalendarClock className="w-6 h-6" />}
                      title="No Maintenance Counters Configured"
                      description="Add Maintenance Counters with any interval (e.g. 2,000h / 10,000h) and mid-cycle Due Time to track live countdowns and negative overdue hours."
                      actionLabel={isReadOnlyView ? undefined : 'Add Counter'}
                      onAction={isReadOnlyView ? undefined : () => openAddScheduleModal(activeMachine)}
                    />
                  )
                ) : (
                  <div className="divide-y divide-[var(--border-color)]">
                    {activeMachinePms.map((pm, idx) => {
                      const status = computeRunningHourPmStatus(pm, effectiveActiveHr);
                      const isOverdue = status.state === 'overdue';
                      const isDueSoon = status.state === 'due_soon';
                      const pctElapsed = Math.min(
                        100,
                        Math.max(
                          0,
                          ((status.intervalHours - status.remainingHours) /
                            Math.max(1, status.intervalHours)) *
                            100
                        )
                      );
                      const counterBadgeText = pm.counterNumber
                        ? `Counter ${pm.counterNumber}`
                        : pm.scheduleCode || `Counter ${idx + 1}`;

                      return (
                        <div
                          key={pm.id}
                          style={
                            isOverdue
                              ? { backgroundColor: 'var(--row-discontinued-bg)' }
                              : undefined
                          }
                          className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 transition-colors"
                        >
                          <div className="space-y-2 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono-tech font-semibold tabular-nums text-[var(--accent-text)]">
                                {counterBadgeText}
                              </span>
                              <span aria-hidden="true" className="text-[var(--text-muted)]">
                                &middot;
                              </span>
                              <span className="font-mono-tech tabular-nums text-[var(--text-secondary)]">
                                Interval: {status.intervalHours.toLocaleString()} hr
                              </span>
                              <span aria-hidden="true" className="text-[var(--text-muted)]">
                                &middot;
                              </span>
                              <span
                                className="font-mono-tech font-semibold tabular-nums"
                                style={{
                                  color: isRunning
                                    ? 'var(--status-success)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                {isRunning
                                  ? 'Counting'
                                  : `Paused (${activeMachine.status || 'Stopped'})`}
                              </span>
                              <StatusBadge
                                tone={isOverdue ? 'critical' : isDueSoon ? 'warning' : 'success'}
                              >
                                {isOverdue ? 'OVERDUE' : isDueSoon ? 'DUE <50H' : 'ON SCHEDULE'}
                              </StatusBadge>
                            </div>

                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <div className="text-[13px] font-medium text-[var(--text-heading)]">
                                {pm.title}
                              </div>
                              <div
                                className={`inline-flex items-center gap-1 font-mono-tech text-[15px] font-semibold tabular-nums ${
                                  isOverdue
                                    ? 'text-[var(--status-critical)]'
                                    : isDueSoon
                                    ? 'text-[var(--status-warning)]'
                                    : 'text-[var(--text-heading)]'
                                }`}
                              >
                                {isOverdue && <ArrowUp className="w-4 h-4 shrink-0" aria-hidden="true" />}
                                <span>
                                  {status.remainingHours < 0
                                    ? `${formatRunningHours(status.remainingHours, 1)} hr`
                                    : `${formatRunningHours(status.remainingHours, 1)} hr left`}
                                </span>
                              </div>
                            </div>

                            {/* Thin 4px progress bar */}
                            <div
                              className="w-full h-[4px] bg-[var(--bg-secondary)] border border-[var(--border-color)] overflow-hidden"
                              role="progressbar"
                              aria-valuenow={Math.round(pctElapsed)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`${pm.title} interval progress`}
                            >
                              <div
                                className="h-full transition-all"
                                style={{
                                  width: `${pctElapsed}%`,
                                  backgroundColor: isOverdue
                                    ? 'var(--status-critical)'
                                    : isDueSoon
                                    ? 'var(--status-warning)'
                                    : 'var(--status-success)',
                                }}
                              />
                            </div>

                            {(pm.workDescription || pm.notes) && (
                              <div className="text-xs text-[var(--text-secondary)]">
                                {pm.workDescription || pm.notes}
                              </div>
                            )}

                            <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech tabular-nums">
                              <span>
                                Target @ {formatRunningHours(status.nextDueRunningHr, 1)} hr
                              </span>
                              {pm.lastCompletedRunningHr !== undefined && (
                                <span>
                                  Last Done @ {formatRunningHours(pm.lastCompletedRunningHr, 1)} hr
                                </span>
                              )}
                              {pm.assignedEngineer && <span>Eng: {pm.assignedEngineer}</span>}
                            </div>
                          </div>

                          {!isReadOnlyView && (
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => openCompletePmModal(pm)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[#15803D] hover:bg-[#166534] text-white text-xs font-medium min-h-[44px] whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Complete &amp; Reset</span>
                              </button>
                              {renderEditDeleteButtons(
                                () => openEditScheduleModal(pm),
                                () =>
                                  setDeleteTarget({
                                    type: 'schedule',
                                    id: pm.id,
                                    name: pm.title,
                                    code: counterBadgeText,
                                  }),
                                pm.title
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );

            return (
            <div className="space-y-6">
              {/* Machine Header + Physical Running/Stopped Rocker + Lifetime Running Hours */}
              <div className={`${getCategoryVisualSpec(getCategoryFromAssetType(activeMachine.assetType)).cardClass} p-5 sm:p-6`}>
                <div className="grid grid-cols-1 xl:grid-cols-[1fr_330px] gap-6 items-start">
                  <div className="space-y-3.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-mono-tech font-medium ${getCategoryVisualSpec(getCategoryFromAssetType(activeMachine.assetType)).inkClass}`}>
                        {activeMachine.code}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">&middot;</span>
                      <span
                        className={`font-semibold ${
                          activeMachine.criticality === 'Critical'
                            ? 'text-[var(--critical)]'
                            : activeMachine.criticality === 'High'
                            ? 'text-[var(--warning)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {activeMachine.criticality || 'Standard'}
                      </span>
                    </div>

                    <div className="flex items-start gap-3.5">
                      <AssetCategorySymbol
                        category={getCategoryFromAssetType(activeMachine.assetType)}
                        size="header"
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="font-sans text-[20px] font-normal leading-snug text-[var(--text-heading)]">
                          {activeMachine.name}
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 font-mono-tech tabular-nums">
                          {activeMachine.manufacturer || 'OEM'} &middot; Model {activeMachine.modelNumber || '—'} &middot; S/N {activeMachine.serialNumber || '—'}
                        </p>
                      </div>
                    </div>

                    {/* Tidy action bar placed beneath the machine name card */}
                    {(!isReadOnlyView || (onDuplicateMachine && editableSections.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--text-muted)]/20">
                        {!isReadOnlyView && (
                          <button
                            type="button"
                            onClick={() => setOcrTargetMachineId(activeMachine.id)}
                            title={`Scan nameplate or parts for ${activeMachine.name}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--accent-color)]/40 bg-[var(--accent-soft)] hover:opacity-85 text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap cursor-pointer transition-opacity"
                          >
                            <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>OCR Scan</span>
                          </button>
                        )}
                        {onDuplicateMachine && editableSections.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openDuplicateMachine(activeMachine)}
                            title={`Duplicate ${activeMachine.name}`}
                            aria-label={`Duplicate ${activeMachine.name}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] text-[var(--text-primary)] hover:text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap cursor-pointer transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Copy</span>
                          </button>
                        )}
                        {!isReadOnlyView &&
                          renderEditDeleteButtons(
                            () => openEditMachine(activeMachine),
                            () =>
                              setDeleteTarget({
                                type: 'machine',
                                id: activeMachine.id,
                                name: activeMachine.name,
                                code: activeMachine.code,
                              }),
                            activeMachine.name
                          )}
                      </div>
                    )}

                    {/* Physical Operating Rocker Switch */}
                    {onToggleMachineStatus && !isReadOnlyView && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isRunning}
                          aria-label={`Toggle ${activeMachine.name} Running or Stopped`}
                          disabled={isToggling}
                          onClick={() =>
                            handleToggleMachineRunStop(
                              activeMachine,
                              isRunning ? 'Stopped' : 'Running'
                            )
                          }
                          className="inline-flex items-center gap-3 px-3 py-1.5 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] min-h-[44px] cursor-pointer transition-colors disabled:opacity-60"
                        >
                          <span
                            className={`relative inline-flex items-center w-14 h-7 rounded-[4px] border border-[var(--border-color)] p-0.5 transition-colors ${
                              isRunning ? 'bg-[#15803D]' : 'bg-[var(--bg-primary)]'
                            }`}
                            aria-hidden="true"
                          >
                            <span
                              className={`inline-block w-5 h-5 rounded-[3px] bg-white border border-black/20 transition-transform ${
                                isRunning ? 'translate-x-7' : 'translate-x-0'
                              }`}
                            />
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                            {isRunning ? (
                              <>
                                <Play className="w-3.5 h-3.5 text-[var(--status-success)]" aria-hidden="true" />
                                <span className="text-[var(--status-success)]">RUNNING</span>
                              </>
                            ) : (
                              <>
                                <Pause className="w-3.5 h-3.5 text-[var(--status-warning)]" aria-hidden="true" />
                                <span className="text-[var(--status-warning)]">STOPPED</span>
                              </>
                            )}
                          </span>
                        </button>

                        {isRunning && (
                          <div className="inline-flex items-center gap-2 px-3 py-2 rounded-[6px] border border-[var(--border-color)] bg-[var(--surface-elevated)] font-mono-tech text-xs tabular-nums">
                            <span className="w-2 h-2 rounded-[2px] bg-[var(--status-success)]" aria-hidden="true" />
                            <span className="text-[var(--text-secondary)]">Session Timer:</span>
                            <LiveElapsedTimer lastStartedAt={activeMachine.lastStartedAt} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Visually Distinct Block 1: Cumulative Lifetime Running Hours */}
                  <div className="p-4 rounded-[6px] bg-[var(--surface-elevated)] border border-[var(--border-color)] flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text-heading)]">
                          LIFETIME RUNNING HOURS
                        </span>
                        <span className="text-xs font-mono-tech text-[var(--text-muted)]">
                          NON-RESETTABLE
                        </span>
                      </div>
                      <div
                        className="font-mono-tech font-semibold tabular-nums text-[var(--text-heading)] leading-none pt-1"
                        style={{ fontSize: 'var(--text-counter)' }}
                      >
                        {formatRunningHours(effectiveActiveHr, 1)} <span className="text-[13px] font-medium text-[var(--text-muted)]">hr</span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        Cumulative lifetime meter — never resets after maintenance.
                      </p>
                    </div>
                    {!isReadOnlyView && (
                      <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-color)]">
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          value={runningHrInput}
                          onChange={(e) => setRunningHrInput(e.target.value)}
                          aria-label="Adjust cumulative lifetime running hours"
                          className="w-28 cmms-input px-2.5 py-1.5 text-xs font-mono-tech tabular-nums min-h-[40px]"
                        />
                        <button
                          type="button"
                          disabled={savingRunningHr}
                          onClick={handleSaveRunningHours}
                          className="px-3.5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[40px] whitespace-nowrap cursor-pointer"
                        >
                          {savingRunningHr ? 'Saving...' : 'Sync Meter'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Visually Distinct Block 2: Maintenance Counters */}
              {renderMaintenanceCountersPanel(true)}

              {/* Machine Detail Tabs: Hairline Underline Tabs */}
              <div
                role="tablist"
                aria-label="Machine detail sections"
                className="flex items-center gap-6 border-b border-[var(--border-color)] overflow-x-auto no-scrollbar"
              >
                {[
                  {
                    id: 'components',
                    label: 'Components',
                    count: machineComponents.length,
                    icon: Settings2,
                  },
                  {
                    id: 'spares',
                    label: 'Spare Parts',
                    count: machineSpareParts.length,
                    icon: Boxes,
                  },
                  {
                    id: 'history',
                    label: 'Log Book',
                    count: data.machineHistory.filter((h) => h.machineId === activeMachine.id)
                      .length,
                    icon: BookOpen,
                  },
                  {
                    id: 'breakdowns',
                    label: 'Breakdown Logs',
                    count: data.breakdownLogs.filter((b) => b.machineId === activeMachine.id)
                      .length,
                    icon: Flame,
                  },
                  {
                    id: 'daily',
                    label: 'Daily Checks',
                    count: data.dailyMaintenance.filter((d) => d.machineId === activeMachine.id)
                      .length,
                    icon: ClipboardCheck,
                  },
                  {
                    id: 'docs',
                    label: 'Documents',
                    count: data.documents.filter((d) => d.machineId === activeMachine.id).length,
                    icon: FileText,
                  },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = machineFolderTab === tab.id || (machineFolderTab === 'pm' && tab.id === 'components');
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMachineFolderTab(tab.id as any)}
                      className={`inline-flex items-center gap-1.5 py-2.5 text-[13px] font-medium whitespace-nowrap shrink-0 min-h-[44px] border-b-2 -mb-px transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent-color)] text-[var(--text-primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{tab.label}</span>
                      <span className="font-mono-tech text-xs tabular-nums opacity-75">
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Components List */}
              {(machineFolderTab === 'components' || machineFolderTab === 'pm') && (
                <div className="space-y-4">
                  {machineComponents.length === 0 && unassignedEngineSpareParts.length === 0 ? (
                    <div className="cmms-card">
                      <EmptyState
                        icon={<Settings2 className="w-6 h-6" />}
                        title="No Components Installed"
                        description="Add components installed on this asset to organize spare parts."
                        actionLabel={isReadOnlyView ? undefined : 'Add Component'}
                        onAction={isReadOnlyView ? undefined : () => openCreateModal('component')}
                      />
                    </div>
                  ) : (
                    <>
                      {machineComponents.length > 0 && (
                        <div className="space-y-2.5">
                          {machineComponents.map((cmp, cmpIdx) => {
                            const canReorderCmp =
                              !isReadOnlyView && Boolean(onMoveComponent) && machineComponents.length > 1;
                            const isMovingCmp = movingItemKey === `cmp-${cmp.id}`;

                            const cmpSpec = getCategoryVisualSpec('component');
                            const cmpEffectiveHr = getEffectiveComponentRunningHours(
                              cmp,
                              data.machines,
                              nowMs
                            );
                            const cmpLife = computeComponentLifetimeStatus(cmp, cmpEffectiveHr);

                            return (
                              <div key={cmp.id} className={`${cmpSpec.cardClass} overflow-hidden`}>
                                {/* Slim rectangular name-only card */}
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => {
                                    setSelectedComponentId(cmp.id);
                                    setSelectedSparePartId(null);
                                    setExpandedComponents((p) => ({ ...p, [cmp.id]: true }));
                                    setSearchQuery('');
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      setSelectedComponentId(cmp.id);
                                      setSelectedSparePartId(null);
                                      setExpandedComponents((p) => ({ ...p, [cmp.id]: true }));
                                      setSearchQuery('');
                                    }
                                  }}
                                  className={`px-3.5 py-2.5 ${cmpSpec.rowHoverClass} group transition-colors cursor-pointer flex items-center justify-between gap-3`}
                                >
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <AssetCategorySymbol category="component" size="row" />
                                    <div className={`text-[15px] font-normal text-[var(--text-heading)] ${cmpSpec.groupHoverInkClass} transition-colors truncate`}>
                                      {cmp.name}
                                    </div>
                                  </div>
                                  <ChevronRight className={`w-4 h-4 ${cmpSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`} />
                                </div>

                                <div
                                  className={`px-3.5 py-1.5 ${cmpSpec.actionBarClass} flex flex-wrap items-center justify-between gap-2`}
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => e.stopPropagation()}
                                >
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tech text-xs tabular-nums text-[var(--text-muted)]">
                                    <span className="text-[var(--text-primary)] font-medium">
                                      {formatRunningHours(cmpEffectiveHr, 1)}
                                      {cmpLife.lifetimeHours > 0
                                        ? ` / ${formatRunningHours(cmpLife.lifetimeHours, 0)} hr`
                                        : ' hr'}
                                    </span>
                                    <span aria-hidden="true">&middot;</span>
                                    <span
                                      className="font-semibold"
                                      style={{
                                        color: isRunning
                                          ? 'var(--status-success)'
                                          : 'var(--text-muted)',
                                      }}
                                    >
                                      {isRunning
                                        ? 'Counting'
                                        : `Paused (${activeMachine.status || 'Stopped'})`}
                                    </span>
                                    {cmpLife.state === 'overdue' && (
                                      <>
                                        <span aria-hidden="true">&middot;</span>
                                        <span className="font-semibold text-[var(--status-critical)]">
                                          OVERDUE
                                        </span>
                                      </>
                                    )}
                                    {cmpLife.state === 'warning' && (
                                      <>
                                        <span aria-hidden="true">&middot;</span>
                                        <span className="font-semibold text-[var(--status-warning)]">
                                          {Math.round(cmpLife.percentUsed)}%
                                        </span>
                                      </>
                                    )}
                                  </div>

                                  {!isReadOnlyView && (
                                    <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                                      {canReorderCmp &&
                                        renderMoveButtons(
                                          cmpIdx > 0,
                                          cmpIdx < machineComponents.length - 1,
                                          () => void handleMoveComponent(cmp.id, 'up'),
                                          () => void handleMoveComponent(cmp.id, 'down'),
                                          cmp.name,
                                          isMovingCmp
                                        )}
                                      {renderEditDeleteButtons(
                                        () => openEditComponent(cmp),
                                        () =>
                                          setDeleteTarget({
                                            type: 'component',
                                            id: cmp.id,
                                            name: cmp.name,
                                            code: cmp.code,
                                          }),
                                        cmp.name
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {unassignedEngineSpareParts.length > 0 && (
                        <div className="cmms-card overflow-hidden">
                          <div className="px-4 py-3 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h4 className="font-sans text-[13px] font-medium text-[var(--text-heading)]">
                                {sanitizeAssetType(activeMachine.assetType)}-Linked Parts ({unassignedEngineSpareParts.length})
                              </h4>
                              <p className="text-xs text-[var(--text-secondary)]">
                                Parts connected to {activeMachine.name} not yet assigned to a Component.
                              </p>
                            </div>
                            {!isReadOnlyView && (
                              <button
                                type="button"
                                onClick={() => openCreateModal('component')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] border border-[var(--border-color)] text-xs font-medium text-[var(--text-primary)] min-h-[38px] cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Add Component</span>
                              </button>
                            )}
                          </div>

                          {quickLinkError && (
                            <div className="mx-4 mt-3 p-2.5 rounded-[6px] cmms-badge-critical text-xs font-medium">
                              {quickLinkError}
                            </div>
                          )}

                          <div className="p-3 space-y-2.5">
                            {unassignedEngineSpareParts.map((sp, spIdx) => {
                              const defaultTarget = allActiveMachineComponents[0]
                                ? String(allActiveMachineComponents[0].id)
                                : '__NEW__';
                              const draft = quickLinkDrafts[sp.id] || {
                                target: defaultTarget,
                                newName: '',
                                newQty: 1,
                              };
                              const isLinking = quickLinkingPartId === sp.id;
                              const canReorderUnassigned =
                                !isReadOnlyView &&
                                Boolean(onMoveSparePart) &&
                                unassignedEngineSpareParts.length > 1;
                              const isMovingSp = movingItemKey === `sp-${sp.id}`;

                              const partSpec = getCategoryVisualSpec('spare_part');

                              return (
                                <div
                                  key={sp.id}
                                  className={`${partSpec.cardClass} overflow-hidden`}
                                >
                                  {/* Slim rectangular name-only card */}
                                  <div className="px-3.5 py-2.5 flex items-center gap-3 min-w-0">
                                    <AssetCategorySymbol category="spare_part" size="row" />
                                    <div className="text-[15px] font-normal text-[var(--text-heading)] truncate">
                                      {sp.name}
                                    </div>
                                  </div>

                                  {!isReadOnlyView && (
                                    <div className={`px-3.5 py-2 ${partSpec.actionBarClass} flex flex-wrap items-center justify-between gap-2`}>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <select
                                          value={draft.target}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setQuickLinkError(null);
                                            setQuickLinkDrafts((prev) => ({
                                              ...prev,
                                              [sp.id]: { ...draft, target: val },
                                            }));
                                          }}
                                          aria-label={`Assign ${sp.name} to component`}
                                          className="cmms-input text-xs py-1 px-2.5 min-h-[34px] w-48 cursor-pointer"
                                        >
                                          {allActiveMachineComponents.map((c) => (
                                            <option key={c.id} value={String(c.id)}>
                                              {c.code} — {c.name}
                                            </option>
                                          ))}
                                          <option value="__NEW__">+ Type New Component Name</option>
                                        </select>

                                        {draft.target === '__NEW__' && (
                                          <>
                                            <input
                                              value={draft.newName}
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                setQuickLinkError(null);
                                                setQuickLinkDrafts((prev) => ({
                                                  ...prev,
                                                  [sp.id]: { ...draft, newName: val },
                                                }));
                                              }}
                                              placeholder="Type component name *"
                                              className="cmms-input text-xs py-1 px-2.5 min-h-[34px] w-44"
                                            />
                                            <input
                                              type="number"
                                              min={0}
                                              value={draft.newQty}
                                              onChange={(e) => {
                                                const val = Math.max(0, Number(e.target.value) || 0);
                                                setQuickLinkDrafts((prev) => ({
                                                  ...prev,
                                                  [sp.id]: { ...draft, newQty: val },
                                                }));
                                              }}
                                              title="Component Quantity"
                                              className="cmms-input font-mono-tech tabular-nums text-xs py-1 px-2 min-h-[34px] w-16"
                                            />
                                          </>
                                        )}

                                        <button
                                          type="button"
                                          disabled={isLinking}
                                          onClick={() =>
                                            handleQuickLinkEnginePart(
                                              sp,
                                              activeMachine.id,
                                              allActiveMachineComponents
                                            )
                                          }
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[34px] whitespace-nowrap cursor-pointer"
                                        >
                                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>
                                            {isLinking
                                              ? 'Linking...'
                                              : draft.target === '__NEW__'
                                              ? 'Create & Link'
                                              : 'Link'}
                                          </span>
                                        </button>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                                        {canReorderUnassigned &&
                                          renderMoveButtons(
                                            spIdx > 0,
                                            spIdx < unassignedEngineSpareParts.length - 1,
                                            () =>
                                              void handleMoveSparePart(sp.id, 'up', {
                                                scope: 'unassigned',
                                                machineId: activeMachine.id,
                                              }),
                                            () =>
                                              void handleMoveSparePart(sp.id, 'down', {
                                                scope: 'unassigned',
                                                machineId: activeMachine.id,
                                              }),
                                            sp.name,
                                            isMovingSp
                                          )}

                                        {renderEditDeleteButtons(
                                          () => openEditSparePart(sp),
                                          () =>
                                            setDeleteTarget({
                                              type: 'spare_part',
                                              id: sp.id,
                                              name: sp.name,
                                              code: sp.partNumber,
                                            }),
                                          sp.name
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Machine Spare Parts Tab */}
              {machineFolderTab === 'spares' && (
                <div>
                  {machineSpareParts.length === 0 ? (
                    <div className="cmms-card overflow-hidden">
                      <EmptyState
                        icon={<Boxes className="w-6 h-6" />}
                        title="No Spare Parts Linked to This Machine"
                        description="Add spare parts compatible with this machine or drill into a component to attach parts."
                        actionLabel={isReadOnlyView ? undefined : 'Add Spare Part'}
                        onAction={isReadOnlyView ? undefined : () => openCreateModal('spare_part')}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {machineSpareParts.map((sp, spIdx) => {
                        const canReorderSp =
                          !isReadOnlyView && Boolean(onMoveSparePart) && machineSpareParts.length > 1;
                        const isMovingSp = movingItemKey === `sp-${sp.id}`;
                        const partSpec = getCategoryVisualSpec('spare_part');
                        const spEffectiveHr = getEffectiveSparePartRunningHours(
                          sp,
                          data.machines,
                          data.components,
                          nowMs
                        );
                        const spLife = computeSparePartLifetimeStatus(sp, spEffectiveHr);
                        return (
                          <div key={sp.id} className={`${partSpec.cardClass} overflow-hidden`}>
                            {/* Slim rectangular name-only card */}
                            <button
                              type="button"
                              onClick={() => {
                                if (sp.componentId) setSelectedComponentId(sp.componentId);
                                setSelectedSparePartId(sp.id);
                              }}
                              className={`w-full px-3.5 py-2.5 ${partSpec.rowHoverClass} group transition-colors cursor-pointer flex items-center justify-between gap-3 text-left`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <AssetCategorySymbol category="spare_part" size="row" />
                                <span className={`text-[15px] font-normal text-[var(--text-heading)] ${partSpec.groupHoverInkClass} transition-colors truncate block`}>
                                  {sp.name}
                                </span>
                              </div>
                              <ChevronRight className={`w-4 h-4 ${partSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`} aria-hidden="true" />
                            </button>

                            <div className={`px-3.5 py-1.5 ${partSpec.actionBarClass} flex flex-wrap items-center justify-between gap-2`}>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tech text-xs tabular-nums text-[var(--text-muted)]">
                                <span className="text-[var(--text-primary)] font-medium">
                                  {formatRunningHours(spEffectiveHr, 1)}
                                  {spLife.lifetimeHours > 0
                                    ? ` / ${formatRunningHours(spLife.lifetimeHours, 0)} hr`
                                    : ' hr'}
                                </span>
                                <span aria-hidden="true">&middot;</span>
                                <span
                                  className="font-semibold"
                                  style={{
                                    color: isRunning
                                      ? 'var(--status-success)'
                                      : 'var(--text-muted)',
                                  }}
                                >
                                  {isRunning
                                    ? 'Counting'
                                    : `Paused (${activeMachine.status || 'Stopped'})`}
                                </span>
                                {spLife.state === 'overdue' && (
                                  <>
                                    <span aria-hidden="true">&middot;</span>
                                    <span className="font-semibold text-[var(--status-critical)]">
                                      OVERDUE
                                    </span>
                                  </>
                                )}
                                {spLife.state === 'warning' && (
                                  <>
                                    <span aria-hidden="true">&middot;</span>
                                    <span className="font-semibold text-[var(--status-warning)]">
                                      {Math.round(spLife.percentUsed)}%
                                    </span>
                                  </>
                                )}
                              </div>

                              {!isReadOnlyView && (
                                <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                                  {canReorderSp &&
                                    renderMoveButtons(
                                      spIdx > 0,
                                      spIdx < machineSpareParts.length - 1,
                                      () =>
                                        void handleMoveSparePart(sp.id, 'up', {
                                          scope: 'machine',
                                          machineId: activeMachine.id,
                                        }),
                                      () =>
                                        void handleMoveSparePart(sp.id, 'down', {
                                          scope: 'machine',
                                          machineId: activeMachine.id,
                                        }),
                                      sp.name,
                                      isMovingSp
                                    )}
                                  {renderEditDeleteButtons(
                                    () => openEditSparePart(sp),
                                    () =>
                                      setDeleteTarget({
                                        type: 'spare_part',
                                        id: sp.id,
                                        name: sp.name,
                                        code: sp.partNumber,
                                      }),
                                    sp.name
                                  )}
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

              {machineFolderTab === 'breakdowns' && (
                <div className="cmms-card overflow-hidden">
                  {(() => {
                    const logs = data.breakdownLogs.filter(
                      (b) => b.machineId === activeMachine.id
                    );
                    if (logs.length === 0) {
                      return (
                        <EmptyState
                          icon={<CheckCircle2 className="w-6 h-6 text-[var(--status-success)]" />}
                          title="No Breakdown Logs for This Machine"
                          description="No unexpected breakdowns recorded for this machine."
                          actionLabel={onNavigate ? 'Open Maintenance' : undefined}
                          onAction={onNavigate ? () => onNavigate('maintenance') : undefined}
                        />
                      );
                    }
                    return (
                      <div className="divide-y divide-[var(--border-color)]">
                        {logs.map((bd) => (
                          <div
                            key={bd.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono-tech text-xs font-medium text-[var(--accent-text)]">
                                  {bd.ticketCode}
                                </span>
                                <StatusBadge
                                  tone={bd.severity === 'Critical' ? 'critical' : 'warning'}
                                >
                                  {bd.severity}
                                </StatusBadge>
                                <StatusBadge
                                  tone={bd.status === 'Resolved' ? 'success' : 'critical'}
                                >
                                  {bd.status}
                                </StatusBadge>
                              </div>
                              <div className="text-[13px] font-medium text-[var(--text-primary)] mt-1">
                                {bd.failureMode}
                              </div>
                              {bd.workDescription && (
                                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                                  Work: {bd.workDescription}
                                </div>
                              )}
                              {bd.actionTaken && (
                                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                                  Action: {bd.actionTaken}
                                </div>
                              )}
                            </div>
                            <div className="text-right text-xs font-mono-tech tabular-nums text-[var(--text-secondary)]">
                              <div>{bd.downtimeMinutes} min downtime</div>
                              <div>Tech: {bd.assignedTechnician || 'Unassigned'}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}

              {machineFolderTab === 'daily' && (
                <div className="cmms-card overflow-hidden">
                  {(() => {
                    const checks = data.dailyMaintenance.filter(
                      (d) => d.machineId === activeMachine.id
                    );
                    if (checks.length === 0) {
                      return (
                        <EmptyState
                          icon={<ClipboardCheck className="w-6 h-6" />}
                          title="No Daily Inspection Checks"
                          description="Daily shift inspections for this machine will appear here."
                          actionLabel={onNavigate ? 'Record Daily Check' : undefined}
                          onAction={onNavigate ? () => onNavigate('maintenance') : undefined}
                        />
                      );
                    }
                    return (
                      <div className="divide-y divide-[var(--border-color)]">
                        {checks.map((dm) => (
                          <div
                            key={dm.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div>
                              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                                {dm.checklistTitle}
                              </div>
                              {dm.workDescription && (
                                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                                  Work: {dm.workDescription}
                                </div>
                              )}
                              <div className="text-xs text-[var(--text-secondary)]">
                                {dm.shift} &middot; Operator: {dm.operatorName || '—'}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-mono-tech text-xs text-[var(--accent-text)]">
                                {dm.pressureBar || '—'} bar &middot; {dm.temperatureCelsius || '—'}°C
                              </span>
                              <StatusBadge tone={dm.status === 'Completed' ? 'success' : 'warning'}>
                                {dm.status}
                              </StatusBadge>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}

              {machineFolderTab === 'history' && (
                <MaintenanceLogBook
                  machine={activeMachine}
                  effectiveRunningHours={effectiveActiveHr}
                  entries={data.machineHistory.filter((h) => h.machineId === activeMachine.id)}
                  companyName={companyName}
                  companyCode={companyCode}
                  defaultTechnician={currentUser?.displayName || currentUser?.email || ''}
                  isReadOnly={isReadOnlyView}
                  onCreateEntry={onCreateHistoryEntry}
                  onUpdateEntry={onUpdateHistoryEntry}
                  onDeleteEntry={onDeleteHistoryEntry}
                />
              )}

              {machineFolderTab === 'docs' && (
                <div className="cmms-card overflow-hidden">
                  {(() => {
                    const docs = data.documents.filter((d) => d.machineId === activeMachine.id);
                    if (docs.length === 0) {
                      return (
                        <EmptyState
                          icon={<FileText className="w-6 h-6" />}
                          title="No Manuals or Schematics Linked"
                          description="Upload or register OEM manuals and electrical schematics in Documents."
                          actionLabel={onNavigate ? 'Open Documents' : undefined}
                          onAction={onNavigate ? () => onNavigate('documents') : undefined}
                        />
                      );
                    }
                    return (
                      <div className="divide-y divide-[var(--border-color)]">
                        {docs.map((doc) => (
                          <div
                            key={doc.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-mono-tech text-xs font-medium text-[var(--accent-text)]">
                                {doc.docCode} &middot; {doc.category} &middot; {doc.version}
                              </div>
                              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                                {doc.title}
                              </div>
                            </div>
                            <span className="font-mono-tech text-xs text-[var(--text-secondary)]">
                              {doc.fileFormat} &middot; {(doc.fileSizeKb / 1024).toFixed(1)} MB
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
            );
          })()}

          {/* LEVEL 4: COMPONENT DETAIL & SPARE PARTS */}
          {selectedComponentId && !selectedSparePartId && activeComponent && (() => {
            const activeCmpEffectiveHr = getEffectiveComponentRunningHours(
              activeComponent,
              data.machines,
              nowMs
            );
            const activeCmpLife = computeComponentLifetimeStatus(
              activeComponent,
              activeCmpEffectiveHr
            );
            const activeCmpMachine = data.machines.find((m) => m.id === activeComponent.machineId);
            const isCmpParentRunning = activeCmpMachine?.status === 'Running';
            return (
            <div className="space-y-4">
              <div
                className={`${getCategoryVisualSpec('component').cardClass} p-5 space-y-3 ${
                  activeCmpLife.state === 'overdue'
                    ? 'border-[var(--critical)]'
                    : activeCmpLife.state === 'warning'
                    ? 'border-[var(--warning)]'
                    : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <AssetCategorySymbol category="component" size="header" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-mono-tech text-xs font-medium ${getCategoryVisualSpec('component').inkClass}`}>
                          {activeComponent.code}
                        </span>
                      </div>
                      <h3 className="font-sans text-[20px] font-normal leading-snug text-[var(--text-heading)] mt-1">
                        {activeComponent.name}
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {activeComponent.category} &middot; Qty: {activeComponent.quantity ?? 0}
                        {activeComponent.specification ? ` · ${activeComponent.specification}` : ''}
                        {activeComponent.nameplatePartNumber ? ` · NP: ${activeComponent.nameplatePartNumber}` : ''}
                      </p>
                      {!isReadOnlyView && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 mt-2.5 border-t border-[var(--text-muted)]/20">
                          {renderEditDeleteButtons(
                            () => openEditComponent(activeComponent),
                            () =>
                              setDeleteTarget({
                                type: 'component',
                                id: activeComponent.id,
                                name: activeComponent.name,
                                code: activeComponent.code,
                              }),
                            activeComponent.name
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {!isReadOnlyView && (
                    <button
                      type="button"
                      onClick={() => openCreateModal('spare_part')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-medium min-h-[44px] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Add Spare Part</span>
                    </button>
                  )}
                </div>
                {renderComponentLifetimeBlock(activeComponent)}
              </div>

              <div className="cmms-card overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
                  <h4 className="font-sans text-[13px] font-medium text-[var(--text-heading)]">
                    Component Spare Parts ({machineSpareParts.length})
                  </h4>
                </div>
                {machineSpareParts.length === 0 ? (
                  <EmptyState
                    icon={<Boxes className="w-6 h-6" />}
                    title="No Spare Parts Linked to This Component"
                    description="Add spare parts installed inside this component to track Part Number, Specification, and Installed Qty."
                    actionLabel={isReadOnlyView ? undefined : 'Add Spare Part'}
                    onAction={isReadOnlyView ? undefined : () => openCreateModal('spare_part')}
                  />
                ) : (
                  <div className="p-3 space-y-2.5">
                    {machineSpareParts.map((sp, spIdx) => {
                      const canReorderSp =
                        !isReadOnlyView && Boolean(onMoveSparePart) && machineSpareParts.length > 1;
                      const isMovingSp = movingItemKey === `sp-${sp.id}`;
                      const partSpec = getCategoryVisualSpec('spare_part');
                      const spEffectiveHr = getEffectiveSparePartRunningHours(
                        sp,
                        data.machines,
                        data.components,
                        nowMs
                      );
                      const spLife = computeSparePartLifetimeStatus(sp, spEffectiveHr);
                      return (
                        <div
                          key={sp.id}
                          className={`${partSpec.cardClass} overflow-hidden`}
                        >
                          {/* Slim rectangular name-only card */}
                          <button
                            type="button"
                            onClick={() => setSelectedSparePartId(sp.id)}
                            className={`w-full px-3.5 py-2.5 ${partSpec.rowHoverClass} group transition-colors cursor-pointer flex items-center justify-between gap-3 text-left`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <AssetCategorySymbol category="spare_part" size="row" />
                              <span className={`text-[15px] font-normal text-[var(--text-heading)] ${partSpec.groupHoverInkClass} transition-colors truncate block`}>
                                {sp.name}
                              </span>
                            </div>
                            <ChevronRight className={`w-4 h-4 ${partSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`} aria-hidden="true" />
                          </button>

                          <div className={`px-3.5 py-1.5 ${partSpec.actionBarClass} flex flex-wrap items-center justify-between gap-2`}>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tech text-xs tabular-nums text-[var(--text-muted)]">
                              <span className="text-[var(--text-primary)] font-medium">
                                {formatRunningHours(spEffectiveHr, 1)}
                                {spLife.lifetimeHours > 0
                                  ? ` / ${formatRunningHours(spLife.lifetimeHours, 0)} hr`
                                  : ' hr'}
                              </span>
                              <span aria-hidden="true">&middot;</span>
                              <span
                                className="font-semibold"
                                style={{
                                  color: isCmpParentRunning
                                    ? 'var(--status-success)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                {isCmpParentRunning
                                  ? 'Counting'
                                  : `Paused (${activeCmpMachine?.status || 'Stopped'})`}
                              </span>
                              {spLife.state === 'overdue' && (
                                <>
                                  <span aria-hidden="true">&middot;</span>
                                  <span className="font-semibold text-[var(--status-critical)]">
                                    OVERDUE
                                  </span>
                                </>
                              )}
                              {spLife.state === 'warning' && (
                                <>
                                  <span aria-hidden="true">&middot;</span>
                                  <span className="font-semibold text-[var(--status-warning)]">
                                    {Math.round(spLife.percentUsed)}%
                                  </span>
                                </>
                              )}
                            </div>

                            {!isReadOnlyView && (
                              <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                                {canReorderSp &&
                                  renderMoveButtons(
                                    spIdx > 0,
                                    spIdx < machineSpareParts.length - 1,
                                    () =>
                                      void handleMoveSparePart(sp.id, 'up', {
                                        scope: 'component',
                                        componentId: activeComponent.id,
                                      }),
                                    () =>
                                      void handleMoveSparePart(sp.id, 'down', {
                                        scope: 'component',
                                        componentId: activeComponent.id,
                                      }),
                                    sp.name,
                                    isMovingSp
                                  )}
                                {renderEditDeleteButtons(
                                  () => openEditSparePart(sp),
                                  () =>
                                    setDeleteTarget({
                                      type: 'spare_part',
                                      id: sp.id,
                                      name: sp.name,
                                      code: sp.partNumber,
                                    }),
                                  sp.name
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {unassignedEngineSpareParts.length > 0 && (
                <div className="cmms-card overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[var(--border-color)]">
                    <h4 className="font-sans text-[13px] font-medium text-[var(--text-heading)]">
                      Unassigned {activeMachine ? sanitizeAssetType(activeMachine.assetType) : 'Machine'}-Linked Parts ({unassignedEngineSpareParts.length})
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Attach parts already connected to {activeMachine?.name || 'this machine'} directly to {activeComponent.name}.
                    </p>
                  </div>
                  <div className="divide-y divide-[var(--border-color)]">
                    {unassignedEngineSpareParts.map((sp) => {
                      const isLinking = quickLinkingPartId === sp.id;
                      return (
                        <div
                          key={sp.id}
                          className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono-tech font-medium text-[var(--accent-text)]">
                                {sp.partNumber}
                              </span>
                              <span className="font-normal text-[var(--text-primary)]">
                                {sp.name}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                              {sp.specification || sp.category} &middot; Installed:{' '}
                              {sp.installedQty ?? 1} {sp.unit}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isLinking}
                            onClick={async () => {
                              setQuickLinkingPartId(sp.id);
                              try {
                                await onUpdateSparePart(sp.id, {
                                  componentId: activeComponent.id,
                                  machineId: activeComponent.machineId,
                                });
                              } finally {
                                setQuickLinkingPartId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[38px] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{isLinking ? 'Attaching...' : `Attach to ${activeComponent.name}`}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            );
          })()}

          {/* LEVEL 5: SPARE PART DETAIL */}
          {selectedSparePartId && activeSparePart && (() => {
            const spQty = getStockQtyForPart(activeSparePart.id);
            const isLow = spQty <= activeSparePart.minStockLevel;
            const isLinkedToAsset = Boolean(
              activeSparePart.machineId || activeSparePart.componentId
            );
            const linkedAssetMachine = activeSparePart.machineId
              ? data.machines.find((m) => m.id === activeSparePart.machineId)
              : undefined;
            return (
              <div className="space-y-4">
                <div className={`${getCategoryVisualSpec('spare_part').cardClass} p-5 space-y-4`}>
                  <div className="space-y-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <AssetCategorySymbol category="spare_part" size="header" />
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-mono-tech font-medium ${getCategoryVisualSpec('spare_part').inkClass}`}>
                            {activeSparePart.partNumber}
                          </span>
                          {!isLinkedToAsset && (
                            <>
                              <span aria-hidden="true" className="text-[var(--text-muted)]">&middot;</span>
                              <span className={isLow ? 'text-[var(--critical)] font-semibold' : 'text-[var(--ok)] font-semibold'}>
                                Stock: {spQty} {activeSparePart.unit}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="font-sans text-[20px] font-normal leading-snug text-[var(--text-heading)]">
                          {activeSparePart.name}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)] font-mono-tech tabular-nums">
                          {activeSparePart.manufacturer || activeSparePart.category} &middot; Spec:{' '}
                          {activeSparePart.specification || 'Standard'}
                          {!isLinkedToAsset ? ` · Bin ${getBinForPart(activeSparePart.id)}` : ''}
                        </p>
                      </div>
                    </div>
                    {!isReadOnlyView && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--text-muted)]/20">
                        {renderEditDeleteButtons(
                          () => openEditSparePart(activeSparePart),
                          () =>
                            setDeleteTarget({
                              type: 'spare_part',
                              id: activeSparePart.id,
                              name: activeSparePart.name,
                              code: activeSparePart.partNumber,
                            }),
                          activeSparePart.name
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[var(--border-color)]">
                    <div className="p-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-color)]">
                      <div className="text-xs font-medium text-[var(--text-muted)]">
                        Installed Qty
                      </div>
                      <div className="font-mono-tech text-[15px] font-semibold tabular-nums text-[var(--text-heading)] mt-1">
                        {activeSparePart.installedQty ?? 1} {activeSparePart.unit}
                      </div>
                    </div>
                    {isLinkedToAsset ? (
                      <div className="p-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-color)]">
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Installed Into
                        </div>
                        <div className="font-mono-tech text-[13px] font-normal text-[var(--text-heading)] mt-1 truncate">
                          {linkedAssetMachine?.code || 'Assigned Asset'}
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-color)]">
                        <div className="text-xs font-medium text-[var(--text-muted)]">
                          Store Stock / Min
                        </div>
                        <div className="font-mono-tech text-[15px] font-semibold tabular-nums text-[var(--text-heading)] mt-1">
                          {spQty} / {activeSparePart.minStockLevel}
                        </div>
                      </div>
                    )}
                    <div className="p-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-color)]">
                      <div className="text-xs font-medium text-[var(--text-muted)]">
                        Unit Cost / Lead
                      </div>
                      <div className="font-mono-tech text-[15px] font-semibold tabular-nums text-[var(--text-heading)] mt-1">
                        ${activeSparePart.unitCost.toLocaleString()} &middot; {activeSparePart.leadTimeDays}d
                      </div>
                    </div>
                    <div className="p-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-color)]">
                      <div className="text-xs font-medium text-[var(--text-muted)]">
                        Last Replaced
                      </div>
                      <div className="font-mono-tech text-[13px] font-normal tabular-nums text-[var(--text-heading)] mt-1">
                        {activeSparePart.lastReplacedAt || '—'}
                      </div>
                    </div>
                  </div>

                  {renderSparePartLifetimeBlock(activeSparePart)}

                  {activeSparePart.replacementPartNumber && (
                    <div className="p-3 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-surface)] text-xs font-mono-tech">
                      <span className="text-[var(--text-muted)]">Replacement / Alt Ref: </span>
                      <span className="font-normal text-[var(--accent-text)]">
                        {activeSparePart.replacementPartNumber}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

      {/* ===================================================================
          MODE 2: FLAT SEARCHABLE CATALOG INDEX (WITH FULL EDIT & DELETE)
         =================================================================== */}
      {viewMode === 'catalog' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-color)] pb-1">
            <div className="flex items-center gap-6 overflow-x-auto no-scrollbar">
              {[
                { id: 'sections', label: 'Sections', count: data.sections.length, icon: Layers },
                {
                  id: 'machines',
                  label: 'Machines & Engines',
                  count: data.machines.length,
                  icon: Cpu,
                },
                {
                  id: 'components',
                  label: 'Components',
                  count: data.components.length,
                  icon: Settings2,
                },
                {
                  id: 'spare_parts',
                  label: 'Spare Parts',
                  count: data.spareParts.length,
                  icon: Boxes,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = catalogTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCatalogTab(tab.id as any)}
                    className={`inline-flex items-center gap-1.5 py-2.5 text-[13px] font-medium whitespace-nowrap shrink-0 min-h-[44px] border-b-2 -mb-px transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-color)] text-[var(--text-primary)]'
                        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    <span className="font-mono-tech text-xs tabular-nums opacity-75">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-64 pb-2 sm:pb-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search flat index..."
                aria-label="Search flat asset index"
                className="w-full cmms-input pl-8 pr-7 py-1.5 text-xs min-h-[38px]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="cmms-card overflow-hidden">
            {catalogTab === 'sections' &&
              (filteredSections.length === 0 ? (
                <EmptyState
                  title="No Sections Found"
                  description="Add a floor section to organize your machines."
                  actionLabel="Add Section"
                  onAction={() => openCreateModal('section')}
                />
              ) : (
                <div className="p-3 space-y-2.5">
                  {filteredSections.map((s) => {
                    const secSpec = getCategoryVisualSpec('section');
                    return (
                    <div
                      key={s.id}
                      onClick={() => {
                        setSelectedSectionId(s.id);
                        setSelectedMachineId(null);
                        setSelectedComponentId(null);
                        setViewMode('folders');
                      }}
                      className={`${secSpec.cardClass} ${secSpec.rowHoverClass} group px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <AssetCategorySymbol category="section" size="row" />
                        <div className={`text-[15px] font-normal text-[var(--text-heading)] ${secSpec.groupHoverInkClass} transition-colors truncate`}>
                          {s.name}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {renderEditDeleteButtons(
                          () => openEditSection(s),
                          () =>
                            setDeleteTarget({
                              type: 'section',
                              id: s.id,
                              name: s.name,
                              code: s.code,
                            }),
                          s.name
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              ))}

            {catalogTab === 'machines' && (
              <div>
                <div className="px-4 py-3 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-secondary)]/40">
                  <div
                    role="group"
                    aria-label="Filter catalog by Machine or Engine"
                    className="inline-flex items-center p-1 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)]"
                  >
                    {(
                      [
                        { id: 'all', label: 'All', count: data.machines.length },
                        {
                          id: 'Machine',
                          label: 'Machines',
                          count: data.machines.filter(
                            (m) => sanitizeAssetType(m.assetType) === 'Machine'
                          ).length,
                        },
                        {
                          id: 'Engine',
                          label: 'Engines',
                          count: data.machines.filter(
                            (m) => sanitizeAssetType(m.assetType) === 'Engine'
                          ).length,
                        },
                      ] as const
                    ).map((tab) => {
                      const active = assetTypeFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setAssetTypeFilter(tab.id)}
                          className={`inline-flex items-center gap-1.5 px-3 min-h-[34px] rounded-[4px] text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-color)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span className="font-mono-tech tabular-nums text-xs opacity-80">
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {sectionMachines.length === 0 ? (
                  <EmptyState
                    title="No Machines or Engines Found"
                    description="Register a Machine or Engine asset or adjust your search filter."
                    actionLabel="Add Machine / Engine"
                    onAction={() => openCreateModal('machine')}
                  />
                ) : (
                  <div className="p-3 space-y-2.5">
                    {sectionMachines.map((m) => {
                      const assetType = sanitizeAssetType(m.assetType);
                      const machCategory = getCategoryFromAssetType(assetType);
                      const machSpec = getCategoryVisualSpec(machCategory);
                      return (
                        <div
                          key={m.id}
                          className={`${machSpec.cardClass} overflow-hidden`}
                        >
                          {/* Slim rectangular name-only card */}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setSelectedSectionId(m.sectionId);
                              setSelectedMachineId(m.id);
                              setSelectedComponentId(null);
                              setViewMode('folders');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedSectionId(m.sectionId);
                                setSelectedMachineId(m.id);
                                setSelectedComponentId(null);
                                setViewMode('folders');
                              }
                            }}
                            className={`px-3.5 py-2.5 ${machSpec.rowHoverClass} group flex items-center justify-between gap-3 cursor-pointer transition-colors`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <AssetCategorySymbol
                                category={machCategory}
                                size="row"
                              />
                              <div className={`text-[15px] font-normal text-[var(--text-heading)] ${machSpec.groupHoverInkClass} transition-colors truncate`}>
                                {m.name}
                              </div>
                            </div>
                            <ChevronRight className={`w-4 h-4 ${machSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`} aria-hidden="true" />
                          </div>

                          {/* Tidy action bar directly beneath */}
                          <div
                            className={`px-3.5 py-1.5 ${machSpec.actionBarClass} flex flex-wrap items-center justify-end gap-1.5`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOcrTargetMachineId(m.id);
                              }}
                              title={`OCR Scan parts for ${m.name}`}
                              aria-label={`OCR Scan ${m.name}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--accent-color)]/40 bg-[var(--accent-soft)] hover:opacity-85 text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-opacity cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5 shrink-0" />
                              <span>OCR Scan</span>
                            </button>
                            {onDuplicateMachine && editableSections.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDuplicateMachine(m);
                                }}
                                title={`Duplicate ${m.name}`}
                                aria-label={`Duplicate ${m.name}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] text-[var(--text-primary)] hover:text-[var(--accent-text)] text-xs font-medium min-h-[34px] whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Copy</span>
                              </button>
                            )}
                            {renderEditDeleteButtons(
                              () => openEditMachine(m),
                              () =>
                                setDeleteTarget({
                                  type: 'machine',
                                  id: m.id,
                                  name: m.name,
                                  code: m.code,
                                }),
                              m.name
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {catalogTab === 'components' &&
              (machineComponents.length === 0 ? (
                <EmptyState
                  title="No Components Found"
                  description="Add sub-components to track machine assemblies."
                  actionLabel="Add Component"
                  onAction={() => openCreateModal('component')}
                />
              ) : (
                <div className="p-3 space-y-2.5">
                  {machineComponents.map((c) => {
                    const parentM = machineById.get(c.machineId);
                    const canMutateRow =
                      !parentM || canEditSectionForUser(parentM.sectionId, currentUser, hasAdminPrivilege);
                    const siblingInfo = componentSiblingIndexMap.get(c.id);
                    const canReorderCmp =
                      canMutateRow && Boolean(onMoveComponent) && (siblingInfo?.total || 0) > 1;
                    const isMovingCmp = movingItemKey === `cmp-${c.id}`;
                    const cmpSpec = getCategoryVisualSpec('component');
                    return (
                      <div
                        key={c.id}
                        className={`${cmpSpec.cardClass} overflow-hidden`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setSelectedSectionId(parentM?.sectionId || null);
                            setSelectedMachineId(c.machineId);
                            setSelectedComponentId(c.id);
                            setViewMode('folders');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedSectionId(parentM?.sectionId || null);
                              setSelectedMachineId(c.machineId);
                              setSelectedComponentId(c.id);
                              setViewMode('folders');
                            }
                          }}
                          className={`px-3.5 py-2.5 ${cmpSpec.rowHoverClass} group flex items-center justify-between gap-3 cursor-pointer transition-colors`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <AssetCategorySymbol category="component" size="row" />
                            <div className={`text-[15px] font-normal text-[var(--text-heading)] ${cmpSpec.groupHoverInkClass} transition-colors truncate`}>
                              {c.name}
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 ${cmpSpec.inkClass} opacity-75 group-hover:opacity-100 shrink-0 transition-opacity`} aria-hidden="true" />
                        </div>
                        {canMutateRow && (
                          <div
                            className={`px-3.5 py-1.5 ${cmpSpec.actionBarClass} flex flex-wrap items-center justify-end gap-1.5`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canReorderCmp &&
                              siblingInfo &&
                              renderMoveButtons(
                                siblingInfo.idx > 0,
                                siblingInfo.idx < siblingInfo.total - 1,
                                () => void handleMoveComponent(c.id, 'up'),
                                () => void handleMoveComponent(c.id, 'down'),
                                c.name,
                                isMovingCmp
                              )}
                            {renderEditDeleteButtons(
                              () => openEditComponent(c),
                              () =>
                                setDeleteTarget({
                                  type: 'component',
                                  id: c.id,
                                  name: c.name,
                                  code: c.code,
                                }),
                              c.name
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}

            {catalogTab === 'spare_parts' &&
              (machineSpareParts.length === 0 ? (
                <EmptyState
                  title="No Spare Parts Found"
                  description="Catalog spare parts to track Part Number, Specification, and Installed Qty."
                  actionLabel="Add Spare Part"
                  onAction={() => openCreateModal('spare_part')}
                />
              ) : (
                <div className="p-3 space-y-2.5">
                  {machineSpareParts.map((sp) => {
                    const linkedMach = sp.machineId
                      ? machineById.get(sp.machineId)
                      : undefined;
                    const siblingInfo = sparePartSiblingIndexMap.get(sp.id);
                    const canMutateSp =
                      !linkedMach || canEditSectionForUser(linkedMach.sectionId, currentUser, hasAdminPrivilege);
                    const canReorderSp =
                      canMutateSp && Boolean(onMoveSparePart) && (siblingInfo?.total || 0) > 1;
                    const isMovingSp = movingItemKey === `sp-${sp.id}`;
                    const moveScope = sp.componentId
                      ? ('component' as const)
                      : sp.machineId
                      ? ('unassigned' as const)
                      : undefined;
                    const partSpec = getCategoryVisualSpec('spare_part');
                    return (
                      <div
                        key={sp.id}
                        className={`${partSpec.cardClass} overflow-hidden`}
                      >
                        <div className="px-3.5 py-2.5 flex items-center gap-3 min-w-0">
                          <AssetCategorySymbol category="spare_part" size="row" />
                          <div className="text-[15px] font-normal text-[var(--text-heading)] truncate">
                            {sp.name}
                          </div>
                        </div>
                        {(canReorderSp || canMutateSp) && (
                          <div className={`px-3.5 py-1.5 ${partSpec.actionBarClass} flex flex-wrap items-center justify-end gap-1.5`}>
                            {canReorderSp &&
                              siblingInfo &&
                              renderMoveButtons(
                                siblingInfo.idx > 0,
                                siblingInfo.idx < siblingInfo.total - 1,
                                () =>
                                  void handleMoveSparePart(sp.id, 'up', {
                                    scope: moveScope,
                                    componentId: sp.componentId,
                                    machineId: sp.machineId,
                                  }),
                                () =>
                                  void handleMoveSparePart(sp.id, 'down', {
                                    scope: moveScope,
                                    componentId: sp.componentId,
                                    machineId: sp.machineId,
                                  }),
                                sp.name,
                                isMovingSp
                              )}
                            {canMutateSp &&
                              renderEditDeleteButtons(
                                () => openEditSparePart(sp),
                                () =>
                                  setDeleteTarget({
                                    type: 'spare_part',
                                    id: sp.id,
                                    name: sp.name,
                                    code: sp.partNumber,
                                  }),
                                sp.name
                              )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ===================================================================
          ADD / EDIT SECTION, MACHINE, COMPONENT, SPARE PART MODAL
         =================================================================== */}
      <ModalShell
        isOpen={modalType !== null}
        onClose={() => {
          setModalType(null);
          setEditingId(null);
        }}
        title={
          editingId
            ? modalType === 'section'
              ? 'Edit Plant Section'
              : modalType === 'machine'
              ? `Edit ${mchForm.assetType}`
              : modalType === 'component'
              ? 'Edit Component'
              : 'Edit Spare Part'
            : modalType === 'section'
            ? 'New Plant Section'
            : modalType === 'machine'
            ? 'Add Machine / Engine'
            : modalType === 'component'
            ? 'Add Component'
            : 'Add Spare Part'
        }
        subtitle="Complete both short steps to save this record."
        footer={
          <>
            {formStep > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFormStep(0);
                }}
                className="px-4 py-2.5 rounded-[6px] bg-[var(--bg-secondary)] text-[var(--text-primary)] text-xs font-medium min-h-[44px] cursor-pointer"
              >
                &larr; Previous Step
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setModalType(null);
                setEditingId(null);
              }}
              className="px-4 py-2.5 rounded-[6px] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium min-h-[44px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="asset-modal-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[44px] cursor-pointer"
            >
              {renderModalSubmitLabel()}
            </button>
          </>
        }
      >
        {(modalType === 'section' || modalType === 'machine' || modalType === 'component' || modalType === 'spare_part') && (() => {
          const modalCategory: AssetSymbolCategory =
            modalType === 'machine' ? getCategoryFromAssetType(mchForm.assetType) : modalType;
          const catLabel = getAssetCategoryLabel(modalCategory);
          const contextInfo =
            modalType === 'section'
              ? secForm.floorZone.trim()
                ? `Zone: ${secForm.floorZone.trim()}`
                : undefined
              : modalType === 'component'
              ? (() => {
                  const mName = data.machines.find((m) => m.id === Number(cmpForm.machineId))?.name;
                  return mName ? `Inside: ${mName}` : undefined;
                })()
              : modalType === 'spare_part'
              ? (() => {
                  const pName =
                    data.components.find((c) => c.id === Number(spForm.componentId))?.name ||
                    data.machines.find((m) => m.id === Number(spForm.machineId))?.name;
                  return pName ? `Inside: ${pName}` : undefined;
                })()
              : (() => {
                  const sName = data.sections.find((s) => s.id === Number(mchForm.sectionId))?.name;
                  return sName ? `Inside: ${sName}` : undefined;
                })();
          return (
            <div className="flex items-center gap-3.5 p-3 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)]/50">
              <AssetCategorySymbol category={modalCategory} size="form" />
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-[var(--text-heading)]">
                  {editingId ? `Editing ${catLabel}` : `New ${catLabel}`}
                </div>
                {contextInfo && (
                  <div className="text-xs text-[var(--text-muted)] truncate">
                    {contextInfo}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        <FormStepHeader
          steps={['Identification & Folder', 'Specifications & Setup']}
          currentStep={formStep}
          onStepClick={(idx) => {
            if (idx < formStep || validateCurrentStep()) setFormStep(idx);
          }}
        />

        {formError && (
          <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{formError}</div>
        )}

        <form id="asset-modal-form" onSubmit={handleFormSubmit} className="space-y-4 text-xs">
          {modalType === 'section' && formStep === 0 && (
            <>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Section Code *
                </label>
                <input
                  required
                  value={secForm.code}
                  onChange={(e) => setSecForm({ ...secForm, code: e.target.value })}
                  placeholder="e.g. SEC-01"
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Section Name *
                </label>
                <input
                  required
                  value={secForm.name}
                  onChange={(e) => setSecForm({ ...secForm, name: e.target.value })}
                  placeholder="e.g. Automated Stamping & Die Line"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              {data.departments.length > 0 && (
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Parent Department
                  </label>
                  <select
                    value={secForm.departmentId}
                    onChange={(e) =>
                      setSecForm({ ...secForm, departmentId: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value={0}>None / Direct Plant Section</option>
                    {data.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {modalType === 'section' && formStep === 1 && (
            <>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Section Incharge *
                </label>
                <input
                  required
                  value={secForm.supervisor}
                  onChange={(e) => setSecForm({ ...secForm, supervisor: e.target.value })}
                  placeholder="e.g. Engr. R. Vance"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Floor Zone / Building *
                  </label>
                  <input
                    required
                    value={secForm.floorZone}
                    onChange={(e) => setSecForm({ ...secForm, floorZone: e.target.value })}
                    placeholder="e.g. Hall 2 - Bay C"
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Section Status
                  </label>
                  <select
                    value={secForm.status}
                    onChange={(e) => setSecForm({ ...secForm, status: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Operational">Operational</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Standby">Standby</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {modalType === 'machine' && formStep === 0 && (
            <>
              <div>
                <span className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Asset Type *
                </span>
                <div
                  role="radiogroup"
                  aria-label="Select asset type Machine or Engine"
                  className="grid grid-cols-2 gap-2.5"
                >
                  {ASSET_TYPES.map((typeOpt) => {
                    const selected = mchForm.assetType === typeOpt;
                    const Icon = typeOpt === 'Engine' ? Gauge : Cpu;
                    return (
                      <button
                        key={typeOpt}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          const nextCode =
                            !editingId && /^(MCH|ENG)-/.test(mchForm.code)
                              ? mchForm.code.replace(
                                  /^(MCH|ENG)-/,
                                  typeOpt === 'Engine' ? 'ENG-' : 'MCH-'
                                )
                              : mchForm.code;
                          setMchForm({ ...mchForm, assetType: typeOpt, code: nextCode });
                        }}
                        className={`flex items-center justify-center gap-2 min-h-[44px] px-3.5 rounded-[6px] border font-medium text-xs cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524] ${
                          selected
                            ? 'border-[var(--accent-color)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{typeOpt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    {mchForm.assetType} Code *
                  </label>
                  <input
                    required
                    value={mchForm.code}
                    onChange={(e) => setMchForm({ ...mchForm, code: e.target.value })}
                    placeholder={mchForm.assetType === 'Engine' ? 'e.g. ENG-GEN-101' : 'e.g. MCH-CNC-101'}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Section Folder
                  </label>
                  <select
                    value={mchForm.sectionId}
                    onChange={(e) =>
                      setMchForm({ ...mchForm, sectionId: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[44px]"
                  >
                    {data.sections.length === 0 && <option value={1}>Default Section</option>}
                    {data.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  {mchForm.assetType} Name *
                </label>
                <input
                  required
                  value={mchForm.name}
                  onChange={(e) => setMchForm({ ...mchForm, name: e.target.value })}
                  placeholder={
                    mchForm.assetType === 'Engine'
                      ? 'e.g. Caterpillar 3516B Diesel Generator Engine'
                      : 'e.g. Okuma MULTUS U4000 CNC Turn-Mill'
                  }
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[44px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Operating Status
                  </label>
                  <select
                    value={mchForm.status}
                    onChange={(e) => setMchForm({ ...mchForm, status: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Running">Running</option>
                    <option value="Stopped">Stopped</option>
                    <option value="Standby">Standby</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Breakdown">Breakdown</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Total Running Hr (Cumulative)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    placeholder="e.g. 1250"
                    value={mchForm.operatingHours}
                    onChange={(e) =>
                      setMchForm({ ...mchForm, operatingHours: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
            </>
          )}

          {modalType === 'machine' && formStep === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Manufacturer *
                  </label>
                  <input
                    required
                    value={mchForm.manufacturer}
                    onChange={(e) => setMchForm({ ...mchForm, manufacturer: e.target.value })}
                    placeholder="e.g. Okuma Corp"
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Model Number *
                  </label>
                  <input
                    required
                    value={mchForm.modelNumber}
                    onChange={(e) => setMchForm({ ...mchForm, modelNumber: e.target.value })}
                    placeholder="e.g. MULTUS-U4000"
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Serial Number
                  </label>
                  <input
                    value={mchForm.serialNumber}
                    onChange={(e) => setMchForm({ ...mchForm, serialNumber: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Criticality
                  </label>
                  <select
                    value={mchForm.criticality}
                    onChange={(e) => setMchForm({ ...mchForm, criticality: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Standard">Standard</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Installed Date
                  </label>
                  <input
                    type="date"
                    value={mchForm.installedDate}
                    onChange={(e) => setMchForm({ ...mchForm, installedDate: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
            </>
          )}

          {modalType === 'component' && formStep === 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Item Code *
                  </label>
                  <input
                    required
                    value={cmpForm.code}
                    onChange={(e) => setCmpForm({ ...cmpForm, code: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Parent Machine
                  </label>
                  <select
                    value={cmpForm.machineId}
                    onChange={(e) =>
                      setCmpForm({ ...cmpForm, machineId: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    {data.machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Component Name *
                  </label>
                  <input
                    required
                    value={cmpForm.name}
                    onChange={(e) => setCmpForm({ ...cmpForm, name: e.target.value })}
                    placeholder="e.g. Main Spindle Drive Assembly"
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Quantity *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    required
                    value={cmpForm.quantity}
                    onChange={(e) =>
                      setCmpForm({
                        ...cmpForm,
                        quantity: e.target.value,
                      })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
                  />
                </div>
              </div>
            </>
          )}

          {modalType === 'component' && formStep === 1 && (
            <>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Category
                </label>
                <select
                  value={cmpForm.category}
                  onChange={(e) => setCmpForm({ ...cmpForm, category: e.target.value })}
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                >
                  <option value="Mechanical">Mechanical</option>
                  <option value="Electrical">Electrical</option>
                  <option value="Hydraulic">Hydraulic</option>
                  <option value="Pneumatic">Pneumatic</option>
                  <option value="PLC / Control">PLC / Control</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Technical Specification &amp; Nameplate Part Number
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    value={cmpForm.specification}
                    onChange={(e) => setCmpForm({ ...cmpForm, specification: e.target.value })}
                    placeholder="e.g. 22 kW Servo Motor"
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                  <input
                    value={cmpForm.nameplatePartNumber}
                    onChange={(e) => setCmpForm({ ...cmpForm, nameplatePartNumber: e.target.value })}
                    placeholder="Nameplate Part No."
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Installed Date
                  </label>
                  <input
                    type="date"
                    value={cmpForm.installedDate}
                    onChange={(e) => setCmpForm({ ...cmpForm, installedDate: e.target.value })}
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Lifetime Hours
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={cmpForm.lifetimeHours}
                    onChange={(e) => setCmpForm({ ...cmpForm, lifetimeHours: e.target.value })}
                    placeholder="e.g. 10000"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Running Hours
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={cmpForm.runningHours}
                    onChange={(e) => setCmpForm({ ...cmpForm, runningHours: e.target.value })}
                    placeholder="0"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
                  />
                </div>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Warning shows at 85% of Lifetime Hours and a red OVERDUE flag &amp; notification trigger at 100%.
              </p>
            </>
          )}

          {modalType === 'spare_part' && formStep === 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Part / Nameplate Number *
                  </label>
                  <input
                    required
                    value={spForm.partNumber}
                    onChange={(e) => setSpForm({ ...spForm, partNumber: e.target.value })}
                    placeholder="e.g. SP-OEM-7210 / Nameplate Ref"
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Category
                  </label>
                  <select
                    value={spForm.category}
                    onChange={(e) => setSpForm({ ...spForm, category: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Hydraulic">Hydraulic</option>
                    <option value="Electrical">Electrical</option>
                    <option value="Bearings & Seals">Bearings &amp; Seals</option>
                    <option value="Pneumatic">Pneumatic</option>
                    <option value="Mechanical">Mechanical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Part Name *
                </label>
                <input
                  required
                  value={spForm.name}
                  onChange={(e) => setSpForm({ ...spForm, name: e.target.value })}
                  placeholder="e.g. SKF Angular Contact Ball Bearing"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Specification &amp; Replacement Part Number / Notes
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={spForm.specification}
                    onChange={(e) => setSpForm({ ...spForm, specification: e.target.value })}
                    placeholder="Specification (e.g. 7210 BECBP)"
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                  <input
                    value={spForm.replacementPartNumber}
                    onChange={(e) => setSpForm({ ...spForm, replacementPartNumber: e.target.value })}
                    placeholder="Replacement Part No. / Alt Note"
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Linked Machine / Engine
                  </label>
                  <select
                    value={spForm.machineId}
                    onChange={(e) => {
                      const nextMachineId = Number(e.target.value);
                      const validForNext =
                        nextMachineId > 0 &&
                        data.components.some(
                          (c) =>
                            c.id === Number(spForm.componentId) &&
                            c.machineId === nextMachineId
                        );
                      setSpForm({
                        ...spForm,
                        machineId: nextMachineId,
                        componentId: validForNext ? spForm.componentId : 0,
                      });
                    }}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value={0}>General Plant Stock</option>
                    {data.machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name} ({sanitizeAssetType(m.assetType)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Linked Component
                  </label>
                  {(() => {
                    const selectedMachineIdNum = Number(spForm.machineId);
                    const filteredSpComponents =
                      selectedMachineIdNum > 0
                        ? data.components.filter(
                            (c) => c.machineId === selectedMachineIdNum
                          )
                        : [];
                    const selectedValid = filteredSpComponents.some(
                      (c) => c.id === Number(spForm.componentId)
                    );
                    return (
                      <select
                        value={selectedValid ? spForm.componentId : 0}
                        disabled={!selectedMachineIdNum}
                        onChange={(e) =>
                          setSpForm({
                            ...spForm,
                            componentId: Number(e.target.value),
                          })
                        }
                        className="w-full cmms-input px-3.5 py-2.5 min-h-[42px] disabled:opacity-50"
                      >
                        <option value={0}>
                          {!selectedMachineIdNum
                            ? 'Select Machine / Engine first'
                            : filteredSpComponents.length === 0
                            ? 'None (No components on this asset yet)'
                            : 'None / Asset-Wide'}
                        </option>
                        {filteredSpComponents.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                </div>
              </div>
            </>
          )}

          {modalType === 'spare_part' && formStep === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Installed Qty *
                  </label>
                  <input
                    type="number"
                    min={Number(spForm.machineId) > 0 ? 1 : 0}
                    required
                    value={spForm.installedQty}
                    onChange={(e) =>
                      setSpForm({ ...spForm, installedQty: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Unit
                  </label>
                  <input
                    value={spForm.unit}
                    onChange={(e) => setSpForm({ ...spForm, unit: e.target.value })}
                    placeholder="PCS"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                    Unit Cost ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={spForm.unitCost}
                    onChange={(e) => setSpForm({ ...spForm, unitCost: Number(e.target.value) })}
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              {Number(spForm.machineId) === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                      Available Stock *
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={spForm.initialStock}
                      onChange={(e) =>
                        setSpForm({ ...spForm, initialStock: Number(e.target.value) })
                      }
                      className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                      Store Bin Location *
                    </label>
                    <input
                      required
                      value={spForm.binLocation}
                      onChange={(e) => setSpForm({ ...spForm, binLocation: e.target.value })}
                      placeholder="e.g. BIN-01"
                      className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                      Min Stock Alert
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={spForm.minStockLevel}
                      onChange={(e) =>
                        setSpForm({ ...spForm, minStockLevel: Number(e.target.value) })
                      }
                      className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                        Installed / Replaced Date
                      </label>
                      <input
                        type="date"
                        value={spForm.lastReplacedAt}
                        onChange={(e) => setSpForm({ ...spForm, lastReplacedAt: e.target.value })}
                        className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                        Lifetime Hours
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={spForm.lifetimeHours}
                        onChange={(e) => setSpForm({ ...spForm, lifetimeHours: e.target.value })}
                        placeholder="e.g. 5000"
                        className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                        Running Hours
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={spForm.runningHours}
                        onChange={(e) => setSpForm({ ...spForm, runningHours: e.target.value })}
                        placeholder="0"
                        className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Linked spare parts count running hours in sync with the parent Machine / Engine Running status and pause when stopped.
                  </p>
                </div>
              )}
            </>
          )}
        </form>
      </ModalShell>

      {/* ===================================================================
          ADD / EDIT MAINTENANCE COUNTER MODAL
         =================================================================== */}
      <ModalShell
        isOpen={pmModalOpen}
        onClose={() => setPmModalOpen(false)}
        title={
          editingPmId
            ? `Edit ${pmForm.scheduleCode || `Counter ${pmForm.counterNumber}`}`
            : `Add Maintenance Counter (${pmForm.scheduleCode || `Counter ${pmForm.counterNumber}`})`
        }
        subtitle={
          activeMachine
            ? `${activeMachine.code} — Total Running Hr: ${formatRunningHours(
                getEffectiveMachineRunningHours(activeMachine, nowMs),
                1
              )} hr`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setPmModalOpen(false)}
              className="px-4 py-2.5 rounded-[6px] bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-medium min-h-[44px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="asset-pm-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[44px] cursor-pointer"
            >
              {submitting ? 'Saving...' : editingPmId ? 'Update Counter' : 'Save Counter'}
            </button>
          </>
        }
      >
        {pmError && (
          <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{pmError}</div>
        )}
        <form id="asset-pm-form" onSubmit={handleSaveSchedule} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Counter Label / Number *
              </label>
              <input
                required
                value={pmForm.scheduleCode}
                onChange={(e) => setPmForm({ ...pmForm, scheduleCode: e.target.value })}
                placeholder="e.g. Counter 1"
                className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Assigned Engineer
              </label>
              <input
                value={pmForm.assignedEngineer}
                onChange={(e) => setPmForm({ ...pmForm, assignedEngineer: e.target.value })}
                placeholder="e.g. Engr. S. Rahman"
                className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Counter Name *
            </label>
            <input
              required
              value={pmForm.title}
              onChange={(e) => setPmForm({ ...pmForm, title: e.target.value })}
              placeholder="e.g. Lube Oil Filter Change, Bearing Inspection"
              className="w-full cmms-input px-3.5 py-2.5 min-h-[44px]"
            />
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Counter RH (Interval Hours) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.1"
                  required
                  value={pmForm.intervalHours}
                  onChange={(e) => {
                    const hrs = Number(e.target.value) || 0;
                    setPmForm({
                      ...pmForm,
                      intervalHours: hrs,
                      remainingHours:
                        !editingPmId && !pmRemainingManuallyEdited
                          ? String(hrs)
                          : pmForm.remainingHours,
                    });
                  }}
                  placeholder="e.g. 2000"
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[44px]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                  Due Time (Remaining RH) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={pmForm.remainingHours}
                  onChange={(e) => {
                    setPmRemainingManuallyEdited(true);
                    setPmForm({ ...pmForm, remainingHours: e.target.value });
                  }}
                  placeholder={String(pmForm.intervalHours || 2000)}
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[44px]"
                />
              </div>
            </div>
            {(() => {
              const intervalVal = Number(pmForm.intervalHours) || 0;
              const dueVal = Number(pmForm.remainingHours);
              const validDue = pmForm.remainingHours.trim() !== '' && Number.isFinite(dueVal);
              const passedVal = validDue ? Math.round((intervalVal - dueVal) * 10) / 10 : 0;
              const targetMchHr = activeMachine ? getEffectiveMachineRunningHours(activeMachine, nowMs) : 0;
              const targetDueHr = validDue ? Math.round((targetMchHr + dueVal) * 10) / 10 : 0;
              return (
                <div className="p-3 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] text-xs space-y-1">
                  {validDue && intervalVal > 0 && (
                    <div className="font-mono-tech font-medium text-[var(--text-primary)] flex flex-wrap gap-x-4 gap-y-1">
                      <span>Already passed: {passedVal.toLocaleString()} hr</span>
                      <span>Due at machine meter: {targetDueHr.toLocaleString()} hr</span>
                    </div>
                  )}
                  <p className="text-[var(--text-muted)]">
                    Enter any Counter RH and edit Due Time if hours already passed (e.g. 1500 hr remaining on a 2000 hr cycle). Counts down to negative when overdue.
                  </p>
                </div>
              );
            })()}
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Work Description
            </label>
            <textarea
              rows={2}
              value={pmForm.workDescription}
              onChange={(e) => setPmForm({ ...pmForm, workDescription: e.target.value })}
              placeholder="Describe maintenance scope, part checks, torque specs, or lubricants..."
              className="w-full cmms-input px-3.5 py-2"
            />
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Inspection Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={pmForm.notes}
              onChange={(e) => setPmForm({ ...pmForm, notes: e.target.value })}
              placeholder="Checklist instructions, torque specs, or lubricants..."
              className="w-full cmms-input px-3.5 py-2"
            />
          </div>
        </form>
      </ModalShell>

      {/* ===================================================================
          COMPLETE MAINTENANCE & RESET CYCLE MODAL
         =================================================================== */}
      <ModalShell
        isOpen={completingPm !== null}
        onClose={() => setCompletingPm(null)}
        title={`Complete & Reset · ${completingPm?.scheduleCode || ''}`}
        subtitle={
          completingPm
            ? `${completingPm.title} · Interval: Every ${(completingPm.intervalHours || 500).toLocaleString()} hr`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setCompletingPm(null)}
              className="px-4 py-2.5 rounded-[6px] bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-medium min-h-[44px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="complete-pm-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-[6px] bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 text-white text-xs font-medium min-h-[44px] cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Complete & Reset Counter'}
            </button>
          </>
        }
      >
        <form id="complete-pm-form" onSubmit={handleConfirmCompletePm} className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Counter Resets To:</span>
              <span className="font-mono-tech font-medium text-emerald-500">
                {(completingPm?.intervalHours || 500).toLocaleString()}.0 hr remaining (Target{' '}
                {formatRunningHours(
                  (Number(completeForm.runningHrAtCompletion) || 0) +
                    (Number(completingPm?.intervalHours) || 500),
                  1
                )}{' '}
                hr)
              </span>
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Machine Total Running Hr stays cumulative and is never reduced or reset.
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Running Hr at Completion *
              </label>
              <input
                type="number"
                min={0}
                required
                value={completeForm.runningHrAtCompletion}
                onChange={(e) =>
                  setCompleteForm({
                    ...completeForm,
                    runningHrAtCompletion: Number(e.target.value),
                  })
                }
                className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Completion Date *
              </label>
              <input
                type="date"
                required
                value={completeForm.eventDate}
                onChange={(e) => setCompleteForm({ ...completeForm, eventDate: e.target.value })}
                className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Technician / Engineer
            </label>
            <input
              value={completeForm.technician}
              onChange={(e) => setCompleteForm({ ...completeForm, technician: e.target.value })}
              placeholder="e.g. Engr. S. Rahman"
              className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
            />
          </div>

          {/* Spare parts used picker */}
          {data.spareParts.length > 0 && (
            <div className="space-y-2">
              <label className="block font-medium text-[var(--text-secondary)]">
                Spare Parts Used (Deducts from Stock)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={completeForm.selectedPartId}
                  onChange={(e) =>
                    setCompleteForm({ ...completeForm, selectedPartId: Number(e.target.value) })
                  }
                  className="flex-1 min-w-[180px] cmms-input px-3 py-2 text-xs min-h-[38px]"
                >
                  {data.spareParts.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.partNumber} — {sp.name} (Avail: {getStockQtyForPart(sp.id)} {sp.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={completeForm.selectedPartQty}
                  onChange={(e) =>
                    setCompleteForm({
                      ...completeForm,
                      selectedPartQty: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-20 cmms-input px-2.5 py-2 font-mono-tech min-h-[38px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!completeForm.selectedPartId) return;
                    setUsedPartsList((prev) => {
                      const existing = prev.find(
                        (p) => p.sparePartId === completeForm.selectedPartId
                      );
                      if (existing) {
                        return prev.map((p) =>
                          p.sparePartId === completeForm.selectedPartId
                            ? { ...p, qty: p.qty + completeForm.selectedPartQty }
                            : p
                        );
                      }
                      return [
                        ...prev,
                        {
                          sparePartId: completeForm.selectedPartId,
                          qty: completeForm.selectedPartQty,
                        },
                      ];
                    });
                  }}
                  className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--accent-color)]/15 text-[var(--text-primary)] font-medium min-h-[38px] cursor-pointer"
                >
                  Add Part
                </button>
              </div>
              {usedPartsList.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {usedPartsList.map((item) => {
                    const sp = data.spareParts.find((p) => p.id === item.sparePartId);
                    return (
                      <span
                        key={item.sparePartId}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--bg-secondary)] border border-[var(--border-color)] font-mono-tech"
                      >
                        {sp?.partNumber || item.sparePartId} x{item.qty}
                        <button
                          type="button"
                          onClick={() =>
                            setUsedPartsList((prev) =>
                              prev.filter((p) => p.sparePartId !== item.sparePartId)
                            )
                          }
                          className="text-red-500 hover:text-red-400 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Additional Parts / Consumables Note
            </label>
            <input
              value={completeForm.partsUsedText}
              onChange={(e) => setCompleteForm({ ...completeForm, partsUsedText: e.target.value })}
              placeholder="e.g. 5L Mobil DTE 25 Hydraulic Oil"
              className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
            />
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Work Description
            </label>
            <textarea
              rows={2}
              value={completeForm.workDescription}
              onChange={(e) =>
                setCompleteForm({ ...completeForm, workDescription: e.target.value })
              }
              placeholder="Summarize maintenance work executed (cleaning, replacement, alignment, testing)..."
              className="w-full cmms-input px-3.5 py-2"
            />
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Completion Notes *
            </label>
            <textarea
              rows={2}
              required
              value={completeForm.notes}
              onChange={(e) => setCompleteForm({ ...completeForm, notes: e.target.value })}
              placeholder="Describe checks completed, measurements, and observations..."
              className="w-full cmms-input px-3.5 py-2"
            />
          </div>
        </form>
      </ModalShell>

      {/* ===================================================================
          DELETE CONFIRMATION DIALOG
         =================================================================== */}
      <ConfirmDeleteDialog
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={
          deleteTarget
            ? `Delete ${deleteTarget.type.replace('_', ' ')} (${deleteTarget.code})?`
            : 'Confirm Delete'
        }
        description={
          deleteTarget?.type === 'section'
            ? `Deleting section "${deleteTarget.name}" will permanently remove the section along with all machines, components, spare parts, and schedules inside it.`
            : deleteTarget?.type === 'machine'
            ? `Deleting machine "${deleteTarget.name}" will permanently remove the machine along with its installed components, linked spare parts, and scheduled maintenance tasks.`
            : deleteTarget?.type === 'component'
            ? `Deleting component "${deleteTarget.name}" will permanently remove the component and spare parts bound to it.`
            : `Are you sure you want to delete "${deleteTarget?.name}" (${deleteTarget?.code})? This action cannot be undone.`
        }
      />
      {/* Quick Update Component Running Hours Modal */}
      <ModalShell
        isOpen={hoursEditTarget !== null}
        onClose={() => setHoursEditTarget(null)}
        title={hoursEditTarget ? `Update Running Hours — ${hoursEditTarget.code}` : 'Update Running Hours'}
        subtitle={
          hoursEditTarget
            ? `${hoursEditTarget.name} · Installed ${hoursEditTarget.installedDate || '—'}${
                hoursEditTarget.lifetimeHours
                  ? ` · Lifetime ${formatRunningHours(hoursEditTarget.lifetimeHours, 0)} hr`
                  : ''
              }`
            : ''
        }
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setHoursEditTarget(null)}
              className="px-4 py-2 rounded-[6px] border border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="quick-component-hours-form"
              disabled={savingHours}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[40px] cursor-pointer"
            >
              {savingHours ? 'Saving...' : 'Save Hours'}
            </button>
          </div>
        }
      >
        <form id="quick-component-hours-form" onSubmit={handleSaveQuickHours} className="space-y-3 text-xs">
          {hoursEditError && (
            <div className="p-2.5 rounded-[6px] cmms-badge-critical font-medium">{hoursEditError}</div>
          )}
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Current Running Hours (since {hoursEditTarget?.installedDate || 'installed date'})
            </label>
            <input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              autoFocus
              value={hoursEditValue}
              onChange={(e) => setHoursEditValue(e.target.value)}
              placeholder="0"
              className="w-full cmms-input px-3.5 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
            />
          </div>
        </form>
      </ModalShell>

      {/* Reset / Replaced Component Lifetime Modal */}
      <ModalShell
        isOpen={resetTarget !== null}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `Reset / Replaced — ${resetTarget.code}` : 'Reset Component Hours'}
        subtitle={
          resetTarget
            ? `Resets "${resetTarget.name}" running hours from ${formatRunningHours(
                getEffectiveComponentRunningHours(resetTarget, data.machines, nowMs),
                1
              )} hr to 0 hr and logs a Component Replacement entry in Machine History.`
            : ''
        }
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="px-4 py-2 rounded-[6px] border border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="reset-component-lifetime-form"
              disabled={resetting}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[40px] cursor-pointer"
            >
              {resetting ? 'Resetting...' : 'Reset & Log History'}
            </button>
          </div>
        }
      >
        <form id="reset-component-lifetime-form" onSubmit={handleConfirmResetLifetime} className="space-y-3 text-xs">
          {resetError && (
            <div className="p-2.5 rounded-[6px] cmms-badge-critical font-medium">{resetError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                New Installed Date *
              </label>
              <input
                type="date"
                required
                value={resetForm.installedDate}
                onChange={(e) => setResetForm({ ...resetForm, installedDate: e.target.value })}
                className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Lifetime Hours
              </label>
              <input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={resetForm.lifetimeHours}
                onChange={(e) => setResetForm({ ...resetForm, lifetimeHours: e.target.value })}
                placeholder="Keep or update limit"
                className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Replacement Part / Serial Ref
            </label>
            <input
              value={resetForm.partReference}
              onChange={(e) => setResetForm({ ...resetForm, partReference: e.target.value })}
              placeholder="e.g. SKF-6312 / Batch #2026-12"
              className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
            />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Overhaul / Replacement Notes
            </label>
            <textarea
              rows={2}
              value={resetForm.notes}
              onChange={(e) => setResetForm({ ...resetForm, notes: e.target.value })}
              placeholder="Reason for replacement, technician observations, bearing clearance, etc."
              className="w-full cmms-input px-3 py-2"
            />
          </div>
        </form>
      </ModalShell>

      {/* Duplicate Machine / Engine Modal */}
      <ModalShell
        isOpen={duplicateTarget !== null}
        onClose={() => setDuplicateTarget(null)}
        title={
          duplicateTarget
            ? `Duplicate ${sanitizeAssetType(duplicateTarget.assetType)} — ${duplicateTarget.code}`
            : 'Duplicate Asset'
        }
        subtitle={
          duplicateTarget
            ? `Creates new copy/copies of "${duplicateTarget.name}" with all components and spare parts. Running hours reset to 0 and installed dates update to today.`
            : ''
        }
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDuplicateTarget(null)}
              className="px-4 py-2 rounded-[6px] border border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="duplicate-machine-form"
              disabled={duplicating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[40px] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {duplicating
                  ? 'Duplicating...'
                  : `Create ${Math.max(1, Math.min(20, Math.floor(Number(dupForm.copyCount) || 1)))} ${
                      Math.floor(Number(dupForm.copyCount) || 1) === 1 ? 'Copy' : 'Copies'
                    }`}
              </span>
            </button>
          </div>
        }
      >
        <form id="duplicate-machine-form" onSubmit={handleConfirmDuplicate} className="space-y-4 text-xs">
          {dupError && (
            <div className="p-2.5 rounded-[6px] cmms-badge-critical font-medium">{dupError}</div>
          )}

          <div className="flex flex-wrap items-center gap-2 p-3 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] font-mono-tech text-xs tabular-nums">
            <span className="font-medium text-[var(--text-primary)]">
              {duplicateSourceCounts.components} Components
            </span>
            <span className="text-[var(--text-muted)]">&middot;</span>
            <span className="font-medium text-[var(--text-primary)]">
              {duplicateSourceCounts.spareParts} Spare Parts
            </span>
            <span className="text-[var(--text-muted)]">&middot;</span>
            <span className="text-[var(--text-secondary)]">Hours → 0 hr</span>
            <span className="text-[var(--text-muted)]">&middot;</span>
            <span className="text-[var(--text-secondary)]">Installed → Today</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Target Section *
              </label>
              <select
                required
                value={dupForm.targetSectionId}
                onChange={(e) =>
                  setDupForm({ ...dupForm, targetSectionId: Number(e.target.value) })
                }
                className="w-full cmms-input px-3 py-2.5 min-h-[42px]"
              >
                {editableSections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.code} — {sec.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Copies (1–20) *
              </label>
              <input
                type="number"
                min={1}
                max={20}
                step={1}
                inputMode="numeric"
                required
                value={dupForm.copyCount}
                onChange={(e) => setDupForm({ ...dupForm, copyCount: e.target.value })}
                className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Base Asset Code *
              </label>
              <input
                required
                value={dupForm.baseCode}
                onChange={(e) => setDupForm({ ...dupForm, baseCode: e.target.value })}
                placeholder="e.g. MCH-101"
                className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Base Asset Name *
              </label>
              <input
                required
                value={dupForm.baseName}
                onChange={(e) => setDupForm({ ...dupForm, baseName: e.target.value })}
                placeholder="e.g. Main Drive Motor (Copy)"
                className="w-full cmms-input px-3 py-2.5 min-h-[42px]"
              />
            </div>
          </div>

          {duplicatePreviewEntries.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Preview of new asset codes
              </div>
              <div className="p-2.5 rounded-[6px] border border-[var(--border-color)] bg-[var(--surface)] space-y-1 max-h-36 overflow-y-auto">
                {duplicatePreviewEntries.slice(0, 6).map((item) => (
                  <div
                    key={item.code}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-mono-tech font-medium text-[var(--accent-text)]">
                      {item.code}
                    </span>
                    <span className="truncate text-[var(--text-primary)]">{item.name}</span>
                  </div>
                ))}
                {duplicatePreviewEntries.length > 6 && (
                  <div className="text-xs text-[var(--text-muted)] pt-0.5">
                    + {duplicatePreviewEntries.length - 6} more copies
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="text-xs text-[var(--text-muted)]">
            Serial numbers are left blank for unique nameplate entry. PM schedules, breakdowns, and history logs are not copied.
          </p>
        </form>
      </ModalShell>

      {/* AI OCR Photo Scan Modal scoped to Machine / Engine */}
      <OcrScannerModal
        isOpen={ocrTargetMachineId !== null}
        onClose={() => setOcrTargetMachineId(null)}
        data={data}
        defaultMachineId={ocrTargetMachineId ?? undefined}
        onCreateComponent={onCreateComponent}
        onCreateSparePart={onCreateSparePart}
        authedFetch={authedFetch}
      />

      {/* Quick Update Spare Part Running Hours Modal */}
      <ModalShell
        isOpen={spHoursEditTarget !== null}
        onClose={() => setSpHoursEditTarget(null)}
        title={spHoursEditTarget ? `Update Running Hours — ${spHoursEditTarget.partNumber}` : 'Update Running Hours'}
        subtitle={
          spHoursEditTarget
            ? `${spHoursEditTarget.name} · Replaced ${spHoursEditTarget.lastReplacedAt || '—'}${
                spHoursEditTarget.lifetimeHours
                  ? ` · Lifetime ${formatRunningHours(spHoursEditTarget.lifetimeHours, 0)} hr`
                  : ''
              }`
            : ''
        }
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSpHoursEditTarget(null)}
              className="px-4 py-2 rounded-[6px] border border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="quick-spare-hours-form"
              disabled={savingSpHours}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[40px] cursor-pointer"
            >
              {savingSpHours ? 'Saving...' : 'Save Hours'}
            </button>
          </div>
        }
      >
        <form id="quick-spare-hours-form" onSubmit={handleSaveSpQuickHours} className="space-y-3 text-xs">
          {spHoursEditError && (
            <div className="p-2.5 rounded-[6px] cmms-badge-critical font-medium">{spHoursEditError}</div>
          )}
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Current Running Hours (since {spHoursEditTarget?.lastReplacedAt || 'installation'})
            </label>
            <input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              autoFocus
              value={spHoursEditValue}
              onChange={(e) => setSpHoursEditValue(e.target.value)}
              placeholder="0"
              className="w-full cmms-input px-3.5 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
            />
          </div>
        </form>
      </ModalShell>

      {/* Reset / Replaced Spare Part Lifetime Modal */}
      <ModalShell
        isOpen={spResetTarget !== null}
        onClose={() => setSpResetTarget(null)}
        title={spResetTarget ? `Reset / Replaced — ${spResetTarget.partNumber}` : 'Reset Spare Part Hours'}
        subtitle={
          spResetTarget
            ? `Resets "${spResetTarget.name}" running hours from ${formatRunningHours(
                getEffectiveSparePartRunningHours(spResetTarget, data.machines, data.components, nowMs),
                1
              )} hr to 0 hr and logs a Spare Part Replacement entry in Machine History.`
            : ''
        }
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSpResetTarget(null)}
              className="px-4 py-2 rounded-[6px] border border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)] min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="reset-spare-lifetime-form"
              disabled={resettingSp}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-medium min-h-[40px] cursor-pointer"
            >
              {resettingSp ? 'Resetting...' : 'Reset & Log History'}
            </button>
          </div>
        }
      >
        <form id="reset-spare-lifetime-form" onSubmit={handleConfirmSpResetLifetime} className="space-y-3 text-xs">
          {spResetError && (
            <div className="p-2.5 rounded-[6px] cmms-badge-critical font-medium">{spResetError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Replacement Date *
              </label>
              <input
                type="date"
                required
                value={spResetForm.installedDate}
                onChange={(e) => setSpResetForm({ ...spResetForm, installedDate: e.target.value })}
                className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
                Lifetime Hours
              </label>
              <input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={spResetForm.lifetimeHours}
                onChange={(e) => setSpResetForm({ ...spResetForm, lifetimeHours: e.target.value })}
                placeholder="Keep or update limit"
                className="w-full cmms-input px-3 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Replacement Part / Batch Ref
            </label>
            <input
              value={spResetForm.partReference}
              onChange={(e) => setSpResetForm({ ...spResetForm, partReference: e.target.value })}
              placeholder="e.g. SKF-7210 / Batch #2026-12"
              className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
            />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1.5">
              Replacement Notes
            </label>
            <textarea
              rows={2}
              value={spResetForm.notes}
              onChange={(e) => setSpResetForm({ ...spResetForm, notes: e.target.value })}
              placeholder="Reason for replacement, wear condition, technician notes..."
              className="w-full cmms-input px-3 py-2"
            />
          </div>
        </form>
      </ModalShell>
    </div>
  );
};
