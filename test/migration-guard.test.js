const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { checkMigrationAllowed } = require('../db/migration-guard');

const databaseUrl = 'postgresql://test-user:secret-password@stage.example.invalid:5432/studybuddy_stage';
const validEnvironment = {
  MIGRATION_TARGET: 'staging',
  DATABASE_URL: databaseUrl,
  EXPECTED_DB_HOST: 'stage.example.invalid',
  EXPECTED_DB_PORT: '5432',
  EXPECTED_DB_NAME: 'studybuddy_stage',
  PRODUCTION_DB_HOST: 'prod.example.invalid',
  PRODUCTION_DB_PORT: '5432',
  PRODUCTION_DB_NAME: 'studybuddy'
};

test('requires a migration target', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, MIGRATION_TARGET: undefined });
  assert.equal(result.ok, false);
  assert.match(result.reason, /MIGRATION_TARGET must be/);
});

test('rejects unknown migration targets', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, MIGRATION_TARGET: 'preview' });
  assert.equal(result.ok, false);
  assert.match(result.reason, /MIGRATION_TARGET must be/);
});

test('requires DATABASE_URL', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, DATABASE_URL: '' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'DATABASE_URL is required.');
});

test('rejects missing expected or production database identity configuration', () => {
  for (const key of ['EXPECTED_DB_HOST', 'EXPECTED_DB_PORT', 'EXPECTED_DB_NAME',
    'PRODUCTION_DB_HOST', 'PRODUCTION_DB_PORT', 'PRODUCTION_DB_NAME']) {
    const result = checkMigrationAllowed({ ...validEnvironment, [key]: '' });
    assert.equal(result.ok, false, key);
    assert.match(result.reason, /configuration is incomplete/);
  }
});

test('allows staging only when the URL matches the complete normalized identity', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    MIGRATION_TARGET: ' StAgInG ',
    DATABASE_URL: 'postgres://user:password@STAGE.EXAMPLE.INVALID/studybuddy%5Fstage?sslmode=require'
  });
  assert.deepEqual(result, { ok: true, target: 'staging' });
});

test('rejects a host, port, or database mismatch', () => {
  for (const DATABASE_URL of [
    'postgresql://user:password@prod.example.invalid:5432/studybuddy',
    'postgresql://user:password@stage.example.invalid:6432/studybuddy_stage',
    'postgresql://user:password@stage.example.invalid:5432/another_db'
  ]) {
    const result = checkMigrationAllowed({ ...validEnvironment, DATABASE_URL });
    assert.equal(result.ok, false);
    assert.match(result.reason, /does not match the configured expected database identity/);
  }
});

test('rejects PostgreSQL destination and schema overrides in URL parameters', () => {
  for (const suffix of [
    'host=prod.example.invalid',
    'port=6432',
    'host=stage.example.invalid',
    'options=-c%20search_path=public',
    'replication=database'
  ]) {
    const result = checkMigrationAllowed({
      ...validEnvironment,
      DATABASE_URL: `${databaseUrl}?${suffix}`
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, /unsupported destination parameters/);
    assert.doesNotMatch(result.reason, /prod\.example\.invalid|secret-password|postgresql:\/\//i);
  }
});

test('a non-production target cannot be configured to match production identity', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    EXPECTED_DB_HOST: 'prod.example.invalid',
    EXPECTED_DB_NAME: 'studybuddy',
    DATABASE_URL: 'postgresql://user:password@prod.example.invalid/studybuddy'
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /Non-production migration target/);
});

test('production requires independent environment and CLI confirmation regardless of NODE_ENV', () => {
  const noEnvironmentConfirmation = checkMigrationAllowed({
    ...validEnvironment,
    MIGRATION_TARGET: 'production',
    DATABASE_URL: 'postgresql://user:password@prod.example.invalid/studybuddy',
    EXPECTED_DB_HOST: 'prod.example.invalid',
    EXPECTED_DB_NAME: 'studybuddy'
  });
  assert.equal(noEnvironmentConfirmation.ok, false);
  assert.equal(noEnvironmentConfirmation.reason, 'Production migrations require CONFIRM_PRODUCTION_MIGRATION=yes.');

  const allowed = checkMigrationAllowed({
    ...validEnvironment,
    NODE_ENV: 'development',
    MIGRATION_TARGET: 'production',
    DATABASE_URL: 'postgresql://user:password@prod.example.invalid/studybuddy',
    EXPECTED_DB_HOST: 'prod.example.invalid',
    EXPECTED_DB_NAME: 'studybuddy',
    CONFIRM_PRODUCTION_MIGRATION: 'yes'
  });
  assert.deepEqual(allowed, { ok: true, target: 'production' });
});

test('production target rejects expected identity that differs from production anchor', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    MIGRATION_TARGET: 'production',
    CONFIRM_PRODUCTION_MIGRATION: 'yes'
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /does not match the configured production database identity/);
});

test('production CLI confirmation is required even when NODE_ENV is not production', () => {
  const result = spawnSync(process.execPath, [
    path.join(__dirname, '..', 'db', 'migrate.js'),
    'up',
    '--confirm-remote-database'
  ], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      MIGRATION_TARGET: 'production',
      DATABASE_URL: 'postgresql://user:password@prod.example.invalid/studybuddy',
      EXPECTED_DB_HOST: 'prod.example.invalid',
      EXPECTED_DB_PORT: '5432',
      EXPECTED_DB_NAME: 'studybuddy',
      PRODUCTION_DB_HOST: 'prod.example.invalid',
      PRODUCTION_DB_PORT: '5432',
      PRODUCTION_DB_NAME: 'studybuddy',
      CONFIRM_PRODUCTION_MIGRATION: 'yes'
    }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /blocked without --confirm-production/);
  assert.doesNotMatch(result.stderr, /prod\.example\.invalid|password|postgresql:\/\//i);
});

test('local target is limited to loopback and exact identity', () => {
  const local = checkMigrationAllowed({
    ...validEnvironment,
    MIGRATION_TARGET: 'local',
    DATABASE_URL: 'postgres://user:password@localhost/studybuddy_local',
    EXPECTED_DB_HOST: 'localhost',
    EXPECTED_DB_NAME: 'studybuddy_local'
  });
  assert.deepEqual(local, { ok: true, target: 'local' });

  const remote = checkMigrationAllowed({
    ...validEnvironment,
    MIGRATION_TARGET: 'local'
  });
  assert.equal(remote.ok, false);
  assert.match(remote.reason, /loopback database host/);
});

test('local identity uses the effective PostgreSQL port', () => {
  const originalPgPort = process.env.PGPORT;
  process.env.PGPORT = '6432';
  try {
    const result = checkMigrationAllowed({
      ...validEnvironment,
      MIGRATION_TARGET: 'local',
      DATABASE_URL: 'postgres://user:password@localhost/studybuddy_local',
      EXPECTED_DB_HOST: 'localhost',
      EXPECTED_DB_PORT: '6432',
      EXPECTED_DB_NAME: 'studybuddy_local'
    });
    assert.equal(result.ok, true);
    assert.equal(result.connectionConfig.port, 6432);
  } finally {
    if (originalPgPort === undefined) delete process.env.PGPORT;
    else process.env.PGPORT = originalPgPort;
  }
});

test('optional host fragment remains an additional assertion', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    EXPECTED_DB_HOST_FRAGMENT: 'other.example.invalid'
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'DATABASE_URL does not match EXPECTED_DB_HOST_FRAGMENT.');
});

test('all refusal reasons avoid the URL, password, and hostname', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    DATABASE_URL: 'not-a-database-url'
  });
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.reason, /not-a-database-url|secret-password|example\.invalid|postgresql:\/\//i);
});
