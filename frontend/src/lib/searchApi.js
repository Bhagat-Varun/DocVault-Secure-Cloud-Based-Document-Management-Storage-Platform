import { ApiError } from './api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

function messageFromPayload(payload, status) {
  const detail = payload?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && typeof detail.message === 'string') return detail.message
  if (Array.isArray(detail)) return detail.map((item) => item.msg || item.message).join(', ')
  return `Search is unavailable right now (${status}).`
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
        ...(options.headers || {}),
      },
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError('Cannot reach the search service. Check that the containers are running.', 0, error)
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

export const searchApi = {
  /** Unified, permission-scoped search. `signal` cancels superseded requests. */
  search: (query, limit = 8, signal) => {
    const params = new URLSearchParams({ q: query })
    if (limit) params.set('limit', String(limit))
    return request(`/api/documents/search?${params.toString()}`, { signal })
  },
}
