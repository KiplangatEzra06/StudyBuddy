import { ArrowLeft, Eye, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import type { ReviewRating } from '../../shared/types'
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui'
import { ProgressBar } from '../components/bits'
import { decksApi, useAction, useReviewQueue } from '../lib/api'
import { Markdown } from '../components/bits'

const RATINGS: { id: ReviewRating; label: string; hint: string; className: string }[] = [
  { id: 'again', label: 'Again', hint: 'forgot it', className: 'bg-danger-soft text-danger hover:bg-danger hover:text-white' },
  { id: 'hard', label: 'Hard', hint: 'barely', className: 'bg-warning-soft text-warning hover:bg-warning hover:text-white' },
  { id: 'good', label: 'Good', hint: 'knew it', className: 'bg-success-soft text-success hover:bg-success hover:text-white' },
  { id: 'easy', label: 'Easy', hint: 'too easy', className: 'bg-accent-soft text-accent hover:bg-accent hover:text-white' },
]

export function Review() {
  const [params] = useSearchParams()
  const deckId = params.get('deckId') ?? undefined
  const courseId = params.get('courseId') ?? undefined
  const { data, isLoading } = useReviewQueue({ deckId, courseId, limit: 20 })
  const record = useAction((input: { reviews: { cardId: string; rating: ReviewRating; durationMs: number }[]; durationMs: number; courseId?: string | null }) => decksApi.review(input.reviews, input.durationMs, input.courseId), ['decks', 'deck', 'me', 'dashboard', 'progress'])
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [done, setDone] = useState(0)
  const [counts, setCounts] = useState<Record<ReviewRating, number>>({ again: 0, hard: 0, good: 0, easy: 0 })
  const [elapsed, setElapsed] = useState(0)
  const shownAt = useRef(Date.now())
  const startedAt = useRef(Date.now())

  const fetched = useMemo(() => data?.items ?? [], [data])
  // Capture the queue once. Rating a card removes it from the server queue, so a
  // refetch mid-session would shift the list and end the session early.
  const [queue, setQueue] = useState<typeof fetched | null>(null)
  useEffect(() => {
    if (!isLoading && queue === null) setQueue(fetched)
  }, [isLoading, queue, fetched])
  const items = queue ?? []
  const current = items[index]
  const finished = queue !== null && (items.length === 0 || index >= items.length)

  useEffect(() => {
    shownAt.current = Date.now()
    setElapsed(0)
  }, [index])

  useEffect(() => {
    if (finished) return
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - shownAt.current) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [finished, index])

  const rate = useCallback(
    (rating: ReviewRating) => {
      if (!current) return
      const durationMs = Math.min(600_000, Date.now() - shownAt.current)
      record.mutate({ reviews: [{ cardId: current.card.id, rating, durationMs }], durationMs: Date.now() - startedAt.current, courseId: current.deck.courseId })
      setCounts((previous) => ({ ...previous, [rating]: previous[rating] + 1 }))
      setDone((value) => value + 1)
      setFlipped(false)
      setIndex((value) => value + 1)
    },
    [current, record],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (finished) return
      if (event.code === 'Space' || event.key === 'Enter') {
        event.preventDefault()
        setFlipped((value) => !value)
      }
      if (flipped && ['1', '2', '3', '4'].includes(event.key)) {
        const rating = RATINGS[Number(event.key) - 1]?.id
        if (rating) rate(rating)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [finished, flipped, rate])

  if (isLoading) {
    return (
      <div className="grid place-items-center py-24">
        <Spinner />
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="Review" subtitle="Nothing is due right now." />
        <Card>
          <EmptyState
            icon={<RotateCcw />}
            title="Nothing due"
            description="Cards come back when their interval ends. You can still practise a deck ahead of schedule."
            action={
              <Link to="/flashcards">
                <Button variant="primary">Back to decks</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  if (finished) {
    const total = counts.again + counts.hard + counts.good + counts.easy
    return (
      <div className="mx-auto max-w-lg space-y-4 py-8">
        <Card className="p-6 text-center">
          <p className="text-[12px] uppercase tracking-[0.06em] text-faint">Session complete</p>
          <p className="mt-2 text-[28px] font-semibold tracking-[-0.02em]">{done} cards reviewed</p>
          <p className="mt-1 text-[13px] text-muted">Ratings are saved and the next interval is set for each card.</p>
          <div className="mt-5 grid grid-cols-4 gap-2">
            {RATINGS.map((rating) => (
              <div key={rating.id} className="rounded-tile bg-surface-2 p-2">
                <p className="text-[18px] font-semibold">{counts[rating.id]}</p>
                <p className="text-[10.5px] uppercase tracking-[0.04em] text-faint">{rating.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11.5px] text-faint">{total} rated in {Math.max(1, Math.round((Date.now() - startedAt.current) / 60_000))} min</p>
          <div className="mt-5 flex justify-center gap-2">
            <Link to="/flashcards">
              <Button>Back to decks</Button>
            </Link>
            <Button
              variant="primary"
              onClick={() => {
                setIndex(0)
                setDone(0)
                setCounts({ again: 0, hard: 0, good: 0, easy: 0 })
                startedAt.current = Date.now()
              }}
            >
              <RotateCcw /> Review again
            </Button>
          </div>
        </Card>
        <p className="text-center text-[11.5px] text-faint">Self-assessment drives the schedule, so be honest with “again” — it moves the card forward faster.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-3 flex items-center justify-between gap-3">
        <Link to={deckId ? `/flashcards/${deckId}` : '/flashcards'} className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
          <ArrowLeft className="size-3.5" /> Exit
        </Link>
        <span className="text-[12px] text-muted">
          {index + 1} / {items.length} · {current?.deck.title}
        </span>
        <Badge tone="neutral">{elapsed}s</Badge>
      </div>
      <ProgressBar value={(index / items.length) * 100} />

      <Card className="mt-4 min-h-[320px] p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-faint">Question</span>
          {current?.card.state.reps ? <Badge tone="neutral">seen {current.card.state.reps}×</Badge> : <Badge tone="accent">new card</Badge>}
        </div>
        <p className="mt-4 text-[20px] font-semibold leading-snug tracking-[-0.01em]">{current?.card.front}</p>
        {current?.card.hint && !flipped && <p className="mt-3 text-[12.5px] text-muted">Hint: {current.card.hint}</p>}

        {flipped ? (
          <div className="mt-6 border-t border-line pt-5">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-faint">Answer</span>
            <div className="mt-2">
              <Markdown text={current?.card.back ?? ''} />
            </div>
          </div>
        ) : (
          <div className="mt-10 flex justify-center">
            <Button variant="primary" onClick={() => setFlipped(true)}>
              <Eye /> Show answer <span className="ml-1 text-[11px] opacity-70">space</span>
            </Button>
          </div>
        )}
      </Card>

      {flipped && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RATINGS.map((rating, i) => (
            <button
              key={rating.id}
              type="button"
              onClick={() => rate(rating.id)}
              className={`flex h-14 flex-col items-center justify-center rounded-control text-[13.5px] font-semibold transition-colors ${rating.className}`}
            >
              {rating.label}
              <span className="text-[10.5px] font-normal opacity-80">
                {rating.hint} · {i + 1}
              </span>
            </button>
          ))}
        </div>
      )}

      <p className="mt-4 text-center text-[11.5px] text-faint">Space flips the card. Keys 1–4 rate it. Each rating is saved immediately.</p>
    </div>
  )
}
