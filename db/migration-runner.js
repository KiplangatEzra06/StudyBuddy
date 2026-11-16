const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS_DIRECTORY = path.join(__dirname, 'migrations');
const MIGRATION_TABLE = 'studybuddy_schema_migrations';
const ADVISORY_LOCK_KEY = 738291046;
const INITIAL_VERSION = '0001';
const DESTRUCTIVE_REVIEW_MARKER = '-- STUDYBUDDY-DESTRUCTIVE-CHANGE-REVIEWED';

const BASELINE_COLUMNS = {
  decks: {
    id: ['bigint', false, true],
    name: ['text', false],
    created_at: ['timestamp with time zone', false]
  },
  cards: {
    id: ['bigint', false, true],
    topic: ['text', false],
    front: ['text', false],
    back: ['text', false],
    ease_factor: ['real', false],
    interval_days: ['integer', false],
    repetitions: ['integer', false],
    due_at: ['timestamp with time zone', false],
    created_at: ['timestamp with time zone', false],
    deck_id: ['bigint', false],
    subject: ['text', true],
    unit: ['text', false],
    format: ['text', false],
    ai_generated: ['boolean', false],
    mastered: ['boolean', false],
    source_document_id: ['text', true],
    source_document_title: ['text', true],
    source_note_id: ['text', true],
    source_note_title: ['text', true],
    deleted_at: ['timestamp with time zone', true]
  },
  reviews: {
    id: ['bigint', false, true],
    card_id: ['bigint', false],
    reviewed_at: ['timestamp with time zone', false],
    user_answer: ['text', true],
    score: ['integer', false],
    quality: ['integer', false],
    response_ms: ['integer', true],
    feedback: ['text', true]
  },
  session: {
    sid: ['character varying', false],
    sess: ['json', false],
    expire: ['timestamp without time zone', false]
  },
  assignment_workspaces: {
    owner_id: ['text', false],
    assignment_id: ['text', false],
    assignment_data: ['jsonb', false],
    brief_document_id: ['text', true],
    brief_file_name: ['text', true],
    brief_mime_type: ['text', true],
    brief_file_size: ['bigint', true],
    brief_extracted_text: ['text', true],
    brief_status: ['text', false],
    created_at: ['timestamp with time zone', false],
    updated_at: ['timestamp with time zone', false]
  }
};

const BASELINE_CONSTRAINTS = {
  decks_pkey: ['p', 'primary key (id)'],
  cards_pkey: ['p', 'primary key (id)'],
  cards_deck_id_fkey: ['f', 'foreign key (deck_id) references decks(id) on delete cascade'],
  reviews_pkey: ['p', 'primary key (id)'],
  reviews_card_id_fkey: ['f', 'foreign key (card_id) references cards(id) on delete cascade'],
  session_pkey: ['p', 'primary key (sid)'],
  assignment_workspaces_pkey: ['p', 'primary key (owner_id, assignment_id)'],
  assignment_workspaces_owner_id_brief_document_id_key: ['u', 'unique (owner_id, brief_document_id)'],
  assignment_workspaces_brief_status_check: ['c', 'brief_status', "'ready'::text", "'needs_text'::text"]
};

const BASELINE_INDEXES = {
  decks_pkey: ['unique', 'decks', '(id)'],
  decks_name_lower_idx: ['unique', 'decks', '(lower(name))'],
  cards_pkey: ['unique', 'cards', '(id)'],
  cards_due_at_idx: ['nonunique', 'cards', '(due_at)'],
  cards_topic_idx: ['nonunique', 'cards', '(topic)'],
  cards_deck_id_idx: ['nonunique', 'cards', '(deck_id)'],
  cards_deleted_at_idx: ['nonunique', 'cards', '(deleted_at)'],
  reviews_pkey: ['unique', 'reviews', '(id)'],
  reviews_card_id_idx: ['nonunique', 'reviews', '(card_id)'],
  reviews_reviewed_at_idx: ['nonunique', 'reviews', '(reviewed_at)'],
  session_pkey: ['unique', 'session', '(sid)'],
  IDX_session_expire: ['nonunique', 'session', '(expire)'],
  assignment_workspaces_pkey: ['unique', 'assignment_workspaces', '(owner_id, assignment_id)'],
  assignment_workspaces_owner_id_brief_document_id_key: ['unique', 'assignment_workspaces', '(owner_id, brief_document_id)'],
  assignment_workspaces_owner_updated_idx: ['nonunique', 'assignment_workspaces', '(owner_id, updated_at DESC)']
};

function normalizeSql(value) {
  return value.toLowerCase().replace(/["\s]/g, '');
}

function validateMigrationFiles(migrations) {
  if (!migrations.length || migrations[0].version !== INITIAL_VERSION) {
    throw new Error(`Migration history must start with version ${INITIAL_VERSION}.`);
  }

  migrations.forEach((migration, index) => {
    const expectedVersion = String(index + 1).padStart(4, '0');
    if (migration.version !== expectedVersion) {
      throw new Error(`Migration history is not sequential: expected ${expectedVersion}, found ${migration.version}.`);
    }
  });
}

function loadMigrations(directory = MIGRATIONS_DIRECTORY) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.sql'))
    .map(entry => {
      const match = /^(\d{4})_([a-z0-9][a-z0-9_-]*)\.sql$/i.exec(entry.name);
      if (!match) {
        throw new Error(`Invalid migration filename: ${entry.name}`);
      }
      const contents = fs.readFileSync(path.join(directory, entry.name)).toString('utf8').replace(/\r\n/g, '\n');
      return {
        version: match[1],
        name: match[2],
        filename: entry.name,
        sql: contents,
        checksum: crypto.createHash('sha256').update(contents).digest('hex'),
        destructive: match[1] !== INITIAL_VERSION && isDestructiveMigration(contents),
        destructiveReviewRecorded: contents.includes(DESTRUCTIVE_REVIEW_MARKER)
      };
    })
    .sort((left, right) => left.version.localeCompare(right.version));

  validateMigrationFiles(entries);
  return entries;
}

function isDestructiveMigration(sql) {
  return /\bDROP\s+[a-z_]+\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b/i.test(sql);
}

function validateAppliedMigrations(migrations, appliedMigrations) {
  const byVersion = new Map(migrations.map(migration => [migration.version, migration]));
  const sortedApplied = [...appliedMigrations].sort((left, right) => left.version.localeCompare(right.version));

  sortedApplied.forEach((applied, index) => {
    const expected = migrations[index];
    if (!expected || applied.version !== expected.version) {
      throw new Error(`Applied migration history is not sequential at version ${applied.version}.`);
    }
    const migration = byVersion.get(applied.version);
    if (!migration || migration.name !== applied.name) {
      throw new Error(`Applied migration ${applied.version} does not match a migration file.`);
    }
    if (migration.checksum !== applied.checksum.trim()) {
      throw new Error(`Checksum mismatch for applied migration ${applied.version}_${applied.name}.`);
    }
  });
}

function verifyBaselineMetadata({ tables, sequences = [], unexpectedRelations = [], columns, constraints, indexes }) {
  const errors = [];
  const expectedTables = Object.keys(BASELINE_COLUMNS);
  const expectedSequences = ['cards_id_seq', 'decks_id_seq', 'reviews_id_seq'];
  const actualTables = new Set(tables);
  const actualSequences = new Set(sequences);

  for (const table of expectedTables) {
    if (!actualTables.has(table)) errors.push(`missing table ${table}`);
  }
  for (const table of actualTables) {
    if (!expectedTables.includes(table)) errors.push(`unexpected table ${table}`);
  }
  for (const sequence of expectedSequences) {
    if (!actualSequences.has(sequence)) errors.push(`missing sequence ${sequence}`);
  }
  for (const sequence of actualSequences) {
    if (!expectedSequences.includes(sequence)) errors.push(`unexpected sequence ${sequence}`);
  }
  for (const relation of unexpectedRelations) errors.push(`unexpected relation ${relation}`);

  const actualColumns = new Map();
  for (const column of columns) {
    if (!actualColumns.has(column.table_name)) actualColumns.set(column.table_name, new Map());
    actualColumns.get(column.table_name).set(column.column_name, column);
  }

  for (const [table, expectedColumns] of Object.entries(BASELINE_COLUMNS)) {
    const foundColumns = actualColumns.get(table) || new Map();
    for (const [name, [type, nullable, identity = false]] of Object.entries(expectedColumns)) {
      const found = foundColumns.get(name);
      if (!found) {
        errors.push(`missing column ${table}.${name}`);
      } else if (found.data_type !== type
        || (found.is_nullable === 'YES') !== nullable
        || (found.is_identity === 'YES') !== identity) {
        errors.push(`column definition differs for ${table}.${name}`);
      }
    }
    for (const name of foundColumns.keys()) {
      if (!Object.hasOwn(expectedColumns, name)) errors.push(`unexpected column ${table}.${name}`);
    }
  }

  const actualConstraints = new Map(constraints.map(constraint => [constraint.conname, constraint]));
  for (const name of actualConstraints.keys()) {
    if (!Object.hasOwn(BASELINE_CONSTRAINTS, name)) errors.push(`unexpected constraint ${name}`);
  }
  for (const [name, [type, ...definitions]] of Object.entries(BASELINE_CONSTRAINTS)) {
    const found = actualConstraints.get(name);
    if (!found) {
      errors.push(`missing constraint ${name}`);
    } else if (found.contype !== type
      || !definitions.every(definition => normalizeSql(found.definition).includes(normalizeSql(definition)))) {
      errors.push(`constraint definition differs for ${name}`);
    }
  }

  const actualIndexes = new Map(indexes.map(index => [index.indexname, index.indexdef]));
  for (const name of actualIndexes.keys()) {
    if (!Object.hasOwn(BASELINE_INDEXES, name)) errors.push(`unexpected index ${name}`);
  }
  for (const [name, [uniqueness, table, definition]] of Object.entries(BASELINE_INDEXES)) {
    const found = actualIndexes.get(name);
    if (!found) {
      errors.push(`missing index ${name}`);
    } else {
      const normalized = normalizeSql(found);
      const isUnique = normalized.startsWith('createuniqueindex');
      const expectedDefinition = normalizeSql(`.${table} using btree ${definition}`);
      if (isUnique !== (uniqueness === 'unique') || !normalized.includes(expectedDefinition)) {
        errors.push(`index definition differs for ${name}`);
      }
    }
  }

  return errors;
}

async function getRelations(client) {
  const result = await client.query(`
    SELECT c.relname AS name, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = current_schema()
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    ORDER BY c.relname
  `);
  return result.rows.map(row => row.name);
}

async function verifyBaseline(client) {
  const relationsResult = await client.query(`
      SELECT c.relname AS name, c.relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
      ORDER BY c.relname
    `);
  const columnsResult = await client.query(`
      SELECT table_name, column_name, data_type, is_nullable, is_identity
      FROM information_schema.columns
      WHERE table_schema = current_schema()
    `);
  const constraintsResult = await client.query(`
      SELECT conname, contype, pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE connamespace = current_schema()::regnamespace
        AND contype <> 'n'
    `);
  const indexesResult = await client.query(`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = current_schema()
    `);
  const tables = relationsResult.rows.filter(row => ['r', 'p'].includes(row.relkind)).map(row => row.name);
  const sequences = relationsResult.rows.filter(row => row.relkind === 'S').map(row => row.name);
  const unexpectedRelations = relationsResult.rows
    .filter(row => !['r', 'p', 'S'].includes(row.relkind))
    .map(row => row.name);
  const errors = verifyBaselineMetadata({
    tables,
    sequences,
    unexpectedRelations,
    columns: columnsResult.rows,
    constraints: constraintsResult.rows,
    indexes: indexesResult.rows
  });
  return { matches: errors.length === 0, errors, tables };
}

async function hasMigrationTable(client) {
  const result = await client.query('SELECT to_regclass($1) AS table_name', [MIGRATION_TABLE]);
  return Boolean(result.rows[0].table_name);
}

async function createMigrationTable(client) {
  await client.query(`
    CREATE TABLE ${MIGRATION_TABLE} (
      version VARCHAR(4) PRIMARY KEY,
      name TEXT NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function readAppliedMigrations(client) {
  const result = await client.query(`
    SELECT version, name, checksum
    FROM ${MIGRATION_TABLE}
    ORDER BY version
  `);
  return result.rows;
}

async function acquireLock(client) {
  await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
}

async function releaseLock(client) {
  const result = await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
  if (!result.rows[0].pg_advisory_unlock) {
    throw new Error('PostgreSQL migration advisory lock was not held during release.');
  }
}

async function withMigrationLock(pool, callback) {
  const client = await pool.connect();
  let locked = false;
  let released = false;
  try {
    try {
      await acquireLock(client);
      locked = true;
    } catch (error) {
      client.release(error);
      released = true;
      const code = error.code ? ` (SQLSTATE ${error.code})` : '';
      throw new Error(`Could not acquire the PostgreSQL migration advisory lock${code}.`);
    }

    return await callback(client);
  } finally {
    if (!released && locked) {
      try {
        await releaseLock(client);
      } catch (error) {
        const code = error.code ? ` (SQLSTATE ${error.code})` : '';
        const releaseError = new Error(`Could not release the migration advisory lock; the connection was discarded${code}.`);
        client.release(releaseError);
        released = true;
        throw releaseError;
      }
    }
    if (!released) client.release();
  }
}

async function inspectDatabase(client, migrations) {
  if (await hasMigrationTable(client)) {
    const applied = await readAppliedMigrations(client);
    validateAppliedMigrations(migrations, applied);
    return { state: 'tracked', applied };
  }

  const relations = await getRelations(client);
  if (relations.length === 0) return { state: 'empty', applied: [] };

  const baseline = await verifyBaseline(client);
  if (baseline.matches) return { state: 'baseline_untracked', applied: [] };
  return { state: 'inconsistent', applied: [], errors: baseline.errors };
}

async function getMigrationStatus(pool, migrations = loadMigrations()) {
  const client = await pool.connect();
  try {
    const inspected = await inspectDatabase(client, migrations);
    const applied = inspected.applied || [];
    return {
      state: inspected.state,
      applied: applied.map(({ version, name }) => `${version}_${name}`),
      pending: inspected.state === 'tracked'
        ? migrations.slice(applied.length).map(({ version, name }) => `${version}_${name}`)
        : inspected.state === 'empty'
          ? migrations.map(({ version, name }) => `${version}_${name}`)
          : [],
      errors: inspected.errors || []
    };
  } finally {
    client.release();
  }
}

async function runMigrations(pool, migrations = loadMigrations(), options = {}) {
  return withMigrationLock(pool, async client => {
    const inspected = await inspectDatabase(client, migrations);
    if (inspected.state === 'baseline_untracked') {
      throw new Error('Existing baseline detected without migration history. Run `npm run migrate:adopt` after review.');
    }
    if (inspected.state === 'inconsistent') {
      throw new Error(`Database schema is not an empty database or verified baseline: ${inspected.errors.join('; ')}`);
    }

    const applied = inspected.state === 'tracked' ? inspected.applied : [];
    validateAppliedMigrations(migrations, applied);
    const pending = migrations.slice(applied.length);
    const destructive = pending.filter(migration => migration.destructive);
    if (destructive.length) {
      const missingReview = destructive.find(migration => !migration.destructiveReviewRecorded);
      if (missingReview) {
        throw new Error(`Destructive migration ${missingReview.filename} is missing the required review marker.`);
      }
      if (!options.allowDestructive) {
        throw new Error('Pending destructive migrations require the explicit --approve-destructive-migrations flag after separate review.');
      }
    }

    if (inspected.state === 'empty') {
      await createMigrationTable(client);
    } else if (inspected.applied.length === 0 && (await getRelations(client)).length > 1) {
      throw new Error('Migration ledger exists but the database is not empty. Refusing automatic reconciliation.');
    }

    for (const migration of pending) {
      let transactionStarted = false;
      let rolledBack = false;
      try {
        await client.query('BEGIN');
        transactionStarted = true;
        await client.query(migration.sql);
        await client.query(
          `INSERT INTO ${MIGRATION_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`,
          [migration.version, migration.name, migration.checksum]
        );
        await client.query('COMMIT');
        transactionStarted = false;
      } catch (error) {
        if (transactionStarted) {
          try {
            await client.query('ROLLBACK');
            rolledBack = true;
          } catch (rollbackError) {
            const rollbackCode = rollbackError.code ? ` (SQLSTATE ${rollbackError.code})` : '';
            throw new Error(`Migration ${migration.filename} failed; rollback also failed${rollbackCode}.`);
          }
        }
        const code = error.code ? ` (SQLSTATE ${error.code})` : '';
        const rollback = rolledBack ? ' and rollback completed' : '';
        throw new Error(`Migration ${migration.filename} failed${rollback}${code}; check status before retrying.`);
      }
    }

    return { applied: pending.map(({ version, name }) => `${version}_${name}`), currentVersion: migrations.at(-1).version };
  });
}

async function adoptBaseline(pool, migrations = loadMigrations()) {
  const baselineMigration = migrations.find(migration => migration.version === INITIAL_VERSION);
  if (!baselineMigration) throw new Error(`Initial baseline ${INITIAL_VERSION} is missing.`);

  return withMigrationLock(pool, async client => {
    if (await hasMigrationTable(client)) {
      throw new Error('Migration tracking already exists; baseline adoption is only for untracked databases.');
    }

    let transactionStarted = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      transactionStarted = true;
      const baseline = await verifyBaseline(client);
      if (!baseline.matches) {
        throw new Error(`Baseline adoption refused; schema verification failed: ${baseline.errors.join('; ')}`);
      }

      await createMigrationTable(client);
      await client.query(
        `INSERT INTO ${MIGRATION_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`,
        [baselineMigration.version, baselineMigration.name, baselineMigration.checksum]
      );
      await client.query('COMMIT');
      transactionStarted = false;
      return { adoptedVersion: `${baselineMigration.version}_${baselineMigration.name}` };
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          const rollbackCode = rollbackError.code ? ` (SQLSTATE ${rollbackError.code})` : '';
          throw new Error(`Baseline adoption failed; rollback also failed${rollbackCode}.`);
        }
      }
      throw error;
    }
  });
}

module.exports = {
  loadMigrations,
  isDestructiveMigration,
  validateAppliedMigrations,
  verifyBaselineMetadata,
  getMigrationStatus,
  runMigrations,
  adoptBaseline
};
