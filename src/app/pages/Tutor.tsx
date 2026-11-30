import { ArrowUpRight, Brain, MessageSquarePlus, Quote, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import type { TutorMode, TutorSource } from '../../shared/types'
import { GROUNDING_LABEL, MEMORY_DOMAINS, TUTOR_MODES } from '../../shared/tutor'
import { Markdown } from '../components/bits'
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { tutorApi, useAction, useCourses, useMe, useTutorMemory, useTutorThread, useTutorThreads } from '../lib/api'
import { relativeTime } from '../lib/format'

export function Tutor() {
  const [params, setParams] = useSearchParams()
  const threadId = params.get('thread') ?? undefined
  const courseParam = params.get('course') ?? ''
  const { data: threads } = useTutorThreads()
  const { data: detail, isLoading } = useTutorThread(threadId)
  const { data: courses } = useCourses()
  const { data: memory } = useTutorMemory()
  const { data: me } = useMe()
  const toast = useToast()

  const [composer, setComposer] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [mode, setMode] = useState<TutorMode>('explain')
  const [courseId, setCourseId] = useState(courseParam)
  const [focus, setFocus] = useState('')
  const transcript = useRef<HTMLDivElement>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const createThread = useAction(tutorApi.createThread, ['tutor-threads'])
  const send = useAction((input: { threadId: string; content: string }) => tutorApi.send(input.threadId, input.content), ['tutor-thread', 'tutor-threads', 'me', 'dashboard'])
  const deleteThread = useAction(tutorApi.removeThread, ['tutor-threads'])
  const deleteMemory = useAction(tutorApi.removeMemory, ['tutor-memory'])
  const clearMemory = useAction(tutorApi.clearMemory, ['tutor-memory'])

  const messages = detail?.messages ?? []
  const thread = detail?.thread

  useEffect(() => {
    const element = transcript.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messages.length, send.isPending])

  useEffect(() => {
    if (courseParam) setCourseId(courseParam)
  }, [courseParam])

  const memoryByDomain = useMemo(() => {
    const map = new Map<string, typeof memory extends undefined ? never : NonNullable<typeof memory>['items']>()
    for (const entry of memory?.items ?? []) {
      const list = map.get(entry.domain) ?? []
      list.push(entry)
      map.set(entry.domain, list)
    }
    return map
  }, [memory])

  const submit = () => {
    if (!threadId || !composer.trim()) return
    const content = composer.trim()
    setComposer('')
    send.mutate(
      { threadId, content },
      {
        onSuccess: (result) => {
          if (result.usage.fallback) toast('Answered from quoted passages (no AI model connected)')
        },
        onError: (error) => {
          setComposer(content)
          toast(error instanceof Error ? error.message : 'The Tutor could not answer', 'danger')
        },
      },
    )
  }

  const startThread = () => {
    createThread.mutate(
      { mode, courseId: courseId || null, title: focus.trim() || undefined },
      {
        onSuccess: (result) => {
          setNewOpen(false)
          setFocus('')
          setParams({ thread: result.thread.id })
        },
      },
    )
  }

  const activeMode = TUTOR_MODES.find((item) => item.id === (thread?.mode ?? mode))
  const pastThreads = (threads?.items ?? []).filter((item) => item.id !== threadId)
  const hasHistory = pastThreads.length > 0

  return (
    <div>
      <PageHeader
        title="AI Tutor"
        subtitle="Answers grounded in your materials, with the passages it used. Six modes, each with a different learning objective."
        actions={
          <>
            <Button onClick={() => setMemoryOpen(true)}>
              <Brain /> Memory
            </Button>
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <MessageSquarePlus /> New session
            </Button>
          </>
        }
      />

      {!me?.capabilities.ai.configured && (
        <div className="mt-4 rounded-control bg-info-soft px-4 py-3 text-[12.5px] leading-relaxed text-info">
          No model is connected in this deployment, so replies are extractive: they quote the matching passages from your materials instead of generating an explanation. Retrieval, sources and memory still work, and nothing is invented.
        </div>
      )}

      <div className={`mt-5 grid gap-4 [&>*]:min-w-0 ${hasHistory ? 'lg:grid-cols-[280px_1fr]' : ''}`}>
        {hasHistory && (
        <div className="order-2 min-w-0 lg:order-1">
          <p className="mb-1.5 px-1 text-[11px] font-medium uppercase tracking-[0.05em] text-faint">Earlier sessions</p>
          <div className="scrollbar-thin max-h-[calc(100vh-16rem)] space-y-1 overflow-y-auto pr-1">
            {(
              pastThreads.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setParams({ thread: item.id })}
                  className={`w-full rounded-control border p-2.5 text-left transition-colors ${item.id === threadId ? 'border-accent/40 bg-accent-soft/50' : 'border-transparent hover:bg-surface-2'}`}
                >
                  <span className="flex items-center gap-1.5">
                    <Badge tone="accent">{TUTOR_MODES.find((modeItem) => modeItem.id === item.mode)?.name ?? item.mode}</Badge>
                    <span className="ml-auto text-[10px] text-faint">{relativeTime(item.updatedAt)}</span>
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] font-medium">{item.title}</span>
                  <span className="block truncate text-[11px] text-muted">{item.lastMessage ?? 'No messages yet'}</span>
                </button>
              ))
            )}
          </div>
        </div>
        )}

        <div className="order-1 min-w-0 lg:order-2">
          {!threadId ? (
            <Card className="p-6">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-accent" />
                <h2 className="text-[15px] font-semibold">Choose a mode to begin</h2>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">Each mode is a different learning interaction, not a different prompt style. Pick the one that matches what you need now.</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {TUTOR_MODES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMode(item.id)
                      setNewOpen(true)
                    }}
                    className="rounded-control border border-line p-3 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft/30"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold">{item.name}</span>
                      <Badge tone="neutral">{item.context} context</Badge>
                    </span>
                    <span className="mt-1 block text-[12px] leading-relaxed text-muted">{item.description}</span>
                  </button>
                ))}
              </div>
            </Card>
          ) : isLoading ? (
            <Skeleton className="h-[420px]" />
          ) : !thread ? (
            <Card>
              <EmptyState title="Session not found" description="It may have been deleted." />
            </Card>
          ) : (
            <Card className="flex h-[calc(100vh-15rem)] min-h-[440px] flex-col overflow-hidden">
              <div className="flex items-start gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold">{thread.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted">
                    {thread.title !== activeMode?.name && <span>{activeMode?.name}</span>}
                    {thread.courseTitle && <span>· {thread.courseTitle}</span>}
                    <span>· {thread.messageCount} messages</span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Delete session"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 />
                </Button>
              </div>

              <div ref={transcript} className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-4 py-4">
                {messages.length === 0 && (
                  <div className="rounded-control bg-surface-2/60 p-3">
                    <p className="text-[12px] font-medium text-muted">{activeMode?.objective}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activeMode?.starters.map((starter) => (
                        <button
                          key={starter}
                          type="button"
                          onClick={() => setComposer(starter)}
                          className="rounded-full bg-surface px-2.5 py-1 text-[11.5px] text-muted shadow-card transition-colors hover:text-fg"
                        >
                          {starter}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message) =>
                  message.role === 'user' ? (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-[16px] rounded-br-[6px] bg-accent px-3.5 py-2.5 text-[13px] leading-relaxed text-white">{message.content}</div>
                    </div>
                  ) : (
                    <div key={message.id} className="max-w-[95%]">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={message.grounding === 'insufficient' ? 'warning' : message.grounding === 'general' ? 'info' : 'success'}>
                          {GROUNDING_LABEL[message.grounding ?? 'general']}
                        </Badge>
                        {message.provider === 'extractive' && <Badge tone="neutral">extractive</Badge>}
                      </div>
                      <Markdown text={message.content} className="rounded-[16px] rounded-bl-[6px] bg-surface-2/70 px-3.5 py-3" />
                      {message.sources.length > 0 && (
                        <details className="mt-1.5">
                          <summary className="cursor-pointer text-[11.5px] font-medium text-muted">
                            <Quote className="mr-1 inline size-3" />
                            {message.sources.length} source{message.sources.length === 1 ? '' : 's'}
                          </summary>
                          <ul className="mt-1.5 space-y-1.5">
                            {message.sources.map((source: TutorSource, index) => (
                              <li key={`${source.sourceId}-${index}`} className="rounded-control border border-line px-2.5 py-2 text-[11.5px] leading-relaxed">
                                <span className="font-medium">
                                  [{index + 1}] {source.documentTitle}
                                </span>
                                <span className="text-faint"> · {source.kind === 'document' ? `passage ${source.ordinal + 1}` : source.kind}</span>
                                <p className="mt-1 text-muted">{source.snippet.slice(0, 260)}</p>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  ),
                )}

                {send.isPending && (
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    <span className="size-1.5 animate-pulse rounded-full bg-accent" />
                    Searching your materials and composing an answer…
                  </div>
                )}
              </div>

              <div className="border-t border-line p-3">
                <div className="flex items-end gap-2">
                  <Textarea
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        submit()
                      }
                    }}
                    placeholder={`Ask in ${activeMode?.name.toLowerCase() ?? 'this'} mode…`}
                    className="min-h-[44px] max-h-32 flex-1 resize-none py-2.5"
                    rows={1}
                  />
                  <Button variant="primary" onClick={submit} loading={send.isPending} disabled={!composer.trim()} aria-label="Send">
                    <ArrowUpRight />
                  </Button>
                </div>
                <p className="mt-1.5 text-[10.5px] text-faint">Shift + Enter for a new line. Answers cite passages as [1], [2] — only the sources shown above were retrieved.</p>
              </div>
            </Card>
          )}
        </div>
      </div>

      <Dialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="New tutor session"
        description="The mode sets the interaction style and what context the Tutor asks for."
        width={560}
        footer={
          <>
            <Button onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={startThread} loading={createThread.isPending}>
              Start session
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {TUTOR_MODES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`rounded-control border p-2.5 text-left transition-colors ${mode === item.id ? 'border-accent bg-accent-soft/50' : 'border-line hover:bg-surface-2'}`}
              >
                <span className="block text-[12.5px] font-semibold">{item.name}</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-muted">{item.objective}</span>
              </button>
            ))}
          </div>
          <Field label="Course context">
            <Select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">All my materials</option>
              {courses?.items.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="What are you working on?" hint="Optional. This becomes the session title.">
            <Input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Working memory for the mid-semester test" />
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          if (!thread) return
          deleteThread.mutate(thread.id, {
            onSuccess: () => {
              setConfirmDelete(false)
              setParams({})
              toast('Session deleted')
            },
          })
        }}
        title="Delete this session?"
        description="The conversation and its messages are removed. Your materials, notes and memory are not affected."
      />

      <Dialog open={memoryOpen} onClose={() => setMemoryOpen(false)} title="Tutor memory" description="Five structured domains, scoped to your account. Conversation transcripts are not stored as memory." width={560}>
        <div className="space-y-4">
          {MEMORY_DOMAINS.map((domain) => {
            const entries = memoryByDomain.get(domain.id) ?? []
            return (
              <div key={domain.id}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[12.5px] font-semibold">{domain.name}</p>
                    <p className="text-[11.5px] text-muted">{domain.purpose}</p>
                  </div>
                  {entries.length > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => clearMemory.mutate(domain.id)}>
                      Clear
                    </Button>
                  )}
                </div>
                {entries.length === 0 ? (
                  <p className="mt-1 text-[11.5px] text-faint">Nothing stored yet.</p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {entries.map((entry) => (
                      <li key={entry.id} className="flex items-start gap-2 rounded-tile bg-surface-2/70 px-2 py-1.5">
                        <span className="min-w-0 flex-1 text-[11.5px] leading-relaxed">{entry.value}</span>
                        <Button size="icon-sm" variant="ghost" aria-label="Forget this" onClick={() => deleteMemory.mutate(entry.id)}>
                          <Trash2 />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
          <Button variant="danger" size="sm" onClick={() => clearMemory.mutate(undefined)}>
            Forget everything
          </Button>
        </div>
      </Dialog>
    </div>
  )
}
