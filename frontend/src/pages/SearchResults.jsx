import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  FileText,
  FolderOpen,
  Link2,
  Loader2,
  Search,
  Sparkles,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import { useUI } from '../ui'
import { searchApi } from '../lib/searchApi'

function iconFor(kind) {
  if (kind === 'folder') return FolderOpen
  if (kind === 'team') return Users
  if (kind === 'member') return UserRound
  if (kind === 'link') return Link2
  return FileText
}

/** Full results view opened with Enter from the global search palette. */
export default function SearchResults() {
  const [params] = useSearchParams()
  const initial = params.get('q') || ''
  const { globalQuery, setGlobalQuery } = useUI()
  const [query, setQuery] = useState(initial || globalQuery || '')
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)
  const controller = useRef(null)

  const results = useMemo(
    () => groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.key }))),
    [groups],
  )

  const runSearch = useCallback(async (term) => {
    const id = ++requestId.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setLoading(true)
    setError('')
    try {
      const data = await searchApi.search(term, 20, abort.signal)
      if (id !== requestId.current) return
      setGroups(Array.isArray(data?.groups) ? data.groups : [])
    } catch (err) {
      if (abort.signal.aborted || id !== requestId.current) return
      setGroups([])
      setError(err?.message || 'Search is unavailable right now.')
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const term = query.trim()
    if (!term) {
      ++requestId.current
      controller.current?.abort()
      setGroups([])
      setError('')
      setLoading(false)
      return undefined
    }
    const timer = setTimeout(() => runSearch(term), 300)
    return () => clearTimeout(timer)
  }, [query, runSearch])

  useEffect(() => () => controller.current?.abort(), [])

  function updateQuery(value) {
    setQuery(value)
    setGlobalQuery(value)
  }

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="crumbs"><Link to="/app/dashboard">Dashboard</Link><span className="sep">›</span><span>Search results</span></div>
          <h1 className="page-title">Search results</h1>
          <p className="page-sub">
            {loading ? 'Searching your vault…' : `${results.length} result${results.length === 1 ? '' : 's'} for “${query.trim()}”`}
          </p>
        </div>
      </div>

      <div className="docs-toolbar docs-toolbar-real">
        <label className="docs-search">
          <Search size={14} />
          <input
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder="Search documents, categories, teams…"
            aria-label="Search your vault"
          />
          {query && (
            <button className="docs-search-clear" onClick={() => updateQuery('')} aria-label="Clear search">
              <X size={13} />
            </button>
          )}
        </label>
      </div>

      {!query.trim() && (
        <section className="panel docs-empty">
          <span className="docs-empty-icon"><Sparkles size={22} /></span>
          <h2>Search your vault</h2>
          <p>Type a document name, a category, a team or a file type such as .pdf.</p>
        </section>
      )}

      {error && (
        <div className="docs-error" role="alert">
          {error}
          <button className="btn btn-white btn-sm" onClick={() => runSearch(query.trim())}>Try again</button>
        </div>
      )}

      {loading && (
        <section className="panel docs-panel">
          <div className="docs-loading"><Loader2 size={14} className="spin" /> Searching…</div>
        </section>
      )}

      {!loading && !error && query.trim() && results.length === 0 && (
        <section className="panel docs-empty">
          <span className="docs-empty-icon"><AlertCircle size={22} /></span>
          <h2>No results found</h2>
          <p>Try a different document, category, team or file type.</p>
        </section>
      )}

      {!loading && !error && groups.map((group) => (
        <section className="panel search-results-panel" key={group.key}>
          <div className="panel-head">
            <span className="panel-title">{group.label}</span>
            <span className="muted">{group.items.length} {group.items.length === 1 ? 'result' : 'results'}</span>
          </div>
          {group.items.map((item) => {
            const Icon = iconFor(item.icon)
            return (
              <Link
                key={item.id}
                to={item.url}
                className="search-result"
                onClick={() => setGlobalQuery('')}
              >
                <span className="result-icon"><Icon size={15} /></span>
                <span className="result-body">
                  <span className="result-name">{item.title}</span>
                  {item.subtitle && <span className="result-meta">{item.subtitle}</span>}
                </span>
                {item.badge && <span className="pill">{item.badge}</span>}
              </Link>
            )
          })}
        </section>
      ))}
    </AppShell>
  )
}
