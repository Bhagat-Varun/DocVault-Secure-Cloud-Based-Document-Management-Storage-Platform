import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, ShieldQuestion } from 'lucide-react'
import { authApi } from '../lib/authApi'

/**
 * Small arithmetic captcha. The answer is verified server-side against a
 * single-use, short-lived challenge; only the challenge hash is stored.
 *
 * `value` is `{ captchaId, answer }` owned by the parent so the parent can send
 * it with the form. `refreshKey` remounts the challenge after a failed submit.
 */
export default function Captcha({ value, onChange, label = 'Quick check', refreshKey = 0 }) {
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const challenge = await authApi.getCaptcha()
      setQuestion(challenge.question)
      onChange({ captchaId: challenge.captcha_id, answer: '' })
    } catch (err) {
      setError(err.message || 'Could not load the check.')
      setQuestion('')
    } finally {
      setLoading(false)
    }
    // onChange is a stable setter passed from the parent form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  return (
    <div className={`captcha ${error ? 'has-error' : ''}`}>
      <div className="captcha-head">
        <span className="captcha-label">
          <ShieldQuestion size={13} strokeWidth={1.8} /> {label}
        </span>
        <span className="captcha-question" aria-live="polite">
          {loading ? '…' : question ? `${question} =` : '—'}
        </span>
        <button
          type="button"
          className="captcha-refresh"
          onClick={load}
          disabled={loading}
          aria-label="Get a new check"
          title="New question"
        >
          <RefreshCw size={12} strokeWidth={2} />
        </button>
      </div>
      <input
        type="text"
        inputMode="numeric"
        className="captcha-input"
        value={value?.answer || ''}
        onChange={(event) =>
          onChange({ captchaId: value?.captchaId, answer: event.target.value.replace(/[^\d-]/g, '') })
        }
        placeholder="Answer"
        aria-label="Captcha answer"
        autoComplete="off"
        maxLength={4}
      />
      {error && <span className="captcha-error">{error}</span>}
    </div>
  )
}
