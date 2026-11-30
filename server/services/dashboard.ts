// Dashboard and progress read models. Both are derived from stored activity;
// nothing here is invented for presentation.

import { DAY, now, parseJson, streakFrom } from '../db'
import type { ActivityEntry, DashboardData, Notification, ProgressData } from '../../src/shared/types'
import { activityDays, listCourses } from './courses'
import { listDecks } from './flashcards'
import { upcomingAssignments } from './assignments'
import { listQuizzes, topicPerformance } from './quizzes'

type Row = Record<string, unknown>

export function mapActivity(r: Row): ActivityEntry {
  return {
    id: r.id as string,
    kind: r.kind as ActivityEntry['kind'],
    label: r.label as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    minutes: Number(r.minutes ?? 0),
    createdAt: Number(r.created_at),
  }
}

async function recentActivity(db: D1Database, owner: string, limit = 12): Promise<ActivityEntry[]> {
  const rows = await db
    .prepare(
      `SELECT a.*, c.title AS course_title FROM activity a LEFT JOIN courses c ON c.id = a.course_id
       WHERE a.owner_sub = ? ORDER BY a.created_at DESC LIMIT ?`,
    )
    .bind(owner, limit)
    .all<Row>()
  return rows.results.map(mapActivity)
}

function startOfToday(): number {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  return date.getTime()
}

export async function loadDashboard(db: D1Database, owner: string, name: string, reviewTarget = 20): Promise<DashboardData> {
  const today = startOfToday()
  const courses = await listCourses(db, owner)
  const [todayRows, todayMinutes, dueRow, streakDays, upcoming, decks, activity, notifications, weakTopics, examRows] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS reviews FROM reviews WHERE owner_sub = ? AND created_at >= ?`)
      .bind(owner, today)
      .first<{ reviews: number }>(),
    db
      .prepare(`SELECT COALESCE(SUM(minutes), 0) AS minutes FROM activity WHERE owner_sub = ? AND created_at >= ?`)
      .bind(owner, today)
      .first<{ minutes: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS n FROM cards c LEFT JOIN card_state s ON s.card_id = c.id WHERE c.owner_sub = ? AND (s.due_at IS NULL OR s.due_at <= ?)`)
      .bind(owner, now())
      .first<{ n: number }>(),
    activityDays(db, owner, now() - 400 * DAY).then(streakFrom),
    upcomingAssignments(db, owner, 6),
    listDecks(db, owner),
    recentActivity(db, owner, 8),
    db.prepare(`SELECT * FROM notifications WHERE owner_sub = ? ORDER BY created_at DESC LIMIT 5`).bind(owner).all<Row>(),
    topicPerformance(db, owner),
    db
      .prepare(
        `SELECT c.id, c.title,
          (SELECT COUNT(*) FROM exam_papers e WHERE e.owner_sub = c.owner_sub AND e.course_id = c.id AND e.verified = 1) AS verified
         FROM courses c WHERE c.owner_sub = ? AND c.archived = 0 ORDER BY c.updated_at DESC LIMIT 5`,
      )
      .bind(owner)
      .all<{ id: string; title: string; verified: number }>(),
  ])

  const dueCards = Number(dueRow?.n ?? 0)
  const reviewsDone = Number(todayRows?.reviews ?? 0)
  const minutes = Number(todayMinutes?.minutes ?? 0)
  const dueAssignments = upcoming.filter((assignment) => assignment.dueAt !== null && assignment.dueAt < today + DAY).length

  const weak = weakTopics
    .filter((topic) => topic.answered >= 2 && topic.accuracy < 75)
    .slice(0, 3)
    .map((topic) => ({ topic: topic.topic, accuracy: topic.accuracy, attempts: topic.answered, courseId: topic.courseId, courseTitle: topic.courseTitle }))

  const recommendations: DashboardData['recommendations'] = []
  if (dueCards > 0) {
    recommendations.push({
      id: 'review-due',
      kind: 'review',
      title: `Review ${Math.min(dueCards, 20)} cards`,
      reason: `${dueCards} card${dueCards === 1 ? ' is' : 's are'} due across your decks.`,
      href: '/flashcards/review',
    })
  }
  if (weak.length) {
    recommendations.push({
      id: 'weak-topic',
      kind: 'quiz',
      title: `Practise ${weak[0].topic}`,
      reason: `You are at ${weak[0].accuracy}% on this topic over ${weak[0].attempts} questions.`,
      href: '/quizzes',
    })
  }
  const readyExam = examRows.results.find((course) => Number(course.verified) >= 3)
  if (readyExam) {
    recommendations.push({
      id: `exam-${readyExam.id}`,
      kind: 'exam',
      title: `Review ${readyExam.title} exam patterns`,
      reason: `${readyExam.verified} verified papers are available, so evidence-based priorities can be generated.`,
      href: `/exams?course=${readyExam.id}`,
    })
  }
  const overdue = upcoming.filter((assignment) => assignment.dueAt && assignment.dueAt < now())
  if (overdue.length) {
    recommendations.push({
      id: 'overdue',
      kind: 'plan',
      title: `Clear ${overdue.length} overdue assignment${overdue.length === 1 ? '' : 's'}`,
      reason: overdue[0].title,
      href: '/assignments',
    })
  }
  if (recommendations.length < 4 && courses.length > 0) {
    recommendations.push({
      id: 'tutor',
      kind: 'tutor',
      title: 'Ask the Tutor about a weak concept',
      reason: 'Grounded answers cite the exact passages in your materials.',
      href: '/tutor',
    })
  }
  if (recommendations.length === 0) {
    recommendations.push({
      id: 'start',
      kind: 'plan',
      title: 'Create your first course',
      reason: 'Courses group your materials, notes, decks and papers.',
      href: '/courses',
    })
  }

  return {
    greetingName: name.split(/\s+/)[0] || 'there',
    today: {
      reviewsDone,
      reviewsTarget: reviewTarget,
      minutes,
      cardsDue: dueCards,
      assignmentsDue: dueAssignments,
      streak: streakDays.current,
    },
    courses: courses.slice(0, 4),
    upcoming,
    recentActivity: activity,
    dueDecks: decks.filter((deck) => deck.dueCount > 0).slice(0, 3),
    weakTopics: weak,
    examReadiness: examRows.results.map((course) => ({
      courseId: course.id,
      courseTitle: course.title,
      verifiedPapers: Number(course.verified),
      predictionsReady: Number(course.verified) >= 3,
    })),
    recommendations: recommendations.slice(0, 4),
    notifications: notifications.results.map(
      (row): Notification => ({
        id: row.id as string,
        kind: row.kind as Notification['kind'],
        title: row.title as string,
        body: (row.body as string | null) ?? null,
        href: (row.href as string | null) ?? null,
        readAt: row.read_at === null || row.read_at === undefined ? null : Number(row.read_at),
        createdAt: Number(row.created_at),
      }),
    ),
  }
}

export async function loadProgress(db: D1Database, owner: string): Promise<ProgressData> {
  const since = now() - 84 * DAY
  const [totals, days, courses, courseQuiz, activity, quizCount, noteCount, documentCount, assignmentCount, allDays] = await Promise.all([
    db
      .prepare(`SELECT (SELECT COUNT(*) FROM reviews WHERE owner_sub = ?) AS reviews, (SELECT COALESCE(SUM(minutes), 0) FROM activity WHERE owner_sub = ?) AS minutes`)
      .bind(owner, owner)
      .first<{ reviews: number; minutes: number }>(),
    db
      .prepare(
        `SELECT day, COALESCE(SUM(minutes), 0) AS minutes, COALESCE(SUM(reviews), 0) AS reviews
         FROM (
           SELECT to_char(to_timestamp(created_at / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, minutes, 0 AS reviews
             FROM activity WHERE owner_sub = ? AND created_at >= ?
           UNION ALL
           SELECT to_char(to_timestamp(created_at / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, 0 AS minutes, 1 AS reviews
             FROM reviews WHERE owner_sub = ? AND created_at >= ?
         ) per_day
         GROUP BY day ORDER BY day`,
      )
      .bind(owner, since, owner, since)
      .all<{ day: string; reviews: number; minutes: number }>(),
    listCourses(db, owner),
    db
      .prepare(
        `SELECT q.course_id, c.title AS course_title, c.color,
           COUNT(qa.id) AS answered, SUM(CASE WHEN qa.correct = 1 THEN 1 ELSE 0 END) AS correct
         FROM quiz_answers qa JOIN quiz_questions qq2 ON qq2.id = qa.question_id JOIN quizzes q ON q.id = qq2.quiz_id JOIN courses c ON c.id = q.course_id
         WHERE qa.owner_sub = ? AND qa.correct IS NOT NULL GROUP BY q.course_id, c.title, c.color`,
      )
      .bind(owner)
      .all<{ course_id: string; course_title: string; color: string; answered: number; correct: number }>(),
    recentActivity(db, owner, 20),
    db.prepare(`SELECT COUNT(*) AS n FROM quiz_attempts WHERE owner_sub = ? AND finished_at IS NOT NULL`).bind(owner).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM notes WHERE owner_sub = ?`).bind(owner).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM documents WHERE owner_sub = ?`).bind(owner).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM assignments WHERE owner_sub = ? AND status = 'done'`).bind(owner).first<{ n: number }>(),
    activityDays(db, owner, now() - 400 * DAY),
  ])

  const quizByCourse = new Map(courseQuiz.results.map((row) => [row.course_id, row]))
  const dayMap = new Map(days.results.map((row) => [row.day, row]))
  const series: ProgressData['days'] = []
  const cursor = new Date()
  cursor.setUTCHours(0, 0, 0, 0)
  cursor.setUTCDate(cursor.getUTCDate() - 83)
  for (let i = 0; i < 84; i++) {
    const key = cursor.toISOString().slice(0, 10)
    const row = dayMap.get(key)
    series.push({ date: key, reviews: Number(row?.reviews ?? 0), minutes: Number(row?.minutes ?? 0) })
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }

  const courseProgress = await Promise.all(
    courses.map(async (course) => {
      const cards = await db
        .prepare(
          `SELECT COUNT(*) AS total,
            SUM(CASE WHEN s.interval_days >= 7 THEN 1 ELSE 0 END) AS mastered
           FROM cards c JOIN decks d ON d.id = c.deck_id LEFT JOIN card_state s ON s.card_id = c.id
           WHERE c.owner_sub = ? AND d.course_id = ?`,
        )
        .bind(owner, course.id)
        .first<{ total: number; mastered: number | null }>()
      const quiz = quizByCourse.get(course.id)
      return {
        courseId: course.id,
        title: course.title,
        color: course.color,
        mastered: Number(cards?.mastered ?? 0),
        total: Number(cards?.total ?? 0),
        accuracy: quiz && Number(quiz.answered) ? Math.round((Number(quiz.correct) / Number(quiz.answered)) * 100) : null,
      }
    }),
  )

  const topics = await topicPerformance(db, owner)
  const streak = streakFrom(allDays)
  return {
    streak: streak.current,
    longestStreak: streak.longest,
    totals: {
      reviews: Number(totals?.reviews ?? 0),
      minutes: Number(totals?.minutes ?? 0),
      quizzes: Number(quizCount?.n ?? 0),
      notes: Number(noteCount?.n ?? 0),
      documents: Number(documentCount?.n ?? 0),
      assignmentsDone: Number(assignmentCount?.n ?? 0),
    },
    days: series,
    courseProgress,
    topics: topics
      .filter((topic) => topic.answered > 0)
      .map((topic) => ({
        courseId: topic.courseId ?? '',
        courseTitle: topic.courseTitle ?? 'No course',
        topic: topic.topic,
        answered: topic.answered,
        correct: topic.correct,
        accuracy: topic.accuracy,
      })),
    recentActivity: activity,
  }
}

export async function unreadNotifications(db: D1Database, owner: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE owner_sub = ? AND read_at IS NULL`).bind(owner).first<{ n: number }>()
  return Number(row?.n ?? 0)
}

export async function pendingQuizzes(db: D1Database, owner: string): Promise<{ id: string; title: string; courseId: string | null; courseTitle: string | null }[]> {
  const quizzes = await listQuizzes(db, owner)
  return quizzes.slice(0, 3).map((quiz) => ({ id: quiz.id, title: quiz.title, courseId: quiz.courseId, courseTitle: quiz.courseTitle }))
}

export function courseTopicList(row: { topics_json?: unknown }): string[] {
  return parseJson<string[]>(row.topics_json, [])
}
