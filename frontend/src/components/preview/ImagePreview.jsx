import { useEffect, useRef, useState } from 'react'
import {
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCw,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'

export default function ImagePreview({ src, fileName, downloadUrl }) {
  const hostRef = useRef(null)
  const stageRef = useRef(null)
  const dragRef = useRef(null)
  const [state, setState] = useState('loading')
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [fit, setFit] = useState(true)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [size, setSize] = useState(null)
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    function onChange() {
      setFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    setZoom(1)
    setRotation(0)
    setFit(true)
    setOffset({ x: 0, y: 0 })
    setState('loading')
  }, [src])

  function applyZoom(delta) {
    setFit(false)
    setZoom((value) => Math.min(6, Math.max(0.2, Math.round((value + delta) * 100) / 100)))
  }

  function reset() {
    setFit(true)
    setZoom(1)
    setRotation(0)
    setOffset({ x: 0, y: 0 })
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen?.()
    } else {
      hostRef.current?.requestFullscreen?.()
    }
  }

  function onWheel(event) {
    // Plain wheel keeps scrolling the page; Ctrl/⌘ + wheel zooms the image.
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    applyZoom(event.deltaY > 0 ? -0.15 : 0.15)
  }

  function onPointerDown(event) {
    if (fit && zoom === 1) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    }
    stageRef.current?.classList.add('dragging')
  }

  function onPointerMove(event) {
    if (!dragRef.current) return
    const dx = event.clientX - dragRef.current.startX
    const dy = event.clientY - dragRef.current.startY
    setOffset({ x: dragRef.current.originX + dx, y: dragRef.current.originY + dy })
  }

  function onPointerUp() {
    dragRef.current = null
    stageRef.current?.classList.remove('dragging')
  }

  const imageStyle = {
    transform: `translate(${offset.x}px, ${offset.y}px) scale(${fit ? 1 : zoom}) rotate(${rotation}deg)`,
    maxWidth: fit ? '100%' : 'none',
    maxHeight: fit ? '100%' : 'none',
  }

  return (
    <div className="image-view" ref={hostRef}>
      <div className="iv-toolbar">
        <div className="iv-tools">
          <button type="button" className="tv-icon" onClick={() => applyZoom(-0.25)} aria-label="Zoom out">
            <ZoomOut size={14} />
          </button>
          <button type="button" className="iv-zoom" onClick={reset} title="Reset view">
            {fit ? 'Fit' : `${Math.round(zoom * 100)}%`}
          </button>
          <button type="button" className="tv-icon" onClick={() => applyZoom(0.25)} aria-label="Zoom in">
            <ZoomIn size={14} />
          </button>
          <span className="tv-divider" />
          <button type="button" className="tv-icon" onClick={() => setRotation((value) => value + 90)} title="Rotate">
            <RotateCw size={14} />
          </button>
          <button type="button" className={`tv-icon ${fit ? 'on' : ''}`} onClick={reset} title="Fit to panel">
            <Scan size={14} />
          </button>
        </div>
        <div className="iv-tools">
          {size && <span className="iv-dims">{size.width} × {size.height}</span>}
          <button type="button" className="tv-icon" onClick={toggleFullscreen} title="Fullscreen">
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          {downloadUrl && (
            <a className="tv-icon" href={downloadUrl} title="Download original">
              <Download size={14} />
            </a>
          )}
        </div>
      </div>

      <div
        className={`iv-stage ${state === 'ready' ? 'ready' : ''}`}
        ref={stageRef}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => (fit ? applyZoom(0.5) : reset())}
      >
        {state === 'loading' && (
          <div className="iv-note">
            <Loader2 size={18} className="spin" /> Loading image…
          </div>
        )}
        {state === 'error' && (
          <div className="iv-note iv-error">
            <strong>This image could not be displayed</strong>
            <span>{fileName} may use a format your browser cannot decode.</span>
            {downloadUrl && (
              <a className="btn btn-white btn-sm" href={downloadUrl}>
                <Download size={13} /> Download original
              </a>
            )}
          </div>
        )}
        <img
          key={src}
          src={src}
          crossOrigin="use-credentials"
          alt={fileName || 'Document preview'}
          style={imageStyle}
          draggable={false}
          onLoad={(event) => {
            setSize({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })
            setState('ready')
          }}
          onError={() => setState('error')}
        />
      </div>
    </div>
  )
}
