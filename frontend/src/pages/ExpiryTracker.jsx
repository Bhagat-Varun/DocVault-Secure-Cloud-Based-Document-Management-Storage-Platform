import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Mail,
  Upload,
  ShieldCheck,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import { documentsApi } from '../lib/documentsApi'
import { formatDate } from '../lib/format'
import { useSession } from '../lib/session'

const week = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const reminderSchedule = [
  { days: 14, label: '14 days before', detail: 'Early heads-up so you have time to renew.', tone: 'amber' },
  { days: 7, label: '7 days before', detail: 'A second reminder, highlighted for urgency.', tone: 'amber' },
  { days: 1, label: '1 day before', detail: 'Final notice — expires tomorrow.', tone: 'red' },
]

function isoDate(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseDate(value) {
  return new Date(`${value}T00:00:00`)
}

function daysUntil(value) {
  const target = parseDate(value)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((target - today) / 86_400_000)
}

function docIcon(doc) {
  return doc.file_type === 'pdf' ? FileText : ImageIcon
}

function statusTone(doc) {
  return doc.status === 'expired' ? 'red' : doc.status === 'expiring' ? 'amber' : 'green'
}

function relativeDays(doc) {
  const days = doc.days_until_expiry
  if (days === null || days === undefined) return 'No expiry'
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`
  if (days === 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `in ${days} days`
}

export default function ExpiryTracker() {
  const navigate = useNavigate()
  const { user } = useSession()
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mode, setMode] = useState('timeline')
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [selectedDay, setSelectedDay] = useState(null)

  useEffect(() => {
    let active = true
    documentsApi
      .list({ limit: 100 })
      .then((data) => {
        if (active) setDocs(data?.documents || [])
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load your expiry dates.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const dated = useMemo(
    () =>
      [...docs]
        .filter((doc) => doc.expiry_date)
        .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date)),
    [docs],
  )

  const groups = useMemo(() => {
    const expired = []
    const next30 = []
    const next90 = []
    const later = []
    dated.forEach((doc) => {
      const days = doc.days_until_expiry ?? 0
      if (days < 0 || doc.status === 'expired') expired.push(doc)
      else if (days <= 30) next30.push(doc)
      else if (days <= 90) next90.push(doc)
      else later.push(doc)
    })
    return [
      { key: 'expired', title: 'EXPIRED', tone: 'red', docs: expired },
      { key: 'next30', title: 'NEXT 30 DAYS', tone: 'amber', docs: next30 },
      { key: 'next90', title: '31–90 DAYS', tone: 'amber', docs: next90 },
      { key: 'later', title: 'LATER', tone: 'green', docs: later },
    ]
  }, [dated])

  const docsByDate = useMemo(() => {
    const map = new Map()
    dated.forEach((doc) => {
      const list = map.get(doc.expiry_date) || []
      list.push(doc)
      map.set(doc.expiry_date, list)
    })
    return map
  }, [dated])

  const stats = {
    expired: groups[0].docs.length,
    next30: groups[1].docs.length,
    next90: groups[2].docs.length,
    later: groups[3].docs.length,
  }

  const monthCells = useMemo(() => {
    const year = month.getFullYear()
    const monthIndex = month.getMonth()
    const firstWeekday = new Date(year, monthIndex, 1).getDay()
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null)
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(new Date(year, monthIndex, day))
    }
    while (cells.length % 7 !== 0) cells.push(null)
    return cells
  }, [month])

  const todayIso = isoDate(new Date())
  const selectedDocs = selectedDay ? docsByDate.get(selectedDay) || [] : []

  function changeMonth(delta) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1))
    setSelectedDay(null)
  }

  function dayTone(iso) {
    const list = docsByDate.get(iso)
    if (!list?.length) return ''
    if (list.some((doc) => doc.status === 'expired')) return 'expired'
    if (list.some((doc) => doc.status === 'expiring')) return 'expiring'
    return 'valid'
  }

  function renderCalendar(compact = false) {
    return (
      <section className={`panel xt-calendar ${compact ? 'compact' : ''}`}>
        <div className="xt-cal-top">
          <div>
            <h2 className="serif">{monthNames[month.getMonth()]} {month.getFullYear()}</h2>
            <small>Expiring documents by date</small>
          </div>
          <div className="xt-cal-nav">
            <button className="icon-btn" onClick={() => changeMonth(-1)} aria-label="Previous month">
              <ArrowLeft size={13} />
            </button>
            <button className="icon-btn" onClick={() => changeMonth(1)} aria-label="Next month">
              <ArrowRight size={13} />
            </button>
          </div>
        </div>

        <div className="xt-cal-grid">
          {week.map((day) => <span className="xt-cal-week" key={day}>{day}</span>)}
          {monthCells.map((date, index) => {
            if (!date) return <span className="xt-cal-cell empty" key={`empty-${index}`} />
            const iso = isoDate(date)
            const tone = dayTone(iso)
            const count = docsByDate.get(iso)?.length || 0
            const classes = [
              'xt-cal-cell',
              iso === todayIso ? 'today' : '',
              tone ? `has-${tone}` : '',
              selectedDay === iso ? 'selected' : '',
            ].filter(Boolean).join(' ')
            return (
              <button
                className={classes}
                key={iso}
                onClick={() => setSelectedDay(selectedDay === iso ? null : iso)}
                aria-label={`${date.getDate()} ${monthNames[month.getMonth()]}${count ? `, ${count} expiring` : ''}`}
              >
                <span className="xt-cal-num">{date.getDate()}</span>
                {count > 0 && (
                  <span className={`xt-cal-dots ${tone}`}>
                    {Array.from({ length: Math.min(count, 3) }).map((_, i) => <i key={i} />)}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="xt-cal-legend">
          <span><i className="dot" style={{ background: 'var(--ink)' }} /> Today</span>
          <span><i className="dot" style={{ background: 'var(--amber)' }} /> Expiring</span>
          <span><i className="dot" style={{ background: 'var(--red)' }} /> Expired</span>
        </div>

        {compact && selectedDay && (
          <div className="xt-day-panel">
            <span className="eyebrow">{formatDate(`${selectedDay}T00:00:00`)}</span>
            {selectedDocs.length === 0 && <p className="xt-muted">Nothing expires on this day.</p>}
            {selectedDocs.map((doc) => (
              <button key={doc.public_id} className="xt-day-doc" onClick={() => navigate(`/app/documents/${doc.public_id}`)}>
                <span className="xt-doc-icon">{(() => { const Icon = docIcon(doc); return <Icon size={13} /> })()}</span>
                <span>{doc.name}</span>
                <ChevronRight size={12} />
              </button>
            ))}
          </div>
        )}

        {!compact && selectedDay && (
          <div className="xt-day-panel">
            <span className="eyebrow">{formatDate(`${selectedDay}T00:00:00`)}</span>
            {selectedDocs.length === 0 && <p className="xt-muted">Nothing expires on this day. Pick a marked date.</p>}
            {selectedDocs.map((doc) => (
              <button key={doc.public_id} className="xt-day-doc" onClick={() => navigate(`/app/documents/${doc.public_id}`)}>
                <span className="xt-doc-icon">{(() => { const Icon = docIcon(doc); return <Icon size={13} /> })()}</span>
                <span>{doc.name}</span>
                <span className={`pill ${statusTone(doc)}`}>{relativeDays(doc)}</span>
                <ChevronRight size={12} />
              </button>
            ))}
          </div>
        )}
      </section>
    )
  }

  function renderTimeline() {
    return (
      <section className="panel xt-list">
        {!loading && dated.length === 0 && (
          <div className="xt-empty">
            <span className="xt-empty-icon"><CalendarDays size={22} /></span>
            <h2>No expiry dates yet</h2>
            <p>Upload a document with an expiry date and it will appear here, with email reminders at 14, 7 and 1 day before.</p>
            <button className="btn btn-primary btn-sm" onClick={() => navigate('/app/upload')}>
              <Upload size={13} /> Upload a document
            </button>
          </div>
        )}

        {groups.map((group) =>
          group.docs.length === 0 ? null : (
            <div key={group.key}>
              <div className="xt-group">
                <span className={`eyebrow ${group.tone}`}>{group.title}</span>
                <span className={`group-count ${group.tone}`}>{group.docs.length}</span>
              </div>
              {group.docs.map((doc) => {
                const Icon = docIcon(doc)
                return (
                  <button className="xt-row" key={doc.public_id} onClick={() => navigate(`/app/documents/${doc.public_id}`)}>
                    <span className="xt-doc-icon"><Icon size={15} strokeWidth={1.7} /></span>
                    <span className="xt-doc-copy">
                      <strong>{doc.name}</strong>
                      <small>{doc.category || 'Other'} · {doc.original_filename || doc.file_type?.toUpperCase()}</small>
                    </span>
                    <span className="xt-date">
                      <strong>{formatDate(`${doc.expiry_date}T00:00:00`)}</strong>
                      <small>{relativeDays(doc)}</small>
                    </span>
                    <span className={`pill ${statusTone(doc)}`}>
                      <span className="dot" style={{ background: 'currentColor' }} />
                      {doc.status === 'expired' ? 'Expired' : doc.status === 'expiring' ? 'Expiring' : 'Valid'}
                    </span>
                    <span className="xt-open">Open <ChevronRight size={12} /></span>
                  </button>
                )
              })}
            </div>
          ),
        )}
      </section>
    )
  }

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Expiry Tracker</h1>
          <p className="page-sub">
            {loading ? 'Reading your expiry dates…' : `${dated.length} dated document${dated.length === 1 ? '' : 's'} · reminders at 14, 7 and 1 day before expiry`}
          </p>
        </div>
        <div className="page-actions">
          <div className="mode-toggle">
            <button className={mode === 'timeline' ? 'active' : ''} onClick={() => setMode('timeline')}>
              Timeline
            </button>
            <button className={mode === 'calendar' ? 'active' : ''} onClick={() => setMode('calendar')}>
              Calendar
            </button>
          </div>
          <button className="btn btn-primary" onClick={() => navigate('/app/upload')}>
            <Upload size={14} /> Upload document
          </button>
        </div>
      </div>

      <div className="expiry-stats">
        <div className="expiry-stat expired">
          <span className="es-num red-text">{stats.expired}</span>
          <span>
            <strong>Expired</strong>
            <small>Renew now</small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num amber-text">{stats.next30}</span>
          <span>
            <strong>Next 30 days</strong>
            <small>Reminders active</small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num">{stats.next90}</span>
          <span>
            <strong>31–90 days</strong>
            <small>Plan renewals</small>
          </span>
        </div>
        <div className="expiry-stat">
          <span className="es-num green-text">{stats.later}</span>
          <span>
            <strong>Later</strong>
            <small>Nothing to do</small>
          </span>
        </div>
      </div>

      {error && <div className="docs-error">{error}</div>}

      {mode === 'timeline' ? (
        <div className="expiry-layout">
          {renderTimeline()}
          <aside className="expiry-side">
            {renderCalendar(true)}
            <section className="panel xt-reminders">
              <div className="panel-head">
                <span className="panel-title">Email reminders</span>
                <Mail size={13} className="xt-mail-icon" />
              </div>
              <p className="xt-muted">
                Sent to {user?.email || 'your account email'} for every document with an expiry date.
              </p>
              <div className="xt-reminder-list">
                {reminderSchedule.map((item) => (
                  <div className="xt-reminder" key={item.days}>
                    <span className={`xt-reminder-dot ${item.tone}`} />
                    <div>
                      <strong>{item.label}</strong>
                      <small>{item.detail}</small>
                    </div>
                  </div>
                ))}
              </div>
              <div className="xt-secure">
                <ShieldCheck size={13} /> Dates stay private to your account.
              </div>
            </section>
          </aside>
        </div>
      ) : (
        <div className="expiry-layout xt-calendar-mode">
          {renderCalendar(false)}
          <aside className="expiry-side">
            <section className="panel xt-reminders">
              <div className="panel-head">
                <span className="panel-title">On this day</span>
                <CalendarDays size={13} className="xt-mail-icon" />
              </div>
              {!selectedDay && (
                <p className="xt-muted">Pick a marked date in the calendar to see what expires that day.</p>
              )}
              {selectedDay && selectedDocs.length === 0 && (
                <p className="xt-muted">Nothing expires on {formatDate(`${selectedDay}T00:00:00`)}.</p>
              )}
              {selectedDay && selectedDocs.map((doc) => {
                const Icon = docIcon(doc)
                return (
                  <button key={doc.public_id} className="xt-day-doc" onClick={() => navigate(`/app/documents/${doc.public_id}`)}>
                    <span className="xt-doc-icon"><Icon size={13} /></span>
                    <span>{doc.name}</span>
                    <ChevronRight size={12} />
                  </button>
                )
              })}
            </section>
            <section className="panel xt-reminders">
              <div className="panel-head">
                <span className="panel-title">Email reminders</span>
                <Mail size={13} className="xt-mail-icon" />
              </div>
              <p className="xt-muted">Sent to {user?.email || 'your account email'} at 14, 7 and 1 day before expiry.</p>
              <div className="xt-reminder-list">
                {reminderSchedule.map((item) => (
                  <div className="xt-reminder" key={item.days}>
                    <span className={`xt-reminder-dot ${item.tone}`} />
                    <div>
                      <strong>{item.label}</strong>
                      <small>{item.detail}</small>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      )}
    </AppShell>
  )
}
