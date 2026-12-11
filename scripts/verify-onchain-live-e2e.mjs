import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID, randomBytes } from 'node:crypto'
import { generateEphemeralPassphrase } from './_lib/random-credential.mjs'

const siteUrl = process.env.YETIPURE_URL ?? 'https://samuelcampozano.github.io/THE-YETI-app/'
const graphqlUrl = 'https://graphql.testnet.sui.io/graphql'
const defaultAggregator = 'https://aggregator.walrus-testnet.walrus.space'
const targetHandles = [
  'BrisaMurcielago#14', 'YetiCostero#88', 'GlaciarVerde#09', 'ManabiPuro#51',
  'SolCostero#21', 'MareaClara#64', 'BrisaAzul#108', 'YetiPacifico#93',
  'EcoEsteros#45', 'HieloVerde#17',
]
const flagshipHandles = ['SolCostero#21', 'BrisaMurcielago#14', 'YetiPacifico#93']
const locales = ['es', 'en', 'fr', 'pt']
const checks = []

function record(name, passed, detail = '') {
  checks.push({ name, passed })
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

function parseEnv(source) {
  return new Map(source.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!match) return []
    const value = match[2].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted)
    return [[match[1].toLowerCase().replace(/[^a-z0-9]/g, ''), value]]
  }))
}

function localesComplete(value) {
  return locales.every((locale) => typeof value?.[locale] === 'string' && value[locale].trim().length > 0)
}

async function readJson(response) {
  try { return await response.json() } catch { return null }
}

async function graphql(query, variables = {}) {
  const response = await fetch(graphqlUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  })
  const result = await readJson(response)
  if (!response.ok || result?.errors?.length) throw new Error('Sui Testnet GraphQL query failed.')
  return result?.data
}

async function listSourceFiles(directory) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) files.push(...await listSourceFiles(path))
    else if (entry.isFile() && /\.(?:ts|tsx|js|mjs)$/.test(entry.name)) files.push(path)
  }
  return files
}

async function configConstants() {
  const source = await readFile('src/lib/suiConfig.ts', 'utf8')
  const result = {}
  for (const name of ['PACKAGE_ID', 'PURITY_REGISTRY_ID', 'PUBLISH_TX_DIGEST', 'LOGO_WALRUS_BLOB_ID', 'WALRUS_AGGREGATOR_URL']) {
    const match = source.match(new RegExp(`export\\s+const\\s+${name}\\s*=\\s*['\"]([^'\"]+)['\"]`))
    result[name] = match?.[1] ?? ''
  }
  return result
}

async function main() {
  await mkdir('/tmp/yetipure-onchain-audit', { recursive: true })
  const [privateEnv, localEnv] = await Promise.all([
    readFile('.env', 'utf8').then(parseEnv),
    readFile('.env.local', 'utf8').then(parseEnv),
  ])
  const supabaseUrl = localEnv.get('vitesupabaseurl')
  const publishableKey = localEnv.get('vitesupabasepublishablekey') ?? localEnv.get('vitesupabaseanonkey')
  const managementToken = privateEnv.get('supabaseaccesstoken')
  if (!supabaseUrl || !publishableKey || !managementToken) {
    throw new Error('Live verification configuration is incomplete; no credential values were printed.')
  }
  const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
  const constants = await configConstants()
  const packageIdValid = /^0x[a-f0-9]{64}$/i.test(constants.PACKAGE_ID)
  const registryIdValid = /^0x[a-f0-9]{64}$/i.test(constants.PURITY_REGISTRY_ID)
  const digestValid = (value) => /^[A-Za-z0-9+/=_-]{30,60}$/.test(value)
  const aggregator = constants.WALRUS_AGGREGATOR_URL || defaultAggregator
  const anonymous = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } })

  record('Published package and registry IDs are configured', packageIdValid && registryIdValid, packageIdValid && registryIdValid ? 'both IDs are 32-byte Sui addresses' : 'missing or placeholder ID')
  record('Publish transaction digest is configured', digestValid(constants.PUBLISH_TX_DIGEST), digestValid(constants.PUBLISH_TX_DIGEST) ? 'digest format valid' : 'missing or placeholder digest')
  record('Logo Walrus blob ID is configured', Boolean(constants.LOGO_WALRUS_BLOB_ID && !constants.LOGO_WALRUS_BLOB_ID.startsWith('PENDING_')))

  let packageObject = null
  let registryObject = null
  let publishTx = null
  if (packageIdValid && registryIdValid && digestValid(constants.PUBLISH_TX_DIGEST)) {
    const objectQuery = `query CheckObject($id: SuiAddress!) {
      object(address: $id) {
        address
        asMovePackage { address }
        asMoveObject { contents { type { repr } } }
      }
    }`
    const [packageData, registryData, txData] = await Promise.all([
      graphql(objectQuery, { id: constants.PACKAGE_ID }),
      graphql(objectQuery, { id: constants.PURITY_REGISTRY_ID }),
      graphql('query CheckTransaction($digest: String!) { transaction(digest: $digest) { digest sender { address } effects { status } } }', { digest: constants.PUBLISH_TX_DIGEST }),
    ])
    packageObject = packageData?.object
    registryObject = registryData?.object
    publishTx = txData?.transaction
  }
  record('Move package resolves on Sui Testnet GraphQL', packageObject?.asMovePackage?.address?.toLowerCase() === constants.PACKAGE_ID.toLowerCase())
  record('PurityRegistry resolves as a Move object', registryObject?.address?.toLowerCase() === constants.PURITY_REGISTRY_ID.toLowerCase() && /::purity::PurityRegistry$/.test(registryObject?.asMoveObject?.contents?.type?.repr ?? ''))
  const publishStatus = typeof publishTx?.effects?.status === 'string' ? publishTx.effects.status : publishTx?.effects?.status?.status
  record('Package publish transaction succeeded', publishTx?.digest === constants.PUBLISH_TX_DIGEST && String(publishStatus).toUpperCase() === 'SUCCESS', publishStatus ?? 'transaction not found')
  const deployerAddress = publishTx?.sender?.address

  const { data: acts, error: actsError } = await anonymous.from('purity_acts')
    .select('id,author_name,proof_sha256,walrus_blob_id,sui_tx_digest')
    .in('author_name', targetHandles)
  if (actsError) throw new Error('Could not read the public Manta feed.')
  const rows = acts ?? []
  const actIds = rows.map((row) => row.id)
  const { data: comments, error: commentsError } = await anonymous.from('purity_comments')
    .select('id,act_id')
    .in('act_id', actIds)
  if (commentsError) throw new Error('Could not read public comments.')
  const [{ count: allActs }, { count: allComments }] = await Promise.all([
    anonymous.from('purity_acts').select('id', { count: 'exact', head: true }),
    anonymous.from('purity_comments').select('id', { count: 'exact', head: true }),
  ])
  record('Ten Manta posts and 23 comments remain present', rows.length === 10 && allActs === 10 && allComments === 23 && comments?.length === 23, `${rows.length} target acts; ${comments?.length ?? 0} related comments`)
  record('All Manta proof fingerprints are valid', rows.length === 10 && rows.every((row) => /^[a-f0-9]{64}$/i.test(row.proof_sha256 ?? '')), `${rows.filter((row) => /^[a-f0-9]{64}$/i.test(row.proof_sha256 ?? '')).length}/10`)

  const blobChecks = await Promise.all(rows.map(async (row) => {
    if (!row.walrus_blob_id) return { row, ok: false }
    try {
      const response = await fetch(`${aggregator.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(row.walrus_blob_id)}`, { signal: AbortSignal.timeout(20_000) })
      const body = response.ok ? await response.text() : ''
      let proof
      try { proof = JSON.parse(body) } catch { proof = null }
      return { row, ok: response.status === 200 && proof?.act_id === row.id }
    } catch {
      return { row, ok: false }
    }
  }))
  record('All ten proof blobs are readable from Walrus Testnet', blobChecks.length === 10 && blobChecks.every((check) => check.ok), `${blobChecks.filter((check) => check.ok).length}/10 HTTP 200 with matching act ID`)
  const logoUrl = `${aggregator.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(constants.LOGO_WALRUS_BLOB_ID)}`
  let logoStatus = 0
  if (constants.LOGO_WALRUS_BLOB_ID && !constants.LOGO_WALRUS_BLOB_ID.startsWith('PENDING_')) {
    try { logoStatus = (await fetch(logoUrl, { signal: AbortSignal.timeout(20_000) })).status } catch { /* recorded below */ }
  }
  record('Walrus logo blob is readable', logoStatus === 200, `HTTP ${logoStatus || 'unavailable'}`)

  const flagshipRows = flagshipHandles.map((handle) => rows.find((row) => row.author_name === handle))
  const anchors = await Promise.all(flagshipRows.map(async (row) => {
    if (!row?.sui_tx_digest || !digestValid(row.sui_tx_digest)) return false
    try {
      const data = await graphql('query CheckAnchor($digest: String!) { transaction(digest: $digest) { digest effects { status } } }', { digest: row.sui_tx_digest })
      const status = data?.transaction?.effects?.status
      const value = typeof status === 'string' ? status : status?.status
      return data?.transaction?.digest === row.sui_tx_digest && String(value).toUpperCase() === 'SUCCESS'
    } catch { return false }
  }))
  record('Three flagship proof transactions succeeded on Sui Testnet', anchors.length === 3 && anchors.every(Boolean), `${anchors.filter(Boolean).length}/3`)

  const secretResponse = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/secrets`, {
    headers: { Authorization: `Bearer ${managementToken}` },
    signal: AbortSignal.timeout(15_000),
  })
  const secretList = secretResponse.ok ? await readJson(secretResponse) : null
  const secretNames = Array.isArray(secretList) ? secretList.map((secret) => String(secret.name ?? '').toUpperCase()) : []
  record('Walrus Testnet publisher and aggregator secrets are configured', secretResponse.ok && ['WALRUS_PUBLISHER_URL', 'WALRUS_AGGREGATOR_URL'].every((name) => secretNames.includes(name)), secretResponse.ok ? `${['WALRUS_PUBLISHER_URL', 'WALRUS_AGGREGATOR_URL'].filter((name) => secretNames.includes(name)).length}/2` : `management API HTTP ${secretResponse.status}`)
  record('Sui anchor verifier package secret is configured', secretResponse.ok && secretNames.includes('SUI_TESTNET_PACKAGE_ID'), secretResponse.ok && secretNames.includes('SUI_TESTNET_PACKAGE_ID') ? 'package ID configured' : `management API HTTP ${secretResponse.status}`)
  record('Cerebras secret is present without sending a request', secretResponse.ok && secretNames.includes('CEREBRAS_API_KEY'), secretResponse.ok ? (secretNames.includes('CEREBRAS_API_KEY') ? 'present' : 'missing') : `management API HTTP ${secretResponse.status}`)

  const sourceFiles = (await Promise.all(['src', 'supabase/functions'].map((directory) => listSourceFiles(directory)))).flat()
  const sourceText = (await Promise.all(sourceFiles.map((path) => readFile(path, 'utf8')))).join('\n')
  const deprecatedPatterns = [
    /from\s+['"]@mysten\/dapp-kit['"]/, /\bSuiJsonRpcClient\b/, /\bgetJsonRpcFullnodeUrl\b/,
    /\.getOwnedObjects\s*\(/, /\.getTransactionBlock\s*\(/, /suix_queryEvents/, /sui_getObject/,
  ]
  record('Application code contains no deprecated Sui JSON-RPC APIs', deprecatedPatterns.every((pattern) => !pattern.test(sourceText)))
  record('Alias-aware wallet verification remains enabled', /checkAddressAliases\s*:\s*true/.test(sourceText))

  const unauth = await fetch(`${supabaseUrl}/functions/v1/sui-record-anchor`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json', Origin: new URL(siteUrl).origin },
    body: JSON.stringify({ mode: 'anchor_act', actId: rows[0]?.id, txDigest: '11111111111111111111111111111111' }),
    signal: AbortSignal.timeout(15_000),
  })
  await unauth.arrayBuffer()
  record('Anchor-recording function rejects unauthenticated requests', unauth.status === 401, `HTTP ${unauth.status}`)

  const invalidId = randomUUID()
  const tempEmail = `onchain-audit-${invalidId}@example.invalid`
  const tempPassword = generateEphemeralPassphrase()
  let tempUserId = null
  let forgedCheckRecorded = false
  try {
    const { data, error } = await anonymous.auth.signUp({
      email: tempEmail,
      password: tempPassword,
      options: { data: { handle: `Audit${invalidId.slice(0, 8)}` } },
    })
    if (error || !data.user) throw new Error('Public signup did not create a temporary verification account.')
    tempUserId = data.user.id
    const session = data.session
    if (!session) throw new Error('Public signup requires email confirmation; no authenticated session was issued.')
    if (!deployerAddress || !/^0x[a-f0-9]{64}$/i.test(deployerAddress)) throw new Error('Could not read the public Testnet deployer address.')
    const profilePatch = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `UPDATE public.yeti_profiles SET sui_address = '${deployerAddress}', sui_network = 'testnet' WHERE id = '${tempUserId}'::uuid;` }),
      signal: AbortSignal.timeout(20_000),
    })
    await profilePatch.body?.cancel()
    if (!profilePatch.ok) throw new Error('Could not prepare the temporary linked-wallet profile.')
    const forged = await fetch(`${supabaseUrl}/functions/v1/sui-record-anchor`, {
      method: 'POST',
      headers: { apikey: publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Origin: new URL(siteUrl).origin },
      body: JSON.stringify({ mode: 'anchor_act', actId: rows[0]?.id, txDigest: constants.PUBLISH_TX_DIGEST }),
      signal: AbortSignal.timeout(15_000),
    })
    await forged.arrayBuffer()
    record('Anchor recorder rejects a forged transaction digest', forged.status >= 400 && forged.status < 500, `HTTP ${forged.status}`)
    forgedCheckRecorded = true
  } catch (error) {
    record('Anchor recorder rejects a forged transaction digest', false, error.message)
    forgedCheckRecorded = true
  } finally {
    await anonymous.auth.signOut().catch(() => {})
    if (tempUserId) {
      let removed = false
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tempUserId)) {
        const cleanup = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: `DELETE FROM auth.users WHERE id = '${tempUserId}'::uuid;` }),
          signal: AbortSignal.timeout(20_000),
        }).catch(() => null)
        if (cleanup) {
          await cleanup.body?.cancel()
          removed = cleanup.ok
        }
      }
      record('Temporary verification account was removed via Management API', removed)
    } else {
      record('Temporary verification account was removed via Management API', true, 'signup created no account')
    }
    if (!forgedCheckRecorded) record('Anchor recorder rejects a forged transaction digest', false, 'verification did not complete')
  }

  const homepage = await fetch(siteUrl, { signal: AbortSignal.timeout(20_000) })
  const html = homepage.ok ? await homepage.text() : ''
  const bundleUrls = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((match) => new URL(match[1], siteUrl).toString())
  const bundleTexts = await Promise.all(bundleUrls.map(async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!response.ok) throw new Error(`Production asset returned HTTP ${response.status}.`)
    return response.text()
  }))
  const privateNeedles = [managementToken].filter((secret) => secret && secret.length > 12)
  const noSecretBundle = bundleTexts.every((text) => !/CEREBRAS_API_KEY|SUPABASE_SERVICE_ROLE_KEY|service_role/.test(text) && privateNeedles.every((secret) => !text.includes(secret)))
  record('GitHub Pages loads and bundle has no private credentials', homepage.ok && noSecretBundle, `HTTP ${homepage.status}; ${bundleTexts.length} bundles scanned`)

  const browser = await chromium.launch({ headless: true })
  const browserErrors = []
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
    page.on('pageerror', (error) => browserErrors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') browserErrors.push(message.text()) })
    page.on('requestfailed', (request) => browserErrors.push(`${request.method()} ${request.url()}`))
    await page.goto(siteUrl, { waitUntil: 'networkidle', timeout: 60_000 })
    await page.screenshot({ path: '/tmp/yetipure-onchain-audit/desktop.png', fullPage: true })
    const firstCards = await page.locator('.feed-card').count()
    record('Production feed renders the ten Manta cards', firstCards >= 10, `${firstCards} cards`)
    const footer = page.locator('[data-testid="onchain-footer"]')
    record('On-chain transparency footer is visible', await footer.count() > 0 && await footer.isVisible())
    if (await footer.count()) {
      const footerLinks = await footer.locator('a').evaluateAll((links) => links.map((link) => ({ href: link.href, label: link.textContent ?? '' })))
      record('Footer links the live package and Walrus', footerLinks.some((link) => link.href.includes(constants.PACKAGE_ID)) && footerLinks.some((link) => link.href.includes('walrus')))
    } else {
      record('Footer links the live package and Walrus', false, 'footer not found')
    }
    const flagshipCard = page.locator('.feed-card').filter({ hasText: 'SolCostero#21' })
    const proofTrigger = flagshipCard.locator('[data-testid="proof-details-trigger"]').first()
    const triggerVisible = await proofTrigger.count() > 0 && await proofTrigger.isVisible()
    if (triggerVisible) {
      await proofTrigger.click()
      await page.waitForTimeout(250)
      await page.screenshot({ path: '/tmp/yetipure-onchain-audit/proof-walrus-sui.png', fullPage: true })
      const proofLinks = await page.locator('a').evaluateAll((links) => links.map((link) => link.href))
      record('Proof modal shows Walrus and Sui explorer links', proofLinks.some((href) => href.includes('aggregator.walrus-testnet.walrus.space/v1/blobs/')) && proofLinks.some((href) => href.includes('suiscan.xyz/testnet/tx/')))
      await page.keyboard.press('Escape')
      let proofClosed = false
      try {
        await page.locator('[data-testid="proof-details-modal"]').waitFor({ state: 'detached', timeout: 2_000 })
        proofClosed = true
      } catch { /* the assertion below records whether the modal actually closed */ }
      record('Proof modal closes with Escape', proofClosed)
    } else {
      await page.screenshot({ path: '/tmp/yetipure-onchain-audit/proof-walrus-sui.png', fullPage: true })
      record('Proof modal shows Walrus and Sui explorer links', false, 'proof trigger not visible')
      record('Proof modal closes with Escape', false, 'proof trigger not visible')
    }
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    mobile.on('pageerror', (error) => browserErrors.push(error.message))
    mobile.on('console', (message) => { if (message.type() === 'error') browserErrors.push(message.text()) })
    mobile.on('requestfailed', (request) => browserErrors.push(`${request.method()} ${request.url()}`))
    await mobile.goto(siteUrl, { waitUntil: 'networkidle', timeout: 60_000 })
    await mobile.screenshot({ path: '/tmp/yetipure-onchain-audit/mobile.png', fullPage: true })
    const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    record('Mobile layout has no horizontal overflow', !overflow)
  } finally {
    await browser.close()
  }
  record('Production browser has no console or network errors', browserErrors.length === 0, `${browserErrors.length} errors`)

  const passed = checks.filter((check) => check.passed).length
  console.log(`RESULT ${passed}/${checks.length} checks passed`)
  if (passed !== checks.length) process.exitCode = 1
}

main().catch((error) => {
  console.error(`Verification stopped: ${error.message}`)
  process.exitCode = 1
})
