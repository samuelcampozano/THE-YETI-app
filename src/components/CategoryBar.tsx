import { LayoutGroup, motion } from 'framer-motion'
import { useLanguage } from '../i18n/LanguageContext'

export type Category = 'all' | 'clean_water' | 'beach_street' | 'zero_waste' | 'good_deed'
const categories: Category[] = ['all', 'clean_water', 'beach_street', 'zero_waste', 'good_deed']

type Props = { category: Category; onChange: (category: Category) => void }

export default function CategoryBar({ category, onChange }: Props) {
  const { t } = useLanguage()
  return (
    <LayoutGroup id="purity-categories">
      <nav className="category-bar" aria-label={t('categoriesLabel')}>
        {categories.map((item) => (
          <button key={item} type="button" className={`category-pill ${category === item ? 'selected' : ''}`} aria-pressed={category === item} onClick={() => onChange(item)}>
            {category === item && <motion.span className="category-active" layoutId="active-category-pill" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            {item === 'all' ? t('all') : t(`categories.${item}`)}
          </button>
        ))}
      </nav>
    </LayoutGroup>
  )
}
