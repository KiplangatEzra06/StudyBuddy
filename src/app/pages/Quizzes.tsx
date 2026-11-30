import { ListChecks, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { AiContentGenerator } from '../components/AiContentGenerator'
import { quizzesApi, useAction, useCourses, useQuizHistory, useQuizzes } from '../lib/api'
import { relativeTime } from '../lib/format'

export function Quizzes() {
  const { data, isLoading } = useQuizzes()
  const { data: courses } = useCourses()
  const { data: history } = useQuizHistory()
  const [open, setOpen] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [courseId, setCourseId] = useState('')
  const [timed, setTimed] = useState('')
  const navigate = useNavigate()
  const toast = useToast()
  const create = useAction(quizzesApi.create, ['quizzes', 'dashboard'])

  const submit = () => {
    if (!title.trim()) return
    create.mutate(
      { title: title.trim(), description: description.trim() || null, courseId: courseId || null, timeLimitSec: timed ? Number(timed) * 60 : null },
      {
        onSuccess: (result) => {
          toast('Quiz created — add questions next')
          setOpen(false)
          navigate(`/quizzes/${result.quiz.id}`)
        },
      },
    )
  }

  return (
    <div>
      <PageHeader
        title="Quizzes"
        subtitle="Multiple choice, true/false and short answer. Objective answers are graded automatically; short answers wait for review."
        actions={
          <>
            <Button onClick={() => setGenerating(true)}>
              <Sparkles /> Generate with AI
            </Button>
            <Button variant="primary" onClick={() => setOpen(true)}>
              <Plus /> New quiz
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="mt-5 space-y-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <Card className="mt-5">
          <EmptyState
            icon={<ListChecks />}
            title="No quizzes yet"
            description="Build a quiz from your materials to practise retrieval and see topic-level accuracy. You can add questions right after creating it."
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                Create a quiz
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="mt-5 space-y-2">
          {data?.items.map((quiz) => (
            <Card key={quiz.id} className="flex flex-wrap items-center gap-3 p-4">
              <Link to={`/quizzes/${quiz.id}`} className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{quiz.title}</p>
                <p className="mt-0.5 text-[12px] text-muted">
                  {quiz.courseTitle ?? 'No course'} · {quiz.questionCount} questions
                  {quiz.timeLimitSec ? ` · ${Math.round(quiz.timeLimitSec / 60)} min` : ' · untimed'}
                  {quiz.lastAttemptAt ? ` · last attempt ${relativeTime(quiz.lastAttemptAt)}` : ''}
                </p>
              </Link>
              {quiz.bestScore !== null ? <Badge tone={quiz.bestScore >= 70 ? 'success' : 'warning'}>Best {quiz.bestScore}%</Badge> : <Badge tone="neutral">Not attempted</Badge>}
              <Link to={`/quizzes/${quiz.id}`}>
                <Button size="sm" variant="primary">
                  {quiz.questionCount ? 'Open' : 'Add questions'}
                </Button>
              </Link>
            </Card>
          ))}
        </div>
      )}

      {(history?.items.length ?? 0) > 0 && (
        <Card className="mt-5 p-5">
          <h2 className="text-[14px] font-semibold">Recent attempts</h2>
          <ul className="mt-3 divide-y divide-line">
            {history?.items.slice(0, 8).map((attempt) => (
              <li key={attempt.id} className="flex items-center gap-3 py-2.5">
                <Link to={`/attempts/${attempt.id}`} className="min-w-0 flex-1 truncate text-[13px] hover:underline">
                  {attempt.quizTitle}
                </Link>
                {attempt.needsReview > 0 && <Badge tone="warning">{attempt.needsReview} to review</Badge>}
                <span className="text-[12.5px] font-medium">{attempt.finishedAt ? `${attempt.percent}%` : 'In progress'}</span>
                <span className="w-20 text-right text-[11px] text-faint">{attempt.finishedAt ? relativeTime(attempt.finishedAt) : ''}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="New quiz"
        description="Create the shell first, then add questions. Every question can carry a topic so performance is grouped meaningfully."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!title.trim()}>
              Create quiz
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Quiz title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Memory models check" />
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
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="min-h-[64px]" />
          </Field>
          <Field label="Time limit" hint="Leave empty for an untimed session.">
            <Select value={timed} onChange={(e) => setTimed(e.target.value)}>
              <option value="">Untimed</option>
              <option value="5">5 minutes</option>
              <option value="10">10 minutes</option>
              <option value="20">20 minutes</option>
              <option value="30">30 minutes</option>
              <option value="60">60 minutes</option>
            </Select>
          </Field>
        </div>
      </Dialog>
      <AiContentGenerator
        kind="quiz"
        open={generating}
        courses={courses?.items ?? []}
        onClose={() => setGenerating(false)}
        onSaved={(id) => navigate(`/quizzes/${id}`)}
      />
    </div>
  )
}
