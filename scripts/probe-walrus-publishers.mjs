import { randomUUID } from 'node:crypto'

const operatorListUrl = 'https://docs.wal.app/operators.json'
const testnetAggregators = [
  'https://aggregator.walrus-testnet.walrus.space',
  'https://aggregator.walrus-testnet.h2o-nodes.com',
  'https://aggregator.walrus-01.tududes.com',
  'https://aggregator.walrus.banansen.dev',
]
const knownPublishers = [
  'https://publisher.walrus-testnet.walrus.space',
  'https://wal-publisher-testnet.staketab.org',
  'https://walrus-testnet-publisher.nodes.guru',
  'https://walrus-testnet-publisher.everstake.one',
  'https://publisher.testnet.walrus.atalma.io',
  'https://walrus-testnet-publisher.redundex.com',
  'https://walrus-testnet-publisher.nodeinfra.com',
]
const publishersPerBatch = 8
const timeoutMs = 6_000

function timeoutSignal() {
  return AbortSignal.timeout(timeoutMs)
}

function jsonBody(nonce) {
  const prefix = JSON.stringify({ kind: 'yetipure-walrus-probe', nonce })
  const base = prefix.slice(0, -1)
  const filler = 'x'.repeat(Math.max(0, 120 - Buffer.byteLength(`${base},"pad":""}`)))
  const body = Buffer.from(`${base},"pad":"${filler}"}`)
  if (body.byteLength !== 120) throw new Error('Walrus probe payload must be exactly 120 bytes.')
  return body
}

async function aggregatorRead(blobId) {
  for (const aggregator of testnetAggregators) {
    const startedAt = performance.now()
    try {
      const response = await fetch(`${aggregator}/v1/blobs/${encodeURIComponent(blobId)}`, { signal: timeoutSignal() })
      const ok = response.status === 200
      await response.body?.cancel()
      if (ok) return { aggregator, latencyMs: Math.round(performance.now() - startedAt) }
    } catch {
      // Continue through the maintained Testnet aggregator list.
    }
  }
  return null
}

async function probePublisher(publisher) {
  const bytes = jsonBody(randomUUID())
  const startedAt = performance.now()
  try {
    const response = await fetch(`${publisher}/v1/blobs?epochs=1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: bytes,
      signal: timeoutSignal(),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { publisher, ok: false, status: response.status, latencyMs: Math.round(performance.now() - startedAt) }
    }
    const result = await response.json()
    const blobId = result.newlyCreated?.blobObject?.blobId ?? result.alreadyCertified?.blobId
    if (typeof blobId !== 'string' || !blobId) return { publisher, ok: false, status: response.status, latencyMs: Math.round(performance.now() - startedAt) }
    const readback = await aggregatorRead(blobId)
    return {
      publisher,
      ok: Boolean(readback),
      status: response.status,
      latencyMs: Math.round(performance.now() - startedAt),
      blobId,
      aggregator: readback?.aggregator ?? null,
      readLatencyMs: readback?.latencyMs ?? null,
    }
  } catch (error) {
    return { publisher, ok: false, status: error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'error', latencyMs: Math.round(performance.now() - startedAt) }
  }
}

async function main() {
  const listResponse = await fetch(operatorListUrl, { signal: timeoutSignal() })
  if (!listResponse.ok) throw new Error(`Official Walrus operator list returned HTTP ${listResponse.status}.`)
  const list = await listResponse.json()
  const official = Object.keys(list.testnet?.publishers ?? {})
  const candidates = [...new Set([...knownPublishers, ...official])]
  const results = []
  for (let offset = 0; offset < candidates.length; offset += publishersPerBatch) {
    const batch = candidates.slice(offset, offset + publishersPerBatch)
    results.push(...await Promise.all(batch.map(probePublisher)))
  }
  const working = results.filter((result) => result.ok).sort((a, b) => a.latencyMs - b.latencyMs)
  console.log(`Walrus Testnet publishers probed: ${results.length}`)
  for (const result of [...working, ...results.filter((entry) => !entry.ok).sort((a, b) => a.latencyMs - b.latencyMs)]) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.publisher} put=${result.status} total=${result.latencyMs}ms${result.ok ? ` read=${result.aggregator} (${result.readLatencyMs}ms) blob=${result.blobId}` : ''}`)
  }
  if (!working.length) process.exitCode = 2
}

main().catch((error) => {
  console.error(`Walrus publisher probe failed: ${error?.message ?? 'unknown error'}`)
  process.exitCode = 1
})
