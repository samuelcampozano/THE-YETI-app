import { SuiGraphQLClient } from 'npm:@mysten/sui@3.1.2/graphql'
import { requireAuthenticatedUser } from '../_shared/auth.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'

const addressPattern = /^0x[a-fA-F0-9]{64}$/
const noncePattern = /^[0-9a-f]{64}$/
const networkNames = ['mainnet', 'testnet'] as const
type SuiNetwork = (typeof networkNames)[number]

const graphqlEndpoints: Record<SuiNetwork, string> = {
  mainnet: 'https://graphql.mainnet.sui.io/graphql',
  testnet: 'https://graphql.testnet.sui.io/graphql',
}
type StoredChallenge = { id: string; message: string; expires_at: string }

const verifySignatureQuery = `
  query VerifyYetiWallet(
    $message: Base64!
    $signature: Base64!
    $intentScope: IntentScope!
    $author: SuiAddress!
    $checkAddressAliases: Boolean
  ) {
    verifySignature(
      message: $message
      signature: $signature
      intentScope: $intentScope
      author: $author
      checkAddressAliases: $checkAddressAliases
    ) {
      success
    }
  }
`

function readSupabaseConfig() {
  const url = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) throw new Error('Service configuration is unavailable.')
  return { url, serviceKey }
}

function signatureBytes(signature: string) {
  if (signature.length > 16_000 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(signature)) return null
  const standard = signature.replace(/-/g, '+').replace(/_/g, '/')
  const unpadded = standard.replace(/=+$/, '')
  if (unpadded.length % 4 === 1) return null
  try {
    const binary = atob(unpadded.padEnd(Math.ceil(unpadded.length / 4) * 4, '='))
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    return { bytes, base64: btoa(binary) }
  } catch {
    return null
  }
}

function encodeBase64(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

function messageMatchesChallenge(message: string, address: string, network: SuiNetwork, nonce: string) {
  return message.startsWith(
    `YetiPure · Link Sui Wallet\nAddress: ${address}\nNetwork: ${network}\nAccount: `,
  ) && message.includes(`\nNonce: ${nonce}\nExpires: `)
}

async function readChallenge(
  config: ReturnType<typeof readSupabaseConfig>,
  userId: string,
  address: string,
  nonce: string,
  now: string,
): Promise<StoredChallenge | null> {
  const url = new URL(`${config.url}/rest/v1/sui_auth_nonces`)
  url.searchParams.set('select', 'id,message,expires_at')
  url.searchParams.set('user_id', `eq.${userId}`)
  url.searchParams.set('sui_address', `eq.${address}`)
  url.searchParams.set('nonce', `eq.${nonce}`)
  url.searchParams.set('used_at', 'is.null')
  url.searchParams.set('expires_at', `gt.${now}`)
  url.searchParams.set('limit', '1')
  const response = await fetch(url, {
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
    },
    signal: AbortSignal.timeout(6_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Challenge lookup failed.')
  }
  const rows = await response.json() as Array<{ id?: string; message?: string; expires_at?: string }>
  const row = rows[0]
  if (!row || typeof row.id !== 'string' || typeof row.message !== 'string' || typeof row.expires_at !== 'string') {
    return null
  }
  return { id: row.id, message: row.message, expires_at: row.expires_at }
}

async function consumeChallenge(
  config: ReturnType<typeof readSupabaseConfig>,
  userId: string,
  id: string,
  now: string,
) {
  const url = new URL(`${config.url}/rest/v1/sui_auth_nonces`)
  url.searchParams.set('id', `eq.${id}`)
  url.searchParams.set('user_id', `eq.${userId}`)
  url.searchParams.set('used_at', 'is.null')
  url.searchParams.set('expires_at', `gt.${now}`)
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ used_at: now }),
    signal: AbortSignal.timeout(6_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Challenge could not be consumed.')
  }
  const rows = await response.json() as Array<{ id?: string }>
  return rows.length === 1
}

async function verifyOnNetwork(
  network: SuiNetwork,
  address: string,
  message: string,
  signature: string,
) {
  const response = await fetch(graphqlEndpoints[network], {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: verifySignatureQuery,
      variables: {
        // GraphQL expects the raw personal-message bytes. The PersonalMessage intent is applied
        // by the network verifier; only the gRPC wire API expects a pre-serialized byte vector.
        message: encodeBase64(new TextEncoder().encode(message)),
        signature,
        intentScope: 'PERSONAL_MESSAGE',
        author: address,
        checkAddressAliases: true,
      },
    }),
    signal: AbortSignal.timeout(8_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Sui signature service is unavailable.')
  }
  const result = await response.json() as {
    data?: { verifySignature?: { success?: unknown } }
    errors?: Array<{ extensions?: { code?: unknown } }>
  }
  if (result.errors?.some((error) => error.extensions?.code === 'BAD_USER_INPUT')) return false
  if (result.data?.verifySignature?.success === true) return true
  if (result.data?.verifySignature?.success === false) return false
  throw new Error('Sui signature service returned an unreadable response.')
}

async function detectPostQuantumReady(network: SuiNetwork, address: string, signatureFlag: number) {
  // A verified ML-DSA-65 signature is only sufficient when the account has no active alias set;
  // otherwise the network does not expose the schemes represented by every remaining alias.
  if (signatureFlag !== 0x07) return false
  try {
    const client = new SuiGraphQLClient({ network, url: graphqlEndpoints[network] })
    const { addressAliases } = await client.getAddressAliases({ address })
    return !addressAliases.enabled
      && addressAliases.aliases.length === 1
      && addressAliases.aliases[0].toLowerCase() === address.toLowerCase()
  } catch {
    return false
  }
}

async function patchProfile(
  config: ReturnType<typeof readSupabaseConfig>,
  userId: string,
  values: Record<string, unknown>,
) {
  const url = new URL(`${config.url}/rest/v1/yeti_profiles`)
  url.searchParams.set('id', `eq.${userId}`)
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(values),
    signal: AbortSignal.timeout(7_000),
  })
  if (!response.ok) {
    const status = response.status
    await response.body?.cancel()
    return { ok: false as const, conflict: status === 409 }
  }
  const rows = await response.json() as Array<Record<string, unknown>>
  return { ok: rows.length === 1, conflict: false }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return preflightResponse(request)

  const auth = await requireAuthenticatedUser(request)
  if (!auth.ok) return auth.response
  if (request.method !== 'POST') return jsonResponse(request, { error: 'method_not_allowed' }, 405)

  let input: Record<string, unknown>
  try {
    const value = await request.json()
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return jsonResponse(request, { error: 'invalid_request' }, 400)
    }
    input = value as Record<string, unknown>
  } catch {
    return jsonResponse(request, { error: 'invalid_request' }, 400)
  }

  let config: ReturnType<typeof readSupabaseConfig>
  try {
    config = readSupabaseConfig()
  } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }

  if (input.action === 'unlink') {
    const result = await patchProfile(config, auth.yeti.user.id, {
      sui_address: null,
      sui_network: 'testnet',
      sui_auth_kind: null,
      sui_pq_ready: false,
      sui_linked_at: null,
    }).catch(() => ({ ok: false as const, conflict: false }))
    if (!result.ok) return jsonResponse(request, { error: 'service_unavailable' }, 503)
    return jsonResponse(request, { linked: false }, 200)
  }

  const address = typeof input.suiAddress === 'string' ? input.suiAddress.trim().toLowerCase() : ''
  const nonce = typeof input.nonce === 'string' ? input.nonce.trim() : ''
  const rawSignature = typeof input.signature === 'string' ? input.signature.trim() : ''
  const network = input.network === undefined ? 'testnet' : input.network
  const requestedAuthKind = input.authKind
  if (!addressPattern.test(address)) return jsonResponse(request, { error: 'invalid_sui_address' }, 400)
  if (!noncePattern.test(nonce)) return jsonResponse(request, { error: 'invalid_nonce' }, 400)
  if (typeof network !== 'string' || !networkNames.includes(network as SuiNetwork)) {
    return jsonResponse(request, { error: 'invalid_sui_network' }, 400)
  }
  if (requestedAuthKind !== undefined
    && requestedAuthKind !== 'wallet'
    && requestedAuthKind !== 'zklogin'
    && requestedAuthKind !== 'alias_pq') {
    return jsonResponse(request, { error: 'invalid_sui_auth_kind' }, 400)
  }
  const decodedSignature = signatureBytes(rawSignature)
  if (!decodedSignature || decodedSignature.bytes.length < 1) {
    return jsonResponse(request, { error: 'invalid_sui_signature' }, 400)
  }

  const now = new Date().toISOString()
  let challenge: StoredChallenge | null
  try {
    challenge = await readChallenge(config, auth.yeti.user.id, address, nonce, now)
  } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }
  if (!challenge || !messageMatchesChallenge(challenge.message, address, network as SuiNetwork, nonce)) {
    return jsonResponse(request, { error: 'invalid_sui_challenge' }, 401)
  }

  let consumed: boolean
  try {
    consumed = await consumeChallenge(config, auth.yeti.user.id, challenge.id, new Date().toISOString())
  } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }
  if (!consumed) return jsonResponse(request, { error: 'invalid_sui_challenge' }, 401)

  let valid: boolean
  try {
    valid = await verifyOnNetwork(network as SuiNetwork, address, challenge.message, decodedSignature.base64)
  } catch {
    return jsonResponse(request, { error: 'sui_verification_unavailable' }, 503)
  }
  if (!valid) return jsonResponse(request, { error: 'invalid_sui_signature' }, 401)

  const signatureFlag = decodedSignature.bytes[0]
  const pqReady = await detectPostQuantumReady(network as SuiNetwork, address, signatureFlag)
  const authKind = signatureFlag === 0x05
    ? 'zklogin'
    : signatureFlag === 0x07
      ? 'alias_pq'
      : 'wallet'

  const updated = await patchProfile(config, auth.yeti.user.id, {
    sui_address: address,
    sui_network: network,
    sui_auth_kind: authKind,
    sui_pq_ready: pqReady,
    sui_linked_at: new Date().toISOString(),
  }).catch(() => ({ ok: false as const, conflict: false }))
  if (updated.conflict) return jsonResponse(request, { error: 'sui_address_already_linked' }, 409)
  if (!updated.ok) return jsonResponse(request, { error: 'service_unavailable' }, 503)

  return jsonResponse(request, { linked: true, suiAddress: address, network, authKind, pqReady }, 200)
})
