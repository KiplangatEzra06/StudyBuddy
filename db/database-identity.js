const { Client } = require('pg');

const DESTINATION_QUERY_PARAMETERS = new Set([
  'database',
  'dbname',
  'host',
  'hostaddr',
  'load_balance_hosts',
  'options',
  'port',
  'replication',
  'service',
  'target_session_attrs'
]);
const CONNECTION_PARAMETER_FIELDS = [
  'application_name',
  'binary',
  'client_encoding',
  'connect_timeout',
  'database',
  'fallback_application_name',
  'host',
  'idle_in_transaction_session_timeout',
  'lock_timeout',
  'options',
  'port',
  'query_timeout',
  'replication',
  'ssl',
  'sslnegotiation',
  'statement_timeout',
  'user'
];

function normalizeHost(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('Database connection identity is incomplete.');
  }
  const host = value.trim().toLowerCase();
  if (host.startsWith('/') || host.includes(',') || /\s/.test(host)) {
    throw new Error('Database connection identity is invalid.');
  }

  const authority = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  try {
    const url = new URL(`postgresql://${authority}/identity-check`);
    if (url.username || url.password || url.port || url.search || url.hash
      || url.pathname !== '/identity-check') {
      throw new Error();
    }
    return url.hostname.toLowerCase();
  } catch {
    throw new Error('Database connection identity is invalid.');
  }
}

function normalizePort(value) {
  const port = String(value || '').trim();
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Database connection identity is invalid.');
  }
  return String(Number(port));
}

function parseDatabaseConnection(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('Database connection could not be validated.');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('Database connection could not be validated.');
  }

  if ([...url.searchParams.keys()].some(parameter => (
    DESTINATION_QUERY_PARAMETERS.has(parameter.toLowerCase())
  ))) {
    throw new Error('Database connection contains unsupported destination parameters.');
  }

  let client;
  try {
    client = new Client({ connectionString });
  } catch {
    throw new Error('Database connection could not be validated.');
  }

  const parameters = client.connectionParameters;
  let host;
  let port;
  try {
    host = normalizeHost(parameters.host);
    port = normalizePort(parameters.port);
    if (!parameters.database || parameters.database.includes('/')) {
      throw new Error();
    }
  } catch {
    throw new Error('Database connection identity is incomplete or invalid.');
  }

  let authorityHost;
  try {
    authorityHost = normalizeHost(url.hostname);
  } catch {
    throw new Error('Database connection could not be validated.');
  }
  if (host !== authorityHost || parameters.options || parameters.replication) {
    throw new Error('Database connection contains unsupported destination settings.');
  }

  if (url.port && normalizePort(url.port) !== port) {
    throw new Error('Database connection contains conflicting destination settings.');
  }

  const connectionConfig = {};
  for (const field of CONNECTION_PARAMETER_FIELDS) {
    if (parameters[field] !== undefined) connectionConfig[field] = parameters[field];
  }
  connectionConfig.password = parameters.password;

  return {
    identity: { host, port, database: parameters.database },
    connectionConfig
  };
}

function parseDatabaseIdentity(connectionString) {
  return parseDatabaseConnection(connectionString).identity;
}

function configuredDatabaseIdentity(environment, prefix) {
  const hostValue = environment[`${prefix}_HOST`];
  const portValue = environment[`${prefix}_PORT`];
  const database = environment[`${prefix}_NAME`];
  if (typeof hostValue !== 'string' || !hostValue.trim()
    || typeof portValue !== 'string' || !/^\d{1,5}$/.test(portValue.trim())
    || typeof database !== 'string' || !database.trim()) {
    throw new Error('Expected database identity configuration is incomplete.');
  }

  const port = normalizePort(portValue);
  const name = database.trim();
  if (name.includes('/')) {
    throw new Error('Expected database identity configuration is invalid.');
  }

  return { host: normalizeHost(hostValue), port, database: name };
}

function sameDatabaseIdentity(left, right) {
  return Boolean(left && right
    && left.host === right.host
    && left.port === right.port
    && left.database === right.database);
}

module.exports = {
  configuredDatabaseIdentity,
  normalizeHost,
  parseDatabaseConnection,
  parseDatabaseIdentity,
  sameDatabaseIdentity
};
