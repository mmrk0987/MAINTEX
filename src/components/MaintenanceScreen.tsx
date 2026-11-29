import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Gauge,
  History,
  Pencil,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  BreakdownLog,
  NavSectionId,
  PLANT_SHIFTS,
  PlantStateData,
  PreventiveSchedule,
  computeRunningHourPmStatus,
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
}

const PM_INTERVAL_PRESETS = [250, 500, 1000, 2000, 4000, 8000];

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
    remarks: '',
    status: 'Completed',
  });

  const [pmForm, setPmForm] = useState({
    scheduleCode: `PM-${new Date().getFullYear()}-${String(data.preventiveSchedules.length + 1).padStart(3, '0')}`,
    machineId: data.machines[0]?.id || 0,
    title: '',
    intervalHours: 500,
    nextDueRunningHr: (data.machines[0]?.operatingHours || 0) + 500,
    assignedEngineer: '',
    nextDueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    estimatedHours: 4,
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
        remarks: '',
        status: 'Completed',
      });
    } else if (subTab === 'preventive') {
      const interval = 500;
      const baseHr = defaultMachine?.operatingHours || 0;
      setPmForm({
        scheduleCode: `PM-${new Date().getFullYear()}-${String(data.preventiveSchedules.length + 1).padStart(3, '0')}`,
        machineId: defaultMachine?.id || 0,
        title: '',
        intervalHours: interval,
        nextDueRunningHr: baseHr + interval,
        assignedEngineer: '',
        nextDueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        estimatedHours: 4,
        notes: '',
      });
    }
    setShowModal(true);
  };

  const openEditScheduleModal = (pm: PreventiveSchedule) => {
    const machine = data.machines.find((m) => m.id === pm.machineId);
    const interval = Number(pm.intervalHours) > 0 ? Number(pm.intervalHours) : 500;
    const nextDue =
      pm.nextDueRunningHr !== undefined && pm.nextDueRunningHr !== null
        ? Number(pm.nextDueRunningHr)
        : (machine?.operatingHours || 0) + interval;
    setEditingPmId(pm.id);
    setFormStep(0);
    setFormError(null);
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
    setSubTab('preventive');
    setShowModal(true);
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
      selectedPartId: data.spareParts[0]?.id || 0,
      selectedPartQty: 1,
    });
  };

  const getMachineLabel = (id: number) => {
    const m = data.machines.find((x) => x.id === id);
    return m ? `${m.code} — ${m.name}` : `Machine #${id}`;
  };

  const getMachineHours = (id: number) =>
    data.machines.find((x) => x.id === id)?.operatingHours ?? 0;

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
        setFormError('Schedule Code and Maintenance Task Title are required.');
        return false;
      }
      if (formStep === 1 && Number(pmForm.intervalHours) <= 0) {
        setFormError('Running-hour interval must be greater than 0.');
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
        const payload = {
          ...pmForm,
          machineId: Number(pmForm.machineId),
          intervalHours: Number(pmForm.intervalHours) || 500,
          nextDueRunningHr: Number(pmForm.nextDueRunningHr) || 500,
          frequency: `Every ${pmForm.intervalHours} hr`,
          estimatedHours: Number(pmForm.estimatedHours) || 4,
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
        title="Maintenance Operations"
        description="Running-hour scheduled maintenance countdowns, breakdown logs, daily inspections, and permanent service history."
        icon={<Wrench className="w-5 h-5" />}
        actions={
          <>
            <select
              value={machineFilterId}
              onChange={(e) => setMachineFilterId(Number(e.target.value))}
              aria-label="Filter by machine"
              className="cmms-input px-3 py-2 text-xs min-h-[40px] max-w-[220px]"
            >
              <option value={0}>All Machines ({data.machines.length})</option>
              {data.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.name}
                </option>
              ))}
            </select>
            {subTab !== 'history' && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[40px] cursor-pointer"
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
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border min-h-[40px] transition-colors cursor-pointer ${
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
                {filteredPm.map((pm) => {
                  const currentHr = getMachineHours(pm.machineId);
                  const status = computeRunningHourPmStatus(pm, currentHr);
                  const isAlert = status.state === 'due_soon' || status.state === 'overdue';
                  return (
                    <div
                      key={pm.id}
                      className={`p-4 space-y-2.5 ${isAlert ? 'bg-red-500/5' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                            {pm.scheduleCode} &middot; Every {status.intervalHours} hr
                          </span>
                          <div className="text-sm font-bold text-[var(--text-primary)]">
                            {pm.title}
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenMachineFolder?.(pm.machineId)}
                            className="text-xs text-[var(--accent-text)] hover:underline cursor-pointer"
                          >
                            {getMachineLabel(pm.machineId)}
                          </button>
                        </div>
                        <StatusBadge tone={isAlert ? 'critical' : 'success'}>
                          {status.label}
                        </StatusBadge>
                      </div>
                      <div className="font-mono-tech text-xs text-[var(--text-secondary)] flex flex-wrap gap-3">
                        <span>Current: {currentHr.toLocaleString()} hr</span>
                        <span>Next Due: {status.nextDueRunningHr.toLocaleString()} hr</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => openCompletePmModal(pm)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[36px] cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Complete Maintenance</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHourMeterModalMachineId(pm.machineId);
                            setHourMeterValue(currentHr);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] text-xs font-semibold min-h-[36px] cursor-pointer"
                        >
                          <Gauge className="w-3.5 h-3.5" />
                          <span>Update Hr</span>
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
                    <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Machine &amp; Hour Meter</th>
                      <th className="py-3 px-4">Scheduled Task</th>
                      <th className="py-3 px-4 text-right">Interval</th>
                      <th className="py-3 px-4 text-right">Next Due Hr</th>
                      <th className="py-3 px-4">Remaining Hours</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)] text-xs">
                    {filteredPm.map((pm) => {
                      const currentHr = getMachineHours(pm.machineId);
                      const status = computeRunningHourPmStatus(pm, currentHr);
                      const isAlert = status.state === 'due_soon' || status.state === 'overdue';
                      return (
                        <tr
                          key={pm.id}
                          className={`hover:bg-[var(--bg-secondary)]/60 transition-colors ${
                            isAlert ? 'bg-red-500/5' : ''
                          }`}
                        >
                          <td className="py-3 px-4 font-mono-tech font-semibold text-[var(--accent-text)]">
                            {pm.scheduleCode}
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => onOpenMachineFolder?.(pm.machineId)}
                              className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer block"
                            >
                              {getMachineLabel(pm.machineId)}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setHourMeterModalMachineId(pm.machineId);
                                setHourMeterValue(currentHr);
                              }}
                              className="inline-flex items-center gap-1 mt-0.5 font-mono-tech text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-text)] cursor-pointer"
                            >
                              <Gauge className="w-3 h-3" />
                              <span>{currentHr.toLocaleString()} hr (Update)</span>
                            </button>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[var(--text-primary)]">{pm.title}</div>
                            {pm.assignedEngineer && (
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                Eng: {pm.assignedEngineer}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-tech tabular-nums text-right text-[var(--text-secondary)]">
                            {status.intervalHours.toLocaleString()} hr
                          </td>
                          <td className="py-3 px-4 font-mono-tech tabular-nums text-right font-semibold text-[var(--text-primary)]">
                            {status.nextDueRunningHr.toLocaleString()} hr
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge tone={isAlert ? 'critical' : 'success'}>
                              {status.label}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCompletePmModal(pm)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Complete Maintenance</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditScheduleModal(pm)}
                                title="Edit schedule"
                                aria-label={`Edit ${pm.title}`}
                                className="p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--accent-color)]/15 text-[var(--text-secondary)] hover:text-[var(--accent-text)] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPm(pm)}
                                title="Delete schedule"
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
                        <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                          {bd.ticketCode}
                        </span>
                        <div className="text-sm font-bold text-[var(--text-primary)]">
                          {bd.failureMode}
                        </div>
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-color)] text-white text-xs font-semibold min-h-[36px] cursor-pointer"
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
                    <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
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
                          {bd.rootCause && (
                            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold cursor-pointer"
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
                        <div className="text-sm font-bold text-[var(--text-primary)]">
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
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      <th className="py-3 px-4">Machine</th>
                      <th className="py-3 px-4">Checklist Title</th>
                      <th className="py-3 px-4">Shift / Operator</th>
                      <th className="py-3 px-4">Pressure / Temp / Vib</th>
                      <th className="py-3 px-4">Remarks</th>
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
                        <td className="py-3 px-4 text-[var(--text-secondary)]">
                          {dm.remarks || '—'}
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
                  <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Machine</th>
                    <th className="py-3 px-4">Event Type</th>
                    <th className="py-3 px-4 text-right">Running Hr</th>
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
                      <td className="py-3 px-4 font-mono-tech text-[var(--text-secondary)]">
                        {mh.eventDate}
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
                        {mh.eventType}
                      </td>
                      <td className="py-3 px-4 font-mono-tech tabular-nums text-right text-[var(--text-primary)]">
                        {mh.runningHrAtCompletion !== undefined
                          ? `${mh.runningHrAtCompletion.toLocaleString()} hr`
                          : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[var(--text-primary)] font-medium">{mh.summary}</div>
                        {mh.notes && (
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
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
            ? 'Edit Scheduled Maintenance'
            : 'Add Scheduled Maintenance'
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
              className="px-5 py-2.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {formStep === 0
                ? 'Next Step →'
                : submitting
                ? 'Saving...'
                : editingPmId
                ? 'Update'
                : subTab === 'preventive'
                ? 'Save Schedule'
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
                    Machine
                  </label>
                  <select
                    value={pmForm.machineId}
                    onChange={(e) => {
                      const mId = Number(e.target.value);
                      const m = data.machines.find((x) => x.id === mId);
                      setPmForm({
                        ...pmForm,
                        machineId: mId,
                        nextDueRunningHr: editingPmId
                          ? pmForm.nextDueRunningHr
                          : (m?.operatingHours || 0) + (Number(pmForm.intervalHours) || 500),
                      });
                    }}
                    className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                  >
                    {data.machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name} ({(m.operatingHours || 0).toLocaleString()} hr)
                      </option>
                    ))}
                  </select>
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
                  placeholder="e.g. 500 Hr Oil Filter & Bearing Inspection"
                  className="w-full cmms-input px-3.5 py-2.5 min-h-[42px]"
                />
              </div>
            </>
          )}

          {subTab === 'preventive' && formStep === 1 && (
            <>
              <div>
                <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                  Running-Hour Interval Presets
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {PM_INTERVAL_PRESETS.map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => {
                        const baseHr = getMachineHours(pmForm.machineId);
                        setPmForm({
                          ...pmForm,
                          intervalHours: hrs,
                          nextDueRunningHr: editingPmId ? pmForm.nextDueRunningHr : baseHr + hrs,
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
                      const baseHr = getMachineHours(pmForm.machineId);
                      setPmForm({
                        ...pmForm,
                        intervalHours: hrs,
                        nextDueRunningHr: editingPmId ? pmForm.nextDueRunningHr : baseHr + hrs,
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
            </>
          )}
        </form>
      </ModalShell>

      {/* Complete Scheduled Maintenance Modal */}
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
              form="maint-complete-pm-form"
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Complete Maintenance'}
            </button>
          </>
        }
      >
        <form id="maint-complete-pm-form" onSubmit={handleConfirmCompletePm} className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Next Due Target After Completion:</span>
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
              className="px-5 py-2.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[40px] cursor-pointer"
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
            value={hourMeterValue}
            onChange={(e) => setHourMeterValue(Number(e.target.value))}
            className="w-full cmms-input px-3.5 py-2.5 font-mono-tech min-h-[42px]"
          />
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
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)]">
            <div className="font-semibold text-[var(--text-primary)]">
              {resolvingBd?.failureMode}
            </div>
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
