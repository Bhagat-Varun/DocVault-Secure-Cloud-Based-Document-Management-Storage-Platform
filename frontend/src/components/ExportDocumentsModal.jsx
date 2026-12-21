import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, File, FileText, Loader2, Search, X } from 'lucide-react'
import { documentsApi, formatFileSize } from '../lib/documentsApi'

const PAGE_SIZE = 50

function fileIcon(doc) {
  const type = (doc.file_type || '').toLowerCase()
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(type)) return File
  return FileText
}

export default function ExportDocumentsModal({ onClose, notify }) {
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(new Set())
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [progress, setProgress] = useState(0)
  const dialogRef = useRef(null)
  const controllerRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const all = []
      let offset = 0
      let total = Infinity
      while (all.length < total) {
        const page = await documentsApi.list({ limit: PAGE_SIZE, offset })
        const items = page.documents || page.items || []
        total = page.total ?? items.length
        all.push(...items)
        if (!items.length) break
        offset += items.length
        if (all.length >= 2000) break
      }
      setDocs(all)
    } catch (err) {
      setError(err.message || 'Could not load documents.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !exporting) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, exporting])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return docs
    return docs.filter((doc) =>
      [doc.name, doc.original_filename, doc.category]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    )
  }, [docs, search])

  const allSelected = docs.length > 0 && selected.size === docs.length
  const someSelected = selected.size > 0 && selected.size < docs.length

  function toggle(id) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    if (allSelected) setSelected(new Set())
    else setSelected(new Set(docs.map((doc) => doc.public_id)))
  }

  async function download() {
    if (!selected.size || exporting) return
    setExporting(true)
    setExportError('')
    setProgress(0)
    const abortController = new AbortController()
    controllerRef.current = abortController
    try {
      const ids = Array.from(selected)
      const allFlag = selected.size === docs.length && docs.length > 0
      const response = await fetch('/api/documents/export', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'docvault-web' },
        body: JSON.stringify(allFlag ? { all: true } : { ids }),
        signal: abortController.signal,
      })
      if (!response.ok) {
        let message = 'Export failed. Please try again.'
        try {
          const payload = await response.json()
          if (payload?.detail) message = payload.detail
        } catch {
          // ignore
        }
        throw new Error(message)
      }
      const reader = response.body.getReader()
      const chunks = []
      const contentLength = Number(response.headers.get('content-length') || 0)
      let received = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        if (contentLength) setProgress(Math.min(100, Math.round((received / contentLength) * 100)))
      }
      const blob = new Blob(chunks, { type: 'application/zip' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      const disposition = response.headers.get('content-disposition') || ''
      const match = disposition.match(/filename="?([^";]+)"?/i)
      link.download = match ? match[1] : 'documents-export.zip'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      notify('Documents exported')
      onClose()
    } catch (err) {
      if (err.name !== 'AbortError') setExportError(err.message || 'Export failed. Please try again.')
    } finally {
      controllerRef.current = null
      setExporting(false)
    }
  }

  function cancelExport() {
    controllerRef.current?.abort()
  }

  const selectedBytes = docs
    .filter((doc) => selected.has(doc.public_id))
    .reduce((sum, doc) => sum + (doc.file_size_bytes || 0), 0)

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className="share-modal fade-up"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-docs-title"
        ref={dialogRef}
      >
        <div className="share-head">
          <span className="doc-avatar">
            <Download size={18} />
          </span>
          <div className="share-title">
            <h2 id="export-docs-title" className="serif">Export your documents</h2>
            <p>Choose the documents you want to download as a ZIP file.</p>
          </div>
          <button className="icon-btn bare close-btn" onClick={onClose} aria-label="Close" disabled={exporting}>
            <X size={16} />
          </button>
        </div>

        <div className="share-body">
          <label className="select-field">
            <span className="field-label">SEARCH</span>
            <div style={{ position: 'relative', width: '100%' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', pointerEvents: 'none' }} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents…"
                disabled={exporting}
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 32px',
                  border: '1px solid var(--line)',
                  borderRadius: 8,
                  background: 'var(--card)',
                  color: 'var(--ink)',
                  fontSize: 13,
                  outline: 'none',
                }}
              />
            </div>
          </label>

          <label className="settings-row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={allSelected}
              ref={(node) => {
                if (node) node.indeterminate = someSelected
              }}
              onChange={toggleAll}
              disabled={loading || exporting || !docs.length}
              aria-label="Select all documents"
            />
            <span>Select all documents</span>
          </label>

          <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
            {loading ? (
              <div style={{ padding: 16 }}>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="health-skeleton" style={{ width: '100%', height: 28, marginBottom: 8 }} />
                ))}
              </div>
            ) : error ? (
              <div className="content-alert" style={{ margin: 16 }}>
                <span>{error}</span>
                <button className="btn btn-white btn-sm" onClick={load}>Retry</button>
              </div>
            ) : filtered.length === 0 ? (
              <p className="admin-empty" style={{ padding: 16 }}>No documents to export</p>
            ) : (
              filtered.map((doc) => {
                const Icon = fileIcon(doc)
                return (
                  <label key={doc.public_id} className="settings-row" style={{ cursor: 'pointer', margin: 0, padding: '8px 12px' }}>
                    <input
                      type="checkbox"
                      checked={selected.has(doc.public_id)}
                      onChange={() => toggle(doc.public_id)}
                      disabled={exporting}
                    />
                    <Icon size={16} />
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {doc.name}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>{formatFileSize(doc.file_size_bytes)}</span>
                    {doc.category && <span style={{ fontSize: 11, color: 'var(--muted)' }}>{doc.category}</span>}
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {doc.created_at ? new Date(doc.created_at).toLocaleDateString() : ''}
                    </span>
                  </label>
                )
              })
            )}
          </div>

          <p aria-live="polite" style={{ fontSize: 11, color: 'var(--muted)', margin: '8px 0 0' }}>
            {selected.size} selected, {formatFileSize(selectedBytes)}
          </p>

          {exportError && <div className="content-alert">{exportError}</div>}

          {exporting && (
            <div>
              <p style={{ fontSize: 12, margin: '8px 0 4px' }}>Preparing your ZIP...</p>
              <div className="progress" style={{ height: 6 }}>
                <span className="accent-fill" style={{ width: `${progress || 5}%` }} />
              </div>
            </div>
          )}
        </div>

        <div className="share-foot">
          <button className="btn btn-white" onClick={onClose} disabled={exporting}>Cancel</button>
          {exporting && (
            <button className="btn btn-white" onClick={cancelExport}>Cancel export</button>
          )}
          <button className="btn btn-primary" onClick={download} disabled={exporting || selected.size === 0}>
            {exporting ? <Loader2 size={14} className="health-spin" /> : <Download size={14} />}
            {exporting ? 'Preparing your ZIP...' : 'Download ZIP'}
          </button>
        </div>
      </div>
    </div>
  )
}
