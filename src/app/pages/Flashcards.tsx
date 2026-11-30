import { Layers, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { ProgressBar } from '../components/bits'
import { AiContentGenerator } from '../components/AiContentGenerator'
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { decksApi, useAction, useCourses, useDecks, useMe } from '../lib/api'
import { relativeTime } from '../lib/format'

export function Flashcards() {
  const { data, isLoading } = useDecks()
  const { data: courses } = useCourses()
  const { data: me } = useMe()
  const [open, setOpen] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [courseId, setCourseId] = useState('')
  const [cardsText, setCardsText] = useState('')
  const navigate = useNavigate()
  const toast = useToast()
  const create = useAction(decksApi.create, ['decks', 'dashboard', 'me'])

  const submit = () => {
    if (!title.trim()) return
    const cards = cardsText
      .split('\n')
      .map((line) => line.split('|'))
      .filter((parts) => parts.length >= 2 && parts[0].trim() && parts[1].trim())
      .map((parts) => ({ front: parts[0].trim(), back: parts.slice(1).join('|').trim() }))
    create.mutate(
      { title: title.trim(), description: description.trim() || null, courseId: courseId || null, cards },
      {
        onSuccess: (result) => {
          toast('Deck created')
          setOpen(false)
          setTitle('')
          setDescription('')
          setCardsText('')
          navigate(`/flashcards/${result.deck.id}`)
        },
      },
    )
  }

  return (
    <div>
      <PageHeader
        title="Flashcards"
        subtitle="Spaced repetition with explicit self-assessment. Rate each card again / hard / good / easy."
        actions={
          <>
            {me && me.badges.dueCards > 0 && (
              <Link to="/flashcards/review">
                <Button variant="primary">Review {me.badges.dueCards} due</Button>
              </Link>
            )}
            <Button onClick={() => setGenerating(true)}>
              <Sparkles /> Generate with AI
            </Button>
            <Button onClick={() => setOpen(true)}>
              <Plus /> New deck
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <Card className="mt-5">
          <EmptyState
            icon={<Layers />}
            title="No decks yet"
            description="A deck holds question/answer cards. Add cards manually, or create a quiz from the same material."
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                Create a deck
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {data?.items.map((deck) => (
            <Card key={deck.id} className="p-5">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/flashcards/${deck.id}`} className="min-w-0">
                  <p className="truncate text-[15px] font-semibold">{deck.title}</p>
                  <p className="mt-0.5 truncate text-[12px] text-muted">{deck.courseTitle ?? 'No course'}{deck.lastStudiedAt ? ` · studied ${relativeTime(deck.lastStudiedAt)}` : ''}</p>
                </Link>
                {deck.dueCount > 0 && <Badge tone="accent">{deck.dueCount} due</Badge>}
              </div>
              <p className="mt-2 line-clamp-2 min-h-[34px] text-[12.5px] leading-relaxed text-muted">{deck.description ?? 'No description.'}</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  ['New', deck.newCount],
                  ['Learning', Math.max(0, deck.cardCount - deck.learnedCount - deck.newCount)],
                  ['Learned', deck.learnedCount],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <p className="text-[15px] font-semibold leading-none">{value as number}</p>
                    <p className="mt-1 text-[10.5px] uppercase tracking-[0.04em] text-faint">{label as string}</p>
                  </div>
                ))}
              </div>
              <ProgressBar value={deck.mastery} tone="success" className="mt-3" />
              <div className="mt-3 flex items-center justify-between">
                <Link to={`/flashcards/${deck.id}`} className="text-[12.5px] font-medium text-muted hover:text-fg">
                  {deck.cardCount} cards
                </Link>
                {deck.dueCount > 0 ? (
                  <Link to={`/flashcards/review?deckId=${deck.id}`}>
                    <Button size="sm" variant="primary">
                      Review
                    </Button>
                  </Link>
                ) : (
                  <Link to={`/flashcards/review?deckId=${deck.id}`}>
                    <Button size="sm">Practise</Button>
                  </Link>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <p className="mt-6 flex items-start gap-2 rounded-control bg-surface-2/70 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
        <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent" />
        Cards are scheduled from your own ratings, not from AI. Ratings you give are saved immediately, so leaving a session never loses progress.
      </p>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="New deck"
        description="Add cards now with one per line in the form `question | answer`, or leave it empty and add cards later."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!title.trim()}>
              Create deck
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Deck title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Memory models" />
          </Field>
          <Field label="Course">
            <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">No course</option>
              {courses?.items.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this deck covers" />
          </Field>
          <Field label="Cards" hint="One card per line: question | answer">
            <Textarea value={cardsText} onChange={(e) => setCardsText(e.target.value)} className="min-h-[140px] font-mono text-[12.5px]" placeholder={'What is working memory? | A limited-capacity system for holding and manipulating information'} />
          </Field>
        </div>
      </Dialog>
      <AiContentGenerator
        kind="flashcards"
        open={generating}
        courses={courses?.items ?? []}
        onClose={() => setGenerating(false)}
        onSaved={(id) => navigate(`/flashcards/${id}`)}
      />
    </div>
  )
}
