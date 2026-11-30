// PostgreSQL access built on Prisma's raw query API. The services issue plain
// parameterised SQL, so this module exposes a small statement/database pair
// (`prepare(...).bind(...).first()/all()/run()` and `batch`) and converts
// PostgreSQL's types back to the wire format the rest of the app expects.

import { PrismaClient } from '@prisma/client'

export type Row = Record<string, unknown>

export const prisma = new PrismaClient()

/** `?` placeholders are rewritten to PostgreSQL's numbered parameters. */
function numbered(sql: string): string {
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}

function normalise(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value)
  if (value instanceof Date) return value.getTime()
  return value
}

function mapRow(row: Row): Row {
  const out: Row = {}
  for (const [key, value] of Object.entries(row)) out[key] = normalise(value)
  return out
}

export class SqlStatement {
  constructor(
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  bind(...params: unknown[]): SqlStatement {
    return new SqlStatement(this.sql, params.map((value) => (value === undefined ? null : value)))
  }

  forBatch(): { sql: string; params: unknown[] } {
    return { sql: this.sql, params: this.params }
  }

  async all<T = Row>(): Promise<{ results: T[] }> {
    const rows = await prisma.$queryRawUnsafe<Row[]>(numbered(this.sql), ...this.params)
    return { results: rows.map(mapRow) as T[] }
  }

  async first<T = Row>(): Promise<T | null> {
    const rows = await this.all<T>()
    return rows.results[0] ?? null
  }

  async run(): Promise<{ changes: number; meta: { changes: number } }> {
    const changes = await prisma.$executeRawUnsafe(numbered(this.sql), ...this.params)
    return { changes, meta: { changes } }
  }
}

export class SqlDatabase {
  prepare(sql: string): SqlStatement {
    return new SqlStatement(sql)
  }

  /**
   * Statements are applied in one transaction, matching the old batch call.
   * Selects keep their rows; writes report the affected row count.
   */
  async batch(statements: SqlStatement[]): Promise<{ results: Row[]; meta: { changes: number } }[]> {
    if (statements.length === 0) return []
    const operations = statements.map((statement) => {
      const { sql, params } = statement.forBatch()
      const text = numbered(sql)
      return /^\s*select/i.test(sql)
        ? prisma.$queryRawUnsafe<Row[]>(text, ...params)
        : prisma.$executeRawUnsafe(text, ...params)
    })
    const results = (await prisma.$transaction(operations)) as (Row[] | number)[]
    return results.map((result) =>
      Array.isArray(result) ? { results: result.map(mapRow), meta: { changes: 0 } } : { results: [], meta: { changes: Number(result) } },
    )
  }

  async close(): Promise<void> {
    await prisma.$disconnect()
  }
}

export const id = () => crypto.randomUUID()
export const now = () => Date.now()
export const DAY = 86_400_000

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

/** Booleans are stored as integers; this keeps the wire format honest. */
export const bool = (value: unknown) => value === 1 || value === true

/** Consecutive days with at least one activity entry, ending today or yesterday. */
export function streakFrom(days: Set<string>): { current: number; longest: number } {
  const key = (d: Date) => d.toISOString().slice(0, 10)
  const cursor = new Date()
  cursor.setUTCHours(0, 0, 0, 0)
  if (!days.has(key(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1)
  let current = 0
  while (days.has(key(cursor))) {
    current++
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  const sorted = [...days].sort()
  let longest = 0
  let run = 0
  let previous: string | null = null
  for (const day of sorted) {
    if (previous) {
      const prev = new Date(previous)
      prev.setUTCDate(prev.getUTCDate() + 1)
      run = key(prev) === day ? run + 1 : 1
    } else run = 1
    longest = Math.max(longest, run)
    previous = day
  }
  return { current, longest: Math.max(longest, current) }
}

export function hueFor(text: string): number {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

export const COURSE_COLORS = ['#6d5efc', '#8b5cf6', '#c026d3', '#db2777', '#ea580c', '#ca8a04', '#0d9488', '#0284c7', '#4f46e5', '#7c3aed']

export function colorFor(text: string): string {
  return COURSE_COLORS[hueFor(text) % COURSE_COLORS.length]
}
