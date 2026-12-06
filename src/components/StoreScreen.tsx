import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Camera,
  Cpu,
  MapPin,
  Package,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { NavSectionId, PlantStateData, SpareStockItem } from '../types.ts';
import {
  BreadcrumbBar,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

interface StoreScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number) => void;
  onIssueStock: (payload: any) => Promise<void>;
  onReceiveStock: (payload: any) => Promise<void>;
  onCreateComponent: (payload: any) => Promise<void>;
  onCreateSparePart: (payload: any) => Promise<void>;
  authedFetch?: (url: string, options?: RequestInit) => Promise<Response>;
}

export const StoreScreen: React.FC<StoreScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onOpenMachineFolder,
  onIssueStock,
  onReceiveStock,
  onCreateComponent,
  onCreateSparePart,
  authedFetch,
}) => {
  const [subTab, setSubTab] = useState<'stock' | 'issues' | 'receives' | 'alerts'>('stock');
  const [selectedPartId, setSelectedPartId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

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

  // AI OCR Scan State
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [ocrMachineId, setOcrMachineId] = useState<number>(data.machines[0]?.id || 0);
  const [ocrImageBase64, setOcrImageBase64] = useState<string | null>(null);
  const [ocrMimeType, setOcrMimeType] = useState('image/jpeg');
  const [ocrScanning, setOcrScanning] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrScannedItems, setOcrScannedItems] = useState<
    Array<{
      id: string;
      name: string;
      partNumber: string;
      specification: string;
      category: 'Component' | 'Spare Part';
      quantity: number;
      status: 'pending' | 'approved' | 'rejected';
    }>
  >([]);
  const [savingOcr, setSavingOcr] = useState(false);

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrMimeType(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      setOcrImageBase64(base64);
    };
    reader.readAsDataURL(file);
  };

  const handleRunOcrScan = async () => {
    if (!ocrImageBase64) {
      setOcrError('Please upload or capture a photo first.');
      return;
    }
    setOcrScanning(true);
    setOcrError(null);
    try {
      const fetchFn = authedFetch || window.fetch;
      const res = await fetchFn('/api/ocr-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: ocrImageBase64,
          mimeType: ocrMimeType,
        }),
      });
      const dataJson = await res.json();
      if (!res.ok) {
        throw new Error(dataJson.error || 'Failed to perform OCR scan.');
      }
      const rawItems = Array.isArray(dataJson.items) ? dataJson.items : [];
      const formatted = rawItems.map((item: any, idx: number) => ({
        id: `ocr-${Date.now()}-${idx}`,
        name: String(item.name || 'Extracted Part'),
        partNumber: String(item.partNumber || `PN-${Math.floor(Math.random() * 90000 + 10000)}`),
        specification: String(item.specification || ''),
        category: item.category === 'Component' ? 'Component' : 'Spare Part',
        quantity: Number(item.quantity) || 1,
        status: 'pending' as const,
      }));
      setOcrScannedItems(formatted);
    } catch (err: any) {
      setOcrError(err?.message || 'OCR recognition failed.');
    } finally {
      setOcrScanning(false);
    }
  };

  const handleSaveApprovedOcrItems = async () => {
    const approved = ocrScannedItems.filter((i) => i.status === 'approved');
    if (approved.length === 0) {
      setOcrError('No items approved yet. Click ✓ on items to approve before saving.');
      return;
    }
    setSavingOcr(true);
    setOcrError(null);
    try {
      for (const item of approved) {
        if (item.category === 'Component') {
          await onCreateComponent({
            code: `COMP-${String(Date.now()).slice(-5)}`,
            name: item.name,
            machineId: Number(ocrMachineId) || data.machines[0]?.id || 1,
            category: 'Mechanical',
            specification: item.specification || item.name,
            condition: 'Optimal',
            nameplatePartNumber: item.partNumber,
          });
        } else {
          await onCreateSparePart({
            partNumber: item.partNumber,
            name: item.name,
            machineId: Number(ocrMachineId) || data.machines[0]?.id || 1,
            category: 'Spare Part',
            specification: item.specification || item.name,
            installedQty: item.quantity,
            unit: 'PCS',
            unitCost: 50,
            minStockLevel: 5,
            leadTimeDays: 7,
            lifecycleStatus: 'Active',
          });
        }
      }
      setOcrModalOpen(false);
      setOcrScannedItems([]);
      setOcrImageBase64(null);
    } catch (err: any) {
      setOcrError(err?.message || 'Failed to save approved items to inventory.');
    } finally {
      setSavingOcr(false);
    }
  };

  const getPart = (id: number) => data.spareParts.find((p) => p.id === id);
  const getStockForPart = (partId: number): SpareStockItem | undefined =>
    data.spareStock.find((s) => s.sparePartId === partId);
  const getMachine = (id: number | null) =>
    id ? data.machines.find((m) => m.id === id) : undefined;
  const getMachineCode = (id: number | null) => getMachine(id)?.code || (id ? `MCH-${id}` : 'N/A');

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

  const filteredStock = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return data.spareStock;
    return data.spareStock.filter((st) => {
      const part = getPart(st.sparePartId);
      return (
        st.binLocation.toLowerCase().includes(q) ||
        (part?.partNumber || '').toLowerCase().includes(q) ||
        (part?.name || '').toLowerCase().includes(q) ||
        (part?.category || '').toLowerCase().includes(q)
      );
    });
  }, [data.spareStock, data.spareParts, searchTerm]);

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

  const tabMeta: Record<typeof subTab, string> = {
    stock: 'Spare Stock Bins',
    issues: 'Stock Issues',
    receives: 'Stock Receives (GRN)',
    alerts: 'Low Stock Alerts',
  };

  const breadcrumbSegments = [
    {
      id: 'store',
      label: 'Store & Inventory',
      onClick: selectedPartId ? () => setSelectedPartId(null) : undefined,
    },
    {
      id: `tab-${subTab}`,
      label: tabMeta[subTab],
      onClick: selectedPartId ? () => setSelectedPartId(null) : undefined,
    },
    ...(selectedPart
      ? [{ id: `part-${selectedPart.id}`, label: `${selectedPart.partNumber} · ${selectedPart.name}` }]
      : []),
  ];

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={breadcrumbSegments}
        onBack={
          selectedPartId
            ? () => setSelectedPartId(null)
            : onNavigate
            ? () => onNavigate('dashboard')
            : undefined
        }
        rightSlot={
          <span className="text-[11px] font-mono-tech text-[var(--text-secondary)] tabular-nums">
            {data.spareStock.length} Bins &middot; {data.lowStockAlerts.length} Alert
            {data.lowStockAlerts.length === 1 ? '' : 's'}
          </span>
        }
      />

      <PageHeader
        title={selectedPart ? `${selectedPart.partNumber} — ${selectedPart.name}` : 'Store & Spare Inventory'}
        description={
          selectedPart
            ? 'Part bin location, safety stock thresholds, linked machine, and full issue/GRN ledger.'
            : 'Click any spare stock item to open its part folder, inspect movements, or issue/receive stock.'
        }
        icon={<Boxes className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOcrModalOpen(true);
                setOcrScannedItems([]);
                setOcrImageBase64(null);
                setOcrError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-soft)] hover:opacity-85 text-[var(--accent-text)] text-xs font-semibold min-h-[42px] transition-opacity cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Scan Photo (AI OCR)</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('issue')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[42px] transition-colors cursor-pointer"
            >
              <ArrowUpRight className="w-4 h-4 text-amber-500" />
              <span>Issue Stock</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('receive')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Receive Stock (GRN)</span>
            </button>
          </div>
        }
      />

      {/* Spare Part Detail Folder View */}
      {selectedPart ? (
        <div className="space-y-5">
          {/* Summary KPI & Meta Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Quantity On Hand</div>
              <div className="text-2xl font-bold font-mono-tech text-[var(--text-heading)] mt-1 tabular-nums">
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
              <div className="text-xs font-medium text-[var(--text-secondary)]">Bin & Reorder Point</div>
              <div className="text-lg font-bold font-mono-tech text-[var(--accent-text)] mt-1 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 shrink-0" />
                <span>{selectedPartStock?.binLocation || 'Unassigned'}</span>
              </div>
              <div className="text-xs font-mono-tech text-[var(--text-muted)] mt-1 tabular-nums">
                Min Threshold: {selectedPartStock?.reorderPoint ?? selectedPart.minStockLevel}{' '}
                {selectedPart.unit}
              </div>
            </div>

            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Unit Cost & Lead Time</div>
              <div className="text-2xl font-bold font-mono-tech text-[var(--text-heading)] mt-1 tabular-nums">
                ${selectedPart.unitCost.toLocaleString()}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                {selectedPart.category} &middot; {selectedPart.leadTimeDays}d lead time
              </div>
            </div>

            <div className="cmms-card p-4">
              <div className="text-xs font-medium text-[var(--text-secondary)]">Linked Machine Asset</div>
              {selectedPart.machineId ? (
                <div className="mt-2 space-y-2">
                  <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                    {getMachine(selectedPart.machineId)?.name ||
                      `Machine #${selectedPart.machineId}`}
                  </div>
                  {onOpenMachineFolder && (
                    <button
                      type="button"
                      onClick={() => onOpenMachineFolder(selectedPart.machineId!)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold hover:opacity-85 transition-opacity cursor-pointer"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Open {getMachineCode(selectedPart.machineId)} Folder</span>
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
                <h3 className="text-sm font-bold text-[var(--text-heading)] flex items-center gap-2">
                  <ArrowUpRight className="w-4 h-4 text-amber-500" />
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
                      <span className="font-mono-tech font-bold text-amber-600 dark:text-amber-400 shrink-0 tabular-nums">
                        -{iss.quantityIssued} {selectedPart.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="cmms-card overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-color)] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--text-heading)] flex items-center gap-2">
                  <ArrowDownLeft className="w-4 h-4 text-emerald-500" />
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
                      <span className="font-mono-tech font-bold text-emerald-600 dark:text-emerald-400 shrink-0 tabular-nums">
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
          {/* Sub-tab Switcher & Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="overflow-x-auto no-scrollbar flex items-center gap-2">
              {[
                { id: 'stock', label: 'Spare Stock', count: data.spareStock.length, icon: Package },
                { id: 'issues', label: 'Stock Issues', count: data.stockIssues.length, icon: ArrowUpRight },
                { id: 'receives', label: 'Receives (GRN)', count: data.stockReceives.length, icon: ArrowDownLeft },
                { id: 'alerts', label: 'Low Stock Alerts', count: data.lowStockAlerts.length, icon: AlertTriangle },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = subTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSubTab(tab.id as any)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border min-h-[42px] cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono-tech text-[11px] px-1.5 py-0.5 rounded tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {subTab === 'stock' && (
              <div className="relative w-full lg:w-72">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search part number, name, bin..."
                  className="cmms-input !pl-9 !pr-8 text-xs"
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
            )}
          </div>

          {/* Tab Content */}
          <div className="cmms-card overflow-hidden">
            {subTab === 'stock' && (
              <>
                {filteredStock.length === 0 ? (
                  <EmptyState
                    icon={<Package className="w-6 h-6" />}
                    title={searchTerm ? 'No Matching Spare Parts' : 'No Spare Stock Recorded'}
                    description={
                      searchTerm
                        ? 'Try a different part number, description, or bin code.'
                        : 'Receive stock via GRN or catalog spare parts inside Asset Management.'
                    }
                    actionLabel={!searchTerm ? 'Receive Stock (GRN)' : undefined}
                    onAction={!searchTerm ? () => openModal('receive') : undefined}
                  />
                ) : (
                  <>
                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {filteredStock.map((st) => {
                        const part = getPart(st.sparePartId);
                        const isLow = st.quantityOnHand <= st.reorderPoint;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setSelectedPartId(st.sparePartId)}
                            className="w-full text-left p-4 space-y-2 hover:bg-[var(--bg-secondary)]/40 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tech text-xs font-bold text-[var(--accent-text)]">
                                {part?.partNumber || `SP-${st.sparePartId}`}
                              </span>
                              <StatusBadge tone={isLow ? 'critical' : 'success'}>
                                {isLow ? 'Low Stock' : 'Optimal'}
                              </StatusBadge>
                            </div>
                            <div className="text-sm font-semibold text-[var(--text-primary)]">
                              {part?.name || `Spare Part #${st.sparePartId}`}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
                              <span>Bin: {st.binLocation}</span>
                              <span className="font-bold text-[var(--text-primary)]">
                                On Hand: {st.quantityOnHand} {part?.unit || 'PCS'}
                              </span>
                              <span>Min: {st.reorderPoint}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            <th className="py-3 px-4">Part Number</th>
                            <th className="py-3 px-4">Spare Part Name</th>
                            <th className="py-3 px-4">Bin Location</th>
                            <th className="py-3 px-4">On-Hand Qty</th>
                            <th className="py-3 px-4">Reorder Point</th>
                            <th className="py-3 px-4">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-xs">
                          {filteredStock.map((st) => {
                            const part = getPart(st.sparePartId);
                            const isLow = st.quantityOnHand <= st.reorderPoint;
                            return (
                              <tr
                                key={st.id}
                                onClick={() => setSelectedPartId(st.sparePartId)}
                                className="hover:bg-[var(--bg-secondary)]/50 transition-colors cursor-pointer"
                              >
                                <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                                  {part?.partNumber || `SP-${st.sparePartId}`}
                                </td>
                                <td className="py-3.5 px-4 font-semibold text-[var(--text-primary)]">
                                  {part?.name || `Spare Part #${st.sparePartId}`}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-secondary)]">
                                  {st.binLocation}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--text-primary)] tabular-nums">
                                  {st.quantityOnHand} {part?.unit || 'PCS'}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-secondary)] tabular-nums">
                                  {st.reorderPoint} {part?.unit || 'PCS'}
                                </td>
                                <td className="py-3.5 px-4">
                                  <StatusBadge tone={isLow ? 'critical' : 'success'}>
                                    {isLow ? 'Low Stock' : 'Optimal'}
                                  </StatusBadge>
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
                              <span className="font-mono-tech font-bold text-[var(--accent-text)]">
                                {iss.issueCode}
                              </span>
                              <span className="font-mono-tech font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                                -{iss.quantityIssued} {part?.unit || 'PCS'}
                              </span>
                            </div>
                            <div className="font-semibold text-[var(--text-primary)]">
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
                        <thead>
                          <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            <th className="py-3 px-4">Issue Code</th>
                            <th className="py-3 px-4">Spare Part</th>
                            <th className="py-3 px-4">Target Machine</th>
                            <th className="py-3 px-4">Qty Issued</th>
                            <th className="py-3 px-4">Issued To</th>
                            <th className="py-3 px-4">Work Order Ref</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-xs">
                          {data.stockIssues.map((iss) => {
                            const part = getPart(iss.sparePartId);
                            return (
                              <tr key={iss.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                                <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                                  {iss.issueCode}
                                </td>
                                <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(iss.sparePartId)}
                                    className="hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                                  >
                                    {part?.partNumber} — {part?.name}
                                  </button>
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-secondary)]">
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
                                <td className="py-3.5 px-4 font-mono-tech text-amber-600 dark:text-amber-400 font-bold tabular-nums">
                                  -{iss.quantityIssued} {part?.unit || 'PCS'}
                                </td>
                                <td className="py-3.5 px-4 text-[var(--text-primary)]">{iss.issuedTo}</td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--accent-text)]">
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
                              <span className="font-mono-tech font-bold text-[var(--accent-text)]">
                                {rec.grnCode}
                              </span>
                              <span className="font-mono-tech font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                +{rec.quantityReceived} {part?.unit || 'PCS'}
                              </span>
                            </div>
                            <div className="font-semibold text-[var(--text-primary)]">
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
                        <thead>
                          <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            <th className="py-3 px-4">GRN Code</th>
                            <th className="py-3 px-4">Spare Part</th>
                            <th className="py-3 px-4">Supplier Name</th>
                            <th className="py-3 px-4">Qty Received</th>
                            <th className="py-3 px-4">Unit Price</th>
                            <th className="py-3 px-4">Invoice Number</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-xs">
                          {data.stockReceives.map((rec) => {
                            const part = getPart(rec.sparePartId);
                            return (
                              <tr key={rec.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                                <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                                  {rec.grnCode}
                                </td>
                                <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(rec.sparePartId)}
                                    className="hover:text-[var(--accent-text)] hover:underline text-left cursor-pointer"
                                  >
                                    {part?.partNumber} — {part?.name}
                                  </button>
                                </td>
                                <td className="py-3.5 px-4 text-[var(--text-primary)]">{rec.supplierName}</td>
                                <td className="py-3.5 px-4 font-mono-tech text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                                  +{rec.quantityReceived} {part?.unit || 'PCS'}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-primary)] tabular-nums">
                                  ${rec.unitPrice.toLocaleString()}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-secondary)]">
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
                {data.lowStockAlerts.length === 0 ? (
                  <EmptyState
                    icon={<AlertTriangle className="w-6 h-6" />}
                    title="All Inventory Healthy"
                    description="Every stocked spare part is currently above its minimum safety threshold."
                  />
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-[var(--border-color)]">
                      {data.lowStockAlerts.map((al) => {
                        const part = getPart(al.sparePartId);
                        return (
                          <div key={al.id} className="p-4 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono-tech font-bold text-[var(--accent-text)]">
                                {part?.partNumber}
                              </span>
                              <StatusBadge tone={al.severity === 'Critical' ? 'critical' : 'warning'}>
                                {al.severity}
                              </StatusBadge>
                            </div>
                            <div className="font-semibold text-[var(--text-primary)]">{part?.name}</div>
                            <div className="flex items-center justify-between text-[var(--text-secondary)] font-mono-tech tabular-nums">
                              <span>
                                Qty: <strong className="text-red-500">{al.currentQty}</strong> / Min{' '}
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
                        <thead>
                          <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                            <th className="py-3 px-4">Spare Part</th>
                            <th className="py-3 px-4">Current Qty</th>
                            <th className="py-3 px-4">Min Threshold</th>
                            <th className="py-3 px-4">Severity</th>
                            <th className="py-3 px-4">Alert Status</th>
                            <th className="py-3 px-4 text-right">Quick Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-color)] text-xs">
                          {data.lowStockAlerts.map((al) => {
                            const part = getPart(al.sparePartId);
                            return (
                              <tr key={al.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                                <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedPartId(al.sparePartId)}
                                    className="hover:text-[var(--accent-text)] hover:underline cursor-pointer"
                                  >
                                    <span className="font-mono-tech font-bold text-[var(--accent-text)] mr-2">
                                      {part?.partNumber}
                                    </span>
                                    {part?.name}
                                  </button>
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech font-bold text-red-500 tabular-nums">
                                  {al.currentQty}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-secondary)] tabular-nums">
                                  {al.thresholdQty}
                                </td>
                                <td className="py-3.5 px-4">
                                  <StatusBadge tone={al.severity === 'Critical' ? 'critical' : 'warning'}>
                                    {al.severity}
                                  </StatusBadge>
                                </td>
                                <td className="py-3.5 px-4 font-mono-tech text-[var(--text-primary)]">
                                  {al.alertStatus}
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <button
                                    type="button"
                                    onClick={() => openModal('receive', al.sparePartId)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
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
            <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{formError}</div>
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
                    <div className="p-3 rounded-lg cmms-badge-warning text-xs">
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
                  <div className="p-3 rounded-lg cmms-badge-warning text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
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
                    className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] cursor-pointer"
                  >
                    Next: Technician & WO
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
                    className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] cursor-pointer"
                  >
                    Next: Supplier & Invoice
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
                  className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer"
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
                  className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Receiving Stock...' : 'Confirm GRN Receipt'}
                </button>
              </div>
            </div>
          )}
        </form>
      </ModalShell>

      {/* AI OCR Photo Scan & Review Modal */}
      <ModalShell
        isOpen={ocrModalOpen}
        onClose={() => setOcrModalOpen(false)}
        title="AI OCR Photo Scanner & Serial Inventory Review"
        subtitle="Scan equipment nameplates or parts lists, associate with a Machine/Engine, and approve items serially"
      >
        <div className="space-y-4 max-h-[80vh] overflow-y-auto pr-1">
          {ocrError && (
            <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{ocrError}</div>
          )}

          {/* Machine & Photo Input Section */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-color)]">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Target Machine / Engine *
              </label>
              <select
                value={ocrMachineId}
                onChange={(e) => setOcrMachineId(Number(e.target.value))}
                className="cmms-input cursor-pointer text-xs"
              >
                {data.machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name} ({m.assetType || 'Machine'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Upload or Capture Photo *
              </label>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageFileChange}
                className="text-xs text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-color)] file:text-white hover:file:opacity-90 cursor-pointer"
              />
            </div>
          </div>

          {ocrImageBase64 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">Photo Preview</div>
              <div className="relative h-36 rounded-xl overflow-hidden border border-[var(--border-color)] bg-black/5 flex items-center justify-center">
                <img
                  src={`data:${ocrMimeType};base64,${ocrImageBase64}`}
                  alt="OCR Scan preview"
                  className="max-h-full object-contain"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={ocrScanning}
                  onClick={handleRunOcrScan}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Cpu className="w-4 h-4" />
                  <span>{ocrScanning ? 'Scanning with Gemini OCR...' : 'Run AI OCR Scan'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Horizontal Serial Review Strip */}
          {ocrScannedItems.length > 0 && (
            <div className="space-y-3 pt-3 border-t border-[var(--border-color)]">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-[var(--text-heading)]">
                    Scanned Items Serial Review ({ocrScannedItems.length})
                  </h4>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Scroll horizontally to inspect items one by one. Select Component or Spare Part and click ✓ or ❌.
                  </p>
                </div>
                <div className="text-xs font-mono-tech text-[var(--accent-text)] font-bold">
                  Approved: {ocrScannedItems.filter((i) => i.status === 'approved').length} / {ocrScannedItems.length}
                </div>
              </div>

              {/* Horizontal Scroll Strip */}
              <div className="flex overflow-x-auto gap-4 py-3 px-1 snap-x no-scrollbar">
                {ocrScannedItems.map((item, idx) => {
                  const isApproved = item.status === 'approved';
                  const isRejected = item.status === 'rejected';
                  return (
                    <div
                      key={item.id}
                      className={`w-72 shrink-0 snap-center rounded-xl p-4 border transition-all space-y-3 ${
                        isApproved
                          ? 'bg-emerald-500/10 border-emerald-500/40 dark:bg-emerald-500/10 dark:border-emerald-500/40'
                          : isRejected
                          ? 'bg-red-500/10 border-red-500/40 dark:bg-red-500/10 dark:border-red-500/40'
                          : 'bg-[var(--bg-surface)] border-[var(--border-color)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono-tech font-bold text-[var(--text-muted)]">
                          Item #{String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setOcrScannedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, status: isApproved ? 'pending' : 'approved' } : it))
                              )
                            }
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              isApproved
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-emerald-600'
                            }`}
                            title="Approve (✓)"
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setOcrScannedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, status: isRejected ? 'pending' : 'rejected' } : it))
                              )
                            }
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              isRejected
                                ? 'bg-red-600 text-white border-red-600'
                                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-red-600'
                            }`}
                            title="Reject (❌)"
                          >
                            ❌
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-[var(--text-secondary)] mb-1">
                          Item Name
                        </label>
                        <input
                          value={item.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOcrScannedItems((prev) =>
                              prev.map((it) => (it.id === item.id ? { ...it, name: val } : it))
                            );
                          }}
                          className="cmms-input text-xs py-1.5 px-2.5"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-[var(--text-secondary)] mb-1">
                            Part / Serial #
                          </label>
                          <input
                            value={item.partNumber}
                            onChange={(e) => {
                              const val = e.target.value;
                              setOcrScannedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, partNumber: val } : it))
                              );
                            }}
                            className="cmms-input font-mono-tech text-xs py-1.5 px-2.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[var(--text-secondary)] mb-1">
                            Quantity
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 1;
                              setOcrScannedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, quantity: val } : it))
                              );
                            }}
                            className="cmms-input font-mono-tech text-xs py-1.5 px-2.5"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-[var(--text-secondary)] mb-1">
                          Classification [ Component or Spare Part ]
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setOcrScannedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, category: 'Component' } : it))
                              )
                            }
                            className={`py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              item.category === 'Component'
                                ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
                                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                            }`}
                          >
                            Component
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setOcrScannedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, category: 'Spare Part' } : it))
                              )
                            }
                            className={`py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              item.category === 'Spare Part'
                                ? 'bg-[var(--accent-color)] text-white border-[var(--accent-color)]'
                                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                            }`}
                          >
                            Spare Part
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setOcrModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingOcr || ocrScannedItems.filter((i) => i.status === 'approved').length === 0}
                  onClick={handleSaveApprovedOcrItems}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[42px] flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>{savingOcr ? 'Saving to Inventory...' : `Save Approved (${ocrScannedItems.filter((i) => i.status === 'approved').length}) to Inventory`}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </ModalShell>
    </div>
  );
};
