import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  Plus,
  ShoppingCart,
  XCircle,
} from 'lucide-react';
import { NavSectionId, PlantStateData, RequisitionItem } from '../types.ts';
import {
  BreadcrumbBar,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

interface ProcurementScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onCreateRequisition: (payload: any) => Promise<void>;
  onApproveRequisition: (payload: any) => Promise<void>;
}

export const ProcurementScreen: React.FC<ProcurementScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onCreateRequisition,
  onApproveRequisition,
}) => {
  const [subTab, setSubTab] = useState<'requisitions' | 'approvals' | 'purchases'>('requisitions');

  // Create Requisition Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [reqForm, setReqForm] = useState({
    reqNumber: `PR-${new Date().getFullYear()}-${String(data.requisitions.length + 1).padStart(3, '0')}`,
    sparePartId: data.spareParts[0]?.id || 0,
    itemDescription: data.spareParts[0]?.name || '',
    requestedQty: 1,
    estimatedTotalCost: data.spareParts[0]?.unitCost || 0,
    departmentId: data.departments[0]?.id || 0,
    urgency: 'High',
  });

  // Review & Approve / Reject Modal
  const [reviewingReq, setReviewingReq] = useState<RequisitionItem | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'Approved' | 'Rejected'>('Approved');
  const [reviewVendor, setReviewVendor] = useState('Authorized OEM Industrial Vendor');
  const [reviewComments, setReviewComments] = useState('Approved for immediate PO dispatch');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);

  const openCreateModal = () => {
    const firstPart = data.spareParts[0];
    setReqForm({
      reqNumber: `PR-${new Date().getFullYear()}-${String(data.requisitions.length + 1).padStart(3, '0')}`,
      sparePartId: firstPart?.id || 0,
      itemDescription: firstPart ? `${firstPart.partNumber} — ${firstPart.name}` : '',
      requestedQty: 1,
      estimatedTotalCost: firstPart?.unitCost || 0,
      departmentId: data.departments[0]?.id || 0,
      urgency: 'High',
    });
    setFormStep(0);
    setFormError(null);
    setShowCreateModal(true);
  };

  const openReviewModal = (req: RequisitionItem) => {
    setReviewingReq(req);
    setReviewDecision('Approved');
    setReviewVendor('Authorized OEM Industrial Vendor');
    setReviewComments('Approved & PO dispatched to supplier');
    setReviewError(null);
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingReq) return;
    if (reviewDecision === 'Approved' && !reviewVendor.trim()) {
      setReviewError('Please enter a supplier / vendor name to issue the Purchase Order.');
      return;
    }
    if (!reviewComments.trim()) {
      setReviewError('Please add approval or rejection remarks.');
      return;
    }
    setReviewError(null);
    setReviewBusy(true);
    try {
      await onApproveRequisition({
        requisitionId: reviewingReq.id,
        decision: reviewDecision,
        comments: reviewComments.trim(),
        vendorName: reviewDecision === 'Approved' ? reviewVendor.trim() : '',
      });
      setReviewingReq(null);
    } catch (err: any) {
      setReviewError(err?.message || 'Failed to record approval decision.');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleNextCreateStep = () => {
    setFormError(null);
    if (!reqForm.reqNumber.trim()) {
      setFormError('PR Number is required.');
      return;
    }
    if (!reqForm.itemDescription.trim()) {
      setFormError('Item description is required.');
      return;
    }
    setFormStep(1);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (Number(reqForm.requestedQty) <= 0) {
      setFormError('Requested quantity must be at least 1.');
      return;
    }
    if (Number(reqForm.estimatedTotalCost) <= 0) {
      setFormError('Estimated total cost must be greater than 0.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateRequisition({
        ...reqForm,
        reqNumber: reqForm.reqNumber.trim(),
        itemDescription: reqForm.itemDescription.trim(),
        sparePartId: Number(reqForm.sparePartId) || null,
        requestedQty: Number(reqForm.requestedQty),
        estimatedTotalCost: Number(reqForm.estimatedTotalCost),
        departmentId: Number(reqForm.departmentId) || null,
      });
      setShowCreateModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to create purchase requisition.');
    } finally {
      setSubmitting(false);
    }
  };

  const getReqStatusTone = (status: string) => {
    if (status === 'Pending Approval' || status === 'Pending') return 'warning';
    if (status === 'Rejected') return 'critical';
    return 'success';
  };

  const pendingCount = data.requisitions.filter(
    (r) => r.status === 'Pending Approval' || r.status === 'Pending'
  ).length;

  const tabMeta: Record<typeof subTab, string> = {
    requisitions: 'Requisitions (PR)',
    approvals: 'Approvals Log',
    purchases: 'Purchase History (POs)',
  };

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[
          { id: 'procurement', label: 'Procurement & PO' },
          { id: `tab-${subTab}`, label: tabMeta[subTab] },
        ]}
        onBack={onNavigate ? () => onNavigate('dashboard') : undefined}
        rightSlot={
          <span className="text-[11px] font-mono-tech text-[var(--text-secondary)] tabular-nums">
            {pendingCount} Pending PR &middot; {data.purchaseHistory.length} POs
          </span>
        }
      />

      <PageHeader
        title="Procurement & Purchase Orders"
        description="Raise spare part purchase requisitions, review approvals, and track dispatched vendor POs."
        icon={<ShoppingCart className="w-5 h-5" />}
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Requisition</span>
          </button>
        }
      />

      {/* Sub-navigation Tabs */}
      <div className="overflow-x-auto no-scrollbar flex items-center gap-2">
        {[
          {
            id: 'requisitions',
            label: 'Requisitions',
            count: data.requisitions.length,
            icon: ClipboardList,
          },
          {
            id: 'approvals',
            label: 'Approvals Log',
            count: data.approvals.length,
            icon: FileCheck2,
          },
          {
            id: 'purchases',
            label: 'Purchase Orders (PO)',
            count: data.purchaseHistory.length,
            icon: ShoppingCart,
          },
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

      {/* Main Card Container */}
      <div className="cmms-card overflow-hidden">
        {subTab === 'requisitions' && (
          <>
            {data.requisitions.length === 0 ? (
              <EmptyState
                icon={<ClipboardList className="w-6 h-6" />}
                title="No Purchase Requisitions"
                description="Create a Purchase Requisition (PR) when store spare parts fall below safety stock or require vendor replenishment."
                actionLabel="New Requisition"
                onAction={openCreateModal}
              />
            ) : (
              <>
                <div className="md:hidden divide-y divide-[var(--border-color)]">
                  {data.requisitions.map((req) => {
                    const isPending =
                      req.status === 'Pending Approval' || req.status === 'Pending';
                    return (
                      <div key={req.id} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tech font-bold text-[var(--accent-text)]">
                            {req.reqNumber}
                          </span>
                          <StatusBadge tone={req.urgency === 'Emergency' ? 'critical' : 'warning'}>
                            {req.urgency}
                          </StatusBadge>
                        </div>
                        <div className="font-semibold text-[var(--text-primary)]">
                          {req.itemDescription}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-secondary)] font-mono-tech tabular-nums">
                          <span>Qty: {req.requestedQty}</span>
                          <span>Est: ${req.estimatedTotalCost.toLocaleString()}</span>
                          <span>By: {req.requestedBy}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <StatusBadge tone={getReqStatusTone(req.status)}>{req.status}</StatusBadge>
                          {isPending && (
                            <button
                              type="button"
                              onClick={() => openReviewModal(req)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[36px] cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Review PR</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        <th className="py-3 px-4">PR Number</th>
                        <th className="py-3 px-4">Item Description</th>
                        <th className="py-3 px-4">Qty</th>
                        <th className="py-3 px-4">Est. Total Cost</th>
                        <th className="py-3 px-4">Urgency</th>
                        <th className="py-3 px-4">Requested By</th>
                        <th className="py-3 px-4">Status & Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)] text-xs">
                      {data.requisitions.map((req) => {
                        const isPending =
                          req.status === 'Pending Approval' || req.status === 'Pending';
                        return (
                          <tr key={req.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                            <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                              {req.reqNumber}
                            </td>
                            <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                              {req.itemDescription}
                            </td>
                            <td className="py-3.5 px-4 font-mono-tech text-[var(--text-primary)] tabular-nums">
                              {req.requestedQty}
                            </td>
                            <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--text-primary)] tabular-nums">
                              ${req.estimatedTotalCost.toLocaleString()}
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusBadge tone={req.urgency === 'Emergency' ? 'critical' : 'warning'}>
                                {req.urgency}
                              </StatusBadge>
                            </td>
                            <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                              {req.requestedBy}
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2">
                                <StatusBadge tone={getReqStatusTone(req.status)}>
                                  {req.status}
                                </StatusBadge>
                                {isPending && (
                                  <button
                                    type="button"
                                    onClick={() => openReviewModal(req)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Review</span>
                                  </button>
                                )}
                              </div>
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

        {subTab === 'approvals' && (
          <>
            {data.approvals.length === 0 ? (
              <EmptyState
                icon={<FileCheck2 className="w-6 h-6" />}
                title="No Approval Decisions Recorded"
                description="Approved or rejected purchase requisitions appear in this audit log."
              />
            ) : (
              <>
                <div className="md:hidden divide-y divide-[var(--border-color)]">
                  {data.approvals.map((ap) => {
                    const req = data.requisitions.find((r) => r.id === ap.requisitionId);
                    return (
                      <div key={ap.id} className="p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tech font-bold text-[var(--accent-text)]">
                            {req?.reqNumber || `REQ-${ap.requisitionId}`}
                          </span>
                          <StatusBadge tone={ap.decision === 'Rejected' ? 'critical' : 'success'}>
                            {ap.decision}
                          </StatusBadge>
                        </div>
                        <div className="font-semibold text-[var(--text-primary)]">
                          {ap.approverName} ({ap.approverRole})
                        </div>
                        <div className="text-[var(--text-secondary)]">{ap.comments}</div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        <th className="py-3 px-4">Requisition Ref</th>
                        <th className="py-3 px-4">Approver</th>
                        <th className="py-3 px-4">Role</th>
                        <th className="py-3 px-4">Decision</th>
                        <th className="py-3 px-4">Audit Comments</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)] text-xs">
                      {data.approvals.map((ap) => {
                        const req = data.requisitions.find((r) => r.id === ap.requisitionId);
                        return (
                          <tr key={ap.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                            <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                              {req?.reqNumber || `REQ-${ap.requisitionId}`}
                            </td>
                            <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                              {ap.approverName}
                            </td>
                            <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                              {ap.approverRole}
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusBadge tone={ap.decision === 'Rejected' ? 'critical' : 'success'}>
                                {ap.decision}
                              </StatusBadge>
                            </td>
                            <td className="py-3.5 px-4 text-[var(--text-secondary)]">{ap.comments}</td>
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

        {subTab === 'purchases' && (
          <>
            {data.purchaseHistory.length === 0 ? (
              <EmptyState
                icon={<ShoppingCart className="w-6 h-6" />}
                title="No Purchase Orders Dispatched"
                description="Approving a pending requisition with a supplier name automatically generates a Purchase Order."
              />
            ) : (
              <>
                <div className="md:hidden divide-y divide-[var(--border-color)]">
                  {data.purchaseHistory.map((po) => (
                    <div key={po.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tech font-bold text-[var(--accent-text)]">
                          {po.poNumber}
                        </span>
                        <StatusBadge tone={po.deliveryStatus === 'Delivered' ? 'success' : 'info'}>
                          {po.deliveryStatus}
                        </StatusBadge>
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]">{po.vendorName}</div>
                      <div className="text-[var(--text-secondary)]">{po.itemsSummary}</div>
                      <div className="flex items-center justify-between font-mono-tech text-[var(--text-secondary)] tabular-nums">
                        <span className="font-bold text-[var(--text-primary)]">
                          ${po.totalAmount.toLocaleString()}
                        </span>
                        <span>{po.orderDate}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        <th className="py-3 px-4">PO Number</th>
                        <th className="py-3 px-4">Vendor Name</th>
                        <th className="py-3 px-4">Items Summary</th>
                        <th className="py-3 px-4">Total Amount</th>
                        <th className="py-3 px-4">Order Date</th>
                        <th className="py-3 px-4">Delivery Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)] text-xs">
                      {data.purchaseHistory.map((po) => (
                        <tr key={po.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                          <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--accent-text)]">
                            {po.poNumber}
                          </td>
                          <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                            {po.vendorName}
                          </td>
                          <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                            {po.itemsSummary}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tech font-bold text-[var(--text-primary)] tabular-nums">
                            ${po.totalAmount.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tech text-[var(--text-secondary)]">
                            {po.orderDate}
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusBadge tone={po.deliveryStatus === 'Delivered' ? 'success' : 'info'}>
                              {po.deliveryStatus}
                            </StatusBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* 2-Step Create Requisition Modal */}
      <ModalShell
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="New Purchase Requisition (PR)"
        subtitle="Select a cataloged spare part or specify custom procurement items"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <FormStepHeader
            steps={['Part & Description', 'Quantity, Cost & Urgency']}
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
                    PR Number *
                  </label>
                  <input
                    required
                    value={reqForm.reqNumber}
                    onChange={(e) => setReqForm({ ...reqForm, reqNumber: e.target.value })}
                    className="cmms-input font-mono-tech"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Requesting Department
                  </label>
                  <select
                    value={reqForm.departmentId}
                    onChange={(e) =>
                      setReqForm({ ...reqForm, departmentId: Number(e.target.value) })
                    }
                    className="cmms-input cursor-pointer"
                  >
                    <option value={0}>General Plant</option>
                    {data.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {data.spareParts.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Linked Catalog Spare Part (Auto-fills Details)
                  </label>
                  <select
                    value={reqForm.sparePartId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const part = data.spareParts.find((p) => p.id === pid);
                      setReqForm({
                        ...reqForm,
                        sparePartId: pid,
                        itemDescription: part
                          ? `${part.partNumber} — ${part.name}`
                          : reqForm.itemDescription,
                        estimatedTotalCost: part
                          ? part.unitCost * Math.max(reqForm.requestedQty, 1)
                          : reqForm.estimatedTotalCost,
                      });
                    }}
                    className="cmms-input cursor-pointer"
                  >
                    <option value={0}>Custom / Uncataloged Item</option>
                    {data.spareParts.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.partNumber} — {sp.name} (${sp.unitCost}/{sp.unit})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Item Description *
                </label>
                <input
                  required
                  value={reqForm.itemDescription}
                  onChange={(e) => setReqForm({ ...reqForm, itemDescription: e.target.value })}
                  placeholder="e.g. SKF 6308-2RS1 Deep Groove Ball Bearings"
                  className="cmms-input"
                />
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
                  Next: Quantity & Cost
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Requested Quantity *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={reqForm.requestedQty}
                    onChange={(e) => {
                      const qty = Number(e.target.value);
                      const part = data.spareParts.find((p) => p.id === Number(reqForm.sparePartId));
                      setReqForm({
                        ...reqForm,
                        requestedQty: qty,
                        estimatedTotalCost: part ? part.unitCost * qty : reqForm.estimatedTotalCost,
                      });
                    }}
                    className="cmms-input font-mono-tech"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Estimated Total Cost ($) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={reqForm.estimatedTotalCost}
                    onChange={(e) =>
                      setReqForm({ ...reqForm, estimatedTotalCost: Number(e.target.value) })
                    }
                    className="cmms-input font-mono-tech"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Urgency Level *
                </label>
                <select
                  value={reqForm.urgency}
                  onChange={(e) => setReqForm({ ...reqForm, urgency: e.target.value })}
                  className="cmms-input cursor-pointer"
                >
                  <option value="Emergency">Emergency (Line Stopped)</option>
                  <option value="High">High (Below Safety Stock)</option>
                  <option value="Standard">Standard (Scheduled Restock)</option>
                </select>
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
                  {submitting ? 'Submitting...' : 'Submit Requisition'}
                </button>
              </div>
            </div>
          )}
        </form>
      </ModalShell>

      {/* Interactive Review & Approve / Reject Modal */}
      <ModalShell
        isOpen={Boolean(reviewingReq)}
        onClose={() => setReviewingReq(null)}
        title={`Review Requisition ${reviewingReq?.reqNumber || ''}`}
        subtitle={reviewingReq?.itemDescription}
      >
        <form onSubmit={handleConfirmReview} className="space-y-4">
          {reviewError && (
            <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{reviewError}</div>
          )}

          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">
              Qty: <strong className="text-[var(--text-primary)]">{reviewingReq?.requestedQty}</strong>
            </span>
            <span className="font-mono-tech font-bold text-[var(--text-heading)] tabular-nums">
              Est. ${reviewingReq?.estimatedTotalCost.toLocaleString()}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setReviewDecision('Approved')}
              className={`py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[42px] cursor-pointer transition-colors ${
                reviewDecision === 'Approved'
                  ? 'cmms-badge-success border-emerald-500'
                  : 'bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-secondary)]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Approve & Issue PO</span>
            </button>
            <button
              type="button"
              onClick={() => setReviewDecision('Rejected')}
              className={`py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 min-h-[42px] cursor-pointer transition-colors ${
                reviewDecision === 'Rejected'
                  ? 'cmms-badge-critical border-red-500'
                  : 'bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-secondary)]'
              }`}
            >
              <XCircle className="w-4 h-4" />
              <span>Reject Request</span>
            </button>
          </div>

          {reviewDecision === 'Approved' && (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Authorized Vendor / Supplier Name *
              </label>
              <input
                required
                value={reviewVendor}
                onChange={(e) => setReviewVendor(e.target.value)}
                placeholder="e.g. Rexroth Industrial Direct GmbH"
                className="cmms-input"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Approval / Audit Comments *
            </label>
            <textarea
              rows={2}
              required
              value={reviewComments}
              onChange={(e) => setReviewComments(e.target.value)}
              placeholder="Enter approval remarks or rejection reason..."
              className="cmms-input !h-auto py-2.5"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
            <button
              type="button"
              onClick={() => setReviewingReq(null)}
              className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reviewBusy}
              className={`px-4 py-2 rounded-lg text-white text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer ${
                reviewDecision === 'Rejected'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-[var(--accent-color)] hover:bg-[var(--accent-hover)]'
              }`}
            >
              {reviewBusy
                ? 'Processing...'
                : reviewDecision === 'Approved'
                ? 'Confirm & Dispatch PO'
                : 'Confirm Rejection'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
};
