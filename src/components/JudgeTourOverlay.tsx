import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

type Props = { open: boolean; onClose: () => void }

export default function JudgeTourOverlay({ open, onClose }: Props) {
  const { t } = useLanguage()
  const [step, setStep] = useState(0)
  const finalStep = 4

  useEffect(() => {
    if (open) setStep(0)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const key = step + 1
  return <AnimatePresence>
    {open && <motion.div data-testid="judge-tour-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={backdropStyle}>
      <motion.section role="dialog" aria-modal="true" aria-labelledby="judge-tour-title" initial={{ opacity: 0, y: 18, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: .98 }} transition={{ type: 'spring', stiffness: 360, damping: 30 }} style={cardStyle}>
        <button data-testid="judge-tour-close" type="button" onClick={onClose} aria-label={t('judgeTour.close')} style={closeStyle}><X size={17} /></button>
        <div style={eyebrowStyle}>{t('judgeTour.stepOf', { current: step + 1, total: finalStep + 1 })}</div>
        <div aria-hidden="true" style={progressTrack}><span style={{ display: 'block', width: `${((step + 1) / (finalStep + 1)) * 100}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#38bdf8,#0ea5e9)', transition: 'width .25s ease' }} /></div>
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: .18 }}>
            <h2 id="judge-tour-title" style={titleStyle}>{t(`judgeTour.step${key}Title`)}</h2>
            <p style={bodyStyle}>{t(`judgeTour.step${key}Body`)}</p>
          </motion.div>
        </AnimatePresence>
        <div style={footerStyle}>
          <button data-testid="judge-tour-skip" type="button" className="soft-button" onClick={onClose} style={textButtonStyle}>{t('judgeTour.skip')}</button>
          <div style={{ display: 'flex', gap: 8 }}>
            {step > 0 && <button data-testid="judge-tour-back" type="button" className="soft-button" onClick={() => setStep((value) => Math.max(0, value - 1))} style={secondaryButtonStyle}><ArrowLeft size={14} />{t('judgeTour.back')}</button>}
            <button data-testid="judge-tour-next" type="button" className="button-primary" onClick={() => step === finalStep ? onClose() : setStep((value) => Math.min(finalStep, value + 1))} style={primaryButtonStyle}>{step === finalStep ? t('judgeTour.finish') : <>{t('judgeTour.next')}<ArrowRight size={14} /></>}</button>
          </div>
        </div>
      </motion.section>
    </motion.div>}
  </AnimatePresence>
}

const backdropStyle = { position: 'fixed' as const, inset: 0, zIndex: 65, display: 'grid', placeItems: 'center', padding: 18, background: 'rgba(10,43,65,.34)', backdropFilter: 'blur(6px)' }
const cardStyle = { position: 'relative' as const, width: 'min(100%,500px)', padding: '28px 26px 22px', border: '1px solid #b8e6f8', borderRadius: 26, background: 'rgba(255,255,255,.97)', boxShadow: '0 26px 80px rgba(12,65,96,.26)' }
const closeStyle = { position: 'absolute' as const, right: 14, top: 14, display: 'grid', placeItems: 'center', width: 34, height: 34, border: '1px solid #d3edf8', borderRadius: 999, background: '#fff', color: '#436b83' }
const eyebrowStyle = { marginBottom: 8, color: '#0e94c8', fontSize: 11, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase' as const }
const progressTrack = { height: 5, marginBottom: 23, overflow: 'hidden', borderRadius: 99, background: '#eaf5fa' }
const titleStyle = { margin: '0 32px 9px 0', font: '600 27px Fredoka, sans-serif', lineHeight: 1.12, color: '#0c2d48' }
const bodyStyle = { minHeight: 65, margin: 0, color: '#55758a', fontSize: 14, lineHeight: 1.65 }
const footerStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 23 }
const textButtonStyle = { minHeight: 38, padding: '7px 10px', border: 0, background: 'transparent', color: '#6d899d', fontSize: 11, fontWeight: 800 }
const secondaryButtonStyle = { display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 40, padding: '8px 12px', border: '1px solid #c9e9f7', borderRadius: 999, background: '#fff', color: '#426880', fontSize: 12, fontWeight: 800 }
const primaryButtonStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, padding: '8px 15px', border: 0, borderRadius: 999, background: '#0ea5e9', color: '#fff', fontSize: 12, fontWeight: 800 }
