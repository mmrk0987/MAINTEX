import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flame,
  Gauge,
  History,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  BreakdownLog,
  Machine,
  NavSectionId,
  PLANT_SHIFTS,
  PlantStateData,
  PreventiveSchedule,
  computeRunningHourPmStatus,
  formatElapsedSession,
  formatRunningHours,
  getEffectiveMachineRunningHours,
  sanitizeAssetType,
} from '../types.ts';
import {
  BreadcrumbBar,
  ConfirmDeleteDialog,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

interface MaintenanceScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number) => void;
  onLogBreakdown: (payload: any) => Promise<void>;
  onUpdateBreakdownStatus: (id: number, status: string, actionTaken: string) => Promise<void>;
  onLogDailyMaintenance: (payload: any) => Promise<void>;
  onCreatePreventiveSchedule: (payload: any) => Promise<void>;
  onUpdatePreventiveSchedule: (id: number, payload: any) => Promise<void>;
  onDeletePreventiveSchedule: (id: number) => Promise<void>;
  onCompletePreventiveSchedule: (id: number, payload: any) => Promise<void>;
  onUpdateRunningHours: (machineId: number, operatingHours: number) => Promise<void>;
  onToggleMachineStatus?: (machineId: number, status: string) => Promise<void>;
}



export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onOpenMachineFolder,
  onLogBreakdown,
  onUpdateBreakdownStatus,
  onLogDailyMaintenance,
  onCreatePreventiveSchedule,
  onUpdatePreventiveSchedule,
  onDeletePreventiveSchedule,
  onCompletePreventiveSchedule,
  onUpdateRunningHours,
  onToggleMachineStatus,
}) => {
  const [subTab, setSubTab] = useState<'breakdowns' | 'daily' | 'preventive' | 'history'>(
    'preventive'
  );
  const [machineFilterId, setMachineFilterId] = useState<number>(0);
  const [showModal, setShowModal] = useState(false);
  const [editingPmId, setEditingPmId] = useState<number | null>(null);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pmRemainingManuallyEdited, setPmRemainingManuallyEdited] = useState(false);
  const [togglingStatusId, setTogglingStatusId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasAnyRunningMachine = useMemo(
    () => data.machines.some((m) => m.status === 'Running' && m.lastStartedAt),
    [data.machines]
  );

  useEffect(() => {
    setNowMs(Date.now());
    if (!hasAnyRunningMachine) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasAnyRunningMachine]);

  // Resolve breakdown modal
  const [resolvingBd, setResolvingBd] = useState<BreakdownLog | null>(null);
  const [resolveActionText, setResolveActionText] = useState(
    'Replaced faulty assembly, tested under full load, restored to production.'
  );

  // Complete PM modal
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

  // Delete Schedule confirmation
  const [deletingPm, setDeletingPm] = useState<PreventiveSchedule | null>(null);

  // Update Running Hr modal
  const [hourMeterModalMachineId, setHourMeterModalMachineId] = useState<number | null>(null);
  const [hourMeterValue, setHourMeterValue] = useState<number>(0);

  const [bdForm, setBdForm] = useState({
    ticketCode: `BD-${new Date().getFullYear()}-${String(data.breakdownLogs.length + 1).padStart(3, '0')}`,
    machineId: data.machines[0]?.id || 0,
    sectionId: data.machines[0]?.sectionId || data.sections[0]?.id || 0,
    severity: 'Critical',
    failureMode: '',
    rootCause: '',
    workDescription: '',
    assignedTechnician: '',
    downtimeMinutes: 0,
  });

  const [dmForm, setDmForm] = useState({
    machineId: data.machines[0]?.id || 0,
    checklistTitle: '',
    shift: PLANT_SHIFTS[0] as string,
    operatorName: '',
    lubricationOk: true,
    pressureBar: '',
    temperatureCelsius: '',
    vibrationMmS: '',
    workDescription: '',
    remarks: '',
    status: 'Completed',
  });

  const [pmForm, setPmForm] = useState({
    counterNumber: 1,
    scheduleCode: 'Counter 1',
    machineId: data.machines[0]?.id || 0,
    title: '',
    intervalHours: 2000,
    remainingHours: '2000',
    assignedEngineer: '',
    nextDueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    estimatedHours: 4,
    workDescription: '',
    notes: '',
  });

  const getStockQtyForPart = (partId: number) =>
    data.spareStock.find((s) => s.sparePartId === partId)?.quantityOnHand ?? 0;

  const openCreateModal = () => {
    setEditingPmId(null);
    setFormStep(0);
    setFormError(null);
    const defaultMachine =
      (machineFilterId ? data.machines.find((m) => m.id === machineFilterId) : data.machines[0]) ||
      data.machines[0];
    if (subTab === 'breakdowns') {
      setBdForm({
        ticketCode: `BD-${new Date().getFullYear()}-${String(data.breakdownLogs.length + 1).padStart(3, '0')}`,
        machineId: defaultMachine?.id || 0,
        sectionId: defaultMachine?.sectionId || data.sections[0]?.id || 0,
        severity: 'Critical',
        failureMode: '',
        rootCause: '',
        workDescription: '',
        assignedTechnician: '',
        downtimeMinutes: 0,
      });
    } else if (subTab === 'daily') {
      setDmForm({
        machineId: defaultMachine?.id || 0,
        checklistTitle: '',
        shift: PLANT_SHIFTS[0],
        operatorName: '',
        lubricationOk: true,
        pressureBar: '',
        temperatureCelsius: '',
        vibrationMmS: '',
        workDescription: '',
        remarks: '',
        status: 'Completed',
      });
    } else if (subTab === 'preventive') {
      const interval = 2000;
      const targetMachineId = defaultMachine?.id || 0;
      const existingForMachine = data.preventiveSchedules.filter(
        (p) => p.machineId === targetMachineId
      );
      const nextNum =
        Math.max(
          existingForMachine.length,
          existingForMachine.reduce((mx, p) => Math.max(mx, Number(p.counterNumber) || 0), 0)
        ) + 1;
      setPmRemainingManuallyEdited(false);
      setPmForm({
        counterNumber: nextNum,
        scheduleCode: `Counter ${nextNum}`,
        machineId: targetMachineId,
        title: '',
        intervalHours: interval,
        remainingHours: String(interval),
        assignedEngineer: '',
        nextDueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        estimatedHours: 4,
        workDescription: '',
        notes: '',
      });
    }
    setShowModal(true);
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
    setFormStep(0);
    setFormError(null);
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
    setSubTab('preventive');
    setShowModal(true);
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
      selectedPartId: data.spareParts[0]?.id || 0,
      selectedPartQty: 1,
    });
  };

  const getMachineObj = (id: number): Machine | undefined =>
    data.machines.find((x) => x.id === id);

  const getMachineLabel = (id: number) => {
    const m = data.machines.find((x) => x.id === id);
    return m ? `${m.code} [${sanitizeAssetType(m.assetType)}] — ${m.name}` : `Asset #${id}`;
  };

  const getMachineHours = (id: number) => {
    const m = data.machines.find((x) => x.id === id);
    return m ? getEffectiveMachineRunningHours(m, nowMs) : 0;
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

  const filteredBreakdowns = useMemo(
    () =>
      machineFilterId
        ? data.breakdownLogs.filter((b) => b.machineId === machineFilterId)
        : data.breakdownLogs,
    [data.breakdownLogs, machineFilterId]
  );

  const filteredDaily = useMemo(
    () =>
      machineFilterId
        ? data.dailyMaintenance.filter((d) => d.machineId === machineFilterId)
        : data.dailyMaintenance,
    [data.dailyMaintenance, machineFilterId]
  );

  const filteredPm = useMemo(
    () =>
      machineFilterId
        ? data.preventiveSchedules.filter((p) => p.machineId === machineFilterId)
        : data.preventiveSchedules,
    [data.preventiveSchedules, machineFilterId]
  );

  const filteredHistory = useMemo(
    () =>
      machineFilterId
        ? data.machineHistory.filter((h) => h.machineId === machineFilterId)
        : data.machineHistory,
    [data.machineHistory, machineFilterId]
  );

  const validateStep = (): boolean => {
    setFormError(null);
    if (subTab === 'breakdowns') {
      if (formStep === 0 && !bdForm.ticketCode.trim()) {
        setFormError('Ticket Code is required.');
        return false;
      }
      if (formStep === 1 && !bdForm.failureMode.trim()) {
        setFormError('Please describe the Failure Mode.');
        return false;
      }
    } else if (subTab === 'daily') {
      if (formStep === 0 && !dmForm.checklistTitle.trim()) {
        setFormError('Please enter a Checklist Title.');
        return false;
      }
    } else if (subTab === 'preventive') {
      if (formStep === 0 && (!pmForm.scheduleCode.trim() || !pmForm.title.trim())) {
        setFormError('Counter Label and Counter Name are required.');
        return false;
      }
      if (formStep === 1 && Number(pmForm.intervalHours) <= 0) {
        setFormError('Interval Hours must be greater than 0.');
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep()) return;
    if (formStep === 0) {
      setFormStep(1);
      return;
    }

    setSubmitting(true);
    try {
      if (subTab === 'breakdowns') {
        await onLogBreakdown({
          ...bdForm,
          machineId: Number(bdForm.machineId),
          sectionId: Number(bdForm.sectionId),
          downtimeMinutes: Number(bdForm.downtimeMinutes),
        });
      } else if (subTab === 'daily') {
        await onLogDailyMaintenance({
          ...dmForm,
          machineId: Number(dmForm.machineId),
        });
      } else if (subTab === 'preventive') {
        const intervalHrs = Math.max(1, Number(pmForm.intervalHours) || 500);
        const parsedRemaining =
          pmForm.remainingHours.trim() === '' || !Number.isFinite(Number(pmForm.remainingHours))
            ? intervalHrs
            : Number(pmForm.remainingHours);
        const payload = {
          counterNumber: pmForm.counterNumber,
          scheduleCode: pmForm.scheduleCode.trim() || `Counter ${pmForm.counterNumber}`,
          machineId: Number(pmForm.machineId),
          title: pmForm.title.trim(),
          intervalHours: intervalHrs,
          remainingHours: parsedRemaining,
          assignedEngineer: pmForm.assignedEngineer,
          nextDueDate: pmForm.nextDueDate,
          frequency: `Every ${intervalHrs} hr`,
          estimatedHours: Number(pmForm.estimatedHours) || 4,
          workDescription: pmForm.workDescription.trim(),
          notes: pmForm.notes,
        };
        if (editingPmId) {
          await onUpdatePreventiveSchedule(editingPmId, payload);
        } else {
          await onCreatePreventiveSchedule(payload);
        }
      }
      setShowModal(false);
      setEditingPmId(null);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save record.');
    } finally {
      setSubmitting(false);
    }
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

  const subTabLabel =
    subTab === 'breakdowns'
      ? 'Breakdown Logs'
      : subTab === 'daily'
      ? 'Daily Inspections'
      : subTab === 'preventive'
      ? 'Scheduled Maintenance'
      : 'Machine History';

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        segments={[
          {
            id: 'maint',
            label: 'Maintenance',
            onClick: machineFilterId ? () => setMachineFilterId(0) : undefined,
          },
          { id: `maint-${subTab}`, label: subTabLabel },
          ...(machineFilterId
            ? [{ id: `mch-${machineFilterId}`, label: getMachineLabel(machineFilterId) }]
            : []),
        ]}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        onBack={machineFilterId ? () => setMachineFilterId(0) : undefined}
      />

      <PageHeader
        title="Maintenance"
        description="Scheduled counters, breakdowns, daily checks, and history."
        icon={<Wrench className="w-5 h-5" />}
        actions={
          <>
            <select
              value={machineFilterId}
              onChange={(e) => setMachineFilterId(Number(e.target.value))}
              aria-label="Filter by machine or engine"
              className="cmms-input px-3 py-2 text-xs min-h-[40px] max-w-[240px]"
            >
              <option value={0}>All Machines &amp; Engines ({data.machines.length})</option>
              {data.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} [{sanitizeAssetType(m.assetType)}] — {m.name}
                </option>
              ))}
            </select>
            {subTab !== 'history' && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {subTab === 'breakdowns'
                    ? 'Log Breakdown'
                    : subTab === 'daily'
                    ? 'Record Daily Check'
                    : 'Add Schedule'}
                </span>
              </button>
            )}
          </>
        }
      />

      {/* Sub-Tabs */}
      <div className="overflow-x-auto no-scrollbar pb-1">
        <div className="inline-flex items-center gap-2 min-w-max">
          {[
            {
              id: 'preventive',
              label: 'Scheduled Maintenance',
              count: filteredPm.length,
              icon: CalendarClock,
            },
            {
              id: 'breakdowns',
              label: 'Breakdown Logs',
              count: filteredBreakdowns.length,
              icon: Flame,
            },
            {
              id: 'daily',
              label: 'Daily Inspections',
              count: filteredDaily.length,
              icon: ClipboardCheck,
            },
            {
              id: 'history',
              label: 'Machine History',
              count: filteredHistory.length,
              icon: History,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as any)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[6px] text-xs font-semibold whitespace-nowrap shrink-0 border min-h-[40px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span className="font-mono-tech text-xs tabular-nums opacity-85">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="cmms-card overflow-hidden">
        {subTab === 'preventive' &&
          (filteredPm.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-6 h-6" />}
              title="No Scheduled Maintenance Tasks"
              description="Add running-hour maintenance intervals (e.g., 500 hr, 2000 hr, 8000 hr) to track countdowns and overdue alerts."
              actionLabel="Add Schedule"
              onAction={openCreateModal}
            />
          ) : (
            <>
              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-[var(--border-color)]">
                {filteredPm.map((pm, idx) => {
                  const machine = getMachineObj(pm.machineId);
                  const currentHr = getMachineHours(pm.machineId);
                  const isRunning = machine?.status === 'Running';
                  const elapsedSession = isRunning
                    ? formatElapsedSession(machine?.lastStartedAt, nowMs)
                    : null;
                  const status = computeRunningHourPmStatus(pm, currentHr);
                  const isAlert = status.state === 'due_soon' || status.state === 'overdue';
                  const counterLabel = pm.counterNumber
                    ? `Counter ${pm.counterNumber}`
                    : pm.scheduleCode || `Counter ${idx + 1}`;
                  return (
                    <div
                      key={pm.id}
                      className={`p-4 space-y-2 ${isAlert ? 'bg-red-500/5' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[15px] font-semibold text-[var(--text-heading)]">
                            {pm.title}
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenMachineFolder?.(pm.machineId)}
                            className="text-xs font-normal text-[var(--accent-text)] hover:underline cursor-pointer mt-0.5 block"
                          >
                            {machine ? machine.name : getMachineLabel(pm.machineId)}
                          </button>
                          <div className="font-mono-tech text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                            {counterLabel} &middot; Every {status.intervalHours.toLocaleString()} hr
                            {(pm.workDescription || pm.notes) ? ` · ${pm.workDescription || pm.notes}` : ''}
                          </div>
                        </div>
                        <StatusBadge tone={isAlert ? 'critical' : 'success'}>
                          {status.label}
                        </StatusBadge>
                      </div>
                      <div className="font-mono-tech text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2.5 tabular-nums">
                        <span>Run: {formatRunningHours(currentHr, 1)} hr</span>
                        <span>Target: {formatRunningHours(status.nextDueRunningHr, 1)} hr</span>
                        <span
                          className="font-semibold"
                          style={{
                            color: isRunning ? 'var(--status-success)' : 'var(--text-muted)',
                          }}
                        >
                          {isRunning ? 'Counting' : `Paused (${machine?.status || 'Stopped'})`}
                        </span>
                        {elapsedSession && (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            +{elapsedSession}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {onToggleMachineStatus && machine && (
                          <button
                            type="button"
                            disabled={togglingStatusId === machine.id}
                            onClick={() =>
                              handleToggleMachineRunStop(
                                machine,
                                isRunning ? 'Stopped' : 'Running'
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] cursor-pointer ${
                              isRunning
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                : 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                            }`}
                          >
                            {isRunning ? (
                              <>
                                <Pause className="w-3.5 h-3.5" />
                                <span>Stop {sanitizeAssetType(machine.assetType)}</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>Start {sanitizeAssetType(machine.assetType)}</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCompletePmModal(pm)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[36px] cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Complete &amp; Reset</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHourMeterModalMachineId(pm.machineId);
                            setHourMeterValue(Math.round(currentHr * 10) / 10);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] text-xs font-semibold min-h-[36px] cursor-pointer"
                        >
                          <Gauge className="w-3.5 h-3.5" />
                          <span>Edit Total Hr</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditScheduleModal(pm)}
                          className="p-2 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--accent-text)] cursor-pointer"
                          aria-label={`Edit ${pm.title}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingPm(pm)}
                          className="p-2 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
                          aria-label={`Delete ${pm.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-medium text-[var(--text-muted)]">
                      <th className="py-3 px-4">Machine / Engine</th>
                      <th className="py-3 px-4">Maintenance Task</th>
                      <th className="py-3 px-4 text-right">Target</th>
                      <th className="py-3 px-4">Remaining</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)] text-xs">
                    {filteredPm.map((pm, idx) => {
                      const machine = getMachineObj(pm.machineId);
                      const currentHr = getMachineHours(pm.machineId);
                      const isRunning = machine?.status === 'Running';
                      const elapsedSession = isRunning
                        ? formatElapsedSession(machine?.lastStartedAt, nowMs)
                        : null;
                      const status = computeRunningHourPmStatus(pm, currentHr);
                      const isAlert = status.state === 'due_soon' || status.state === 'overdue';
                      const counterLabel = pm.counterNumber
                        ? `Counter ${pm.counterNumber}`
                        : pm.scheduleCode || `Counter ${idx + 1}`;
                      return (
                        <tr
                          key={pm.id}
                          className={`hover:bg-[var(--bg-secondary)]/60 transition-colors ${
                            isAlert ? 'bg-red-500/5' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => onOpenMachineFolder?.(pm.machineId)}
                              className="text-sm font-normal text-[var(--text-heading)] hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer block"
                            >
                              {machine ? machine.name : getMachineLabel(pm.machineId)}
                            </button>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setHourMeterModalMachineId(pm.machineId);
                                  setHourMeterValue(Math.round(currentHr * 10) / 10);
                                }}
                                className="inline-flex items-center gap-1 font-mono-tech text-xs text-[var(--text-muted)] hover:text-[var(--accent-text)] cursor-pointer tabular-nums"
                              >
                                <Gauge className="w-3 h-3" />
                                <span>{formatRunningHours(currentHr, 1)} hr</span>
                              </button>
                              {onToggleMachineStatus && machine && (
                                <button
                                  type="button"
                                  disabled={togglingStatusId === machine.id}
                                  onClick={() =>
                                    handleToggleMachineRunStop(
                                      machine,
                                      isRunning ? 'Stopped' : 'Running'
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono-tech text-xs font-semibold cursor-pointer ${
                                    isRunning
                                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                      : 'text-[var(--text-muted)] bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  {isRunning ? (
                                    <>
                                      <Pause className="w-2.5 h-2.5" />
                                      <span>Running{elapsedSession ? ` · ${elapsedSession}` : ''}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-2.5 h-2.5" />
                                      <span>{machine.status || 'Stopped'}</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <div className="text-sm font-semibold text-[var(--text-primary)]">{pm.title}</div>
                            <div className="text-xs text-[var(--text-muted)] mt-0.5 font-mono-tech tabular-nums">
                              {counterLabel} &middot; Every {status.intervalHours.toLocaleString()} hr
                              {pm.assignedEngineer ? ` · ${pm.assignedEngineer}` : ''}
                            </div>
                            {(pm.workDescription || pm.notes) && (
                              <div className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-1">
                                {pm.workDescription || pm.notes}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-tech tabular-nums text-right text-[var(--text-secondary)]">
                            {formatRunningHours(status.nextDueRunningHr, 1)} hr
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-col items-start gap-1">
                              <StatusBadge tone={isAlert ? 'critical' : 'success'}>
                                {status.label}
                              </StatusBadge>
                              <span
                                className="font-mono-tech text-[11px] font-semibold tabular-nums"
                                style={{
                                  color: isRunning ? 'var(--status-success)' : 'var(--text-muted)',
                                }}
                              >
                                {isRunning ? 'Counting' : `Paused (${machine?.status || 'Stopped'})`}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCompletePmModal(pm)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Complete &amp; Reset</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditScheduleModal(pm)}
                                title="Edit counter"
                                aria-label={`Edit ${pm.title}`}
                                className="p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--accent-color)]/15 text-[var(--text-secondary)] hover:text-[var(--accent-text)] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPm(pm)}
                                title="Delete counter"
                                aria-label={`Delete ${pm.title}`}
                                className="p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-red-500/15 text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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
          ))}

        {subTab === 'breakdowns' &&
          (filteredBreakdowns.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-emerald-500" />}
              title="No Breakdown Records"
              description="Machinery is operating normally. Log a breakdown ticket when unplanned downtime occurs."
              actionLabel="Log Breakdown"
              onAction={openCreateModal}
            />
          ) : (
            <>
              <div className="md:hidden divide-y divide-[var(--border-color)]">
                {filteredBreakdowns.map((bd) => (
                  <div key={bd.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono-tech text-xs font-semibold text-[var(--accent-text)]">
                          {bd.ticketCode}
                        </span>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {bd.failureMode}
                        </div>
                        {bd.workDescription && (
                          <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                            Work: {bd.workDescription}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenMachineFolder?.(bd.machineId)}
                          className="text-xs text-[var(--accent-text)] hover:underline mt-0.5 cursor-pointer"
                        >
                          {getMachineLabel(bd.machineId)}
                        </button>
                      </div>
                      <StatusBadge tone={bd.status === 'Resolved' ? 'success' : 'critical'}>
                        {bd.status}
                      </StatusBadge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                      <span>
                        {bd.severity} &middot; {bd.downtimeMinutes} min &middot;{' '}
                        {bd.assignedTechnician || 'Unassigned'}
                      </span>
                      {bd.status !== 'Resolved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingBd(bd);
                            setResolveActionText(
                              bd.actionTaken ||
                                'Replaced faulty assembly, tested under full load, restored to production.'
                            );
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[var(--accent-color)] text-[var(--on-accent)] text-xs font-semibold min-h-[36px] cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)]">
                      <th className="py-3 px-4">Ticket</th>
                      <th className="py-3 px-4">Machine</th>
                      <th className="py-3 px-4">Severity</th>
                      <th className="py-3 px-4">Failure Mode &amp; Root Cause</th>
                      <th className="py-3 px-4 text-right">Downtime</th>
                      <th className="py-3 px-4">Technician</th>
                      <th className="py-3 px-4">Status / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)] text-xs">
                    {filteredBreakdowns.map((bd) => (
                      <tr
                        key={bd.id}
                        className="hover:bg-[var(--bg-secondary)]/60 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono-tech font-semibold text-[var(--accent-text)]">
                          {bd.ticketCode}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => onOpenMachineFolder?.(bd.machineId)}
                            className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                          >
                            {getMachineLabel(bd.machineId)}
                          </button>
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge
                            tone={
                              bd.severity === 'Critical'
                                ? 'critical'
                                : bd.severity === 'Major'
                                ? 'warning'
                                : 'info'
                            }
                          >
                            {bd.severity}
                          </StatusBadge>
                        </td>
                        <td className="py-3 px-4 max-w-sm">
                          <div className="text-[var(--text-primary)] font-medium">
                            {bd.failureMode}
                          </div>
                          {bd.workDescription && (
                            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                              Work: {bd.workDescription}
                            </div>
                          )}
                          {bd.rootCause && (
                            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                              Cause: {bd.rootCause}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono-tech tabular-nums text-right text-[var(--text-primary)]">
                          {bd.downtimeMinutes} min
                        </td>
                        <td className="py-3 px-4 text-[var(--text-secondary)]">
                          {bd.assignedTechnician || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <StatusBadge tone={bd.status === 'Resolved' ? 'success' : 'critical'}>
                              {bd.status}
                            </StatusBadge>
                            {bd.status !== 'Resolved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResolvingBd(bd);
                                  setResolveActionText(
                                    bd.actionTaken ||
                                      'Replaced faulty assembly, tested under full load, restored to production.'
                                  );
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Resolve
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ))}

        {subTab === 'daily' &&
          (filteredDaily.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="w-6 h-6" />}
              title="No Daily Inspection Checks"
              description="Record operator lubrication, pressure, temperature, and vibration checks per shift."
              actionLabel="Record Daily Check"
              onAction={openCreateModal}
            />
          ) : (
            <>
              <div className="md:hidden divide-y divide-[var(--border-color)]">
                {filteredDaily.map((dm) => (
                  <div key={dm.id} className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {dm.checklistTitle}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenMachineFolder?.(dm.machineId)}
                          className="text-xs text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          {getMachineLabel(dm.machineId)}
                        </button>
                      </div>
                      <StatusBadge tone={dm.status === 'Completed' ? 'success' : 'warning'}>
                        {dm.status}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {dm.shift} &middot; {dm.operatorName || 'Operator'}
                    </div>
                    <div className="font-mono-tech text-xs text-[var(--accent-text)]">
                      {dm.pressureBar || '—'} bar &middot; {dm.temperatureCelsius || '—'}°C &middot;{' '}
                      {dm.vibrationMmS || '—'} mm/s
                    </div>
                    {dm.workDescription && (
                      <div className="text-xs text-[var(--text-secondary)]">
                        Work: {dm.workDescription}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)]">
                      <th className="py-3 px-4">Machine</th>
                      <th className="py-3 px-4">Checklist Title</th>
                      <th className="py-3 px-4">Shift / Operator</th>
                      <th className="py-3 px-4">Pressure / Temp / Vib</th>
                      <th className="py-3 px-4">Work Description &amp; Remarks</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)] text-xs">
                    {filteredDaily.map((dm) => (
                      <tr
                        key={dm.id}
                        className="hover:bg-[var(--bg-secondary)]/60 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => onOpenMachineFolder?.(dm.machineId)}
                            className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                          >
                            {getMachineLabel(dm.machineId)}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-[var(--text-primary)]">{dm.checklistTitle}</td>
                        <td className="py-3 px-4 text-[var(--text-secondary)]">
                          <span className="font-mono-tech text-[var(--text-primary)]">
                            {dm.shift}
                          </span>{' '}
                          &middot; {dm.operatorName || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono-tech text-[var(--accent-text)]">
                          {dm.pressureBar || '—'} | {dm.temperatureCelsius || '—'} |{' '}
                          {dm.vibrationMmS || '—'}
                        </td>
                        <td className="py-3 px-4 text-[var(--text-secondary)] max-w-xs">
                          {dm.workDescription && (
                            <div className="text-[var(--text-primary)] font-medium">
                              {dm.workDescription}
                            </div>
                          )}
                          <div className="text-xs text-[var(--text-secondary)]">
                            {dm.remarks || (dm.workDescription ? '' : '—')}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge tone={dm.status === 'Completed' ? 'success' : 'warning'}>
                            {dm.status}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ))}

        {subTab === 'history' &&
          (filteredHistory.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6" />}
              title="No Machine History Events"
              description="Completed scheduled maintenance and breakdown repairs automatically populate this permanent lifecycle log."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)]">
                    <th className="py-3 px-4">Date / Time</th>
                    <th className="py-3 px-4">Machine</th>
                    <th className="py-3 px-4">Counter / Event</th>
                    <th className="py-3 px-4 text-right">Total Hr @ Done</th>
                    <th className="py-3 px-4">Summary &amp; Notes</th>
                    <th className="py-3 px-4">Parts Used</th>
                    <th className="py-3 px-4 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)] text-xs">
                  {filteredHistory.map((mh) => (
                    <tr
                      key={mh.id}
                      className="hover:bg-[var(--bg-secondary)]/60 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono-tech text-[var(--text-secondary)] whitespace-nowrap">
                        {mh.completedAt
                          ? new Date(mh.completedAt).toLocaleString()
                          : mh.eventDate}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenMachineFolder?.(mh.machineId)}
                          className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                        >
                          {getMachineLabel(mh.machineId)}
                        </button>
                      </td>
                      <td className="py-3 px-4 font-mono-tech text-[var(--accent-text)]">
                        <div>{mh.eventType}</div>
                        {mh.counterName && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-[var(--accent-color)]/15 text-xs font-semibold text-[var(--accent-text)]">
                            {mh.counterName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-tech tabular-nums text-right text-[var(--text-primary)]">
                        {mh.runningHrAtCompletion !== undefined
                          ? `${formatRunningHours(mh.runningHrAtCompletion, 1)} hr`
                          : '—'}
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="text-[var(--text-primary)] font-medium">{mh.summary}</div>
                        {mh.workDescription && (
                          <div className="text-xs text-[var(--text-primary)] mt-0.5">
                            Work: {mh.workDescription}
                          </div>
                        )}
                        {mh.notes && (
                          <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                            {mh.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-tech text-[var(--text-secondary)]">
                        {mh.partsReplaced || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono-tech font-semibold tabular-nums text-right text-[var(--text-primary)]">
                        ${mh.costIncurred.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </div>

      {/* 2-Step Create / Edit Maintenance Modal */}
      <ModalShell
        isOpen={showModal}
        onClose={() => {
          setShowModal(false);
          setEditingPmId(null);
        }}
        title={
          subTab === 'breakdowns'
            ? 'Log Machine Breakdown'
            : subTab === 'daily'
            ? 'Record Shift Daily Inspection'
            : editingPmId
            ? `Edit ${pmForm.scheduleCode || `Counter ${pmForm.counterNumber}`}`
            : `Add Maintenance Counter (${pmForm.scheduleCode || `Counter ${pmForm.counterNumber}`})`
        }
        subtitle="Complete both steps to save this record."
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
                &larr; Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowModal(false);
                setEditingPmId(null);
              }}
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="maintenance-create-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {formStep === 0
                ? 'Next Step →'
                : submitting
                ? 'Saving...'
                : editingPmId
                ? 'Update Counter'
                : subTab === 'preventive'
                ? 'Save Counter'
                : 'Save'}
            </button>
          </>
        }
      >
        <FormStepHeader
          steps={['Asset & Reference', 'Details & Interval']}
          currentStep={formStep}
          onStepClick={(idx) => {
            if (idx < formStep || validateStep()) setFormStep(idx);
          }}
        />

        {formError && (
          <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{formError}</div>
        )}

        <form id="maintenance-create-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
          {subTab === 'breakdowns' && formStep === 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Ticket Code *
                  </label>
                  <input
                    required
                    value={bdForm.ticketCode}
                    onChange={(e) => setBdForm({ ...bdForm, ticketCode: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Severity Level
                  </label>
                  <select
                    value={bdForm.severity}
                    onChange={(e) => setBdForm({ ...bdForm, severity: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    <option value="Critical">Critical (Line Stopped)</option>
                    <option value="Major">Major (Reduced Output)</option>
                    <option value="Minor">Minor (Running with Fault)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Affected Machine
                </label>
                <select
                  value={bdForm.machineId}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    const m = data.machines.find((x) => x.id === id);
                    setBdForm({
                      ...bdForm,
                      machineId: id,
                      sectionId: m?.sectionId || bdForm.sectionId,
                    });
                  }}
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                >
                  {data.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {subTab === 'breakdowns' && formStep === 1 && (
            <>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Failure Mode Description *
                </label>
                <input
                  required
                  value={bdForm.failureMode}
                  onChange={(e) => setBdForm({ ...bdForm, failureMode: e.target.value })}
                  placeholder="e.g. Spindle Drive Overcurrent Fault F3001"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Assigned Technician
                  </label>
                  <input
                    value={bdForm.assignedTechnician}
                    onChange={(e) => setBdForm({ ...bdForm, assignedTechnician: e.target.value })}
                    placeholder="e.g. Engr. Mahmud"
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Initial Downtime (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={bdForm.downtimeMinutes}
                    onChange={(e) =>
                      setBdForm({ ...bdForm, downtimeMinutes: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Suspected Root Cause (Optional)
                </label>
                <input
                  value={bdForm.rootCause}
                  onChange={(e) => setBdForm({ ...bdForm, rootCause: e.target.value })}
                  placeholder="e.g. Coolant contamination inside encoder housing"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Work Description
                </label>
                <textarea
                  rows={2}
                  value={bdForm.workDescription}
                  onChange={(e) => setBdForm({ ...bdForm, workDescription: e.target.value })}
                  placeholder="Describe the repair scope, safety lockout, or diagnostic work required..."
                  className="w-full cmms-input px-3.5 py-2"
                />
              </div>
            </>
          )}

          {subTab === 'daily' && formStep === 0 && (
            <>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Inspected Machine
                </label>
                <select
                  value={dmForm.machineId}
                  onChange={(e) => setDmForm({ ...dmForm, machineId: Number(e.target.value) })}
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                >
                  {data.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Inspection Checklist Title *
                </label>
                <input
                  required
                  value={dmForm.checklistTitle}
                  onChange={(e) => setDmForm({ ...dmForm, checklistTitle: e.target.value })}
                  placeholder="e.g. Shift Start Hydraulic & Spindle Check"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Duty Shift
                  </label>
                  <select
                    value={dmForm.shift}
                    onChange={(e) => setDmForm({ ...dmForm, shift: e.target.value })}
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  >
                    {PLANT_SHIFTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Operator Name
                  </label>
                  <input
                    value={dmForm.operatorName}
                    onChange={(e) => setDmForm({ ...dmForm, operatorName: e.target.value })}
                    placeholder="e.g. Hasan Ali"
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  />
                </div>
              </div>
            </>
          )}

          {subTab === 'daily' && formStep === 1 && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Pressure (bar)
                  </label>
                  <input
                    value={dmForm.pressureBar}
                    onChange={(e) => setDmForm({ ...dmForm, pressureBar: e.target.value })}
                    placeholder="6.2"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Temp (°C)
                  </label>
                  <input
                    value={dmForm.temperatureCelsius}
                    onChange={(e) => setDmForm({ ...dmForm, temperatureCelsius: e.target.value })}
                    placeholder="48"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Vib (mm/s)
                  </label>
                  <input
                    value={dmForm.vibrationMmS}
                    onChange={(e) => setDmForm({ ...dmForm, vibrationMmS: e.target.value })}
                    placeholder="1.4"
                    className="w-full cmms-input px-3 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Work Description
                </label>
                <textarea
                  rows={2}
                  value={dmForm.workDescription}
                  onChange={(e) => setDmForm({ ...dmForm, workDescription: e.target.value })}
                  placeholder="Describe inspection tasks, cleaning, calibration, or lubrication work performed..."
                  className="w-full cmms-input px-3.5 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Inspection Remarks
                </label>
                <textarea
                  rows={2}
                  value={dmForm.remarks}
                  onChange={(e) => setDmForm({ ...dmForm, remarks: e.target.value })}
                  placeholder="Any abnormal noise, oil level notes, or follow-up needed..."
                  className="w-full cmms-input px-3.5 py-2"
                />
              </div>
            </>
          )}

          {subTab === 'preventive' && formStep === 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Machine / Engine
                  </label>
                  <select
                    value={pmForm.machineId}
                    onChange={(e) => {
                      const mId = Number(e.target.value);
                      const existingForM = data.preventiveSchedules.filter(
                        (p) => p.machineId === mId
                      );
                      const nextNum =
                        Math.max(
                          existingForM.length,
                          existingForM.reduce(
                            (mx, p) => Math.max(mx, Number(p.counterNumber) || 0),
                            0
                          )
                        ) + 1;
                      setPmForm({
                        ...pmForm,
                        machineId: mId,
                        counterNumber: editingPmId ? pmForm.counterNumber : nextNum,
                        scheduleCode: editingPmId ? pmForm.scheduleCode : `Counter ${nextNum}`,
                      });
                    }}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    {data.machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} [{sanitizeAssetType(m.assetType)}] — {m.name} (
                        {formatRunningHours(getEffectiveMachineRunningHours(m, nowMs), 1)} hr)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Counter Name *
                </label>
                <input
                  required
                  value={pmForm.title}
                  onChange={(e) => setPmForm({ ...pmForm, title: e.target.value })}
                  placeholder="e.g. Lube Oil Filter Change, Bearing Inspection, Overhaul"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
            </>
          )}

          {subTab === 'preventive' && formStep === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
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
                const targetMch = data.machines.find((m) => m.id === Number(pmForm.machineId));
                const mchHr = targetMch ? getEffectiveMachineRunningHours(targetMch, nowMs) : 0;
                const targetDueHr = validDue ? Math.round((mchHr + dueVal) * 10) / 10 : 0;
                return (
                  <div className="p-3 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] text-xs space-y-1">
                    {validDue && intervalVal > 0 && (
                      <div className="font-mono-tech font-semibold text-[var(--text-primary)] flex flex-wrap gap-x-4 gap-y-1">
                        <span>Already passed: {passedVal.toLocaleString()} hr</span>
                        <span>Due at machine meter: {targetDueHr.toLocaleString()} hr</span>
                      </div>
                    )}
                    <p className="text-[var(--text-muted)]">
                      Enter any Counter RH and edit Due Time if hours already passed (e.g. 1500 hr left on a 2000 hr counter). Counts down to minus (&lt; 0) when overdue.
                    </p>
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    Estimated Duration (hr)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={pmForm.estimatedHours}
                    onChange={(e) =>
                      setPmForm({ ...pmForm, estimatedHours: Number(e.target.value) })
                    }
                    className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Work Description
                </label>
                <textarea
                  rows={2}
                  value={pmForm.workDescription}
                  onChange={(e) => setPmForm({ ...pmForm, workDescription: e.target.value })}
                  placeholder="Describe step-by-step maintenance tasks, torque checks, filter/oil specs..."
                  className="w-full cmms-input px-3.5 py-2"
                />
              </div>
            </>
          )}
        </form>
      </ModalShell>

      {/* Complete Scheduled Maintenance Modal */}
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
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="maint-complete-pm-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Complete & Reset Counter'}
            </button>
          </>
        }
      >
        <form id="maint-complete-pm-form" onSubmit={handleConfirmCompletePm} className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Counter Resets To:</span>
              <span className="font-mono-tech font-semibold text-emerald-500">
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
              <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                Total Running Hr at Completion *
              </label>
              <input
                type="number"
                step="0.1"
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
                  className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] font-semibold min-h-[38px] cursor-pointer"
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

      {/* Quick Update Machine Running Hours Modal */}
      <ModalShell
        isOpen={hourMeterModalMachineId !== null}
        onClose={() => setHourMeterModalMachineId(null)}
        title="Update Running Hr"
        subtitle={
          hourMeterModalMachineId ? getMachineLabel(hourMeterModalMachineId) : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setHourMeterModalMachineId(null)}
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                if (!hourMeterModalMachineId) return;
                setSubmitting(true);
                try {
                  await onUpdateRunningHours(
                    hourMeterModalMachineId,
                    Math.max(0, Number(hourMeterValue) || 0)
                  );
                  setHourMeterModalMachineId(null);
                } finally {
                  setSubmitting(false);
                }
              }}
              className="px-5 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {submitting ? 'Updating...' : 'Update'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block font-semibold text-[var(--text-secondary)]">
            Current Total Running Hr Reading *
          </label>
          <input
            type="number"
            min={0}
            step="0.1"
            value={hourMeterValue}
            onChange={(e) => setHourMeterValue(Number(e.target.value))}
            className="w-full cmms-input px-3.5 py-2.5 font-mono-tech tabular-nums min-h-[42px]"
          />
          <p className="text-[var(--text-muted)]">
            Adjusting Total Running Hr shifts Maintenance Counters and linked Components &amp; Spare Parts by the difference.
          </p>
        </div>
      </ModalShell>

      {/* Resolve Breakdown Modal */}
      <ModalShell
        isOpen={resolvingBd !== null}
        onClose={() => setResolvingBd(null)}
        title={`Resolve Breakdown ${resolvingBd?.ticketCode || ''}`}
        subtitle={resolvingBd ? getMachineLabel(resolvingBd.machineId) : undefined}
        footer={
          <>
            <button
              type="button"
              onClick={() => setResolvingBd(null)}
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                if (!resolvingBd) return;
                setSubmitting(true);
                try {
                  await onUpdateBreakdownStatus(
                    resolvingBd.id,
                    'Resolved',
                    resolveActionText.trim() || 'Restored machine to normal operation.'
                  );
                  setResolvingBd(null);
                } finally {
                  setSubmitting(false);
                }
              }}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {submitting ? 'Updating...' : 'Mark Resolved & Restore Machine'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              {resolvingBd?.failureMode}
            </div>
            {resolvingBd?.workDescription && (
              <div className="text-xs text-[var(--text-secondary)]">
                Work Description: {resolvingBd.workDescription}
              </div>
            )}
          </div>
          <div>
            <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
              Corrective Action Taken *
            </label>
            <textarea
              rows={3}
              value={resolveActionText}
              onChange={(e) => setResolveActionText(e.target.value)}
              placeholder="Describe the repair performed and parts replaced..."
              className="w-full cmms-input px-3.5 py-2"
            />
          </div>
        </div>
      </ModalShell>

      {/* Delete Schedule Confirmation */}
      <ConfirmDeleteDialog
        isOpen={deletingPm !== null}
        onClose={() => setDeletingPm(null)}
        loading={submitting}
        title={`Delete schedule (${deletingPm?.scheduleCode || ''})?`}
        description={`Are you sure you want to delete maintenance schedule "${deletingPm?.title}"?`}
        onConfirm={async () => {
          if (!deletingPm) return;
          setSubmitting(true);
          try {
            await onDeletePreventiveSchedule(deletingPm.id);
            setDeletingPm(null);
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </div>
  );
};
