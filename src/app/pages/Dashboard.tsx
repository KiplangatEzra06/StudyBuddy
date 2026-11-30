import { ArrowRight, BookOpen, CalendarClock, FileSearch, Flame, Layers, ListChecks, Sparkles, Target } from 'lucide-react'
import { Link } from 'react-router'

import { BRAND } from '../../shared/types'
import { CourseLink, Hint, ProgressBar, SectionTitle, StatTile } from '../components/bits'
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from '../components/ui'
import { useDashboard, useMe } from '../lib/api'
import { dueLabel, plural, relativeTime } from '../lib/format'

export function Dashboard() {
  const { data, isLoading, error } = useDashboard()
  const { data: me } = useMe()

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-52 lg:col-span-2" />
          <Skeleton className="h-52" />
        </div>
        <Skeleton className="h-64" />
      </div>
    )
  }
  if (error || !data) {
    return <EmptyState title="The dashboard could not load" description={error instanceof Error ? error.message : 'Try refreshing the page.'} />
  }

  const reviewPercent = Math.min(100, Math.round((data.today.reviewsDone / Math.max(1, data.today.reviewsTarget)) * 100))

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Good to see you, ${data.greetingName}`}
        subtitle={`${BRAND} keeps your materials, revision and tutor in one place.`}
        actions={
          <Link to="/tutor">
            <Button variant="primary">
              <Sparkles /> Ask the Tutor
            </Button>
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[12px] font-medium uppercase tracking-[0.05em] text-faint">Today</p>
              <p className="mt-1 text-[20px] font-semibold tracking-[-0.01em]">
                {data.today.reviewsDone === 0 ? 'Nothing reviewed yet' : `${data.today.reviewsDone} card${data.today.reviewsDone === 1 ? '' : 's'} reviewed`}
              </p>
              <p className="mt-1 text-[13px] text-muted">
                {data.today.minutes > 0 ? `${data.today.minutes} minutes of study logged` : 'Start with a short review to get moving'}
              </p>
            </div>
            {data.today.streak > 0 && (
              <Badge tone="warning">
                <Flame className="size-3.5" /> {data.today.streak} day streak
              </Badge>
            )}
          </div>
          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-[12px] text-muted">
              <span>
                {data.today.reviewsDone} / {data.today.reviewsTarget} reviews
              </span>
              <span>{data.today.cardsDue} due now</span>
            </div>
            <ProgressBar value={reviewPercent} />
          </div>
          <div className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
            <StatTile label="Cards due" value={data.today.cardsDue} />
            <StatTile label="Due today" value={data.today.assignmentsDue} />
            <StatTile label="Courses" value={data.courses.length} />
          </div>
          {data.today.cardsDue > 0 && (
            <Link to="/flashcards/review" className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-accent hover:underline">
              Start a review session <ArrowRight className="size-3.5" />
            </Link>
          )}
        </Card>

        <Card className="p-5">
          <SectionTitle title="What to do next" hint="Based on your activity, not a generic plan." />
          <ul className="space-y-2">
            {data.recommendations.map((item) => (
              <li key={item.id}>
                <Link to={item.href} className="group flex items-start gap-2.5 rounded-control p-2 transition-colors hover:bg-surface-2">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent">
                    {item.kind === 'review' ? <Layers className="size-3.5" /> : item.kind === 'exam' ? <FileSearch className="size-3.5" /> : item.kind === 'quiz' ? <ListChecks className="size-3.5" /> : item.kind === 'tutor' ? <Sparkles className="size-3.5" /> : <Target className="size-3.5" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium leading-tight">{item.title}</span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-muted">{item.reason}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="p-5">
            <SectionTitle
              title="Your courses"
              hint="Materials, decks and papers grouped by course."
              action={
                <Link to="/courses" className="text-[12.5px] font-medium text-accent hover:underline">
                  All courses
                </Link>
              }
            />
            {data.courses.length === 0 ? (
              <EmptyState
                icon={<BookOpen />}
                title="No courses yet"
                description="Create a course first — everything else can be filed into it."
                action={
                  <Link to="/courses">
                    <Button variant="primary">Create a course</Button>
                  </Link>
                }
              />
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.courses.map((course) => (
                  <li key={course.id}>
                    <Link to={`/courses/${course.id}`} className="block rounded-control border border-line p-3 transition-colors hover:border-line-strong hover:bg-surface-2/60">
                      <div className="flex items-center gap-2">
                        <span className="round size-2 rounded-full" style={{ background: course.color }} />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{course.title}</span>
                        {course.code && <span className="text-[11.5px] text-faint">{course.code}</span>}
                      </div>
                      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-muted">
                        <span>{plural(course.counts.documents, 'material')}</span>
                        <span>{plural(course.counts.notes, 'note')}</span>
                        <span>{plural(course.counts.cards, 'card')}</span>
                        {course.counts.dueCards > 0 && <span className="text-accent">{course.counts.dueCards} due</span>}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle
              title="Upcoming deadlines"
              hint="Next three weeks."
              action={
                <Link to="/assignments" className="text-[12.5px] font-medium text-accent hover:underline">
                  All assignments
                </Link>
              }
            />
            {data.upcoming.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-muted">No deadlines in the next three weeks.</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.upcoming.map((assignment) => {
                  const due = dueLabel(assignment.dueAt)
                  return (
                    <li key={assignment.id} className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{assignment.title}</span>
                        <CourseLink id={assignment.courseId} title={assignment.courseTitle} color={assignment.courseColor} />
                      </span>
                      <Badge tone={due.tone === 'danger' ? 'danger' : due.tone === 'warning' ? 'warning' : 'neutral'}>
                        <CalendarClock className="size-3" /> {due.label}
                      </Badge>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle title="Revision backlog" hint="Decks with cards due." />
            {data.dueDecks.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-muted">Everything is scheduled ahead. Good place to be.</p>
            ) : (
              <ul className="space-y-2">
                {data.dueDecks.map((deck) => (
                  <li key={deck.id}>
                    <Link to={`/flashcards/${deck.id}`} className="flex items-center gap-2 rounded-control p-2 hover:bg-surface-2">
                      <span className="round size-2 rounded-full" style={{ background: deck.courseColor ?? '#6d5efc' }} />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{deck.title}</span>
                      <Badge tone="accent">{deck.dueCount}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Weak topics" hint="From graded quiz answers." />
            {data.weakTopics.length === 0 ? (
              <Hint>Answer a few quizzes and topics you find hard will be listed here.</Hint>
            ) : (
              <ul className="space-y-3">
                {data.weakTopics.map((topic) => (
                  <li key={`${topic.courseId}-${topic.topic}`}>
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="truncate font-medium">{topic.topic}</span>
                      <span className="text-muted">{topic.accuracy}%</span>
                    </div>
                    <ProgressBar value={topic.accuracy} tone={topic.accuracy < 50 ? 'warning' : 'accent'} className="mt-1.5" />
                    <p className="mt-1 text-[11.5px] text-faint">{plural(topic.attempts, 'question')} answered</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Exam readiness" hint="Predictions need three verified papers." />
            {data.examReadiness.length === 0 ? (
              <Hint>Add a course and upload past papers to unlock examination analysis.</Hint>
            ) : (
              <ul className="space-y-2.5">
                {data.examReadiness.map((course) => (
                  <li key={course.courseId} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{course.courseTitle}</span>
                    <Badge tone={course.predictionsReady ? 'success' : 'neutral'}>{course.verifiedPapers} verified</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Recent activity" />
            {data.recentActivity.length === 0 ? (
              <Hint>Your study sessions will appear here.</Hint>
            ) : (
              <ul className="space-y-2.5">
                {data.recentActivity.slice(0, 6).map((entry) => (
                  <li key={entry.id} className="flex items-start gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent/60" />
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px]">{entry.label}</span>
                      <span className="block text-[11px] text-faint">{relativeTime(entry.createdAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {me?.capabilities.ai.configured ? null : (
        <p className="rounded-control bg-info-soft px-4 py-3 text-[12.5px] leading-relaxed text-info">
          No AI model is connected, so the Tutor answers with grounded, quoted passages from your materials instead of generated explanations. Everything else works normally.
        </p>
      )}
    </div>
  )
}
