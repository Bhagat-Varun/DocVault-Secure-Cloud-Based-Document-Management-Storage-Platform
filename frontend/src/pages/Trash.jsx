import { useEffect, useState } from 'react'
import { Trash2, RotateCcw, Loader2, AlertCircle, AlertTriangle } from 'lucide-react'
import AppShell from '../components/AppShell'
import FileTypeIcon from '../components/FileTypeIcon'
import { useUI } from '../ui'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { formatDate } from '../lib/format'

function daysLeft(purgeAt) {
  if (!purgeAt) return null
  const target = new Date(`${purgeAt}T23:59:59`)
  if (Number.isNaN(target.getTime())) return null
  return Math.max(0, Math.ceil((target.getTime() - Date.now()) / 86_400_000))
}

export default function Trash() {
  const { notify } = useUI()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [confirming, setConfirming] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const rows = await documentsApi.trash()
      setItems(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setError(err.message || 'Could not load your trash.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function restore(item) {
    setBusy(item.public_id)
    try {
      await documentsApi.restore(item.public_id)
      setItems((list) => list.filter((row) => row.public_id !== item.public_id))
      window.dispatchEvent(new Event('docvault:nav-changed'))
      notify(`${item.name} restored to your vault`)
    } catch (err) {
      notify(err.message || 'That document could not be restored.')
    } finally {
      setBusy('')
    }
  }

  async function purge(item) {
    if (confirming !== item.public_id) {
      setConfirming(item.public_id)
      return
    }
    setBusy(item.public_id)
    try {
      await documentsApi.purge(item.public_id)
      setItems((list) => list.filter((row) => row.public_id !== item.public_id))
      window.dispatchEvent(new Event('docvault:nav-changed'))
      notify('Document deleted permanently')
    } catch (err) {
      notify(err.message || 'That document could not be deleted.')
    } finally {
      setBusy('')
      setConfirming('')
    }
  }

  async function emptyTrash() {
    if (!confirmEmpty) {
      setConfirmEmpty(true)
      window.setTimeout(() => setConfirmEmpty(false), 5000)
      return
    }
    setBusy('all')
    try {
      const result = await documentsApi.emptyTrash()
      setItems([])
      window.dispatchEvent(new Event('docvault:nav-changed'))
      notify(`${result?.purged ?? 0} document${result?.purged === 1 ? '' : 's'} deleted permanently`)
    } catch (err) {
      notify(err.message || 'Could not empty the trash.')
    } finally {
      setBusy('')
      setConfirmEmpty(false)
    }
  }

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Trash</h1>
          <p className="page-sub">
            Deleted documents stay here for 30 days before they are purged forever.
          </p>
        </div>
        <div className="page-actions">
          <button
            className="btn btn-white"
            onClick={emptyTrash}
            disabled={items.length === 0 || busy === 'all'}
          >
            {busy === 'all' ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}{' '}
            {confirmEmpty ? 'Confirm empty trash' : 'Empty trash'}
          </button>
        </div>
      </div>

      <div className="trash-warning" role="note">
        <span className="trash-warning-icon">
          <AlertTriangle size={16} />
        </span>
        <div className="trash-warning-copy">
          <strong>Permanent deletion</strong>
          <p>
            Permanent deletion removes the encrypted object from storage and its metadata from the
            database. Restored documents keep their original expiry date.
          </p>
        </div>
      </div>

      <section className="panel trash-page-panel">
        <div className="panel-head">
          <span className="panel-title">Deleted · {items.length}</span>
          <span className="muted trash-page-hint">
            Restore any file, or let it purge automatically after 30 days.
          </span>
        </div>

        {loading && (
          <div className="trash-empty">
            <Loader2 size={20} className="spin" />
            <strong>Loading your trash…</strong>
          </div>
        )}

        {!loading && error && (
          <div className="trash-empty">
            <AlertCircle size={20} />
            <strong>{error}</strong>
            <button className="btn btn-white btn-sm" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {!loading &&
          !error &&
          items.map((item) => {
            const left = daysLeft(item.purge_at)
            return (
              <div className="trash-page-row" key={item.public_id}>
                <span className="session-icon">
                  <FileTypeIcon doc={item} size={16} />
                </span>
                <div className="trash-page-copy">
                  <strong>{item.original_filename || item.name}</strong>
                  <small>
                    Deleted {item.deleted_at ? formatDate(item.deleted_at) : 'recently'} ·{' '}
                    {formatFileSize(item.file_size_bytes)}
                  </small>
                </div>
                <span className={`trash-page-meta ${left !== null && left <= 3 ? 'urgent' : ''}`}>
                  {left === null ? 'Purges in 30 days' : left === 0 ? 'Purges today' : `${left} day${left === 1 ? '' : 's'} left`}
                </span>
                <div className="trash-page-actions">
                  <button
                    className="btn btn-white btn-sm"
                    onClick={() => restore(item)}
                    disabled={busy === item.public_id}
                  >
                    {busy === item.public_id ? (
                      <Loader2 size={12} className="spin" />
                    ) : (
                      <RotateCcw size={12} />
                    )}{' '}
                    Restore
                  </button>
                  <button
                    className="trash-page-delete"
                    onClick={() => purge(item)}
                    disabled={busy === item.public_id}
                  >
                    {confirming === item.public_id ? 'Confirm delete' : 'Delete forever'}
                  </button>
                </div>
              </div>
            )
          })}

        {!loading && !error && items.length === 0 && (
          <div className="trash-empty">
            <Trash2 size={20} />
            <strong>Trash is empty.</strong>
            <span>Deleted documents will appear here for 30 days.</span>
          </div>
        )}
      </section>

    </AppShell>
  )
}
