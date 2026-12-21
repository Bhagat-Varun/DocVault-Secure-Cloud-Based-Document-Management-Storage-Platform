import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  UserPlus,
  Plus,
  Check,
  X,
  Send,
  FileText,
  ChevronDown,
  Loader2,
  AlertCircle,
  Trash2,
  Users,
  Search,
  Eye,
  PencilLine,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import DocumentViewer from '../components/DocumentViewer'
import DocumentEditor from '../components/DocumentEditor'
import SelectMenu from '../components/SelectMenu'
import { useUI } from '../ui'
import { teamsApi, ROLE_OPTIONS, DOCUMENT_PERMISSIONS } from '../lib/teamsApi'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { isEditable } from '../lib/fileFormats'
import { formatDate, initials, relativeTime } from '../lib/format'

const AVATAR_COLORS = ['brown', 'slate', 'green', 'amber']

function avatarColor(id) {
  const value = String(id || '')
  let hash = 0
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) % 997
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}

function roleLabel(role) {
  if (role === 'owner') return 'Owner'
  return ROLE_OPTIONS.find((option) => option.value === role)?.label || role
}

const ROLE_CAP = { owner: 3, admin: 3, editor: 2, viewer: 1 }
const PERMISSION_RANK = { view: 1, edit: 2, manage: 3 }
const PERMISSION_SHORT = { view: 'View', edit: 'Edit', manage: 'Manage' }

function cappedPermission(permission, role) {
  const value = Math.min(PERMISSION_RANK[permission] || 1, ROLE_CAP[role] || 1)
  return value === 3 ? 'manage' : value === 2 ? 'edit' : 'view'
}

function permissionLabel(permission) {
  return DOCUMENT_PERMISSIONS.find((option) => option.value === permission)?.label || permission
}

export default function Team() {
  const { notify } = useUI()
  const [teams, setTeams] = useState([])
  const [activeId, setActiveId] = useState('')
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [confirmingRemoval, setConfirmingRemoval] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const [invite, setInvite] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('editor')
  const [inviteError, setInviteError] = useState('')
  const [invitations, setInvitations] = useState([])
  const [inviteBusy, setInviteBusy] = useState('')

  const [creating, setCreating] = useState(false)
  const [newTeamName, setNewTeamName] = useState('')
  const [createError, setCreateError] = useState('')

  const [teamPickerOpen, setTeamPickerOpen] = useState(false)
  const pickerRef = useRef(null)

  const [shareOpen, setShareOpen] = useState(false)
  const [shareSeed, setShareSeed] = useState(null)
  const [ownedDocs, setOwnedDocs] = useState([])
  const [ownedLoading, setOwnedLoading] = useState(false)
  const [sharePicks, setSharePicks] = useState({})
  const [shareQuery, setShareQuery] = useState('')
  const [shareScope, setShareScope] = useState('everyone')
  const [shareGrants, setShareGrants] = useState({})
  const [shareError, setShareError] = useState('')

  const [commentDocId, setCommentDocId] = useState('')
  const [comments, setComments] = useState([])
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [comment, setComment] = useState('')

  const [viewDoc, setViewDoc] = useState(null)
  const [viewEditing, setViewEditing] = useState(false)
  const [viewReload, setViewReload] = useState(0)

  const loadDetail = useCallback(async (teamId) => {
    if (!teamId) {
      setDetail(null)
      return
    }
    setDetailLoading(true)
    setError('')
    try {
      const data = await teamsApi.get(teamId)
      setDetail(data)
      setCommentDocId(data.documents?.[0]?.document_public_id || '')
    } catch (err) {
      setDetail(null)
      setError(err.message || 'Could not load that team.')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const loadTeams = useCallback(
    async (preferId) => {
      setLoading(true)
      setError('')
      try {
        const [rows, pending] = await Promise.all([
          teamsApi.list(),
          teamsApi.invitations().catch(() => []),
        ])
        const list = Array.isArray(rows) ? rows : []
        setTeams(list)
        setInvitations(Array.isArray(pending) ? pending : [])
        const next =
          preferId && list.some((team) => team.public_id === preferId)
            ? preferId
            : list[0]?.public_id || ''
        setActiveId(next)
        if (next) {
          await loadDetail(next)
        } else {
          setDetail(null)
        }
      } catch (err) {
        setError(err.message || 'Could not load your teams.')
      } finally {
        setLoading(false)
      }
    },
    [loadDetail],
  )

  useEffect(() => {
    loadTeams()
  }, [loadTeams])

  const capabilities = detail?.capabilities || {}
  const myRole = detail?.team.my_role

  const sharedIds = useMemo(
    () => new Set((detail?.documents || []).map((row) => row.document_public_id)),
    [detail],
  )
  const shareable = useMemo(
    () => ownedDocs.filter((doc) => !sharedIds.has(doc.public_id)),
    [ownedDocs, sharedIds],
  )
  const shareRows = useMemo(() => {
    if (shareSeed) {
      return shareSeed.map((row) => ({
        public_id: row.document_public_id,
        name: row.name,
        file_type: row.file_type,
        file_size_bytes: row.file_size_bytes,
      }))
    }
    return shareable.map((doc) => ({
      public_id: doc.public_id,
      name: doc.name,
      file_type: doc.file_type,
      file_size_bytes: doc.file_size_bytes,
    }))
  }, [shareSeed, shareable])
  const visibleShareRows = useMemo(() => {
    const term = shareQuery.trim().toLowerCase()
    if (!term) return shareRows
    return shareRows.filter((row) => row.name.toLowerCase().includes(term))
  }, [shareRows, shareQuery])
  const allShareRowsPicked =
    visibleShareRows.length > 0 &&
    visibleShareRows.every((row) => Boolean(sharePicks[row.public_id]))

  function toggleAllShareRows() {
    setSharePicks((current) => {
      if (visibleShareRows.every((row) => current[row.public_id])) return {}
      return Object.fromEntries(
        visibleShareRows.map((row) => [row.public_id, current[row.public_id] || 'view']),
      )
    })
  }

  useEffect(() => {
    if (!teamPickerOpen) return undefined

    function onPointerDown(event) {
      if (pickerRef.current && !pickerRef.current.contains(event.target)) {
        setTeamPickerOpen(false)
      }
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') setTeamPickerOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [teamPickerOpen])

  async function switchTeam(teamId) {
    if (!teamId || teamId === activeId) return
    setActiveId(teamId)
    setComments([])
    setCommentDocId('')
    await loadDetail(teamId)
  }

  async function changeRole(member, role) {
    if (!detail || role === member.role || busy) return
    setBusy(`role-${member.id}`)
    try {
      const updated = await teamsApi.updateMember(detail.team.public_id, member.id, role)
      setDetail((current) => ({
        ...current,
        members: current.members.map((row) => (row.id === member.id ? updated : row)),
      }))
      notify(`${member.name.split(' ')[0]} is now ${roleLabel(role)}`)
    } catch (err) {
      notify(err.message || 'That role change was not allowed.')
    } finally {
      setBusy('')
    }
  }

  async function removeMember(member) {
    const key = `member-${member.id}`
    if (confirmingRemoval !== key) {
      setConfirmingRemoval(key)
      window.setTimeout(() => setConfirmingRemoval(''), 4000)
      return
    }
    setBusy(key)
    try {
      await teamsApi.removeMember(detail.team.public_id, member.id)
      setDetail((current) => ({
        ...current,
        team: {
          ...current.team,
          member_count:
            member.status === 'active'
              ? Math.max(0, current.team.member_count - 1)
              : current.team.member_count,
        },
        members: current.members.filter((row) => row.id !== member.id),
      }))
      notify(`${member.name} removed from the team`)
    } catch (err) {
      notify(err.message || 'That member could not be removed.')
    } finally {
      setBusy('')
      setConfirmingRemoval('')
    }
  }

  async function sendInvite() {
    const email = inviteEmail.trim().toLowerCase()
    if (!email) {
      setInviteError('Enter an email address first.')
      return
    }
    setBusy('invite')
    setInviteError('')
    try {
      const member = await teamsApi.invite(detail.team.public_id, { email, role: inviteRole })
      setDetail((current) => ({
        ...current,
        members: [...current.members, member],
      }))
      setInvite(false)
      setInviteEmail('')
      setInviteRole('editor')
      notify(`Invitation sent to ${email}. They must accept before joining.`)
    } catch (err) {
      setInviteError(err.message || 'The invite could not be sent.')
    } finally {
      setBusy('')
    }
  }

  async function respondInvite(invitation, decision) {
    if (inviteBusy) return
    setInviteBusy(`${decision}-${invitation.id}`)
    try {
      if (decision === 'accept') {
        await teamsApi.acceptInvitation(invitation.id)
        notify(`You joined ${invitation.team_name}`)
      } else {
        await teamsApi.declineInvitation(invitation.id)
        notify(`Invitation to ${invitation.team_name} declined`)
      }
      setInvitations((rows) => rows.filter((row) => row.id !== invitation.id))
      window.dispatchEvent(new Event('docvault:nav-changed'))
      if (decision === 'accept') await loadTeams(invitation.team_public_id)
    } catch (err) {
      notify(err.message || 'That invitation could not be handled.')
    } finally {
      setInviteBusy('')
    }
  }

  async function createTeam() {
    const name = newTeamName.trim()
    if (!name) {
      setCreateError('Give the team a name first.')
      return
    }
    setBusy('create')
    setCreateError('')
    try {
      const team = await teamsApi.create(name)
      setCreating(false)
      setNewTeamName('')
      notify(`${team.name} created`)
      window.dispatchEvent(new Event('docvault:nav-changed'))
      await loadTeams(team.public_id)
    } catch (err) {
      setCreateError(err.message || 'The team could not be created.')
    } finally {
      setBusy('')
    }
  }

  async function deleteTeam() {
    if (!detail || busy === 'delete') return
    const name = detail.team.name
    setBusy('delete')
    setDeleteError('')
    try {
      await teamsApi.remove(detail.team.public_id)
      setDeleting(false)
      setShareOpen(false)
      setDetail(null)
      notify(`${name} deleted. Shared documents stay in their owners’ vaults.`)
      window.dispatchEvent(new Event('docvault:nav-changed'))
      await loadTeams()
    } catch (err) {
      setDeleteError(err.message || 'The team could not be deleted.')
    } finally {
      setBusy('')
    }
  }

  async function loadOwnedDocs() {
    setOwnedLoading(true)
    try {
      const data = await documentsApi.list({ limit: 100 })
      setOwnedDocs(Array.isArray(data?.documents) ? data.documents : [])
    } catch (err) {
      setShareError(err.message || 'Could not load your documents.')
    } finally {
      setOwnedLoading(false)
    }
  }

  async function openShare() {
    setShareOpen(true)
    setShareSeed(null)
    setShareError('')
    setSharePicks({})
    setShareQuery('')
    setShareScope('everyone')
    setShareGrants({})
    if (ownedDocs.length) return
    await loadOwnedDocs()
  }

  async function editShare(row) {
    setShareOpen(true)
    setShareSeed([row])
    setShareError('')
    setShareQuery('')
    setSharePicks({ [row.document_public_id]: row.permission })
    setShareScope(row.shared_with_everyone ? 'everyone' : 'members')
    setShareGrants(
      Object.fromEntries(
        row.shared_with.map((grant) => {
          const role = detail?.members?.find((member) => member.id === grant.member_id)?.role
          return [grant.member_id, cappedPermission(grant.permission, role)]
        }),
      ),
    )
    if (!ownedDocs.length) await loadOwnedDocs()
  }

  function toggleShareDoc(documentId) {
    setSharePicks((current) => {
      const next = { ...current }
      if (next[documentId]) delete next[documentId]
      else next[documentId] = 'view'
      return next
    })
  }

  function toggleShareMember(memberId) {
    setShareGrants((current) => {
      const next = { ...current }
      if (next[memberId]) delete next[memberId]
      else next[memberId] = 'view'
      return next
    })
  }

  async function submitShare() {
    const picks = Object.entries(sharePicks)
    if (picks.length === 0) {
      setShareError('Tick at least one document to share.')
      return
    }
    const members =
      shareScope === 'members'
        ? Object.entries(shareGrants).map(([memberId, permission]) => ({
            member_id: Number(memberId),
            permission,
          }))
        : []
    if (shareScope === 'members' && members.length === 0) {
      setShareError('Choose at least one member, or share with the whole team.')
      return
    }
    setBusy('share')
    setShareError('')
    try {
      // A document shared by another admin cannot go through the owner-only
      // bulk endpoint; a single update keeps their access editable.
      const foreign = shareSeed?.find((row) => !row.is_owner)
      if (foreign) {
        const [documentId, permission] = picks[0]
        const updated = await teamsApi.updateDocument(
          detail.team.public_id,
          documentId,
          { permission, members },
        )
        setDetail((current) => ({
          ...current,
          documents: current.documents.map((item) =>
            item.document_public_id === updated.document_public_id ? updated : item,
          ),
        }))
        notify('Document access updated')
      } else {
        const rows = await teamsApi.shareDocuments(detail.team.public_id, {
          documents: picks.map(([document_public_id, permission]) => ({
            document_public_id,
            permission,
          })),
          members,
        })
        setDetail((current) => {
          const incoming = new Map(rows.map((row) => [row.document_public_id, row]))
          const kept = current.documents.filter(
            (row) => !incoming.has(row.document_public_id),
          )
          const added = [...incoming.keys()].filter(
            (id) => !current.documents.some((row) => row.document_public_id === id),
          ).length
          return {
            ...current,
            team: {
              ...current.team,
              document_count: current.team.document_count + added,
            },
            documents: [...rows, ...kept],
          }
        })
        notify(
          `${rows.length} document${rows.length === 1 ? '' : 's'} ${
            members.length ? 'shared with the selected members' : 'shared with the whole team'
          }`,
        )
      }
      setShareOpen(false)
    } catch (err) {
      setShareError(err.message || 'Those documents could not be shared.')
    } finally {
      setBusy('')
    }
  }

  async function changePermission(row, permission) {
    if (permission === row.permission || busy) return
    setBusy(`doc-${row.document_public_id}`)
    try {
      const updated = await teamsApi.updateDocument(
        detail.team.public_id,
        row.document_public_id,
        { permission },
      )
      setDetail((current) => ({
        ...current,
        documents: current.documents.map((item) =>
          item.document_public_id === row.document_public_id ? updated : item,
        ),
      }))
      notify('Document access updated')
    } catch (err) {
      notify(err.message || 'That document access could not be changed.')
    } finally {
      setBusy('')
    }
  }

  function openTeamDoc(row) {
    setViewDoc(row)
    setViewEditing(false)
    setViewReload(0)
  }

  function closeTeamDoc() {
    setViewDoc(null)
    setViewEditing(false)
    setViewReload(0)
  }

  async function unshare(row) {
    setBusy(`doc-${row.document_public_id}`)
    try {
      await teamsApi.removeDocument(detail.team.public_id, row.document_public_id)
      setDetail((current) => ({
        ...current,
        team: { ...current.team, document_count: Math.max(0, current.team.document_count - 1) },
        documents: current.documents.filter(
          (item) => item.document_public_id !== row.document_public_id,
        ),
      }))
      if (commentDocId === row.document_public_id) setCommentDocId('')
      notify('Document removed from the team')
    } catch (err) {
      notify(err.message || 'That document could not be removed.')
    } finally {
      setBusy('')
    }
  }

  useEffect(() => {
    let cancelled = false
    if (!commentDocId) {
      setComments([])
      return undefined
    }
    setCommentsLoading(true)
    documentsApi
      .comments(commentDocId)
      .then((rows) => {
        if (!cancelled) setComments(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (!cancelled) setComments([])
      })
      .finally(() => {
        if (!cancelled) setCommentsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [commentDocId])

  async function postComment() {
    if (!comment.trim() || !commentDocId) return
    setBusy('comment')
    try {
      const row = await documentsApi.addComment(commentDocId, comment.trim())
      setComments((list) => [...list, row])
      setComment('')
    } catch (err) {
      notify(err.message || 'The comment could not be posted.')
    } finally {
      setBusy('')
    }
  }

  const selectedDoc = detail?.documents?.find((row) => row.document_public_id === commentDocId)
  const canComment = Boolean(capabilities.comment) && Boolean(commentDocId)
  const canManageMembers = myRole === 'owner' || myRole === 'admin'
  const sharePermissionOptions = DOCUMENT_PERMISSIONS.filter(
    (option) => option.value !== 'manage' || canManageMembers,
  )
  const grantableMembers = detail?.members?.filter((member) => !member.is_me) || []

  // A document grant is capped by the member's team role, so the options shown
  // for one person are only the access they can actually use.
  function permissionOptionsFor(role) {
    return DOCUMENT_PERMISSIONS.filter((option) => {
      if (PERMISSION_RANK[option.value] > (ROLE_CAP[role] || 1)) return false
      if (option.value === 'manage' && !canManageMembers) return false
      return true
    })
  }

  const viewPermission = viewDoc ? PERMISSION_RANK[viewDoc.permission] || 1 : 0
  const viewerDoc = viewDoc
    ? {
        public_id: viewDoc.document_public_id,
        name: viewDoc.name,
        original_filename: viewDoc.name,
        file_type: viewDoc.file_type,
        mime_type: viewDoc.mime_type,
        file_size_bytes: viewDoc.file_size_bytes,
      }
    : null
  const canEditViewed = Boolean(
    viewerDoc && (viewDoc.is_owner || viewPermission >= 2) && isEditable(viewerDoc),
  )

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Team</h1>
          <p className="page-sub">
            {detail
              ? `${detail.team.name} · ${detail.team.member_count} member${
                  detail.team.member_count === 1 ? '' : 's'
                } · ${detail.team.document_count} document${
                  detail.team.document_count === 1 ? '' : 's'
                } shared`
              : 'Members, roles and what each role is allowed to do.'}
          </p>
        </div>
        <div className="page-actions team-actions">
          {teams.length > 0 && (
            <div className="team-picker" ref={pickerRef}>
              <button
                type="button"
                className="team-picker-btn"
                aria-haspopup="listbox"
                aria-expanded={teamPickerOpen}
                onClick={() => setTeamPickerOpen((open) => !open)}
              >
                <span className="team-picker-avatar">
                  {initials(detail?.team.name || teams[0]?.name || 'Team')}
                </span>
                <span className="team-picker-copy">
                  <strong>{detail?.team.name || teams[0]?.name || 'Select a team'}</strong>
                  <small>
                    {teams.length} team{teams.length === 1 ? '' : 's'}
                    {detail ? ` · ${roleLabel(myRole)}` : ''}
                  </small>
                </span>
                <ChevronDown size={14} className={teamPickerOpen ? 'flip' : ''} />
              </button>
              {teamPickerOpen && (
                <div className="team-picker-menu" role="listbox">
                  <span className="team-picker-label">YOUR TEAMS</span>
                  {teams.map((team) => (
                    <button
                      key={team.public_id}
                      type="button"
                      role="option"
                      aria-selected={team.public_id === activeId}
                      className={`team-picker-item ${
                        team.public_id === activeId ? 'active' : ''
                      }`}
                      onClick={() => {
                        setTeamPickerOpen(false)
                        switchTeam(team.public_id)
                      }}
                    >
                      <span className="team-picker-avatar small">{initials(team.name)}</span>
                      <span className="team-picker-item-copy">
                        <strong>{team.name}</strong>
                        <small>
                          {team.member_count} member{team.member_count === 1 ? '' : 's'} ·{' '}
                          {roleLabel(team.my_role)}
                        </small>
                      </span>
                      {team.public_id === activeId && <Check size={14} />}
                    </button>
                  ))}

                </div>
              )}
            </div>
          )}
          <button className="btn btn-white" onClick={() => setCreating(true)}>
            <Plus size={14} /> New team
          </button>
          {detail && capabilities.invite_members && (
            <button className="btn btn-primary" onClick={() => setInvite(true)}>
              <UserPlus size={14} /> Invite members
            </button>
          )}
        </div>
      </div>

      {invitations.length > 0 && (
        <section className="panel invitations-panel">
          <div className="panel-head">
            <span className="panel-title">Invitations · {invitations.length}</span>
            <span className="team-role-note">Accept before you join</span>
          </div>
          <div className="invitation-list">
            {invitations.map((invitation) => (
              <div className="invitation-row" key={invitation.id}>
                <span className="invitation-icon">
                  <UserPlus size={15} />
                </span>
                <div className="invitation-copy">
                  <strong>{invitation.team_name}</strong>
                  <small>
                    {invitation.inviter_name} invited you as {roleLabel(invitation.role)}
                    {invitation.created_at ? ` · ${relativeTime(invitation.created_at)}` : ''}
                  </small>
                </div>
                <div className="invitation-actions">
                  <button
                    type="button"
                    className="btn btn-white btn-sm"
                    disabled={Boolean(inviteBusy)}
                    onClick={() => respondInvite(invitation, 'decline')}
                  >
                    <X size={12} /> Decline
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={Boolean(inviteBusy)}
                    onClick={() => respondInvite(invitation, 'accept')}
                  >
                    <Check size={12} /> Accept
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading && (
        <section className="panel team-loading">
          <Loader2 size={18} className="spin" />
          <strong>Loading your teams…</strong>
        </section>
      )}

      {!loading && error && (
        <section className="panel team-loading">
          <AlertCircle size={18} />
          <strong>{error}</strong>
          <button className="btn btn-white" onClick={() => loadTeams()}>
            Try again
          </button>
        </section>
      )}

      {!loading && !error && teams.length === 0 && (
        <section className="panel team-empty">
          <div className="eyebrow">Team workspaces</div>
          <h3 className="serif">No teams yet.</h3>
          <p>
            Create a team, invite members and share specific documents from your vault with
            view, edit or manage access.
          </p>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus size={14} /> Create your first team
          </button>
        </section>
      )}

      {!loading && !error && teams.length > 0 && (
        <>
          {detailLoading || !detail ? (
            <section className="panel team-loading">
              <Loader2 size={18} className="spin" />
              <strong>Loading team…</strong>
            </section>
          ) : (
            <div className="team-layout">
              <div className="team-left">
                <section className="panel members-panel">
                  <div className="panel-head">
                    <span className="panel-title">Members · {detail.members.length}</span>
                    <span className="team-role-note">You are {roleLabel(myRole)}</span>
                  </div>
                  <div className="members-table">
                    <div className="members-thead">
                      <span>MEMBER</span>
                      <span>ROLE</span>
                      <span>JOINED</span>
                      <span>STATUS</span>
                      <span />
                    </div>
                    {detail.members.map((member) => {
                      const controllable =
                        capabilities.manage_roles &&
                        member.role !== 'owner' &&
                        !member.is_me &&
                        (myRole === 'owner' || member.role !== 'admin')
                      const removable =
                        capabilities.remove_members &&
                        member.role !== 'owner' &&
                        !member.is_me &&
                        (myRole === 'owner' || member.role !== 'admin')
                      return (
                        <div className="member-row" key={member.id}>
                          <div className="member-id">
                            <span className={`avatar ${avatarColor(member.id)}`}>
                              {initials(member.name)}
                            </span>
                            <div>
                              <strong>
                                {member.name}
                                {member.is_me ? ' (you)' : ''}
                              </strong>
                              <small>{member.email}</small>
                            </div>
                          </div>
                          <div className="role-cell">
                            {controllable ? (
                              <SelectMenu
                                value={member.role}
                                options={ROLE_OPTIONS}
                                onChange={(value) => changeRole(member, value)}
                                disabled={busy === `role-${member.id}`}
                                ariaLabel={`Role for ${member.name}`}
                                className="member-role-select"
                                menuWidth={192}
                              />
                            ) : (
                              <span className={member.role === 'owner' ? 'role-owner' : 'role-static'}>
                                {roleLabel(member.role)}
                              </span>
                            )}
                          </div>
                          <span className="member-active">
                            {member.status === 'pending'
                              ? 'Invite sent'
                              : member.joined_at
                                ? relativeTime(member.joined_at)
                                : '—'}
                          </span>
                          <span className={`member-status ${member.status === 'pending' ? 'pending' : ''}`}>
                            {member.status === 'pending' ? 'Pending' : 'Active'}
                          </span>
                          <span className="member-actions">
                            {removable && (
                              <button
                                className={`icon-btn bare member-remove ${
                                  confirmingRemoval === `member-${member.id}` ? 'confirming' : ''
                                }`}
                                title="Remove member"
                                disabled={busy === `member-${member.id}`}
                                onClick={() => removeMember(member)}
                              >
                                <X size={13} />
                              </button>
                            )}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </section>

                <section className="panel team-docs-panel">
                  <div className="panel-head">
                    <span className="panel-title">Shared documents · {detail.documents.length}</span>
                    {capabilities.share_documents && (
                      <button className="link-accent" onClick={openShare}>
                        Share documents
                      </button>
                    )}
                  </div>
                  {detail.documents.length > 0 ? (
                    <div className="team-docs">
                      <div className="team-doc-row team-doc-head">
                        <span>DOCUMENT</span>
                        <span>ACCESS</span>
                        <span>ADDED</span>
                        <span />
                      </div>
                      {detail.documents.map((row) => {
                        const canManage =
                          row.is_owner ||
                          (capabilities.manage_documents &&
                            (myRole === 'owner' || myRole === 'admin'))
                        return (
                          <div className="team-doc-row" key={row.document_public_id}>
                            <div className="team-doc-id">
                              <span className="doc-icon">
                                <FileText size={15} />
                              </span>
                              <span>
                                <strong>{row.name}</strong>
                                <small>
                                  {row.file_type ? `${row.file_type.toUpperCase()} · ` : ''}
                                  {formatFileSize(row.file_size_bytes)} · shared by{' '}
                                  {row.shared_by_name || row.owner_name}
                                  {row.comment_count > 0 ? ` · ${row.comment_count} comments` : ''}
                                </small>
                                <span className="team-doc-access">
                                  <Users size={10} />
                                  {row.shared_with_everyone
                                    ? 'Everyone in the team'
                                    : row.shared_with.map((grant) => grant.name).join(', ')}
                                  <button
                                    className="link-accent"
                                    onClick={() => openTeamDoc(row)}
                                  >
                                    Open
                                  </button>
                                  {canManage && (
                                    <button
                                      className="link-accent"
                                      onClick={() => editShare(row)}
                                    >
                                      Manage access
                                    </button>
                                  )}
                                </span>
                              </span>
                            </div>
                            <div className="role-cell">
                              {canManage ? (
                                <SelectMenu
                                  value={row.permission}
                                  options={sharePermissionOptions}
                                  onChange={(value) => changePermission(row, value)}
                                  disabled={busy === `doc-${row.document_public_id}`}
                                  ariaLabel={`Access for ${row.name}`}
                                  className="doc-access-select"
                                  menuWidth={238}
                                />
                              ) : (
                                <span className="role-static">
                                  {DOCUMENT_PERMISSIONS.find((o) => o.value === row.permission)?.label ||
                                    row.permission}
                                </span>
                              )}
                            </div>
                            <span className="member-active">{formatDate(row.added_at)}</span>
                            <span className="member-actions">
                              <button
                                className="icon-btn bare"
                                title="Open document"
                                onClick={() => openTeamDoc(row)}
                              >
                                <Eye size={13} />
                              </button>
                              {canManage && (
                                <button
                                  className="icon-btn bare member-remove"
                                  title="Remove from team"
                                  disabled={busy === `doc-${row.document_public_id}`}
                                  onClick={() => unshare(row)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="empty-note">No documents have been shared with this team yet.</p>
                  )}
                </section>

                {canManageMembers && (
                <section className="panel member-access-panel">
                  <div className="panel-head">
                    <span className="panel-title">Shared documents by member</span>
                    <span className="team-role-note">Who can open what</span>
                  </div>
                  <div className="member-access-list">
                    {detail.members.map((member) => {
                      const rows = detail.documents
                        .map((doc) => {
                          const grant = doc.shared_with.find(
                            (item) => item.member_id === member.id,
                          )
                          if (doc.shared_with_everyone) {
                            return { doc, permission: cappedPermission(doc.permission, member.role) }
                          }
                          if (grant) {
                            return { doc, permission: cappedPermission(grant.permission, member.role) }
                          }
                          if (member.role === 'owner' || member.role === 'admin') {
                            return { doc, permission: cappedPermission(doc.permission, member.role) }
                          }
                          return null
                        })
                        .filter(Boolean)
                      return (
                        <div className="member-access-row" key={member.id}>
                          <span className={`avatar small ${avatarColor(member.id)}`}>
                            {initials(member.name)}
                          </span>
                          <div className="member-access-body">
                            <div className="member-access-name">
                              <strong>{member.name}</strong>
                              <small>
                                {roleLabel(member.role)} ·{' '}
                                {member.status === 'pending'
                                  ? 'invite pending'
                                  : `${rows.length} document${rows.length === 1 ? '' : 's'}`}
                              </small>
                            </div>
                            {rows.length > 0 ? (
                              <div className="member-access-docs">
                                {rows.map(({ doc, permission }) => (
                                  <span className="access-chip" key={doc.document_public_id}>
                                    {doc.name}
                                    <em>{permissionLabel(permission)}</em>
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <small className="empty-note">No documents shared with them yet.</small>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
                )}
              </div>

              <aside className="team-right">
                <section className="panel comments-panel">
                  <div className="panel-head">
                    <span className="panel-title">Comments</span>
                    {detail.documents.length > 0 && (
                      <div className="team-comment-doc">
                        <SelectMenu
                          value={commentDocId}
                          options={detail.documents.map((row) => ({
                            value: row.document_public_id,
                            label: row.name,
                          }))}
                          onChange={setCommentDocId}
                          ariaLabel="Choose a document to comment on"
                          className="comment-doc-select"
                          menuWidth={258}
                          align="right"
                        />
                      </div>
                    )}
                  </div>
                  <div className="team-comments">
                    {commentsLoading && <p className="empty-note">Loading comments…</p>}
                    {!commentsLoading && !commentDocId && (
                      <p className="empty-note">Share a document to start a discussion.</p>
                    )}
                    {!commentsLoading &&
                      commentDocId &&
                      comments.map((row) => (
                        <div className="team-comment" key={row.id}>
                          <span className={`avatar small ${row.is_mine ? 'amber' : ''}`}>
                            {row.author_initials}
                          </span>
                          <div>
                            <div className="team-comment-head">
                              <strong>{row.author_name}</strong>
                              <span>{relativeTime(row.created_at)}</span>
                            </div>
                            <p>{row.body}</p>
                          </div>
                        </div>
                      ))}
                    {!commentsLoading && commentDocId && comments.length === 0 && (
                      <p className="empty-note">
                        No comments on {selectedDoc?.name || 'this document'} yet.
                      </p>
                    )}
                  </div>
                  <div className="team-comment-input">
                    <input
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder={canComment ? 'Write a comment' : 'You cannot comment in this team'}
                      disabled={!canComment || busy === 'comment'}
                      onKeyDown={(e) => e.key === 'Enter' && postComment()}
                    />
                    <button
                      onClick={postComment}
                      aria-label="Send comment"
                      disabled={!canComment || busy === 'comment'}
                    >
                      <Send size={14} />
                    </button>
                  </div>
                </section>

                {capabilities.manage_team && (
                  <section className="panel danger-panel">
                    <div className="panel-head">
                      <span className="panel-title red-text">Danger zone</span>
                    </div>
                    <div className="danger-body">
                      <strong className="danger-title">Delete this team</strong>
                      <p className="danger-copy">
                        Deleting this team removes every member and the document access it
                        grants. The documents stay in their owners’ vaults.
                      </p>
                      <button
                        className="btn btn-white danger-outline team-delete-btn"
                        onClick={() => {
                          setDeleteError('')
                          setDeleting(true)
                        }}
                      >
                        <Trash2 size={13} /> Delete team
                      </button>
                    </div>
                  </section>
                )}
              </aside>
            </div>
          )}
        </>
      )}

      {invite && detail && (
        <div className="modal-overlay" onMouseDown={() => setInvite(false)}>
          <div className="invite-modal fade-up" onMouseDown={(e) => e.stopPropagation()}>
            <div className="invite-head">
              <h2 className="serif">Invite to {detail.team.name}</h2>
              <button className="icon-btn bare" onClick={() => setInvite(false)}>
                <X size={16} />
              </button>
            </div>
            <p className="muted">
              They get a DocVault notification and must accept before joining. If they do not
              have an account yet, the invitation waits for this email to sign up.
            </p>
            <label className="select-field" style={{ marginTop: 18 }}>
              <span className="field-label">EMAIL ADDRESS</span>
              <input
                className="plain-input"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="name@firm.in"
                autoFocus
              />
            </label>
            <div className="select-field" style={{ marginTop: 14 }}>
              <span className="field-label">ROLE</span>
              <SelectMenu
                value={inviteRole}
                options={ROLE_OPTIONS}
                onChange={setInviteRole}
                ariaLabel="Invite role"
                className="invite-role-select"
                menuWidth={224}
                placement="top"
              />
            </div>
            {inviteError && <p className="form-error">{inviteError}</p>}
            <div className="invite-actions">
              <button className="btn btn-white" onClick={() => setInvite(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy === 'invite'} onClick={sendInvite}>
                {busy === 'invite' ? 'Sending…' : 'Send invite'}
              </button>
            </div>
          </div>
        </div>
      )}

      {creating && (
        <div className="modal-overlay" onMouseDown={() => setCreating(false)}>
          <div className="invite-modal fade-up" onMouseDown={(e) => e.stopPropagation()}>
            <div className="invite-head">
              <h2 className="serif">Create a team</h2>
              <button className="icon-btn bare" onClick={() => setCreating(false)}>
                <X size={16} />
              </button>
            </div>
            <p className="muted">
              You become the owner. Invite members and share documents after creating it.
            </p>
            <label className="select-field" style={{ marginTop: 18 }}>
              <span className="field-label">TEAM NAME</span>
              <input
                className="plain-input"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder="Patel & Shah CA"
                autoFocus
              />
            </label>
            {createError && <p className="form-error">{createError}</p>}
            <div className="invite-actions">
              <button className="btn btn-white" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy === 'create'} onClick={createTeam}>
                {busy === 'create' ? 'Creating…' : 'Create team'}
              </button>
            </div>
          </div>
        </div>
      )}

      {shareOpen && detail && (
        <div className="modal-overlay" onMouseDown={() => setShareOpen(false)}>
          <div className="invite-modal fade-up share-doc-modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="invite-head">
              <h2 className="serif">
                {shareSeed ? 'Manage document access' : `Share with ${detail.team.name}`}
              </h2>
              <button className="icon-btn bare" onClick={() => setShareOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <p className="muted">
              Tick any number of documents and give each one its own access, then choose who
              can open them.
            </p>

            {ownedLoading ? (
              <p className="empty-note">Loading your documents…</p>
            ) : shareRows.length === 0 ? (
              <p className="empty-note">
                {shareSeed
                  ? 'That document is no longer available to share.'
                  : 'Every document you can share is already in this team.'}
              </p>
            ) : (
              <>
                <div className="share-doc-toolbar">
                  <label className="share-doc-search">
                    <Search size={14} />
                    <input
                      value={shareQuery}
                      onChange={(e) => setShareQuery(e.target.value)}
                      placeholder="Search your documents"
                    />
                  </label>
                  <button type="button" className="link-accent" onClick={toggleAllShareRows}>
                    {allShareRowsPicked ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <div className="share-doc-list">
                  {visibleShareRows.map((row) => {
                    const picked = sharePicks[row.public_id]
                    return (
                      <div
                        className={`share-doc-row ${picked ? 'picked' : ''}`}
                        key={row.public_id}
                      >
                        <button
                          type="button"
                          className="share-doc-toggle"
                          onClick={() => toggleShareDoc(row.public_id)}
                        >
                          <span className={`share-check ${picked ? 'on' : ''}`}>
                            {picked && <Check size={11} />}
                          </span>
                          <span className="share-doc-name">
                            <strong>{row.name}</strong>
                            <small>
                              {row.file_type ? `${row.file_type.toUpperCase()} · ` : ''}
                              {formatFileSize(row.file_size_bytes)}
                            </small>
                          </span>
                        </button>
                        {picked && (
                          <span
                            className="share-perm-picks"
                            role="group"
                            aria-label={`Access for ${row.name}`}
                          >
                            {sharePermissionOptions.map((option) => (
                              <button
                                key={option.value}
                                type="button"
                                className={picked === option.value ? 'on' : ''}
                                title={option.hint}
                                onClick={() =>
                                  setSharePicks((current) => ({
                                    ...current,
                                    [row.public_id]: option.value,
                                  }))
                                }
                              >
                                {PERMISSION_SHORT[option.value] || option.label}
                              </button>
                            ))}
                          </span>
                        )}
                      </div>
                    )
                  })}
                  {visibleShareRows.length === 0 && (
                    <p className="empty-note">No document matches “{shareQuery}”.</p>
                  )}
                </div>
                <p className="share-doc-count">
                  {Object.keys(sharePicks).length} of {shareRows.length} selected
                </p>

                <div
                  className="share-scope"
                  role="group"
                  aria-label="Who can open these documents"
                >
                  <button
                    type="button"
                    className={shareScope === 'everyone' ? 'active' : ''}
                    onClick={() => setShareScope('everyone')}
                  >
                    <Users size={13} /> Everyone in team
                  </button>
                  <button
                    type="button"
                    className={shareScope === 'members' ? 'active' : ''}
                    onClick={() => setShareScope('members')}
                  >
                    <UserPlus size={13} /> Specific members
                  </button>
                </div>

                {shareScope === 'everyone' ? (
                  <p className="share-scope-note">
                    Each document keeps the access you picked above for everyone in the team.
                  </p>
                ) : (
                  <div className="share-member-list">
                    {grantableMembers.length === 0 && (
                      <p className="empty-note">Invite another member to share one-to-one.</p>
                    )}
                    {grantableMembers.map((member) => {
                      const selected = Boolean(shareGrants[member.id])
                      return (
                        <div
                          className={`share-member-row ${selected ? 'selected' : ''}`}
                          key={member.id}
                        >
                          <button
                            type="button"
                            className="share-member-toggle"
                            onClick={() => toggleShareMember(member.id)}
                          >
                            <span className={`share-check ${selected ? 'on' : ''}`}>
                              {selected && <Check size={11} />}
                            </span>
                            <span className="share-member-name">
                              <strong>{member.name}</strong>
                              <small>
                                {member.email} · {roleLabel(member.role)}
                                {member.status === 'pending' ? ' · invite pending' : ''}
                              </small>
                            </span>
                          </button>
                          {selected && (
                            <SelectMenu
                              value={shareGrants[member.id]}
                              options={permissionOptionsFor(member.role)}
                              onChange={(value) =>
                                setShareGrants((current) => ({
                                  ...current,
                                  [member.id]: value,
                                }))
                              }
                              ariaLabel={`Access for ${member.name}`}
                              className="share-member-select"
                              menuWidth={224}
                              align="right"
                              placement="top"
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}

            {shareError && <p className="form-error">{shareError}</p>}
            <div className="invite-actions">
              <button className="btn btn-white" onClick={() => setShareOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy === 'share' || ownedLoading || Object.keys(sharePicks).length === 0}
                onClick={submitShare}
              >
                {busy === 'share'
                  ? 'Saving…'
                  : shareSeed
                    ? 'Save access'
                    : `Share ${Object.keys(sharePicks).length} document${
                        Object.keys(sharePicks).length === 1 ? '' : 's'
                      }`}
              </button>
            </div>
          </div>
        </div>
      )}

      {viewDoc && detail && viewerDoc && (
        <div className="modal-overlay" onMouseDown={closeTeamDoc}>
          <div className="team-doc-modal fade-up" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="team-doc-modal-head">
              <div>
                <span className="field-label">TEAM DOCUMENT</span>
                <h2 className="serif">{viewDoc.name}</h2>
                <p>
                  <span>
                    {viewDoc.file_type ? `${viewDoc.file_type.toUpperCase()} · ` : ''}
                    {formatFileSize(viewDoc.file_size_bytes)} · shared by{' '}
                    {viewDoc.shared_by_name || viewDoc.owner_name}
                  </span>
                  <span
                    className={`pill small ${
                      viewDoc.is_owner || viewPermission >= 2 ? 'green' : 'amber'
                    }`}
                  >
                    {viewDoc.is_owner ? 'Owner' : permissionLabel(viewDoc.permission)}
                  </span>
                </p>
              </div>
              <div className="team-doc-modal-actions">
                {canEditViewed && !viewEditing && (
                  <button className="btn btn-white btn-sm" onClick={() => setViewEditing(true)}>
                    <PencilLine size={13} /> Edit content
                  </button>
                )}
                <button className="icon-btn bare" onClick={closeTeamDoc} aria-label="Close document">
                  <X size={16} />
                </button>
              </div>
            </div>

            {viewEditing ? (
              <DocumentEditor
                title={viewDoc.name}
                subtitle={`Editing in ${detail.team.name} — changes are saved in the owner’s vault as a new version.`}
                loader={() =>
                  teamsApi.editor(detail.team.public_id, viewDoc.document_public_id)
                }
                saver={(payload) =>
                  teamsApi.saveContent(
                    detail.team.public_id,
                    viewDoc.document_public_id,
                    payload,
                  )
                }
                onClose={() => setViewEditing(false)}
                onSaved={(result) => {
                  notify(result?.message || 'Saved changes')
                  setViewEditing(false)
                  setViewReload((value) => value + 1)
                  setViewDoc((current) =>
                    current
                      ? {
                          ...current,
                          file_size_bytes: result?.size_bytes ?? current.file_size_bytes,
                        }
                      : current,
                  )
                  loadDetail(detail.team.public_id)
                }}
              />
            ) : (
              <div className="team-doc-viewer">
                <DocumentViewer
                  key={`${viewDoc.document_public_id}-${viewReload}`}
                  doc={viewerDoc}
                  downloadUrl={teamsApi.fileUrl(
                    detail.team.public_id,
                    viewDoc.document_public_id,
                    'download',
                  )}
                  inlineUrl={teamsApi.fileUrl(
                    detail.team.public_id,
                    viewDoc.document_public_id,
                    'inline',
                  )}
                  contentUrl={teamsApi.fileUrl(
                    detail.team.public_id,
                    viewDoc.document_public_id,
                    'inline',
                  )}
                  allowDownload={viewDoc.is_owner || viewPermission >= 2}
                  loadText={() =>
                    teamsApi.text(detail.team.public_id, viewDoc.document_public_id)
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}

      {deleting && detail && (
        <div className="modal-overlay" onMouseDown={() => setDeleting(false)}>
          <div className="invite-modal fade-up" onMouseDown={(e) => e.stopPropagation()}>
            <div className="invite-head">
              <h2 className="serif">Delete {detail.team.name}?</h2>
              <button className="icon-btn bare" onClick={() => setDeleting(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="delete-warning">
              <AlertCircle size={16} />
              <p>
                This permanently deletes the team and removes{' '}
                {detail.team.member_count} member
                {detail.team.member_count === 1 ? '' : 's'}
                {detail.team.document_count > 0
                  ? ` and access to ${detail.team.document_count} shared document${
                      detail.team.document_count === 1 ? '' : 's'
                    }`
                  : ' from this team'}.
                {detail.team.document_count > 0
                  ? ' Those documents stay in their owners’ vaults.'
                  : ' No documents are deleted.'}
              </p>
            </div>
            {deleteError && <p className="form-error">{deleteError}</p>}
            <div className="invite-actions">
              <button className="btn btn-white" onClick={() => setDeleting(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary btn-danger-fill"
                disabled={busy === 'delete'}
                onClick={deleteTeam}
              >
                {busy === 'delete' ? 'Deleting…' : 'Delete team'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
