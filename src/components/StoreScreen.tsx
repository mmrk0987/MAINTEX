import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Ban,
  Boxes,
  Camera,
  CheckCircle2,
  Cpu,
  MapPin,
  Package,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { NavSectionId, PlantStateData, SparePart, SpareStockItem } from '../types.ts';
import {
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';
import { OcrScannerModal } from './ui/OcrScannerModal.tsx';

interface StoreScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number, componentId?: number | null) => void;
  onIssueStock: (payload: any) => Promise<any>;
  onReceiveStock: (payload: any) => Promise<any>;
  onCreateComponent: (payload: any) => Promise<PlantStateData | void>;
  onCreateSparePart: (payload: any) => Promise<PlantStateData | void>;
  authedFetch?: (url: string, options?: RequestInit) => Promise<Response>;
}

type SortKey =
  | 'partNumber'
  | 'name'
  | 'manufacturer'
  | 'lifecycle'
  | 'stock'
  | 'usedIn'
  | 'lastReplaced';

type LifecycleFilter = 'all' | 'active' | 'phase_out' | 'discontinued';

function normalizeLifecycleGroup(status?: string): Exclude<LifecycleFilter, 'all'> {
  if (!status || status === 'Active') return 'active';
  if (status.includes('Phase-out') || status.includes('Obsolete')) return 'phase_out';
  return 'discontinued';
}

export const StoreScreen: React.FC<StoreScreenProps> = ({
  data,
  onOpenMachineFolder,
  onIssueStock,
  onReceiveStock,
  onCreateComponent,
  onCreateSparePart,
  authedFetch,
}) => {
  const [subTab, setSubTab] = useState<'stock' | 'issues' | 'receives' | 'alerts'>('stock');
  const [selectedPartId, setSelectedPartId] = useState<number | null>(null);

  // Filter & Sort state
  const [searchTerm, setSearchTerm] = useState('');
  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleFilter>('all');
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('partNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Modal state
  const [modalMode, setModalMode] = useState<'issue' | 'receive' | null>(null);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [issueForm, setIssueForm] = useState({
    issueCode: `ISS-${new Date().getFullYear()}-${String(data.stockIssues.length + 1).padStart(3, '0')}`,
    sparePartId: data.spareParts[0]?.id || 0,
    machineId: data.machines[0]?.id || 0,
    quantityIssued: 1,
    issuedTo: '',
    workOrderRef: '',
  });

  const [receiveForm, setReceiveForm] = useState({
    grnCode: `GRN-${new Date().getFullYear()}-${String(data.stockReceives.length + 1).padStart(3, '0')}`,
    sparePartId: data.spareParts[0]?.id || 0,
    supplierName: '',
    quantityReceived: 1,
    unitPrice: 0,
    invoiceNumber: '',
  });

  // AI OCR Scan Modal State
  const [ocrModalOpen, setOcrModalOpen] = useState(false);

  const getPart = (id: number) => data.spareParts.find((p) => p.id === id);
  const getStockForPart = (partId: number): SpareStockItem | undefined =>
    data.spareStock.find((s) => s.sparePartId === partId);
  const getMachine = (id: number | null | undefined) =>
    id ? data.machines.find((m) => m.id === id) : undefined;
  const getComponent = (id: number | null | undefined) =>
    id ? data.components.find((c) => c.id === id) : undefined;
  const getMachineCode = (id: number | null) => getMachine(id)?.code || (id ? `MCH-${id}` : 'N/A');

  const storeSpareParts = useMemo(() => {
    return data.spareParts.filter((sp) => sp.machineId === null && sp.componentId === null);
  }, [data.spareParts]);

  const storeLowStockAlerts = useMemo(() => {
    return data.lowStockAlerts.filter((al) => {
      if (al.alertStatus === 'Resolved') return false;
      const part = data.spareParts.find((p) => p.id === al.sparePartId);
      // Exclude asset-linked parts: low stock status is strictly for general store inventory
      return !part || (part.machineId === null && part.componentId === null);
    });
  }, [data.lowStockAlerts, data.spareParts]);

  const manufacturers = useMemo(() => {
    const set = new Set<string>();
    for (const sp of storeSpareParts) {
      const mfr = (sp.manufacturer || sp.category || '').trim();
      if (mfr) set.add(mfr);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [storeSpareParts]);

  const lifecycleCounts = useMemo(() => {
    const counts = { all: storeSpareParts.length, active: 0, phase_out: 0, discontinued: 0 };
    for (const sp of storeSpareParts) {
      counts[normalizeLifecycleGroup(sp.lifecycleStatus)] += 1;
    }
    return counts;
  }, [storeSpareParts]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const filteredAndSortedParts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = storeSpareParts.filter((sp) => {
      if (lifecycleFilter !== 'all' && normalizeLifecycleGroup(sp.lifecycleStatus) !== lifecycleFilter) {
        return false;
      }
      const mfr = (sp.manufacturer || sp.category || '').trim();
      if (manufacturerFilter !== 'all' && mfr !== manufacturerFilter) {
        return false;
      }
      if (!q) return true;
      const st = data.spareStock.find((s) => s.sparePartId === sp.id);
      return (
        sp.partNumber.toLowerCase().includes(q) ||
        sp.name.toLowerCase().includes(q) ||
        mfr.toLowerCase().includes(q) ||
        (sp.specification || '').toLowerCase().includes(q) ||
        (st?.binLocation || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list].sort((a, b) => {
      const stockA = data.spareStock.find((s) => s.sparePartId === a.id)?.quantityOnHand ?? 0;
      const stockB = data.spareStock.find((s) => s.sparePartId === b.id)?.quantityOnHand ?? 0;
      const machA = a.machineId ? data.machines.find((m) => m.id === a.machineId)?.name || '' : 'General Store';
      const machB = b.machineId ? data.machines.find((m) => m.id === b.machineId)?.name || '' : 'General Store';
      const mfrA = a.manufacturer || a.category || '';
      const mfrB = b.manufacturer || b.category || '';
      const lifeA = normalizeLifecycleGroup(a.lifecycleStatus);
      const lifeB = normalizeLifecycleGroup(b.lifecycleStatus);
      const repA = a.lastReplacedAt || '';
      const repB = b.lastReplacedAt || '';

      let cmp = 0;
      if (sortKey === 'partNumber') cmp = a.partNumber.localeCompare(b.partNumber);
      else if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'manufacturer') cmp = mfrA.localeCompare(mfrB);
      else if (sortKey === 'lifecycle') cmp = lifeA.localeCompare(lifeB);
      else if (sortKey === 'stock') cmp = stockA - stockB;
      else if (sortKey === 'usedIn') cmp = machA.localeCompare(machB);
      else if (sortKey === 'lastReplaced') cmp = repA.localeCompare(repB);
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [data.spareParts, data.spareStock, data.machines, searchTerm, lifecycleFilter, manufacturerFilter, sortKey, sortDir]);

  const openModal = (mode: 'issue' | 'receive', presetPartId?: number) => {
    const defaultPartId = presetPartId || selectedPartId || data.spareParts[0]?.id || 0;
    const presetPart = getPart(defaultPartId);
    setFormStep(0);
    setFormError(null);
    if (mode === 'issue') {
      setIssueForm({
        issueCode: `ISS-${new Date().getFullYear()}-${String(data.stockIssues.length + 1).padStart(3, '0')}`,
        sparePartId: defaultPartId,
        machineId: presetPart?.machineId || data.machines[0]?.id || 0,
        quantityIssued: 1,
        issuedTo: '',
        workOrderRef: '',
      });
    } else {
      setReceiveForm({
        grnCode: `GRN-${new Date().getFullYear()}-${String(data.stockReceives.length + 1).padStart(3, '0')}`,
        sparePartId: defaultPartId,
        supplierName: '',
        quantityReceived: 1,
        unitPrice: presetPart?.unitCost || 0,
        invoiceNumber: '',
      });
    }
    setModalMode(mode);
  };

  const selectedPart = selectedPartId ? getPart(selectedPartId) : undefined;
  const selectedPartStock = selectedPartId ? getStockForPart(selectedPartId) : undefined;
  const selectedPartIssues = useMemo(
    () => (selectedPartId ? data.stockIssues.filter((i) => i.sparePartId === selectedPartId) : []),
    [data.stockIssues, selectedPartId]
  );
  const selectedPartReceives = useMemo(
    () => (selectedPartId ? data.stockReceives.filter((r) => r.sparePartId === selectedPartId) : []),
    [data.stockReceives, selectedPartId]
  );

  const selectedIssuePartStock = getStockForPart(Number(issueForm.sparePartId));
  const isOverIssuing =
    modalMode === 'issue' &&
    selectedIssuePartStock !== undefined &&
    Number(issueForm.quantityIssued) > selectedIssuePartStock.quantityOnHand;

  const handleNextStep = () => {
    setFormError(null);
    if (modalMode === 'issue') {
      if (!issueForm.issueCode.trim()) {
        setFormError('Issue code is required.');
        return;
      }
      if (!issueForm.sparePartId) {
        setFormError('Please select a spare part.');
        return;
      }
      if (Number(issueForm.quantityIssued) <= 0) {
        setFormError('Quantity to issue must be at least 1.');
        return;
      }
    } else if (modalMode === 'receive') {
      if (!receiveForm.grnCode.trim()) {
        setFormError('GRN code is required.');
        return;
      }
      if (!receiveForm.sparePartId) {
        setFormError('Please select a spare part.');
        return;
      }
      if (Number(receiveForm.quantityReceived) <= 0) {
        setFormError('Quantity received must be at least 1.');
        return;
      }
    }
    setFormStep(1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (modalMode === 'issue') {
      if (!issueForm.issuedTo.trim()) {
        setFormError('Please enter the technician or recipient name.');
        return;
      }
      if (!issueForm.workOrderRef.trim()) {
        setFormError('Please enter a Work Order or Breakdown Ticket reference.');
        return;
      }
    } else if (modalMode === 'receive') {
      if (!receiveForm.supplierName.trim()) {
        setFormError('Please enter the supplier / vendor name.');
        return;
      }
      if (!receiveForm.invoiceNumber.trim()) {
        setFormError('Please enter the supplier invoice number.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (modalMode === 'issue') {
        await onIssueStock({
          ...issueForm,
          issueCode: issueForm.issueCode.trim(),
          issuedTo: issueForm.issuedTo.trim(),
          workOrderRef: issueForm.workOrderRef.trim(),
          sparePartId: Number(issueForm.sparePartId),
          machineId: Number(issueForm.machineId),
          quantityIssued: Number(issueForm.quantityIssued),
        });
      } else if (modalMode === 'receive') {
        await onReceiveStock({
          ...receiveForm,
          grnCode: receiveForm.grnCode.trim(),
          supplierName: receiveForm.supplierName.trim(),
          invoiceNumber: receiveForm.invoiceNumber.trim(),
          sparePartId: Number(receiveForm.sparePartId),
          quantityReceived: Number(receiveForm.quantityReceived),
          unitPrice: Number(receiveForm.unitPrice),
        });
      }
      setModalMode(null);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save stock transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderLifecycleChip = (sp: SparePart) => {
    const grp = normalizeLifecycleGroup(sp.lifecycleStatus);
    if (grp === 'active') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-xs font-semibold cmms-badge-success">
          <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>ACTIVE</span>
        </span>
      );
    }
    if (grp === 'phase_out') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-xs font-semibold cmms-badge-warning"
          title={sp.replacementPartNumber ? `Alternative: ${sp.replacementPartNumber}` : undefined}
        >
          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>PHASE-OUT</span>
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-xs font-semibold cmms-badge-neutral"
        title={sp.replacementPartNumber ? `Replacement: ${sp.replacementPartNumber}` : undefined}
      >
        <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>DISCONTINUED</span>
      </span>
    );
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 opacity-50 shrink-0" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={selectedPart ? selectedPart.name : 'Spare Parts & MRO Store'}
        description={
          selectedPart
            ? `OEM ${selectedPart.partNumber} · Bin ${selectedPartStock?.binLocation || 'Unassigned'}`
            : 'OEM spare parts catalog, lifecycle tracking, stock bins, issues, and goods receipts.'
        }
        icon={<Boxes className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selectedPart && (
              <button
                type="button"
                onClick={() => setSelectedPartId(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--bg-surface)] hover:bg-[var(--surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[44px] cursor-pointer"
              >
                <span>Back to Catalog</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setOcrModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--bg-surface)] hover:border-[var(--accent-color)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[44px] transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span>OCR Scan</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('issue')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--bg-surface)] hover:bg-[var(--surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[44px] transition-colors cursor-pointer"
            >
              <ArrowUpRight className="w-4 h-4 text-[var(--status-warning)]" aria-hidden="true" />
              <span>Issue Stock</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('receive')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[44px] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Receive Stock (GRN)</span>
            </button>
          </div>
        }
      />

      {/* Spare Part Detail View */}
      {selectedPart ? (
        <div className="space-y-4">
          {normalizeLifecycleGroup(selectedPart.lifecycleStatus) === 'discontinued' && (
            <div
              style={{ backgroundColor: 'var(--row-discontinued-bg)' }}
              className="p-4 rounded-[6px] border border-[var(--status-critical)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="w-5 h-5 text-[var(--status-critical)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--status-critical)]">
                    Discontinued OEM Part — Replacement Sourcing Required
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] font-mono-tech">
                    {selectedPart.replacementPartNumber
                      ? `Recommended alternative: ${selectedPart.replacementPartNumber}`
                      : 'No approved replacement SKU logged yet.'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openModal('receive', selectedPart.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] border border-[var(--status-critical)] bg-[var(--bg-surface)] text-[var(--status-critical)] text-xs font-semibold min-h-[44px] shrink-0 cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Source alternative / Receive GRN</span>
              </button>
            </div>
          )}

          {/* Summary KPI & Meta Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Quantity On Hand</div>
              <div className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] mt-1 tabular-nums">
                {selectedPartStock?.quantityOnHand ?? 0} {selectedPart.unit}
              </div>
              <div className="mt-2">
                {selectedPartStock &&
                selectedPartStock.quantityOnHand <= selectedPartStock.reorderPoint ? (
                  <StatusBadge tone="critical">Low Stock Alert</StatusBadge>
                ) : (
                  <StatusBadge tone="success">Optimal Stock</StatusBadge>
                )}
              </div>
            </div>

            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Bin &amp; Reorder Point</div>
              <div className="text-lg font-semibold font-mono-tech text-[var(--accent-text)] mt-1 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{selectedPartStock?.binLocation || 'Unassigned'}</span>
              </div>
              <div className="text-xs font-mono-tech text-[var(--text-muted)] mt-1 tabular-nums">
                Min Threshold: {selectedPartStock?.reorderPoint ?? selectedPart.minStockLevel}{' '}
                {selectedPart.unit}
              </div>
            </div>

            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Manufacturer &amp; Cost</div>
              <div className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] mt-1 tabular-nums">
                ${selectedPart.unitCost.toLocaleString()}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                {selectedPart.manufacturer || selectedPart.category} &middot; {selectedPart.leadTimeDays}d lead
              </div>
            </div>

            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Used In Asset</div>
              {selectedPart.machineId ? (
                <div className="mt-2 space-y-2">
                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {getMachine(selectedPart.machineId)?.name ||
                      `Machine #${selectedPart.machineId}`}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] truncate">
                    {(() => {
                      const comp = getComponent(selectedPart.componentId);
                      return comp
                        ? `Component: ${comp.code} — ${comp.name}`
                        : 'Asset-Wide Component';
                    })()}
                  </div>
                  {onOpenMachineFolder && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenMachineFolder(selectedPart.machineId!, selectedPart.componentId)
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold hover:opacity-85 transition-opacity min-h-[36px] cursor-pointer"
                    >
                      <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        Open {getMachineCode(selectedPart.machineId)}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-xs text-[var(--text-muted)] mt-2">General Plant Consumable</div>
              )}
            </div>
          </div>

          {/* Part Movement Ledgers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="cmms-card overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--text-heading)] flex items-center gap-2">
                  <ArrowUpRight className="w-4 h-4 text-[var(--status-warning)]" aria-hidden="true" />
                  <span>Stock Issues ({selectedPartIssues.length})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => openModal('issue', selectedPart.id)}
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  + Issue Part
                </button>
              </div>
              {selectedPartIssues.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                  No stock issues recorded for this part yet.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {selectedPartIssues.map((iss) => (
                    <div key={iss.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono-tech font-semibold text-[var(--accent-text)]">
                          {iss.issueCode} &middot; {iss.workOrderRef}
                        </div>
                        <div className="text-[var(--text-secondary)] truncate">
                          To {iss.issuedTo} &middot; {getMachineCode(iss.machineId)}
                        </div>
                      </div>
                      <span className="font-mono-tech font-semibold text-[var(--status-warning)] shrink-0 tabular-nums">
                        -{iss.quantityIssued} {selectedPart.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="cmms-card overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--text-heading)] flex items-center gap-2">
                  <ArrowDownLeft className="w-4 h-4 text-[var(--status-success)]" aria-hidden="true" />
                  <span>Goods Received (GRN) ({selectedPartReceives.length})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => openModal('receive', selectedPart.id)}
                  className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  + Receive GRN
                </button>
              </div>
              {selectedPartReceives.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                  No GRN receipts logged for this part yet.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-color)]">
                  {selectedPartReceives.map((rec) => (
                    <div key={rec.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono-tech font-semibold text-[var(--accent-text)]">
                          {rec.grnCode} &middot; INV {rec.invoiceNumber}
                        </div>
                        <div className="text-[var(--text-secondary)] truncate">
                          {rec.supplierName} &middot; ${rec.unitPrice}/unit
                        </div>
                      </div>
                      <span className="font-mono-tech font-semibold text-[var(--status-success)] shrink-0 tabular-nums">
                        +{rec.quantityReceived} {selectedPart.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Hairline Underline Sub-tab Switcher */}
          <div className="flex items-center gap-6 border-b border-[var(--border-color)] overflow-x-auto no-scrollbar">
            {[
              { id: 'stock', label: 'Spare Parts Catalog', count: storeSpareParts.length, icon: Package },
              { id: 'issues', label: 'Stock Issues', count: data.stockIssues.length, icon: ArrowUpRight },
              { id: 'receives', label: 'Receives (GRN)', count: data.stockReceives.length, icon: ArrowDownLeft },
              { id: 'alerts', label: 'Low Stock Alerts', count: storeLowStockAlerts.length, icon: AlertTriangle },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id as any)}
                  className={`inline-flex items-center gap-1.5 py-2.5 text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors border-b-2 -mb-px min-h-[44px] cursor-pointer ${
                    active
                      ? 'border-[var(--accent-color)] text-[var(--text-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                  <span className="font-mono-tech text-xs tabular-nums opacity-75">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Slim Inline Filter Toolbar (No nested card wrapper) */}
          {subTab === 'stock' && (
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              {/* Lifecycle Filter Chips */}
              <div
                role="group"
                aria-label="Filter spare parts by lifecycle status"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: 'All', count: lifecycleCounts.all },
                    { id: 'active', label: 'Active', count: lifecycleCounts.active },
                    { id: 'phase_out', label: 'Phase-out', count: lifecycleCounts.phase_out },
                    { id: 'discontinued', label: 'Discontinued', count: lifecycleCounts.discontinued },
                  ] as const
                ).map((chip) => {
                  const active = lifecycleFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLifecycleFilter(chip.id)}
                      className={`inline-flex items-center gap-1.5 px-3 rounded-[6px] text-xs font-semibold min-h-[38px] border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] border-[var(--accent-color)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span className="font-mono-tech text-xs tabular-nums opacity-80">
                        {chip.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Manufacturer + Search Controls */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  aria-label="Filter by manufacturer"
                  value={manufacturerFilter}
                  onChange={(e) => setManufacturerFilter(e.target.value)}
                  className="cmms-input px-3 py-2 text-xs min-h-[40px] sm:w-48 cursor-pointer"
                >
                  <option value="all">All Manufacturers ({manufacturers.length})</option>
                  {manufacturers.map((mfr) => (
                    <option key={mfr} value={mfr}>
                      {mfr}
                    </option>
                  ))}
                </select>

                <div className="relative w-full sm:w-72">
                  <Search
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search OEM no., part, machine..."
                    aria-label="Search spare parts"
                    className="cmms-input !pl-9 !pr-8 text-xs min-h-[40px]"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab Content */}
          <div className="cmms-card overflow-hidden">
            {subTab === 'stock' && (
              <>
                {filteredAndSortedParts.length === 0 ? (
                  <EmptyState
                    icon={<Package className="w-6 h-6" />}
                    title={
                      searchTerm || lifecycleFilter !== 'all' || manufacturerFilter !== 'all'
                        ? 'No Matching Spare Parts'
                        : 'No Spare Parts Cataloged'
                    }
                    description={
                      searchTerm || lifecycleFilter !== 'all' || manufacturerFilter !== 'all'
                        ? 'Clear or adjust the lifecycle, manufacturer, or search filter.'
                        : 'Receive stock via GRN or catalog spare parts inside Assets.'
                    }
                    actionLabel={
                      searchTerm || lifecycleFilter !== 'all' || manufacturerFilter !== 'all'
                        ? 'Reset Filters'
                        : 'Receive Stock (GRN)'
                    }
                    onAction={() => {
                      if (searchTerm || lifecycleFilter !== 'all' || manufacturerFilter !== 'all') {
                        setSearchTerm('');
                        setLifecycleFilter('all');
                        setManufacturerFilter('all');
                      } else {
                        openModal('receive');
                      }
                    }}
                  />
                ) : (
                  <>
                    {/* Mobile Stacked Cards */}
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {filteredAndSortedParts.map((sp) => {
                        const st = getStockForPart(sp.id);
                        const qty = st?.quantityOnHand ?? 0;
                        const isLow = qty <= (st?.reorderPoint ?? sp.minStockLevel);
                        const linkedMachine = sp.machineId ? getMachine(sp.machineId) : undefined;
                        const isDiscontinued =
                          normalizeLifecycleGroup(sp.lifecycleStatus) === 'discontinued';

                        return (
                          <div
                            key={sp.id}
                            style={
                              isDiscontinued
                                ? { backgroundColor: 'var(--row-discontinued-bg)' }
                                : undefined
                            }
                            className="p-4 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedPartId(sp.id)}
                                className="min-w-0 text-left cursor-pointer"
                              >
                                <div
                                  className={`font-mono-tech text-xs font-semibold text-[var(--accent-text)] ${
                                    isDiscontinued ? 'line-through' : ''
                                  }`}
                                >
                                  {sp.partNumber}
                                </div>
                                <div
                                  className={`text-[15px] font-normal text-[var(--text-heading)] mt-0.5 ${
                                    isDiscontinued ? 'line-through' : ''
                                  }`}
                                >
                                  {sp.name}
                                </div>
                              </button>
                              {renderLifecycleChip(sp)}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tech tabular-nums text-[var(--text-muted)]">
                              <span>{sp.manufacturer || sp.category}</span>
                              <span>&middot;</span>
                              <span className={isLow ? 'text-[var(--status-critical)] font-semibold' : 'text-[var(--text-primary)] font-semibold'}>
                                Stock: {qty} {sp.unit}
                              </span>
                              <span>&middot;</span>
                              <span>Replaced: {sp.lastReplacedAt || '—'}</span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              {linkedMachine && onOpenMachineFolder ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenMachineFolder(linkedMachine.id, sp.componentId)
                                  }
                                  className="text-xs font-normal text-[var(--accent-text)] hover:underline cursor-pointer"
                                >
                                  Used In: {linkedMachine.code} — {linkedMachine.name}
                                </button>
                              ) : (
                                <span className="text-xs text-[var(--text-muted)]">
                                  General Store
                                </span>
                              )}

                              {isDiscontinued && (
                                <button
                                  type="button"
                                  onClick={() => openModal('receive', sp.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--status-critical)] bg-[var(--bg-surface)] text-[var(--status-critical)] text-xs font-semibold min-h-[44px] cursor-pointer"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>Source alternative</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Dense Sortable Table (44px rows, sticky header) */}
                    <div className="hidden md:block overflow-x-auto max-h-[65vh]">
                      <table className="w-full text-left border-collapse">
                        <thead className="sticky top-0 z-10 bg-[var(--surface-elevated)] border-b border-[var(--border-color)]">
                          <tr className="text-xs font-medium text-[var(--text-muted)] h-[44px]">
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'partNumber'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('partNumber')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>OEM Part No.</span>
                                {renderSortIcon('partNumber')}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'name'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('name')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>Description</span>
                                {renderSortIcon('name')}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'manufacturer'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('manufacturer')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>Manufacturer</span>
                                {renderSortIcon('manufacturer')}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'lifecycle'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('lifecycle')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>Lifecycle</span>
                                {renderSortIcon('lifecycle')}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'stock'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4 text-right"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('stock')}
                                className="inline-flex items-center justify-end gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>Stock</span>
                                {renderSortIcon('stock')}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'usedIn'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('usedIn')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>Used In</span>
                                {renderSortIcon('usedIn')}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={
                                sortKey === 'lastReplaced'
                                  ? sortDir === 'asc'
                                    ? 'ascending'
                                    : 'descending'
                                  : 'none'
                              }
                              className="px-4 text-right"
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort('lastReplaced')}
                                className="inline-flex items-center justify-end gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <span>Last Replaced</span>
                                {renderSortIcon('lastReplaced')}
                              </button>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-[14px]">
                          {filteredAndSortedParts.map((sp) => {
                            const st = getStockForPart(sp.id);
                            const qty = st?.quantityOnHand ?? 0;
                            const isLow = qty <= (st?.reorderPoint ?? sp.minStockLevel);
                            const linkedMachine = sp.machineId
                              ? getMachine(sp.machineId)
                              : undefined;
                            const isDiscontinued =
                              normalizeLifecycleGroup(sp.lifecycleStatus) === 'discontinued';

                            return (
                              <tr
                                key={sp.id}
                                style={
                                  isDiscontinued
                                    ? { backgroundColor: 'var(--row-discontinued-bg)' }
                                    : undefined
                                }
                                className="h-[44px] hover:bg-[var(--surface-elevated)] transition-colors"
                              >
                                <td className="px-4 py-2 font-mono-tech font-semibold text-[var(--accent-text)] whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(sp.id)}
                                    className={`hover:underline text-left cursor-pointer ${
                                      isDiscontinued ? 'line-through' : ''
                                    }`}
                                  >
                                    {sp.partNumber}
                                  </button>
                                </td>
                                <td className="px-4 py-2">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(sp.id)}
                                    className={`font-normal text-[var(--text-primary)] hover:text-[var(--accent-text)] text-left cursor-pointer ${
                                      isDiscontinued ? 'line-through' : ''
                                    }`}
                                  >
                                    {sp.name}
                                  </button>
                                  {sp.specification && (
                                    <span className="ml-2 text-[12px] font-mono-tech text-[var(--text-muted)]">
                                      {sp.specification}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2 text-[var(--text-secondary)] whitespace-nowrap">
                                  {sp.manufacturer || sp.category}
                                </td>
                                <td className="px-4 py-2 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    {renderLifecycleChip(sp)}
                                    {isDiscontinued && (
                                      <button
                                        type="button"
                                        onClick={() => openModal('receive', sp.id)}
                                        title={
                                          sp.replacementPartNumber
                                            ? `Source alternative: ${sp.replacementPartNumber}`
                                            : 'Source alternative replacement'
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--status-critical)] bg-[var(--bg-surface)] text-[var(--status-critical)] text-xs font-semibold cursor-pointer"
                                      >
                                        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>Source alternative</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2 text-right font-mono-tech tabular-nums whitespace-nowrap">
                                  <span
                                    className={
                                      isLow
                                        ? 'font-semibold text-[var(--status-critical)]'
                                        : 'font-semibold text-[var(--text-primary)]'
                                    }
                                  >
                                    {qty} {sp.unit}
                                  </span>
                                  <span className="text-xs text-[var(--text-muted)] ml-1.5">
                                    ({st?.binLocation || 'BIN'})
                                  </span>
                                </td>
                                <td className="px-4 py-2 whitespace-nowrap">
                                  {linkedMachine ? (
                                    onOpenMachineFolder ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenMachineFolder(linkedMachine.id, sp.componentId)
                                        }
                                        className="text-[var(--accent-text)] hover:underline font-normal text-left cursor-pointer"
                                        title={`${linkedMachine.code} — ${linkedMachine.name}`}
                                      >
                                        <span className="font-mono-tech text-xs mr-1.5">
                                          {linkedMachine.code}
                                        </span>
                                        <span>{linkedMachine.name}</span>
                                      </button>
                                    ) : (
                                      <span className="text-[var(--text-primary)]">
                                        {linkedMachine.name}
                                      </span>
                                    )
                                  ) : (
                                    <span className="text-[var(--text-muted)]">General Store</span>
                                  )}
                                </td>
                                <td className="px-4 py-2 text-right font-mono-tech tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                                  {sp.lastReplacedAt || '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}

            {subTab === 'issues' && (
              <>
                {data.stockIssues.length === 0 ? (
                  <EmptyState
                    icon={<ArrowUpRight className="w-6 h-6" />}
                    title="No Stock Issues Recorded"
                    description="Issue spare parts to maintenance technicians and track work order consumption."
                    actionLabel="Issue Stock"
                    onAction={() => openModal('issue')}
                  />
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {data.stockIssues.map((iss) => {
                        const part = getPart(iss.sparePartId);
                        return (
                          <div key={iss.id} className="p-4 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tech font-semibold text-[var(--accent-text)]">
                                {iss.issueCode}
                              </span>
                              <span className="font-mono-tech font-semibold text-[var(--status-warning)] tabular-nums">
                                -{iss.quantityIssued} {part?.unit || 'PCS'}
                              </span>
                            </div>
                            <div className="font-normal text-[var(--text-primary)]">
                              {part?.partNumber} — {part?.name}
                            </div>
                            <div className="text-[var(--text-secondary)] flex flex-wrap gap-x-3 gap-y-1">
                              <span>Tech: {iss.issuedTo}</span>
                              <span>WO: {iss.workOrderRef}</span>
                              <span>Machine: {getMachineCode(iss.machineId)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="sticky top-0 bg-[var(--surface-elevated)] border-b border-[var(--border-color)]">
                          <tr className="text-xs font-medium text-[var(--text-secondary)] h-[44px]">
                            <th className="px-4">Issue Code</th>
                            <th className="px-4">Spare Part</th>
                            <th className="px-4">Target Machine</th>
                            <th className="px-4">Qty Issued</th>
                            <th className="px-4">Issued To</th>
                            <th className="px-4">Work Order Ref</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-[14px]">
                          {data.stockIssues.map((iss) => {
                            const part = getPart(iss.sparePartId);
                            return (
                              <tr key={iss.id} className="h-[44px] hover:bg-[var(--surface-elevated)] transition-colors">
                                <td className="px-4 font-mono-tech font-semibold text-[var(--accent-text)]">
                                  {iss.issueCode}
                                </td>
                                <td className="px-4 font-normal text-[var(--text-primary)]">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(iss.sparePartId)}
                                    className="hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                                  >
                                    {part?.partNumber} — {part?.name}
                                  </button>
                                </td>
                                <td className="px-4 font-mono-tech text-[var(--text-secondary)]">
                                  {iss.machineId && onOpenMachineFolder ? (
                                    <button
                                      type="button"
                                      onClick={() => onOpenMachineFolder(iss.machineId!)}
                                      className="text-[var(--accent-text)] hover:underline cursor-pointer"
                                    >
                                      {getMachineCode(iss.machineId)}
                                    </button>
                                  ) : (
                                    getMachineCode(iss.machineId)
                                  )}
                                </td>
                                <td className="px-4 font-mono-tech text-[var(--status-warning)] font-semibold tabular-nums">
                                  -{iss.quantityIssued} {part?.unit || 'PCS'}
                                </td>
                                <td className="px-4 text-[var(--text-primary)]">{iss.issuedTo}</td>
                                <td className="px-4 font-mono-tech text-[var(--accent-text)]">
                                  {iss.workOrderRef}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}

            {subTab === 'receives' && (
              <>
                {data.stockReceives.length === 0 ? (
                  <EmptyState
                    icon={<ArrowDownLeft className="w-6 h-6" />}
                    title="No Stock Receipts (GRN)"
                    description="Log incoming spare deliveries from vendors to automatically update bin inventory."
                    actionLabel="Receive Stock (GRN)"
                    onAction={() => openModal('receive')}
                  />
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {data.stockReceives.map((rec) => {
                        const part = getPart(rec.sparePartId);
                        return (
                          <div key={rec.id} className="p-4 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tech font-semibold text-[var(--accent-text)]">
                                {rec.grnCode}
                              </span>
                              <span className="font-mono-tech font-semibold text-[var(--status-success)] tabular-nums">
                                +{rec.quantityReceived} {part?.unit || 'PCS'}
                              </span>
                            </div>
                            <div className="font-normal text-[var(--text-primary)]">
                              {part?.partNumber} — {part?.name}
                            </div>
                            <div className="text-[var(--text-secondary)] flex flex-wrap gap-x-3 gap-y-1">
                              <span>Supplier: {rec.supplierName}</span>
                              <span>${rec.unitPrice}/unit</span>
                              <span>INV: {rec.invoiceNumber}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="sticky top-0 bg-[var(--surface-elevated)] border-b border-[var(--border-color)]">
                          <tr className="text-xs font-medium text-[var(--text-secondary)] h-[44px]">
                            <th className="px-4">GRN Code</th>
                            <th className="px-4">Spare Part</th>
                            <th className="px-4">Supplier Name</th>
                            <th className="px-4">Qty Received</th>
                            <th className="px-4">Unit Price</th>
                            <th className="px-4">Invoice Number</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-[14px]">
                          {data.stockReceives.map((rec) => {
                            const part = getPart(rec.sparePartId);
                            return (
                              <tr key={rec.id} className="h-[44px] hover:bg-[var(--surface-elevated)] transition-colors">
                                <td className="px-4 font-mono-tech font-semibold text-[var(--accent-text)]">
                                  {rec.grnCode}
                                </td>
                                <td className="px-4 font-normal text-[var(--text-primary)]">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(rec.sparePartId)}
                                    className="hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                                  >
                                    {part?.partNumber} — {part?.name}
                                  </button>
                                </td>
                                <td className="px-4 text-[var(--text-primary)]">{rec.supplierName}</td>
                                <td className="px-4 font-mono-tech text-[var(--status-success)] font-semibold tabular-nums">
                                  +{rec.quantityReceived} {part?.unit || 'PCS'}
                                </td>
                                <td className="px-4 font-mono-tech text-[var(--text-primary)] tabular-nums">
                                  ${rec.unitPrice.toLocaleString()}
                                </td>
                                <td className="px-4 font-mono-tech text-[var(--text-secondary)]">
                                  {rec.invoiceNumber}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}

            {subTab === 'alerts' && (
              <>
                {storeLowStockAlerts.length === 0 ? (
                  <EmptyState
                    icon={<AlertTriangle className="w-6 h-6" />}
                    title="All Inventory Healthy"
                    description="Every stocked spare part is currently above its minimum safety threshold."
                  />
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {storeLowStockAlerts.map((al) => {
                        const part = getPart(al.sparePartId);
                        return (
                          <div key={al.id} className="p-4 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tech font-semibold text-[var(--accent-text)]">
                                {part?.partNumber}
                              </span>
                              <StatusBadge tone={al.severity === 'Critical' ? 'critical' : 'warning'}>
                                {al.severity}
                              </StatusBadge>
                            </div>
                            <div className="font-normal text-[var(--text-primary)]">{part?.name}</div>
                            <div className="flex items-center justify-between text-[var(--text-secondary)] font-mono-tech tabular-nums">
                              <span>
                                Qty: <strong className="text-[var(--status-critical)]">{al.currentQty}</strong> / Min{' '}
                                {al.thresholdQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => openModal('receive', al.sparePartId)}
                                className="text-[var(--accent-text)] font-sans font-semibold hover:underline cursor-pointer"
                              >
                                + Restock
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="sticky top-0 bg-[var(--surface-elevated)] border-b border-[var(--border-color)]">
                          <tr className="text-xs font-medium text-[var(--text-secondary)] h-[44px]">
                            <th className="px-4">Spare Part</th>
                            <th className="px-4">Current Qty</th>
                            <th className="px-4">Min Threshold</th>
                            <th className="px-4">Severity</th>
                            <th className="px-4">Alert Status</th>
                            <th className="px-4 text-right">Quick Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-[14px]">
                          {storeLowStockAlerts.map((al) => {
                            const part = getPart(al.sparePartId);
                            return (
                              <tr key={al.id} className="h-[44px] hover:bg-[var(--surface-elevated)] transition-colors">
                                <td className="px-4 font-normal text-[var(--text-primary)]">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(al.sparePartId)}
                                    className="hover:text-[var(--accent-text)] hover:underline cursor-pointer"
                                  >
                                    <span className="font-mono-tech font-semibold text-[var(--accent-text)] mr-2">
                                      {part?.partNumber}
                                    </span>
                                    {part?.name}
                                  </button>
                                </td>
                                <td className="px-4 font-mono-tech font-semibold text-[var(--status-critical)] tabular-nums">
                                  {al.currentQty}
                                </td>
                                <td className="px-4 font-mono-tech text-[var(--text-secondary)] tabular-nums">
                                  {al.thresholdQty}
                                </td>
                                <td className="px-4">
                                  <StatusBadge tone={al.severity === 'Critical' ? 'critical' : 'warning'}>
                                    {al.severity}
                                  </StatusBadge>
                                </td>
                                <td className="px-4 font-mono-tech text-[var(--text-primary)]">
                                  {al.alertStatus}
                                </td>
                                <td className="px-4 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openModal('receive', al.sparePartId)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[36px] cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" aria-hidden="true" />
                                    <span>Receive GRN</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* 2-Step Issue / Receive Modal */}
      <ModalShell
        isOpen={Boolean(modalMode)}
        onClose={() => setModalMode(null)}
        title={
          modalMode === 'issue'
            ? 'Issue Spare Part to Shop Floor'
            : 'Receive Goods (GRN) into MRO Store'
        }
        subtitle={
          modalMode === 'issue'
            ? 'Deducts issued spare quantity from store bin inventory'
            : 'Adds received spares to store bin inventory with invoice record'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <FormStepHeader
            steps={[
              'Part & Quantity',
              modalMode === 'issue' ? 'Technician & Work Order' : 'Supplier & Invoice',
            ]}
            currentStep={formStep}
            onStepClick={(s) => {
              if (s < formStep) {
                setFormError(null);
                setFormStep(s);
              }
            }}
          />

          {formError && (
            <div className="p-3 rounded-[6px] cmms-badge-critical text-xs font-medium">{formError}</div>
          )}

          {formStep === 0 ? (
            modalMode === 'issue' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Issue Code *
                    </label>
                    <input
                      required
                      value={issueForm.issueCode}
                      onChange={(e) => setIssueForm({ ...issueForm, issueCode: e.target.value })}
                      className="cmms-input font-mono-tech"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Quantity to Issue *
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={issueForm.quantityIssued}
                      onChange={(e) =>
                        setIssueForm({ ...issueForm, quantityIssued: Number(e.target.value) })
                      }
                      className="cmms-input font-mono-tech"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Spare Part *
                  </label>
                  {data.spareParts.length === 0 ? (
                    <div className="p-3 rounded-[6px] cmms-badge-warning text-xs">
                      Catalog spare parts inside Asset Management first.
                    </div>
                  ) : (
                    <select
                      value={issueForm.sparePartId}
                      onChange={(e) =>
                        setIssueForm({ ...issueForm, sparePartId: Number(e.target.value) })
                      }
                      className="cmms-input cursor-pointer"
                    >
                      {data.spareParts.map((sp) => {
                        const stock = getStockForPart(sp.id);
                        return (
                          <option key={sp.id} value={sp.id}>
                            {sp.partNumber} — {sp.name} (On hand: {stock?.quantityOnHand ?? 0}{' '}
                            {sp.unit})
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                {isOverIssuing && selectedIssuePartStock && (
                  <div className="p-3 rounded-[6px] cmms-badge-warning text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Warning: Requested quantity ({issueForm.quantityIssued}) exceeds current bin
                      stock ({selectedIssuePartStock.quantityOnHand}).
                    </span>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] text-xs font-semibold min-h-[44px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[44px] cursor-pointer"
                  >
                    Next: Technician &amp; WO
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      GRN Code *
                    </label>
                    <input
                      required
                      value={receiveForm.grnCode}
                      onChange={(e) => setReceiveForm({ ...receiveForm, grnCode: e.target.value })}
                      className="cmms-input font-mono-tech"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Quantity Received *
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={receiveForm.quantityReceived}
                      onChange={(e) =>
                        setReceiveForm({
                          ...receiveForm,
                          quantityReceived: Number(e.target.value),
                        })
                      }
                      className="cmms-input font-mono-tech"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Spare Part *
                  </label>
                  <select
                    value={receiveForm.sparePartId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const p = getPart(pid);
                      setReceiveForm({
                        ...receiveForm,
                        sparePartId: pid,
                        unitPrice: p?.unitCost || receiveForm.unitPrice,
                      });
                    }}
                    className="cmms-input cursor-pointer"
                  >
                    {data.spareParts.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.partNumber} — {sp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Unit Price ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={receiveForm.unitPrice}
                    onChange={(e) =>
                      setReceiveForm({ ...receiveForm, unitPrice: Number(e.target.value) })
                    }
                    className="cmms-input font-mono-tech"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] text-xs font-semibold min-h-[44px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[44px] cursor-pointer"
                  >
                    Next: Supplier &amp; Invoice
                  </button>
                </div>
              </div>
            )
          ) : modalMode === 'issue' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Target Machine
                </label>
                <select
                  value={issueForm.machineId}
                  onChange={(e) => setIssueForm({ ...issueForm, machineId: Number(e.target.value) })}
                  className="cmms-input cursor-pointer"
                >
                  <option value={0}>General Shop Floor / Unlinked</option>
                  {data.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Issued To Technician *
                  </label>
                  <input
                    required
                    value={issueForm.issuedTo}
                    onChange={(e) => setIssueForm({ ...issueForm, issuedTo: e.target.value })}
                    placeholder="e.g. Engr. Mahmud"
                    className="cmms-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Work Order / Ticket Ref *
                  </label>
                  <input
                    required
                    value={issueForm.workOrderRef}
                    onChange={(e) => setIssueForm({ ...issueForm, workOrderRef: e.target.value })}
                    placeholder="e.g. BD-2026-001"
                    className="cmms-input font-mono-tech"
                  />
                </div>
              </div>

              <div className="flex justify-between gap-2 pt-3 border-t border-[var(--border-color)]">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFormStep(0);
                  }}
                  className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] text-xs font-semibold min-h-[44px] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[44px] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Updating Stock...' : 'Confirm Stock Issue'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Supplier Name *
                  </label>
                  <input
                    required
                    value={receiveForm.supplierName}
                    onChange={(e) => setReceiveForm({ ...receiveForm, supplierName: e.target.value })}
                    placeholder="e.g. SKF Authorized Distributor"
                    className="cmms-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Invoice Number *
                  </label>
                  <input
                    required
                    value={receiveForm.invoiceNumber}
                    onChange={(e) =>
                      setReceiveForm({ ...receiveForm, invoiceNumber: e.target.value })
                    }
                    placeholder="e.g. INV-88421"
                    className="cmms-input font-mono-tech"
                  />
                </div>
              </div>

              <div className="flex justify-between gap-2 pt-3 border-t border-[var(--border-color)]">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFormStep(0);
                  }}
                  className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] text-xs font-semibold min-h-[44px] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[44px] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Receiving Stock...' : 'Confirm GRN Receipt'}
                </button>
              </div>
            </div>
          )}
        </form>
      </ModalShell>

      {/* AI OCR Photo Scan & Review Modal */}
      <OcrScannerModal
        isOpen={ocrModalOpen}
        onClose={() => setOcrModalOpen(false)}
        data={data}
        onCreateComponent={onCreateComponent}
        onCreateSparePart={onCreateSparePart}
        authedFetch={authedFetch}
      />
    </div>
  );
};
