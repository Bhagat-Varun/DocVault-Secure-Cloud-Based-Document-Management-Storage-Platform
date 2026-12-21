import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Download, FileQuestion, Loader2 } from 'lucide-react'
import { documentsApi } from '../lib/documentsApi'
import { describeFile, formatDescription, UNSUPPORTED_HELP } from '../lib/fileFormats'
import TextPreview from './preview/TextPreview'
import ImagePreview from './preview/ImagePreview'
import MediaPreview from './preview/MediaPreview'
import PdfPreview from './preview/PdfPreview'

/**
 * Format router for previews. Everything a browser can show itself is shown
 * natively: PDFs in the built-in viewer, images and media from a range-enabled
 * endpoint, text/code decrypted in the page. Office files are the only format
 * with no native renderer, so their text is extracted by the API.
 */
export default function DocumentViewer({
  doc,
  versionNumber = null,
  downloadUrl: downloadUrlProp = null,
  inlineUrl: inlineUrlProp = null,
  contentUrl: contentUrlProp = null,
  allowDownload = true,
  loadText = null,
}) {
  const format = describeFile(doc)
  const kind = format.kind
  const fetchesBlob = kind === 'pdf' || kind === 'text'

  const [state, setState] = useState('idle')
  const [message, setMessage] = useState('')
  const [blob, setBlob] = useState(null)
  const [pdfUrl, setPdfUrl] = useState('')
  const [officeText, setOfficeText] = useState(null)
  const objectUrl = useRef('')

  const fileName = doc.original_filename || `${doc.name}.${doc.file_type || 'pdf'}`
  const downloadUrl =
    downloadUrlProp || documentsApi.downloadUrl(doc.public_id, versionNumber)
  const inlineUrl = inlineUrlProp || documentsApi.inlineUrl(doc.public_id, versionNumber)
  // A view-only team share can read the file for previewing but never offers
  // the original as a download.
  const previewDownloadUrl = allowDownload ? downloadUrl : null
  const fetchUrl = contentUrlProp || downloadUrl

  function releaseUrl() {
    if (objectUrl.current) {
      URL.revokeObjectURL(objectUrl.current)
      objectUrl.current = ''
    }
  }

  useEffect(() => {
    if (kind !== 'pdf' && kind !== 'text' && kind !== 'office') return undefined

    let cancelled = false
    const controller = new AbortController()

    setState('loading')
    setMessage('')
    setBlob(null)
    setPdfUrl('')
    setOfficeText(null)
    releaseUrl()

    async function run() {
      try {
        if (kind === 'office') {
          const data = loadText
            ? await loadText()
            : await documentsApi.text(doc.public_id, versionNumber)
          if (cancelled) return
          setOfficeText({
            text: data?.text || '',
            truncated: Boolean(data?.truncated),
          })
          setState('ready')
          return
        }

        const response = await fetch(fetchUrl, {
          credentials: 'include',
          headers: { 'X-Requested-With': 'docvault-web' },
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error(
            response.status === 404
              ? 'The stored file could not be found.'
              : 'Could not load the document for preview.',
          )
        }
        const nextBlob = await response.blob()
        if (cancelled) return

        if (kind === 'pdf') {
          const url = URL.createObjectURL(
            new Blob([nextBlob], { type: 'application/pdf' }),
          )
          objectUrl.current = url
          setPdfUrl(url)
        } else {
          setBlob(nextBlob)
        }
        setState('ready')
      } catch (err) {
        if (cancelled || err?.name === 'AbortError') return
        setState('error')
        setMessage(err.message || 'This file cannot be previewed in the browser.')
      }
    }

    run()

    return () => {
      cancelled = true
      controller.abort()
      releaseUrl()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.public_id, kind, fileName, versionNumber, fetchUrl])

  if (kind === 'unsupported') {
    return (
      <div className="preview-host">
        <div className="preview-overlay preview-unsupported">
          <FileQuestion size={22} />
          <strong>No in-browser preview for this format</strong>
          <span>{formatDescription(doc)} files need a desktop app.</span>
          <span className="unsupported-help">{UNSUPPORTED_HELP}</span>
          {previewDownloadUrl && (
            <a className="btn btn-white btn-sm" href={previewDownloadUrl}>
              <Download size={13} /> Download original
            </a>
          )}
        </div>
      </div>
    )
  }

  if (kind === 'image') {
    return (
      <ImagePreview
        key={`${doc.public_id}-${versionNumber || 'current'}`}
        src={inlineUrl}
        fileName={fileName}
        downloadUrl={previewDownloadUrl}
      />
    )
  }

  if (kind === 'audio' || kind === 'video') {
    return (
      <MediaPreview
        key={`${doc.public_id}-${versionNumber || 'current'}`}
        kind={kind}
        src={inlineUrl}
        fileName={fileName}
        downloadUrl={previewDownloadUrl}
      />
    )
  }

  if (state === 'ready' && kind === 'pdf' && pdfUrl) {
    return (
      <PdfPreview url={pdfUrl} fileName={fileName} downloadUrl={previewDownloadUrl} />
    )
  }

  if (state === 'ready' && kind === 'office' && officeText) {
    return (
      <TextPreview
        key={`${doc.public_id}-${versionNumber || 'current'}`}
        text={officeText.text}
        externalTruncated={officeText.truncated}
        fileName={fileName}
        language={null}
        note={
          previewDownloadUrl
            ? `Text extracted from ${format.label}. Layout and images are not reproduced — download the original for the exact document.`
            : `Text extracted from ${format.label}. Layout and images are not reproduced.`
        }
        downloadUrl={previewDownloadUrl}
      />
    )
  }

  if (state === 'ready' && kind === 'text' && blob) {
    return (
      <TextPreview
        key={`${doc.public_id}-${versionNumber || 'current'}`}
        blob={blob}
        fileName={fileName}
        language={format.language}
        isJson={format.language === 'json'}
        downloadUrl={previewDownloadUrl}
      />
    )
  }

  return (
    <div className="preview-host">
      <div className="preview-overlay">
        {state === 'error' ? (
          <>
            <AlertCircle size={18} />
            <strong>Preview unavailable</strong>
            <span>{message}</span>
            {previewDownloadUrl && (
              <div className="preview-error-actions">
                <a className="btn btn-white btn-sm" href={previewDownloadUrl}>
                  <Download size={13} /> Download original
                </a>
              </div>
            )}
          </>
        ) : (
          <>
            <Loader2 size={18} className="spin" />
            <span>Decrypting and preparing the preview…</span>
          </>
        )}
      </div>
      {fetchesBlob && <div className="preview-canvas" />}
    </div>
  )
}
