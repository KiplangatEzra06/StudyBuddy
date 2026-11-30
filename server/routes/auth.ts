import { Router } from 'express'
import { z } from 'zod'

import { authMode, createAccount, createSession, findAccountByEmail, hashPassword, verifyPassword } from '../auth'
import { id } from '../db'
import type { Env } from '../env'
import { body, fail, privateJson, rateLimit } from '../http'
import { seedDemoWorkspace } from '../seed'

export const auth = Router()

const credentials = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(160),
  password: z.string().min(8, 'Use at least 8 characters.').max(200),
})

const registration = credentials.extend({
  name: z.string().trim().max(80).optional(),
})

auth.post('/register', async (req, res) => {
  const env = req.app.locals.env as Env
  const input = await body(req, registration)
  rateLimit(`register:${req.ip}`, 10, 60 * 60_000)
  const existing = await findAccountByEmail(req.db, input.email)
  if (existing) fail(409, 'An account with that email already exists. Sign in instead.', 'email_taken')
  const { account, bootstrap } = await createAccount(
    env,
    req.db,
    { sub: id(), email: input.email, name: input.name?.trim() || null, picture: null, email_verified: true },
    hashPassword(input.password),
  )
  if (bootstrap && authMode(env) === 'development') {
    await seedDemoWorkspace(req.db, account.sub).catch((error) => console.error('Sample workspace failed', error))
  }
  await createSession(req.db, account.sub, env, res)
  return privateJson(res, { account: { sub: account.sub, username: account.username, status: account.status, role: account.role } }, 201)
})

auth.post('/login', async (req, res) => {
  const env = req.app.locals.env as Env
  const input = await body(req, credentials)
  rateLimit(`login:${req.ip}`, 20, 10 * 60_000)
  const account = await findAccountByEmail(req.db, input.email)
  if (!account || !verifyPassword(input.password, account.password_hash)) {
    fail(401, 'That email and password do not match an account.', 'invalid_credentials')
  }
  await createSession(req.db, account.sub, env, res)
  return privateJson(res, { account: { sub: account.sub, username: account.username, status: account.status, role: account.role } })
})

