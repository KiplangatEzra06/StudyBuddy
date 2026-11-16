function safeCode(value) {
  return typeof value === 'string' && /^[A-Z0-9_]{1,32}$/.test(value) ? value : undefined;
}

function requestErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const type = error?.type;
  if (type === 'entity.parse.failed' || type === 'request.aborted') {
    return res.status(400).json({ error: 'Malformed request body.' });
  }
  if (type === 'entity.too.large' || Number(error?.status) === 413) {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (type === 'encoding.unsupported' || type === 'charset.unsupported'
    || Number(error?.status) === 415) {
    return res.status(415).json({ error: 'Unsupported request encoding or media type.' });
  }

  const details = { status: 500 };
  const code = safeCode(error?.code);
  if (code) details.code = code;
  if (typeof type === 'string' && /^[a-z.]{1,40}$/.test(type)) details.type = type;
  console.error('Unhandled server request error', details);
  return res.status(500).json({ error: 'Something went wrong on the server.' });
}

module.exports = { requestErrorHandler };
