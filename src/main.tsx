import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { LanguageProvider } from './i18n/LanguageContext'
import { AuthProvider } from './contexts/AuthContext'
import ErrorBoundary from './components/ErrorBoundary'
import SuiProviders from './components/SuiProviders'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <ErrorBoundary>
        <AuthProvider><SuiProviders><App /></SuiProviders></AuthProvider>
      </ErrorBoundary>
    </LanguageProvider>
  </StrictMode>,
)
