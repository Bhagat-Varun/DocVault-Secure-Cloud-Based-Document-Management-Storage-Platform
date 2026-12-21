import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Clock,
  Share2,
  Shield,
  Trash2,
  UploadCloud,
  Car,
  HeartPulse,
  Image as ImageIcon,
  FileText,
  GraduationCap,
  Check,
  Users,
} from 'lucide-react'
import AppShell from '../components/AppShell'
import { dashboardApi } from '../lib/authApi'
import { documentsApi, formatFileSize } from '../lib/documentsApi'
import { teamsApi } from '../lib/teamsApi'
import { firstName, useSession } from '../lib/session'
import { formatBytes, formatDate, formatNumber, initials, relativeTime } from '../lib/format'

const categoryIcons = {
  identity: ImageIcon,
  medical: HeartPulse,
  vehicle: Car,
  education: GraduationCap,
  finance: FileText,
  property: FileText,
}

const activityIcons = {
  upload: UploadCloud,
  share: Share2,
  reminder: Clock,
  trash: Trash2,
  auth: Shield,
}

const activityTones = {
  upload: 'green',
  reminder: 'amber',
  trash: 'red',
}

function greetingForHour(hour) {
  if (hour >= 5 && hour < 12) return 'Good Morning'
  if (hour >= 12 && hour < 17) return 'Good Afternoon'
  if (hour >= 17 && hour < 21) return 'Good Evening'
  return 'Good Night'
}

export default function Dashboard() {
  const navigate = useNavigate()
  const { user } = useSession()
  const [summary, setSummary] = useState(null)
  const [documents, setDocuments] = useState([])
  const [activity, setActivity] = useState(null)
  const [team, setTeam] = useState(null)
  const [teamReady, setTeamReady] = useState(false)
  const [hour, setHour] = useState(() => new Date().getHours())

  useEffect(() => {
    const timer = setInterval(() => setHour(new Date().getHours()), 60_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    function refresh() {
      dashboardApi
        .summary()
        .then((data) => setSummary(data))
        .catch(() => {})
    }
    window.addEventListener('docvault:shares-changed', refresh)
    return () => window.removeEventListener('docvault:shares-changed', refresh)
  }, [])

  useEffect(() => {
    let active = true
    dashboardApi
      .summary()
      .then((data) => {
        if (active) setSummary(data)
      })
      .catch(() => {})
    documentsApi
      .list({ limit: 8 })
      .then((data) => {
        if (active) setDocuments(data?.documents || [])
      })
      .catch(() => {})
    dashboardApi
      .activity(6)
      .then((data) => {
        if (active) setActivity(Array.isArray(data?.items) ? data.items : [])
      })
      .catch(() => {
        if (active) setActivity([])
      })
    teamsApi
      .list()
      .then((rows) => {
        const first = Array.isArray(rows) ? rows[0] : null
        if (!first) return null
        return teamsApi.get(first.public_id)
      })
      .then((detail) => {
        if (active && detail) setTeam(detail)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setTeamReady(true)
      })
    return () => {
      active = false
    }
  }, [])

  const total = summary?.documents_total ?? 0
  const addedThisWeek = summary?.documents_added_this_week ?? 0
  const expiring = summary?.expiring_in_30_days ?? 0
  const expired = summary?.documents_expired ?? 0
  const shares = summary?.active_share_links ?? 0
  const sharesExpiring = summary?.shares_expiring_24h ?? 0
  const storageUsed = summary?.storage_used_bytes ?? 0
  const storageLimit = summary?.storage_limit_bytes ?? 0
  const storageDisplay =
    storageUsed >= 1024 ** 3
      ? { value: (storageUsed / 1024 ** 3).toFixed(1), unit: 'GB' }
      : { value: storageUsed ? Math.max(1, Math.round(storageUsed / (1024 * 1024))) : 0, unit: 'MB' }
  const expiryRows = documents
    .filter((doc) => doc.expiry_date)
    .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))
    .slice(0, 6)

  function expiryLabel(doc) {
    const days = doc.days_until_expiry
    if (doc.status === 'expired') return days === null ? 'Expired' : `${Math.abs(days)}d overdue`
    if (days === 0) return 'Today'
    return days === null ? '—' : `in ${days} days`
  }

  const subline = !summary
    ? 'Loading your vault statistics…'
    : expiring > 0
      ? `${expiring} document${expiring === 1 ? ' needs' : 's need'} attention in the next 30 days. Everything else is filed and encrypted.`
      : total > 0
        ? 'Nothing is due for renewal in the next 30 days. Everything is filed and encrypted.'
        : 'Your vault is empty. Upload a document and DocVault will track its dates for you.'

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">{greetingForHour(hour)}, {firstName(user)}.</h1>
          <p className="page-sub">{subline}</p>
        </div>
        <span className="vault-stamp">
          Vault synced
          <br />
          {formatDate(new Date().toISOString())}
        </span>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Total documents</div>
          <div className="stat-value">{formatNumber(total)}</div>
          <div className="stat-foot">
            {addedThisWeek > 0 ? <><span className="up">+{addedThisWeek}</span> added this week</> : 'None added in the last 7 days'}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Expiring in 30 days</div>
          <div className={`stat-value ${expiring > 0 ? 'amber-text' : ''}`}>{formatNumber(expiring)}</div>
          <div className="stat-foot">
            {expired > 0 ? `${expired} already expired` : 'No expired documents'}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active share links</div>
          <div className="stat-value">{formatNumber(shares)}</div>
          <div className="stat-foot">
            {sharesExpiring > 0 ? `${sharesExpiring} expire within 24 hours` : 'None expiring in the next 24 hours'}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Storage used</div>
          <div className="stat-value">
            {storageDisplay.value}<small>{storageDisplay.unit}</small>
          </div>
          <div className="stat-foot">
            {storageLimit > 0 ? `of ${formatBytes(storageLimit)} included` : 'Encrypted at rest'}
          </div>
        </div>
      </div>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <span className="panel-title">Document expiry</span>
            <Link to="/app/expiry" className="panel-link">
              View tracker <ArrowRight size={12} />
            </Link>
          </div>
          <div className="expiry-table">
            {total === 0 && (
              <div className="dash-empty">
                <p>No documents yet. Upload one to start tracking expiry dates.</p>
                <button className="btn btn-primary btn-sm" onClick={() => navigate('/app/upload')}>
                  Upload a document
                </button>
              </div>
            )}
            {total > 0 && expiryRows.length === 0 && (
              <div className="dash-empty">
                <p>No expiry dates on file yet.</p>
              </div>
            )}
            {expiryRows.map((doc) => {
              const Icon = categoryIcons[doc.category?.toLowerCase()] || FileText
              const tone = doc.status === 'expired' ? 'red' : doc.status === 'expiring' ? 'amber' : 'green'
              const label = doc.status === 'expired' ? 'Expired' : doc.status === 'expiring' ? 'Expiring' : 'Valid'
              return (
                <button
                  className="expiry-row"
                  key={doc.public_id}
                  onClick={() => navigate('/app/documents')}
                >
                  <span className="row-doc-icon">
                    <Icon size={15} strokeWidth={1.7} />
                  </span>
                  <span className="row-doc">
                    <strong>{doc.name}</strong>
                    <small>{doc.original_filename ? `${formatFileSize(doc.file_size_bytes)} · ${doc.file_type?.toUpperCase()}` : 'Encrypted file'}</small>
                  </span>
                  <span className="row-category">{doc.category || 'Other'}</span>
                  <span className="row-date">
                    <strong>{formatDate(`${doc.expiry_date}T00:00:00`)}</strong>
                    <small>{expiryLabel(doc)}</small>
                  </span>
                  <span className={`pill ${tone}`}>
                    <span className="dot" style={{ background: 'currentColor' }} />
                    {label}
                  </span>
                  <span className="row-action">Open</span>
                </button>
              )
            })}
          </div>
        </section>

        <aside className="dash-side">
          <button className="dropzone" onClick={() => navigate('/app/upload')}>
            <span className="dropzone-icon">
              <UploadCloud size={18} />
            </span>
            <strong>Drop files to upload</strong>
            <small>PDF · JPG · PNG · DOCX — up to 50 MB</small>
          </button>

          <section className="panel activity-panel">
            <div className="panel-head">
              <span className="panel-title">Recent activity</span>
            </div>
            <div className="activity-list">
              {activity === null && (
                <p className="activity-empty">Loading recent activity…</p>
              )}
              {activity?.length === 0 && (
                <p className="activity-empty">
                  No activity yet. Upload a document to see it here.
                </p>
              )}
              {activity?.map((item) => {
                const Icon = activityIcons[item.kind] || FileText
                return (
                  <div className="activity-item" key={item.id}>
                    <span className={`activity-icon ${activityTones[item.kind] || ''}`}>
                      <Icon size={13} />
                    </span>
                    <div>
                      <p>
                        <strong>{item.title}</strong>
                        {item.detail ? <> — {item.detail}</> : null}
                      </p>
                      <span className="activity-time">{relativeTime(item.at)}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="panel dash-team-panel">
            <div className="panel-head">
              <span className="panel-title">
                <Users size={14} /> {team ? team.team.name : 'Team'}
              </span>
              <Link to="/app/team" className="panel-link">
                Manage <ArrowRight size={12} />
              </Link>
            </div>
            {!teamReady ? (
              <p className="empty-note">Loading your team…</p>
            ) : !team ? (
              <p className="empty-note">
                No team yet. Create one to share documents with the people you work with.
              </p>
            ) : (
              <div className="dash-team-list">
                {team.members.slice(0, 4).map((member) => (
                  <Link to="/app/team" className="dash-team-row" key={member.id}>
                    <span className="avatar small">{initials(member.name)}</span>
                    <span className="dash-team-copy">
                      <strong>
                        {member.name}
                        {member.is_me ? ' (you)' : ''}
                      </strong>
                      <small>{member.email}</small>
                    </span>
                    <span
                      className={`member-status ${member.status === 'pending' ? 'pending' : ''}`}
                    >
                      {member.status === 'pending'
                        ? 'Pending'
                        : member.role === 'owner'
                          ? 'Owner'
                          : member.role.charAt(0).toUpperCase() + member.role.slice(1)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
            <Link to="/app/team" className="btn btn-white btn-sm dash-team-cta">
              <Users size={13} /> Open team workspace
            </Link>
          </section>
        </aside>
      </div>

      <section className="panel recent-panel">
        <div className="panel-head">
          <span className="panel-title">Recently added</span>
          <Link to="/app/documents" className="panel-link">
            All documents <ArrowRight size={12} />
          </Link>
        </div>
        <div className="recent-grid">
          {total === 0 && (
            <div className="dash-empty">
              <p>Recently added documents will appear here.</p>
            </div>
          )}
          {documents.slice(0, 4).map((doc) => (
            <button className="recent-doc" key={doc.public_id} onClick={() => navigate('/app/documents')}>
              <span className="doc-thumb">
                <span className="thumb-line w60" />
                <span className="thumb-line w80" />
                <span className="thumb-line w45" />
                <span className="thumb-line w70" />
              </span>
              <span className="recent-name">{doc.name}</span>
              <span className="recent-meta">
                {formatFileSize(doc.file_size_bytes)} · {(doc.category || doc.file_type || 'FILE').toUpperCase()}
              </span>
            </button>
          ))}
        </div>
      </section>
    </AppShell>
  )
}
