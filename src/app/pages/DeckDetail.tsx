import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, PageHeader, Skeleton, Textarea, useToast } from '../components/ui'
import { decksApi, useAction, useDeck } from '../lib/api'
import { relativeTime } from '../lib/format'

export function DeckDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { data, isLoading } = useDeck(id)
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [hint, setHint] = useState('')
  const [confirmCard, setConfirmCard] = useState<string | null>(null)
  const [confirmDeck, setConfirmDeck] = useState(false)

  const add = useAction((input: { id: string; cards: { front: string; back: string; hint?: string | null }[] }) => decksApi.addCards(input.id, input.cards), ['deck', 'decks', 'me'])
  const removeCard = useAction(decksApi.removeCard, ['deck', 'decks', 'me'])
  const removeDeck = useAction(decksApi.remove, ['decks', 'me', 'dashboard'])

  if (isLoading) return <Skeleton className="h-64" />
  if (!data) return <p className="text-[13px] text-muted">This deck is not available.</p>
  const { deck, cards } = data

  const submit = () => {
    if (!front.trim() || !back.trim()) return
    add.mutate(
      { id: deck.id, cards: [{ front: front.trim(), back: back.trim(), hint: hint.trim() || null }] },
      {
        onSuccess: () => {
          setFront('')
          setBack('')
          setHint('')
          toast('Card added')
        },
      },
    )
  }

  return (
    <div className="space-y-5">
      <Link to="/flashcards" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> All decks
      </Link>
      <PageHeader
        title={deck.title}
        subtitle={`${deck.cardCount} cards · ${deck.dueCount} due · ${deck.courseTitle ?? 'No course'}`}
        actions={
          <>
            <Link to={`/flashcards/review?deckId=${deck.id}`}>
              <Button variant="primary">Start review</Button>
            </Link>
            <Button variant="ghost" className="text-danger hover:bg-danger-soft" aria-label="Delete deck" onClick={() => setConfirmDeck(true)}>
              <Trash2 />
            </Button>
          </>
        }
      />
      {deck.description && <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted">{deck.description}</p>}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <Card className="divide-y divide-line">
          {cards.length === 0 ? (
            <EmptyState title="No cards yet" description="Add your first question and answer on the right." />
          ) : (
            cards.map((card, index) => (
              <div key={card.id} className="group flex items-start gap-3 p-4">
                <span className="mt-0.5 w-5 shrink-0 text-right text-[11px] text-faint">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{card.front}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{card.back}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {card.state.reps > 0 ? (
                      <>
                        <Badge tone="success">interval {Math.round(card.state.intervalDays)}d</Badge>
                        <Badge tone="neutral">
                          {card.state.correct}✓ {card.state.incorrect}✗
                        </Badge>
                        {card.state.lastReviewedAt && <span className="text-[10.5px] text-faint">last {relativeTime(card.state.lastReviewedAt)}</span>}
                      </>
                    ) : (
                      <Badge tone="neutral">new</Badge>
                    )}
                    {card.hint && <span className="text-[10.5px] text-faint">hint: {card.hint}</span>}
                    <span className="text-[10.5px] text-faint">{card.state.dueAt && card.state.dueAt <= Date.now() ? ' · due now' : ''}</span>
                  </div>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label="Delete card" onClick={() => setConfirmCard(card.id)}>
                  <Trash2 />
                </Button>
              </div>
            ))
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-[14px] font-semibold">Add a card</h2>
          <div className="mt-3 space-y-3">
            <Field label="Question">
              <Textarea value={front} onChange={(e) => setFront(e.target.value)} className="min-h-[64px]" placeholder="What is the phonological loop?" />
            </Field>
            <Field label="Answer">
              <Textarea value={back} onChange={(e) => setBack(e.target.value)} className="min-h-[80px]" placeholder="A short-term store for verbal material…" />
            </Field>
            <Field label="Hint" hint="Optional nudge shown before the answer.">
              <Input value={hint} onChange={(e) => setHint(e.target.value)} />
            </Field>
            <Button variant="primary" className="w-full" onClick={submit} loading={add.isPending} disabled={!front.trim() || !back.trim()}>
              <Plus /> Add card
            </Button>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(confirmCard)}
        onClose={() => setConfirmCard(null)}
        onConfirm={() => confirmCard && removeCard.mutate(confirmCard, { onSuccess: () => { setConfirmCard(null); toast('Card deleted') } })}
        loading={removeCard.isPending}
        title="Delete this card?"
        description="Its review history is deleted with it."
      />
      <ConfirmDialog
        open={confirmDeck}
        onClose={() => setConfirmDeck(false)}
        onConfirm={() => removeDeck.mutate(deck.id, { onSuccess: () => navigate('/flashcards') })}
        loading={removeDeck.isPending}
        title={`Delete ${deck.title}?`}
        description="Every card and its review history is deleted."
      />
    </div>
  )
}
