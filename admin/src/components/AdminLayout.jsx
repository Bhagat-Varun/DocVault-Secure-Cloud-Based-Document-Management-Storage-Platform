import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutGrid,
  Users,
  Inbox,
  Cloud,
  Activity,
  CreditCard,
  History,
  KeyRound,
  Settings,
  FileText,
  ExternalLink,
  LogOut,
  Menu,
  X,
} from 'lucide-react'
import { useAuth } from '../auth'
import ThemeToggle from './ThemeToggle'
import { adminApi } from '../lib/api'
import { formatCount } from '../lib/format'

const PUBLIC_APP_URL = (import.meta.env.VITE_PUBLIC_APP_URL || 'http://localhost:8080').replace(/\/$/, '')

const nav = [
  { label: 'Overview', to: '/admin', icon: LayoutGrid, end: true, permission: 'overview.view' },
  { label: 'Content', to: '/admin/content', icon: FileText, permission: 'content.manage' },
  { label: 'Users', to: '/admin/users', icon: Users, permission: 'users.manage' },
  { label: 'Contact', to: '/admin/contact', icon: Inbox, permission: 'contact.manage' },
  { label: 'Storage', to: '/admin/storage', icon: Cloud, permission: 'storage.manage' },
  { label: 'System health', to: '/admin/system-health', icon: Activity, permission: 'system.operate' },
  { label: 'Plans & billing', to: '/admin/billing', icon: CreditCard, permission: 'billing.manage' },
  { label: 'Audit trail', to: '/admin/audit', icon: History, permission: 'audit.view' },
  { label: 'Access & roles', to: '/admin/access', icon: KeyRound, permission: 'access.manage' },
  { label: 'Settings', to: '/admin/settings', icon: Settings, permission: 'settings.manage' },
]

export default function AdminLayout({ title, subtitle, actions, children }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { admin, logout, hasPermission } = useAuth()
  const [accountCount, setAccountCount] = useState(null)
  const [contactCount, setContactCount] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const visibleNav = nav.filter((item) => hasPermission(item.permission))

  useEffect(() => {
    setMenuOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!hasPermission('users.manage')) return undefined
    let active = true
    adminApi
      .getUsers({ page_size: 1 })
      .then((result) => {
        if (active) setAccountCount(result.total)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [hasPermission])

  useEffect(() => {
    if (!hasPermission('contact.manage')) return undefined
    let active = true
    adminApi
      .getContactMessages({ status: 'new', page_size: 1 })
      .then((result) => {
        if (active) setContactCount(result.counts?.new ?? null)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [hasPermission])

  async function signOut() {
    await logout()
    navigate('/admin/login', { replace: true })
  }

  return (
    <div className="admin-shell">
      <aside className={`admin-sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="admin-brand">
          <Link to="/admin" className="logo logo-md logo-on-dark">
            <span className="logo-mark"><span className="logo-ring" /></span>
            <span className="logo-text">DocVault</span>
          </Link>
          <span className="admin-badge">ADMIN CONSOLE</span>
        </div>

        <nav className="admin-nav">
          {visibleNav.map(({ label, to, icon: Icon, count, end }) => {
            const badge =
              label === 'Users' && accountCount !== null
                ? formatCount(accountCount)
                : label === 'Contact' && contactCount
                  ? formatCount(contactCount)
                  : count
            return (
              <NavLink
                key={label}
                to={to}
                end={end}
                className={({ isActive }) => `admin-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setMenuOpen(false)}
              >
                <Icon size={15} strokeWidth={1.7} />
                <span>{label}</span>
                {badge && <em>{badge}</em>}
              </NavLink>
            )
          })}
        </nav>

        <div className="admin-status">
          <span className="status-line"><span className="dot" style={{ background: '#4fc48b' }} /> All systems operational</span>
          <p>Production · ap-south-1<br />Last check 12:48 IST</p>
        </div>
      </aside>
      {menuOpen && (
        <button
          type="button"
          className="admin-nav-backdrop"
          aria-label="Close admin navigation"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="admin-main">
        <header className="topbar admin-topbar">
          <button
            type="button"
            className="admin-menu-btn"
            aria-label={menuOpen ? 'Close admin navigation' : 'Open admin navigation'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <span className="admin-topbar-label">PLATFORM ADMINISTRATION</span>
          <div className="topbar-actions">
            <ThemeToggle />
            <a
              href={PUBLIC_APP_URL}
              target="_blank"
              rel="noreferrer"
              className="btn btn-white admin-visit-site"
            >
              <ExternalLink size={13} /> Visit site
            </a>
            <span className="admin-session">
              {admin?.name?.toUpperCase()} / {admin?.role?.name?.toUpperCase()}
            </span>
            <a
              href={PUBLIC_APP_URL}
              target="_blank"
              rel="noreferrer"
              className="avatar"
              title="Open the main DocVault site"
            >
              {(admin?.name || 'AD').slice(0, 2).toUpperCase()}
            </a>
            <button className="admin-signout" onClick={signOut} title="Sign out">
              <LogOut size={15} />
            </button>
          </div>
        </header>

        <main className="admin-content">
          <div className="page-head">
            <div>
              {title !== 'Overview' && <span className="eyebrow admin-crumb">ADMINISTRATION / {title.toUpperCase()}</span>}
              <h1 className="page-title">{title}</h1>
              <p className="page-sub">{subtitle}</p>
            </div>
            {actions && <div className="page-actions">{actions}</div>}
          </div>

          <div className="motion-page" key={pathname}>
            {children}
          </div>

          <div className="admin-foot">
            <span>DOCVAULT ADMIN CONSOLE · INTERNAL USE ONLY</span>
            <span>03 NOV 2026 · IST</span>
          </div>
        </main>
      </div>
    </div>
  )
}
