require('dotenv').config();
const { checkMigrationAllowed } = require('./migration-guard');
const migrationPermission = checkMigrationAllowed();
if (!migrationPermission.ok) {
  console.error(`Migration refused: ${migrationPermission.reason}`);
  process.exit(1);
}

const { Pool } = require('pg');
const pool = new Pool({
  ...migrationPermission.connectionConfig,
  max: 5,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000
});
pool.on('error', error => {
  console.error('Unexpected idle PostgreSQL client error', { code: error.code || 'unknown' });
});
const {
  loadMigrations,
  getMigrationStatus,
  runMigrations,
  adoptBaseline
} = require('./migration-runner');

async function migrate(command, target) {
  console.log(`Running migration for target: ${target}`);
  const migrations = loadMigrations();

  if (command === 'status') {
    const status = await getMigrationStatus(pool, migrations);
    console.log(JSON.stringify(status, null, 2));
    if (status.state === 'inconsistent') process.exitCode = 1;
    return;
  }

  const args = process.argv.slice(3);
  const isLocalDatabase = migrationPermission.target === 'local';
  if (!isLocalDatabase && !args.includes('--confirm-remote-database')) {
    throw new Error('Remote database changes require the explicit --confirm-remote-database flag after verifying the target.');
  }
  if (migrationPermission.target === 'production' && !args.includes('--confirm-production')) {
    throw new Error('Production migration/adoption is blocked without --confirm-production and separate explicit authorization.');
  }

  if (command === 'adopt') {
    const result = await adoptBaseline(pool, migrations);
    console.log(`Adopted existing database baseline ${result.adoptedVersion} without executing migration SQL.`);
    return;
  }

  if (command === 'up') {
    const result = await runMigrations(pool, migrations, {
      allowDestructive: args.includes('--approve-destructive-migrations')
    });
    const applied = result.applied.length ? result.applied.join(', ') : 'none';
    console.log(`Database migrations complete. Applied: ${applied}. Current version: ${result.currentVersion}.`);
    return;
  }

  throw new Error('Unknown migration command. Use: up, status, or adopt.');
}

const command = process.argv[2] || 'up';
migrate(command, migrationPermission.target)
  .catch(error => {
    console.error(`Database migration command "${command}" failed`, {
      message: error.message,
      code: error.code || 'unknown'
    });
    process.exitCode = 1;
  })
  .finally(() => pool.end());
