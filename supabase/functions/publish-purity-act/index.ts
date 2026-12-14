import { callCerebrasStructured, decodeImageDataUri, errorResponse, hasAllLocales, isCerebrasConfigured, isLanguage, messageForLanguage, readSupabaseConfig, safeLanguage, usageResponse } from '../_shared/cerebras.ts'
import { authServiceError, enforceAiQuota, estimateCerebrasCost, quotaResponseData, recordAiUsageTokens, requireAuthenticatedUser } from '../_shared/auth.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'
import { archivePurityProof } from '../_shared/walrus.ts'
import { buildFallbackTranslations, getDeterministicImpactBadges, validateImagePayload, validateTextSafety } from '../_shared/fallbackGuard.ts'

const locales = ['en', 'es', 'fr', 'pt', 'de', 'ja', 'ko', 'zh'] as const
const categories = ['clean_water', 'beach_street', 'zero_waste', 'good_deed'] as const
const publishSchema = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    rejection_reason: { type: 'string' },
    resolved_category: { type: 'string', enum: [...categories] },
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
    impact_badges: {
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
  required: ['approved', 'rejection_reason', 'resolved_category', 'translations', 'impact_badges'],
  additionalProperties: false,
}

const categorySet = new Set<string>(categories)

function validTextMap(value: unknown, maxLength: number) {
  return hasAllLocales(value) && locales.every((locale) => value[locale].trim().length <= maxLength)
}

async function uploadPhoto(url: string, key: string, path: string, bytes: Uint8Array, contentType = 'image/jpeg') {
  const response = await fetch(`${url}/storage/v1/object/purity-photos/${path}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'x-upsert': 'false',
    },
    body: new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], { type: contentType }),
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error('Storage upload failed.')
}

async function removePhoto(url: string, key: string, path: string) {
  await fetch(`${url}/storage/v1/object/purity-photos/${path}`, {
    method: 'DELETE',
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(4_000),
  }).catch(() => undefined)
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function makeProofHash(imageUrl: string, caption: string, location: string | null, createdAt: string) {
  const canonical = `${imageUrl}\n${caption}\n${location ?? ''}\n${createdAt}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return toHex(new Uint8Array(digest))
}

async function publishDeterministicAct(input: {
  request: Request
  config: ReturnType<typeof readSupabaseConfig>
  userId: string
  authorName: string
  authorColor: string
  language: typeof locales[number]
  category: typeof categories[number]
  caption: string
  location: string | null
  imageBase64: string
  quota: Parameters<typeof quotaResponseData>[0]
}) {
  const { request, config, userId, authorName, authorColor, language, category, caption, location, imageBase64, quota } = input
  const safety = validateTextSafety(caption, language, 'post')
  if (!safety.approved) return jsonResponse(request, { error: 'rejected', message: safety.reason }, 422)

  const photo = validateImagePayload(imageBase64, language)
  if (!photo.approved) return jsonResponse(request, { error: 'invalid_image', message: photo.reason }, 400)

  const translations = {
    ...buildFallbackTranslations(caption, language),
    locations: location ? buildFallbackTranslations(location, language) : {},
  }
  const impactBadges = getDeterministicImpactBadges(category)
  const recorded = await recordAiUsageTokens(quota.ledger_id, 'deterministic-guard', 0, 0, 0)
  if (!recorded) return errorResponse(request, language, 503)

  const actId = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  const extension = photo.mimeType === 'image/png' ? 'png' : 'jpg'
  const storagePath = `acts/${actId}.${extension}`
  const imageUrl = `${config.url}/storage/v1/object/public/purity-photos/${storagePath}`
  const proofSha256 = await makeProofHash(imageUrl, caption, location, createdAt)
  try {
    await uploadPhoto(config.url, config.serviceKey, storagePath, photo.bytes, photo.mimeType)
  } catch {
    return errorResponse(request, language, 502)
  }

  try {
    const insertResponse = await fetch(`${config.url}/rest/v1/purity_acts`, {
      method: 'POST',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        id: actId,
        user_id: userId,
        author_name: authorName,
        author_color: authorColor,
        category,
        caption,
        location,
        image_url: imageUrl,
        created_at: createdAt,
        upvotes: 0,
        source_lang: language,
        translations,
        impact_badges: impactBadges,
        ai_verified: false,
        proof_sha256: proofSha256,
      }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!insertResponse.ok) throw new Error('Act insert failed.')
    const rows = await insertResponse.json() as Array<Record<string, unknown>>
    const act = rows[0]
    if (!act) throw new Error('Act insert returned no row.')
    scheduleWalrusArchive(config, { actId, proofSha256, category, impactBadges, translations, authorName, location, imageUrl, createdAt })
    return jsonResponse(request, { act, mode: 'deterministic', remainingQuota: quotaResponseData(quota) }, 201)
  } catch {
    await removePhoto(config.url, config.serviceKey, storagePath)
    return errorResponse(request, language, 502)
  }
}

function scheduleWalrusArchive(
  config: ReturnType<typeof readSupabaseConfig>,
  proof: {
    actId: string
    proofSha256: string
    category: string
    impactBadges: Record<string, string>
    translations: Record<string, unknown>
    authorName: string
    location: string | null
    imageUrl: string
    createdAt: string
  },
) {
  const task = archivePurityProof({
    act_id: proof.actId,
    proof_sha256: proof.proofSha256,
    category: proof.category,
    impact_badges: proof.impactBadges,
    translations: proof.translations,
    author_name: proof.authorName,
    location: proof.location,
    image_url: proof.imageUrl,
    created_at: proof.createdAt,
  }).then(async (blobId) => {
    if (!blobId) return
    await fetch(`${config.url}/rest/v1/purity_acts?id=eq.${encodeURIComponent(proof.actId)}`, {
      method: 'PATCH',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ walrus_blob_id: blobId }),
      signal: AbortSignal.timeout(3_000),
    }).catch(() => undefined)
  }).catch(() => undefined)

  const runtime = (globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil?: (pending: Promise<unknown>) => void }
  }).EdgeRuntime
  try {
    if (runtime?.waitUntil) runtime.waitUntil(task)
    else void task
  } catch {
    void task
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflightResponse(request)
  const auth = await requireAuthenticatedUser(request)
  if (!auth.ok) return auth.response
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)

  const quotaResult = await enforceAiQuota(request, auth.yeti.user.id, 'post')
  if (!quotaResult.ok) return quotaResult.response
  const quota = quotaResult.quota

  let input: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return jsonResponse(request, { error: 'invalid_request' }, 400)
    input = parsed as Record<string, unknown>
  } catch { return jsonResponse(request, { error: 'invalid_request' }, 400) }

  const language = safeLanguage(input.sourceLang)
  const caption = typeof input.caption === 'string' ? input.caption.trim() : ''
  const location = typeof input.location === 'string' ? input.location.trim() : ''
  const category = input.category
  if (!isLanguage(input.sourceLang)) return jsonResponse(request, { error: 'invalid_language' }, 400)
  if (caption.length < 3 || caption.length > 220 || location.length > 80) return jsonResponse(request, { error: 'invalid_content' }, 400)
  if (typeof category !== 'string' || !categorySet.has(category)) return jsonResponse(request, { error: 'invalid_category' }, 400)

  const hasCerebras = isCerebrasConfigured()

  let config: ReturnType<typeof readSupabaseConfig>
  try { config = readSupabaseConfig() } catch { return errorResponse(request, language) }

  if (!hasCerebras) {
    return await publishDeterministicAct({
      request,
      config,
      userId: auth.yeti.user.id,
      authorName: auth.yeti.profile.handle,
      authorColor: auth.yeti.profile.avatar_color,
      language,
      category: category as typeof categories[number],
      caption,
      location: location || null,
      imageBase64: typeof input.imageBase64 === 'string' ? input.imageBase64 : '',
      quota,
    })
  }

  const photo = decodeImageDataUri(input.imageBase64, 450 * 1024)
  const thumbnail = decodeImageDataUri(input.thumbnailBase64, 120 * 1024)
  if (!photo || photo.mimeType !== 'image/jpeg' || photo.bytes.length > 260 * 1024) {
    return jsonResponse(request, { error: 'invalid_image', message: 'Choose a crisp photo under 260 KB.' }, 400)
  }
  if (!thumbnail || thumbnail.mimeType !== 'image/jpeg' || thumbnail.bytes.length > 45 * 1024) {
    return jsonResponse(request, { error: 'invalid_thumbnail' }, 400)
  }
  const thumbnailDataUri = `data:image/jpeg;base64,${(input.thumbnailBase64 as string).split(',')[1]}`
  const startedAt = performance.now()
  let result
  try {
    result = await callCerebrasStructured<{
      approved: boolean
      rejection_reason: string
      resolved_category: string
      translations: Record<typeof locales[number], string>
      impact_badges: Record<typeof locales[number], string>
    }>({
      model: 'qwen-3.8-27b',
      reasoningEffort: 'none',
      maxTokens: 680,
      schemaName: 'verified_purity_act',
      schema: publishSchema,
      messages: [
        {
          role: 'system',
          content: `You review user posts for a friendly environmental community. Approve visible, genuine clean-water care, beach or street cleanup, reusable items, recycling, composting, animal care, planting, and wholesome eco-friendly deeds. Reject NSFW content, screenshots, memes, violence, blank or unreadable images, gibberish, or unrelated scenes. Compare the photo with the user's caption and chosen category; reject claims contradicted by the evidence. Be conservative about measurable outcomes: never invent a precise count of items or impact not clearly supported by the photo and caption. If approved, choose the best category and translate the caption naturally into English, Spanish, French, Portuguese, German, Japanese, Korean, and Simplified Chinese, preserving Manta and other proper place names. Create one short tangible impact badge in each language. Keep the original source-language caption exactly in its matching translation. If rejected, write a short, kind reason in ${language}, leave other required fields safe and concise.`,
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: JSON.stringify({ caption, location, selectedCategory: category, sourceLanguage: language }) },
            { type: 'image_url', image_url: { url: thumbnailDataUri } },
          ],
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
  if (typeof decision.resolved_category !== 'string'
    || !categorySet.has(decision.resolved_category)
    || !validTextMap(decision.translations, 560)
    || !validTextMap(decision.impact_badges, 80)) {
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }

  const translations = {
    ...decision.translations,
    [language]: caption,
    locations: location ? Object.fromEntries(locales.map((locale) => [locale, location])) : {},
  }
  const impactBadges = Object.fromEntries(locales.map((locale) => [locale, decision.impact_badges[locale].trim().slice(0, 80)])) as Record<typeof locales[number], string>
  if (locales.some((locale) => {
    const badge = impactBadges[locale]
    if (locale === 'ja' || locale === 'ko' || locale === 'zh') return Array.from(badge).length < 2 || Array.from(badge).length > 16
    const words = badge.split(/\s+/).filter(Boolean)
    return words.length < 2 || words.length > 5
  })) {
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }

  const actId = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  const storagePath = `acts/${actId}.jpg`
  const imageUrl = `${config.url}/storage/v1/object/public/purity-photos/${storagePath}`
  const proofSha256 = await makeProofHash(imageUrl, caption, location || null, createdAt)
  try {
    await uploadPhoto(config.url, config.serviceKey, storagePath, photo.bytes)
  } catch {
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }

  try {
    const insertResponse = await fetch(`${config.url}/rest/v1/purity_acts`, {
      method: 'POST',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        id: actId,
        user_id: auth.yeti.user.id,
        author_name: auth.yeti.profile.handle,
        author_color: auth.yeti.profile.avatar_color,
        category: decision.resolved_category,
        caption,
        location: location || null,
        image_url: imageUrl,
        created_at: createdAt,
        upvotes: 0,
        source_lang: language,
        translations,
        impact_badges: impactBadges,
        ai_verified: true,
        proof_sha256: proofSha256,
      }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!insertResponse.ok) throw new Error('Act insert failed.')
    const rows = await insertResponse.json() as Array<Record<string, unknown>>
    const act = rows[0]
    if (!act) throw new Error('Act insert returned no row.')
    scheduleWalrusArchive(config, {
      actId,
      proofSha256,
      category: decision.resolved_category,
      impactBadges,
      translations,
      authorName: auth.yeti.profile.handle,
      location: location || null,
      imageUrl,
      createdAt,
    })
    return usageResponse(request, { act, remainingQuota: quotaResponseData(quota), latencyMs: Math.round(performance.now() - startedAt) }, 201, result.usage)
  } catch {
    await removePhoto(config.url, config.serviceKey, storagePath)
    return usageResponse(request, { error: 'service_unavailable', message: messageForLanguage(language, 'service') }, 502, result.usage)
  }
})
