import type { Language } from './cerebras.ts'

type GuardResult = { approved: true } | { approved: false; reason: string }
type ImageResult =
  | { approved: true; bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }
  | { approved: false; reason: string }

const localizedReasons: Record<Language, Record<'shortPost' | 'shortComment' | 'gibberish' | 'spam' | 'unsafe' | 'image', string>> = {
  es: {
    shortPost: 'Cuéntanos un poco más sobre este gesto.',
    shortComment: 'Escribe un poquito más para compartir tu mensaje.',
    gibberish: 'Revisa el texto y cuéntanos tu gesto con tus palabras.',
    spam: 'Compartamos gestos reales de cuidado, sin enlaces ni promociones.',
    unsafe: 'Mantengamos este espacio amable y seguro para todos.',
    image: 'Elige una foto clara y vuelve a intentarlo.',
  },
  en: {
    shortPost: 'Tell us a little more about this kind act.',
    shortComment: 'Add a few more words to share your note.',
    gibberish: 'Check the text and describe your act in your own words.',
    spam: 'Let’s share real acts of care, without links or promotions.',
    unsafe: 'Let’s keep this space kind and safe for everyone.',
    image: 'Choose a clear photo and try again.',
  },
  fr: {
    shortPost: 'Raconte-nous un peu plus ce beau geste.',
    shortComment: 'Ajoute quelques mots pour partager ton message.',
    gibberish: 'Vérifie le texte et raconte ton geste avec tes mots.',
    spam: 'Partageons de vrais gestes, sans liens ni promotions.',
    unsafe: 'Gardons cet espace bienveillant et sûr pour tout le monde.',
    image: 'Choisis une photo nette et réessaie.',
  },
  pt: {
    shortPost: 'Conte um pouco mais sobre esse gesto bonito.',
    shortComment: 'Escreva mais algumas palavras para compartilhar seu recado.',
    gibberish: 'Confira o texto e conte seu gesto com suas palavras.',
    spam: 'Vamos compartilhar gestos reais, sem links ou promoções.',
    unsafe: 'Vamos manter este espaço gentil e seguro para todos.',
    image: 'Escolha uma foto nítida e tente de novo.',
  },
}

const blockedTerms = [
  // Threats and severe abuse across the four supported languages.
  'kill', 'murder', 'shoot', 'bomb', 'rape', 'terrorist', 'nigger', 'faggot', 'retard', 'fuck', 'motherfucker', 'cunt', 'bitch', 'whore', 'slut',
  'matar', 'asesinar', 'disparar', 'bomba', 'violar', 'amenaza', 'puta', 'puto', 'mierda', 'joder', 'coño', 'maricon', 'marica', 'perra',
  'tuer', 'assassiner', 'tirer', 'bombe', 'violer', 'menace', 'putain', 'merde', 'connard', 'salope', 'encule',
  'assassinar', 'atirar', 'estuprar', 'ameaca', 'caralho', 'porra', 'merda', 'viado', 'vagabunda',
]
const promoPhrases = ['win free crypto', 'claim now', 'airdrop', 'buy followers', 'casino', 'onlyfans']
const obviousGibberish = ['asdf', 'qwerty', '12345', 'test 123']
const vowels = new Set(['a', 'e', 'i', 'o', 'u', 'y'])

function safeLanguage(language: string): Language {
  return language === 'es' || language === 'fr' || language === 'pt' || language === 'en' ? language : 'en'
}

function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function words(text: string) {
  return text.match(/[a-z0-9]+/g) ?? []
}

function localized(language: string, key: keyof typeof localizedReasons.en) {
  return localizedReasons[safeLanguage(language)][key]
}

export function validateTextSafety(text: string, sourceLang: string, kind: 'post' | 'comment'): GuardResult {
  const normalized = normalize(text)
  const tokens = words(normalized)
  if (kind === 'post' && (normalized.length < 8 || tokens.filter((token) => /[a-z]/.test(token)).length < 2)) {
    return { approved: false, reason: localized(sourceLang, 'shortPost') }
  }
  if (kind === 'comment' && normalized.length < 3) {
    return { approved: false, reason: localized(sourceLang, 'shortComment') }
  }
  if (!/[a-z0-9]/.test(normalized) || /(.)\1{4,}/i.test(normalized)) {
    return { approved: false, reason: localized(sourceLang, 'gibberish') }
  }

  if (/(?:https?:\/\/|www\.|t\.me\/|bit\.ly)/i.test(normalized) || promoPhrases.some((phrase) => normalized.includes(phrase))) {
    return { approved: false, reason: localized(sourceLang, 'spam') }
  }
  if (obviousGibberish.some((phrase) => normalized.includes(phrase)) || /\b(?:z{2,}|x{5,}|q{5,})\b/i.test(normalized)) {
    return { approved: false, reason: localized(sourceLang, 'gibberish') }
  }

  if (/(?:<\s*script\b|\bonerror\s*=|\bonload\s*=|\bunion\s+select\b|\bdrop\s+table\b|\b(?:select|insert|update|delete)\s+.+\s+from\b)/i.test(normalized)) {
    return { approved: false, reason: localized(sourceLang, 'unsafe') }
  }
  const padded = ` ${normalized.replace(/[^a-z0-9]+/g, ' ')} `
  if (blockedTerms.some((term) => padded.includes(` ${term} `))) {
    return { approved: false, reason: localized(sourceLang, 'unsafe') }
  }

  const letters = normalized.match(/[a-z]/g) ?? []
  const vowelCount = letters.reduce((total, letter) => total + Number(vowels.has(letter)), 0)
  if (letters.length >= 8 && vowelCount < 2) {
    return { approved: false, reason: localized(sourceLang, 'gibberish') }
  }
  return { approved: true }
}

export function validateImagePayload(imageBase64: string, sourceLang = 'en'): ImageResult {
  const failure = (): ImageResult => ({ approved: false, reason: localized(sourceLang, 'image') })
  if (typeof imageBase64 !== 'string' || imageBase64.length > 650_000) return failure()
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(imageBase64)
  if (!match || match[2].length % 4 !== 0) return failure()
  let binary: string
  try { binary = atob(match[2]) } catch { return failure() }
  if (binary.length < 6_000 || binary.length > 450_000) return failure()
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  const jpeg = match[1] === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const png = match[1] === 'image/png' && bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  if (!jpeg && !png) return failure()
  return { approved: true, bytes, mimeType: match[1] as 'image/jpeg' | 'image/png' }
}

export function getDeterministicImpactBadges(category: string) {
  const badges = {
    clean_water: { es: 'Cuidado del agua', en: 'Clean water care', fr: 'Eau préservée', pt: 'Água cuidada' },
    beach_street: { es: 'Espacio más limpio', en: 'Cleaner space', fr: 'Espace plus propre', pt: 'Espaço mais limpo' },
    zero_waste: { es: 'Menos residuos', en: 'Less waste', fr: 'Zéro déchet', pt: 'Menos resíduos' },
    good_deed: { es: 'Buen gesto local', en: 'Community kindness', fr: 'Geste solidaire', pt: 'Bom gesto local' },
  } as const
  return badges[category as keyof typeof badges] ?? badges.good_deed
}

export function buildFallbackTranslations(text: string, _sourceLang: string) {
  return { es: text, en: text, fr: text, pt: text }
}
