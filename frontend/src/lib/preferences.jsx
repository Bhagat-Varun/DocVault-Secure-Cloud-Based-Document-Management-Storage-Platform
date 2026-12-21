import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'docvault-display-preferences'
const DEFAULTS = { compact: false, thumbs: true, motion: false }
const PreferencesContext = createContext(null)

function readOptions() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}
    return {
      compact: typeof saved.compact === 'boolean' ? saved.compact : DEFAULTS.compact,
      thumbs: typeof saved.thumbs === 'boolean' ? saved.thumbs : DEFAULTS.thumbs,
      motion: typeof saved.motion === 'boolean' ? saved.motion : DEFAULTS.motion,
    }
  } catch (error) {
    return { ...DEFAULTS }
  }
}

export function PreferencesProvider({ children }) {
  const [options, setOptions] = useState(readOptions)

  // Reflect the choices on the document root so CSS can apply them everywhere
  // (document rows, thumbnails, animations) without touching individual pages.
  useEffect(() => {
    const root = document.documentElement
    root.dataset.compact = String(options.compact)
    root.dataset.thumbs = String(options.thumbs)
    root.dataset.reducedMotion = String(options.motion)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(options))
    } catch (error) {
      /* Persistence is best-effort. */
    }
  }, [options])

  const toggle = (key) => setOptions((current) => ({ ...current, [key]: !current[key] }))

  const value = useMemo(() => ({ options, setOptions, toggle }), [options])

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function usePreferences() {
  const value = useContext(PreferencesContext)
  if (!value) throw new Error('usePreferences must be used inside PreferencesProvider')
  return value
}
