import { useEffect, useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, LogOut, Snowflake, X } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useLanguage } from '../i18n/LanguageContext'
import { fetchAiCapabilities } from '../services/purityService'
import SuiWalletSection from './SuiWalletSection'

type Props = { open: boolean; onClose: () => void }
const colors = ['#0EA5E9', '#38BDF8', '#14B8A6', '#10B981', '#8B7CF6', '#F59E0B', '#F472B6']
const styles = ['snowflake', 'mountain', 'wave', 'leaf'] as const

export default function ProfileDrawer({ open, onClose }: Props) {
  const { language, t } = useLanguage()
  const { user, profile, quota, updateProfile, signOut } = useAuth()
  const [handle, setHandle] = useState(profile?.handle ?? '')
  const [color, setColor] = useState(profile?.avatar_color ?? '#0EA5E9')
  const [style, setStyle] = useState(profile?.avatar_style ?? 'snowflake')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const [aiEnabled, setAiEnabled] = useState(false)

  useEffect(() => {
    setHandle(profile?.handle ?? '')
    setColor(profile?.avatar_color ?? '#0EA5E9')
    setStyle(profile?.avatar_style ?? 'snowflake')
  }, [profile])

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [busy, onClose, open])

  useEffect(() => {
    let active = true
    if (!open) {
      setAiEnabled(false)
      return () => { active = false }
    }
    void fetchAiCapabilities(true).then((capabilities) => {
      if (active) setAiEnabled(capabilities.aiEnabled)
    })
    return () => { active = false }
  }, [open])

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setNotice('')
    setFailed(false)
    try {
      await updateProfile({ handle, avatar_color: color, avatar_style: style })
      setNotice(t('profile.saved'))
    } catch (error) {
      setFailed(true)
      setNotice(error instanceof Error && error.message === 'handle_unavailable'
        ? t('auth.errors.handleUnavailable')
        : error instanceof Error && error.message === 'handle_invalid'
          ? t('auth.errors.invalidHandle')
          : t('profile.saveError'))
    } finally {
      setBusy(false)
    }
  }

  const leave = async () => {
    setBusy(true)
    setNotice('')
    try {
      await signOut()
      onClose()
    } catch {
      setFailed(true)
      setNotice(t('profile.signOutError'))
    } finally {
      setBusy(false)
    }
  }

  const resetTime = quota?.reset_at
    ? new Date(quota.reset_at).toLocaleTimeString(language, { hour: 'numeric', minute: '2-digit' })
    : ''
  const quotaRows = quota ? [
    { id: 'quota-post', label: t('quota.posts'), left: quota.remaining.post, limit: quota.limits.post },
    { id: 'quota-comment', label: t('quota.comments'), left: quota.remaining.comment, limit: quota.limits.comment },
    ...(aiEnabled ? [{ id: 'quota-suggest', label: t('quota.suggestions'), left: quota.remaining.suggest, limit: quota.limits.suggest }] : []),
  ] : []

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button type="button" aria-label={t('profile.close')} onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'fixed', inset: 0, zIndex: 79, border: 0, background: 'rgba(8,38,62,.34)', backdropFilter: 'blur(3px)' }} />
          <motion.aside
            className="profile-drawer glass-card"
            data-testid="profile-drawer"
            role="dialog" aria-modal="true" aria-labelledby="profile-drawer-title"
            initial={{ x: 28, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 22, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            style={{ position: 'fixed', zIndex: 80, top: 12, right: 12, bottom: 12, width: 'min(100% - 24px, 390px)', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', padding: 22, paddingBottom: 'max(22px, env(safe-area-inset-bottom))', borderRadius: 26, background: 'rgba(255,255,255,.98)', border: '1px solid #BAE6FD', boxShadow: '0 24px 70px rgba(8,38,62,.25)' }}
          >
            <header style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
              <span style={{ width: 44, height: 44, display: 'grid', placeItems: 'center', borderRadius: '50%', background: color, color: '#0C5579' }}><Snowflake size={21} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 id="profile-drawer-title" style={{ margin: 0, font: '600 23px Fredoka, sans-serif', color: '#0C2D48' }}>{t('profile.title')}</h2>
                <p style={{ margin: '3px 0 0', color: '#6E91A9', fontSize: 11, overflowWrap: 'anywhere' }}>{user?.email}</p>
              </div>
              <button type="button" aria-label={t('profile.close')} onClick={onClose} disabled={busy} style={iconButtonStyle}><X size={17} /></button>
            </header>

            <form onSubmit={(event) => void save(event)}>
              <label style={fieldStyle}>
                <span>{t('profile.handleLabel')}</span>
                <input style={inputStyle} value={handle} onChange={(event) => setHandle(event.target.value.slice(0, 24))} minLength={3} maxLength={24} required />
              </label>
              <fieldset style={{ margin: '0 0 15px', padding: 0, border: 0 }}>
                <legend style={{ marginBottom: 8, color: '#476B8A', fontSize: 12, fontWeight: 700 }}>{t('profile.colorLabel')}</legend>
                <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                  {colors.map((candidate) => <button key={candidate} type="button" aria-label={candidate} aria-pressed={color === candidate} onClick={() => setColor(candidate)} style={{ width: 30, height: 30, borderRadius: '50%', border: color === candidate ? '3px solid #0C2D48' : '2px solid #fff', outline: color === candidate ? '2px solid #7DD3FC' : '1px solid #D4ECF7', background: candidate }} />)}
                </div>
              </fieldset>
              <label style={fieldStyle}>
                <span>{t('profile.styleLabel')}</span>
                <select style={inputStyle} value={style} onChange={(event) => setStyle(event.target.value)}>
                  {styles.map((item) => <option key={item} value={item}>{t(`profile.avatarStyles.${item}`)}</option>)}
                </select>
              </label>
              {notice && <p role="status" style={{ margin: '0 0 12px', color: failed ? '#B54758' : '#16805F', fontSize: 12 }}>{notice}</p>}
              <button type="submit" disabled={busy} style={primaryButtonStyle}>{busy ? t('common.loading') : <><Check size={16} />{t('profile.save')}</>}</button>
            </form>

            <SuiWalletSection />

            <section aria-labelledby="quota-title" style={{ marginTop: 22, padding: 16, border: '1px solid #CDEAF7', borderRadius: 20, background: 'linear-gradient(145deg,#F0F9FF,#F8FDFF)' }}>
              <h3 id="quota-title" style={{ margin: '0 0 12px', color: '#0C2D48', font: '600 17px Fredoka, sans-serif' }}>{t('quota.title')}</h3>
              {quotaRows.length ? <div style={{ display: 'grid', gap: 9 }}>
                {quotaRows.map((row) => <div key={row.id} data-testid={row.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 11px', border: '1px solid #D7EDF7', borderRadius: 13, background: '#fff' }}>
                  <span style={{ color: '#476B8A', fontSize: 12, fontWeight: 700 }}>{row.label}</span>
                  <strong style={{ color: row.left === 0 ? '#B54758' : '#087CAD', fontSize: 12 }}>{row.left}/{row.limit}</strong>
                </div>)}
                <p style={{ margin: '2px 0 0', color: '#7893A5', fontSize: 10 }}>{resetTime ? t('quota.reset', { time: resetTime }) : t('quota.resetTomorrow')}</p>
              </div> : <p style={{ margin: 0, color: '#7893A5', fontSize: 12 }}>{t('common.loading')}</p>}
            </section>

            <button type="button" onClick={() => void leave()} disabled={busy} style={{ ...secondaryButtonStyle, marginTop: 18, color: '#55758B' }}><LogOut size={16} />{t('profile.signOut')}</button>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}

const fieldStyle = { display: 'grid', gap: 6, marginBottom: 14, color: '#476B8A', fontSize: 12, fontWeight: 700 } as const
const inputStyle = { width: '100%', height: 42, padding: '0 12px', border: '1px solid #C8E8F6', borderRadius: 12, background: '#FBFEFF', color: '#0C2D48', fontSize: 13 } as const
const iconButtonStyle = { width: 34, height: 34, display: 'grid', placeItems: 'center', border: '1px solid #D4ECF7', borderRadius: '50%', background: '#fff', color: '#55758B' } as const
const primaryButtonStyle = { width: '100%', minHeight: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, border: 0, borderRadius: 999, background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', color: '#fff', fontWeight: 800, fontSize: 12 } as const
const secondaryButtonStyle = { width: '100%', minHeight: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, border: '1px solid #D4ECF7', borderRadius: 999, background: '#fff', fontWeight: 800, fontSize: 12 } as const
