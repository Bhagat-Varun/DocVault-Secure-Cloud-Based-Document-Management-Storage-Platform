import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

/**
 * Compact dropdown for table cells and team forms. The menu is positioned in a
 * fixed layer so table/panel overflow cannot clip it, and it closes on scroll
 * instead of drifting away from its trigger.
 */
export default function SelectMenu({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  className = '',
  menuWidth = 224,
  align = 'left',
  placement = 'auto',
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const selected = options.find((option) => option.value === value)

  useEffect(() => {
    if (!open) return undefined

    function onPointerDown(event) {
      const insideTrigger = rootRef.current?.contains(event.target)
      const insideMenu = menuRef.current?.contains(event.target)
      if (!insideTrigger && !insideMenu) setOpen(false)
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

  useEffect(() => {
    if (!open) return
    menuRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.focus({ preventScroll: true })
  }, [open])

  function toggle() {
    if (disabled) return
    if (open) {
      setOpen(false)
      return
    }
    const rect = triggerRef.current.getBoundingClientRect()
    const width = Math.min(Math.max(menuWidth, rect.width), window.innerWidth - 16)
    const rowHeight = options.some((option) => option.hint) ? 50 : 34
    const height = Math.min(options.length * rowHeight + 12, 300)
    const left = Math.max(
      8,
      Math.min(
        align === 'right' ? rect.right - width : rect.left,
        window.innerWidth - width - 8,
      ),
    )
    const below = rect.bottom + 6
    const fitsBelow = below + height <= window.innerHeight - 8
    const above = Math.max(8, rect.top - height - 6)
    const top =
      placement === 'top' ? above : placement === 'auto' && !fitsBelow ? above : below
    setPos({ top, left, width })
    setOpen(true)
  }

  return (
    <div className={`select-menu ${className}`.trim()} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`select-menu-trigger ${open ? 'open' : ''}`}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            toggle()
          }
        }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        <span className="select-menu-value">{selected?.label ?? 'Select'}</span>
        <ChevronDown size={12} className="select-menu-caret" />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            className="select-menu-menu fade-up"
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            role="listbox"
            aria-label={ariaLabel}
          >
          {options.map((option) => {
            const active = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={active ? 'active' : ''}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <span className="select-menu-copy">
                  <strong>{option.label}</strong>
                  {option.hint && <small>{option.hint}</small>}
                </span>
                {active && <Check size={13} className="select-menu-check" />}
              </button>
            )
          })}
          </div>,
          document.body,
        )}
    </div>
  )
}
