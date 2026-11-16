# P3-MU Final Decision Resolution

**Status:** Final design proposal for project-owner approval. Binding decisions A-D are approved; recommended defaults below are not approved until explicitly accepted. No implementation or deployment is authorized by this document.
**Date:** 2026-11-16
**Scope:** Closed-beta multi-user design and staged implementation entry criteria. Production data, configuration, and deployment remain out of scope.

## 1. Executive summary

Decisions A-D establish the non-negotiable target: a server-authoritative private workspace, same-browser-profile account isolation, approval-gated accounts, and an isolated staging beta for the administrator plus approximately 3-4 testers. They do not resolve identity details, recovery, session policy, file provider, retention, or post-Phase-1 recovery requirements.

The current application is still single-admin. Decks/cards/reviews are global PostgreSQL rows; assignment-workspace ownership is derived from the configured admin but existing row mappings have not been verified; most other workspace records are origin-wide browser data; Tutor sources/history are client-submitted. No independent logical-backup workflow or populated application restore has been verified. Therefore, implementation readiness is **blocked** until the owner approves the remaining decisions and staging entry criteria are met.

This is the single approval reference for P3-MU. Detailed current-state evidence and test cases remain in the [architecture specification](./MULTI_USER_ARCHITECTURE_SPEC.md), [migration plan](./MULTI_USER_MIGRATION_PLAN.md), [test plan](./MULTI_USER_TEST_PLAN.md), [security review](./MULTI_USER_SECURITY_REVIEW.md), and [Phase 0 review response](./PHASE_0_REVIEW_RESPONSE.md).

## 2. Binding approved decisions

| Decision | Approved requirement | Implementation status |
|---|---|---|
| **A. Server-backed workspace** | Backend/PostgreSQL are authoritative for all private user records. Browser storage is limited to account-scoped caches and drafts. Every private operation enforces ownership server-side. | Approved target; not implemented for multi-user access. |
| **B. Same-profile account isolation** | Stable immutable account IDs; identity derived from the authenticated server session; client owner IDs never authorize; account switching isolates cache, in-memory state, pending requests, and background operations. | Approved target; current browser state is not account-scoped. |
| **C. Account lifecycle** | Public registration is allowed but creates `pending` accounts; only administrator-approved `active` accounts authenticate; `rejected` and `suspended` accounts cannot access protected functionality. | Approved target; current app has no account table or registration lifecycle. |
| **D. Beta scope** | Initially the administrator and approximately 3-4 testers, using an isolated staging deployment and separate Neon test database. Production requires separate release approval. | Approved scope; staging deployment isolation has not been verified. |

These decisions supersede prior alternatives that treated private browser-local ownership or a constrained separate-profile beta as open choices. They do not approve any database mutation, provider purchase, implementation, or deployment.

## 3. Verified evidence and status vocabulary

- **Existing behavior:** One environment-configured administrator; no account table, registration, recovery flow, or database-verified account role/status. Decks/cards/reviews have no owner. Assignment workspace has an owner key, but existing values are unverified. Browser persistence is origin-wide. AI history/materials/references may be client-submitted.
- **Recovery evidence:** The `studybuddy-test` Neon project was observed on the Free plan with a six-hour history window (`21600` seconds) on 2026-11-14, with no scheduled snapshot schedule recorded. A manual restore became branch-ready in about 108 seconds, but the restored database contained no application schema or records. Temporary restore resources were scheduled to expire. This was not a populated application recovery test, production check, or RTO measurement. The test-project setting was not re-verified on 2026-11-16.
- **Backup gap:** No recurring logical backup or independent backup-storage workflow was found in the repository. Browser JSON export is not a PostgreSQL recovery backup. No object-storage provider is configured.
- **Targets versus approvals:** The 24-hour RPO was provisional, not approved. The six-hour Neon history window was accepted for Phase 1 only; it is not an approved multi-user recovery guarantee. A one-business-day RTO is an unverified target, not a guarantee.
- **Testing gate:** Earlier route-test runs skipped PostgreSQL coverage when `TEST_DATABASE_URL` was absent. A skipped database test is not a pass and cannot authorize staging beta access.

## 4. Decision register

Each recommendation is pending owner approval. Cost figures are not estimated where no provider, workload, or current pricing evidence exists.

### A. Identity and registration

**A1. Login identifier**

- **Current position:** The legacy administrator logs in by configured username; no independent account identity exists.
- **Options:** Username-only is simple but requires a separate recovery channel; email-only ties identity to delivery and email changes; username plus verified email accepted as either login identifier supports continuity and recovery but increases normalization/support work.
- **Recommendation:** Require a unique username and email for tester accounts; permit login by username or verified email. Keep the legacy administrator username as a bootstrap alias until cutover is verified.
- **Consequences/security/migration:** Generate an immutable account ID server-side and never derive authorization from username/email. Resolve identity from the session on every protected request. Preflight normalized collisions before migrating any existing identity.
- **Cost/dependency:** No identity provider is needed. Verified email requires an approved delivery provider and its operating cost.
- **Exact approval required:** Approve username-plus-email registration, either-field login, and the legacy-admin alias/cutover rule; approve the email delivery provider separately.

**A2. Normalization and uniqueness**

- **Current position:** No account normalization or uniqueness policy exists.
- **Options:** Case-sensitive identifiers preserve distinctions but create confusing duplicates; case-insensitive normalization is predictable but can collide with legacy spellings.
- **Recommendation:** Restrict usernames to 3-32 ASCII letters, digits, dot, underscore, or hyphen; trim and lowercase for uniqueness while preserving display spelling. Trim and lowercase email for comparison, preserve the entered display form, and enforce database uniqueness. Validate email syntax and maximum length without silently rewriting unsupported addresses.
- **Consequences/security/migration:** Database unique constraints are authoritative; application pre-checks alone are race-prone. Stop and request manual resolution of any collision; never merge accounts or records automatically.
- **Cost/dependency:** No paid service; validation and migration tests are required.
- **Exact approval required:** Approve these allowed characters, length bounds, case-folding rules, and collision handling.

**A3. Verification, validation, and duplicates**

- **Current position:** No email verification or public registration exists. Decision C requires registration to create pending accounts only.
- **Options:** Admin approval without email verification is simpler but risks approving an address the applicant does not control; verified email before approval adds delivery and support dependencies.
- **Recommendation:** Create a `pending` record on valid registration. Require verified email before an administrator can activate a tester. Registration never creates a session. Return a generic accepted response for new and duplicate submissions; enforce uniqueness in PostgreSQL. Proposed bounds: username as in A2, valid email up to 254 characters, password at least 12 characters and at most 72 UTF-8 bytes for bcrypt compatibility; reject overlong values rather than truncate. Allowlist all fields and rate-limit registration.
- **Consequences/security/migration:** Pending/rejected/suspended accounts cannot authenticate. Never accept role/status/account/owner IDs from clients. Do not reveal whether an account exists in public login or registration responses.
- **Cost/dependency:** Email delivery provider required if verification is mandatory; no provider is selected.
- **Exact approval required:** Approve mandatory email verification, the proposed field/password bounds, generic duplicate behavior, and initial registration throttling values after staging tests.

### B. Password recovery

- **Current position:** No reset, email sender, or independent-account recovery path exists.
- **Options:** Email reset is self-service but depends on verified email and a provider; administrator-issued reset supports a small beta but increases administrator risk; no recovery avoids provider cost but risks permanent lockout.
- **Recommendation:** Use a one-use, cryptographically random reset token, persist only its hash, expire it after 30 minutes, consume atomically, and increment the account session version after reset. Return generic responses and rate-limit by IP and account; proposed starting limit is three reset requests per account per hour, tuned in staging. Administrator-assisted recovery issues the same short-lived reset flow and never reveals or sets a user's plaintext password. For administrator lockout, use an owner-controlled, documented break-glass process with identity verification, session revocation, and an audit event.
- **Consequences/security/migration:** Add token hash/expiry/consumption storage only if approved. Revoke existing sessions after password reset. Do not log tokens or accept reset claims from browser storage. A failed delivery must not imply a successful reset.
- **Cost/dependency:** Verified-email delivery requires a provider and may have per-message/service cost. Exact pricing is unknown. Admin break-glass requires an operator with access to staging account/deployment controls.
- **Exact approval required:** Approve email reset, 30-minute single-use tokens, proposed throttles, administrator-mediated fallback, and the administrator break-glass authority/procedure; select the delivery provider separately.

### C. Sessions and administrator security

- **Current position:** Cookie is HttpOnly, SameSite=Lax, Secure in production, rolling, with a 30-day max age. Login has an existing IP-based limit. There is no account session-version check, multi-user revocation, or MFA.
- **Options:** Retain 30 days for convenience; shorter idle/absolute limits reduce exposure on shared devices but require more logins. TOTP is broadly compatible; WebAuthn is stronger phishing resistance but adds implementation/dependency and recovery complexity.
- **Recommendation:** Use an 8-hour idle timeout and 7-day absolute lifetime for the closed beta, subject to usability testing. On each protected request, resolve the session's immutable account ID, current status, role, and `session_version` from PostgreSQL. Increment version on suspension, password reset, and revoke-all; reject stale sessions. Require administrator TOTP before tester onboarding, with hashed one-use recovery codes and step-up for approval/suspension/revocation. Retain the existing cookie flags.
- **Consequences/security/migration:** Invalidate legacy sessions at cutover and require admin re-login. Suspension blocks the next protected request and active AI jobs must revalidate before persistence. Avoid storing an authoritative role in the client or relying on a client-supplied account ID.
- **Cost/dependency:** TOTP need not require a separate service, but secure secret storage and recovery procedures are required. WebAuthn may require a reviewed dependency; none is approved.
- **Exact approval required:** Approve 8-hour idle/7-day absolute lifetime, version-check/revocation behavior, TOTP requirement and step-up scope, recovery-code handling, and administrator break-glass process.

### D. Document storage

- **Current position:** Browser IndexedDB stores academic document bytes/extracted text; assignment uploads are transient while assignment metadata/text is stored in PostgreSQL. Existing limits include 10 MiB per file and 2,000,000 extracted characters. No server file provider is configured.
- **Options:** PostgreSQL `bytea` reuses Neon ownership and backup boundaries and avoids a new vendor, but increases database/WAL/restore size and couples file recovery to database recovery. Private object storage scales files separately and supports private object access, but adds provider/IAM, deletion reconciliation, independent backup, and cost. Render persistent disks are instance-bound and constrain scaling/deploys; not recommended.
- **Recommendation:** Use provider-neutral private object storage for original bytes and PostgreSQL for owner-scoped metadata/extracted text, if the owner approves a provider. Recommended initial limits (not existing policy): 10 MiB per file and 100 MiB per account; confirm with synthetic upload/restore tests. If no external provider is approved for the small beta, use PostgreSQL `bytea` only after measuring database growth and restore duration.
- **Consequences/security/migration:** Authorize object access by owner-scoped metadata before streaming or issuing short-lived signed URLs; use opaque server-generated keys, private access, and checksums. Deletion must cover metadata, bytes, extracted text, caches and backups; orphan cleanup must be retryable. A Neon database restore does not restore independently stored object bytes; test paired database/object recovery.
- **Cost/dependency:** Object storage is a new external service with storage, request, egress, and backup charges. No provider or rate is selected/verified. `bytea` uses the existing Neon service but increases its storage/backup footprint; exact marginal cost is unknown. Render disk requires a paid service/disk and has single-instance/zero-downtime constraints; exact price was not verified.
- **Exact approval required:** Choose private object storage or `bytea`; approve provider if applicable, 10 MiB/file and 100 MiB/account proposed caps, MIME policy, deletion/retention, signed URL/API access approach, and backup consistency requirements.

### E. Account lifecycle and data retention

- **Current position:** No independent accounts, rejection/reapplication, deletion, user export, or account audit retention policy exists. Decision C establishes pending/active/rejected/suspended access semantics.
- **Options:** Immediate deletion minimizes retained data but may impair recovery and audit; indefinite suspension preserves data but increases privacy/storage risk; bounded retention balances appeals and minimization.
- **Recommendation:** Suspension immediately revokes access but does not delete learning records. Review suspended accounts after 90 days; do not automatically erase them. Rejected applicants have no workspace; retain minimal account/decision metadata for 30 days, then erase or keep only an owner-approved anti-abuse tombstone. Reapplication is a new pending application requiring manual approval and never inherits prior account data. On active-account deletion, immediately revoke sessions, offer an owner-scoped export, then erase account-owned database rows and file objects within 30 days after confirmation. Retain only minimized audit events for a proposed one year; expire backup copies under a proposed 30-day backup retention, and replay deletion tombstones after restore.
- **Consequences/security/migration:** Define explicit deletion order and retries across PostgreSQL, object storage, caches, exports, and backups. Do not cascade account deletion until policy is approved and integration-tested. Exports must be owner-scoped; account workspace restores cannot be used to claim another account's records.
- **Cost/dependency:** Retention affects database/object/backup storage. Legal/privacy requirements and provider backup lifecycle may impose different durations; no external service is selected here.
- **Exact approval required:** Approve or replace the 90-day suspension review, 30-day rejected-account metadata, new-pending reapplication, 30-day deletion window, one-year minimized audit retention, backup retention, and export/deletion behavior after legal/privacy review.

### F. Recovery requirements

- **Current position:** Six-hour Neon history was observed on the designated Free test project on 2026-11-14 and accepted for Phase 1. No scheduled snapshots were recorded. The restore to an empty database took about 108 seconds to branch-ready but did not verify schema, records, or application service. Current production recovery settings are unknown. No recurring logical or independent backups were found.
- **Options:** Neon PITR/history alone has low operational overhead but a bounded history window and no verified application recovery; logical dumps improve portability but require scheduled jobs, independent storage, monitoring, encryption and restore practice; a hybrid uses both but adds cost/operations.
- **Recommendation:** Retain six hours as the proposed maximum beta data-loss target, not a guarantee, and do not claim it is sufficient based on the empty restore. Before beta, add an encrypted logical backup to separately controlled storage at least every six hours, retaining 30 days, alongside Neon history; verify automated success/failure alerting and perform a populated isolated restore. If owner declines independent backup cost, beta remains blocked until the six-hour-only option is explicitly accepted after a successful restore drill and the delayed-incident risk is accepted.
- **Consequences/security/migration:** Back up database and object files consistently; test migration ledger, ownership constraints, representative synthetic records, auth, and an application read/write check. Restore into a new isolated target, never over the source. Keep credentials out of logs and separate backup access from app runtime access.
- **Cost/dependency:** Independent storage and a scheduled runner are additional infrastructure; cost depends on data volume, cadence, retention, requests and egress and is not currently estimable. No provider or paid plan is approved.
- **Exact approval required:** Approve beta RPO (recommend <=6 hours), whether independent backups are mandatory, backup cadence/retention/storage boundary and operator responsibility. Do not treat 24-hour RPO as approved. Approve an RTO only after a populated end-to-end drill; one business day remains an unverified target, not a guarantee.

### G. Migration and rollback

- **Current position:** Existing global decks/cards/reviews have no owner; assignment owner rows have not been verified. Browser data cannot be enumerated by the server, and actual legacy admin data has not been inspected for this resolution. The old application uses global queries and cannot safely serve tester-owned rows.
- **Options:** Import legacy data before account support; defer real legacy data until a separate production migration; attempt to return to old code after beta (unsafe once tester rows exist); or keep owner-aware code and fix forward/export.
- **Recommendation:** In the authorized staging stage, use synthetic legacy records only. Create the staging admin account, verify owner mapping, migrate global server fixtures, and test the browser importer with synthetic exports. Do not copy real production/browser data into staging. Any actual legacy administrator data import requires a separate, explicitly authorized production data-migration plan and verified backup.
- **Consequences/security/migration:** For an eventual authorized import, preflight schema/IDs/counts and distinct assignment owners; export source data untouched; use an authenticated admin-only idempotent importer with a migration-run ID, checkpoints, per-record source mapping, and conflict quarantine. A completed marker is written only after counts/relationships/hashes reconcile. Interrupted imports resume by run ID; conflicting records are not overwritten or silently merged.
- **Rollback:** Before any tester-owned row or tester access, disable registration and return to the single-admin app only if additive schema/data and all imported test data are safely reconciled and no global query can expose records. After a tester-owned row exists, reverting to old global-query code is prohibited. Disable registration, keep owner-aware code read-only or fix forward, and use per-account export/restore; do not drop owner constraints or erase tester data as rollback.
- **Cost/dependency:** No new service is required for the migration design. Staging database and app resources may incur provider cost; quantify and approve before provisioning.
- **Exact approval required:** Approve staging-only synthetic implementation, real legacy-data import as a separate production decision, the migration run/checkpoint/conflict policy, the pre-tester rollback gate, and the no-old-code rollback boundary after tester data exists.

## 5. Remaining approval checklist

The owner must explicitly approve or replace each recommendation before implementation begins:

- [ ] A1-A3: username/email login, normalization, verification requirement, validation bounds, and duplicate handling.
- [ ] B: password reset, delivery provider, token/abuse limits, administrator-assisted recovery, and break-glass procedure.
- [ ] C: idle/absolute session lifetime, session-version revocation, admin TOTP/step-up, and account-recovery process.
- [ ] D: file storage approach/provider, file/account quotas, access mechanism, deletion/retention and paired backup requirements.
- [ ] E: rejected/suspended/deleted account retention, reapplication, user export, audit retention and backup expiry.
- [ ] F: beta RPO and independent backup decision/cadence/retention/operator; populated restore drill and measured RTO.
- [ ] G: staging synthetic-data import process, separate authorization for any real legacy data, and rollback boundaries.
- [ ] Confirm staging app and Neon test database are isolated from production, and approve staging provisioning/cost.

An approval should identify the selected option and any changed values. Until recorded, these are **Recommended, awaiting approval**, not approved policy.

## 6. Implementation entry criteria

Do not start implementation until all conditions hold:

1. The owner has accepted or replaced every item in Section 5; no identity, recovery, storage, lifecycle, backup, or rollback gate is ambiguous.
2. The staging application and separate Neon test database are provisioned/verified as non-production; connection targets are checked without printing credentials. Production remains inaccessible and untouched.
3. Synthetic-data schema, ownership backfill, account bootstrap, browser import, restore and rollback rehearsals are repeatable. No production records are copied into staging.
4. PostgreSQL integration tests run against the dedicated database and pass without skips; migration failure/restart tests and same-profile A/B tests pass. A skipped database test is a blocker, not a pass.
5. Backup and restore includes representative schema, ownership, application records and (if selected) original document bytes; application authentication/read/write is verified after restore.
6. Every private repository/API/import/export/AI source resolution enforces session-derived ownership; no global deck/card/review query remains on an account-enabled path.
7. Account cache hydration is gated on server identity; logout/switch clears prior active/private state and pending work cannot update or mutate another account.
8. The implementation and migration changes receive a separate explicit authorization limited to staging. This document itself authorizes documentation resolution only.

## 7. Proposed implementation sequence

1. **Owner decision gate:** record approvals from Section 5 and select any required email, object-storage, and independent-backup providers/costs.
2. **Isolated staging gate:** verify deployment/database separation, backup access, migration URLs, and synthetic-only data policy.
3. **Account/schema foundation:** implement account/status/session-version/audit tables and owner relationships; test migration adoption and legacy-admin mapping with synthetic fixtures.
4. **Ownership services/APIs:** scope decks/cards/reviews, assignment workspaces, and new private domains; enforce same-owner parent FKs and cross-account negatives.
5. **Lifecycle/security:** implement pending registration, verified/approved activation, login, reset, admin controls, session revocation, and rate limits.
6. **Workspace/files/import:** implement selected file storage, owner-authorized APIs, server-side AI context, and admin-only idempotent synthetic legacy import.
7. **Browser isolation:** account-scoped caches/drafts, session verification, account-switch cleanup, cancellation/auth epochs, and failed-sync/offline behavior.
8. **Acceptance/recovery:** run PostgreSQL-backed same-profile tests, migration/rollback tests, populated restore and application smoke checks; no skipped tests count as passing.
9. **Staging beta:** only after all entry criteria pass and a separate staging-beta approval. Production requires a separate release and data-migration approval.

## 8. Historical decision references

- Phase 1 implementation authorization was granted on 2026-11-14; the Phase 0 response's earlier “not approved” statement is a historical snapshot and has been labeled as superseded.
- P2 accepted the six-hour Neon history window for Phase 1 on 2026-11-14; this did not approve a 24-hour RPO, guarantee a one-business-day RTO, or verify application-data recovery.
- Decisions A-D are approved; this resolution is the consolidated current reference. Earlier documents that described these as unresolved have been labeled historical or reconciled.
- This resolution is a recommendation/approval record, not implementation authorization. Wait for project-owner approval before beginning the staging implementation stage.
