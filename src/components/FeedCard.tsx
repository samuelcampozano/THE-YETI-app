import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import confetti from 'canvas-confetti'
import { Languages, Leaf, MapPin, MessageCircle, Snowflake } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { countPurityComments } from '../services/commentService'
import CommentsPanel from './CommentsPanel'
import PhotoLightbox from './PhotoLightbox'
import ShareButton from './ShareButton'
import './CommentsPanel.css'
import type { Category } from './CategoryBar'
import type { ActTranslations, Language } from '../types/purity'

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
  source_lang?: Language
  translations?: ActTranslations | null
  impact_badges?: Partial<Record<Language, string>> | null
  ai_verified?: boolean
}

type Props = {
  act: FeedAct
  isUpvoted?: boolean
  onUpvote: (id: string) => void
  onLiveComment?: () => void
  onShareToast?: (message: string) => void
}

export function relativeTime(date: string, t: (key: string, values?: Record<string, unknown>) => string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  if (minutes < 1) return t('justNow')
  if (minutes < 60) return t('minutesAgo', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('hoursAgo', { count: hours })
  return t('daysAgo', { count: Math.floor(hours / 24) })
}

export default function FeedCard({ act, isUpvoted = false, onUpvote, onLiveComment, onShareToast }: Props) {
  const { language, t } = useLanguage()
  const [loaded, setLoaded] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentCount, setCommentCount] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [showOriginal, setShowOriginal] = useState(false)
  const initials = act.author_name.slice(0, 1).toUpperCase()
  const canUpvote = !isUpvoted
  const sourceLanguage = act.source_lang || 'es'
  const translatedCaption = act.translations?.[language]
  const translatedLocation = act.translations?.locations?.[language]
  const hasTranslation = Boolean(language !== sourceLanguage && (
    (translatedCaption && translatedCaption !== act.caption)
    || (translatedLocation && translatedLocation !== act.location)
  ))
  const displayedCaption = showOriginal ? act.caption : translatedCaption || act.caption
  const displayedLocation = showOriginal ? act.location : translatedLocation || act.location
  const impactBadge = act.impact_badges?.[language]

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
    <motion.article id={`act-${act.id}`} data-act-id={act.id} className="feed-card glass-card" layout initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .32, ease: 'easeOut' }}>
      <div className="feed-photo-wrap">
        {!loaded && <div className="photo-shimmer" />}
        <button type="button" className="feed-photo-trigger" aria-label={t('lightbox.photoAlt')} onClick={() => setLightboxOpen(true)} style={{ width: '100%', height: '100%', display: 'block', padding: 0, border: 0, background: 'transparent', cursor: 'zoom-in' }}>
          <img className="feed-photo" src={act.image_url} alt={t('lightbox.photoAlt')} loading="lazy" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
        </button>
      </div>
      <div className="feed-body">
        <div className="feed-author-row">
          <span className="avatar-dot" style={{ background: act.author_color || '#BDEBFA' }}>{initials}</span>
          <span><span className="author-name">{act.author_name}</span><span className="author-rank">{t('rank.thawed')}</span></span>
          <time className="feed-time" dateTime={act.created_at}>{relativeTime(act.created_at, t)}</time>
        </div>
        <div className="feed-caption-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={`${language}-${showOriginal}-${displayedCaption}`} className="feed-caption" initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -2 }} transition={{ duration: .16 }} style={{ flex: 1 }}>
              {displayedCaption}
            </motion.p>
          </AnimatePresence>
          {hasTranslation && <button type="button" className="content-language-toggle" aria-label={showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')} title={showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')} onClick={() => setShowOriginal((value) => !value)} style={{ border: 0, background: 'transparent', color: '#6e91a9', padding: 3, flex: 'none' }}>
            <Languages size={14} />
          </button>}
        </div>
        {displayedLocation && <span className="feed-location"><MapPin size={12} />{displayedLocation}</span>}
        {impactBadge && <span className="impact-badge" data-testid="impact-badge" role="note" aria-label={`${t('impact.label')}: ${impactBadge}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, margin: '0 0 12px', padding: '6px 10px', border: '1px solid #b5eadb', borderRadius: 999, background: 'rgba(236, 253, 245, .9)', color: '#15755e', fontSize: 10, fontWeight: 800 }}><Leaf size={12} aria-hidden="true" />{impactBadge}</span>}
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
            <ShareButton actId={act.id} caption={displayedCaption} onToast={onShareToast} />
          </div>
          <span className="pure-count"><Snowflake size={12} /> {act.upvotes.toLocaleString()}</span>
        </div>
        <AnimatePresence initial={false}>
          {commentsOpen && <CommentsPanel key={act.id} actId={act.id} onCountChange={setCommentCount} onLiveComment={onLiveComment} />}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {lightboxOpen && <PhotoLightbox
          key={act.id}
          actId={act.id}
          imageUrl={act.image_url}
          author={act.author_name}
          caption={showOriginal ? act.caption : translatedCaption || act.caption}
          originalCaption={act.caption}
          sourceLanguage={sourceLanguage}
          language={language}
          hasTranslation={hasTranslation}
          showOriginal={showOriginal}
          onToggleOriginal={() => setShowOriginal((value) => !value)}
          location={displayedLocation}
          originalLocation={act.location}
          translatedLocation={translatedLocation}
          impactBadge={impactBadge}
          upvotes={act.upvotes}
          isUpvoted={isUpvoted}
          onUpvote={handleUpvote}
          onClose={() => setLightboxOpen(false)}
        />}
      </AnimatePresence>
    </motion.article>
  )
}
