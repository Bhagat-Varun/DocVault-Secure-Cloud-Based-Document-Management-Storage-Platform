import { useState } from 'react'
import { FolderOpen, Plus, Trash2, X } from 'lucide-react'
import { documentsApi } from '../lib/documentsApi'
import { useUI } from '../ui'

/** Add and remove this account's own document categories. */
export default function CategoryModal({ categories, onClose, onChanged }) {
  const { notify } = useUI()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(null)

  async function add(event) {
    event.preventDefault()
    const label = name.trim()
    if (!label) return
    setBusy(true)
    setError('')
    try {
      await documentsApi.createCategory(label)
      setName('')
      notify(`Category “${label}” added`)
      await onChanged()
    } catch (err) {
      setError(err.message || 'Could not add that category.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(category) {
    setBusy(true)
    setError('')
    try {
      await documentsApi.deleteCategory(category.id)
      setConfirming(null)
      notify(`Category “${category.name}” deleted`)
      await onChanged()
    } catch (err) {
      setError(err.message || 'Could not delete that category.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className="share-modal category-modal fade-up"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-modal-title"
      >
        <div className="share-head">
          <span className="doc-avatar">
            <FolderOpen size={18} />
          </span>
          <div className="share-title">
            <h2 className="serif" id="category-modal-title">
              Categories
            </h2>
            <p>Add your own categories to file documents your way.</p>
          </div>
          <button className="icon-btn bare close-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form className="category-add" onSubmit={add}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Tax records"
            maxLength={100}
            aria-label="New category name"
          />
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !name.trim()}>
            <Plus size={13} /> Add
          </button>
        </form>
        {error && <p className="category-error">{error}</p>}

        <div className="category-list">
          {categories.map((category) => (
            <div className="category-row" key={category.id}>
              <span className="category-name">
                <FolderOpen size={13} />
                {category.name}
              </span>
              {category.is_custom ? (
                confirming === category.id ? (
                  <span className="category-confirm">
                    <button
                      className="revoke-link danger"
                      onClick={() => remove(category)}
                      disabled={busy}
                    >
                      {busy ? 'Deleting…' : 'Delete'}
                    </button>
                    <button
                      className="category-cancel"
                      onClick={() => setConfirming(null)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    className="icon-btn bare category-remove"
                    onClick={() => setConfirming(category.id)}
                    aria-label={`Delete ${category.name}`}
                    title="Delete category"
                  >
                    <Trash2 size={13} />
                  </button>
                )
              ) : (
                <span className="category-built-in">Built-in</span>
              )}
            </div>
          ))}
        </div>

        <div className="share-foot">
          <span className="muted category-note">
            Deleting a category keeps its documents, uncategorised.
          </span>
          <button className="btn btn-white" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
