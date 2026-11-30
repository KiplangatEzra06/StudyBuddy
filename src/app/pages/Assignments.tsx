import { CalendarClock, Plus } from 'lucide-react'
import { useState } from 'react'

import type { Assignment } from '../../shared/types'
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { CourseLink } from '../components/bits'
import { assignmentsApi, useAction, useAssignments, useCourses } from '../lib/api'
import { dueLabel, fromDateInput, toDateInput } from '../lib/format'

const PRIORITY_TONE = { high: 'danger', medium: 'warning', low: 'neutral' } as const

export function Assignments() {
  const { data, isLoading } = useAssignments()
  const { data: courses } = useCourses()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Assignment | null>(null)
  const [confirming, setConfirming] = useState<Assignment | null>(null)
  const [form, setForm] = useState({ title: '', details: '', courseId: '', due: '', priority: 'medium' as 'low' | 'medium' | 'high' })

  const create = useAction(assignmentsApi.create, ['assignments', 'dashboard', 'course', 'notifications'])
  const update = useAction((input: { id: string; patch: Record<string, unknown> }) => assignmentsApi.update(input.id, input.patch), ['assignments', 'dashboard', 'course'])
  const remove = useAction(assignmentsApi.remove, ['assignments', 'dashboard'])

  const openCreate = () => {
    setEditing(null)
    setForm({ title: '', details: '', courseId: '', due: '', priority: 'medium' })
    setOpen(true)
  }
  const openEdit = (assignment: Assignment) => {
    setEditing(assignment)
    setForm({
      title: assignment.title,
      details: assignment.details ?? '',
      courseId: assignment.courseId ?? '',
      due: toDateInput(assignment.dueAt),
      priority: assignment.priority,
    })
    setOpen(true)
  }

  const save = () => {
    if (!form.title.trim()) return
    const payload = {
      title: form.title.trim(),
      details: form.details.trim() || null,
      courseId: form.courseId || null,
      dueAt: fromDateInput(form.due),
      priority: form.priority,
    }
    if (editing) update.mutate({ id: editing.id, patch: payload }, { onSuccess: () => { setOpen(false); toast('Assignment updated') } })
    else create.mutate(payload, { onSuccess: () => { setOpen(false); toast('Assignment added') } })
  }

  const items = data?.items ?? []
  const openItems = items.filter((assignment) => assignment.status !== 'done')
  const doneItems = items.filter((assignment) => assignment.status === 'done')

  return (
    <div className="space-y-5">
      <PageHeader
        title="Assignments"
        subtitle="Deadlines and priorities for your courses. Completing one is logged as study activity."
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus /> New assignment
          </Button>
        }
      />

      {isLoading ? (
        <Skeleton className="h-40" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState icon={<CalendarClock />} title="No assignments" description="Track what is due so the dashboard can plan around it." action={<Button variant="primary" onClick={openCreate}>Add an assignment</Button>} />
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-line">
            {openItems.map((assignment) => {
              const due = dueLabel(assignment.dueAt)
              return (
                <div key={assignment.id} className="flex flex-wrap items-center gap-3 p-4">
                  <input
                    type="checkbox"
                    aria-label={`Complete ${assignment.title}`}
                    className="size-4 accent-accent"
                    onChange={() => update.mutate({ id: assignment.id, patch: { status: 'done' } })}
                  />
                  <button type="button" onClick={() => openEdit(assignment)} className="min-w-0 flex-1 basis-[70%] text-left">
                    <span className="block truncate text-[13.5px] font-medium">{assignment.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted">
                      <CourseLink id={assignment.courseId} title={assignment.courseTitle} color={assignment.courseColor} />
                      {assignment.details && <span className="truncate">· {assignment.details}</span>}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 sm:ml-auto">
                    <Badge tone={PRIORITY_TONE[assignment.priority]}>{assignment.priority}</Badge>
                    <Badge tone={due.tone === 'danger' ? 'danger' : due.tone === 'warning' ? 'warning' : 'neutral'}>
                      <CalendarClock className="size-3" /> {due.label}
                    </Badge>
                    <Button variant="ghost" size="sm" onClick={() => setConfirming(assignment)}>
                      Delete
                    </Button>
                  </div>
                </div>
              )
            })}
            {openItems.length === 0 && <p className="p-5 text-center text-[13px] text-muted">Nothing outstanding. Good place to be.</p>}
          </Card>

          {doneItems.length > 0 && (
            <Card className="p-4">
              <h2 className="text-[13px] font-semibold">Completed</h2>
              <ul className="mt-2 divide-y divide-line">
                {doneItems.map((assignment) => (
                  <li key={assignment.id} className="flex items-center gap-3 py-2">
                    <input type="checkbox" checked aria-label="Reopen" className="size-4 accent-accent" onChange={() => update.mutate({ id: assignment.id, patch: { status: 'todo' } })} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-faint line-through">{assignment.title}</span>
                    <span className="text-[11px] text-faint">{assignment.completedAt ? dueLabel(assignment.completedAt).label : ''}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Edit assignment' : 'New assignment'}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={save} loading={create.isPending || update.isPending} disabled={!form.title.trim()}>
              {editing ? 'Save changes' : 'Add assignment'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Title">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Problem set 3" />
          </Field>
          <Field label="Course">
            <Select value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}>
              <option value="">No course</option>
              {courses?.items.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Due date">
              <Input type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
            </Field>
            <Field label="Priority">
              <Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as 'low' | 'medium' | 'high' })}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </Select>
            </Field>
          </div>
          <Field label="Details">
            <Textarea value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} className="min-h-[72px]" placeholder="What needs to be handed in" />
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        onConfirm={() => confirming && remove.mutate(confirming.id, { onSuccess: () => setConfirming(null) })}
        loading={remove.isPending}
        title="Delete this assignment?"
        description="The deadline and its completion record are removed."
      />
    </div>
  )
}
