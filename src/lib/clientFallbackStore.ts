import {
  type ActivityLogItem,
  type BreakdownLog,
  type CompanyDirectoryItem,
  type CompanySubscriptionConfig,
  type DailyMaintenanceItem,
  type EmailBroadcastLogItem,
  type GlobalAnnouncementItem,
  type Machine,
  type MachineHistoryItem,
  OFFICIAL_SENDER_EMAIL,
  OFFICIAL_SENDER_NAME,
  PLANT_ROLES,
  PLANT_SHIFTS,
  type PlantStateData,
  type PlantUser,
  type PreventiveSchedule,
  type RequisitionItem,
  SUPER_ADMIN_EMAILS,
  type SubscriptionPlanTier,
  type SuperAdminOverviewData,
  type UpdateRequestItem,
  computeRunningHourPmStatus,
  getEffectiveMachineRunningHours,
  isAdminRoleName,
  normalizeShiftLabel,
  sanitizeAssetType,
  sanitizePlantRole,
} from '../types.ts';

function commitMachineElapsedHours(mch: Machine, nowMs: number = Date.now()) {
  if (mch.status === 'Running' && mch.lastStartedAt) {
    const startedMs = Date.parse(mch.lastStartedAt);
    if (!Number.isNaN(startedMs) && nowMs > startedMs) {
      const elapsedHours = (nowMs - startedMs) / 3600000;
      mch.operatingHours =
        Math.round(((Number(mch.operatingHours) || 0) + elapsedHours) * 10000) / 10000;
    }
    mch.lastStartedAt = new Date(nowMs).toISOString();
  }
}

const STORAGE_KEY_PREFIX = 'cmms_plant_state_v2_';
const GLOBAL_UPDATE_REQUESTS_KEY = 'cmms_global_update_requests_v1';
const DELETED_COMPANY_CODES_KEY = 'cmms_deleted_company_codes_v1';
const GLOBAL_SUBSCRIPTIONS_KEY = 'cmms_global_subscriptions_v1';
const GLOBAL_ANNOUNCEMENTS_KEY = 'cmms_global_announcements_v1';
const GLOBAL_EMAIL_BROADCASTS_KEY = 'cmms_global_email_broadcasts_v1';
const LAST_MANUAL_BACKUP_KEY = 'cmms_last_manual_backup_v1';
const CLIENT_BOOT_MS = Date.now();

export const RETIRED_COMPANY_CODES = new Set<string>();
export const RETIRED_COMPANY_NAMES = new Set<string>();

function loadDeletedCompanyCodes(): Set<string> {
  return new Set<string>();
}

export function isRetiredOrDeletedCompany(
  rawCode?: string | null,
  rawName?: string | null,
  _usersList?: { email?: string }[]
): boolean {
  const code = (rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-');
  if (!code || code === 'UNASSIGNED-COMPANY') return true;
  return false;
}

export function isDemoOrPlaceholderEmail(rawEmail?: string | null): boolean {
  if (!rawEmail) return true;
  const email = rawEmail.trim().toLowerCase();
  if (
    email.startsWith('engineer.') ||
    email.startsWith('supervisor.') ||
    email.startsWith('operator.') ||
    email.startsWith('technician.') ||
    email.startsWith('admin.') ||
    email.includes('example.com') ||
    email.includes('dummy') ||
    email.includes('fake') ||
    email.includes('placeholder') ||
    email.endsWith('@factory.io') ||
    email === 'administration.maintex.com@gmail.com'
  ) {
    return true;
  }
  return false;
}

export const KNOWN_INDUSTRY_COMPANIES: {
  code: string;
  name: string;
  location: string;
  category: string;
}[] = [];

const LEGACY_PRESET_COMPANY_CODES = new Set<string>([
  'YKK-BANGLADESH-PTE-LTD',
  'BAY-TANNERIES-LIMITED',
  'M-U-CYCLE-LTD',
  'BCD',
  'BDDE',
  'BANGLADESH-MACHINE-TOOLS-FACTORY',
  'GHORASHAL-CONTAINERS-LTD',
  'REMI',
  'SSCML',
  'MAX-GROUP',
  'UNITED-ANWARA-PLANT-LIMITED',
  'ARTNATURE-BANGLADESH-LTD',
  'MAINTEX-ADMINISTRATION',
  'MAIN-INDUSTRIAL-FACTORY',
]);
const PRESET_PURGE_FLAG = 'cmms_purged_preset_companies_v1';

export function buildSeedPlantState(
  code: string,
  name: string,
  location: string,
  _category: string
): PlantStateData {
  const codeLower = code.toLowerCase().replace(/[^a-z0-9]/g, '');
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const depts = [
    { id: 1, companyCode: code, code: 'DPT-MECH', name: 'Mechanical Maintenance Department', headName: 'Engr. Tariqul Islam', location: `${location} - Sector A` },
    { id: 2, companyCode: code, code: 'DPT-ELEC', name: 'Electrical & Automation Department', headName: 'Engr. S. K. Roy', location: `${location} - Sector B` },
    { id: 3, companyCode: code, code: 'DPT-PROD', name: 'Operations & Production Floor', headName: 'Md. Zahid Hossain', location: `${location} - Main Shed` },
    { id: 4, companyCode: code, code: 'DPT-STR', name: 'Central Store & Spare Inventory', headName: 'A. K. Azad', location: `${location} - Warehouse 1` },
  ];

  const sections = [
    { id: 1, code: 'SEC-PROD-01', name: 'Main Production Line', departmentId: 3, supervisor: 'Md. Alamgir Kabir', floorZone: 'Zone Alpha', status: 'Operational' },
    { id: 2, code: 'SEC-FAB-02', name: 'Assembly & Heavy Fabrication', departmentId: 3, supervisor: 'Kazi Momin', floorZone: 'Zone Beta', status: 'Operational' },
    { id: 3, code: 'SEC-UTIL-03', name: 'Utilities, Boilers & Chiller Room', departmentId: 1, supervisor: 'Engr. Anisur Rahman', floorZone: 'Utility Yard', status: 'Operational' },
    { id: 4, code: 'SEC-PACK-04', name: 'Finishing & Packaging Hall', departmentId: 3, supervisor: 'Sultana Razia', floorZone: 'Zone Gamma', status: 'Operational' },
  ];

  const machines = [
    {
      id: 1,
      code: `MCH-${code.slice(0, 4)}-01`,
      name: `${name} Main Drive Line 1`,
      assetType: 'Machine' as const,
      sectionId: 1,
      manufacturer: 'Atlas Copco / Siemens Industrial',
      modelNumber: 'IND-8800-PRO',
      serialNumber: `SN-${code.slice(0, 3)}-9821`,
      criticality: 'High',
      status: 'Running',
      operatingHours: 4038,
      healthScore: 91,
      installedDate: '2023-01-15',
    },
    {
      id: 2,
      code: `MCH-${code.slice(0, 4)}-02`,
      name: 'Rotary Screw Air Compressor System',
      assetType: 'Machine' as const,
      sectionId: 3,
      manufacturer: 'Ingersoll Rand',
      modelNumber: 'R-Series 75kW',
      serialNumber: `SN-${code.slice(0, 3)}-4412`,
      criticality: 'Critical',
      status: 'Running',
      operatingHours: 9964,
      healthScore: 94,
      installedDate: '2022-08-20',
    },
    {
      id: 3,
      code: `MCH-${code.slice(0, 4)}-03`,
      name: 'High-Pressure Steam Boiler (10 Ton/hr)',
      assetType: 'Machine' as const,
      sectionId: 3,
      manufacturer: 'Thermax Ltd.',
      modelNumber: 'TB-1000-HP',
      serialNumber: `SN-${code.slice(0, 3)}-3318`,
      criticality: 'Critical',
      status: 'Running',
      operatingHours: 14850,
      healthScore: 98,
      installedDate: '2021-11-10',
    },
    {
      id: 4,
      code: `ENG-${code.slice(0, 4)}-01`,
      name: 'Combined Cycle Auxiliary Generator Engine',
      assetType: 'Engine' as const,
      sectionId: 2,
      manufacturer: 'Siemens Energy',
      modelNumber: 'SST-400-AUX',
      serialNumber: `SN-${code.slice(0, 3)}-7729`,
      criticality: 'Critical',
      status: 'Idle',
      operatingHours: 42310,
      healthScore: 95,
      installedDate: '2019-05-12',
    },
  ];

  const components = [
    { id: 1, code: 'CMP-01', name: 'Primary 75kW Induction Drive Motor', machineId: 1, category: 'Electrical', specification: '3-Phase 400V 1450RPM IE3', condition: 'Optimal', installedDate: '2023-01-15' },
    { id: 2, code: 'CMP-02', name: 'Main High-Pressure Hydraulic Cylinder', machineId: 1, category: 'Hydraulic', specification: '250 Bar Stroke 600mm', condition: 'Optimal', installedDate: '2023-01-15' },
    { id: 3, code: 'CMP-03', name: 'Rotary Airend Screw Mechanism', machineId: 2, category: 'Mechanical', specification: 'Precision Twin Screw 8.5 Bar', condition: 'Optimal', installedDate: '2022-08-20' },
    { id: 4, code: 'CMP-04', name: 'Boiler Feed Water Multistage Centrifugal Pump', machineId: 3, category: 'Mechanical', specification: 'Flow 15m3/hr Head 120m', condition: 'Optimal', installedDate: '2021-11-10' },
    { id: 5, code: 'CMP-05', name: 'Siemens S7-1500 Modular PLC CPU', machineId: 1, category: 'Automation', specification: 'CPU 1515-2 PN with PROFINET', condition: 'Optimal', installedDate: '2023-01-15' },
    { id: 6, code: 'CMP-06', name: 'Turbine Journal & Thrust Bearing Housing', machineId: 4, category: 'Mechanical', specification: 'Tilting-Pad Hydrodynamic Assembly', condition: 'Optimal', installedDate: '2019-05-12' },
  ];

  const spareParts: PlantStateData['spareParts'] = [
    { id: 1, partNumber: 'BRG-SKF-6312-2Z', name: 'SKF Heavy Duty Deep Groove Ball Bearing', componentId: 1, machineId: 1, category: 'Mechanical', unit: 'PCS', unitCost: 3800, minStockLevel: 6, leadTimeDays: 7, lifecycleStatus: 'Active' },
    { id: 2, partNumber: 'SEAL-MECH-45MM', name: 'Silicon Carbide Mechanical Pump Shaft Seal', componentId: 4, machineId: 3, category: 'Mechanical', unit: 'SET', unitCost: 4500, minStockLevel: 4, leadTimeDays: 10, lifecycleStatus: 'Active' },
    { id: 3, partNumber: 'VLV-SOL-24VDC', name: 'Festo 5/2 Way Solenoid Directional Valve', componentId: 6, machineId: 4, category: 'Pneumatic', unit: 'PCS', unitCost: 6200, minStockLevel: 5, leadTimeDays: 5, lifecycleStatus: 'Active' },
    { id: 4, partNumber: 'FLT-AIR-IR-075', name: 'High-Efficiency Air Intake Cartridge Filter', componentId: 3, machineId: 2, category: 'Consumable', unit: 'PCS', unitCost: 2900, minStockLevel: 8, leadTimeDays: 3, lifecycleStatus: 'Active' },
    { id: 5, partNumber: 'BLT-OPT-SPC-2800', name: 'Optibelt High-Torque Wedge V-Belt Set', componentId: 1, machineId: 1, category: 'Transmission', unit: 'SET', unitCost: 3200, minStockLevel: 6, leadTimeDays: 4, lifecycleStatus: 'Active' },
    { id: 6, partNumber: 'PLC-DI16-24VDC', name: 'Siemens S7 Digital Input Module 16-Channel', componentId: 5, machineId: 1, category: 'Electronics', unit: 'PCS', unitCost: 18500, minStockLevel: 2, leadTimeDays: 14, lifecycleStatus: 'Active' },
    { id: 7, partNumber: 'PLC-S7300-DI8', name: 'Legacy S7-300 8-Ch Relay Module', componentId: 5, machineId: 1, category: 'Electronics', unit: 'PCS', unitCost: 12000, minStockLevel: 1, leadTimeDays: 21, lifecycleStatus: 'Discontinued', replacementPartNumber: 'PLC-DI16-24VDC' },
  ];

  const spareStock = [
    { id: 1, sparePartId: 1, binLocation: 'RACK-A1-BIN-04', quantityOnHand: 18, reservedQty: 2, reorderPoint: 6, maxCapacity: 40, lastCountedAt: now },
    { id: 2, sparePartId: 2, binLocation: 'RACK-A2-BIN-11', quantityOnHand: 12, reservedQty: 0, reorderPoint: 4, maxCapacity: 25, lastCountedAt: now },
    { id: 3, sparePartId: 3, binLocation: 'RACK-B1-BIN-02', quantityOnHand: 15, reservedQty: 1, reorderPoint: 5, maxCapacity: 30, lastCountedAt: now },
    { id: 4, sparePartId: 4, binLocation: 'RACK-B3-BIN-09', quantityOnHand: 5, reservedQty: 2, reorderPoint: 8, maxCapacity: 50, lastCountedAt: now },
    { id: 5, sparePartId: 5, binLocation: 'RACK-C1-BIN-06', quantityOnHand: 14, reservedQty: 0, reorderPoint: 6, maxCapacity: 35, lastCountedAt: now },
    { id: 6, sparePartId: 6, binLocation: 'SAFE-ELEC-01', quantityOnHand: 5, reservedQty: 0, reorderPoint: 2, maxCapacity: 10, lastCountedAt: now },
    { id: 7, sparePartId: 7, binLocation: 'OBS-BIN-03', quantityOnHand: 0, reservedQty: 0, reorderPoint: 1, maxCapacity: 4, lastCountedAt: now },
  ];

  const users: PlantUser[] = [
    {
      id: 1,
      uid: 'super-admin-uid-0987',
      email: 'mdmahfuj0987@gmail.com',
      displayName: 'Md. Mahfujur Rahman',
      companyCode: code,
      companyName: name,
      role: 'GM',
      departmentId: 1,
      phone: '+8801700000000',
      shift: 'A Shift (6:00 AM - 2:00 PM)',
      rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
      status: 'Active',
      createdAt: now,
      lastSyncedAt: now,
    },
  ];

  const breakdownLogs: BreakdownLog[] = [
    {
      id: 1,
      ticketCode: `BD-${code.slice(0, 3)}-101`,
      machineId: 2,
      sectionId: 3,
      severity: 'Major',
      failureMode: 'Compressor intake differential pressure spike',
      rootCause: 'Particulate loading on primary cartridge',
      actionTaken: '',
      reportedBy: 'Engr. Anisur Rahman',
      assignedTechnician: 'Tariqul Islam',
      downtimeMinutes: 35,
      status: 'In Progress',
      reportedAt: now,
      resolvedAt: null,
    },
  ];

  const preventiveSchedules: PreventiveSchedule[] = [
    {
      id: 1,
      scheduleCode: 'Counter 1',
      counterNumber: 1,
      machineId: 1,
      title: 'Drive Bearing & Oil Analysis',
      frequency: 'Every 500 hr',
      intervalHours: 500,
      nextDueRunningHr: 4240,
      lastCompletedRunningHr: 3740,
      assignedEngineer: 'Tariqul Islam',
      nextDueDate: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10),
      estimatedHours: 4,
      complianceStatus: 'Overdue',
    },
    {
      id: 2,
      scheduleCode: 'Counter 2',
      counterNumber: 2,
      machineId: 2,
      title: 'Compressor Airend Filter Inspection',
      frequency: 'Every 750 hr',
      intervalHours: 750,
      nextDueRunningHr: 9920,
      lastCompletedRunningHr: 9170,
      assignedEngineer: 'S. K. Roy',
      nextDueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      estimatedHours: 6,
      complianceStatus: 'Due Now',
    },
    {
      id: 3,
      scheduleCode: 'Counter 3',
      counterNumber: 3,
      machineId: 3,
      title: 'Boiler Tube & Safety Valve Check',
      frequency: 'Every 2000 hr',
      intervalHours: 2000,
      nextDueRunningHr: 19950,
      lastCompletedRunningHr: 17950,
      assignedEngineer: 'Anisur Rahman',
      nextDueDate: new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10),
      estimatedHours: 8,
      complianceStatus: 'On Schedule',
    },
  ];

  const dailyMaintenance: DailyMaintenanceItem[] = [
    {
      id: 1,
      machineId: 1,
      checklistTitle: 'Shift A Pre-Start Inspection & Vibration Check',
      shift: 'Morning (06:00 - 14:00)',
      operatorName: 'Md. Alamgir',
      lubricationOk: true,
      pressureBar: '6.2',
      temperatureCelsius: '54',
      vibrationMmS: '1.4',
      remarks: 'All parameters normal. Bearings running smoothly.',
      status: 'Normal',
      checkedAt: now,
    },
    {
      id: 2,
      machineId: 3,
      checklistTitle: 'Boiler Steam Pressure & Water Gauge Glass Inspection',
      shift: 'Morning (06:00 - 14:00)',
      operatorName: 'Anisur Rahman',
      lubricationOk: true,
      pressureBar: '10.5',
      temperatureCelsius: '185',
      vibrationMmS: '0.8',
      remarks: 'Safety cutoff valves and water levels verified OK.',
      status: 'Normal',
      checkedAt: now,
    },
  ];

  const machineHistory: MachineHistoryItem[] = [
    {
      id: 1,
      machineId: 2,
      eventType: 'Preventive Maintenance',
      summary: 'Completed regular 6,000hr service and filter replacement',
      partsReplaced: 'FLT-AIR-IR-075 (1 pc)',
      technician: 'mdmahfuj0987@gmail.com',
      costIncurred: 2900,
      eventDate: today,
    },
  ];

  const requisitions: RequisitionItem[] = [
    {
      id: 1,
      reqNumber: `REQ-${code.slice(0, 3)}-01`,
      sparePartId: 2,
      itemDescription: 'Emergency Stock Replenishment for Mechanical Seals & Bearings',
      requestedQty: 5,
      estimatedTotalCost: 28500,
      departmentId: 1,
      requestedBy: 'mdmahfuj0987@gmail.com',
      urgency: 'High',
      status: 'Approved',
      createdAt: now,
    },
  ];

  const activityLogs: ActivityLogItem[] = [
    {
      id: 1,
      companyCode: code,
      actorEmail: 'mdmahfuj0987@gmail.com',
      actorRole: 'System Super Admin',
      module: 'Company Governance',
      action: 'RESTORED_COMPANY_WORKSPACE',
      entityCode: code,
      details: `Restored full factory profile and telemetry for ${name} (${location})`,
      ipAddress: 'Verified Cloud Session',
      createdAt: now,
    },
    {
      id: 2,
      companyCode: code,
      actorEmail: 'mdmahfuj0987@gmail.com',
      actorRole: 'Plant Admin',
      module: 'Assets',
      action: 'SYSTEM_INITIALIZED',
      entityCode: code,
      details: `Initialized asset registry with 4 machines and 6 spare parts for ${name}`,
      ipAddress: 'Verified Cloud Session',
      createdAt: now,
    },
  ];

  return {
    currentUser: users[0],
    departments: depts,
    users,
    sections,
    machines,
    components,
    spareParts,
    breakdownLogs,
    dailyMaintenance,
    preventiveSchedules,
    machineHistory,
    complaints: [],
    spareStock,
    stockIssues: [],
    stockReceives: [],
    lowStockAlerts: [
      {
        id: 1,
        sparePartId: 4,
        currentQty: 5,
        thresholdQty: 8,
        severity: 'Warning',
        alertStatus: 'Active',
        triggeredAt: now,
      },
    ],
    requisitions,
    approvals: [],
    purchaseHistory: [],
    activityLogs,
    documents: [],
    syncedAt: now,
  };
}

export function restoreAllDeletedCompanyData() {
  // No-op: pre-loaded demo/preset companies are disabled.
}

export function restoreAndRefreshWhitelistedCompanies() {
  // No-op: pre-loaded demo/preset companies are disabled.
}

export function purgeRetiredLocalStorageCompanies() {
  try {
    if (localStorage.getItem(PRESET_PURGE_FLAG) !== '1') {
      const savedRaw = localStorage.getItem('cmms_saved_companies_v1');
      if (savedRaw) {
        try {
          const parsed = JSON.parse(savedRaw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter(
              (c: any) => c?.companyCode && !LEGACY_PRESET_COMPANY_CODES.has(String(c.companyCode).toUpperCase())
            );
            localStorage.setItem('cmms_saved_companies_v1', JSON.stringify(filtered));
          }
        } catch {
          localStorage.removeItem('cmms_saved_companies_v1');
        }
      }
      const wsRaw = localStorage.getItem('cmms_workspace_profile_v1');
      if (wsRaw) {
        try {
          const parsedWs = JSON.parse(wsRaw);
          if (
            parsedWs?.companyCode &&
            LEGACY_PRESET_COMPANY_CODES.has(String(parsedWs.companyCode).toUpperCase())
          ) {
            localStorage.removeItem('cmms_workspace_profile_v1');
          }
        } catch {
          localStorage.removeItem('cmms_workspace_profile_v1');
        }
      }
      for (const presetCode of LEGACY_PRESET_COMPANY_CODES) {
        localStorage.removeItem(`${STORAGE_KEY_PREFIX}${presetCode}`);
      }
      localStorage.setItem(PRESET_PURGE_FLAG, '1');
    }

    const deletedCodes = loadDeletedCompanyCodes();
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith(STORAGE_KEY_PREFIX)) {
        const code = k.slice(STORAGE_KEY_PREFIX.length).toUpperCase();
        const raw = localStorage.getItem(k);
        let companyName = '';
        let usersArr: any[] = [];
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            companyName = parsed?.users?.[0]?.companyName || '';
            usersArr = parsed?.users || [];
            if (Array.isArray(parsed?.users)) {
              const cleanUsers = parsed.users.filter(
                (u: any) => !isDemoOrPlaceholderEmail(u?.email)
              );
              if (cleanUsers.length !== parsed.users.length) {
                parsed.users = cleanUsers;
                localStorage.setItem(k, JSON.stringify(parsed));
              }
            }
          } catch {
            // ignore
          }
        }
        if (
          deletedCodes.has(code) ||
          isRetiredOrDeletedCompany(code, companyName, usersArr)
        ) {
          keysToRemove.push(k);
        }
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function deleteLocalCompanyProfile(rawCompanyCode: string) {
  const code = normalizeCode(rawCompanyCode);
  if (!code) return;
  try {
    const deletedSet = loadDeletedCompanyCodes();
    deletedSet.add(code);
    localStorage.setItem(DELETED_COMPANY_CODES_KEY, JSON.stringify(Array.from(deletedSet)));
    localStorage.removeItem(`${STORAGE_KEY_PREFIX}${code}`);
    localStorage.removeItem(`cmms_screenshot_ack_v1_${code}`);

    const allReqs = loadGlobalUpdateRequests();
    const filteredReqs = allReqs.filter((r) => normalizeCode(r.companyCode) !== code);
    saveGlobalUpdateRequests(filteredReqs);
  } catch {
    // ignore
  }
}

export function unmarkDeletedCompanyCode(rawCompanyCode: string) {
  const code = normalizeCode(rawCompanyCode);
  if (!code || RETIRED_COMPANY_CODES.has(code)) return;
  try {
    const raw = localStorage.getItem(DELETED_COMPANY_CODES_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const next = parsed.filter((c) => String(c).toUpperCase() !== code);
      localStorage.setItem(DELETED_COMPANY_CODES_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
}

function loadGlobalUpdateRequests(): UpdateRequestItem[] {
  try {
    const raw = localStorage.getItem(GLOBAL_UPDATE_REQUESTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function saveGlobalUpdateRequests(list: UpdateRequestItem[]) {
  try {
    localStorage.setItem(GLOBAL_UPDATE_REQUESTS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function normalizeCode(raw?: string | null): string {
  const cleaned = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-');
  return cleaned;
}

function getStorageKey(companyCode?: string): string {
  return `${STORAGE_KEY_PREFIX}${normalizeCode(companyCode)}`;
}

export function buildLocalCompaniesDirectory(): CompanyDirectoryItem[] {
  purgeRetiredLocalStorageCompanies();
  const list: CompanyDirectoryItem[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_KEY_PREFIX)) continue;
      const code = k.slice(STORAGE_KEY_PREFIX.length);
      if (!code || isRetiredOrDeletedCompany(code)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed: PlantStateData = JSON.parse(raw);
      const firstUserWithCompany = parsed.users?.find((u) => u.companyName);
      const companyName = firstUserWithCompany?.companyName || code;
      if (isRetiredOrDeletedCompany(code, companyName)) continue;
      const plantAdmins = Array.from(
        new Set(
          (parsed.users || [])
            .filter((u) => u.role?.toLowerCase().includes('admin'))
            .map((u) => u.email)
        )
      );
      const openBreakdowns = (parsed.breakdownLogs || []).filter(
        (b) => b.status !== 'Resolved' && b.status !== 'Closed'
      ).length;
      list.push({
        companyCode: code,
        companyName,
        plantAdmins,
        userCount: parsed.users?.length || 0,
        departmentCount: parsed.departments?.length || 0,
        machineCount: parsed.machines?.length || 0,
        openBreakdowns,
        sparePartCount: parsed.spareParts?.length || 0,
        lastActiveAt: parsed.syncedAt || new Date().toISOString(),
      });
    }
  } catch {
    // ignore storage scan errors
  }
  return list.sort((a, b) => (b.lastActiveAt > a.lastActiveAt ? 1 : -1));
}

const DEFAULT_EMPTY_STATE: PlantStateData = {
  departments: [],
  users: [],
  sections: [],
  machines: [],
  components: [],
  spareParts: [],
  breakdownLogs: [],
  dailyMaintenance: [],
  preventiveSchedules: [],
  machineHistory: [],
  complaints: [],
  spareStock: [],
  stockIssues: [],
  stockReceives: [],
  lowStockAlerts: [],
  requisitions: [],
  approvals: [],
  purchaseHistory: [],
  activityLogs: [],
  documents: [],
  syncedAt: new Date().toISOString(),
};

export function loadLocalPlantState(
  user?: {
    uid: string;
    email: string | null;
    displayName: string | null;
  },
  workspace?: {
    companyCode?: string;
    companyName?: string;
    selectedRole?: string;
    selectedShift?: string;
    forceProfileUpdate?: boolean;
  }
): PlantStateData {
  const companyCode = normalizeCode(workspace?.companyCode);
  const companyName = workspace?.companyName?.trim() || companyCode;
  if (!companyCode || isRetiredOrDeletedCompany(companyCode, companyName)) {
    const emptyState: PlantStateData = {
      ...JSON.parse(JSON.stringify(DEFAULT_EMPTY_STATE)),
      companyDirectory: buildLocalCompaniesDirectory(),
      syncedAt: new Date().toISOString(),
    };
    return emptyState;
  }
  const key = getStorageKey(companyCode);

  try {
    const raw = localStorage.getItem(key);
    const state: PlantStateData = raw
      ? JSON.parse(raw)
      : { ...JSON.parse(JSON.stringify(DEFAULT_EMPTY_STATE)), syncedAt: new Date().toISOString() };

    // Strictly purge any legacy demo / fake placeholder accounts
    state.users = (state.users || []).filter((u) => !isDemoOrPlaceholderEmail(u?.email));

    if (user && user.email) {
      const existingIdx = state.users.findIndex(
        (u) => u.uid === user.uid || u.email.toLowerCase() === user.email!.toLowerCase()
      );
      const nowIso = new Date().toISOString();
      const chosenRole = sanitizePlantRole(workspace?.selectedRole || PLANT_ROLES[0]);
      const chosenShift = normalizeShiftLabel(workspace?.selectedShift || PLANT_SHIFTS[0]);
      const rlsLevel = isAdminRoleName(chosenRole)
        ? 'FULL_RLS_SUPERUSER'
        : 'COMPANY_RLS_SCOPED';

      if (existingIdx === -1) {
        const newUser = {
          id: state.users.length + 1,
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || user.email.split('@')[0],
          companyCode,
          companyName,
          role: chosenRole,
          departmentId: state.departments[0]?.id ?? null,
          phone: '',
          shift: chosenShift,
          rlsPolicyLevel: rlsLevel,
          lastSyncedAt: nowIso,
        };
        state.users = [newUser, ...state.users];
        state.currentUser = newUser;
      } else {
        state.users[existingIdx].companyCode = companyCode;
        state.users[existingIdx].companyName = companyName;
        state.users[existingIdx].shift = normalizeShiftLabel(state.users[existingIdx].shift);
        state.users[existingIdx].lastSyncedAt = nowIso;
        if (workspace?.forceProfileUpdate) {
          if (workspace.selectedRole) {
            state.users[existingIdx].role = workspace.selectedRole;
            state.users[existingIdx].rlsPolicyLevel = rlsLevel;
          }
          if (workspace.selectedShift) {
            state.users[existingIdx].shift = normalizeShiftLabel(workspace.selectedShift);
          }
        }
        state.currentUser = state.users[existingIdx];
      }
    }

    state.syncedAt = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(state));
    state.companyDirectory = buildLocalCompaniesDirectory();
    const isSuper =
      user?.email &&
      SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === user.email!.toLowerCase());
    const allReqs = loadGlobalUpdateRequests();
    state.updateRequests = isSuper
      ? allReqs
      : allReqs.filter((r) => normalizeCode(r.companyCode) === companyCode);
    const allNotices = loadGlobalAnnouncements();
    state.globalAnnouncements = allNotices.filter(
      (a) =>
        a.active &&
        (a.targetCompanyCode === 'ALL' || normalizeCode(a.targetCompanyCode) === companyCode)
    );
    return state;
  } catch {
    return { ...JSON.parse(JSON.stringify(DEFAULT_EMPTY_STATE)), syncedAt: new Date().toISOString() };
  }
}

export function saveLocalPlantState(state: PlantStateData, companyCode?: string): PlantStateData {
  state.syncedAt = new Date().toISOString();
  const cleanCode = normalizeCode(companyCode);
  try {
    if (cleanCode && !isRetiredOrDeletedCompany(cleanCode)) {
      localStorage.setItem(getStorageKey(cleanCode), JSON.stringify(state));
    }
    if (!state.companyDirectory || state.companyDirectory.length === 0) {
      state.companyDirectory = buildLocalCompaniesDirectory();
    } else {
      const localDir = buildLocalCompaniesDirectory();
      const mergedMap = new Map<string, CompanyDirectoryItem>();
      for (const item of state.companyDirectory) {
        if (!isRetiredOrDeletedCompany(item.companyCode, item.companyName)) {
          mergedMap.set(item.companyCode, item);
        }
      }
      for (const item of localDir) {
        if (!mergedMap.has(item.companyCode) && !isRetiredOrDeletedCompany(item.companyCode, item.companyName)) {
          mergedMap.set(item.companyCode, item);
        }
      }
      state.companyDirectory = Array.from(mergedMap.values());
    }
  } catch {
    // ignore storage quota errors
  }
  return state;
}

function appendLog(
  state: PlantStateData,
  actorEmail: string,
  actorRole: string,
  module: string,
  action: string,
  entityCode: string,
  details: string
) {
  const nextId = (state.activityLogs[0]?.id || 0) + 1;
  state.activityLogs = [
    {
      id: nextId,
      actorEmail,
      actorRole,
      module,
      action,
      entityCode,
      details,
      createdAt: new Date().toISOString(),
    },
    ...state.activityLogs,
  ];
}

export function applyLocalMutation(
  url: string,
  method: string,
  payload: any,
  actorEmail: string,
  companyCode?: string
): PlantStateData {
  const activeCode = normalizeCode(payload?.companyCode || companyCode);
  const state = loadLocalPlantState(undefined, { companyCode: activeCode });
  const nextId = (arr: { id: number }[]) =>
    arr.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;

  if (url === '/api/users/switch-profile' && method === 'POST') {
    const newCode = normalizeCode(payload?.companyCode || activeCode);
    const newName = payload?.companyName || newCode;
    const newRole = sanitizePlantRole(payload?.role || PLANT_ROLES[0]);
    const newShift = normalizeShiftLabel(payload?.shift || PLANT_SHIFTS[0]);
    const nextState = loadLocalPlantState(
      {
        uid: payload?.uid || actorEmail,
        email: actorEmail,
        displayName: actorEmail.split('@')[0],
      },
      {
        companyCode: newCode,
        companyName: newName,
        selectedRole: newRole,
        selectedShift: newShift,
        forceProfileUpdate: true,
      }
    );
    appendLog(
      nextState,
      actorEmail,
      newRole,
      'RLS Policy',
      'SWITCHED_COMPANY_OR_ROLE',
      newCode,
      `Switched active profile to Company [${newName} (${newCode})] • Role [${newRole}]`
    );
    return saveLocalPlantState(nextState, newCode);
  }

  if (url === '/api/sync-backup' && method === 'POST') {
    appendLog(
      state,
      actorEmail,
      'Authenticated Gmail Operator',
      'Auth/Sync',
      'REALTIME_BACKUP_SYNC',
      'FIRESTORE-OK',
      `Synchronized multi-account Gmail session (${actorEmail}) from ${payload?.deviceLabel || 'Terminal'}`
    );
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/departments' && method === 'POST') {
    const id = nextId(state.departments);
    state.departments.push({ id, companyCode: activeCode, ...payload });
    appendLog(state, actorEmail, 'Plant Admin', 'RLS Policy', 'CREATED_DEPARTMENT', payload.code, `Created department ${payload.name}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/sections' && method === 'POST') {
    const id = nextId(state.sections);
    state.sections.push({
      id,
      code: payload.code,
      name: payload.name,
      departmentId: payload.departmentId ? Number(payload.departmentId) : null,
      supervisor: payload.supervisor,
      floorZone: payload.floorZone,
      status: payload.status || 'Operational',
    });
    appendLog(state, actorEmail, 'Plant Admin', 'Assets', 'CREATED_SECTION', payload.code, `Created plant section ${payload.name}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/sections/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const sec = state.sections.find((s) => s.id === id);
    if (sec) {
      if (payload.code !== undefined) sec.code = String(payload.code);
      if (payload.name !== undefined) sec.name = String(payload.name);
      if (payload.departmentId !== undefined) {
        sec.departmentId = payload.departmentId ? Number(payload.departmentId) || null : null;
      }
      if (payload.supervisor !== undefined) sec.supervisor = String(payload.supervisor);
      if (payload.floorZone !== undefined) sec.floorZone = String(payload.floorZone);
      if (payload.status !== undefined) sec.status = String(payload.status);
      appendLog(state, actorEmail, 'Plant Admin', 'Assets', 'UPDATED_SECTION', sec.code, `Updated section ${sec.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/sections/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetSec = state.sections.find((s) => s.id === id);
    const removedMachineIds = new Set(state.machines.filter((m) => m.sectionId === id).map((m) => m.id));
    const removedCompIds = new Set(state.components.filter((c) => removedMachineIds.has(c.machineId)).map((c) => c.id));
    const removedPartIds = new Set(
      state.spareParts
        .filter((sp) => (sp.machineId && removedMachineIds.has(sp.machineId)) || (sp.componentId && removedCompIds.has(sp.componentId)))
        .map((sp) => sp.id)
    );
    state.sections = state.sections.filter((s) => s.id !== id);
    state.machines = state.machines.filter((m) => m.sectionId !== id);
    state.components = state.components.filter((c) => !removedMachineIds.has(c.machineId));
    state.spareParts = state.spareParts.filter((sp) => !removedPartIds.has(sp.id));
    state.spareStock = state.spareStock.filter((st) => !removedPartIds.has(st.sparePartId));
    state.lowStockAlerts = state.lowStockAlerts.filter((al) => !removedPartIds.has(al.sparePartId));
    state.preventiveSchedules = state.preventiveSchedules.filter((pm) => !removedMachineIds.has(pm.machineId));
    if (targetSec) {
      appendLog(state, actorEmail, 'Plant Admin', 'Assets', 'DELETED_SECTION', targetSec.code, `Deleted section ${targetSec.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/machines' && method === 'POST') {
    let sectionId = payload.sectionId ? Number(payload.sectionId) : 0;
    if (!sectionId) {
      if (state.sections.length === 0) {
        state.sections.push({
          id: 1,
          code: 'SEC-01',
          name: 'Main Production Floor',
          departmentId: null,
          supervisor: actorEmail,
          floorZone: 'Zone A',
          status: 'Operational',
        });
      }
      sectionId = state.sections[0].id;
    }
    const id = nextId(state.machines);
    const initialStatus = payload.status || 'Running';
    const assetType = sanitizeAssetType(payload.assetType);
    state.machines.push({
      id,
      code: payload.code,
      name: payload.name,
      assetType,
      sectionId,
      manufacturer: payload.manufacturer,
      modelNumber: payload.modelNumber,
      serialNumber: payload.serialNumber,
      criticality: payload.criticality || 'High',
      status: initialStatus,
      operatingHours: Math.max(0, Number(payload.operatingHours) || 0),
      lastStartedAt: initialStatus === 'Running' ? new Date().toISOString() : null,
      healthScore: 100,
      installedDate: payload.installedDate || new Date().toISOString().slice(0, 10),
    });
    appendLog(state, actorEmail, 'Plant Engineer', 'Assets', 'REGISTERED_MACHINE', payload.code, `Registered ${assetType.toLowerCase()} ${payload.name}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/machines/') && url.endsWith('/running-hours') && method === 'PATCH') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch) {
      const nowIso = new Date().toISOString();
      const nextHr = Math.max(0, Number(payload.operatingHours) || 0);
      mch.operatingHours = Math.round(nextHr * 10000) / 10000;
      if (mch.status === 'Running') {
        mch.lastStartedAt = nowIso;
      }
      state.preventiveSchedules.forEach((pm) => {
        if (pm.machineId === mch.id) {
          pm.complianceStatus = computeRunningHourPmStatus(pm, mch.operatingHours).complianceStatus;
        }
      });
      appendLog(state, actorEmail, 'Plant Operator', 'Assets', 'UPDATED_RUNNING_HOURS', mch.code, `Updated Total Running Hr to ${nextHr} hr`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/machines/') && url.endsWith('/status') && method === 'PATCH') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (mch.status === 'Running') {
        commitMachineElapsedHours(mch, nowMs);
      }
      const nextStatus = String(payload.status || 'Stopped');
      mch.status = nextStatus;
      mch.lastStartedAt = nextStatus === 'Running' ? nowIso : null;
      state.preventiveSchedules.forEach((pm) => {
        if (pm.machineId === mch.id) {
          pm.complianceStatus = computeRunningHourPmStatus(pm, mch.operatingHours).complianceStatus;
        }
      });
      appendLog(state, actorEmail, 'Plant Operator', 'Assets', 'UPDATED_MACHINE_STATUS', mch.code, `Switched ${mch.name} status to ${nextStatus} (${mch.operatingHours.toFixed(1)} hr)`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/machines/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (payload.code !== undefined) mch.code = String(payload.code);
      if (payload.name !== undefined) mch.name = String(payload.name);
      if (payload.assetType !== undefined) mch.assetType = sanitizeAssetType(payload.assetType);
      if (payload.sectionId !== undefined) mch.sectionId = Number(payload.sectionId) || mch.sectionId;
      if (payload.manufacturer !== undefined) mch.manufacturer = String(payload.manufacturer);
      if (payload.modelNumber !== undefined) mch.modelNumber = String(payload.modelNumber);
      if (payload.serialNumber !== undefined) mch.serialNumber = String(payload.serialNumber);
      if (payload.criticality !== undefined) mch.criticality = String(payload.criticality);
      if (payload.status !== undefined && String(payload.status) !== mch.status) {
        if (mch.status === 'Running') {
          commitMachineElapsedHours(mch, nowMs);
        }
        mch.status = String(payload.status);
        mch.lastStartedAt = mch.status === 'Running' ? nowIso : null;
      }
      if (payload.installedDate !== undefined) mch.installedDate = String(payload.installedDate);
      if (payload.operatingHours !== undefined) {
        mch.operatingHours = Math.max(0, Number(payload.operatingHours) || 0);
        if (mch.status === 'Running') {
          mch.lastStartedAt = nowIso;
        }
      }
      const effectiveHr = getEffectiveMachineRunningHours(mch, nowMs);
      state.preventiveSchedules.forEach((pm) => {
        if (pm.machineId === mch.id) {
          pm.complianceStatus = computeRunningHourPmStatus(pm, effectiveHr).complianceStatus;
        }
      });
      appendLog(state, actorEmail, 'Plant Engineer', 'Assets', 'UPDATED_MACHINE', mch.code, `Updated ${(mch.assetType || 'Machine').toLowerCase()} ${mch.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/machines/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetMch = state.machines.find((m) => m.id === id);
    const removedCompIds = new Set(state.components.filter((c) => c.machineId === id).map((c) => c.id));
    const removedPartIds = new Set(
      state.spareParts
        .filter((sp) => sp.machineId === id || (sp.componentId && removedCompIds.has(sp.componentId)))
        .map((sp) => sp.id)
    );
    state.machines = state.machines.filter((m) => m.id !== id);
    state.components = state.components.filter((c) => c.machineId !== id);
    state.spareParts = state.spareParts.filter((sp) => !removedPartIds.has(sp.id));
    state.spareStock = state.spareStock.filter((st) => !removedPartIds.has(st.sparePartId));
    state.lowStockAlerts = state.lowStockAlerts.filter((al) => !removedPartIds.has(al.sparePartId));
    state.preventiveSchedules = state.preventiveSchedules.filter((pm) => pm.machineId !== id);
    if (targetMch) {
      appendLog(state, actorEmail, 'Plant Engineer', 'Assets', 'DELETED_MACHINE', targetMch.code, `Deleted machine ${targetMch.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/components' && method === 'POST') {
    const id = nextId(state.components);
    state.components.push({
      id,
      code: payload.code,
      name: payload.name,
      machineId: Number(payload.machineId),
      category: payload.category,
      specification: payload.specification,
      condition: payload.condition || 'Optimal',
      installedDate: payload.installedDate || new Date().toISOString().slice(0, 10),
      nameplatePartNumber: payload.nameplatePartNumber ? String(payload.nameplatePartNumber) : '',
    });
    appendLog(state, actorEmail, 'Maintenance Engineer', 'Assets', 'ADDED_COMPONENT', payload.code, `Attached component ${payload.name}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/components/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const comp = state.components.find((c) => c.id === id);
    if (comp) {
      if (payload.code !== undefined) comp.code = String(payload.code);
      if (payload.name !== undefined) comp.name = String(payload.name);
      if (payload.machineId !== undefined) comp.machineId = Number(payload.machineId) || comp.machineId;
      if (payload.category !== undefined) comp.category = String(payload.category);
      if (payload.specification !== undefined) comp.specification = String(payload.specification);
      if (payload.condition !== undefined) comp.condition = String(payload.condition);
      if (payload.installedDate !== undefined) comp.installedDate = String(payload.installedDate);
      if (payload.nameplatePartNumber !== undefined) comp.nameplatePartNumber = String(payload.nameplatePartNumber);
      appendLog(state, actorEmail, 'Maintenance Engineer', 'Assets', 'UPDATED_COMPONENT', comp.code, `Updated component ${comp.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/components/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetComp = state.components.find((c) => c.id === id);
    const removedPartIds = new Set(state.spareParts.filter((sp) => sp.componentId === id).map((sp) => sp.id));
    state.components = state.components.filter((c) => c.id !== id);
    state.spareParts = state.spareParts.filter((sp) => sp.componentId !== id);
    state.spareStock = state.spareStock.filter((st) => !removedPartIds.has(st.sparePartId));
    state.lowStockAlerts = state.lowStockAlerts.filter((al) => !removedPartIds.has(al.sparePartId));
    if (targetComp) {
      appendLog(state, actorEmail, 'Maintenance Engineer', 'Assets', 'DELETED_COMPONENT', targetComp.code, `Deleted component ${targetComp.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/spare-parts' && method === 'POST') {
    const id = nextId(state.spareParts);
    state.spareParts.push({
      id,
      partNumber: payload.partNumber,
      name: payload.name,
      componentId: payload.componentId ? Number(payload.componentId) : null,
      machineId: payload.machineId ? Number(payload.machineId) : null,
      category: payload.category,
      specification: payload.specification ? String(payload.specification) : '',
      installedQty: payload.installedQty !== undefined ? Math.max(1, Number(payload.installedQty) || 1) : 1,
      unit: payload.unit || 'PCS',
      unitCost: Number(payload.unitCost) || 0,
      minStockLevel: Number(payload.minStockLevel) || 5,
      leadTimeDays: Number(payload.leadTimeDays) || 7,
      lifecycleStatus: payload.lifecycleStatus || 'Active',
      replacementPartNumber: payload.replacementPartNumber ? String(payload.replacementPartNumber) : '',
    });
    const stockId = nextId(state.spareStock);
    const initialStock = Number(payload.initialStock) || 0;
    const minLevel = Number(payload.minStockLevel) || 5;
    state.spareStock.push({
      id: stockId,
      sparePartId: id,
      binLocation: payload.binLocation || 'BIN-01',
      quantityOnHand: initialStock,
      reservedQty: 0,
      reorderPoint: minLevel,
      maxCapacity: Math.max(minLevel * 4, 25),
      lastCountedAt: new Date().toISOString(),
    });
    if (initialStock <= minLevel) {
      state.lowStockAlerts.unshift({
        id: nextId(state.lowStockAlerts),
        sparePartId: id,
        currentQty: initialStock,
        thresholdQty: minLevel,
        severity: initialStock === 0 ? 'Critical' : 'Warning',
        alertStatus: 'Active',
        triggeredAt: new Date().toISOString(),
      });
    }
    appendLog(state, actorEmail, 'Store Keeper', 'Assets', 'CATALOGED_SPARE_PART', payload.partNumber, `Cataloged spare part ${payload.name}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/spare-parts/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const sp = state.spareParts.find((p) => p.id === id);
    if (sp) {
      if (payload.partNumber !== undefined) sp.partNumber = String(payload.partNumber);
      if (payload.name !== undefined) sp.name = String(payload.name);
      if (payload.componentId !== undefined) sp.componentId = payload.componentId ? Number(payload.componentId) || null : null;
      if (payload.machineId !== undefined) sp.machineId = payload.machineId ? Number(payload.machineId) || null : null;
      if (payload.category !== undefined) sp.category = String(payload.category);
      if (payload.specification !== undefined) sp.specification = String(payload.specification);
      if (payload.installedQty !== undefined) sp.installedQty = Math.max(0, Number(payload.installedQty) || 0);
      if (payload.unit !== undefined) sp.unit = String(payload.unit);
      if (payload.unitCost !== undefined) sp.unitCost = Math.max(0, Number(payload.unitCost) || 0);
      if (payload.minStockLevel !== undefined) sp.minStockLevel = Math.max(0, Number(payload.minStockLevel) || 0);
      if (payload.leadTimeDays !== undefined) sp.leadTimeDays = Math.max(0, Number(payload.leadTimeDays) || 0);
      if (payload.lifecycleStatus !== undefined) sp.lifecycleStatus = payload.lifecycleStatus;
      if (payload.replacementPartNumber !== undefined) sp.replacementPartNumber = String(payload.replacementPartNumber);
      const st = state.spareStock.find((s) => s.sparePartId === id);
      if (st) {
        if (payload.binLocation !== undefined) st.binLocation = String(payload.binLocation);
        if (payload.initialStock !== undefined || payload.availableStock !== undefined) {
          st.quantityOnHand = Math.max(0, Number(payload.availableStock ?? payload.initialStock) || 0);
        }
        st.reorderPoint = sp.minStockLevel;
        st.lastCountedAt = new Date().toISOString();
      }
      appendLog(state, actorEmail, 'Store Keeper', 'Assets', 'UPDATED_SPARE_PART', sp.partNumber, `Updated spare part ${sp.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/spare-parts/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetPart = state.spareParts.find((p) => p.id === id);
    state.spareParts = state.spareParts.filter((p) => p.id !== id);
    state.spareStock = state.spareStock.filter((s) => s.sparePartId !== id);
    state.lowStockAlerts = state.lowStockAlerts.filter((a) => a.sparePartId !== id);
    if (targetPart) {
      appendLog(state, actorEmail, 'Store Keeper', 'Assets', 'DELETED_SPARE_PART', targetPart.partNumber, `Deleted spare part ${targetPart.name}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/breakdowns' && method === 'POST') {
    const id = nextId(state.breakdownLogs);
    state.breakdownLogs.unshift({
      id,
      ticketCode: payload.ticketCode,
      machineId: Number(payload.machineId),
      sectionId: payload.sectionId ? Number(payload.sectionId) : null,
      severity: payload.severity || 'Critical',
      failureMode: payload.failureMode,
      rootCause: payload.rootCause || 'Pending Investigation',
      actionTaken: 'Logged for maintenance intervention.',
      reportedBy: actorEmail,
      assignedTechnician: payload.assignedTechnician || actorEmail,
      downtimeMinutes: Number(payload.downtimeMinutes) || 0,
      status: 'Open',
      reportedAt: new Date().toISOString(),
      resolvedAt: null,
    });
    const mch = state.machines.find((m) => m.id === Number(payload.machineId));
    if (mch) {
      if (mch.status === 'Running') {
        commitMachineElapsedHours(mch);
      }
      mch.status = 'Breakdown';
      mch.lastStartedAt = null;
      mch.healthScore = 65;
    }
    appendLog(state, actorEmail, 'Maintenance Engineer', 'Maintenance', 'LOGGED_BREAKDOWN', payload.ticketCode, `Logged breakdown: ${payload.failureMode}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/breakdowns/') && method === 'PATCH') {
    const id = Number(url.split('/').pop());
    const bd = state.breakdownLogs.find((b) => b.id === id);
    if (bd) {
      bd.status = payload.status;
      bd.actionTaken = payload.actionTaken || bd.actionTaken;
      if (payload.status === 'Resolved') {
        const nowIso = new Date().toISOString();
        bd.resolvedAt = nowIso;
        const mch = state.machines.find((m) => m.id === bd.machineId);
        if (mch) {
          if (mch.status !== 'Running') {
            mch.lastStartedAt = nowIso;
          }
          mch.status = 'Running';
          mch.healthScore = 95;
        }
        state.machineHistory.unshift({
          id: nextId(state.machineHistory),
          machineId: bd.machineId,
          eventType: 'Breakdown Repair',
          summary: `Resolved ${bd.ticketCode}: ${bd.actionTaken}`,
          partsReplaced: 'See Stock Issues',
          technician: bd.assignedTechnician || actorEmail,
          costIncurred: 0,
          eventDate: nowIso.slice(0, 10),
        });
      }
      appendLog(state, actorEmail, 'Maintenance Engineer', 'Maintenance', 'UPDATED_BREAKDOWN', bd.ticketCode, `Updated status to ${payload.status}`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/daily-maintenance' && method === 'POST') {
    const id = nextId(state.dailyMaintenance);
    state.dailyMaintenance.unshift({
      id,
      machineId: Number(payload.machineId),
      checklistTitle: payload.checklistTitle,
      shift: normalizeShiftLabel(payload.shift),
      operatorName: payload.operatorName || actorEmail,
      lubricationOk: Boolean(payload.lubricationOk),
      pressureBar: payload.pressureBar || '6.2 BAR',
      temperatureCelsius: payload.temperatureCelsius || '44°C',
      vibrationMmS: payload.vibrationMmS || '1.4 mm/s',
      remarks: payload.remarks || 'Nominal parameters',
      status: payload.status || 'Completed',
      checkedAt: new Date().toISOString(),
    });
    appendLog(state, actorEmail, 'Maintenance Operator', 'Maintenance', 'DAILY_CHECKLIST', `DM-${id}`, `Completed daily checklist "${payload.checklistTitle}"`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/preventive-schedules' && method === 'POST') {
    const nowMs = Date.now();
    const id = nextId(state.preventiveSchedules);
    const targetMachineId = Number(payload.machineId) || 0;
    const mch = state.machines.find((m) => m.id === targetMachineId);
    const effectiveHr = mch ? getEffectiveMachineRunningHours(mch, nowMs) : 0;
    const existingForMachine = state.preventiveSchedules.filter(
      (p) => p.machineId === targetMachineId
    );
    const nextCounterNum =
      Number(payload.counterNumber) > 0
        ? Number(payload.counterNumber)
        : Math.max(
            existingForMachine.length,
            existingForMachine.reduce((mx, p) => Math.max(mx, Number(p.counterNumber) || 0), 0)
          ) + 1;
    const intervalHours = Math.max(1, Number(payload.intervalHours) || 500);
    const hasRemaining =
      payload.remainingHours !== undefined &&
      payload.remainingHours !== '' &&
      Number.isFinite(Number(payload.remainingHours));
    const nextDueRunningHr = hasRemaining
      ? Math.round((effectiveHr + Number(payload.remainingHours)) * 10000) / 10000
      : payload.nextDueRunningHr !== undefined && payload.nextDueRunningHr !== ''
      ? Math.max(0, Number(payload.nextDueRunningHr) || 0)
      : Math.round((effectiveHr + intervalHours) * 10000) / 10000;
    const scheduleCode =
      payload.scheduleCode && String(payload.scheduleCode).trim()
        ? String(payload.scheduleCode).trim()
        : `Counter ${nextCounterNum}`;
    const newSchedule: PreventiveSchedule = {
      id,
      scheduleCode,
      counterNumber: nextCounterNum,
      machineId: targetMachineId,
      title: payload.title,
      frequency: payload.frequency || `Every ${intervalHours} hr`,
      intervalHours,
      nextDueRunningHr,
      notes: payload.notes ? String(payload.notes) : '',
      assignedEngineer: payload.assignedEngineer || actorEmail,
      nextDueDate: payload.nextDueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      estimatedHours: Number(payload.estimatedHours) || 4,
      complianceStatus: 'On Schedule',
    };
    newSchedule.complianceStatus = computeRunningHourPmStatus(newSchedule, effectiveHr).complianceStatus;
    state.preventiveSchedules.push(newSchedule);
    appendLog(state, actorEmail, 'Reliability Engineer', 'Maintenance', 'CREATED_PM_SCHEDULE', scheduleCode, `Created maintenance counter "${payload.title}" (${intervalHours} hr interval)`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/preventive-schedules/') && url.endsWith('/complete') && method === 'POST') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const pm = state.preventiveSchedules.find((s) => s.id === id);
    if (pm) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const mch = state.machines.find((m) => m.id === pm.machineId);
      if (mch && mch.status === 'Running') {
        commitMachineElapsedHours(mch, nowMs);
      }
      const currentTotalHr = mch ? Number(mch.operatingHours) || 0 : 0;
      const completionHr =
        payload.runningHrAtCompletion !== undefined && payload.runningHrAtCompletion !== ''
          ? Math.max(0, Number(payload.runningHrAtCompletion) || 0)
          : currentTotalHr;
      if (mch && completionHr > mch.operatingHours) {
        mch.operatingHours = Math.round(completionHr * 10000) / 10000;
        if (mch.status === 'Running') {
          mch.lastStartedAt = nowIso;
        }
      }
      const partsUsedArr: { sparePartId: number; qty: number }[] = Array.isArray(payload.partsUsed) ? payload.partsUsed : [];
      const partSummaries: string[] = [];
      let totalPartCost = 0;
      for (const item of partsUsedArr) {
        const spId = Number(item.sparePartId) || 0;
        const qty = Math.max(0, Number(item.qty) || 0);
        if (!spId || qty <= 0) continue;
        const sp = state.spareParts.find((p) => p.id === spId);
        if (sp) {
          partSummaries.push(`${sp.partNumber} (${qty} ${sp.unit})`);
          totalPartCost += (Number(sp.unitCost) || 0) * qty;
        }
        const st = state.spareStock.find((s) => s.sparePartId === spId);
        if (st) {
          st.quantityOnHand = Math.max(0, st.quantityOnHand - qty);
          st.lastCountedAt = nowIso;
          if (st.quantityOnHand <= st.reorderPoint) {
            state.lowStockAlerts.unshift({
              id: nextId(state.lowStockAlerts),
              sparePartId: spId,
              currentQty: st.quantityOnHand,
              thresholdQty: st.reorderPoint,
              severity: st.quantityOnHand === 0 ? 'Critical' : 'Warning',
              alertStatus: 'Active',
              triggeredAt: nowIso,
            });
          }
        }
      }
      if (payload.partsUsedText && String(payload.partsUsedText).trim()) {
        partSummaries.push(String(payload.partsUsedText).trim());
      }
      state.machineHistory.unshift({
        id: nextId(state.machineHistory),
        machineId: pm.machineId,
        eventType: 'Scheduled Maintenance',
        counterName: pm.title,
        summary: `Completed ${pm.scheduleCode}: ${pm.title}`,
        partsReplaced: partSummaries.length > 0 ? partSummaries.join(', ') : 'None recorded',
        technician: payload.technician || pm.assignedEngineer || actorEmail,
        costIncurred: totalPartCost,
        eventDate: payload.eventDate || nowIso.slice(0, 10),
        completedAt: nowIso,
        runningHrAtCompletion: Math.round(completionHr * 10) / 10,
        notes: payload.notes ? String(payload.notes) : '',
        scheduleId: pm.id,
      });
      const intervalHr = Number(pm.intervalHours) > 0 ? Number(pm.intervalHours) : 500;
      const anchorTotalHr = mch ? Number(mch.operatingHours) || 0 : completionHr;
      pm.lastCompletedRunningHr = Math.round(completionHr * 10) / 10;
      pm.lastCompletedAt = nowIso;
      pm.nextDueRunningHr = Math.round((anchorTotalHr + intervalHr) * 10000) / 10000;
      state.preventiveSchedules.forEach((sched) => {
        if (sched.machineId === pm.machineId) {
          sched.complianceStatus = computeRunningHourPmStatus(sched, anchorTotalHr).complianceStatus;
        }
      });
      appendLog(state, actorEmail, 'Maintenance Engineer', 'Maintenance', 'COMPLETED_PM_SCHEDULE', pm.scheduleCode, `Completed ${pm.title} at ${completionHr.toFixed(1)} hr; counter reset to ${intervalHr} hr`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/preventive-schedules/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const pm = state.preventiveSchedules.find((s) => s.id === id);
    if (pm) {
      const nowMs = Date.now();
      const mch = state.machines.find((m) => m.id === (Number(payload.machineId) || pm.machineId));
      const effectiveHr = mch ? getEffectiveMachineRunningHours(mch, nowMs) : 0;
      if (payload.scheduleCode !== undefined) pm.scheduleCode = String(payload.scheduleCode);
      if (payload.counterNumber !== undefined) pm.counterNumber = Number(payload.counterNumber) || pm.counterNumber;
      if (payload.machineId !== undefined) pm.machineId = Number(payload.machineId) || pm.machineId;
      if (payload.title !== undefined) pm.title = String(payload.title);
      if (payload.intervalHours !== undefined) {
        pm.intervalHours = Math.max(1, Number(payload.intervalHours) || 500);
        pm.frequency = payload.frequency || `Every ${pm.intervalHours} hr`;
      } else if (payload.frequency !== undefined) {
        pm.frequency = String(payload.frequency);
      }
      if (
        payload.remainingHours !== undefined &&
        payload.remainingHours !== '' &&
        Number.isFinite(Number(payload.remainingHours))
      ) {
        pm.nextDueRunningHr =
          Math.round((effectiveHr + Number(payload.remainingHours)) * 10000) / 10000;
      } else if (payload.nextDueRunningHr !== undefined) {
        pm.nextDueRunningHr = Math.max(0, Number(payload.nextDueRunningHr) || 0);
      }
      if (payload.assignedEngineer !== undefined) pm.assignedEngineer = String(payload.assignedEngineer);
      if (payload.nextDueDate !== undefined) pm.nextDueDate = String(payload.nextDueDate);
      if (payload.estimatedHours !== undefined) pm.estimatedHours = Math.max(0.5, Number(payload.estimatedHours) || 1);
      if (payload.notes !== undefined) pm.notes = String(payload.notes);
      pm.complianceStatus = computeRunningHourPmStatus(pm, effectiveHr).complianceStatus;
      appendLog(state, actorEmail, 'Reliability Engineer', 'Maintenance', 'UPDATED_PM_SCHEDULE', pm.scheduleCode, `Updated maintenance counter "${pm.title}"`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/preventive-schedules/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetPm = state.preventiveSchedules.find((s) => s.id === id);
    state.preventiveSchedules = state.preventiveSchedules.filter((s) => s.id !== id);
    if (targetPm) {
      appendLog(state, actorEmail, 'Reliability Engineer', 'Maintenance', 'DELETED_PM_SCHEDULE', targetPm.scheduleCode, `Deleted schedule "${targetPm.title}"`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/complaints' && method === 'POST') {
    const id = nextId(state.complaints);
    state.complaints.unshift({
      id,
      complaintCode: payload.complaintCode,
      machineId: Number(payload.machineId),
      sectionId: payload.sectionId ? Number(payload.sectionId) : null,
      title: payload.title,
      description: payload.description,
      priority: payload.priority || 'High',
      workflowStage: payload.assignedTo && payload.assignedTo !== 'Unassigned' ? 'Assigned' : 'New',
      raisedBy: actorEmail,
      assignedTo: payload.assignedTo || 'Unassigned',
      workNotes: '',
      verifiedByProduction: 'Pending Verification',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    appendLog(state, actorEmail, 'Production Supervisor', 'Complaints', 'RAISED_COMPLAINT', payload.complaintCode, `Raised complaint "${payload.title}"`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.endsWith('/workflow') && method === 'PATCH') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]);
    const item = state.complaints.find((c) => c.id === id);
    if (item) {
      item.workflowStage = payload.nextStage;
      item.assignedTo = payload.assignedTo || actorEmail;
      item.workNotes = payload.workNotes || item.workNotes;
      item.verifiedByProduction = payload.verifiedByProduction || item.verifiedByProduction;
      item.updatedAt = new Date().toISOString();
      appendLog(state, actorEmail, 'Plant Engineer', 'Complaints', 'WORKFLOW_TRANSITION', item.complaintCode, `Moved complaint to [${payload.nextStage}]`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/store/issue' && method === 'POST') {
    const id = nextId(state.stockIssues);
    state.stockIssues.unshift({
      id,
      issueCode: payload.issueCode,
      sparePartId: Number(payload.sparePartId),
      machineId: payload.machineId ? Number(payload.machineId) : null,
      quantityIssued: Number(payload.quantityIssued),
      issuedTo: payload.issuedTo || actorEmail,
      workOrderRef: payload.workOrderRef,
      issuedBy: actorEmail,
      issuedAt: new Date().toISOString(),
    });
    const st = state.spareStock.find((s) => s.sparePartId === Number(payload.sparePartId));
    if (st) {
      st.quantityOnHand = Math.max(0, st.quantityOnHand - Number(payload.quantityIssued));
      st.lastCountedAt = new Date().toISOString();
      if (st.quantityOnHand <= st.reorderPoint) {
        state.lowStockAlerts.unshift({
          id: nextId(state.lowStockAlerts),
          sparePartId: st.sparePartId,
          currentQty: st.quantityOnHand,
          thresholdQty: st.reorderPoint,
          severity: st.quantityOnHand <= 1 ? 'Critical' : 'Warning',
          alertStatus: 'Active',
          triggeredAt: new Date().toISOString(),
        });
      }
    }
    appendLog(state, actorEmail, 'Store Keeper', 'Store', 'ISSUED_STOCK', payload.issueCode, `Issued ${payload.quantityIssued} units`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/store/receive' && method === 'POST') {
    const id = nextId(state.stockReceives);
    state.stockReceives.unshift({
      id,
      grnCode: payload.grnCode,
      sparePartId: Number(payload.sparePartId),
      supplierName: payload.supplierName,
      quantityReceived: Number(payload.quantityReceived),
      unitPrice: Number(payload.unitPrice) || 0,
      invoiceNumber: payload.invoiceNumber,
      receivedBy: actorEmail,
      receivedAt: new Date().toISOString(),
    });
    const st = state.spareStock.find((s) => s.sparePartId === Number(payload.sparePartId));
    if (st) {
      st.quantityOnHand += Number(payload.quantityReceived);
      st.lastCountedAt = new Date().toISOString();
      if (st.quantityOnHand > st.reorderPoint) {
        state.lowStockAlerts.forEach((a) => {
          if (a.sparePartId === st.sparePartId) {
            a.alertStatus = 'Resolved';
            a.currentQty = st.quantityOnHand;
          }
        });
      }
    }
    appendLog(state, actorEmail, 'Store Keeper', 'Store', 'RECEIVED_GRN', payload.grnCode, `Received ${payload.quantityReceived} units`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/procurement/requisitions' && method === 'POST') {
    const id = nextId(state.requisitions);
    state.requisitions.unshift({
      id,
      reqNumber: payload.reqNumber,
      sparePartId: payload.sparePartId ? Number(payload.sparePartId) : null,
      itemDescription: payload.itemDescription,
      requestedQty: Number(payload.requestedQty),
      estimatedTotalCost: Number(payload.estimatedTotalCost),
      departmentId: payload.departmentId ? Number(payload.departmentId) : null,
      requestedBy: actorEmail,
      urgency: payload.urgency || 'High',
      status: 'Pending Approval',
      createdAt: new Date().toISOString(),
    });
    appendLog(state, actorEmail, 'Procurement', 'Procurement', 'CREATED_REQUISITION', payload.reqNumber, `Raised requisition ${payload.reqNumber}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/procurement/approvals' && method === 'POST') {
    const reqItem = state.requisitions.find((r) => r.id === Number(payload.requisitionId));
    const newStatus =
      payload.decision === 'Approved'
        ? payload.vendorName
          ? 'PO Issued'
          : 'Approved'
        : 'Rejected';
    if (reqItem) {
      reqItem.status = newStatus;
    }
    state.approvals.unshift({
      id: nextId(state.approvals),
      requisitionId: Number(payload.requisitionId),
      approverName: actorEmail,
      approverRole: 'Procurement Approver',
      decision: payload.decision,
      comments: payload.comments || 'Approved',
      decidedAt: new Date().toISOString(),
    });
    if (reqItem && payload.decision === 'Approved' && payload.vendorName) {
      state.purchaseHistory.unshift({
        id: nextId(state.purchaseHistory),
        poNumber: `PO-${new Date().getFullYear()}-${String(reqItem.id).padStart(3, '0')}`,
        requisitionId: reqItem.id,
        vendorName: payload.vendorName,
        itemsSummary: `${reqItem.requestedQty}x ${reqItem.itemDescription}`,
        totalAmount: reqItem.estimatedTotalCost,
        deliveryStatus: 'In Transit',
        orderDate: new Date().toISOString().slice(0, 10),
      });
    }
    appendLog(state, actorEmail, 'Procurement Approver', 'Procurement', 'REQUISITION_DECISION', reqItem?.reqNumber || 'REQ', `Marked as ${newStatus}`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/users/') && url.endsWith('/role') && method === 'PATCH') {
    const parts = url.split('/');
    const userId = Number(parts[parts.length - 2]);
    const u = state.users.find((usr) => usr.id === userId);
    if (u) {
      u.role = sanitizePlantRole(payload.role);
      u.departmentId = payload.departmentId ? Number(payload.departmentId) : null;
      u.shift = payload.shift;
      u.rlsPolicyLevel = payload.rlsPolicyLevel;
      u.lastSyncedAt = new Date().toISOString();
      if (state.currentUser && state.currentUser.id === u.id) {
        state.currentUser = { ...u };
      }
      appendLog(state, actorEmail, 'Plant Admin', 'RLS Policy', 'UPDATED_USER_RLS_ROLE', u.email, `Assigned role [${payload.role}]`);
    }
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/documents' && method === 'POST') {
    const id = nextId(state.documents);
    state.documents.unshift({
      id,
      docCode: payload.docCode,
      title: payload.title,
      category: payload.category,
      machineId: payload.machineId ? Number(payload.machineId) : null,
      fileFormat: payload.fileFormat || 'PDF',
      fileSizeKb: Number(payload.fileSizeKb) || 500,
      version: payload.version || 'v1.0',
      uploadedBy: actorEmail,
      rlsAccessRole: payload.rlsAccessRole || 'All Authenticated Staff',
      uploadedAt: new Date().toISOString(),
    });
    appendLog(state, actorEmail, 'Documentation Engineer', 'Assets', 'UPLOADED_DOCUMENT', payload.docCode, `Registered document "${payload.title}"`);
    return saveLocalPlantState(state, activeCode);
  }

  if (url === '/api/update-requests' && method === 'POST') {
    const allReqs = loadGlobalUpdateRequests();
    const id = nextId(allReqs);
    const reqCode = payload.requestCode || `UPD-${Date.now().toString().slice(-5)}`;
    const nowIso = new Date().toISOString();
    const newItem: UpdateRequestItem = {
      id,
      requestCode: reqCode,
      companyCode: activeCode,
      companyName: payload.companyName || activeCode,
      senderEmail: actorEmail,
      senderName: payload.senderName || actorEmail.split('@')[0],
      senderRole: payload.senderRole || 'Plant User',
      requestType: payload.requestType || 'New Feature Request',
      targetModule: payload.targetModule || 'Whole Webapp',
      priority: payload.priority || 'Normal',
      title: payload.title,
      description: payload.description,
      status: 'Pending Review',
      superAdminReply: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const updatedReqs = [newItem, ...allReqs];
    saveGlobalUpdateRequests(updatedReqs);
    const isSuper = SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === actorEmail.toLowerCase());
    state.updateRequests = isSuper
      ? updatedReqs
      : updatedReqs.filter((r) => normalizeCode(r.companyCode) === activeCode);
    appendLog(
      state,
      actorEmail,
      newItem.senderRole,
      'Update Request',
      'SUBMITTED_UPDATE_REQUEST',
      reqCode,
      `Submitted Request For An Update: "${payload.title}"`
    );
    return saveLocalPlantState(state, activeCode);
  }

  if (url.startsWith('/api/update-requests/') && method === 'PATCH') {
    const parts = url.split('/');
    const reqId = Number(parts[parts.length - 1]);
    const allReqs = loadGlobalUpdateRequests();
    const target = allReqs.find((r) => r.id === reqId);
    if (target) {
      target.status = payload.status || target.status;
      target.superAdminReply =
        payload.superAdminReply !== undefined ? payload.superAdminReply : target.superAdminReply;
      target.updatedAt = new Date().toISOString();
      saveGlobalUpdateRequests(allReqs);
    }
    const isSuper = SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === actorEmail.toLowerCase());
    state.updateRequests = isSuper
      ? allReqs
      : allReqs.filter((r) => normalizeCode(r.companyCode) === activeCode);
    return saveLocalPlantState(state, activeCode);
  }

  return saveLocalPlantState(state, activeCode);
}

export function loadGlobalSubscriptions(): Record<string, CompanySubscriptionConfig> {
  try {
    const raw = localStorage.getItem(GLOBAL_SUBSCRIPTIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveGlobalSubscriptions(map: Record<string, CompanySubscriptionConfig>) {
  try {
    localStorage.setItem(GLOBAL_SUBSCRIPTIONS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function loadGlobalAnnouncements(): GlobalAnnouncementItem[] {
  try {
    const raw = localStorage.getItem(GLOBAL_ANNOUNCEMENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  const initial: GlobalAnnouncementItem[] = [
    {
      id: 1,
      title: 'MAINTEX Multi-Company Workspace Isolation Active',
      message:
        'Every registered company operates in an isolated workspace with Role-Based Access Control (RBAC).',
      severity: 'Info',
      targetCompanyCode: 'ALL',
      active: true,
      createdBy: 'mdmahfuj0987@gmail.com',
      createdAt: new Date().toISOString(),
    },
  ];
  return initial;
}

export function saveGlobalAnnouncements(list: GlobalAnnouncementItem[]) {
  try {
    localStorage.setItem(GLOBAL_ANNOUNCEMENTS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function buildMergedSuperAdminOverview(
  serverOverview: SuperAdminOverviewData | null,
  knownCompanies: CompanyDirectoryItem[],
  currentPlantData: PlantStateData
): SuperAdminOverviewData {
  const subMap = loadGlobalSubscriptions();
  const defaultExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  // 1. Merge companies
  const companyMap = new Map<string, CompanyDirectoryItem>();
  for (const c of serverOverview?.companies || []) {
    if (c.companyCode && !isRetiredOrDeletedCompany(c.companyCode, c.companyName)) {
      companyMap.set(c.companyCode, c);
    }
  }
  for (const c of knownCompanies) {
    if (c.companyCode && !isRetiredOrDeletedCompany(c.companyCode, c.companyName)) {
      const existing = companyMap.get(c.companyCode);
      if (!existing) {
        companyMap.set(c.companyCode, c);
      } else {
        companyMap.set(c.companyCode, {
          ...existing,
          userCount: Math.max(existing.userCount, c.userCount),
          departmentCount: Math.max(existing.departmentCount, c.departmentCount),
          machineCount: Math.max(existing.machineCount, c.machineCount),
          openBreakdowns: Math.max(existing.openBreakdowns, c.openBreakdowns),
          sparePartCount: Math.max(existing.sparePartCount, c.sparePartCount),
        });
      }
    }
  }

  // 2. Scan all local storage company states for users, logs, and table counts
  const userMap = new Map<string, PlantUser>();
  for (const u of serverOverview?.allUsers || []) {
    if (
      !isRetiredOrDeletedCompany(u.companyCode, u.companyName) &&
      !isDemoOrPlaceholderEmail(u.email)
    ) {
      userMap.set(`${u.email.toLowerCase()}::${u.companyCode || ''}`, u);
    }
  }

  const logList: ActivityLogItem[] = [...(serverOverview?.globalLogs || [])];
  const seenLogKeys = new Set(
    logList.map((l) => `${l.companyCode || ''}-${l.action}-${l.entityCode}-${l.createdAt}`)
  );

  const localCounts: Record<string, number> = {
    users: 0,
    departments: 0,
    sections: 0,
    machines: 0,
    components: 0,
    spare_parts: 0,
    breakdown_logs: 0,
    daily_maintenance: 0,
    preventive_schedules: 0,
    machine_history: 0,
    complaints: 0,
    spare_stock: 0,
    stock_issues: 0,
    stock_receives: 0,
    low_stock_alerts: 0,
    requisitions: 0,
    approvals: 0,
    purchase_history: 0,
    activity_logs: 0,
    documents: 0,
    update_requests: 0,
  };

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_KEY_PREFIX)) continue;
      const code = k.slice(STORAGE_KEY_PREFIX.length);
      if (!code || isRetiredOrDeletedCompany(code)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed: PlantStateData = JSON.parse(raw);
      const cleanUsers = (parsed.users || []).filter((u) => !isDemoOrPlaceholderEmail(u?.email));

      localCounts.users += cleanUsers.length;
      localCounts.departments += parsed.departments?.length || 0;
      localCounts.sections += parsed.sections?.length || 0;
      localCounts.machines += parsed.machines?.length || 0;
      localCounts.components += parsed.components?.length || 0;
      localCounts.spare_parts += parsed.spareParts?.length || 0;
      localCounts.breakdown_logs += parsed.breakdownLogs?.length || 0;
      localCounts.daily_maintenance += parsed.dailyMaintenance?.length || 0;
      localCounts.preventive_schedules += parsed.preventiveSchedules?.length || 0;
      localCounts.machine_history += parsed.machineHistory?.length || 0;
      localCounts.complaints += parsed.complaints?.length || 0;
      localCounts.spare_stock += parsed.spareStock?.length || 0;
      localCounts.stock_issues += parsed.stockIssues?.length || 0;
      localCounts.stock_receives += parsed.stockReceives?.length || 0;
      localCounts.low_stock_alerts += parsed.lowStockAlerts?.length || 0;
      localCounts.requisitions += parsed.requisitions?.length || 0;
      localCounts.approvals += parsed.approvals?.length || 0;
      localCounts.purchase_history += parsed.purchaseHistory?.length || 0;
      localCounts.activity_logs += parsed.activityLogs?.length || 0;
      localCounts.documents += parsed.documents?.length || 0;

      for (const u of cleanUsers) {
        const cCode = normalizeCode(u.companyCode || code);
        if (isRetiredOrDeletedCompany(cCode, u.companyName)) continue;
        const mapKey = `${u.email.toLowerCase()}::${cCode}`;
        if (!userMap.has(mapKey)) {
          userMap.set(mapKey, {
            ...u,
            companyCode: cCode,
            companyName: u.companyName || cCode,
            shift: normalizeShiftLabel(u.shift),
            status: u.rlsPolicyLevel === 'SUSPENDED_ACCOUNT' ? 'Suspended' : u.status || 'Active',
            createdAt: u.createdAt || u.lastSyncedAt || new Date().toISOString(),
          });
        }
      }

      for (const l of parsed.activityLogs || []) {
        const lKey = `${code}-${l.action}-${l.entityCode}-${l.createdAt}`;
        if (!seenLogKeys.has(lKey)) {
          seenLogKeys.add(lKey);
          logList.push({
            ...l,
            companyCode: l.companyCode || code,
            ipAddress: l.ipAddress || 'Browser Session / Local Sync',
          });
        }
      }
    }
  } catch {
    // ignore
  }

  for (const serverSub of serverOverview?.subscriptions || []) {
    if (!subMap[serverSub.companyCode]) {
      subMap[serverSub.companyCode] = serverSub;
    }
  }

  const companies = Array.from(companyMap.values()).map((c) => {
    const savedSub = subMap[c.companyCode];
    return {
      ...c,
      plantLocation: savedSub?.plantLocation || c.plantLocation || 'Industrial Zone, Bangladesh',
    };
  });

  const subscriptions: CompanySubscriptionConfig[] = companies.map((c) => {
    const existing = subMap[c.companyCode];
    if (existing) {
      return {
        ...existing,
        companyName: c.companyName || existing.companyName,
      };
    }
    const created: CompanySubscriptionConfig = {
      companyCode: c.companyCode,
      companyName: c.companyName,
      plantLocation: c.plantLocation || 'Industrial Zone, Bangladesh',
      plan: 'Enterprise',
      status: 'Active',
      expiresAt: defaultExpiry,
      maxMachines: 250,
      maxUsers: 100,
      maxStoreItems: 2000,
      updatedAt: new Date().toISOString(),
    };
    subMap[c.companyCode] = created;
    return created;
  });
  saveGlobalSubscriptions(subMap);

  const localAnnouncements = loadGlobalAnnouncements();
  const announcements =
    serverOverview?.announcements && serverOverview.announcements.length > 0
      ? serverOverview.announcements
      : localAnnouncements;

  const localReqs = loadGlobalUpdateRequests();
  localCounts.update_requests = localReqs.length;
  const reqMap = new Map<string, UpdateRequestItem>();
  for (const r of serverOverview?.updateRequests || []) {
    reqMap.set(r.requestCode, r);
  }
  for (const r of currentPlantData.updateRequests || []) {
    if (!reqMap.has(r.requestCode)) reqMap.set(r.requestCode, r);
  }
  for (const r of localReqs) {
    if (!reqMap.has(r.requestCode)) reqMap.set(r.requestCode, r);
  }

  const localBroadcasts = loadGlobalEmailBroadcasts();
  const broadcastMap = new Map<string, EmailBroadcastLogItem>();
  for (const b of serverOverview?.emailBroadcasts || []) {
    broadcastMap.set(b.broadcastCode, b);
  }
  for (const b of localBroadcasts) {
    if (!broadcastMap.has(b.broadcastCode)) {
      broadcastMap.set(b.broadcastCode, b);
    }
  }
  const emailBroadcasts = Array.from(broadcastMap.values()).sort((a, b) =>
    b.sentAt > a.sentAt ? 1 : -1
  );

  const allUsers = Array.from(userMap.values()).sort((a, b) =>
    (b.lastSyncedAt || '') > (a.lastSyncedAt || '') ? 1 : -1
  );

  const sortedLogs = logList
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, 250);

  const tableBreakdown =
    serverOverview?.systemHealth?.tableBreakdown ||
    Object.entries(localCounts).map(([tableName, count]) => ({ tableName, count }));

  const totalRecordsCount = tableBreakdown.reduce((sum, item) => sum + item.count, 0);
  let lastBackupAt = serverOverview?.systemHealth?.lastBackupAt || new Date().toISOString();
  try {
    const savedBackup = localStorage.getItem(LAST_MANUAL_BACKUP_KEY);
    if (savedBackup && savedBackup > lastBackupAt) {
      lastBackupAt = savedBackup;
    }
  } catch {
    // ignore
  }

  return {
    allUsers,
    companies,
    subscriptions,
    globalLogs: sortedLogs,
    announcements,
    updateRequests: Array.from(reqMap.values()),
    emailBroadcasts,
    smtpConfigured: Boolean(serverOverview?.smtpConfigured),
    systemHealth: {
      dbStatus: serverOverview ? 'Connected' : 'Local Preview (Sign In Required)',
      databaseEngine: serverOverview
        ? serverOverview.systemHealth.databaseEngine
        : 'Browser Local Cache (Cloud Firestore Not Connected)',
      serverUptimeSeconds:
        serverOverview?.systemHealth?.serverUptimeSeconds ||
        Math.max(1, Math.floor((Date.now() - CLIENT_BOOT_MS) / 1000)),
      totalRecordsCount,
      tableBreakdown,
      lastBackupAt,
    },
  };
}

export function updateLocalSuperAdminUser(
  userId: number,
  userEmail: string,
  companyCode: string,
  updates: {
    role?: string;
    status?: 'Active' | 'Suspended';
    shift?: string;
  }
) {
  const cleanCode = normalizeCode(companyCode);
  if (!cleanCode) return;
  try {
    const key = getStorageKey(cleanCode);
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const state: PlantStateData = JSON.parse(raw);
    state.users = (state.users || []).map((u) => {
      if (u.id === userId || u.email.toLowerCase() === userEmail.toLowerCase()) {
        const nextRole = updates.role || u.role;
        const nextStatus = updates.status || u.status || 'Active';
        const nextRls =
          nextStatus === 'Suspended'
            ? 'SUSPENDED_ACCOUNT'
            : nextRole.toLowerCase().includes('admin')
            ? 'FULL_RLS_SUPERUSER'
            : 'COMPANY_RLS_SCOPED';
        return {
          ...u,
          role: nextRole,
          status: nextStatus,
          shift: updates.shift ? normalizeShiftLabel(updates.shift) : u.shift,
          rlsPolicyLevel: nextRls,
          lastSyncedAt: new Date().toISOString(),
        };
      }
      return u;
    });
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function updateLocalCompanySubscription(
  companyCode: string,
  updates: Partial<CompanySubscriptionConfig>
): CompanySubscriptionConfig {
  const cleanCode = normalizeCode(companyCode);
  const map = loadGlobalSubscriptions();
  const current: CompanySubscriptionConfig = map[cleanCode] || {
    companyCode: cleanCode,
    companyName: updates.companyName || cleanCode,
    plantLocation: updates.plantLocation || 'Industrial Zone, Bangladesh',
    plan: 'Enterprise',
    status: 'Active',
    expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    maxMachines: 250,
    maxUsers: 100,
    maxStoreItems: 2000,
    updatedAt: new Date().toISOString(),
  };
  const next: CompanySubscriptionConfig = {
    ...current,
    ...updates,
    companyCode: cleanCode,
    updatedAt: new Date().toISOString(),
  };
  map[cleanCode] = next;
  saveGlobalSubscriptions(map);
  return next;
}

export function createLocalAnnouncement(
  payload: {
    title: string;
    message: string;
    severity: 'Info' | 'Warning' | 'Critical';
    targetCompanyCode: string;
  },
  actorEmail: string
): GlobalAnnouncementItem {
  const list = loadGlobalAnnouncements();
  const nextId = list.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
  const created: GlobalAnnouncementItem = {
    id: nextId,
    title: payload.title.trim(),
    message: payload.message.trim(),
    severity: payload.severity || 'Info',
    targetCompanyCode: payload.targetCompanyCode || 'ALL',
    active: true,
    createdBy: actorEmail,
    createdAt: new Date().toISOString(),
  };
  saveGlobalAnnouncements([created, ...list]);
  return created;
}

export function toggleLocalAnnouncement(id: number, active: boolean) {
  const list = loadGlobalAnnouncements().map((a) => (a.id === id ? { ...a, active } : a));
  saveGlobalAnnouncements(list);
}

export function deleteLocalAnnouncement(id: number) {
  const list = loadGlobalAnnouncements().filter((a) => a.id !== id);
  saveGlobalAnnouncements(list);
}

export function recordLocalBackupTimestamp(): string {
  const iso = new Date().toISOString();
  try {
    localStorage.setItem(LAST_MANUAL_BACKUP_KEY, iso);
  } catch {
    // ignore
  }
  return iso;
}

export function loadGlobalEmailBroadcasts(): EmailBroadcastLogItem[] {
  try {
    const raw = localStorage.getItem(GLOBAL_EMAIL_BROADCASTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function recordLocalEmailBroadcast(
  payload: {
    subject: string;
    bodyText: string;
    targetAudienceLabel: string;
    recipientEmails: string[];
    attachments: { name: string; mimeType: string; sizeBytes: number }[];
    deliveryMode?: 'SMTP_VERIFIED' | 'QUEUED_GMAIL_DISPATCH';
    broadcastCode?: string;
  },
  actorEmail: string
): EmailBroadcastLogItem {
  const list = loadGlobalEmailBroadcasts();
  const nextId = list.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
  const code = payload.broadcastCode || `MAIL-${String(1000 + nextId)}`;
  const item: EmailBroadcastLogItem = {
    id: nextId,
    broadcastCode: code,
    senderName: OFFICIAL_SENDER_NAME,
    senderEmail: OFFICIAL_SENDER_EMAIL,
    subject: payload.subject.trim(),
    bodyText: payload.bodyText.trim(),
    targetAudienceLabel: payload.targetAudienceLabel || 'All Active Users',
    recipientEmails: payload.recipientEmails,
    recipientCount: payload.recipientEmails.length,
    attachments: payload.attachments || [],
    deliveryMode: payload.deliveryMode || 'QUEUED_GMAIL_DISPATCH',
    sentBy: actorEmail,
    sentAt: new Date().toISOString(),
  };
  const nextList = [item, ...list.filter((x) => x.broadcastCode !== code)].slice(0, 100);
  try {
    localStorage.setItem(GLOBAL_EMAIL_BROADCASTS_KEY, JSON.stringify(nextList));
  } catch {
    // ignore
  }
  return item;
}

export function getAllLocalStorageCompanyStates(): Record<string, PlantStateData> {
  const result: Record<string, PlantStateData> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_KEY_PREFIX)) continue;
      const code = k.slice(STORAGE_KEY_PREFIX.length).toUpperCase();
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      try {
        result[code] = JSON.parse(raw);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return result;
}

export function restoreLocalPlantStateFromBackup(json: any): {
  success: boolean;
  message?: string;
  restoredCompanies: string[];
  userCount: number;
  machineCount: number;
} {
  try {
    if (!json || typeof json !== 'object') {
      return {
        success: false,
        message: 'Invalid backup JSON format',
        restoredCompanies: [],
        userCount: 0,
        machineCount: 0,
      };
    }

    const restoredCompanies: string[] = [];
    let userCount = 0;
    let machineCount = 0;

    if (json.allCompanyStates && typeof json.allCompanyStates === 'object') {
      for (const [code, state] of Object.entries(json.allCompanyStates)) {
        if (state && typeof state === 'object') {
          const plantState = state as PlantStateData;
          saveLocalPlantState(plantState, code);
          restoredCompanies.push(code);
          userCount += plantState.users?.length || 0;
          machineCount += plantState.machines?.length || 0;
        }
      }
    } else if (json.data && typeof json.data === 'object') {
      const targetCode = json.scope && json.scope !== 'ALL' ? json.scope : 'MAIN';
      saveLocalPlantState(json.data as PlantStateData, targetCode);
      restoredCompanies.push(targetCode);
      userCount += json.data.users?.length || 0;
      machineCount += json.data.machines?.length || 0;
    } else if (Array.isArray(json.machines) || Array.isArray(json.users)) {
      const targetCode = json.users?.[0]?.companyCode || 'MAIN';
      saveLocalPlantState(json as PlantStateData, targetCode);
      restoredCompanies.push(targetCode);
      userCount += json.users?.length || 0;
      machineCount += json.machines?.length || 0;
    }

    return {
      success: true,
      restoredCompanies,
      userCount,
      machineCount,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Failed to parse and restore backup',
      restoredCompanies: [],
      userCount: 0,
      machineCount: 0,
    };
  }
}

