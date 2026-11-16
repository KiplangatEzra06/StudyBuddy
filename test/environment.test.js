const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateEnvironment } = require('../backend/config/environment');

const validDatabaseUrl = 'postgres://localhost:5432/studybuddy?sslmode=require';
const validPasswordHash = `$2b$12$${'a'.repeat(53)}`;

test('environment validation requires DATABASE_URL but leaves local auth and AI optional', () => {
  assert.throws(
    () => validateEnvironment({ NODE_ENV: 'development' }),
    /DATABASE_URL is required/
  );

  const config = validateEnvironment({
    NODE_ENV: 'development',
    DATABASE_URL: validDatabaseUrl
  });
  assert.deepEqual(config, { isProduction: false, databaseUrl: validDatabaseUrl });
});

test('environment validation lists missing production settings', () => {
  assert.throws(
    () => validateEnvironment({ NODE_ENV: 'production', DATABASE_URL: validDatabaseUrl }),
    /ADMIN_USERNAME, ADMIN_PASSWORD_HASH, SESSION_SECRET/
  );
});

test('environment validation enforces production session-secret length', () => {
  assert.throws(
    () => validateEnvironment({
      NODE_ENV: 'production',
      DATABASE_URL: validDatabaseUrl,
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD_HASH: validPasswordHash,
      SESSION_SECRET: 'too-short'
    }),
    /SESSION_SECRET must contain at least 32 characters/
  );
});

test('environment validation enforces the configured bcrypt hash format', () => {
  assert.throws(
    () => validateEnvironment({
      NODE_ENV: 'development',
      DATABASE_URL: validDatabaseUrl,
      ADMIN_PASSWORD_HASH: 'not-a-bcrypt-hash'
    }),
    /ADMIN_PASSWORD_HASH must be a valid bcrypt hash using cost 12/
  );
});

test('production environment accepts valid auth configuration without requiring AI settings', () => {
  const config = validateEnvironment({
    NODE_ENV: 'production',
    DATABASE_URL: validDatabaseUrl,
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD_HASH: validPasswordHash,
    SESSION_SECRET: 'a-production-session-secret-that-is-long-enough'
  });
  assert.deepEqual(config, { isProduction: true, databaseUrl: validDatabaseUrl });
});

test('.env.example uses blank secret placeholders and documents optional AI config', () => {
  const example = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');
  for (const name of ['DATABASE_URL', 'ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'SESSION_SECRET', 'AI_API_KEY']) {
    assert.match(example, new RegExp(`^${name}=$`, 'm'));
  }
  assert.match(example, /Required only when using AI features/);
  assert.doesNotMatch(example, /(?:sk-[A-Za-z0-9]{12,}|postgres:\/\/[^/\s]+:[^@\s]+@)/);
});
