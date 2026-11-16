# StudyBuddy Multi-User Expansion (P3-MU)

**Status:** Historical P3-MU audit. Decisions A-D are approved in the consolidated specifications; implementation is not approved.

**Audit date:** 2026-11-16
**Scope authorized:** Repository audit and specification only. No source, schema, dependency, deployment, or production changes were made.

**Document relationship:** This file preserves the initial P3-MU repository audit. The consolidated implementation-target specification is now `MULTI_USER_ARCHITECTURE_SPEC.md`; acceptance cases and the design security review are in `MULTI_USER_TEST_PLAN.md` and `MULTI_USER_SECURITY_REVIEW.md`. This older audit is evidence/context, not separate approval for implementation.

The final approval reference is `P3_MU_FINAL_DECISION_RESOLUTION.md`. Historical "Proposed" labels below describe the audit's status when written; they do not reopen decisions A-D.

## 1. Executive summary

StudyBuddy is a modular Express monolith with one environment-configured administrator account. PostgreSQL sessions, decks, cards, reviews, and assignment-brief workspace snapshots are server-backed. Most other study data is in one origin-wide IndexedDB store. There is no account table, registration flow, account status, role system, admin account-management UI, or per-account ownership for decks, cards, and reviews.

The current application is protected against unauthenticated access, but its API authorization model is **single-admin, not multi-user**. Adding registration alone would expose shared PostgreSQL records. It would also risk presenting one browser profile's local data to whichever account next signs in. Every query, feature, and local persistence boundary must therefore be reviewed before enabling tester accounts.

The recommended target preserves the modular monolith and existing administrator while introducing:

1. A database-backed account record with `pending`, `active`, `rejected`, and `suspended` states and `admin`/`user` roles.
2. Registration that creates only pending accounts; backend-only admin authorization for approval and account actions.
3. Session identity tied to an account, with the current account status and role checked on every protected request.
4. Explicit ownership predicates and database constraints for every server-backed private record.
5. Account-partitioned browser storage and state reset on sign-out. This prevents ordinary UI crossover, but **IndexedDB partitioning is not a security boundary against a person with access to the same browser profile**.
6. An implementation and migration plan for the currently local-only workspace. The approved target is server-authoritative private data with account-scoped browser caches; client-side filtering alone is insufficient.

Identity/email verification, account recovery, retention/deletion, file storage, and legacy-admin cutover remain unresolved. The server-authoritative workspace and same-profile account-isolation requirements are approved but unimplemented. Do not enable or deploy P3-MU until the remaining decisions in Section 14 are resolved and implementation is separately authorized. P4/P5 verification gaps remain open.

## 2. Scope and decision status

### Approved for this task

- Audit current source and prepare this specification.
- Preserve the current modular monolith, existing administrator, current working features, API/session controls, and outstanding P4/P5 verification items.
- Do not modify application code, database schema, dependencies, or deployment.

### Approved architecture decisions; implementation not approved

- Server-authoritative PostgreSQL/backend storage for all private workspace records and same-browser-profile account isolation.
- Multi-user accounts and all database changes described here are not implemented or approved for execution.
- Registration, account lifecycle, admin review UI, and account-level data export/deletion.
- Migration and backfill of existing server or browser data.
- Any staging service/database or change to the production login experience.

The existing Phase 1 security approval and current single-admin P3 implementation do not authorize P3-MU implementation or production changes.

## 3. Current architecture findings

### 3.1 Current identity and access

- `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` are environment configuration, not a row in a user/account table. The password hash is bcrypt cost 12 via the existing `bcryptjs` dependency.
- `POST /api/auth/login` compares the configured credentials, regenerates the session, and stores `authenticated: true` and a deterministic `ownerId` derived from the configured username. There is no registration, email verification, password reset, account status, or user profile.
- `POST /api/auth/logout` destroys the current session. `GET /api/auth/me` reports only whether the session has `authenticated: true`.
- `express-session` stores sessions in PostgreSQL through `connect-pg-simple`. The cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production, and has a rolling 30-day max age. The existing session JSON is not associated with a database account.
- `requireAuth` checks authentication and validates/repairs the single-admin owner ID. A mismatched owner invalidates the session. It does not check an account row or role because neither exists.
- Login failures are limited to five per 15 minutes per IP. General API and AI limits use in-memory `express-rate-limit` stores, so counters are per process.
- The authentication router is mounted before the protected API gate. All authenticated users are treated as the one administrator; no admin-only routes or roles exist.
- The existing CSRF/content-type contract is `X-Requested-With: StudyBuddy` on state-changing requests, JSON except for the assignment-brief binary validation upload. Preserve this contract unless separately approved.

### 3.2 Current authorization and server data

- `assignment_workspaces` has `owner_id TEXT` in its composite primary key and its assignment-brief repository applies `owner_id` predicates on list, save, and remove. The current owner is the server-derived hash for the configured admin username.
- `decks`, `cards`, and `reviews` are global singleton-admin tables with no owner column. Their repositories query or mutate by deck/card ID alone. The protected session gate prevents anonymous access but does not distinguish accounts. Enabling multiple logins before changing these repositories would create cross-user disclosure and IDOR risks.
- Deck names are currently unique globally (case-insensitive). Multi-user behavior requires uniqueness per owner, so two users can independently create a “General” deck.
- Card source-document/note IDs are metadata, not foreign keys to server-owned documents or notes.
- The migration system is dependency-free, uses numbered SQL migrations and a checksum ledger, and is explicitly run; app startup does not migrate. Existing production migration state and production data were not inspected for this specification.

### 3.3 Current frontend and local persistence

- The frontend is native ES modules served by the same Express origin. `frontend/app/auth.js` has sign-in and logout only. It has no registration, pending-account, account identity, admin, or account-switching view.
- The API client uses the same-origin session cookie and invokes the login screen on any StudyBuddy 401. On logout it hides the app but does not clear IndexedDB or reset all in-memory data.
- `frontend/shared/state.js` is one shared mutable app state. The browser has no authenticated account identifier in its state.
- `frontend/services/storage.js` uses one IndexedDB database, `margin-db`, one key/value object store, `kv`, and unscoped keys. Persisted keys include `documents`, `notes`, `classes`, `assignments`, `quizResults`, `timerSessions`, `tutorConversations`, `deletedRecords`, `studybuddy-notebooks`, `flashcards-local-backup`, and legacy `cards`/migration markers.
- `localStorage` and `sessionStorage` hold UI preferences and selections. Some values are user-specific or point to private records, including the active Tutor conversation, Tutor-material setting, assignment reminders, note selection/notebook, and flashcard view. They are origin-wide, not account-scoped.
- Full backup/import merges IndexedDB collections and server flashcards. Import data cannot be trusted to establish account identity or ownership.

### 3.4 AI and file-processing boundaries

- Tutor conversations and messages are stored in IndexedDB. The browser sends the current conversation history and locally retrieved references in each `/api/ai` request; the backend validates shape and size but does not persist the conversation or resolve source IDs against an owner-scoped repository.
- `frontend/features/tutor-sources.js` builds an in-memory local index from documents, notes, cards, quizzes, assignments, classes, and timer sessions. The browser chooses and sends references. This is not server-managed retrieval.
- AI generation endpoints accept document/source text from the client. The model service has no application tools or database authorization, but request-provided text is not proof of source ownership.
- Academic document bytes, extracted text, and metadata are local IndexedDB records; there is no general server document retrieval API or object store. Assignment-brief bytes are validated transiently in memory and not retained. Assignment brief metadata/extracted text and an assignment snapshot are in the owner-scoped PostgreSQL workspace.
- No background job or response cache that persists private AI/document content was identified. Provider-side retention is outside the repository and remains unknown.

### 3.5 Existing API inventory

The current API has 28 registered endpoints. `GET /health` is public. The three auth routes (`POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`) are handled before the general authenticated gate. `GET /api/ai/health` and the remaining APIs require the current single-admin session.

| Domain | Current API surface | Current ownership |
|---|---|---|
| Auth | `/api/auth/login`, `/api/auth/logout`, `/api/auth/me` | One environment-configured admin; no account record |
| AI | `/api/ai/health`, `/api/ai`, `/api/cards/generate`, `/api/generate-notes`, `/api/generate-flashcards`, `/api/generate-quiz` | Authenticated singleton; source/history are client-provided |
| Decks/cards | `/api/decks` GET/POST; `/api/decks/:id` PATCH/DELETE; `/api/cards` GET/POST; `/api/cards/:id` PATCH/DELETE; `/api/cards/:id/restore` POST; `/api/cards/import` and `/api/cards/save` POST | PostgreSQL, global |
| Review/progress | `/api/review/next`, `/api/review/grade`, `/api/stats/topics` | PostgreSQL cards/reviews, global |
| Assignment briefs | `/api/assignments/briefs` GET; `/:assignmentId/brief/validate` PUT; `/:assignmentId/brief` PUT/DELETE | PostgreSQL workspace scoped by session owner; original bytes not retained |
| Health | `/health` | Public liveness only |

No registration, password recovery, account management, role/permission, account export/deletion, document CRUD, or admin APIs exist.

## 4. Proposed target architecture

Keep one deployable application and same-origin cookie sessions. The central change is a server-verified account identity and per-resource ownership, not a new service architecture.

```text
Browser
  ├─ Auth / pending / account UI
  ├─ Feature modules (existing modular ES modules)
  ├─ API client (same-origin cookie + existing CSRF header)
  └─ IndexedDB account partition / cache
             │
             ▼
Express modular monolith
  ├─ Public auth routes: register, verify, login, reset
  ├─ Active-account middleware: session -> DB account/status/version
  ├─ Admin middleware: active account + DB role check
  ├─ Routes -> controllers -> services -> repositories
  └─ AI/context services use only owner-authorized material
             │
             ▼
PostgreSQL
  ├─ accounts + account lifecycle/audit
  ├─ owner-scoped server resources
  ├─ existing session table
  └─ versioned migrations
```

The existing architecture is retained as a **modular monolith**. No microservices, new identity provider, vector service, queue, object store, or new dependency is approved. The consolidated architecture specification compares file-storage options and conditionally recommends private object storage for original bytes; provider selection requires approval.

## 5. Account lifecycle

### 5.1 States and transitions

| State | Meaning | Allowed transitions |
|---|---|---|
| `pending` | Registered but not authorized to establish an application session | `active` after admin approval and any required email verification; `rejected` by admin |
| `active` | Approved; may authenticate and use only owned resources | `suspended` by admin; account closure through a separately approved deletion/retention workflow |
| `rejected` | Declined; cannot authenticate | Reopen to `pending` only by explicit admin action; otherwise terminal |
| `suspended` | Disabled; cannot authenticate and existing sessions fail on their next protected request | `active` only by explicit admin reactivation; optionally `rejected`/closed only through a separately audited admin action |

Every transition must be performed by an active administrator through a backend-authorized endpoint, written atomically with an audit event, and increment the target's session version when it affects access. No user-editable field or client-supplied role/status can cause a transition.

### 5.2 Registration and duplicate attempts

Proposed registration collects normalized username, email, and password and creates only a `pending` account. It never creates a session. Registration is rate-limited independently of login.

Recommended duplicate handling:

- Normalize username and email on the server (trim and case-fold; preserve a display form separately) and enforce database uniqueness to handle races.
- A repeated email/username must not replace the password, change status, create another row, or trigger approval. Return the same generic accepted response for duplicate and new submissions to reduce account enumeration.
- If an account is pending/rejected/suspended, public registration does not silently reactivate it. Admin reopens/reviews it.
- Return a pending-confirmation screen after a genuinely new registration. Do not reveal account state from the public login endpoint; pending/rejected/suspended login failures use one generic response.
- Retain rejected records or a minimal uniqueness tombstone according to the approved retention policy; do not let repeated registration bypass a rejection.

Username-versus-email login and whether email must be verified before admin approval are unresolved. Recommendation: collect a unique username and email, allow login with either, require verified email for tester activation, and retain the original admin username as a legacy login alias until the admin has a verified email. The repository has no email sender; selecting one is an external-provider and privacy decision.

## 6. Authentication, sessions, and authorization

### 6.1 Proposed account model

Use the existing same-origin cookie session and existing dependencies. Proposed account attributes:

- opaque immutable `id`;
- normalized unique `username` and normalized unique `email` (email may be null for the legacy admin until an address is approved/verified);
- `password_hash` using existing `bcryptjs` cost 12;
- `status` constrained to the four lifecycle values;
- `role` constrained initially to `admin` or `user`;
- `email_verified_at`, `created_at`, `updated_at`, `approved_at`, `approved_by`, `last_login_at`;
- integer `session_version` for revocation/status changes.

Do not derive new account IDs from email or accept IDs from registration clients. To preserve current assignment ownership, the legacy admin account should initially use the exact existing `ownerIdForUsername(ADMIN_USERNAME)` value as its ID; new account IDs can be generated server-side with Node's built-in cryptographic UUID support. This preserves current `assignment_workspaces.owner_id` values if preflight confirms they match. If they do not, stop and prepare an explicit verified mapping; never reassign unknown rows automatically.

### 6.2 Password and recovery

- Keep the existing bcrypt implementation; no password-auth dependency is required.
- Proposed tester password policy: minimum 12 characters, maximum 72 UTF-8 bytes for bcrypt compatibility, with no silent truncation. Preserve the existing admin hash and login behavior through the bootstrap cutover.
- Email verification and reset links must use high-entropy one-use tokens; store only token hashes and expiration/consumption metadata. Do not log tokens or passwords.
- Self-service reset and email verification cannot be completed without an approved delivery mechanism. Until that is decided, document the support/recovery path and do not pretend a reset feature exists.
- Use the same generic login failure for unknown, pending, rejected, suspended, and wrong-password cases. Provide pending feedback on the registration flow, not by exposing account existence during login.

### 6.3 Session lifecycle and revocation

- On successful active-account login, use `req.session.regenerate`, then store only the account ID and the account's current session version. Do not trust a role cached in session as current authorization.
- On every protected API request, load/validate the account from PostgreSQL, require `status = active`, compare session version, and attach a server-created `req.account` containing ID/role. Reject and destroy invalid, suspended, rejected, or revoked sessions.
- Admin routes check the database-loaded role on every request. Frontend hiding of admin controls is only UX.
- Session version increments on suspension, password reset, admin session revocation, and sensitive account changes. This makes all target sessions unusable on the next protected request without querying a client-provided account ID.
- Keep the existing `HttpOnly`, `SameSite=Lax`, `Secure`-in-production cookie and `X-Requested-With` CSRF contract unless approval changes them. Current rolling 30-day session lifetime is long; choose a beta idle/absolute timeout before implementation. Do not change cookie behavior silently.
- A safe migration recommendation is a one-time logout of legacy sessions at cutover, followed by admin re-login. Migrating old `authenticated/ownerId` session JSON into the new account-session format adds risk and is not required to preserve account data.

### 6.4 Rate limits and enumeration

Keep the current login-failure rate limit and add registration, email-verification, and reset limits. A proposal is 5 registration submissions per IP per hour, with a generic response and normalized per-account controls. The existing limiter is process-local; if staging runs more than one app instance, limits will not be globally coordinated. Do not add a shared limiter provider without approval.

Registration and reset responses must not disclose whether a username/email exists. Database unique constraints are authoritative; application pre-checks alone do not prevent concurrent duplicates.

### 6.5 Administrator protection

The initial administrator is the current configured admin, seeded as `role=admin`, `status=active`; ordinary registration can never set a role. Do not expose password hashes, session tokens, study materials, or private content in the admin account list.

Require admin confirmation for approval, rejection, suspension, reactivation, session revocation, and any account closure. Audit the actor, target, action, timestamp, outcome, and a bounded reason. Keep the audit payload free of passwords, tokens, source text, and unnecessary IP/device data.

No MFA exists. Strong unique admin credentials and current rate limiting are available; whether MFA or step-up authentication is required for the beta is an approval decision, not an assumed dependency.

## 7. Data ownership and resource matrix

### 7.1 Ownership rule

For all backend data, derive the owner exclusively from the active, database-verified session account. Never accept `user_id`, `owner_id`, role, or ownership from request JSON, URL, imported backup, or AI references. Every repository create/read/update/delete/restore/import/export includes an owner predicate or assigns owner only from the session; parent rows are verified as same-owner. Use a safe not-found response for another user's ID.

Parent relationships must also be owner-checked. A valid card ID from account A must not be usable by account B for update, delete, restore, grading, scheduling, deck filtering, stats, or AI context.

### 7.2 Resource inventory

| Resource | Current storage and ownership | Current access/export/delete | Proposed P3-MU isolation |
|---|---|---|---|
| Accounts/credentials | Admin credentials are environment-only; no account table | Login/logout only; no account profile, registration, recovery, or deletion | Account table; DB status/role checks; no credentials in client storage; audited admin lifecycle |
| Decks | PostgreSQL `decks`; no owner; names globally unique | `/api/decks` list/create/rename/delete; full backup | Add owner, owner-scoped queries; unique deck name per owner |
| Flashcards | PostgreSQL `cards`; no owner; references a deck | Card CRUD/import/save/restore APIs and card export/full backup | Add owner and owner-consistent deck relationship; scope every query/mutation |
| Reviews/scheduling | PostgreSQL `reviews` and scheduling fields on cards; no owner | Review next/grade/stats APIs; indirect full backup | Add owner and enforce same owner as card; stats/grade scoped |
| Assignment records | IndexedDB `assignments`; no account partition | Local CRUD, calendar/Tutor, full backup | PostgreSQL-authoritative records with owner FK/predicates; browser cache/drafts are account-scoped |
| Classes/courses | IndexedDB `classes`; no account partition | Local CRUD; linked to assignments; full backup | PostgreSQL-authoritative records; same-owner assignment `classId` relation |
| Assignment brief workspace | PostgreSQL `assignment_workspaces.owner_id`; currently admin-derived. Holds assignment JSON snapshot, brief text/metadata; no original bytes | List/validate/save/remove brief APIs; no separate workspace export | Map existing owner to legacy admin; FK to account; preserve `(owner_id, assignment_id)` scope; verify every route |
| Academic documents | IndexedDB `documents`, including Base64 file bytes, extracted text, metadata; no account partition | Local preview/open/delete/undo; full backup; no server document API | PostgreSQL-owned metadata/extracted content plus approved server-side file storage; owner-check every retrieval and AI use |
| Notes/notebooks | IndexedDB `notes` and `studybuddy-notebooks`; no account partition | Local CRUD, note export/full backup; no server CRUD | PostgreSQL-authoritative owner-scoped APIs; browser is cache/draft only; scope source-note references |
| Quiz history/results | IndexedDB `quizResults`; no account partition | Local progress/history and full backup | PostgreSQL-authoritative owner-scoped API; analytics derive only from the active account's records |
| Timer/study sessions | IndexedDB `timerSessions`; no account partition | Local history/progress and full backup | PostgreSQL-authoritative owner-scoped API; clear runtime state on identity change |
| Tutor conversations/messages | IndexedDB `tutorConversations`; active ID in `localStorage`; no account partition or server history API | Local create/rename/delete/export/full backup; messages sent to AI per request | PostgreSQL-owned conversations/messages; server-assembled context; account-scoped cache and active pointer |
| Tutor/retrieval index | In-memory browser `state.studyMaterialIndex`, derived from local and server records | Rebuilt locally; selected references sent in `/api/ai` | Rebuild/reset per account. Server-backed sources must be loaded through owner-scoped context service; client text/IDs alone do not prove ownership |
| Progress/analytics | Derived from global PostgreSQL cards/reviews plus local quiz, timer, documents, notes, assignments | Progress/stats views; no independent analytics table | Derive only from owner-filtered PostgreSQL records and owner-scoped source data |
| Imported materials/backups | JSON files chosen by user; imported data merges by record ID; legacy cards can import from unscoped IndexedDB | Full backup import/export; card and note exports | Treat every field as untrusted; server maps records to authenticated account; never import a backup-supplied owner ID; define per-account backup format |
| Preferences and UI state | `localStorage`/`sessionStorage`; origin-wide | Theme, reminders, Tutor settings, selections, active IDs | Store account-specific preferences in PostgreSQL; browser caches and private pointers are account-scoped and cleared/switched on logout |
| Plans/routines | No standalone plan/routine domain found; assignments/classes and timer sessions cover current planning | Local assignment/calendar/timer features | Do not invent a separate domain without product scope; include these underlying records in ownership/export tests |
| Original assignment file bytes | Transient request memory; not stored by server | No server retrieval/export | Persist only after the file-storage approach and retention decision are approved; owner-authorize every operation |

### 7.3 Local storage limitation and beta gate

Account-prefixed IndexedDB keys and cleared in-memory state are necessary to prevent accidental UI crossover, but they do not make browser storage a backend authorization boundary. A person with unrestricted access to the same operating-system account and developer tools can inspect same-origin IndexedDB/localStorage. The approved model is:

1. **Approved:** PostgreSQL/backend-authoritative, owner-scoped private records, with IndexedDB as an account-scoped cache/draft/offline layer. File bytes require a separate PostgreSQL `bytea` versus approved object-storage decision; no object store currently exists.
2. Namespacing and logout cleanup are defense against application-level crossover only, not local-device inspection. Do not claim ordinary browser storage provides strong protection against local OS-account access.

Do not enable a beta until the approved architecture has been implemented and verified. No general local-to-cloud sync engine is proposed; any local import is an explicit, idempotent, account-bound migration.

## 8. Administrator capabilities

Proposed UI is a small, design-system-consistent account review page, visible only when the server confirms the `admin` role:

- Pending queue: username/email, email verification, registration time, current status.
- Account detail: those fields plus lifecycle timestamps, last login, and audit events. Do not show study content or full AI conversations by default.
- Approve, reject, suspend, reactivate, revoke all sessions; display a confirmation for every action and require an optional bounded reason for destructive/restrictive actions.
- Basic activity is account lifecycle and authentication metadata only, not a study-activity surveillance dashboard.
- Every action calls a backend admin route protected by active-account and DB-role middleware, CSRF, validation, and an audit record. Testers receive 403 or a non-disclosing 404 and cannot call admin APIs even if they craft requests.

Proposed routes (not implemented): `GET /api/admin/accounts?status=pending`, `GET /api/admin/accounts/:id`, `POST /api/admin/accounts/:id/approve`, `/reject`, `/suspend`, `/reactivate`, and `/revoke-sessions`. Reject unknown fields and never allow normal users to choose `role` or `status`.

## 9. AI and file-processing isolation

- Keep AI provider access behind the existing backend service and keep uploaded/retrieved content untrusted.
- For any server-backed material, the request should identify allowed source IDs, not supply authoritative text. A server context service resolves each ID with the authenticated account predicate before building the prompt.
- AI context must be assembled server-side from owner-authorized sources. Client-submitted text is not proof of source identity or ownership. Do not use prompt instructions as authorization.
- Ensure Tutor history is loaded from the current account's PostgreSQL records and only cached under the verified account namespace. Do not accept a client-supplied account ID or conversation owner.
- Document bytes/extracted text need one consistent owner and deletion/export lifecycle. The current local document store has no backend retrieval endpoint; assignment brief bytes are transient; assignment text is owner-scoped. Do not add a file endpoint until authorization, size, retention, and deletion are defined.
- On account suspension, all new AI/context operations fail at auth middleware; abort active browser streams and clear current in-memory context. Do not delete the user's study data merely because they are suspended.
- No background processors or response cache currently persist AI/document data. If introduced later, jobs/cache keys must include the authenticated owner and be checked at read time.

## 10. Frontend architecture

Proposed changes should use existing native modules, the existing styles, and the bootstrap/dependency patterns:

- Registration form with username, email, password, validation, generic duplicate response, and an explicit pending-confirmation view.
- Login accepts the approved identifier, retains a generic credential/status failure, and never opens the app shell for non-active accounts.
- `GET /api/auth/me` should return only the active user's safe identity/status/role fields after backend account validation; no password or token.
- Pending/rejected/suspended feedback should avoid email/account enumeration. A user who just registered may see their own pending confirmation.
- Admin account management is an ordinary protected feature route with server role enforcement.
- Logout/session expiry stops AI requests, clears the active app state, selection pointers, and retrieval index, then returns to auth. It must not delete another account's saved data.
- Account switching is explicit logout then login; load only the new account's server records and local namespace.
- Import/export is always scoped to the currently authenticated account; no backup/client-supplied owner ID can assign records to another account.
- Keep the current sign-in flow and the current admin appearance/behavior until the approved transition is verified.

## 11. Testing strategy

Keep unit, PostgreSQL integration, and browser tests separate. Use only dedicated non-production test databases; do not use production or silently substitute `TEST_MIGRATION_DATABASE_URL` for `TEST_DATABASE_URL`.

### Unit/request tests

- Username/email normalization, validation, password bounds/hash verification, status transitions, duplicate/race outcomes, and role rules.
- Generic login/register/reset responses that resist enumeration.
- Pending, rejected, suspended, and wrong-password login denial; active login/session creation.
- Every write path requires the existing CSRF header and JSON/binary content contract.
- Admin-only middleware checks the database role and denies a forged session role/body field.
- Suspension and session-version change invalidate a previously issued session on its next protected request.
- No logs or API responses disclose hashes, tokens, private content, or provider credentials.

### PostgreSQL integration tests (`TEST_DATABASE_URL`)

- Create synthetic admin, user A, and user B; never use real tester data.
- Registration inserts pending exactly once; duplicate/case-variant email does not change credentials/status or create duplicates.
- Admin approval/rejection/suspension/reactivation and audit records; ordinary users cannot invoke actions.
- Active A and B have isolated deck/card/review/brief rows. Cross-user list, read by ID, update, delete, restore, grade, deck change, stats, import and parent-ID tampering cannot cross ownership.
- Parent/child ownership constraints reject a card attached to another user's deck and review attached to another user's card.
- Existing legacy admin records retain IDs and counts after backfill; assignment workspace owner mapping is verified.
- Test migration reruns, checksum/ordering, rollback/failure behavior, and cleanup. The tests must refuse destructive execution against production.
- Test session revocation by invalidating a logged-in user's existing cookie after suspension or admin revoke.

### Browser tests

- Registration/pending/login/admin flows, protected navigation, expiry/revocation, logout and account switching.
- On one browser profile, seed distinct A/B local data and verify the app never renders the other account's partition; test migration of existing legacy local data to the original admin only.
- Confirm export/import, notes/documents/Tutor history, selected material, caches and undo snapshots are account-scoped.
- If local content is not moved server-side, explicitly test and document the separate-profile beta limitation; do not claim server-enforced confidentiality for it.
- AI source selection/history from A cannot be returned to B through an ID or API request. For server-backed material, test backend source resolution with cross-user IDs.

### Regression and evidence

- Re-run the existing `npm test` suite and dedicated DB suites after implementation, including existing admin login, assignment, deck/card/review, file, backup, AI, and local workflows.
- Existing DB route tests were previously skipped because the exact `TEST_DATABASE_URL` was unavailable; P5 assignment deletion/ownership and production behavior remain Unverified. The P5 browser deletion check used a mocked card API. Do not mark those gaps closed as part of this design exercise.

## 12. Staging and closed-beta deployment

1. Provision a separate staging application/environment and a separate Neon database. Use separate `DATABASE_URL`, `SESSION_SECRET`, admin credentials, and any AI credential. Never point staging/tests at production and never copy production user data into staging.
2. Use synthetic data for migration and account tests. If an anonymized production copy is ever requested, obtain explicit privacy/production approval first; this specification does not authorize it.
3. Keep beta registration disabled by default with a server-side feature flag. The kill switch must stop new registrations and tester logins while retaining an emergency administrator path.
4. Deploy only to staging after migration integration tests pass. Verify backup/restore on staging and account export before onboarding.
5. Enable registration for the small closed beta only after admin approval, ownership tests, file/AI isolation tests, and an approved data/retention policy. Admin manually approves approximately 3–4 pending testers; testers create their own credentials.
6. Do not treat the repository's manual Render instructions as proof of a staging deployment. No checked-in Render/Docker deployment manifest was found; decide whether to create a separate staging service through the existing deployment provider and assess cost/secret handling.
7. Record each staging release, migration checksum, test results, backup evidence, and account lifecycle audit. Production deployment/database operations require separate explicit authorization.

## 13. Recommended implementation phases and dependencies

This sequence is proposed only. Each phase requires approval and its own verification checkpoint.

| Phase | Deliverable | Depends on / exit criteria |
|---|---|---|
| MU-0: Decisions and threat model | Resolve identity/email, recovery, retention/deletion, file storage, session timeout, admin protection, and staging constraints; A-D are approved | Required before schema or auth work |
| MU-1: Staging and migration rehearsal | Isolated staging DB/app, synthetic fixtures, snapshots, migration and rollback rehearsal | MU-0; no production data |
| MU-2: Account schema and legacy-admin bootstrap | Account/status/role/audit/token schema, deterministic admin mapping, verified ownership backfill plan and counts | MU-1; explicit schema/data approval |
| MU-3: Authentication and lifecycle | Registration pending, active-only login, status/session checks, password/reset/verification decision, feature flag | MU-0/MU-2; auth integration tests |
| MU-4: Backend ownership | Owner-scoped repositories for decks/cards/reviews/assignment workspaces and any new server resources; admin API | MU-2; cross-user integration tests |
| MU-5: Workspace migration and cache boundary | Implement the approved server-authoritative domains; migrate admin-local records; add account-scoped cache/sync failure handling | MU-0/MU-4; blocks the private-workspace claim |
| MU-6: Frontend and AI/file isolation | Registration/pending/admin/account UX; account state reset; authorized AI source resolution; local partitioning | MU-3 through MU-5 |
| MU-7: Closed staging beta | 3–4 synthetic/consenting testers, logs/audit, backup/export, kill-switch and support rehearsal | All prior exit gates; explicit beta deployment approval |

P6 implementation is not part of this plan. P4/P5 verification must remain visibly open until completed on their own authorized non-production/browser evidence.

## 14. Decisions requiring administrator approval

1. **Identity:** username + email + password versus email-only login; normalized uniqueness rules; whether the existing admin must add and verify an email.
2. **Email verification and recovery:** require verified email before approval, and whether to select an email provider. If no provider is approved, what is the safe recovery path?
3. **Account lifecycle:** whether rejected accounts can be reopened, duplicate registration response, pending expiration, and any account deletion/reapplication semantics.
4. **Privacy/storage scope:** Decisions A/B approve server-authoritative private records and same-profile isolation. Their implementation, migration, and verification remain pending.
5. **File retention/storage:** choose PostgreSQL `bytea` or an approved private object-storage provider; approve size/quota, retention, export, deletion, and backup consistency. No object storage is currently present.
6. **Legacy admin cutover:** approve seeding the existing admin from environment credentials, preserving the existing owner ID and records, and forcing a one-time re-login versus attempting session migration.
7. **Session policy:** idle/absolute timeout, session-version revocation behavior, and whether admin MFA/step-up authentication is required.
8. **Admin oversight:** which lifecycle events and basic activity may be visible; retention period and whether an audit reason is required.
9. **Data deletion/retention:** suspension retention, user-initiated closure, admin deletion, backups, and local copies on other devices.
10. **Beta operations:** staging provider/service, cost, beta account cap/registration flag, support process, and AI-provider privacy approval.
11. **Migration/rollback:** approve additive migration/backfill only after dedicated staging verification; approve the non-reversible point after tester-owned data exists and the recovery/export plan.

Decisions A-D are approved architecture, not implementation authorization. Remaining recommendations must be explicitly approved and implementation separately authorized; multi-user access must remain disabled until acceptance tests pass.
