import { Router } from 'express'
import { z } from 'zod'

import { body, fail, privateJson, q } from '../http'
import { createAssignment, deleteAssignment, listAssignments, updateAssignment } from '../services/assignments'
import { logActivity, notify } from '../services/courses'

export const assignments = Router()

const assignmentSchema = z.object({
  title: z.string().trim().min(1, 'Give the assignment a title.').max(140),
  details: z.string().trim().max(2000).nullish(),
  courseId: z.string().nullish(),
  dueAt: z.number().int().positive().nullish(),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
})

assignments.get('/', async (req, res) => privateJson(res, { items: await listAssignments(req.db, req.account.sub, q(req, 'courseId')) }))

assignments.post('/', async (req, res) => {
  const owner = req.account.sub
  const input = await body(req, assignmentSchema)
  if (input.courseId) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  const assignment = await createAssignment(req.db, owner, {
    title: input.title,
    details: input.details ?? null,
    courseId: input.courseId ?? null,
    dueAt: input.dueAt ?? null,
    priority: input.priority,
  })
  if (assignment.dueAt) {
    await notify(req.db, owner, `Deadline added: ${assignment.title}`, {
      body: new Date(assignment.dueAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }),
      href: '/assignments',
      kind: 'reminder',
    })
  }
  return privateJson(res, { assignment }, 201)
})

assignments.patch('/:id', async (req, res) => {
  const owner = req.account.sub
  const input = await body(
    req,
    z.object({
      title: z.string().trim().min(1).max(140).optional(),
      details: z.string().trim().max(2000).nullish(),
      courseId: z.string().nullish(),
      dueAt: z.number().int().positive().nullish(),
      priority: z.enum(['low', 'medium', 'high']).optional(),
      status: z.enum(['todo', 'in_progress', 'done']).optional(),
    }),
  )
  const assignment = await updateAssignment(req.db, owner, req.params.id, input)
  if (!assignment) fail(404, 'Assignment not found.')
  if (input.status === 'done') {
    await logActivity(req.db, owner, 'assignment_completed', `Completed ${assignment.title}`, { courseId: assignment.courseId, minutes: 10 })
  }
  return privateJson(res, { assignment })
})

assignments.delete('/:id', async (req, res) => {
  const ok = await deleteAssignment(req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Assignment not found.')
  return privateJson(res, { ok: true })
})
