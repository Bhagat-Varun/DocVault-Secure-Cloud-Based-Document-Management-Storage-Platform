import { ApiError } from './api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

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
    throw new ApiError('Cannot reach the notification service. Check your connection.', 0, error)
  }

  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const detail = payload?.detail
    throw new ApiError(
      typeof detail === 'string' ? detail : `Request failed with status ${response.status}.`,
      response.status,
      payload,
    )
  }
  return payload
}

export const notificationsApi = {
  list: () => request('/api/notifications'),
  markAllRead: () => request('/api/notifications/read-all', { method: 'POST' }),
  markRead: (id) => request(`/api/notifications/${id}/read`, { method: 'PATCH' }),
  preferences: () => request('/api/notifications/preferences'),
  savePreferences: (channels) =>
    request('/api/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify({ channels }),
    }),
}
