const test = require('node:test');
const assert = require('node:assert/strict');
const { checkMigrationAllowed } = require('../db/migration-guard');

const databaseUrl = 'postgresql://test-user:secret-password@example.invalid/db';
const validEnvironment = {
  MIGRATION_TARGET: 'staging',
  DATABASE_URL: databaseUrl
};

test('requires a migration target', () => {
  const result = checkMigrationAllowed({ DATABASE_URL: databaseUrl });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'MIGRATION_TARGET must be test, staging, or production.');
});

test('rejects unknown migration targets', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, MIGRATION_TARGET: 'preview' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'MIGRATION_TARGET must be test, staging, or production.');
});

test('requires DATABASE_URL', () => {
  const result = checkMigrationAllowed({ MIGRATION_TARGET: 'staging' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'DATABASE_URL is required.');
});

test('allows staging and normalizes its target', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, MIGRATION_TARGET: ' StAgInG ' });
  assert.deepEqual(result, { ok: true, target: 'staging' });
});

test('allows test migrations', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, MIGRATION_TARGET: 'test' });
  assert.deepEqual(result, { ok: true, target: 'test' });
});

test('requires explicit confirmation for production migrations', () => {
  const result = checkMigrationAllowed({ ...validEnvironment, MIGRATION_TARGET: 'production' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'Production migrations require CONFIRM_PRODUCTION_MIGRATION=yes.');
});

test('allows production migrations only with exact confirmation', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    MIGRATION_TARGET: 'production',
    CONFIRM_PRODUCTION_MIGRATION: 'yes'
  });
  assert.deepEqual(result, { ok: true, target: 'production' });
});

test('allows a configured host-fragment match', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    EXPECTED_DB_HOST_FRAGMENT: 'EXAMPLE.INVALID'
  });
  assert.deepEqual(result, { ok: true, target: 'staging' });
});

test('refuses an unparseable URL when a host fragment is configured', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    DATABASE_URL: 'not-a-database-url',
    EXPECTED_DB_HOST_FRAGMENT: 'example.invalid'
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'DATABASE_URL could not be validated.');
  assert.doesNotMatch(result.reason, /not-a-database-url|example\.invalid/i);
});

test('refuses a configured host-fragment mismatch without exposing the host', () => {
  const result = checkMigrationAllowed({
    ...validEnvironment,
    EXPECTED_DB_HOST_FRAGMENT: 'other-host.invalid'
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'DATABASE_URL does not match EXPECTED_DB_HOST_FRAGMENT.');
  assert.doesNotMatch(result.reason, /example\.invalid|secret-password|postgresql:\/\//i);
});

test('refusal reasons do not expose the database URL or password', () => {
  const result = checkMigrationAllowed({
    MIGRATION_TARGET: 'production',
    DATABASE_URL: databaseUrl
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason.includes(databaseUrl), false);
  assert.doesNotMatch(result.reason, /postgresql:\/\//i);
  assert.doesNotMatch(result.reason, /example\.invalid/i);
  assert.doesNotMatch(result.reason, /secret-password/i);
});
