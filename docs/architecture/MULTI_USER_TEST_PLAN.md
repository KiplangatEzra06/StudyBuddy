# StudyBuddy Multi-User Test Plan

**Status:** Proposed acceptance plan; Decisions A-D are approved, but no multi-user implementation or test run is authorized by this document.

Final decision reference: [P3_MU_FINAL_DECISION_RESOLUTION.md](./P3_MU_FINAL_DECISION_RESOLUTION.md).

**Date:** 2026-11-16
**Prerequisite:** Resolve remaining decisions in `MULTI_USER_ARCHITECTURE_SPEC.md`. PostgreSQL-backed records and same-profile isolation are required targets, not implemented behavior.

## 1. Safety and test environments

- Unit tests use fake/in-memory repositories and synthetic identities.
- PostgreSQL tests use only a dedicated, disposable, non-production database. Verify the target independently before running; fail closed if it matches production or the configured application database.
- Keep `TEST_DATABASE_URL` and `TEST_MIGRATION_DATABASE_URL` separate for their distinct suites. Do not silently substitute one for the other.
- Browser tests use an isolated browser profile and synthetic records. Do not copy production data or real users' browser storage.
- Migration/recovery tests operate on a separate schema/database or branch and never overwrite their source. Cleanup must target only the specifically verified temporary resource.
- Never print connection strings, passwords, session cookies, password hashes, verification/reset tokens, private study content, or full AI prompts into test output.

The existing migration integration suite has recorded 10 passing cases, including synthetic assignment-workspace owner isolation. `test/db.routes.test.js` remains unverified when `TEST_DATABASE_URL` is absent. Existing auth unit/request tests cover current single-admin login, generic credential failure, rate limiting, logout, server-derived owner IDs, and mismatched-owner rejection. These are baseline evidence, not multi-user acceptance.

## 2. Unit and service tests

### Account data and lifecycle

- Validate username/email normalization and password bounds without silent truncation.
- Enforce required fields, allowed fields, data types, and status/role enums.
- Verify account IDs and roles are generated/assigned server-side, never accepted from client payloads.
- Test lifecycle transitions: pending → active/rejected, active → suspended, suspended → active. Invalid transitions fail without partial audit writes.
- Verify only one administrator can be bootstrapped under the approved single-admin policy; a second/conflicting bootstrap fails closed and never overwrites credentials.
- Test duplicate username/email races against database constraints. A duplicate cannot change a password, role, or status.
- Verify account deletion/reapplication behavior only after the retention policy is approved.

### Passwords, sessions, and audit

- Verify bcrypt hash/compare behavior, configured work factor, and no secret-bearing logs.
- Successful login regenerates a session; pending/rejected/suspended accounts cannot obtain or retain an authenticated session.
- Changing status or session version invalidates an already-issued session on the next protected request.
- Mismatched/unknown account ID, role, or session version fails closed; client-supplied identity and role do not override the server-resolved account.
- Logout invalidates the current session; administrator revocation invalidates the targeted account's sessions without affecting others.
- Admin actions create bounded audit events; audit errors do not silently make an unauthorized or partial status change appear successful.

### Public responses and request security

- Duplicate registration, unknown account, wrong password, and non-active status do not reveal account existence through public response bodies or materially different behavior.
- Registration never authenticates the new account.
- State-changing endpoints retain the approved CSRF/content-type contract and reject missing/invalid headers.
- Registration, login, verification, reset, and AI endpoints enforce the separately approved limits. Tests document whether counters are process-local or shared.
- Responses and logs redact credentials, tokens, private materials, SQL values, and provider errors.

## 3. PostgreSQL integration tests

Run against the dedicated `TEST_DATABASE_URL` after the account schema and repository changes exist.

### Migration/bootstrap/data preservation

- Fresh migration produces the expected account, status/role constraints, owner columns/FKs/indexes, and migration ledger.
- Existing baseline adoption remains strict and does not execute the frozen initial migration.
- Legacy administrator bootstrap is idempotent and uses the existing configured credentials without writing secrets into migration files/logs.
- Preflight verifies the exact legacy administrator owner identifier and every existing assignment workspace owner value before mapping. Unexpected or multiple values stop migration.
- Backfill assigns every existing deck/card/review to the verified administrator without changing IDs, counts, review history, scheduling fields, soft-delete state, timestamps, or relationships.
- Migration rerun, injected failure, rollback, checksum mismatch, and sequencing behavior are verified. No test may truncate/reset a non-disposable database.
- No local browser record is marked migrated or deleted until export, import, counts, and representative content reconcile.

### Two-account isolation matrix

Create synthetic accounts A and B plus the migrated admin. For each resource below, test list/search, read by ID, create, update, delete, restore, export/import, aggregate/statistics, and parent-child linkage where applicable. These tests run against PostgreSQL; an absent database, skipped test, or in-memory substitute is not a pass.

- Decks, cards, review history and scheduling.
- Assignment workspaces.
- Any server-backed notes, documents, classes, assignments, quizzes, timer sessions, Tutor conversations, or generated content approved for implementation.

Required negatives:

- B cannot read/update/delete/restore/grade/export A's resource by guessing or reusing its ID.
- A card cannot be attached to B's deck; a review cannot be attached to B's card.
- A cannot infer B's data through counts, stats, pagination, duplicate-name behavior, errors, or timing-sensitive existence responses.
- Forged `owner_id`, `user_id`, `account_id`, role, or status in JSON, query, URL, imported backup, or AI references never changes authorization.
- Duplicate record names and client-supplied IDs cannot merge or replace another account's data.
- Assignment workspace reads/upserts/deletes remain owner-scoped after mapping to account IDs.

### Account administration and session revocation

- Only a database-verified active admin can list pending accounts, approve/reject, suspend/reactivate, inspect allowed metadata, or revoke sessions.
- An ordinary user cannot invoke admin operations through UI or direct HTTP requests, even with a forged session field.
- Suspension/revocation blocks existing API access and new AI requests immediately at the next protected request; other accounts remain unaffected.
- Admin audit records contain actor, target, action, result, timestamp, and bounded reason, but no password/token/content.

## 4. Browser and frontend tests

### Required same-browser-profile acceptance scenario

Run this exact sequence in one browser profile using synthetic data and the real session/API boundary:

1. Register two independent accounts, A and B.
2. Approve both accounts through the administrator workflow.
3. Log in as A.
4. Create representative server-backed workspace records: a note, document/material, deck/card/review, assignment, quiz/activity record, account preference, and Tutor conversation.
5. Log out as A.
6. Log in as B in the same browser profile.
7. Confirm A's records, Tutor history, preferences, active pointers, and private cache are absent.
8. Create representative records under B.
9. While authenticated as B, directly call APIs for A's known record IDs and attempt read, update, delete, restore, export, and parent-child operations. Confirm access is denied/not-found and no private content or existence detail leaks.
10. Log out as B and log back in as A.
11. Confirm A's records remain intact and B's records remain absent.
12. Start delayed API and AI requests as A, switch accounts before they complete, then confirm late responses/background work cannot update B's UI, cache, Tutor context, or persisted records.
13. Seed stale A cache data and test a failed sync; confirm B never sees it, no server success is reported, and A's recoverable draft remains account-bound and does not replay as B.
14. Export A's workspace, log in as B, then attempt to restore/import it and forge owner/account IDs. Confirm B cannot restore A's account workspace or legacy-admin data; if a separately approved portable-content import exists, it creates only new B-owned records and ignores client owner fields. Confirm B cannot export A's records.
15. Suspend A and revoke its sessions; verify existing A sessions cannot read data or start AI work, while B remains unaffected.
16. Repeat after reconnect/reload and verify cache hydration occurs only after the backend confirms the same immutable account ID.

The application must expose clear handling when unresolved drafts prevent safe switching. Do not silently discard unsynchronized data. Browser tests may verify normal application-level separation only; they cannot claim confidentiality against a person with unrestricted access to the same operating-system account and developer tools.

Use distinct synthetic A/B records in both an isolated profile and the required same-profile flow above.

- New registration shows pending state and does not render protected app data.
- Active login loads only the current account identity and permitted data.
- Logout/session expiry stops or aborts active AI streams, clears in-memory state, selected record pointers, and derived source indexes, and returns to authentication.
- Logging in as B after A never renders A's records through caches, IndexedDB, localStorage/sessionStorage, undo snapshots, active conversation pointers, or stale bootstrap state.
- Account-prefixed browser storage is only a cache. Legacy unscoped data is imported to PostgreSQL only after explicit original-admin identity verification; old keys/records are never claimed by the first tester to log in.
- Import/export is account-scoped, rejects or ignores ownership claims in supplied backup data, and preserves a recoverable original until verified.
- Document bytes, extracted text, note references, Tutor history, AI materials, and generated content cannot cross account boundaries.
- PostgreSQL remains authoritative for all private workspace records. Test cache namespace, session verification before hydration, account-switch cleanup, and pending-request invalidation. Do not claim strong confidentiality from browser storage against local device access.

## 5. AI and file isolation tests

- Submit A's server-backed source ID while authenticated as B; the backend rejects or returns not-found before any provider request is made.
- Submit forged owner/account fields and confirm they cannot change source resolution or persistence ownership.
- Verify AI history/materials submitted by a client are treated as request content, not trusted evidence of account ownership.
- Verify the context builder resolves each server-side source through owner-scoped queries and cannot include a different account's text.
- Verify prompts/provider requests for B contain only B-authorized material; logs and errors do not reveal source text or credentials.
- Test assignment upload validation, persistence, replacement, and deletion with owner A/B; preserve existing file size/type/signature rules and transient-byte behavior unless a separate file-storage decision is approved.
- Ensure suspended/revoked accounts cannot submit new AI requests; do not delete stored materials solely because of suspension.

## 6. Recovery, export, and rollback tests

- Use synthetic fixtures only in a dedicated non-production recovery source.
- Restore to a new isolated branch/database; verify migration version/checksum, schema constraints, representative rows, relationships, and deterministic hashes.
- Verify the restored application can authenticate with test-only credentials and perform a representative read/write check.
- Measure point-in-time recovery gap and end-to-end application RTO. Branch readiness alone is not the RTO measurement.
- Verify a logical export can be restored independently if that option is approved; test integrity, encryption/access control, retention, and failure alerting.
- Test account-scoped export and restore without importing another account's ownership fields.
- Before tester data exists, rehearse returning to the single-admin app only if it cannot expose partially migrated data. After tester data exists, verify that rollback cannot re-enable global unscoped queries.
- Record sanitized evidence only; never use production records. Current six-hour Neon history and one-business-day RTO are not proof that these tests pass.

## 7. Release acceptance gates

Do not enable multi-user access until all applicable gates pass:

1. Owner resolves identity, email/recovery, retention/deletion, admin recovery, session lifetime, file storage, recovery, and rollback choices. Approved A-D requirements are not reopened.
2. Dedicated staging schema migration and synthetic admin backfill preserve all counts/IDs/relationships.
3. Every server resource and parent relation is owner-scoped and negative A/B tests pass.
4. Browser state, imports/exports, documents, and AI context cannot cross accounts within the approved threat model.
5. Registration remains approval-gated; pending users have no authenticated access; admin endpoints are role-checked and audited.
6. Existing single-admin login and feature regression tests pass.
7. Recovery and account export/restore pass on non-production synthetic data; RPO/RTO measurements match the approved targets.
8. Staging deployment and beta onboarding receive separate explicit authorization. Production actions require another approval.

Record command, environment identity (not credentials), test totals, skips, cleanup verification, migration checksums, and unresolved failures. A skipped database/browser test is not a pass.
