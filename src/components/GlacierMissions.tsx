import { motion } from 'framer-motion'
import { Droplets, Recycle, Waves } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { PurityAct, PurityCategory } from '../types/purity'

type Mission = { id: 'coastal' | 'waste' | 'care'; category: PurityCategory; icon: typeof Waves; color: string }
const missions: Mission[] = [
  { id: 'coastal', category: 'beach_street', icon: Waves, color: '#0ea5e9' },
  { id: 'waste', category: 'zero_waste', icon: Recycle, color: '#10b981' },
  { id: 'care', category: 'good_deed', icon: Droplets, color: '#6366f1' },
]

type Props = { acts: PurityAct[]; activeCategory: string; onSelect: (category: PurityCategory) => void }

export default function GlacierMissions({ acts, activeCategory, onSelect }: Props) {
  const { t } = useLanguage()
  return (
    <section data-testid="glacier-missions" aria-label={t('missions.title')} style={containerStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
        <h2 style={{ margin: 0, font: '600 17px Fredoka, sans-serif', color: '#0c2d48' }}>{t('missions.title')}</h2>
        <span style={{ color: '#7893a6', fontSize: 10, fontWeight: 700 }}>{acts.length}</span>
      </div>
      <div className="glacier-mission-list" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
        {missions.map(({ id, category, icon: Icon, color }) => {
          const count = acts.filter((act) => act.category === category).length
          const progress = Math.min(100, Math.round((count / 6) * 100))
          const selected = activeCategory === category
          return <button key={id} type="button" data-testid="glacier-mission-chip" data-mission={id} aria-label={t('missions.filter', { mission: t(`missions.${id}`) })} aria-pressed={selected} onClick={() => onSelect(category)} style={{ ...missionStyle, borderColor: selected ? color : '#cceaf7', boxShadow: selected ? `0 5px 16px ${color}22` : undefined }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, color: '#365f77', fontSize: 10, fontWeight: 800 }}><Icon size={14} color={color} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t(`missions.${id}`)}</span></span><strong style={{ color }}>{count}</strong></span>
            <span aria-hidden="true" style={trackStyle}><motion.span initial={false} animate={{ width: `${progress}%` }} transition={{ duration: .45, ease: 'easeOut' }} style={{ display: 'block', height: '100%', borderRadius: 99, background: `linear-gradient(90deg,${color}99,${color})` }} /></span>
            <span style={{ display: 'block', marginTop: 4, textAlign: 'left', color: '#7994a6', fontSize: 9 }}>{t('missions.progress', { count })}</span>
          </button>
        })}
      </div>
    </section>
  )
}

const containerStyle = { margin: '0 0 12px', padding: '12px 14px', border: '1px solid #c5e9fb', borderRadius: 20, background: 'rgba(255,255,255,.76)' } as const
const missionStyle = { minWidth: 0, padding: '9px 10px 8px', textAlign: 'left' as const, border: '1px solid #cceaf7', borderRadius: 14, background: 'rgba(255,255,255,.92)', cursor: 'pointer' } as const
const trackStyle = { display: 'block', height: 4, marginTop: 8, overflow: 'hidden', borderRadius: 99, background: '#e9f5fa' } as const
