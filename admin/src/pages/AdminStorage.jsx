import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, RefreshCw, Search } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatCount, formatDate, initials, relativeTime } from '../lib/format'

const UNITS = [
  ['TB', 1024 ** 4],
  ['GB', 1024 ** 3],
  ['MB', 1024 ** 2],
  ['KB', 1024],
]

function formatStorage(bytes) {
  if (!bytes) return '0 B'
  const unit = UNITS.find(([, size]) => bytes >= size)
  if (!unit) return `${bytes} B`
  const value = bytes / unit[1]
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${unit[0]}`
}

function usageTone(percent) {
  if (percent >= 90) return 'red'
  if (percent >= 75) return 'amber'
  return 'green'
}

const TONES = { green: 'green', amber: 'amber', red: 'red', plain: 'gray' }
const AVATAR_TONES = ['dark', 'brown', 'green', 'slate']

export default function AdminStorage() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const navigate = useNavigate()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await adminApi.getStorage())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const users = useMemo(() => {
    const query = search.trim().toLowerCase()
    const rows = data?.users ?? []
    if (!query) return rows
    return rows.filter(
      (user) =>
        user.name.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query),
    )
  }, [data?.users, search])

  const breakdown = data?.classes ?? []
  const checks = data?.checks ?? []
  const history = data?.history ?? []
  const largestDocuments = data?.largest_documents ?? []
  const maxHistory = Math.max(0, ...history.map((point) => point.documents_bytes))
  const available = Math.max(0, (data?.capacity_bytes ?? 0) - (data?.used_bytes ?? 0))
  const encryptionCheck = checks.find((check) => check.key === 'encryption-at-rest')

  return (
    <AdminLayout
      title="Storage Management"
      subtitle="Live encrypted storage usage calculated from your users, documents, versions and trash."
      actions={
        <button className="btn btn-white" onClick={load} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      {error && <div className="content-alert"><AlertCircle size={14} /> {error}</div>}

      <div className="stat-grid admin-stats">
        <div className="stat-card">
          <div className="stat-label">USED STORAGE</div>
          <div className="stat-value">{formatStorage(data?.used_bytes)}</div>
          <div className="stat-foot">{data?.used_pct ?? 0}% of allocated quota</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">AVAILABLE CAPACITY</div>
          <div className="stat-value">{formatStorage(available)}</div>
          <div className="stat-foot">{formatStorage(data?.capacity_bytes)} allocated to users</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">DOCUMENTS STORED</div>
          <div className="stat-value">{formatCount(data?.document_count ?? 0)}</div>
          <div className="stat-foot">{formatCount(data?.documents_this_month ?? 0)} uploaded this month</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">STORAGE USERS</div>
          <div className="stat-value">{formatCount(data?.user_count ?? 0)}</div>
          <div className="stat-foot">
            {data?.quota_alert_count
              ? `${formatCount(data.quota_alert_count)} above 90% quota`
              : 'All user quotas healthy'}
          </div>
        </div>
      </div>

      <div className="storage-metric-strip">
        <div>
          <span>TRASH</span>
          <strong>{formatCount(data?.pending_cleanup ?? 0)} docs</strong>
          <small>{formatStorage(data?.pending_cleanup_bytes)} awaiting cleanup</small>
        </div>
        <div>
          <span>VERSION HISTORY</span>
          <strong>
            {formatCount(data?.version_count ?? 0)}{' '}
            {data?.version_count === 1 ? 'version' : 'versions'}
          </strong>
          <small>{formatStorage(data?.version_bytes)} archived</small>
        </div>
        <div>
          <span>AVERAGE DOCUMENT</span>
          <strong>{formatStorage(data?.average_document_bytes)}</strong>
          <small>Across active documents</small>
        </div>
        <div>
          <span>OBJECT BACKEND</span>
          <strong>{data?.backend ?? 'Reading…'}</strong>
          <small>{encryptionCheck?.value ?? 'Checking encryption…'}</small>
        </div>
      </div>

      <div className="admin-split">
        <section className="panel admin-table-panel">
          <div className="panel-head">
            <span className="panel-title">Storage by file type</span>
            <span className="admin-session">{breakdown.length} CATEGORIES</span>
          </div>
          <div className="admin-table">
            <div className="admin-table-head admin-storage-breakdown-cols">
              <span>FILE TYPE</span>
              <span>FILES</span>
              <span>STORED</span>
              <span>SHARE</span>
            </div>
            {breakdown.map((item) => (
              <div className="admin-table-row admin-storage-breakdown-cols" key={item.key}>
                <strong>{item.name}</strong>
                <span>{formatCount(item.count)}</span>
                <span>{formatStorage(item.bytes)}</span>
                <span className="storage-share">
                  <span>{item.share_pct}%</span>
                  <span className="storage-share-track">
                    <i style={{ width: `${Math.min(100, item.share_pct)}%` }} />
                  </span>
                </span>
              </div>
            ))}
            {!breakdown.length && !loading && (
              <p className="admin-empty">No files are stored yet, so there is nothing to break down.</p>
            )}
            {!breakdown.length && loading && <p className="admin-empty">Calculating storage usage…</p>}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="panel-title">Storage health</span>
            <span className={`pill ${data?.checks?.some((check) => check.tone === 'red') ? 'red' : 'green'}`}>
              {data?.checks?.some((check) => check.tone === 'red')
                ? 'ATTENTION'
                : data?.checks?.some((check) => check.tone === 'amber')
                  ? 'WATCH'
                  : 'HEALTHY'}
            </span>
          </div>
          {checks.map((check) => (
            <div className="admin-list-row" key={check.key}>
              <span className="storage-check-label">{check.label}</span>
              <span className={`pill ${TONES[check.tone] ?? 'gray'}`} title={check.value}>
                {check.value}
              </span>
            </div>
          ))}
          {!checks.length && !loading && <p className="admin-empty">No storage health checks recorded.</p>}
        </section>
      </div>

      <div className="admin-split">
        <section className="panel storage-trend-panel">
          <div className="panel-head">
            <span className="panel-title">Storage growth</span>
            <span className="admin-session">LAST 12 MONTHS</span>
          </div>
          {maxHistory ? (
            <div className="storage-trend">
              {history.map((point) => (
                <div className="storage-trend-col" key={point.month}>
                  <span className="storage-trend-value">{formatStorage(point.documents_bytes)}</span>
                  <span className="storage-trend-track">
                    <i style={{ height: `${Math.max(2, (point.documents_bytes / maxHistory) * 100)}%` }} />
                  </span>
                  <small>{point.label}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="admin-empty">No document growth recorded yet. Uploads will build this chart month by month.</p>
          )}
        </section>

        <section className="panel admin-table-panel">
          <div className="panel-head">
            <span className="panel-title">Largest documents</span>
            <span className="admin-session">TOP {largestDocuments.length}</span>
          </div>
          <div className="admin-table">
            <div className="admin-table-head admin-storage-docs-cols">
              <span>DOCUMENT</span>
              <span>OWNER</span>
              <span>SIZE</span>
              <span>UPLOADED</span>
            </div>
            {largestDocuments.map((doc) => (
              <div className="admin-table-row admin-storage-docs-cols" key={doc.public_id}>
                <div className="storage-doc-cell">
                  <strong>{doc.name}</strong>
                  <small>{doc.file_type ? doc.file_type.toUpperCase() : 'FILE'}</small>
                </div>
                <div className="storage-doc-cell">
                  <span>{doc.owner_name}</span>
                  <small>{doc.owner_email}</small>
                </div>
                <span>{formatStorage(doc.size_bytes)}</span>
                <span>{formatDate(doc.created_at)}</span>
              </div>
            ))}
            {!largestDocuments.length && !loading && (
              <p className="admin-empty">No documents have been uploaded yet.</p>
            )}
          </div>
        </section>
      </div>

      <section className="panel admin-table-panel">
        <div className="admin-toolbar">
          <label className="admin-search">
            <Search size={13} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search users by name or email…"
            />
          </label>
          <span className="admin-session">LIVE USER QUOTAS</span>
        </div>
        <div className="admin-table">
          <div className="admin-table-head admin-storage-cols">
            <span>USER</span>
            <span>DOCS</span>
            <span>USED</span>
            <span>QUOTA</span>
            <span>USAGE</span>
          </div>
          {users.map((user, index) => (
            <button
              type="button"
              className="admin-table-row admin-storage-cols storage-user-row"
              key={user.id}
              onClick={() => navigate(`/admin/users?q=${encodeURIComponent(user.email)}`)}
            >
              <span className="admin-user-id">
                <span className={`avatar small ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                  {initials(user.name)}
                </span>
                <div>
                  <strong>{user.name}</strong>
                  <small>{user.email}</small>
                </div>
              </span>
              <span>{formatCount(user.document_count)}</span>
              <span>{formatStorage(user.used_bytes)}</span>
              <span>{formatStorage(user.limit_bytes)}</span>
              <span className="storage-user-usage">
                <span className={`pill ${usageTone(user.used_pct)}`}>{user.used_pct}%</span>
                <small>{user.updated_at ? relativeTime(user.updated_at) : 'No activity'}</small>
              </span>
            </button>
          ))}
          {!users.length && !loading && (
            <p className="admin-empty">
              {search ? 'No users match this search.' : 'No users have storage records yet.'}
            </p>
          )}
          {!users.length && loading && <p className="admin-empty">Reading user storage…</p>}
        </div>
      </section>
    </AdminLayout>
  )
}
