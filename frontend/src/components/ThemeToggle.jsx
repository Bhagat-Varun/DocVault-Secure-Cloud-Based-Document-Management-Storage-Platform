import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '../lib/theme'

const options = [
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'system', label: 'System', Icon: Monitor },
]

export default function ThemeToggle() {
  const { choice, setChoice } = useTheme()
  const index = Math.max(
    0,
    options.findIndex((option) => option.id === choice),
  )

  return (
    <div
      className="theme-segment"
      role="group"
      aria-label="Theme"
      style={{ '--theme-segment-index': index }}
    >
      <span className="theme-segment-thumb" aria-hidden="true" />
      {options.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className={`theme-segment-btn ${choice === id ? 'active' : ''}`}
          aria-label={id === 'system' ? 'System default theme' : `${label} theme`}
          aria-pressed={choice === id}
          title={id === 'system' ? 'System default' : label}
          onClick={() => setChoice(id)}
        >
          <Icon size={13} strokeWidth={1.8} className="theme-segment-icon" />
        </button>
      ))}
    </div>
  )
}
