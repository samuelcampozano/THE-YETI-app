import { Snowflake } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import FeedCard, { type FeedAct } from './FeedCard'

type Props = {
  acts: FeedAct[]
  upvotedIds: Set<string>
  onUpvote: (id: string) => void | Promise<void>
  onLiveComment?: () => void
  onShareToast?: (message: string) => void
  onDelete?: (id: string) => void
}

export default function FeedGrid({ acts, upvotedIds, onUpvote, onLiveComment, onShareToast, onDelete }: Props) {
  const { t } = useLanguage()
  if (acts.length === 0) return <div className="empty-feed glass-card"><Snowflake size={26} color="#0EA5E9" /><h3>{t('feed.emptyTitle')}</h3><p>{t('feed.emptyBody')}</p></div>
  return <div className="feed-grid">{acts.map((act) => <FeedCard key={act.id} act={act} isUpvoted={upvotedIds.has(act.id)} onUpvote={onUpvote} onLiveComment={onLiveComment} onShareToast={onShareToast} onDelete={onDelete} />)}</div>
}
