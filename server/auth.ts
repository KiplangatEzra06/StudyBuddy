// Identity is owned by this application: passwords are hashed with scrypt and
// sessions are opaque random tokens stored in PostgreSQL, sent as an HttpOnly
// cookie. Every workspace request resolves the session to an account row, and
// the same approval/role rules as before decide what that account may do.

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Request, RequestHandler, Response } from 'express'

import { DAY, id, now } from './db'
import type { Account, AuthUser, Env } from './env'
import { fail } from './http'

export const SESSION_COOKIE = 'sb_session'
const SESSION_TTL = 30 * DAY

export function authMode(env: Env): 'development' | 'password' {
  return env.NODE_ENV === 'production' ? 'password' : 'development'
}

// --- passwords -------------------------------------------------------------

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${derived}`
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false
  const [scheme, salt, expected] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !expected) return false
  const actual = scryptSync(password, salt, 64)
  const target = Buffer.from(expected, 'hex')
  return target.length === actual.length && timingSafeEqual(target, actual)
}

// --- cookies ---------------------------------------------------------------

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie
  if (!header) return {}
  const out: Record<string, string> = {}
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const name = part.slice(0, index).trim()
    if (!name) continue
    out[name] = decodeURIComponent(part.slice(index + 1).trim())
  }
  return out
}

function cookieOptions(env: Env, maxAgeSeconds: number): string {
  const secure = (env.APP_ORIGIN ?? '').startsWith('https://') || env.NODE_ENV === 'production'
  return [
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ')
}

export function writeSessionCookie(env: Env, res: Response, token: string): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieOptions(env, Math.floor(SESSION_TTL / 1000))}`)
}

export function clearSessionCookie(env: Env, res: Response): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=; ${cookieOptions(env, 0)}`)
}

// --- sessions --------------------------------------------------------------

export async function createSession(db: D1Database, sub: string, env: Env, res: Response): Promise<void> {
  const token = randomBytes(32).toString('hex')
  const t = now()
  await db
    .prepare(`INSERT INTO sessions (token, sub, created_at, expires_at) VALUES (?, ?, ?, ?)`)
    .bind(token, sub, t, t + SESSION_TTL)
    .run()
  writeSessionCookie(env, res, token)
}

export async function destroySession(db: D1Database, req: Request, env: Env, res: Response): Promise<void> {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (token) await db.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run()
  clearSessionCookie(env, res)
}

export async function clearAccountSessions(db: D1Database, sub: string): Promise<void> {
  await db.prepare(`DELETE FROM sessions WHERE sub = ?`).bind(sub).run()
}

function sessionToken(req: Request): string | null {
  return parseCookies(req)[SESSION_COOKIE] ?? null
}

// --- accounts --------------------------------------------------------------

function handleFor(user: AuthUser): string {
  const source = user.email?.split('@')[0] || user.name || 'student'
  const base = source
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 24)
  return base || `student-${user.sub.slice(0, 6)}`
}

async function uniqueHandle(db: D1Database, handle: string, sub: string): Promise<string> {
  let candidate = handle
  for (let i = 2; i < 20; i++) {
    const taken = await db.prepare(`SELECT sub FROM accounts WHERE username = ? AND sub <> ?`).bind(candidate, sub).first<{ sub: string }>()
    if (!taken) return candidate
    candidate = `${handle.slice(0, 22)}-${i}`
  }
  return `${handle.slice(0, 16)}-${sub.slice(0, 6)}`
}

function isBootstrapAdmin(env: Env, user: AuthUser, accountCount: number): boolean {
  const listed = (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
  if (user.email && listed.includes(user.email.toLowerCase())) return true
  return accountCount === 0 && env.ALLOW_FIRST_ACCOUNT_ADMIN !== 'false'
}

/**
 * Creates the account row for a newly registered identity. The first account on
 * an installation, and any address in ADMIN_EMAILS, is an active administrator;
 * every later account waits for approval.
 */
export async function createAccount(
  env: Env,
  db: D1Database,
  user: AuthUser,
  passwordHash: string | null,
): Promise<{ account: Account; bootstrap: boolean }> {
  const t = now()
  const countRow = await db.prepare(`SELECT COUNT(*) AS n FROM accounts`).first<{ n: number }>()
  const bootstrap = isBootstrapAdmin(env, user, Number(countRow?.n ?? 0))
  const handle = await uniqueHandle(db, handleFor(user), user.sub)
  const account: Account = {
    sub: user.sub,
    username: handle,
    email: user.email ?? null,
    name: user.name ?? null,
    picture: user.picture ?? null,
    role: bootstrap ? 'admin' : 'student',
    status: bootstrap ? 'active' : 'pending',
    approved_at: bootstrap ? t : null,
    approved_by: bootstrap ? 'system:bootstrap' : null,
    last_seen_at: t,
    created_at: t,
  }
  await db
    .prepare(
      `INSERT INTO accounts (sub, username, email, name, picture, password_hash, role, status, approved_at, approved_by, last_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      account.sub,
      account.username,
      account.email,
      account.name,
      account.picture,
      passwordHash,
      account.role,
      account.status,
      account.approved_at,
      account.approved_by,
      t,
      t,
      t,
    )
    .run()
  return { account, bootstrap }
}

export function userFor(account: Account): AuthUser {
  return { sub: account.sub, name: account.name, email: account.email, picture: account.picture }
}

export async function findAccount(db: D1Database, sub: string): Promise<Account | null> {
  return db.prepare(`SELECT * FROM accounts WHERE sub = ?`).bind(sub).first<Account>()
}

export async function findAccountByEmail(db: D1Database, email: string): Promise<(Account & { password_hash: string | null }) | null> {
  return db.prepare(`SELECT * FROM accounts WHERE lower(email) = lower(?)`).bind(email).first<Account & { password_hash: string | null }>()
}

// --- middleware ------------------------------------------------------------

function sameOrigin(req: Request, env: Env): boolean {
  const origin = req.headers.origin
  if (!origin) return false
  if (env.APP_ORIGIN) return origin === env.APP_ORIGIN
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

/** Requires a signed-in session and, for mutations, a same-origin request. */
export const requireUser: RequestHandler = async (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req, req.app.locals.env as Env)) {
    fail(403, 'Cross-origin request refused.')
  }
  const token = sessionToken(req)
  if (!token) fail(401, 'Sign in required.', 'sign_in_required')
  const account = await req.db
    .prepare(
      `SELECT a.* FROM sessions s JOIN accounts a ON a.sub = s.sub WHERE s.token = ? AND s.expires_at > ?`,
    )
    .bind(token, now())
    .first<Account>()
  if (!account) fail(401, 'Sign in required.', 'sign_in_required')
  const t = now()
  if (t - account.last_seen_at > 5 * 60_000) {
    await req.db.prepare(`UPDATE accounts SET last_seen_at = ? WHERE sub = ?`).bind(t, account.sub).run()
    account.last_seen_at = t
  }
  req.account = account
  req.user = userFor(account)
  next()
}

/** Blocks every workspace endpoint until an administrator approves the account. */
export const requireActive: RequestHandler = (req, res, next) => {
  if (req.account.status === 'pending') {
    fail(403, 'Your account is waiting for administrator approval.', 'account_pending')
  }
  if (req.account.status === 'suspended') {
    fail(403, 'This account is suspended. Contact your administrator.', 'account_suspended')
  }
  next()
}

export const requireAdmin: RequestHandler = (req, res, next) => {
  if (req.account.role !== 'admin') fail(403, 'Administrator access is required.', 'admin_required')
  next()
}

export async function requireFreshAccount(db: D1Database, sub: string): Promise<Account> {
  const account = await findAccount(db, sub)
  if (!account) fail(401, 'Sign in required.', 'sign_in_required')
  return account
}

export { id as newAccountId }
