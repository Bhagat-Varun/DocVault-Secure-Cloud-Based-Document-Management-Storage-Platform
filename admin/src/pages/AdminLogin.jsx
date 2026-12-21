import { useEffect, useState } from 'react'
import { AlertCircle, LockKeyhole, ShieldCheck } from 'lucide-react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'

export default function AdminLogin() {
  const { admin, login, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    document.title = 'Admin sign in · DocVault'
  }, [])

  if (admin) {
    return <Navigate to={location.state?.from || '/admin'} replace />
  }

  async function submit(event) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      await login(email.trim(), password)
      navigate(location.state?.from || '/admin', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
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
          <h1>Administrator Sign In</h1>
          <p>Use your DocVault administrator account. Access after sign-in depends on your role.</p>
        </div>

        <form onSubmit={submit} className="admin-login-form">
          <label className="content-field">
            <span>Email address</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              placeholder="admin@docvault.local"
              required
              autoFocus
            />
          </label>
          <label className="content-field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="Your admin password"
              required
            />
          </label>

          {error && (
            <div className="content-alert" role="alert">
              <AlertCircle size={14} /> {error}
            </div>
          )}

          <button className="btn btn-primary admin-login-submit" type="submit" disabled={submitting || loading}>
            <LockKeyhole size={14} />
            {submitting ? 'Signing in…' : 'Sign in to admin'}
          </button>
        </form>

        <p className="admin-login-foot">
          Internal use only · sessions expire automatically · all admin actions are audited
        </p>
      </section>
    </main>
  )
}
