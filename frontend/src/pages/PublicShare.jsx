import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import {
  Clock,
  Lock,
  Eye,
  EyeOff,
  Download,
  KeyRound,
  ArrowRight,
  ShieldCheck,
  Loader2,
  AlertCircle,
  FileText,
  Ban,
  Power,
  Printer,
  FileQuestion,
  PencilLine,
} from 'lucide-react'
import Logo from '../components/Logo'
import DocumentEditor from '../components/DocumentEditor'
import TextPreview from '../components/preview/TextPreview'
import ImagePreview from '../components/preview/ImagePreview'
import MediaPreview from '../components/preview/MediaPreview'
import { publicShareApi } from '../lib/sharingApi'
import { describeFile, formatDescription, isEditableFormat, UNSUPPORTED_HELP } from '../lib/fileFormats'
import { formatFileSize } from '../lib/documentsApi'
import { formatDate } from '../lib/format'

const STATUS_COPY = {
  revoked: {
    icon: Ban,
    title: 'This link was revoked',
    body: 'The owner permanently revoked this share link. Ask them for a new one.',
  },
  expired: {
    icon: Clock,
    title: 'This link has expired',
    body: 'Share links stop working after their expiry time. Ask the owner for a fresh link.',
  },
  inactive: {
    icon: Power,
    title: 'This link is paused',
    body: 'The owner temporarily deactivated this link. It may be switched back on later.',
  },
  exhausted: {
    icon: Eye,
    title: 'View limit reached',
    body: 'This link reached the maximum number of views set by the owner.',
  },
}

export default function PublicShare() {
  const { token } = useParams()
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const [locked, setLocked] = useState(true)
  const [password, setPassword] = useState('')
  const [revealPassword, setRevealPassword] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockError, setUnlockError] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [preview, setPreview] = useState({ status: 'idle' })
  const [downloading, setDownloading] = useState(false)
  const [actionError, setActionError] = useState('')
  const [printNotice, setPrintNotice] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [permissionNotice, setPermissionNotice] = useState('')
  const [identityOpen, setIdentityOpen] = useState(false)
  const [identityForm, setIdentityForm] = useState({ name: '', email: '' })
  const [identity, setIdentity] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('docvault-share-identity') || 'null')
    } catch {
      return null
    }
  })
  const objectUrl = useRef('')
  const metaRef = useRef(null)

  const format = meta
    ? describeFile({
        original_filename:
          meta.original_filename ||
          `${meta.document_name}.${meta.document_file_type || 'bin'}`,
        mime_type: meta.document_mime_type,
        file_type: meta.document_file_type,
      })
    : null
  const blocked = meta && meta.status !== 'active'
  const canDownload = Boolean(meta?.can_download ?? meta?.allow_download)
  const canPrint = Boolean(meta?.can_print ?? meta?.allow_print)
  const needsPassword = Boolean(meta?.requires_password)
  // The recipient only ever sees the password screen — never the document
  // name, preview or size — until the link is unlocked.
  const passwordScreen = Boolean(needsPassword && locked)
  const canEdit = Boolean(meta?.can_edit ?? (meta?.access_type === 'edit'))
  const canEditContent = Boolean(
    canEdit &&
      !meta?.watermark_enabled &&
      format &&
      isEditableFormat(format),
  )

  useEffect(() => {
    let robots = document.querySelector('meta[name="robots"]')
    const created = !robots
    if (!robots) {
      robots = document.createElement('meta')
      robots.setAttribute('name', 'robots')
      document.head.appendChild(robots)
    }
    const previous = robots.getAttribute('content')
    robots.setAttribute('content', 'noindex, nofollow')
    return () => {
      if (created) robots.remove()
      else if (previous !== null) robots.setAttribute('content', previous)
      else robots.removeAttribute('content')
    }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    publicShareApi
      .meta(token)
      .then((data) => {
        if (!active) return
        metaRef.current = data
        setMeta(data)
        setLocked(Boolean(data.requires_password && !data.unlocked))
      })
      .catch((err) => {
        if (!active) return
        if ([404, 410, 403].includes(err.status)) {
          setUnavailable(true)
          return
        }
        setLoadError(
          err.status === 429
            ? 'Too many requests. Try again in a few minutes.'
            : err.message || 'Could not open this link.',
        )
      })
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [token])

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    },
    [],
  )

  async function loadPreview(access) {
    if (!meta || !format) return
    setPreview({ status: 'loading' })
    setActionError('')
    try {
      if (format.kind === 'unsupported') {
        setPreview({ status: 'ready', kind: 'unsupported' })
        return
      }
      if (format.kind === 'office') {
        const data = await publicShareApi.text(token, access)
        setPreview({
          status: 'ready',
          kind: 'office',
          office: { text: data?.text || '', truncated: Boolean(data?.truncated) },
        })
        return
      }
      const blob = await publicShareApi.file(token, { accessToken: access })
      const typed =
        format.kind === 'pdf' ? new Blob([blob], { type: 'application/pdf' }) : blob
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
      objectUrl.current = URL.createObjectURL(typed)
      setPreview({
        status: 'ready',
        kind: format.kind,
        url: objectUrl.current,
        blob,
        language: format.language,
      })
    } catch (err) {
      if (err.status === 401) {
        setLocked(true)
        setUnlockError('Enter the share password to continue.')
        setPreview({ status: 'idle' })
      } else {
        const watermarked = Boolean(meta.watermark_enabled)
        setPreview({
          status: 'error',
          message:
            err.status === 415 && watermarked
              ? 'This file type cannot be watermarked for preview. Download the watermarked file instead.'
              : err.message || 'The document could not be opened.',
        })
      }
    }
  }

  useEffect(() => {
    if (!meta || blocked || locked) return
    if (preview.status !== 'idle') return
    loadPreview(accessToken)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta, blocked, locked])

  // Permissions are read from the database on every refresh. Keep an already
  // open page in step and hide actions as soon as the owner removes them.
  useEffect(() => {
    if (!meta || blocked || locked) return undefined
    let active = true
    async function refresh() {
      try {
        const fresh = await publicShareApi.meta(token, accessToken)
        if (!active) return
        if (fresh.status !== 'active') {
          setUnavailable(true)
          return
        }
        if (fresh.requires_password && !fresh.unlocked) {
          // The owner changed, cleared or re-enabled the password: the unlock
          // this page holds no longer counts, so ask again.
          metaRef.current = fresh
          setMeta(fresh)
          setAccessToken('')
          setPreview({ status: 'idle' })
          setLocked(true)
          return
        }
        const previous = metaRef.current
        if (previous) {
          const removed =
            (previous.can_download && !fresh.can_download) ||
            (previous.can_print && !fresh.can_print) ||
            (previous.can_edit && !fresh.can_edit)
          if (removed) {
            setPermissionNotice("The owner updated this link's permissions.")
          }
          if (
            previous.watermark_enabled !== fresh.watermark_enabled ||
            previous.watermark_text !== fresh.watermark_text ||
            previous.watermark_style !== fresh.watermark_style ||
            previous.watermark_opacity !== fresh.watermark_opacity
          ) {
            setPreview({ status: 'idle' })
          }
          if (fresh.edit_count !== previous.edit_count) setPreview({ status: 'idle' })
        }
        metaRef.current = fresh
        setMeta(fresh)
      } catch {
        // A transient failure must not throw away the currently open document.
      }
    }
    const timer = window.setInterval(refresh, 30_000)
    function onVisible() {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [meta?.token, blocked, locked, token, accessToken])

  // When printing is not granted, hide the native PDF controls, swallow
  // Ctrl/Cmd+P and blank the printed page, so browser printing is not a way
  // around the owner's permission.
  useEffect(() => {
    if (!identityOpen) return undefined
    function onKey(event) {
      if (event.key === 'Escape') setIdentityOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [identityOpen])

  useEffect(() => {
    if (!meta || canPrint) return undefined
    function onKey(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        event.stopPropagation()
        setPrintNotice(true)
        window.setTimeout(() => setPrintNotice(false), 2600)
      }
    }
    document.addEventListener('keydown', onKey, true)
    document.body.classList.add('print-blocked')
    document.documentElement.classList.add('print-blocked')
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.classList.remove('print-blocked')
      document.documentElement.classList.remove('print-blocked')
    }
  }, [meta, canPrint])

  async function unlock(event) {
    event?.preventDefault()
    setUnlocking(true)
    setUnlockError('')
    try {
      const result = await publicShareApi.unlock(token, password)
      // Re-read the link with the fresh unlock so the real document metadata
      // (and the password-free state) comes from the server, not the guess.
      const fresh = await publicShareApi.meta(token, result.access_token)
      metaRef.current = fresh
      setMeta(fresh)
      setAccessToken(result.access_token)
      setLocked(Boolean(fresh.requires_password && !fresh.unlocked))
      setPreview({ status: 'idle' })
      setPassword('')
      setRevealPassword(false)
      setUnlockError('')
    } catch (err) {
      if ([404, 410, 403].includes(err.status)) {
        setUnavailable(true)
        return
      }
      setUnlockError(
        err.status === 429
          ? 'Too many attempts. Please try again later.'
          : err.status === 401
            ? 'Incorrect password. Please try again.'
            : err.message || 'Incorrect password. Please try again.',
      )
    } finally {
      setUnlocking(false)
    }
  }

  function fileName() {
    return (
      meta?.original_filename ||
      `${meta?.document_name || 'document'}.${meta?.document_file_type || 'bin'}`
    )
  }

  async function printDocument() {
    if (!canPrint) return
    setActionError('')
    try {
      await publicShareApi.print(token, accessToken)
      // Print the document itself, not the surrounding page. For PDFs the
      // browser's viewer lives in an iframe and must be printed through its
      // own content window, otherwise only the visible page (or a blank frame)
      // is sent to the printer. Fall back to window.print() for other types.
      const frame = document.querySelector('.public-frame')
      if (frame && typeof frame.contentWindow?.print === 'function') {
        try {
          frame.contentWindow.focus()
          frame.contentWindow.print()
          return
        } catch {
          /* Fall through to printing the host page. */
        }
      }
      window.print()
    } catch (err) {
      setActionError(
        err.status === 403
          ? 'Printing is disabled for this link.'
          : err.message || 'Printing could not be started.',
      )
    }
  }

  function openEditor() {
    if (!canEditContent || locked) return
    if (!identity?.name || !identity?.email) {
      setIdentityForm({ name: identity?.name || '', email: identity?.email || '' })
      setIdentityOpen(true)
      return
    }
    setEditorOpen(true)
  }

  function saveIdentity(event) {
    event.preventDefault()
    const name = identityForm.name.trim()
    const email = identityForm.email.trim()
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return
    const value = { name, email }
    localStorage.setItem('docvault-share-identity', JSON.stringify(value))
    setIdentity(value)
    setIdentityOpen(false)
    setEditorOpen(true)
  }

  async function download() {
    if (!canDownload) return
    setDownloading(true)
    setActionError('')
    try {
      const blob = await publicShareApi.file(token, { accessToken, download: true })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileName()
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch (err) {
      if ([404, 410, 403].includes(err.status)) {
        setUnavailable(true)
        return
      }
      setActionError(
        err.status === 429
          ? 'Too many requests. Try again in a few minutes.'
          : err.message || 'The download could not be completed.',
      )
    } finally {
      setDownloading(false)
    }
  }

  if (loading) {
    return (
      <div className="public-page">
        <div className="public-state">
          <Loader2 size={22} className="spin" />
          <h1 className="serif">Opening shared document…</h1>
        </div>
      </div>
    )
  }

  if (unavailable) {
    return (
      <div className="public-page">
        <div className="public-state">
          <Ban size={24} />
          <h1 className="serif">This link is no longer available</h1>
          <p>
            The owner may have revoked it, it may have expired, or the document may have
            been removed. Ask for a new link.
          </p>
          <Link to="/" className="btn btn-primary">
            Go to DocVault <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    )
  }

  if (!meta) {
    return (
      <div className="public-page">
        <div className="public-state">
          <AlertCircle size={24} />
          <h1 className="serif">We could not open this link</h1>
          <p>{loadError || 'The link is invalid.'}</p>
          <Link to="/" className="btn btn-primary">
            Go to DocVault <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    )
  }

  if (blocked) {
    const copy = STATUS_COPY[meta.status] || STATUS_COPY.expired
    const Icon = copy.icon
    return (
      <div className="public-page">
        <header className="public-header">
          <div className="public-brand">
            <Logo />
            <span className="public-divider" />
            <span className="public-title">
              <strong>{meta.owner_name}</strong> shared a document with you
            </span>
          </div>
        </header>
        <div className="public-state">
          <span className="public-state-icon">
            <Icon size={24} />
          </span>
          <h1 className="serif">{copy.title}</h1>
          <p>{copy.body}</p>
          <Link to="/signup" className="btn btn-primary">
            Keep your own documents safe <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    )
  }

  const passwordForm = (
    <form className="public-lock" onSubmit={unlock} noValidate>
      <span className="public-lock-icon">
        <KeyRound size={22} />
      </span>
      <h2 className="serif">This link is password protected</h2>
      <p>Enter the password the owner shared with you to open the document.</p>
      <div className="public-lock-row">
        <label className="sr-only" htmlFor="share-unlock-password">
          Share password
        </label>
        <input
          id="share-unlock-password"
          type={revealPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value.toUpperCase())}
          placeholder="BHAG1998"
          style={{ textTransform: 'uppercase' }}
          autoFocus
          autoComplete="off"
          aria-invalid={Boolean(unlockError)}
          aria-describedby={unlockError ? 'share-unlock-error' : undefined}
        />
        <button
          type="button"
          className="icon-btn public-lock-eye"
          onClick={() => setRevealPassword((value) => !value)}
          aria-label={revealPassword ? 'Hide password' : 'Show password'}
          aria-pressed={revealPassword}
        >
          {revealPassword ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button className="btn btn-primary" type="submit" disabled={unlocking}>
          {unlocking ? (
            <>
              <Loader2 size={14} className="spin" /> Checking...
            </>
          ) : (
            <>
              <Lock size={14} /> Unlock
            </>
          )}
        </button>
      </div>
      {unlockError && (
        <p className="public-lock-error" id="share-unlock-error" role="alert">
          <AlertCircle size={13} /> {unlockError}
        </p>
      )}
    </form>
  )

  if (passwordScreen) {
    // Password screen only: no document name, owner, size or preview is
    // rendered — or even sent by the server — before the unlock.
    return (
      <div className="public-page public-page-locked">
        <header className="public-header">
          <div className="public-brand">
            <Logo />
            <span className="public-divider" />
            <span className="public-title">A document has been shared with you</span>
          </div>
        </header>
        <main className="public-lock-main">{passwordForm}</main>
        <footer className="public-footer">
          <span>
            Every open, edit and download is logged for the owner. Revoking the link
            stops access immediately.
          </span>
          <div>
            <a href="#report">Report this link</a>
            <a href="#privacy">Privacy</a>
            <a href="#terms">Terms</a>
          </div>
        </footer>
      </div>
    )
  }

  const previewBody = () => {
    if (locked) {
      return passwordForm
    }

    if (preview.status === 'loading' || preview.status === 'idle') {
      return (
        <div className="public-state inline">
          <Loader2 size={20} className="spin" />
          <p>Decrypting your copy…</p>
        </div>
      )
    }

    if (preview.status === 'error') {
      return (
        <div className="public-state inline">
          <AlertCircle size={20} />
          <strong>Preview unavailable</strong>
          <p>{preview.message}</p>
          {canDownload && (
            <button className="btn btn-primary" onClick={download} disabled={downloading}>
              <Download size={14} /> Download original
            </button>
          )}
        </div>
      )
    }

    if (preview.kind === 'pdf' && preview.url) {
      return (
        <iframe
          className="public-frame"
          src={`${preview.url}#page=1&toolbar=${canPrint ? 1 : 0}&navpanes=0&statusbar=0`}
          title={meta.document_name}
        />
      )
    }

    if (preview.kind === 'image' && preview.url) {
      return <ImagePreview key={preview.url} src={preview.url} fileName={fileName()} />
    }

    if ((preview.kind === 'video' || preview.kind === 'audio') && preview.url) {
      return (
        <MediaPreview
          key={preview.url}
          kind={preview.kind}
          src={preview.url}
          fileName={fileName()}
        />
      )
    }

    if (preview.kind === 'text' && preview.blob) {
      return (
        <TextPreview
          key={preview.url}
          blob={preview.blob}
          fileName={fileName()}
          language={preview.language}
          isJson={preview.language === 'json'}
        />
      )
    }

    if (preview.kind === 'office' && preview.office) {
      return (
        <TextPreview
          key={`office-${meta.token}`}
          text={preview.office.text}
          externalTruncated={preview.office.truncated}
          fileName={fileName()}
          language={null}
          note={`Text extracted from ${format.label}. Layout and images are not reproduced — the original stays with the owner.`}
        />
      )
    }

    return (
      <div className="public-state inline">
        <FileQuestion size={26} />
        <h2 className="serif">No in-browser preview for this format</h2>
        <p>
          {formatDescription({ original_filename: fileName(), mime_type: meta.document_mime_type })} files need a
          desktop app. {UNSUPPORTED_HELP}
        </p>
        {canDownload ? (
          <button className="btn btn-primary" onClick={download} disabled={downloading}>
            <Download size={14} /> Download original
          </button>
        ) : (
          <p className="muted">The owner has disabled downloads for this link.</p>
        )}
      </div>
    )
  }

  return (
    <div className="public-page">
      <header className="public-header">
        <div className="public-brand">
          <Logo />
          <span className="public-divider" />
          <span className="public-title">
            <strong>{meta.owner_name}</strong> shared “
            <span data-no-translate>{meta.document_name}</span>” with you
          </span>
        </div>
        <div className="public-pills">
          {meta.expires_at && (
            <span className="pill amber big">
              <Clock size={12} /> Link expires {formatDate(meta.expires_at)}
            </span>
          )}
          <span className="pill outline big">
            <Lock size={12} /> AES-256 encrypted
          </span>
          {meta.watermark_enabled && (
            <span className="pill outline big">
              <ShieldCheck size={12} /> Watermarked
            </span>
          )}
        </div>
      </header>

      <main className="public-main">
        <section className="panel public-viewer">
          <div className="public-toolbar">
            <span className="public-filename" data-no-translate>
              <FileText size={14} /> {fileName()} · {formatFileSize(meta.document_size)}
            </span>
            <div className="public-toolbar-actions">
              {canEditContent && !locked && (
                <button className="btn btn-white btn-sm" onClick={openEditor}>
                  <PencilLine size={13} /> Edit
                </button>
              )}
              {canPrint ? (
                <button className="btn btn-white btn-sm" onClick={printDocument}>
                  <Printer size={13} /> Print
                </button>
              ) : (
                <span className="download-off">
                  <Printer size={14} /> Printing off
                </span>
              )}
              {canDownload ? (
                <button className="btn btn-white btn-sm" onClick={download} disabled={downloading}>
                  {downloading ? <Loader2 size={13} className="spin" /> : <Download size={13} />} Download
                </button>
              ) : (
                <span className="download-off">
                  <Ban size={14} /> Download off
                </span>
              )}
            </div>
          </div>

          <div className={locked ? '' : 'public-canvas public-canvas-live'}>{previewBody()}</div>
          {actionError && (
            <p className="public-action-error" aria-live="polite">
              <AlertCircle size={13} /> {actionError}
            </p>
          )}
          {permissionNotice && (
            <p className="permission-notice" role="status" aria-live="polite">
              <AlertCircle size={13} /> {permissionNotice}
            </p>
          )}
        </section>

        <aside className="public-side">
          <section className="panel public-card">
            <div className="eyebrow">SHARED BY</div>
            <div className="shared-by">
              <span className="avatar">
                {meta.owner_name
                  .split(' ')
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <div>
                <strong>{meta.owner_name}</strong>
                <span>
                  <ShieldCheck size={11} /> Verified DocVault account
                </span>
              </div>
            </div>
          </section>

          <section className="panel public-card">
            <div className="eyebrow">WHAT YOU CAN DO</div>
            <div className="permission-row">
              <span>
                <Eye size={14} /> View document
              </span>
              <span className="green-text">Allowed</span>
            </div>
            <div className="permission-row">
              <span>
                <Download size={14} /> Download
              </span>
              <span className={canDownload ? 'green-text' : 'muted'}>
                {canDownload ? 'Allowed' : 'Off'}
              </span>
            </div>
            <div className="permission-row">
              <span>
                <PencilLine size={14} /> Edit content
              </span>
              <span className={canEdit ? 'green-text' : 'muted'}>
                {canEdit ? 'Allowed' : 'Off'}
              </span>
            </div>
            <div className="permission-row">
              <span>
                <Printer size={14} /> Print
              </span>
              <span className={canPrint ? 'green-text' : 'muted'}>
                {canPrint ? 'Allowed' : 'Off'}
              </span>
            </div>
            <div className="permission-row">
              <span>
                <KeyRound size={14} /> Password
              </span>
              <span className={needsPassword ? 'green-text' : 'muted'}>
                {needsPassword ? (locked ? 'Required' : 'Entered') : 'Not required'}
              </span>
            </div>
            <div className="permission-row">
              <span>
                <Clock size={14} /> Link expires
              </span>
              <span className="muted">{meta.expires_at ? formatDate(meta.expires_at) : 'Never'}</span>
            </div>
            <div className="permission-row">
              <span>
                <Eye size={14} /> Views
              </span>
              <span className="muted">
                {meta.view_count}
                {meta.max_views ? ` of ${meta.max_views}` : ' · no limit'}
              </span>
            </div>
            <div className="permission-row">
              <span>
                <ShieldCheck size={14} /> Watermark
              </span>
              <span className={meta.watermark_enabled ? 'green-text' : 'muted'}>
                {meta.watermark_enabled ? 'On' : 'Off'}
              </span>
            </div>
          </section>

          <section className="public-cta">
            <h2 className="serif">Keep your own documents just as safe</h2>
            <p>Store, track expiry dates and share with a password or restricted link. Free for 30 GB.</p>
            <Link to="/signup" className="btn btn-primary">
              Create a free vault <ArrowRight size={14} />
            </Link>
          </section>
        </aside>
      </main>

      <footer className="public-footer">
        <span>
          <strong>{canEdit ? 'Editable view.' : 'Read-only view.'}</strong> Every open, edit and download
          is logged for the owner. Revoking the link stops access immediately.
        </span>
        <div>
          <a href="#report">Report this link</a>
          <a href="#privacy">Privacy</a>
          <a href="#terms">Terms</a>
        </div>
      </footer>

      {printNotice && (
        <div className="print-toast">
          <Ban size={14} /> Printing is disabled by the document owner.
        </div>
      )}

      {editorOpen &&
        createPortal(
          <div className="modal-overlay" onMouseDown={() => setEditorOpen(false)}>
            <div
              className="share-modal public-editor fade-up"
              onMouseDown={(event) => event.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Edit shared document"
            >
              <DocumentEditor
                embedded
                title={meta.document_name}
                subtitle="Your edits are saved as a new version in the owner's vault."
                loader={() => publicShareApi.editor(token, accessToken, identity)}
                saver={(payload) =>
                  publicShareApi.saveEditor(token, accessToken, payload, identity)
                }
                onClose={() => setEditorOpen(false)}
                onSaved={() => {
                  setPreview({ status: 'idle' })
                  publicShareApi
                    .meta(token)
                    .then((data) => {
                      metaRef.current = data
                      setMeta(data)
                    })
                    .catch(() => {})
                }}
              />
            </div>
          </div>,
          document.body,
        )}

      {identityOpen &&
        createPortal(
          <div className="modal-overlay" onMouseDown={() => setIdentityOpen(false)}>
            <div
              className="share-modal fade-up public-identity"
              role="dialog"
              aria-modal="true"
              aria-labelledby="identity-title"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="share-head">
                <span className="doc-avatar">
                  <PencilLine size={18} />
                </span>
                <div className="share-title">
                  <h2 id="identity-title" className="serif">
                    Identify yourself to edit
                  </h2>
                  <p>Every change is saved as a new version with your name on it.</p>
                </div>
              </div>
              <form className="share-body" onSubmit={saveIdentity}>
                <label className="content-field">
                  <span>YOUR NAME</span>
                  <input
                    value={identityForm.name}
                    onChange={(event) =>
                      setIdentityForm((value) => ({ ...value, name: event.target.value }))
                    }
                    placeholder="Your name"
                    maxLength={100}
                    autoFocus
                  />
                </label>
                <label className="content-field">
                  <span>EMAIL ADDRESS</span>
                  <input
                    type="email"
                    value={identityForm.email}
                    onChange={(event) =>
                      setIdentityForm((value) => ({ ...value, email: event.target.value }))
                    }
                    placeholder="you@example.com"
                    maxLength={200}
                  />
                </label>
                <p className="content-hint">
                  Your name and email are recorded with the new version for the owner.
                </p>
                <div className="share-foot">
                  <button type="button" className="btn btn-white" onClick={() => setIdentityOpen(false)}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={!identityForm.name.trim() || !identityForm.email.trim()}
                  >
                    Continue to edit
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
