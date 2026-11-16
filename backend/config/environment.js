const BCRYPT_HASH_PATTERN = /^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/;
const REQUIRED_PRODUCTION_SETTINGS = ['ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'SESSION_SECRET'];

function validateDatabaseEnvironment(environment = process.env) {
  if (!environment.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is required. Set it to the Neon pooled PostgreSQL connection string with sslmode=require.'
    );
  }
  return environment.DATABASE_URL;
}

function validateEnvironment(environment = process.env) {
  const isProduction = environment.NODE_ENV === 'production';
  const missingProductionSettings = REQUIRED_PRODUCTION_SETTINGS.filter(name => !environment[name]);

  if (isProduction && missingProductionSettings.length) {
    throw new Error(`Missing required production environment variables: ${missingProductionSettings.join(', ')}`);
  }
  if (isProduction && environment.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters in production.');
  }
  if (environment.ADMIN_PASSWORD_HASH && !BCRYPT_HASH_PATTERN.test(environment.ADMIN_PASSWORD_HASH)) {
    throw new Error('ADMIN_PASSWORD_HASH must be a valid bcrypt hash using cost 12.');
  }

  const databaseUrl = validateDatabaseEnvironment(environment);
  return { isProduction, databaseUrl };
}

module.exports = { validateDatabaseEnvironment, validateEnvironment };
