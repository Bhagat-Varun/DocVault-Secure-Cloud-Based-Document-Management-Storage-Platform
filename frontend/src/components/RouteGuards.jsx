import { Navigate, useLocation } from 'react-router-dom'
import { useSession } from '../lib/session'

export function SessionLoader() {
  return (
    <div className="session-loading" role="status" aria-live="polite">
      <span className="state-spinner" />
      <span className="sr-only">Loading your account…</span>
    </div>
  )
}

/** Signed-in only. Sends guests to sign in and back afterwards. */
export function RequireAuth({ children }) {
  const { user, loading } = useSession()
  const location = useLocation()

  if (loading) return <SessionLoader />
  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}`, notice: 'Sign in to continue.' }}
      />
    )
  }
  return children
}

/** Guest only. A signed-in visitor never sees login/signup again. */
export function GuestOnly({ children }) {
  const { user, loading } = useSession()

  if (loading) return <SessionLoader />
  if (user) return <Navigate to="/app/dashboard" replace />
  return children
}
