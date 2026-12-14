export const purityCategories = ['clean_water', 'beach_street', 'zero_waste', 'good_deed'] as const

export type PurityCategory = (typeof purityCategories)[number]

export type Language = 'en' | 'es' | 'fr' | 'pt' | 'de' | 'ja' | 'ko' | 'zh'
export type LocaleTranslations = Partial<Record<Language, string>>
export type ActTranslations = LocaleTranslations & { locations?: LocaleTranslations }

export interface PurityAct {
  id: string
  author_name: string
  author_color: string
  category: PurityCategory
  caption: string
  location: string | null
  image_url: string
  upvotes: number
  wallet_address: string | null
  walrus_blob_id: string | null
  sui_tx_digest: string | null
  proof_sha256?: string | null
  source_lang: Language
  translations: ActTranslations | null
  impact_badges?: LocaleTranslations | null
  ai_verified?: boolean
  user_id?: string | null
  created_at: string
}

export interface PurityActInsert {
  author_name: string
  author_color: string
  category: PurityCategory
  caption: string
  location?: string | null
  image_url: string
  upvotes?: number
  wallet_address?: string | null
  walrus_blob_id?: string | null
  sui_tx_digest?: string | null
  source_lang?: Language
  translations?: ActTranslations
}

export interface Contributor {
  name: string
  color: string
  acts: number
  upvotes: number
  points: number
}

export interface PurityComment {
  id: string
  act_id: string
  author_name: string
  author_color: string
  body: string
  source_lang: Language
  translations: LocaleTranslations | null
  user_id?: string | null
  created_at: string
}
