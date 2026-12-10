import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import { Languages, LoaderCircle, Send, Trash2 } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useLanguage } from '../i18n/LanguageContext'
import { getYetiIdentity } from '../lib/yetiIdentity'
import { createPurityComment, deletePurityComment, fetchPurityComments, subscribeToPurityComments } from '../services/commentService'
import { PurityServiceError } from '../services/purityService'
import type { PurityComment } from '../types/purity'

type Props = {
  actId: string
  onCountChange: (count: number) => void
  onLiveComment?: () => void
}

function commentTime(date: string, t: (key: string, values?: Record<string, unknown>) => string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  if (minutes < 1) return t('justNow')
  if (minutes < 60) return t('minutesAgo', { count: minutes })
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? t('hoursAgo', { count: hours }) : t('daysAgo', { count: Math.floor(hours / 24) })
}

function localeCount(values: Record<string, string> | null | undefined) {
  return ['es', 'en', 'fr', 'pt'].filter((language) => Boolean(values?.[language]?.trim())).length
}

function mergeComment(current: PurityComment, incoming: PurityComment): PurityComment {
  const currentTranslations = current.translations ?? {}
  const incomingTranslations = incoming.translations ?? {}
  const currentIsRicher = localeCount(currentTranslations) > localeCount(incomingTranslations)
  const translations = currentIsRicher
    ? { ...incomingTranslations, ...currentTranslations }
    : { ...currentTranslations, ...incomingTranslations }
  return { ...current, ...incoming, translations }
}

export default function CommentsPanel({ actId, onCountChange, onLiveComment }: Props) {
  const { language, t } = useLanguage()
  const { user, profile, openAuthModal, refreshQuota } = useAuth()
  const [comments, setComments] = useState<PurityComment[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [originalCommentIds, setOriginalCommentIds] = useState<Set<string>>(() => new Set())
  const commentsRef = useRef<PurityComment[]>([])
  const identityRef = useRef(getYetiIdentity())
  const onLiveCommentRef = useRef(onLiveComment)
  const pendingComment = useRef<string | null>(null)

  useEffect(() => { onLiveCommentRef.current = onLiveComment }, [onLiveComment])

  const addComment = useCallback((comment: PurityComment) => {
    const existing = commentsRef.current.find((item) => item.id === comment.id)
    const next = existing
      ? commentsRef.current.map((item) => item.id === comment.id ? mergeComment(item, comment) : item)
      : [...commentsRef.current, comment]
    next.sort((a, b) => a.created_at.localeCompare(b.created_at))
    commentsRef.current = next
    setComments(next)
    onCountChange(next.length)
  }, [onCountChange])

  useEffect(() => {
    let active = true
    setLoading(true)
    const channel = subscribeToPurityComments(actId, (comment) => {
      if (!active) return
      addComment(comment)
      if (comment.author_name !== identityRef.current.name) onLiveCommentRef.current?.()
    }, (comment) => {
      if (active) addComment(comment)
    })

    void fetchPurityComments(actId).then((initial) => {
      if (!active) return
      const byId = new Map(initial.map((comment) => [comment.id, comment]))
      for (const comment of commentsRef.current) {
        const initialComment = byId.get(comment.id)
        byId.set(comment.id, initialComment ? mergeComment(initialComment, comment) : comment)
      }
      const next = [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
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
    if (!user) {
      pendingComment.current = body
      openAuthModal('comment')
      return
    }
    await sendComment(body)
  }

  const sendComment = async (body: string) => {
    if (!user || sending) return
    setSending(true)
    setError('')
    try {
      const comment = await createPurityComment({
        actId,
        authorName: profile?.handle ?? identityRef.current.name,
        authorColor: profile?.avatar_color ?? identityRef.current.color,
        body,
        sourceLang: language,
      })
      addComment(comment)
      setDraft('')
      pendingComment.current = null
      void refreshQuota().catch(() => undefined)
    } catch (reason) {
      pendingComment.current = null
      setError(reason instanceof PurityServiceError && reason.message
        ? reason.message
        : t('comments.sendError'))
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    if (!user || !pendingComment.current || sending) return
    const body = pendingComment.current
    void sendComment(body)
  }, [user, sending])

  const removeComment = async (commentId: string) => {
    if (!window.confirm(t('comments.deleteConfirm'))) return
    try {
      await deletePurityComment(commentId)
      const next = commentsRef.current.filter((comment) => comment.id !== commentId)
      commentsRef.current = next
      setComments(next)
      onCountChange(next.length)
    } catch {
      setError(t('comments.deleteError'))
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
            <article className="comment-item" key={comment.id} data-comment-id={comment.id}>
              <span className="comment-avatar" style={{ background: comment.author_color }} aria-hidden="true">
                {comment.author_name.slice(0, 1).toUpperCase()}
              </span>
              <div className="comment-copy">
                <div className="comment-meta">
                  <strong>{comment.author_name}</strong>
                  <time dateTime={comment.created_at}>{commentTime(comment.created_at, t)}</time>
                  {user && comment.user_id === user.id && <button type="button" className="comment-delete" aria-label={t('comments.delete')} title={t('comments.delete')} onClick={() => void removeComment(comment.id)}><Trash2 size={13} /></button>}
                </div>
                {(() => {
                  const sourceLanguage = comment.source_lang || 'es'
                  const translatedBody = comment.translations?.[language]
                  const canTranslate = Boolean(translatedBody && language !== sourceLanguage && translatedBody !== comment.body)
                  const showOriginal = originalCommentIds.has(comment.id)
                  const displayedBody = showOriginal ? comment.body : translatedBody || comment.body
                  return <div style={{ display: 'flex', alignItems: 'flex-start', gap: 5 }}>
                    <motion.p key={`${language}-${showOriginal}-${displayedBody}`} initial={{ opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .15 }} style={{ flex: 1 }}>{displayedBody}</motion.p>
                    {canTranslate && <button className="content-language-toggle" type="button" aria-label={showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')} title={showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')} onClick={() => setOriginalCommentIds((current) => {
                      const next = new Set(current)
                      if (next.has(comment.id)) next.delete(comment.id)
                      else next.add(comment.id)
                      return next
                    })} style={{ border: 0, background: 'transparent', color: '#6e91a9', padding: 3, flex: 'none' }}><Languages size={13} /></button>}
                  </div>
                })()}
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
            <button type="submit" aria-label={t('comments.send')} data-testid="comment-send" disabled={!draft.trim() || sending}>
            {sending ? <LoaderCircle className="comments-spinner" size={16} /> : <Send size={16} />}
            <span>{t('comments.send')}</span>
          </button>
        </form>
      </motion.section>
  )
}
