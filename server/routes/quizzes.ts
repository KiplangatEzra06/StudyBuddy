import { Router } from 'express'
import { z } from 'zod'

import { body, fail, privateJson, q, rateLimit } from '../http'
import {
  attemptHistory,
  createQuiz,
  deleteQuiz,
  getAttempt,
  getAttemptResult,
  getQuiz,
  gradeAnswer,
  listQuizzes,
  replaceQuestions,
  startAttempt,
  submitAttempt,
  updateQuiz,
} from '../services/quizzes'
import { logActivity, notify } from '../services/courses'

export const quizzes = Router()

const questionSchema = z
  .object({
    kind: z.enum(['mcq', 'true_false', 'short_answer']),
    prompt: z.string().trim().min(3, 'A question needs a prompt.').max(1000),
    options: z.array(z.string().trim().max(300)).max(6).default([]),
    answer: z.string().trim().min(1, 'Every question needs an answer key.').max(600),
    explanation: z.string().trim().max(1000).nullish(),
    topic: z.string().trim().max(60).nullish(),
    points: z.number().int().min(1).max(20).default(1),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'mcq') {
      const options = value.options.filter(Boolean)
      if (options.length < 2) ctx.addIssue({ code: 'custom', message: 'Multiple choice needs at least two options.', path: ['options'] })
      if (!options.some((option) => option.toLowerCase() === value.answer.toLowerCase())) {
        ctx.addIssue({ code: 'custom', message: 'The answer must match one of the options.', path: ['answer'] })
      }
    }
  })

const quizSchema = z.object({
  title: z.string().trim().min(1, 'Give the quiz a title.').max(120),
  description: z.string().trim().max(500).nullish(),
  courseId: z.string().nullish(),
  timeLimitSec: z.number().int().min(30).max(10_800).nullish(),
  questions: z.array(questionSchema).max(100).optional(),
})

quizzes.get('/', async (req, res) => privateJson(res, { items: await listQuizzes(req.db, req.account.sub, q(req, 'courseId')) }))

quizzes.post('/', async (req, res) => {
  const owner = req.account.sub
  const input = await body(req, quizSchema)
  if (input.courseId) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  const quiz = await createQuiz(req.db, owner, {
    title: input.title,
    description: input.description ?? null,
    courseId: input.courseId ?? null,
    timeLimitSec: input.timeLimitSec ?? null,
    questions: (input.questions ?? []).map((question) => ({
      kind: question.kind,
      prompt: question.prompt,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation ?? null,
      topic: question.topic ?? null,
      points: question.points,
    })),
  })
  return privateJson(res, { quiz }, 201)
})

// Attempt routes are declared before '/:id' so static segments always win.
quizzes.get('/attempts/:id', async (req, res) => {
  const attempt = await getAttempt(req.db, req.account.sub, req.params.id)
  if (!attempt) fail(404, 'Attempt not found.')
  return privateJson(res, { attempt })
})

quizzes.get('/attempts/:id/result', async (req, res) => {
  const result = await getAttemptResult(req.db, req.account.sub, req.params.id)
  if (!result) fail(404, 'Attempt not found.')
  return privateJson(res, { result, attempt: await getAttempt(req.db, req.account.sub, req.params.id) })
})

quizzes.post('/attempts/:id/submit', async (req, res) => {
  const owner = req.account.sub
  const input = await body(
    req,
    z.object({
      answers: z.array(z.object({ questionId: z.string().min(1), response: z.string().max(4000) })).max(200),
      durationMs: z.number().int().min(0).max(86_400_000).default(0),
    }),
  )
  const result = await submitAttempt(req.db, owner, req.params.id, input.answers, input.durationMs)
  if (!result) fail(404, 'Attempt not found.')
  await logActivity(req.db, owner, 'quiz_completed', `Scored ${result.percent}% on a quiz`, {
    minutes: Math.max(1, Math.round(input.durationMs / 60_000)),
  })
  if (result.needsReview === 0) {
    await notify(req.db, owner, `Quiz finished: ${result.percent}%`, { body: `${result.correctCount} of ${result.total} correct.`, href: '/quizzes' })
  }
  return privateJson(res, { result })
})

quizzes.patch('/attempts/:id/answers/:answerId', async (req, res) => {
  const input = await body(req, z.object({ awarded: z.number().min(0).max(20), feedback: z.string().trim().max(600).nullish() }))
  const result = await gradeAnswer(req.db, req.account.sub, req.params.id, req.params.answerId, {
    awarded: input.awarded,
    feedback: input.feedback ?? null,
  })
  if (!result) fail(404, 'Attempt or answer not found.')
  return privateJson(res, { result, attempt: await getAttempt(req.db, req.account.sub, req.params.id) })
})

quizzes.get('/history', async (req, res) => privateJson(res, { items: await attemptHistory(req.db, req.account.sub) }))

quizzes.get('/:id', async (req, res) => {
  const quiz = await getQuiz(req.db, req.account.sub, req.params.id)
  if (!quiz) fail(404, 'Quiz not found.')
  return privateJson(res, { quiz })
})

quizzes.patch('/:id', async (req, res) => {
  const input = await body(req, z.object({ title: z.string().trim().min(1).max(120).optional(), description: z.string().trim().max(500).nullish(), courseId: z.string().nullish(), timeLimitSec: z.number().int().min(30).max(10_800).nullish() }))
  const quiz = await updateQuiz(req.db, req.account.sub, req.params.id, input)
  if (!quiz) fail(404, 'Quiz not found.')
  return privateJson(res, { quiz })
})

quizzes.put('/:id/questions', async (req, res) => {
  const input = await body(req, z.object({ questions: z.array(questionSchema).max(100) }))
  const quiz = await replaceQuestions(
    req.db,
    req.account.sub,
    req.params.id,
    input.questions.map((question) => ({
      kind: question.kind,
      prompt: question.prompt,
      options: question.options,
      answer: question.answer,
      explanation: question.explanation ?? null,
      topic: question.topic ?? null,
      points: question.points,
    })),
  )
  if (!quiz) fail(404, 'Quiz not found.')
  return privateJson(res, { quiz })
})

quizzes.delete('/:id', async (req, res) => {
  const ok = await deleteQuiz(req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Quiz not found.')
  return privateJson(res, { ok: true })
})

quizzes.post('/:id/attempts', async (req, res) => {
  rateLimit(`attempt:${req.account.sub}`, 30, 10 * 60_000)
  const attempt = await startAttempt(req.db, req.account.sub, req.params.id)
  if (!attempt) fail(404, 'Quiz not found.')
  return privateJson(res, { attempt }, 201)
})
