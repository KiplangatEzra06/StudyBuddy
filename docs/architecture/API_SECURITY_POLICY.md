# API Security Policy

**Status:** P4 endpoint inventory and P5 file controls are verified against implementation and unit/request tests. PostgreSQL route integration remains Unverified because `TEST_DATABASE_URL` is not configured.
**Scope:** Existing same-origin Express API and its public health endpoint. This policy preserves the current single-admin session model and API response shapes.

## Shared policy

- The browser UI and API are served by the same Express origin. No CORS middleware or `Access-Control-Allow-Origin` response is configured; cross-origin browser clients are not supported. Do not add a credentialed wildcard origin.
- `GET /health`, `POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/me` are the explicit unauthenticated route exceptions. `GET /api/ai/health` is authenticated. All other `/api` endpoints require the authenticated server-side session and the P3 server-derived owner identity. There are no per-user roles.
- State-changing API methods (`POST`, `PUT`, `PATCH`, `DELETE`) require `X-Requested-With: StudyBuddy`. JSON routes require `application/json`; only the assignment-brief validation upload accepts `application/octet-stream`. The session cookie remains `HttpOnly`, `SameSite=Lax`, and secure in production. Read-only methods are CSRF-exempt.
- JSON request bodies are limited to 10 MiB. The raw assignment-brief upload is limited to 10 MiB. Multipart form uploads are not accepted. The brief's extracted text is limited to 2,000,000 characters.
- Assignment-brief uploads are checked for allowed filename extension, declared MIME type, size, and basic content signature; TXT must be UTF-8. Bytes are validated in memory and are not retained by the API. See `FILE_SECURITY_POLICY.md` for local document, DOCX, backup, and AI source-content controls.
- Helmet is enabled with the application's current Content Security Policy and default security headers. The current CSP permits inline scripts/styles and selected static CDNs; changing those frontend compatibility assumptions is outside P4.
- Rate limits use `express-rate-limit`'s in-memory store, keyed by the client IP behind the configured one-proxy trust setting: login failures are limited to 5 per 15 minutes; AI endpoints to 20 per minute; other authenticated `/api` traffic to 300 per minute. Login, logout, and session-status routes are mounted before the general authenticated API limiter. Limits reset on process restart and are not shared across instances.
- Error responses use JSON `{ "error": "..." }`. Request errors use 400, authentication 401, CSRF 403, missing resources 404, conflicts 409, oversized bodies 413, unsupported media types 415, rate limiting 429, and temporary service/provider failures 503/502 as applicable. Unexpected errors return a generic 500 without stack traces, SQL, credentials, or filesystem paths. Tutor streaming errors use the existing server-sent-event error shape after headers are sent.
- Upstream AI-provider authentication failures (401/403) are returned as a sanitized 502 so the frontend does not mistake them for an expired StudyBuddy session. StudyBuddy's own unauthenticated API requests continue to return 401. Existing provider quota handling (503) and request-size handling (413) are unchanged; other upstream statuses are not broadly remapped.

## Endpoint policy matrix

| Endpoint | Authentication / authorization | CSRF | Request shape, content type, size, and validation | Rate limit | Safe error behavior |
|---|---|---|---|---|---|
| `GET /health` | Public liveness response; no study data | N/A | No query or body | None | JSON `{status}` |
| `POST /api/auth/login` | Public; establishes the single-admin session | Required | JSON, at most 10 MiB; only `username` and `password`, both bounded strings | 5 failed attempts / 15 min / IP | Generic credential failure; malformed fields 400; throttling 429 |
| `POST /api/auth/logout` | Public session operation; destroys only the current session | Required | JSON `{}`; at most 10 MiB | None | 204 on success; generic 500 if session destruction fails |
| `GET /api/auth/me` | Public; reports only whether the current session is authenticated | N/A | No query or body | None | JSON `{authenticated}` |
| `GET /api/ai/health` | Authenticated single admin | N/A | No query or body; provider check happens only when explicitly requested | 20/min plus general authenticated API limit | Safe provider status; no provider details or secrets |
| `POST /api/ai` | Authenticated single admin | Required | JSON, at most 10 MiB; `input` string ≤4,000 chars; `history` ≤40 user/assistant messages of ≤4,000 chars each; ≤12 references, ≤6,000 chars each and ≤32,000 total; ≤8 material catalogue items; optional boolean `stream` | 20/min plus general authenticated API limit | 400 for malformed input; generic safe provider errors; existing SSE error event when streaming |
| `POST /api/cards/generate` | Authenticated single admin | Required | JSON, at most 10 MiB; `notes` ≤6,000 chars; `topic` ≤120 chars; optional integer `count` 1–15 | 20/min plus general authenticated API limit | Validation 400; generic safe provider failure |
| `POST /api/generate-notes` | Authenticated single admin | Required | JSON, at most 10 MiB; only `document`; text ≤16,000 chars; bounded optional title/course/unit and ID | 20/min plus general authenticated API limit | Validation 400; safe AI error |
| `POST /api/generate-flashcards` | Authenticated single admin | Required | Same document contract as note generation | 20/min plus general authenticated API limit | Validation 400; safe AI error |
| `POST /api/generate-quiz` | Authenticated single admin | Required | Same document contract as note generation | 20/min plus general authenticated API limit | Validation 400; safe AI error |
| `GET /api/decks` | Authenticated single admin | N/A | No query or body | 300/min | Database failures return generic 503 |
| `POST /api/decks` | Authenticated single admin | Required | JSON, at most 10 MiB; only `name`, non-empty string ≤120 chars | 300/min | Validation 400; duplicate-name behavior remains compatible |
| `PATCH /api/decks/:id` | Authenticated single admin | Required | Positive PostgreSQL ID; JSON `{name}`, non-empty string ≤120 chars; no query | 300/min | Invalid ID 400; missing deck 404; duplicate name 409 |
| `DELETE /api/decks/:id` | Authenticated single admin | Required | Positive PostgreSQL ID; empty JSON object; no query | 300/min | Invalid ID 400; missing deck 404 |
| `GET /api/cards` | Authenticated single admin | N/A | No query or body | 300/min | Database failures return generic 503 |
| `POST /api/cards` | Authenticated single admin | Required | JSON, at most 10 MiB; card fields only; front ≤500, back ≤2,000, metadata bounded and typed; optional positive deck ID | 300/min | Validation 400; missing deck 404 |
| `PATCH /api/cards/:id` | Authenticated single admin | Required | Positive PostgreSQL card ID; same card fields as create plus required positive `deck_id`; no query | 300/min | Invalid input 400; missing card/deck 404 |
| `DELETE /api/cards/:id` | Authenticated single admin | Required | Positive PostgreSQL card ID; optional query `purge=true|false`; empty JSON object | 300/min | Invalid ID/query 400; missing card 404 |
| `POST /api/cards/:id/restore` | Authenticated single admin | Required | Positive PostgreSQL card ID; empty JSON object; no query | 300/min | Invalid ID 400; unavailable card 404 |
| `POST /api/cards/import` | Authenticated single admin | Required | JSON, at most 10 MiB; only `cards`, at most 5,000 object records; each card text/metadata validated. Explicitly ignored legacy scheduling/ID fields do not establish ownership or database fields | 300/min | Invalid rows 400; database failures return generic 503 |
| `POST /api/cards/save` | Authenticated single admin | Required | JSON, at most 10 MiB; `topic` and/or positive `deck_id`; 1–15 cards; same card text/metadata bounds | 300/min | Validation 400; missing deck 404 |
| `GET /api/review/next` | Authenticated single admin | N/A | Optional `limit` positive integer (default 10, capped at 20); optional positive `deck_id`; reject other query fields | 300/min | Invalid query 400; database failures return generic 503 |
| `POST /api/review/grade` | Authenticated single admin | Required | JSON, at most 10 MiB; positive `card_id`; `user_answer` string ≤4,000 chars; optional integer `response_ms` in 0–86,400,000 | 20/min plus general authenticated API limit | Validation 400; missing card 404; safe AI/database errors |
| `GET /api/stats/topics` | Authenticated single admin | N/A | No query or body | 300/min | Database failures return generic 503 |
| `PUT /api/assignments/:assignmentId/brief/validate` | Authenticated single admin | Required header; binary upload exception | Assignment ID 1–128 `[A-Za-z0-9_-]`; `application/octet-stream`, at most 10 MiB; `X-Document-ID` 1–128 `[A-Za-z0-9_-]`; filename and declared MIME type validated | 300/min | Invalid metadata/file 400; unsupported media 415; oversized body 413 |
| `GET /api/assignments/briefs` | Authenticated single admin; rows scoped to session owner | N/A | No query or body | 300/min | Database failures return generic 503 |
| `PUT /api/assignments/:assignmentId/brief` | Authenticated single admin; owner comes only from session | Required | JSON, at most 10 MiB; assignment ID 1–128 `[A-Za-z0-9_-]`; only `assignment`, `documentId`, `extractedText`, `sourceType`, `fileName`, `fileType`, `fileSize`; exact nested assignment fields; extracted text ≤2,000,000 chars; file metadata must match prior validation | 300/min | Validation 400; database failures return generic 503 |
| `DELETE /api/assignments/:assignmentId/brief` | Authenticated single admin; deletion scoped to session owner | Required | Assignment ID 1–128 `[A-Za-z0-9_-]`; empty JSON object; no query | 300/min | Invalid ID 400; idempotent 204 |
| Unknown `/api` path or method | Protected by the normal API session gate unless it is an auth exception | Same write-method rules | No endpoint-specific body contract | Normal applicable API limit | JSON 404 after authentication |

## Implementation notes and unresolved deployment limits

- Verification after the provider-status correction: focused request-security tests passed 8/8; `npm test` completed with 48 passed, 0 failed, and 1 skipped. The route database integration test also ran separately and skipped because `TEST_DATABASE_URL` is absent from the process environment and local `.env`. A separate migration-test URL is not substituted because this route suite uses its configured database schema directly. Changed-JavaScript syntax checks and `git diff --check` passed.
- P5 verification added bounded browser file processing, JSON import/export ceilings, safe backup document MIME handling, and untrusted-source prompt boundaries. Full `npm test`: 58 passed, 0 failed, 1 skipped; the skipped `test/db.routes.test.js` reports that `TEST_DATABASE_URL` is unset. No production or database verification is claimed.
- No new validation, CORS, or rate-limiting dependency is required. Preserve the existing `X-Requested-With` CSRF contract; do not add a second token mechanism without separate approval.
- PostgreSQL deck/card/review records remain single-admin data. This policy does not enable multi-user access or trust request-supplied owner IDs.
- `trust proxy = 1` assumes the deployment exposes the app through one trusted proxy. Confirm that assumption against the deployment before release; changing production proxy configuration is not part of this task.
- Rate-limit counters are per process/IP because the current deployment has no shared limiter store. Do not describe the current limits as globally coordinated across multiple instances.
- P5 controls are summarized in `FILE_SECURITY_POLICY.md`. No malware scanner or server-side PDF/DOCX parser was added; assignment upload bytes remain transient, and uploaded/retrieved content remains untrusted.
- AI provider credentials remain optional during startup and are checked only inside the provider service when an AI operation is requested.

## Approved P3-MU target (not active policy)

The active policy above remains single-admin. P3-MU decisions A (server-authoritative private workspace) and B (same-profile account isolation) are Approved architectural requirements, but are not implemented or active policy. Do not treat this target as a deployed control:

- Add public registration/verification/recovery endpoints with rate limits and generic enumeration-resistant responses. Registration creates `pending` accounts only; it never creates an authenticated session.
- Keep the existing same-origin cookie and CSRF header contract unless a separately approved decision changes it. Account status and role must be loaded from PostgreSQL on each protected request; session-cached role or client-supplied owner IDs are never authority.
- Add active-account and admin middleware. Admin routes must enforce the database role, validate inputs, require CSRF on writes, and audit lifecycle/session actions.
- Scope every private resource query, including deck/card/review/assignment and future document, note, class, quiz, activity, Tutor, and preference data, by the server-derived account; verify same-owner parent relationships in SQL and repositories. Current global card/deck/review APIs are not safe for multiple accounts.
- Browser data is an account-scoped cache only. Verify authenticated identity before cache hydration; clear or safely preserve account-bound drafts on logout/switch; cancel or invalidate in-flight requests and background work. Browser namespaces do not protect data from unrestricted same-OS-account/developer-tools access.
- AI conversations are account-owned; server-side context assembly resolves source IDs through owner-scoped repositories. Browser-supplied history/text is not proof of ownership. Revalidate account identity before persisting asynchronous AI results.
- The multi-user status, session-revocation, registration, recovery, rate-limit-store, and email-verification designs remain subject to decisions in `MULTI_USER_ARCHITECTURE_SPEC.md`; the approved storage/isolation requirements do not authorize implementation, rollout, or production changes.
