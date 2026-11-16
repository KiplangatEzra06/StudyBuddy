const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  loadMigrations,
  isDestructiveMigration,
  validateAppliedMigrations,
  verifyBaselineMetadata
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

test('baseline verification rejects incomplete or unexpected schemas', () => {
  const errors = verifyBaselineMetadata({
    tables: ['decks', 'unexpected_table'],
    columns: [],
    constraints: [],
    indexes: []
  });

  assert.ok(errors.includes('missing table cards'));
  assert.ok(errors.includes('unexpected table unexpected_table'));
  assert.ok(errors.includes('missing column decks.id'));
  assert.ok(errors.includes('missing constraint cards_deck_id_fkey'));
  assert.ok(errors.includes('missing index cards_due_at_idx'));
});

test('baseline verification rejects additional schema objects instead of adopting drift', () => {
  const errors = verifyBaselineMetadata({
    tables: ['decks', 'cards', 'reviews', 'session', 'assignment_workspaces', 'local_extension'],
    columns: [],
    constraints: [{ conname: 'unreviewed_constraint', contype: 'c', definition: 'CHECK (id > 0)' }],
    indexes: [{ indexname: 'unreviewed_idx', indexdef: 'CREATE INDEX unreviewed_idx ON public.decks USING btree (name)' }]
  });

  assert.ok(errors.includes('unexpected table local_extension'));
  assert.ok(errors.includes('unexpected constraint unreviewed_constraint'));
  assert.ok(errors.includes('unexpected index unreviewed_idx'));
});
