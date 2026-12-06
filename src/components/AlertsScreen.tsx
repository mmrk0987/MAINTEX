import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveX,
  ArrowUp,
  Bell,
  CheckCircle2,
  Clock,
  PackageMinus,
  Wrench,
} from 'lucide-react';
import {
  NavSectionId,
  PlantStateData,
  computeRunningHourPmStatus,
  getEffectiveMachineRunningHours,
} from '../types.ts';
import { AppLanguage } from '../lib/onboardingI18n.ts';
import { DASHBOARD_COPY } from '../lib/dashboardI18n.ts';
import { MaintenanceScreen } from './MaintenanceScreen.tsx';
import { ComplaintsScreen } from './ComplaintsScreen.tsx';

interface AlertsScreenProps {
  data: PlantStateData;
  language: AppLanguage;
  companyName?: string;
  companyCode?: string;
  initialView?: 'queue' | 'maintenance' | 'complaints';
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

export const AlertsScreen: React.FC<AlertsScreenProps> = ({
  data,
  language,
  companyName,
  companyCode,
  initialView = 'queue',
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

  const summary = useMemo(() => {
    const now = Date.now();
    let overdue = 0;
    let dueSoon = 0;
    const pmAlerts: {
      id: number;
      machineCode: string;
      machineName: string;
      title: string;
      remainingHours: number;
      state: 'overdue' | 'due_soon';
      assignee: string;
    }[] = [];

    for (const pm of data.preventiveSchedules) {
      const m = data.machines.find((x) => x.id === pm.machineId);
      const hr = m ? getEffectiveMachineRunningHours(m, now) : 0;
      const st = computeRunningHourPmStatus(pm, hr);
      if (st.state === 'overdue') {
        overdue += 1;
        pmAlerts.push({
          id: pm.id,
          machineCode: m?.code || `MCH-${pm.machineId}`,
          machineName: m?.name || `Machine #${pm.machineId}`,
          title: pm.title,
          remainingHours: st.remainingHours,
          state: 'overdue',
          assignee: pm.assignedEngineer || copy.attentionTable.unassigned,
        });
      } else if (st.state === 'due_soon') {
        dueSoon += 1;
        pmAlerts.push({
          id: pm.id,
          machineCode: m?.code || `MCH-${pm.machineId}`,
          machineName: m?.name || `Machine #${pm.machineId}`,
          title: pm.title,
          remainingHours: st.remainingHours,
          state: 'due_soon',
          assignee: pm.assignedEngineer || copy.attentionTable.unassigned,
        });
      }
    }

    const breakdowns = data.breakdownLogs.filter(
      (b) => b.status !== 'Resolved' && b.status !== 'Closed'
    );
    const lowStock = data.lowStockAlerts.filter((a) => a.alertStatus !== 'Resolved');
    const discontinued = data.spareParts.filter((p) => p.lifecycleStatus === 'Discontinued');

    return {
      overdue,
      dueSoon,
      pmAlerts: pmAlerts.sort((a, b) => a.remainingHours - b.remainingHours),
      breakdowns,
      lowStock,
      discontinued,
    };
  }, [data, copy.attentionTable.unassigned]);

  return (
    <div className="space-y-5">
      {/* Unified Header + Mode Switcher */}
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
            {copy.alertsScreen.title}
          </h1>
          <p className="mt-1" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
            {copy.alertsScreen.subtitle}
          </p>
        </div>

        <div
          role="tablist"
          className="inline-flex items-center p-1 rounded-[6px] border shrink-0 self-start sm:self-auto"
          style={{
            backgroundColor: 'var(--surface-elevated)',
            borderColor: 'var(--border)',
          }}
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
                className="px-3 min-h-[36px] rounded-[4px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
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
      </div>

      {view === 'queue' && (
        <div className="space-y-5">
          {/* 4 Summary Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div
              className="rounded-[6px] border p-4"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}>
                  {copy.alertsScreen.summaryOverdue}
                </span>
                <ArrowUp className="w-4 h-4" strokeWidth={1.75} style={{ color: 'var(--critical)' }} aria-hidden="true" />
              </div>
              <div
                className="counter font-bold mt-2"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 'var(--text-counter)',
                  color: summary.overdue > 0 ? 'var(--critical)' : 'var(--text)',
                }}
              >
                {summary.overdue}
              </div>
            </div>

            <div
              className="rounded-[6px] border p-4"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}>
                  {copy.alertsScreen.summaryDueSoon}
                </span>
                <Clock className="w-4 h-4" strokeWidth={1.75} style={{ color: 'var(--warning)' }} aria-hidden="true" />
              </div>
              <div
                className="counter font-bold mt-2"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 'var(--text-counter)',
                  color: summary.dueSoon > 0 ? 'var(--warning)' : 'var(--text)',
                }}
              >
                {summary.dueSoon}
              </div>
            </div>

            <div
              className="rounded-[6px] border p-4"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}>
                  {copy.alertsScreen.summaryBreakdowns}
                </span>
                <AlertTriangle className="w-4 h-4" strokeWidth={1.75} style={{ color: 'var(--critical)' }} aria-hidden="true" />
              </div>
              <div
                className="counter font-bold mt-2"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 'var(--text-counter)',
                  color: summary.breakdowns.length > 0 ? 'var(--critical)' : 'var(--text)',
                }}
              >
                {summary.breakdowns.length}
              </div>
            </div>

            <div
              className="rounded-[6px] border p-4"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ fontSize: 'var(--text-label)', color: 'var(--text-muted)' }}>
                  {copy.alertsScreen.summaryLowStock}
                </span>
                <Bell className="w-4 h-4" strokeWidth={1.75} style={{ color: 'var(--accent)' }} aria-hidden="true" />
              </div>
              <div
                className="counter font-bold mt-2"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 'var(--text-counter)',
                  color: 'var(--text)',
                }}
              >
                {summary.lowStock.length + summary.discontinued.length}
              </div>
            </div>
          </div>

          {/* Unified Active Alert Rows */}
          <div
            className="rounded-[6px] border divide-y"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            {summary.pmAlerts.length === 0 &&
            summary.breakdowns.length === 0 &&
            summary.lowStock.length === 0 &&
            summary.discontinued.length === 0 ? (
              <div className="py-12 px-6 text-center flex flex-col items-center gap-3">
                <CheckCircle2 className="w-6 h-6" strokeWidth={1.75} style={{ color: 'var(--ok)' }} />
                <div className="font-semibold" style={{ color: 'var(--text)' }}>
                  {copy.alertsScreen.noAlertsTitle}
                </div>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                  {copy.alertsScreen.noAlertsBody}
                </p>
              </div>
            ) : (
              <>
                {summary.pmAlerts.map((item) => {
                  const isOverdue = item.state === 'overdue';
                  const color = isOverdue ? 'var(--critical)' : 'var(--warning)';
                  return (
                    <div
                      key={`pm-${item.id}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border font-semibold"
                            style={{
                              fontSize: '11px',
                              borderColor: color,
                              color,
                              backgroundColor: 'var(--surface-elevated)',
                            }}
                          >
                            {isOverdue ? (
                              <ArrowUp className="w-3 h-3" strokeWidth={2} aria-hidden="true" />
                            ) : (
                              <Clock className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            <span>
                              {isOverdue ? copy.countdown.overdueLabel : copy.countdown.dueSoonLabel}
                            </span>
                          </span>
                          <span className="mono font-semibold" style={{ fontSize: '12px', color: 'var(--accent)' }}>
                            {item.machineCode}
                          </span>
                          <span className="font-semibold truncate" style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}>
                            {item.machineName}
                          </span>
                        </div>
                        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                          {item.title} · {item.assignee}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="mono font-bold" style={{ fontSize: 'var(--text-base)', color }}>
                          {item.remainingHours < 0
                            ? `-${Math.abs(item.remainingHours).toFixed(1)}`
                            : item.remainingHours.toFixed(1)}
                          {copy.countdown.hoursSuffix}
                        </span>
                        <button
                          type="button"
                          onClick={() => setView('maintenance')}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[6px] border font-semibold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--surface-elevated)',
                            borderColor: 'var(--border)',
                            color: 'var(--text)',
                            fontSize: '12px',
                          }}
                        >
                          <Wrench className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{copy.attentionTable.actions.logPm}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}

                {summary.breakdowns.map((bd) => {
                  const m = data.machines.find((x) => x.id === bd.machineId);
                  return (
                    <div
                      key={`bd-${bd.id}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border font-semibold"
                            style={{
                              fontSize: '11px',
                              borderColor: 'var(--critical)',
                              color: 'var(--critical)',
                              backgroundColor: 'var(--surface-elevated)',
                            }}
                          >
                            <AlertTriangle className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>{copy.attentionTable.statuses.breakdown}</span>
                          </span>
                          <span className="mono font-semibold" style={{ fontSize: '12px', color: 'var(--accent)' }}>
                            {bd.ticketCode}
                          </span>
                          <span className="font-semibold truncate" style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}>
                            {m?.name || `Machine #${bd.machineId}`}
                          </span>
                        </div>
                        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                          {bd.failureMode}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setView('maintenance')}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[6px] border font-semibold cursor-pointer self-start sm:self-center shrink-0"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                          fontSize: '12px',
                        }}
                      >
                        <Wrench className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{copy.attentionTable.actions.resolve}</span>
                      </button>
                    </div>
                  );
                })}

                {summary.lowStock.map((al) => {
                  const part = data.spareParts.find((p) => p.id === al.sparePartId);
                  return (
                    <div
                      key={`ls-${al.id}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border font-semibold"
                            style={{
                              fontSize: '11px',
                              borderColor: 'var(--warning)',
                              color: 'var(--warning)',
                              backgroundColor: 'var(--surface-elevated)',
                            }}
                          >
                            <PackageMinus className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>{copy.attentionTable.statuses.lowStock}</span>
                          </span>
                          <span className="mono font-semibold" style={{ fontSize: '12px', color: 'var(--accent)' }}>
                            {part?.partNumber || `SP-${al.sparePartId}`}
                          </span>
                          <span className="font-semibold truncate" style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}>
                            {part?.name || `Part #${al.sparePartId}`}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                          {al.currentQty} / {al.thresholdQty} min
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigate?.('store')}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[6px] border font-semibold cursor-pointer self-start sm:self-center shrink-0"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                          fontSize: '12px',
                        }}
                      >
                        <span>{copy.attentionTable.actions.restock}</span>
                      </button>
                    </div>
                  );
                })}

                {summary.discontinued.map((part) => (
                  <div
                    key={`disc-${part.id}`}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border font-semibold"
                          style={{
                            fontSize: '11px',
                            borderColor: 'var(--discontinued)',
                            color: 'var(--text-muted)',
                            backgroundColor: 'var(--surface-elevated)',
                          }}
                        >
                          <ArchiveX className="w-3 h-3" strokeWidth={1.75} style={{ color: 'var(--discontinued)' }} aria-hidden="true" />
                          <span>{copy.attentionTable.statuses.discontinued}</span>
                        </span>
                        <span className="mono font-semibold" style={{ fontSize: '12px', color: 'var(--accent)' }}>
                          {part.partNumber}
                        </span>
                        <span className="font-semibold truncate" style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}>
                          {part.name}
                        </span>
                      </div>
                      {part.replacementPartNumber && (
                        <div className="mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                          Replacement: {part.replacementPartNumber}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate?.('store')}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-[6px] border font-semibold cursor-pointer self-start sm:self-center shrink-0"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        fontSize: '12px',
                      }}
                    >
                      <span>{copy.attentionTable.actions.replace}</span>
                    </button>
                  </div>
                ))}
              </>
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
