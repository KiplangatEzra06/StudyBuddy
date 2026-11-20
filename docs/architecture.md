# StudyBuddy architecture

StudyBuddy is a single-user study application served by Express. Its browser UI is native JavaScript modules; server-backed flashcards, reviews, assignment briefs, authentication, and AI requests use the same-origin API. Documents, notes, classes, assignments, quizzes, timer sessions, and Tutor history are stored in the browser.

## Runtime entrypoints

- `server.js` loads environment configuration, starts the HTTP listener when run directly, and exports the Express app for tests.
- `backend/app/index.js` composes middleware, sessions, API routers, static files, and error handling.
- `public/index.html` is the served app shell. The repository-root `index.html` redirects static-host visits to `public/index.html`.
- `public/app.js` loads the frontend entrypoint in `frontend/app/main.js`; `main.js` imports `app/bootstrap.js`.
- Express serves browser modules at `/frontend/` and public assets at `/`.

## Backend

The usual request path is **routes → controllers → services and repositories**:

1. `backend/routes/` maps HTTP methods and paths to controller handlers.
2. `backend/controllers/` validates requests, coordinates the domain work, and writes responses.
3. `backend/services/` holds reusable validation, normalization, AI-provider, database-error, ownership, assignment-brief, and SM-2 behavior.
4. `backend/repositories/` contains SQL operations for decks, cards, and reviews; controllers pass the database query helpers to those operations.

`backend/routes/auth.js` owns the small session login/logout/status handlers directly. The assignment-brief router also contains its request-specific upload and persistence flow while using the assignment-brief service for file and text validation. Middleware in `backend/middleware/request.js` enforces authentication and CSRF/content-type requirements; `backend/middleware/request-validation.js` applies endpoint body/query allowlists and shared shape checks; `backend/middleware/errors.js` maps parser failures and unexpected errors to safe responses. Unknown API paths return JSON 404 responses after the session gate. `backend/config/prompts.js` contains AI prompts.

### Identity and data ownership

- `POST /api/auth/login` is the credential-based entry point. All other `/api` routes pass through the shared authenticated-session middleware.
- The server derives the current single-admin owner ID from the normalized configured `ADMIN_USERNAME`; client request fields never establish identity. Authenticated requests with a missing legacy owner ID are assigned the configured server-derived ID. A session carrying a different owner ID is invalidated and receives the existing generic 401 response.
- PostgreSQL `assignment_workspaces` records are owner-scoped. Assignment-brief controllers take the owner ID only from the authenticated session; repository reads, upserts, and removals bind that owner in SQL.
- Decks, cards, and review records are protected by the single-admin API gate but have no per-row owner column. They are singleton-admin data, not multi-user-isolated records. The owner-scoped target is approved, but do not enable multiple accounts until a reviewed schema/data migration is separately authorized and verified.
- PostgreSQL session rows store server-side session state. Browser IndexedDB records remain local to the browser profile and are not server-authenticated or cross-device synchronized.

The approved P3-MU target is PostgreSQL/backend authority for all private workspace records, with stable immutable account IDs and same-browser-profile ownership isolation. Public accounts remain pending until admin approval; only active accounts may access protected features. The initial beta is limited to the admin plus approximately 3-4 testers on isolated staging, with production reserved for separate approval. IndexedDB/localStorage may only be account-scoped caches/drafts; they are not authoritative and do not protect data from unrestricted access to the same operating-system account and developer tools. These are approved decisions, not implemented features. See [P3_MU_FINAL_DECISION_RESOLUTION.md](./architecture/P3_MU_FINAL_DECISION_RESOLUTION.md) for the approval checklist and implementation gates.

`db/pool.js` owns the PostgreSQL pool and query helpers; numbered SQL files in `db/migrations/` define the schema, and `db/migrate.js` exposes status, migration, and baseline-adoption commands. `db/schema.sql` is a compatibility pointer. `scripts/hash-password.js` creates the configured password hash. `backend/services/sm2.js` is the sole SM-2 implementation and is imported directly by the review controller and tests.

## Frontend

Frontend responsibilities are organized into `app/`, `features/`, `services/`, and `shared/`:

- `frontend/app/` contains the entrypoint, bootstrap, authentication flow, and page navigation. The bootstrap loads data into shared state, initializes modules, and coordinates whole-app rendering.
- `frontend/features/` contains the UI and interaction modules: assignment briefs, assignments, calendar, classes, dashboard, documents, flashcards, learning/review, notes, progress, quiz, settings, timer, and Tutor. Tutor source indexing and Tutor Markdown rendering live in `tutor-sources.js` and `tutor-markdown.js`.
- `frontend/services/` provides the authenticated API client, IndexedDB access, and assignment-brief API adapter.
- `frontend/shared/` contains shared state, the cross-feature event bus, and reusable data, DOM, formatting, file, Markdown, select, pagination, constants, undo, and Tutor mode/request helpers.

Features communicate through the shared event bus or callbacks supplied by the bootstrap; feature modules do not import other feature modules. `features/backup-data.js` and `features/calendar-data.js` are compatibility wrappers around the corresponding shared modules.

## Public assets and styling

- `public/design-tokens.css` defines theme tokens.
- `public/styles/base.css` contains shared page styles; `public/styles/layout.css` contains the app shell, sidebar, and mobile drawer.
- `public/styles/` contains the ordered Dashboard, Flashcards, Notes, Calendar, Classes, Documents, Quiz, Timer, Progress, Tutor, Settings, and assignment-workspace stylesheets.
- `public/components.css` loads last for shared component styles.

The repository-root `index.html` is only a static-host redirect; the Express server serves `public/index.html` directly at `/`.

## Approved P3-MU target (not implemented)

The current system remains single-admin. Decisions A-D approve the private-workspace, same-profile isolation, account-lifecycle, and staging-beta targets; account lifecycle, owner-scoped records, account management, and migration/backfill are **not implemented**, and the decisions do not authorize implementation or deployment. This audit makes no source or schema changes and does not close P4/P5 verification gaps. See the [P3-MU final decision resolution](./architecture/P3_MU_FINAL_DECISION_RESOLUTION.md), [architecture specification](./architecture/MULTI_USER_ARCHITECTURE_SPEC.md), and [migration plan](./architecture/MULTI_USER_MIGRATION_PLAN.md).

The consolidated P3-MU target architecture, test plan, and design security review are documented in [MULTI_USER_ARCHITECTURE_SPEC.md](./architecture/MULTI_USER_ARCHITECTURE_SPEC.md), [MULTI_USER_TEST_PLAN.md](./architecture/MULTI_USER_TEST_PLAN.md), and [MULTI_USER_SECURITY_REVIEW.md](./architecture/MULTI_USER_SECURITY_REVIEW.md). The target requirements are approved architecture; these documents do not enable accounts or authorize implementation.

## Tests

Run `npm test` for the Node test suite. PostgreSQL integration tests run when `TEST_DATABASE_URL` points to a dedicated test database; otherwise they are skipped.
