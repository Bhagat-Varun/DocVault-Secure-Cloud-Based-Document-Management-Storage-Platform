import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import Logo from '../components/Logo'
import { contentApi } from '../lib/api'

export default function ContentPage() {
  const { slug } = useParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setData(null)
    setError('')
    contentApi
      .getPage(slug)
      .then((payload) => {
        if (active) setData(payload)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
    return () => {
      active = false
    }
  }, [slug])

  const blocks = data?.blocks || {}
  const hero = blocks.hero || {}
  const body = blocks.body || {}
  const paragraphs = Array.isArray(body.paragraphs)
    ? body.paragraphs
    : typeof body.content === 'string'
      ? [body.content]
      : []
  const sections = Array.isArray(body.sections) ? body.sections : []

  return (
    <div className="content-public">
      <header className="content-public-header">
        <Link to="/" aria-label="DocVault home">
          <Logo />
        </Link>
        <Link to="/" className="btn btn-white btn-sm">
          <ArrowLeft size={13} /> Back to home
        </Link>
      </header>

      <main className="content-public-main">
        {error ? (
          <div className="content-public-error">
            <span className="eyebrow">Content unavailable</span>
            <h1 className="serif">This page could not be loaded.</h1>
            <p>{error}</p>
            <Link to="/" className="btn btn-primary">
              Return home
            </Link>
          </div>
        ) : !data ? (
          <div className="content-public-loading">
            <span className="eyebrow">DocVault</span>
            <h1 className="serif">Loading page…</h1>
          </div>
        ) : (
          <>
            <span className="eyebrow">DocVault · {data.page.slug}</span>
            <h1 className="serif">{hero.title || data.page.title}</h1>
            {hero.description && <p className="content-public-lede">{hero.description}</p>}

            <div className="content-public-body">
              {paragraphs.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
              {sections.map((section, index) => (
                <section key={index}>
                  <h2 className="serif">{section.title}</h2>
                  {section.description && <p>{section.description}</p>}
                </section>
              ))}
              {paragraphs.length === 0 && sections.length === 0 && (
                <p className="muted">
                  This page has no content yet. Add a <code>body</code> section from the
                  admin content console.
                </p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  )
}
