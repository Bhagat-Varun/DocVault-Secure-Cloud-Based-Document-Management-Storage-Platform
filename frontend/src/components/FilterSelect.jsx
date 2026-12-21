import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

/**
 * Compact toolbar dropdown. The menu is rendered in a fixed layer so table or
 * panel overflow cannot clip it, and it closes on scroll instead of drifting.
 */
export default function FilterSelect({ label, value, options, onChange, align = 'right' }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const selected = options.find((option) => option.value === value)

  useEffect(() => {
    if (!open) return undefined

    function onPointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    function close() {
      setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  function toggle() {
    if (open) {
      setOpen(false)
      return
    }
    const rect = triggerRef.current.getBoundingClientRect()
    const width = Math.min(
      Math.max(214, rect.width),
      window.innerWidth - 16,
    )
    const height = Math.min(options.length * 34 + 12, 300)
    const left = Math.max(
      8,
      Math.min(
        align === 'right' ? rect.right - width : rect.left,
        window.innerWidth - width - 8,
      ),
    )
    const below = rect.bottom + 6
    const top =
      below + height > window.innerHeight - 8
        ? Math.max(8, rect.top - height - 6)
        : below
    setPos({ top, left, width })
    setOpen(true)
  }

  return (
    <div className="filter-select" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`filter-select-trigger ${open ? 'open' : ''}`}
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="filter-select-label">{label}</span>
        <strong>{selected?.label ?? 'Select'}</strong>
        <ChevronDown size={12} className="filter-select-caret" />
      </button>

      {open && pos && (
        <div
          className="filter-select-menu fade-up"
          style={{ top: pos.top, left: pos.left, width: pos.width }}
          role="listbox"
          aria-label={label}
        >
          {options.map((option) => {
            const active = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={active}
                className={active ? 'active' : ''}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <span className="filter-select-name">{option.label}</span>
                {option.meta != null && (
                  <small>{option.meta}</small>
                )}
                {active && <Check size={12} className="filter-select-check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
