import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Mail, Clock, Info } from 'lucide-react'
import AuthLayout from '../components/AuthLayout'
import Captcha from '../components/Captcha'
import { useUI } from '../ui'
import { authApi } from '../lib/authApi'
import { useSession } from '../lib/session'

export default function VerifyEmail() {
  const navigate = useNavigate()
  const location = useLocation()
  const { notify } = useUI()
  const { refresh } = useSession()
  const email = location.state?.email || ''
  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [seconds, setSeconds] = useState(60)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [captcha, setCaptcha] = useState({ captchaId: '', answer: '' })
  const [captchaKey, setCaptchaKey] = useState(0)
  const inputs = useRef([])

  useEffect(() => {
    if (!email) navigate('/signup', { replace: true })
  }, [email, navigate])

  useEffect(() => {
    if (seconds <= 0) return undefined
    const timer = window.setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [seconds])

  const timer = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  function setDigit(index, raw) {
    const clean = raw.replace(/\D/g, '').slice(-1)
    setDigits((prev) => prev.map((digit, i) => (i === index ? clean : digit)))
    if (clean && index < 5) inputs.current[index + 1]?.focus()
  }

  function onKey(event, index) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) inputs.current[index - 1]?.focus()
  }

  function onPasteCode(event) {
    const text = event.clipboardData?.getData('text') || ''
    const cleaned = text.replace(/\D/g, '').slice(0, 6)
    if (!cleaned) return
    event.preventDefault()
    setDigits((prev) => {
      const next = [...prev]
      for (let i = 0; i < 6; i++) next[i] = cleaned[i] || ''
      return next
    })
    const focusIndex = Math.min(cleaned.length, 5)
    window.setTimeout(() => inputs.current[focusIndex]?.focus(), 0)
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    const code = digits.join('')
    if (code.length !== 6) {
      setError('Enter the full 6-digit code.')
      return
    }

    setBusy(true)
    try {
      await authApi.verifyOtp({ email, code, purpose: 'signup' })
      await refresh()
      notify('Email verified. Welcome to DocVault.')
      navigate('/onboarding', { replace: true })
    } catch (err) {
      setError(err.message || 'That code did not work.')
      setDigits(['', '', '', '', '', ''])
      inputs.current[0]?.focus()
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setError('')
    if (!captcha.captchaId || !captcha.answer) {
      setError('Answer the quick check to resend the code.')
      return
    }

    setBusy(true)
    try {
      await authApi.resendOtp({
        email,
        purpose: 'signup',
        captcha_id: captcha.captchaId,
        captcha_answer: captcha.answer,
      })
      setSeconds(60)
      setDigits(['', '', '', '', '', ''])
      notify('A new code is on its way.')
    } catch (err) {
      setError(err.message || 'Could not resend the code.')
    } finally {
      setBusy(false)
      setCaptcha({ captchaId: '', answer: '' })
      setCaptchaKey((value) => value + 1)
    }
  }

  return (
    <AuthLayout
      step="STEP 2 OF 3 · VERIFY EMAIL"
      stamp={seconds > 0 ? 'CODE SENT' : 'CODE EXPIRED'}
      back={{ to: '/signup', label: 'Back to sign up' }}
      quote={
        <>
          Verified in <em>seconds</em>,
          <br />
          protected for years.
        </>
      }
      aside={
        <article className="email-preview">
          <div className="email-preview-head">
            <span className="email-preview-logo"><span /></span>
            <div>
              <strong>DocVault</strong>
              <span>no-reply@docvault.app · just now</span>
            </div>
          </div>
          <div className="email-preview-body">
            <span className="eyebrow">VERIFY YOUR EMAIL</span>
            <h3 className="serif">Your verification code</h3>
            <p>
              Use this code to finish creating your vault. It expires in 60 seconds. If you didn’t sign up,
              ignore this email.
            </p>
            <div className="email-code">••• •••</div>
            <small>Never share this code. DocVault will never ask for it by phone or chat.</small>
          </div>
        </article>
      }
    >
      <span className="auth-icon"><Mail size={18} strokeWidth={1.6} /></span>
      <h1 className="serif">Check your email.</h1>
      <p className="auth-sub">
        We sent a 6-digit code to <strong>{email}</strong>. Enter it to verify your account.
      </p>

      <form onSubmit={submit} noValidate>
        {error && (
          <div className="auth-alert" role="alert">
            {error}
          </div>
        )}

        <div className="otp-light">
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(el) => (inputs.current[index] = el)}
              value={digit}
              inputMode="numeric"
              maxLength={1}
              onChange={(event) => setDigit(index, event.target.value)}
              onKeyDown={(event) => onKey(event, index)}
              onPaste={onPasteCode}
              className={digit ? 'active' : ''}
              aria-label={`Digit ${index + 1}`}
              disabled={busy}
            />
          ))}
        </div>

        <div className="otp-light-meta">
          <Clock size={12} />{' '}
          {seconds > 0 ? (
            <>Code expires in <strong>{timer}</strong></>
          ) : (
            <>That code expired — request a new one.</>
          )}
        </div>
        <div className="otp-light-progress">
          <span style={{ width: `${Math.max(2, (seconds / 60) * 100)}%` }} />
        </div>

        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
          {busy ? 'Verifying…' : 'Verify and continue'}
        </button>

        <div className="auth-resend-block">
          <span className="eyebrow">RESEND CODE</span>
          <Captcha key={captchaKey} value={captcha} onChange={setCaptcha} label="Quick check" />
          <button type="button" className="btn btn-ghost" onClick={resend} disabled={busy}>
            Email me a new code
          </button>
        </div>

        <div className="auth-inline-row">
          <span>
            Wrong address? <Link to="/signup" className="link-accent">Change email</Link>
          </span>
        </div>

        <div className="auth-note">
          <Info size={14} strokeWidth={1.7} />
          <span>
            <strong>Still nothing?</strong> Check spam. Codes work once, only for this sign-up, and expire after
            60 seconds — request a new one above if yours did.
          </span>
        </div>
      </form>
    </AuthLayout>
  )
}
