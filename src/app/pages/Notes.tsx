import { NotebookPen, Pin, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import type { Note } from '../../shared/types'
import { AiContentGenerator } from '../components/AiContentGenerator'
import { Badge, Button, Card, ConfirmDialog, EmptyState, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { notesApi, useAction, useCourses, useNotes } from '../lib/api'
import { relativeTime } from '../lib/format'

export function Notes() {
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('note')
  const courseFilter = params.get('course') ?? ''
  const [query, setQuery] = useState('')
  const { data: courses } = useCourses()
  const { data, isLoading } = useNotes({ courseId: courseFilter || undefined, q: query || undefined })
  const toast = useToast()

  const [draft, setDraft] = useState<{ id: string | null; title: string; body: string; courseId: string; tags: string; pinned: boolean }>({
    id: null,
    title: '',
    body: '',
    courseId: courseFilter,
    tags: '',
    pinned: false,
  })
  const [confirming, setConfirming] = useState(false)
  const [creating, setCreating] = useState(false)
  const [generating, setGenerating] = useState(false)

  const create = useAction(notesApi.create, ['notes', 'dashboard'])
  const update = useAction((input: { id: string; patch: Record<string, unknown> }) => notesApi.update(input.id, input.patch), ['notes'])
  const remove = useAction(notesApi.remove, ['notes', 'dashboard'])

  const notes = data?.items ?? []
  const selected = useMemo(() => notes.find((note) => note.id === selectedId) ?? null, [notes, selectedId])

  useEffect(() => {
    if (!selected) return
    setDraft({
      id: selected.id,
      title: selected.title,
      body: selected.body,
      courseId: selected.courseId ?? '',
      tags: selected.tags.join(', '),
      pinned: selected.pinned,
    })
  }, [selected])

  const startNew = () => {
    setCreating(true)
    setParams(courseFilter ? { course: courseFilter } : {})
    setDraft({ id: null, title: '', body: '', courseId: courseFilter, tags: '', pinned: false })
    // On narrow screens the editor sits below the list, so bring it into view.
    requestAnimationFrame(() => {
      const field = document.getElementById('note-title')
      field?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      field?.focus({ preventScroll: true })
    })
  }

  const save = () => {
    const payload = {
      title: draft.title.trim() || 'Untitled note',
      body: draft.body,
      courseId: draft.courseId || null,
      tags: draft.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      pinned: draft.pinned,
    }
    if (draft.id) {
      update.mutate({ id: draft.id, patch: payload }, { onSuccess: () => toast('Note saved') })
    } else {
      create.mutate(payload, {
        onSuccess: (result) => {
          toast('Note created')
          setCreating(false)
          setDraft({ ...draft, id: result.note.id, title: result.note.title })
          setParams({ note: result.note.id })
        },
      })
    }
  }

  const select = (note: Note) => {
    setCreating(false)
    setParams({ note: note.id })
  }

  return (
    <div>
      <PageHeader
        title="Notes"
        subtitle="Your own writing, saved independently of AI. Notes are also searchable context for the Tutor."
        actions={
          <>
            <Button onClick={() => setGenerating(true)}>
              <Sparkles /> Generate with AI
            </Button>
            <Button variant="primary" onClick={startNew}>
              <Plus /> New note
            </Button>
          </>
        }
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[320px_1fr] [&>*]:min-w-0">
        <div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" className="pl-9" />
            </div>
            <Select
              className="w-32"
              value={courseFilter}
              onChange={(e) => setParams(e.target.value ? { course: e.target.value } : {})}
              aria-label="Filter by course"
            >
              <option value="">All</option>
              {courses?.items.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="mt-3 max-h-[calc(100vh-15rem)] space-y-1 overflow-y-auto pr-1 scrollbar-thin">
            {isLoading ? (
              <>
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </>
            ) : notes.length === 0 ? (
              <Card>
                <EmptyState icon={<NotebookPen />} title="No notes" description="Write down what you understood — it becomes searchable material." />
              </Card>
            ) : (
              notes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => select(note)}
                  className={`w-full rounded-control border p-3 text-left transition-colors ${note.id === selectedId ? 'border-accent/40 bg-accent-soft/50' : 'border-transparent hover:bg-surface-2/70'}`}
                >
                  <span className="flex items-center gap-1.5">
                    {note.pinned && <Pin className="size-3 shrink-0 text-accent" />}
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{note.title}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-muted">{note.body || 'Empty note'}</span>
                  <span className="mt-1 flex items-center gap-2 text-[10.5px] text-faint">
                    {note.courseTitle && <span className="truncate">{note.courseTitle}</span>}
                    <span>· {relativeTime(note.updatedAt)}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {!draft.id && !creating ? (
          <Card>
            <EmptyState
              icon={<NotebookPen />}
              title="Select a note"
              description="Pick a note from the list to read or edit it, or start a new one."
              action={
                <Button variant="primary" onClick={startNew}>
                  <Plus /> New note
                </Button>
              }
            />
          </Card>
        ) : (
        <Card className="p-5">
          <div className="space-y-3">
            <Input
              id="note-title"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="Note title"
              className="h-11 border-0 bg-transparent px-0 text-[19px] font-semibold shadow-none focus:ring-0"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Select className="w-44" value={draft.courseId} onChange={(e) => setDraft({ ...draft, courseId: e.target.value })} aria-label="Course">
                <option value="">No course</option>
                {courses?.items.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </Select>
              <div className="w-48"><Input value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="tags, comma separated" /></div>
              <Button
                variant={draft.pinned ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setDraft({ ...draft, pinned: !draft.pinned })}
              >
                <Pin /> {draft.pinned ? 'Pinned' : 'Pin'}
              </Button>
              <span className="ml-auto flex gap-2">
                {draft.id && (
                  <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} aria-label="Delete note">
                    <Trash2 />
                  </Button>
                )}
                <Button variant="primary" size="sm" onClick={save} loading={create.isPending || update.isPending}>
                  {draft.id ? 'Save' : 'Create note'}
                </Button>
              </span>
            </div>
            <Textarea
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              placeholder="Start writing. Link a document from the material page to keep the source close."
              className="min-h-0 border-0 bg-transparent px-0 text-[14px] leading-[1.7] shadow-none focus:ring-0"
              style={{ height: 'min(52vh, 520px)', minHeight: 220 }}
            />
            {draft.id && selected && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[11.5px] text-faint">
                <Badge tone="neutral">Updated {relativeTime(selected.updatedAt)}</Badge>
                {selected.documentTitle && <Badge tone="info">Source: {selected.documentTitle}</Badge>}
                <span className="ml-auto">Saved notes stay available without AI.</span>
              </div>
            )}
          </div>
        </Card>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() =>
          draft.id &&
          remove.mutate(draft.id, {
            onSuccess: () => {
              setConfirming(false)
              setDraft({ id: null, title: '', body: '', courseId: courseFilter, tags: '', pinned: false })
              setParams({})
              toast('Note deleted')
            },
          })
        }
        loading={remove.isPending}
        title="Delete this note?"
        description="The note is removed from your workspace. Export first if you want to keep a copy."
      />
      <AiContentGenerator
        kind="note"
        open={generating}
        courses={courses?.items ?? []}
        initialCourseId={courseFilter}
        onClose={() => setGenerating(false)}
        onSaved={(id, courseId) => setParams({ note: id, course: courseId })}
      />
    </div>
  )
}
