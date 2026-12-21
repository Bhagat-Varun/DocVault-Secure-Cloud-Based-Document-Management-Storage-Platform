const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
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
        : detail && typeof detail === 'object' && typeof detail.message === 'string'
          ? detail.message
          : `Request failed with status ${response.status}.`
  return new ApiError(message, response.status, payload)
}

async function request(path, { method = 'GET', body, query } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const url = buildUrl(path, query)

  let response
  try {
    response = await fetch(url, {
      method,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new ApiError(
      'Cannot reach the content API. Check that the containers are running.',
      0,
      error,
    )
  }

  if (!response.ok) throw await errorFromResponse(response)

  if (response.status === 204) return null
  return response.json()
}

export const contentApi = {
  getLanding: (locale = 'en') =>
    request('/api/content/landing', { query: { locale } }),
  getPage: (slug, locale = 'en') =>
    request(`/api/content/pages/${encodeURIComponent(slug)}`, { query: { locale } }),
  getPages: () => request('/api/content/pages'),
  getNavigation: () => request('/api/content/navigation'),
  getFeatures: () => request('/api/content/features'),
  getFaqs: () => request('/api/content/faqs'),
  getPlans: () => request('/api/content/plans'),
  getCategories: () => request('/api/content/categories'),
}

export const contactApi = {
  submit: (data) => request('/api/contact', { method: 'POST', body: data }),
}
