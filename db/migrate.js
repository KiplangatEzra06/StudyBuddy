require('dotenv').config();
const { checkMigrationAllowed } = require('./migration-guard');
const migrationPermission = checkMigrationAllowed();
if (!migrationPermission.ok) {
  console.error(`Migration refused: ${migrationPermission.reason}`);
  process.exit(1);
}

const { pool } = require('./pool');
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
  const databaseUrl = new URL(process.env.DATABASE_URL);
  const isLocalDatabase = ['localhost', '127.0.0.1', '::1'].includes(databaseUrl.hostname);
  if (!isLocalDatabase && !args.includes('--confirm-remote-database')) {
    throw new Error('Remote database changes require the explicit --confirm-remote-database flag after verifying the target.');
  }
  if (process.env.NODE_ENV === 'production' && !args.includes('--confirm-production')) {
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
