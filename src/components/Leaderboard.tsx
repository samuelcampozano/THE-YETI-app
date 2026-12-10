import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Trophy } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

export type Leader = { name: string; color?: string | null; points: number; acts?: number }
type Props = { leaders: Leader[] }

const ranks = ['rank.mysticYeti', 'rank.glacier', 'rank.snowball', 'rank.thawed']
function Board({ leaders }: Props) {
  const { t } = useLanguage()
  return <section className="leaderboard glass-card" aria-labelledby="leaderboard-title">
    <h2 className="leader-title" id="leaderboard-title"><Trophy size={17} color="#0EA5E9" /> {t('topYetis')}</h2>
    <p className="leader-subtitle">{t('points')}</p>
    <ol className="leader-list">
      {leaders.slice(0, 5).map((leader, index) => <li className="leader-row" key={leader.name}>
        <span className="leader-place">{index === 0 ? '01' : `0${index + 1}`}</span>
        <span className="leader-avatar" style={{ background: leader.color || '#BDEBFA' }}>{leader.name.slice(0, 1).toUpperCase()}</span>
        <span className="leader-person"><span className="leader-name">{leader.name}</span><span className="leader-rank">{t(ranks[Math.min(index, 3)] as never)}</span></span>
        <span className="leader-points">{leader.points.toLocaleString()}</span>
      </li>)}
      {leaders.length === 0 && <li className="leader-empty">{t('feed.leaderboardEmpty')}</li>}
    </ol>
  </section>
}

export default function Leaderboard({ leaders }: Props) {
  const [open, setOpen] = useState(false)
  const { t } = useLanguage()
  return <>
    <div className="desktop-leader"><Board leaders={leaders} /></div>
    <div className="mobile-leader-toggle">
      <button className="soft-button leader-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{t('topYetis')}<ChevronDown size={16} className={open ? 'turned' : ''} /></button>
      <AnimatePresence>{open && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}><Board leaders={leaders} /></motion.div>}</AnimatePresence>
    </div>
  </>
}
