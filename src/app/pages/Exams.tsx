import { AlertTriangle, CheckCircle2, FileSearch, Plus, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

import type { ExamPaper, TopicPrediction } from '../../shared/types'
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { ProgressBar, SectionTitle } from '../components/bits'
import { examsApi, useAction, useCourses, useDocuments, useExam, useExamAnalysis } from '../lib/api'

const CONFIDENCE_TONE: Record<TopicPrediction['confidence'], 'success' | 'warning' | 'neutral'> = {
  high: 'success',
  medium: 'warning',
  low: 'neutral',
}

export function Exams() {
  const [params, setParams] = useSearchParams()
  const { data: courses } = useCourses()
  const courseId = params.get('course') ?? courses?.items[0]?.id ?? ''
  const { data: analysis, isLoading } = useExamAnalysis(courseId || undefined)
  const { data: documents } = useDocuments({ courseId: courseId || undefined })
  const [createOpen, setCreateOpen] = useState(false)
  const [documentId, setDocumentId] = useState('')
  const [title, setTitle] = useState('')
  const [year, setYear] = useState('')
  const [openPaper, setOpenPaper] = useState<ExamPaper | null>(null)
  const [confirming, setConfirming] = useState<ExamPaper | null>(null)
  const toast = useToast()

  const create = useAction(examsApi.create, ['exam-analysis', 'exams'])
  const verify = useAction((input: { id: string; verified: boolean }) => examsApi.verify(input.id, input.verified), ['exam-analysis', 'exams'])
  const remove = useAction(examsApi.remove, ['exam-analysis', 'exams'])

  useEffect(() => {
    const ready = documents?.items.find((document) => document.status === 'ready')
    if (ready && !documentId) setDocumentId(ready.id)
  }, [documents, documentId])

  const submit = () => {
    if (!courseId || !documentId || !title.trim()) return
    create.mutate(
      { courseId, documentId, title: title.trim(), year: year ? Number(year) : null },
      {
        onSuccess: (result) => {
          setCreateOpen(false)
          setTitle('')
          setYear('')
          toast(result.message ?? 'Paper analysed')
        },
        onError: (error) => toast(error instanceof Error ? error.message : 'Could not analyse the paper', 'danger'),
      },
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Examination analysis"
        subtitle="Extract questions, classify topics and see what the papers actually contain. Predictions require three verified papers."
        actions={
          <>
            <Select className="w-52" value={courseId} onChange={(e) => setParams({ course: e.target.value })} aria-label="Course">
              {(courses?.items.length ?? 0) === 0 && <option value="">No courses</option>}
              {courses?.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </Select>
            <Button variant="primary" disabled={!courseId} onClick={() => setCreateOpen(true)}>
              <Plus /> Add paper
            </Button>
          </>
        }
      />

      {!courseId ? (
        <Card>
          <EmptyState icon={<FileSearch />} title="Create a course first" description="Papers are analysed against a course's topic list, so questions can be classified meaningfully." />
        </Card>
      ) : isLoading || !analysis ? (
        <Skeleton className="h-72" />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium uppercase tracking-[0.05em] text-faint">Evidence</p>
                  <p className="mt-1 text-[20px] font-semibold tracking-[-0.01em]">
                    {analysis.verifiedPapers} verified paper{analysis.verifiedPapers === 1 ? '' : 's'}
                  </p>
                  <p className="mt-1 text-[12.5px] text-muted">
                    {analysis.predictionsEnabled
                      ? 'Evidence threshold met. Predictions are qualified by the notes below.'
                      : `Descriptive analysis only. ${analysis.requiredPapers - analysis.verifiedPapers} more verified paper${analysis.requiredPapers - analysis.verifiedPapers === 1 ? '' : 's'} required before predictions.`}
                  </p>
                </div>
                <Badge tone={analysis.predictionsEnabled ? 'success' : 'warning'}>
                  {analysis.predictionsEnabled ? <CheckCircle2 className="size-3" /> : <AlertTriangle className="size-3" />}
                  {analysis.predictionsEnabled ? 'Predictions enabled' : 'Predictions disabled'}
                </Badge>
              </div>
              <ProgressBar className="mt-4" value={(analysis.verifiedPapers / analysis.requiredPapers) * 100} tone={analysis.predictionsEnabled ? 'success' : 'warning'} />
              <p className="mt-2 text-[11.5px] text-faint">
                {analysis.papers.length} paper{analysis.papers.length === 1 ? '' : 's'} in this course · {analysis.topicDistribution.reduce((sum, topic) => sum + topic.questions, 0)} questions extracted
              </p>
            </Card>
            <Card className="p-5">
              <SectionTitle title="Paper status" />
              <ul className="space-y-2">
                {analysis.papers.length === 0 && <li className="text-[12.5px] text-muted">No papers yet.</li>}
                {analysis.papers.map((paper) => (
                  <li key={paper.id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{paper.title}</span>
                    <Badge tone={paper.verified ? 'success' : 'neutral'}>{paper.verified ? 'verified' : 'unverified'}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {(analysis.observedPatterns.length > 0 || analysis.notes.length > 0) && (
            <Card className="p-5">
              <SectionTitle title="What the papers show" hint="Descriptive observations from the extracted questions." />
              <ul className="space-y-1.5">
                {analysis.observedPatterns.map((pattern) => (
                  <li key={pattern} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
                    <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
                    {pattern}
                  </li>
                ))}
              </ul>
              <div className="mt-4 space-y-1.5 border-t border-line pt-3">
                {analysis.notes.map((note) => (
                  <p key={note} className="text-[11.5px] leading-relaxed text-faint">
                    {note}
                  </p>
                ))}
              </div>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <SectionTitle title="Topic distribution" hint="Share of extracted questions across all papers." />
              {analysis.topicDistribution.length === 0 ? (
                <p className="text-[12.5px] text-muted">No classified questions yet. Add topics to the course and re-create the paper.</p>
              ) : (
                <ul className="space-y-3">
                  {analysis.topicDistribution.map((topic) => (
                    <li key={topic.topic}>
                      <div className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="truncate font-medium">{topic.topic}</span>
                        <span className="text-muted">
                          {topic.questions} q · {topic.share}%
                        </span>
                      </div>
                      <ProgressBar value={topic.share} tone={topic.topic === 'Unclassified' ? 'warning' : 'accent'} className="mt-1.5" />
                      <p className="mt-1 text-[10.5px] text-faint">
                        {topic.papers} paper{topic.papers === 1 ? '' : 's'} · {topic.marks} marks
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <SectionTitle title="Priorities" hint={analysis.predictionsEnabled ? 'Ranked from frequency, weight and recency.' : 'Descriptive ranking only — not a prediction.'} />
              {!analysis.predictionsEnabled ? (
                <div className="rounded-control bg-warning-soft p-3 text-[12px] leading-relaxed text-warning">
                  Predictions are locked until three genuine past papers are verified for this course. Below that threshold the evidence is too thin to support a forecast, so only the observed distribution is shown.
                </div>
              ) : analysis.predictions.length === 0 ? (
                <p className="text-[12.5px] text-muted">Add classified questions to generate priorities.</p>
              ) : (
                <ul className="space-y-3">
                  {analysis.predictions.slice(0, 6).map((prediction, index) => (
                    <li key={prediction.topic}>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-faint">{index + 1}</span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{prediction.topic}</span>
                        <Badge tone={CONFIDENCE_TONE[prediction.confidence]}>{prediction.confidence}</Badge>
                        <span className="text-[11px] text-muted">{prediction.score}</span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{prediction.rationale}</p>
                      <ul className="mt-1 space-y-0.5">
                        {prediction.evidence.map((item) => (
                          <li key={item} className="text-[10.5px] text-faint">
                            • {item}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-faint">
                Predictions are evidence-weighted possibilities, never guaranteed questions. Topics outside this list can still appear.
              </p>
            </Card>
          </div>

          <Card className="p-5">
            <SectionTitle title="Papers" hint="Verify only genuine past papers for this course." />
            {analysis.papers.length === 0 ? (
              <EmptyState
                icon={<FileSearch />}
                title="No papers analysed"
                description="Upload a past paper to Materials, then create an exam paper from it here."
                action={
                  <a href={`/materials?courseId=${courseId}`}>
                    <Button>Upload a paper</Button>
                  </a>
                }
              />
            ) : (
              <ul className="divide-y divide-line">
                {analysis.papers.map((paper) => (
                  <li key={paper.id} className="flex flex-wrap items-center gap-2 py-3">
                    <button type="button" onClick={() => setOpenPaper(paper)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-[13px] font-medium">{paper.title}</span>
                      <span className="block text-[11.5px] text-muted">
                        {paper.year ?? 'Year unknown'} · {paper.questionCount} questions · {paper.topics.length} topics
                      </span>
                    </button>
                    <Button
                      size="sm"
                      variant={paper.verified ? 'secondary' : 'primary'}
                      loading={verify.isPending}
                      onClick={() => verify.mutate({ id: paper.id, verified: !paper.verified }, { onSuccess: () => toast(paper.verified ? 'Verification removed' : 'Paper verified') })}
                    >
                      <ShieldCheck /> {paper.verified ? 'Verified' : 'Verify'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirming(paper)}>
                      Delete
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Analyse a past paper"
        description="The document must already have extracted text. Questions are detected by numbered layout and classified against this course's topics."
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!documentId || !title.trim()}>
              Analyse paper
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Document">
            <Select value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
              <option value="">Choose a document</option>
              {(documents?.items ?? [])
                .filter((document) => document.status === 'ready')
                .map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.title}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Paper title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cognitive Psychology final 2023" />
          </Field>
          <Field label="Year" hint="Optional, used for recency weighting.">
            <Input type="number" min={1990} max={2100} value={year} onChange={(e) => setYear(e.target.value)} placeholder="2023" />
          </Field>
          <p className="text-[11.5px] leading-relaxed text-faint">
            The paper is created unverified. Verify it once you have checked that it is a genuine past paper — verification is what unlocks prediction, and it is an attestation only you can make.
          </p>
        </div>
      </Dialog>

      <PaperDialog paper={openPaper} onClose={() => setOpenPaper(null)} />

      <ConfirmDialog
        open={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        onConfirm={() => confirming && remove.mutate(confirming.id, { onSuccess: () => setConfirming(null) })}
        loading={remove.isPending}
        title="Delete this paper?"
        description="Its extracted questions and topic classification are removed. The source document stays in Materials."
      />
    </div>
  )
}

function PaperDialog({ paper, onClose }: { paper: ExamPaper | null; onClose: () => void }) {
  const { data } = useExam(paper?.id)
  return (
    <Dialog open={Boolean(paper)} onClose={onClose} title={paper?.title ?? 'Paper'} description={paper?.documentTitle ?? 'Extracted questions'} width={620}>
      {!data ? (
        <Skeleton className="h-40" />
      ) : (
        <ul className="space-y-2">
          {data.questions.map((question) => (
            <li key={question.id} className="rounded-control border border-line p-2.5">
              <p className="text-[12.5px] leading-relaxed">{question.text}</p>
              <p className="mt-1 flex flex-wrap gap-2 text-[10.5px] text-faint">
                <span>Q{question.ordinal + 1}</span>
                {question.topic && <span>· {question.topic}</span>}
                {question.marks !== null && <span>· {question.marks} marks</span>}
                <span>· {question.kind}</span>
              </p>
            </li>
          ))}
          {data.questions.length === 0 && <p className="text-[12.5px] text-muted">No questions were extracted from this paper.</p>}
        </ul>
      )}
    </Dialog>
  )
}
