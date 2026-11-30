import type { Request, Response } from 'express'
import type { ZodType } from 'zod'

import { id as newId, now } from './db'
import type { Env } from './env'

/** An expected, client-facing failure. Anything else becomes a 500. */
export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 503,
    message: string,
    public code = 'request_failed',
  ) {
    super(message)
  }
}

export function fail(status: HttpError['status'], message: string, code?: string): never {
  throw new HttpError(status, message, code)
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const raw: unknown = req.body
  if (raw === undefined || raw === null) {
    fail(400, 'Send a JSON body.', 'invalid_json')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue?.path.join('.') || 'request'
    fail(422, `${where}: ${issue?.message ?? 'invalid value'}`, 'validation_failed')
  }
  return parsed.data
}

/** Reads a single query-string value, ignoring repeated parameters. */
export function q(req: Request, name: string): string | undefined {
  const value = req.query[name]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function str(value: string, max: number): string {
  return value.trim().slice(0, max)
}

export function optionalStr(value: string | null | undefined, max: number): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

export function tags(value: string[] | undefined, max = 8): string[] {
  return [...new Set((value ?? []).map((t) => t.trim().slice(0, 32)).filter(Boolean))].slice(0, max)
}

// --- rate limiting ---------------------------------------------------------
// Per-process sliding counter. PostgreSQL is authoritative for data; this is a
// cheap guard against runaway clients, documented as best-effort.

type Bucket = { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()

export function rateLimit(key: string, limit: number, windowMs: number): void {
  const t = Date.now()
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt < t) {
    buckets.set(key, { count: 1, resetAt: t + windowMs })
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.resetAt < t) buckets.delete(k)
    }
    return
  }
  bucket.count++
  if (bucket.count > limit) fail(429, 'Too many requests. Give it a moment and try again.', 'rate_limited')
}

// --- audit -----------------------------------------------------------------

export async function audit(
  env: Env,
  db: D1Database,
  actor: string,
  action: string,
  target?: string | null,
  detail?: Record<string, unknown>,
): Promise<void> {
  void env
  await db
    .prepare(`INSERT INTO audit_log (id, actor_sub, action, target, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(newId(), actor, action, target ?? null, detail ? JSON.stringify(detail) : null, now())
    .run()
}

// --- responses -------------------------------------------------------------

export function privateJson<T>(res: Response, value: T, status = 200): Response {
  res.setHeader('Cache-Control', 'private, no-store')
  return res.status(status).json(value)
}

/** Writes are chunked so a single transaction never grows unbounded. */
export async function runBatched(db: D1Database, statements: D1PreparedStatement[], size = 40): Promise<void> {
  for (let i = 0; i < statements.length; i += size) {
    await db.batch(statements.slice(i, i + size))
  }
}
