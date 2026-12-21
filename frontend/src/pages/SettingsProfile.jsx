import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import SettingsLayout from '../components/SettingsLayout'
import AvatarPicker from '../components/AvatarPicker'
import { useUI } from '../ui'
import { authApi } from '../lib/authApi'
import { useSession } from '../lib/session'
import { formatDate, initials } from '../lib/format'

const emptyForm = {
  fullName: '',
  displayName: '',
  email: '',
  phone: '',
  company: '',
  title: '',
}

export default function SettingsProfile() {
  const { notify } = useUI()
  const { user, refresh } = useSession()
  const [profile, setProfile] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingBlob, setPendingBlob] = useState(null)
  const [pendingPreview, setPendingPreview] = useState('')
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    if (!user) return
    setProfile({
      fullName: user.name || '',
      displayName: user.display_name || '',
      email: user.email || '',
      phone: user.phone || '',
      company: user.company || '',
      title: user.job_title || '',
    })
  }, [user])

  useEffect(() => {
    return () => {
      if (pendingPreview) URL.revokeObjectURL(pendingPreview)
    }
  }, [pendingPreview])

  const set = (key) => (e) => setProfile((p) => ({ ...p, [key]: e.target.value }))

  function choosePhoto(blob) {
    if (pendingPreview) URL.revokeObjectURL(pendingPreview)
    setPendingBlob(blob)
    setPendingPreview(URL.createObjectURL(blob))
    setPickerOpen(false)
  }

  async function save() {
    if (saving) return
    setSaving(true)
    try {
      await authApi.updateProfile({
        name: profile.fullName,
        display_name: profile.displayName,
        phone: profile.phone,
        company: profile.company,
        job_title: profile.title,
      })
      if (pendingBlob) {
        const extension = (pendingBlob.type || '').includes('png') ? 'png' : 'jpg'
        await authApi.uploadAvatar(pendingBlob, `avatar.${extension}`)
      }
      await refresh()
      setPendingBlob(null)
      setPendingPreview('')
      notify(pendingBlob ? 'Profile and photo saved' : 'Profile saved')
    } catch (err) {
      notify(err.message || 'Could not save your profile.')
    } finally {
      setSaving(false)
    }
  }

  async function removePhoto() {
    if (removing) return
    if (pendingBlob) {
      if (pendingPreview) URL.revokeObjectURL(pendingPreview)
      setPendingBlob(null)
      setPendingPreview('')
      notify('New photo removed — save to apply')
      return
    }
    if (!user?.avatar_url) {
      notify('No profile photo to remove')
      return
    }
    setRemoving(true)
    try {
      await authApi.removeAvatar()
      await refresh()
      notify('Profile photo removed')
    } catch (err) {
      notify(err.message || 'Could not remove your photo.')
    } finally {
      setRemoving(false)
    }
  }

  const shownPhoto = pendingPreview || user?.avatar_url || ''

  return (
    <SettingsLayout
      title="Your Profile"
      subtitle="Keep your account details up to date so your team knows who they are working with."
      crumb="PROFILE"
    >
      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Profile photo</span>
          <span className="settings-hint">JPG or PNG · any size</span>
        </div>
        <div className="profile-photo-row">
          <span className="avatar profile-avatar">
            {shownPhoto ? (
              <img src={shownPhoto} alt="Your profile photo" className="avatar-image" />
            ) : (
              initials(profile.fullName || user?.name)
            )}
          </span>
          <div className="profile-photo-copy">
            <strong>{profile.fullName || 'Your name'}</strong>
            <p>Your profile photo is visible to people you share documents with.</p>
            <div className="profile-photo-actions">
              <button className="btn btn-white btn-sm" onClick={() => setPickerOpen(true)}>
                Upload photo
              </button>
              <button className="btn btn-ghost btn-sm" onClick={removePhoto} disabled={removing}>
                {removing ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <span className="panel-title">Personal information</span>
        </div>
        <div className="settings-form">
          <div className="settings-form-grid">
            <label className="field">
              <span>Full name</span>
              <input value={profile.fullName} onChange={set('fullName')} autoComplete="name" />
            </label>
            <label className="field">
              <span>Display name</span>
              <input value={profile.displayName} onChange={set('displayName')} placeholder="How we greet you" />
            </label>
            <label className="field">
              <span>Email address</span>
              <input value={profile.email} disabled />
              <small>
                {user?.email_verified ? 'Verified' : 'Verification pending'} · Used for sign-in and account notices
              </small>
            </label>
            <label className="field">
              <span>Phone number</span>
              <input value={profile.phone} onChange={set('phone')} autoComplete="tel" placeholder="+91 98765 43210" />
              <small>Used for account recovery and security alerts</small>
            </label>
            <label className="field">
              <span>Company / organisation</span>
              <input value={profile.company} onChange={set('company')} placeholder="Add your organisation" />
            </label>
            <label className="field">
              <span>Job title</span>
              <input value={profile.title} onChange={set('title')} placeholder="Add your role" />
            </label>
          </div>
        </div>
        <div className="settings-action-bar">
          <span>{user?.updated_at ? `Last updated ${formatDate(user.updated_at)}` : 'Changes apply to your whole account'}</span>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? <><Loader2 size={13} className="spin" /> Saving…</> : 'Save profile'}
          </button>
        </div>
      </section>

      {pickerOpen && <AvatarPicker onClose={() => setPickerOpen(false)} onApply={choosePhoto} />}
    </SettingsLayout>
  )
}
