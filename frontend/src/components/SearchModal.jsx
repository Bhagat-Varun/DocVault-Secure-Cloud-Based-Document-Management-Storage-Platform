import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Search,
  Bookmark,
  Clock,
  Share2,
  FileText,
  Sparkles,
  Star,
  Users,
  Share,
  CalendarClock,
  FolderOpen,
  UserRound,
  Link2,
  AlertCircle,
  Loader2,
  X,
} from 'lucide-react'
import { useUI } from '../ui'
import { searchApi } from '../lib/searchApi'

const saved = [
  { label: 'Expiring in 30 days', icon: Clock },
  { label: 'Identity · all owners', icon: Bookmark },
  { label: 'Shared this month', icon: Share },
  { label: 'Favourites with OCR text', icon: Star },
]

const FACETS = [
  { key: 'type', label: 'Type' },
  { key: 'category', label: 'Category' },
  { key: 'date', label: 'Date' },
  { key: 'tag', label: 'Tag' },
  { key: 'status', label: 'Expiry status' },
  { key: 'owner', label: 'Owner' },
]

const DATE_BUCKETS = ['Last 7 days', 'Last 30 days', 'This year', 'Older', 'Undated']
const STATUS_BUCKETS = ['Valid', 'Expiring', 'Expired', 'None']

function iconFor(kind) {
  if (kind === 'folder') return FolderOpen
  if (kind === 'team') return Users
  if (kind === 'member') return UserRound
  if (kind === 'link') return Link2
  return FileText
}

function typeLabel(item) {
  if (item.file_type) return item.file_type.toUpperCase()
  return {
    document: 'FILE',
    category: 'CATEGORY',
    team: 'TEAM',
    member: 'MEMBER',
    shared_link: 'LINK',
    page: 'PAGE',
  }[item.type] || 'OTHER'
}

function dateBucket(value) {
  if (!value) return 'Undated'
  const time = Date.parse(`${value}T00:00:00`)
  if (Number.isNaN(time)) return 'Undated'
  const days = Math.floor((Date.now() - time) / 86_400_000)
  if (days <= 7) return 'Last 7 days'
  if (days <= 30) return 'Last 30 days'
  if (days <= 365) return 'This year'
  return 'Older'
}

function facetValues(item, key) {
  if (key === 'type') return [typeLabel(item)]
  if (key === 'category') return [item.category || 'Unfiled']
  if (key === 'date') return [dateBucket(item.date)]
  if (key === 'tag') return item.tags || []
  if (key === 'status') {
    return [item.status ? item.status.charAt(0).toUpperCase() + item.status.slice(1) : 'None']
  }
  if (key === 'owner') return [item.owner || 'Unknown']
  return []
}

export default function SearchModal({ onClose }) {
  const { globalQuery, setGlobalQuery, openShare, notify } = useUI()
  const [query, setQuery] = useState(globalQuery || '')
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(0)
  const [navigated, setNavigated] = useState(false)
  const [activeChip, setActiveChip] = useState('')
  const [facets, setFacets] = useState({})
  const navigate = useNavigate()
  const inputRef = useRef(null)
  const requestId = useRef(0)
  const controller = useRef(null)

  const baseResults = useMemo(
    () => groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.key }))),
    [groups],
  )

  // Each chip narrows the real results using the facet metadata returned by
  // the search endpoint. "All" removes every active facet.
  const visibleGroups = useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) =>
            Object.entries(facets).every(
              ([key, value]) => !value || facetValues(item, key).includes(value),
            ),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [groups, facets],
  )

  const results = useMemo(
    () => visibleGroups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.key }))),
    [visibleGroups],
  )

  const facetOptions = useMemo(() => {
    const options = {}
    FACETS.forEach(({ key }) => {
      const values = new Set()
      baseResults.forEach((item) => facetValues(item, key).forEach((value) => values.add(value)))
      options[key] =
        key === 'date'
          ? DATE_BUCKETS.filter((value) => values.has(value))
          : key === 'status'
            ? STATUS_BUCKETS.filter((value) => values.has(value))
            : [...values].sort((a, b) => a.localeCompare(b))
    })
    return options
  }, [baseResults])

  const hasFacet = Object.values(facets).some(Boolean)

  const runSearch = useCallback(async (term, size = 8) => {
    const id = ++requestId.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setLoading(true)
    setError('')
    try {
      const data = await searchApi.search(term, size, abort.signal)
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
    inputRef.current?.focus()
    return () => controller.current?.abort()
  }, [])

  // Debounce the network request; clear everything for an empty query.
  useEffect(() => {
    const term = query.trim()
    setSelected(0)
    setNavigated(false)
    if (!term) {
      ++requestId.current
      controller.current?.abort()
      setGroups([])
      setError('')
      setLoading(false)
      return undefined
    }
    const timer = setTimeout(() => runSearch(term, 8), 300)
    return () => clearTimeout(timer)
  }, [query, runSearch])

  useEffect(() => {
    if (loading || !results.length) return
    document.querySelector(`[data-search-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected, loading, results.length])

  function updateQuery(value) {
    setQuery(value)
    setGlobalQuery(value)
  }

  function clearQuery() {
    updateQuery('')
    inputRef.current?.focus()
  }

  useEffect(() => {
    setSelected(0)
    setNavigated(false)
  }, [facets])

  function toggleChip(key) {
    if (key === 'all') {
      setFacets({})
      setActiveChip('')
      return
    }
    setActiveChip((current) => (current === key ? '' : key))
  }

  function chooseFacet(key, value) {
    setFacets((current) => ({ ...current, [key]: current[key] === value ? undefined : value }))
  }

  const openResult = useCallback(
    (item) => {
      if (!item?.url) return
      setGlobalQuery('')
      onClose()
      if (item.url.startsWith('http')) window.open(item.url, '_blank', 'noopener')
      else navigate(item.url)
    },
    [navigate, onClose, setGlobalQuery],
  )

  const openFullResults = useCallback(() => {
    const term = query.trim()
    if (!term) return
    setGlobalQuery('')
    onClose()
    navigate(`/app/search?q=${encodeURIComponent(term)}`)
  }, [navigate, onClose, query, setGlobalQuery])

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      // Let buttons/links handle their own Enter (chips, saved searches, etc.).
      const active = document.activeElement
      if (
        e.key === 'Enter' &&
        active &&
        active !== document.body &&
        ['BUTTON', 'A'].includes(active.tagName)
      ) {
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setNavigated(true)
        setSelected((s) => (results.length ? Math.min(s + 1, results.length - 1) : 0))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setNavigated(true)
        setSelected((s) => (results.length ? Math.max(s - 1, 0) : 0))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const item = navigated ? results[selected] : null
        if (item && (e.metaKey || e.ctrlKey)) {
          window.open(item.url, '_blank', 'noopener')
        } else if (item) {
          openResult(item)
        } else {
          openFullResults()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [results, selected, navigated, onClose, openResult, openFullResults])

  const hasQuery = Boolean(query.trim())

  return (
    <div className="modal-overlay search-overlay" onMouseDown={onClose}>
      <div className="search-wrap" onMouseDown={(e) => e.stopPropagation()}>
        <div className="search-modal fade-up">
          <div className="search-input-row">
            <Search size={18} className="muted" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                updateQuery(e.target.value)
                setSelected(0)
              }}
              placeholder="Search documents, OCR text, tags…"
              aria-label="Search your vault"
            />
            {query && (
              <button className="search-clear" onClick={clearQuery} aria-label="Clear search" title="Clear search">
                <X size={15} />
              </button>
            )}
            <kbd>esc</kbd>
          </div>

          <div className="search-filters">
            <button
              className={`chip-filter ${hasFacet ? '' : 'active'}`}
              onClick={() => toggleChip('all')}
            >
              All
            </button>
            {FACETS.map(({ key, label }) => (
              <button
                key={key}
                className={`chip-filter ${activeChip === key || facets[key] ? 'active' : ''}`}
                onClick={() => toggleChip(key)}
              >
                {label}
              </button>
            ))}
            <button className="save-search" onClick={() => notify('Search saved')}>
              <Bookmark size={13} /> Save search
            </button>
          </div>

          {activeChip && (
            <div className="search-facet-row">
              <span className="facet-label">
                {FACETS.find((facet) => facet.key === activeChip)?.label}
              </span>
              {facetOptions[activeChip].length === 0 && (
                <span className="muted">No values available for this search.</span>
              )}
              {facetOptions[activeChip].map((value) => (
                <button
                  key={value}
                  className={`chip-filter ${facets[activeChip] === value ? 'active' : ''}`}
                  onClick={() => chooseFacet(activeChip, value)}
                >
                  {value}
                </button>
              ))}
              {facets[activeChip] && (
                <button className="save-search" onClick={() => chooseFacet(activeChip, facets[activeChip])}>
                  Clear
                </button>
              )}
            </div>
          )}

          <div className="search-scroll scroll-thin">
            {!hasQuery && (
              <div className="search-empty">
                <Sparkles size={20} />
                <strong>Search your vault</strong>
                <span>Try a document name, a category, a team or a file type such as .pdf.</span>
              </div>
            )}

            {loading && (
              <div className="search-loading" role="status">
                <Loader2 size={15} className="spin" /> Searching…
              </div>
            )}

            {!loading && error && (
              <div className="search-error" role="alert">
                <AlertCircle size={15} /> {error}
                <button className="btn btn-white btn-sm" onClick={() => runSearch(query.trim(), 8)}>
                  Try again
                </button>
              </div>
            )}

            {!loading && !error && hasQuery && results.length === 0 && (
              <div className="search-empty">
                <Sparkles size={20} />
                <strong>{baseResults.length ? 'No results match these filters' : 'No results found'}</strong>
                <span>
                  {baseResults.length
                    ? 'Try removing a filter or searching for something else.'
                    : 'Try a different document, category, team or file type.'}
                </span>
                {hasFacet && (
                  <button className="btn btn-white btn-sm" onClick={() => setFacets({})}>
                    Clear filters
                  </button>
                )}
              </div>
            )}

            {!loading &&
              !error &&
              visibleGroups.map((group) => (
                <div key={group.key}>
                  <div className="search-section-label">
                    {group.label.toUpperCase()} <span className="dot-sep">·</span> {group.items.length}{' '}
                    {group.items.length === 1 ? 'MATCH' : 'MATCHES'}
                  </div>
                  {group.items.map((item) => {
                    const index = results.findIndex((result) => result.id === item.id)
                    const Icon = iconFor(item.icon)
                    return (
                      <Link
                        key={item.id}
                        to={item.url}
                        data-search-index={index}
                        className={`search-result ${selected === index ? 'selected' : ''}`}
                        onMouseEnter={() => setSelected(index)}
                        onClick={(event) => {
                          event.preventDefault()
                          openResult(item)
                        }}
                      >
                        <span className="result-icon">
                          <Icon size={15} />
                        </span>
                        <span className="result-body">
                          <span className="result-name">{item.title}</span>
                          {item.subtitle && <span className="result-meta">{item.subtitle}</span>}
                        </span>
                        {item.badge && <span className="pill">{item.badge}</span>}
                      </Link>
                    )
                  })}
                </div>
              ))}

            {!loading && !error && hasQuery && results.length > 0 && (
              <Link
                className="search-action"
                to={`/app/search?q=${encodeURIComponent(query.trim())}`}
                onClick={() => {
                  setGlobalQuery('')
                  onClose()
                }}
              >
                <span className="result-icon">
                  <Search size={15} />
                </span>
                <span className="result-body">
                  <span className="result-name">View all results for “{query.trim()}”</span>
                  <span className="result-meta">Open the full results page</span>
                </span>
                <kbd className="kbd-inline">↵</kbd>
              </Link>
            )}

            <div className="search-section-label actions-label">ACTIONS</div>
            <button
              className="search-action"
              onClick={() => {
                onClose()
                openShare()
              }}
            >
              <span className="result-icon">
                <Share2 size={15} />
              </span>
              <span className="result-body">
                <span className="result-name">Share “Passport — Ananya Malhotra”</span>
                <span className="result-meta">Generate a 10-character access code or restricted link</span>
              </span>
              <kbd className="kbd-inline">⌘ S</kbd>
            </button>

            <div className="search-section-label actions-label">RECENT SEARCHES</div>
            <button className="recent-search" onClick={() => updateQuery('expiry:next30days category:identity')}>
              <Clock size={14} /> expiry:next30days category:identity
            </button>
          </div>

          <div className="search-footer">
            <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
            <span><kbd>Enter</kbd> Open</span>
            <span><kbd>⌘ Enter</kbd> Open in new tab</span>
            <span><kbd>Tab</kbd> Add filter</span>
            <span className="search-footer-note">Searches inside scanned text (OCR) too</span>
          </div>
        </div>

        <aside className="saved-searches">
          <div className="eyebrow">SAVED SEARCHES</div>
          {saved.map(({ label, icon: Icon }) => (
            <button
              key={label}
              onClick={() => {
                if (label.startsWith('Expiring')) navigate('/app/expiry')
                else if (label.startsWith('Identity')) navigate('/app/documents/identity')
                else navigate('/app/shared')
                onClose()
              }}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
          <div className="saved-note">
            <Users size={13} /> Shared team searches appear here too.
          </div>
          <div className="saved-note">
            <CalendarClock size={13} /> Try “expiry:next30days”.
          </div>
        </aside>
      </div>
    </div>
  )
}
