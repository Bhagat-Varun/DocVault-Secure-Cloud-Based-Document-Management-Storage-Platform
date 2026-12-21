import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, Download, RefreshCw } from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatBytes, formatCount, formatINR, formatNumber, initials, relativeTime } from '../lib/format'
import { useUI } from '../ui'

const TB = 1024 ** 4
const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const HOURS = ['0', '2', '4', '6', '8', '10', '12', '14', '16', '18', '20', '22']
const AVATAR_TONES = ['dark', 'brown', 'green', 'slate']

function formatTb(bytes) {
  return `${(bytes / TB).toFixed(1)} TB`
}

function formatTbAxis(value) {
  return value >= 10 ? value.toFixed(0) : value.toFixed(1)
}

function niceCeiling(value) {
  if (value <= 0) return 0
  const magnitude = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / magnitude) * magnitude
}

function deltaLabel(delta) {
  if (delta === null || delta === undefined) return null
  const sign = delta >= 0 ? '+' : ''
  return `${sign}${delta.toFixed(1)}%`
}

export default function Admin() {
  const { notify } = useUI()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await adminApi.getPlatformOverview())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  function exportReport() {
    if (!data) return
    const rows = [
      ['DocVault platform overview', new Date().toISOString()],
      [],
      ['Metric', 'Value'],
      ['Users', data.kpis.total_users],
      ['Active users (30 days)', data.kpis.active_users],
      ['New users this month', data.kpis.users_this_month],
      ['Documents stored', data.kpis.documents],
      ['Documents this month', data.kpis.documents_this_month],
      ['OCR success rate', data.kpis.ocr_success_rate ?? ''],
      ['OCR scanned', data.kpis.ocr_scanned],
      ['Monthly revenue', data.kpis.monthly_revenue],
      ['Paid workspaces', data.kpis.paid_workspaces],
      ['Storage used bytes', data.storage_used_bytes],
      ['Storage capacity bytes', data.storage_capacity_bytes],
      [],
      ['Top storage user', 'Email', 'Used bytes', 'Limit bytes', 'Documents'],
      ...data.top_storage_users.map((user) => [
        user.name,
        user.email,
        user.used_bytes,
        user.limit_bytes,
        user.document_count,
      ]),
      [],
      ['Plan', 'Workspaces', 'Monthly price', 'Monthly revenue', 'Share %'],
      ...data.plans.map((plan) => [
        plan.name,
        plan.workspaces,
        plan.monthly_price,
        plan.monthly_revenue,
        plan.share_pct,
      ]),
      [],
      ['User needing attention', 'Email', 'Plan', 'Reason', 'Next action'],
      ...data.attention_users.map((user) => [
        user.name,
        user.email,
        user.plan,
        user.reason,
        user.action,
      ]),
    ]
    const csv = rows
      .map((row) =>
        row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','),
      )
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `docvault-overview-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    notify('Overview report exported')
  }

  async function runAttentionAction(user) {
    if (user.action === 'Suspend') {
      if (!window.confirm(`Suspend ${user.name}? They will not be able to sign in.`)) return
      try {
        await adminApi.setUserStatus(user.id, 'suspended')
        notify(`${user.name} suspended`)
        load()
      } catch (err) {
        notify(err.message)
      }
      return
    }
    navigate(`/admin/users?q=${encodeURIComponent(user.email)}`)
  }

  const subtitle = 'Live totals read from MySQL across users, documents, storage, billing and health.'

  if (!data) {
    return (
      <AdminLayout title="Overview" subtitle={subtitle}>
        <section className="panel">
          {loading ? (
            <p className="panel-empty">Reading the platform database…</p>
          ) : (
            <div className="content-alert">
              <AlertCircle size={14} /> {error || 'The overview could not be loaded.'}
            </div>
          )}
          {!loading && (
            <button className="btn btn-white" onClick={load}>
              <RefreshCw size={13} /> Retry
            </button>
          )}
        </section>
      </AdminLayout>
    )
  }

  const {
    kpis,
    storage_history: storageHistory,
    top_storage_users: topStorageUsers,
    heatmap,
    health,
    attention_users: attentionUsers,
    plans,
  } = data
  const storageTotals = storageHistory.map((point) => point.documents_bytes + point.ocr_bytes)
  const topStorageMax = Math.max(0, ...topStorageUsers.map((user) => user.used_bytes))
  const storageUsedPct = data.storage_capacity_bytes
    ? (data.storage_used_bytes / data.storage_capacity_bytes) * 100
    : 0
  const topTb = niceCeiling(Math.max(0, ...storageTotals) / TB)
  const axisTicks = [topTb, (topTb * 2) / 3, topTb / 3, 0]
  const heatCells = new Map(heatmap.map((cell) => [`${cell.weekday}-${cell.slot}`, cell.level]))
  const activeDelta = deltaLabel(kpis.active_users_delta_pct)

  return (
    <AdminLayout
      title="Overview"
      subtitle={subtitle}
      actions={
        <>
          <button className="btn btn-white" onClick={load} disabled={loading}>
            <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button className="btn btn-white" onClick={exportReport}>
            <Download size={14} /> Export report
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/admin/users')}>
            Manage users
          </button>
        </>
      }
    >
      {error && (
        <div className="content-alert">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      <div className="stat-grid admin-stats">
        <div className="stat-card">
          <div className="stat-label">USERS</div>
          <div className="stat-value">{formatCount(kpis.total_users)}</div>
          <div className="stat-foot">
            {activeDelta ? (
              <>
                <span className="up">{activeDelta}</span> active in the last 30 days
              </>
            ) : (
              `${formatCount(kpis.active_users)} active in the last 30 days`
            )}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">USED STORAGE</div>
          <div className="stat-value">{formatTb(data.storage_used_bytes)}</div>
          <div className="stat-foot">
            {storageUsedPct.toFixed(1)}% of {formatTb(data.storage_capacity_bytes)} provisioned
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">THIS MONTH USERS</div>
          <div className="stat-value">{formatCount(kpis.users_this_month)}</div>
          <div className="stat-foot">New accounts this month</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">OCR SUCCESS RATE</div>
          <div className="stat-value">
            {kpis.ocr_success_rate === null ? '—' : `${kpis.ocr_success_rate.toFixed(1)}%`}
          </div>
          <div className="stat-foot">
            {kpis.ocr_scanned
              ? `${formatCount(kpis.ocr_scanned)} documents scanned`
              : 'No OCR runs recorded yet'}
          </div>
        </div>
      </div>

      <div className="admin-grid">
        <section className="panel chart-panel">
          <div className="panel-head">
            <span className="panel-title">Storage used (TB)</span>
            <button className="link-accent" onClick={() => navigate('/admin/billing')}>By plan</button>
          </div>
          {storageHistory.length ? (
            <>
              <div className="bar-chart">
                <div className="y-axis">
                  {axisTicks.map((tick) => (
                    <span key={tick}>{formatTbAxis(tick)}</span>
                  ))}
                </div>
                <div className="bars">
                  {storageHistory.map((point) => {
                    const total = point.documents_bytes + point.ocr_bytes
                    const height = topTb ? (total / TB / topTb) * 100 : 0
                    return (
                      <div className="bar-col" key={point.month}>
                        <div className="bar-stack" style={{ height: `${height}%` }}>
                          <span
                            className="bar-dark"
                            style={{ height: total ? `${(point.documents_bytes / total) * 100}%` : '0%' }}
                          />
                          <span
                            className="bar-orange"
                            style={{ height: total ? `${(point.ocr_bytes / total) * 100}%` : '0%' }}
                          />
                        </div>
                        <span className="bar-label">{point.label}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
              <div className="chart-legend">
                <span><i className="legend-sq dark" /> Documents</span>
                <span><i className="legend-sq orange" /> OCR derivatives</span>
                <em>
                  Now {formatTb(data.storage_used_bytes)} of {formatTb(data.storage_capacity_bytes)} provisioned
                </em>
              </div>
            </>
          ) : (
            <>
              <p className="panel-empty">No monthly storage history recorded yet.</p>
              <div className="chart-legend">
                <em>
                  Now {formatTb(data.storage_used_bytes)} of {formatTb(data.storage_capacity_bytes)} provisioned
                </em>
              </div>
            </>
          )}
          <div className="overview-storage-users">
            <div className="overview-subhead">
              <strong>Highest storage users</strong>
              <button className="link-accent" onClick={() => navigate('/admin/storage')}>Storage</button>
            </div>
            {topStorageUsers.length ? (
              topStorageUsers.map((user, index) => (
                <button
                  type="button"
                  className="overview-storage-row"
                  key={user.id}
                  onClick={() => navigate(`/admin/users?q=${encodeURIComponent(user.email)}`)}
                >
                  <span className={`avatar small ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>{initials(user.name)}</span>
                  <span className="overview-storage-copy">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                    <span className="overview-storage-bar">
                      <i style={{ width: `${topStorageMax ? (user.used_bytes / topStorageMax) * 100 : 0}%` }} />
                    </span>
                  </span>
                  <span className="overview-storage-value">
                    <strong>{formatBytes(user.used_bytes)}</strong>
                    <small>{formatBytes(user.limit_bytes)} limit</small>
                  </span>
                </button>
              ))
            ) : (
              <p className="panel-empty">No user storage is recorded yet.</p>
            )}
          </div>
        </section>

        <section className="panel heat-panel">
          <div className="panel-head">
            <span className="panel-title">Upload activity by hour (IST)</span>
          </div>
          {heatmap.length ? (
            <>
              <div className="heatmap">
                {WEEKDAYS.map((day, weekday) => (
                  <div className="heat-row" key={day}>
                    <span className="heat-day">{day}</span>
                    {HOURS.map((hour, slot) => (
                      <span
                        key={hour}
                        className={`heat-cell h${heatCells.get(`${weekday}-${slot}`) ?? 0}`}
                      />
                    ))}
                  </div>
                ))}
                <div className="heat-axis">
                  <span />
                  {HOURS.map((hour) => (
                    <span key={hour}>{hour}</span>
                  ))}
                </div>
              </div>
              <div className="heat-legend">
                <span>LESS</span>
                {[0, 1, 2, 3].map((level) => <i key={level} className={`heat-cell h${level}`} />)}
                <span>MORE{data.heatmap_peak ? ` · ${data.heatmap_peak}` : ''}</span>
              </div>
            </>
          ) : (
            <p className="panel-empty">No upload activity recorded in the last seven days.</p>
          )}
        </section>

        <section className="panel health-panel">
          <div className="panel-head">
            <span className="panel-title">System health</span>
            <button className="link-accent" onClick={() => navigate('/admin/system-health')}>Open health</button>
          </div>
          {health.length ? (
            health.map((row) => (
              <div className="health-row" key={row.label}>
                <span className={`dot ${row.tone}`} />
                <span className="health-label">{row.label}</span>
                <span className="health-value">{row.value}</span>
              </div>
            ))
          ) : (
            <p className="panel-empty">No health probes have reported yet.</p>
          )}
        </section>
      </div>

      <div className="admin-bottom">
        <section className="panel admin-users">
          <div className="panel-head">
            <span className="panel-title">Users needing attention</span>
            <button className="link-accent" onClick={() => navigate('/admin/users')}>Open user management</button>
          </div>
          {attentionUsers.length ? (
            <div className="admin-users-table">
              <div className="admin-users-head">
                <span>USER</span>
                <span>PLAN</span>
                <span>STORAGE</span>
                <span>DOCS</span>
                <span>LAST ACTIVE</span>
                <span />
              </div>
              {attentionUsers.map((user, index) => (
                <div className="admin-user-row" key={user.id}>
                  <div className="admin-user-id">
                    <span className={`avatar small ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                      {user.initials}
                    </span>
                    <div>
                      <strong>{user.name}</strong>
                      <small>{user.email}</small>
                    </div>
                  </div>
                  <span><span className={`plan-chip ${user.plan.toLowerCase()}`}>{user.plan}</span></span>
                  <span className="wrap-text">
                    {user.storage_limit_bytes
                      ? `${formatBytes(user.storage_used_bytes)} / ${formatBytes(user.storage_limit_bytes)}`
                      : '—'}
                  </span>
                  <span>{formatCount(user.document_count)}</span>
                  <span className={`wrap-text ${user.action === 'Suspend' ? 'red-text' : ''}`}>
                    {relativeTime(user.last_active_at)}
                    {'\n'}
                    {user.reason}
                  </span>
                  <button className="link-accent" onClick={() => runAttentionAction(user)}>
                    {user.action}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="panel-empty">No accounts need attention right now.</p>
          )}
        </section>

        <section className="panel admin-plans">
          <div className="panel-head">
            <span className="panel-title">Plans</span>
            <button className="link-accent" onClick={() => navigate('/admin/content?tab=plans')}>Edit plans</button>
          </div>
          {plans.length ? (
            plans.map((plan) => (
              <div className="admin-plan-row" key={plan.key}>
                <div className="plan-row-copy">
                  <strong>{plan.name}</strong>
                  <small>
                    {formatNumber(plan.workspaces)} workspaces
                    {plan.monthly_price ? ` · ₹${formatNumber(plan.monthly_price)}/mo` : ' · free'}
                  </small>
                </div>
                <div className="plan-bar">
                  <span
                    className={plan.monthly_price ? 'orange' : ''}
                    style={{ width: `${Math.max(plan.share_pct, plan.workspaces ? 2 : 0)}%` }}
                  />
                </div>
                <span className="plan-revenue">{formatINR(plan.monthly_revenue)}</span>
              </div>
            ))
          ) : (
            <p className="panel-empty">No plans configured yet.</p>
          )}
        </section>
      </div>
    </AdminLayout>
  )
}
