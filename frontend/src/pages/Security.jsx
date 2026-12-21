import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ShieldCheck,
  Lock,
  Laptop,
  Download,
  Monitor,
  Smartphone,
  Trash2,
  Loader2,
  AlertCircle,
  RotateCcw,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import { useUI } from '../ui'
import { authApi, securityApi } from '../lib/authApi'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { formatCount, formatDate, relativeTime } from '../lib/format'

const AUDIT_FILTERS = [
  { key: 'all', label: 'All events' },
  { key: 'signins', label: 'Sign-ins' },
  { key: 'shares', label: 'Shares' },
  { key: 'downloads', label: 'Downloads' },
  { key: 'deletions', label: 'Deletions' },
]

const AUTO_SIGNOUT_OPTIONS = [15, 30, 60, 120]
const TRASH_RETENTION_OPTIONS = [7, 30, 90, 180]
const VERSION_RETENTION_OPTIONS = [
  { value: 3, label: '3 months' },
  { value: 6, label: '6 months' },
  { value: 12, label: '12 months' },
  { value: 0, label: 'Forever' },
]

function isoDay(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

function daysAgo(days) {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return isoDay(date)
}

function daysLeft(purgeAt) {
  if (!purgeAt) return null
  const target = new Date(`${purgeAt}T23:59:59`)
  if (Number.isNaN(target.getTime())) return null
  return Math.max(0, Math.ceil((target.getTime() - Date.now()) / 86_400_000))
}

function auditTime(value) {
  if (!value) return '—'
  const raw = /[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function outcomeClass(outcome) {
  if (outcome === 'denied' || outcome === 'failed') return 'red'
  if (outcome === 'flagged') return 'amber'
  if (outcome === 'success' || outcome === 'allowed') return 'green'
  return 'gray'
}

function outcomeLabel(outcome) {
  if (!outcome) return 'Logged'
  return outcome.charAt(0).toUpperCase() + outcome.slice(1)
}

function isNewSession(value) {
  if (!value) return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && Date.now() - date.getTime() < 86_400_000
}

export default function Security() {
  const { notify } = useUI()
  const [overview, setOverview] = useState(null)
  const [sessions, setSessions] = useState([])
  const [audit, setAudit] = useState([])
  const [auditTotal, setAuditTotal] = useState(0)
  const [trash, setTrash] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sessionsError, setSessionsError] = useState('')
  const [auditError, setAuditError] = useState('')
  const [trashError, setTrashError] = useState('')
  const [auditLoading, setAuditLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [auditTick, setAuditTick] = useState(0)
  const [auditFilter, setAuditFilter] = useState('all')
  const [range, setRange] = useState(() => ({
    from: daysAgo(29),
    to: isoDay(new Date()),
  }))

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setSessionsError('')
    setTrashError('')

    async function load() {
      const [overviewResult, sessionsResult, trashResult] = await Promise.allSettled([
        securityApi.overview(),
        authApi.sessions(),
        documentsApi.trash(),
      ])
      if (!active) return

      if (overviewResult.status === 'fulfilled') {
        setOverview(overviewResult.value)
      } else {
        setError(overviewResult.reason?.message || 'Could not load your security settings.')
      }
      if (sessionsResult.status === 'fulfilled') {
        setSessions(Array.isArray(sessionsResult.value) ? sessionsResult.value : [])
      } else {
        setSessionsError(sessionsResult.reason?.message || 'Could not load your sessions.')
      }
      if (trashResult.status === 'fulfilled') {
        setTrash(Array.isArray(trashResult.value) ? trashResult.value : [])
      } else {
        setTrashError(trashResult.reason?.message || 'Could not load your trash.')
      }
      setLoading(false)
    }

    load()
    return () => {
      active = false
    }
  }, [reloadKey])

  useEffect(() => {
    let active = true
    setAuditLoading(true)
    setAuditError('')
    securityApi
      .audit({
        category: auditFilter,
        from_date: range.from || undefined,
        to_date: range.to || undefined,
        limit: 250,
      })
      .then((data) => {
        if (!active) return
        setAudit(Array.isArray(data?.events) ? data.events : [])
        setAuditTotal(Number(data?.total || 0))
      })
      .catch((err) => {
        if (!active) return
        setAudit([])
        setAuditTotal(0)
        setAuditError(err.message || 'Could not load the audit log.')
      })
      .finally(() => {
        if (active) setAuditLoading(false)
      })
    return () => {
      active = false
    }
  }, [auditFilter, range.from, range.to, auditTick])

  async function saveSettings(patch, key, message) {
    if (!overview || busy) return
    setBusy(key)
    try {
      const next = await securityApi.updateSettings(patch)
      setOverview(next)
      setAuditTick((value) => value + 1)
      notify(message)
    } catch (err) {
      notify(err.message || 'That setting could not be saved.')
    } finally {
      setBusy('')
    }
  }

  async function toggleTwoFactor() {
    if (!overview || busy) return
    const enabled = !overview.two_factor_enabled
    await saveSettings(
      { two_factor_enabled: enabled },
      'twofa',
      enabled
        ? 'Two-factor authentication enabled. You will get an email code at sign-in.'
        : 'Two-factor authentication disabled.',
    )
  }

  async function refreshSessions() {
    try {
      const rows = await authApi.sessions()
      setSessions(Array.isArray(rows) ? rows : [])
      setSessionsError('')
    } catch (err) {
      setSessionsError(err.message || 'Could not load your sessions.')
    }
  }

  async function revokeSession(session) {
    setBusy(`session-${session.id}`)
    try {
      await authApi.revokeSession(session.id)
      setSessions((rows) => rows.filter((row) => row.id !== session.id))
      setAuditTick((value) => value + 1)
      notify('Session signed out')
    } catch (err) {
      notify(err.message || 'That session could not be signed out.')
    } finally {
      setBusy('')
    }
  }

  async function revokeOthers() {
    setBusy('sessions-all')
    try {
      const result = await authApi.revokeOtherSessions()
      await refreshSessions()
      setAuditTick((value) => value + 1)
      notify(result?.message || 'Other sessions signed out')
    } catch (err) {
      notify(err.message || 'Could not sign out the other sessions.')
    } finally {
      setBusy('')
    }
  }

  async function exportAudit() {
    if (range.from && range.to && range.from > range.to) {
      notify('The start date must be on or before the end date.')
      return
    }
    setBusy('export')
    try {
      const { blob, filename } = await securityApi.exportAudit({
        category: auditFilter,
        from_date: range.from || undefined,
        to_date: range.to || undefined,
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      notify(`Audit log exported · ${formatCount(auditTotal)} events`)
      securityApi
        .overview()
        .then(setOverview)
        .catch(() => {})
      setAuditTick((value) => value + 1)
    } catch (err) {
      notify(err.message || 'Could not export the audit log.')
    } finally {
      setBusy('')
    }
  }

  async function restoreDocument(item) {
    setBusy(`trash-${item.public_id}`)
    try {
      await documentsApi.restore(item.public_id)
      setTrash((rows) => rows.filter((row) => row.public_id !== item.public_id))
      notify(`${item.name} restored to your vault`)
    } catch (err) {
      notify(err.message || 'That document could not be restored.')
    } finally {
      setBusy('')
    }
  }

  async function emptyTrash() {
    if (!confirmEmpty) {
      setConfirmEmpty(true)
      window.setTimeout(() => setConfirmEmpty(false), 5000)
      return
    }
    setBusy('trash-empty')
    try {
      const result = await documentsApi.emptyTrash()
      setTrash([])
      notify(`${result?.purged ?? 0} document${result?.purged === 1 ? '' : 's'} deleted permanently`)
    } catch (err) {
      notify(err.message || 'Could not empty the trash.')
    } finally {
      setBusy('')
      setConfirmEmpty(false)
    }
  }

  const twoFactorOn = Boolean(overview?.two_factor_enabled)
  const sessionCount = sessions.length
  const subtitle = overview
    ? `${twoFactorOn ? 'Two-factor on' : 'Two-factor off'} · ${sessionCount} active session${sessionCount === 1 ? '' : 's'} · audit history retained`
    : 'Loading your security settings…'

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Security &amp; Compliance</h1>
          <p className="page-sub">{subtitle}</p>
        </div>
        <div className="page-actions">
          <Link to="/app/settings/security/password" className="btn btn-primary">
            <Lock size={14} /> Change password
          </Link>
          <button
            className="btn btn-white"
            onClick={exportAudit}
            disabled={busy === 'export'}
          >
            {busy === 'export' ? <Loader2 size={14} className="spin" /> : <Download size={14} />}{' '}
            {busy === 'export' ? 'Exporting…' : 'Export audit log'}
          </button>
        </div>
      </div>

      {error && (
        <section className="panel team-loading">
          <AlertCircle size={18} />
          <strong>{error}</strong>
          <button className="btn btn-white" onClick={() => setReloadKey((value) => value + 1)}>
            Try again
          </button>
        </section>
      )}

      <div className="sec-stats">
        <div className="stat-card sec-stat">
          <span className="sec-label"><ShieldCheck size={13} /> TWO-FACTOR</span>
          <div className="sec-value-row">
            <div className="stat-value small-value">
              {loading ? '—' : twoFactorOn ? 'On' : 'Off'}
            </div>
            <button
              className={`switch ${twoFactorOn ? 'on' : ''}`}
              onClick={toggleTwoFactor}
              disabled={loading || !overview || busy === 'twofa'}
              aria-label={twoFactorOn ? 'Disable two-factor authentication' : 'Enable two-factor authentication'}
              aria-pressed={twoFactorOn}
            />
          </div>
          <div className="stat-foot">
            {twoFactorOn ? 'Email code required after password' : 'Password only · enable any time'}
          </div>
        </div>
        <div className="stat-card sec-stat">
          <span className="sec-label"><Lock size={13} /> ENCRYPTION</span>
          <div className="stat-value small-value">
            {loading ? '—' : overview?.encryption_mode || 'AES-256-GCM'}
          </div>
          <div className="stat-foot">Documents encrypted at rest</div>
        </div>
        <div className="stat-card sec-stat">
          <span className="sec-label"><Laptop size={13} /> ACTIVE SESSIONS</span>
          <div className="stat-value small-value">{loading ? '—' : sessionCount}</div>
          <div className="stat-foot">
            {loading ? 'Checking sessions…' : `${sessionCount} signed-in device${sessionCount === 1 ? '' : 's'}`}
          </div>
        </div>
        <div className="stat-card sec-stat">
          <span className="sec-label"><Download size={13} /> LAST AUDIT EXPORT</span>
          <div className="stat-value small-value">
            {loading ? '—' : overview?.last_audit_export_at ? formatDate(overview.last_audit_export_at) : 'Never'}
          </div>
          <div className="stat-foot">
            {overview?.last_audit_export_at
              ? `${formatCount(overview.last_audit_export_count || 0)} events`
              : 'No exports yet'}
          </div>
        </div>
      </div>

      <div className="security-layout">
        <div className="security-left">
          <section className="panel sessions-panel">
            <div className="panel-head">
              <span className="panel-title">Active sessions &amp; devices</span>
              <button
                className="link-accent"
                onClick={revokeOthers}
                disabled={sessions.length <= 1 || busy === 'sessions-all'}
              >
                {busy === 'sessions-all' ? 'Signing out…' : 'Sign out everywhere else'}
              </button>
            </div>

            {loading && (
              <div className="session-row">
                <span className="session-icon"><Loader2 size={16} className="spin" /></span>
                <div className="session-copy">
                  <strong>Loading sessions…</strong>
                </div>
              </div>
            )}

            {!loading && sessionsError && (
              <div className="session-row">
                <span className="session-icon"><AlertCircle size={16} /></span>
                <div className="session-copy">
                  <strong>{sessionsError}</strong>
                  <button className="link-accent" onClick={refreshSessions}>Try again</button>
                </div>
              </div>
            )}

            {!loading &&
              !sessionsError &&
              sessions.map((session) => {
                const Icon = session.platform === 'Mobile' ? Smartphone : Monitor
                const newSession = !session.is_current && isNewSession(session.created_at)
                return (
                  <div
                    className={`session-row ${newSession ? 'flagged' : ''}`}
                    key={session.id}
                  >
                    <span className="session-icon"><Icon size={16} /></span>
                    <div className="session-copy">
                      <strong>
                        {session.browser
                          ? `${session.browser} · ${session.platform || session.device_name || 'Web'}`
                          : session.device_name || 'Unknown device'}
                        {session.is_current && (
                          <span className="pill green this-device">This device</span>
                        )}
                        {newSession && <span className="new-badge">New</span>}
                      </strong>
                      <small>
                        {[session.ip_address, session.location].filter(Boolean).join(' · ') ||
                          'Device details not recorded'}
                        {' · '}
                        {session.is_current ? 'active now' : relativeTime(session.last_seen_at)}
                      </small>
                    </div>
                    {!session.is_current && (
                      <button
                        className="revoke-link"
                        onClick={() => revokeSession(session)}
                        disabled={busy === `session-${session.id}`}
                      >
                        {busy === `session-${session.id}` ? 'Revoking…' : 'Revoke'}
                      </button>
                    )}
                  </div>
                )
              })}

            {!loading && !sessionsError && sessions.length === 0 && (
              <div className="session-row">
                <span className="session-icon"><AlertCircle size={16} /></span>
                <div className="session-copy">
                  <strong>No active sessions found</strong>
                  <small>Sign in again to create a new session.</small>
                </div>
              </div>
            )}
          </section>

          <section className="panel audit-panel">
            <div className="panel-head">
              <span className="panel-title">
                Audit log · {formatCount(auditTotal)} events
              </span>
              <button className="link-accent" onClick={exportAudit} disabled={busy === 'export'}>
                Export CSV
              </button>
            </div>
            <div className="audit-toolbar">
              <div className="audit-filters">
                {AUDIT_FILTERS.map((filter) => (
                  <button
                    key={filter.key}
                    className={auditFilter === filter.key ? 'active' : ''}
                    onClick={() => setAuditFilter(filter.key)}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
              <div className="audit-dates">
                <input
                  type="date"
                  value={range.from}
                  max={range.to || undefined}
                  onChange={(event) => setRange((value) => ({ ...value, from: event.target.value }))}
                  aria-label="Audit log start date"
                />
                <span>to</span>
                <input
                  type="date"
                  value={range.to}
                  min={range.from || undefined}
                  onChange={(event) => setRange((value) => ({ ...value, to: event.target.value }))}
                  aria-label="Audit log end date"
                />
              </div>
            </div>
            <div className="audit-table">
              <div className="audit-head">
                <span>TIME</span>
                <span>EVENT</span>
                <span>ACTION</span>
                <span>RESULT</span>
              </div>
              {auditLoading && (
                <p className="empty-note audit-empty">
                  <Loader2 size={13} className="spin" /> Loading audit events…
                </p>
              )}
              {!auditLoading && auditError && (
                <p className="empty-note audit-empty">{auditError}</p>
              )}
              {!auditLoading && !auditError && audit.length === 0 && (
                <p className="empty-note audit-empty">No audit events in this range.</p>
              )}
              {!auditLoading &&
                !auditError &&
                audit.map((event) => (
                  <div className="audit-row" key={event.id}>
                    <span className="audit-time">{auditTime(event.occurred_at)}</span>
                    <span className="audit-event"><strong>{event.label}</strong></span>
                    <span className="audit-ip">{event.action}</span>
                    <span>
                      <span className={`pill ${outcomeClass(event.outcome)}`}>
                        {outcomeLabel(event.outcome)}
                      </span>
                    </span>
                  </div>
                ))}
            </div>
          </section>
        </div>

        <aside className="security-right">
          <section className="panel policy-panel">
            <div className="panel-head">
              <span className="panel-title">Access &amp; retention policies</span>
            </div>
            <div className="policy-row">
              <div>
                <strong>Require 2FA to open shared links</strong>
                <small>Recipients confirm with an email code</small>
              </div>
              <button
                className={`switch ${overview?.require_2fa_for_shares ? 'on' : ''}`}
                onClick={() =>
                  saveSettings(
                    { require_2fa_for_shares: !overview.require_2fa_for_shares },
                    'policy-shares',
                    'Shared-link policy updated',
                  )
                }
                disabled={!overview || busy === 'policy-shares'}
                aria-label="Require 2FA for shared links"
                aria-pressed={Boolean(overview?.require_2fa_for_shares)}
              />
            </div>
            <div className="policy-row">
              <div>
                <strong>Block downloads from new devices</strong>
                <small>For the first 24 hours</small>
              </div>
              <button
                className={`switch ${overview?.block_new_device_downloads ? 'on' : ''}`}
                onClick={() =>
                  saveSettings(
                    { block_new_device_downloads: !overview.block_new_device_downloads },
                    'policy-downloads',
                    'Download policy updated',
                  )
                }
                disabled={!overview || busy === 'policy-downloads'}
                aria-label="Block downloads from new devices"
                aria-pressed={Boolean(overview?.block_new_device_downloads)}
              />
            </div>
            <div className="policy-row">
              <div>
                <strong>Auto-sign-out after inactivity</strong>
                <small>Applies to the web app</small>
              </div>
              <span className="select-wrap mini">
                <select
                  value={overview?.auto_signout_minutes ?? 30}
                  disabled={!overview || busy === 'policy-auto'}
                  onChange={(event) =>
                    saveSettings(
                      { auto_signout_minutes: Number(event.target.value) },
                      'policy-auto',
                      'Auto-sign-out updated',
                    )
                  }
                >
                  {AUTO_SIGNOUT_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes < 60 ? `${minutes} min` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`}
                    </option>
                  ))}
                </select>
              </span>
            </div>
            <div className="policy-row">
              <div>
                <strong>Keep deleted documents</strong>
                <small>Then purge permanently</small>
              </div>
              <span className="select-wrap mini">
                <select
                  value={overview?.trash_retention_days ?? 30}
                  disabled={!overview || busy === 'policy-trash'}
                  onChange={(event) =>
                    saveSettings(
                      { trash_retention_days: Number(event.target.value) },
                      'policy-trash',
                      'Trash retention updated',
                    )
                  }
                >
                  {TRASH_RETENTION_OPTIONS.map((days) => (
                    <option key={days} value={days}>
                      {days} days
                    </option>
                  ))}
                </select>
              </span>
            </div>
            <div className="policy-row">
              <div>
                <strong>Keep version history</strong>
                <small>Older versions are removed</small>
              </div>
              <span className="select-wrap mini">
                <select
                  value={overview?.version_retention_months ?? 12}
                  disabled={!overview || busy === 'policy-versions'}
                  onChange={(event) =>
                    saveSettings(
                      { version_retention_months: Number(event.target.value) },
                      'policy-versions',
                      'Version retention updated',
                    )
                  }
                >
                  {VERSION_RETENTION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </span>
            </div>
          </section>

          <section className="panel trash-panel">
            <div className="panel-head">
              <span className="panel-title">Trash · {trash.length} items</span>
              <button
                className="link-accent"
                onClick={emptyTrash}
                disabled={trash.length === 0 || busy === 'trash-empty'}
              >
                {busy === 'trash-empty'
                  ? 'Emptying…'
                  : confirmEmpty
                    ? 'Confirm empty trash'
                    : 'Empty trash'}
              </button>
            </div>

            {loading && <p className="empty-note">Loading trash…</p>}
            {!loading && trashError && <p className="empty-note">{trashError}</p>}
            {!loading && !trashError && trash.length === 0 && (
              <p className="empty-note">Trash is empty.</p>
            )}
            {!loading &&
              !trashError &&
              trash.map((item) => {
                const left = daysLeft(item.purge_at)
                return (
                  <div className="trash-row" key={item.public_id}>
                    <span className="session-icon"><Trash2 size={15} /></span>
                    <div className="trash-copy">
                      <strong>{item.original_filename || item.name}</strong>
                      <small>
                        Deleted {formatDate(item.deleted_at)} · {formatFileSize(item.file_size_bytes)}
                      </small>
                    </div>
                    <div className="trash-right">
                      <span className={`trash-left ${left !== null && left <= 3 ? 'urgent' : ''}`}>
                        {left === null
                          ? 'Purge scheduled'
                          : left === 0
                            ? 'Purges today'
                            : `${left} day${left === 1 ? '' : 's'} left`}
                      </span>
                      <button
                        className="link-accent"
                        onClick={() => restoreDocument(item)}
                        disabled={busy === `trash-${item.public_id}`}
                      >
                        <RotateCcw size={10} />
                        {busy === `trash-${item.public_id}` ? 'Restoring…' : 'Restore'}
                      </button>
                    </div>
                  </div>
                )
              })}
          </section>
        </aside>
      </div>
    </AppShell>
  )
}
