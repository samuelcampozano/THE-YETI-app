import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Eye, EyeOff, Snowflake, X } from 'lucide-react'
import { useAuth, type AuthReason } from '../contexts/AuthContext'
import { useLanguage } from '../i18n/LanguageContext'

type Props = { onAuthenticated?: (reason: AuthReason) => void }
type Mode = 'signin' | 'signup'

export default function AuthModal({ onAuthenticated }: Props) {
  const { t } = useLanguage()
  const { isAuthModalOpen, authReason, closeAuthModal, signIn, signUp } = useAuth()
  const [mode, setMode] = useState<Mode>('signin')
  const [handle, setHandle] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isAuthModalOpen) return
    setError('')
    setBusy(false)
  }, [isAuthModalOpen])

  useEffect(() => {
    if (!isAuthModalOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) closeAuthModal()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isAuthModalOpen, busy, closeAuthModal])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setError('')
    if (!email.trim() || !password) {
      setError(t('auth.errors.required'))
      return
    }
    if (password.length < 8) {
      setError(t('auth.errors.weakPassword'))
      return
    }
    setBusy(true)
    try {
      if (mode === 'signin') await signIn(email, password)
      else await signUp(email, password, handle)
      const reason = authReason
      closeAuthModal()
      onAuthenticated?.(reason)
      setPassword('')
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : 'authUnavailable'
      const errorKeys: Record<string, string> = {
        invalid_credentials: 'invalidCredentials', email_registered: 'emailRegistered', weak_password: 'weakPassword',
        invalid_email: 'invalidEmail', handle_unavailable: 'handleUnavailable', auth_unavailable: 'authUnavailable',
      }
      setError(t(`auth.errors.${errorKeys[code] ?? 'authUnavailable'}`))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AnimatePresence>
      {isAuthModalOpen && (
        <motion.div
          data-testid="auth-modal-backdrop"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) closeAuthModal() }}
          style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(8, 38, 62, .46)', backdropFilter: 'blur(9px)' }}
        >
          <motion.section
            data-testid="auth-modal"
            role="dialog" aria-modal="true" aria-labelledby="auth-modal-title"
            initial={{ opacity: 0, y: 24, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 14, scale: .98 }}
            transition={{ type: 'spring', stiffness: 340, damping: 30 }}
            style={{ width: 'min(100%, 440px)', maxHeight: '90dvh', overflow: 'auto', borderRadius: 26, padding: 'clamp(20px, 5vw, 32px)', background: 'rgba(255,255,255,.97)', border: '1px solid #BAE6FD', boxShadow: '0 28px 80px rgba(8,38,62,.28)', color: '#0C2D48' }}
          >
            <header style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 20 }}>
              <span aria-hidden="true" style={{ width: 44, height: 44, flex: 'none', borderRadius: 15, display: 'grid', placeItems: 'center', color: '#0284C7', background: '#E0F2FE' }}><Snowflake size={23} /></span>
              <div style={{ flex: 1 }}>
                <h2 id="auth-modal-title" style={{ margin: '0 0 4px', font: '600 24px Fredoka, sans-serif' }}>{t(mode === 'signin' ? 'auth.signInTitle' : 'auth.signUpTitle')}</h2>
                <p style={{ margin: '0 0 8px', color: '#55758B', fontSize: 13, lineHeight: 1.5 }}>{t(`auth.reason.${authReason}`)}</p>
                <p style={{ margin: 0, color: '#7893A5', fontSize: 12 }}>{t('auth.subtitle')}</p>
              </div>
              <button type="button" aria-label={t('auth.close')} onClick={closeAuthModal} disabled={busy} style={{ width: 34, height: 34, display: 'grid', placeItems: 'center', border: '1px solid #D4ECF7', borderRadius: 999, background: '#fff', color: '#55758B' }}><X size={17} /></button>
            </header>

            <div role="tablist" aria-label={t('auth.createAccount')} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, padding: 4, marginBottom: 18, borderRadius: 999, background: '#EFF9FE' }}>
              <button id="auth-tab-signin" data-testid="auth-tab-signin" type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => { setMode('signin'); setError('') }} style={{ minHeight: 38, border: 0, borderRadius: 999, background: mode === 'signin' ? '#fff' : 'transparent', color: mode === 'signin' ? '#087CAD' : '#64839A', boxShadow: mode === 'signin' ? '0 2px 9px rgba(56,142,190,.1)' : 'none', fontWeight: 800, fontSize: 12 }}>{t('auth.signIn')}</button>
              <button id="auth-tab-signup" data-testid="auth-tab-signup" type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setError('') }} style={{ minHeight: 38, border: 0, borderRadius: 999, background: mode === 'signup' ? '#fff' : 'transparent', color: mode === 'signup' ? '#087CAD' : '#64839A', boxShadow: mode === 'signup' ? '0 2px 9px rgba(56,142,190,.1)' : 'none', fontWeight: 800, fontSize: 12 }}>{t('auth.signUp')}</button>
            </div>

            <form onSubmit={(event) => void submit(event)} noValidate>
              {mode === 'signup' && <label style={fieldStyle}>
                <span>{t('auth.handleLabel')}</span>
                <input style={inputStyle} value={handle} onChange={(event) => setHandle(event.target.value.slice(0, 24))} maxLength={24} placeholder={t('auth.handlePlaceholder')} autoComplete="nickname" />
              </label>}
              <label style={fieldStyle}>
                <span>{t('auth.emailLabel')}</span>
                <input style={inputStyle} type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} autoComplete="email" required />
              </label>
              <label style={fieldStyle}>
                <span>{t('auth.passwordLabel')}</span>
                <span style={{ position: 'relative', display: 'block' }}>
                  <input style={{ ...inputStyle, paddingRight: 48 }} type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required />
                  <button type="button" aria-label={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')} onClick={() => setShowPassword((value) => !value)} style={{ position: 'absolute', top: 0, right: 4, height: 42, width: 40, display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: '#64839A' }}>
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </label>
              {error && <p role="alert" style={{ margin: '-1px 0 13px', color: '#B54758', fontSize: 12, lineHeight: 1.45 }}>{error}</p>}
              <button data-testid="auth-submit" type="submit" disabled={busy} style={{ width: '100%', minHeight: 46, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 5, border: 0, borderRadius: 999, background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', color: '#fff', boxShadow: '0 9px 22px rgba(14,165,233,.22)', fontWeight: 800, fontSize: 13, opacity: busy ? .7 : 1 }}>
                {busy ? t(mode === 'signin' ? 'auth.signingIn' : 'auth.signingUp') : t(mode === 'signin' ? 'auth.submitSignIn' : 'auth.submitSignUp')}
              </button>
            </form>
            <p style={{ margin: '14px 0 0', textAlign: 'center', color: '#7893A5', fontSize: 11, lineHeight: 1.5 }}>
              {t(mode === 'signin' ? 'auth.switchToSignUp' : 'auth.switchToSignIn')}
              <button type="button" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError('') }} style={{ marginLeft: 4, border: 0, background: 'transparent', color: '#087CAD', fontSize: 11, fontWeight: 800 }}>
                {t(mode === 'signin' ? 'auth.signUp' : 'auth.signIn')}
              </button>
            </p>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const fieldStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
  marginBottom: 13,
  color: '#476B8A',
  fontSize: 12,
  fontWeight: 700,
}

const inputStyle: CSSProperties = {
  width: '100%',
  height: 42,
  padding: '0 12px',
  border: '1px solid #C8E8F6',
  borderRadius: 12,
  background: '#FBFEFF',
  color: '#0C2D48',
  fontSize: 13,
  outlineColor: '#38BDF8',
}
