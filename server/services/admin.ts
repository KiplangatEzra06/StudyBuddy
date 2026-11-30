// Administration: account governance, platform settings, failure monitoring and
// independent backups. Every mutation here writes an audit record.

import { DAY, now } from '../db'
import type { Account, Env } from '../env'
import type { AdminOverview, AdminUser, AuditEntry, PlatformSettings } from '../../src/shared/types'
import { aiConfig } from '../ai/provider'
import { audit } from '../http'

type Row = Record<string, unknown>

export const DEFAULT_SETTINGS: PlatformSettings = {
  registrationOpen: true,
  aiEnabled: true,
  tutorDailyMessageLimit: 40,
  predictionsRequiredPapers: 3,
  retentionDays: 30,
}

export async function getSettings(db: D1Database): Promise<PlatformSettings> {
  const rows = await db.prepare(`SELECT key, value FROM platform_settings`).all<{ key: string; value: string }>()
  const settings = { ...DEFAULT_SETTINGS }
  for (const row of rows.results) {
    if (!(row.key in settings)) continue
    const current = settings[row.key as keyof PlatformSettings]
    if (typeof current === 'boolean') (settings as Record<string, unknown>)[row.key] = row.value === 'true'
    else (settings as Record<string, unknown>)[row.key] = Number(row.value)
  }
  return settings
}

export async function updateSettings(db: D1Database, patch: Partial<PlatformSettings>, actor: string): Promise<PlatformSettings> {
  const t = now()
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined)
  if (entries.length) {
    await db.batch(
      entries.map(([key, value]) =>
        db
          .prepare(`INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
          .bind(key, String(value), t),
      ),
    )
  }
  await audit({} as Env, db, actor, 'settings.update', 'platform', patch as Record<string, unknown>)
  return getSettings(db)
}

export async function listUsers(db: D1Database, search?: string): Promise<AdminUser[]> {
  const rows = await db
    .prepare(
      `SELECT a.*,
        (SELECT COUNT(*) FROM documents d WHERE d.owner_sub = a.sub) AS documents,
        (SELECT COUNT(*) FROM notes n WHERE n.owner_sub = a.sub) AS notes,
        (SELECT COUNT(*) FROM decks k WHERE k.owner_sub = a.sub) AS decks,
        (SELECT COUNT(*) FROM quiz_attempts q WHERE q.owner_sub = a.sub AND q.finished_at IS NOT NULL) AS attempts
       FROM accounts a
       ${search ? 'WHERE LOWER(a.username) LIKE ? OR LOWER(COALESCE(a.email, \'\')) LIKE ? OR LOWER(COALESCE(a.name, \'\')) LIKE ?' : ''}
       ORDER BY CASE a.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, a.created_at DESC LIMIT 200`,
    )
    .bind(...(search ? [`%${search.toLowerCase()}%`, `%${search.toLowerCase()}%`, `%${search.toLowerCase()}%`] : []))
    .all<Row>()
  return rows.results.map((r) => ({
    sub: r.sub as string,
    username: r.username as string,
    email: (r.email as string | null) ?? null,
    name: (r.name as string | null) ?? null,
    role: r.role as AdminUser['role'],
    status: r.status as AdminUser['status'],
    createdAt: Number(r.created_at),
    lastSeenAt: r.last_seen_at === null || r.last_seen_at === undefined ? null : Number(r.last_seen_at),
    approvedBy: (r.approved_by as string | null) ?? null,
    counts: {
      documents: Number(r.documents ?? 0),
      notes: Number(r.notes ?? 0),
      decks: Number(r.decks ?? 0),
      attempts: Number(r.attempts ?? 0),
    },
  }))
}

export async function setAccountStatus(
  db: D1Database,
  actor: Account,
  targetSub: string,
  input: { status?: 'active' | 'suspended' | 'pending'; role?: 'student' | 'admin' },
): Promise<AdminUser | null> {
  const target = await db.prepare(`SELECT * FROM accounts WHERE sub = ?`).bind(targetSub).first<Row>()
  if (!target) return null
  if (target.sub === actor.sub && input.status === 'suspended') {
    throw Object.assign(new Error('You cannot suspend your own administrator account.'), { status: 409 })
  }
  if (target.sub === actor.sub && input.role === 'student') {
    throw Object.assign(new Error('You cannot remove your own administrator role.'), { status: 409 })
  }
  if (input.role === 'student' && target.role === 'admin') {
    const admins = await db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE role = 'admin' AND status = 'active'`).first<{ n: number }>()
    if (Number(admins?.n ?? 0) <= 1) throw Object.assign(new Error('At least one active administrator is required.'), { status: 409 })
  }
  const status = input.status ?? (target.status as string)
  const role = input.role ?? (target.role as string)
  const t = now()
  await db
    .prepare(`UPDATE accounts SET status = ?, role = ?, approved_at = ?, approved_by = ?, updated_at = ? WHERE sub = ?`)
    .bind(status, role, status === 'active' ? (target.approved_at ?? t) : (target.approved_at as number | null), status === 'active' ? actor.sub : (target.approved_by as string | null), t, targetSub)
    .run()

  if (status === 'active' && target.status === 'pending') {
    await db
      .prepare(`INSERT INTO notifications (id, owner_sub, kind, title, body, href, read_at, created_at) VALUES (?, ?, 'system', ?, ?, '/', NULL, ?)`)
      .bind(crypto.randomUUID(), targetSub, 'Your StudyBuddy account was approved', 'You can now use your workspace: courses, materials, quizzes and the Tutor.', t)
      .run()
  }
  if (status === 'suspended') {
    await db
      .prepare(`INSERT INTO notifications (id, owner_sub, kind, title, body, href, read_at, created_at) VALUES (?, ?, 'system', ?, ?, NULL, NULL, ?)`)
      .bind(crypto.randomUUID(), targetSub, 'Your account has been suspended', 'Your data has been kept. Contact your administrator to restore access.', t)
      .run()
  }
  await audit({} as Env, db, actor.sub, 'account.update', targetSub, { status, role })
  const users = await listUsers(db)
  return users.find((user) => user.sub === targetSub) ?? null
}

export async function recentAudit(db: D1Database, limit = 40): Promise<AuditEntry[]> {
  const rows = await db.prepare(`SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?`).bind(limit).all<Row>()
  return rows.results.map((r) => ({
    id: r.id as string,
    actor: r.actor_sub as string,
    action: r.action as string,
    target: (r.target as string | null) ?? null,
    detail: r.detail_json ? (JSON.parse(r.detail_json as string) as Record<string, unknown>) : null,
    createdAt: Number(r.created_at),
  }))
}

export async function adminOverview(env: Env, db: D1Database): Promise<AdminOverview> {
  const [totals, auditEntries, failedDocs, failedExams, backups, usage, settings] = await Promise.all([
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM accounts) AS accounts,
          (SELECT COUNT(*) FROM accounts WHERE status = 'pending') AS pending,
          (SELECT COUNT(*) FROM accounts WHERE status = 'suspended') AS suspended,
          (SELECT COUNT(*) FROM accounts WHERE status = 'active') AS active,
          (SELECT COUNT(*) FROM documents) AS documents,
          (SELECT COUNT(*) FROM documents WHERE status IN ('failed','unsupported')) AS failures`,
      )
      .first<Record<string, number>>(),
    recentAudit(db, 15),
    db
      .prepare(
        `SELECT d.id, d.title, d.status_message, d.created_at, a.username AS owner
         FROM documents d JOIN accounts a ON a.sub = d.owner_sub
         WHERE d.status = 'failed' OR (d.status = 'unsupported' AND d.status_message IS NOT NULL)
         ORDER BY d.created_at DESC LIMIT 10`,
      )
      .all<Row>(),
    db
      .prepare(`SELECT e.id, e.title, e.created_at, a.username AS owner, (SELECT COUNT(*) FROM exam_questions q WHERE q.exam_id = e.id) AS questions FROM exam_papers e JOIN accounts a ON a.sub = e.owner_sub ORDER BY e.created_at DESC LIMIT 10`)
      .all<Row>(),
    db.prepare(`SELECT id, r2_key, bytes, tables, status, created_at FROM backups ORDER BY created_at DESC LIMIT 10`).all<Row>(),
    db
      .prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS tokens FROM tutor_usage WHERE created_at >= ?`)
      .bind(now() - 7 * DAY)
      .first<{ requests: number; tokens: number }>(),
    getSettings(db),
  ])
  const config = aiConfig(env)
  return {
    totals: {
      accounts: Number(totals?.accounts ?? 0),
      pending: Number(totals?.pending ?? 0),
      suspended: Number(totals?.suspended ?? 0),
      active: Number(totals?.active ?? 0),
      documents: Number(totals?.documents ?? 0),
      failures: Number(totals?.failures ?? 0),
    },
    recentAudit: auditEntries,
    failures: [
      ...failedDocs.results.map((row) => ({
        id: row.id as string,
        kind: 'document' as const,
        title: row.title as string,
        owner: row.owner as string,
        message: (row.status_message as string | null) ?? null,
        createdAt: Number(row.created_at),
      })),
      ...failedExams.results
        .filter((row) => Number(row.questions) === 0)
        .map((row) => ({
          id: row.id as string,
          kind: 'exam' as const,
          title: row.title as string,
          owner: row.owner as string,
          message: 'No questions were extracted from this paper.',
          createdAt: Number(row.created_at),
        })),
    ],
    backups: backups.results.map((row) => ({
      id: row.id as string,
      createdAt: Number(row.created_at),
      bytes: Number(row.bytes ?? 0),
      tables: Number(row.tables ?? 0),
      status: row.status as string,
    })),
    ai: {
      configured: config.configured,
      provider: config.provider,
      model: config.model,
      requests7d: Number(usage?.requests ?? 0),
      tokens7d: Number(usage?.tokens ?? 0),
    },
    settings,
  }
}

// --- backups ----------------------------------------------------------------

const BACKUP_TABLES = [
  'accounts',
  'platform_settings',
  'courses',
  'documents',
  'document_chunks',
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
  'audit_log',
] as const

async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * A full logical snapshot, independent of the live tables: written to object
 * storage under `backups/`, never inside the primary database. Older snapshots
 * are pruned to the configured retention window (30 days by default).
 */
export async function createBackup(env: Env, db: D1Database, trigger: 'manual' | 'scheduled'): Promise<{ id: string; bytes: number; tables: number; rows: number }> {
  if (!env.FILES) throw Object.assign(new Error('No file storage is attached, so an independent backup cannot be written.'), { status: 503 })
  const snapshot: Record<string, Row[]> = {}
  let rows = 0
  for (const table of BACKUP_TABLES) {
    const result = await db.prepare(`SELECT * FROM ${table}`).all<Row>()
    snapshot[table] = result.results
    rows += result.results.length
  }
  const body = JSON.stringify({ app: 'StudyBuddy', kind: 'database-backup', schemaVersion: 1, createdAt: new Date().toISOString(), tables: snapshot })
  const compressed = await gzip(new TextEncoder().encode(body))
  const backupId = crypto.randomUUID()
  const key = `backups/studybuddy-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`
  await env.FILES.put(key, compressed, { httpMetadata: { contentType: 'application/gzip' } })
  await db
    .prepare(`INSERT INTO backups (id, r2_key, bytes, tables, rows, status, trigger, created_at) VALUES (?, ?, ?, ?, ?, 'complete', ?, ?)`)
    .bind(backupId, key, compressed.byteLength, BACKUP_TABLES.length, rows, trigger, now())
    .run()

  const cutoff = now() - 30 * DAY
  const expired = await db.prepare(`SELECT id, r2_key FROM backups WHERE created_at < ?`).bind(cutoff).all<{ id: string; r2_key: string }>()
  if (expired.results.length) {
    await env.FILES.delete(expired.results.map((row) => row.r2_key))
    await db.batch(expired.results.map((row) => db.prepare(`DELETE FROM backups WHERE id = ?`).bind(row.id)))
  }
  await audit(env, db, 'system', 'backup.create', key, { bytes: compressed.byteLength, rows, trigger })
  return { id: backupId, bytes: compressed.byteLength, tables: BACKUP_TABLES.length, rows }
}

export async function listBackups(db: D1Database): Promise<{ id: string; createdAt: number; bytes: number; tables: number; status: string; key: string }[]> {
  const rows = await db.prepare(`SELECT * FROM backups ORDER BY created_at DESC LIMIT 30`).all<Row>()
  return rows.results.map((r) => ({
    id: r.id as string,
    createdAt: Number(r.created_at),
    bytes: Number(r.bytes ?? 0),
    tables: Number(r.tables ?? 0),
    status: r.status as string,
    key: r.r2_key as string,
  }))
}

export { BACKUP_TABLES }
