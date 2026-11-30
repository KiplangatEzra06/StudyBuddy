import { Link } from 'react-router'

import { BRAND } from '../../shared/types'
import { cx } from '../lib/cx'

/**
 * StudyBuddy mark: an open book whose pages form an upward step, with a spark
 * for the tutor layer. Purple is the primary brand colour.
 */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Link to="/" className={cx('inline-flex items-center gap-2.5 text-[16px] font-semibold tracking-[-0.01em]', className)} aria-label={`${BRAND} home`}>
      <span className="grid size-8 shrink-0 place-items-center rounded-[11px] bg-accent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.22)]">
        <svg viewBox="0 0 24 24" className="size-[19px]" fill="none" aria-hidden>
          <path d="M4 6.4c2.6-.9 4.7-.9 6.4.3v11c-1.7-1.2-3.8-1.2-6.4-.3V6.4Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M20 6.4c-2.6-.9-4.7-.9-6.4.3v11c1.7-1.2 3.8-1.2 6.4-.3V6.4Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M18.6 3.2l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5.5-1.4Z" fill="currentColor" />
        </svg>
      </span>
      {!compact && <span>{BRAND}</span>}
    </Link>
  )
}

export function BrandWord() {
  return (
    <span className="inline-flex items-center gap-2 text-[15px] font-semibold">
      <span className="grid size-6 place-items-center rounded-[8px] bg-accent text-white">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden>
          <path d="M4 6.4c2.6-.9 4.7-.9 6.4.3v11c-1.7-1.2-3.8-1.2-6.4-.3V6.4Z" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M20 6.4c-2.6-.9-4.7-.9-6.4.3v11c1.7-1.2 3.8-1.2 6.4-.3V6.4Z" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
        </svg>
      </span>
      {BRAND}
    </span>
  )
}
