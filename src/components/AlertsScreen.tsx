import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Bell,
  BellOff,
  CheckCircle2,
  CheckCheck,
  Clock,
  Info,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import {
  NavSectionId,
  PlantStateData,
  computeComponentLifetimeStatus,
  computeRunningHourPmStatus,
  computeSparePartLifetimeStatus,
  getEffectiveComponentRunningHours,
  getEffectiveMachineRunningHours,
  getEffectiveSparePartRunningHours,
  getSparePartParentMachineId,
} from '../types.ts';
import { AppLanguage } from '../lib/onboardingI18n.ts';
import { DASHBOARD_COPY } from '../lib/dashboardI18n.ts';
import { MaintenanceScreen } from './MaintenanceScreen.tsx';
import { ComplaintsScreen } from './ComplaintsScreen.tsx';
import {
  isAlertCleared,
  loadClearedAlertsFromStorage,
  saveClearedAlertsToStorage,
} from '../lib/alertsManager.ts';

interface AlertsScreenProps {
  data: PlantStateData;
  language: AppLanguage;
  companyName?: string;
  companyCode?: string;
  initialView?: 'queue' | 'maintenance' | 'complaints';
  clearedAlertIds?: string[];
  onClearAlert?: (id: string) => void;
  onRestoreAlert?: (id: string) => void;
  onClearAllAlerts?: (ids: string[]) => void;
  onRestoreAllAlerts?: () => void;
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
  onCreateComplaint: (payload: any) => Promise<void>;
  onAdvanceComplaintWorkflow: (
    id: number,
    workflowStage: string,
    assignedTo: string,
    workNotes: string,
    verifiedByProduction: string
  ) => Promise<void>;
}

type AlertPriority = 'overdue' | 'due_soon' | 'info';

interface PrioritizedAlertRow {
  id: string;
  priority: AlertPriority;
  severityLabel: string;
  breadcrumb: string;
  machineId?: number;
  description: string;
  hoursDisplay: string;
  actionLabel: string;
  onAction: () => void;
}

export const AlertsScreen: React.FC<AlertsScreenProps> = ({
  data,
  language,
  companyName,
  companyCode,
  initialView = 'queue',
  clearedAlertIds,
  onClearAlert,
  onRestoreAlert,
  onClearAllAlerts,
  onRestoreAllAlerts,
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
  onCreateComplaint,
  onAdvanceComplaintWorkflow,
}) => {
  const copy = DASHBOARD_COPY[language];
  const [view, setView] = useState<'queue' | 'maintenance' | 'complaints'>(initialView);
  const [statusFilter, setStatusFilter] = useState<'active' | 'cleared'>('active');
  const [priorityFilter, setPriorityFilter] = useState<'all' | AlertPriority>('all');

  // Fallback internal state if not managed by parent App.tsx
  const [internalClearedIds, setInternalClearedIds] = useState<string[]>(() =>
    loadClearedAlertsFromStorage(companyCode)
  );

  const activeClearedIds = clearedAlertIds ?? internalClearedIds;

  const handleClearAlert = (id: string) => {
    if (onClearAlert) {
      onClearAlert(id);
    } else {
      setInternalClearedIds((prev) => {
        const next = prev.includes(id) ? prev : [...prev, id];
        saveClearedAlertsToStorage(next, companyCode);
        return next;
      });
    }
  };

  const handleRestoreAlert = (id: string) => {
    if (onRestoreAlert) {
      onRestoreAlert(id);
    } else {
      setInternalClearedIds((prev) => {
        const next = prev.filter((x) => x !== id);
        saveClearedAlertsToStorage(next, companyCode);
        return next;
      });
    }
  };

  const handleClearAllAlerts = (ids: string[]) => {
    if (onClearAllAlerts) {
      onClearAllAlerts(ids);
    } else {
      setInternalClearedIds((prev) => {
        const next = Array.from(new Set([...prev, ...ids]));
        saveClearedAlertsToStorage(next, companyCode);
        return next;
      });
    }
  };

  const handleRestoreAllAlerts = () => {
    if (onRestoreAllAlerts) {
      onRestoreAllAlerts();
    } else {
      setInternalClearedIds([]);
      saveClearedAlertsToStorage([], companyCode);
    }
  };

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

  // Compile all alerts from equipment schedules, breakdowns, store stock, announcements
  const allAlertRows = useMemo(() => {
    const now = nowMs;
    const list: PrioritizedAlertRow[] = [];

    const getBreadcrumbForMachine = (machineId?: number | null): string => {
      if (!machineId) return 'Plant Store & General';
      const m = data.machines.find((x) => x.id === machineId);
      if (!m) return `Machine #${machineId}`;
      const sec = data.sections.find((s) => s.id === m.sectionId);
      return sec ? `${sec.name} > ${m.code} ${m.name}` : `${m.code} ${m.name}`;
    };

    // 1. Preventive Maintenance Counters (OVERDUE -> DUE <50h -> INFO upcoming)
    for (const pm of data.preventiveSchedules) {
      const m = data.machines.find((x) => x.id === pm.machineId);
      const hr = m ? getEffectiveMachineRunningHours(m, now) : 0;
      const st = computeRunningHourPmStatus(pm, hr);
      const breadcrumb = getBreadcrumbForMachine(pm.machineId);

      if (st.state === 'overdue') {
        list.push({
          id: `pm-ov-${pm.id}`,
          priority: 'overdue',
          severityLabel: copy.countdown.overdueLabel,
          breadcrumb,
          machineId: pm.machineId,
          description: `${pm.scheduleCode || 'PM'}: ${pm.title} (${pm.assignedEngineer || copy.attentionTable.unassigned})`,
          hoursDisplay: `${st.remainingHours.toFixed(1)}${copy.countdown.hoursSuffix}`,
          actionLabel: copy.attentionTable.actions.logPm,
          onAction: () => setView('maintenance'),
        });
      } else if (st.state === 'due_soon') {
        list.push({
          id: `pm-due-${pm.id}`,
          priority: 'due_soon',
          severityLabel: copy.countdown.dueSoonLabel,
          breadcrumb,
          machineId: pm.machineId,
          description: `${pm.scheduleCode || 'PM'}: ${pm.title} (${pm.assignedEngineer || copy.attentionTable.unassigned})`,
          hoursDisplay: `${st.remainingHours.toFixed(1)}${copy.countdown.hoursSuffix}`,
          actionLabel: copy.attentionTable.actions.logPm,
          onAction: () => setView('maintenance'),
        });
      } else if (st.remainingHours <= 500) {
        const cycleHours = Number(pm.intervalHours ?? 0);
        list.push({
          id: `pm-info-${pm.id}`,
          priority: 'info',
          severityLabel: 'INFO',
          breadcrumb,
          machineId: pm.machineId,
          description: `Scheduled service approaching: ${pm.title} (${cycleHours.toLocaleString()}h cycle)`,
          hoursDisplay: `${st.remainingHours.toFixed(1)}${copy.countdown.hoursSuffix}`,
          actionLabel: 'Inspect',
          onAction: () => (onOpenMachineFolder ? onOpenMachineFolder(pm.machineId) : setView('maintenance')),
        });
      }
    }

    // 2. Active Breakdowns (OVERDUE priority)
    for (const bd of data.breakdownLogs) {
      if (bd.status === 'Resolved' || bd.status === 'Closed') continue;
      list.push({
        id: `bd-${bd.id}`,
        priority: 'overdue',
        severityLabel: 'OVERDUE',
        breadcrumb: getBreadcrumbForMachine(bd.machineId),
        machineId: bd.machineId,
        description: `${bd.ticketCode} — ${bd.failureMode}`,
        hoursDisplay: `${Math.round((bd.downtimeMinutes || 0) / 60)}h down`,
        actionLabel: copy.attentionTable.actions.resolve,
        onAction: () => setView('maintenance'),
      });
    }

    // 2b. Component Lifetime Hours (Red OVERDUE >= 100%, Amber DUE SOON >= 85%)
    for (const cmp of data.components) {
      const effCmpHr = getEffectiveComponentRunningHours(cmp, data.machines, now);
      const life = computeComponentLifetimeStatus(cmp, effCmpHr);
      if (life.state === 'overdue') {
        list.push({
          id: `cmp-life-ov-${cmp.id}`,
          priority: 'overdue',
          severityLabel: 'OVERDUE',
          breadcrumb: getBreadcrumbForMachine(cmp.machineId),
          machineId: cmp.machineId,
          description: `Component lifetime exceeded: ${cmp.code} ${cmp.name} (${life.runningHours.toFixed(1)} / ${life.lifetimeHours.toFixed(0)} hr · Installed ${cmp.installedDate || '—'})`,
          hoursDisplay:
            life.overdueHours > 0
              ? `+${life.overdueHours.toFixed(1)}h over`
              : `${Math.round(life.percentUsed)}%`,
          actionLabel: 'Inspect',
          onAction: () =>
            onOpenMachineFolder ? onOpenMachineFolder(cmp.machineId) : onNavigate?.('assets'),
        });
      } else if (life.state === 'warning') {
        list.push({
          id: `cmp-life-warn-${cmp.id}`,
          priority: 'due_soon',
          severityLabel: `${Math.round(life.percentUsed)}% LIFE`,
          breadcrumb: getBreadcrumbForMachine(cmp.machineId),
          machineId: cmp.machineId,
          description: `Component nearing lifetime limit: ${cmp.code} ${cmp.name} (${life.runningHours.toFixed(1)} / ${life.lifetimeHours.toFixed(0)} hr · Installed ${cmp.installedDate || '—'})`,
          hoursDisplay: `${life.remainingHours.toFixed(1)}h left`,
          actionLabel: 'Inspect',
          onAction: () =>
            onOpenMachineFolder ? onOpenMachineFolder(cmp.machineId) : onNavigate?.('assets'),
        });
      }
    }

    // 2c. Linked Spare Part Lifetime Hours (Red OVERDUE >= 100%, Amber DUE SOON >= 85%)
    for (const sp of data.spareParts) {
      const parentMachineId = getSparePartParentMachineId(sp, data.components);
      if (parentMachineId === null) continue;
      const effSpHr = getEffectiveSparePartRunningHours(sp, data.machines, data.components, now);
      const life = computeSparePartLifetimeStatus(sp, effSpHr);
      if (life.state === 'overdue') {
        list.push({
          id: `sp-life-ov-${sp.id}`,
          priority: 'overdue',
          severityLabel: 'OVERDUE',
          breadcrumb: getBreadcrumbForMachine(parentMachineId),
          machineId: parentMachineId,
          description: `Spare part lifetime exceeded: ${sp.partNumber} ${sp.name} (${life.runningHours.toFixed(1)} / ${life.lifetimeHours.toFixed(0)} hr · Replaced ${sp.lastReplacedAt || '—'})`,
          hoursDisplay:
            life.overdueHours > 0
              ? `+${life.overdueHours.toFixed(1)}h over`
              : `${Math.round(life.percentUsed)}%`,
          actionLabel: 'Inspect',
          onAction: () =>
            onOpenMachineFolder ? onOpenMachineFolder(parentMachineId) : onNavigate?.('assets'),
        });
      } else if (life.state === 'warning') {
        list.push({
          id: `sp-life-warn-${sp.id}`,
          priority: 'due_soon',
          severityLabel: `${Math.round(life.percentUsed)}% LIFE`,
          breadcrumb: getBreadcrumbForMachine(parentMachineId),
          machineId: parentMachineId,
          description: `Spare part nearing lifetime limit: ${sp.partNumber} ${sp.name} (${life.runningHours.toFixed(1)} / ${life.lifetimeHours.toFixed(0)} hr · Replaced ${sp.lastReplacedAt || '—'})`,
          hoursDisplay: `${life.remainingHours.toFixed(1)}h left`,
          actionLabel: 'Inspect',
          onAction: () =>
            onOpenMachineFolder ? onOpenMachineFolder(parentMachineId) : onNavigate?.('assets'),
        });
      }
    }

    // 3. Discontinued Parts in Use
    for (const part of data.spareParts) {
      if (part.lifecycleStatus !== 'Discontinued') continue;
      list.push({
        id: `disc-${part.id}`,
        priority: 'due_soon',
        severityLabel: 'DUE <50H',
        breadcrumb: getBreadcrumbForMachine(part.machineId),
        machineId: part.machineId || undefined,
        description: `Discontinued OEM part ${part.partNumber} (${part.name})${
          part.replacementPartNumber ? ` — Alt: ${part.replacementPartNumber}` : ''
        }`,
        hoursDisplay: 'Source alt',
        actionLabel: copy.attentionTable.actions.replace,
        onAction: () => onNavigate?.('store'),
      });
    }

    // 4. Low Stock Alerts (Store Balance only — strictly exclude machine/engine-installed parts)
    for (const al of data.lowStockAlerts) {
      if (al.alertStatus === 'Resolved') continue;
      const part = data.spareParts.find((p) => p.id === al.sparePartId);
      // Exclude asset-linked parts; stock status is strictly for store inventory balance
      if (part && (part.machineId !== null && part.machineId !== undefined || part.componentId !== null && part.componentId !== undefined)) {
        continue;
      }
      list.push({
        id: `ls-${al.id}`,
        priority: 'due_soon',
        severityLabel: 'DUE <50H',
        breadcrumb: 'Plant Store Inventory',
        machineId: undefined,
        description: `Low store inventory: ${part?.partNumber || `SP-${al.sparePartId}`} ${part?.name || ''} (${al.currentQty}/${al.thresholdQty} min)`,
        hoursDisplay: `${al.currentQty} left`,
        actionLabel: copy.attentionTable.actions.restock,
        onAction: () => onNavigate?.('store'),
      });
    }

    // 5. Plant Advisories / Announcements (INFO tier)
    for (const ann of (data.globalAnnouncements || []).slice(0, 3)) {
      list.push({
        id: `ann-${ann.id}`,
        priority: 'info',
        severityLabel: 'INFO',
        breadcrumb: ann.createdBy ? `Control Room · ${ann.createdBy}` : 'Plant Operations Advisory',
        description: `${ann.title}: ${ann.message}`,
        hoursDisplay: 'Advisory',
        actionLabel: 'View Machine',
        onAction: () => onNavigate?.('assets'),
      });
    }

    const rank: Record<AlertPriority, number> = { overdue: 0, due_soon: 1, info: 2 };
    list.sort((a, b) => rank[a.priority] - rank[b.priority]);
    return list;
  }, [data, copy, nowMs, onNavigate, onOpenMachineFolder]);

  // Split into active (un-cleared) vs cleared (silenced)
  const { activeRows, clearedRows } = useMemo(() => {
    const active: PrioritizedAlertRow[] = [];
    const cleared: PrioritizedAlertRow[] = [];

    for (const row of allAlertRows) {
      if (isAlertCleared(row.id, activeClearedIds)) {
        cleared.push(row);
      } else {
        active.push(row);
      }
    }

    return { activeRows: active, clearedRows: cleared };
  }, [allAlertRows, activeClearedIds]);

  // Current partition based on statusFilter ('active' or 'cleared')
  const baseRows = statusFilter === 'active' ? activeRows : clearedRows;

  // Counts for priority filter chips
  const counts = useMemo(
    () => ({
      all: baseRows.length,
      overdue: baseRows.filter((r) => r.priority === 'overdue').length,
      due_soon: baseRows.filter((r) => r.priority === 'due_soon').length,
      info: baseRows.filter((r) => r.priority === 'info').length,
    }),
    [baseRows]
  );

  const visibleRows = useMemo(
    () => (priorityFilter === 'all' ? baseRows : baseRows.filter((r) => r.priority === priorityFilter)),
    [baseRows, priorityFilter]
  );

  return (
    <div className="space-y-6">
      {/* Header + Hairline Mode Tabs */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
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
              {copy.alertsScreen.title}
            </h1>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
              Prioritized escalation feed: OVERDUE &rarr; DUE &lt;50h &rarr; INFO
            </p>
          </div>

          {/* Quick Clear / Read All Toolbar in Header */}
          {view === 'queue' && (
            <div className="flex items-center gap-2">
              {statusFilter === 'active' && activeRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleClearAllAlerts(activeRows.map((r) => r.id))}
                  title="Mark all active alerts as read and stop visual notifications"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--accent)] hover:text-[var(--text)] min-h-[40px]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <CheckCheck className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                  <span>Read All &amp; Stop Alerts</span>
                </button>
              )}

              {statusFilter === 'cleared' && clearedRows.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreAllAlerts}
                  title="Restore all silenced alerts back to active"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--accent)] hover:text-[var(--text)] min-h-[40px]"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <RotateCcw className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                  <span>Restore All Alerts</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div
          role="tablist"
          className="flex items-center gap-6 border-b overflow-x-auto no-scrollbar"
          style={{ borderColor: 'var(--border)' }}
        >
          {(
            [
              { id: 'queue', label: copy.alertsScreen.tabs.all },
              { id: 'maintenance', label: copy.alertsScreen.tabs.maintenance },
              { id: 'complaints', label: copy.alertsScreen.tabs.complaints },
            ] as const
          ).map((tab) => {
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setView(tab.id)}
                className="py-2.5 text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors -mb-px min-h-[44px]"
                style={{
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {view === 'queue' && (
        <div className="space-y-4">
          {/* Read All / Active vs Cleared Status Segmented Switcher & Priority Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Active vs Cleared Status Toggle */}
            <div
              role="group"
              aria-label="Filter by alert status"
              className="inline-flex items-center p-0.5 rounded-[6px] border"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <button
                type="button"
                aria-pressed={statusFilter === 'active'}
                onClick={() => setStatusFilter('active')}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[4px] text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    statusFilter === 'active' ? 'var(--surface-elevated)' : 'transparent',
                  color: statusFilter === 'active' ? 'var(--text)' : 'var(--text-muted)',
                  border: statusFilter === 'active' ? '1px solid var(--border)' : '1px solid transparent',
                }}
              >
                <Bell className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                <span>Active Alerts</span>
                <span className="font-mono-tech tabular-nums font-semibold px-1.5 py-0.2 rounded-[3px] bg-[var(--surface)] text-[var(--text)]">
                  {activeRows.length}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={statusFilter === 'cleared'}
                onClick={() => setStatusFilter('cleared')}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[4px] text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    statusFilter === 'cleared' ? 'var(--surface-elevated)' : 'transparent',
                  color: statusFilter === 'cleared' ? 'var(--text)' : 'var(--text-muted)',
                  border: statusFilter === 'cleared' ? '1px solid var(--border)' : '1px solid transparent',
                }}
              >
                <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span>Cleared / Silenced</span>
                <span className="font-mono-tech tabular-nums font-semibold px-1.5 py-0.2 rounded-[3px] bg-[var(--surface)] text-[var(--text-muted)]">
                  {clearedRows.length}
                </span>
              </button>
            </div>

            {/* Severity Priority Filter Chips */}
            <div
              role="group"
              aria-label="Filter alerts by priority"
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                aria-pressed={priorityFilter === 'all'}
                onClick={() => setPriorityFilter('all')}
                className="inline-flex items-center gap-2 px-3.5 min-h-[38px] rounded-[6px] border text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    priorityFilter === 'all' ? 'var(--surface-elevated)' : 'var(--surface)',
                  borderColor: priorityFilter === 'all' ? 'var(--accent)' : 'var(--border)',
                  color: priorityFilter === 'all' ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                <span>All</span>
                <span className="font-mono-tech tabular-nums">{counts.all}</span>
              </button>

              <button
                type="button"
                aria-pressed={priorityFilter === 'overdue'}
                onClick={() => setPriorityFilter(priorityFilter === 'overdue' ? 'all' : 'overdue')}
                className="inline-flex items-center gap-2 px-3.5 min-h-[38px] rounded-[6px] border text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    priorityFilter === 'overdue' ? 'var(--surface-elevated)' : 'var(--surface)',
                  borderColor: priorityFilter === 'overdue' ? 'var(--critical)' : 'var(--border)',
                  color: priorityFilter === 'overdue' ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                <ArrowUp className="w-3.5 h-3.5 text-[var(--critical)]" aria-hidden="true" />
                <span>OVERDUE</span>
                <span
                  className="font-mono-tech tabular-nums font-semibold"
                  style={{ color: counts.overdue > 0 ? 'var(--critical)' : 'var(--text-muted)' }}
                >
                  {counts.overdue}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={priorityFilter === 'due_soon'}
                onClick={() => setPriorityFilter(priorityFilter === 'due_soon' ? 'all' : 'due_soon')}
                className="inline-flex items-center gap-2 px-3.5 min-h-[38px] rounded-[6px] border text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    priorityFilter === 'due_soon' ? 'var(--surface-elevated)' : 'var(--surface)',
                  borderColor: priorityFilter === 'due_soon' ? 'var(--warning)' : 'var(--border)',
                  color: priorityFilter === 'due_soon' ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                <Clock className="w-3.5 h-3.5 text-[var(--warning)]" aria-hidden="true" />
                <span>DUE &lt;50H</span>
                <span
                  className="font-mono-tech tabular-nums font-semibold"
                  style={{ color: counts.due_soon > 0 ? 'var(--warning)' : 'var(--text-muted)' }}
                >
                  {counts.due_soon}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={priorityFilter === 'info'}
                onClick={() => setPriorityFilter(priorityFilter === 'info' ? 'all' : 'info')}
                className="inline-flex items-center gap-2 px-3.5 min-h-[38px] rounded-[6px] border text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor:
                    priorityFilter === 'info' ? 'var(--surface-elevated)' : 'var(--surface)',
                  borderColor: priorityFilter === 'info' ? 'var(--info)' : 'var(--border)',
                  color: priorityFilter === 'info' ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                <Info className="w-3.5 h-3.5 text-[var(--info)]" aria-hidden="true" />
                <span>INFO</span>
                <span
                  className="font-mono-tech tabular-nums font-semibold"
                  style={{ color: counts.info > 0 ? 'var(--info)' : 'var(--text-muted)' }}
                >
                  {counts.info}
                </span>
              </button>
            </div>
          </div>

          {/* Prioritized Queue Rows */}
          <div
            className="rounded-[6px] border divide-y"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            {visibleRows.length === 0 ? (
              <div className="py-12 px-6 text-center flex flex-col items-center gap-3">
                <CheckCircle2
                  className="w-7 h-7"
                  strokeWidth={1.75}
                  style={{ color: 'var(--ok)' }}
                  aria-hidden="true"
                />
                <div className="font-semibold text-base" style={{ color: 'var(--text)' }}>
                  {statusFilter === 'active'
                    ? activeRows.length === 0 && clearedRows.length > 0
                      ? 'All Plant Alerts Cleared & Stopped'
                      : copy.alertsScreen.noAlertsTitle
                    : 'No Cleared or Silenced Alerts'}
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: '440px' }}>
                  {statusFilter === 'active'
                    ? activeRows.length === 0 && clearedRows.length > 0
                      ? `All ${clearedRows.length} active warnings have been stopped and acknowledged. You can review or restore them at any time.`
                      : copy.alertsScreen.noAlertsBody
                    : 'When you stop or dismiss active alarms from the feed or notification bar, they will be archived here.'}
                </p>
                {statusFilter === 'active' && clearedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('cleared')}
                    className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-elevated)] text-xs font-semibold min-h-[44px] cursor-pointer hover:border-[var(--accent)]"
                  >
                    <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    <span>View Cleared Alerts ({clearedRows.length})</span>
                  </button>
                )}
                {statusFilter === 'cleared' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('active')}
                    className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-elevated)] text-xs font-semibold min-h-[44px] cursor-pointer hover:border-[var(--accent)]"
                  >
                    <Bell className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                    <span>Return to Active Alerts</span>
                  </button>
                )}
              </div>
            ) : (
              visibleRows.map((row) => {
                const isOverdue = row.priority === 'overdue';
                const isDueSoon = row.priority === 'due_soon';
                const badgeClass = isOverdue
                  ? 'cmms-badge-critical'
                  : isDueSoon
                  ? 'cmms-badge-warning'
                  : 'cmms-badge-info';
                const Icon = isOverdue ? ArrowUp : isDueSoon ? AlertTriangle : Info;
                const hoursColor = isOverdue
                  ? 'var(--critical)'
                  : isDueSoon
                  ? 'var(--warning)'
                  : 'var(--info)';

                return (
                  <div
                    key={row.id}
                    style={{ borderColor: 'var(--border)' }}
                    className="px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[var(--surface-elevated)]/60 transition-colors"
                  >
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-xs font-semibold ${badgeClass}`}
                        >
                          <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>{row.severityLabel}</span>
                        </span>
                        {row.machineId && onOpenMachineFolder ? (
                          <button
                            type="button"
                            onClick={() => onOpenMachineFolder(row.machineId!)}
                            title={row.breadcrumb}
                            className="text-xs font-semibold text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                          >
                            {row.breadcrumb}
                          </button>
                        ) : (
                          <span
                            className="text-xs font-semibold text-[var(--text-muted)]"
                            title={row.breadcrumb}
                          >
                            {row.breadcrumb}
                          </span>
                        )}

                        {statusFilter === 'cleared' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] text-xs font-semibold bg-[var(--surface-elevated)] text-[var(--text-muted)] border border-[var(--border)]">
                            <BellOff className="w-2.5 h-2.5" aria-hidden="true" />
                            <span>Silenced</span>
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-medium text-[var(--text)]">
                        {row.description}
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0">
                      <span
                        className="font-mono-tech font-semibold tabular-nums text-sm mr-1"
                        style={{ color: hoursColor }}
                      >
                        {row.hoursDisplay}
                      </span>

                      {/* Primary Work Action */}
                      <button
                        type="button"
                        onClick={row.onAction}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[6px] border font-semibold cursor-pointer text-xs"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                        }}
                      >
                        <Wrench className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{row.actionLabel}</span>
                      </button>

                      {/* Stop / Clear Alert Button vs Restore Alert Button */}
                      {statusFilter === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleClearAlert(row.id)}
                          title="Stop this alert and silence notifications"
                          className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[6px] border font-semibold cursor-pointer text-xs transition-colors hover:border-[var(--critical)] hover:text-[var(--critical)]"
                          style={{
                            backgroundColor: 'var(--surface-elevated)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <BellOff className="w-3.5 h-3.5 text-[var(--critical)]" strokeWidth={1.75} aria-hidden="true" />
                          <span>Stop Alert</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRestoreAlert(row.id)}
                          title="Restore this alert back to active feed"
                          className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[6px] border font-semibold cursor-pointer text-xs transition-colors hover:border-[var(--accent)] hover:text-[var(--text)]"
                          style={{
                            backgroundColor: 'var(--surface-elevated)',
                            borderColor: 'var(--border)',
                            color: 'var(--text)',
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-[var(--accent-text)]" strokeWidth={1.75} aria-hidden="true" />
                          <span>Restore Alert</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {view === 'maintenance' && (
        <MaintenanceScreen
          data={data}
          companyName={companyName}
          companyCode={companyCode}
          onNavigate={onNavigate}
          onOpenMachineFolder={onOpenMachineFolder}
          onLogBreakdown={onLogBreakdown}
          onUpdateBreakdownStatus={onUpdateBreakdownStatus}
          onLogDailyMaintenance={onLogDailyMaintenance}
          onCreatePreventiveSchedule={onCreatePreventiveSchedule}
          onUpdatePreventiveSchedule={onUpdatePreventiveSchedule}
          onDeletePreventiveSchedule={onDeletePreventiveSchedule}
          onCompletePreventiveSchedule={onCompletePreventiveSchedule}
          onUpdateRunningHours={onUpdateRunningHours}
          onToggleMachineStatus={onToggleMachineStatus}
        />
      )}

      {view === 'complaints' && (
        <ComplaintsScreen
          data={data}
          companyName={companyName}
          companyCode={companyCode}
          onNavigate={onNavigate}
          onOpenMachineFolder={onOpenMachineFolder}
          onCreateComplaint={onCreateComplaint}
          onAdvanceWorkflow={onAdvanceComplaintWorkflow}
        />
      )}
    </div>
  );
};
