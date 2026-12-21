import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, RefreshCw, Search } from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatBytes, formatCount, formatDate, formatINR } from '../lib/format'

const STATUS_TONES = { paid: 'green', open: 'amber', failed: 'red', draft: 'gray', void: 'gray' }

function deltaLabel(delta) {
  if (delta === null || delta === undefined) return null
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% MoM`
}

export default function AdminBilling() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await adminApi.getBilling())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const plans = (data?.plans ?? []).filter((plan) =>
    plan.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const collected = data?.monthly_revenue ?? 0
  const outstanding = data?.outstanding_amount ?? 0
  const total = collected + outstanding

  return (
    <AdminLayout
      title="Plans & Billing"
      subtitle="Live subscription tiers, invoices, renewals and payment collection from MySQL."
      actions={
        <button className="btn btn-white" onClick={load} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      {error && <div className="content-alert"><AlertCircle size={14} /> {error}</div>}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">MONTHLY REVENUE</div>
          <div className="stat-value">{formatINR(data?.monthly_revenue ?? 0)}</div>
          <div className="stat-foot">{deltaLabel(data?.revenue_delta_pct) ?? 'Paid invoices this month'}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">PAID WORKSPACES</div>
          <div className="stat-value">{formatCount(data?.paid_workspaces ?? 0)}</div>
          <div className="stat-foot">Plus, Team, Enterprise</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">RENEWALS DUE</div>
          <div className="stat-value">{formatCount(data?.renewals_due ?? 0)}</div>
          <div className="stat-foot">Next 7 days</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">PAYMENT FAILURES</div>
          <div className="stat-value">{formatCount(data?.payment_failures ?? 0)}</div>
          <div className="stat-foot">Failed invoices</div>
        </div>
      </div>

      <section className="panel admin-table-panel">
        <div className="admin-toolbar">
          <label className="admin-search">
            <Search size={13} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search plans…" />
          </label>
          <span className="admin-session">LIVE BILLING DATA</span>
        </div>
        <div className="admin-table">
          <div className="admin-table-head admin-plans-cols">
            <span>PLAN</span>
            <span>WORKSPACES</span>
            <span>PRICE / MONTH</span>
            <span>STORAGE</span>
            <span>MEMBERS</span>
            <span>REVENUE</span>
          </div>
          {plans.map((plan) => (
            <div className="admin-table-row admin-plans-cols" key={plan.key}>
              <strong>{plan.name}</strong>
              <span>{formatCount(plan.workspaces)}</span>
              <span>{plan.monthly_price ? formatINR(plan.monthly_price) : 'Custom'}</span>
              <span>{formatBytes(plan.storage_bytes)}</span>
              <span>{plan.max_members ?? 'Unlimited'}</span>
              <span>{formatINR(plan.monthly_revenue)}</span>
            </div>
          ))}
          {!plans.length && !loading && <p className="admin-empty">No plans match this search.</p>}
          {!plans.length && loading && <p className="admin-empty">Reading billing data…</p>}
        </div>
      </section>

      <div className="admin-split">
        <section className="panel">
          <div className="panel-head"><span className="panel-title">Recent invoices</span></div>
          {(data?.invoices ?? []).map((invoice) => (
            <div className="admin-list-row" key={invoice.id}>
              <span>
                {invoice.invoice_number} · {invoice.customer}
                <small className="access-email">{formatDate(invoice.billing_date)}</small>
              </span>
              <span className="admin-invoice-end">
                {formatINR(invoice.amount)} <span className={`pill ${STATUS_TONES[invoice.status] ?? 'gray'}`}>{invoice.status}</span>
              </span>
            </div>
          ))}
          {!(data?.invoices ?? []).length && <p className="admin-empty">No invoices recorded.</p>}
        </section>

        <section className="panel admin-bar-panel">
          <div className="panel-head"><span className="panel-title">Payment collection</span></div>
          <div className="admin-bars">
            <div className="admin-bar-row">
              <div className="admin-bar-head">
                <strong>Collected this month</strong>
                <span>{formatINR(collected)}</span>
              </div>
              <div className="progress"><span className="accent-fill" style={{ width: `${total ? (collected / total) * 100 : 0}%` }} /></div>
            </div>
            <div className="admin-bar-row">
              <div className="admin-bar-head">
                <strong>Outstanding</strong>
                <span>{formatINR(outstanding)}</span>
              </div>
              <div className="progress"><span className="accent-fill" style={{ width: `${total ? (outstanding / total) * 100 : 0}%` }} /></div>
            </div>
          </div>
        </section>
      </div>
    </AdminLayout>
  )
}
