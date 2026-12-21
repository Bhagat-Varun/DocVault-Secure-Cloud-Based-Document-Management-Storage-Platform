import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  History,
  Search,
  Loader2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  FileText,
  ArrowUpRight,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import VersionHistory from '../components/VersionHistory'
import { versionsApi } from '../lib/versionsApi'
import { formatDate } from '../lib/format'

function formatBytes(bytes) {
  if (!bytes) return '0 KB'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export default function Versions() {
  const [params] = useSearchParams()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(params.get('doc') || '')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const overview = await versionsApi.overview()
      setItems(Array.isArray(overview) ? overview : [])
    } catch (err) {
      setError(err.message || 'Could not load version history.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return items.filter((item) => !term || item.name.toLowerCase().includes(term))
  }, [items, query])

  const totalVersions = items.reduce((sum, item) => sum + item.version_count, 0)

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Versions</h1>
          <p className="page-sub">
            Every upload, replacement and restore is kept as an immutable version. Nothing is overwritten.
          </p>
        </div>
      </div>

      <div className="expiry-stats links-stats">
        <div className="expiry-stat">
          <span className="es-num">{items.length}</span>
          <span>
            <strong>Versioned documents</strong>
            <small>Across your vault</small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num">{totalVersions}</span>
          <span>
            <strong>Stored versions</strong>
            <small>Each recoverable individually</small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num">
            {items.filter((item) => item.version_count > 1).length}
          </span>
          <span>
            <strong>Documents with history</strong>
            <small>More than one version</small>
          </span>
        </div>
      </div>

      <section className="panel links-panel">
        <div className="links-tabs">
          <div className="panel-head version-panel-head">
            <span className="panel-title">
              <History size={14} /> Document history
            </span>
          </div>
          <div className="links-tools">
            <label className="mini-search">
              <Search size={13} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search documents" />
            </label>
          </div>
        </div>

        {loading && (
          <div className="links-empty">
            <Loader2 size={18} className="spin" />
            <strong>Loading version history…</strong>
          </div>
        )}

        {!loading && error && (
          <div className="links-empty">
            <AlertCircle size={18} />
            <strong>{error}</strong>
            <button className="btn btn-white" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!loading && !error && visible.length === 0 && (
          <div className="links-empty">
            <History size={20} />
            <h3 className="serif">{items.length === 0 ? 'No documents yet.' : 'No matching documents.'}</h3>
            <p>
              {items.length === 0
                ? 'Upload a document to start a version history. Every later replacement is kept.'
                : 'Try a different search term.'}
            </p>
          </div>
        )}

        {!loading && !error && visible.length > 0 && (
          <div className="version-doc-list">
            <div className="version-doc-thead">
              <span>DOCUMENT</span>
              <span>VERSIONS</span>
              <span>CURRENT</span>
              <span>SIZE</span>
              <span>UPDATED</span>
              <span />
            </div>
            {visible.map((item) => {
              const open = expanded === item.public_id
              return (
                <div className={`version-doc ${open ? 'open' : ''}`} key={item.public_id}>
                  <button
                    className="version-doc-row"
                    onClick={() => setExpanded(open ? '' : item.public_id)}
                    aria-expanded={open}
                  >
                    <span className="link-doc">
                      <span className="doc-icon">
                        <FileText size={15} strokeWidth={1.7} />
                      </span>
                      <span>
                        <strong>{item.name}</strong>
                        <small>{(item.file_type || 'file').toUpperCase()}</small>
                      </span>
                    </span>
                    <span className="version-count">
                      <strong>{item.version_count}</strong>
                      <small>{item.version_count === 1 ? 'version' : 'versions'}</small>
                    </span>
                    <span className="version-current-tag">v{item.current_version}</span>
                    <span className="muted">{formatBytes(item.current_size)}</span>
                    <span className="muted">{item.latest_at ? formatDate(item.latest_at) : '—'}</span>
                    <span className="version-doc-tools">
                      <Link
                        to={`/app/documents/${item.public_id}`}
                        className="icon-btn bare"
                        title="Open document"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <ArrowUpRight size={14} />
                      </Link>
                      {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </span>
                  </button>
                  {open && (
                    <div className="version-doc-body">
                      <VersionHistory publicId={item.public_id} onChanged={load} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </AppShell>
  )
}
