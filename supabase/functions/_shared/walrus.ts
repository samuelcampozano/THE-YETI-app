type PurityProofArchive = {
  act_id: string
  proof_sha256: string
  category: string
  impact_badges: Record<string, string>
  translations: Record<string, unknown>
}

type WalrusBlobResponse = {
  newlyCreated?: { blobObject?: { blobId?: string } }
  alreadyCertified?: { blobId?: string }
}

/** Archives proof metadata through the configured Testnet publisher with maintained fallbacks. */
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

  const publishers = [...new Set([
    publisher.toString().replace(/\/$/, ''),
    'https://publisher.walrus-testnet.h2o-nodes.com',
    'https://publisher.walrus-01.tududes.com',
    'https://testnet-publisher-walrus.kiliglab.io',
  ])]
  for (const baseUrl of publishers) {
    try {
      const response = await fetch(`${baseUrl}/v1/blobs?epochs=5`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proof),
        // EdgeRuntime.waitUntil keeps this archival task off the user response path.
        signal: AbortSignal.timeout(8_000),
      })
      if (!response.ok) {
        await response.body?.cancel()
        continue
      }

      const result = await response.json() as WalrusBlobResponse
      const blobId = result.newlyCreated?.blobObject?.blobId ?? result.alreadyCertified?.blobId
      if (typeof blobId === 'string' && blobId.length > 0) return blobId
    } catch {
      continue
    }
  }
  return null
}
