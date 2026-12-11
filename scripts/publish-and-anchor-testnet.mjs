import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { SuiGrpcClient } from '@mysten/sui/grpc'
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519'
import { Transaction } from '@mysten/sui/transactions'

const execFileAsync = promisify(execFile)
const testnetAddress = 'https://fullnode.testnet.sui.io:443'
const rpc = new SuiGrpcClient({ network: 'testnet', baseUrl: testnetAddress })
const targetHandles = new Set([
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93', 'EcoEsteros#45',
  'HieloVerde#17', 'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
])
const anchorHandles = ['SolCostero#21', 'BrisaMurcielago#14', 'YetiPacifico#93']

const configSource = await readFile('src/lib/suiConfig.ts', 'utf8')
function readConstant(name) {
  const match = configSource.match(new RegExp(`export\\s+const\\s+${name}\\s*=\\s*['\"]([^'\"]+)['\"]`))
  if (!match) throw new Error(`Missing public Sui config constant: ${name}.`)
  return match[1]
}
const PACKAGE_ID = readConstant('PACKAGE_ID')
const PURITY_REGISTRY_ID = readConstant('PURITY_REGISTRY_ID')
const LOGO_WALRUS_BLOB_ID = readConstant('LOGO_WALRUS_BLOB_ID')
const WALRUS_AGGREGATOR_URL = readConstant('WALRUS_AGGREGATOR_URL')
const WALRUS_PUBLISHER_URL = readConstant('WALRUS_PUBLISHER_URL')

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

async function run(command, args) {
  const result = await execFileAsync(command, args, { maxBuffer: 2 * 1024 * 1024, timeout: 30_000 })
  return result.stdout.trim()
}

async function readConfig() {
  const [privateEnv, localEnv] = await Promise.all([
    readFile('.env', 'utf8').then(parseEnv),
    readFile('.env.local', 'utf8').then(parseEnv),
  ])
  const managementToken = privateEnv.get('supabaseaccesstoken')
  const supabaseUrl = localEnv.get('vitesupabaseurl')
  const publishableKey = localEnv.get('vitesupabasepublishablekey') ?? localEnv.get('vitesupabaseanonkey')
  if (!managementToken || !supabaseUrl || !publishableKey) throw new Error('Required local Supabase settings are missing.')
  return { managementToken, supabaseUrl, publishableKey, projectRef: new URL(supabaseUrl).hostname.split('.')[0] }
}

async function managementSql(config, query) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${config.projectRef}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.managementToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(30_000),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error(`Supabase database update failed with HTTP ${response.status}.`)
}

function sqlText(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

async function uploadBlob(bytes, contentType) {
  const response = await fetch(`${WALRUS_PUBLISHER_URL}/v1/blobs?epochs=5`, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: bytes,
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error(`Walrus publish failed with HTTP ${response.status}.`)
  const data = await response.json()
  const blobId = data.newlyCreated?.blobObject?.blobId ?? data.alreadyCertified?.blobId
  if (typeof blobId !== 'string' || !blobId) throw new Error('Walrus publisher did not return a blob ID.')

  let lastStatus = 0
  for (let attempt = 0; attempt < 5; attempt++) {
    const readback = await fetch(`${WALRUS_AGGREGATOR_URL}/v1/blobs/${encodeURIComponent(blobId)}`, {
      signal: AbortSignal.timeout(20_000),
    })
    lastStatus = readback.status
    if (readback.ok) {
      const returned = new Uint8Array(await readback.arrayBuffer())
      if (returned.length === bytes.length && returned.every((value, index) => value === bytes[index])) return blobId
    } else {
      await readback.body?.cancel()
    }
    await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1_000))
  }
  throw new Error(`Walrus blob readback did not match the upload (last HTTP ${lastStatus}).`)
}

async function getActs(config) {
  const url = new URL(`${config.supabaseUrl}/rest/v1/purity_acts`)
  url.searchParams.set('select', 'id,author_name,location,category,proof_sha256,walrus_blob_id,sui_tx_digest,impact_badges,translations,image_url,created_at')
  url.searchParams.set('order', 'created_at.asc')
  const response = await fetch(url, {
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`Could not read the public feed (HTTP ${response.status}).`)
  const acts = await response.json()
  const selected = acts.filter((act) => targetHandles.has(act.author_name))
  if (selected.length !== targetHandles.size) throw new Error(`Expected ten Manta posts; found ${selected.length}.`)
  if (selected.some((act) => !/^[a-f0-9]{64}$/i.test(act.proof_sha256 ?? ''))) throw new Error('A Manta post is missing its proof fingerprint.')
  return selected
}

async function persistWalrusId(config, act, blobId) {
  const query = `UPDATE public.purity_acts SET walrus_blob_id = ${sqlText(blobId)} WHERE id = ${sqlText(act.id)} AND walrus_blob_id IS NULL;`
  await managementSql(config, query)
}

async function loadDeployer() {
  const activeAddress = (await run('sui', ['client', 'active-address'])).toLowerCase()
  const keystorePath = join(homedir(), '.sui', 'sui_config', 'sui.keystore')
  const entries = JSON.parse(await readFile(keystorePath, 'utf8'))
  for (const encoded of entries) {
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes.length !== 33 || bytes[0] !== 0) continue
    const keypair = Ed25519Keypair.fromSecretKey(bytes.subarray(1))
    if (keypair.getPublicKey().toSuiAddress().toLowerCase() === activeAddress) return keypair
  }
  throw new Error('The active Testnet deployer key was not found in the user keystore.')
}

async function submitAnchor(keypair, act) {
  const actIdHash = createHash('sha256').update(act.id, 'utf8').digest('hex')
  const tx = new Transaction()
  tx.setGasBudget(60_000_000)
  tx.moveCall({
    target: `${PACKAGE_ID}::purity::anchor_purity_proof`,
    arguments: [
      tx.object(PURITY_REGISTRY_ID),
      tx.pure.string(actIdHash),
      tx.pure.vector('u8', [...Buffer.from(act.proof_sha256, 'hex')]),
      tx.pure.string(act.walrus_blob_id),
      tx.pure.string(act.category),
      tx.object('0x6'),
    ],
  })
  const result = await keypair.signAndExecuteTransaction({ transaction: tx, client: rpc })
  if (result.$kind === 'FailedTransaction' || !result.Transaction?.status?.success) {
    throw new Error('Sui Testnet rejected a proof-anchor transaction.')
  }
  await rpc.waitForTransaction({ result })
  return { digest: result.Transaction.digest, actIdHash }
}

const config = await readConfig()
const acts = await getActs(config)
const logoBytes = await readFile('public/yeti-logo.png')
const logoId = await uploadBlob(logoBytes, 'image/png')
if (logoId !== LOGO_WALRUS_BLOB_ID) throw new Error('The public logo blob ID differs from src/lib/suiConfig.ts.')
console.log(`logo_blob_http200=${logoId}`)

let uploadedCount = 0
for (const act of acts) {
  const proof = {
    act_id: act.id,
    author_name: act.author_name,
    location: act.location,
    category: act.category,
    proof_sha256: act.proof_sha256,
    impact_badges: act.impact_badges,
    translations: act.translations,
    image_url: act.image_url,
    created_at: act.created_at,
  }
  const bytes = Buffer.from(JSON.stringify(proof))
  let blobId = act.walrus_blob_id
  if (!blobId) {
    blobId = await uploadBlob(bytes, 'application/json')
    await persistWalrusId(config, act, blobId)
    uploadedCount++
  } else {
    const response = await fetch(`${WALRUS_AGGREGATOR_URL}/v1/blobs/${encodeURIComponent(blobId)}`, { signal: AbortSignal.timeout(20_000) })
    const body = response.ok ? await response.text() : ''
    if (!response.ok) throw new Error(`Existing Walrus blob for ${act.author_name} returned HTTP ${response.status}.`)
    if (!body.trim()) throw new Error(`Existing Walrus blob for ${act.author_name} was empty.`)
  }
  act.walrus_blob_id = blobId
}
console.log(`manta_proof_blobs_ready=${acts.length}; newly_uploaded=${uploadedCount}`)

const keypair = await loadDeployer()
for (const handle of anchorHandles) {
  const act = acts.find((candidate) => candidate.author_name === handle)
  if (!act) throw new Error(`Flagship post ${handle} was not found.`)
  if (act.sui_tx_digest) {
    console.log(`anchor_already_present=${handle}`)
    continue
  }
  const { digest } = await submitAnchor(keypair, act)
  await managementSql(config, `UPDATE public.purity_acts SET sui_tx_digest = ${sqlText(digest)} WHERE id = ${sqlText(act.id)} AND sui_tx_digest IS NULL;`)
  console.log(`anchor_succeeded=${handle}; digest=${digest}`)
}
