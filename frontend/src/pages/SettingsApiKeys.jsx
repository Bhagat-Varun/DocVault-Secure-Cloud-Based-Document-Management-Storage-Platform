import { AlertTriangle } from 'lucide-react'
import SettingsLayout from '../components/SettingsLayout'

const keys = [
  { name: 'Local development', key: 'dv_live_••••••••7K2P', created: '28 Oct 2026', used: 'Today', status: 'Active' },
  { name: 'Automation test', key: 'dv_test_••••••••9M4A', created: '14 Oct 2026', used: '21 Oct 2026', status: 'Active' },
]

const webhooks = [
  { url: 'https://api.example.com/docvault/events', events: 'Events: document.uploaded, document.shared', status: 'Enabled' },
  { url: 'https://hooks.example.com/vault', events: 'Events: document.expiring', status: 'Paused' },
]

export default function SettingsApiKeys() {
  return (
    <SettingsLayout
      title="Developer Settings"
      subtitle="Use API keys to access DocVault programmatically and webhooks to receive event updates."
      crumb="API KEYS & WEBHOOKS"
    >
      <div className="settings-alert">
        <AlertTriangle size={14} />
        <span>
          <strong>Keep your credentials private.</strong> API keys grant access to your vault. Never share them in
          public repositories or client-side code.
        </span>
      </div>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">API keys <span className="integration-upcoming">UPCOMING</span></span>
          <button className="btn btn-primary btn-sm" disabled>
            Coming soon
          </button>
        </div>
        <div className="settings-table">
          <div className="settings-table-head api-keys-grid">
            <span>NAME</span>
            <span>KEY</span>
            <span>CREATED</span>
            <span>LAST USED</span>
            <span>STATUS</span>
            <span />
          </div>
          {keys.map((k) => (
            <div className="settings-table-row api-keys-grid" key={k.name}>
              <strong>{k.name}</strong>
              <span className="mono">{k.key}</span>
              <span>{k.created}</span>
              <span>{k.used}</span>
              <span><span className="pill green">{k.status}</span></span>
              <button className="link-accent" disabled>Coming soon</button>
            </div>
          ))}
        </div>
        <p className="settings-note">Secret values are shown only once when a key is created.</p>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Webhooks <span className="integration-upcoming">UPCOMING</span></span>
          <button className="btn btn-primary btn-sm" disabled>
            Coming soon
          </button>
        </div>
        {webhooks.map((w) => (
          <div className="settings-row" key={w.url}>
            <div>
              <strong className="mono webhook-url">{w.url}</strong>
              <p>{w.events}</p>
            </div>
            <div className="settings-row-actions">
              <span className={`pill ${w.status === 'Enabled' ? 'green' : 'gray'}`}>{w.status}</span>
              <button className="btn btn-white btn-sm" disabled>Coming soon</button>
            </div>
          </div>
        ))}
        <div className="settings-action-bar">
          <span>Webhooks retry failed deliveries for up to 24 hours.</span>
          <button className="btn btn-white btn-sm" disabled>Coming soon</button>
        </div>
      </section>
    </SettingsLayout>
  )
}
