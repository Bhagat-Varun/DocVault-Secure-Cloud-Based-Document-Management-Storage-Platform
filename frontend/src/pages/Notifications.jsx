import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check,
  Clock,
  Eye,
  Moon,
  Shield,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import { notificationsApi } from '../lib/notificationsApi'
import { teamsApi } from '../lib/teamsApi'
import { relativeTime } from '../lib/format'
import { useUI } from '../ui'

const iconMap = {
  team_invite: Users,
  expiry: Clock,
  share: Eye,
  security: Shield,
  system: SlidersHorizontal,
}

const toneMap = {
  team_invite: 'dark',
  expiry: 'amber',
  share: 'dark',
  security: 'red',
  system: '',
}

const prefRows = [
  { key: 'expiry', name: 'Expiry reminders', sub: '30, 15 and 7 days before', def: [true, true, true] },
  { key: 'team_invite', name: 'Team invitations', sub: 'Invites and new team members', def: [false, false, true] },
  { key: 'share', name: 'Share access', sub: 'When a link or code is used', def: [false, true, true] },
  { key: 'security', name: 'Security alerts', sub: 'New devices, failed logins', def: [false, false, false] },
]

const defaultPrefs = () =>
  Object.fromEntries(prefRows.map((row) => [row.key, [...row.def]]))

function dayGroup(value) {
  if (!value) return 'Earlier'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Earlier'
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const then = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const days = Math.round((start - then) / 86400000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return 'Earlier'
}

export default function Notifications() {
  const { notify } = useUI()
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('All')
  const [prefs, setPrefs] = useState(defaultPrefs)
  const [savedPrefs, setSavedPrefs] = useState(defaultPrefs)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsError, setPrefsError] = useState('')
  const [invitations, setInvitations] = useState([])
  const [inviteBusy, setInviteBusy] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      notificationsApi.list(),
      notificationsApi.preferences().catch(() => ({ channels: defaultPrefs() })),
      teamsApi.invitations().catch(() => []),
    ])
      .then(([data, preferenceData, pending]) => {
        if (!active) return
        setItems(Array.isArray(data?.items) ? data.items : [])
        setUnread(Number(data?.unread) || 0)
        setInvitations(Array.isArray(pending) ? pending : [])
        if (preferenceData?.channels) {
          setPrefs(preferenceData.channels)
          setSavedPrefs(preferenceData.channels)
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load your notifications.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const prefsDirty = JSON.stringify(prefs) !== JSON.stringify(savedPrefs)

  function togglePref(key, column) {
    setPrefs((current) => ({
      ...current,
      [key]: current[key].map((value, index) => (index === column ? !value : value)),
    }))
  }

  async function savePreferences() {
    setSavingPrefs(true)
    setPrefsError('')
    try {
      const data = await notificationsApi.savePreferences(prefs)
      const channels = data?.channels || prefs
      setPrefs(channels)
      setSavedPrefs(channels)
      notify('Notification preferences saved')
    } catch (err) {
      setPrefsError(err.message || 'Could not save your preferences.')
    } finally {
      setSavingPrefs(false)
    }
  }

  const counts = useMemo(() => {
    const teamInvites = items.filter((item) => item.kind === 'team_invite').length
    const security = items.filter((item) => item.kind === 'security').length
    return {
      All: items.length,
      Unread: unread,
      'Team invitations': teamInvites,
      Security: security,
      System: items.length - teamInvites - security,
    }
  }, [items, unread])

  const categories = [
    { label: 'All', dot: null },
    { label: 'Team invitations', dot: 'dark' },
    { label: 'Security', dot: 'red' },
    { label: 'System', dot: 'green' },
  ]

  const visible = items.filter((item) => {
    if (filter === 'All') return true
    if (filter === 'Unread') return !item.is_read
    if (filter === 'Team invitations') return item.kind === 'team_invite'
    if (filter === 'Security') return item.kind === 'security'
    return item.kind !== 'team_invite' && item.kind !== 'security'
  })

  async function markAllRead() {
    try {
      await notificationsApi.markAllRead()
      setItems((rows) => rows.map((row) => ({ ...row, is_read: true })))
      setUnread(0)
      notify('All notifications marked read')
    } catch (err) {
      notify(err.message || 'Could not mark notifications read.')
    }
  }

  const inviteById = useMemo(
    () => new Map(invitations.map((invitation) => [invitation.id, invitation])),
    [invitations],
  )

  function inviteFor(item) {
    const match = /[?&]invite=(\d+)/.exec(item.link_url || '')
    if (!match) return null
    return inviteById.get(Number(match[1])) || null
  }

  async function respondInvitation(item, decision) {
    const invitation = inviteFor(item)
    if (!invitation || inviteBusy) return
    setInviteBusy(`${decision}-${invitation.id}`)
    try {
      if (decision === 'accept') {
        await teamsApi.acceptInvitation(invitation.id)
        notify(`You joined ${invitation.team_name}`)
      } else {
        await teamsApi.declineInvitation(invitation.id)
        notify(`Invitation to ${invitation.team_name} declined`)
      }
      setInvitations((rows) => rows.filter((row) => row.id !== invitation.id))
      if (!item.is_read) {
        setItems((rows) =>
          rows.map((row) => (row.id === item.id ? { ...row, is_read: true } : row)),
        )
        setUnread((value) => Math.max(0, value - 1))
        notificationsApi.markRead(item.id).catch(() => {})
      }
    } catch (err) {
      notify(err.message || 'That invitation could not be handled.')
    } finally {
      setInviteBusy('')
    }
  }

  async function openItem(item) {
    if (!item.is_read) {
      setItems((rows) =>
        rows.map((row) => (row.id === item.id ? { ...row, is_read: true } : row)),
      )
      setUnread((value) => Math.max(0, value - 1))
      notificationsApi.markRead(item.id).catch(() => {})
    }
    if (item.link_url) navigate(item.link_url)
  }

  let lastGroup = ''

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Notifications</h1>
          <p className="page-sub">
            {loading
              ? 'Loading your notifications…'
              : `${unread} unread · team invitations and account alerts.`}
          </p>
        </div>
        <div className="page-actions">
          <button
            className="btn btn-white"
            onClick={markAllRead}
            disabled={unread === 0}
          >
            <Check size={14} /> Mark all read
          </button>
          <button
            className="btn btn-white"
            onClick={savePreferences}
            disabled={!prefsDirty || savingPrefs}
          >
            <SlidersHorizontal size={14} />
            {savingPrefs ? 'Saving…' : 'Save preferences'}
          </button>
        </div>
      </div>

      <div className="notif-layout">
        <aside className="panel notif-filters">
          {categories.map((category, index) => (
            <div key={category.label}>
              {index === 1 && <div className="divider" style={{ margin: '12px 0' }} />}
              <button
                className={`notif-filter ${filter === category.label ? 'active' : ''}`}
                onClick={() => setFilter(category.label)}
              >
                <span className="notif-cat">
                  {category.dot && (
                    <span
                      className="dot"
                      style={{
                        background: category.dot === 'dark' ? 'var(--ink)' : `var(--${category.dot})`,
                      }}
                    />
                  )}
                  {category.label}
                </span>
                <span className="count">{counts[category.label] || 0}</span>
              </button>
            </div>
          ))}
        </aside>

        <section className="panel notif-feed">
          {loading && <p className="empty-note">Loading notifications…</p>}
          {!loading && error && (
            <div className="notif-empty">
              <Shield size={20} />
              <strong>{error}</strong>
              <span>Refresh the page to try again.</span>
            </div>
          )}
          {!loading &&
            !error &&
            visible.map((item) => {
              const Icon = iconMap[item.kind] || SlidersHorizontal
              const group = dayGroup(item.created_at)
              const showGroup = group !== lastGroup
              lastGroup = group
              return (
                <div key={item.id}>
                  {showGroup && <div className="notif-group eyebrow">{group}</div>}
                  <article className={`notif-item ${item.is_read ? '' : 'unread'}`}>
                    {!item.is_read && <span className="unread-dot" />}
                    <span className={`notif-icon ${toneMap[item.kind] || ''}`}>
                      <Icon size={16} strokeWidth={1.7} />
                    </span>
                    <div className="notif-copy">
                      <div className="notif-title-row">
                        <strong>{item.title}</strong>
                        <span className="notif-time">{relativeTime(item.created_at)}</span>
                      </div>
                      {item.body && <p>{item.body}</p>}
                      {item.kind === 'team_invite' && inviteFor(item) ? (
                        <div className="notif-actions notif-invite-actions">
                          <button
                            className="notif-decline"
                            disabled={Boolean(inviteBusy)}
                            onClick={() => respondInvitation(item, 'decline')}
                          >
                            <X size={12} /> Decline
                          </button>
                          <button
                            className="accent"
                            disabled={Boolean(inviteBusy)}
                            onClick={() => respondInvitation(item, 'accept')}
                          >
                            <Check size={12} /> Accept
                          </button>
                        </div>
                      ) : (
                        item.link_url && (
                          <div className="notif-actions">
                            <button className="accent" onClick={() => openItem(item)}>
                              Open
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  </article>
                </div>
              )
            })}
          {!loading && !error && visible.length === 0 && (
            <div className="notif-empty">
              <Check size={20} />
              <strong>You’re all caught up.</strong>
              <span>Team invitations and account alerts will appear here.</span>
            </div>
          )}
        </section>

        <aside className="panel notif-prefs">
          <div className="panel-head">
            <span className="panel-title">Notification preferences</span>
            <span className={`pref-state ${prefsDirty ? 'dirty' : ''}`}>
              {prefsDirty ? 'Unsaved changes' : 'Saved'}
            </span>
          </div>
          <div className="prefs-table">
            <div className="prefs-head">
              <span>TYPE</span>
              <span>EMAIL</span>
              <span>PUSH</span>
              <span>IN-APP</span>
            </div>
            {prefRows.map((row) => (
              <div className="prefs-row" key={row.key}>
                <div className="prefs-name">
                  <strong>{row.name}</strong>
                  <small>{row.sub}</small>
                </div>
                {prefs[row.key].map((on, ci) => (
                  <button
                    key={ci}
                    className={`switch sm ${on ? 'on' : ''}`}
                    onClick={() => togglePref(row.key, ci)}
                    aria-label={`${row.name} channel ${ci + 1}`}
                  />
                ))}
              </div>
            ))}
          </div>
          {prefsError && <p className="form-error">{prefsError}</p>}
          {prefsDirty && !prefsError && (
            <p className="pref-hint">Save your changes to apply them.</p>
          )}

          <div className="quiet-box">
            <div>
              <Moon size={15} />
              <div>
                <strong>Quiet hours</strong>
                <p>10:00 pm – 7:00 am IST · security alerts still come through</p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </AppShell>
  )
}
