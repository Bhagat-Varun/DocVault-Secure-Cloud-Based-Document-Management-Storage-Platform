import SettingsLayout from '../components/SettingsLayout'
import { useUI } from '../ui'
import { useTheme } from '../lib/theme'

const themes = [
  { id: 'light', name: 'Light', copy: 'Clean and bright' },
  { id: 'dark', name: 'Dark', copy: 'Low-light workspace' },
  { id: 'system', name: 'System', copy: 'Follow device settings' },
]

export default function SettingsAppearance() {
  const { notify } = useUI()
  const { choice: theme, setChoice: setTheme } = useTheme()

  return (
    <SettingsLayout
      title="Appearance"
      subtitle="Personalise your workspace. These preferences apply to your account."
      crumb="APPEARANCE"
    >
      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Theme</span>
        </div>
        <div className="theme-grid">
          {themes.map((t) => (
            <button
              key={t.id}
              className={`theme-card ${theme === t.id ? 'active' : ''}`}
              onClick={() => { setTheme(t.id); notify(`${t.name} theme selected`) }}
            >
              <span className={`theme-preview ${t.id}`}>
                <i /><i /><i />
              </span>
              <strong>{t.name}</strong>
              <small>{t.copy}</small>
            </button>
          ))}
        </div>
      </section>
    </SettingsLayout>
  )
}
