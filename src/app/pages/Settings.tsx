import { AlertTriangle, Download, HardDrive, LogOut, RefreshCw, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

import { Avatar, Badge, Button, Card, Dialog, Field, Input, PageHeader, useToast } from '../components/ui'
import { SectionTitle } from '../components/bits'
import { accountApi, api, useAction, useMe, useInvalidate } from '../lib/api'
import { cacheClearAll } from '../lib/offline'

export function SettingsPage() {
  const { data: me } = useMe()
  const toast = useToast()
  const invalidate = useInvalidate()
  const [username, setUsername] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const [exporting, setExporting] = useState(false)
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const rename = useAction(accountApi.updateUsername, ['me'])
  const resetDemo = useAction(() => api<{ ok: true }>('/demo/reset', { method: 'POST' }), ['me', 'dashboard', 'courses', 'documents', 'notes', 'decks', 'quizzes', 'assignments', 'progress', 'tutor-threads', 'tutor-memory'])

  if (!me) return null

  const exportWorkspace = async () => {
    setExporting(true)
    try {
      const result = await accountApi.exportWorkspace()
      const blob = new Blob([JSON.stringify(result.payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `studybuddy-workspace-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      toast(`Export ready — ${Math.round(result.export.bytes / 1024)} KB`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Export failed', 'danger')
    } finally {
      setExporting(false)
    }
  }

  const importWorkspace = async (file: File) => {
    setImporting(true)
    try {
      const payload = JSON.parse(await file.text()) as unknown
      const result = await accountApi.importWorkspace(payload)
      await invalidate('courses', 'notes', 'decks', 'quizzes', 'assignments', 'dashboard')
      toast(result.message)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Import failed', 'danger')
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const deleteAccount = async () => {
    setDeleting(true)
    try {
      await accountApi.deleteAccount(deleteText.trim())
      await cacheClearAll()
      toast('Account and workspace deleted')
      window.location.assign('/')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Deletion failed', 'danger')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="mx-auto max-w-[720px] space-y-5">
      <PageHeader title="Settings" subtitle="Your account, data ownership and the connections this deployment uses." />

      <Card className="p-5">
        <SectionTitle title="Account" />
        <div className="flex items-center gap-3">
          <Avatar name={me.user.name ?? me.user.email ?? me.account.username} hue={258} src={me.user.picture} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium">{me.user.name ?? me.account.username}</p>
            <p className="truncate text-[12px] text-muted">{me.user.email ?? 'No email on this identity'}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Badge tone={me.account.role === 'admin' ? 'accent' : 'neutral'}>{me.account.role}</Badge>
            <Badge tone={me.account.status === 'active' ? 'success' : 'warning'}>{me.account.status}</Badge>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-start">
          <Field label="Username">
            <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="New username" />
          </Field>
          <Button
            className="sm:mt-6"
            loading={rename.isPending}
            disabled={!username.trim() || username === me.account.username}
            onClick={() =>
              rename.mutate(username.trim(), {
                onSuccess: () => {
                  toast('Username updated')
                  setUsername('')
                },
                onError: (error) => toast(error instanceof Error ? error.message : 'Could not update the username', 'danger'),
              })
            }
          >
            Save
          </Button>
        </div>
        <p className="mt-1 text-[11.5px] text-faint">Used when confirming deletion and shown in the sidebar.</p>
        <form method="post" action="/auth/signout" className="mt-4">
          <input type="hidden" name="returnTo" value="/" />
          <Button type="submit" variant="secondary">
            <LogOut /> Sign out
          </Button>
        </form>
      </Card>

      <Card className="p-5">
        <SectionTitle title="Your data" hint="Export, import, or delete. Deletion requires an export from the last 24 hours." />
        <div className="divide-y divide-line">
          <div className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium">Export workspace</p>
              <p className="text-[11.5px] text-muted">Courses, notes, decks, quizzes, attempts, assignments, papers and extracted text as JSON.</p>
            </div>
            <Button onClick={exportWorkspace} loading={exporting}>
              <Download /> Export
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium">Import a workspace</p>
              <p className="text-[11.5px] text-muted">Restores an export into this account with fresh identifiers. Document binaries are not included in exports.</p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void importWorkspace(file)
              }}
            />
            <Button onClick={() => fileRef.current?.click()} loading={importing}>
              <Upload /> Import
            </Button>
          </div>
          {me.capabilities.auth === 'development' && (
            <div className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">Reset sample workspace</p>
                <p className="text-[11.5px] text-muted">Development previews only. Replaces everything with the demo content.</p>
              </div>
              <Button onClick={() => resetDemo.mutate(undefined, { onSuccess: () => toast('Sample workspace reset') })} loading={resetDemo.isPending}>
                <RefreshCw /> Reset
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-danger">
                <AlertTriangle className="size-3.5" /> Delete account and data
              </p>
              <p className="text-[11.5px] text-muted">Removes every course, document, note, deck, quiz, attempt, paper and stored file.</p>
            </div>
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete…
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle title="Connections" hint="What this deployment has provisioned." />
        <ul className="divide-y divide-line">
          {[
            ['Database', me.capabilities.database, 'Primary store for your workspace.'],
            ['File storage', me.capabilities.files, 'Private document storage (R2 binding FILES).'],
            ['Password sign-in', true, 'Hashed passwords and server-side sessions.'],
            ['AI provider', me.capabilities.ai.configured, me.capabilities.ai.configured ? `${me.capabilities.ai.provider} · ${me.capabilities.ai.model}` : 'Not configured — the Tutor uses grounded extraction.'],
          ].map(([label, ok, detail]) => (
            <li key={label as string} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium">{label as string}</span>
                <span className="block truncate text-[11.5px] text-muted">{detail as string}</span>
              </span>
              <Badge tone={ok ? 'success' : 'neutral'} dot>
                {ok ? 'Connected' : 'Not connected'}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="p-5">
        <SectionTitle title="Offline cache" hint="Cached screens for this account only." />
        <p className="text-[12px] leading-relaxed text-muted">
          Previously loaded screens are cached in this browser under your account id so they stay readable without a connection. The cache is cleared on sign-out and when a different account signs in. Server data remains authoritative.
        </p>
        <Button
          className="mt-3"
          size="sm"
          onClick={async () => {
            await cacheClearAll()
            toast('Offline cache cleared')
          }}
        >
          <HardDrive /> Clear cached screens
        </Button>
      </Card>

      <Dialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false)
          setDeleteText('')
        }}
        title="Delete your account and workspace?"
        description="This permanently removes every course, document, note, deck, quiz, attempt, paper and stored file."
        width={460}
        footer={
          <>
            <Button onClick={() => { setConfirmDelete(false); setDeleteText('') }}>Cancel</Button>
            <Button variant="danger" onClick={deleteAccount} disabled={deleteText.trim() !== me.account.username} loading={deleting}>
              Delete everything
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="rounded-control bg-danger-soft px-3 py-2 text-[12px] leading-relaxed text-danger">
            Deletion is only allowed after an export from the last 24 hours. Export first if you want a copy.
          </p>
          <Field label={`Type ${me.account.username} to confirm`}>
            <Input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} placeholder={me.account.username} autoComplete="off" />
          </Field>
        </div>
      </Dialog>
    </div>
  )
}
