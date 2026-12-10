import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { languages, translate, type Language } from './translations'

const LANGUAGE_STORAGE_KEY = 'yetipure-language'

type LanguageContextValue = {
  language: Language
  setLanguage: (language: Language) => void
  t: (key: string, values?: Record<string, unknown>) => string
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

function detectLanguage(): Language {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (saved && languages.includes(saved as Language)) return saved as Language
  } catch {
    // Storage can be disabled; the browser locale is still available.
  }

  const browserLanguage = window.navigator.language.toLowerCase().split('-')[0]
  if (languages.includes(browserLanguage as Language)) return browserLanguage as Language
  return 'en'
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(detectLanguage)

  const setLanguage = useCallback((nextLanguage: Language) => {
    setLanguageState(nextLanguage)
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage)
    } catch {
      // Keep the selection for this session when storage is unavailable.
    }
  }, [])

  const t = useCallback<LanguageContextValue['t']>(
    (key, values) => translate(language, key, values),
    [language],
  )

  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext)
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider')
  return context
}
