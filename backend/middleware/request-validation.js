function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyFields(value, fields) {
  return isPlainObject(value) && Object.keys(value).every(field => fields.includes(field));
}

function validateRequestShape({ body, query, optionalBody = false } = {}) {
  return (req, res, next) => {
    if (Array.isArray(body)) {
      const bodyAbsent = req.body === undefined && optionalBody;
      const hasRawBody = req.get('transfer-encoding') !== undefined
        || (req.get('content-length') !== undefined && req.get('content-length') !== '0');
      if (bodyAbsent && hasRawBody) {
        return res.status(400).json({ error: 'This endpoint does not accept a request body.' });
      }
      if (!bodyAbsent && (!isPlainObject(req.body) || !hasOnlyFields(req.body, body))) {
        return res.status(400).json({ error: 'The request body has an invalid shape.' });
      }
    }

    if (Array.isArray(query)) {
      if (!isPlainObject(req.query) || !hasOnlyFields(req.query, query)) {
        return res.status(400).json({ error: 'The query parameters are invalid.' });
      }
    }

    return next();
  };
}

function isDatabaseId(value) {
  let text;
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'number' && Number.isSafeInteger(value)) {
    text = String(value);
  } else {
    return false;
  }

  if (!/^\d{1,19}$/.test(text)) return false;
  const id = BigInt(text);
  return id > 0n && id <= 9223372036854775807n;
}

module.exports = { hasOnlyFields, isDatabaseId, isPlainObject, validateRequestShape };
