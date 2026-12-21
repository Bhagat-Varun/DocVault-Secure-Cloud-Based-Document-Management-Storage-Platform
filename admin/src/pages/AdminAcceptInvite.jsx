import { useEffect, useState } from 'react'
import { AlertCircle, ArrowRight, Check, Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { adminApi } from '../lib/api'

const PASSWORD_RULES = [
  { key: 'length', label: 'At least 12 characters', test: (v) => v.length >= 12 },
  { key: 'upper', label: 'One uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { key: 'lower', label: 'One lowercase letter', test: (v) => /[a-z]/.test(v) },
  { key: 'number', label: 'One number', test: (v) => /\d/.test(v) },
  { key: 'symbol', label: 'One special character', test: (v) => /[^A-Za-z0-9]/.test(v) },
]

export default function AdminAcceptInvite() {
  const location = useLocation()
  const token = new URLSearchParams(location.search).get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    document.title = 'Set admin password · DocVault'
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!PASSWORD_RULES.every((rule) => rule.test(password))) {
      setError('The password does not meet all the requirements.')
      return
    }
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await adminApi.acceptInvite({ token, password })
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-login">
      <section className="admin-login-card">
        <div className="admin-login-brand">
          <span className="logo-mark"><span className="logo-ring" /></span>
          <div>
            <strong>DocVault</strong>
            <span>ADMIN CONSOLE</span>
          </div>
        </div>

        <div className="admin-login-heading">
          <span className="admin-login-icon"><ShieldCheck size={20} /></span>
          <h1>Set your admin password</h1>
          <p>Activate your invited administrator account and choose your first password.</p>
        </div>

        {!token ? (
          <div className="content-alert" role="alert">
            <AlertCircle size={14} /> This invitation link is incomplete. Ask an administrator for a new invite.
          </div>
        ) : done ? (
          <>
            <div className="auth-success">
              <Check size={14} />
              <div>
                <strong>Password set</strong>
                <p>Your administrator account is active. You can sign in now.</p>
              </div>
            </div>
            <Link to="/admin/login" className="btn btn-primary admin-login-submit">
              Go to admin sign in <ArrowRight size={15} />
            </Link>
          </>
        ) : (
          <form onSubmit={submit} className="admin-login-form">
            <label className="content-field">
              <span>New password</span>
              <span className="password-wrap">
                <input
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="Create a strong password"
                  required
                  autoFocus
                />
                <button
                  type="button"
                  className="password-eye"
                  onClick={() => setShow((value) => !value)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                >
                  {show ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>
            <label className="content-field">
              <span>Confirm password</span>
              <input
                type={show ? 'text' : 'password'}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter the password"
                required
              />
            </label>

            <div className="password-rules">
              <span className="eyebrow">Password requirements</span>
              <div className="password-rules-grid">
                {PASSWORD_RULES.map((rule) => (
                  <span key={rule.key} className={rule.test(password) ? 'met' : ''}>
                    <i /> {rule.label}
                  </span>
                ))}
              </div>
            </div>

            {error && (
              <div className="content-alert" role="alert">
                <AlertCircle size={14} /> {error}
              </div>
            )}

            <button className="btn btn-primary admin-login-submit" type="submit" disabled={busy}>
              <LockKeyhole size={14} /> {busy ? 'Saving…' : 'Set password and activate'}
            </button>
          </form>
        )}

        <p className="admin-login-foot">
          This link works once · ask an administrator for a new invite if it expires
        </p>
      </section>
    </main>
  )
}
