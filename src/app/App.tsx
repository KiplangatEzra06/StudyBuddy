import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Clock, LogOut, ShieldAlert, WifiOff } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { Shell } from './components/Shell'
import { BrandWord } from './components/brand'
import { Button, Spinner, ToastProvider } from './components/ui'
import { ApiError, switchAccount, useMe, useOnline } from './lib/api'
import { Admin } from './pages/Admin'
import { Assignments } from './pages/Assignments'
import { AttemptResult } from './pages/AttemptResult'
import { CourseDetail } from './pages/CourseDetail'
import { Courses } from './pages/Courses'
import { Dashboard } from './pages/Dashboard'
import { DeckDetail } from './pages/DeckDetail'
import { Exams } from './pages/Exams'
import { Flashcards } from './pages/Flashcards'
import { MaterialDetail } from './pages/MaterialDetail'
import { Materials } from './pages/Materials'
import { Notes } from './pages/Notes'
import { Progress } from './pages/Progress'
import { QuizDetail } from './pages/QuizDetail'
import { Quizzes } from './pages/Quizzes'
import { Review } from './pages/Review'
import { SettingsPage } from './pages/Settings'
import { SetupNeeded, SignIn } from './pages/SignIn'
import { Tutor } from './pages/Tutor'

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 20_000, gcTime: 24 * 60 * 60_000 },
    mutations: { retry: 0 },
  },
})

function OfflineBanner() {
  const online = useOnline()
  if (online) return null
  return (
    <div className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-warning px-4 py-1.5 text-[12.5px] font-medium text-white">
      <WifiOff className="size-3.5" /> You are offline. Cached screens stay readable; changes need a connection.
    </div>
  )
}

function AccountStatusScreen({ status, username }: { status: 'pending' | 'suspended'; username: string }) {
  const pending = status === 'pending'
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-5 grid size-12 place-items-center rounded-card bg-accent-soft text-accent">
          {pending ? <Clock className="size-5" /> : <ShieldAlert className="size-5" />}
        </div>
        <BrandWord />
        <h1 className="mt-4 text-[22px] font-semibold tracking-[-0.02em]">{pending ? 'Your account is waiting for approval' : 'This account is suspended'}</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
          {pending
            ? `Signed in as @${username}. An administrator needs to approve new accounts before the workspace opens. You will see a notification here once it is approved.`
            : `Signed in as @${username}. Your materials, notes and progress have been kept. Contact your administrator to restore access.`}
        </p>
        <form method="post" action="/auth/signout" className="mt-6">
          <input type="hidden" name="returnTo" value="/" />
          <Button type="submit" variant="secondary">
            <LogOut className="size-4" /> Sign out
          </Button>
        </form>
      </div>
    </div>
  )
}

function Gate() {
  const me = useMe()
  const previous = useRef<string | null>(null)

  useEffect(() => {
    const sub = me.data?.account.sub
    if (!sub || previous.current === sub) return
    const before = previous.current
    previous.current = sub
    void switchAccount(before, sub).then(() => {
      if (before) client.clear()
    })
  }, [me.data])

  if (me.isLoading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner />
      </div>
    )
  }
  if (me.error instanceof ApiError && me.error.status === 401) return <SignIn />
  if (me.error) return <SetupNeeded message={me.error.message} />
  if (!me.data) return <SignIn />
  if (me.data.account.status !== 'active') return <AccountStatusScreen status={me.data.account.status} username={me.data.account.username} />

  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="courses" element={<Courses />} />
        <Route path="courses/:id" element={<CourseDetail />} />
        <Route path="materials" element={<Materials />} />
        <Route path="materials/:id" element={<MaterialDetail />} />
        <Route path="notes" element={<Notes />} />
        <Route path="flashcards" element={<Flashcards />} />
        <Route path="flashcards/:id" element={<DeckDetail />} />
        <Route path="quizzes" element={<Quizzes />} />
        <Route path="quizzes/:id" element={<QuizDetail />} />
        <Route path="attempts/:id" element={<AttemptResult />} />
        <Route path="assignments" element={<Assignments />} />
        <Route path="tutor" element={<Tutor />} />
        <Route path="exams" element={<Exams />} />
        <Route path="progress" element={<Progress />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
      <Route
        path="flashcards/review"
        element={
          <div className="mx-auto w-full max-w-3xl px-4 py-4 sm:px-6">
            <Review />
          </div>
        }
      />
    </Routes>
  )
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BrowserRouter>
          <OfflineBanner />
          <Gate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
