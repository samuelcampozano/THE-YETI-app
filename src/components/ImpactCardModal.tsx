import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Download, Share2, X } from 'lucide-react'
import QRCode from 'qrcode'
import { useLanguage } from '../i18n/LanguageContext'

type Props = {
  open: boolean
  onClose: () => void
  handle: string
  points: number
  acts: number
  rank: string
  badgeObjectId: string | null
  address: string | null
}

const APP_URL = 'https://samuelcampozano.github.io/THE-YETI-app/'

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + width, y, x + width, y + height, radius)
  ctx.arcTo(x + width, y + height, x, y + height, radius)
  ctx.arcTo(x, y + height, x, y, radius)
  ctx.arcTo(x, y, x + width, y, radius)
  ctx.closePath()
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image could not be loaded'))
    image.src = src
  })
}

function drawFittedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, font: string, minSize: number) {
  const match = font.match(/(\d+(?:\.\d+)?)px/)
  const requestedSize = match ? Number(match[1]) : 24
  for (let size = requestedSize; size > minSize; size -= 1) {
    ctx.font = font.replace(/\d+(?:\.\d+)?px/, `${size}px`)
    if (ctx.measureText(text).width <= maxWidth) break
  }
  ctx.fillText(text, x, y, maxWidth)
}

export default function ImpactCardModal({ open, onClose, handle, points, acts, rank, badgeObjectId, address }: Props) {
  const { t } = useLanguage()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [busy, onClose, open])

  useEffect(() => {
    if (!open || !canvasRef.current) return
    let active = true
    const render = async () => {
      setBusy(true)
      setError(false)
      try {
        const canvas = canvasRef.current!
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas unavailable')
        canvas.width = 1080
        canvas.height = 1350

        const background = ctx.createLinearGradient(0, 0, 1080, 1350)
        background.addColorStop(0, '#E0F2FE')
        background.addColorStop(.55, '#F8FDFF')
        background.addColorStop(1, '#D7F3FF')
        ctx.fillStyle = background
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.save()
        ctx.shadowColor = 'rgba(12,45,72,.15)'
        ctx.shadowBlur = 38
        ctx.shadowOffsetY = 18
        roundedRect(ctx, 64, 64, 952, 1222, 54)
        ctx.fillStyle = 'rgba(255,255,255,.93)'
        ctx.fill()
        ctx.restore()
        ctx.strokeStyle = '#BAE6FD'
        ctx.lineWidth = 3
        roundedRect(ctx, 64, 64, 952, 1222, 54)
        ctx.stroke()

        const logo = await loadImage('./yeti-logo.png')
        if (!active) return
        ctx.save()
        roundedRect(ctx, 112, 112, 112, 112, 34)
        ctx.clip()
        ctx.drawImage(logo, 112, 112, 112, 112)
        ctx.restore()

        ctx.fillStyle = '#087CAD'
        ctx.font = '800 24px Arial, sans-serif'
        ctx.letterSpacing = '4px'
        ctx.fillText('YETIPURE', 258, 155)
        ctx.fillStyle = '#0C2D48'
        ctx.font = '700 58px Arial, sans-serif'
        ctx.letterSpacing = '0px'
        drawFittedText(ctx, t('sui.impactCard.title'), 112, 322, 820, '700 58px Arial, sans-serif', 35)
        ctx.fillStyle = '#476B8A'
        drawFittedText(ctx, handle || 'Yeti', 112, 400, 820, '700 33px Arial, sans-serif', 22)

        ctx.fillStyle = '#0EA5E9'
        roundedRect(ctx, 112, 448, 856, 164, 30)
        ctx.fill()
        ctx.fillStyle = '#FFFFFF'
        ctx.font = '800 23px Arial, sans-serif'
        ctx.fillText(t('sui.impactCard.rank'), 148, 494)
        drawFittedText(ctx, rank, 148, 550, 760, '700 36px Arial, sans-serif', 23)

        const metrics = [
          { label: t('sui.impactCard.points'), value: points.toLocaleString() },
          { label: t('sui.impactCard.acts'), value: acts.toLocaleString() },
        ]
        metrics.forEach((metric, index) => {
          const x = 112 + index * 444
          roundedRect(ctx, x, 648, 412, 168, 28)
          ctx.fillStyle = '#F0F9FF'
          ctx.fill()
          ctx.strokeStyle = '#D1ECF8'
          ctx.lineWidth = 2
          ctx.stroke()
          ctx.fillStyle = '#0C2D48'
          ctx.font = '800 52px Arial, sans-serif'
          ctx.fillText(metric.value, x + 28, 718)
          ctx.fillStyle = '#66859B'
          ctx.font = '700 22px Arial, sans-serif'
          ctx.fillText(metric.label, x + 28, 770)
        })

        const badgeText = badgeObjectId ? t('sui.impactCard.badgeMinted') : t('sui.impactCard.badgeReady')
        roundedRect(ctx, 112, 852, 856, 90, 26)
        ctx.fillStyle = '#ECFDF5'
        ctx.fill()
        ctx.strokeStyle = '#B9EBD8'
        ctx.stroke()
        ctx.fillStyle = '#15755E'
        ctx.font = '800 24px Arial, sans-serif'
        drawFittedText(ctx, badgeText, 144, 908, 780, '800 24px Arial, sans-serif', 16)
        if (address) {
          const shortened = `${address.slice(0, 8)}…${address.slice(-6)}`
          ctx.fillStyle = '#66859B'
          ctx.font = '600 19px monospace'
          ctx.fillText(shortened, 112, 992)
        }

        const qrDataUrl = await QRCode.toDataURL(APP_URL, { errorCorrectionLevel: 'M', margin: 1, width: 190, color: { dark: '#0C2D48', light: '#FFFFFF' } })
        if (!active) return
        const qrImage = await loadImage(qrDataUrl)
        if (!active) return
        roundedRect(ctx, 755, 982, 190, 190, 20)
        ctx.fillStyle = '#FFFFFF'
        ctx.fill()
        ctx.drawImage(qrImage, 760, 987, 180, 180)
        ctx.fillStyle = '#66859B'
        ctx.font = '600 19px Arial, sans-serif'
        ctx.fillText(t('sui.impactCard.scan'), 112, 1112, 560)
        ctx.fillStyle = '#087CAD'
        ctx.font = '700 17px Arial, sans-serif'
        ctx.fillText('samuelcampozano.github.io/THE-YETI-app', 112, 1150, 600)
        ctx.fillStyle = '#476B8A'
        ctx.font = '600 19px Arial, sans-serif'
        ctx.fillText(t('sui.impactCard.footer'), 112, 1220, 820)
        setPreview(canvas.toDataURL('image/png'))
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setBusy(false)
      }
    }
    void render()
    return () => { active = false }
  }, [acts, address, badgeObjectId, handle, open, points, rank, t])

  const download = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const link = document.createElement('a')
    link.download = 'yetipure-impact-card.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const share = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('Image export unavailable')
      const file = new File([blob], 'yetipure-impact-card.png', { type: 'image/png' })
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: t('sui.impactCard.title'), text: t('sui.impactCard.shareText', { handle }), files: [file] })
      } else {
        download()
      }
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      download()
    }
  }

  return (
    <AnimatePresence>
      {open && <motion.div data-testid="impact-card-modal" role="dialog" aria-modal="true" aria-labelledby="impact-card-title" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'fixed', inset: 0, zIndex: 145, display: 'grid', placeItems: 'center', padding: 14, background: 'rgba(8,38,62,.55)', backdropFilter: 'blur(8px)' }} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
        <motion.section initial={{ y: 20, scale: .97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 12, scale: .98 }} transition={{ type: 'spring', stiffness: 320, damping: 28 }} style={{ width: 'min(100%, 520px)', maxHeight: '90vh', overflowY: 'auto', padding: 18, border: '1px solid #BAE6FD', borderRadius: 24, background: 'rgba(255,255,255,.98)', boxShadow: '0 30px 90px rgba(8,38,62,.28)' }}>
          <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{ flex: 1 }}><h2 id="impact-card-title" style={{ margin: 0, color: '#0C2D48', font: '600 22px Fredoka, sans-serif' }}>{t('sui.impactCard.title')}</h2><p style={{ margin: '3px 0 0', color: '#7893A5', fontSize: 11 }}>{t('sui.impactCard.subtitle')}</p></div>
            <button type="button" aria-label={t('sui.close')} onClick={onClose} disabled={busy} style={{ width: 34, height: 34, display: 'grid', placeItems: 'center', border: '1px solid #D4ECF7', borderRadius: 10, background: '#fff', color: '#55758B' }}><X size={17} /></button>
          </header>
          <canvas ref={canvasRef} aria-hidden="true" style={{ display: 'none' }} />
          {busy && <p role="status" style={{ color: '#66859B', fontSize: 12 }}>{t('sui.impactCard.preparing')}</p>}
          {error && <p role="alert" style={{ color: '#B54758', fontSize: 12 }}>{t('sui.impactCard.failed')}</p>}
          {preview && <img src={preview} alt={t('sui.impactCard.previewAlt')} style={{ display: 'block', width: 'min(100%, 360px)', height: 'auto', margin: '0 auto 14px', border: '1px solid #D1ECF8', borderRadius: 16 }} />}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={download} disabled={busy || !preview} style={{ flex: 1, minHeight: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, border: '1px solid #BAE6FD', borderRadius: 999, background: '#fff', color: '#0C5579', fontWeight: 800, fontSize: 12 }}><Download size={15} />{t('sui.impactCard.download')}</button>
            <button type="button" onClick={() => void share()} disabled={busy || !preview} style={{ flex: 1, minHeight: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, border: 0, borderRadius: 999, background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', color: '#fff', fontWeight: 800, fontSize: 12 }}><Share2 size={15} />{t('sui.impactCard.share')}</button>
          </div>
        </motion.section>
      </motion.div>}
    </AnimatePresence>
  )
}
