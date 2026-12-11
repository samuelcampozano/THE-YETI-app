import { useLanguage } from '../i18n/LanguageContext'

export default function FeedSkeleton() {
  const { t } = useLanguage()
  return (
    <div className="feed-grid feed-grid--skeleton" aria-label={t('common.loading')} aria-busy="true">
      {Array.from({ length: 4 }, (_, index) => (
        <article className="feed-skeleton glass-card" key={index} aria-hidden="true">
          <div className="feed-skeleton__photo" />
          <div className="feed-skeleton__body">
            <div className="feed-skeleton__author"><span /><i /></div>
            <div className="feed-skeleton__line" />
            <div className="feed-skeleton__line feed-skeleton__line--short" />
            <div className="feed-skeleton__actions"><i /><i /></div>
          </div>
        </article>
      ))}
    </div>
  )
}
