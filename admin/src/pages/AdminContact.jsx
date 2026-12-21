import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  Inbox,
  Mail,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatCount, formatDate, relativeTime } from '../lib/format'
import { useUI } from '../ui'

const PAGE_SIZE = 10

const TABS = [
  { key: 'all', label: 'All messages' },
  { key: 'new', label: 'New' },
  { key: 'read', label: 'Read' },
]

const TOPIC_LABELS = {
  general: 'General question',
  account: 'Account and sign-in',
  sharing: 'Sharing and security',
  billing: 'Plans and billing',
}

const STATUS_TONES = { new: 'amber', read: 'green' }

function statusLabel(messageStatus) {
  return messageStatus === 'read' ? 'Read' : 'New'
}

export default function AdminContact() {
  const { notify } = useUI()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)

  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('all')
  const [page, setPage] = useState(1)

  const [selected, setSelected] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [working, setWorking] = useState(false)
  const [actionError, setActionError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const next = await adminApi.getContactMessages({
        status: tab,
        q: query || undefined,
        page,
        page_size: PAGE_SIZE,
      })
      setData(next)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [tab, query, page])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const handle = setTimeout(() => {
      if (search.trim() !== query) {
        setQuery(search.trim())
        setPage(1)
      }
    }, 300)
    return () => clearTimeout(handle)
  }, [search, query])

  function openMessage(message) {
    setSelected(message)
    setConfirmDelete(false)
    setActionError('')
  }

  function closeMessage() {
    if (working) return
    setSelected(null)
    setConfirmDelete(false)
    setActionError('')
  }

  async function setStatus(messageStatus) {
    if (!selected) return
    setWorking(true)
    setActionError('')
    try {
      const updated = await adminApi.setContactMessageStatus(selected.id, messageStatus)
      setSelected(updated)
      notify(messageStatus === 'read' ? 'Marked as read' : 'Marked as new')
      load()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setWorking(false)
    }
  }

  async function removeMessage() {
    if (!selected) return
    setWorking(true)
    setActionError('')
    try {
      await adminApi.deleteContactMessage(selected.id)
      notify(`Deleted the message from ${selected.name}`)
      const lastOnPage = (data?.items?.length ?? 0) === 1
      setSelected(null)
      setConfirmDelete(false)
      if (lastOnPage && page > 1) setPage(page - 1)
      else load()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setWorking(false)
    }
  }

  const subtitle = 'Messages sent through the public Contact Us form, stored in MySQL.'
  const counts = data?.counts ?? { all: 0, new: 0, read: 0 }
  const messages = data?.items ?? []
  const total = data?.total ?? 0
  const pageStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const pageEnd = Math.min(page * PAGE_SIZE, total)

  if (!data && loading) {
    return (
      <AdminLayout title="Contact Inbox" subtitle={subtitle}>
        <section className="panel">
          <p className="panel-empty">Reading contact messages from MySQL…</p>
        </section>
      </AdminLayout>
    )
  }

  if (!data && error) {
    return (
      <AdminLayout title="Contact Inbox" subtitle={subtitle}>
        <section className="panel">
          <div className="content-alert">
            <AlertCircle size={14} /> {error}
          </div>
          <button className="btn btn-white" onClick={load}>
            Retry
          </button>
        </section>
      </AdminLayout>
    )
  }

  return (
    <AdminLayout
      title="Contact Inbox"
      subtitle={subtitle}
      actions={
        <button className="btn btn-white" onClick={load} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      {error && (
        <div className="content-alert">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">ALL MESSAGES</div>
          <div className="stat-value">{formatCount(counts.all)}</div>
          <div className="stat-foot">Contact form submissions</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">UNREAD</div>
          <div className="stat-value">{formatCount(counts.new)}</div>
          <div className="stat-foot">Waiting for a reply</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">READ</div>
          <div className="stat-value">{formatCount(counts.read)}</div>
          <div className="stat-foot">Already reviewed by the team</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">SENDER EMAIL</div>
          <div className="stat-value stat-value-text">
            <Mail size={15} /> Reply by email
          </div>
          <div className="stat-foot">Each sender got an automatic confirmation</div>
        </div>
      </div>

      <div className="content-tabs">
        {TABS.map((item) => (
          <button
            key={item.key}
            className={`content-tab ${tab === item.key ? 'active' : ''}`}
            onClick={() => {
              setTab(item.key)
              setPage(1)
            }}
          >
            {item.label}
            <em>{formatCount(counts[item.key] ?? 0)}</em>
          </button>
        ))}
      </div>

      <section className="panel admin-table-panel">
        <div className="admin-toolbar">
          <label className="admin-search">
            <Search size={13} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email or message…"
            />
          </label>
          <span className="admin-contact-note">
            {counts.new > 0
              ? `${formatCount(counts.new)} unread message${counts.new === 1 ? '' : 's'}`
              : 'Nothing unread — inbox is clear'}
          </span>
        </div>

        <div className="admin-table">
          <div className="admin-table-head admin-contact-cols">
            <span>FROM</span>
            <span>TOPIC</span>
            <span>MESSAGE</span>
            <span>RECEIVED</span>
            <span>STATUS</span>
            <span />
          </div>
          {messages.map((message) => (
            <div className="admin-table-row admin-contact-cols" key={message.id}>
              <div className="admin-user-cell">
                <span className={`avatar small ${message.status === 'new' ? 'dark' : 'light'}`}>
                  {(message.name || '?').slice(0, 2).toUpperCase()}
                </span>
                <span className="admin-user-copy">
                  <strong>{message.name}</strong>
                  <small>{message.email}</small>
                </span>
              </div>
              <span>
                <span className="pill plain">
                  {TOPIC_LABELS[message.topic] || message.topic}
                </span>
              </span>
              <span className="admin-contact-preview">{message.message}</span>
              <span>{relativeTime(message.created_at)}</span>
              <span>
                <span className={`pill ${STATUS_TONES[message.status] ?? 'plain'}`}>
                  {statusLabel(message.status)}
                </span>
              </span>
              <button className="link-accent" onClick={() => openMessage(message)}>
                Open
              </button>
            </div>
          ))}
          {!messages.length && !loading && (
            <div className="admin-contact-empty">
              <Inbox size={18} />
              <p>No messages match these filters yet.</p>
            </div>
          )}
          {!messages.length && loading && <p className="admin-empty">Loading messages…</p>}
        </div>

        <div className="admin-pagination">
          <span>
            {total ? `Showing ${pageStart}–${pageEnd} of ${formatCount(total)}` : 'No messages'}
          </span>
          <div>
            <button
              className="btn btn-white"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || loading}
            >
              Previous
            </button>
            <button
              className="btn btn-white"
              onClick={() => setPage((current) => current + 1)}
              disabled={pageEnd >= total || loading}
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {selected && (
        <div className="modal-overlay" onClick={closeMessage}>
          <section
            className="panel admin-modal admin-contact-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Message from ${selected.name}`}
          >
            <div className="panel-head">
              <span className="panel-title">
                {confirmDelete ? 'Delete message' : 'Contact message'}
              </span>
              <button className="content-icon-btn" onClick={closeMessage} aria-label="Close">
                <X size={14} />
              </button>
            </div>

            {confirmDelete ? (
              <div className="admin-modal-body admin-delete-confirm">
                <span className="admin-delete-icon">
                  <Trash2 size={18} />
                </span>
                <h3>Delete this message?</h3>
                <p>
                  The message from {selected.name} is removed from MySQL. This cannot be
                  undone.
                </p>
                <p className="content-hint">
                  {selected.email} · {formatDate(selected.created_at)}
                </p>
                {actionError && (
                  <div className="content-alert" role="alert">
                    <AlertCircle size={14} /> {actionError}
                  </div>
                )}
              </div>
            ) : (
              <div className="admin-modal-body">
                <div className="admin-modal-id">
                  <span className="avatar small dark">
                    {(selected.name || '?').slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <strong>{selected.name}</strong>
                    <a href={`mailto:${selected.email}`}>{selected.email}</a>
                  </div>
                  <span className={`pill ${STATUS_TONES[selected.status] ?? 'plain'}`}>
                    {statusLabel(selected.status)}
                  </span>
                </div>

                <dl className="admin-detail-grid">
                  <div>
                    <dt>Topic</dt>
                    <dd>{TOPIC_LABELS[selected.topic] || selected.topic}</dd>
                  </div>
                  <div>
                    <dt>Received</dt>
                    <dd>{formatDate(selected.created_at)}</dd>
                  </div>
                </dl>

                <div className="admin-contact-body">
                  <span className="eyebrow">MESSAGE</span>
                  <p>{selected.message}</p>
                </div>

                {actionError && (
                  <div className="content-alert" role="alert">
                    <AlertCircle size={14} /> {actionError}
                  </div>
                )}
              </div>
            )}

            <div className="content-editor-foot">
              {confirmDelete ? (
                <>
                  <button
                    className="btn btn-white"
                    onClick={() => {
                      setConfirmDelete(false)
                      setActionError('')
                    }}
                    disabled={working}
                  >
                    Keep message
                  </button>
                  <button className="btn btn-danger" onClick={removeMessage} disabled={working}>
                    <Trash2 size={14} /> {working ? 'Deleting…' : 'Delete message'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="btn btn-white danger-outline"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                  <span className="admin-contact-foot-actions">
                    <a className="btn btn-white" href={`mailto:${selected.email}`}>
                      <Mail size={14} /> Reply by email
                    </a>
                    <button
                      className="btn btn-primary"
                      onClick={() =>
                        setStatus(selected.status === 'read' ? 'new' : 'read')
                      }
                      disabled={working}
                    >
                      <Check size={14} />{' '}
                      {working
                        ? 'Saving…'
                        : selected.status === 'read'
                          ? 'Mark as new'
                          : 'Mark as read'}
                    </button>
                  </span>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </AdminLayout>
  )
}
