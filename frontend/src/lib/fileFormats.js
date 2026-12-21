/**
 * One registry that decides how every supported file is previewed.
 *
 * Native browser rendering comes first: PDFs use the built-in viewer, images
 * and media stream from the API, and text/code/DATA is decrypted in the page.
 * Office files are the only exception — their text is extracted server-side
 * because browsers have no Word/Excel/PowerPoint renderer.
 */

const OFFICE_FAMILY = {
  docx: 'docx',
  docm: 'docx',
  dotx: 'docx',
  dotm: 'docx',
  doc: 'docx',
  xlsx: 'xlsx',
  xlsm: 'xlsx',
  xltx: 'xlsx',
  xltm: 'xlsx',
  xls: 'xlsx',
  pptx: 'pptx',
  pptm: 'pptx',
  ppsx: 'pptx',
  ppsm: 'pptx',
  potx: 'pptx',
  potm: 'pptx',
  ppt: 'pptx',
}

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif', 'ico']
const UNPREVIEWABLE_IMAGES = ['tif', 'tiff']
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus']
const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'webm', 'mov']

const LABELS = {
  pdf: 'PDF',
  docx: 'DOCX',
  docm: 'DOCM',
  dotx: 'DOTX',
  dotm: 'DOTM',
  doc: 'DOC',
  xlsx: 'XLSX',
  xlsm: 'XLSM',
  xltx: 'XLTX',
  xltm: 'XLTM',
  xls: 'XLS',
  pptx: 'PPTX',
  pptm: 'PPTM',
  ppsx: 'PPSX',
  ppsm: 'PPSM',
  potx: 'POTX',
  potm: 'POTM',
  ppt: 'PPT',
  csv: 'CSV',
  tsv: 'TSV',
  png: 'PNG',
  jpg: 'JPG',
  jpeg: 'JPG',
  webp: 'WEBP',
  gif: 'GIF',
  bmp: 'BMP',
  svg: 'SVG',
  tif: 'TIFF',
  tiff: 'TIFF',
  txt: 'TXT',
  md: 'MD',
  markdown: 'MD',
  json: 'JSON',
  jsonc: 'JSON',
  xml: 'XML',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  ini: 'INI',
  cfg: 'CFG',
  conf: 'CONF',
  env: 'ENV',
  log: 'LOG',
  sql: 'SQL',
  py: 'PY',
  js: 'JS',
  mjs: 'MJS',
  cjs: 'CJS',
  jsx: 'JSX',
  ts: 'TS',
  tsx: 'TSX',
  java: 'JAVA',
  kt: 'KT',
  c: 'C',
  h: 'H',
  cpp: 'CPP',
  hpp: 'HPP',
  cs: 'CS',
  go: 'GO',
  rs: 'RS',
  rb: 'RB',
  php: 'PHP',
  swift: 'SWIFT',
  scala: 'SCALA',
  pl: 'PL',
  sh: 'SH',
  bash: 'SH',
  ps1: 'PS1',
  bat: 'BAT',
  html: 'HTML',
  htm: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  vue: 'VUE',
  gradle: 'GRADLE',
  dockerfile: 'DOCKER',
  makefile: 'MAKE',
  gitignore: 'GIT',
  lock: 'LOCK',
  mp3: 'MP3',
  wav: 'WAV',
  ogg: 'OGG',
  flac: 'FLAC',
  m4a: 'M4A',
  aac: 'AAC',
  mp4: 'MP4',
  m4v: 'M4V',
  webm: 'WEBM',
  mov: 'MOV',
}

/** Languages the lightweight highlighter understands. */
const LANGUAGE_BY_EXTENSION = {
  json: 'json',
  jsonc: 'json',
  ipynb: 'json',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  pyw: 'python',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  scala: 'scala',
  pl: 'perl',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  sql: 'sql',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  cfg: 'ini',
  conf: 'ini',
  env: 'ini',
  properties: 'ini',
  html: 'html',
  htm: 'html',
  xml: 'xml',
  svg: 'xml',
  css: 'css',
  scss: 'css',
  less: 'css',
  md: 'markdown',
  markdown: 'markdown',
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  diff: 'diff',
  patch: 'diff',
  tf: 'hcl',
  hcl: 'hcl',
  graphql: 'graphql',
  gql: 'graphql',
}

const TEXT_EXTENSIONS = new Set([
  ...Object.keys(LANGUAGE_BY_EXTENSION),
  'txt',
  'text',
  'rst',
  'tex',
  'log',
  'csv',
  'tsv',
  'lock',
  'gradle',
  'plist',
  'http',
  'proto',
  'lua',
  'r',
  'dart',
  'vue',
  'svelte',
  'bat',
  'cmd',
  'psm1',
  'gitignore',
  'editorconfig',
  'npmrc',
  'babelrc',
  'eslintrc',
  'license',
  'readme',
  'changelog',
  'authors',
  'notice',
  'procfile',
  'gemfile',
  'rakefile',
  'vagrantfile',
  'brewfile',
  'jenkinsfile',
])

export const UPLOAD_EXTENSIONS = Array.from(
  new Set([
    // PDFs are rendered by the browser viewer, so they have no entry above.
    'pdf',
    ...Object.keys(OFFICE_FAMILY),
    ...IMAGE_EXTENSIONS,
    ...UNPREVIEWABLE_IMAGES,
    ...AUDIO_EXTENSIONS,
    ...VIDEO_EXTENSIONS,
    ...TEXT_EXTENSIONS,
  ]),
).sort()

export const UPLOAD_ACCEPT = UPLOAD_EXTENSIONS.map((ext) => `.${ext}`).join(',')

export const UPLOAD_HELP =
  'PDF, Word, Excel, PowerPoint, images, CSV/TSV, text, Markdown, JSON, code, audio or video · up to 25 MB'

export const UNSUPPORTED_HELP =
  'PDF, Word, Excel, PowerPoint, images, CSV/TSV, text, Markdown, JSON, XML, YAML, source code, audio and video can be previewed.'

const SPECIAL_NAMES = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  jenkinsfile: 'txt',
  procfile: 'txt',
  gemfile: 'rb',
  rakefile: 'rb',
  vagrantfile: 'txt',
  brewfile: 'rb',
  readme: 'md',
  license: 'txt',
  changelog: 'md',
  authors: 'txt',
  notice: 'txt',
  '.env': 'env',
  '.gitignore': 'gitignore',
  '.gitattributes': 'gitignore',
  '.dockerignore': 'gitignore',
  '.editorconfig': 'editorconfig',
  '.npmrc': 'ini',
  '.babelrc': 'json',
  '.eslintrc': 'json',
}

export function fileExtension(name) {
  if (!name) return ''
  const clean = String(name).replace(/\\/g, '/').split('/').pop() || ''
  const lower = clean.toLowerCase()
  if (SPECIAL_NAMES[lower]) return SPECIAL_NAMES[lower]
  if (lower.startsWith('.env')) return 'env'
  if (lower.startsWith('.') && lower.lastIndexOf('.') === 0) return lower.slice(1)
  const dot = lower.lastIndexOf('.')
  return dot > 0 ? lower.slice(dot + 1) : ''
}

function extensionFor(doc) {
  const candidates = [doc?.original_filename, doc?.name, doc?.file_type]
  for (const candidate of candidates) {
    const ext = fileExtension(candidate)
    if (ext) return ext
  }
  const mime = String(doc?.mime_type || '').toLowerCase()
  const map = {
    'application/pdf': 'pdf',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
    'image/svg+xml': 'svg',
    'text/csv': 'csv',
    'text/tab-separated-values': 'tsv',
    'text/markdown': 'md',
    'application/json': 'json',
    'application/xml': 'xml',
    'text/html': 'html',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'application/msword': 'doc',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.ms-powerpoint': 'ppt',
  }
  if (map[mime]) return map[mime]
  if (mime.includes('wordprocessingml')) return 'docx'
  if (mime.includes('spreadsheetml')) return 'xlsx'
  if (mime.includes('presentationml')) return 'pptx'
  return ''
}

/**
 * @returns {{
 *   ext: string, label: string, kind: 'pdf'|'office'|'text'|'image'|'audio'|'video'|'unsupported',
 *   family: string, language: string|null, mime: string|null
 * }}
 */
export function describeFile(doc = {}) {
  const ext = extensionFor(doc)
  const mime = (doc.mime_type || '').toLowerCase() || null
  const label = LABELS[ext] || (ext ? ext.toUpperCase() : 'FILE')
  const base = { ext, label, mime }

  if (ext === 'pdf' || mime === 'application/pdf') {
    return { ...base, label: 'PDF', kind: 'pdf', family: 'pdf', language: null }
  }
  if (OFFICE_FAMILY[ext]) {
    return {
      ...base,
      kind: 'office',
      family: OFFICE_FAMILY[ext],
      language: null,
    }
  }
  if (UNPREVIEWABLE_IMAGES.includes(ext)) {
    return { ...base, kind: 'unsupported', family: 'image', language: null }
  }
  if (ext === 'csv' || ext === 'tsv' || mime === 'text/csv' || mime === 'text/tab-separated-values') {
    return { ...base, kind: 'text', family: 'csv', language: null }
  }
  if (IMAGE_EXTENSIONS.includes(ext) || mime?.startsWith('image/')) {
    // SVG is shown as an image; scripts never execute inside <img>.
    return { ...base, kind: 'image', family: 'image', language: null }
  }
  if (AUDIO_EXTENSIONS.includes(ext) || mime?.startsWith('audio/')) {
    return { ...base, kind: 'audio', family: 'audio', language: null }
  }
  if (VIDEO_EXTENSIONS.includes(ext) || mime?.startsWith('video/')) {
    return { ...base, kind: 'video', family: 'video', language: null }
  }
  if (TEXT_EXTENSIONS.has(ext) || mime?.startsWith('text/') || mime === 'application/json') {
    const language = LANGUAGE_BY_EXTENSION[ext] || null
    const family =
      language === 'json' ? 'data' : language === 'markdown' ? 'markup' : language ? 'code' : 'text'
    return { ...base, kind: 'text', family, language }
  }
  return { ...base, kind: 'unsupported', family: 'unknown', language: null }
}

/** Extra context for the viewer header, e.g. "Python source". */
export function formatDescription(document) {
  const { ext, family, label } = describeFile(document)
  if (family === 'pdf') return 'PDF document'
  if (family === 'docx') return 'Word document'
  if (family === 'xlsx') return 'Excel workbook'
  if (family === 'pptx') return 'PowerPoint presentation'
  if (family === 'csv') return 'Delimited data'
  if (family === 'image') return 'Image'
  if (family === 'audio') return 'Audio'
  if (family === 'video') return 'Video'
  if (family === 'data') return 'Structured data'
  if (family === 'markup') return 'Markdown document'
  if (family === 'code') return 'Source code'
  if (ext && ext !== 'txt') return `${label} file`
  return 'Text document'
}

export function isPreviewable(doc) {
  return describeFile(doc).kind !== 'unsupported'
}

// Formats the document service can rebuild from edited content. Legacy .doc and
// .xls files are previewable but not editable, so the editor entry point stays
// hidden for them instead of opening an editor that immediately refuses.
const EDITABLE_EXTENSIONS = new Set(['docx', 'docm', 'xlsx', 'xlsm'])

export function isEditableFormat(format) {
  return Boolean(
    format && (format.kind === 'text' || EDITABLE_EXTENSIONS.has(format.ext)),
  )
}

export function isEditable(doc) {
  return isEditableFormat(describeFile(doc))
}
