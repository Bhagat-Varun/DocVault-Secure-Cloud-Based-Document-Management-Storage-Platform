import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, KeyRound, RefreshCw, Save } from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { useUI } from '../ui'

export default function AdminSettings() {
  const { notify } = useUI()
  const [data, setData] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState(null)
  const [error, setError] = useState('')

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const next = await adminApi.getSettings()
      setData(next)
      setDrafts(
        Object.fromEntries(
          [...next.settings, ...next.notifications].map((item) => {
            const options = item.options ?? []
            const value =
              options.length && !options.includes(item.value) ? '' : item.value
            return [item.key, value]
          }),
        ),
      )
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function saveSetting(key) {
    setSavingKey(key)
    setError('')
    try {
      const next = await adminApi.updateSetting(key, drafts[key] ?? '')
      setData(next)
      notify('Setting saved')
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingKey(null)
    }
  }

  async function changePassword(event) {
    event.preventDefault()
    setPasswordError('')
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }
    setPasswordSaving(true)
    try {
      await adminApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      notify('Admin password changed')
    } catch (err) {
      setPasswordError(err.message)
    } finally {
      setPasswordSaving(false)
    }
  }

  function renderRows(rows) {
    return rows.map((item) => {
      const options = item.options ?? []
      const hasOptions = options.length > 0
      const draft = drafts[item.key] ?? ''
      const invalid = hasOptions && !options.includes(draft)
      return (
        <div className="admin-settings-edit-row" key={item.key}>
          <div>
            <strong>{item.label}</strong>
            <small>{item.description}</small>
          </div>
          {hasOptions ? (
            <select
              className="admin-setting-input"
              value={draft}
              onChange={(event) =>
                setDrafts((current) => ({ ...current, [item.key]: event.target.value }))
              }
              aria-label={item.label}
            >
              {invalid && <option value="">Select a value…</option>}
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="admin-setting-input"
              value={draft}
              onChange={(event) =>
                setDrafts((current) => ({ ...current, [item.key]: event.target.value }))
              }
              aria-label={item.label}
            />
          )}
          <button
            className="btn btn-white"
            onClick={() => saveSetting(item.key)}
            disabled={savingKey === item.key || invalid || draft === item.value}
          >
            <Save size={13} /> {savingKey === item.key ? 'Saving…' : 'Save'}
          </button>
        </div>
      )
    })
  }

  return (
    <AdminLayout
      title="Platform Settings"
      subtitle="Configure live admin policies, notifications and your administrator password."
      actions={
        <button className="btn btn-white" onClick={load} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      {error && <div className="content-alert"><AlertCircle size={14} /> {error}</div>}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">ADMIN POLICIES</div>
          <div className="stat-value">{data?.settings?.length ?? 0}</div>
          <div className="stat-foot">Editable platform controls</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">NOTIFICATIONS</div>
          <div className="stat-value">{data?.notifications?.length ?? 0}</div>
          <div className="stat-foot">Alert and digest settings</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">CONNECTED SERVICES</div>
          <div className="stat-value">{data?.services?.length ?? 0}</div>
          <div className="stat-foot">Database, storage and email</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">AUDIT RETENTION</div>
          <div className="stat-value">
            {data?.settings?.find((item) => item.key === 'audit_retention_days')?.value ?? '—'}
          </div>
          <div className="stat-foot">Immutable archive</div>
        </div>
      </div>

      <div className="admin-split">
        <section className="panel">
          <div className="panel-head"><span className="panel-title">Policy settings</span></div>
          {renderRows(data?.settings ?? [])}
          {!data?.settings?.length && <p className="admin-empty">No policy settings recorded.</p>}
        </section>

        <section className="panel">
          <div className="panel-head"><span className="panel-title">Notifications &amp; email</span></div>
          {renderRows(data?.notifications ?? [])}
          {!data?.notifications?.length && <p className="admin-empty">No notification settings recorded.</p>}
        </section>
      </div>

      <div className="admin-split">
        <section className="panel">
          <div className="panel-head"><span className="panel-title">Connected services</span></div>
          {(data?.services ?? []).map((item) => (
            <div className="admin-list-row" key={item.key}>
              <span>{item.label}</span>
              <span className="pill green">{item.value}</span>
            </div>
          ))}
          {!data?.services?.length && <p className="admin-empty">No service status recorded.</p>}
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="panel-title">Change admin password</span>
            <KeyRound size={14} />
          </div>
          <form className="admin-password-form" onSubmit={changePassword}>
            <label className="content-field">
              <span>Current password</span>
              <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required />
            </label>
            <label className="content-field">
              <span>New password</span>
              <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={12} required />
            </label>
            <label className="content-field">
              <span>Confirm new password</span>
              <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={12} required />
            </label>
            {passwordError && <div className="content-alert" role="alert"><AlertCircle size={14} /> {passwordError}</div>}
            <button className="btn btn-primary" type="submit" disabled={passwordSaving}>
              <Save size={14} /> {passwordSaving ? 'Changing…' : 'Change password'}
            </button>
          </form>
        </section>
      </div>
    </AdminLayout>
  )
}
