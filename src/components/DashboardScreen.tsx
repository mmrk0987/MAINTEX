import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Flame,
  Folder,
  FolderOpen,
  Gauge,
  LayoutDashboard,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { NavSectionId, PlantStateData } from '../types.ts';
import {
  BreadcrumbBar,
  CollapsibleFormSection,
  EmptyState,
  FolderCard,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

interface DashboardScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate: (section: NavSectionId) => void;
  onOpenSectionFolder?: (sectionId: number) => void;
  onOpenMachineFolder?: (machineId: number) => void;
}

const WORKFLOW_STAGES = [
  { key: 'New', step: '01', label: 'New' },
  { key: 'Assigned', step: '02', label: 'Assigned' },
  { key: 'Work Progress', step: '03', label: 'Work Progress' },
  { key: 'Production Verification', step: '04', label: 'Verification' },
] as const;

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onOpenSectionFolder,
  onOpenMachineFolder,
}) => {
  const [fleetSearch, setFleetSearch] = useState('');
  const [fleetStatusFilter, setFleetStatusFilter] = useState<string>('ALL');

  const openBreakdowns = data.breakdownLogs.filter(
    (b) => b.status !== 'Resolved' && b.status !== 'Closed'
  );
  const criticalBreakdownsCount = openBreakdowns.filter((b) => b.severity === 'Critical').length;
  const activeLowStock = data.lowStockAlerts.filter((a) => a.alertStatus !== 'Resolved');
  const pendingRequisitions = data.requisitions.filter(
    (r) => r.status === 'Pending Approval' || r.status === 'Pending'
  );
  const activePOsCount = data.purchaseHistory.filter(
    (p) => p.deliveryStatus !== 'Delivered'
  ).length;

  const totalMachinesCount = Math.max(data.machines.length, 1);
  const onlineMachinesCount = data.machines.filter(
    (m) => m.status === 'Running' || m.status === 'Working'
  ).length;
  const avgHealth =
    data.machines.length > 0
      ? Math.round(data.machines.reduce((acc, m) => acc + m.healthScore, 0) / data.machines.length)
      : 100;

  const filteredFleet = useMemo(() => {
    const q = fleetSearch.trim().toLowerCase();
    return data.machines.filter((m) => {
      const matchesStatus =
        fleetStatusFilter === 'ALL' ||
        m.status === fleetStatusFilter ||
        (fleetStatusFilter === 'Running' && (m.status === 'Running' || m.status === 'Working'));
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.manufacturer.toLowerCase().includes(q) ||
        m.modelNumber.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [data.machines, fleetSearch, fleetStatusFilter]);

  const getMachineName = (id: number) =>
    data.machines.find((m) => m.id === id)?.name || `Machine #${id}`;
  const getMachineCode = (id: number) =>
    data.machines.find((m) => m.id === id)?.code || `MCH-${id}`;
  const getSectionName = (id: number) =>
    data.sections.find((s) => s.id === id)?.name || `Section #${id}`;
  const getPartName = (id: number) =>
    data.spareParts.find((p) => p.id === id)?.name || `Part #${id}`;
  const getPartNumber = (id: number) =>
    data.spareParts.find((p) => p.id === id)?.partNumber || `SP-${id}`;

  const ringRadius = 18;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (avgHealth / 100) * ringCircumference;

  return (
    <div className="space-y-6">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        segments={[{ id: 'dashboard', label: 'Dashboard Overview' }]}
        rightSlot={
          <span className="text-[11px] font-mono-tech text-[var(--text-secondary)]">
            {data.sections.length} Sections &middot; {data.machines.length} Machines
          </span>
        }
      />

      <PageHeader
        title="Plant Operations Overview"
        description="Navigate plant folders below or monitor live equipment health, breakdowns, store stock, and workflow stages."
        icon={<LayoutDashboard className="w-5 h-5" />}
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('assets')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[40px] cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-[var(--accent-color)]" />
              <span>Asset Folders</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              <Wrench className="w-4 h-4" />
              <span>Maintenance Console</span>
            </button>
          </>
        }
      />

      {/* 1. KPI Summary Grid (Collapsible) */}
      <CollapsibleFormSection
        title="Operational KPI Summary"
        subtitle="Core operational metrics: open breakdowns, low stock, requisitions & health index"
        defaultOpen={true}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Card 1: Open Breakdowns */}
          <button
            type="button"
            onClick={() => onNavigate('maintenance')}
            className="text-left cmms-card p-5 hover:border-[var(--accent-color)] transition-colors flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Open Breakdowns
              </span>
              <div className="w-9 h-9 rounded-lg cmms-badge-critical flex items-center justify-center">
                <Flame className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 w-full">
              <span className="text-3xl leading-none font-bold font-mono-tech tabular-nums text-[var(--text-primary)]">
                {openBreakdowns.length}
              </span>
              <StatusBadge tone={criticalBreakdownsCount > 0 ? 'critical' : 'neutral'}>
                {criticalBreakdownsCount} Critical
              </StatusBadge>
            </div>

            <div className="pt-3 border-t border-[var(--border-color)] flex items-center justify-between text-xs text-[var(--text-secondary)] w-full">
              <span>Active downtime</span>
              <span className="font-mono-tech font-semibold tabular-nums text-[var(--text-primary)]">
                {openBreakdowns.reduce((sum, b) => sum + b.downtimeMinutes, 0)} min
              </span>
            </div>
          </button>

          {/* Card 2: Low Stock Items */}
          <button
            type="button"
            onClick={() => onNavigate('store')}
            className="text-left cmms-card p-5 hover:border-[var(--accent-color)] transition-colors flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Low Stock Alerts
              </span>
              <div className="w-9 h-9 rounded-lg cmms-badge-warning flex items-center justify-center">
                <Package className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 w-full">
              <span className="text-3xl leading-none font-bold font-mono-tech tabular-nums text-[var(--text-primary)]">
                {activeLowStock.length}
              </span>
              <StatusBadge tone={activeLowStock.length > 0 ? 'warning' : 'success'}>
                {activeLowStock.length > 0 ? 'Reorder Needed' : 'Stock Healthy'}
              </StatusBadge>
            </div>

            <div className="pt-3 border-t border-[var(--border-color)] flex items-center justify-between text-xs text-[var(--text-secondary)] w-full">
              <span>Cataloged SKUs</span>
              <span className="font-mono-tech font-semibold tabular-nums text-[var(--text-primary)]">
                {data.spareParts.length} Items
              </span>
            </div>
          </button>

          {/* Card 3: Pending Requisitions */}
          <button
            type="button"
            onClick={() => onNavigate('procurement')}
            className="text-left cmms-card p-5 hover:border-[var(--accent-color)] transition-colors flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Pending Requisitions
              </span>
              <div className="w-9 h-9 rounded-lg cmms-badge-info flex items-center justify-center">
                <ClipboardList className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 w-full">
              <span className="text-3xl leading-none font-bold font-mono-tech tabular-nums text-[var(--text-primary)]">
                {pendingRequisitions.length}
              </span>
              <StatusBadge tone="info">{activePOsCount} Active POs</StatusBadge>
            </div>

            <div className="pt-3 border-t border-[var(--border-color)] flex items-center justify-between text-xs text-[var(--text-secondary)] w-full">
              <span>Pending PR value</span>
              <span className="font-mono-tech font-semibold tabular-nums text-[var(--text-primary)]">
                $
                {pendingRequisitions
                  .reduce((sum, r) => sum + r.estimatedTotalCost, 0)
                  .toLocaleString()}
              </span>
            </div>
          </button>

          {/* Card 4: Plant OEE & Health Index */}
          <button
            type="button"
            onClick={() => onNavigate('assets')}
            className="text-left cmms-card p-5 hover:border-[var(--accent-color)] transition-colors flex flex-col justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Fleet Health Index
              </span>
              <div className="relative w-10 h-10 flex items-center justify-center">
                <svg className="w-10 h-10 -rotate-90" viewBox="0 0 44 44">
                  <circle
                    cx="22"
                    cy="22"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--border-color)"
                    strokeWidth="4"
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r={ringRadius}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <Gauge className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute" />
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 w-full">
              <span className="text-3xl leading-none font-bold font-mono-tech tabular-nums text-[var(--text-primary)]">
                {avgHealth}%
              </span>
              <StatusBadge tone="success">
                {onlineMachinesCount}/{data.machines.length} Online
              </StatusBadge>
            </div>

            <div className="space-y-1.5 w-full">
              <div className="w-full h-1.5 bg-[var(--bg-secondary)] rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                  style={{ width: `${avgHealth}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Floor zones</span>
                <span className="font-mono-tech font-semibold tabular-nums text-[var(--text-primary)]">
                  {data.sections.length} Sections
                </span>
              </div>
            </div>
          </button>
        </div>
      </CollapsibleFormSection>

      {/* 2. Quick Plant Folder Directory (Folded) */}
      <CollapsibleFormSection
        title="Workspace Folders & Quick Navigation"
        subtitle="Step into plant sections, assets, maintenance, or store modules"
        defaultOpen={false}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-heading)]">
                Workspace Folders
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Step into a plant section or operational module folder directly
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('assets')}
              className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Browse Full Hierarchy</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <FolderCard
              title="Assets & Machine Hierarchy"
              subtitle="Sections > Machines > Components > Spares"
              metaItems={[
                `${data.sections.length} Sections`,
                `${data.machines.length} Machines`,
                `${data.components.length} Components`,
              ]}
              icon={<Cpu className="w-5 h-5" />}
              onClick={() => onNavigate('assets')}
            />
            <FolderCard
              title="Maintenance & Inspections"
              subtitle="Breakdowns, Daily Checks, PM & History"
              metaItems={[
                `${openBreakdowns.length} Open Faults`,
                `${data.preventiveSchedules.length} PM Plans`,
              ]}
              icon={<Wrench className="w-5 h-5" />}
              onClick={() => onNavigate('maintenance')}
            />
            <FolderCard
              title="Complaints Pipeline"
              subtitle="4-Stage Production Verification"
              metaItems={[
                `${data.complaints.length} Total`,
                `${data.complaints.filter((c) => c.workflowStage !== 'Production Verification' && c.workflowStage !== 'Closed').length} In Progress`,
              ]}
              icon={<ShieldAlert className="w-5 h-5" />}
              onClick={() => onNavigate('complaints')}
            />
            <FolderCard
              title="Store & Spare Inventory"
              subtitle="Bins, Issues, GRN & Alerts"
              metaItems={[
                `${data.spareParts.length} SKUs`,
                `${activeLowStock.length} Low Stock`,
              ]}
              icon={<Boxes className="w-5 h-5" />}
              onClick={() => onNavigate('store')}
            />
            <FolderCard
              title="Procurement & Orders"
              subtitle="Requisitions, Approvals & POs"
              metaItems={[
                `${pendingRequisitions.length} Pending PR`,
                `${data.purchaseHistory.length} POs`,
              ]}
              icon={<ClipboardList className="w-5 h-5" />}
              onClick={() => onNavigate('procurement')}
            />
            <FolderCard
              title="Team, Departments & Access"
              subtitle="Roles, Shifts & Organization Units"
              metaItems={[
                `${data.departments.length} Departments`,
                `${data.users.length} Members`,
              ]}
              icon={<Users className="w-5 h-5" />}
              onClick={() => onNavigate('users')}
            />
          </div>

          {data.sections.length > 0 && (
            <div className="pt-2">
              <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                Jump to Section Folder ({data.sections.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {data.sections.slice(0, 4).map((sec) => {
                  const secMachines = data.machines.filter((m) => m.sectionId === sec.id);
                  return (
                    <FolderCard
                      key={sec.id}
                      code={sec.code}
                      title={sec.name}
                      subtitle={sec.floorZone || sec.supervisor}
                      metaItems={[`${secMachines.length} Machines`]}
                      icon={<Folder className="w-5 h-5" />}
                      onClick={() =>
                        onOpenSectionFolder ? onOpenSectionFolder(sec.id) : onNavigate('assets')
                      }
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </CollapsibleFormSection>

      {/* 3. Complaint Lifecycle Pipeline Summary (Folded) */}
      <CollapsibleFormSection
        title="Shop-Floor Complaint Lifecycle Pipeline"
        subtitle="4-Stage Production Verification workflow across all lines"
        defaultOpen={false}
      >
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--border-color)]">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-heading)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--accent-color)]" />
                <span>Shop-Floor Complaint Lifecycle (4 Stages)</span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Production-to-maintenance verification stages across all lines
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('complaints')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold self-start sm:self-auto min-h-[38px] cursor-pointer"
            >
              <span>Open Complaints</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {WORKFLOW_STAGES.map((stageObj, idx) => {
              const stageItems = data.complaints.filter((c) => c.workflowStage === stageObj.key);
              return (
                <div
                  key={stageObj.key}
                  className="bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-xl p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-color)]">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                        {stageObj.step}
                      </span>
                      <span className="text-xs font-bold text-[var(--text-heading)]">
                        {stageObj.label}
                      </span>
                    </div>
                    <StatusBadge tone={idx === 3 ? 'success' : 'info'}>
                      {stageItems.length}
                    </StatusBadge>
                  </div>

                  {stageItems.length > 0 ? (
                    <div className="space-y-2">
                      {stageItems.slice(0, 2).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onNavigate('complaints')}
                          className="w-full text-left p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] hover:border-[var(--accent-color)] transition-colors space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tech text-[11px] font-semibold text-[var(--accent-text)]">
                              {item.complaintCode}
                            </span>
                            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                              {item.priority}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {getMachineCode(item.machineId)} &middot; {item.assignedTo}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="py-5 text-center text-xs text-[var(--text-muted)]">
                      No active tickets
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </CollapsibleFormSection>

      {/* 4. Active Breakdowns & MRO Low-Stock Alerts (Folded) */}
      <CollapsibleFormSection
        title="Recent Breakdowns & Low-Stock Alerts"
        subtitle="Active downtime dispatch and MRO safety stock levels"
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 cmms-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-heading)] flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[var(--accent-color)]" />
                <span>Recent Breakdown Dispatch</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('maintenance')}
                className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-[var(--border-color)]">
              {data.breakdownLogs.length > 0 ? (
                data.breakdownLogs.slice(0, 4).map((bd) => (
                  <div
                    key={bd.id}
                    onClick={() =>
                      onOpenMachineFolder ? onOpenMachineFolder(bd.machineId) : onNavigate('maintenance')
                    }
                    className="px-5 py-3.5 hover:bg-[var(--bg-secondary)]/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                          {bd.ticketCode}
                        </span>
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
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {getMachineCode(bd.machineId)} &middot; {getMachineName(bd.machineId)}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {bd.failureMode}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                      <div className="text-right">
                        <div className="text-xs font-mono-tech font-semibold tabular-nums text-[var(--text-primary)]">
                          {bd.downtimeMinutes} min
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          {bd.assignedTechnician || 'Unassigned'}
                        </div>
                      </div>
                      <StatusBadge tone={bd.status === 'Resolved' ? 'success' : 'critical'}>
                        {bd.status}
                      </StatusBadge>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={<CheckCircle2 className="w-5 h-5 text-emerald-500" />}
                  title="No Breakdown Logs"
                  description="All production machinery is running normally. Log a ticket if an asset stops unexpectedly."
                  actionLabel="Open Maintenance"
                  onAction={() => onNavigate('maintenance')}
                />
              )}
            </div>
          </div>

          <div className="lg:col-span-5 cmms-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-heading)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span>Low-Stock Alerts</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('store')}
                className="text-xs font-semibold text-[var(--accent-text)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Store</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-[var(--border-color)]">
              {data.lowStockAlerts.length > 0 ? (
                data.lowStockAlerts.slice(0, 4).map((alert) => (
                  <div
                    key={alert.id}
                    onClick={() => onNavigate('store')}
                    className="px-5 py-3.5 hover:bg-[var(--bg-secondary)]/60 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tech text-xs font-semibold text-[var(--accent-text)]">
                          {getPartNumber(alert.sparePartId)}
                        </span>
                        <StatusBadge
                          tone={alert.severity === 'Critical' ? 'critical' : 'warning'}
                        >
                          {alert.severity}
                        </StatusBadge>
                      </div>
                      <p className="text-xs font-semibold text-[var(--text-primary)] mt-1 truncate">
                        {getPartName(alert.sparePartId)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-tech text-xs tabular-nums text-[var(--text-primary)]">
                        <span className="text-red-600 dark:text-red-400 font-bold">
                          {alert.currentQty}
                        </span>{' '}
                        / {alert.thresholdQty} min
                      </div>
                      <span className="text-[11px] font-mono-tech text-[var(--text-secondary)]">
                        {alert.alertStatus}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={<Package className="w-5 h-5 text-emerald-500" />}
                  title="All Stock Healthy"
                  description="All spare parts in store bins are above minimum safety reorder levels."
                  actionLabel="Manage Store"
                  onAction={() => onNavigate('store')}
                />
              )}
            </div>
          </div>
        </div>
      </CollapsibleFormSection>

      {/* 5. Machine Fleet & Health Matrix (Collapsible) */}
      <CollapsibleFormSection
        title="Machine Fleet & Health Matrix"
        subtitle={`Live monitoring of ${filteredFleet.length} of ${data.machines.length} active machines`}
        defaultOpen={true}
      >
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cpu className="w-4 h-4 text-[var(--accent-color)]" />
              <div>
                <h3 className="text-sm font-bold text-[var(--text-heading)]">
                  Machine Fleet &amp; Health Matrix
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Click any machine row to open its full asset folder ({filteredFleet.length} of{' '}
                  {data.machines.length})
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto">
              <div className="overflow-x-auto no-scrollbar">
                <div className="inline-flex items-center gap-1 bg-[var(--bg-primary)] p-1 rounded-lg border border-[var(--border-color)] min-w-max">
                  {[
                    { id: 'ALL', label: 'All', count: data.machines.length },
                    { id: 'Running', label: 'Running', count: onlineMachinesCount },
                    {
                      id: 'Breakdown',
                      label: 'Breakdown',
                      count: data.machines.filter((m) => m.status === 'Breakdown').length,
                    },
                    {
                      id: 'Under PM',
                      label: 'Under PM',
                      count: data.machines.filter((m) => m.status === 'Under PM').length,
                    },
                  ].map((tab) => {
                    const active = fleetStatusFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFleetStatusFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors min-h-[34px] cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-color)] text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className="font-mono-tech text-[11px] tabular-nums opacity-80">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="relative w-full sm:w-60 shrink-0">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={fleetSearch}
                  onChange={(e) => setFleetSearch(e.target.value)}
                  placeholder="Filter machine name or code..."
                  className="w-full cmms-input pl-8 pr-8 py-2 text-xs placeholder-[var(--text-muted)] min-h-[38px]"
                />
                {fleetSearch && (
                  <button
                    type="button"
                    onClick={() => setFleetSearch('')}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredFleet.length === 0 ? (
            <EmptyState
              icon={<Cpu className="w-6 h-6" />}
              title={
                data.machines.length === 0
                  ? 'No Machines Registered Yet'
                  : 'No Machines Match Filter'
              }
              description={
                data.machines.length === 0
                  ? 'Start by creating a plant section and adding your first machine inside Assets.'
                  : 'Try adjusting your search keyword or status filter.'
              }
              actionLabel={data.machines.length === 0 ? 'Add First Machine' : 'Reset Filter'}
              onAction={() => {
                if (data.machines.length === 0) {
                  onNavigate('assets');
                } else {
                  setFleetSearch('');
                  setFleetStatusFilter('ALL');
                }
              }}
            />
          ) : (
            <>
              {/* Mobile Responsive Card View (Zero Horizontal Overflow) */}
              <div className="md:hidden divide-y divide-[var(--border-color)]">
                {filteredFleet.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onOpenMachineFolder ? onOpenMachineFolder(m.id) : onNavigate('assets')
                    }
                    className="w-full text-left p-4 hover:bg-[var(--bg-secondary)]/50 transition-colors space-y-2.5 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                          {m.code} &middot; {getSectionName(m.sectionId)}
                        </div>
                        <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {m.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {m.manufacturer} &middot; {m.modelNumber}
                        </div>
                      </div>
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
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] font-mono-tech tabular-nums">
                      <span>{m.operatingHours.toLocaleString()} hrs</span>
                      <span>Health: {m.healthScore}%</span>
                      <span>{m.criticality}</span>
                    </div>
                  </button>
                ))}
              </div>

              {/* Desktop Data Table */}
              <div className="hidden md:block overflow-x-auto max-h-[460px]">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-secondary)] border-b border-[var(--border-color)]">
                    <tr className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      <th className="py-3 px-5">Asset Code</th>
                      <th className="py-3 px-5">Machine Name &amp; Section</th>
                      <th className="py-3 px-5">Criticality</th>
                      <th className="py-3 px-5 text-right">Operating Hrs</th>
                      <th className="py-3 px-5">Health Score</th>
                      <th className="py-3 px-5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)] text-xs">
                    {filteredFleet.map((m) => (
                      <tr
                        key={m.id}
                        onClick={() =>
                          onOpenMachineFolder ? onOpenMachineFolder(m.id) : onNavigate('assets')
                        }
                        className="hover:bg-[var(--bg-secondary)]/70 transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-5 font-mono-tech font-semibold text-[var(--accent-text)]">
                          {m.code}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="font-semibold text-[var(--text-primary)]">{m.name}</div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            {getSectionName(m.sectionId)} &middot; {m.manufacturer} {m.modelNumber}
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <StatusBadge tone={m.criticality === 'Critical' ? 'critical' : 'info'}>
                            {m.criticality}
                          </StatusBadge>
                        </td>
                        <td className="py-3.5 px-5 font-mono-tech font-semibold tabular-nums text-right text-[var(--text-primary)]">
                          {m.operatingHours.toLocaleString()} hrs
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2.5">
                            <div className="w-24 h-2 bg-[var(--bg-secondary)] rounded-full overflow-hidden border border-[var(--border-color)]">
                              <div
                                className={`h-full rounded-full ${
                                  m.healthScore >= 85
                                    ? 'bg-emerald-500'
                                    : m.healthScore >= 70
                                    ? 'bg-amber-500'
                                    : 'bg-red-500'
                                }`}
                                style={{ width: `${m.healthScore}%` }}
                              />
                            </div>
                            <span className="font-mono-tech text-xs font-bold tabular-nums text-[var(--text-primary)]">
                              {m.healthScore}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <StatusBadge
                            tone={
                              m.status === 'Running'
                                ? 'success'
                                : m.status === 'Breakdown'
                                ? 'critical'
                                : 'warning'
                            }
                            icon={
                              m.status === 'Running' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : undefined
                            }
                          >
                            {m.status}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </CollapsibleFormSection>
    </div>
  );
};
