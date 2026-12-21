import { ApiError } from './api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

function buildUrl(path, query) {
  let url = `${API_BASE}${path}`
  if (query) {
    const params = new URLSearchParams()
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') params.set(key, value)
    })
    const suffix = params.toString()
    if (suffix) url += `?${suffix}`
  }
  return url
}

function messageFromPayload(payload, status) {
  const detail = payload?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && typeof detail.message === 'string') return detail.message
  if (Array.isArray(detail)) return detail.map((item) => item.msg || item.message).join(', ')
  return `Request failed with status ${status}.`
}

async function request(path, { method = 'GET', body, query } = {}) {
  const headers = { Accept: 'application/json', 'X-Requested-With': 'docvault-web' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new ApiError(
      'Cannot reach the account service. Check that the containers are running.',
      0,
      error,
    )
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

export function errorCode(error) {
  const detail = error?.payload?.detail
  return detail && typeof detail === 'object' ? detail.code : undefined
}

export const authApi = {
  getCaptcha: () => request('/api/auth/captcha'),
  register: (data) => request('/api/auth/register', { method: 'POST', body: data }),
  verifyOtp: (data) => request('/api/auth/verify-otp', { method: 'POST', body: data }),
  resendOtp: (data) => request('/api/auth/resend-otp', { method: 'POST', body: data }),
  login: (data) => request('/api/auth/login', { method: 'POST', body: data }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),
  deleteAccount: (confirmation) =>
    request('/api/account', { method: 'DELETE', body: { confirmation } }),
  verifyAccountPassword: (confirmation) =>
    request('/api/account/verify-password', { method: 'POST', body: { confirmation } }),
  updateProfile: (data) => request('/api/auth/me', { method: 'PATCH', body: data }),
  removeAvatar: () => request('/api/auth/me/avatar', { method: 'DELETE' }),
  /** Multipart avatar upload; XHR keeps the same-origin cookie + CSRF header. */
  uploadAvatar: (blob, filename) =>
    new Promise((resolve, reject) => {
      const form = new FormData()
      form.append('file', blob, filename)
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_BASE}/api/auth/me/avatar`)
      xhr.withCredentials = true
      xhr.setRequestHeader('Accept', 'application/json')
      xhr.setRequestHeader('X-Requested-With', 'docvault-web')
      xhr.timeout = 300_000
      xhr.onload = () => {
        let payload = null
        try {
          payload = JSON.parse(xhr.responseText)
        } catch {
          payload = null
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(payload)
        else reject(new ApiError(messageFromPayload(payload, xhr.status), xhr.status, payload))
      }
      xhr.onerror = () => reject(new ApiError('The photo upload was interrupted.', 0))
      xhr.ontimeout = () => reject(new ApiError('The photo upload timed out.', 0))
      xhr.send(form)
    }),
  sessions: () => request('/api/auth/sessions'),
  revokeSession: (id) => request(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => request('/api/auth/sessions/revoke-others', { method: 'POST' }),
  forgotPassword: (data) => request('/api/auth/forgot-password', { method: 'POST', body: data }),
  resetPassword: (data) => request('/api/auth/reset-password', { method: 'POST', body: data }),
  changePassword: (data) => request('/api/auth/change-password', { method: 'POST', body: data }),
}

export const securityApi = {
  overview: () => request('/api/security/overview'),
  updateSettings: (data) =>
    request('/api/security/settings', { method: 'PATCH', body: data }),
  audit: (query = {}) => request('/api/security/audit', { query }),
  async exportAudit(query = {}) {
    let response
    try {
      response = await fetch(buildUrl('/api/security/audit/export', query), {
        headers: {
          Accept: 'text/csv',
          'X-Requested-With': 'docvault-web',
        },
        credentials: 'include',
      })
    } catch (error) {
      throw new ApiError(
        'Cannot reach the account service. Check that the containers are running.',
        0,
        error,
      )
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
    const disposition = response.headers.get('Content-Disposition') || ''
    const match = disposition.match(/filename="?([^";]+)"?/i)
    return {
      blob: await response.blob(),
      filename: match?.[1] || 'docvault-audit.csv',
    }
  },
}

export const onboardingApi = {
  get: () => request('/api/onboarding'),
  save: (data) => request('/api/onboarding', { method: 'PUT', body: data }),
}

export const dashboardApi = {
  summary: () => request('/api/dashboard/summary'),
  activity: (limit = 6) => request('/api/dashboard/activity', { query: { limit } }),
}

export const vaultApi = {
  create: (data) => request('/api/vaults', { method: 'POST', body: data }),
  list: () => request('/api/vaults'),
  update: (id, data) => request(`/api/vaults/${id}`, { method: 'PATCH', body: data }),
}

export const PASSWORD_RULES = [
  { key: 'length', label: 'At least 12 characters', test: (v) => v.length >= 12 },
  { key: 'upper', label: 'One uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { key: 'lower', label: 'One lowercase letter', test: (v) => /[a-z]/.test(v) },
  { key: 'number', label: 'One number', test: (v) => /\d/.test(v) },
  { key: 'symbol', label: 'One special character', test: (v) => /[^A-Za-z0-9]/.test(v) },
]

export function passwordMeetsPolicy(value) {
  return PASSWORD_RULES.every((rule) => rule.test(value))
}
