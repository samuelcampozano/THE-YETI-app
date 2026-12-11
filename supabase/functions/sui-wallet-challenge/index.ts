import { requireAuthenticatedUser } from '../_shared/auth.ts'
import { jsonResponse, preflightResponse } from '../_shared/cors.ts'

const addressPattern = /^0x[a-fA-F0-9]{64}$/
const networkNames = ['mainnet', 'testnet'] as const
type SuiNetwork = (typeof networkNames)[number]

function readSupabaseConfig() {
  const url = Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) throw new Error('Service configuration is unavailable.')
  return { url, serviceKey }
}

function newNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
}

function challengeMessage(address: string, network: SuiNetwork, handle: string, nonce: string, expiresAt: string) {
  return [
    'YetiPure · Link Sui Wallet',
    `Address: ${address}`,
    `Network: ${network}`,
    `Account: ${handle}`,
    `Nonce: ${nonce}`,
    `Expires: ${expiresAt}`,
  ].join('\n')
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

  const address = typeof input.suiAddress === 'string' ? input.suiAddress.trim().toLowerCase() : ''
  const network = input.network === undefined ? 'testnet' : input.network
  if (!addressPattern.test(address)) return jsonResponse(request, { error: 'invalid_sui_address' }, 400)
  if (typeof network !== 'string' || !networkNames.includes(network as SuiNetwork)) {
    return jsonResponse(request, { error: 'invalid_sui_network' }, 400)
  }

  const nonce = newNonce()
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
  const message = challengeMessage(address, network as SuiNetwork, auth.yeti.profile.handle, nonce, expiresAt)

  let config: ReturnType<typeof readSupabaseConfig>
  try {
    config = readSupabaseConfig()
  } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }

  let response: Response
  try {
    response = await fetch(`${config.url}/rest/v1/sui_auth_nonces`, {
      method: 'POST',
      headers: {
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        user_id: auth.yeti.user.id,
        sui_address: address,
        nonce,
        message,
        expires_at: expiresAt,
      }),
      signal: AbortSignal.timeout(6_000),
    })
  } catch {
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }

  if (!response.ok) {
    await response.body?.cancel()
    return jsonResponse(request, { error: 'service_unavailable' }, 503)
  }
  await response.body?.cancel()
  return jsonResponse(request, { nonce, message, expiresAt }, 201)
})
