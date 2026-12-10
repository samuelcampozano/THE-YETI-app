import { Plus, Snowflake } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

type Props = { onPost: () => void }

export default function Navbar({ onPost }: Props) {
  const { language, setLanguage, t } = useLanguage()
  return (
    <header className="navbar">
      <a href="#top" className="brand-lockup" aria-label={t('brand')}>
        <span className="brand-mark"><Snowflake size={24} strokeWidth={2.6} color="#0EA5E9" /></span>
        <span>YetiPure</span>
      </a>
      <div className="nav-actions">
        <span className="live-mark"><i className="live-dot" />{t('live')}</span>
        <div className="lang-switch" role="group" aria-label={t('language')}>
          {(['es', 'en', 'fr', 'pt'] as const).map((code) => (
            <button key={code} type="button" className={language === code ? 'active' : ''} aria-pressed={language === code} onClick={() => setLanguage(code)}>{code.toUpperCase()}</button>
          ))}
        </div>
        <button type="button" className="primary-button nav-post" onClick={onPost}><Plus size={17} strokeWidth={3} />{t('post')}</button>
      </div>
    </header>
  )
}
