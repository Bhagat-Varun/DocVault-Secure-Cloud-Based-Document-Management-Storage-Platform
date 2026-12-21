import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, Check, UploadCloud, ScanText, Bell, Share2 } from 'lucide-react'
import AuthLayout from '../components/AuthLayout'
import Captcha from '../components/Captcha'
import { useUI } from '../ui'
import { authApi, PASSWORD_RULES, passwordMeetsPolicy } from '../lib/authApi'

const features = [
  { icon: UploadCloud, title: 'Upload', copy: 'Scan with your phone or drop in a PDF' },
  { icon: ScanText, title: 'Extract', copy: 'Names, ID numbers and dates read for you' },
  { icon: Bell, title: 'Remind', copy: 'Alerts at 30, 15 and 7 days before expiry' },
  { icon: Share2, title: 'Share', copy: 'A 10-character code or link you can switch off' },
]

export default function Signup() {
  const navigate = useNavigate()
  const { notify } = useUI()
  const [form, setForm] = useState({ name: '', mobile: '', email: '', password: '' })
  const [show, setShow] = useState(false)
  const [agree, setAgree] = useState(false)
  const [captcha, setCaptcha] = useState({ captchaId: '', answer: '' })
  const [captchaKey, setCaptchaKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))
  const score = PASSWORD_RULES.filter((rule) => rule.test(form.password)).length
  const strength = form.password ? ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Strong'][score] : ''

  function refreshCaptcha() {
    setCaptcha({ captchaId: '', answer: '' })
    setCaptchaKey((value) => value + 1)
  }

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!form.name.trim() || !form.email.trim()) {
      setError('Add your name and email to create the vault.')
      return
    }
    if (!passwordMeetsPolicy(form.password)) {
      setError('Your password does not meet every requirement yet.')
      return
    }
    if (!agree) {
      setError('Please accept the Terms and Privacy Policy.')
      return
    }
    if (!captcha.captchaId || !captcha.answer) {
      setError('Answer the quick check so we know it is you.')
      return
    }

    setBusy(true)
    try {
      const result = await authApi.register({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        phone: form.mobile.trim() || null,
        accept_terms: agree,
        captcha_id: captcha.captchaId,
        captcha_answer: captcha.answer,
      })
      notify(result.message)
      navigate('/verify-email', { state: { email: result.email } })
    } catch (err) {
      setError(err.message || 'We could not create your vault.')
      refreshCaptcha()
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      step="STEP 1 OF 3 · CREATE ACCOUNT"
      stamp="FREE FOREVER"
      quote={
        <>
          Every document,
          <br />
          <em>on file</em> and on time.
        </>
      }
      aside={
        <div className="auth-aside-panel">
          <p className="auth-aside-label">Included in every vault</p>
          <div className="auth-feature-grid">
            {features.map(({ icon: Icon, title, copy }) => (
              <div className="auth-feature-card" key={title}>
                <span className="auth-feature-icon">
                  <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
                </span>
                <strong>{title}</strong>
                <span className="auth-feature-copy">{copy}</span>
              </div>
            ))}
          </div>
        </div>
      }
    >
      <form onSubmit={submit} noValidate>
        <h1 className="serif">Create your vault.</h1>
        <p className="auth-sub">Free for 30 GB. No card needed.</p>

        {error && (
          <div className="auth-alert" role="alert">
            {error}
          </div>
        )}

        <div className="field-grid two">
          <label className="auth-field">
            <span className="eyebrow">Full name</span>
            <input
              value={form.name}
              onChange={set('name')}
              autoComplete="name"
              placeholder="Your full name"
              required
            />
          </label>
          <label className="auth-field">
            <span className="eyebrow">Mobile (optional)</span>
            <input
              value={form.mobile}
              onChange={set('mobile')}
              autoComplete="tel"
              placeholder="+91 98XXX XXXXX"
            />
          </label>
        </div>

        <label className="auth-field">
          <span className="eyebrow">Email</span>
          <input
            type="email"
            value={form.email}
            onChange={set('email')}
            autoComplete="email"
            placeholder="you@example.com"
            required
          />
        </label>

        <label className="auth-field auth-field-tight">
          <span className="eyebrow">Password</span>
          <span className="password-wrap">
            <input
              type={show ? 'text' : 'password'}
              value={form.password}
              onChange={set('password')}
              autoComplete="new-password"
              placeholder="12+ characters, a number and a symbol"
              required
            />
            <button
              type="button"
              onClick={() => setShow((value) => !value)}
              className="eye-btn"
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </span>
        </label>

        {form.password && (
          <div className="password-strength" aria-live="polite">
            <div className="strength-bars">
              {PASSWORD_RULES.map((rule, index) => (
                <span key={rule.key} className={score > index ? 'on' : ''} />
              ))}
            </div>
            <span className={score >= 5 ? 'strong' : ''}>{strength}</span>
          </div>
        )}
        <ul className="password-inline-rules">
          {PASSWORD_RULES.map((rule) => (
            <li key={rule.key} className={rule.test(form.password) ? 'met' : ''}>
              {rule.test(form.password) ? <Check size={11} /> : <i />} {rule.label}
            </li>
          ))}
        </ul>

        <Captcha key={captchaKey} value={captcha} onChange={setCaptcha} label="Quick check" />

        <button type="button" className="check-row auth-terms" onClick={() => setAgree((value) => !value)}>
          <span className={`checkbox ${agree ? 'checked' : ''}`}>{agree && <Check size={11} />}</span>
          <span>
            I agree to the <strong>Terms</strong> and <strong>Privacy Policy</strong>. My documents are encrypted
            before upload.
          </span>
        </button>

        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
          {busy ? 'Creating vault…' : 'Create vault'} <ArrowRight size={15} />
        </button>

        <p className="auth-switch">
          Already have a vault? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  )
}
