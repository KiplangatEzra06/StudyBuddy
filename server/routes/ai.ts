import { Router } from 'express'
import { z } from 'zod'

import type { Env } from '../env'
import { generateContent } from '../ai/content-generation'
import { body, fail, privateJson, rateLimit } from '../http'
import { getSettings } from '../services/admin'

export const ai = Router()

const generationSchema = z.object({
  kind: z.enum(['note', 'flashcards', 'quiz']),
  courseId: z.string().trim().min(1).max(64),
  topic: z.string().trim().min(2).max(120),
  count: z.number().int().min(3).max(20),
  difficulty: z.enum(['introductory', 'intermediate', 'advanced']),
})

ai.post('/generate', async (req, res) => {
  const input = await body(req, generationSchema)
  const settings = await getSettings(req.db)
  if (!settings.aiEnabled) fail(503, 'AI features are disabled by the administrator.', 'ai_disabled')
  rateLimit(`ai-generation:${req.account.sub}`, 5, 5 * 60_000)
  const result = await generateContent(req.app.locals.env as Env, req.db, req.account.sub, input)
  return privateJson(res, { result })
})
