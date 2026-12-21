import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ThemeProvider } from './lib/theme'
import { PreferencesProvider } from './lib/preferences'
import { LanguageProvider } from './lib/i18n'
import './styles/base.css'
import './styles/landing.css'
import './styles/landing-sections.css'
import './styles/contact.css'
import './styles/auth.css'
import './styles/auth-flows.css'
import './styles/app.css'
import './styles/dashboard.css'
import './styles/docs.css'
import './styles/upload.css'
import './styles/detail.css'
import './styles/preview.css'
import './styles/expiry.css'
import './styles/shared.css'
import './styles/sharing.css'
import './styles/editor.css'
import './styles/public.css'
import './styles/notifications.css'
import './styles/team.css'
import './styles/security.css'
import './styles/billing.css'
import './styles/settings.css'
import './styles/content.css'
import './styles/onboarding.css'
import './styles/states.css'
import './styles/motion.css'
import './styles/misc.css'
import './styles/theme.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <PreferencesProvider>
        <LanguageProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </LanguageProvider>
      </PreferencesProvider>
    </ThemeProvider>
  </React.StrictMode>,
)
