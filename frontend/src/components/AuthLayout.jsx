import { Link } from 'react-router-dom'
import Logo from './Logo'

export default function AuthLayout({ step, stamp, quote, children, aside, back }) {
  return (
    <div className="auth-page">
      <section className="auth-left">
        <div className="auth-logo">
          <Logo />
        </div>

        <div className="auth-form auth-form-wide">
          {back && (
            <Link to={back.to} className="auth-back">
              <span aria-hidden="true">‹</span> {back.label}
            </Link>
          )}
          {children}
        </div>

        <div className="auth-foot">AES-256 at rest · TLS 1.3 · Mumbai region</div>
      </section>

      <section className="auth-right">
        <div className="auth-right-top">
          <span className="auth-step">{step}</span>
          <span className="secured-stamp">{stamp}</span>
        </div>

        {aside && <div className="auth-right-body">{aside}</div>}

        {quote && <h2 className="auth-quote serif">{quote}</h2>}
      </section>
    </div>
  )
}
