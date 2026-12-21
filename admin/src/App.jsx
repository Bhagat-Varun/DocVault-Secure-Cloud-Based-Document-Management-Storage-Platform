import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { UIProvider, useUI } from './ui'
import { ThemeProvider } from './lib/theme'
import Toast from './components/Toast'
import Admin from './pages/Admin'
import AdminLogin from './pages/AdminLogin'
import AdminAcceptInvite from './pages/AdminAcceptInvite'
import AdminContent from './pages/AdminContent'
import AdminUsers from './pages/AdminUsers'
import AdminContact from './pages/AdminContact'
import AdminStorage from './pages/AdminStorage'
import AdminSystemHealth from './pages/AdminSystemHealth'
import AdminBilling from './pages/AdminBilling'
import AdminAudit from './pages/AdminAudit'
import AdminAccess from './pages/AdminAccess'
import AdminSettings from './pages/AdminSettings'

const ROUTE_PERMISSIONS = {
  '/admin': 'overview.view',
  '/admin/content': 'content.manage',
  '/admin/users': 'users.manage',
  '/admin/contact': 'contact.manage',
  '/admin/storage': 'storage.manage',
  '/admin/system-health': 'system.operate',
  '/admin/billing': 'billing.manage',
  '/admin/audit': 'audit.view',
  '/admin/access': 'access.manage',
  '/admin/settings': 'settings.manage',
}

function RequireAuth({ children }) {
  const { admin, loading } = useAuth()
  const location = useLocation()
  if (loading) {
    return (
      <main className="admin-login">
        <section className="admin-login-card">
          <p className="panel-empty">Checking your admin session…</p>
        </section>
      </main>
    )
  }
  if (!admin) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />
  }
  return children
}

function RequirePermission({ permission, children }) {
  const { hasPermission } = useAuth()
  if (!hasPermission(permission)) {
    const firstAllowed = Object.entries(ROUTE_PERMISSIONS).find(([, key]) =>
      hasPermission(key),
    )
    return <Navigate to={firstAllowed?.[0] || '/admin/login'} replace />
  }
  return children
}

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function GlobalToast() {
  const { toast } = useUI()
  return toast ? <Toast message={toast.message} /> : null
}

function Protected({ permission, children }) {
  return (
    <RequireAuth>
      <RequirePermission permission={permission}>{children}</RequirePermission>
    </RequireAuth>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <UIProvider>
        <AuthProvider>
          <ScrollTop />
          <Routes>
            <Route path="/" element={<Navigate to="/admin" replace />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/accept-invite" element={<AdminAcceptInvite />} />
            <Route path="/admin" element={<Protected permission="overview.view"><Admin /></Protected>} />
            <Route path="/admin/content" element={<Protected permission="content.manage"><AdminContent /></Protected>} />
            <Route path="/admin/users" element={<Protected permission="users.manage"><AdminUsers /></Protected>} />
            <Route path="/admin/contact" element={<Protected permission="contact.manage"><AdminContact /></Protected>} />
            <Route path="/admin/storage" element={<Protected permission="storage.manage"><AdminStorage /></Protected>} />
            <Route path="/admin/system-health" element={<Protected permission="system.operate"><AdminSystemHealth /></Protected>} />
            <Route path="/admin/billing" element={<Protected permission="billing.manage"><AdminBilling /></Protected>} />
            <Route path="/admin/audit" element={<Protected permission="audit.view"><AdminAudit /></Protected>} />
            <Route path="/admin/access" element={<Protected permission="access.manage"><AdminAccess /></Protected>} />
            <Route path="/admin/settings" element={<Protected permission="settings.manage"><AdminSettings /></Protected>} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
          <GlobalToast />
        </AuthProvider>
      </UIProvider>
    </ThemeProvider>
  )
}
