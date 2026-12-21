import { useState } from 'react'
import { Download, ExternalLink, FileText } from 'lucide-react'

/**
 * The browser's own PDF viewer, mounted on a blob URL.
 *
 * Chrome, Edge, Firefox and desktop Safari all ship a full PDF experience
 * (pages, zoom, search, print, text selection) with zero JavaScript from us.
 * When the browser reports no PDF support we point the user at the native
 * viewer in a new tab instead of rendering a blank frame.
 */
export default function PdfPreview({ url, downloadUrl, fileName }) {
  const [failed, setFailed] = useState(false)
  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const browserCanShowPdf =
    typeof navigator === 'undefined' ||
    (navigator.pdfViewerEnabled !== false && !isIOS)

  const open = (
    <a className="btn btn-white btn-sm" href={url} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={13} /> Open
    </a>
  )
  const download = downloadUrl && (
    <a className="btn btn-white btn-sm" href={downloadUrl}>
      <Download size={13} /> Download
    </a>
  )

  return (
    <div className="pdf-view">
      <div className="pdf-toolbar">
        <span className="pdf-title">
          <FileText size={14} />
          <strong>{fileName}</strong>
          <small>Rendered by your browser</small>
        </span>
        <div className="pdf-actions">
          {open}
          {download}
        </div>
      </div>

      <div className="pdf-stage">
        {browserCanShowPdf && !failed ? (
          <iframe
            className="pdf-frame"
            src={`${url}#page=1&view=FitH&navpanes=0`}
            title={`Preview of ${fileName}`}
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="pdf-fallback">
            <span className="pdf-fallback-icon">
              <FileText size={26} />
            </span>
            <strong>Open this PDF in your browser’s viewer</strong>
            <span>
              Embedded preview is unavailable on this device. The original is safe and opens
              instantly in a new tab.
            </span>
            <div className="pdf-actions">
              {open}
              {download}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
