import { BookOpen, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { useAction, coursesApi, useCourses } from '../lib/api'
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, Menu, PageHeader, Skeleton, Textarea, useToast } from '../components/ui'
import { ProgressBar } from '../components/bits'
import { MoreHorizontal } from 'lucide-react'

const COLORS = ['#6d5efc', '#7c3aed', '#c026d3', '#db2777', '#ea580c', '#ca8a04', '#0d9488', '#0284c7']

export function Courses() {
  const { data, isLoading } = useCourses()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [code, setCode] = useState('')
  const [term, setTerm] = useState('')
  const [instructor, setInstructor] = useState('')
  const [description, setDescription] = useState('')
  const [topics, setTopics] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const toast = useToast()

  const create = useAction(coursesApi.create, ['courses', 'dashboard', 'me', 'course'])
  const remove = useAction(coursesApi.remove, ['courses', 'dashboard'])
  const archive = useAction((input: { id: string; archived: boolean }) => coursesApi.update(input.id, { archived: input.archived }), ['courses'])

  const submit = () => {
    if (!title.trim()) return
    create.mutate(
      {
        title: title.trim(),
        code: code.trim() || null,
        term: term.trim() || null,
        instructor: instructor.trim() || null,
        description: description.trim() || null,
        color,
        topics: topics.split(',').map((topic) => topic.trim()).filter(Boolean),
      },
      {
        onSuccess: () => {
          setOpen(false)
          setTitle('')
          setCode('')
          setTerm('')
          setInstructor('')
          setDescription('')
          setTopics('')
          toast('Course created')
        },
      },
    )
  }

  return (
    <div>
      <PageHeader
        title="Courses"
        subtitle="Each course groups its materials, notes, decks, quizzes and past papers."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus /> New course
          </Button>
        }
      />

      {isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <Card className="mt-6">
          <EmptyState
            icon={<BookOpen />}
            title="Start with a course"
            description="A course is the container for one subject: its documents, notes, deck, quizzes and past papers."
            action={
              <Button variant="primary" onClick={() => setOpen(true)}>
                Create your first course
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {data?.items.map((course) => (
            <Card key={course.id} className="group relative overflow-hidden p-5">
              <span className="absolute inset-x-0 top-0 h-1" style={{ background: course.color }} />
              <div className="flex items-start justify-between gap-2">
                <Link to={`/courses/${course.id}`} className="min-w-0">
                  <p className="truncate text-[16px] font-semibold tracking-[-0.01em]">{course.title}</p>
                  <p className="mt-0.5 text-[12px] text-muted">{[course.code, course.term, course.instructor].filter(Boolean).join(' · ') || 'No course details yet'}</p>
                </Link>
                <Menu
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label="Course actions">
                      <MoreHorizontal />
                    </Button>
                  }
                  items={[
                    { label: course.archived ? 'Restore course' : 'Archive course', onSelect: () => archive.mutate({ id: course.id, archived: !course.archived }) },
                    { label: 'Delete course', danger: true, onSelect: () => remove.mutate(course.id) },
                  ]}
                />
              </div>
              <p className="mt-3 line-clamp-2 min-h-[36px] text-[12.5px] leading-relaxed text-muted">{course.description ?? 'No description.'}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {course.topics.slice(0, 4).map((topic) => (
                  <Badge key={topic} tone="neutral">
                    {topic}
                  </Badge>
                ))}
                {course.topics.length > 4 && <Badge tone="neutral">+{course.topics.length - 4}</Badge>}
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 border-t border-line pt-3 text-center">
                {[
                  ['Materials', course.counts.documents],
                  ['Notes', course.counts.notes],
                  ['Cards', course.counts.cards],
                  ['Quizzes', course.counts.quizzes],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <p className="text-[16px] font-semibold leading-none">{value as number}</p>
                    <p className="mt-1 text-[10.5px] uppercase tracking-[0.04em] text-faint">{label as string}</p>
                  </div>
                ))}
              </div>
              {course.counts.cards > 0 && (
                <div className="mt-3">
                  <ProgressBar value={course.counts.cards ? Math.round(((course.counts.cards - course.counts.dueCards) / course.counts.cards) * 100) : 0} tone="success" />
                  <p className="mt-1 text-[11px] text-faint">{course.counts.dueCards} cards due of {course.counts.cards}</p>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="New course"
        description="Topics are used to classify exam-paper questions and to ground the Tutor."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!title.trim()}>
              Create course
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Course title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cognitive Psychology" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Course code">
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="PSY 214" />
            </Field>
            <Field label="Term">
              <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Semester 2" />
            </Field>
          </div>
          <Field label="Instructor">
            <Input value={instructor} onChange={(e) => setInstructor(e.target.value)} placeholder="Dr. Achieng" />
          </Field>
          <Field label="Description">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this course covers" />
          </Field>
          <Field label="Topics" hint="Comma separated. These are matched against exam questions.">
            <Input value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="Working memory, Attention, Forgetting" />
          </Field>
          <Field label="Colour">
            <div className="flex flex-wrap gap-2">
              {COLORS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-label={`Colour ${option}`}
                  onClick={() => setColor(option)}
                  className={`round size-7 rounded-full ring-offset-2 ${color === option ? 'ring-2 ring-fg' : ''}`}
                  style={{ background: option }}
                />
              ))}
            </div>
          </Field>
        </div>
      </Dialog>
    </div>
  )
}
