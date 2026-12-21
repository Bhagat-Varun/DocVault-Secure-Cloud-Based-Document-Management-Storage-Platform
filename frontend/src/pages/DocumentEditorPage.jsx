import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import AppShell from '../components/AppShell'
import DocumentEditor from '../components/DocumentEditor'
import { useUI } from '../ui'
import { documentsApi } from '../lib/documentsApi'

export default function DocumentEditorPage() {
  const { publicId } = useParams()
  const navigate = useNavigate()
  const { notify } = useUI()
  const [doc, setDoc] = useState(null)

  useEffect(() => {
    let active = true
    documentsApi
      .get(publicId)
      .then((data) => active && setDoc(data))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [publicId])

  return (
    <AppShell>
      <div className="crumbs detail-crumbs">
        <Link to="/app/documents">Documents</Link>
        <span className="sep">›</span>
        <Link to={`/app/documents/${publicId}`}>{doc?.name || 'Document'}</Link>
        <span className="sep">›</span>
        <span>Edit content</span>
      </div>

      <section className="panel editor-page">
        <DocumentEditor
          title={doc?.name}
          loader={() => documentsApi.editor(publicId)}
          saver={(payload) => documentsApi.saveEditor(publicId, payload)}
          onClose={() => navigate(`/app/documents/${publicId}`)}
          onSaved={(result) => {
            notify(result?.message || 'Saved as a new version')
            if (doc) setDoc({ ...doc, file_size_bytes: result?.size_bytes ?? doc.file_size_bytes })
          }}
        />
      </section>

      <div className="editor-back">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/app/documents/${publicId}`)}>
          <ArrowLeft size={13} /> Back to document
        </button>
      </div>
    </AppShell>
  )
}
