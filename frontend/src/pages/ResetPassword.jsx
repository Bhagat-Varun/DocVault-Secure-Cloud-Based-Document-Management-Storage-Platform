import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Lock, Eye, EyeOff, ArrowRight, ShieldCheck, AlertTriangle, Check } from 'lucide-react'
import Logo from '../components/Logo'
import { useUI } from '../ui'
import { authApi, PASSWORD_RULES, passwordMeetsPolicy } from '../lib/authApi'

export default function ResetPassword() {
  const navigate = useNavigate()
  const location = useLocation()
  const { notify } = useUI()
  const token = new URLSearchParams(location.search).get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!passwordMeetsPolicy(password)) {
      setError('Your password does not meet every requirement yet.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }

    setBusy(true)
    try {
      const result = await authApi.resetPassword({ token, password })
      setDone(true)
      notify(result.message)
      window.setTimeout(() => navigate('/login', { replace: true }), 1200)
    } catch (err) {
      setError(err.message || 'We could not reset your password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="reset-page">
      <header className="reset-top">
        <Logo />
        <span className="reset-breadcrumb">ACCOUNT RECOVERY <em>/</em> SECURE RESET</span>
      </header>

      <main className="reset-main">
        {token ? (
          <form className="reset-panel" onSubmit={submit} noValidate>
            <span className="auth-icon"><Lock size={18} strokeWidth={1.6} /></span>
            <span className="eyebrow reset-eyebrow">FINAL STEP · LINK VERIFIED</span>
            <h1 className="serif">Set a new password</h1>
            <p className="add-sub">
              Create a strong password for your DocVault account. Make sure it’s one you haven’t used before.
            </p>

            {error && (
              <div className="auth-alert" role="alert">
                {error}
              </div>
            )}

            <label className="auth-field">
              <span className="eyebrow">New password</span>
              <span className="password-wrap">
                <input
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter new password"
                  autoComplete="new-password"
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
              <span className="password-wrap">
                <input
                  type={show ? 'text' : 'password'}
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                />
              </span>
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

            <button type="submit" className="btn btn-primary auth-submit" disabled={busy || done}>
              {done ? 'Password updated' : busy ? 'Resetting…' : 'Reset password'} <ArrowRight size={15} />
            </button>

            {done && (
              <div className="auth-success">
                <Check size={14} />
                <div>
                  <strong>Password updated</strong>
                  <p>All other devices were signed out. Taking you to sign in…</p>
                </div>
              </div>
            )}

            <Link to="/login" className="reset-back"><span aria-hidden="true">‹</span> Back to sign in</Link>
          </form>
        ) : (
          <div className="reset-panel">
            <span className="auth-icon"><AlertTriangle size={18} strokeWidth={1.6} /></span>
            <span className="eyebrow reset-eyebrow">LINK REQUIRED</span>
            <h1 className="serif">This link is incomplete</h1>
            <p className="add-sub">
              Reset links are single-use and expire after 30 minutes. Request a fresh one and open it from your
              email.
            </p>
            <Link to="/forgot-password" className="btn btn-primary auth-submit">
              Request a new link <ArrowRight size={15} />
            </Link>
            <Link to="/login" className="reset-back"><span aria-hidden="true">‹</span> Back to sign in</Link>
          </div>
        )}

        <aside className="reset-aside">
          <strong>Keep your account protected.</strong>
          <p>Use a unique password and never share your sign-in details with anyone.</p>
        </aside>
      </main>

      <footer className="reset-foot">
        <span><ShieldCheck size={13} /> ENCRYPTED CONNECTION</span>
        <span>YOUR PASSWORD IS PRIVATE</span>
      </footer>
    </div>
  )
}
