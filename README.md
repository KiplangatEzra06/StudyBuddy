# StudyBuddy

StudyBuddy is a React and TypeScript study workspace backed by Express, Prisma, and PostgreSQL.

## Local development

Requires Node.js 22 or newer.

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run dev
```

Open `http://localhost:5173`.

The Vite app proxies `/api` and `/auth` to the Express server at `http://localhost:4000`.

## Deploying on Render

Create a Web Service with the repository root as its root directory:

- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm start`
- Node.js: 22.12.0 or newer

Configure `NODE_ENV=production`, `DATABASE_URL`, `SESSION_SECRET`, and `APP_ORIGIN` for the deployed site. Render supplies `PORT`; set `FILES_DIR` to a persistent disk path if uploaded files and backups must survive redeployments.

## Scripts

- `npm run dev` - start the API and web app
- `npm run dev:api` - start only the API
- `npm run dev:web` - start only Vite
- `npm run typecheck` - validate TypeScript
- `npm run build` - create the production web build
- `npm run db:generate` - generate the Prisma client
- `npm run db:migrate` - deploy migrations
