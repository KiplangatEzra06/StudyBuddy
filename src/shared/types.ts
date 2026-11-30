// Types shared by the Worker (src/worker) and the app (src/app).
// The backend is authoritative: every private row below carries an owner
// identity that the server derives from the session, never from the client.

export const BRAND = 'StudyBuddy'

export type Role = 'student' | 'admin'
export type AccountStatus = 'pending' | 'active' | 'suspended'

export interface SessionUser {
  sub: string
  name?: string
  email?: string
  picture?: string
}

export interface Me {
  user: SessionUser
  account: {
    sub: string
    username: string
    role: Role
    status: AccountStatus
    createdAt: number
    approvedAt: number | null
  }
  capabilities: {
    database: boolean
    files: boolean
    auth: 'password' | 'development'
    ai: { configured: boolean; provider: string; model: string }
  }
  /** Counts used by the shell: pending approvals for admins, review backlog. */
  badges: { dueCards: number; pendingApprovals: number; unreadNotifications: number }
}

// ---------------------------------------------------------------------------
// Courses

export interface Course {
  id: string
  title: string
  code: string | null
  term: string | null
  instructor: string | null
  description: string | null
  color: string
  topics: string[]
  archived: boolean
  createdAt: number
  updatedAt: number
  counts: {
    documents: number
    notes: number
    decks: number
    cards: number
    dueCards: number
    quizzes: number
    assignments: number
    openAssignments: number
    exams: number
    verifiedExams: number
  }
}

export interface CourseInput {
  title: string
  code?: string | null
  term?: string | null
  instructor?: string | null
  description?: string | null
  color?: string
  topics?: string[]
}

// ---------------------------------------------------------------------------
// Documents

export type DocumentStatus = 'queued' | 'processing' | 'ready' | 'failed' | 'unsupported'
export type DocumentKind = 'pdf' | 'docx' | 'pptx' | 'txt' | 'md' | 'csv' | 'other'

export interface DocumentSummary {
  id: string
  courseId: string | null
  courseTitle: string | null
  courseColor: string | null
  title: string
  kind: DocumentKind
  mime: string
  bytes: number
  status: DocumentStatus
  statusMessage: string | null
  aiProcessingAllowed: boolean
  pageCount: number | null
  extractedChars: number
  chunkCount: number
  tags: string[]
  createdAt: number
  updatedAt: number
}

export interface DocumentDetail extends DocumentSummary {
  excerpt: string
  /** Text extraction is unavailable for image-only or unsupported files. */
  extractable: boolean
  examPaperId: string | null
}

export type ContentGenerationInput = {
  kind: 'note' | 'flashcards' | 'quiz'
  courseId: string
  topic: string
  count: number
  difficulty: 'introductory' | 'intermediate' | 'advanced'
}

export type GeneratedContent =
  | { kind: 'note'; content: { title: string; body: string; tags: string[] } }
  | { kind: 'flashcards'; content: { title: string; description: string; cards: { front: string; back: string; hint: string | null }[] } }
  | { kind: 'quiz'; content: { title: string; description: string; questions: { kind: QuestionKind; prompt: string; options: string[]; answer: string; explanation: string; topic: string; points: number }[] } }

// ---------------------------------------------------------------------------
// Notes

export interface Note {
  id: string
  courseId: string | null
  courseTitle: string | null
  documentId: string | null
  documentTitle: string | null
  title: string
  body: string
  pinned: boolean
  tags: string[]
  createdAt: number
  updatedAt: number
}

// ---------------------------------------------------------------------------
// Flashcards

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy'

export interface Deck {
  id: string
  courseId: string | null
  courseTitle: string | null
  courseColor: string | null
  title: string
  description: string | null
  cardCount: number
  dueCount: number
  newCount: number
  learnedCount: number
  mastery: number
  lastStudiedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface Card {
  id: string
  deckId: string
  front: string
  back: string
  hint: string | null
  tags: string[]
  position: number
  state: {
    dueAt: number | null
    intervalDays: number
    ease: number
    reps: number
    lapses: number
    correct: number
    incorrect: number
    lastReviewedAt: number | null
  }
}

export interface ReviewSubmission {
  cardId: string
  rating: ReviewRating
  durationMs?: number
}

// ---------------------------------------------------------------------------
// Quizzes

export type QuestionKind = 'mcq' | 'true_false' | 'short_answer'

export interface QuizQuestion {
  id: string
  quizId: string
  kind: QuestionKind
  prompt: string
  options: string[]
  /** Present only for the owner's editor; never sent while an attempt runs. */
  answer?: string
  explanation: string | null
  topic: string | null
  points: number
  position: number
}

export interface QuizSummary {
  id: string
  courseId: string | null
  courseTitle: string | null
  courseColor: string | null
  title: string
  description: string | null
  questionCount: number
  timeLimitSec: number | null
  attempts: number
  bestScore: number | null
  lastAttemptAt: number | null
  createdAt: number
  updatedAt: number
}

export interface QuizDetail extends QuizSummary {
  questions: QuizQuestion[]
  topics: { topic: string; questions: number; correct: number; answered: number }[]
}

export interface AttemptQuestion {
  id: string
  kind: QuestionKind
  prompt: string
  options: string[]
  points: number
  topic: string | null
}

export interface Attempt {
  id: string
  quizId: string
  quizTitle: string
  startedAt: number
  finishedAt: number | null
  score: number
  maxScore: number
  durationMs: number
  questions: AttemptQuestion[]
  answers: { id: string | null; questionId: string; response: string; awarded: number | null; correct: boolean | null; feedback: string | null; explanation: string | null; answer: string | null }[]
}

export interface QuizResult {
  attemptId: string
  quizId: string
  score: number
  maxScore: number
  percent: number
  correctCount: number
  total: number
  needsReview: number
  topics: { topic: string; questions: number; correct: number; answered: number }[]
}

// ---------------------------------------------------------------------------
// Assignments

export type Priority = 'low' | 'medium' | 'high'
export type AssignmentStatus = 'todo' | 'in_progress' | 'done'

export interface Assignment {
  id: string
  courseId: string | null
  courseTitle: string | null
  courseColor: string | null
  title: string
  details: string | null
  dueAt: number | null
  priority: Priority
  status: AssignmentStatus
  completedAt: number | null
  createdAt: number
  updatedAt: number
}

// ---------------------------------------------------------------------------
// Activity and progress

export type ActivityKind =
  | 'document_uploaded'
  | 'note_created'
  | 'deck_created'
  | 'card_reviewed'
  | 'deck_reviewed'
  | 'quiz_completed'
  | 'assignment_completed'
  | 'tutor_session'
  | 'exam_analyzed'

export interface ActivityEntry {
  id: string
  kind: ActivityKind
  label: string
  courseId: string | null
  courseTitle: string | null
  minutes: number
  createdAt: number
}

export interface DashboardData {
  greetingName: string
  today: {
    reviewsDone: number
    reviewsTarget: number
    minutes: number
    cardsDue: number
    assignmentsDue: number
    streak: number
  }
  courses: Course[]
  upcoming: Assignment[]
  recentActivity: ActivityEntry[]
  dueDecks: Deck[]
  weakTopics: { topic: string; accuracy: number; attempts: number; courseId: string | null; courseTitle: string | null }[]
  examReadiness: { courseId: string; courseTitle: string; verifiedPapers: number; predictionsReady: boolean }[]
  recommendations: { id: string; title: string; reason: string; href: string; kind: 'review' | 'quiz' | 'tutor' | 'exam' | 'plan' }[]
  notifications: Notification[]
}

export interface Notification {
  id: string
  kind: 'info' | 'reminder' | 'system'
  title: string
  body: string | null
  href: string | null
  readAt: number | null
  createdAt: number
}

export interface ProgressData {
  streak: number
  longestStreak: number
  totals: { reviews: number; minutes: number; quizzes: number; notes: number; documents: number; assignmentsDone: number }
  days: { date: string; reviews: number; minutes: number }[]
  courseProgress: { courseId: string; title: string; color: string; mastered: number; total: number; accuracy: number | null }[]
  topics: { courseId: string; courseTitle: string; topic: string; answered: number; correct: number; accuracy: number }[]
  recentActivity: ActivityEntry[]
}

// ---------------------------------------------------------------------------
// AI Tutor

export type TutorMode = 'explain' | 'socratic' | 'quiz_me' | 'summarise' | 'problem_solving' | 'exam_prep'

export type Grounding = 'materials' | 'general' | 'mixed' | 'insufficient'

export interface TutorSource {
  documentId: string
  documentTitle: string
  ordinal: number
  snippet: string
  kind: 'document' | 'note' | 'flashcard'
  sourceId: string
}

export interface TutorMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  mode: TutorMode | null
  grounding: Grounding | null
  sources: TutorSource[]
  provider: string | null
  createdAt: number
}

export interface TutorThread {
  id: string
  courseId: string | null
  courseTitle: string | null
  courseColor: string | null
  mode: TutorMode
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
  lastMessage: string | null
}

export interface TutorThreadDetail {
  thread: TutorThread
  messages: TutorMessage[]
}

export type MemoryDomain = 'learner_profile' | 'course_context' | 'concept_mastery' | 'study_preferences' | 'session_context'

export interface TutorMemoryEntry {
  id: string
  domain: MemoryDomain
  key: string
  value: string
  weight: number
  updatedAt: number
}

// ---------------------------------------------------------------------------
// Examination analysis

export interface ExamQuestion {
  id: string
  ordinal: number
  text: string
  topic: string | null
  marks: number | null
  kind: 'mcq' | 'short' | 'structured' | 'essay' | 'unknown'
}

export interface ExamPaper {
  id: string
  courseId: string | null
  courseTitle: string | null
  documentId: string | null
  documentTitle: string | null
  title: string
  year: number | null
  verified: boolean
  verifiedAt: number | null
  questionCount: number
  topics: { topic: string; questions: number; marks: number }[]
  createdAt: number
}

export interface ExamAnalysis {
  courseId: string
  courseTitle: string
  verifiedPapers: number
  requiredPapers: number
  predictionsEnabled: boolean
  papers: ExamPaper[]
  topicDistribution: { topic: string; questions: number; marks: number; papers: number; share: number }[]
  observedPatterns: string[]
  predictions: TopicPrediction[]
  notes: string[]
}

export interface TopicPrediction {
  topic: string
  confidence: 'low' | 'medium' | 'high'
  score: number
  evidence: string[]
  rationale: string
}

// ---------------------------------------------------------------------------
// Administration

export interface AdminUser {
  sub: string
  username: string
  email: string | null
  name: string | null
  role: Role
  status: AccountStatus
  createdAt: number
  lastSeenAt: number | null
  approvedBy: string | null
  counts: { documents: number; notes: number; decks: number; attempts: number }
}

export interface AuditEntry {
  id: string
  actor: string
  action: string
  target: string | null
  detail: Record<string, unknown> | null
  createdAt: number
}

export interface AdminOverview {
  totals: { accounts: number; pending: number; suspended: number; active: number; documents: number; failures: number }
  recentAudit: AuditEntry[]
  failures: { id: string; kind: 'document' | 'exam'; title: string; owner: string; message: string | null; createdAt: number }[]
  backups: { id: string; createdAt: number; bytes: number; tables: number; status: string }[]
  ai: { configured: boolean; provider: string; model: string; requests7d: number; tokens7d: number }
  settings: PlatformSettings
}

export interface PlatformSettings {
  registrationOpen: boolean
  aiEnabled: boolean
  tutorDailyMessageLimit: number
  predictionsRequiredPapers: number
  retentionDays: number
}

export interface ExportSummary {
  id: string
  createdAt: number
  bytes: number
  tables: number
}
