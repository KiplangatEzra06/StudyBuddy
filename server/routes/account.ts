import { Router } from 'express'
import { z } from 'zod'

import { authMode, clearAccountSessions } from '../auth'
import type { Env } from '../env'
import { body, fail, privateJson, rateLimit } from '../http'
import { loadDashboard, loadProgress } from '../services/dashboard'
import {
  deleteWorkspace,
  importWorkspace,
  listNotifications,
  meResponse,
  recentExportExists,
  recordExport,
  snapshotWorkspace,
} from '../services/accounts'
import { clearDemoWorkspace, seedDemoWorkspace } from '../seed'

export const account = Router()

account.get('/me', async (req, res) => {
  const env = req.app.locals.env as Env
  return privateJson(res, await meResponse(env, req.db, req.user, req.account))
})

account.get('/notifications', async (req, res) => privateJson(res, { items: await listNotifications(req.db, req.account.sub) }))

account.post('/notifications/read', async (req, res) => {
  await req.db.prepare(`UPDATE notifications SET read_at = ? WHERE owner_sub = ? AND read_at IS NULL`).bind(Date.now(), req.account.sub).run()
  return privateJson(res, { ok: true })
})

account.post('/notifications/:id/read', async (req, res) => {
  await req.db.prepare(`UPDATE notifications SET read_at = ? WHERE owner_sub = ? AND id = ?`).bind(Date.now(), req.account.sub, req.params.id).run()
  return privateJson(res, { ok: true })
})

account.get('/dashboard', async (req, res) => {
  const name = req.account.name ?? req.user.name ?? 'there'
  return privateJson(res, await loadDashboard(req.db, req.account.sub, name))
})

account.get('/progress', async (req, res) => privateJson(res, await loadProgress(req.db, req.account.sub)))

// --- workspace export / import / deletion ----------------------------------

account.post('/export', async (req, res) => {
  const env = req.app.locals.env as Env
  const owner = req.account.sub
  rateLimit(`export:${owner}`, 5, 10 * 60_000)
  const snapshot = await snapshotWorkspace(req.db, owner)
  const json = JSON.stringify(snapshot.payload)
  const bytes = new TextEncoder().encode(json).byteLength
  const summary = await recordExport(env, req.db, owner, snapshot.payload, bytes, snapshot.tables)
  res.setHeader('Cache-Control', 'private, no-store')
  return res.json({ export: summary, payload: snapshot.payload })
})

account.post('/import', async (req, res) => {
  const owner = req.account.sub
  rateLimit(`import:${owner}`, 3, 10 * 60_000)
  const payload = (req.body as { payload?: unknown } | undefined)?.payload
  if (!payload) fail(400, 'Attach a StudyBuddy workspace export in `payload`.')
  const result = await importWorkspace(req.db, owner, payload)
  return privateJson(res, result)
})

account.delete('/account', async (req, res) => {
  const env = req.app.locals.env as Env
  const owner = req.account.sub
  const input = await body(req, z.object({ confirm: z.literal('delete'), username: z.string().min(1) }))
  if (input.username !== req.account.username) fail(422, 'Type your username exactly to confirm deletion.')
  if (!(await recentExportExists(req.db, owner))) {
    fail(409, 'Export your workspace first. Deletion is only allowed after an export from the last 24 hours.', 'export_required')
  }
  await deleteWorkspace(env, req.db, owner)
  await clearAccountSessions(req.db, owner)
  return privateJson(res, { ok: true })
})

// Development only: restores the sample workspace used on a local install.
account.post('/demo/reset', async (req, res) => {
  const env = req.app.locals.env as Env
  if (authMode(env) !== 'development') fail(403, 'Sample data is only available outside production.')
  const owner = req.account.sub
  await clearDemoWorkspace(req.db, owner)
  await req.db.prepare(`DELETE FROM platform_settings WHERE key = ?`).bind(`demo_seeded:${owner}`).run()
  await seedDemoWorkspace(req.db, owner)
  return privateJson(res, { ok: true })
})

account.patch('/account/profile', async (req, res) => {
  const input = await body(req, z.object({ username: z.string().trim().min(3).max(24).regex(/^[a-z0-9._-]+$/i, 'Use letters, numbers, dots, dashes or underscores.') }))
  const owner = req.account.sub
  const taken = await req.db.prepare(`SELECT sub FROM accounts WHERE username = ? AND sub <> ?`).bind(input.username, owner).first()
  if (taken) fail(409, 'That username is already in use.')
  await req.db.prepare(`UPDATE accounts SET username = ?, updated_at = ? WHERE sub = ?`).bind(input.username, Date.now(), owner).run()
  return privateJson(res, { ok: true, username: input.username })
})
