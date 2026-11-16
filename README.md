# Margin - Study Desk

Margin is a single-user study app with local browser features and a Neon-backed flashcard/review system.

## Frontend and backend

- The app is served from the same Express origin (`public/`), so browser requests use relative `/api/...` URLs and cookie-based auth instead of tokens.
- The backend sends AI requests through a provider-agnostic OpenAI-compatible service, validates JSON responses, and stores flashcard data in Neon Postgres.
- Local-only app data such as documents, notes, classes, assignments, quiz history, and timer sessions remain in IndexedDB.
- The frontend entrypoint and shared API/storage services are native modules under `frontend/`; backend application code is under `backend/`. See [docs/architecture.md](./docs/architecture.md).

## Local setup

Requires Node.js 22 or newer.

Copy `.env.example` to `.env` and set `DATABASE_URL` to a non-production PostgreSQL database before running migrations. Never commit `.env`.

```bash
npm install
npm run migrate
npm start
```

Open `http://localhost:3000`.

## Environment configuration

`DATABASE_URL` is required in every environment. The other requirements depend on the environment and feature:

- `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH`: required to sign in; both are required at production startup. Generate the hash with `npm run hash-password`.
- `SESSION_SECRET`: required in production and must be at least 32 characters. In non-production, an ephemeral random secret is generated when this is blank.
- `AI_BASE_URL` and `AI_API_KEY`: required only when using AI features. The app can start without AI configuration. For Groq, the base URL is `https://api.groq.com/openai/v1`.
- `AI_MODEL`: optional; defaults to `openai/gpt-oss-120b`.
- `AI_FALLBACK_MODELS`: optional; defaults to `openai/gpt-oss-20b,qwen/qwen3-32b`.
- `PORT`: optional; defaults to `3000`.
- `DATABASE_URL`: Neon pooled PostgreSQL connection string with `sslmode=require`.

Do not expose secrets in frontend code.

## Create a bcrypt password hash

```bash
npm run hash-password -- "your password here"
```

If you want to avoid putting the password in your shell history, run the command without the password argument if your shell supports it, or use a prompt-based approach.

## Auth model

- The app uses a single-user login (`/api/auth/login`) with cookie sessions.
- Sessions are stored in Neon via `connect-pg-simple` and use a custom cookie name.
- All protected `/api/*` routes require a valid session.
- The browser never stores passwords or tokens in localStorage.

## API and database notes

- The app requires `DATABASE_URL` at startup; the server fails fast with a clear message if it is missing.
- Numbered database migrations are tracked in PostgreSQL; check status and apply pending migrations explicitly.
- The session table is created by the same migration flow.
- Protected state-changing routes require JSON content and the `X-Requested-With: StudyBuddy` header.

## AI provider health check

After starting the app and signing in, open `http://localhost:3000/api/ai/health`. The authenticated endpoint sends a short test prompt and returns the model that answered, for example:

```json
{"status":"ok","model":"openai/gpt-oss-120b"}
```

The same route is available on Render after sign-in. It never returns the API key.

## Migration

```bash
npm run migrate
```

The migration command applies only ordered, unapplied SQL migrations and is safe to rerun. Check the current database state with `npm run migrate:status`. For an existing database, inspect and verify its current schema before using `npm run migrate:adopt`; adoption records the frozen baseline without executing it or modifying existing records. Never use adoption as a substitute for schema verification.
Always verify that `DATABASE_URL` points to the intended non-production database before running it. Mutating a remote database requires explicitly forwarding `--confirm-remote-database`; production additionally requires `--confirm-production`, which is not a substitute for separate approval. Destructive migrations require an additional review marker and `--approve-destructive-migrations`. See [the database recovery runbook](./docs/architecture/DATABASE_RECOVERY_RUNBOOK.md).

The current recovery targets are provisional: RPO no greater than 24 hours and RTO no greater than one business day. Verify the active Neon plan, backup retention and restore procedure against those targets before relying on them. No production recovery configuration or restore has been verified.

## Render deployment

Set the Render root directory to the repository root and use:

- Build: `npm install`
- Start: `npm start`

Add these environment variables in Render:

- `ADMIN_USERNAME`
- `ADMIN_PASSWORD_HASH`
- `SESSION_SECRET`
- `DATABASE_URL=<Neon pooled PostgreSQL connection string with sslmode=require>`

For AI features, also configure:

- `AI_BASE_URL=https://api.groq.com/openai/v1`
- `AI_API_KEY`
- `AI_MODEL=openai/gpt-oss-120b`
- `AI_FALLBACK_MODELS=openai/gpt-oss-20b,qwen/qwen3-32b`

Render provides `PORT` automatically.

Only after you confirm the login works in production should you remove any old `ACCESS_TOKEN` env var from Render.

## Legacy data import

The app includes a temporary browser export/import flow for migrating existing local data from the old GitHub Pages origin:

1. Open the old site and use the export button to download a JSON backup file.
2. Open the Render app and use the import flow in Settings.
3. The import deduplicates flashcards by deck + front + back and keeps the backup locally in the browser.

## Security notes

- Passwords are never logged.
- Session IDs and cookies are never logged.
- AI and database failures are logged server-side, but request content is kept minimal and secrets are redacted.

## Key routes

- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /health`
- `GET /api/ai/health`
- `POST /api/cards/generate`
- `POST /api/cards/save`
- `GET /api/review/next`
- `POST /api/review/grade`
- `GET /api/stats/topics`

On first app load, existing browser flashcards are imported into Neon and deduplicated by deck name, front, and back. A copy of the pre-import local cards is kept in IndexedDB as `flashcards-local-backup`; the import completion marker is stored in this browser so it is only attempted once. If the import fails, the marker is not written, allowing a retry without losing the backup.

Open Settings to export all documents, classes, assignments, flashcards, notes, quiz history, and timer sessions to a JSON backup, or import a backup. Imports merge by record ID and keep existing records when IDs collide. Backups created before classes and assignments were added remain supported. Tutor access tokens and notification permissions are not included.

Flashcards and notes also retain their individual export/import controls.
