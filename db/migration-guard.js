function checkMigrationAllowed(env = process.env) {
  const target = typeof env.MIGRATION_TARGET === 'string'
    ? env.MIGRATION_TARGET.trim().toLowerCase()
    : '';

  if (!['test', 'staging', 'production'].includes(target)) {
    return { ok: false, reason: 'MIGRATION_TARGET must be test, staging, or production.' };
  }

  if (typeof env.DATABASE_URL !== 'string' || !env.DATABASE_URL.trim()) {
    return { ok: false, reason: 'DATABASE_URL is required.' };
  }

  if (target === 'production' && env.CONFIRM_PRODUCTION_MIGRATION !== 'yes') {
    return { ok: false, reason: 'Production migrations require CONFIRM_PRODUCTION_MIGRATION=yes.' };
  }

  const expectedHostFragment = typeof env.EXPECTED_DB_HOST_FRAGMENT === 'string'
    ? env.EXPECTED_DB_HOST_FRAGMENT.trim()
    : '';
  if (expectedHostFragment) {
    let databaseHost;
    try {
      databaseHost = new URL(env.DATABASE_URL).hostname;
    } catch {
      return { ok: false, reason: 'DATABASE_URL could not be validated.' };
    }

    if (!databaseHost.includes(expectedHostFragment.toLowerCase())) {
      return { ok: false, reason: 'DATABASE_URL does not match EXPECTED_DB_HOST_FRAGMENT.' };
    }
  }

  return { ok: true, target };
}

module.exports = { checkMigrationAllowed };
