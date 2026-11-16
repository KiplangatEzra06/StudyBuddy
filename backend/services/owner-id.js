const crypto = require('crypto');

function ownerIdForUsername(username) {
  const normalized = String(username || '').trim().toLowerCase();
  return `admin:${crypto.createHash('sha256').update(normalized).digest('hex')}`;
}

function configuredOwnerId() {
  const username = typeof process.env.ADMIN_USERNAME === 'string' ? process.env.ADMIN_USERNAME.trim() : '';
  if (!username) {
    return null;
  }
  return ownerIdForUsername(username);
}

function getSessionOwnerId(req) {
  const configured = configuredOwnerId();
  if (!configured || !req?.session) {
    return null;
  }

  const current = typeof req.session.ownerId === 'string' ? req.session.ownerId.trim() : '';

  if (!current) {
    req.session.ownerId = configured;
    return configured;
  }

  if (current !== configured) {
    return null;
  }

  return configured;
}

module.exports = { ownerIdForUsername, configuredOwnerId, getSessionOwnerId };
