import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Camera, Check, Droplets, HeartHandshake, ImagePlus, MapPin, Pencil, Recycle, Sparkles, Waves, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import compressImage from '../lib/imageCompress'
import YetiMascot from './YetiMascot'

export type PurityCategory = 'clean_water' | 'beach_street' | 'zero_waste' | 'good_deed'

export type PurityActDraft = {
  file: File
  category: PurityCategory
  caption: string
  location: string
  authorName: string
}

type ComposerModalProps = {
  open: boolean
  authorName: string
  onClose: () => void
  onRename: (name: string) => void
  onPublish: (draft: PurityActDraft) => Promise<unknown>
}

const categoryKeys = [
  { id: 'clean_water', icon: Droplets, key: 'cleanWater' },
  { id: 'beach_street', icon: Waves, key: 'beachStreet' },
  { id: 'zero_waste', icon: Recycle, key: 'zeroWaste' },
  { id: 'good_deed', icon: HeartHandshake, key: 'goodDeed' },
] as const

export default function ComposerModal({ open, authorName, onClose, onRename, onPublish }: ComposerModalProps) {
  const { t } = useLanguage()
  const inputRef = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [category, setCategory] = useState<PurityCategory | null>(null)
  const [caption, setCaption] = useState('')
  const [location, setLocation] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(authorName)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [published, setPublished] = useState(false)

  useEffect(() => {
    setDraftName(authorName)
  }, [authorName])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, busy, onClose])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const choosePhoto = async (file?: File) => {
    if (!file) return
    setError('')
    try {
      const compressed = await compressImage(file)
      setPhoto(compressed)
      setPreviewUrl(URL.createObjectURL(compressed))
    } catch {
      setError(t('composer.errors.imageRequired'))
    }
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void choosePhoto(event.dataTransfer.files[0])
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!photo || !category || !caption.trim()) {
      setError(!photo ? t('composer.errors.imageRequired') : t('composer.errors.captionRequired'))
      return
    }
    const cleanName = draftName.trim() || authorName
    if (cleanName !== authorName) onRename(cleanName)
    setBusy(true)
    setError('')
    try {
      await onPublish({ file: photo, category, caption: caption.trim(), location: location.trim(), authorName: cleanName })
      setPublished(true)
      window.setTimeout(() => {
        setPublished(false)
        setBusy(false)
        setPhoto(null)
        setPreviewUrl('')
        setCategory(null)
        setCaption('')
        setLocation('')
        onClose()
      }, 950)
    } catch {
      setBusy(false)
      setError(t('composer.errors.uploadFailed'))
    }
  }

  const removePhoto = () => {
    setPhoto(null)
    setPreviewUrl('')
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="composer-backdrop"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}
        >
          <motion.section
            className="composer-modal frost-card"
            role="dialog" aria-modal="true" aria-labelledby="composer-title"
            initial={{ opacity: 0, y: 30, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 340, damping: 30 }}
          >
            <header className="composer-modal__header">
              <div className="composer-modal__heading">
                <div className="composer-modal__mascot"><YetiMascot state="camera" /></div>
                <div>
                  <h2 id="composer-title">{t('composer.title')}</h2>
                  <p>{t('composer.subtitle')}</p>
                </div>
              </div>
              <button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label={t('composer.close')}>
                <X size={19} />
              </button>
            </header>

            <form onSubmit={submit}>
              <div
                className={`composer-dropzone${dragging ? ' is-dragging' : ''}${previewUrl ? ' has-photo' : ''}`}
                onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                {previewUrl ? (
                  <>
                    <img className="composer-preview" src={previewUrl} alt={t('composer.photoPreview')} />
                    {!busy && <button className="composer-photo-remove" type="button" onClick={removePhoto} aria-label={t('composer.removePhoto')}><X size={16} /></button>}
                    <button className="composer-photo-change" type="button" onClick={() => inputRef.current?.click()}><ImagePlus size={16} />{t('composer.changePhoto')}</button>
                  </>
                ) : (
                  <button className="composer-dropzone__pick" type="button" onClick={() => inputRef.current?.click()}>
                    <span className="composer-dropzone__icon"><Camera size={23} /></span>
                    <strong>{t('composer.dropTitle')}</strong>
                    <span>{t('composer.dropAction')}</span>
                  </button>
                )}
                <input ref={inputRef} className="sr-only" type="file" accept="image/*" capture="environment" onChange={(event) => void choosePhoto(event.target.files?.[0])} />
              </div>

              <fieldset className="composer-categories" disabled={busy}>
                <legend>{t('composer.categoryLabel')}</legend>
                {categoryKeys.map(({ id, icon: Icon, key }) => (
                  <button key={id} type="button" className={`composer-category${category === id ? ' is-selected' : ''}`} onClick={() => setCategory(id)} aria-pressed={category === id}>
                    <Icon size={18} aria-hidden="true" /><span>{t(`composer.categories.${key}`)}</span>
                  </button>
                ))}
              </fieldset>

              <label className="composer-field">
                <span>{t('composer.captionLabel')}</span>
                <textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={180} rows={2} placeholder={t('composer.captionPlaceholder')} disabled={busy} />
                <small>{caption.length}/180</small>
              </label>

              <div className="composer-details-row">
                <label className="composer-field composer-location">
                  <span><MapPin size={14} />{t('composer.locationLabel')}</span>
                  <input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={80} placeholder={t('composer.locationPlaceholder')} disabled={busy} />
                </label>
                <div className="composer-identity">
                  <span>{t('composer.identityLabel')}</span>
                  {editingName ? (
                    <div className="composer-identity__edit">
                      <input autoFocus value={draftName} onChange={(event) => setDraftName(event.target.value)} maxLength={24} aria-label={t('composer.identityLabel')} />
                      <button type="button" aria-label={t('composer.saveName')} onClick={() => { const value = draftName.trim(); if (value) onRename(value); setEditingName(false) }}><Check size={15} /></button>
                    </div>
                  ) : (
                    <button type="button" className="composer-identity__name" onClick={() => setEditingName(true)}><span>{authorName}</span><Pencil size={13} /></button>
                  )}
                </div>
              </div>

              {error && <p className="composer-error" role="alert">{error}</p>}
              {busy && <div className="composer-progress" aria-label={t('composer.publishing')}><span /></div>}

              <footer className="composer-modal__footer">
                <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>{t('composer.cancel')}</button>
                <button type="submit" className={`button-primary composer-submit${published ? ' is-published' : ''}`} disabled={busy || published}>
                  {published ? <><Check size={17} />{t('composer.success')}</> : busy ? <><Sparkles size={17} className="spin-soft" />{t('composer.publishing')}</> : <><Sparkles size={17} />{t('composer.publish')}</>}
                </button>
              </footer>
            </form>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
