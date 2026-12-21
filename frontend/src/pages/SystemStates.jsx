import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Lock,
  WifiOff,
  RefreshCw,
  CloudOff,
  Trash2,
  Check,
  X,
  Search,
  FolderOpen,
} from 'lucide-react'
import Logo from '../components/Logo'

export default function SystemStates() {
  return (
    <div className="states-page">
      <header className="states-head">
        <Logo />
        <div>
          <h1 className="serif">System states</h1>
          <p>Errors, connectivity, confirmations and loading — the moments between the happy paths.</p>
        </div>
      </header>

      <div className="states-grid">
        <article className="state-card">
          <span className="state-label">404 · NOT FOUND</span>
          <div className="state-body state-center">
            <span className="state-stamp">NOT ON FILE</span>
            <div className="state-code">404</div>
            <h3 className="serif">We couldn’t find that document</h3>
            <p>It may have been moved, deleted, or the link has expired.</p>
            <div className="state-actions">
              <button className="btn btn-white">Go back</button>
              <Link to="/app/documents" className="btn btn-primary">Open documents</Link>
            </div>
          </div>
        </article>

        <article className="state-card">
          <span className="state-label">500 · SERVER ERROR</span>
          <div className="state-body state-center">
            <span className="state-icon"><AlertTriangle size={18} /></span>
            <h3 className="serif">Something went wrong on our side</h3>
            <p>Your documents are safe. Try again in a moment.</p>
            <div className="state-actions">
              <button className="btn btn-white">Status page</button>
              <button className="btn btn-primary">Try again</button>
            </div>
            <small className="state-ref">REF 7F3A-92C1 · 03 NOV 2026, 18:12 IST</small>
          </div>
        </article>

        <article className="state-card">
          <span className="state-label">PERMISSION DENIED</span>
          <div className="state-body state-center">
            <span className="state-icon"><Lock size={18} /></span>
            <h3 className="serif">You don’t have access to this folder</h3>
            <p>Ask Kavya Shah (Admin) to add you to Client KYC.</p>
            <div className="state-actions">
              <Link to="/app/documents" className="btn btn-white">Back to documents</Link>
              <button className="btn btn-dark">Request access</button>
            </div>
          </div>
        </article>

        <article className="state-card">
          <span className="state-label">OFFLINE BANNER + SYNC STATUS</span>
          <div className="state-offline">
            <WifiOff size={15} />
            <span>You’re offline. Changes sync when you reconnect.</span>
            <em>3 PENDING</em>
          </div>
          <div className="state-sync-list">
            <div className="state-sync-row">
              <Check size={13} />
              <div><strong>Passport — Ananya Malhotra</strong><span>Available offline · synced 09:12</span></div>
            </div>
            <div className="state-sync-row warn">
              <RefreshCw size={13} />
              <div><strong>Rental Agreement — Ahmedabad</strong><span>Waiting to upload · encrypted on device</span></div>
            </div>
            <div className="state-sync-row muted">
              <CloudOff size={13} />
              <div><strong>Degree Certificate</strong><span>Cloud only · not saved for offline</span></div>
            </div>
          </div>
          <div className="state-online">
            <RefreshCw size={13} /> Back online · syncing 2 files <em>OCR running</em>
          </div>
        </article>

        <article className="state-card overlay-state">
          <span className="state-label">SESSION EXPIRED · MODAL</span>
          <div className="state-backdrop">
            <div className="state-modal">
              <span className="state-icon amber"><RefreshCw size={17} /></span>
              <h3 className="serif">Your session expired</h3>
              <p>For your security we signed you out after 30 minutes of inactivity. Sign in to pick up where you left off.</p>
              <div className="state-actions end">
                <Link to="/login" className="btn btn-white">Sign out</Link>
                <Link to="/login" className="btn btn-primary">Sign in again</Link>
              </div>
            </div>
          </div>
        </article>

        <article className="state-card overlay-state">
          <span className="state-label">CONFIRM DESTRUCTIVE ACTION</span>
          <div className="state-backdrop">
            <div className="state-modal">
              <span className="state-icon red"><Trash2 size={17} /></span>
              <h3 className="serif">Delete 3 documents?</h3>
              <p>They move to Trash for 30 days, then are removed permanently. Active share links stop working right away.</p>
              <input className="state-input" placeholder="Type DELETE to confirm" />
              <div className="state-actions end">
                <button className="btn btn-white">Cancel</button>
                <button className="btn btn-primary">Delete documents</button>
              </div>
            </div>
          </div>
        </article>

        <article className="state-card">
          <span className="state-label">TOASTS</span>
          <div className="state-toasts">
            <div className="state-toast">
              <Check size={14} className="green" />
              <div><strong>Access code copied</strong><span>7KQ4X9MD2P · expires in 22 hours</span></div>
              <button>Undo</button>
            </div>
            <div className="state-toast">
              <X size={14} className="red" />
              <div><strong>Upload failed</strong><span>scan_0213.heic isn’t a supported file type</span></div>
              <button>Retry</button>
            </div>
            <div className="state-toast">
              <AlertTriangle size={14} className="amber" />
              <div><strong>Storage almost full</strong><span>28.4 of 30 GB used</span></div>
              <button>Upgrade</button>
            </div>
          </div>
        </article>

        <article className="state-card">
          <span className="state-label">SKELETON LOADER</span>
          <div className="state-skeleton">
            <span className="sk-line short" />
            <div className="sk-row"><span className="sk-thumb" /><span className="sk-line" /><span className="sk-line shorter" /></div>
            <div className="sk-row"><span className="sk-thumb" /><span className="sk-line" /></div>
            <div className="sk-row"><span className="sk-thumb" /><span className="sk-line shorter" /></div>
          </div>
        </article>

        <article className="state-card">
          <span className="state-label">EMPTY STATE</span>
          <div className="state-empty">
            <span className="state-empty-icon"><FolderOpen size={22} strokeWidth={1.4} /></span>
            <h3 className="serif">No documents in Property</h3>
            <p>Drop a rental agreement, sale deed or tax receipt here. We’ll read the dates for you.</p>
            <Link to="/app/upload" className="btn btn-primary">Upload documents</Link>
          </div>
        </article>

        <article className="state-card state-maintenance">
          <span className="state-label">MAINTENANCE MODE</span>
          <div className="state-maintenance-body">
            <span className="state-spinner" />
            <div>
              <h3 className="serif">Back in about 20 minutes</h3>
              <p>
                We’re upgrading storage. Documents, share links and access codes are safe and read-only access
                continues through your offline copies. Planned window: 03 Nov, 23:30 – 00:15 IST.
              </p>
              <div className="state-actions">
                <button className="btn btn-ghost">Follow status</button>
                <button className="btn btn-primary">Notify me when it’s done</button>
              </div>
            </div>
          </div>
        </article>

        <article className="state-card state-search">
          <span className="state-label">NO SEARCH RESULTS</span>
          <div className="state-empty">
            <span className="state-empty-icon"><Search size={22} strokeWidth={1.4} /></span>
            <h3 className="serif">No matches for “insurance 2024”</h3>
            <p>Try a different spelling, or search by document type, tag or expiry month.</p>
            <button className="btn btn-white">Clear search</button>
          </div>
        </article>
      </div>
    </div>
  )
}
