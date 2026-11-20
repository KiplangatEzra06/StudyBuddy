# Migration Target and Test Database Bindings

Migration targets are labels, not evidence of destination identity. Every
migration command requires an exact match between the parsed `DATABASE_URL`
and `EXPECTED_DB_HOST`, `EXPECTED_DB_PORT`, and `EXPECTED_DB_NAME`. Hostnames
are compared case-insensitively; ports are normalized numerically; database
names are URL-decoded and compared exactly. The PostgreSQL driver's parsed
connection parameters are used to derive the effective identity, including
environment defaults such as `PGPORT`, and the same parsed configuration is
passed to the migration pool. Destination-affecting query parameters (including
`host`, `hostaddr`, `port`, `database`, `service`, and `options`) and ambiguous
startup overrides are rejected rather than ignored. Non-destination options,
such as TLS mode, may remain in the URL. Credentials are excluded from
diagnostics.

Every target also requires `PRODUCTION_DB_HOST`, `PRODUCTION_DB_PORT`, and
`PRODUCTION_DB_NAME`, populated from an independently owner-confirmed
production inventory. A non-production target is refused if its configured or
actual identity equals that production identity. For `MIGRATION_TARGET=production`,
the expected identity must equal the production identity, and
`CONFIRM_PRODUCTION_MIGRATION=yes` is required. Production `up` and `adopt`
commands additionally require both `--confirm-remote-database` and
`--confirm-production`. These checks do not depend on `NODE_ENV`.

Do not copy the identity from `DATABASE_URL` to create the production anchor.
Do not put credentials in the identity variables. Missing or partial identity
configuration fails closed.

## Exact environment configuration

Set all three `EXPECTED_DB_*` variables to the effective database selected by
the PostgreSQL driver from `DATABASE_URL` and its environment defaults, and set
all three `PRODUCTION_DB_*` variables to the
independently verified production database. The `*_PORT` values are numeric
PostgreSQL ports (normally `5432`); host values are bare hostnames, without a
scheme or port (`[::1]` is the IPv6 loopback spelling); name values are the
exact database name.

| Environment | `MIGRATION_TARGET` | Required binding and command behavior |
| --- | --- | --- |
| Local development | `local` | `DATABASE_URL` must parse to a loopback host (`localhost`, `127.0.0.1`, or `::1`) and exactly match `EXPECTED_DB_HOST/PORT/NAME`. The production identity anchor is also required. Local `up`/`adopt` does not need remote confirmation. |
| Test migration target | `test` | `DATABASE_URL` must exactly match the explicitly configured test database identity and differ from the production anchor. Remote `up`/`adopt` requires `--confirm-remote-database`. |
| Staging | `staging` | `DATABASE_URL` must exactly match the owner-verified staging database identity and differ from the production anchor. Remote `up`/`adopt` requires `--confirm-remote-database`. Do not infer identity from a target label or host fragment. |
| Production | `production` | `DATABASE_URL` and `EXPECTED_DB_HOST/PORT/NAME` must exactly match the independently configured `PRODUCTION_DB_HOST/PORT/NAME`. Require `CONFIRM_PRODUCTION_MIGRATION=yes` and both `--confirm-remote-database --confirm-production` for `up`/`adopt`, regardless of `NODE_ENV`. |

`migrate:status` performs read-only inspection but still requires the complete
identity configuration. It does not need the remote/production command-line
confirmations because it does not apply or adopt migrations.

Migration `0002_learning_studio_foundation.sql` is classified as destructive by
the migration guard because it drops/recreates triggers. After reviewing the
pending SQL and confirming the target, applying it requires the explicit
`--approve-destructive-migrations` flag in addition to the remote/production
confirmations described above. Do not set this approval automatically.

## Database integration tests

`test/db.routes.test.js` runs only when `TEST_DATABASE_URL` is explicitly
configured. Set `TEST_DATABASE_HOST`, `TEST_DATABASE_PORT`, and
`TEST_DATABASE_NAME` to the exact identity parsed from that URL. Configure the
production identity anchor above as well. If `DATABASE_URL` is set, the test
database identity must differ from it. The URL must use a direct PostgreSQL
endpoint because the suite creates a randomly named schema and starts the app
with that schema in `search_path`. The suite runs the migration runner only in
that schema, performs its records and cleanup there, then drops the schema.

`test/migrations.integration.test.js` follows the same rules using
`TEST_MIGRATION_DATABASE_URL` and the matching
`TEST_MIGRATION_DATABASE_HOST/PORT/NAME` variables. It also requires a direct
endpoint. It creates, resets, and drops only its generated schema.

If a test URL is unset, Node reports the corresponding integration test as
**skipped**. If a URL is set but its identity is missing, invalid, matches
production, matches `DATABASE_URL`, or uses a pooler, the suite reports
**BLOCKED** as a skipped test before opening a database connection. A test is
**passed** only after its database operations complete successfully.

Do not run either suite until the owner has independently confirmed the test
database project, branch, database, and endpoint and recorded the corresponding
identity values in the local/CI environment. Test credentials and connection
strings must never be printed or committed.

## Baseline certification scope

Before adoption, the verifier compares the baseline's expected tables, column
types, nullability, defaults, identity modes, type modifiers, constraints,
generated-column state, table relation kinds, indexes (including expressions
and predicates), and identity-sequence ownership, configuration, and state. It
refuses unexpected user triggers, row-level security settings or policies, and
rewrite rules. This is a conservative catalog comparison for the declared
initial baseline, not a general-purpose schema equivalence proof; unsupported
relation types or unexplained catalog objects must be reviewed rather than
adopted.
