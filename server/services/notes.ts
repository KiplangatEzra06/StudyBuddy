import { id, now, parseJson } from '../db'
import type { Note } from '../../src/shared/types'

type Row = Record<string, unknown>

const NOTE_SELECT = `
  SELECT n.*, c.title AS course_title, d.title AS document_title
  FROM notes n
  LEFT JOIN courses c ON c.id = n.course_id
  LEFT JOIN documents d ON d.id = n.document_id`

export function mapNote(r: Row): Note {
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    documentId: (r.document_id as string | null) ?? null,
    documentTitle: (r.document_title as string | null) ?? null,
    title: r.title as string,
    body: (r.body as string) ?? '',
    pinned: r.pinned === 1,
    tags: parseJson<string[]>(r.tags_json, []),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export async function listNotes(
  db: D1Database,
  owner: string,
  filters: { courseId?: string | null; documentId?: string | null; query?: string } = {},
): Promise<Note[]> {
  const where = ['n.owner_sub = ?']
  const params: unknown[] = [owner]
  if (filters.courseId) {
    where.push('n.course_id = ?')
    params.push(filters.courseId)
  }
  if (filters.documentId) {
    where.push('n.document_id = ?')
    params.push(filters.documentId)
  }
  if (filters.query) {
    where.push(`(LOWER(n.title) LIKE ? OR LOWER(n.body) LIKE ?)`)
    const like = `%${filters.query.toLowerCase()}%`
    params.push(like, like)
  }
  const rows = await db
    .prepare(`${NOTE_SELECT} WHERE ${where.join(' AND ')} ORDER BY n.pinned DESC, n.updated_at DESC LIMIT 300`)
    .bind(...params)
    .all<Row>()
  return rows.results.map(mapNote)
}

export async function getNote(db: D1Database, owner: string, noteId: string): Promise<Note | null> {
  const row = await db.prepare(`${NOTE_SELECT} WHERE n.owner_sub = ? AND n.id = ?`).bind(owner, noteId).first<Row>()
  return row ? mapNote(row) : null
}

export async function createNote(
  db: D1Database,
  owner: string,
  input: { title: string; body: string; courseId: string | null; documentId: string | null; tags: string[]; pinned: boolean },
): Promise<Note> {
  const noteId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO notes (id, owner_sub, course_id, document_id, title, body, pinned, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(noteId, owner, input.courseId, input.documentId, input.title, input.body, input.pinned ? 1 : 0, JSON.stringify(input.tags), t, t)
    .run()
  return (await getNote(db, owner, noteId)) as Note
}

export async function updateNote(
  db: D1Database,
  owner: string,
  noteId: string,
  patch: { title?: string; body?: string; courseId?: string | null; documentId?: string | null; tags?: string[]; pinned?: boolean },
): Promise<Note | null> {
  const existing = await db.prepare(`SELECT * FROM notes WHERE owner_sub = ? AND id = ?`).bind(owner, noteId).first<Row>()
  if (!existing) return null
  await db
    .prepare(`UPDATE notes SET title = ?, body = ?, course_id = ?, document_id = ?, tags_json = ?, pinned = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      patch.title ?? (existing.title as string),
      patch.body ?? (existing.body as string),
      patch.courseId === undefined ? (existing.course_id as string | null) : patch.courseId,
      patch.documentId === undefined ? (existing.document_id as string | null) : patch.documentId,
      JSON.stringify(patch.tags ?? parseJson<string[]>(existing.tags_json, [])),
      (patch.pinned ?? existing.pinned === 1) ? 1 : 0,
      now(),
      owner,
      noteId,
    )
    .run()
  return getNote(db, owner, noteId)
}

export async function deleteNote(db: D1Database, owner: string, noteId: string): Promise<boolean> {
  const result = await db.prepare(`DELETE FROM notes WHERE owner_sub = ? AND id = ?`).bind(owner, noteId).run()
  return Boolean(result.meta.changes)
}

/** Notes are first-class retrieval material for the Tutor. */
export async function searchNoteContext(
  db: D1Database,
  owner: string,
  options: { courseId?: string | null; limit?: number },
): Promise<{ id: string; title: string; body: string }[]> {
  const rows = await db
    .prepare(
      `SELECT id, title, body FROM notes WHERE owner_sub = ? ${options.courseId ? 'AND course_id = ?' : ''} ORDER BY pinned DESC, updated_at DESC LIMIT ?`,
    )
    .bind(...(options.courseId ? [owner, options.courseId, options.limit ?? 40] : [owner, options.limit ?? 40]))
    .all<{ id: string; title: string; body: string }>()
  return rows.results
}
