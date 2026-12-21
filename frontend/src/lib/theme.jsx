import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'docvault-theme'
const ThemeContext = createContext(null)

function readChoice() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved
  } catch (error) {
    /* Fall back to following the device. */
  }
  return 'system'
}

function prefersDark() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function ThemeProvider({ children }) {
  const [choice, setChoice] = useState(readChoice)
  const [systemDark, setSystemDark] = useState(prefersDark)

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event) => setSystemDark(event.matches)
    if (query.addEventListener) query.addEventListener('change', onChange)
    else query.addListener(onChange)
    setSystemDark(query.matches)
    return () => {
      if (query.removeEventListener) query.removeEventListener('change', onChange)
      else query.removeListener(onChange)
    }
  }, [])

  const resolved = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolved
    root.dataset.themeChoice = choice
    root.style.colorScheme = resolved
    try {
      localStorage.setItem(STORAGE_KEY, choice)
    } catch (error) {
      /* Persistence is best-effort. */
    }
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', resolved === 'dark' ? '#101416' : '#F1F2F1')
  }, [choice, resolved])

  const value = useMemo(() => ({ choice, resolved, setChoice }), [choice, resolved])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used inside ThemeProvider')
  return value
}
