# StudyBuddy Development Log

**Version:** 0.1

**Purpose:** Maintain a chronological record of implementation, decisions, defects, and releases.

## 2026-11-30 — Remove tests for retired implementation

**Status:** Implemented and verified.

- Removed the remaining test directory and `npm test` script because its tests targeted the retired `backend/` and `frontend/` JavaScript application rather than the current React/TypeScript app.
- Updated the root README, backend notice, and architecture verification commands to match the available scripts.
- Verification: `npm run typecheck` and `npm run build` passed. No automated test suite currently exists for the active implementation.

## 2026-11-30 — Remove unused JavaScript backend and tooling

**Status:** Implemented and verified.

- Removed the retired JavaScript backend, database migration runner and migration files, password-hash script, and old root server entrypoint. The active runtime is the TypeScript API under `server/`.
- Removed dependencies used only by the retired backend or test suite, and trimmed `.env.example` to settings consumed by the current application.
- Preserved historical audit and implementation documents; they record the previous stack and are not executable app files.
- Verification: `npm run typecheck`, `npm run build`, `npx prisma validate`, and `npm ls --depth=0` passed. All TypeScript runtime modules are reachable from the Vite/API entrypoints; no JavaScript source files remain outside dependencies.
- Runtime checks passed for the API and Vite app. `npm audit --omit=dev` reports four high-severity findings in Prisma's transitive configuration dependencies; no major Prisma upgrade was attempted as part of file cleanup.

## 2026-11-30 — Remove legacy browser frontend

**Status:** Implemented and verified.

- Removed the remaining `frontend/` native JavaScript modules and obsolete tests that imported them. The React/TypeScript application under `src/` is the active UI.
- Updated the current architecture and contributor guidance to describe Vite, React, TypeScript, and Prisma.
- Confirmed no current source, test, or package references remain to the removed frontend directory.
- Verification: `npm test` passed 82 tests with 2 database tests skipped; `npm run typecheck` and `npm run build` passed.

## 2026-11-20 — Phase 1D verification and limited remediation

**Status:** Partially implemented and Unverified. The commit gate is not met; no database migration or commit was performed.

- Rechecked the current `staging` branch and starting HEAD before review. PostgreSQL integration was not run: `TEST_DATABASE_URL` is unset, the configured `TEST_MIGRATION_DATABASE_URL` lacks its required isolated identity binding, and PostgreSQL/Docker tooling is unavailable. No database URL was used.
- Moved the pure Tutor mode/request helper from `frontend/features/` to `frontend/shared/` to comply with the documented feature-module boundary. Updated the Tutor import, test import, `frontend/README.md`, and `docs/architecture.md`.
- Reviewed migration `0002_learning_studio_foundation.sql`; added the destructive-review marker required by the migration runner and an append-only DELETE trigger for context snapshots. Updated migration test setup to explicitly approve the destructive-classified migration and compare the complete fresh and adopted schemas. Added a PostgreSQL integration regression test for event and snapshot mutation/deletion; it remains unexecuted because the isolated database is unavailable.
- Verification: `node --test test/migrations.test.js test/migration-guard.test.js test/tutor-mode.test.mjs` passed 40/40. Final `npm test` passed 103, failed 0, skipped 2 (database route tests skipped because `TEST_DATABASE_URL` is unset; migration integration blocked before connection because the expected test identity is incomplete). `node --check` passed for all changed JavaScript files. Scoped diff checks passed; whole-worktree `git diff --check` still reports trailing spaces on lines 3-5 of the modified `docs/UI_UX_BLUEPRINT.md`.
- Critical gaps remain: the AI controller trusts client-supplied `externalAiRestricted` metadata and client-provided reference text; Ready material does not require server-verified chunks/anchors; the Tutor write path can persist duplicate messages and does not restore immutable snapshots from server history; required learning-event emitters beyond Tutor question and Assessment-mode disable are absent. These require follow-up implementation and isolated database verification before acceptance.
- The approved finalized source blueprints were not present. Reviewed `docs/architecture/PHASE_1_IMPLEMENTATION_LOG.md`; it records P1-P5 and P3-MU work but contains no Phase 1B/1C completion report. Manual visual UI/UX acceptance remains reserved for the user.
- No push, deployment, production migration, or commit was performed.

## 2026-11-19 — Phase 1A specification reconciliation and UI/UX documentation

**Status:** Documentation-only reconciliation completed. No application code, schema, database, migration, deployment or production configuration was changed.

- Reconciled the existing UI/UX blueprint, feature specification and technical roadmap with the supplied finalized November 2026 requirements.
- Preserved four Tutor modes only: Explain, Study, Practice and Revise. Assignment walkthrough, attempt checking, quiz guidance and flashcard guidance are documented as activity behaviours within those modes.
- Added Assessment-mode guidance for hint-first help, learner attempts, feedback, a visible banner and logged disabling; confirmed it is task-specific guidance, not enforcement.
- Added context-priority, scope, external-AI restriction, citation and immutable-context-snapshot requirements.
- Added the Phase 1 learning-event foundation and common event structure without inventing an unresolved detailed taxonomy.
- Added material lifecycle, Ready-state, chunk/anchor, embedding metadata, duplicate, retry and external-AI restriction requirements.
- Preserved PostgreSQL/Neon authority and IndexedDB as cache or limited offline outbox.
- Added a requirements traceability matrix, documentation conflict report and unresolved-decision register.
- Source limitation: the Consolidated Draft v2.0, UX v1.2 and individual Blueprint 03/11/12 files were not located in the repository or available workspace. This task does not fabricate or claim review of those missing originals.
- Existing worktree changes were preserved.

## 2026-11-16 — Stage 1 staging readiness verification

**Status:** Staging safety preparation completed per project-owner confirmation; PostgreSQL integration and production-wiring checks remain incomplete. No account-schema implementation was started.

- Read the repository instructions and P3-MU architecture stack in order: `docs/AGENTS.md` (present), `docs/DEVELOPMENT_LOG.md`, `docs/TECHNICAL_ROADMAP.md`, `docs/architecture.md`, `REFACTOR_RULES.md`, the P3-MU architecture, migration, test, security, and final-decision documents. `docs/README.md` is absent in this checkout; no root-level `AGENTS.md` was present.
- Repository baseline before edits: branch was `main`; existing modified and untracked files across backend, frontend, database, tests, and docs were recorded and preserved. A new local `staging` branch was created without resetting or switching to `main`. No attached `staging-migration-guard.patch` was available in the workspace or session folder.
- Verified the repository test baseline: `npm test` passed with 59 passing, 0 failed, and 1 skipped (`test/db.routes.test.js` skipped because `TEST_DATABASE_URL` is not set). This is a valid baseline for local unit/request tests, not a staging or database-integrity pass.
- Project-owner-confirmed staging infrastructure: Render service `studybuddy-staging` (free plan, Oregon); Neon project `studybuddy-staging` (free plan, `aws-eu-west-2`); staging uses this staging database while production uses Neon project `StudyBuddy`. A synthetic staging create/read/delete test was reported passed. These dashboard and smoke-test facts are owner-confirmed; they were not independently inspected from this local environment.
- The Neon `ci-test` branch is reported created within the staging project for `TEST_DATABASE_URL`. Node 22 is pinned on staging using Render's `NODE_VERSION` environment variable. The migration guard and safe `.env.example` were added in this task.
- Risks: `main` auto-deploys to production. Render services `StudyBuddy` and `StudyBuddy-1` also auto-deploy from `main`, and their database targets remain unverified. Render previously selected Node 26 because the engine requirement permitted newer versions; staging is now owner-reported pinned to Node 22.
- Remaining checks: PostgreSQL integration tests against the Neon `ci-test` branch have not yet been run; production wiring of Render services `StudyBuddy` and `StudyBuddy-1` remains unverified. Those services and `main` auto-deploy to production, so no change or deployment to them is permitted.
- Other unresolved technical dependencies: email delivery provider, object-storage provider and initial quotas, session inactivity timeout, administrator authenticator recovery, account deletion/retention deadlines, independent backup storage/scheduler/alerting, and a populated restore with measured recovery time.
- No production resource, configuration, data, migration, or deployment was changed. Stage 2 account-schema work has not started.
- Next stage recommendation: after this safety work is reviewed and committed on `staging`, obtain separate authorization for Stage 2, then implement the account schema, immutable account IDs, approved lifecycle states, and session-derived ownership using synthetic data and staging-only verification.
- Task validation: `npm test` passed with 70 passed, 0 failed, and 1 skipped (PostgreSQL route integration skipped because `TEST_DATABASE_URL` is unset). Both refusal checks using the specified dummy URL exited 1 and emitted only safe reasons: missing migration target; production confirmation required. `node --check` passed for all three changed JavaScript files, and `git diff --check` passed. No staging or production migration was run.

## 2026-11-16 — P3-MU final decision resolution

**Status:** Documentation-only final design resolution. Decisions A-D are approved; recommended implementation defaults await explicit owner approval.

- Created `docs/architecture/P3_MU_FINAL_DECISION_RESOLUTION.md` as the consolidated approval reference. It records current evidence, options/trade-offs, recommendations, consequences, costs/dependencies, exact owner approvals, implementation entry criteria, and a proposed staging-only sequence.
- Recorded identity/registration, password recovery, sessions/admin MFA, document storage, account retention, recovery, and migration/rollback recommendations without representing them as approved.
- Distinguished the 24-hour RPO as provisional, the six-hour Neon history window as accepted for Phase 1 only and last verified on the test project on 2026-11-14, and the one-business-day RTO as unverified. The historic restore contained no application schema or records; no independent logical backup workflow was found.
- Reconciled the requested P3-MU specifications, Phase 1 records, roadmap, architecture overview, and Phase 0 review response. Labeled the old Phase 0 “Phase 1 not approved” and prior unresolved-scope statements as historical/superseded rather than erasing them.
- No application code, schema, migration, test, dependency, environment, database, production configuration, or deployment was changed. Existing uncommitted application changes were preserved.
- Remaining blockers: owner approval of the decision checklist, verified isolated staging deployment/database, non-skipped PostgreSQL-backed tests, and a populated application restore drill. The final resolution does not authorize implementation.
- Validation: documentation consistency searches and review completed; `git diff --check` passed. No tests were run because this is documentation-only; no JavaScript files were changed.

## 2026-11-16 — P3-MU approved decision incorporation

**Status:** Approved architecture decisions A/B incorporated into documentation; implementation remains unapproved and unimplemented. This entry predates approval of C/D; see the final resolution above.

- Revised the multi-user architecture, migration, test, and security specifications to make the approved target explicit: PostgreSQL/backend authority for all private workspace records and account isolation within one browser profile using immutable server identity and owner-enforced operations.
- Defined target ownership columns/relationships/constraints for existing global decks/cards/reviews, existing assignment workspaces, and new private workspace domains; documented server-side AI context and background-work boundaries.
- Specified account-scoped browser caches, session verification before hydration, logout/switch cleanup, pending-request invalidation, offline drafts, failed synchronization, reconnection, and the same-operating-system-account/developer-tools security limitation.
- Compared PostgreSQL `bytea`, private object storage, Render persistent disks, and browser storage. Recommended private object storage for original files subject to approval; PostgreSQL `bytea` is a small-beta alternative. No provider or new infrastructure was selected.
- Added legacy administrator browser-data import, idempotency/conflict handling, verification, and rollback requirements. Expanded the same-profile acceptance flow to 16 steps and made PostgreSQL-backed tests mandatory; skipped DB tests are not passes.
- Cross-referenced `STORAGE_AUDIT.md`, `API_SECURITY_POLICY.md`, `FILE_SECURITY_POLICY.md`, `TECHNICAL_DECISION_LOG.md`, `PHASE_1_BACKLOG.md`, `PHASE_1_IMPLEMENTATION_LOG.md`, `TECHNICAL_ROADMAP.md`, and `architecture.md`. Updated the historical `MULTI_USER_EXPANSION_SPEC.md` to avoid treating prior unresolved options as current.
- Remaining unresolved: username/email normalization and delivery; password reset/account recovery; session lifetime/admin MFA; account deletion/retention/reapplication; file storage provider/quota/retention; recovery beyond the accepted six-hour Phase 1 Neon history window; multiple administrators; and final migration/rollback boundary.
- No application code, schema, migration, test, dependency, environment, database, production configuration, or deployment was changed. No P3-MU implementation was started.
- Validation: `git diff --check` passed (Git emitted only LF-to-CRLF working-copy warnings for `docs/DEVELOPMENT_LOG.md` and `docs/TECHNICAL_ROADMAP.md`); a separate trailing-whitespace scan of all 14 reviewed documents passed. No test suite was run because this was documentation-only; no JavaScript files were changed for this task.

## 2026-11-16 — P3-MU Stage 0 specification reconciliation (prior to Decision A/B)

**Status:** Proposed. Documentation and repository audit only; multi-user implementation remains unapproved.

- Read `docs/AGENTS.md` and followed its documentation sequence. `docs/README.md` is absent. Reconciled the existing P3-MU source audit, migration plan, storage/API/file policies, Phase 1 records, roadmap, architecture, and relevant backend/frontend/auth/session/repository/test code.
- Verified the current app has only one environment-configured administrator; no account table, registration, status/role, password recovery, or admin account-management UI exists.
- Confirmed server-side decks/cards/reviews are global single-admin records without owner columns; only assignment brief workspaces carry a session-derived owner key. The owner-isolation integration test uses synthetic IDs and does not establish ownership for existing rows.
- Confirmed browser persistence and pointers are origin-wide and not account-scoped. Logout/401 handling does not clear all singleton app state or local records. Tutor history/materials and document/note source text are client-submitted; validation does not establish source ownership.
- Created `MULTI_USER_ARCHITECTURE_SPEC.md`, `MULTI_USER_TEST_PLAN.md`, and `MULTI_USER_SECURITY_REVIEW.md`; revised `MULTI_USER_MIGRATION_PLAN.md` and cross-linked the earlier `MULTI_USER_EXPANSION_SPEC.md`, `STORAGE_AUDIT.md`, `docs/architecture.md`, `TECHNICAL_ROADMAP.md`, and `TECHNICAL_DECISION_LOG.md`.
- At that stage, the brief's closed-beta scope was recorded as a target for specification only. Account identity, email/recovery, local-versus-server data scope, retention/deletion, admin recovery/session policy, migration/backfill, recovery cost, and rollout were Proposed or Unresolved. The later decision entries above supersede the earlier storage-scope/status statements; A-D are now approved, while implementation choices remain unresolved.
- No application code, schema, migration, test, dependency, environment value, database, production configuration, or deployment was changed. No production data was accessed. Verification: `npm test` passed with 59 passed, 0 failed, 1 skipped because `TEST_DATABASE_URL` is unset; `git diff --check` passed with line-ending warnings. No JavaScript files were touched, so no `node --check` was applicable. Source and test coverage claims are labeled by their evidence status.
- Open: obtain owner decisions listed in `MULTI_USER_ARCHITECTURE_SPEC.md` before implementation. Existing P4/P5 database route and production verification gaps remain open.

## 2026-11-16 — P3-MU multi-user architecture audit and specification

**Status:** Proposed. Audit/specification only; multi-user implementation is not approved.

- Read `docs/AGENTS.md` and followed its documentation order. `docs/README.md` is absent in this checkout. Reviewed the current roadmap, architecture, refactor rules, Phase 0/storage/API/file-security records, identity/session code, routes/controllers/repositories, migrations, frontend auth/state/persistence, AI/file workflows, tests, and deployment documentation.
- Confirmed the repository still implements one environment-configured administrator. There is no account table, registration/recovery flow, account status/role, admin account API/UI, or per-account ownership for decks/cards/reviews.
- Identified that the current authenticated-session gate is not multi-user authorization: decks/cards/reviews are global, while only assignment workspaces have a server-derived owner key. Most personal records, documents, and Tutor history are in one unscoped origin-wide IndexedDB store; user-facing state/preferences are not account-scoped.
- Recorded the client-supplied AI history/reference boundary, current admin/session behavior, ownership matrix, proposed lifecycle/schema/security model, staging/testing plan, legacy-admin preservation, and rollback risks in `docs/architecture/MULTI_USER_EXPANSION_SPEC.md` and `MULTI_USER_MIGRATION_PLAN.md`.
- Updated architecture, roadmap, API/file/storage security notes, and the decision log to label P3-MU as proposed. No source code, schema, dependencies, tests, environment values, database, or deployment were changed. No tests were run because this was documentation-only.
- P4/P5 gaps remain open: the dedicated `TEST_DATABASE_URL` route integration was previously skipped, production behavior is unverified, and actual pre-existing backup compatibility is unknown. This audit did not substitute another URL or claim those checks complete.
- Required administrator decisions are listed in the specification. Wait for explicit approval before implementation; do not begin P6.

## 2026-11-15 — P5 file handling and untrusted-content controls

**Status:** Partially implemented. Core P5 controls are implemented; browser-local deletion/undo is verified, but PostgreSQL route integration and compatibility of actual pre-existing backups remain Unverified.

- Read `docs/AGENTS.md` and the relevant architecture, storage, backlog, implementation, decision, and API security records. Completed the file-workflow audit before application edits; `FILE_SECURITY_AUDIT.md` retains the pre-implementation snapshot.
- Baseline was the verified P4 suite: 48 passed, 0 failed, 1 skipped. No P5 application code had changed before the audit.
- Added browser-side validation and processing ceilings for local PDF/TXT, assignment PDF/DOCX/TXT extraction, and JSON/backup imports. PDF processing is limited by signature, 10 MiB size, 500 pages, 30 seconds, and 2,000,000 extracted characters. DOCX processing is bounded to 4,096 entries and 16 MiB expanded XML.
- Kept assignment API contracts and storage behavior unchanged: server upload bytes are transient; existing owner-scoped metadata/text persist. Local document bytes remain in IndexedDB. No new dependency, schema, external service, OCR, object storage, or malware scanner was introduced.
- Full backup import/export now shares a 64 MiB ceiling; embedded document payloads are limited to 10 MiB and accepted only as PDF/TXT data with matching filename/type and safe opening checks. Notes and flashcard JSON reads are limited to 10 MiB.
- Updated generation/Tutor source prompts and message construction so untrusted content is JSON-serialized, angle-bracket escaped and delimited; Tutor catalogue/reference payloads use user-role messages, separated from system policy. This is defense in depth, not a guarantee of model obedience.
- Added focused tests for PDF signatures, page/text/time limits, DOCX decompression expansion, safe Blob MIME handling, backup payload validation, assignment upload signatures/metadata-only responses, assignment validator limits, and hostile prompt-boundary content.
- Initial implementation verification: full `npm test` passed **58 tests**, **0 failed**, **1 skipped**. The skipped `test/db.routes.test.js` reports `TEST_DATABASE_URL` is not set; its assignment deletion cases were not run. No other database URL was substituted. All 14 changed JavaScript/ES-module files passed `node --check`; `git diff --check` passed.
- Risks/open questions at initial implementation time: existing large backup files above 64 MiB are rejected and exports above that cap are refused; segmented backup support or a different cap requires usage evidence. Local IndexedDB deletion had not yet been tested in a browser. PDF.js remains CDN-hosted without SRI, provider retention is unknown, and no production verification was performed.
- Rollback requires reverting only the P5 frontend processing/import, AI prompt/message construction, tests, and P5 documentation; no database or persisted-record migration is required. P6 has not started; no commit or deployment was made.

## 2026-11-15 — P5 closure verification

**Status:** P5 remains Partially implemented; do not mark complete.

- Exercised document deletion in the integrated Chrome browser against the real frontend document UI and IndexedDB. Document-only deletion removed the IndexedDB record while preserving linked cards by user choice; deleting the document and linked cards removed both; undo restored both; expiry purged the undo snapshot while keeping deleted data removed and invoked the mocked card purge endpoint. Browser: Chrome 150 in Electron 43.8.6. The flashcard API was stubbed, so server persistence was not tested; no browser test was committed.
- Confirmed `TEST_DATABASE_URL` is absent from the current process environment and `.env`. Did not substitute `TEST_MIGRATION_DATABASE_URL`; PostgreSQL assignment deletion/ownership verification remains blocked.
- No backup files or backup fixtures were found in the repository and none were supplied. Added a regression test confirming a backup larger than 64 MiB is rejected before `file.text()` is called or existing records are mutated. Existing backups at or below the size ceiling still require valid v1 shape and current document limits; compatibility of real backups is unknown. Propose a versioned segmented/streamed format after measuring real backup sizes rather than silently relaxing limits.
- Updated the file security policy and audit to separate implemented, partially implemented, unverified, accepted-risk, and deferred status. No risk is recorded as formally owner-accepted. Malware scanning remains absent; PDF.js remains CDN-hosted without SRI; AI provider retention remains unverifiable.
- Verification: full `npm test` passed **59 tests**, **0 failed**, **1 skipped** (60 total). Direct `node --test test/db.routes.test.js` also skipped with the exact blocker that `TEST_DATABASE_URL` is not set; no database URL was substituted. The new oversized-backup regression passed. `node --check` passed for all **38** changed JavaScript/ES-module files; `git diff --check` passed. No database connection, production action, deployment, or P6 work was performed.

## 2026-11-15 — P4 provider authentication correction and verification

**Status:** P4 completed for the existing API and single-admin scope; at that point, P5 had not started.

- The user supplied authorization to implement P4 — API Request Validation and Security Policy. Read `docs/AGENTS.md` and the required development, roadmap, architecture, refactoring, backlog, implementation, decision, and storage documents in the prescribed order; `docs/README.md` is absent.
- Current branch is `main`. The worktree already contains uncommitted P1–P3 changes; these are being preserved. An unrelated untracked `docs/AGENTS.zip` is not part of P4.
- Pre-change `npm test`: 40 passed, 0 failed, 1 skipped (`TEST_DATABASE_URL` is unset). Existing frontend ES-module warnings remain.
- Inventoried all 28 current API endpoints and documented auth, CSRF, content type, request bounds, validation, throttling, and error policy in `docs/architecture/API_SECURITY_POLICY.md`.
- Added dependency-free request-shape and field validation, bounded PostgreSQL ID checks, safe parser/unexpected-error handling, consistent JSON API 404s, and reduced provider/request log details to non-sensitive diagnostic metadata. Preserved existing session, CSRF header, cookie, Helmet/CSP, upload, same-origin, and rate-limit contracts.
- Updated the Tutor request projection to send only supported history fields while retaining prior filtering and truncation of local history metadata.
- Added `test/request-security.test.js` with request-level coverage for authentication, CSRF, malformed and oversized bodies, allowlists and invalid fields, upload boundaries, AI provider failure redaction, and unknown API paths/methods.
- Follow-up review found that forwarding an upstream AI-provider 401 caused the frontend API client to treat the provider credential failure as an expired StudyBuddy session. Updated `backend/services/ai-content.js` to map only upstream 401/403 to sanitized 502; StudyBuddy auth remains 401. Existing quota (503) and request-size (413) handling is unchanged; other statuses were not broadly remapped.
- Updated the local mock-provider tests to cover upstream 401 and 403, redaction of provider messages and echoed credentials, genuine unauthenticated StudyBuddy API 401, and the frontend unauthorized callback remaining untouched for the provider response.
- Focused request-security tests: **8 passed, 0 failed**. Full `npm test`: **48 passed, 0 failed, 1 skipped**. The skipped test is PostgreSQL route integration. Running `node --test test/db.routes.test.js` confirmed the exact blocker: `TEST_DATABASE_URL` is absent from both the process environment and local `.env`. No other database URL was substituted; route integration remains Unverified.
- `node --check` passed for every changed JavaScript file; `git diff --check` passed. Existing Node ES-module warnings remain. Production behavior is unverified.
- Risks: previously ignored unknown fields are now rejected. Deployment must verify the configured one-proxy trust assumption; rate limits remain per-process. No P5 implementation was started.
- No dependencies, schema/data, production configuration, or deployment were changed. Existing application workflows passed the available regression suite; no P5 work was started.

## 2026-11-14 — P2 recovery drill and P3 ownership boundaries (historical snapshot)

**Status:** P3 implemented for the current single-admin scope; multi-user authorization remains Unresolved and disabled. P2 application-data recovery remains Unverified.

- The user directed using the available Neon recovery window for P2 and proceeding to P3. The test project is on the Neon Free plan with a six-hour history window and no scheduled snapshots.
- Created a time-bounded snapshot from within the history window and restored it to a separate test branch. The branch became ready in approximately 108 seconds. Its `neondb` public schema was empty, so application tables, records, auth behavior, and end-to-end service RTO could not be verified.
- Restored the test project's default to the original branch (`br-square-sound-zacgodnr`, `production`) and restored its original branch name after the snapshot restore created a new root/default branch. The temporary restore branch and snapshot have recorded expiration times in `DATABASE_RECOVERY_RUNBOOK.md`. No production project or application data, plan, or history settings were changed.
- Existing P3 work was reviewed and kept within the current single-admin contract: authenticated session owner IDs are server-derived and validated; mismatched sessions are invalidated; assignment brief controllers now use only the authenticated session owner; client-supplied owner IDs are ignored.
- Added request middleware tests and a dedicated PostgreSQL owner-isolation case using synthetic owner IDs. Deck/card/review rows remain single-admin global data without owner columns; no multi-user access or schema migration was introduced.
- Tests: focused auth 9/9; `npm run test:db-migrations` 10/10; full `npm test` 40 passed, 0 failed, 1 skipped because `TEST_DATABASE_URL` is unset. Syntax and `git diff --check` passed.
- Multi-user product scope remains unresolved after the clarification prompt was canceled. Preserve single-admin behavior; do not enable multi-user access or add owner columns without explicit product/migration approval.

## 2026-11-14 — Phase 1 authorization, P1 implementation and verification

**Status:** P1 completed; P2 partially implemented; P3 implemented for single-admin scope

- Read available agent instructions and relevant architecture, Phase 0, storage, backlog, and decision-log documents. `docs/README.md` referenced by `docs/AGENTS.md` is absent in this checkout.
- User approved Phase 1 — Core Infrastructure and Security and selected a safe `.env.example`; AI credentials remain optional at startup and required only when AI features are used.
- Branch/worktree baseline: branch `main`, clean before authorization-record changes; HEAD `a0d3d3f`.
- Baseline `npm test`: 24 passed, 0 failed, 1 skipped (PostgreSQL integration skipped because `TEST_DATABASE_URL` is unset). Existing module-type warnings appeared for frontend ES modules.
- P1 inspection found configuration reads distributed across the server, app, database, auth and AI layers; `DATABASE_URL` is required at database-pool import, production startup requires admin username/hash/session secret, AI configuration is validated only when AI is called, model/fallback/port have defaults, and `.env.example` is absent although `backend/README.md` instructs contributors to copy it.
- Added shared startup/database environment validation and a blank-placeholder `.env.example`; wired both the app startup and PostgreSQL pool to the shared contract without making AI settings mandatory.
- Updated root/backend setup instructions and the P1 backlog, decision log, and implementation log. No database schema/data, dependencies, APIs, production settings, or deployment behavior were changed.
- Focused environment tests: 6 passed. Full `npm test`: 30 passed, 0 failed, 1 skipped (dedicated PostgreSQL integration skipped because `TEST_DATABASE_URL` is unset). JavaScript syntax checks and `git diff --check` passed. Existing ES module warnings remain.
- Security/compatibility: secrets remain blank in the template; production auth validation and database requirement are preserved; non-production session-secret fallback remains; AI stays optional until an AI request.
- Rollback: revert the P1 source/template/documentation changes; no data or production configuration was touched.
- Outstanding: P2 migration/recovery strategy and dedicated non-production DB verification remain pending. Production deployment/database operations remain unauthorized.

## 2026-11-14 — P2 migration and recovery inspection

**Status:** Inspection complete; owner decisions recorded before implementation

- Confirmed `db/migrate.js` executes unversioned `db/schema.sql`; the schema includes an idempotent-intent legacy cards-to-decks backfill but has no ordered migration history or ledger.
- Confirmed integration-test safety behavior: `test/db.routes.test.js` refuses to run if `TEST_DATABASE_URL` equals `DATABASE_URL`. At inspection time no dedicated migration test database was configured, so no migration, data mutation, or restore test was run.
- No production database, credentials, user data, Neon plan settings, or backup settings were accessed. Current backup/PITR capabilities remain unverified.
- Recorded evidence and decision options before requesting owner input. The owner subsequently approved dependency-free numbered SQL migrations and provisional managed recovery targets.
- No production actions or database resource changes were authorized.

## 2026-11-14 — P2 migration runner implementation

**Status:** Partially implemented; migration integration passed and snapshot restore was exercised, but application-data recovery and end-to-end RTO remain Unverified

- Implemented the approved dependency-free migration architecture: frozen `0001_initial_schema.sql`, PostgreSQL version ledger, normalized SHA-256 checksums, sequence validation, transactional execution, advisory locking, status/up/adopt commands, and strict baseline verification. Application startup remains migration-free.
- Existing baseline adoption records version 0001 only after checking required tables, exact expected columns/types/nullability, constraints, and indexes; it does not execute baseline SQL. Inconsistent or unexpected schema objects are refused.
- Added a separate integration suite for fresh initialization, existing-database adoption/data preservation, repeated and ordered execution, rollback, checksum mismatch, advisory-lock serialization, inconsistent-schema rejection, and fresh/adopted schema convergence. It requires a dedicated test database and is intentionally not merged into unit-test execution.
- Added `DATABASE_RECOVERY_RUNBOOK.md` with the approved recovery process and the currently accepted six-hour Neon Free history window. Application-data recovery and end-to-end RTO remain Unverified.
- Initial verification: `npm test` passed with 36 passed, 0 failed, 1 skipped (database routes integration; `TEST_DATABASE_URL` unset). Migration unit tests: 6 passed. `npm run test:db-migrations` initially skipped because `TEST_MIGRATION_DATABASE_URL` was unset. No production database, production data, or production service was accessed.
- Follow-up: The user confirmed the configured Neon `neondb` is a separate test database. Removed the unnecessary database-name prefix restriction while retaining PostgreSQL, production-mode, and configured application-database identity checks; the suite only creates/drops a generated isolated schema. The Neon pooled endpoint rejected the startup `search_path` option before migration SQL ran, so the suite now requires a direct endpoint.
- A populated database URL was found in `.env.example` and reset to a blank placeholder. Keep the connection string only in ignored `.env`; rotate the test credential if the populated template value was real.
- PostgreSQL integration exposed newer PostgreSQL `NOT NULL` constraint entries during baseline verification and test assumptions about destructive migration ordering/rollback wording. Updated the verifier to rely on column nullability metadata rather than treating `NOT NULL` catalog entries as independent unexpected constraints; corrected integration expectations. The full integration suite then passed all 8 cases, including adoption/data preservation, rollback, locking, checksums, and fresh/adopted convergence. It only created/dropped the uniquely named isolated test schema.
- Latest `npm test`: 36 passed, 0 failed, 1 skipped. `npm run test:db-migrations`: 8 passed, 0 failed, 0 skipped. `node --check` and `git diff --check` passed. No dependencies were added.
- Neon project `studybuddy-test` has a six-hour Free-plan history window and no scheduled snapshots. The user directed use of this available window for P2. A historical snapshot restored to a separate test branch in approximately 108 seconds; the restored database was empty, so application data recovery and full RTO remain Unverified. The original default branch was restored; no recovery settings or production resources were changed.
- P3 proceeds under the existing single-admin model. Multi-user access, data ownership migration, plan upgrades, and any production actions remain unauthorized without separate approval.

## 2026-11-14 — Phase 0 review corrections

**Status:** Implemented (documentation corrections); production/runtime claims remain Unverified

- Corrected the Phase 0 system, feature, storage, and gap analyses against the actual repository, including migration history, deployment artifacts, test-layer limitations, Tutor behavior, local retrieval, and current storage ownership.
- Replaced the proposed Phase 1 backlog with a dependency-aware Core Infrastructure and Security proposal, as identified by the supplied Stage 12 review. Updated the refactoring plan and technical roadmap to keep Phase 1 distinct from later AI architecture work.
- Expanded the decision log with explicit statuses and unresolved blueprint decisions. Added `docs/architecture/PHASE_0_REVIEW_RESPONSE.md`.
- Confirmed during inspection that storage uses the native IndexedDB API (not the `idb` package), `.env.example` is absent, and the checked-in feature module line counts differ from the submitted review.
- No application code, prompts, APIs, schema, dependencies, or production services were changed.
- Verification: inspected relevant code/docs and repository inventory. No tests were rerun because this change is documentation-only; the latest prior `npm test` run reported 24 passed, 0 failed, 1 skipped (dedicated `TEST_DATABASE_URL` unavailable).
- Open: production smoke/backup verification, browser E2E, database integration, and independent access to all twelve blueprint source documents remain outstanding. Phase 1 requires explicit approval.

## 2026-11-10 — Groq AI provider migration

**Status:** Implemented

- Replaced active Ollama calls with one OpenAI-compatible AI service, Groq model fallback on rate limits, per-model cooldowns, and token-budget protection.
- Added an authenticated AI health endpoint and documented the required `AI_*` environment variables, local check, and Render settings.
- Removed the unused Ollama transport and `node-fetch` dependency; the OpenAI SDK requires Node.js 22 or newer.
- Preserved Tutor step-by-step assignment guidance and frontend rendering.
- Verification: `npm test` passed; AI fallback and budget behavior passed mock-provider checks. The database integration test was skipped because `TEST_DATABASE_URL` was not set.
- Open: `.env.example` was already deleted in the worktree and was left deleted at the user's request. The assignment-brief UI's existing Ollama wording remains unchanged because frontend files were out of scope.

## 1. Project baseline

- Live application: https://studybuddy2-r2i6.onrender.com/
- Repository: https://github.com/KiplangatEzra06/StudyBuddy
- Planning baseline: November 2026.
- Product direction: all-in-one learning workspace.
- AI direction: adaptive and context-aware.
- Experience direction: hybrid.
- December direction: reimagine the complete product experience.

Repository documentation describes an Express/Node backend, native JavaScript ES-module frontend, Neon PostgreSQL, `pg`, server-side sessions, Render deployment, and Groq through an OpenAI-compatible AI service. It also documents a mixture of PostgreSQL persistence and IndexedDB persistence. Verify these details against current code before relying on them.

## 2. Current priorities

1. Audit current storage and module boundaries.
2. Establish a clear data ownership model.
3. Move durable learning data toward cloud persistence safely.
4. Preserve existing feature behavior during refactoring.
5. Improve AI tutor context and learning workflows.
6. Stabilize and prepare for the December UX transformation.

## 3. Decision register

| Date | Decision | Rationale / impact |
|---|---|---|
| 2026-11 | Product identity: all-in-one learning workspace | Connect organization, learning, practice, and reflection |
| 2026-11 | AI tutor: adaptive | Use relevant learning context rather than generic chat alone |
| 2026-11 | Experience: hybrid | Combine a personal workspace with focused feature workspaces |
| 2026-11 | December: reimagine | Revisit journeys and information architecture before visual implementation |
| 2026-11 | Storage: cloud-first | Improve durability and support independent user data |
| 2026-11 | Early testing: one primary tester | Keep testing practical while validating multi-user isolation technically |

Add exact dates and rationale when decisions are finalized.

## 4. Milestone plan

| Period | Focus | Expected evidence |
|---|---|---|
| Nov 9–15 | Audit and architecture | Feature map, storage inventory, defect list, migration plan |
| Nov 16–22 | Module separation and storage pilot | Cloud-backed pilot, migration verification, ownership tests |
| Nov 23–29 | AI tutor and integrations | Context-aware workflows, persisted conversations, generation review |
| Nov 30 | Stabilization | Regression results, production smoke test, release notes |
| December | UX reimagination | UX audit, flows, wireframes, design system, implementation plan |

## 5. Defect register

| ID | Issue | Severity | Status | Evidence / notes |
|---|---|---|---|---|
| SB-001 | Populate during the November audit | — | Open | Record reproducible steps and affected workflow |
| SB-002 | Populate during the November audit | — | Open | Record expected vs actual behavior |

Do not leave vague defects in the register. Include steps to reproduce, expected behavior, actual behavior, environment, and relevant logs.

## 6. Work entry template

Copy this section for each meaningful work session.

### YYYY-MM-DD — Short title

**Goal:**

What outcome was targeted?

**Changes made:**
- Files/modules changed
- Schema/API changes
- UI or workflow changes

**Verification:**
- Tests run
- Manual workflows checked
- Production behavior checked, if deployed

**Results:**

What passed? What failed?

**Risks / follow-up:**
- Known limitations
- Migration or compatibility concerns
- Next action

## 7. Release checklist

### Before deployment
- [ ] Review changes and environment variables.
- [ ] Confirm database migrations are safe and ordered.
- [ ] Run automated tests.
- [ ] Verify authentication and ownership checks.
- [ ] Confirm existing core workflows still work.
- [ ] Check error handling and logs.
- [ ] Update relevant documentation.

### After deployment
- [ ] Confirm the service starts successfully.
- [ ] Sign in and sign out.
- [ ] Create, edit, and retrieve representative records.
- [ ] Refresh and start a new session to verify persistence.
- [ ] Verify user data isolation where multi-user access is enabled.
- [ ] Test critical feature integrations.
- [ ] Record deployment version, date, and outcome.

## 8. Evidence discipline

A repository test result is not proof that the live deployment works. A screen existing is not proof that its workflow is complete. Mark claims as implemented only when supported by code inspection and an appropriate test. Record unverified behavior explicitly.

### 2026-11-17 — Migration and test isolation remediation

**Goal:**

Address independent-review findings for migration destination binding,
database integration-test isolation, and migration baseline adoption checks.

**Changes made:**
- Added exact migration destination matching by PostgreSQL host, port, and database name, with a separate required production identity anchor.
- Added fail-closed test database identity checks and generated-schema isolation to both PostgreSQL integration suites.
- Made baseline adoption verification compare defaults, identity generation, complete index definitions and options, constraints, sequence ownership/configuration, and next-value safety.
- Documented per-target configuration and explicitly skipped/blocked/passed integration-test states.
- No application schema, account schema, or production configuration changes.

**Verification:**
- `npm test`: 85 passed, 0 failed, 2 skipped. The route database suite was skipped because `TEST_DATABASE_URL` was unset; the migration integration suite was blocked because its URL was present but its expected identity configuration was incomplete. Both refused before connecting.
- Focused migration, identity, schema-initialization, and adoption tests: 32 passed, 0 failed.
- `node --check` passed for all changed JavaScript files; `git diff --check` passed.
- No PostgreSQL integration test ran because neither target identity was independently verified.
- No migration, baseline adoption, deployment, or production operation is run.

**Results:**

Local unit and request checks passed. Live staging, test, and production database identities remain unverified in this task.

**Risks / follow-up:**
- The production identity anchor must be populated from owner-verified configuration independently of the connection URL.
- `TEST_MIGRATION_DATABASE_URL` is present in the local environment, but the required test identity fields are absent. Do not execute it until the URL's database/project/branch is independently confirmed and its exact identity is configured.
- Database integration suites remain skipped or blocked unless explicitly configured and verified; passing unit tests do not establish live database compatibility.
