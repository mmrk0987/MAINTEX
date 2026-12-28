# MAINTEX Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Tenant Isolation Invariant:** Operational records in `/companies/{companyCode}/workspace/{docId}` and `/companies/{companyCode}/members/{uid}` MUST ONLY be readable and writable by verified, `Active` members of that exact `companyCode` or the verified platform Super Admin (`mdmahfuj0987@gmail.com`).
2. **Account Suspension Invariant:** A member whose `/companies/{companyCode}/members/{uid}` document has `status == 'Suspended'` MUST immediately lose all read and write access to `/companies/{companyCode}/workspace/{docId}` and cannot self-reactivate (`status` can only be modified by Super Admin).
3. **Zero Unverified Writes Invariant:** Every write (`create`, `update`, `delete`) across all collections MUST require `request.auth != null && request.auth.token.email_verified == true`.
4. **Immutable Ownership & Timestamps Invariant:** `ownerUid`, `senderUid`, `uid`, `companyCode`, and `createdAt` MUST remain immutable after creation. `createdAt` on create and `updatedAt` on update MUST equal `request.time`.
5. **PII Protection Invariant:** Email addresses and phone numbers in `/companies/{companyCode}/members/{uid}` and `/emailBroadcasts/{broadcastId}` MUST NEVER be publicly readable or queryable by unauthenticated users or non-member tenants.
6. **Strict Schema & No Shadow Fields Invariant:** Every document creation must satisfy `keys().hasAll(...)` and `keys().hasOnly(...)`, and every update must constrain `affectedKeys().hasOnly(...)` to the specific action's allowed fields.
7. **Bounded Array Invariant:** All array fields in `/companies/{companyCode}/workspace/{docId}` and `/emailBroadcasts/{broadcastId}` MUST be strictly bounded (`size() <= MAX`) and type-checked.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Action | Expected Result |
|---|---------------|-------------|----------------------------|-----------------|
| 1 | Unauthenticated Read | `/companies/ACME/workspace/state` | `get` with `auth = null` | `PERMISSION_DENIED` |
| 2 | Unverified Email Write | `/companies/ACME` | `create` with `email_verified = false` | `PERMISSION_DENIED` |
| 3 | Cross-Tenant Read | `/companies/ACME/workspace/state` | `get` as member of `BETA` | `PERMISSION_DENIED` |
| 4 | Cross-Tenant Write | `/companies/ACME/workspace/state` | `update` as member of `BETA` | `PERMISSION_DENIED` |
| 5 | Suspended User Access | `/companies/ACME/workspace/state` | `get` / `update` when `members/{uid}.status == 'Suspended'` | `PERMISSION_DENIED` |
| 6 | Self-Reactivation / Privilege Escalation | `/companies/ACME/members/{uid}` | `update` changing `status: 'Active'` or `uid` | `PERMISSION_DENIED` |
| 7 | Shadow Field Injection | `/companies/ACME` | `create` adding `isSuperAdmin: true` | `PERMISSION_DENIED` |
| 8 | Client Timestamp Spoofing | `/updateRequests/REQ-1` | `create` with `createdAt` != `request.time` | `PERMISSION_DENIED` |
| 9 | Identity Spoofing | `/updateRequests/REQ-1` | `create` with `senderUid` != `request.auth.uid` | `PERMISSION_DENIED` |
| 10 | State Shortcutting / Terminal Tampering | `/updateRequests/REQ-1` | Non-admin `update` changing `status: 'Completed'` | `PERMISSION_DENIED` |
| 11 | ID Poisoning / Resource Exhaustion | `/companies/../../etc/passwd` or 200-char ID | `create` / `get` with invalid doc ID | `PERMISSION_DENIED` |
| 12 | PII Scraping via List Query | `/emailBroadcasts` or `/companies` | `list` as non-Super-Admin user | `PERMISSION_DENIED` |
| 13 | Department Head Self-Elevation | `/companies/ACME/members/{uid}` | Regular member `update` or section-invite `create` setting `role: 'Department Head'` | `PERMISSION_DENIED` |
| 14 | Company Invite Role Tampering | `/companies/ACME/members/{uid}` | Join via active `companyInvites` token issued for `Technician` with payload `role: 'Department Head'` | `PERMISSION_DENIED` |
| 15 | Revoked Company Invite Reuse | `/companies/ACME/members/{uid}` | Join via `companyInvites` token where `active == false` | `PERMISSION_DENIED` |
| 16 | Unauthorized Company Invite Creation / Listing | `/companies/ACME/companyInvites` | Non-admin `create` or `list` | `PERMISSION_DENIED` |

