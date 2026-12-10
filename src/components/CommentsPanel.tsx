import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import { LoaderCircle, Send } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { getYetiIdentity } from '../lib/yetiIdentity'
import { createPurityComment, fetchPurityComments, subscribeToPurityComments } from '../services/commentService'
import type { PurityComment } from '../types/purity'

type Props = {
  actId: string
  onCountChange: (count: number) => void
}

function commentTime(date: string, t: (key: string, values?: Record<string, unknown>) => string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  if (minutes < 1) return t('justNow')
  if (minutes < 60) return t('minutesAgo', { count: minutes })
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? t('hoursAgo', { count: hours }) : t('daysAgo', { count: Math.floor(hours / 24) })
}

export default function CommentsPanel({ actId, onCountChange }: Props) {
  const { t } = useLanguage()
  const [comments, setComments] = useState<PurityComment[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const commentsRef = useRef<PurityComment[]>([])
  const identityRef = useRef(getYetiIdentity())

  const addComment = useCallback((comment: PurityComment) => {
    if (commentsRef.current.some((item) => item.id === comment.id)) return
    const next = [...commentsRef.current, comment].sort((a, b) => a.created_at.localeCompare(b.created_at))
    commentsRef.current = next
    setComments(next)
    onCountChange(next.length)
  }, [onCountChange])

  useEffect(() => {
    let active = true
    setLoading(true)
    const channel = subscribeToPurityComments(actId, (comment) => {
      if (active) addComment(comment)
    })

    void fetchPurityComments(actId).then((initial) => {
      if (!active) return
      const initialIds = new Set(initial.map((comment) => comment.id))
      const next = [...initial, ...commentsRef.current.filter((comment) => !initialIds.has(comment.id))]
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
      commentsRef.current = next
      setComments(next)
      onCountChange(next.length)
      setError('')
    }).catch(() => {
      if (active) setError(t('comments.loadError'))
    }).finally(() => {
      if (active) setLoading(false)
    })

    return () => {
      active = false
      void channel.unsubscribe()
    }
  }, [actId, addComment, onCountChange, t])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    setError('')
    try {
      const comment = await createPurityComment({
        actId,
        authorName: identityRef.current.name,
        authorColor: identityRef.current.color,
        body,
      })
      addComment(comment)
      setDraft('')
    } catch {
      setError(t('comments.sendError'))
    } finally {
      setSending(false)
    }
  }

  return (
      <motion.section
        className="comments-panel"
        aria-label={t('comments.title')}
        initial={{ opacity: 0, height: 0, y: -6 }}
        animate={{ opacity: 1, height: 'auto', y: 0 }}
        exit={{ opacity: 0, height: 0, y: -4 }}
        transition={{ type: 'spring', stiffness: 360, damping: 32 }}
      >
        <h3 className="comments-title">{t('comments.title')}</h3>
        <div className="comments-list" aria-live="polite" aria-busy={loading}>
          {loading && <p className="comments-status"><LoaderCircle className="comments-spinner" size={14} />{t('comments.loading')}</p>}
          {!loading && comments.length === 0 && <p className="comments-status">{t('comments.empty')}</p>}
          {comments.map((comment) => (
            <article className="comment-item" key={comment.id}>
              <span className="comment-avatar" style={{ background: comment.author_color }} aria-hidden="true">
                {comment.author_name.slice(0, 1).toUpperCase()}
              </span>
              <div className="comment-copy">
                <div className="comment-meta">
                  <strong>{comment.author_name}</strong>
                  <time dateTime={comment.created_at}>{commentTime(comment.created_at, t)}</time>
                </div>
                <p>{comment.body}</p>
              </div>
            </article>
          ))}
        </div>
        {error && <p className="comments-error" role="status">{error}</p>}
        <form className="comment-reply" onSubmit={submit}>
          <label className="sr-only" htmlFor={`comment-reply-${actId}`}>{t('comments.inputPlaceholder')}</label>
          <input
            id={`comment-reply-${actId}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, 280))}
            maxLength={280}
            placeholder={t('comments.inputPlaceholder')}
            autoComplete="off"
            disabled={sending}
          />
          <button type="submit" aria-label={t('comments.send')} disabled={!draft.trim() || sending}>
            {sending ? <LoaderCircle className="comments-spinner" size={16} /> : <Send size={16} />}
            <span>{t('comments.send')}</span>
          </button>
        </form>
      </motion.section>
  )
}
