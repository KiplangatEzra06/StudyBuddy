// Account lifecycle: profile, workspace export, import and deletion.
// Deletion is export-then-delete: the server refuses to erase a workspace until
// a complete export exists from the last 24 hours.

import { now } from '../db'
import type { Account, Env } from '../env'
import type { AuthUser } from '../env'
import type { ExportSummary, Me, Notification } from '../../src/shared/types'
import { aiConfig } from '../ai/provider'
import { authMode } from '../auth'
import { dueCardTotal } from './flashcards'
import { unreadNotifications } from './dashboard'
import { audit } from '../http'

type Row = Record<string, unknown>

const WORKSPACE_TABLES = [
  'courses',
  'documents',
  'notes',
  'decks',
  'cards',
  'card_state',
  'reviews',
  'quizzes',
  'quiz_questions',
  'quiz_attempts',
  'quiz_answers',
  'assignments',
  'activity',
  'tutor_threads',
  'tutor_messages',
  'tutor_memory',
  'tutor_usage',
  'exam_papers',
  'exam_questions',
  'notifications',
] as const

export async function meResponse(env: Env, db: D1Database, user: AuthUser, account: Account): Promise<Me> {
  const config = aiConfig(env)
  const [dueCards, unread, pending] = await Promise.all([
    dueCardTotal(db, account.sub),
    unreadNotifications(db, account.sub),
    account.role === 'admin'
      ? db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE status = 'pending'`).first<{ n: number }>().then((row) => Number(row?.n ?? 0))
      : Promise.resolve(0),
  ])
  const auth = authMode(env)
  return {
    user: { sub: user.sub, name: user.name ?? undefined, email: user.email ?? undefined, picture: user.picture ?? undefined },
    account: {
      sub: account.sub,
      username: account.username,
      role: account.role,
      status: account.status,
      createdAt: account.created_at,
      approvedAt: account.approved_at,
    },
    capabilities: {
      database: true,
      files: Boolean(env.FILES),
      auth,
      ai: { configured: config.configured, provider: config.provider, model: config.model },
    },
    badges: { dueCards, pendingApprovals: pending, unreadNotifications: unread },
  }
}

async function rowsFor(db: D1Database, table: string, owner: string): Promise<Row[]> {
  const result = await db.prepare(`SELECT * FROM ${table} WHERE owner_sub = ?`).bind(owner).all<Row>()
  return result.results
}

export async function snapshotWorkspace(db: D1Database, owner: string): Promise<{ payload: Record<string, unknown>; tables: number; rows: number }> {
  const account = await db.prepare(`SELECT * FROM accounts WHERE sub = ?`).bind(owner).first<Row>()
  const data: Record<string, Row[]> = {}
  let rowCount = 0
  for (const table of WORKSPACE_TABLES) {
    const rows = await rowsFor(db, table, owner)
    data[table] = rows
    rowCount += rows.length
  }
  const exportSummaries = await db.prepare(`SELECT id, created_at, bytes, tables FROM exports WHERE owner_sub = ? ORDER BY created_at DESC LIMIT 20`).bind(owner).all<Row>()
  data.exports = exportSummaries.results
  const payload = {
    app: 'StudyBuddy',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    note: 'Document binaries are not embedded in this JSON export. The extracted text is included, and each document can be downloaded separately while the workspace exists.',
    account,
    data,
  }
  return { payload, tables: WORKSPACE_TABLES.length + 1, rows: rowCount }
}

export async function recordExport(env: Env, db: D1Database, owner: string, payload: unknown, bytes: number, tables: number): Promise<ExportSummary> {
  const exportId = crypto.randomUUID()
  const t = now()
  let key: string | null = null
  if (env.FILES) {
    key = `${owner}/exports/workspace-${t}.json`
    await env.FILES.put(key, JSON.stringify(payload), { httpMetadata: { contentType: 'application/json' } })
  }
  await db
    .prepare(`INSERT INTO exports (id, owner_sub, kind, bytes, tables, r2_key, created_at) VALUES (?, ?, 'workspace', ?, ?, ?, ?)`)
    .bind(exportId, owner, bytes, tables, key, t)
    .run()
  return { id: exportId, createdAt: t, bytes, tables }
}

export async function recentExportExists(db: D1Database, owner: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT id FROM exports WHERE owner_sub = ? AND created_at >= ? LIMIT 1`)
    .bind(owner, now() - 86_400_000)
    .first()
  return Boolean(row)
}

/** Removes every private row and stored object for one account. */
export async function deleteWorkspace(env: Env, db: D1Database, owner: string): Promise<void> {
  const statements = WORKSPACE_TABLES.map((table) => db.prepare(`DELETE FROM ${table} WHERE owner_sub = ?`).bind(owner))
  statements.push(db.prepare(`DELETE FROM exports WHERE owner_sub = ?`).bind(owner))
  statements.push(db.prepare(`DELETE FROM accounts WHERE sub = ?`).bind(owner))
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  if (env.FILES) {
    for (const prefix of [`${owner}/documents/`, `${owner}/exports/`]) {
      let cursor: string | undefined
      do {
        const listed = await env.FILES.list({ prefix, cursor })
        if (listed.objects.length) await env.FILES.delete(listed.objects.map((object) => object.key))
        cursor = listed.truncated ? listed.cursor : undefined
      } while (cursor)
    }
  }
}

export interface ImportResult {
  imported: Record<string, number>
  skippedDocuments: number
  skippedDuplicates: number
  message: string
}

/**
 * Imports a StudyBuddy workspace export into the signed-in account. Every row is
 * re-owned by the importer and receives a fresh id, so a crafted export can
 * never write into another account.
 */
export async function importWorkspace(db: D1Database, owner: string, payload: unknown): Promise<ImportResult> {
  const parsed = payload as { app?: string; schemaVersion?: number; data?: Record<string, Row[]> }
  if (!parsed || parsed.app !== 'StudyBuddy' || !parsed.data || (parsed.schemaVersion ?? 0) > 1) {
    throw Object.assign(new Error('This file is not a StudyBuddy workspace export (version 1).'), { status: 422 })
  }
  const imported: Record<string, number> = {}
  const idMap = new Map<string, string>()
  const remap = (oldId: unknown): string | null => {
    if (typeof oldId !== 'string' || !oldId) return null
    const key = idMap.get(oldId)
    return key ?? null
  }
  const remember = (oldId: unknown, newId: string) => {
    if (typeof oldId === 'string' && oldId) idMap.set(oldId, newId)
  }
  const t = now()

  // Courses first, so everything else can point at a remapped course id.
  const courses = parsed.data.courses ?? []
  const courseStatements = courses.map((course) => {
    const newId = crypto.randomUUID()
    remember(course.id, newId)
    return db
      .prepare(
        `INSERT INTO courses (id, owner_sub, title, code, term, instructor, description, color, topics_json, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        newId,
        owner,
        String(course.title ?? 'Imported course'),
        (course.code as string | null) ?? null,
        (course.term as string | null) ?? null,
        (course.instructor as string | null) ?? null,
        (course.description as string | null) ?? null,
        String(course.color ?? '#6d5efc'),
        String(course.topics_json ?? '[]'),
        Number(course.archived ?? 0),
        Number(course.created_at ?? t),
        Number(course.updated_at ?? t),
      )
  })
  for (let i = 0; i < courseStatements.length; i += 40) await db.batch(courseStatements.slice(i, i + 40))
  imported.courses = courseStatements.length

  const deckStatements: D1PreparedStatement[] = []
  for (const deck of parsed.data.decks ?? []) {
    const newId = crypto.randomUUID()
    remember(deck.id, newId)
    deckStatements.push(
      db
        .prepare(`INSERT INTO decks (id, owner_sub, course_id, title, description, last_studied_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(newId, owner, remap(deck.course_id), String(deck.title ?? 'Imported deck'), (deck.description as string | null) ?? null, (deck.last_studied_at as number | null) ?? null, Number(deck.created_at ?? t), Number(deck.updated_at ?? t)),
    )
  }
  for (let i = 0; i < deckStatements.length; i += 40) await db.batch(deckStatements.slice(i, i + 40))
  imported.decks = deckStatements.length

  const cardStatements: D1PreparedStatement[] = []
  for (const card of parsed.data.cards ?? []) {
    const deckId = remap(card.deck_id)
    if (!deckId) continue
    const newId = crypto.randomUUID()
    remember(card.id, newId)
    cardStatements.push(
      db
        .prepare(`INSERT INTO cards (id, owner_sub, deck_id, front, back, hint, tags_json, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(
          newId,
          owner,
          deckId,
          String(card.front ?? ''),
          String(card.back ?? ''),
          (card.hint as string | null) ?? null,
          String(card.tags_json ?? '[]'),
          Number(card.position ?? 0),
          Number(card.created_at ?? t),
          Number(card.updated_at ?? t),
        ),
    )
  }
  for (let i = 0; i < cardStatements.length; i += 40) await db.batch(cardStatements.slice(i, i + 40))
  imported.cards = cardStatements.length

  const noteStatements = (parsed.data.notes ?? []).map((note) =>
    db
      .prepare(`INSERT INTO notes (id, owner_sub, course_id, title, body, pinned, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        crypto.randomUUID(),
        owner,
        remap(note.course_id),
        String(note.title ?? 'Imported note'),
        String(note.body ?? ''),
        Number(note.pinned ?? 0),
        String(note.tags_json ?? '[]'),
        Number(note.created_at ?? t),
        Number(note.updated_at ?? t),
      ),
  )
  for (let i = 0; i < noteStatements.length; i += 40) await db.batch(noteStatements.slice(i, i + 40))
  imported.notes = noteStatements.length

  const assignmentStatements = (parsed.data.assignments ?? []).map((assignment) =>
    db
      .prepare(`INSERT INTO assignments (id, owner_sub, course_id, title, details, due_at, priority, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        crypto.randomUUID(),
        owner,
        remap(assignment.course_id),
        String(assignment.title ?? 'Imported assignment'),
        (assignment.details as string | null) ?? null,
        (assignment.due_at as number | null) ?? null,
        String(assignment.priority ?? 'medium'),
        String(assignment.status ?? 'todo'),
        (assignment.completed_at as number | null) ?? null,
        Number(assignment.created_at ?? t),
        Number(assignment.updated_at ?? t),
      ),
  )
  for (let i = 0; i < assignmentStatements.length; i += 40) await db.batch(assignmentStatements.slice(i, i + 40))
  imported.assignments = assignmentStatements.length

  // Quizzes and their questions.
  const quizRows = parsed.data.quizzes ?? []
  const quizStatements: D1PreparedStatement[] = []
  for (const quiz of quizRows) {
    const newId = crypto.randomUUID()
    remember(quiz.id, newId)
    quizStatements.push(
      db
        .prepare(`INSERT INTO quizzes (id, owner_sub, course_id, title, description, time_limit_sec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(
          newId,
          owner,
          remap(quiz.course_id),
          String(quiz.title ?? 'Imported quiz'),
          (quiz.description as string | null) ?? null,
          (quiz.time_limit_sec as number | null) ?? null,
          Number(quiz.created_at ?? t),
          Number(quiz.updated_at ?? t),
        ),
    )
  }
  for (let i = 0; i < quizStatements.length; i += 40) await db.batch(quizStatements.slice(i, i + 40))
  imported.quizzes = quizStatements.length
  const questionStatements: D1PreparedStatement[] = []
  for (const question of parsed.data.quiz_questions ?? []) {
    const quizId = remap(question.quiz_id)
    if (!quizId) continue
    questionStatements.push(
      db
        .prepare(`INSERT INTO quiz_questions (id, owner_sub, quiz_id, kind, prompt, options_json, answer, explanation, topic, points, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(
          crypto.randomUUID(),
          owner,
          quizId,
          String(question.kind ?? 'mcq'),
          String(question.prompt ?? ''),
          String(question.options_json ?? '[]'),
          String(question.answer ?? ''),
          (question.explanation as string | null) ?? null,
          (question.topic as string | null) ?? null,
          Number(question.points ?? 1),
          Number(question.position ?? 0),
        ),
    )
  }
  for (let i = 0; i < questionStatements.length; i += 40) await db.batch(questionStatements.slice(i, i + 40))
  imported.quizQuestions = questionStatements.length

  const skippedDocuments = (parsed.data.documents ?? []).length
  await audit({} as Env, db, owner, 'workspace.import', owner, { imported, skippedDocuments })
  return {
    imported,
    skippedDocuments,
    skippedDuplicates: 0,
    message:
      skippedDocuments > 0
        ? `Imported courses, notes, decks, quizzes and assignments. ${skippedDocuments} document${skippedDocuments === 1 ? '' : 's'} could not be restored because the export does not contain file binaries; re-upload them to restore retrieval.`
        : 'Workspace imported.',
  }
}

export function mapNotification(r: Row): Notification {
  return {
    id: r.id as string,
    kind: r.kind as Notification['kind'],
    title: r.title as string,
    body: (r.body as string | null) ?? null,
    href: (r.href as string | null) ?? null,
    readAt: r.read_at === null || r.read_at === undefined ? null : Number(r.read_at),
    createdAt: Number(r.created_at),
  }
}

export async function listNotifications(db: D1Database, owner: string): Promise<Notification[]> {
  const rows = await db.prepare(`SELECT * FROM notifications WHERE owner_sub = ? ORDER BY created_at DESC LIMIT 40`).bind(owner).all<Row>()
  return rows.results.map(mapNotification)
}
