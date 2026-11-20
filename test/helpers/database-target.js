const {
  configuredDatabaseIdentity,
  parseDatabaseConnection,
  sameDatabaseIdentity
} = require('../../db/database-identity');

function assertIsolatedTestDatabase({
  connectionString,
  identityPrefix,
  environment = process.env,
  applicationUrl = environment.DATABASE_URL
}) {
  if (typeof connectionString !== 'string' || !connectionString.trim()) {
    throw new Error('BLOCKED: An explicit test database connection is required.');
  }

  let actual;
  let expected;
  let production;
  try {
    actual = parseDatabaseConnection(connectionString);
    expected = configuredDatabaseIdentity(environment, identityPrefix);
    production = configuredDatabaseIdentity(environment, 'PRODUCTION_DB');
  } catch (error) {
    throw new Error(`BLOCKED: ${error.message}`);
  }

  if (!sameDatabaseIdentity(actual.identity, expected)) {
    throw new Error('BLOCKED: Test database URL does not match its explicitly configured identity.');
  }
  if (sameDatabaseIdentity(actual.identity, production)) {
    throw new Error('BLOCKED: Test database identity matches the configured production database.');
  }
  if (typeof applicationUrl === 'string' && applicationUrl.trim()) {
    let applicationIdentity;
    try {
      applicationIdentity = parseDatabaseConnection(applicationUrl).identity;
    } catch {
      throw new Error('BLOCKED: Configured DATABASE_URL cannot be safely compared with the test database.');
    }
    if (sameDatabaseIdentity(actual.identity, applicationIdentity)) {
      throw new Error('BLOCKED: Test database identity matches DATABASE_URL.');
    }
  }

  return actual;
}

function databaseUrlWithSearchPath(connectionString, schemaName) {
  if (!/^sb_[a-z0-9_]+$/.test(schemaName)) {
    throw new Error('BLOCKED: Test schema name is invalid.');
  }
  let connection;
  try {
    connection = parseDatabaseConnection(connectionString);
  } catch (error) {
    throw new Error(`BLOCKED: ${error.message}`);
  }
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('BLOCKED: Test database connection could not be scoped to an isolated schema.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('BLOCKED: Test database connection could not be scoped to an isolated schema.');
  }
  url.port = connection.identity.port;
  url.searchParams.set('options', `-c search_path=${schemaName}`);
  return url.toString();
}

function connectionConfigWithSearchPath(connection, schemaName) {
  if (!/^sb_[a-z0-9_]+$/.test(schemaName)) {
    throw new Error('BLOCKED: Test schema name is invalid.');
  }
  return {
    ...connection.connectionConfig,
    options: `-c search_path=${schemaName}`
  };
}

async function cleanupTestDatabase({
  applicationPool,
  adminPool,
  schemaName,
  schemaCreated
}) {
  const errors = [];
  const attempt = async (label, operation) => {
    try {
      await operation();
    } catch (error) {
      const code = typeof error.code === 'string' && /^[A-Z0-9]{5}$/.test(error.code)
        ? ` (SQLSTATE ${error.code})`
        : '';
      errors.push(new Error(`${label} failed${code}.`));
    }
  };

  if (applicationPool) {
    await attempt('Closing the test application pool', () => applicationPool.end());
  }
  if (schemaCreated) {
    if (!adminPool || !/^sb_[a-z0-9_]+$/.test(schemaName)) {
      errors.push(new Error('Dropping the owned test schema was not safely configured.'));
    } else {
      await attempt(
        'Dropping the owned test schema',
        () => adminPool.query(`DROP SCHEMA "${schemaName}" CASCADE`)
      );
    }
  }
  if (adminPool) {
    await attempt('Closing the test schema pool', () => adminPool.end());
  }

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, 'Test database cleanup failed.');
}

module.exports = {
  assertIsolatedTestDatabase,
  cleanupTestDatabase,
  connectionConfigWithSearchPath,
  databaseUrlWithSearchPath
};
