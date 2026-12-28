import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  type ActivityLogItem,
  type CompanyDirectoryItem,
  type CompanySubscriptionConfig,
  type EmailBroadcastLogItem,
  type GlobalAnnouncementItem,
  type Machine,
  OFFICIAL_SENDER_EMAIL,
  OFFICIAL_SENDER_NAME,
  PLANT_ROLES,
  PLANT_SHIFTS,
  type CompanyInvite,
  type PlantStateData,
  type PlantUser,
  type SectionInvite,
  SUPER_ADMIN_EMAILS,
  type SuperAdminOverviewData,
  type UpdateRequestItem,
  applyMachineRunningHourDelta,
  canEditSectionForUser,
  commitMachineAndLinkedSessionHours,
  computeRunningHourPmStatus,
  generateDuplicateAssetEntries,
  getEffectiveMachineRunningHours,
  getSparePartParentMachineId,
  isAdminRoleName,
  isMemberSectionScoped,
  mergeAvailableRoles,
  moveOrderedSubset,
  moveSparePartOrdered,
  normalizeShiftLabel,
  sanitizeAssetType,
  sanitizePlantRole,
} from '../types.ts';
import {
  auth,
  db,
  handleFirestoreError,
  isFirebaseConfigured,
  isOfflineOrUnavailableError,
  OperationType,
  retryFirestoreNetwork,
} from './firebase.ts';

async function getDocWithOfflineRetry(ref: ReturnType<typeof doc>) {
  try {
    return await getDoc(ref);
  } catch (err) {
    if (!isOfflineOrUnavailableError(err)) {
      throw err;
    }
    await retryFirestoreNetwork();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return await getDoc(ref);
  }
}

const CLIENT_BOOT_MS = Date.now();
const VALID_COMPANY_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const inFlightEnsurePromises = new Map<string, Promise<PlantStateData>>();

export function isFirestoreReadyForAuth(): boolean {
  return Boolean(isFirebaseConfigured && auth?.currentUser && auth.currentUser.emailVerified);
}

export function normalizeCompanyCodeForDoc(raw?: string | null): string {
  const cleaned = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  return cleaned;
}

export function isValidCompanyCodeForDoc(code: string): boolean {
  return VALID_COMPANY_ID_REGEX.test(code);
}

function isSuperAdminEmailAddress(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === clean);
}

function toIsoString(ts: unknown): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') return ts;
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof (ts as any)?.toDate === 'function') {
    return (ts as any).toDate().toISOString();
  }
  return new Date().toISOString();
}

function sanitizeRole(role?: string | null): string {
  return sanitizePlantRole(role);
}

// Session commit helper imported from ../types.ts (commitMachineAndLinkedSessionHours)

function stripUndefinedDeep<T>(value: T): T {
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function normalizeCustomRolesList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const presetLower = new Set((PLANT_ROLES as readonly string[]).map((r) => r.toLowerCase()));
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (presetLower.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 40) break;
  }
  return out;
}

function addRoleToCustomRoles(current: string[] | undefined, role: string): string[] {
  return normalizeCustomRolesList([...(current || []), role]);
}

function buildWorkspaceArraysPayload(state: Partial<PlantStateData>) {
  const customRoles = normalizeCustomRolesList(state.customRoles);
  return stripUndefinedDeep({
    departments: (state.departments || []).slice(0, 200),
    users: (state.users || []).slice(0, 300),
    sections: (state.sections || []).slice(0, 300),
    machines: (state.machines || []).slice(0, 500),
    components: (state.components || []).slice(0, 800),
    spareParts: (state.spareParts || []).slice(0, 800),
    breakdownLogs: (state.breakdownLogs || []).slice(0, 500),
    dailyMaintenance: (state.dailyMaintenance || []).slice(0, 500),
    preventiveSchedules: (state.preventiveSchedules || []).slice(0, 500),
    machineHistory: (state.machineHistory || []).slice(0, 500),
    complaints: (state.complaints || []).slice(0, 500),
    spareStock: (state.spareStock || []).slice(0, 800),
    stockIssues: (state.stockIssues || []).slice(0, 500),
    stockReceives: (state.stockReceives || []).slice(0, 500),
    lowStockAlerts: (state.lowStockAlerts || []).slice(0, 500),
    requisitions: (state.requisitions || []).slice(0, 500),
    approvals: (state.approvals || []).slice(0, 500),
    purchaseHistory: (state.purchaseHistory || []).slice(0, 500),
    activityLogs: (state.activityLogs || []).slice(0, 250),
    documents: (state.documents || []).slice(0, 500),
    ...(customRoles.length > 0 ? { customRoles } : {}),
  });
}

function appendWorkspaceLog(
  state: PlantStateData,
  actorEmail: string,
  actorRole: string,
  module: string,
  action: string,
  entityCode: string,
  details: string,
  companyCode: string
) {
  const nextId =
    state.activityLogs.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
  state.activityLogs = [
    {
      id: nextId,
      companyCode,
      actorEmail,
      actorRole,
      module,
      action,
      entityCode,
      details,
      ipAddress: 'Firestore Verified Session',
      createdAt: new Date().toISOString(),
    },
    ...state.activityLogs,
  ].slice(0, 250);
}

function mapWorkspaceDocToPlantState(
  companyCode: string,
  wsData: any,
  currentUserDoc?: PlantUser,
  announcements: GlobalAnnouncementItem[] = [],
  updateRequests: UpdateRequestItem[] = [],
  companyOwnerUid?: string
): PlantStateData {
  const arrays = buildWorkspaceArraysPayload(wsData || {});
  const customRoles = normalizeCustomRolesList(wsData?.customRoles);
  return {
    currentUser: currentUserDoc || arrays.users[0],
    updateRequests,
    globalAnnouncements: announcements,
    ...arrays,
    customRoles,
    companyOwnerUid,
    syncedAt: toIsoString(wsData?.updatedAt),
  };
}

export async function ensureCompanyAndMemberInFirestore(params: {
  companyCode: string;
  companyName: string;
  selectedRole?: string;
  selectedShift?: string;
  starterSeed?: Partial<PlantStateData>;
  inviteToken?: string;
  inviteScope?: 'section' | 'company';
  expectedSectionId?: number;
  explicitRoleChange?: boolean;
  onSyncWarning?: (err: unknown) => void;
}): Promise<PlantStateData> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    throw new Error('Firebase Google authentication required.');
  }
  if (!fbUser.emailVerified) {
    throw new Error('Verified Google email is required to write to Cloud Firestore.');
  }

  const companyCode = normalizeCompanyCodeForDoc(params.companyCode || params.companyName);
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode)) {
    throw new Error(
      `Invalid Company Access Code "${params.companyCode || ''}". Use 1-128 English letters, numbers, "-" or "_".`
    );
  }

  const dedupeKey = `${companyCode}::${fbUser.uid}::${params.inviteToken || ''}::${params.explicitRoleChange ? params.selectedRole || '' : ''}`;
  const existingPromise = inFlightEnsurePromises.get(dedupeKey);
  if (existingPromise) {
    return existingPromise;
  }

  const runPromise = (async (): Promise<PlantStateData> => {
    const companyName = (params.companyName || '').trim().slice(0, 200) || companyCode;
    const email = fbUser.email!.trim().toLowerCase();
    const displayName =
      (fbUser.displayName || '').trim().slice(0, 160) ||
      email.split('@')[0]?.slice(0, 160) ||
      'Operator';
    const role = sanitizeRole(params.selectedRole);
    const shift = normalizeShiftLabel(params.selectedShift || PLANT_SHIFTS[0]);
    const rlsPolicyLevel = isAdminRoleName(role)
      ? 'FULL_RLS_SUPERUSER'
      : 'COMPANY_RLS_SCOPED';
    const cleanInviteToken = (params.inviteToken || '').trim().slice(0, 128);

    const companyRef = doc(db, 'companies', companyCode);
    const memberRef = doc(db, 'companies', companyCode, 'members', fbUser.uid);
    const workspaceRef = doc(db, 'companies', companyCode, 'workspace', 'state');

    let companySnap;
    const memberPrefetchPromise = getDocWithOfflineRetry(memberRef).catch(() => null);
    const workspacePrefetchPromise = getDocWithOfflineRetry(workspaceRef).catch(() => null);
    try {
      companySnap = await getDocWithOfflineRetry(companyRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `companies/${companyCode}`);
    }

    const nowIso = new Date().toISOString();

    if (!companySnap.exists()) {
      if (cleanInviteToken) {
        throw new Error('This invite link points to a company workspace that no longer exists.');
      }
      // Brand new company workspace: write CompanyProfile -> PlantMember -> CompanyWorkspace directly via setDoc
      const initialUser: PlantUser = {
        id: 1,
        uid: fbUser.uid,
        email,
        displayName,
        companyCode,
        companyName,
        role,
        departmentId: null,
        phone: '',
        shift,
        rlsPolicyLevel,
        status: 'Active',
        createdAt: nowIso,
        lastSyncedAt: nowIso,
      };

      const initialLog: ActivityLogItem = {
        id: 1,
        companyCode,
        actorEmail: email,
        actorRole: role,
        module: 'Workspace',
        action: 'INITIALIZED_FIRESTORE_WORKSPACE',
        entityCode: companyCode,
        details: `Created Firestore workspace for ${companyName} (${companyCode})`,
        ipAddress: 'Firestore Verified Session',
        createdAt: nowIso,
      };

      try {
        await setDoc(companyRef, {
          companyCode,
          companyName,
          plantLocation: 'Industrial Plant Facility',
          ownerUid: fbUser.uid,
          plan: 'Free',
          status: 'Active',
          expiresAt: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
          maxMachines: 150,
          maxUsers: 50,
          maxStoreItems: 500,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `companies/${companyCode}`);
      }

      try {
        await setDoc(memberRef, {
          uid: fbUser.uid,
          email,
          displayName,
          companyCode,
          companyName,
          role,
          departmentId: null,
          phone: '',
          shift,
          rlsPolicyLevel,
          status: 'Active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `companies/${companyCode}/members/${fbUser.uid}`
        );
      }

      const initialWorkspaceState = buildWorkspaceArraysPayload({
        ...(params.starterSeed || {}),
        users: [initialUser],
        customRoles: addRoleToCustomRoles(params.starterSeed?.customRoles, role),
        activityLogs: [initialLog, ...(params.starterSeed?.activityLogs || [])],
      });

      try {
        await setDoc(workspaceRef, {
          companyCode,
          updatedByUid: fbUser.uid,
          ...initialWorkspaceState,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `companies/${companyCode}/workspace/state`
        );
      }

      console.info(
        `[Firestore] Created new company "${companyName}" (${companyCode}) with member ${email} and initial workspace state.`
      );

      return mapWorkspaceDocToPlantState(
        companyCode,
        {
          ...initialWorkspaceState,
          updatedAt: nowIso,
        },
        initialUser,
        [],
        [],
        fbUser.uid
      );
    }

    const companyOwnerUid = String(companySnap.data()?.ownerUid || '');
    const companyStoredName = String(companySnap.data()?.companyName || companyName);
    const isOwnerOrSuper =
      companyOwnerUid === fbUser.uid || isSuperAdminEmailAddress(email);

    // Validate invite token (company-wide or section-specific) if joining through a link
    let verifiedInvite: SectionInvite | null = null;
    let verifiedCompanyInvite: CompanyInvite | null = null;
    if (cleanInviteToken) {
      if (params.inviteScope === 'company' || cleanInviteToken.startsWith('co_')) {
        verifiedCompanyInvite = await lookupCompanyInviteInFirestore(companyCode, cleanInviteToken);
        if (!verifiedCompanyInvite || !verifiedCompanyInvite.active) {
          throw new Error(
            'This company invite link is invalid or has been revoked by a company admin.'
          );
        }
      } else {
        verifiedInvite = await lookupSectionInviteInFirestore(companyCode, cleanInviteToken);
        if (!verifiedInvite || !verifiedInvite.active) {
          throw new Error(
            'This section invite link is invalid or has been revoked by the company admin.'
          );
        }
        if (
          params.expectedSectionId &&
          params.expectedSectionId > 0 &&
          Number(verifiedInvite.sectionId) !== Number(params.expectedSectionId)
        ) {
          throw new Error(
            'This invite link is mismatched (section ID does not match token). Clear this invite or ask your Plant Admin for a fresh link.'
          );
        }
      }
    }

    // Existing company: reuse prefetched member document when available
    let memberSnap = await memberPrefetchPromise;
    if (!memberSnap) {
      try {
        memberSnap = await getDocWithOfflineRetry(memberRef);
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.GET,
          `companies/${companyCode}/members/${fbUser.uid}`
        );
      }
    }

    let currentMemberUser: PlantUser;
    if (!memberSnap.exists()) {
      let joinRole: string;
      let joinRlsPolicyLevel: string;
      let assignedSectionIds: number[] | undefined;

      if (verifiedCompanyInvite) {
        // Strictly bind role and RLS scope to the company-wide invite document (enforced by Firestore rules)
        joinRole = sanitizeRole(verifiedCompanyInvite.defaultRole);
        joinRlsPolicyLevel = isAdminRoleName(joinRole)
          ? 'FULL_RLS_SUPERUSER'
          : 'COMPANY_RLS_SCOPED';
        assignedSectionIds = undefined;
      } else {
        const requestedRole = verifiedInvite
          ? (params.selectedRole && !isAdminRoleName(params.selectedRole)
              ? sanitizeRole(params.selectedRole)
              : sanitizeRole(verifiedInvite.defaultRole))
          : role;
        joinRole = isOwnerOrSuper && !verifiedInvite
          ? requestedRole
          : isAdminRoleName(requestedRole)
          ? (verifiedInvite?.defaultRole && !isAdminRoleName(verifiedInvite.defaultRole)
              ? verifiedInvite.defaultRole
              : 'Technician')
          : requestedRole;
        joinRlsPolicyLevel = isOwnerOrSuper && !verifiedInvite
          ? rlsPolicyLevel
          : 'COMPANY_RLS_SCOPED';
        assignedSectionIds = verifiedInvite ? [Number(verifiedInvite.sectionId)] : undefined;
      }

      const memberPayload: Record<string, any> = {
        uid: fbUser.uid,
        email,
        displayName,
        companyCode,
        companyName: companyStoredName,
        role: joinRole,
        departmentId: null,
        phone: '',
        shift,
        rlsPolicyLevel: joinRlsPolicyLevel,
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (assignedSectionIds) {
        memberPayload.assignedSectionIds = assignedSectionIds;
        memberPayload.inviteToken = cleanInviteToken;
      } else if (verifiedCompanyInvite) {
        memberPayload.inviteToken = cleanInviteToken;
      }

      try {
        await setDoc(memberRef, memberPayload);
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `companies/${companyCode}/members/${fbUser.uid}`
        );
      }
      currentMemberUser = {
        id: Date.now() % 100000,
        uid: fbUser.uid,
        email,
        displayName,
        companyCode,
        companyName: companyStoredName,
        role: joinRole,
        departmentId: null,
        assignedSectionIds,
        inviteToken: verifiedInvite || verifiedCompanyInvite ? cleanInviteToken : undefined,
        phone: '',
        shift,
        rlsPolicyLevel: joinRlsPolicyLevel,
        status: 'Active',
        createdAt: nowIso,
        lastSyncedAt: nowIso,
      };
    } else {
      const mData = memberSnap.data();
      if (mData.status === 'Suspended') {
        throw new Error('Your account has been suspended for this company workspace.');
      }

      const existingRole = String(mData.role || PLANT_ROLES[0]);
      const existingShift = normalizeShiftLabel(mData.shift || PLANT_SHIFTS[0]);
      const existingRls = String(mData.rlsPolicyLevel || 'COMPANY_RLS_SCOPED');
      const existingAssignedSections: number[] | undefined = Array.isArray(mData.assignedSectionIds)
        ? mData.assignedSectionIds.map((x: any) => Number(x)).filter((n: number) => Number.isFinite(n) && n > 0)
        : undefined;
      const existingInviteToken: string | undefined =
        typeof mData.inviteToken === 'string' && mData.inviteToken ? mData.inviteToken : undefined;

      // Determine whether caller wants to update role cleanly and whether Firestore rules allow it
      // (When an existing member opens a company-wide invite link, keep their current role unchanged.)
      const canSelfChangeRole =
        !verifiedCompanyInvite &&
        (params.explicitRoleChange ||
          (Boolean(params.selectedRole) &&
            params.selectedRole!.trim().length > 0 &&
            sanitizeRole(params.selectedRole) !== existingRole));

      const desiredRole = canSelfChangeRole ? sanitizeRole(params.selectedRole) : existingRole;
      const isActorCoAdmin = isOwnerOrSuper || isAdminRoleName(existingRole);

      if (verifiedInvite && !isActorCoAdmin) {
        const targetSectionId = Number(verifiedInvite.sectionId);
        const alreadyInTargetSection = Boolean(
          existingAssignedSections && existingAssignedSections.includes(targetSectionId)
        );
        if (!alreadyInTargetSection) {
          throw new Error(
            `This account is already registered in ${companyStoredName}${
              existingAssignedSections?.length ? ' under a different section' : ''
            }. Only a Plant Admin can reassign your section in Users & Roles.`
          );
        }
      }
      let nextRole = existingRole;
      let nextRls = existingRls;

      if (canSelfChangeRole && desiredRole !== existingRole) {
        if (isActorCoAdmin) {
          nextRole = desiredRole;
          nextRls = isAdminRoleName(desiredRole) ? 'FULL_RLS_SUPERUSER' : 'COMPANY_RLS_SCOPED';
        } else if (!isAdminRoleName(desiredRole) && !isAdminRoleName(existingRole)) {
          // Non-admin member updating to another non-admin role (allowed by Firestore rules)
          nextRole = desiredRole;
          nextRls = 'COMPANY_RLS_SCOPED';
        } else if (params.explicitRoleChange && isAdminRoleName(desiredRole)) {
          throw new Error(
            `Only a company creator or admin can assign the "${desiredRole}" admin role. Ask your plant admin to update your role in Users & Roles.`
          );
        }
      }

      const nextShift = params.selectedShift ? shift : existingShift;
      const needsMemberUpdate =
        nextRole !== existingRole ||
        nextRls !== existingRls ||
        nextShift !== existingShift ||
        (mData.displayName || '') !== displayName;

      if (needsMemberUpdate) {
        const updatePayload: Record<string, any> = {
          displayName,
          companyName: mData.companyName || companyStoredName,
          shift: nextShift,
          role: nextRole,
          updatedAt: serverTimestamp(),
        };
        if (isActorCoAdmin && nextRls !== existingRls) {
          updatePayload.rlsPolicyLevel = nextRls;
        }
        try {
          await updateDoc(memberRef, updatePayload);
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.UPDATE,
            `companies/${companyCode}/members/${fbUser.uid}`
          );
        }
      }

      currentMemberUser = {
        id: 1,
        uid: mData.uid,
        email: mData.email,
        displayName: displayName || mData.displayName,
        companyCode,
        companyName: mData.companyName || companyStoredName,
        role: nextRole,
        departmentId: mData.departmentId ?? null,
        assignedSectionIds: existingAssignedSections,
        inviteToken: existingInviteToken,
        phone: mData.phone || '',
        shift: nextShift,
        rlsPolicyLevel: nextRls,
        status: mData.status || 'Active',
        createdAt: toIsoString(mData.createdAt),
        lastSyncedAt: nowIso,
      };
    }

    // Reuse prefetched workspace/state snapshot when available
    let wsSnap = await workspacePrefetchPromise;
    if (!wsSnap) {
      try {
        wsSnap = await getDocWithOfflineRetry(workspaceRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `companies/${companyCode}/workspace/state`);
      }
    }

    if (!wsSnap.exists()) {
      const initialWorkspaceState = buildWorkspaceArraysPayload({
        users: [currentMemberUser],
        customRoles: addRoleToCustomRoles([], currentMemberUser.role),
        activityLogs: [
          {
            id: 1,
            companyCode,
            actorEmail: email,
            actorRole: currentMemberUser.role,
            module: 'Workspace',
            action: 'INITIALIZED_FIRESTORE_WORKSPACE',
            entityCode: companyCode,
            details: `Initialized Firestore operational state for ${companyStoredName}`,
            ipAddress: 'Firestore Verified Session',
            createdAt: nowIso,
          },
        ],
      });
      try {
        await setDoc(workspaceRef, {
          companyCode,
          updatedByUid: fbUser.uid,
          ...initialWorkspaceState,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `companies/${companyCode}/workspace/state`
        );
      }
      return mapWorkspaceDocToPlantState(
        companyCode,
        { ...initialWorkspaceState, updatedAt: nowIso },
        currentMemberUser,
        [],
        [],
        companyOwnerUid
      );
    }

    const wsData = wsSnap.data();
    const existingUsers: PlantUser[] = Array.isArray(wsData.users) ? [...wsData.users] : [];
    const existingCustomRoles = normalizeCustomRolesList(wsData.customRoles);
    const updatedCustomRoles = addRoleToCustomRoles(existingCustomRoles, currentMemberUser.role);
    const customRolesChanged = updatedCustomRoles.length !== existingCustomRoles.length;

    const idx = existingUsers.findIndex(
      (u) => u.uid === fbUser.uid || u.email.toLowerCase() === email
    );
    let usersChanged = false;
    if (idx === -1) {
      const nextUserId =
        existingUsers.reduce((max, u) => (u.id > max ? u.id : max), 0) + 1;
      currentMemberUser.id = nextUserId;
      existingUsers.push(currentMemberUser);
      usersChanged = true;
    } else {
      currentMemberUser.id = existingUsers[idx].id || idx + 1;
      const existingArr = existingUsers[idx].assignedSectionIds || [];
      const nextArr = currentMemberUser.assignedSectionIds || [];
      const sectionsChanged = JSON.stringify(existingArr) !== JSON.stringify(nextArr);
      if (
        existingUsers[idx].role !== currentMemberUser.role ||
        existingUsers[idx].shift !== currentMemberUser.shift ||
        existingUsers[idx].rlsPolicyLevel !== currentMemberUser.rlsPolicyLevel ||
        sectionsChanged
      ) {
        existingUsers[idx] = {
          ...existingUsers[idx],
          ...currentMemberUser,
        };
        usersChanged = true;
      }
    }

    const REQUIRED_WS_KEYS = [
      'companyCode',
      'updatedByUid',
      'departments',
      'users',
      'sections',
      'machines',
      'components',
      'spareParts',
      'breakdownLogs',
      'dailyMaintenance',
      'preventiveSchedules',
      'machineHistory',
      'complaints',
      'spareStock',
      'stockIssues',
      'stockReceives',
      'lowStockAlerts',
      'requisitions',
      'approvals',
      'purchaseHistory',
      'activityLogs',
      'documents',
      'createdAt',
      'updatedAt',
    ];
    const ALLOWED_WS_KEYS = new Set([...REQUIRED_WS_KEYS, 'customRoles']);
    const wsKeys = Object.keys(wsData || {});
    const hasUnexpectedWsKey = wsKeys.some((k) => !ALLOWED_WS_KEYS.has(k));
    const missingRequiredWsKey = REQUIRED_WS_KEYS.some((k) => !(k in (wsData || {})));
    const hasBadTimestamp = !(wsData.createdAt instanceof Timestamp) && typeof (wsData.createdAt as any)?.toDate !== 'function';
    const needsSchemaRepair =
      wsData.companyCode !== companyCode ||
      missingRequiredWsKey ||
      hasUnexpectedWsKey ||
      hasBadTimestamp;

    const buildWarningError = (err: unknown) =>
      JSON.stringify({
        error: err instanceof Error ? err.message : String(err),
        operationType: OperationType.UPDATE,
        path: `companies/${companyCode}/workspace/state`,
        authInfo: {
          userId: fbUser.uid,
          email: fbUser.email,
          emailVerified: fbUser.emailVerified,
        },
      });

    if (needsSchemaRepair && isSuperAdminEmailAddress(email)) {
      const baseArrays = buildWorkspaceArraysPayload({
        ...wsData,
        users: existingUsers.slice(0, 300),
        customRoles: updatedCustomRoles,
      });
      try {
        await setDoc(workspaceRef, {
          companyCode,
          updatedByUid: fbUser.uid,
          ...baseArrays,
          createdAt: hasBadTimestamp ? serverTimestamp() : wsData.createdAt,
          updatedAt: serverTimestamp(),
        });
        return mapWorkspaceDocToPlantState(
          companyCode,
          { ...baseArrays, customRoles: updatedCustomRoles, updatedAt: nowIso },
          currentMemberUser,
          [],
          [],
          companyOwnerUid
        );
      } catch (err) {
        console.warn('Workspace schema repair skipped due to Firestore rules error:', err);
        params.onSyncWarning?.(new Error(buildWarningError(err)));
        return mapWorkspaceDocToPlantState(
          companyCode,
          {
            ...wsData,
            ...(usersChanged ? { users: stripUndefinedDeep(existingUsers.slice(0, 300)) } : {}),
            ...(updatedCustomRoles.length > 0 ? { customRoles: updatedCustomRoles } : {}),
          },
          currentMemberUser,
          [],
          [],
          companyOwnerUid
        );
      }
    }

    let usersSynced = false;
    let customRolesSynced = false;
    const cleanedUsers = stripUndefinedDeep(existingUsers.slice(0, 300));

    if (usersChanged) {
      try {
        await updateDoc(workspaceRef, {
          updatedByUid: fbUser.uid,
          users: cleanedUsers,
          updatedAt: serverTimestamp(),
        });
        usersSynced = true;
      } catch (err) {
        console.warn('Workspace member directory sync rejected by Firestore rules:', err);
        params.onSyncWarning?.(new Error(buildWarningError(err)));
      }
    }

    if (customRolesChanged && updatedCustomRoles.length > 0) {
      try {
        await updateDoc(workspaceRef, {
          updatedByUid: fbUser.uid,
          customRoles: updatedCustomRoles,
          updatedAt: serverTimestamp(),
        });
        customRolesSynced = true;
      } catch (err) {
        console.warn('Workspace customRoles sync rejected by Firestore rules:', err);
        params.onSyncWarning?.(new Error(buildWarningError(err)));
      }
    }

    if (usersChanged || customRolesChanged) {
      return mapWorkspaceDocToPlantState(
        companyCode,
        {
          ...wsData,
          ...(usersChanged ? { users: cleanedUsers } : {}),
          ...(customRolesChanged ? { customRoles: updatedCustomRoles } : {}),
          updatedAt: usersSynced || customRolesSynced ? nowIso : wsData.updatedAt,
        },
        currentMemberUser,
        [],
        [],
        companyOwnerUid
      );
    }

    return mapWorkspaceDocToPlantState(
      companyCode,
      wsData,
      currentMemberUser,
      [],
      [],
      companyOwnerUid
    );
  })();

  inFlightEnsurePromises.set(dedupeKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightEnsurePromises.delete(dedupeKey);
  }
}

export async function loadPlantStateFromFirestore(
  companyCodeInput: string,
  companyNameInput?: string,
  selectedRole?: string,
  selectedShift?: string,
  starterSeed?: Partial<PlantStateData>,
  options?: {
    inviteToken?: string;
    inviteScope?: 'section' | 'company';
    expectedSectionId?: number;
    explicitRoleChange?: boolean;
    onSyncWarning?: (err: unknown) => void;
  }
): Promise<PlantStateData> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode) {
    return mapWorkspaceDocToPlantState('', {});
  }
  const fbUser = auth.currentUser;
  const email = fbUser?.email || '';
  const isSuper = isSuperAdminEmailAddress(email);

  const [baseState, announcements, updateRequests] = await Promise.all([
    ensureCompanyAndMemberInFirestore({
      companyCode,
      companyName: companyNameInput || companyCode,
      selectedRole,
      selectedShift,
      starterSeed,
      inviteToken: options?.inviteToken,
      inviteScope: options?.inviteScope,
      expectedSectionId: options?.expectedSectionId,
      explicitRoleChange: options?.explicitRoleChange,
      onSyncWarning: options?.onSyncWarning,
    }),
    fbUser
      ? fetchActiveAnnouncementsFromFirestore(companyCode).catch(() => [])
      : Promise.resolve([]),
    fbUser
      ? fetchUpdateRequestsFromFirestore(companyCode, fbUser.uid, isSuper).catch(() => [])
      : Promise.resolve([]),
  ]);

  return {
    ...baseState,
    globalAnnouncements: announcements,
    updateRequests,
  };
}

export function subscribeToPlantWorkspace(
  companyCodeInput: string,
  onUpdate: (partial: Partial<PlantStateData>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  const fbUser = auth.currentUser;
  if (!companyCode || !fbUser || !fbUser.emailVerified) {
    return () => {};
  }

  const unsubs: Unsubscribe[] = [];

  const workspacePath = `companies/${companyCode}/workspace/state`;
  unsubs.push(
    onSnapshot(
      doc(db, 'companies', companyCode, 'workspace', 'state'),
      (snap) => {
        if (!snap.exists()) return;
        const wsData = snap.data();
        const usersList: PlantUser[] = Array.isArray(wsData.users) ? wsData.users : [];
        const currentUserDoc = usersList.find(
          (u) => u.uid === fbUser.uid || u.email?.toLowerCase() === fbUser.email?.toLowerCase()
        );
        const mapped = mapWorkspaceDocToPlantState(companyCode, wsData, currentUserDoc);
        onUpdate({
          currentUser: mapped.currentUser,
          departments: mapped.departments,
          users: mapped.users,
          sections: mapped.sections,
          machines: mapped.machines,
          components: mapped.components,
          spareParts: mapped.spareParts,
          breakdownLogs: mapped.breakdownLogs,
          dailyMaintenance: mapped.dailyMaintenance,
          preventiveSchedules: mapped.preventiveSchedules,
          machineHistory: mapped.machineHistory,
          complaints: mapped.complaints,
          spareStock: mapped.spareStock,
          stockIssues: mapped.stockIssues,
          stockReceives: mapped.stockReceives,
          lowStockAlerts: mapped.lowStockAlerts,
          requisitions: mapped.requisitions,
          approvals: mapped.approvals,
          purchaseHistory: mapped.purchaseHistory,
          activityLogs: mapped.activityLogs,
          documents: mapped.documents,
          customRoles: mapped.customRoles,
          syncedAt: mapped.syncedAt,
        });
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, workspacePath);
        } catch (wrapped: any) {
          if (onError) onError(wrapped);
        }
      }
    )
  );

  const annPath = 'announcements';
  unsubs.push(
    onSnapshot(
      query(collection(db, 'announcements'), where('active', '==', true)),
      (snap) => {
        const items: GlobalAnnouncementItem[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: Number(data.id) || 1,
              title: data.title || '',
              message: data.message || '',
              severity: data.severity || 'Info',
              targetCompanyCode: data.targetCompanyCode || 'ALL',
              active: Boolean(data.active),
              createdBy: data.createdBy || OFFICIAL_SENDER_EMAIL,
              createdAt: toIsoString(data.createdAt),
            };
          })
          .filter(
            (a) =>
              a.targetCompanyCode === 'ALL' ||
              normalizeCompanyCodeForDoc(a.targetCompanyCode) === companyCode
          )
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
        onUpdate({ globalAnnouncements: items });
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, annPath);
        } catch (wrapped: any) {
          if (onError) onError(wrapped);
        }
      }
    )
  );

  const reqPath = 'updateRequests';
  const isSuper = isSuperAdminEmailAddress(fbUser.email);
  const reqQuery = isSuper
    ? collection(db, 'updateRequests')
    : query(collection(db, 'updateRequests'), where('senderUid', '==', fbUser.uid));
  unsubs.push(
    onSnapshot(
      reqQuery,
      (snap) => {
        const items: UpdateRequestItem[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: Number(data.id) || 1,
              requestCode: data.requestCode || d.id,
              companyCode: data.companyCode || companyCode,
              companyName: data.companyName || companyCode,
              senderEmail: data.senderEmail || '',
              senderName: data.senderName || '',
              senderRole: data.senderRole || 'Plant User',
              requestType: data.requestType || 'New Feature Request',
              targetModule: data.targetModule || 'Whole Webapp',
              priority: data.priority || 'Normal',
              title: data.title || '',
              description: data.description || '',
              status: data.status || 'Pending Review',
              superAdminReply: data.superAdminReply || '',
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          })
          .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
        onUpdate({ updateRequests: items });
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, reqPath);
        } catch (wrapped: any) {
          if (onError) onError(wrapped);
        }
      }
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}

async function fetchActiveAnnouncementsFromFirestore(
  companyCode: string
): Promise<GlobalAnnouncementItem[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'announcements'), where('active', '==', true))
    );
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.id) || 1,
          title: data.title || '',
          message: data.message || '',
          severity: data.severity || 'Info',
          targetCompanyCode: data.targetCompanyCode || 'ALL',
          active: Boolean(data.active),
          createdBy: data.createdBy || OFFICIAL_SENDER_EMAIL,
          createdAt: toIsoString(data.createdAt),
        };
      })
      .filter(
        (a) =>
          a.targetCompanyCode === 'ALL' ||
          normalizeCompanyCodeForDoc(a.targetCompanyCode) === companyCode
      )
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'announcements');
  }
}

async function fetchUpdateRequestsFromFirestore(
  companyCode: string,
  uid: string,
  isSuper: boolean
): Promise<UpdateRequestItem[]> {
  try {
    const q = isSuper
      ? collection(db, 'updateRequests')
      : query(collection(db, 'updateRequests'), where('senderUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.id) || 1,
          requestCode: data.requestCode || d.id,
          companyCode: data.companyCode || companyCode,
          companyName: data.companyName || companyCode,
          senderEmail: data.senderEmail || '',
          senderName: data.senderName || '',
          senderRole: data.senderRole || 'Plant User',
          requestType: data.requestType || 'New Feature Request',
          targetModule: data.targetModule || 'Whole Webapp',
          priority: data.priority || 'Normal',
          title: data.title || '',
          description: data.description || '',
          status: data.status || 'Pending Review',
          superAdminReply: data.superAdminReply || '',
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      })
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'updateRequests');
  }
}

export async function mutatePlantWorkspaceInFirestore(
  url: string,
  method: string,
  payload: any,
  companyCodeInput: string
): Promise<PlantStateData> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    throw new Error('Firebase Google authentication required.');
  }
  if (!fbUser.emailVerified) {
    throw new Error('Verified Google email is required to write to Cloud Firestore.');
  }
  const actorEmail = fbUser.email.trim().toLowerCase();
  const activeCode = normalizeCompanyCodeForDoc(
    url === '/api/users/switch-profile'
      ? payload?.companyCode || companyCodeInput
      : companyCodeInput
  );
  if (!activeCode || !isValidCompanyCodeForDoc(activeCode)) {
    throw new Error(
      `Invalid or missing Company Access Code ("${activeCode}"). Cannot write to Cloud Firestore.`
    );
  }

  if (url === '/api/users/switch-profile' && method === 'POST') {
    return loadPlantStateFromFirestore(
      activeCode,
      payload?.companyName || activeCode,
      payload?.role,
      payload?.shift,
      undefined,
      { explicitRoleChange: Boolean(payload?.role) }
    );
  }

  if (url === '/api/update-requests' && method === 'POST') {
    const reqIdNum = Date.now();
    const reqCode = String(payload?.requestCode || `UPD-${String(reqIdNum).slice(-5)}`).slice(0, 64);
    const docId = reqCode.replace(/[^a-zA-Z0-9_-]/g, '-');
    try {
      await setDoc(doc(db, 'updateRequests', docId), {
        id: reqIdNum,
        requestCode: reqCode,
        companyCode: activeCode,
        companyName: String(payload?.companyName || activeCode).slice(0, 200),
        senderUid: fbUser.uid,
        senderEmail: actorEmail,
        senderName: String(payload?.senderName || actorEmail.split('@')[0]).slice(0, 160),
        senderRole: String(payload?.senderRole || 'Plant User').slice(0, 80),
        requestType: String(payload?.requestType || 'New Feature Request').slice(0, 80),
        targetModule: String(payload?.targetModule || 'Whole Webapp').slice(0, 80),
        priority: ['Low', 'Normal', 'High', 'Critical'].includes(payload?.priority)
          ? payload.priority
          : 'Normal',
        title: String(payload?.title || 'Update Request').slice(0, 200),
        description: String(payload?.description || '').slice(0, 4000),
        status: 'Pending Review',
        superAdminReply: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `updateRequests/${docId}`);
    }
    return loadPlantStateFromFirestore(activeCode);
  }

  if (url.startsWith('/api/update-requests/') && method === 'PATCH') {
    const parts = url.split('/');
    const reqId = Number(parts[parts.length - 1]);
    try {
      const snap = await getDocs(collection(db, 'updateRequests'));
      const targetDoc = snap.docs.find((d) => Number(d.data().id) === reqId);
      if (targetDoc) {
        await updateDoc(doc(db, 'updateRequests', targetDoc.id), {
          status: payload?.status || targetDoc.data().status,
          superAdminReply:
            payload?.superAdminReply !== undefined
              ? String(payload.superAdminReply).slice(0, 2000)
              : targetDoc.data().superAdminReply || '',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `updateRequests/${reqId}`);
    }
    return loadPlantStateFromFirestore(activeCode);
  }

  const workspaceRef = doc(db, 'companies', activeCode, 'workspace', 'state');
  let wsSnap;
  try {
    wsSnap = await getDoc(workspaceRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `companies/${activeCode}/workspace/state`);
  }

  const rawWsData = wsSnap.exists() ? wsSnap.data() : null;
  const rawWsUsers: PlantUser[] = rawWsData && Array.isArray(rawWsData.users) ? rawWsData.users : [];
  const rawActingUser = rawWsUsers.find(
    (u) => u.uid === fbUser.uid || u.email?.toLowerCase() === actorEmail
  );

  let state: PlantStateData = rawWsData
    ? mapWorkspaceDocToPlantState(activeCode, rawWsData, rawActingUser)
    : await ensureCompanyAndMemberInFirestore({
        companyCode: activeCode,
        companyName: activeCode,
      });

  const actingMember = state.users.find(
    (u) => u.uid === fbUser.uid || u.email.toLowerCase() === actorEmail
  );
  if (actingMember && Array.isArray(actingMember.assignedSectionIds) && actingMember.assignedSectionIds.length > 0 && !isAdminRoleName(actingMember.role)) {
    const coSnap = await getDoc(doc(db, 'companies', activeCode));
    state.companyOwnerUid = coSnap.exists() ? String(coSnap.data()?.ownerUid || '') : '';
    assertCanMutateSection(state, url, method, payload, fbUser.uid, actorEmail);
  }

  const nextId = (arr: { id: number }[]) =>
    arr.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;

  if (url === '/api/sync-backup' && method === 'POST') {
    appendWorkspaceLog(
      state,
      actorEmail,
      state.currentUser?.role || 'Plant Operator',
      'Auth/Sync',
      'FIRESTORE_SYNC_CHECKPOINT',
      'FIRESTORE-OK',
      `Synchronized multi-account Gmail session (${actorEmail}) from ${payload?.deviceLabel || 'Terminal'}`,
      activeCode
    );
  } else if (url === '/api/departments' && method === 'POST') {
    const id = nextId(state.departments);
    const { sectionIds, ...deptFields } = payload || {};
    state.departments.push({
      id,
      companyCode: activeCode,
      code: String(deptFields.code || ''),
      name: String(deptFields.name || ''),
      headName: String(deptFields.headName || ''),
      location: String(deptFields.location || ''),
    });
    const assignedIds = Array.isArray(sectionIds)
      ? Array.from(
          new Set(
            sectionIds
              .map((sid: any) => Number(sid))
              .filter((sid: number) => Number.isFinite(sid) && sid > 0)
          )
        )
      : [];
    let linkedCount = 0;
    if (assignedIds.length > 0) {
      const idSet = new Set(assignedIds);
      state.sections.forEach((sec) => {
        if (idSet.has(sec.id)) {
          sec.departmentId = id;
          linkedCount += 1;
        }
      });
    }
    appendWorkspaceLog(
      state,
      actorEmail,
      'Plant Admin',
      'Organization',
      'CREATED_DEPARTMENT',
      deptFields.code,
      linkedCount > 0
        ? `Created department ${deptFields.name} and assigned ${linkedCount} existing section${linkedCount === 1 ? '' : 's'}`
        : `Created department ${deptFields.name}`,
      activeCode
    );
  } else if (/^\/api\/departments\/\d+\/sections$/.test(url) && method === 'POST') {
    const parts = url.split('/');
    const deptId = Number(parts[3]) || 0;
    const dept = state.departments.find((d) => d.id === deptId);
    if (!dept) {
      throw new Error('Department not found.');
    }
    const addIds = Array.isArray(payload?.addSectionIds)
      ? new Set(
          payload.addSectionIds
            .map((sid: any) => Number(sid))
            .filter((sid: number) => Number.isFinite(sid) && sid > 0)
        )
      : new Set<number>();
    const removeIds = Array.isArray(payload?.removeSectionIds)
      ? new Set(
          payload.removeSectionIds
            .map((sid: any) => Number(sid))
            .filter((sid: number) => Number.isFinite(sid) && sid > 0)
        )
      : new Set<number>();
    const addedNames: string[] = [];
    const removedNames: string[] = [];
    state.sections.forEach((sec) => {
      if (addIds.has(sec.id)) {
        if (sec.departmentId !== deptId) {
          sec.departmentId = deptId;
          addedNames.push(sec.name);
        }
      } else if (removeIds.has(sec.id)) {
        if (sec.departmentId === deptId) {
          sec.departmentId = null;
          removedNames.push(sec.name);
        }
      }
    });
    if (addedNames.length > 0 || removedNames.length > 0) {
      const detailParts: string[] = [];
      if (addedNames.length > 0) {
        detailParts.push(`Assigned ${addedNames.join(', ')} to ${dept.name}`);
      }
      if (removedNames.length > 0) {
        detailParts.push(`Unassigned ${removedNames.join(', ')} from ${dept.name}`);
      }
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Admin',
        'Organization',
        'UPDATED_DEPARTMENT_SECTIONS',
        dept.code,
        detailParts.join('; '),
        activeCode
      );
    }
  } else if (url === '/api/sections' && method === 'POST') {
    const id = nextId(state.sections);
    state.sections.push({
      id,
      code: payload.code,
      name: payload.name,
      departmentId: payload.departmentId ? Number(payload.departmentId) || null : null,
      supervisor: payload.supervisor,
      floorZone: payload.floorZone,
      status: payload.status || 'Operational',
    });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Plant Admin',
      'Assets',
      'CREATED_SECTION',
      payload.code,
      `Created plant section ${payload.name}`,
      activeCode
    );
  } else if (url.startsWith('/api/sections/') && method === 'PATCH') {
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
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Admin',
        'Assets',
        'UPDATED_SECTION',
        sec.code,
        `Updated section ${sec.name}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/sections/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetSec = state.sections.find((s) => s.id === id);
    const removedMachineIds = new Set(
      state.machines.filter((m) => m.sectionId === id).map((m) => m.id)
    );
    const removedCompIds = new Set(
      state.components.filter((c) => removedMachineIds.has(c.machineId)).map((c) => c.id)
    );
    const removedPartIds = new Set(
      state.spareParts
        .filter(
          (sp) =>
            (sp.machineId && removedMachineIds.has(sp.machineId)) ||
            (sp.componentId && removedCompIds.has(sp.componentId))
        )
        .map((sp) => sp.id)
    );
    state.sections = state.sections.filter((s) => s.id !== id);
    state.machines = state.machines.filter((m) => m.sectionId !== id);
    state.components = state.components.filter((c) => !removedMachineIds.has(c.machineId));
    state.spareParts = state.spareParts.filter((sp) => !removedPartIds.has(sp.id));
    state.spareStock = state.spareStock.filter((st) => !removedPartIds.has(st.sparePartId));
    state.lowStockAlerts = state.lowStockAlerts.filter((al) => !removedPartIds.has(al.sparePartId));
    state.preventiveSchedules = state.preventiveSchedules.filter(
      (pm) => !removedMachineIds.has(pm.machineId)
    );
    if (targetSec) {
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Admin',
        'Assets',
        'DELETED_SECTION',
        targetSec.code,
        `Deleted section ${targetSec.name}`,
        activeCode
      );
    }
  } else if (url === '/api/machines' && method === 'POST') {
    let sectionId = payload.sectionId ? Number(payload.sectionId) || 0 : 0;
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
    appendWorkspaceLog(
      state,
      actorEmail,
      'Plant Engineer',
      'Assets',
      'REGISTERED_MACHINE',
      payload.code,
      `Registered ${assetType.toLowerCase()} ${payload.name}`,
      activeCode
    );
  } else if (
    url.startsWith('/api/machines/') &&
    url.endsWith('/running-hours') &&
    method === 'PATCH'
  ) {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch) {
      const nowMs = Date.now();
      const nextHr = Math.max(0, Number(payload.operatingHours) || 0);
      const { deltaHr } = applyMachineRunningHourDelta(state, id, nextHr, nowMs);
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Operator',
        'Assets',
        'UPDATED_RUNNING_HOURS',
        mch.code,
        `Updated Total Running Hr for ${mch.name} to ${nextHr} hr${
          deltaHr !== 0
            ? ` (${deltaHr > 0 ? '+' : ''}${deltaHr.toFixed(1)} hr cascaded to counters, components & spare parts)`
            : ''
        }`,
        activeCode
      );
    }
  } else if (
    url.startsWith('/api/machines/') &&
    url.endsWith('/status') &&
    method === 'PATCH'
  ) {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (mch.status === 'Running') {
        commitMachineAndLinkedSessionHours(state, id, nowMs);
      }
      const nextStatus = String(payload.status || 'Stopped');
      mch.status = nextStatus;
      mch.lastStartedAt = nextStatus === 'Running' ? nowIso : null;
      state.preventiveSchedules.forEach((pm) => {
        if (pm.machineId === mch.id) {
          const st = computeRunningHourPmStatus(pm, mch.operatingHours);
          pm.complianceStatus = st.complianceStatus;
        }
      });
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Operator',
        'Assets',
        'UPDATED_MACHINE_STATUS',
        mch.code,
        `Switched ${mch.name} status to ${nextStatus} (${mch.operatingHours.toFixed(1)} hr)`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/machines/') && url.endsWith('/duplicate') && method === 'POST') {
    const parts = url.split('/');
    const sourceId = Number(parts[parts.length - 2]) || 0;
    const source = state.machines.find((m) => m.id === sourceId);
    if (!source) {
      throw new Error('Source machine or engine not found.');
    }
    const targetSectionId = Number(payload?.targetSectionId) || source.sectionId;
    if (!state.sections.some((s) => s.id === targetSectionId)) {
      throw new Error('Selected target section does not exist.');
    }
    const copyCount = Math.max(1, Math.min(20, Math.floor(Number(payload?.copyCount) || 1)));
    const sourceComponents = state.components.filter((c) => c.machineId === source.id);
    const sourceCompIds = new Set(sourceComponents.map((c) => c.id));
    const sourceSpares = state.spareParts.filter(
      (sp) => sp.machineId === source.id || (sp.componentId !== null && sourceCompIds.has(sp.componentId))
    );

    if (state.machines.length + copyCount > 500) {
      throw new Error(`Cannot create ${copyCount} copies: workspace machine limit is 500.`);
    }
    if (state.components.length + sourceComponents.length * copyCount > 800) {
      throw new Error(`Cannot duplicate: copying ${sourceComponents.length * copyCount} components exceeds the 800 limit.`);
    }
    if (state.spareParts.length + sourceSpares.length * copyCount > 800) {
      throw new Error(`Cannot duplicate: copying ${sourceSpares.length * copyCount} spare parts exceeds the 800 limit.`);
    }

    const baseCode = String(payload?.baseCode || source.code).trim() || source.code;
    const baseName = String(payload?.baseName || `${source.name} (Copy)`).trim() || `${source.name} (Copy)`;
    const entries = generateDuplicateAssetEntries(
      baseCode,
      baseName,
      copyCount,
      state.machines.map((m) => m.code)
    );
    const today = new Date().toISOString().slice(0, 10);

    for (const entry of entries) {
      const newMachineId = nextId(state.machines);
      state.machines.push({
        id: newMachineId,
        code: entry.code,
        name: entry.name,
        assetType: sanitizeAssetType(source.assetType),
        sectionId: targetSectionId,
        manufacturer: source.manufacturer || '',
        modelNumber: source.modelNumber || '',
        serialNumber: '',
        criticality: source.criticality || 'Critical',
        status: 'Stopped',
        operatingHours: 0,
        lastStartedAt: null,
        healthScore: 100,
        installedDate: today,
      });

      const compIdMap = new Map<number, number>();
      for (const cmp of sourceComponents) {
        const newCmpId = nextId(state.components);
        compIdMap.set(cmp.id, newCmpId);
        state.components.push({
          id: newCmpId,
          code: cmp.code,
          name: cmp.name,
          machineId: newMachineId,
          category: cmp.category,
          specification: cmp.specification,
          quantity: Math.max(0, Number(cmp.quantity ?? 0)),
          condition: 'Optimal',
          installedDate: today,
          nameplatePartNumber: cmp.nameplatePartNumber || '',
          lifetimeHours: Math.max(0, Number(cmp.lifetimeHours ?? 0)),
          runningHours: 0,
        });
      }

      for (const sp of sourceSpares) {
        const newSpId = nextId(state.spareParts);
        const mappedCompId =
          sp.componentId !== null && sp.componentId !== undefined
            ? compIdMap.get(sp.componentId) ?? null
            : null;
        state.spareParts.push({
          id: newSpId,
          partNumber: sp.partNumber,
          name: sp.name,
          manufacturer: sp.manufacturer || '',
          componentId: mappedCompId,
          machineId: newMachineId,
          category: sp.category,
          specification: sp.specification || '',
          installedQty: Math.max(1, Number(sp.installedQty ?? 1)),
          unit: sp.unit || 'PCS',
          unitCost: Math.max(0, Number(sp.unitCost ?? 0)),
          minStockLevel: Math.max(0, Number(sp.minStockLevel ?? 0)),
          leadTimeDays: Math.max(0, Number(sp.leadTimeDays ?? 7)),
          lifecycleStatus: sp.lifecycleStatus || 'Active',
          replacementPartNumber: sp.replacementPartNumber || '',
          lifetimeHours: Math.max(0, Number(sp.lifetimeHours ?? 0)),
          runningHours: 0,
        });
      }
    }

    appendWorkspaceLog(
      state,
      actorEmail,
      state.currentUser?.role || 'Plant Engineer',
      'Assets',
      'DUPLICATED_MACHINE',
      entries.map((e) => e.code).join(', ').slice(0, 64),
      `Duplicated ${source.code} (${source.name}) ×${copyCount} with ${sourceComponents.length * copyCount} components & ${sourceSpares.length * copyCount} spare parts (hours reset to 0)`,
      activeCode
    );
  } else if (url.startsWith('/api/machines/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (mch.status === 'Running') {
        commitMachineAndLinkedSessionHours(state, id, nowMs);
      }
      if (payload.code !== undefined) mch.code = String(payload.code);
      if (payload.name !== undefined) mch.name = String(payload.name);
      if (payload.assetType !== undefined) mch.assetType = sanitizeAssetType(payload.assetType);
      if (payload.sectionId !== undefined) mch.sectionId = Number(payload.sectionId) || mch.sectionId;
      if (payload.manufacturer !== undefined) mch.manufacturer = String(payload.manufacturer);
      if (payload.modelNumber !== undefined) mch.modelNumber = String(payload.modelNumber);
      if (payload.serialNumber !== undefined) mch.serialNumber = String(payload.serialNumber);
      if (payload.criticality !== undefined) mch.criticality = String(payload.criticality);
      if (payload.installedDate !== undefined) mch.installedDate = String(payload.installedDate);
      if (payload.healthScore !== undefined) mch.healthScore = Number(payload.healthScore) || mch.healthScore;
      if (payload.operatingHours !== undefined) {
        applyMachineRunningHourDelta(state, id, Number(payload.operatingHours) || 0, nowMs);
      }
      if (payload.status !== undefined && String(payload.status) !== mch.status) {
        mch.status = String(payload.status);
        mch.lastStartedAt = mch.status === 'Running' ? nowIso : null;
      }
      const effectiveHr = getEffectiveMachineRunningHours(mch, nowMs);
      state.preventiveSchedules.forEach((pm) => {
        if (pm.machineId === mch.id) {
          const st = computeRunningHourPmStatus(pm, effectiveHr);
          pm.complianceStatus = st.complianceStatus;
        }
      });
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Engineer',
        'Assets',
        'UPDATED_MACHINE',
        mch.code,
        `Updated ${(mch.assetType || 'Machine').toLowerCase()} ${mch.name}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/machines/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetMch = state.machines.find((m) => m.id === id);
    const removedCompIds = new Set(
      state.components.filter((c) => c.machineId === id).map((c) => c.id)
    );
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
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Engineer',
        'Assets',
        'DELETED_MACHINE',
        targetMch.code,
        `Deleted machine ${targetMch.name}`,
        activeCode
      );
    }
  } else if (url === '/api/components' && method === 'POST') {
    const id = nextId(state.components);
    const parsedQty = Number.isFinite(Number(payload.quantity)) ? Math.max(0, Number(payload.quantity)) : 0;
    const parsedLifetime = Number.isFinite(Number(payload.lifetimeHours))
      ? Math.max(0, Math.min(10000000, Number(payload.lifetimeHours)))
      : 0;
    const parsedRunning = Number.isFinite(Number(payload.runningHours))
      ? Math.max(0, Math.min(10000000, Number(payload.runningHours)))
      : 0;
    const machineIdNum = Number(payload.machineId) || 0;
    const maxOrder = state.components
      .filter((c) => c.machineId === machineIdNum)
      .reduce((mx, c) => Math.max(mx, Number(c.sortOrder) || 0), 0);
    state.components.push({
      id,
      code: payload.code,
      name: payload.name,
      machineId: machineIdNum,
      category: payload.category,
      specification: payload.specification,
      quantity: parsedQty,
      condition: payload.condition || 'Optimal',
      installedDate: payload.installedDate || new Date().toISOString().slice(0, 10),
      nameplatePartNumber: payload.nameplatePartNumber ? String(payload.nameplatePartNumber) : '',
      lifetimeHours: parsedLifetime,
      runningHours: parsedRunning,
      sortOrder: maxOrder + 1,
    });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Maintenance Engineer',
      'Assets',
      'ADDED_COMPONENT',
      payload.code,
      `Attached component ${payload.name} (Qty: ${parsedQty}${parsedLifetime > 0 ? `, Lifetime: ${parsedLifetime}h` : ''})`,
      activeCode
    );
  } else if (url.startsWith('/api/components/') && url.endsWith('/reset-lifetime') && method === 'POST') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const comp = state.components.find((c) => c.id === id);
    if (comp) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const parentMachine = state.machines.find((m) => m.id === comp.machineId);
      if (parentMachine && parentMachine.status === 'Running') {
        commitMachineAndLinkedSessionHours(state, comp.machineId, nowMs);
      }
      const prevRunning = Math.max(0, Number(comp.runningHours) || 0);
      const prevLifetime = Math.max(0, Number(comp.lifetimeHours) || 0);
      const nextInstalledDate = String(payload?.installedDate || nowIso.slice(0, 10)).slice(0, 10);
      const nextLifetime =
        payload?.lifetimeHours !== undefined && payload?.lifetimeHours !== ''
          ? Math.max(0, Math.min(10000000, Number(payload.lifetimeHours) || 0))
          : prevLifetime;
      const note = String(payload?.notes || '').trim().slice(0, 1000);
      const partRef = String(payload?.partReference || '').trim().slice(0, 200);

      comp.runningHours = 0;
      comp.installedDate = nextInstalledDate;
      comp.lifetimeHours = nextLifetime;
      comp.lastResetAt = nowIso;
      if (comp.condition === 'Critical' || comp.condition === 'Needs Attention') {
        comp.condition = 'Optimal';
      }

      const historyId = nextId(state.machineHistory);
      state.machineHistory.unshift({
        id: historyId,
        machineId: comp.machineId,
        eventType: 'Component Replacement',
        summary: `Replaced / reset component ${comp.code} — ${comp.name}`,
        partsReplaced: partRef || `${comp.code} ${comp.name}`,
        technician: String(payload?.technician || actorEmail).slice(0, 160),
        costIncurred: 0,
        eventDate: nextInstalledDate,
        completedAt: nowIso,
        runningHrAtCompletion: parentMachine
          ? Math.round(getEffectiveMachineRunningHours(parentMachine, nowMs) * 10) / 10
          : 0,
        workDescription: `Reset component running hours from ${prevRunning.toFixed(1)}h${prevLifetime > 0 ? ` / ${prevLifetime.toFixed(1)}h lifetime` : ''} to 0h. Installed date updated to ${nextInstalledDate}.`,
        notes: note || 'Component lifetime hour counter reset after replacement / overhaul.',
      });

      appendWorkspaceLog(
        state,
        actorEmail,
        state.currentUser?.role || 'Maintenance Engineer',
        'Assets',
        'RESET_COMPONENT_LIFETIME',
        comp.code,
        `Reset ${comp.name} running hours (${prevRunning.toFixed(1)}h → 0h), installed ${nextInstalledDate}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/components/') && url.endsWith('/move') && method === 'POST') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const comp = state.components.find((c) => c.id === id);
    const direction = payload?.direction === 'up' ? 'up' : 'down';
    if (comp) {
      state.components = moveOrderedSubset(
        state.components,
        (c) => c.machineId === comp.machineId,
        id,
        direction
      );
    }
  } else if (url.startsWith('/api/components/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const comp = state.components.find((c) => c.id === id);
    if (comp) {
      const nowMs = Date.now();
      if (payload.runningHours !== undefined) {
        const parentMachine = state.machines.find((m) => m.id === comp.machineId);
        if (parentMachine && parentMachine.status === 'Running') {
          commitMachineAndLinkedSessionHours(state, comp.machineId, nowMs);
        }
      }
      if (payload.code !== undefined) comp.code = String(payload.code);
      if (payload.name !== undefined) comp.name = String(payload.name);
      if (payload.machineId !== undefined) comp.machineId = Number(payload.machineId) || comp.machineId;
      if (payload.category !== undefined) comp.category = String(payload.category);
      if (payload.specification !== undefined) comp.specification = String(payload.specification);
      if (payload.quantity !== undefined) {
        comp.quantity = Number.isFinite(Number(payload.quantity))
          ? Math.max(0, Number(payload.quantity))
          : 0;
      }
      if (payload.condition !== undefined) comp.condition = String(payload.condition);
      if (payload.installedDate !== undefined) comp.installedDate = String(payload.installedDate);
      if (payload.nameplatePartNumber !== undefined) comp.nameplatePartNumber = String(payload.nameplatePartNumber);
      if (payload.lifetimeHours !== undefined) {
        comp.lifetimeHours = Number.isFinite(Number(payload.lifetimeHours))
          ? Math.max(0, Math.min(10000000, Number(payload.lifetimeHours)))
          : 0;
      }
      if (payload.runningHours !== undefined) {
        comp.runningHours = Number.isFinite(Number(payload.runningHours))
          ? Math.max(0, Math.min(10000000, Number(payload.runningHours)))
          : 0;
      }
      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Assets',
        'UPDATED_COMPONENT',
        comp.code,
        `Updated component ${comp.name}${
          payload.runningHours !== undefined
            ? ` (Running: ${comp.runningHours}h${comp.lifetimeHours ? ` / ${comp.lifetimeHours}h` : ''})`
            : ''
        }`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/components/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetComp = state.components.find((c) => c.id === id);
    const removedPartIds = new Set(
      state.spareParts.filter((sp) => sp.componentId === id).map((sp) => sp.id)
    );
    state.components = state.components.filter((c) => c.id !== id);
    state.spareParts = state.spareParts.filter((sp) => sp.componentId !== id);
    state.spareStock = state.spareStock.filter((st) => !removedPartIds.has(st.sparePartId));
    state.lowStockAlerts = state.lowStockAlerts.filter((al) => !removedPartIds.has(al.sparePartId));
    if (targetComp) {
      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Assets',
        'DELETED_COMPONENT',
        targetComp.code,
        `Deleted component ${targetComp.name}`,
        activeCode
      );
    }
  } else if (url === '/api/spare-parts' && method === 'POST') {
    const id = nextId(state.spareParts);
    const compIdNum = payload.componentId ? Number(payload.componentId) || null : null;
    const machIdNum = payload.machineId ? Number(payload.machineId) || null : null;
    const maxSpOrder = state.spareParts
      .filter((p) => (compIdNum ? p.componentId === compIdNum : p.machineId === machIdNum))
      .reduce((mx, p) => Math.max(mx, Number(p.sortOrder) || 0), 0);
    const parsedLifetime = Number.isFinite(Number(payload.lifetimeHours))
      ? Math.max(0, Math.min(10000000, Number(payload.lifetimeHours)))
      : 0;
    const parsedRunning = Number.isFinite(Number(payload.runningHours))
      ? Math.max(0, Math.min(10000000, Number(payload.runningHours)))
      : 0;
    state.spareParts.push({
      id,
      partNumber: payload.partNumber,
      name: payload.name,
      componentId: compIdNum,
      machineId: machIdNum,
      category: payload.category,
      specification: payload.specification ? String(payload.specification) : '',
      installedQty: payload.installedQty !== undefined ? Math.max(0, Number(payload.installedQty) || 0) : 1,
      unit: payload.unit || 'PCS',
      unitCost: Number(payload.unitCost) || 0,
      minStockLevel: Number(payload.minStockLevel) || 5,
      leadTimeDays: Number(payload.leadTimeDays) || 7,
      lifecycleStatus: payload.lifecycleStatus || 'Active',
      replacementPartNumber: payload.replacementPartNumber ? String(payload.replacementPartNumber) : '',
      lifetimeHours: parsedLifetime,
      runningHours: parsedRunning,
      sortOrder: maxSpOrder + 1,
    });
    const stockId = nextId(state.spareStock);
    const initialStock = Math.max(0, Number(payload.initialStock) || 0);
    const minLevel = Number(payload.minStockLevel) || 5;
    state.spareStock.push({
      id: stockId,
      sparePartId: id,
      binLocation: String(payload.binLocation || 'BIN-01').trim() || 'BIN-01',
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
    appendWorkspaceLog(
      state,
      actorEmail,
      'Store Keeper',
      'Assets',
      'CATALOGED_SPARE_PART',
      payload.partNumber,
      `Cataloged spare part ${payload.name}`,
      activeCode
    );
  } else if (url.startsWith('/api/spare-parts/') && url.endsWith('/reset-lifetime') && method === 'POST') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const sp = state.spareParts.find((p) => p.id === id);
    if (sp) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const parentMachineId = getSparePartParentMachineId(sp, state.components);
      const parentMachine = parentMachineId
        ? state.machines.find((m) => m.id === parentMachineId)
        : undefined;
      if (parentMachine && parentMachine.status === 'Running') {
        commitMachineAndLinkedSessionHours(state, parentMachine.id, nowMs);
      }
      const prevRunning = Math.max(0, Number(sp.runningHours) || 0);
      const prevLifetime = Math.max(0, Number(sp.lifetimeHours) || 0);
      const nextReplacedDate = String(payload?.installedDate || nowIso.slice(0, 10)).slice(0, 10);
      const nextLifetime =
        payload?.lifetimeHours !== undefined && payload?.lifetimeHours !== ''
          ? Math.max(0, Math.min(10000000, Number(payload.lifetimeHours) || 0))
          : prevLifetime;
      const note = String(payload?.notes || '').trim().slice(0, 1000);
      const partRef = String(payload?.partReference || '').trim().slice(0, 200);

      sp.runningHours = 0;
      sp.lastReplacedAt = nextReplacedDate;
      sp.lifetimeHours = nextLifetime;
      sp.lastResetAt = nowIso;

      if (parentMachineId) {
        state.machineHistory.unshift({
          id: nextId(state.machineHistory),
          machineId: parentMachineId,
          eventType: 'Component Replacement',
          summary: `Replaced / reset spare part ${sp.partNumber} — ${sp.name}`,
          partsReplaced: partRef || `${sp.partNumber} ${sp.name}`,
          technician: String(payload?.technician || actorEmail).slice(0, 160),
          costIncurred: Number(sp.unitCost) || 0,
          eventDate: nextReplacedDate,
          completedAt: nowIso,
          runningHrAtCompletion: parentMachine
            ? Math.round(getEffectiveMachineRunningHours(parentMachine, nowMs) * 10) / 10
            : 0,
          workDescription: `Reset spare part running hours from ${prevRunning.toFixed(1)}h${prevLifetime > 0 ? ` / ${prevLifetime.toFixed(1)}h lifetime` : ''} to 0h. Replaced date updated to ${nextReplacedDate}.`,
          notes: note || 'Spare part running hour counter reset after replacement.',
        });
      }

      appendWorkspaceLog(
        state,
        actorEmail,
        state.currentUser?.role || 'Maintenance Engineer',
        'Assets',
        'RESET_SPARE_PART_LIFETIME',
        sp.partNumber,
        `Reset ${sp.name} running hours (${prevRunning.toFixed(1)}h → 0h), replaced ${nextReplacedDate}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/spare-parts/') && url.endsWith('/move') && method === 'POST') {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const direction = payload?.direction === 'up' ? 'up' : 'down';
    state.spareParts = moveSparePartOrdered(state.spareParts, state.components, id, direction, {
      scope: payload?.scope,
      componentId: payload?.componentId ?? null,
      machineId: payload?.machineId ?? null,
    });
  } else if (url.startsWith('/api/spare-parts/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const sp = state.spareParts.find((p) => p.id === id);
    if (sp) {
      const nowMs = Date.now();
      if (payload.runningHours !== undefined) {
        const parentMachineId = getSparePartParentMachineId(sp, state.components);
        const parentMachine = parentMachineId
          ? state.machines.find((m) => m.id === parentMachineId)
          : undefined;
        if (parentMachine && parentMachine.status === 'Running') {
          commitMachineAndLinkedSessionHours(state, parentMachine.id, nowMs);
        }
      }
      if (payload.partNumber !== undefined) sp.partNumber = String(payload.partNumber);
      if (payload.name !== undefined) sp.name = String(payload.name);
      if (payload.componentId !== undefined) {
        sp.componentId = payload.componentId ? Number(payload.componentId) || null : null;
      }
      if (payload.machineId !== undefined) {
        sp.machineId = payload.machineId ? Number(payload.machineId) || null : null;
      }
      if (payload.category !== undefined) sp.category = String(payload.category);
      if (payload.specification !== undefined) sp.specification = String(payload.specification);
      if (payload.installedQty !== undefined) {
        sp.installedQty = Math.max(0, Number(payload.installedQty) || 0);
      }
      if (payload.unit !== undefined) sp.unit = String(payload.unit);
      if (payload.unitCost !== undefined) sp.unitCost = Math.max(0, Number(payload.unitCost) || 0);
      if (payload.minStockLevel !== undefined) {
        sp.minStockLevel = Math.max(0, Number(payload.minStockLevel) || 0);
      }
      if (payload.leadTimeDays !== undefined) {
        sp.leadTimeDays = Math.max(0, Number(payload.leadTimeDays) || 0);
      }
      if (payload.lifecycleStatus !== undefined) {
        sp.lifecycleStatus = payload.lifecycleStatus;
      }
      if (payload.replacementPartNumber !== undefined) {
        sp.replacementPartNumber = String(payload.replacementPartNumber);
      }
      if (payload.lastReplacedAt !== undefined) {
        sp.lastReplacedAt = String(payload.lastReplacedAt);
      }
      if (payload.lifetimeHours !== undefined) {
        sp.lifetimeHours = Number.isFinite(Number(payload.lifetimeHours))
          ? Math.max(0, Math.min(10000000, Number(payload.lifetimeHours)))
          : 0;
      }
      if (payload.runningHours !== undefined) {
        sp.runningHours = Number.isFinite(Number(payload.runningHours))
          ? Math.max(0, Math.min(10000000, Number(payload.runningHours)))
          : 0;
      }

      const st = state.spareStock.find((s) => s.sparePartId === id);
      if (st) {
        if (payload.binLocation !== undefined) st.binLocation = String(payload.binLocation);
        if (payload.initialStock !== undefined || payload.availableStock !== undefined) {
          st.quantityOnHand = Math.max(
            0,
            Number(payload.availableStock ?? payload.initialStock) || 0
          );
        }
        st.reorderPoint = sp.minStockLevel;
        st.lastCountedAt = new Date().toISOString();
        if (st.quantityOnHand <= st.reorderPoint) {
          const activeAlert = state.lowStockAlerts.find(
            (a) => a.sparePartId === id && a.alertStatus === 'Active'
          );
          if (activeAlert) {
            activeAlert.currentQty = st.quantityOnHand;
            activeAlert.thresholdQty = st.reorderPoint;
            activeAlert.severity = st.quantityOnHand === 0 ? 'Critical' : 'Warning';
          } else {
            state.lowStockAlerts.unshift({
              id: nextId(state.lowStockAlerts),
              sparePartId: id,
              currentQty: st.quantityOnHand,
              thresholdQty: st.reorderPoint,
              severity: st.quantityOnHand === 0 ? 'Critical' : 'Warning',
              alertStatus: 'Active',
              triggeredAt: new Date().toISOString(),
            });
          }
        } else {
          state.lowStockAlerts.forEach((a) => {
            if (a.sparePartId === id && a.alertStatus === 'Active') {
              a.alertStatus = 'Resolved';
              a.currentQty = st.quantityOnHand;
            }
          });
        }
      }
      appendWorkspaceLog(
        state,
        actorEmail,
        'Store Keeper',
        'Assets',
        'UPDATED_SPARE_PART',
        sp.partNumber,
        `Updated spare part ${sp.name}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/spare-parts/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetPart = state.spareParts.find((p) => p.id === id);
    state.spareParts = state.spareParts.filter((p) => p.id !== id);
    state.spareStock = state.spareStock.filter((s) => s.sparePartId !== id);
    state.lowStockAlerts = state.lowStockAlerts.filter((a) => a.sparePartId !== id);
    if (targetPart) {
      appendWorkspaceLog(
        state,
        actorEmail,
        'Store Keeper',
        'Assets',
        'DELETED_SPARE_PART',
        targetPart.partNumber,
        `Deleted spare part ${targetPart.name}`,
        activeCode
      );
    }
  } else if (url === '/api/breakdowns' && method === 'POST') {
    const id = nextId(state.breakdownLogs);
    const targetMachineId = Number(payload.machineId) || 0;
    state.breakdownLogs.unshift({
      id,
      ticketCode: payload.ticketCode,
      machineId: targetMachineId,
      sectionId: payload.sectionId ? Number(payload.sectionId) || null : null,
      severity: payload.severity || 'Critical',
      failureMode: payload.failureMode,
      rootCause: payload.rootCause || 'Pending Investigation',
      workDescription: payload.workDescription ? String(payload.workDescription).trim() : '',
      actionTaken: 'Logged for maintenance intervention.',
      reportedBy: actorEmail,
      assignedTechnician: payload.assignedTechnician || actorEmail,
      downtimeMinutes: Number(payload.downtimeMinutes) || 0,
      status: 'Open',
      reportedAt: new Date().toISOString(),
      resolvedAt: null,
    });
    const mch = state.machines.find((m) => m.id === targetMachineId);
    if (mch) {
      if (mch.status === 'Running') {
        commitMachineAndLinkedSessionHours(state, mch.id);
      }
      mch.status = 'Breakdown';
      mch.lastStartedAt = null;
      mch.healthScore = 65;
    }
    appendWorkspaceLog(
      state,
      actorEmail,
      'Maintenance Engineer',
      'Maintenance',
      'LOGGED_BREAKDOWN',
      payload.ticketCode,
      `Logged breakdown: ${payload.failureMode}`,
      activeCode
    );
  } else if (url.startsWith('/api/breakdowns/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const bd = state.breakdownLogs.find((b) => b.id === id);
    if (bd) {
      bd.status = payload.status;
      bd.actionTaken = payload.actionTaken || bd.actionTaken;
      if (payload.workDescription !== undefined) {
        bd.workDescription = String(payload.workDescription).trim();
      }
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
          eventDate: new Date().toISOString().slice(0, 10),
          workDescription: bd.workDescription || '',
        });
      }
      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Maintenance',
        'UPDATED_BREAKDOWN',
        bd.ticketCode,
        `Updated status to ${payload.status}`,
        activeCode
      );
    }
  } else if (url === '/api/daily-maintenance' && method === 'POST') {
    const id = nextId(state.dailyMaintenance);
    state.dailyMaintenance.unshift({
      id,
      machineId: Number(payload.machineId) || 0,
      checklistTitle: payload.checklistTitle,
      shift: normalizeShiftLabel(payload.shift),
      operatorName: payload.operatorName || actorEmail,
      lubricationOk: Boolean(payload.lubricationOk),
      pressureBar: payload.pressureBar || '6.2 BAR',
      temperatureCelsius: payload.temperatureCelsius || '44°C',
      vibrationMmS: payload.vibrationMmS || '1.4 mm/s',
      workDescription: payload.workDescription ? String(payload.workDescription).trim() : '',
      remarks: payload.remarks || 'Nominal parameters',
      status: payload.status || 'Completed',
      checkedAt: new Date().toISOString(),
    });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Maintenance Operator',
      'Maintenance',
      'DAILY_CHECKLIST',
      `DM-${id}`,
      `Completed daily checklist "${payload.checklistTitle}"`,
      activeCode
    );
  } else if (url === '/api/preventive-schedules' && method === 'POST') {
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
    const newSchedule = {
      id,
      scheduleCode,
      counterNumber: nextCounterNum,
      machineId: targetMachineId,
      title: payload.title,
      frequency: payload.frequency || `Every ${intervalHours} hr`,
      intervalHours,
      nextDueRunningHr,
      workDescription: payload.workDescription ? String(payload.workDescription).trim() : '',
      notes: payload.notes ? String(payload.notes) : '',
      assignedEngineer: payload.assignedEngineer || actorEmail,
      nextDueDate: payload.nextDueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      estimatedHours: Number(payload.estimatedHours) || 4,
      complianceStatus: 'On Schedule',
    };
    const pmStatus = computeRunningHourPmStatus(newSchedule, effectiveHr);
    newSchedule.complianceStatus = pmStatus.complianceStatus;
    state.preventiveSchedules.push(newSchedule);
    appendWorkspaceLog(
      state,
      actorEmail,
      'Reliability Engineer',
      'Maintenance',
      'CREATED_PM_SCHEDULE',
      scheduleCode,
      `Created maintenance counter "${payload.title}" (${intervalHours} hr interval)`,
      activeCode
    );
  } else if (
    url.startsWith('/api/preventive-schedules/') &&
    url.endsWith('/complete') &&
    method === 'POST'
  ) {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const pm = state.preventiveSchedules.find((s) => s.id === id);
    if (pm) {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const mch = state.machines.find((m) => m.id === pm.machineId);
      if (mch && mch.status === 'Running') {
        commitMachineAndLinkedSessionHours(state, mch.id, nowMs);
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

      const partsUsedArr: { sparePartId: number; qty: number }[] = Array.isArray(payload.partsUsed)
        ? payload.partsUsed
        : [];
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

      const today = nowIso.slice(0, 10);
      const eventDate = payload.eventDate || today;
      const technician = payload.technician || pm.assignedEngineer || actorEmail;

      state.machineHistory.unshift({
        id: nextId(state.machineHistory),
        machineId: pm.machineId,
        eventType: 'Scheduled Maintenance',
        counterName: pm.title,
        summary: `Completed ${pm.scheduleCode}: ${pm.title}`,
        partsReplaced: partSummaries.length > 0 ? partSummaries.join(', ') : 'None recorded',
        technician,
        costIncurred: totalPartCost,
        eventDate,
        completedAt: nowIso,
        runningHrAtCompletion: Math.round(completionHr * 10) / 10,
        workDescription: payload.workDescription
          ? String(payload.workDescription).trim()
          : pm.workDescription || '',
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
          const st = computeRunningHourPmStatus(sched, anchorTotalHr);
          sched.complianceStatus = st.complianceStatus;
        }
      });

      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Maintenance',
        'COMPLETED_PM_SCHEDULE',
        pm.scheduleCode,
        `Completed ${pm.title} at ${completionHr.toFixed(1)} hr; counter reset to ${intervalHr} hr`,
        activeCode
      );
    }
  } else if (url === '/api/machine-history' && method === 'POST') {
    const machineId = Number(payload.machineId) || 0;
    const summary = String(payload.summary || '').trim().slice(0, 200);
    if (!machineId || !summary) {
      throw new Error('Machine/Engine and log summary title are required.');
    }
    const nowIso = new Date().toISOString();
    const eventDate = String(payload.eventDate || nowIso.slice(0, 10)).trim().slice(0, 32);
    const parsedHr = Number(payload.runningHrAtCompletion);
    const parsedCost = Number(payload.costIncurred);
    const entryId = nextId(state.machineHistory);
    state.machineHistory.unshift({
      id: entryId,
      machineId,
      eventType: String(payload.eventType || 'Preventive').trim().slice(0, 80) || 'Preventive',
      summary,
      partsReplaced: String(payload.partsReplaced || '').trim().slice(0, 400),
      technician: String(payload.technician || actorEmail).trim().slice(0, 120) || actorEmail,
      costIncurred: Number.isFinite(parsedCost) && parsedCost >= 0 ? Math.round(parsedCost * 100) / 100 : 0,
      eventDate,
      completedAt:
        payload.completedAt && String(payload.completedAt).trim()
          ? String(payload.completedAt).trim()
          : `${eventDate}T${nowIso.slice(11, 19)}Z`,
      runningHrAtCompletion:
        payload.runningHrAtCompletion !== '' &&
        payload.runningHrAtCompletion !== undefined &&
        payload.runningHrAtCompletion !== null &&
        Number.isFinite(parsedHr) &&
        parsedHr >= 0
          ? Math.round(parsedHr * 10) / 10
          : undefined,
      workDescription: String(payload.workDescription || '').trim().slice(0, 1000),
      notes: String(payload.notes || '').trim().slice(0, 1000),
    });
    const mch = state.machines.find((m) => m.id === machineId);
    appendWorkspaceLog(
      state,
      actorEmail,
      'Maintenance Engineer',
      'Maintenance',
      'CREATED_LOG_BOOK_ENTRY',
      mch?.code || `MCH-${machineId}`,
      `Logged ${String(payload.eventType || 'Preventive')}: ${summary}`,
      activeCode
    );
  } else if (url.startsWith('/api/machine-history/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const entry = state.machineHistory.find((h) => h.id === id);
    if (entry) {
      const nowIso = new Date().toISOString();
      if (payload.eventType !== undefined) {
        entry.eventType = String(payload.eventType || 'General').trim().slice(0, 80) || 'General';
      }
      if (payload.summary !== undefined) {
        const cleanSummary = String(payload.summary || '').trim().slice(0, 200);
        if (cleanSummary) entry.summary = cleanSummary;
      }
      if (payload.partsReplaced !== undefined) {
        entry.partsReplaced = String(payload.partsReplaced || '').trim().slice(0, 400);
      }
      if (payload.technician !== undefined) {
        entry.technician = String(payload.technician || '').trim().slice(0, 120);
      }
      if (payload.costIncurred !== undefined) {
        const parsedCost = Number(payload.costIncurred);
        entry.costIncurred = Number.isFinite(parsedCost) && parsedCost >= 0 ? Math.round(parsedCost * 100) / 100 : 0;
      }
      if (payload.eventDate !== undefined) {
        const cleanDate = String(payload.eventDate || '').trim().slice(0, 32);
        if (cleanDate) {
          entry.eventDate = cleanDate;
          entry.completedAt = `${cleanDate}T${nowIso.slice(11, 19)}Z`;
        }
      }
      if (payload.runningHrAtCompletion !== undefined) {
        const parsedHr = Number(payload.runningHrAtCompletion);
        entry.runningHrAtCompletion =
          payload.runningHrAtCompletion !== '' &&
          payload.runningHrAtCompletion !== null &&
          Number.isFinite(parsedHr) &&
          parsedHr >= 0
            ? Math.round(parsedHr * 10) / 10
            : undefined;
      }
      if (payload.workDescription !== undefined) {
        entry.workDescription = String(payload.workDescription || '').trim().slice(0, 1000);
      }
      if (payload.notes !== undefined) {
        entry.notes = String(payload.notes || '').trim().slice(0, 1000);
      }
      const mch = state.machines.find((m) => m.id === entry.machineId);
      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Maintenance',
        'UPDATED_LOG_BOOK_ENTRY',
        mch?.code || `MCH-${entry.machineId}`,
        `Updated log book entry: ${entry.summary}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/machine-history/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const entry = state.machineHistory.find((h) => h.id === id);
    if (entry) {
      state.machineHistory = state.machineHistory.filter((h) => h.id !== id);
      const mch = state.machines.find((m) => m.id === entry.machineId);
      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Maintenance',
        'DELETED_LOG_BOOK_ENTRY',
        mch?.code || `MCH-${entry.machineId}`,
        `Removed log book entry: ${entry.summary}`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/preventive-schedules/') && method === 'PATCH') {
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
      if (payload.estimatedHours !== undefined) {
        pm.estimatedHours = Math.max(0.5, Number(payload.estimatedHours) || 1);
      }
      if (payload.notes !== undefined) pm.notes = String(payload.notes);
      if (payload.workDescription !== undefined) {
        pm.workDescription = String(payload.workDescription).trim();
      }

      const st = computeRunningHourPmStatus(pm, effectiveHr);
      pm.complianceStatus = st.complianceStatus;

      appendWorkspaceLog(
        state,
        actorEmail,
        'Reliability Engineer',
        'Maintenance',
        'UPDATED_PM_SCHEDULE',
        pm.scheduleCode,
        `Updated maintenance counter "${pm.title}"`,
        activeCode
      );
    }
  } else if (url.startsWith('/api/preventive-schedules/') && method === 'DELETE') {
    const id = Number(url.split('/').pop()) || 0;
    const targetPm = state.preventiveSchedules.find((s) => s.id === id);
    state.preventiveSchedules = state.preventiveSchedules.filter((s) => s.id !== id);
    if (targetPm) {
      appendWorkspaceLog(
        state,
        actorEmail,
        'Reliability Engineer',
        'Maintenance',
        'DELETED_PM_SCHEDULE',
        targetPm.scheduleCode,
        `Deleted schedule "${targetPm.title}"`,
        activeCode
      );
    }
  } else if (url === '/api/complaints' && method === 'POST') {
    const id = nextId(state.complaints);
    state.complaints.unshift({
      id,
      complaintCode: payload.complaintCode,
      machineId: Number(payload.machineId) || 0,
      sectionId: payload.sectionId ? Number(payload.sectionId) || null : null,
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
    appendWorkspaceLog(
      state,
      actorEmail,
      'Section Incharge',
      'Complaints',
      'RAISED_COMPLAINT',
      payload.complaintCode,
      `Raised complaint "${payload.title}"`,
      activeCode
    );
  } else if (
    (url.endsWith('/workflow') || url.endsWith('/stage')) &&
    method === 'PATCH'
  ) {
    const parts = url.split('/');
    const id = Number(parts[parts.length - 2]) || 0;
    const item = state.complaints.find((c) => c.id === id);
    const nextStage = payload.nextStage || payload.workflowStage;
    if (item && nextStage) {
      item.workflowStage = nextStage;
      item.assignedTo = payload.assignedTo || item.assignedTo || actorEmail;
      item.workNotes = payload.workNotes || item.workNotes;
      item.verifiedByProduction = payload.verifiedByProduction || item.verifiedByProduction;
      item.updatedAt = new Date().toISOString();
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Engineer',
        'Complaints',
        'WORKFLOW_TRANSITION',
        item.complaintCode,
        `Moved complaint to [${nextStage}]`,
        activeCode
      );
    }
  } else if (url === '/api/store/issue' && method === 'POST') {
    const id = nextId(state.stockIssues);
    const targetPartId = Number(payload.sparePartId) || 0;
    const qtyIssued = Number(payload.quantityIssued) || 0;
    state.stockIssues.unshift({
      id,
      issueCode: payload.issueCode,
      sparePartId: targetPartId,
      machineId: payload.machineId ? Number(payload.machineId) || null : null,
      quantityIssued: qtyIssued,
      issuedTo: payload.issuedTo || actorEmail,
      workOrderRef: payload.workOrderRef,
      issuedBy: actorEmail,
      issuedAt: new Date().toISOString(),
    });
    const st = state.spareStock.find((s) => s.sparePartId === targetPartId);
    if (st) {
      st.quantityOnHand = Math.max(0, st.quantityOnHand - qtyIssued);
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
    appendWorkspaceLog(
      state,
      actorEmail,
      'Store Keeper',
      'Store',
      'ISSUED_STOCK',
      payload.issueCode,
      `Issued ${qtyIssued} units`,
      activeCode
    );
  } else if (url === '/api/store/receive' && method === 'POST') {
    const id = nextId(state.stockReceives);
    const targetPartId = Number(payload.sparePartId) || 0;
    const qtyReceived = Number(payload.quantityReceived) || 0;
    state.stockReceives.unshift({
      id,
      grnCode: payload.grnCode,
      sparePartId: targetPartId,
      supplierName: payload.supplierName,
      quantityReceived: qtyReceived,
      unitPrice: Number(payload.unitPrice) || 0,
      invoiceNumber: payload.invoiceNumber,
      receivedBy: actorEmail,
      receivedAt: new Date().toISOString(),
    });
    const st = state.spareStock.find((s) => s.sparePartId === targetPartId);
    if (st) {
      st.quantityOnHand += qtyReceived;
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
    appendWorkspaceLog(
      state,
      actorEmail,
      'Store Keeper',
      'Store',
      'RECEIVED_GRN',
      payload.grnCode,
      `Received ${qtyReceived} units`,
      activeCode
    );
  } else if (url === '/api/procurement/requisitions' && method === 'POST') {
    const id = nextId(state.requisitions);
    state.requisitions.unshift({
      id,
      reqNumber: payload.reqNumber,
      sparePartId: payload.sparePartId ? Number(payload.sparePartId) || null : null,
      itemDescription: payload.itemDescription,
      requestedQty: Number(payload.requestedQty) || 0,
      estimatedTotalCost: Number(payload.estimatedTotalCost) || 0,
      departmentId: payload.departmentId ? Number(payload.departmentId) || null : null,
      requestedBy: actorEmail,
      urgency: payload.urgency || 'High',
      status: 'Pending Approval',
      createdAt: new Date().toISOString(),
    });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Procurement',
      'Procurement',
      'CREATED_REQUISITION',
      payload.reqNumber,
      `Raised requisition ${payload.reqNumber}`,
      activeCode
    );
  } else if (url === '/api/procurement/approvals' && method === 'POST') {
    const targetReqId = Number(payload.requisitionId) || 0;
    const reqItem = state.requisitions.find((r) => r.id === targetReqId);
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
      requisitionId: targetReqId,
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
    appendWorkspaceLog(
      state,
      actorEmail,
      'Procurement Approver',
      'Procurement',
      'REQUISITION_DECISION',
      reqItem?.reqNumber || 'REQ',
      `Marked as ${newStatus}`,
      activeCode
    );
  } else if (url.startsWith('/api/users/') && url.endsWith('/role') && method === 'PATCH') {
    const parts = url.split('/');
    const userId = Number(parts[parts.length - 2]) || 0;
    const u = state.users.find((usr) => usr.id === userId);
    if (u) {
      const nextRole = sanitizeRole(payload.role);
      const nextDeptId = payload.departmentId ? Number(payload.departmentId) || null : null;
      const nextShift = normalizeShiftLabel(payload.shift);
      const nextRls =
        payload.rlsPolicyLevel &&
        ['FULL_RLS_SUPERUSER', 'COMPANY_RLS_SCOPED', 'SUSPENDED_ACCOUNT'].includes(payload.rlsPolicyLevel)
          ? payload.rlsPolicyLevel
          : isAdminRoleName(nextRole)
          ? 'FULL_RLS_SUPERUSER'
          : 'COMPANY_RLS_SCOPED';
      const nextAssignedSections = Array.isArray(payload.assignedSectionIds)
        ? payload.assignedSectionIds
            .map((x: any) => Number(x))
            .filter((n: number) => Number.isFinite(n) && n > 0)
            .slice(0, 50)
        : u.assignedSectionIds;

      if (u.uid) {
        const isSelf = u.uid === fbUser.uid;
        const memberUpdate: Record<string, any> = isSelf
          ? {
              role: nextRole,
              departmentId: nextDeptId,
              shift: nextShift,
              updatedAt: serverTimestamp(),
            }
          : {
              role: nextRole,
              departmentId: nextDeptId,
              shift: nextShift,
              rlsPolicyLevel: nextRls,
              updatedAt: serverTimestamp(),
            };
        if (Array.isArray(payload.assignedSectionIds)) {
          memberUpdate.assignedSectionIds = nextAssignedSections;
        }
        try {
          await updateDoc(doc(db, 'companies', activeCode, 'members', u.uid), memberUpdate);
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.UPDATE,
            `companies/${activeCode}/members/${u.uid}`
          );
        }
      }

      u.role = nextRole;
      u.departmentId = nextDeptId;
      u.shift = nextShift;
      u.rlsPolicyLevel = nextRls;
      if (Array.isArray(payload.assignedSectionIds)) {
        u.assignedSectionIds = nextAssignedSections;
      }
      u.lastSyncedAt = new Date().toISOString();
      state.customRoles = addRoleToCustomRoles(state.customRoles, nextRole);
      if (state.currentUser && state.currentUser.id === u.id) {
        state.currentUser = { ...u };
      }
      appendWorkspaceLog(
        state,
        actorEmail,
        nextRole,
        'RLS Policy',
        'UPDATED_USER_RLS_ROLE',
        u.email,
        `Assigned role [${u.role}]`,
        activeCode
      );
    }
  } else if (url === '/api/custom-roles' && method === 'POST') {
    const cleanRole = String(payload?.role || '').trim().slice(0, 80);
    if (cleanRole) {
      state.customRoles = addRoleToCustomRoles(state.customRoles, cleanRole);
      appendWorkspaceLog(
        state,
        actorEmail,
        state.currentUser?.role || 'Plant Admin',
        'RLS Policy',
        'ADDED_CUSTOM_ROLE',
        cleanRole,
        `Added custom role "${cleanRole}" to company role list`,
        activeCode
      );
    }
  } else if (url === '/api/documents' && method === 'POST') {
    const id = nextId(state.documents);
    state.documents.unshift({
      id,
      docCode: payload.docCode,
      title: payload.title,
      category: payload.category,
      machineId: payload.machineId ? Number(payload.machineId) || null : null,
      fileFormat: payload.fileFormat || 'PDF',
      fileSizeKb: Number(payload.fileSizeKb) || 500,
      version: payload.version || 'v1.0',
      uploadedBy: actorEmail,
      rlsAccessRole: payload.rlsAccessRole || 'All Authenticated Staff',
      uploadedAt: new Date().toISOString(),
    });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Documentation Engineer',
      'Assets',
      'UPLOADED_DOCUMENT',
      payload.docCode,
      `Registered document "${payload.title}"`,
      activeCode
    );
  }

  const arraysPayload = buildWorkspaceArraysPayload(state);
  try {
    await updateDoc(workspaceRef, {
      updatedByUid: fbUser.uid,
      ...arraysPayload,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `companies/${activeCode}/workspace/state`);
  }

  state.syncedAt = new Date().toISOString();
  return state;
}

export async function deleteCompanyFromFirestore(companyCodeInput: string): Promise<void> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode) return;

  try {
    const membersSnap = await getDocs(collection(db, 'companies', companyCode, 'members'));
    for (const m of membersSnap.docs) {
      await deleteDoc(doc(db, 'companies', companyCode, 'members', m.id));
    }
    const wsRef = doc(db, 'companies', companyCode, 'workspace', 'state');
    const wsSnap = await getDoc(wsRef);
    if (wsSnap.exists()) {
      await deleteDoc(wsRef);
    }
    await deleteDoc(doc(db, 'companies', companyCode));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `companies/${companyCode}`);
  }
}

export async function inspectCompanyWorkspaceFromFirestore(
  companyCodeInput: string
): Promise<PlantStateData> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  try {
    const wsSnap = await getDoc(doc(db, 'companies', companyCode, 'workspace', 'state'));
    if (!wsSnap.exists()) {
      return mapWorkspaceDocToPlantState(companyCode, {});
    }
    return mapWorkspaceDocToPlantState(companyCode, wsSnap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `companies/${companyCode}/workspace/state`);
  }
}

export async function fetchSuperAdminOverviewFromFirestore(): Promise<SuperAdminOverviewData> {
  const fbUser = auth.currentUser;
  if (!fbUser || !isSuperAdminEmailAddress(fbUser.email)) {
    throw new Error('Unauthorized: Super Admin privileges required.');
  }

  try {
    const [companiesSnap, membersSnap, workspacesSnap, announcementsSnap, requestsSnap, broadcastsSnap] =
      await Promise.all([
        getDocs(collection(db, 'companies')),
        getDocs(collectionGroup(db, 'members')),
        getDocs(collectionGroup(db, 'workspace')),
        getDocs(collection(db, 'announcements')),
        getDocs(collection(db, 'updateRequests')),
        getDocs(collection(db, 'emailBroadcasts')),
      ]);

    const workspaceMap = new Map<string, any>();
    for (const ws of workspacesSnap.docs) {
      const d = ws.data();
      if (d?.companyCode) {
        workspaceMap.set(normalizeCompanyCodeForDoc(d.companyCode), d);
      }
    }

    const membersByCompany = new Map<string, PlantUser[]>();
    const allUsers: PlantUser[] = [];
    let userIdx = 1;
    for (const mDoc of membersSnap.docs) {
      const m = mDoc.data();
      const cCode = normalizeCompanyCodeForDoc(m.companyCode);
      const u: PlantUser = {
        id: userIdx++,
        uid: m.uid || mDoc.id,
        email: m.email || '',
        displayName: m.displayName || '',
        companyCode: cCode,
        companyName: m.companyName || cCode,
        role: m.role || 'Plant Admin',
        departmentId: m.departmentId ?? null,
        phone: m.phone || '',
        shift: m.shift || PLANT_SHIFTS[0],
        rlsPolicyLevel: m.rlsPolicyLevel || 'COMPANY_RLS_SCOPED',
        status: m.status || 'Active',
        createdAt: toIsoString(m.createdAt),
        lastSyncedAt: toIsoString(m.updatedAt),
      };
      allUsers.push(u);
      const list = membersByCompany.get(cCode) || [];
      list.push(u);
      membersByCompany.set(cCode, list);
    }

    const companies: CompanyDirectoryItem[] = [];
    const subscriptions: CompanySubscriptionConfig[] = [];
    const globalLogs: ActivityLogItem[] = [];
    const tableCounts: Record<string, number> = {
      companies: companiesSnap.size,
      members: membersSnap.size,
      departments: 0,
      sections: 0,
      machines: 0,
      components: 0,
      spare_parts: 0,
      breakdown_logs: 0,
      daily_maintenance: 0,
      preventive_schedules: 0,
      complaints: 0,
      requisitions: 0,
      activity_logs: 0,
      documents: 0,
      announcements: announcementsSnap.size,
      update_requests: requestsSnap.size,
      email_broadcasts: broadcastsSnap.size,
    };

    for (const cDoc of companiesSnap.docs) {
      const c = cDoc.data();
      const cCode = normalizeCompanyCodeForDoc(c.companyCode || cDoc.id);
      const ws = workspaceMap.get(cCode) || {};
      const cMembers = membersByCompany.get(cCode) || [];
      const plantAdmins = Array.from(
        new Set(
          cMembers
            .filter((u) => u.role?.toLowerCase().includes('admin'))
            .map((u) => u.email)
        )
      );

      companies.push({
        companyCode: cCode,
        companyName: c.companyName || cCode,
        plantLocation: c.plantLocation || 'Industrial Area',
        plantAdmins,
        userCount: cMembers.length || (ws.users?.length || 0),
        departmentCount: ws.departments?.length || 0,
        machineCount: ws.machines?.length || 0,
        openBreakdowns: (ws.breakdownLogs || []).filter(
          (b: any) => b.status !== 'Resolved' && b.status !== 'Closed'
        ).length,
        sparePartCount: ws.spareParts?.length || 0,
        lastActiveAt: toIsoString(ws.updatedAt || c.updatedAt),
      });

      subscriptions.push({
        companyCode: cCode,
        companyName: c.companyName || cCode,
        plantLocation: c.plantLocation || 'Industrial Area',
        plan: c.plan || 'Free',
        status: c.status || 'Active',
        expiresAt: c.expiresAt || new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
        maxMachines: Number(c.maxMachines) || 150,
        maxUsers: Number(c.maxUsers) || 50,
        maxStoreItems: Number(c.maxStoreItems) || 500,
        updatedAt: toIsoString(c.updatedAt),
      });

      tableCounts.departments += ws.departments?.length || 0;
      tableCounts.sections += ws.sections?.length || 0;
      tableCounts.machines += ws.machines?.length || 0;
      tableCounts.components += ws.components?.length || 0;
      tableCounts.spare_parts += ws.spareParts?.length || 0;
      tableCounts.breakdown_logs += ws.breakdownLogs?.length || 0;
      tableCounts.daily_maintenance += ws.dailyMaintenance?.length || 0;
      tableCounts.preventive_schedules += ws.preventiveSchedules?.length || 0;
      tableCounts.complaints += ws.complaints?.length || 0;
      tableCounts.requisitions += ws.requisitions?.length || 0;
      tableCounts.documents += ws.documents?.length || 0;
      tableCounts.activity_logs += ws.activityLogs?.length || 0;

      for (const l of ws.activityLogs || []) {
        globalLogs.push({
          ...l,
          companyCode: l.companyCode || cCode,
        });
      }
    }

    const announcements: GlobalAnnouncementItem[] = announcementsSnap.docs
      .map((d) => {
        const a = d.data();
        return {
          id: Number(a.id) || 1,
          title: a.title || '',
          message: a.message || '',
          severity: a.severity || 'Info',
          targetCompanyCode: a.targetCompanyCode || 'ALL',
          active: Boolean(a.active),
          createdBy: a.createdBy || OFFICIAL_SENDER_EMAIL,
          createdAt: toIsoString(a.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));

    const updateRequests: UpdateRequestItem[] = requestsSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: Number(r.id) || 1,
          requestCode: r.requestCode || d.id,
          companyCode: r.companyCode || '',
          companyName: r.companyName || '',
          senderEmail: r.senderEmail || '',
          senderName: r.senderName || '',
          senderRole: r.senderRole || 'Plant User',
          requestType: r.requestType || 'New Feature Request',
          targetModule: r.targetModule || 'Whole Webapp',
          priority: r.priority || 'Normal',
          title: r.title || '',
          description: r.description || '',
          status: r.status || 'Pending Review',
          superAdminReply: r.superAdminReply || '',
          createdAt: toIsoString(r.createdAt),
          updatedAt: toIsoString(r.updatedAt),
        };
      })
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));

    const emailBroadcasts: EmailBroadcastLogItem[] = broadcastsSnap.docs
      .map((d) => {
        const b = d.data();
        return {
          id: Number(b.id) || 1,
          broadcastCode: b.broadcastCode || d.id,
          subject: b.subject || '',
          bodyText: b.bodyText || '',
          senderEmail: b.senderEmail || OFFICIAL_SENDER_EMAIL,
          senderName: b.senderName || OFFICIAL_SENDER_NAME,
          targetAudienceLabel: b.targetAudienceLabel || 'All Active Users',
          recipientCount: Number(b.recipientCount) || 0,
          recipientEmails: Array.isArray(b.recipientEmails) ? b.recipientEmails : [],
          attachments: Array.isArray(b.attachments) ? b.attachments : [],
          deliveryMode: b.deliveryMode || 'QUEUED_GMAIL_DISPATCH',
          sentBy: b.sentBy || OFFICIAL_SENDER_EMAIL,
          sentAt: toIsoString(b.createdAt),
        };
      })
      .sort((a, b) => (b.sentAt > a.sentAt ? 1 : -1));

    const tableBreakdown = Object.entries(tableCounts).map(([tableName, count]) => ({
      tableName,
      count,
    }));
    const totalRecordsCount = tableBreakdown.reduce((sum, item) => sum + item.count, 0);

    return {
      allUsers: allUsers.sort((a, b) => (b.lastSyncedAt > a.lastSyncedAt ? 1 : -1)),
      companies: companies.sort((a, b) => (b.lastActiveAt > a.lastActiveAt ? 1 : -1)),
      subscriptions,
      globalLogs: globalLogs.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)).slice(0, 250),
      announcements,
      updateRequests,
      emailBroadcasts,
      smtpConfigured: false,
      systemHealth: {
        dbStatus: 'Connected',
        databaseEngine: 'Firebase Firestore (Spark Free Tier)',
        serverUptimeSeconds: Math.max(1, Math.floor((Date.now() - CLIENT_BOOT_MS) / 1000)),
        totalRecordsCount,
        tableBreakdown,
        lastBackupAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'super-admin-overview');
  }
}

export async function fetchAllWorkspacesForBackupFromFirestore(): Promise<
  Record<string, PlantStateData>
> {
  const fbUser = auth.currentUser;
  if (!fbUser || !isSuperAdminEmailAddress(fbUser.email)) {
    throw new Error('Unauthorized: Super Admin privileges required.');
  }
  const result: Record<string, PlantStateData> = {};
  try {
    const workspacesSnap = await getDocs(collectionGroup(db, 'workspace'));
    for (const wsDoc of workspacesSnap.docs) {
      const wsData = wsDoc.data();
      const cCode = normalizeCompanyCodeForDoc(wsData?.companyCode);
      if (!cCode) continue;
      result[cCode] = mapWorkspaceDocToPlantState(cCode, wsData);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'workspace-backup');
  }
  return result;
}

export async function superAdminUpdateMemberInFirestore(
  uid: string,
  companyCodeInput: string,
  updates: {
    email?: string;
    role?: string;
    shift?: string;
    status?: 'Active' | 'Suspended';
  }
): Promise<void> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode) return;
  const nextRole = sanitizeRole(updates.role);
  const nextStatus = updates.status === 'Suspended' ? 'Suspended' : 'Active';
  const nextShift = normalizeShiftLabel(updates.shift || PLANT_SHIFTS[0]);
  const nextRls =
    nextStatus === 'Suspended'
      ? 'SUSPENDED_ACCOUNT'
      : nextRole.toLowerCase().includes('admin')
      ? 'FULL_RLS_SUPERUSER'
      : 'COMPANY_RLS_SCOPED';

  let targetUid = uid;
  try {
    if (!targetUid && updates.email) {
      const membersSnap = await getDocs(collection(db, 'companies', companyCode, 'members'));
      const found = membersSnap.docs.find(
        (d) => String(d.data().email || '').toLowerCase() === updates.email!.toLowerCase()
      );
      if (found) targetUid = found.id;
    }

    if (targetUid) {
      await updateDoc(doc(db, 'companies', companyCode, 'members', targetUid), {
        role: nextRole,
        shift: nextShift,
        status: nextStatus,
        rlsPolicyLevel: nextRls,
        updatedAt: serverTimestamp(),
      });
    }

    const wsRef = doc(db, 'companies', companyCode, 'workspace', 'state');
    const wsSnap = await getDoc(wsRef);
    if (wsSnap.exists()) {
      const wsData = wsSnap.data();
      const existingUsers: PlantUser[] = Array.isArray(wsData.users) ? wsData.users : [];
      const updatedUsers = existingUsers.map((u) => {
        const matchesUid = Boolean(targetUid && u.uid === targetUid);
        const matchesEmail = Boolean(
          updates.email && u.email?.toLowerCase() === updates.email.toLowerCase()
        );
        if (!matchesUid && !matchesEmail) return u;
        return {
          ...u,
          role: nextRole,
          shift: nextShift,
          status: nextStatus,
          rlsPolicyLevel: nextRls,
          lastSyncedAt: new Date().toISOString(),
        };
      });
      const baseArrays = buildWorkspaceArraysPayload({
        ...wsData,
        users: updatedUsers.slice(0, 300),
      });
      await updateDoc(wsRef, {
        ...baseArrays,
        updatedByUid: auth.currentUser?.uid || targetUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `companies/${companyCode}/members/${targetUid || 'unknown'}`);
  }
}

export async function superAdminUpdateSubscriptionInFirestore(
  companyCodeInput: string,
  updates: Partial<CompanySubscriptionConfig>
): Promise<void> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode) return;
  try {
    await updateDoc(doc(db, 'companies', companyCode), {
      companyName: (updates.companyName || companyCode).slice(0, 200),
      plantLocation: (updates.plantLocation || 'Industrial Zone').slice(0, 300),
      plan: updates.plan || 'Free',
      status: updates.status || 'Active',
      expiresAt: (updates.expiresAt || new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)).slice(0, 32),
      maxMachines: Number(updates.maxMachines) || 150,
      maxUsers: Number(updates.maxUsers) || 50,
      maxStoreItems: Number(updates.maxStoreItems) || 500,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `companies/${companyCode}`);
  }
}

export async function superAdminCreateAnnouncementInFirestore(
  payload: {
    title: string;
    message: string;
    severity: 'Info' | 'Warning' | 'Critical';
    targetCompanyCode: string;
  },
  actorEmail: string
): Promise<void> {
  const id = Date.now();
  const docId = `ANN-${id}`;
  try {
    await setDoc(doc(db, 'announcements', docId), {
      id,
      title: payload.title.trim().slice(0, 200),
      message: payload.message.trim().slice(0, 2000),
      severity: payload.severity || 'Info',
      targetCompanyCode: payload.targetCompanyCode || 'ALL',
      active: true,
      createdBy: actorEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `announcements/${docId}`);
  }
}

export async function superAdminToggleAnnouncementInFirestore(
  id: number,
  active: boolean
): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'announcements'));
    const target = snap.docs.find((d) => Number(d.data().id) === id);
    if (target) {
      await updateDoc(doc(db, 'announcements', target.id), {
        active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `announcements/${id}`);
  }
}

export async function superAdminDeleteAnnouncementInFirestore(id: number): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'announcements'));
    const target = snap.docs.find((d) => Number(d.data().id) === id);
    if (target) {
      await deleteDoc(doc(db, 'announcements', target.id));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `announcements/${id}`);
  }
}

export async function superAdminRecordEmailBroadcastInFirestore(
  record: EmailBroadcastLogItem,
  actorEmail: string
): Promise<void> {
  const docId = String(record.broadcastCode || `MAIL-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '-');
  try {
    await setDoc(doc(db, 'emailBroadcasts', docId), {
      id: record.id || Date.now(),
      broadcastCode: record.broadcastCode,
      subject: record.subject.slice(0, 250),
      bodyText: record.bodyText.slice(0, 10000),
      senderEmail: record.senderEmail || OFFICIAL_SENDER_EMAIL,
      senderName: record.senderName || OFFICIAL_SENDER_NAME,
      targetAudienceLabel: record.targetAudienceLabel.slice(0, 200),
      recipientCount: record.recipientEmails.length,
      recipientEmails: record.recipientEmails.slice(0, 500),
      attachments: (record.attachments || []).slice(0, 20),
      deliveryMode: record.deliveryMode || 'QUEUED_GMAIL_DISPATCH',
      sentBy: actorEmail,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `emailBroadcasts/${docId}`);
  }
}

export async function superAdminRestoreBackupToFirestore(json: any): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !isSuperAdminEmailAddress(fbUser.email)) return;

  const entries: [string, PlantStateData][] = [];
  if (json?.allCompanyStates && typeof json.allCompanyStates === 'object') {
    for (const [code, st] of Object.entries(json.allCompanyStates)) {
      if (st && typeof st === 'object') {
        entries.push([normalizeCompanyCodeForDoc(code), st as PlantStateData]);
      }
    }
  } else if (json?.data && typeof json.data === 'object' && json.scope && json.scope !== 'ALL') {
    entries.push([normalizeCompanyCodeForDoc(json.scope), json.data as PlantStateData]);
  }

  for (const [companyCode, st] of entries) {
    if (!companyCode) continue;
    const companyRef = doc(db, 'companies', companyCode);
    const workspaceRef = doc(db, 'companies', companyCode, 'workspace', 'state');
    const cSnap = await getDoc(companyRef);
    const arraysPayload = buildWorkspaceArraysPayload(st);
    const batch = writeBatch(db);
    if (!cSnap.exists()) {
      batch.set(companyRef, {
        companyCode,
        companyName: st.users?.[0]?.companyName || companyCode,
        plantLocation: 'Restored Facility',
        ownerUid: fbUser.uid,
        plan: 'Free',
        status: 'Active',
        expiresAt: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
        maxMachines: 150,
        maxUsers: 50,
        maxStoreItems: 500,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const wsSnap = await getDoc(workspaceRef);
    if (!wsSnap.exists()) {
      batch.set(workspaceRef, {
        companyCode,
        updatedByUid: fbUser.uid,
        ...arraysPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(workspaceRef, {
        updatedByUid: fbUser.uid,
        ...arraysPayload,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

export interface CompanyLookupMatch {
  companyCode: string;
  companyName: string;
  plantLocation?: string;
  status?: string;
  source: 'firestore' | 'device';
}

function buildCandidateCompanyCodes(rawCompanyName: string): string[] {
  const cleaned = (rawCompanyName || '').trim();
  if (!cleaned) return [];
  const candidates = new Set<string>();
  const primary = normalizeCompanyCodeForDoc(cleaned);
  if (primary) candidates.add(primary);

  const stripped = cleaned
    .replace(
      /\b(ltd|limited|pvt|private|inc|incorporated|corp|corporation|co|company|llc|plc|pte|group)\b\.?/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  const strippedCode = normalizeCompanyCodeForDoc(stripped);
  if (strippedCode) candidates.add(strippedCode);

  const upper = cleaned.toUpperCase();
  if (upper && normalizeCompanyCodeForDoc(upper)) {
    candidates.add(normalizeCompanyCodeForDoc(upper));
  }
  return Array.from(candidates).filter(Boolean);
}

export async function lookupValidCompanyInFirestore(
  companyNameOrHint: string,
  localKnownCompanies: { companyCode: string; companyName: string }[] = []
): Promise<CompanyLookupMatch | null> {
  const trimmed = (companyNameOrHint || '').trim();
  if (!trimmed) return null;
  const lowerQuery = trimmed.toLowerCase();

  // Check local saved / known company directory first for matching names/codes
  const localMatch = localKnownCompanies.find((c) => {
    const cName = (c.companyName || '').trim().toLowerCase();
    const cCode = (c.companyCode || '').trim().toLowerCase();
    return cName === lowerQuery || cCode === lowerQuery || cName.includes(lowerQuery);
  });

  const candidateCodes = new Set<string>(buildCandidateCompanyCodes(trimmed));
  if (localMatch?.companyCode) {
    const normLocal = normalizeCompanyCodeForDoc(localMatch.companyCode);
    if (normLocal) candidateCodes.add(normLocal);
  }

  if (isFirestoreReadyForAuth() && auth.currentUser) {
    // Super Admin can search all company profiles directly
    if (isSuperAdminEmailAddress(auth.currentUser.email)) {
      try {
        const allSnap = await getDocs(collection(db, 'companies'));
        const matchedDoc = allSnap.docs.find((d) => {
          const data = d.data();
          const cName = String(data.companyName || '').trim().toLowerCase();
          const cCode = String(data.companyCode || d.id).trim().toLowerCase();
          return (
            data.status !== 'Suspended' &&
            (cName === lowerQuery || cCode === lowerQuery || cName.includes(lowerQuery))
          );
        });
        if (matchedDoc) {
          const d = matchedDoc.data();
          return {
            companyCode: String(d.companyCode || matchedDoc.id),
            companyName: String(d.companyName || matchedDoc.id),
            plantLocation: String(d.plantLocation || ''),
            status: String(d.status || 'Active'),
            source: 'firestore',
          };
        }
      } catch (err) {
        console.warn('Super Admin company lookup error:', err);
      }
    }

    // Standard verified users check exact/candidate company profile documents via allowed get()
    for (const code of candidateCodes) {
      try {
        const snap = await getDoc(doc(db, 'companies', code));
        if (snap.exists()) {
          const data = snap.data();
          if (data.status !== 'Suspended') {
            return {
              companyCode: String(data.companyCode || code),
              companyName: String(data.companyName || trimmed),
              plantLocation: String(data.plantLocation || ''),
              status: String(data.status || 'Active'),
              source: 'firestore',
            };
          }
        }
      } catch (err) {
        console.warn(`Company lookup failed for ${code}:`, err);
      }
    }
  }

  if (localMatch) {
    return {
      companyCode: normalizeCompanyCodeForDoc(localMatch.companyCode),
      companyName: localMatch.companyName,
      status: 'Active',
      source: 'device',
    };
  }

  return null;
}

export async function submitForgotCompanyCodeRequestInFirestore(params: {
  companyCode: string;
  companyName: string;
  requesterName?: string;
  requesterRole?: string;
  note: string;
}): Promise<UpdateRequestItem> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email || !fbUser.emailVerified) {
    throw new Error('Verified Google Sign-In is required to submit a Forgot Company Code request.');
  }

  const companyCode = normalizeCompanyCodeForDoc(params.companyCode);
  if (!companyCode) {
    throw new Error('A valid existing company is required to submit a Forgot Code request.');
  }

  const nowMs = Date.now();
  const requestCode = `REQ-FC-${nowMs}`.slice(0, 64);
  const email = fbUser.email.trim().toLowerCase();
  const senderName = (
    params.requesterName ||
    fbUser.displayName ||
    email.split('@')[0] ||
    'Company User'
  )
    .trim()
    .slice(0, 160);
  const senderRole = (params.requesterRole || 'Company User').trim().slice(0, 80);
  const companyName = (params.companyName || companyCode).trim().slice(0, 200);
  const description = (
    params.note ||
    `User (${email}) requested recovery of Company Access Code for ${companyName}.`
  )
    .trim()
    .slice(0, 4000);

  const payload = {
    id: nowMs,
    requestCode,
    companyCode,
    companyName,
    senderUid: fbUser.uid,
    senderEmail: email,
    senderName,
    senderRole,
    requestType: 'Forgot Company Code',
    targetModule: 'Company Access & Recovery',
    priority: 'High' as const,
    title: `Forgot Company Code Request: ${companyName}`.slice(0, 200),
    description,
    status: 'Pending Review' as const,
    superAdminReply: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'updateRequests', requestCode), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `updateRequests/${requestCode}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id: nowMs,
    requestCode,
    companyCode,
    companyName,
    senderEmail: email,
    senderName,
    senderRole,
    requestType: 'Forgot Company Code',
    targetModule: 'Company Access & Recovery',
    priority: 'High',
    title: payload.title,
    description,
    status: 'Pending Review',
    superAdminReply: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function fetchMyForgotCodeRequestsFromFirestore(): Promise<UpdateRequestItem[]> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return [];
  try {
    const q = query(
      collection(db, 'updateRequests'),
      where('senderUid', '==', fbUser.uid)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: Number(r.id) || 1,
          requestCode: r.requestCode || d.id,
          companyCode: r.companyCode || '',
          companyName: r.companyName || '',
          senderEmail: r.senderEmail || '',
          senderName: r.senderName || '',
          senderRole: r.senderRole || 'Company User',
          requestType: r.requestType || 'Forgot Company Code',
          targetModule: r.targetModule || 'Company Access & Recovery',
          priority: r.priority || 'High',
          title: r.title || '',
          description: r.description || '',
          status: r.status || 'Pending Review',
          superAdminReply: r.superAdminReply || '',
          createdAt: toIsoString(r.createdAt),
          updatedAt: toIsoString(r.updatedAt),
        } as UpdateRequestItem;
      })
      .filter((r) => r.requestType === 'Forgot Company Code')
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (err) {
    console.warn('Could not load forgot code requests:', err);
    return [];
  }
}

// ============================================================================
// SECTION-WISE INVITE LINKS (PREVENT DUPLICATE COMPANIES & SCOPE SECTIONS)
// ============================================================================

function generateInviteToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sec_${hex}`;
}

export function buildSectionInviteUrl(
  companyCode: string,
  sectionId: number,
  token: string
): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://maintex.ai.studio';
  const params = new URLSearchParams({
    invite: normalizeCompanyCodeForDoc(companyCode),
    sec: String(sectionId),
    token,
  });
  return `${origin}/?${params.toString()}`;
}

function mapDocToSectionInvite(data: any, fallbackToken: string): SectionInvite {
  return {
    token: String(data.token || fallbackToken),
    companyCode: String(data.companyCode || ''),
    companyName: String(data.companyName || ''),
    sectionId: Number(data.sectionId) || 0,
    sectionCode: String(data.sectionCode || ''),
    sectionName: String(data.sectionName || ''),
    defaultRole: String(data.defaultRole || 'Technician'),
    createdByUid: String(data.createdByUid || ''),
    active: Boolean(data.active),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function lookupSectionInviteInFirestore(
  companyCodeInput: string,
  tokenInput: string
): Promise<SectionInvite | null> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  const token = (tokenInput || '').trim();
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode) || !VALID_COMPANY_ID_REGEX.test(token)) {
    return null;
  }
  if (!isFirestoreReadyForAuth()) return null;
  try {
    const snap = await getDocWithOfflineRetry(
      doc(db, 'companies', companyCode, 'sectionInvites', token)
    );
    if (!snap.exists()) return null;
    return mapDocToSectionInvite(snap.data(), token);
  } catch (err) {
    console.warn('Could not look up section invite:', err);
    return null;
  }
}

export async function createSectionInviteInFirestore(params: {
  companyCode: string;
  companyName: string;
  sectionId: number;
  sectionCode: string;
  sectionName: string;
  defaultRole?: string;
}): Promise<SectionInvite> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Verified Google Sign-In is required to create a section invite link.');
  }
  const companyCode = normalizeCompanyCodeForDoc(params.companyCode);
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode)) {
    throw new Error('Invalid Company Access Code.');
  }
  const candidateRole = sanitizeRole(params.defaultRole || 'Technician');
  const safeDefaultRole = isAdminRoleName(candidateRole) ? 'Technician' : candidateRole;
  const token = generateInviteToken();
  const payload = {
    token,
    companyCode,
    companyName: (params.companyName || companyCode).trim().slice(0, 200),
    sectionId: Math.max(1, Number(params.sectionId) || 1),
    sectionCode: (params.sectionCode || '').trim().slice(0, 64),
    sectionName: (params.sectionName || 'Plant Section').trim().slice(0, 200),
    defaultRole: safeDefaultRole,
    createdByUid: fbUser.uid,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'companies', companyCode, 'sectionInvites', token), payload);
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `companies/${companyCode}/sectionInvites/${token}`
    );
  }

  const nowIso = new Date().toISOString();
  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function fetchSectionInvitesFromFirestore(
  companyCodeInput: string
): Promise<SectionInvite[]> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode) || !isFirestoreReadyForAuth()) {
    return [];
  }
  try {
    const snap = await getDocs(collection(db, 'companies', companyCode, 'sectionInvites'));
    return snap.docs
      .map((d) => mapDocToSectionInvite(d.data(), d.id))
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (err) {
    console.warn('Could not list section invites (admin access required):', err);
    return [];
  }
}

export async function revokeSectionInviteInFirestore(
  companyCodeInput: string,
  tokenInput: string
): Promise<void> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  const token = (tokenInput || '').trim();
  if (!companyCode || !VALID_COMPANY_ID_REGEX.test(token)) {
    throw new Error('Invalid invite token.');
  }
  try {
    await updateDoc(doc(db, 'companies', companyCode, 'sectionInvites', token), {
      active: false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `companies/${companyCode}/sectionInvites/${token}`
    );
  }
}

// ============================================================================
// COMPANY-WIDE INVITE LINKS (NO SECTION LOCK, ANY ASSIGNED ROLE)
// ============================================================================

function generateCompanyInviteToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `co_${hex}`;
}

export function buildCompanyInviteUrl(companyCode: string, token: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://maintex.ai.studio';
  const params = new URLSearchParams({
    invite: normalizeCompanyCodeForDoc(companyCode),
    scope: 'company',
    token,
  });
  return `${origin}/?${params.toString()}`;
}

function mapDocToCompanyInvite(data: any, fallbackToken: string): CompanyInvite {
  return {
    token: String(data.token || fallbackToken),
    companyCode: String(data.companyCode || ''),
    companyName: String(data.companyName || ''),
    defaultRole: String(data.defaultRole || 'Department Head'),
    createdByUid: String(data.createdByUid || ''),
    active: Boolean(data.active),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function lookupCompanyInviteInFirestore(
  companyCodeInput: string,
  tokenInput: string
): Promise<CompanyInvite | null> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  const token = (tokenInput || '').trim();
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode) || !VALID_COMPANY_ID_REGEX.test(token)) {
    return null;
  }
  if (!isFirestoreReadyForAuth()) return null;
  try {
    const snap = await getDocWithOfflineRetry(
      doc(db, 'companies', companyCode, 'companyInvites', token)
    );
    if (!snap.exists()) return null;
    return mapDocToCompanyInvite(snap.data(), token);
  } catch (err) {
    console.warn('Could not look up company invite:', err);
    return null;
  }
}

export async function createCompanyInviteInFirestore(params: {
  companyCode: string;
  companyName: string;
  defaultRole: string;
}): Promise<CompanyInvite> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Verified Google Sign-In is required to create a company invite link.');
  }
  const companyCode = normalizeCompanyCodeForDoc(params.companyCode);
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode)) {
    throw new Error('Invalid Company Access Code.');
  }
  const assignedRole = sanitizeRole(params.defaultRole || 'Department Head');
  const token = generateCompanyInviteToken();
  const payload = {
    token,
    companyCode,
    companyName: (params.companyName || companyCode).trim().slice(0, 200),
    defaultRole: assignedRole,
    createdByUid: fbUser.uid,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'companies', companyCode, 'companyInvites', token), payload);
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `companies/${companyCode}/companyInvites/${token}`
    );
  }

  const nowIso = new Date().toISOString();
  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function fetchCompanyInvitesFromFirestore(
  companyCodeInput: string
): Promise<CompanyInvite[]> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode || !isValidCompanyCodeForDoc(companyCode) || !isFirestoreReadyForAuth()) {
    return [];
  }
  try {
    const snap = await getDocs(collection(db, 'companies', companyCode, 'companyInvites'));
    return snap.docs
      .map((d) => mapDocToCompanyInvite(d.data(), d.id))
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  } catch (err) {
    console.warn('Could not list company invites (admin access required):', err);
    return [];
  }
}

export async function revokeCompanyInviteInFirestore(
  companyCodeInput: string,
  tokenInput: string
): Promise<void> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  const token = (tokenInput || '').trim();
  if (!companyCode || !VALID_COMPANY_ID_REGEX.test(token)) {
    throw new Error('Invalid company invite token.');
  }
  try {
    await updateDoc(doc(db, 'companies', companyCode, 'companyInvites', token), {
      active: false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `companies/${companyCode}/companyInvites/${token}`
    );
  }
}

export function assertCanMutateSection(
  state: PlantStateData,
  url: string,
  method: string,
  payload: any,
  actorUid: string,
  actorEmail: string
) {
  if (method === 'GET' || isSuperAdminEmailAddress(actorEmail)) return;
  const isOwner = Boolean(state.companyOwnerUid && state.companyOwnerUid === actorUid);
  const actorMember = state.users.find(
    (u) => u.uid === actorUid || u.email.toLowerCase() === actorEmail.toLowerCase()
  );
  if (!isMemberSectionScoped(actorMember, isOwner)) return;

  const isAllowed = (secId: number | null | undefined) =>
    canEditSectionForUser(secId, actorMember, isOwner);

  if (url === '/api/sections' && method === 'POST') {
    throw new Error('Section-invited members cannot create new plant sections.');
  }
  if (url.startsWith('/api/sections/') && (method === 'PATCH' || method === 'DELETE')) {
    const id = Number(url.split('/').pop()) || 0;
    if (!isAllowed(id)) {
      throw new Error('This section is view-only for your account.');
    }
  }
  if (url === '/api/machines' && method === 'POST') {
    const targetSecId = Number(payload?.sectionId) || 0;
    if (!isAllowed(targetSecId)) {
      throw new Error('You can only add machines inside your assigned section.');
    }
  }
  if (url.startsWith('/api/machines/')) {
    if (url.endsWith('/duplicate') && method === 'POST') {
      const parts = url.split('/');
      const sourceId = Number(parts[parts.length - 2]) || 0;
      const sourceMch = state.machines.find((m) => m.id === sourceId);
      const targetSecId = Number(payload?.targetSectionId) || sourceMch?.sectionId || 0;
      if (!isAllowed(targetSecId)) {
        throw new Error('You can only duplicate assets into your assigned section.');
      }
      return;
    }
    const parts = url.split('/');
    const id =
      url.endsWith('/running-hours') || url.endsWith('/status')
        ? Number(parts[parts.length - 2]) || 0
        : Number(parts[parts.length - 1]) || 0;
    const mch = state.machines.find((m) => m.id === id);
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('This machine belongs to another section and is view-only for your account.');
    }
  }
  if (url === '/api/components' && method === 'POST') {
    const mch = state.machines.find((m) => m.id === Number(payload?.machineId));
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('You can only add components inside your assigned section.');
    }
  }
  if (
    url.startsWith('/api/components/') &&
    (method === 'PATCH' ||
      method === 'DELETE' ||
      ((url.endsWith('/reset-lifetime') || url.endsWith('/move')) && method === 'POST'))
  ) {
    const parts = url.split('/');
    const id =
      url.endsWith('/reset-lifetime') || url.endsWith('/move')
        ? Number(parts[parts.length - 2]) || 0
        : Number(parts[parts.length - 1]) || 0;
    const cmp = state.components.find((c) => c.id === id);
    const mch = cmp ? state.machines.find((m) => m.id === cmp.machineId) : undefined;
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('This component belongs to another section and is view-only for your account.');
    }
  }
  if (url === '/api/spare-parts' && method === 'POST' && payload?.machineId) {
    const mch = state.machines.find((m) => m.id === Number(payload.machineId));
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('You can only add spare parts inside your assigned section.');
    }
  }
  if (
    url.startsWith('/api/spare-parts/') &&
    (method === 'PATCH' ||
      method === 'DELETE' ||
      ((url.endsWith('/move') || url.endsWith('/reset-lifetime')) && method === 'POST'))
  ) {
    const parts = url.split('/');
    const id =
      url.endsWith('/move') || url.endsWith('/reset-lifetime')
        ? Number(parts[parts.length - 2]) || 0
        : Number(parts[parts.length - 1]) || 0;
    const sp = state.spareParts.find((p) => p.id === id);
    const parentMachineId = sp ? getSparePartParentMachineId(sp, state.components) : null;
    const mch = parentMachineId ? state.machines.find((m) => m.id === parentMachineId) : undefined;
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('This spare part belongs to another section and is view-only for your account.');
    }
  }
  if (url === '/api/machine-history' && method === 'POST' && payload?.machineId) {
    const mch = state.machines.find((m) => m.id === Number(payload.machineId));
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('You can only add log book entries inside your assigned section.');
    }
  }
  if (url.startsWith('/api/machine-history/') && (method === 'PATCH' || method === 'DELETE')) {
    const id = Number(url.split('/').pop()) || 0;
    const entry = state.machineHistory.find((h) => h.id === id);
    const mch = entry ? state.machines.find((m) => m.id === entry.machineId) : undefined;
    if (mch && !isAllowed(mch.sectionId)) {
      throw new Error('This log book entry belongs to another section and is view-only for your account.');
    }
  }
}

export { mergeAvailableRoles };
