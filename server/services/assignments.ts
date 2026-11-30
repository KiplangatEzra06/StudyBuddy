import { DAY, id, now } from '../db'
import type { Assignment, AssignmentStatus, Priority } from '../../src/shared/types'

type Row = Record<string, unknown>

const ASSIGNMENT_SELECT = `
  SELECT a.*, c.title AS course_title, c.color AS course_color
  FROM assignments a LEFT JOIN courses c ON c.id = a.course_id`

function mapAssignment(r: Row): Assignment {
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    courseColor: (r.course_color as string | null) ?? null,
    title: r.title as string,
    details: (r.details as string | null) ?? null,
    dueAt: r.due_at === null || r.due_at === undefined ? null : Number(r.due_at),
    priority: r.priority as Priority,
    status: r.status as AssignmentStatus,
    completedAt: r.completed_at === null || r.completed_at === undefined ? null : Number(r.completed_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export async function listAssignments(db: D1Database, owner: string, courseId?: string | null): Promise<Assignment[]> {
  const rows = await db
    .prepare(
      `${ASSIGNMENT_SELECT} WHERE a.owner_sub = ? ${courseId ? 'AND a.course_id = ?' : ''}
       ORDER BY CASE a.status WHEN 'done' THEN 1 ELSE 0 END, COALESCE(a.due_at, 9000000000000) ASC`,
    )
    .bind(...(courseId ? [owner, courseId] : [owner]))
    .all<Row>()
  return rows.results.map(mapAssignment)
}

export async function getAssignment(db: D1Database, owner: string, assignmentId: string): Promise<Assignment | null> {
  const row = await db.prepare(`${ASSIGNMENT_SELECT} WHERE a.owner_sub = ? AND a.id = ?`).bind(owner, assignmentId).first<Row>()
  return row ? mapAssignment(row) : null
}

export async function createAssignment(
  db: D1Database,
  owner: string,
  input: { title: string; details: string | null; courseId: string | null; dueAt: number | null; priority: Priority },
): Promise<Assignment> {
  const assignmentId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO assignments (id, owner_sub, course_id, title, details, due_at, priority, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?)`,
    )
    .bind(assignmentId, owner, input.courseId, input.title, input.details, input.dueAt, input.priority, t, t)
    .run()
  return (await getAssignment(db, owner, assignmentId)) as Assignment
}

export async function updateAssignment(
  db: D1Database,
  owner: string,
  assignmentId: string,
  patch: { title?: string; details?: string | null; courseId?: string | null; dueAt?: number | null; priority?: Priority; status?: AssignmentStatus },
): Promise<Assignment | null> {
  const existing = await db.prepare(`SELECT * FROM assignments WHERE owner_sub = ? AND id = ?`).bind(owner, assignmentId).first<Row>()
  if (!existing) return null
  const status = patch.status ?? (existing.status as AssignmentStatus)
  const completedAt = status === 'done' ? (existing.completed_at ? Number(existing.completed_at) : now()) : null
  await db
    .prepare(`UPDATE assignments SET title = ?, details = ?, course_id = ?, due_at = ?, priority = ?, status = ?, completed_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      patch.title ?? (existing.title as string),
      patch.details === undefined ? (existing.details as string | null) : patch.details,
      patch.courseId === undefined ? (existing.course_id as string | null) : patch.courseId,
      patch.dueAt === undefined ? (existing.due_at as number | null) : patch.dueAt,
      patch.priority ?? (existing.priority as Priority),
      status,
      completedAt,
      now(),
      owner,
      assignmentId,
    )
    .run()
  return getAssignment(db, owner, assignmentId)
}

export async function deleteAssignment(db: D1Database, owner: string, assignmentId: string): Promise<boolean> {
  const result = await db.prepare(`DELETE FROM assignments WHERE owner_sub = ? AND id = ?`).bind(owner, assignmentId).run()
  return Boolean(result.meta.changes)
}

export async function upcomingAssignments(db: D1Database, owner: string, limit = 6): Promise<Assignment[]> {
  const rows = await db
    .prepare(
      `${ASSIGNMENT_SELECT}
       WHERE a.owner_sub = ? AND a.status <> 'done' AND (a.due_at IS NULL OR a.due_at < ?)
       ORDER BY COALESCE(a.due_at, 9000000000000) ASC LIMIT ?`,
    )
    .bind(owner, now() + 21 * DAY, limit)
    .all<Row>()
  return rows.results.map(mapAssignment)
}
