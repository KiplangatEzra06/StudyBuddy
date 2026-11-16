# StudyBuddy P3-MU Database and Local-Data Migration Plan

**Status:** Proposed plan; Decisions A-D are Approved, but no migration is approved or executed.

**Updated:** 2026-11-16, after the P3-MU Stage 0 specification audit.
**Prerequisite:** Resolve remaining decisions in `P3_MU_FINAL_DECISION_RESOLUTION.md`, including identity, recovery, file storage, retention, and rollback. The preceding repository audit is retained in `MULTI_USER_EXPANSION_SPEC.md`.

The Stage 0 brief authorizes specification and audit only. It does not authorize implementation, test-data seeding, database access, migration, infrastructure changes, or deployment.

## 1. Goals and non-goals

### Goals

- Preserve the current administrator's account access and all existing PostgreSQL/browser records.
- Give each server-backed private record one immutable account owner.
- Enforce account ownership in the database model and every backend repository.
- Keep migrations explicit, numbered, dependency-free, reviewable, and tested against dedicated non-production PostgreSQL.
- Preserve a verified export/recovery path before account data is exposed to testers.

### Non-goals

- No schema changes, migration execution, production data access, deployment, or source-code implementation as part of this plan.
- No general-purpose synchronization engine; any account-scoped import/queue must be explicitly designed and tested.
- No object storage, email service, identity provider, queue, or additional paid infrastructure without approval.
- No automatic mapping of unknown owner IDs or client-supplied owner IDs.

## 2. Current baseline to preserve

Current frozen database schema is `db/migrations/0001_initial_schema.sql`:

- `session`: `connect-pg-simple` session JSON and expiration.
- `decks`: globally unique case-insensitive name, no owner.
- `cards`: content/scheduling/source metadata, `deck_id`, soft-delete timestamp, no owner.
- `reviews`: review event referencing a card, no owner.
- `assignment_workspaces`: composite key `(owner_id, assignment_id)` with `owner_id TEXT`; contains assignment JSON snapshot and brief metadata/extracted text.

Browser-local records in `margin-db`/`kv` include documents (including Base64 bytes), notes/notebooks, classes, assignments, quiz results, timer sessions, Tutor conversations, undo snapshots, and legacy flashcard backup data. Local preferences and active-record pointers are in origin-wide local/session storage. The server cannot enumerate or backfill another user's browser database.

Code review confirmed that browser stores and pointers have no account namespace, and logout/account switching does not reset all persistent or in-memory data. The frontend account-switch and IndexedDB isolation test cases do not currently exist.

The configured Neon project inspected for P2 is the dedicated `studybuddy-test` Free project. Its current history window is six hours, with no scheduled snapshot schedule and no manual snapshots currently listed. A previous restore to a separate branch took approximately 108 seconds to branch-ready, but that restored database had no application tables/records. This is not a verified application recovery test, production configuration check, or RTO result. See `DATABASE_RECOVERY_RUNBOOK.md`.

No recurring `pg_dump`/`pg_restore` job or independent backup-storage workflow was found in the repository. The frontend JSON backup/export feature is not a PostgreSQL recovery backup. Whether independent logical backups or paid Neon recovery options are required remains an owner decision.

## 3. Migration safety gates

Before any database mutation, obtain explicit approval and:

1. Create a verified database snapshot and logical export for the dedicated staging database.
2. Record current schema/migration status, row counts, IDs, relationship counts, soft-deleted cards, review totals, and distinct `assignment_workspaces.owner_id` values. Record redacted hashes/fingerprints for representative data; do not copy private content into logs.
3. Confirm the staging `DATABASE_URL`, `TEST_DATABASE_URL`, and `TEST_MIGRATION_DATABASE_URL` are separate from production and from each other as required by the test suites. Do not substitute the migration-test URL for route tests.
4. Run all migration logic against a dedicated staging/test database first. The route integration suite's exact `TEST_DATABASE_URL` was previously unavailable and P4/P5 route verification remains open.
5. Stop immediately if existing owner IDs, schemas, counts, or constraints differ from the expected single-admin baseline. Prepare a reviewed mapping rather than guessing.
6. Never delete or overwrite browser IndexedDB data until the account-bound migration has been verified and a rollback/export decision is approved.

7. Preserve a redacted preflight report and explicitly classify existing row ownership. Decks/cards/reviews have no owner field and may be assigned only to the verified legacy administrator under an approved backfill. Do not assume that assignment owner values match the configured administrator; inspect and reconcile them on a separately authorized non-production target first.
8. Use synthetic fixtures for restore, migration, and cross-account isolation rehearsals. Do not clone production records into staging under this plan.
9. Define and approve the recovery procedure before schema backfill. The current six-hour history-window decision applies to Phase 1 only; it is not evidence that application data can be restored or that a delayed incident remains recoverable.

## 4. Proposed schema evolution

Exact table/column names remain subject to approval. A minimal, dependency-free proposal:

### 4.1 Accounts and audit data

Create an `accounts` table with:

- `id TEXT PRIMARY KEY`;
- display and normalized username/email fields, with database uniqueness on normalized values;
- bcrypt `password_hash`;
- checked `status` (`pending`, `active`, `rejected`, `suspended`);
- checked `role` (`admin`, `user`);
- `email_verified_at`, `created_at`, `updated_at`, `approved_at`, `approved_by`, `last_login_at`;
- `session_version INTEGER NOT NULL DEFAULT 1`;
- `approved_by` references `accounts(id)` and is nullable for the initial seed.

Allow a nullable email only for the legacy administrator until the identity/email decision is resolved; require a unique normalized email for public registrants if email is approved as part of registration. Do not store raw verification/reset tokens. If token-based verification/reset is approved, add a table containing only token hashes, account ID, expiry, consumption time, and purpose.

Add an append-only `account_events` audit table for lifecycle and session-revocation events. Keep payloads small and exclude passwords, tokens, study content, AI prompts, and full request bodies.

### 4.2 Ownership columns and integrity

Add nullable owner columns first to `decks`, `cards`, and `reviews` so the schema can be inspected/backfilled without immediately changing application reads. Keep `assignment_workspaces.owner_id TEXT` compatible with the account ID and add a foreign key only after mapping is verified.

After the original administrator account and backfill are verified:

- Make owner columns `NOT NULL` and add foreign keys to `accounts(id)`.
- Add owner indexes aligned with list/filter access.
- Replace global deck-name uniqueness with owner-scoped uniqueness (case-insensitive).
- Enforce same-owner relationships for cards-to-decks and reviews-to-cards, preferably with composite unique keys/FKs over `(resource_id, owner_id)` so a valid ID cannot be attached across accounts.
- Keep card/review cascade, soft-delete, and restore semantics compatible with existing workflows.
- Add `assignment_workspaces.owner_id -> accounts.id` FK only after confirming every existing owner value has an explicit mapping.

Because server-authoritative private workspace storage is approved, add owner columns/foreign keys from the first migration for notes, notebooks, documents and extracted content, classes, assignments, quiz results, timer/study sessions, Tutor conversations/messages, and account preferences. The browser may cache these records but is not their source of truth. Model document bytes in PostgreSQL or the separately approved private object store; metadata and extracted content remain account-owned PostgreSQL records.

## 5. Legacy administrator and record preservation

### 5.1 Administrator bootstrap

The current administrator has no database account. A one-time, idempotent bootstrap operation is needed; a static SQL migration must not embed environment secrets.

Proposed bootstrap behavior:

1. Read the existing `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` from the process environment without printing them.
2. Compute the exact current `ownerIdForUsername(ADMIN_USERNAME)` and use it as the initial admin account ID. This is compatible with current assignment-workspace ownership only if preflight proves existing owner rows match.
3. Insert one `active`, `admin` account only if none exists. Do not overwrite an existing account's hash or role on rerun; fail safely on conflicting identity.
4. Use the existing bcrypt hash; do not log it or include it in migration SQL.
5. Keep the existing admin username login working through the cutover. Removal of legacy environment authentication is a separate verified step and approval.

The exact bootstrap command/transaction is an implementation decision; it must be idempotent, explicitly invoked, and safe to rerun. App startup must not silently migrate or seed accounts.

### 5.2 Server-record backfill

In a single reviewed transaction or restartable, verified batch:

- Assign every existing deck, card, and review to the original administrator. Preserve every primary key, card schedule, review event, soft-deleted state, timestamp, and relationship.
- Keep existing `assignment_workspaces.owner_id` values unchanged when they equal the verified legacy admin ID. If multiple or unexpected values exist, stop and review them individually.
- Do not assign records to the first newly registered user or infer ownership from content, title, source IDs, or client backups.
- Build before/after counts by table, IDs, parent/child counts, and constraint-check results. Reconcile exactly before adding `NOT NULL`/foreign-key constraints.

### 5.3 Browser-local legacy data

The server cannot enumerate or backfill another user's browser database. Import the original administrator's browser data only from the administrator's authenticated browser and only after the account bootstrap has verified the legacy admin ID:

1. Export a full v1 backup and keep an untouched copy outside the app.
2. A versioned importer identifies the legacy unscoped IndexedDB keys and maps their records only to the verified original administrator account. It rejects or ignores every owner/account/role field in the export.
3. Import records through an authenticated, idempotent endpoint into PostgreSQL. Preserve source IDs through a durable migration mapping; report per-collection counts, rejected records, conflicts, and hashes/fingerprints without logging private content.
4. Verify counts, relationships, and representative records from the server before treating import as complete. Newly registered accounts start empty and can never claim legacy keys or rows.
5. After verification, the browser may create the admin's account-scoped cache and rehydrate from the server. Do not copy/rename old records and continue treating IndexedDB as their authoritative store.
6. Namespace private localStorage/sessionStorage pointers and migration markers by account. Preserve non-sensitive global preferences only if explicitly approved.
7. Retain the original keys and external export until migration verification and rollback approval; never silently discard unsynced or conflicting data.
8. Ensure legacy `cards`/`flashcards-local-backup` data is imported only for the original administrator and cannot be re-imported into each tester's account.

Use an explicit authenticated, idempotent import endpoint that maps every record to the current session account, rejects owner fields from the backup, reports per-collection counts, and preserves the local export until verified. The endpoint must be available only to the verified original administrator account for legacy records; registration or first login by any tester cannot claim unscoped legacy keys or records.

Import conflict policy: preserve the source record ID in an account-scoped migration mapping. If the destination already contains the same ID and equivalent canonical content, treat it as an idempotent no-op. If the same ID has different content or violates an account-scoped uniqueness rule, do not overwrite or merge silently; retain the source export and quarantine the conflict for explicit administrator resolution. New destination IDs may be assigned only with a durable source-to-destination mapping. Never resolve a conflict by assigning a legacy record to a newly registered account.

## 6. Recommended deployment/migration order

1. **Decision gate:** resolve the account schema, identifier/email policy, email/recovery mechanism, admin bootstrap, status/session semantics, file storage, retention, and rollback plan. Server authority and same-profile isolation are already approved.
2. **Staging fixture:** create a separate Neon staging database with synthetic legacy decks/cards/reviews/assignment workspaces and known browser backup fixtures. No production data.
3. **Expand schema:** add account/audit/token structures and nullable owner columns in numbered migrations. Keep the old app compatible at this stage.
4. **Bootstrap and backfill:** run the explicit admin bootstrap and verified backfill in staging. Verify counts, IDs, and assignment owner mapping.
5. **Constrain schema:** add owner indexes, per-owner uniqueness, FKs, and `NOT NULL` only after reconciliation.
6. **Cut over auth/API code:** deploy to staging with multi-user registration disabled. Verify the legacy admin login and all existing behavior before creating a tester.
7. **Migrate admin browser data:** import through the admin-only authenticated endpoint into PostgreSQL, verify counts/relationships/hashes, then populate the account-scoped cache. Preserve original IndexedDB keys and export until rollback approval.
8. **Run cross-account tests:** create synthetic A/B accounts, test every resource/IDOR path and AI context boundary; test suspension/revocation.
9. **Enable staging beta:** only after backup/restore, account export, privacy, and recovery gates pass; then approve up to 3–4 testers.
10. **Production remains separate:** do not execute any production migration/deployment without a later explicit authorization and a production-specific recovery review.

## 7. Stage 0 findings and required decisions

The Stage 0 audit verified the following in source:

- The only identity is the environment-configured administrator. There is no account table, registration, status/role, password recovery, or admin account-management UI.
- Sessions contain an authenticated flag and username-derived owner ID. The server validates that identifier against the configured administrator; it does not resolve an account row or status.
- Assignment brief requests use only the session-derived owner ID and assignment repository operations are owner-scoped. The test verifies two synthetic owners, not existing database rows.
- Decks, cards, and reviews are shared singleton-admin PostgreSQL records without ownership columns. Their existing ownership cannot be safely distinguished by row.
- Local documents, notes, classes, assignments, quiz history, timer sessions, Tutor conversations, and preferences are origin-wide. They are not partitioned by a user identity.
- Tutor history/references and generation source text arrive from the client. Their request validation is not a server-side proof of material ownership.
- Existing P4/P5 request/database route tests that require `TEST_DATABASE_URL` remain unverified when that dedicated URL is absent. No test URL is substituted by this document.

The following decisions must be resolved before implementation; they do not reopen the approved server-authority or same-profile isolation requirements:

1. Username/email login, normalization, email verification/delivery, and password reset/account recovery.
2. Registration duplicate behavior, rejected-account reapplication, retention/deletion, and account export.
3. Document/file-byte provider or database approach, per-account quotas, retention/deletion, and object/database backup consistency.
4. Legacy administrator account ID/bootstrap, username changes, session cutover, MFA/step-up, emergency recovery, and idle/absolute timeout.
5. Single-admin versus future multi-admin policy and admin audit visibility.
6. Recovery target/cost and explicit authorization for a synthetic-data restoration drill. The current P2 direction accepted the six-hour Neon Free history window for Phase 1; application-data recovery and one-business-day RTO remain unverified.
7. Exact rollback point and handling after any tester-owned record exists. The old global-query application cannot safely be restored after multi-user records are introduced.

## 8. Verification gates and artifacts

Use `MULTI_USER_TEST_PLAN.md` as the acceptance checklist and `MULTI_USER_SECURITY_REVIEW.md` for current risks. A skipped database or browser test is not a pass. Before beta, record:

- Read-only schema/migration status and redacted ownership mapping evidence for the authorized non-production target.
- Before/after counts, IDs, relationships, and hashes for synthetic/approved fixtures.
- Migration checksums, test totals/skips, session/logout/revocation results, and cross-account negative-test results.
- Recovery point, measured RPO, end-to-end application RTO, restore errors, and cleanup confirmation.
- Explicit owner approvals for remaining identity/lifecycle, file-storage, retention, recovery, staging, and rollout decisions.

No stage in this plan permits production access, migration, configuration changes, deployment, or commit without separate explicit authorization.

## 9. Session cutover and account revocation

The current session JSON contains an authenticated flag and owner ID, not an account ID/version. Recommended cutover: invalidate all legacy sessions once and require the administrator to sign in again. This avoids treating old session JSON as a trusted new identity. It does not delete accounts or study records.

After cutover, every protected request resolves the account ID from the session, loads active status/role/session version from PostgreSQL, and rejects mismatches. Suspension/revoke increments `session_version`; session-store rows can expire normally or be cleaned by an approved account-scoped operation. The session cookie stays `HttpOnly`, `SameSite=Lax`, and secure in production. Timeout changes need separate approval.

## 10. Rollback and recovery

### Before tester accounts are enabled

- Stop the staging app and registration.
- If backfill or constraint checks fail, restore the staging snapshot or apply a reviewed forward fix. Do not blindly drop new columns or reset migration history.
- The old application can be returned only before any new account-owned rows exist and after confirming it cannot expose partially migrated data.
- Browser rollback uses the preserved full backup and original IndexedDB keys; no local key is deleted until reconciliation.

### After tester-owned data exists

The old single-admin application cannot safely be restored as-is: its unscoped deck/card/review queries would display tester rows to the administrator. The safe rollback is:

1. Disable new registrations and tester logins with the approved backend kill switch while preserving admin access.
2. Keep the owner-aware application read-only or fix forward.
3. Export each account's data using owner-scoped queries and record verified counts.
4. Restore the pre-beta DB only if tester data is safely exported and the administrator accepts the restore consequences.
5. Do not drop owner constraints or return to global queries while tester rows remain.

Recovery must preserve accounts, data, and audit evidence; no destructive `down` migration is assumed. The point at which the beta becomes non-reversible for a simple app rollback must be explicitly approved.

## 11. Migration verification checklist

- [ ] Dedicated staging and test URLs verified not to be production and not shared across test suites.
- [ ] Baseline migration ledger/schema status recorded.
- [ ] Legacy admin account has stable ID and successful login.
- [ ] Existing decks/cards/reviews and assignment rows reconcile exactly; IDs and relationships preserved.
- [ ] Every new server resource has owner FK/index and repository owner predicate.
- [ ] Cross-owner composite relationships reject invalid parent IDs.
- [ ] Migration rerun is idempotent; injected failure rolls back safely.
- [ ] Account status/session-version checks invalidate existing suspended/revoked sessions.
- [ ] Legacy browser data mapped only to admin and preserved until explicit verification.
- [ ] A/B browser storage tests prove normal UI partitioning and document same-profile limitations.
- [ ] Per-account export contains only that account's data; import ignores any supplied owner ID.
- [ ] Backups and restore tested on staging; production recovery remains a separate authorization gate.
