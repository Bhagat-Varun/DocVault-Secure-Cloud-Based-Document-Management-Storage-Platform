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
    throw new ApiError('Cannot reach the document service. Check that the containers are running.', 0, error)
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

export const versionsApi = {
  status: () => request('/api/documents/versions/status'),
  overview: () => request('/api/documents/versions/overview'),
  list: (publicId) => request(`/api/documents/${publicId}/versions`),
  async upload(publicId, file, note = '') {
    const form = new FormData()
    form.append('file', file)
    if (note) form.append('note', note)
    return request(`/api/documents/${publicId}/versions`, { method: 'POST', body: form })
  },
  downloadUrl: (publicId, versionNumber) =>
    `${API_BASE}/api/documents/${publicId}/versions/${versionNumber}/download`,
  restore: (publicId, versionNumber) =>
    request(`/api/documents/${publicId}/versions/${versionNumber}/restore`, { method: 'POST' }),
  remove: (publicId, versionNumber) =>
    request(`/api/documents/${publicId}/versions/${versionNumber}`, { method: 'DELETE' }),
}
