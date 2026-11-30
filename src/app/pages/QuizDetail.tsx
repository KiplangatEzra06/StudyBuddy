import { ArrowLeft, Clock, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import type { Attempt, QuestionKind, QuizQuestion } from '../../shared/types'
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { quizzesApi, useAction, useQuiz } from '../lib/api'
import { plural, relativeTime } from '../lib/format'

interface Draft {
  kind: QuestionKind
  prompt: string
  options: string
  answer: string
  explanation: string
  topic: string
  points: number
}

const emptyDraft = (): Draft => ({ kind: 'mcq', prompt: '', options: '', answer: '', explanation: '', topic: '', points: 1 })

export function QuizDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { data, isLoading } = useQuiz(id)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [responses, setResponses] = useState<Record<string, string>>({})
  const [startedAt, setStartedAt] = useState(0)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [questionOpen, setQuestionOpen] = useState(false)
  const [draft, setDraft] = useState<Draft>(emptyDraft())
  const [confirmDelete, setConfirmDelete] = useState(false)

  const saveQuestion = useAction((input: { id: string; questions: Partial<QuizQuestion>[] }) => quizzesApi.replaceQuestions(input.id, input.questions), ['quiz', 'quizzes'])
  const removeQuiz = useAction(quizzesApi.remove, ['quizzes', 'dashboard'])
  const start = useAction(quizzesApi.start, ['quiz-history'])

  const quiz = data?.quiz
  const timeLimit = quiz?.timeLimitSec ?? null

  useEffect(() => {
    if (!attempt || !timeLimit) return
    const tick = () => {
      const left = timeLimit * 1000 - (Date.now() - startedAt)
      setRemaining(Math.max(0, Math.round(left / 1000)))
      if (left <= 0) void submitAttempt()
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, timeLimit, startedAt])

  const payloadFor = (question: Partial<QuizQuestion>) => ({
    kind: question.kind ?? 'mcq',
    prompt: question.prompt ?? '',
    options: question.options ?? [],
    answer: question.answer ?? '',
    explanation: question.explanation ?? null,
    topic: question.topic ?? null,
    points: question.points ?? 1,
  })

  const addQuestion = () => {
    if (!quiz) return
    const isMcq = draft.kind === 'mcq'
    const options = isMcq ? draft.options.split('|').map((option) => option.trim()).filter(Boolean) : []
    const answer = draft.kind === 'true_false' ? draft.answer || 'True' : draft.answer.trim()
    if (!draft.prompt.trim() || !answer) {
      toast('A question needs a prompt and an answer', 'danger')
      return
    }
    if (isMcq && (options.length < 2 || !options.some((option) => option.toLowerCase() === answer.toLowerCase()))) {
      toast('Add at least two options and use one exactly as the answer', 'danger')
      return
    }
    const existing = (quiz.questions ?? []).map(payloadFor)
    saveQuestion.mutate(
      {
        id: quiz.id,
        questions: [...existing, { kind: draft.kind, prompt: draft.prompt.trim(), options, answer, explanation: draft.explanation.trim() || null, topic: draft.topic.trim() || null, points: draft.points }],
      },
      {
        onSuccess: () => {
          setDraft(emptyDraft())
          setQuestionOpen(false)
          toast('Question added')
        },
        onError: (error) => toast(error instanceof Error ? error.message : 'Could not save the question', 'danger'),
      },
    )
  }

  const deleteQuestion = (questionId: string) => {
    if (!quiz) return
    saveQuestion.mutate({ id: quiz.id, questions: quiz.questions.filter((question) => question.id !== questionId).map(payloadFor) })
  }

  async function submitAttempt() {
    if (!attempt || submitting) return
    setSubmitting(true)
    try {
      const answers = attempt.questions.map((question) => ({ questionId: question.id, response: responses[question.id] ?? '' }))
      await quizzesApi.submit(attempt.id, answers, Date.now() - startedAt)
      toast('Attempt submitted')
      navigate(`/attempts/${attempt.id}`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not submit the attempt', 'danger')
    } finally {
      setSubmitting(false)
    }
  }

  if (isLoading) return <Skeleton className="h-72" />
  if (!quiz) return <p className="text-[13px] text-muted">This quiz is not available.</p>

  if (attempt) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Attempt in progress</p>
            <h1 className="text-[20px] font-semibold tracking-[-0.01em]">{quiz.title}</h1>
          </div>
          {remaining !== null && (
            <Badge tone={remaining < 60 ? 'danger' : 'neutral'}>
              <Clock className="size-3" /> {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
            </Badge>
          )}
        </div>

        <div className="space-y-3">
          {attempt.questions.map((question, index) => (
            <Card key={question.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[14px] font-medium leading-snug">
                  {index + 1}. {question.prompt}
                </p>
                <Badge tone="neutral">
                  {question.kind === 'mcq' ? 'Multiple choice' : question.kind === 'true_false' ? 'True / false' : 'Short answer'}
                </Badge>
              </div>
              <div className="mt-3">
                {question.kind === 'mcq' && (
                  <div className="space-y-1.5">
                    {question.options.map((option) => (
                      <label key={option} className={`flex cursor-pointer items-center gap-2.5 rounded-control border p-2.5 text-[13px] transition-colors ${responses[question.id] === option ? 'border-accent bg-accent-soft/50' : 'border-line hover:bg-surface-2'}`}>
                        <input
                          type="radio"
                          name={question.id}
                          value={option}
                          checked={responses[question.id] === option}
                          onChange={() => setResponses({ ...responses, [question.id]: option })}
                          className="accent-accent"
                        />
                        {option}
                      </label>
                    ))}
                  </div>
                )}
                {question.kind === 'true_false' && (
                  <div className="flex gap-2">
                    {['True', 'False'].map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setResponses({ ...responses, [question.id]: option })}
                        className={`h-9 flex-1 rounded-control border text-[13px] font-medium ${responses[question.id] === option ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:bg-surface-2'}`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                )}
                {question.kind === 'short_answer' && (
                  <Textarea
                    value={responses[question.id] ?? ''}
                    onChange={(e) => setResponses({ ...responses, [question.id]: e.target.value })}
                    className="min-h-[80px]"
                    placeholder="Answer in your own words"
                  />
                )}
              </div>
            </Card>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] text-muted">Short answers are marked for review; objective questions are graded instantly.</p>
          <Button variant="primary" onClick={submitAttempt} loading={submitting}>
            Submit attempt
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <Link to="/quizzes" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> All quizzes
      </Link>
      <PageHeader
        title={quiz.title}
        subtitle={`${quiz.courseTitle ?? 'No course'} · ${plural(quiz.questionCount, 'question')} · ${quiz.timeLimitSec ? `${Math.round(quiz.timeLimitSec / 60)} minute limit` : 'untimed'} · ${plural(quiz.attempts, 'attempt')}`}
        actions={
          <>
            <Button
              variant="primary"
              disabled={quiz.questions.length === 0}
              onClick={() =>
                start.mutate(quiz.id, {
                  onSuccess: (result) => {
                    setAttempt(result.attempt)
                    setStartedAt(Date.now())
                    setResponses({})
                  },
                })
              }
              loading={start.isPending}
            >
              Start attempt
            </Button>
            <Button variant="ghost" className="text-danger hover:bg-danger-soft" aria-label="Delete quiz" onClick={() => setConfirmDelete(true)}>
              <Trash2 />
            </Button>
          </>
        }
      />
      {quiz.description && <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted">{quiz.description}</p>}

      {quiz.attempts > 0 && (quiz.topics?.length ?? 0) > 0 && (
        <Card className="p-4">
          <h2 className="text-[13px] font-semibold">Topic performance across attempts</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {quiz.topics?.map((topic) => (
              <li key={topic.topic} className="flex items-center gap-2 text-[12.5px]">
                <span className="min-w-0 flex-1 truncate">{topic.topic}</span>
                <span className="text-[11.5px] text-muted">
                  {topic.correct}/{topic.answered} correct
                </span>
                <Badge tone={topic.answered === 0 ? 'neutral' : topic.correct / Math.max(1, topic.answered) >= 0.7 ? 'success' : 'warning'}>
                  {topic.answered ? `${Math.round((topic.correct / topic.answered) * 100)}%` : '—'}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-[14px] font-semibold">Questions</h2>
        <Button size="sm" onClick={() => setQuestionOpen(true)}>
          <Plus /> Add question
        </Button>
      </div>

      {quiz.questions.length === 0 ? (
        <Card>
          <EmptyState title="No questions yet" description="Add multiple choice, true/false or short answer questions. Every question can be tagged with a topic." action={<Button variant="primary" onClick={() => setQuestionOpen(true)}>Add the first question</Button>} />
        </Card>
      ) : (
        <div className="space-y-2">
          {quiz.questions.map((question, index) => (
            <Card key={question.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[13.5px] font-medium leading-snug">
                  {index + 1}. {question.prompt}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  {question.topic && <Badge tone="accent">{question.topic}</Badge>}
                  <Badge tone="neutral">{question.kind === 'mcq' ? 'MCQ' : question.kind === 'true_false' ? 'T/F' : 'Short'}</Badge>
                  <Button variant="ghost" size="icon-sm" aria-label="Delete question" onClick={() => deleteQuestion(question.id)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
              {question.options.length > 0 && (
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {question.options.map((option) => (
                    <li key={option} className={`rounded-tile px-2 py-1 text-[12.5px] ${option.toLowerCase() === question.answer?.toLowerCase() ? 'bg-success-soft text-success' : 'bg-surface-2 text-muted'}`}>
                      {option}
                    </li>
                  ))}
                </ul>
              )}
              {question.kind !== 'mcq' && <p className="mt-2 text-[12.5px] text-success">Answer: {question.answer}</p>}
              {question.explanation && <p className="mt-1 text-[12px] text-muted">{question.explanation}</p>}
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={questionOpen}
        onClose={() => setQuestionOpen(false)}
        title="Add a question"
        footer={
          <>
            <Button onClick={() => setQuestionOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={addQuestion} loading={saveQuestion.isPending}>
              Add question
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Question type">
            <Select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as QuestionKind })}>
              <option value="mcq">Multiple choice</option>
              <option value="true_false">True / false</option>
              <option value="short_answer">Short answer (needs review)</option>
            </Select>
          </Field>
          <Field label="Prompt">
            <Textarea value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} className="min-h-[72px]" placeholder="Which component binds information across modalities?" />
          </Field>
          {draft.kind === 'mcq' && (
            <Field label="Options" hint="Separate with a pipe character: option | option | option">
              <Input value={draft.options} onChange={(e) => setDraft({ ...draft, options: e.target.value })} placeholder="Central executive | Episodic buffer | Phonological loop" />
            </Field>
          )}
          <Field label={draft.kind === 'short_answer' ? 'Model answer' : 'Correct answer'} hint={draft.kind === 'short_answer' ? 'Used as a reference when you review the answer.' : ''}>
            {draft.kind === 'true_false' ? (
              <Select value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })}>
                <option value="">Choose…</option>
                <option value="True">True</option>
                <option value="False">False</option>
              </Select>
            ) : (
              <Input value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} placeholder={draft.kind === 'mcq' ? 'Episodic buffer' : 'A concise model answer'} />
            )}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Topic">
              <Input value={draft.topic} onChange={(e) => setDraft({ ...draft, topic: e.target.value })} placeholder="Working memory" />
            </Field>
            <Field label="Points">
              <Input type="number" min={1} max={20} value={draft.points} onChange={(e) => setDraft({ ...draft, points: Math.max(1, Number(e.target.value) || 1) })} />
            </Field>
          </div>
          <Field label="Explanation" hint="Shown after submitting.">
            <Textarea value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} className="min-h-[56px]" />
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => removeQuiz.mutate(quiz.id, { onSuccess: () => navigate('/quizzes') })}
        loading={removeQuiz.isPending}
        title={`Delete ${quiz.title}?`}
        description={`The quiz, its ${quiz.questionCount} questions and all attempt history are deleted.`}
      />

      <p className="text-[11.5px] text-faint">Last updated {relativeTime(quiz.updatedAt)}.</p>
    </div>
  )
}
