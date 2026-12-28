import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArchiveX,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Clock,
  Layers,
  PackageMinus,
  Wrench,
} from 'lucide-react';
import {
  AssetType,
  NavSectionId,
  PlantStateData,
  PreventiveSchedule,
  RunningHourPmStatus,
  computeComponentLifetimeStatus,
  computeRunningHourPmStatus,
  computeSparePartLifetimeStatus,
  getEffectiveComponentRunningHours,
  getEffectiveMachineRunningHours,
  getEffectiveSparePartRunningHours,
  getSparePartParentMachineId,
  sanitizeAssetType,
} from '../types.ts';
import { AppLanguage } from '../lib/onboardingI18n.ts';
import { DASHBOARD_COPY } from '../lib/dashboardI18n.ts';

interface DashboardScreenProps {
  data: PlantStateData;
  language: AppLanguage;
  companyName?: string;
  onNavigate: (section: NavSectionId) => void;
  isSectionScoped?: boolean;
  onOpenMachineFolder?: (
    machineId: number,
    componentId?: number | null,
    sparePartId?: number | null
  ) => void;
  onCreatePreventiveSchedule?: (payload: any) => Promise<void>;
  onUpdatePreventiveSchedule?: (id: number, payload: any) => Promise<void>;
}

type AttentionCategory = 'overdue' | 'due_soon' | 'breakdown' | 'low_stock' | 'discontinued';

interface AttentionRow {
  id: string;
  category: AttentionCategory;
  assetCode: string;
  assetName: string;
  machineId: number | null;
  sparePartId: number | null;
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
  isRunning: boolean;
  machineStatus: string;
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
  isSectionScoped = false,
  onNavigate,
  onOpenMachineFolder,
}) => {
  const copy = DASHBOARD_COPY[language];
  const [attentionFilter, setAttentionFilter] = useState<'all' | 'overdue' | 'due_soon' | 'parts'>(
    'all'
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasAnyRunningMachine = useMemo(
    () => data.machines.some((m) => m.status === 'Running' && m.lastStartedAt),
    [data.machines]
  );

  useEffect(() => {
    setNowMs(Date.now());
    if (!hasAnyRunningMachine) return;
    const timer = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        setNowMs(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasAnyRunningMachine]);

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

  // Evaluate all preventive maintenance counters ordered by urgency
  const evaluatedCounters: CounterEval[] = useMemo(() => {
    const list = data.preventiveSchedules.map((pm) => {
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
        isRunning: machine?.status === 'Running',
        machineStatus: machine?.status || 'Stopped',
        pmStatus,
        consumedPct,
      };
    });

    return list.sort((a, b) => a.pmStatus.remainingHours - b.pmStatus.remainingHours);
  }, [data.preventiveSchedules, machineMap, nowMs]);

  // KPI metrics
  const runningMachinesCount = useMemo(
    () => data.machines.filter((m) => m.status === 'Running' || m.status === 'Working').length,
    [data.machines]
  );
  const stoppedMachinesCount = Math.max(0, data.machines.length - runningMachinesCount);

  const dueWithin50hList = useMemo(
    () => evaluatedCounters.filter((c) => c.pmStatus.state === 'due_soon'),
    [evaluatedCounters]
  );

  const overdueCountersList = useMemo(
    () => evaluatedCounters.filter((c) => c.pmStatus.state === 'overdue'),
    [evaluatedCounters]
  );

  const openBreakdowns = useMemo(
    () => data.breakdownLogs.filter((b) => b.status !== 'Resolved' && b.status !== 'Closed'),
    [data.breakdownLogs]
  );

  const componentAlerts = useMemo(() => {
    const overdue: Array<{ cmp: (typeof data.components)[number]; life: ReturnType<typeof computeComponentLifetimeStatus> }> = [];
    const warning: Array<{ cmp: (typeof data.components)[number]; life: ReturnType<typeof computeComponentLifetimeStatus> }> = [];
    for (const cmp of data.components) {
      const effHr = getEffectiveComponentRunningHours(cmp, data.machines, nowMs);
      const life = computeComponentLifetimeStatus(cmp, effHr);
      if (life.state === 'overdue') overdue.push({ cmp, life });
      else if (life.state === 'warning') warning.push({ cmp, life });
    }
    return { overdue, warning };
  }, [data.components, data.machines, nowMs]);

  const sparePartAlerts = useMemo(() => {
    const overdue: Array<{ sp: (typeof data.spareParts)[number]; parentMachineId: number; life: ReturnType<typeof computeSparePartLifetimeStatus> }> = [];
    const warning: Array<{ sp: (typeof data.spareParts)[number]; parentMachineId: number; life: ReturnType<typeof computeSparePartLifetimeStatus> }> = [];
    for (const sp of data.spareParts) {
      const parentMachineId = getSparePartParentMachineId(sp, data.components);
      if (parentMachineId === null) continue;
      const effHr = getEffectiveSparePartRunningHours(sp, data.machines, data.components, nowMs);
      const life = computeSparePartLifetimeStatus(sp, effHr);
      if (life.state === 'overdue') overdue.push({ sp, parentMachineId, life });
      else if (life.state === 'warning') warning.push({ sp, parentMachineId, life });
    }
    return { overdue, warning };
  }, [data.spareParts, data.machines, data.components, nowMs]);

  const overdueTasksCount =
    overdueCountersList.length +
    openBreakdowns.length +
    componentAlerts.overdue.length +
    sparePartAlerts.overdue.length;

  const discontinuedParts = useMemo(
    () => data.spareParts.filter((p) => p.lifecycleStatus === 'Discontinued'),
    [data.spareParts]
  );

  const discontinuedInUseCount = useMemo(
    () =>
      discontinuedParts.filter((p) => p.machineId !== null || (p.installedQty || 0) > 0).length,
    [discontinuedParts]
  );

  const activeLowStock = useMemo(
    () =>
      data.lowStockAlerts.filter((a) => {
        if (a.alertStatus === 'Resolved') return false;
        const part = data.spareParts.find((p) => p.id === a.sparePartId);
        // Exclude asset-linked parts; stock tracking is strictly for store inventory
        if (part && (part.machineId !== null || part.componentId !== null)) return false;
        return true;
      }),
    [data.lowStockAlerts, data.spareParts]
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
        machineId: c.schedule.machineId,
        sparePartId: null,
        item: `${c.schedule.title} (${c.pmStatus.intervalHours.toLocaleString()}h)`,
        statusLabel: copy.attentionTable.statuses.overdue,
        hoursRemaining: c.pmStatus.remainingHours,
        assignedTo: c.schedule.assignedEngineer || copy.attentionTable.unassigned,
        actionLabel: copy.attentionTable.actions.logPm,
        onAction: () => {
          if (onOpenMachineFolder) {
            onOpenMachineFolder(c.schedule.machineId);
          } else {
            onNavigate('alerts');
          }
        },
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
        machineId: bd.machineId,
        sparePartId: null,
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
        machineId: c.schedule.machineId,
        sparePartId: null,
        item: `${c.schedule.title} (${c.pmStatus.intervalHours.toLocaleString()}h)`,
        statusLabel: copy.attentionTable.statuses.dueSoon,
        hoursRemaining: c.pmStatus.remainingHours,
        assignedTo: c.schedule.assignedEngineer || copy.attentionTable.unassigned,
        actionLabel: copy.attentionTable.actions.logPm,
        onAction: () => {
          if (onOpenMachineFolder) {
            onOpenMachineFolder(c.schedule.machineId);
          } else {
            onNavigate('alerts');
          }
        },
        severityOrder: 2,
      });
    }

    for (const { cmp, life } of componentAlerts.overdue) {
      const m = machineMap.get(cmp.machineId);
      rows.push({
        id: `cmp-life-ov-${cmp.id}`,
        category: 'overdue',
        assetCode: m?.code || cmp.code,
        assetName: m ? `${m.name} › ${cmp.name}` : cmp.name,
        machineId: cmp.machineId,
        sparePartId: null,
        item: `${cmp.code} · ${life.runningHours.toFixed(1)}/${life.lifetimeHours.toFixed(0)}h`,
        statusLabel: copy.attentionTable.statuses.overdue,
        hoursRemaining: life.remainingHours,
        assignedTo: copy.attentionTable.unassigned,
        actionLabel: 'Inspect',
        onAction: () => {
          if (onOpenMachineFolder) onOpenMachineFolder(cmp.machineId, cmp.id);
          else onNavigate('assets');
        },
        severityOrder: 0,
      });
    }

    for (const { sp, parentMachineId, life } of sparePartAlerts.overdue) {
      const m = machineMap.get(parentMachineId);
      rows.push({
        id: `sp-life-ov-${sp.id}`,
        category: 'overdue',
        assetCode: sp.partNumber,
        assetName: m ? `${m.name} › ${sp.name}` : sp.name,
        machineId: parentMachineId,
        sparePartId: sp.id,
        item: `${sp.partNumber} · ${life.runningHours.toFixed(1)}/${life.lifetimeHours.toFixed(0)}h`,
        statusLabel: copy.attentionTable.statuses.overdue,
        hoursRemaining: life.remainingHours,
        assignedTo: copy.attentionTable.unassigned,
        actionLabel: 'Inspect',
        onAction: () => {
          if (onOpenMachineFolder) onOpenMachineFolder(parentMachineId, sp.componentId, sp.id);
          else onNavigate('assets');
        },
        severityOrder: 0,
      });
    }

    for (const { cmp, life } of componentAlerts.warning) {
      const m = machineMap.get(cmp.machineId);
      rows.push({
        id: `cmp-life-warn-${cmp.id}`,
        category: 'due_soon',
        assetCode: m?.code || cmp.code,
        assetName: m ? `${m.name} › ${cmp.name}` : cmp.name,
        machineId: cmp.machineId,
        sparePartId: null,
        item: `${cmp.code} · ${Math.round(life.percentUsed)}% life`,
        statusLabel: copy.attentionTable.statuses.dueSoon,
        hoursRemaining: life.remainingHours,
        assignedTo: copy.attentionTable.unassigned,
        actionLabel: 'Inspect',
        onAction: () => {
          if (onOpenMachineFolder) onOpenMachineFolder(cmp.machineId, cmp.id);
          else onNavigate('assets');
        },
        severityOrder: 2,
      });
    }

    for (const { sp, parentMachineId, life } of sparePartAlerts.warning) {
      const m = machineMap.get(parentMachineId);
      rows.push({
        id: `sp-life-warn-${sp.id}`,
        category: 'due_soon',
        assetCode: sp.partNumber,
        assetName: m ? `${m.name} › ${sp.name}` : sp.name,
        machineId: parentMachineId,
        sparePartId: sp.id,
        item: `${sp.partNumber} · ${Math.round(life.percentUsed)}% life`,
        statusLabel: copy.attentionTable.statuses.dueSoon,
        hoursRemaining: life.remainingHours,
        assignedTo: copy.attentionTable.unassigned,
        actionLabel: 'Inspect',
        onAction: () => {
          if (onOpenMachineFolder) onOpenMachineFolder(parentMachineId, sp.componentId, sp.id);
          else onNavigate('assets');
        },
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
        assetName: m ? `${m.code} · ${m.name}` : copy.attentionTable.plantStore,
        machineId: part?.machineId ?? null,
        sparePartId: part?.id ?? null,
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
        assetName: m ? `${m.code} · ${m.name}` : copy.attentionTable.plantStore,
        machineId: part.machineId ?? null,
        sparePartId: part.id,
        item: part.replacementPartNumber
          ? `${part.name} -> ${part.replacementPartNumber}`
          : part.name,
        statusLabel: copy.attentionTable.statuses.discontinued,
        hoursRemaining: null,
        assignedTo: copy.attentionTable.plantStore,
        actionLabel: copy.attentionTable.actions.replace,
        onAction: () => {
          if (part.machineId && onOpenMachineFolder) {
            onOpenMachineFolder(part.machineId, part.componentId, part.id);
          } else {
            onNavigate('store');
          }
        },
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
    componentAlerts,
    sparePartAlerts,
    activeLowStock,
    discontinuedParts,
    machineMap,
    partMap,
    copy,
    onNavigate,
    onOpenMachineFolder,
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

  const renderStatusBadge = (
    category: AttentionCategory,
    label: string
  ) => {
    if (category === 'overdue' || category === 'breakdown') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--critical)] whitespace-nowrap">
          {category === 'overdue' ? (
            <ArrowUp className="w-3 h-3 shrink-0" strokeWidth={2.25} aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{label}</span>
        </span>
      );
    }
    if (category === 'due_soon' || category === 'low_stock') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--warning)] whitespace-nowrap">
          {category === 'due_soon' ? (
            <Clock className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <PackageMinus className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{label}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap">
        <ArchiveX className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  };

  return (
    <div className="space-y-8">
      {isSectionScoped && (
        <div
          role="region"
          aria-label="Assigned section scope"
          className="rounded-[6px] border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Layers
              className="w-4 h-4 shrink-0 mt-0.5"
              style={{ color: 'var(--accent)' }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                {data.sections.length > 0
                  ? `Section-Scoped View: ${data.sections.map((s) => `${s.code} — ${s.name}`).join(', ')}`
                  : 'Section-Scoped View'}
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {data.sections.length > 0
                  ? 'Dashboard KPIs, running-hour counters, and alerts are filtered to your assigned section only.'
                  : 'No plant section is currently linked to your profile. Ask your Plant Admin to assign your section in Users & Roles.'}
              </div>
            </div>
          </div>
          <span
            className="mono text-xs font-semibold px-2 py-1 rounded-[4px] border shrink-0"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--accent)',
            }}
          >
            Assigned Section Only
          </span>
        </div>
      )}

      {/* =====================================================================
          1. SLIM RECTANGULAR KPI CARDS (Label + Tabular Readout)
          ===================================================================== */}
      <section aria-label="Key plant metrics">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* KPI 1: Machines Running */}
          <button
            type="button"
            onClick={() => onNavigate('assets')}
            className="text-left rounded-[6px] border px-3.5 py-2.5 min-h-[54px] transition-colors cursor-pointer flex items-center justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Activity
                className="w-4 h-4 shrink-0"
                strokeWidth={1.75}
                style={{ color: 'var(--ok)' }}
                aria-hidden="true"
              />
              <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                {copy.kpis.machinesRunning}
              </span>
            </div>
            <span className="mono text-[15px] font-semibold tabular-nums text-[var(--text-primary)] shrink-0">
              {runningMachinesCount}
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                /{data.machines.length}
              </span>
            </span>
          </button>

          {/* KPI 2: Due Within 50h */}
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            className="text-left rounded-[6px] border px-3.5 py-2.5 min-h-[54px] transition-colors cursor-pointer flex items-center justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Clock
                className="w-4 h-4 shrink-0"
                strokeWidth={1.75}
                style={{
                  color: dueWithin50hList.length > 0 ? 'var(--warning)' : 'var(--text-muted)',
                }}
                aria-hidden="true"
              />
              <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                {copy.kpis.dueWithin50h}
              </span>
            </div>
            <span
              className="mono text-[15px] font-semibold tabular-nums shrink-0"
              style={{
                color: dueWithin50hList.length > 0 ? 'var(--warning)' : 'var(--text-primary)',
              }}
            >
              {dueWithin50hList.length}
            </span>
          </button>

          {/* KPI 3: Overdue Tasks */}
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            className="text-left rounded-[6px] border px-3.5 py-2.5 min-h-[54px] transition-colors cursor-pointer flex items-center justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle
                className="w-4 h-4 shrink-0"
                strokeWidth={1.75}
                style={{ color: overdueTasksCount > 0 ? 'var(--critical)' : 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                {copy.kpis.overdueTasks}
              </span>
            </div>
            <span
              className="mono text-[15px] font-semibold tabular-nums shrink-0"
              style={{
                color: overdueTasksCount > 0 ? 'var(--critical)' : 'var(--text-primary)',
              }}
            >
              {overdueTasksCount}
            </span>
          </button>

          {/* KPI 4: Discontinued Parts in Use */}
          <button
            type="button"
            onClick={() => onNavigate('store')}
            className="text-left rounded-[6px] border px-3.5 py-2.5 min-h-[54px] transition-colors cursor-pointer flex items-center justify-between gap-3 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ArchiveX
                className="w-4 h-4 shrink-0"
                strokeWidth={1.75}
                style={{
                  color: discontinuedInUseCount > 0 ? 'var(--critical)' : 'var(--text-muted)',
                }}
                aria-hidden="true"
              />
              <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                {copy.kpis.discontinuedParts}
              </span>
            </div>
            <span
              className="mono text-[15px] font-semibold tabular-nums shrink-0"
              style={{
                color: discontinuedInUseCount > 0 ? 'var(--critical)' : 'var(--text-primary)',
              }}
            >
              {discontinuedInUseCount}
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                /{data.spareParts.length}
              </span>
            </span>
          </button>
        </div>
      </section>



      {/* =====================================================================
          3. ATTENTION REQUIRED TABLE (6 Columns, 44px Rows, Sticky Header)
          ===================================================================== */}
      <section aria-labelledby="maintex-attention-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border)' }}>
          <div>
            <h2
              id="maintex-attention-heading"
              className="font-semibold tracking-tight"
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '20px',
                lineHeight: 'var(--leading-heading)',
                color: 'var(--text)',
              }}
            >
              {copy.attentionTable.heading}
            </h2>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
              {copy.attentionTable.subheading}
            </p>
          </div>

          <div
            role="group"
            aria-label={copy.attentionTable.heading}
            className="inline-flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0"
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
                  className="px-3 min-h-[36px] rounded-[6px] font-semibold whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]"
                  style={{
                    fontSize: '12px',
                    backgroundColor: active ? 'var(--surface-elevated)' : 'transparent',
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

        <div>
          {filteredAttentionRows.length === 0 ? (
            <div
              className="rounded-[6px] border py-10 px-6 text-center flex flex-col items-center gap-2.5"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <CheckCircle2
                className="w-6 h-6"
                strokeWidth={1.75}
                style={{ color: 'var(--ok)' }}
                aria-hidden="true"
              />
              <div className="space-y-1 max-w-md">
                <div className="font-semibold" style={{ fontSize: 'var(--text-base)', color: 'var(--text)' }}>
                  {copy.attentionTable.emptyTitle}
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  {copy.attentionTable.emptyDescription}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('assets')}
                className="px-4 min-h-[44px] rounded-[6px] border font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  fontSize: '13px',
                }}
              >
                {copy.attentionTable.emptyAction}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAttentionRows.map((row) => {
                const hoursColor =
                  row.hoursRemaining !== null && row.hoursRemaining < 0
                    ? 'var(--critical)'
                    : row.hoursRemaining !== null && row.hoursRemaining <= 50
                    ? 'var(--warning)'
                    : 'var(--text-muted)';

                return (
                  <div
                    key={row.id}
                    className="rounded-[6px] border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    {/* Slim rectangular name box */}
                    <button
                      type="button"
                      onClick={row.onAction}
                      title={`${row.assetCode} — ${row.assetName}`}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--surface-elevated)]/60 transition-colors cursor-pointer flex items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F5A524]"
                    >
                      <span className="text-[15px] font-normal text-[var(--text-primary)] truncate">
                        {row.assetName}
                      </span>
                      {row.hoursRemaining !== null ? (
                        <span
                          className="mono text-[13px] font-semibold tabular-nums shrink-0"
                          style={{ color: hoursColor }}
                        >
                          {formatSignedHours(row.hoursRemaining, 1)}
                          {copy.countdown.hoursSuffix}
                        </span>
                      ) : (
                        <span className="mono text-xs text-[var(--text-muted)] shrink-0">
                          {row.assetCode}
                        </span>
                      )}
                    </button>

                    {/* Tidy metadata & action bar directly beneath */}
                    <div className="px-3.5 py-1.5 bg-[var(--surface-elevated)] border-t border-[var(--text-muted)]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--text-muted)] min-w-0">
                        <span className="truncate text-[var(--text-secondary)] font-medium">
                          {row.item}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        {renderStatusBadge(row.category, row.statusLabel)}
                        <span aria-hidden="true">&middot;</span>
                        <span className="truncate">{row.assignedTo}</span>
                      </div>

                      <button
                        type="button"
                        onClick={row.onAction}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--border-color)]/30 bg-[var(--surface)] hover:border-[var(--accent-color)] text-[var(--text-primary)] hover:text-[var(--accent-text)] font-semibold min-h-[34px] whitespace-nowrap cursor-pointer transition-colors shrink-0"
                      >
                        <Wrench className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{row.actionLabel}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
