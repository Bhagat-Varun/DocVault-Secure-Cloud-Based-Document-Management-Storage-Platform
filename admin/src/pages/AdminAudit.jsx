import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatCount, formatDateTime } from '../lib/format'
import { useUI } from '../ui'

const POLL_MS = 12_000
const PAGE_SIZE = 25

const CATEGORIES = [
  { key: 'all', label: 'All events' },
  { key: 'auth', label: 'Sign-ins' },
  { key: 'admin', label: 'Admin actions' },
  { key: 'document', label: 'Documents' },
  { key: 'billing', label: 'Billing' },
  { key: 'other', label: 'Other' },
]

const TONES = { success: 'green', allowed: 'green', logged: 'green', failed: 'red', denied: 'red', flagged: 'amber', pending: 'amber' }
const ICONS = { success: CheckCircle2, allowed: CheckCircle2, logged: CheckCircle2, failed: XCircle, denied: XCircle, flagged: AlertTriangle, pending: AlertTriangle }

function utcTooltip(value) {
  if (!value) return undefined
  const iso = /[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? undefined : date.toUTCString()
}

function Skeleton({ width = 80 }) {
  return <span className="audit-skeleton" style={{ width }} aria-hidden="true" />
}

export default function AdminAudit() {
  const { notify } = useUI()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [outcome, setOutcome] = useState('')
  const [page, setPage] = useState(1)
  const [exporting, setExporting] = useState(false)
  const [pending, setPending] = useState([])
  const [lastUpdated, setLastUpdated] = useState(null)
  const [now, setNow] = useState(Date.now())

  const filters = { q: query || undefined, category, outcome: outcome || undefined, page, page_size: PAGE_SIZE }

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await adminApi.getAudit(filters))
      setPending([])
      setLastUpdated(Date.now())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [query, category, outcome, page])

  useEffect(() => {
    load()
  }, [load])

  // 300 ms debounce for the existing search box.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== query) {
        setQuery(search.trim())
        setPage(1)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [search, query])

  // Poll for newer IDs only; a hidden tab does no work.
  useEffect(() => {
    let active = true
    const poll = async () => {
      if (!active || document.visibilityState !== 'visible') return
      const latestId = data?.items?.[0]?.id
      if (!latestId) return
      try {
        const result = await adminApi.getAudit({
          q: query || undefined,
          category,
          outcome: outcome || undefined,
          after_id: latestId,
          sort_by: 'occurred_at',
          sort_order: 'desc',
          page: 1,
          page_size: PAGE_SIZE,
        })
        const incoming = result.items ?? []
        if (!incoming.length) return
        const atTop = window.scrollY < 80
        const unfiltered = !query && category === 'all' && !outcome && page === 1
        if (atTop && unfiltered) {
          setData((previous) =>
            previous
              ? {
                  ...previous,
                  items: [...incoming, ...previous.items].slice(0, PAGE_SIZE),
                  total: previous.total + incoming.length,
                }
              : result,
          )
          setLastUpdated(Date.now())
        } else {
          setPending((previous) => {
            const known = new Set(previous.map((item) => item.id))
            return [...incoming.filter((item) => !known.has(item.id)), ...previous]
          })
        }
      } catch {
        // A failed poll is invisible; the next one retries.
      }
    }
    const timer = setInterval(poll, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [data, query, category, outcome, page])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  function applyPending() {
    if (!pending.length) return
    setData((previous) =>
      previous
        ? {
            ...previous,
            items: [...pending, ...previous.items].slice(0, PAGE_SIZE),
            total: previous.total + pending.length,
          }
        : previous,
    )
    setPending([])
    setLastUpdated(Date.now())
  }

  async function exportReport() {
    setExporting(true)
    try {
      const { blob, filename } = await adminApi.exportAudit({
        q: query || undefined,
        category,
        outcome: outcome || undefined,
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename || 'docvault-audit.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      notify('Audit report exported')
    } catch (err) {
      notify(err.message)
    } finally {
      setExporting(false)
    }
  }

  const counts = data?.counts ?? {}
  const items = data?.items ?? []
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.page_size ?? PAGE_SIZE)))
  const firstLoad = loading && !data
  const secondsAgo = lastUpdated ? Math.max(0, Math.floor((now - lastUpdated) / 1000)) : null

  return (
    <AdminLayout
      title="Audit Trail"
      subtitle="Append-only security, administrator and document activity read live from MySQL."
      actions={
        <>
          <button className="btn btn-white" onClick={exportReport} disabled={exporting}>
            <Download size={14} /> {exporting ? 'Exporting…' : 'Export report'}
          </button>
          <button className="btn btn-white" onClick={load} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'audit-spin' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </>
      }
    >
      <p className="audit-updated" role="status" aria-live="polite">
        {pending.length
          ? `${pending.length} new event${pending.length === 1 ? '' : 's'} available`
          : secondsAgo == null
            ? 'Waiting for first update…'
            : secondsAgo < 2
              ? 'Last updated: just now'
              : `Last updated: ${secondsAgo} seconds ago`}
      </p>

      {error && (
        <div className="content-alert">
          <AlertCircle size={14} /> {error}
          <button className="btn btn-white" onClick={load}>Retry</button>
        </div>
      )}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">EVENTS TODAY</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : formatCount(counts.all ?? 0)}</div>
          <div className="stat-foot">All services</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">ADMIN ACTIONS TODAY</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : formatCount(counts.admin ?? 0)}</div>
          <div className="stat-foot">Console activity</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">SIGN-IN EVENTS</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : formatCount(counts.auth ?? 0)}</div>
          <div className="stat-foot">Login audit today</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">FAILED / DENIED · 7 DAYS</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : formatCount(counts.alerts ?? 0)}</div>
          <div className="stat-foot amber-text">Needs review</div>
        </div>
      </div>

      <section className="panel admin-table-panel">
        <div className="admin-toolbar">
          <label className="admin-search">
            <Search size={13} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search actor, email or event…"
            />
          </label>
          <select className="admin-filter-select" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1) }}>
            {CATEGORIES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <select className="admin-filter-select" value={outcome} onChange={(event) => { setOutcome(event.target.value); setPage(1) }}>
            <option value="">All outcomes</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
            <option value="denied">Denied</option>
          </select>
          {pending.length > 0 && (
            <button className="btn btn-white audit-new" onClick={applyPending}>
              {pending.length} new events
            </button>
          )}
        </div>
        <div className="admin-table" role="table" aria-label="Audit events">
          <div className="admin-table-head admin-audit-cols" role="row">
            <span role="columnheader">TIMESTAMP</span>
            <span role="columnheader">ACTOR</span>
            <span role="columnheader">EVENT</span>
            <span role="columnheader">CATEGORY</span>
            <span role="columnheader">OUTCOME</span>
          </div>
          {firstLoad
            ? [0, 1, 2, 3, 4, 5].map((index) => (
                <div className="admin-table-row admin-audit-cols" key={index} role="row">
                  <Skeleton width={92} />
                  <Skeleton width={100} />
                  <Skeleton width={130} />
                  <Skeleton width={54} />
                  <Skeleton width={60} />
                </div>
              ))
            : items.map((event) => {
                const OutcomeIcon = ICONS[event.outcome] ?? AlertCircle
                return (
                  <div className="admin-table-row admin-audit-cols" key={event.id} role="row">
                    <strong title={utcTooltip(event.occurred_at)} role="cell">{formatDateTime(event.occurred_at)}</strong>
                    <span role="cell">
                      {event.actor}
                      {event.actor_email && <small className="access-email">{event.actor_email}</small>}
                    </span>
                    <span role="cell">
                      <span className="mono">{event.action}</span>
                      {event.detail && <small className="audit-detail">{event.detail}</small>}
                    </span>
                    <span role="cell">{event.category}</span>
                    <span role="cell">
                      <span className={`pill ${TONES[event.outcome] ?? 'plain'}`}>
                        <OutcomeIcon size={11} aria-hidden="true" /> {event.outcome}
                      </span>
                    </span>
                  </div>
                )
              })}
          {!items.length && !firstLoad && <p className="admin-empty">No audit events found</p>}
        </div>
        <div className="admin-toolbar admin-pagination">
          <span>{formatCount(data?.total ?? 0)} events · page {page} of {totalPages}</span>
          <div>
            <button className="btn btn-white" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn btn-white" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </section>
    </AdminLayout>
  )
}
