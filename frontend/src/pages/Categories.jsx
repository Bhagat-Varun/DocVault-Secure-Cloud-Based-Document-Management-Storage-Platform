import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  FolderOpen,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import FileTypeIcon from '../components/FileTypeIcon'
import { useUI } from '../ui'
import { documentsApi, formatFileSize } from '../lib/documentsApi'

/**
 * Folder-style category manager. Education is the one default folder every
 * vault starts with; every other folder is private to the account that created
 * it. Each folder expands to show the documents filed inside it.
 */
export default function Categories() {
  const navigate = useNavigate()
  const { notify, globalQuery } = useUI()
  const [search, setSearch] = useState('')
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openSlug, setOpenSlug] = useState('')
  const [documents, setDocuments] = useState({})
  const [loadingFolder, setLoadingFolder] = useState('')
  const [modal, setModal] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [confirming, setConfirming] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const rows = await documentsApi.categories()
      setCategories(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setCategories([])
      setError(err.message || 'Could not load your categories.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // The global palette filters this page's folder list with its own data.
  useEffect(() => {
    const timer = setTimeout(() => setSearch((globalQuery || '').trim()), 300)
    return () => clearTimeout(timer)
  }, [globalQuery])

  const visibleCategories = useMemo(() => {
    const term = search.toLowerCase()
    if (!term) return categories
    return categories.filter(
      (category) =>
        (category.name || '').toLowerCase().includes(term) ||
        (category.slug || '').toLowerCase().includes(term),
    )
  }, [categories, search])

  function matchesSearch(name) {
    return !search || (name || '').toLowerCase().includes(search.toLowerCase())
  }

  async function toggleFolder(category) {
    if (openSlug === category.slug) {
      setOpenSlug('')
      return
    }
    setOpenSlug(category.slug)
    if (documents[category.slug]) return
    setLoadingFolder(category.slug)
    try {
      const data = await documentsApi.list({ category: category.slug, limit: 12 })
      setDocuments((current) => ({ ...current, [category.slug]: data.documents || [] }))
    } catch (err) {
      notify(err.message || 'Could not open that folder.')
    } finally {
      setLoadingFolder('')
    }
  }

  function openForm(mode, category = null) {
    setModal({ mode, category })
    setName(mode === 'rename' ? category.name : '')
    setFormError('')
  }

  async function submit(event) {
    event.preventDefault()
    const label = name.trim()
    if (!label) return
    setBusy(true)
    setFormError('')
    try {
      if (modal.mode === 'rename') {
        await documentsApi.updateCategory(modal.category.id, label)
        notify(`Category renamed to “${label}”`)
      } else {
        await documentsApi.createCategory(label)
        notify(`Category “${label}” created`)
      }
      setModal(null)
      window.dispatchEvent(new Event('docvault:nav-changed'))
      await load()
    } catch (err) {
      setFormError(err.message || 'Could not save that category.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(category) {
    setBusy(true)
    try {
      await documentsApi.deleteCategory(category.id)
      setConfirming(null)
      setDocuments((current) => {
        const next = { ...current }
        delete next[category.slug]
        return next
      })
      if (openSlug === category.slug) setOpenSlug('')
      window.dispatchEvent(new Event('docvault:nav-changed'))
      notify(`Category “${category.name}” deleted — its documents are now unfiled`)
      await load()
    } catch (err) {
      notify(err.message || 'Could not delete that category.')
    } finally {
      setBusy(false)
    }
  }

  const totalFiled = categories.reduce((sum, item) => sum + (item.document_count || 0), 0)
  const customCount = categories.filter((item) => item.is_custom).length

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="crumbs">Documents</div>
          <h1 className="page-title">Categories</h1>
          <p className="page-sub">
            {loading
              ? 'Loading folders…'
              : `${categories.length} folders · ${totalFiled} filed document${totalFiled === 1 ? '' : 's'} · ${customCount} custom`}
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => openForm('create')}>
            <FolderPlus size={14} /> New category
          </button>
        </div>
      </div>

      {error && (
        <div className="docs-error">
          {error}
          <button className="btn btn-white btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {!error && loading && (
        <section className="panel docs-panel">
          <div className="docs-loading">Loading categories…</div>
        </section>
      )}

      {!error && !loading && (
        <div className="category-grid">
          {visibleCategories.map((category) => {
            const open = openSlug === category.slug
            const rows = documents[category.slug]
            return (
              <section className={`panel folder-card ${open ? 'open' : ''}`} key={category.id}>
                <button
                  type="button"
                  className="folder-card-head"
                  onClick={() => toggleFolder(category)}
                  aria-expanded={open}
                >
                  <span className="folder-icon">
                    <FolderOpen size={19} />
                  </span>
                  <span className="folder-card-copy">
                    <strong>{category.name}</strong>
                    <small>
                      {category.document_count || 0} document
                      {category.document_count === 1 ? '' : 's'}
                      {category.is_custom ? ' · your category' : ' · default category'}
                    </small>
                  </span>
                  <ChevronDown size={15} className={`folder-chevron ${open ? 'open' : ''}`} />
                </button>

                {open && (
                  <div className="category-folder-docs">
                    {loadingFolder === category.slug && (
                      <p className="category-empty">
                        <Loader2 size={13} className="spin" /> Opening folder…
                      </p>
                    )}
                    {loadingFolder !== category.slug && rows && rows.length === 0 && (
                      <p className="category-empty">No documents filed here yet.</p>
                    )}
                    {loadingFolder !== category.slug &&
                      rows &&
                      rows.length > 0 &&
                      rows.every((doc) => !matchesSearch(doc.name)) && (
                        <p className="category-empty">No documents match this search.</p>
                      )}
                    {loadingFolder !== category.slug &&
                      rows &&
                      rows.filter((doc) => matchesSearch(doc.name)).map((doc) => (
                        <button
                          className="category-doc"
                          key={doc.public_id}
                          onClick={() => navigate(`/app/documents/${doc.public_id}`)}
                        >
                          <FileTypeIcon doc={doc} size={14} />
                          <span>
                            <strong>{doc.name}</strong>
                            <small>{formatFileSize(doc.file_size_bytes)}</small>
                          </span>
                        </button>
                      ))}
                  </div>
                )}

                <div className="folder-card-foot">
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => navigate(`/app/documents?category=${category.slug}`)}
                  >
                    Open folder <ArrowRight size={12} />
                  </button>
                  <span className="category-foot-actions">
                    {category.is_custom && (
                      <>
                        <button
                          className="icon-btn bare"
                          onClick={() => openForm('rename', category)}
                          aria-label={`Rename ${category.name}`}
                          title="Rename category"
                        >
                          <Pencil size={13} />
                        </button>
                        {confirming === category.id ? (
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
                            className="icon-btn bare"
                            onClick={() => setConfirming(category.id)}
                            aria-label={`Delete ${category.name}`}
                            title="Delete category"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </>
                    )}
                    {!category.is_custom && <span className="category-built-in">Default</span>}
                  </span>
                </div>
              </section>
            )
          })}
        </div>
      )}

      {!error && !loading && search && visibleCategories.length === 0 && (
        <section className="panel docs-empty">
          <span className="docs-empty-icon">
            <FolderOpen size={22} />
          </span>
          <h2>No results found</h2>
          <p>No categories match “{search}”. Try a different folder name.</p>
          <button className="btn btn-white btn-sm" onClick={() => setGlobalQuery('')}>
            Clear search
          </button>
        </section>
      )}

      {!error && !loading && !search && categories.length === 0 && (
        <section className="panel docs-empty">
          <span className="docs-empty-icon">
            <FolderOpen size={22} />
          </span>
          <h2>No categories yet</h2>          <p>
            Education is the default folder for every vault. Create your own folders to file
            everything else your way.
          </p>
        </section>
      )}

      {modal && (
        <div className="modal-overlay" onMouseDown={() => !busy && setModal(null)}>
          <form
            className="category-form-card fade-up"
            onSubmit={submit}
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-form-title"
          >
            <div className="share-head">
              <span className="doc-avatar">
                {modal.mode === 'rename' ? <Pencil size={17} /> : <FolderPlus size={17} />}
              </span>
              <div className="share-title">
                <h2 className="serif" id="category-form-title">
                  {modal.mode === 'rename' ? `Rename “${modal.category.name}”` : 'New category'}
                </h2>
                <p>
                  {modal.mode === 'rename'
                    ? 'The folder keeps every document filed inside it.'
                    : 'Only you can see categories you create.'}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn bare close-btn"
                onClick={() => setModal(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            {formError && (
              <div className="upload-error" role="alert">
                <AlertCircle size={15} /> {formError}
              </div>
            )}

            <label className="field">
              <span>Category name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Tax records"
                maxLength={100}
                autoFocus
                required
              />
            </label>

            <div className="share-foot">
              <span className="muted category-note">
                Deleting a folder keeps its documents — they become unfiled.
              </span>
              <div className="category-form-actions">
                <button type="button" className="btn btn-white" onClick={() => setModal(null)} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
                  {busy ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
                  {modal.mode === 'rename' ? 'Save name' : 'Create category'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  )
}
