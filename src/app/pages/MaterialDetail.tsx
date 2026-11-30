import { ArrowLeft, Download, FileText, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Badge, Button, Card, Checkbox, ConfirmDialog, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { documentsApi, useAction, useCourses, useDocument, useDocumentText } from '../lib/api'
import { fileSize, longDate } from '../lib/format'

export function MaterialDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { data, isLoading } = useDocument(id)
  const { data: text } = useDocumentText(id)
  const { data: courses } = useCourses()
  const [title, setTitle] = useState('')
  const [courseId, setCourseId] = useState('')
  const [tags, setTags] = useState('')
  const [aiProcessingAllowed, setAiProcessingAllowed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [showText, setShowText] = useState(false)

  const update = useAction((input: { id: string; title: string; courseId: string | null; tags: string[]; aiProcessingAllowed: boolean }) => documentsApi.update(input.id, { title: input.title, courseId: input.courseId, tags: input.tags, aiProcessingAllowed: input.aiProcessingAllowed }), ['document', 'documents'])
  const reprocess = useAction((documentId: string) => documentsApi.reprocess(documentId), ['document', 'documents', 'document-text'])
  const remove = useAction((documentId: string) => documentsApi.remove(documentId), ['documents', 'dashboard'])

  useEffect(() => {
    if (!data) return
    setTitle(data.document.title)
    setCourseId(data.document.courseId ?? '')
    setTags(data.document.tags.join(', '))
    setAiProcessingAllowed(data.document.aiProcessingAllowed)
  }, [data])

  if (isLoading) return <Skeleton className="h-72" />
  if (!data) return <p className="text-[13px] text-muted">This document is not available.</p>

  const document = data.document

  return (
    <div className="space-y-5">
      <Link to="/materials" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> All materials
      </Link>
      <PageHeader
        title={document.title}
        subtitle={[document.courseTitle, `${document.kind.toUpperCase()} · ${fileSize(document.bytes)}`, longDate(document.createdAt)].filter(Boolean).join(' · ')}
        actions={
          <>
            <a href={`/api/documents/${document.id}/file`} target="_blank" rel="noreferrer">
              <Button>
                <Download /> Open file
              </Button>
            </a>
            <Button onClick={() => reprocess.mutate(document.id)} loading={reprocess.isPending}>
              <RefreshCw /> Reprocess
            </Button>
            <Button variant="ghost" className="text-danger hover:bg-danger-soft" aria-label="Delete document" onClick={() => setConfirming(true)}>
              <Trash2 />
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold">Extracted text</h2>
            <Badge tone={document.status === 'ready' ? 'success' : document.status === 'failed' ? 'danger' : 'warning'}>
              {document.status === 'ready' ? `${document.extractedChars.toLocaleString()} characters` : document.status}
            </Badge>
          </div>
          {document.statusMessage && (
            <p className="mt-3 rounded-control bg-warning-soft px-3.5 py-2.5 text-[12.5px] leading-relaxed text-warning">{document.statusMessage}</p>
          )}
          {document.status !== 'ready' ? (
            <p className="mt-4 text-[13px] leading-relaxed text-muted">
              {document.status === 'unsupported'
                ? 'This file has no machine-readable text, so there is nothing to index or cite. OCR is planned for a later version; the architecture keeps extraction separate so it can be added without changing storage or retrieval.'
                : 'Extraction did not complete. Retry with reprocess; if it keeps failing, the file may be damaged or password protected.'}
            </p>
          ) : (
            <>
              <div className={showText ? '' : 'relative max-h-72 overflow-hidden'}>
                <pre className="whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-muted">{text?.text || document.excerpt}</pre>
                {!showText && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface to-transparent" />}
              </div>
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowText((value) => !value)}>
                {showText ? 'Show less' : 'Show all extracted text'}
              </Button>
            </>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-[14px] font-semibold">Details</h2>
            <div className="mt-3 space-y-3">
              <Field label="Title">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} />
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
              <Field label="Tags" hint="Comma separated.">
                <Textarea value={tags} onChange={(e) => setTags(e.target.value)} className="min-h-[52px]" />
              </Field>
              <label className="flex items-start gap-2.5 rounded-control bg-surface-2/70 p-3 text-[12px] leading-relaxed">
                <Checkbox checked={aiProcessingAllowed} onChange={(e) => setAiProcessingAllowed(e.target.checked)} />
                <span>
                  Allow this material to be sent to the configured AI provider for generation and Tutor responses. This is off by default; save changes to apply.
                </span>
              </label>
              <Button
                variant="primary"
                className="w-full"
                loading={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: document.id, title: title.trim() || document.title, courseId: courseId || null, tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean), aiProcessingAllowed },
                    { onSuccess: () => toast('Document updated') },
                  )
                }
              >
                Save changes
              </Button>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-[14px] font-semibold">Processing</h2>
            <dl className="mt-3 space-y-2.5 text-[12.5px]">
              {[
                ['Format', document.kind.toUpperCase()],
                ['Pages / slides', document.pageCount ?? '—'],
                ['Indexed passages', document.chunkCount],
                ['Extracted characters', document.extractedChars.toLocaleString()],
                ['Exam paper', document.examPaperId ? 'Linked' : 'Not linked'],
              ].map(([label, value]) => (
                <div key={label as string} className="flex items-center justify-between gap-3">
                  <dt className="text-muted">{label as string}</dt>
                  <dd className="font-medium">{value as string | number}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-faint">
              <FileText className="mt-0.5 size-3 shrink-0" />
              Passages are stored with the document so the Tutor can quote them. Deleting the document removes them.
            </p>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(document.id, {
            onSuccess: () => {
              toast('Document deleted')
              navigate('/materials')
            },
          })
        }
        loading={remove.isPending}
        title={`Delete “${document.title}”?`}
        description="The file, its extracted text and its indexed passages are deleted. Any exam paper created from it is removed too."
      />
    </div>
  )
}
