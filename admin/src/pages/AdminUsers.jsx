import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import {
  formatBytes,
  formatCount,
  formatDate,
  formatNumber,
  initials,
  relativeTime,
} from '../lib/format'
import { useUI } from '../ui'

const PAGE_SIZE = 10

const CATEGORIES = [
  { key: 'all', label: 'All accounts' },
  { key: 'active', label: 'Active' },
  { key: 'pending', label: 'Pending invites' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'at_risk', label: 'Needs attention' },
]

const STATUS_TONES = { active: 'green', pending: 'amber', suspended: 'red' }

const AVATAR_TONES = ['dark', 'brown', 'green', 'slate']

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

export default function AdminUsers() {
  const { notify } = useUI()
  const [searchParams] = useSearchParams()
  const initialQuery = searchParams.get('q') || ''
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)

  const [search, setSearch] = useState(initialQuery)
  const [query, setQuery] = useState(initialQuery)
  const [category, setCategory] = useState('all')
  const [plan, setPlan] = useState('')
  const [sort, setSort] = useState('recent')
  const [page, setPage] = useState(1)

  const [inviteOpen, setInviteOpen] = useState(false)
  const [invite, setInvite] = useState({ name: '', email: '', account_type: 'customer', role_id: '' })
  const [inviteErrors, setInviteErrors] = useState({})
  const [inviteError, setInviteError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [invited, setInvited] = useState(null)
  const [copied, setCopied] = useState(false)
  const nameInput = useRef(null)
  const [selectedUser, setSelectedUser] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [exporting, setExporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const next = await adminApi.getUsers({
        q: query || undefined,
        category,
        plan: plan || undefined,
        sort,
        page,
        page_size: PAGE_SIZE,
      })
      setData(next)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [query, category, plan, sort, page])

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

  function chooseCategory(next) {
    setCategory(next)
    setPage(1)
  }

  async function exportReport() {
    setExporting(true)
    try {
      const { blob, filename } = await adminApi.exportUsers({
        q: query || undefined,
        category,
        plan: plan || undefined,
        sort,
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename || 'docvault-users.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      notify(`Exported ${formatCount(data?.total ?? 0)} users`)
    } catch (err) {
      notify(err.message)
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    if (!inviteOpen) return undefined
    function handleKey(event) {
      if (event.key === 'Escape' && !inviting) setInviteOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [inviteOpen, inviting])

  useEffect(() => {
    if (inviteOpen && !invited) nameInput.current?.focus()
  }, [inviteOpen, invited])

  function openDetails(user) {
    setSelectedUser(user)
    setConfirmDelete(false)
    setDeleteError('')
  }

  function closeDetails() {
    if (deleting) return
    setSelectedUser(null)
    setConfirmDelete(false)
    setDeleteError('')
  }

  async function deleteSelected() {
    if (!selectedUser) return
    setDeleting(true)
    setDeleteError('')
    try {
      await adminApi.deleteUser(selectedUser.id)
      notify(`Removed ${selectedUser.name}`)
      const lastOnPage = (data?.items?.length ?? 0) === 1
      setSelectedUser(null)
      setConfirmDelete(false)
      if (lastOnPage && page > 1) setPage(page - 1)
      else load()
    } catch (err) {
      setDeleteError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  function openInvite() {
    const roles = data?.roles ?? []
    const defaultRole = roles.find((role) => role.name !== 'Super Admin') ?? roles[0]
    setInvite({
      name: '',
      email: '',
      account_type: 'customer',
      role_id: defaultRole ? String(defaultRole.id) : '',
    })
    setInviteErrors({})
    setInviteError('')
    setInvited(null)
    setCopied(false)
    setInviteOpen(true)
  }

  function closeInvite() {
    if (inviting) return
    setInviteOpen(false)
  }

  function validateInvite(values) {
    const problems = {}
    if (values.name.trim().length < 2) {
      problems.name = 'Enter the full name — at least 2 characters.'
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email.trim())) {
      problems.email = 'Enter a valid email address, like name@company.com.'
    }
    return problems
  }

  function updateInvite(field, value) {
    setInvite((current) => {
      if (field === 'account_type' && value === 'admin' && !current.role_id) {
        const roles = data?.roles ?? []
        const defaultRole = roles.find((role) => role.name !== 'Super Admin') ?? roles[0]
        return { ...current, account_type: value, role_id: defaultRole ? String(defaultRole.id) : '' }
      }
      return { ...current, [field]: value }
    })
    setInviteErrors((current) => (current[field] ? { ...current, [field]: '' } : current))
  }

  function blurInvite(field) {
    if (!invite[field].trim()) return
    const problems = validateInvite(invite)
    if (problems[field]) {
      setInviteErrors((current) => ({ ...current, [field]: problems[field] }))
    }
  }

  async function submitInvite(event) {
    event.preventDefault()
    const problems = validateInvite(invite)
    setInviteErrors(problems)
    if (Object.keys(problems).length) return

    if (invite.account_type === 'admin' && !invite.role_id) {
      setInviteError('Choose a role for this administrator.')
      return
    }
    setInviting(true)
    setInviteError('')
    try {
      const created = await adminApi.inviteUser({
        name: invite.name.trim(),
        email: invite.email.trim(),
        account_type: invite.account_type,
        ...(invite.account_type === 'admin' ? { role_id: Number(invite.role_id) } : {}),
      })
      setInvited(created)
      setCopied(false)
      setInviteError('')
      if (page === 1) load()
      else setPage(1)
    } catch (err) {
      setInviteError(err.message)
    } finally {
      setInviting(false)
    }
  }

  const subtitle = 'Accounts, plans, storage and verification, read live from MySQL.'

  if (!data && loading) {
    return (
      <AdminLayout title="Users & Workspaces" subtitle={subtitle}>
        <section className="panel">
          <p className="panel-empty">Reading accounts from MySQL…</p>
        </section>
      </AdminLayout>
    )
  }

  if (!data && error) {
    return (
      <AdminLayout title="Users & Workspaces" subtitle={subtitle}>
        <section className="panel">
          <div className="content-alert"><AlertCircle size={14} /> {error}</div>
          <button className="btn btn-white" onClick={load}>Retry</button>
        </section>
      </AdminLayout>
    )
  }

  const counts = data?.counts ?? { all: 0, active: 0, pending: 0, suspended: 0, at_risk: 0 }
  const users = data?.items ?? []
  const total = data?.total ?? 0
  const pageStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const pageEnd = Math.min(page * PAGE_SIZE, total)
  const activeShare = counts.all ? Math.round((counts.active / counts.all) * 100) : 0

  return (
    <AdminLayout
      title="Users & Workspaces"
      subtitle={subtitle}
      actions={
        <>
          <button className="btn btn-white" onClick={exportReport} disabled={exporting || !total}>
            <Download size={14} /> {exporting ? 'Exporting…' : 'Export report'}
          </button>
          <button className="btn btn-primary" onClick={openInvite}>
            <Plus size={14} /> Invite user
          </button>
        </>
      }
    >
      {error && (
        <div className="content-alert">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">TOTAL ACCOUNTS</div>
          <div className="stat-value">{formatCount(counts.all)}</div>
          <div className="stat-foot">
            {formatCount(counts.active)} active · {formatCount(counts.pending)} pending
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">ACTIVE USERS</div>
          <div className="stat-value">{formatCount(counts.active)}</div>
          <div className="stat-foot">{activeShare}% of accounts</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">PENDING INVITES</div>
          <div className="stat-value">{formatCount(counts.pending)}</div>
          <div className="stat-foot">Awaiting email verification</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">NEEDS ATTENTION</div>
          <div className="stat-value">{formatCount(counts.at_risk)}</div>
          <div className="stat-foot">Storage above 90% or payment due</div>
        </div>
      </div>

      <div className="content-tabs">
        {CATEGORIES.map((item) => (
          <button
            key={item.key}
            className={`content-tab ${category === item.key ? 'active' : ''}`}
            onClick={() => chooseCategory(item.key)}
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
              placeholder="Search name, email or company…"
            />
          </label>
          <select
            className="admin-filter-select"
            value={plan}
            onChange={(event) => {
              setPlan(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All plans</option>
            {(data?.plans ?? []).map((option) => (
              <option key={option.key} value={option.key}>
                {option.name}
              </option>
            ))}
          </select>
          <select
            className="admin-filter-select"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value)
              setPage(1)
            }}
          >
            <option value="recent">Recently joined</option>
            <option value="name">Name (A–Z)</option>
            <option value="storage">Storage used</option>
            <option value="documents">Documents</option>
          </select>
          <button className="btn btn-white" onClick={load} disabled={loading}>
            <RefreshCw size={13} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>

        <div className="admin-table">
          <div className="admin-table-head admin-user-directory-cols">
            <span>USER</span>
            <span>PLAN</span>
            <span>STATUS</span>
            <span>STORAGE</span>
            <span>DOCS</span>
            <span>LAST ACTIVE</span>
            <span>JOINED</span>
            <span />
          </div>
          {users.map((user, index) => (
            <div className="admin-table-row admin-user-directory-cols" key={user.id}>
              <div className="admin-user-cell">
                <span className={`avatar small ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                  {initials(user.name)}
                </span>
                <span className="admin-user-copy">
                  <strong>{user.name}</strong>
                  <small>{user.email}</small>
                </span>
              </div>
              <span><span className={`plan-chip ${user.plan_key}`}>{user.plan}</span></span>
              <span>
                <span className={`pill ${STATUS_TONES[user.status] ?? 'plain'}`}>
                  {statusLabel(user.status)}
                </span>
              </span>
              <span className="mono">
                {user.storage_limit_bytes
                  ? `${formatBytes(user.storage_used_bytes)} / ${formatBytes(user.storage_limit_bytes)}`
                  : '—'}
              </span>
              <span>{formatCount(user.document_count)}</span>
              <span>{relativeTime(user.last_login_at)}</span>
              <span>{formatDate(user.created_at)}</span>
              <button className="link-accent" onClick={() => openDetails(user)}>
                Details
              </button>
            </div>
          ))}
          {!users.length && !loading && (
            <p className="admin-empty">No accounts match these filters.</p>
          )}
          {!users.length && loading && <p className="admin-empty">Loading accounts…</p>}
        </div>

        <div className="admin-pagination">
          <span>
            {total ? `Showing ${pageStart}–${pageEnd} of ${formatCount(total)}` : 'No accounts'}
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

      {selectedUser && (
        <div className="modal-overlay" onClick={closeDetails}>
          <section
            className="panel admin-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedUser.name} account details`}
          >
            <div className="panel-head">
              <span className="panel-title">
                {confirmDelete ? 'Delete account' : 'Account details'}
              </span>
              <button className="content-icon-btn" onClick={closeDetails} aria-label="Close">
                <X size={14} />
              </button>
            </div>
            {confirmDelete ? (
              <div className="admin-modal-body admin-delete-confirm">
                <span className="admin-delete-icon">
                  <Trash2 size={18} />
                </span>
                <h3>Remove {selectedUser.name}?</h3>
                <p>
                  The account disappears from this console and can no longer sign in. Documents,
                  storage, invoices and audit history stay in MySQL for compliance, and any
                  administrator role is revoked.
                </p>
                <p className="content-hint">
                  {selectedUser.email} · {formatBytes(selectedUser.storage_used_bytes)} stored ·{' '}
                  {formatNumber(selectedUser.document_count)} documents
                </p>
                {deleteError && (
                  <div className="content-alert" role="alert">
                    <AlertCircle size={14} /> {deleteError}
                  </div>
                )}
              </div>
            ) : (
              <div className="admin-modal-body">
                <div className="admin-modal-id">
                  <span className="avatar small dark">{initials(selectedUser.name)}</span>
                  <div>
                    <strong>{selectedUser.name}</strong>
                    <small>{selectedUser.email}</small>
                  </div>
                  <span className={`pill ${STATUS_TONES[selectedUser.status] ?? 'plain'}`}>
                    {statusLabel(selectedUser.status)}
                  </span>
                </div>
                <dl className="admin-detail-grid">
                  <div><dt>Plan</dt><dd>{selectedUser.plan}</dd></div>
                  <div><dt>Subscription</dt><dd>{selectedUser.subscription_status || 'No active subscription'}</dd></div>
                  <div><dt>Storage</dt><dd>{formatBytes(selectedUser.storage_used_bytes)} of {formatBytes(selectedUser.storage_limit_bytes)}</dd></div>
                  <div><dt>Documents</dt><dd>{formatNumber(selectedUser.document_count)}</dd></div>
                  <div><dt>Teams</dt><dd>{formatNumber(selectedUser.team_count)}</dd></div>
                  <div><dt>Email verified</dt><dd>{selectedUser.email_verified ? 'Yes' : 'No'}</dd></div>
                  <div><dt>Two-factor</dt><dd>{selectedUser.two_factor_enabled ? 'Enabled' : 'Off'}</dd></div>
                  <div><dt>Phone</dt><dd>{selectedUser.phone || '—'}</dd></div>
                  <div><dt>Company</dt><dd>{selectedUser.company || '—'}</dd></div>
                  <div><dt>Job title</dt><dd>{selectedUser.job_title || '—'}</dd></div>
                  <div><dt>Last active</dt><dd>{relativeTime(selectedUser.last_login_at)}</dd></div>
                  <div><dt>Joined</dt><dd>{formatDate(selectedUser.created_at)}</dd></div>
                  <div><dt>Account type</dt><dd>{selectedUser.account_type === 'admin' ? 'Administrator' : 'Customer'}</dd></div>
                  <div><dt>Admin role</dt><dd>{selectedUser.role_name || '—'}</dd></div>
                  <div><dt>Account ID</dt><dd>#{selectedUser.id}</dd></div>
                </dl>
              </div>
            )}
            <div className="content-editor-foot">
              {confirmDelete ? (
                <>
                  <button
                    className="btn btn-white"
                    onClick={() => {
                      setConfirmDelete(false)
                      setDeleteError('')
                    }}
                    disabled={deleting}
                  >
                    Keep account
                  </button>
                  <button className="btn btn-danger" onClick={deleteSelected} disabled={deleting}>
                    <Trash2 size={14} /> {deleting ? 'Removing…' : 'Remove account'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="btn btn-white danger-outline"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={14} /> Delete account
                  </button>
                  <button className="btn btn-white" onClick={closeDetails}>
                    Close
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {inviteOpen && (
        <div className="modal-overlay" onClick={closeInvite}>
          <section
            className="panel admin-modal invite-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-title"
          >
            {invited ? (
              <>
                <div className="panel-head">
                  <span className="panel-title">Invitation created</span>
                  <button className="content-icon-btn" onClick={closeInvite} aria-label="Close">
                    <X size={14} />
                  </button>
                </div>
                <div className="admin-modal-body invite-success">
                  <span className="invite-success-icon">
                    <Check size={18} />
                  </span>
                  <h3>{invited.name} has been added</h3>
                  <p>
                    {invited.invite_email_sent
                      ? `We emailed a password setup link to ${invited.email}. The account stays pending until the password is set.`
                      : `The account is pending until ${invited.email} opens the setup link below and sets a password.`}
                  </p>
                  <dl className="admin-detail-grid">
                    <div>
                      <dt>Email</dt>
                      <dd>{invited.email}</dd>
                    </div>
                    <div>
                      <dt>Account type</dt>
                      <dd>{invited.account_type === 'admin' ? 'Administrator' : 'Customer'}</dd>
                    </div>
                    {invited.account_type === 'admin' && (
                      <div>
                        <dt>Admin role</dt>
                        <dd>{invited.role_name || '—'}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Status</dt>
                      <dd>
                        <span className="pill amber">Pending</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Plan</dt>
                      <dd>{invited.plan}</dd>
                    </div>
                    <div>
                      <dt>Storage</dt>
                      <dd>{formatBytes(invited.storage_limit_bytes)}</dd>
                    </div>
                    <div>
                      <dt>Account ID</dt>
                      <dd>#{invited.id}</dd>
                    </div>
                    <div>
                      <dt>Created</dt>
                      <dd>{formatDate(invited.created_at)}</dd>
                    </div>
                  </dl>
                  {invited.invite_url && (
                    <div className="content-field">
                      <span>Password setup link</span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input readOnly value={invited.invite_url} onFocus={(event) => event.target.select()} />
                        <button
                          type="button"
                          className="btn btn-white"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(invited.invite_url)
                              setCopied(true)
                            } catch {
                              setCopied(false)
                            }
                          }}
                        >
                          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  )}
                  <p className="content-hint">
                    {invited.invite_email_sent
                      ? 'You can also copy this link and share it directly. It expires in 7 days and works once.'
                      : 'We could not send the email. Copy this link and share it with the person. It expires in 7 days and works once.'}
                  </p>
                </div>
                <div className="content-editor-foot">
                  <button className="btn btn-white" onClick={openInvite}>
                    <Plus size={14} /> Invite another
                  </button>
                  <button className="btn btn-primary" onClick={closeInvite}>
                    Done
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={submitInvite} noValidate>
                <div className="panel-head invite-head">
                  <div className="invite-head-copy">
                    <span className="invite-head-icon">
                      <UserPlus size={15} />
                    </span>
                    <div>
                      <span className="panel-title" id="invite-title">
                        Invite a user
                      </span>
                      <p>Create a pending account and reserve their workspace in one step.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="content-icon-btn"
                    onClick={closeInvite}
                    aria-label="Close"
                    disabled={inviting}
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="admin-modal-body">
                  <div className="invite-form">
                    <label className={`content-field ${inviteErrors.name ? 'invalid' : ''}`}>
                      <span>Full name</span>
                      <input
                        ref={nameInput}
                        value={invite.name}
                        onChange={(event) => updateInvite('name', event.target.value)}
                        onBlur={() => blurInvite('name')}
                        placeholder="Ritu Mehta"
                        autoComplete="name"
                        maxLength={150}
                        aria-invalid={Boolean(inviteErrors.name)}
                        aria-describedby={inviteErrors.name ? 'invite-name-error' : undefined}
                      />
                      {inviteErrors.name ? (
                        <small className="invite-field-error" id="invite-name-error">
                          {inviteErrors.name}
                        </small>
                      ) : (
                        <small>Shown to teammates on shared documents.</small>
                      )}
                    </label>
                    <label className={`content-field ${inviteErrors.email ? 'invalid' : ''}`}>
                      <span>Email address</span>
                      <input
                        type="email"
                        value={invite.email}
                        onChange={(event) => updateInvite('email', event.target.value)}
                        onBlur={() => blurInvite('email')}
                        placeholder="ritu@mehtaco.in"
                        autoComplete="email"
                        inputMode="email"
                        maxLength={190}
                        aria-invalid={Boolean(inviteErrors.email)}
                        aria-describedby={inviteErrors.email ? 'invite-email-error' : undefined}
                      />
                      {inviteErrors.email ? (
                        <small className="invite-field-error" id="invite-email-error">
                          {inviteErrors.email}
                        </small>
                      ) : (
                        <small>Used to sign in and to verify the account.</small>
                      )}
                    </label>
                    <label className="content-field">
                      <span>Account type</span>
                      <select
                        value={invite.account_type}
                        onChange={(event) => updateInvite('account_type', event.target.value)}
                      >
                        <option value="customer">Customer — main site access only</option>
                        <option value="admin">Administrator — admin console access only</option>
                      </select>
                      <small>
                        {invite.account_type === 'admin'
                          ? 'Gets an admin role. Signs in on the admin console only.'
                          : 'Signs in on the main site only. No admin access.'}
                      </small>
                    </label>
                    {invite.account_type === 'admin' && (
                      <label className="content-field">
                        <span>Administrator role</span>
                        <select
                          value={invite.role_id}
                          onChange={(event) => updateInvite('role_id', event.target.value)}
                        >
                          <option value="" disabled>Choose a role</option>
                          {(data?.roles ?? []).map((role) => (
                            <option key={role.id} value={role.id}>{role.name}</option>
                          ))}
                        </select>
                        <small>This role decides which admin console sections the account can open.</small>
                      </label>
                    )}
                  </div>
                  <ul className="invite-facts">
                    <li>
                      <span className="invite-fact-dot" /> Starts on the{' '}
                      {data?.plans?.find((item) => item.key === 'free')?.name ?? 'Free'} plan
                      with 30 GB of storage.
                    </li>
                    <li>
                      <span className="invite-fact-dot" /> Can sign in only after setting a
                      password through the setup link.
                    </li>
                    <li>
                      <span className="invite-fact-dot" /> The setup link is emailed to the person.
                      Customers set their password on the main site. Administrators set it on the
                      admin console.
                    </li>
                  </ul>
                  {inviteError && (
                    <div className="content-alert" role="alert">
                      <AlertCircle size={14} /> {inviteError}
                    </div>
                  )}
                </div>
                <div className="content-editor-foot">
                  <button
                    type="button"
                    className="btn btn-white"
                    onClick={closeInvite}
                    disabled={inviting}
                  >
                    Cancel
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={inviting}>
                    <Plus size={14} /> {inviting ? 'Creating invite…' : 'Create invite'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </AdminLayout>
  )
}
