import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileWarning,
  Info,
  Search,
  WrapText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { highlightLine, supportsHighlighting } from '../../lib/highlight'

const MAX_BYTES = 2.5 * 1024 * 1024
const MAX_LINES = 20000
const MAX_HIGHLIGHT_CHARS = 400_000
const MAX_MATCHES = 1000

const LINE_HEIGHT = 21

function decodeBuffer(buffer) {
  const bytes = new Uint8Array(buffer)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16 LE' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16 BE' }
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' }
  }
}

function trimToBytes(buffer, limit) {
  if (buffer.byteLength <= limit) return { buffer, truncated: false }
  return { buffer: buffer.slice(0, limit), truncated: true }
}

function MarkedLine({ line, needle }) {
  const parts = []
  const lower = line.toLowerCase()
  let cursor = 0
  let index = lower.indexOf(needle)
  let guard = 0
  while (index >= 0 && guard < 60) {
    if (index > cursor) parts.push(line.slice(cursor, index))
    parts.push(
      <mark key={`${index}-${guard}`}>{line.slice(index, index + needle.length)}</mark>,
    )
    cursor = index + needle.length
    index = lower.indexOf(needle, cursor)
    guard += 1
  }
  if (cursor < line.length) parts.push(line.slice(cursor))
  return parts
}

export default function TextPreview({
  blob,
  text: providedText,
  note,
  externalTruncated = false,
  fileName,
  language,
  isJson = false,
  downloadUrl,
}) {
  const [text, setText] = useState('')
  const [encoding, setEncoding] = useState('UTF-8')
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState('')
  const [wrap, setWrap] = useState(false)
  const [lineNumbers, setLineNumbers] = useState(true)
  const [fontSize, setFontSize] = useState(12.5)
  const [query, setQuery] = useState('')
  const [activeMatch, setActiveMatch] = useState(0)
  const [pretty, setPretty] = useState(true)
  const [copied, setCopied] = useState(false)

  const scrollRef = useRef(null)
  const rowRefs = useRef([])
  const searchRef = useRef(null)
  const hostRef = useRef(null)

  useEffect(() => {
    if (!blob) {
      setText(providedText || '')
      setEncoding('UTF-8')
      setTruncated(Boolean(externalTruncated))
      setFailed('')
      setLoading(false)
      return undefined
    }

    let cancelled = false
    setLoading(true)
    setFailed('')
    blob
      .arrayBuffer()
      .then((buffer) => {
        if (cancelled) return
        const { buffer: slice, truncated: isTruncated } = trimToBytes(buffer, MAX_BYTES)
        const decoded = decodeBuffer(slice)
        setText(decoded.text)
        setEncoding(decoded.encoding)
        setTruncated(isTruncated || Boolean(externalTruncated))
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setFailed(err?.message || 'This file could not be decoded as text.')
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [blob, providedText, externalTruncated])

  const displayText = useMemo(() => {
    if (!isJson || !pretty || !text) return text
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return text
    }
  }, [text, isJson, pretty])

  const lines = useMemo(() => {
    if (!displayText) return []
    const rows = displayText.split(/\r\n|\r|\n/)
    if (rows.length > MAX_LINES) {
      return rows.slice(0, MAX_LINES)
    }
    return rows
  }, [displayText])

  const clipped = truncated || lines.length >= MAX_LINES

  const needle = query.trim().toLowerCase()

  const matches = useMemo(() => {
    if (needle.length < 2) return []
    const found = []
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].toLowerCase().includes(needle)) {
        found.push(index)
        if (found.length >= MAX_MATCHES) break
      }
    }
    return found
  }, [lines, needle])

  const matchSet = useMemo(() => new Set(matches), [matches])

  useEffect(() => {
    setActiveMatch(0)
  }, [query])

  useEffect(() => {
    if (matches.length === 0) return
    const row = rowRefs.current[matches[Math.min(activeMatch, matches.length - 1)]]
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [activeMatch, matches])

  const canHighlight =
    supportsHighlighting(language) &&
    !needle &&
    displayText.length <= MAX_HIGHLIGHT_CHARS &&
    lines.length <= 6000

  const bytes = useMemo(() => new Blob([displayText || '']).size, [displayText])

  function stepMatch(direction) {
    if (matches.length === 0) return
    setActiveMatch((current) => {
      const next = current + direction
      if (next < 0) return matches.length - 1
      if (next >= matches.length) return 0
      return next
    })
  }

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(displayText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  function onKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    if (event.key === 'Escape' && document.activeElement === searchRef.current) {
      setQuery('')
      searchRef.current?.blur()
    }
  }

  if (loading) {
    return (
      <div className="text-view">
        <div className="tv-loading">
          <span className="tv-skeleton" />
          <span className="tv-skeleton" />
          <span className="tv-skeleton short" />
        </div>
      </div>
    )
  }

  if (failed) {
    return (
      <div className="text-view tv-failed">
        <FileWarning size={22} />
        <strong>Could not read this file as text</strong>
        <span>{failed}</span>
        {downloadUrl && (
          <a className="btn btn-white btn-sm" href={downloadUrl}>
            <Download size={13} /> Download original
          </a>
        )}
      </div>
    )
  }

  return (
    <div className="text-view" onKeyDown={onKeyDown} ref={hostRef} tabIndex={-1}>
      {note && (
        <div className="tv-note">
          <Info size={13} />
          <span>{note}</span>
          {downloadUrl && (
            <a href={downloadUrl} className="tv-note-link">
              Download original
            </a>
          )}
        </div>
      )}

      <div className="tv-toolbar">
        <div className="tv-search">
          <Search size={13} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find in file"
            spellCheck={false}
            aria-label="Find in file"
          />
          {needle.length >= 2 && (
            <span className="tv-count">
              {matches.length === 0
                ? 'No matches'
                : `${Math.min(activeMatch + 1, matches.length)}/${matches.length}`}
            </span>
          )}
          <button
            type="button"
            className="tv-icon"
            onClick={() => stepMatch(-1)}
            disabled={matches.length === 0}
            aria-label="Previous match"
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            className="tv-icon"
            onClick={() => stepMatch(1)}
            disabled={matches.length === 0}
            aria-label="Next match"
          >
            <ChevronDown size={14} />
          </button>
        </div>

        <div className="tv-tools">
          {isJson && (
            <button
              type="button"
              className={`tv-tool ${pretty ? 'on' : ''}`}
              onClick={() => setPretty((value) => !value)}
              title="Format JSON"
            >
              Pretty
            </button>
          )}
          <button
            type="button"
            className={`tv-icon ${wrap ? 'on' : ''}`}
            onClick={() => setWrap((value) => !value)}
            title={wrap ? 'Disable line wrapping' : 'Wrap long lines'}
            aria-pressed={wrap}
          >
            <WrapText size={14} />
          </button>
          <button
            type="button"
            className={`tv-tool ${lineNumbers ? 'on' : ''}`}
            onClick={() => setLineNumbers((value) => !value)}
            title="Toggle line numbers"
          >
            #
          </button>
          <span className="tv-divider" />
          <button
            type="button"
            className="tv-icon"
            onClick={() => setFontSize((size) => Math.max(11, size - 0.5))}
            aria-label="Smaller text"
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            className="tv-icon"
            onClick={() => setFontSize((size) => Math.min(19, size + 0.5))}
            aria-label="Larger text"
          >
            <ZoomIn size={14} />
          </button>
          <span className="tv-divider" />
          <button type="button" className="tv-icon" onClick={copyAll} title="Copy all">
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          {downloadUrl && (
            <a className="tv-icon" href={downloadUrl} title="Download original">
              <Download size={14} />
            </a>
          )}
        </div>
      </div>

      <div
        className={`tv-scroll ${wrap ? 'wrap' : ''} ${lineNumbers ? 'with-lines' : ''}`}
        ref={scrollRef}
        style={{ '--tv-line-height': `${LINE_HEIGHT}px`, '--tv-font-size': `${fontSize}px` }}
      >
        {lines.length === 0 ? (
          <div className="tv-empty">This file is empty.</div>
        ) : (
          lines.map((line, index) => {
            const isMatch = matchSet.has(index)
            const isActive = isMatch && matches[activeMatch] === index
            return (
              <div
                key={index}
                ref={(node) => {
                  rowRefs.current[index] = node
                }}
                className={`tv-line ${isActive ? 'active-match' : ''}`}
              >
                {lineNumbers && <span className="tv-gutter">{index + 1}</span>}
                <code className="tv-code">
                  {needle.length >= 2 && isMatch ? (
                    <MarkedLine line={line} needle={needle} />
                  ) : canHighlight ? (
                    highlightLine(line, language).map((token, tokenIndex) =>
                      token.type ? (
                        <span key={tokenIndex} className={`tok-${token.type}`}>
                          {token.text}
                        </span>
                      ) : (
                        <span key={tokenIndex}>{token.text}</span>
                      ),
                    )
                  ) : (
                    line || ' '
                  )}
                </code>
              </div>
            )
          })
        )}
      </div>

      <div className="tv-status">
        <span>
          {lines.length.toLocaleString()} line{lines.length === 1 ? '' : 's'} · {encoding} ·{' '}
          {formatBytes(bytes)}
        </span>
        {clipped && (
          <span className="tv-clip">
            <FileWarning size={11} /> Preview limited to the first{' '}
            {truncated ? '2.5 MB' : `${MAX_LINES.toLocaleString()} lines`} — download the original
            for the whole file.
          </span>
        )}
        <span className="tv-file">{fileName}</span>
      </div>
    </div>
  )
}

function formatBytes(size) {
  if (!size) return '0 B'
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`
  if (size >= 1024) return `${Math.round(size / 1024)} KB`
  return `${size} B`
}
