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
    id: ['bigint', false, null, 'ALWAYS'],
    name: ['text', false, null],
    created_at: ['timestamp with time zone', false, 'now()']
  },
  cards: {
    id: ['bigint', false, null, 'ALWAYS'],
    topic: ['text', false, null],
    front: ['text', false, null],
    back: ['text', false, null],
    ease_factor: ['real', false, '2.5'],
    interval_days: ['integer', false, '0'],
    repetitions: ['integer', false, '0'],
    due_at: ['timestamp with time zone', false, 'now()'],
    created_at: ['timestamp with time zone', false, 'now()'],
    deck_id: ['bigint', false, null],
    subject: ['text', true, null],
    unit: ['text', false, "''::text"],
    format: ['text', false, "'basic'::text"],
    ai_generated: ['boolean', false, 'false'],
    mastered: ['boolean', false, 'false'],
    source_document_id: ['text', true, null],
    source_document_title: ['text', true, null],
    source_note_id: ['text', true, null],
    source_note_title: ['text', true, null],
    deleted_at: ['timestamp with time zone', true, null]
  },
  reviews: {
    id: ['bigint', false, null, 'ALWAYS'],
    card_id: ['bigint', false, null],
    reviewed_at: ['timestamp with time zone', false, 'now()'],
    user_answer: ['text', true, null],
    score: ['integer', false, null],
    quality: ['integer', false, null],
    response_ms: ['integer', true, null],
    feedback: ['text', true, null]
  },
  session: {
    sid: ['character varying', false, null],
    sess: ['json', false, null],
    expire: ['timestamp without time zone', false, null]
  },
  assignment_workspaces: {
    owner_id: ['text', false, null],
    assignment_id: ['text', false, null],
    assignment_data: ['jsonb', false, null],
    brief_document_id: ['text', true, null],
    brief_file_name: ['text', true, null],
    brief_mime_type: ['text', true, null],
    brief_file_size: ['bigint', true, null],
    brief_extracted_text: ['text', true, null],
    brief_status: ['text', false, "'ready'::text"],
    created_at: ['timestamp with time zone', false, 'now()'],
    updated_at: ['timestamp with time zone', false, 'now()']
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
  assignment_workspaces_brief_status_check: [
    'c',
    "check ((brief_status = any (array['ready'::text, 'needs_text'::text])))"
  ]
};

const BASELINE_INDEXES = {
  decks_pkey: { table: 'decks', unique: true, primary: true, keys: ['id'] },
  decks_name_lower_idx: { table: 'decks', unique: true, keys: ['lower(name)'] },
  cards_pkey: { table: 'cards', unique: true, primary: true, keys: ['id'] },
  cards_due_at_idx: { table: 'cards', keys: ['due_at'] },
  cards_topic_idx: { table: 'cards', keys: ['topic'] },
  cards_deck_id_idx: { table: 'cards', keys: ['deck_id'] },
  cards_deleted_at_idx: { table: 'cards', keys: ['deleted_at'] },
  reviews_pkey: { table: 'reviews', unique: true, primary: true, keys: ['id'] },
  reviews_card_id_idx: { table: 'reviews', keys: ['card_id'] },
  reviews_reviewed_at_idx: { table: 'reviews', keys: ['reviewed_at'] },
  session_pkey: { table: 'session', unique: true, primary: true, keys: ['sid'] },
  IDX_session_expire: { table: 'session', keys: ['expire'] },
  assignment_workspaces_pkey: {
    table: 'assignment_workspaces', unique: true, primary: true, keys: ['owner_id', 'assignment_id']
  },
  assignment_workspaces_owner_id_brief_document_id_key: {
    table: 'assignment_workspaces', unique: true, keys: ['owner_id', 'brief_document_id']
  },
  assignment_workspaces_owner_updated_idx: {
    table: 'assignment_workspaces', keys: ['owner_id', 'updated_at desc']
  }
};

const BASELINE_SEQUENCES = {
  decks_id_seq: { table: 'decks', column: 'id' },
  cards_id_seq: { table: 'cards', column: 'id' },
  reviews_id_seq: { table: 'reviews', column: 'id' }
};

const BASELINE_COLUMN_MODIFIERS = {
  'character varying': { character_maximum_length: null },
  'timestamp with time zone': { datetime_precision: 6 },
  'timestamp without time zone': { datetime_precision: 6 }
};

function normalizeSql(value) {
  const sql = String(value || '');
  const tokens = [];
  let index = 0;

  while (index < sql.length) {
    if (/\s/.test(sql[index])) {
      index += 1;
      continue;
    }

    if (sql.startsWith('--', index)) {
      const end = sql.indexOf('\n', index + 2);
      index = end === -1 ? sql.length : end + 1;
      continue;
    }

    if (sql.startsWith('/*', index)) {
      let depth = 1;
      index += 2;
      while (index < sql.length && depth > 0) {
        if (sql.startsWith('/*', index)) {
          depth += 1;
          index += 2;
        } else if (sql.startsWith('*/', index)) {
          depth -= 1;
          index += 2;
        } else {
          index += 1;
        }
      }
      continue;
    }

    const dollarDelimiter = /^\$(?:[a-z_][a-z0-9_]*)?\$/i.exec(sql.slice(index));
    if (dollarDelimiter) {
      const delimiter = dollarDelimiter[0];
      const end = sql.indexOf(delimiter, index + delimiter.length);
      const tokenEnd = end === -1 ? sql.length : end + delimiter.length;
      tokens.push(`D:${sql.slice(index, tokenEnd)}`);
      index = tokenEnd;
      continue;
    }

    if (sql[index] === '\'' || sql[index] === '"') {
      const quote = sql[index];
      const start = index;
      index += 1;
      while (index < sql.length) {
        if (quote === '\'' && sql[index] === '\\' && index + 1 < sql.length) {
          index += 2;
        } else if (sql[index] === quote && sql[index + 1] === quote) {
          index += 2;
        } else if (sql[index] === quote) {
          index += 1;
          break;
        } else {
          index += 1;
        }
      }
      tokens.push(`${quote === '\'' ? 'S' : 'Q'}:${sql.slice(start, index)}`);
      continue;
    }

    const word = /^[a-z_$][a-z0-9_$]*/i.exec(sql.slice(index));
    if (word) {
      tokens.push(`W:${word[0].toLowerCase()}`);
      index += word[0].length;
      continue;
    }

    const number = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(sql.slice(index));
    if (number) {
      tokens.push(`N:${number[0].toLowerCase()}`);
      index += number[0].length;
      continue;
    }

    const operator = /^[~!@#%^&|`?+\-*/<>=:]+/.exec(sql.slice(index));
    if (operator) {
      tokens.push(`O:${operator[0]}`);
      index += operator[0].length;
      continue;
    }

    tokens.push(`P:${sql[index]}`);
    index += 1;
  }

  return tokens.join('\u001f');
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

function verifyBaselineMetadata({
  tables,
  tableKinds,
  sequences = [],
  unexpectedRelations = [],
  rlsEnabledRelations = [],
  unexpectedTriggers = [],
  unexpectedPolicies = [],
  unexpectedRules = [],
  columns,
  constraints,
  indexes
}) {
  const errors = [];
  const expectedTables = Object.keys(BASELINE_COLUMNS);
  const actualTables = new Set(tables);
  const actualTableKinds = new Map(tableKinds.map(({ name, relkind }) => [name, relkind]));
  const actualSequences = new Map(sequences.map(sequence => [sequence.name, sequence]));

  for (const table of expectedTables) {
    if (!actualTables.has(table)) errors.push(`missing table ${table}`);
    else if (actualTableKinds.get(table) !== 'r') errors.push(`unexpected relation kind for table ${table}`);
  }
  for (const table of actualTables) {
    if (!expectedTables.includes(table)) errors.push(`unexpected table ${table}`);
  }
  for (const name of Object.keys(BASELINE_SEQUENCES)) {
    if (!actualSequences.has(name)) errors.push(`missing sequence ${name}`);
  }
  for (const name of actualSequences.keys()) {
    if (!Object.hasOwn(BASELINE_SEQUENCES, name)) errors.push(`unexpected sequence ${name}`);
  }
  for (const [name, expected] of Object.entries(BASELINE_SEQUENCES)) {
    const found = actualSequences.get(name);
    if (!found) continue;
    if (found.owner_table !== expected.table || found.owner_column !== expected.column
      || found.increment_by !== '1' || found.start_value !== '1' || found.min_value !== '1'
      || found.max_value !== '9223372036854775807' || found.cache_size !== '1'
      || found.cycle !== false) {
      errors.push(`sequence ownership or definition differs for ${name}`);
    }
    try {
      const lastValue = BigInt(found.last_value);
      const increment = BigInt(found.increment_by);
      const minimumValue = BigInt(found.min_value);
      const tableMaximum = found.table_max == null ? 0n : BigInt(found.table_max);
      const nextValue = found.is_called ? lastValue + increment : lastValue;
      if (lastValue < minimumValue || nextValue <= tableMaximum || nextValue > BigInt(found.max_value)) {
        errors.push(`sequence state could conflict with ${expected.table}.${expected.column} for ${name}`);
      }
    } catch {
      errors.push(`sequence state could not be verified for ${name}`);
    }
  }
  for (const relation of unexpectedRelations) errors.push(`unexpected relation ${relation}`);
  for (const relation of rlsEnabledRelations) errors.push(`row-level security enabled on ${relation}`);
  for (const trigger of unexpectedTriggers) {
    errors.push(`unexpected trigger ${trigger.name} on ${trigger.table_name}`);
  }
  for (const policy of unexpectedPolicies) {
    errors.push(`unexpected row-level security policy ${policy.name} on ${policy.table_name}`);
  }
  for (const rule of unexpectedRules) {
    errors.push(`unexpected rewrite rule ${rule.name} on ${rule.table_name}`);
  }

  const actualColumns = new Map();
  for (const column of columns) {
    if (!actualColumns.has(column.table_name)) actualColumns.set(column.table_name, new Map());
    actualColumns.get(column.table_name).set(column.column_name, column);
  }

  for (const [table, expectedColumns] of Object.entries(BASELINE_COLUMNS)) {
    const foundColumns = actualColumns.get(table) || new Map();
    for (const [name, [type, nullable, defaultValue, identityGeneration = null]] of Object.entries(expectedColumns)) {
      const found = foundColumns.get(name);
      const typeModifiers = BASELINE_COLUMN_MODIFIERS[type] || {};
      if (!found) {
        errors.push(`missing column ${table}.${name}`);
      } else if (found.data_type !== type
        || (found.is_nullable === 'YES') !== nullable
        || (found.is_identity === 'YES') !== Boolean(identityGeneration)
        || (found.identity_generation || null) !== identityGeneration
        || found.is_generated !== 'NEVER'
        || found.generation_expression !== null
        || normalizeSql(found.column_default) !== normalizeSql(defaultValue)
        || Object.entries(typeModifiers).some(([field, expectedValue]) => found[field] !== expectedValue)) {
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
      || normalizeSql(found.definition) !== normalizeSql(definitions[0])) {
      errors.push(`constraint definition differs for ${name}`);
    }
  }

  const actualIndexes = new Map(indexes.map(index => [index.name, index]));
  for (const name of actualIndexes.keys()) {
    if (!Object.hasOwn(BASELINE_INDEXES, name)) errors.push(`unexpected index ${name}`);
  }
  for (const [name, expected] of Object.entries(BASELINE_INDEXES)) {
    const found = actualIndexes.get(name);
    if (!found) {
      errors.push(`missing index ${name}`);
    } else {
      const actualKeys = found.keys.map(normalizeSql);
      const expectedKeys = expected.keys.map(normalizeSql);
      if (found.table_name !== expected.table || found.access_method !== 'btree'
        || found.is_unique !== Boolean(expected.unique) || found.is_primary !== Boolean(expected.primary)
        || found.is_valid !== true || found.is_ready !== true
        || (expected.unique && found.is_immediate !== true)
        || found.nulls_not_distinct !== Boolean(expected.nullsNotDistinct)
        || found.options !== null
        || found.predicate !== null
        || actualKeys.length !== expectedKeys.length
        || actualKeys.some((key, index) => key !== expectedKeys[index])) {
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
  const schemaResult = await client.query('SELECT current_schema() AS schema_name');
  const schemaName = schemaResult.rows[0].schema_name;
  const relationsResult = await client.query(`
      SELECT c.relname AS name, c.relkind, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
      ORDER BY c.relname
    `);
  const columnsResult = await client.query(`
      SELECT table_name, column_name, data_type, is_nullable, is_identity,
        identity_generation, is_generated, generation_expression, column_default,
        character_maximum_length, datetime_precision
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
      SELECT index_class.relname AS name,
        table_class.relname AS table_name,
        access_method.amname AS access_method,
        index_metadata.indisunique AS is_unique,
        index_metadata.indisprimary AS is_primary,
        index_metadata.indisvalid AS is_valid,
        index_metadata.indisready AS is_ready,
        index_metadata.indimmediate AS is_immediate,
        COALESCE((to_jsonb(index_metadata)->>'indnullsnotdistinct')::boolean, false) AS nulls_not_distinct,
        pg_get_expr(index_metadata.indpred, index_metadata.indrelid, true) AS predicate,
        index_class.reloptions AS options,
        key_definition.position,
        pg_get_indexdef(index_metadata.indexrelid, key_definition.position, true) ||
          CASE WHEN key_options.is_desc THEN ' DESC' ELSE '' END ||
          CASE
            WHEN key_options.is_desc AND NOT key_options.nulls_first THEN ' NULLS LAST'
            WHEN NOT key_options.is_desc AND key_options.nulls_first THEN ' NULLS FIRST'
            ELSE ''
          END AS key_definition
      FROM pg_index AS index_metadata
      JOIN pg_class AS index_class ON index_class.oid = index_metadata.indexrelid
      JOIN pg_class AS table_class ON table_class.oid = index_metadata.indrelid
      JOIN pg_namespace AS namespace ON namespace.oid = table_class.relnamespace
      JOIN pg_am AS access_method ON access_method.oid = index_class.relam
      CROSS JOIN LATERAL generate_series(1, index_metadata.indnatts) AS key_definition(position)
      -- pg_get_indexdef(column) omits sort direction and NULL ordering.
      CROSS JOIN LATERAL (
        SELECT
          COALESCE((index_metadata.indoption[key_definition.position - 1] & 1) = 1, false) AS is_desc,
          COALESCE((index_metadata.indoption[key_definition.position - 1] & 2) = 2, false) AS nulls_first
      ) AS key_options
      WHERE namespace.nspname = current_schema()
      ORDER BY index_class.relname, key_definition.position
    `);
  const sequenceResult = await client.query(`
      SELECT sequence_class.relname AS name,
        owner_table.relname AS owner_table,
        owner_column.attname AS owner_column,
        sequence_metadata.seqstart::text AS start_value,
        sequence_metadata.seqincrement::text AS increment_by,
        sequence_metadata.seqmin::text AS min_value,
        sequence_metadata.seqmax::text AS max_value,
        sequence_metadata.seqcache::text AS cache_size,
        sequence_metadata.seqcycle AS cycle
      FROM pg_class AS sequence_class
      JOIN pg_namespace AS namespace ON namespace.oid = sequence_class.relnamespace
      JOIN pg_sequence AS sequence_metadata ON sequence_metadata.seqrelid = sequence_class.oid
      LEFT JOIN pg_depend AS ownership
        ON ownership.classid = 'pg_class'::regclass
        AND ownership.objid = sequence_class.oid
        AND ownership.refclassid = 'pg_class'::regclass
        AND ownership.deptype = 'i'
      LEFT JOIN pg_class AS owner_table ON owner_table.oid = ownership.refobjid
      LEFT JOIN pg_attribute AS owner_column
        ON owner_column.attrelid = ownership.refobjid
        AND owner_column.attnum = ownership.refobjsubid
      WHERE namespace.nspname = current_schema()
        AND sequence_class.relkind = 'S'
      ORDER BY sequence_class.relname
    `);
  const triggersResult = await client.query(`
      SELECT trigger_metadata.tgname AS name, relation.relname AS table_name
      FROM pg_trigger AS trigger_metadata
      JOIN pg_class AS relation ON relation.oid = trigger_metadata.tgrelid
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = current_schema()
        AND NOT trigger_metadata.tgisinternal
      ORDER BY relation.relname, trigger_metadata.tgname
    `);
  const policiesResult = await client.query(`
      SELECT policy_metadata.polname AS name, relation.relname AS table_name
      FROM pg_policy AS policy_metadata
      JOIN pg_class AS relation ON relation.oid = policy_metadata.polrelid
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = current_schema()
      ORDER BY relation.relname, policy_metadata.polname
    `);
  const rulesResult = await client.query(`
      SELECT rewrite_metadata.rulename AS name, relation.relname AS table_name
      FROM pg_rewrite AS rewrite_metadata
      JOIN pg_class AS relation ON relation.oid = rewrite_metadata.ev_class
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = current_schema()
        AND rewrite_metadata.rulename <> '_RETURN'
      ORDER BY relation.relname, rewrite_metadata.rulename
    `);
  const tables = relationsResult.rows.filter(row => ['r', 'p'].includes(row.relkind)).map(row => row.name);
  const sequences = [];
  for (const sequence of sequenceResult.rows) {
    if (Object.hasOwn(BASELINE_SEQUENCES, sequence.name)
      && typeof sequence.owner_table === 'string'
      && typeof sequence.owner_column === 'string') {
      const qualifiedSequence = `${quoteIdentifier(schemaName)}.${quoteIdentifier(sequence.name)}`;
      const { rows: stateRows } = await client.query(
        `SELECT last_value::text AS last_value, is_called FROM ${qualifiedSequence}`
      );
      const ownerTable = quoteIdentifier(sequence.owner_table);
      const ownerColumn = quoteIdentifier(sequence.owner_column);
      const { rows: maximumRows } = await client.query(
        `SELECT max(${ownerColumn})::text AS table_max FROM ${quoteIdentifier(schemaName)}.${ownerTable}`
      );
      sequence.last_value = stateRows[0].last_value;
      sequence.is_called = stateRows[0].is_called;
      sequence.table_max = maximumRows[0].table_max;
    }
    sequences.push(sequence);
  }
  const unexpectedRelations = relationsResult.rows
    .filter(row => !['r', 'p', 'S'].includes(row.relkind))
    .map(row => row.name);
  const rlsEnabledRelations = relationsResult.rows
    .filter(row => row.relrowsecurity || row.relforcerowsecurity)
    .map(row => row.name);
  const indexes = [];
  for (const row of indexesResult.rows) {
    let index = indexes.find(item => item.name === row.name);
    if (!index) {
      index = {
        name: row.name,
        table_name: row.table_name,
        access_method: row.access_method,
        is_unique: row.is_unique,
        is_primary: row.is_primary,
        is_valid: row.is_valid,
        is_ready: row.is_ready,
        is_immediate: row.is_immediate,
        nulls_not_distinct: row.nulls_not_distinct,
        options: row.options,
        predicate: row.predicate,
        keys: []
      };
      indexes.push(index);
    }
    index.keys.push(row.key_definition);
  }
  const errors = verifyBaselineMetadata({
    tables,
    tableKinds: relationsResult.rows
      .filter(row => ['r', 'p'].includes(row.relkind))
      .map(({ name, relkind }) => ({ name, relkind })),
    sequences,
    unexpectedRelations,
    rlsEnabledRelations,
    unexpectedTriggers: triggersResult.rows,
    unexpectedPolicies: policiesResult.rows,
    unexpectedRules: rulesResult.rows,
    columns: columnsResult.rows,
    constraints: constraintsResult.rows,
    indexes
  });
  return { matches: errors.length === 0, errors, tables };
}

function quoteIdentifier(value) {
  if (typeof value !== 'string' || !value) {
    throw new Error('Could not safely inspect a schema identifier.');
  }
  return `"${value.replace(/"/g, '""')}"`;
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
