import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Ban,
  Check,
  Copy,
  Download,
  Eye,
  FilePenLine,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { sharingApi } from '../lib/sharingApi'

const EXPIRY_OPTIONS = [
  { value: '1', label: '1 hour' },
  { value: '24', label: '1 day' },
  { value: '168', label: '7 days' },
  { value: '720', label: '30 days' },
  { value: 'custom', label: 'Custom date' },
  { value: 'never', label: 'Never' },
]

const LIMIT_OPTIONS = [
  { value: '', label: 'No limit' },
  { value: '1', label: '1' },
  { value: '5', label: '5' },
  { value: '10', label: '10' },
  { value: '25', label: '25' },
  { value: '100', label: '100' },
]

const WATERMARKABLE = ['pdf', 'jpg', 'jpeg', 'png', 'webp']

function initialExpiry(share) {
  if (!share?.expires_at) return { preset: 'never', custom: '' }
  const target = new Date(share.expires_at).getTime() - Date.now()
  const preset = EXPIRY_OPTIONS.find(
    (option) =>
      option.value !== 'custom' &&
      Math.abs(target - Number(option.value) * 3_600_000) < 3_600_000,
  )
  if (preset) return { preset: preset.value, custom: '' }
  const date = new Date(share.expires_at)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
  return { preset: 'custom', custom: local }
}

function snapshotFromShare(share, creating) {
  const expiry = creating ? { preset: '24', custom: '' } : initialExpiry(share)
  return {
    canDownload: creating
      ? false
      : Boolean(share?.can_download ?? share?.allow_download),
    canPrint: creating ? false : Boolean(share?.can_print),
    canEdit: creating ? false : Boolean(share?.can_edit),
    expiry: expiry.preset,
    customDate: expiry.custom,
    requirePassword: creating ? false : Boolean(share?.has_password),
    // The surname and birth year are never stored, so an existing password
    // cannot be shown back — the owner enters a new pair only to replace it.
    surname: '',
    birthYear: '',
    maxViews: share?.max_views ? String(share.max_views) : '',
    maxDownloads: share?.max_downloads ? String(share.max_downloads) : '',
    watermark: {
      enabled: Boolean(share?.watermark_enabled),
      text: share?.watermark_text || 'DocVault',
      style: share?.watermark_style || 'tile',
      opacity: share?.watermark_opacity ?? 25,
      size: share?.watermark_size || 'medium',
    },
  }
}

function isWatermarkable(doc) {
  const type = (doc?.file_type || doc?.original_filename?.split('.').pop() || '').toLowerCase()
  return WATERMARKABLE.includes(type)
}

function payloadFrom(draft, { creating, saved, docId }) {
  const data = {
    can_download: draft.canDownload,
    allow_download: draft.canDownload,
    can_print: draft.canPrint,
    allow_print: draft.canPrint,
    can_edit: draft.canEdit,
    access_type: draft.canEdit ? 'edit' : draft.canDownload ? 'download' : 'view',
    watermark_enabled: draft.watermark.enabled,
    watermark_text: draft.watermark.enabled ? draft.watermark.text : null,
    watermark_style: draft.watermark.style,
    watermark_opacity: draft.watermark.opacity,
    watermark_size: draft.watermark.size,
    max_views: draft.maxViews ? Number(draft.maxViews) : null,
    max_downloads: draft.maxDownloads ? Number(draft.maxDownloads) : null,
  }
  if (creating) data.document_public_id = docId
  if (draft.requirePassword) {
    const surname = (draft.surname || '').trim()
    const year = (draft.birthYear || '').trim()
    if (surname) data.recipient_surname = surname
    if (year) data.recipient_birth_year = Number(year)
  }
  if (!creating && !draft.requirePassword && saved?.requirePassword) {
    data.clear_password = true
  }
  if (draft.expiry === 'never') data.never_expires = true
  else if (draft.expiry === 'custom') {
    data.expires_at = draft.customDate ? new Date(draft.customDate).toISOString() : null
  } else data.expires_in_hours = Number(draft.expiry)
  return data
}

function changedFields(draft, saved, docId) {
  const next = payloadFrom(draft, { creating: false, saved, docId })
  const previous = payloadFrom(saved, { creating: false, saved, docId })
  const keys = new Set([...Object.keys(next), ...Object.keys(previous)])
  const changes = {}
  keys.forEach((key) => {
    if (key === 'document_public_id') return
    if (JSON.stringify(next[key]) !== JSON.stringify(previous[key])) {
      changes[key] = next[key]
    }
  })
  // Watermark settings are applied as a group on the server, so whenever one
  // of them changes we send the whole set to avoid partial/lost updates.
  const watermarkKeys = [
    'watermark_enabled',
    'watermark_text',
    'watermark_style',
    'watermark_opacity',
    'watermark_size',
  ]
  if (watermarkKeys.some((key) => key in changes)) {
    watermarkKeys.forEach((key) => {
      changes[key] = next[key]
    })
  }
  return changes
}

function PermissionSwitch({ label, hint, icon, checked, onChange, locked = false }) {
  return (
    <div className="toggle-row link-permission-row">
      <span className="radio-copy">
        <strong>
          {icon} {label}
        </strong>
        <small>{hint}</small>
      </span>
      <span className="switch-state">{checked ? 'ON' : 'OFF'}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch ${checked ? 'on' : ''}`}
        onClick={onChange}
        disabled={locked}
      />
    </div>
  )
}

export default function ShareLinkModal({ doc, share, onClose, onSaved, notify }) {
  const editing = Boolean(share)
  const dialogRef = useRef(null)
  const [docs, setDocs] = useState(doc?.public_id ? [doc] : [])
  const [docId, setDocId] = useState(share?.document_public_id || doc?.public_id || '')
  const [docSearch, setDocSearch] = useState('')
  const [loadingDocs, setLoadingDocs] = useState(!doc?.public_id && !editing)
  const [saved, setSaved] = useState(() => snapshotFromShare(share, !editing))
  const [draft, setDraft] = useState(() => snapshotFromShare(share, !editing))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState(false)
  const [watermarkPreviewUrl, setWatermarkPreviewUrl] = useState('')
  const [watermarkPreviewLoading, setWatermarkPreviewLoading] = useState(false)

  const selected = useMemo(
    () => docs.find((item) => item.public_id === docId) || null,
    [docs, docId],
  )
  const watermarkSupported = isWatermarkable(selected)
  // Preview of the derived password: first four letters of the surname
  // (uppercased) followed by the birth year, so the owner can confirm the
  // full format. Mask any part that has not been entered yet.
  const passwordPreview = useMemo(() => {
    const letters = Array.from(draft.surname || '').filter((ch) => /\p{L}/u.test(ch))
    const head = letters.slice(0, 4).join('').toUpperCase()
    const headPart = head || '••••'
    const year = (draft.birthYear || '').replace(/\D/g, '').slice(0, 4)
    const yearPart = year.padEnd(4, '•')
    return `${headPart}${yearPart}`
  }, [draft.surname, draft.birthYear])
  const changes = useMemo(
    () => (editing ? changedFields(draft, saved, docId) : {}),
    [editing, draft, saved, docId],
  )
  const dirty = editing && Object.keys(changes).length > 0

  useEffect(() => {
    if (doc?.public_id || !editing) return undefined
    let active = true
    documentsApi
      .get(share.document_public_id)
      .then((data) => active && setDocs(data ? [data] : []))
      .catch(() => active && setError('Could not load the shared document.'))
    return () => {
      active = false
    }
  }, [doc, editing, share])

  useEffect(() => {
    if (doc?.public_id || editing) return undefined
    let active = true
    documentsApi
      .list({ limit: 100, offset: 0 })
      .then((data) => {
        if (!active) return
        const rows = data?.documents || []
        setDocs(rows)
        if (rows.length) setDocId(rows[0].public_id)
      })
      .catch((err) => active && setError(err.message || 'Could not load documents.'))
      .finally(() => active && setLoadingDocs(false))
    return () => {
      active = false
    }
  }, [doc, editing])

  const requestClose = useCallback(() => {
    if (busy) return
    if (dirty) {
      setConfirmDiscard(true)
      return
    }
    onClose()
  }, [busy, dirty, onClose])

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        if (confirmDiscard) setConfirmDiscard(false)
        else requestClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = dialogRef.current.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]',
      )
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [requestClose, confirmDiscard])

  useEffect(() => {
    if (draft.watermark.enabled && selected && !watermarkSupported) {
      setDraft((value) => ({
        ...value,
        watermark: { ...value.watermark, enabled: false },
      }))
    }
  }, [watermarkSupported, selected, draft.watermark.enabled])

  // The owner-facing watermark preview used to load the PDF through the
  // document inline endpoint, which the gateway refuses to frame
  // (X-Frame-Options). Fetch the decrypted blob and render it from a blob:
  // URL instead, the same way the document viewer does.
  useEffect(() => {
    if (!selected || (selected.file_type || '').toLowerCase() !== 'pdf') {
      setWatermarkPreviewUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous)
        return ''
      })
      setWatermarkPreviewLoading(false)
      return undefined
    }
    if (!draft.watermark.enabled) return undefined
    let cancelled = false
    setWatermarkPreviewLoading(true)
    fetch(documentsApi.downloadUrl(selected.public_id), {
      credentials: 'include',
      headers: { 'X-Requested-With': 'docvault-web' },
    })
      .then((response) => {
        if (!response.ok) throw new Error('preview')
        return response.blob()
      })
      .then((blob) => {
        if (cancelled) return
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
        setWatermarkPreviewUrl((previous) => {
          if (previous) URL.revokeObjectURL(previous)
          return url
        })
      })
      .catch(() => {
        if (!cancelled) setWatermarkPreviewUrl('')
      })
      .finally(() => {
        if (!cancelled) setWatermarkPreviewLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selected?.public_id, draft.watermark.enabled])

  useEffect(() => {
    return () => {
      setWatermarkPreviewUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous)
        return ''
      })
    }
  }, [])

  const filteredDocs = useMemo(() => {
    const term = docSearch.trim().toLowerCase()
    if (!term) return docs
    return docs.filter((item) => (item.name || '').toLowerCase().includes(term))
  }, [docs, docSearch])

  function update(patch) {
    setDraft((value) => ({ ...value, ...patch }))
    setSuccess('')
    setError('')
  }

  async function copyLink(value) {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      window.prompt('Copy this link', value)
    }
    setCopied(true)
    notify('Link copied')
    window.setTimeout(() => setCopied(false), 2200)
  }

  async function submit(event) {
    event?.preventDefault()
    if (!docId) {
      setError('Choose a document to share.')
      return
    }
    if (editing && !dirty) return
    // Validate the password pair only when it is actually being set: opening
    // an existing password link to change its expiry must not demand a
    // surname the form never shows.
    const touchesPassword =
      !editing ||
      'recipient_surname' in changes ||
      'recipient_birth_year' in changes ||
      'clear_password' in changes
    if (draft.requirePassword && touchesPassword) {
      const surname = draft.surname.trim()
      const year = draft.birthYear.trim()
      if (!surname) {
        setError('Enter the recipient surname.')
        return
      }
      if (!/\p{L}/u.test(surname)) {
        setError('The recipient surname must contain at least one letter.')
        return
      }
      if (!/^\d{4}$/.test(year)) {
        setError('Enter the recipient birth year as 4 digits.')
        return
      }
      const thisYear = new Date().getFullYear()
      if (Number(year) < 1900 || Number(year) > thisYear) {
        setError(`Birth year must be between 1900 and ${thisYear}.`)
        return
      }
    }
    if (draft.expiry === 'custom' && !draft.customDate) {
      setError('Choose a custom expiry date.')
      return
    }
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      if (editing) {
        const result = await sharingApi.update(share.public_id, changes)
        const next = snapshotFromShare(result, false)
        setSaved(next)
        setDraft(next)
        setSuccess('Changes applied')
        onSaved(result)
      } else {
        const result = await sharingApi.create(
          payloadFrom(draft, { creating: true, saved, docId }),
        )
        setCreated(result)
        notify('Share link created')
        onSaved(result)
      }
    } catch (err) {
      setError(err.message || 'Could not save this share link.')
    } finally {
      setBusy(false)
    }
  }

  const link = created?.share_url || (editing ? share?.share_url : '')
  const mailHref = link
    ? `mailto:?subject=${encodeURIComponent('A document shared with you on DocVault')}&body=${encodeURIComponent(`Open this document: ${link}`)}`
    : ''
  const whatsappHref = link
    ? `https://wa.me/?text=${encodeURIComponent(`Open this document on DocVault: ${link}`)}`
    : ''

  return (
    <div className="modal-overlay" onMouseDown={requestClose}>
      <div
        className="share-modal fade-up link-edit-modal"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-link-modal-title"
        ref={dialogRef}
      >
        <div className="share-head">
          <span className="doc-avatar">
            <Link2 size={18} />
          </span>
          <div className="share-title">
            <h2 id="share-link-modal-title" className="serif">
              {editing ? 'Edit share link' : 'Create a share link'}
            </h2>
            <p>
              {editing
                ? 'Changes stay as a draft until you click Apply changes. The URL never changes.'
                : 'Choose a document and set how the recipient can use it.'}
            </p>
          </div>
          <button className="icon-btn bare close-btn" onClick={requestClose} aria-label="Close" disabled={busy}>
            <X size={16} />
          </button>
        </div>

        {error && (
          <div className="upload-error" role="alert">
            <AlertCircle size={15} /> {error}
            <button type="button" className="btn btn-white btn-sm link-retry" onClick={submit} disabled={busy}>
              Retry
            </button>
          </div>
        )}
        {success && (
          <div className="link-success" role="status" aria-live="polite">
            <Check size={14} /> {success}
          </div>
        )}

        <form onSubmit={submit}>
          {!editing && (
            <div className="link-form-section">
              <div className="field-label">DOCUMENT</div>
              <label className="mini-search link-doc-search">
                <input
                  value={docSearch}
                  onChange={(event) => setDocSearch(event.target.value)}
                  placeholder="Find a document"
                  aria-label="Find a document"
                />
              </label>
              <div className="link-doc-options" role="listbox" aria-label="Documents">
                {loadingDocs && (
                  <p className="muted">
                    <Loader2 size={13} className="spin" /> Loading documents…
                  </p>
                )}
                {!loadingDocs && filteredDocs.length === 0 && (
                  <p className="muted">No documents to share.</p>
                )}
                {filteredDocs.map((item) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={docId === item.public_id}
                    key={item.public_id}
                    className={`link-doc-option ${docId === item.public_id ? 'selected' : ''}`}
                    onClick={() => setDocId(item.public_id)}
                    data-no-translate
                  >
                    <Link2 size={13} />
                    <span>
                      <strong>{item.name}</strong>
                      <small>
                        {(item.file_type || 'file').toUpperCase()} ·{' '}
                        {formatFileSize(item.file_size_bytes)}
                      </small>
                    </span>
                    {docId === item.public_id && <Check size={13} />}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="link-form-section">
            <div className="field-label">PERMISSIONS</div>
            <div className="share-toggles">
              <PermissionSwitch
                label="View"
                hint="Always on. This is the base permission for every link."
                icon={<Eye size={12} />}
                checked
                locked
                onChange={() => {}}
              />
              <PermissionSwitch
                label="Download"
                hint="Recipient can save the file from the public link."
                icon={<Download size={12} />}
                checked={draft.canDownload}
                onChange={() => update({ canDownload: !draft.canDownload })}
              />
              <PermissionSwitch
                label="Print"
                hint="Recipient can print the document from the public page."
                icon={<Printer size={12} />}
                checked={draft.canPrint}
                onChange={() => update({ canPrint: !draft.canPrint })}
              />
              <PermissionSwitch
                label="Edit content"
                hint="Identified recipients can save a new version of the document."
                icon={<FilePenLine size={12} />}
                checked={draft.canEdit}
                onChange={() => update({ canEdit: !draft.canEdit })}
              />
            </div>
          </div>

          <div className="link-form-grid">
            <label className="select-field">
              <span className="field-label">EXPIRES</span>
              <span className="select-wrap">
                <select
                  value={draft.expiry}
                  onChange={(event) => update({ expiry: event.target.value })}
                >
                  {EXPIRY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            {draft.expiry === 'custom' && (
              <label className="select-field">
                <span className="field-label">EXPIRY DATE &amp; TIME</span>
                <input
                  type="datetime-local"
                  value={draft.customDate}
                  onChange={(event) => update({ customDate: event.target.value })}
                  className="link-date-input"
                />
              </label>
            )}
            <label className="select-field">
              <span className="field-label">VIEW LIMIT</span>
              <span className="select-wrap">
                <select
                  value={draft.maxViews}
                  onChange={(event) => update({ maxViews: event.target.value })}
                >
                  {LIMIT_OPTIONS.map((option) => (
                    <option key={option.value || 'none'} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="select-field">
              <span className="field-label">DOWNLOAD LIMIT</span>
              <span className="select-wrap">
                <select
                  value={draft.maxDownloads}
                  onChange={(event) => update({ maxDownloads: event.target.value })}
                >
                  {LIMIT_OPTIONS.map((option) => (
                    <option key={option.value || 'none'} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          </div>

          <div className="link-form-section">
            <div className="toggle-row link-permission-row">
              <span className="radio-copy">
                <strong>
                  <KeyRound size={12} /> Require password
                </strong>
                <small>Recipient must enter a password before viewing</small>
              </span>
              <span className="switch-state">
                {draft.requirePassword ? 'ON' : 'OFF'}
              </span>
              <button
                type="button"
                className={`switch ${draft.requirePassword ? 'on' : ''}`}
                onClick={() => update({ requirePassword: !draft.requirePassword })}
                aria-label="Require password"
                role="switch"
                aria-checked={draft.requirePassword}
              />
            </div>
            {draft.requirePassword && (
              <>
                <div className="share-password-fields">
                  <label className="select-field">
                    <span className="field-label">Recipient surname</span>
                    <input
                      type="text"
                      className="link-date-input"
                      value={draft.surname}
                      onChange={(event) =>
                        update({ surname: event.target.value.toUpperCase() })
                      }
                      placeholder="e.g. SHARMA"
                      maxLength={80}
                      autoComplete="off"
                      style={{ textTransform: 'uppercase' }}
                      data-no-translate
                    />
                  </label>
                  <label className="select-field">
                    <span className="field-label">Recipient birth year</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="link-date-input"
                      value={draft.birthYear}
                      onChange={(event) =>
                        update({
                          birthYear: event.target.value.replace(/\D/g, '').slice(0, 4),
                        })
                      }
                      placeholder="1998"
                      maxLength={4}
                      autoComplete="off"
                      data-no-translate
                    />
                  </label>
                </div>
                <p className="share-password-hint">
                  Password format: first 4 letters of the surname + birth year (example:{' '}
                  <span data-no-translate>SHAR1998</span>)
                </p>
                <div className="share-password-preview">
                  <span className="field-label">Password preview</span>
                  <span className="share-password-mask" data-no-translate>
                    {passwordPreview}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="link-form-section watermark-section">
            <div className="toggle-row">
              <span className="radio-copy">
                <strong>Watermark</strong>
                <small>
                  {watermarkSupported
                    ? 'Stamped on every page or image, including downloads'
                    : 'Not available for this file type (PDF, JPG, PNG and WEBP only)'}
                </small>
              </span>
              <button
                type="button"
                className={`switch ${draft.watermark.enabled ? 'on' : ''}`}
                onClick={() =>
                  update({
                    watermark: {
                      ...draft.watermark,
                      enabled: !draft.watermark.enabled,
                    },
                  })
                }
                disabled={!watermarkSupported}
                aria-label="Watermark"
                role="switch"
                aria-checked={draft.watermark.enabled}
              />
            </div>
            {draft.watermark.enabled && watermarkSupported && (
              <div className="watermark-controls">
                <label className="select-field">
                  <span className="field-label">WATERMARK TEXT · MAX 40 CHARACTERS</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={draft.watermark.text}
                    onChange={(event) =>
                      update({
                        watermark: { ...draft.watermark, text: event.target.value },
                      })
                    }
                    placeholder="DocVault"
                    className="link-date-input"
                    data-no-translate
                  />
                </label>
                <div className="link-form-grid">
                  <label className="select-field">
                    <span className="field-label">STYLE</span>
                    <span className="select-wrap">
                      <select
                        value={draft.watermark.style}
                        onChange={(event) =>
                          update({
                            watermark: { ...draft.watermark, style: event.target.value },
                          })
                        }
                      >
                        <option value="tile">Diagonal repeating</option>
                        <option value="center">Single centered</option>
                      </select>
                    </span>
                  </label>
                  <label className="select-field">
                    <span className="field-label">SIZE</span>
                    <span className="select-wrap">
                      <select
                        value={draft.watermark.size}
                        onChange={(event) =>
                          update({
                            watermark: { ...draft.watermark, size: event.target.value },
                          })
                        }
                      >
                        <option value="small">Small</option>
                        <option value="medium">Medium</option>
                        <option value="large">Large</option>
                      </select>
                    </span>
                  </label>
                </div>
                <label className="select-field">
                  <span className="field-label">OPACITY · {draft.watermark.opacity}%</span>
                  <input
                    type="range"
                    min="10"
                    max="60"
                    value={draft.watermark.opacity}
                    onChange={(event) =>
                      update({
                        watermark: {
                          ...draft.watermark,
                          opacity: Number(event.target.value),
                        },
                      })
                    }
                    className="watermark-range"
                  />
                </label>
                <div className="watermark-preview" aria-label="Watermark preview">
                  {selected && (selected.file_type || '').toLowerCase() === 'pdf' ? (
                    watermarkPreviewUrl ? (
                      <iframe
                        src={`${watermarkPreviewUrl}#page=1&view=FitH&navpanes=0`}
                        title="Preview"
                      />
                    ) : (
                      <span className="muted">
                        {watermarkPreviewLoading ? 'Loading preview…' : 'Select a document to preview'}
                      </span>
                    )
                  ) : selected ? (
                    <img src={documentsApi.inlineUrl(selected.public_id)} alt="Preview" />
                  ) : (
                    <span className="muted">Select a document to preview</span>
                  )}
                  <div
                    className={`watermark-overlay ${draft.watermark.style}`}
                    data-no-translate
                    style={{
                      opacity: draft.watermark.opacity / 100,
                      fontSize:
                        draft.watermark.size === 'large'
                          ? '28px'
                          : draft.watermark.size === 'small'
                            ? '13px'
                            : '20px',
                    }}
                    aria-hidden="true"
                  >
                    {draft.watermark.style === 'tile'
                      ? Array.from({ length: 12 }, (_, index) => (
                          <span key={index}>{draft.watermark.text || 'DocVault'}</span>
                        ))
                      : draft.watermark.text || 'DocVault'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {link && (
            <div className="link-form-section share-link-row">
              <div className="field-label">YOUR LINK</div>
              <div className="share-link-main">
                <div className="share-link-line">
                  <span className="share-link-url" data-no-translate>
                    {link}
                  </span>
                  <span className="share-link-actions">
                    <button
                      type="button"
                      className="icon-btn bare copy-mini"
                      onClick={() => copyLink(link)}
                      aria-label="Copy link"
                    >
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                    <a href={link} target="_blank" rel="noreferrer" aria-label="Open link">
                      <Eye size={14} />
                    </a>
                    <a href={mailHref} aria-label="Share by email">
                      <Mail size={14} />
                    </a>
                    <a href={whatsappHref} target="_blank" rel="noreferrer" aria-label="Share on WhatsApp">
                      <MessageCircle size={14} />
                    </a>
                  </span>
                </div>
                <span className="share-link-meta" aria-live="polite">
                  {copied ? 'Copied' : 'Anyone with this link can open it, subject to the rules above.'}
                </span>
              </div>
            </div>
          )}

          <div className="share-foot share-foot-create">
            <span className="muted share-foot-note">
              <Ban size={13} /> Revoke any time · every access is logged
            </span>
            <div className="link-modal-actions">
              <button type="button" className="btn btn-white" onClick={requestClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy || !docId || (editing && !dirty)}>
                {busy ? <Loader2 size={14} className="spin" /> : editing ? <Check size={14} /> : <Link2 size={14} />}
                {busy ? (editing ? 'Applying...' : 'Creating...') : editing ? 'Apply changes' : 'Create link'}
              </button>
            </div>
          </div>
        </form>

        {confirmDiscard && (
          <div className="link-discard-confirm" role="alertdialog" aria-modal="true" aria-labelledby="discard-title">
            <RotateCcw size={18} />
            <h3 id="discard-title" className="serif">Discard unsaved changes?</h3>
            <p>Your draft settings will be lost and the saved link stays as it is.</p>
            <div className="link-modal-actions">
              <button type="button" className="btn btn-white" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setConfirmDiscard(false)
                  onClose()
                }}
              >
                Discard changes
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
