import { useState } from 'react'
import SettingsLayout from '../components/SettingsLayout'
import { useUI } from '../ui'
import { LANGUAGES, useLanguage } from '../lib/i18n'

export default function SettingsLanguage() {
  const { notify } = useUI()
  const { language, setLanguage, setPreviewLanguage } = useLanguage()
  const [prefs, setPrefs] = useState({
    language,
    region: 'India',
    timezone: '(UTC +05:30) Chennai, Kolkata, Mumbai, New Delhi',
    format: 'DD MMM YYYY · 03 Nov 2026',
    week: 'Monday',
  })

  const set = (key) => (e) => {
    const value = e.target.value
    setPrefs((p) => ({ ...p, [key]: value }))
    if (key === 'language') {
      setPreviewLanguage(value)
      notify(`Previewing ${value} — save to keep it`)
    }
  }

  function save() {
    setLanguage(prefs.language)
    notify('Regional preferences saved')
  }

  return (
    <SettingsLayout
      title="Language & Region"
      subtitle="Choose how dates, times and numbers are displayed throughout DocVault."
      crumb="LANGUAGE"
    >
      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Regional preferences</span>
        </div>
        <div className="settings-form">
          <div className="settings-form-grid">
            <label className="field">
              <span>Display language</span>
              <select value={prefs.language} onChange={set('language')}>
                {LANGUAGES.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
              <small>Language for menus, buttons and system messages.</small>
            </label>
            <label className="field">
              <span>Country or region</span>
              <select value={prefs.region} onChange={set('region')}>
                <option>India</option>
                <option>United Kingdom</option>
                <option>United States</option>
                <option>Singapore</option>
              </select>
            </label>
            <label className="field">
              <span>Time zone</span>
              <select value={prefs.timezone} onChange={set('timezone')}>
                <option>(UTC +05:30) Chennai, Kolkata, Mumbai, New Delhi</option>
                <option>(UTC +00:00) London</option>
                <option>(UTC -05:00) New York</option>
              </select>
            </label>
            <label className="field">
              <span>Date format</span>
              <select value={prefs.format} onChange={set('format')}>
                <option>DD MMM YYYY · 03 Nov 2026</option>
                <option>DD/MM/YYYY · 03/11/2026</option>
                <option>MMM DD, YYYY · Nov 03, 2026</option>
              </select>
            </label>
            <label className="field">
              <span>First day of week</span>
              <select value={prefs.week} onChange={set('week')}>
                <option>Monday</option>
                <option>Sunday</option>
                <option>Saturday</option>
              </select>
            </label>
          </div>
        </div>
        <div className="settings-action-bar">
          <span>Preview: 03 Nov 2026 · 1:30 PM IST</span>
          <button className="btn btn-primary" onClick={save}>Save preferences</button>
        </div>
      </section>
    </SettingsLayout>
  )
}
