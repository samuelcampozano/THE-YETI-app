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
const locales = ['es', 'en', 'fr', 'pt']
const handles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51', 'SolCostero#21',
  'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93', 'EcoEsteros#45', 'HieloVerde#17',
]

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

function constant(source, name) {
  const match = source.match(new RegExp(`export\\s+const\\s+${name}\\s*=\\s*['\"]([^'\"]+)['\"]`))
  if (!match) throw new Error(`Missing public Sui config value: ${name}.`)
  return match[1]
}

function sqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

async function run(command, args) {
  const { stdout } = await execFileAsync(command, args, { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 })
  return stdout.trim()
}

async function managementSql(config, query) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${config.projectRef}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.managementToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(25_000),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error(`Could not persist an on-chain digest (HTTP ${response.status}).`)
}

async function loadConfig() {
  const [privateEnv, localEnv, suiConfig] = await Promise.all([
    readFile('.env', 'utf8').then(parseEnv),
    readFile('.env.local', 'utf8').then(parseEnv),
    readFile('src/lib/suiConfig.ts', 'utf8'),
  ])
  const managementToken = privateEnv.get('supabaseaccesstoken')
  const supabaseUrl = localEnv.get('vitesupabaseurl')
  const publishableKey = localEnv.get('vitesupabasepublishablekey') ?? localEnv.get('vitesupabaseanonkey')
  if (!managementToken || !supabaseUrl || !publishableKey) throw new Error('Required read-only Supabase settings are unavailable.')
  return {
    managementToken,
    supabaseUrl,
    publishableKey,
    projectRef: new URL(supabaseUrl).hostname.split('.')[0],
    packageId: constant(suiConfig, 'PACKAGE_ID'),
    registryId: constant(suiConfig, 'PURITY_REGISTRY_ID'),
    aggregator: constant(suiConfig, 'WALRUS_AGGREGATOR_URL'),
  }
}

async function readActs(config) {
  const url = new URL(`${config.supabaseUrl}/rest/v1/purity_acts`)
  for (const [key, value] of Object.entries({ select: 'id,author_name,category,proof_sha256,walrus_blob_id,sui_tx_digest', order: 'created_at.asc' })) url.searchParams.set(key, value)
  url.searchParams.set('author_name', `in.(${handles.join(',')})`)
  const response = await fetch(url, {
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`Could not read the public Manta feed (HTTP ${response.status}).`)
  const acts = await response.json()
  if (acts.length !== handles.length || new Set(acts.map((act) => act.author_name)).size !== handles.length) {
    throw new Error(`Expected ten distinct Manta posts; found ${acts.length}.`)
  }
  for (const act of acts) {
    if (!/^[a-f0-9]{64}$/i.test(act.proof_sha256 ?? '') || !act.walrus_blob_id) {
      throw new Error(`Post ${act.author_name} is missing its proof fingerprint or Walrus blob.`)
    }
    const response = await fetch(`${config.aggregator.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(act.walrus_blob_id)}`, { signal: AbortSignal.timeout(12_000) })
    if (!response.ok) throw new Error(`Walrus proof for ${act.author_name} returned HTTP ${response.status}.`)
    await response.body?.cancel()
  }
  return acts
}

async function loadDeployer() {
  const activeAddress = (await run('sui', ['client', 'active-address'])).toLowerCase()
  const gas = JSON.parse(await run('sui', ['client', 'gas', '--json']))
  const balance = Number(gas.addressMistBalance ?? 0)
  if (balance < 25_000_000) throw new Error('The Testnet deployer needs more than 0.025 SUI before anchoring.')
  const entries = JSON.parse(await readFile(join(homedir(), '.sui', 'sui_config', 'sui.keystore'), 'utf8'))
  for (const encoded of entries) {
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes.length !== 33 || bytes[0] !== 0) continue
    const keypair = Ed25519Keypair.fromSecretKey(bytes.subarray(1))
    if (keypair.getPublicKey().toSuiAddress().toLowerCase() === activeAddress) return keypair
  }
  throw new Error('The active Testnet deployer key was not found in the user keystore.')
}

async function graphQlTransaction(digest) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await fetch('https://graphql.testnet.sui.io/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'query($digest:String!){transaction(digest:$digest){digest effects{status}}}', variables: { digest } }),
      signal: AbortSignal.timeout(20_000),
    })
    const payload = await response.json()
    if (!response.ok || payload.errors?.length) throw new Error('Sui Testnet GraphQL could not verify the anchor transaction.')
    const transaction = payload.data?.transaction
    const status = transaction?.effects?.status
    const success = typeof status === 'object' ? status.status : status
    if (transaction?.digest === digest && String(success).toUpperCase() === 'SUCCESS') return
    await new Promise((resolve) => setTimeout(resolve, 1_500))
  }
  throw new Error('Sui Testnet GraphQL did not index the proof-anchor transaction before timeout.')
}

async function readAnchorEvents(packageId) {
  const query = `query { events(first:50, filter:{type:"${packageId}::purity::PurityProofAnchored"}) { nodes { transaction { digest } contents { json } } } }`
  const response = await fetch('https://graphql.testnet.sui.io/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(20_000),
  })
  const payload = await response.json()
  if (!response.ok || payload.errors?.length) throw new Error('Sui Testnet GraphQL could not read proof-anchor events.')
  return new Map((payload.data?.events?.nodes ?? []).flatMap((event) => {
    const actHash = event.contents?.json?.act_id_hash
    const digest = event.transaction?.digest
    return typeof actHash === 'string' && typeof digest === 'string' ? [[actHash, digest]] : []
  }))
}

async function anchor(client, keypair, config, act, actIdHash) {
  const transaction = new Transaction()
  transaction.setGasBudget(30_000_000)
  transaction.moveCall({
    target: `${config.packageId}::purity::anchor_purity_proof`,
    arguments: [
      transaction.object(config.registryId),
      transaction.pure.string(actIdHash),
      transaction.pure.vector('u8', [...Buffer.from(act.proof_sha256, 'hex')]),
      transaction.pure.string(act.walrus_blob_id),
      transaction.pure.string(act.category),
      transaction.object('0x6'),
    ],
  })
  const result = await keypair.signAndExecuteTransaction({ transaction, client })
  if (result.$kind === 'FailedTransaction' || !result.Transaction?.digest || !result.Transaction?.status?.success) {
    throw new Error('Sui Testnet rejected a proof-anchor transaction.')
  }
  const digest = result.Transaction.digest
  await client.waitForTransaction({ result })
  await graphQlTransaction(digest)
  await managementSql(config, `UPDATE public.purity_acts SET sui_tx_digest = ${sqlString(digest)} WHERE id = ${sqlString(act.id)} AND sui_tx_digest IS NULL;`)
  return digest
}

const config = await loadConfig()
const acts = await readActs(config)
const unanchored = acts.filter((act) => !act.sui_tx_digest)
console.log(`manta_posts=${acts.length}; already_anchored=${acts.length - unanchored.length}; to_anchor=${unanchored.length}`)
if (!unanchored.length) {
  console.log('manta_sui_anchors=10/10; no transactions needed')
} else {
  const keypair = await loadDeployer()
  const client = new SuiGrpcClient({ network: 'testnet', baseUrl: 'https://fullnode.testnet.sui.io:443' })
  const existingEvents = await readAnchorEvents(config.packageId)
  for (const act of unanchored) {
    const actIdHash = createHash('sha256').update(act.id, 'utf8').digest('hex')
    const existingDigest = existingEvents.get(actIdHash)
    const digest = existingDigest ?? await anchor(client, keypair, config, act, actIdHash)
    await graphQlTransaction(digest)
    await managementSql(config, `UPDATE public.purity_acts SET sui_tx_digest = ${sqlString(digest)} WHERE id = ${sqlString(act.id)} AND sui_tx_digest IS NULL;`)
    console.log(`anchor_verified=${act.author_name}; digest=${digest}; source=${existingDigest ? 'existing-chain-event' : 'new-transaction'}`)
  }
}

const verifiedActs = await readActs(config)
if (verifiedActs.length !== 10 || verifiedActs.some((act) => !act.sui_tx_digest)) throw new Error('Not all ten Manta post digests are present in Supabase.')
for (const act of verifiedActs) await graphQlTransaction(act.sui_tx_digest)
const verifiedEvents = await readAnchorEvents(config.packageId)
const missingEvents = verifiedActs.filter((act) => !verifiedEvents.has(createHash('sha256').update(act.id, 'utf8').digest('hex')))
if (missingEvents.length) throw new Error(`Sui Testnet GraphQL is missing ${missingEvents.length} Manta proof anchor event(s).`)
console.log('manta_sui_anchors=10/10; all transactions succeeded on Sui Testnet GraphQL')
