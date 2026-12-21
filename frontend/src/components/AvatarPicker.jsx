import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CameraCapture from './CameraCapture'
import {
  AlertCircle,
  Camera,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  RotateCcw,
  RotateCw,
  UploadCloud,
  X,
  ZoomIn,
} from 'lucide-react'

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']
const STAGE = 320
const OUTPUT = 512
const MAX_SOURCE = 2048

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** Draw any source (ImageBitmap/Image) onto a canvas, capped at MAX_SOURCE. */
function toCanvas(source, width, height) {
  const ratio = Math.min(1, MAX_SOURCE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
  source.close?.()
  return canvas
}

function loadFromFile(file) {
  if (window.createImageBitmap) {
    return window
      .createImageBitmap(file, { imageOrientation: 'from-image' })
      .then((bitmap) => toCanvas(bitmap, bitmap.width, bitmap.height))
      .catch(() => loadViaImage(URL.createObjectURL(file), true))
  }
  return loadViaImage(URL.createObjectURL(file), true)
}

function loadViaImage(src, revoke) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = toCanvas(img, img.naturalWidth, img.naturalHeight)
      if (revoke) URL.revokeObjectURL(src)
      resolve(canvas)
    }
    img.onerror = () => {
      if (revoke) URL.revokeObjectURL(src)
      reject(new Error('That file could not be opened as an image.'))
    }
    img.src = src
  })
}

function loadFromUrl(target) {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  return new Promise((resolve, reject) => {
    img.onload = () => resolve(toCanvas(img, img.naturalWidth, img.naturalHeight))
    img.onerror = () => reject(new Error('That link could not be loaded.'))
    img.src = target
  })
}

/** Rotation is baked into a new canvas so the crop maths never rotates twice. */
function rotateCanvas(source, degrees) {
  if (!degrees) return source
  const rotated = ((degrees % 360) + 360) % 360
  const canvas = document.createElement('canvas')
  if (rotated === 90 || rotated === 270) {
    canvas.width = source.height
    canvas.height = source.width
  } else {
    canvas.width = source.width
    canvas.height = source.height
  }
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotated * Math.PI) / 180)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  return canvas
}

/** Modal for choosing and cropping a profile photo. Calls onApply(blob). */
export default function AvatarPicker({ onClose, onApply }) {
  const [step, setStep] = useState('source')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [urlOpen, setUrlOpen] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [source, setSource] = useState(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [aspect, setAspect] = useState(1)
  const [cropShape, setCropShape] = useState('circle')
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null)
  const [drag, setDrag] = useState(false)
  const [resizeTick, setResizeTick] = useState(0)
  const fileRef = useRef(null)
  const stageRef = useRef(null)
  const previewRef = useRef(null)
  const dragRef = useRef(null)
  const pinchRef = useRef(null)
  const frameRef = useRef(0)

  // Rotation is part of the single source image used by preview and output.
  const image = useMemo(() => (source ? rotateCanvas(source, rotation) : null), [source, rotation])

  // One onCropComplete-style callback keeps the pixel crop as the only truth.
  const onCropComplete = useCallback((_, pixels) => setCroppedAreaPixels(pixels), [])

  const area = useMemo(() => {
    if (!image) return null
    const scale = Math.max(STAGE / image.width, STAGE / image.height) * zoom
    const displayedWidth = image.width * scale
    const displayedHeight = image.height * scale
    const maxX = Math.max(0, (displayedWidth - STAGE) / 2)
    const maxY = Math.max(0, (displayedHeight - STAGE) / 2)
    const x = clamp(crop.x, -maxX, maxX)
    const y = clamp(crop.y, -maxY, maxY)
    const side = STAGE / scale
    return {
      x: clamp((displayedWidth / 2 - STAGE / 2 - x) / scale, 0, Math.max(0, image.width - side)),
      y: clamp((displayedHeight / 2 - STAGE / 2 - y) / scale, 0, Math.max(0, image.height - side)),
      width: side,
      height: side,
    }
  }, [image, crop, zoom, aspect, resizeTick])

  useEffect(() => {
    onCropComplete(null, area)
  }, [area, onCropComplete])

  useEffect(() => {
    function onResize() {
      setResizeTick((tick) => tick + 1)
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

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

  useEffect(() => () => cancelAnimationFrame(frameRef.current), [])

  const [objectUrl, setObjectUrl] = useState('')

  function useImage(next, nextUrl) {
    setError('')
    if (!nextUrl && objectUrl) {
      URL.revokeObjectURL(objectUrl)
      setObjectUrl('')
    }
    setSource(next)
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setRotation(0)
    setAspect(1)
    setCropShape('circle')
    setCroppedAreaPixels(null)
    setStep('crop')
    if (nextUrl) setObjectUrl(nextUrl)
  }

  useEffect(() => () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }, [objectUrl])

  function loadFile(file) {
    setError('')
    if (!file) return
    if (!ACCEPTED.includes((file.type || '').toLowerCase())) {
      setError('Choose a JPG, PNG or WEBP image.')
      return
    }
    setBusy(true)
    loadFromFile(file)
      .then((canvas) => {
        if (objectUrl) URL.revokeObjectURL(objectUrl)
        const previewUrl = URL.createObjectURL(file)
        useImage(canvas, previewUrl)
      })
      .catch((err) => setError(err.message || 'That file could not be opened as an image.'))
      .finally(() => setBusy(false))
  }

  function loadUrl() {
    setError('')
    const target = url.trim()
    if (!/^https?:\/\/\S+$/i.test(target)) {
      setError('Enter a valid image link starting with http:// or https://.')
      return
    }
    setBusy(true)
    loadFromUrl(target)
      .then((canvas) => {
        setUrl('')
        useImage(canvas)
      })
      .catch((err) => setError(err.message || 'That link could not be loaded.'))
      .finally(() => setBusy(false))
  }

  function handleCameraCapture(blob) {
    const type = (blob.type || 'image/jpeg').toLowerCase()
    const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'
    const file = new File([blob], `camera.${extension}`, { type })
    setCameraOpen(false)
    loadFile(file)
  }

  // Every visual is drawn from the same croppedAreaPixels and rotation.
  useEffect(() => {
    if (step !== 'crop' || !image || !croppedAreaPixels) return undefined
    cancelAnimationFrame(frameRef.current)
    frameRef.current = requestAnimationFrame(() => {
      const { x, y, width, height } = croppedAreaPixels
      const stage = stageRef.current
      if (stage) {
        stage.width = STAGE
        stage.height = STAGE
        const ctx = stage.getContext('2d')
        const scale = Math.max(STAGE / image.width, STAGE / image.height) * zoom
        const maxX = Math.max(0, (image.width * scale - STAGE) / 2)
        const maxY = Math.max(0, (image.height * scale - STAGE) / 2)
        const cx = clamp(crop.x, -maxX, maxX)
        const cy = clamp(crop.y, -maxY, maxY)
        ctx.clearRect(0, 0, STAGE, STAGE)
        ctx.fillStyle = '#f1f2f1'
        ctx.fillRect(0, 0, STAGE, STAGE)
        ctx.drawImage(
          image,
          STAGE / 2 + cx - (image.width * scale) / 2,
          STAGE / 2 + cy - (image.height * scale) / 2,
          image.width * scale,
          image.height * scale,
        )
      }

      function drawCropped(canvas, size) {
        if (!canvas) return
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        ctx.clearRect(0, 0, size, size)
        ctx.save()
        if (cropShape === 'circle') {
          ctx.beginPath()
          ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
          ctx.clip()
        }
        ctx.drawImage(image, x, y, width, height, 0, 0, size, size)
        ctx.restore()
      }
      drawCropped(previewRef.current, 160)
    })
    return () => cancelAnimationFrame(frameRef.current)
  }, [step, image, croppedAreaPixels, crop, zoom, cropShape])

  function apply() {
    if (!image || !croppedAreaPixels) return
    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT
    canvas.height = OUTPUT
    const ctx = canvas.getContext('2d')
    ctx.save()
    if (cropShape === 'circle') {
      ctx.beginPath()
      ctx.arc(OUTPUT / 2, OUTPUT / 2, OUTPUT / 2, 0, Math.PI * 2)
      ctx.clip()
    }
    const { x, y, width, height } = croppedAreaPixels
    ctx.drawImage(image, x, y, width, height, 0, 0, OUTPUT, OUTPUT)
    ctx.restore()
    canvas.toBlob(
      (blob) => {
        if (blob) onApply(blob)
        else setError('Could not prepare the cropped image. Try again.')
      },
      'image/png',
    )
  }

  function reset() {
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setRotation(0)
    setAspect(1)
    setCropShape('circle')
  }

  function zoomBy(value) {
    setZoom(clamp(value, 1, 4))
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { x: event.clientX, y: event.clientY, ox: crop.x, oy: crop.y }
    setDrag(true)
  }

  function onPointerMove(event) {
    if (!dragRef.current) return
    setCrop({
      x: dragRef.current.ox + (event.clientX - dragRef.current.x),
      y: dragRef.current.oy + (event.clientY - dragRef.current.y),
    })
  }

  function onPointerUp() {
    dragRef.current = null
    setDrag(false)
  }

  function onWheel(event) {
    event.preventDefault()
    zoomBy(zoom - event.deltaY * 0.002)
  }

  function onTouchStart(event) {
    if (event.touches.length !== 2) return
    const [a, b] = event.touches
    pinchRef.current = { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom }
  }

  function onTouchMove(event) {
    if (event.touches.length !== 2 || !pinchRef.current) return
    event.preventDefault()
    const [a, b] = event.touches
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    zoomBy(pinchRef.current.zoom * (distance / pinchRef.current.distance))
  }

  if (cameraOpen) {
    return <CameraCapture onClose={() => setCameraOpen(false)} onCapture={handleCameraCapture} />
  }

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className="avatar-modal fade-up"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
        onDragOver={(event) => {
          if (step !== 'source') return
          event.preventDefault()
          event.currentTarget.classList.add('dragging')
        }}
        onDragLeave={(event) => event.currentTarget.classList.remove('dragging')}
        onDrop={(event) => {
          event.preventDefault()
          event.currentTarget.classList.remove('dragging')
          if (step === 'source') loadFile(event.dataTransfer.files?.[0])
        }}
      >
        <div className="share-head">
          <span className="doc-avatar"><ImageIcon size={17} /></span>
          <div className="share-title">
            <h2 className="serif" id="avatar-modal-title">
              {step === 'source' ? 'Upload profile photo' : 'Crop your photo'}
            </h2>
            <p>
              {step === 'source'
                ? 'Choose where your new photo should come from.'
                : 'Drag to position, zoom and rotate, then apply.'}
            </p>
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

        {step === 'source' && (
          <div className="avatar-source">
            <div className="avatar-dropzone">
              <UploadCloud size={22} />
              <strong>Drag and drop an image here</strong>
              <span>JPG, PNG or WEBP · any size</span>
            </div>
            <div className="avatar-source-grid">
              <button type="button" className="btn btn-white" onClick={() => fileRef.current?.click()}>
                <FolderOpen size={14} /> Browse from device
              </button>
              <button type="button" className="btn btn-white" onClick={() => setCameraOpen(true)}>
                <Camera size={14} /> Take a photo
              </button>
              <button type="button" className="btn btn-white" disabled title="Coming soon">
                <ImageIcon size={14} /> Google Photos / Drive
                <span className="coming-soon">Coming soon</span>
              </button>
              <button type="button" className="btn btn-white" onClick={() => setUrlOpen((open) => !open)}>
                <Link2 size={14} /> Paste image URL
              </button>
            </div>
            {urlOpen && (
              <div className="avatar-url-row">
                <input
                  type="url"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://example.com/photo.jpg"
                  aria-label="Image URL"
                  onKeyDown={(event) => event.key === 'Enter' && loadUrl()}
                />
                <button type="button" className="btn btn-primary btn-sm" onClick={loadUrl} disabled={busy}>
                  {busy ? <Loader2 size={13} className="spin" /> : 'Load'}
                </button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(event) => loadFile(event.target.files?.[0])}
            />
          </div>
        )}

        {step === 'crop' && (
          <div className="avatar-crop">
            <div
              className={`crop-stage ${drag ? 'dragging' : ''}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={onWheel}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
            >
              <canvas ref={stageRef} className="crop-canvas" aria-label="Crop area" />
              <div className="crop-grid" aria-hidden="true"><i /><i /><i /><i /></div>
              <div className={`crop-frame ${cropShape}`} aria-hidden="true" />
            </div>

            <div className="crop-controls">
              <label className="crop-zoom">
                <ZoomIn size={14} />
                <input
                  type="range"
                  min="1"
                  max="4"
                  step="0.01"
                  value={zoom}
                  onChange={(event) => zoomBy(Number(event.target.value))}
                  aria-label="Zoom"
                />
              </label>
              <div className="crop-buttons">
                <button type="button" className="icon-btn bare" onClick={() => setRotation((r) => r - 90)} title="Rotate left" aria-label="Rotate left">
                  <RotateCcw size={14} />
                </button>
                <button type="button" className="icon-btn bare" onClick={() => setRotation((r) => r + 90)} title="Rotate right" aria-label="Rotate right">
                  <RotateCw size={14} />
                </button>
                <button type="button" className="btn btn-white btn-sm" onClick={reset}>
                  Reset
                </button>
              </div>
            </div>

            <div className="crop-controls">
              <span className="crop-style-label">Crop frame</span>
              <div className="crop-buttons">
                <button
                  type="button"
                  className={`btn btn-sm ${cropShape === 'circle' ? 'btn-primary' : 'btn-white'}`}
                  onClick={() => setCropShape('circle')}
                  aria-pressed={cropShape === 'circle'}
                >
                  Circle
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${cropShape === 'square' ? 'btn-primary' : 'btn-white'}`}
                  onClick={() => setCropShape('square')}
                  aria-pressed={cropShape === 'square'}
                >
                  Square
                </button>
              </div>
            </div>

            <div className="crop-preview-row">
              <canvas ref={previewRef} className="crop-preview" aria-label="Live avatar preview" />
              <span>Preview</span>
            </div>

            <p className="crop-save-note">The photo is saved when you click Save Changes.</p>
          </div>
        )}

        <div className="share-foot">
          <span className="muted">
            {step === 'crop' ? '' : 'Choose any image to use as your profile photo.'}
          </span>
          <div className="category-form-actions">
            {step === 'crop' && (
              <button type="button" className="btn btn-white" onClick={() => setStep('source')}>
                Back
              </button>
            )}
            <button type="button" className="btn btn-white" onClick={onClose}>
              Cancel
            </button>
            {step === 'crop' && (
              <button type="button" className="btn btn-primary" onClick={apply}>
                Apply crop
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
