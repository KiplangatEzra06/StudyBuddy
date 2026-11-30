import { useEffect, useRef, useState } from 'react'

import type { ContentGenerationInput, Course, GeneratedContent } from '../../shared/types'
import { Button, Card, Dialog, Field, Input, Select, Textarea, useToast } from './ui'
import { aiContentApi, decksApi, notesApi, quizzesApi, useAction } from '../lib/api'

type Props = {
  kind: ContentGenerationInput['kind']
  open: boolean
  courses: Course[]
  initialCourseId?: string
  onClose: () => void
  onSaved: (id: string, courseId: string) => void
}

type GeneratedQuizQuestion = Extract<GeneratedContent, { kind: 'quiz' }>['content']['questions'][number]
type GeneratedCard = Extract<GeneratedContent, { kind: 'flashcards' }>['content']['cards'][number]

const LABELS = {
  note: { title: 'Generate study notes', description: 'Create a source-grounded note draft. Review and edit it before saving.' },
  flashcards: { title: 'Generate flashcards', description: 'Create source-grounded question and answer cards. Edit or remove individual cards before saving.' },
  quiz: { title: 'Generate quiz', description: 'Create a source-grounded quiz. Review and edit every question before saving.' },
} as const

export function AiContentGenerator({ kind, open, courses, initialCourseId, onClose, onSaved }: Props) {
  const [courseId, setCourseId] = useState(initialCourseId ?? '')
  const [topic, setTopic] = useState('')
  const [count, setCount] = useState(kind === 'note' ? 6 : 8)
  const [difficulty, setDifficulty] = useState<ContentGenerationInput['difficulty']>('intermediate')
  const [draft, setDraft] = useState<GeneratedContent | null>(null)
  const [noteTags, setNoteTags] = useState('')
  const generationId = useRef(0)
  const toast = useToast()

  const generate = useAction(aiContentApi.generate, [])
  const saveNote = useAction(notesApi.create, ['notes', 'dashboard'])
  const saveDeck = useAction(decksApi.create, ['decks', 'dashboard', 'me'])
  const saveQuiz = useAction(quizzesApi.create, ['quizzes', 'dashboard'])

  useEffect(() => {
    if (!open) return
    setCourseId(initialCourseId ?? '')
    setTopic('')
    setCount(kind === 'note' ? 6 : 8)
    setDifficulty('intermediate')
    setDraft(null)
    setNoteTags('')
  }, [open, initialCourseId, kind])

  const close = () => {
    generationId.current++
    setDraft(null)
    setNoteTags('')
    generate.reset()
    saveNote.reset()
    saveDeck.reset()
    saveQuiz.reset()
    onClose()
  }

  const discardDraft = () => {
    setDraft(null)
    setNoteTags('')
    generate.reset()
    saveNote.reset()
    saveDeck.reset()
    saveQuiz.reset()
  }

  const selectedCourse = courses.find((course) => course.id === courseId)

  const requestGeneration = () => {
    if (!courseId || topic.trim().length < 2 || generate.isPending || draft) return
    const requestId = ++generationId.current
    generate.mutate(
      { kind, courseId, topic: topic.trim(), count, difficulty },
      {
        onSuccess: ({ result }) => {
          if (requestId !== generationId.current) return
          setDraft(result)
          if (result.kind === 'note') setNoteTags(result.content.tags.join(', '))
          toast('Draft ready to review')
        },
      },
    )
  }

  const save = () => {
    if (!draft || draft.kind !== kind || generate.isPending) return
    if (draft.kind === 'note') {
      saveNote.mutate(
        {
          title: draft.content.title,
          body: draft.content.body,
          courseId,
          tags: [...new Set([topic.trim(), ...noteTags.split(',').map((tag) => tag.trim())].filter(Boolean))].slice(0, 8),
        },
        { onSuccess: ({ note }) => { toast('AI note saved'); onSaved(note.id, courseId); close() } },
      )
    } else if (draft.kind === 'flashcards') {
      saveDeck.mutate(
        {
          title: draft.content.title,
          description: [topic.trim(), draft.content.description].filter(Boolean).join(' · ').slice(0, 400),
          courseId,
          cards: draft.content.cards.map((card) => ({ ...card, tags: [topic.trim()] })),
        },
        { onSuccess: ({ deck }) => { toast('AI deck saved'); onSaved(deck.id, courseId); close() } },
      )
    } else {
      saveQuiz.mutate(
        {
          title: draft.content.title,
          description: draft.content.description,
          courseId,
          questions: draft.content.questions.map((question) => ({ ...question, topic: topic.trim() })),
        },
        { onSuccess: ({ quiz }) => { toast('AI quiz saved'); onSaved(quiz.id, courseId); close() } },
      )
    }
  }

  const patchCard = (index: number, patch: Partial<GeneratedCard>) => {
    if (!draft || draft.kind !== 'flashcards') return
    setDraft({
      ...draft,
      content: { ...draft.content, cards: draft.content.cards.map((card, i) => i === index ? { ...card, ...patch } : card) },
    })
  }

  const patchQuestion = (index: number, patch: Partial<GeneratedQuizQuestion>) => {
    if (!draft || draft.kind !== 'quiz') return
    setDraft({
      ...draft,
      content: { ...draft.content, questions: draft.content.questions.map((question, i) => i === index ? { ...question, ...patch } : question) },
    })
  }

  const isSaving = saveNote.isPending || saveDeck.isPending || saveQuiz.isPending
  const saveError = saveNote.error ?? saveDeck.error ?? saveQuiz.error

  return (
    <Dialog
      open={open}
      onClose={close}
      title={LABELS[kind].title}
      description={LABELS[kind].description}
      width={720}
      footer={
        <>
          <Button onClick={close} disabled={isSaving}>Cancel</Button>
          {draft && (
            <Button variant="ghost" disabled={isSaving} onClick={discardDraft}>
              Discard draft
            </Button>
          )}
          {draft ? (
            <Button variant="primary" onClick={save} loading={isSaving} disabled={
              draft.kind === 'note'
                ? !draft.content.title.trim() || !draft.content.body.trim()
                : draft.kind === 'flashcards'
                  ? !draft.content.title.trim() || draft.content.cards.length === 0
                  : !draft.content.title.trim() || draft.content.questions.length === 0
            }>
              Save to {kind === 'note' ? 'Notes' : kind === 'flashcards' ? 'Flashcards' : 'Quizzes'}
            </Button>
          ) : (
            <Button variant="primary" onClick={requestGeneration} loading={generate.isPending} disabled={!courseId || topic.trim().length < 2}>
              Generate draft
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {!draft && (
          <>
            <Field label="Course">
              <Select value={courseId} onChange={(event) => { setCourseId(event.target.value); setTopic('') }}>
                <option value="">Choose a course</option>
                {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
              </Select>
            </Field>
            <Field label="Topic" hint="Use a course topic or enter a specific concept from the approved materials.">
              <Input
                list={`ai-topic-${kind}`}
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder="e.g. working memory"
              />
              <datalist id={`ai-topic-${kind}`}>
                {(selectedCourse?.topics ?? []).map((item) => <option key={item} value={item} />)}
              </datalist>
            </Field>
            {kind !== 'note' && (
              <Field label={kind === 'quiz' ? 'Number of questions' : 'Number of cards'}>
                <Input type="number" min={3} max={20} value={count} onChange={(event) => setCount(Math.min(20, Math.max(3, Number(event.target.value) || 3)))} />
              </Field>
            )}
            <Field label="Difficulty">
              <Select value={difficulty} onChange={(event) => setDifficulty(event.target.value as ContentGenerationInput['difficulty'])}>
                <option value="introductory">Introductory</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </Select>
            </Field>
            <p className="rounded-control bg-surface-2/70 p-3 text-[12px] leading-relaxed text-muted">
              Generation uses only course passages whose owners have explicitly allowed AI processing. Manage this permission in each material's details.
            </p>
            {generate.error && <p role="alert" className="text-[12.5px] text-danger">{generate.error.message}</p>}
          </>
        )}

        {draft?.kind === 'note' && (
          <>
            <Field label="Title"><Input value={draft.content.title} onChange={(event) => setDraft({ ...draft, content: { ...draft.content, title: event.target.value } })} /></Field>
            <Field label="Tags" hint="The selected topic is also added automatically."><Input value={noteTags} onChange={(event) => setNoteTags(event.target.value)} /></Field>
            <Field label="Note content">
              <Textarea className="min-h-[320px]" value={draft.content.body} onChange={(event) => setDraft({ ...draft, content: { ...draft.content, body: event.target.value } })} />
            </Field>
          </>
        )}

        {draft?.kind === 'flashcards' && (
          <>
            <Field label="Deck title"><Input value={draft.content.title} onChange={(event) => setDraft({ ...draft, content: { ...draft.content, title: event.target.value } })} /></Field>
            <Field label="Description"><Input value={draft.content.description} onChange={(event) => setDraft({ ...draft, content: { ...draft.content, description: event.target.value } })} /></Field>
            <div className="space-y-2">
              {draft.content.cards.map((card, index) => (
                <Card key={index} className="space-y-2 p-3">
                  <div className="flex items-center justify-between text-[12px] font-medium">
                    <span>Card {index + 1}</span>
                    <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, content: { ...draft.content, cards: draft.content.cards.filter((_, i) => i !== index) } })}>Remove</Button>
                  </div>
                  <Field label="Question"><Input value={card.front} onChange={(event) => patchCard(index, { front: event.target.value })} /></Field>
                  <Field label="Answer"><Textarea value={card.back} onChange={(event) => patchCard(index, { back: event.target.value })} /></Field>
                  <Field label="Hint"><Input value={card.hint ?? ''} onChange={(event) => patchCard(index, { hint: event.target.value || null })} /></Field>
                </Card>
              ))}
            </div>
          </>
        )}

        {draft?.kind === 'quiz' && (
          <>
            <Field label="Quiz title"><Input value={draft.content.title} onChange={(event) => setDraft({ ...draft, content: { ...draft.content, title: event.target.value } })} /></Field>
            <Field label="Description"><Textarea value={draft.content.description} onChange={(event) => setDraft({ ...draft, content: { ...draft.content, description: event.target.value } })} /></Field>
            <div className="space-y-2">
              {draft.content.questions.map((question, index) => (
                <Card key={index} className="space-y-2 p-3">
                  <div className="flex items-center justify-between text-[12px] font-medium">
                    <span>Question {index + 1}</span>
                    <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, content: { ...draft.content, questions: draft.content.questions.filter((_, i) => i !== index) } })}>Remove</Button>
                  </div>
                  <Field label="Type">
                    <Select value={question.kind} onChange={(event) => patchQuestion(index, { kind: event.target.value as GeneratedQuizQuestion['kind'] })}>
                      <option value="mcq">Multiple choice</option>
                      <option value="true_false">True / false</option>
                      <option value="short_answer">Short answer</option>
                    </Select>
                  </Field>
                  <Field label="Prompt"><Textarea value={question.prompt} onChange={(event) => patchQuestion(index, { prompt: event.target.value })} /></Field>
                  {question.kind === 'mcq' && <Field label="Options" hint="Separate options with |"><Input value={question.options.join(' | ')} onChange={(event) => patchQuestion(index, { options: event.target.value.split('|').map((option) => option.trim()).filter(Boolean) })} /></Field>}
                  <Field label="Correct answer"><Input value={question.answer} onChange={(event) => patchQuestion(index, { answer: event.target.value })} /></Field>
                  <Field label="Explanation"><Textarea value={question.explanation} onChange={(event) => patchQuestion(index, { explanation: event.target.value })} /></Field>
                  <Field label="Topic"><Input value={question.topic} onChange={(event) => patchQuestion(index, { topic: event.target.value })} /></Field>
                </Card>
              ))}
            </div>
          </>
        )}

        {saveError && <p role="alert" className="text-[12.5px] text-danger">{saveError.message}</p>}
      </div>
    </Dialog>
  )
}
