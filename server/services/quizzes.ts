import { id, now, parseJson } from '../db'
import type { Attempt, AttemptQuestion, QuestionKind, QuizDetail, QuizQuestion, QuizResult, QuizSummary } from '../../src/shared/types'
import { notify } from './courses'

type Row = Record<string, unknown>

export interface QuestionInput {
  kind: QuestionKind
  prompt: string
  options: string[]
  answer: string
  explanation: string | null
  topic: string | null
  points: number
}

export const QUESTION_KINDS = new Set<QuestionKind>(['mcq', 'true_false', 'short_answer'])

const QUIZ_SELECT = `
  SELECT q.*, c.title AS course_title, c.color AS course_color,
    (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS question_count,
    (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.finished_at IS NOT NULL) AS attempts,
    (SELECT MAX((a.score * 100.0) / NULLIF(a.max_score, 0)) FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.finished_at IS NOT NULL) AS best_score,
    (SELECT MAX(a.started_at) FROM quiz_attempts a WHERE a.quiz_id = q.id) AS last_attempt_at
  FROM quizzes q LEFT JOIN courses c ON c.id = q.course_id`

export function mapQuiz(r: Row): QuizSummary {
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    courseColor: (r.course_color as string | null) ?? null,
    title: r.title as string,
    description: (r.description as string | null) ?? null,
    questionCount: Number(r.question_count ?? 0),
    timeLimitSec: r.time_limit_sec === null || r.time_limit_sec === undefined ? null : Number(r.time_limit_sec),
    attempts: Number(r.attempts ?? 0),
    bestScore: r.best_score === null || r.best_score === undefined ? null : Math.round(Number(r.best_score)),
    lastAttemptAt: r.last_attempt_at === null || r.last_attempt_at === undefined ? null : Number(r.last_attempt_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export function mapQuestion(r: Row, includeAnswer: boolean): QuizQuestion {
  const base: QuizQuestion = {
    id: r.id as string,
    quizId: r.quiz_id as string,
    kind: r.kind as QuestionKind,
    prompt: r.prompt as string,
    options: parseJson<string[]>(r.options_json, []),
    explanation: (r.explanation as string | null) ?? null,
    topic: (r.topic as string | null) ?? null,
    points: Number(r.points ?? 1),
    position: Number(r.position ?? 0),
  }
  if (includeAnswer) base.answer = r.answer as string
  return base
}

export async function listQuizzes(db: D1Database, owner: string, courseId?: string | null): Promise<QuizSummary[]> {
  const rows = await db
    .prepare(`${QUIZ_SELECT} WHERE q.owner_sub = ? ${courseId ? 'AND q.course_id = ?' : ''} ORDER BY q.updated_at DESC`)
    .bind(...(courseId ? [owner, courseId] : [owner]))
    .all<Row>()
  return rows.results.map(mapQuiz)
}

export async function getQuiz(db: D1Database, owner: string, quizId: string): Promise<(QuizDetail & { timeLimitSec: number | null }) | null> {
  const row = await db.prepare(`${QUIZ_SELECT} WHERE q.owner_sub = ? AND q.id = ?`).bind(owner, quizId).first<Row>()
  if (!row) return null
  const questions = await db
    .prepare(`SELECT * FROM quiz_questions WHERE owner_sub = ? AND quiz_id = ? ORDER BY position ASC`)
    .bind(owner, quizId)
    .all<Row>()
  const topics = await topicStats(db, owner, quizId)
  return { ...mapQuiz(row), questions: questions.results.map((q) => mapQuestion(q, true)), topics }
}

async function topicStats(db: D1Database, owner: string, quizId: string): Promise<QuizDetail['topics']> {
  const rows = await db
    .prepare(
      `SELECT COALESCE(qq.topic, 'Unclassified') AS topic,
        COUNT(*) AS questions,
        SUM(CASE WHEN qa.correct = 1 THEN 1 ELSE 0 END) AS correct,
        COUNT(qa.id) AS answered
       FROM quiz_questions qq
       LEFT JOIN quiz_answers qa ON qa.question_id = qq.id AND qa.owner_sub = qq.owner_sub
       WHERE qq.owner_sub = ? AND qq.quiz_id = ?
       GROUP BY COALESCE(qq.topic, 'Unclassified') ORDER BY questions DESC`,
    )
    .bind(owner, quizId)
    .all<{ topic: string; questions: number; correct: number; answered: number }>()
  return rows.results.map((r) => ({ topic: r.topic, questions: Number(r.questions), correct: Number(r.correct ?? 0), answered: Number(r.answered ?? 0) }))
}

export async function createQuiz(
  db: D1Database,
  owner: string,
  input: { title: string; description: string | null; courseId: string | null; timeLimitSec: number | null; questions: QuestionInput[] },
): Promise<QuizDetail> {
  const quizId = id()
  const t = now()
  const statements = [
    db
      .prepare(
        `INSERT INTO quizzes (id, owner_sub, course_id, title, description, time_limit_sec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(quizId, owner, input.courseId, input.title, input.description, input.timeLimitSec, t, t),
    ...input.questions.map((q, i) =>
      db
        .prepare(
          `INSERT INTO quiz_questions (id, owner_sub, quiz_id, kind, prompt, options_json, answer, explanation, topic, points, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id(),
          owner,
          quizId,
          q.kind,
          q.prompt,
          JSON.stringify(normaliseOptions(q.kind, q.options)),
          normaliseAnswer(q.kind, q.answer, q.options),
          q.explanation,
          q.topic,
          q.points,
          i,
        ),
    ),
  ]
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  return (await getQuiz(db, owner, quizId)) as QuizDetail
}

export async function updateQuiz(
  db: D1Database,
  owner: string,
  quizId: string,
  patch: { title?: string; description?: string | null; courseId?: string | null; timeLimitSec?: number | null },
): Promise<QuizDetail | null> {
  const existing = await db.prepare(`SELECT * FROM quizzes WHERE owner_sub = ? AND id = ?`).bind(owner, quizId).first<Row>()
  if (!existing) return null
  await db
    .prepare(`UPDATE quizzes SET title = ?, description = ?, course_id = ?, time_limit_sec = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      patch.title ?? (existing.title as string),
      patch.description === undefined ? (existing.description as string | null) : patch.description,
      patch.courseId === undefined ? (existing.course_id as string | null) : patch.courseId,
      patch.timeLimitSec === undefined ? (existing.time_limit_sec as number | null) : patch.timeLimitSec,
      now(),
      owner,
      quizId,
    )
    .run()
  return getQuiz(db, owner, quizId)
}

export async function replaceQuestions(db: D1Database, owner: string, quizId: string, questions: QuestionInput[]): Promise<QuizDetail | null> {
  const owned = await db.prepare(`SELECT id FROM quizzes WHERE owner_sub = ? AND id = ?`).bind(owner, quizId).first()
  if (!owned) return null
  const t = now()
  await db.batch([
    db.prepare(`DELETE FROM quiz_questions WHERE owner_sub = ? AND quiz_id = ?`).bind(owner, quizId),
    db.prepare(`UPDATE quizzes SET updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(t, owner, quizId),
    ...questions.map((q, i) =>
      db
        .prepare(
          `INSERT INTO quiz_questions (id, owner_sub, quiz_id, kind, prompt, options_json, answer, explanation, topic, points, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id(),
          owner,
          quizId,
          q.kind,
          q.prompt,
          JSON.stringify(normaliseOptions(q.kind, q.options)),
          normaliseAnswer(q.kind, q.answer, q.options),
          q.explanation,
          q.topic,
          q.points,
          i,
        ),
    ),
  ])
  return getQuiz(db, owner, quizId)
}

export async function deleteQuiz(db: D1Database, owner: string, quizId: string): Promise<boolean> {
  const owned = await db.prepare(`SELECT id FROM quizzes WHERE owner_sub = ? AND id = ?`).bind(owner, quizId).first()
  if (!owned) return false
  const attempts = await db.prepare(`SELECT id FROM quiz_attempts WHERE owner_sub = ? AND quiz_id = ?`).bind(owner, quizId).all<{ id: string }>()
  await db.batch([
    ...attempts.results.map((a) => db.prepare(`DELETE FROM quiz_answers WHERE owner_sub = ? AND attempt_id = ?`).bind(owner, a.id)),
    db.prepare(`DELETE FROM quiz_attempts WHERE owner_sub = ? AND quiz_id = ?`).bind(owner, quizId),
    db.prepare(`DELETE FROM quiz_questions WHERE owner_sub = ? AND quiz_id = ?`).bind(owner, quizId),
    db.prepare(`DELETE FROM quizzes WHERE owner_sub = ? AND id = ?`).bind(owner, quizId),
  ])
  return true
}

function normaliseOptions(kind: QuestionKind, options: string[]): string[] {
  if (kind === 'true_false') return ['True', 'False']
  if (kind === 'short_answer') return []
  return options.map((o) => o.trim()).filter(Boolean).slice(0, 6)
}

function normaliseAnswer(kind: QuestionKind, answer: string, options: string[]): string {
  if (kind === 'true_false') return answer.trim().toLowerCase() === 'true' ? 'True' : 'False'
  if (kind === 'mcq') {
    const cleaned = answer.trim()
    const index = options.findIndex((o) => o.trim().toLowerCase() === cleaned.toLowerCase())
    return index >= 0 ? options[index].trim() : cleaned
  }
  return answer.trim()
}

// --- attempts --------------------------------------------------------------

export async function startAttempt(db: D1Database, owner: string, quizId: string): Promise<Attempt | null> {
  const quiz = await getQuiz(db, owner, quizId)
  if (!quiz) return null
  if (quiz.questions.length === 0) throw Object.assign(new Error('This quiz has no questions yet.'), { status: 409 })
  const attemptId = id()
  const t = now()
  const maxScore = quiz.questions.reduce((sum, q) => sum + q.points, 0)
  await db
    .prepare(
      `INSERT INTO quiz_attempts (id, owner_sub, quiz_id, course_id, started_at, finished_at, score, max_score, duration_ms, timed, needs_review)
       VALUES (?, ?, ?, ?, ?, NULL, 0, ?, 0, ?, 0)`,
    )
    .bind(attemptId, owner, quizId, quiz.courseId, t, maxScore, quiz.timeLimitSec ? 1 : 0)
    .run()
  const questions: AttemptQuestion[] = quiz.questions.map((q) => ({
    id: q.id,
    kind: q.kind,
    prompt: q.prompt,
    options: q.options,
    points: q.points,
    topic: q.topic,
  }))
  return {
    id: attemptId,
    quizId,
    quizTitle: quiz.title,
    startedAt: t,
    finishedAt: null,
    score: 0,
    maxScore,
    durationMs: 0,
    questions,
    answers: [],
  }
}

const canonical = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

/** Auto-evaluates objective questions; short answers stay for review. */
export async function submitAttempt(
  db: D1Database,
  owner: string,
  attemptId: string,
  responses: { questionId: string; response: string }[],
  durationMs: number,
): Promise<QuizResult | null> {
  const attempt = await db.prepare(`SELECT * FROM quiz_attempts WHERE owner_sub = ? AND id = ?`).bind(owner, attemptId).first<Row>()
  if (!attempt) return null
  if (attempt.finished_at) throw Object.assign(new Error('This attempt was already submitted.'), { status: 409 })
  const questions = await db
    .prepare(`SELECT * FROM quiz_questions WHERE owner_sub = ? AND quiz_id = ? ORDER BY position`)
    .bind(owner, attempt.quiz_id as string)
    .all<Row>()
  const t = now()
  let score = 0
  let needsReview = 0
  const statements: D1PreparedStatement[] = []
  for (const question of questions.results) {
    const response = responses.find((r) => r.questionId === question.id)?.response ?? ''
    const kind = question.kind as QuestionKind
    let correct: number | null
    let awarded: number | null
    let feedback: string | null = null
    if (kind === 'short_answer') {
      correct = null
      awarded = null
      needsReview++
      feedback = response.trim() ? 'Waiting for review.' : 'No answer given.'
    } else {
      const isCorrect = canonical(response) === canonical(question.answer as string)
      correct = isCorrect ? 1 : 0
      awarded = isCorrect ? Number(question.points ?? 1) : 0
      score += awarded
      feedback = isCorrect ? 'Correct.' : 'Not quite — see the correct answer.'
    }
    statements.push(
      db
        .prepare(
          `INSERT INTO quiz_answers (id, owner_sub, attempt_id, question_id, topic, response, awarded, correct, feedback, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id(), owner, attemptId, question.id as string, (question.topic as string | null) ?? null, response.slice(0, 4000), awarded, correct, feedback, t),
    )
  }
  statements.push(
    db
      .prepare(`UPDATE quiz_attempts SET finished_at = ?, score = ?, duration_ms = ?, needs_review = ? WHERE owner_sub = ? AND id = ?`)
      .bind(t, score, Math.min(86_400_000, Math.max(0, Math.round(durationMs))), needsReview, owner, attemptId),
  )
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  const result = await getAttemptResult(db, owner, attemptId)
  if (!result) return null
  if (needsReview > 0) {
    await notify(db, owner, 'Quiz ready for review', {
      body: `${needsReview} short answer${needsReview === 1 ? '' : 's'} need grading before the score is final.`,
      href: `/quizzes`,
    })
  }
  return result
}

export async function gradeAnswer(
  db: D1Database,
  owner: string,
  attemptId: string,
  answerId: string,
  input: { awarded: number; feedback: string | null },
): Promise<QuizResult | null> {
  const attempt = await db.prepare(`SELECT quiz_id FROM quiz_attempts WHERE owner_sub = ? AND id = ?`).bind(owner, attemptId).first<{ quiz_id: string }>()
  if (!attempt) return null
  const answer = await db
    .prepare(`SELECT qa.id, qa.question_id, qq.points FROM quiz_answers qa JOIN quiz_questions qq ON qq.id = qa.question_id WHERE qa.owner_sub = ? AND qa.attempt_id = ? AND qa.id = ?`)
    .bind(owner, attemptId, answerId)
    .first<{ id: string; question_id: string; points: number }>()
  if (!answer) return null
  const awarded = Math.max(0, Math.min(Number(answer.points ?? 1), input.awarded))
  await db
    .prepare(`UPDATE quiz_answers SET awarded = ?, correct = ?, feedback = ? WHERE owner_sub = ? AND attempt_id = ? AND id = ?`)
    .bind(awarded, awarded >= Number(answer.points ?? 1) ? 1 : awarded > 0 ? 1 : 0, input.feedback, owner, attemptId, answerId)
    .run()
  const totals = await db
    .prepare(`SELECT COALESCE(SUM(awarded), 0) AS score, SUM(CASE WHEN awarded IS NULL THEN 1 ELSE 0 END) AS pending FROM quiz_answers WHERE owner_sub = ? AND attempt_id = ?`)
    .bind(owner, attemptId)
    .first<{ score: number; pending: number }>()
  await db
    .prepare(`UPDATE quiz_attempts SET score = ?, needs_review = ? WHERE owner_sub = ? AND id = ?`)
    .bind(Number(totals?.score ?? 0), Number(totals?.pending ?? 0), owner, attemptId)
    .run()
  return getAttemptResult(db, owner, attemptId)
}

export async function getAttempt(db: D1Database, owner: string, attemptId: string): Promise<Attempt | null> {
  const attempt = await db.prepare(`SELECT * FROM quiz_attempts WHERE owner_sub = ? AND id = ?`).bind(owner, attemptId).first<Row>()
  if (!attempt) return null
  const [quiz, questions, answers] = await db.batch([
    db.prepare(`SELECT title FROM quizzes WHERE owner_sub = ? AND id = ?`).bind(owner, attempt.quiz_id as string),
    db.prepare(`SELECT * FROM quiz_questions WHERE owner_sub = ? AND quiz_id = ? ORDER BY position`).bind(owner, attempt.quiz_id as string),
    db.prepare(`SELECT * FROM quiz_answers WHERE owner_sub = ? AND attempt_id = ?`).bind(owner, attemptId),
  ])
  const answerByQuestion = new Map((answers.results as Row[]).map((a) => [a.question_id as string, a]))
  return {
    id: attempt.id as string,
    quizId: attempt.quiz_id as string,
    quizTitle: (quiz.results[0] as { title: string } | undefined)?.title ?? 'Quiz',
    startedAt: Number(attempt.started_at),
    finishedAt: attempt.finished_at ? Number(attempt.finished_at) : null,
    score: Number(attempt.score ?? 0),
    maxScore: Number(attempt.max_score ?? 0),
    durationMs: Number(attempt.duration_ms ?? 0),
    questions: (questions.results as Row[]).map((q) => ({
      id: q.id as string,
      kind: q.kind as QuestionKind,
      prompt: q.prompt as string,
      options: parseJson<string[]>(q.options_json, []),
      points: Number(q.points ?? 1),
      topic: (q.topic as string | null) ?? null,
    })),
    answers: (questions.results as Row[]).map((q) => {
      const a = answerByQuestion.get(q.id as string)
      return {
        id: (a?.id as string | undefined) ?? null,
        questionId: q.id as string,
        response: (a?.response as string) ?? '',
        awarded: a?.awarded === null || a?.awarded === undefined ? null : Number(a.awarded),
        correct: a?.correct === null || a?.correct === undefined ? null : a.correct === 1,
        feedback: (a?.feedback as string | null) ?? null,
        explanation: (q.explanation as string | null) ?? null,
        answer: attempt.finished_at ? (q.answer as string) : null,
      }
    }),
  }
}

export async function getAttemptResult(db: D1Database, owner: string, attemptId: string): Promise<QuizResult | null> {
  const attempt = await getAttempt(db, owner, attemptId)
  if (!attempt) return null
  const answered = attempt.answers
  const correctCount = answered.filter((a) => a.correct === true).length
  const needsReview = answered.filter((a) => a.correct === null && a.response.trim()).length
  const topics = await db
    .prepare(
      `SELECT COALESCE(qq.topic, 'Unclassified') AS topic, COUNT(*) AS questions,
        SUM(CASE WHEN qa.correct = 1 THEN 1 ELSE 0 END) AS correct, COUNT(qa.id) AS answered
       FROM quiz_questions qq LEFT JOIN quiz_answers qa ON qa.question_id = qq.id AND qa.attempt_id = ?
       WHERE qq.owner_sub = ? AND qq.quiz_id = ? GROUP BY COALESCE(qq.topic, 'Unclassified')`,
    )
    .bind(attemptId, owner, attempt.quizId)
    .all<{ topic: string; questions: number; correct: number; answered: number }>()
  return {
    attemptId,
    quizId: attempt.quizId,
    score: attempt.score,
    maxScore: attempt.maxScore,
    percent: attempt.maxScore ? Math.round((attempt.score / attempt.maxScore) * 100) : 0,
    correctCount,
    total: attempt.questions.length,
    needsReview,
    topics: topics.results.map((t) => ({ topic: t.topic, questions: Number(t.questions), correct: Number(t.correct ?? 0), answered: Number(t.answered ?? 0) })),
  }
}

export async function attemptHistory(db: D1Database, owner: string, limit = 20): Promise<{ id: string; quizId: string; quizTitle: string; percent: number; finishedAt: number | null; needsReview: number }[]> {
  const rows = await db
    .prepare(
      `SELECT a.id, a.quiz_id, q.title AS quiz_title, a.score, a.max_score, a.finished_at, a.needs_review
       FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id
       WHERE a.owner_sub = ? ORDER BY a.started_at DESC LIMIT ?`,
    )
    .bind(owner, limit)
    .all<Row>()
  return rows.results.map((r) => ({
    id: r.id as string,
    quizId: r.quiz_id as string,
    quizTitle: r.quiz_title as string,
    percent: Number(r.max_score) ? Math.round((Number(r.score) / Number(r.max_score)) * 100) : 0,
    finishedAt: r.finished_at ? Number(r.finished_at) : null,
    needsReview: Number(r.needs_review ?? 0),
  }))
}

export async function topicPerformance(db: D1Database, owner: string, courseId?: string | null): Promise<{ topic: string; courseId: string | null; courseTitle: string | null; answered: number; correct: number; accuracy: number }[]> {
  const rows = await db
    .prepare(
      `SELECT COALESCE(qq.topic, 'Unclassified') AS topic, q.course_id, c.title AS course_title,
        COUNT(qa.id) AS answered, SUM(CASE WHEN qa.correct = 1 THEN 1 ELSE 0 END) AS correct
       FROM quiz_answers qa
       JOIN quiz_questions qq ON qq.id = qa.question_id
       JOIN quiz_questions qq2 ON qq2.id = qa.question_id
       JOIN quizzes q ON q.id = qq2.quiz_id
       LEFT JOIN courses c ON c.id = q.course_id
       WHERE qa.owner_sub = ? AND qa.correct IS NOT NULL ${courseId ? 'AND q.course_id = ?' : ''}
       GROUP BY COALESCE(qq.topic, 'Unclassified'), q.course_id, c.title ORDER BY answered DESC LIMIT 40`,
    )
    .bind(...(courseId ? [owner, courseId] : [owner]))
    .all<Row>()
  return rows.results.map((r) => {
    const answered = Number(r.answered ?? 0)
    const correct = Number(r.correct ?? 0)
    return {
      topic: r.topic as string,
      courseId: (r.course_id as string | null) ?? null,
      courseTitle: (r.course_title as string | null) ?? null,
      answered,
      correct,
      accuracy: answered ? Math.round((correct / answered) * 100) : 0,
    }
  })
}

/** Feeds the Tutor's concept-mastery memory from observed performance. */
export async function weakTopicsForCourse(db: D1Database, owner: string, courseId: string | null, limit = 5): Promise<{ topic: string; accuracy: number; answered: number }[]> {
  const stats = await topicPerformance(db, owner, courseId)
  return stats
    .filter((t) => t.topic !== 'Unclassified' && t.answered >= 2)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, limit)
    .map((t) => ({ topic: t.topic, accuracy: t.accuracy, answered: t.answered }))
}
