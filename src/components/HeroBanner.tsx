import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { Plus, Snowflake, Sparkles } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import YetiMascot from './YetiMascot'
import OnChainLedgerModal from './OnChainLedgerModal'

type Props = { acts: number; verifications: number; onPost: () => void; celebrationKey?: number }

function RollingNumber({ value }: { value: number }) {
  const reduced = useReducedMotion()
  return <AnimatePresence mode="popLayout" initial={false}><motion.strong key={value} initial={reduced ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={reduced ? undefined : { y: -10, opacity: 0 }} transition={{ type: 'spring', stiffness: 360, damping: 28 }}>{value.toLocaleString()}</motion.strong></AnimatePresence>
}

export default function HeroBanner({ acts, verifications, onPost, celebrationKey }: Props) {
  const { t } = useLanguage()
  const [celebrating, setCelebrating] = useState(false)

  useEffect(() => {
    if (celebrationKey === undefined || celebrationKey === 0) return
    setCelebrating(true)
    const timeout = window.setTimeout(() => setCelebrating(false), 1100)
    return () => window.clearTimeout(timeout)
  }, [celebrationKey])

  return (
    <section className="hero-banner" aria-labelledby="hero-title">
      <div className="hero-copy">
        <div className="hero-eyebrow"><img src="./yeti-logo.png" alt="" width="24" height="24" style={{ width: 24, height: 24, objectFit: 'cover', borderRadius: 8 }} /><Sparkles size={14} />{t('globalPurity')}</div>
        <h1 id="hero-title" className="hero-title">{t('hero.title')}</h1>
        <div className="hero-stats" aria-live="polite" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div className="hero-stat"><RollingNumber value={acts} /><span>{t('acts')}</span></div>
          <span className="hero-divider" />
          <div className="hero-stat"><RollingNumber value={verifications} /><span>{t('verifications')}</span></div>
          <OnChainLedgerModal compact />
        </div>
        <button type="button" className="primary-button hero-cta" onClick={onPost}><Plus size={18} strokeWidth={3} />{t('postPurity')}</button>
      </div>
      <div className="hero-mascot"><YetiMascot state={celebrating ? 'happy' : 'idle'} label={t('yetiMascot')} /></div>
      <div className="hero-orbit" aria-hidden="true"><Snowflake size={17} /><Snowflake size={12} /></div>
    </section>
  )
}
