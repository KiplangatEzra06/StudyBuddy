import { AlertTriangle, FileText, Plus, Search, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import type { DocumentStatus } from '../../shared/types'
import { CourseLink } from '../components/bits'
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { documentsApi, useCourses, useDocuments, useAction } from '../lib/api'
import { fileSize, relativeTime } from '../lib/format'

const STATUS: Record<DocumentStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  ready: { label: 'Indexed', tone: 'success' },
  processing: { label: 'Processing', tone: 'info' },
  queued: { label: 'Queued', tone: 'neutral' },
  failed: { label: 'Extraction failed', tone: 'danger' },
  unsupported: { label: 'No text layer', tone: 'warning' },
}

export function Materials() {
  const [params, setParams] = useSearchParams()
  const courseId = params.get('courseId') ?? ''
  const [query, setQuery] = useState('')
  const { data: courses } = useCourses()
  const { data, isLoading } = useDocuments({ courseId: courseId || undefined, q: query || undefined })
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [uploadCourse, setUploadCourse] = useState(courseId)
  const [tags, setTags] = useState('')
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const upload = useAction(documentsApi.upload, ['documents', 'dashboard', 'me', 'notifications'])

  const courseOptions = useMemo(() => courses?.items ?? [], [courses])

  const submit = async () => {
    if (!file) return
    const form = new FormData()
    form.set('file', file)
    if (title.trim()) form.set('title', title.trim())
    if (uploadCourse) form.set('courseId', uploadCourse)
    if (tags.trim()) form.set('tags', tags)
    setUploading(true)
    try {
      await upload.mutateAsync(form)
      toast('Document uploaded and processed')
      setOpen(false)
      setFile(null)
      setTitle('')
      setTags('')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Upload failed', 'danger')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Materials"
        subtitle="Private documents, indexed for search and for the Tutor. PDF, DOCX, PPTX, TXT, Markdown and CSV."
        actions={
          <Button variant="primary" onClick={() => { setUploadCourse(courseId); setOpen(true) }}>
            <Upload /> Upload
          </Button>
        }
      />

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles and extracted text" className="pl-9" />
        </div>
        <Select
          className="sm:w-56"
          value={courseId}
          onChange={(e) => {
            const value = e.target.value
            if (value) setParams({ courseId: value })
            else setParams({})
          }}
          aria-label="Filter by course"
        >
          <option value="">All courses</option>
          {courseOptions.map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </Select>
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-faint">
        OCR is not part of this version. A scanned PDF is stored and labelled “No text layer” instead of pretending it was read, and it cannot be used by search or the Tutor yet.
      </p>

      <div className="mt-4">
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : (data?.items.length ?? 0) === 0 ? (
          <Card>
            <EmptyState
              icon={<FileText />}
              title={query || courseId ? 'No materials match' : 'No materials yet'}
              description={query || courseId ? 'Try a different search or course filter.' : 'Upload lecture notes, slides, readings or past papers. Text is extracted so you can search it and the Tutor can cite it.'}
              action={
                <Button variant="primary" onClick={() => setOpen(true)}>
                  <Plus /> Upload a document
                </Button>
              }
            />
          </Card>
        ) : (
          <Card className="divide-y divide-line">
            {data?.items.map((document) => {
              const status = STATUS[document.status]
              return (
                <Link key={document.id} to={`/materials/${document.id}`} className="flex items-center gap-3 p-3.5 transition-colors hover:bg-surface-2/60">
                  <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-surface-2 text-[10px] font-semibold uppercase text-muted">
                    {document.kind}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{document.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
                      <CourseLink id={document.courseId} title={document.courseTitle} color={document.courseColor} />
                      <span>·</span>
                      <span>{fileSize(document.bytes)}</span>
                      <span>·</span>
                      <span>{document.chunkCount} passages</span>
                      <span>·</span>
                      <span>{relativeTime(document.createdAt)}</span>
                    </span>
                  </span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </Link>
              )
            })}
          </Card>
        )}
      </div>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Upload a document"
        description="Files are private to your account. Text is extracted on upload so search and the Tutor can use it."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={uploading} disabled={!file}>
              Upload
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-control border border-dashed border-line-strong bg-surface-2/40 px-4 py-7 text-center transition-colors hover:border-accent/50 hover:bg-accent-soft/40"
          >
            <Upload className="size-5 text-muted" />
            <span className="text-[13.5px] font-medium">{file ? file.name : 'Choose a file'}</span>
            <span className="text-[11.5px] text-faint">{file ? fileSize(file.size) : 'PDF, DOCX, PPTX, TXT, MD or CSV · up to 25 MB'}</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,.pptx,.txt,.md,.markdown,.csv,application/pdf,text/plain,text/markdown,text/csv"
            className="hidden"
            onChange={(e) => {
              const chosen = e.target.files?.[0] ?? null
              setFile(chosen)
              if (chosen && !title) setTitle(chosen.name.replace(/\.[^.]+$/, ''))
            }}
          />
          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Lecture 4 — Attention" />
          </Field>
          <Field label="Course">
            <Select value={uploadCourse} onChange={(e) => setUploadCourse(e.target.value)}>
              <option value="">No course</option>
              {courseOptions.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tags" hint="Comma separated, optional.">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="lecture, week 4" />
          </Field>
        </div>
      </Dialog>

      {(data?.items ?? []).some((item) => item.status === 'failed') && (
        <p className="mt-4 flex items-start gap-2 rounded-control bg-warning-soft px-3.5 py-2.5 text-[12px] leading-relaxed text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          Some documents could not be processed. Open one to see why and retry extraction.
        </p>
      )}
    </div>
  )
}
