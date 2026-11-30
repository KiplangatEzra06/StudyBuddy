import { Router } from 'express'
import { z } from 'zod'

import { body, fail, privateJson, q, rateLimit } from '../http'
import {
  addCards,
  createDeck,
  deleteCard,
  deleteDeck,
  dueCardTotal,
  getDeck,
  getDeckCards,
  listDecks,
  recordReviews,
  reviewQueue,
  updateCard,
  updateDeck,
} from '../services/flashcards'
import { logActivity } from '../services/courses'

export const flashcards = Router()

const deckSchema = z.object({
  title: z.string().trim().min(1, 'Give the deck a title.').max(90),
  description: z.string().trim().max(400).nullish(),
  courseId: z.string().nullish(),
  cards: z
    .array(z.object({
      front: z.string().trim().min(1).max(400),
      back: z.string().trim().min(1).max(1200),
      hint: z.string().trim().max(300).nullish(),
      tags: z.array(z.string().trim().min(1).max(32)).max(5).optional(),
    }))
    .max(300)
    .optional(),
})

flashcards.get('/due', async (req, res) => privateJson(res, { due: await dueCardTotal(req.db, req.account.sub) }))

flashcards.get('/decks', async (req, res) => privateJson(res, { items: await listDecks(req.db, req.account.sub, q(req, 'courseId')) }))

flashcards.post('/decks', async (req, res) => {
  const owner = req.account.sub
  const input = await body(req, deckSchema)
  if (input.courseId) {
    const course = await req.db.prepare(`SELECT id FROM courses WHERE owner_sub = ? AND id = ?`).bind(owner, input.courseId).first()
    if (!course) fail(404, 'Course not found.')
  }
  const deck = await createDeck(req.db, owner, { title: input.title, description: input.description ?? null, courseId: input.courseId ?? null, cards: input.cards })
  await logActivity(req.db, owner, 'deck_created', `Created deck ${deck.title}`, { courseId: deck.courseId, minutes: 3 })
  return privateJson(res, { deck }, 201)
})

flashcards.get('/decks/:id', async (req, res) => {
  const owner = req.account.sub
  const deck = await getDeck(req.db, owner, req.params.id)
  if (!deck) fail(404, 'Deck not found.')
  return privateJson(res, { deck, cards: await getDeckCards(req.db, owner, req.params.id) })
})

flashcards.patch('/decks/:id', async (req, res) => {
  const input = await body(req, z.object({ title: z.string().trim().min(1).max(90).optional(), description: z.string().trim().max(400).nullish(), courseId: z.string().nullish() }))
  const deck = await updateDeck(req.db, req.account.sub, req.params.id, input)
  if (!deck) fail(404, 'Deck not found.')
  return privateJson(res, { deck })
})

flashcards.delete('/decks/:id', async (req, res) => {
  const owner = req.account.sub
  if (!(await getDeck(req.db, owner, req.params.id))) fail(404, 'Deck not found.')
  await deleteDeck(req.db, owner, req.params.id)
  return privateJson(res, { ok: true })
})

flashcards.post('/decks/:id/cards', async (req, res) => {
  const owner = req.account.sub
  if (!(await getDeck(req.db, owner, req.params.id))) fail(404, 'Deck not found.')
  const input = await body(
    req,
    z.object({
      cards: z
        .array(
          z.object({
            front: z.string().trim().min(1, 'The question cannot be empty.').max(400),
            back: z.string().trim().min(1, 'The answer cannot be empty.').max(1200),
            hint: z.string().trim().max(300).nullish(),
            tags: z.array(z.string().trim().min(1).max(32)).max(5).optional(),
          }),
        )
        .min(1)
        .max(200),
    }),
  )
  const cards = await addCards(req.db, owner, req.params.id, input.cards)
  return privateJson(res, { cards }, 201)
})

flashcards.patch('/cards/:id', async (req, res) => {
  const input = await body(req, z.object({ front: z.string().trim().min(1).max(400).optional(), back: z.string().trim().min(1).max(1200).optional(), hint: z.string().trim().max(300).nullish() }))
  const ok = await updateCard(req.db, req.account.sub, req.params.id, input)
  if (!ok) fail(404, 'Card not found.')
  return privateJson(res, { ok: true })
})

flashcards.delete('/cards/:id', async (req, res) => {
  const ok = await deleteCard(req.db, req.account.sub, req.params.id)
  if (!ok) fail(404, 'Card not found.')
  return privateJson(res, { ok: true })
})

flashcards.get('/queue', async (req, res) => {
  const limit = Math.min(60, Math.max(1, Number(q(req, 'limit') ?? 20)))
  const items = await reviewQueue(req.db, req.account.sub, {
    courseId: q(req, 'courseId'),
    deckId: q(req, 'deckId'),
    limit,
  })
  return privateJson(res, { items })
})

flashcards.post('/reviews', async (req, res) => {
  const owner = req.account.sub
  rateLimit(`reviews:${owner}`, 60, 60_000)
  const input = await body(
    req,
    z.object({
      reviews: z
        .array(
          z.object({
            cardId: z.string().min(1),
            rating: z.enum(['again', 'hard', 'good', 'easy']),
            durationMs: z.number().int().min(0).max(600_000).optional(),
          }),
        )
        .min(1)
        .max(200),
      durationMs: z.number().int().min(0).max(3_600_000).optional(),
      courseId: z.string().nullish(),
    }),
  )
  const outcomes = await recordReviews(req.db, owner, input.reviews)
  if (outcomes.length === 0) fail(404, 'None of those cards belong to you.')
  const minutes = Math.max(1, Math.round((input.durationMs ?? 0) / 60_000))
  await logActivity(req.db, owner, 'card_reviewed', `Reviewed ${outcomes.length} card${outcomes.length === 1 ? '' : 's'}`, {
    courseId: input.courseId ?? null,
    minutes,
  })
  return privateJson(res, { outcomes, reviewed: outcomes.length })
})
