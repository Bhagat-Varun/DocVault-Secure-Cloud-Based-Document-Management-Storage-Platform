import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Download,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { formatCount, formatDate, initials, relativeTime } from '../lib/format'
import { useUI } from '../ui'

const AVATAR_TONES = ['dark', 'brown', 'green', 'slate']

const STATUS_TONES = { active: 'green', pending: 'amber', suspended: 'red' }

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

export default function AdminAccess() {
  const { notify } = useUI()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [query, setQuery] = useState('')
  const [savingId, setSavingId] = useState(null)
  const [exporting, setExporting] = useState(false)

  const [addOpen, setAddOpen] = useState(false)
  const [addSearch, setAddSearch] = useState('')
  const [addUserId, setAddUserId] = useState(null)
  const [addRoleId, setAddRoleId] = useState('')
  const [addError, setAddError] = useState('')
  const [adding, setAdding] = useState(false)

  const [removeTarget, setRemoveTarget] = useState(null)
  const [removeError, setRemoveError] = useState('')
  const [removing, setRemoving] = useState(false)

  const [roleEditor, setRoleEditor] = useState(null)
  const [rolePermissions, setRolePermissions] = useState([])
  const [savingRole, setSavingRole] = useState(false)
  const [roleError, setRoleError] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [newRoleName, setNewRoleName] = useState('')
  const [newRoleDescription, setNewRoleDescription] = useState('')
  const [newRolePermissions, setNewRolePermissions] = useState([])
  const [createError, setCreateError] = useState('')
  const [creatingRole, setCreatingRole] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await adminApi.getAccess())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!addOpen && !removeTarget && !createOpen) return undefined
    function handleKey(event) {
      if (event.key !== 'Escape') return
      if (addOpen && !adding) closeAdd()
      if (removeTarget && !removing) closeRemove()
      if (createOpen && !creatingRole) closeCreateRole()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [addOpen, adding, removeTarget, removing, createOpen, creatingRole])

  const permissionLabels = useMemo(() => {
    const labels = {}
    for (const item of data?.permissions ?? []) labels[item.key] = item.label
    return labels
  }, [data])

  const admins = useMemo(() => {
    const term = query.trim().toLowerCase()
    const list = data?.admins ?? []
    if (!term) return list
    return list.filter((admin) =>
      [admin.name, admin.email, admin.role_name]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(term)),
    )
  }, [data, query])

  const candidates = useMemo(() => {
    const term = addSearch.trim().toLowerCase()
    const list = data?.candidates ?? []
    if (!term) return list
    return list.filter((candidate) =>
      [candidate.name, candidate.email]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(term)),
    )
  }, [data, addSearch])

  async function changeRole(admin, roleId) {
    const role = data?.roles?.find((item) => item.id === Number(roleId))
    if (!role || role.id === admin.role_id) return
    setSavingId(admin.id)
    setError('')
    try {
      const next = await adminApi.updateAdminRole(admin.id, role.id)
      setData(next)
      notify(`${admin.name} is now ${role.name}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingId(null)
    }
  }

  async function exportReport() {
    setExporting(true)
    try {
      const { blob, filename } = await adminApi.exportAdmins()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename || 'docvault-access.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      notify(`Exported ${formatCount(data?.summary?.administrators ?? 0)} administrators`)
    } catch (err) {
      notify(err.message)
    } finally {
      setExporting(false)
    }
  }

  function openAdd() {
    const roles = data?.roles ?? []
    const defaultRole = roles.find((role) => role.name !== 'Super Admin') ?? roles[0]
    setAddSearch('')
    setAddUserId(null)
    setAddRoleId(defaultRole ? String(defaultRole.id) : '')
    setAddError('')
    setAddOpen(true)
  }

  function closeAdd() {
    if (adding) return
    setAddOpen(false)
  }

  async function submitAdd(event) {
    event.preventDefault()
    if (!addUserId) {
      setAddError('Choose the account that should become an administrator.')
      return
    }
    if (!addRoleId) {
      setAddError('Choose a role for this administrator.')
      return
    }
    const candidate = (data?.candidates ?? []).find((item) => item.id === addUserId)
    setAdding(true)
    setAddError('')
    try {
      const next = await adminApi.assignAdmin({
        user_id: addUserId,
        role_id: Number(addRoleId),
      })
      setData(next)
      setAddOpen(false)
      notify(`${candidate?.name ?? 'Account'} added to the admin console`)
    } catch (err) {
      setAddError(err.message)
    } finally {
      setAdding(false)
    }
  }

  function openRemove(admin) {
    setRemoveError('')
    setRemoveTarget(admin)
  }

  function closeRemove() {
    if (removing) return
    setRemoveTarget(null)
    setRemoveError('')
  }

  async function removeAdmin() {
    if (!removeTarget) return
    setRemoving(true)
    setRemoveError('')
    try {
      await adminApi.removeAdmin(removeTarget.id)
      const next = await adminApi.getAccess()
      setData(next)
      notify(`Removed admin access for ${removeTarget.name}`)
      setRemoveTarget(null)
    } catch (err) {
      setRemoveError(err.message)
    } finally {
      setRemoving(false)
    }
  }

  const subtitle = 'Administrator roles, permissions and least-privilege access, read live from MySQL.'

  function openRoleEditor(role) {
    setRoleEditor(role)
    setRolePermissions([...role.permissions])
    setRoleError('')
  }

  function closeRoleEditor() {
    if (savingRole) return
    setRoleEditor(null)
    setRoleError('')
  }

  function togglePermission(key) {
    setRolePermissions((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )
  }

  async function saveRolePermissions() {
    if (!roleEditor) return
    setSavingRole(true)
    setRoleError('')
    try {
      const next = await adminApi.updateRolePermissions(roleEditor.id, rolePermissions)
      setData(next)
      setRoleEditor(null)
      notify(`${roleEditor.name} permissions updated`)
    } catch (err) {
      setRoleError(err.message)
    } finally {
      setSavingRole(false)
    }
  }

  function openCreateRole() {
    setNewRoleName('')
    setNewRoleDescription('')
    setNewRolePermissions([])
    setCreateError('')
    setCreateOpen(true)
  }

  function closeCreateRole() {
    if (creatingRole) return
    setCreateOpen(false)
    setCreateError('')
  }

  function toggleNewRolePermission(key) {
    setNewRolePermissions((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    )
  }

  async function submitCreateRole(event) {
    event.preventDefault()
    const name = newRoleName.trim()
    if (name.length < 2) {
      setCreateError('Enter a role name with at least 2 characters.')
      return
    }
    if (!newRolePermissions.length) {
      setCreateError('Select at least one permission for this role.')
      return
    }
    setCreatingRole(true)
    setCreateError('')
    try {
      const next = await adminApi.createRole({
        name,
        description: newRoleDescription.trim() || null,
        permissions: newRolePermissions,
      })
      setData(next)
      setCreateOpen(false)
      notify(`${name} role created`)
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setCreatingRole(false)
    }
  }

  if (!data && loading) {
    return (
      <AdminLayout title="Access & Roles" subtitle={subtitle}>
        <section className="panel">
          <p className="panel-empty">Reading administrator roles from MySQL…</p>
        </section>
      </AdminLayout>
    )
  }

  if (!data && error) {
    return (
      <AdminLayout title="Access & Roles" subtitle={subtitle}>
        <section className="panel">
          <div className="content-alert"><AlertCircle size={14} /> {error}</div>
          <button className="btn btn-white" onClick={load}>Retry</button>
        </section>
      </AdminLayout>
    )
  }

  const summary = data?.summary ?? { administrators: 0, super_admins: 0, mfa_coverage: 0, roles: 0 }
  const roles = data?.roles ?? []

  return (
    <AdminLayout
      title="Access & Roles"
      subtitle={subtitle}
      actions={
        <>
          <button className="btn btn-white" onClick={exportReport} disabled={exporting}>
            <Download size={14} /> {exporting ? 'Exporting…' : 'Export report'}
          </button>
          <button className="btn btn-primary" onClick={openAdd}>
            <Plus size={14} /> Add administrator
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
          <div className="stat-label">ADMINISTRATORS</div>
          <div className="stat-value">{formatCount(summary.administrators)}</div>
          <div className="stat-foot">
            {formatCount(summary.roles)} role types defined in MySQL
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">SUPER ADMINS</div>
          <div className="stat-value">{formatCount(summary.super_admins)}</div>
          <div className="stat-foot">Full platform access</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">MFA COVERAGE</div>
          <div className="stat-value">{summary.mfa_coverage}%</div>
          <div className="stat-foot">
            {summary.administrators
              ? 'Two-factor enabled on admin accounts'
              : 'No administrators to protect yet'}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">PERMISSIONS</div>
          <div className="stat-value">{formatCount(data?.permissions?.length ?? 0)}</div>
          <div className="stat-foot">Keys mapped to admin roles</div>
        </div>
      </div>

      <section className="panel admin-table-panel">
        <div className="admin-toolbar">
          <label className="admin-search">
            <Search size={13} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search administrators by name, email or role…"
            />
          </label>
          <button className="btn btn-white" onClick={load} disabled={loading}>
            <RefreshCw size={13} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button className="btn btn-primary" onClick={openAdd}>
            <UserPlus size={14} /> Add administrator
          </button>
        </div>
        <div className="admin-table">
          <div className="admin-table-head admin-access-cols">
            <span>ADMINISTRATOR</span>
            <span>EMAIL</span>
            <span>ROLE</span>
            <span>MFA</span>
            <span>LAST ACTIVE</span>
            <span>STATUS</span>
            <span>ACTIONS</span>
          </div>
          {admins.map((admin, index) => (
            <div className="admin-table-row admin-access-cols" key={admin.id}>
              <div className="admin-user-cell">
                <span className="access-identity">
                  <span className={`avatar small ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                    {initials(admin.name)}
                  </span>
                  <strong>{admin.name}</strong>
                </span>
              </div>
              <span className="access-email">{admin.email}</span>
              <span>
                <select
                  className="admin-role-select"
                  value={admin.role_id}
                  onChange={(event) => changeRole(admin, event.target.value)}
                  disabled={savingId === admin.id}
                  aria-label={`Role for ${admin.name}`}
                >
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </span>
              <span>
                {admin.two_factor_enabled ? (
                  <span className="pill green">On</span>
                ) : (
                  <span className="pill amber">Off</span>
                )}
              </span>
              <span>{relativeTime(admin.last_login_at)}</span>
              <span>
                <span className={`pill ${STATUS_TONES[admin.status] ?? 'plain'}`}>
                  {statusLabel(admin.status)}
                </span>
              </span>
              <span>
                <button
                  className="link-accent danger"
                  onClick={() => openRemove(admin)}
                  title={`Remove admin access for ${admin.name}`}
                >
                  Remove
                </button>
              </span>
            </div>
          ))}
          {!admins.length && !loading && (
            <p className="admin-empty">
              {query
                ? 'No administrators match this search.'
                : 'No administrator roles assigned yet. Add an existing account to grant console access.'}
            </p>
          )}
          {!admins.length && loading && (
            <p className="admin-empty">Loading administrators…</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <span className="panel-title">Role definitions &amp; permissions</span>
          <span className="role-head-actions">
            <span className="admin-session">{formatCount(roles.length)} ROLES</span>
            <button className="btn btn-white" onClick={openCreateRole}>
              <Plus size={13} /> Create role
            </button>
          </span>
        </div>
        {roles.map((role) => (
          <div className="admin-role-row" key={role.id}>
            <div className="admin-role-main">
              <strong>
                {role.name}
                {role.is_system && <span className="pill gray role-system-tag">System</span>}
              </strong>
              <p>{role.description}</p>
              <div className="admin-role-perms">
                {role.permissions.length ? (
                  role.permissions.map((key) => (
                    <span className="perm-chip" key={key}>
                      {permissionLabels[key] ?? key}
                    </span>
                  ))
                ) : (
                  <span className="perm-chip empty">No permissions recorded</span>
                )}
              </div>
            </div>
            <div className="admin-role-side">
              <span className="pill gray">
                {formatCount(role.admin_count)} admin{role.admin_count === 1 ? '' : 's'}
              </span>
              <small>{formatCount(role.permissions.length)} permissions</small>
              <button
                className="btn btn-white"
                onClick={() => openRoleEditor(role)}
                disabled={role.is_system}
                title={role.is_system ? 'Super Admin always has every permission' : 'Edit permissions'}
              >
                Edit permissions
              </button>
            </div>
          </div>
        ))}
        {!roles.length && <p className="admin-empty">No roles are defined in MySQL yet.</p>}
      </section>

      {roleEditor && (
        <div className="modal-overlay" onClick={closeRoleEditor}>
          <section
            className="panel admin-modal access-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-editor-title"
          >
            <div className="panel-head invite-head">
              <div className="invite-head-copy">
                <span className="invite-head-icon"><ShieldCheck size={15} /></span>
                <div>
                  <span className="panel-title" id="role-editor-title">
                    {roleEditor.name} permissions
                  </span>
                  <p>Choose which admin console sections this role can open.</p>
                </div>
              </div>
              <button className="content-icon-btn" onClick={closeRoleEditor} aria-label="Close" disabled={savingRole}>
                <X size={14} />
              </button>
            </div>
            <div className="admin-modal-body permission-list">
              {(data?.permissions ?? []).map((permission) => (
                <label className="permission-toggle" key={permission.key}>
                  <input
                    type="checkbox"
                    checked={rolePermissions.includes(permission.key)}
                    onChange={() => togglePermission(permission.key)}
                    disabled={savingRole}
                  />
                  <span>
                    <strong>{permission.label}</strong>
                    <small>{permission.description}</small>
                  </span>
                </label>
              ))}
              {roleError && (
                <div className="content-alert" role="alert">
                  <AlertCircle size={14} /> {roleError}
                </div>
              )}
            </div>
            <div className="content-editor-foot">
              <button className="btn btn-white" onClick={closeRoleEditor} disabled={savingRole}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={saveRolePermissions} disabled={savingRole}>
                {savingRole ? 'Saving…' : 'Save permissions'}
              </button>
            </div>
          </section>
        </div>
      )}

      {createOpen && (
        <div className="modal-overlay" onClick={closeCreateRole}>
          <section
            className="panel admin-modal access-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-role-title"
          >
            <form onSubmit={submitCreateRole}>
              <div className="panel-head invite-head">
                <div className="invite-head-copy">
                  <span className="invite-head-icon"><ShieldCheck size={15} /></span>
                  <div>
                    <span className="panel-title" id="create-role-title">
                      Create role
                    </span>
                    <p>Name the role and choose the sections it can open.</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="content-icon-btn"
                  onClick={closeCreateRole}
                  aria-label="Close"
                  disabled={creatingRole}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="admin-modal-body">
                <label className="content-field">
                  <span>Role name</span>
                  <input
                    value={newRoleName}
                    onChange={(event) => setNewRoleName(event.target.value)}
                    maxLength={100}
                    placeholder="For example: Support Agent"
                    disabled={creatingRole}
                    required
                  />
                </label>
                <label className="content-field">
                  <span>Description</span>
                  <input
                    value={newRoleDescription}
                    onChange={(event) => setNewRoleDescription(event.target.value)}
                    maxLength={255}
                    placeholder="What this role is for"
                    disabled={creatingRole}
                  />
                </label>
                <div className="permission-list">
                  {(data?.permissions ?? []).map((permission) => (
                    <label className="permission-toggle" key={permission.key}>
                      <input
                        type="checkbox"
                        checked={newRolePermissions.includes(permission.key)}
                        onChange={() => toggleNewRolePermission(permission.key)}
                        disabled={creatingRole}
                      />
                      <span>
                        <strong>{permission.label}</strong>
                        <small>{permission.description}</small>
                      </span>
                    </label>
                  ))}
                </div>
                {createError && (
                  <div className="content-alert" role="alert">
                    <AlertCircle size={14} /> {createError}
                  </div>
                )}
              </div>
              <div className="content-editor-foot">
                <button
                  type="button"
                  className="btn btn-white"
                  onClick={closeCreateRole}
                  disabled={creatingRole}
                >
                  Cancel
                </button>
                <button className="btn btn-primary" type="submit" disabled={creatingRole}>
                  <Plus size={14} /> {creatingRole ? 'Creating…' : 'Create role'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {addOpen && (
        <div className="modal-overlay" onClick={closeAdd}>
          <section
            className="panel admin-modal access-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-admin-title"
          >
            <form onSubmit={submitAdd}>
              <div className="panel-head invite-head">
                <div className="invite-head-copy">
                  <span className="invite-head-icon">
                    <ShieldCheck size={15} />
                  </span>
                  <div>
                    <span className="panel-title" id="add-admin-title">
                      Add administrator
                    </span>
                    <p>Grant an existing DocVault account access to this console.</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="content-icon-btn"
                  onClick={closeAdd}
                  aria-label="Close"
                  disabled={adding}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="admin-modal-body">
                <label className="admin-search access-search">
                  <Search size={13} />
                  <input
                    value={addSearch}
                    onChange={(event) => setAddSearch(event.target.value)}
                    placeholder="Search accounts by name or email…"
                  />
                </label>
                <div className="access-candidates">
                  {candidates.map((candidate) => (
                    <button
                      type="button"
                      key={candidate.id}
                      className={`access-candidate ${addUserId === candidate.id ? 'selected' : ''}`}
                      onClick={() => setAddUserId(candidate.id)}
                    >
                      <span className="avatar small dark">{initials(candidate.name)}</span>
                      <span className="access-candidate-copy">
                        <strong>{candidate.name}</strong>
                        <small>{candidate.email}</small>
                      </span>
                      <span className={`pill ${STATUS_TONES[candidate.status] ?? 'plain'}`}>
                        {statusLabel(candidate.status)}
                      </span>
                    </button>
                  ))}
                  {!candidates.length && (
                    <p className="admin-empty">
                      {addSearch
                        ? 'No accounts match this search.'
                        : 'Every active account already has an administrator role. Invite someone from the Users page first.'}
                    </p>
                  )}
                </div>
                <label className="content-field access-role-field">
                  <span>Role</span>
                  <select
                    className="admin-filter-select"
                    value={addRoleId}
                    onChange={(event) => setAddRoleId(event.target.value)}
                    disabled={adding}
                  >
                    {roles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name} — {role.description}
                      </option>
                    ))}
                  </select>
                </label>
                {addError && (
                  <div className="content-alert" role="alert">
                    <AlertCircle size={14} /> {addError}
                  </div>
                )}
              </div>
              <div className="content-editor-foot">
                <button
                  type="button"
                  className="btn btn-white"
                  onClick={closeAdd}
                  disabled={adding}
                >
                  Cancel
                </button>
                <button className="btn btn-primary" type="submit" disabled={adding}>
                  <Plus size={14} /> {adding ? 'Adding…' : 'Add administrator'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {removeTarget && (
        <div className="modal-overlay" onClick={closeRemove}>
          <section
            className="panel admin-modal"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-admin-title"
          >
            <div className="panel-head">
              <span className="panel-title" id="remove-admin-title">
                Remove admin access
              </span>
              <button
                className="content-icon-btn"
                onClick={closeRemove}
                aria-label="Close"
                disabled={removing}
              >
                <X size={14} />
              </button>
            </div>
            <div className="admin-modal-body admin-delete-confirm">
              <span className="admin-delete-icon">
                <Trash2 size={18} />
              </span>
              <h3>Remove {removeTarget.name} from the console?</h3>
              <p>
                {removeTarget.email} keeps their DocVault account, documents and billing, but loses
                the <strong>{removeTarget.role_name}</strong> role and access to this admin console.
              </p>
              <p className="content-hint">
                Account created {formatDate(removeTarget.created_at)} · last active{' '}
                {relativeTime(removeTarget.last_login_at)}.
              </p>
              {removeError && (
                <div className="content-alert" role="alert">
                  <AlertCircle size={14} /> {removeError}
                </div>
              )}
            </div>
            <div className="content-editor-foot">
              <button className="btn btn-white" onClick={closeRemove} disabled={removing}>
                Keep access
              </button>
              <button className="btn btn-danger" onClick={removeAdmin} disabled={removing}>
                <Trash2 size={14} /> {removing ? 'Removing…' : 'Remove admin access'}
              </button>
            </div>
          </section>
        </div>
      )}
    </AdminLayout>
  )
}
