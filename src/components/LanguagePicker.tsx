import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Check, ChevronDown, Globe2 } from 'lucide-react'
import { languages, languageNames, type Language } from '../i18n/translations'
import { useLanguage } from '../i18n/LanguageContext'

const codes: Record<Language, string> = {
  en: 'EN', es: 'ES', fr: 'FR', pt: 'PT', de: 'DE', ja: 'JA', ko: 'KO', zh: 'ZH',
}

export default function LanguagePicker() {
  const { language, setLanguage, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, languages.indexOf(language)))
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus()
  }, [open, activeIndex])

  const choose = (code: Language) => {
    setLanguage(code)
    setActiveIndex(languages.indexOf(code))
    setOpen(false)
    triggerRef.current?.focus()
  }

  const onOptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      const next = (index + offset + languages.length) % languages.length
      setActiveIndex(next)
      optionRefs.current[next]?.focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : languages.length - 1
      setActiveIndex(next)
      optionRefs.current[next]?.focus()
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(languages[index])
    }
  }

  return (
    <div ref={rootRef} className="language-picker" style={{ position: 'relative' }}>
      <button
        ref={triggerRef}
        type="button"
        className="soft-button language-picker__trigger"
        data-testid="language-picker-trigger"
        aria-label={`${t('language')}: ${languageNames[language]}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="language-picker-menu"
        onClick={() => {
          if (!open) setActiveIndex(Math.max(0, languages.indexOf(language)))
          setOpen((value) => !value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setActiveIndex(Math.max(0, languages.indexOf(language)))
            setOpen(true)
          }
        }}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 38, whiteSpace: 'nowrap' }}
      >
        <Globe2 size={15} aria-hidden="true" />
        <span aria-hidden="true">{codes[language]}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div
          id="language-picker-menu"
          className="language-picker__menu"
          role="menu"
          aria-label={t('language')}
          style={{
            position: 'absolute', zIndex: 100, top: 'calc(100% + 8px)', right: 0,
            width: 'min(250px, calc(100vw - 24px))', padding: 6, borderRadius: 16,
            border: '1px solid rgba(186, 230, 253, .9)', background: 'rgba(255,255,255,.96)',
            boxShadow: '0 14px 38px rgba(12,45,72,.18)', backdropFilter: 'blur(16px)',
          }}
        >
          {languages.map((code, index) => (
            <button
              key={code}
              ref={(node) => { optionRefs.current[index] = node }}
              type="button"
              role="menuitem"
              data-testid={`language-option-${code}`}
              aria-current={language === code ? 'true' : undefined}
              tabIndex={activeIndex === index ? 0 : -1}
              onClick={() => choose(code)}
              onFocus={() => setActiveIndex(index)}
              onKeyDown={(event) => onOptionKeyDown(event, index)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 40,
                padding: '8px 10px', border: 0, borderRadius: 11, background: language === code ? '#E0F2FE' : 'transparent',
                color: '#0C2D48', textAlign: 'left', cursor: 'pointer', font: 'inherit',
              }}
            >
              <span aria-hidden="true" style={{ width: 26, color: '#0284C7', fontSize: 12, fontWeight: 800 }}>{codes[code]}</span>
              <span style={{ flex: 1 }}>{languageNames[code]}</span>
              {language === code && <Check size={16} aria-hidden="true" color="#0284C7" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
