const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  loadMigrations,
  isDestructiveMigration,
  validateAppliedMigrations,
  verifyBaselineMetadata,
  runMigrations,
  adoptBaseline
} = require('../db/migration-runner');

function createMigrationDirectory(t, entries) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'studybuddy-migrations-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const [filename, contents] of Object.entries(entries)) {
    fs.writeFileSync(path.join(directory, filename), contents);
  }
  return directory;
}

test('migration files are discovered in sequential order with stable SHA-256 checksums', t => {
  const directory = createMigrationDirectory(t, {
    '0002_add_example.sql': 'SELECT 2;',
    '0001_initial.sql': 'SELECT 1;'
  });
  const migrations = loadMigrations(directory);

  assert.deepEqual(migrations.map(({ version }) => version), ['0001', '0002']);
  assert.match(migrations[0].checksum, /^[a-f0-9]{64}$/);
  assert.notEqual(migrations[0].checksum, migrations[1].checksum);
});

test('migration history rejects missing sequence numbers and invalid filenames', t => {
  const missingVersion = createMigrationDirectory(t, {
    '0001_initial.sql': 'SELECT 1;',
    '0003_gap.sql': 'SELECT 3;'
  });
  assert.throws(() => loadMigrations(missingVersion), /not sequential/);

  const invalidName = createMigrationDirectory(t, {
    '0001_initial.sql': 'SELECT 1;',
    'second_migration.sql': 'SELECT 2;'
  });
  assert.throws(() => loadMigrations(invalidName), /Invalid migration filename/);
});

test('applied migration checksums and ordering are verified before execution', t => {
  const directory = createMigrationDirectory(t, {
    '0001_initial.sql': 'SELECT 1;',
    '0002_next.sql': 'SELECT 2;'
  });
  const migrations = loadMigrations(directory);
  const applied = migrations.map(({ version, name, checksum }) => ({ version, name, checksum }));

  assert.doesNotThrow(() => validateAppliedMigrations(migrations, applied));
  assert.throws(
    () => validateAppliedMigrations(migrations, [{ ...applied[0], checksum: '0'.repeat(64) }]),
    /Checksum mismatch/
  );
  assert.throws(
    () => validateAppliedMigrations(migrations, [applied[1]]),
    /not sequential/
  );
});

test('destructive migration detection requires review marking and a separate execution approval', t => {
  const directory = createMigrationDirectory(t, {
    '0001_initial.sql': 'SELECT 1;',
    '0002_remove_legacy.sql': '-- STUDYBUDDY-DESTRUCTIVE-CHANGE-REVIEWED\nDROP TABLE legacy_records;'
  });
  const migrations = loadMigrations(directory);

  assert.equal(isDestructiveMigration(migrations[0].sql), false);
  assert.equal(isDestructiveMigration('UPDATE cards SET topic = \'changed\';'), true);
  assert.equal(migrations[1].destructive, true);
  assert.equal(migrations[1].destructiveReviewRecorded, true);

  const unreviewedDirectory = createMigrationDirectory(t, {
    '0001_initial.sql': 'SELECT 1;',
    '0002_remove_legacy.sql': 'DROP TABLE legacy_records;'
  });
  assert.equal(loadMigrations(unreviewedDirectory)[1].destructiveReviewRecorded, false);
});

function validBaselineMetadata() {
  const columnDefinitions = {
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
  const columns = Object.entries(columnDefinitions).flatMap(([table_name, definitions]) => (
    Object.entries(definitions).map(([column_name, [data_type, nullable, column_default, identity_generation]]) => ({
      table_name,
      column_name,
      data_type,
      is_nullable: nullable ? 'YES' : 'NO',
      is_identity: identity_generation ? 'YES' : 'NO',
      identity_generation: identity_generation || null,
      is_generated: 'NEVER',
      generation_expression: null,
      character_maximum_length: null,
      datetime_precision: data_type.startsWith('timestamp') ? 6 : null,
      column_default
    }))
  ));
  const constraints = [
    ['decks_pkey', 'p', 'PRIMARY KEY (id)'],
    ['cards_pkey', 'p', 'PRIMARY KEY (id)'],
    ['cards_deck_id_fkey', 'f', 'FOREIGN KEY (deck_id) REFERENCES decks(id) ON DELETE CASCADE'],
    ['reviews_pkey', 'p', 'PRIMARY KEY (id)'],
    ['reviews_card_id_fkey', 'f', 'FOREIGN KEY (card_id) REFERENCES cards(id) ON DELETE CASCADE'],
    ['session_pkey', 'p', 'PRIMARY KEY (sid)'],
    ['assignment_workspaces_pkey', 'p', 'PRIMARY KEY (owner_id, assignment_id)'],
    ['assignment_workspaces_owner_id_brief_document_id_key', 'u', 'UNIQUE (owner_id, brief_document_id)'],
    [
      'assignment_workspaces_brief_status_check',
      'c',
      "CHECK ((brief_status = ANY (ARRAY['ready'::text, 'needs_text'::text])))"
    ]
  ].map(([conname, contype, definition]) => ({ conname, contype, definition }));
  const indexDefinitions = [
    ['decks_pkey', 'decks', ['id'], true, true],
    ['decks_name_lower_idx', 'decks', ['lower(name)'], true, false],
    ['cards_pkey', 'cards', ['id'], true, true],
    ['cards_due_at_idx', 'cards', ['due_at']],
    ['cards_topic_idx', 'cards', ['topic']],
    ['cards_deck_id_idx', 'cards', ['deck_id']],
    ['cards_deleted_at_idx', 'cards', ['deleted_at']],
    ['reviews_pkey', 'reviews', ['id'], true, true],
    ['reviews_card_id_idx', 'reviews', ['card_id']],
    ['reviews_reviewed_at_idx', 'reviews', ['reviewed_at']],
    ['session_pkey', 'session', ['sid'], true, true],
    ['IDX_session_expire', 'session', ['expire']],
    ['assignment_workspaces_pkey', 'assignment_workspaces', ['owner_id', 'assignment_id'], true, true],
    [
      'assignment_workspaces_owner_id_brief_document_id_key',
      'assignment_workspaces',
      ['owner_id', 'brief_document_id'],
      true,
      false
    ],
    ['assignment_workspaces_owner_updated_idx', 'assignment_workspaces', ['owner_id', 'updated_at DESC']]
  ];
  const indexes = indexDefinitions.map(([name, table_name, keys, is_unique = false, is_primary = false]) => ({
    name,
    table_name,
    access_method: 'btree',
    is_unique,
    is_primary,
    is_valid: true,
    is_ready: true,
    is_immediate: is_unique,
    nulls_not_distinct: false,
    options: null,
    predicate: null,
    keys
  }));
  const sequences = [
    ['decks_id_seq', 'decks'],
    ['cards_id_seq', 'cards'],
    ['reviews_id_seq', 'reviews']
  ].map(([name, owner_table]) => ({
    name,
    owner_table,
    owner_column: 'id',
    start_value: '1',
    increment_by: '1',
    min_value: '1',
    max_value: '9223372036854775807',
    cache_size: '1',
    cycle: false,
    last_value: '1',
    is_called: false,
    table_max: null
  }));

  return {
    tables: ['decks', 'cards', 'reviews', 'session', 'assignment_workspaces'],
    tableKinds: ['decks', 'cards', 'reviews', 'session', 'assignment_workspaces']
      .map(name => ({ name, relkind: 'r' })),
    sequences,
    columns,
    constraints,
    indexes,
    rlsEnabledRelations: [],
    unexpectedTriggers: [],
    unexpectedPolicies: [],
    unexpectedRules: []
  };
}

test('baseline verifier accepts the complete expected schema metadata', () => {
  assert.deepEqual(verifyBaselineMetadata(validBaselineMetadata()), []);
});

test('baseline verifier rejects missing and unexplained schema objects', () => {
  const metadata = validBaselineMetadata();
  metadata.tables.push('unexpected_table');
  metadata.columns = metadata.columns.filter(column => !(column.table_name === 'cards' && column.column_name === 'front'));
  metadata.constraints.push({ conname: 'unreviewed_constraint', contype: 'c', definition: 'CHECK (id > 0)' });
  metadata.indexes.push({
    name: 'unreviewed_idx',
    table_name: 'decks',
    access_method: 'btree',
    is_unique: false,
    is_primary: false,
    is_valid: true,
    is_ready: true,
    is_immediate: false,
    nulls_not_distinct: false,
    options: null,
    predicate: null,
    keys: ['name']
  });
  metadata.sequences.push({ ...metadata.sequences[0], name: 'unexpected_seq' });
  const errors = verifyBaselineMetadata(metadata);

  assert.ok(errors.includes('unexpected table unexpected_table'));
  assert.ok(errors.includes('missing column cards.front'));
  assert.ok(errors.includes('unexpected constraint unreviewed_constraint'));
  assert.ok(errors.includes('unexpected index unreviewed_idx'));
  assert.ok(errors.includes('unexpected sequence unexpected_seq'));
});

test('baseline verifier checks defaults and exact identity generation mode', () => {
  const defaultMismatch = validBaselineMetadata();
  defaultMismatch.columns.find(column => column.table_name === 'cards' && column.column_name === 'unit').column_default = null;
  assert.ok(verifyBaselineMetadata(defaultMismatch).includes('column definition differs for cards.unit'));

  const identityMismatch = validBaselineMetadata();
  const id = identityMismatch.columns.find(column => column.table_name === 'cards' && column.column_name === 'id');
  id.identity_generation = 'BY DEFAULT';
  assert.ok(verifyBaselineMetadata(identityMismatch).includes('column definition differs for cards.id'));
});

test('baseline verifier preserves case-sensitive SQL literals while normalizing formatting', () => {
  const formattingDifferences = validBaselineMetadata();
  formattingDifferences.columns.find(
    column => column.table_name === 'cards' && column.column_name === 'format'
  ).column_default = " 'basic' :: TEXT ";
  formattingDifferences.constraints.find(
    constraint => constraint.conname === 'assignment_workspaces_brief_status_check'
  ).definition = " check ( ( brief_status = any ( array [ 'ready' :: text , 'needs_text' :: text ] ) ) ) ";
  assert.deepEqual(verifyBaselineMetadata(formattingDifferences), []);

  const defaultCaseMismatch = validBaselineMetadata();
  defaultCaseMismatch.columns.find(
    column => column.table_name === 'cards' && column.column_name === 'format'
  ).column_default = "'BASIC'::text";
  assert.ok(verifyBaselineMetadata(defaultCaseMismatch).includes(
    'column definition differs for cards.format'
  ));

  const escapedQuoteMismatch = validBaselineMetadata();
  escapedQuoteMismatch.constraints.find(
    constraint => constraint.conname === 'assignment_workspaces_brief_status_check'
  ).definition = "CHECK (brief_status = 'ready''s')";
  assert.ok(verifyBaselineMetadata(escapedQuoteMismatch).includes(
    'constraint definition differs for assignment_workspaces_brief_status_check'
  ));

  const checkLiteralCaseMismatch = validBaselineMetadata();
  checkLiteralCaseMismatch.constraints.find(
    constraint => constraint.conname === 'assignment_workspaces_brief_status_check'
  ).definition = "CHECK ((brief_status = ANY (ARRAY['READY'::text, 'needs_text'::text])))";
  assert.ok(verifyBaselineMetadata(checkLiteralCaseMismatch).includes(
    'constraint definition differs for assignment_workspaces_brief_status_check'
  ));
});

test('baseline verifier checks column type modifiers', () => {
  const precisionMismatch = validBaselineMetadata();
  precisionMismatch.columns.find(
    column => column.table_name === 'session' && column.column_name === 'expire'
  ).datetime_precision = 3;
  assert.ok(verifyBaselineMetadata(precisionMismatch).includes(
    'column definition differs for session.expire'
  ));

  const lengthMismatch = validBaselineMetadata();
  lengthMismatch.columns.find(
    column => column.table_name === 'session' && column.column_name === 'sid'
  ).character_maximum_length = 32;
  assert.ok(verifyBaselineMetadata(lengthMismatch).includes(
    'column definition differs for session.sid'
  ));
});

test('baseline verifier rejects generated columns and partitioned baseline tables', () => {
  const generatedColumn = validBaselineMetadata();
  const front = generatedColumn.columns.find(
    column => column.table_name === 'cards' && column.column_name === 'front'
  );
  front.is_generated = 'ALWAYS';
  front.generation_expression = 'back';
  assert.ok(verifyBaselineMetadata(generatedColumn).includes(
    'column definition differs for cards.front'
  ));

  const partitionedTable = validBaselineMetadata();
  partitionedTable.tableKinds.find(table => table.name === 'cards').relkind = 'p';
  assert.ok(verifyBaselineMetadata(partitionedTable).includes(
    'unexpected relation kind for table cards'
  ));
});

test('baseline verifier refuses unexpected triggers, RLS, policies, and rewrite rules', () => {
  const metadata = validBaselineMetadata();
  metadata.rlsEnabledRelations = ['cards'];
  metadata.unexpectedTriggers = [{ name: 'custom_trigger', table_name: 'cards' }];
  metadata.unexpectedPolicies = [{ name: 'custom_policy', table_name: 'cards' }];
  metadata.unexpectedRules = [{ name: 'custom_rule', table_name: 'cards' }];

  const errors = verifyBaselineMetadata(metadata);
  assert.ok(errors.includes('row-level security enabled on cards'));
  assert.ok(errors.includes('unexpected trigger custom_trigger on cards'));
  assert.ok(errors.includes('unexpected row-level security policy custom_policy on cards'));
  assert.ok(errors.includes('unexpected rewrite rule custom_rule on cards'));
});

test('baseline verifier checks sequence ownership, configuration, and next-value safety', () => {
  for (const [field, value] of [
    ['owner_table', 'reviews'],
    ['owner_column', 'other_id'],
    ['start_value', '2'],
    ['increment_by', '2'],
    ['min_value', '2'],
    ['max_value', '9223372036854775806'],
    ['cache_size', '2'],
    ['cycle', true],
    ['last_value', '0'],
    ['table_max', '1']
  ]) {
    const metadata = validBaselineMetadata();
    metadata.sequences[0][field] = value;
    assert.ok(
      verifyBaselineMetadata(metadata).some(error => error.includes('decks_id_seq')),
      `expected mismatch for ${field}`
    );
  }
});

test('baseline verifier rejects partial indexes and any altered index definition', () => {
  const mismatches = [
    ['cards_due_at_idx', 'predicate', '(deleted_at IS NULL)'],
    ['cards_due_at_idx', 'predicate', "(topic = 'FOO')"],
    ['cards_due_at_idx', 'keys', ['topic']],
    ['cards_due_at_idx', 'table_name', 'decks'],
    ['cards_due_at_idx', 'access_method', 'hash'],
    ['decks_name_lower_idx', 'is_unique', false],
    ['decks_pkey', 'is_primary', false],
    ['cards_due_at_idx', 'is_valid', false],
    ['cards_due_at_idx', 'is_ready', false],
    ['decks_name_lower_idx', 'is_immediate', false],
    ['decks_name_lower_idx', 'nulls_not_distinct', true],
    ['cards_due_at_idx', 'options', ['fillfactor=90']]
  ];

  for (const [name, field, value] of mismatches) {
    const metadata = validBaselineMetadata();
    metadata.indexes.find(index => index.name === name)[field] = value;
    assert.ok(
      verifyBaselineMetadata(metadata).includes(`index definition differs for ${name}`),
      `expected mismatch for ${field}`
    );
  }
});

test('baseline verifier compares complete foreign-key and check constraints', () => {
  const metadata = validBaselineMetadata();
  metadata.constraints.find(constraint => constraint.conname === 'cards_deck_id_fkey').definition += ' DEFERRABLE';
  assert.ok(verifyBaselineMetadata(metadata).includes('constraint definition differs for cards_deck_id_fkey'));

  const checkMetadata = validBaselineMetadata();
  checkMetadata.constraints.find(
    constraint => constraint.conname === 'assignment_workspaces_brief_status_check'
  ).definition = 'CHECK (brief_status IS NOT NULL)';
  assert.ok(verifyBaselineMetadata(checkMetadata).includes(
    'constraint definition differs for assignment_workspaces_brief_status_check'
  ));
});

function createAdoptionMockPool({ hasLedger = false } = {}) {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes('pg_advisory_unlock')) return { rows: [{ pg_advisory_unlock: true }] };
      if (sql.includes('pg_advisory_lock')) return { rows: [{}] };
      if (sql.includes('to_regclass')) return { rows: [{ table_name: hasLedger ? 'studybuddy_schema_migrations' : null }] };
      if (sql.includes('current_schema() AS schema_name')) return { rows: [{ schema_name: 'public' }] };
      if (sql.includes("c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')")) {
        return { rows: [{ name: 'unexpected_table', relkind: 'r' }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  return {
    statements,
    pool: { async connect() { return client; } }
  };
}

test('baseline adoption rolls back on schema mismatch without creating ledger metadata', async () => {
  const mock = createAdoptionMockPool();
  await assert.rejects(() => adoptBaseline(mock.pool), /Baseline adoption refused; schema verification failed/);
  assert.ok(mock.statements.some(statement => statement.includes('BEGIN ISOLATION LEVEL REPEATABLE READ')));
  assert.ok(mock.statements.includes('ROLLBACK'));
  assert.ok(!mock.statements.some(statement => statement.includes('CREATE TABLE studybuddy_schema_migrations')));
  assert.ok(!mock.statements.some(statement => statement.includes('INSERT INTO studybuddy_schema_migrations')));
});

test('repeated baseline adoption refuses before starting a transaction', async () => {
  const mock = createAdoptionMockPool({ hasLedger: true });
  await assert.rejects(() => adoptBaseline(mock.pool), /Migration tracking already exists/);
  assert.ok(!mock.statements.some(statement => statement.includes('BEGIN')));
  assert.ok(!mock.statements.some(statement => statement.includes('INSERT INTO studybuddy_schema_migrations')));
});

test('fresh migration runner applies the baseline and Learning Studio migration transactionally', async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes('pg_advisory_unlock')) return { rows: [{ pg_advisory_unlock: true }] };
      if (sql.includes('to_regclass')) return { rows: [{ table_name: null }] };
      if (sql.includes("c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')")) return { rows: [] };
      return { rows: [] };
    },
    release() {}
  };
  const pool = { async connect() { return client; } };
  const result = await runMigrations(pool, undefined, { allowDestructive: true });

  assert.deepEqual(result.applied, ['0001_initial_schema', '0002_learning_studio_foundation']);
  assert.ok(statements.some(statement => statement.includes('CREATE TABLE studybuddy_schema_migrations')));
  assert.equal(statements.filter(statement => statement === 'BEGIN').length, 2);
  assert.ok(statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS decks')));
  assert.ok(statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS learning_events')));
  assert.equal(statements.filter(statement => statement.includes('INSERT INTO studybuddy_schema_migrations')).length, 2);
  assert.equal(statements.filter(statement => statement === 'COMMIT').length, 2);
});
