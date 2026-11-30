import { Router } from 'express'
import { z } from 'zod'

import { body, fail, privateJson, q, rateLimit } from '../http'
import { analyseCourse, createExamFromDocument, deleteExam, getExamQuestions, listExams, verifyExam } from '../services/exams'
import { logActivity } from '../services/courses'

export const exams = Router()

exams.get('/', async (req, res) => privateJson(res, { items: await listExams(req.db, req.account.sub, q(req, 'courseId')) }))

exams.get('/analysis', async (req, res) => {
  const courseId = q(req, 'courseId')
  if (!courseId) fail(422, 'Choose a course to analyse.')
  return privateJson(res, await analyseCourse(req.db, req.account.sub, courseId))
})

exams.post('/', async (req, res) => {
  const owner = req.account.sub
  rateLimit(`exam:${owner}`, 20, 60 * 60_000)
  const input = await body(
    req,
    z.object({
      courseId: z.string().min(1),
      documentId: z.string().min(1),
      title: z.string().trim().min(1, 'Give the paper a title.').max(140),
      year: z.number().int().min(1990).max(2100).nullish(),
    }),
  )
  const result = await createExamFromDocument(req.db, owner, {
    courseId: input.courseId,
    documentId: input.documentId,
    title: input.title,
    year: input.year ?? null,
  })
  await logActivity(req.db, owner, 'exam_analyzed', `Analysed ${result.paper.title}`, { courseId: input.courseId, minutes: 4 })
  return privateJson(res, { ...result }, 201)
})

exams.get('/:id', async (req, res) => {
  const owner = req.account.sub
  const papers = await listExams(req.db, owner)
  const paper = papers.find((item) => item.id === req.params.id)
  if (!paper) fail(404, 'Paper not found.')
  return privateJson(res, { paper, questions: await getExamQuestions(req.db, owner, req.params.id) })
})

exams.post('/:id/verify', async (req, res) => {
  const input = await body(req, z.object({ verified: z.boolean() }))
  const paper = await verifyExam(req.db, req.account.sub, req.params.id, input.verified)
  if (!paper) fail(404, 'Paper not found.')
  return privateJson(res, { paper })
})

exams.delete('/:id', async (req, res) => {
  const ok = await deleteExam(req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Paper not found.')
  return privateJson(res, { ok: true })
})
