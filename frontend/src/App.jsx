import { useEffect } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { UIProvider, useUI } from './ui'
import { SessionProvider } from './lib/session'
import { GuestOnly, RequireAuth } from './components/RouteGuards'
import SearchModal from './components/SearchModal'
import ShareLinkModal from './components/ShareLinkModal'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Signup from './pages/Signup'
import VerifyEmail from './pages/VerifyEmail'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Onboarding from './pages/Onboarding'
import SystemStates from './pages/SystemStates'
import Dashboard from './pages/Dashboard'
import Documents from './pages/Documents'
import Categories from './pages/Categories'
import SearchResults from './pages/SearchResults'
import DocumentEditorPage from './pages/DocumentEditorPage'
import UploadReview from './pages/UploadReview'
import DocumentDetail from './pages/DocumentDetail'
import ExpiryTracker from './pages/ExpiryTracker'
import SharedLinks from './pages/SharedLinks'
import Versions from './pages/Versions'
import Trash from './pages/Trash'
import PublicShare from './pages/PublicShare'
import Notifications from './pages/Notifications'
import Team from './pages/Team'
import Security from './pages/Security'
import ChangePassword from './pages/ChangePassword'
import Billing from './pages/Billing'
import SettingsProfile from './pages/SettingsProfile'
import SettingsAccount from './pages/SettingsAccount'
import SettingsStorage from './pages/SettingsStorage'
import SettingsIntegrations from './pages/SettingsIntegrations'
import SettingsApiKeys from './pages/SettingsApiKeys'
import SettingsAppearance from './pages/SettingsAppearance'
import SettingsLanguage from './pages/SettingsLanguage'
import SettingsData from './pages/SettingsData'
import ContentPage from './pages/ContentPage'
import Toast from './components/Toast'

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function GlobalOverlays() {
  const { searchOpen, closeSearch, shareDoc, closeShare, toast, notify } = useUI()
  return (
    <>
      {searchOpen && <SearchModal onClose={closeSearch} />}
      {shareDoc && (
        <ShareLinkModal
          doc={shareDoc}
          share={null}
          onClose={closeShare}
          notify={notify}
          onSaved={() => notify('Share link saved')}
        />
      )}
      {toast && <Toast message={toast.message} />}
    </>
  )
}

export default function App() {
  return (
    <UIProvider>
      <SessionProvider>
      <ScrollTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
        <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/onboarding" element={<RequireAuth><Onboarding /></RequireAuth>} />
        <Route path="/states" element={<SystemStates />} />
        <Route path="/app" element={<RequireAuth><Outlet /></RequireAuth>}>
        <Route index element={<Navigate to="/app/dashboard" replace />} />
        <Route path="/app/dashboard" element={<Dashboard />} />
        <Route path="/app/documents" element={<Documents />} />
        <Route path="/app/categories" element={<Categories />} />
        <Route path="/app/search" element={<SearchResults />} />
        <Route path="/app/documents/:publicId/edit" element={<DocumentEditorPage />} />
        <Route path="/app/documents/identity" element={<Documents category="Identity" />} />
        <Route path="/app/documents/education" element={<Documents category="Education" />} />
        <Route path="/app/documents/finance" element={<Documents category="Finance" />} />
        <Route path="/app/documents/property" element={<Documents category="Property" />} />
        <Route path="/app/documents/medical" element={<Documents category="Medical" />} />
        <Route path="/app/documents/vehicle" element={<Documents category="Vehicle" />} />
        <Route path="/app/documents/:publicId" element={<DocumentDetail />} />
        <Route path="/app/upload" element={<UploadReview />} />
        <Route path="/app/expiry" element={<ExpiryTracker />} />
        <Route path="/app/shared" element={<SharedLinks />} />
        <Route path="/app/versions" element={<Versions />} />
        <Route path="/app/trash" element={<Trash />} />
        <Route path="/app/notifications" element={<Notifications />} />
        <Route path="/app/team" element={<Team />} />
        <Route path="/app/security" element={<Security />} />
        <Route path="/app/settings/security/password" element={<ChangePassword />} />
        <Route path="/app/settings/profile" element={<SettingsProfile />} />
        <Route path="/app/settings/account" element={<SettingsAccount />} />
        <Route path="/app/settings/billing" element={<Billing />} />
        <Route path="/app/settings/storage" element={<SettingsStorage />} />
        <Route path="/app/settings/integrations" element={<SettingsIntegrations />} />
        <Route path="/app/settings/developers" element={<SettingsApiKeys />} />
        <Route path="/app/settings/appearance" element={<SettingsAppearance />} />
        <Route path="/app/settings/language" element={<SettingsLanguage />} />
        <Route path="/app/settings/privacy" element={<SettingsData />} />
        </Route>
        <Route path="/pages/:slug" element={<ContentPage />} />
        <Route path="/s/:token" element={<PublicShare />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <GlobalOverlays />
      </SessionProvider>
    </UIProvider>
  )
}
