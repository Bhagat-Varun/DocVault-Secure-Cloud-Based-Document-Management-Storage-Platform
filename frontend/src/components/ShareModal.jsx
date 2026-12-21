import { useEffect, useMemo, useState } from 'react'
import {
  X,
  Link2,
  Copy,
  Lock,
  Download,
  Eye,
  PencilLine,
  Loader2,
  AlertCircle,
  ShieldCheck,
  KeyRound,
} from 'lucide-react'
import { useUI } from '../ui'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { sharingApi } from '../lib/sharingApi'

const EXPIRY_OPTIONS = [
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
  { value: '720', label: '30 days' },
  { value: 'never', label: 'Never' },
]

const MAX_VIEW_OPTIONS = [
  { value: '', label: 'No limit' },
  { value: '1', label: '1 view' },
  { value: '5', label: '5 views' },
  { value: '10', label: '10 views' },
  { value: '25', label: '25 views' },
]

const ACCESS_OPTIONS = [
  { value: 'view', label: 'View only', hint: 'Read in the browser, no download' },
  { value: 'download', label: 'Can download', hint: 'View and save the original file' },
  { value: 'edit', label: 'Can edit', hint: 'Full access including download' },
]

function statusTone(status) {
  if (status === 'active') return 'green'
  if (status === 'inactive' || status === 'exhausted') return 'amber'
  return 'red'
}

function statusLabel(share) {
  if (share.status === 'exhausted') return 'View limit reached'
  return share.status.charAt(0).toUpperCase() + share.status.slice(1)
}

function linkFor(share) {
  return `${window.location.origin}/s/${share.public_id}`
}

function expiryText(share) {
  if (!share.expires_at) return 'Never expires'
  const when = new Date(share.expires_at)
  if (Number.isNaN(when.getTime())) return 'Custom expiry'
  if (when.getTime() <= Date.now()) return `Expired ${when.toLocaleDateString()}`
  return `Expires ${when.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
}

export default function ShareModal({ doc, onClose }) {
  const { notify } = useUI()
  const [docs, setDocs] = useState(doc?.public_id ? [doc] : [])
  const [docId, setDocId] = useState(doc?.public_id || '')
  const [shares, setShares] = useState([])
  const [loading, setLoading] = useState(Boolean(doc?.public_id))
  const [loadingDocs, setLoadingDocs] = useState(!doc?.public_id)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [access, setAccess] = useState('view')
  const [allowDownload, setAllowDownload] = useState(false)
  const [allowPrint, setAllowPrint] = useState(false)
  const [requirePassword, setRequirePassword] = useState(false)
  const [password, setPassword] = useState('')
  const [expiry, setExpiry] = useState('24')
  const [maxViews, setMaxViews] = useState('')

  const selected = useMemo(
    () => docs.find((item) => item.public_id === docId) || (doc?.public_id === docId ? doc : null),
    [docs, docId, doc],
  )

  useEffect(() => {
    if (doc?.public_id) return
    let active = true
    documentsApi
      .list({ limit: 50 })
      .then((data) => {
        if (!active) return
        const rows = data?.documents || []
        setDocs(rows)
        if (rows.length) setDocId(rows[0].public_id)
      })
      .catch((err) => active && setError(err.message || 'Could not load your documents.'))
      .finally(() => active && setLoadingDocs(false))
    return () => {
      active = false
    }
  }, [doc])

  useEffect(() => {
    if (!docId) {
      setShares([])
      setLoading(false)
      return undefined
    }
    let active = true
    setLoading(true)
    setError('')
    sharingApi
      .forDocument(docId)
      .then((rows) => {
        if (active) setShares(Array.isArray(rows) ? rows : [])
      })
      .catch((err) => active && setError(err.message || 'Could not load share links.'))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [docId])

  function pickAccess(value) {
    setAccess(value)
    if (value !== 'view') setAllowDownload(true)
    if (value === 'view') setAllowDownload(false)
  }

  async function copy(value, message = 'Link copied') {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      window.prompt('Copy this link', value)
    }
    notify(message)
  }

  async function createShare() {
    if (!docId) {
      setError('Choose a document to share.')
      return
    }
    if (requirePassword && password.trim().length < 4) {
      setError('A share password needs at least 4 characters.')
      return
    }
    setCreating(true)
    setError('')
    try {
      const share = await sharingApi.create({
        document_public_id: docId,
        access_type: access,
        allow_download: allowDownload,
        allow_print: allowPrint,
        password: requirePassword ? password.trim() : null,
        expires_in_hours: expiry === 'never' ? null : Number(expiry),
        max_views: maxViews ? Number(maxViews) : null,
      })
      setShares((list) => [share, ...list])
      setPassword('')
      await copy(linkFor(share), 'Share link created and copied')
    } catch (err) {
      setError(err.message || 'Could not create that share link.')
    } finally {
      setCreating(false)
    }
  }

  async function change(share, action) {
    setBusy(share.public_id + action)
    try {
      if (action === 'deactivate') {
        const updated = await sharingApi.deactivate(share.public_id)
        setShares((list) => list.map((item) => (item.public_id === updated.public_id ? updated : item)))
        notify('Link deactivated. It can be activated again any time.')
      } else if (action === 'activate') {
        const updated = await sharingApi.activate(share.public_id)
        setShares((list) => list.map((item) => (item.public_id === updated.public_id ? updated : item)))
        notify('Link activated again')
      } else if (action === 'revoke') {
        const updated = await sharingApi.revoke(share.public_id)
        setShares((list) => list.map((item) => (item.public_id === updated.public_id ? updated : item)))
        notify('Link revoked permanently')
      } else if (action === 'delete') {
        await sharingApi.remove(share.public_id)
        setShares((list) => list.filter((item) => item.public_id !== share.public_id))
        notify('Share link deleted')
      }
    } catch (err) {
      notify(err.message || 'That action could not be completed.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className="share-modal fade-up" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="share-head">
          <span className="doc-avatar">
            <Link2 size={18} />
          </span>
          <div className="share-title">
            <h2 className="serif">Share {selected ? `“${selected.name}”` : 'a document'}</h2>
            <p>
              {selected
                ? `${(selected.file_type || 'file').toUpperCase()} · ${formatFileSize(selected.file_size_bytes)}${selected.category ? ` · ${selected.category}` : ''}`
                : 'Restricted links, passwords, download rules and revocation in one place.'}
            </p>
          </div>
          <button className="icon-btn bare close-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {!doc?.public_id && (
          <label className="select-field share-doc-select">
            <span className="field-label">DOCUMENT</span>
            <span className="select-wrap">
              <select
                value={docId}
                onChange={(e) => setDocId(e.target.value)}
                disabled={loadingDocs || docs.length === 0}
              >
                {docs.length === 0 && <option value="">{loadingDocs ? 'Loading documents…' : 'No documents yet'}</option>}
                {docs.map((item) => (
                  <option key={item.public_id} value={item.public_id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
        )}

        {error && (
          <div className="upload-error" role="alert">
            <AlertCircle size={15} /> {error}
          </div>
        )}

        <div className="field-label">ACCESS LEVEL</div>
        <div className="access-card share-access-card">
          {ACCESS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`radio-row ${access === option.value ? 'selected' : ''}`}
              onClick={() => pickAccess(option.value)}
            >
              <span className={`radio ${access === option.value ? 'on' : ''}`} />
              <span className="radio-copy">
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </span>
              {option.value === 'view' && <Eye size={14} className="share-row-icon" />}
              {option.value === 'download' && <Download size={14} className="share-row-icon" />}
              {option.value === 'edit' && <PencilLine size={14} className="share-row-icon" />}
            </button>
          ))}
        </div>

        <div className="share-toggles">
          <div className="toggle-row">
            <span className="radio-copy">
              <strong>Allow download</strong>
              <small>{allowDownload ? 'Recipient can save the decrypted original' : 'Watermark-free viewing only, downloads blocked'}</small>
            </span>
            <button
              type="button"
              className={`switch ${allowDownload ? 'on' : ''}`}
              onClick={() => setAllowDownload((value) => !value)}
              disabled={access !== 'view'}
              aria-label="Allow download"
            />
          </div>
          <div className="toggle-row">
            <span className="radio-copy">
              <strong>Allow printing</strong>
              <small>{allowPrint ? 'Recipient can print or use the browser PDF tools' : 'Printing is blocked in the viewer and the browser'}</small>
            </span>
            <button
              type="button"
              className={`switch ${allowPrint ? 'on' : ''}`}
              onClick={() => setAllowPrint((value) => !value)}
              aria-label="Allow printing"
            />
          </div>
          <div className="toggle-row">
            <span className="radio-copy">
              <strong>Require password</strong>
              <small>{requirePassword ? 'Recipient must unlock the link first' : 'Anyone with the link can open it'}</small>
            </span>
            <button
              type="button"
              className={`switch ${requirePassword ? 'on' : ''}`}
              onClick={() => setRequirePassword((value) => !value)}
              aria-label="Require password"
            />
          </div>
          {requirePassword && (
            <label className="share-password-field">
              <KeyRound size={14} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (minimum 4 characters)"
                minLength={4}
                autoComplete="new-password"
              />
            </label>
          )}
        </div>

        <div className="two-col">
          <label className="select-field">
            <span className="field-label">EXPIRES AFTER</span>
            <span className="select-wrap">
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                {EXPIRY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="select-field">
            <span className="field-label">MAXIMUM VIEWS</span>
            <span className="select-wrap">
              <select value={maxViews} onChange={(e) => setMaxViews(e.target.value)}>
                {MAX_VIEW_OPTIONS.map((option) => (
                  <option key={option.value || 'none'} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>

        <div className="share-foot share-foot-create">
          <span className="muted share-foot-note">
            <ShieldCheck size={13} /> Encrypted at rest, revocable instantly
          </span>
          <button className="btn btn-primary" onClick={createShare} disabled={creating || !docId}>
            {creating ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />} Create link
          </button>
        </div>

        <div className="active-codes">
          <div className="field-label">LINKS FOR THIS DOCUMENT · {shares.length}</div>
          {loading && (
            <p className="muted" style={{ padding: '14px 0' }}>
              <Loader2 size={13} className="spin" /> Loading links…
            </p>
          )}
          {!loading && shares.length === 0 && (
            <p className="muted" style={{ padding: '14px 0' }}>
              No links yet. Create one above and share it with a code or URL.
            </p>
          )}
          {shares.map((share) => (
            <div className={`share-link-row ${share.status}`} key={share.public_id}>
              <div className="share-link-main">
                <div className="share-link-line">
                  <span className="code-chip">{share.public_id.slice(0, 10)}</span>
                  <span className={`pill small ${statusTone(share.status)}`}>{statusLabel(share)}</span>
                  {share.has_password && (
                    <span className="pill small outline">
                      <Lock size={10} /> Password
                    </span>
                  )}
                  <span className="pill small outline">{share.access_type}</span>
                </div>
                <small className="share-link-url">{linkFor(share)}</small>
                <small className="share-link-meta">
                  {expiryText(share)} · {share.view_count}
                  {share.max_views ? `/${share.max_views}` : ''} views
                  {share.download_count ? ` · ${share.download_count} downloads` : ''}
                  {share.allow_download ? ' · download allowed' : ' · no download'}
                  {share.allow_print ? ' · print allowed' : ' · no print'}
                </small>
              </div>
              <div className="share-link-actions">
                <button
                  type="button"
                  className="icon-btn bare"
                  title="Copy link"
                  onClick={() => copy(linkFor(share))}
                >
                  <Copy size={14} />
                </button>
                {share.status === 'revoked' ? (
                  <button
                    type="button"
                    className="revoke-link"
                    disabled={busy === share.public_id + 'delete'}
                    onClick={() => change(share, 'delete')}
                  >
                    Delete
                  </button>
                ) : (
                  <>
                    {share.status === 'inactive' ? (
                      <button
                        type="button"
                        className="link-accent"
                        disabled={busy === share.public_id + 'activate'}
                        onClick={() => change(share, 'activate')}
                      >
                        Activate
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="link-accent"
                        disabled={busy === share.public_id + 'deactivate'}
                        onClick={() => change(share, 'deactivate')}
                      >
                        Deactivate
                      </button>
                    )}
                    <button
                      type="button"
                      className="revoke-link"
                      disabled={busy === share.public_id + 'revoke'}
                      onClick={() => change(share, 'revoke')}
                    >
                      Revoke
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
