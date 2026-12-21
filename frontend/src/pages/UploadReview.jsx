import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import {
  X,
  Check,
  UploadCloud,
  ShieldCheck,
  LockKeyhole,
  CalendarClock,
  ArrowRight,
  Loader2,
  AlertCircle,
  History,
  CopyPlus,
  FilePlus2,
} from 'lucide-react'
import Logo from '../components/Logo'
import FileTypeIcon from '../components/FileTypeIcon'
import { useUI } from '../ui'
import { formatDate } from '../lib/format'
import { expiryLabel, expiryTone } from '../lib/expiry'
import {
  documentsApi,
  formatFileSize,
  UPLOAD_MAX_BYTES,
} from '../lib/documentsApi'
import { describeFile } from '../lib/fileFormats'

function todayISO() {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

function blankFields() {
  return {
    name: '',
    category: '',
    // The issue date defaults to the upload day; it stays editable.
    issueDate: todayISO(),
    expiryDate: '',
    description: '',
  }
}

export default function UploadReview() {
  const navigate = useNavigate()
  const { notify } = useUI()
  const fileRef = useRef(null)
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const pickedFormat = file
    ? describeFile({ original_filename: file.name, mime_type: file.type })
    : null
  const [fields, setFields] = useState(blankFields)
  const [categories, setCategories] = useState([])
  const [dragOver, setDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [duplicate, setDuplicate] = useState(null)
  const [preflight, setPreflight] = useState([])
  const [preflightChecking, setPreflightChecking] = useState(false)
  const [allowSeparate, setAllowSeparate] = useState(false)
  const activeFile = useRef('')

  useEffect(() => {
    documentsApi
      .categories()
      .then((rows) => setCategories(Array.isArray(rows) ? rows : []))
      .catch(() => setCategories([]))
  }, [])

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    },
    [previewUrl],
  )

  const step = result ? 3 : file ? 2 : 1
  const expiryDays = fields.expiryDate ? expiryTone(fields.expiryDate) : null

  function chooseFile(next) {
    if (!next) return
    setError('')
    // The type is decided by the server from the file's own bytes, so every
    // format DocVault can store and preview is accepted here without the UI
    // keeping a second, drift-prone list of extensions.
    if (next.size > UPLOAD_MAX_BYTES) {
      setError(`That file is ${formatFileSize(next.size)}. The limit is 25 MB.`)
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    if (next.size === 0) {
      setError('That file is empty.')
      return
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    const pickedKind = describeFile({
      original_filename: next.name,
      mime_type: next.type,
    })
    setPreviewUrl(pickedKind.kind === 'image' ? URL.createObjectURL(next) : '')
    if (fileRef.current) fileRef.current.value = ''
    setFile(next)
    setResult(null)
    setProgress(0)
    setPreflight([])
    setAllowSeparate(false)
    activeFile.current = next.name
    setFields((current) => ({
      ...current,
      name: current.name || next.name.replace(/\.[^.]+$/, '').slice(0, 120),
    }))
    checkExisting(next)
  }

  async function checkExisting(picked) {
    if (!picked || !window.crypto?.subtle) return
    const name = picked.name
    setPreflightChecking(true)
    try {
      const buffer = await picked.arrayBuffer()
      const digest = await window.crypto.subtle.digest('SHA-256', buffer)
      const checksum = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
      const found = await documentsApi.duplicates({ filename: name, checksum })
      if (activeFile.current === name) setPreflight(found?.matches || [])
    } catch {
      // A pre-flight lookup is best effort; the upload endpoint still guards duplicates.
    } finally {
      if (activeFile.current === name) setPreflightChecking(false)
    }
  }

  function clearFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl('')
    setFile(null)
    setProgress(0)
    setPreflight([])
    setPreflightChecking(false)
    setAllowSeparate(false)
    activeFile.current = ''
    if (fileRef.current) fileRef.current.value = ''
  }

  const set = (key) => (e) => setFields((current) => ({ ...current, [key]: e.target.value }))

  function buildBody({ allowDuplicate = false, asVersionOf = '' } = {}) {
    const body = new FormData()
    body.append('file', file)
    // Appending a version never rewrites the existing document's details: the
    // form defaults belong to a new upload, not to the document being versioned.
    if (asVersionOf) {
      body.append('as_version_of', asVersionOf)
      return body
    }
    body.append('name', fields.name.trim())
    if (fields.category) body.append('category', fields.category)
    if (fields.issueDate) body.append('issue_date', fields.issueDate)
    if (fields.expiryDate) body.append('expiry_date', fields.expiryDate)
    if (fields.description.trim()) body.append('description', fields.description.trim())
    if (allowDuplicate) body.append('allow_duplicate', 'true')
    return body
  }

  async function runUpload(options = {}) {
    setUploading(true)
    setProgress(0)
    setError('')
    try {
      const document = await documentsApi.upload(buildBody(options), setProgress)
      setDuplicate(null)
      setPreflight([])
      setAllowSeparate(false)
      setResult(document)
      notify(options.asVersionOf ? 'Added as a new version of the existing document' : 'Document uploaded and filed')
    } catch (err) {
      if (err.status === 409 && err.payload?.detail?.code === 'duplicate_document') {
        setDuplicate({ matches: err.payload.detail.matches || [] })
      } else {
        setError(err.message || 'The upload failed. Please try again.')
      }
    } finally {
      setUploading(false)
    }
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!file) {
      setError('Choose a document to upload first.')
      return
    }
    if (!fields.name.trim()) {
      setError('Give this document a name so you can find it later.')
      return
    }
    if (!fields.category) {
      setError('Choose a category — every document must be filed in one.')
      return
    }
    if (!fields.expiryDate) {
      setError('An expiry date is required so DocVault can alert you before this document lapses.')
      return
    }
    if (fields.issueDate && fields.issueDate > fields.expiryDate) {
      setError('The issue date cannot be after the expiry date.')
      return
    }

    await runUpload({ allowDuplicate: allowSeparate })
  }

  return (
    <div className="upload-page">
      <header className="upload-header">
        <Link to="/app/dashboard" className="upload-logo">
          <Logo />
        </Link>
        <div className="upload-crumb">
          <span>Upload</span>
          <span className="sep">/</span>
          <strong>{result ? result.name : file ? file.name : 'New document'}</strong>
        </div>

        <div className="upload-steps">
          <span className={step > 1 ? 'step-done' : 'step-current'}>
            <span className={`step-circle ${step > 1 ? 'done' : 'current'}`}>
              {step > 1 ? <Check size={11} /> : 1}
            </span>
            Upload
          </span>
          <span className="step-line" />
          <span className={step === 2 ? 'step-current' : step > 2 ? 'step-done' : 'step-todo'}>
            <span className={`step-circle ${step === 2 ? 'current' : step > 2 ? 'done' : ''}`}>
              {step > 2 ? <Check size={11} /> : 2}
            </span>
            Details
          </span>
          <span className="step-line" />
          <span className={step === 3 ? 'step-current' : 'step-todo'}>
            <span className={`step-circle ${step === 3 ? 'done' : ''}`}>
              {step === 3 ? <Check size={11} /> : 3}
            </span>
            Filed
          </span>
        </div>

        <button
          className="icon-btn close-upload"
          onClick={() => navigate('/app/dashboard')}
          aria-label="Close upload"
        >
          <X size={17} />
        </button>
      </header>

      {result ? (
        <div className="upload-success">
          <div className="success-card">
            <span className="success-mark">
              <Check size={30} />
            </span>
            <span className="eyebrow">FILED · AES-256 ENCRYPTED</span>
            <h1 className="serif">Your document is safe.</h1>
            <p>
              {result.name} is encrypted and stored in your private vault. DocVault will track its
              expiry and remind you before it lapses.
            </p>

            <dl className="success-meta">
              <div>
                <dt>Category</dt>
                <dd>{result.category || 'Uncategorised'}</dd>
              </div>
              <div>
                <dt>Expires</dt>
                <dd>{formatDate(`${result.expiry_date}T00:00:00`)}</dd>
              </div>
              <div>
                <dt>File</dt>
                <dd>{formatFileSize(result.file_size_bytes)}</dd>
              </div>
            </dl>

            <div className="success-actions">
              <button className="btn btn-primary" onClick={() => navigate('/app/dashboard')}>
                Go to dashboard <ArrowRight size={14} />
              </button>
              <button
                className="btn btn-white"
                onClick={() => {
                  setResult(null)
                  clearFile()
                  setFields(blankFields())
                }}
              >
                Upload another
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="upload-body upload-body-real">
          <section className="upload-left">
            <div
              className={`upload-drop ${dragOver ? 'dragover' : ''} ${file ? 'has-file' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                chooseFile(e.dataTransfer.files?.[0])
              }}
              onClick={() => !file && fileRef.current?.click()}
              role={file ? undefined : 'button'}
              tabIndex={file ? -1 : 0}
              onKeyDown={(e) => {
                if (!file && (e.key === 'Enter' || e.key === ' ')) fileRef.current?.click()
              }}
            >
              <input
                ref={fileRef}
                type="file"
                hidden
                onChange={(e) => chooseFile(e.target.files?.[0])}
              />

              {file ? (
                <div className="file-picked">
                  {previewUrl ? (
                    <img className="file-preview" src={previewUrl} alt="" />
                  ) : (
                    <span className="file-preview file-preview-doc">
                      <FileTypeIcon
                        doc={{ original_filename: file.name, mime_type: file.type }}
                        size={44}
                        strokeWidth={1.3}
                      />
                      <small>{pickedFormat?.label || 'FILE'}</small>
                    </span>
                  )}
                  <div className="file-picked-copy">
                    <span className="eyebrow">READY TO UPLOAD</span>
                    <strong>{file.name}</strong>
                    <span className="file-picked-meta">
                      {formatFileSize(file.size)} · {pickedFormat?.label || 'FILE'}
                    </span>
                    <div className="file-picked-actions">
                      <button
                        type="button"
                        className="btn btn-white btn-sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          fileRef.current?.click()
                        }}
                      >
                        Replace file
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          clearFile()
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="upload-drop-empty">
                  <span className="upload-drop-icon">
                    <UploadCloud size={26} strokeWidth={1.6} />
                  </span>
                  <h2>Drop your document here</h2>
                  <p>or <span className="upload-drop-link">browse files</span> from your device</p>
                  <small>PDF, Office, images, text or media · up to 25 MB</small>
                </div>
              )}
            </div>

            <div className="security-strip">
              <span className="security-item">
                <ShieldCheck size={15} /> AES-256 encrypted before upload
              </span>
              <span className="security-item">
                <LockKeyhole size={15} /> Private folder · only you can open it
              </span>
            </div>

            {file && (
              <div className="upload-note">
                <h3>What happens when you file this?</h3>
                <ol>
                  <li>The file is encrypted on the server with your personal key.</li>
                  <li>Only the encrypted copy is written to your S3 folder.</li>
                  <li>The expiry date you set starts the reminder schedule.</li>
                </ol>
              </div>
            )}
          </section>

          <form className="upload-details" onSubmit={submit}>
            <div className="upload-details-scroll">
              <span className="eyebrow">DOCUMENT DETAILS</span>
              <h1 className="serif">Tell us about this document</h1>
              <p className="upload-sub">
                A clear name and an expiry date keep your vault searchable and your reminders accurate.
              </p>

              {error && (
                <div className="upload-error" role="alert">
                  <AlertCircle size={15} /> {error}
                </div>
              )}

              {preflightChecking && (
                <div className="duplicate-checking">
                  <Loader2 size={13} className="spin" /> Checking this file against your vault…
                </div>
              )}

              {!preflightChecking && preflight.length > 0 && (
                <div className="duplicate-banner" role="status">
                  <span className="duplicate-banner-icon">
                    <History size={17} />
                  </span>
                  <div className="duplicate-banner-copy">
                    <strong>This file is already in your vault</strong>
                    <p>
                      “{preflight[0].name}” has{' '}
                      {preflight[0].checksum_match ? 'exactly the same content' : 'the same filename'}.
                      Add this file as a new version, or keep it as a separate document.
                    </p>
                  </div>
                  <div className="duplicate-banner-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={uploading}
                      onClick={() => runUpload({ asVersionOf: preflight[0].public_id })}
                    >
                      <CopyPlus size={13} /> Add as new version
                    </button>
                    <button
                      type="button"
                      className="btn btn-white btn-sm"
                      disabled={uploading}
                      onClick={() => {
                        setAllowSeparate(true)
                        setPreflight([])
                        notify('This file will be saved as a separate document')
                      }}
                    >
                      <FilePlus2 size={13} /> Save as new file
                    </button>
                  </div>
                </div>
              )}

              <label className="field upload-field">
                <span>
                  Document name <em>*</em>
                </span>
                <input
                  value={fields.name}
                  onChange={set('name')}
                  placeholder="e.g. GST registration certificate"
                  maxLength={200}
                  autoComplete="off"
                />
              </label>

              <label className="field upload-field">
                <span>
                  Category <em>*</em>
                </span>
                <select
                  value={fields.category}
                  onChange={set('category')}
                  aria-required="true"
                >
                  <option value="" disabled>
                    Choose a category
                  </option>
                  {categories.map((category) => (
                    <option key={category.slug} value={category.slug}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="upload-field-row">
                <label className="field upload-field">
                  <span>Issue date</span>
                  <input type="date" value={fields.issueDate} onChange={set('issueDate')} />
                  <small>Defaults to today · change it if the document says otherwise</small>
                </label>

                <label className="field upload-field">
                  <span>
                    Expiry date <em>*</em>
                  </span>
                  <input
                    type="date"
                    value={fields.expiryDate}
                    onChange={set('expiryDate')}
                    required
                  />
                  <small>Required for expiry alerts</small>
                </label>
              </div>

              {fields.expiryDate && (
                <div className={`expiry-hint ${expiryDays || ''}`}>
                  <CalendarClock size={15} />
                  <span>
                    {expiryLabel(fields.expiryDate)}
                    {expiryDays === 'red'
                      ? ' You can still file the document; it will show as expired.'
                      : ' Reminders start 30 days before expiry.'}
                  </span>
                </div>
              )}

              <label className="field upload-field">
                <span>Notes</span>
                <textarea
                  value={fields.description}
                  onChange={set('description')}
                  rows={3}
                  maxLength={2000}
                  placeholder="Anything future-you should know: renewal portal, fee, reference number…"
                />
              </label>
            </div>

            <div className="upload-details-foot">
              {uploading ? (
                <div className="upload-progress">
                  <div className="upload-progress-head">
                    <span>
                      <Loader2 size={14} className="spin" /> Encrypting and uploading… {progress}%
                    </span>
                    <span className="mono">{progress < 90 ? 'AES-256' : 'FINALISING'}</span>
                  </div>
                  <div className="upload-progress-bar">
                    <span style={{ width: `${Math.max(4, progress)}%` }} />
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-white"
                    onClick={() => navigate('/app/dashboard')}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary upload-submit" disabled={!file}>
                    <LockKeyhole size={14} /> Encrypt &amp; file document
                  </button>
                </>
              )}
            </div>
          </form>
        </div>
      )}

      {duplicate &&
        createPortal(
          <div className="modal-overlay" onMouseDown={() => !uploading && setDuplicate(null)}>
          <div className="duplicate-modal fade-up" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <span className="duplicate-icon">
              <History size={20} />
            </span>
            <h2 className="serif">This file already exists</h2>
            <p>
              “{duplicate.matches[0]?.original_filename || file?.name}” matches{' '}
              {duplicate.matches[0]?.checksum_match ? 'an identical file' : 'a document'} already in your vault.
              Choose how to file it — nothing is overwritten either way.
            </p>

            {error && (
              <div className="upload-error" role="alert">
                <AlertCircle size={15} /> {error}
              </div>
            )}

            <div className="duplicate-list">
              {duplicate.matches.map((match) => (
                <div className="duplicate-row" key={match.public_id}>
                  <FileTypeIcon
                    doc={{ file_type: match.file_type, original_filename: match.original_filename }}
                    size={18}
                  />
                  <div className="duplicate-copy">
                    <strong>{match.name}</strong>
                    <small>
                      {match.original_filename} · {match.version_count} version{match.version_count === 1 ? '' : 's'}
                      {match.checksum_match ? ' · identical content' : ' · same filename'}
                    </small>
                  </div>
                </div>
              ))}
            </div>

            <div className="duplicate-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={uploading || !duplicate.matches[0]}
                onClick={() => runUpload({ asVersionOf: duplicate.matches[0].public_id })}
              >
                {uploading ? <Loader2 size={14} className="spin" /> : <CopyPlus size={14} />} Add as new version
              </button>
              <button
                type="button"
                className="btn btn-white"
                disabled={uploading}
                onClick={() => runUpload({ allowDuplicate: true })}
              >
                {uploading ? <Loader2 size={14} className="spin" /> : <FilePlus2 size={14} />} Upload as separate file
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={uploading}
                onClick={() => setDuplicate(null)}
              >
                Cancel
              </button>
            </div>
            <span className="duplicate-note">
              Adding a version keeps the document, its shares and its reminder history together.
            </span>
          </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
