# StudyBuddy Multi-User Architecture Specification

**Status:** Decisions A-D are Approved; implementation and remaining design choices are not approved.

Final approval reference: [P3_MU_FINAL_DECISION_RESOLUTION.md](./P3_MU_FINAL_DECISION_RESOLUTION.md). Recommended defaults remain pending owner approval.

**Specification audit:** 2026-11-16
**Scope:** Closed beta for the current administrator and approximately 3–4 independent testers. This specification does not authorize implementation, database changes, infrastructure changes, or deployment.

## 1. Target and constraints

Each tester must have an independent login and private workspace, including study records, documents, and AI context. Registration is approval-gated; a new account is not usable until an administrator activates it.

### Approved architectural decisions (2026-11-16)

**A — Server-backed workspace.** The backend and PostgreSQL are authoritative for all private workspace records, including notes and study materials, documents and extracted content, decks/cards/reviews, assignments/workspaces, learning progress/analytics, quizzes/activity, Tutor conversations/context, and account-specific preferences/settings. The browser may cache these records but is not their source of truth.

**B — Same-browser-profile account isolation.** Each account has a stable immutable ID. The backend derives identity from the authenticated session; client-supplied owner IDs never authorize access. Every private operation is scoped to the owning account. Browser caches are account-scoped, and logout/account switching clears the prior account's active application state and private cached data. In-flight requests and background work must be canceled, isolated, or rejected so they cannot cross accounts.

Application-level isolation does **not** protect browser data from someone with unrestricted access to the same operating-system account and developer tools. IndexedDB/localStorage namespacing is not encryption or a security boundary against local device access.

Preserve the Express modular monolith, same-origin API, existing administrator, working single-admin behavior, and existing records. No microservices, identity provider, storage vendor, or dependency is approved by these decisions. Keep existing API contracts where practical, but do not preserve global data access when it conflicts with account isolation. The approved target is not evidence that it is implemented.

## 2. Evidence and current baseline

### Verified in repository code

- `backend/routes/auth.js` authenticates against `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH`, regenerates a session on successful login, and returns only `{ authenticated: true }`. There is no account lookup or registration flow.
- `backend/app/index.js` stores sessions in PostgreSQL outside tests; the cookie is HttpOnly, SameSite=Lax, Secure in production, rolling, and has a 30-day max age. Login attempts are limited to five per IP per 15 minutes; the general API and AI limits are process-local.
- `backend/middleware/request.js` requires an authenticated session and verifies the owner identifier against the configured administrator. A missing legacy owner identifier is initialized; a mismatch invalidates the session. Mutating API requests use the existing `X-Requested-With: StudyBuddy` and content-type contract.
- `backend/services/owner-id.js` derives the current administrator's stable owner identifier from the normalized configured username. This identifier is not a credential and must not itself grant access.
- Assignment brief controllers obtain `ownerId` from the authenticated session; the assignment repository includes it in list, upsert, and removal predicates.
- `db/migrations/0001_initial_schema.sql` defines global `decks`, `cards`, and `reviews` without owner columns. `assignment_workspaces` has `owner_id TEXT` in its composite key. Sessions are stored in the separate `session` table.
- AI requests accept validated conversation history, materials, and references from the client. Their shape validation and prompt boundaries do not establish ownership or prove that a source belongs to the authenticated user.

### Documented or not yet verified against all runtime data

- Browser data is described in `STORAGE_AUDIT.md` as one origin-wide IndexedDB key/value store plus origin-wide browser preferences. Live user records and every legacy browser profile have not been inspected.
- In the inspected frontend code, logout and the shared API client's 401 handler return to the login screen and reset `state.appInitialization`, but do not clear IndexedDB or all singleton state. Bootstrap reloads browser records, and feature initialization is guarded separately. No account-switch reset or cancellation of outstanding work was identified.
- The frontend sends Tutor history/references and selected document/note text to AI endpoints. Backup import merges local collections by ID and can import server flashcards; backup records are not account-bound.
- The dedicated PostgreSQL ownership test uses synthetic owner IDs and demonstrates assignment-brief repository isolation. It does not prove that existing application rows have correct owner values.
- Production schema, production data, deployment behavior, and browser behavior across separate accounts are unverified. The general PostgreSQL route suite has been skipped when `TEST_DATABASE_URL` is unavailable.

See `MULTI_USER_EXPANSION_SPEC.md` for the preceding audit and `MULTI_USER_MIGRATION_PLAN.md` for the proposed cutover. The Stage 0 attachment is not a repository file and remains read-only.

## 3. Account and authorization model

### Proposed account record

Use an `accounts` table with:

- Server-generated immutable account ID.
- Display and normalized username; normalized username is unique.
- Email and normalized email only if an email requirement and delivery provider are approved; normalized email is unique when present.
- Existing bcrypt-compatible password hash, never returned to clients or logged.
- Checked status: `pending`, `active`, `rejected`, or `suspended`.
- Checked role: `admin` or `user`.
- Creation/update, approval, email-verification, and last-login timestamps as applicable.
- Session version for revocation.

Recommended IDs for new users are opaque random UUIDs. To preserve the assignment-workspace key, bootstrap the original administrator using the exact current `ownerIdForUsername(ADMIN_USERNAME)` value only after a read-only preflight confirms all existing assignment owner values match. If they do not, stop for a reviewed mapping; never infer or rewrite owners. Treat this value as an immutable account ID after bootstrap, even if the configured username later changes.

The schema should enforce valid status/role values, uniqueness, one administrator unless multi-admin is separately approved, and ownership foreign keys. A one-time bootstrap must be explicit, idempotent, and fail closed if an administrator already exists with conflicting identity. It must not embed environment secrets in SQL or print credentials.

### Lifecycle

| Transition | Authority and requirement |
|---|---|
| Registration → `pending` | Public registration may create only a pending account; it never creates an authenticated session. |
| `pending` → `active` | Active administrator approves. Whether verified email is required is unresolved. |
| `pending` → `rejected` | Active administrator rejects; the account cannot log in. |
| `active` → `suspended` | Active administrator suspends; existing sessions must stop working on the next protected request. |
| `suspended` → `active` | Active administrator explicitly reactivates. |
| Rejected/reapply/deletion | Retention and reapplication policy is unresolved. Do not silently delete or reactivate accounts. |

Unknown, duplicate, pending, rejected, and suspended registration/login behavior must not reveal account existence or status to an unauthenticated caller. Enforce uniqueness in the database, not only with application pre-checks. A client must never supply an authoritative account ID, role, owner, or status.

### Login, sessions, and roles

After an active account authenticates, regenerate the session and store only the account ID and current session version. On every protected request, load the account from PostgreSQL, require active status, compare session version, and attach a server-created account identity/role. Do not authorize using a role cached in the session or supplied by the browser. Admin actions require a database-verified admin role.

Preserve the existing same-origin cookie and CSRF contract unless a separately approved decision changes it. Choose a beta idle/absolute session lifetime before implementation; the current rolling 30-day max age is a risk for shared devices. Suspension, password reset, and explicit revocation increment the session version or otherwise invalidate all sessions. Invalidate legacy sessions at cutover and require administrator re-login rather than treating old session JSON as a new account identity.

Password reset and email verification need a delivery/recovery decision. If token-based flows are approved, use one-use high-entropy tokens, store only their hashes and expiry/consumption metadata, and never log tokens. No email delivery service was identified. MFA/step-up protection for the administrator is also unresolved.

## 4. Resource ownership and isolation

For server-side records, derive owner exclusively from the database-verified session account. Every read, list, search, create, update, delete, restore, import, export, aggregate, and parent/child lookup must enforce ownership. Use composite constraints where necessary to prevent attaching a card to another account's deck or a review to another account's card. Cross-account IDs should yield a safe not-found response.

An account workspace export is not a transferable ownership credential. Bind restore-capable exports to the exporting account with a server-verifiable manifest/signature and reject them when another account attempts a workspace restore. A separate user-initiated content import may create new records under the current session only if product policy permits; it cannot set owner/account fields or invoke the legacy-admin migration path. The legacy administrator's unscoped data import is restricted to that verified administrator account. Client-side filtering or an editable owner field is not sufficient.

| Resource | Current implementation | Approved authoritative target |
|---|---|---|
| Accounts/credentials | One environment-configured admin; no account table | PostgreSQL `accounts` rows with immutable IDs; credentials/status/role remain server-side |
| Decks | PostgreSQL, globally unique names, no owner | PostgreSQL rows have `owner_id`; names are unique per owner; every operation is scoped |
| Cards and review scheduling/history | PostgreSQL, no owner; repositories query by IDs | PostgreSQL rows have `owner_id`; card/deck/review relationships are same-owner constrained |
| Assignment brief workspace | PostgreSQL owner key derived from configured admin | Preserve/map existing owner key to the admin account, then enforce account FK and owner predicates |
| Classes and assignments | IndexedDB, no account partition; no general server CRUD | PostgreSQL is authoritative; browser retains only account-scoped cache/drafts |
| Documents and extracted text | IndexedDB, including file data; no server document API | PostgreSQL metadata/text and an approved server-side file store; browser is cache only |
| Notes and notebooks | IndexedDB, no account partition | PostgreSQL is authoritative; cache by account and record |
| Quiz history and timer/study activity | IndexedDB, no account partition | PostgreSQL is authoritative; analytics aggregate only account-scoped source rows |
| Tutor conversations/messages/context | IndexedDB; history and references are client-submitted | PostgreSQL is authoritative; server resolves owned sources and assembles context |
| Account preferences/settings | Origin-wide local/session storage | PostgreSQL account preferences; browser cache scoped to immutable account ID |
| Imports/exports | User-selected JSON; existing imports merge client data | Exports query only the active owner. Workspace-restore exports are bound to their source account and cannot be restored by another account; ordinary portable content imports, if approved, create new records owned by the active session only |
| Sessions | PostgreSQL session store; session JSON not linked to account row | Session carries account ID/version; every request resolves the active account. A foreign-keyed session relation is not selected |
| Assignment upload bytes | Validated transiently; not retained by server | Persist under approved private storage with owner metadata and deletion lifecycle |
| Migration ledger | Global `studybuddy_schema_migrations` | Remains global operational metadata, not user workspace data |

### 4.1 Ownership columns, relationships, and constraints

Exact migration names and DDL require separate implementation review. The target model is:

- `accounts`: immutable primary key; unique normalized username and (if approved) normalized email; constrained status and role. A partial unique index should enforce one administrator unless multi-admin is approved.
- Existing `decks`, `cards`, and `reviews`: add non-null `owner_id` referencing `accounts(id)` after a staged nullable/backfill/validation sequence. Add `UNIQUE(owner_id, id)` where composite relationships need it. Replace global case-insensitive deck-name uniqueness with owner-scoped uniqueness.
- `cards`: enforce `(deck_id, owner_id) -> decks(id, owner_id)`. Preserve existing card-to-deck cascade only after compatibility testing.
- `reviews`: add `owner_id` and enforce `(card_id, owner_id) -> cards(id, owner_id)`. Review grading and schedule updates must update only a card owned by the active account.
- Existing `assignment_workspaces`: retain `(owner_id, assignment_id)` as its key, add `owner_id -> accounts(id)` after verifying every existing value, and preserve `(owner_id, brief_document_id)` uniqueness.
- New private tables for `notes`, `notebooks`, `documents`/document metadata and extracted content, `classes`, `assignments`, `quiz_results`, `study_sessions`/timer activity, `tutor_conversations`, `tutor_messages`, and `account_preferences`: each has non-null owner/account ID and an FK to `accounts(id)`. Account-specific natural keys are unique within owner, never globally.
- If learning-progress snapshots, AI jobs, or additional private audit records are persisted, each also has a non-null `owner_id` FK; otherwise compute analytics from owner-scoped source rows rather than introducing a duplicate global aggregate.
- Parent-owned children use composite foreign keys, such as `(notebook_id, owner_id)`, `(document_id, owner_id)`, `(assignment_id, owner_id)`, `(class_id, owner_id)`, and `(conversation_id, owner_id)`. If document chunks, embeddings, or derived indexes are persisted, tie each to the owned source with same-owner constraints and deletion lifecycle. Cross-owner parent references must fail in SQL, not merely in UI code.
- Every parent table referenced by a composite owner FK needs `UNIQUE(owner_id, id)`; `accounts.normalized_username` and approved `normalized_email` are unique; deck names are unique case-insensitively per owner; preserve assignment workspace `(owner_id, assignment_id)` uniqueness; account preferences are unique by `(owner_id, preference_key)`. Add other natural-key uniqueness only where the existing domain contract defines it.
- If an AI job/outbox or persistent response cache is introduced, it stores a server-created owner ID and has an owner FK; job results, retries, and cache reads remain scoped. No persistent job system was found in the current repository.
- Session identity is carried in server-side session data and resolved against `accounts` on each request. Adding an indexed relational `account_id` to `session` would require a compatible session-store change and is not assumed here.
- Do not cascade account deletion until retention, export, and legal requirements are approved. Prefer restricted deletion or an explicit reviewed erasure workflow.

Add indexes beginning with `owner_id` for account-scoped access patterns and parent joins (for example `(owner_id, updated_at DESC)`, `(owner_id, deck_id)`, `(owner_id, card_id, reviewed_at DESC)`). Review query plans before finalizing additional indexes. Never rely on an unguessable global ID for authorization.

No separate routines/plans domain was identified; model only actual assignment/class/activity data. Progress and analytics must aggregate only owner-filtered source records.

## 5. Browser caches and synchronization

PostgreSQL is the source of truth. IndexedDB/localStorage may hold only an explicitly bounded cache, temporary UI state, and an account-bound retry queue; they must never be treated as the authoritative copy of private records.

- After login, obtain the stable account ID from an authenticated `/api/auth/me` response. Use it only to select a local cache namespace, never as an authorization input.
- Namespace records and pointers by cache schema version, account ID, resource, and record ID (for example `v1/<accountId>/<resource>/<recordId>`). Server-owned resources are always refetched/reconciled.
- Verify the authenticated session/account ID before hydrating private cache. If identity cannot be verified after a fresh load, do not expose cached private content.
- Use an auth epoch. Apply a response only if the active account ID and epoch still match the request's captured identity.
- On logout, 401, suspension, or account switch, abort fetches with `AbortController`, close streams, stop timers/workers, invalidate pending callbacks, clear singleton app state, Tutor/source indexes, selections, active record IDs, and the departing account's readable cache.
- Before switching, flush the departing account's pending writes or require an explicit export/discard decision. Never replay account A's queued mutation under account B. A retry queue is account-namespaced, includes idempotency IDs/base versions, and replays only after the backend confirms that same account.
- On failed sync, retain recoverable drafts in the correct account namespace, mark them pending/error, and do not claim server success, overwrite newer server data, or silently delete drafts. If unresolved drafts remain, clearly block switching or require the user's explicit export/discard choice before purging.
- On reconnect, reauthenticate, verify account ID/status, compare entity versions, then replay idempotently. Resolve conflicts explicitly; do not let stale writes overwrite newer state. Server authorization always derives owner from the current session, not a queued owner field.
- During a temporary outage, bounded cached reads and drafts may remain available only in the still-active authenticated session. After reload or session loss, private cache is hidden until the server revalidates the same account. If status cannot be verified, no server mutation is replayed.

These controls prevent application-level account crossover in one profile. They do not protect unencrypted browser data from a person with unrestricted access to the same operating-system account and developer tools.

## 6. Documents and file storage

Current code stores academic document bytes/extracted text in browser IndexedDB; assignment upload bytes are transiently validated, while assignment workspace metadata/text is in PostgreSQL. Existing upload bounds include 10 MiB per file and 2,000,000 extracted characters. The following options are evaluated for the approved server-authoritative target; no new provider is approved.

| Option | Authorization and limits | Retention/recovery | Complexity, cost, deployment fit |
|---|---|---|---|
| PostgreSQL binary (`bytea`) plus metadata rows | Straightforward account FK and owner-scoped queries; retain current per-file request cap and add account quota. | Metadata, text, and bytes share Neon recovery scope; large files increase database, WAL/history, export, and restore size. | Lowest new-service complexity and uses existing Neon. Reasonable for small beta volumes, but binary-heavy backups and database growth need measurement. |
| Private object storage plus PostgreSQL metadata | Backend authorizes each object by account-owned metadata before streaming or issuing a short-lived URL; private bucket, opaque object keys, checksums, and size/type checks required. | Object lifecycle/deletion, versioning, backup/restore, and orphan cleanup must be coordinated with SQL. Neon recovery alone does not restore object bytes. | Best separation/scaling for files; requires selecting/approving a provider, IAM, retention policy, cost, and monitoring. No object provider is configured today. |
| Render persistent disk | Backend authorizes before file access; paths are server-generated, never request-derived. | Render docs state ordinary filesystems are ephemeral; persistent disks have daily snapshots kept seven days. Disk snapshots do not transactionally align with Neon and are not a substitute for DB/object backups. | Paid service/disk; attached to one instance, prevents multi-instance scaling and zero-downtime deploys, and cannot be shared with separate workers/one-off jobs. No disk is configured or verified. |
| Browser IndexedDB/localStorage | Cannot provide backend authorization or same-profile confidentiality. | Browser/site-data loss and account switching are outside server recovery; local copies can become stale. | Already exists, but approved only as a scoped cache/draft layer, never authoritative storage. |

**Recommendation:** Keep metadata and extracted text in PostgreSQL. Prefer private object storage for original file bytes if users must retrieve source documents; use server-checked metadata, opaque keys, private access, and short-lived downloads. Do not choose or provision a provider until the owner approves it. For a minimal small-volume beta without new provider approval, PostgreSQL `bytea` is the viable interim alternative if per-file/account limits, backup size, and restore time are tested. Do not use Render's local filesystem as the default document store because its persistence/scaling/deploy constraints are a poor fit for user-owned files. The Render disk behavior is described in the [Render persistent disk documentation](https://render.com/docs/disks); exact current service/disk prices were not verified and must be checked against current provider pricing before a decision.

The current 10 MiB per-file intake limit is a preserved baseline, not an approved total storage quota. Set per-account quotas, accepted MIME types, deletion/retention, export semantics, malware-scanning expectations, and backup consistency before file persistence is implemented. No provider decision is implied here.

## 7. AI and file boundaries

- Authenticated access alone does not prove ownership of client-supplied AI history, materials, source IDs, or text. Do not use prompt instructions as authorization.
- Tutor conversations and messages belong to one account in PostgreSQL. Conversation IDs submitted by clients are looked up with owner predicates; client IDs cannot create cross-owner history.
- AI context is assembled on the server from source IDs resolved through owner-scoped repositories. Do not accept client-submitted source text as proof of ownership. Context may include only records owned by the active account.
- Persist generated notes/cards/quizzes through the active account's authorized service/repository operations. Capture the account at job start and revalidate it before persistence/return.
- No background processor or persistent response cache was identified. If added later, every job, idempotency key, and cache entry carries an immutable server-resolved owner, checks account status at execution/read time, cancels or rejects stale work after logout/revocation, and observes retention/deletion policy.
- On logout/account change, abort AI HTTP/SSE activity, ignore late responses from the previous auth epoch, clear active Tutor conversation and material indexes, and prevent an old request from updating the next account's UI.
- Keep current file validation, size bounds, and untrusted-content controls. A stored document ID or filename must never be treated as a filesystem path or authorization token.
- Suspend/revoke access before new AI/context operations; do not delete stored study data solely because of suspension.
- Provider-side retention and training practices are not established by this repository audit.

## 8. Administrator controls

Proposed minimal admin capability: list pending registrations, inspect safe account metadata, approve/reject, suspend/reactivate, and revoke sessions. Every operation must have a backend admin-role check, CSRF validation, strict input allowlist, and privacy-minimizing audit event recording actor, target, action, time, outcome, and bounded reason.

Do not expose password hashes, tokens, private study content, full prompts, or conversation bodies in admin screens or logs. Ordinary users must be denied even when crafting requests directly. An audit log should not become a study-activity surveillance dashboard.

Account deletion, data retention, appeal/reapplication, administrator recovery, and whether more than one admin is permitted require explicit policy decisions.

## 9. API and frontend changes

Proposed API work: pending registration; active-account login/status; admin lifecycle routes; session revocation; account-scoped data CRUD and export/import; and owner-resolved AI context. Preserve existing paths/payloads where possible, but existing global deck/card/review APIs cannot safely remain global after opening tester access.

Proposed frontend work: registration and pending confirmation; safe status failures; admin review UI; account identity loading; logout/session-expiry state reset; account switching through explicit logout/login; account-specific storage/cache; and scoped backup/import/export. Do not reveal account status from public login errors.

New route paths, exact response shapes, account identifiers, and breaking API changes remain implementation decisions subject to compatibility review.

## 10. Proposed sequence and gates

1. **MU-0 decisions:** Resolve identity/email, password recovery, retention/deletion and reapplication details, admin recovery/MFA, session lifetime, storage provider, and backup requirements. Decisions A-D are approved; verify the approved staging boundary before implementation.
2. **MU-1 recovery/staging:** Verify dedicated staging project and synthetic-data restore path; keep production separate.
3. **MU-2 schema/bootstrap:** Add reviewed account/status/role/audit structures, all owner relationships, and explicit legacy-admin bootstrap. Validate mapping before writes.
4. **MU-3 server workspace:** Create owner-scoped tables/APIs for currently local private resources; backfill global decks/cards/reviews and assignment workspaces; add constraints and scope every repository/API path.
5. **MU-4 files and migration:** Select/approve file storage; import admin-local data; verify counts/hashes; implement account-scoped cache/outbox and safe failure behavior.
6. **MU-5 auth/admin:** Add pending/active lifecycle, status/session-version checks, admin operations, audited revocation, and any approved email/recovery mechanism.
7. **MU-6 frontend/AI:** Add account UI/state isolation and owner-authorized server-side AI context; test account switching and pending request cancellation.
8. **MU-7 staging beta gate:** Cross-account API, same-profile browser, migration, export, recovery and regression tests pass. Enable testers only after separate staging authorization.
9. **Production:** Separate approval for production data access, migration, configuration, or deployment. No production operation is authorized by this specification.

## 11. Decision register

Decisions A-D in Section 1 are **Approved**. The following implementation details remain **Unresolved**; recommendations are not approvals. The current Phase 1 six-hour Neon history window remains the accepted Phase 1 baseline only.

1. **Identity and normalization — Unresolved.** Username, email, or both; normalization/case-folding and uniqueness rules. Recommendation: immutable server-generated account IDs, normalized unique username, and unique verified email if email is adopted.
2. **Email verification/delivery — Unresolved.** Whether verification is required before activation and which delivery provider to use. Recommendation: require verified email for tester activation only after provider/privacy review.
3. **Password reset/account recovery — Unresolved.** Self-service email reset versus administrator-mediated recovery and emergency recovery. Recommendation: one-use high-entropy reset token, stored only as a hash, delivered through an approved channel; no reset flow until delivery/recovery is selected.
4. **Data retention/deletion — Unresolved.** Decision C approves account states and access behavior, not account deletion, data retention, suspended-account retention, rejected-account reapplication, or export obligations. Recommendation: suspension blocks access without deleting records; define retention/erasure and backup expiry before account creation.
5. **Session/admin protection — Unresolved.** Idle/absolute session lifetime, administrator MFA/step-up, and emergency recovery. Recommendation: choose a shorter beta timeout than the current rolling 30-day setting; assess MFA for the administrator before onboarding.
6. **Document storage — Unresolved.** PostgreSQL `bytea` versus private object storage/provider, per-account quota, accepted types, retention/deletion, export, and cross-store backup consistency. Recommendation: private object storage for originals with PostgreSQL metadata if a provider is approved; otherwise a measured small-beta `bytea` option.
7. **Recovery beyond Phase 1 — Unresolved.** Additional RPO/RTO, scheduled logical backup, independent storage or paid recovery options and cost. The six-hour Neon history window is accepted for Phase 1; application-data restore and end-to-end RTO remain Unverified. See `DATABASE_RECOVERY_RUNBOOK.md`.
8. **Administrator count — Unresolved.** Whether the beta remains single-admin or permits more administrators. Recommendation: retain one administrator for the initial beta.
9. **Migration/rollback boundary — Unresolved.** Exact production cutover and point after which legacy global-query code cannot be restored. Recommendation: preserve data and use owner-aware fix-forward/export once any tester-owned row exists.

The server-authoritative workspace and same-profile account-isolation requirements are approved. Remaining account details and implementation are not. No account, migration, test fixture, infrastructure, or application behavior is changed by this specification.
