import { ArrowLeft, CheckCircle2, CircleDashed, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { Badge, Button, Card, Input, PageHeader, Skeleton, useToast } from '../components/ui'
import { quizzesApi, useAction, useAttempt } from '../lib/api'
import { relativeTime } from '../lib/format'

export function AttemptResult() {
  const { id } = useParams()
  const { data, isLoading } = useAttempt(id)
  const toast = useToast()
  const [grades, setGrades] = useState<Record<string, { awarded: string; feedback: string }>>({})
  const grade = useAction((input: { attemptId: string; answerId: string; awarded: number; feedback: string | null }) => quizzesApi.grade(input.attemptId, input.answerId, input.awarded, input.feedback), ['attempt', 'quiz-history'])

  if (isLoading) return <Skeleton className="h-72" />
  if (!data) return <p className="text-[13px] text-muted">This attempt is not available.</p>
  const { result, attempt } = data
  const answerByQuestion = new Map(attempt.answers.map((answer) => [answer.questionId, answer]))

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/quizzes" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> All quizzes
      </Link>
      <PageHeader
        title={attempt.quizTitle}
        subtitle={`${result.correctCount} of ${result.total} correct · ${result.percent}% · ${relativeTime(attempt.startedAt)}`}
        actions={<Badge tone={result.percent >= 70 ? 'success' : result.percent >= 50 ? 'warning' : 'danger'}>{result.percent}%</Badge>}
      />

      {result.needsReview > 0 && (
        <div className="rounded-control bg-warning-soft px-4 py-3 text-[12.5px] leading-relaxed text-warning">
          {result.needsReview} short answer{result.needsReview === 1 ? ' needs' : 's need'} review. The score is provisional until you grade them below — automatic grading only covers objective questions.
        </div>
      )}

      {(result.topics.length ?? 0) > 0 && (
        <Card className="p-4">
          <h2 className="text-[13px] font-semibold">Topic breakdown</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {result.topics.map((topic) => (
              <li key={topic.topic} className="flex items-center gap-2 text-[12.5px]">
                <span className="min-w-0 flex-1 truncate">{topic.topic}</span>
                <span className="text-[11.5px] text-muted">
                  {topic.correct}/{topic.answered}
                </span>
                <Badge tone={topic.answered === 0 ? 'neutral' : topic.correct / Math.max(1, topic.answered) >= 0.7 ? 'success' : 'warning'}>
                  {topic.answered ? `${Math.round((topic.correct / topic.answered) * 100)}%` : '—'}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="space-y-3">
        {attempt.questions.map((question, index) => {
          const answer = answerByQuestion.get(question.id)
          const manual = answer?.correct === null
          const draft = grades[question.id] ?? { awarded: '', feedback: '' }
          return (
            <Card key={question.id} className="p-4">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 shrink-0">
                  {answer?.correct === true ? <CheckCircle2 className="size-4 text-success" /> : answer?.correct === false ? <XCircle className="size-4 text-danger" /> : <CircleDashed className="size-4 text-warning" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium leading-snug">
                    {index + 1}. {question.prompt}
                  </p>
                  <p className="mt-1.5 text-[12.5px] text-muted">Your answer: {answer?.response || '—'}</p>
                  {answer?.answer && <p className="mt-1 text-[12.5px] text-success">Correct answer: {answer.answer}</p>}
                  {answer?.explanation && <p className="mt-1 text-[12px] text-muted">{answer.explanation}</p>}
                  {manual && (
                    <div className="mt-3 flex flex-wrap items-end gap-2 rounded-control bg-surface-2 p-3">
                      <label className="w-20">
                        <span className="block text-[10.5px] uppercase tracking-[0.04em] text-faint">Points</span>
                        <Input
                          type="number"
                          min={0}
                          max={question.points}
                          value={draft.awarded}
                          onChange={(e) => setGrades({ ...grades, [question.id]: { ...draft, awarded: e.target.value } })}
                          className="mt-1 h-8"
                        />
                      </label>
                      <label className="min-w-[160px] flex-1">
                        <span className="block text-[10.5px] uppercase tracking-[0.04em] text-faint">Feedback</span>
                        <Input
                          value={draft.feedback}
                          onChange={(e) => setGrades({ ...grades, [question.id]: { ...draft, feedback: e.target.value } })}
                          className="mt-1 h-8"
                          placeholder="What was missing?"
                        />
                      </label>
                      <Button
                        size="sm"
                        variant="primary"
                        loading={grade.isPending}
                        onClick={() => {
                          const awarded = Number(draft.awarded)
                          if (Number.isNaN(awarded)) {
                            toast('Enter points awarded', 'danger')
                            return
                          }
                          if (!answer?.id) {
                            toast('This answer is not available for grading', 'danger')
                            return
                          }
                          grade.mutate({ attemptId: attempt.id, answerId: answer.id, awarded, feedback: draft.feedback || null }, { onSuccess: () => toast('Answer graded') })
                        }}
                      >
                        Save grade
                      </Button>
                      <span className="text-[10.5px] text-faint">out of {question.points}</span>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      <div className="flex justify-end">
        <Link to={`/quizzes/${attempt.quizId}`}>
          <Button variant="primary">Retake or review quiz</Button>
        </Link>
      </div>
    </div>
  )
}
