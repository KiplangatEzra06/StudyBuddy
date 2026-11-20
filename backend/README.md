# Backend

The Node.js/Express backend serves the StudyBuddy browser app and provides its authenticated API. `server.js` is the process entrypoint and exports the Express app for tests; `backend/app/index.js` composes the middleware, routes, static hosting, and error handling.

## Request structure

Most API requests follow **routes → controllers → services and repositories**:

- `routes/` maps API paths to controller functions.
- `controllers/` validates inputs, coordinates services and repositories, and sends responses. Assignment-brief request handling lives here.
- `services/` contains shared AI parsing and validation, the provider-agnostic AI service, card normalization, assignment-brief validation, database error handling, owner IDs, and SM-2 scheduling.
- `repositories/` contains SQL-backed operations for assignment briefs, decks, cards, and reviews.
- `middleware/request.js` enforces authentication and JSON/CSRF requirements.

Authentication routes handle session login, logout, and status directly. The assignment-brief router maps paths to its controller, which uses the assignment-brief repository for persistence and the assignment-brief service for upload and extracted-text validation. The app wiring and remaining exceptions are described in [the architecture overview](../docs/architecture.md).

## Supporting modules

- `backend/config/prompts.js` stores AI prompts.
- `db/pool.js` owns the PostgreSQL pool and query helpers; numbered SQL files in `db/migrations/` define the schema, and `db/migrate.js` exposes status, migration, and baseline-adoption commands. `db/schema.sql` is a compatibility pointer.
- `scripts/hash-password.js` generates a bcrypt password hash.
- `backend/services/sm2.js` is the canonical spaced-repetition implementation; backend code and tests import it directly.
- The repository root contains `server.js`, `package.json`, and the root `index.html` static-host redirect. Express serves the actual app shell from `public/index.html`.

## Development

Copy `.env.example` to `.env` and set `DATABASE_URL` to a non-production database before migrating. Set the single-admin credentials and production session secret for production. AI provider settings are optional at startup and required only when AI features are used. Check migration status, apply pending migrations, then start the server:

```bash
npm install
npm run migrate:status
npm run migrate
npm start
```

For an existing, untracked database, verify its complete baseline first and use `npm run migrate:adopt` only when it matches exactly. Adoption records the baseline and does not execute its SQL. Production migration/adoption requires separate explicit authorization.

For remote non-production databases, explicitly forward `--confirm-remote-database`, for example `npm run migrate -- --confirm-remote-database`. See the [database recovery runbook](../docs/architecture/DATABASE_RECOVERY_RUNBOOK.md).

Run `npm test` for unit/request regression tests. Database route and migration integration tests are included as explicitly skipped tests when their separate test URLs are unset. When configured, both require exact `TEST_DATABASE_*` or `TEST_MIGRATION_DATABASE_*` host/port/name identities and the independently maintained `PRODUCTION_DB_*` identity; both reject production and a database matching `DATABASE_URL`. The route suite migrates and removes only a generated schema on its verified test database. The migration suite likewise creates and drops a generated schema, and both require a direct (non-pooled) PostgreSQL endpoint.

Migration target identity requirements and exact local, test, staging, and production configuration are documented in [MIGRATION_TARGET_BINDINGS.md](../docs/architecture/MIGRATION_TARGET_BINDINGS.md). A target label alone never authorizes a remote migration.
