import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  FileText,
  Flame,
  Folder,
  Gauge,
  History,
  Layers,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  ComponentItem,
  Machine,
  NavSectionId,
  PlantStateData,
  PreventiveSchedule,
  Section,
  SparePart,
  computeRunningHourPmStatus,
} from '../types.ts';
import {
  BreadcrumbBar,
  BreadcrumbSegment,
  ConfirmDeleteDialog,
  EmptyState,
  FolderCard,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

export interface AssetFolderSelection {
  sectionId?: number | null;
  machineId?: number | null;
  componentId?: number | null;
  machineSubTab?: 'components' | 'spares' | 'breakdowns' | 'daily' | 'pm' | 'history' | 'docs';
  viewMode?: 'folders' | 'catalog';
}

interface AssetsScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  initialFocus?: AssetFolderSelection | null;
  onClearInitialFocus?: () => void;
  onNavigate?: (section: NavSectionId) => void;
  onCreateSection: (payload: any) => Promise<void>;
  onUpdateSection: (id: number, payload: any) => Promise<void>;
  onDeleteSection: (id: number) => Promise<void>;
  onCreateMachine: (payload: any) => Promise<void>;
  onUpdateMachine: (id: number, payload: any) => Promise<void>;
  onDeleteMachine: (id: number) => Promise<void>;
  onUpdateRunningHours: (id: number, operatingHours: number) => Promise<void>;
  onCreateComponent: (payload: any) => Promise<void>;
  onUpdateComponent: (id: number, payload: any) => Promise<void>;
  onDeleteComponent: (id: number) => Promise<void>;
  onCreateSparePart: (payload: any) => Promise<void>;
  onUpdateSparePart: (id: number, payload: any) => Promise<void>;
  onDeleteSparePart: (id: number) => Promise<void>;
  onCreatePreventiveSchedule: (payload: any) => Promise<void>;
  onUpdatePreventiveSchedule: (id: number, payload: any) => Promise<void>;
  onDeletePreventiveSchedule: (id: number) => Promise<void>;
  onCompletePreventiveSchedule: (id: number, payload: any) => Promise<void>;
}

type ModalEntityType = 'section' | 'machine' | 'component' | 'spare_part' | null;

type DeleteTarget =
  | { type: 'section'; id: number; name: string; code: string }
  | { type: 'machine'; id: number; name: string; code: string }
  | { type: 'component'; id: number; name: string; code: string }
  | { type: 'spare_part'; id: number; name: string; code: string }
  | { type: 'schedule'; id: number; name: string; code: string }
  | null;

const PM_INTERVAL_PRESETS = [250, 500, 1000, 2000, 4000, 8000];

export const AssetsScreen: React.FC<AssetsScreenProps> = ({
  data,
  companyName,
  companyCode,
  initialFocus,
  onClearInitialFocus,
  onNavigate,
  onCreateSection,
  onUpdateSection,
  onDeleteSection,
  onCreateMachine,
  onUpdateMachine,
  onDeleteMachine,
  onUpdateRunningHours,
  onCreateComponent,
  onUpdateComponent,
  onDeleteComponent,
  onCreateSparePart,
  onUpdateSparePart,
  onDeleteSparePart,
  onCreatePreventiveSchedule,
  onUpdatePreventiveSchedule,
  onDeletePreventiveSchedule,
  onCompletePreventiveSchedule,
}) => {
  const [viewMode, setViewMode] = useState<'folders' | 'catalog'>('folders');
  const [catalogTab, setCatalogTab] = useState<
    'sections' | 'machines' | 'components' | 'spare_parts'
  >('machines');

  // Strict progressive folder hierarchy state: Sections -> Section -> Machine -> Component
  const [selectedSectionId, setSelectedSectionId] = useState<number | null>(null);
  const [selectedMachineId, setSelectedMachineId] = useState<number | null>(null);
  const [selectedComponentId, setSelectedComponentId] = useState<number | null>(null);
  const [machineFolderTab, setMachineFolderTab] = useState<
    'components' | 'spares' | 'breakdowns' | 'daily' | 'pm' | 'history' | 'docs'
  >('components');

  const [searchQuery, setSearchQuery] = useState('');
  const [modalType, setModalType] = useState<ModalEntityType>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Inline Running Hour meter state for active machine
  const [runningHrInput, setRunningHrInput] = useState<string>('');
  const [savingRunningHr, setSavingRunningHr] = useState(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [deleting, setDeleting] = useState(false);

  // Scheduled Maintenance modal (Create/Edit inside Machine Hub)
  const [pmModalOpen, setPmModalOpen] = useState(false);
  const [editingPmId, setEditingPmId] = useState<number | null>(null);
  const [pmError, setPmError] = useState<string | null>(null);
  const [pmForm, setPmForm] = useState({
    scheduleCode: '',
    machineId: 0,
    title: '',
    intervalHours: 500,
    nextDueRunningHr: 500,
    assignedEngineer: '',
    nextDueDate: new Date().toISOString().slice(0, 10),
    estimatedHours: 4,
    notes: '',
  });

  // Complete Maintenance modal
  const [completingPm, setCompletingPm] = useState<PreventiveSchedule | null>(null);
  const [completeForm, setCompleteForm] = useState({
    runningHrAtCompletion: 0,
    eventDate: new Date().toISOString().slice(0, 10),
    technician: '',
    notes: '',
    partsUsedText: '',
    selectedPartId: 0,
    selectedPartQty: 1,
  });
  const [usedPartsList, setUsedPartsList] = useState<{ sparePartId: number; qty: number }[]>([]);

  // Sync external folder drill-down requests
  useEffect(() => {
    if (!initialFocus) return;
    if (initialFocus.viewMode) setViewMode(initialFocus.viewMode);
    if (initialFocus.machineId) {
      const m = data.machines.find((x) => x.id === initialFocus.machineId);
      setSelectedSectionId(m?.sectionId || initialFocus.sectionId || null);
      setSelectedMachineId(initialFocus.machineId);
      setSelectedComponentId(initialFocus.componentId || null);
      if (initialFocus.machineSubTab) setMachineFolderTab(initialFocus.machineSubTab);
      setViewMode('folders');
    } else if (initialFocus.sectionId !== undefined) {
      setSelectedSectionId(initialFocus.sectionId || null);
      setSelectedMachineId(null);
      setSelectedComponentId(null);
      setViewMode('folders');
    }
    onClearInitialFocus?.();
  }, [initialFocus, data.machines, onClearInitialFocus]);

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

  useEffect(() => {
    if (activeMachine) {
      setRunningHrInput(String(activeMachine.operatingHours ?? 0));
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
    condition: 'Optimal',
    installedDate: new Date().toISOString().slice(0, 10),
  });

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
  });

  const getStockQtyForPart = (partId: number) =>
    data.spareStock.find((s) => s.sparePartId === partId)?.quantityOnHand ?? 0;

  const getBinForPart = (partId: number) =>
    data.spareStock.find((s) => s.sparePartId === partId)?.binLocation ?? 'BIN-01';

  const openCreateModal = (type: ModalEntityType) => {
    setEditingId(null);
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
      setMchForm({
        code: `MCH-${String(101 + data.machines.length)}`,
        name: '',
        sectionId: selectedSectionId || data.sections[0]?.id || 0,
        manufacturer: '',
        modelNumber: '',
        serialNumber: `SN-${Math.floor(100000 + Math.random() * 900000)}`,
        criticality: 'Critical',
        status: 'Running',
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
        condition: 'Optimal',
        installedDate: new Date().toISOString().slice(0, 10),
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
      departmentId: sec.departmentId || data.departments[0]?.id || 0,
      supervisor: sec.supervisor || '',
      floorZone: sec.floorZone || '',
      status: sec.status || 'Operational',
    });
    setModalType('section');
  };

  const openEditMachine = (m: Machine) => {
    setEditingId(m.id);
    setFormStep(0);
    setFormError(null);
    setMchForm({
      code: m.code,
      name: m.name,
      sectionId: m.sectionId,
      manufacturer: m.manufacturer || '',
      modelNumber: m.modelNumber || '',
      serialNumber: m.serialNumber || '',
      criticality: m.criticality || 'Critical',
      status: m.status || 'Running',
      operatingHours: m.operatingHours || 0,
      installedDate: m.installedDate || new Date().toISOString().slice(0, 10),
    });
    setModalType('machine');
  };

  const openEditComponent = (c: ComponentItem) => {
    setEditingId(c.id);
    setFormStep(0);
    setFormError(null);
    setCmpForm({
      code: c.code,
      name: c.name,
      machineId: c.machineId,
      category: c.category || 'Mechanical',
      specification: c.specification || '',
      condition: c.condition || 'Optimal',
      installedDate: c.installedDate || new Date().toISOString().slice(0, 10),
    });
    setModalType('component');
  };

  const openEditSparePart = (sp: SparePart) => {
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
        setFormError('Please specify the Floor Zone and Section Supervisor.');
        return false;
      }
    } else if (modalType === 'machine') {
      if (formStep === 0 && (!mchForm.code.trim() || !mchForm.name.trim())) {
        setFormError('Please enter a Machine Code and Machine Name.');
        return false;
      }
      if (formStep === 1 && (!mchForm.manufacturer.trim() || !mchForm.modelNumber.trim())) {
        setFormError('Please provide the OEM Manufacturer and Model Number.');
        return false;
      }
    } else if (modalType === 'component') {
      if (formStep === 0 && (!cmpForm.code.trim() || !cmpForm.name.trim())) {
        setFormError('Please enter a Component Code and Component Name.');
        return false;
      }
      if (formStep === 1 && !cmpForm.specification.trim()) {
        setFormError('Please provide the Component Technical Specification.');
        return false;
      }
    } else if (modalType === 'spare_part') {
      if (formStep === 0 && (!spForm.partNumber.trim() || !spForm.name.trim())) {
        setFormError('Please enter a Part Number and Part Name.');
        return false;
      }
      if (formStep === 1 && (!spForm.binLocation.trim() || spForm.unitCost < 0)) {
        setFormError('Please enter a valid Bin Location and Unit Cost.');
        return false;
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
        const payload = {
          ...mchForm,
          sectionId: Number(mchForm.sectionId) || selectedSectionId || data.sections[0]?.id || 1,
          operatingHours: Math.max(0, Number(mchForm.operatingHours) || 0),
        };
        if (editingId) await onUpdateMachine(editingId, payload);
        else await onCreateMachine(payload);
      } else if (modalType === 'component') {
        const payload = {
          ...cmpForm,
          machineId: Number(cmpForm.machineId) || selectedMachineId || data.machines[0]?.id || 1,
        };
        if (editingId) await onUpdateComponent(editingId, payload);
        else await onCreateComponent(payload);
      } else if (modalType === 'spare_part') {
        const payload = {
          ...spForm,
          componentId: Number(spForm.componentId) || null,
          machineId: Number(spForm.machineId) || null,
          installedQty: Math.max(1, Number(spForm.installedQty) || 1),
          unitCost: Math.max(0, Number(spForm.unitCost) || 0),
          minStockLevel: Math.max(0, Number(spForm.minStockLevel) || 0),
          leadTimeDays: Math.max(0, Number(spForm.leadTimeDays) || 7),
          initialStock: Math.max(0, Number(spForm.initialStock) || 0),
          availableStock: Math.max(0, Number(spForm.initialStock) || 0),
        };
        if (editingId) await onUpdateSparePart(editingId, payload);
        else await onCreateSparePart(payload);
      }
      setModalType(null);
      setEditingId(null);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save record.');
    } finally {
      setSubmitting(false);
    }
  };

  // Scheduled Maintenance handlers inside Machine Hub
  const openAddScheduleModal = (machine: Machine) => {
    const interval = 500;
    const currentHr = machine.operatingHours || 0;
    setEditingPmId(null);
    setPmError(null);
    setPmForm({
      scheduleCode: `PM-${machine.code.slice(-4)}-${String(
        data.preventiveSchedules.filter((p) => p.machineId === machine.id).length + 1
      ).padStart(2, '0')}`,
      machineId: machine.id,
      title: '',
      intervalHours: interval,
      nextDueRunningHr: currentHr + interval,
      assignedEngineer: '',
      nextDueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      estimatedHours: 4,
      notes: '',
    });
    setPmModalOpen(true);
  };

  const openEditScheduleModal = (pm: PreventiveSchedule) => {
    const machine = data.machines.find((m) => m.id === pm.machineId);
    const interval = Number(pm.intervalHours) > 0 ? Number(pm.intervalHours) : 500;
    const nextDue =
      pm.nextDueRunningHr !== undefined && pm.nextDueRunningHr !== null
        ? Number(pm.nextDueRunningHr)
        : (machine?.operatingHours || 0) + interval;
    setEditingPmId(pm.id);
    setPmError(null);
    setPmForm({
      scheduleCode: pm.scheduleCode,
      machineId: pm.machineId,
      title: pm.title,
      intervalHours: interval,
      nextDueRunningHr: nextDue,
      assignedEngineer: pm.assignedEngineer || '',
      nextDueDate: pm.nextDueDate || new Date().toISOString().slice(0, 10),
      estimatedHours: pm.estimatedHours || 4,
      notes: pm.notes || '',
    });
    setPmModalOpen(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setPmError(null);
    if (!pmForm.scheduleCode.trim() || !pmForm.title.trim()) {
      setPmError('Schedule Code and Maintenance Task Title are required.');
      return;
    }
    if (Number(pmForm.intervalHours) <= 0) {
      setPmError('Interval Running Hours must be greater than 0.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        ...pmForm,
        intervalHours: Number(pmForm.intervalHours),
        nextDueRunningHr: Number(pmForm.nextDueRunningHr),
        estimatedHours: Number(pmForm.estimatedHours) || 2,
        frequency: `Every ${pmForm.intervalHours} hr`,
      };
      if (editingPmId) {
        await onUpdatePreventiveSchedule(editingPmId, payload);
      } else {
        await onCreatePreventiveSchedule(payload);
      }
      setPmModalOpen(false);
    } catch (err: any) {
      setPmError(err?.message || 'Failed to save schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  const openCompletePmModal = (pm: PreventiveSchedule) => {
    const machine = data.machines.find((m) => m.id === pm.machineId);
    setCompletingPm(pm);
    setUsedPartsList([]);
    setCompleteForm({
      runningHrAtCompletion: machine?.operatingHours || 0,
      eventDate: new Date().toISOString().slice(0, 10),
      technician: pm.assignedEngineer || '',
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

  // Filtered lists
  const q = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!q) return data.sections;
    return data.sections.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.floorZone.toLowerCase().includes(q) ||
        s.supervisor.toLowerCase().includes(q)
    );
  }, [data.sections, q]);

  const sectionMachines = useMemo(() => {
    const base =
      viewMode === 'folders' && selectedSectionId
        ? data.machines.filter((m) => m.sectionId === selectedSectionId)
        : data.machines;
    if (!q) return base;
    return base.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.manufacturer.toLowerCase().includes(q) ||
        m.modelNumber.toLowerCase().includes(q) ||
        m.serialNumber.toLowerCase().includes(q)
    );
  }, [data.machines, selectedSectionId, viewMode, q]);

  const machineComponents = useMemo(() => {
    const base =
      viewMode === 'folders' && selectedMachineId
        ? data.components.filter((c) => c.machineId === selectedMachineId)
        : data.components;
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
    if (!q) return base;
    return base.filter(
      (sp) =>
        sp.name.toLowerCase().includes(q) ||
        sp.partNumber.toLowerCase().includes(q) ||
        (sp.specification || '').toLowerCase().includes(q) ||
        sp.category.toLowerCase().includes(q)
    );
  }, [data.spareParts, data.components, selectedMachineId, selectedComponentId, viewMode, q]);

  // Strict Breadcrumb: Sections > [Section] > [Machine] > [Component]
  const breadcrumbSegments: BreadcrumbSegment[] = [
    {
      id: 'sections-root',
      label: 'Sections',
      onClick: () => {
        setSelectedSectionId(null);
        setSelectedMachineId(null);
        setSelectedComponentId(null);
        setViewMode('folders');
      },
    },
  ];

  if (viewMode === 'folders') {
    if (activeSection) {
      breadcrumbSegments.push({
        id: `sec-${activeSection.id}`,
        label: activeSection.name,
        onClick: () => {
          setSelectedMachineId(null);
          setSelectedComponentId(null);
        },
      });
    }
    if (activeMachine) {
      breadcrumbSegments.push({
        id: `mch-${activeMachine.id}`,
        label: activeMachine.name,
        onClick: () => {
          setSelectedComponentId(null);
        },
      });
    }
    if (activeComponent) {
      breadcrumbSegments.push({
        id: `cmp-${activeComponent.id}`,
        label: activeComponent.name,
      });
    }
  } else {
    breadcrumbSegments.push({
      id: `catalog-${catalogTab}`,
      label:
        catalogTab === 'sections'
          ? 'All Sections'
          : catalogTab === 'machines'
          ? 'All Machines'
          : catalogTab === 'components'
          ? 'All Components'
          : 'All Spare Parts',
    });
  }

  const handleStepBack =
    viewMode === 'folders' && (selectedComponentId || selectedMachineId || selectedSectionId)
      ? () => {
          if (selectedComponentId) {
            setSelectedComponentId(null);
          } else if (selectedMachineId) {
            setSelectedMachineId(null);
          } else if (selectedSectionId) {
            setSelectedSectionId(null);
          }
        }
      : undefined;

  // Contextual "+ Add" CTA based on folder depth
  const primaryAddAction = () => {
    if (viewMode === 'catalog') {
      if (catalogTab === 'sections') openCreateModal('section');
      else if (catalogTab === 'machines') openCreateModal('machine');
      else if (catalogTab === 'components') openCreateModal('component');
      else openCreateModal('spare_part');
      return;
    }
    if (selectedComponentId) openCreateModal('spare_part');
    else if (selectedMachineId) {
      if (machineFolderTab === 'pm' && activeMachine) openAddScheduleModal(activeMachine);
      else if (machineFolderTab === 'spares') openCreateModal('spare_part');
      else openCreateModal('component');
    } else if (selectedSectionId) openCreateModal('machine');
    else openCreateModal('section');
  };

  const primaryAddLabel = (() => {
    if (viewMode === 'catalog') {
      if (catalogTab === 'sections') return 'Add Section';
      if (catalogTab === 'machines') return 'Add Machine';
      if (catalogTab === 'components') return 'Add Component';
      return 'Add Spare Part';
    }
    if (selectedComponentId) return 'Add Spare Part';
    if (selectedMachineId) {
      if (machineFolderTab === 'pm') return 'Add Schedule';
      if (machineFolderTab === 'spares') return 'Add Spare Part';
      return 'Add Component';
    }
    if (selectedSectionId) return 'Add Machine';
    return 'Add Section';
  })();

  const renderEditDeleteButtons = (
    onEdit: () => void,
    onDelete: () => void,
    label: string
  ) => (
    <div className="inline-flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
        title={`Edit ${label}`}
        aria-label={`Edit ${label}`}
        className="p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--accent-color)]/15 text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        title={`Delete ${label}`}
        aria-label={`Delete ${label}`}
        className="p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-red-500/15 text-[var(--text-secondary)] hover:text-red-500 transition-colors cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const renderModalSubmitLabel = () => {
    if (formStep === 0) return 'Next Step →';
    if (submitting) return editingId ? 'Updating...' : 'Saving...';
    if (editingId) return 'Update';
    if (modalType === 'machine') return 'Add Machine';
    if (modalType === 'component') return 'Add Component';
    if (modalType === 'spare_part') return 'Add Spare Part';
    return 'Save';
  };

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        segments={breadcrumbSegments}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        onBack={handleStepBack}
        rightSlot={
          <div className="inline-flex items-center bg-[var(--bg-primary)] p-0.5 rounded-lg border border-[var(--border-color)]">
            <button
              type="button"
              onClick={() => setViewMode('folders')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'folders'
                  ? 'bg-[var(--accent-color)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Folder Explorer
            </button>
            <button
              type="button"
              onClick={() => setViewMode('catalog')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'catalog'
                  ? 'bg-[var(--accent-color)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Flat Index
            </button>
          </div>
        }
      />

      <PageHeader
        title={
          activeComponent
            ? activeComponent.name
            : activeMachine
            ? activeMachine.name
            : activeSection
            ? activeSection.name
            : 'Plant Sections & Assets'
        }
        description={
          activeComponent
            ? `Component ${activeComponent.code} · Spare Parts & Specifications`
            : activeMachine
            ? `Machine ${activeMachine.code} · ${activeMachine.manufacturer} · Model ${activeMachine.modelNumber}`
            : activeSection
            ? `Section ${activeSection.code} · ${activeSection.floorZone || 'Plant Floor'} · Supervisor: ${activeSection.supervisor || 'Unassigned'}`
            : 'Navigate step-by-step: Sections > Machine > Component > Spare Parts & Maintenance.'
        }
        icon={<Cpu className="w-5 h-5" />}
        actions={
          <>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search current level..."
                className="w-full cmms-input pl-8 pr-7 py-2 text-xs min-h-[40px]"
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
            <button
              type="button"
              onClick={primaryAddAction}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{primaryAddLabel}</span>
            </button>
          </>
        }
      />

      {/* ===================================================================
          MODE 1: STRICT 4-LEVEL PROGRESSIVE FOLDER EXPLORER
         =================================================================== */}
      {viewMode === 'folders' && (
        <>
          {/* LEVEL 1: PLANT SECTIONS */}
          {!selectedSectionId && !selectedMachineId && (
            <div className="space-y-4">
              {filteredSections.length === 0 ? (
                <div className="cmms-card">
                  <EmptyState
                    icon={<Layers className="w-6 h-6" />}
                    title={
                      data.sections.length === 0
                        ? 'No Plant Sections Created Yet'
                        : 'No Matching Sections'
                    }
                    description={
                      data.sections.length === 0
                        ? 'Create your first plant section (e.g., Spinning Bay, CNC Floor, Boiler Room) to organize machines and components.'
                        : 'No sections match your current search term.'
                    }
                    actionLabel={data.sections.length === 0 ? 'Add Section' : 'Clear Search'}
                    onAction={() => {
                      if (data.sections.length === 0) openCreateModal('section');
                      else setSearchQuery('');
                    }}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredSections.map((sec) => {
                    const machinesInSec = data.machines.filter((m) => m.sectionId === sec.id);
                    const machineIds = new Set(machinesInSec.map((m) => m.id));
                    const openBdCount = data.breakdownLogs.filter(
                      (b) =>
                        (b.sectionId === sec.id || machineIds.has(b.machineId)) &&
                        b.status !== 'Resolved' &&
                        b.status !== 'Closed'
                    ).length;
                    const dept = data.departments.find((d) => d.id === sec.departmentId);

                    return (
                      <FolderCard
                        key={sec.id}
                        code={sec.code}
                        title={sec.name}
                        subtitle={`${dept ? `${dept.name} · ` : ''}${sec.floorZone || 'Floor Zone'} · Sup: ${sec.supervisor || 'Unassigned'}`}
                        metaItems={[
                          `${machinesInSec.length} Machines`,
                          `${openBdCount} Open Faults`,
                        ]}
                        badge={
                          <StatusBadge tone={openBdCount > 0 ? 'warning' : 'success'}>
                            {sec.status}
                          </StatusBadge>
                        }
                        actions={renderEditDeleteButtons(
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
                        icon={<Folder className="w-5 h-5" />}
                        onClick={() => {
                          setSelectedSectionId(sec.id);
                          setSelectedMachineId(null);
                          setSelectedComponentId(null);
                          setSearchQuery('');
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* LEVEL 2: MACHINES INSIDE SELECTED SECTION */}
          {selectedSectionId && !selectedMachineId && (
            <div className="space-y-4">
              {activeSection && (
                <div className="cmms-card p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span>
                      Code:{' '}
                      <strong className="font-mono-tech text-[var(--accent-text)]">
                        {activeSection.code}
                      </strong>
                    </span>
                    <span>
                      Zone:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {activeSection.floorZone || '—'}
                      </strong>
                    </span>
                    <span>
                      Supervisor:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {activeSection.supervisor || '—'}
                      </strong>
                    </span>
                    <span>
                      Machines:{' '}
                      <strong className="font-mono-tech text-[var(--text-primary)]">
                        {sectionMachines.length}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone="success">{activeSection.status}</StatusBadge>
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
                </div>
              )}

              {sectionMachines.length === 0 ? (
                <div className="cmms-card">
                  <EmptyState
                    icon={<Cpu className="w-6 h-6" />}
                    title="No Machines in This Section"
                    description="Add a machine to this section folder to track running hours, components, scheduled maintenance, and spare parts."
                    actionLabel="Add Machine"
                    onAction={() => openCreateModal('machine')}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {sectionMachines.map((m) => {
                    const compCount = data.components.filter((c) => c.machineId === m.id).length;
                    const machinePms = data.preventiveSchedules.filter(
                      (p) => p.machineId === m.id
                    );
                    const alertPmCount = machinePms.filter((p) => {
                      const st = computeRunningHourPmStatus(p, m.operatingHours);
                      return st.state === 'due_soon' || st.state === 'overdue';
                    }).length;

                    return (
                      <FolderCard
                        key={m.id}
                        code={m.code}
                        title={m.name}
                        subtitle={`${m.manufacturer || 'OEM'} · ${m.modelNumber || 'Model N/A'} · S/N ${m.serialNumber || '—'}`}
                        metaItems={[
                          `${(m.operatingHours || 0).toLocaleString()} hr Run`,
                          `${compCount} Components`,
                          alertPmCount > 0 ? `${alertPmCount} PM Alert` : `${machinePms.length} PM`,
                        ]}
                        badge={
                          <div className="flex items-center gap-1.5">
                            {alertPmCount > 0 && (
                              <StatusBadge tone="critical">PM Due</StatusBadge>
                            )}
                            <StatusBadge
                              tone={
                                m.status === 'Running'
                                  ? 'success'
                                  : m.status === 'Breakdown'
                                  ? 'critical'
                                  : 'warning'
                              }
                            >
                              {m.status}
                            </StatusBadge>
                          </div>
                        }
                        actions={renderEditDeleteButtons(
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
                        icon={<Cpu className="w-5 h-5" />}
                        onClick={() => {
                          setSelectedMachineId(m.id);
                          setSelectedComponentId(null);
                          setMachineFolderTab('components');
                          setSearchQuery('');
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* LEVEL 3: MACHINE DETAIL HUB + COMPONENTS + SCHEDULED MAINTENANCE */}
          {selectedMachineId && !selectedComponentId && activeMachine && (
            <div className="space-y-4">
              {/* Machine Profile & Running Hour Meter Card */}
              <div className="cmms-card p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                        {activeMachine.code}
                      </span>
                      <StatusBadge
                        tone={
                          activeMachine.status === 'Running'
                            ? 'success'
                            : activeMachine.status === 'Breakdown'
                            ? 'critical'
                            : 'warning'
                        }
                      >
                        {activeMachine.status}
                      </StatusBadge>
                      <StatusBadge
                        tone={activeMachine.criticality === 'Critical' ? 'critical' : 'info'}
                      >
                        {activeMachine.criticality}
                      </StatusBadge>
                      {renderEditDeleteButtons(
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
                    <h3 className="text-base font-bold text-[var(--text-heading)]">
                      {activeMachine.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span>
                        Manufacturer:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {activeMachine.manufacturer || '—'}
                        </strong>
                      </span>
                      <span>
                        Model:{' '}
                        <strong className="font-mono-tech text-[var(--text-primary)]">
                          {activeMachine.modelNumber || '—'}
                        </strong>
                      </span>
                      <span>
                        Serial No.:{' '}
                        <strong className="font-mono-tech text-[var(--text-primary)]">
                          {activeMachine.serialNumber || '—'}
                        </strong>
                      </span>
                      <span>
                        Installed:{' '}
                        <strong className="font-mono-tech text-[var(--text-primary)]">
                          {activeMachine.installedDate || '—'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Hour-Meter Reading & Quick Update */}
                  <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center gap-3">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        <Gauge className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                        <span>Total Running Hr</span>
                      </div>
                      <div className="font-mono-tech text-xl font-bold tabular-nums text-[var(--text-heading)] mt-0.5">
                        {(activeMachine.operatingHours || 0).toLocaleString()} hr
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={runningHrInput}
                        onChange={(e) => setRunningHrInput(e.target.value)}
                        aria-label="Update Total Running Hr"
                        className="w-28 cmms-input px-2.5 py-1.5 text-xs font-mono-tech tabular-nums min-h-[36px]"
                      />
                      <button
                        type="button"
                        disabled={savingRunningHr}
                        onClick={handleSaveRunningHours}
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold min-h-[36px] whitespace-nowrap cursor-pointer"
                      >
                        {savingRunningHr ? 'Updating...' : 'Update Running Hr'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Machine Sub-Tabs */}
                <div className="pt-3 border-t border-[var(--border-color)] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {[
                    {
                      id: 'components',
                      label: 'Components',
                      count: machineComponents.length,
                      icon: Settings2,
                    },
                    {
                      id: 'pm',
                      label: 'Scheduled Maintenance',
                      count: data.preventiveSchedules.filter(
                        (p) => p.machineId === activeMachine.id
                      ).length,
                      icon: CalendarClock,
                    },
                    {
                      id: 'spares',
                      label: 'Spare Parts',
                      count: machineSpareParts.length,
                      icon: Boxes,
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
                      id: 'history',
                      label: 'Maintenance History',
                      count: data.machineHistory.filter((h) => h.machineId === activeMachine.id)
                        .length,
                      icon: History,
                    },
                    {
                      id: 'docs',
                      label: 'Documents',
                      count: data.documents.filter((d) => d.machineId === activeMachine.id).length,
                      icon: FileText,
                    },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = machineFolderTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMachineFolderTab(tab.id as any)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[38px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-color)] text-white'
                            : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                        <span className="font-mono-tech text-[11px] tabular-nums opacity-80">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Components List */}
              {machineFolderTab === 'components' && (
                <div>
                  {machineComponents.length === 0 ? (
                    <div className="cmms-card">
                      <EmptyState
                        icon={<Settings2 className="w-6 h-6" />}
                        title="No Components Installed on This Machine"
                        description="Add mechanical, electrical, hydraulic, or control components installed on this machine to manage their spare parts."
                        actionLabel="Add Component"
                        onAction={() => openCreateModal('component')}
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {machineComponents.map((cmp) => {
                        const partCount = data.spareParts.filter(
                          (sp) => sp.componentId === cmp.id
                        ).length;
                        return (
                          <FolderCard
                            key={cmp.id}
                            code={cmp.code}
                            title={cmp.name}
                            subtitle={cmp.specification}
                            metaItems={[cmp.category, `${partCount} Spare Parts`]}
                            badge={
                              <StatusBadge
                                tone={
                                  cmp.condition === 'Optimal' || cmp.condition === 'Good'
                                    ? 'success'
                                    : 'warning'
                                }
                              >
                                {cmp.condition}
                              </StatusBadge>
                            }
                            actions={renderEditDeleteButtons(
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
                            icon={<Settings2 className="w-5 h-5" />}
                            onClick={() => {
                              setSelectedComponentId(cmp.id);
                              setSearchQuery('');
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Scheduled Maintenance (Running-Hour Countdown & Alerts) */}
              {machineFolderTab === 'pm' && (
                <div className="cmms-card overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-[var(--text-heading)]">
                        Running-Hour Scheduled Maintenance
                      </h4>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Current Hour Meter:{' '}
                        <span className="font-mono-tech font-bold text-[var(--text-primary)]">
                          {(activeMachine.operatingHours || 0).toLocaleString()} hr
                        </span>{' '}
                        &middot; Red alerts trigger at &le; 50 hr left down to negative overdue hours.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAddScheduleModal(activeMachine)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[38px] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Schedule</span>
                    </button>
                  </div>

                  {(() => {
                    const pms = data.preventiveSchedules.filter(
                      (p) => p.machineId === activeMachine.id
                    );
                    if (pms.length === 0) {
                      return (
                        <EmptyState
                          icon={<CalendarClock className="w-6 h-6" />}
                          title="No Scheduled Maintenance Tasks"
                          description="Add running-hour maintenance intervals (e.g., 500 hr, 2000 hr, 8000 hr) to track remaining hours automatically."
                          actionLabel="Add Schedule"
                          onAction={() => openAddScheduleModal(activeMachine)}
                        />
                      );
                    }
                    return (
                      <div className="divide-y divide-[var(--border-color)]">
                        {pms.map((pm) => {
                          const status = computeRunningHourPmStatus(
                            pm,
                            activeMachine.operatingHours
                          );
                          const isAlert =
                            status.state === 'due_soon' || status.state === 'overdue';
                          return (
                            <div
                              key={pm.id}
                              className={`p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                                isAlert ? 'bg-red-500/5' : ''
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                                    {pm.scheduleCode}
                                  </span>
                                  <span className="font-mono-tech text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
                                    Every {status.intervalHours.toLocaleString()} hr
                                  </span>
                                  <StatusBadge
                                    tone={
                                      status.state === 'overdue' || status.state === 'due_soon'
                                        ? 'critical'
                                        : 'success'
                                    }
                                  >
                                    {status.label}
                                  </StatusBadge>
                                </div>
                                <div className="text-sm font-semibold text-[var(--text-primary)]">
                                  {pm.title}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech">
                                  <span>
                                    Next Due: {status.nextDueRunningHr.toLocaleString()} hr
                                  </span>
                                  {pm.lastCompletedRunningHr !== undefined && (
                                    <span>
                                      Last Done: {pm.lastCompletedRunningHr.toLocaleString()} hr
                                    </span>
                                  )}
                                  {pm.assignedEngineer && <span>Eng: {pm.assignedEngineer}</span>}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openCompletePmModal(pm)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold min-h-[36px] cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Complete Maintenance</span>
                                </button>
                                {renderEditDeleteButtons(
                                  () => openEditScheduleModal(pm),
                                  () =>
                                    setDeleteTarget({
                                      type: 'schedule',
                                      id: pm.id,
                                      name: pm.title,
                                      code: pm.scheduleCode,
                                    }),
                                  pm.title
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Machine Spare Parts Tab */}
              {machineFolderTab === 'spares' && (
                <div className="cmms-card overflow-hidden">
                  {machineSpareParts.length === 0 ? (
                    <EmptyState
                      icon={<Boxes className="w-6 h-6" />}
                      title="No Spare Parts Linked to This Machine"
                      description="Add spare parts compatible with this machine or drill into a component to attach parts."
                      actionLabel="Add Spare Part"
                      onAction={() => openCreateModal('spare_part')}
                    />
                  ) : (
                    <div className="divide-y divide-[var(--border-color)]">
                      {machineSpareParts.map((sp) => {
                        const qty = getStockQtyForPart(sp.id);
                        const isLow = qty <= sp.minStockLevel;
                        return (
                          <div
                            key={sp.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                                  {sp.partNumber}
                                </span>
                                <StatusBadge tone={isLow ? 'critical' : 'success'}>
                                  Stock: {qty} {sp.unit}
                                </StatusBadge>
                                <span className="font-mono-tech text-[11px] text-[var(--text-secondary)]">
                                  Installed: {sp.installedQty ?? 1} {sp.unit}
                                </span>
                              </div>
                              <div className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                                {sp.name}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {sp.specification || sp.category} &middot; Min {sp.minStockLevel}{' '}
                                {sp.unit}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <div className="text-right font-mono-tech tabular-nums text-xs font-bold text-[var(--text-primary)]">
                                ${sp.unitCost.toLocaleString()} / {sp.unit}
                              </div>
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
                          icon={<CheckCircle2 className="w-6 h-6 text-emerald-500" />}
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
                                <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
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
                              <div className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                                {bd.failureMode}
                              </div>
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
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {dm.checklistTitle}
                              </div>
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
                <div className="cmms-card overflow-hidden">
                  {(() => {
                    const hist = data.machineHistory.filter(
                      (h) => h.machineId === activeMachine.id
                    );
                    if (hist.length === 0) {
                      return (
                        <EmptyState
                          icon={<History className="w-6 h-6" />}
                          title="No Maintenance History Yet"
                          description="Completed scheduled maintenance and breakdown repairs automatically log here."
                        />
                      );
                    }
                    return (
                      <div className="divide-y divide-[var(--border-color)]">
                        {hist.map((h) => (
                          <div
                            key={h.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2 font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                                <span>{h.eventDate}</span>
                                <span>&middot;</span>
                                <span>{h.eventType}</span>
                                {h.runningHrAtCompletion !== undefined && (
                                  <span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-primary)]">
                                    @ {h.runningHrAtCompletion.toLocaleString()} hr
                                  </span>
                                )}
                              </div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {h.summary}
                              </div>
                              {h.partsReplaced && (
                                <div className="text-xs text-[var(--text-secondary)]">
                                  Parts Used: {h.partsReplaced}
                                </div>
                              )}
                              {h.notes && (
                                <div className="text-xs text-[var(--text-secondary)]">
                                  Notes: {h.notes}
                                </div>
                              )}
                            </div>
                            <div className="text-right font-mono-tech text-xs tabular-nums">
                              <div className="font-bold text-[var(--text-primary)]">
                                ${h.costIncurred.toLocaleString()}
                              </div>
                              <div className="text-[var(--text-secondary)]">{h.technician}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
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
                              <div className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                                {doc.docCode} &middot; {doc.category} &middot; {doc.version}
                              </div>
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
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
          )}

          {/* LEVEL 4: COMPONENT DETAIL & SPARE PARTS */}
          {selectedComponentId && activeComponent && (
            <div className="space-y-4">
              <div className="cmms-card p-5 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                      {activeComponent.code}
                    </span>
                    <StatusBadge
                      tone={
                        activeComponent.condition === 'Optimal' ||
                        activeComponent.condition === 'Good'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {activeComponent.condition}
                    </StatusBadge>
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
                  <h3 className="text-base font-bold text-[var(--text-heading)] mt-1">
                    {activeComponent.name}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {activeComponent.category} &middot; Spec: {activeComponent.specification}{' '}
                    &middot; Installed {activeComponent.installedDate}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openCreateModal('spare_part')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[40px] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Spare Part</span>
                </button>
              </div>

              <div className="cmms-card overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
                  <h4 className="text-sm font-bold text-[var(--text-heading)]">
                    Component Spare Parts ({machineSpareParts.length})
                  </h4>
                </div>
                {machineSpareParts.length === 0 ? (
                  <EmptyState
                    icon={<Boxes className="w-6 h-6" />}
                    title="No Spare Parts Linked to This Component"
                    description="Add spare parts used inside this component to track Part Number, Specification, Installed Qty, and Available Stock."
                    actionLabel="Add Spare Part"
                    onAction={() => openCreateModal('spare_part')}
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          <th className="py-3 px-4">Part Number</th>
                          <th className="py-3 px-4">Part Name</th>
                          <th className="py-3 px-4">Specification</th>
                          <th className="py-3 px-4 text-right">Installed Qty</th>
                          <th className="py-3 px-4 text-right">Available Stock</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)] text-xs">
                        {machineSpareParts.map((sp) => {
                          const qty = getStockQtyForPart(sp.id);
                          const isLow = qty <= sp.minStockLevel;
                          return (
                            <tr
                              key={sp.id}
                              className="hover:bg-[var(--bg-secondary)]/60 transition-colors"
                            >
                              <td className="py-3 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                                {sp.partNumber}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-semibold text-[var(--text-primary)]">
                                  {sp.name}
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  {sp.category} &middot; Bin {getBinForPart(sp.id)}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-[var(--text-secondary)] font-mono-tech">
                                {sp.specification || '—'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono-tech tabular-nums font-semibold text-[var(--text-primary)]">
                                {sp.installedQty ?? 1} {sp.unit}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <StatusBadge tone={isLow ? 'critical' : 'success'}>
                                  {qty} {sp.unit}
                                </StatusBadge>
                              </td>
                              <td className="py-3 px-4 text-right">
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
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* ===================================================================
          MODE 2: FLAT SEARCHABLE CATALOG INDEX (WITH FULL EDIT & DELETE)
         =================================================================== */}
      {viewMode === 'catalog' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'sections', label: 'Sections', count: data.sections.length, icon: Layers },
              { id: 'machines', label: 'Machines', count: data.machines.length, icon: Cpu },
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
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span className="font-mono-tech text-[11px] tabular-nums opacity-85">
                    {tab.count}
                  </span>
                </button>
              );
            })}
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
                <div className="divide-y divide-[var(--border-color)]">
                  {filteredSections.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => {
                        setSelectedSectionId(s.id);
                        setSelectedMachineId(null);
                        setSelectedComponentId(null);
                        setViewMode('folders');
                      }}
                      className="p-4 hover:bg-[var(--bg-secondary)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                          {s.code}
                        </span>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {s.name}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {s.floorZone} &middot; Supervisor: {s.supervisor}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone="success">{s.status}</StatusBadge>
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
                  ))}
                </div>
              ))}

            {catalogTab === 'machines' &&
              (sectionMachines.length === 0 ? (
                <EmptyState
                  title="No Machines Found"
                  description="Register a machine asset or adjust your search query."
                  actionLabel="Add Machine"
                  onAction={() => openCreateModal('machine')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {sectionMachines.map((m) => (
                    <div
                      key={m.id}
                      onClick={() => {
                        setSelectedSectionId(m.sectionId);
                        setSelectedMachineId(m.id);
                        setSelectedComponentId(null);
                        setViewMode('folders');
                      }}
                      className="p-4 hover:bg-[var(--bg-secondary)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                          {m.code}
                        </span>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {m.name}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {m.manufacturer} &middot; {m.modelNumber} ({m.serialNumber}) &middot;{' '}
                          <span className="font-mono-tech">
                            {(m.operatingHours || 0).toLocaleString()} hr
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={m.criticality === 'Critical' ? 'critical' : 'info'}>
                          {m.criticality}
                        </StatusBadge>
                        <StatusBadge
                          tone={
                            m.status === 'Running'
                              ? 'success'
                              : m.status === 'Breakdown'
                              ? 'critical'
                              : 'warning'
                          }
                        >
                          {m.status}
                        </StatusBadge>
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
                  ))}
                </div>
              ))}

            {catalogTab === 'components' &&
              (machineComponents.length === 0 ? (
                <EmptyState
                  title="No Components Found"
                  description="Add sub-components to track machine assemblies."
                  actionLabel="Add Component"
                  onAction={() => openCreateModal('component')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {machineComponents.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => {
                        const parentM = data.machines.find((m) => m.id === c.machineId);
                        setSelectedSectionId(parentM?.sectionId || null);
                        setSelectedMachineId(c.machineId);
                        setSelectedComponentId(c.id);
                        setViewMode('folders');
                      }}
                      className="p-4 hover:bg-[var(--bg-secondary)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                          {c.code}
                        </span>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {c.name}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {c.category} &middot; {c.specification}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          tone={
                            c.condition === 'Optimal' || c.condition === 'Good'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {c.condition}
                        </StatusBadge>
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
                    </div>
                  ))}
                </div>
              ))}

            {catalogTab === 'spare_parts' &&
              (machineSpareParts.length === 0 ? (
                <EmptyState
                  title="No Spare Parts Found"
                  description="Catalog spare parts to track Part Number, Specification, Installed Qty, and Available Stock."
                  actionLabel="Add Spare Part"
                  onAction={() => openCreateModal('spare_part')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {machineSpareParts.map((sp) => {
                    const qty = getStockQtyForPart(sp.id);
                    const isLow = qty <= sp.minStockLevel;
                    return (
                      <div
                        key={sp.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                              {sp.partNumber}
                            </span>
                            <StatusBadge tone={isLow ? 'critical' : 'success'}>
                              Stock: {qty} {sp.unit}
                            </StatusBadge>
                          </div>
                          <div className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                            {sp.name}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            {sp.specification || sp.category} &middot; Installed:{' '}
                            {sp.installedQty ?? 1} {sp.unit} &middot; Min: {sp.minStockLevel}{' '}
                            {sp.unit}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="font-mono-tech text-xs font-bold tabular-nums text-[var(--text-primary)]">
                            ${sp.unitCost.toLocaleString()} / {sp.unit}
                          </div>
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
              ? 'Edit Machine'
              : modalType === 'component'
              ? 'Edit Component'
              : 'Edit Spare Part'
            : modalType === 'section'
            ? 'New Plant Section'
            : modalType === 'machine'
            ? 'Add Machine'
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
                className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] text-xs font-semibold min-h-[40px] cursor-pointer"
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
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="asset-modal-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {renderModalSubmitLabel()}
            </button>
          </>
        }
      >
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
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Section Supervisor *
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Machine Code *
                  </label>
                  <input
                    required
                    value={mchForm.code}
                    onChange={(e) => setMchForm({ ...mchForm, code: e.target.value })}
                    placeholder="e.g. MCH-CNC-101"
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Section Folder
                  </label>
                  <select
                    value={mchForm.sectionId}
                    onChange={(e) =>
                      setMchForm({ ...mchForm, sectionId: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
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
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Machine Name *
                </label>
                <input
                  required
                  value={mchForm.name}
                  onChange={(e) => setMchForm({ ...mchForm, name: e.target.value })}
                  placeholder="e.g. Okuma MULTUS U4000 CNC Turn-Mill"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Status
                  </label>
                  <select
                    value={mchForm.status}
                    onChange={(e) => setMchForm({ ...mchForm, status: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Running">Running</option>
                    <option value="Standby">Standby</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Breakdown">Breakdown</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Total Running Hr
                  </label>
                  <input
                    type="number"
                    min={0}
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Serial Number
                  </label>
                  <input
                    value={mchForm.serialNumber}
                    onChange={(e) => setMchForm({ ...mchForm, serialNumber: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Component Code *
                  </label>
                  <input
                    required
                    value={cmpForm.code}
                    onChange={(e) => setCmpForm({ ...cmpForm, code: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
            </>
          )}

          {modalType === 'component' && formStep === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Condition
                  </label>
                  <select
                    value={cmpForm.condition}
                    onChange={(e) => setCmpForm({ ...cmpForm, condition: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Optimal">Optimal</option>
                    <option value="Good">Good</option>
                    <option value="Wear Warning">Wear Warning</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Technical Specification *
                </label>
                <input
                  required
                  value={cmpForm.specification}
                  onChange={(e) => setCmpForm({ ...cmpForm, specification: e.target.value })}
                  placeholder="e.g. 22 kW / 12,000 RPM Servo Motor"
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                />
              </div>
            </>
          )}

          {modalType === 'spare_part' && formStep === 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Part Number *
                  </label>
                  <input
                    required
                    value={spForm.partNumber}
                    onChange={(e) => setSpForm({ ...spForm, partNumber: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Specification
                </label>
                <input
                  value={spForm.specification}
                  onChange={(e) => setSpForm({ ...spForm, specification: e.target.value })}
                  placeholder="e.g. 7210 BECBP · 50x90x20 mm"
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Linked Machine
                  </label>
                  <select
                    value={spForm.machineId}
                    onChange={(e) =>
                      setSpForm({ ...spForm, machineId: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value={0}>General Plant Stock</option>
                    {data.machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Linked Component
                  </label>
                  <select
                    value={spForm.componentId}
                    onChange={(e) =>
                      setSpForm({ ...spForm, componentId: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value={0}>None / Machine-Wide</option>
                    {data.components.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {modalType === 'spare_part' && formStep === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Installed Qty *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={spForm.installedQty}
                    onChange={(e) =>
                      setSpForm({ ...spForm, installedQty: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Unit
                  </label>
                  <input
                    value={spForm.unit}
                    onChange={(e) => setSpForm({ ...spForm, unit: e.target.value })}
                    placeholder="PCS"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
            </>
          )}
        </form>
      </ModalShell>

      {/* ===================================================================
          ADD / EDIT RUNNING-HOUR SCHEDULE MODAL
         =================================================================== */}
      <ModalShell
        isOpen={pmModalOpen}
        onClose={() => setPmModalOpen(false)}
        title={editingPmId ? 'Edit Scheduled Maintenance' : 'Add Scheduled Maintenance'}
        subtitle={
          activeMachine
            ? `${activeMachine.code} — Current Hour Meter: ${(activeMachine.operatingHours || 0).toLocaleString()} hr`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setPmModalOpen(false)}
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="asset-pm-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {submitting ? 'Saving...' : editingPmId ? 'Update' : 'Save Schedule'}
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
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                Schedule Code *
              </label>
              <input
                required
                value={pmForm.scheduleCode}
                onChange={(e) => setPmForm({ ...pmForm, scheduleCode: e.target.value })}
                className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
              Maintenance Task Title *
            </label>
            <input
              required
              value={pmForm.title}
              onChange={(e) => setPmForm({ ...pmForm, title: e.target.value })}
              placeholder="e.g. 500 Hr Oil & Filter Change / 2000 Hr Gearbox Overhaul"
              className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
              Interval Presets (Running Hours)
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {PM_INTERVAL_PRESETS.map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  onClick={() => {
                    const currentHr = activeMachine?.operatingHours || 0;
                    setPmForm({
                      ...pmForm,
                      intervalHours: hrs,
                      nextDueRunningHr: editingPmId ? pmForm.nextDueRunningHr : currentHr + hrs,
                    });
                  }}
                  className={`px-2.5 py-1 rounded-md font-mono-tech text-xs font-semibold border cursor-pointer ${
                    Number(pmForm.intervalHours) === hrs
                      ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                  }`}
                >
                  {hrs.toLocaleString()} hr
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Interval (hr) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={pmForm.intervalHours}
                  onChange={(e) => {
                    const hrs = Number(e.target.value) || 0;
                    const currentHr = activeMachine?.operatingHours || 0;
                    setPmForm({
                      ...pmForm,
                      intervalHours: hrs,
                      nextDueRunningHr: editingPmId ? pmForm.nextDueRunningHr : currentHr + hrs,
                    });
                  }}
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Next Due Running Hr *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={pmForm.nextDueRunningHr}
                  onChange={(e) =>
                    setPmForm({ ...pmForm, nextDueRunningHr: Number(e.target.value) })
                  }
                  className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
        title={`Complete Maintenance · ${completingPm?.scheduleCode || ''}`}
        subtitle={
          completingPm
            ? `${completingPm.title} · Interval: Every ${completingPm.intervalHours || 500} hr`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setCompletingPm(null)}
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="complete-pm-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Complete Maintenance'}
            </button>
          </>
        }
      >
        <form id="complete-pm-form" onSubmit={handleConfirmCompletePm} className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Next Target After Completion:</span>
            <span className="font-mono-tech font-bold text-[var(--accent-text)]">
              {(
                (Number(completeForm.runningHrAtCompletion) || 0) +
                (Number(completingPm?.intervalHours) || 500)
              ).toLocaleString()}{' '}
              hr
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
              <label className="block font-semibold text-[var(--text-secondary)]">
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
                  className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--accent-color)]/15 text-[var(--text-primary)] font-semibold min-h-[38px] cursor-pointer"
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
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
    </div>
  );
};
