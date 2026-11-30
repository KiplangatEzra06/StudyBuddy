import { Router } from 'express'
import { z } from 'zod'

import { id, now, parseJson } from '../db'
import type { Env } from '../env'
import { body, fail, privateJson, q, rateLimit } from '../http'
import { TUTOR_MODE_BY_ID } from '../../src/shared/tutor'
import type { Grounding, TutorMessage, TutorMode, TutorSource, TutorThread } from '../../src/shared/types'
import { runTutor, recordUsage, tutorUsageToday, syncDerivedMemory } from '../ai/tutor'
import { listMemory, deleteMemory, clearMemory, isMemoryDomain } from '../ai/memory'
import { getSettings } from '../services/admin'
import { logActivity } from '../services/courses'

export const tutor = Router()

type Row = Record<string, unknown>

const THREAD_SELECT = `
  SELECT t.*, c.title AS course_title, c.color AS course_color,
    (SELECT COUNT(*) FROM tutor_messages m WHERE m.thread_id = t.id) AS message_count,
    (SELECT m.content FROM tutor_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
  FROM tutor_threads t LEFT JOIN courses c ON c.id = t.course_id`

function mapThread(r: Row): TutorThread {
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    courseColor: (r.course_color as string | null) ?? null,
    mode: r.mode as TutorThread['mode'],
    title: r.title as string,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    messageCount: Number(r.message_count ?? 0),
    lastMessage: (r.last_message as string | null)?.slice(0, 200) ?? null,
  }
}

function mapMessage(r: Row): TutorMessage {
  return {
    id: r.id as string,
    role: r.role as 'user' | 'assistant',
    content: r.content as string,
    mode: (r.mode as TutorMessage['mode']) ?? null,
    grounding: (r.grounding as Grounding | null) ?? null,
    sources: parseJson<TutorSource[]>(r.sources_json, []),
    provider: (r.provider as string | null) ?? null,
    createdAt: Number(r.created_at),
  }
}

tutor.get('/threads', async (req, res) => {
  const rows = await req.db.prepare(`${THREAD_SELECT} WHERE t.owner_sub = ? ORDER BY t.updated_at DESC LIMIT 50`).bind(req.account.sub).all<Row>()
  return privateJson(res, { items: rows.results.map(mapThread) })
})

tutor.post('/threads', async (req, res) => {
  const owner = req.account.sub
  const input = await body(
    req,
    z.object({
      mode: z.enum(['explain', 'socratic', 'quiz_me', 'summarise', 'problem_solving', 'exam_prep']),
      courseId: z.string().nullish(),
      title: z.string().trim().max(120).optional(),
    }),
  )
  if (input.courseId) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  const spec = TUTOR_MODE_BY_ID.get(input.mode)
  const threadId = id()
  const t = now()
  await req.db
    .prepare(`INSERT INTO tutor_threads (id, owner_sub, course_id, mode, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(threadId, owner, input.courseId ?? null, input.mode, input.title?.trim() || spec?.name || 'Tutor session', t, t)
    .run()
  const row = await req.db.prepare(`${THREAD_SELECT} WHERE t.owner_sub = ? AND t.id = ?`).bind(owner, threadId).first<Row>()
  if (!row) throw new Error('Thread could not be created.')
  return privateJson(res, { thread: mapThread(row) }, 201)
})

tutor.get('/threads/:id', async (req, res) => {
  const owner = req.account.sub
  const thread = await req.db.prepare(`${THREAD_SELECT} WHERE t.owner_sub = ? AND t.id = ?`).bind(owner, req.params.id).first<Row>()
  if (!thread) fail(404, 'Thread not found.')
  await syncDerivedMemory(req.db, owner)
  const messages = await req.db.prepare(`SELECT * FROM tutor_messages WHERE owner_sub = ? AND thread_id = ? ORDER BY created_at ASC LIMIT 200`).bind(owner, req.params.id).all<Row>()
  return privateJson(res, { thread: mapThread(thread), messages: messages.results.map(mapMessage) })
})

tutor.delete('/threads/:id', async (req, res) => {
  const owner = req.account.sub
  const thread = await req.db.prepare(`SELECT id FROM tutor_threads WHERE owner_sub = ? AND id = ?`).bind(owner, req.params.id).first()
  if (!thread) fail(404, 'Thread not found.')
  await req.db.batch([
    req.db.prepare(`DELETE FROM tutor_messages WHERE owner_sub = ? AND thread_id = ?`).bind(owner, req.params.id),
    req.db.prepare(`DELETE FROM tutor_threads WHERE owner_sub = ? AND id = ?`).bind(owner, req.params.id),
  ])
  return privateJson(res, { ok: true })
})

tutor.post('/threads/:id/messages', async (req, res) => {
  const env = req.app.locals.env as Env
  const owner = req.account.sub
  const settings = await getSettings(req.db)
  if (!settings.aiEnabled) fail(503, 'The Tutor is disabled by the administrator.', 'ai_disabled')
  rateLimit(`tutor:${owner}`, 12, 5 * 60_000)
  const used = await tutorUsageToday(req.db, owner)
  if (used >= settings.tutorDailyMessageLimit) {
    fail(429, `The daily Tutor limit (${settings.tutorDailyMessageLimit} replies) has been reached. It resets at midnight UTC.`, 'tutor_limit')
  }

  const input = await body(req, z.object({ content: z.string().trim().min(2, 'Ask a question first.').max(4000) }))
  const thread = await req.db.prepare(`${THREAD_SELECT} WHERE t.owner_sub = ? AND t.id = ?`).bind(owner, req.params.id).first<Row>()
  if (!thread) fail(404, 'Thread not found.')

  const course = thread.course_id
    ? await req.db.prepare(`SELECT title, topics_json FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, thread.course_id as string).first<{ title: string; topics_json: string }>()
    : null
  const history = await req.db
    .prepare(`SELECT role, content FROM tutor_messages WHERE owner_sub = ? AND thread_id = ? ORDER BY created_at DESC LIMIT 8`)
    .bind(owner, req.params.id)
    .all<{ role: 'user' | 'assistant'; content: string }>()

  const t = now()
  const userMessageId = id()
  await req.db
    .prepare(`INSERT INTO tutor_messages (id, owner_sub, thread_id, role, content, mode, grounding, sources_json, provider, created_at) VALUES (?, ?, ?, 'user', ?, ?, NULL, '[]', NULL, ?)`)
    .bind(userMessageId, owner, req.params.id, input.content, thread.mode as string, t)
    .run()

  const reply = await runTutor(env, req.db, {
    account: req.account,
    threadId: req.params.id,
    mode: thread.mode as TutorMode,
    courseId: (thread.course_id as string | null) ?? null,
    courseTitle: course?.title ?? null,
    topicTitles: course ? parseJson<string[]>(course.topics_json, []) : [],
    question: input.content,
    history: history.results.reverse(),
    dailyLimit: settings.tutorDailyMessageLimit,
  })

  const assistantId = id()
  await req.db
    .prepare(
      `INSERT INTO tutor_messages (id, owner_sub, thread_id, role, content, mode, grounding, sources_json, provider, created_at) VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, ?, ?)`,
    )
    .bind(assistantId, owner, req.params.id, reply.content, thread.mode as string, reply.grounding, JSON.stringify(reply.sources), reply.provider, t + 1)
    .run()
  await req.db
    .prepare(`UPDATE tutor_threads SET updated_at = ?, title = CASE WHEN title = ? THEN ? ELSE title END WHERE owner_sub = ? AND id = ?`)
    .bind(t + 1, TUTOR_MODE_BY_ID.get(thread.mode as TutorMode)?.name ?? 'Tutor session', input.content.slice(0, 80), owner, req.params.id)
    .run()
  await recordUsage(req.db, owner, req.params.id, reply)
  await logActivity(req.db, owner, 'tutor_session', `Tutor session: ${input.content.slice(0, 80)}`, {
    courseId: (thread.course_id as string | null) ?? null,
    minutes: 2,
  })

  return privateJson(res, {
    userMessage: { id: userMessageId, role: 'user', content: input.content, mode: thread.mode, grounding: null, sources: [], provider: null, createdAt: t },
    assistantMessage: {
      id: assistantId,
      role: 'assistant',
      content: reply.content,
      mode: thread.mode,
      grounding: reply.grounding,
      sources: reply.sources,
      provider: reply.provider,
      createdAt: t + 1,
    },
    usage: { used: used + 1, limit: settings.tutorDailyMessageLimit, fallback: reply.fallback, model: reply.model },
  })
})

tutor.get('/memory', async (req, res) => privateJson(res, { items: await listMemory(req.db, req.account.sub) }))

tutor.delete('/memory/:id', async (req, res) => {
  const ok = await deleteMemory(req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Memory entry not found.')
  return privateJson(res, { ok: true })
})

tutor.delete('/memory', async (req, res) => {
  const domain = q(req, 'domain')
  if (domain && !isMemoryDomain(domain)) fail(422, 'Unknown memory domain.')
  await clearMemory(req.db, req.account.sub, domain as never)
  return privateJson(res, { ok: true })
})
