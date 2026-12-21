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

export const sharingApi = {
  list: (params = {}) => {
    const query = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value) query.set(key, value)
    })
    const suffix = query.toString()
    return request(`/api/shares${suffix ? `?${suffix}` : ''}`)
  },
  forDocument: async (publicId) => {
    const data = await request(
      `/api/shares?document=${encodeURIComponent(publicId)}&page_size=100`,
    )
    return Array.isArray(data) ? data : data?.items || []
  },
  summary: () => request('/api/shares/summary'),
  create: (payload) => request('/api/shares', { method: 'POST', body: JSON.stringify(payload) }),
  update: (publicId, payload) =>
    request(`/api/shares/${publicId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  activate: (publicId) => request(`/api/shares/${publicId}/activate`, { method: 'POST' }),
  deactivate: (publicId) => request(`/api/shares/${publicId}/deactivate`, { method: 'POST' }),
  revoke: (publicId) => request(`/api/shares/${publicId}/revoke`, { method: 'POST' }),
  remove: (publicId) => request(`/api/shares/${publicId}`, { method: 'DELETE' }),
}

// Let the sidebar, dashboard and Billing page refresh their active-link counts
// as soon as a link is created, revoked or deleted on this page.
export function notifySharesChanged() {
  window.dispatchEvent(new Event('docvault:shares-changed'))
}

export const publicShareApi = {
  // `accessToken` is the short-lived unlock token; the server also accepts
  // the HttpOnly cookie it set on unlock, so either one opens the link.
  meta: (token, accessToken) =>
    request(`/api/public/shares/${encodeURIComponent(token)}`, {
      headers: accessToken ? { 'X-Share-Access': accessToken } : {},
    }),
  unlock: (token, password) =>
    request(`/api/public/shares/${encodeURIComponent(token)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  text: (token, accessToken) =>
    request(`/api/public/shares/${encodeURIComponent(token)}/text`, {
      headers: accessToken ? { 'X-Share-Access': accessToken } : {},
    }),
  print: (token, accessToken) =>
    request(`/api/public/shares/${encodeURIComponent(token)}/print`, {
      method: 'POST',
      headers: accessToken ? { 'X-Share-Access': accessToken } : {},
    }),
  editor: (token, accessToken, identity) =>
    request(`/api/public/shares/${encodeURIComponent(token)}/editor`, {
      headers: {
        ...(accessToken ? { 'X-Share-Access': accessToken } : {}),
        ...(identity ? { 'X-Share-Identity': JSON.stringify(identity) } : {}),
      },
    }),
  saveEditor: (token, accessToken, payload, identity) =>
    request(`/api/public/shares/${encodeURIComponent(token)}/content`, {
      method: 'PUT',
      headers: {
        ...(accessToken ? { 'X-Share-Access': accessToken } : {}),
        ...(identity ? { 'X-Share-Identity': JSON.stringify(identity) } : {}),
      },
      body: JSON.stringify(payload),
    }),
  async file(token, { accessToken, download = false } = {}) {
    const query = new URLSearchParams()
    if (download) query.set('download', 'true')
    const suffix = query.toString()
    let response
    try {
      response = await fetch(
        `${API_BASE}/api/public/shares/${encodeURIComponent(token)}/file${suffix ? `?${suffix}` : ''}`,
        {
          credentials: 'include',
          headers: {
            Accept: '*/*',
            ...(accessToken ? { 'X-Share-Access': accessToken } : {}),
          },
        },
      )
    } catch (error) {
      throw new ApiError('Cannot reach the document service.', 0, error)
    }
    if (!response.ok) {
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      throw new ApiError(messageFromPayload(payload, response.status), response.status, payload)
    }
    return response.blob()
  },
}
