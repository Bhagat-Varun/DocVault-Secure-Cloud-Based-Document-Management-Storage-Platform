import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, Loader2, X } from 'lucide-react'
import SettingsLayout from '../components/SettingsLayout'
import FileTypeIcon from '../components/FileTypeIcon'
import { dashboardApi } from '../lib/authApi'
import { documentsApi, formatFileSize } from '../lib/documentsApi'

const preferences = [
  { title: 'Keep previous versions', body: 'Retain earlier versions when a document is replaced.', value: 'On' },
  { title: 'Automatically empty trash', body: 'Permanently remove trashed files after 30 days.', value: '30 days' },
]

function usageSize(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return '0 KB'
}

const LARGE_FILE_BYTES = 10 * 1024 * 1024

/** Live list of the user's documents above the large-file threshold. */
function LargeFilesModal({ onClose }) {
  const navigate = useNavigate()
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    documentsApi
      .list({ limit: 100 })
      .then((data) => {
        if (!active) return
        const large = (data?.documents || [])
          .filter((doc) => (doc.file_size_bytes || 0) >= LARGE_FILE_BYTES)
          .sort((a, b) => b.file_size_bytes - a.file_size_bytes)
        setDocs(large)
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Could not load your large files.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  function openDoc(publicId) {
    onClose()
    navigate(`/app/documents/${publicId}`)
  }

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className="share-modal fade-up"
        role="dialog"
        aria-modal="true"
        aria-labelledby="large-files-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="share-head">
          <span className="doc-avatar"><AlertCircle size={17} /></span>
          <div className="share-title">
            <h2 className="serif" id="large-files-title">Large files</h2>
            <p>Documents of 10 MB or more, largest first.</p>
          </div>
          <button type="button" className="icon-btn bare close-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="large-files-list">
          {loading && (
            <div className="docs-loading"><Loader2 size={14} className="spin" /> Loading large files…</div>
          )}
          {!loading && error && (
            <div className="upload-error" role="alert"><AlertCircle size={15} /> {error}</div>
          )}
          {!loading && !error && docs.length === 0 && (
            <div className="docs-empty">
              <span className="docs-empty-icon"><AlertCircle size={22} /></span>
              <h2>No large files</h2>
              <p>None of your documents are 10 MB or larger.</p>
            </div>
          )}
          {!loading && !error && docs.map((doc) => (
            <button className="category-doc" key={doc.public_id} onClick={() => openDoc(doc.public_id)}>
              <FileTypeIcon doc={doc} size={15} />
              <span>
                <strong>{doc.name}</strong>
                <small>{formatFileSize(doc.file_size_bytes)} · {doc.category || 'Other'}</small>
              </span>
            </button>
          ))}
        </div>

        <div className="share-foot">
          <span className="muted">{docs.length} large file{docs.length === 1 ? '' : 's'}</span>
          <div className="category-form-actions">
            <button type="button" className="btn btn-white" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function SettingsStorage() {
  const navigate = useNavigate()
  const [summary, setSummary] = useState(null)
  const [usage, setUsage] = useState(null)
  const [largeOpen, setLargeOpen] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([dashboardApi.summary(), documentsApi.storageUsage()])
      .then(([nextSummary, nextUsage]) => {
        if (!active) return
        setSummary(nextSummary)
        setUsage(nextUsage)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const total = usage?.total_bytes || 0
  const limit = summary?.storage_limit_bytes || 0
  const percentRaw = limit > 0 ? (total / limit) * 100 : 0
  const percent = percentRaw > 0 ? Math.max(1.5, Math.min(100, percentRaw)) : 0
  const percentLabel = percentRaw > 0 && percentRaw < 1 ? percentRaw.toFixed(2) : Math.round(percentRaw)
  const available = Math.max(0, limit - total)

  const breakdown = [
    { label: 'Original documents', value: usage?.documents_bytes || 0 },
    { label: 'Previous versions', value: usage?.versions_bytes || 0 },
    { label: 'OCR text & previews', value: usage?.ocr_bytes || 0 },
  ]

  return (
    <SettingsLayout
      title="Storage & Usage"
      subtitle={`Your ${summary?.plan_name || 'Free'} plan includes ${usageSize(limit)} of storage. See what is using space and manage older files.`}
      crumb="STORAGE"
    >
      <section className="panel settings-panel storage-summary">
        <div className="storage-total">
          <span className="eyebrow">TOTAL STORAGE USED</span>
          <div className="usage-value">
            {usage ? usageSize(total) : '—'} <small>of {summary ? usageSize(limit) : '—'}</small>
          </div>
          <div className="progress storage-progress"><span style={{ width: `${percent}%` }} /></div>
          <div className="usage-foot">
            {usage ? `${percentLabel}% used · ${usageSize(available)} available` : 'Loading storage…'}
          </div>
        </div>
        <div className="storage-facts">
          <div><strong>{usage ? usage.document_count : '—'}</strong><span>Documents</span></div>
          <div><strong>{usage ? usageSize(usage.versions_bytes) : '—'}</strong><span>File versions</span></div>
          <div><strong>{usage ? usageSize(usage.ocr_bytes) : '—'}</strong><span>OCR & previews</span></div>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Storage breakdown</span>
          <button className="link-accent" onClick={() => navigate('/app/documents')}>View documents</button>
        </div>
        <div className="storage-breakdown">
          {breakdown.map((b) => (
            <div className="storage-bar-row" key={b.label}>
              <div className="storage-bar-head">
                <strong>{b.label}</strong>
                <span>{usage ? usageSize(b.value) : '—'}</span>
              </div>
              <div className="progress storage-progress">
                <span style={{ width: `${b.value > 0 ? Math.max(1.5, (b.value / total) * 100) : 0}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Storage preferences</span>
        </div>
        {preferences.map((p) => (
          <div className="settings-row" key={p.title}>
            <div>
              <strong>{p.title}</strong>
              <p>{p.body}</p>
            </div>
            <span className="pill gray">{p.value}</span>
          </div>
        ))}
        <div className="settings-action-bar">
          <button className="btn btn-white btn-sm" onClick={() => setLargeOpen(true)}>Review large files</button>
          <button className="btn btn-white btn-sm" onClick={() => navigate('/app/trash')}>Manage trash</button>
        </div>
      </section>

      {largeOpen && <LargeFilesModal onClose={() => setLargeOpen(false)} />}
    </SettingsLayout>
  )
}
