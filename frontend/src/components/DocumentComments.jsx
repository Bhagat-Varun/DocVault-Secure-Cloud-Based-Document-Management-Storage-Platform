import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Send, Trash2, MessageSquare } from 'lucide-react'
import { useUI } from '../ui'
import { documentsApi } from '../lib/documentsApi'

const POLL_MS = 8000

function timeLabel(value) {
  if (!value) return ''
  const when = new Date(value.endsWith('Z') ? value : `${value}Z`)
  if (Number.isNaN(when.getTime())) return ''
  const diff = Math.max(0, Date.now() - when.getTime())
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export default function DocumentComments({ publicId, documentName }) {
  const { notify } = useUI()
  const [comments, setComments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const listRef = useRef(null)
  const stickToBottom = useRef(true)

  const load = useCallback(
    async ({ quiet = false } = {}) => {
      if (!publicId) return
      if (!quiet) setLoading(true)
      try {
        const rows = await documentsApi.comments(publicId)
        setComments(Array.isArray(rows) ? rows : [])
        setError('')
      } catch (err) {
        if (!quiet) setError(err.message || 'Could not load comments.')
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [publicId],
  )

  useEffect(() => {
    stickToBottom.current = true
    load()
  }, [load])

  useEffect(() => {
    if (!publicId) return undefined
    const timer = window.setInterval(() => load({ quiet: true }), POLL_MS)
    return () => window.clearInterval(timer)
  }, [publicId, load])

  useEffect(() => {
    const node = listRef.current
    if (node && stickToBottom.current) node.scrollTop = node.scrollHeight
  }, [comments])

  function onScroll(event) {
    const node = event.currentTarget
    stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 40
  }

  async function submit(event) {
    event?.preventDefault()
    const text = body.trim()
    if (!text || sending) return
    setSending(true)
    try {
      const created = await documentsApi.addComment(publicId, text)
      stickToBottom.current = true
      setComments((list) => [...list, created])
      setBody('')
    } catch (err) {
      notify(err.message || 'Could not post that comment.')
    } finally {
      setSending(false)
    }
  }

  async function remove(comment) {
    setDeleting(comment.id)
    try {
      await documentsApi.deleteComment(publicId, comment.id)
      setComments((list) => list.filter((item) => item.id !== comment.id))
      notify('Comment deleted')
    } catch (err) {
      notify(err.message || 'Could not delete that comment.')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className="comment-block">
      <div className="comment-thread" ref={listRef} onScroll={onScroll}>
        {loading && (
          <p className="comment-empty">
            <Loader2 size={14} className="spin" /> Loading comments…
          </p>
        )}
        {!loading && error && (
          <p className="comment-empty comment-error">{error}</p>
        )}
        {!loading && !error && comments.length === 0 && (
          <div className="comment-empty">
            <MessageSquare size={18} />
            <strong>No comments yet</strong>
            <span>
              Start the conversation{documentName ? ` on “${documentName}”` : ''}. Everyone with
              access to this document can see it.
            </span>
          </div>
        )}
        {!loading &&
          !error &&
          comments.map((comment) => (
            <article className="comment-item" key={comment.id}>
              <span className="avatar small comment-avatar">{comment.author_initials}</span>
              <div className="comment-body">
                <div className="comment-meta">
                  <strong>{comment.author_name}</strong>
                  {comment.is_mine && <span className="comment-you">You</span>}
                  <time>{timeLabel(comment.created_at)}</time>
                  {comment.can_delete && (
                    <button
                      type="button"
                      className="comment-delete"
                      onClick={() => remove(comment)}
                      disabled={deleting === comment.id}
                      aria-label="Delete comment"
                      title="Delete comment"
                    >
                      {deleting === comment.id ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <Trash2 size={12} />
                      )}
                    </button>
                  )}
                </div>
                <p>{comment.body}</p>
              </div>
            </article>
          ))}
      </div>

      <form className="comment-composer" onSubmit={submit}>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) submit(event)
          }}
          placeholder="Write a comment. Enter to send, Shift + Enter for a new line."
          rows={2}
          maxLength={4000}
          aria-label="Write a comment"
        />
        <div className="comment-composer-foot">
          <span>{body.length}/4000</span>
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={!body.trim() || sending}
          >
            {sending ? <Loader2 size={13} className="spin" /> : <Send size={13} />} Comment
          </button>
        </div>
      </form>
    </div>
  )
}
