import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Share2 } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

type Props = {
  actId: string
  caption: string
  onToast?: (message: string) => void
}

function isHandheld() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia('(pointer: coarse)').matches
}

async function copyLink(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  const field = document.createElement('textarea')
  field.value = value
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  field.select()
  const copied = document.execCommand('copy')
  field.remove()
  if (!copied) throw new Error('Clipboard unavailable')
}

export default function ShareButton({ actId, caption, onToast }: Props) {
  const { t } = useLanguage()
  const [notice, setNotice] = useState('')
  const shareTarget = new URL(window.location.href)
  shareTarget.searchParams.set('act', actId)
  shareTarget.hash = ''
  const shareUrl = shareTarget.toString()

  const announce = (message: string) => {
    onToast?.(message)
    setNotice(message)
    window.setTimeout(() => setNotice(''), 2200)
  }

  const share = async () => {
    const payload = { title: 'YetiPure', text: caption, url: shareUrl }
    if (isHandheld() && typeof navigator.share === 'function') {
      try {
        await navigator.share(payload)
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }

    try {
      await copyLink(shareUrl)
      announce(t('share.copySuccess'))
    } catch {
      announce(t('share.error'))
    }
  }

  return <span className="share-button-wrap" style={{ position: 'relative', display: 'inline-flex' }}>
    <button type="button" className="soft-button share-button" data-testid="share-button" aria-label={t('share.share')} title={t('share.share')} onClick={() => void share()} style={{ minWidth: 34, height: 34, padding: '0 9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
      <Share2 size={15} />
    </button>
    <AnimatePresence>
      {notice && <motion.span role="status" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }} style={{ position: 'absolute', zIndex: 5, right: 0, bottom: 'calc(100% + 7px)', whiteSpace: 'nowrap', padding: '7px 10px', color: '#164764', background: 'rgba(255,255,255,.98)', border: '1px solid #BAE6FD', borderRadius: 999, boxShadow: '0 8px 22px rgba(25,102,145,.12)', fontSize: 11, fontWeight: 700 }}>{notice}</motion.span>}
    </AnimatePresence>
  </span>
}
