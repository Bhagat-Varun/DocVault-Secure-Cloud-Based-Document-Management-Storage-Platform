import { NavLink } from 'react-router-dom'
import {
  User,
  Shield,
  CreditCard,
  Cloud,
  Plug,
  KeyRound,
  Sun,
  Globe,
  Download,
} from 'lucide-react'
import AppShell from './AppShell'

export const settingsNav = [
  { label: 'Profile', to: '/app/settings/profile', icon: User },
  { label: 'Account', to: '/app/settings/account', icon: Shield },
  { label: 'Billing & plan', to: '/app/settings/billing', icon: CreditCard },
  { label: 'Storage', to: '/app/settings/storage', icon: Cloud },
  { label: 'Integrations', to: '/app/settings/integrations', icon: Plug, upcoming: true },
  { label: 'API keys & webhooks', to: '/app/settings/developers', icon: KeyRound, upcoming: true },
  { label: 'Appearance', to: '/app/settings/appearance', icon: Sun },
  { label: 'Language', to: '/app/settings/language', icon: Globe },
  { label: 'Export & delete data', to: '/app/settings/privacy', icon: Download },
]

export default function SettingsLayout({ title, subtitle, crumb, children }) {
  return (
    <AppShell>
      <div className="settings-layout">
        <aside className="settings-nav">
          <h1 className="page-title settings-heading">Settings</h1>
          {settingsNav.map(({ label, to, icon: Icon, upcoming }) => (
            <NavLink
              key={label}
              to={to}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <Icon size={14} strokeWidth={1.7} /> {label}
              {upcoming && <span className="settings-nav-upcoming">Upcoming</span>}
            </NavLink>
          ))}
        </aside>

        <div className="settings-main">
          <div className="settings-main-head">
            <span className="eyebrow settings-crumb">PERSONAL WORKSPACE / SETTINGS</span>
            <h2 className="serif">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>

          {children}

          <div className="settings-foot">
            <span>DOCVAULT · PERSONAL WORKSPACE</span>
            <span>SETTINGS / {crumb || title}</span>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
