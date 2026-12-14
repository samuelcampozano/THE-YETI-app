import type { Language } from './cerebras.ts'

type GuardResult = { approved: true } | { approved: false; reason: string }
type ImageResult =
  | { approved: true; bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }
  | { approved: false; reason: string }

type ReasonKey = 'shortPost' | 'shortComment' | 'gibberish' | 'spam' | 'unsafe' | 'image'

const localizedReasons: Record<Language, Record<ReasonKey, string>> = {
  en: {
    shortPost: 'Tell us a little more about this kind act.', shortComment: 'Add a few more words to share your note.',
    gibberish: 'Check the text and describe your act in your own words.', spam: 'Let’s share real acts of care, without links or promotions.',
    unsafe: 'Let’s keep this space kind and safe for everyone.', image: 'Choose a clear photo and try again.',
  },
  es: {
    shortPost: 'Cuéntanos un poco más sobre este gesto.', shortComment: 'Escribe un poquito más para compartir tu mensaje.',
    gibberish: 'Revisa el texto y cuéntanos tu gesto con tus palabras.', spam: 'Compartamos gestos reales de cuidado, sin enlaces ni promociones.',
    unsafe: 'Mantengamos este espacio amable y seguro para todos.', image: 'Elige una foto clara y vuelve a intentarlo.',
  },
  fr: {
    shortPost: 'Raconte-nous un peu plus ce beau geste.', shortComment: 'Ajoute quelques mots pour partager ton message.',
    gibberish: 'Vérifie le texte et raconte ton geste avec tes mots.', spam: 'Partageons de vrais gestes, sans liens ni promotions.',
    unsafe: 'Gardons cet espace bienveillant et sûr pour tout le monde.', image: 'Choisis une photo nette et réessaie.',
  },
  pt: {
    shortPost: 'Conte um pouco mais sobre esse gesto bonito.', shortComment: 'Escreva mais algumas palavras para compartilhar seu recado.',
    gibberish: 'Confira o texto e conte seu gesto com suas palavras.', spam: 'Vamos compartilhar gestos reais, sem links ou promoções.',
    unsafe: 'Vamos manter este espaço gentil e seguro para todos.', image: 'Escolha uma foto nítida e tente de novo.',
  },
  de: {
    shortPost: 'Erzähl uns etwas mehr über diese gute Tat.', shortComment: 'Schreib noch ein paar Worte zu deinem Beitrag.',
    gibberish: 'Prüfe den Text und beschreibe deine Tat mit eigenen Worten.', spam: 'Teile echte gute Taten – ohne Links oder Werbung.',
    unsafe: 'Lass uns diesen Ort freundlich und sicher halten.', image: 'Wähle ein gut erkennbares Foto und versuche es erneut.',
  },
  ja: {
    shortPost: 'この素敵な行動について、もう少し教えてください。', shortComment: 'メッセージにもう少し言葉を添えてください。',
    gibberish: '文章を確認して、自分の言葉で行動を説明してください。', spam: 'リンクや宣伝ではなく、実際の思いやりを共有しましょう。',
    unsafe: '誰もが安心できる、思いやりのある場所にしましょう。', image: '内容がはっきり見える写真を選んでもう一度お試しください。',
  },
  ko: {
    shortPost: '이 좋은 행동에 대해 조금 더 들려주세요.', shortComment: '메시지를 몇 마디 더 적어주세요.',
    gibberish: '글을 확인하고 자신의 말로 행동을 설명해 주세요.', spam: '링크나 홍보 대신 실제로 배려한 순간을 나눠요.',
    unsafe: '모두가 편안하고 안전한 공간을 함께 만들어요.', image: '잘 보이는 사진을 선택한 뒤 다시 시도해 주세요.',
  },
  zh: {
    shortPost: '再多分享一点这件善举吧。', shortComment: '再写几句话分享你的留言吧。',
    gibberish: '请检查文字，并用自己的话描述这次行动。', spam: '分享真实的关爱行动，请勿添加链接或推广内容。',
    unsafe: '让我们一起维护友善、安全的交流空间。', image: '请选择一张清晰的照片，然后重试。',
  },
}

const blockedTerms = [
  'kill', 'murder', 'shoot', 'bomb', 'rape', 'terrorist', 'nigger', 'faggot', 'retard', 'fuck', 'motherfucker', 'cunt', 'bitch', 'whore', 'slut',
  'matar', 'asesinar', 'disparar', 'bomba', 'violar', 'amenaza', 'puta', 'puto', 'mierda', 'joder', 'coño', 'maricon', 'marica', 'perra',
  'tuer', 'assassiner', 'tirer', 'bombe', 'violer', 'menace', 'putain', 'merde', 'connard', 'salope', 'encule',
  'assassinar', 'atirar', 'estuprar', 'ameaca', 'caralho', 'porra', 'merda', 'viado', 'vagabunda',
  '殺す', '殺害', '爆弾', '죽여', '살해', '폭탄', '杀人', '杀死', '炸弹',
]
const promoPhrases = ['win free crypto', 'claim now', 'airdrop', 'buy followers', 'casino', 'onlyfans']
const obviousGibberish = ['asdf', 'qwerty', '12345', 'test 123']
const vowels = new Set(['a', 'e', 'i', 'o', 'u', 'y'])

function safeLanguage(language: string): Language {
  return language === 'es' || language === 'fr' || language === 'pt' || language === 'de' || language === 'ja' || language === 'ko' || language === 'zh' || language === 'en' ? language : 'en'
}

function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function words(text: string) {
  return text.match(/[\p{L}\p{N}]+/gu) ?? []
}

function localized(language: string, key: ReasonKey) {
  return localizedReasons[safeLanguage(language)][key]
}

export function validateTextSafety(text: string, sourceLang: string, kind: 'post' | 'comment'): GuardResult {
  const normalized = normalize(text)
  const tokens = words(normalized)
  const minLength = kind === 'post' ? 8 : 3
  const usesCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(normalized)
  const enoughPostWords = usesCjk ? tokens.length >= 1 : tokens.length >= 2
  if (normalized.length < minLength || (kind === 'post' && !enoughPostWords)) {
    return { approved: false, reason: localized(sourceLang, kind === 'post' ? 'shortPost' : 'shortComment') }
  }
  if (!/\p{L}/u.test(normalized) || /(.)\1{4,}/iu.test(normalized)) {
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
  const padded = ` ${normalized.replace(/[^\p{L}\p{N}]+/gu, ' ')} `
  if (blockedTerms.some((term) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(term)
    ? normalized.includes(term)
    : padded.includes(` ${term} `))) {
    return { approved: false, reason: localized(sourceLang, 'unsafe') }
  }

  const latinLetters = normalized.match(/[a-z]/g) ?? []
  const vowelCount = latinLetters.reduce((total, letter) => total + Number(vowels.has(letter)), 0)
  if (latinLetters.length >= 8 && vowelCount < 2) {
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
    clean_water: {
      es: 'Cuidado del agua', en: 'Clean water care', fr: 'Eau préservée', pt: 'Água cuidada',
      de: 'Wasser schützen', ja: '水を大切に', ko: '물을 아껴요', zh: '守护水资源',
    },
    beach_street: {
      es: 'Espacio más limpio', en: 'Cleaner space', fr: 'Espace plus propre', pt: 'Espaço mais limpo',
      de: 'Saubere Umgebung', ja: '街をきれいに', ko: '깨끗한 동네', zh: '让街区更洁净',
    },
    zero_waste: {
      es: 'Menos residuos', en: 'Less waste', fr: 'Zéro déchet', pt: 'Menos resíduos',
      de: 'Weniger Abfall', ja: 'ごみを減らす', ko: '쓰레기 줄이기', zh: '减少废弃物',
    },
    good_deed: {
      es: 'Buen gesto local', en: 'Community kindness', fr: 'Geste solidaire', pt: 'Bom gesto local',
      de: 'Gutes für die Nachbarschaft', ja: '地域への思いやり', ko: '이웃을 위한 선행', zh: '温暖社区行动',
    },
  } as const
  return badges[category as keyof typeof badges] ?? badges.good_deed
}

export function buildFallbackTranslations(text: string, _sourceLang: string) {
  return { es: text, en: text, fr: text, pt: text, de: text, ja: text, ko: text, zh: text }
}
