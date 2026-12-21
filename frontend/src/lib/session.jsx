import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { authApi } from './authApi'

const SessionContext = createContext(null)

export function SessionProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const next = await authApi.me()
      setUser(next)
      return next
    } catch {
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      // The cookie may already be gone; clearing local state is enough.
    }
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, loading, refresh, setUser, signOut }),
    [user, loading, refresh, signOut],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const context = useContext(SessionContext)
  if (!context) throw new Error('useSession must be used inside SessionProvider')
  return context
}

export function firstName(user) {
  if (!user) return 'there'
  return (user.display_name || user.name || '').trim().split(/\s+/)[0] || 'there'
}

export function initials(user) {
  if (!user) return 'DV'
  const source = (user.display_name || user.name || '').trim()
  const parts = source.split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'DV'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
