const {
  configuredDatabaseIdentity,
  parseDatabaseConnection,
  sameDatabaseIdentity
} = require('./database-identity');

function checkMigrationAllowed(env = process.env) {
  const target = typeof env.MIGRATION_TARGET === 'string'
    ? env.MIGRATION_TARGET.trim().toLowerCase()
    : '';

  if (!['local', 'test', 'staging', 'production'].includes(target)) {
    return { ok: false, reason: 'MIGRATION_TARGET must be local, test, staging, or production.' };
  }

  if (typeof env.DATABASE_URL !== 'string' || !env.DATABASE_URL.trim()) {
    return { ok: false, reason: 'DATABASE_URL is required.' };
  }

  if (target === 'production' && env.CONFIRM_PRODUCTION_MIGRATION !== 'yes') {
    return { ok: false, reason: 'Production migrations require CONFIRM_PRODUCTION_MIGRATION=yes.' };
  }

  let connection;
  let expected;
  let production;
  try {
    connection = parseDatabaseConnection(env.DATABASE_URL);
    expected = configuredDatabaseIdentity(env, 'EXPECTED_DB');
    production = configuredDatabaseIdentity(env, 'PRODUCTION_DB');
  } catch (error) {
    if (error.message === 'Expected database identity configuration is incomplete.'
      || error.message === 'Expected database identity configuration is invalid.') {
      return { ok: false, reason: error.message };
    }
    return { ok: false, reason: error.message };
  }
  const actual = connection.identity;

  if (!sameDatabaseIdentity(actual, expected)) {
    return { ok: false, reason: 'DATABASE_URL does not match the configured expected database identity.' };
  }

  if (target === 'production') {
    if (!sameDatabaseIdentity(expected, production)) {
      return { ok: false, reason: 'Production migration target does not match the configured production database identity.' };
    }
  } else if (sameDatabaseIdentity(actual, production)) {
    return { ok: false, reason: 'Non-production migration target cannot use the configured production database.' };
  }

  const expectedHostFragment = typeof env.EXPECTED_DB_HOST_FRAGMENT === 'string'
    ? env.EXPECTED_DB_HOST_FRAGMENT.trim().toLowerCase()
    : '';
  if (expectedHostFragment && !actual.host.includes(expectedHostFragment)) {
    return { ok: false, reason: 'DATABASE_URL does not match EXPECTED_DB_HOST_FRAGMENT.' };
  }

  if (target === 'local' && !['localhost', '127.0.0.1', '::1', '[::1]'].includes(actual.host)) {
    return { ok: false, reason: 'Local migration target requires a loopback database host.' };
  }

  const permission = { ok: true, target };
  Object.defineProperty(permission, 'connectionConfig', {
    value: connection.connectionConfig
  });
  return permission;
}

module.exports = { checkMigrationAllowed };
