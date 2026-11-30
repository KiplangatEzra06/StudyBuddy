import { Router } from 'express'
import { z } from 'zod'

import { body, fail, privateJson, q } from '../http'
import { createCourse, detachCourse, getCourseRow, listCourses, logActivity, mapCourse, updateCourse } from '../services/courses'

export const courses = Router()

const courseSchema = z.object({
  title: z.string().trim().min(1, 'Give the course a title.').max(90),
  code: z.string().trim().max(20).nullish(),
  term: z.string().trim().max(40).nullish(),
  instructor: z.string().trim().max(80).nullish(),
  description: z.string().trim().max(600).nullish(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  topics: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
})

courses.get('/', async (req, res) => {
  const includeArchived = q(req, 'archived') === '1'
  return privateJson(res, { items: await listCourses(req.db, req.account.sub, includeArchived) })
})

courses.post('/', async (req, res) => {
  const input = await body(req, courseSchema)
  const course = await createCourse(req.db, req.account.sub, input)
  await logActivity(req.db, req.account.sub, 'note_created', `Created course ${course.title}`, { courseId: course.id, minutes: 1 })
  return privateJson(res, { course }, 201)
})

courses.get('/:id', async (req, res) => {
  const row = await getCourseRow(req.db, req.account.sub, req.params.id)
  if (!row) fail(404, 'Course not found.')
  return privateJson(res, { course: mapCourse(row) })
})

courses.patch('/:id', async (req, res) => {
  const patch = await body(req, courseSchema.partial().extend({ archived: z.boolean().optional() }))
  const course = await updateCourse(req.db, req.account.sub, req.params.id, patch)
  return privateJson(res, { course })
})

courses.delete('/:id', async (req, res) => {
  const existing = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(req.account.sub, req.params.id).first()
  if (!existing) fail(404, 'Course not found.')
  // Materials are detached rather than destroyed: deleting a course must never
  // silently delete a student's work.
  await detachCourse(req.db, req.account.sub, req.params.id)
  return privateJson(res, { ok: true })
})
