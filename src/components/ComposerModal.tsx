import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Camera, Check, Droplets, HeartHandshake, ImagePlus, MapPin, Pencil, Recycle, Sparkles, Waves, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { preparePurityMedia } from '../lib/imageCompress'
import { PurityServiceError, suggestPurityAct } from '../services/purityService'
import { purityCategories, type PurityCategory } from '../types/purity'
import YetiMascot from './YetiMascot'

export type PurityActDraft = {
  file: File
  imageBase64: string
  thumbnailBase64: string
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
  const { language, t } = useLanguage()
  const inputRef = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [media, setMedia] = useState<{ imageBase64: string; thumbnailBase64: string } | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [category, setCategory] = useState<PurityCategory | null>(null)
  const [caption, setCaption] = useState('')
  const [location, setLocation] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(authorName)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestionNotice, setSuggestionNotice] = useState('')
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
    setSuggestionNotice('')
    setPreparing(true)
    try {
      const prepared = await preparePurityMedia(file)
      setPhoto(prepared.imageFile)
      setMedia({ imageBase64: prepared.imageBase64, thumbnailBase64: prepared.thumbnailBase64 })
      setPreviewUrl(URL.createObjectURL(prepared.imageFile))
    } catch {
      setPhoto(null)
      setMedia(null)
      setPreviewUrl('')
      setError(t('composer.errors.imageRequired'))
    } finally {
      setPreparing(false)
    }
  }

  const suggestCaption = async () => {
    if (!media || suggesting || preparing) return
    setSuggesting(true)
    setError('')
    setSuggestionNotice('')
    try {
      const suggestion = await suggestPurityAct(media.thumbnailBase64, language)
      if (!suggestion.approved) {
        setSuggestionNotice(suggestion.rejectionReason || t('composer.suggestionRejected'))
        return
      }
      if (!purityCategories.includes(suggestion.category)) {
        setSuggestionNotice(t('composer.suggestionFailed'))
        return
      }
      if (!suggestion.suggestedCaption.trim()) {
        setSuggestionNotice(t('composer.suggestionFailed'))
        return
      }
      setCategory(suggestion.category)
      setCaption(suggestion.suggestedCaption.slice(0, 180))
    } catch (reason) {
      const message = reason instanceof PurityServiceError && reason.code === 'rate_limited'
        ? reason.message || t('composer.rateLimited')
        : t('composer.suggestionFailed')
      setSuggestionNotice(message)
    } finally {
      setSuggesting(false)
    }
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void choosePhoto(event.dataTransfer.files[0])
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || preparing || suggesting) return
    if (!photo || !media || !category || !caption.trim()) {
      setError(!photo || !media ? t('composer.errors.imageRequired') : t('composer.errors.captionRequired'))
      return
    }
    const cleanName = draftName.trim() || authorName
    if (cleanName !== authorName) onRename(cleanName)
    setBusy(true)
    setError('')
    try {
      await onPublish({
        file: photo,
        imageBase64: media.imageBase64,
        thumbnailBase64: media.thumbnailBase64,
        category,
        caption: caption.trim(),
        location: location.trim(),
        authorName: cleanName,
      })
      setPublished(true)
      window.setTimeout(() => {
        setPublished(false)
        setBusy(false)
        setPhoto(null)
        setMedia(null)
        setPreviewUrl('')
        setCategory(null)
        setCaption('')
        setLocation('')
        onClose()
      }, 950)
    } catch (reason) {
      setBusy(false)
      const message = reason instanceof PurityServiceError && (reason.code === 'rejected' || reason.code === 'rate_limited')
        ? reason.message || (reason.code === 'rate_limited' ? t('composer.rateLimited') : t('composer.suggestionRejected'))
        : t('composer.errors.uploadFailed')
      setError(message)
    }
  }

  const removePhoto = () => {
    setPhoto(null)
    setMedia(null)
    setPreviewUrl('')
    setSuggestionNotice('')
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
                    {!busy && !preparing && !suggesting && <button className="composer-photo-remove" type="button" onClick={removePhoto} aria-label={t('composer.removePhoto')}><X size={16} /></button>}
                    <button className="composer-photo-change" type="button" disabled={busy || preparing || suggesting} onClick={() => inputRef.current?.click()}><ImagePlus size={16} />{t('composer.changePhoto')}</button>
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

              {photo && <button className="soft-button composer-suggest" data-testid="suggest-purity-act" type="button" onClick={() => void suggestCaption()} disabled={busy || preparing || suggesting} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, marginTop: 12, padding: '9px 14px', borderColor: '#a7def4', color: '#087cad', fontWeight: 800 }}>
                <Sparkles size={15} className={suggesting ? 'spin-soft' : ''} />{suggesting ? t('composer.suggesting') : t('composer.suggest')}
              </button>}
              {suggestionNotice && <p className="composer-suggestion-notice" role="status" style={{ margin: '8px 0 0', color: '#53758a', fontSize: 12 }}>{suggestionNotice}</p>}
              {preparing && <p role="status" style={{ margin: '8px 0 0', color: '#53758a', fontSize: 12 }}>{t('composer.preparingPhoto')}</p>}

              <fieldset className="composer-categories" disabled={busy || preparing || suggesting}>
                <legend>{t('composer.categoryLabel')}</legend>
                {categoryKeys.map(({ id, icon: Icon, key }) => (
                  <button key={id} type="button" className={`composer-category${category === id ? ' is-selected' : ''}`} onClick={() => setCategory(id)} aria-pressed={category === id}>
                    <Icon size={18} aria-hidden="true" /><span>{t(`composer.categories.${key}`)}</span>
                  </button>
                ))}
              </fieldset>

              <div className="composer-field">
                <label htmlFor="composer-caption">{t('composer.captionLabel')}</label>
                <textarea id="composer-caption" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={180} rows={2} placeholder={t('composer.captionPlaceholder')} disabled={busy || suggesting} />
                <small>{caption.length}/180</small>
              </div>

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
              {busy && <div className="composer-progress" aria-label={t('composer.verifying')}><span /></div>}

              <footer className="composer-modal__footer">
                <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>{t('composer.cancel')}</button>
                <button type="submit" className={`button-primary composer-submit${published ? ' is-published' : ''}`} disabled={busy || published || preparing || suggesting}>
                  {published ? <><Check size={17} />{t('composer.success')}</> : busy ? <><Sparkles size={17} className="spin-soft" />{t('composer.verifying')}</> : <><Sparkles size={17} />{t('composer.publish')}</>}
                </button>
              </footer>
            </form>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
