const languages = ['es', 'en', 'fr', 'pt'] as const
type Language = (typeof languages)[number]
type ContentTable = 'purity_acts' | 'purity_comments'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
}

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && languages.includes(value as Language)
}

function getSecretKey() {
  const secretMap = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (secretMap) {
    try {
      const secrets = JSON.parse(secretMap) as Record<string, string>
      const key = secrets.default ?? Object.values(secrets)[0]
      if (key) return key
    } catch {
      // Fall back to the legacy injected variable for existing projects.
    }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
}

function cleanTranslation(value: string) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
}

function preserveLocationName(value: string) {
  const normalized = value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  return ['murcielago', 'malecon escenico', 'santa marianita', 'san mateo', 'tarqui', 'manta']
    .some((name) => normalized.includes(name))
}

async function translateText(text: string, source: Language, target: Language, signal: AbortSignal) {
  if (source === target || !text) return text
  const url = new URL('https://api.mymemory.translated.net/get')
  url.searchParams.set('q', text)
  url.searchParams.set('langpair', `${source}|${target}`)
  const result = await fetch(url, { signal })
  if (!result.ok) throw new Error('Translation provider is unavailable.')
  const payload = await result.json() as {
    responseStatus?: number
    responseData?: { translatedText?: string }
  }
  const translated = payload.responseData?.translatedText
  if (payload.responseStatus !== 200 || typeof translated !== 'string' || !translated.trim()) {
    throw new Error('Translation provider returned no text.')
  }
  return cleanTranslation(translated)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405)

  let input: {
    table?: unknown
    id?: unknown
    text?: unknown
    location?: unknown
    sourceLang?: unknown
  }
  try {
    input = await request.json()
  } catch {
    return response({ error: 'A valid JSON body is required.' }, 400)
  }

  const table = input.table
  const id = input.id
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  const location = typeof input.location === 'string' ? input.location.trim() : ''
  const sourceLang = input.sourceLang
  if (table !== 'purity_acts' && table !== 'purity_comments') return response({ error: 'Unsupported content type.' }, 400)
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return response({ error: 'A valid content id is required.' }, 400)
  }
  if (!text || text.length > 280 || (table === 'purity_acts' && text.length > 180)) {
    return response({ error: 'Text must contain between 1 and 280 characters.' }, 400)
  }
  if (location.length > 160) return response({ error: 'Location is too long.' }, 400)
  if (!isLanguage(sourceLang)) return response({ error: 'Choose a supported language.' }, 400)
  if (table === 'purity_comments' && location) return response({ error: 'Locations are only supported for acts.' }, 400)

  const projectUrl = Deno.env.get('SUPABASE_URL')
  const secretKey = getSecretKey()
  if (!projectUrl || !secretKey) return response({ error: 'Translation storage is unavailable.' }, 503)

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3400)
  const translations: Partial<Record<Language, string>> = { [sourceLang]: text }
  const locations: Partial<Record<Language, string>> = location
    ? (preserveLocationName(location) ? Object.fromEntries(languages.map((language) => [language, location])) : { [sourceLang]: location })
    : {}
  try {
    const translationRequests = languages.filter((language) => language !== sourceLang).flatMap((language) => [
      translateText(text, sourceLang, language, controller.signal)
        .then((value) => { translations[language] = value })
        .catch(() => undefined),
      ...(location && !preserveLocationName(location)
        ? [translateText(location, sourceLang, language, controller.signal)
          .then((value) => { locations[language] = value })
          .catch(() => undefined)]
        : []),
    ])
    await Promise.all(translationRequests)
  } finally {
    clearTimeout(timeout)
  }

  const translationsComplete = languages.every((language) => typeof translations[language] === 'string' && translations[language]!.length > 0)
  const locationsComplete = !location || languages.every((language) => typeof locations[language] === 'string' && locations[language]!.length > 0)
  if (!translationsComplete || !locationsComplete) {
    return response({ translations, ...(location ? { locations } : {}), sourceLang }, 503)
  }

  const textColumn = table === 'purity_acts' ? 'caption' : 'body'
  const updateUrl = new URL(`/rest/v1/${table}`, projectUrl)
  updateUrl.searchParams.set('id', `eq.${id}`)
  updateUrl.searchParams.set(textColumn, `eq.${text}`)
  const translationMap = table === 'purity_acts'
    ? { ...translations, ...(location ? { locations } : {}) }
    : translations
  const saved = await fetch(updateUrl, {
    method: 'PATCH',
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ translations: translationMap }),
    signal: AbortSignal.timeout(4000),
  })
  if (!saved.ok) return response({ error: 'Translations could not be saved.' }, 502)
  const rows = await saved.json().catch(() => []) as unknown[]
  if (!rows.length) return response({ error: 'The original text changed before translation finished.' }, 409)
  return response({ translations: translationMap, sourceLang })
})
