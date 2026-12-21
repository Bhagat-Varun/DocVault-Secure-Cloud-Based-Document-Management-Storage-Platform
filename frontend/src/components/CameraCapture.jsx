import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Camera, FolderOpen, RefreshCw, X } from 'lucide-react'

/** Live camera capture using getUserMedia. Front camera by default; on touch
 * devices a switch button flips between the front and rear cameras. */
export default function CameraCapture({ onClose, onCapture }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const fileRef = useRef(null)
  const [facing, setFacing] = useState('user')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const stop = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [])

  const start = useCallback(async () => {
    setError('')
    setBusy(true)
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not available here. Open this page over HTTPS (or localhost) or choose a photo from your device.')
      setBusy(false)
      setFailed(true)
      return
    }
    stop()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 1280 },
        },
      })
      streamRef.current = stream
      const video = videoRef.current
      if (video) {
        video.srcObject = stream
        try {
          await video.play()
        } catch {
          /* playback resumes once the stream is rendered */
        }
      }
      setFailed(false)
    } catch (err) {
      const name = err?.name || ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setError('Camera access is blocked. Allow camera access for this site in your browser (or tap Try again), or choose a photo from your device.')
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        setError('No camera was found. You can choose a photo from your device instead.')
      } else {
        setError('The camera could not be started. You can choose a photo from your device instead.')
      }
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }, [facing, stop])

  useEffect(() => {
    start()
    return stop
  }, [start, stop])

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const capture = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // The captured file must stay un-mirrored; only the live video preview
    // is mirrored for a natural selfie view.
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        if (blob) {
          stop()
          onCapture(blob)
        } else {
          setError('Could not capture the photo. Try again.')
        }
      },
      'image/jpeg',
      0.92,
    )
  }, [onCapture, stop])

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className="avatar-modal fade-up camera-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="camera-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="share-head">
          <span className="doc-avatar"><Camera size={17} /></span>
          <div className="share-title">
            <h2 className="serif" id="camera-modal-title">Take a photo</h2>
            <p>Use your device camera, then crop the result.</p>
          </div>
          <button type="button" className="icon-btn bare close-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {error && (
          <div className="upload-error" role="alert">
            <AlertCircle size={15} /> {error}
          </div>
        )}

        <div className="camera-stage">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            aria-label="Camera preview"
            style={{ transform: facing === 'user' ? 'scaleX(-1)' : 'none' }}
          />
          {busy && <span className="camera-status">Starting camera…</span>}
        </div>

        <div className="camera-actions">
          <button
            type="button"
            className="btn btn-white btn-sm"
            onClick={() => setFacing((current) => (current === 'user' ? 'environment' : 'user'))}
            title="Switch camera"
          >
            <RefreshCw size={14} /> {facing === 'user' ? 'Rear camera' : 'Front camera'}
          </button>
          <button type="button" className="btn btn-primary" onClick={capture} disabled={busy || failed}>
            <Camera size={14} /> Capture
          </button>
          {failed && (
            <>
              <button type="button" className="btn btn-white btn-sm" onClick={start}>
                <RefreshCw size={14} /> Try again
              </button>
              <button type="button" className="btn btn-white btn-sm" onClick={() => fileRef.current?.click()}>
                <FolderOpen size={14} /> Choose a photo
              </button>
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) onCapture(file)
            }}
          />
        </div>

        <div className="share-foot">
          <span className="muted">Position your face inside the frame and tap Capture.</span>
          <div className="category-form-actions">
            <button type="button" className="btn btn-white" onClick={onClose}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  )
}
