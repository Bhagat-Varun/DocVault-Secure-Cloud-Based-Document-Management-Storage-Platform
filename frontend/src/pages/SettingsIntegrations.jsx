import SettingsLayout from '../components/SettingsLayout'

const providers = [
  { id: 'drive', short: 'GD', name: 'Google Drive', copy: 'Import files from Drive and select folders to sync.' },
  { id: 'dropbox', short: 'DB', name: 'Dropbox', copy: 'Import files and keep selected folders in sync.' },
  { id: 'onedrive', short: 'OD', name: 'OneDrive', copy: 'Bring work files into your personal vault.' },
  { id: 'box', short: 'BX', name: 'Box', copy: 'Connect your organisation’s Box storage.' },
]

const email = 'aryan.k7m2q@in.docvault.app'

export default function SettingsIntegrations() {
  return (
    <SettingsLayout
      title="Connected Apps"
      subtitle="Import, sync and send documents between DocVault and your favourite tools."
      crumb="INTEGRATIONS"
    >
      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">File storage integrations</span>
          <span className="integration-upcoming">UPCOMING</span>
        </div>
        {providers.map((p) => (
          <div className="integration-row" key={p.id}>
            <span className={`integration-logo ${p.id}`}>{p.short}</span>
            <div>
              <strong>{p.name} <span className="integration-upcoming">UPCOMING</span></strong>
              <small>{p.copy}</small>
            </div>
            <button className="btn btn-white btn-sm" disabled>
              Coming soon
            </button>
          </div>
        ))}
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Email to vault</span>
          <span className="integration-upcoming">UPCOMING</span>
        </div>
        <div className="settings-form">
          <p className="settings-copy">
            Forward an email or attachment to your private DocVault address to save it automatically.
          </p>
          <div className="email-field email-field-lg">
            <span>{email}</span>
            <button disabled aria-label="Copy address">
              Coming soon
            </button>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <strong>Automatically save attachments</strong>
            <p>Only attachments from approved senders are imported.</p>
          </div>
          <button className="switch" disabled aria-label="Toggle automatic attachment saving" />
        </div>
        <div className="settings-action-bar">
          <span>Approved senders are managed from your account security settings.</span>
          <button className="btn btn-white btn-sm" disabled>
            Coming soon
          </button>
        </div>
      </section>
    </SettingsLayout>
  )
}
