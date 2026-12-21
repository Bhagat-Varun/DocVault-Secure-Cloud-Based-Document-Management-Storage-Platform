import { Music4, Download, Video } from 'lucide-react'

export default function MediaPreview({ kind, src, fileName, downloadUrl }) {
  const isVideo = kind === 'video'
  return (
    <div className={`media-view ${isVideo ? 'video' : 'audio'}`}>
      <div className="mv-card">
        <span className="mv-icon">
          {isVideo ? <Video size={22} /> : <Music4 size={22} />}
        </span>
        <div className="mv-copy">
          <strong>{fileName}</strong>
          <small>
            {isVideo ? 'Video' : 'Audio'} streams from your encrypted vault — seeking is supported.
          </small>
        </div>
        {isVideo ? (
          <video
            className="mv-player"
            src={src}
            crossOrigin="use-credentials"
            controls
            preload="metadata"
            playsInline
          />
        ) : (
          <audio
            className="mv-player"
            src={src}
            crossOrigin="use-credentials"
            controls
            preload="metadata"
          />
        )}
        {downloadUrl && (
          <a className="btn btn-white btn-sm mv-download" href={downloadUrl}>
            <Download size={13} /> Download original
          </a>
        )}
      </div>
    </div>
  )
}
