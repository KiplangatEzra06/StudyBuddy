import { DatabaseBackup, ShieldAlert, ShieldCheck, UserCheck, Users } from 'lucide-react'
import { useState } from 'react'

import type { PlatformSettings } from '../../shared/types'
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { SectionTitle, StatTile } from '../components/bits'
import { adminApi, useAction, useAdminOverview, useAdminUsers, useAudit, useMe } from '../lib/api'
import { fileSize, plural, relativeTime } from '../lib/format'

const TABS = ['Overview', 'Accounts', 'Settings', 'Audit'] as const
type Tab = (typeof TABS)[number]

const STATUS_TONE = { active: 'success', pending: 'warning', suspended: 'danger' } as const

export function Admin() {
  const { data: me } = useMe()
  const [tab, setTab] = useState<Tab>('Overview')
  const { data: overview, isLoading } = useAdminOverview()
  const [search, setSearch] = useState('')
  const { data: users } = useAdminUsers(search)
  const { data: audit } = useAudit()
  const toast = useToast()

  const setUser = useAction((input: { sub: string; patch: { status?: string; role?: string } }) => adminApi.setUser(input.sub, input.patch), ['admin-overview', 'admin-users', 'me'])
  const backup = useAction(() => adminApi.backup(), ['admin-overview'])
  const saveSettings = useAction(adminApi.updateSettings, ['admin-overview'])
  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings | null>(null)
  const settings = settingsDraft ?? overview?.settings ?? null

  if (me && me.account.role !== 'admin') {
    return (
      <Card>
        <EmptyState icon={<ShieldAlert />} title="Administrators only" description="This area manages accounts, platform settings and backups." />
      </Card>
    )
  }

  const updateSettings = (patch: Partial<PlatformSettings>) => {
    if (!settings) return
    const next = { ...settings, ...patch }
    setSettingsDraft(next)
    saveSettings.mutate(patch, { onSuccess: () => setSettingsDraft(null) })
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Administration" subtitle="Accounts, platform configuration, processing failures and independent backups." />

      <div className="scrollbar-thin -mx-1 flex gap-1 overflow-x-auto px-1">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-[12.5px] font-medium transition-colors ${tab === item ? 'bg-accent text-white' : 'text-muted hover:bg-surface-2'}`}
          >
            {item}
            {item === 'Accounts' && overview && overview.totals.pending > 0 && <span className="ml-1.5 rounded-full bg-warning px-1 text-[10px] text-white">{overview.totals.pending}</span>}
          </button>
        ))}
      </div>

      {isLoading || !overview ? (
        <Skeleton className="h-64" />
      ) : tab === 'Overview' ? (
        <div className="space-y-4">
          <Card className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-5">
            <StatTile label="Accounts" value={overview.totals.accounts} />
            <StatTile label="Active" value={overview.totals.active} tone="success" />
            <StatTile label="Pending" value={overview.totals.pending} tone={overview.totals.pending > 0 ? 'warning' : undefined} />
            <StatTile label="Suspended" value={overview.totals.suspended} tone={overview.totals.suspended > 0 ? 'danger' : undefined} />
            <StatTile label="Documents" value={overview.totals.documents} />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <SectionTitle
                title="Independent backups"
                hint="Full logical snapshots in object storage, pruned after 30 days."
                action={
                  <Button size="sm" variant="primary" onClick={() => backup.mutate(undefined, { onSuccess: (result) => toast(`Backup written (${fileSize(result.backup.bytes)})`) })} loading={backup.isPending}>
                    <DatabaseBackup /> Back up now
                  </Button>
                }
              />
              {overview.backups.length === 0 ? (
                <p className="text-[12.5px] text-muted">No backups yet. The scheduled trigger runs every six hours when the platform cron is attached.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {overview.backups.map((item) => (
                    <li key={item.id} className="flex items-center gap-2 py-2 text-[12.5px]">
                      <span className="min-w-0 flex-1 truncate">{relativeTime(item.createdAt)}</span>
                      <span className="text-muted">{fileSize(item.bytes)}</span>
                      <Badge tone={item.status === 'complete' ? 'success' : 'warning'}>{item.status}</Badge>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-faint">
                Backups never live in the primary database. Restore with <code className="rounded bg-surface-2 px-1">node scripts/restore-backup.mjs &lt;file.json.gz&gt;</code> against a target D1 database.
              </p>
            </Card>

            <Card className="p-5">
              <SectionTitle title="AI provider" hint="Provider-independent; any OpenAI-compatible endpoint." />
              <dl className="space-y-2 text-[12.5px]">
                {[
                  ['Status', overview.ai.configured ? 'Connected' : 'Not configured (extractive tutor)'],
                  ['Provider', overview.ai.provider],
                  ['Model', overview.ai.model],
                  ['AI requests (7 days)', String(overview.ai.requests7d)],
                  ['Tokens (7 days)', overview.ai.tokens7d.toLocaleString()],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3">
                    <dt className="text-muted">{label}</dt>
                    <dd className="font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>

          <Card className="p-5">
            <SectionTitle title="Processing failures" hint="Documents without text and papers with no detected questions." />
            {overview.failures.length === 0 ? (
              <p className="text-[12.5px] text-muted">No failures recorded. Scanned PDFs without OCR are listed here as unsupported rather than silently ignored.</p>
            ) : (
              <ul className="divide-y divide-line">
                {overview.failures.map((failure) => (
                  <li key={`${failure.kind}-${failure.id}`} className="py-2.5">
                    <div className="flex items-center gap-2">
                      <Badge tone={failure.kind === 'document' ? 'warning' : 'danger'}>{failure.kind}</Badge>
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{failure.title}</span>
                      <span className="text-[11px] text-faint">@{failure.owner}</span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{failure.message ?? 'No details recorded.'}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : tab === 'Accounts' ? (
        <Card className="p-5">
          <SectionTitle
            title="Accounts"
            hint="New accounts stay pending until approved. Suspension keeps all data."
            action={<Input className="w-52" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts" />}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12.5px]">
              <thead className="text-[10.5px] uppercase tracking-[0.05em] text-faint">
                <tr className="border-b border-line">
                  <th className="py-2 pr-3 font-medium">Account</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Workspace</th>
                  <th className="py-2 pr-3 font-medium">Joined</th>
                  <th className="py-2 pr-3 font-medium">Last seen</th>
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(users?.items ?? []).map((user) => (
                  <tr key={user.sub} className="border-b border-line/70">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium">{user.name ?? user.username}</p>
                      <p className="text-[11px] text-faint">@{user.username}{user.email ? ` · ${user.email}` : ''}</p>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>{user.role}</Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={STATUS_TONE[user.status]}>{user.status}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-muted">
                      {plural(user.counts.documents, 'doc')} · {plural(user.counts.notes, 'note')} · {plural(user.counts.attempts, 'attempt')}
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-muted">{relativeTime(user.createdAt)}</td>
                    <td className="py-2.5 pr-3 text-[11px] text-muted">{user.lastSeenAt ? relativeTime(user.lastSeenAt) : '—'}</td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {user.status === 'pending' && (
                          <Button size="sm" variant="primary" onClick={() => setUser.mutate({ sub: user.sub, patch: { status: 'active' } })}>
                            <UserCheck /> Approve
                          </Button>
                        )}
                        {user.status === 'active' && (
                          <Button size="sm" onClick={() => setUser.mutate({ sub: user.sub, patch: { status: 'suspended' } })}>
                            Suspend
                          </Button>
                        )}
                        {user.status === 'suspended' && (
                          <Button size="sm" onClick={() => setUser.mutate({ sub: user.sub, patch: { status: 'active' } })}>
                            Restore
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setUser.mutate({ sub: user.sub, patch: { role: user.role === 'admin' ? 'student' : 'admin' } }, { onError: (error) => toast(error instanceof Error ? error.message : 'Could not change the role', 'danger') })}
                        >
                          {user.role === 'admin' ? 'Make student' : 'Make admin'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(users?.items.length ?? 0) === 0 && <p className="py-4 text-[12.5px] text-muted">No accounts match.</p>}
        </Card>
      ) : tab === 'Settings' ? (
        <Card className="p-5">
          <SectionTitle title="Platform settings" hint="Changes are audited and take effect immediately." />
          {settings && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Registration">
                <Select value={settings.registrationOpen ? 'open' : 'closed'} onChange={(e) => updateSettings({ registrationOpen: e.target.value === 'open' })}>
                  <option value="open">Accept new sign-ups for review</option>
                  <option value="closed">Closed — no new accounts</option>
                </Select>
              </Field>
              <Field label="AI features">
                <Select value={settings.aiEnabled ? 'on' : 'off'} onChange={(e) => updateSettings({ aiEnabled: e.target.value === 'on' })}>
                  <option value="on">Enabled</option>
                  <option value="off">Disabled for Tutor and generation</option>
                </Select>
              </Field>
              <Field label="Tutor daily reply limit" hint="Per account, resets at midnight UTC.">
                <Input type="number" min={0} max={500} value={settings.tutorDailyMessageLimit} onChange={(e) => updateSettings({ tutorDailyMessageLimit: Number(e.target.value) })} />
              </Field>
              <Field label="Verified papers required" hint="Constraint: never below 3.">
                <Input type="number" min={3} max={10} value={settings.predictionsRequiredPapers} onChange={(e) => updateSettings({ predictionsRequiredPapers: Math.max(3, Number(e.target.value)) })} />
              </Field>
              <Field label="Backup retention (days)">
                <Input type="number" min={7} max={365} value={settings.retentionDays} onChange={(e) => updateSettings({ retentionDays: Number(e.target.value) })} />
              </Field>
            </div>
          )}
          <p className="mt-4 text-[11.5px] leading-relaxed text-faint">
            The prediction threshold cannot be lowered below three verified papers. Registration approval is always required, even when sign-ups are open.
          </p>
        </Card>
      ) : (
        <Card className="p-5">
          <SectionTitle title="Audit log" hint="Sensitive administrative actions, newest first." />
          <ul className="divide-y divide-line">
            {(audit?.items ?? []).map((entry) => (
              <li key={entry.id} className="py-2.5 text-[12px]">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className="size-3.5 text-muted" />
                  <span className="font-medium">{entry.action}</span>
                  {entry.target && <span className="text-faint">→ {entry.target}</span>}
                  <span className="ml-auto text-[10.5px] text-faint">{relativeTime(entry.createdAt)}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted">actor: {entry.actor}{entry.detail ? ` · ${JSON.stringify(entry.detail)}` : ''}</p>
              </li>
            ))}
            {(audit?.items.length ?? 0) === 0 && <li className="py-4 text-[12.5px] text-muted">No audited actions yet.</li>}
          </ul>
        </Card>
      )}

      <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-faint">
        <Users className="mt-0.5 size-3.5 shrink-0" />
        Administrator access is a separate role on the account record; it is enforced server-side on every administrative route. Student workspaces are never readable from this interface.
      </p>
    </div>
  )
}
