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
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';

let testEnv: RulesTestEnvironment;

const SUPER_ADMIN_EMAIL = 'mdmahfuj0987@gmail.com';
const COMPANY_A = 'ACME-PLANT';
const COMPANY_B = 'BETA-PLANT';

describe('MAINTEX Firestore Security Rules — Dirty Dozen Audit', () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: 'maintex-rules-test',
      firestore: {
        rules: fs.readFileSync('firestore.rules', 'utf8'),
      },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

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
