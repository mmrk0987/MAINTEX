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
  | 'instructions';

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
  'Sub Assistant Engineer',
  'Asst. Engineer',
  'Asst Manager',
  'AGM',
  'Deputy Manager',
  'DGM',
  'GM',
] as const;

export type PresetPlantRole = (typeof ONBOARDING_ROLES)[number];
export type OnboardingRole = string;

export const CUSTOM_ROLE_SENTINEL = '__CUSTOM__';

export const ONBOARDING_SHIFTS = ['A', 'B', 'C', 'General'] as const;

export type OnboardingShift = (typeof ONBOARDING_SHIFTS)[number];

export const PLANT_ROLES = [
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

export interface PlantUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  companyCode?: string;
  companyName?: string;
  role: string;
  departmentId: number | null;
  phone: string;
  shift: string;
  rlsPolicyLevel: string;
  status?: 'Active' | 'Suspended' | string;
  createdAt?: string;
  lastSyncedAt: string;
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

export function getEffectiveMachineRunningHours(
  machine: Pick<Machine, 'operatingHours' | 'status' | 'lastStartedAt'>,
  nowMs: number = Date.now()
): number {
  const base = Number(machine.operatingHours) || 0;
  if (machine.status === 'Running' && machine.lastStartedAt) {
    const startedMs = Date.parse(machine.lastStartedAt);
    if (!Number.isNaN(startedMs) && nowMs > startedMs) {
      const elapsedHours = (nowMs - startedMs) / 3600000;
      return Math.round((base + elapsedHours) * 10000) / 10000;
    }
  }
  return Math.round(base * 10000) / 10000;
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
  condition: string;
  installedDate: string;
  nameplatePartNumber?: string;
}

export type SparePartLifecycleStatus = 'Active' | 'Phase-out / Obsolete' | 'Discontinued';

export interface SparePart {
  id: number;
  partNumber: string;
  name: string;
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
}

export interface BreakdownLog {
  id: number;
  ticketCode: string;
  machineId: number;
  sectionId: number | null;
  severity: string;
  failureMode: string;
  rootCause: string;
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
  if (remainingHours <= 50) {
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
  notes?: string;
  scheduleId?: number;
}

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
  syncedAt: string;
}
