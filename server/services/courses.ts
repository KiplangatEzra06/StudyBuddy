import { DAY, colorFor, id, now, parseJson } from '../db'
import type { ActivityKind, Course } from '../../src/shared/types'

type Row = Record<string, unknown>

const COURSE_SELECT = `
  SELECT c.*,
    (SELECT COUNT(*) FROM documents d WHERE d.owner_sub = c.owner_sub AND d.course_id = c.id) AS documents,
    (SELECT COUNT(*) FROM notes n WHERE n.owner_sub = c.owner_sub AND n.course_id = c.id) AS notes,
    (SELECT COUNT(*) FROM decks k WHERE k.owner_sub = c.owner_sub AND k.course_id = c.id) AS decks,
    (SELECT COUNT(*) FROM cards cd JOIN decks k ON k.id = cd.deck_id WHERE cd.owner_sub = c.owner_sub AND k.course_id = c.id) AS cards,
    (SELECT COUNT(*) FROM cards cd
        JOIN decks k ON k.id = cd.deck_id
        LEFT JOIN card_state s ON s.card_id = cd.id
      WHERE cd.owner_sub = c.owner_sub AND k.course_id = c.id AND (s.due_at IS NULL OR s.due_at <= ?)) AS due_cards,
    (SELECT COUNT(*) FROM quizzes q WHERE q.owner_sub = c.owner_sub AND q.course_id = c.id) AS quizzes,
    (SELECT COUNT(*) FROM assignments a WHERE a.owner_sub = c.owner_sub AND a.course_id = c.id) AS assignments,
    (SELECT COUNT(*) FROM assignments a WHERE a.owner_sub = c.owner_sub AND a.course_id = c.id AND a.status <> 'done') AS open_assignments,
    (SELECT COUNT(*) FROM exam_papers e WHERE e.owner_sub = c.owner_sub AND e.course_id = c.id) AS exams,
    (SELECT COUNT(*) FROM exam_papers e WHERE e.owner_sub = c.owner_sub AND e.course_id = c.id AND e.verified = 1) AS verified_exams
  FROM courses c`

export function mapCourse(r: Row): Course {
  return {
    id: r.id as string,
    title: r.title as string,
    code: (r.code as string | null) ?? null,
    term: (r.term as string | null) ?? null,
    instructor: (r.instructor as string | null) ?? null,
    description: (r.description as string | null) ?? null,
    color: (r.color as string) ?? '#6d5efc',
    topics: parseJson<string[]>(r.topics_json, []),
    archived: r.archived === 1,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    counts: {
      documents: Number(r.documents ?? 0),
      notes: Number(r.notes ?? 0),
      decks: Number(r.decks ?? 0),
      cards: Number(r.cards ?? 0),
      dueCards: Number(r.due_cards ?? 0),
      quizzes: Number(r.quizzes ?? 0),
      assignments: Number(r.assignments ?? 0),
      openAssignments: Number(r.open_assignments ?? 0),
      exams: Number(r.exams ?? 0),
      verifiedExams: Number(r.verified_exams ?? 0),
    },
  }
}

export async function listCourses(db: D1Database, owner: string, includeArchived = false): Promise<Course[]> {
  const rows = await db
    .prepare(`${COURSE_SELECT} WHERE c.owner_sub = ? ${includeArchived ? '' : 'AND c.archived = 0'} ORDER BY c.archived ASC, c.updated_at DESC`)
    .bind(now(), owner)
    .all<Row>()
  return rows.results.map(mapCourse)
}

export async function getCourseRow(db: D1Database, owner: string, courseId: string): Promise<Row | null> {
  const row = await db.prepare(`${COURSE_SELECT} WHERE c.owner_sub = ? AND c.id = ?`).bind(now(), owner, courseId).first<Row>()
  return row ?? null
}

export async function requireCourse(db: D1Database, owner: string, courseId: string): Promise<Course> {
  const row = await getCourseRow(db, owner, courseId)
  if (!row) throw Object.assign(new Error('Course not found.'), { status: 404 })
  return mapCourse(row)
}

export interface CourseInput {
  title: string
  code?: string | null
  term?: string | null
  instructor?: string | null
  description?: string | null
  color?: string
  topics?: string[]
}

export async function createCourse(db: D1Database, owner: string, input: CourseInput): Promise<Course> {
  const courseId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO courses (id, owner_sub, title, code, term, instructor, description, color, topics_json, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(
      courseId,
      owner,
      input.title,
      input.code ?? null,
      input.term ?? null,
      input.instructor ?? null,
      input.description ?? null,
      input.color ?? colorFor(input.title),
      JSON.stringify((input.topics ?? []).slice(0, 30)),
      t,
      t,
    )
    .run()
  const row = await getCourseRow(db, owner, courseId)
  return mapCourse(row as Row)
}

export async function updateCourse(db: D1Database, owner: string, courseId: string, patch: Partial<CourseInput> & { archived?: boolean }): Promise<Course> {
  const existing = await getCourseRow(db, owner, courseId)
  if (!existing) throw Object.assign(new Error('Course not found.'), { status: 404 })
  const title = patch.title ?? (existing.title as string)
  const topics = patch.topics ?? parseJson<string[]>(existing.topics_json, [])
  await db
    .prepare(
      `UPDATE courses SET title = ?, code = ?, term = ?, instructor = ?, description = ?, color = ?, topics_json = ?, archived = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      title,
      patch.code === undefined ? (existing.code as string | null) : patch.code,
      patch.term === undefined ? (existing.term as string | null) : patch.term,
      patch.instructor === undefined ? (existing.instructor as string | null) : patch.instructor,
      patch.description === undefined ? (existing.description as string | null) : patch.description,
      patch.color ?? (existing.color as string),
      JSON.stringify(topics.slice(0, 30)),
      (patch.archived ?? existing.archived === 1) ? 1 : 0,
      now(),
      owner,
      courseId,
    )
    .run()
  const row = await getCourseRow(db, owner, courseId)
  return mapCourse(row as Row)
}

/** Deleting a course keeps its materials and detaches them instead of destroying them. */
export async function detachCourse(db: D1Database, owner: string, courseId: string): Promise<void> {
  const tables = ['documents', 'document_chunks', 'notes', 'decks', 'quizzes', 'assignments', 'activity', 'tutor_threads']
  await db.batch([
    ...tables.map((table) => db.prepare(`UPDATE ${table} SET course_id = NULL WHERE owner_sub = ? AND course_id = ?`).bind(owner, courseId)),
    db.prepare(`DELETE FROM exam_questions WHERE owner_sub = ? AND course_id = ?`).bind(owner, courseId),
    db.prepare(`DELETE FROM exam_papers WHERE owner_sub = ? AND course_id = ?`).bind(owner, courseId),
    db.prepare(`DELETE FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, courseId),
  ])
}

// --- activity and notifications -------------------------------------------

export async function logActivity(
  db: D1Database,
  owner: string,
  kind: ActivityKind,
  label: string,
  options: { courseId?: string | null; minutes?: number; createdAt?: number } = {},
): Promise<void> {
  await db
    .prepare(`INSERT INTO activity (id, owner_sub, kind, label, course_id, minutes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(id(), owner, kind, label.slice(0, 160), options.courseId ?? null, Math.max(0, Math.round(options.minutes ?? 0)), options.createdAt ?? now())
    .run()
}

export async function notify(
  db: D1Database,
  owner: string,
  title: string,
  options: { body?: string | null; href?: string | null; kind?: 'info' | 'reminder' | 'system' } = {},
): Promise<void> {
  await db
    .prepare(`INSERT INTO notifications (id, owner_sub, kind, title, body, href, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`)
    .bind(id(), owner, options.kind ?? 'info', title.slice(0, 160), options.body ?? null, options.href ?? null, now())
    .run()
}

export async function activityDays(db: D1Database, owner: string, since: number): Promise<Set<string>> {
  const rows = await db
    .prepare(`SELECT DISTINCT to_char(to_timestamp(created_at / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day FROM activity WHERE owner_sub = ? AND created_at >= ?`)
    .bind(owner, since)
    .all<{ day: string }>()
  return new Set(rows.results.map((r) => r.day))
}

export const WEEKS_WINDOW = 84 * DAY
