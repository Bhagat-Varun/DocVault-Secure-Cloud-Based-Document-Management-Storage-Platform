import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import SettingsLayout from '../components/SettingsLayout'
import { useUI } from '../ui'
import { authApi } from '../lib/authApi'
import { useSession } from '../lib/session'
import { formatDate, relativeTime } from '../lib/format'

export default function SettingsAccount() {
  const { notify } = useUI()
  const navigate = useNavigate()
  const { user } = useSession()
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)

  const loadSessions = useCallback(async () => {
    try {
      setSessions(await authApi.sessions())
    } catch {
      setSessions([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSessions()
  }, [loadSessions])

  async function revoke(session) {
    setBusyId(session.id)
    try {
      await authApi.revokeSession(session.id)
      setSessions((list) => list.filter((item) => item.id !== session.id))
      notify('Session signed out')
    } catch (err) {
      notify(err.message || 'Could not sign out that session.')
    } finally {
      setBusyId(null)
    }
  }

  async function revokeOthers() {
    setBusyId('others')
    try {
      const result = await authApi.revokeOtherSessions()
      await loadSessions()
      notify(result?.message || 'Signed out of other sessions')
    } catch (err) {
      notify(err.message || 'Could not sign out other sessions.')
    } finally {
      setBusyId(null)
    }
  }

  const others = sessions.filter((session) => !session.is_current)

  return (
    <SettingsLayout
      title="Account & Security"
      subtitle="Protect your DocVault account and manage how you sign in."
      crumb="ACCOUNT"
    >
      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Sign-in details</span>
        </div>

        <div className="settings-row">
          <div>
            <strong>Email address</strong>
            <p>{user?.email || '—'} · {user?.email_verified ? 'Verified' : 'Verification pending'}</p>
          </div>
          <div className="settings-row-actions">
            <button
              className="btn btn-white btn-sm"
              onClick={() => notify('Email changes are not available yet. Contact support.')}
            >
              Change email
            </button>
          </div>
        </div>

        <div className="settings-row">
          <div>
            <strong>Password</strong>
            <p>
              {user?.password_changed_at
                ? `Last changed ${formatDate(user.password_changed_at)}`
                : 'Set when you created your account'}
            </p>
          </div>
          <div className="settings-row-actions">
            <button className="btn btn-white btn-sm" onClick={() => navigate('/app/settings/security/password')}>
              Change password
            </button>
          </div>
        </div>

        <div className="settings-row">
          <div>
            <strong>Two-factor authentication</strong>
            <p>Not enabled. A second step at sign-in is not available yet.</p>
          </div>
          <div className="settings-row-actions">
            <span className="pill">Not enabled</span>
          </div>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Active sessions</span>
          <span className="settings-hint">
            {loading ? 'Loading…' : `${sessions.length} device${sessions.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {!loading && sessions.length === 0 && (
          <div className="settings-row">
            <div>
              <strong>No active sessions</strong>
              <p>Sign in again to start a new session.</p>
            </div>
          </div>
        )}

        {sessions.map((session) => (
          <div className="settings-row" key={session.id}>
            <div>
              <strong>
                {[session.platform, session.browser].filter(Boolean).join(' · ') || 'Unknown device'}
              </strong>
              <p>
                {[session.ip_address, session.location].filter(Boolean).join(' · ') || 'Unknown location'}
                {' · '}
                {session.is_current ? 'This device · active now' : `Last active ${relativeTime(session.last_seen_at)}`}
              </p>
            </div>
            <div className="settings-row-actions">
              {session.is_current ? (
                <span className="pill green">Current</span>
              ) : (
                <button
                  className="btn btn-ghost btn-sm danger-outline"
                  onClick={() => revoke(session)}
                  disabled={busyId === session.id}
                >
                  {busyId === session.id ? 'Revoking…' : 'Revoke'}
                </button>
              )}
            </div>
          </div>
        ))}

        <div className="settings-action-bar">
          <span>Sign out from devices you no longer use.</span>
          <button
            className="btn btn-white btn-sm danger-outline"
            onClick={revokeOthers}
            disabled={others.length === 0 || busyId === 'others'}
          >
            {busyId === 'others' ? 'Signing out…' : 'Sign out all other sessions'}
          </button>
        </div>
      </section>
    </SettingsLayout>
  )
}
