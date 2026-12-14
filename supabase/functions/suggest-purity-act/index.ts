import { callCerebrasStructured, decodeImageDataUri, errorResponse, isCerebrasConfigured, isLanguage, messageForLanguage, safeLanguage, usageResponse } from '../_shared/cerebras.ts'
import { authServiceError, enforceAiQuota, estimateCerebrasCost, quotaResponseData, recordAiUsageTokens, requireAuthenticatedUser } from '../_shared/auth.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'

const categories = ['clean_water', 'beach_street', 'zero_waste', 'good_deed'] as const
const suggestionSchema = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    category: { type: 'string', enum: [...categories] },
    suggested_caption: { type: 'string' },
    rejection_reason: { type: 'string' },
  },
  required: ['approved', 'category', 'suggested_caption', 'rejection_reason'],
  additionalProperties: false,
}

function languageName(language: string) {
  return ({ es: 'Spanish', en: 'English', fr: 'French', pt: 'Portuguese', de: 'German', ja: 'Japanese', ko: 'Korean', zh: 'Simplified Chinese' } as Record<string, string>)[language] ?? 'English'
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflightResponse(request)
  if (request.method === 'GET') {
    const aiEnabled = isCerebrasConfigured()
    return jsonResponse(request, { aiEnabled, mode: aiEnabled ? 'cerebras' : 'deterministic' }, 200)
  }
  const auth = await requireAuthenticatedUser(request)
  if (!auth.ok) return auth.response
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)
  if (!isCerebrasConfigured()) return jsonResponse(request, { available: false, mode: 'deterministic' }, 200)

  let input: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return jsonResponse(request, { error: 'invalid_request' }, 400)
    input = parsed as Record<string, unknown>
  } catch { return jsonResponse(request, { error: 'invalid_request' }, 400) }
  const language = safeLanguage(input.lang)
  if (!isLanguage(input.lang)) return jsonResponse(request, { error: 'invalid_language' }, 400)
  const thumbnail = decodeImageDataUri(input.thumbnailBase64, 120 * 1024)
  if (!thumbnail || thumbnail.bytes.length > 45 * 1024) {
    return jsonResponse(request, { error: 'invalid_image', message: 'Choose a clear photo under 45 KB.' }, 400)
  }
  const quotaResult = await enforceAiQuota(request, auth.yeti.user.id, 'suggest')
  if (!quotaResult.ok) return quotaResult.response
  const quota = quotaResult.quota

  const imageUrl = `data:${thumbnail.mimeType};base64,${(input.thumbnailBase64 as string).split(',')[1]}`
  const startedAt = performance.now()
  try {
    const result = await callCerebrasStructured<{
      approved: boolean
      category: typeof categories[number]
      suggested_caption: string
      rejection_reason: string
    }>({
      model: 'qwen-3.8-27b',
      reasoningEffort: 'none',
      maxTokens: 240,
      schemaName: 'purity_act_suggestion',
      schema: suggestionSchema,
      messages: [
        {
          role: 'system',
          content: `Review the photo for a genuine act of environmental or community care. Approve clean water care, beach or street cleanup, reusable items, recycling, composting, animal care, planting, and wholesome eco-friendly deeds. Reject NSFW content, screenshots, memes, violence, blank or unreadable images, and unrelated scenes. If approved, choose one matching category. Write one natural, warm caption in ${languageName(language)} with at most 120 characters and no hashtags. If rejected, give a short gentle reason in ${languageName(language)}. Use a short safe caption and good_deed category when rejected.`,
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Review this photo and suggest an editable caption.' },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        },
      ],
    })
    const usageRecorded = await recordAiUsageTokens(
      quota.ledger_id,
      result.usage.model,
      result.usage.promptTokens,
      result.usage.completionTokens,
      estimateCerebrasCost(result.usage.model, result.usage.promptTokens, result.usage.completionTokens),
    )
    if (!usageRecorded) return authServiceError(request, language)
    const suggestion = result.value
    if (typeof suggestion.approved !== 'boolean'
      || !categories.includes(suggestion.category)
      || typeof suggestion.suggested_caption !== 'string'
      || typeof suggestion.rejection_reason !== 'string') {
      return errorResponse(request, language, 502)
    }
    const suggestedCaption = suggestion.suggested_caption.trim().slice(0, 120)
    const rejectionReason = suggestion.rejection_reason.trim().slice(0, 180)
      || (!suggestion.approved ? messageForLanguage(language, 'rejected') : '')
    if (suggestion.approved && !suggestedCaption) return errorResponse(request, language, 502)
    return usageResponse(request, {
      approved: suggestion.approved,
      category: suggestion.category,
      suggestedCaption,
      rejectionReason,
      remainingQuota: quotaResponseData(quota),
      latencyMs: Math.round(performance.now() - startedAt),
    }, 200, result.usage)
  } catch {
    return errorResponse(request, language, 502)
  }
})
