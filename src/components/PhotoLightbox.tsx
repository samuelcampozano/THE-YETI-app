import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { Leaf, MapPin, Snowflake, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

type Props = {
  actId: string
  imageUrl: string
  author: string
  caption: string
  originalCaption: string
  sourceLanguage: string
  language: string
  hasTranslation: boolean
  showOriginal: boolean
  onToggleOriginal: () => void
  location?: string | null
  originalLocation?: string | null
  translatedLocation?: string | null
  impactBadge?: string | null
  upvotes: number
  isUpvoted: boolean
  onUpvote: () => void
  onClose: () => void
}

export default function PhotoLightbox({
  actId, imageUrl, author, caption, originalCaption, sourceLanguage, language,
  hasTranslation, showOriginal, onToggleOriginal, location, originalLocation, translatedLocation, upvotes, isUpvoted, onUpvote, onClose,
  impactBadge,
}: Props) {
  const { t } = useLanguage()
  const reducedMotion = useReducedMotion()
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', dismiss)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', dismiss)
    }
  }, [onClose])

  const displayedCaption = showOriginal ? originalCaption : caption
  const displayedLocation = showOriginal ? originalLocation : translatedLocation || location
  return createPortal(
    <motion.div
      className="photo-lightbox-backdrop"
      data-testid="photo-lightbox"
      role="presentation"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reducedMotion ? 0 : .18 }}
      style={{ position: 'fixed', zIndex: 60, inset: 0, display: 'grid', placeItems: 'center', padding: 18, background: 'rgba(8, 38, 62, .56)', backdropFilter: 'blur(11px)' }}
    >
      <motion.section
        className="photo-lightbox glass-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('lightbox.photoAlt')}
        onClick={(event) => event.stopPropagation()}
        initial={reducedMotion ? false : { opacity: 0, scale: .94, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: .96, y: 10 }}
        transition={{ type: 'spring', stiffness: 310, damping: 28 }}
        style={{ position: 'relative', width: 'min(100%, 980px)', maxHeight: 'min(94dvh, 980px)', overflow: 'auto', borderRadius: 26, background: 'rgba(255,255,255,.97)', border: '1px solid #BAE6FD', boxShadow: '0 30px 90px rgba(4,30,50,.35)' }}
      >
        <button ref={closeRef} className="soft-button" data-testid="lightbox-close" type="button" aria-label={t('lightbox.close')} onClick={onClose} style={{ position: 'absolute', zIndex: 1, top: 12, right: 12, width: 40, height: 40, display: 'grid', placeItems: 'center', padding: 0, borderRadius: '50%', background: 'rgba(255,255,255,.92)', border: '1px solid #BAE6FD', color: '#164764' }}>
          <X size={19} />
        </button>
        <img src={imageUrl} alt={t('lightbox.photoAlt')} data-act-id={actId} style={{ display: 'block', width: '100%', maxHeight: '72dvh', objectFit: 'contain', background: '#e8f7fd', borderRadius: '25px 25px 0 0' }} />
        <div style={{ padding: '18px clamp(16px, 4vw, 30px) 22px' }}>
          <p style={{ margin: '0 0 7px', color: '#1689ba', fontSize: 12, fontWeight: 800 }}>{author}</p>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <motion.p key={`${language}-${showOriginal}-${displayedCaption}`} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .16 }} style={{ flex: 1, margin: 0, color: '#0c2d48', fontSize: 16, lineHeight: 1.55 }}>{displayedCaption}</motion.p>
            {hasTranslation && <button className="content-language-toggle" type="button" aria-label={showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')} title={showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')} onClick={onToggleOriginal} style={{ border: 0, background: 'transparent', color: '#6e91a9', padding: 3 }}>
              <span className="sr-only">{showOriginal ? t('translation.showTranslated') : t('translation.showOriginal')}</span>
              <span aria-hidden="true">{showOriginal ? sourceLanguage.toUpperCase() : language.toUpperCase()}</span>
            </button>}
          </div>
          {displayedLocation && <p style={{ display: 'flex', alignItems: 'center', gap: 5, margin: '12px 0 16px', color: '#6e91a9', fontSize: 12 }}><MapPin size={14} />{displayedLocation}</p>}
          {impactBadge && <p className="impact-badge photo-impact-badge" data-testid="impact-badge" role="note" aria-label={`${t('impact.label')}: ${impactBadge}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, margin: '0 0 16px', padding: '7px 11px', border: '1px solid #b5eadb', borderRadius: 999, background: 'rgba(236, 253, 245, .95)', color: '#15755e', fontSize: 11, fontWeight: 800 }}><Leaf size={13} aria-hidden="true" />{impactBadge}</p>}
          <button type="button" className={`soft-button pure-button ${isUpvoted ? 'selected' : ''}`} aria-pressed={isUpvoted} disabled={isUpvoted} onClick={onUpvote}>
            <Snowflake size={16} fill={isUpvoted ? 'currentColor' : 'none'} />{isUpvoted ? t('pure') : t('stayPure')}<span className="pure-count">{upvotes.toLocaleString()}</span>
          </button>
        </div>
      </motion.section>
    </motion.div>,
    document.body,
  )
}
