// Sample workspace for the loopback development identity only. It exists so the
// local preview has something to show before real materials are uploaded, and
// it is marked as sample data in the UI. Real accounts always start empty.

import { id, now } from './db'

const DAY = 86_400_000

export async function seedDemoWorkspace(db: D1Database, owner: string): Promise<void> {
  const existing = await db.prepare(`SELECT COUNT(*) AS n FROM courses WHERE owner_sub = ?`).bind(owner).first<{ n: number }>()
  if (Number(existing?.n ?? 0) > 0) return
  const seeded = await db.prepare(`SELECT value FROM platform_settings WHERE key = ?`).bind(`demo_seeded:${owner}`).first()
  if (seeded) return

  const t = now()
  const cognitive = id()
  const stats = id()
  const systems = id()

  const courses = [
    {
      id: cognitive,
      title: 'Cognitive Psychology',
      code: 'PSY 214',
      term: 'Semester 2',
      instructor: 'Dr. Achieng',
      description: 'Memory, attention and decision making, with an emphasis on classic experiments.',
      color: '#6d5efc',
      topics: ['Working memory', 'Long-term memory', 'Attention', 'Forgetting', 'Decision making', 'Learning and conditioning'],
    },
    {
      id: stats,
      title: 'Applied Statistics',
      code: 'STA 201',
      term: 'Semester 2',
      instructor: 'Prof. Kimani',
      description: 'Inference, hypothesis testing and regression for applied research.',
      color: '#0d9488',
      topics: ['Descriptive statistics', 'Probability distributions', 'Hypothesis testing', 'Regression', 'Confidence intervals', 'Sampling'],
    },
    {
      id: systems,
      title: 'Operating Systems',
      code: 'CSC 310',
      term: 'Semester 2',
      instructor: 'Dr. Otieno',
      description: 'Processes, scheduling, memory management and concurrency.',
      color: '#ea580c',
      topics: ['Process scheduling', 'Deadlock', 'Virtual memory', 'File systems', 'Concurrency', 'Inter-process communication'],
    },
  ]

  const statements: D1PreparedStatement[] = []
  for (const course of courses) {
    statements.push(
      db
        .prepare(
          `INSERT INTO courses (id, owner_sub, title, code, term, instructor, description, color, topics_json, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .bind(course.id, owner, course.title, course.code, course.term, course.instructor, course.description, course.color, JSON.stringify(course.topics), t, t),
    )
  }

  const noteId = id()
  statements.push(
    db
      .prepare(`INSERT INTO notes (id, owner_sub, course_id, title, body, pinned, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, '[]', ?, ?)`)
      .bind(
        noteId,
        owner,
        cognitive,
        'Working memory: what I keep mixing up',
        'Baddeley & Hitch model: central executive, phonological loop, visuospatial sketchpad, episodic buffer.\n\nI keep confusing the episodic buffer with long-term memory. The buffer binds information across modalities but is still capacity limited.\n\nRevision question: what evidence separates the phonological loop from the sketchpad? Dual-task interference studies — verbal tasks interfere with verbal span, spatial tasks with spatial span.',
        t,
        t,
      ),
  )

  const deck = id()
  statements.push(
    db
      .prepare(`INSERT INTO decks (id, owner_sub, course_id, title, description, last_studied_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(deck, owner, cognitive, 'Memory models', 'Core distinctions for the mid-semester test.', t - 2 * DAY, t, t),
  )
  const cards: [string, string, string | null][] = [
    ['What is the capacity of the phonological loop?', 'About two seconds of spoken material, around 7 ± 2 items without rehearsal.', 'Think about the word-length effect.'],
    ['Define working memory.', 'A limited-capacity system for temporarily holding and manipulating information during cognitive tasks.', null],
    ['What does the central executive do?', 'Allocates attention and coordinates the phonological loop and visuospatial sketchpad.', null],
    ['What is the word-length effect?', 'Short words are recalled better than long words because they take less time to rehearse in the phonological loop.', null],
    ['What evidence supports separate verbal and spatial stores?', 'Dual-task studies: concurrent verbal tasks impair verbal span but not spatial span, and vice versa.', null],
    ['What is encoding specificity?', 'Retrieval is best when the cues present at recall match those present at encoding.', null],
  ]
  const cardIds: string[] = []
  cards.forEach(([front, back, hint], i) => {
    const cardId = id()
    cardIds.push(cardId)
    statements.push(
      db
        .prepare(`INSERT INTO cards (id, owner_sub, deck_id, front, back, hint, tags_json, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`)
        .bind(cardId, owner, deck, front, back, hint, i, t, t),
    )
    if (i < 3) {
      statements.push(
        db
          .prepare(`INSERT INTO card_state (card_id, owner_sub, deck_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at, correct, incorrect) VALUES (?, ?, ?, 2.5, ?, ?, 0, ?, ?, ?, ?)`)
          .bind(cardId, owner, deck, i === 0 ? 3 : 1, i + 1, i === 2 ? t - DAY : t + (i + 1) * DAY, t - 3 * DAY, i + 2, 1),
      )
    }
  })

  // Seeded review history so the dashboard total and the activity heatmap show
  // the same thing the activity feed describes.
  const reviewDaysAgo = [0, 0, 0, 1, 2, 3, 5, 6, 9, 12, 13, 18, 20]
  reviewDaysAgo.forEach((daysAgo, i) => {
    statements.push(
      db
        .prepare(`INSERT INTO reviews (id, owner_sub, card_id, deck_id, course_id, rating, correct, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, cardIds[i % cardIds.length], deck, cognitive, i % 3 === 0 ? 'hard' : 'good', 1, 4200, t - daysAgo * DAY - i * 60_000),
    )
  })

  const quiz = id()
  statements.push(
    db
      .prepare(`INSERT INTO quizzes (id, owner_sub, course_id, title, description, time_limit_sec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(quiz, owner, cognitive, 'Memory models check', 'Ten-minute retrieval practice.', 600, t, t),
  )
  const questions: { kind: 'mcq' | 'true_false' | 'short_answer'; prompt: string; options: string[]; answer: string; topic: string }[] = [
    { kind: 'mcq', prompt: 'Which component of working memory binds information across modalities?', options: ['Central executive', 'Episodic buffer', 'Phonological loop', 'Visuospatial sketchpad'], answer: 'Episodic buffer', topic: 'Working memory' },
    { kind: 'true_false', prompt: 'The phonological loop holds roughly two seconds of spoken material.', options: [], answer: 'True', topic: 'Working memory' },
    { kind: 'short_answer', prompt: 'Explain encoding specificity in one or two sentences.', options: [], answer: 'Retrieval improves when the cues at recall match those encoded with the memory.', topic: 'Long-term memory' },
  ]
  questions.forEach((question, i) => {
    statements.push(
      db
        .prepare(`INSERT INTO quiz_questions (id, owner_sub, quiz_id, kind, prompt, options_json, answer, explanation, topic, points, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
        .bind(
          id(),
          owner,
          quiz,
          question.kind,
          question.prompt,
          JSON.stringify(question.options),
          question.answer,
          question.kind === 'short_answer' ? 'Look for a link between encoding context and retrieval cues.' : null,
          question.topic,
          i,
        ),
    )
  })

  const assignments: [string, string | null, number, 'low' | 'medium' | 'high', string][] = [
    ['Problem set 3: sampling distributions', stats, t + 2 * DAY, 'high', 'todo'],
    ['Lab report: memory experiment', cognitive, t + 5 * DAY, 'medium', 'in_progress'],
    ['Read chapter 8: virtual memory', systems, t + 9 * DAY, 'low', 'todo'],
    ['Quiz revision: working memory', cognitive, t - DAY, 'medium', 'done'],
  ]
  for (const [title, courseId, dueAt, priority, status] of assignments) {
    statements.push(
      db
        .prepare(`INSERT INTO assignments (id, owner_sub, course_id, title, details, due_at, priority, status, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, courseId, title, dueAt, priority, status, status === 'done' ? t - DAY : null, t, t),
    )
  }

  // Three small verified sample papers so the examination pipeline has
  // something to demonstrate. They are clearly labelled sample data.
  const paperTopics: string[][] = [
    ['Working memory', 'Attention', 'Decision making'],
    ['Working memory', 'Long-term memory', 'Decision making', 'Forgetting'],
    ['Working memory', 'Attention', 'Decision making', 'Learning and conditioning'],
  ]
  paperTopics.forEach((topics, paperIndex) => {
    const examId = id()
    statements.push(
      db
        .prepare(`INSERT INTO exam_papers (id, owner_sub, course_id, document_id, title, year, verified, verified_at, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?, 1, ?, ?, ?)`)
        .bind(examId, owner, cognitive, `Cognitive Psychology past paper (sample ${paperIndex + 1})`, 2022 + paperIndex, t, t, t),
    )
    topics.forEach((topic, questionIndex) => {
      statements.push(
        db
          .prepare(`INSERT INTO exam_questions (id, owner_sub, exam_id, course_id, ordinal, text, topic, marks, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'essay')`)
          .bind(
            id(),
            owner,
            examId,
            cognitive,
            questionIndex,
            `Discuss ${topic.toLowerCase()} with reference to at least two studies and evaluate the strength of the evidence.`,
            topic,
            10,
          ),
      )
    })
  })

  const activityKinds: [string, string, string, number][] = [
    ['document_uploaded', 'Uploaded Lecture 4 — Attention.pdf', cognitive, 2],
    ['note_created', 'Wrote Working memory: what I keep mixing up', cognitive, 6],
    ['deck_created', 'Created deck Memory models', cognitive, 4],
    ['card_reviewed', 'Reviewed 6 cards', cognitive, 5],
    ['quiz_completed', 'Scored 67% on Memory models check', cognitive, 8],
  ]
  activityKinds.forEach(([kind, label, courseId, minutes], i) => {
    statements.push(
      db
        .prepare(`INSERT INTO activity (id, owner_sub, kind, label, course_id, minutes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, kind, label, courseId, minutes, t - i * 4 * 3_600_000),
    )
  })

  statements.push(
    db.prepare(`INSERT INTO notifications (id, owner_sub, kind, title, body, href, read_at, created_at) VALUES (?, ?, 'info', ?, ?, ?, NULL, ?)`).bind(
      id(),
      owner,
      'Sample workspace loaded',
      'This loopback development account starts with sample courses and materials so the preview is useful. Clear it from Settings at any time.',
      '/settings',
      t,
    ),
    db.prepare(`INSERT INTO platform_settings (key, value, updated_at) VALUES (?, 'true', ?)`).bind(`demo_seeded:${owner}`, t),
  )

  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
}

export async function clearDemoWorkspace(db: D1Database, owner: string): Promise<void> {
  const tables = [
    'courses',
    'documents',
    'document_chunks',
    'notes',
    'decks',
    'cards',
    'card_state',
    'reviews',
    'quizzes',
    'quiz_questions',
    'quiz_attempts',
    'quiz_answers',
    'assignments',
    'activity',
    'tutor_threads',
    'tutor_messages',
    'tutor_memory',
    'tutor_usage',
    'exam_papers',
    'exam_questions',
    'notifications',
  ]
  await db.batch(tables.map((table) => db.prepare(`DELETE FROM ${table} WHERE owner_sub = ?`).bind(owner)))
}
