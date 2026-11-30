import { DAY, id, now, parseJson } from '../db'
import type { Card, Deck, ReviewRating, ReviewSubmission } from '../../src/shared/types'

type Row = Record<string, unknown>

const DECK_SELECT = `
  SELECT d.*, c.title AS course_title, c.color AS course_color,
    (SELECT COUNT(*) FROM cards cd WHERE cd.owner_sub = d.owner_sub AND cd.deck_id = d.id) AS card_count,
    (SELECT COUNT(*) FROM cards cd
       LEFT JOIN card_state s ON s.card_id = cd.id
       WHERE cd.owner_sub = d.owner_sub AND cd.deck_id = d.id AND (s.due_at IS NULL OR s.due_at <= ?)) AS due_count,
    (SELECT COUNT(*) FROM cards cd
       LEFT JOIN card_state s ON s.card_id = cd.id
       WHERE cd.owner_sub = d.owner_sub AND cd.deck_id = d.id AND COALESCE(s.reps, 0) = 0) AS new_count,
    (SELECT COUNT(*) FROM cards cd
       JOIN card_state s ON s.card_id = cd.id
       WHERE cd.owner_sub = d.owner_sub AND cd.deck_id = d.id AND s.interval_days >= 7) AS learned_count,
    (SELECT COALESCE(AVG(COALESCE(s.interval_days, 0)), 0) FROM cards cd
       LEFT JOIN card_state s ON s.card_id = cd.id
       WHERE cd.owner_sub = d.owner_sub AND cd.deck_id = d.id) AS avg_interval
  FROM decks d LEFT JOIN courses c ON c.id = d.course_id`

const MAX_INTERVAL_DAYS = 180

export function mapDeck(r: Row): Deck {
  const cardCount = Number(r.card_count ?? 0)
  const learned = Number(r.learned_count ?? 0)
  const avgInterval = Number(r.avg_interval ?? 0)
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    courseColor: (r.course_color as string | null) ?? null,
    title: r.title as string,
    description: (r.description as string | null) ?? null,
    cardCount,
    dueCount: Number(r.due_count ?? 0),
    newCount: Number(r.new_count ?? 0),
    learnedCount: learned,
    mastery: cardCount ? Math.min(100, Math.round((avgInterval / MAX_INTERVAL_DAYS) * 100 + (learned / cardCount) * 40)) : 0,
    lastStudiedAt: r.last_studied_at === null || r.last_studied_at === undefined ? null : Number(r.last_studied_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

const CARD_SELECT = `
  SELECT c.*, s.ease, s.interval_days, s.reps, s.lapses, s.due_at, s.last_reviewed_at, s.correct, s.incorrect
  FROM cards c LEFT JOIN card_state s ON s.card_id = c.id`

export function mapCard(r: Row): Card {
  return {
    id: r.id as string,
    deckId: r.deck_id as string,
    front: r.front as string,
    back: r.back as string,
    hint: (r.hint as string | null) ?? null,
    tags: parseJson<string[]>(r.tags_json, []),
    position: Number(r.position ?? 0),
    state: {
      dueAt: r.due_at === null || r.due_at === undefined ? null : Number(r.due_at),
      intervalDays: Number(r.interval_days ?? 0),
      ease: Number(r.ease ?? 2.5),
      reps: Number(r.reps ?? 0),
      lapses: Number(r.lapses ?? 0),
      correct: Number(r.correct ?? 0),
      incorrect: Number(r.incorrect ?? 0),
      lastReviewedAt: r.last_reviewed_at === null || r.last_reviewed_at === undefined ? null : Number(r.last_reviewed_at),
    },
  }
}

export async function listDecks(db: D1Database, owner: string, courseId?: string | null): Promise<Deck[]> {
  const rows = await db
    .prepare(`${DECK_SELECT} WHERE d.owner_sub = ? ${courseId ? 'AND d.course_id = ?' : ''} ORDER BY COALESCE(d.last_studied_at, d.updated_at) DESC`)
    .bind(...(courseId ? [now(), owner, courseId] : [now(), owner]))
    .all<Row>()
  return rows.results.map(mapDeck)
}

export async function getDeck(db: D1Database, owner: string, deckId: string): Promise<Deck | null> {
  const row = await db.prepare(`${DECK_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(now(), owner, deckId).first<Row>()
  return row ? mapDeck(row) : null
}

export async function getDeckCards(db: D1Database, owner: string, deckId: string): Promise<Card[]> {
  const rows = await db
    .prepare(`${CARD_SELECT} WHERE c.owner_sub = ? AND c.deck_id = ? ORDER BY c.position ASC, c.created_at ASC`)
    .bind(owner, deckId)
    .all<Row>()
  return rows.results.map(mapCard)
}

export async function createDeck(
  db: D1Database,
  owner: string,
  input: { title: string; description: string | null; courseId: string | null; cards?: { front: string; back: string; hint?: string | null; tags?: string[] }[] },
): Promise<Deck> {
  const deckId = id()
  const t = now()
  const statements = [
    db
      .prepare(`INSERT INTO decks (id, owner_sub, course_id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(deckId, owner, input.courseId, input.title, input.description, t, t),
    ...(input.cards ?? []).map((card, i) =>
      db
        .prepare(`INSERT INTO cards (id, owner_sub, deck_id, front, back, hint, tags_json, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, deckId, card.front, card.back, card.hint ?? null, JSON.stringify(card.tags ?? []), i, t, t),
    ),
  ]
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  const deck = await getDeck(db, owner, deckId)
  return deck as Deck
}

export async function updateDeck(
  db: D1Database,
  owner: string,
  deckId: string,
  patch: { title?: string; description?: string | null; courseId?: string | null },
): Promise<Deck | null> {
  const existing = await db.prepare(`SELECT * FROM decks WHERE owner_sub = ? AND id = ?`).bind(owner, deckId).first<Row>()
  if (!existing) return null
  await db
    .prepare(`UPDATE decks SET title = ?, description = ?, course_id = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      patch.title ?? (existing.title as string),
      patch.description === undefined ? (existing.description as string | null) : patch.description,
      patch.courseId === undefined ? (existing.course_id as string | null) : patch.courseId,
      now(),
      owner,
      deckId,
    )
    .run()
  return getDeck(db, owner, deckId)
}

export async function deleteDeck(db: D1Database, owner: string, deckId: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM card_state WHERE owner_sub = ? AND deck_id = ?`).bind(owner, deckId),
    db.prepare(`DELETE FROM reviews WHERE owner_sub = ? AND deck_id = ?`).bind(owner, deckId),
    db.prepare(`DELETE FROM cards WHERE owner_sub = ? AND deck_id = ?`).bind(owner, deckId),
    db.prepare(`DELETE FROM decks WHERE owner_sub = ? AND id = ?`).bind(owner, deckId),
  ])
}

export async function addCards(db: D1Database, owner: string, deckId: string, cards: { front: string; back: string; hint?: string | null; tags?: string[] }[]): Promise<Card[]> {
  const top = await db.prepare(`SELECT COALESCE(MAX(position), -1) AS p FROM cards WHERE owner_sub = ? AND deck_id = ?`).bind(owner, deckId).first<{ p: number }>()
  const t = now()
  const start = Number(top?.p ?? -1) + 1
  await db.batch(
    cards.map((card, i) =>
      db
        .prepare(`INSERT INTO cards (id, owner_sub, deck_id, front, back, hint, tags_json, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, deckId, card.front, card.back, card.hint ?? null, JSON.stringify(card.tags ?? []), start + i, t, t),
    ),
  )
  await db.prepare(`UPDATE decks SET updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(t, owner, deckId).run()
  return getDeckCards(db, owner, deckId)
}

export async function updateCard(
  db: D1Database,
  owner: string,
  cardId: string,
  patch: { front?: string; back?: string; hint?: string | null },
): Promise<boolean> {
  const existing = await db.prepare(`SELECT * FROM cards WHERE owner_sub = ? AND id = ?`).bind(owner, cardId).first<Row>()
  if (!existing) return false
  await db
    .prepare(`UPDATE cards SET front = ?, back = ?, hint = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      patch.front ?? (existing.front as string),
      patch.back ?? (existing.back as string),
      patch.hint === undefined ? (existing.hint as string | null) : patch.hint,
      now(),
      owner,
      cardId,
    )
    .run()
  return true
}

export async function deleteCard(db: D1Database, owner: string, cardId: string): Promise<boolean> {
  const existing = await db.prepare(`SELECT id FROM cards WHERE owner_sub = ? AND id = ?`).bind(owner, cardId).first()
  if (!existing) return false
  await db.batch([
    db.prepare(`DELETE FROM card_state WHERE owner_sub = ? AND card_id = ?`).bind(owner, cardId),
    db.prepare(`DELETE FROM cards WHERE owner_sub = ? AND id = ?`).bind(owner, cardId),
  ])
  return true
}

// --- spaced repetition -----------------------------------------------------

export interface SrsState {
  ease: number
  intervalDays: number
  reps: number
  lapses: number
  dueAt: number
}

/**
 * A compact SM-2 style scheduler. Ratings are explicit (again/hard/good/easy)
 * so the learner's judgement drives the interval rather than raw accuracy.
 */
export function nextState(current: { ease: number; intervalDays: number; reps: number; lapses: number }, rating: ReviewRating, at = Date.now()): SrsState {
  let ease = current.ease || 2.5
  let interval = current.intervalDays || 0
  let reps = current.reps || 0
  let lapses = current.lapses || 0
  if (rating === 'again') {
    ease = Math.max(1.3, ease - 0.2)
    interval = 0
    reps = 0
    lapses += 1
    return { ease, intervalDays: interval, reps, lapses, dueAt: at + 10 * 60_000 }
  }
  if (rating === 'hard') {
    ease = Math.max(1.3, ease - 0.05)
    interval = interval === 0 ? 0.5 : Math.max(1, interval * 1.2)
  } else if (rating === 'good') {
    interval = interval === 0 ? 1 : Math.max(1, interval * ease)
  } else {
    ease = Math.min(3.2, ease + 0.1)
    interval = interval === 0 ? 3 : Math.max(2, interval * ease * 1.3)
  }
  interval = Math.min(MAX_INTERVAL_DAYS, Math.round(interval * 10) / 10)
  reps += 1
  return { ease, intervalDays: interval, reps, lapses, dueAt: at + Math.round(interval * DAY) }
}

export interface QueueItem {
  card: Card
  deck: { id: string; title: string; courseId: string | null; courseTitle: string | null; color: string }
}

/** Due cards first, then unseen cards, so a session always has material. */
export async function reviewQueue(
  db: D1Database,
  owner: string,
  options: { courseId?: string | null; deckId?: string | null; limit?: number },
): Promise<QueueItem[]> {
  const limit = Math.min(60, Math.max(1, options.limit ?? 20))
  const filters = ['c.owner_sub = ?']
  const params: unknown[] = [owner]
  if (options.deckId) {
    filters.push('c.deck_id = ?')
    params.push(options.deckId)
  }
  if (options.courseId) {
    filters.push('d.course_id = ?')
    params.push(options.courseId)
  }
  const rows = await db
    .prepare(
      `${CARD_SELECT.replace('FROM cards c LEFT JOIN card_state s ON s.card_id = c.id', 'FROM cards c JOIN decks d ON d.id = c.deck_id LEFT JOIN card_state s ON s.card_id = c.id')}
       WHERE ${filters.join(' AND ')} AND (s.due_at IS NULL OR s.due_at <= ?)
       ORDER BY CASE WHEN COALESCE(s.reps, 0) = 0 THEN 1 ELSE 0 END, COALESCE(s.due_at, 0) ASC, c.created_at ASC
       LIMIT ${limit}`,
    )
    .bind(...params, now())
    .all<Row & { deck_title: string; deck_course_id: string | null; deck_course_title: string | null; deck_color: string }>()
  if (rows.results.length === 0) return []
  const deckIds = [...new Set(rows.results.map((r) => r.deck_id as string))]
  const decks = await db
    .prepare(
      `SELECT d.id, d.title, d.course_id, c.title AS course_title, COALESCE(c.color, d.color) AS color
       FROM decks d LEFT JOIN courses c ON c.id = d.course_id WHERE d.owner_sub = ? AND d.id IN (${deckIds.map(() => '?').join(',')})`,
    )
    .bind(owner, ...deckIds)
    .all<{ id: string; title: string; course_id: string | null; course_title: string | null; color: string }>()
  const byId = new Map(decks.results.map((d) => [d.id, d]))
  return rows.results.map((r) => {
    const deck = byId.get(r.deck_id as string)
    return {
      card: mapCard(r),
      deck: {
        id: r.deck_id as string,
        title: deck?.title ?? 'Deck',
        courseId: deck?.course_id ?? null,
        courseTitle: deck?.course_title ?? null,
        color: deck?.color ?? '#6d5efc',
      },
    }
  })
}

export interface ReviewOutcome {
  cardId: string
  dueAt: number
  intervalDays: number
  ease: number
}

/** Records reviews for cards the caller owns and returns the new schedule. */
export async function recordReviews(db: D1Database, owner: string, reviews: ReviewSubmission[]): Promise<ReviewOutcome[]> {
  if (reviews.length === 0) return []
  const ids = [...new Set(reviews.map((r) => r.cardId))]
  const owned = await db
    .prepare(
      `SELECT c.id, c.deck_id, d.course_id, s.ease, s.interval_days, s.reps, s.lapses
       FROM cards c JOIN decks d ON d.id = c.deck_id LEFT JOIN card_state s ON s.card_id = c.id
       WHERE c.owner_sub = ? AND c.id IN (${ids.map(() => '?').join(',')})`,
    )
    .bind(owner, ...ids)
    .all<{ id: string; deck_id: string; course_id: string | null; ease: number | null; interval_days: number | null; reps: number | null; lapses: number | null }>()
  const byId = new Map(owned.results.map((r) => [r.id, r]))
  const outcomes: ReviewOutcome[] = []
  const t = now()
  const statements: D1PreparedStatement[] = []
  for (const review of reviews) {
    const row = byId.get(review.cardId)
    if (!row) continue
    const next = nextState(
      { ease: Number(row.ease ?? 2.5), intervalDays: Number(row.interval_days ?? 0), reps: Number(row.reps ?? 0), lapses: Number(row.lapses ?? 0) },
      review.rating,
      t,
    )
    const correct = review.rating === 'again' ? 0 : 1
    statements.push(
      db
        .prepare(
          `INSERT INTO card_state (card_id, owner_sub, deck_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at, correct, incorrect)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(card_id) DO UPDATE SET ease = excluded.ease, interval_days = excluded.interval_days, reps = excluded.reps,
             lapses = excluded.lapses, due_at = excluded.due_at, last_reviewed_at = excluded.last_reviewed_at,
             correct = card_state.correct + excluded.correct, incorrect = card_state.incorrect + excluded.incorrect`,
        )
        .bind(
          review.cardId,
          owner,
          row.deck_id,
          next.ease,
          next.intervalDays,
          next.reps,
          next.lapses,
          next.dueAt,
          t,
          correct,
          correct ? 0 : 1,
        ),
    )
    statements.push(
      db
        .prepare(`INSERT INTO reviews (id, owner_sub, card_id, deck_id, course_id, rating, correct, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, review.cardId, row.deck_id, row.course_id, review.rating, correct, Math.min(600_000, Math.max(0, Math.round(review.durationMs ?? 0))), t),
    )
    outcomes.push({ cardId: review.cardId, dueAt: next.dueAt, intervalDays: next.intervalDays, ease: next.ease })
  }
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  const deckIds = [...new Set(reviews.map((r) => byId.get(r.cardId)?.deck_id).filter(Boolean))] as string[]
  if (deckIds.length) {
    await db
      .prepare(`UPDATE decks SET last_studied_at = ?, updated_at = ? WHERE owner_sub = ? AND id IN (${deckIds.map(() => '?').join(',')})`)
      .bind(t, t, owner, ...deckIds)
      .run()
  }
  return outcomes
}

export async function dueCardTotal(db: D1Database, owner: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM cards c LEFT JOIN card_state s ON s.card_id = c.id WHERE c.owner_sub = ? AND (s.due_at IS NULL OR s.due_at <= ?)`,
    )
    .bind(owner, now())
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}
