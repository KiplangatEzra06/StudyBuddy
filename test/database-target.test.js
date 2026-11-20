const test = require('node:test');
const assert = require('node:assert/strict');
const {
  configuredDatabaseIdentity,
  parseDatabaseConnection,
  parseDatabaseIdentity,
  sameDatabaseIdentity
} = require('../db/database-identity');
const {
  assertIsolatedTestDatabase,
  cleanupTestDatabase,
  databaseUrlWithSearchPath
} = require('./helpers/database-target');

const environment = {
  TEST_DATABASE_HOST: 'test.example.invalid',
  TEST_DATABASE_PORT: '5432',
  TEST_DATABASE_NAME: 'studybuddy_ci',
  PRODUCTION_DB_HOST: 'prod.example.invalid',
  PRODUCTION_DB_PORT: '5432',
  PRODUCTION_DB_NAME: 'studybuddy'
};

test('database identity parsing normalizes URL host, default port, and escaped database name', () => {
  assert.deepEqual(
    parseDatabaseIdentity('postgres://user:password@TEST.EXAMPLE.INVALID/studybuddy%5Fci?sslmode=require'),
    { host: 'test.example.invalid', port: '5432', database: 'studybuddy_ci' }
  );
});

test('effective PostgreSQL defaults are resolved using the driver configuration', () => {
  const originalPgPort = process.env.PGPORT;
  delete process.env.PGPORT;
  try {
    const defaulted = parseDatabaseConnection('postgres://test.example.invalid/studybuddy_ci');
    assert.deepEqual(defaulted.identity, {
      host: 'test.example.invalid',
      port: '5432',
      database: 'studybuddy_ci'
    });

    process.env.PGPORT = '6432';
    const overridden = parseDatabaseConnection('postgres://test.example.invalid/studybuddy_ci');
    assert.equal(overridden.identity.port, '6432');
    assert.equal(overridden.connectionConfig.port, 6432);
  } finally {
    if (originalPgPort === undefined) delete process.env.PGPORT;
    else process.env.PGPORT = originalPgPort;
  }
});

test('destination overrides and unsupported startup options are refused', () => {
  for (const suffix of [
    'host=prod.example.invalid',
    'host=test.example.invalid',
    'port=6432',
    'service=prod',
    'hostaddr=192.0.2.10',
    'database=other_db',
    'dbname=other_db',
    'load_balance_hosts=disable',
    'options=-c%20search_path=public',
    'replication=database',
    'target_session_attrs=read-write'
  ]) {
    assert.throws(
      () => parseDatabaseConnection(`postgres://test.example.invalid/studybuddy_ci?${suffix}`),
      /unsupported destination parameters/
    );
  }
});

test('unsupported PostgreSQL startup environment options are refused', () => {
  const originalPgOptions = process.env.PGOPTIONS;
  process.env.PGOPTIONS = '-c search_path=public';
  try {
    assert.throws(
      () => parseDatabaseConnection('postgres://test.example.invalid/studybuddy_ci'),
      /unsupported destination settings/
    );
  } finally {
    if (originalPgOptions === undefined) delete process.env.PGOPTIONS;
    else process.env.PGOPTIONS = originalPgOptions;
  }
});

test('configured identity rejects absent or malformed parts', () => {
  assert.throws(
    () => configuredDatabaseIdentity({}, 'TEST_DATABASE'),
    /identity configuration is incomplete/
  );
  assert.throws(
    () => configuredDatabaseIdentity({
      TEST_DATABASE_HOST: 'test.example.invalid',
      TEST_DATABASE_PORT: 'not-a-port',
      TEST_DATABASE_NAME: 'test'
    }, 'TEST_DATABASE'),
    /identity configuration is incomplete/
  );
});

test('database identities compare normalized host, port, and database name', () => {
  const left = parseDatabaseIdentity('postgres://u:p@TEST.EXAMPLE.INVALID/db');
  const same = parseDatabaseIdentity('postgresql://other:secret@test.example.invalid:5432/db?sslmode=require');
  const differentDatabase = parseDatabaseIdentity('postgres://u:p@test.example.invalid/db2');
  assert.equal(sameDatabaseIdentity(left, same), true);
  assert.equal(sameDatabaseIdentity(left, differentDatabase), false);
});

test('test database must match explicit identity and differ from production and DATABASE_URL', () => {
  const connectionString = 'postgresql://user:password@test.example.invalid/studybuddy_ci';
  const testConnection = assertIsolatedTestDatabase({
    connectionString,
    identityPrefix: 'TEST_DATABASE',
    environment
  });
  assert.deepEqual(testConnection.identity, {
    host: 'test.example.invalid',
    port: '5432',
    database: 'studybuddy_ci'
  });

  assert.throws(() => assertIsolatedTestDatabase({
    connectionString: 'postgres://u:p@prod.example.invalid/studybuddy',
    identityPrefix: 'TEST_DATABASE',
    environment: {
      ...environment,
      TEST_DATABASE_HOST: 'prod.example.invalid',
      TEST_DATABASE_NAME: 'studybuddy'
    }
  }), /matches the configured production database/);

  assert.throws(() => assertIsolatedTestDatabase({
    connectionString,
    identityPrefix: 'TEST_DATABASE',
    environment,
    applicationUrl: 'postgres://different-user:secret@test.example.invalid/studybuddy_ci?sslmode=require'
  }), /matches DATABASE_URL/);
});

test('a configured application URL is never used as a missing test URL fallback', () => {
  assert.throws(() => assertIsolatedTestDatabase({
    identityPrefix: 'TEST_DATABASE',
    environment: {
      ...environment,
      DATABASE_URL: 'postgresql://user:password@prod.example.invalid/studybuddy'
    }
  }), /explicit test database connection is required/);
});

test('route integration URL is restricted to its generated test schema', () => {
  const scoped = new URL(databaseUrlWithSearchPath(
    'postgres://user:password@test.example.invalid/studybuddy_ci?sslmode=require',
    'sb_route_test_123'
  ));
  assert.equal(scoped.hostname, 'test.example.invalid');
  assert.equal(scoped.port, '5432');
  assert.equal(scoped.pathname, '/studybuddy_ci');
  assert.equal(scoped.searchParams.get('options'), '-c search_path=sb_route_test_123');
  assert.throws(
    () => databaseUrlWithSearchPath('postgres://u:p@test.example.invalid/db', 'public'),
    /schema name is invalid/
  );
});

test('cleanup closes every pool and never drops a schema it did not create', async () => {
  const operations = [];
  await assert.rejects(cleanupTestDatabase({
    applicationPool: {
      async end() {
        operations.push('application-end');
        throw new Error('test failure');
      }
    },
    adminPool: {
      async query(statement) {
        operations.push(statement);
        throw new Error('test failure');
      },
      async end() {
        operations.push('admin-end');
      }
    },
    schemaName: 'sb_test_owned',
    schemaCreated: true
  }), AggregateError);
  assert.deepEqual(operations, [
    'application-end',
    'DROP SCHEMA "sb_test_owned" CASCADE',
    'admin-end'
  ]);

  operations.length = 0;
  await cleanupTestDatabase({
    adminPool: {
      async query(statement) {
        operations.push(statement);
      },
      async end() {
        operations.push('admin-end');
      }
    },
    schemaName: 'sb_test_collision',
    schemaCreated: false
  });
  assert.deepEqual(operations, ['admin-end']);
});
