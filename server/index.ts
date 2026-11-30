import 'dotenv/config'

import express, { type NextFunction, type Request, type Response } from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { authMode, destroySession, requireActive, requireAdmin, requireUser } from './auth'
import { SqlDatabase } from './db'
import type { Env } from './env'
import { FileStore } from './files'
import { HttpError } from './http'
import { createBackup } from './services/admin'
import { account } from './routes/account'
import { admin } from './routes/admin'
import { assignments } from './routes/assignments'
import { ai } from './routes/ai'
import { auth } from './routes/auth'
import { courses } from './routes/courses'
import { documents } from './routes/documents'
import { exams } from './routes/exams'
import { flashcards } from './routes/flashcards'
import { notes } from './routes/notes'
import { quizzes } from './routes/quizzes'
import { tutor } from './routes/tutor'

const here = path.dirname(fileURLToPath(import.meta.url))

function loadEnv(): Env {
  const secret = process.env.SESSION_SECRET ?? ''
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set in production.')
  }
  return {
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    PORT: Number(process.env.PORT ?? 4000),
    APP_ORIGIN: process.env.APP_ORIGIN ?? null,
    SESSION_SECRET: secret || 'development-only-session-secret',
    FILES_DIR: process.env.FILES_DIR ?? path.join(process.cwd(), 'storage'),
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODEL: process.env.AI_MODEL,
    AI_PROVIDER: process.env.AI_PROVIDER,
    ADMIN_EMAILS: process.env.ADMIN_EMAILS,
    ALLOW_FIRST_ACCOUNT_ADMIN: process.env.ALLOW_FIRST_ACCOUNT_ADMIN,
    BACKUP_TOKEN: process.env.BACKUP_TOKEN,
  }
}

async function bootstrap() {
  const env = loadEnv()
  const files = new FileStore(env.FILES_DIR)
  await files.init()
  env.FILES = files

const app = express()
app.locals.env = env
app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(express.json({ limit: '25mb' }))
app.use(express.urlencoded({ extended: false }))

// One request-scoped database handle, shared by the routers.
app.use((req: Request, _res: Response, next: NextFunction) => {
  req.db = new SqlDatabase()
  next()
})

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'studybuddy' }))
app.get('/api/auth/status', (_req, res) => {
  res.setHeader('Cache-Control', 'private, no-store')
  res.json({ mode: authMode(env), database: true, files: Boolean(env.FILES), ai: Boolean(env.AI_API_KEY) })
})

// Independent backup endpoint for an external scheduler. It is not part of the
// user API and never returns data.
app.post('/api/internal/backup', async (req, res) => {
  if (!env.BACKUP_TOKEN) return res.status(503).json({ error: 'Backup scheduling is not configured.' })
  if (req.headers.authorization !== `Bearer ${env.BACKUP_TOKEN}`) return res.status(401).json({ error: 'Unauthorized.' })
  const result = await createBackup(env, req.db, 'scheduled')
  return res.json({ ok: true, backup: result })
})

app.use('/api/auth', auth)

// Sign-out is a same-origin form post, not part of the JSON API.
app.all('/auth/signout', async (req, res) => {
  await destroySession(req.db, req, env, res)
  res.redirect(303, '/')
})
app.use('/api', requireUser)
app.use('/api', account)

// Workspace routes require an approved account; administrators are checked on
// top of that for the admin surface.
app.use('/api/courses', requireActive, courses)
app.use('/api/documents', requireActive, documents)
app.use('/api/notes', requireActive, notes)
app.use('/api/flashcards', requireActive, flashcards)
app.use('/api/quizzes', requireActive, quizzes)
app.use('/api/assignments', requireActive, assignments)
app.use('/api/ai', requireActive, ai)
app.use('/api/tutor', requireActive, tutor)
app.use('/api/exams', requireActive, exams)
app.use('/api/admin', requireActive, requireAdmin, admin)

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }))

// Production: serve the built SPA from dist/ with a history fallback.
if (env.NODE_ENV === 'production') {
  const dist = path.join(here, '..', 'dist')
  app.use(express.static(dist, { index: false, maxAge: '1h' }))
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    res.sendFile(path.join(dist, 'index.html'))
  })
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) {
    res.setHeader('Cache-Control', 'private, no-store')
    return res.status(error.status).json({ error: error.message, code: error.code })
  }
  const status = (error as { status?: number }).status ?? 0
  const code = (error as { code?: string }).code
  if (code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Files are limited to 25 MB in v1.' })
  if (status >= 400 && status < 500) {
    res.setHeader('Cache-Control', 'private, no-store')
    return res.status(status).json({ error: (error as Error).message || 'Request failed.' })
  }
  console.error('Unhandled error', error)
  return res.status(500).json({ error: 'Something went wrong. The failure was logged.' })
})

app.listen(env.PORT, () => {
  console.log(`StudyBuddy API listening on http://localhost:${env.PORT} (${authMode(env)} auth)`)
})

// A logical backup every six hours, pruned to the retention window.
if (env.FILES) {
  const run = async () => {
    try {
      await createBackup(env, new SqlDatabase(), 'scheduled')
    } catch (error) {
      console.error('Scheduled backup failed', error)
    }
  }
  setInterval(() => void run(), 6 * 60 * 60_000).unref()
}
}

void bootstrap().catch((error) => {
  console.error('Failed to start StudyBuddy', error)
  process.exitCode = 1
})
