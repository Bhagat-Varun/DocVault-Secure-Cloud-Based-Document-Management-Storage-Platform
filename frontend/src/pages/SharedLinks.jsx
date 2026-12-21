import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Ban,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Filter,
  Link2,
  Loader2,
  Lock,
  PencilLine,
  Plus,
  Power,
  Search,
  Trash2,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import ShareLinkModal from '../components/ShareLinkModal'
import { useUI } from '../ui'
import { notifySharesChanged, sharingApi } from '../lib/sharingApi'
import { formatDate } from '../lib/format'

const PAGE_SIZE = 10

const TABS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'expired', label: 'Expired' },
  { value: 'revoked', label: 'Revoked' },
]

const PERMISSIONS = [
  { value: 'all', label: 'All permissions' },
  { value: 'view', label: 'View only' },
  { value: 'download', label: 'View and download' },
  { value: 'password', label: 'Password protected' },
]

const SORTS = [
  { value: 'created_at:desc', label: 'Newest first' },
  { value: 'created_at:asc', label: 'Oldest first' },
  { value: 'document_name:asc', label: 'Document A–Z' },
  { value: 'view_count:desc', label: 'Most viewed' },
  { value: 'expires_at:asc', label: 'Expiring soonest' },
]

const STATUS_LABELS = {
  active: 'Active',
  inactive: 'Paused',
  expired: 'Expired',
  revoked: 'Revoked',
  exhausted: 'Limit reached',
}

function linkFor(share) {
  return share.share_url || `${window.location.origin}/s/${share.public_id}`
}

function expiryText(share) {
  if (!share.expires_at) return { label: 'Never', sub: 'No expiry date' }
  const when = new Date(share.expires_at)
  if (Number.isNaN(when.getTime())) return { label: 'Custom', sub: '' }
  const days = Math.ceil((when.getTime() - Date.now()) / 86_400_000)
  if (when.getTime() <= Date.now()) {
    return { label: 'Expired', sub: formatDate(share.expires_at), urgent: true }
  }
  if (days <= 1) {
    return { label: 'Within 24h', sub: formatDate(share.expires_at), urgent: true }
  }
  return { label: `in ${days} days`, sub: formatDate(share.expires_at) }
}

function statusTone(status) {
  if (status === 'active') return 'green'
  if (status === 'inactive') return 'paused'
  return 'red'
}

function AccessIcon({ type }) {
  if (type === 'download') return <Download size={12} />
  return <Eye size={12} />
}

export default function SharedLinks() {
  const { notify } = useUI()
  const [tab, setTab] = useState('active')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [permission, setPermission] = useState('all')
  const [permissionOpen, setPermissionOpen] = useState(false)
  const [sort, setSort] = useState('created_at:desc')
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState('')
  const [confirmDelete, setConfirmDelete] = useState('')
  const [modal, setModal] = useState(null)
  const [confirmRevoke, setConfirmRevoke] = useState(null)
  const confirmRef = useRef(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const [sortField, sortOrder] = sort.split(':')

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      setError('')
      try {
        const params = {
          q: debouncedQuery,
          status: tab,
          page,
          page_size: PAGE_SIZE,
          sort: sortField,
          order: sortOrder,
        }
        if (permission === 'password') params.password = true
        else if (permission !== 'all') params.access_type = permission
        const [data, stats] = await Promise.all([
          sharingApi.list(params),
          sharingApi.summary(),
        ])
        setRows(data?.items || [])
        setTotal(data?.total || 0)
        setSummary(stats)
      } catch (err) {
        setError(err.message || 'Could not load your share links.')
      } finally {
        setLoading(false)
      }
    },
    [debouncedQuery, tab, page, sortField, sortOrder, permission],
  )

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const timer = window.setInterval(() => load(true), 30_000)
    function onVisible() {
      if (document.visibilityState === 'visible') load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  useEffect(() => {
    if (!confirmRevoke) return undefined
    function onKey(event) {
      if (event.key === 'Escape') {
        setConfirmRevoke(null)
        return
      }
      if (event.key !== 'Tab' || !confirmRef.current) return
      const focusable = confirmRef.current.querySelectorAll('button:not([disabled])')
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
  }, [confirmRevoke])

  const counts = useMemo(
    () => ({
      active: summary?.active ?? 0,
      inactive: summary?.inactive ?? 0,
      expired: summary?.expired ?? 0,
      revoked: summary?.revoked ?? 0,
    }),
    [summary],
  )
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const permissionLabel =
    PERMISSIONS.find((item) => item.value === permission)?.label || 'Permission'
  const isFiltered = Boolean(debouncedQuery) || permission !== 'all'

  function changeFilter(setter, value) {
    setter(value)
    setPage(1)
  }

  async function copy(share) {
    const value = linkFor(share)
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      window.prompt('Copy this link', value)
    }
    setCopied(share.public_id)
    notify('Link copied')
    window.setTimeout(() => setCopied(''), 2200)
  }

  async function act(share, action) {
    if (action === 'delete' && confirmDelete !== share.public_id) {
      setConfirmDelete(share.public_id)
      window.setTimeout(() => setConfirmDelete(''), 4000)
      return
    }
    setBusy(share.public_id + action)
    try {
      if (action === 'activate') {
        await sharingApi.activate(share.public_id)
        notify('Share link activated again')
      } else if (action === 'deactivate') {
        await sharingApi.deactivate(share.public_id)
        notify('Share link paused')
      } else if (action === 'revoke') {
        await sharingApi.revoke(share.public_id)
        notify('Share link revoked permanently')
        setConfirmRevoke(null)
      } else if (action === 'delete') {
        await sharingApi.remove(share.public_id)
        notify('Share link deleted')
        setConfirmDelete('')
      }
      notifySharesChanged()
      await load()
    } catch (err) {
      notify(err.message || 'That action could not be completed.')
    } finally {
      setBusy('')
    }
  }

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Shared Links</h1>
          <p className="page-sub">
            Every live, paused and revoked link to your documents, in one place.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => setModal({})}>
            <Plus size={14} /> New share
          </button>
        </div>
      </div>

      <div className="expiry-stats links-stats">
        <div className="expiry-stat">
          <span className="es-num">{summary?.active ?? counts.active}</span>
          <span>
            <strong>Active links</strong>
            <small>
              {summary?.expiring_24h
                ? `${summary.expiring_24h} expire within 24 hours`
                : 'None expiring soon'}
            </small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num">{summary?.views ?? 0}</span>
          <span>
            <strong>Total views</strong>
            <small>{summary?.downloads ?? 0} downloads recorded</small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num">{summary?.password_protected ?? 0}</span>
          <span>
            <strong>Password protected</strong>
            <small>
              {summary?.watermarked ?? 0} watermarked · of {summary?.total ?? total} links
            </small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num">{counts.expired + counts.revoked}</span>
          <span>
            <strong>Expired or revoked</strong>
            <small>No longer reachable</small>
          </span>
        </div>
      </div>

      <section className="panel links-panel">
        <div className="links-tabs">
          <div className="tabs">
            {TABS.map((item) => (
              <button
                key={item.value}
                className={tab === item.value ? 'active' : ''}
                onClick={() => changeFilter(setTab, item.value)}
              >
                {item.label} · {counts[item.value]}
              </button>
            ))}
          </div>
          <div className="links-tools">
            <label className="mini-search">
              <Search size={13} />
              <input
                value={query}
                onChange={(event) => changeFilter(setQuery, event.target.value)}
                placeholder="Search links"
                aria-label="Search links"
              />
            </label>
            <div className="permission-wrap">
              <button
                className="select-btn"
                onClick={() => setPermissionOpen((value) => !value)}
                aria-expanded={permissionOpen}
              >
                <Filter size={13} /> {permission === 'all' ? 'Permission' : permissionLabel}
              </button>
              {permissionOpen && (
                <div className="mini-menu fade-up">
                  {PERMISSIONS.map((item) => (
                    <button
                      key={item.value}
                      className={permission === item.value ? 'active' : ''}
                      onClick={() => {
                        changeFilter(setPermission, item.value)
                        setPermissionOpen(false)
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="mini-search links-sort">
              <select
                value={sort}
                onChange={(event) => changeFilter(setSort, event.target.value)}
                aria-label="Sort links"
              >
                {SORTS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loading && (
          <div className="links-table" aria-busy="true" aria-live="polite">
            <div className="links-thead">
              <span>DOCUMENT</span>
              <span>LINK</span>
              <span>ACCESS</span>
              <span>VIEWS</span>
              <span>EXPIRES</span>
              <span />
            </div>
            {Array.from({ length: 5 }, (_, index) => (
              <div className="links-tr" key={index}>
                <div className="link-doc">
                  <span className="state-skeleton sk-thumb" />
                  <span className="state-skeleton sk-line" />
                </div>
                <span className="state-skeleton sk-line short" />
                <span className="state-skeleton sk-line short" />
                <span className="state-skeleton sk-line shorter" />
                <span className="state-skeleton sk-line shorter" />
                <span />
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="links-empty">
            <AlertCircle size={18} />
            <strong>{error}</strong>
            <button className="btn btn-white" onClick={() => load()}>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <div className="links-table">
            <div className="links-thead">
              <span>DOCUMENT</span>
              <span>LINK</span>
              <span>ACCESS</span>
              <span>VIEWS</span>
              <span>EXPIRES</span>
              <span />
            </div>
            {rows.map((share) => {
              const expiry = expiryText(share)
              const paused = share.status === 'inactive'
              const dead = share.status === 'revoked' || share.status === 'expired'
              const status = STATUS_LABELS[share.status] || share.status
              return (
                <div className={`links-tr ${share.status}`} key={share.public_id}>
                  <div className="link-doc">
                    <span className="doc-icon">
                      <Link2 size={15} strokeWidth={1.7} />
                    </span>
                    <span>
                      <strong data-no-translate>{share.document_name}</strong>
                      <small>
                        <span className={`pill small ${statusTone(share.status)}`}>
                          {status}
                        </span>
                        {share.document_file_type
                          ? ` ${share.document_file_type.toUpperCase()} · `
                          : ' '}
                        Created {share.created_at ? formatDate(share.created_at) : 'recently'}
                        <br />
                        Last accessed{' '}
                        {share.last_accessed_at
                          ? formatDate(share.last_accessed_at)
                          : 'never'}
                      </small>
                      <button
                        className="icon-btn copy-mini link-edit-mini"
                        onClick={() => setModal({ share })}
                        aria-label={`Edit settings for ${share.document_name}`}
                        title="Edit share link"
                        style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
                      >
                        <PencilLine size={18} color="var(--accent)" />
                      </button>
                    </span>
                  </div>
                  <div className="link-code">
                    <span data-no-translate>
                      {linkFor(share).replace(/^https?:\/\//, '')}
                    </span>
                    <span className="link-code-actions">
                      <button
                        className="icon-btn bare copy-mini"
                        onClick={() => copy(share)}
                        aria-label="Copy link"
                        title="Copy link"
                      >
                        {copied === share.public_id ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                      <button
                        className="icon-btn bare copy-mini"
                        onClick={() => window.open(linkFor(share), '_blank', 'noopener,noreferrer')}
                        aria-label="Open link"
                        title="Open link"
                      >
                        <ExternalLink size={13} />
                      </button>
                      <button
                        className="icon-btn bare copy-mini"
                        onClick={() => act(share, 'delete')}
                        disabled={busy === share.public_id + 'delete'}
                        aria-label="Delete link"
                        title={confirmDelete === share.public_id ? 'Click again to confirm delete' : 'Delete link'}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  </div>
                  <div className="link-access">
                    <span
                      className={`access-pill ${share.access_type === 'view' ? '' : 'edit'}`}
                    >
                      <AccessIcon type={share.access_type} />
                      {share.access_type === 'view' ? 'View only' : 'View + download'}
                    </span>
                    <span className="access-note link-perm-summary">
                      View
                      {share.can_download || share.allow_download ? ' · Download' : ''}
                      {share.can_print ? ' · Print' : ''}
                      {share.can_edit ? ' · Edit' : ''}
                    </span>
                    <span className="access-note">
                      {share.has_password ? (
                        <>
                          <Lock size={10} /> Password
                        </>
                      ) : (
                        'No password'
                      )}
                      {share.watermark_enabled ? ' · watermark on' : ''}
                    </span>
                  </div>
                  <div className="link-views">
                    <span>
                      {share.view_count}
                      {share.max_views ? ` of ${share.max_views}` : <em> · no limit</em>}
                    </span>
                    <small className="muted">
                      {share.download_count}
                      {share.max_downloads ? ` of ${share.max_downloads}` : ''} downloads
                      <br />
                      {share.print_count || 0} prints · {share.edit_count || 0} edits
                    </small>
                    {share.max_views && (
                      <span className="progress">
                        <span
                          style={{
                            width: `${Math.min(100, (share.view_count / share.max_views) * 100)}%`,
                          }}
                        />
                      </span>
                    )}
                  </div>
                  <div className={`link-expiry ${expiry.urgent ? 'urgent' : ''}`}>
                    <strong>{expiry.label}</strong>
                    <small>{expiry.sub}</small>
                  </div>
                  <div className="link-row-actions">
                    {!dead && (
                      <button
                        className="icon-btn"
                        title={paused ? 'Activate link' : 'Pause link'}
                        disabled={busy === share.public_id + (paused ? 'activate' : 'deactivate')}
                        onClick={() => act(share, paused ? 'activate' : 'deactivate')}
                      >
                        <Power
                          size={18}
                          color={paused ? '#BA8E23' : 'var(--green)'}
                        />
                      </button>
                    )}
                    {share.status !== 'revoked' ? (
                      <button
                        className="revoke-link"
                        onClick={() => setConfirmRevoke(share)}
                        title="Revoke permanently"
                        style={{
                          fontStyle: 'italic',
                          fontWeight: 700,
                          background: 'var(--red-soft)',
                          border: '1px solid var(--red)',
                          color: 'var(--red)',
                          padding: '6px 10px',
                          borderRadius: '8px',
                        }}
                      >
                        Revoke
                      </button>
                    ) : (
                      <span className="muted revoked-note">Revoked</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {!loading && !error && rows.length === 0 && (
          <div className="links-empty">
            <div className="eyebrow">
              {TABS.find((item) => item.value === tab)?.label} links
            </div>
            <h3 className="serif">
              {isFiltered
                ? 'No links match these filters.'
                : tab === 'active'
                  ? 'No shared links yet'
                  : `No ${TABS.find((item) => item.value === tab)?.label.toLowerCase()} links.`}
            </h3>
            <p>
              {isFiltered
                ? 'Try a different search, permission or status.'
                : 'Create a restricted link with a password, expiry date, watermark and download rules.'}
            </p>
            <button className="btn btn-white" onClick={() => setModal({})}>
              Create a new share
            </button>
          </div>
        )}

        {!loading && !error && total > PAGE_SIZE && (
          <div className="pagination links-pagination">
            <span>
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}
            </span>
            <div>
              <button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                Previous
              </button>
              <span>
                Page {page} of {pageCount}
              </span>
              <button
                disabled={page >= pageCount}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {modal && (
        <ShareLinkModal
          doc={modal.doc}
          share={modal.share}
          notify={notify}
          onClose={() => setModal(null)}
          onSaved={() => {
            notifySharesChanged()
            load()
          }}
        />
      )}

      {confirmRevoke && (
        <div className="modal-overlay" onMouseDown={() => setConfirmRevoke(null)}>
          <div
            className="share-modal confirm-revoke fade-up"
            role="dialog"
            aria-modal="true"
            aria-labelledby="revoke-title"
            onMouseDown={(event) => event.stopPropagation()}
            ref={confirmRef}
          >
            <div className="share-head">
              <span className="doc-avatar">
                <Ban size={18} />
              </span>
              <div className="share-title">
                <h2 id="revoke-title" className="serif">
                  Revoke this link?
                </h2>
                <p>
                  <span data-no-translate>“{confirmRevoke.document_name}”</span> will stop
                  working immediately. This cannot be undone.
                </p>
              </div>
            </div>
            <div className="share-foot">
              <button className="btn btn-white" onClick={() => setConfirmRevoke(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy === confirmRevoke.public_id + 'revoke'}
                onClick={() => act(confirmRevoke, 'revoke')}
              >
                {busy === confirmRevoke.public_id + 'revoke' ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Ban size={14} />
                )}
                Revoke permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
