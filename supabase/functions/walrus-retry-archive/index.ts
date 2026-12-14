import { requireAuthenticatedUser } from '../_shared/auth.ts'
import { readSupabaseConfig } from '../_shared/cerebras.ts'
import { archivePurityProof, verifyWalrusProof } from '../_shared/walrus.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'

type ActArchiveRow = {
  id: string
  user_id: string | null
  author_name: string
  location: string | null
  category: string
  proof_sha256: string | null
  impact_badges: Record<string, string> | null
  translations: Record<string, unknown> | null
  image_url: string
  created_at: string
  walrus_blob_id: string | null
}

function validActId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function serviceHeaders(key: string) {
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflightResponse(request)

  const auth = await requireAuthenticatedUser(request)
  if (!auth.ok) return auth.response
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)

  let actId: unknown
  try {
    const input = await request.json()
    actId = input && typeof input === 'object' && !Array.isArray(input) ? input.actId : null
  } catch {
    return jsonResponse(request, { error: 'invalid_request' }, 400)
  }
  if (!validActId(actId)) return jsonResponse(request, { error: 'invalid_act_id' }, 400)

  let config: ReturnType<typeof readSupabaseConfig>
  try { config = readSupabaseConfig() } catch { return jsonResponse(request, { error: 'service_unavailable' }, 503) }
  const rowUrl = new URL(`${config.url}/rest/v1/purity_acts`)
  rowUrl.searchParams.set('select', 'id,user_id,author_name,location,category,proof_sha256,impact_badges,translations,image_url,created_at,walrus_blob_id')
  rowUrl.searchParams.set('id', `eq.${actId}`)
  rowUrl.searchParams.set('limit', '1')

  let rowResponse: Response
  try {
    rowResponse = await fetch(rowUrl, { headers: serviceHeaders(config.serviceKey), signal: AbortSignal.timeout(5_000) })
  } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }
  if (!rowResponse.ok) {
    await rowResponse.body?.cancel()
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }
  const rows = await rowResponse.json().catch(() => []) as ActArchiveRow[]
  const act = rows[0]
  if (!act || act.user_id !== auth.yeti.user.id) return jsonResponse(request, { error: 'act_not_found' }, 404)
  if (!act.proof_sha256 || !/^[a-f0-9]{64}$/i.test(act.proof_sha256)) return jsonResponse(request, { error: 'proof_unavailable' }, 409)

  if (act.walrus_blob_id) {
    const verified = await verifyWalrusProof(act.walrus_blob_id, act.id, act.proof_sha256)
    if (verified) return jsonResponse(request, { actId: act.id, walrusBlobId: act.walrus_blob_id, aggregatorUrl: verified.aggregatorUrl, alreadyArchived: true })
    return jsonResponse(request, { error: 'archive_verification_unavailable' }, 502)
  }

  const walrusBlobId = await archivePurityProof({
    act_id: act.id,
    author_name: act.author_name,
    location: act.location,
    category: act.category,
    proof_sha256: act.proof_sha256,
    impact_badges: act.impact_badges ?? {},
    translations: act.translations ?? {},
    image_url: act.image_url,
    created_at: act.created_at,
  })
  if (!walrusBlobId) return jsonResponse(request, { error: 'archive_unavailable' }, 503)

  const verified = await verifyWalrusProof(walrusBlobId, act.id, act.proof_sha256)
  if (!verified) return jsonResponse(request, { error: 'archive_verification_unavailable' }, 502)

  const updateUrl = new URL(`${config.url}/rest/v1/purity_acts`)
  updateUrl.searchParams.set('id', `eq.${act.id}`)
  updateUrl.searchParams.set('user_id', `eq.${auth.yeti.user.id}`)
  updateUrl.searchParams.set('walrus_blob_id', 'is.null')
  let updateResponse: Response
  try {
    updateResponse = await fetch(updateUrl, {
      method: 'PATCH',
      headers: { ...serviceHeaders(config.serviceKey), Prefer: 'return=representation' },
      body: JSON.stringify({ walrus_blob_id: walrusBlobId }),
      signal: AbortSignal.timeout(5_000),
    })
  } catch {
    return jsonResponse(request, { error: 'archive_persist_failed' }, 503)
  }
  if (!updateResponse.ok) {
    await updateResponse.body?.cancel()
    return jsonResponse(request, { error: 'archive_persist_failed' }, 503)
  }
  const updated = await updateResponse.json().catch(() => []) as Array<{ walrus_blob_id?: string | null }>
  const persistedId = updated[0]?.walrus_blob_id
  if (persistedId !== walrusBlobId) return jsonResponse(request, { error: 'archive_persist_failed' }, 503)

  return jsonResponse(request, { actId: act.id, walrusBlobId, aggregatorUrl: verified.aggregatorUrl })
})
