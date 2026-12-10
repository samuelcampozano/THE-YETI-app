import { callCommentModel, enforceAiRateLimit, errorResponse, hasAllLocales, isLanguage, messageForLanguage, readSupabaseConfig, safeLanguage, usageResponse, validUuid } from '../_shared/cerebras.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'

const locales = ['es', 'en', 'fr', 'pt'] as const
const commentSchema = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    rejection_reason: { type: 'string' },
    translations: {
      type: 'object',
      properties: {
        es: { type: 'string' },
        en: { type: 'string' },
        fr: { type: 'string' },
        pt: { type: 'string' },
      },
      required: [...locales],
      additionalProperties: false,
    },
  },
  required: ['approved', 'rejection_reason', 'translations'],
  additionalProperties: false,
}

function validTranslations(value: unknown) {
  return hasAllLocales(value) && locales.every((locale) => value[locale].trim().length <= 560)
}

async function readActContext(url: string, key: string, actId: string) {
  const query = new URL(`${url}/rest/v1/purity_acts`)
  query.searchParams.set('select', 'caption,location')
  query.searchParams.set('id', `eq.${actId}`)
  const response = await fetch(query, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(4_000),
  })
  if (!response.ok) throw new Error('Post lookup failed.')
  const rows = await response.json() as Array<{ caption: string; location: string | null }>
  return rows[0] ?? null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflightResponse(request)
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)

  let input: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return jsonResponse(request, { error: 'invalid_request' }, 400)
    input = parsed as Record<string, unknown>
  } catch { return jsonResponse(request, { error: 'invalid_request' }, 400) }
  const language = safeLanguage(input.sourceLang)
  const authorName = typeof input.authorName === 'string' ? input.authorName.trim() : ''
  const authorColor = typeof input.authorColor === 'string' ? input.authorColor.trim() : ''
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!isLanguage(input.sourceLang)) return jsonResponse(request, { error: 'invalid_language' }, 400)
  if (!validUuid(input.actId)) return jsonResponse(request, { error: 'invalid_post' }, 400)
  if (body.length < 2 || body.length > 280) return jsonResponse(request, { error: 'invalid_comment' }, 400)
  if (authorName.length < 2 || authorName.length > 32 || !/^[\p{L}\p{N} _#.-]+$/u.test(authorName)) return jsonResponse(request, { error: 'invalid_author' }, 400)
  if (!/^#[0-9a-f]{6}$/i.test(authorColor)) return jsonResponse(request, { error: 'invalid_author_color' }, 400)

  const limited = await enforceAiRateLimit(request, language)
  if (limited) return limited

  let config: ReturnType<typeof readSupabaseConfig>
  try { config = readSupabaseConfig() } catch { return errorResponse(request, language) }
  let context: { caption: string; location: string | null } | null
  try { context = await readActContext(config.url, config.serviceKey, input.actId) } catch { return errorResponse(request, language) }
  if (!context) return jsonResponse(request, { error: 'post_not_found', message: messageForLanguage(language, 'service') }, 404)

  const startedAt = performance.now()
  let result
  try {
    result = await callCommentModel<{
      approved: boolean
      rejection_reason: string
      translations: Record<'es' | 'en' | 'fr' | 'pt', string>
    }>({
      maxTokens: 320,
      schemaName: 'purity_community_comment',
      schema: commentSchema,
      messages: [
        {
          role: 'system',
          content: `You moderate short replies for a warm environmental community. Approve genuine friendly, relevant remarks in any language. Reject gibberish (including isolated repeated letters, random digits, or keyboard mashes), spam or promotional links, profanity, hate, harassment, NSFW, threats, XSS or SQL injection strings, and comments unrelated to the post. If approved, translate naturally and idiomatically into Spanish, English, French, and Portuguese while preserving the original meaning. Keep the original source-language text exactly in its matching translation. If rejected, use a brief kind explanation in ${({ es: 'Spanish', en: 'English', fr: 'French', pt: 'Portuguese' } as Record<string, string>)[language]}.`,
        },
        {
          role: 'user',
          content: JSON.stringify({ post: context, comment: body, sourceLanguage: language }),
        },
      ],
    })
  } catch {
    return errorResponse(request, language, 502)
  }

  const decision = result.value
  if (typeof decision.approved !== 'boolean'
    || typeof decision.rejection_reason !== 'string') {
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }
  if (!decision.approved) {
    const message = decision.rejection_reason.trim().slice(0, 180) || messageForLanguage(language, 'rejected')
    return usageResponse(request, { error: 'rejected', message }, 422, result.usage)
  }
  if (!validTranslations(decision.translations)) {
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }

  const translations = { ...decision.translations, [language]: body }
  const response = await fetch(`${config.url}/rest/v1/purity_comments`, {
    method: 'POST',
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      act_id: input.actId,
      author_name: authorName,
      author_color: authorColor,
      body,
      source_lang: language,
      translations,
    }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null)
  if (!response?.ok) return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  const rows = await response.json().catch(() => []) as Array<Record<string, unknown>>
  if (!rows[0]) return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  return usageResponse(request, { comment: rows[0], latencyMs: Math.round(performance.now() - startedAt) }, 201, result.usage)
})
