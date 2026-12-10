import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import confetti from 'canvas-confetti'
import { MapPin, MessageCircle, Snowflake } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { countPurityComments } from '../services/commentService'
import CommentsPanel from './CommentsPanel'
import './CommentsPanel.css'
import type { Category } from './CategoryBar'

export type FeedAct = {
  id: string
  author_name: string
  author_color?: string | null
  category: Exclude<Category, 'all'>
  caption: string
  location?: string | null
  image_url: string
  upvotes: number
  created_at: string
}

type Props = { act: FeedAct; isUpvoted?: boolean; onUpvote: (id: string) => void }

export function relativeTime(date: string, t: (key: string, values?: Record<string, unknown>) => string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  if (minutes < 1) return t('justNow')
  if (minutes < 60) return t('minutesAgo', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('hoursAgo', { count: hours })
  return t('daysAgo', { count: Math.floor(hours / 24) })
}

export default function FeedCard({ act, isUpvoted = false, onUpvote }: Props) {
  const { t } = useLanguage()
  const [loaded, setLoaded] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentCount, setCommentCount] = useState(0)
  const initials = act.author_name.slice(0, 1).toUpperCase()
  const canUpvote = !isUpvoted

  useEffect(() => {
    let active = true
    void countPurityComments(act.id).then((count) => {
      if (active) setCommentCount(count)
    }).catch(() => undefined)
    return () => { active = false }
  }, [act.id])

  const handleUpvote = () => {
    if (!canUpvote) return
    onUpvote(act.id)
    void confetti({ particleCount: 13, spread: 34, startVelocity: 18, gravity: 1.1, scalar: .65, origin: { x: .72, y: .78 }, colors: ['#38BDF8', '#BAE6FD', '#FFFFFF'] })
  }
  return (
    <motion.article className="feed-card glass-card" layout initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .32, ease: 'easeOut' }}>
      <div className="feed-photo-wrap">
        {!loaded && <div className="photo-shimmer" />}
        <img className="feed-photo" src={act.image_url} alt={act.caption} loading="lazy" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
      </div>
      <div className="feed-body">
        <div className="feed-author-row">
          <span className="avatar-dot" style={{ background: act.author_color || '#BDEBFA' }}>{initials}</span>
          <span><span className="author-name">{act.author_name}</span><span className="author-rank">{t('rank.thawed')}</span></span>
          <time className="feed-time" dateTime={act.created_at}>{relativeTime(act.created_at, t)}</time>
        </div>
        <p className="feed-caption">{act.caption}</p>
        {act.location && <span className="feed-location"><MapPin size={12} />{act.location}</span>}
        <div className="feed-actions">
          <div className="feed-action-buttons">
            <button type="button" className={`soft-button pure-button ${isUpvoted ? 'selected' : ''}`} aria-pressed={isUpvoted} onClick={handleUpvote}>
              <Snowflake size={15} fill={isUpvoted ? 'currentColor' : 'none'} />{isUpvoted ? t('pure') : t('stayPure')}
            </button>
            <button
              type="button"
              className="soft-button comments-toggle"
              aria-expanded={commentsOpen}
              aria-label={`${t('comments.open')}: ${commentCount}`}
              onClick={() => setCommentsOpen((open) => !open)}
            >
              <MessageCircle size={14} />{t('comments.button')}<span>{commentCount}</span>
            </button>
          </div>
          <span className="pure-count"><Snowflake size={12} /> {act.upvotes.toLocaleString()}</span>
        </div>
        <AnimatePresence initial={false}>
          {commentsOpen && <CommentsPanel key={act.id} actId={act.id} onCountChange={setCommentCount} />}
        </AnimatePresence>
      </div>
    </motion.article>
  )
}
