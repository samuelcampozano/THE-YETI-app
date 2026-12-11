import { requireAuthenticatedUser } from '../_shared/auth.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'

const testnetGraphql = 'https://graphql.testnet.sui.io/graphql'
const addressPattern = /^0x[a-fA-F0-9]{64}$/
const digestPattern = /^[1-9A-HJ-NP-Za-km-z]{40,50}$/
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const transactionQuery = `
  query VerifyYetiPureTransaction($digest: String!) {
    transaction(digest: $digest) {
      digest
      sender { address }
      transactionJson
      effects {
        status
        objectChanges(first: 50) {
          nodes {
            address
            idCreated
            idDeleted
            outputState {
              asMoveObject { contents { type { repr } } }
            }
          }
        }
        events(first: 50) {
          nodes {
            transactionModule { package { address } name }
            contents { type { repr } json }
          }
        }
      }
    }
  }
`
const objectQuery = `
  query VerifyYetiBadgeOwner($address: SuiAddress!) {
    object(address: $address) {
      address
      owner {
        ... on AddressOwner { address { address } }
      }
      asMoveObject { contents { type { repr } } }
    }
  }
`

type Profile = { sui_address: string | null; sui_network: string | null }
type Act = {
  id: string
  proof_sha256: string | null
  walrus_blob_id: string | null
  category: string
}
type MoveEvent = {
  transactionModule?: { package?: { address?: string }; name?: string }
  contents?: { type?: { repr?: string }; json?: unknown }
}
type ObjectChange = {
  address?: string
  idCreated?: boolean
  idDeleted?: boolean
  outputState?: { asMoveObject?: { contents?: { type?: { repr?: string } } } }
}
type VerifiedTransaction = {
  digest: string
  sender?: { address?: string }
  transactionJson?: unknown
  effects?: {
    status?: string
    objectChanges?: { nodes?: ObjectChange[] }
    events?: { nodes?: MoveEvent[] }
  }
}

function serviceConfig() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const packageId = Deno.env.get('SUI_TESTNET_PACKAGE_ID')
  if (!supabaseUrl || !serviceKey || !packageId || !addressPattern.test(packageId)) {
    throw new Error('Service configuration is unavailable.')
  }
  return { supabaseUrl, serviceKey, packageId: packageId.toLowerCase() }
}

async function restRequest<T>(
  config: ReturnType<typeof serviceConfig>,
  table: string,
  query: Record<string, string>,
  init: RequestInit = {},
): Promise<T> {
  const url = new URL(`${config.supabaseUrl}/rest/v1/${table}`)
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  const response = await fetch(url, {
    ...init,
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      ...(init.headers ?? {}),
    },
    signal: init.signal ?? AbortSignal.timeout(8_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Database request failed.')
  }
  if (response.status === 204) return [] as T
  return await response.json() as T
}

async function profileForUser(config: ReturnType<typeof serviceConfig>, userId: string) {
  const rows = await restRequest<Profile[]>(config, 'yeti_profiles', {
    select: 'sui_address,sui_network',
    id: `eq.${userId}`,
    limit: '1',
  })
  const profile = rows[0]
  if (!profile || typeof profile.sui_address !== 'string' || !addressPattern.test(profile.sui_address)) return null
  if (profile.sui_network !== 'testnet') return null
  return { address: profile.sui_address.toLowerCase() }
}

async function graphQl<T>(query: string, variables: Record<string, unknown>) {
  const response = await fetch(testnetGraphql, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Sui Testnet verification is unavailable.')
  }
  const payload = await response.json() as { data?: T; errors?: unknown[] }
  if (payload.errors?.length || !payload.data) throw new Error('Sui Testnet returned an invalid response.')
  return payload.data
}

function normalized(value: unknown) {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

function matchesProofDigest(value: unknown, expectedHex: string) {
  if (typeof value !== 'string') return false
  const normalizedValue = value.toLowerCase()
  if (normalizedValue === expectedHex.toLowerCase()) return true
  try {
    const expectedBase64 = btoa(String.fromCharCode(...Uint8Array.from(
      expectedHex.match(/.{2}/g)?.map((part) => Number.parseInt(part, 16)) ?? [],
    )))
    return value === expectedBase64
  } catch {
    return false
  }
}

function moveCallMatches(value: unknown, packageId: string, acceptedFunctions: string[]) {
  if (Array.isArray(value)) return value.some((entry) => moveCallMatches(entry, packageId, acceptedFunctions))
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  const moveCall = record.MoveCall
  if (moveCall && typeof moveCall === 'object') {
    const call = moveCall as Record<string, unknown>
    const packageAddress = normalized(call.package)
    const module = call.module
    const functionName = call.function
    if (packageAddress === packageId && module === 'purity'
      && typeof functionName === 'string' && acceptedFunctions.includes(functionName)) return true
  }
  return Object.values(record).some((entry) => moveCallMatches(entry, packageId, acceptedFunctions))
}

async function verifyTransaction(config: ReturnType<typeof serviceConfig>, digest: string, sender: string) {
  const data = await graphQl<{ transaction: VerifiedTransaction | null }>(transactionQuery, { digest })
  const transaction = data.transaction
  if (!transaction || transaction.digest !== digest) return null
  if (transaction.effects?.status !== 'SUCCESS') return null
  if (normalized(transaction.sender?.address) !== sender) return null
  let transactionData = transaction.transactionJson
  if (typeof transactionData === 'string') {
    try { transactionData = JSON.parse(transactionData) } catch { return null }
  }
  return { transaction, transactionData }
}

async function sha256Hex(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function patchRow(
  config: ReturnType<typeof serviceConfig>,
  table: string,
  query: Record<string, string>,
  values: Record<string, unknown>,
) {
  const rows = await restRequest<Array<Record<string, unknown>>>(config, table, query, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(values),
  })
  return rows.length === 1
}

async function handleAnchorAct(
  request: Request,
  config: ReturnType<typeof serviceConfig>,
  profileAddress: string,
  actId: string,
  txDigest: string,
) {
  if (!uuidPattern.test(actId)) return jsonResponse(request, { error: 'invalid_act_id' }, 400)
  const acts = await restRequest<Act[]>(config, 'purity_acts', {
    select: 'id,proof_sha256,walrus_blob_id,category',
    id: `eq.${actId}`,
    limit: '1',
  })
  const act = acts[0]
  if (!act || !act.proof_sha256 || !/^[a-f0-9]{64}$/i.test(act.proof_sha256) || !act.walrus_blob_id) {
    return jsonResponse(request, { error: 'proof_not_ready' }, 409)
  }

  const verified = await verifyTransaction(config, txDigest, profileAddress)
  if (!verified) return jsonResponse(request, { error: 'transaction_not_verified' }, 422)
  if (!moveCallMatches(verified.transactionData, config.packageId, ['anchor_purity_proof'])) {
    return jsonResponse(request, { error: 'wrong_move_call' }, 422)
  }

  const expectedIdHash = await sha256Hex(act.id)
  const expectedEventType = `${config.packageId}::purity::PurityProofAnchored`
  const matchingEvent = (verified.transaction.effects?.events?.nodes ?? []).some((event) => {
    if (normalized(event.transactionModule?.package?.address) !== config.packageId
      || event.transactionModule?.name !== 'purity'
      || normalized(event.contents?.type?.repr) !== expectedEventType) return false
    const body = event.contents?.json
    if (!body || typeof body !== 'object') return false
    const data = body as Record<string, unknown>
    const idMatches = data.act_id === act.id || data.act_id_hash === expectedIdHash
    return idMatches
      && matchesProofDigest(data.proof_sha256, act.proof_sha256)
      && data.walrus_blob_id === act.walrus_blob_id
      && data.category === act.category
  })
  if (!matchingEvent) return jsonResponse(request, { error: 'proof_event_mismatch' }, 422)

  const saved = await patchRow(config, 'purity_acts', {
    id: `eq.${act.id}`,
    proof_sha256: `eq.${act.proof_sha256}`,
    sui_tx_digest: 'is.null',
  }, { sui_tx_digest: txDigest })
  if (!saved) {
    const current = await restRequest<Array<{ sui_tx_digest: string | null }>>(config, 'purity_acts', {
      select: 'sui_tx_digest',
      id: `eq.${act.id}`,
      limit: '1',
    })
    if (current[0]?.sui_tx_digest !== txDigest) {
      return jsonResponse(request, { error: 'proof_record_conflict' }, 409)
    }
  }
  return jsonResponse(request, { recorded: true, actId: act.id, txDigest }, 200)
}

async function handleBadgeMint(
  request: Request,
  config: ReturnType<typeof serviceConfig>,
  userId: string,
  profileAddress: string,
  badgeObjectId: string,
  txDigest: string,
) {
  if (!addressPattern.test(badgeObjectId)) return jsonResponse(request, { error: 'invalid_badge_object' }, 400)
  const verified = await verifyTransaction(config, txDigest, profileAddress)
  if (!verified) return jsonResponse(request, { error: 'transaction_not_verified' }, 422)
  if (!moveCallMatches(verified.transactionData, config.packageId, [
    'claim_or_upgrade_badge', 'upgrade_my_badge', 'mint_yeti_badge', 'update_badge_progress',
  ])) return jsonResponse(request, { error: 'wrong_move_call' }, 422)

  const expectedType = `${config.packageId}::purity::YetiBadge`
  const changedInTransaction = (verified.transaction.effects?.objectChanges?.nodes ?? []).some((change) =>
    normalized(change.address) === normalized(badgeObjectId)
      && !change.idDeleted
      && normalized(change.outputState?.asMoveObject?.contents?.type?.repr) === normalized(expectedType))
  if (!changedInTransaction) return jsonResponse(request, { error: 'badge_not_created_by_transaction' }, 422)

  const objectData = await graphQl<{ object: {
    address?: string
    owner?: { address?: { address?: string } }
    asMoveObject?: { contents?: { type?: { repr?: string } } }
  } | null }>(objectQuery, { address: badgeObjectId })
  const badge = objectData.object
  if (!badge || normalized(badge.address) !== normalized(badgeObjectId)
    || normalized(badge.owner?.address?.address) !== profileAddress
    || normalized(badge.asMoveObject?.contents?.type?.repr) !== normalized(expectedType)) {
    return jsonResponse(request, { error: 'badge_owner_mismatch' }, 422)
  }

  const saved = await patchRow(config, 'yeti_profiles', {
    id: `eq.${userId}`,
    sui_address: `eq.${profileAddress}`,
  }, { sui_badge_object_id: badgeObjectId, sui_badge_tx_digest: txDigest })
  if (!saved) return jsonResponse(request, { error: 'profile_record_conflict' }, 409)
  return jsonResponse(request, { recorded: true, badgeObjectId, txDigest }, 200)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflightResponse(request)
  const auth = await requireAuthenticatedUser(request)
  if (!auth.ok) return auth.response
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)

  let input: Record<string, unknown>
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse(request, { error: 'invalid_request' }, 400)
    }
    input = body as Record<string, unknown>
  } catch {
    return jsonResponse(request, { error: 'invalid_request' }, 400)
  }

  let config: ReturnType<typeof serviceConfig>
  try { config = serviceConfig() } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }
  const txDigest = typeof input.txDigest === 'string' ? input.txDigest.trim() : ''
  if (!digestPattern.test(txDigest)) return jsonResponse(request, { error: 'invalid_transaction_digest' }, 400)

  try {
    const linkedProfile = await profileForUser(config, auth.yeti.user.id)
    if (!linkedProfile) return jsonResponse(request, { error: 'testnet_wallet_required' }, 409)
    if (input.mode === 'anchor_act') {
      const actId = typeof input.actId === 'string' ? input.actId.trim() : ''
      return await handleAnchorAct(request, config, linkedProfile.address, actId, txDigest)
    }
    if (input.mode === 'badge_mint') {
      const badgeObjectId = typeof input.badgeObjectId === 'string' ? input.badgeObjectId.trim() : ''
      return await handleBadgeMint(request, config, auth.yeti.user.id, linkedProfile.address, badgeObjectId, txDigest)
    }
    return jsonResponse(request, { error: 'invalid_mode' }, 400)
  } catch {
    return jsonResponse(request, { error: 'verification_unavailable' }, 503)
  }
})
