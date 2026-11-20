const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
require('dotenv').config();
const {
  assertIsolatedTestDatabase,
  cleanupTestDatabase,
  connectionConfigWithSearchPath
} = require('./helpers/database-target');
const assignmentBriefsRepository = require('../backend/repositories/assignment-briefs');
const {
  loadMigrations,
  getMigrationStatus,
  runMigrations,
  adoptBaseline
} = require('../db/migration-runner');

const databaseUrl = process.env.TEST_MIGRATION_DATABASE_URL;
let databaseConnection;

if (!databaseUrl) {
  test('migration database integration', {
    skip: 'SKIPPED: TEST_MIGRATION_DATABASE_URL is unset; configure and independently verify an isolated migration test database to run migration integration tests.'
  }, () => {});
} else {
  let blockedReason = '';
  try {
    databaseConnection = assertIsolatedTestDatabase({
      connectionString: databaseUrl,
      identityPrefix: 'TEST_MIGRATION_DATABASE'
    });
  } catch (error) {
    blockedReason = error.message;
  }
  if (!blockedReason && new URL(databaseUrl).hostname.includes('-pooler')) {
    blockedReason = 'BLOCKED: Migration integration tests require a direct PostgreSQL endpoint for isolated schema setup.';
  }
  if (!blockedReason && process.env.NODE_ENV === 'production') {
    blockedReason = 'BLOCKED: Migration integration tests cannot run with NODE_ENV=production.';
  }

  if (blockedReason) {
    test('migration database integration', { skip: blockedReason }, () => {});
  } else registerMigrationIntegrationSuite();
}

function registerMigrationIntegrationSuite() {
  test('migration initialization, adoption, failure, locking, checksums, and convergence', async t => {
    const schema = `sb_migration_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
    const quotedSchema = `"${schema}"`;
    const adminPool = new Pool({
      ...databaseConnection.connectionConfig,
      max: 1
    });
    let pool;
    let schemaCreated = false;

    async function resetSchema() {
      await adminPool.query(`DROP SCHEMA ${quotedSchema} CASCADE`);
      schemaCreated = false;
      await adminPool.query(`CREATE SCHEMA ${quotedSchema}`);
      schemaCreated = true;
    }

    async function createTemporaryMigrations(entries) {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'studybuddy-db-migrations-'));
      t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
      for (const [filename, contents] of Object.entries(entries)) {
        fs.writeFileSync(path.join(directory, filename), contents);
      }
      return loadMigrations(directory);
    }

    try {
      await adminPool.query(`CREATE SCHEMA ${quotedSchema}`);
      schemaCreated = true;
      pool = new Pool({
        ...connectionConfigWithSearchPath(databaseConnection, schema),
        max: 3
      });
      const baselinePath = path.join(__dirname, '..', 'db', 'migrations', '0001_initial_schema.sql');
      const baselineSql = fs.readFileSync(baselinePath, 'utf8');
      const baselineMigrations = loadMigrations();
      const runCurrentMigrations = () => runMigrations(pool, baselineMigrations, {
        allowDestructive: true
      });

      await t.test('fresh database runs all migrations exactly once and status is current', async () => {
        assert.equal((await getMigrationStatus(pool, baselineMigrations)).state, 'empty');
        const result = await runCurrentMigrations();
        assert.deepEqual(result.applied, ['0001_initial_schema', '0002_learning_studio_foundation']);
        assert.equal((await getMigrationStatus(pool, baselineMigrations)).state, 'tracked');
        assert.deepEqual((await runCurrentMigrations()).applied, []);
      });

      await resetSchema();
      await t.test('learning events and context snapshots reject mutation and deletion', async () => {
        await runCurrentMigrations();
        await pool.query(
          `INSERT INTO tutor_conversations (id, owner_id) VALUES ($1, $2)`,
          ['immutable-conversation', 'test-owner']
        );
        await pool.query(
          `INSERT INTO tutor_messages (id, owner_id, conversation_id, role, content)
           VALUES ($1, $2, $3, 'assistant', 'A sourced response.')`,
          ['immutable-message', 'test-owner', 'immutable-conversation']
        );
        await pool.query(
          `INSERT INTO tutor_context_snapshots (
             id, owner_id, conversation_id, message_id, mode, scope_type
           ) VALUES ($1, $2, $3, $4, 'study', 'document')`,
          ['immutable-snapshot', 'test-owner', 'immutable-conversation', 'immutable-message']
        );
        await pool.query(
          `INSERT INTO learning_events (id, owner_id, event_type, occurred_at)
           VALUES ($1, $2, 'tutor.question_asked', now())`,
          ['immutable-event', 'test-owner']
        );

        await assert.rejects(
          () => pool.query(
            `UPDATE tutor_context_snapshots SET scope_type = 'general' WHERE id = $1`,
            ['immutable-snapshot']
          ),
          /Tutor context snapshots are immutable/
        );
        await assert.rejects(
          () => pool.query(`DELETE FROM tutor_context_snapshots WHERE id = $1`, ['immutable-snapshot']),
          /Tutor context snapshots are immutable/
        );
        await assert.rejects(
          () => pool.query(`DELETE FROM tutor_conversations WHERE id = $1`, ['immutable-conversation']),
          /Tutor context snapshots are immutable/
        );
        await assert.rejects(
          () => pool.query(`UPDATE learning_events SET payload = '{}'::jsonb WHERE id = $1`, ['immutable-event']),
          /Learning events are append-only/
        );
        await assert.rejects(
          () => pool.query(`DELETE FROM learning_events WHERE id = $1`, ['immutable-event']),
          /Learning events are append-only/
        );
      });

      await resetSchema();
      await t.test('existing baseline is adopted without rerunning SQL or changing records', async () => {
        await pool.query(baselineSql);
        assert.equal((await getMigrationStatus(pool, baselineMigrations)).state, 'baseline_untracked');
        await pool.query("INSERT INTO decks (name) VALUES ('preserve-me')");
        const before = await pool.query("SELECT name FROM decks WHERE name = 'preserve-me'");
        const result = await adoptBaseline(pool, baselineMigrations);
        const after = await pool.query("SELECT name FROM decks WHERE name = 'preserve-me'");

        assert.equal(result.adoptedVersion, '0001_initial_schema');
        assert.deepEqual(after.rows, before.rows);
        assert.deepEqual((await getMigrationStatus(pool, baselineMigrations)).applied, ['0001_initial_schema']);
      });

      await resetSchema();
      await t.test('baseline verification compares index sort direction and null ordering', async () => {
        await pool.query(baselineSql);
        const baselineStatus = await getMigrationStatus(pool, baselineMigrations);
        assert.equal(baselineStatus.state, 'baseline_untracked');
        assert.deepEqual(baselineStatus.errors, []);

        await pool.query(`
          DROP INDEX assignment_workspaces_owner_updated_idx;
          CREATE INDEX assignment_workspaces_owner_updated_idx
            ON assignment_workspaces (owner_id, updated_at DESC NULLS FIRST)
        `);
        assert.equal((await getMigrationStatus(pool, baselineMigrations)).state, 'baseline_untracked');

        await pool.query(`
          DROP INDEX assignment_workspaces_owner_updated_idx;
          CREATE INDEX assignment_workspaces_owner_updated_idx
            ON assignment_workspaces (owner_id, updated_at ASC)
        `);
        let status = await getMigrationStatus(pool, baselineMigrations);
        assert.equal(status.state, 'inconsistent');
        assert.ok(status.errors.some(error => error.includes(
          'index definition differs for assignment_workspaces_owner_updated_idx'
        )));

        await pool.query(`
          DROP INDEX assignment_workspaces_owner_updated_idx;
          CREATE INDEX assignment_workspaces_owner_updated_idx
            ON assignment_workspaces (owner_id, updated_at DESC NULLS LAST)
        `);
        status = await getMigrationStatus(pool, baselineMigrations);
        assert.equal(status.state, 'inconsistent');
        assert.ok(status.errors.some(error => error.includes(
          'index definition differs for assignment_workspaces_owner_updated_idx'
        )));
      });

      await resetSchema();
      await t.test('migrations apply in order and a failed migration rolls back its DDL', async () => {
        const migrations = await createTemporaryMigrations({
          '0001_initial.sql': baselineSql,
          '0002_probe.sql': 'CREATE TABLE migration_probe (id INTEGER PRIMARY KEY);',
          '0003_fail.sql': 'CREATE TABLE rollback_probe (id INTEGER PRIMARY KEY); INSERT INTO missing_relation VALUES (1);'
        });

        await assert.rejects(() => runMigrations(pool, migrations), /0003_fail\.sql failed and rollback completed/);
        const tables = await pool.query(`
          SELECT tablename FROM pg_tables
          WHERE schemaname = current_schema()
          ORDER BY tablename
        `);
        const applied = await pool.query('SELECT version FROM studybuddy_schema_migrations ORDER BY version');

        assert.ok(tables.rows.some(row => row.tablename === 'migration_probe'));
        assert.ok(!tables.rows.some(row => row.tablename === 'rollback_probe'));
        assert.deepEqual(applied.rows.map(row => row.version), ['0001', '0002']);
      });

      await resetSchema();
      await t.test('applied migration checksum changes stop execution', async () => {
        await runCurrentMigrations();
        const modified = await createTemporaryMigrations({
          '0001_initial_schema.sql': `${baselineSql}\n-- unexpected edit\n`
        });
        await assert.rejects(() => runMigrations(pool, modified), /Checksum mismatch/);
      });

      await resetSchema();
      await t.test('destructive migration requires its review marker and explicit approval', async () => {
        const migrations = await createTemporaryMigrations({
          '0001_initial.sql': baselineSql,
          '0002_destructive.sql': '-- STUDYBUDDY-DESTRUCTIVE-CHANGE-REVIEWED\nDROP TABLE cards CASCADE;'
        });
        await assert.rejects(() => runMigrations(pool, migrations), /explicit --approve-destructive-migrations flag/);
        const blocked = await pool.query("SELECT to_regclass('cards') AS name");
        assert.equal(blocked.rows[0].name, null);
        assert.equal((await getMigrationStatus(pool, migrations)).state, 'empty');

        await runMigrations(pool, migrations, { allowDestructive: true });
        const applied = await pool.query('SELECT version FROM studybuddy_schema_migrations ORDER BY version');
        const dropped = await pool.query("SELECT to_regclass('cards') AS name");
        assert.deepEqual(applied.rows.map(row => row.version), ['0001', '0002']);
        assert.equal(dropped.rows[0].name, null);
      });

      await resetSchema();
      await t.test('concurrent migration runs serialize and apply the baseline once', async () => {
        const results = await Promise.all([
          runCurrentMigrations(),
          runCurrentMigrations()
        ]);
        assert.equal(results.reduce((sum, result) => sum + result.applied.length, 0), 2);
        assert.equal((await pool.query('SELECT count(*)::int AS count FROM studybuddy_schema_migrations')).rows[0].count, 2);
      });

      await resetSchema();
      await t.test('incomplete existing schemas are rejected for adoption and migration', async () => {
        await pool.query('CREATE TABLE decks (id BIGINT PRIMARY KEY)');
        assert.equal((await getMigrationStatus(pool, baselineMigrations)).state, 'inconsistent');
        await assert.rejects(() => adoptBaseline(pool, baselineMigrations), /Baseline adoption refused/);
        await assert.rejects(() => runMigrations(pool, baselineMigrations), /Database schema is not an empty database or verified baseline/);
      });

      await resetSchema();
      await t.test('fresh initialization and adopted baseline reach the same schema metadata', async () => {
        await runCurrentMigrations();
        const freshSchema = await readSchemaMetadata(pool);

        await resetSchema();
        await pool.query(baselineSql);
        await adoptBaseline(pool, baselineMigrations);
        await runCurrentMigrations();
        const adoptedSchema = await readSchemaMetadata(pool);
        assert.deepEqual(adoptedSchema, freshSchema);
      });

      await resetSchema();
      await t.test('assignment brief records are isolated by server-derived owner ID', async () => {
        await runCurrentMigrations();
        const query = (sql, params) => pool.query(sql, params);
        const assignmentId = 'shared-assignment';
        const ownerA = 'admin:test-owner-a';
        const ownerB = 'admin:test-owner-b';
        const assignment = {
          id: assignmentId,
          title: 'Shared assignment',
          classId: 'class-1',
          dueAt: Date.now(),
          details: '',
          completed: false
        };
        const save = (ownerId, documentId, extractedText) => assignmentBriefsRepository.saveBrief(query, {
          ownerId,
          assignmentId,
          assignment,
          documentId,
          filename: `${documentId}.txt`,
          fileType: 'text/plain',
          fileSize: extractedText.length,
          extractedText,
          briefStatus: 'ready'
        });

        await save(ownerA, 'owner-a-document', 'Owner A content');
        await save(ownerB, 'owner-b-document', 'Owner B content');
        const ownerABefore = await assignmentBriefsRepository.listBriefs(query, ownerA);
        const ownerBBefore = await assignmentBriefsRepository.listBriefs(query, ownerB);
        assert.deepEqual(ownerABefore.rows.map(row => row.brief_document_id), ['owner-a-document']);
        assert.deepEqual(ownerBBefore.rows.map(row => row.brief_document_id), ['owner-b-document']);

        await assignmentBriefsRepository.removeBrief(query, ownerA, assignmentId);
        const ownerAAfter = await assignmentBriefsRepository.listBriefs(query, ownerA);
        const ownerBAfter = await assignmentBriefsRepository.listBriefs(query, ownerB);
        assert.equal(ownerAAfter.rows[0].brief_document_id, null);
        assert.equal(ownerBAfter.rows[0].brief_document_id, 'owner-b-document');
        assert.equal(ownerBAfter.rows[0].brief_extracted_text, 'Owner B content');
      });
    } finally {
      await cleanupTestDatabase({
        applicationPool: pool,
        adminPool,
        schemaName: schema,
        schemaCreated
      });
    }
  });
}

async function readSchemaMetadata(pool) {
  const client = await pool.connect();
  try {
    const columns = await client.query(`
        SELECT table_name, column_name, data_type, is_nullable, is_identity,
          identity_generation, is_generated, generation_expression, column_default,
          character_maximum_length, datetime_precision
        FROM information_schema.columns
        WHERE table_schema = current_schema()
        ORDER BY table_name, ordinal_position
      `);
    const constraints = await client.query(`
        SELECT conname, contype, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE connamespace = current_schema()::regnamespace
        ORDER BY conname
      `);
    const indexes = await client.query(`
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = current_schema()
        ORDER BY indexname
      `);
    return {
      columns: columns.rows,
      constraints: constraints.rows,
      indexes: indexes.rows
    };
  } finally {
    client.release();
  }
}
