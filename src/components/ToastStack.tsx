import { AnimatePresence, motion } from 'framer-motion'
import { Check, Info, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'

export type ToastItem = {
  id: string
  message: string
  tone?: 'success' | 'info'
}

type ToastStackProps = {
  items: ToastItem[]
  onDismiss: (id: string) => void
}

export default function ToastStack({ items, onDismiss }: ToastStackProps) {
  const { t } = useLanguage()
  return (
    <div className="toast-stack" aria-live="polite" aria-relevant="additions">
      <AnimatePresence initial={false}>
        {items.map((toast) => (
          <motion.div
            key={toast.id}
            className={`toast-pill toast-pill--${toast.tone ?? 'info'}`}
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            role="status"
          >
            <span className="toast-pill__icon" aria-hidden="true">
              {toast.tone === 'success' ? <Check size={16} /> : <Info size={16} />}
            </span>
            <span>{toast.message}</span>
            <button
              className="toast-pill__close"
              type="button"
              aria-label={t('toast.dismiss')}
              onClick={() => onDismiss(toast.id)}
            >
              <X size={15} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
