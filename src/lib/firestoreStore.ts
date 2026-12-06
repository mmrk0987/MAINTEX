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
  type PlantStateData,
  type PlantUser,
  SUPER_ADMIN_EMAILS,
  type SuperAdminOverviewData,
  type UpdateRequestItem,
  computeRunningHourPmStatus,
  getEffectiveMachineRunningHours,
  isAdminRoleName,
  normalizeShiftLabel,
  sanitizeAssetType,
  sanitizePlantRole,
} from '../types.ts';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';

const CLIENT_BOOT_MS = Date.now();
const VALID_COMPANY_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const inFlightEnsurePromises = new Map<string, Promise<PlantStateData>>();

export function isFirestoreReadyForAuth(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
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

function buildWorkspaceArraysPayload(state: Partial<PlantStateData>) {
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
  updateRequests: UpdateRequestItem[] = []
): PlantStateData {
  const arrays = buildWorkspaceArraysPayload(wsData || {});
  return {
    currentUser: currentUserDoc || arrays.users[0],
    updateRequests,
    globalAnnouncements: announcements,
    ...arrays,
    syncedAt: toIsoString(wsData?.updatedAt),
  };
}

export async function ensureCompanyAndMemberInFirestore(params: {
  companyCode: string;
  companyName: string;
  selectedRole?: string;
  selectedShift?: string;
  starterSeed?: Partial<PlantStateData>;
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

  const dedupeKey = `${companyCode}::${fbUser.uid}`;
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

    const companyRef = doc(db, 'companies', companyCode);
    const memberRef = doc(db, 'companies', companyCode, 'members', fbUser.uid);
    const workspaceRef = doc(db, 'companies', companyCode, 'workspace', 'state');

    let companySnap;
    try {
      companySnap = await getDoc(companyRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `companies/${companyCode}`);
    }

    const nowIso = new Date().toISOString();

    if (!companySnap.exists()) {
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
        initialUser
      );
    }

    // Existing company: ensure current user's member document exists or is updated
    let memberSnap;
    try {
      memberSnap = await getDoc(memberRef);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.GET,
        `companies/${companyCode}/members/${fbUser.uid}`
      );
    }

    let currentMemberUser: PlantUser;
    if (!memberSnap.exists()) {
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
      currentMemberUser = {
        id: Date.now() % 100000,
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
    } else {
      const mData = memberSnap.data();
      if (mData.status === 'Suspended') {
        throw new Error('Your account has been suspended for this company workspace.');
      }
      if (params.selectedRole || params.selectedShift) {
        try {
          await updateDoc(memberRef, {
            displayName,
            companyName: mData.companyName || companyName,
            role,
            shift,
            rlsPolicyLevel,
            updatedAt: serverTimestamp(),
          });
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
        displayName: mData.displayName || displayName,
        companyCode,
        companyName: mData.companyName || companyName,
        role: params.selectedRole ? role : mData.role,
        departmentId: mData.departmentId ?? null,
        phone: mData.phone || '',
        shift: params.selectedShift ? shift : mData.shift,
        rlsPolicyLevel: params.selectedRole ? rlsPolicyLevel : mData.rlsPolicyLevel,
        status: mData.status || 'Active',
        createdAt: toIsoString(mData.createdAt),
        lastSyncedAt: nowIso,
      };
    }

    // Read or initialize workspace/state
    let wsSnap;
    try {
      wsSnap = await getDoc(workspaceRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `companies/${companyCode}/workspace/state`);
    }

    if (!wsSnap.exists()) {
      const initialWorkspaceState = buildWorkspaceArraysPayload({
        users: [currentMemberUser],
        activityLogs: [
          {
            id: 1,
            companyCode,
            actorEmail: email,
            actorRole: currentMemberUser.role,
            module: 'Workspace',
            action: 'INITIALIZED_FIRESTORE_WORKSPACE',
            entityCode: companyCode,
            details: `Initialized Firestore operational state for ${companyName}`,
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
        currentMemberUser
      );
    }

    const wsData = wsSnap.data();
    const existingUsers: PlantUser[] = Array.isArray(wsData.users) ? [...wsData.users] : [];
    const idx = existingUsers.findIndex(
      (u) => u.uid === fbUser.uid || u.email.toLowerCase() === email
    );
    if (idx === -1) {
      const nextUserId =
        existingUsers.reduce((max, u) => (u.id > max ? u.id : max), 0) + 1;
      currentMemberUser.id = nextUserId;
      existingUsers.push(currentMemberUser);
      const baseArrays = buildWorkspaceArraysPayload(wsData);
      try {
        await updateDoc(workspaceRef, {
          ...baseArrays,
          users: existingUsers.slice(0, 300),
          updatedByUid: fbUser.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `companies/${companyCode}/workspace/state`
        );
      }
    } else {
      currentMemberUser.id = existingUsers[idx].id || idx + 1;
      if (
        existingUsers[idx].role !== currentMemberUser.role ||
        existingUsers[idx].shift !== currentMemberUser.shift
      ) {
        existingUsers[idx] = {
          ...existingUsers[idx],
          ...currentMemberUser,
        };
        const baseArrays = buildWorkspaceArraysPayload(wsData);
        try {
          await updateDoc(workspaceRef, {
            ...baseArrays,
            users: existingUsers.slice(0, 300),
            updatedByUid: fbUser.uid,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.UPDATE,
            `companies/${companyCode}/workspace/state`
          );
        }
      }
    }

    return mapWorkspaceDocToPlantState(companyCode, wsData, currentMemberUser);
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
  starterSeed?: Partial<PlantStateData>
): Promise<PlantStateData> {
  const companyCode = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!companyCode) {
    return mapWorkspaceDocToPlantState('', {});
  }
  const baseState = await ensureCompanyAndMemberInFirestore({
    companyCode,
    companyName: companyNameInput || companyCode,
    selectedRole,
    selectedShift,
    starterSeed,
  });

  const fbUser = auth.currentUser;
  const email = fbUser?.email || '';
  const isSuper = isSuperAdminEmailAddress(email);

  const [announcements, updateRequests] = await Promise.all([
    fetchActiveAnnouncementsFromFirestore(companyCode),
    fetchUpdateRequestsFromFirestore(companyCode, fbUser?.uid || '', isSuper),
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
      payload?.shift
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

  let state: PlantStateData = wsSnap.exists()
    ? mapWorkspaceDocToPlantState(activeCode, wsSnap.data())
    : await ensureCompanyAndMemberInFirestore({
        companyCode: activeCode,
        companyName: activeCode,
      });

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
    state.departments.push({ id, companyCode: activeCode, ...payload });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Plant Admin',
      'Organization',
      'CREATED_DEPARTMENT',
      payload.code,
      `Created department ${payload.name}`,
      activeCode
    );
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
      const nowIso = new Date().toISOString();
      const nextHr = Math.max(0, Number(payload.operatingHours) || 0);
      mch.operatingHours = Math.round(nextHr * 10000) / 10000;
      if (mch.status === 'Running') {
        mch.lastStartedAt = nowIso;
      }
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
        'UPDATED_RUNNING_HOURS',
        mch.code,
        `Updated Total Running Hr for ${mch.name} to ${nextHr} hr`,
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
        commitMachineElapsedHours(mch, nowMs);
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
  } else if (url.startsWith('/api/machines/') && method === 'PATCH') {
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
      if (payload.healthScore !== undefined) mch.healthScore = Number(payload.healthScore) || mch.healthScore;
      if (payload.operatingHours !== undefined) {
        mch.operatingHours = Math.max(0, Number(payload.operatingHours) || 0);
        if (mch.status === 'Running') {
          mch.lastStartedAt = nowIso;
        }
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
    state.components.push({
      id,
      code: payload.code,
      name: payload.name,
      machineId: Number(payload.machineId) || 0,
      category: payload.category,
      specification: payload.specification,
      condition: payload.condition || 'Optimal',
      installedDate: payload.installedDate || new Date().toISOString().slice(0, 10),
      nameplatePartNumber: payload.nameplatePartNumber ? String(payload.nameplatePartNumber) : '',
    });
    appendWorkspaceLog(
      state,
      actorEmail,
      'Maintenance Engineer',
      'Assets',
      'ADDED_COMPONENT',
      payload.code,
      `Attached component ${payload.name}`,
      activeCode
    );
  } else if (url.startsWith('/api/components/') && method === 'PATCH') {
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
      appendWorkspaceLog(
        state,
        actorEmail,
        'Maintenance Engineer',
        'Assets',
        'UPDATED_COMPONENT',
        comp.code,
        `Updated component ${comp.name}`,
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
    state.spareParts.push({
      id,
      partNumber: payload.partNumber,
      name: payload.name,
      componentId: payload.componentId ? Number(payload.componentId) || null : null,
      machineId: payload.machineId ? Number(payload.machineId) || null : null,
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
  } else if (url.startsWith('/api/spare-parts/') && method === 'PATCH') {
    const id = Number(url.split('/').pop()) || 0;
    const sp = state.spareParts.find((p) => p.id === id);
    if (sp) {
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
        commitMachineElapsedHours(mch);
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
      'Production Supervisor',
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
      u.role = sanitizeRole(payload.role);
      u.departmentId = payload.departmentId ? Number(payload.departmentId) || null : null;
      u.shift = normalizeShiftLabel(payload.shift);
      u.rlsPolicyLevel =
        payload.rlsPolicyLevel ||
        (u.role.toLowerCase().includes('admin') ? 'FULL_RLS_SUPERUSER' : 'COMPANY_RLS_SCOPED');
      u.lastSyncedAt = new Date().toISOString();
      if (state.currentUser && state.currentUser.id === u.id) {
        state.currentUser = { ...u };
      }
      if (u.uid) {
        try {
          await updateDoc(doc(db, 'companies', activeCode, 'members', u.uid), {
            role: u.role,
            departmentId: u.departmentId,
            shift: u.shift,
            rlsPolicyLevel: u.rlsPolicyLevel,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          console.warn('Could not update member doc directly:', err);
        }
      }
      appendWorkspaceLog(
        state,
        actorEmail,
        'Plant Admin',
        'RLS Policy',
        'UPDATED_USER_RLS_ROLE',
        u.email,
        `Assigned role [${u.role}]`,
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
