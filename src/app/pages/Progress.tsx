import { Flame, TrendingUp } from 'lucide-react'

import { ProgressBar, SectionTitle, StatTile } from '../components/bits'
import { Badge, Card, EmptyState, PageHeader, Skeleton } from '../components/ui'
import { useProgress } from '../lib/api'
import { relativeTime } from '../lib/format'

export function Progress() {
  const { data, isLoading } = useProgress()

  if (isLoading) return <Skeleton className="h-80" />
  if (!data) {
    return <EmptyState icon={<TrendingUp />} title="Progress is unavailable" description="Try refreshing." />
  }

  const maxDay = Math.max(1, ...data.days.map((day) => day.reviews))

  return (
    <div className="space-y-5">
      <PageHeader title="Progress" subtitle="What you have actually done. Time spent is shown separately from understanding." />

      <Card className="p-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
          <StatTile label="Reviews" value={data.totals.reviews} />
          <StatTile label="Minutes" value={data.totals.minutes} />
          <StatTile label="Quizzes" value={data.totals.quizzes} />
          <StatTile label="Notes" value={data.totals.notes} />
          <StatTile label="Materials" value={data.totals.documents} />
          <StatTile label="Streak" value={data.streak} note={`longest ${data.longestStreak}`} tone={data.streak > 0 ? 'warning' : undefined} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Card className="p-5">
          <SectionTitle title="Review activity" hint="Last 12 weeks of card reviews." />
          <div className="w-fit">
          <div className="grid grid-flow-col grid-rows-7 gap-1" aria-hidden>
            {data.days.map((day) => {
              const share = maxDay > 0 ? day.reviews / maxDay : 0
              const tone =
                day.reviews === 0 ? 'bg-raised' : share > 0.66 ? 'bg-accent' : share > 0.33 ? 'bg-accent/60' : 'bg-accent/30'
              return <span key={day.date} title={`${day.date}: ${day.reviews} reviews`} className={`size-3 rounded-[3px] ${tone}`} />
            })}
          </div>
          <div className="mt-2 flex justify-between text-[10.5px] text-faint">
            <span>12 weeks ago</span>
            <span>Today</span>
          </div>
          </div>

          <div className="mt-5 border-t border-line pt-4">
            <SectionTitle title="Recent activity" />
            <ul className="space-y-2">
              {data.recentActivity.slice(0, 8).map((entry) => (
                <li key={entry.id} className="flex items-center gap-2 text-[12.5px]">
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {entry.courseTitle && <Badge tone="neutral">{entry.courseTitle}</Badge>}
                  <span className="w-16 text-right text-[11px] text-faint">{relativeTime(entry.createdAt)}</span>
                </li>
              ))}
              {data.recentActivity.length === 0 && <li className="text-[12px] text-muted">No activity recorded yet.</li>}
            </ul>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle title="Course mastery" hint="Cards with an interval of a week or more count as learned." />
            {data.courseProgress.length === 0 ? (
              <p className="text-[12.5px] text-muted">No courses yet.</p>
            ) : (
              <ul className="space-y-3">
                {data.courseProgress.map((course) => (
                  <li key={course.courseId}>
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="min-w-0 truncate">{course.title}</span>
                      <span className="shrink-0 text-[11px] text-muted">
                        {course.mastered}/{course.total} cards
                        {course.accuracy !== null ? ` · ${course.accuracy}% quiz` : ''}
                      </span>
                    </div>
                    <ProgressBar value={course.total ? (course.mastered / course.total) * 100 : 0} tone="success" className="mt-1.5" />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Understanding" hint="Accuracy by topic from graded answers. Only objective answers count." />
            {data.topics.length === 0 ? (
              <p className="text-[12.5px] text-muted">Answer quizzes to build topic-level accuracy.</p>
            ) : (
              <ul className="space-y-2">
                {data.topics.slice(0, 10).map((topic) => (
                  <li key={`${topic.courseId}-${topic.topic}`} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px]">{topic.topic}</span>
                      <span className="block text-[10.5px] text-faint">{topic.courseTitle} · {topic.correct}/{topic.answered}</span>
                    </span>
                    <Badge tone={topic.accuracy >= 75 ? 'success' : topic.accuracy >= 50 ? 'warning' : 'danger'}>{topic.accuracy}%</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2">
              <Flame className="size-4 text-warning" />
              <p className="text-[13px] font-semibold">{data.streak} day streak</p>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
              A streak records days with real study activity. It is a habit signal — it is not treated as evidence of mastery, which comes from quiz accuracy and spaced-repetition intervals.
            </p>
          </Card>
        </div>
      </div>

      <p className="text-[11.5px] leading-relaxed text-faint">
        Minutes come from logged sessions. Reviews counted here are individual card ratings; quiz and tutor time is logged separately. Nothing in this view is estimated.
      </p>
    </div>
  )
}
