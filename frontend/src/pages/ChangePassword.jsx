import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { KeyRound, Eye, EyeOff, ArrowRight, ShieldCheck, Check, LogIn } from 'lucide-react'
import Logo from '../components/Logo'
import { useUI } from '../ui'
import { authApi, PASSWORD_RULES, passwordMeetsPolicy } from '../lib/authApi'

export default function ChangePassword() {
  const navigate = useNavigate()
  const { notify } = useUI()
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(true)
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    let alive = true
    authApi
      .me()
      .then((profile) => alive && setUser(profile))
      .catch(() => alive && setUser(null))
      .finally(() => alive && setChecking(false))
    return () => {
      alive = false
    }
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!current) {
      setError('Enter your current password.')
      return
    }
    if (!passwordMeetsPolicy(password)) {
      setError('Your new password does not meet every requirement yet.')
      return
    }
    if (password !== confirm) {
      setError('The new passwords do not match.')
      return
    }

    setBusy(true)
    try {
      const result = await authApi.changePassword({ current_password: current, new_password: password })
      setDone(true)
      notify(result.message)
      setCurrent('')
      setPassword('')
      setConfirm('')
    } catch (err) {
      setError(err.message || 'We could not change your password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="reset-page">
      <header className="reset-top">
        <Logo />
        <span className="reset-breadcrumb">ACCOUNT SECURITY <em>/</em> PASSWORD</span>
      </header>

      <main className="reset-main">
        <form className="reset-panel" onSubmit={submit} noValidate>
          <span className="auth-icon"><KeyRound size={18} strokeWidth={1.6} /></span>
          <span className="eyebrow reset-eyebrow">SIGNED-IN CHANGE</span>
          <h1 className="serif">Change your password</h1>
          <p className="add-sub">
            {user
              ? `Signed in as ${user.email}. Your other devices will be signed out after the change.`
              : 'Confirm your current password, then choose a new one.'}
          </p>

          {!checking && !user && (
            <div className="auth-alert" role="alert">
              You need to be signed in to change your password.
            </div>
          )}

          {error && (
            <div className="auth-alert" role="alert">
              {error}
            </div>
          )}

          <label className="auth-field">
            <span className="eyebrow">Current password</span>
            <input
              type={show ? 'text' : 'password'}
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              autoComplete="current-password"
              disabled={!user}
            />
          </label>

          <label className="auth-field">
            <span className="eyebrow">New password</span>
            <span className="password-wrap">
              <input
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                disabled={!user}
              />
              <button
                type="button"
                className="eye-btn"
                onClick={() => setShow((value) => !value)}
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </span>
          </label>

          <label className="auth-field">
            <span className="eyebrow">Confirm new password</span>
            <input
              type={show ? 'text' : 'password'}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              disabled={!user}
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

          {user ? (
            <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
              {busy ? 'Updating…' : 'Change password'} <ArrowRight size={15} />
            </button>
          ) : (
            !checking && (
              <Link to="/login" className="btn btn-primary auth-submit">
                Sign in <LogIn size={15} />
              </Link>
            )
          )}

          {done && (
            <div className="auth-success">
              <Check size={14} />
              <div>
                <strong>Password changed</strong>
                <p>Other devices were signed out. This session stays active.</p>
              </div>
            </div>
          )}

          <Link to="/app/security" className="reset-back"><span aria-hidden="true">‹</span> Back to security</Link>
        </form>

        <aside className="reset-aside">
          <strong>Pick something new.</strong>
          <p>Reusing an old password is rejected by the server, not just the form.</p>
        </aside>
      </main>

      <footer className="reset-foot">
        <span><ShieldCheck size={13} /> ENCRYPTED CONNECTION</span>
        <span>PASSWORDS ARE NEVER LOGGED</span>
      </footer>
    </div>
  )
}
