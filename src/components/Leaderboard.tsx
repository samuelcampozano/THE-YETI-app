import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Trophy } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

export type Leader = { name: string; color?: string | null; points: number; acts?: number }
type Props = {
  leaders: Leader[]
  activeYeti?: string | null
  onSelectYeti?: (name: string) => void
  onClearFilter?: () => void
}

const ranks = ['rank.mysticYeti', 'rank.glacier', 'rank.snowball', 'rank.thawed']
function Board({ leaders, activeYeti, onSelectYeti, onClearFilter }: Props) {
  const { t } = useLanguage()
  return <section className="leaderboard glass-card" aria-labelledby="leaderboard-title">
    <h2 className="leader-title" id="leaderboard-title"><Trophy size={17} color="#0EA5E9" /> {t('topYetis')}</h2>
    <p className="leader-subtitle">{t('points')}</p>
    {activeYeti && onClearFilter && <button className="soft-button leader-filter-clear" data-testid="leader-filter-clear" type="button" onClick={onClearFilter} style={{ margin: '0 0 8px', padding: '6px 10px', borderRadius: 999, color: '#087cad', fontSize: 10, fontWeight: 800 }}>
      {activeYeti} · {t('leaderboard.clearFilter')}
    </button>}
    <ol className="leader-list">
      {leaders.slice(0, 10).map((leader, index) => <li className="leader-row" key={leader.name}>
        <button type="button" className="leader-row-button" data-testid="leaderboard-yeti" aria-label={t('leaderboard.filterBy', { name: leader.name })} aria-pressed={activeYeti === leader.name} onClick={() => onSelectYeti?.(leader.name)} style={{ width: '100%', minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: activeYeti === leader.name ? '5px 6px' : '0 6px', border: 0, borderRadius: 11, background: activeYeti === leader.name ? '#E2F7FF' : 'transparent', color: 'inherit', textAlign: 'left' }}>
          <span className="leader-place">{index === 0 ? '01' : `0${index + 1}`}</span>
          <span className="leader-avatar" style={{ background: leader.color || '#BDEBFA' }}>{leader.name.slice(0, 1).toUpperCase()}</span>
          <span className="leader-person"><span className="leader-name">{leader.name}</span><span className="leader-rank">{t(ranks[Math.min(index, 3)] as never)}</span></span>
          <span className="leader-points">{leader.points.toLocaleString()}</span>
        </button>
      </li>)}
      {leaders.length === 0 && <li className="leader-empty">{t('feed.leaderboardEmpty')}</li>}
    </ol>
  </section>
}

export default function Leaderboard({ leaders, activeYeti = null, onSelectYeti, onClearFilter }: Props) {
  const [open, setOpen] = useState(false)
  const { t } = useLanguage()
  return <>
    <div className="desktop-leader"><Board leaders={leaders} activeYeti={activeYeti} onSelectYeti={onSelectYeti} onClearFilter={onClearFilter} /></div>
    <div className="mobile-leader-toggle">
      <button className="soft-button leader-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{t('topYetis')}<ChevronDown size={16} className={open ? 'turned' : ''} /></button>
      <AnimatePresence>{open && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}><Board leaders={leaders} activeYeti={activeYeti} onSelectYeti={onSelectYeti} onClearFilter={onClearFilter} /></motion.div>}</AnimatePresence>
    </div>
  </>
}
