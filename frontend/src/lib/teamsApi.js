import { ApiError } from './api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

function messageFromPayload(payload, status) {
  const detail = payload?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((item) => item.msg || item.message).join(', ')
  return `Request failed with status ${status}.`
}

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...options,
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'docvault-web',
        ...(typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    })
  } catch (error) {
    throw new ApiError('Cannot reach the team service. Check that the containers are running.', 0, error)
  }

  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    throw new ApiError(messageFromPayload(payload, response.status), response.status, payload)
  }
  return payload
}

const teamPath = (teamId) => `/api/teams/${encodeURIComponent(teamId)}`

export const teamsApi = {
  list: () => request('/api/teams'),
  create: (name) => request('/api/teams', { method: 'POST', body: JSON.stringify({ name }) }),
  get: (teamId) => request(teamPath(teamId)),
  rename: (teamId, name) =>
    request(teamPath(teamId), { method: 'PATCH', body: JSON.stringify({ name }) }),
  remove: (teamId) => request(teamPath(teamId), { method: 'DELETE' }),

  invitations: () => request('/api/teams/invitations'),
  acceptInvitation: (invitationId) =>
    request(`/api/teams/invitations/${invitationId}/accept`, { method: 'POST' }),
  declineInvitation: (invitationId) =>
    request(`/api/teams/invitations/${invitationId}/decline`, { method: 'POST' }),

  invite: (teamId, payload) =>
    request(`${teamPath(teamId)}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMember: (teamId, memberId, role) =>
    request(`${teamPath(teamId)}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  removeMember: (teamId, memberId) =>
    request(`${teamPath(teamId)}/members/${memberId}`, { method: 'DELETE' }),

  shareDocument: (teamId, payload) =>
    request(`${teamPath(teamId)}/documents`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  shareDocuments: (teamId, payload) =>
    request(`${teamPath(teamId)}/documents/bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDocument: (teamId, documentPublicId, payload) =>
    request(`${teamPath(teamId)}/documents/${encodeURIComponent(documentPublicId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  removeDocument: (teamId, documentPublicId) =>
    request(`${teamPath(teamId)}/documents/${encodeURIComponent(documentPublicId)}`, {
      method: 'DELETE',
    }),

  fileUrl: (teamId, documentPublicId, mode = 'inline') =>
    `${API_BASE}${teamPath(teamId)}/documents/${encodeURIComponent(documentPublicId)}/file?${mode}=true`,
  text: (teamId, documentPublicId) =>
    request(`${teamPath(teamId)}/documents/${encodeURIComponent(documentPublicId)}/text`),
  editor: (teamId, documentPublicId) =>
    request(`${teamPath(teamId)}/documents/${encodeURIComponent(documentPublicId)}/editor`),
  saveContent: (teamId, documentPublicId, payload) =>
    request(`${teamPath(teamId)}/documents/${encodeURIComponent(documentPublicId)}/content`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
}

export const ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
]

export const DOCUMENT_PERMISSIONS = [
  { value: 'view', label: 'View only', hint: 'Open and comment, no download' },
  { value: 'edit', label: 'Can edit', hint: 'Edit content, download and add versions' },
  { value: 'manage', label: 'Can manage', hint: 'Change access and remove from team' },
]
