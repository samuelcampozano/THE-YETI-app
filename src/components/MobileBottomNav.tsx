import { useEffect, useState } from 'react'
import { LogIn, Plus, Snowflake } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useLanguage } from '../i18n/LanguageContext'

type Props = { onPost: () => void; onProfile?: () => void }

export default function MobileBottomNav({ onPost, onProfile }: Props) {
  const { t } = useLanguage()
  const { user, profile, openAuthModal } = useAuth()
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 640px)')
    const update = () => setIsMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const handlePost = () => {
    if (!user) {
      openAuthModal('post')
      return
    }
    onPost()
  }

  if (!isMobile) return null
  return (
    <nav className="mobile-bottom-nav" aria-label={t('mobileNav.label')} style={{ position: 'fixed', zIndex: 50, left: 12, right: 12, bottom: 'max(12px, env(safe-area-inset-bottom))', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 12px', border: '1px solid #BAE6FD', borderRadius: 22, background: 'rgba(255,255,255,.94)', boxShadow: '0 12px 34px rgba(12,45,72,.16)', backdropFilter: 'blur(14px)' }}>
      {user ? (
        <button type="button" className="mobile-bottom-nav__profile" onClick={onProfile} aria-label={t('profile.title')} style={{ display: 'grid', justifyItems: 'center', gap: 3, minWidth: 70, border: 0, background: 'transparent', color: '#476B8A' }}>
          <span style={{ background: profile?.avatar_color ?? '#BAE6FD' }}><Snowflake size={15} /></span>
          <small>{profile?.handle ?? t('mobileNav.profile')}</small>
        </button>
      ) : (
        <button type="button" className="mobile-bottom-nav__profile" onClick={() => openAuthModal('general')} style={{ display: 'grid', justifyItems: 'center', gap: 3, minWidth: 70, border: 0, background: 'transparent', color: '#476B8A' }}>
          <LogIn size={17} /><small>{t('auth.signIn')}</small>
        </button>
      )}
      <button type="button" className="mobile-bottom-nav__post" data-testid="mobile-navbar-post" onClick={handlePost} style={{ display: 'inline-flex', flex: 1, alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, border: 0, borderRadius: 999, background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', color: '#fff', fontWeight: 800 }}>
        <Plus size={19} strokeWidth={3} /><span>{t('post')}</span>
      </button>
    </nav>
  )
}
