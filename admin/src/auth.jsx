import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { adminApi, getAdminToken, setAdminToken } from './lib/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null)
  const [loading, setLoading] = useState(Boolean(getAdminToken()))
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!getAdminToken()) {
      setAdmin(null)
      setLoading(false)
      return null
    }
    setLoading(true)
    try {
      const profile = await adminApi.me()
      setAdmin(profile)
      setError('')
      return profile
    } catch (err) {
      setAdmin(null)
      setError(err.message)
      setAdminToken('')
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const expired = () => {
      setAdmin(null)
      setError('Your admin session expired. Sign in again.')
    }
    window.addEventListener('docvault:admin-session-expired', expired)
    return () => window.removeEventListener('docvault:admin-session-expired', expired)
  }, [refresh])

  const login = useCallback(async (email, password) => {
    setLoading(true)
    setError('')
    try {
      const result = await adminApi.login(email, password)
      setAdminToken(result.access_token)
      setAdmin(result.admin)
      return result.admin
    } catch (err) {
      setError(err.message)
      throw err
    } finally {
      setLoading(false)
    }
  }, [])

  const logout = useCallback(async () => {
    try {
      await adminApi.logout()
    } catch {
      // The token may already be gone; clear local state regardless.
    }
    setAdminToken('')
    setAdmin(null)
  }, [])

  const hasPermission = useCallback(
    (permission) =>
      Boolean(admin?.is_super_admin || admin?.permissions?.includes(permission)),
    [admin],
  )

  const value = useMemo(
    () => ({ admin, loading, error, login, logout, refresh, hasPermission }),
    [admin, loading, error, login, logout, refresh, hasPermission],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
