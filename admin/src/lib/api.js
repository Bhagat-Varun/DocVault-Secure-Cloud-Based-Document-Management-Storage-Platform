const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const TOKEN_KEY = 'docvault.adminToken'

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function setAdminToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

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

async function errorFromResponse(response) {
  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  const detail = payload?.detail
  const message =
    typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => item.msg || item.message).join(', ')
        : `Request failed with status ${response.status}.`
  return new ApiError(message, response.status, payload)
}

function authHeaders(extra = {}) {
  const token = getAdminToken()
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra
}

async function requestBlob(path, { query } = {}) {
  const headers = authHeaders({ Accept: 'text/csv' })
  let response
  try {
    response = await fetch(buildUrl(path, query), { headers })
  } catch (error) {
    throw new ApiError('Cannot reach the admin API. Check that the containers are running.', 0, error)
  }
  if (!response.ok) throw await errorFromResponse(response)
  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/i)
  return { blob: await response.blob(), filename: match ? match[1] : null }
}

async function request(path, { method = 'GET', body, query, token } = {}) {
  const headers = token
    ? { Accept: 'application/json' }
    : authHeaders({ Accept: 'application/json' })
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new ApiError('Cannot reach the admin API. Check that the containers are running.', 0, error)
  }

  if (response.status === 401 && !path.endsWith('/auth/login')) {
    setAdminToken('')
    window.dispatchEvent(new Event('docvault:admin-session-expired'))
  }
  if (!response.ok) throw await errorFromResponse(response)
  if (response.status === 204) return null
  return response.json()
}

export const adminApi = {
  login: (email, password) =>
    request('/api/admin/auth/login', {
      method: 'POST',
      body: { email, password },
      token: 'login',
    }),
  acceptInvite: (data) =>
    request('/api/admin/auth/accept-invite', {
      method: 'POST',
      body: data,
      token: 'invite',
    }),
  me: () => request('/api/admin/auth/me'),
  logout: () => request('/api/admin/auth/logout', { method: 'POST' }),
  changePassword: (data) =>
    request('/api/admin/auth/password', { method: 'POST', body: data }),

  getPlatformOverview: () => request('/api/admin/content/platform-overview'),
  getOverview: () => request('/api/admin/content/overview'),
  getPages: () => request('/api/admin/content/pages'),
  getPage: (slug) => request(`/api/admin/content/pages/${encodeURIComponent(slug)}`),
  updatePage: (slug, data) =>
    request(`/api/admin/content/pages/${encodeURIComponent(slug)}`, {
      method: 'PUT',
      body: data,
    }),
  saveBlock: (slug, sectionKey, data) =>
    request(
      `/api/admin/content/pages/${encodeURIComponent(slug)}/blocks/${encodeURIComponent(sectionKey)}`,
      { method: 'PUT', body: data },
    ),
  deleteBlock: (slug, sectionKey, locale = 'en') =>
    request(
      `/api/admin/content/pages/${encodeURIComponent(slug)}/blocks/${encodeURIComponent(sectionKey)}`,
      { method: 'DELETE', query: { locale } },
    ),

  getFeatures: () => request('/api/admin/content/features'),
  createFeature: (data) =>
    request('/api/admin/content/features', { method: 'POST', body: data }),
  updateFeature: (id, data) =>
    request(`/api/admin/content/features/${id}`, { method: 'PUT', body: data }),
  deleteFeature: (id) =>
    request(`/api/admin/content/features/${id}`, { method: 'DELETE' }),

  getFaqs: () => request('/api/admin/content/faqs'),
  createFaq: (data) =>
    request('/api/admin/content/faqs', { method: 'POST', body: data }),
  updateFaq: (id, data) =>
    request(`/api/admin/content/faqs/${id}`, { method: 'PUT', body: data }),
  deleteFaq: (id) => request(`/api/admin/content/faqs/${id}`, { method: 'DELETE' }),

  getPlans: () => request('/api/admin/content/plans'),
  createPlan: (data) =>
    request('/api/admin/content/plans', { method: 'POST', body: data }),
  updatePlan: (id, data) =>
    request(`/api/admin/content/plans/${id}`, { method: 'PUT', body: data }),
  deletePlan: (id) => request(`/api/admin/content/plans/${id}`, { method: 'DELETE' }),

  getContactMessages: (filters = {}) =>
    request('/api/admin/contact', { query: filters }),
  setContactMessageStatus: (id, messageStatus) =>
    request(`/api/admin/contact/${id}`, {
      method: 'PATCH',
      body: { status: messageStatus },
    }),
  deleteContactMessage: (id) =>
    request(`/api/admin/contact/${id}`, { method: 'DELETE' }),

  getUsers: (filters = {}) => request('/api/admin/users', { query: filters }),
  inviteUser: (data) =>
    request('/api/admin/users/invite', { method: 'POST', body: data }),
  exportUsers: (filters = {}) =>
    requestBlob('/api/admin/users/export', { query: filters }),
  deleteUser: (id) => request(`/api/admin/users/${id}`, { method: 'DELETE' }),
  setUserStatus: (id, status) =>
    request(`/api/admin/users/${id}/status`, { method: 'PATCH', body: { status } }),

  getAccess: () => request('/api/admin/access'),
  assignAdmin: (data) =>
    request('/api/admin/access', { method: 'POST', body: data }),
  updateAdminRole: (id, roleId) =>
    request(`/api/admin/access/${id}`, { method: 'PATCH', body: { role_id: roleId } }),
  removeAdmin: (id) => request(`/api/admin/access/${id}`, { method: 'DELETE' }),
  exportAdmins: () => requestBlob('/api/admin/access/export'),
  createRole: (data) =>
    request('/api/admin/access/roles', { method: 'POST', body: data }),
  updateRolePermissions: (id, permissions) =>
    request(`/api/admin/access/roles/${id}/permissions`, {
      method: 'PUT',
      body: { permissions },
    }),

  getAudit: (filters = {}) => request('/api/admin/audit', { query: filters }),
  exportAudit: (filters = {}) =>
    requestBlob('/api/admin/audit/export', { query: filters }),

  getBilling: () => request('/api/admin/billing'),
  getStorage: () => request('/api/admin/storage'),
  getSystemHealth: () => request('/api/admin/system-health'),
  getSettings: () => request('/api/admin/settings'),
  updateSetting: (key, value) =>
    request(`/api/admin/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: { value },
    }),

  getNavigation: () => request('/api/admin/content/navigation'),
  createNavigation: (data) =>
    request('/api/admin/content/navigation', { method: 'POST', body: data }),
  updateNavigation: (id, data) =>
    request(`/api/admin/content/navigation/${id}`, { method: 'PUT', body: data }),
  deleteNavigation: (id) =>
    request(`/api/admin/content/navigation/${id}`, { method: 'DELETE' }),
}
