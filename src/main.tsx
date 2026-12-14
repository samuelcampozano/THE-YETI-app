import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { LanguageProvider } from './i18n/LanguageContext'
import { AuthProvider } from './contexts/AuthContext'
import ErrorBoundary from './components/ErrorBoundary'
import SuiProviders from './components/SuiProviders'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const appBase = new URL(import.meta.env.BASE_URL, window.location.href)
  const serviceWorkerUrl = new URL('sw.js', appBase)
  void navigator.serviceWorker.register(serviceWorkerUrl, { scope: appBase.pathname }).catch(() => undefined)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <ErrorBoundary>
        <AuthProvider><SuiProviders><App /></SuiProviders></AuthProvider>
      </ErrorBoundary>
    </LanguageProvider>
  </StrictMode>,
)
