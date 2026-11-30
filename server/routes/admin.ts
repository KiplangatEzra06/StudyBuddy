import { Router } from 'express'
import { z } from 'zod'

import type { Env } from '../env'
import { body, fail, privateJson, q, rateLimit } from '../http'
import { adminOverview, createBackup, listBackups, listUsers, recentAudit, setAccountStatus, updateSettings } from '../services/admin'

export const admin = Router()

admin.get('/overview', async (req, res) => {
  const env = req.app.locals.env as Env
  return privateJson(res, await adminOverview(env, req.db))
})

admin.get('/users', async (req, res) => privateJson(res, { items: await listUsers(req.db, q(req, 'q')) }))

admin.patch('/users/:sub', async (req, res) => {
  const input = await body(req, z.object({ status: z.enum(['active', 'suspended', 'pending']).optional(), role: z.enum(['student', 'admin']).optional() }))
  if (!input.status && !input.role) fail(422, 'Nothing to change.')
  const user = await setAccountStatus(req.db, req.account, req.params.sub, input)
  if (!user) fail(404, 'Account not found.')
  return privateJson(res, { user })
})

admin.get('/audit', async (req, res) => privateJson(res, { items: await recentAudit(req.db, 100) }))

admin.post('/settings', async (req, res) => {
  const input = await body(
    req,
    z.object({
      registrationOpen: z.boolean().optional(),
      aiEnabled: z.boolean().optional(),
      tutorDailyMessageLimit: z.number().int().min(0).max(500).optional(),
      predictionsRequiredPapers: z.number().int().min(3).max(10).optional(),
      retentionDays: z.number().int().min(7).max(365).optional(),
    }),
  )
  const settings = await updateSettings(req.db, input, req.account.sub)
  return privateJson(res, { settings })
})

admin.get('/backups', async (req, res) => privateJson(res, { items: await listBackups(req.db) }))

admin.post('/backups', async (req, res) => {
  const env = req.app.locals.env as Env
  rateLimit(`backup:${req.account.sub}`, 3, 60 * 60_000)
  const result = await createBackup(env, req.db, 'manual')
  return privateJson(res, { backup: result }, 201)
})
