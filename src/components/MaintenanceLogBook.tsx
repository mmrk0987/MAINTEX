import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import {
  MAINTENANCE_LOG_TYPES,
  Machine,
  MachineHistoryItem,
  formatRunningHours,
  sanitizeAssetType,
} from '../types.ts';
import { ConfirmDeleteDialog, EmptyState, ModalShell } from './ui/CmmsPrimitives.tsx';

interface MaintenanceLogBookProps {
  machine: Machine;
  effectiveRunningHours: number;
  entries: MachineHistoryItem[];
  companyName?: string;
  companyCode?: string;
  defaultTechnician?: string;
  isReadOnly?: boolean;
  onCreateEntry?: (payload: any) => Promise<void>;
  onUpdateEntry?: (id: number, payload: any) => Promise<void>;
  onDeleteEntry?: (id: number) => Promise<void>;
}

interface LogFormState {
  eventDate: string;
  eventType: string;
  summary: string;
  workDescription: string;
  partsReplaced: string;
  technician: string;
  runningHrAtCompletion: string;
  costIncurred: string;
  notes: string;
}

const makeInitialForm = (
  runningHours: number,
  defaultTechnician?: string
): LogFormState => ({
  eventDate: new Date().toISOString().slice(0, 10),
  eventType: 'Preventive',
  summary: '',
  workDescription: '',
  partsReplaced: '',
  technician: defaultTechnician || '',
  runningHrAtCompletion: String(Math.round(runningHours * 10) / 10),
  costIncurred: '0',
  notes: '',
});

export const MaintenanceLogBook: React.FC<MaintenanceLogBookProps> = ({
  machine,
  effectiveRunningHours,
  entries,
  companyName,
  companyCode,
  defaultTechnician,
  isReadOnly = false,
  onCreateEntry,
  onUpdateEntry,
  onDeleteEntry,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<MachineHistoryItem | null>(null);
  const [form, setForm] = useState<LogFormState>(() =>
    makeInitialForm(effectiveRunningHours, defaultTechnician)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MachineHistoryItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canWrite = !isReadOnly && Boolean(onCreateEntry);
  const assetLabel = sanitizeAssetType(machine.assetType);

  const availableTypes = useMemo(() => {
    const seen = new Set<string>(MAINTENANCE_LOG_TYPES as readonly string[]);
    const out: string[] = [...MAINTENANCE_LOG_TYPES];
    for (const item of entries) {
      const t = (item.eventType || '').trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
    return out;
  }, [entries]);

  const sortedAndFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...entries].sort((a, b) => {
      const aTime = Date.parse(a.completedAt || a.eventDate || '') || 0;
      const bTime = Date.parse(b.completedAt || b.eventDate || '') || 0;
      if (bTime !== aTime) return bTime - aTime;
      return b.id - a.id;
    });
    return sorted.filter((item) => {
      if (typeFilter !== 'ALL' && (item.eventType || 'General') !== typeFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.summary,
        item.eventType,
        item.workDescription,
        item.partsReplaced,
        item.technician,
        item.notes,
        item.eventDate,
        item.counterName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, search, typeFilter]);

  const totalCost = useMemo(
    () => sortedAndFiltered.reduce((sum, item) => sum + (Number(item.costIncurred) || 0), 0),
    [sortedAndFiltered]
  );

  const latestReading = useMemo(() => {
    for (const item of sortedAndFiltered) {
      if (item.runningHrAtCompletion !== undefined && Number.isFinite(item.runningHrAtCompletion)) {
        return item.runningHrAtCompletion;
      }
    }
    return null;
  }, [sortedAndFiltered]);

  const openAddModal = () => {
    setEditingEntry(null);
    setForm(makeInitialForm(effectiveRunningHours, defaultTechnician));
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: MachineHistoryItem) => {
    setEditingEntry(item);
    setForm({
      eventDate: item.eventDate || (item.completedAt ? item.completedAt.slice(0, 10) : new Date().toISOString().slice(0, 10)),
      eventType: item.eventType || 'General',
      summary: item.summary || '',
      workDescription: item.workDescription || '',
      partsReplaced: item.partsReplaced || '',
      technician: item.technician || '',
      runningHrAtCompletion:
        item.runningHrAtCompletion !== undefined && Number.isFinite(item.runningHrAtCompletion)
          ? String(item.runningHrAtCompletion)
          : '',
      costIncurred: String(Number(item.costIncurred) || 0),
      notes: item.notes || '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSummary = form.summary.trim();
    if (!cleanSummary) {
      setFormError('Please enter a summary / work title for this log entry.');
      return;
    }
    if (!form.eventDate.trim()) {
      setFormError('Please select a date.');
      return;
    }
    const hrVal = form.runningHrAtCompletion.trim();
    const parsedHr = hrVal === '' ? undefined : Number(hrVal);
    if (parsedHr !== undefined && (!Number.isFinite(parsedHr) || parsedHr < 0)) {
      setFormError('Running hours must be 0 or greater.');
      return;
    }
    const parsedCost = Number(form.costIncurred || 0);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setFormError('Cost must be 0 or greater.');
      return;
    }

    const payload = {
      machineId: machine.id,
      eventDate: form.eventDate.trim(),
      eventType: form.eventType,
      summary: cleanSummary,
      workDescription: form.workDescription.trim(),
      partsReplaced: form.partsReplaced.trim(),
      technician: form.technician.trim(),
      runningHrAtCompletion: parsedHr,
      costIncurred: Math.round(parsedCost * 100) / 100,
      notes: form.notes.trim(),
    };

    setSaving(true);
    setFormError(null);
    try {
      if (editingEntry && onUpdateEntry) {
        await onUpdateEntry(editingEntry.id, payload);
      } else if (onCreateEntry) {
        await onCreateEntry(payload);
      }
      setModalOpen(false);
      setEditingEntry(null);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save maintenance log entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !onDeleteEntry) return;
    setDeleting(true);
    try {
      await onDeleteEntry(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdf = async () => {
    const filterLabel =
      typeFilter !== 'ALL' || search.trim()
        ? `${typeFilter !== 'ALL' ? typeFilter : 'All Types'}${search.trim() ? ` · "${search.trim()}"` : ''}`
        : undefined;
    const { exportMaintenanceLogBookPdf } = await import('../lib/logBookPdf.ts');
    exportMaintenanceLogBookPdf({
      companyName,
      companyCode,
      machine,
      entries: sortedAndFiltered,
      filterLabel,
    });
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Summary Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 no-print">
        <div className="cmms-card px-4 py-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)]">Entries</span>
          <span className="font-mono-tech text-base font-semibold tabular-nums text-[var(--text-heading)]">
            {sortedAndFiltered.length}
          </span>
        </div>
        <div className="cmms-card px-4 py-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)]">Total Cost</span>
          <span className="font-mono-tech text-base font-semibold tabular-nums text-[var(--text-heading)]">
            ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
        <div className="cmms-card px-4 py-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)]">Latest Reading</span>
          <span className="font-mono-tech text-base font-semibold tabular-nums text-[var(--text-heading)]">
            {latestReading !== null ? `${formatRunningHours(latestReading, 1)} hr` : '—'}
          </span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="cmms-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0 max-w-sm">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search work, parts, technician..."
              aria-label="Search maintenance log book"
              className="w-full cmms-input pl-9 pr-3 py-2 text-xs min-h-[38px]"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by maintenance type"
            className="cmms-input px-3 py-2 text-xs min-h-[38px] cursor-pointer"
          >
            <option value="ALL">All Types ({entries.length})</option>
            {availableTypes.map((typeName) => (
              <option key={typeName} value={typeName}>
                {typeName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Print</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Add Log Entry</span>
            </button>
          )}
        </div>
      </div>

      {/* Print-Only Log Book Header & Table */}
      <div className="print-only space-y-3 text-black">
        <div className="border-b-2 border-black pb-2">
          <div className="text-lg font-semibold">
            {assetLabel.toUpperCase()} MAINTENANCE LOG BOOK
          </div>
          <div className="text-xs font-mono">
            {machine.name} [{machine.code}] &middot; Entries: {sortedAndFiltered.length} &middot; Total Cost: $
            {totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-black px-2 py-1 text-left">Date</th>
              <th className="border border-black px-2 py-1 text-left">Type</th>
              <th className="border border-black px-2 py-1 text-left">Summary / Work</th>
              <th className="border border-black px-2 py-1 text-left">Parts Used</th>
              <th className="border border-black px-2 py-1 text-left">Technician</th>
              <th className="border border-black px-2 py-1 text-right">Hours</th>
              <th className="border border-black px-2 py-1 text-right">Cost</th>
            </tr>
          </thead>
          <tbody>
            {sortedAndFiltered.map((item) => (
              <tr key={item.id}>
                <td className="border border-black px-2 py-1 font-mono whitespace-nowrap">
                  {item.eventDate || item.completedAt?.slice(0, 10) || '—'}
                </td>
                <td className="border border-black px-2 py-1">{item.eventType}</td>
                <td className="border border-black px-2 py-1">
                  <div className="font-semibold">{item.summary}</div>
                  {item.workDescription && <div>{item.workDescription}</div>}
                  {item.notes && <div className="italic">{item.notes}</div>}
                </td>
                <td className="border border-black px-2 py-1">{item.partsReplaced || '—'}</td>
                <td className="border border-black px-2 py-1">{item.technician || '—'}</td>
                <td className="border border-black px-2 py-1 font-mono text-right whitespace-nowrap">
                  {item.runningHrAtCompletion !== undefined
                    ? `${formatRunningHours(item.runningHrAtCompletion, 1)} hr`
                    : '—'}
                </td>
                <td className="border border-black px-2 py-1 font-mono text-right whitespace-nowrap">
                  ${(Number(item.costIncurred) || 0).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* On-Screen Log Book Entries */}
      <div className="cmms-card overflow-hidden no-print">
        {sortedAndFiltered.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="w-6 h-6" />}
            title={entries.length === 0 ? 'No Maintenance Log Entries Yet' : 'No Matching Log Entries'}
            description={
              entries.length === 0
                ? `Record preventive service, inspections, repairs, and parts used for ${machine.name}. Completed PM counters and breakdowns also appear here automatically.`
                : 'Try clearing your search or switching the maintenance type filter.'
            }
            actionLabel={
              entries.length === 0 && canWrite
                ? 'Add First Log Entry'
                : entries.length > 0
                ? 'Clear Filters'
                : undefined
            }
            onAction={() => {
              if (entries.length === 0 && canWrite) openAddModal();
              else {
                setSearch('');
                setTypeFilter('ALL');
              }
            }}
          />
        ) : (
          <div className="divide-y divide-[var(--border-color)]">
            {sortedAndFiltered.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3 flex flex-col md:flex-row md:items-start justify-between gap-3 hover:bg-[var(--bg-secondary)]/35 transition-colors"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tech tabular-nums">
                    <span className="font-semibold text-[var(--accent-text)]">
                      {item.eventDate || (item.completedAt ? item.completedAt.slice(0, 10) : '—')}
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">&middot;</span>
                    <span className="font-semibold text-[var(--text-primary)]">{item.eventType}</span>
                    {item.counterName && (
                      <>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">&middot;</span>
                        <span className="text-[var(--text-secondary)]">{item.counterName}</span>
                      </>
                    )}
                    {item.runningHrAtCompletion !== undefined && (
                      <>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">&middot;</span>
                        <span className="text-[var(--text-secondary)]">
                          {formatRunningHours(item.runningHrAtCompletion, 1)} hr
                        </span>
                      </>
                    )}
                  </div>

                  <div className="text-sm font-semibold text-[var(--text-heading)] break-words">
                    {item.summary}
                  </div>

                  {item.workDescription && (
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed break-words">
                      {item.workDescription}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-secondary)]">
                    {item.partsReplaced && (
                      <span>
                        Parts: <strong className="text-[var(--text-primary)] font-medium">{item.partsReplaced}</strong>
                      </span>
                    )}
                    {item.technician && (
                      <span>
                        Tech: <strong className="text-[var(--text-primary)] font-medium">{item.technician}</strong>
                      </span>
                    )}
                    {item.notes && (
                      <span className="italic text-[var(--text-muted)]">Note: {item.notes}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 shrink-0">
                  <div className="font-mono-tech text-xs font-semibold tabular-nums text-[var(--text-heading)] mr-1">
                    ${(Number(item.costIncurred) || 0).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  {!isReadOnly && (onUpdateEntry || onDeleteEntry) && (
                    <div className="inline-flex items-center gap-1">
                      {onUpdateEntry && (
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title={`Edit ${item.summary}`}
                          aria-label={`Edit ${item.summary}`}
                          className="p-2 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[34px] min-w-[34px] inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {onDeleteEntry && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          title={`Delete ${item.summary}`}
                          aria-label={`Delete ${item.summary}`}
                          className="p-2 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-red-500/15 text-[var(--text-secondary)] hover:text-red-500 min-h-[34px] min-w-[34px] inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Entry Modal */}
      <ModalShell
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
        title={editingEntry ? 'Edit Log Book Entry' : 'Add Maintenance Log Entry'}
        subtitle={`${machine.name} (${machine.code})`}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingEntry(null);
              }}
              className="px-4 py-2 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="maintenance-log-form"
              disabled={saving}
              className="px-5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              {saving ? 'Saving...' : editingEntry ? 'Update Entry' : 'Save Entry'}
            </button>
          </>
        }
      >
        <form id="maintenance-log-form" onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {formError && (
            <div className="p-2.5 rounded-[6px] cmms-badge-critical font-medium">{formError}</div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Date *
              </label>
              <input
                type="date"
                required
                value={form.eventDate}
                onChange={(e) => setForm((p) => ({ ...p, eventDate: e.target.value }))}
                className="w-full cmms-input px-3 py-2 font-mono-tech min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Maintenance Type *
              </label>
              <select
                value={form.eventType}
                onChange={(e) => setForm((p) => ({ ...p, eventType: e.target.value }))}
                className="w-full cmms-input px-3 py-2 min-h-[40px] cursor-pointer"
              >
                {availableTypes.map((typeName) => (
                  <option key={typeName} value={typeName}>
                    {typeName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[var(--text-secondary)] mb-1">
              Summary / Work Title *
            </label>
            <input
              type="text"
              required
              maxLength={200}
              placeholder="e.g., Replaced oil filter and checked bearing clearance"
              value={form.summary}
              onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
              className="w-full cmms-input px-3 py-2 min-h-[40px]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[var(--text-secondary)] mb-1">
              Work Description
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              placeholder="Detailed steps performed, measurements, or findings..."
              value={form.workDescription}
              onChange={(e) => setForm((p) => ({ ...p, workDescription: e.target.value }))}
              className="w-full cmms-input px-3 py-2 resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Parts Replaced / Used
              </label>
              <input
                type="text"
                maxLength={400}
                placeholder="e.g., Oil Filter LF-16015 x2"
                value={form.partsReplaced}
                onChange={(e) => setForm((p) => ({ ...p, partsReplaced: e.target.value }))}
                className="w-full cmms-input px-3 py-2 min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Technician
              </label>
              <input
                type="text"
                maxLength={120}
                placeholder="Engineer or technician name"
                value={form.technician}
                onChange={(e) => setForm((p) => ({ ...p, technician: e.target.value }))}
                className="w-full cmms-input px-3 py-2 min-h-[40px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Running Hours at Service
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="e.g., 12450.5"
                value={form.runningHrAtCompletion}
                onChange={(e) =>
                  setForm((p) => ({ ...p, runningHrAtCompletion: e.target.value }))
                }
                className="w-full cmms-input px-3 py-2 font-mono-tech tabular-nums min-h-[40px]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] mb-1">
                Cost Incurred ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={form.costIncurred}
                onChange={(e) => setForm((p) => ({ ...p, costIncurred: e.target.value }))}
                className="w-full cmms-input px-3 py-2 font-mono-tech tabular-nums min-h-[40px]"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[var(--text-secondary)] mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              placeholder="Follow-up observations, recommendations, or shift remarks..."
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="w-full cmms-input px-3 py-2 resize-y"
            />
          </div>
        </form>
      </ModalShell>

      <ConfirmDeleteDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Log Book Entry"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.summary}" (${deleteTarget.eventDate}) from ${machine.name}'s maintenance log book?`
            : ''
        }
        loading={deleting}
      />
    </div>
  );
};
