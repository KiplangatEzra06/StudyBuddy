import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import type {
  AdminOverview,
  AdminUser,
  Assignment,
  Attempt,
  AuditEntry,
  Course,
  ContentGenerationInput,
  DashboardData,
  Deck,
  DocumentDetail,
  DocumentSummary,
  ExamAnalysis,
  ExamPaper,
  ExamQuestion,
  ExportSummary,
  GeneratedContent,
  Me,
  Note,
  Notification,
  ProgressData,
  QuizDetail,
  QuizQuestion,
  QuizResult,
  QuizSummary,
  ReviewRating,
  TutorThread,
  TutorThreadDetail,
  TutorMemoryEntry,
  TutorMessage,
} from '../../shared/types'
import { cacheClearAccount, cacheGet, cacheSet } from './offline'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message)
  }
}

// The signed-in account scopes in-memory query keys and the IndexedDB cache, so
// two accounts in one browser profile can never read each other's data.
let currentSub: string | null = null
let epoch = 0
const inflight = new Set<AbortController>()

export function setApiAccount(sub: string | null): void {
  if (currentSub === sub) return
  currentSub = sub
  epoch++
  for (const controller of inflight) controller.abort()
  inflight.clear()
}

export const apiAccount = () => currentSub

export async function switchAccount(previous: string | null, next: string | null): Promise<void> {
  setApiAccount(next)
  if (previous && previous !== next) await cacheClearAccount(previous)
}

export const qk = (name: string, ...parts: (string | number | null | undefined)[]) => [currentSub ?? 'anonymous', name, ...parts] as const

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init
  const method = rest.method ?? 'GET'
  const controller = new AbortController()
  inflight.add(controller)
  const startedAt = epoch
  const sub = currentSub
  const cacheKey = `${path}`
  try {
    if (method !== 'GET' && typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new ApiError(0, 'You are offline. Changes are not queued in this version — reconnect and try again.', 'offline')
    }
    let response: Response
    try {
      response = await fetch(`/api${path}`, {
        credentials: 'same-origin',
        ...rest,
        headers: {
          accept: 'application/json',
          ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(rest.headers ?? {}),
        },
        body: json !== undefined ? JSON.stringify(json) : rest.body,
        signal: controller.signal,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      if (method === 'GET' && sub) {
        const cached = await cacheGet<T>(sub, cacheKey)
        if (cached) return cached.value
      }
      throw new ApiError(0, navigator.onLine ? 'The server could not be reached.' : 'You are offline and this screen has not been cached yet.', 'offline')
    }
    if (!response.ok) {
      let message = response.statusText
      let code: string | undefined
      try {
        const payload = (await response.json()) as { error?: string; message?: string; code?: string }
        message = payload.message ?? payload.error ?? message
        code = payload.code
      } catch {
        /* no body */
      }
      throw new ApiError(response.status, message || 'Request failed.', code)
    }
    const data = (await response.json()) as T
    if (method === 'GET' && sub && startedAt === epoch) void cacheSet(sub, cacheKey, data)
    return data
  } finally {
    inflight.delete(controller)
  }
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

// --- queries ---------------------------------------------------------------

export const useMe = () => useQuery({ queryKey: qk('me'), queryFn: () => api<Me>('/me'), retry: false, staleTime: 60_000 })
export const useDashboard = () => useQuery({ queryKey: qk('dashboard'), queryFn: () => api<DashboardData>('/dashboard') })
export const useProgress = () => useQuery({ queryKey: qk('progress'), queryFn: () => api<ProgressData>('/progress') })
export const useNotifications = () => useQuery({ queryKey: qk('notifications'), queryFn: () => api<{ items: Notification[] }>('/notifications') })

export const useCourses = (archived = false) =>
  useQuery({ queryKey: qk('courses', archived ? 'archived' : 'active'), queryFn: () => api<{ items: Course[] }>(`/courses${archived ? '?archived=1' : ''}`) })
export const useCourse = (id: string | undefined) => useQuery({ queryKey: qk('course', id), queryFn: () => api<{ course: Course }>(`/courses/${id}`), enabled: Boolean(id) })

export const useDocuments = (filters: { courseId?: string; q?: string } = {}) => {
  const params = new URLSearchParams()
  if (filters.courseId) params.set('courseId', filters.courseId)
  if (filters.q) params.set('q', filters.q)
  const suffix = params.toString()
  return useQuery({ queryKey: qk('documents', suffix), queryFn: () => api<{ items: DocumentSummary[] }>(`/documents${suffix ? `?${suffix}` : ''}`) })
}
export const useDocument = (id: string | undefined) =>
  useQuery({ queryKey: qk('document', id), queryFn: () => api<{ document: DocumentDetail }>(`/documents/${id}`), enabled: Boolean(id) })
export const useDocumentText = (id: string | undefined) =>
  useQuery({ queryKey: qk('document-text', id), queryFn: () => api<{ title: string; text: string; status: string; message: string | null }>(`/documents/${id}/text`), enabled: Boolean(id) })

export const useNotes = (filters: { courseId?: string; q?: string } = {}) => {
  const params = new URLSearchParams()
  if (filters.courseId) params.set('courseId', filters.courseId)
  if (filters.q) params.set('q', filters.q)
  const suffix = params.toString()
  return useQuery({ queryKey: qk('notes', suffix), queryFn: () => api<{ items: Note[] }>(`/notes${suffix ? `?${suffix}` : ''}`) })
}

export const useDecks = (courseId?: string) =>
  useQuery({ queryKey: qk('decks', courseId), queryFn: () => api<{ items: Deck[] }>(`/flashcards/decks${courseId ? `?courseId=${courseId}` : ''}`) })
export const useDeck = (id: string | undefined) =>
  useQuery({ queryKey: qk('deck', id), queryFn: () => api<{ deck: Deck; cards: import('../../shared/types').Card[] }>(`/flashcards/decks/${id}`), enabled: Boolean(id) })
export const useReviewQueue = (params: { deckId?: string; courseId?: string; limit?: number } = {}) => {
  const search = new URLSearchParams()
  if (params.deckId) search.set('deckId', params.deckId)
  if (params.courseId) search.set('courseId', params.courseId)
  search.set('limit', String(params.limit ?? 20))
  return useQuery({
    queryKey: qk('queue', params.deckId, params.courseId, params.limit),
    queryFn: () => api<{ items: { card: import('../../shared/types').Card; deck: { id: string; title: string; courseId: string | null; courseTitle: string | null; color: string } }[] }>(`/flashcards/queue?${search.toString()}`),
  })
}

export const useQuizzes = (courseId?: string) =>
  useQuery({ queryKey: qk('quizzes', courseId), queryFn: () => api<{ items: QuizSummary[] }>(`/quizzes${courseId ? `?courseId=${courseId}` : ''}`) })
export const useQuiz = (id: string | undefined) => useQuery({ queryKey: qk('quiz', id), queryFn: () => api<{ quiz: QuizDetail }>(`/quizzes/${id}`), enabled: Boolean(id) })
export const useAttempt = (id: string | undefined) =>
  useQuery({ queryKey: qk('attempt', id), queryFn: () => api<{ result: QuizResult; attempt: Attempt }>(`/quizzes/attempts/${id}/result`), enabled: Boolean(id) })
export const useQuizHistory = () => useQuery({ queryKey: qk('quiz-history'), queryFn: () => api<{ items: { id: string; quizId: string; quizTitle: string; percent: number; finishedAt: number | null; needsReview: number }[] }>('/quizzes/history') })

export const useAssignments = (courseId?: string) =>
  useQuery({ queryKey: qk('assignments', courseId), queryFn: () => api<{ items: Assignment[] }>(`/assignments${courseId ? `?courseId=${courseId}` : ''}`) })

export const useTutorThreads = () => useQuery({ queryKey: qk('tutor-threads'), queryFn: () => api<{ items: TutorThread[] }>('/tutor/threads') })
export const useTutorThread = (id: string | undefined) =>
  useQuery({ queryKey: qk('tutor-thread', id), queryFn: () => api<TutorThreadDetail>(`/tutor/threads/${id}`), enabled: Boolean(id) })
export const useTutorMemory = () => useQuery({ queryKey: qk('tutor-memory'), queryFn: () => api<{ items: TutorMemoryEntry[] }>('/tutor/memory') })

export const useExamAnalysis = (courseId: string | undefined) =>
  useQuery({ queryKey: qk('exam-analysis', courseId), queryFn: () => api<ExamAnalysis>(`/exams/analysis?courseId=${courseId}`), enabled: Boolean(courseId) })
export const useExam = (id: string | undefined) =>
  useQuery({ queryKey: qk('exam', id), queryFn: () => api<{ paper: ExamPaper; questions: ExamQuestion[] }>(`/exams/${id}`), enabled: Boolean(id) })
export const useExams = (courseId?: string) => useQuery({ queryKey: qk('exams', courseId), queryFn: () => api<{ items: ExamPaper[] }>(`/exams${courseId ? `?courseId=${courseId}` : ''}`) })

export const useAdminOverview = () => useQuery({ queryKey: qk('admin-overview'), queryFn: () => api<AdminOverview>('/admin/overview'), staleTime: 20_000 })
export const useAdminUsers = (search: string) =>
  useQuery({ queryKey: qk('admin-users', search), queryFn: () => api<{ items: AdminUser[] }>(`/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`) })
export const useAudit = () => useQuery({ queryKey: qk('audit'), queryFn: () => api<{ items: AuditEntry[] }>('/admin/audit') })

// --- mutations -------------------------------------------------------------

export function useInvalidate() {
  const client = useQueryClient()
  return (...keys: string[]) => Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [currentSub ?? 'anonymous', key] })))
}

export function useAction<TInput, TResult>(run: (input: TInput) => Promise<TResult>, invalidates: string[]) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      await invalidate(...invalidates)
    },
  })
}

// --- endpoints -------------------------------------------------------------

export const coursesApi = {
  create: (input: { title: string; code?: string | null; term?: string | null; instructor?: string | null; description?: string | null; topics?: string[]; color?: string }) =>
    api<{ course: Course }>('/courses', { method: 'POST', json: input }),
  update: (id: string, input: Record<string, unknown>) => api<{ course: Course }>(`/courses/${id}`, { method: 'PATCH', json: input }),
  remove: (id: string) => api<{ ok: true }>(`/courses/${id}`, { method: 'DELETE' }),
}

export const documentsApi = {
  upload: (form: FormData) => api<{ document: DocumentDetail }>('/documents', { method: 'POST', body: form }),
  update: (id: string, input: { title?: string; courseId?: string | null; tags?: string[]; aiProcessingAllowed?: boolean }) => api<{ document: DocumentDetail }>(`/documents/${id}`, { method: 'PATCH', json: input }),
  reprocess: (id: string) => api<{ document: DocumentDetail }>(`/documents/${id}/reprocess`, { method: 'POST' }),
  remove: (id: string) => api<{ ok: true }>(`/documents/${id}`, { method: 'DELETE' }),
}

export const notesApi = {
  create: (input: { title: string; body: string; courseId?: string | null; documentId?: string | null; tags?: string[]; pinned?: boolean }) =>
    api<{ note: Note }>('/notes', { method: 'POST', json: input }),
  update: (id: string, input: Record<string, unknown>) => api<{ note: Note }>(`/notes/${id}`, { method: 'PATCH', json: input }),
  remove: (id: string) => api<{ ok: true }>(`/notes/${id}`, { method: 'DELETE' }),
}

export const decksApi = {
  create: (input: { title: string; description?: string | null; courseId?: string | null; cards?: { front: string; back: string; hint?: string | null; tags?: string[] }[] }) =>
    api<{ deck: Deck }>('/flashcards/decks', { method: 'POST', json: input }),
  update: (id: string, input: Record<string, unknown>) => api<{ deck: Deck }>(`/flashcards/decks/${id}`, { method: 'PATCH', json: input }),
  remove: (id: string) => api<{ ok: true }>(`/flashcards/decks/${id}`, { method: 'DELETE' }),
  addCards: (id: string, cards: { front: string; back: string; hint?: string | null }[]) =>
    api<{ cards: import('../../shared/types').Card[] }>(`/flashcards/decks/${id}/cards`, { method: 'POST', json: { cards } }),
  removeCard: (cardId: string) => api<{ ok: true }>(`/flashcards/cards/${cardId}`, { method: 'DELETE' }),
  review: (reviews: { cardId: string; rating: ReviewRating; durationMs?: number }[], durationMs: number, courseId?: string | null) =>
    api<{ reviewed: number }>('/flashcards/reviews', { method: 'POST', json: { reviews, durationMs, courseId } }),
}

export const quizzesApi = {
  create: (input: { title: string; description?: string | null; courseId?: string | null; timeLimitSec?: number | null; questions?: Partial<QuizQuestion>[] }) =>
    api<{ quiz: QuizDetail }>('/quizzes', { method: 'POST', json: input }),
  update: (id: string, input: Record<string, unknown>) => api<{ quiz: QuizDetail }>(`/quizzes/${id}`, { method: 'PATCH', json: input }),
  replaceQuestions: (id: string, questions: Partial<QuizQuestion>[]) => api<{ quiz: QuizDetail }>(`/quizzes/${id}/questions`, { method: 'PUT', json: { questions } }),
  remove: (id: string) => api<{ ok: true }>(`/quizzes/${id}`, { method: 'DELETE' }),
  start: (id: string) => api<{ attempt: Attempt }>(`/quizzes/${id}/attempts`, { method: 'POST' }),
  submit: (attemptId: string, answers: { questionId: string; response: string }[], durationMs: number) =>
    api<{ result: QuizResult }>(`/quizzes/attempts/${attemptId}/submit`, { method: 'POST', json: { answers, durationMs } }),
  grade: (attemptId: string, answerId: string, awarded: number, feedback: string | null) =>
    api<{ result: QuizResult }>(`/quizzes/attempts/${attemptId}/answers/${answerId}`, { method: 'PATCH', json: { awarded, feedback } }),
}

export const assignmentsApi = {
  create: (input: { title: string; details?: string | null; courseId?: string | null; dueAt?: number | null; priority?: 'low' | 'medium' | 'high' }) =>
    api<{ assignment: Assignment }>('/assignments', { method: 'POST', json: input }),
  update: (id: string, input: Record<string, unknown>) => api<{ assignment: Assignment }>(`/assignments/${id}`, { method: 'PATCH', json: input }),
  remove: (id: string) => api<{ ok: true }>(`/assignments/${id}`, { method: 'DELETE' }),
}

export const tutorApi = {
  createThread: (input: { mode: string; courseId?: string | null; title?: string }) => api<{ thread: TutorThread }>('/tutor/threads', { method: 'POST', json: input }),
  removeThread: (id: string) => api<{ ok: true }>(`/tutor/threads/${id}`, { method: 'DELETE' }),
  send: (threadId: string, content: string) =>
    api<{ userMessage: TutorMessage; assistantMessage: TutorMessage; usage: { used: number; limit: number; fallback: boolean; model: string } }>(`/tutor/threads/${threadId}/messages`, {
      method: 'POST',
      json: { content },
    }),
  removeMemory: (id: string) => api<{ ok: true }>(`/tutor/memory/${id}`, { method: 'DELETE' }),
  clearMemory: (domain?: string) => api<{ ok: true }>(`/tutor/memory${domain ? `?domain=${domain}` : ''}`, { method: 'DELETE' }),
}

export const aiContentApi = {
  generate: (input: ContentGenerationInput) => api<{ result: GeneratedContent }>('/ai/generate', { method: 'POST', json: input }),
}

export const examsApi = {
  create: (input: { courseId: string; documentId: string; title: string; year?: number | null }) => api<{ paper: ExamPaper; questions: ExamQuestion[]; message: string | null }>('/exams', { method: 'POST', json: input }),
  verify: (id: string, verified: boolean) => api<{ paper: ExamPaper }>(`/exams/${id}/verify`, { method: 'POST', json: { verified } }),
  remove: (id: string) => api<{ ok: true }>(`/exams/${id}`, { method: 'DELETE' }),
}

export const adminApi = {
  setUser: (sub: string, input: { status?: string; role?: string }) => api<{ user: AdminUser }>(`/admin/users/${sub}`, { method: 'PATCH', json: input }),
  updateSettings: (input: Record<string, unknown>) => api<{ settings: AdminOverview['settings'] }>('/admin/settings', { method: 'POST', json: input }),
  backup: () => api<{ backup: { id: string; bytes: number; tables: number; rows: number } }>('/admin/backups', { method: 'POST' }),
}

export const accountApi = {
  updateUsername: (username: string) => api<{ username: string }>('/account/profile', { method: 'PATCH', json: { username } }),
  exportWorkspace: () => api<{ export: ExportSummary; payload: unknown }>('/export', { method: 'POST' }),
  importWorkspace: (payload: unknown) => api<{ imported: Record<string, number>; skippedDocuments: number; message: string }>('/import', { method: 'POST', json: { payload } }),
  deleteAccount: (username: string) => api<{ ok: true }>('/account', { method: 'DELETE', json: { confirm: 'delete', username } }),
  readNotifications: () => api<{ ok: true }>('/notifications/read', { method: 'POST' }),
}
