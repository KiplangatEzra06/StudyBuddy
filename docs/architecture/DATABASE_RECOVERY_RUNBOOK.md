# Database Migration and Recovery Runbook

## Status and scope

**Status:** Migration implementation and a Neon snapshot restore path were verified on a dedicated test project. The six-hour history window was accepted for Phase 1 only. Application-data recovery, current provider settings, and production readiness remain unverified.

The recovery objectives for Phase 1 are:

- **Phase 1 recovery setting:** a six-hour history window was observed on the designated Neon test project on 2026-11-14 and accepted for Phase 1. This is not a verified application-data RPO or an approved multi-user/production guarantee.
- **RTO:** service restoration within one business day.

The one-business-day RTO remains an unverified target, not a guarantee. A 24-hour RPO was provisional, not approved. The test restore below contained no application tables or representative records. See [P3_MU_FINAL_DECISION_RESOLUTION.md](./P3_MU_FINAL_DECISION_RESOLUTION.md) for the beta recovery recommendation and approval gate.

No production database was accessed or changed while preparing this runbook. Production adoption, migration, restore, or failover requires separate explicit authorization.

## Migration commands

- `npm run migrate:status` reports tracked, pending, baseline-untracked, empty, or inconsistent state. It does not apply changes.
- `npm run migrate` applies sequential pending migrations, one transaction at a time, and verifies checksums for previously applied files.
- `npm run migrate:adopt` verifies an existing untracked database against the frozen baseline and records that baseline without running its SQL or changing application records.
- `npm run test:db-migrations` runs the separate migration integration suite against a dedicated, disposable, non-production PostgreSQL database using a direct (non-pooled) endpoint. The suite creates and drops only a uniquely named isolated schema, refuses production mode, and rejects a database matching `DATABASE_URL` when that variable is configured. Provider-default database names are allowed; verify the database is dedicated to testing before running the suite.

The migration runner uses a PostgreSQL advisory lock. Do not edit an applied migration; create a new numbered SQL file. Migrations must not manage their own transaction boundaries. If status reports an inconsistent schema, stop for review; do not bypass baseline checks or reset the database.

Destructive SQL (such as `DROP`, `TRUNCATE`, `DELETE FROM`, or data-changing `UPDATE`) requires the `-- STUDYBUDDY-DESTRUCTIVE-CHANGE-REVIEWED` marker in the migration and the explicit `--approve-destructive-migrations` execution flag after separate review. Neither the marker nor the flag is itself user authorization. The frozen initial baseline is exempt because it is run only on a fresh, empty database; existing databases must adopt it without executing it.

Mutating a remote database requires `--confirm-remote-database` after independently verifying the connection target. In `NODE_ENV=production`, the command also requires `--confirm-production`; that flag is not authorization. Obtain separate approval before either production operation.
The user directed using the available Neon recovery window for P2 and proceeding to P3. The last inspected plan history was six hours; do not treat that as a current setting without re-verification. Do not expand retention or add another provider without separate approval.

For example, remote non-production usage requires explicitly forwarding the flag:

```text
npm run migrate -- --confirm-remote-database
npm run migrate:adopt -- --confirm-remote-database
```

Do not place database URLs, passwords, or connection strings in command output, tickets, or logs.

## Existing database adoption

1. Use a dedicated non-production database with a recent verified backup.
2. Run `npm run migrate:status` and confirm it reports `baseline_untracked`.
3. Independently confirm the database is the intended non-production target.
4. Run `npm run migrate:adopt` (with the remote-target flag when applicable).
5. Confirm the baseline version and checksum with `npm run migrate:status`.
6. Verify existing record counts and representative records are unchanged.
7. If baseline verification fails or status is inconsistent, stop. Do not manually insert a ledger row; reconcile only through a separately reviewed procedure.

Adoption checks the expected baseline tables, columns/types/nullability, constraints, and indexes, and rejects unexpected schema objects. It never executes the baseline SQL.

## Fresh database setup

1. Create or select a dedicated non-production database.
2. Confirm it is empty and that `DATABASE_URL` targets it.
3. Run `npm run migrate:status` and confirm the state is `empty`.
4. Run `npm run migrate`.
5. Confirm version `0001_initial_schema` is recorded, status is current, and application smoke checks pass.

Do not use production data for fresh-schema, failure, concurrency, or rollback tests.

## Recovery verification and restore

Before declaring recovery ready:

1. Record the active Neon project/branch, service plan, backup cadence, retention, PITR availability/window, and access/restore limitations in the operational record without recording credentials.
2. Confirm those capabilities meet the approved RPO/RTO. If not, stop and request a policy/cost decision.
3. Perform a restore drill into a separate, isolated non-production database/branch. Never overwrite the source database during a drill.
4. Verify schema version, key table counts, representative records, authentication/session behavior, and application read/write checks against the restored target.
5. Record elapsed recovery time, data-loss point, failures, and corrective actions. Repeat after material changes to the backup plan or migration process.

For an actual production incident, preserve the current database, assess the point-in-time needed, and prepare a restore target and connection cutover plan. Do not restore, switch production connection settings, or delete the source until separately authorized.

### Neon verification snapshot (2026-11-14)

- Inspection of the user-designated `studybuddy-test` project found a Free plan and `history_retention_seconds=21600` (six hours). The listed branches have no scheduled snapshot schedule.
- Neon documents that the history window bounds instant restore, Time Travel, and branching from historical states: [History window](https://neon.com/docs/postgres/backup-restore/history-window).
- On the user's direction, a manual snapshot was created from a timestamp within the history window and restored into a separate branch. The branch became ready in approximately 108 seconds after snapshot creation. The restored `neondb` had an empty `public` schema; there were no application records or tables to validate.
- The project default was returned to the original branch (`br-square-sound-zacgodnr`, `production`). The restored branch was named `p2-six-hour-restore-drill` and was scheduled to expire on 2026-11-15 at 17:30 UTC; the manual snapshot was scheduled to expire on 2026-11-14 at 17:49 UTC. Those expiry times have passed. Existing test branch settings and production resources were not modified.
- User accepted using the six-hour history window for P2 and directed proceeding to P3. This does not establish application-level RTO or production recovery readiness. Do not upgrade or enable paid infrastructure or perform a production restore without separate approval.

## Rollback and failure handling

- A failed transactional migration is rolled back; the version is not recorded.
- A checksum mismatch, unknown applied migration, missing sequence, or concurrent-run lock problem must stop the run and be investigated.
- Prefer a forward corrective migration over editing an applied migration or manually changing the ledger.
- For non-transactional PostgreSQL operations, obtain a separately reviewed migration and recovery plan before implementation.
- Keep backups and source records until restore and application-level validation have succeeded.
