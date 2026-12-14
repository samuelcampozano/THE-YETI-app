import { callCommentModel, errorResponse, hasAllLocales, isCerebrasConfigured, isLanguage, messageForLanguage, readSupabaseConfig, safeLanguage, usageResponse, validUuid } from '../_shared/cerebras.ts'
import { authServiceError, enforceAiQuota, estimateCerebrasCost, quotaResponseData, recordAiUsageTokens, requireAuthenticatedUser } from '../_shared/auth.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'
import { buildFallbackTranslations, validateTextSafety } from '../_shared/fallbackGuard.ts'

const locales = ['en', 'es', 'fr', 'pt', 'de', 'ja', 'ko', 'zh'] as const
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
        de: { type: 'string' },
        ja: { type: 'string' },
        ko: { type: 'string' },
        zh: { type: 'string' },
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
  const auth = await requireAuthenticatedUser(request)
  if (!auth.ok) return auth.response
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)

  const quotaResult = await enforceAiQuota(request, auth.yeti.user.id, 'comment')
  if (!quotaResult.ok) return quotaResult.response
  const quota = quotaResult.quota

  let input: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return jsonResponse(request, { error: 'invalid_request' }, 400)
    input = parsed as Record<string, unknown>
  } catch { return jsonResponse(request, { error: 'invalid_request' }, 400) }
  const language = safeLanguage(input.sourceLang)
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!isLanguage(input.sourceLang)) return jsonResponse(request, { error: 'invalid_language' }, 400)
  if (!validUuid(input.actId)) return jsonResponse(request, { error: 'invalid_post' }, 400)
  if (body.length < 2 || body.length > 280) return jsonResponse(request, { error: 'invalid_comment' }, 400)

  const hasCerebras = isCerebrasConfigured()

  let config: ReturnType<typeof readSupabaseConfig>
  try { config = readSupabaseConfig() } catch { return errorResponse(request, language) }

  if (!hasCerebras) {
    const safety = validateTextSafety(body, language, 'comment')
    if (!safety.approved) return jsonResponse(request, { error: 'rejected', message: safety.reason }, 422)

    let context: { caption: string; location: string | null } | null
    try { context = await readActContext(config.url, config.serviceKey, input.actId) } catch { return errorResponse(request, language) }
    if (!context) return jsonResponse(request, { error: 'post_not_found', message: messageForLanguage(language, 'service') }, 404)

    const translations = buildFallbackTranslations(body, language)
    const recorded = await recordAiUsageTokens(quota.ledger_id, 'deterministic-guard', 0, 0, 0)
    if (!recorded) return authServiceError(request, language)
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
        user_id: auth.yeti.user.id,
        author_name: auth.yeti.profile.handle,
        author_color: auth.yeti.profile.avatar_color,
        body,
        source_lang: language,
        translations,
      }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    if (!response?.ok) return errorResponse(request, language, 502)
    const rows = await response.json().catch(() => []) as Array<Record<string, unknown>>
    const comment = rows[0]
    if (!comment) return errorResponse(request, language, 502)
    return jsonResponse(request, { comment, mode: 'deterministic', remainingQuota: quotaResponseData(quota) }, 201)
  }

  let context: { caption: string; location: string | null } | null
  try { context = await readActContext(config.url, config.serviceKey, input.actId) } catch { return errorResponse(request, language) }
  if (!context) return jsonResponse(request, { error: 'post_not_found', message: messageForLanguage(language, 'service') }, 404)

  const startedAt = performance.now()
  let result
  try {
    result = await callCommentModel<{
      approved: boolean
      rejection_reason: string
      translations: Record<typeof locales[number], string>
    }>({
      maxTokens: 480,
      schemaName: 'purity_community_comment',
      schema: commentSchema,
      messages: [
        {
          role: 'system',
          content: `You moderate short replies for a warm environmental community. Approve genuine friendly, relevant remarks in any language. Reject gibberish (including isolated repeated letters, random digits, or keyboard mashes), spam or promotional links, profanity, hate, harassment, NSFW, threats, XSS or SQL injection strings, and comments unrelated to the post. If approved, translate naturally and idiomatically into English, Spanish, French, Portuguese, German, Japanese, Korean, and Simplified Chinese while preserving the original meaning. Keep the original source-language text exactly in its matching translation. If rejected, use a brief kind explanation in ${({ es: 'Spanish', en: 'English', fr: 'French', pt: 'Portuguese', de: 'German', ja: 'Japanese', ko: 'Korean', zh: 'Simplified Chinese' } as Record<string, string>)[language]}.`,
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

  const usageRecorded = await recordAiUsageTokens(
    quota.ledger_id,
    result.usage.model,
    result.usage.promptTokens,
    result.usage.completionTokens,
    estimateCerebrasCost(result.usage.model, result.usage.promptTokens, result.usage.completionTokens),
  )
  if (!usageRecorded) return authServiceError(request, language)

  const decision = result.value
  if (typeof decision.approved !== 'boolean'
    || typeof decision.rejection_reason !== 'string') {
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }
  if (!decision.approved) {
    const message = decision.rejection_reason.trim().slice(0, 180) || messageForLanguage(language, 'rejected')
    return usageResponse(request, { error: 'rejected', message, remainingQuota: quotaResponseData(quota) }, 422, result.usage)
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
      user_id: auth.yeti.user.id,
      author_name: auth.yeti.profile.handle,
      author_color: auth.yeti.profile.avatar_color,
      body,
      source_lang: language,
      translations,
    }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null)
  if (!response?.ok) return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  const rows = await response.json().catch(() => []) as Array<Record<string, unknown>>
  if (!rows[0]) return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  return usageResponse(request, { comment: rows[0], remainingQuota: quotaResponseData(quota), latencyMs: Math.round(performance.now() - startedAt) }, 201, result.usage)
})
