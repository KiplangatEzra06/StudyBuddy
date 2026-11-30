// Structured Tutor memory. Five domains, account-scoped, bounded in size.
// Memory is extracted facts about learning (not a transcript): conversational
// history lives in tutor_messages and is trimmed per request.

import { id, now } from '../db'
import type { MemoryDomain, TutorMemoryEntry } from '../../src/shared/types'

type Row = Record<string, unknown>

const DOMAINS: MemoryDomain[] = ['learner_profile', 'course_context', 'concept_mastery', 'study_preferences', 'session_context']

export function isMemoryDomain(value: string): value is MemoryDomain {
  return (DOMAINS as string[]).includes(value)
}

function mapMemory(r: Row): TutorMemoryEntry {
  return {
    id: r.id as string,
    domain: r.domain as MemoryDomain,
    key: r.key as string,
    value: r.value as string,
    weight: Number(r.weight ?? 0.5),
    updatedAt: Number(r.updated_at),
  }
}

export async function listMemory(db: D1Database, owner: string): Promise<TutorMemoryEntry[]> {
  const rows = await db.prepare(`SELECT * FROM tutor_memory WHERE owner_sub = ? ORDER BY domain, weight DESC, updated_at DESC`).bind(owner).all<Row>()
  return rows.results.map(mapMemory)
}

export async function upsertMemory(
  db: D1Database,
  owner: string,
  domain: MemoryDomain,
  key: string,
  value: string,
  weight = 0.5,
): Promise<void> {
  const t = now()
  await db
    .prepare(
      `INSERT INTO tutor_memory (id, owner_sub, domain, key, value, weight, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_sub, domain, key) DO UPDATE SET value = excluded.value, weight = excluded.weight, updated_at = excluded.updated_at`,
    )
    .bind(id(), owner, domain, key.slice(0, 120), value.slice(0, 600), Math.max(0, Math.min(1, weight)), t)
    .run()
}

export async function deleteMemory(db: D1Database, owner: string, memoryId: string): Promise<boolean> {
  const result = await db.prepare(`DELETE FROM tutor_memory WHERE owner_sub = ? AND id = ?`).bind(owner, memoryId).run()
  return Boolean(result.meta.changes)
}

export async function clearMemory(db: D1Database, owner: string, domain?: MemoryDomain): Promise<void> {
  if (domain) await db.prepare(`DELETE FROM tutor_memory WHERE owner_sub = ? AND domain = ?`).bind(owner, domain).run()
  else await db.prepare(`DELETE FROM tutor_memory WHERE owner_sub = ?`).bind(owner).run()
}

export interface MemoryContext {
  entries: TutorMemoryEntry[]
  block: string
}

/** The memory slice included in one Tutor request, ordered by relevance. */
export async function memoryContext(db: D1Database, owner: string, courseId: string | null): Promise<MemoryContext> {
  const entries = await listMemory(db, owner)
  const relevant = entries
    .filter((entry) => {
      if (entry.domain === 'course_context') return entry.key === `course:${courseId}` || !courseId
      if (entry.domain === 'concept_mastery') return entry.key.startsWith(courseId ? `course:${courseId}:` : '')
      return true
    })
    .slice(0, 24)
  const block = relevant.length
    ? relevant.map((entry) => `- [${entry.domain}] ${entry.value}`).join('\n')
    : '(No stored learner memory yet.)'
  return { entries, block }
}

/**
 * Rebuilds the two memory domains that are derived from real activity, so
 * memory reflects observed learning rather than a pile of conversation. It is
 * idempotent and cheap enough to run when a Tutor thread is opened.
 */
export async function syncDerivedMemory(db: D1Database, owner: string): Promise<void> {
  const courses = await db
    .prepare(`SELECT id, title FROM courses WHERE owner_sub = ? AND archived = 0 ORDER BY updated_at DESC LIMIT 6`)
    .bind(owner)
    .all<{ id: string; title: string }>()
  for (const course of courses.results) {
    const stats = await db
      .prepare(
        `SELECT COALESCE(qq.topic, 'Unclassified') AS topic, COUNT(qa.id) AS answered, SUM(CASE WHEN qa.correct = 1 THEN 1 ELSE 0 END) AS correct
         FROM quiz_answers qa JOIN quiz_questions qq ON qq.id = qa.question_id JOIN quizzes q ON q.id = qq.quiz_id
         WHERE qa.owner_sub = ? AND q.course_id = ? AND qa.correct IS NOT NULL GROUP BY COALESCE(qq.topic, 'Unclassified')`,
      )
      .bind(owner, course.id)
      .all<{ topic: string; answered: number; correct: number }>()
    for (const row of stats.results) {
      if (row.topic === 'Unclassified' || Number(row.answered) < 2) continue
      const accuracy = Math.round((Number(row.correct) / Number(row.answered)) * 100)
      const struggling = accuracy < 60
      await upsertMemory(
        db,
        owner,
        'concept_mastery',
        `course:${course.id}:${row.topic.toLowerCase()}`,
        `${row.topic} in ${course.title}: ${accuracy}% correct over ${row.answered} questions — ${struggling ? 'needs revision' : accuracy >= 85 ? 'demonstrated understanding' : 'developing'}.`,
        struggling ? 0.85 : 0.5,
      )
    }
  }

  const preferences = await db
    .prepare(
      `SELECT AVG(score * 1.0 / NULLIF(max_score, 0)) AS accuracy, COUNT(*) AS attempts
       FROM quiz_attempts WHERE owner_sub = ? AND finished_at IS NOT NULL AND max_score > 0`,
    )
    .bind(owner)
    .first<{ accuracy: number | null; attempts: number }>()
  if (preferences && Number(preferences.attempts) >= 3 && preferences.accuracy !== null) {
    await upsertMemory(
      db,
      owner,
      'study_preferences',
      'observed-accuracy',
      `Average quiz accuracy is ${Math.round(Number(preferences.accuracy) * 100)}% across ${preferences.attempts} attempts; explanations should check understanding before moving on.`,
      0.55,
    )
  }
}
