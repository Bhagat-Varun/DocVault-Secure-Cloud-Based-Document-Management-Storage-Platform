import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
    proxy: {
      '/api/content': 'http://localhost:8001',
      '/api/auth': 'http://localhost:8003',
      '/api/contact': 'http://localhost:8003',
      '/api/vaults': 'http://localhost:8003',
      '/api/onboarding': 'http://localhost:8003',
      '/api/dashboard': 'http://localhost:8003',
      '/api/security': 'http://localhost:8003',
      '/api/notifications': 'http://localhost:8003',
      '/api/documents': 'http://localhost:8004',
      '/api/account': 'http://localhost:8004',
      '/api/shares': 'http://localhost:8004',
      '/api/public': 'http://localhost:8004',
    },
  },
})
