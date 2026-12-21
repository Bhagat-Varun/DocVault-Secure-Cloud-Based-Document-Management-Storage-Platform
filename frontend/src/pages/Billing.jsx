import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import SettingsLayout from '../components/SettingsLayout'
import { useUI } from '../ui'
import { dashboardApi } from '../lib/authApi'

function usageSize(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return '0 KB'
}

const plans = [
  {
    name: 'Free',
    price: '₹0',
    sub: '/month',
    features: ['30 GB storage', '200 OCR pages a month', '10 active share links', 'Expiry reminders by email'],
    cta: 'Your plan',
    kind: 'current',
  },
  {
    name: 'Plus',
    price: '₹199',
    sub: '/month',
    features: ['100 GB storage', 'Unlimited OCR', 'Password and view-limit links', 'Redaction and e-sign'],
    cta: 'Upgrade to Plus',
    kind: 'accent',
    upcoming: true,
  },
  {
    name: 'Team',
    price: '₹799',
    sub: '/month · 5 seats',
    features: ['1 TB shared storage', 'Roles and approvals', 'Audit log export', 'API keys and webhooks'],
    cta: 'Start 14-day trial',
    kind: 'dark',
    upcoming: true,
  },
]

export default function Billing() {
  const { notify } = useUI()
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    let active = true
    function load() {
      dashboardApi
        .summary()
        .then((data) => {
          if (active) setSummary(data)
        })
        .catch(() => {})
    }
    load()
    window.addEventListener('docvault:shares-changed', load)
    return () => {
      active = false
      window.removeEventListener('docvault:shares-changed', load)
    }
  }, [])

  const storageUsed = summary?.storage_used_bytes || 0
  const storageLimit = summary?.storage_limit_bytes || 0
  const storagePercent = storageLimit > 0 ? Math.min(100, Math.round((storageUsed / storageLimit) * 100)) : 0
  const shares = summary?.active_share_links || 0
  const ocrMonth = summary?.ocr_documents_this_month || 0
  const ocrTotal = summary?.ocr_documents_total || 0

  return (
    <SettingsLayout
      title="Billing & Plan"
      subtitle="You are on the Free plan. Upgrade when you need more space or a team."
      crumb="BILLING & PLAN"
    >
      <section className="panel usage-panel">
        <div className="usage-col">
          <span className="eyebrow">STORAGE</span>
          <div className="usage-value">
            {summary ? usageSize(storageUsed) : '—'} <small>of {summary ? usageSize(storageLimit) : '—'}</small>
          </div>
          <div className="progress"><span style={{ width: `${storagePercent}%` }} /></div>
          <div className="usage-foot">{summary ? `${summary.documents_total} documents` : 'Loading usage…'}</div>
        </div>
        <div className="usage-col">
          <span className="eyebrow">SHARED LINKS</span>
          <div className="usage-value">{summary ? shares : '—'} <small>of 10 active</small></div>
          <div className="progress"><span style={{ width: `${Math.min(100, shares * 10)}%` }} /></div>
          <div className="usage-foot">Plan limit</div>
        </div>
        <div className="usage-col">
          <span className="eyebrow">OCR DOCUMENTS THIS MONTH <span className="current-badge upcoming">UPCOMING</span></span>
          <div className="usage-value">{summary ? ocrMonth : '—'} <small>processed</small></div>
          <div className="progress"><span className="amber-fill" style={{ width: `${Math.min(100, ocrMonth * 5)}%` }} /></div>
          <div className="usage-foot amber-text">Upcoming · {ocrTotal} processed in total</div>
        </div>
      </section>

      <div className="plan-grid">
        {plans.map((plan) => (
          <article className={`plan-card ${plan.kind}`} key={plan.name}>
            <div className="plan-head">
              <span className="plan-name">{plan.name}</span>
              {plan.kind === 'current' && <span className="current-badge current">CURRENT</span>}
              {plan.upcoming && <span className="current-badge upcoming">UPCOMING</span>}
            </div>
            <div className="plan-price">
              <span className="serif">{plan.price}</span>
              <small>{plan.sub}</small>
            </div>
            <ul>
              {plan.features.map((f) => (
                <li key={f}><Check size={13} /> {f}</li>
              ))}
            </ul>
            <button
              className={`btn ${plan.kind === 'current' ? 'btn-white' : plan.kind === 'accent' ? 'btn-primary' : 'btn-dark'} plan-btn`}
              disabled={Boolean(plan.upcoming)}
              onClick={() =>
                notify(
                  plan.kind === 'current'
                    ? 'You are already on the Free plan'
                    : plan.kind === 'accent'
                      ? 'Checkout for Plus opened'
                      : 'Team trial started',
                )
              }
            >
              {plan.upcoming ? 'Coming soon' : plan.cta}
            </button>
          </article>
        ))}
      </div>
    </SettingsLayout>
  )
}
