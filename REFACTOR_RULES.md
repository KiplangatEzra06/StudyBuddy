# Refactor rules

- Make small, behavior-preserving changes unless the request explicitly asks for behavior changes.
- Keep React UI in `src/app/` and follow the existing page, component, and library organization.
- Keep API handlers and domain operations in `server/`; keep schema changes in Prisma models and migrations.
- Avoid unnecessary dependencies, broad catches, silent failures, and unrelated cleanup.
- Preserve accessibility, responsive behavior, and existing API/data contracts.
- Validate changes with the narrowest relevant tests, plus `npm run typecheck` and `npm run build` when applicable.
