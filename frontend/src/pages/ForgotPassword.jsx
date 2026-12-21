import { useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, ArrowRight, Mail, ShieldCheck, Check, Clock } from 'lucide-react'
import AuthLayout from '../components/AuthLayout'
import Captcha from '../components/Captcha'
import { authApi } from '../lib/authApi'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [captcha, setCaptcha] = useState({ captchaId: '', answer: '' })
  const [captchaKey, setCaptchaKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState('')

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!email.trim()) {
      setError('Enter the email you signed up with.')
      return
    }
    if (!captcha.captchaId || !captcha.answer) {
      setError('Answer the quick check so we know it is you.')
      return
    }

    setBusy(true)
    try {
      await authApi.forgotPassword({
        email: email.trim(),
        captcha_id: captcha.captchaId,
        captcha_answer: captcha.answer,
      })
      setSentTo(email.trim())
    } catch (err) {
      setError(err.message || 'We could not send the link. Try again.')
      setCaptcha({ captchaId: '', answer: '' })
      setCaptchaKey((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      step="ACCOUNT RECOVERY · EMAIL LINK"
      stamp={sentTo ? 'LINK SENT' : 'SECURED'}
      back={{ to: '/login', label: 'Back to sign in' }}
      quote={
        <>
          Locked out for a minute,
          <br />
          <em>never</em> for good.
        </>
      }
      aside={
        <div className="reset-card">
          <span className="twofactor-icon"><ShieldCheck size={17} /></span>
          <h3 className="serif">How recovery works</h3>
          <p className="reset-card-sub">Three steps, each one guarded.</p>

          <div className="recovery-steps">
            <div className="recovery-step">
              <span className="recovery-step-icon"><Mail size={14} /></span>
              <div>
                <strong>We email a single-use link</strong>
                <span>The link is unique, hashed at rest and works once.</span>
              </div>
            </div>
            <div className="recovery-step">
              <span className="recovery-step-icon"><Clock size={14} /></span>
              <div>
                <strong>It expires in 30 minutes</strong>
                <span>Unused links stop working automatically.</span>
              </div>
            </div>
            <div className="recovery-step">
              <span className="recovery-step-icon"><KeyRound size={14} /></span>
              <div>
                <strong>Every other session is signed out</strong>
                <span>Changing the password revokes all device sessions.</span>
              </div>
            </div>
          </div>

          <p className="reset-note"><ShieldCheck size={13} /> Only verified accounts can reset a password.</p>
        </div>
      }
    >
      <span className="auth-icon"><KeyRound size={18} strokeWidth={1.6} /></span>
      <h1 className="serif">Forgot your password?</h1>
      <p className="auth-sub">
        Enter the verified email you signed up with. We’ll send a link to choose a new password.
      </p>

      {error && (
        <div className="auth-alert" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={submit} noValidate>
        <label className="auth-field auth-field-icon">
          <span className="eyebrow">Email</span>
          <span className="input-icon-wrap">
            <Mail size={15} strokeWidth={1.7} />
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
            />
          </span>
        </label>

        <Captcha key={captchaKey} value={captcha} onChange={setCaptcha} label="Quick check" />

        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send reset link'} <ArrowRight size={15} />
        </button>

        {sentTo && (
          <div className="auth-success">
            <Check size={14} />
            <div>
              <strong>Link sent</strong>
              <p>
                If an account exists for <strong>{sentTo}</strong>, the link arrives within a minute. It works once
                and expires in 30 minutes.
              </p>
            </div>
          </div>
        )}

        <p className="auth-switch">
          Remembered it? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  )
}
