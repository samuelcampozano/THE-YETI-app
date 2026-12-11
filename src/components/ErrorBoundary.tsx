import { Component, type ErrorInfo, type ReactNode } from 'react'
import { translate, type Language } from '../i18n/translations'

type Props = { children: ReactNode }
type State = { hasError: boolean }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Keep the recovery surface local and avoid exposing implementation details.
  }

  private language(): Language {
    try {
      const saved = window.localStorage.getItem('yetipure-language')
      if (saved === 'es' || saved === 'en' || saved === 'fr' || saved === 'pt') return saved
    } catch {
      // Use English when browser storage is unavailable.
    }
    return 'en'
  }

  render() {
    if (!this.state.hasError) return this.props.children
    const language = this.language()
    return (
      <main role="alert" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: 'linear-gradient(145deg,#F0F9FF,#E0F2FE,#F8FDFF)', color: '#0C2D48', textAlign: 'center' }}>
        <section style={{ maxWidth: 390, padding: 28, border: '1px solid #BAE6FD', borderRadius: 28, background: 'rgba(255,255,255,.9)', boxShadow: '0 20px 60px rgba(56,142,190,.12)' }}>
          <img src="./yeti-logo.png" alt="YetiPure" width="68" height="68" style={{ objectFit: 'contain' }} />
          <h1 style={{ margin: '14px 0 8px', font: '600 26px Fredoka, sans-serif' }}>{translate(language, 'errorBoundary.title')}</h1>
          <p style={{ margin: '0 0 20px', color: '#476B8A', lineHeight: 1.6 }}>{translate(language, 'errorBoundary.body')}</p>
          <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 44, padding: '0 22px', border: 0, borderRadius: 999, background: '#0EA5E9', color: 'white', fontWeight: 800, cursor: 'pointer' }}>
            {translate(language, 'errorBoundary.retry')}
          </button>
        </section>
      </main>
    )
  }
}
