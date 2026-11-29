import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Plus,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { ComplaintItem, NavSectionId, PlantStateData } from '../types.ts';
import {
  BreadcrumbBar,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

interface ComplaintsScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number) => void;
  onCreateComplaint: (payload: any) => Promise<void>;
  onAdvanceWorkflow: (
    id: number,
    nextStage: string,
    assignedTo: string,
    workNotes: string,
    verifiedByProduction: string
  ) => Promise<void>;
}

const STAGES = ['New', 'Assigned', 'Work Progress', 'Production Verification'] as const;

export const ComplaintsScreen: React.FC<ComplaintsScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onOpenMachineFolder,
  onCreateComplaint,
  onAdvanceWorkflow,
}) => {
  const [activeMobileStage, setActiveMobileStage] = useState<string>('ALL');
  const [machineFilterId, setMachineFilterId] = useState<number>(0);

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    complaintCode: `CMP-${new Date().getFullYear()}-${String(404 + data.complaints.length)}`,
    machineId: data.machines[0]?.id || 0,
    sectionId: data.machines[0]?.sectionId || data.sections[0]?.id || 0,
    title: '',
    description: '',
    priority: 'High',
    assignedTo: 'Unassigned',
  });

  // Interactive Stage Transition Modal
  const [advancingItem, setAdvancingItem] = useState<ComplaintItem | null>(null);
  const [transitionTargetStage, setTransitionTargetStage] = useState<string>('Assigned');
  const [transitionAssignedTo, setTransitionAssignedTo] = useState<string>('');
  const [transitionWorkNotes, setTransitionWorkNotes] = useState<string>('');
  const [transitionVerifiedBy, setTransitionVerifiedBy] = useState<string>('');
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [advancingBusy, setAdvancingBusy] = useState(false);

  const filteredComplaints = useMemo(() => {
    if (!machineFilterId) return data.complaints;
    return data.complaints.filter((c) => c.machineId === machineFilterId);
  }, [data.complaints, machineFilterId]);

  const getMachine = (id: number) => data.machines.find((m) => m.id === id);
  const getMachineCode = (id: number) => getMachine(id)?.code || `MCH-${id}`;
  const getSectionName = (id: number | null) =>
    id ? data.sections.find((s) => s.id === id)?.name || `Section #${id}` : 'Plant Floor';

  const openCreateModal = () => {
    const defaultMachine =
      (machineFilterId ? data.machines.find((m) => m.id === machineFilterId) : data.machines[0]) ||
      data.machines[0];
    setForm({
      complaintCode: `CMP-${new Date().getFullYear()}-${String(404 + data.complaints.length)}`,
      machineId: defaultMachine?.id || 0,
      sectionId: defaultMachine?.sectionId || data.sections[0]?.id || 0,
      title: '',
      description: '',
      priority: 'High',
      assignedTo: 'Unassigned',
    });
    setFormStep(0);
    setFormError(null);
    setShowCreateModal(true);
  };

  const openTransitionModal = (item: ComplaintItem) => {
    const idx = STAGES.indexOf(item.workflowStage as any);
    if (idx === -1 || idx >= STAGES.length - 1) return;
    const nextStage = STAGES[idx + 1];

    setAdvancingItem(item);
    setTransitionTargetStage(nextStage);
    setTransitionAssignedTo(
      nextStage === 'Assigned' && (!item.assignedTo || item.assignedTo === 'Unassigned')
        ? 'Maintenance Team'
        : item.assignedTo || 'Maintenance Team'
    );
    setTransitionWorkNotes(
      item.workNotes ||
        (nextStage === 'Work Progress'
          ? 'Maintenance inspection and repair in progress.'
          : nextStage === 'Production Verification'
          ? 'Repair completed; handed over to production for trial run.'
          : 'Assigned to maintenance shift team.')
    );
    setTransitionVerifiedBy(
      nextStage === 'Production Verification'
        ? item.verifiedByProduction || 'Production Shift Supervisor'
        : item.verifiedByProduction || ''
    );
    setTransitionError(null);
  };

  const handleConfirmTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!advancingItem) return;
    if (!transitionAssignedTo.trim()) {
      setTransitionError('Please enter the assigned person or team.');
      return;
    }
    if (transitionTargetStage === 'Production Verification' && !transitionVerifiedBy.trim()) {
      setTransitionError('Please specify who verified the repair for Production.');
      return;
    }
    setTransitionError(null);
    setAdvancingBusy(true);
    try {
      await onAdvanceWorkflow(
        advancingItem.id,
        transitionTargetStage,
        transitionAssignedTo.trim(),
        transitionWorkNotes.trim(),
        transitionVerifiedBy.trim()
      );
      setAdvancingItem(null);
    } catch (err: any) {
      setTransitionError(err?.message || 'Failed to advance workflow stage.');
    } finally {
      setAdvancingBusy(false);
    }
  };

  const handleNextCreateStep = () => {
    setFormError(null);
    if (!form.complaintCode.trim()) {
      setFormError('Complaint code is required.');
      return;
    }
    if (!form.machineId) {
      setFormError('Please select an affected machine.');
      return;
    }
    setFormStep(1);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.title.trim()) {
      setFormError('Complaint title is required.');
      return;
    }
    if (!form.description.trim()) {
      setFormError('Please describe the machine symptom or impact.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateComplaint({
        ...form,
        complaintCode: form.complaintCode.trim(),
        title: form.title.trim(),
        description: form.description.trim(),
        machineId: Number(form.machineId),
        sectionId: Number(form.sectionId),
      });
      setShowCreateModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  const getPriorityTone = (priority: string) => {
    if (priority === 'Urgent') return 'critical';
    if (priority === 'High') return 'warning';
    return 'info';
  };

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[
          { id: 'complaints', label: 'Shop-Floor Complaints' },
          ...(activeMobileStage !== 'ALL'
            ? [{ id: 'stage', label: activeMobileStage }]
            : []),
        ]}
        onBack={
          activeMobileStage !== 'ALL'
            ? () => setActiveMobileStage('ALL')
            : onNavigate
            ? () => onNavigate('dashboard')
            : undefined
        }
        rightSlot={
          <span className="text-[11px] font-mono-tech text-[var(--text-secondary)] tabular-nums">
            {filteredComplaints.length} Ticket{filteredComplaints.length === 1 ? '' : 's'}
          </span>
        }
      />

      <PageHeader
        title="Shop-Floor Complaints Pipeline"
        description="Track production complaints step by step: New → Assigned → Work Progress → Production Verification."
        icon={<ShieldAlert className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data.machines.length > 0 && (
              <select
                value={machineFilterId}
                onChange={(e) => setMachineFilterId(Number(e.target.value))}
                aria-label="Filter complaints by machine"
                className="cmms-input !w-auto min-w-[175px] font-mono-tech text-xs cursor-pointer"
              >
                <option value={0}>All Machines ({data.complaints.length})</option>
                {data.machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Raise Complaint</span>
            </button>
          </div>
        }
      />

      {/* Mobile / Tablet Stage Filter Selector */}
      <div className="xl:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setActiveMobileStage('ALL')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] border transition-colors cursor-pointer ${
            activeMobileStage === 'ALL'
              ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)]'
          }`}
        >
          <span>All Stages</span>
          <span className="font-mono-tech text-[11px] tabular-nums opacity-80">
            ({filteredComplaints.length})
          </span>
        </button>
        {STAGES.map((stage, idx) => {
          const count = filteredComplaints.filter((c) => c.workflowStage === stage).length;
          const active = activeMobileStage === stage;
          return (
            <button
              key={stage}
              type="button"
              onClick={() => setActiveMobileStage(stage)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] border transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)]'
              }`}
            >
              <span className="font-mono-tech text-[11px]">0{idx + 1}</span>
              <span>{stage}</span>
              <span className="font-mono-tech text-[11px] tabular-nums opacity-80">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Empty plant-wide state */}
      {filteredComplaints.length === 0 ? (
        <div className="cmms-card">
          <EmptyState
            icon={<ShieldAlert className="w-6 h-6" />}
            title={machineFilterId ? 'No Complaints for Selected Machine' : 'No Shop-Floor Complaints'}
            description={
              machineFilterId
                ? 'This machine has no open or historical complaints logged.'
                : 'Production supervisors can raise machine complaints here to start maintenance triage.'
            }
            actionLabel="Raise Complaint"
            onAction={openCreateModal}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {STAGES.map((stage, stageIndex) => {
            if (activeMobileStage !== 'ALL' && activeMobileStage !== stage) {
              return null;
            }
            const items = filteredComplaints.filter((c) => c.workflowStage === stage);
            return (
              <div key={stage} className="cmms-card overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-[var(--border-color)] bg-[var(--bg-secondary)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                      0{stageIndex + 1}
                    </span>
                    <span className="text-xs font-bold text-[var(--text-heading)] truncate">
                      {stage}
                    </span>
                  </div>
                  <span className="font-mono-tech text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-color)] text-[var(--text-primary)] tabular-nums">
                    {items.length}
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                    No tickets in {stage}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-color)]">
                    {items.map((item) => (
                      <div key={item.id} className="p-4 space-y-3 hover:bg-[var(--bg-secondary)]/30 transition-colors">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                            {item.complaintCode}
                          </span>
                          <StatusBadge tone={getPriorityTone(item.priority)}>
                            {item.priority}
                          </StatusBadge>
                        </div>

                        <div>
                          <div className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                            {item.title}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[var(--border-color)] space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-muted)]">Machine:</span>
                            {onOpenMachineFolder ? (
                              <button
                                type="button"
                                onClick={() => onOpenMachineFolder(item.machineId)}
                                className="inline-flex items-center gap-1 font-mono-tech font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                                title="Open Machine Folder"
                              >
                                <Cpu className="w-3 h-3" />
                                <span>{getMachineCode(item.machineId)}</span>
                              </button>
                            ) : (
                              <span className="font-mono-tech font-semibold text-[var(--text-primary)]">
                                {getMachineCode(item.machineId)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-muted)]">Section:</span>
                            <span className="text-[var(--text-secondary)] truncate">
                              {getSectionName(item.sectionId)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-muted)]">Assigned:</span>
                            <span className="text-[var(--text-primary)] font-medium truncate">
                              {item.assignedTo || 'Unassigned'}
                            </span>
                          </div>
                          {item.workNotes && (
                            <p className="text-[11px] text-[var(--text-secondary)] pt-1 border-t border-[var(--border-color)]/60">
                              <span className="font-semibold text-[var(--text-primary)]">Notes: </span>
                              {item.workNotes}
                            </p>
                          )}
                        </div>

                        {stageIndex < STAGES.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => openTransitionModal(item)}
                            className="w-full py-2 px-3 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[40px] transition-colors cursor-pointer"
                          >
                            <span>Advance to {STAGES[stageIndex + 1]}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <div className="pt-1">
                            <StatusBadge tone="success" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
                              {item.verifiedByProduction || 'Production Verified'}
                            </StatusBadge>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 2-Step Raise Complaint Modal */}
      <ModalShell
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Raise Shop-Floor Complaint"
        subtitle="Creates a tracked complaint ticket starting in Stage 01 (New)"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <FormStepHeader
            steps={['Asset & Priority', 'Symptom Details']}
            currentStep={formStep}
            onStepClick={(s) => {
              if (s < formStep) {
                setFormError(null);
                setFormStep(s);
              }
            }}
          />

          {formError && (
            <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{formError}</div>
          )}

          {formStep === 0 ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Complaint Code *
                  </label>
                  <input
                    required
                    value={form.complaintCode}
                    onChange={(e) => setForm({ ...form, complaintCode: e.target.value })}
                    className="cmms-input font-mono-tech"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Priority *
                  </label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value })}
                    className="cmms-input cursor-pointer"
                  >
                    <option value="Urgent">Urgent</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Affected Machine *
                </label>
                {data.machines.length === 0 ? (
                  <div className="p-3 rounded-lg cmms-badge-warning text-xs">
                    Register a machine in Asset Management first.
                  </div>
                ) : (
                  <select
                    value={form.machineId}
                    onChange={(e) => {
                      const mid = Number(e.target.value);
                      const m = data.machines.find((x) => x.id === mid);
                      setForm({
                        ...form,
                        machineId: mid,
                        sectionId: m?.sectionId || form.sectionId,
                      });
                    }}
                    className="cmms-input cursor-pointer"
                  >
                    {data.machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Floor Section
                </label>
                <select
                  value={form.sectionId}
                  onChange={(e) => setForm({ ...form, sectionId: Number(e.target.value) })}
                  className="cmms-input cursor-pointer"
                >
                  {data.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleNextCreateStep}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Next: Symptom Details
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Complaint Title *
                </label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Hydraulic Clamping Pressure Fluctuation on Pallet B"
                  className="cmms-input"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Detailed Symptom & Production Impact *
                </label>
                <textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Describe alarm code, abnormal sound/leak, and production stop impact..."
                  className="cmms-input !h-auto py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Initial Assignee (Optional)
                </label>
                <input
                  value={form.assignedTo}
                  onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
                  placeholder="e.g. Unassigned or Shift Maintenance Lead"
                  className="cmms-input"
                />
              </div>

              <div className="flex justify-between gap-2 pt-3 border-t border-[var(--border-color)]">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFormStep(0);
                  }}
                  className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Submitting...' : 'Submit Complaint'}
                </button>
              </div>
            </div>
          )}
        </form>
      </ModalShell>

      {/* Interactive Stage Transition Modal */}
      <ModalShell
        isOpen={Boolean(advancingItem)}
        onClose={() => setAdvancingItem(null)}
        title={`Advance Ticket ${advancingItem?.complaintCode || ''}`}
        subtitle={`Move complaint from "${advancingItem?.workflowStage}" to "${transitionTargetStage}"`}
      >
        <form onSubmit={handleConfirmTransition} className="space-y-4">
          {transitionError && (
            <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">
              {transitionError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Assigned Technician / Team *
            </label>
            <input
              required
              value={transitionAssignedTo}
              onChange={(e) => setTransitionAssignedTo(e.target.value)}
              placeholder="e.g. Engr. Mahmud / Mechanical Shift A"
              className="cmms-input"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Maintenance Work Notes
            </label>
            <textarea
              rows={3}
              value={transitionWorkNotes}
              onChange={(e) => setTransitionWorkNotes(e.target.value)}
              placeholder="Record troubleshooting steps, parts swapped, or handoff remarks..."
              className="cmms-input !h-auto py-2.5"
            />
          </div>

          {transitionTargetStage === 'Production Verification' && (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Verified By (Production Supervisor) *
              </label>
              <input
                required
                value={transitionVerifiedBy}
                onChange={(e) => setTransitionVerifiedBy(e.target.value)}
                placeholder="e.g. Supervisor Karim (Line 2)"
                className="cmms-input"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
            <button
              type="button"
              onClick={() => setAdvancingItem(null)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={advancingBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>
                {advancingBusy ? 'Updating...' : `Confirm Move to ${transitionTargetStage}`}
              </span>
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
};
