import { ArrowLeft, CalendarClock, FileSearch, Pencil, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { ProgressBar, StatTile } from '../components/bits'
import { assignmentsApi, coursesApi, useAction, useAssignments, useCourse, useDecks, useDocuments, useNotes, useQuizzes } from '../lib/api'
import { dueLabel, plural, relativeTime } from '../lib/format'

const TABS = ['Overview', 'Materials', 'Notes', 'Flashcards', 'Quizzes', 'Assignments', 'Exams'] as const
type Tab = (typeof TABS)[number]

export function CourseDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { data, isLoading } = useCourse(id)
  const [tab, setTab] = useState<Tab>('Overview')
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [form, setForm] = useState({ title: '', code: '', term: '', instructor: '', description: '', topics: '', color: '#6d5efc' })

  const documents = useDocuments({ courseId: id })
  const notes = useNotes({ courseId: id })
  const decks = useDecks(id)
  const quizzes = useQuizzes(id)
  const assignments = useAssignments(id)

  const update = useAction((input: { id: string; patch: Record<string, unknown> }) => coursesApi.update(input.id, input.patch), ['course', 'courses', 'dashboard'])
  const remove = useAction(coursesApi.remove, ['courses', 'dashboard'])
  const complete = useAction((input: { id: string; status: string }) => assignmentsApi.update(input.id, { status: input.status }), ['assignments', 'course'])

  useEffect(() => {
    if (!data) return
    const course = data.course
    setForm({
      title: course.title,
      code: course.code ?? '',
      term: course.term ?? '',
      instructor: course.instructor ?? '',
      description: course.description ?? '',
      topics: course.topics.join(', '),
      color: course.color,
    })
  }, [data])

  if (isLoading) return <Skeleton className="h-64" />
  if (!data) return <p className="text-[13px] text-muted">This course is not available.</p>
  const course = data.course

  const save = () =>
    update.mutate(
      {
        id: course.id,
        patch: {
          title: form.title.trim(),
          code: form.code.trim() || null,
          term: form.term.trim() || null,
          instructor: form.instructor.trim() || null,
          description: form.description.trim() || null,
          topics: form.topics.split(',').map((topic) => topic.trim()).filter(Boolean),
          color: form.color,
        },
      },
      { onSuccess: () => { setEditing(false); toast('Course updated') } },
    )

  return (
    <div className="space-y-5">
      <Link to="/courses" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> All courses
      </Link>
      <PageHeader
        title={course.title}
        subtitle={[course.code, course.term, course.instructor].filter(Boolean).join(' · ') || 'No course details yet'}
        actions={
          <>
            <Link to={`/tutor?course=${course.id}`}>
              <Button>
                <Sparkles /> Tutor
              </Button>
            </Link>
            <Button onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          </>
        }
      />
      {course.description && <p className="max-w-3xl text-[13.5px] leading-relaxed text-muted">{course.description}</p>}
      {course.topics.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {course.topics.map((topic) => (
            <Badge key={topic} tone="accent">
              {topic}
            </Badge>
          ))}
        </div>
      )}

      <Card className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-5">
        <StatTile label="Materials" value={course.counts.documents} />
        <StatTile label="Notes" value={course.counts.notes} />
        <StatTile label="Cards due" value={course.counts.dueCards} note={`${course.counts.cards} total`} tone={course.counts.dueCards > 0 ? 'accent' : undefined} />
        <StatTile label="Open assignments" value={course.counts.openAssignments} />
        <StatTile label="Verified papers" value={`${course.counts.verifiedExams}/${course.counts.exams}`} tone={course.counts.verifiedExams >= 3 ? 'success' : undefined} />
      </Card>

      <div className="scrollbar-thin -mx-1 flex gap-1 overflow-x-auto px-1">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-[12.5px] font-medium transition-colors ${tab === item ? 'bg-accent text-white' : 'text-muted hover:bg-surface-2'}`}
          >
            {item}
          </button>
        ))}
      </div>

      {tab === 'Overview' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="p-5">
            <h2 className="text-[14px] font-semibold">This week</h2>
            {assignments.data?.items.filter((assignment) => assignment.status !== 'done').length ? (
              <ul className="mt-3 space-y-2">
                {assignments.data.items
                  .filter((assignment) => assignment.status !== 'done')
                  .slice(0, 4)
                  .map((assignment) => {
                    const due = dueLabel(assignment.dueAt)
                    return (
                      <li key={assignment.id} className="flex items-center gap-2 text-[13px]">
                        <span className="min-w-0 flex-1 truncate">{assignment.title}</span>
                        <Badge tone={due.tone === 'danger' ? 'danger' : due.tone === 'warning' ? 'warning' : 'neutral'}>{due.label}</Badge>
                      </li>
                    )
                  })}
              </ul>
            ) : (
              <p className="mt-3 text-[12.5px] text-muted">No open assignments for this course.</p>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="text-[14px] font-semibold">Recent materials</h2>
            {documents.data?.items.length ? (
              <ul className="mt-3 space-y-2">
                {documents.data.items.slice(0, 4).map((document) => (
                  <li key={document.id}>
                    <Link to={`/materials/${document.id}`} className="flex items-center gap-2 text-[13px] hover:underline">
                      <span className="min-w-0 flex-1 truncate">{document.title}</span>
                      <span className="text-[11px] text-faint">{relativeTime(document.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[12.5px] text-muted">No materials uploaded yet.</p>
            )}
            <Link to={`/materials?courseId=${course.id}`} className="mt-3 inline-block text-[12.5px] font-medium text-accent hover:underline">
              Open materials
            </Link>
          </Card>
          <Card className="p-5 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold">Examination readiness</h2>
              <Link to={`/exams?course=${course.id}`} className="text-[12.5px] font-medium text-accent hover:underline">
                Exam analysis
              </Link>
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              {course.counts.verifiedExams >= 3
                ? `${course.counts.verifiedExams} verified papers are available, so evidence-based prioritisation can be generated.`
                : `${course.counts.verifiedExams} verified paper${course.counts.verifiedExams === 1 ? '' : 's'}. Three verified papers are required before predictions; below that, only descriptive analysis is shown.`}
            </p>
            <ProgressBar className="mt-3" value={(course.counts.verifiedExams / 3) * 100} tone={course.counts.verifiedExams >= 3 ? 'success' : 'warning'} />
          </Card>
          <Card className="p-5 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold">Danger zone</h2>
            </div>
            <p className="mt-1 text-[12.5px] text-muted">Deleting a course detaches its materials and notes instead of deleting them.</p>
            <Button variant="danger" size="sm" className="mt-3" onClick={() => setConfirming(true)}>
              Delete course
            </Button>
          </Card>
        </div>
      )}

      {tab === 'Materials' && (
        <Card className="divide-y divide-line">
          {(documents.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No materials in this course" description="Upload lecture notes or slides to ground the Tutor and build quizzes from." action={<Link to={`/materials?courseId=${course.id}`}><Button variant="primary">Upload material</Button></Link>} />
          ) : (
            documents.data?.items.map((document) => (
              <Link key={document.id} to={`/materials/${document.id}`} className="flex items-center gap-3 p-3.5 hover:bg-surface-2/60">
                <span className="min-w-0 flex-1 truncate text-[13.5px]">{document.title}</span>
                <Badge tone={document.status === 'ready' ? 'success' : 'warning'}>{document.status}</Badge>
                <span className="text-[11.5px] text-faint">{relativeTime(document.createdAt)}</span>
              </Link>
            ))
          )}
        </Card>
      )}

      {tab === 'Notes' && (
        <Card className="divide-y divide-line">
          {(notes.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No notes yet" description="Notes can be linked to a document and used as Tutor context." action={<Link to={`/notes?course=${course.id}`}><Button variant="primary">Write a note</Button></Link>} />
          ) : (
            notes.data?.items.map((note) => (
              <Link key={note.id} to={`/notes?note=${note.id}`} className="block p-3.5 hover:bg-surface-2/60">
                <p className="text-[13.5px] font-medium">{note.title}</p>
                <p className="mt-0.5 line-clamp-1 text-[12px] text-muted">{note.body || 'Empty note'}</p>
              </Link>
            ))
          )}
        </Card>
      )}

      {tab === 'Flashcards' && (
        <Card className="divide-y divide-line">
          {(decks.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No decks in this course" description="Create a deck and add question/answer cards." action={<Link to="/flashcards"><Button variant="primary">Create a deck</Button></Link>} />
          ) : (
            decks.data?.items.map((deck) => (
              <div key={deck.id} className="flex items-center gap-3 p-3.5">
                <Link to={`/flashcards/${deck.id}`} className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium">{deck.title}</p>
                  <p className="text-[11.5px] text-muted">
                    {deck.cardCount} cards · {deck.dueCount} due
                  </p>
                </Link>
                {deck.dueCount > 0 && <Link to={`/flashcards/review?deckId=${deck.id}`}><Button size="sm" variant="primary">Review</Button></Link>}
              </div>
            ))
          )}
        </Card>
      )}

      {tab === 'Quizzes' && (
        <Card className="divide-y divide-line">
          {(quizzes.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No quizzes in this course" description="Create multiple choice, true/false and short answer questions." action={<Link to="/quizzes"><Button variant="primary">Create a quiz</Button></Link>} />
          ) : (
            quizzes.data?.items.map((quiz) => (
              <Link key={quiz.id} to={`/quizzes/${quiz.id}`} className="flex items-center gap-3 p-3.5 hover:bg-surface-2/60">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{quiz.title}</span>
                  <span className="text-[11.5px] text-muted">{plural(quiz.questionCount, 'question')} · {plural(quiz.attempts, 'attempt')}</span>
                </span>
                {quiz.bestScore !== null && <Badge tone={quiz.bestScore >= 70 ? 'success' : 'warning'}>Best {quiz.bestScore}%</Badge>}
              </Link>
            ))
          )}
        </Card>
      )}

      {tab === 'Assignments' && (
        <Card className="divide-y divide-line">
          {(assignments.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No assignments" description="Track deadlines and priorities per course." action={<Link to="/assignments"><Button variant="primary">Add assignment</Button></Link>} />
          ) : (
            assignments.data?.items.map((assignment) => {
              const due = dueLabel(assignment.dueAt)
              return (
                <div key={assignment.id} className="flex items-center gap-3 p-3.5">
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[13.5px] ${assignment.status === 'done' ? 'text-faint line-through' : 'font-medium'}`}>{assignment.title}</span>
                    <span className="text-[11.5px] text-muted">
                      <CalendarClock className="mr-1 inline size-3" />
                      {due.label} · {assignment.priority} priority
                    </span>
                  </span>
                  {assignment.status !== 'done' && (
                    <Button size="sm" onClick={() => complete.mutate({ id: assignment.id, status: 'done' })}>
                      Mark done
                    </Button>
                  )}
                </div>
              )
            })
          )}
        </Card>
      )}

      {tab === 'Exams' && (
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <FileSearch className="size-4 text-muted" />
            <h2 className="text-[14px] font-semibold">Examination papers</h2>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            {course.counts.exams === 0
              ? 'No papers analysed yet. Upload a past paper as a material, then create an exam paper from it.'
              : `${course.counts.exams} paper${course.counts.exams === 1 ? '' : 's'} analysed, ${course.counts.verifiedExams} verified.`}
          </p>
          <Link to={`/exams?course=${course.id}`} className="mt-3 inline-block">
            <Button variant="primary">Open exam analysis</Button>
          </Link>
        </Card>
      )}

      <Dialog
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit course"
        footer={
          <>
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <Button variant="primary" onClick={save} loading={update.isPending}>
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code">
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </Field>
            <Field label="Term">
              <Input value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} />
            </Field>
          </div>
          <Field label="Instructor">
            <Input value={form.instructor} onChange={(e) => setForm({ ...form, instructor: e.target.value })} />
          </Field>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Topics" hint="Used to classify exam questions.">
            <Input value={form.topics} onChange={(e) => setForm({ ...form, topics: e.target.value })} />
          </Field>
          <Field label="Colour">
            <Select value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })}>
              {['#6d5efc', '#7c3aed', '#c026d3', '#db2777', '#ea580c', '#ca8a04', '#0d9488', '#0284c7'].map((color) => (
                <option key={color} value={color}>
                  {color}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => remove.mutate(course.id, { onSuccess: () => navigate('/courses') })}
        loading={remove.isPending}
        title={`Delete ${course.title}?`}
        description="Materials, notes, decks and quizzes are detached from this course rather than deleted. Exam papers for this course are removed."
      />
    </div>
  )
}
