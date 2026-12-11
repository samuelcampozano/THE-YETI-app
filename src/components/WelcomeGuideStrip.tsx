import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

const storageKey = 'yetipure-welcome-guide-dismissed-v1'

export default function WelcomeGuideStrip() {
  const { t } = useLanguage()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    try { setVisible(window.localStorage.getItem(storageKey) !== '1') }
    catch { setVisible(true) }
  }, [])

  const dismiss = () => {
    setVisible(false)
    try { window.localStorage.setItem(storageKey, '1') } catch { /* Keep the guide dismissed for this visit. */ }
  }

  return (
    <AnimatePresence initial={false}>
      {visible && <motion.aside
        aria-label={t('welcome.title')}
        initial={{ opacity: 0, y: -7, height: 0 }}
        animate={{ opacity: 1, y: 0, height: 'auto' }}
        exit={{ opacity: 0, y: -5, height: 0 }}
        transition={{ duration: 0.2 }}
        style={{ overflow: 'hidden', margin: '0 auto 15px', maxWidth: 1110 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 13px', border: '1px solid #CBEAF7', borderRadius: 17, background: 'rgba(255,255,255,.78)', boxShadow: '0 8px 24px rgba(45,119,153,.07)' }}>
          <strong style={{ flexShrink: 0, color: '#0C5579', fontSize: 12 }}>{t('welcome.title')}</strong>
          <ol className="welcome-guide-list" style={{ display: 'flex', alignItems: 'center', gap: '8px 15px', flex: 1, margin: 0, padding: 0, listStyle: 'none', color: '#476B8A', fontSize: 11, lineHeight: 1.4 }}>
            {(['browse', 'join', 'proofs'] as const).map((key, index) => <li key={key} style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', flex: '0 0 19px', width: 19, height: 19, borderRadius: '50%', background: '#E0F2FE', color: '#087CAD', fontSize: 10, fontWeight: 800 }}>{index + 1}</span>
              <span>{t(`welcome.${key}`)}</span>
            </li>)}
          </ol>
          <button type="button" onClick={dismiss} aria-label={t('welcome.dismiss')} style={{ display: 'grid', placeItems: 'center', flex: '0 0 30px', width: 30, height: 30, border: '1px solid #D6EDF7', borderRadius: '50%', background: '#fff', color: '#55758B' }}>
            <X size={15} />
          </button>
        </div>
        <style>{`@media(max-width:760px){.welcome-guide-list{flex-wrap:wrap}.welcome-guide-list li{flex-basis:calc(50% - 8px)}}@media(max-width:480px){.welcome-guide-list li{flex-basis:100%}}`}</style>
      </motion.aside>}
    </AnimatePresence>
  )
}
