import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import SettingsLayout from '../components/SettingsLayout'
import DeleteAccountDialog from '../components/DeleteAccountDialog'
import ExportDocumentsModal from '../components/ExportDocumentsModal'
import { useUI } from '../ui'
import { useSession } from '../lib/session'
import { authApi, securityApi } from '../lib/authApi'

export default function SettingsData() {
  const { notify } = useUI()
  const navigate = useNavigate()
  const { setUser } = useSession()
  const [exporting, setExporting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [exportDocsOpen, setExportDocsOpen] = useState(false)

  async function exportCsv() {
    if (exporting) return
    setExporting(true)
    try {
      const { blob, filename } = await securityApi.exportAudit()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      notify('Audit history exported')
    } catch (err) {
      notify(err?.message || 'Could not export your audit history.')
    } finally {
      setExporting(false)
    }
  }

  async function permanentlyDelete(confirmation) {
    await authApi.deleteAccount(confirmation)
    setUser(null)
    try {
      localStorage.clear()
    } catch {
      /* storage may be unavailable */
    }
    setDeleteOpen(false)
    notify('Your account has been deleted.')
    navigate('/login', { replace: true })
  }

  return (
    <SettingsLayout
      title="Your Data & Privacy"
      subtitle="You are in control of your information. Export a copy before making permanent changes."
      crumb="EXPORT & DELETE DATA"
    >
      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Export your data</span>
        </div>
        <div className="settings-form">
          <p className="settings-copy">
            Prepare a downloadable copy of your DocVault account, including documents, folders, metadata and account
            preferences.
          </p>
        </div>
        <div className="settings-row">
          <div>
            <strong>Full account export</strong>
            <p>Documents, folder structure, metadata and settings · ZIP archive</p>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => setExportDocsOpen(true)}>
            Request export
          </button>
        </div>
        <div className="settings-row">
          <div>
            <strong>Activity &amp; audit history</strong>
            <p>Your recent account activity and document access history · CSV</p>
          </div>
          <button className="btn btn-white btn-sm" onClick={exportCsv} disabled={exporting}>
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
        <div className="settings-alert soft">
          <span>Exports are prepared securely and a download link is sent to your verified email address.</span>
        </div>
      </section>

      <section className="panel settings-panel danger-panel">
        <div className="panel-head">
          <span className="panel-title red-text">Delete your account</span>
        </div>
        <div className="settings-form">
          <strong className="danger-title">Permanent account deletion</strong>
          <p className="settings-copy">
            Deleting your account permanently removes your documents, shared links, settings and personal data after
            the recovery period. This action cannot be undone once completed.
          </p>
          <ul className="danger-list">
            <li>Download your data before continuing.</li>
            <li>Shared links will stop working.</li>
            <li>Team-owned files may need to be transferred first.</li>
          </ul>
        </div>
        <div className="settings-action-bar">
          <span>This removes your account after a 30-day recovery period.</span>
          <button className="btn btn-white btn-sm danger-outline" onClick={() => setDeleteOpen(true)}>
            Delete my account
          </button>
        </div>
      </section>

      {deleteOpen && (
        <DeleteAccountDialog
          onClose={() => setDeleteOpen(false)}
          onDeleted={permanentlyDelete}
          notify={notify}
        />
      )}
      {exportDocsOpen && (
        <ExportDocumentsModal
          onClose={() => setExportDocsOpen(false)}
          notify={notify}
        />
      )}
    </SettingsLayout>
  )
}
