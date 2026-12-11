import { PACKAGE_ID, PURITY_REGISTRY_ID, WALRUS_AGGREGATOR_URL } from './suiConfig'
import { SuiGraphQLClient } from '@mysten/sui/graphql'

export type SuiLedgerEvent = {
  kind: 'proof' | 'tip'
  digest: string
  sender: string
  timestamp: string
  actIdHash: string
  category?: string
  walrusBlobId?: string
  amountMist?: string
}

export type SuiLedgerSnapshot = {
  totalProofs: number
  walrusBlobs: number
  totalTips: number
  totalTipsMist: string
  badgeOwners: number
  events: SuiLedgerEvent[]
  updatedAt: string
}

const endpoint = 'https://graphql.testnet.sui.io/graphql'
const client = new SuiGraphQLClient({ url: endpoint, network: 'testnet' })
const cacheMs = 30_000
let cache: { value: SuiLedgerSnapshot; expiresAt: number } | null = null
let pending: Promise<SuiLedgerSnapshot> | null = null

async function graphQl<T>(query: string, variables?: Record<string, string>): Promise<T> {
  const result = await client.query<T, Record<string, string>>({
    query,
    variables: variables ?? {},
    signal: AbortSignal.timeout(12_000),
  })
  if (!result.data || result.errors?.length) throw new Error('sui_ledger_unavailable')
  return result.data
}

function asCount(value: unknown) {
  const parsed = Number(value ?? 0)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0
}

async function loadLedger(): Promise<SuiLedgerSnapshot> {
  const objectQuery = 'query($id:SuiAddress!){object(address:$id){asMoveObject{contents{json}}}}'
  const [registryData, proofData, tipData] = await Promise.all([
    graphQl<{ object?: { asMoveObject?: { contents?: { json?: Record<string, unknown> } } | null } }>(objectQuery, { id: PURITY_REGISTRY_ID }),
    graphQl<{ events?: { nodes?: Array<Record<string, unknown>> } }>(
      `query { events(first:50,filter:{type:"${PACKAGE_ID}::purity::PurityProofAnchored"}) { nodes { transaction { digest } sender { address } timestamp contents { json } } } }`,
    ),
    graphQl<{ events?: { nodes?: Array<Record<string, unknown>> } }>(
      `query { events(first:50,filter:{type:"${PACKAGE_ID}::purity::YetiTipped"}) { nodes { transaction { digest } sender { address } timestamp contents { json } } } }`,
    ),
  ])

  const registry = registryData.object?.asMoveObject?.contents?.json
  if (!registry) throw new Error('sui_ledger_unavailable')
  const proofs = proofData.events?.nodes ?? []
  const tips = tipData.events?.nodes ?? []
  const proofEvents: SuiLedgerEvent[] = proofs.flatMap((event) => {
    const contents = event.contents as { json?: Record<string, unknown> } | undefined
    const tx = event.transaction as { digest?: unknown } | undefined
    const sender = event.sender as { address?: unknown } | undefined
    const json = contents?.json
    if (typeof tx?.digest !== 'string' || typeof json?.act_id_hash !== 'string') return []
    return [{
      kind: 'proof',
      digest: tx.digest,
      sender: typeof sender?.address === 'string' ? sender.address : String(json.author ?? ''),
      timestamp: typeof event.timestamp === 'string' ? event.timestamp : new Date(Number(json.timestamp_ms ?? 0)).toISOString(),
      actIdHash: json.act_id_hash,
      category: typeof json.category === 'string' ? json.category : undefined,
      walrusBlobId: typeof json.walrus_blob_id === 'string' ? json.walrus_blob_id : undefined,
    }]
  })
  const tipEvents: SuiLedgerEvent[] = tips.flatMap((event) => {
    const contents = event.contents as { json?: Record<string, unknown> } | undefined
    const tx = event.transaction as { digest?: unknown } | undefined
    const sender = event.sender as { address?: unknown } | undefined
    const json = contents?.json
    if (typeof tx?.digest !== 'string' || typeof json?.act_id_hash !== 'string') return []
    return [{
      kind: 'tip',
      digest: tx.digest,
      sender: typeof sender?.address === 'string' ? sender.address : String(json.sender ?? ''),
      timestamp: typeof event.timestamp === 'string' ? event.timestamp : new Date(Number(json.timestamp_ms ?? 0)).toISOString(),
      actIdHash: json.act_id_hash,
      amountMist: typeof json.amount_mist === 'string' ? json.amount_mist : '0',
    }]
  })
  const events = [...proofEvents, ...tipEvents].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  return {
    totalProofs: asCount(registry.total_anchored),
    walrusBlobs: proofEvents.filter((event) => Boolean(event.walrusBlobId)).length,
    totalTips: asCount(registry.total_tip_count),
    totalTipsMist: String(registry.total_tips_mist ?? '0'),
    badgeOwners: asCount((registry.badge_by_owner as { size?: unknown } | undefined)?.size),
    events,
    updatedAt: new Date().toISOString(),
  }
}

export async function fetchSuiLedger(force = false): Promise<SuiLedgerSnapshot> {
  if (!force && cache && cache.expiresAt > Date.now()) return cache.value
  if (!force && pending) return pending
  const request = loadLedger().then((value) => {
    cache = { value, expiresAt: Date.now() + cacheMs }
    return value
  })
  pending = request
  try {
    return await request
  } catch (error) {
    if (cache) return cache.value
    throw error
  } finally {
    if (pending === request) pending = null
  }
}

export function suiTransactionUrl(digest: string) {
  return `https://suiscan.xyz/testnet/tx/${encodeURIComponent(digest)}`
}

export function suiWalrusUrl(blobId: string) {
  return `${WALRUS_AGGREGATOR_URL.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(blobId)}`
}

export function suiPackageUrl() {
  return `https://suiscan.xyz/testnet/package/${encodeURIComponent(PACKAGE_ID)}`
}

export function suiRegistryUrl() {
  return `https://suiscan.xyz/testnet/object/${encodeURIComponent(PURITY_REGISTRY_ID)}`
}
