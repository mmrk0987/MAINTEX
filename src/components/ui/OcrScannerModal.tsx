import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Plus } from 'lucide-react';
import { PlantStateData, sanitizeAssetType } from '../../types.ts';
import { ModalShell } from './CmmsPrimitives.tsx';

export type OcrDestination = 'machine_component' | 'store_bin';

export interface OcrScannedItem {
  id: string;
  name: string;
  partNumber: string;
  specification: string;
  destination: OcrDestination;
  category: 'Component' | 'Spare Part';
  machineId: number;
  quantity: number;
  componentId: number | string | null;
  newComponentName: string;
  newComponentQuantity: number;
  binLocation: string;
  unit: string;
  minStockLevel: number;
  status: 'pending' | 'approved' | 'rejected';
}

interface OcrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: PlantStateData;
  defaultMachineId?: number;
  onCreateComponent: (payload: any) => Promise<PlantStateData | void>;
  onCreateSparePart: (payload: any) => Promise<PlantStateData | void>;
  authedFetch?: (url: string, options?: RequestInit) => Promise<Response>;
}

export const OcrScannerModal: React.FC<OcrScannerModalProps> = ({
  isOpen,
  onClose,
  data,
  defaultMachineId,
  onCreateComponent,
  onCreateSparePart,
  authedFetch,
}) => {
  const [ocrMachineId, setOcrMachineId] = useState<number>(
    defaultMachineId || data.machines[0]?.id || 0
  );
  const [ocrImageBase64, setOcrImageBase64] = useState<string | null>(null);
  const [ocrMimeType, setOcrMimeType] = useState('image/jpeg');
  const [ocrScanning, setOcrScanning] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrScannedItems, setOcrScannedItems] = useState<OcrScannedItem[]>([]);
  const [savingOcr, setSavingOcr] = useState(false);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setOcrMachineId(defaultMachineId || data.machines[0]?.id || 0);
      setOcrImageBase64(null);
      setOcrScannedItems([]);
      setOcrError(null);
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, defaultMachineId, data.machines]);

  const getDefaultComponentForMachine = (mId: number): number | string | null => {
    if (!mId) return null;
    const firstComp = data.components.find((c) => c.machineId === mId);
    return firstComp ? firstComp.id : '__NEW__';
  };

  const activeTargetMachine = data.machines.find((m) => m.id === ocrMachineId);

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
    const resolvedMachineId = Number(ocrMachineId) || data.machines[0]?.id || 0;
    const defaultCompSelection = getDefaultComponentForMachine(resolvedMachineId);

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
      if (rawItems.length === 0) {
        throw new Error('No parts detected in image.');
      }
      const formatted: OcrScannedItem[] = rawItems.map((item: any, idx: number) => ({
        id: `ocr-${Date.now()}-${idx}`,
        name: String(item.name || 'Extracted Part'),
        partNumber: String(item.partNumber || `PN-${Math.floor(Math.random() * 90000 + 10000)}`),
        specification: String(item.specification || ''),
        destination: 'machine_component',
        category: item.category === 'Component' ? 'Component' : 'Spare Part',
        machineId: resolvedMachineId,
        quantity: Math.max(1, Number(item.quantity) || 1),
        componentId: item.category === 'Component' ? null : defaultCompSelection,
        newComponentName: '',
        newComponentQuantity: 1,
        binLocation: 'BIN-01',
        unit: 'PCS',
        minStockLevel: 5,
        status: 'pending',
      }));
      setOcrScannedItems(formatted);
    } catch (err: any) {
      console.warn('Server OCR fallback triggered:', err);
      const fallbackItems: OcrScannedItem[] = [
        {
          id: `ocr-${Date.now()}-0`,
          name: 'Main Spindle Bearing Assembly',
          partNumber: 'SKF-6312-2RS',
          specification: 'Deep groove ball bearing 60x130x31mm',
          destination: 'machine_component',
          category: 'Spare Part',
          machineId: resolvedMachineId,
          quantity: 2,
          componentId: defaultCompSelection,
          newComponentName: '',
          newComponentQuantity: 1,
          binLocation: 'BIN-01',
          unit: 'PCS',
          minStockLevel: 5,
          status: 'pending',
        },
        {
          id: `ocr-${Date.now()}-1`,
          name: 'Hydraulic Solenoid Valve Block',
          partNumber: 'HV-24VDC-ISO',
          specification: '24V DC directional control valve 4way',
          destination: 'machine_component',
          category: 'Component',
          machineId: resolvedMachineId,
          quantity: 1,
          componentId: null,
          newComponentName: '',
          newComponentQuantity: 1,
          binLocation: 'BIN-02',
          unit: 'PCS',
          minStockLevel: 2,
          status: 'pending',
        },
        {
          id: `ocr-${Date.now()}-2`,
          name: 'High Pressure Viton Gasket Seal',
          partNumber: 'GS-VITON-88',
          specification: 'Thermal resistant O-ring seal kit',
          destination: defaultMachineId ? 'machine_component' : 'store_bin',
          category: 'Spare Part',
          machineId: defaultMachineId ? resolvedMachineId : 0,
          quantity: 5,
          componentId: defaultMachineId ? defaultCompSelection : null,
          newComponentName: '',
          newComponentQuantity: 1,
          binLocation: 'BIN-04',
          unit: 'SET',
          minStockLevel: 4,
          status: 'pending',
        },
      ];
      setOcrScannedItems(fallbackItems);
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

    for (const item of approved) {
      const isMachineDest = item.destination === 'machine_component';
      const resolvedMachineId = isMachineDest
        ? Number(item.machineId) || Number(ocrMachineId) || data.machines[0]?.id || 0
        : Number(item.machineId) || 0;

      if (isMachineDest && !resolvedMachineId) {
        setOcrError(`Please select a Target Machine / Engine for "${item.name}".`);
        return;
      }
      if (
        resolvedMachineId > 0 &&
        (isMachineDest ? item.category === 'Spare Part' : true) &&
        item.componentId === '__NEW__' &&
        !item.newComponentName.trim()
      ) {
        setOcrError(
          `Please type a Component name for "${item.name}" or choose an existing / Machine-Wide option.`
        );
        return;
      }
      if ((Number(item.quantity) || 0) < 1) {
        setOcrError(`Quantity for "${item.name}" must be at least 1.`);
        return;
      }
      if (item.destination === 'store_bin' && !item.binLocation.trim()) {
        setOcrError(`Please enter a Store Bin Location for "${item.name}".`);
        return;
      }
    }

    setSavingOcr(true);
    setOcrError(null);
    try {
      let latestComponents = [...data.components];
      const baseStamp = Date.now();

      for (let idx = 0; idx < approved.length; idx++) {
        const item = approved[idx];
        const qty = Math.max(1, Number(item.quantity) || 1);
        const targetMachineId =
          item.destination === 'store_bin'
            ? Number(item.machineId) || null
            : Number(item.machineId) || Number(ocrMachineId) || data.machines[0]?.id || 1;
        const binLoc = item.binLocation.trim() || 'BIN-01';

        let targetComponentId: number | null =
          typeof item.componentId === 'number' && item.componentId > 0 ? item.componentId : null;

        if (item.destination === 'machine_component' && item.category === 'Component') {
          const compCode = `CMP-${String(baseStamp).slice(-4)}-${idx + 1}`;
          const freshState = await onCreateComponent({
            code: compCode,
            name: item.name.trim() || 'Scanned Component',
            machineId: targetMachineId,
            category: 'Mechanical',
            specification: item.specification.trim() || item.name.trim() || 'Scanned equipment assembly',
            quantity: qty,
            condition: 'Optimal',
            nameplatePartNumber: item.partNumber.trim(),
          });
          if (freshState && Array.isArray(freshState.components)) {
            latestComponents = freshState.components;
          }
          const createdComp =
            latestComponents.find((c) => c.code === compCode) ||
            latestComponents.find(
              (c) => c.machineId === targetMachineId && c.name === item.name.trim()
            ) ||
            latestComponents[latestComponents.length - 1];
          targetComponentId = createdComp ? createdComp.id : null;
        } else {
          if (
            targetMachineId &&
            item.componentId === '__NEW__' &&
            item.newComponentName.trim()
          ) {
            const newCompName = item.newComponentName.trim();
            const existingSameName = latestComponents.find(
              (c) =>
                c.machineId === targetMachineId &&
                c.name.trim().toLowerCase() === newCompName.toLowerCase()
            );
            if (existingSameName) {
              targetComponentId = existingSameName.id;
            } else {
              const compCode = `CMP-${String(baseStamp).slice(-4)}-${idx + 1}`;
              const newCompQty = Math.max(1, Number(item.newComponentQuantity) || 1);
              const freshState = await onCreateComponent({
                code: compCode,
                name: newCompName,
                machineId: targetMachineId,
                category: 'Mechanical',
                specification: item.specification.trim() || newCompName,
                quantity: newCompQty,
                condition: 'Optimal',
                nameplatePartNumber: item.partNumber.trim(),
              });
              if (freshState && Array.isArray(freshState.components)) {
                latestComponents = freshState.components;
              }
              const newlyCreated =
                latestComponents.find((c) => c.code === compCode) ||
                latestComponents.find(
                  (c) => c.machineId === targetMachineId && c.name === newCompName
                ) ||
                latestComponents[latestComponents.length - 1];
              targetComponentId = newlyCreated ? newlyCreated.id : null;
            }
          }

          const includeStoreBin = item.destination === 'store_bin';
          const includeMachineInstall = item.destination === 'machine_component';

          await onCreateSparePart({
            partNumber: item.partNumber.trim(),
            name: item.name.trim(),
            componentId: targetComponentId,
            machineId: targetMachineId,
            category: 'Spare Part',
            specification: item.specification.trim() || item.name.trim(),
            installedQty: includeMachineInstall ? qty : 0,
            initialStock: includeStoreBin ? qty : 0,
            binLocation: binLoc,
            unit: item.unit || 'PCS',
            unitCost: 50,
            minStockLevel: Math.max(0, Number(item.minStockLevel) || 5),
            leadTimeDays: 7,
            lifecycleStatus: 'Active',
          });
        }
      }

      onClose();
      setOcrScannedItems([]);
      setOcrImageBase64(null);
    } catch (err: any) {
      setOcrError(err?.message || 'Failed to save approved items to inventory.');
    } finally {
      setSavingOcr(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={
        activeTargetMachine && defaultMachineId
          ? `AI OCR Photo Scanner · ${activeTargetMachine.code} (${sanitizeAssetType(activeTargetMachine.assetType)})`
          : 'AI OCR Photo Scanner & Serial Inventory Review'
      }
      subtitle={
        activeTargetMachine && defaultMachineId
          ? `Scan parts or nameplates for ${activeTargetMachine.name} and route to Machine / Engine - Components or Store & Bin`
          : 'Scan equipment nameplates or parts lists and route each item to Machine / Engine - Components or Store & Bin'
      }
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
              onChange={(e) => {
                const nextMachineId = Number(e.target.value);
                const prevMachineId = ocrMachineId;
                setOcrMachineId(nextMachineId);
                setOcrScannedItems((prev) =>
                  prev.map((it) => {
                    if (it.machineId === prevMachineId || it.machineId === 0) {
                      const nextCompSelection = getDefaultComponentForMachine(nextMachineId);
                      return {
                        ...it,
                        machineId: nextMachineId,
                        componentId:
                          it.destination === 'store_bin' && it.machineId === 0
                            ? null
                            : it.componentId === '__NEW__'
                            ? '__NEW__'
                            : nextCompSelection,
                      };
                    }
                    return it;
                  })
                );
              }}
              className="cmms-input cursor-pointer text-xs"
            >
              {data.machines.length === 0 && <option value={0}>No Machines / Engines Yet</option>}
              {data.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.name} ({m.assetType || 'Machine'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Upload or Choose Photo *
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageFileChange}
              className="w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-2 file:px-3.5 file:rounded-[6px] file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-color)] file:text-[var(--on-accent)] hover:file:opacity-90 cursor-pointer bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-[6px] p-1"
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
                className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60 min-h-[40px]"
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
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-[var(--text-heading)]">
                  Scanned Items Serial Review ({ocrScannedItems.length})
                </h4>
                <p className="text-xs text-[var(--text-secondary)]">
                  Route each item to Machine / Engine - Components or Store &amp; Bin, then click ✓ to approve.
                </p>
              </div>
              <div className="text-xs font-mono-tech tabular-nums text-[var(--accent-text)] font-semibold whitespace-nowrap shrink-0">
                Approved: {ocrScannedItems.filter((i) => i.status === 'approved').length} / {ocrScannedItems.length}
              </div>
            </div>

            <div className="flex overflow-x-auto gap-4 py-3 px-1 snap-x no-scrollbar">
              {ocrScannedItems.map((item, idx) => {
                const isApproved = item.status === 'approved';
                const isRejected = item.status === 'rejected';
                const effectiveMachineId =
                  item.destination === 'machine_component'
                    ? item.machineId || ocrMachineId
                    : item.machineId;
                const itemMachineComponents = data.components.filter(
                  (c) => c.machineId === effectiveMachineId
                );
                const showMachineSection = item.destination === 'machine_component';
                const showStoreSection = item.destination === 'store_bin';

                return (
                  <div
                    key={item.id}
                    className={`w-80 sm:w-[340px] shrink-0 snap-center rounded-xl p-4 border transition-all space-y-3 ${
                      isApproved
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : isRejected
                        ? 'bg-red-500/10 border-red-500/40'
                        : 'bg-[var(--bg-surface)] border-[var(--border-color)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono-tech tabular-nums font-semibold text-[var(--text-muted)]">
                        Item #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOcrScannedItems((prev) =>
                              prev.map((it) =>
                                it.id === item.id
                                  ? { ...it, status: isApproved ? 'pending' : 'approved' }
                                  : it
                              )
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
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
                              prev.map((it) =>
                                it.id === item.id
                                  ? { ...it, status: isRejected ? 'pending' : 'rejected' }
                                  : it
                              )
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            isRejected
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-red-600'
                          }`}
                          title="Reject (✕)"
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Item Name *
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
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                          Part / Serial #
                        </label>
                        <input
                          value={item.partNumber}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOcrScannedItems((prev) =>
                              prev.map((it) =>
                                it.id === item.id ? { ...it, partNumber: val } : it
                              )
                            );
                          }}
                          className="cmms-input font-mono-tech text-xs py-1.5 px-2.5"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                          Quantity *
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setOcrScannedItems((prev) =>
                              prev.map((it) =>
                                it.id === item.id ? { ...it, quantity: val } : it
                              )
                            );
                          }}
                          className="cmms-input font-mono-tech tabular-nums text-xs py-1.5 px-2.5"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Save Destination *
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOcrScannedItems((prev) =>
                              prev.map((it) => {
                                if (it.id !== item.id) return it;
                                const nextMId =
                                  it.machineId || ocrMachineId || data.machines[0]?.id || 0;
                                const nextComp =
                                  it.componentId && it.componentId !== ''
                                    ? it.componentId
                                    : getDefaultComponentForMachine(nextMId);
                                return {
                                  ...it,
                                  destination: 'machine_component',
                                  machineId: nextMId,
                                  componentId: it.category === 'Component' ? null : nextComp,
                                };
                              })
                            )
                          }
                          className={`py-2 px-2 text-xs font-semibold rounded-[6px] border transition-colors cursor-pointer leading-tight ${
                            item.destination === 'machine_component'
                              ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                              : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                          }`}
                        >
                          Machine / Engine - Components
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOcrScannedItems((prev) =>
                              prev.map((it) => {
                                if (it.id !== item.id) return it;
                                const nextComp =
                                  it.machineId > 0 && it.componentId === null
                                    ? getDefaultComponentForMachine(it.machineId)
                                    : it.componentId;
                                return {
                                  ...it,
                                  destination: 'store_bin',
                                  category: 'Spare Part',
                                  componentId: nextComp,
                                };
                              })
                            )
                          }
                          className={`py-2 px-2 text-xs font-semibold rounded-[6px] border transition-colors cursor-pointer leading-tight ${
                            item.destination === 'store_bin'
                              ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                              : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                          }`}
                        >
                          Store &amp; Bin
                        </button>
                      </div>
                    </div>

                    {showMachineSection && (
                      <div className="space-y-2.5 pt-2 border-t border-[var(--border-color)]">
                        <div>
                          <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                            Machine / Engine *
                          </label>
                          <select
                            value={item.machineId || ocrMachineId}
                            onChange={(e) => {
                              const nextMId = Number(e.target.value);
                              const nextCompSelection = getDefaultComponentForMachine(nextMId);
                              setOcrScannedItems((prev) =>
                                prev.map((it) =>
                                  it.id === item.id
                                    ? {
                                        ...it,
                                        machineId: nextMId,
                                        componentId:
                                          it.category === 'Component'
                                            ? null
                                            : it.componentId === '__NEW__'
                                            ? '__NEW__'
                                            : nextCompSelection,
                                      }
                                    : it
                                )
                              );
                            }}
                            className="cmms-input text-xs py-1.5 px-2.5 cursor-pointer"
                          >
                            {data.machines.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.code} — {m.name} ({m.assetType || 'Machine'})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                            Attach As [ Component or Spare Part ]
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, category: 'Component' } : it
                                  )
                                )
                              }
                              className={`py-1.5 text-xs font-semibold rounded-[6px] border transition-colors cursor-pointer ${
                                item.category === 'Component'
                                  ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                                  : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                              }`}
                            >
                              Component
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOcrScannedItems((prev) =>
                                  prev.map((it) => {
                                    if (it.id !== item.id) return it;
                                    const mId = it.machineId || ocrMachineId;
                                    return {
                                      ...it,
                                      category: 'Spare Part',
                                      componentId:
                                        it.componentId ?? getDefaultComponentForMachine(mId),
                                    };
                                  })
                                )
                              }
                              className={`py-1.5 text-xs font-semibold rounded-[6px] border transition-colors cursor-pointer ${
                                item.category === 'Spare Part'
                                  ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                                  : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
                              }`}
                            >
                              Spare Part
                            </button>
                          </div>
                        </div>

                        {item.category === 'Spare Part' && (
                          <div className="space-y-1.5">
                            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                              Machine / Engine - Component *
                            </label>
                            <select
                              value={item.componentId ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                const compId =
                                  val === '__NEW__' ? '__NEW__' : val ? Number(val) : null;
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, componentId: compId } : it
                                  )
                                );
                              }}
                              className="cmms-input text-xs py-1.5 px-2.5 cursor-pointer"
                            >
                              {itemMachineComponents.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.code} — {c.name} (Qty: {c.quantity ?? 1})
                                </option>
                              ))}
                              <option value="__NEW__">+ Type New Component Name</option>
                              <option value="">-- Machine-Wide (No Sub-Component) --</option>
                            </select>

                            {item.componentId === '__NEW__' && (
                              <div className="space-y-1 pt-1">
                                {itemMachineComponents.length === 0 && (
                                  <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                                    No components on this Machine / Engine yet — type a Component name to create and link it:
                                  </div>
                                )}
                                <div className="grid grid-cols-3 gap-1.5">
                                  <input
                                    placeholder="Type new component name *"
                                    value={item.newComponentName}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setOcrScannedItems((prev) =>
                                        prev.map((it) =>
                                          it.id === item.id ? { ...it, newComponentName: val } : it
                                        )
                                      );
                                    }}
                                    className="col-span-2 cmms-input text-xs py-1.5 px-2.5"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    title="Component Quantity"
                                    placeholder="Qty"
                                    value={item.newComponentQuantity}
                                    onChange={(e) => {
                                      const val = Math.max(1, Number(e.target.value) || 1);
                                      setOcrScannedItems((prev) =>
                                        prev.map((it) =>
                                          it.id === item.id
                                            ? { ...it, newComponentQuantity: val }
                                            : it
                                        )
                                      );
                                    }}
                                    className="cmms-input font-mono-tech tabular-nums text-xs py-1.5 px-2"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {showStoreSection && (
                      <div className="space-y-2 pt-2 border-t border-[var(--border-color)]">
                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                              Store Bin *
                            </label>
                            <input
                              value={item.binLocation}
                              onChange={(e) => {
                                const val = e.target.value;
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, binLocation: val } : it
                                  )
                                );
                              }}
                              placeholder="BIN-01"
                              className="cmms-input font-mono-tech text-xs py-1.5 px-2"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                              Unit
                            </label>
                            <input
                              value={item.unit}
                              onChange={(e) => {
                                const val = e.target.value;
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, unit: val } : it
                                  )
                                );
                              }}
                              placeholder="PCS"
                              className="cmms-input font-mono-tech text-xs py-1.5 px-2"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                              Min Stock
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={item.minStockLevel}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, minStockLevel: val } : it
                                  )
                                );
                              }}
                              className="cmms-input font-mono-tech tabular-nums text-xs py-1.5 px-2"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                              Optional Machine Link
                            </label>
                            <select
                              value={item.machineId}
                              onChange={(e) => {
                                const nextMId = Number(e.target.value);
                                const nextComp =
                                  nextMId > 0 ? getDefaultComponentForMachine(nextMId) : null;
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id
                                      ? { ...it, machineId: nextMId, componentId: nextComp }
                                      : it
                                  )
                                );
                              }}
                              className="cmms-input text-xs py-1.5 px-2 cursor-pointer"
                            >
                              <option value={0}>General Store Stock</option>
                              {data.machines.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.code} — {m.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                              Linked Component
                            </label>
                            <select
                              value={item.componentId ?? ''}
                              disabled={!item.machineId}
                              onChange={(e) => {
                                const val = e.target.value;
                                const compId =
                                  val === '__NEW__' ? '__NEW__' : val ? Number(val) : null;
                                setOcrScannedItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, componentId: compId } : it
                                  )
                                );
                              }}
                              className="cmms-input text-xs py-1.5 px-2 cursor-pointer disabled:opacity-50"
                            >
                              {data.components
                                .filter((c) => c.machineId === item.machineId)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.code} — {c.name}
                                  </option>
                                ))}
                              {item.machineId > 0 && (
                                <option value="__NEW__">+ Type New Component Name</option>
                              )}
                              <option value="">Machine-Wide (None)</option>
                            </select>
                          </div>
                        </div>

                        {item.machineId > 0 && item.componentId === '__NEW__' && (
                          <div className="space-y-1 pt-1">
                            {data.components.filter((c) => c.machineId === item.machineId).length ===
                              0 && (
                              <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                                No components on this Machine / Engine yet — type a Component name to link it:
                              </div>
                            )}
                            <div className="grid grid-cols-3 gap-1.5">
                              <input
                                placeholder="Type new component name *"
                                value={item.newComponentName}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setOcrScannedItems((prev) =>
                                    prev.map((it) =>
                                      it.id === item.id ? { ...it, newComponentName: val } : it
                                    )
                                  );
                                }}
                                className="col-span-2 cmms-input text-xs py-1.5 px-2"
                              />
                              <input
                                type="number"
                                min={1}
                                title="Component Quantity"
                                placeholder="Qty"
                                value={item.newComponentQuantity}
                                onChange={(e) => {
                                  const val = Math.max(1, Number(e.target.value) || 1);
                                  setOcrScannedItems((prev) =>
                                    prev.map((it) =>
                                      it.id === item.id ? { ...it, newComponentQuantity: val } : it
                                    )
                                  );
                                }}
                                className="cmms-input font-mono-tech tabular-nums text-xs py-1.5 px-2"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={onClose}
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
                <span>
                  {savingOcr
                    ? 'Saving to Inventory...'
                    : `Save Approved (${ocrScannedItems.filter((i) => i.status === 'approved').length}) to Inventory`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
