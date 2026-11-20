/**
 * StudyBuddy Backend Server
 * Securely proxies AI calls for tutor and document-powered AI features.
 *
 * SETUP:
 * 1. npm install
 * 2. Create .env with DATABASE_URL; configure production auth settings and AI credentials only when those workflows require them
 * 3. npm start
 */

const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const helmet = require('helmet');
const connectPgSimple = require('connect-pg-simple');
const path = require('path');
const { validateEnvironment } = require('../config/environment');
const { isProduction } = validateEnvironment();
const { pool } = require('../../db/pool');
const { requireAuth, requireJsonCsrf } = require('../middleware/request');
const { requestErrorHandler } = require('../middleware/errors');
const { validateRequestShape } = require('../middleware/request-validation');
const { createAuthRouter } = require('../routes/auth');
const createAssignmentBriefRouter = require('../routes/assignment-briefs');
const createAiRouter = require('../routes/ai');
const createCardsRouter = require('../routes/cards');
const createReviewRouter = require('../routes/review');
const createLearningStudioRouter = require('../routes/learning-studio');

const app = express();

function limiterKey(req) {
  return ipKeyGenerator(req.ip || 'unknown');
}

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      fontSrc: ["'self'", 'data:', 'https://cdn.jsdelivr.net'],
      connectSrc: ["'self'"],
      workerSrc: ["'self'", 'blob:', 'https://cdnjs.cloudflare.com'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: '10mb' }));
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: limiterKey,
  message: { error: 'Too many AI requests. Please try again in a minute.' }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: limiterKey,
  skipSuccessfulRequests: true,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' }
});
const PgSessionStore = connectPgSimple(session);
const sessionStore = process.env.NODE_ENV === 'test'
  ? new session.MemoryStore()
  : new PgSessionStore({ pool, tableName: 'session', createTableIfMissing: false });
app.use(session({
  name: 'studybuddy.sid',
  store: sessionStore,
  secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString('hex'),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000
  }
}));

const publicDirectory = path.join(__dirname, '../../public');
const frontendDirectory = path.join(__dirname, '../../frontend');

app.use('/api', requireJsonCsrf);
app.use('/api/auth', createAuthRouter({ loginLimiter, isProduction }));
const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: limiterKey,
  message: { error: 'Too many requests. Please try again in a minute.' }
});
app.use('/api', apiRateLimiter, requireAuth);
app.use('/api/ai', aiLimiter);
app.use('/api/cards/generate', aiLimiter);
app.use('/api/generate-notes', aiLimiter);
app.use('/api/generate-flashcards', aiLimiter);
app.use('/api/generate-quiz', aiLimiter);
app.use('/api/review/grade', aiLimiter);

app.use('/api/assignments', createAssignmentBriefRouter());
app.use(createAiRouter());
app.use(createCardsRouter());
app.use(createReviewRouter());
app.use(createLearningStudioRouter());
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.get('/health', validateRequestShape({ body: [], optionalBody: true, query: [] }), (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/frontend', express.static(frontendDirectory, {
  index: false,
  maxAge: '1d',
  setHeaders(res, filePath) {
    if (/\.(?:js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.use(express.static(publicDirectory, {
  index: 'index.html',
  maxAge: '1d',
  setHeaders(res, filePath) {
    const fileName = path.basename(filePath);
    if (fileName.toLowerCase() === 'index.html') {
      res.setHeader('Cache-Control', 'no-cache');
      return;
    }
    if (/(^|[.-])[a-f0-9]{8,}([.-]|$)/i.test(fileName)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return;
    }
    if (/\.(?:js|css|webmanifest)$/i.test(fileName)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.use(requestErrorHandler);

module.exports = app;
