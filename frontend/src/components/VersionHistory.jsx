import { useCallback, useEffect, useRef, useState } from 'react'
import {
  History,
  Download,
  Eye,
  RotateCcw,
  Trash2,
  Loader2,
  AlertCircle,
  UploadCloud,
} from 'lucide-react'
import { versionsApi } from '../lib/versionsApi'
import { formatDate } from '../lib/format'

function formatBytes(bytes) {
  if (!bytes) return '0 KB'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export default function VersionHistory({
  publicId,
  compact = false,
  onChanged,
  onPreview,
  previewVersionNumber = null,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [uploading, setUploading] = useState(false)
  const [confirming, setConfirming] = useState('')
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await versionsApi.list(publicId)
      setData(result)
    } catch (err) {
      setError(err.message || 'Could not load version history.')
    } finally {
      setLoading(false)
    }
  }, [publicId])

  useEffect(() => {
    load()
  }, [load])

  async function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploading(true)
    setError('')
    try {
      await versionsApi.upload(publicId, file, `Uploaded ${file.name}`)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err.message || 'That version could not be uploaded.')
    } finally {
      setUploading(false)
    }
  }

  async function restore(version) {
    setBusy(`restore-${version.version_number}`)
    setError('')
    try {
      await versionsApi.restore(publicId, version.version_number)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err.message || 'That version could not be restored.')
    } finally {
      setBusy('')
    }
  }

  async function remove(version) {
    if (confirming !== version.version_number) {
      setConfirming(version.version_number)
      window.setTimeout(() => setConfirming(''), 4000)
      return
    }
    setBusy(`delete-${version.version_number}`)
    setError('')
    try {
      await versionsApi.remove(publicId, version.version_number)
      setConfirming('')
      await load()
      onChanged?.()
    } catch (err) {
      setError(err.message || 'That version could not be deleted.')
    } finally {
      setBusy('')
    }
  }

  if (loading) {
    return (
      <div className="version-state">
        <Loader2 size={16} className="spin" /> Loading version history…
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="version-state error">
        <AlertCircle size={16} /> {error}
        <button className="btn btn-white btn-sm" onClick={load}>
          Try again
        </button>
      </div>
    )
  }

  const versions = data?.versions || []

  return (
    <div className={`version-history ${compact ? 'compact' : ''}`}>
      <div className="version-head">
        <span className="panel-title">
          <History size={14} /> Version history · {data?.total ?? versions.length}
        </span>
      </div>

      {error && (
        <div className="upload-error" role="alert">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      <div className="version-list">
        {versions.map((version) => (
          <div
            className={`version-row ${version.is_current ? 'current' : ''} ${
              previewVersionNumber === version.version_number ? 'previewing' : ''
            }`}
            key={version.version_number}
          >
            <span className="version-badge">v{version.version_number}</span>
            <div className="version-copy">
              <strong>
                {version.note || `Version ${version.version_number}`}
                {version.is_current && <span className="pill small green version-current">Current</span>}
              </strong>
              <small>
                {formatBytes(version.content_length)} · {version.created_at ? formatDate(version.created_at) : 'unknown date'}
                {version.original_filename ? ` · ${version.original_filename}` : ''}
              </small>
            </div>
            <div className="version-actions">
              {onPreview && (
                <button
                  className="icon-btn bare"
                  title="Preview this version without restoring it"
                  onClick={() => onPreview(version)}
                >
                  <Eye size={14} />
                </button>
              )}
              <a
                className="icon-btn bare"
                href={versionsApi.downloadUrl(publicId, version.version_number)}
                title="Download this version"
              >
                <Download size={14} />
              </a>
              {!version.is_current && (
                <>
                  <button
                    className="icon-btn bare"
                    title="Restore as a new version"
                    disabled={busy === `restore-${version.version_number}`}
                    onClick={() => restore(version)}
                  >
                    {busy === `restore-${version.version_number}` ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <RotateCcw size={14} />
                    )}
                  </button>
                  <button
                    className={`revoke-link ${confirming === version.version_number ? 'confirming' : ''}`}
                    title="Delete this version permanently"
                    disabled={busy === `delete-${version.version_number}`}
                    onClick={() => remove(version)}
                  >
                    <Trash2 size={12} /> {confirming === version.version_number ? 'Confirm' : 'Delete'}
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="version-upload">
        <input ref={fileRef} type="file" hidden onChange={upload} />
        <button
          className="btn btn-white btn-sm"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? <Loader2 size={13} className="spin" /> : <UploadCloud size={13} />} Upload new version
        </button>
        <span className="muted version-hint">
          Replacing never erases history. Restores create a new current version.
        </span>
      </div>
    </div>
  )
}
