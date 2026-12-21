import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Check,
  Upload,
  User,
  GraduationCap,
  Briefcase,
  Users,
  FileText,
  ArrowRight,
  Loader2,
  X,
} from 'lucide-react'
import Logo from '../components/Logo'
import { useUI } from '../ui'
import { onboardingApi, vaultApi } from '../lib/authApi'
import { documentsApi, formatFileSize, UPLOAD_MAX_BYTES } from '../lib/documentsApi'
import { expiryLabel, expiryTone } from '../lib/expiry'
import { firstName, useSession } from '../lib/session'

const TOTAL = 4

const useCases = [
  { id: 'personal', icon: User, title: 'Personal', copy: 'IDs, property, insurance' },
  { id: 'student', icon: GraduationCap, title: 'Student', copy: 'Marksheets, certificates, fees' },
  { id: 'professional', icon: Briefcase, title: 'Professional', copy: 'Contracts, tax, licences' },
  { id: 'team', icon: Users, title: 'Small team', copy: 'Clients, approvals, roles' },
]

// Education is the only default folder; anything else is created here.
const categories = ['Education']

export default function Onboarding() {
  const navigate = useNavigate()
  const { notify } = useUI()
  const { user } = useSession()
  const fileRef = useRef(null)
  const [step, setStep] = useState(1)
  const [useCase, setUseCase] = useState('personal')
  const [category, setCategory] = useState('Education')
  const [newCategory, setNewCategory] = useState('')
  const [useCustom, setUseCustom] = useState(false)
  const [categoryAdded, setCategoryAdded] = useState(false)
  const [categoriesList, setCategoriesList] = useState([])
  const [file, setFile] = useState(null)
  const [expiryDate, setExpiryDate] = useState('')
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [saving, setSaving] = useState(false)

  // Restore the saved progress so a refresh or another device continues where
  // the user left off instead of restarting the four steps.
  useEffect(() => {
    let active = true
    onboardingApi
      .get()
      .then((state) => {
        if (!active) return
        setUseCase(state.use_case || 'personal')
        if (state.selected_category) setCategory(state.selected_category)
        setNewCategory(state.custom_category || '')
        setUseCustom(Boolean(state.custom_category))
        setStep(Math.min(TOTAL, Math.max(1, state.current_step || 1)))
      })
      .catch(() => {})
    documentsApi
      .categories()
      .then((rows) => {
        if (active) setCategoriesList(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  function chosenCategory() {
    return ((useCustom ? '' : category) || newCategory.trim() || category).slice(0, 100)
  }

  function categorySlug() {
    const chosen = chosenCategory().toLowerCase()
    const match = categoriesList.find(
      (row) => row.name?.toLowerCase() === chosen || row.slug === chosen,
    )
    return match ? match.slug : ''
  }

  async function persist(nextStep, extra = {}) {
    const chosen = chosenCategory()
    return onboardingApi.save({
      use_case: useCase,
      selected_category: chosen,
      custom_category: useCustom ? newCategory.trim() || null : null,
      current_step: nextStep,
      ...extra,
    })
  }

  /** Create the vault if missing, and merge the chosen category into it. */
  /** Create the document category if this vault does not have it yet. */
  async function ensureDocumentCategory() {
    const clean = chosenCategory().trim()
    if (!clean) return ''
    const existing = categoriesList.find(
      (row) => row.name?.toLowerCase() === clean.toLowerCase(),
    )
    if (existing) return existing.slug
    try {
      const created = await documentsApi.createCategory(clean)
      setCategoriesList((rows) => [...rows, created])
      return created.slug
    } catch (err) {
      if (err.status !== 409) throw err
      const rows = await documentsApi.categories()
      setCategoriesList(Array.isArray(rows) ? rows : [])
      const match = (rows || []).find(
        (row) => row.name?.toLowerCase() === clean.toLowerCase(),
      )
      return match?.slug || ''
    }
  }

  async function ensureVault({ withCategory = false } = {}) {
    try {
      const vaults = await vaultApi.list()
      const chosen = chosenCategory()
      if (vaults.length > 0) {
        if (!withCategory) return
        const vault = vaults[0]
        const current = Array.isArray(vault.categories) ? vault.categories : []
        if (!current.includes(chosen)) {
          await vaultApi.update(vault.id, { categories: [...current, chosen] })
        }
        return
      }
      await vaultApi.create({
        name: `${firstName(user) === 'there' ? 'My' : `${firstName(user)}'s`} vault`,
        use_case: useCase,
        categories: withCategory ? [chosen] : [],
        reminder_days: [30, 15, 7],
      })
    } catch {
      // The vault can be created later; onboarding progress is already saved.
    }
  }

  async function complete(extra = {}) {
    await persist(TOTAL, { is_completed: true, ...extra })
    await ensureVault()
    notify('Vault ready. Welcome to DocVault.')
    navigate('/app/dashboard')
  }

  function chooseFile(next) {
    if (!next) return
    if (next.size > UPLOAD_MAX_BYTES) {
      notify(`That file is ${formatFileSize(next.size)}. The limit is 25 MB.`)
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    setFile(next)
    setProgress(0)
  }

  function clearFile() {
    setFile(null)
    setProgress(0)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function uploadFirstDocument() {
    if (!file) {
      notify('Choose a document to upload, or skip this step.')
      return false
    }
    if (!expiryDate) {
      notify('Add an expiry date so DocVault can remind you, or skip this step.')
      return false
    }
    const body = new FormData()
    body.append('file', file)
    body.append('name', file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'First document')
    const slug = categoryAdded ? categorySlug() : ''
    if (slug) body.append('category', slug)
    // Issue date defaults to the upload day, matching the upload screen.
    const today = new Date()
    const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 10)
    body.append('issue_date', localToday)
    body.append('expiry_date', expiryDate)

    setUploading(true)
    setProgress(0)
    try {
      const document = await documentsApi.upload(body, setProgress)
      await complete()
      if (document?.public_id) {
        navigate(`/app/documents/${document.public_id}`, { replace: true })
      }
      return true
    } catch (err) {
      notify(err.message || 'The upload failed. You can skip this step and retry later.')
      return false
    } finally {
      setUploading(false)
    }
  }

  async function next() {
    if (saving || uploading) return
    if (step === 1) {
      setSaving(true)
      try {
        const target = 2
        await persist(target)
        setStep(target)
      } catch (err) {
        notify(err.message || 'Could not save your progress. Try again.')
      } finally {
        setSaving(false)
      }
      return
    }
    if (step === 2) {
      setSaving(true)
      try {
        await persist(3)
        setStep(3)
      } catch (err) {
        notify(err.message || 'Could not save your progress. Try again.')
      } finally {
        setSaving(false)
      }
      return
    }
    if (step === 3) {
      setSaving(true)
      try {
        const slug = await ensureDocumentCategory()
        await ensureVault({ withCategory: true })
        await persist(4)
        setCategory(chosenCategory())
        setCategoryAdded(Boolean(slug))
        setStep(4)
        notify(`Category “${chosenCategory()}” added to your vault.`)
      } catch (err) {
        notify(err.message || 'Could not create that category. Try again.')
      } finally {
        setSaving(false)
      }
      return
    }
    await uploadFirstDocument()
  }

  /** Skip only this step; the previous steps stay saved. */
  async function skipStep() {
    if (saving || uploading) return
    if (step === 1) {
      navigate('/app/dashboard')
      return
    }
    if (step === TOTAL) {
      setSaving(true)
      try {
        await complete()
      } catch (err) {
        notify(err.message || 'Could not finish onboarding. Try again.')
        setSaving(false)
      }
      return
    }
    const target = Math.min(TOTAL, step + 1)
    setSaving(true)
    try {
      if (step === 3) setCategoryAdded(false)
      await persist(target)
      setStep(target)
    } catch (err) {
      notify(err.message || 'Could not save your progress. Try again.')
    } finally {
      setSaving(false)
    }
  }

  async function back() {
    if (saving || uploading || step === 1) return
    const target = Math.max(1, step - 1)
    setSaving(true)
    try {
      await persist(target)
      setStep(target)
    } catch (err) {
      notify(err.message || 'Could not save your progress. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const busy = saving || uploading
  const tone = expiryTone(expiryDate)

  return (
    <div className="onboarding-page">
      <header className="onboarding-top">
        <Logo />
        <span className="onboarding-save">
          {uploading
            ? `Encrypting and uploading… ${progress}%`
            : saving
              ? 'Saving your progress…'
              : 'Your progress is saved automatically'}
        </span>
      </header>

      <main className="onboarding-main">
        <section className="onboarding-card">
          <div className="onboarding-head">
            <span className="eyebrow">STEP {step} · {['WELCOME', 'USE CASE', 'FIRST CATEGORY', 'FIRST DOCUMENT'][step - 1]}</span>
            <span className="onboarding-count">{step} / {TOTAL}</span>
          </div>

          <div className="onboarding-progress">
            {Array.from({ length: TOTAL }).map((_, i) => (
              <span key={i} className={i < step ? 'on' : ''} />
            ))}
          </div>

          <div className="onboarding-body" key={step}>
            {step === 1 && (
              <>
                <span className="onboarding-mark"><span className="logo-mark"><span className="logo-ring" /></span></span>
                <h1 className="serif">Welcome, {firstName(user)}.<br />Let’s set up your vault.</h1>
                <p className="onboarding-sub">It takes about two minutes. You can change everything later.</p>
                <ul className="onboarding-checks">
                  <li><Check size={13} /> Documents are encrypted before they leave your device</li>
                  <li><Check size={13} /> Dates are read from scans, so renewals never surprise you</li>
                  <li><Check size={13} /> Share with a code or link, and turn it off any time</li>
                </ul>
              </>
            )}

            {step === 2 && (
              <>
                <h1 className="serif">What will you keep here?</h1>
                <p className="onboarding-sub">We’ll suggest categories and reminder rules to match.</p>
                <div className="usecase-grid">
                  {useCases.map(({ id, icon: Icon, title, copy }) => (
                    <button
                      key={id}
                      className={`usecase-card ${useCase === id ? 'active' : ''}`}
                      onClick={() => setUseCase(id)}
                    >
                      <Icon size={17} strokeWidth={1.6} />
                      <strong>{title}</strong>
                      <span>{copy}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {step === 3 && (
              <>
                <h1 className="serif">Create your first category</h1>
                <p className="onboarding-sub">Start with one. Nested folders come later.</p>
                <div className="category-chips">
                  {(categoriesList.length
                    ? categoriesList.map((row) => row.name)
                    : categories
                  ).map((c) => (
                    <button
                      key={c}
                      className={!useCustom && category === c ? 'active' : ''}
                      onClick={() => {
                        setCategory(c)
                        setUseCustom(false)
                      }}
                    >
                      {c}
                    </button>
                  ))}
                  <button
                    className={useCustom ? 'active' : ''}
                    onClick={() => setUseCustom(true)}
                  >
                    + Custom
                  </button>
                </div>
                <div className="category-preview">
                  <span><span className="cat-square" /> {chosenCategory() || 'Your category'}</span>
                  <small>NEW · default reminder 30 / 15 / 7 days</small>
                </div>
                <label className="field onboarding-field">
                  <input
                    value={newCategory}
                    onChange={(e) => {
                      setNewCategory(e.target.value)
                      if (e.target.value) setUseCustom(true)
                    }}
                    placeholder="Name your category"
                    maxLength={100}
                  />
                </label>
              </>
            )}

            {step === 4 && (
              <>
                <h1 className="serif">Add your first document</h1>
                <p className="onboarding-sub">Try a passport or Aadhaar card. You can skip and upload later.</p>

                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  onChange={(e) => chooseFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  className="onboarding-drop"
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload size={18} strokeWidth={1.6} />
                  <strong>{file ? 'Choose a different file' : 'Drop a file or take a photo'}</strong>
                  <span>PDF, Office, images, text or media · up to 25 MB</span>
                </button>

                {file && (
                  <div className="onboarding-upload">
                    <span className="onboarding-file-icon"><FileText size={14} /></span>
                    <div>
                      <strong>{file.name}</strong>
                      <small>{formatFileSize(file.size)} · ready to encrypt</small>
                    </div>
                    <div className="progress"><span style={{ width: `${progress}%` }} /></div>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={clearFile}
                      aria-label="Remove file"
                      disabled={uploading}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                <label className="field onboarding-field">
                  <span>Expiry date <em>*</em></span>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    required
                  />
                </label>

                {expiryDate && (
                  <div className={`expiry-hint onboarding-expiry ${tone}`}>
                    <FileText size={14} />
                    <span>
                      {expiryLabel(expiryDate)}
                      {tone === 'amber' && ' · reminders start 30 days before.'}
                      {tone === 'green' && ' · reminders start 30 days before.'}
                      {tone === 'red' && ' · you can still file it; it will show as expired.'}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="onboarding-actions">
            {step === 1 ? (
              <span />
            ) : (
              <button className="onboarding-skip" onClick={back} disabled={busy}>
                Back
              </button>
            )}
            <div className="onboarding-actions-right">
              {step > 1 && (
                <button className="onboarding-skip" onClick={skipStep} disabled={busy}>
                  {step === TOTAL ? 'Skip for now' : 'Skip this step'}
                </button>
              )}
              <button className="btn btn-primary onboarding-next" onClick={next} disabled={busy}>
                {uploading ? (
                  <><Loader2 size={14} className="spin" /> Uploading…</>
                ) : (
                  <>
                    {step === 1
                      ? 'Get started'
                      : step === 2
                        ? 'Continue'
                        : step === 3
                          ? 'Create and continue'
                          : file
                            ? 'Encrypt & add document'
                            : 'Add document'}
                    <ArrowRight size={14} />
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        <p className="onboarding-foot">
          <Link to="/app/dashboard">Skip for now</Link> · Your documents stay private until you share them.
        </p>
      </main>
    </div>
  )
}
