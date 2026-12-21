import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Download,
  Trash2,
  ShieldCheck,
  LockKeyhole,
  CalendarClock,
  AlertCircle,
  Check,
  PencilLine,
  X,
  Share2,
  History,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import DocumentViewer from '../components/DocumentViewer'
import VersionHistory from '../components/VersionHistory'
import FileTypeIcon from '../components/FileTypeIcon'
import { formatDescription, isEditable } from '../lib/fileFormats'
import { useUI } from '../ui'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { versionsApi } from '../lib/versionsApi'
import { formatDate } from '../lib/format'
import { useSession } from '../lib/session'

const reminderSchedule = [
  { kind: '14_day', days: 14, label: '14 days before', tone: 'amber' },
  { kind: '7_day', days: 7, label: '7 days before', tone: 'amber' },
  { kind: '1_day', days: 1, label: '1 day before', tone: 'red' },
]

function statusTone(status) {
  return status === 'expired' ? 'red' : status === 'expiring' ? 'amber' : 'green'
}

function statusLabel(doc) {
  if (doc.status === 'expired') return 'Expired'
  if (doc.status === 'expiring') return 'Expiring soon'
  return 'Valid'
}

function daysText(doc) {
  const days = doc.days_until_expiry
  if (days === null || days === undefined) return 'No expiry date'
  if (days < 0) return `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`
  if (days === 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days} days`
}

export default function DocumentDetail() {
  const { publicId } = useParams()
  const navigate = useNavigate()
  const { notify, openShare } = useUI()
  const { user } = useSession()
  const [doc, setDoc] = useState(null)
  const [versions, setVersions] = useState([])
  const [viewVersion, setViewVersion] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [categories, setCategories] = useState([])
  const [fields, setFields] = useState({
    name: '',
    category: '',
    issue_date: '',
    expiry_date: '',
    description: '',
  })

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    documentsApi
      .get(publicId)
      .then((data) => {
        if (active) setDoc(data)
      })
      .catch((err) => {
        if (active) setError(err.status === 404 ? 'This document does not exist or is no longer in your vault.' : err.message || 'Could not load the document.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [publicId])

  const loadVersions = useCallback(async () => {
    try {
      const data = await versionsApi.list(publicId)
      setVersions(Array.isArray(data?.versions) ? data.versions : [])
    } catch {
      setVersions([])
    }
  }, [publicId])

  useEffect(() => {
    loadVersions()
  }, [loadVersions])

  function refreshAfterVersionChange() {
    setViewVersion(null)
    loadVersions()
    documentsApi.get(publicId).then(setDoc).catch(() => {})
  }

  useEffect(() => {
    documentsApi
      .categories()
      .then((rows) => setCategories(Array.isArray(rows) ? rows : []))
      .catch(() => setCategories([]))
  }, [])

  function startEdit() {
    setEditError('')
    setFields({
      name: doc.name || '',
      category:
        categories.find((row) => row.name === doc.category)?.slug || '',
      issue_date: doc.issue_date || '',
      expiry_date: doc.expiry_date || '',
      description: doc.description || '',
    })
    setEditing(true)
  }

  async function saveEdit(event) {
    event.preventDefault()
    setEditError('')
    if (!fields.name.trim()) {
      setEditError('Give this document a name.')
      return
    }
    if (fields.issue_date && fields.expiry_date && fields.issue_date > fields.expiry_date) {
      setEditError('The issue date cannot be after the expiry date.')
      return
    }
    setSaving(true)
    try {
      const updated = await documentsApi.update(doc.public_id, {
        name: fields.name.trim(),
        category: fields.category,
        issue_date: fields.issue_date || null,
        expiry_date: fields.expiry_date || null,
        description: fields.description.trim() || null,
      })
      setDoc(updated)
      setEditing(false)
      notify('Document details updated')
    } catch (err) {
      setEditError(err.message || 'Could not save those changes.')
    } finally {
      setSaving(false)
    }
  }

  const canEditContent = Boolean(doc && isEditable(doc))
  const currentVersion =
    versions.find((version) => version.is_current) || versions[0] || null
  const viewingOldVersion = Boolean(viewVersion && !viewVersion.is_current)

  async function remove() {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setDeleting(true)
    try {
      await documentsApi.remove(doc.public_id)
      notify('Document moved to trash')
      navigate('/app/documents', { replace: true })
    } catch (err) {
      notify(err.message || 'Could not delete that document.')
      setDeleting(false)
      setConfirmDelete(false)
    }
  }


  return (
    <AppShell>
      <div className="crumbs detail-crumbs">
        <Link to="/app/documents">Documents</Link>
        <span className="sep">›</span>
        {doc?.category && (
          <>
            <Link to={`/app/documents/${doc.category.toLowerCase()}`}>{doc.category}</Link>
            <span className="sep">›</span>
          </>
        )}
        <span>{doc?.name || 'Document'}</span>
      </div>

      {loading && (
        <section className="panel detail-state">Loading document…</section>
      )}

      {!loading && error && (
        <section className="panel detail-state">
          <span className="detail-state-icon"><AlertCircle size={22} /></span>
          <h2>We could not open this document</h2>
          <p>{error}</p>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/app/documents')}>
            <ArrowLeft size={13} /> Back to documents
          </button>
        </section>
      )}

      {!loading && !error && doc && (
        <>
          <div className="detail-head">
            <div className="detail-title-row">
              <h1 className="page-title">{doc.name}</h1>
              <span className={`pill ${statusTone(doc.status)}`}>
                <span className="dot" style={{ background: 'currentColor' }} />
                {statusLabel(doc)}
              </span>
            </div>
            <div className="detail-actions">
              {canEditContent && (
                <button
                  className="btn btn-white"
                  onClick={() => navigate(`/app/documents/${doc.public_id}/edit`)}
                >
                  <PencilLine size={14} /> Edit content
                </button>
              )}
              <button className="btn btn-white" onClick={startEdit}>
                <PencilLine size={14} /> Edit details
              </button>
              <button className="btn btn-white" onClick={() => openShare(doc)}>
                <Share2 size={14} /> Share
              </button>
              <button
                className="btn btn-white"
                onClick={() => navigate(`/app/versions?doc=${doc.public_id}`)}
              >
                <History size={14} /> Versions
              </button>
              <button
                className="btn btn-white"
                onClick={() =>
                  window.open(
                    documentsApi.downloadUrl(doc.public_id, viewVersion?.version_number ?? null),
                    '_blank',
                    'noopener',
                  )
                }
              >
                <Download size={14} /> Download
              </button>
              <button
                className={`btn btn-white danger-outline ${confirmDelete ? 'confirming' : ''}`}
                onClick={remove}
                disabled={deleting}
              >
                <Trash2 size={14} /> {deleting ? 'Moving…' : confirmDelete ? 'Confirm delete' : 'Delete'}
              </button>
            </div>
          </div>

          <div className="detail-grid">
            <section className="panel viewer">
              <div className="viewer-toolbar">
                <span className="viewer-file">
                  <FileTypeIcon doc={doc} size={15} />
                  <strong>
                    {viewingOldVersion
                      ? viewVersion.original_filename || doc.original_filename || doc.name
                      : doc.original_filename || doc.name}
                    {viewingOldVersion && (
                      <span className="viewer-version-tag">v{viewVersion.version_number}</span>
                    )}
                  </strong>
                  <small>
                    {formatFileSize(
                      viewingOldVersion ? viewVersion.content_length : doc.file_size_bytes,
                    )}{' '}
                    · {formatDescription(doc)}
                  </small>
                </span>
                {versions.length > 1 && (
                  <label className="viewer-version">
                    <History size={12} />
                    <select
                      value={String(
                        viewVersion?.version_number ?? currentVersion?.version_number ?? '',
                      )}
                      onChange={(event) => {
                        const chosen = versions.find(
                          (item) => item.version_number === Number(event.target.value),
                        )
                        setViewVersion(chosen && !chosen.is_current ? chosen : null)
                      }}
                      aria-label="Preview a document version"
                    >
                      {versions.map((item) => (
                        <option value={item.version_number} key={item.version_number}>
                          v{item.version_number}
                          {item.is_current ? ' · current' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <span className="viewer-secure">
                  <LockKeyhole size={12} /> AES-256 encrypted
                </span>
              </div>

              {viewingOldVersion && (
                <div className="viewer-version-banner">
                  <History size={13} />
                  <span>
                    Viewing <strong>version {viewVersion.version_number}</strong> — read only
                    {viewVersion.note ? ` · ${viewVersion.note}` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-white btn-sm"
                    onClick={() => setViewVersion(null)}
                  >
                    Back to current
                  </button>
                </div>
              )}

              <div className="doc-viewer-body viewer-live">
                <DocumentViewer
                  doc={doc}
                  versionNumber={viewVersion?.version_number ?? null}
                />
              </div>
            </section>

            <aside className="detail-side">
              <section className="panel detail-panel">
                <div className="panel-head">
                  <span className="panel-title">Document details</span>
                </div>
                <dl className="detail-list">
                  <div>
                    <dt>Category</dt>
                    <dd>{doc.category || 'Uncategorised'}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>
                      <span className={`pill ${statusTone(doc.status)}`}>
                        <span className="dot" style={{ background: 'currentColor' }} />
                        {statusLabel(doc)}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Issue date</dt>
                    <dd>{doc.issue_date ? formatDate(`${doc.issue_date}T00:00:00`) : 'Not set'}</dd>
                  </div>
                  <div>
                    <dt>Expiry date</dt>
                    <dd>
                      {doc.expiry_date ? formatDate(`${doc.expiry_date}T00:00:00`) : 'No expiry'}
                      <small>{daysText(doc)}</small>
                    </dd>
                  </div>
                  <div>
                    <dt>Uploaded</dt>
                    <dd>{formatDate(doc.created_at)}</dd>
                  </div>
                  <div>
                    <dt>File</dt>
                    <dd>
                      {formatFileSize(doc.file_size_bytes)}
                      <small>{(doc.file_type || '').toUpperCase()} · SHA-256 {doc.checksum_sha256 ? `${doc.checksum_sha256.slice(0, 12)}…` : 'not recorded'}</small>
                    </dd>
                  </div>
                  {doc.description && (
                    <div>
                      <dt>Notes</dt>
                      <dd className="detail-notes">{doc.description}</dd>
                    </div>
                  )}
                </dl>
              </section>

              <section className="panel detail-panel">
                <VersionHistory
                  publicId={doc.public_id}
                  compact
                  previewVersionNumber={viewVersion?.version_number ?? null}
                  onPreview={(version) => setViewVersion(version.is_current ? null : version)}
                  onChanged={refreshAfterVersionChange}
                />
              </section>

              <section className="panel detail-panel">
                <div className="panel-head">
                  <span className="panel-title">Expiry reminders</span>
                  <span className="settings-hint">Email</span>
                </div>
                {doc.expiry_date ? (
                  <>
                    <p className="detail-panel-sub">
                      Reminders for <strong>{doc.name}</strong> go to {user?.email || 'your account email'} at 14, 7 and 1 day before expiry.
                    </p>
                    <div className="reminder-schedule">
                      {reminderSchedule.map((item) => {
                        const sent = (doc.reminders_sent || []).includes(item.kind)
                        return (
                          <div className="reminder-row" key={item.kind}>
                            <span className={`reminder-dot ${item.tone}`} />
                            <div>
                              <strong>{item.label}</strong>
                              <small>{sent ? 'Sent' : 'Scheduled'}</small>
                            </div>
                            {sent ? <Check size={13} className="reminder-sent" /> : <CalendarClock size={13} className="reminder-pending" />}
                          </div>
                        )
                      })}
                    </div>
                  </>
                ) : (
                  <p className="detail-panel-sub">Add an expiry date to start reminders at 14, 7 and 1 day before it lapses.</p>
                )}
              </section>

              <div className="detail-secure-note">
                <ShieldCheck size={15} />
                <span>Stored as ciphertext in a private per-user S3 folder. Only you can download it.</span>
              </div>
            </aside>
          </div>
        </>
      )}

      {editing && doc && (
        <div className="modal-overlay" onMouseDown={() => setEditing(false)}>
          <form
            className="edit-doc-card fade-up"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={saveEdit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-doc-title"
          >
            <div className="edit-doc-head">
              <div>
                <span className="eyebrow">DOCUMENT DETAILS</span>
                <h2 id="edit-doc-title" className="serif">
                  Edit “{doc.name}”
                </h2>
              </div>
              <button
                type="button"
                className="icon-btn bare close-btn"
                onClick={() => setEditing(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            {editError && (
              <div className="upload-error" role="alert">
                <AlertCircle size={15} /> {editError}
              </div>
            )}

            <label className="field">
              <span>Document name</span>
              <input
                value={fields.name}
                onChange={(event) =>
                  setFields((current) => ({ ...current, name: event.target.value }))
                }
                maxLength={200}
                required
              />
            </label>

            <label className="field">
              <span>Category</span>
              <select
                value={fields.category}
                onChange={(event) =>
                  setFields((current) => ({ ...current, category: event.target.value }))
                }
              >
                <option value="">Uncategorised</option>
                {categories.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="edit-doc-dates">
              <label className="field">
                <span>Issue date</span>
                <input
                  type="date"
                  value={fields.issue_date}
                  onChange={(event) =>
                    setFields((current) => ({ ...current, issue_date: event.target.value }))
                  }
                />
              </label>
              <label className="field">
                <span>Expiry date</span>
                <input
                  type="date"
                  value={fields.expiry_date}
                  onChange={(event) =>
                    setFields((current) => ({ ...current, expiry_date: event.target.value }))
                  }
                />
              </label>
            </div>

            <label className="field">
              <span>Notes</span>
              <textarea
                rows={3}
                maxLength={2000}
                value={fields.description}
                onChange={(event) =>
                  setFields((current) => ({ ...current, description: event.target.value }))
                }
                placeholder="Renewal portal, fee, reference number…"
              />
            </label>

            <div className="edit-doc-foot">
              <button
                type="button"
                className="btn btn-white"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  )
}
