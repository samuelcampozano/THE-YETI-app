import { SuiGraphQLClient } from '@mysten/sui/graphql'
import { PACKAGE_ID, WALRUS_AGGREGATOR_URL } from './suiConfig'
import type { PurityAct } from '../types/purity'

export type ProofCheckId = 'walrus' | 'sui' | 'metadata'
export type ProofCheck = { id: ProofCheckId; passed: boolean; detail: string }
export type ProofVerification = {
  status: 'verified' | 'partial' | 'failed'
  checks: ProofCheck[]
  verifiedAt: string
  latencyMs: number
}

const graph = new SuiGraphQLClient({ url: 'https://graphql.testnet.sui.io/graphql', network: 'testnet' })

async function sha256Hex(value: BufferSource) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', value))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function bytesFromProof(value: unknown): string | null {
  if (Array.isArray(value) && value.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    return Array.from(value, (byte) => Number(byte).toString(16).padStart(2, '0')).join('')
  }
  if (typeof value !== 'string') return null
  if (/^[a-f\d]{64}$/i.test(value)) return value.toLowerCase()
  try {
    const binary = atob(value)
    if (binary.length !== 32) return null
    return Array.from(binary, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

function passed(id: ProofCheckId, ok: boolean, detail: string): ProofCheck {
  return { id, passed: ok, detail }
}

/** Independently checks the public Walrus record, its Sui Testnet event, and the feed metadata. */
export async function verifyActProofLive(act: PurityAct): Promise<ProofVerification> {
  const started = performance.now()
  const checks: ProofCheck[] = []
  let proof: Record<string, unknown> | null = null
  let event: Record<string, unknown> | null = null
  let transactionSucceeded = false

  if (act.walrus_blob_id) {
    try {
      const response = await fetch(`${WALRUS_AGGREGATOR_URL.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(act.walrus_blob_id)}`, { signal: AbortSignal.timeout(15_000) })
      if (response.ok) {
        const value: unknown = await response.json()
        if (value && typeof value === 'object' && !Array.isArray(value)) proof = value as Record<string, unknown>
      }
      checks.push(passed('walrus', Boolean(proof && proof.act_id === act.id && proof.proof_sha256 === act.proof_sha256), response.ok ? 'walrus_mismatch' : 'walrus_unavailable'))
    } catch {
      checks.push(passed('walrus', false, 'walrus_unavailable'))
    }
  } else {
    checks.push(passed('walrus', false, 'walrus_missing'))
  }

  try {
    if (act.sui_tx_digest) {
      const [txResult, eventResult] = await Promise.all([
        graph.query<Record<string, unknown>, { digest: string }>({
          query: 'query($digest:String!){transaction(digest:$digest){digest effects{status}}}',
          variables: { digest: act.sui_tx_digest },
          signal: AbortSignal.timeout(15_000),
        }),
        graph.query<Record<string, unknown>>({
          query: `query { events(first:50,filter:{type:"${PACKAGE_ID}::purity::PurityProofAnchored"}) { nodes { transaction { digest } contents { json } } } }`,
          signal: AbortSignal.timeout(15_000),
        }),
      ])
      const tx = txResult.data?.transaction as Record<string, unknown> | undefined
      const effects = tx?.effects as { status?: string | { status?: string } } | undefined
      const status = typeof effects?.status === 'object' ? effects.status.status : effects?.status
      transactionSucceeded = tx?.digest === act.sui_tx_digest && String(status).toUpperCase() === 'SUCCESS'
      const events = (eventResult.data?.events as { nodes?: Array<{ transaction?: { digest?: string }; contents?: { json?: Record<string, unknown> } }> } | undefined)?.nodes ?? []
      const expectedActHash = await sha256Hex(new TextEncoder().encode(act.id))
      event = events.filter((row) => row.transaction?.digest === act.sui_tx_digest).map((row) => row.contents?.json).find((candidate) => candidate
        && candidate.act_id_hash === expectedActHash
        && candidate.walrus_blob_id === act.walrus_blob_id
        && String(candidate.category) === act.category) ?? null
      const eventProofHash = bytesFromProof(event?.proof_sha256)
      checks.push(passed('sui', Boolean(transactionSucceeded && event && eventProofHash === act.proof_sha256?.toLowerCase()), transactionSucceeded ? (event ? 'sui_mismatch' : 'sui_event_missing') : 'sui_transaction_failed'))
    } else {
      checks.push(passed('sui', false, 'sui_missing'))
    }
  } catch {
    checks.push(passed('sui', false, 'sui_unavailable'))
  }

  try {
    const validHash = /^[a-f\d]{64}$/i.test(act.proof_sha256 ?? '')
    const createdAt = new Date(act.created_at).toISOString()
    const walrusCreatedAt = typeof proof?.created_at === 'string'
      ? new Date(proof.created_at).toISOString()
      : null
    const canonical = `${act.image_url}\n${act.caption}\n${act.location ?? ''}\n${createdAt}`
    const computed = await sha256Hex(new TextEncoder().encode(canonical))
    const localMatches = validHash && computed === act.proof_sha256?.toLowerCase()
    const walrusMatches = Boolean(proof && proof.act_id === act.id
      && proof.proof_sha256 === act.proof_sha256
      && proof.image_url === act.image_url
      && proof.location === act.location
      && walrusCreatedAt === createdAt
      && proof.category === act.category)
    const suiMatches = Boolean(event && bytesFromProof(event.proof_sha256) === computed)
    checks.push(passed('metadata', Boolean(localMatches && walrusMatches && suiMatches), localMatches ? 'metadata_mismatch' : 'metadata_hash_mismatch'))
  } catch {
    checks.push(passed('metadata', false, 'metadata_unavailable'))
  }

  const passedCount = checks.filter((check) => check.passed).length
  return {
    status: passedCount === checks.length ? 'verified' : passedCount > 0 ? 'partial' : 'failed',
    checks,
    verifiedAt: new Date().toISOString(),
    latencyMs: Math.round(performance.now() - started),
  }
}
