# StudyBuddy Technical Roadmap

**Version:** 0.1

**Planning baseline:** November 2026

## 1. Purpose

This document records the technical baseline, target architecture, implementation sequence, and quality requirements for StudyBuddy. Verify all baseline details against the current repository before making changes; documentation and deployed behavior can drift.

## 2. Known repository baseline

The repository documentation describes the following stack and structure:

- Node.js and Express backend.
- Native JavaScript ES modules on the frontend; no frontend build step is documented.
- Neon PostgreSQL accessed through `pg`.
- `express-session` with `connect-pg-simple` for server-side sessions.
- Render deployment.
- Provider-agnostic OpenAI-compatible AI integration using Groq.
- Backend organization around routes, controllers, services, and repositories.
- Frontend feature modules with shared services and an event bus.

Documented PostgreSQL data includes flashcard decks/cards, review records, and login sessions. Browser IndexedDB (`margin-db`, `kv` store) is documented for documents, notes, quiz results, timer sessions, classes, assignments, and tutor conversations.

The application uses a single-admin login configured with `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH`. Multi-user authorization is not enabled. The server-authoritative private-workspace and same-profile isolation target is approved in the P3-MU specifications, but implementation, remaining account decisions, and migration require separate authorization.

## 3. Architecture goals

1. Establish clear ownership of data and business rules.
2. Keep HTTP concerns out of business logic.
3. Make persistence replaceable behind repository interfaces.
4. Enforce user-level data isolation on the server.
5. Provide explicit validation and consistent error handling.
6. Keep frontend feature modules independent where possible.
7. Make migrations reversible or safely recoverable.
8. Preserve existing workflows while moving data and responsibilities.

## 4. Target logical architecture

```text
Browser
  ├── Application shell and navigation
  ├── Feature modules
  │    ├── Notes
  │    ├── Documents
  │    ├── Courses and assignments
  │    ├── Flashcards
  │    ├── Quiz
  │    ├── AI Tutor
  │    ├── Calendar
  │    └── Focus and progress
  └── API client
          |
          v
Express API
  ├── Routes and middleware
  ├── Controllers (HTTP translation)
  ├── Services (business rules)
  ├── Repositories (data access)
  └── Integrations (AI and external services)
          |
          v
PostgreSQL
```

This is a logical target, not a mandate to introduce new infrastructure. A modular monolith is appropriate until real scale or operational needs justify more.

## 5. Storage strategy

### 5.1 Target direction

The approved P3-MU target is PostgreSQL/backend authority for all private workspace records. Browser storage may provide only account-scoped caches, drafts, temporary state, and explicitly designed offline queues; it is not authoritative. This target is approved architecture, not implemented behavior.

### 5.2 Suggested data domains

- Users and authentication
- Courses and course membership/ownership
- Notes
- Documents and document metadata
- Assignments and deadlines
- Flashcard decks, cards, and review events
- Quizzes, questions, attempts, and results
- Tutor conversations and messages
- Study sessions and timer records
- User preferences

Use stable IDs, timestamps, ownership fields, and explicit relationships. Avoid duplicating the same source of truth across unrelated tables.

### 5.3 Multi-user isolation

Every user-owned record must be scoped to an authenticated user, directly or through a parent record with verified ownership.

For every read, update, and delete:
- derive the user identity from the authenticated server session;
- enforce ownership in the service/repository query;
- do not trust a client-supplied `user_id`;
- return a safe not-found or forbidden response without leaking another user's data;
- test cross-user access attempts.

### 5.4 Migration approach

1. Inventory IndexedDB stores and actual record shapes.
2. Identify canonical entities and relationships.
3. Add database schema and migrations.
4. Implement server repositories and validated API endpoints.
5. Build an import path for existing browser records.
6. Make imports idempotent using stable identifiers or migration keys.
7. Verify record counts and representative content.
8. Keep a recovery/export path until migration is proven.
9. Switch reads/writes in controlled stages.
10. Remove obsolete local persistence only after verification and a documented rollback decision.

Do not clear IndexedDB as part of a migration until the cloud copy has been verified.

## 6. November implementation roadmap

The dated sequence below is a planning baseline, not evidence of completed work or authorization to deploy. The user-provided Stage 12 review identifies the approved Phase 1 scope as **Core Infrastructure and Security**; this takes precedence over the earlier proposed Notes cloud-persistence pilot and AI-tutor-first ordering below. The user approved Phase 1 implementation on 2026-11-14. Work must follow `docs/architecture/PHASE_1_BACKLOG.md`; unresolved technical decisions and production actions still require separate approval. The underlying twelve-stage source files were not found in the repository and should be added or linked for future independent verification.

### Nov 9–15: audit and design
- Map every feature to its frontend module, API route, service, repository, and storage location.
- Verify the live app's critical workflows.
- Identify duplicate business logic and direct database/browser-storage access.
- Document current schemas and data shapes.
- Prioritize storage and module separation.
- Write migration and rollback plans.

**Exit criteria:** an evidence-based architecture map, prioritized defect list, and approved migration sequence.

### Phase 1: core infrastructure and security
- Establish canonical configuration and safe setup.
- Decide on migration history and backup/recovery before schema expansion.
- Define identity, authorization, data ownership, API validation, and secure file handling.
- Establish privacy, logging/monitoring, test/CI, and deployment verification foundations.
- Phase 1 preserves the current runtime behavior. The separately approved P3-MU target requires a reviewed, separately authorized owner-scoped migration of private local domains; do not treat existing browser-local storage as the target architecture.

**Exit criteria:** approved security/infrastructure policies are implemented and verified on non-production systems; see the dependency-aware backlog and do not infer production readiness from documentation alone.

### P3-MU — Multi-user closed beta (Decisions A-D approved; staging prep authorized; Stage 2 account work not started)

- Decisions A/B approve a PostgreSQL-authoritative private workspace and same-browser-profile account isolation using immutable server identities. Decisions C/D approve pending registration/active-only access and an isolated staging beta for the administrator plus approximately 3-4 testers, with production held for separate release approval. Browser storage is only an account-scoped cache; local namespaces do not protect against unrestricted access to the same OS account and developer tools.
- Preserve the current single-admin runtime until Stage 2 is separately authorized and remaining technical dependencies are resolved: email delivery, object-storage provider/quotas, session inactivity timeout, administrator authenticator recovery, deletion/retention deadlines, independent backup storage/scheduling/alerting, and a populated restore with measured recovery time.
- The architecture, migration, test, and security specifications are in `architecture/MULTI_USER_ARCHITECTURE_SPEC.md`, `architecture/MULTI_USER_MIGRATION_PLAN.md`, `architecture/MULTI_USER_TEST_PLAN.md`, and `architecture/MULTI_USER_SECURITY_REVIEW.md`; `architecture/MULTI_USER_EXPANSION_SPEC.md` retains the source audit.
- `architecture/P3_MU_FINAL_DECISION_RESOLUTION.md` is the single approval reference for recommended defaults, unresolved decisions, and the staging implementation entry criteria.
- Do not enable multiple accounts until every private resource is owner-scoped in PostgreSQL, all APIs enforce ownership, legacy data is safely imported, and the same-profile PostgreSQL/browser acceptance tests pass.
- Keep P4/P5 database and production verification gaps open. This proposal does not authorize migration, deployment, or P6 work.
- **Stage 1 staging safety preparation:** project-owner-confirmed Render service `studybuddy-staging` (free plan, Oregon) and Neon project `studybuddy-staging` (free plan, `aws-eu-west-2`), with production on separate Neon project `StudyBuddy`. The owner reports a synthetic staging create/read/delete test passed, a Neon `ci-test` branch is created for `TEST_DATABASE_URL`, and staging is pinned to Node 22 through Render `NODE_VERSION`. These external settings and the smoke test were not independently inspected from this repository. No production resource was changed.
- **Risks and remaining checks:** `main` auto-deploys to production. Render services `StudyBuddy` and `StudyBuddy-1` also auto-deploy from `main`, and their database targets remain unverified. Render previously selected Node 26 because the engine requirement allowed newer versions. PostgreSQL integration tests against `ci-test` and production-wiring checks for those two services remain not done.
- **Next:** P3-MU Stage 2 may begin only with separate authorization: account schema, immutable account IDs, `pending`/`active`/`rejected`/`suspended` lifecycle, and session-derived ownership. Development and verification must remain on `staging`, using staging resources and synthetic data only. Do not copy production data or deploy production changes.

**Exit criteria:** remaining decisions resolved, separate implementation authorization, staging-only migration rehearsal, verified legacy-admin/data preservation, cross-account API and same-profile PostgreSQL/browser tests, and explicit beta deployment authorization.

### Subsequent AI tutor and connected-learning work (requires separate approval)
- Separate provider integration from tutor business logic.
- Add context selection and clear context boundaries.
- Implement or refine tutor modes where feasible.
- Explore quiz and flashcard generation from selected materials.
- Persist tutor conversations reliably.
- Add safeguards for timeouts, malformed model output, and provider failure.

**Exit criteria:** tutor workflows are predictable, errors are handled, and generated study content can be reviewed before saving.

### Stabilization (requires deployment approval)
- Run regression tests.
- Verify production workflows.
- Review logs and known defects.
- Record release notes and December redesign prerequisites.

## 7. Phase 1A Tutor, learning-event and indexing specification

### 7.1 Authority and status

- **Approved:** the requirements in this section are derived from the supplied November 2026 reconciliation task and decisions already recorded in repository specifications.
- **Implementation:** code implementation is not part of this documentation reconciliation task.
- **Missing source limitation:** the consolidated Draft v2.0, UX v1.2, Blueprint 03, Blueprint 11 and Blueprint 12 files could not be located in the repository or available workspace. Any conflict with those sources must be resolved by reviewing the missing originals.

Authoritative repository decisions for this phase:

- UI and interaction: `UI_UX_BLUEPRINT.md`
- Tutor and feature behavior: `FEATURE_SPECIFICATIONS.md`
- Architecture and storage: `architecture/STORAGE_AUDIT.md` and `architecture/MULTI_USER_ARCHITECTURE_SPEC.md`
- Security and file boundaries: `architecture/API_SECURITY_POLICY.md` and `architecture/FILE_SECURITY_POLICY.md`
- Phase sequencing: `architecture/PHASE_1_BACKLOG.md`

### 7.2 Tutor contract

Implement one adaptive Tutor with four selectable modes: Explain, Study, Practice and Revise. Do not create separate AI systems or selectable activity modes.

Activity context modifies the approach:

| Activity | Explain/Study | Practice/Revise |
|---|---|---|
| Assignment | Guided concept explanation and next-step walkthrough | Hint-first attempt support and constructive feedback |
| Quiz | Explain relevant concepts | Questions, review and mistakes |
| Flashcards | Connect and explain concepts | Recall prompts and review |

Assessment mode is opt-in for one assessment, displayed visibly and logged when switched off. It starts with hints, requests a learner attempt and provides feedback. It is guidance, not enforcement.

### 7.3 Retrieval and context contract

Resolve scope before retrieval:

1. selected passage;
2. open document;
3. active study set;
4. active topic;
5. active course;
6. general academic knowledge.

Use the narrowest applicable scope and never widen it without explicit learner approval. General knowledge must be labelled as not grounded in learner materials. Exclude materials restricted from external-AI sending before provider assembly.

Provider payloads contain only relevant retrieved content and the learner question plus required system instructions. Store immutable context snapshots on each message. Citation output must resolve to verified material chunk and source-span metadata.

### 7.4 Learning events

The minimum event foundation for Phase 1 includes:

- material opened;
- material finished;
- flashcard reviewed;
- quiz attempted;
- Tutor question asked;
- assignment step completed;
- study session started;
- study session ended.

Broader references include note created, question answered, focus session finished and task completed. Preserve these as overlapping event names until finalized taxonomy/version decisions are approved.

The minimum common event structure:

- owner;
- timestamp;
- event type;
- relevant entity references;
- schema version.

Events are append-only. Subtype names and payload schemas remain unresolved; do not infer mastery or sensitive traits from event data.

### 7.5 Persistence and indexing

PostgreSQL/Neon is authoritative. IndexedDB is an account-scoped cache or limited offline outbox. It is not an independent source of truth.

Conversations and messages are persistent owned records. A message stores an immutable context snapshot and source references. Tutor panel and Learning Studio share one conversation store.

Material processing lifecycle:

- Uploaded
- Processing
- Indexed
- Ready

Failure states:

- Failed
- Reprocessing
- Archived

Ready requires extraction, chunking, embedding and verified citation anchors. Material versions, chunks and source anchors must carry stable references.

Required material metadata:

- content hash;
- version;
- chunk identifiers;
- page/character-range anchors;
- embedding model;
- embedding model version;
- embedding dimension;
- processing status;
- failure reason;
- external-AI restriction.

OCR remains out of scope for v1.

### 7.6 Phase 1 acceptance matrix

| ID | Acceptance criterion | Required test |
|---|---|---|
| P1A-01 | Four Tutor modes are available | Frontend configuration and backend mode-validation tests |
| P1A-02 | Activity behaviours operate within approved modes | Activity-context prompt/route tests |
| P1A-03 | Assessment mode starts hint-first and logs disabling | Browser state test plus append-only event test |
| P1A-04 | Tutor questions generate learning events | Mock-provider and event-persistence tests |
| P1A-05 | Material opening/finish generate events | Material lifecycle integration tests |
| P1A-06 | Flashcard reviews and quiz attempts generate events | Feature and event integration tests |
| P1A-07 | Assignment step completion generates events | Assignment workflow test |
| P1A-08 | Learning events cannot be updated/deleted through supported APIs | Append-only authorization and repository tests |
| P1A-09 | Indexed processing creates chunks and citation anchors | Processing unit/integration test |
| P1A-10 | Ready is assigned only after all indexing steps succeed | State-transition tests |
| P1A-11 | Failed processing exposes a reason and retry | UI and processing retry tests |
| P1A-12 | Retrieval scope is fixed before retrieval | Scope-policy and provider-payload tests |
| P1A-13 | Message context snapshots are immutable | Persistence update/delete test |
| P1A-14 | Citations resolve to verified source spans | Citation integration test |
| P1A-15 | Tutor panel and Learning Studio share one conversation store | Navigation/browser integration test |
| P1A-16 | Existing workflows remain compatible | Focused and full regression suites |

## 8. AI integration architecture

Keep the AI provider behind a service interface. The application should not make provider-specific assumptions throughout feature code.

Recommended flow:

1. Feature requests assistance with a selected task.
2. Context service gathers only authorized, relevant material.
3. Prompt builder assembles instructions and context.
4. Provider adapter sends the request.
5. Response parser validates the output shape.
6. Tutor service returns a normalized response.
7. Conversation repository persists the interaction.

Handle rate limits, timeouts, provider errors, empty responses, and malformed structured output. Never treat model output as trusted executable code or as authoritative application data.

## 8. Security and privacy baseline

- Hash passwords using a suitable password-hashing algorithm.
- Keep secrets in environment variables; never commit credentials.
- Use secure session cookie settings appropriate to deployment.
- Validate and normalize all input on the server.
- Apply authorization checks to every user-owned resource.
- In the current single-admin model, derive the server owner ID from the configured admin username and reject any authenticated session whose stored owner ID does not match it.
- Use parameterized SQL.
- Limit upload types and sizes; validate actual file content where possible.
- Avoid logging passwords, session tokens, or private learning content unnecessarily.
- Apply sensible rate limits to authentication and expensive AI endpoints.
- Provide data export and deletion behavior consistent with the product's policy.

## 9. Testing strategy

- Unit tests for services and domain rules.
- Repository tests against a test database.
- API tests for validation, authorization, and error handling.
- Migration tests using representative old records.
- Frontend tests for critical interactions.
- End-to-end checks for sign-in, create/edit/delete, refresh persistence, and cross-feature workflows.
- Production smoke tests after deployment.

The developer may be the only short-term tester, but tests must simulate multiple users to validate isolation.

## 10. Definition of done

A change is complete only when:
- expected behavior is specified;
- validation and failure states are handled;
- data ownership and persistence are correct;
- existing relevant workflows still work;
- tests cover the critical path and important edge cases;
- documentation is updated;
- production behavior is checked after deployment where applicable.

## 11. Technical decision register

For each major decision, record: date, decision, alternatives considered, rationale, consequences, migration impact, and status. Do not silently change the storage model, authentication model, or module boundaries.

### 2026-11-14 — P2 migration and recovery (partially implemented)

- **Evidence:** The former `db/migrate.js` executed the unversioned `db/schema.sql`, including a legacy-card backfill. Production schema and Neon backup-plan capabilities remain unverified.
- **Migration alternatives considered:** keep the existing whole-schema runner; dependency-free numbered SQL plus a ledger; add a migration library.
- **Decision:** User approved dependency-free numbered SQL migrations, checksums, transactions where supported, advisory locking, and explicit status/up/adopt commands. Existing-database adoption must strictly verify the baseline and record it without executing migration SQL.
- **Recovery alternatives considered:** Neon-managed recovery, logical backups, hybrid, or defer.
- **Decision:** The user directed using the available Neon Free-plan history window (six hours) for Phase 1 and proceeding to P3. Keep the RTO ≤1 business day as an unverified target; do not add paid infrastructure or another provider without separate approval.
- **Verification:** Migration database integration passed. A snapshot from within the history window restored to a separate test branch, ready in approximately 108 seconds. The restored database was empty, so application-data recovery and end-to-end RTO remain Unverified. The project default was restored to its original branch; the temporary restore resources expire automatically.
- **Status:** Partially implemented; application-data recovery and full RTO remain Unverified. No production operation is authorized.

### 2026-11-14 — P3 single-admin ownership boundary

- **Decision:** Preserve the existing single-admin product and define its ownership boundary; defer multi-user authorization pending a separate product decision.
- **Implementation:** Protected API identity is derived from and validated against the server-side session. Assignment workspace queries scope rows by the session-derived owner. Decks, cards, and reviews remain singleton-admin data without per-row ownership.
- **Consequences:** No schema migration, user table, login/API contract change, or multi-user access was introduced. A configured username change invalidates sessions carrying the previous derived owner identifier.
- **Verification:** Middleware tests cover forged owner IDs and mismatched session owners; PostgreSQL integration verifies assignment-brief isolation between two synthetic owner IDs. Full regression and migration integration suites pass.
- **Status:** Implemented for the single-admin scope; multi-user expansion remains Unresolved and disabled.
