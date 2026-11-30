// Examination papers: ingestion from an owned document, deterministic question
// extraction, topic classification against the course's topic list, and
// descriptive analysis. Prediction itself lives in prediction.ts.

import { id, now } from '../db'
import type { ExamAnalysis, ExamPaper, ExamQuestion } from '../../src/shared/types'
import { buildPredictions, type PredictionPaper, type PredictedTopicStat } from './prediction'

type Row = Record<string, unknown>

export interface ExtractedQuestion {
  text: string
  marks: number | null
  kind: ExamQuestion['kind']
}

const QUESTION_START = /^\s*(?:question\s*)?(\d{1,3})\s*[.)\]:-]\s+/i
const MARKS = /(?:\(|\[)?\s*(\d{1,3})\s*(?:marks?|mks|pts|points?)\s*(?:\)|\])?/i

/**
 * Heuristic extraction of numbered questions from a past paper. It works on
 * text that was genuinely extracted from the file; scanned papers never reach
 * this function because they are recorded as unsupported at ingestion.
 */
export function extractQuestions(text: string): ExtractedQuestion[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let lastNumber = 0
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      if (current.length) current.push('')
      continue
    }
    const match = line.match(QUESTION_START)
    if (match) {
      const number = Number(match[1])
      // A repeated number is a sub-part ("1 (a)") rather than a new question.
      if (number === lastNumber) {
        current.push(line.replace(QUESTION_START, ''))
        continue
      }
      if (current.length) blocks.push(current.join('\n').trim())
      current = [line.replace(QUESTION_START, '')]
      lastNumber = number
      continue
    }
    if (/^(section\s+[a-z]|part\s+[a-z]|instructions?|answer (all|any))/i.test(line)) continue
    if (current.length) current.push(line)
  }
  if (current.length) blocks.push(current.join('\n').trim())

  return blocks
    .map((block) => {
      const marksMatch = block.match(MARKS)
      const marks = marksMatch ? Number(marksMatch[1]) : null
      const clean = block.replace(/\s+/g, ' ').trim()
      let kind: ExtractedQuestion['kind'] = 'unknown'
      if (/\b[A-D][).]\s+\S/.test(clean)) kind = 'mcq'
      else if (/\b\([a-h]\)\s/.test(clean)) kind = 'structured'
      else if (/^(explain|discuss|evaluate|critically|analyse|analyze|compare|justify|assess|examine)\b/i.test(clean)) kind = 'essay'
      else if (/^(define|state|list|name|give|identify|outline|describe briefly|write short notes)\b/i.test(clean)) kind = 'short'
      else if (clean.length > 240) kind = 'structured'
      return { text: clean.slice(0, 1200), marks, kind }
    })
    .filter((question) => question.text.length >= 18 && /[a-z]{3}/i.test(question.text))
    .slice(0, 220)
}

export function classifyTopic(question: string, topics: string[]): string | null {
  if (topics.length === 0) return null
  const haystack = question.toLowerCase()
  let best: { topic: string; score: number } | null = null
  for (const topic of topics) {
    const words = topic
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2)
    if (words.length === 0) continue
    let hits = 0
    for (const word of words) {
      // Loose stem match so "photosynthesis" also matches "photosynthetic".
      if (haystack.includes(word.slice(0, Math.max(4, word.length - 2)))) hits++
    }
    const score = hits / words.length
    if (score >= 0.5 && (!best || score > best.score)) best = { topic, score }
  }
  return best?.topic ?? null
}

const PAPER_SELECT = `
  SELECT e.*, c.title AS course_title, d.title AS document_title,
    (SELECT COUNT(*) FROM exam_questions q WHERE q.exam_id = e.id) AS question_count
  FROM exam_papers e
  LEFT JOIN courses c ON c.id = e.course_id
  LEFT JOIN documents d ON d.id = e.document_id`

function mapPaper(r: Row, topics: ExamPaper['topics'] = []): ExamPaper {
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    documentId: (r.document_id as string | null) ?? null,
    documentTitle: (r.document_title as string | null) ?? null,
    title: r.title as string,
    year: r.year === null || r.year === undefined ? null : Number(r.year),
    verified: r.verified === 1,
    verifiedAt: r.verified_at === null || r.verified_at === undefined ? null : Number(r.verified_at),
    questionCount: Number(r.question_count ?? 0),
    topics,
    createdAt: Number(r.created_at),
  }
}

export async function listExams(db: D1Database, owner: string, courseId?: string | null): Promise<ExamPaper[]> {
  const rows = await db
    .prepare(`${PAPER_SELECT} WHERE e.owner_sub = ? ${courseId ? 'AND e.course_id = ?' : ''} ORDER BY COALESCE(e.year, 0) DESC, e.created_at DESC`)
    .bind(...(courseId ? [owner, courseId] : [owner]))
    .all<Row>()
  const papers = rows.results.map((r) => mapPaper(r))
  for (const paper of papers) paper.topics = await paperTopics(db, owner, paper.id)
  return papers
}

async function paperTopics(db: D1Database, owner: string, examId: string): Promise<ExamPaper['topics']> {
  const rows = await db
    .prepare(
      `SELECT COALESCE(topic, 'Unclassified') AS topic, COUNT(*) AS questions, COALESCE(SUM(marks), 0) AS marks
       FROM exam_questions WHERE owner_sub = ? AND exam_id = ? GROUP BY topic ORDER BY questions DESC`,
    )
    .bind(owner, examId)
    .all<{ topic: string; questions: number; marks: number }>()
  return rows.results.map((r) => ({ topic: r.topic, questions: Number(r.questions), marks: Number(r.marks) }))
}

export async function getExamQuestions(db: D1Database, owner: string, examId: string): Promise<ExamQuestion[]> {
  const rows = await db
    .prepare(`SELECT * FROM exam_questions WHERE owner_sub = ? AND exam_id = ? ORDER BY ordinal ASC`)
    .bind(owner, examId)
    .all<Row>()
  return rows.results.map((r) => ({
    id: r.id as string,
    ordinal: Number(r.ordinal),
    text: r.text as string,
    topic: (r.topic as string | null) ?? null,
    marks: r.marks === null || r.marks === undefined ? null : Number(r.marks),
    kind: r.kind as ExamQuestion['kind'],
  }))
}

/** Creates an exam paper record from an owned document and runs extraction. */
export async function createExamFromDocument(
  db: D1Database,
  owner: string,
  input: { courseId: string; documentId: string; title: string; year: number | null },
): Promise<{ paper: ExamPaper; questions: ExamQuestion[]; message: string | null }> {
  const document = await db
    .prepare(`SELECT id, title, text, status FROM documents WHERE owner_sub = ? AND id = ?`)
    .bind(owner, input.documentId)
    .first<{ id: string; title: string; text: string | null; status: string }>()
  if (!document) throw Object.assign(new Error('Document not found.'), { status: 404 })
  const course = await db.prepare(`SELECT topics_json FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first<{ topics_json: string }>()
  if (!course) throw Object.assign(new Error('Course not found.'), { status: 404 })
  if (document.status !== 'ready' || !document.text) {
    throw Object.assign(new Error('This document has no extracted text, so its questions cannot be read. Scanned papers need OCR, which is not part of v1.'), { status: 409 })
  }
  const topics = JSON.parse(course.topics_json) as string[]
  const questions = extractQuestions(document.text).map((question) => ({ ...question, topic: classifyTopic(question.text, topics) }))

  const examId = id()
  const t = now()
  const statements = [
    db
      .prepare(
        `INSERT INTO exam_papers (id, owner_sub, course_id, document_id, title, year, verified, verified_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      )
      .bind(examId, owner, input.courseId, input.documentId, input.title, input.year, t, t),
    ...questions.map((question, i) =>
      db
        .prepare(`INSERT INTO exam_questions (id, owner_sub, exam_id, course_id, ordinal, text, topic, marks, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, examId, input.courseId, i, question.text, question.topic, question.marks, question.kind),
    ),
  ]
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  const paperRow = await db.prepare(`${PAPER_SELECT} WHERE e.owner_sub = ? AND e.id = ?`).bind(owner, examId).first<Row>()
  const paper = mapPaper(paperRow as Row, await paperTopics(db, owner, examId))
  return {
    paper,
    questions: await getExamQuestions(db, owner, examId),
    message:
      questions.length === 0
        ? 'No numbered questions were detected. The text was extracted, but the question layout could not be recognised; check the document text view.'
        : null,
  }
}

export async function verifyExam(db: D1Database, owner: string, examId: string, verified: boolean): Promise<ExamPaper | null> {
  const existing = await db.prepare(`SELECT id FROM exam_papers WHERE owner_sub = ? AND id = ?`).bind(owner, examId).first()
  if (!existing) return null
  await db
    .prepare(`UPDATE exam_papers SET verified = ?, verified_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(verified ? 1 : 0, verified ? now() : null, now(), owner, examId)
    .run()
  const row = await db.prepare(`${PAPER_SELECT} WHERE e.owner_sub = ? AND e.id = ?`).bind(owner, examId).first<Row>()
  return row ? mapPaper(row, await paperTopics(db, owner, examId)) : null
}

export async function deleteExam(db: D1Database, owner: string, examId: string): Promise<boolean> {
  const existing = await db.prepare(`SELECT id FROM exam_papers WHERE owner_sub = ? AND id = ?`).bind(owner, examId).first()
  if (!existing) return false
  await db.batch([
    db.prepare(`DELETE FROM exam_questions WHERE owner_sub = ? AND exam_id = ?`).bind(owner, examId),
    db.prepare(`DELETE FROM exam_papers WHERE owner_sub = ? AND id = ?`).bind(owner, examId),
  ])
  return true
}

export async function analyseCourse(db: D1Database, owner: string, courseId: string): Promise<ExamAnalysis> {
  const course = await db.prepare(`SELECT id, title FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, courseId).first<{ id: string; title: string }>()
  if (!course) throw Object.assign(new Error('Course not found.'), { status: 404 })
  const papers = await listExams(db, owner, courseId)

  const topicAgg = new Map<string, { questions: number; marks: number; papers: number }>()
  for (const paper of papers) {
    for (const stat of paper.topics) {
      const entry = topicAgg.get(stat.topic) ?? { questions: 0, marks: 0, papers: 0 }
      entry.questions += stat.questions
      entry.marks += stat.marks
      entry.papers += 1
      topicAgg.set(stat.topic, entry)
    }
  }
  const totalQuestions = [...topicAgg.values()].reduce((sum, entry) => sum + entry.questions, 0)
  const topicDistribution = [...topicAgg.entries()]
    .map(([topic, entry]) => ({
      topic,
      questions: entry.questions,
      marks: entry.marks,
      papers: entry.papers,
      share: totalQuestions ? Math.round((entry.questions / totalQuestions) * 100) : 0,
    }))
    .sort((a, b) => b.questions - a.questions)

  const verified = papers.filter((paper) => paper.verified)
  const predictionPapers: PredictionPaper[] = verified.map((paper) => ({
    id: paper.id,
    title: paper.title,
    year: paper.year,
    verified: paper.verified,
    createdAt: paper.createdAt,
    topics: paper.topics.map<PredictedTopicStat>((stat) => ({
      topic: stat.topic,
      questions: stat.questions,
      marks: stat.marks,
      papersAppearing: 1,
      years: paper.year ? [paper.year] : [],
      lastSeenAt: paper.createdAt,
    })),
  }))
  const prediction = buildPredictions(predictionPapers)

  const observedPatterns: string[] = []
  if (papers.length === 0) observedPatterns.push('No examination papers have been added to this course yet.')
  if (topicDistribution.length) {
    const top = topicDistribution[0]
    observedPatterns.push(`“${top.topic}” carries the largest share of questions (${top.share}%) across the papers analysed.`)
    const concentrated = topicDistribution.filter((entry) => entry.papers >= 2).length
    observedPatterns.push(`${concentrated} topic${concentrated === 1 ? '' : 's'} appear in more than one paper; ${topicDistribution.length - concentrated} appear only once.`)
  }
  const unclassified = papers.reduce((sum, paper) => sum + (paper.topics.find((t) => t.topic === 'Unclassified')?.questions ?? 0), 0)
  if (unclassified > 0) observedPatterns.push(`${unclassified} question${unclassified === 1 ? '' : 's'} could not be matched to a course topic. Add or refine the course topics to improve classification.`)
  if (papers.length > 0 && papers.every((paper) => paper.questionCount > 0)) {
    observedPatterns.push(`Every analysed paper produced a readable list of questions (${papers.reduce((sum, paper) => sum + paper.questionCount, 0)} questions in total).`)
  }

  const notes = [
    'Extraction is automatic and heuristic: numbered questions are detected from the extracted text, so unusual layouts may be split or merged. Check the extracted questions before relying on the analysis.',
    'Scanned papers without a text layer cannot be analysed in v1 (OCR is deferred).',
    ...prediction.notes,
  ]

  return {
    courseId,
    courseTitle: course.title,
    verifiedPapers: verified.length,
    requiredPapers: prediction.required,
    predictionsEnabled: prediction.enabled,
    papers,
    topicDistribution,
    observedPatterns,
    predictions: prediction.predictions,
    notes,
  }
}
