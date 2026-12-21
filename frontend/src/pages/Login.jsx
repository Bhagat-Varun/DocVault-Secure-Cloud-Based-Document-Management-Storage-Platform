import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, ShieldCheck, Check, Clock } from 'lucide-react'
import Logo from '../components/Logo'
import Captcha from '../components/Captcha'
import { useUI } from '../ui'
import { authApi, errorCode } from '../lib/authApi'
import { useSession } from '../lib/session'

export default function Login() {
  const navigate = useNavigate()
  const { notify } = useUI()
  const { refresh } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [trust, setTrust] = useState(false)
  const [captcha, setCaptcha] = useState({ captchaId: '', answer: '' })
  const [captchaKey, setCaptchaKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState('credentials')
  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [seconds, setSeconds] = useState(0)
  const [otpError, setOtpError] = useState('')
  const [resendCaptcha, setResendCaptcha] = useState({ captchaId: '', answer: '' })
  const [resendKey, setResendKey] = useState(0)
  const inputs = useRef([])

  useEffect(() => {
    if (step !== 'otp' || seconds <= 0) return undefined
    const timer = window.setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [step, seconds])

  function setDigit(index, raw) {
    const clean = raw.replace(/\D/g, '').slice(-1)
    setDigits((prev) => prev.map((digit, i) => (i === index ? clean : digit)))
    if (clean && index < 5) inputs.current[index + 1]?.focus()
  }

  function onCodeKey(event, index) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) inputs.current[index - 1]?.focus()
  }

  function onCodePaste(event) {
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

  function refreshCaptcha() {
    setCaptcha({ captchaId: '', answer: '' })
    setCaptchaKey((value) => value + 1)
  }

  async function submitCredentials(event) {
    event?.preventDefault()
    setError('')

    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      return
    }
    if (!captcha.captchaId || !captcha.answer) {
      setError('Answer the quick check so we know it is you.')
      return
    }

    setBusy(true)
    try {
      const result = await authApi.login({
        email: email.trim(),
        password,
        captcha_id: captcha.captchaId,
        captcha_answer: captcha.answer,
        trust_device: trust,
      })
      if (result.otp_required) {
        setStep('otp')
        setDigits(['', '', '', '', '', ''])
        setOtpError('')
        setSeconds(result.otp_expires_in)
        window.setTimeout(() => inputs.current[0]?.focus(), 50)
        notify(result.message)
      } else {
        await refresh()
        navigate('/app/dashboard', { replace: true })
      }
    } catch (err) {
      if (errorCode(err) === 'email_unverified') {
        navigate('/verify-email', { state: { email: email.trim() } })
        return
      }
      setError(err.message || 'Could not sign you in.')
      refreshCaptcha()
    } finally {
      setBusy(false)
    }
  }

  async function submitOtp(event) {
    event?.preventDefault()
    setOtpError('')
    const code = digits.join('')
    if (code.length !== 6) {
      setOtpError('Enter the full 6-digit code.')
      return
    }

    setBusy(true)
    try {
      await authApi.verifyOtp({ email: email.trim(), code, purpose: 'login' })
      await refresh()
      navigate('/app/dashboard', { replace: true })
    } catch (err) {
      setOtpError(err.message || 'That code did not work.')
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setOtpError('')
    if (!resendCaptcha.captchaId || !resendCaptcha.answer) {
      setOtpError('Answer the quick check to resend the code.')
      return
    }
    setBusy(true)
    try {
      await authApi.resendOtp({
        email: email.trim(),
        purpose: 'login',
        captcha_id: resendCaptcha.captchaId,
        captcha_answer: resendCaptcha.answer,
      })
      setSeconds(60)
      setDigits(['', '', '', '', '', ''])
      notify('A new code is on its way.')
    } catch (err) {
      setOtpError(err.message || 'Could not resend the code.')
    } finally {
      setBusy(false)
      setResendCaptcha({ captchaId: '', answer: '' })
      setResendKey((value) => value + 1)
    }
  }

  const timer = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  return (
    <div className="auth-page">
      <section className="auth-left">
        <div className="auth-logo">
          <Logo />
        </div>

        <form className="auth-form" onSubmit={submitCredentials}>
          <h1 className="serif">Welcome back.</h1>
          <p className="auth-sub">Sign in to open your vault.</p>

          {error && (
            <div className="auth-alert" role="alert">
              {error}
            </div>
          )}

          <label className="auth-field">
            <span className="eyebrow">Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              disabled={step === 'otp'}
            />
          </label>

          <label className="auth-field">
            <span className="eyebrow">Password</span>
            <span className="password-wrap">
              <input
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                disabled={step === 'otp'}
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

          <Captcha
            key={captchaKey}
            value={captcha}
            onChange={setCaptcha}
            label="Quick check"
          />

          <div className="auth-row">
            <button type="button" className="check-row" onClick={() => setTrust((value) => !value)}>
              <span className={`checkbox ${trust ? 'checked' : ''}`}>{trust && <Check size={11} />}</span>
              Trust this device for 30 days
            </button>
            <Link to="/forgot-password" className="link-accent auth-link">
              Forgot password?
            </Link>
          </div>

          <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
            {busy && step === 'credentials' ? 'Checking…' : 'Continue'} <ArrowRight size={15} />
          </button>

          <p className="auth-switch">
            New to DocVault? <Link to="/signup">Create a vault</Link>
          </p>
        </form>

        <div className="auth-foot">AES-256 at rest · TLS 1.3 · Mumbai region</div>
      </section>

      <section className="auth-right">
        <div className="auth-right-top">
          <span className="auth-step">
            {step === 'otp' ? 'STEP 2 OF 2 · TWO-FACTOR CODE' : 'PASSWORD'}
          </span>
          <span className="secured-stamp">{step === 'otp' ? 'CODE SENT' : 'SECURED'}</span>
        </div>

        <div className="twofactor-card">
          <span className="twofactor-icon">
            <ShieldCheck size={17} />
          </span>
          <h2>{step === 'otp' ? 'Enter the 6-digit code' : 'Sign in securely'}</h2>
          <p>
            {step === 'otp'
              ? `We emailed a code to ${email}. It expires in 60 seconds.`
              : 'If two-factor is enabled on your account, we email a one-time code after your password.'}
          </p>

          {step === 'otp' ? (
            <form onSubmit={submitOtp}>
              {otpError && (
                <div className="auth-alert" role="alert">
                  {otpError}
                </div>
              )}

              <div className="otp-row">
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => (inputs.current[index] = el)}
                    value={digit}
                    inputMode="numeric"
                    maxLength={1}
                    onChange={(event) => setDigit(index, event.target.value)}
                    onKeyDown={(event) => onCodeKey(event, index)}
                    onPaste={onCodePaste}
                    className={digit ? 'active' : ''}
                    aria-label={`Digit ${index + 1}`}
                    disabled={busy}
                  />
                ))}
              </div>

              <div className="otp-progress">
                <span style={{ width: `${Math.max(2, (seconds / 60) * 100)}%` }} />
              </div>

              <div className="otp-meta">
                <span>
                  <Clock size={11} /> {seconds > 0 ? `${timer} left` : 'Code expired'}
                </span>
                <button type="button" onClick={() => setStep('credentials')} disabled={busy}>
                  Change email
                </button>
              </div>

              <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify and sign in'}
              </button>

              {seconds <= 0 && (
                <div className="auth-resend">
                  <Captcha
                    key={resendKey}
                    value={resendCaptcha}
                    onChange={setResendCaptcha}
                    label="Quick check"
                  />
                  <button
                    type="button"
                    className="link-accent"
                    onClick={resend}
                    disabled={busy}
                  >
                    Email me a new code
                  </button>
                </div>
              )}
            </form>
          ) : (
            <ul className="auth-quick-list">
              <li><Check size={12} /> Password is scrypt-hashed, never stored in clear</li>
              <li><Check size={12} /> Email code expires in 60 seconds and works once</li>
              <li><Check size={12} /> Wrong passwords lock the account for 15 minutes</li>
            </ul>
          )}
        </div>

        <h2 className="auth-quote serif">
          Behind two locks,
          <br />
          <em>always.</em>
        </h2>
      </section>
    </div>
  )
}
