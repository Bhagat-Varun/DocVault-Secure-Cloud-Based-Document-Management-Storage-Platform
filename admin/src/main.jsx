import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles/base.css'
import './styles/app.css'
import './styles/dashboard.css'
import './styles/admin.css'
import './styles/admin-pages.css'
import './styles/content.css'
import './styles/contact.css'
import './styles/motion.css'
import './styles/misc.css'
import './styles/theme.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
