# Phase 1 Backlog — Core Infrastructure and Security

## Status and scope

**Status: Approved for implementation by the user on 2026-11-14.**

This backlog follows the user-supplied review's statement that approved Stage 12 defines Phase 1 as **Core Infrastructure and Security**. The underlying twelve-stage source files were not present in the repository to independently verify the roadmap text. Approval authorizes work within this scope but does not resolve the technical decision gates below, approve production changes, or authorize destructive operations.

Do not include broad AI orchestration or local-to-cloud feature migrations in Phase 1 unless a security/infrastructure dependency requires them and the scope is separately approved. Preserve the existing modular monolith and avoid unnecessary complexity for a solo developer.

## Priority and dependency order

Complexity: S = small, M = medium, L = large. Estimates are relative planning estimates, not calendar commitments.

### P1. Establish canonical configuration and safe setup

- **Status:** Completed. The user approved a safe `.env.example` and keeping AI credentials optional at startup; implementation and regression checks passed.
- **Objective:** Reconcile required environment variable documentation; provide a safe `.env.example` containing names and blank placeholders; validate startup configuration consistently.
- **Files/modules:** `server.js`, `backend/app/index.js`, `db/pool.js`, `README.md`, `backend/README.md`, potential `.env.example`.
- **Dependencies:** Confirm production/local variable contract and `.env.example` choice; no secrets in template.
- **Expected outcome:** One authoritative setup path and explicit startup failure behavior.
- **Acceptance criteria:** Required and conditional variables/defaults are consistently documented; `.env.example` contains no real credentials; environment tests cover missing database configuration, production auth requirements, session-secret length, password-hash format, and optional AI startup configuration.
- **Verification:** `node --test test/environment.test.js`; full `npm test`; `node --check` on changed JavaScript; `git diff --check`. Database integration remained skipped because `TEST_DATABASE_URL` was unset.
- **Migration/rollback:** Documentation/config validation only initially; do not alter deployed environment. Roll back template/config changes without changing app secrets.
- **Risks:** Accidentally expose secrets or change production startup behavior.
- **Complexity:** S–M.

### P2. Decide database migration and recovery baseline

- **Status:** Partially implemented. Migration implementation and dedicated PostgreSQL integration tests are complete. At the user's direction, use the available six-hour Neon Free history window for Phase 1; application-data recovery and end-to-end RTO remain Unverified.
- **Objective:** Choose versioned migration history and define backup/restore expectations before expanding schema.
- **Files/modules:** `db/schema.sql`, `db/migrate.js`, `db/pool.js`, `package.json`, deployment/runbook docs.
- **Dependencies:** P1 configuration; access to a dedicated test database; user approval of migration policy and recovery window.
- **Discovery evidence:** The old `db/migrate.js` executed the full `db/schema.sql`, which had no ordered history or ledger and included a legacy-card backfill. A dedicated Neon test database is configured and the migration integration suite has passed against it; production schema and Neon backup-plan settings remain uninspected.
- **Approved change:** Dependency-free numbered SQL migrations with a PostgreSQL ledger, checksums, transaction per migration where supported, advisory lock, explicit status/up/adopt commands, and controlled baseline adoption. Keep migration execution separate from app startup. The user directed using the available six-hour Neon history window for Phase 1 and proceeding to P3. RTO remains a one-business-day target, not verified end to end. No production execution is authorized.
- **Expected outcome:** Documented, ordered migration process and recoverability plan with no destructive migration.
- **Acceptance criteria:** Migration history is reviewable; rerun and failure behavior are tested; a selected backup/restore procedure is documented and restore is verified on a dedicated non-production database; production migration execution point is explicit.
- **Verification:** Passed: dedicated PostgreSQL integration coverage for fresh initialization, adoption/data preservation, reruns, failure rollback, checksum validation, ordering, concurrency, destructive-change approval, inconsistent-schema rejection, and fresh/adopted convergence. A manual snapshot made within the six-hour history window restored to a separate branch; it became ready in approximately 108 seconds. The restored database had no application tables or records, so application-level recovery and RTO remain Unverified. The user accepted the available history window and directed proceeding to P3. `TEST_MIGRATION_DATABASE_URL` must point to a dedicated non-production PostgreSQL database through a direct endpoint and differ from `DATABASE_URL` when it is configured; the suite operates only in a uniquely named isolated schema.
- **Migration/rollback:** Preserve existing schema/data; no automatic production migration until separately approved; provide forward repair/restore plan for non-reversible changes.
- **Risks:** Schema drift, migration-ledger mismatch on an existing database, downtime, data loss, backup cost, untested recovery.
- **Complexity:** M–L.

### P3. Define identity, authorization, and ownership boundaries

- **Status:** Implemented for the current single-admin scope. P3-MU Decisions A-D are Approved as target architecture/scope; implementation remains separately unauthorized and disabled.
- **Objective:** Keep current single-admin behavior explicit and establish an authorization/ownership design before any multi-user expansion.
- **Files/modules:** `backend/routes/auth.js`, `backend/middleware/request.js`, controllers/repositories, `db/schema.sql` only after approval.
- **Dependencies:** P2 migration baseline and user direction to proceed with the available recovery window. Multi-user implementation requires separate authorization for schema/data migration, implementation of the approved account lifecycle, unresolved reapplication/retention details, file storage, staging readiness, and rollback; the approved A-D requirements are not open alternatives.
- **Expected outcome:** Consistent server-derived identity and a documented owner-check contract for every server-backed resource in the existing single-admin product.
- **Acceptance criteria:** Each protected read/update/delete has an ownership decision; client-supplied owner IDs are never trusted; cross-owner assignment-workspace isolation is verified; current single-admin flows remain compatible. Multi-user access is not enabled.
- **Verification:** Auth middleware tests for server-derived owner IDs and invalid sessions; dedicated PostgreSQL integration tests verifying assignment workspaces remain isolated by owner ID. The separate `TEST_DATABASE_URL` route integration suite remains unconfigured.
- **Migration/rollback:** Do not add owner columns or alter existing data until strategy and backfill are approved; migration must preserve existing admin data.
- **Risks:** Unauthorized record access or lockout if identity changes are rushed.
- **Complexity:** M–L.

The [P3-MU final decision resolution](./P3_MU_FINAL_DECISION_RESOLUTION.md) is the current approval reference. Supporting architecture, migration, test, and security plans are in `MULTI_USER_ARCHITECTURE_SPEC.md`, `MULTI_USER_MIGRATION_PLAN.md`, `MULTI_USER_TEST_PLAN.md`, and `MULTI_USER_SECURITY_REVIEW.md`. Approval does not mark controls implemented or expand Phase 1 authorization.

### P4. Harden API request validation and security policy

- **Status:** Completed for the existing API and single-admin product scope. P5 work is recorded below.
- **Objective:** Audit and standardize request size/type validation, CSRF/session handling, rate limits, error responses, and security headers for all API routes.
- **Files/modules:** `backend/app/index.js`, `backend/middleware/`, `backend/routes/`, controllers, `frontend/services/api.js`.
- **Dependencies:** P1 config and P3 identity/authorization contract.
- **Expected outcome:** Explicit, consistent API security boundary with safe failure behavior.
- **Acceptance criteria:** Every endpoint has a documented auth/CSRF/body-size/validation policy; negative tests cover malformed, oversized, unauthenticated, and unauthorized requests; public health/auth exceptions are explicit.
- **Verification:** After correcting provider 401/403 handling, focused request-security tests passed 8/8 and `npm test` passed 48 tests with 0 failures and 1 skipped. The skipped test is `test/db.routes.test.js`; direct execution confirmed it skips because `TEST_DATABASE_URL` is absent from the process environment and local `.env`. No migration-test URL was substituted. Changed-JavaScript syntax checks and `git diff --check` passed. Production proxy/cookie behavior remains unverified.
- **Migration/rollback:** Maintain current API shapes and cookie behavior unless a change is separately approved; deploy incrementally and retain rollback config.
- **Risks:** Unknown request fields that were previously ignored now receive 400 responses. The configured single-proxy trust assumption and process-local rate limits require deployment review; verify proxy topology before release.
- **Complexity:** M.

### P5. Secure file handling and untrusted-content boundaries

- **Status:** Partially implemented. File processing, import bounds, backup MIME safety, and AI source-data boundaries are implemented and covered by tests. PostgreSQL assignment deletion integration remains Unverified because `TEST_DATABASE_URL` is not configured; no production/browser verification is claimed.
- **Objective:** Document and test upload validation, content type/size limits, extracted-content handling, retention/deletion, and prompt-injection boundaries.
- **Files/modules:** `backend/services/assignment-briefs.js`, `backend/controllers/assignment-briefs.js`, `backend/config/prompts.js`, `backend/controllers/ai.js`, frontend document/brief features.
- **Dependencies:** P4 API limits and storage audit. Existing source-byte retention behavior was preserved; broader retention/privacy decisions remain with P6.
- **Expected outcome:** Secure, transparent file lifecycle and explicit treatment of retrieved content as untrusted.
- **Acceptance criteria:** Supported type/size and actual-content checks are tested; upload limits enforced; stored metadata/text and non-retained bytes are clearly distinguished; source text is isolated from system instructions and cannot set backend identity/authorization; deletion behavior is documented. Prompt-injection controls are defense in depth, not a guarantee of model obedience; assessment behavior remains at its existing prompt/application boundary.
- **Verification:** Focused file/prompt tests and full `npm test` pass (58 passed, 0 failed, 1 skipped). The skipped `test/db.routes.test.js` includes assignment deletion checks and requires a configured dedicated `TEST_DATABASE_URL`; local IndexedDB deletion was not tested in a browser. No source file bytes are claimed retained by the server; no OCR was added.
- **Migration/rollback:** Do not add object storage or alter retention without approval; preserve current assignment-brief API payloads.
- **Risks:** Malicious files, residual prompt injection, unverified local/browser and PostgreSQL deletion paths, CDN-hosted PDF.js without SRI, and backups larger than 64 MiB being refused. Provider retention is not verified.
- **Complexity:** M.

### P6. Establish privacy, retention, and governance foundations

- **Objective:** Document data categories, provider transmission, retention/deletion expectations, student/age safeguards, and incident ownership.
- **Files/modules:** `docs/`, AI provider boundary, backup/export/deletion paths; application changes only after policy approval.
- **Dependencies:** P3 ownership; P5 file lifecycle; provider terms and target-user/jurisdiction decisions.
- **Expected outcome:** Reviewable privacy/governance baseline that prevents implicit reuse of student data.
- **Acceptance criteria:** Data flows and retention are documented; conversations/uploads are explicitly not automatic training data; deletion/export scope is mapped across stores; unresolved legal/age requirements are recorded, not guessed.
- **Verification:** Documentation review against actual data flows and provider configuration; deletion/export tests where behavior is implemented.
- **Migration/rollback:** Policy decisions precede behavior changes; preserve user data; do not delete records as a cleanup shortcut.
- **Risks:** Regulatory/privacy obligations and inconsistent data deletion.
- **Complexity:** M.

### P7. Improve logging, auditability, and operational monitoring

- **Objective:** Ensure operational errors are diagnosable without logging secrets, session tokens, or unnecessary study content.
- **Files/modules:** `db/pool.js`, `backend/app/index.js`, AI services/controllers, deployment and runbook docs.
- **Dependencies:** P1 environment contract; P6 data classification.
- **Expected outcome:** Consistent operational signal and documented incident/alert response appropriate to current scale.
- **Acceptance criteria:** Required failure categories are logged with correlation context; secret/private-content redaction is tested; health/readiness semantics are documented; alert and incident ownership is explicit.
- **Verification:** Log redaction tests; simulated DB/provider errors; health endpoint checks in non-production.
- **Migration/rollback:** No new telemetry vendor or service without measured need and approval; retain privacy-safe existing logs.
- **Risks:** Secret exposure, under-diagnosed outages, unnecessary infrastructure complexity.
- **Complexity:** M.

### P8. Build test and CI foundations

- **Objective:** Separate test layers and establish an automated, safe gate for code changes.
- **Files/modules:** `test/`, `package.json`, repository CI configuration (none identified at audit time).
- **Dependencies:** P1 test environment variables; dedicated database provisioning for DB tests.
- **Expected outcome:** Repeatable unit, request, database integration, browser E2E and security regression strategy.
- **Acceptance criteria:** CI runs current non-DB suite; DB tests run only against a dedicated DB and refuse production URL; critical auth/ownership/file/API regressions are covered; missing browser/E2E scope is explicit rather than implied.
- **Verification:** CI run on a branch/PR; `npm test`; `TEST_DATABASE_URL` integration run; browser test workflow for core persistence once selected.
- **Migration/rollback:** CI addition must not deploy or mutate production; use disposable fixtures and cleanup.
- **Risks:** Leaking secrets in CI, destructive tests, flaky checks.
- **Complexity:** M.

### P9. Verify deployment and operational release path

- **Objective:** Align documented Render settings, environment configuration, migrations, health checks, backups and smoke tests.
- **Files/modules:** `README.md`, `backend/README.md`, deployment settings/docs, release checklist.
- **Dependencies:** P1, P2, P4, P7, P8; deployment access and explicit user approval for production actions.
- **Expected outcome:** Documented release path with staging verification and rollback/restore steps.
- **Acceptance criteria:** Build/start/migrate sequence is unambiguous; production variable names are checked without exposing values; non-production smoke tests pass; production smoke test is separately authorized and recorded.
- **Verification:** Staging deployment and health/auth/core workflow smoke tests; production status remains Unverified until actually checked.
- **Migration/rollback:** No production deployment in this planning task; define rollback and DB recovery before release.
- **Risks:** Service interruption, migrations not applied, secrets/config drift.
- **Complexity:** M.

## Dependencies and sequence

`P1 → P2 → P3 → P4 → P5 → P6/P7 → P8 → P9`

P6 and P7 can proceed in parallel once ownership and data classification are agreed. Do not begin data migrations, multi-user access, new file storage, OCR, fine-tuning, or production deployment without their explicit decision/approval gates.

## Phase 1 exit criteria

- Infrastructure/security boundaries and configuration are documented and test-backed.
- Migration and restore strategy is approved and verified on non-production data.
- Authorization/ownership is explicit and negative tests exist for supported access scopes.
- File and untrusted-content handling has a documented, tested lifecycle.
- Privacy, logging, testing and deployment limitations are explicit.
- Current user workflows remain preserved by regression tests.
- The user has approved any production-impacting action.

## Out of scope until separate approval

- Implementing the full AI Tutor blueprint or new AI modes.
- General IndexedDB-to-PostgreSQL migration or synchronization engine.
- OCR, vector database, object storage, background queues, or microservices.
- Fine-tuning or using student content as training data.
- Any production database mutation or deployment.
