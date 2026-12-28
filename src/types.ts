export type NavSectionId =
  | 'dashboard'
  | 'companies'
  | 'assets'
  | 'maintenance'
  | 'complaints'
  | 'store'
  | 'procurement'
  | 'alerts'
  | 'users'
  | 'activity'
  | 'reports'
  | 'documents'
  | 'settings'
  | 'update-requests'
  | 'instructions'
  | 'energy';

export const SUPER_ADMIN_EMAILS = ['mdmahfuj0987@gmail.com'] as const;

export interface CompanyDirectoryItem {
  companyCode: string;
  companyName: string;
  plantLocation?: string;
  plantAdmins: string[];
  userCount: number;
  departmentCount: number;
  machineCount: number;
  openBreakdowns: number;
  sparePartCount: number;
  lastActiveAt: string;
}

export const ONBOARDING_ROLES = [
  'Plant Manager',
  'Maintenance Officer',
  'Technician',
  'Store Keeper',
] as const;

export type PresetPlantRole = (typeof ONBOARDING_ROLES)[number];
export type OnboardingRole = string;

export const CUSTOM_ROLE_SENTINEL = '__CUSTOM__';

export const ONBOARDING_SHIFTS = ['A', 'B', 'C', 'General'] as const;

export type OnboardingShift = (typeof ONBOARDING_SHIFTS)[number];

export const PLANT_ROLES = [
  'Plant Manager',
  'Department Head',
  'Maintenance Officer',
  'Technician',
  'Store Keeper',
  'Sub Assistant Engineer',
  'Asst. Engineer',
  'Asst Manager',
  'AGM',
  'Deputy Manager',
  'DGM',
  'GM',
] as const;

const ADMIN_ROLE_SET = new Set([
  'AGM',
  'Deputy Manager',
  'DGM',
  'GM',
  'Department Head',
  'Plant Admin',
  'System Admin',
  'Plant Manager',
]);

export function isAdminRoleName(role?: string | null): boolean {
  const clean = (role || '').trim();
  if (!clean) return false;
  return ADMIN_ROLE_SET.has(clean);
}

export function sanitizePlantRole(role?: string | null): string {
  const clean = (role || '').trim().slice(0, 80);
  if (!clean || clean === CUSTOM_ROLE_SENTINEL) {
    return PLANT_ROLES[0];
  }
  return clean;
}

export function mergeAvailableRoles(
  customRoles?: readonly (string | undefined | null)[],
  extraRoles?: readonly (string | undefined | null)[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of [PLANT_ROLES as readonly string[], customRoles || [], extraRoles || []]) {
    for (const raw of list) {
      const clean = (raw || '').trim().slice(0, 80);
      if (!clean || clean === CUSTOM_ROLE_SENTINEL) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
  }
  return out;
}

export const PLANT_SHIFTS = [
  'G Shift (8:00 AM - 5:00 PM)',
  'A Shift (6:00 AM - 2:00 PM)',
  'B Shift (2:00 PM - 10:00 PM)',
  'C Shift (10:00 PM - 6:00 AM)',
] as const;

export function normalizeShiftLabel(raw?: string | null): string {
  const s = (raw || '').trim();
  if (!s) return PLANT_SHIFTS[0];
  const lower = s.toLowerCase();
  if (
    lower === 'general' ||
    lower === 'g' ||
    lower.includes('general') ||
    lower.startsWith('g shift') ||
    lower.includes('09:00') ||
    lower.includes('8:00 am - 5')
  ) {
    return 'G Shift (8:00 AM - 5:00 PM)';
  }
  if (
    lower === 'a' ||
    lower.includes('shift a') ||
    lower.startsWith('a shift') ||
    lower.includes('06:00 - 14:00') ||
    lower.includes('6:00 am - 2:00 pm')
  ) {
    return 'A Shift (6:00 AM - 2:00 PM)';
  }
  if (
    lower === 'b' ||
    lower.includes('shift b') ||
    lower.startsWith('b shift') ||
    lower.includes('14:00 - 22:00') ||
    lower.includes('2:00 pm - 10:00 pm')
  ) {
    return 'B Shift (2:00 PM - 10:00 PM)';
  }
  if (
    lower === 'c' ||
    lower.includes('shift c') ||
    lower.startsWith('c shift') ||
    lower.includes('22:00 - 06:00') ||
    lower.includes('10:00 pm - 6:00 am')
  ) {
    return 'C Shift (10:00 PM - 6:00 AM)';
  }
  return PLANT_SHIFTS[0];
}

export function toOnboardingShiftCode(raw?: string | null): OnboardingShift {
  const normalized = normalizeShiftLabel(raw);
  if (normalized.startsWith('A Shift')) return 'A';
  if (normalized.startsWith('B Shift')) return 'B';
  if (normalized.startsWith('C Shift')) return 'C';
  return 'General';
}

export interface CompanyWorkspaceProfile {
  companyCode: string;
  companyName: string;
  selectedRole: string;
  selectedShift: string;
}

export interface FactoryProfileItem {
  companyCode: string;
  companyName: string;
  sector: string;
  plantLocation: string;
}

export const REGISTERED_FACTORIES: FactoryProfileItem[] = [];

export interface Department {
  id: number;
  companyCode?: string;
  code: string;
  name: string;
  headName: string;
  location: string;
}

export interface SectionInvite {
  token: string;
  companyCode: string;
  companyName: string;
  sectionId: number;
  sectionCode: string;
  sectionName: string;
  defaultRole: string;
  createdByUid: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyInvite {
  token: string;
  companyCode: string;
  companyName: string;
  defaultRole: string;
  createdByUid: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AssetQuickAddType = 'section' | 'machine' | 'component' | 'spare_part';

export interface PlantUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  companyCode?: string;
  companyName?: string;
  role: string;
  departmentId: number | null;
  assignedSectionIds?: number[];
  inviteToken?: string;
  phone: string;
  shift: string;
  rlsPolicyLevel: string;
  status?: 'Active' | 'Suspended' | string;
  createdAt?: string;
  lastSyncedAt: string;
}

export function isMemberSectionScoped(
  user?: PlantUser | null,
  isCompanyOwnerOrSuper: boolean = false
): boolean {
  if (!user || isCompanyOwnerOrSuper) return false;
  if (isAdminRoleName(user.role)) return false;
  return Array.isArray(user.assignedSectionIds) && user.assignedSectionIds.length > 0;
}

export function canEditSectionForUser(
  sectionId: number | null | undefined,
  user?: PlantUser | null,
  isCompanyOwnerOrSuper: boolean = false
): boolean {
  if (!isMemberSectionScoped(user, isCompanyOwnerOrSuper)) return true;
  if (!sectionId) return false;
  return (user!.assignedSectionIds || []).includes(sectionId);
}

export interface Section {
  id: number;
  code: string;
  name: string;
  departmentId: number | null;
  supervisor: string;
  floorZone: string;
  status: string;
}

export const ASSET_TYPES = ['Machine', 'Engine'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export function sanitizeAssetType(raw?: string | null): AssetType {
  return (raw || '').trim().toLowerCase() === 'engine' ? 'Engine' : 'Machine';
}

export interface Machine {
  id: number;
  code: string;
  name: string;
  assetType?: AssetType;
  sectionId: number;
  manufacturer: string;
  modelNumber: string;
  serialNumber: string;
  criticality: string;
  status: string;
  operatingHours: number;
  lastStartedAt?: string | null;
  healthScore: number;
  installedDate: string;
}

export function getMachineActiveSessionElapsedHours(
  machine?: Pick<Machine, 'status' | 'lastStartedAt'> | null,
  nowMs: number = Date.now()
): number {
  if (!machine || machine.status !== 'Running' || !machine.lastStartedAt) return 0;
  const startedMs = Date.parse(machine.lastStartedAt);
  if (Number.isNaN(startedMs) || nowMs <= startedMs) return 0;
  return (nowMs - startedMs) / 3600000;
}

export function getEffectiveMachineRunningHours(
  machine: Pick<Machine, 'operatingHours' | 'status' | 'lastStartedAt'>,
  nowMs: number = Date.now()
): number {
  const base = Number(machine.operatingHours) || 0;
  const elapsedHours = getMachineActiveSessionElapsedHours(machine, nowMs);
  return Math.round((base + elapsedHours) * 10000) / 10000;
}

export function formatRunningHours(hours: number, decimals: number = 1): string {
  const safe = Number.isFinite(hours) ? hours : 0;
  return safe.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatElapsedSession(
  lastStartedAt?: string | null,
  nowMs: number = Date.now()
): string | null {
  if (!lastStartedAt) return null;
  const startedMs = Date.parse(lastStartedAt);
  if (Number.isNaN(startedMs) || nowMs < startedMs) return null;
  const totalSec = Math.floor((nowMs - startedMs) / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface ComponentItem {
  id: number;
  code: string;
  name: string;
  machineId: number;
  category: string;
  specification: string;
  quantity?: number;
  condition: string;
  installedDate: string;
  nameplatePartNumber?: string;
  lifetimeHours?: number;
  runningHours?: number;
  lastResetAt?: string;
  sortOrder?: number;
}

export type ComponentLifetimeState = 'none' | 'normal' | 'warning' | 'overdue';

export interface ComponentLifetimeStatus {
  runningHours: number;
  lifetimeHours: number;
  remainingHours: number;
  overdueHours: number;
  percentUsed: number;
  state: ComponentLifetimeState;
}

export function computeComponentLifetimeStatus(
  component: Pick<ComponentItem, 'runningHours' | 'lifetimeHours'>,
  effectiveRunningHoursOverride?: number
): ComponentLifetimeStatus {
  const rawRunning =
    effectiveRunningHoursOverride !== undefined
      ? effectiveRunningHoursOverride
      : component.runningHours;
  const runningHours = Math.max(0, Number(rawRunning) || 0);
  const lifetimeHours = Math.max(0, Number(component.lifetimeHours) || 0);
  if (lifetimeHours <= 0) {
    return {
      runningHours,
      lifetimeHours: 0,
      remainingHours: 0,
      overdueHours: 0,
      percentUsed: 0,
      state: 'none',
    };
  }
  const percentUsed = (runningHours / lifetimeHours) * 100;
  const remainingHours = lifetimeHours - runningHours;
  const overdueHours = runningHours > lifetimeHours ? runningHours - lifetimeHours : 0;
  const state: ComponentLifetimeState =
    runningHours >= lifetimeHours ? 'overdue' : percentUsed >= 85 ? 'warning' : 'normal';
  return {
    runningHours,
    lifetimeHours,
    remainingHours,
    overdueHours,
    percentUsed,
    state,
  };
}

export function getEffectiveComponentRunningHours(
  component: Pick<ComponentItem, 'machineId' | 'runningHours'>,
  machines: readonly Pick<Machine, 'id' | 'status' | 'lastStartedAt'>[],
  nowMs: number = Date.now()
): number {
  const base = Math.max(0, Number(component.runningHours) || 0);
  const parentMachine = machines.find((m) => m.id === component.machineId);
  const elapsed = getMachineActiveSessionElapsedHours(parentMachine, nowMs);
  return Math.round((base + elapsed) * 10000) / 10000;
}

export function generateDuplicateAssetEntries(
  baseCode: string,
  baseName: string,
  copyCount: number,
  existingCodes: string[]
): Array<{ code: string; name: string }> {
  const safeCount = Math.max(1, Math.min(20, Math.floor(Number(copyCount) || 1)));
  const cleanCode = (baseCode || 'AST-01').trim() || 'AST-01';
  const cleanName = (baseName || 'Asset Copy').trim() || 'Asset Copy';
  const used = new Set(existingCodes.map((c) => String(c || '').trim().toUpperCase()));
  const trailingMatch = cleanCode.match(/^(.*?)(\d+)$/);

  const results: Array<{ code: string; name: string }> = [];
  let seq = trailingMatch ? Number(trailingMatch[2]) + 1 : 1;

  for (let i = 0; i < safeCount; i++) {
    let candidate = '';
    let guard = 0;
    while (guard < 5000) {
      if (trailingMatch) {
        const prefix = trailingMatch[1];
        const width = trailingMatch[2].length;
        candidate = `${prefix}${String(seq).padStart(width, '0')}`;
      } else {
        candidate = `${cleanCode}-C${seq}`;
      }
      seq += 1;
      guard += 1;
      if (!used.has(candidate.toUpperCase())) {
        used.add(candidate.toUpperCase());
        break;
      }
    }
    const name = safeCount === 1 ? cleanName : `${cleanName} #${i + 1}`;
    results.push({ code: candidate || `${cleanCode}-${Date.now()}-${i}`, name });
  }
  return results;
}

export type SparePartLifecycleStatus = 'Active' | 'Phase-out / Obsolete' | 'Discontinued';

export interface SparePart {
  id: number;
  partNumber: string;
  name: string;
  manufacturer?: string;
  componentId: number | null;
  machineId: number | null;
  category: string;
  specification?: string;
  installedQty?: number;
  unit: string;
  unitCost: number;
  minStockLevel: number;
  leadTimeDays: number;
  lifecycleStatus?: SparePartLifecycleStatus;
  replacementPartNumber?: string;
  lastReplacedAt?: string;
  lifetimeHours?: number;
  runningHours?: number;
  lastResetAt?: string;
  sortOrder?: number;
}

export function getSparePartParentMachineId(
  part: Pick<SparePart, 'machineId' | 'componentId'>,
  components: readonly Pick<ComponentItem, 'id' | 'machineId'>[]
): number | null {
  if (part.componentId !== null && part.componentId !== undefined) {
    const comp = components.find((c) => c.id === part.componentId);
    if (comp?.machineId) return comp.machineId;
  }
  if (part.machineId !== null && part.machineId !== undefined && part.machineId > 0) {
    return part.machineId;
  }
  return null;
}

export function getEffectiveSparePartRunningHours(
  part: Pick<SparePart, 'machineId' | 'componentId' | 'runningHours'>,
  machines: readonly Pick<Machine, 'id' | 'status' | 'lastStartedAt'>[],
  components: readonly Pick<ComponentItem, 'id' | 'machineId'>[],
  nowMs: number = Date.now()
): number {
  const base = Math.max(0, Number(part.runningHours) || 0);
  const parentMachineId = getSparePartParentMachineId(part, components);
  if (!parentMachineId) return Math.round(base * 10000) / 10000;
  const parentMachine = machines.find((m) => m.id === parentMachineId);
  const elapsed = getMachineActiveSessionElapsedHours(parentMachine, nowMs);
  return Math.round((base + elapsed) * 10000) / 10000;
}

export function computeSparePartLifetimeStatus(
  part: Pick<SparePart, 'runningHours' | 'lifetimeHours'>,
  effectiveRunningHoursOverride?: number
): ComponentLifetimeStatus {
  return computeComponentLifetimeStatus(part, effectiveRunningHoursOverride);
}

/**
 * Atomically commits active elapsed running hours from a Running machine/engine
 * into the machine's `operatingHours` as well as all linked components' and
 * linked spare parts' `runningHours`, advancing `lastStartedAt` to `nowMs`.
 * Returns the elapsed hours committed (0 if not running or no elapsed time).
 */
export function commitMachineAndLinkedSessionHours(
  state: Pick<PlantStateData, 'machines' | 'components' | 'spareParts' | 'preventiveSchedules'>,
  machineId: number,
  nowMs: number = Date.now()
): number {
  const mch = state.machines.find((m) => m.id === machineId);
  if (!mch || mch.status !== 'Running' || !mch.lastStartedAt) {
    return 0;
  }
  const elapsedHours = getMachineActiveSessionElapsedHours(mch, nowMs);
  const nowIso = new Date(nowMs).toISOString();
  if (elapsedHours > 0) {
    mch.operatingHours =
      Math.round(((Number(mch.operatingHours) || 0) + elapsedHours) * 10000) / 10000;
    for (const cmp of state.components) {
      if (cmp.machineId === machineId) {
        cmp.runningHours =
          Math.round((Math.max(0, Number(cmp.runningHours) || 0) + elapsedHours) * 10000) / 10000;
      }
    }
    for (const sp of state.spareParts) {
      if (getSparePartParentMachineId(sp, state.components) === machineId) {
        sp.runningHours =
          Math.round((Math.max(0, Number(sp.runningHours) || 0) + elapsedHours) * 10000) / 10000;
      }
    }
  }
  mch.lastStartedAt = nowIso;
  const effectiveHr = getEffectiveMachineRunningHours(mch, nowMs);
  for (const pm of state.preventiveSchedules) {
    if (pm.machineId === machineId) {
      pm.complianceStatus = computeRunningHourPmStatus(pm, effectiveHr).complianceStatus;
    }
  }
  return elapsedHours;
}

/**
 * Updates a machine/engine's `operatingHours` to `nextOperatingHours` (first
 * committing any active Running session), then cascades the net hour delta
 * to all linked components and linked spare parts (clamped >= 0) and refreshes
 * maintenance counter compliance statuses.
 */
export function applyMachineRunningHourDelta(
  state: Pick<PlantStateData, 'machines' | 'components' | 'spareParts' | 'preventiveSchedules'>,
  machineId: number,
  nextOperatingHours: number,
  nowMs: number = Date.now()
): { prevEffectiveHr: number; nextHr: number; deltaHr: number } {
  const mch = state.machines.find((m) => m.id === machineId);
  const safeNext = Math.max(0, Math.round((Number(nextOperatingHours) || 0) * 10000) / 10000);
  if (!mch) {
    return { prevEffectiveHr: 0, nextHr: safeNext, deltaHr: 0 };
  }
  if (mch.status === 'Running') {
    commitMachineAndLinkedSessionHours(state, machineId, nowMs);
  }
  const prevEffectiveHr = Math.max(0, Number(mch.operatingHours) || 0);
  const deltaHr = Math.round((safeNext - prevEffectiveHr) * 10000) / 10000;
  mch.operatingHours = safeNext;
  if (mch.status === 'Running') {
    mch.lastStartedAt = new Date(nowMs).toISOString();
  }
  if (deltaHr !== 0) {
    for (const cmp of state.components) {
      if (cmp.machineId === machineId) {
        cmp.runningHours = Math.max(
          0,
          Math.round((Math.max(0, Number(cmp.runningHours) || 0) + deltaHr) * 10000) / 10000
        );
      }
    }
    for (const sp of state.spareParts) {
      if (getSparePartParentMachineId(sp, state.components) === machineId) {
        sp.runningHours = Math.max(
          0,
          Math.round((Math.max(0, Number(sp.runningHours) || 0) + deltaHr) * 10000) / 10000
        );
      }
    }
  }
  for (const pm of state.preventiveSchedules) {
    if (pm.machineId === machineId) {
      pm.complianceStatus = computeRunningHourPmStatus(pm, safeNext).complianceStatus;
    }
  }
  return { prevEffectiveHr, nextHr: safeNext, deltaHr };
}

export function sortByDisplayOrder<T extends { id: number; sortOrder?: number }>(items: T[]): T[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const ao =
        typeof a.item.sortOrder === 'number' && Number.isFinite(a.item.sortOrder)
          ? a.item.sortOrder
          : Number.MAX_SAFE_INTEGER;
      const bo =
        typeof b.item.sortOrder === 'number' && Number.isFinite(b.item.sortOrder)
          ? b.item.sortOrder
          : Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export function moveOrderedSubset<T extends { id: number; sortOrder?: number }>(
  allItems: T[],
  isSibling: (item: T) => boolean,
  targetId: number,
  direction: 'up' | 'down'
): T[] {
  const siblingSlots: number[] = [];
  const siblings: T[] = [];
  allItems.forEach((item, idx) => {
    if (isSibling(item)) {
      siblingSlots.push(idx);
      siblings.push(item);
    }
  });
  const ordered = sortByDisplayOrder(siblings);
  const pos = ordered.findIndex((item) => item.id === targetId);
  const swapPos = direction === 'up' ? pos - 1 : pos + 1;
  if (pos === -1 || swapPos < 0 || swapPos >= ordered.length) {
    return allItems;
  }
  const swapped = [...ordered];
  const temp = swapped[pos];
  swapped[pos] = swapped[swapPos];
  swapped[swapPos] = temp;

  const result = [...allItems];
  swapped.forEach((item, i) => {
    result[siblingSlots[i]] = { ...item, sortOrder: i + 1 };
  });
  return result;
}

export function moveSparePartOrdered(
  spareParts: SparePart[],
  components: ComponentItem[],
  targetId: number,
  direction: 'up' | 'down',
  options?: { scope?: 'component' | 'machine' | 'unassigned'; componentId?: number | null; machineId?: number | null }
): SparePart[] {
  const sp = spareParts.find((p) => p.id === targetId);
  if (!sp) return spareParts;

  const scope = options?.scope;
  const resolvedCompId = options?.componentId ?? sp.componentId;
  const resolvedMachineId = options?.machineId ?? sp.machineId;

  const isSibling = (p: SparePart): boolean => {
    if (scope === 'component' && resolvedCompId) {
      return p.componentId === resolvedCompId;
    }
    if (scope === 'unassigned' && resolvedMachineId) {
      const compIds = new Set(
        components.filter((c) => c.machineId === resolvedMachineId).map((c) => c.id)
      );
      return p.machineId === resolvedMachineId && (!p.componentId || !compIds.has(p.componentId));
    }
    if (scope === 'machine' && resolvedMachineId) {
      const compIds = new Set(
        components.filter((c) => c.machineId === resolvedMachineId).map((c) => c.id)
      );
      return p.machineId === resolvedMachineId || Boolean(p.componentId && compIds.has(p.componentId));
    }
    if (sp.componentId) return p.componentId === sp.componentId;
    if (sp.machineId) return p.machineId === sp.machineId;
    return !p.componentId && !p.machineId;
  };

  return moveOrderedSubset(spareParts, isSibling, targetId, direction);
}

export interface BreakdownLog {
  id: number;
  ticketCode: string;
  machineId: number;
  sectionId: number | null;
  severity: string;
  failureMode: string;
  rootCause: string;
  workDescription?: string;
  actionTaken: string;
  reportedBy: string;
  assignedTechnician: string;
  downtimeMinutes: number;
  status: string;
  reportedAt: string;
  resolvedAt: string | null;
}

export interface DailyMaintenanceItem {
  id: number;
  machineId: number;
  checklistTitle: string;
  shift: string;
  operatorName: string;
  lubricationOk: boolean;
  pressureBar: string;
  temperatureCelsius: string;
  vibrationMmS: string;
  workDescription?: string;
  remarks: string;
  status: string;
  checkedAt: string;
}

export interface PreventiveSchedule {
  id: number;
  scheduleCode: string;
  counterNumber?: number;
  machineId: number;
  title: string;
  frequency: string;
  intervalHours?: number;
  nextDueRunningHr?: number;
  lastCompletedRunningHr?: number;
  lastCompletedAt?: string;
  workDescription?: string;
  notes?: string;
  assignedEngineer: string;
  nextDueDate: string;
  estimatedHours: number;
  complianceStatus: string;
}

export interface RunningHourPmStatus {
  intervalHours: number;
  nextDueRunningHr: number;
  remainingHours: number;
  state: 'normal' | 'due_soon' | 'overdue';
  label: string;
  complianceStatus: 'On Schedule' | 'Due Now' | 'Overdue';
}

export function computeRunningHourPmStatus(
  schedule: PreventiveSchedule,
  machineOperatingHours: number
): RunningHourPmStatus {
  const currentHr = Number(machineOperatingHours) || 0;
  const intervalHours =
    Number(schedule.intervalHours) > 0 ? Number(schedule.intervalHours) : 500;
  const nextDueRunningHr =
    schedule.nextDueRunningHr !== undefined && schedule.nextDueRunningHr !== null
      ? Number(schedule.nextDueRunningHr)
      : currentHr + intervalHours;
  const remainingHours = Math.round((nextDueRunningHr - currentHr) * 10) / 10;

  if (remainingHours < 0) {
    return {
      intervalHours,
      nextDueRunningHr,
      remainingHours,
      state: 'overdue',
      label: `${remainingHours.toFixed(1)} hr Overdue`,
      complianceStatus: 'Overdue',
    };
  }
  if (remainingHours <= 300) {
    const formatted = remainingHours === 0 ? '00.0' : remainingHours.toFixed(1);
    return {
      intervalHours,
      nextDueRunningHr,
      remainingHours,
      state: 'due_soon',
      label: remainingHours === 0 ? '00.0 hr (Due Now)' : `${formatted} hr left (Due Soon)`,
      complianceStatus: 'Due Now',
    };
  }
  return {
    intervalHours,
    nextDueRunningHr,
    remainingHours,
    state: 'normal',
    label: `${remainingHours.toFixed(1)} hr left`,
    complianceStatus: 'On Schedule',
  };
}

export interface MachineHistoryItem {
  id: number;
  machineId: number;
  eventType: string;
  summary: string;
  partsReplaced: string;
  technician: string;
  costIncurred: number;
  eventDate: string;
  completedAt?: string;
  counterName?: string;
  runningHrAtCompletion?: number;
  workDescription?: string;
  notes?: string;
  scheduleId?: number;
}

export const MAINTENANCE_LOG_TYPES = [
  'Scheduled Maintenance',
  'Preventive',
  'Breakdown Repair',
  'Inspection',
  'Overhaul',
  'Lubrication',
  'Calibration',
  'Component Reset',
  'General',
] as const;

export interface ComplaintItem {
  id: number;
  complaintCode: string;
  machineId: number;
  sectionId: number | null;
  title: string;
  description: string;
  priority: string;
  workflowStage: 'New' | 'Assigned' | 'Work Progress' | 'Production Verification' | 'Closed' | string;
  raisedBy: string;
  assignedTo: string;
  workNotes: string;
  verifiedByProduction: string;
  createdAt: string;
  updatedAt: string;
}

export interface SpareStockItem {
  id: number;
  sparePartId: number;
  binLocation: string;
  quantityOnHand: number;
  reservedQty: number;
  reorderPoint: number;
  maxCapacity: number;
  lastCountedAt: string;
}

export interface StockIssueItem {
  id: number;
  issueCode: string;
  sparePartId: number;
  machineId: number | null;
  quantityIssued: number;
  issuedTo: string;
  workOrderRef: string;
  issuedBy: string;
  issuedAt: string;
}

export interface StockReceiveItem {
  id: number;
  grnCode: string;
  sparePartId: number;
  supplierName: string;
  quantityReceived: number;
  unitPrice: number;
  invoiceNumber: string;
  receivedBy: string;
  receivedAt: string;
}

export interface LowStockAlertItem {
  id: number;
  sparePartId: number;
  currentQty: number;
  thresholdQty: number;
  severity: string;
  alertStatus: string;
  triggeredAt: string;
}

export interface RequisitionItem {
  id: number;
  reqNumber: string;
  sparePartId: number | null;
  itemDescription: string;
  requestedQty: number;
  estimatedTotalCost: number;
  departmentId: number | null;
  requestedBy: string;
  urgency: string;
  status: string;
  createdAt: string;
}

export interface ApprovalItem {
  id: number;
  requisitionId: number;
  approverName: string;
  approverRole: string;
  decision: string;
  comments: string;
  decidedAt: string;
}

export interface PurchaseHistoryItem {
  id: number;
  poNumber: string;
  requisitionId: number | null;
  vendorName: string;
  itemsSummary: string;
  totalAmount: number;
  deliveryStatus: string;
  orderDate: string;
}

export interface ActivityLogItem {
  id: number;
  companyCode?: string;
  actorEmail: string;
  actorRole: string;
  module: string;
  action: string;
  entityCode: string;
  details: string;
  ipAddress?: string;
  createdAt: string;
}

export interface DocumentItem {
  id: number;
  docCode: string;
  title: string;
  category: string;
  machineId: number | null;
  fileFormat: string;
  fileSizeKb: number;
  version: string;
  uploadedBy: string;
  rlsAccessRole: string;
  uploadedAt: string;
}

export interface UpdateRequestItem {
  id: number;
  requestCode: string;
  companyCode: string;
  companyName: string;
  senderEmail: string;
  senderName: string;
  senderRole: string;
  requestType: string;
  targetModule: string;
  priority: string;
  title: string;
  description: string;
  status: string;
  superAdminReply: string;
  createdAt: string;
  updatedAt: string;
}

export type SubscriptionPlanTier = 'Free' | 'Pro' | 'Enterprise';

export interface CompanySubscriptionConfig {
  companyCode: string;
  companyName: string;
  plantLocation: string;
  plan: SubscriptionPlanTier;
  status: 'Active' | 'Trial' | 'Past Due' | 'Suspended';
  expiresAt: string;
  maxMachines: number;
  maxUsers: number;
  maxStoreItems: number;
  updatedAt: string;
}

export interface GlobalAnnouncementItem {
  id: number;
  title: string;
  message: string;
  severity: 'Info' | 'Warning' | 'Critical';
  targetCompanyCode: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

export interface SuperAdminSystemHealth {
  dbStatus: 'Connected' | 'Local Preview (Sign In Required)';
  databaseEngine: string;
  serverUptimeSeconds: number;
  totalRecordsCount: number;
  tableBreakdown: { tableName: string; count: number }[];
  lastBackupAt: string;
}

export interface SuperAdminOverviewData {
  allUsers: PlantUser[];
  companies: CompanyDirectoryItem[];
  subscriptions: CompanySubscriptionConfig[];
  globalLogs: ActivityLogItem[];
  announcements: GlobalAnnouncementItem[];
  updateRequests: UpdateRequestItem[];
  emailBroadcasts?: EmailBroadcastLogItem[];
  smtpConfigured?: boolean;
  systemHealth: SuperAdminSystemHealth;
}

export const OFFICIAL_SENDER_EMAIL = 'mdmahfuj0987@gmail.com';
export const OFFICIAL_SENDER_NAME = 'MAINTEX Cloud CMMS Administration';

export interface EmailBroadcastAttachment {
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data?: string;
}

export interface EmailBroadcastLogItem {
  id: number;
  broadcastCode: string;
  subject: string;
  bodyText: string;
  senderEmail: string;
  senderName: string;
  targetAudienceLabel: string;
  recipientCount: number;
  recipientEmails: string[];
  attachments: { name: string; mimeType: string; sizeBytes: number }[];
  deliveryMode: 'SMTP_VERIFIED' | 'QUEUED_GMAIL_DISPATCH';
  sentBy?: string;
  sentAt: string;
}

export interface PlantStateData {
  currentUser?: PlantUser;
  companyDirectory?: CompanyDirectoryItem[];
  updateRequests?: UpdateRequestItem[];
  globalAnnouncements?: GlobalAnnouncementItem[];
  departments: Department[];
  users: PlantUser[];
  sections: Section[];
  machines: Machine[];
  components: ComponentItem[];
  spareParts: SparePart[];
  breakdownLogs: BreakdownLog[];
  dailyMaintenance: DailyMaintenanceItem[];
  preventiveSchedules: PreventiveSchedule[];
  machineHistory: MachineHistoryItem[];
  complaints: ComplaintItem[];
  spareStock: SpareStockItem[];
  stockIssues: StockIssueItem[];
  stockReceives: StockReceiveItem[];
  lowStockAlerts: LowStockAlertItem[];
  requisitions: RequisitionItem[];
  approvals: ApprovalItem[];
  purchaseHistory: PurchaseHistoryItem[];
  activityLogs: ActivityLogItem[];
  documents: DocumentItem[];
  customRoles?: string[];
  companyOwnerUid?: string;
  syncedAt: string;
}

export function scopePlantStateToUserSections(
  data: PlantStateData,
  isCompanyOwnerOrAdmin: boolean = false
): PlantStateData {
  if (!isMemberSectionScoped(data.currentUser, isCompanyOwnerOrAdmin)) {
    return data;
  }
  const allowedSectionIds = new Set(data.currentUser?.assignedSectionIds || []);
  const sections = data.sections.filter((s) => allowedSectionIds.has(s.id));
  const machines = data.machines.filter(
    (m) => m.sectionId !== null && allowedSectionIds.has(m.sectionId)
  );
  const allowedMachineIds = new Set(machines.map((m) => m.id));
  const components = data.components.filter((c) => allowedMachineIds.has(c.machineId));
  const allowedComponentIds = new Set(components.map((c) => c.id));
  const spareParts = data.spareParts.filter((p) => {
    if (p.machineId !== null && p.machineId !== undefined) {
      return allowedMachineIds.has(p.machineId);
    }
    if (p.componentId !== null && p.componentId !== undefined) {
      return allowedComponentIds.has(p.componentId);
    }
    return true;
  });
  const allowedPartIds = new Set(spareParts.map((p) => p.id));

  return {
    ...data,
    sections,
    machines,
    components,
    spareParts,
    preventiveSchedules: data.preventiveSchedules.filter((pm) =>
      allowedMachineIds.has(pm.machineId)
    ),
    breakdownLogs: data.breakdownLogs.filter((b) =>
      b.sectionId !== null && b.sectionId !== undefined
        ? allowedSectionIds.has(b.sectionId)
        : allowedMachineIds.has(b.machineId)
    ),
    dailyMaintenance: data.dailyMaintenance.filter((d) =>
      allowedMachineIds.has(d.machineId)
    ),
    machineHistory: data.machineHistory.filter((h) => allowedMachineIds.has(h.machineId)),
    complaints: data.complaints.filter((c) =>
      c.sectionId !== null && c.sectionId !== undefined
        ? allowedSectionIds.has(c.sectionId)
        : allowedMachineIds.has(c.machineId)
    ),
    lowStockAlerts: data.lowStockAlerts.filter((a) => allowedPartIds.has(a.sparePartId)),
    documents: data.documents.filter(
      (doc) => doc.machineId === null || allowedMachineIds.has(doc.machineId)
    ),
  };
}
