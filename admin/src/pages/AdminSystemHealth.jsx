import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatCount } from '../lib/format'

const POLL_MS = 20_000

const TONES = {
  operational: 'green',
  degraded: 'amber',
  down: 'red',
  maintenance: 'amber',
}

const ICONS = {
  operational: CheckCircle2,
  degraded: AlertTriangle,
  maintenance: AlertTriangle,
  down: XCircle,
}

function statusLabel(status) {
  return (status || 'unknown').replace(/^./, (char) => char.toUpperCase())
}

function Skeleton({ width = 70 }) {
  return <span className="health-skeleton" style={{ width }} aria-hidden="true" />
}

export default function AdminSystemHealth() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [now, setNow] = useState(Date.now())

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await adminApi.getSystemHealth())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Poll while visible; a hidden tab does no work and refetches on return.
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    const timer = setInterval(refreshIfVisible, POLL_MS)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [load])

  // Keeps "Last checked: X seconds ago" live between polls.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const services = (data?.services ?? []).filter((service) =>
    [service.name, service.key]
      .filter(Boolean)
      .some((value) => value.toLowerCase().includes(search.trim().toLowerCase())),
  )

  const overall = data?.overall_status ?? (error ? 'down' : 'unknown')
  const BannerIcon = ICONS[overall] ?? AlertCircle
  const checkedAt = data?.checked_at
    ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(data.checked_at) ? data.checked_at : `${data.checked_at}Z`).getTime()
    : null
  const secondsAgo = checkedAt ? Math.max(0, Math.floor((now - checkedAt) / 1000)) : null
  const thresholds = data?.thresholds
  const firstLoad = loading && !data

  return (
    <AdminLayout
      title="System Health"
      subtitle="Live service availability, queue depth, latency and background job status."
      actions={
        <button className="btn btn-white" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'health-spin' : ''} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      <div className={`health-banner health-banner--${TONES[overall] ?? 'gray'}`} role="status" aria-live="polite">
        <BannerIcon size={18} />
        <span className="health-banner-text">
          <strong>Overall status: {statusLabel(overall)}</strong>
          <span>
            {thresholds
              ? `Based on ${services.length} live checks · under ${thresholds.operational_max_ms} ms Operational · ${thresholds.degraded_max_ms} ms Degraded · timeout Down`
              : 'Checking live services…'}
          </span>
        </span>
      </div>

      {error && <div className="content-alert"><AlertCircle size={14} /> {error}</div>}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">SERVICE AVAILABILITY</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : data?.availability != null ? `${data.availability}%` : '—'}</div>
          <div className="stat-foot">Across registered probes</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">AVERAGE LATENCY</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : data?.average_latency_ms != null ? `${data.average_latency_ms} ms` : '—'}</div>
          <div className="stat-foot">Latest probe results</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">QUEUED JOBS</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : formatCount(data?.queued_jobs ?? 0)}</div>
          <div className="stat-foot">Background processing</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">FAILED JOBS</div>
          <div className="stat-value">{firstLoad ? <Skeleton /> : formatCount(data?.failed_jobs ?? 0)}</div>
          <div className="stat-foot">{data?.failed_jobs ? 'Needs attention' : 'No failures recorded'}</div>
        </div>
      </div>

      <section className="panel admin-table-panel">
        <div className="admin-toolbar">
          <label className="admin-search">
            <Search size={13} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search services…" />
          </label>
          <span className="admin-session">
            Last checked: {secondsAgo == null ? '—' : secondsAgo < 2 ? 'just now' : `${secondsAgo} seconds ago`}
          </span>
        </div>
        <div className="admin-table">
          <div className="admin-table-head admin-health-cols">
            <span>SERVICE</span>
            <span>KEY</span>
            <span>AVAILABILITY</span>
            <span>LATENCY</span>
            <span>STATUS</span>
          </div>
          {firstLoad
            ? [0, 1, 2, 3, 4].map((index) => (
                <div className="admin-table-row admin-health-cols" key={index}>
                  <Skeleton width={110} />
                  <Skeleton width={90} />
                  <Skeleton width={44} />
                  <Skeleton width={52} />
                  <Skeleton width={62} />
                </div>
              ))
            : services.map((service) => (
                <div className="admin-table-row admin-health-cols" key={service.key}>
                  <div className="health-service">
                    <strong>{service.name}</strong>
                    {service.detail && <small>{service.detail}</small>}
                  </div>
                  <span className="mono">{service.key}</span>
                  <span>{service.uptime_percent != null ? `${service.uptime_percent}%` : '—'}</span>
                  <span>{service.latency_ms != null ? `${service.latency_ms} ms` : '—'}</span>
                  <span>
                    <span className={`pill ${TONES[service.status] ?? 'gray'}`}>
                      {(() => {
                        const StatusIcon = ICONS[service.status] ?? AlertCircle
                        return <StatusIcon size={11} aria-hidden="true" />
                      })()}
                      {statusLabel(service.status)}
                    </span>
                  </span>
                </div>
              ))}
          {!services.length && !firstLoad && <p className="admin-empty">No services match this search.</p>}
        </div>
      </section>

      <section className="panel admin-bar-panel">
        <div className="panel-head"><span className="panel-title">Background queues</span></div>
        <div className="admin-bars">
          {(data?.queues ?? []).map((queue) => (
            <div className="admin-bar-row" key={queue.key}>
              <div className="admin-bar-head">
                <strong>{queue.name}</strong>
                <span>{formatCount(queue.queued)} queued · {formatCount(queue.failed)} failed</span>
              </div>
              <div className="progress"><span className="accent-fill" style={{ width: `${Math.min(100, queue.utilization)}%` }} /></div>
            </div>
          ))}
          {!firstLoad && !(data?.queues ?? []).length && <p className="admin-empty">No background queues are reporting yet.</p>}
        </div>
      </section>
    </AdminLayout>
  )
}
