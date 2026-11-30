# Instructions for AI coding assistants (Cursor, Claude, Copilot)

Read these before you start any task, in this order:

0. `docs/README.md` - how the documentation set works and the status words to use.
1. `docs/DEVELOPMENT_LOG.md` - what has been done, what is broken, and what was
   already investigated.
   Do not re-investigate anything already recorded there.
2. `docs/TECHNICAL_ROADMAP.md` - current priorities and the order of work.
3. `docs/architecture.md` - how the code is laid out today.
4. `REFACTOR_RULES.md` - rules that apply to every refactor.

## Working rules

- The frontend is React/TypeScript under `src/`, built with Vite. Keep page-level
  UI in `src/app/pages/` and shared UI in `src/app/components/`.
- The TypeScript API is under `server/`; database schema and migrations are
  managed by Prisma under `prisma/`.
- Avoid adding dependencies or making database schema changes unless the task
  requires them. Ask before an irreversible or data-destructive migration.
- Preserve existing API behavior unless the task explicitly changes it.
- Run the smallest relevant validation, then `npm run typecheck` and
  `npm run build` for frontend/server changes.
- Never commit secrets (`.env`, API keys, password hashes).
- If something is ambiguous, stop and ask instead of guessing.
- Work in small steps and report: files changed, behaviour preserved, issues
  found, tests run.

## When you finish a task

Add an entry at the top of `docs/DEVELOPMENT_LOG.md` (newest first) with the date,
what changed, why, status, and anything left open. If you made or changed a
decision, record it with its rationale in `docs/TECHNICAL_ROADMAP.md` (technical) or
`docs/PRODUCT_BLUEPRINT.md` (product). Use the status words Implemented, Partially
implemented, Planned and Unverified, and only say Implemented when it was verified.
