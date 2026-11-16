const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const http = require('node:http');
const request = require('supertest');
const { requestErrorHandler } = require('../backend/middleware/errors');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/studybuddy?sslmode=require';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('request-test-password', 12);
process.env.SESSION_SECRET = 'request-security-test-session-secret-32-chars';
delete process.env.AI_API_KEY;
delete process.env.AI_BASE_URL;

const app = require('../server');

function headers(ip) {
  return {
    'Content-Type': 'application/json',
    'X-Requested-With': 'StudyBuddy',
    'X-Forwarded-For': ip
  };
}

async function authenticatedAgent(ip) {
  const agent = request.agent(app);
  const response = await agent
    .post('/api/auth/login')
    .set(headers(ip))
    .send({ username: 'admin', password: 'request-test-password' });
  assert.equal(response.status, 200);
  return agent;
}

test('public health and session-status routes work without AI credentials; protected APIs require a session', async () => {
  const health = await request(app).get('/health').set('Origin', 'https://untrusted.example');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { status: 'ok' });
  assert.equal(health.headers['access-control-allow-origin'], undefined);
  assert.ok(health.headers['content-security-policy']);
  assert.equal(health.headers['x-content-type-options'], 'nosniff');

  const session = await request(app).get('/api/auth/me');
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, { authenticated: false });

  const protectedResponse = await request(app).get('/api/cards');
  assert.equal(protectedResponse.status, 401);
  assert.deepEqual(protectedResponse.body, { error: 'Authentication required.' });

  const unauthenticatedAi = await request(app)
    .post('/api/ai')
    .set(headers('198.51.100.39'))
    .send({ input: 'Explain a concept.', history: [] });
  assert.equal(unauthenticatedAi.status, 401);
  assert.deepEqual(unauthenticatedAi.body, { error: 'Authentication required.' });

  const agent = await authenticatedAgent('198.51.100.30');
  const bodyOnRead = await agent
    .get('/api/cards')
    .set(headers('198.51.100.30'))
    .send({ ownerId: 'forged' });
  assert.equal(bodyOnRead.status, 400);
});

test('state-changing requests require JSON and the existing CSRF header', async () => {
  const unsupported = await request(app)
    .post('/api/auth/login')
    .set('Content-Type', 'text/plain')
    .send('username=admin');
  assert.equal(unsupported.status, 415);

  const missingHeader = await request(app)
    .post('/api/auth/login')
    .set('Content-Type', 'application/json')
    .send({ username: 'admin', password: 'request-test-password' });
  assert.equal(missingHeader.status, 403);

  const multipart = await request(app)
    .put('/api/assignments/a/brief/validate')
    .set('X-Requested-With', 'StudyBuddy')
    .field('file', 'unsupported');
  assert.equal(multipart.status, 415);
});

test('malformed and oversized JSON receive safe 400 and 413 responses', async () => {
  const malformed = await request(app)
    .post('/api/auth/login')
    .set(headers('198.51.100.31'))
    .send('{"username":');
  assert.equal(malformed.status, 400);
  assert.deepEqual(malformed.body, { error: 'Malformed request body.' });

  const oversized = await request(app)
    .post('/api/auth/login')
    .set(headers('198.51.100.32'))
    .send(Buffer.alloc(10 * 1024 * 1024 + 1, 0x20));
  assert.equal(oversized.status, 413);
  assert.deepEqual(oversized.body, { error: 'Request payload is too large.' });
});

test('request allowlists and field validators reject unexpected or malformed input before business logic', async () => {
  const agent = await authenticatedAgent('198.51.100.33');

  const unknownLoginField = await request(app)
    .post('/api/auth/login')
    .set(headers('198.51.100.34'))
    .send({ username: 'admin', password: 'request-test-password', ownerId: 'forged' });
  assert.equal(unknownLoginField.status, 400);

  const forgedCard = await agent
    .post('/api/cards')
    .set(headers('198.51.100.33'))
    .send({ front: 'Question', back: 'Answer', ownerId: 'forged' });
  assert.equal(forgedCard.status, 400);

  const invalidCardMetadata = await agent
    .post('/api/cards')
    .set(headers('198.51.100.33'))
    .send({ front: 'Question', back: 'Answer', aiGenerated: 'true' });
  assert.equal(invalidCardMetadata.status, 400);

  const invalidDeckId = await agent
    .patch('/api/decks/99999999999999999999')
    .set(headers('198.51.100.33'))
    .send({ name: 'Valid deck' });
  assert.equal(invalidDeckId.status, 400);

  const invalidReviewQuery = await agent
    .get('/api/review/next?limit=1&ownerId=forged')
    .set(headers('198.51.100.33'));
  assert.equal(invalidReviewQuery.status, 400);

  const invalidPurge = await agent
    .delete('/api/cards/1?purge=sometimes')
    .set(headers('198.51.100.33'))
    .send({});
  assert.equal(invalidPurge.status, 400);

  const invalidResponseTime = await agent
    .post('/api/review/grade')
    .set(headers('198.51.100.33'))
    .send({ card_id: '1', user_answer: 'Answer', response_ms: '100' });
  assert.equal(invalidResponseTime.status, 400);

  const invalidAssignment = await agent
    .put('/api/assignments/assignment-1/brief')
    .set(headers('198.51.100.33'))
    .send({
      assignment: {
        id: 'assignment-1',
        title: 'Assignment',
        classId: '',
        dueAt: Date.now(),
        details: '',
        completed: false,
        ownerId: 'forged'
      },
      documentId: 'document-1',
      extractedText: 'Brief',
      sourceType: 'paste',
      fileName: 'brief.txt',
      fileType: 'text/plain',
      fileSize: 0
    });
  assert.equal(invalidAssignment.status, 400);
});

test('assignment uploads enforce byte validation and return metadata without retaining file bytes', async () => {
  const agent = await authenticatedAgent('198.51.100.37');
  const headersForUpload = {
    ...headers('198.51.100.37'),
    'Content-Type': 'application/octet-stream',
    'X-Upload-Filename': encodeURIComponent('brief.txt'),
    'X-Document-ID': 'document-1',
    'X-Upload-Mime-Type': 'text/plain'
  };
  const response = await agent
    .put('/api/assignments/assignment-1/brief/validate')
    .set(headersForUpload)
    .send(Buffer.alloc(0));
  assert.equal(response.status, 400);
  assert.deepEqual(response.body, { error: 'Choose a non-empty brief file.' });

  const mismatchedContents = await agent
    .put('/api/assignments/assignment-1/brief/validate')
    .set({
      ...headersForUpload,
      'X-Upload-Filename': encodeURIComponent('brief.pdf'),
      'X-Upload-Mime-Type': 'application/pdf'
    })
    .send(Buffer.from('not a PDF'));
  assert.equal(mismatchedContents.status, 400);
  assert.deepEqual(mismatchedContents.body, { error: 'The file contents do not match the selected file type.' });

  const validText = await agent
    .put('/api/assignments/assignment-1/brief/validate')
    .set(headersForUpload)
    .send(Buffer.from('Assignment text.'));
  assert.equal(validText.status, 200);
  assert.deepEqual(validText.body, {
    fileName: 'brief.txt',
    fileType: 'text/plain',
    fileSize: Buffer.byteLength('Assignment text.')
  });
});

test('AI settings remain lazy and provider auth failures do not become app auth failures', async () => {
  const agent = await authenticatedAgent('198.51.100.35');
  const invalidHistory = await agent
    .post('/api/ai')
    .set(headers('198.51.100.35'))
    .send({
      input: 'Explain a concept.',
      history: [{ role: 'assistant', content: 'Previous answer', source: 'untrusted' }]
    });
  assert.equal(invalidHistory.status, 400);

  const noConfiguration = await agent
    .post('/api/ai')
    .set(headers('198.51.100.35'))
    .send({
      input: 'Explain a concept.',
      history: [{ role: 'assistant', content: 'Previous answer', timestamp: Date.now() }]
    });
  assert.equal(noConfiguration.status, 500);
  assert.deepEqual(noConfiguration.body, { error: 'Could not reach the AI tutor. Please try again.' });

  const rejectedContent = 'private study material echoed by a provider: malformed JSON';
  let providerStatus = 401;
  const provider = http.createServer((req, res) => {
    res.writeHead(providerStatus, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      error: {
        message: `${rejectedContent} ${req.headers.authorization || ''}`,
        code: 'invalid_api_key'
      }
    }));
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));

  const previous = {
    key: process.env.AI_API_KEY,
    baseUrl: process.env.AI_BASE_URL,
    model: process.env.AI_MODEL,
    fallbacks: process.env.AI_FALLBACK_MODELS
  };
  const apiKey = `request-security-${Math.random().toString(36).slice(2)}`;
  const logs = [];
  const originalError = console.error;
  let providerFailureResponse;
  try {
    process.env.AI_API_KEY = apiKey;
    process.env.AI_BASE_URL = `http://127.0.0.1:${provider.address().port}/v1`;
    process.env.AI_MODEL = 'security-test-model';
    process.env.AI_FALLBACK_MODELS = '';
    console.error = (...values) => logs.push(values);

    for (const upstreamStatus of [401, 403]) {
      providerStatus = upstreamStatus;
      const response = await agent
        .post('/api/ai')
        .set(headers('198.51.100.35'))
        .send({ input: 'Explain a concept.', history: [] });
      providerFailureResponse = response;
      assert.equal(response.status, 502);
      assert.deepEqual(response.body, { error: 'Could not reach the AI tutor. Please try again.' });
      assert.doesNotMatch(JSON.stringify(logs), new RegExp(apiKey));
      assert.doesNotMatch(JSON.stringify(logs), new RegExp(rejectedContent));
      assert.doesNotMatch(JSON.stringify(response.body), new RegExp(apiKey));
      assert.doesNotMatch(JSON.stringify(response.body), new RegExp(rejectedContent));
    }

    const { createApiClient } = await import('../frontend/services/api.js');
    let unauthorizedCalls = 0;
    const originalFetch = global.fetch;
    try {
      global.fetch = async () => providerFailureResponse;
      const apiFetch = createApiClient({ onUnauthorized: () => { unauthorizedCalls += 1; } });
      const response = await apiFetch('/api/ai');
      assert.equal(response.status, 502);
      assert.equal(unauthorizedCalls, 0);
    } finally {
      global.fetch = originalFetch;
    }

    providerStatus = 413;
    const streamed = await agent
      .post('/api/ai')
      .set(headers('198.51.100.35'))
      .send({ input: 'Explain a concept.', history: [], stream: true });
    assert.equal(streamed.status, 200);
    assert.match(streamed.text, /AI request is too large/);
    assert.doesNotMatch(streamed.text, new RegExp(rejectedContent));
  } finally {
    console.error = originalError;
    for (const [key, value] of [
      ['AI_API_KEY', previous.key],
      ['AI_BASE_URL', previous.baseUrl],
      ['AI_MODEL', previous.model],
      ['AI_FALLBACK_MODELS', previous.fallbacks]
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise((resolve, reject) => {
      provider.close(error => error ? reject(error) : resolve());
    });
  }
});

test('unknown API paths and methods return JSON 404 after authentication', async () => {
  const agent = await authenticatedAgent('198.51.100.36');
  const response = await agent
    .put('/api/cards')
    .set(headers('198.51.100.36'))
    .send({});
  assert.equal(response.status, 404);
  assert.deepEqual(response.body, { error: 'API endpoint not found.' });
});

test('unexpected errors never expose error messages in API responses or diagnostic logs', () => {
  const logs = [];
  const originalError = console.error;
  const response = {
    headersSent: false,
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
  console.error = (...values) => logs.push(values);

  try {
    requestErrorHandler(Object.assign(new Error('private study content'), { code: 'XX' }), {}, response, error => {
      assert.ifError(error);
    });
  } finally {
    console.error = originalError;
  }

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, { error: 'Something went wrong on the server.' });
  assert.doesNotMatch(JSON.stringify(logs), /private study content/);
});
