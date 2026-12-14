import { useState } from 'react'
import { LogIn, Plus, Snowflake } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useLanguage } from '../i18n/LanguageContext'
import { useLivePresence } from '../hooks/useLivePresence'
import AuthModal from './AuthModal'
import ProfileDrawer from './ProfileDrawer'
import MobileBottomNav from './MobileBottomNav'

type Props = { onPost: () => void }

export default function Navbar({ onPost }: Props) {
  const { language, setLanguage, t } = useLanguage()
  const { user, profile, openAuthModal } = useAuth()
  const [profileOpen, setProfileOpen] = useState(false)
  const viewerCount = useLivePresence()

  const post = () => {
    if (!user) {
      openAuthModal('post')
      return
    }
    onPost()
  }

  return (
    <>
      <header className="navbar">
        <a href="#top" className="brand-lockup" aria-label={t('brand')}>
          <span className="brand-mark"><img src="./yeti-logo.png" alt="" width="42" height="42" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 15 }} /></span>
          <span>YetiPure</span>
        </a>
        <div className="nav-actions">
          {viewerCount !== null && <span className="live-mark" data-testid="live-presence" aria-label={t('presence.viewersAria', { count: viewerCount })} style={{ display: 'flex', gap: 5, fontSize: 10 }}>
            <i className="live-dot" aria-hidden="true" />{t('presence.viewers', { count: viewerCount })}
          </span>}
          <div className="lang-switch" role="group" aria-label={t('language')}>
            {(['es', 'en', 'fr', 'pt'] as const).map((code) => (
              <button key={code} type="button" className={language === code ? 'active' : ''} aria-pressed={language === code} onClick={() => setLanguage(code)}>{code.toUpperCase()}</button>
            ))}
          </div>
          {user ? (
            <button type="button" className="soft-button nav-account" onClick={() => setProfileOpen(true)} aria-label={t('profile.open')} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, maxWidth: 160 }}>
              <span className="nav-account__avatar" style={{ background: profile?.avatar_color ?? '#BAE6FD' }}><Snowflake size={15} /></span>
              <span className="nav-account__handle" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{profile?.handle ?? t('common.loading')}</span>
            </button>
          ) : (
            <button type="button" className="soft-button nav-sign-in" data-testid="navbar-sign-in" onClick={() => openAuthModal('general')}>
              <LogIn size={15} />{t('auth.signIn')}
            </button>
          )}
          <button type="button" className="primary-button nav-post" data-testid="navbar-post" onClick={post}>
            <Plus size={17} strokeWidth={3} />{t('post')}
          </button>
        </div>
      </header>
      <AuthModal onAuthenticated={(reason) => { if (reason === 'post') onPost() }} />
      <MobileBottomNav onPost={post} onProfile={() => setProfileOpen(true)} />
      <ProfileDrawer open={profileOpen} onClose={() => setProfileOpen(false)} />
    </>
  )
}
