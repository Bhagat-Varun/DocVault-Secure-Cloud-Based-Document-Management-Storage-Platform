import { createContext, useCallback, useContext, useState } from 'react'

const UIContext = createContext(null)

export function UIProvider({ children }) {
  const [toast, setToast] = useState(null)

  const notify = useCallback((message) => {
    setToast({ message, id: Date.now() })
    window.clearTimeout(window.__docvaultAdminToast)
    window.__docvaultAdminToast = window.setTimeout(() => setToast(null), 2600)
  }, [])

  return <UIContext.Provider value={{ toast, notify }}>{children}</UIContext.Provider>
}

export function useUI() {
  return useContext(UIContext)
}
