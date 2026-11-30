import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'

import type { Env } from '../env'
import { body, fail, optionalStr, privateJson, q, rateLimit, str, tags } from '../http'
import { deleteDocument, getDocument, listDocuments, reprocessDocument, storeDocument, validateUpload } from '../services/documents'
import { logActivity, notify } from '../services/courses'

export const documents = Router()

// Files are buffered in memory: the extraction step needs the bytes and the
// stored object is written before the database row is finalised.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } })

documents.get('/', async (req, res) => {
  const items = await listDocuments(req.db, req.account.sub, {
    courseId: q(req, 'courseId'),
    query: q(req, 'q'),
    status: q(req, 'status'),
  })
  return privateJson(res, { items })
})

documents.post('/', upload.single('file'), async (req, res) => {
  const env = req.app.locals.env as Env
  const owner = req.account.sub
  rateLimit(`upload:${owner}`, 40, 60 * 60_000)
  if (!req.file) fail(400, 'Choose a file to upload.')
  const file = new File([new Uint8Array(req.file.buffer)], req.file.originalname, { type: req.file.mimetype })
  const validation = validateUpload(file.name, file.type, file.size)
  if (!validation.ok) fail(422, validation.reason ?? 'This file cannot be uploaded.')
  const courseId = optionalStr(typeof req.body.courseId === 'string' ? req.body.courseId : null, 64)
  if (courseId) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  const rawTags: unknown = req.body.tags
  const tagList = tags(typeof rawTags === 'string' ? rawTags.split(',').map((tag) => tag.trim()).filter(Boolean) : [])
  const title = str((typeof req.body.title === 'string' ? req.body.title : '') || file.name.replace(/\.[^.]+$/, ''), 120)
  if (!title) fail(422, 'Give the document a title.')
  const document = await storeDocument(env, req.db, owner, { file, title, courseId, tags: tagList })
  await logActivity(req.db, owner, 'document_uploaded', `Uploaded ${document.title}`, { courseId, minutes: 2 })
  if (document.status === 'unsupported') {
    await notify(req.db, owner, `${document.title} could not be read`, {
      body: document.statusMessage ?? 'No text could be extracted from this file.',
      href: `/materials/${document.id}`,
      kind: 'reminder',
    })
  }
  return privateJson(res, { document }, 201)
})

documents.get('/:id', async (req, res) => {
  const document = await getDocument(req.db, req.account.sub, req.params.id)
  if (!document) fail(404, 'Document not found.')
  return privateJson(res, { document })
})

documents.get('/:id/text', async (req, res) => {
  const row = await req.db
    .prepare(`SELECT title, text, status, status_message FROM documents WHERE owner_sub = ? AND id = ?`)
    .bind(req.account.sub, req.params.id)
    .first<{ title: string; text: string | null; status: string; status_message: string | null }>()
  if (!row) fail(404, 'Document not found.')
  return privateJson(res, { title: row.title, text: row.text ?? '', status: row.status, message: row.status_message })
})

documents.get('/:id/file', async (req, res) => {
  const env = req.app.locals.env as Env
  const row = await req.db
    .prepare(`SELECT r2_key, title, mime FROM documents WHERE owner_sub = ? AND id = ?`)
    .bind(req.account.sub, req.params.id)
    .first<{ r2_key: string; title: string; mime: string }>()
  if (!row) fail(404, 'Document not found.')
  if (!env.FILES) fail(503, 'File storage is not configured.')
  const filename = row.title.replace(/[^a-zA-Z0-9._ -]+/g, '_')
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`)
  res.type(row.mime || 'application/octet-stream')
  return res.sendFile(env.FILES.filename(row.r2_key), (error) => {
    if (error && !res.headersSent) res.status(404).json({ error: 'The stored file is missing.' })
  })
})

documents.patch('/:id', async (req, res) => {
  const owner = req.account.sub
  const input = await body(
    req,
    z.object({
      title: z.string().trim().min(1).max(120).optional(),
      courseId: z.string().nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
      aiProcessingAllowed: z.boolean().optional(),
    }),
  )
  const existing = await req.db.prepare(`SELECT * FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, req.params.id).first<Record<string, unknown>>()
  if (!existing) fail(404, 'Document not found.')
  if (input.courseId !== undefined && input.courseId !== null) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  await req.db.batch([
    req.db
      .prepare(`UPDATE documents SET title = ?, course_id = ?, tags_json = ?, ai_processing_allowed = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
      .bind(
        input.title ?? (existing.title as string),
        input.courseId === undefined ? (existing.course_id as string | null) : input.courseId,
        JSON.stringify(input.tags ?? (JSON.parse((existing.tags_json as string) || '[]') as string[])),
        input.aiProcessingAllowed === undefined ? Number(existing.ai_processing_allowed ?? 0) : input.aiProcessingAllowed ? 1 : 0,
        Date.now(),
        owner,
        req.params.id,
      ),
    req.db.prepare(`UPDATE document_chunks SET course_id = ? WHERE owner_sub = ? AND document_id = ?`).bind(
      input.courseId === undefined ? (existing.course_id as string | null) : input.courseId,
      owner,
      req.params.id,
    ),
  ])
  return privateJson(res, { document: await getDocument(req.db, owner, req.params.id) })
})

documents.post('/:id/reprocess', async (req, res) => {
  const env = req.app.locals.env as Env
  const owner = req.account.sub
  rateLimit(`reprocess:${owner}`, 10, 10 * 60_000)
  const document = await reprocessDocument(env, req.db, owner, req.params.id)
  if (!document) fail(404, 'Document not found or no stored file to reprocess.')
  return privateJson(res, { document })
})

documents.delete('/:id', async (req, res) => {
  const env = req.app.locals.env as Env
  const ok = await deleteDocument(env, req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Document not found.')
  return privateJson(res, { ok: true })
})
