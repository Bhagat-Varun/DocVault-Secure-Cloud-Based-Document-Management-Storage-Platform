import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutGrid,
  FileText,
  Upload,
  Clock,
  Share2,
  Trash2,
  Shield,
  Settings,
  Search,
  Bell,
  Plus,
  ChevronDown,
  ChevronsUpDown,
  Users,
  Cloud,
  UserRound,
  History,
  FolderOpen,
  MoreHorizontal,
  X,
} from 'lucide-react'
import Logo from './Logo'
import ThemeToggle from './ThemeToggle'
import { useUI } from '../ui'
import { dashboardApi } from '../lib/authApi'
import { notificationsApi } from '../lib/notificationsApi'
import { initials, useSession } from '../lib/session'
import { formatCount } from '../lib/format'

function storageLabel(bytes) {
  if (!bytes) return '0 MB'
  const megabytes = bytes / 1024 ** 2
  if (megabytes < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (megabytes < 1024) {
    return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`
  }
  const gigabytes = megabytes / 1024
  return `${gigabytes >= 100 ? Math.round(gigabytes) : gigabytes.toFixed(1).replace(/\.0$/, '')} GB`
}

// One navigation list for every workspace so the sidebar never changes shape
// between the personal vault and a team.
const appNav = [
  { label: 'Dashboard', to: '/app/dashboard', icon: LayoutGrid },
  { label: 'Documents', to: '/app/documents', icon: FileText },
  { label: 'Categories', to: '/app/categories', icon: FolderOpen },
  { label: 'Upload', to: '/app/upload', icon: Upload },
  { label: 'Expiry tracker', to: '/app/expiry', icon: Clock, warn: true },
  { label: 'Shared links', to: '/app/shared', icon: Share2 },
  { label: 'Versions', to: '/app/versions', icon: History },
  { label: 'Team', to: '/app/team', icon: Users },
  { label: 'Trash', to: '/app/trash', icon: Trash2 },
]

export function Sidebar() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useSession()
  const [counts, setCounts] = useState(null)
  const [countsLoading, setCountsLoading] = useState(true)
  const [countsFailed, setCountsFailed] = useState(false)

  useEffect(() => {
    let active = true
    function load() {
      setCountsLoading(true)
      setCountsFailed(false)
      dashboardApi
        .summary()
        .then((data) => {
          if (active) setCounts(data)
        })
        .catch(() => {
          if (active) setCountsFailed(true)
        })
        .finally(() => {
          if (active) setCountsLoading(false)
        })
    }
    load()
    window.addEventListener('docvault:shares-changed', load)
    window.addEventListener('docvault:nav-changed', load)
    return () => {
      active = false
      window.removeEventListener('docvault:shares-changed', load)
      window.removeEventListener('docvault:nav-changed', load)
    }
  }, [])

  const storageUsed = counts?.storage_used_bytes ?? 0
  const storageLimit = counts?.storage_limit_bytes ?? 0
  const storageLeft = Math.max(0, storageLimit - storageUsed)
  const storageReady = Boolean(counts)
  const storagePending = countsLoading
  const storagePercent =
    storageUsed > 0 && storageLimit > 0
      ? Math.max(1.5, Math.min(100, (storageUsed / storageLimit) * 100))
      : 0

  const nav = appNav.map((item) => {
    if (item.label === 'Documents') {
      const total = counts?.documents_total
      return { ...item, count: total ? formatCount(total) : undefined }
    }
    if (!counts) return item
    if (item.label === 'Expiry tracker') {
      return { ...item, count: counts.expiring_in_30_days ? formatCount(counts.expiring_in_30_days) : undefined }
    }
    if (item.label === 'Shared links') {
      return { ...item, count: counts.active_share_links ? formatCount(counts.active_share_links) : undefined }
    }
    if (item.label === 'Categories') {
      return { ...item, count: counts.categories_total ? formatCount(counts.categories_total) : undefined }
    }
    if (item.label === 'Versions') {
      return { ...item, count: counts.versions_total ? formatCount(counts.versions_total) : undefined }
    }
    if (item.label === 'Team') {
      return { ...item, count: counts.teams_total ? formatCount(counts.teams_total) : undefined }
    }
    if (item.label === 'Trash') {
      return { ...item, count: counts.trash_total ? formatCount(counts.trash_total) : undefined }
    }
    return item
  })
  const activePath = location.pathname

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <Link to="/" className="sidebar-logo">
          <Logo />
        </Link>

        <button
          className="vault-switcher"
          onClick={() => navigate('/app/settings/account')}
          aria-label="Open account settings"
        >
          <span className="avatar">
            {user?.avatar_url ? <img src={user.avatar_url} alt="" className="avatar-image" /> : initials(user)}
          </span>
          <span className="vault-name">
            <strong>
              {countsLoading
                ? 'Loading vault…'
                : counts?.vault_name || 'Your vault'}
            </strong>
            <span>
              {countsLoading
                ? 'Personal account'
                : countsFailed
                  ? 'Account details unavailable'
                  : `Personal · ${counts?.plan_name || 'Free'} plan`}
            </span>
          </span>
          <ChevronsUpDown size={13} className="vault-caret" />
        </button>

        <nav className="side-nav">
          {nav.map((item) => {
            const Icon = item.icon
            const isActive =
              item.label === 'Documents'
                ? activePath.startsWith('/app/documents')
                : activePath === item.to
            return (
              <NavLink
                key={item.label}
                to={item.to}
                className={`side-item ${isActive ? 'active' : ''}`}
              >
                <Icon size={15} strokeWidth={1.7} />
                <span className="side-label">{item.label}</span>
                {item.count && <span className={`side-count ${item.warn ? 'warn' : ''}`}>{item.count}</span>}
              </NavLink>
            )
          })}
        </nav>

      </div>

      <div className="sidebar-bottom">
        <div className="storage-card">
          <div className="storage-head">
            <span className="storage-title">
              <Cloud size={13} /> Storage
            </span>
          </div>
          {(storageReady && storageLimit > 0) && (
            <div className="progress storage-progress">
              <span style={{ width: `${storagePercent}%` }} />
            </div>
          )}
          <div className="storage-meta">
            {!storageReady
              ? storagePending
                ? 'Loading storage…'
                : 'Storage unavailable'
              : `${storageLabel(storageUsed)} used · ${storageLabel(storageLeft)} left`}
          </div>
        </div>
        <NavLink to="/app/security" className={({ isActive }) => `side-item ${isActive ? 'active' : ''}`}>
          <Shield size={15} strokeWidth={1.7} />
          <span className="side-label">Security</span>
        </NavLink>
        <NavLink
          to="/app/settings/profile"
          className={({ isActive }) => `side-item ${isActive ? 'active' : ''}`}
        >
          <Settings size={15} strokeWidth={1.7} />
          <span className="side-label">Settings</span>
        </NavLink>
      </div>
    </aside>
  )
}

export function Topbar() {
  const { openSearch } = useUI()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { user, signOut } = useSession()
  const [menu, setMenu] = useState(false)
  const [unread, setUnread] = useState(0)
  const wrap = useRef(null)

  useEffect(() => {
    let active = true
    notificationsApi
      .list()
      .then((data) => {
        if (active) setUnread(Number(data?.unread) || 0)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [pathname])

  useEffect(() => {
    function onDoc(e) {
      if (wrap.current && !wrap.current.contains(e.target)) setMenu(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openSearch])

  return (
    <header className="topbar">
      <button className="search-trigger" onClick={openSearch}>
        <Search size={14} />
        <span>Search documents, OCR text, tags…</span>
        <kbd>
          <span>⌘</span>K
        </kbd>
      </button>

      <div className="topbar-actions">
        <ThemeToggle />
        <button className="icon-btn bell" onClick={() => navigate('/app/notifications')} aria-label="Notifications">
          <Bell size={15} strokeWidth={1.7} />
          {unread > 0 && <span className="bell-dot" />}
        </button>
        <button className="btn btn-primary upload-btn" onClick={() => navigate('/app/upload')}>
          <Plus size={14} /> <span>Upload document</span>
        </button>
        <div className="avatar-wrap" ref={wrap}>
          <button className="avatar" onClick={() => setMenu((v) => !v)}>
            {user?.avatar_url ? <img src={user.avatar_url} alt="" className="avatar-image" /> : initials(user)}
          </button>
          {menu && (
            <div className="profile-menu fade-up">
              <div className="profile-head">
                <span className="avatar">
                  {user?.avatar_url ? <img src={user.avatar_url} alt="" className="avatar-image" /> : initials(user)}
                </span>
                <div>
                  <strong>{user?.name || 'Your account'}</strong>
                  <span>{user?.email || ''}</span>
                </div>
              </div>
              <button onClick={() => { navigate('/app/settings/profile'); setMenu(false) }}>
                <Settings size={13} /> Account settings
              </button>
              <button onClick={() => { navigate('/app/security'); setMenu(false) }}>
                <Shield size={13} /> Security &amp; sessions
              </button>
              <button onClick={() => { navigate('/app/team'); setMenu(false) }}>
                <Users size={13} /> Team
              </button>
              <div className="menu-sep" />
              <button
                onClick={async () => {
                  setMenu(false)
                  await signOut()
                  navigate('/login', { replace: true })
                }}
                className="danger"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

const mobileNav = [
  { label: 'Home', to: '/app/dashboard', icon: LayoutGrid },
  { label: 'Documents', to: '/app/documents', icon: FileText },
  { label: 'Upload', to: '/app/upload', icon: Upload, primary: true },
  { label: 'Expiry', to: '/app/expiry', icon: Clock },
]

const mobileMore = [
  { label: 'Categories', to: '/app/categories', icon: FolderOpen },
  { label: 'Shared links', to: '/app/shared', icon: Share2 },
  { label: 'Versions', to: '/app/versions', icon: History },
  { label: 'Team', to: '/app/team', icon: Users },
  { label: 'Trash', to: '/app/trash', icon: Trash2 },
  { label: 'Notifications', to: '/app/notifications', icon: Bell },
  { label: 'Security', to: '/app/security', icon: Shield },
  { label: 'Account', to: '/app/settings/account', icon: UserRound },
  { label: 'Settings', to: '/app/settings/profile', icon: Settings },
]

/** Bottom tab bar for phones and small tablets, where the sidebar is hidden. */
function MobileNav() {
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  const moreActive = mobileMore.some((item) => pathname.startsWith(item.to))

  return (
    <>
      <nav className="mobile-nav" aria-label="Primary">
        {mobileNav.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.label}
              to={item.to}
              className={({ isActive }) =>
                `mobile-nav-item ${item.primary ? 'primary' : ''} ${isActive ? 'active' : ''}`
              }
            >
              <span className="mobile-nav-icon">
                <Icon size={item.primary ? 20 : 18} strokeWidth={1.8} />
              </span>
              <span className="mobile-nav-label">{item.label}</span>
            </NavLink>
          )
        })}
        <button
          type="button"
          className={`mobile-nav-item mobile-nav-more ${moreActive ? 'active' : ''}`}
          onClick={() => setMoreOpen(true)}
          aria-label="More sections"
        >
          <span className="mobile-nav-icon">
            <MoreHorizontal size={18} strokeWidth={1.8} />
          </span>
          <span className="mobile-nav-label">More</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="mobile-more-overlay" onMouseDown={() => setMoreOpen(false)}>
          <div
            className="mobile-more-sheet fade-up"
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="More sections"
          >
            <div className="mobile-more-head">
              <span>More</span>
              <button
                type="button"
                className="icon-btn bare"
                onClick={() => setMoreOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="mobile-more-grid">
              {mobileMore.map((item) => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    className={`mobile-more-item ${pathname.startsWith(item.to) ? 'active' : ''}`}
                    onClick={() => setMoreOpen(false)}
                  >
                    <span className="mobile-more-icon">
                      <Icon size={17} strokeWidth={1.8} />
                    </span>
                    <span>{item.label}</span>
                  </Link>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default function AppShell({
  children,
  vault = 'personal',
  teamName,
  teamMeta,
  teamStats,
  topbar = true,
}) {
  const { pathname } = useLocation()

  return (
    <div className="app-shell">
      <Sidebar
        vault={vault}
        teamName={teamName}
        teamMeta={teamMeta}
        teamStats={teamStats}
      />
      <div className="app-main">
        {topbar && <Topbar />}
        <main className="app-content">
          <div className="motion-page" key={pathname}>
            {children}
          </div>
        </main>
      </div>
      <MobileNav />
    </div>
  )
}
