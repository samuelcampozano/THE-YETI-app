type PurityProofArchive = {
  act_id: string
  proof_sha256: string
  category: string
  impact_badges: Record<string, string>
  translations: Record<string, unknown>
  author_name?: string
  location?: string | null
  image_url?: string
  created_at?: string
}

type WalrusBlobResponse = {
  newlyCreated?: { blobObject?: { blobId?: string } }
  alreadyCertified?: { blobId?: string }
}

const maintainedTestnetPublishers = [
  'https://publisher.walrus-testnet.walrus.space',
  'https://publisher.walrus-testnet.h2o-nodes.com',
  'https://wal-publisher-testnet.staketab.org',
  'https://publisher.walrus-01.tududes.com',
]

/** Archives proof metadata using a bounded race across Testnet publishers. */
export async function archivePurityProof(proof: PurityProofArchive): Promise<string | null> {
  const configuredUrl = Deno.env.get('WALRUS_PUBLISHER_URL')?.trim()
  if (!configuredUrl) return null

  let publisher: URL
  try {
    publisher = new URL(configuredUrl)
    if (publisher.protocol !== 'https:') return null
  } catch {
    return null
  }

  const publishers = [...new Set([publisher.toString().replace(/\/$/, ''), ...maintainedTestnetPublishers])]
  const controllers: AbortController[] = []
  const attempts = publishers.map(async (baseUrl) => {
    const controller = new AbortController()
    controllers.push(controller)
    // Testnet's official publisher measured 11 seconds end-to-end; allow bounded headroom.
    const timeout = setTimeout(() => controller.abort(), 18_000)
    try {
      const response = await fetch(`${baseUrl}/v1/blobs?epochs=5`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proof),
        signal: controller.signal,
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('walrus_publish_failed')
      }
      const result = await response.json() as WalrusBlobResponse
      const blobId = result.newlyCreated?.blobObject?.blobId ?? result.alreadyCertified?.blobId
      if (typeof blobId !== 'string' || !blobId) throw new Error('walrus_blob_id_missing')
      return blobId
    } finally {
      clearTimeout(timeout)
    }
  })

  try {
    const winner = await Promise.any(attempts)
    for (const controller of controllers) controller.abort()
    return winner
  } catch {
    for (const controller of controllers) controller.abort()
    return null
  }
}

export async function verifyWalrusProof(blobId: string, actId: string, proofSha256: string): Promise<{ aggregatorUrl: string } | null> {
  const configured = Deno.env.get('WALRUS_AGGREGATOR_URL')?.trim() || 'https://aggregator.walrus-testnet.walrus.space'
  const aggregators = [...new Set([configured.replace(/\/$/, ''), 'https://aggregator.walrus-testnet.walrus.space'])]
  for (const aggregatorUrl of aggregators) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(`${aggregatorUrl}/v1/blobs/${encodeURIComponent(blobId)}`, {
          signal: AbortSignal.timeout(2_500),
        })
        if (response.status === 200) {
          const proof = await response.json() as { act_id?: unknown; proof_sha256?: unknown }
          if (proof.act_id === actId && proof.proof_sha256 === proofSha256) return { aggregatorUrl }
        } else {
          await response.body?.cancel()
        }
      } catch {
        // A fresh Testnet blob may take a moment to propagate to an aggregator.
      }
      if (attempt < 2) await new Promise((resolveDelay) => setTimeout(resolveDelay, 350))
    }
  }
  return null
}
