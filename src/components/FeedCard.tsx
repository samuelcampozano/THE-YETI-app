import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import confetti from 'canvas-confetti'
import { Languages, Leaf, MapPin, MessageCircle, ShieldCheck, Snowflake, Trash2 } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { countPurityComments } from '../services/commentService'
import { deletePurityAct } from '../services/purityService'
import { useAuth } from '../contexts/AuthContext'
import { requireSupabase } from '../lib/supabase'
import CommentsPanel from './CommentsPanel'
import PhotoLightbox from './PhotoLightbox'
import ShareButton from './ShareButton'
import ProofDetailsModal from './ProofDetailsModal'
import './CommentsPanel.css'
import type { Category } from './CategoryBar'
import type { ActTranslations, Language } from '../types/purity'

export type FeedAct = {
  id: string
  author_name: string
  author_color: string
  wallet_address: string | null
  category: Exclude<Category, 'all'>
  caption: string
  location: string | null
  image_url: string
  upvotes: number
  created_at: string
  source_lang: Language
  translations: ActTranslations | null
  impact_badges?: Partial<Record<Language, string>> | null
  ai_verified?: boolean
  user_id?: string | null
  proof_sha256?: string | null
  walrus_blob_id: string | null
  sui_tx_digest: string | null
}

type Props = {
  act: FeedAct
  imagePriority?: boolean
  isUpvoted?: boolean
  onUpvote: (id: string) => void | Promise<void>
  onLiveComment?: () => void
  onShareToast?: (message: string) => void
  onDelete?: (id: string) => void
}

export function relativeTime(date: string, t: (key: string, values?: Record<string, unknown>) => string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  if (minutes < 1) return t('justNow')
  if (minutes < 60) return t('minutesAgo', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('hoursAgo', { count: hours })
  return t('daysAgo', { count: Math.floor(hours / 24) })
}

export default function FeedCard({ act, imagePriority = false, isUpvoted = false, onUpvote, onLiveComment, onShareToast, onDelete }: Props) {
  const { language, t } = useLanguage()
  const { user, likedActIds, loading: authLoading, openAuthModal } = useAuth()
  const [loaded, setLoaded] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentCount, setCommentCount] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [proofOpen, setProofOpen] = useState(false)
  const [showOriginal, setShowOriginal] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [upvoting, setUpvoting] = useState(false)
  const [optimisticVote, setOptimisticVote] = useState<{ liked: boolean; count: number } | null>(null)
  const [authorSuiAddress, setAuthorSuiAddress] = useState<string | null>(null)
  const [authorSuiNetwork, setAuthorSuiNetwork] = useState<'testnet' | 'mainnet' | undefined>(undefined)
  const resumeUpvote = useRef(false)
  const initials = act.author_name.slice(0, 1).toUpperCase()
  const hasLiked = user && !authLoading ? likedActIds.has(act.id) : isUpvoted
  const displayedVote = optimisticVote ?? { liked: Boolean(hasLiked), count: act.upvotes }
  const deepLinked = new URLSearchParams(window.location.search).get('act') === act.id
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
  const proofAvailable = Boolean(act.ai_verified && act.proof_sha256)

  useEffect(() => {
    let active = true
    void countPurityComments(act.id).then((count) => {
      if (active) setCommentCount(count)
    }).catch(() => undefined)
    return () => { active = false }
  }, [act.id])

  useEffect(() => {
    if (optimisticVote && optimisticVote.count === act.upvotes && optimisticVote.liked === Boolean(hasLiked)) {
      setOptimisticVote(null)
    }
  }, [act.upvotes, hasLiked, optimisticVote])

  useEffect(() => {
    let active = true
    setAuthorSuiAddress(null)
    setAuthorSuiNetwork(undefined)
    if (!act.user_id) return () => { active = false }
    void (async () => {
      try {
        const { data } = await requireSupabase().from('yeti_profiles').select('sui_address,sui_network').eq('id', act.user_id).maybeSingle()
        if (!active || typeof data?.sui_address !== 'string') return
        setAuthorSuiAddress(data.sui_address)
        setAuthorSuiNetwork(data.sui_network === 'mainnet' ? 'mainnet' : 'testnet')
      } catch {
        // Wallet tipping stays hidden when a public profile lookup is unavailable.
      }
    })()
    return () => { active = false }
  }, [act.user_id])

  useEffect(() => {
    if (!user || !resumeUpvote.current) return
    resumeUpvote.current = false
    const previous = { liked: Boolean(hasLiked), count: act.upvotes }
    setOptimisticVote({ liked: !previous.liked, count: Math.max(0, previous.count + (previous.liked ? -1 : 1)) })
    setUpvoting(true)
    void Promise.resolve(onUpvote(act.id)).catch(() => setOptimisticVote(previous)).finally(() => setUpvoting(false))
  }, [act.id, onUpvote, user])

  const handleUpvote = () => {
    if (!user) {
      resumeUpvote.current = true
      openAuthModal('upvote')
      return
    }
    if (upvoting) return
    const previous = displayedVote
    const next = { liked: !previous.liked, count: Math.max(0, previous.count + (previous.liked ? -1 : 1)) }
    setOptimisticVote(next)
    setUpvoting(true)
    void Promise.resolve(onUpvote(act.id)).catch(() => setOptimisticVote(previous)).finally(() => setUpvoting(false))
    if (!previous.liked) void confetti({ particleCount: 13, spread: 34, startVelocity: 18, gravity: 1.1, scalar: .65, origin: { x: .72, y: .78 }, colors: ['#38BDF8', '#BAE6FD', '#FFFFFF'] })
  }

  const handleDelete = async () => {
    if (!user || act.user_id !== user.id || deleting) return
    if (!window.confirm(t('feed.confirmDelete'))) return
    setDeleting(true)
    try {
      await deletePurityAct(act.id)
      setDeleted(true)
      onDelete?.(act.id)
    } catch {
      setDeleting(false)
    }
  }

  if (deleted) return null
  return (
    <motion.article id={`act-${act.id}`} data-act-id={act.id} className={`feed-card glass-card${deepLinked ? ' deep-link-target' : ''}`} layout initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0, boxShadow: deepLinked ? '0 0 0 4px rgba(14,165,233,.25), 0 16px 42px rgba(56,142,190,.16)' : '0 0 0 0 rgba(14,165,233,0)' }} transition={{ duration: .32, ease: 'easeOut' }}>
      <div className="feed-photo-wrap">
        {!loaded && <div className="photo-shimmer" />}
        <button type="button" className="feed-photo-trigger" aria-label={t('lightbox.photoAlt')} onClick={() => setLightboxOpen(true)} style={{ width: '100%', height: '100%', display: 'block', padding: 0, border: 0, background: 'transparent', cursor: 'zoom-in' }}>
          <img className="feed-photo" src={act.image_url} alt={t('lightbox.photoAlt')} width="1200" height="976" loading={imagePriority ? 'eager' : 'lazy'} fetchPriority={imagePriority ? 'high' : 'auto'} decoding="async" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
        </button>
      </div>
      <div className="feed-body">
        <div className="feed-author-row">
          <span className="avatar-dot" style={{ background: act.author_color || '#BDEBFA' }}>{initials}</span>
          <span><span className="author-name">{act.author_name}</span><span className="author-rank">{t('rank.thawed')}</span></span>
          <time className="feed-time" dateTime={act.created_at}>{relativeTime(act.created_at, t)}</time>
          {user && act.user_id === user.id && <button type="button" onClick={() => void handleDelete()} disabled={deleting} aria-label={t('feed.deletePost')} title={t('feed.deletePost')} style={{ border: 0, background: 'transparent', color: '#7893A5', padding: 4 }}><Trash2 size={14} /></button>}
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
        {proofAvailable && <button type="button" data-testid="proof-details-trigger" onClick={() => setProofOpen(true)} aria-label={t('sui.proofTitle')} title={t('sui.proofTitle')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, margin: '0 0 12px 6px', padding: '6px 10px', border: '1px solid #CDEAF7', borderRadius: 999, background: 'rgba(240,249,255,.9)', color: '#087CAD', fontSize: 10, fontWeight: 800 }}><ShieldCheck size={12} aria-hidden="true" />{t('sui.proofVerified')}</button>}
        <div className="feed-actions">
          <div className="feed-action-buttons">
            <button type="button" data-testid="feed-upvote" className={`soft-button pure-button ${displayedVote.liked ? 'selected' : ''}`} aria-pressed={displayedVote.liked} onClick={handleUpvote} disabled={upvoting}>
              <motion.span animate={{ scale: upvoting ? [1, 1.35, 1] : 1 }} transition={{ duration: .3 }} style={{ display: 'inline-flex' }}><Snowflake size={15} fill={displayedVote.liked ? 'currentColor' : 'none'} /></motion.span>{displayedVote.liked ? t('pure') : t('stayPure')}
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
          <span className="pure-count"><Snowflake size={12} /> {displayedVote.count.toLocaleString()}</span>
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
          upvotes={displayedVote.count}
          isUpvoted={displayedVote.liked}
          onUpvote={handleUpvote}
          onClose={() => setLightboxOpen(false)}
        />}
      </AnimatePresence>
      <ProofDetailsModal
        open={proofOpen}
        onClose={() => setProofOpen(false)}
        act={act}
        proofSha256={act.proof_sha256}
        impactBadge={impactBadge}
        walrusBlobId={act.walrus_blob_id}
        suiTxDigest={act.sui_tx_digest}
        network={authorSuiNetwork}
        authorSuiAddress={authorSuiAddress}
        verified={act.ai_verified === true}
        upvotes={displayedVote.count}
        isUpvoted={displayedVote.liked}
        onUpvote={handleUpvote}
        actId={act.id}
        category={act.category}
      />
    </motion.article>
  )
}
