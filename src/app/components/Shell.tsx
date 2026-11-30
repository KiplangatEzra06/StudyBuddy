import { BookOpen, CalendarClock, FileSearch, FileText, GraduationCap, LayoutDashboard, Layers, ListChecks, NotebookPen, Settings, Shield, Sparkles, TrendingUp } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

import { useMe } from '../lib/api'
import { cx } from '../lib/cx'
import { Logo } from './brand'
import { Avatar } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/courses', label: 'Courses', icon: GraduationCap },
  { to: '/materials', label: 'Materials', icon: FileText },
  { to: '/notes', label: 'Notes', icon: NotebookPen },
  { to: '/flashcards', label: 'Flashcards', icon: Layers },
  { to: '/quizzes', label: 'Quizzes', icon: ListChecks },
  { to: '/assignments', label: 'Assignments', icon: CalendarClock },
  { to: '/tutor', label: 'AI Tutor', icon: Sparkles },
  { to: '/exams', label: 'Exam analysis', icon: FileSearch },
  { to: '/progress', label: 'Progress', icon: TrendingUp },
]

export function Shell() {
  const { data: me } = useMe()
  const isAdmin = me?.account.role === 'admin'
  const location = useLocation()
  const mobileNav = useRef<HTMLElement>(null)

  useEffect(() => {
    mobileNav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [location.pathname])

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 z-30 hidden h-screen w-[248px] shrink-0 flex-col border-r border-line bg-bg/80 px-3 py-4 backdrop-blur-xl lg:flex">
        <div className="px-2 pb-4">
          <Logo />
        </div>
        <nav className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto" aria-label="Main">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cx(
                  'flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] font-medium transition-colors [&_svg]:size-4',
                  isActive ? 'bg-surface text-fg shadow-card' : 'text-muted hover:bg-surface-2 hover:text-fg',
                )
              }
            >
              <item.icon className="shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.to === '/flashcards' && me && me.badges.dueCards > 0 && (
                <span className="ml-auto rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent">{me.badges.dueCards}</span>
              )}
            </NavLink>
          ))}
          {isAdmin && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                cx(
                  'mt-2 flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] font-medium transition-colors [&_svg]:size-4',
                  isActive ? 'bg-surface text-fg shadow-card' : 'text-muted hover:bg-surface-2 hover:text-fg',
                )
              }
            >
              <Shield className="shrink-0" />
              Administration
              {me.badges.pendingApprovals > 0 && <span className="ml-auto rounded-full bg-warning-soft px-1.5 text-[11px] font-semibold text-warning">{me.badges.pendingApprovals}</span>}
            </NavLink>
          )}
        </nav>
        <div className="mt-3 border-t border-line pt-3">
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              cx('flex h-10 items-center gap-2.5 rounded-control px-2 text-[13.5px] font-medium transition-colors', isActive ? 'bg-surface shadow-card' : 'text-muted hover:bg-surface-2')}
          >
            {me ? <Avatar name={me.user.name ?? me.user.email ?? 'You'} hue={258} src={me.user.picture} size={26} /> : <span className="size-[26px]" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium text-fg">{me?.account.username ?? 'Account'}</span>
              <span className="block truncate text-[11px] text-faint">{me?.account.role === 'admin' ? 'Administrator' : 'Student'}</span>
            </span>
            <Settings className="size-4 shrink-0 text-faint" />
          </NavLink>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur-xl lg:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <Logo />
            <Link to="/settings" className="grid size-9 place-items-center">
              {me && <Avatar name={me.user.name ?? me.user.email ?? 'You'} hue={258} src={me.user.picture} size={30} />}
            </Link>
          </div>
          <nav ref={mobileNav} className="scrollbar-none flex gap-1 overflow-x-auto px-3 pb-2.5" aria-label="Main">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cx(
                    'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12.5px] font-medium',
                    isActive ? 'bg-accent text-white' : 'bg-surface text-muted shadow-card',
                  )
                }
              >
                <item.icon className="size-3.5" />
                {item.label}
              </NavLink>
            ))}
            {isAdmin && (
              <NavLink to="/admin" className={({ isActive }) => cx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium', isActive ? 'bg-accent text-white' : 'bg-surface text-muted shadow-card')}>
                <Shield className="size-3.5" /> Admin
              </NavLink>
            )}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-[1080px] px-4 py-6 sm:px-6 sm:py-8">
          <Outlet />
        </main>
        <footer className="mx-auto w-full max-w-[1080px] px-4 pb-8 text-[11.5px] text-faint sm:px-6">
          <span className="inline-flex items-center gap-1.5">
            <BookOpen className="size-3.5" /> StudyBuddy — your materials stay yours.
          </span>
        </footer>
      </div>
    </div>
  )
}
