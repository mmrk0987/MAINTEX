import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArchiveX,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Clock,
  MinusCircle,
  PackageMinus,
  Pencil,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import {
  AssetType,
  NavSectionId,
  PlantStateData,
  PreventiveSchedule,
  RunningHourPmStatus,
  computeRunningHourPmStatus,
  getEffectiveMachineRunningHours,
  sanitizeAssetType,
} from '../types.ts';
import { AppLanguage } from '../lib/onboardingI18n.ts';
import { DASHBOARD_COPY } from '../lib/dashboardI18n.ts';

interface DashboardScreenProps {
  data: PlantStateData;
  language: AppLanguage;
  companyName?: string;
  companyCode?: string;
  onNavigate: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number) => void;
  onCreatePreventiveSchedule?: (payload: any) => Promise<void>;
  onUpdatePreventiveSchedule?: (id: number, payload: any) => Promise<void>;
}

type AttentionCategory = 'overdue' | 'due_soon' | 'breakdown' | 'low_stock' | 'discontinued';

interface AttentionRow {
  id: string;
  category: AttentionCategory;
  assetCode: string;
  assetName: string;
  item: string;
  statusLabel: string;
  hoursRemaining: number | null;
  assignedTo: string;
  actionLabel: string;
  onAction: () => void;
  severityOrder: number;
}

interface CounterEval {
  schedule: PreventiveSchedule;
  machineName: string;
  machineCode: string;
  assetType: AssetType;
  pmStatus: RunningHourPmStatus;
  consumedPct: number;
}

function formatSignedHours(hours: number, decimals: number = 1): string {
  const fixed = Math.abs(hours).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return hours < 0 ? `-${fixed}` : fixed;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  data,
  language,
  onNavigate,
  onOpenMachineFolder,
  onCreatePreventiveSchedule,
  onUpdatePreventiveSchedule,
}) => {
  const copy = DASHBOARD_COPY[language];
  const [attentionFilter, setAttentionFilter] = useState<'all' | 'overdue' | 'due_soon' | 'parts'>(
    'all'
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [counterModalOpen, setCounterModalOpen] = useState(false);
  const [editingCounterId, setEditingCounterId] = useState<number | null>(null);
  const [counterTitle, setCounterTitle] = useState('');
  const [counterMachineId, setCounterMachineId] = useState<number>(0);
  const [counterIntervalHr, setCounterIntervalHr] = useState<string>('2000');
  const [counterDueTimeHr, setCounterDueTimeHr] = useState<string>('2000');
  const [dueTimeTouched, setDueTimeTouched] = useState(false);
  const [counterModalError, setCounterModalError] = useState<string | null>(null);
  const [savingCounter, setSavingCounter] = useState(false);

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

  useEffect(() => {
    if (!counterModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingCounter) {
        setCounterModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [counterModalOpen, savingCounter]);

  const machineMap = useMemo(() => {
    const map = new Map<number, (typeof data.machines)[number]>();
    for (const m of data.machines) {
      map.set(m.id, m);
    }
    return map;
  }, [data.machines]);

  const partMap = useMemo(() => {
    const map = new Map<number, (typeof data.spareParts)[number]>();
    for (const p of data.spareParts) {
      map.set(p.id, p);
    }
    return map;
  }, [data.spareParts]);

  // Evaluate all preventive maintenance counters
  const evaluatedCounters: CounterEval[] = useMemo(() => {
    return data.preventiveSchedules.map((pm) => {
      const machine = machineMap.get(pm.machineId);
      const effectiveHr = machine ? getEffectiveMachineRunningHours(machine, nowMs) : 0;
      const pmStatus = computeRunningHourPmStatus(pm, effectiveHr);
      const interval = pmStatus.intervalHours || 2000;
      const rawConsumed = ((interval - pmStatus.remainingHours) / interval) * 100;
      const consumedPct =
        pmStatus.state === 'overdue'
          ? 100
          : Math.min(100, Math.max(4, Math.round(rawConsumed * 10) / 10));

      return {
        schedule: pm,
        machineName: machine?.name || `Machine #${pm.machineId}`,
        machineCode: machine?.code || `MCH-${pm.machineId}`,
        assetType: sanitizeAssetType(machine?.assetType),
        pmStatus,
        consumedPct,
      };
    });
  }, [data.preventiveSchedules, machineMap, nowMs]);

  // Sort all user-defined counters by urgency (negative overdue hours first, then ascending remaining hours)
  const sortedCounters = useMemo(() => {
    return [...evaluatedCounters].sort(
      (a, b) => a.pmStatus.remainingHours - b.pmStatus.remainingHours
    );
  }, [evaluatedCounters]);

  const openAddCounterModal = () => {
    const firstMachineId = data.machines[0]?.id || 0;
    setEditingCounterId(null);
    setCounterMachineId(firstMachineId);
    setCounterTitle('');
    setCounterIntervalHr('500');
    setCounterDueTimeHr('500');
    setDueTimeTouched(false);
    setCounterModalError(null);
    setCounterModalOpen(true);
  };

  const openEditCounterModal = (evalItem: CounterEval) => {
    setEditingCounterId(evalItem.schedule.id);
    setCounterMachineId(evalItem.schedule.machineId);
    setCounterTitle(evalItem.schedule.title);
    setCounterIntervalHr(String(evalItem.pmStatus.intervalHours));
    setCounterDueTimeHr(String(Math.round(evalItem.pmStatus.remainingHours * 10) / 10));
    setDueTimeTouched(true);
    setCounterModalError(null);
    setCounterModalOpen(true);
  };

  const handleSaveCounterModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setCounterModalError(null);
    const trimmedTitle = counterTitle.trim();
    if (!trimmedTitle) {
      setCounterModalError(copy.countdown.emptyNameError);
      return;
    }
    const parsedInterval = Number(counterIntervalHr);
    if (!Number.isFinite(parsedInterval) || parsedInterval <= 0) {
      setCounterModalError(copy.countdown.invalidIntervalError);
      return;
    }
    const parsedDueTime = Number(counterDueTimeHr);
    if (counterDueTimeHr.trim() === '' || !Number.isFinite(parsedDueTime)) {
      setCounterModalError(copy.countdown.invalidDueTimeError);
      return;
    }
    const targetMachineId = counterMachineId || data.machines[0]?.id || 0;
    if (!targetMachineId) {
      setCounterModalError(copy.countdown.noMachineError);
      return;
    }

    setSavingCounter(true);
    try {
      if (editingCounterId && onUpdatePreventiveSchedule) {
        await onUpdatePreventiveSchedule(editingCounterId, {
          title: trimmedTitle,
          machineId: targetMachineId,
          intervalHours: parsedInterval,
          remainingHours: parsedDueTime,
          frequency: `Every ${parsedInterval} hr`,
        });
      } else if (!editingCounterId && onCreatePreventiveSchedule) {
        const existingForMachine = data.preventiveSchedules.filter(
          (p) => p.machineId === targetMachineId
        );
        const nextNum =
          Math.max(
            existingForMachine.length,
            existingForMachine.reduce((mx, p) => Math.max(mx, Number(p.counterNumber) || 0), 0)
          ) + 1;
        await onCreatePreventiveSchedule({
          counterNumber: nextNum,
          scheduleCode: `Counter ${nextNum}`,
          machineId: targetMachineId,
          title: trimmedTitle,
          intervalHours: parsedInterval,
          remainingHours: parsedDueTime,
          frequency: `Every ${parsedInterval} hr`,
          estimatedHours: 4,
        });
      }
      setCounterModalOpen(false);
      setEditingCounterId(null);
    } catch (err: any) {
      setCounterModalError(err?.message || 'Failed to save counter.');
    } finally {
      setSavingCounter(false);
    }
  };

  // KPI metrics
  const runningMachinesCount = useMemo(
    () => data.machines.filter((m) => m.status === 'Running' || m.status === 'Working').length,
    [data.machines]
  );

  const dueWithin50hList = useMemo(
    () => evaluatedCounters.filter((c) => c.pmStatus.state === 'due_soon'),
    [evaluatedCounters]
  );

  const overdueCountersList = useMemo(
    () => evaluatedCounters.filter((c) => c.pmStatus.state === 'overdue'),
    [evaluatedCounters]
  );

  const openBreakdowns = useMemo(
    () =>
      data.breakdownLogs.filter(
        (b) => b.status !== 'Resolved' && b.status !== 'Closed'
      ),
    [data.breakdownLogs]
  );

  const overdueTasksCount = overdueCountersList.length + openBreakdowns.length;

  const discontinuedParts = useMemo(
    () => data.spareParts.filter((p) => p.lifecycleStatus === 'Discontinued'),
    [data.spareParts]
  );

  const activeLowStock = useMemo(
    () => data.lowStockAlerts.filter((a) => a.alertStatus !== 'Resolved'),
    [data.lowStockAlerts]
  );

  // Build Attention Required table rows
  const attentionRows: AttentionRow[] = useMemo(() => {
    const rows: AttentionRow[] = [];

    for (const c of overdueCountersList) {
      rows.push({
        id: `pm-overdue-${c.schedule.id}`,
        category: 'overdue',
        assetCode: c.machineCode,
        assetName: c.machineName,
        item: c.schedule.title,
        statusLabel: copy.attentionTable.statuses.overdue,
        hoursRemaining: c.pmStatus.remainingHours,
        assignedTo: c.schedule.assignedEngineer || copy.attentionTable.unassigned,
        actionLabel: copy.attentionTable.actions.logPm,
        onAction: () => onNavigate('alerts'),
        severityOrder: 0,
      });
    }

    for (const bd of openBreakdowns) {
      const m = machineMap.get(bd.machineId);
      rows.push({
        id: `bd-${bd.id}`,
        category: 'breakdown',
        assetCode: m?.code || `MCH-${bd.machineId}`,
        assetName: m?.name || `Machine #${bd.machineId}`,
        item: `${bd.ticketCode} · ${bd.failureMode}`,
        statusLabel: copy.attentionTable.statuses.breakdown,
        hoursRemaining: null,
        assignedTo: bd.assignedTechnician || copy.attentionTable.unassigned,
        actionLabel: copy.attentionTable.actions.resolve,
        onAction: () => onNavigate('alerts'),
        severityOrder: 1,
      });
    }

    for (const c of dueWithin50hList) {
      rows.push({
        id: `pm-due-${c.schedule.id}`,
        category: 'due_soon',
        assetCode: c.machineCode,
        assetName: c.machineName,
        item: c.schedule.title,
        statusLabel: copy.attentionTable.statuses.dueSoon,
        hoursRemaining: c.pmStatus.remainingHours,
        assignedTo: c.schedule.assignedEngineer || copy.attentionTable.unassigned,
        actionLabel: copy.attentionTable.actions.logPm,
        onAction: () => onNavigate('alerts'),
        severityOrder: 2,
      });
    }

    for (const al of activeLowStock) {
      const part = partMap.get(al.sparePartId);
      const m = part?.machineId ? machineMap.get(part.machineId) : undefined;
      rows.push({
        id: `stock-${al.id}`,
        category: 'low_stock',
        assetCode: part?.partNumber || `SP-${al.sparePartId}`,
        assetName: m?.name || copy.attentionTable.plantStore,
        item: `${part?.name || `Part #${al.sparePartId}`} (${al.currentQty}/${al.thresholdQty})`,
        statusLabel: copy.attentionTable.statuses.lowStock,
        hoursRemaining: null,
        assignedTo: copy.attentionTable.plantStore,
        actionLabel: copy.attentionTable.actions.restock,
        onAction: () => onNavigate('store'),
        severityOrder: 3,
      });
    }

    for (const part of discontinuedParts) {
      const m = part.machineId ? machineMap.get(part.machineId) : undefined;
      rows.push({
        id: `disc-${part.id}`,
        category: 'discontinued',
        assetCode: part.partNumber,
        assetName: m?.name || copy.attentionTable.plantStore,
        item: part.replacementPartNumber
          ? `${part.name} -> ${part.replacementPartNumber}`
          : part.name,
        statusLabel: copy.attentionTable.statuses.discontinued,
        hoursRemaining: null,
        assignedTo: copy.attentionTable.plantStore,
        actionLabel: copy.attentionTable.actions.replace,
        onAction: () => onNavigate('store'),
        severityOrder: 4,
      });
    }

    return rows.sort((a, b) => {
      if (a.severityOrder !== b.severityOrder) return a.severityOrder - b.severityOrder;
      if (a.hoursRemaining !== null && b.hoursRemaining !== null) {
        return a.hoursRemaining - b.hoursRemaining;
      }
      return a.id.localeCompare(b.id);
    });
  }, [
    overdueCountersList,
    openBreakdowns,
    dueWithin50hList,
    activeLowStock,
    discontinuedParts,
    machineMap,
    partMap,
    copy,
    onNavigate,
  ]);

  const filteredAttentionRows = useMemo(() => {
    if (attentionFilter === 'all') return attentionRows;
    if (attentionFilter === 'overdue') {
      return attentionRows.filter((r) => r.category === 'overdue' || r.category === 'breakdown');
    }
    if (attentionFilter === 'due_soon') {
      return attentionRows.filter((r) => r.category === 'due_soon');
    }
    return attentionRows.filter(
      (r) => r.category === 'low_stock' || r.category === 'discontinued'
    );
  }, [attentionRows, attentionFilter]);

  return (
    <div className="space-y-4">
      {/* =====================================================================
          1. 4 KPI CARDS — 3-COL DESKTOP / 2-COL TABLET HORIZONTAL SPLIT
          ===================================================================== */}
      <section aria-label="Key plant metrics">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* KPI 1: Machines Running */}
          <button
            type="button"
            onClick={() => onNavigate('assets')}
            className="text-left rounded-[6px] border px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors cursor-pointer flex items-stretch justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              boxShadow: 'none',
            }}
          >
            <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Activity
                  className="w-3.5 h-3.5 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: 'var(--ok)' }}
                  aria-hidden="true"
                />
                <span
                  className="font-semibold truncate"
                  style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}
                >
                  {copy.kpis.machinesRunning}
                </span>
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className="counter font-bold"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'var(--text-counter)',
                    lineHeight: 1.05,
                    color: 'var(--text)',
                  }}
                >
                  {runningMachinesCount}
                </span>
                <span
                  className="mono font-semibold truncate"
                  style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                >
                  / {data.machines.length}
                </span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-end justify-between gap-1.5 text-right">
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border font-semibold whitespace-nowrap"
                style={{
                  fontSize: '11px',
                  borderColor:
                    runningMachinesCount === data.machines.length && data.machines.length > 0
                      ? 'var(--ok)'
                      : 'var(--warning)',
                  color:
                    runningMachinesCount === data.machines.length && data.machines.length > 0
                      ? 'var(--ok)'
                      : 'var(--warning)',
                  backgroundColor: 'var(--surface-elevated)',
                }}
              >
                {runningMachinesCount === data.machines.length && data.machines.length > 0 ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {runningMachinesCount === data.machines.length && data.machines.length > 0
                    ? copy.kpis.machinesRunningOk
                    : copy.kpis.machinesRunningAttention}
                </span>
              </span>
              <span
                className="truncate max-w-[140px]"
                style={{ fontSize: '12px', color: 'var(--text-muted)' }}
              >
                {copy.kpis.machinesRunningOf}
              </span>
            </div>
          </button>

          {/* KPI 2: Due Within 50h */}
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            className="text-left rounded-[6px] border px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors cursor-pointer flex items-stretch justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              boxShadow: 'none',
            }}
          >
            <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Clock
                  className="w-3.5 h-3.5 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: dueWithin50hList.length > 0 ? 'var(--warning)' : 'var(--text-muted)' }}
                  aria-hidden="true"
                />
                <span
                  className="font-semibold truncate"
                  style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}
                >
                  {copy.kpis.dueWithin50h}
                </span>
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className="counter font-bold"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'var(--text-counter)',
                    lineHeight: 1.05,
                    color: dueWithin50hList.length > 0 ? 'var(--warning)' : 'var(--text)',
                  }}
                >
                  {dueWithin50hList.length}
                </span>
                <span
                  className="mono font-semibold truncate"
                  style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                >
                  &le;50h
                </span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-end justify-between gap-1.5 text-right">
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border font-semibold whitespace-nowrap"
                style={{
                  fontSize: '11px',
                  borderColor: dueWithin50hList.length > 0 ? 'var(--warning)' : 'var(--ok)',
                  color: dueWithin50hList.length > 0 ? 'var(--warning)' : 'var(--ok)',
                  backgroundColor: 'var(--surface-elevated)',
                }}
              >
                {dueWithin50hList.length > 0 ? (
                  <Clock className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {dueWithin50hList.length > 0
                    ? copy.kpis.dueWithin50hBadge
                    : copy.kpis.dueWithin50hClear}
                </span>
              </span>
              <span
                className="truncate max-w-[140px]"
                style={{ fontSize: '12px', color: 'var(--text-muted)' }}
              >
                {copy.kpis.dueWithin50hSub}
              </span>
            </div>
          </button>

          {/* KPI 3: Overdue Tasks */}
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            className="text-left rounded-[6px] border px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors cursor-pointer flex items-stretch justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              boxShadow: 'none',
            }}
          >
            <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertTriangle
                  className="w-3.5 h-3.5 shrink-0"
                  strokeWidth={1.75}
                  style={{ color: overdueTasksCount > 0 ? 'var(--critical)' : 'var(--text-muted)' }}
                  aria-hidden="true"
                />
                <span
                  className="font-semibold truncate"
                  style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}
                >
                  {copy.kpis.overdueTasks}
                </span>
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className="counter font-bold"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'var(--text-counter)',
                    lineHeight: 1.05,
                    color: overdueTasksCount > 0 ? 'var(--critical)' : 'var(--text)',
                  }}
                >
                  {overdueTasksCount}
                </span>
                <span
                  className="mono font-semibold truncate"
                  style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                >
                  {overdueCountersList.length}+{openBreakdowns.length}
                </span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col items-end justify-between gap-1.5 text-right">
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border font-semibold whitespace-nowrap"
                style={{
                  fontSize: '11px',
                  borderColor: overdueTasksCount > 0 ? 'var(--critical)' : 'var(--ok)',
                  color: overdueTasksCount > 0 ? 'var(--critical)' : 'var(--ok)',
                  backgroundColor: 'var(--surface-elevated)',
                }}
              >
                {overdueTasksCount > 0 ? (
                  <ArrowUp className="w-3 h-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {overdueTasksCount > 0
                    ? copy.kpis.overdueTasksCritical
                    : copy.kpis.overdueTasksClear}
                </span>
              </span>
              <span
                className="truncate max-w-[140px]"
                style={{ fontSize: '12px', color: 'var(--text-muted)' }}
              >
                {copy.kpis.overdueTasksSub}
              </span>
            </div>
          </button>

          {/* KPI 4: Discontinued Parts */}
          <button
            type="button"
            onClick={() => onNavigate('store')}
            className="sm:col-span-1 lg:col-span-3 text-left rounded-[6px] border px-3.5 py-3 sm:px-4 sm:py-3.5 lg:py-2.5 transition-colors cursor-pointer flex items-stretch lg:items-center justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              boxShadow: 'none',
            }}
          >
            <div className="min-w-0 flex-1 flex flex-col lg:flex-row lg:items-center justify-between lg:justify-start gap-1.5 lg:gap-4">
              <div className="flex items-center gap-1.5 min-w-0">
                <ArchiveX
                  className="w-3.5 h-3.5 shrink-0"
                  strokeWidth={1.75}
                  style={{
                    color: discontinuedParts.length > 0 ? 'var(--discontinued)' : 'var(--text-muted)',
                  }}
                  aria-hidden="true"
                />
                <span
                  className="font-semibold truncate"
                  style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}
                >
                  {copy.kpis.discontinuedParts}
                </span>
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className="counter font-bold"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'var(--text-counter)',
                    lineHeight: 1.05,
                    color: 'var(--text)',
                  }}
                >
                  {discontinuedParts.length}
                </span>
                <span
                  className="mono font-semibold truncate"
                  style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                >
                  {data.spareParts.length} SKU
                </span>
              </div>
            </div>

            <div className="shrink-0 flex flex-col lg:flex-row-reverse items-end lg:items-center justify-between gap-1.5 lg:gap-3 text-right">
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border font-semibold whitespace-nowrap"
                style={{
                  fontSize: '11px',
                  borderColor:
                    discontinuedParts.length > 0 ? 'var(--discontinued)' : 'var(--ok)',
                  color:
                    discontinuedParts.length > 0 ? 'var(--text-muted)' : 'var(--ok)',
                  backgroundColor: 'var(--surface-elevated)',
                }}
              >
                {discontinuedParts.length > 0 ? (
                  <MinusCircle
                    className="w-3 h-3 shrink-0"
                    strokeWidth={1.75}
                    style={{ color: 'var(--discontinued)' }}
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {discontinuedParts.length > 0
                    ? copy.kpis.discontinuedPartsFlag
                    : copy.kpis.discontinuedPartsClear}
                </span>
              </span>
              <span
                className="truncate max-w-[140px] lg:max-w-[220px]"
                style={{ fontSize: '12px', color: 'var(--text-muted)' }}
              >
                {copy.kpis.discontinuedPartsSub}
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* =====================================================================
          2. MAINTENANCE COUNTDOWN — 2 CARDS PER ROW HORIZONTAL SPLIT
          ===================================================================== */}
      <section aria-labelledby="maintex-countdown-heading" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="maintex-countdown-heading"
              className="font-bold tracking-tight"
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '22px',
                lineHeight: 'var(--leading-heading)',
                color: 'var(--text)',
              }}
            >
              {copy.countdown.heading}
            </h2>
            <p
              className="mt-0.5 truncate"
              style={{ fontSize: '13px', color: 'var(--text-muted)' }}
            >
              {copy.countdown.subheading}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onCreatePreventiveSchedule && (
              <button
                type="button"
                onClick={openAddCounterModal}
                className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[6px] font-semibold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--on-accent)',
                  fontSize: 'var(--text-label)',
                }}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
                <span>{copy.countdown.addCounterBtn}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[6px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--accent)',
                fontSize: 'var(--text-label)',
              }}
            >
              <span>{copy.countdown.manageLink}</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        {sortedCounters.length === 0 ? (
          <div
            className="rounded-[6px] border py-8 px-6 text-center flex flex-col items-center gap-2.5"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              boxShadow: 'none',
            }}
          >
            <Clock
              className="w-5 h-5"
              strokeWidth={1.75}
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <div className="space-y-1 max-w-md">
              <div
                className="font-semibold"
                style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}
              >
                {copy.countdown.emptyTitle}
              </div>
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                {copy.countdown.emptyDescription}
              </p>
            </div>
            {onCreatePreventiveSchedule && (
              <button
                type="button"
                onClick={openAddCounterModal}
                className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-[6px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--on-accent)',
                  fontSize: 'var(--text-label)',
                }}
              >
                <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                <span>{copy.countdown.addCounterBtn}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sortedCounters.map((item) => {
              const { schedule, machineName, machineCode, assetType, pmStatus, consumedPct } = item;
              const isOverdue = pmStatus.state === 'overdue';
              const isDueSoon = pmStatus.state === 'due_soon';

              const statusColor = isOverdue
                ? 'var(--critical)'
                : isDueSoon
                ? 'var(--warning)'
                : 'var(--ok)';
              const statusText = isOverdue
                ? copy.countdown.overdueLabel
                : isDueSoon
                ? copy.countdown.dueSoonLabel
                : copy.countdown.onScheduleLabel;
              const intervalLabel = `${pmStatus.intervalHours.toLocaleString()}${copy.countdown.hoursSuffix}`;

              return (
                <div
                  key={schedule.id}
                  className="rounded-[6px] border px-3.5 py-3 sm:px-4 sm:py-3 flex flex-col justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: isOverdue ? 'var(--critical)' : 'var(--border)',
                    boxShadow: 'none',
                  }}
                >
                  {/* Top Horizontal Split: Counter Name + Machine Link (Left) | Status Pill (Right) */}
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div
                        className="font-semibold truncate"
                        style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}
                        title={schedule.title}
                      >
                        {schedule.title}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenMachineFolder
                            ? onOpenMachineFolder(schedule.machineId)
                            : onNavigate('assets')
                        }
                        className="mt-0.5 text-left flex items-center gap-1.5 min-w-0 max-w-full cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524] rounded-[4px]"
                      >
                        <span
                          className="truncate font-medium group-hover:underline"
                          style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                        >
                          {machineName}
                        </span>
                        <span
                          className="mono shrink-0"
                          style={{ fontSize: '11px', color: 'var(--text-muted)' }}
                        >
                          · {machineCode} · {assetType}
                        </span>
                      </button>
                    </div>

                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border font-semibold whitespace-nowrap shrink-0"
                      style={{
                        fontSize: '11px',
                        borderColor: statusColor,
                        color: statusColor,
                        backgroundColor: 'var(--surface-elevated)',
                      }}
                    >
                      {isOverdue ? (
                        <ArrowUp className="w-3 h-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                      ) : isDueSoon ? (
                        <Clock className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>{statusText}</span>
                    </span>
                  </div>

                  {/* Bottom Horizontal Split: Large Mono Remaining Hours + Interval (Left) | Edit Action (Right) */}
                  <div className="flex items-end justify-between gap-2.5">
                    <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
                      <div
                        className="counter font-bold whitespace-nowrap"
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 'var(--text-counter)',
                          lineHeight: 1.05,
                          color: isOverdue
                            ? 'var(--critical)'
                            : isDueSoon
                            ? 'var(--warning)'
                            : 'var(--text)',
                        }}
                      >
                        {formatSignedHours(pmStatus.remainingHours, 1)}
                        <span className="ml-0.5 text-sm font-semibold">
                          {copy.countdown.hoursSuffix}
                        </span>
                      </div>
                      <span
                        className="mono font-medium whitespace-nowrap"
                        style={{ fontSize: '12px', color: 'var(--text-muted)' }}
                      >
                        / {intervalLabel} {copy.countdown.ofInterval}
                      </span>
                    </div>

                    {onUpdatePreventiveSchedule && (
                      <button
                        type="button"
                        onClick={() => openEditCounterModal(item)}
                        className="inline-flex items-center gap-1 px-2.5 min-h-[30px] rounded-[4px] border font-medium shrink-0 cursor-pointer transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-muted)',
                          fontSize: '12px',
                        }}
                        title={copy.countdown.modalEditTitle}
                      >
                        <Pencil className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{copy.countdown.editCounterBtn}</span>
                      </button>
                    )}
                  </div>

                  {/* Thin 4px Progress Bar */}
                  <div
                    className="w-full h-[4px] rounded-[2px] overflow-hidden"
                    style={{ backgroundColor: 'var(--surface-elevated)' }}
                    role="progressbar"
                    aria-valuenow={Math.round(consumedPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${schedule.title} ${machineName}`}
                  >
                    <div
                      className="h-full"
                      style={{
                        width: `${consumedPct}%`,
                        backgroundColor: statusColor,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* =====================================================================
          3. ATTENTION REQUIRED TABLE (44px row height, sticky header)
          ===================================================================== */}
      <section aria-labelledby="maintex-attention-heading" className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="maintex-attention-heading"
              className="font-bold tracking-tight"
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '22px',
                lineHeight: 'var(--leading-heading)',
                color: 'var(--text)',
              }}
            >
              {copy.attentionTable.heading}
            </h2>
            <p
              className="mt-0.5 truncate"
              style={{ fontSize: '13px', color: 'var(--text-muted)' }}
            >
              {copy.attentionTable.subheading}
            </p>
          </div>

          <div
            role="group"
            aria-label={copy.attentionTable.heading}
            className="inline-flex items-center p-1 rounded-[6px] border overflow-x-auto no-scrollbar shrink-0"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            {(
              [
                { id: 'all', label: copy.attentionTable.filterAll },
                { id: 'overdue', label: copy.attentionTable.filterOverdue },
                { id: 'due_soon', label: copy.attentionTable.filterDueSoon },
                { id: 'parts', label: copy.attentionTable.filterParts },
              ] as const
            ).map((tab) => {
              const active = attentionFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAttentionFilter(tab.id)}
                  className="px-3 min-h-[32px] rounded-[4px] font-semibold whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                  style={{
                    fontSize: '12px',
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
        </div>

        <div
          className="rounded-[6px] border overflow-hidden"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
            boxShadow: 'none',
          }}
        >
          {filteredAttentionRows.length === 0 ? (
            <div className="py-8 px-6 text-center flex flex-col items-center gap-2.5">
              <CheckCircle2
                className="w-5 h-5"
                strokeWidth={1.75}
                style={{ color: 'var(--ok)' }}
                aria-hidden="true"
              />
              <div className="space-y-1 max-w-md">
                <div className="font-semibold" style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}>
                  {copy.attentionTable.emptyTitle}
                </div>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                  {copy.attentionTable.emptyDescription}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('assets')}
                className="px-4 min-h-[38px] rounded-[6px] border font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  fontSize: 'var(--text-label)',
                }}
              >
                {copy.attentionTable.emptyAction}
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead
                  className="sticky top-0 z-10 border-b"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <tr
                    className="h-[44px]"
                    style={{
                      fontSize: 'var(--text-label)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <th scope="col" className="px-4 font-semibold whitespace-nowrap">
                      {copy.attentionTable.columns.asset}
                    </th>
                    <th scope="col" className="px-4 font-semibold whitespace-nowrap">
                      {copy.attentionTable.columns.item}
                    </th>
                    <th scope="col" className="px-4 font-semibold whitespace-nowrap">
                      {copy.attentionTable.columns.status}
                    </th>
                    <th
                      scope="col"
                      className="px-4 font-semibold whitespace-nowrap text-right"
                    >
                      {copy.attentionTable.columns.hoursRemaining}
                    </th>
                    <th scope="col" className="px-4 font-semibold whitespace-nowrap">
                      {copy.attentionTable.columns.assignedTo}
                    </th>
                    <th
                      scope="col"
                      className="px-4 font-semibold whitespace-nowrap text-right"
                    >
                      {copy.attentionTable.columns.action}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {filteredAttentionRows.map((row) => {
                    const statusColor =
                      row.category === 'overdue' || row.category === 'breakdown'
                        ? 'var(--critical)'
                        : row.category === 'due_soon' || row.category === 'low_stock'
                        ? 'var(--warning)'
                        : 'var(--text-muted)';

                    const borderColor =
                      row.category === 'discontinued' ? 'var(--discontinued)' : statusColor;

                    return (
                      <tr
                        key={row.id}
                        className="h-[44px] transition-colors hover:bg-[var(--surface-elevated)]"
                        style={{
                          borderColor: 'var(--border)',
                          fontSize: 'var(--text-sm)',
                        }}
                      >
                        {/* Asset */}
                        <td className="px-4 py-0 whitespace-nowrap max-w-[200px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="mono font-semibold shrink-0"
                              style={{ fontSize: '12px', color: 'var(--accent)' }}
                            >
                              {row.assetCode}
                            </span>
                            <span
                              className="truncate font-medium"
                              style={{ color: 'var(--text)' }}
                              title={row.assetName}
                            >
                              {row.assetName}
                            </span>
                          </div>
                        </td>

                        {/* Item */}
                        <td className="px-4 py-0 max-w-[240px]">
                          <div
                            className="truncate"
                            style={{ color: 'var(--text)' }}
                            title={row.item}
                          >
                            {row.item}
                          </div>
                        </td>

                        {/* Status (Icon + Text + Color) */}
                        <td className="px-4 py-0 whitespace-nowrap">
                          <span
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border font-semibold"
                            style={{
                              fontSize: '11px',
                              borderColor,
                              color: statusColor,
                              backgroundColor: 'var(--surface-elevated)',
                            }}
                          >
                            {row.category === 'overdue' && (
                              <ArrowUp className="w-3 h-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                            )}
                            {row.category === 'due_soon' && (
                              <Clock className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            {row.category === 'breakdown' && (
                              <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            {row.category === 'low_stock' && (
                              <PackageMinus className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            {row.category === 'discontinued' && (
                              <ArchiveX
                                className="w-3 h-3 shrink-0"
                                strokeWidth={1.75}
                                style={{ color: 'var(--discontinued)' }}
                                aria-hidden="true"
                              />
                            )}
                            <span>{row.statusLabel}</span>
                          </span>
                        </td>

                        {/* Hours Remaining */}
                        <td className="px-4 py-0 whitespace-nowrap text-right">
                          {row.hoursRemaining !== null ? (
                            <span
                              className="mono font-semibold"
                              style={{
                                color:
                                  row.hoursRemaining < 0
                                    ? 'var(--critical)'
                                    : row.hoursRemaining <= 50
                                    ? 'var(--warning)'
                                    : 'var(--text)',
                              }}
                            >
                              {formatSignedHours(row.hoursRemaining, 1)}
                              {copy.countdown.hoursSuffix}
                            </span>
                          ) : (
                            <span className="mono" style={{ color: 'var(--text-muted)' }}>
                              —
                            </span>
                          )}
                        </td>

                        {/* Assigned To */}
                        <td className="px-4 py-0 whitespace-nowrap max-w-[160px]">
                          <span
                            className="block truncate"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {row.assignedTo}
                          </span>
                        </td>

                        {/* Action */}
                        <td className="px-4 py-0 whitespace-nowrap text-right">
                          <button
                            type="button"
                            onClick={row.onAction}
                            className="inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-[4px] border font-semibold cursor-pointer transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                            style={{
                              backgroundColor: 'var(--surface-elevated)',
                              borderColor: 'var(--border)',
                              color: 'var(--text)',
                              fontSize: '12px',
                            }}
                          >
                            <Wrench className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            <span>{row.actionLabel}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          ADD / EDIT COUNTER & DUE TIME MODAL
          ===================================================================== */}
      {counterModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 11, 13, 0.72)' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingCounter) {
              setCounterModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="maintex-counter-modal-title"
            className="w-full max-w-md rounded-[6px] border overflow-hidden"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              boxShadow: 'none',
            }}
          >
            <div
              className="px-5 py-4 border-b flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--surface-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              <h3
                id="maintex-counter-modal-title"
                className="font-bold tracking-tight"
                style={{
                  fontFamily: 'var(--font-heading)',
                  fontSize: 'var(--text-base)',
                  color: 'var(--text)',
                }}
              >
                {editingCounterId
                  ? copy.countdown.modalEditTitle
                  : copy.countdown.modalAddTitle}
              </h3>
              <button
                type="button"
                disabled={savingCounter}
                onClick={() => setCounterModalOpen(false)}
                aria-label={copy.countdown.cancelButton}
                className="min-w-[36px] min-h-[36px] rounded-[4px] border flex items-center justify-center cursor-pointer transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                }}
              >
                <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveCounterModal} noValidate className="p-5 space-y-4">
              {/* Machine Select */}
              <div>
                <label
                  htmlFor="dash-counter-machine"
                  className="block font-semibold mb-1.5"
                  style={{ fontSize: 'var(--text-label)', color: 'var(--text)' }}
                >
                  {copy.countdown.machineLabel}
                </label>
                <select
                  id="dash-counter-machine"
                  value={counterMachineId}
                  onChange={(e) => {
                    setCounterMachineId(Number(e.target.value));
                    setCounterModalError(null);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-[6px] border cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    fontSize: 'var(--text-sm)',
                  }}
                >
                  {data.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} [{sanitizeAssetType(m.assetType)}] — {m.name} (
                      {getEffectiveMachineRunningHours(m, nowMs).toFixed(1)}
                      {copy.countdown.hoursSuffix})
                    </option>
                  ))}
                </select>
              </div>

              {/* Counter Name */}
              <div>
                <label
                  htmlFor="dash-counter-name"
                  className="block font-semibold mb-1.5"
                  style={{ fontSize: 'var(--text-label)', color: 'var(--text)' }}
                >
                  {copy.countdown.counterNameLabel}
                </label>
                <input
                  id="dash-counter-name"
                  type="text"
                  maxLength={120}
                  value={counterTitle}
                  onChange={(e) => {
                    setCounterTitle(e.target.value);
                    setCounterModalError(null);
                  }}
                  placeholder={copy.countdown.counterNamePlaceholder}
                  className="w-full min-h-[44px] px-3 rounded-[6px] border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    fontSize: 'var(--text-sm)',
                  }}
                />
              </div>

              {/* Counter RH & Due Time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="dash-counter-rh"
                    className="block font-semibold mb-1.5"
                    style={{ fontSize: 'var(--text-label)', color: 'var(--text)' }}
                  >
                    {copy.countdown.counterRhLabel}
                  </label>
                  <input
                    id="dash-counter-rh"
                    type="number"
                    min={1}
                    step="0.1"
                    value={counterIntervalHr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCounterIntervalHr(val);
                      if (!editingCounterId && !dueTimeTouched) {
                        setCounterDueTimeHr(val);
                      }
                      setCounterModalError(null);
                    }}
                    className="mono w-full min-h-[44px] px-3 rounded-[6px] border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                      fontSize: 'var(--text-sm)',
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="dash-counter-due"
                    className="block font-semibold mb-1.5"
                    style={{ fontSize: 'var(--text-label)', color: 'var(--text)' }}
                  >
                    {copy.countdown.dueTimeLabel}
                  </label>
                  <input
                    id="dash-counter-due"
                    type="number"
                    step="0.1"
                    value={counterDueTimeHr}
                    onChange={(e) => {
                      setDueTimeTouched(true);
                      setCounterDueTimeHr(e.target.value);
                      setCounterModalError(null);
                    }}
                    className="mono w-full min-h-[44px] px-3 rounded-[6px] border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                      fontSize: 'var(--text-sm)',
                    }}
                  />
                </div>
              </div>

              {/* Live Elapsed & Target Meter Readout */}
              {(() => {
                const intervalVal = Number(counterIntervalHr);
                const dueVal = Number(counterDueTimeHr);
                const validBoth =
                  counterIntervalHr.trim() !== '' &&
                  Number.isFinite(intervalVal) &&
                  intervalVal > 0 &&
                  counterDueTimeHr.trim() !== '' &&
                  Number.isFinite(dueVal);
                const passedVal = validBoth ? Math.round((intervalVal - dueVal) * 10) / 10 : 0;
                const targetMachine = machineMap.get(counterMachineId);
                const currentMeter = targetMachine
                  ? getEffectiveMachineRunningHours(targetMachine, nowMs)
                  : 0;
                const targetMeter = validBoth ? Math.round((currentMeter + dueVal) * 10) / 10 : 0;

                return (
                  <div
                    className="p-3 rounded-[6px] border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--surface-elevated)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    {validBoth && (
                      <div
                        className="mono font-semibold flex flex-wrap gap-x-4 gap-y-1"
                        style={{ fontSize: '12px', color: 'var(--text)' }}
                      >
                        <span>
                          {copy.countdown.elapsedPreview}:{' '}
                          {formatSignedHours(passedVal, 1)}
                          {copy.countdown.hoursSuffix}
                        </span>
                        <span>
                          {copy.countdown.targetMeterLabel}:{' '}
                          {targetMeter.toLocaleString(undefined, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          })}
                          {copy.countdown.hoursSuffix}
                        </span>
                      </div>
                    )}
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                      {copy.countdown.dueTimeHelper}
                    </p>
                  </div>
                );
              })()}

              {counterModalError && (
                <div
                  role="alert"
                  className="p-3 rounded-[6px] border font-medium"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--critical)',
                    color: 'var(--critical)',
                    fontSize: '12px',
                  }}
                >
                  {counterModalError}
                </div>
              )}

              <div
                className="pt-2 flex items-center justify-end gap-2 border-t"
                style={{ borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  disabled={savingCounter}
                  onClick={() => setCounterModalOpen(false)}
                  className="px-4 min-h-[44px] rounded-[6px] border font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    fontSize: 'var(--text-sm)',
                  }}
                >
                  {copy.countdown.cancelButton}
                </button>
                <button
                  type="submit"
                  disabled={savingCounter}
                  className="px-4 min-h-[44px] rounded-[6px] font-semibold cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--on-accent)',
                    fontSize: 'var(--text-sm)',
                  }}
                >
                  {savingCounter ? copy.countdown.savingButton : copy.countdown.saveButton}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
