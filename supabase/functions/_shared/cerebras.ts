import { jsonResponse } from './cors.ts'

export const languages = ['en', 'es', 'fr', 'pt', 'de', 'ja', 'ko', 'zh'] as const
export type Language = (typeof languages)[number]
export type Model = 'qwen-3.8-27b' | 'gpt-oss-120b'
export type Usage = { promptTokens: number; completionTokens: number; model: Model }

type Schema = Record<string, unknown>
type Message = {
  role: 'system' | 'user'
  content: string | Array<Record<string, unknown>>
}

export type StructuredCall = {
  model: Model
  reasoningEffort: 'none' | 'low'
  maxTokens: number
  schemaName: string
  schema: Schema
  messages: Message[]
}

export type StructuredResult<T> = {
  value: T
  usage: Usage
  latencyMs: number
}

export class CerebrasError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'CerebrasError'
  }
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && languages.includes(value as Language)
}

export function messageForLanguage(language: Language, kind: 'rateLimit' | 'service' | 'rejected') {
  const messages: Record<Language, Record<typeof kind, string>> = {
    es: {
      rateLimit: 'Un momento, Yeti. Inténtalo de nuevo en un minuto.',
      service: 'No pudimos completar esto ahora. Inténtalo de nuevo.',
      rejected: 'Probemos con un gesto de cuidado para la naturaleza.',
    },
    en: {
      rateLimit: 'One moment, Yeti. Try again in a minute.',
      service: 'We couldn’t finish that just now. Please try again.',
      rejected: 'Try sharing a small act of care for nature.',
    },
    fr: {
      rateLimit: 'Un instant, Yéti. Réessaie dans une minute.',
      service: 'Impossible de terminer pour le moment. Réessaie.',
      rejected: 'Partage plutôt un geste pour prendre soin de la nature.',
    },
    pt: {
      rateLimit: 'Um instante, Yeti. Tente de novo em um minuto.',
      service: 'Não foi possível concluir agora. Tente novamente.',
      rejected: 'Compartilhe um gesto de cuidado com a natureza.',
    },
    de: {
      rateLimit: 'Einen Moment, Yeti. Versuch es in einer Minute erneut.',
      service: 'Das hat gerade nicht geklappt. Bitte versuche es noch einmal.',
      rejected: 'Teile eine kleine Tat für die Natur.',
    },
    ja: {
      rateLimit: '少し待ってから、もう一度お試しください。',
      service: '今は完了できませんでした。もう一度お試しください。',
      rejected: '自然を大切にする行動を共有してください。',
    },
    ko: {
      rateLimit: '잠시 후 다시 시도해 주세요.',
      service: '지금은 완료할 수 없어요. 다시 시도해 주세요.',
      rejected: '자연을 위한 작은 행동을 공유해 주세요.',
    },
    zh: {
      rateLimit: '请稍等一分钟后再试。',
      service: '暂时无法完成，请稍后重试。',
      rejected: '分享一个关爱自然的小行动吧。',
    },
  }
  return messages[language][kind]
}

export function safeLanguage(value: unknown): Language {
  return isLanguage(value) ? value : 'en'
}

export function readSupabaseConfig() {
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) throw new Error('Supabase service configuration is unavailable.')
  return { url: url.replace(/\/$/, ''), serviceKey }
}

export function isCerebrasConfigured() {
  return Boolean(Deno.env.get('CEREBRAS_API_KEY')?.trim())
}

export async function callCerebrasStructured<T>(input: StructuredCall): Promise<StructuredResult<T>> {
  const apiKey = Deno.env.get('CEREBRAS_API_KEY')
  if (!apiKey) throw new CerebrasError('Cerebras service is unavailable.')
  const startedAt = performance.now()
  let response: Response
  try {
    response = await fetch('https://api.cerebras.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: input.model,
        reasoning_effort: input.reasoningEffort,
        max_tokens: input.maxTokens,
        temperature: 0,
        messages: input.messages,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: input.schemaName,
            strict: true,
            schema: input.schema,
          },
        },
      }),
      signal: AbortSignal.timeout(12_000),
    })
  } catch {
    throw new CerebrasError('Cerebras request could not be reached.')
  }

  if (!response.ok) throw new CerebrasError('Cerebras rejected the structured request.', response.status)
  let payload: {
    choices?: Array<{ message?: { content?: unknown } }>
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
  }
  try {
    payload = await response.json()
  } catch {
    throw new CerebrasError('Cerebras returned an unreadable response.', response.status)
  }

  const content = payload.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new CerebrasError('Cerebras returned an empty structured response.', response.status)
  }
  let value: T
  try {
    value = JSON.parse(content) as T
  } catch {
    throw new CerebrasError('Cerebras returned invalid structured data.', response.status)
  }
  return {
    value,
    latencyMs: Math.round(performance.now() - startedAt),
    usage: {
      promptTokens: Number(payload.usage?.prompt_tokens ?? 0),
      completionTokens: Number(payload.usage?.completion_tokens ?? 0),
      model: input.model,
    },
  }
}

export async function enforceAiRateLimit(request: Request, language: Language): Promise<Response | null> {
  let config: ReturnType<typeof readSupabaseConfig>
  try {
    config = readSupabaseConfig()
  } catch {
    return jsonResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 503)
  }

  const cloudflareIp = request.headers.get('cf-connecting-ip')?.trim()
  const forwardedHops = request.headers.get('x-forwarded-for')?.split(',').map((value) => value.trim()).filter(Boolean)
  const clientIp = cloudflareIp || forwardedHops?.at(-1) || 'unknown-client'
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${config.serviceKey}\u0000${clientIp}`),
  )
  const ipHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  let response: Response
  try {
    response = await fetch(`${config.url}/rest/v1/rpc/check_ai_rate_limit`, {
      method: 'POST',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_ip_hash: ipHash, p_limit: 6 }),
      signal: AbortSignal.timeout(4_000),
    })
  } catch {
    return jsonResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 503)
  }
  if (!response.ok) {
    return jsonResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 503)
  }
  const allowed = await response.json().catch(() => false)
  if (allowed !== true) {
    return jsonResponse(request, { error: 'rate_limited', message: messageForLanguage(language, 'rateLimit') }, 429)
  }
  return null
}

export function usageResponse(
  request: Request,
  body: Record<string, unknown>,
  status: number,
  usage: Usage,
) {
  return jsonResponse(request, body, status, usage)
}

export function errorResponse(request: Request, language: Language, status = 503) {
  return jsonResponse(request, {
    error: 'service_temporarily_unavailable',
    message: messageForLanguage(language, 'service'),
  }, status)
}

export function validUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function decodeImageDataUri(value: unknown, maxEncodedBytes: number): { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' } | null {
  if (typeof value !== 'string' || value.length > maxEncodedBytes) return null
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match || match[2].length % 4 !== 0) return null
  let decoded: string
  try { decoded = atob(match[2]) } catch { return null }
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0))
  const isJpeg = match[1] === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const isPng = match[1] === 'image/png'
    && bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  if (!isJpeg && !isPng) return null
  return { bytes, mimeType: match[1] as 'image/jpeg' | 'image/png' }
}

export function hasAllLocales(value: unknown): value is Record<Language, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return languages.every((language) => typeof record[language] === 'string' && Boolean(record[language]?.trim()))
}

export async function callCommentModel<T>(input: Omit<StructuredCall, 'model' | 'reasoningEffort'>): Promise<StructuredResult<T>> {
  try {
    return await callCerebrasStructured<T>({ ...input, model: 'gpt-oss-120b', reasoningEffort: 'low' })
  } catch {
    return await callCerebrasStructured<T>({ ...input, model: 'qwen-3.8-27b', reasoningEffort: 'none' })
  }
}
