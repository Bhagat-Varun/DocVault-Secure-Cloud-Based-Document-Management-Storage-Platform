import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, X } from 'lucide-react'
import { authApi } from '../lib/authApi'

/** Two-step confirmation for permanent account deletion. */
export default function DeleteAccountDialog({ onClose, onDeleted, notify }) {
  const [stage, setStage] = useState(1)
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [checking, setChecking] = useState(false)
  const dialogRef = useRef(null)
  const inputRef = useRef(null)

  const focusables = useCallback(
    () =>
      [...(dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled])') || [])],
    [],
  )

  useEffect(() => {
    const first = dialogRef.current?.querySelector('[data-autofocus]') || focusables()[0]
    first?.focus()
  }, [stage, focusables])

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!deleting) onClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [deleting, focusables, onClose])

  async function destroy() {
    if (deleting || checking) return
    const value = confirmation.trim()
    if (!value) {
      setError('Enter your password to continue.')
      return
    }
    // Verify once, on click, before sending the DELETE request.
    setChecking(true)
    setError('')
    try {
      const data = await authApi.verifyAccountPassword(value)
      if (!data?.valid) {
        setChecking(false)
        setError('Incorrect password. Check it and try again.')
        return
      }
    } catch (err) {
      setChecking(false)
      setError(err?.message || 'Could not verify your password.')
      return
    }
    setChecking(false)
    setDeleting(true)
    try {
      await onDeleted(value)
    } catch (err) {
      setError(err?.message || 'We could not delete your account. Please try again.')
      setDeleting(false)
    }
  }

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="share-modal fade-up delete-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
        aria-describedby="delete-dialog-message"
      >
        <div className="share-head">
          <span className="doc-avatar">
            <AlertTriangle size={17} />
          </span>
          <div className="share-title">
            <h2 className="serif" id="delete-dialog-title">
              {stage === 1 ? 'Delete account' : 'Delete permanently'}
            </h2>
            <p>{stage === 1 ? 'Confirmation required' : 'This cannot be undone'}</p>
          </div>
          <button
            type="button"
            className="icon-btn bare close-btn"
            onClick={onClose}
            disabled={deleting}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {stage === 1 ? (
          <div className="delete-dialog-body">
            <p id="delete-dialog-message">Are you sure you want to delete your account?</p>
          </div>
        ) : (
          <div className="delete-dialog-body">
            <p id="delete-dialog-message">
              If you delete your account, all your documents and everything related to them will be permanently
              deleted. They will not be stored in the trash or anywhere else.
            </p>
            <label className="field">
              <span>Enter the MASTER PASSWORD you created when you First Set Up your Account/Vault.</span>
              <span className="password-field">
                <input
                  ref={inputRef}
                  data-autofocus
                  type={showPassword ? 'text' : 'password'}
                  value={confirmation}
                  onChange={(event) => {
                    setConfirmation(event.target.value)
                    setError('')
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') destroy()
                  }}
                  disabled={deleting}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="password-eye"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  disabled={deleting}
                >
                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </span>
            </label>
            {checking && <span className="password-check muted">Checking password…</span>}
            {error && (
              <div className="upload-error" role="alert">
                <AlertTriangle size={15} /> {error}
              </div>
            )}
          </div>
        )}

        <div className="share-foot">
          <span className="muted">
            {stage === 1
              ? 'Your data will not be changed until you confirm.'
              : 'Enter your password, then click Delete permanently.'}
          </span>
          <div className="category-form-actions">
            {stage === 1 ? (
              <>
                <button type="button" className="btn btn-white" onClick={onClose} disabled={deleting}>
                  No
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  data-autofocus
                  onClick={() => setStage(2)}
                  disabled={deleting}
                >
                  Yes
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-white" onClick={onClose} disabled={deleting}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={destroy}
                  disabled={deleting || checking || !confirmation.trim()}
                >
                  {deleting ? 'Deleting...' : checking ? 'Checking...' : 'Delete permanently'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
