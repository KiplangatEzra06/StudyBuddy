# StudyBuddy architecture

StudyBuddy is a React and TypeScript application built with Vite. Its Express API is implemented in TypeScript and uses Prisma with PostgreSQL.

## Runtime entrypoints

- `index.html` is the Vite app shell and mounts `src/main.tsx`.
- `src/app/App.tsx` provides routing, account gating, query state, and shared UI providers.
- `server/index.ts` starts the API and serves the production Vite build from `dist/`.
- `vite.config.ts` proxies `/api` and `/auth` to the local API during development.
- `prisma/schema.prisma` and `prisma/migrations/` define the current database schema and migrations.

## Frontend

- `src/app/components/` contains the responsive application shell and shared UI components.
- `src/app/pages/` contains the route-level views.
- `src/app/lib/` contains API, formatting, offline, and class-name utilities.
- `src/styles.css` defines the UI theme and global styles using Tailwind CSS.

The legacy native-JavaScript frontend has been removed. New UI code belongs under `src/`.

## API and data

- `server/routes/` defines authenticated API endpoints.
- `server/services/` contains application operations.
- `server/ai/` contains tutor provider, retrieval, and memory logic.
- `server/db.ts` provides the parameterized SQL interface used by services.
- `server/files.ts` manages private file storage.

Account ownership is enforced in API services and database records. Session authentication and account status are handled by `server/auth.ts`.

## Development and verification

Use `npm run dev` to run the API and Vite together. Run `npm run typecheck` and `npm run build` for validation. Configure a dedicated non-production `DATABASE_URL` before running `npm run db:migrate`.
