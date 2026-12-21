import { ApiError } from './api'
import { UPLOAD_ACCEPT, UPLOAD_EXTENSIONS, UPLOAD_HELP } from './fileFormats'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

function messageFromPayload(payload, status) {
  const detail = payload?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && typeof detail.message === 'string') return detail.message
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

export const documentsApi = {
  categories: () => request('/api/documents/categories'),
  storageUsage: () => request('/api/documents/storage-usage'),
  createCategory: (name) =>
    request('/api/documents/categories', { method: 'POST', body: JSON.stringify({ name }) }),
  updateCategory: (id, name) =>
    request(`/api/documents/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteCategory: (id) =>
    request(`/api/documents/categories/${id}`, { method: 'DELETE' }),
  get: (publicId) => request(`/api/documents/${publicId}`),
  list: (query = {}) => {
    const params = new URLSearchParams()
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') params.set(key, value)
    })
    const suffix = params.toString()
    return request(`/api/documents${suffix ? `?${suffix}` : ''}`)
  },
  remove: (publicId) => request(`/api/documents/${publicId}`, { method: 'DELETE' }),
  trash: () => request('/api/documents/trash'),
  restore: (publicId) =>
    request(`/api/documents/${publicId}/restore`, { method: 'POST' }),
  purge: (publicId) =>
    request(`/api/documents/${publicId}/purge`, { method: 'DELETE' }),
  emptyTrash: () => request('/api/documents/trash', { method: 'DELETE' }),
  update: (publicId, data) =>
    request(`/api/documents/${publicId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  downloadUrl: (publicId, version = null) =>
    `${API_BASE}/api/documents/${publicId}/download${version ? `?version=${version}` : ''}`,
  inlineUrl: (publicId, version = null) =>
    `${API_BASE}/api/documents/${publicId}/inline${version ? `?version=${version}` : ''}`,
  text: (publicId, version = null) =>
    request(`/api/documents/${publicId}/text${version ? `?version=${version}` : ''}`),
  editor: (publicId) => request(`/api/documents/${publicId}/editor`),
  saveEditor: (publicId, payload) =>
    request(`/api/documents/${publicId}/content`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  comments: (publicId) => request(`/api/documents/${publicId}/comments`),
  addComment: (publicId, body) =>
    request(`/api/documents/${publicId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  deleteComment: (publicId, commentId) =>
    request(`/api/documents/${publicId}/comments/${commentId}`, { method: 'DELETE' }),
  formats: () => request('/api/documents/formats'),
  uploadFormats: () => request('/api/documents/formats'),
  duplicates: ({ filename, checksum }) => {
    const params = new URLSearchParams({ filename })
    if (checksum) params.set('checksum', checksum)
    return request(`/api/documents/duplicates?${params.toString()}`)
  },

  /** XHR is used only because fetch cannot report upload progress. */
  upload: (formData, onProgress) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_BASE}/api/documents`)
      xhr.withCredentials = true
      xhr.setRequestHeader('Accept', 'application/json')
      xhr.setRequestHeader('X-Requested-With', 'docvault-web')
      xhr.timeout = 120_000

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.round((event.loaded / event.total) * 100))
        }
      }
      xhr.onload = () => {
        let payload = null
        try {
          payload = JSON.parse(xhr.responseText)
        } catch {
          payload = null
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(payload)
        } else {
          reject(new ApiError(messageFromPayload(payload, xhr.status), xhr.status, payload))
        }
      }
      xhr.onerror = () =>
        reject(new ApiError('The upload was interrupted. Check your connection and try again.', 0))
      xhr.ontimeout = () =>
        reject(new ApiError('The upload timed out. Try a smaller file or a faster connection.', 0))
      xhr.onabort = () => reject(new ApiError('Upload cancelled.', 0))

      xhr.send(formData)
    }),
}

export function formatFileSize(bytes) {
  if (!bytes) return '0 KB'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024
export { UPLOAD_ACCEPT, UPLOAD_EXTENSIONS, UPLOAD_HELP }
