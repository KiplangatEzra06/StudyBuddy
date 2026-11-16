# StudyBuddy P3-MU Security Review

**Status:** Design review; Decisions A-D are approved but unimplemented; no multi-user implementation or security test was performed.

See [P3_MU_FINAL_DECISION_RESOLUTION.md](./P3_MU_FINAL_DECISION_RESOLUTION.md) for the consolidated decision register and staging entry criteria.

**Review date:** 2026-11-16
**Scope:** Repository evidence for the proposed 3–4 tester closed beta. This is not a penetration test, production review, or certification.

## 1. Executive conclusion

**Do not enable independent accounts on the current implementation.** The current single-admin session gate does not distinguish users. Decks, cards, and reviews are shared PostgreSQL records with no owner column, while browser learning data and account-related pointers are origin-wide. A second authenticated account would therefore be able to use global API records and could encounter prior browser data.

P3's existing single-admin boundary is implemented and tested to its defined scope. Decisions A-D are approved architecture and beta-scope requirements, not implemented controls. The approved account-state rules, ownership migration, storage provider, and administrator recovery details still require implementation or remaining design approval and verification before beta access.

## 2. Scope and threat model

### Assets

- Account credentials, sessions, status, role, and administrator actions.
- Decks, cards, review answers/progress, assignment snapshots and extracted brief text.
- Browser documents/file bytes, notes, classes, assignments, quizzes, timer history, Tutor conversations, preferences, and backups.
- AI prompts and submitted source/history, provider credentials, and generated materials.

### Threat actors and boundaries considered

- Unauthenticated internet caller attempting to access APIs or enumerate accounts.
- Authenticated tester attempting to access or mutate another account's records.
- User switching accounts or logging out in a shared browser profile.
- Forged ownership/role fields in requests, imports, or AI references.
- Compromised or stale administrator session.
- Malformed uploads, imported data, or model/source content crossing into trusted operations.

This review does not assess the production host, live production database, provider-side retention, source-code dependency vulnerabilities, or operational incident response beyond repository documentation.

## 3. Evidence-backed findings

| ID | Severity if multi-user is enabled before remediation | Finding and evidence | Required disposition |
|---|---|---|---|
| MU-SEC-01 | **Critical** | `decks`, `cards`, and `reviews` have no owner columns; repositories select or mutate by resource ID. The shared `requireAuth` gate only proves that the single configured administrator logged in. | Block multi-user access until records have verified owner assignment, all operations are owner-scoped, and cross-account tests pass. |
| MU-SEC-02 | **High** | Browser IndexedDB/localStorage/sessionStorage are origin-wide and not keyed by account. Frontend logout and the API client's 401 handler reset `state.appInitialization` and show login but do not clear all singleton state or local records. Bootstrap reloads local data and feature initialization is guarded separately. | Implement the approved server-authoritative workspace and account-scoped cache. Verify session/account identity before cache hydration; clear or safely preserve drafts on logout/switch; invalidate in-flight work. |
| MU-SEC-03 | **High** | Tutor history, materials, and references are client-supplied. AI request validation checks shape and bounds, not whether a reference belongs to the authenticated user. Local indexing uses singleton app state. | Persist conversations per account; assemble context server-side from owner-validated source IDs; never trust submitted text/IDs as authorization. Reset state and abort/invalidate in-flight requests on identity changes. |
| MU-SEC-04 | **High / unverified mapping** | `assignment_workspaces` is owner-scoped by a deterministic ID derived from `ADMIN_USERNAME`; tests prove isolation for synthetic owner IDs, not ownership of current live rows. | Before migration, inspect only an authorized non-production target, enumerate distinct owner IDs, compare with the expected admin ID, and stop on any mismatch. Never infer ownership. |
| MU-SEC-05 | **High** | Current administrator credentials are environment-only; there is no account table, account status/role, registration, recovery, or admin UI. Existing sessions hold `authenticated` and `ownerId`; there is no account-status or session-version lookup. | Approve a fail-closed admin bootstrap and account/session model. Load active status and role from the database on every protected request; invalidate legacy sessions at cutover. |
| MU-SEC-06 | **High** | Full backup import merges browser records and imports cards through the API. Existing backup data has no trustworthy account identity. | Scope export to the active account and assign ownership server-side on import. Reject/ignore all imported owner, role, status, and account identity claims. Bind workspace restore to its account; restrict legacy unscoped import to the verified administrator account with conflict quarantine and preserved source data. |
| MU-SEC-07 | **Medium** | Session cookie is rolling with a 30-day max age. Login rate limiting is five failed attempts per IP per 15 minutes; API/AI counters are process-local. There is no multi-account rate-limit or revocation policy. | Decide beta idle/absolute timeout, registration/reset limits, session revocation, and whether staging requires a shared limiter. Do not silently add an external store. |
| MU-SEC-08 | **Medium** | No email delivery/reset provider, administrator MFA/step-up, account lifecycle audit, or retention/deletion policy was identified. | Treat these as explicit product/security choices, not implemented controls. Define safe administrator recovery before cutover. |
| MU-SEC-09 | **Medium / operational** | P4/P5 database route integration is unverified when `TEST_DATABASE_URL` is absent; production proxy/cookie behavior is also unverified. Rate limiting assumes one trusted proxy. | Close the dedicated route-test gap and verify deployment topology in non-production before release; do not claim production assurance from repository tests. |

These severities describe the risk **if accounts are enabled prematurely**. The first three are not evidence that the intentionally single-admin application currently exposes data to unauthenticated callers.

## 4. Existing controls verified in code

- Credentials are checked with bcrypt; successful login regenerates the session. Username comparison uses a timing-safe digest comparison.
- Protected API routes require an authenticated server-side session. The owner ID is derived from configured admin identity; a mismatched session owner is destroyed and denied.
- Assignment brief repository list/save/remove operations include the session-derived owner in SQL.
- Mutating requests use the existing `X-Requested-With: StudyBuddy` contract, JSON content-type enforcement, and a binary upload exception for assignment validation.
- `express.json` has a 10 MiB bound; assignment uploads have a 10 MiB bound and validation checks filename/type/size and basic content signature.
- Helmet is configured; the API is same-origin and no credentialed CORS policy is enabled.
- P4 request-shape allowlists, safe error responses, AI error redaction, and rate limits are documented in `API_SECURITY_POLICY.md`.
- P5 processing limits and untrusted-source prompt boundaries are documented in `FILE_SECURITY_POLICY.md`. These are defense-in-depth, not ownership controls or a guarantee against prompt injection.

These controls protect the existing single-admin design; they do not supply account-level isolation. Database-backed route behavior and deployed cookie/proxy behavior remain unverified where noted in the implementation log.

The approved target requires PostgreSQL to be authoritative for every private workspace domain. Browser account namespaces, clearing, and auth epochs reduce accidental crossover but are not a confidentiality control against someone with unrestricted access to the same operating-system account and developer tools. No ordinary IndexedDB/localStorage mechanism can support a stronger claim.

## 5. Required controls before multi-user beta

### Identity and sessions

- Registration creates only `pending` accounts; no session until admin approval and any separately approved verification requirement.
- Public errors resist account enumeration. Duplicate uniqueness is enforced by database constraints.
- Account ID, status, and role are server-generated and server-resolved; no client or import field can set them.
- Every protected request loads current account status/role and checks session revocation/version. Suspension and revocation block existing sessions on the next request.
- Admin routes check active status and admin role on the server for every request, require CSRF validation, and write privacy-minimized audit events.
- Keep secrets, reset/verification tokens, and private study content out of logs and administrative list responses.
- Agree on admin MFA/step-up, recovery, account deletion, retention, and session lifetime before implementation.

### Data and AI isolation

- Add and backfill owner keys for every server-side private resource. Enforce owner predicates for list/read/write/delete/restore/export/search/analytics and validate same-owner parent relationships in both SQL and constraints.
- Validate the legacy administrator's owner mapping before writes. Preserve IDs, counts, review history, scheduling values, timestamps, and assignment workspace data.
- Implement server-authoritative APIs for all private workspace data as approved. Namespacing local keys only prevents accidental UI crossover and is not protection from a person with same-profile storage access.
- Clear or switch all account-specific in-memory state, active pointers, material indexes, caches, undo state, and pending async work at logout/account change.
- Resolve every server-backed AI source through the active account's owner-scoped repository. Do not trust client-supplied history, text, or source IDs as proof of access.
- Make imports/exports account-scoped and preserve existing local data until a verified migration and rollback decision.

### File and operational boundaries

- Keep current bounded file handling. Persist private file bytes only after a storage provider/database approach and retention/deletion policy are approved; keep metadata and extracted content owner-scoped in PostgreSQL.
- Ensure document IDs, filenames, local paths, archive entries, and AI references cannot select another account's content or privileged filesystem operation.
- Audit any future background job/cache key for account ownership and deletion/retention behavior.
- Run all account and migration tests with synthetic data on an isolated non-production database. No production data may be used for ownership tests.

## 6. Residual risks and unresolved decisions

1. Approved server-authoritative persistence is not implemented for documents, notes, classes, assignments, quizzes, timer sessions, Tutor history, and preferences. Current local records cannot provide backend-enforced isolation.
2. The current legacy admin and any assignment owner IDs have not been verified against actual production rows; production must not be accessed as part of this design review.
3. Email verification/reset delivery, admin recovery/MFA, multi-admin policy, retention/deletion, and rejected-account reapplication are unresolved.
4. The current Free Neon test project has six-hour history but no scheduled snapshots; the earlier restore test had no application records. Application-level recovery and RTO remain unverified.
5. Provider-side AI data retention is outside repository control and remains unknown.
6. General PostgreSQL route tests and deployed proxy/cookie behavior remain unverified as recorded in `DEVELOPMENT_LOG.md`.

## 7. Approval and release gates

This review recommends **no multi-user enablement until the remaining decisions are resolved and implementation is verified**:

- Account identifiers, username/email normalization, verification, and recovery.
- Implementation of the approved pending/active/rejected/suspended lifecycle; rejection/reapplication and deletion/retention details.
- Single-admin bootstrap, administrator recovery/MFA, and session timeout/revocation.
- Document-byte storage provider/database approach, quota, and retention.
- Schema/backfill, test/staging environment, backup/recovery targets, and rollback point.

The server-authoritative private workspace, same-profile isolation, account-state rules, and staging scope are approved and must not be changed to browser-local ownership or production rollout. After remaining decisions, require the test gates in `MULTI_USER_TEST_PLAN.md` and the entry criteria in `P3_MU_FINAL_DECISION_RESOLUTION.md`. Passing tests and these documents do not authorize deployment or production access.
