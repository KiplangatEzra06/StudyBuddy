import { Router } from 'express'
import { z } from 'zod'

import { body, fail, privateJson, q } from '../http'
import { createNote, deleteNote, getNote, listNotes, updateNote } from '../services/notes'
import { logActivity } from '../services/courses'

export const notes = Router()

const noteSchema = z.object({
  title: z.string().trim().min(1, 'Give the note a title.').max(140),
  body: z.string().max(200_000).default(''),
  courseId: z.string().nullish(),
  documentId: z.string().nullish(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
  pinned: z.boolean().optional(),
})

notes.get('/', async (req, res) => {
  return privateJson(res, {
    items: await listNotes(req.db, req.account.sub, {
      courseId: q(req, 'courseId'),
      documentId: q(req, 'documentId'),
      query: q(req, 'q'),
    }),
  })
})

notes.post('/', async (req, res) => {
  const owner = req.account.sub
  const input = await body(req, noteSchema)
  if (input.courseId) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  if (input.documentId) {
    const doc = await req.db.prepare(`SELECT id FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, input.documentId).first()
    if (!doc) fail(404, 'Document not found.')
  }
  const note = await createNote(req.db, owner, {
    title: input.title,
    body: input.body,
    courseId: input.courseId ?? null,
    documentId: input.documentId ?? null,
    tags: input.tags ?? [],
    pinned: input.pinned ?? false,
  })
  await logActivity(req.db, owner, 'note_created', `Wrote ${note.title}`, { courseId: note.courseId, minutes: 3 })
  return privateJson(res, { note }, 201)
})

notes.get('/:id', async (req, res) => {
  const note = await getNote(req.db, req.account.sub, req.params.id)
  if (!note) fail(404, 'Note not found.')
  return privateJson(res, { note })
})

notes.patch('/:id', async (req, res) => {
  const input = await body(req, noteSchema.partial())
  const note = await updateNote(req.db, req.account.sub, req.params.id, input)
  if (!note) fail(404, 'Note not found.')
  return privateJson(res, { note })
})

notes.delete('/:id', async (req, res) => {
  const ok = await deleteNote(req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Note not found.')
  return privateJson(res, { ok: true })
})
