import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  FileText,
  Folder,
  Link2,
  Lock,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  CUSTOM_ROLE_SENTINEL,
  CompanyInvite,
  Department,
  NavSectionId,
  PLANT_ROLES,
  PLANT_SHIFTS,
  PlantStateData,
  SectionInvite,
  formatRunningHours,
  getEffectiveMachineRunningHours,
  isAdminRoleName,
  mergeAvailableRoles,
  normalizeShiftLabel,
} from '../types.ts';
import { copyTextToClipboard } from '../lib/clipboard.ts';
import { buildCompanyInviteUrl, buildSectionInviteUrl } from '../lib/firestoreStore.ts';
import {
  BreadcrumbBar,
  CollapsibleFormSection,
  EmptyState,
  FolderCard,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';
import { AssetCategorySymbol } from './ui/AssetCategorySymbol.tsx';

interface UsersScreenProps {
  data: PlantStateData;
  currentCompanyName?: string;
  currentCompanyCode?: string;
  currentRole?: string;
  isCompanyAdmin?: boolean;
  sectionInvites?: SectionInvite[];
  onCreateSectionInvite?: (
    sectionId: number,
    defaultRole: string
  ) => Promise<{ invite: SectionInvite; copied: boolean } | void>;
  onRevokeSectionInvite?: (token: string) => Promise<void>;
  companyInvites?: CompanyInvite[];
  onCreateCompanyInvite?: (
    defaultRole: string
  ) => Promise<{ invite: CompanyInvite; copied: boolean } | void>;
  onRevokeCompanyInvite?: (token: string) => Promise<void>;
  onAddCustomRole?: (role: string) => Promise<void>;
  onNavigate?: (section: NavSectionId) => void;
  onOpenSectionFolder?: (sectionId: number) => void;
  onUpdateUserRole: (
    userId: number,
    role: string,
    departmentId: number | null,
    shift: string,
    rlsPolicyLevel: string,
    assignedSectionIds?: number[]
  ) => Promise<void>;
  onSwitchOwnRole?: (role: string, shift?: string) => Promise<void>;
  onCreateDepartment?: (payload: {
    code: string;
    name: string;
    headName: string;
    location: string;
    sectionIds?: number[];
  }) => Promise<void>;
  onUpdateDepartmentSections?: (
    departmentId: number,
    payload: { addSectionIds?: number[]; removeSectionIds?: number[] }
  ) => Promise<void>;
  onOpenCompanyModal?: () => void;
  onLogoutCompany?: () => void;
}

export const UsersScreen: React.FC<UsersScreenProps> = ({
  data,
  currentCompanyName,
  currentCompanyCode,
  currentRole,
  isCompanyAdmin = true,
  sectionInvites = [],
  onCreateSectionInvite,
  onRevokeSectionInvite,
  companyInvites = [],
  onCreateCompanyInvite,
  onRevokeCompanyInvite,
  onAddCustomRole,
  onNavigate,
  onOpenSectionFolder,
  onUpdateUserRole,
  onSwitchOwnRole,
  onCreateDepartment,
  onUpdateDepartmentSections,
  onOpenCompanyModal,
  onLogoutCompany,
}) => {
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [switchingId, setSwitchingId] = useState<number | null>(null);
  const [roleFeedback, setRoleFeedback] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);
  const [deptSubmitting, setDeptSubmitting] = useState(false);
  const [deptForm, setDeptForm] = useState({
    code: `DEPT-${String(data.departments.length + 1).padStart(2, '0')}`,
    name: '',
    headName: '',
    location: '',
  });
  const [selectedDeptSectionIds, setSelectedDeptSectionIds] = useState<number[]>([]);
  const [deptSectionSearch, setDeptSectionSearch] = useState('');
  const [showAssignSectionsModal, setShowAssignSectionsModal] = useState(false);
  const [assignSectionIds, setAssignSectionIds] = useState<number[]>([]);
  const [assignSectionSearch, setAssignSectionSearch] = useState('');
  const [assignSubmitting, setAssignSubmitting] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [removingSectionId, setRemovingSectionId] = useState<number | null>(null);
  const [inviteSectionId, setInviteSectionId] = useState<number>(() => data.sections[0]?.id || 0);
  const [inviteDefaultRole, setInviteDefaultRole] = useState<string>('Technician');
  const [inviteCreating, setInviteCreating] = useState(false);
  const [companyInviteRole, setCompanyInviteRole] = useState<string>('Department Head');
  const [companyInviteCreating, setCompanyInviteCreating] = useState(false);
  const [copiedInviteToken, setCopiedInviteToken] = useState<string | null>(null);
  const [inviteCopyBlockedToken, setInviteCopyBlockedToken] = useState<string | null>(null);
  const [companyCopyNotice, setCompanyCopyNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const [sectionCopyNotice, setSectionCopyNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const inviteInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const copiedResetTimerRef = useRef<number | null>(null);

  const activeUserRole = currentRole || data.currentUser?.role || PLANT_ROLES[0];
  const activeUserShift = normalizeShiftLabel(data.currentUser?.shift || PLANT_SHIFTS[0]);
  const allAvailableRoles = useMemo(
    () =>
      mergeAvailableRoles(
        data.customRoles,
        data.users.map((u) => u.role)
      ),
    [data.customRoles, data.users]
  );
  const nonAdminRoles = useMemo(
    () => allAvailableRoles.filter((r) => !isAdminRoleName(r)),
    [allAvailableRoles]
  );
  const [customOwnRoleText, setCustomOwnRoleText] = useState(() =>
    (PLANT_ROLES as readonly string[]).includes(activeUserRole) ? '' : activeUserRole
  );
  const [customMemberDrafts, setCustomMemberDrafts] = useState<Record<number, string>>({});

  const selectedDept: Department | undefined = useMemo(
    () => (selectedDeptId ? data.departments.find((d) => d.id === selectedDeptId) : undefined),
    [data.departments, selectedDeptId]
  );

  const deptSections = useMemo(
    () => (selectedDeptId ? data.sections.filter((s) => s.departmentId === selectedDeptId) : []),
    [data.sections, selectedDeptId]
  );

  const selectInviteInput = (token: string, attempt = 0) => {
    const input = inviteInputRefs.current[token];
    if (input) {
      input.focus({ preventScroll: false });
      input.select();
      try {
        input.setSelectionRange(0, input.value.length);
      } catch {
        // ignore selection range errors on unsupported inputs
      }
      return;
    }
    if (attempt < 5) {
      window.setTimeout(() => selectInviteInput(token, attempt + 1), 40);
    }
  };

  const applyInviteCopyOutcome = (
    token: string,
    copied: boolean,
    scope: 'company' | 'section',
    successMessage: string
  ) => {
    const setNotice = scope === 'company' ? setCompanyCopyNotice : setSectionCopyNotice;
    if (copiedResetTimerRef.current !== null) {
      window.clearTimeout(copiedResetTimerRef.current);
      copiedResetTimerRef.current = null;
    }

    if (copied) {
      setInviteCopyBlockedToken((prev) => (prev === token ? null : prev));
      setCopiedInviteToken(token);
      setNotice({ tone: 'success', message: successMessage });
      copiedResetTimerRef.current = window.setTimeout(() => {
        setCopiedInviteToken((prev) => (prev === token ? null : prev));
        setNotice((prev) => (prev?.tone === 'success' ? null : prev));
        copiedResetTimerRef.current = null;
      }, 3000);
      return;
    }

    setCopiedInviteToken((prev) => (prev === token ? null : prev));
    setInviteCopyBlockedToken(token);
    setNotice({
      tone: 'warning',
      message:
        'Automatic copy is blocked in this window. The link is selected below — press Ctrl+C (or Cmd+C) to copy.',
    });
    selectInviteInput(token);
  };

  const handleCopyInviteUrl = async (
    url: string,
    token: string,
    scope: 'company' | 'section',
    label?: string
  ) => {
    const copied = await copyTextToClipboard(url);
    applyInviteCopyOutcome(
      token,
      copied,
      scope,
      label ||
        (scope === 'company'
          ? 'Company invite link copied to clipboard.'
          : 'Section invite link copied to clipboard.')
    );
  };

  const handleQuickRoleSelect = async (
    u: { id: number; email: string; departmentId: number | null; shift: string; assignedSectionIds?: number[] },
    newRole: string,
    newShift?: string,
    newAssignedSections?: number[]
  ) => {
    const cleanedRole = newRole.trim().slice(0, 80);
    if (!cleanedRole || cleanedRole === CUSTOM_ROLE_SENTINEL) return;
    setSwitchingId(u.id);
    setRoleError(null);
    const shiftToSave = newShift || u.shift || PLANT_SHIFTS[0];
    const rlsScope = isAdminRoleName(cleanedRole) ? 'FULL_RLS_SUPERUSER' : 'COMPANY_RLS_SCOPED';
    try {
      await onUpdateUserRole(
        u.id,
        cleanedRole,
        u.departmentId ?? null,
        shiftToSave,
        rlsScope,
        newAssignedSections
      );
      if (newAssignedSections !== undefined) {
        const secLabel =
          newAssignedSections.length === 0
            ? 'All Sections'
            : newAssignedSections
                .map((sid) => {
                  const sec = data.sections.find((s) => s.id === sid);
                  return sec ? `${sec.code} — ${sec.name}` : `Section #${sid}`;
                })
                .join(', ');
        setRoleFeedback(`Updated ${u.email} section to ${secLabel}`);
      } else {
        setRoleFeedback(`Saved ${u.email} as ${cleanedRole}`);
      }
      setTimeout(() => setRoleFeedback(null), 3500);
    } catch (err: any) {
      setRoleError(err?.message || 'Could not save role change.');
    } finally {
      setSwitchingId(null);
    }
  };

  const filteredDeptModalSections = useMemo(() => {
    const q = deptSectionSearch.trim().toLowerCase();
    if (!q) return data.sections;
    return data.sections.filter((sec) => {
      const deptName = data.departments.find((d) => d.id === sec.departmentId)?.name || '';
      return (
        sec.name.toLowerCase().includes(q) ||
        sec.code.toLowerCase().includes(q) ||
        (sec.floorZone || '').toLowerCase().includes(q) ||
        deptName.toLowerCase().includes(q)
      );
    });
  }, [data.sections, data.departments, deptSectionSearch]);

  const filteredAssignModalSections = useMemo(() => {
    const q = assignSectionSearch.trim().toLowerCase();
    if (!q) return data.sections;
    return data.sections.filter((sec) => {
      const deptName = data.departments.find((d) => d.id === sec.departmentId)?.name || '';
      return (
        sec.name.toLowerCase().includes(q) ||
        sec.code.toLowerCase().includes(q) ||
        (sec.floorZone || '').toLowerCase().includes(q) ||
        deptName.toLowerCase().includes(q)
      );
    });
  }, [data.sections, data.departments, assignSectionSearch]);

  const getSectionCurrentDeptName = (departmentId: number | null | undefined): string | null => {
    if (!departmentId) return null;
    return data.departments.find((d) => d.id === departmentId)?.name || null;
  };

  const openDeptModal = () => {
    setDeptForm({
      code: `DEPT-${String(data.departments.length + 1).padStart(2, '0')}`,
      name: '',
      headName: '',
      location: '',
    });
    setSelectedDeptSectionIds([]);
    setDeptSectionSearch('');
    setDeptError(null);
    setShowDeptModal(true);
  };

  const openAssignSectionsModal = () => {
    setAssignSectionIds([]);
    setAssignSectionSearch('');
    setAssignError(null);
    setShowAssignSectionsModal(true);
  };

  const handleAssignSectionsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDept || !onUpdateDepartmentSections) return;
    if (assignSectionIds.length === 0) {
      setAssignError('Select at least one Section to assign.');
      return;
    }
    setAssignSubmitting(true);
    setAssignError(null);
    try {
      await onUpdateDepartmentSections(selectedDept.id, {
        addSectionIds: assignSectionIds,
      });
      const count = assignSectionIds.length;
      setShowAssignSectionsModal(false);
      setAssignSectionIds([]);
      setRoleFeedback(
        `Assigned ${count} existing Section${count === 1 ? '' : 's'} to ${selectedDept.name}.`
      );
      setTimeout(() => setRoleFeedback(null), 3500);
    } catch (err: any) {
      setAssignError(err?.message || 'Could not assign selected Sections.');
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleRemoveSectionFromDept = async (secId: number, secName: string) => {
    if (!selectedDept || !onUpdateDepartmentSections) return;
    setRemovingSectionId(secId);
    setRoleError(null);
    try {
      await onUpdateDepartmentSections(selectedDept.id, {
        removeSectionIds: [secId],
      });
      setRoleFeedback(`Removed "${secName}" from ${selectedDept.name}. It is now Unassigned.`);
      setTimeout(() => setRoleFeedback(null), 3500);
    } catch (err: any) {
      setRoleError(err?.message || 'Could not remove Section from Department.');
    } finally {
      setRemovingSectionId(null);
    }
  };

  const handleCreateDeptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateDepartment) return;
    setDeptError(null);
    if (!deptForm.code.trim() || !deptForm.name.trim()) {
      setDeptError('Department code and name are required.');
      return;
    }
    if (!deptForm.headName.trim() || !deptForm.location.trim()) {
      setDeptError('Department head and location are required.');
      return;
    }
    setDeptSubmitting(true);
    try {
      await onCreateDepartment({
        code: deptForm.code.trim(),
        name: deptForm.name.trim(),
        headName: deptForm.headName.trim(),
        location: deptForm.location.trim(),
        ...(selectedDeptSectionIds.length > 0 ? { sectionIds: selectedDeptSectionIds } : {}),
      });
      const linkedCount = selectedDeptSectionIds.length;
      setShowDeptModal(false);
      setSelectedDeptSectionIds([]);
      setRoleFeedback(
        linkedCount > 0
          ? `Created department "${deptForm.name.trim()}" with ${linkedCount} existing Section${linkedCount === 1 ? '' : 's'} assigned.`
          : `Created department "${deptForm.name.trim()}".`
      );
      setTimeout(() => setRoleFeedback(null), 3500);
    } catch (err: any) {
      setDeptError(err?.message || 'Failed to create department.');
    } finally {
      setDeptSubmitting(false);
    }
  };

  const compName = currentCompanyName || data.currentUser?.companyName || 'Active Company';
  const compCode = currentCompanyCode || data.currentUser?.companyCode || 'COMPANY';

  return (
    <div className="space-y-6">
      <BreadcrumbBar
        companyLabel={compName}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[
          {
            id: 'users',
            label: 'Users, Roles & Departments',
            onClick: selectedDept ? () => setSelectedDeptId(null) : undefined,
          },
          ...(selectedDept ? [{ id: `dept-${selectedDept.id}`, label: selectedDept.name }] : []),
        ]}
        onBack={
          selectedDept
            ? () => setSelectedDeptId(null)
            : onNavigate
            ? () => onNavigate('dashboard')
            : undefined
        }
        rightSlot={
          <StatusBadge tone="success" icon={<Lock className="w-3 h-3" />}>
            {compCode}
          </StatusBadge>
        }
      />

      <PageHeader
        title={selectedDept ? selectedDept.name : 'Users, Roles & Departments'}
        description={
          selectedDept
            ? `${selectedDept.code} · Head: ${selectedDept.headName}`
            : 'Manage duty roles, shifts, departments, and access.'
        }
        icon={<Users className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenCompanyModal && (
              <button
                type="button"
                onClick={onOpenCompanyModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold min-h-[42px] cursor-pointer transition-colors"
              >
                <Building2 className="w-4 h-4 text-[var(--accent-color)]" />
                <span>Switch Company</span>
              </button>
            )}
            {onLogoutCompany && currentCompanyCode && (
              <button
                type="button"
                onClick={onLogoutCompany}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg cmms-badge-critical text-xs font-semibold min-h-[42px] cursor-pointer hover:opacity-85 transition-opacity"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout Company</span>
              </button>
            )}
            {onCreateDepartment && (
              <button
                type="button"
                onClick={openDeptModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Department</span>
              </button>
            )}
          </div>
        }
      />

      {roleFeedback && (
        <div className="p-3 rounded-xl cmms-badge-success text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{roleFeedback}</span>
        </div>
      )}
      {roleError && (
        <div className="p-3 rounded-xl cmms-badge-critical text-xs font-semibold flex items-center justify-between gap-2">
          <span>{roleError}</span>
          <button
            type="button"
            onClick={() => setRoleError(null)}
            className="p-1 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selected Department Folder View */}
      {selectedDept ? (
        <div className="space-y-4">
          <div className="cmms-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                  Sections inside {selectedDept.name}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Click any Section row to inspect its assets, or add and remove Sections here.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
                  {deptSections.length} Section{deptSections.length === 1 ? '' : 's'}
                </span>
                {isCompanyAdmin && onUpdateDepartmentSections && (
                  <button
                    type="button"
                    onClick={openAssignSectionsModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[38px] whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Add Existing Sections</span>
                  </button>
                )}
              </div>
            </div>

            {deptSections.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<Folder className="w-6 h-6" />}
                  title="No Sections Linked Yet"
                  description={
                    data.sections.length > 0
                      ? 'Assign existing plant floor Sections into this Department now, or create new ones in Asset Management.'
                      : 'Create floor sections in Asset Management and assign them to this department.'
                  }
                  actionLabel={
                    isCompanyAdmin && onUpdateDepartmentSections && data.sections.length > 0
                      ? 'Add Existing Sections'
                      : onNavigate
                      ? 'Open Asset Management'
                      : undefined
                  }
                  onAction={
                    isCompanyAdmin && onUpdateDepartmentSections && data.sections.length > 0
                      ? openAssignSectionsModal
                      : onNavigate
                      ? () => onNavigate('assets')
                      : undefined
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-color)]">
                {deptSections.map((sec) => {
                  const secMachines = data.machines.filter((m) => m.sectionId === sec.id);
                  const openSection = () => {
                    if (onOpenSectionFolder) {
                      onOpenSectionFolder(sec.id);
                    } else if (onNavigate) {
                      onNavigate('assets');
                    }
                  };
                  return (
                    <div
                      key={sec.id}
                      role="button"
                      tabIndex={0}
                      onClick={openSection}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openSection();
                        }
                      }}
                      className="p-4 hover:bg-[var(--bg-secondary)]/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
                    >
                      <div className="flex items-center gap-4 min-w-0 flex-1">
                        <AssetCategorySymbol category="section" size="row" />
                        <div className="text-lg font-normal text-[var(--text-heading)] truncate">
                          {sec.name}
                        </div>
                      </div>
                      {isCompanyAdmin && onUpdateDepartmentSections && (
                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={removingSectionId === sec.id}
                            onClick={() => void handleRemoveSectionFromDept(sec.id, sec.name)}
                            aria-label={`Remove ${sec.name} from ${selectedDept.name}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold min-h-[36px] whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{removingSectionId === sec.id ? 'Removing...' : 'Remove'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Sequential Collapsible Workspace Role & Shift Switcher */}
          <CollapsibleFormSection
            title={`Your Active Workspace Profile: ${activeUserRole} · ${activeUserShift}`}
            subtitle="Expand to switch your operational role or 12-hour duty shift in this plant"
            defaultOpen={false}
          >
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  1. Select Operational Role
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {allAvailableRoles.map((r) => {
                    const isSelected = activeUserRole === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={async () => {
                          if (onSwitchOwnRole) {
                            setRoleError(null);
                            try {
                              await onSwitchOwnRole(r, activeUserShift);
                              setRoleFeedback(`Saved active role as ${r}`);
                              setTimeout(() => setRoleFeedback(null), 3500);
                            } catch (err: any) {
                              setRoleError(err?.message || 'Could not switch role.');
                            }
                          }
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors min-h-[44px] cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-color)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{r}</span>
                          {isSelected && <StatusBadge tone="success">Active</StatusBadge>}
                        </div>
                        <div className="text-xs font-mono-tech text-[var(--text-muted)] mt-1">
                          {isAdminRoleName(r) ? 'FULL_RLS_SUPERUSER' : 'COMPANY_RLS_SCOPED'}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Or type your custom industry role (saved for this company)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={customOwnRoleText}
                      onChange={(e) => setCustomOwnRoleText(e.target.value)}
                      placeholder="e.g. Boiler Operator, Electrical Foreman"
                      className="w-full cmms-input px-3 py-2 text-xs min-h-[40px]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!customOwnRoleText.trim()}
                    onClick={async () => {
                      const clean = customOwnRoleText.trim().slice(0, 80);
                      if (!clean) return;
                      setRoleError(null);
                      try {
                        if (onAddCustomRole) {
                          await onAddCustomRole(clean);
                        }
                        if (onSwitchOwnRole) {
                          await onSwitchOwnRole(clean, activeUserShift);
                        }
                        setRoleFeedback(`Saved custom role "${clean}"`);
                        setTimeout(() => setRoleFeedback(null), 3500);
                      } catch (err: any) {
                        setRoleError(err?.message || 'Could not save custom role.');
                      }
                    }}
                    className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--on-accent)] text-xs font-semibold min-h-[40px] cursor-pointer shrink-0"
                  >
                    Apply Custom Role
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-[var(--border-color)]">
                <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                  <span>2. Select 12-Hour Duty Shift</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {PLANT_SHIFTS.map((shiftOption) => {
                    const isSelectedShift = activeUserShift === shiftOption;
                    return (
                      <button
                        key={shiftOption}
                        type="button"
                        onClick={async () => {
                          if (onSwitchOwnRole) {
                            await onSwitchOwnRole(activeUserRole, shiftOption);
                            setRoleFeedback(`Switched duty shift to ${shiftOption}`);
                            setTimeout(() => setRoleFeedback(null), 3500);
                          }
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors min-h-[44px] cursor-pointer ${
                          isSelectedShift
                            ? 'cmms-badge-success border-emerald-500'
                            : 'bg-[var(--bg-surface)] border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono-tech font-semibold">{shiftOption}</span>
                          {isSelectedShift && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </CollapsibleFormSection>

          {/* Department Folders */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-heading)] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[var(--accent-color)]" />
                <span>Department Folders ({data.departments.length})</span>
              </h3>
            </div>

            {data.departments.length === 0 ? (
              <div className="cmms-card">
                <EmptyState
                  icon={<Building2 className="w-6 h-6" />}
                  title="No Departments Created"
                  description="Organize your factory into top-level departments before assigning sections and staff."
                  actionLabel={onCreateDepartment ? 'Add Department' : undefined}
                  onAction={onCreateDepartment ? openDeptModal : undefined}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.departments.map((d) => {
                  const secCount = data.sections.filter((s) => s.departmentId === d.id).length;
                  return (
                    <FolderCard
                      key={d.id}
                      code={d.code}
                      title={d.name}
                      subtitle={`Head: ${d.headName}`}
                      metaItems={[d.location, `${secCount} Section${secCount === 1 ? '' : 's'}`]}
                      onClick={() => setSelectedDeptId(d.id)}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Staff Role Mappings */}
          <div className="cmms-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-500" />
                <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                  Company Staff Directory & RLS Access ({data.users.length})
                </h3>
              </div>
              <StatusBadge tone="info">Isolated by {compCode}</StatusBadge>
            </div>

            {data.users.length === 0 ? (
              <EmptyState
                icon={<Users className="w-6 h-6" />}
                title="No Staff Members Registered"
                description="Staff appear here automatically once they sign in using this company's access code."
              />
            ) : (
              <>
                <div className="md:hidden divide-y divide-[var(--border-color)]">
                  {data.users.map((u) => {
                    const roleOptions = mergeAvailableRoles(allAvailableRoles, [u.role]);
                    return (
                      <div key={u.id} className="p-4 space-y-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text-primary)] truncate">
                              {u.displayName}
                            </div>
                            <div className="font-mono-tech text-xs text-[var(--accent-text)] truncate">
                              {u.email}
                            </div>
                          </div>
                          <StatusBadge tone="info">{u.rlsPolicyLevel}</StatusBadge>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs text-[var(--text-muted)] mb-1">
                              Role
                            </label>
                            <select
                              value={
                                customMemberDrafts[u.id] !== undefined
                                  ? CUSTOM_ROLE_SENTINEL
                                  : u.role
                              }
                              disabled={switchingId === u.id}
                              onChange={(e) => {
                                const picked = e.target.value;
                                if (picked === CUSTOM_ROLE_SENTINEL) {
                                  setCustomMemberDrafts((prev) => ({
                                    ...prev,
                                    [u.id]: PLANT_ROLES.includes(u.role as any) ? '' : u.role,
                                  }));
                                } else {
                                  setCustomMemberDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[u.id];
                                    return next;
                                  });
                                  handleQuickRoleSelect(u, picked);
                                }
                              }}
                              className="cmms-input text-xs cursor-pointer"
                            >
                              {roleOptions.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                              <option value={CUSTOM_ROLE_SENTINEL}>Custom role...</option>
                            </select>
                            {customMemberDrafts[u.id] !== undefined && (
                              <div className="mt-1.5 flex gap-1.5">
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={customMemberDrafts[u.id]}
                                  onChange={(e) =>
                                    setCustomMemberDrafts((prev) => ({
                                      ...prev,
                                      [u.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Type role..."
                                  className="flex-1 cmms-input px-2 py-1 text-xs min-h-[34px]"
                                />
                                <button
                                  type="button"
                                  disabled={!customMemberDrafts[u.id]?.trim() || switchingId === u.id}
                                  onClick={async () => {
                                    const val = customMemberDrafts[u.id]?.trim();
                                    if (!val) return;
                                    await handleQuickRoleSelect(u, val);
                                    setCustomMemberDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[u.id];
                                      return next;
                                    });
                                  }}
                                  className="px-2.5 rounded-[4px] bg-[var(--accent-color)] text-[var(--on-accent)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Save
                                </button>
                              </div>
                            )}
                          </div>
                          <div>
                            <label className="block text-xs text-[var(--text-muted)] mb-1">
                              Shift
                            </label>
                            <select
                              value={normalizeShiftLabel(u.shift)}
                              disabled={switchingId === u.id}
                              onChange={(e) => handleQuickRoleSelect(u, u.role, e.target.value)}
                              className="cmms-input font-mono-tech text-xs cursor-pointer"
                            >
                              {PLANT_SHIFTS.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-xs text-[var(--text-muted)] mb-1">
                              Assigned Section
                            </label>
                            {isAdminRoleName(u.role) ? (
                              <StatusBadge tone="neutral">All Sections (Admin)</StatusBadge>
                            ) : isCompanyAdmin ? (
                              <>
                                <select
                                  value={
                                    u.assignedSectionIds && u.assignedSectionIds.length === 1
                                      ? String(u.assignedSectionIds[0])
                                      : ''
                                  }
                                  disabled={switchingId === u.id}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const nextSecs = val ? [Number(val)] : [];
                                    void handleQuickRoleSelect(u, u.role, u.shift, nextSecs);
                                  }}
                                  className="cmms-input text-xs cursor-pointer"
                                >
                                  <option value="">All Sections (Full Plant)</option>
                                  {data.sections.map((sec) => (
                                    <option key={sec.id} value={String(sec.id)}>
                                      {sec.code} — {sec.name}
                                    </option>
                                  ))}
                                  {u.assignedSectionIds &&
                                    u.assignedSectionIds.length === 1 &&
                                    !data.sections.some((s) => s.id === u.assignedSectionIds![0]) && (
                                      <option value={String(u.assignedSectionIds[0])}>
                                        Section #{u.assignedSectionIds[0]}
                                      </option>
                                    )}
                                </select>
                                {u.assignedSectionIds && u.assignedSectionIds.length > 1 && (
                                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                                    Currently assigned:{' '}
                                    {u.assignedSectionIds
                                      .map((sid) => data.sections.find((s) => s.id === sid)?.code || `#${sid}`)
                                      .join(', ')}
                                  </p>
                                )}
                              </>
                            ) : (
                              <StatusBadge tone="neutral">
                                {u.assignedSectionIds && u.assignedSectionIds.length > 0
                                  ? u.assignedSectionIds
                                      .map((sid) => {
                                        const sec = data.sections.find((s) => s.id === sid);
                                        return sec ? `${sec.code} — ${sec.name}` : `Section #${sid}`;
                                      })
                                      .join(', ')
                                  : 'All Sections'}
                              </StatusBadge>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-medium text-[var(--text-secondary)]">
                        <th className="py-3 px-4">Gmail Account</th>
                        <th className="py-3 px-4">Display Name</th>
                        <th className="py-3 px-4">Assigned Role</th>
                        <th className="py-3 px-4">Assigned Section</th>
                        <th className="py-3 px-4">Shift</th>
                        <th className="py-3 px-4">RLS Scope</th>
                        <th className="py-3 px-4">Switch Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-color)] text-xs">
                      {data.users.map((u) => {
                        const roleOptions = mergeAvailableRoles(allAvailableRoles, [u.role]);
                        return (
                          <tr
                            key={u.id}
                            className="hover:bg-[var(--bg-secondary)]/50 transition-colors"
                          >
                            <td className="py-3.5 px-4 font-mono-tech font-semibold text-[var(--accent-text)]">
                              {u.email}
                            </td>
                            <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                              {u.displayName}
                            </td>
                            <td className="py-3.5 px-4 font-semibold text-emerald-600 dark:text-emerald-400">
                              {u.role}
                            </td>
                            <td className="py-3.5 px-4">
                              {isAdminRoleName(u.role) ? (
                                <StatusBadge tone="neutral">All Sections (Admin)</StatusBadge>
                              ) : isCompanyAdmin ? (
                                <div className="space-y-1">
                                  <select
                                    value={
                                      u.assignedSectionIds && u.assignedSectionIds.length === 1
                                        ? String(u.assignedSectionIds[0])
                                        : ''
                                    }
                                    disabled={switchingId === u.id}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const nextSecs = val ? [Number(val)] : [];
                                      void handleQuickRoleSelect(u, u.role, u.shift, nextSecs);
                                    }}
                                    className="cmms-input !h-9 text-xs cursor-pointer"
                                  >
                                    <option value="">All Sections (Full Plant)</option>
                                    {data.sections.map((sec) => (
                                      <option key={sec.id} value={String(sec.id)}>
                                        {sec.code} — {sec.name}
                                      </option>
                                    ))}
                                    {u.assignedSectionIds &&
                                      u.assignedSectionIds.length === 1 &&
                                      !data.sections.some((s) => s.id === u.assignedSectionIds![0]) && (
                                        <option value={String(u.assignedSectionIds[0])}>
                                          Section #{u.assignedSectionIds[0]}
                                        </option>
                                      )}
                                  </select>
                                  {u.assignedSectionIds && u.assignedSectionIds.length > 1 && (
                                    <div className="text-xs text-[var(--text-muted)]">
                                      Multi:{' '}
                                      {u.assignedSectionIds
                                        .map((sid) => data.sections.find((s) => s.id === sid)?.code || `#${sid}`)
                                        .join(', ')}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <StatusBadge tone="neutral">
                                  {u.assignedSectionIds && u.assignedSectionIds.length > 0
                                    ? u.assignedSectionIds
                                        .map((sid) => {
                                          const sec = data.sections.find((s) => s.id === sid);
                                          return sec ? `${sec.code} — ${sec.name}` : `Section #${sid}`;
                                        })
                                        .join(', ')
                                    : 'All Sections'}
                                </StatusBadge>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <select
                                value={normalizeShiftLabel(u.shift)}
                                disabled={switchingId === u.id}
                                onChange={(e) => handleQuickRoleSelect(u, u.role, e.target.value)}
                                className="cmms-input !h-9 text-xs font-mono-tech cursor-pointer"
                              >
                                {PLANT_SHIFTS.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusBadge tone="info">{u.rlsPolicyLevel}</StatusBadge>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="space-y-1.5">
                                <select
                                  value={
                                    customMemberDrafts[u.id] !== undefined
                                      ? CUSTOM_ROLE_SENTINEL
                                      : u.role
                                  }
                                  disabled={switchingId === u.id}
                                  onChange={(e) => {
                                    const picked = e.target.value;
                                    if (picked === CUSTOM_ROLE_SENTINEL) {
                                      setCustomMemberDrafts((prev) => ({
                                        ...prev,
                                        [u.id]: PLANT_ROLES.includes(u.role as any) ? '' : u.role,
                                      }));
                                    } else {
                                      setCustomMemberDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[u.id];
                                        return next;
                                      });
                                      handleQuickRoleSelect(u, picked);
                                    }
                                  }}
                                  className="cmms-input !h-9 text-xs font-semibold cursor-pointer"
                                >
                                  {roleOptions.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                  <option value={CUSTOM_ROLE_SENTINEL}>Custom role...</option>
                                </select>
                                {customMemberDrafts[u.id] !== undefined && (
                                  <div className="flex gap-1">
                                    <input
                                      type="text"
                                      maxLength={80}
                                      value={customMemberDrafts[u.id]}
                                      onChange={(e) =>
                                        setCustomMemberDrafts((prev) => ({
                                          ...prev,
                                          [u.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Type role..."
                                      className="w-36 cmms-input !h-8 px-2 text-xs"
                                    />
                                    <button
                                      type="button"
                                      disabled={!customMemberDrafts[u.id]?.trim() || switchingId === u.id}
                                      onClick={async () => {
                                        const val = customMemberDrafts[u.id]?.trim();
                                        if (!val) return;
                                        await handleQuickRoleSelect(u, val);
                                        setCustomMemberDrafts((prev) => {
                                          const next = { ...prev };
                                          delete next[u.id];
                                          return next;
                                        });
                                      }}
                                      className="px-2 rounded-[4px] bg-[var(--accent-color)] text-[var(--on-accent)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      Save
                                    </button>
                                  </div>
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
          </div>

          {/* Company-Wide Invite Links Manager (Company Creator / Admin / Department Head) */}
          {isCompanyAdmin && onCreateCompanyInvite && (
            <div className="cmms-card overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[var(--accent-color)]" />
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                      Company-Wide Invite Links
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Reusable company links with no section lock. Pick any role to assign — including Department Head or other leadership roles.
                    </p>
                  </div>
                </div>
                <StatusBadge tone="info">{companyInvites.filter((i) => i.active).length} Active</StatusBadge>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Assigned Role (Company-Wide, All Sections)
                    </label>
                    <select
                      value={companyInviteRole}
                      onChange={(e) => setCompanyInviteRole(e.target.value)}
                      className="w-full cmms-input text-xs min-h-[42px]"
                    >
                      {allAvailableRoles.map((r) => (
                        <option key={r} value={r}>
                          {r}
                          {isAdminRoleName(r) ? ' — Admin / All Sections' : ' — Staff / All Sections'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={companyInviteCreating}
                    onClick={async () => {
                      setCompanyInviteCreating(true);
                      setCompanyCopyNotice(null);
                      try {
                        const result = await onCreateCompanyInvite(companyInviteRole);
                        if (result?.invite) {
                          applyInviteCopyOutcome(
                            result.invite.token,
                            result.copied,
                            'company',
                            `Company invite link (${result.invite.defaultRole}) created & copied to clipboard.`
                          );
                        }
                      } catch (err: any) {
                        setCompanyCopyNotice({
                          tone: 'error',
                          message: err?.message || 'Could not create company invite link.',
                        });
                      } finally {
                        setCompanyInviteCreating(false);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>{companyInviteCreating ? 'Generating...' : 'Create & Copy Link'}</span>
                  </button>
                </div>

                {companyCopyNotice && (
                  <div
                    role="status"
                    className={`p-3 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 ${
                      companyCopyNotice.tone === 'success'
                        ? 'cmms-badge-success'
                        : companyCopyNotice.tone === 'warning'
                          ? 'cmms-badge-warning'
                          : 'cmms-badge-critical'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {companyCopyNotice.tone === 'success' && (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      )}
                      <span>{companyCopyNotice.message}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCompanyCopyNotice(null)}
                      className="p-1 shrink-0 cursor-pointer"
                      aria-label="Dismiss notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {companyInvites.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No company-wide invite links yet. Choose a role above and click Create &amp; Copy Link to invite teammates into this workspace.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-color)] border border-[var(--border-color)] rounded-lg overflow-hidden">
                    {companyInvites.map((inv) => {
                      const url = buildCompanyInviteUrl(inv.companyCode, inv.token);
                      const grantsAdmin = isAdminRoleName(inv.defaultRole);
                      const isCopied = copiedInviteToken === inv.token;
                      const isCopyBlocked = inviteCopyBlockedToken === inv.token;
                      return (
                        <div
                          key={inv.token}
                          className="p-3.5 bg-[var(--bg-surface)] flex flex-col gap-2.5 text-xs"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {inv.defaultRole}
                              </span>
                              <StatusBadge tone={grantsAdmin ? 'warning' : 'info'}>
                                {grantsAdmin ? 'Admin Role' : 'Staff Role'}
                              </StatusBadge>
                              <StatusBadge tone={inv.active ? 'success' : 'warning'}>
                                {inv.active ? 'Active' : 'Revoked'}
                              </StatusBadge>
                              <span className="text-xs font-mono-tech text-[var(--text-muted)]">
                                All Sections
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {inv.active && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyInviteUrl(
                                      url,
                                      inv.token,
                                      'company',
                                      `Company invite link (${inv.defaultRole}) copied to clipboard.`
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] border text-xs font-semibold min-h-[36px] cursor-pointer transition-colors ${
                                    isCopied
                                      ? 'cmms-badge-success border-transparent'
                                      : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] text-[var(--text-primary)]'
                                  }`}
                                >
                                  {isCopied ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{isCopied ? 'Copied' : 'Copy'}</span>
                                </button>
                              )}
                              {inv.active && onRevokeCompanyInvite && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setCompanyCopyNotice(null);
                                    try {
                                      await onRevokeCompanyInvite(inv.token);
                                      setCompanyCopyNotice({
                                        tone: 'success',
                                        message: `Revoked company invite for ${inv.defaultRole}.`,
                                      });
                                    } catch (err: any) {
                                      setCompanyCopyNotice({
                                        tone: 'error',
                                        message:
                                          err?.message || 'Could not revoke company invite link.',
                                      });
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] cmms-badge-critical text-xs font-semibold min-h-[36px] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Revoke</span>
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            ref={(el) => {
                              inviteInputRefs.current[inv.token] = el;
                            }}
                            type="text"
                            readOnly
                            value={url}
                            aria-label={`Company invite link for ${inv.defaultRole}`}
                            onFocus={(e) => e.currentTarget.select()}
                            onClick={(e) => e.currentTarget.select()}
                            className={`w-full cmms-input font-mono-tech text-xs min-h-[36px] py-1.5 select-all ${
                              isCopyBlocked
                                ? 'border-[var(--accent-color)] ring-2 ring-[var(--accent-color)]/30'
                                : ''
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section-Wise Invite Links Manager (Company Creator / Admin Only) */}
          {isCompanyAdmin && onCreateSectionInvite && (
            <div className="cmms-card overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[var(--accent-color)]" />
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                      Section-Wise Invite Links
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Share a section link so teammates join this exact company without creating duplicates.
                    </p>
                  </div>
                </div>
                <StatusBadge tone="info">{sectionInvites.filter((i) => i.active).length} Active</StatusBadge>
              </div>

              <div className="p-5 space-y-4">
                {data.sections.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Create at least one plant section in Assets before generating a section invite link.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Target Section
                      </label>
                      <select
                        value={inviteSectionId || data.sections[0]?.id || 0}
                        onChange={(e) => setInviteSectionId(Number(e.target.value))}
                        className="w-full cmms-input text-xs min-h-[42px]"
                      >
                        {data.sections.map((sec) => (
                          <option key={sec.id} value={sec.id}>
                            {sec.code} — {sec.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Default Non-Admin Role
                      </label>
                      <select
                        value={inviteDefaultRole}
                        onChange={(e) => setInviteDefaultRole(e.target.value)}
                        className="w-full cmms-input text-xs min-h-[42px]"
                      >
                        {nonAdminRoles.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={inviteCreating}
                      onClick={async () => {
                        const targetId = inviteSectionId || data.sections[0]?.id || 0;
                        if (!targetId) return;
                        setInviteCreating(true);
                        setSectionCopyNotice(null);
                        try {
                          const result = await onCreateSectionInvite(targetId, inviteDefaultRole);
                          if (result?.invite) {
                            applyInviteCopyOutcome(
                              result.invite.token,
                              result.copied,
                              'section',
                              `Section invite link for ${result.invite.sectionName} created & copied to clipboard.`
                            );
                          }
                        } catch (err: any) {
                          setSectionCopyNotice({
                            tone: 'error',
                            message: err?.message || 'Could not create invite link.',
                          });
                        } finally {
                          setInviteCreating(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer"
                    >
                      <Link2 className="w-4 h-4" />
                      <span>{inviteCreating ? 'Generating...' : 'Create & Copy Link'}</span>
                    </button>
                  </div>
                )}

                {sectionCopyNotice && (
                  <div
                    role="status"
                    className={`p-3 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 ${
                      sectionCopyNotice.tone === 'success'
                        ? 'cmms-badge-success'
                        : sectionCopyNotice.tone === 'warning'
                          ? 'cmms-badge-warning'
                          : 'cmms-badge-critical'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {sectionCopyNotice.tone === 'success' && (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      )}
                      <span>{sectionCopyNotice.message}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSectionCopyNotice(null)}
                      className="p-1 shrink-0 cursor-pointer"
                      aria-label="Dismiss notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {sectionInvites.length > 0 && (
                  <div className="divide-y divide-[var(--border-color)] border border-[var(--border-color)] rounded-lg overflow-hidden">
                    {sectionInvites.map((inv) => {
                      const url = buildSectionInviteUrl(inv.companyCode, inv.sectionId, inv.token);
                      const isCopied = copiedInviteToken === inv.token;
                      const isCopyBlocked = inviteCopyBlockedToken === inv.token;
                      return (
                        <div
                          key={inv.token}
                          className="p-3.5 bg-[var(--bg-surface)] flex flex-col gap-2.5 text-xs"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {inv.sectionCode ? `${inv.sectionCode} — ` : ''}
                                {inv.sectionName}
                              </span>
                              <StatusBadge tone={inv.active ? 'success' : 'warning'}>
                                {inv.active ? 'Active' : 'Revoked'}
                              </StatusBadge>
                              <span className="text-xs font-mono-tech text-[var(--text-muted)]">
                                Role: {inv.defaultRole}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {inv.active && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyInviteUrl(
                                      url,
                                      inv.token,
                                      'section',
                                      `Section invite link (${inv.sectionName}) copied to clipboard.`
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] border text-xs font-semibold min-h-[36px] cursor-pointer transition-colors ${
                                    isCopied
                                      ? 'cmms-badge-success border-transparent'
                                      : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] text-[var(--text-primary)]'
                                  }`}
                                >
                                  {isCopied ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{isCopied ? 'Copied' : 'Copy'}</span>
                                </button>
                              )}
                              {inv.active && onRevokeSectionInvite && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setSectionCopyNotice(null);
                                    try {
                                      await onRevokeSectionInvite(inv.token);
                                      setSectionCopyNotice({
                                        tone: 'success',
                                        message: `Revoked invite for ${inv.sectionName}.`,
                                      });
                                    } catch (err: any) {
                                      setSectionCopyNotice({
                                        tone: 'error',
                                        message: err?.message || 'Could not revoke invite link.',
                                      });
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[6px] cmms-badge-critical text-xs font-semibold min-h-[36px] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Revoke</span>
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            ref={(el) => {
                              inviteInputRefs.current[inv.token] = el;
                            }}
                            type="text"
                            readOnly
                            value={url}
                            aria-label={`Section invite link for ${inv.sectionName}`}
                            onFocus={(e) => e.currentTarget.select()}
                            onClick={(e) => e.currentTarget.select()}
                            className={`w-full cmms-input font-mono-tech text-xs min-h-[36px] py-1.5 select-all ${
                              isCopyBlocked
                                ? 'border-[var(--accent-color)] ring-2 ring-[var(--accent-color)]/30'
                                : ''
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Create Department Modal */}
      <ModalShell
        isOpen={showDeptModal}
        onClose={() => setShowDeptModal(false)}
        title="Add Plant Department"
        subtitle="Top-level organizational folder for plant floor sections"
      >
        <form onSubmit={handleCreateDeptSubmit} className="space-y-4">
          {deptError && (
            <div className="p-3 rounded-lg cmms-badge-critical text-xs font-medium">{deptError}</div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Department Code *
              </label>
              <input
                required
                value={deptForm.code}
                onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                className="cmms-input font-mono-tech"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Department Name *
              </label>
              <input
                required
                placeholder="e.g. Mechanical Maintenance"
                value={deptForm.name}
                onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                className="cmms-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Department Head *
              </label>
              <input
                required
                placeholder="e.g. Engr. Tariqul Islam"
                value={deptForm.headName}
                onChange={(e) => setDeptForm({ ...deptForm, headName: e.target.value })}
                className="cmms-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Plant Building / Location *
              </label>
              <input
                required
                placeholder="e.g. Building A - Ground Floor"
                value={deptForm.location}
                onChange={(e) => setDeptForm({ ...deptForm, location: e.target.value })}
                className="cmms-input"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[var(--border-color)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  Assign Existing Sections (Optional)
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Move existing Sections into this new Department right away.
                </p>
              </div>
              {selectedDeptSectionIds.length > 0 && (
                <span className="text-xs font-mono-tech font-semibold text-[var(--accent-text)] tabular-nums">
                  {selectedDeptSectionIds.length} selected
                </span>
              )}
            </div>

            {data.sections.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-2">
                No existing Sections in this workspace yet. You can link them later inside this Department.
              </p>
            ) : (
              <>
                {data.sections.length > 4 && (
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={deptSectionSearch}
                      onChange={(e) => setDeptSectionSearch(e.target.value)}
                      placeholder="Filter sections by code, name, or department..."
                      className="w-full cmms-input pl-8 pr-3 py-2 text-xs min-h-[38px]"
                    />
                  </div>
                )}

                <div className="max-h-56 overflow-y-auto rounded-[6px] border border-[var(--border-color)] divide-y divide-[var(--border-color)] bg-[var(--bg-surface)]">
                  {filteredDeptModalSections.length === 0 ? (
                    <div className="p-3 text-xs text-[var(--text-muted)]">
                      No matching Sections found.
                    </div>
                  ) : (
                    filteredDeptModalSections.map((sec) => {
                      const checked = selectedDeptSectionIds.includes(sec.id);
                      const currentDeptName = getSectionCurrentDeptName(sec.departmentId);
                      return (
                        <label
                          key={sec.id}
                          className={`flex items-center gap-3 p-2.5 cursor-pointer transition-colors ${
                            checked ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-secondary)]/60'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedDeptSectionIds((prev) =>
                                prev.includes(sec.id)
                                  ? prev.filter((id) => id !== sec.id)
                                  : [...prev, sec.id]
                              )
                            }
                            className="w-4 h-4 accent-[var(--accent-color)] shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono-tech text-xs font-semibold text-[var(--accent-text)]">
                                {sec.code}
                              </span>
                              <span className="text-xs font-normal text-[var(--text-primary)] truncate">
                                {sec.name}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--text-muted)] truncate">
                              {currentDeptName
                                ? `Currently in: ${currentDeptName}`
                                : 'Unassigned'}
                              {sec.floorZone ? ` · ${sec.floorZone}` : ''}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
            <button
              type="button"
              onClick={() => setShowDeptModal(false)}
              className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={deptSubmitting}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer"
            >
              {deptSubmitting
                ? 'Saving...'
                : selectedDeptSectionIds.length > 0
                ? `Save Department (${selectedDeptSectionIds.length})`
                : 'Save Department'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Add Existing Sections Modal (Inside Department) */}
      <ModalShell
        isOpen={showAssignSectionsModal && Boolean(selectedDept)}
        onClose={() => setShowAssignSectionsModal(false)}
        title="Add Existing Sections"
        subtitle={
          selectedDept
            ? `Select plant floor Sections to assign into ${selectedDept.name}`
            : 'Assign existing Sections'
        }
      >
        <form onSubmit={handleAssignSectionsSubmit} className="space-y-4">
          {assignError && (
            <div className="p-3 rounded-[6px] cmms-badge-critical text-xs font-medium">
              {assignError}
            </div>
          )}

          {data.sections.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-2">
              No existing Sections found in this workspace. Create Sections in Asset Management first.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={assignSectionSearch}
                    onChange={(e) => setAssignSectionSearch(e.target.value)}
                    placeholder="Search sections by code, name, or department..."
                    className="w-full cmms-input pl-8 pr-3 py-2 text-xs min-h-[38px]"
                  />
                </div>
                {assignSectionIds.length > 0 && (
                  <span className="text-xs font-mono-tech font-semibold text-[var(--accent-text)] tabular-nums shrink-0">
                    {assignSectionIds.length} selected
                  </span>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto rounded-[6px] border border-[var(--border-color)] divide-y divide-[var(--border-color)] bg-[var(--bg-surface)]">
                {filteredAssignModalSections.length === 0 ? (
                  <div className="p-3 text-xs text-[var(--text-muted)]">
                    No matching Sections found.
                  </div>
                ) : (
                  filteredAssignModalSections.map((sec) => {
                    const alreadyHere = selectedDept ? sec.departmentId === selectedDept.id : false;
                    const checked = alreadyHere || assignSectionIds.includes(sec.id);
                    const currentDeptName = getSectionCurrentDeptName(sec.departmentId);
                    return (
                      <label
                        key={sec.id}
                        className={`flex items-center gap-3 p-3 transition-colors ${
                          alreadyHere
                            ? 'opacity-65 cursor-not-allowed bg-[var(--bg-secondary)]/40'
                            : checked
                            ? 'bg-[var(--accent-soft)] cursor-pointer'
                            : 'hover:bg-[var(--bg-secondary)]/60 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={alreadyHere}
                          checked={checked}
                          onChange={() => {
                            if (alreadyHere) return;
                            setAssignSectionIds((prev) =>
                              prev.includes(sec.id)
                                ? prev.filter((id) => id !== sec.id)
                                : [...prev, sec.id]
                            );
                          }}
                          className="w-4 h-4 accent-[var(--accent-color)] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <AssetCategorySymbol category="section" size="row" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono-tech text-xs font-semibold text-[var(--accent-text)]">
                              {sec.code}
                            </span>
                            <span className="text-xs font-normal text-[var(--text-heading)] truncate">
                              {sec.name}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                            {alreadyHere
                              ? 'Already in this Department'
                              : currentDeptName
                              ? `Currently in: ${currentDeptName}`
                              : 'Unassigned'}
                            {sec.floorZone ? ` · ${sec.floorZone}` : ''}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
            <button
              type="button"
              onClick={() => setShowAssignSectionsModal(false)}
              className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={assignSubmitting || assignSectionIds.length === 0}
              className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] disabled:opacity-50 cursor-pointer"
            >
              {assignSubmitting
                ? 'Assigning...'
                : assignSectionIds.length > 0
                ? `Add Selected Sections (${assignSectionIds.length})`
                : 'Add Selected Sections'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
};

interface ActivityLogScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
}

export const ActivityLogScreen: React.FC<ActivityLogScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
}) => {
  const [filterModule, setFilterModule] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const modules = ['ALL', 'Assets', 'Maintenance', 'Store', 'Procurement', 'Auth/Sync', 'RLS Policy'];

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.activityLogs.filter((l) => {
      const matchMod = filterModule === 'ALL' || l.module === filterModule;
      const matchSearch =
        !q ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.entityCode.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q);
      return matchMod && matchSearch;
    });
  }, [data.activityLogs, filterModule, searchQuery]);

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[
          { id: 'activity', label: 'Activity Audit Log' },
          ...(filterModule !== 'ALL' ? [{ id: 'mod', label: filterModule }] : []),
        ]}
        onBack={
          filterModule !== 'ALL'
            ? () => setFilterModule('ALL')
            : onNavigate
            ? () => onNavigate('dashboard')
            : undefined
        }
        rightSlot={
          <span className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
            {filtered.length} Event{filtered.length === 1 ? '' : 's'}
          </span>
        }
      />

      <PageHeader
        title="Activity Audit Log"
        description="Chronological log of plant changes and approvals."
        icon={<Activity className="w-5 h-5" />}
      />

      {/* Module Filters + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="overflow-x-auto no-scrollbar flex items-center gap-1.5">
          {modules.map((m) => {
            const active = filterModule === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setFilterModule(m)}
                className={`px-3 py-2 rounded-[6px] text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors min-h-[40px] cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search actor, entity code, details..."
            className="cmms-input !pl-9 !pr-8 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="cmms-card overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Activity className="w-6 h-6" />}
            title="No Matching Activity Logs"
            description="Adjust your module filter or search query to inspect recorded plant actions."
          />
        ) : (
          <>
            <div className="md:hidden divide-y divide-[var(--border-color)]">
              {filtered.map((log) => (
                <div key={log.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tech font-semibold text-emerald-600 dark:text-emerald-400">
                      {log.action}
                    </span>
                    <StatusBadge tone="neutral">{log.module}</StatusBadge>
                  </div>
                  <div className="text-[var(--text-primary)] font-medium">{log.details}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tech text-[var(--text-secondary)]">
                    <span className="text-[var(--accent-text)] truncate">{log.actorEmail}</span>
                    <span>{log.entityCode}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-xs font-medium text-[var(--text-muted)]">
                    <th className="py-3 px-4">Action &amp; Details</th>
                    <th className="py-3 px-4">Module</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4 text-right">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)] text-xs">
                  {filtered.map((log) => (
                    <tr key={log.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--text-primary)]">{log.details}</div>
                        <div className="text-xs font-mono-tech text-emerald-600 dark:text-emerald-400">
                          {log.action}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge tone="neutral">{log.module}</StatusBadge>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono-tech text-xs text-[var(--text-primary)]">
                          {log.actorEmail}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">{log.actorRole}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tech text-[var(--accent-text)]">
                        {log.entityCode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface ReportsScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number) => void;
}

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onOpenMachineFolder,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  });

  // Filter or summarize logs for the selected month (YYYY-MM)
  const monthlyBreakdowns = useMemo(() => {
    return data.breakdownLogs.filter((b) => {
      const d = b.reportedAt ? new Date(b.reportedAt) : new Date();
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return ym === selectedMonth;
    });
  }, [data.breakdownLogs, selectedMonth]);

  const monthlyPurchases = useMemo(() => {
    return data.purchaseHistory.filter((p) => {
      const d = p.orderDate ? new Date(p.orderDate) : new Date();
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return ym === selectedMonth;
    });
  }, [data.purchaseHistory, selectedMonth]);

  const totalDowntime = monthlyBreakdowns.reduce((acc, b) => acc + b.downtimeMinutes, 0);
  const mttrMinutes =
    monthlyBreakdowns.length > 0 ? Math.round(totalDowntime / monthlyBreakdowns.length) : 0;
  const totalOperatingHours = data.machines.reduce(
    (acc, m) => acc + getEffectiveMachineRunningHours(m),
    0
  );
  const mtbfHours =
    data.breakdownLogs.length > 0
      ? Math.round(totalOperatingHours / data.breakdownLogs.length)
      : Math.round(totalOperatingHours);

  const inventoryValue = data.spareStock.reduce((acc, st) => {
    const part = data.spareParts.find((p) => p.id === st.sparePartId);
    return acc + st.quantityOnHand * (part?.unitCost || 0);
  }, 0);

  const monthlySpend = monthlyPurchases.reduce((acc, p) => acc + p.totalAmount, 0);
  const totalPurchaseSpend = data.purchaseHistory.reduce((acc, p) => acc + p.totalAmount, 0);

  const handleDownloadCsv = () => {
    const csvRows = [
      ['MAINTEX Monthly Summary Report', selectedMonth],
      ['Company', companyName || companyCode || 'Workspace'],
      [],
      ['Metric', 'Value'],
      ['Selected Month', selectedMonth],
      ['Total Assets Tracked', data.machines.length],
      ['Monthly Breakdowns', monthlyBreakdowns.length],
      ['Monthly Downtime (min)', totalDowntime],
      ['Monthly MTTR (min)', mttrMinutes],
      ['Estimated MTBF (hrs)', mtbfHours],
      ['MRO Store Valuation ($)', inventoryValue],
      ['Monthly PO Spend ($)', monthlySpend],
      ['Total PO Spend ($)', totalPurchaseSpend],
      [],
      ['Breakdown ID', 'Asset ID', 'Failure Mode', 'Downtime (min)', 'Status'],
      ...monthlyBreakdowns.map((b) => [
        b.ticketCode,
        b.machineId,
        `"${b.failureMode.replace(/"/g, '""')}"`,
        b.downtimeMinutes,
        b.status,
      ]),
    ];

    const csvContent = 'data:text/csv;charset=utf-8,' + csvRows.map((e) => e.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `maintex-monthly-summary-${selectedMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[{ id: 'reports', label: 'Reports & Reliability' }]}
        onBack={onNavigate ? () => onNavigate('dashboard') : undefined}
        rightSlot={
          <span className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
            {data.machines.length} Assets Tracked
          </span>
        }
      />

      <PageHeader
        title="Reliability & Analytics"
        description="MTBF, MTTR, inventory valuation, and machine health."
        icon={<BarChart3 className="w-5 h-5" />}
      />

      {/* Monthly Summary Export Bar */}
      <div className="cmms-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--accent-color)]">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-heading)]">
              Downloadable Monthly Summary Report
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Select a month to export CSV spreadsheet or print official PDF summary.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor="report-month-picker" className="text-xs font-semibold text-[var(--text-secondary)]">
              Month:
            </label>
            <input
              id="report-month-picker"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-mono-tech cursor-pointer focus:outline-none focus:border-[var(--accent-color)]"
            />
          </div>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-[var(--accent-color)]" />
            <span>Download CSV</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Print / PDF Report</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="cmms-card p-5">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            Mean Time Between Failures (MTBF)
          </div>
          <div className="text-2xl font-semibold font-mono-tech text-[var(--accent-text)] mt-2 tabular-nums">
            {mtbfHours.toLocaleString()} hrs
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
            Across {data.machines.length} machines
          </div>
        </div>

        <div className="cmms-card p-5">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            Mean Time To Repair (MTTR)
          </div>
          <div className="text-2xl font-semibold font-mono-tech text-amber-500 mt-2 tabular-nums">
            {mttrMinutes} min
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
            Total Downtime: {totalDowntime.toLocaleString()} min
          </div>
        </div>

        <div className="cmms-card p-5">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            MRO Store Valuation
          </div>
          <div className="text-2xl font-semibold font-mono-tech text-emerald-500 mt-2 tabular-nums">
            ${inventoryValue.toLocaleString()}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
            {data.spareStock.reduce((s, x) => s + x.quantityOnHand, 0)} units in bins
          </div>
        </div>

        <div className="cmms-card p-5">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            Committed PO Spend
          </div>
          <div className="text-2xl font-semibold font-mono-tech text-[var(--text-heading)] mt-2 tabular-nums">
            ${totalPurchaseSpend.toLocaleString()}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
            {data.purchaseHistory.length} Purchase Orders issued
          </div>
        </div>
      </div>

      {/* Reliability Breakdown by Machine */}
      <div className="cmms-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--accent-color)]" />
            <h3 className="text-sm font-semibold text-[var(--text-heading)]">
              Machine Reliability & Cost Breakdown
            </h3>
          </div>
          <span className="text-xs text-[var(--text-secondary)]">
            Click a machine to open its asset folder
          </span>
        </div>

        {data.machines.length === 0 ? (
          <EmptyState
            icon={<Cpu className="w-6 h-6" />}
            title="No Machine Telemetry Available"
            description="Register machines inside Asset Management to compute reliability scores and cost rollups."
            actionLabel={onNavigate ? 'Go to Asset Management' : undefined}
            onAction={onNavigate ? () => onNavigate('assets') : undefined}
          />
        ) : (
          <div className="divide-y divide-[var(--border-color)]">
            {data.machines.map((m) => {
              const mHistCost = data.machineHistory
                .filter((h) => h.machineId === m.id)
                .reduce((s, h) => s + h.costIncurred, 0);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (onOpenMachineFolder) onOpenMachineFolder(m.id);
                    else if (onNavigate) onNavigate('assets');
                  }}
                  className="w-full text-left px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--bg-secondary)]/50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-normal text-[var(--text-heading)] truncate">
                      {m.name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono-tech mt-0.5 tabular-nums">
                      {formatRunningHours(getEffectiveMachineRunningHours(m), 1)} hr &middot; $
                      {mHistCost.toLocaleString()} repair cost
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="w-36 h-2.5 bg-[var(--bg-secondary)] rounded-[2px] overflow-hidden border border-[var(--border-color)]">
                      <div
                        className={`h-full ${
                          m.healthScore >= 85
                            ? 'bg-emerald-500'
                            : m.healthScore >= 70
                            ? 'bg-amber-500'
                            : 'bg-red-500'
                        }`}
                        style={{ width: `${m.healthScore}%` }}
                      />
                    </div>
                    <span className="font-mono-tech text-xs font-semibold text-[var(--text-primary)] w-12 text-right tabular-nums">
                      {m.healthScore}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface DocumentsScreenProps {
  data: PlantStateData;
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
  onOpenMachineFolder?: (machineId: number) => void;
  onCreateDocument: (payload: any) => Promise<void>;
}

export const DocumentsScreen: React.FC<DocumentsScreenProps> = ({
  data,
  companyName,
  companyCode,
  onNavigate,
  onOpenMachineFolder,
  onCreateDocument,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [formStep, setFormStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [docForm, setDocForm] = useState({
    docCode: `DOC-SOP-${105 + data.documents.length}`,
    title: '',
    category: 'SOP Manual',
    machineId: data.machines[0]?.id || 0,
    fileFormat: 'PDF',
    fileSizeKb: 2450,
    version: 'v1.0',
    rlsAccessRole: 'All Maintenance & Production',
  });

  const categories = ['ALL', 'SOP Manual', 'Electrical Schematic', 'CAD Drawing', 'OEM Warranty'];

  const filteredDocs = useMemo(() => {
    if (categoryFilter === 'ALL') return data.documents;
    return data.documents.filter((d) => d.category === categoryFilter);
  }, [data.documents, categoryFilter]);

  const openModal = () => {
    setDocForm({
      docCode: `DOC-SOP-${105 + data.documents.length}`,
      title: '',
      category: 'SOP Manual',
      machineId: data.machines[0]?.id || 0,
      fileFormat: 'PDF',
      fileSizeKb: 2450,
      version: 'v1.0',
      rlsAccessRole: 'All Maintenance & Production',
    });
    setFormStep(0);
    setFormError(null);
    setShowModal(true);
  };

  const handleNextStep = () => {
    setFormError(null);
    if (!docForm.docCode.trim() || !docForm.title.trim()) {
      setFormError('Document code and title are required.');
      return;
    }
    setFormStep(1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!docForm.version.trim()) {
      setFormError('Version tag is required (e.g. v1.0).');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateDocument({
        ...docForm,
        docCode: docForm.docCode.trim(),
        title: docForm.title.trim(),
        machineId: Number(docForm.machineId) || null,
        fileSizeKb: Number(docForm.fileSizeKb) || 100,
      });
      setShowModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to register document metadata.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[
          { id: 'documents', label: 'Engineering Documents' },
          ...(categoryFilter !== 'ALL' ? [{ id: 'cat', label: categoryFilter }] : []),
        ]}
        onBack={
          categoryFilter !== 'ALL'
            ? () => setCategoryFilter('ALL')
            : onNavigate
            ? () => onNavigate('dashboard')
            : undefined
        }
        rightSlot={
          <span className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
            {filteredDocs.length} Document{filteredDocs.length === 1 ? '' : 's'}
          </span>
        }
      />

      <PageHeader
        title="Engineering Documents"
        description="SOPs, schematics, CAD drawings, and manuals."
        icon={<FileText className="w-5 h-5" />}
        actions={
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Register Document</span>
          </button>
        }
      />

      {/* Category Filter */}
      <div className="overflow-x-auto no-scrollbar flex items-center gap-1.5">
        {categories.map((cat) => {
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-2 rounded-[6px] text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors min-h-[40px] cursor-pointer ${
                active
                  ? 'bg-[var(--accent-color)] text-[var(--on-accent)] border-[var(--accent-color)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {filteredDocs.length === 0 ? (
        <div className="cmms-card">
          <EmptyState
            icon={<FileText className="w-6 h-6" />}
            title="No Documents Registered"
            description="Store SOPs, electrical schematics, and machine manuals linked to your plant equipment."
            actionLabel="Register Document"
            onAction={openModal}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredDocs.map((doc) => {
            const machine = data.machines.find((m) => m.id === doc.machineId);
            return (
              <div key={doc.id} className="cmms-card p-4 flex flex-col justify-between gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-[15px] font-semibold text-[var(--text-heading)]">{doc.title}</h3>
                    <StatusBadge tone="neutral">
                      {doc.category} &middot; {doc.version}
                    </StatusBadge>
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    <span className="font-mono-tech">{doc.docCode}</span>
                    <span> &middot; </span>
                    {machine && onOpenMachineFolder ? (
                      <button
                        type="button"
                        onClick={() => onOpenMachineFolder(machine.id)}
                        className="font-normal text-[var(--accent-text)] hover:underline cursor-pointer"
                      >
                        {machine.name}
                      </button>
                    ) : (
                      <span>{machine ? machine.name : 'Plant-Wide'}</span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <span className="font-mono-tech tabular-nums">
                    {doc.fileFormat} &middot; {(doc.fileSizeKb / 1024).toFixed(1)} MB
                  </span>
                  <span>{doc.rlsAccessRole}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 2-Step Register Document Modal */}
      <ModalShell
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title="Register Engineering Document"
        subtitle="Catalog SOPs, CAD drawings, or OEM manuals in your plant repository"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <FormStepHeader
            steps={['Document Identity', 'Format & Permissions']}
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
                    Document Code *
                  </label>
                  <input
                    required
                    value={docForm.docCode}
                    onChange={(e) => setDocForm({ ...docForm, docCode: e.target.value })}
                    className="cmms-input font-mono-tech"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Category *
                  </label>
                  <select
                    value={docForm.category}
                    onChange={(e) => setDocForm({ ...docForm, category: e.target.value })}
                    className="cmms-input cursor-pointer"
                  >
                    <option value="SOP Manual">SOP Manual</option>
                    <option value="Electrical Schematic">Electrical Schematic</option>
                    <option value="CAD Drawing">CAD Drawing</option>
                    <option value="OEM Warranty">OEM Warranty</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Document Title *
                </label>
                <input
                  required
                  value={docForm.title}
                  onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                  placeholder="e.g. Siemens SINAMICS S120 Servo Fault Diagnostics Manual"
                  className="cmms-input"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Linked Machine
                </label>
                <select
                  value={docForm.machineId}
                  onChange={(e) => setDocForm({ ...docForm, machineId: Number(e.target.value) })}
                  className="cmms-input cursor-pointer"
                >
                  <option value={0}>Plant-Wide General Document</option>
                  {data.machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-color)]">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] cursor-pointer"
                >
                  Next: Format & Permissions
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    File Format
                  </label>
                  <select
                    value={docForm.fileFormat}
                    onChange={(e) => setDocForm({ ...docForm, fileFormat: e.target.value })}
                    className="cmms-input cursor-pointer"
                  >
                    <option value="PDF">PDF</option>
                    <option value="DWG">DWG</option>
                    <option value="DXF">DXF</option>
                    <option value="XLSX">XLSX</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Version *
                  </label>
                  <input
                    required
                    value={docForm.version}
                    onChange={(e) => setDocForm({ ...docForm, version: e.target.value })}
                    placeholder="v1.0"
                    className="cmms-input font-mono-tech"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    File Size (KB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={docForm.fileSizeKb}
                    onChange={(e) =>
                      setDocForm({ ...docForm, fileSizeKb: Number(e.target.value) })
                    }
                    className="cmms-input font-mono-tech"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Access Level
                </label>
                <select
                  value={docForm.rlsAccessRole}
                  onChange={(e) => setDocForm({ ...docForm, rlsAccessRole: e.target.value })}
                  className="cmms-input cursor-pointer"
                >
                  <option value="All Maintenance & Production">All Maintenance & Production</option>
                  <option value="Maintenance Engineers Only">Maintenance Engineers Only</option>
                  <option value="Plant Admin Only">Plant Admin Only</option>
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
                  className="px-4 py-2 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Saving...' : 'Save Document'}
                </button>
              </div>
            </div>
          )}
        </form>
      </ModalShell>
    </div>
  );
};
