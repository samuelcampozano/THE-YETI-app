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

/** Archives proof metadata only when a publisher endpoint is explicitly configured. */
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

  const endpoint = `${publisher.toString().replace(/\/$/, '')}/v1/blobs?epochs=5`
  try {
    const response = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof),
      // EdgeRuntime.waitUntil keeps this archival task off the user response path.
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return null

    const result = await response.json() as WalrusBlobResponse
    const blobId = result.newlyCreated?.blobObject?.blobId ?? result.alreadyCertified?.blobId
    return typeof blobId === 'string' && blobId.length > 0 ? blobId : null
  } catch {
    return null
  }
}
