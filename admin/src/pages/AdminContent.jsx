import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  Check,
  Code2,
  FileText,
  KeyRound,
  Layers,
  ListChecks,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import AdminLayout from '../components/AdminLayout'
import { adminApi } from '../lib/api'
import { contentIconNames, getContentIcon } from '../lib/icons'
import { useUI } from '../ui'

const PUBLIC_APP_URL = (import.meta.env.VITE_PUBLIC_APP_URL || 'http://localhost:8080').replace(/\/$/, '')

const TABS = [
  { id: 'pages', label: 'Pages & sections', icon: FileText },
  { id: 'features', label: 'Features', icon: Layers },
  { id: 'faqs', label: 'FAQs', icon: ListChecks },
  { id: 'plans', label: 'Pricing cards', icon: Code2 },
  { id: 'navigation', label: 'Navigation', icon: KeyRound },
]

const EMPTY = {
  features: {
    icon: 'Sparkles',
    eyebrow: '',
    title: '',
    description: '',
    sort_order: 0,
    is_active: true,
  },
  faqs: { question: '', answer: '', sort_order: 0, is_active: true },
  plans: {
    plan_key: '',
    name: '',
    description: '',
    monthly_price: 0,
    yearly_price: '',
    cta_label: 'Get started',
    cta_url: '/signup',
    badge: '',
    features: [],
    sort_order: 0,
    is_featured: false,
    is_active: true,
  },
  navigation: {
    location: 'header',
    parent_id: '',
    label: '',
    url: '/',
    open_in_new_tab: false,
    sort_order: 0,
    is_active: true,
  },
}

function statusClass(status) {
  if (status === 'published') return 'green'
  if (status === 'archived') return 'gray'
  return 'amber'
}

function formatMoney(value, symbol = '₹') {
  if (value === null || value === undefined || value === '') return '—'
  return `${symbol}${Number(value).toLocaleString('en-IN')}`
}

function Field({ label, hint, children, wide }) {
  return (
    <label className={`content-field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

function Toggle({ checked, onChange, label }) {
  return (
    <label className="content-checkbox">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

function fieldLabel(key) {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function cloneContent(value) {
  return JSON.parse(JSON.stringify(value))
}

function emptyValue(value) {
  if (Array.isArray(value)) return []
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, emptyValue(child)]),
    )
  }
  if (typeof value === 'number') return 0
  if (typeof value === 'boolean') return false
  return ''
}

const STRING_LIST_KEYS = new Set(['points'])

const LIST_TEMPLATES = {
  steps: { number: '', icon: 'UploadCloud', title: '', description: '' },
  proof_points: { value: '', label: '' },
  security: { title: '', description: '' },
  document_categories: {
    name: '',
    icon: 'FileText',
    copy: '',
    count: 0,
    url: '/app/documents',
  },
  fields: { label: '', value: '' },
  highlights: { value: '' },
  rows: { label: '', value: '', confidence: '' },
  controls: { icon: 'Lock', label: '', value: '' },
  cards: { icon: 'Users', title: '', description: '', points: [] },
}

function itemTitle(item, index) {
  if (item !== null && typeof item === 'object') {
    return item.title || item.label || item.name || item.question || `Item ${index + 1}`
  }
  return `Item ${index + 1}`
}

function StructuredValue({ fieldKey, value, onChange }) {
  if (Array.isArray(value)) {
    return <StructuredList fieldKey={fieldKey} value={value} onChange={onChange} />
  }
  if (value !== null && typeof value === 'object') {
    return <StructuredObject value={value} onChange={onChange} />
  }
  if (typeof value === 'boolean') {
    return <Toggle checked={value} onChange={onChange} label={value ? 'Enabled' : 'Disabled'} />
  }
  if (typeof value === 'number') {
    return (
      <input
        type="number"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    )
  }
  const text = value === null || value === undefined ? '' : String(value)
  const multiline = text.includes('\n') || text.length > 90 || fieldKey === 'description'
  if (multiline) {
    return (
      <textarea
        rows={Math.min(6, Math.max(2, text.split('\n').length + 1))}
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
    )
  }
  return <input value={text} onChange={(event) => onChange(event.target.value)} />
}

function StructuredObject({ value, onChange }) {
  return (
    <div className="content-structured">
      {Object.entries(value).map(([key, child]) => (
        <div
          className={`content-structured-field ${
            child !== null && typeof child === 'object' ? 'wide' : ''
          }`}
          key={key}
        >
          <span>{fieldLabel(key)}</span>
          <StructuredValue
            fieldKey={key}
            value={child}
            onChange={(next) => onChange({ ...value, [key]: next })}
          />
        </div>
      ))}
    </div>
  )
}

function StructuredList({ fieldKey, value, onChange }) {
  function addItem() {
    const template = value.length
      ? value[0]
      : LIST_TEMPLATES[fieldKey] ?? (STRING_LIST_KEYS.has(fieldKey) ? '' : {})
    onChange([...value, emptyValue(template)])
  }

  return (
    <div className="content-structured-list">
      {value.map((item, index) => (
        <div className="content-structured-item" key={index}>
          <div className="content-structured-item-head">
            <strong>{itemTitle(item, index)}</strong>
            <button
              type="button"
              className="content-icon-btn danger"
              title="Remove item"
              onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))}
            >
              <Trash2 size={13} />
            </button>
          </div>
          <StructuredValue
            fieldKey={fieldKey}
            value={item}
            onChange={(next) =>
              onChange(value.map((current, itemIndex) => (itemIndex === index ? next : current)))
            }
          />
        </div>
      ))}
      <button type="button" className="btn btn-white btn-sm" onClick={addItem}>
        <Plus size={13} /> Add item
      </button>
    </div>
  )
}

function BlockEditor({ block, onSave, onDelete }) {
  const [mode, setMode] = useState('form')
  const [value, setValue] = useState(() => cloneContent(block.content))
  const [text, setText] = useState(() => JSON.stringify(block.content, null, 2))
  const [sortOrder, setSortOrder] = useState(block.sort_order)
  const [active, setActive] = useState(block.is_active)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function switchMode(nextMode) {
    if (nextMode === mode) return
    if (nextMode === 'json') {
      setText(JSON.stringify(value, null, 2))
      setError('')
      setMode('json')
      return
    }
    try {
      setValue(JSON.parse(text))
      setError('')
      setMode('form')
    } catch {
      setError('Fix the JSON before switching back to the form editor.')
    }
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    let content = value
    if (mode === 'json') {
      try {
        content = JSON.parse(text)
      } catch {
        setError('Content must be valid JSON.')
        return
      }
    }
    setSaving(true)
    try {
      await onSave(block, {
        content,
        sort_order: Number(sortOrder) || 0,
        is_active: active,
        locale: block.locale,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="content-block" onSubmit={submit}>
      <div className="content-block-head">
        <div>
          <strong>{block.section_key}</strong>
          <span className="content-hint">
            {block.locale} · order {block.sort_order}
          </span>
        </div>
        <div className="content-block-tools">
          <div className="content-mode-switch">
            <button
              type="button"
              className={mode === 'form' ? 'active' : ''}
              onClick={() => switchMode('form')}
            >
              Form
            </button>
            <button
              type="button"
              className={mode === 'json' ? 'active' : ''}
              onClick={() => switchMode('json')}
            >
              JSON
            </button>
          </div>
          <input
            className="content-mini-input"
            type="number"
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value)}
            aria-label="Sort order"
          />
          <Toggle checked={active} onChange={setActive} label="Active" />
          <button className="content-icon-btn danger" type="button" onClick={() => onDelete(block)} title="Delete section">
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      {mode === 'form' ? (
        <StructuredValue fieldKey={block.section_key} value={value} onChange={setValue} />
      ) : (
        <textarea
          className="content-json"
          value={text}
          onChange={(event) => setText(event.target.value)}
          spellCheck="false"
          rows={Math.min(14, Math.max(5, text.split('\n').length + 1))}
        />
      )}
      {error && <div className="content-alert small">{error}</div>}
      <div className="content-block-foot">
        <span className="content-hint">
          Every field, button label and sub-point above is stored in MySQL.
        </span>
        <button className="btn btn-primary btn-sm" type="submit" disabled={saving}>
          <Save size={13} /> {saving ? 'Saving…' : 'Save section'}
        </button>
      </div>
    </form>
  )
}

function AddBlockForm({ onAdd }) {
  const [sectionKey, setSectionKey] = useState('')
  const [locale, setLocale] = useState('en')
  const [text, setText] = useState('{}')
  const [sortOrder, setSortOrder] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!sectionKey.trim()) {
      setError('A section key is required.')
      return
    }
    let content
    try {
      content = JSON.parse(text)
    } catch {
      setError('Content must be valid JSON.')
      return
    }
    setSaving(true)
    try {
      await onAdd(sectionKey.trim(), {
        content,
        locale,
        sort_order: Number(sortOrder) || 0,
        is_active: true,
      })
      setSectionKey('')
      setText('{}')
      setSortOrder(0)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="content-add-block" onSubmit={submit}>
      <div className="content-add-block-head">
        <strong>Add a content section</strong>
        <span className="content-hint">JSON is stored directly in site_content_blocks.content.</span>
      </div>
      <div className="content-add-block-fields">
        <Field label="Section key">
          <input
            value={sectionKey}
            onChange={(event) => setSectionKey(event.target.value)}
            placeholder="e.g. testimonial"
          />
        </Field>
        <Field label="Locale">
          <input value={locale} onChange={(event) => setLocale(event.target.value)} placeholder="en" />
        </Field>
        <Field label="Sort order">
          <input
            type="number"
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value)}
          />
        </Field>
      </div>
      <textarea
        className="content-json"
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck="false"
        rows={4}
      />
      {error && <div className="content-alert small">{error}</div>}
      <div className="content-block-foot">
        <span />
        <button className="btn btn-white btn-sm" type="submit" disabled={saving}>
          <Plus size={13} /> {saving ? 'Adding…' : 'Add section'}
        </button>
      </div>
    </form>
  )
}

function EntityForm({ editor, featuresText, setFeaturesText, onChange, onClose, onSubmit, saving }) {
  const { tab, mode, data } = editor

  return (
    <form className="content-editor panel" onSubmit={onSubmit}>
      <div className="panel-head">
        <span className="panel-title">
          {mode === 'create' ? 'New' : 'Edit'} {tab === 'faqs' ? 'FAQ' : tab === 'plans' ? 'plan' : tab === 'navigation' ? 'navigation item' : 'feature'}
        </span>
        <button className="content-icon-btn" type="button" onClick={onClose} title="Close editor">
          <X size={15} />
        </button>
      </div>

      <div className="content-form-grid">
        {tab === 'features' && (
          <>
            <Field label="Icon" hint="Lucide icon name used on the landing page.">
              <select value={data.icon || 'Sparkles'} onChange={(event) => onChange('icon', event.target.value)}>
                {contentIconNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Eyebrow">
              <input value={data.eyebrow || ''} onChange={(event) => onChange('eyebrow', event.target.value)} />
            </Field>
            <Field label="Title" wide>
              <input value={data.title || ''} onChange={(event) => onChange('title', event.target.value)} required />
            </Field>
            <Field label="Description" wide>
              <textarea rows={3} value={data.description || ''} onChange={(event) => onChange('description', event.target.value)} />
            </Field>
            <Field label="Sort order">
              <input type="number" value={data.sort_order ?? 0} onChange={(event) => onChange('sort_order', Number(event.target.value))} />
            </Field>
            <Toggle checked={Boolean(data.is_active)} onChange={(value) => onChange('is_active', value)} label="Visible on the landing page" />
          </>
        )}

        {tab === 'faqs' && (
          <>
            <Field label="Question" wide>
              <input value={data.question || ''} onChange={(event) => onChange('question', event.target.value)} required />
            </Field>
            <Field label="Answer" wide>
              <textarea rows={5} value={data.answer || ''} onChange={(event) => onChange('answer', event.target.value)} required />
            </Field>
            <Field label="Sort order">
              <input type="number" value={data.sort_order ?? 0} onChange={(event) => onChange('sort_order', Number(event.target.value))} />
            </Field>
            <Toggle checked={Boolean(data.is_active)} onChange={(value) => onChange('is_active', value)} label="Visible on the landing page" />
          </>
        )}

        {tab === 'plans' && (
          <>
            <Field label="Plan key" hint="Unique key such as free, plus or team.">
              <input value={data.plan_key || ''} onChange={(event) => onChange('plan_key', event.target.value)} required />
            </Field>
            <Field label="Plan name">
              <input value={data.name || ''} onChange={(event) => onChange('name', event.target.value)} required />
            </Field>
            <Field label="Description" wide>
              <input value={data.description || ''} onChange={(event) => onChange('description', event.target.value)} />
            </Field>
            <Field label="Monthly price" hint="Displayed with the currency symbol set in the Pricing section.">
              <input type="number" min="0" step="1" value={data.monthly_price ?? 0} onChange={(event) => onChange('monthly_price', Number(event.target.value))} />
            </Field>
            <Field label="Yearly price" hint="Leave empty to hide the yearly price.">
              <input type="number" min="0" step="1" value={data.yearly_price ?? ''} onChange={(event) => onChange('yearly_price', event.target.value)} />
            </Field>
            <Field label="CTA label">
              <input value={data.cta_label || ''} onChange={(event) => onChange('cta_label', event.target.value)} />
            </Field>
            <Field label="CTA URL" hint="Where the plan button goes, for example /signup.">
              <input value={data.cta_url || '/signup'} onChange={(event) => onChange('cta_url', event.target.value)} />
            </Field>
            <Field label="Badge" hint="Optional, for example CUSTOM.">
              <input value={data.badge || ''} onChange={(event) => onChange('badge', event.target.value)} />
            </Field>
            <Field label="Features" hint="One feature per line." wide>
              <textarea rows={4} value={featuresText} onChange={(event) => setFeaturesText(event.target.value)} />
            </Field>
            <Field label="Sort order">
              <input type="number" value={data.sort_order ?? 0} onChange={(event) => onChange('sort_order', Number(event.target.value))} />
            </Field>
            <div className="content-toggle-stack">
              <Toggle checked={Boolean(data.is_featured)} onChange={(value) => onChange('is_featured', value)} label="Featured plan" />
              <Toggle checked={Boolean(data.is_active)} onChange={(value) => onChange('is_active', value)} label="Visible on the landing page" />
            </div>
          </>
        )}

        {tab === 'navigation' && (
          <>
            <Field label="Location">
              <select value={data.location || 'header'} onChange={(event) => onChange('location', event.target.value)}>
                <option value="header">Header</option>
                <option value="footer">Footer</option>
              </select>
            </Field>
            <Field label="Label">
              <input value={data.label || ''} onChange={(event) => onChange('label', event.target.value)} required />
            </Field>
            <Field label="URL" hint="Use /#pricing for an on-page anchor or /pages/privacy for a page." wide>
              <input value={data.url || ''} onChange={(event) => onChange('url', event.target.value)} required />
            </Field>
            <Field label="Sort order">
              <input type="number" value={data.sort_order ?? 0} onChange={(event) => onChange('sort_order', Number(event.target.value))} />
            </Field>
            <Field label="Parent id" hint="Optional, for nested navigation.">
              <input type="number" value={data.parent_id ?? ''} onChange={(event) => onChange('parent_id', event.target.value)} />
            </Field>
            <div className="content-toggle-stack">
              <Toggle checked={Boolean(data.open_in_new_tab)} onChange={(value) => onChange('open_in_new_tab', value)} label="Open in a new tab" />
              <Toggle checked={Boolean(data.is_active)} onChange={(value) => onChange('is_active', value)} label="Visible on the frontend" />
            </div>
          </>
        )}
      </div>

      <div className="content-editor-foot">
        <button className="btn btn-white" type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" type="submit" disabled={saving}>
          <Save size={14} /> {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}

export default function AdminContent() {
  const { notify } = useUI()
  const [searchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState(
    ['pages', 'features', 'faqs', 'plans', 'navigation'].includes(requestedTab)
      ? requestedTab
      : 'pages',
  )
  const [overview, setOverview] = useState(null)
  const [pages, setPages] = useState([])
  const [features, setFeatures] = useState([])
  const [faqs, setFaqs] = useState([])
  const [plans, setPlans] = useState([])
  const [navigation, setNavigation] = useState([])
  const [selectedSlug, setSelectedSlug] = useState('home')
  const [pageDraft, setPageDraft] = useState(null)
  const [editor, setEditor] = useState(null)
  const [featuresText, setFeaturesText] = useState('')
  const [saving, setSaving] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextOverview, nextPages, nextFeatures, nextFaqs, nextPlans, nextNavigation] =
        await Promise.all([
          adminApi.getOverview(),
          adminApi.getPages(),
          adminApi.getFeatures(),
          adminApi.getFaqs(),
          adminApi.getPlans(),
          adminApi.getNavigation(),
        ])
      setOverview(nextOverview)
      setPages(nextPages)
      setFeatures(nextFeatures)
      setFaqs(nextFaqs)
      setPlans(nextPlans)
      setNavigation(nextNavigation)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  useEffect(() => {
    if (!pages.length) return
    setSelectedSlug((current) => (pages.some((page) => page.slug === current) ? current : pages[0].slug))
  }, [pages])

  const selectedPage = useMemo(
    () => pages.find((page) => page.slug === selectedSlug) || null,
    [pages, selectedSlug],
  )

  useEffect(() => {
    if (!selectedPage) {
      setPageDraft(null)
      return
    }
    setPageDraft({
      title: selectedPage.title,
      meta_title: selectedPage.meta_title || '',
      meta_description: selectedPage.meta_description || '',
      og_image_url: selectedPage.og_image_url || '',
      status: selectedPage.status,
    })
  }, [selectedPage?.id, selectedPage?.updated_at])

  function openCreate(nextTab) {
    setFeaturesText('')
    setEditor({
      tab: nextTab,
      mode: 'create',
      data: {
        ...EMPTY[nextTab],
        sort_order:
          nextTab === 'features'
            ? features.length + 1
            : nextTab === 'faqs'
              ? faqs.length + 1
              : nextTab === 'plans'
                ? plans.length + 1
                : navigation.length + 1,
      },
    })
  }

  function openEdit(nextTab, item) {
    setFeaturesText(nextTab === 'plans' ? (item.features || []).join('\n') : '')
    setEditor({ tab: nextTab, mode: 'edit', data: { ...item } })
  }

  function changeEditor(field, value) {
    setEditor((current) => ({
      ...current,
      data: { ...current.data, [field]: value },
    }))
  }

  async function saveEditor(event) {
    event.preventDefault()
    if (!editor) return
    const { tab: editorTab, mode, data } = editor
    const payload = { ...data }
    delete payload.id

    if (editorTab === 'plans') {
      payload.monthly_price = Number(payload.monthly_price) || 0
      payload.yearly_price =
        payload.yearly_price === '' || payload.yearly_price === null
          ? null
          : Number(payload.yearly_price)
      payload.features = featuresText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    }
    if (editorTab === 'navigation') {
      payload.parent_id =
        payload.parent_id === '' || payload.parent_id === null
          ? null
          : Number(payload.parent_id)
    }

    setSaving(true)
    setError('')
    try {
      if (editorTab === 'features') {
        if (mode === 'create') await adminApi.createFeature(payload)
        else await adminApi.updateFeature(data.id, payload)
      } else if (editorTab === 'faqs') {
        if (mode === 'create') await adminApi.createFaq(payload)
        else await adminApi.updateFaq(data.id, payload)
      } else if (editorTab === 'plans') {
        if (mode === 'create') await adminApi.createPlan(payload)
        else await adminApi.updatePlan(data.id, payload)
      } else if (editorTab === 'navigation') {
        if (mode === 'create') await adminApi.createNavigation(payload)
        else await adminApi.updateNavigation(data.id, payload)
      }
      notify(`${editorTab === 'faqs' ? 'FAQ' : editorTab} saved`)
      setEditor(null)
      await loadAll()
    } catch (err) {
      setError(err.message)
      notify(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function removeEntity(entityTab, item) {
    const label =
      entityTab === 'features'
        ? item.title
        : entityTab === 'faqs'
          ? item.question
          : entityTab === 'plans'
            ? item.name
            : item.label
    if (!window.confirm(`Delete "${label}"? This cannot be undone.`)) return
    setError('')
    try {
      if (entityTab === 'features') await adminApi.deleteFeature(item.id)
      else if (entityTab === 'faqs') await adminApi.deleteFaq(item.id)
      else if (entityTab === 'plans') await adminApi.deletePlan(item.id)
      else if (entityTab === 'navigation') await adminApi.deleteNavigation(item.id)
      notify('Deleted')
      await loadAll()
    } catch (err) {
      setError(err.message)
      notify(err.message)
    }
  }

  async function savePage(event) {
    event.preventDefault()
    if (!selectedPage || !pageDraft) return
    setSaving(true)
    setError('')
    try {
      await adminApi.updatePage(selectedPage.slug, {
        ...pageDraft,
        meta_title: pageDraft.meta_title || null,
        meta_description: pageDraft.meta_description || null,
        og_image_url: pageDraft.og_image_url || null,
      })
      notify('Page saved')
      await loadAll()
    } catch (err) {
      setError(err.message)
      notify(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function saveBlock(block, payload) {
    if (!selectedPage) return
    setError('')
    try {
      await adminApi.saveBlock(selectedPage.slug, block.section_key, payload)
      notify(`Section "${block.section_key}" saved`)
      await loadAll()
    } catch (err) {
      setError(err.message)
      notify(err.message)
    }
  }

  async function addBlock(sectionKey, payload) {
    if (!selectedPage) return
    setError('')
    try {
      await adminApi.saveBlock(selectedPage.slug, sectionKey, payload)
      notify(`Section "${sectionKey}" added`)
      await loadAll()
    } catch (err) {
      setError(err.message)
      notify(err.message)
    }
  }

  async function removeBlock(block) {
    if (!selectedPage) return
    if (!window.confirm(`Delete the "${block.section_key}" section?`)) return
    setError('')
    try {
      await adminApi.deleteBlock(selectedPage.slug, block.section_key, block.locale)
      notify('Section deleted')
      await loadAll()
    } catch (err) {
      setError(err.message)
      notify(err.message)
    }
  }

  if (!overview && loading) {
    return (
      <AdminLayout
        title="Content"
        subtitle="Manage the content that the public landing page reads from MySQL."
      >
        <section className="panel">
          <p className="panel-empty">Reading content from MySQL…</p>
        </section>
      </AdminLayout>
    )
  }

  if (!overview && error) {
    return (
      <AdminLayout
        title="Content"
        subtitle="Manage the content that the public landing page reads from MySQL."
      >
        <section className="panel">
          <div className="content-alert"><AlertCircle size={14} /> {error}</div>
          <button className="btn btn-white" onClick={loadAll}>Retry</button>
        </section>
      </AdminLayout>
    )
  }

  const rows = tab === 'features' ? features : tab === 'faqs' ? faqs : tab === 'plans' ? plans : navigation

  return (
    <AdminLayout
      title="Content"
      subtitle="Edit the landing page content stored in MySQL. Changes appear on the public site immediately."
      actions={
        <>
          <button className="btn btn-white" onClick={() => loadAll()} disabled={loading}>
            <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <a className="btn btn-primary" href={PUBLIC_APP_URL} target="_blank" rel="noreferrer">
            View frontend
          </a>
        </>
      }
    >
      {error && (
        <div className="content-alert">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      <div className="content-stats">
        {[
          ['PAGES', overview?.pages],
          ['SECTIONS', overview?.blocks],
          ['FEATURES', overview?.features],
          ['FAQS', overview?.faqs],
          ['PLANS', overview?.plans],
          ['NAV ITEMS', overview?.navigation],
        ].map(([label, value]) => (
          <div className="stat-card" key={label}>
            <div className="stat-label">{label}</div>
            <div className="stat-value">{value ?? '—'}</div>
            <div className="stat-foot">Stored in MySQL</div>
          </div>
        ))}
      </div>

      <div className="content-tabs">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={`content-tab ${tab === id ? 'active' : ''}`}
            onClick={() => {
              setTab(id)
              setEditor(null)
            }}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {tab === 'pages' ? (
        <div className="content-page-layout">
          <aside className="panel content-page-list">
            <div className="panel-head">
              <span className="panel-title">Pages</span>
              <span className="content-hint">{pages.length}</span>
            </div>
            {pages.map((page) => (
              <button
                key={page.slug}
                className={`content-page-item ${page.slug === selectedSlug ? 'active' : ''}`}
                onClick={() => setSelectedSlug(page.slug)}
              >
                <span>
                  <strong>{page.title}</strong>
                  <small>/{page.slug}</small>
                </span>
                <span className={`pill ${statusClass(page.status)}`}>{page.status}</span>
              </button>
            ))}
          </aside>

          <div className="content-page-editor">
            {selectedPage && pageDraft ? (
              <>
                <section className="panel">
                  <div className="panel-head">
                    <span className="panel-title">Page details</span>
                    <span className="content-hint">/{selectedPage.slug}</span>
                  </div>
                  <form className="content-form-grid padded" onSubmit={savePage}>
                    <Field label="Title">
                      <input
                        value={pageDraft.title}
                        onChange={(event) => setPageDraft({ ...pageDraft, title: event.target.value })}
                        required
                      />
                    </Field>
                    <Field label="Status">
                      <select
                        value={pageDraft.status}
                        onChange={(event) => setPageDraft({ ...pageDraft, status: event.target.value })}
                      >
                        <option value="draft">Draft</option>
                        <option value="published">Published</option>
                        <option value="archived">Archived</option>
                      </select>
                    </Field>
                    <Field label="Meta title">
                      <input
                        value={pageDraft.meta_title}
                        onChange={(event) => setPageDraft({ ...pageDraft, meta_title: event.target.value })}
                      />
                    </Field>
                    <Field label="OG image URL">
                      <input
                        value={pageDraft.og_image_url}
                        onChange={(event) => setPageDraft({ ...pageDraft, og_image_url: event.target.value })}
                      />
                    </Field>
                    <Field label="Meta description" wide>
                      <textarea
                        rows={2}
                        value={pageDraft.meta_description}
                        onChange={(event) => setPageDraft({ ...pageDraft, meta_description: event.target.value })}
                      />
                    </Field>
                    <div className="content-form-actions">
                      <button className="btn btn-primary" type="submit" disabled={saving}>
                        <Save size={14} /> {saving ? 'Saving…' : 'Save page'}
                      </button>
                    </div>
                  </form>
                </section>

                <section className="panel">
                  <div className="panel-head">
                    <span className="panel-title">Content sections</span>
                    <span className="content-hint">{selectedPage.blocks.length} stored</span>
                  </div>
                  <div className="content-blocks">
                    {selectedPage.blocks.map((block) => (
                      <BlockEditor
                        key={`${block.id}-${block.updated_at}`}
                        block={block}
                        onSave={saveBlock}
                        onDelete={removeBlock}
                      />
                    ))}
                    {selectedPage.blocks.length === 0 && (
                      <div className="content-empty">No sections yet. Add one below.</div>
                    )}
                  </div>
                  <AddBlockForm onAdd={addBlock} />
                </section>
              </>
            ) : (
              <div className="panel content-empty">No page selected.</div>
            )}
          </div>
        </div>
      ) : (
        <div className="content-entity-layout">
          <section className="panel content-table-panel">
            <div className="panel-head">
              <span className="panel-title">
                {tab === 'faqs' ? 'FAQs' : tab === 'plans' ? 'Public plans' : tab === 'navigation' ? 'Navigation' : 'Landing features'}
              </span>
              <button className="btn btn-primary btn-sm" onClick={() => openCreate(tab)}>
                <Plus size={13} /> Add new
              </button>
            </div>
            <div className="content-table-wrap">
              <table className="content-table">
                <thead>
                  {tab === 'features' && (
                    <tr>
                      <th>Feature</th>
                      <th>Eyebrow</th>
                      <th>Order</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  )}
                  {tab === 'faqs' && (
                    <tr>
                      <th>Question</th>
                      <th>Answer</th>
                      <th>Order</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  )}
                  {tab === 'plans' && (
                    <tr>
                      <th>Plan</th>
                      <th>Monthly</th>
                      <th>Yearly</th>
                      <th>Order</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  )}
                  {tab === 'navigation' && (
                    <tr>
                      <th>Location</th>
                      <th>Label</th>
                      <th>URL</th>
                      <th>Order</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  )}
                </thead>
                <tbody>
                  {rows.map((item) => {
                    const Icon = tab === 'features' ? getContentIcon(item.icon) : null
                    return (
                      <tr key={item.id}>
                        {tab === 'features' && (
                          <>
                            <td>
                              <span className="content-table-title">
                                <span className="content-table-icon">
                                  <Icon size={13} />
                                </span>
                                <strong>{item.title}</strong>
                              </span>
                            </td>
                            <td>{item.eyebrow || '—'}</td>
                          </>
                        )}
                        {tab === 'faqs' && (
                          <>
                            <td><strong>{item.question}</strong></td>
                            <td className="content-truncate">{item.answer}</td>
                          </>
                        )}
                        {tab === 'plans' && (
                          <>
                            <td>
                              <strong>{item.name}</strong>
                              <span className="content-table-sub">{item.plan_key}</span>
                            </td>
                            <td>{formatMoney(item.monthly_price)}</td>
                            <td>{formatMoney(item.yearly_price)}</td>
                          </>
                        )}
                        {tab === 'navigation' && (
                          <>
                            <td><span className="pill gray">{item.location}</span></td>
                            <td><strong>{item.label}</strong></td>
                            <td className="content-mono">{item.url}</td>
                          </>
                        )}
                        <td>{item.sort_order}</td>
                        <td>
                          <span className={`pill ${item.is_active ? 'green' : 'gray'}`}>
                            {item.is_active ? 'Live' : 'Hidden'}
                          </span>
                        </td>
                        <td>
                          <div className="content-row-actions">
                            <button className="link-accent" onClick={() => openEdit(tab, item)}>
                              Edit
                            </button>
                            <button className="link-accent danger" onClick={() => removeEntity(tab, item)}>
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="content-empty">
                        Nothing here yet. Use “Add new” to create the first record.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {editor ? (
            <EntityForm
              editor={editor}
              featuresText={featuresText}
              setFeaturesText={setFeaturesText}
              onChange={changeEditor}
              onClose={() => setEditor(null)}
              onSubmit={saveEditor}
              saving={saving}
            />
          ) : (
            <aside className="panel content-editor-hint">
              <div className="content-gate-icon">
                <Check size={20} />
              </div>
              <h3 className="serif">Select a row to edit.</h3>
              <p>
                Changes are written straight to MySQL through the admin content API.
                The public service reads the same tables, so the frontend updates on the
                next request.
              </p>
            </aside>
          )}
        </div>
      )}
    </AdminLayout>
  )
}
