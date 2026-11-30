import { ArrowRight, Database, FileText, Layers, Sparkles } from 'lucide-react'
import { motion } from 'motion/react'
import { useState, type FormEvent } from 'react'

import { Logo } from '../components/brand'
import { Button, Field, Input } from '../components/ui'
import { api } from '../lib/api'

export function SignIn() {
  const [mode, setMode] = useState<'signin' | 'register'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api(mode === 'signin' ? '/auth/login' : '/auth/register', {
        method: 'POST',
        json: mode === 'signin' ? { email: email.trim(), password } : { email: email.trim(), password, name: name.trim() },
      })
      window.location.assign('/')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex h-16 w-full max-w-[1120px] items-center px-5 sm:px-8">
        <Logo />
      </header>
      <main className="mx-auto grid w-full max-w-[1120px] flex-1 items-center gap-12 px-5 pb-16 sm:px-8 lg:grid-cols-2">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="max-w-lg">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent">
            <Sparkles className="size-3.5" /> A study workspace with a grounded tutor
          </p>
          <h1 className="mt-4 text-balance text-[40px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[50px]">Your materials, organised. Your understanding, measured.</h1>
          <p className="mt-4 text-[16px] leading-relaxed text-muted">
            Courses, documents and notes in one place. Flashcards and quizzes that schedule themselves. A tutor that answers from your own materials and shows the passage it used.
          </p>

          <form onSubmit={submit} className="mt-8 max-w-sm space-y-3">
            {mode === 'register' && (
              <Field label="Name">
                <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex Morgan" autoComplete="name" maxLength={80} />
              </Field>
            )}
            <Field label="Email">
              <Input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" type="email" autoComplete="email" required />
            </Field>
            <Field label="Password">
              <Input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                type="password"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={8}
                required
              />
            </Field>
            {error && <p className="rounded-control bg-danger-soft px-3 py-2 text-[12.5px] leading-relaxed text-danger">{error}</p>}
            <Button type="submit" className="h-11 w-full" loading={busy}>
              {mode === 'signin' ? 'Sign in' : 'Create account'}
              <ArrowRight className="size-4" />
            </Button>
          </form>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'register' : 'signin')
              setError(null)
            }}
            className="mt-4 text-[13px] font-medium text-accent underline-offset-4 hover:underline"
          >
            {mode === 'signin' ? 'Need an account? Register' : 'Already registered? Sign in'}
          </button>
          <p className="mt-4 text-[13px] leading-relaxed text-faint">New accounts are reviewed by an administrator before the workspace opens. Your materials are private to your account.</p>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 24, rotate: -2 }}
          animate={{ opacity: 1, y: 0, rotate: -2 }}
          transition={{ duration: 0.8, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
          className="relative mx-auto hidden w-full max-w-[460px] lg:block"
        >
          <div className="absolute inset-0 translate-x-4 translate-y-4 rotate-3 rounded-[28px] bg-accent-soft" />
          <div className="absolute inset-0 translate-x-2 translate-y-2 rotate-1 rounded-[28px] bg-surface shadow-card" />
          <div className="relative rounded-[28px] bg-surface p-7 shadow-float">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-medium text-muted">Cognitive Psychology · Working memory</p>
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-medium text-success">Grounded</span>
            </div>
            <p className="mt-5 text-[16px] font-semibold">Why does the word-length effect support a phonological loop?</p>
            <p className="mt-3 text-[13.5px] leading-relaxed text-muted">
              Recall falls as spoken duration increases, which points to a rehearsal store limited by time rather than by number of items<sup className="ml-0.5 rounded-[4px] bg-accent-soft px-1 text-[10.5px] font-semibold text-accent">1</sup>.
            </p>
            <div className="mt-4 space-y-2 border-t border-line pt-4 text-[12.5px] text-muted">
              <p className="flex items-center gap-2">
                <FileText className="size-3.5 text-faint" /> Lecture 4 — Attention.pdf · passage 12
              </p>
              <p className="flex items-center gap-2">
                <Layers className="size-3.5 text-faint" /> Memory models deck · 6 cards due today
              </p>
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  )
}

export function SetupNeeded({ message }: { message: string }) {
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="max-w-md text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-card bg-surface-2 text-muted">
          <Database className="size-5" />
        </div>
        <h1 className="mt-4 text-[20px] font-semibold tracking-tight">Almost there</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">{message}</p>
        <p className="mt-4 text-[13px] text-faint">Check that PostgreSQL is reachable through DATABASE_URL and that the storage directory is writable, then reload.</p>
      </div>
    </div>
  )
}
