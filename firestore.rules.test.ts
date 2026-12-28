/**
 * Phase 0 TDD Security Rules Test Suite for MAINTEX Firestore Rules
 * Verifies that all "Dirty Dozen" adversarial payloads fail with PERMISSION_DENIED.
 * Run against Firebase Emulator Suite using @firebase/rules-unit-testing.
 */
import { describe, it, beforeAll, afterAll } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';

let testEnv: RulesTestEnvironment;

const SUPER_ADMIN_EMAIL = 'mdmahfuj0987@gmail.com';
const COMPANY_A = 'ACME-PLANT';
const COMPANY_B = 'BETA-PLANT';

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'maintex-rules-test',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

describe('MAINTEX Firestore Security Rules — Dirty Dozen Audit', () => {

  it('1. Blocks unauthenticated read on workspace state', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, 'companies', COMPANY_A, 'workspace', 'state')));
  });

  it('2. Blocks unverified email writes', async () => {
    const unverifiedDb = testEnv
      .authenticatedContext('user-unverified', {
        email: 'unverified@gmail.com',
        email_verified: false,
      })
      .firestore();
    await assertFails(
      setDoc(doc(unverifiedDb, 'companies', COMPANY_A), {
        companyCode: COMPANY_A,
        companyName: 'Acme',
        plantLocation: 'Dhaka',
        ownerUid: 'user-unverified',
        plan: 'Free',
        status: 'Active',
        expiresAt: '2027-01-01',
        maxMachines: 15,
        maxUsers: 10,
        maxStoreItems: 150,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('3 & 4. Blocks cross-tenant read and write on workspace state', async () => {
    const betaUserDb = testEnv
      .authenticatedContext('beta-user', { email: 'beta@gmail.com', email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(betaUserDb, 'companies', COMPANY_A, 'workspace', 'state')));
    await assertFails(
      updateDoc(doc(betaUserDb, 'companies', COMPANY_A, 'workspace', 'state'), {
        updatedByUid: 'beta-user',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('5. Blocks suspended user from reading or writing workspace state', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'companies', COMPANY_A, 'members', 'suspended-uid'), {
        uid: 'suspended-uid',
        email: 'susp@gmail.com',
        displayName: 'Suspended User',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Maintenance Engineer',
        departmentId: 1,
        phone: '',
        shift: 'G Shift (8:00 AM - 5:00 PM)',
        rlsPolicyLevel: 'SUSPENDED_ACCOUNT',
        status: 'Suspended',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const suspDb = testEnv
      .authenticatedContext('suspended-uid', { email: 'susp@gmail.com', email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(suspDb, 'companies', COMPANY_A, 'workspace', 'state')));
  });

  it('6. Blocks suspended user from self-reactivating status', async () => {
    const suspDb = testEnv
      .authenticatedContext('suspended-uid', { email: 'susp@gmail.com', email_verified: true })
      .firestore();
    await assertFails(
      updateDoc(doc(suspDb, 'companies', COMPANY_A, 'members', 'suspended-uid'), {
        status: 'Active',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('7. Blocks shadow field injection on company creation', async () => {
    const userDb = testEnv
      .authenticatedContext('u1', { email: 'u1@gmail.com', email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(userDb, 'companies', 'SHADOW-CO'), {
        companyCode: 'SHADOW-CO',
        companyName: 'Shadow Co',
        plantLocation: 'Dhaka',
        ownerUid: 'u1',
        plan: 'Enterprise',
        status: 'Active',
        expiresAt: '2027-01-01',
        maxMachines: 250,
        maxUsers: 100,
        maxStoreItems: 2000,
        isSuperAdmin: true, // shadow field
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('8. Blocks client-spoofed timestamps on update request creation', async () => {
    const userDb = testEnv
      .authenticatedContext('u1', { email: 'u1@gmail.com', email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(userDb, 'updateRequests', 'REQ-SPOOF'), {
        id: 1,
        requestCode: 'REQ-SPOOF',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        senderUid: 'u1',
        senderEmail: 'u1@gmail.com',
        senderName: 'User 1',
        senderRole: 'Plant Admin',
        requestType: 'New Feature',
        targetModule: 'Assets',
        priority: 'Normal',
        title: 'Test',
        description: 'Test',
        status: 'Pending Review',
        superAdminReply: '',
        createdAt: '2020-01-01T00:00:00Z',
        updatedAt: '2020-01-01T00:00:00Z',
      })
    );
  });

  it('9. Blocks identity spoofing on update request creation', async () => {
    const userDb = testEnv
      .authenticatedContext('u1', { email: 'u1@gmail.com', email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(userDb, 'updateRequests', 'REQ-IMPERSONATE'), {
        id: 2,
        requestCode: 'REQ-IMPERSONATE',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        senderUid: 'victim-uid',
        senderEmail: 'victim@gmail.com',
        senderName: 'Victim',
        senderRole: 'Plant Admin',
        requestType: 'New Feature',
        targetModule: 'Assets',
        priority: 'Normal',
        title: 'Test',
        description: 'Test',
        status: 'Pending Review',
        superAdminReply: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('10. Blocks non-super-admin from approving or modifying update request status', async () => {
    const userDb = testEnv
      .authenticatedContext('u1', { email: 'u1@gmail.com', email_verified: true })
      .firestore();
    await assertFails(
      updateDoc(doc(userDb, 'updateRequests', 'REQ-1'), {
        status: 'Completed',
        superAdminReply: 'Self approved',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('11. Blocks invalid/oversized ID poisoning', async () => {
    const userDb = testEnv
      .authenticatedContext('u1', { email: 'u1@gmail.com', email_verified: true })
      .firestore();
    const hugeId = 'A'.repeat(150);
    await assertFails(getDoc(doc(userDb, 'companies', hugeId)));
  });

  it('12. Blocks non-super-admin from listing companies or email broadcasts', async () => {
    const userDb = testEnv
      .authenticatedContext('u1', { email: 'u1@gmail.com', email_verified: true })
      .firestore();
    await assertFails(getDocs(collection(userDb, 'companies')));
    await assertFails(getDocs(collection(userDb, 'emailBroadcasts')));

    const superAdminDb = testEnv
      .authenticatedContext('sa-uid', { email: SUPER_ADMIN_EMAIL, email_verified: true })
      .firestore();
    await assertSucceeds(getDocs(collection(superAdminDb, 'companies')));
  });
});

describe('Aegis CMMS Firestore Security Rules v2026-12-21-v2 — /users/{userId} Namespace', () => {
  const OWNER_UID = 'owner-uid-1';
  const OTHER_UID = 'other-uid-2';
  const NOW_ISO = '2026-12-21T10:00:00.000Z';

  const validMeta = {
    acknowledgedRulesVersion: '2026-12-21-v2',
    monthlyReportEnabled: true,
    monthlyReportEmail: 'owner@example.com',
    lastMonthlyReportMonth: '2026-11',
    lastMonthlyReportSentAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };

  const validMachine = {
    id: 'machines-1',
    code: 'BFP-4A',
    name: 'Boiler Feed Pump',
    assetType: 'Machine',
    sectionId: 1,
    manufacturer: 'KSB Pumps AG',
    modelNumber: 'CHTD 6/10',
    serialNumber: 'KSB-44019',
    criticality: 'Critical',
    status: 'Running',
    operatingHours: 14284.5,
    lastStartedAt: NOW_ISO,
    healthScore: 84,
    installedDate: '2021-04-12',
    updatedAt: NOW_ISO,
  };

  it('13. Blocks unauthenticated read and write on /users/{uid}', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, 'users', OWNER_UID, 'meta', 'workspace')));
    await assertFails(setDoc(doc(unauthDb, 'users', OWNER_UID, 'meta', 'workspace'), validMeta));
    await assertFails(getDoc(doc(unauthDb, 'users', OWNER_UID, 'machines', 'machines-1')));
    await assertFails(setDoc(doc(unauthDb, 'users', OWNER_UID, 'machines', 'machines-1'), validMachine));
  });

  it('14. Blocks unverified-email owner from reading or writing /users/{uid}', async () => {
    const unverifiedOwnerDb = testEnv
      .authenticatedContext(OWNER_UID, { email: 'owner@example.com', email_verified: false })
      .firestore();
    await assertFails(getDoc(doc(unverifiedOwnerDb, 'users', OWNER_UID, 'meta', 'workspace')));
    await assertFails(setDoc(doc(unverifiedOwnerDb, 'users', OWNER_UID, 'meta', 'workspace'), validMeta));
    await assertFails(getDoc(doc(unverifiedOwnerDb, 'users', OWNER_UID, 'machines', 'machines-1')));
    await assertFails(setDoc(doc(unverifiedOwnerDb, 'users', OWNER_UID, 'machines', 'machines-1'), validMachine));
  });

  it('15. Allows verified owner CRUD on meta/workspace, machines, purchaseHistory, and documents', async () => {
    const ownerDb = testEnv
      .authenticatedContext(OWNER_UID, { email: 'owner@example.com', email_verified: true })
      .firestore();

    await assertSucceeds(setDoc(doc(ownerDb, 'users', OWNER_UID, 'meta', 'workspace'), validMeta));
    await assertSucceeds(getDoc(doc(ownerDb, 'users', OWNER_UID, 'meta', 'workspace')));
    await assertSucceeds(
      updateDoc(doc(ownerDb, 'users', OWNER_UID, 'meta', 'workspace'), {
        acknowledgedRulesVersion: '2026-12-21-v2',
        updatedAt: '2026-12-21T11:00:00.000Z',
      })
    );

    await assertSucceeds(setDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'machines-1'), validMachine));
    await assertSucceeds(getDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'machines-1')));
    await assertSucceeds(getDocs(collection(ownerDb, 'users', OWNER_UID, 'machines')));

    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'purchaseHistory', 'po-1'), {
        id: 'po-1',
        poNumber: 'PO-2026-001',
        requisitionId: 1,
        vendorName: 'SKF Industrial',
        itemsSummary: 'Bearings',
        totalAmount: 1250.5,
        deliveryStatus: 'Ordered',
        orderDate: '2026-12-20',
        updatedAt: NOW_ISO,
      })
    );

    await assertSucceeds(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'documents', 'doc-1'), {
        id: 'doc-1',
        docCode: 'DOC-001',
        title: 'Pump Manual',
        category: 'Manual',
        machineId: 1,
        fileFormat: 'PDF',
        fileSizeKb: 512,
        version: '1.0',
        uploadedBy: 'owner@example.com',
        rlsAccessRole: 'All',
        uploadedAt: '2026-12-20',
        updatedAt: NOW_ISO,
      })
    );

    await assertSucceeds(deleteDoc(doc(ownerDb, 'users', OWNER_UID, 'documents', 'doc-1')));
  });

  it('16. Blocks cross-user read, list, write, and delete under /users/{otherUid}', async () => {
    const otherDb = testEnv
      .authenticatedContext(OTHER_UID, { email: 'other@example.com', email_verified: true })
      .firestore();

    await assertFails(getDoc(doc(otherDb, 'users', OWNER_UID, 'meta', 'workspace')));
    await assertFails(setDoc(doc(otherDb, 'users', OWNER_UID, 'meta', 'workspace'), validMeta));
    await assertFails(getDoc(doc(otherDb, 'users', OWNER_UID, 'machines', 'machines-1')));
    await assertFails(getDocs(collection(otherDb, 'users', OWNER_UID, 'machines')));
    await assertFails(setDoc(doc(otherDb, 'users', OWNER_UID, 'machines', 'machines-1'), validMachine));
    await assertFails(deleteDoc(doc(otherDb, 'users', OWNER_UID, 'machines', 'machines-1')));
  });

  it('17. Blocks shadow field injection and unknown collections', async () => {
    const ownerDb = testEnv
      .authenticatedContext(OWNER_UID, { email: 'owner@example.com', email_verified: true })
      .firestore();

    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'machines-shadow'), {
        ...validMachine,
        id: 'machines-shadow',
        isAdmin: true,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'meta', 'workspace'), {
        ...validMeta,
        role: 'superadmin',
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'secretFlags', 'f1'), {
        id: 'f1',
        updatedAt: NOW_ISO,
      })
    );
  });

  it('18. Blocks invalid date regex, month regex, negative bounds, and mismatched/oversized IDs', async () => {
    const ownerDb = testEnv
      .authenticatedContext(OWNER_UID, { email: 'owner@example.com', email_verified: true })
      .firestore();

    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'm-bad-date'), {
        ...validMachine,
        id: 'm-bad-date',
        installedDate: '2026/12/21',
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'purchaseHistory', 'po-bad-date'), {
        id: 'po-bad-date',
        totalAmount: 100,
        orderDate: '21-12-2026',
        updatedAt: NOW_ISO,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'documents', 'doc-bad-date'), {
        id: 'doc-bad-date',
        uploadedAt: 'not-a-date',
        updatedAt: NOW_ISO,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'meta', 'workspace'), {
        ...validMeta,
        lastMonthlyReportMonth: '12-2026',
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'm-neg-hours'), {
        ...validMachine,
        id: 'm-neg-hours',
        operatingHours: -5,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'spareParts', 'sp-neg-cost'), {
        id: 'sp-neg-cost',
        unitCost: -10,
        updatedAt: NOW_ISO,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'purchaseHistory', 'po-neg-amt'), {
        id: 'po-neg-amt',
        totalAmount: -1,
        updatedAt: NOW_ISO,
      })
    );
    const hugeId = 'A'.repeat(150);
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', hugeId), {
        ...validMachine,
        id: hugeId,
      })
    );
    await assertFails(
      setDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'm-mismatch'), {
        ...validMachine,
        id: 'other-id',
      })
    );
    await assertFails(
      updateDoc(doc(ownerDb, 'users', OWNER_UID, 'machines', 'machines-1'), {
        id: 'machines-renamed',
        updatedAt: '2026-12-21T12:00:00.000Z',
      })
    );
  });

  it('19. Enforces Department Head as admin role (blocks self-elevation, allows Plant Admin assignment)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'companies', COMPANY_A), {
        companyCode: COMPANY_A,
        companyName: 'Acme',
        plantLocation: 'Dhaka',
        ownerUid: 'plant-owner-uid',
        plan: 'Pro',
        status: 'Active',
        expiresAt: '2027-12-31',
        maxMachines: 100,
        maxUsers: 50,
        maxStoreItems: 500,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(adminDb, 'companies', COMPANY_A, 'members', 'plant-owner-uid'), {
        uid: 'plant-owner-uid',
        email: 'owner@acme.com',
        displayName: 'Plant Owner',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Plant Manager',
        phone: '',
        shift: 'General',
        rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(adminDb, 'companies', COMPANY_A, 'members', 'tech-uid'), {
        uid: 'tech-uid',
        email: 'tech@acme.com',
        displayName: 'Tech User',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Technician',
        assignedSectionIds: [1],
        phone: '',
        shift: 'A',
        rlsPolicyLevel: 'COMPANY_RLS_SCOPED',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const techDb = testEnv
      .authenticatedContext('tech-uid', { email: 'tech@acme.com', email_verified: true })
      .firestore();
    await assertFails(
      updateDoc(doc(techDb, 'companies', COMPANY_A, 'members', 'tech-uid'), {
        role: 'Department Head',
        updatedAt: serverTimestamp(),
      })
    );

    const ownerDb = testEnv
      .authenticatedContext('plant-owner-uid', { email: 'owner@acme.com', email_verified: true })
      .firestore();
    await assertSucceeds(
      updateDoc(doc(ownerDb, 'companies', COMPANY_A, 'members', 'tech-uid'), {
        role: 'Department Head',
        rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
        updatedAt: serverTimestamp(),
      })
    );

    // Promoted Department Head can now create section invites (admin privilege)
    await assertFails(
      setDoc(doc(techDb, 'companies', COMPANY_A, 'sectionInvites', 'inv-dpt'), {
        token: 'inv-dpt',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        sectionId: 1,
        sectionCode: 'SEC-01',
        sectionName: 'Turbine Hall',
        defaultRole: 'Department Head',
        createdByUid: 'tech-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(techDb, 'companies', COMPANY_A, 'sectionInvites', 'inv-tech'), {
        token: 'inv-tech',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        sectionId: 1,
        sectionCode: 'SEC-01',
        sectionName: 'Turbine Hall',
        defaultRole: 'Technician',
        createdByUid: 'tech-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('20. Enforces company-wide invite role binding, admin-only management, and revocation', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'companies', COMPANY_A), {
        companyCode: COMPANY_A,
        companyName: 'Acme',
        plantLocation: 'Dhaka',
        ownerUid: 'plant-owner-uid',
        plan: 'Pro',
        status: 'Active',
        expiresAt: '2027-12-31',
        maxMachines: 100,
        maxUsers: 50,
        maxStoreItems: 500,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(adminDb, 'companies', COMPANY_A, 'members', 'dept-head-uid'), {
        uid: 'dept-head-uid',
        email: 'dh@acme.com',
        displayName: 'Dept Head',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Department Head',
        phone: '',
        shift: 'General',
        rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(adminDb, 'companies', COMPANY_A, 'members', 'regular-uid'), {
        uid: 'regular-uid',
        email: 'reg@acme.com',
        displayName: 'Regular Tech',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Technician',
        phone: '',
        shift: 'A',
        rlsPolicyLevel: 'COMPANY_RLS_SCOPED',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const deptHeadDb = testEnv
      .authenticatedContext('dept-head-uid', { email: 'dh@acme.com', email_verified: true })
      .firestore();
    const regularDb = testEnv
      .authenticatedContext('regular-uid', { email: 'reg@acme.com', email_verified: true })
      .firestore();
    const joinerDb = testEnv
      .authenticatedContext('new-dh-uid', { email: 'newdh@acme.com', email_verified: true })
      .firestore();
    const hackerDb = testEnv
      .authenticatedContext('hacker-uid', { email: 'hacker@acme.com', email_verified: true })
      .firestore();

    // Non-admin cannot create or list company invites
    await assertFails(
      setDoc(doc(regularDb, 'companies', COMPANY_A, 'companyInvites', 'co_illegal'), {
        token: 'co_illegal',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        defaultRole: 'Department Head',
        createdByUid: 'regular-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(getDocs(collection(regularDb, 'companies', COMPANY_A, 'companyInvites')));

    // Department Head can create reusable company-wide invites for any role (incl. Department Head)
    await assertSucceeds(
      setDoc(doc(deptHeadDb, 'companies', COMPANY_A, 'companyInvites', 'co_dh_invite'), {
        token: 'co_dh_invite',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        defaultRole: 'Department Head',
        createdByUid: 'dept-head-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(deptHeadDb, 'companies', COMPANY_A, 'companyInvites', 'co_tech_invite'), {
        token: 'co_tech_invite',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        defaultRole: 'Technician',
        createdByUid: 'dept-head-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDocs(collection(deptHeadDb, 'companies', COMPANY_A, 'companyInvites')));

    // Joiner using Department Head invite gets Department Head role cleanly (no section lock)
    await assertSucceeds(
      setDoc(doc(joinerDb, 'companies', COMPANY_A, 'members', 'new-dh-uid'), {
        uid: 'new-dh-uid',
        email: 'newdh@acme.com',
        displayName: 'New Dept Head',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Department Head',
        inviteToken: 'co_dh_invite',
        phone: '',
        shift: 'General',
        rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Tampering role using a Technician company invite MUST fail
    await assertFails(
      setDoc(doc(hackerDb, 'companies', COMPANY_A, 'members', 'hacker-uid'), {
        uid: 'hacker-uid',
        email: 'hacker@acme.com',
        displayName: 'Hacker',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Department Head',
        inviteToken: 'co_tech_invite',
        phone: '',
        shift: 'General',
        rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Revoking Department Head invite blocks future joins
    await assertSucceeds(
      updateDoc(doc(deptHeadDb, 'companies', COMPANY_A, 'companyInvites', 'co_dh_invite'), {
        active: false,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(hackerDb, 'companies', COMPANY_A, 'members', 'hacker-uid'), {
        uid: 'hacker-uid',
        email: 'hacker@acme.com',
        displayName: 'Hacker',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Department Head',
        inviteToken: 'co_dh_invite',
        phone: '',
        shift: 'General',
        rlsPolicyLevel: 'FULL_RLS_SUPERUSER',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Verified Super Admin can create/list/revoke company invites even without company membership
    const saDb = testEnv
      .authenticatedContext('sa-uid', { email: 'mdmahfuj0987@gmail.com', email_verified: true })
      .firestore();
    await assertSucceeds(
      setDoc(doc(saDb, 'companies', COMPANY_A, 'companyInvites', 'co_sa_invite'), {
        token: 'co_sa_invite',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        defaultRole: 'Department Head',
        createdByUid: 'sa-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDocs(collection(saDb, 'companies', COMPANY_A, 'companyInvites')));
    await assertSucceeds(
      updateDoc(doc(saDb, 'companies', COMPANY_A, 'companyInvites', 'co_sa_invite'), {
        active: false,
        updatedAt: serverTimestamp(),
      })
    );

    // Unverified spoofed Super Admin email MUST fail
    const spoofDb = testEnv
      .authenticatedContext('spoof-uid', { email: 'mdmahfuj0987@gmail.com', email_verified: false })
      .firestore();
    await assertFails(
      setDoc(doc(spoofDb, 'companies', COMPANY_A, 'companyInvites', 'co_spoof_invite'), {
        token: 'co_spoof_invite',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        defaultRole: 'Department Head',
        createdByUid: 'spoof-uid',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('Aegis CMMS Firestore Security Rules v2026-12-27-v8 — Energy Readings & Settings', () => {
  it('21. Allows Super Admin and Active Section-Scoped Member to list, create, and update energyReadings & energySettings', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'companies', COMPANY_A), {
        companyCode: COMPANY_A,
        companyName: 'Acme',
        plantLocation: 'Dhaka',
        ownerUid: 'plant-owner-uid',
        plan: 'Pro',
        status: 'Active',
        expiresAt: '2027-12-31',
        maxMachines: 100,
        maxUsers: 50,
        maxStoreItems: 500,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(adminDb, 'companies', COMPANY_A, 'members', 'sec1-op'), {
        uid: 'sec1-op',
        email: 'op1@acme.com',
        displayName: 'Sec 1 Operator',
        companyCode: COMPANY_A,
        companyName: 'Acme',
        role: 'Operator',
        assignedSectionIds: [1],
        phone: '',
        shift: 'A',
        rlsPolicyLevel: 'COMPANY_RLS_SCOPED',
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const saDb = testEnv
      .authenticatedContext('sa-uid', { email: SUPER_ADMIN_EMAIL, email_verified: true })
      .firestore();
    const opDb = testEnv
      .authenticatedContext('sec1-op', { email: 'op1@acme.com', email_verified: true })
      .firestore();
    const outsiderDb = testEnv
      .authenticatedContext('outsider-uid', { email: 'outsider@beta.com', email_verified: true })
      .firestore();

    // Super Admin can list empty collections and create settings/readings
    await assertSucceeds(getDocs(collection(saDb, 'companies', COMPANY_A, 'energySettings')));
    await assertSucceeds(getDocs(collection(saDb, 'companies', COMPANY_A, 'energyReadings')));

    await assertSucceeds(
      setDoc(doc(saDb, 'companies', COMPANY_A, 'energySettings', 'plant'), {
        id: 'plant',
        companyCode: COMPANY_A,
        scopeKey: 'plant',
        greeting: 'DGM Sir',
        unitLabel: '04',
        includeBoldMarkers: true,
        plantGrouping: 'grouped',
        labelOverrides: { '1': 'Generator-1' },
        updatedByUid: 'sa-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Section 1 active operator can list & write Section 1 readings, but NOT Section 2
    await assertSucceeds(getDocs(collection(opDb, 'companies', COMPANY_A, 'energyReadings')));
    await assertSucceeds(
      setDoc(doc(opDb, 'companies', COMPANY_A, 'energyReadings', '1_2026-12-26'), {
        id: '1_2026-12-26',
        companyCode: COMPANY_A,
        machineId: 1,
        sectionId: 1,
        reportDate: '2026-12-26',
        readingDate: '2026-12-27',
        closingMwhText: '1271.075',
        closingKwh: 1271075,
        openingKwh: 1250375,
        deltaKwh: 20700,
        entryKind: 'daily',
        preResetFinalKwh: null,
        newMeterStartKwh: null,
        notes: 'Verified at 6:00 AM',
        enteredByUid: 'sec1-op',
        enteredByEmail: 'op1@acme.com',
        enteredByName: 'Sec 1 Operator',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await assertFails(
      setDoc(doc(opDb, 'companies', COMPANY_A, 'energyReadings', '2_2026-12-26'), {
        id: '2_2026-12-26',
        companyCode: COMPANY_A,
        machineId: 2,
        sectionId: 2,
        reportDate: '2026-12-26',
        readingDate: '2026-12-27',
        closingMwhText: '500',
        closingKwh: 500000,
        openingKwh: null,
        deltaKwh: null,
        entryKind: 'baseline',
        preResetFinalKwh: null,
        newMeterStartKwh: null,
        notes: '',
        enteredByUid: 'sec1-op',
        enteredByEmail: 'op1@acme.com',
        enteredByName: 'Sec 1 Operator',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Outsider cannot read, list, or write energySettings or energyReadings
    await assertFails(getDocs(collection(outsiderDb, 'companies', COMPANY_A, 'energySettings')));
    await assertFails(getDocs(collection(outsiderDb, 'companies', COMPANY_A, 'energyReadings')));
    await assertFails(getDoc(doc(outsiderDb, 'companies', COMPANY_A, 'energyReadings', '1_2026-12-26')));

    // Negative kWh / non-numeric MWh text rejected
    await assertFails(
      setDoc(doc(opDb, 'companies', COMPANY_A, 'energyReadings', '3_2026-12-26'), {
        id: '3_2026-12-26',
        companyCode: COMPANY_A,
        machineId: 3,
        sectionId: 1,
        reportDate: '2026-12-26',
        readingDate: '2026-12-27',
        closingMwhText: '-10.5',
        closingKwh: -10500,
        openingKwh: null,
        deltaKwh: null,
        entryKind: 'baseline',
        preResetFinalKwh: null,
        newMeterStartKwh: null,
        notes: '',
        enteredByUid: 'sec1-op',
        enteredByEmail: 'op1@acme.com',
        enteredByName: 'Sec 1 Operator',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });
});
