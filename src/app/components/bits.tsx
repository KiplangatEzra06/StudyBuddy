import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'

import { cx } from '../lib/cx'

export function StatTile({ label, value, note, tone }: { label: string; value: string | number; note?: string; tone?: 'accent' | 'success' | 'warning' | 'danger' }) {
  const color = tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : tone === 'danger' ? 'text-danger' : tone === 'accent' ? 'text-accent' : 'text-fg'
  return (
    <div className="min-w-0">
      <p className="text-[12px] font-medium uppercase tracking-[0.05em] text-faint">{label}</p>
      <p className={cx('mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.02em]', color)}>{value}</p>
      {note && <p className="mt-1 truncate text-[12px] text-muted">{note}</p>}
    </div>
  )
}

export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        {hint && <p className="mt-0.5 text-[12.5px] text-muted">{hint}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function ProgressBar({ value, tone = 'accent', className }: { value: number; tone?: 'accent' | 'success' | 'warning'; className?: string }) {
  const background = tone === 'success' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : 'bg-accent'
  return (
    <div className={cx('h-1.5 overflow-hidden rounded-full bg-raised', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full transition-[width] duration-500', background)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}

export function ColorDot({ color, size = 10 }: { color: string | null | undefined; size?: number }) {
  return <span className="round inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: color ?? '#9b99ab' }} aria-hidden />
}

export function CourseLink({ id, title, color }: { id: string | null; title: string | null; color?: string | null }) {
  if (!id || !title) return <span className="text-[12.5px] text-faint">No course</span>
  return (
    <Link to={`/courses/${id}`} className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
      <ColorDot color={color} size={7} />
      <span className="truncate">{title}</span>
    </Link>
  )
}

/** Small, dependency-free Markdown for tutor answers and material excerpts. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let list: string[] = []
  let ordered = false
  const flush = () => {
    if (list.length === 0) return
    const items = list.map((item, i) => (
      <li key={i} className="ml-4 list-outside">
        {inline(item)}
      </li>
    ))
    blocks.push(
      ordered ? (
        <ol key={blocks.length} className="my-2 list-decimal space-y-1 pl-1 text-[13.5px] leading-relaxed">
          {items}
        </ol>
      ) : (
        <ul key={blocks.length} className="my-2 list-disc space-y-1 pl-1 text-[13.5px] leading-relaxed">
          {items}
        </ul>
      ),
    )
    list = []
    ordered = false
  }
  lines.forEach((raw, index) => {
    const line = raw.trimEnd()
    const heading = line.match(/^(#{1,3})\s+(.*)$/)
    const bullet = line.match(/^\s*[-*]\s+(.*)$/)
    const numbered = line.match(/^\s*(\d{1,2})[.)]\s+(.*)$/)
    if (bullet) {
      list.push(bullet[1])
      return
    }
    if (numbered) {
      if (!ordered && list.length) flush()
      ordered = true
      list.push(numbered[2])
      return
    }
    flush()
    if (!line.trim()) return
    if (heading) {
      const level = heading[1].length
      blocks.push(
        <p key={index} className={cx('mt-3 mb-1 font-semibold', level === 1 ? 'text-[16px]' : level === 2 ? 'text-[14.5px]' : 'text-[13.5px]')}>
          {inline(heading[2])}
        </p>,
      )
      return
    }
    if (line.startsWith('> ')) {
      blocks.push(
        <blockquote key={index} className="my-2 border-l-2 border-accent/40 bg-surface-2/70 px-3 py-2 text-[13px] leading-relaxed text-muted">
          {inline(line.slice(2))}
        </blockquote>,
      )
      return
    }
    blocks.push(
      <p key={index} className="my-1.5 text-[13.5px] leading-relaxed">
        {inline(line)}
      </p>,
    )
  })
  flush()
  return <div className={cx('min-w-0', className)}>{blocks}</div>
}

function inline(text: string): ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|(?<![\w])__[^_\n]+__(?![\w])|(?<![\w])_[^_\n]+_(?![\w])|`[^`]+`|\[\d{1,2}\])/g
  const parts = text.split(pattern).filter((part) => part !== '')
  return parts.map((part, index) => {
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__')))
      return <strong key={index} className="font-semibold text-fg">{part.slice(2, -2)}</strong>
    if (((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) && part.length > 2)
      return <em key={index}>{part.slice(1, -1)}</em>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index} className="rounded-[5px] bg-surface-2 px-1 py-0.5 text-[12.5px]">{part.slice(1, -1)}</code>
    if (/^\[\d{1,2}\]$/.test(part)) return <sup key={index} className="ml-0.5 rounded-[4px] bg-accent-soft px-1 text-[10.5px] font-semibold text-accent">{part.slice(1, -1)}</sup>
    return <Fragment key={index}>{part}</Fragment>
  })
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] font-medium uppercase tracking-[0.05em] text-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-[13.5px]">{children}</dd>
    </div>
  )
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-[12px] leading-relaxed text-faint">{children}</p>
}
