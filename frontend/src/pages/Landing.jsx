import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FolderOpen,
  LogOut,
  Menu,
  ScanText,
  Share2,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react'
import Logo from '../components/Logo'
import ContactSection from '../components/ContactSection'
import { contentApi } from '../lib/api'
import { getContentIcon } from '../lib/icons'
import { firstName, initials, useSession } from '../lib/session'
import { fallbackLanding } from '../content/fallback'

const stepIcons = [UploadCloud, ScanText, FolderOpen, Share2]

function renderRichText(value = '') {
  return String(value)
    .split(/(\*[^*]+\*)/g)
    .filter(Boolean)
    .map((part, index) =>
      part.startsWith('*') && part.endsWith('*') ? (
        <em key={index}>{part.slice(1, -1)}</em>
      ) : (
        <span key={index}>{part}</span>
      ),
    )
}

function renderLines(value = '') {
  return String(value)
    .split('\n')
    .map((line, index) => (
      <Fragment key={index}>
        {index > 0 && <br />}
        {line}
      </Fragment>
    ))
}

function formatMoney(value, symbol = '₹') {
  return `${symbol}${Number(value).toLocaleString('en-IN')}`
}

function ActionLink({ to, className, children }) {
  const url = to || '/'
  if (url.startsWith('/')) {
    return (
      <Link to={url} className={className}>
        {children}
      </Link>
    )
  }
  return (
    <a href={url} className={className}>
      {children}
    </a>
  )
}

function SmartLink({ item, className, onClick }) {
  const url = item.url || '/'
  const target = item.open_in_new_tab ? '_blank' : undefined
  const rel = item.open_in_new_tab ? 'noreferrer' : undefined
  const isInternal = url.startsWith('/') && !url.startsWith('/#')

  if (isInternal) {
    return (
      <Link to={url} className={className} target={target} rel={rel} onClick={onClick}>
        {item.label}
      </Link>
    )
  }
  return (
    <a href={url} className={className} target={target} rel={rel} onClick={onClick}>
      {item.label}
    </a>
  )
}

function normalizeCategories(value) {
  const list =
    Array.isArray(value) && value.length
      ? value
      : fallbackLanding.blocks.document_categories
  return list.map((item) => {
    if (typeof item === 'string') {
      return { name: item, icon: 'FileText', copy: '', count: null, url: '/app/documents' }
    }
    return {
      name: item.name,
      icon: item.icon || 'FileText',
      copy: item.copy || '',
      count: item.count ?? null,
      url: item.url || '/app/documents',
    }
  })
}

function formatPlanPrice(plan, pricing) {
  if (Number(plan.monthly_price) > 0) {
    return formatMoney(plan.monthly_price, pricing.currency_symbol)
  }
  if ((plan.cta_label || '').toLowerCase().includes('contact')) {
    return pricing.custom_label || 'Custom'
  }
  return pricing.free_label || 'Free'
}

function withContactLink(items) {
  const hasContact = items.some((item) => String(item.url || '').includes('contact'))
  return hasContact
    ? items
    : [...items, { id: 'contact', label: 'Contact', url: '/#contact' }]
}

export default function Landing() {
  const [content, setContent] = useState(null)
  const [openFaq, setOpenFaq] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [stuck, setStuck] = useState(false)
  const progressRef = useRef(null)
  const { user, signOut } = useSession()

  useEffect(() => {
    let active = true
    contentApi
      .getLanding()
      .then((data) => {
        if (active) setContent(data)
      })
      .catch(() => {
        // The seeded fallback keeps the public page usable while the API starts.
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!content?.page) return
    document.title = content.page.meta_title || content.page.title || 'DocVault'
  }, [content])

  useEffect(() => {
    let frame = 0

    function measure() {
      frame = 0
      const scrollable = document.documentElement.scrollHeight - window.innerHeight
      const progress = scrollable > 0 ? Math.min(1, window.scrollY / scrollable) : 0
      if (progressRef.current) {
        progressRef.current.style.setProperty(
          '--scroll-progress',
          `${(progress * 100).toFixed(2)}%`,
        )
      }
      setStuck(window.scrollY > 8)
    }

    function onScroll() {
      if (frame === 0) frame = window.requestAnimationFrame(measure)
    }

    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return undefined

    function onKeyDown(event) {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    const wide = window.matchMedia('(min-width: 1081px)')
    function onWidthChange(event) {
      if (event.matches) setMenuOpen(false)
    }

    window.addEventListener('keydown', onKeyDown)
    wide.addEventListener('change', onWidthChange)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      wide.removeEventListener('change', onWidthChange)
    }
  }, [menuOpen])

  useEffect(() => {
    const items = document.querySelectorAll('[data-reveal]')
    if (!('IntersectionObserver' in window)) {
      items.forEach((item) => item.classList.add('revealed'))
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('revealed')
            observer.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px' },
    )

    items.forEach((item) => observer.observe(item))
    return () => observer.disconnect()
  }, [content])

  const loaded = content !== null
  const source = content || fallbackLanding
  const blocks = source.blocks || {}
  const fallbackBlocks = fallbackLanding.blocks
  const brand = blocks.brand || fallbackBlocks.brand
  const header = blocks.header || fallbackBlocks.header
  const hero = blocks.hero || fallbackBlocks.hero
  const heroVisual = blocks.hero_visual || fallbackBlocks.hero_visual
  const passport = heroVisual.passport || {}
  const extracted = heroVisual.extracted || {}
  const ExtractedIcon = getContentIcon(extracted.icon, Sparkles)
  const stepsHeader = blocks.steps_header || fallbackBlocks.steps_header
  const categoriesHeader = blocks.categories_header || fallbackBlocks.categories_header
  const featuresHeader = blocks.features_header || fallbackBlocks.features_header
  const securityHeader = blocks.security_header || fallbackBlocks.security_header
  const access = blocks.security_access || fallbackBlocks.security_access
  const AccessIcon = getContentIcon(access.icon)
  const roadmap = blocks.roadmap || fallbackBlocks.roadmap
  const trusted = blocks.trusted || fallbackBlocks.trusted
  const pricing = blocks.pricing || fallbackBlocks.pricing
  const faqHeader = blocks.faq_header || fallbackBlocks.faq_header
  const closing = blocks.closing || fallbackBlocks.closing
  const footer = blocks.footer || fallbackBlocks.footer
  const steps =
    Array.isArray(blocks.steps) && blocks.steps.length
      ? blocks.steps
      : fallbackBlocks.steps
  const proofPoints =
    Array.isArray(blocks.proof_points) && blocks.proof_points.length
      ? blocks.proof_points
      : fallbackBlocks.proof_points
  const securityPoints =
    Array.isArray(blocks.security) && blocks.security.length
      ? blocks.security
      : fallbackBlocks.security
  const categories = normalizeCategories(blocks.document_categories)
  const features = loaded ? content.features || [] : fallbackLanding.features
  const faqs = loaded ? content.faqs || [] : fallbackLanding.faqs
  const plans = loaded ? content.plans || [] : fallbackLanding.plans
  const headerNav = withContactLink(
    loaded ? content.navigation?.header || [] : fallbackLanding.navigation.header,
  )
  const footerNav = withContactLink(
    loaded ? content.navigation?.footer || [] : fallbackLanding.navigation.footer,
  )

  return (
    <div className="landing">
      <div className="scroll-progress" aria-hidden="true" ref={progressRef}>
        <span />
      </div>

      <header className={`site-header ${stuck ? 'is-stuck' : ''}`}>
        <div className="site-header-inner">
          <Link to="/" aria-label={`${brand.name || 'DocVault'} home`}>
            <Logo name={brand.name} />
          </Link>
          <nav className="site-nav" aria-label="Primary">
            {headerNav.map((item) => (
              <SmartLink key={item.id || item.label} item={item} />
            ))}
          </nav>
          <div className="site-actions">
            {user ? (
              <>
                <Link to="/app/dashboard" className="site-user">
                  <span className="site-avatar">{initials(user)}</span>
                  <span>{firstName(user)}</span>
                </Link>
                <button
                  type="button"
                  className="site-logout"
                  onClick={() => signOut()}
                >
                  <LogOut size={13} /> Log out
                </button>
              </>
            ) : (
              <>
                <Link to={header.signin_url || '/login'} className="signin">
                  {header.signin_label || 'Sign in'}
                </Link>
                <ActionLink
                  to={header.cta_url || '/signup'}
                  className="btn btn-primary header-cta"
                >
                  {header.cta_label || 'Start your vault'}
                </ActionLink>
              </>
            )}
            <button
              type="button"
              className="menu-toggle"
              aria-expanded={menuOpen}
              aria-controls="site-mobile-nav"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav className="site-mobile-nav" id="site-mobile-nav" aria-label="Site">
            {headerNav.map((item) => (
              <SmartLink
                key={item.id || item.label}
                item={item}
                className="site-mobile-nav-link"
                onClick={() => setMenuOpen(false)}
              />
            ))}
            {!user && (
              <div className="site-mobile-nav-actions">
                <Link
                  to={header.signin_url || '/login'}
                  className="btn btn-white"
                  onClick={() => setMenuOpen(false)}
                >
                  {header.signin_label || 'Sign in'}
                </Link>
                <ActionLink
                  to={header.cta_url || '/signup'}
                  className="btn btn-primary"
                >
                  {header.cta_label || 'Start your vault'}
                </ActionLink>
              </div>
            )}
          </nav>
        )}
      </header>

      <section className="hero" id="product">
        <div className="hero-copy">
          <div className="eyebrow hero-eyebrow">{hero.eyebrow}</div>
          <h1 className="serif">{renderRichText(hero.title)}</h1>
          <p className="hero-lede">{hero.description}</p>
          <div className="hero-actions">
            {user ? (
              <Link to="/app/dashboard" className="btn btn-primary hero-btn">
                Go to dashboard <ArrowRight size={14} />
              </Link>
            ) : (
              <ActionLink
                to={hero.primary_cta_url || '/signup'}
                className="btn btn-primary hero-btn"
              >
                {hero.primary_cta || 'Start your vault'} <ArrowRight size={14} />
              </ActionLink>
            )}
            <ActionLink to={hero.secondary_cta_url || '#how'} className="btn btn-white hero-btn">
              {hero.secondary_cta || 'See how it works'}
            </ActionLink>
          </div>
          <div className="hero-trust">{hero.trust}</div>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="passport-doc">
            <div className="passport-topline">{passport.topline}</div>
            <div className="passport-title serif">{passport.title}</div>
            <div className="passport-rule" />
            <div className="passport-body">
              <div className="passport-photo" />
              <div className="passport-fields">
                {(passport.fields || []).map((field) => (
                  <Fragment key={field.label}>
                    <span className="mini-label">{field.label}</span>
                    <span className="mini-value">{field.value}</span>
                  </Fragment>
                ))}
              </div>
            </div>

            {(passport.highlights || []).map((item, index) => {
              const classes = ['outline-name', 'outline-number', 'outline-expiry']
              return (
                <span
                  className={`field-outline ${classes[index % classes.length]}`}
                  key={`${item.value}-${index}`}
                >
                  <span className="field-chip">{item.value}</span>
                </span>
              )
            })}
            <span className="verified-stamp">{passport.stamp}</span>
          </div>

          <div className="extracted-card">
            <div className="extracted-head">
              <span className="spark-badge">
                <ExtractedIcon size={12} />
              </span>
              <span>{extracted.title}</span>
            </div>
            {(extracted.rows || []).map((row) => (
              <div className="extracted-row" key={row.label}>
                <div>
                  <span className="mini-label">{row.label}</span>
                  <strong>{row.value}</strong>
                </div>
                <span className="confidence">{row.confidence}</span>
              </div>
            ))}
            <button className="btn btn-primary extracted-cta" tabIndex={-1}>
              <Check size={13} /> {extracted.cta}
            </button>
            <span className="extracted-note">
              {extracted.note || 'Preview only — OCR is coming soon'}
            </span>
          </div>
        </div>
      </section>

      <section className="proof-strip" data-reveal>
        {proofPoints.map((point, index) => (
          <div className="proof-item" key={`${point.value}-${index}`}>
            <strong>{point.value}</strong>
            <span>{point.label}</span>
          </div>
        ))}
      </section>

      <section className="how" id="how">
        <div className="eyebrow" data-reveal>
          {stepsHeader.eyebrow}
        </div>
        <h2 className="serif section-heading" data-reveal>
          {renderLines(stepsHeader.title)}
        </h2>
        <div className="steps-grid">
          {steps.map((step, index) => {
            const Icon = getContentIcon(step.icon, stepIcons[index % stepIcons.length])
            return (
              <div
                className="step"
                key={step.title || index}
                data-reveal
                style={{ '--reveal-delay': `${index * 70}ms` }}
              >
                <div className="step-number serif">
                  {step.number || String(index + 1).padStart(2, '0')}
                </div>
                <span className="step-icon">
                  <Icon size={15} strokeWidth={1.7} />
                </span>
                {step.badge && (
                  <span className="step-badge">
                    <Clock3 size={10} /> {step.badge}
                  </span>
                )}
                <h3>{step.title}</h3>
                <p>{step.description || step.copy}</p>
              </div>
            )
          })}
        </div>
      </section>

      <section className="categories-band" id="categories">
        <div className="categories-head" data-reveal>
          <div>
            <div className="eyebrow">{categoriesHeader.eyebrow}</div>
            <h2 className="serif section-heading">
              {renderLines(categoriesHeader.title)}
            </h2>
          </div>
          <p className="categories-lede">{categoriesHeader.description}</p>
        </div>

        <div className="categories-grid">
          {categories.map(({ name, count, icon, copy, url }, index) => {
            const Icon = getContentIcon(icon)
            return (
              <Link
                to={url}
                className="category-card"
                key={name}
                data-reveal
                style={{ '--reveal-delay': `${index * 60}ms` }}
              >
                <span className="category-icon">
                  <Icon size={16} strokeWidth={1.6} />
                </span>
                {count !== null && (
                  <span className="category-count">
                    {count} {categoriesHeader.count_suffix}
                  </span>
                )}
                <strong>{name}</strong>
                <span className="category-copy">{copy}</span>
                <span className="category-link">
                  {categoriesHeader.link_label} <ArrowRight size={12} />
                </span>
              </Link>
            )
          })}
        </div>
      </section>

      {features.length > 0 && (
        <section className="features" id="features">
          <div className="eyebrow" data-reveal>
            {featuresHeader.eyebrow}
          </div>
          <h2 className="serif section-heading" data-reveal>
            {renderLines(featuresHeader.title)}
          </h2>

          <div className="bento">
            {features.map((feature, index) => {
              const Icon = getContentIcon(feature.icon)
              return (
                <article
                  className={`feature-card content-feature ${index === 0 ? 'content-feature-wide' : ''}`}
                  key={feature.id || feature.title}
                  data-reveal
                  style={{ '--reveal-delay': `${index * 60}ms` }}
                >
                  <span className="content-feature-icon">
                    <Icon size={17} strokeWidth={1.7} />
                  </span>
                  <div className="eyebrow">{feature.eyebrow}</div>
                  <h3 className="serif">{feature.title}</h3>
                  <p>{feature.description}</p>
                </article>
              )
            })}
          </div>
        </section>
      )}

      {roadmap && (
        <section className="roadmap" id="roadmap">
          <div className="roadmap-head" data-reveal>
            <div>
              <div className="eyebrow">{roadmap.eyebrow}</div>
              <h2 className="serif section-heading">{renderLines(roadmap.title)}</h2>
            </div>
            <p className="roadmap-lede">{roadmap.description}</p>
          </div>

          <div className="roadmap-grid">
            <div className="roadmap-panel live" data-reveal>
              <div className="roadmap-panel-head">
                <span className="roadmap-state live">
                  <CheckCircle2 size={13} /> {roadmap.live_label}
                </span>
                <span className="roadmap-state-note">{roadmap.live_note}</span>
              </div>
              <ul className="roadmap-list">
                {(roadmap.available || []).map((item) => (
                  <li key={item.title}>
                    <span className="roadmap-dot" aria-hidden="true">
                      <Check size={11} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <span className="roadmap-copy">{item.description}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="roadmap-panel soon"
              data-reveal
              style={{ '--reveal-delay': '90ms' }}
            >
              <div className="roadmap-panel-head">
                <span className="roadmap-state soon">
                  <Clock3 size={13} /> {roadmap.soon_label}
                </span>
                <span className="roadmap-state-note">{roadmap.soon_note}</span>
              </div>
              <ul className="roadmap-list">
                {(roadmap.upcoming || []).map((item) => {
                  const Icon = getContentIcon(item.icon, Sparkles)
                  return (
                    <li key={item.title}>
                      <span className="roadmap-item-icon" aria-hidden="true">
                        <Icon size={14} strokeWidth={1.6} />
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <span className="roadmap-copy">{item.description}</span>
                        {item.status && (
                          <span className="pill amber roadmap-status">{item.status}</span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </section>
      )}

      <section className="security-band" id="security">
        <div className="security-inner">
          <div className="security-copy" data-reveal>
            <div className="eyebrow security-eyebrow">{securityHeader.eyebrow}</div>
            <h2 className="serif">{securityHeader.title}</h2>
            <p>{securityHeader.description}</p>
            <ul className="security-list">
              {securityPoints.map((point, index) => (
                <li key={point.title || index}>
                  <Check size={13} />
                  <span>
                    <strong>{point.title || point}</strong>
                    {point.description ? ` — ${point.description}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="access-card" data-reveal style={{ '--reveal-delay': '90ms' }}>
            <div className="access-head">
              <span className="access-lock">
                <AccessIcon size={15} />
              </span>
              <div>
                <strong>{access.document_title}</strong>
                <span>{access.shared_with}</span>
              </div>
              <span className="pill dark">{access.badge}</span>
            </div>
            <div className="access-code">{access.code}</div>
            <div className="access-meta">
              <span>{access.expires}</span>
              <span>{access.views}</span>
            </div>
            <div className="progress access-progress">
              <span style={{ width: `${Number(access.progress) || 0}%` }} />
            </div>
            <div className="access-controls">
              {(access.controls || []).map((control) => {
                const ControlIcon = getContentIcon(control.icon)
                return (
                  <div key={control.label}>
                    <ControlIcon size={13} /> {control.label} <span>{control.value}</span>
                  </div>
                )
              })}
            </div>
            <button className="btn btn-primary access-btn" type="button">
              {access.revoke_label}
            </button>
          </div>
        </div>
      </section>

      <section className="trusted">
        <div className="trusted-head" data-reveal>
          <div>
            <div className="eyebrow">{trusted.eyebrow}</div>
            <h2 className="serif section-heading">{renderLines(trusted.title)}</h2>
          </div>
          <p>{trusted.description}</p>
        </div>

        <div className="trusted-grid">
          {(trusted.cards || []).map((card, index) => {
            const Icon = getContentIcon(card.icon)
            return (
              <article
                className="trusted-card"
                key={card.title || index}
                data-reveal
                style={index > 0 ? { '--reveal-delay': '90ms' } : undefined}
              >
                <span className="trusted-icon">
                  <Icon size={16} strokeWidth={1.6} />
                </span>
                <h3 className="serif">{card.title}</h3>
                <p>{card.description}</p>
                <ul>
                  {(card.points || []).map((point) => (
                    <li key={point}>
                      <Check size={12} /> {point}
                    </li>
                  ))}
                </ul>
              </article>
            )
          })}
        </div>
      </section>

      {plans.length > 0 && (
        <section className="pricing-band" id="pricing">
          <div className="pricing-head" data-reveal>
            <div>
              <div className="eyebrow">{pricing.eyebrow}</div>
              <h2 className="serif section-heading">{renderLines(pricing.title)}</h2>
            </div>
            <p>{pricing.description}</p>
          </div>

          <div className="pricing-grid">
            {plans.map((plan, index) => (
              <article
                className={`pricing-card ${plan.is_featured ? 'featured' : ''}`}
                key={plan.id || plan.plan_key}
                data-reveal
                style={{ '--reveal-delay': `${index * 70}ms` }}
              >
                <div className="pricing-top">
                  <strong className="serif">{plan.name}</strong>
                  {plan.badge && <span className="pill dark">{plan.badge}</span>}
                </div>
                <p className="pricing-copy">{plan.description}</p>
                <div className="pricing-price">
                  <span className="serif">{formatPlanPrice(plan, pricing)}</span>
                  {Number(plan.monthly_price) > 0 && (
                    <small>{pricing.monthly_suffix}</small>
                  )}
                </div>
                {Number(plan.yearly_price) > 0 ? (
                  <span className="pricing-yearly">
                    {formatMoney(plan.yearly_price, pricing.currency_symbol)}{' '}
                    {pricing.yearly_suffix}
                  </span>
                ) : (
                  <span className="pricing-yearly">{pricing.no_card_note}</span>
                )}
                <ul className="pricing-features">
                  {(plan.features || []).map((feature) => (
                    <li key={feature}>
                      <Check size={12} /> {feature}
                    </li>
                  ))}
                </ul>
                <ActionLink
                  to={plan.cta_url || '/signup'}
                  className={`btn ${plan.is_featured ? 'btn-primary' : 'btn-white'} pricing-cta`}
                >
                  {plan.cta_label || 'Get started'}
                </ActionLink>
              </article>
            ))}
          </div>
        </section>
      )}

      {faqs.length > 0 && (
        <section className="faq" id="faq">
          <div className="faq-head" data-reveal>
            <div className="eyebrow">{faqHeader.eyebrow}</div>
            <h2 className="serif section-heading">{renderLines(faqHeader.title)}</h2>
          </div>

          <div className="faq-list" data-reveal>
            {faqs.map((item, index) => {
              const open = openFaq === index
              return (
                <div className={`faq-item ${open ? 'open' : ''}`} key={item.id || item.question}>
                  <button
                    className="faq-question"
                    onClick={() => setOpenFaq(open ? -1 : index)}
                    aria-expanded={open}
                  >
                    <span>{item.question}</span>
                    <ChevronDown size={15} className="faq-chevron" />
                  </button>
                  <div className="faq-answer">
                    <div>
                      <p>{item.answer}</p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <ContactSection />

      <section className="closing-cta" data-reveal>
        <div className="eyebrow">{closing.eyebrow}</div>
        <h2 className="serif">{renderRichText(closing.title)}</h2>
        <div className="closing-actions">
          {user ? (
            <Link to="/app/dashboard" className="btn btn-primary hero-btn">
              Go to dashboard <ArrowRight size={14} />
            </Link>
          ) : (
            <>
              <ActionLink
                to={closing.primary_cta_url || '/signup'}
                className="btn btn-primary hero-btn"
              >
                {closing.primary_cta || closing.cta || 'Start your vault'}{' '}
                <ArrowRight size={14} />
              </ActionLink>
              <ActionLink
                to={closing.secondary_cta_url || '/login'}
                className="btn btn-white hero-btn"
              >
                {closing.secondary_cta || 'Sign in'}
              </ActionLink>
            </>
          )}
        </div>
        <span className="closing-note">{closing.description}</span>
      </section>

      <footer className="site-footer" id="docs">
        <Link to="/" className="footer-brand">
          <Logo name={brand.name} size="sm" />
        </Link>
        <span className="footer-copy">{footer.copyright}</span>
        <div className="footer-links">
          {footerNav.map((item) => (
            <SmartLink key={item.id || item.label} item={item} />
          ))}
        </div>
      </footer>
    </div>
  )
}
