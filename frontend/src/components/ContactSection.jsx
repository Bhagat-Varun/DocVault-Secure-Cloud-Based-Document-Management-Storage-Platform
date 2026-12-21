import { useEffect, useState } from 'react'
import { Check, Clock3, Mail, Send, ShieldCheck } from 'lucide-react'
import { contactApi } from '../lib/api'
import { useSession } from '../lib/session'

const TOPICS = [
  { value: 'general', label: 'General question' },
  { value: 'account', label: 'Account and sign-in' },
  { value: 'sharing', label: 'Sharing and security' },
  { value: 'billing', label: 'Plans and billing' },
]

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const EMPTY_FORM = { name: '', email: '', topic: 'general', message: '' }

const EMAIL_HOURLY_LIMIT = 3

function formatWait(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes === 0) return `${seconds}s`
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`
}

function validate(form) {
  const problems = {}
  if (form.name.trim().length < 2) {
    problems.name = 'Enter your name — at least 2 characters.'
  }
  if (!EMAIL_PATTERN.test(form.email.trim())) {
    problems.email = 'Enter a valid email address, like name@company.com.'
  }
  if (form.message.trim().length < 10) {
    problems.message = 'Tell us a little more — at least 10 characters.'
  }
  return problems
}

export default function ContactSection() {
  const { user } = useSession()
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [waitSeconds, setWaitSeconds] = useState(0)

  useEffect(() => {
    if (!user) return
    setForm((current) => ({
      ...current,
      name: current.name || user.display_name || user.name || '',
      email: current.email || user.email || '',
    }))
  }, [user])

  useEffect(() => {
    if (waitSeconds <= 0) return undefined
    const timer = window.setTimeout(() => {
      setWaitSeconds(waitSeconds - 1)
      if (waitSeconds <= 1) setError('')
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [waitSeconds])

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
    setErrors((current) => (current[field] ? { ...current, [field]: '' } : current))
    if (error) setError('')
    // The limit follows the address, so a different email can try again now.
    if (field === 'email') setWaitSeconds(0)
  }

  async function submit(event) {
    event.preventDefault()
    if (waitSeconds > 0) return
    const problems = validate(form)
    setErrors(problems)
    if (Object.keys(problems).length) return

    setSending(true)
    setError('')
    try {
      await contactApi.submit({
        name: form.name.trim(),
        email: form.email.trim(),
        topic: form.topic,
        message: form.message.trim(),
      })
      setSent(true)
    } catch (err) {
      const detail = err?.payload?.detail
      if (detail && typeof detail === 'object' && detail.code === 'contact_rate_limited') {
        setWaitSeconds(Math.max(1, Number(detail.retry_after_seconds) || 3600))
      }
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  function reset() {
    setSent(false)
    setForm(EMPTY_FORM)
    setErrors({})
    setError('')
    setWaitSeconds(0)
  }

  return (
    <section className="contact-band" id="contact">
      <div className="contact-inner">
        <div className="contact-copy" data-reveal>
          <div className="eyebrow">Contact us</div>
          <h2 className="serif">
            Talk to a human,
            <br />
            not a bot.
          </h2>
          <p>
            Questions about a document, a share link or a plan? Send us a note and a
            person from the DocVault team replies to your email — usually the same day.
          </p>
          <ul className="contact-facts">
            <li>
              <Clock3 size={13} /> Replies within one business day
            </li>
            <li>
              <ShieldCheck size={13} /> Your message is stored privately
            </li>
            <li>
              <Mail size={13} /> An email confirms the moment we receive it
            </li>
          </ul>
          <a className="contact-mail" href="mailto:support@docvault.app">
            support@docvault.app
          </a>
        </div>

        <div className="contact-card" data-reveal style={{ '--reveal-delay': '80ms' }}>
          {sent ? (
            <div className="contact-done" role="status">
              <span className="contact-done-icon">
                <Check size={18} />
              </span>
              <h3 className="serif">Message received</h3>
              <p>
                Thanks{form.name ? `, ${form.name.trim().split(/\s+/)[0]}` : ''}. We
                emailed a confirmation to <strong>{form.email}</strong> and a member of
                the team will contact you back within one business day.
              </p>
              <button type="button" className="btn btn-white" onClick={reset}>
                Send another message
              </button>
            </div>
          ) : (
            <form className="contact-form" onSubmit={submit} noValidate>
              <div className="contact-card-head">
                <span className="contact-card-icon">
                  <Mail size={15} />
                </span>
                <div>
                  <strong>Send us a message</strong>
                  <small>We reply by email, so use an address you check often.</small>
                </div>
              </div>

              <div className="contact-grid">
                <label className={`content-field ${errors.name ? 'invalid' : ''}`}>
                  <span>Full name</span>
                  <input
                    value={form.name}
                    onChange={(event) => update('name', event.target.value)}
                    placeholder="Ananya Malhotra"
                    autoComplete="name"
                    maxLength={150}
                  />
                  {errors.name && <small className="contact-field-error">{errors.name}</small>}
                </label>
                <label className={`content-field ${errors.email ? 'invalid' : ''}`}>
                  <span>Email address</span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => update('email', event.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                    inputMode="email"
                    maxLength={190}
                  />
                  {errors.email && <small className="contact-field-error">{errors.email}</small>}
                </label>
              </div>

              <label className="content-field">
                <span>What is this about?</span>
                <select
                  value={form.topic}
                  onChange={(event) => update('topic', event.target.value)}
                >
                  {TOPICS.map((topic) => (
                    <option key={topic.value} value={topic.value}>
                      {topic.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className={`content-field ${errors.message ? 'invalid' : ''}`}>
                <span>Message</span>
                <textarea
                  value={form.message}
                  onChange={(event) => update('message', event.target.value)}
                  placeholder="Tell us what you need help with…"
                  rows={5}
                  maxLength={5000}
                />
                <span className="contact-counter">
                  {errors.message ? (
                    <small className="contact-field-error">{errors.message}</small>
                  ) : (
                    <small>{form.message.length} / 5000</small>
                  )}
                </span>
              </label>

              {waitSeconds > 0 ? (
                <div className="contact-limit" role="alert">
                  <Clock3 size={14} />
                  <div>
                    <strong>Hourly limit reached for this email</strong>
                    <span>
                      {EMAIL_HOURLY_LIMIT} messages per address each hour. You can send
                      another in {formatWait(waitSeconds)}, or use a different email.
                    </span>
                  </div>
                </div>
              ) : (
                error && (
                  <div className="content-alert" role="alert">
                    {error}
                  </div>
                )
              )}

              <div className="contact-actions">
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={sending || waitSeconds > 0}
                >
                  <Send size={13} />{' '}
                  {sending
                    ? 'Sending…'
                    : waitSeconds > 0
                      ? `Try again in ${formatWait(waitSeconds)}`
                      : 'Send message'}
                </button>
                <span>
                  We never share your email · {EMAIL_HOURLY_LIMIT} messages per email each
                  hour.
                </span>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
